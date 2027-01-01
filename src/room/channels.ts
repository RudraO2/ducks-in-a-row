import type { Channel, Message } from '../shared/room.js';
import * as helper from './helper.js';
import { personKey } from './state.js';
import { Wire, WireError } from './wire.js';

/** What a channel can do. The rest of the app does not know which service it talks to. */
export interface Heard extends Message {
  remoteId: string;
  /** Written by a bot, us included. */
  bot: boolean;
  /** Written by the organiser by hand. */
  mine?: true;
  /** The message it answers. */
  under?: string;
  /** From before the channel was connected. */
  old?: true;
}
export interface Sent {
  remoteId: string;
  url?: string;
  /** The words as the service stored them. */
  text?: string;
}
/** How a poll stands. The numbers are in the order of the answers. */
export interface Count {
  counts: number[];
}
export interface Once {
  /** Same for every try to send the same thing. */
  once: string;
  replyTo?: string;
  /** Only for the person who gets the reply. They should hear of it, and when their message is gone, nobody else reads it. */
  ping?: boolean;
}

type Obj = Record<string, unknown>;
const o = (x: unknown): Obj => (x && typeof x === 'object' ? (x as Obj) : {});
const str = (x: unknown): string => (typeof x === 'string' || typeof x === 'number' ? String(x) : '');

/** Nobody is pinged by what people typed, whatever is in it. */
const QUIET = { parse: [] as string[], replied_user: false };
/** A source link is for those who want it. No big picture under each answer. */
const NO_PREVIEW = 4;

export async function send(wire: Wire, channel: Channel, text: string, how: Once): Promise<Sent> {
  const id = address(channel);
  const what = `Post in ${channel.name}`;
  if (channel.kind === 'discord') {
    const m = o(
      await wire.ask({
        service: 'discord', what, method: 'POST', path: '/channels/{channel_id}/messages', params: { channel_id: id }, repeatable: true,
        body: { content: text.slice(0, 2_000), nonce: how.once.slice(0, 25), enforce_nonce: true, allowed_mentions: { ...QUIET, replied_user: !!how.ping }, flags: NO_PREVIEW, ...(how.replyTo && { message_reference: { message_id: how.replyTo, fail_if_not_exists: !!how.ping } }) },
      }),
    );
    return { remoteId: str(m.id), text: str(m.content), ...link(channel, str(m.id)) };
  }
  if (channel.kind === 'telegram') {
    const m = o(
      await wire.ask({
        service: 'telegram', what, method: 'POST', path: '/sendMessage', repeatable: false,
        body: { chat_id: id, text: text.slice(0, 4_096), link_preview_options: { is_disabled: true }, ...(how.replyTo && { reply_parameters: { message_id: Number(how.replyTo), allow_sending_without_reply: !how.ping } }) },
      }),
    );
    return { remoteId: str(m.message_id), text: str(m.text), ...link(channel, str(m.message_id)) };
  }
  if (channel.kind === 'slack') {
    const m = o(await wire.ask({ service: 'slack', what, method: 'POST', path: '/chat.postMessage', repeatable: false, body: { channel: id, text: toSlack(text), unfurl_links: false, unfurl_media: false, ...(how.replyTo && { thread_ts: how.replyTo.split('@').at(-1) }) } }));
    return { remoteId: str(m.ts), text, ...link(channel, str(m.ts)) };
  }
  if (channel.kind === 'whatsapp') return { ...(await helper.ask(wire, channel, what, { id: how.once, do: 'post', text, ...(how.replyTo && { target: how.replyTo }), ...(how.ping && { only: true }) })), text };
  throw new WireError('off', `${channel.name} is a channel where a person has to paste`);
}

