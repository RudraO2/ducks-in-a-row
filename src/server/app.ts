import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { waitUntil } from '@vercel/functions';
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

const Id = z.string().regex(/^[\w-]{4,24}$/);
const CheckBody = z.object({
  url: z.string().trim().max(2_000).optional(),
  pasted: z.array(z.object({ label: z.string().max(200), text: z.string().max(60_000), from: z.enum(['organiser', 'someone']).optional() })).max(6).optional(),
  unplug: z.array(z.string().max(40)).max(10).optional(),
  /** Check the same link and messages as this report again, from the start. */
  from: Id.optional(),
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

/** A report and the texts it was made from are one file, so that they always belong together. */
interface Saved {
  report: Report;
  texts: Texts;
}

async function load(id: string | null | undefined): Promise<Saved & { shipped: boolean }> {
  if (!Id.safeParse(id).success) throw new Problem(404, 'There is no report with that address');
  const saved = await store.read<Saved>(`checks/${id}.json`);
  if (saved) return { ...saved, shipped: false };
  const report = await sample<Report>(id!);
  if (!report) throw new Problem(404, 'There is no report with that address');
  return { report, texts: (await sample<Texts>(`${id}-texts`)) ?? {}, shipped: true };
}

export const loadReport = async (id: string | null | undefined): Promise<Report> => (await load(id)).report;

/** Whoever made a report gets a key to it. Nothing is stored: the key can be worked out again from the id. */
const SECRET = process.env.CRON_SECRET ?? randomBytes(32).toString('hex');
const keyTo = (id: string): string => createHmac('sha256', SECRET).update(`report:${id}`).digest('base64url').slice(0, 24);
const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Without the key, or for a shipped sample, people work on a copy. So nobody can change a report somebody else shared. */
async function loadOwn(req: Request, id: string): Promise<Saved> {
  const { report, texts, shipped } = await load(id);
  if (!shipped && same(req.headers.get('x-report-key') ?? '', keyTo(id))) return { report, texts };
  const copy: Report = { ...report, id: newId() };
  delete copy.watch;
  return { report: copy, texts };
}

const save = (report: Report, texts: Texts): Promise<void> => store.write(`checks/${report.id}.json`, { report, texts } satisfies Saved);

/** Checks cost credits, so there is a daily limit for visitors who use ours. */
const DAILY = Number(process.env.DUCKS_DAILY_LIMIT ?? 60);
const PER_VISITOR = Number(process.env.DUCKS_VISITOR_LIMIT ?? 8);

async function spend(req: Request, what: 'check' | 'fix' = 'check'): Promise<void> {
  const [daily, each] = what === 'check' ? [DAILY, PER_VISITOR] : [DAILY * 5, PER_VISITOR * 5 + 5];
  const day = new Date().toISOString().slice(0, 10);
  const who = createHash('sha256').update(`${day}|${SECRET}|${req.headers.get('x-forwarded-for')?.split(',')[0] ?? 'local'}`).digest('hex').slice(0, 12);
  // Take a ticket first and count afterwards. Two checks at the same moment then both see each other.
  const ticket = `usage/${day}-${what}/${who}-${newId()}.json`;
  await store.write(ticket, 1);
  const all = await store.keys(`usage/${day}-${what}/`);
  if (all.length > daily || all.filter((k) => k.includes(`/${who}-`)).length > each) {
    await store.remove(ticket);
    throw new Problem(429, 'Today’s shared checks are used up. Add your own Produck key, or open one of the saved reports');
  }
}

/** A visitor may bring a Produck key. It is used for this request and never stored. */
const ownKey = (req: Request): string | undefined => {
  const key = req.headers.get('x-produck-key')?.trim();
  return key && /^pk_[\w-]{20,80}$/.test(key) ? key : undefined;
};

export async function start(req: Request | undefined, input: z.infer<typeof CheckBody>, emit: (e: Progress) => void): Promise<Report> {
  const key = req && ownKey(req);
  let texts: Texts = {};
  const report = await check(input, {
    emit,
    keep: (t) => (texts = t),
    ...(key && { produck: new ProduckClient(key) }),
  });
  if (report.status === 'done') await save(report, texts);
  return report;
}

function stream(run: (emit: (e: Progress & { key?: string }) => void) => Promise<unknown>): Response {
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
async function saved(emit: (e: Progress & { key?: string }) => void, run: (inner: (e: Progress) => void) => Promise<Report | undefined>): Promise<void> {
  let last: Progress | undefined;
  await run((e) => {
    if (e.type === 'done') last = e;
    else emit(e);
  });
  if (last?.type === 'done') emit({ ...last, key: keyTo(last.report.id) });
}

const later = (every: 'hour' | 'day'): string => new Date(Date.now() + (every === 'hour' ? 3_600_000 : 86_400_000)).toISOString();
const STALE_MS = 55 * 60_000;

/** Read the pages again if it is time, and save what was found. */
async function refresh({ report, texts }: Saved): Promise<Report> {
  const next = await recheck(report, texts);
  // Somebody may have changed the schedule while the pages were read.
  const watch = (await load(report.id)).report.watch;
  if (watch) next.report.watch = { ...watch, nextAt: later(watch.every) };
  else delete next.report.watch;
  await save(next.report, next.texts);
  if (!watch) await store.remove(`watching/${report.id}.json`);
  return next.report;
}

const ended = (r: Report): boolean => !r.watch || (!!r.watch.until && Date.parse(r.watch.until) <= Date.now());
const due = (r: Report): boolean => !ended(r) && Date.parse(r.watch!.nextAt ?? '') <= Date.now();

/** Check the watched reports whose time has come, the longest waiting first. */
async function tick(most = 10): Promise<{ checked: number; changed: number }> {
  const keys = await store.keys('watching/');
  const all = await Promise.all(keys.map(async (key) => ({ key, saved: await store.read<Saved>(`checks/${key.slice('watching/'.length)}`) })));
  await Promise.all(all.filter((x) => !x.saved || ended(x.saved.report)).map((x) => store.remove(x.key)));
  const waiting = all
    .flatMap((x) => (x.saved && due(x.saved.report) ? [x.saved] : []))
    .sort((a, b) => (a.report.watch!.nextAt ?? '').localeCompare(b.report.watch!.nextAt ?? ''))
    .slice(0, most);
  let changed = 0;
  // Three at a time, so that ten reports fit in one run.
  for (let i = 0; i < waiting.length; i += 3) {
    await Promise.all(
      waiting.slice(i, i + 3).map(async (saved) => {
        const next = await refresh(saved).catch((error: unknown) => console.error(error));
        if (next && next.changes.length > saved.report.changes.length) changed++;
      }),
    );
  }
  return { checked: waiting.length, changed };
}

/** Visits help the clock: now and then one of them starts the checks that are due. */
let lastTick = Date.now();
function nudge(): void {
  if (!process.env.VERCEL || Date.now() - lastTick < 10 * 60_000) return;
  lastTick = Date.now();
  waitUntil(tick(3).catch((error: unknown) => console.error(error)));
}

function allowed(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const given = req.headers.get('authorization') ?? '';
  return !!secret && same(given, `Bearer ${secret}`);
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
        const { from, ...input } = await body(req, CheckBody);
        if (from) {
          const { report, texts } = await load(from);
          if (report.input.url) input.url = report.input.url;
          input.pasted = report.input.pasted?.map((p, i) => ({ ...p, text: texts[`p${i + 1}`] ?? '' }));
        }
        if (input.url && !/^https?:\/\//i.test(input.url)) input.url = `https://${input.url}`;
        if (input.url && !URL.canParse(input.url)) throw new Problem(400, 'That does not look like a web address');
        if (input.pasted) input.pasted = input.pasted.filter((p) => p.text.trim());
        if (!input.url && !input.pasted?.length) throw new Problem(400, 'Paste a link or an announcement first');
        if (!ownKey(req)) await spend(req);
        return stream((emit) => saved(emit, (inner) => start(req, input, inner)));
      }
      case 'GET /api/report':
        nudge();
        return json(await loadReport(url.searchParams.get('id')));
      case 'POST /api/recheck': {
        const input = await body(req, RecheckBody);
        const { report, texts } = await loadOwn(req, input.id);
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
        await spend(req, 'fix');
        return json({ fixes: await fixes(await loadReport(input.id), input.choices, new Model()) });
      }
      case 'POST /api/watch': {
        const input = await body(req, WatchBody);
        const { report, texts } = await loadOwn(req, input.id);
        const mark = `watching/${report.id}.json`;
        if (input.every === 'off') {
          delete report.watch;
          await Promise.all([save(report, texts), store.remove(mark)]);
        } else {
          const all = await store.keys('watching/');
          if (!all.includes(mark) && all.length >= 40) throw new Problem(429, 'The pond is full. No more pages can be watched today');
          // Stop by itself after a month, so that nothing runs for ever.
          report.watch = { every: input.every, until: new Date(Date.now() + 30 * 86_400_000).toISOString(), nextAt: later(input.every) };
          await Promise.all([save(report, texts), store.write(mark, 1)]);
        }
        return json({ report, key: keyTo(report.id) });
      }
      case 'GET /api/calendar': {
        const saved = await load(url.searchParams.get('id'));
        let report = saved.report;
        // Calendar apps ask by themselves. That request is the clock that keeps the dates right.
        if (report.watch && due(report) && Date.now() - Date.parse(report.checkedAt ?? report.createdAt) > STALE_MS) report = await refresh(saved).catch(() => report);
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
