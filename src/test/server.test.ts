import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env['DUCKS_DATA'] = mkdtempSync(join(tmpdir(), 'ducks-'));
process.env['DUCKS_VISITOR_LIMIT'] = '0';
process.env['CRON_SECRET'] = 'a-secret-for-tests';
delete process.env['BLOB_READ_WRITE_TOKEN'];
delete process.env['PUBLIC_URL'];
const { handle } = await import('../server/app.js');

const get = (path: string, headers: Record<string, string> = {}): Promise<Response> => handle(new Request(`https://ducks.example${path}`, { headers }));
const post = (path: string, body: unknown): Promise<Response> => handle(new Request(`https://ducks.example${path}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }));

test('bad requests get plain words and the right status', async () => {
  assert.equal((await post('/api/check', '{')).status, 400);
  assert.equal((await post('/api/check', {})).status, 400);
  assert.equal((await post('/api/check', { url: 'http://' })).status, 400);
  assert.equal((await get('/api/report?id=nothere1')).status, 404);
  assert.equal((await get('/api/report?id=../../.env')).status, 404);
  assert.equal((await get('/api/nothing')).status, 404);
  assert.match(((await (await get('/api/report?id=nothere1')).json()) as { error: string }).error, /no report/);
});

test('the shared checks have a limit', async () => {
  const res = await post('/api/check', { url: 'https://example.com' });
  assert.equal(res.status, 429);
  assert.match(((await res.json()) as { error: string }).error, /own Produck key/);
});

test('a practice page can be changed, but only to the preset values', async () => {
  const page = async (): Promise<string> => (await (await get('/practice/abcdef1234/listing')).text()).split('<script>')[0]!;
  assert.match(await page(), /9:00 pm IST/);
  assert.equal((await post('/api/practice', { id: 'abcdef1234', page: 'listing', field: 'closes', value: 0 })).status, 200);
  assert.match(await page(), /6:00 pm IST/);
  assert.doesNotMatch(await page(), /9:00 pm IST/);
  for (const bad of [{ value: 7 }, { field: '__proto__' }, { page: 'other' }, { id: '../x' }, { value: 0.5 }])
    assert.equal((await post('/api/practice', { id: 'abcdef1234', page: 'listing', field: 'closes', value: 0, ...bad })).status, 400, JSON.stringify(bad));
});

test('the shipped sample opens, and watching it makes a copy', async () => {
  const sample = (await (await get('/api/report?id=quackathon')).json()) as { id: string; questions: unknown[] };
  assert.equal(sample.id, 'quackathon');
  const { report: watched, key } = (await (await post('/api/watch', { id: 'quackathon', every: 'day' })).json()) as { report: { id: string; watch?: unknown }; key: string };
  assert.notEqual(watched.id, 'quackathon');
  assert.ok(watched.watch);
  assert.equal(((await (await get('/api/report?id=quackathon')).json()) as { watch?: unknown }).watch, undefined);
  assert.equal(((await (await get(`/api/report?id=${watched.id}`)).json()) as { questions: unknown[] }).questions.length, sample.questions.length);
  const off = async (headers: Record<string, string>): Promise<{ id: string }> =>
    ((await (await handle(new Request('https://ducks.example/api/watch', { method: 'POST', headers, body: JSON.stringify({ id: watched.id, every: 'off' }) }))).json()) as { report: { id: string } }).report;
  assert.notEqual((await off({})).id, watched.id, 'a stranger gets a copy');
  assert.ok(((await (await get(`/api/report?id=${watched.id}`)).json()) as { watch?: unknown }).watch, 'and cannot stop the watch');
  assert.equal((await off({ 'x-report-key': key })).id, watched.id);
  assert.match(await (await get('/api/calendar?id=quackathon')).text(), /^BEGIN:VCALENDAR/);
  assert.match(await (await get('/api/feed?id=quackathon')).text(), /<feed/);
});

test('the clock can only be run by the scheduler', async () => {
  assert.equal((await get('/api/tick')).status, 401);
  assert.equal((await get('/api/tick', { authorization: 'Bearer wrong-secret-here!' })).status, 401);
  assert.deepEqual(await (await get('/api/tick', { authorization: 'Bearer a-secret-for-tests' })).json(), { checked: 0, changed: 0 });
});

test('other agents can list the tools and read a report', async () => {
  const call = async (method: string, params: unknown = {}): Promise<any> => {
    const res = await handle(new Request('https://ducks.example/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }));
    return ((await res.json()) as { result: unknown }).result;
  };
  assert.deepEqual((await call('tools/list')).tools.map((t: { name: string }) => t.name), ['check_link', 'get_report']);
  assert.match((await call('tools/call', { name: 'get_report', arguments: { id: 'quackathon' } })).content[0].text, /go with:/);
});

test('every example on the home page can be opened', async () => {
  for (const id of ['quackathon', 'gsoc']) assert.equal((await get(`/api/report?id=${id}`)).status, 200, id);
});
