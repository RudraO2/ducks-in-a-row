import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProduckPort } from '../engine/produck.js';
import { isDoor, readPage, sameAddress } from '../engine/reader.js';
import { Router } from '../engine/router.js';
import { pageOwner, scout } from '../engine/scout.js';
import { pastedPage } from '../engine/check.js';
import type { Model } from '../engine/model.js';

test('a host proves nothing and an organiser link only settles unknown ownership', () => {
  for (const url of ['https://github.com/a/b', 'https://docs.google.com/document/d/ABC', 'https://x.notion.site/page']) {
    const links = [pastedPage({ label: 'Rules', text: url }, 'p1')];
    assert.equal(pageOwner('unknown', url, []), 'unknown');
    assert.equal(pageOwner('unknown', url, links), 'organiser');
    assert.equal(pageOwner('third-party', url, links), 'third-party');
    links[0]!.source.owner = 'unknown';
    assert.equal(pageOwner('unknown', url, links), 'unknown');
  }
});

test('parallel reads reserve their page slots before any replies arrive', async () => {
  const uses = Array.from({ length: 12 }, (_, i) => ({
    type: 'tool_use', name: 'read_page', id: String(i), input: { url: 'https://x.com/page/' + i, name: 'Post', run_by: 'unknown' },
  }));
  let turns = 0;
  const model = { deadline: Infinity, timeLeft: () => ({}), count: () => {},
    client: { messages: { create: async () => turns++ ? { stop_reason: 'end_turn' } : { stop_reason: 'tool_use', content: uses } } },
  } as unknown as Model;
  const router = new Router({ search: async () => [], close: async () => undefined,
    call: async () => ({ status: 200, headers: {}, body: { title: 'Paper Boat Weekend', description: 'Rules' } }),
  });
  const pages = await scout(model, router, [], { title: 'Paper Boat Weekend', about: '' }, '', '', {
    say: () => {}, page: () => {}, source: () => {}, trouble: () => assert.fail(),
  });
  assert.equal(pages.length, 7);
  assert.equal(router.calls.length, 7);

  // The same pages for an event they never name: read, shown as left out, never used.
  turns = 0;
  const left = new Set<string>();
  const none = await scout(model, router, [], { title: 'Lakeside Hack', about: '' }, '', '', {
    say: () => {}, page: () => assert.fail('nothing to read'), source: (s) => void (s.status === 'unused' && left.add(s.id)), trouble: () => assert.fail(),
  });
  assert.equal(none.length, 0);
  assert.equal(left.size, 7);
});

// An address that does not exist, so that the plain fetch cannot help.
const url = 'https://boats.invalid/rules';

test('only tracking, fragments, www, a final slash and parameter order are ignored', () => {
  assert.ok(sameAddress(url + '?v=A&id=3&id=1', 'https://www.boats.invalid/rules/?id=1&ref=x&v=A&utm_source=x&id=3&gclid=y#here'));
  for (const other of ['/Rules', '/rules?v=A', '/rules?id=1', '/rules?edition=2026']) {
    assert.ok(!sameAddress(url, 'https://boats.invalid' + other));
  }
  assert.ok(!sameAddress(url + '?v=A', url + '?v=a'));
});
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

test('a service that is busy is not asked a second time under another address', async () => {
  let asked = 0;
  const port: ProduckPort = { search: async () => [], call: async (spec) => (spec.route_id.startsWith('firecrawl') ? (asked++, { status: 429, headers: {}, body: {} }) : { status: 500, headers: {}, body: {} }), close: async () => undefined };
  await assert.rejects(readPage(url, new Router(port, { sleep: async () => undefined, resting: new Map() }), 'test', true));
  assert.equal(asked, 1);
});

test('a login page is not taken for the page', async () => {
  assert.ok(isDoor({ title: 'Sign in', text: 'Enter your email and password to go on. '.repeat(4) }));
  assert.ok(!isDoor({ title: 'Rules', text: words }));
  const { router } = firecrawl(() => ({ text: 'Sign in with your email and password to see this page. '.repeat(3) }));
  await assert.rejects(readPage(url, router, 'test'), /asks for a login/);
});
