import type { Channel, Mention, Room } from '../shared/room.js';
import { Context } from './context.js';
import { momentOf } from './facts.js';
import { newKey, now } from './state.js';
import { WireError } from './wire.js';

/**
 * New people get the few things they need. One message for everybody who came in the last while, never
 * one for each person. The one before it is removed, so a channel has a single welcome, and because it
 * is tied to the facts it is corrected like every other post.
 */

const APART_MS = 20 * 60_000;

/** The next dates first, then the short rules. Written by code, so it costs nothing and is never wrong. */
export function welcomeText(room: Room, names: string[], home?: string): { text: string; mentions: Mention[] } {
  const said = room.facts.filter((f) => f.shown && f.state === 'set' && f.value && f.value.length <= 90);
  const time = (id: string): number | undefined => momentOf(said.find((f) => f.id === id), room.zone);
  const next = said.filter((f) => (time(f.id) ?? 0) > Date.now()).sort((a, b) => time(a.id)! - time(b.id)!).slice(0, 2);
  const rules = said.filter((f) => time(f.id) === undefined).slice(0, 4 - next.length);
  const facts = [...next, ...rules];
  const known = names.filter((n) => n && n !== 'Somebody');
  const who = !known.length ? 'Welcome' : `Welcome ${known.length > 3 ? `${known.slice(0, 3).join(', ')} and ${known.length - 3} more` : known.length > 1 ? `${known.slice(0, -1).join(', ')} and ${known.at(-1)!}` : known[0]!}`;
  const text = [`${who} to ${room.title}!`, ...facts.map((f) => `${f.topic}: ${f.value}`), `Ask here any time.${home ? ` Everything else: ${home}/e/${room.id}` : ''}`].join('\n');
  return { text, mentions: facts.map((f) => ({ factId: f.id, quote: f.value })) };
}

/** Somebody came in. They are greeted at once, or together with the others a little later. */
export async function joined(ctx: Context, channelId: string, names: string[]): Promise<void> {
  if (!names.length) return;
  const wanted = await ctx.save(({ room, own }) => {
    const c = room.channels.find((c) => c.id === channelId);
    if (!room.settings.welcome || !c || c.ask || c.state !== 'on') return false;
    const wait = ((own.arrived ??= {})[channelId] ??= { names: [] });
    wait.names = [...wait.names, ...names.map((n) => n.trim().slice(0, 40))].slice(-50);
    return true;
  });
  if (wanted) await greet(ctx);
}

export async function greet(ctx: Context): Promise<void> {
  const { own, room } = await ctx.read();
  if (!room.settings.welcome || !Object.values(own.arrived ?? {}).some((a) => a.names.length)) return;
  const due = await ctx.save(({ room, own }) =>
    Object.entries(own.arrived ?? {}).flatMap(([channelId, a]): { channel: Channel; names: string[] }[] => {
      const channel = room.channels.find((c) => c.id === channelId);
      if (!a.names.length || !channel || (a.at && Date.now() - Date.parse(a.at) < APART_MS)) return [];
      own.arrived![channelId] = { names: [], at: now() };
      return [{ channel, names: a.names }];
    }),
  );
  for (const { channel, names } of due) {
    const { room } = await ctx.read();
    const { text, mentions } = welcomeText(room, names, ctx.home);
    const id = newKey();
    try {
      const sent = await ctx.send(room, channel, text, { once: `${id}${channel.id}` });
      const old = room.posts.filter((p) => p.kind === 'welcome' && p.channelId === channel.id && p.remoteId);
      await ctx.save(({ room }) => {
        room.posts = room.posts.filter((p) => !old.some((o) => o.id === p.id));
        room.posts.push({ id, channelId: channel.id, at: now(), text, mentions, kind: 'welcome', state: 'sent', ...sent });
      });
      for (const p of old) await ctx.remove(channel, p.remoteId!).catch(() => undefined);
    } catch (error) {
      // A greeting that did not arrive is not worth waking anybody. The log has it.
      if (!(error instanceof WireError)) throw error;
    }
  }
}
