import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import type { Claim, Owner, Question, Report, SourceKind } from '../src/shared/types.js';

type Anchor = { source: string; text: string };
type Answer = { value: string; sources: string[]; anchor: string };
export interface CaseJson {
  id: string;
  group: 'contradiction' | 'trap' | 'correction';
  subject: string;
  sources: { file: string; label: string; url: string; kind: SourceKind; owner: Owner }[];
  expect: {
    disagree: { question: string; answers: Answer[]; pick: string | null }[];
    mustNotDisagree: { question: string; why: string; anchors: Anchor[] }[];
  };
}

const root = fileURLToPath(new URL('.', import.meta.url));
function originals(c: CaseJson) {
  if (!/^\d\d-[a-z0-9-]+$/.test(c.id)) throw new Error('Invalid case id');
  const dir = ['cases-dev','cases-test','cases-round2','cases-round3','cases-round4'].map(split => join(root, split, c.id)).find(existsSync);
  if (!dir) throw new Error('Missing benchmark case ' + c.id);
  return new Map(c.sources.map(({file}) => {
    if (!/^[\w.-]+\.md$/.test(file)) throw new Error('Invalid source filename');
    return [file, readFileSync(join(dir, file), 'utf8')] as const;
  }));
}

// Rows hold the indices of all expected answers (or guard anchors) they support.
// Two claims in one row and two rows citing the same answer both fail this test.
function separated(rows: number[][]) {
  return rows.some((left,i) => rows.slice(i+1).some(right =>
    left.some(a => right.some(b => a !== b))));
}

export function scoreCase(caseJson: CaseJson, report: Report) {
  const {id, sources, expect} = caseJson;
  const bodies = originals(caseJson);
  // Report ids can be opaque. Bind web sources by URL and pasted text by label.
  // Unknown sources are never attributed by position or by searching other files.
  const fileById = new Map(report.sources.map(s => {
    const match = s.url
      ? sources.find(f => f.url === s.url)
      : sources.find(f => f.label === s.title || f.file === s.title) ?? sources.find(f => f.file === s.id);
    return [s.id, match?.file] as const;
  }));
  function fileOf(claim: Claim) {
    return fileById.has(claim.sourceId) ? fileById.get(claim.sourceId)
      : bodies.has(claim.sourceId) ? claim.sourceId : undefined;
  }
  const claims = new Map(report.claims.map(c => [c.id,c]));
  const badQuotes = report.claims.filter(c => !c.quote.trim() ||
    !bodies.get(fileOf(c) ?? '')?.includes(c.quote));
  const found = new Set<number>();
  const correct = new Set<number>();
  const falseAlarms: {question: Question; claims: Claim[]; sources: Report['sources']}[] = [];
  const violations: {question: Question; guard: CaseJson['expect']['mustNotDisagree'][number]}[] = [];

  for (const question of report.questions) {
    if (question.state !== 'disagree') continue;
    const rows = question.rows.map(row => row.claimIds.flatMap(key => claims.get(key) ?? []));
    function evidence(groups: Anchor[][], quoteOnly = false) {
      return rows.map(row => groups.flatMap((anchors,i) => row.some(c => {
        const text = quoteOnly ? c.quote : c.before + c.quote + c.after;
        return anchors.some(a => fileOf(c) === a.source && text.includes(a.text));
      }) ? [i] : []));
    }
    let matched = false;
    expect.disagree.forEach((q,i) => {
      const groups = q.answers.map(a => a.sources.map(source => ({source, text:a.anchor})));
      const hits = evidence(groups);
      if (!separated(hits)) return;
      matched = true;
      found.add(i);
      if (q.pick === null || question.pick === undefined) return;
      const direct = evidence(groups,true)[question.pick];
      const picked = direct?.length ? direct : hits[question.pick];
      if (picked?.length === 1 && q.answers[picked[0]!]!.value === q.pick) correct.add(i);
    });
    for (const guard of expect.mustNotDisagree) {
      if (separated(evidence(guard.anchors.map(a => [a])))) violations.push({question, guard});
    }
    if (!matched) {
      const quoted = [...new Set(rows.flat())];
      falseAlarms.push({question, claims: quoted,
        sources: report.sources.filter(s => quoted.some(c => c.sourceId === s.id))});
    }
  }
  return {
    id, planted: expect.disagree.length, found: found.size,
    missed: expect.disagree.filter((_,i) => !found.has(i)).map(q => q.question),
    expectedPicks: expect.disagree.filter(q => q.pick !== null).length,
    correctPicks: correct.size, falseAlarmCount: falseAlarms.length,
    falseAlarms, mustNotDisagreeViolations: violations, violationCount: violations.length,
    badQuotes, badQuoteCount: badQuotes.length,
  };
}

export type CaseResult = ReturnType<typeof scoreCase>;

export function summarise(results: CaseResult[]) {
  const sum = (get: (r: CaseResult) => number) => results.reduce((n,r) => n + get(r), 0);
  return {
    cases: results.length, found: sum(r => r.found), planted: sum(r => r.planted),
    falseAlarmCount: sum(r => r.falseAlarmCount),
    falseAlarmsPerCase: results.map(r => ({id: r.id, count: r.falseAlarmCount})),
    falseAlarms: results.flatMap(r => r.falseAlarms.map(a => ({caseId:r.id, ...a}))),
    violationCount: sum(r => r.violationCount),
    mustNotDisagreeViolations: results.flatMap(r =>
      r.mustNotDisagreeViolations.map(v => ({caseId:r.id, ...v}))),
    correctPicks: sum(r => r.correctPicks), expectedPicks: sum(r => r.expectedPicks),
    badQuoteCount: sum(r => r.badQuoteCount),
    badQuotes: results.flatMap(r => r.badQuotes.map(claim => ({caseId:r.id, claim}))),
  };
}

// npx tsx bench/score.ts path/to/case.json path/to/report.json [...]
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (!args.length || args.length % 2) throw new Error('Supply case.json and report.json pairs');
  const results: CaseResult[] = [];
  const load = (file: string) => JSON.parse(readFileSync(file,'utf8'));
  for (let i = 0; i < args.length; i += 2) results.push(scoreCase(load(args[i]!), load(args[i+1]!)));
  console.log(JSON.stringify(summarise(results), null, 2));
}
