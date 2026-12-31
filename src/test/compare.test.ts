import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Claim, Source, Value } from '../shared/types.js';
import { withoutEchoes } from '../engine/check.js';
import { oneOfEach, settleAll, type Draft } from '../engine/compare.js';
import type { Clash, Fact, Kind } from '../engine/extract.js';
import type { Model } from '../engine/model.js';
import { decide } from '../engine/verdict.js';

const source = (id: string, more: Partial<Source> = {}): Source => ({ id, url: `https://${id}.example/`, title: id, kind: 'site', owner: 'organiser', status: 'read', ...more });
const hours = (h: number): Value => ({ kind: 'duration', minMinutes: h * 60, maxMinutes: h * 60 });
let n = 0;
const fact = (sourceId: string, value: Value, display: string, more: Partial<Claim> = {}, kind: Kind = 'length', question = 'How long is the build?'): Fact => ({
  kind,
  question,
  claim: { id: `t${++n}`, sourceId, quote: `${display} build`, before: '', after: '', value, display, scope: [], ...more },
});

/** A model that gives prepared answers, in order. */
function scripted(...answers: unknown[]): Model & { asked: string[] } {
  const asked: string[] = [];
  return { asked, ask: async (_s: unknown, _y: string, prompt: string) => (asked.push(prompt), answers.shift() ?? assert.fail('asked too often')) } as unknown as Model & { asked: string[] };
}
const run = (model: Model, facts: Fact[], sources: Source[], clashes: Clash[] = []): Promise<Draft[]> => settleAll(model, 'Test', facts, sources, Promise.resolve(clashes));
const first = (answers: { says: string; statements: number[] }[], verdict: string) => ({ questions: [{ question: 'How long is the build?', answers, verdict, reason: 'They differ.' }] });

test('a clash needs two opinions', async () => {
  const facts = [fact('a', hours(24), '24 hours'), fact('b', hours(48), '48 hours')];
  const answers = first([{ says: '24 hours', statements: [1] }, { says: '48 hours', statements: [2] }], 'contradiction');
  const [yes] = await run(scripted(answers, { outsiders: [], verdict: 'contradiction', reason: 'Two lengths.' }), facts, [source('a'), source('b')]);
  assert.equal(yes?.state, 'disagree');
  const [no] = await run(scripted(answers, { outsiders: [], verdict: 'no-contradiction', reason: 'Two stages.' }), facts, [source('a'), source('b')]);
  assert.equal(no?.state, 'agree');
});

test('code has the last word on equal values', async () => {
  const facts = [fact('a', hours(24), '24 hours'), fact('b', hours(24), '1 day')];
  const [draft] = await run(scripted(first([{ says: '24 hours', statements: [1] }, { says: '1 day', statements: [2] }], 'contradiction')), facts, [source('a'), source('b')]);
  assert.equal(draft?.state, 'agree');
  assert.equal(draft?.rows.length, 1);
});

test('a statement the model forgot is put back and judged', async () => {
  const facts = [fact('a', hours(24), '24 hours'), fact('b', hours(24), '24 hours'), fact('c', hours(48), '48 hours')];
  const model = scripted(first([{ says: '24 hours', statements: [1, 2] }], 'one-answer'), { outsiders: [], verdict: 'contradiction', reason: 'Two lengths.' });
  const [draft] = await run(model, facts, [source('a'), source('b'), source('c')]);
  assert.equal(draft?.state, 'disagree');
  assert.match(model.asked[1]!, /48 hours/);
});

test('a wrong statement number is noticed', async () => {
  const place = fact('a', { kind: 'text', text: 'Leeds bakery' }, 'Leeds bakery', { quote: 'our Leeds bakery' }, 'length', 'Where is it?');
  const facts = [place, fact('b', hours(48), '48 hours')];
  const drafts = await run(scripted(first([{ says: '24 hours', statements: [1] }, { says: '48 hours', statements: [2] }], 'contradiction')), facts, [source('a'), source('b')]);
  assert.ok(drafts.every((d) => d.state === 'single'));
});

test('an old stored copy cannot start a disagreement', async () => {
  const facts = [fact('a', hours(24), '24 hours'), fact('b', hours(48), '48 hours')];
  const model = scripted(first([{ says: '24 hours', statements: [1] }, { says: '48 hours', statements: [2] }], 'contradiction'));
  const [draft] = await run(model, facts, [source('a'), source('b', { status: 'cached' })]);
  assert.equal(draft?.state, 'unclear');
});

