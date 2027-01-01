import type { Line } from '../shared/room.js';
import { within } from '../engine/deadline.js';
import { ProduckClient, type ProduckPort } from '../engine/produck.js';
import { classify, statusOf } from '../engine/router.js';

/**
 * Every message we send, edit, read or remove goes through here.
 *
 * Order: Produck first, when the service is connected there. Our own request second.
 * What happens after each failure:
 *   429              wait as long as the service asks, then try again
 *   5xx, no answer   try again, but only if a second try cannot post the same words twice
 *   no answer, and the service cannot tell doubles apart
 *                    stop and say that it may have arrived. A person looks
 *   401 at Produck   not connected there: use our own request
 *   400, 403, 404    the service has decided. Say why, in plain words
 */

export type Service = 'discord' | 'telegram' | 'slack';

export interface Ask {
  service: Service;
  /** For the log: "Post in #help". */
  what: string;
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /** "/channels/{channel_id}/messages" */
  path: string;
  params?: Record<string, string>;
  query?: Record<string, string>;
  body?: Record<string, unknown>;
  /** Doing it twice has the same effect as doing it once. */
  repeatable: boolean;
}

export type Trouble = 'busy' | 'down' | 'refused' | 'gone' | 'login' | 'maybe' | 'off';

export class WireError extends Error {
  constructor(
    readonly trouble: Trouble,
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

const NAME: Record<Service, string> = { discord: 'Discord', telegram: 'Telegram', slack: 'Slack' };
const BASE: Record<Service, string> = { discord: 'https://discord.com/api/v10', telegram: 'https://api.telegram.org', slack: 'https://slack.com/api' };
const token = (s: Service): string | undefined => process.env[`${s.toUpperCase()}_BOT_TOKEN`]?.trim() || undefined;
/** The name of the service in the Produck account, once the bot is connected there. */
const produckId = (s: Service): string | undefined => process.env[`PRODUCK_${s.toUpperCase()}`]?.trim() || undefined;

export const connected = (s: Service): boolean => !!token(s) || !!produckId(s);

/** Slack answers 200 and puts the trouble in the body. */
const SLACK: Record<string, number> = { ratelimited: 429, invalid_auth: 401, not_authed: 401, token_revoked: 401, account_inactive: 401, missing_scope: 403, not_in_channel: 403, is_archived: 403, cant_update_message: 403, cant_delete_message: 403, channel_not_found: 404, message_not_found: 404, fatal_error: 500, internal_error: 500, service_unavailable: 503 };

type Reply = { status: number; body: unknown; wait?: number };
/** A service that refused Produck a moment ago is asked directly for a while. */
const resting = new Map<string, number>();

export interface WireOptions {
  produck?: ProduckPort;
  fetch?: typeof fetch;
  onLine?: (line: Omit<Line, 'id' | 'at'>) => void;
  deadline?: number;
  sleep?: (ms: number) => Promise<void>;
  /** For tests. */
  token?: (s: Service) => string | undefined;
  produckId?: (s: Service) => string | undefined;
}

export class Wire {
  private own?: ProduckPort;
  private readonly sleep: (ms: number) => Promise<void>;
  constructor(private readonly options: WireOptions = {}) {
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  private get produck(): ProduckPort {
    return (this.own ??= this.options.produck ?? new ProduckClient(process.env.PRODUCK_API_KEY ?? ''));
  }

  /** For ways to send that are not a web request. */
  note(line: Omit<Line, 'id' | 'at'>): void {
    this.options.onLine?.(line);
  }
  rest(ms: number): Promise<void> {
    return this.sleep(ms);
  }
  /** How long we can wait without being cut off ourselves. */
  patience(ms: number): number {
    return Math.max(0, Math.min(ms, (this.options.deadline ?? Infinity) - Date.now() - 5_000));
  }

  async close(): Promise<void> {
    await this.own?.close().catch(() => undefined);
    this.own = undefined;
  }

  /** Returns the body of a good answer. Throws WireError. */
  async ask(ask: Ask): Promise<Record<string, unknown> | unknown[]> {
    const { service } = ask;
    const id = (this.options.produckId ?? produckId)(service);
    const key = (this.options.token ?? token)(service);
    const ways: ('produck' | 'direct')[] = [];
    if (id && (resting.get(service) ?? 0) < Date.now()) ways.push('produck');
    if (key) ways.push('direct');
    if (!ways.length && id) ways.push('produck');
    if (!ways.length) throw new WireError('off', `${NAME[service]} is not connected yet`);

    let last = new WireError('down', `${NAME[service]} did not answer`);
    for (const [i, via] of ways.entries()) {
      const more = i < ways.length - 1;
      for (let attempt = 0; attempt < 3; attempt++) {
        const began = Date.now();
        const reply = await within(this.options.deadline ?? Infinity, () => (via === 'produck' ? this.viaProduck(id!, ask) : this.direct(key!, ask))).catch(
          (error: unknown): Reply => ({ status: statusOf(error), body: error instanceof Error ? error.message : String(error) }),
        );
        const failure = classify(reply.status);
        const log = (outcome: Line['outcome'], note?: string): void =>
          this.options.onLine?.({ via, service: NAME[service], what: ask.what, status: reply.status, ms: Date.now() - began, outcome, ...(note && { note }) });
        if (!failure) {
          log('ok');
          return (reply.body ?? {}) as Record<string, unknown>;
        }
        const wait = Math.min(reply.wait ?? 600 * 2 ** attempt * (0.8 + Math.random() * 0.4), 15_000);
        const time = Date.now() + wait + 1_000 < (this.options.deadline ?? Infinity);
        if (failure === 'busy') {
          last = new WireError('busy', `${NAME[service]} is busy. Try again in a minute`, reply.status);
          if (attempt < 2 && time) {
            log('retried', `Too many messages at once, waiting ${Math.max(1, Math.round(wait / 1000))} s`);
            await this.sleep(wait);
            continue;
          }
        } else if (failure === 'down' || failure === 'timeout') {
          if (!ask.repeatable && (failure === 'timeout' || reply.status === 0)) {
            log('failed', 'No answer. It may have arrived, so we do not send it twice');
            throw new WireError('maybe', `${NAME[service]} did not answer. The message may have arrived. Look before you send it again`, reply.status);
          }
          last = new WireError('down', `${NAME[service]} is not answering`, reply.status);
          // With another way to go, one more try here is enough.
          if (attempt < (more ? 1 : 2) && time) {
            log('retried', 'No good answer, trying again');
            await this.sleep(wait);
            continue;
          }
        } else if (via === 'produck' && (failure === 'login' || failure === 'credits') && !fromProvider(service, reply.body)) {
          resting.set(service, Date.now() + 5 * 60_000);
          last = new WireError('login', `${NAME[service]} is not connected in Produck`, reply.status);
        } else {
          log('failed', plain(service, reply));
          throw new WireError(failure === 'missing' || NOBODY.test(words(reply.body)) ? 'gone' : failure === 'login' ? 'login' : 'refused', plain(service, reply), reply.status);
        }
        log(more ? 'retried' : 'failed', more ? `${last.trouble === 'down' ? 'No good answer through Produck' : last.message}. Asking ${NAME[service]} directly` : last.message);
        break;
      }
    }
    throw last;
  }

  private async viaProduck(id: string, ask: Ask): Promise<Reply> {
    const strings = (o?: Record<string, string>): Record<string, string> | undefined => o && Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]));
    const reply = await this.produck.call(
      { route_id: `${id}:${ask.method.toLowerCase()}:${ask.path}`, ...(ask.params && { path_params: strings(ask.params)! }), ...(ask.query && { query: strings(ask.query)! }), ...(ask.body && { body: ask.body }) },
      15_000,
    );
    return this.read(ask.service, reply.status, reply.body, reply.headers['retry-after']);
  }

