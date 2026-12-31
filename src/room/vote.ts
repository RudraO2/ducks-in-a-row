import { createHmac } from 'node:crypto';
import type { Channel, Room, Vote, VotePlace } from '../shared/room.js';
import { SECRET } from '../server/secret.js';
import { store } from '../server/store.js';
import type { Count, Sent } from './channels.js';
import { broken, clockKey } from './connect.js';
import { Context, Refusal } from './context.js';
import { announce, chats, setFact } from './plan.js';
import { tellCrew } from './push.js';
import { factOf, newKey, now } from './state.js';
import { WireError } from './wire.js';

/**
 * One question for everybody, wherever they are. Discord, Telegram and WhatsApp each get their own
 * poll. Everybody else votes on the event page. We add all of it up, and the winner can become a fact.
 */

const MOST = 10;
/** Discord allows 55 letters for an answer. */
const LONG = 55;
/** Everybody without a poll of their own. */
export const PAGE = 'public';
const pollPlace = (pollId: string): string => `telegram-poll/${pollId}.json`;
interface Place {
  roomId: string;
  voteId: string;
  channelId: string;
}

const POLLS = new Set(['discord', 'telegram', 'whatsapp']);
const native = (c: Channel): boolean => c.mode === 'practice' || (c.mode === 'live' && POLLS.has(c.kind));

export const totals = (v: Vote): number[] => v.options.map((_, i) => v.places.reduce((n, p) => n + (p.counts[i] ?? 0), 0));
/** The option with the most votes. Nothing while nobody has voted, or when two are level. */
export function winner(v: Vote): number | undefined {
  const all = totals(v);
  const most = Math.max(...all);
  return most > 0 && all.filter((n) => n === most).length === 1 ? all.indexOf(most) : undefined;
}
export const people = (v: Vote): number => totals(v).reduce((a, b) => a + b, 0);
export const inWords = (v: Vote): string => {
  const best = winner(v);
  const n = people(v);
  return best === undefined ? (n ? `No clear winner after ${n} votes` : 'Nobody voted') : `${v.options[best]} won with ${totals(v)[best]} of ${n} ${n === 1 ? 'vote' : 'votes'}`;
};

const voteOf = (room: Room, id: string): Vote => {
  const v = room.votes?.find((v) => v.id === id);
  if (!v) throw new Refusal('That vote is not here any more');
  return v;
};

export function readOptions(raw: string[]): string[] {
  const seen = new Set<string>();
  return raw.map((o) => o.trim().replace(/\s+/g, ' ').slice(0, LONG).trim()).filter((o) => o && !seen.has(o.toLowerCase()) && seen.add(o.toLowerCase()));
}

export async function startVote(ctx: Context, a: { question: string; options: string[]; minutes?: number | undefined; channelIds?: string[] | undefined; factId?: string | undefined }): Promise<string> {
  const { room } = await ctx.read();
  const question = a.question.trim().slice(0, 280);
  const options = readOptions(a.options);
  if (!question) throw new Refusal('Write the question first');
  if (options.length < 2) throw new Refusal('Give people at least two answers to choose from');
  if (options.length > MOST) throw new Refusal(`At most ${MOST} answers, because Discord does not take more`);
  if ((room.votes ?? []).filter((v) => v.state === 'open').length >= 5) throw new Refusal('Five votes are open already. Close one first');
  const where = chats(room).filter((c) => !a.channelIds?.length || a.channelIds.includes(c.id));
  if (!where.length) throw new Refusal('Connect a channel first');
  const id = newKey();
  const closes = new Date(Date.now() + Math.min(30 * 1_440, Math.max(5, a.minutes ?? 1_440)) * 60_000).toISOString();
  const none = options.map(() => 0);
  const vote: Vote = {
    id, question, options, by: ctx.by, at: now(), closes, state: 'open',
    ...(a.factId && factOf(room, a.factId) && { factId: a.factId }),
    places: [
      ...where.map((c): VotePlace => ({ channelId: c.id, state: c.mode === 'hand' ? 'hand' : 'ready', counts: none, ...(!native(c) && { text: byLink(ctx, room.id, question, options) }) })),
      { channelId: PAGE, state: 'done', counts: none },
    ],
  };
  await ctx.save(({ room }) => void (room.votes ??= []).push(vote));
  if (!room.practice) await store.write(clockKey(ctx.id), 1);
  await post(ctx, id);
  return id;
}

