import type { Claim, Question, Row, Source, Value } from '../shared/types.js';
import type { Draft } from './compare.js';
import type { Kind } from './extract.js';
import { matchesDate, namesDay } from './extract.js';
import { measure } from './values.js';

/**
 * Which answer to go with. Plain rules, so that every pick can be explained.
 *
 * settled    the sources agree, or the organiser says in words that the value changed,
 *            or confirms it in a dated message that no other organiser page is newer than
 * likely     only one answer is backed by a page the organiser runs, or that page was
 *            clearly written after the others, or the organiser's own site differs
 *            from a listing on somebody else's site, or the only page with another
 *            answer gives this one as well
 * unsettled  organiser pages disagree and nothing shows which one came last
 */

export interface Evidence {
  sources: Map<string, Source>;
  claims: Map<string, Claim>;
  /** Exact words, per source, that show it was written after a change of plan. */
  newer: Map<string, string>;
  /** The day of the check. Nobody can plan for a date that has passed. */
  day?: string;
}

interface Weight {
  row: Row;
  organiser: Source[];
  announced?: Claim;
  confirmed?: Claim;
  /** The day of the confirmation, when it is known. */
  confirmedAt?: string;
  newer?: Source;
  home?: Source;
  dated?: string;
}

export function decide(draft: Draft, id: string, evidence: Evidence): Question {
  const base = { id, label: draft.label, ...(draft.topic && { topic: draft.topic }), kind: draft.kind, state: draft.state };
  if (draft.state !== 'disagree') {
    const reasons = draft.reason ? [draft.reason] : [];
    if (draft.state === 'unclear') return { ...base, rows: draft.rows, confidence: 'unsettled', reasons };
    return { ...base, rows: draft.state === 'agree' ? joinSpans(draft.rows, evidence) : draft.rows, pick: 0, confidence: draft.state === 'agree' ? 'settled' : 'likely', reasons };
  }

  const weights = draft.rows.map((row) => weigh(row, evidence));
  weights.sort((a, b) => score(b) - score(a) || b.row.claimIds.length - a.row.claimIds.length);
  const rows = weights.map((w) => w.row);
  const [best, next] = [weights[0]!, weights[1]!];
  const reasons: string[] = [];
  let confidence: Question['confidence'] = 'unsettled';

  if (best.announced && !next.announced && !next.confirmedAt) {
    confidence = 'settled';
    reasons.push(`${name(evidence, best.announced.sourceId)} announces the change: “${clip(best.announced.quote)}”`);
  } else if (best.confirmed && !weights.slice(1).some((w) => w.announced || w.confirmed || (best.confirmedAt && w.dated && w.dated.slice(0, 10) > best.confirmedAt))) {
    // Without a date nobody can tell whether the other page changed after it.
    confidence = best.confirmedAt ? 'settled' : 'likely';
    reasons.push(`${name(evidence, best.confirmed.sourceId)} confirms it: “${clip(best.confirmed.quote)}”`);
  } else if (best.organiser.length > 0 && next.organiser.length === 0) {
    confidence = 'likely';
    reasons.push(`${list(best.organiser.map((s) => s.title))} is run by the organiser. The other answer comes from outside pages.`);
  } else if (best.newer && !weights.slice(1).some((w) => w.newer)) {
    confidence = 'likely';
    reasons.push(`${best.newer.title} was written after a change of plan. It says “${clip(evidence.newer.get(best.newer.id)!)}”`);
  } else if (best.home && !weights.slice(1).some((w) => w.home)) {
    confidence = 'likely';
    reasons.push(`${best.home.title} is the organiser’s own page. The other answer is on a listing, and listings are easily forgotten after a change.`);
  } else if (best.organiser.length > 1 && weights.slice(1).every((w) => w.organiser.length > 0 && w.organiser.every((s) => best.organiser.includes(s)))) {
    confidence = 'likely';
    const both = weights[1]!.organiser[0]!;
    reasons.push(`${both.title} gives both answers. ${list(best.organiser.filter((s) => s !== both).map((s) => s.title))} ${best.organiser.length > 2 ? 'give' : 'gives'} only this one.`);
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
    ...(confidence !== 'settled' && safeAdvice(draft, rows, evidence.day)),
    ask: question(draft.label, rows, evidence),
  };
}