  private async direct(key: string, ask: Ask): Promise<Reply> {
    const path = ask.path.replace(/\{(\w+)\}/g, (_, name: string) => encodeURIComponent(ask.params?.[name] ?? ''));
    const url = new URL(`${BASE[ask.service]}${ask.service === 'telegram' ? `/bot${key}` : ''}${path}`);
    for (const [k, v] of Object.entries(ask.query ?? {})) url.searchParams.set(k, v);
    const reply = await (this.options.fetch ?? fetch)(url, {
      method: ask.method,
      headers: {
        ...(ask.service !== 'telegram' && { authorization: `${ask.service === 'discord' ? 'Bot' : 'Bearer'} ${key}` }),
        ...(ask.body && { 'content-type': 'application/json; charset=utf-8' }),
        'user-agent': 'DiscordBot (https://github.com/RudraO2/ducks-in-a-row, 1.0)',
      },
      ...(ask.body && { body: JSON.stringify(ask.body) }),
      signal: AbortSignal.timeout(12_000),
    }).catch((error: unknown) => {
      // The address holds the Telegram key, and some errors repeat the address.
      throw new Error(String(error instanceof Error ? error.message : error).replaceAll(key, '…'));
    });
    const text = await reply.text();
    let body: unknown = text;
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      // Not JSON: keep the words for the note.
    }
    return this.read(ask.service, reply.status, body, reply.headers.get('retry-after') ?? undefined);
  }

  private read(service: Service, status: number, body: unknown, after?: string): Reply {
    const b = body as { ok?: boolean; error?: string; result?: unknown; retry_after?: number; parameters?: { retry_after?: number } } | undefined;
    const seconds = Number(b?.retry_after ?? b?.parameters?.retry_after ?? after);
    const wait = Number.isFinite(seconds) && seconds > 0 ? { wait: seconds * 1000 + 150 } : {};
    if (service === 'slack' && status === 200 && b?.ok === false) return { status: SLACK[b.error ?? ''] ?? 400, body, ...wait };
    if (service === 'telegram' && status === 200 && b?.ok) return { status, body: typeof b.result === 'object' ? b.result : { result: b.result } };
    return { status, body, ...wait };
  }
}

/** Did the chat service itself say no, or only the router? */
const fromProvider = (service: Service, body: unknown): boolean =>
  !!body && typeof body === 'object' && (service === 'discord' ? 'code' in body && typeof (body as { code: unknown }).code === 'number' : 'ok' in body);

/** A reply, and the message it should stand under was deleted. */
const NOBODY = /REPLIES_UNKNOWN_MESSAGE|message to be replied not found|replied message not found|thread_not_found/i;
const words = (body: unknown): string => (typeof body === 'string' ? body : JSON.stringify(body ?? ''));

function plain(service: Service, { status, body }: Reply): string {
  if (NOBODY.test(words(body))) return 'Their message is gone, so there was nothing to reply to';
  const b = (body ?? {}) as { message?: string; description?: string; error?: string; code?: number };
  const said = b.description ?? b.message ?? b.error ?? '';
  if (status === 401) return `${NAME[service]} does not accept our key`;
  if (b.code === 50001 || /not_in_channel|not a member|kicked|chat not found|channel_not_found/i.test(said)) return `The bot is not in this ${service === 'telegram' ? 'group' : 'channel'} any more`;
  if (status === 403 || /not enough rights|missing_scope/i.test(said)) return 'The bot is not allowed to do this here';
  if (status === 404 || /message to (edit|delete) not found|message_not_found/i.test(said)) return 'That message or channel is gone';
  return `${NAME[service]} refused it${said ? `: ${said.slice(0, 120)}` : ''}`;
}
