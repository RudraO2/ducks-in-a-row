import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProduckPort, RouteReply } from '../engine/produck.js';
import { RouteError, Router, type RouterOptions } from '../engine/router.js';

const reply = (status: number, body: unknown = {}): RouteReply => ({ status, headers: {}, body });

function setup(answers: (RouteReply | Error)[], options: RouterOptions = {}) {
  const asked: unknown[] = [];
  const port: ProduckPort = {
    search: async () => [{ routeId: 'needslogin:get:/x', access: 'connect_required' }],
    call: async (spec) => {
      asked.push(spec);
      const next = answers.shift() ?? reply(200);
      if (next instanceof Error) throw next;
      return next;
    },
    close: async () => undefined,
  };
  return { asked, router: new Router(port, { sleep: async () => undefined, resting: new Map(), ...options }) };
}
const fails = (failure: string) => (e: unknown): boolean => e instanceof RouteError && e.failure === failure;

test('search and execute share a deadline and do not sleep past it', async () => {
  const times: number[] = [];
  const router = new Router({
    search: async (_, __, ms) => { times.push(ms!); throw new Error('timeout'); },
    call: async (_, ms) => { times.push(ms); return reply(503); },
    close: async () => undefined,
  }, { deadline: Date.now() + 300, sleep: async () => assert.fail('no time for a retry') });
  await router.find('read');
  await assert.rejects(router.call({ route_id: 'github:get:/x' }, 'read'));
  assert.equal(times.length, 2);
  assert.ok(times[0]! <= 300 && times[1]! <= times[0]!);
  const expired = setup([], { deadline: Date.now() - 1 });
  await assert.rejects(expired.router.call({ route_id: 'github:get:/x' }, 'read'));
  assert.equal(expired.asked.length, 0);
});

test('a silent service cannot keep the router past the deadline', async () => {
  const router = new Router({
    search: () => new Promise(() => {}),
    call: () => new Promise(() => {}),
    close: async () => {},
  }, { deadline: Date.now() + 30, resting: new Map() });
  await Promise.all([router.find('test'), assert.rejects(router.call({ route_id: 'github:get:/x' }, 'test'), fails('timeout'))]);
  assert.deepEqual(router.calls.map((c) => c.status), [504, 504]);
});

test('structured HTTP errors win over misleading words on execute and search', async () => {
  for (const data of [{ status: 402 }, { statusCode: 402 }, { code: 402 }, { response: { status: 402 } }]) {
    const error = Object.assign(new Error('timed out'), data);
    const { router, asked } = setup([error]);
    await assert.rejects(router.call({ route_id: 'github:get:/x' }, 'read'), fails('credits'));
    assert.equal(asked.length, 1);
    const search = new Router({ search: async () => { throw error; }, call: async () => reply(200), close: async () => {} }, { resting: new Map() });
    assert.deepEqual(await search.find('read'), []);
    assert.deepEqual(search.calls.map((c) => c.status), [402]);
  }
});

test('search logs both attempts for a temporary failure and stops on a refusal', async () => {
  for (const status of [400, 401, 403, 404, 429, 503, 504]) {
    let attempts = 0;
    const router = new Router({ search: async () => {
      if (!attempts++) throw new Error('HTTP ' + status);
      return [];
    }, call: async () => reply(200), close: async () => {} }, { resting: new Map(), sleep: async () => {} });
    await router.find('test');
    const retry = status >= 429;
    assert.deepEqual(router.calls.map((c) => c.outcome), retry ? ['retried', 'ok'] : ['failed']);
    assert.equal(router.calls[0]?.status, status);
  }
});

test('a new session leaves the failed attempt in the log', async () => {
  const router = new Router({
    search: async (_, __, ___, reconnect) => { reconnect?.({ status: 404 }); return []; },
    call: async (_, __, reconnect) => { reconnect?.({ status: 404 }); return reply(200); },
    close: async () => {},
  }, { resting: new Map() });
  await router.find('test');
  await router.call({ route_id: 'github:get:/x' }, 'test');
  assert.deepEqual(router.calls.map((c) => c.status), [404, 200, 404, 200]);
});

