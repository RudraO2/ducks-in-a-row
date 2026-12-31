import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Claim, Question, Report } from '../shared/types.js';
import { emptyReport } from '../engine/check.js';
import { fixes, matchesReplacement, replacement, sameSentence } from '../engine/fix.js';
import { headline } from '../engine/verdict.js';
import type { Model } from '../engine/model.js';
import type { ProduckPort } from '../engine/produck.js';
import { changesBetween, keepIds, recheck } from '../engine/recheck.js';
import { atom, calendar } from '../server/feeds.js';

const claim = (id: string, sourceId: string, display: string, iso: string): Claim => ({ id, sourceId, quote: `closes ${display}`, before: '', after: '', value: { kind: 'instant', iso, precision: 'minute', zone: 'Asia/Kolkata' }, display, scope: [] });
const report = (claims: Claim[], questions: Question[]): Report => ({
  ...emptyReport({ url: 'https://a.example/' }), id: 'abc123', status: 'done', subject: { title: 'Boats, big; small', about: '' }, claims, questions,
  sources: ['a', 'b'].map((id) => ({ id, url: `https://${id}.example/`, title: `Page ${id}`, kind: 'site', owner: 'organiser', status: 'read' })),
});
const question = (id: string, claims: Claim[], more: Partial<Question> = {}): Question => ({ id, label: 'When do entries close?', state: claims.length > 1 ? 'disagree' : 'agree', confidence: 'unsettled', reasons: [], rows: claims.map((c) => ({ display: c.display, value: c.value, claimIds: [c.id] })), ...more });
const six = (s: string): Claim => claim(`${s}6`, s, '6 pm', '2027-03-14T12:30:00.000Z');
const nine = (s: string): Claim => claim(`${s}9`, s, '9 pm', '2027-03-14T15:30:00.000Z');

test('headlines count unclear answers separately and recognise one page contradicting itself', () => {
  const one = question('q1', [six('a')]);
  assert.equal(headline([one, { ...one, state: 'unclear' }], 2), '2 sources read. 1 answer matches, 1 answer is unclear.');
  assert.match(headline([question('q1', [six('a'), nine('a')])], 1), /conflicting answers/);
});

test('a question keeps its id, and a changed page is noted with old and new words', () => {
  const old = report([six('a'), nine('b')], [question('q4', [six('a'), nine('b')])]);
  const now = report([six('a'), { ...six('b'), id: 'new' }], [{ ...question('q1', [six('a')], { state: 'agree' }), rows: [{ display: '6 pm', value: six('a').value, claimIds: ['a6', 'new'] }] }]);
  keepIds(old, now);
  assert.equal(now.questions[0]?.id, 'q4');
  const changes = changesBetween(old, now, { a: 'closes 6 pm', b: 'closes 9 pm' });
  assert.deepEqual(changes.map((c) => [c.sourceId, c.from, c.to]), [['b', '9 pm', '6 pm']]);
});

test('a suggested edit must give the complete chosen value, including its time and zone', async () => {
  const claims = [six('a'), nine('b')];
  const r = report(claims, [question('q1', claims)]);
  const model = { ask: async () => ({ lines: [{ id: 'b9', to: 'Closes at 6 am UTC' }] }) } as unknown as Model;
  const [fix] = await fixes(r, { q1: 0 }, model);
  assert.equal(fix?.to, '14 Mar 2027, 6:00 pm IST');
  assert.equal(replacement({ kind: 'number', unit: 'GB', min: 2, max: 5, bound: 'range' }), '2 to 5 GB');
  assert.equal(replacement({ kind: 'money', min: 20, max: 20, currency: '?' }), '');
  assert.equal(replacement({ kind: 'duration', minMinutes: 0, maxMinutes: 120, bound: 'limit' }), 'Up to 2 hours');
});

test('rewrites must parse to the chosen currency, range, duration and moment', () => {
  const money = { kind: 'money', min: 19.99, max: 19.99, currency: 'USD' } as const;
  assert.ok(matchesReplacement('$19.99', money));
  assert.ok(!matchesReplacement('€19.99', money));
  assert.ok(!matchesReplacement('$19.99 instead of $10', money));
  const duration = { kind: 'duration', minMinutes: 0, maxMinutes: 120, bound: 'limit' } as const;
  assert.ok(matchesReplacement('Up to 2 hours', duration));
  assert.ok(!matchesReplacement('2 hours', duration));
  assert.ok(!matchesReplacement('Up to 2 days', duration));
  assert.ok(matchesReplacement('14 Mar 2027, 6 pm IST', six('a').value));
  assert.ok(!matchesReplacement('14 Mar 2027, 6 am IST', six('a').value));
  assert.ok(!matchesReplacement('14 Mar 2027, 6 pm UTC', six('a').value));
});