function weigh(row: Row, evidence: Evidence): Weight {
  const claims = row.claimIds.map((id) => evidence.claims.get(id)!).filter(Boolean);
  const sources = [...new Set(claims.map((c) => evidence.sources.get(c.sourceId)!))];
  const organiser = sources.filter((s) => s.owner === 'organiser' && s.status === 'read');
  const announced = claims.find((c) => c.supersedes && organiser.some((s) => s.id === c.sourceId));
  const dayOf = (c: Claim): string => evidence.sources.get(c.sourceId)?.statedAt?.slice(0, 10) ?? '';
  const confirmed = claims.filter((c) => confirms(c) && organiser.some((s) => s.id === c.sourceId)).sort((a, b) => dayOf(b).localeCompare(dayOf(a)))[0];
  const newer = organiser.find((s) => evidence.newer.has(s.id));
  const home = organiser.find((s) => s.url && s.kind !== 'listing' && s.kind !== 'social');
  const dated = organiser.map((s) => s.statedAt).filter((d): d is string => !!d).sort().at(-1);
  return { row, organiser, ...(announced && { announced }), ...(confirmed && { confirmed, ...(dayOf(confirmed) && { confirmedAt: dayOf(confirmed) }) }), ...(newer && { newer }), ...(home && { home }), ...(dated && { dated }) };
}

