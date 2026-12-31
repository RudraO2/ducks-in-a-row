import type { Room } from '../shared/room.js';
import { store } from '../server/store.js';
import { clockKey } from './connect.js';
import { Context, Refusal } from './context.js';
import { left, momentOf } from './facts.js';
import { announce } from './plan.js';
import { tellCrew } from './push.js';
import { factOf } from './state.js';
import { people, totals, winner } from './vote.js';

/** The day in a few lines. For the crew once an evening, or as a message for everybody who missed it. */

const DAY = 86_400_000;
const many = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

export interface Day {
  questions: number;
  alone: number;
  waiting: number;
  changed: { topic: string; from: string; to: string }[];
  asked: { title: string; answer: string }[];
  next?: { topic: string; value: string; in: string };
}
export function dayOf(room: Room, since = Date.now() - DAY): Day {
  const lately = (at?: string): boolean => !!at && Date.parse(at) > since;
  const done = room.cards.filter((c) => c.kind === 'question' && c.state === 'done' && lately(c.doneAt));
  const next = room.facts.map((f) => ({ f, at: momentOf(f, room.zone) })).filter((x): x is { f: typeof x.f; at: number } => x.f.state === 'set' && !!x.at && x.at > Date.now()).sort((a, b) => a.at - b.at)[0];
  const changed = room.facts.filter((f) => f.value && f.history.some((h) => lately(h.at)) && f.history.find((h) => lately(h.at))!.from !== f.value);
  // One line for each subject: what changed today is told already, and ten questions about lunch are one.
  const told = new Set(changed.map((f) => f.id));
  const asked = done.filter((c) => c.answer).sort((a, b) => b.messages.length - a.messages.length).filter((c) => {
    const about = (c.basis ?? []).flatMap((b) => b.factId ?? b.noteId ?? []);
    if (about.length && about.every((id) => told.has(id))) return false;
    for (const id of about) told.add(id);
    return true;
  });
  return {
    questions: done.reduce((n, c) => n + c.messages.length, 0),
    alone: done.filter((c) => c.by === 'Ducks').reduce((n, c) => n + c.messages.length, 0),
    waiting: room.cards.filter((c) => c.state === 'open' && (c.kind === 'question' || c.kind === 'care')).length,
    changed: changed.map((f) => ({ topic: f.topic, from: f.history.find((h) => lately(h.at))!.from, to: f.value })),
    asked: asked.slice(0, 4).map((c) => ({ title: c.title, answer: c.answer! })),
    ...(next && { next: { topic: next.f.topic, value: next.f.value, in: left(next.at - Date.now()) } }),
  };
}

export function inShort(day: Day): string {
  return [
    day.questions ? `${many(day.questions, 'question')} answered, ${day.alone} without you` : 'No new questions',
    day.waiting ? `${many(day.waiting, 'thing')} still ${day.waiting === 1 ? 'waits' : 'wait'} for you` : 'nothing waits for you',
    day.next && `next is ${day.next.topic} in ${day.next.in}`,
  ].filter(Boolean).join('. ').replace(/\. ([a-z])/g, (_, c: string) => `. ${c.toUpperCase()}`);
}

/** Hour and date where the event is. */
function clock(zone: string): { hour: number; date: string } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { hour: Number(p.hour), date: `${p.year}-${p.month}-${p.day}` };
}

/** Once a day, at the hour the crew chose. */
export async function evening(ctx: Context): Promise<boolean> {
  const { room, own } = await ctx.read();
  const { hour, date } = clock(room.zone);
  if (room.settings.digest === undefined || hour < room.settings.digest || own.digested === date) return false;
  const mine = await ctx.save(({ own }) => own.digested !== date && !!(own.digested = date));
  if (!mine) return false;
  await tellCrew(ctx.id, { title: `${room.title} today`, body: inShort(dayOf(room)), url: `/desk/${ctx.id}`, tag: `day-${ctx.id}` }, ctx.home);
  return true;
}

export async function chooseHour(ctx: Context, hour: number | null): Promise<void> {
  await ctx.save(({ room, own }) => {
    if (hour === null) return void delete room.settings.digest;
    room.settings.digest = hour;
    // The hour is over already, so it starts tomorrow.
    const now = clock(room.zone);
    if (now.hour >= hour) own.digested = now.date;
  });
  if (hour !== null) await store.write(clockKey(ctx.id), 1);
}

/** A message for people who did not read the chat today. Only what the crew decided or answered. */
export async function recap(ctx: Context, channelIds?: string[]): Promise<string> {
  const { room } = await ctx.read();
  const day = dayOf(room);
  const votes = (room.votes ?? []).filter((v) => v.state === 'open');
  const decided = (room.votes ?? []).filter((v) => v.picked !== undefined && Date.parse(v.closedAt ?? v.closes) > Date.now() - DAY);
  const lines = [
    ...decided.map((v) => `Decided by a vote: ${v.question} ${v.options[v.picked!]}, ${totals(v)[v.picked!]} of ${people(v)}.`),
    ...day.changed.filter((c) => !decided.some((v) => v.factId && factOf(room, v.factId)?.topic === c.topic)).map((c) => `Changed: ${c.topic} is now ${c.to}${c.from ? `, before it was ${c.from}` : ''}.`),
    ...day.asked.map((a) => `People asked: ${a.title} Answer: ${a.answer}`),
    ...votes.map((v) => {
      const best = winner(v);
      return `A vote is open: ${v.question}${best === undefined ? '' : ` ${v.options[best]} leads with ${totals(v)[best]} of ${people(v)}.`}`;
    }),
    ...(day.next ? [`Next: ${day.next.topic}, ${day.next.value}.`] : []),
  ];
  if (!day.changed.length && !day.asked.length && !votes.length && !decided.length) throw new Refusal('Nothing changed today and nobody asked anything. There is nothing to sum up yet');
  return announce(ctx, `Sum up the day for people who missed the chat. One short line for each of these, nothing else. Where people asked something, say what they asked:\n${lines.join('\n')}`, channelIds, 'Today, for people who missed it');
}
