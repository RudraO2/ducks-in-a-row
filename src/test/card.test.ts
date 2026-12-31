import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env['DUCKS_DATA'] = mkdtempSync(join(tmpdir(), 'ducks-'));
process.env['DUCKS_VISITOR_LIMIT'] = '2';
process.env['DUCKS_DAILY_LIMIT'] = '3';
delete process.env['BLOB_READ_WRITE_TOKEN'];
delete process.env['PUBLIC_URL'];
const { handle, loadReport } = await import('../server/app.js');
const { spend } = await import('../server/http.js');
const { preview, words } = await import('../server/card.js');
const { reply } = await import('../shared/reply.js');
const get = (path: string): Promise<Response> => handle(new Request(`https://ducks.example${path}`));

test('a shared link shows the answer in a chat', async () => {
  const html = await (await get('/r/quackathon')).text();
  assert.match(html, /og:title" content="Quackathon · Submit by: 1 Jan 2027, 8 pm IST"/);
  assert.match(html, /og:image" content="https:\/\/ducks\.example\/api\/card\?id=quackathon&amp;v=\d+"/);
});

test('an unknown report still gives a plain preview', async () => {
  const res = await get('/r/nothere1');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /og:title" content="Ducks in a Row"/);
});

test('words from a page cannot break out of the preview', async () => {
  const report = structuredClone(await loadReport('quackathon'));
  report.subject.title = '"/><script>alert(1)</script>';
  assert.doesNotMatch(preview(report, 'https://ducks.example'), /<script>/);
});

test('the preview never names an answer nobody has settled', async () => {
  const report = structuredClone(await loadReport('quackathon-before'));
  report.questions = report.questions.filter((q) => q.state === 'disagree' && q.confidence === 'unsettled');
  assert.match(words(report).title, /not settled yet/);
});

test('the card is a picture, with and without a disagreement', async () => {
  for (const change of [false, true]) {
    const report = structuredClone(await loadReport('quackathon'));
    if (change) report.questions = report.questions.filter((q) => q.state !== 'disagree');
    const { card } = await import('../server/card.js');
    const png = Buffer.from(await card(report).arrayBuffer());
    assert.equal(png.subarray(1, 4).toString(), 'PNG');
    assert.ok(png.length > 10_000);
  }
});

test('the chat answer has the pick, an exact quote, the other answers and the link', async () => {
  const report = await loadReport('quackathon');
  const q = report.questions.find((x) => x.state === 'disagree')!;
  const text = reply(report, q, 'https://ducks.example/r/quackathon');
  assert.match(text, /^Submit by: 1 Jan 2027, 8 pm IST/);
  const quote = /“(.+)”/.exec(text)![1]!;
  assert.ok(report.claims.some((c) => c.quote.replace(/\s+/g, ' ').trim() === quote));
  for (const row of q.rows.slice(1)) assert.ok(text.includes(row.display.replace(':00 ', ' ')));
  assert.ok(text.endsWith('https://ducks.example/r/quackathon'));
});

test('an unsettled question is not answered in the chat', async () => {
  const report = await loadReport('quackathon-before');
  const q = report.questions.find((x) => x.state === 'disagree' && x.confidence === 'unsettled')!;
  assert.match(reply(report, q, 'x'), /Nobody has settled this yet/);
});

test('a visitor hears whose limit it is, and practice does not use up real checks', async () => {
  const as = (who: string): Request => new Request('https://ducks.example', { headers: { 'x-forwarded-for': who } });
  await spend(as('a'));
  await spend(as('a'));
  await assert.rejects(spend(as('a')), /You have used your 2 free checks for today/);
  await spend(as('a'), 'practice');
  await spend(as('b'));
  await assert.rejects(spend(as('b')), /shared checks are used up/);
});
