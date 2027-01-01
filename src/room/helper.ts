import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Channel } from '../shared/room.js';
import { SECRET } from '../server/secret.js';
import { amend, store } from '../server/store.js';
import type { Heard, Sent } from './channels.js';
import { now, personKey } from './state.js';
import { type Wire, WireError } from './wire.js';

/**
 * WhatsApp groups have no bots. A small program on the organiser's own computer (see /helper) is
 * linked to their WhatsApp the way WhatsApp Web is. It holds the login, we never see it. The two
 * sides share one mailbox per group: we leave jobs in it, the program takes them and leaves results.
 */

export interface Job {
  id: string;
  do: 'post' | 'edit' | 'remove' | 'pin' | 'unpin' | 'poll';
  text?: string;
  /** The answers of a poll. */
  options?: string[];
  /** The message to answer, edit or remove. */
  target?: string;
  /** Without that message it is not sent at all. */
  only?: true;
}
interface Slot extends Job {
  state: 'waiting' | 'taken' | 'done';
  at: string;
  result?: { ok: boolean; remoteId?: string; error?: string };
}
export interface Mailbox {
  /** When the program last asked. */
  seenAt: string;
  jobs: Slot[];
}

const box = (channelId: string): string => `helper/${channelId}.json`;
const sign = (roomId: string, channelId: string): string => createHmac('sha256', SECRET).update(`helper:${roomId}:${channelId}`).digest('base64url').slice(0, 24);

/**
 * One key links the program to the whole desk, for one member of the crew. With it, the program can say which
 * groups this person switched on, and gets the key of each of those groups. Then every group has its own mailbox.
 */
const DESK = 'whatsapp-';
export const deskKey = (roomId: string, memberId: string): string => helperKey(roomId, DESK + memberId);
/** Whose WhatsApp this is, when the key opens a whole desk. */
export const deskOf = (place: { channelId: string }): string | undefined => (place.channelId.startsWith(DESK) ? place.channelId.slice(DESK.length) : undefined);

/** Opens one group of one room, and nothing else. */
export const helperKey = (roomId: string, channelId: string): string => `${roomId}.${channelId}.${sign(roomId, channelId)}`;
export function openedBy(key: string): { roomId: string; channelId: string } | undefined {
  const [roomId = '', channelId = '', given = ''] = key.split('.');
  const want = sign(roomId, channelId);
  return given.length === want.length && timingSafeEqual(Buffer.from(given), Buffer.from(want)) ? { roomId, channelId } : undefined;
}

/** A name and a short id. Never a phone number. */
const Group = z.object({ name: z.string().trim().min(1).max(120), id: z.string().regex(/^[\w-]{8,64}$/) });

/** Without `group`: only tell me what is on. */
export const Switch = z.object({ group: Group.optional(), on: z.boolean().optional(), auto: z.boolean().optional() });
export type Switch = z.infer<typeof Switch>;

export const Poll = z.object({
  group: Group.optional(),
  heard: z
    .array(
      z.object({
        id: z.string().min(1).max(120),
        who: z.string().max(60),
        /** The same for all messages of one person. Made on that computer, so nobody can turn it back into a number. */
        from: z.string().max(40).optional(),
        text: z.string().min(1).max(4_000),
        at: z.iso.datetime(),
        /** Written by the organiser by hand. */
        mine: z.boolean().optional(),
        /** The message it answers. */
        replyTo: z.string().max(120).optional(),
      }),
    )
    .max(60)
    .default([]),
  /** How our polls stand. The votes are opened on that computer, and only the numbers come here. */
  votes: z.array(z.object({ id: z.string().max(120), counts: z.array(z.number().int().min(0).max(5_000)).max(12) })).max(10).default([]),
  /** How many people came into the group. No names, because WhatsApp only gives a number. */
  joined: z.number().int().min(0).max(500).default(0),
  /** The messages are from before the program was connected. */
  old: z.boolean().default(false),
  results: z.array(z.object({ id: z.string().max(60), ok: z.boolean(), remoteId: z.string().max(120).optional(), error: z.string().max(200).optional() })).max(50).default([]),
});
export type Poll = z.infer<typeof Poll>;

async function edit<T>(channelId: string, change: (m: Mailbox) => T): Promise<T> {
  const done = await amend<Mailbox, T>(box(channelId), () => ({ seenAt: '1970-01-01T00:00:00.000Z', jobs: [] }), (mail) => {
    const out = change(mail);
    // Finished jobs stay for a while, so that a late reader still finds the result.
    mail.jobs = mail.jobs.filter((j) => Date.now() - Date.parse(j.at) < 10 * 60_000).slice(-60);
    return out;
  });
  if (!done) throw new WireError('busy', 'WhatsApp is busy. Try again in a minute');
  return done.out;
}

