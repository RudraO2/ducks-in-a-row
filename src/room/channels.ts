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
export interface Once {
  /** Same for every try to send the same thing. */
  once: string;
  replyTo?: string;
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
        body: { content: text.slice(0, 2_000), nonce: how.once.slice(0, 25), enforce_nonce: true, allowed_mentions: QUIET, flags: NO_PREVIEW, ...(how.replyTo && { message_reference: { message_id: how.replyTo, fail_if_not_exists: false } }) },
      }),
    );
    return { remoteId: str(m.id), text: str(m.content), ...link(channel, str(m.id)) };
  }
  if (channel.kind === 'telegram') {
    const m = o(
      await wire.ask({
        service: 'telegram', what, method: 'POST', path: '/sendMessage', repeatable: false,
        body: { chat_id: id, text: text.slice(0, 4_096), link_preview_options: { is_disabled: true }, ...(how.replyTo && { reply_parameters: { message_id: Number(how.replyTo), allow_sending_without_reply: true } }) },
      }),
    );
    return { remoteId: str(m.message_id), text: str(m.text), ...link(channel, str(m.message_id)) };
  }
  if (channel.kind === 'slack') {
    const m = o(await wire.ask({ service: 'slack', what, method: 'POST', path: '/chat.postMessage', repeatable: false, body: { channel: id, text: text.slice(0, 4_000), unfurl_links: false, ...(how.replyTo && { thread_ts: how.replyTo }) } }));
    return { remoteId: str(m.ts) };
  }
  if (channel.kind === 'whatsapp') return { ...(await helper.ask(wire, channel, what, { id: how.once, do: 'post', text, ...(how.replyTo && { target: how.replyTo }) })), text };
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
    await wire.ask({ service: 'slack', what, method: 'POST', path: '/chat.update', repeatable: true, body: { channel: id, ts: remoteId, text: text.slice(0, 4_000) } });
    return { remoteId };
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
    else if (channel.kind === 'slack') await wire.ask({ service: 'slack', what, method: 'POST', path: '/chat.delete', repeatable: true, body: { channel: id, ts: remoteId } });
    else if (channel.kind === 'whatsapp') await helper.ask(wire, channel, what, { do: 'remove', target: remoteId });
    else throw new WireError('off', `Remove it by hand in ${channel.name}`);
  } catch (error) {
    // Already gone is what we wanted.
    if (!(error instanceof WireError && (error.trouble === 'gone' || /is gone|to delete not found/i.test(error.message)))) throw error;
  }
}

/** Pin a message, so that nobody has to scroll for it. Not every group lets a bot do that. */
export async function pin(wire: Wire, channel: Channel, remoteId: string): Promise<void> {
  const id = address(channel);
  const what = `Pin a post in ${channel.name}`;
  if (channel.kind === 'discord') await wire.ask({ service: 'discord', what, method: 'PUT', path: '/channels/{channel_id}/messages/pins/{message_id}', params: { channel_id: id, message_id: remoteId }, repeatable: true });
  else if (channel.kind === 'telegram') await wire.ask({ service: 'telegram', what, method: 'POST', path: '/pinChatMessage', repeatable: true, body: { chat_id: id, message_id: Number(remoteId), disable_notification: true } });
  else if (channel.kind === 'slack') await wire.ask({ service: 'slack', what, method: 'POST', path: '/pins.add', repeatable: true, body: { channel: id, timestamp: remoteId } });
  else if (channel.kind === 'whatsapp') await helper.ask(wire, channel, what, { do: 'pin', target: remoteId });
}

const names = new Map<string, string>();

/** New messages, oldest first. Telegram has no such call: its messages come to us, see telegram.ts. */
export async function read(wire: Wire, channel: Channel, limit = 100): Promise<{ messages: Heard[]; cursor?: string }> {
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
    };
  }
  if (channel.kind === 'slack') {
    const got = o(await wire.ask({ service: 'slack', what, method: 'GET', path: '/conversations.history', query: { channel: id, limit: String(limit), ...(channel.cursor && { oldest: channel.cursor }) }, repeatable: true }));
    const list = (Array.isArray(got.messages) ? got.messages : []).map(o).filter((m) => str(m.ts) !== channel.cursor).reverse();
    for (const user of new Set(list.map((m) => str(m.user)).filter((u) => u && !names.has(u)))) {
      const reply = await wire.ask({ service: 'slack', what: 'Look up a name', method: 'GET', path: '/users.info', query: { user }, repeatable: true }).catch(() => ({}));
      const who = o(o(reply).user);
      names.set(user, str(who.real_name) || str(who.name) || 'Somebody');
    }
    return {
      messages: list.flatMap((m): Heard[] => {
        const text = str(m.text).trim();
        return text && (!m.subtype || m.subtype === 'thread_broadcast' || m.subtype === 'bot_message') ? [{ id: `${channel.id}-${str(m.ts)}`, remoteId: str(m.ts), channelId: channel.id, who: names.get(str(m.user)) ?? 'Somebody', ...(m.user ? { from: personKey('slack', str(m.user)) } : {}), ...(m.thread_ts && m.thread_ts !== m.ts ? { under: str(m.thread_ts) } : {}), text, at: new Date(Number(m.ts) * 1000).toISOString(), bot: !!m.bot_id }] : [];
      }),
      cursor: str(list.at(-1)?.ts) || channel.cursor,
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
    return { name: `#${str(c.name)}`, ...(c.is_member === false && { note: 'Add the bot to this channel first' }) };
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
  const inside = channel.kind === 'telegram' && /^-100(\d+)$/.exec(channel.address ?? '')?.[1];
  return inside ? { url: `https://t.me/c/${inside}/${remoteId}` } : {};
}
