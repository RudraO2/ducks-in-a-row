import { randomInt } from 'node:crypto';
import type { Card, Channel, ChannelKind, Message } from '../shared/room.js';
import { store } from '../server/store.js';
import * as channels from './channels.js';
import { Context, Refusal } from './context.js';
import { discordPlace } from './discord.js';
import { awake, closeMailbox, heardOf, deskKey, heardFrom, helperKey, type Job, mailbox, type Poll, type Switch, visit } from './helper.js';
import { take } from './inbox.js';
import { fromPoll, tally } from './vote.js';
import { joined } from './welcome.js';
import { react } from './start.js';
import { loadRoom, newKey, now, personKey } from './state.js';
import { connected, WireError } from './wire.js';

/**
 * Connecting a channel. Knowing the link of a channel proves nothing, so the organiser posts a
 * short code there. Only somebody who can write in the channel can connect it.
 */

interface Place {
  roomId: string;
  channelId: string;
}
const pairing = (code: string): string => `pairing/${code}.json`;
const group = (chatId: string): string => `telegram/${chatId.replace('-', 'n')}.json`;
export const clockKey = (roomId: string): string => `clock/${roomId}.json`;

/** Where the WhatsApp program shows its window, on the organiser's own computer. */
const HELPER = 'http://localhost:8799';
const NAMES: Record<ChannelKind, string> = { discord: 'Discord', telegram: 'Telegram group', slack: 'Slack', whatsapp: 'WhatsApp group', email: 'Mailing list', page: 'Page' };

/** View, send, manage messages, read history, pin. Nothing else. */
const DISCORD_RIGHTS = 1024 + 2048 + 8192 + 65536 + 2 ** 51;
function discordInvite(): string | undefined {
  const token = process.env.DISCORD_BOT_TOKEN;
  // The first part of a bot token is its public application id.
  const id = process.env.DISCORD_APP_ID ?? (token && Buffer.from(token.split('.')[0]!, 'base64').toString());
  return id && /^\d{16,20}$/.test(id) ? `https://discord.com/oauth2/authorize?client_id=${id}&scope=bot+applications.commands&permissions=${DISCORD_RIGHTS}` : undefined;
}

let botName: string | undefined;
async function telegramInvite(ctx: Context, code: string): Promise<string | undefined> {
  botName ??= String(((await ctx.wire.ask({ service: 'telegram', what: 'Look up the bot', method: 'POST', path: '/getMe', repeatable: true })) as { username?: string }).username ?? '') || undefined;
  return botName && `https://t.me/${botName}?startgroup=${code}`;
}

