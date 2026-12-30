import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProduckPort } from '../engine/produck.js';
import { readPage } from '../engine/reader.js';
import { Router } from '../engine/router.js';

// An address that does not exist, so that the plain fetch cannot help.
const url = 'https://boats.invalid/rules';
const words = 'Entries close on 14 March 2027 at 6 pm. '.repeat(4);

function firecrawl(answer: (address: string) => { status?: number; state?: string; text?: string }) {
  const asked: string[] = [];
  const port: ProduckPort = {
    search: async () => [],
    call: async (spec) => {
      const address = String((spec.body as { url?: string } | undefined)?.url ?? '');
      if (!spec.route_id.startsWith('firecrawl')) return { status: 500, headers: {}, body: {} };
      asked.push(address);
      const a = answer(address);
      return { status: 200, headers: {}, body: { data: { markdown: a.text ?? words, metadata: { title: 'Rules', statusCode: a.status ?? 200, cacheState: a.state ?? 'miss' } } } };
    },
    close: async () => undefined,
  };
  return { asked, router: new Router(port, { sleep: async () => undefined, resting: new Map() }) };
}

test('a stored copy is not taken for the live page', async () => {
  const { asked, router } = firecrawl((a) => (a.includes('ducks=') ? { text: words.replaceAll('6 pm', '9 pm') } : { state: 'hit' }));
  const page = await readPage(url, router, 'test');
  assert.match(page.text, /9 pm/);
  assert.equal(page.url, url);
  assert.ok(!page.cached);
  assert.equal(asked.length, 2);
});

test('when only a stored copy can be had, the report says so', async () => {
  const { router } = firecrawl((a) => (a.includes('ducks=') ? { status: 400 } : { state: 'hit' }));
  assert.equal((await readPage(url, router, 'test')).cached, true);
});

test('a second look goes straight for the live page', async () => {
  const { asked, router } = firecrawl(() => ({}));
  await readPage(url, router, 'test', true);
  assert.equal(asked.length, 1);
  assert.match(asked[0]!, /ducks=/);
});

test('a page that answers 404 is reported as 404', async () => {
  const { router } = firecrawl(() => ({ status: 404 }));
  await assert.rejects(readPage(url, router, 'test'), /404/);
});
