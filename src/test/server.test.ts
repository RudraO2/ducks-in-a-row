import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

process.env['DUCKS_DATA'] = mkdtempSync(join(tmpdir(), 'ducks-'));
process.env['DUCKS_VISITOR_LIMIT'] = '0';
process.env['CRON_SECRET'] = 'a-secret-for-tests';
delete process.env['BLOB_READ_WRITE_TOKEN'];
delete process.env['PUBLIC_URL'];
const { handle, loadReport, saveRecheck, tick } = await import('../server/app.js');
const { spend } = await import('../server/http.js');
const { store } = await import('../server/store.js');

test('an old watch moves out of the report and stale writes cannot undo newer work', async () => {
  const report = { ...await loadReport('quackathon'), id: 'race1', watch: { every: 'day' as const, nextAt: '2099-01-01' } };
  const key = 'checks/race1.json';
  const mark = 'watching/race1.json';
  await store.write(key, { report, texts: {} });
  await store.write(mark, 1);
  assert.deepEqual((await loadReport(report.id)).watch, report.watch);
  const old = (await store.entry<{ report: typeof report }>(key))!;
  assert.equal(old.value.report.watch, undefined);
  const before = (await store.entry(mark))!;
  await store.write(mark, { every: 'hour', nextAt: '2099-01-01' });
  assert.equal(await store.write(mark, report.watch, before.version), false);
  assert.equal(await store.remove(mark, before.version), false);
  const fresh = await saveRecheck({ report, texts: {} }, old.version, false);
  assert.equal(fresh?.watch?.every, 'hour');
  assert.equal(await saveRecheck({ report, texts: {} }, old.version, true), undefined);
  const copy = await saveRecheck({ report: { ...report, headline: 'Copy' }, texts: {} }, old.version, false);
  assert.ok(copy && copy.id !== report.id && !copy.watch);
  assert.equal((await loadReport(copy.id)).headline, 'Copy');
  assert.notEqual((await loadReport(report.id)).headline, 'Copy');
  await store.remove(mark);
  assert.equal((await loadReport(report.id)).watch, undefined);
});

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

test('a pasted message is refused before spending a ticket', async () => {
  const report = await loadReport('gsoc');
  report.id = 'paste1';
  report.sources = [{ id: 'p1', kind: 'pasted', title: 'Message', owner: 'unknown', url: '', status: 'read' }];
  await store.write('checks/paste1.json', { report, texts: { p1: 'Message' } });
  const res = await post('/api/recheck', { id: report.id });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: 'A pasted message cannot be read again. Paste the new text and start a new check' });
});

test('sample texts have no public report or feed', async () => {
  for (const id of ['gsoc-texts', 'quackathon-texts', 'quackathon-before-texts']) {
    for (const route of ['report', 'feed', 'calendar']) assert.equal((await get(`/api/${route}?id=${id}`)).status, 404);
  }
});

test('the shared checks have a limit', async () => {
  const res = await post('/api/check', { url: 'https://example.com' });
  assert.equal(res.status, 429);
  assert.match(((await res.json()) as { error: string }).error, /own Produck key/);
});

test('own keys have separate visitor and total limits for both kinds of check', async () => {
  const headers = { 'x-produck-key': 'pk_123456789012345678901' };
  const req = new Request('https://ducks.example', { headers });
  for (let i = 0; i < 25; i++) await spend(req);
  const run = (path: string, body: unknown, visitor = 'local') => handle(new Request(`https://ducks.example/api/${path}`, {
    method: 'POST', headers: { ...headers, 'x-forwarded-for': visitor }, body: JSON.stringify(body),
  }));
  assert.equal((await run('check', { url: 'https://example.com' })).status, 429);
  process.env.DUCKS_OWN_LIMIT = '25';
  const response = await run('recheck', { id: 'gsoc' }, 'another');
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), { error: "Today's checks are used up. Please come back tomorrow" });
  delete process.env.DUCKS_OWN_LIMIT;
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

