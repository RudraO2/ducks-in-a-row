import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { del, get, list, put } from '@vercel/blob';

/** Small JSON files. Vercel Blob when it is set up, a local folder otherwise. */
export interface Store {
  read<T>(key: string): Promise<T | undefined>;
  write(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  /** Every key in a folder. The prefix ends with a slash. */
  keys(prefix: string): Promise<string[]>;
}

class Files implements Store {
  constructor(private readonly root: string) {}
  async read<T>(key: string): Promise<T | undefined> {
    try {
      return JSON.parse(await readFile(join(this.root, key), 'utf8')) as T;
    } catch (error) {
      // Missing is an answer. Anything else is trouble, and must not look like "there is nothing".
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }
  async remove(key: string): Promise<void> {
    await rm(join(this.root, key), { force: true });
  }
  async write(key: string, value: unknown): Promise<void> {
    const file = join(this.root, key);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(value));
  }
  async keys(prefix: string): Promise<string[]> {
    const names = await readdir(join(this.root, prefix)).catch(() => [] as string[]);
    return names.map((n) => `${prefix}${n}`);
  }
}

class Blobs implements Store {
  async read<T>(key: string): Promise<T | undefined> {
    const found = await get(key, { access: 'private', useCache: false });
    if (!found || found.statusCode !== 200) return undefined;
    return (await new Response(found.stream).json()) as T;
  }
  async remove(key: string): Promise<void> {
    await del(key);
  }
  async write(key: string, value: unknown): Promise<void> {
    await put(key, JSON.stringify(value), { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json' });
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

/** Real reports that ship with the code, for the home page. They cannot be changed. */
export async function sample<T>(id: string): Promise<T | undefined> {
  return /^[a-z-]{3,24}$/.test(id) ? new Files(join(import.meta.dirname, '../../samples')).read<T>(`${id}.json`) : undefined;
}

export const store: Store = process.env.BLOB_READ_WRITE_TOKEN ? new Blobs() : new Files(process.env.DUCKS_DATA ?? '.data');
