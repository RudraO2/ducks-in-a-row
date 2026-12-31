import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Card, Fact, Line, Plan, Room } from '../shared/room.js';
import { store } from '../server/store.js';

/** One file per room. Two people and a clock can change it at the same time, so every change is tried again on the newest version. */

export interface Private {
  /** Which question of the last check a fact came from. Needed to find the words on other pages. */
  questions: Record<string, string>;
  /** Phones that want to know about new cards. */
  push: { endpoint: string; keys: { p256dh: string; auth: string }; who: string }[];
  /** Messages already handled, newest last, so that nothing is answered twice. */
  seen: string[];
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
  if (room.chat) room.chat = room.chat.slice(-300);
  room.posts = room.posts.slice(-400);
  room.plans = room.plans.filter((p: Plan) => p.state !== 'dropped').slice(-60);
  own.seen = own.seen.slice(-2_000);
}

export const factOf = (room: Room, id: string): Fact | undefined => room.facts.find((f) => f.id === id);
export const logTo = (room: Room, line: Omit<Line, 'id' | 'at'>): Line => {
  const full: Line = { id: newKey(), at: now(), ...line };
  room.log.push(full);
  return full;
};

/** A key opens one room for one person. It can be worked out again from the id, so none is stored. */
const SECRET = process.env.CRON_SECRET ?? process.env.DUCKS_SECRET ?? randomBytes(32).toString('hex');
const sign = (text: string): string => createHmac('sha256', SECRET).update(text).digest('base64url').slice(0, 24);
export const keyFor = (roomId: string, memberId: string): string => `${memberId}.${sign(`room:${roomId}:${memberId}`)}`;
export function memberBy(room: Room, key: string): Room['crew'][number] | undefined {
  const [memberId = '', given = ''] = key.split('.');
  const want = sign(`room:${room.id}:${memberId}`);
  if (given.length !== want.length || !timingSafeEqual(Buffer.from(given), Buffer.from(want))) return undefined;
  return room.crew.find((c) => c.id === memberId);
}
