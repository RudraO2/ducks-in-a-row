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
