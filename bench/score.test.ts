import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import type { Claim, Question, Report, Value } from '../src/shared/types.js';
import { type CaseJson, scoreCase, summarise } from './score.js';

function fixture(id = '01-reedrelay') {
  const dir = new URL('./cases-dev/' + id + '/', import.meta.url);
  const c: CaseJson = JSON.parse(readFileSync(new URL('case.json', dir), 'utf8'));
  const value: Value = { kind: 'text', text: 'arbitrary formatting' };
  const report: Report = {
    id: 'r', version: 1, input: {}, subject: { title: c.subject, about: '' },
    createdAt: '2027-01-01', status: 'done', headline: '', claims: [], questions: [],
    sources: c.sources.map((s,i) => ({id:'source-' + i, title:s.label, url:s.url,
      owner:s.owner, kind:s.kind, status:'read'})),
    calls: [], changes: [], stats: { ms:0, modelCalls:0, inputTokens:0, outputTokens:0, usd:0 },
  };
  function claim(file: string, quote: string, before = '', after = '') {
    const index = c.sources.findIndex(s => s.file === file);
    assert.ok(index >= 0);
    const row: Claim = {
      id: 'claim-' + report.claims.length, sourceId: report.sources[index].id,
      quote, before, after, display:'irrelevant', scope:[], value,
    };
    report.claims.push(row);
    return row;
  }
  function answer(index: number, source = 0, question = 0) {
    const a = c.expect.disagree[question].answers[index];
    return claim(a.sources[source], a.anchor);
  }
  function question(...rows: Claim[][]) {
    const q: Question = {
      id: 'q-' + report.questions.length, label: 'An unrelated label', state: 'disagree',
      rows: rows.map(items => ({claimIds:items.map(a => a.id), display:'same display', value})),
      confidence:'unsettled', reasons:['Review this evidence'],
    };
    report.questions.push(q);
    return q;
  }
  return {c, report, claim, answer, question, score: () => scoreCase(c,report)};
}

test('row order, label, display, opaque ids and source order are immaterial', () => {
  const f = fixture();
  f.question([f.answer(1)], [f.answer(0)]);
  f.report.sources.reverse();
  const result = f.score();
  assert.equal(result.found,1);
  assert.equal(result.planted,2);
  assert.deepEqual(result.missed,[f.c.expect.disagree[1].question]);
  assert.equal(result.expectedPicks,0);
  assert.deepEqual(result.badQuotes,[]);
  assert.equal(result.falseAlarmCount,0);
});

test('a single evidence window can match before, after or across a quote boundary', () => {
  const f = fixture();
  const a = f.claim('enter.md','5 people','up to ',' per team');
  const b = f.claim('handbook.md',' including the captain','maximum of four people per team');
  f.question([a],[b]);
  assert.equal(f.score().found,1);
  a.quote = 'enter with ';
  a.before = '';
  a.after = 'up to 5 people per team';
  assert.equal(f.score().found,1);
  assert.deepEqual(f.score().badQuotes,[]);
});

test('do not splice together partial anchors from separate claims', () => {
  const f = fixture();
  f.question([f.claim('enter.md','up to 5'),f.claim('enter.md',' people per team')],[f.answer(1)]);
  assert.equal(f.score().found,0);
  assert.equal(f.score().falseAlarmCount,1);
});

test('one row containing both answers cannot prove a disagreement', () => {
  const f = fixture();
  f.question([f.answer(0),f.answer(1)],[f.claim('enter.md','Loom Yard')]);
  assert.equal(f.score().found,0);
});

test('different sources for the same answer are still one answer', () => {
  const f = fixture('25-honeywheel');
  f.question([f.answer(0)],[f.answer(0,1)]);
  assert.equal(f.score().found,0);
  assert.equal(f.score().falseAlarmCount,1);
});

test('non-disagree states do not count and repeat detections do not inflate recall', () => {
  const f = fixture();
  const a = f.answer(0), b = f.answer(1);
  for (const state of ['single','unclear','agree'] as const) f.question([a],[b]).state = state;
  assert.equal(f.score().found,0);
  assert.equal(f.score().falseAlarmCount,0);
  f.question([a],[b]);
  f.question([b],[a]);
  assert.equal(f.score().found,1);
  assert.equal(f.score().falseAlarmCount,0);
});

test('source mismatch cannot be rescued by an exact quote elsewhere or by a title', () => {
  const f = fixture();
  const wrong = f.answer(0);
  f.question([wrong],[f.answer(1)]);
  f.report.sources[0].url = 'https://unrelated.example/path';
  assert.equal(f.score().found,0);
  assert.deepEqual(f.score().badQuotes,[wrong]);
});

test('pasted labels and filename ids resolve without consulting report input text', () => {
  const f = fixture('07-vellumloop');
  const pasted = f.answer(0,1), deck = f.answer(1);
  f.report.sources[2].url = '';
  deck.sourceId = 'orientation.md';
  f.question([pasted],[deck]);
  assert.equal(f.score().found,1);
  assert.deepEqual(f.score().badQuotes,[]);
});

