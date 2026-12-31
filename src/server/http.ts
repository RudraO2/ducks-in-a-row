import { createHash } from 'node:crypto';
import { z } from 'zod';
import { newId } from '../engine/check.js';
import { SECRET } from './secret.js';
import { store } from './store.js';

/** What every route needs: errors with plain words, checked input, streamed answers and fair limits. */

export class Problem extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const json = (value: unknown, status = 200): Response =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export async function body<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  const text = await req.text();
  if (text.length > 400_000) throw new Problem(413, 'That is too much text for one check');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Problem(400, 'The request was not valid JSON');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new Problem(400, 'Something in the request is missing or has the wrong form');
  return parsed.data;
}


/** Even with a visitor's Produck key we still pay for the model. */
const DAILY = Number(process.env.DUCKS_DAILY_LIMIT ?? 60);
const PER_VISITOR = Number(process.env.DUCKS_VISITOR_LIMIT ?? 8);

type Kind = 'check' | 'practice' | 'fix' | 'own' | 'room' | 'ask' | 'vote' | 'open';
const isPractice = (url: string | undefined): boolean => !!url && URL.canParse(url) && /^\/practice\/[\w-]+\/\w+$/.test(new URL(url).pathname);
/** Playing with the practice pages must not use up somebody's real checks. */
export const kindOf = (req: Request, url?: string): Kind => (ownKey(req) ? 'own' : isPractice(url) && new URL(url!).origin === (process.env.PUBLIC_URL ?? new URL(req.url).origin) ? 'practice' : 'check');

export async function spend(req: Request, what: Kind = kindOf(req)): Promise<void> {
  const [daily, each] = what === 'own' ? [Number(process.env.DUCKS_OWN_LIMIT ?? 150), 25]
    : what === 'room' ? [Number(process.env.DUCKS_ROOM_LIMIT ?? 4_000), 400] : what === 'ask' ? [2_000, 60] : what === 'vote' ? [20_000, 600] : what === 'open' ? [600, 20]
    : what === 'check' ? [DAILY, PER_VISITOR] : what === 'practice' ? [DAILY * 2, PER_VISITOR * 2] : [DAILY * 5, PER_VISITOR * 5 + 5];
  const day = new Date().toISOString().slice(0, 10);
  const who = createHash('sha256').update(`${day}|${SECRET}|${req.headers.get('x-forwarded-for')?.split(',')[0] ?? 'local'}`).digest('hex').slice(0, 12);
  // Take a ticket first and count afterwards. Two checks at the same moment then both see each other.
  const ticket = `usage/${day}-${what}/${who}-${newId()}.json`;
  await store.write(ticket, 1);
  const all = await store.keys(`usage/${day}-${what}/`);
  const mine = all.filter((k) => k.includes(`/${who}-`)).length > each;
  if (mine || all.length > daily) {
    await store.remove(ticket);
    if (what === 'own') throw new Problem(429, "Today's checks are used up. Please come back tomorrow");
    if (what === 'room' || what === 'ask' || what === 'vote' || what === 'open') throw new Problem(429, 'That is a lot for one day. Please come back tomorrow');
    const why = mine ? `You have used your ${each} free checks for today` : 'Today’s shared checks are used up';
    throw new Problem(429, `${why}. Add your own Produck key, or open one of the saved reports`);
  }
}

/** A visitor may bring a Produck key. It is used for this request and never stored. */
export const ownKey = (req: Request): string | undefined => {
  const key = req.headers.get('x-produck-key')?.trim();
  return key && /^pk_[\w-]{20,80}$/.test(key) ? key : undefined;
};

export function stream<E>(run: (emit: (e: E) => void) => Promise<unknown>): Response {
  const encoder = new TextEncoder();
  let closed = false;
  const lines = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (e: unknown): void => {
        if (!closed) controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`));
      };
      // An empty line now and then keeps the connection open during a long step.
      const beat = setInterval(() => !closed && controller.enqueue(encoder.encode('\n')), 10_000);
      try {
        await run(emit);
      } catch (error) {
        emit({ type: 'error', message: error instanceof Error ? error.message : 'The check stopped' });
      } finally {
        clearInterval(beat);
        if (!closed) controller.close();
        closed = true;
      }
    },
    cancel() {
      closed = true;
    },
  });
  return new Response(lines, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } });
}