/** The program writes at least this often while it runs. */
const BEAT_MS = 30_000;
export const awake = (mail: Mailbox | undefined): boolean => !!mail && Date.now() - Date.parse(mail.seenAt) < 3 * BEAT_MS;
export const mailbox = (channelId: string): Promise<Mailbox | undefined> => store.read<Mailbox>(box(channelId));
export const closeMailbox = (channelId: string): Promise<boolean> => store.remove(box(channelId));

/** The program was heard from, for example because somebody switched a group on in its window. */
export const heardOf = (channelId: string): Promise<void> => edit(channelId, (m) => void (m.seenAt = now()));

/** One visit of the program: it brings results, and takes the jobs that wait. Most visits find nothing and write nothing. */
export async function visit(channelId: string, results: Poll['results']): Promise<Job[]> {
  const mail = await mailbox(channelId);
  const quiet = !!mail && !results.length && !mail.jobs.some((j) => j.state === 'waiting') && Date.now() - Date.parse(mail.seenAt) < BEAT_MS;
  if (quiet) return [];
  return edit(channelId, (m) => {
    m.seenAt = now();
    for (const { id, ...result } of results) {
      const job = m.jobs.find((j) => j.id === id);
      if (job) Object.assign(job, { state: 'done', result });
    }
    return m.jobs
      .filter((j) => j.state === 'waiting')
      .map((j): Job => {
        j.state = 'taken';
        return { id: j.id, do: j.do, ...(j.text && { text: j.text }), ...(j.options && { options: j.options }), ...(j.target && { target: j.target }), ...(j.only && { only: j.only }) };
      });
  });
}

/** Leave a job and wait for the result. */
export async function ask(wire: Wire, channel: Channel, what: string, job: Omit<Job, 'id'> & { id?: string }): Promise<Sent> {
  const began = Date.now();
  const log = (status: number, outcome: 'ok' | 'failed', note?: string): void => wire.note({ via: 'helper', service: 'WhatsApp', what, status, ms: Date.now() - began, outcome, ...(note && { note }) });
  if (channel.state === 'pairing') {
    log(403, 'failed', 'The group is off');
    throw new WireError('refused', 'This group is off. Turn it on first, under My WhatsApp groups');
  }
  if (!awake(await mailbox(channel.id))) {
    log(503, 'failed', 'The helper is not running');
    throw new WireError('down', 'The WhatsApp program is not running. Start it on your computer, then try again');
  }
  const id = job.id ?? randomUUID();
  await edit(channel.id, (m) => {
    // The same job twice is one job, also when the first try was cut off.
    if (!m.jobs.some((j) => j.id === id && (j.state !== 'done' || j.result?.ok))) m.jobs = [...m.jobs.filter((j) => j.id !== id), { ...job, id, state: 'waiting', at: now() }];
  });
  const until = began + wire.patience(40_000);
  while (Date.now() < until) {
    await wire.rest(600);
    const slot = (await mailbox(channel.id))?.jobs.find((j) => j.id === id);
    if (slot?.state !== 'done') continue;
    if (slot.result?.ok) {
      log(200, 'ok');
      return { remoteId: slot.result.remoteId ?? job.target ?? '' };
    }
    const why = slot.result?.error || 'WhatsApp refused it';
    log(400, 'failed', why);
    throw new WireError(/^Their question could not be found/.test(why) ? 'gone' : 'refused', why, 400);
  }
  const taken = await edit(channel.id, (m) => {
    const slot = m.jobs.find((j) => j.id === id);
    if (slot?.state === 'waiting') m.jobs = m.jobs.filter((j) => j !== slot);
    return slot?.state !== 'waiting';
  });
  log(504, 'failed', taken ? 'No result. It may have arrived, so we do not send it twice' : 'The helper did not pick it up');
  throw taken ? new WireError('maybe', 'WhatsApp did not confirm it. The message may have arrived. Look before you send it again') : new WireError('down', 'The WhatsApp program did not pick it up. Check that it is running, then try again');
}

export const heardFrom = (channel: Channel, list: Poll['heard'], old: boolean): Heard[] =>
  list.map((m) => ({ id: `${channel.id}-${m.id}`, remoteId: m.id, channelId: channel.id, who: m.who.trim() || 'Somebody', ...(m.from && { from: personKey('whatsapp', m.from) }), text: m.text, at: m.at, bot: false, ...(m.mine && { mine: true }), ...(m.replyTo && { under: m.replyTo }), ...(old && { old: true }) }));
