import type { Change, Claim, Progress, Question, Report } from '../shared/types.js';
import { analyse, WORK_MS } from './check.js';
import { within } from './deadline.js';
import { familyOf } from './compare.js';
import type { Kind } from './extract.js';
import { Model } from './model.js';
import { ProduckClient, type ProduckPort } from './produck.js';
import { fetchPlain, readPage } from './reader.js';
import { message, Router } from './router.js';
import { likeness, locate } from './text.js';
import { decide, headline } from './verdict.js';

export type Texts = Record<string, string>;

export interface RecheckOptions {
  deadline?: number;
  /** Read only this page again. The others keep the text from last time. */
  sourceId?: string;
  model?: Model;
  produck?: ProduckPort;
  today?: string;
  emit?: (event: Progress) => void;
}

/**
 * Read the same pages again. When no page changed, nothing is asked of the model, so
 * watching a quiet page costs next to nothing.
 */
export async function recheck(old: Report, texts: Texts, options: RecheckOptions = {}): Promise<{ report: Report; texts: Texts }> {
  const started = Date.now();
  const emit = options.emit ?? (() => undefined);
  const model = options.model ?? new Model();
  const produck = options.produck ?? new ProduckClient(process.env.PRODUCK_API_KEY ?? '');
  const deadline = options.deadline ?? started + WORK_MS;
  model.deadline = deadline;
  const router = new Router(produck, { deadline, ...(options.produck && { resting: new Map<string, number>() }), onCall: (call) => emit({ type: 'call', call }) });
  const { error: _, ...rest } = old;
  const report: Report = { ...rest, status: 'running', sources: old.sources.map((s) => ({ ...s })), questions: [], claims: [], calls: [] };
  delete report.notes;
  const next: Texts = { ...texts };
  let [ok, missed] = [0, 0];
  emit({ type: 'start', report: { ...report, questions: old.questions, claims: old.claims } });

  try {
    const again = report.sources.filter((s) => s.url && s.status !== 'unused' && (!options.sourceId || s.id === options.sourceId));
    emit({ type: 'say', text: again.length === 1 ? `Reading ${again[0]!.title} again` : `Reading ${again.length} pages again` });
    await Promise.all(
      again.map(async (source) => {
        if (source.status === 'read' || (source.status === 'cached' && source.reason?.startsWith('Could not be read this time') && source.via !== 'exa:post:/search')) {
          source.liveAt ??= source.readAt ?? old.checkedAt ?? old.createdAt;
        }
        emit({ type: 'source', source: { ...source, status: 'reading' } });
        try {
          // Most pages do not change. When the page's own HTML is what we read last time, no service is needed.
          const plain = await fetchPlain(source.url, deadline);
          if (plain && plain.hash === source.hash && texts[source.id]) {
            router.note('direct', `Read ${source.title} again`, 200, 0, 'ok', 'The page has not changed');
            Object.assign(source, { status: 'read', readAt: plain.readAt, liveAt: plain.readAt });
            delete source.reason;
            ok++;
            return void emit({ type: 'source', source });
          }
          const page = await readPage(source.url, router, `Read ${source.title} again`, true);
          // An old stored copy must not replace a page that we have read live.
          if (page.cached && source.liveAt) throw new Error('Only an older stored copy could be read, so the last live version is kept');
          Object.assign(source, { status: page.cached ? 'cached' : 'read', hash: page.hash, readAt: page.readAt, via: page.via });
          if (page.cached) source.reason = 'Only an older stored copy could be read';
          else {
            source.liveAt = page.readAt;
            delete source.reason;
          }
          next[source.id] = page.text;
          ok++;
        } catch (error) {
          missed++;
          // Keep the last good text, and say so.
          if (texts[source.id]) {
            const when = source.liveAt ? `Could not be read this time. These are its words from ${source.liveAt.slice(0, 10)}.` : 'Only an older stored copy could be read.';
            Object.assign(source, { status: 'cached', reason: `${when} ${message(error)}` });
          }
          else Object.assign(source, { status: 'failed', reason: message(error) });
        }
        emit({ type: 'source', source });
      }),
    );

    if (ok === 0 && missed > 0 && !report.sources.some((s) => s.status === 'read')) {
      throw new Error('None of the pages could be read this time. The earlier report is unchanged');
    }
    if (missed > 0) report.notes = [`${missed} of ${ok + missed} pages could not be read this time. Their older words are used.`];
    const changed = report.sources.filter((s) => (next[s.id] ?? '') !== (texts[s.id] ?? ''));
    const restored = report.sources.some((s, i) => s.status === 'read' && old.sources[i]?.status !== 'read');
    if (changed.length === 0 && !restored) {
      if (ok) emit({ type: 'say', text: missed > 0 ? `Nothing changed on the ${ok} ${ok === 1 ? 'page' : 'pages'} we could read` : 'Nothing changed on any page' });
      report.claims = old.claims;
      report.questions = reconsider(old, report);
      report.headline = headline(report.questions, report.sources.filter((s) => s.status === 'read' || s.status === 'cached').length);
    } else {
      const pages = report.sources
        .filter((s) => (s.status === 'read' || s.status === 'cached') && next[s.id])
        .map((source) => ({ source, page: { text: next[source.id]! } }));
      await analyse(report, pages, { model, day: options.today ?? new Date().toISOString().slice(0, 10), emit });
      keepIds(old, report);
      report.changes = [...old.changes, ...changesBetween(old, report, texts)];
    }
    report.status = 'done';
  } catch (error) {
    // A failed recheck must not destroy a good report.
    const kept: Report = { ...old, checkedAt: old.checkedAt ?? old.createdAt };
    emit({ type: 'error', message: message(error) });
    return { report: kept, texts };
  } finally {
    await within(deadline, () => produck.close()).catch(() => undefined);
  }
  report.calls = router.calls;
  report.checkedAt = new Date().toISOString();
  report.stats = { ms: Date.now() - started, ...model.usage };
  emit({ type: 'done', report });
  return { report, texts: next };
}

