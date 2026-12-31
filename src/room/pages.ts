import { z } from 'zod';
import type { Card, Channel, Fact, Room, RoomEvent } from '../shared/room.js';
import type { Progress, Question, Report, Value } from '../shared/types.js';
import { check } from '../engine/check.js';
import { fixes } from '../engine/fix.js';
import { recheck, type Texts } from '../engine/recheck.js';
import { store } from '../server/store.js';
import { lastReport } from './plan.js';
import { Context, Refusal } from './context.js';
import { named, sameValue } from './facts.js';
import { newKey, now, type SavedRoom } from './state.js';

/** The public pages of the event: read them, compare them with the list of facts, make one card for each that is wrong. */

/** Only what a waiting person wants to know. */
function relay(ctx: Context): (e: Progress) => void {
  return (e) => {
    if (e.type === 'say') ctx.emit({ type: 'say', text: e.text });
    if (e.type === 'call')
      ctx.line({ via: e.call.route === 'direct' ? 'direct' : 'produck', service: e.call.route, what: e.call.why, status: e.call.status, ms: e.call.ms, outcome: e.call.outcome === 'ok' ? 'ok' : e.call.outcome === 'retried' || e.call.outcome === 'switched' ? 'retried' : 'failed', ...(e.call.note && { note: e.call.note }) });
  };
}

/** Read every page of a link. The report is saved, so that it can be opened and shared as well. */
export async function readPages(ctx: Context, link: string | undefined, before: string | undefined, deadline: number, pasted?: { label: string; text: string }[], name?: string): Promise<Report> {
  const emit = relay(ctx);
  const old = before ? await store.read<{ report: Report; texts: Texts }>(`checks/${before}.json`) : undefined;
  let texts: Texts = {};
  let report: Report;
  if (old) ({ report, texts } = await recheck(old.report, old.texts, { deadline, emit }));
  else report = await check({ ...(link && { url: link }), ...(pasted?.length && { pasted }), ...(name && { name }) }, { deadline, emit, keep: (t) => (texts = t) });
  if (report.status === 'done') await store.write(`checks/${report.id}.json`, { report, texts });
  return report;
}

export const summary = (r: Report): NonNullable<Room['check']> => ({ id: r.id, at: r.checkedAt ?? now(), headline: r.headline, differ: r.questions.filter((q) => q.state === 'disagree').length });

const quoteOf = (report: Report, q: Question, row: number): Fact['source'] => {
  const claim = report.claims.find((c) => c.id === q.rows[row]?.claimIds[0]);
  const source = report.sources.find((s) => s.id === claim?.sourceId);
  return { label: source?.title || 'The event page', ...(source?.url && { url: source.url }), ...(claim && { quote: claim.quote }) };
};

/** `own`: the pasted text is the word of the organiser, so it settles what the pages disagree about. */
export function factFrom(report: Report, q: Question, own = false): Fact {
  const said = own ? q.rows.flatMap((r, i) => (r.claimIds.some((id) => report.sources.find((s) => s.id === report.claims.find((c) => c.id === id)?.sourceId)?.kind === 'pasted') ? [i] : [])) : [];
  const settled = said.length === 1 || (q.pick !== undefined && q.confidence !== 'unsettled' && q.state !== 'disagree');
  const i = said.length === 1 ? said[0]! : (q.pick ?? 0);
  const row = q.rows[i]!;
  const names = (r: Question['rows'][number]): string =>
    [...new Set(r.claimIds.map((id) => report.sources.find((s) => s.id === report.claims.find((c) => c.id === id)?.sourceId)?.title ?? 'a page'))].slice(0, 3).join(', ');
  return {
    id: newKey(),
    topic: q.topic ?? q.label.replace(/\?$/, ''),
    question: q.label,
    value: settled ? row.display : '',
    ...(settled && { typed: row.value }),
    state: settled ? 'set' : 'open',
    ...(!settled && { options: q.rows.slice(0, 4).map((r) => ({ value: r.display, from: names(r) })) }),
    source: quoteOf(report, q, i),
    updatedAt: now(),
    history: [],
    shown: settled,
  };
}