const CONFIRMS = /\b(confirmed|(we|i|can|to) confirm(?! (your|you\b))|clarif(y|ied|ying|ication)|to be clear)\b/i;
/** "To be confirmed" promises an answer, and "confirmed participants" is about people. */
const NOT_CONFIRMED = /\b(not|never|to be|will be|be|until|once|if|when|after|unless|awaiting|pending|yet)\b[^.!?\n]{0,30}\bconfirmed\b|n[’']t[^.!?\n]{0,30}\bconfirm|\bconfirmed (by|on|before|within|participants?|attendees?|speakers?|teams?|applicants?|candidates?|guests?|registrations?|bookings?|places?|seats?)\b/i;

/** The sentence around the quote says that this is the confirmed answer. */
export function confirms(claim: Pick<Claim, 'quote' | 'before' | 'after'>): boolean {
  const lead = claim.before.split(/[.!?\n]/).at(-1)!;
  const tail = /[.!?\n]\s*$/.test(claim.quote) ? '' : /^[^.!?\n]*[.!?]?/.exec(claim.after)![0];
  const sentence = `${lead}${claim.quote}${tail}`;
  return CONFIRMS.test(sentence) && !NOT_CONFIRMED.test(sentence) && !/\?\s*$/.test(sentence);
}

/** "16 Dec to 29 Dec, 12:00 am" and "by 28 Dec" agree on the end. Then the end is the answer to show, not the start. */
function joinSpans(rows: Row[], evidence: Evidence): Row[] {
  const dayOf = (row: Row): string | undefined => (row.value.kind === 'instant' ? row.value.iso.slice(0, 10) : undefined);
  const names = (row: Row, day: string): boolean => {
    const next = new Date(Date.parse(`${day}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);
    return row.claimIds.every((id) => {
      const quote = evidence.claims.get(id)?.quote ?? '';
      const has = (d: string): boolean => namesDay(quote, d) && matchesDate(quote, d);
      return has(day) || (has(next) && /\b(12(:00)? ?am|0?0:00|midnight)\b/i.test(quote));
    });
  };
  const out = rows.map((r) => ({ ...r, claimIds: [...r.claimIds] }));
  for (const row of [...out]) {
    const own = dayOf(row);
    const home = own && out.find((r) => r !== row && dayOf(r) && dayOf(r) !== own && names(row, dayOf(r)!) && !names(r, own));
    if (!home) continue;
    home.claimIds.push(...row.claimIds);
    out.splice(out.indexOf(row), 1);
  }
  return out;
}

const score = (w: Weight): number =>
  (w.announced || w.confirmedAt ? 1000 : 0) + (w.confirmed ? 150 : 0) + (w.organiser.length > 0 ? 200 : 0) + (w.newer ? 100 : 0) + (w.home ? 50 : 0) + (w.dated ? Date.parse(w.dated) / 1e12 : 0) + w.organiser.length / 10;

/** What a careful person does while the answer is open. */
function safeAdvice(draft: Draft, rows: Row[], day = ''): { safe?: string } {
  const pickBy = (n: (v: Value) => number | undefined): Row | undefined => {
    const known = rows.map((row) => ({ row, n: n(row.value) })).filter((x): x is { row: Row; n: number } => x.n !== undefined);
    if (known.length !== rows.length) return undefined;
    return known.reduce((a, b) => (b.n < a.n ? b : a)).row;
  };
  const when = (v: Value): number | undefined =>
    v.kind !== 'instant' ? undefined : v.precision === 'day' ? Date.parse(`${v.iso}T00:00:00Z`) : Date.parse(v.iso);

  if (draft.kind === 'register' || draft.kind === 'start' || draft.kind === 'finish') {
    const row = pickBy(when);
    if (row?.value.kind === 'instant' && row.value.iso >= day) return { safe: `Plan for ${row.display}. It is the earliest one.` };
  }
  if (draft.kind === 'length' && rows.every((r) => r.value.kind === 'duration' && !r.value.bound)) {
    const row = pickBy((v) => (v.kind === 'duration' ? v.maxMinutes : undefined));
    if (row) return { safe: `Plan for ${lower(row.display)}. If it turns out longer, you lose nothing.` };
  }
  if (draft.kind === 'size' || draft.kind === 'length') {
    const range = overlap(rows);
    if (range) return { safe: `Use ${range}. That fits all the limits.` };
  }
  if (draft.kind === 'cost') {
    const row = pickBy((v) => (v.kind === 'money' ? -v.max : undefined));
    if (row) return { safe: `Set aside ${lower(row.display)} until they confirm.` };
  }
  return {};
}

function overlap(rows: Row[]): string | undefined {
  const limits = rows.map(({ value: v }) => {
    if (v.kind === 'text' || v.kind === 'instant' || v.bound === 'about') return;
    const [min, max] = v.kind === 'duration' ? [v.minMinutes, v.maxMinutes] : [v.min, v.max];
    const unit = v.kind === 'number' ? v.unit : v.kind === 'money' ? v.currency : 'minutes';
    const measureOf = v.kind === 'number' ? measure(unit) : { name: unit, size: 1 };
    const { size } = measureOf;
    // Two unfamiliar units might count completely different things.
    const name = measureOf.name === 'count' && !/^(people|persons?|members?|participants?)$/i.test(unit)
      ? unit.toLowerCase().replace(/s$/, '') : measureOf.name;
    return { name, size, unit, min: min * size, max: v.bound === 'least' ? Infinity : max * size };
  });
  const first = limits[0];
  if (!first || first.unit === '?' || limits.some((l) => l?.name !== first.name)) return;
  const scale = limits.reduce((a, b) => b!.size < a!.size ? b : a)!;
  const min = Math.max(...limits.map((l) => l!.min)) / scale.size;
  const max = Math.min(...limits.map((l) => l!.max)) / scale.size;
  if (min > max) return;
  const span = min === max ? String(min) : !isFinite(max) ? `at least ${min}` : min === 0 ? `up to ${max}` : `${min} to ${max}`;
  return `${span} ${scale.unit}`.trim();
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

/** Order for reading: problems first, and in each part what people need soonest. */
const KINDS: Kind[] = ['finish', 'register', 'length', 'start', 'cost', 'prize', 'size', 'results', 'who', 'place', 'hand_in', 'judging', 'other'];
const RANK = { disagree: 0, unclear: 1, agree: 2, single: 3 } as const;
export const byImportance = (a: Question, b: Question): number =>
  RANK[a.state] - RANK[b.state] || KINDS.indexOf(a.kind as Kind) - KINDS.indexOf(b.kind as Kind) || a.label.localeCompare(b.label);

export function headline(questions: Question[], read: number): string {
  const bad = questions.filter((q) => q.state === 'disagree').length;
  const agree = questions.filter((q) => q.state === 'agree').length;
  const unclear = questions.filter((q) => q.state === 'unclear').length;
  if (read === 0) return 'We could not read any page.';
  if (read === 1 && bad) return `One source gives conflicting answers to ${bad} ${bad === 1 ? 'question' : 'questions'}.`;
  const counts = [
    bad && `${bad} ${bad === 1 ? 'answer does' : 'answers do'} not match`,
    agree && `${agree} ${agree === 1 ? 'answer matches' : 'answers match'}`,
    unclear && `${unclear} ${unclear === 1 ? 'answer is' : 'answers are'} unclear`,
  ].filter(Boolean);
  if (counts.length) return `${read} ${read === 1 ? 'source' : 'sources'} read. ${counts.join(', ')}.`;
  if (read === 1) return 'Only one source found, so there is nothing to compare it with yet.';
  return `${read} sources read. They do not answer the same questions.`;
}