test('the second look cannot drop a direct answer', async () => {
  const facts = [fact('a', hours(24), '24 hours'), fact('b', hours(48), '48 hours')];
  const model = scripted(first([{ says: '24 hours', statements: [1] }, { says: '48 hours', statements: [2] }], 'contradiction'), { outsiders: [2], verdict: 'contradiction', reason: 'Two lengths.' });
  const [draft] = await run(model, facts, [source('a'), source('b')]);
  assert.equal(draft?.rows.length, 2);
});

test('what both readers find is one question, not two', async () => {
  const facts = [fact('a', hours(24), '24 hours'), fact('b', hours(48), '48 hours')];
  const clash: Clash = { question: 'What is the length?', sets: [[fact('a', hours(24), '24 hours', { quote: 'in 24 hours' })], [fact('b', hours(48), '48 hours', { quote: '48 HOURS' })]] };
  const model = scripted(first([{ says: '24 hours', statements: [1] }, { says: '48 hours', statements: [2] }], 'contradiction'), { outsiders: [], verdict: 'contradiction', reason: 'Two lengths.' });
  const drafts = await run(model, facts, [source('a'), source('b')], [clash]);
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0]?.rows.length, 2);
});

const evidence = (facts: Fact[], sources: Source[], newer: [string, string][] = []) => ({ sources: new Map(sources.map((s) => [s.id, s])), claims: new Map(facts.map((f) => [f.claim.id, f.claim])), newer: new Map(newer) });
const draftOf = (facts: Fact[], kind: Kind = 'length'): Draft => ({ label: 'Q?', kind, state: 'disagree', rows: facts.map((f) => ({ display: f.claim.display, value: f.claim.value, claimIds: [f.claim.id] })) });

test('size advice only offers the common range in matching units', () => {
  const size = (min: number, max: number, unit: string): Value => ({ kind: 'number', min, max, unit, bound: 'limit' });
  const advice = (a: Value, b: Value) => {
    const facts = [fact('a', a, 'first'), fact('b', b, 'second')];
    return decide(draftOf(facts, 'size'), 'q1', evidence(facts, [source('a'), source('b')])).safe;
  };
  assert.match(advice(size(0, 1, 'GB'), size(500, 2000, 'MB'))!, /500 to 1000 MB/);
  assert.match(advice(size(1, 4, 'people'), size(3, 5, 'members'))!, /3 to 4 people/);
  assert.equal(advice(size(1, 2, 'GB'), size(3, 5, 'MB')), undefined);
  assert.equal(advice(size(1, 2, 'GB'), size(1, 5, 'pages')), undefined);
  assert.equal(advice(size(1, 2, 'entries'), size(1, 5, 'members')), undefined);
});

test('an announced change settles it, whoever says otherwise', () => {
  const facts = [fact('a', hours(24), '24 hours'), fact('b', hours(48), '48 hours', { supersedes: true, quote: 'extended to 48 hours' })];
  const q = decide(draftOf(facts), 'q1', evidence(facts, [source('a'), source('b')]));
  assert.equal(q.confidence, 'settled');
  assert.equal(q.rows[q.pick!]?.display, '48 hours');
  assert.match(q.ask!, /extended to 48 hours/);
});

test('the organiser outweighs any number of outside pages', () => {
  const facts = [fact('x', hours(24), '24 hours'), fact('o', hours(48), '48 hours')];
  const q = decide(draftOf(facts), 'q1', evidence(facts, [source('x', { owner: 'third-party' }), source('o')]));
  assert.equal(q.confidence, 'likely');
  assert.equal(q.rows[0]?.display, '48 hours');
});

test('when nothing settles it, nothing is picked and the careful plan is given', () => {
  const facts = [fact('a', hours(48), '48 hours'), fact('b', hours(24), '24 hours')];
  const q = decide(draftOf(facts), 'q1', evidence(facts, [source('a'), source('b')]));
  assert.equal(q.confidence, 'unsettled');
  assert.equal(q.pick, undefined);
  assert.match(q.safe!, /24 hours/);
});

test('a page that contradicts itself loses to the pages that do not', () => {
  const facts = [fact('a', hours(24), '24 hours'), fact('a', hours(48), '48 hours'), fact('b', hours(48), '48 hours')];
  const draft = draftOf([facts[0]!, facts[1]!]);
  draft.rows[1]!.claimIds.push(facts[2]!.claim.id);
  const q = decide(draft, 'q1', evidence(facts, [source('a'), source('b')]));
  assert.equal(q.rows[q.pick!]?.display, '48 hours');
  assert.match(q.reasons[0]!, /a gives both answers\. b gives only this one/);
});

