import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Progress, Report } from '../shared/types.js';
import { check, newId } from '../engine/check.js';
import { fixes } from '../engine/fix.js';
import { Model } from '../engine/model.js';
import { ProduckClient } from '../engine/produck.js';
import { recheck, type Texts } from '../engine/recheck.js';
import { atom, calendar } from './feeds.js';
import { mcp } from './mcp.js';
import { change, isPond, PAGES, render } from './practice.js';
import { sample, store } from './store.js';

/** One handler for every route, used by the local server and by the hosted function. */

class Problem extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const Id = z.string().regex(/^[\w-]{6,24}$/);
const CheckBody = z.object({
  url: z.string().trim().max(2_000).optional(),
  pasted: z.array(z.object({ label: z.string().max(200), text: z.string().max(60_000) })).max(6).optional(),
  unplug: z.array(z.string().max(40)).max(10).optional(),
});
const RecheckBody = z.object({ id: Id, sourceId: z.string().max(20).optional() });
const FixBody = z.object({ id: Id, choices: z.record(z.string(), z.number().int().min(0)) });
const WatchBody = z.object({ id: Id, every: z.enum(['hour', 'day', 'off']) });
const PracticeBody = z.object({ id: z.string(), page: z.string(), field: z.string(), value: z.number() });

const json = (value: unknown, status = 200): Response =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

async function body<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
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

export async function loadReport(id: string | null | undefined): Promise<Report> {
  const report = Id.safeParse(id).success ? ((await store.read<Report>(`reports/${id}.json`)) ?? (await sample<Report>(id!))) : undefined;
  if (!report) throw new Problem(404, 'There is no report with that address');
  return report;
}

/** A sample stays as it is. Whoever checks or watches it again gets a copy. */
async function loadOwn(id: string): Promise<{ report: Report; texts: Texts }> {
  const report = await loadReport(id);
  const stored = await store.read<Texts>(`texts/${id}.json`);
  if (stored || !(await sample(id))) return { report, texts: stored ?? {} };
  return { report: { ...report, id: newId() }, texts: (await sample<Texts>(`${id}-texts`)) ?? {} };
}

export async function save(report: Report, texts?: Texts): Promise<void> {
  await Promise.all([store.write(`reports/${report.id}.json`, report), texts ? store.write(`texts/${report.id}.json`, texts) : undefined]);
}

/** Checks cost credits, so there is a daily limit for visitors who use ours. */
const DAILY = Number(process.env.DUCKS_DAILY_LIMIT ?? 60);
const PER_VISITOR = Number(process.env.DUCKS_VISITOR_LIMIT ?? 8);

async function spend(req: Request): Promise<void> {
  const day = new Date().toISOString().slice(0, 10);
  const who = createHash('sha256').update(`${day}|${req.headers.get('x-forwarded-for')?.split(',')[0] ?? 'local'}`).digest('hex').slice(0, 12);
  const key = `usage/${day}.json`;
  const used = (await store.read<{ total: number; by: Record<string, number> }>(key)) ?? { total: 0, by: {} };
  if (used.total >= DAILY || (used.by[who] ?? 0) >= PER_VISITOR)
    throw new Problem(429, 'Today’s shared checks are used up. Add your own Produck key, or open one of the saved reports');
  used.total++;
  used.by[who] = (used.by[who] ?? 0) + 1;
  await store.write(key, used);
}

/** A visitor may bring a Produck key. It is used for this request and never stored. */
const ownKey = (req: Request): string | undefined => {
  const key = req.headers.get('x-produck-key')?.trim();
  return key && /^pk_[\w-]{20,80}$/.test(key) ? key : undefined;
};

export async function start(req: Request | undefined, input: z.infer<typeof CheckBody>, emit: (e: Progress) => void): Promise<Report> {
  const key = req && ownKey(req);
  let texts: Texts | undefined;
  const report = await check(input, {
    emit,
    keep: (t) => (texts = t),
    ...(key && { produck: new ProduckClient(key) }),
  });
  if (report.status === 'done') await save(report, texts);
  return report;
}

