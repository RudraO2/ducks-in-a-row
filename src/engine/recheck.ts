import type { Change, Claim, Progress, Question, Report } from '../shared/types.js';
import { analyse } from './check.js';
import { Model } from './model.js';
import { ProduckClient, type ProduckPort } from './produck.js';
import { readPage } from './reader.js';
import { message, Router } from './router.js';
import { locate } from './text.js';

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
  const router = new Router(produck, { onCall: (call) => emit({ type: 'call', call }) });
  const { error: _, ...rest } = old;
  const report: Report = { ...rest, status: 'running', sources: old.sources.map((s) => ({ ...s })), questions: [], claims: [], calls: [] };
  const next: Texts = { ...texts };
  emit({ type: 'start', report: { ...report, questions: old.questions, claims: old.claims } });

  try {
    const again = report.sources.filter((s) => s.url && s.status !== 'unused' && (!options.sourceId || s.id === options.sourceId));
    emit({ type: 'say', text: again.length === 1 ? `Reading ${again[0]!.title} again` : `Reading ${again.length} pages again` });
    await Promise.all(
      again.map(async (source) => {
        emit({ type: 'source', source: { ...source, status: 'reading' } });
        try {
          const page = await readPage(source.url, router, `Read ${source.title} again`);
          // An old stored copy must not replace a page that we have read live.
          if (page.cached && source.status === 'read') throw new Error('Only an older stored copy could be read, so the last live version is kept');
          Object.assign(source, { status: page.cached ? 'cached' : 'read', hash: page.hash, readAt: page.readAt, via: page.via });
          if (!page.cached) delete source.reason;
          next[source.id] = page.text;
        } catch (error) {
          // Keep the last good text, and say so.
          if (texts[source.id]) source.reason = `Could not be read this time. ${message(error)}`;
          else Object.assign(source, { status: 'failed', reason: message(error) });
        }
        emit({ type: 'source', source });
      }),
    );

    const changed = report.sources.filter((s) => (next[s.id] ?? '') !== (texts[s.id] ?? ''));
    if (changed.length === 0) {
      emit({ type: 'say', text: 'Nothing changed on any page' });
      report.questions = old.questions;
      report.claims = old.claims;
      report.headline = old.headline;
    } else {
      const pages = report.sources
        .filter((s) => (s.status === 'read' || s.status === 'cached') && next[s.id])
        .map((source) => ({ source, page: { text: next[source.id]! } }));
      await analyse(report, pages, { model, day: options.today ?? new Date().toISOString().slice(0, 10), emit });
      keepIds(old, report);
      report.changes = [...old.changes, ...changesBetween(old, report, next)];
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

const wordsOf = (s: string): Set<string> => new Set(s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);

export function likeness(a: string, b: string): number {
  const [x, y] = [wordsOf(a), wordsOf(b)];
  if (x.size === 0 || y.size === 0) return 0;
  return (2 * [...x].filter((w) => y.has(w)).length) / (x.size + y.size);
}

function bestMatch(question: Question, claims: Map<string, Claim>, pool: Question[], poolClaims: Map<string, Claim>): Question | undefined {
  const mine = question.rows.flatMap((r) => r.claimIds).map((id) => claims.get(id)!);
  let best: { q: Question; score: number } | undefined;
  for (const q of pool) {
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

/** What a page says now that it did not say before. Only counts when the old words are really gone. */
export function changesBetween(old: Report, now: Report, texts: Texts): Change[] {
  const [before, after] = [claimMap(old), claimMap(now)];
  const at = new Date().toISOString();
  const out: Change[] = [];
  for (const q of now.questions) {
    const past = old.questions.find((o) => o.id === q.id);
    if (!past) continue;
    const was = past.rows.flatMap((r) => r.claimIds).map((id) => before.get(id)!);
    const is = q.rows.flatMap((r) => r.claimIds).map((id) => after.get(id)!);
    for (const sourceId of new Set(was.map((c) => c.sourceId))) {
      const gone = was.filter((c) => c.sourceId === sourceId && !locate(texts[sourceId] ?? '', c.quote));
      const come = is.filter((c) => c.sourceId === sourceId && !was.some((w) => w.sourceId === sourceId && w.display === c.display));
      if (gone[0] && come[0] && gone[0].display !== come[0].display) out.push({ at, questionId: q.id, label: q.label, sourceId, from: gone[0].display, to: come[0].display });
    }
  }
  return out;
}
