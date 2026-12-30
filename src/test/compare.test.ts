import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Claim, Source, Value } from '../shared/types.js';
import { settleAll, type Draft } from '../engine/compare.js';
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