function stream(run: (emit: (e: Progress) => void) => Promise<unknown>): Response {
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

/** Hold back the final event until the report is saved, so that its link works at once. */
async function saved(emit: (e: Progress) => void, run: (inner: (e: Progress) => void) => Promise<Report | undefined>): Promise<void> {
  let last: Progress | undefined;
  await run((e) => {
    if (e.type === 'done') last = e;
    else emit(e);
  });
  if (last) emit(last);
}

const later = (every: 'hour' | 'day'): string => new Date(Date.now() + (every === 'hour' ? 3_600_000 : 86_400_000)).toISOString();
const STALE_MS = 55 * 60_000;

/** Read the pages again if it is time, and save what was found. */
export async function refresh(report: Report): Promise<Report> {
  const texts = (await store.read<Texts>(`texts/${report.id}.json`)) ?? {};
  const next = await recheck(report, texts);
  if (next.report.watch) next.report.watch.nextAt = later(next.report.watch.every);
  await save(next.report, next.texts);
  return next.report;
}

const due = (r: Report): boolean => !!r.watch && Date.parse(r.watch.nextAt ?? '') <= Date.now() && (!r.watch.until || Date.parse(r.watch.until) > Date.now());

async function tick(): Promise<{ checked: number; changed: number }> {
  const ids = (await store.read<string[]>('watching.json')) ?? [];
  let [checked, changed] = [0, 0];
  for (const id of ids) {
    if (checked >= 10) break;
    const report = await store.read<Report>(`reports/${id}.json`);
    if (!report || !due(report)) continue;
    const next = await refresh(report);
    checked++;
    if (next.changes.length > report.changes.length) changed++;
  }
  return { checked, changed };
}

function allowed(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const given = req.headers.get('authorization') ?? '';
  const want = `Bearer ${secret}`;
  return !!secret && given.length === want.length && timingSafeEqual(Buffer.from(given), Buffer.from(want));
}

export async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '');
  const home = process.env.PUBLIC_URL ?? url.origin;
  try {
    const practice = /^\/practice\/([\w-]+)\/(\w+)$/.exec(path);
    if (practice && isPond(practice[1]!) && (PAGES as readonly string[]).includes(practice[2]!))
      return new Response(await render(practice[1]!, practice[2] as (typeof PAGES)[number]), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

    switch (`${req.method} ${path}`) {
      case 'POST /api/check': {
        const input = await body(req, CheckBody);
        if (input.url && !/^https?:\/\//i.test(input.url)) input.url = `https://${input.url}`;
        if (input.url && !URL.canParse(input.url)) throw new Problem(400, 'That does not look like a web address');
        if (input.pasted) input.pasted = input.pasted.filter((p) => p.text.trim());
        if (!input.url && !input.pasted?.length) throw new Problem(400, 'Paste a link or an announcement first');
        if (!ownKey(req)) await spend(req);
        return stream((emit) => saved(emit, (inner) => start(req, input, inner)));
      }
      case 'GET /api/report':
        return json(await loadReport(url.searchParams.get('id')));
      case 'POST /api/recheck': {
        const input = await body(req, RecheckBody);
        const { report, texts } = await loadOwn(input.id);
        if (!ownKey(req)) await spend(req);
        const key = ownKey(req);
        return stream((emit) =>
          saved(emit, async (inner) => {
            const next = await recheck(report, texts, { ...(input.sourceId && { sourceId: input.sourceId }), ...(key && { produck: new ProduckClient(key) }), emit: inner });
            await save(next.report, next.texts);
            return next.report;
          }),
        );
      }
      case 'POST /api/fix': {
        const input = await body(req, FixBody);
        return json({ fixes: await fixes(await loadReport(input.id), input.choices, new Model()) });
      }
      case 'POST /api/watch': {
        const input = await body(req, WatchBody);
        const { report, texts } = await loadOwn(input.id);
        const ids = new Set((await store.read<string[]>('watching.json')) ?? []);
        if (input.every === 'off') {
          delete report.watch;
          ids.delete(report.id);
        } else {
          if (!ids.has(report.id) && ids.size >= 40) throw new Problem(429, 'The pond is full. No more pages can be watched today');
          // Stop by itself after a month, so that nothing runs for ever.
          report.watch = { every: input.every, until: new Date(Date.now() + 30 * 86_400_000).toISOString(), nextAt: later(input.every) };
          ids.add(report.id);
        }
        await Promise.all([save(report, texts), store.write('watching.json', [...ids])]);
        return json(report);
      }
      case 'GET /api/calendar': {
        let report = await loadReport(url.searchParams.get('id'));
        // Calendar apps ask by themselves. That request is the clock that keeps the dates right.
        if (report.watch && due(report) && Date.now() - Date.parse(report.checkedAt ?? report.createdAt) > STALE_MS) report = await refresh(report).catch(() => report);
        return new Response(calendar(report, home), {
          headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'inline; filename="ducks.ics"', 'cache-control': 'max-age=300' },
        });
      }
      case 'GET /api/feed':
        return new Response(atom(await loadReport(url.searchParams.get('id')), home), { headers: { 'content-type': 'application/atom+xml; charset=utf-8', 'cache-control': 'max-age=300' } });
      case 'POST /api/practice': {
        const p = await body(req, PracticeBody);
        if (!(await change(p.id, p.page, p.field, p.value))) throw new Problem(400, 'That value cannot be chosen');
        return json({ ok: true });
      }
      case 'GET /api/tick':
        if (!allowed(req)) throw new Problem(401, 'Not allowed');
        return json(await tick());
      case 'POST /api/mcp':
        return await mcp(req, home, async (input) => {
          if (!ownKey(req)) await spend(req);
          return start(req, input, () => undefined);
        });
      default:
        throw new Problem(404, 'Nothing here');
    }
  } catch (error) {
    if (error instanceof Problem) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: 'Something broke on our side. Try again in a moment' }, 500);
  }
}