const byLink = (ctx: Context, roomId: string, question: string, options: string[]): string => `${question}\n${options.map((o) => `• ${o}`).join('\n')}\nVote here: ${ctx.home ?? ''}/e/${roomId}#vote`;

/** Put the poll in every channel where it is not yet. One that fails does not stop the others. */
async function post(ctx: Context, voteId: string): Promise<void> {
  const { room } = await ctx.read();
  const vote = voteOf(room, voteId);
  await Promise.all(
    vote.places.filter((p) => p.state === 'ready').map(async (p) => {
      const channel = room.channels.find((c) => c.id === p.channelId);
      const settle = (more: Partial<VotePlace>): Promise<void> =>
        ctx.save(({ room }) => {
          const place = voteOf(room, voteId).places.find((x) => x.channelId === p.channelId);
          if (place) Object.assign(place, more);
        });
      if (!channel) return settle({ state: 'failed', note: 'This channel was removed' });
      const once = `${voteId}${channel.id}`.slice(0, 25);
      try {
        const sent: Sent & { pollId?: string } = p.text ? await ctx.send(room, channel, p.text, { once }) : await ctx.poll(channel, vote, once);
        if (sent.pollId) await store.write(pollPlace(sent.pollId), { roomId: ctx.id, voteId, channelId: channel.id } satisfies Place);
        await ctx.save(({ room }) => {
          const place = voteOf(room, voteId).places.find((x) => x.channelId === p.channelId)!;
          Object.assign(place, { state: 'done', ...(sent.remoteId && { remoteId: sent.remoteId }), ...(sent.url && { url: sent.url }) });
          delete place.note;
          if (!room.posts.some((x) => x.id === `${voteId}-${channel.id}`))
            room.posts.push({ id: `${voteId}-${channel.id}`, channelId: channel.id, at: now(), text: p.text ?? `${vote.question}\n${vote.options.map((o) => `• ${o}`).join('\n')}`, kind: 'vote', state: 'sent', mentions: [], ...(sent.remoteId && { remoteId: sent.remoteId }), ...(sent.url && { url: sent.url }) });
        });
      } catch (error) {
        if (!(error instanceof WireError)) console.error(error);
        await settle({ state: 'failed', note: error instanceof WireError ? error.message : 'Something broke on our side' });
        if (error instanceof WireError && ['gone', 'login'].includes(error.trouble)) await broken(ctx, channel, error.message);
      }
    }),
  );
}

/** Put a fresh count into a vote. Numbers from a service replace the older ones, they are never added twice. */
export function tally(room: Room, voteId: string, channelId: string, count: Pick<Count, 'counts'>): boolean {
  const vote = room.votes?.find((v) => v.id === voteId);
  const place = vote?.places.find((p) => p.channelId === channelId);
  if (!vote || !place || vote.picked !== undefined) return false;
  const counts = vote.options.map((_, i) => Math.max(0, Math.round(count.counts[i] ?? 0)));
  if (counts.every((n, i) => n === place.counts[i])) return false;
  place.counts = counts;
  return true;
}

/** Telegram tells us about each vote, but only with the id of its poll. */
export async function fromPoll(poll: { id: string; options?: { voter_count?: number }[] }, make: (roomId: string) => Context): Promise<void> {
  const place = await store.read<Place>(pollPlace(poll.id));
  if (!place) return;
  const ctx = make(place.roomId);
  await ctx.save(({ room }) => tally(room, place.voteId, place.channelId, { counts: (poll.options ?? []).map((o) => o.voter_count ?? 0) }));
}