const euros = (n: number): Value => ({ kind: 'money', currency: 'EUR', min: n, max: n });

test('one price, with tax on one page and without it on the other, is a question of its own', async () => {
  const [a, b] = [fact('a', euros(84), '€84', { quote: '€84 including VAT' }, 'cost', 'What does it cost?'), fact('b', euros(84), '€84', { quote: 'The €84 price excludes VAT' }, 'cost', 'What does it cost?')];
  const model = scripted(
    { questions: [{ question: 'What does it cost?', answers: [{ says: '€84', statements: [1, 2] }], verdict: 'one-answer', reason: null }] },
    { outsiders: [], verdict: 'contradiction', because: 'they-contradict', reason: 'One includes VAT.' },
  );
  const drafts = await run(model, [a, b], [source('a'), source('b')], oneOfEach(['x', 'w'].map((mark) => ({ question: 'Is VAT included?', sets: [a, b].map((f) => [{ ...f, claim: { ...f.claim, id: `${mark}${f.claim.id}` } }]) }))));
  assert.deepEqual(drafts.map((d) => [d.label, d.state]).sort(), [['Is VAT included?', 'disagree'], ['What does it cost?', 'agree']]);
});

test('one date with two weekdays is kept, one date in other words is not', () => {
  const day = (id: string, quote: string): Fact => fact(id, { kind: 'instant', iso: '2027-10-16', precision: 'day' }, '16 Oct 2027', { quote }, 'start');
  const words = (x: string, y: string) => oneOfEach([{ question: 'Which day?', sets: [[day('a', x)], [day('b', y)]] }])[0]!.alone;
  assert.equal(words('Saturday 16 October', 'Sunday 16 October'), true);
  assert.equal(words('Saturday 16 October', 'Oct 16'), undefined);
});

test('a clash about one item is not lost in the question about the whole box', async () => {
  const text = (s: string): Value => ({ kind: 'text', text: s });
  const box = fact('a', text('Logger, cable, stand'), 'Logger, cable, stand', { quote: 'a logger, a 2 metre charging cable and a stand' }, 'other', 'What is in the box?');
  const other = fact('b', text('Blue case'), 'Blue case', { quote: 'a blue case' }, 'other', 'What colour is the case?');
  const clash: Clash = { question: 'How long is the charging cable?', sets: [[fact('a', text('2 metres'), '2 metres', { quote: '2 metre charging cable' }, 'other')], [fact('b', text('1 metre'), '1 metre', { quote: 'one metre charging cable' }, 'other')]] };
  const model = scripted(
    { questions: [{ question: 'What is in the box?', answers: [{ says: 'Logger, cable, stand', statements: [1] }], verdict: 'one-answer', reason: null }, { question: 'What colour is the case?', answers: [{ says: 'Blue case', statements: [2] }], verdict: 'one-answer', reason: null }] },
    { outsiders: [], verdict: 'contradiction', because: 'they-contradict', reason: 'Two lengths.' },
  );
  const drafts = await run(model, [box, other], [source('a'), source('b')], [clash]);
  assert.equal(drafts.find((d) => d.state === 'disagree')?.label, 'How long is the charging cable?');
});

test('two full readings are not outvoted by a look that cannot tell', async () => {
  const pair = (mark: string): Clash => ({ question: 'How long is the build?', sets: [[fact('a', hours(24), '24 hours', { id: `${mark}a` })], [fact('b', hours(48), '48 hours', { id: `${mark}b` })]] });
  const look = { outsiders: [], verdict: 'cannot-tell', because: 'other', reason: 'Unsure.' };
  const [once] = await run(scripted(look), [], [source('a'), source('b')], oneOfEach([pair('x')]));
  assert.equal(once?.state, 'unclear');
  const [both] = await run(scripted(look), [], [source('a'), source('b')], oneOfEach([pair('x'), pair('w')]));
  assert.equal(both?.state, 'disagree');
  const [cut] = await run(scripted({ ...look, verdict: 'no-contradiction', outsiders: [2] }), [], [source('a'), source('b')], oneOfEach([pair('x'), pair('w')]));
  assert.equal(cut?.state, 'disagree');
  const [no] = await run(scripted({ ...look, verdict: 'no-contradiction', because: 'different-things' }), [], [source('a'), source('b')], oneOfEach([pair('x'), pair('w')]));
  assert.equal(no?.state, 'agree');
});

