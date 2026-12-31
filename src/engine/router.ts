import type { Call } from '../shared/types.js';
import { within } from './deadline.js';
import { TurnedAway, type ProduckPort, type RouteCall, type RouteHit, type RouteReply } from './produck.js';

/**
 * Everything that can go wrong between us and a provider is handled here, and every
 * attempt leaves a line in the log, failed ones included.
 *
 * What we do about each failure:
 *   402 out of credits     stop using that provider for this run, never retry
 *   401 not connected      stop using that route
 *   429, 5xx, time-out     free routes: wait and try once more. Paid routes: move on,
 *                          because Produck holds credits for each failed paid call
 *   400 bad parameters     do not retry, the same call would fail again
 */

export type Failure = 'credits' | 'login' | 'busy' | 'down' | 'timeout' | 'bad-request' | 'missing' | 'blocked' | 'off';

export class RouteError extends Error {
  constructor(
    readonly failure: Failure,
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** POST routes that only read. Anything else that is not a GET is refused. */
const READ_ONLY_POSTS = new Set([
  'firecrawl:post:/scrape',
  'firecrawl:post:/map',
  'firecrawl:post:/search',
  'tavily:post:/search',
  'tavily:post:/extract',
  'exa:post:/search',
  'exa:post:/contents',
  'parallel:post:/v1/search',
  'parallel:post:/v1/extract',
  'jina:post:/read',
]);

export interface RouterOptions {
  deadline?: number;
  unplug?: string[];
  onCall?: (call: Call) => void;
  /** Paid calls allowed in one run. Keeps a confused agent from draining the account. */
  paidLimit?: number;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Where such refusals are remembered. A visitor's own key gets its own memory. */
  resting?: Map<string, number>;
}

/** Providers that said "out of credits" to our key, and routes that want a login. Remembered by all runs in this process for ten minutes. */
const outOfCredits = new Map<string, number>();
const REST_MS = 10 * 60_000;

export const providerOf = (route: string): string => route.split(':')[0] ?? route;

export function classify(status: number): Failure | undefined {
  if (status >= 200 && status < 300) return undefined;
  if (status === 402) return 'credits';
  if (status === 401 || status === 403) return 'login';
  if (status === 404 || status === 410) return 'missing';
  if (status === 408 || status === 504) return 'timeout';
  if (status === 429) return 'busy';
  if (status >= 500 || status === 0) return 'down';
  return 'bad-request';
}

/** A provider's status takes precedence over the words in its error. */
export function statusOf(error: unknown): number {
  const e = error as Record<string, unknown> | undefined;
  for (const item of [e, e?.response, e?.error, e?.cause, e?.data]) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    for (const status of [o.status, o.statusCode, o.httpStatus, o.code]) {
      if (/^[45]\d\d$/.test(String(status))) return Number(status);
    }
  }
  const problem = message(error);
  const http = /(?:\bHTTP(?:\/[\d.]+)?(?: error)?|["']?(?:status(?:Code)?|httpStatus)["']?)[:=\s"']+([45]\d\d)\b/i.exec(problem);
  if (http) return Number(http[1]);
  if (/tim(e|ed)[ -]?out/i.test(problem)) return 504;
  if (/not authenticated|access denied|unauthori[sz]ed|connect_required|not connected/i.test(problem)) return 401;
  if (/out[ _]of[ _]credits|insufficient[ _]credits/i.test(problem)) return 402;
  if (/rate[ _]limit|too many requests/i.test(problem)) return 429;
  if (/invalid .*arguments/i.test(problem)) return 400;
  return 0;
}

const SAYS: Record<Failure, string> = {
  credits: 'Out of credits',
  login: 'Needs an account we have not connected',
  busy: 'Too many requests',
  down: 'The service failed',
  timeout: 'Took too long',
  'bad-request': 'The service refused the request',
  missing: 'Not found',
  blocked: 'Refused, because it could change something',
  off: 'Switched off for this run',
};

export class Router {
  readonly deadline: number;
  readonly calls: Call[] = [];
  private readonly access = new Map<string, RouteHit['access']>();
  private readonly off: Set<string>;
  private paid = 0;
  private readonly resting: Map<string, number>;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    private readonly produck: ProduckPort,
    private readonly options: RouterOptions = {},
  ) {
    this.deadline = options.deadline ?? Infinity;
    this.off = new Set((options.unplug ?? []).map((p) => p.toLowerCase()));
    this.resting = options.resting ?? outOfCredits;
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  remaining(limit: number): number {
    const left = this.deadline - Date.now();
    if (left <= 0) throw new RouteError('timeout', 504, SAYS.timeout);
    return Math.min(left, limit);
  }

  private log(call: Omit<Call, 'id' | 'at'>): Call {
    const full: Call = { id: `k${this.calls.length + 1}`, at: new Date().toISOString(), ...call };
    this.calls.push(full);
    this.options.onCall?.(full);
    return full;
  }

  /** Record something that happened outside Produck, so that the log stays complete. */
  note(route: string, why: string, status: number, ms: number, outcome: Call['outcome'], note?: string): void {
    this.log({ route, why, status, ms, outcome, note });
  }

  /** Ask Produck which routes can do a job, and remember who can be used without a login. */
  async find(query: string, provider?: string): Promise<RouteHit[]> {
    const route = 'produck:search';
    const stop = this.unusable(route);
    if (stop) {
      this.note(route, query, 0, 0, 'skipped', SAYS[stop]);
      return [];
    }
    for (let attempt = 0; ; attempt++) {
      let started = Date.now();
      const reconnect = (error: unknown) => {
        this.note(route, query, statusOf(error), Date.now() - started, 'retried', error instanceof Error && /not authenticated|access denied/i.test(error.message) ? 'Produck did not let us in, asking again' : 'The session ended, connecting again');
        started = Date.now();
      };
      try {
        const hits = await within(this.deadline, () => this.produck.search(query, provider, this.remaining(20_000), reconnect));
        for (const hit of hits) this.access.set(hit.routeId, hit.access);
        this.note(route, query, 200, Date.now() - started, 'ok', `${hits.length} routes`);
        return hits;
      } catch (error) {
        const status = statusOf(error);
        const failure = classify(status) ?? 'down';
        const again = this.retry(failure, attempt, 400);
        this.note(route, query, status, Date.now() - started, again ? 'retried' : 'failed', SAYS[failure]);
        if (!again) {
          if (!(error instanceof TurnedAway)) this.rest(route, failure);
          return [];
        }
        await this.sleep(400);
      }
    }
  }

  private retry(failure: Failure, attempt: number, wait: number): boolean {
    return attempt === 0 && Date.now() + wait < this.deadline && ['busy', 'down', 'timeout'].includes(failure);
  }

  private rest(route: string, failure: Failure): void {
    if (failure === 'credits') this.resting.set(providerOf(route), Date.now() + REST_MS);
    if (failure === 'login') this.resting.set(route, Date.now() + REST_MS);
  }

  /** Why a route cannot be used right now, or undefined when it can. */
  unusable(route: string): Failure | undefined {
    const provider = providerOf(route);
    if (this.off.has(provider)) return 'off';
    const rests = (name: string): boolean => (this.resting.get(name) ?? 0) > Date.now();
    if (rests(provider)) return 'credits';
    return this.access.get(route) === 'connect_required' || rests(route) ? 'login' : undefined;
  }

  private isPaid(route: string): boolean {
    const access = this.access.get(route);
    if (access && access !== 'unknown') return access === 'instant';
    return /^(firecrawl|tavily|exa|supadata|parallel|companyenrich):/.test(route);
  }

  /**
   * Run one route. Throws RouteError. `fallback` says whether the caller has somewhere
   * else to go, which only changes the words in the log.
   */
  async call(spec: RouteCall, why: string, fallback = true): Promise<RouteReply> {
    const route = spec.route_id;
    const move = fallback ? 'switched' : 'failed';

    const [, method] = route.split(':');
    if (method !== 'get' && !READ_ONLY_POSTS.has(route)) {
      this.log({ route, why, status: 0, ms: 0, outcome: 'skipped', note: SAYS.blocked });
      throw new RouteError('blocked', 0, SAYS.blocked);
    }
    const stop = this.unusable(route);
    if (stop) {
      this.log({ route, why, status: 0, ms: 0, outcome: 'skipped', note: SAYS[stop] });
      throw new RouteError(stop, 0, SAYS[stop]);
    }
    const paid = this.isPaid(route);
    if (paid && this.paid >= (this.options.paidLimit ?? 14)) {
      const note = 'Reached the limit of paid calls for one check';
      this.log({ route, why, status: 0, ms: 0, outcome: 'skipped', note });
      throw new RouteError('credits', 0, note);
    }

    // The router checks types strictly: query and path values must be strings.
    const clean: RouteCall = {
      ...spec,
      ...(spec.query && { query: strings(spec.query) }),
      ...(spec.path_params && { path_params: strings(spec.path_params) }),
    };

    for (let attempt = 0; ; attempt++) {
      if (paid) this.paid++;
      let started = Date.now();
      const reconnect = (error: unknown) => {
        this.note(route, why, statusOf(error), Date.now() - started, 'retried', error instanceof Error && /not authenticated|access denied/i.test(error.message) ? 'Produck did not let us in, asking again' : 'The session ended, connecting again');
        started = Date.now();
      };
      let reply: RouteReply;
      let shut = false;
      try {
        reply = await within(this.deadline, () => this.produck.call(clean, this.remaining(this.options.timeoutMs ?? 25_000), reconnect));
      } catch (error) {
        shut = error instanceof TurnedAway;
        reply = { status: statusOf(error), headers: {}, body: message(error) };
        // The log of the server keeps the exact words. The log people see has plain ones.
        console.warn('produck', route, reply.status, message(error).slice(0, 300));
      }
      const ms = Date.now() - started;
      const failure = classify(reply.status);
      if (!failure) {
        this.log({ route, why, status: reply.status, ms, outcome: 'ok' });
        return reply;
      }

      const wait = retryAfter(reply) ?? 500 + Math.random() * 500;
      if (!paid && this.retry(failure, attempt, wait)) {
        this.log({ route, why, status: reply.status, ms, outcome: 'retried', note: `${SAYS[failure]}, trying once more` });
        await this.sleep(wait);
        continue;
      }

      const says = shut ? 'Produck did not let us in this time' : failure === 'timeout' && ms < 3_000 ? 'The service did not answer' : SAYS[failure];
      if (shut && paid) this.paid--;
      if (!shut) this.rest(route, failure);
      this.log({ route, why, status: reply.status, ms, outcome: move, note: says });
      throw new RouteError(failure, reply.status, says);
    }
  }
}

function strings(values: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(values)
      .filter(([, v]) => v !== undefined && v !== null)
      .map(([k, v]) => [k, String(v)]),
  );
}

function retryAfter(reply: RouteReply): number | undefined {
  const seconds = Number(reply.headers['retry-after']);
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 8) * 1000 : undefined;
}

export function message(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) return String(error.message);
  return String(error);
}