test('pick follows the evidence row, including row zero, and excludes missing or wrong picks', () => {
  const f = fixture('25-honeywheel');
  const q = f.question([f.answer(1)],[f.answer(0),f.answer(0,1)]);
  assert.equal(f.score().expectedPicks,1);
  assert.equal(f.score().correctPicks,0);
  q.pick = 1;
  assert.equal(f.score().correctPicks,0);
  q.pick = 0;
  assert.equal(f.score().correctPicks,1);
  q.pick = 9;
  assert.equal(f.score().correctPicks,0);
});

test('unmatched disagreements retain full question, evidence and source details', () => {
  const f = fixture('13-opalcast');
  const guard = f.c.expect.mustNotDisagree[0];
  const [a,b] = guard.anchors.map(x => f.claim(x.source,x.text));
  const q = f.question([a],[b]);
  const result = f.score();
  assert.deepEqual(result.falseAlarms,[{question:q,claims:[a,b],sources:f.report.sources}]);
  assert.deepEqual(result.mustNotDisagreeViolations,[{question:q,guard}]);
  q.rows[0].claimIds.push(b.id);
  q.rows[1].claimIds = ['missing'];
  assert.equal(f.score().mustNotDisagreeViolations.length,0);
  assert.equal(f.score().falseAlarmCount,1);
});

test('a merged question can expose a guard violation even when it finds a plant', () => {
  const f = fixture();
  const [a,b] = f.c.expect.mustNotDisagree[0].anchors.map(x => f.claim(x.source,x.text));
  f.question([f.answer(0),a],[f.answer(1),b]);
  const result = f.score();
  assert.equal(result.found,1);
  assert.equal(result.falseAlarmCount,0);
  assert.equal(result.mustNotDisagreeViolations.length,1);
});

test('check every quote exactly including unreferenced claims, case, spaces and unknown ids', () => {
  const f = fixture();
  f.claim('enter.md','Loom Yard');
  const wrong = ['loom yard','Loom  Yard','','   '].map(text => f.claim('enter.md',text));
  const unknown = f.claim('enter.md','Loom Yard');
  unknown.sourceId = 'missing';
  assert.deepEqual(f.score().badQuotes,[...wrong,unknown]);
});

test('summary keeps each false alarm and separates counts, picks, guards and quote failures', () => {
  const f = fixture('28-silkspan');
  f.question([f.answer(0)],[f.answer(1)]).pick = 1;
  const g = fixture('16-russetdesk');
  const [a,b] = g.c.expect.mustNotDisagree[0].anchors.map(x => g.claim(x.source,x.text));
  g.question([a],[b]);
  g.question([g.claim('annual.md','fabricated')],[a]);
  const result = summarise([f.score(),g.score()]);
  assert.equal(result.cases,2);
  assert.deepEqual([result.found,result.planted,result.correctPicks,result.expectedPicks],[1,1,1,1]);
  assert.equal(result.falseAlarmCount,2);
  assert.deepEqual(result.falseAlarmsPerCase,[{id:f.c.id,count:0},{id:g.c.id,count:2}]);
  assert.deepEqual(result.falseAlarms.map(a => a.question),g.report.questions);
  assert.equal(result.mustNotDisagreeViolations.length,1);
  assert.equal(result.badQuotes.length,1);
  assert.equal(result.badQuoteCount,1);
  assert.equal(result.violationCount,1);
  assert.equal(summarise([]).found,0);
});

test('all development answers score against the original files and each guard catches a split', () => {
  const ids = readdirSync(new URL('./cases-dev/', import.meta.url));
  const results = ids.map(id => {
    const f = fixture(id);
    f.c.expect.disagree.forEach((plant,i) => {
      const rows = plant.answers.map((a,j) => a.sources.map((_,k) => f.answer(j,k,i)));
      const q = f.question(...rows);
      if (plant.pick !== null) q.pick = plant.answers.findIndex(a => a.value === plant.pick);
    });
    const good = f.score();
    assert.equal(good.found,good.planted,id);
    assert.equal(good.correctPicks,good.expectedPicks,id);
    assert.equal(good.falseAlarmCount,0,id);
    assert.equal(good.violationCount,0,id);
    for (const guard of f.c.expect.mustNotDisagree) {
      const rows = guard.anchors.map(a => [f.claim(a.source,a.text)]);
      f.question(...rows);
    }
    const bad = f.score();
    assert.equal(bad.violationCount,f.c.expect.mustNotDisagree.length,id);
    assert.equal(bad.falseAlarmCount,bad.violationCount,id);
    assert.equal(bad.badQuoteCount,0,id);
    return good;
  });
  const total = summarise(results);
  assert.equal(total.cases,10);
  assert.equal(total.planted,10);
  assert.equal(total.expectedPicks,2);
  assert.equal(total.badQuoteCount,0);
});
