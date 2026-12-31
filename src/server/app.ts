import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { z } from 'zod';
import type { Progress, Report } from '../shared/types.js';
import { check, newId, WORK_MS } from '../engine/check.js';
import { fixes } from '../engine/fix.js';
import { Model } from '../engine/model.js';
import { ProduckClient } from '../engine/produck.js';
import { recheck, type Texts } from '../engine/recheck.js';
import { card, preview } from './card.js';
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
  version?: string;
  watchVersion?: string;
}

type Watch = NonNullable<Report['watch']>;
const watchKey = (id: string): string => `watching/${id}.json`;

async function load(id: string | null | undefined): Promise<Saved & { shipped: boolean }> {
  if (!Id.safeParse(id).success) throw new Problem(404, 'There is no report with that address');
  const saved = await store.entry<Saved>(`checks/${id}.json`);
  if (saved) {
    const { report, texts } = saved.value;
    const mark = await store.entry<Watch | 1>(watchKey(report.id));
    // Older reports kept the settings inside and just a 1 in the watch folder.
    if (report.watch) {
      if (mark?.value === 1 && !(await store.write(watchKey(report.id), report.watch, mark.version))) return load(id);
      if (!(await save(report, texts, saved.version))) return load(id);
      if (!mark) await store.write(watchKey(report.id), report.watch);
      return load(id);
    }
    if (mark && mark.value !== 1) report.watch = mark.value;
    return { report, texts, version: saved.version, watchVersion: mark?.version, shipped: false };
  }
  const report = await sample<Report>(id!);
  if (!report) throw new Problem(404, 'There is no report with that address');
  return { report, texts: (await sample<Texts>(id!, true)) ?? {}, shipped: true };
}

export const loadReport = async (id: string | null | undefined): Promise<Report> => (await load(id)).report;

/** Whoever made a report gets a key to it. Nothing is stored: the key can be worked out again from the id. */
const SECRET = process.env.CRON_SECRET ?? randomBytes(32).toString('hex');
const keyTo = (id: string): string => createHmac('sha256', SECRET).update(`report:${id}`).digest('base64url').slice(0, 24);
const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Without the key, or for a shipped sample, people work on a copy. So nobody can change a report somebody else shared. */
async function loadOwn(req: Request, id: string): Promise<Saved> {
  const { report, texts, shipped, version, watchVersion } = await load(id);
  if (!shipped && same(req.headers.get('x-report-key') ?? '', keyTo(id))) return { report, texts, version, watchVersion };
  const copy: Report = { ...report, id: newId() };
  delete copy.watch;
  return { report: copy, texts };
}

function save({ watch, ...report }: Report, texts: Texts, version?: string): Promise<boolean> {
  return store.write(`checks/${report.id}.json`, { report, texts } satisfies Saved, version);
}

export async function saveRecheck(next: Saved, version: string | undefined, background: boolean): Promise<Report | undefined> {
  const { report, texts } = next;
  if (await save(report, texts, version)) return (await load(report.id)).report;
  if (background) return undefined;
  report.id = newId();
  delete report.watch;
  await save(report, texts);
  return report;
}

/** Even with a visitor's Produck key we still pay for the model. */
const DAILY = Number(process.env.DUCKS_DAILY_LIMIT ?? 60);
const PER_VISITOR = Number(process.env.DUCKS_VISITOR_LIMIT ?? 8);

type Kind = 'check' | 'practice' | 'fix' | 'own';
const isPractice = (url: string | undefined): boolean => !!url && URL.canParse(url) && /^\/practice\/[\w-]+\/\w+$/.test(new URL(url).pathname);
/** Playing with the practice pages must not use up somebody's real checks. */
const kindOf = (req: Request, url?: string): Kind => (ownKey(req) ? 'own' : isPractice(url) && new URL(url!).origin === (process.env.PUBLIC_URL ?? new URL(req.url).origin) ? 'practice' : 'check');

export async function spend(req: Request, what: Kind = kindOf(req)): Promise<void> {
  const [daily, each] = what === 'own' ? [Number(process.env.DUCKS_OWN_LIMIT ?? 150), 25]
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
    const why = mine ? `You have used your ${each} free checks for today` : 'Today’s shared checks are used up';
    throw new Problem(429, `${why}. Add your own Produck key, or open one of the saved reports`);
  }
}

/** A visitor may bring a Produck key. It is used for this request and never stored. */
const ownKey = (req: Request): string | undefined => {
  const key = req.headers.get('x-produck-key')?.trim();
  return key && /^pk_[\w-]{20,80}$/.test(key) ? key : undefined;
};