export async function edit(wire: Wire, channel: Channel, remoteId: string, text: string): Promise<Sent> {
  const id = address(channel);
  const what = `Correct a post in ${channel.name}`;
  if (channel.kind === 'discord') {
    const m = o(await wire.ask({ service: 'discord', what, method: 'PATCH', path: '/channels/{channel_id}/messages/{message_id}', params: { channel_id: id, message_id: remoteId }, repeatable: true, body: { content: text.slice(0, 2_000), allowed_mentions: QUIET, flags: NO_PREVIEW } }));
    return { remoteId, text: str(m.content), ...link(channel, remoteId) };
  }
  if (channel.kind === 'telegram') {
    try {
      const m = o(await wire.ask({ service: 'telegram', what, method: 'POST', path: '/editMessageText', repeatable: true, body: { chat_id: id, message_id: Number(remoteId), text: text.slice(0, 4_096), link_preview_options: { is_disabled: true } } }));
      return { remoteId, text: str(m.text), ...link(channel, remoteId) };
    } catch (error) {
      // The first try had worked and only its answer was lost.
      if (error instanceof WireError && /not modified/i.test(error.message)) return { remoteId, ...link(channel, remoteId) };
      throw error;
    }
  }
  if (channel.kind === 'slack') {
    await wire.ask({ service: 'slack', what, method: 'POST', path: '/chat.update', repeatable: true, body: { channel: id, ts: remoteId.split('@')[0], text: toSlack(text) } });
    return { remoteId, text, ...link(channel, remoteId) };
  }
  if (channel.kind === 'whatsapp') return { ...(await helper.ask(wire, channel, what, { do: 'edit', text, target: remoteId })), text };
  throw new WireError('off', `${channel.name} is a channel where a person has to correct it`);
}

export async function remove(wire: Wire, channel: Channel, remoteId: string): Promise<void> {
  const id = address(channel);
  const what = `Remove a message from ${channel.name}`;
  try {
    if (channel.kind === 'discord') await wire.ask({ service: 'discord', what, method: 'DELETE', path: '/channels/{channel_id}/messages/{message_id}', params: { channel_id: id, message_id: remoteId }, repeatable: true });
    else if (channel.kind === 'telegram') await wire.ask({ service: 'telegram', what, method: 'POST', path: '/deleteMessage', repeatable: true, body: { chat_id: id, message_id: Number(remoteId) } });
    else if (channel.kind === 'slack') await wire.ask({ service: 'slack', what, method: 'POST', path: '/chat.delete', repeatable: true, body: { channel: id, ts: remoteId.split('@')[0] } });
    else if (channel.kind === 'whatsapp') await helper.ask(wire, channel, what, { do: 'remove', target: remoteId });
    else throw new WireError('off', `Remove it by hand in ${channel.name}`);
  } catch (error) {
    // Already gone is what we wanted.
    if (!(error instanceof WireError && (error.trouble === 'gone' || /is gone|to delete not found/i.test(error.message)))) throw error;
  }
}

/** Pin a message, so that nobody has to scroll for it. Not every group lets a bot do that. */
export async function pin(wire: Wire, channel: Channel, remoteId: string, on = true): Promise<void> {
  const id = address(channel);
  const what = on ? `Pin a post in ${channel.name}` : `Take down an old pin in ${channel.name}`;
  if (channel.kind === 'discord') await wire.ask({ service: 'discord', what, method: on ? 'PUT' : 'DELETE', path: '/channels/{channel_id}/messages/pins/{message_id}', params: { channel_id: id, message_id: remoteId }, repeatable: true });
  else if (channel.kind === 'telegram') await wire.ask({ service: 'telegram', what, method: 'POST', path: on ? '/pinChatMessage' : '/unpinChatMessage', repeatable: true, body: { chat_id: id, message_id: Number(remoteId), ...(on && { disable_notification: true }) } });
  else if (channel.kind === 'slack') await wire.ask({ service: 'slack', what, method: 'POST', path: on ? '/pins.add' : '/pins.remove', repeatable: true, body: { channel: id, timestamp: remoteId.split('@')[0] } });
  else if (channel.kind === 'whatsapp') await helper.ask(wire, channel, what, { do: on ? 'pin' : 'unpin', target: remoteId });
}