/** The words did not change, but an older copy can no longer settle a question. */
function reconsider(old: Report, now: Report): Question[] {
  const claims = claimMap(old);
  const sources = new Map(now.sources.map((s) => [s.id, s]));
  const lost = new Set(old.sources.filter((s) => s.status === 'read' && sources.get(s.id)?.status !== 'read').map((s) => s.id));
  return old.questions.map((q) => {
    const source = (id: string) => claims.get(id)!.sourceId;
    if (!q.rows.some((r) => r.claimIds.some((id) => lost.has(source(id))))) return q;
    const live = q.rows.filter((r) => r.claimIds.some((id) => sources.get(source(id))?.status === 'read'));
    const draft = { label: q.label, topic: q.topic, kind: (q.kind ?? 'other') as Kind, rows: q.rows };
    const evidence = { claims, sources, newer: new Map(now.sources.flatMap((s) => (s.afterChange ? [[s.id, s.afterChange] as const] : []))), day: new Date().toISOString().slice(0, 10) };
    if (q.state === 'disagree' && live.length > 1) return decide({ ...draft, state: 'disagree' }, q.id, evidence);
    return decide({ ...draft, state: 'unclear', reason: 'One of these pages could not be read live this time.' }, q.id, evidence);
  });
}

const ENDS = /\b(clos|end|deadline|last|latest|until|submit by|due)/i;

function bestMatch(question: Question, claims: Map<string, Claim>, pool: Question[], poolClaims: Map<string, Claim>): Question | undefined {
  const mine = question.rows.flatMap((r) => r.claimIds).map((id) => claims.get(id)!);
  let best: { q: Question; score: number } | undefined;
  for (const q of pool) {
    // One sentence can answer two questions: "Opens 1 Jan and closes 5 Jan".
    if (familyOf(q.kind as Kind) !== familyOf(question.kind as Kind)) continue;
    if (ENDS.test(q.label) !== ENDS.test(question.label)) continue;
    const theirs = q.rows.flatMap((r) => r.claimIds).map((id) => poolClaims.get(id)!);
    const same = mine.filter((m) => theirs.some((t) => t.sourceId === m.sourceId && t.quote === m.quote)).length;
    const score = likeness(question.label, q.label) + (same / Math.max(1, Math.min(mine.length, theirs.length))) * 1.5;
    if (score > 0.6 && (!best || score > best.score)) best = { q, score };
  }
  return best?.q;
}

/** A question keeps its id and wording from one check to the next, so that people can follow it. */
export function keepIds(old: Report, now: Report): void {
  const [before, after] = [claimMap(old), claimMap(now)];
  const free = [...old.questions];
  const taken = new Set<string>();
  const fresh: Question[] = [];
  for (const q of now.questions) {
    const match = bestMatch(q, after, free, before);
    if (match) {
      free.splice(free.indexOf(match), 1);
      q.id = match.id;
      q.label = match.label;
      if (match.topic) q.topic = match.topic;
      taken.add(q.id);
    } else fresh.push(q);
  }
  const used = new Set([...taken, ...old.questions.map((q) => q.id)]);
  let n = 0;
  for (const q of fresh) {
    do n++;
    while (used.has(`q${n}`));
    q.id = `q${n}`;
    used.add(q.id);
  }
}

const claimMap = (r: Report): Map<string, Claim> => new Map(r.claims.map((c) => [c.id, c]));

/** What a page says now that it did not say before. Only counts when the words are new on that page. */
export function changesBetween(old: Report, now: Report, oldTexts: Texts): Change[] {
  const [before, after] = [claimMap(old), claimMap(now)];
  const at = new Date().toISOString();
  const out: Change[] = [];
  for (const q of now.questions) {
    const past = old.questions.find((o) => o.id === q.id);
    if (!past) continue;
    const was = past.rows.flatMap((r) => r.claimIds).map((id) => before.get(id)!);
    const is = q.rows.flatMap((r) => r.claimIds).map((id) => after.get(id)!);
    for (const sourceId of new Set(was.map((c) => c.sourceId))) {
      const [mine, theirs] = [was.filter((c) => c.sourceId === sourceId), is.filter((c) => c.sourceId === sourceId)];
      const gone = mine.filter((c) => !theirs.some((t) => t.display === c.display));
      const come = theirs.filter((c) => !mine.some((w) => w.display === c.display) && !locate(oldTexts[sourceId] ?? '', c.quote));
      if (gone[0] && come[0] && gone[0].display !== come[0].display) out.push({ at, questionId: q.id, label: q.label, sourceId, from: gone[0].display, to: come[0].display });
    }
  }
  return out;
}
