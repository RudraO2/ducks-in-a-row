import type { Claim, Question, Row, Source, Value } from '../shared/types.js';
import type { Draft } from './compare.js';

/**
 * Which answer to go with. Plain rules, so that every pick can be explained.
 *
 * settled    the sources agree, or the organiser says in words that the value changed
 * likely     only one answer is backed by a page the organiser runs, or that page was
 *            clearly written after the others
 * unsettled  organiser pages disagree and nothing shows which one came last
 */

export interface Evidence {
  sources: Map<string, Source>;
  claims: Map<string, Claim>;
  /** Exact words, per source, that show it was written after a change of plan. */
  newer: Map<string, string>;
}

interface Weight {
  row: Row;
  organiser: Source[];
  announced?: Claim;
  newer?: Source;
  dated?: string;
}

export function decide(draft: Draft, id: string, evidence: Evidence): Question {
  const base = { id, label: draft.label, state: draft.state };
  if (draft.state !== 'disagree') {
    const reasons = draft.reason ? [draft.reason] : [];
    if (draft.state === 'unclear') return { ...base, rows: draft.rows, confidence: 'unsettled', reasons };
    return { ...base, rows: draft.rows, pick: 0, confidence: draft.state === 'agree' ? 'settled' : 'likely', reasons };
  }

  const weights = draft.rows.map((row) => weigh(row, evidence));
  weights.sort((a, b) => score(b) - score(a) || b.row.claimIds.length - a.row.claimIds.length);
  const rows = weights.map((w) => w.row);
  const [best, next] = [weights[0]!, weights[1]!];
  const reasons: string[] = [];
  let confidence: Question['confidence'] = 'unsettled';

  if (best.announced && !next.announced) {
    confidence = 'settled';
    reasons.push(`${name(evidence, best.announced.sourceId)} announces the change: “${clip(best.announced.quote)}”`);
  } else if (best.organiser.length > 0 && next.organiser.length === 0) {
    confidence = 'likely';
    reasons.push(`${list(best.organiser.map((s) => s.title))} is run by the organiser. The other answer comes from outside pages.`);
  } else if (best.newer && !weights.slice(1).some((w) => w.newer)) {
    confidence = 'likely';
    reasons.push(`${best.newer.title} was written after a change of plan. It says “${clip(evidence.newer.get(best.newer.id)!)}”`);
  } else if (best.dated && next.dated && best.dated > next.dated) {
    confidence = 'likely';
    reasons.push(`It is on the page with the newer date, ${best.dated.slice(0, 10)}.`);
  } else {
    reasons.push('The organiser’s own pages disagree, and nothing on them shows which one is newer.');
  }
  if (draft.reason) reasons.push(draft.reason);

  return {
    ...base,
    rows,
    ...(confidence !== 'unsettled' && { pick: 0 }),
    confidence,
    reasons,
    ...(confidence !== 'settled' && safeAdvice(draft, rows)),
    ask: question(draft.label, rows, evidence),
  };
}

function weigh(row: Row, evidence: Evidence): Weight {
  const claims = row.claimIds.map((id) => evidence.claims.get(id)!).filter(Boolean);
  const sources = [...new Set(claims.map((c) => evidence.sources.get(c.sourceId)!))];
  const organiser = sources.filter((s) => s.owner === 'organiser');
  const announced = claims.find((c) => c.supersedes && evidence.sources.get(c.sourceId)?.owner === 'organiser');
  const newer = organiser.find((s) => evidence.newer.has(s.id));
  const dated = organiser.map((s) => s.statedAt).filter((d): d is string => !!d).sort().at(-1);
  return { row, organiser, ...(announced && { announced }), ...(newer && { newer }), ...(dated && { dated }) };
}

const score = (w: Weight): number =>
  (w.announced ? 1000 : 0) + (w.organiser.length > 0 ? 200 : 0) + (w.newer ? 100 : 0) + (w.dated ? Date.parse(w.dated) / 1e12 : 0) + w.organiser.length / 10;

/** What a careful person does while the answer is open. */
function safeAdvice(draft: Draft, rows: Row[]): { safe?: string } {
  const pickBy = (n: (v: Value) => number | undefined): Row | undefined => {
    const known = rows.map((row) => ({ row, n: n(row.value) })).filter((x): x is { row: Row; n: number } => x.n !== undefined);
    if (known.length !== rows.length) return undefined;
    return known.reduce((a, b) => (b.n < a.n ? b : a)).row;
  };
  const when = (v: Value): number | undefined =>
    v.kind !== 'instant' ? undefined : v.precision === 'day' ? Date.parse(`${v.iso}T00:00:00Z`) : Date.parse(v.iso);

  if (draft.topic === 'deadline' || draft.topic === 'start' || draft.topic === 'end') {
    const row = pickBy(when);
    if (row) return { safe: `Plan for ${row.display}. It is the earliest one.` };
  }
  if (draft.topic === 'length') {
    const row = pickBy((v) => (v.kind === 'duration' ? v.maxMinutes : undefined));
    if (row) return { safe: `Plan for ${lower(row.display)}. If it turns out longer, you lose nothing.` };
  }
  if (draft.topic === 'limit') {
    const row = pickBy((v) => (v.kind === 'number' || v.kind === 'money' ? v.max : v.kind === 'duration' ? v.maxMinutes : undefined));
    if (row) return { safe: `Stay within ${lower(row.display)}. That fits both.` };
  }
  if (draft.topic === 'price') {
    const row = pickBy((v) => (v.kind === 'money' ? -v.max : undefined));
    if (row) return { safe: `Set aside ${lower(row.display)} until they confirm.` };
  }
  return {};
}

function question(label: string, rows: Row[], evidence: Evidence): string {
  const lines = rows.flatMap((row) =>
    row.claimIds.slice(0, 2).map((id) => {
      const claim = evidence.claims.get(id)!;
      const source = evidence.sources.get(claim.sourceId)!;
      return `- ${source.title}: “${clip(claim.quote)}”${source.url ? ` ${source.url}` : ''}`;
    }),
  );
  return `Hi, your pages give different answers to one question: ${label}\n${lines.join('\n')}\nWhich one is right? Thank you.`;
}

const name = (evidence: Evidence, id: string): string => evidence.sources.get(id)?.title ?? 'One page';
const clip = (s: string): string => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > 140 ? `${one.slice(0, 137)}…` : one;
};
const list = (all: string[]): string => (all.length < 2 ? (all[0] ?? '') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
const lower = (s: string): string => (/^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);

/** Order for reading: problems first. */
const RANK = { disagree: 0, unclear: 1, agree: 2, single: 3 } as const;
export const byImportance = (a: Question, b: Question): number => RANK[a.state] - RANK[b.state];

export function headline(questions: Question[], read: number): string {
  const bad = questions.filter((q) => q.state === 'disagree').length;
  const checked = questions.filter((q) => q.state !== 'single').length;
  if (read === 0) return 'We could not read any page.';
  if (read === 1) return 'Only one source found, so there is nothing to compare it with yet.';
  if (bad > 0) return `${bad} ${bad === 1 ? 'answer does' : 'answers do'} not match across ${read} sources.`;
  if (checked === 0) return `${read} sources read. They do not answer the same questions.`;
  return `${read} sources, one story. ${checked} ${checked === 1 ? 'answer matches' : 'answers match'}.`;
}