test('opening and closing stay two questions, even when one sentence gives both', () => {
  const window = (id: string, sourceId: string, quote: string): Fact => fact(sourceId, { kind: 'text', text: quote }, quote, { id, quote }, 'register');
  const clash = (mark: string, question: string): Clash => ({ question, sets: [[window(`${mark}1`, 'a', '15 to 30 March')], [window(`${mark}2`, 'b', '18 March to 2 April')]] });
  assert.equal(oneOfEach([clash('x', 'When do applications open?'), clash('w', 'When do applications close?')]).length, 2);
  assert.equal(oneOfEach([clash('x', 'When do applications open?'), clash('w', 'When can people apply?')]).length, 1);
});

test('an agreement that is one side of a mismatch is not shown again', () => {
  const jan = (id: string, day: string, sourceId = 'a'): Claim => fact(sourceId, { kind: 'instant', iso: `2027-01-${day}`, precision: 'day' }, `${day} Jan`, { id, quote: `open January ${day}` }).claim;
  const all = [jan('1', '18'), jan('2', '22', 'b'), jan('3', '18'), jan('4', '18', 'c')];
  const q = (label: string, state: 'agree' | 'disagree', rows: string[][]) => ({ id: label, label, kind: 'register', state, confidence: 'settled', reasons: [], rows: rows.map((claimIds) => ({ display: '', value: { kind: 'text', text: '' }, claimIds })) }) as never;
  const claims = new Map(all.map((c) => [c.id, c]));
  const left = (more: string[]) => withoutEchoes([q('mismatch', 'disagree', [['1'], ['2']]), q('echo', 'agree', [more])], claims).length;
  assert.equal(left(['3']), 1);
  assert.equal(left(['4']), 2);
});

test('a start and a deadline in one group are taken apart', async () => {
  const at = (id: string, day: string, question: string): Fact => fact(id, { kind: 'instant', iso: `2027-03-${day}`, precision: 'day' }, `${day} Mar`, {}, 'register', question);
  const facts = [at('a', '14', 'When do entries close?'), at('b', '14', 'When do entries close?'), at('c', '13', 'When does it start?')];
  const model = scripted({ questions: [{ question: 'When do entries close?', answers: [{ says: '14 Mar', statements: [1, 2] }, { says: '13 Mar', statements: [3] }], verdict: 'cannot-tell', reason: 'Unsure.' }] });
  const drafts = await run(model, facts, ['a', 'b', 'c'].map((id) => source(id)));
  assert.deepEqual(drafts.map((d) => [d.label, d.state]), [['When do entries close?', 'agree'], ['When does it start?', 'single']]);
});

test('first and second prize are two mismatches, although the questions sound alike', async () => {
  const cash = (n: number): Value => ({ kind: 'money', currency: 'INR', min: n, max: n });
  const prize = (id: string, n: number, place: string): Fact => fact(id, cash(n), `₹${n}`, { id: `${id}-${n}`, quote: `₹${n} for ${place} place` }, 'prize', `What does the ${place} place win in the Quackathon hackathon?`);
  const facts = [prize('a', 20000, 'first'), prize('b', 25000, 'first'), prize('a', 10000, 'second'), prize('b', 15000, 'second')];
  const question = (place: string, one: [string, number], two: [string, number]) => ({ question: `What does the ${place} place win in the Quackathon hackathon?`, answers: [one, two].map(([says, s]) => ({ says, statements: [s] })), verdict: 'contradiction', reason: 'They differ.' });
  const look = { outsiders: [], verdict: 'contradiction', because: 'they-contradict', reason: 'Two amounts.' };
  const drafts = await run(scripted({ questions: [question('first', ['₹20000', 1], ['₹25000', 2]), question('second', ['₹10000', 3], ['₹15000', 4])] }, look, look), facts, [source('a'), source('b')]);
  assert.equal(drafts.filter((d) => d.state === 'disagree').length, 2);
});

test('the second look cannot drop an answer that a reader of all pages also gave', async () => {
  const facts = [fact('a', hours(24), '24 hours', {}, 'length', 'What does the day look like?'), fact('b', hours(48), '48 hours', {}, 'length', 'What is on the slide?')];
  const clash: Clash = { question: 'How long is the build?', sets: [[fact('a', hours(24), '24 hours')], [fact('b', hours(48), '48 hours')]] };
  const model = scripted(first([{ says: '24 hours', statements: [1] }, { says: '48 hours', statements: [2] }], 'contradiction'), { outsiders: [2], verdict: 'contradiction', because: 'they-contradict', reason: 'Two lengths.' });
  const [draft] = await run(model, facts, [source('a'), source('b')], [clash]);
  assert.equal(draft?.rows.length, 2);
});