export async function connect(ctx: Context, a: { kind: ChannelKind; name?: string | undefined; address?: string | undefined; live?: boolean | undefined }): Promise<{ link?: string }> {
  const { room } = await ctx.read();
  const id = newKey();
  const name = a.name?.trim().slice(0, 60);
  if (room.practice && a.kind !== 'page') throw new Refusal('This is the practice event. Start your own event to connect real channels');
  if (room.channels.length >= 30) throw new Refusal('That is a lot of channels. Remove one first');
  // The program on their computer shows all groups, each with its own switch. Nothing is connected until one is turned on there.
  if (a.kind === 'whatsapp' && a.live) return { link: `${HELPER}/#desk=${encodeURIComponent(ctx.home || 'http://localhost:8787')}&key=${deskKey(room.id)}` };
  if (a.kind === 'whatsapp' || a.kind === 'email' || a.kind === 'page') {
    const url = a.address?.trim();
    if (url && !/^https?:\/\//i.test(url)) throw new Refusal('Paste the whole link, with https://');
    if (a.kind === 'page' && !url) throw new Refusal('Paste the link of the page');
    const channel: Channel = { id, kind: a.kind, name: name || (url && a.kind === 'page' ? new URL(url).hostname.replace(/^www\./, '') : NAMES[a.kind]), mode: 'hand', state: 'on', ...(url && { url }) };
    await ctx.save(({ room }) => void room.channels.push(channel));
    return {};
  }
  if (!connected(a.kind)) throw new Refusal(`${a.kind === 'discord' ? 'Discord' : a.kind === 'telegram' ? 'Telegram' : 'Slack'} has no bot on this server yet. Whoever runs it has to add one, see the README`);

  const code = `DUCK-${String(randomInt(100_000, 999_999))}`;
  const channel: Channel = { id, kind: a.kind, name: name || NAMES[a.kind], mode: 'live', state: 'pairing', code };
  let link: string | undefined;
  if (a.kind === 'telegram') {
    link = await telegramInvite(ctx, code).catch((error: unknown) => {
      throw new Refusal(error instanceof WireError ? error.message : 'Telegram did not answer. Try again');
    });
    channel.note = 'Open the link, choose your group and add the bot. It connects by itself. In a group that has the bot already, post the code';
    await store.write(pairing(code), { roomId: room.id, channelId: id } satisfies Place);
  } else {
    const address = channels.readAddress(a.kind, a.address);
    if (!address) throw new Refusal(a.kind === 'discord' ? 'Paste the link of the channel. In Discord, right-click the channel and choose Copy Link' : 'Paste the link of the channel. In Slack, right-click the channel and choose Copy link');
    if (room.channels.some((c) => c.address === address)) throw new Refusal('That channel is connected already');
    channel.address = address;
    link = a.kind === 'discord' ? discordInvite() : undefined;
    channel.note = `Post ${code} in the channel, then press Check. That shows us the channel is yours`;
    try {
      Object.assign(channel, await channels.look(ctx.wire, channel), name && { name });
    } catch (error) {
      if (!(error instanceof WireError)) throw error;
      channel.note = `${error.message}. Add the bot with the link, then post ${code} in the channel and press Check`;
    }
  }
  await ctx.save(({ room }) => void room.channels.push(channel));
  return { ...(link && { link }) };
}

export async function checkChannel(ctx: Context, channelId: string): Promise<void> {
  const { room } = await ctx.read();
  const channel = room.channels.find((c) => c.id === channelId);
  if (!channel) throw new Refusal('That channel is not here any more');
  if (channel.mode !== 'live') return;
  if (channel.kind === 'whatsapp') {
    if (!awake(await mailbox(channelId))) throw new Refusal('The WhatsApp helper is not running. Start it on your computer');
    if (channel.state === 'pairing') throw new Refusal('This group is off. Turn it on in the WhatsApp window');
    return;
  }
  if (channel.kind === 'telegram') {
    if (process.env.DUCKS_LOCAL) await pollTelegram(ctx);
    const now = (await ctx.read()).room.channels.find((c) => c.id === channelId);
    if (now?.state === 'pairing') throw new Refusal(`The code has not arrived yet. Post ${channel.code} in the group. The bot has to be in it`);
    if (channel.state !== 'broken') return;
  }
  try {
    const seen = await channels.look(ctx.wire, channel);
    if (channel.state === 'pairing') {
      const { messages, cursor } = await channels.read(ctx.wire, channel, 30);
      if (!messages.some((m) => !m.bot && m.text.toUpperCase().includes(channel.code!))) throw new Refusal(`We can see ${seen.name}, but not the code yet. Post ${channel.code} there and press Check again`);
      await ctx.save(({ room }) => {
        const c = room.channels.find((c) => c.id === channelId);
        if (c) on(c, { ...seen, ...(cursor && { cursor }) });
      });
    } else
      await ctx.save(({ room }) => {
        const c = room.channels.find((c) => c.id === channelId);
        if (c) on(c, seen);
      });
    await store.write(clockKey(ctx.id), 1);
    if (channel.kind === 'discord' && channel.address) await store.write(discordPlace(channel.address), { roomId: ctx.id, channelId } satisfies Place);
  } catch (error) {
    if (error instanceof WireError) throw new Refusal(error.message);
    throw error;
  }
}

function on(c: Channel, more: Partial<Channel>): void {
  Object.assign(c, more, { state: 'on' });
  delete c.code;
  delete c.note;
}

export async function removeChannel(ctx: Context, channelId: string): Promise<void> {
  const { room } = await ctx.read();
  const channel = room.channels.find((c) => c.id === channelId);
  if (channel?.code) await store.remove(pairing(channel.code));
  if (channel?.kind === 'whatsapp' && channel.mode === 'live') await closeMailbox(channel.id);
  if (channel?.kind === 'telegram' && channel.address) await store.remove(group(channel.address));
  if (channel?.kind === 'discord' && channel.address && channel.state !== 'pairing') await store.remove(discordPlace(channel.address));
  await ctx.save(({ room }) => {
    room.channels = room.channels.filter((c) => c.id !== channelId);
    for (const r of room.reminders) r.channelIds = r.channelIds.filter((id) => id !== channelId);
    for (const p of room.plans) if (p.state === 'draft') p.steps = p.steps.filter((s) => s.channelId !== channelId);
  });
}

/** Read what is new everywhere. A channel that fails does not stop the others. */
export async function sync(ctx: Context): Promise<void> {
  const { room, own } = await ctx.read();
  if (room.practice) {
    const seen = new Set(own.seen);
    if (room.follows?.some((f) => f.state === 'watching')) react(room);
    const fresh = (room.chat ?? []).filter((m) => !seen.has(m.id));
    if (fresh.length) await take(ctx, fresh.map((m) => ({ ...m, remoteId: m.remoteId ?? m.id, bot: false })));
    return;
  }
  if (process.env.DUCKS_LOCAL && room.channels.some((c) => c.kind === 'telegram' && c.mode === 'live')) await pollTelegram(ctx).catch(() => undefined);
  const live = room.channels.filter((c) => c.mode === 'live' && c.state !== 'pairing' && c.kind !== 'telegram' && c.kind !== 'whatsapp');
  for (const channel of room.channels.filter((c) => c.kind === 'whatsapp' && c.mode === 'live' && c.state === 'on'))
    if (!awake(await mailbox(channel.id))) await broken(ctx, channel, 'The WhatsApp helper is not running. Start it again on your computer');
  const arrived: [string, string[]][] = [];
  const heard = await Promise.all(
    live.map(async (channel) => {
      try {
        const { messages, cursor, joined: people } = await channels.read(ctx.wire, channel);
        if (people?.length) arrived.push([channel.id, people]);
        // Quiet channels are not worth a write each time.
        if (cursor !== channel.cursor || channel.state === 'broken' || Date.now() - Date.parse(channel.readAt ?? '1970-01-01') > 5 * 60_000)
          await ctx.save(({ room }) => {
            const c = room.channels.find((c) => c.id === channel.id);
            if (!c) return;
            Object.assign(c, { state: 'on', readAt: now(), ...(cursor && { cursor }) });
            delete c.note;
          });
        return messages;
      } catch (error) {
        if (!(error instanceof WireError)) throw error;
        // A busy minute passes by itself. A lost bot does not.
        if (channel.state !== 'broken' && ['gone', 'login', 'refused', 'off'].includes(error.trouble)) await broken(ctx, channel, error.message);
        return [];
      }
    }),
  );
  const all = heard.flat();
  if (all.length) await take(ctx, all);
  for (const [id, people] of arrived) await joined(ctx, id, people);
}

export async function broken(ctx: Context, channel: Channel, why: string): Promise<void> {
  const card: Card = { id: newKey(), kind: 'broken', title: `${channel.name} stopped working`, why: `${why}. Nothing is read or sent there until it is fixed`, state: 'open', at: now(), messages: [], fix: undefined };
  delete card.fix;
  await ctx.save(({ room }) => {
    const c = room.channels.find((c) => c.id === channel.id);
    if (c) Object.assign(c, { state: 'broken', note: why });
    if (!room.cards.some((x) => x.kind === 'broken' && x.state === 'open' && x.title === card.title)) room.cards.push(card);
  });
  ctx.emit({ type: 'card', card });
}

export interface GroupState {
  id: string;
  name: string;
  /** Answers go out without asking first. */
  auto: boolean;
  code: string;
}
/** The organiser turned a group on or off in the WhatsApp window. Groups that were never turned on are not mentioned here at all. */
export async function switchGroup(roomId: string, input: Switch, make: (roomId: string) => Context): Promise<{ title: string; groups: GroupState[] }> {
  const { group: g, on: wanted, auto } = input;
  const live = (c: Channel): boolean => c.kind === 'whatsapp' && c.mode === 'live' && !!c.address;
  if (g) {
    if (wanted) await store.write(clockKey(roomId), 1);
    let closed: string | undefined;
    let opened: string | undefined;
    await make(roomId).save(({ room }) => {
      let c = room.channels.find((c) => live(c) && c.address === g.id);
      if (!c && wanted) {
        if (room.practice) throw new Refusal('This is the practice event. Start your own event to connect real groups');
        if (room.channels.length >= 30) throw new Refusal('That is a lot of channels. Remove one at the desk first');
        // It speaks with the organiser's own number, so nothing is said there without a yes until they decide otherwise.
        c = { id: newKey(), kind: 'whatsapp', name: g.name, mode: 'live', state: 'on', address: g.id, ask: true };
        room.channels.push(c);
      }
      if (!c) return;
      if (wanted) {
        on(c, { name: g.name });
        opened = c.id;
      }
      if (wanted === false) {
        const id = c.id;
        Object.assign(c, { state: 'pairing', note: OFF });
        closed = id;
        for (const p of room.plans) if (p.state === 'draft') for (const s of p.steps) if (s.channelId === id && s.state === 'ready') Object.assign(s, { state: 'skipped', note: 'This group is off, so nothing is written there' });
      }
      if (auto === true) delete c.ask;
      if (auto === false) c.ask = true;
    });
    // Whatever still waited to be written there is gone with it.
    if (closed) await closeMailbox(closed);
    // The switch is on the computer that sends, so somebody can write there at once.
    if (opened) await heardOf(opened);
  }
  const saved = await loadRoom(roomId);
  if (!saved) throw new Refusal('This desk does not exist any more');
  const { room } = saved;
  return { title: room.title, groups: room.channels.filter((c) => live(c) && c.state !== 'pairing').map((c) => ({ id: c.address!, name: c.name, auto: !c.ask, code: helperKey(room.id, c.id) })) };
}
const OFF = 'Turn it on again in the WhatsApp window on your computer';

/** The program on the organiser's computer comes by every few seconds. */
export async function fromHelper(place: Place, poll: Poll, make: (roomId: string) => Context, later: (work: Promise<unknown>) => void): Promise<{ jobs: Job[]; name?: string }> {
  const back = poll.group || !awake(await mailbox(place.channelId));
  let name: string | undefined;
  if (back || poll.heard.length || poll.votes.length || poll.joined) {
    const channel = (await loadRoom(place.roomId))?.room.channels.find((c) => c.id === place.channelId && c.mode === 'live' && c.state !== 'pairing');
    if (!channel) throw new Refusal('This group was turned off or removed at the desk');
    name = channel.name;
    const ctx = make(place.roomId);
    if (poll.group || channel.state === 'broken') {
      await store.write(clockKey(place.roomId), 1);
      await ctx.save(({ room }) => {
        const c = room.channels.find((c) => c.id === place.channelId);
        if (c && (poll.group || c.state === 'broken')) on(c, { readAt: now(), ...(poll.group && { name: poll.group.name, address: poll.group.id }) });
        for (const card of room.cards) if (card.kind === 'broken' && card.state === 'open' && card.title === `${channel.name} stopped working`) Object.assign(card, { state: 'done', doneAt: now(), by: 'Ducks' });
      });
    }
    // A long history is read before the next part is sent. New messages must not hold up the answers to old ones.
    const work = (async () => {
      if (poll.votes.length)
        await ctx.save(({ room }) => {
          for (const got of poll.votes) {
            const vote = room.votes?.find((v) => v.places.some((p) => p.channelId === channel.id && p.remoteId === got.id));
            if (vote) tally(room, vote.id, channel.id, got);
          }
        });
      if (poll.heard.length) await take(ctx, heardFrom(channel, poll.heard, poll.old));
      if (poll.joined) await joined(ctx, channel.id, Array<string>(poll.joined).fill('Somebody'));
      await ctx.finish();
    })();
    if (poll.old) await work;
    else later(work.catch((error: unknown) => console.error(error)));
  }
  return { jobs: await visit(place.channelId, poll.results), ...(name && { name }) };
}

// Telegram sends each message to us once. The same function takes it from the webhook and from a local poll.

interface Update {
  update_id?: number;
  message?: { message_id: number; date: number; migrate_to_chat_id?: number; new_chat_members?: { first_name?: string; username?: string; is_bot?: boolean }[]; text?: string; caption?: string; chat: { id: number; title?: string; username?: string; type: string }; from?: { id?: number; first_name?: string; username?: string; is_bot?: boolean }; reply_to_message?: { message_id: number } };
  poll?: { id: string; options?: { voter_count?: number }[] };
  my_chat_member?: { chat: { id: number }; new_chat_member?: { status?: string } };
}

export async function fromTelegram(update: Update, make: (roomId: string) => Context): Promise<void> {
  if (update.poll) return fromPoll(update.poll, make);
  const gone = update.my_chat_member;
  if (gone && ['left', 'kicked'].includes(gone.new_chat_member?.status ?? '')) {
    const place = await store.read<Place>(group(String(gone.chat.id)));
    const ctx = place && make(place.roomId);
    const channel = ctx && (await loadRoom(place.roomId))?.room.channels.find((c) => c.id === place.channelId);
    if (ctx && channel) {
      await broken(ctx, channel, 'The bot was removed from the group');
      await ctx.finish();
    }
    return;
  }
  const m = update.message;
  if (m?.migrate_to_chat_id) return moved(String(m.chat.id), String(m.migrate_to_chat_id), make);
  const fresh = m?.new_chat_members?.filter((p) => !p.is_bot) ?? [];
  if (m && fresh.length) {
    const place = await store.read<Place>(group(String(m.chat.id)));
    if (!place) return;
    const ctx = make(place.roomId);
    await joined(ctx, place.channelId, fresh.map((p) => p.first_name || p.username || 'Somebody'));
    return void (await ctx.finish());
  }
  const text = (m?.text ?? m?.caption ?? '').trim();
  if (!m || !text || m.chat.type === 'private') return;
  const chatId = String(m.chat.id);
  const code = /\bDUCK-\d{6}\b/i.exec(text)?.[0].toUpperCase();
  const wanted = code && (await store.read<Place>(pairing(code)));
  if (wanted) {
    const ctx = make(wanted.roomId);
    await store.write(group(chatId), wanted);
    await store.remove(pairing(code));
    await store.write(clockKey(wanted.roomId), 1);
    await ctx.save(({ room }) => {
      const c = room.channels.find((c) => c.id === wanted.channelId);
      if (c) on(c, { address: chatId, name: m.chat.title ?? c.name, readAt: now(), ...(m.chat.username && { url: `https://t.me/${m.chat.username}` }) });
    });
    await ctx.finish();
    return;
  }
  const place = await store.read<Place>(group(chatId));
  if (!place) return;
  const channel = (await loadRoom(place.roomId))?.room.channels.find((c) => c.id === place.channelId);
  if (!channel) return;
  const ctx = make(place.roomId);
  const inside = /^-100(\d+)$/.exec(chatId)?.[1];
  const url = m.chat.username ? `https://t.me/${m.chat.username}/${m.message_id}` : inside ? `https://t.me/c/${inside}/${m.message_id}` : undefined;
  const message: Message = { id: `${channel.id}-${m.message_id}`, channelId: channel.id, who: m.from?.first_name || m.from?.username || 'Somebody', ...(m.from?.id && { from: personKey('telegram', String(m.from.id)) }), text, at: new Date(m.date * 1000).toISOString(), remoteId: String(m.message_id), ...(url && { url }) };
  await take(ctx, [{ ...message, remoteId: String(m.message_id), bot: !!m.from?.is_bot, ...(m.reply_to_message && { under: String(m.reply_to_message.message_id) }) }]);
  await ctx.finish();
}

/** A group that becomes public, or shows its history, gets a new id. The bot stays in it, but its older posts are out of reach. */
async function moved(from: string, to: string, make: (roomId: string) => Context): Promise<void> {
  const place = await store.read<Place>(group(from));
  if (!place) return;
  const ctx = make(place.roomId);
  await store.write(group(to), place);
  await ctx.save(({ room }) => {
    const c = room.channels.find((c) => c.id === place.channelId);
    if (!c) return;
    c.address = to;
    const old = room.posts.filter((p) => p.channelId === c.id && p.remoteId && !p.stuck);
    for (const p of old) p.stuck = true;
    if (old.some((p) => p.mentions.length))
      room.cards.push({ id: newKey(), kind: 'broken', title: `Older posts in ${c.name} can't be corrected any more`, why: 'Telegram gave the group a new id. New posts and answers work as before. If a fact changes, delete the old posts there', state: 'open', at: now(), messages: [] });
  });
  await store.remove(group(from));
  await ctx.finish();
}

/** On a laptop there is no address that Telegram could call, so ask for the messages. */
async function pollTelegram(ctx: Context): Promise<void> {
  const at = (await store.read<number>('telegram-offset.json')) ?? 0;
  const got = await ctx.wire.ask({ service: 'telegram', what: 'Read new messages', method: 'POST', path: '/getUpdates', repeatable: true, body: { offset: at, timeout: 0, allowed_updates: ['message', 'my_chat_member', 'poll'] } });
  const list = (Array.isArray(got) ? got : []) as Update[];
  if (!list.length) return;
  await store.write('telegram-offset.json', (list.at(-1)!.update_id ?? at) + 1);
  for (const update of list) await fromTelegram(update, (id) => new Context(id, 'Ducks', id === ctx.id ? ctx.emit : undefined, ctx.options));
}