const lately = new Map<string, number>();
/** Ask the services for the numbers, and end the votes whose time is over. */
export async function countVotes(ctx: Context): Promise<void> {
  const { room } = await ctx.read();
  const open = (room.votes ?? []).filter((v) => v.state === 'open');
  if (!open.length) return;
  if (room.practice) await ctx.save(({ room }) => pretend(room));
  await Promise.all(
    open.flatMap((v) =>
      v.places.filter((p) => p.state === 'done' && p.remoteId).map(async (p) => {
        const channel = room.channels.find((c) => c.id === p.channelId);
        // Telegram and the WhatsApp program tell us by themselves.
        if (channel?.kind !== 'discord' || channel.mode !== 'live') return;
        const key = `${v.id}${p.channelId}`;
        if (Date.now() - (lately.get(key) ?? 0) < 15_000) return;
        lately.set(key, Date.now());
        const count = await ctx.count(channel, p.remoteId!, v.options.length).catch(() => undefined);
        if (count && count.counts.some((n, i) => n !== p.counts[i])) await ctx.save(({ room }) => tally(room, v.id, p.channelId, count));
      }),
    ),
  );
  for (const v of open) if (Date.parse(v.closes) <= Date.now()) await closeVote(ctx, v.id);
}

/** End it everywhere, count one last time, and tell the crew. */
export async function closeVote(ctx: Context, voteId: string): Promise<void> {
  // Whoever closes it first does the work.
  const vote = await ctx.save(({ room }) => {
    const v = voteOf(room, voteId);
    if (v.state !== 'open') return undefined;
    Object.assign(v, { state: 'closed', closedAt: now() });
    return structuredClone(v);
  });
  if (!vote) return;
  const { room } = await ctx.read();
  await Promise.all(
    vote.places.filter((p) => p.state === 'done' && p.remoteId && !p.text).map(async (p) => {
      const channel = room.channels.find((c) => c.id === p.channelId);
      if (!channel || channel.kind === 'whatsapp') return;
      try {
        const count = await ctx.endPoll(channel, p.remoteId!, vote.options.length);
        if (count) await ctx.save(({ room }) => tally(room, voteId, p.channelId, count));
      } catch (error) {
        const words = error instanceof WireError ? error.message : 'Something broke on our side';
        await ctx.save(({ room }) => {
          const place = voteOf(room, voteId).places.find((x) => x.channelId === p.channelId);
          if (place) place.note = `The poll there may still be open: ${words}`;
        });
      }
    }),
  );
  const done = voteOf((await ctx.read()).room, voteId);
  if (ctx.by === 'Ducks') await tellCrew(ctx.id, { title: inWords(done), body: done.question, url: `/desk/${ctx.id}`, tag: voteId }, ctx.home).catch((error: unknown) => console.error(error));
}