test('a sentence stays a sentence when only its value changed', () => {
  const quote = 'Entries close Sunday 14 March 2027, 9:00 pm IST';
  const truth = '14 Mar 2027, 6:00 pm IST';
  const fits = (line: string) => sameSentence(line, quote, [{ old: '14 Mar 2027, 9:00 pm IST', truth, value: six('a').value }]);
  assert.ok(fits('Entries close Sunday 14 March 2027, 6:00 pm IST'));
  assert.ok(!fits('Entries close Sunday 14 March 2027, 6:00 am IST'), 'morning');
  assert.ok(!fits('Entries close Sunday 14 March 2027, 6:00 pm UTC'), 'another zone');
  assert.ok(!fits('Entries do not close Sunday 14 March 2027, 6:00 pm IST'), 'a new word');
  assert.ok(!fits('Entries close Monday 14 March 2027, 6:00 pm IST'), 'the wrong weekday');
  assert.ok(!fits('Entries close Sunday 15 March 2027, 6:00 pm IST'), 'the wrong day');
  const size = { kind: 'number', min: 1, max: 4, unit: 'people', bound: 'range' } as const;
  const team = (line: string) => sameSentence(line, 'Bring a team of 1 to 5 people.', [{ old: '1 to 5 people', truth: '1 to 4 people', value: size }]);
  assert.ok(team('Bring a team of 1 to 4 people.'));
  assert.ok(!team('Bring a team of 1 to 5 people.'));
});

test('one line with two wrong dates is corrected once, and a day stays a day', () => {
  const day = (iso: string) => ({ kind: 'instant', iso, precision: 'minute', zone: 'UTC' }) as const;
  const both = [
    { old: '18 Mar 2027', truth: '15 Mar 2027, 6:00 pm UTC', value: day('2027-03-15T18:00:00.000Z') },
    { old: '2 Apr 2027', truth: '30 Mar 2027, 6:00 pm UTC', value: day('2027-03-30T18:00:00.000Z') },
  ];
  const quote = 'from March 18th to April 2nd';
  assert.ok(sameSentence('from March 15th to March 30th', quote, both));
  assert.ok(!sameSentence('from March 15th to April 2nd', quote, both));
  assert.ok(!sameSentence('from March 15th to April 30th', quote, both));
  assert.ok(!sameSentence('from March 18th to March 30th', quote, both));
  assert.ok(sameSentence('from March 15th to April 2nd', quote, both.slice(0, 1)));
});

test('words that were on the page before are not a change', () => {
  const old = report([six('a'), nine('b')], [question('q1', [six('a'), nine('b')])]);
  const now = report([six('a'), { ...six('b'), id: 'new' }], [question('q1', [six('a'), { ...six('b'), id: 'new' }])]);
  assert.deepEqual(changesBetween(old, now, { a: 'closes 6 pm', b: 'closes 9 pm. closes 6 pm' }), []);
});

test('when nothing can be read, the good report stays', async () => {
  const old = report([six('a'), nine('b')], [question('q1', [six('a'), nine('b')])]);
  const texts = { a: 'closes 6 pm', b: 'closes 9 pm' };
  const down: ProduckPort = { search: async () => [], call: async () => ({ status: 402, headers: {}, body: {} }), close: async () => undefined };
  const model = { usage: { modelCalls: 0, inputTokens: 0, outputTokens: 0, usd: 0 }, ask: () => assert.fail('the model is not needed') } as unknown as Model;
  const next = await recheck(old, texts, { produck: down, model });
  assert.equal(next.report.questions.length, 1);
  assert.equal(next.report.checkedAt, old.createdAt, 'a check that read nothing is no check');
  assert.equal(next.report.headline, old.headline);
  assert.deepEqual(next.texts, texts);
  assert.equal(next.report.sources[0]?.status, 'read');
});

test('a failed single-page retry removes the stale pick even if it was the only page requested', async () => {
  const claims = [six('a'), nine('b')];
  const old = report(claims, [question('q1', claims, { pick: 1, confidence: 'likely' })]);
  const down: ProduckPort = { search: async () => [], call: async () => ({ status: 402, headers: {}, body: {} }), close: async () => {} };
  const model = { usage: {}, ask: () => assert.fail() } as unknown as Model;
  const next = await recheck(old, { a: 'closes 6 pm', b: 'closes 9 pm' }, { sourceId: 'b', produck: down, model });
  assert.equal(next.report.questions[0]?.state, 'unclear');
  assert.equal(next.report.questions[0]?.pick, undefined);
  assert.equal(next.report.sources[1]?.liveAt, old.createdAt);
});

test('the calendar shows the earliest date while the pages disagree, and is valid', () => {
  const ics = calendar(report([nine('a'), six('b')], [question('q1', [nine('a'), six('b')])]), 'https://ducks.example');
  assert.match(ics, /DTSTART:20270314T123000Z/);
  assert.match(ics, /SUMMARY:Check: Boats\\, big\\; small/);
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.ok(!/[^\r]\n/.test(ics));
});

test('the feed is escaped', () => {
  const r = report([], []);
  r.changes = [{ at: '2027-01-01T00:00:00.000Z', questionId: 'q1', label: 'Fee <now>?', sourceId: 'a', from: '₹1 & more', to: 'Free' }];
  assert.match(atom(r, 'https://ducks.example'), /Fee &lt;now&gt;\? ₹1 &amp; more is now Free/);
});

