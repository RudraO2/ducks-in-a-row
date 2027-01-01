import { mkdir, readdir } from 'node:fs/promises';
import { readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { BlobPreconditionFailedError, del, get, list, put } from '@vercel/blob';

type Entry<T> = { value: T; version: string };

/** Small JSON files. Redis or Vercel Blob when one is set up, a local folder otherwise. */
export interface Store {
  read<T>(key: string): Promise<T | undefined>;
  entry<T>(key: string): Promise<Entry<T> | undefined>;
  write(key: string, value: unknown, version?: string): Promise<boolean>;
  remove(key: string, version?: string): Promise<boolean>;
  /** Every key in a folder. The prefix ends with a slash. */
  keys(prefix: string): Promise<string[]>;
}

/** Change one small file that several callers write. `change` may run more than once. Undefined: too many at the same moment. */
export async function amend<V, T>(key: string, blank: () => V, change: (value: V) => T): Promise<{ out: T } | undefined> {
  for (let tries = 0; tries < 12; tries++) {
    const entry = await store.entry<V>(key);
    const value = entry?.value ?? blank();
    const out = change(value);
    if (await store.write(key, value, entry?.version)) return { out };
    await new Promise((r) => setTimeout(r, 30 + Math.random() * 90 * (tries + 1)));
  }
  return undefined;
}

class Files implements Store {
  constructor(private readonly root: string) {}
  async read<T>(key: string): Promise<T | undefined> {
    return (await this.entry<T>(key))?.value;
  }
  private version(file: string): string | undefined {
    const info = statSync(file, { bigint: true, throwIfNoEntry: false });
    return info && `${info.ino}-${info.mtimeNs}`;
  }
  async entry<T>(key: string): Promise<Entry<T> | undefined> {
    const file = join(this.root, key);
    try {
      const version = this.version(file);
      if (!version) return undefined;
      return { value: JSON.parse(readFileSync(file, 'utf8')) as T, version };
    } catch (error) {
      // Missing is an answer. Anything else is trouble, and must not look like "there is nothing".
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }
  async remove(key: string, version?: string): Promise<boolean> {
    const file = join(this.root, key);
    if (version && this.version(file) !== version) return false;
    rmSync(file, { force: true });
    return true;
  }
  async write(key: string, value: unknown, version?: string): Promise<boolean> {
    const file = join(this.root, key);
    await mkdir(dirname(file), { recursive: true });
    // No other local request can run between the comparison and the rename.
    if (version && this.version(file) !== version) return false;
    const temp = join(this.root, randomUUID());
    writeFileSync(temp, JSON.stringify(value));
    renameSync(temp, file);
    return true;
  }
  async keys(prefix: string): Promise<string[]> {
    const names = await readdir(join(this.root, prefix)).catch(() => [] as string[]);
    return names.map((n) => `${prefix}${n}`);
  }
}

/** Larger files travel compressed, and their version then starts with W/. A write only accepts the plain one. */
export const strong = (etag: string): string => etag.replace(/^W\//, '');

class Blobs implements Store {
  async read<T>(key: string): Promise<T | undefined> {
    return (await this.entry<T>(key))?.value;
  }
  async entry<T>(key: string): Promise<Entry<T> | undefined> {
    const found = await get(key, { access: 'private', useCache: false });
    if (!found || found.statusCode !== 200) return undefined;
    return { value: (await new Response(found.stream).json()) as T, version: strong(found.blob.etag) };
  }
  async remove(key: string, ifMatch?: string): Promise<boolean> {
    return conditional(del(key, { ifMatch }));
  }
  async write(key: string, value: unknown, ifMatch?: string): Promise<boolean> {
    return conditional(put(key, JSON.stringify(value), { access: 'private', addRandomSuffix: false, allowOverwrite: true, ifMatch, contentType: 'application/json' }));
  }
  async keys(prefix: string): Promise<string[]> {
    const out: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await list({ prefix, limit: 1000, ...(cursor && { cursor }) });
      out.push(...page.blobs.map((b) => b.pathname));
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return out;
  }
}

/**
 * Redis over HTTP, as Upstash offers it. Each value starts with its version on a line of its own.
 * The free plan allows 500,000 commands a month. Vercel Blob allows 2,000 writes, then stops for 30 days.
 */
export class Redis implements Store {
  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  /** A lost answer is safe to ask for again: a write that already happened recognises its own version. */
  private async run<T>(...command: (string | number)[]): Promise<T> {
    let last: unknown;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 150 * 3 ** attempt * (0.7 + Math.random() * 0.6)));
      try {
        const res = await this.fetcher(this.url, { method: 'POST', headers: { authorization: `Bearer ${this.token}` }, body: JSON.stringify(command), signal: AbortSignal.timeout(10_000) });
        const body = (await res.json()) as { result?: T; error?: string };
        if (res.ok && !body.error) return body.result as T;
        last = new Error(`The store said ${res.status}: ${(body.error ?? '').slice(0, 200)}`);
        if (res.status < 500 && res.status !== 429) break;
      } catch (error) {
        last = error;
      }
    }
    throw last;
  }
  async read<T>(key: string): Promise<T | undefined> {
    return (await this.entry<T>(key))?.value;
  }
  async entry<T>(key: string): Promise<Entry<T> | undefined> {
    const text = await this.run<string | null>('GET', key);
    if (text === null) return undefined;
    const cut = text.indexOf('\n');
    return { value: JSON.parse(text.slice(cut + 1)) as T, version: text.slice(0, cut) };
  }
  async write(key: string, value: unknown, version = ''): Promise<boolean> {
    const next = randomUUID();
    const script = `local cur = redis.call('GET', KEYS[1])
local has = cur and string.sub(cur, 1, (string.find(cur, '\\n') or 1) - 1) or ''
if has == ARGV[2] then return 1 end
if ARGV[1] ~= '' and has ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2] .. '\\n' .. ARGV[3])
return 1`;
    return (await this.run<number>('EVAL', script, 1, key, version, next, JSON.stringify(value))) === 1;
  }
  async remove(key: string, version = ''): Promise<boolean> {
    const script = `local cur = redis.call('GET', KEYS[1])
if not cur then return 1 end
if ARGV[1] ~= '' and string.sub(cur, 1, (string.find(cur, '\\n') or 1) - 1) ~= ARGV[1] then return 0 end
redis.call('DEL', KEYS[1])
return 1`;
    return (await this.run<number>('EVAL', script, 1, key, version)) === 1;
  }
  async keys(prefix: string): Promise<string[]> {
    const out = new Set<string>();
    let cursor = '0';
    do {
      const [next, found] = await this.run<[string, string[]]>('SCAN', cursor, 'MATCH', `${prefix.replace(/[*?[\]\\]/g, '\\$&')}*`, 'COUNT', 1000);
      for (const key of found) out.add(key);
      cursor = String(next);
    } while (cursor !== '0');
    return [...out].sort();
  }
}

async function conditional(operation: Promise<unknown>): Promise<boolean> {
  try {
    await operation;
    return true;
  } catch (error) {
    if (error instanceof BlobPreconditionFailedError) return false;
    throw error;
  }
}

const samples = new Files(join(import.meta.dirname, '../../samples'));

/** The companion texts are private inputs, never reports. */
export async function sample<T>(id: string, texts = false): Promise<T | undefined> {
  const files = await samples.keys('');
  if (id.endsWith('-texts') || !files.includes(`${id}.json`)) return undefined;
  return samples.read<T>(`${id}${texts ? '-texts' : ''}.json`);
}

const { KV_REST_API_URL: redis, KV_REST_API_TOKEN: redisKey } = process.env;
export const store: Store = redis && redisKey ? new Redis(redis, redisKey) : process.env.BLOB_READ_WRITE_TOKEN ? new Blobs() : new Files(process.env.DUCKS_DATA ?? '.data');