export async function start(req: Request | undefined, input: z.infer<typeof CheckBody>, emit: (e: Progress) => void, deadline = Date.now() + WORK_MS): Promise<Report> {
  const key = req && ownKey(req);
  let texts: Texts = {};
  const report = await check(input, {
    deadline,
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
  const report = await run((e) => {
    if (e.type === 'done') last = e;
    else emit(e);
  });
  if (last?.type === 'done' && report) emit({ ...last, report, key: keyTo(report.id) });
}

const later = (every: 'hour' | 'day'): string => new Date(Date.now() + (every === 'hour' ? 3_600_000 : 86_400_000)).toISOString();
const STALE_MS = 55 * 60_000;

/** Read the pages again if it is time, and save what was found. */
async function refresh({ report, texts, version, watchVersion }: Saved, deadline: number): Promise<Report | undefined> {
  const next = await recheck(report, texts, { deadline });
  if (Date.now() >= deadline) return undefined;
  const saved = await saveRecheck(next, version, true);
  if (saved && watchVersion && report.watch) {
    const watch = { ...report.watch, nextAt: later(report.watch.every) };
    if (await store.write(watchKey(report.id), watch, watchVersion)) saved.watch = watch;
  }
  return saved;
}

const ended = (r: Report): boolean => !r.watch || (!!r.watch.until && Date.parse(r.watch.until) <= Date.now());
const due = (r: Report): boolean => !ended(r) && Date.parse(r.watch!.nextAt ?? '') <= Date.now();

/** Check the watched reports whose time has come, the longest waiting first. */
export async function tick(most = 10, run = refresh, limit = 240_000): Promise<{ checked: number; changed: number }> {
  const deadline = Date.now() + limit - 20_000;
  const totals = { checked: 0, changed: 0 };
  let timer: NodeJS.Timeout | undefined;
  const stop = new Promise<void>((resolve) => { timer = setTimeout(resolve, limit); });
  try {
    await Promise.race([work(), stop]);
    return { ...totals };
  } finally {
    clearTimeout(timer);
  }

  async function work() {
    const waiting = await waitingReports(most);
    for (let i = 0; i < waiting.length && Date.now() < deadline; i += 3) {
      await Promise.all(waiting.slice(i, i + 3).map(async (saved) => {
        if (Date.now() >= deadline) return;
        const next = await run(saved, deadline).catch((error: unknown) => console.error(error));
        if (!next) return;
        totals.checked++;
        if (next.changes.length > saved.report.changes.length) totals.changed++;
      }));
    }
  }
}

async function waitingReports(most: number): Promise<Saved[]> {
  const keys = await store.keys('watching/');
  const all = await Promise.all(keys.map(async (key) => {
    const mark = await store.entry<Watch | 1>(key);
    const saved = await load(key.slice('watching/'.length, -5)).catch((error) => {
      if (!(error instanceof Problem && error.status === 404)) throw error;
    });
    if (mark && (!saved || ended(saved.report))) await store.remove(key, mark.version);
    return { saved };
  }));
  return all
    .flatMap((x) => (x.saved && due(x.saved.report) ? [x.saved] : []))
    .sort((a, b) => Date.parse(a.report.watch!.nextAt!) - Date.parse(b.report.watch!.nextAt!))
    .slice(0, most);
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
  const deadline = Date.now() + WORK_MS;
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '');
  const home = process.env.PUBLIC_URL ?? url.origin;
  try {
    const practice = /^\/practice\/([\w-]+)\/(\w+)$/.exec(path);
    if (practice && isPond(practice[1]!) && (PAGES as readonly string[]).includes(practice[2]!))
      return new Response(await render(practice[1]!, practice[2] as (typeof PAGES)[number]), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

    // Chat apps ask for the page of a report to show a preview. People get the app itself, see vercel.json.
    const shared = /^\/r\/([^/]+)$/.exec(path);
    if (shared && req.method === 'GET')
      return new Response(preview(await loadReport(shared[1]).catch(() => undefined), home), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' } });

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
        await spend(req, kindOf(req, input.url));
        return stream((emit) => saved(emit, (inner) => start(req, input, inner, deadline)));
      }
      case 'GET /api/report':
        nudge();
        return json(await loadReport(url.searchParams.get('id')));
      case 'POST /api/recheck': {
        const input = await body(req, RecheckBody);
        const { report, texts, version } = await loadOwn(req, input.id);
        if (!report.sources.some((s) => s.url && s.status !== 'unused' && (!input.sourceId || input.sourceId === s.id))) {
          throw new Problem(400, 'A pasted message cannot be read again. Paste the new text and start a new check');
        }
        await spend(req, kindOf(req, report.input.url));
        const key = ownKey(req);
        return stream((emit) =>
          saved(emit, async (inner) => {
            const next = await recheck(report, texts, { deadline, ...(input.sourceId && { sourceId: input.sourceId }), ...(key && { produck: new ProduckClient(key) }), emit: inner });
            return saveRecheck(next, version, false);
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
        const { report, texts, version } = await loadOwn(req, input.id);
        const mark = watchKey(report.id);
        if (!version) await save(report, texts);
        if (input.every === 'off') {
          delete report.watch;
          await store.remove(mark);
        } else {
          const all = await store.keys('watching/');
          if (!all.includes(mark) && all.length >= 40) throw new Problem(429, 'The pond is full. No more pages can be watched today');
          // Stop by itself after a month, so that nothing runs for ever.
          report.watch = { every: input.every, until: new Date(Date.now() + 30 * 86_400_000).toISOString(), nextAt: later(input.every) };
          await store.write(mark, report.watch);
        }
        return json({ report, key: keyTo(report.id) });
      }
      case 'GET /api/calendar': {
        const saved = await load(url.searchParams.get('id'));
        let report = saved.report;
        // Calendar apps ask by themselves. That request is the clock that keeps the dates right.
        if (report.watch && due(report) && Date.now() - Date.parse(report.checkedAt ?? report.createdAt) > STALE_MS) report = (await refresh(saved, deadline).catch(() => undefined)) ?? report;
        return new Response(calendar(report, home), {
          headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'inline; filename="ducks.ics"', 'cache-control': 'max-age=300' },
        });
      }
      case 'GET /api/card':
        return card(await loadReport(url.searchParams.get('id')));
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
          await spend(req, kindOf(req, input.url));
          return start(req, input, () => undefined, deadline);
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
