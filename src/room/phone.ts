import { z } from 'zod';
import type { Phone, PhonePress, Room } from '../shared/room.js';
import { amend, store } from '../server/store.js';
import { Refusal } from './context.js';
import { deskKey } from './helper.js';
import { newKey, now } from './state.js';

/**
 * The organiser's WhatsApp at the desk: the code to scan, their groups, and a switch for each of them.
 *
 * WhatsApp wants a connection that stays open, and a hosted function ends after minutes. So a small program holds
 * the connection (see /helper). It comes by every few seconds, shows what it sees while its owner looks, and takes
 * away what was pressed. Every member of the crew has a window of their own. Nobody sees the groups of another one.
 */

const GroupId = z.string().regex(/^[\w-]{8,64}$/);

/** What the program brings. */
export const Shown = z.object({
  state: z.enum(['starting', 'qr', 'on', 'off']),
  qr: z.string().max(20_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/).optional(),
  who: z.string().max(80).optional(),
  paused: z.boolean().optional(),
  /** Left out when nothing changed since the last visit. */
  groups: z.array(z.object({ id: GroupId, name: z.string().max(120), size: z.number().int().min(0).max(100_000), on: z.boolean(), auto: z.boolean() })).max(2_000).optional(),
  wrong: z.string().max(300).optional(),
  /** Presses it is done with. */
  did: z.array(z.string().max(40)).max(50).default([]),
});
export type Shown = z.infer<typeof Shown>;

export const Press: z.ZodType<PhonePress> = z.discriminatedUnion('do', [
  z.object({ do: z.literal('group'), group: GroupId, on: z.boolean().optional(), auto: z.boolean().optional(), back: z.number().int().min(0).max(7).optional() }),
  z.object({ do: z.literal('pause'), paused: z.boolean() }),
  z.object({ do: z.literal('refresh') }),
  z.object({ do: z.literal('unlink') }),
]) as z.ZodType<PhonePress>;

interface Window {
  /** When the program last came by. */
  seenAt: string;
  /** When its owner last looked. */
  lookedAt: string;
  shown?: Omit<Shown, 'did'>;
  presses: { id: string; at: string; taken?: true; press: PhonePress }[];
}

const FOLDER = 'phone/';
const file = (roomId: string, memberId: string): string => `${FOLDER}${roomId}.${memberId}.json`;
const edit = async <T>(key: string, change: (w: Window) => T): Promise<T> => {
  const done = await amend<Window, T>(key, () => ({ seenAt: '1970-01-01T00:00:00.000Z', lookedAt: '1970-01-01T00:00:00.000Z', presses: [] }), change);
  if (!done) throw new Refusal('WhatsApp is busy. Try again in a moment');
  return done.out;
};
const within = (at: string, ms: number): boolean => Date.now() - Date.parse(at) < ms;
/** The desk asks every second and a half while the panel is open. */
const looking = (w: Window): boolean => within(w.lookedAt, 15_000);
/** The program comes by at least every eight seconds. */
const running = (w: Window): boolean => within(w.seenAt, 26_000);
/** The code and the names of groups are only kept while their owner looks. */
const bare = (w: Window): void => void (w.shown &&= { state: w.shown.state });

const view = (room: Room, memberId: string, home: string, w: Window | undefined): Phone => {
  const here = !!w?.shown && running(w);
  return { ...(here ? w!.shown! : {}), state: here ? w!.shown!.state : 'away', start: `npm start ${home}/w/${deskKey(room.id, memberId)}`, waiting: w?.presses.map((p) => p.press) ?? [] };
};

/** The panel at the desk is open. */
export async function look(room: Room, memberId: string, home: string): Promise<Phone> {
  if (room.practice) throw new Refusal('This is the practice event. Start your own event to connect real groups');
  const key = file(room.id, memberId);
  const w = await store.read<Window>(key);
  if (!w || !within(w.lookedAt, 4_000)) await edit(key, (w) => void (w.lookedAt = now()));
  return view(room, memberId, home, w);
}

/** Somebody pressed a switch at the desk. The program does it on its next visit. */
export async function press(room: Room, memberId: string, press: PhonePress, home: string): Promise<Phone> {
  return view(room, memberId, home, await edit(file(room.id, memberId), (w) => {
    if (!running(w)) throw new Refusal('The program on your computer is not running. Start it, then try again');
    w.lookedAt = now();
    delete w.shown?.wrong;
    w.presses = [...w.presses, { id: newKey(), at: now(), press }].slice(-30);
    return w;
  }));
}

/** The program comes by. Most visits bring nothing new, and then nothing is written. */
export async function come(place: { roomId: string }, memberId: string, input: Shown): Promise<{ look: boolean; presses: { id: string; press: PhonePress }[] }> {
  const { did, ...shown } = input;
  const key = file(place.roomId, memberId);
  const saved = await store.read<Window>(key);
  const open = !!saved && looking(saved);
  if (saved?.shown && !did.length && !shown.groups && !saved.presses.length && within(saved.seenAt, open ? 6_000 : 14_000)) {
    const { groups, ...last } = saved.shown;
    if (open ? groups && JSON.stringify(last) === JSON.stringify(shown) : !groups && !last.qr && last.state === shown.state) return { look: open, presses: [] };
  }
  return edit(key, (w) => {
    w.seenAt = now();
    w.presses = w.presses.filter((p) => !did.includes(p.id) && within(p.at, 60_000));
    const look = looking(w) || w.presses.length > 0;
    w.shown = { ...(w.shown?.groups && { groups: w.shown.groups }), ...shown };
    if (!look) bare(w);
    const fresh = w.presses.filter((p) => !p.taken);
    for (const p of fresh) p.taken = true;
    return { look, presses: fresh.map(({ id, press }) => ({ id, press })) };
  });
}

/** The program was closed while the list was open. The clock takes the names away. */
export async function forget(): Promise<void> {
  for (const key of await store.keys(FOLDER)) {
    const w = await store.read<Window>(key);
    if (w && !looking(w) && (w.shown?.groups || w.shown?.qr)) await edit(key, bare);
  }
}