test('the practice editor restores a choice on rejection or lost connection', async () => {
  const html = await (await get('/practice/try1234/listing')).text();
  const script = html.split('<script>')[1]!.split('</script>')[0]!;
  const selects: { value: string; disabled: boolean; onchange(): Promise<void> }[] = [];
  const line = { textContent: '', setAttribute() {} };
  const createElement = (name: string) => {
    if (name === 'p') return line;
    const element = { append() {}, remove() {}, querySelectorAll: () => selects, add() {} };
    if (name === 'select') selects.push(element as unknown as typeof selects[number]);
    return element;
  };
  let replies = 0;
  let reloads = 0;
  runInNewContext(script, {
    document: { createElement, body: { append() {} } }, Option: class {}, sessionStorage: { getItem: () => '1', setItem() {} },
    location: { reload: () => reloads++ }, fetch: async () => {
      if (++replies === 1) throw new Error('offline');
      return { ok: replies !== 2, json: async () => ({ ok: replies === 4 }) };
    },
  });
  const field = selects[0]!;
  for (let i = 0; i < 3; i++) {
    field.value = '0';
    await field.onchange();
    assert.equal(field.value, '1');
    assert.equal(field.disabled, false);
    assert.match(line.textContent, /Could not save/);
    assert.equal(reloads, 0);
  }
  await field.onchange();
  assert.equal(reloads, 1);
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
  assert.deepEqual(await (await get('/api/tick', { authorization: 'Bearer a-secret-for-tests' })).json(), { rooms: 0, reminders: 0, checked: 0, changed: 0 });
});

test('other agents can list the tools and read a report', async () => {
  const call = async (method: string, params: unknown = {}): Promise<any> => {
    const res = await handle(new Request('https://ducks.example/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }));
    return ((await res.json()) as { result: unknown }).result;
  };
  assert.deepEqual((await call('tools/list')).tools.map((t: { name: string }) => t.name), ['check_link', 'get_report', 'event_facts', 'ask_event', 'prepare_change']);
  assert.match((await call('tools/call', { name: 'get_report', arguments: { id: 'quackathon' } })).content[0].text, /go with:/);
});

test('an agent can read an event, and only the crew can prepare a change', async () => {
  const made = await handle(new Request('https://ducks.example/api/room/new', { method: 'POST', body: JSON.stringify({ practice: true }) }));
  const { room, key } = JSON.parse((await made.text()).trim().split('\n').at(-1)!.replace(/^data: /, '')) as { room: { id: string }; key: string };
  const call = async (name: string, args: unknown, headers = {}): Promise<string> => {
    const res = await handle(new Request('https://ducks.example/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }));
    return ((await res.json()) as any).result.content[0].text;
  };
  const facts = await call('event_facts', { event: `https://ducks.example/e/${room.id}` });
  assert.match(facts, /a practice event, not a real one/);
  assert.match(facts, /Entries close: .*6:00 pm IST/);
  assert.match(await call('event_facts', { event: 'nothing-here' }), /no room with that address/);
  const change = { event: room.id, topic: 'entries close', value: '2 hours later' };
  assert.match(await call('prepare_change', change), /needs the key/);
  assert.match(await call('prepare_change', change, { 'x-room-key': key }), /Nothing has been posted. Approve it here: https:\/\/ducks.example\/desk\//);
  // Prepared is not decided.
  assert.equal(await call('event_facts', { event: room.id }), facts);
});

test('every example on the home page can be opened', async () => {
  for (const id of ['quackathon', 'quackathon-before', 'gsoc']) assert.equal((await get(`/api/report?id=${id}`)).status, 200, id);
});

test('the clock takes the oldest first and leaves the next batch for later', async (t) => {
  const sample = await loadReport('gsoc');
  for (const n of [4, 2, 3, 1]) {
    const id = 'due' + (5 - n);
    await store.write(`checks/${id}.json`, { report: { ...sample, id }, texts: {} });
    await store.write(`watching/${id}.json`, { every: 'hour', nextAt: '2020-01-0' + n });
  }
  const start = Date.now();
  let now = start;
  t.mock.method(Date, 'now', () => now);
  const seen: string[] = [];
  const result = await tick(10, async ({ report }, deadline) => {
    assert.equal(deadline, start + 220_000);
    seen.push(report.id);
    await Promise.resolve();
    now = deadline;
    return report;
  });
  assert.deepEqual(seen, ['due4', 'due3', 'due2']);
  assert.equal(result.checked, 3);
  assert.deepEqual(await store.read('watching/due1.json'), { every: 'hour', nextAt: '2020-01-04' });
});

test('the version of a compressed file is still accepted when it is written back', async () => {
  const { strong } = await import('../server/store.js');
  assert.equal(strong('W/"b1ec"'), '"b1ec"');
  assert.equal(strong('"b1ec"'), '"b1ec"');
});