export function pageChannels(report: Report): Channel[] {
  return report.sources
    .filter((s) => s.url && (s.status === 'read' || s.status === 'cached') && report.claims.some((c) => c.sourceId === s.id))
    .map((s) => ({ id: `page-${s.id}`, kind: 'page', name: s.title || new URL(s.url).hostname, mode: 'hand', state: 'on', url: s.url, address: s.id, ...(s.readAt && { readAt: s.readAt }) }));
}

const wordsOf = (s: string): string[] => (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !['the', 'a', 'an', 'at', 'by', 'in', 'on', 'of', 'and'].includes(w));
/** "Lakeside College pond" and "Lakeside College, by the pond" are the same place. Only words are compared this loosely, never dates or numbers. */
export function agrees(page: { value: string; typed?: Value }, fact: { value: string; typed?: Value }): boolean {
  if (sameValue(page, fact)) return true;
  if ((page.typed && page.typed.kind !== 'text') || (fact.typed && fact.typed.kind !== 'text')) return false;
  const [a, b] = [new Set(wordsOf(page.value)), new Set(wordsOf(fact.value))];
  const [small, big] = a.size < b.size ? [a, b] : [b, a];
  return small.size > 0 && [...small].every((w) => big.has(w));
}

const Match = z.object({ pairs: z.array(z.object({ fact: z.string().describe('The id of the fact'), question: z.string().describe('The id of the question') })) });

/** Facts written by hand are tied to the questions of the pages once. After that the tie is remembered. */
async function tie(ctx: Context, { room, own }: SavedRoom, report: Report): Promise<Record<string, string>> {
  const known = Object.fromEntries(Object.entries(own.questions).filter(([f, q]) => room.facts.some((x) => x.id === f) && report.questions.some((x) => x.id === q)));
  const free = report.questions.filter((q) => !Object.values(known).includes(q.id));
  const open = room.facts.filter((f) => !known[f.id]);
  if (!free.length || !open.length) return known;
  const reply = await ctx.model
    .ask(
      Match,
      'Pair each fact of an organiser with the question that asks for exactly the same thing. Leave a fact out when no question asks for the same thing. The start of the event and its deadline are different things.',
      `<facts>\n${open.map((f) => JSON.stringify({ id: f.id, topic: f.topic, question: f.question })).join('\n')}\n</facts>\n<questions>\n${free.map((q) => JSON.stringify({ id: q.id, question: q.label, values: q.rows.map((r) => r.display).slice(0, 3) })).join('\n')}\n</questions>`,
      { effort: 'low', maxTokens: 3_000, think: false, slow: 8_000 },
    )
    .catch(() => ({ pairs: [] }));
  for (const p of reply.pairs) {
    const fact = named(open, p.fact, (f) => f.question, (f) => f.topic)?.id;
    const question = named(free, p.question, (q) => q.label, (q) => q.topic ?? '')?.id;
    if (fact && question && !known[fact] && !Object.values(known).includes(question)) known[fact] = question;
  }
  return known;
}

/** One card for every line on a page that says something else than the organiser. */
export function wrongPages(report: Report, facts: Fact[], questions: Record<string, string>, lines: Awaited<ReturnType<typeof fixes>> = []): Card[] {
  const found: Card[] = [];
  for (const f of facts) {
    const q = report.questions.find((q) => q.id === questions[f.id]);
    if (!q || f.state === 'open') continue;
    for (const row of q.rows) {
      if (agrees({ value: row.display, typed: row.value }, f)) continue;
      for (const id of row.claimIds) {
        const claim = report.claims.find((c) => c.id === id)!;
        const source = report.sources.find((s) => s.id === claim.sourceId);
        // An old copy proves nothing about the page of today.
        if (!source || source.status !== 'read' || !source.url) continue;
        found.push({
          id: newKey(), kind: 'page', title: `${source.title} says ${row.display}`, why: `You decided ${f.value}. Somebody has to correct this page`, state: 'open', at: now(), messages: [],
          fix: { channelId: `page-${source.id}`, page: source.title, url: source.url, factId: f.id, from: claim.quote, to: lines.find((l) => l.claimId === claim.id && l.to)?.to ?? f.value, says: { value: row.display, typed: row.value } },
        });
      }
    }
  }
  return found;
}