test('a page that cannot be read again is marked as older, and no change is claimed for it', async () => {
  const old = report([six('a'), nine('b')], [question('q1', [six('a'), nine('b')])]);
  const up: ProduckPort = {
    search: async () => [],
    call: async (spec) => (String((spec.body as { url?: string }).url).includes('a.example') ? { status: 200, headers: {}, body: { data: { markdown: 'closes 6 pm. '.repeat(12), metadata: { title: 'A', statusCode: 200 } } } } : { status: 503, headers: {}, body: {} }),
    close: async () => undefined,
  };
  const model = { usage: { modelCalls: 0, inputTokens: 0, outputTokens: 0, usd: 0 }, ask: () => assert.fail('the model is not needed') } as unknown as Model;
  const said: string[] = [];
  const text = 'closes 6 pm. '.repeat(12).trim();
  const next = await recheck(old, { a: text, b: 'closes 9 pm' }, { produck: up, model, emit: (e) => e.type === 'say' && said.push(e.text) });
  assert.deepEqual(next.report.sources.map((s) => s.status), ['read', 'cached']);
  assert.equal(next.report.questions[0]?.state, 'unclear');
  assert.equal(next.report.questions[0]?.pick, undefined);
  assert.equal(next.report.sources[1]?.liveAt, old.createdAt);
  const older: ProduckPort = { ...up, call: async (spec, ms) => {
    if (JSON.stringify(spec).includes('a.example')) return up.call(spec, ms);
    return { status: 200, headers: {}, body: { data: { markdown: 'Old answer '.repeat(12), metadata: { cacheState: 'hit' } } } };
  } };
  const again = await recheck(next.report, next.texts, { produck: older, model });
  assert.equal(again.texts.b, 'closes 9 pm');
  assert.equal(again.report.sources[1]?.liveAt, old.createdAt);
  assert.match(again.report.sources[1]?.reason ?? '', /last live version/);
  assert.match(next.report.notes?.[0] ?? '', /1 of 2 pages could not be read/);
  assert.match(said.at(-1)!, /the 1 page we could read/);
});

test('a correction counts even when the old words stay on the page', () => {
  const old = report([six('a')], [question('q1', [six('a')])]);
  const now = report([{ ...nine('a'), quote: 'closes 9 pm, previously closes 6 pm' }], [question('q1', [nine('a')])]);
  assert.equal(changesBetween(old, now, { a: 'closes 6 pm' })[0]?.to, '9 pm');
});

test('opening and closing in one sentence stay two questions', () => {
  const both = { ...six('a'), quote: 'opens 1 Jan and closes 5 Jan' };
  const old = report([both], [question('q1', [both], { label: 'When does registration open?', kind: 'register' })]);
  const now = report([both], [question('q9', [both], { label: 'When does registration close?', kind: 'register' })]);
  keepIds(old, now);
  assert.equal(now.questions[0]?.label, 'When does registration close?');
  assert.notEqual(now.questions[0]?.id, 'q1');
});

test('an answer without a date is no calendar entry, even if a date stands beside it', () => {
  const q = question('q1', [six('a')], { state: 'agree', pick: 0 });
  q.rows.unshift({ display: 'Within 7 days', value: { kind: 'duration', minMinutes: 0, maxMinutes: 10_080 }, claimIds: [] });
  const ics = calendar(report([six('a')], [q]), 'https://ducks.example');
  assert.doesNotMatch(ics, /BEGIN:VEVENT/);
  assert.doesNotMatch(calendar(report([six('a')], [question('q1', [six('a')], { pick: 0 })]), 'https://ducks.example'), /DTEND/);
});

test('a closing time read once as registering and once as finishing is one question', () => {
  const old = report([six('a')], [question('q4', [six('a')], { kind: 'register' })]);
  const now = report([six('a')], [question('q1', [six('a')], { kind: 'finish' })]);
  keepIds(old, now);
  assert.equal(now.questions[0]?.id, 'q4');
});

test('one unreadable page does not take away an answer that rests on a page we can still read', async () => {
  const claims = [six('a'), nine('b'), nine('c')];
  const old = report(claims, [question('q1', claims.slice(0, 2), { pick: 0, confidence: 'likely' })]);
  old.questions[0]!.rows[1]!.claimIds.push('c9');
  old.sources.push({ ...old.sources[1]!, id: 'c', url: 'https://c.example/', title: 'Page c' });
  old.sources[0]!.afterChange = 'We moved the start by a day';
  const down: ProduckPort = { search: async () => [], call: async () => ({ status: 402, headers: {}, body: {} }), close: async () => {} };
  const model = { usage: {}, ask: () => assert.fail() } as unknown as Model;
  const next = await recheck(old, { a: 'closes 6 pm', b: 'closes 9 pm', c: 'closes 9 pm' }, { sourceId: 'c', produck: down, model });
  assert.equal(next.report.sources[2]?.status, 'cached');
  assert.equal(next.report.questions[0]?.confidence, 'likely');
  assert.equal(next.report.questions[0]?.rows[next.report.questions[0]!.pick!]?.display, '6 pm');
});