test('a free route is tried twice when the service stumbles', async () => {
  const { asked, router } = setup([reply(503), reply(200, 'ok')]);
  assert.equal((await router.call({ route_id: 'github:get:/x' }, 'test')).body, 'ok');
  assert.equal(asked.length, 2);
  assert.deepEqual(router.calls.map((c) => c.outcome), ['retried', 'ok']);
});

test('a paid route is not tried twice, because a failed call still holds credits', async () => {
  const { asked, router } = setup([reply(502)]);
  await assert.rejects(router.call({ route_id: 'firecrawl:post:/scrape' }, 'test'), fails('down'));
  assert.equal(asked.length, 1);
  assert.equal(router.calls[0]?.outcome, 'switched');
});

test('out of credits closes that service and no other', async () => {
  const { asked, router } = setup([reply(402)]);
  await assert.rejects(router.call({ route_id: 'tavily:post:/search' }, 'test'), fails('credits'));
  await assert.rejects(router.call({ route_id: 'tavily:post:/extract' }, 'test'), fails('credits'));
  assert.equal(asked.length, 1);
  await router.call({ route_id: 'exa:post:/search' }, 'test');
  assert.deepEqual(router.calls.map((c) => c.outcome), ['switched', 'skipped', 'ok']);
});

test('nothing that could change something is ever sent', async () => {
  const { asked, router } = setup([]);
  for (const route_id of ['github:post:/repos/a/b/issues', 'gmail:delete:/messages/1', 'slack:post:/chat.postMessage']) await assert.rejects(router.call({ route_id }, 'test'), fails('blocked'));
  assert.equal(asked.length, 0);
});

test('time-outs, broken connections and unplugged services have plain words', async () => {
  const { router } = setup([new Error('Request timed out'), new Error('Request timed out')], { unplug: ['Firecrawl'] });
  await assert.rejects(router.call({ route_id: 'github:get:/x' }, 'test'), fails('timeout'));
  await assert.rejects(router.call({ route_id: 'firecrawl:post:/scrape' }, 'test'), fails('off'));
  assert.equal(router.calls.at(-1)?.note, 'Switched off for this run');
});

test('a route that needs an account is known before it is called', async () => {
  const { asked, router } = setup([]);
  await router.find('anything');
  await assert.rejects(router.call({ route_id: 'needslogin:get:/x' }, 'test'), fails('login'));
  assert.equal(asked.length, 0);
});

test('one check cannot spend without end', async () => {
  const { asked, router } = setup([], { paidLimit: 2 });
  await router.call({ route_id: 'exa:post:/search' }, 'a');
  await router.call({ route_id: 'exa:post:/search' }, 'b');
  await assert.rejects(router.call({ route_id: 'exa:post:/search' }, 'c'), fails('credits'));
  assert.equal(asked.length, 2);
});

test('query values are sent as text, as the router demands', async () => {
  const { asked, router } = setup([]);
  await router.call({ route_id: 'github:get:/x', query: { per_page: 5 as never } }, 'test');
  assert.deepEqual((asked[0] as { query: unknown }).query, { per_page: '5' });
});

test('a refusal that Produck throws is told apart from a broken service', async () => {
  const resting = new Map<string, number>();
  const thrown = new Error('Streamable HTTP error: {"error":{"code":-32000,"message":"access denied, not authenticated"}}');
  const { asked, router } = setup([thrown], { resting });
  await assert.rejects(router.call({ route_id: 'jina:get:/{url}' }, 'test'), fails('login'));
  assert.equal(asked.length, 1, 'a login problem is not tried twice');
  const later = setup([], { resting });
  assert.equal(later.router.unusable('jina:get:/{url}'), 'login');
  assert.equal(later.router.unusable('jina:post:/read'), undefined);
});