export async function checkPages(ctx: Context, deadline: number): Promise<void> {
  const saved = await ctx.read();
  const link = saved.room.link;
  if (!link) throw new Refusal('Add the link of your event page first');
  const report = await readPages(ctx, link, saved.room.check?.id, deadline);
  if (report.status !== 'done') throw new Refusal(`${report.error ?? 'We could not read the pages'}. Your facts are unchanged`);
  const questions = await tie(ctx, saved, report);
  // Where one page already says it right, the wrong lines get a whole corrected sentence in their own style.
  const choices = Object.fromEntries(
    saved.room.facts.flatMap((f) => {
      const q = f.state === 'set' ? report.questions.find((q) => q.id === questions[f.id]) : undefined;
      const row = q ? q.rows.findIndex((r) => agrees({ value: r.display, typed: r.value }, f)) : -1;
      return q && row >= 0 && q.rows.length > 1 ? [[q.id, row]] : [];
    }),
  );
  const lines = Object.keys(choices).length ? await fixes(report, choices, ctx.model).catch(() => []) : [];

  const cards = await ctx.save(({ room, own }) => {
    own.questions = questions;
    room.check = summary(report);
    // Pages the organiser named by hand keep their place.
    const pages = pageChannels(report);
    room.channels = [...room.channels.filter((c) => c.kind !== 'page' || !c.address || !pages.some((p) => p.url === c.url || p.id === c.id)), ...pages];
    for (const f of room.facts) {
      const q = report.questions.find((q) => q.id === questions[f.id]);
      if (q && f.state === 'open' && !f.value) f.options = factFrom(report, { ...q, state: 'disagree' }).options!;
    }
    const found = wrongPages(report, room.facts, questions, lines);
    /** Its own words say what the organiser decided. A page we could not read, or that lost the line, proves nothing. */
    const right = (channelId: string, factId: string): boolean => {
      const f = room.facts.find((f) => f.id === factId);
      const q = report.questions.find((q) => q.id === questions[factId]);
      const from = (id: string): boolean => {
        const source = report.sources.find((s) => s.id === report.claims.find((c) => c.id === id)?.sourceId);
        return source?.status === 'read' && `page-${source.id}` === channelId;
      };
      const rows = q?.rows.filter((r) => r.claimIds.some(from)) ?? [];
      return !!f && rows.length > 0 && rows.every((r) => agrees({ value: r.display, typed: r.value }, f));
    };
    const same = (a: Card, b: Card): boolean => a.fix?.channelId === b.fix?.channelId && a.fix?.factId === b.fix?.factId;
    for (const c of room.cards.filter((c) => c.kind === 'page' && c.state === 'open')) {
      if (found.some((f) => same(f, c) && f.fix!.from === c.fix!.from)) continue;
      const still = found.some((f) => same(f, c));
      if (!still && !right(c.fix!.channelId, c.fix!.factId)) continue;
      Object.assign(c, { state: 'done', doneAt: now(), by: 'Ducks', why: still ? 'The page changed, see the newer card' : 'We read the page again. It is right now' });
      if (!still) room.counts.corrected++;
    }
    const planned = (f: Card): boolean => room.plans.some((p) => p.state === 'partly' && p.steps.some((s) => s.state === 'ready' && s.channelId === f.fix!.channelId && s.factId === f.fix!.factId));
    const fresh = found.filter((f) => !planned(f) && !room.cards.some((c) => c.kind === 'page' && c.state === 'open' && same(f, c)));
    // Steps in a plan for a page that is right now are finished as well.
    for (const p of room.plans) {
      if (p.state !== 'partly') continue;
      for (const s of p.steps) {
        const page = room.channels.find((c) => c.id === s.channelId && c.kind === 'page');
        if (page && s.kind === 'hand' && s.state === 'ready' && s.factId && right(page.id, s.factId)) Object.assign(s, { state: 'done', note: 'We read the page again. It is right now' });
      }
      if (p.steps.every((s) => s.state === 'done' || s.state === 'skipped')) p.state = 'done';
    }
    room.cards.push(...fresh);
    return fresh;
  });
  for (const card of cards) ctx.emit({ type: 'card', card } satisfies RoomEvent);
}

export { lastReport };