/** A real poll of the service itself, so people vote with one tap where they are. It ends when we say so. */
export async function poll(wire: Wire, channel: Channel, vote: { question: string; options: string[]; closes: string }, once: string): Promise<Sent & { pollId?: string }> {
  const id = address(channel);
  const what = `Ask for a vote in ${channel.name}`;
  if (channel.kind === 'discord') {
    // Discord counts in whole hours. A vote that is shorter is ended by us.
    const duration = Math.min(768, Math.ceil((Date.parse(vote.closes) - Date.now()) / 3_600_000));
    const m = o(
      await wire.ask({
        service: 'discord', what, method: 'POST', path: '/channels/{channel_id}/messages', params: { channel_id: id }, repeatable: true,
        body: { poll: { question: { text: vote.question.slice(0, 300) }, answers: vote.options.map((text) => ({ poll_media: { text } })), duration, allow_multiselect: false }, nonce: once.slice(0, 25), enforce_nonce: true, allowed_mentions: QUIET },
      }),
    );
    return { remoteId: str(m.id), ...link(channel, str(m.id)) };
  }
  if (channel.kind === 'telegram') {
    const m = o(await wire.ask({ service: 'telegram', what, method: 'POST', path: '/sendPoll', repeatable: false, body: { chat_id: id, question: vote.question.slice(0, 300), options: vote.options.map((text) => ({ text })), is_anonymous: true } }));
    return { remoteId: str(m.message_id), pollId: str(o(m.poll).id), ...link(channel, str(m.message_id)) };
  }
  if (channel.kind === 'whatsapp') return helper.ask(wire, channel, what, { id: once, do: 'poll', text: vote.question.slice(0, 250), options: vote.options });
  throw new WireError('off', `${channel.name} has no polls`);
}

/** Discord numbers the answers from one, and leaves out those that nobody chose. */
function countOf(message: unknown, n: number): Count | undefined {
  const results = o(o(o(message).poll).results);
  if (!Array.isArray(results.answer_counts)) return undefined;
  const counts = Array<number>(n).fill(0);
  for (const a of results.answer_counts.map(o)) if (Number(a.id) >= 1 && Number(a.id) <= n) counts[Number(a.id) - 1] = Number(a.count) || 0;
  return { counts };
}

export async function count(wire: Wire, channel: Channel, remoteId: string, n: number): Promise<Count | undefined> {
  if (channel.kind !== 'discord') return undefined;
  return countOf(await wire.ask({ service: 'discord', what: `Count the votes in ${channel.name}`, method: 'GET', path: '/channels/{channel_id}/messages/{message_id}', params: { channel_id: address(channel), message_id: remoteId }, repeatable: true }), n);
}

export async function endPoll(wire: Wire, channel: Channel, remoteId: string, n: number): Promise<Count | undefined> {
  const id = address(channel);
  const what = `Close the vote in ${channel.name}`;
  if (channel.kind === 'discord') {
    try {
      return countOf(await wire.ask({ service: 'discord', what, method: 'POST', path: '/channels/{channel_id}/polls/{message_id}/expire', params: { channel_id: id, message_id: remoteId }, repeatable: true }), n);
    } catch (error) {
      // It ended by itself in the meantime, so only the numbers are missing.
      if (error instanceof WireError && /expired/i.test(error.message)) return count(wire, channel, remoteId, n);
      throw error;
    }
  }
  if (channel.kind === 'telegram') {
    try {
      const p = o(await wire.ask({ service: 'telegram', what, method: 'POST', path: '/stopPoll', repeatable: true, body: { chat_id: id, message_id: Number(remoteId) } }));
      return Array.isArray(p.options) ? { counts: p.options.map((x) => Number(o(x).voter_count) || 0) } : undefined;
    } catch (error) {
      if (error instanceof WireError && /already been closed/i.test(error.message)) return undefined;
      throw error;
    }
  }
  return undefined;
}

const names = new Map<string, string>();