/** The crew decides. From then on the answer is a fact, and everybody hears it. */
async function settle(ctx: Context, voteId: string, option: number): Promise<string> {
  const { room } = await ctx.read();
  const vote = voteOf(room, voteId);
  const value = vote.options[option];
  if (value === undefined) throw new Refusal('Choose one of the answers');
  if (vote.picked !== undefined) throw new Refusal('This was decided already');
  if (vote.state === 'open') await closeVote(ctx, voteId);
  const v = voteOf((await ctx.read()).room, voteId);
  const [n, all] = [totals(v)[option]!, people(v)];
  const news = `The vote is over. ${v.question} ${value}${all ? `, with ${n} of ${all} ${all === 1 ? 'vote' : 'votes'}` : ''}`;
  const made = await setFact(ctx, v.factId ? { factId: v.factId, value, wish: news } : { topic: topicOf(v.question), question: v.question, value });
  const planId = made.planId ?? (await announce(ctx, news, v.places.map((p) => p.channelId).filter((id) => id !== PAGE), `${topicOf(v.question)}: ${value}`));
  await ctx.save(({ room }) => void (voteOf(room, voteId).picked = option));
  return planId;
}
/** "When should lunch be?" and "Pizza or rice for lunch?" both become "Lunch". A person can rename it. */
export const topicOf = (question: string): string => {
  const about = /\bor\b.*\bfor (?:the |our |your )?((?:\S+ ){0,2}\S+?)\s*[?？]/i.exec(question)?.[1];
  if (about) return about.charAt(0).toUpperCase() + about.slice(1);
  const kept = question.replace(/[?？].*$/s, '').split(/\s+/).filter((w) => !/^(when|what|where|which|who|how|should|shall|do|does|did|is|are|will|would|can|could|be|we|you|the|a|an|to|for|of|it|our|your|want|like|prefer|have|has)$/i.test(w));
  const words = (kept.length ? kept : question.split(/\s+/)).slice(0, 3).join(' ').slice(0, 60);
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export async function onVote(ctx: Context, a: { voteId: string; to: 'close' | 'retry' | 'settle' | 'drop' | 'pasted'; option?: number | undefined; channelId?: string | undefined }): Promise<{ planId?: string }> {
  if (a.to === 'close') await closeVote(ctx, a.voteId);
  else if (a.to === 'settle') return { planId: await settle(ctx, a.voteId, a.option ?? -1) };
  else if (a.to === 'drop') {
    await closeVote(ctx, a.voteId);
    await ctx.save(({ room, own }) => {
      room.votes = (room.votes ?? []).filter((v) => v.id !== a.voteId);
      delete own.ballots?.[a.voteId];
    });
  } else {
    await ctx.save(({ room }) => {
      const v = voteOf(room, a.voteId);
      if (v.state !== 'open') throw new Refusal('This vote is closed');
      for (const p of v.places) {
        if (a.to === 'retry' && p.state === 'failed') p.state = 'ready';
        if (a.to === 'pasted' && p.state === 'hand' && p.channelId === a.channelId) p.state = 'done';
      }
    });
    if (a.to === 'retry') await post(ctx, a.voteId);
  }
  return {};
}

/** A vote on the event page. The browser keeps a random word, so the same person can change their mind but not vote twice. */
export async function castOnPage(ctx: Context, a: { voteId: string; option: number; voter: string }): Promise<void> {
  const who = createHmac('sha256', SECRET).update(`vote:${a.voteId}:${a.voter}`).digest('base64url').slice(0, 16);
  await ctx.save(({ room, own }) => {
    const v = voteOf(room, a.voteId);
    if (v.state !== 'open' || Date.parse(v.closes) <= Date.now()) throw new Refusal('This vote is closed');
    if (v.options[a.option] === undefined) throw new Refusal('Choose one of the answers');
    const box = ((own.ballots ??= {})[a.voteId] ??= {});
    if (!(who in box) && Object.keys(box).length >= 5_000) throw new Refusal('This page can not take more votes');
    box[who] = a.option;
    tally(room, a.voteId, PAGE, { counts: v.options.map((_, i) => Object.values(box).filter((x) => x === i).length) });
  });
}

/** The made-up people of the practice event vote too, a few at a time. */
function pretend(room: Room): void {
  for (const v of room.votes ?? []) {
    if (v.state !== 'open') continue;
    const age = Date.now() - Date.parse(v.at);
    for (const [k, p] of v.places.entries()) {
      const channel = room.channels.find((c) => c.id === p.channelId);
      if (channel?.mode !== 'practice' || p.state !== 'done') continue;
      const want = Math.min(5 + ((k * 4) % 9), Math.floor(age / 2_500));
      for (let n = p.counts.reduce((a, b) => a + b, 0); n < want; n++) {
        // The second answer is a little more popular. The same vote always goes the same way.
        const dice = createHmac('sha256', v.id).update(`${p.channelId}${n}`).digest()[0]! / 256;
        const i = dice < 0.5 ? Math.min(1, v.options.length - 1) : Math.floor(((dice - 0.5) / 0.5) * v.options.length);
        p.counts = p.counts.map((c, j) => c + (i === j ? 1 : 0));
      }
    }
  }
}
