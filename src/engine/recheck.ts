import type { Change, Claim, Progress, Question, Report } from '../shared/types.js';
import { analyse } from './check.js';
import { familyOf } from './compare.js';
import type { Kind } from './extract.js';
import { Model } from './model.js';
import { ProduckClient, type ProduckPort } from './produck.js';
import { fetchPlain, readPage } from './reader.js';
import { message, Router } from './router.js';
import { likeness, locate } from './text.js';

export type Texts = Record<string, string>;

export interface RecheckOptions {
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
  const router = new Router(produck, { ...(options.produck && { resting: new Map<string, number>() }), onCall: (call) => emit({ type: 'call', call }) });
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
        emit({ type: 'source', source: { ...source, status: 'reading' } });
        try {
          // Most pages do not change. When the page's own HTML is what we read last time, no service is needed.
          const plain = await fetchPlain(source.url);
          if (plain && plain.hash === source.hash && texts[source.id]) {
            router.note('direct', `Read ${source.title} again`, 200, 0, 'ok', 'The page has not changed');
            Object.assign(source, { status: 'read', readAt: plain.readAt });
            delete source.reason;
            ok++;
            return void emit({ type: 'source', source });
          }
          const page = await readPage(source.url, router, `Read ${source.title} again`, true);
          // An old stored copy must not replace a page that we have read live.
          if (page.cached && source.status === 'read') throw new Error('Only an older stored copy could be read, so the last live version is kept');
          Object.assign(source, { status: page.cached ? 'cached' : 'read', hash: page.hash, readAt: page.readAt, via: page.via });
          if (!page.cached) delete source.reason;
          next[source.id] = page.text;
          ok++;
        } catch (error) {
          missed++;
          // Keep the last good text, and say so.
          if (texts[source.id]) Object.assign(source, { status: 'cached', reason: `Could not be read this time. These are its words from ${(source.readAt ?? old.createdAt).slice(0, 10)}. ${message(error)}` });
          else Object.assign(source, { status: 'failed', reason: message(error) });
        }
        emit({ type: 'source', source });
      }),
    );

    if (ok === 0 && missed > 0) throw new Error('None of the pages could be read this time. The earlier report is unchanged');
    if (missed > 0) report.notes = [`${missed} of ${ok + missed} pages could not be read this time. Their older words are used.`];
    const changed = report.sources.filter((s) => (next[s.id] ?? '') !== (texts[s.id] ?? ''));
    if (changed.length === 0) {
      emit({ type: 'say', text: missed > 0 ? `Nothing changed on the ${ok} ${ok === 1 ? 'page' : 'pages'} we could read` : 'Nothing changed on any page' });
      report.questions = old.questions;
      report.claims = old.claims;
      report.headline = old.headline;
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
    await produck.close();
    return { report: kept, texts };
  }
  report.calls = router.calls;
  report.checkedAt = new Date().toISOString();
  report.stats = { ms: Date.now() - started, ...model.usage };
  await produck.close();
  emit({ type: 'done', report });
  return { report, texts: next };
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
