import { mkdir, readdir } from 'node:fs/promises';
import { readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { BlobPreconditionFailedError, del, get, list, put } from '@vercel/blob';

type Entry<T> = { value: T; version: string };

/** Small JSON files. Vercel Blob when it is set up, a local folder otherwise. */
export interface Store {
  read<T>(key: string): Promise<T | undefined>;
  entry<T>(key: string): Promise<Entry<T> | undefined>;
  write(key: string, value: unknown, version?: string): Promise<boolean>;
  remove(key: string, version?: string): Promise<boolean>;
  /** Every key in a folder. The prefix ends with a slash. */
  keys(prefix: string): Promise<string[]>;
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

export const store: Store = process.env.BLOB_READ_WRITE_TOKEN ? new Blobs() : new Files(process.env.DUCKS_DATA ?? '.data');
