import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Card, Fact, Line, Message, Plan, Room, Said } from '../shared/room.js';
import { SECRET } from '../server/secret.js';
import { store } from '../server/store.js';

/** One file per room. Two people and a clock can change it at the same time, so every change is tried again on the newest version. */

export interface Private {
  /** Which question of the last check a fact came from. Needed to find the words on other pages. */
  questions: Record<string, string>;
  /** Phones that want to know about new cards. */
  push: { endpoint: string; keys: { p256dh: string; auth: string }; who: string }[];
  /** Messages already handled, newest last, so that nothing is answered twice. */
  seen: string[];
  /** Who voted on the event page, by vote. The names are scrambled words, nobody can be found with them. */
  ballots?: Record<string, Record<string, number>>;
  /** New people who are not greeted yet, by channel, and when the last greeting went out. */
  arrived?: Record<string, { names: string[]; at?: string }>;
  /** The last day the crew got its summary. */
  digested?: string;
}
export interface SavedRoom {
  room: Room;
  own: Private;
}

export const newKey = (): string => randomBytes(6).toString('base64url');
export const now = (): string => new Date().toISOString();
const file = (id: string): string => `rooms/${id}.json`;

export async function loadRoom(id: string): Promise<SavedRoom | undefined> {
  return store.read<SavedRoom>(file(id));
}

export async function createRoom(saved: SavedRoom): Promise<void> {
  tidy(saved);
  await store.write(file(saved.room.id), saved);
}

/** Apply a small change to the newest version of a room. `edit` may run more than once, so it must not talk to anybody. */
export async function change<T>(id: string, edit: (saved: SavedRoom) => T): Promise<{ saved: SavedRoom; out: T }> {
  for (let tries = 0; tries < 12; tries++) {
    const entry = await store.entry<SavedRoom>(file(id));
    if (!entry) throw new Error('There is no room with that address');
    const saved = entry.value;
    const out = edit(saved);
    saved.room.updatedAt = now();
    tidy(saved);
    if (await store.write(file(id), saved, entry.version)) return { saved, out };
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 120 * (tries + 1)));
  }
  throw new Error('Too many people changed this at the same moment. Try again');
}

/** Keep the file small. What needs a person is never dropped. */
function tidy({ room, own }: SavedRoom): void {
  const open = (c: Card): boolean => c.state === 'open';
  if (room.cards.length > 200) room.cards = [...room.cards.filter(open), ...room.cards.filter((c) => !open(c)).slice(-120)];
  room.log = room.log.slice(-250);
  if (room.chat) room.chat = recent(room);
  if (room.follows) room.follows = [...room.follows.filter((f) => f.state === 'open' || f.state === 'watching'), ...room.follows.filter((f) => f.state === 'solved' || f.state === 'closed').slice(-40)];
  if (room.orders) room.orders = room.orders.filter((o) => o.state !== 'dropped').slice(-12);
  if (room.votes) room.votes = [...room.votes.filter((v) => v.state === 'closed').slice(-12), ...room.votes.filter((v) => v.state === 'open')];
  if (own.ballots) for (const id of Object.keys(own.ballots)) if (!room.votes?.some((v) => v.id === id && v.picked === undefined)) delete own.ballots[id];
  room.posts = room.posts.slice(-400);
  room.plans = room.plans.filter((p: Plan) => p.state !== 'dropped').slice(-60);
  own.seen = own.seen.slice(-2_000);
}

const KEEP_MS = 3 * 86_400_000;
/** The last 60 messages of each channel, and nothing older than three days. A practice event has no real people in it. */
function recent(room: Room): Said[] {
  const count = new Map<string, number>();
  return (room.chat ?? [])
    .toReversed()
    .filter((m) => {
      const n = (count.get(m.channelId) ?? 0) + 1;
      count.set(m.channelId, n);
      return n <= 60 && (room.practice || Date.now() - Date.parse(m.at) < KEEP_MS);
    })
    .toReversed();
}

/** One person on one service. The account behind it stays with the service. */
export const personKey = (service: string, account: string): string => createHmac('sha256', SECRET).update(`person:${service}:${account}`).digest('base64url').slice(0, 12);

export const factOf = (room: Room, id: string): Fact | undefined => room.facts.find((f) => f.id === id);
/** The chat forgets after a while. A card keeps what was asked, and so does our answer. */
export const messageOf = (room: Room, id: string | undefined): Message | undefined => room.chat?.find((m) => m.id === id) ?? [...room.cards.map((c) => c.messages), ...room.posts.map((p) => p.for ?? [])].flat().find((m) => m.id === id);
export const logTo = (room: Room, line: Omit<Line, 'id' | 'at'>): Line => {
  const full: Line = { id: newKey(), at: now(), ...line };
  room.log.push(full);
  return full;
};

/** A key opens one room for one person. It can be worked out again from the id, so none is stored. */
const sign = (text: string): string => createHmac('sha256', SECRET).update(text).digest('base64url').slice(0, 24);
export const keyFor = (roomId: string, memberId: string): string => `${memberId}.${sign(`room:${roomId}:${memberId}`)}`;
export function memberBy(room: Room, key: string): Room['crew'][number] | undefined {
  const [memberId = '', given = ''] = key.split('.');
  const want = sign(`room:${room.id}:${memberId}`);
  if (given.length !== want.length || !timingSafeEqual(Buffer.from(given), Buffer.from(want))) return undefined;
  return room.crew.find((c) => c.id === memberId);
}