/** Slack gives these three signs a meaning of their own. With them, a sentence could ping everybody. */
const toSlack = (text: string): string => text.slice(0, 3_900).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** And what it sends us is written the same way: links, people and channels stand in angle brackets. */
const fromSlack = (text: string): string =>
  text
    .replace(/<([^<>]+)>/g, (_, inside: string) => {
      const [target = '', label] = inside.split('|');
      if (target.startsWith('@')) return `@${label ?? names.get(target.slice(1)) ?? 'somebody'}`;
      if (target.startsWith('#')) return `#${label || 'channel'}`;
      if (target.startsWith('!')) return label ?? `@${target.slice(1).split('^')[0]}`;
      const url = target.replace(/^mailto:/, '');
      return label && label !== url && !url.endsWith(`//${label}`) ? `${label} (${url})` : url;
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/** New messages, oldest first. Telegram has no such call: its messages come to us, see telegram.ts. */
export async function read(wire: Wire, channel: Channel, limit = 100): Promise<{ messages: Heard[]; cursor?: string; joined?: string[] }> {
  const id = address(channel);
  const what = `Read ${channel.name}`;
  if (channel.kind === 'discord') {
    const got = await wire.ask({ service: 'discord', what, method: 'GET', path: '/channels/{channel_id}/messages', params: { channel_id: id }, query: { limit: String(limit), ...(channel.cursor && { after: channel.cursor }) }, repeatable: true });
    const list = (Array.isArray(got) ? got : []).map(o).sort((a, b) => (BigInt(str(a.id)) < BigInt(str(b.id)) ? -1 : 1));
    return {
      messages: list.flatMap((m): Heard[] => {
        const author = o(m.author);
        const text = str(m.content).trim();
        return text ? [{ id: `${channel.id}-${str(m.id)}`, remoteId: str(m.id), channelId: channel.id, who: str(author.global_name) || str(author.username) || 'Somebody', ...(author.id ? { from: personKey('discord', str(author.id)) } : {}), text, at: new Date(str(m.timestamp)).toISOString(), bot: !!author.bot, ...(o(m.message_reference).message_id ? { under: str(o(m.message_reference).message_id) } : {}), ...link(channel, str(m.id)) }] : [];
      }),
      cursor: str(list.at(-1)?.id) || channel.cursor,
      // Discord writes a line of its own when somebody comes in. Before we were connected it is history.
      ...(channel.cursor && { joined: list.filter((m) => Number(m.type) === 7).map((m) => str(o(m.author).global_name) || str(o(m.author).username)) }),
    };
  }
  if (channel.kind === 'slack') {
    // Slack leaves replies out of the list and only says on the first message when the last one came.
    // So we always look at the newest messages, and ask for the threads that have moved.
    const since = Number(channel.cursor ?? 0);
    const get = async (path: string, query: Record<string, string>): Promise<Obj[]> => {
      const got = o(await wire.ask({ service: 'slack', what, method: 'GET', path, query: { channel: id, limit: String(limit), ...query }, repeatable: true }));
      return (Array.isArray(got.messages) ? got.messages : []).map(o);
    };
    const top = await get('/conversations.history', {});
    const moved = since ? top.filter((m) => Number(m.latest_reply ?? 0) > since).slice(0, 8) : [];
    const under = (await Promise.all(moved.map((m) => get('/conversations.replies', { ts: str(m.ts), oldest: channel.cursor! })))).flat().filter((m) => m.thread_ts !== m.ts);
    const list = [...new Map([...top, ...under].map((m) => [str(m.ts), m])).values()].filter((m) => Number(m.ts) > since).sort((a, b) => Number(a.ts) - Number(b.ts));
    const named = list.flatMap((m) => [str(m.user), ...[...str(m.text).matchAll(/<@(\w+)>/g)].map((x) => x[1]!)]);
    for (const user of new Set(named.filter((u) => u && !names.has(u)))) {
      const reply = await wire.ask({ service: 'slack', what: 'Look up a name', method: 'GET', path: '/users.info', query: { user }, repeatable: true }).catch(() => ({}));
      const who = o(o(reply).user);
      names.set(user, str(o(who.profile).display_name) || str(who.real_name) || str(who.name) || 'Somebody');
    }
    return {
      messages: list.flatMap((m): Heard[] => {
        const text = fromSlack(str(m.text)).trim();
        const parent = m.thread_ts && m.thread_ts !== m.ts ? str(m.thread_ts) : '';
        // An answer to a reply has to name the first message of the thread, so we keep both.
        const remoteId = `${str(m.ts)}${parent && `@${parent}`}`;
        return text && (!m.subtype || m.subtype === 'thread_broadcast' || m.subtype === 'bot_message') ? [{ id: `${channel.id}-${str(m.ts)}`, remoteId, channelId: channel.id, who: names.get(str(m.user)) ?? 'Somebody', ...(m.user ? { from: personKey('slack', str(m.user)) } : {}), ...(parent && { under: parent }), text, at: new Date(Number(m.ts) * 1000).toISOString(), bot: !!m.bot_id, ...link(channel, remoteId) }] : [];
      }),
      cursor: str(list.at(-1)?.ts) || channel.cursor,
      ...(channel.cursor && { joined: list.filter((m) => m.subtype === 'channel_join' && !m.bot_id).map((m) => names.get(str(m.user)) ?? 'Somebody') }),
    };
  }
  return { messages: [], cursor: channel.cursor };
}

/** The name and home of a channel, which also shows that the bot can see it. */
export async function look(wire: Wire, channel: Channel): Promise<{ name: string; url?: string; note?: string }> {
  const id = address(channel);
  if (channel.kind === 'discord') {
    const c = o(await wire.ask({ service: 'discord', what: 'Look at the channel', method: 'GET', path: '/channels/{channel_id}', params: { channel_id: id }, repeatable: true }));
    if (![0, 5, 10, 11, 12].includes(Number(c.type))) throw new WireError('refused', 'That is not a text channel');
    return { name: `#${str(c.name)}`, url: `https://discord.com/channels/${str(c.guild_id)}/${id}` };
  }
  if (channel.kind === 'telegram') {
    const c = o(await wire.ask({ service: 'telegram', what: 'Look at the group', method: 'POST', path: '/getChat', repeatable: true, body: { chat_id: id } }));
    return { name: str(c.title) || 'Telegram group', ...(c.username ? { url: `https://t.me/${str(c.username)}` } : str(c.invite_link) ? { url: str(c.invite_link) } : {}) };
  }
  if (channel.kind === 'slack') {
    const c = o(o(await wire.ask({ service: 'slack', what: 'Look at the channel', method: 'GET', path: '/conversations.info', query: { channel: id }, repeatable: true })).channel);
    // A public channel can be joined by the bot itself. Into a private one it has to be invited.
    if (c.is_member === false) {
      if (c.is_private) throw new WireError('refused', 'This channel is private. Write /invite @Ducks in a Row there first');
      await wire.ask({ service: 'slack', what: 'Join the channel', method: 'POST', path: '/conversations.join', body: { channel: id }, repeatable: true });
    }
    const home = str(o(await wire.ask({ service: 'slack', what: 'Look at the workspace', method: 'POST', path: '/auth.test', body: {}, repeatable: true }).catch(() => ({}))).url);
    return { name: `#${str(c.name)}`, ...(/^https:\/\/[\w.-]+\.slack\.com\/$/.test(home) && { url: `${home}archives/${id}` }) };
  }
  return { name: channel.name };
}

/** People paste the link of a channel, not its number. */
export function readAddress(kind: Channel['kind'], raw = ''): string | undefined {
  const s = raw.trim();
  if (kind === 'discord') return /discord(?:app)?\.com\/channels\/\d+\/(\d{16,20})/.exec(s)?.[1] ?? /^\d{16,20}$/.exec(s)?.[0];
  if (kind === 'slack') return /slack\.com\/(?:archives|client\/\w+)\/([CG][A-Z0-9]{7,})/.exec(s)?.[1] ?? /^[CG][A-Z0-9]{7,}$/.exec(s)?.[0];
  return undefined;
}

function address(channel: Channel): string {
  if (!channel.address) throw new WireError('off', `${channel.name} is not connected yet`);
  return channel.address;
}

function link(channel: Channel, remoteId: string): { url?: string } {
  const guild = channel.kind === 'discord' && /channels\/(\d+)\//.exec(channel.url ?? '')?.[1];
  if (guild) return { url: `https://discord.com/channels/${guild}/${channel.address}/${remoteId}` };
  const open = channel.kind === 'telegram' && /t\.me\/(\w+)$/.exec(channel.url ?? '')?.[1];
  if (open) return { url: `https://t.me/${open}/${remoteId}` };
  if (channel.kind === 'slack' && channel.url) {
    const [ts = '', thread] = remoteId.split('@');
    return { url: `${channel.url}/p${ts.replace('.', '')}${thread ? `?thread_ts=${thread}&cid=${channel.address}` : ''}` };
  }
  const inside = channel.kind === 'telegram' && /^-100(\d+)$/.exec(channel.address ?? '')?.[1];
  return inside ? { url: `https://t.me/c/${inside}/${remoteId}` } : {};
}
