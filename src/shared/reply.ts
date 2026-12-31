import type { Question, Report, Row, Source } from './types.js';

/** Somebody asks in a group chat which answer is right. These are the words to paste. */

export const topicOf = (q: Question): string => q.topic || q.label;
export const short = (s: string): string => s.replace(/:00 (?=[ap]m)/gi, ' ');
export const answer = (q: Question): Row | undefined => (q.confidence === 'unsettled' || q.pick == null ? undefined : q.rows[q.pick]);

const LONG = 140;
const list = (items: string[]): string => (items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

export function reply(report: Report, q: Question, link: string, name: (s: Source) => string = (s) => s.title): string {
  const from = (row: Row): Source[] => {
    const ids = new Set(report.claims.filter((c) => row.claimIds.includes(c.id)).map((c) => c.sourceId));
    return report.sources.filter((s) => ids.has(s.id) && s.status !== 'unused');
  };
  const says = (row: Row): string => `${short(row.display)} (${list(from(row).map(name))})`;
  const pick = answer(q);
  if (!pick) return [`${q.label} Nobody has settled this yet.`, ...q.rows.map((r) => `• ${says(r)}`), q.safe ? `Until then: ${q.safe}` : '', `Exact words: ${link}`].filter(Boolean).join('\n');
  // The organiser's own words weigh most in a chat, so quote them when there are any.
  const said = report.claims.filter((c) => pick.claimIds.includes(c.id));
  const owned = (id: string): Source | undefined => report.sources.find((s) => s.id === id);
  const exact = said.filter((c) => c.display === pick.display);
  const best = [...exact, ...said].find((c) => owned(c.sourceId)?.owner === 'organiser') ?? exact[0] ?? said[0];
  const page = best && owned(best.sourceId);
  const quote = best?.quote.replace(/\s+/g, ' ').trim() ?? '';
  const old = q.rows.filter((r) => r !== pick);
  return [
    `${topicOf(q)}: ${short(pick.display)}${q.confidence === 'likely' ? ' (most likely)' : ''}`,
    page && quote && quote.length <= LONG ? `${name(page)}: “${quote}”` : '',
    old.length ? `You may also see ${list(old.map(says))}.` : '',
    `Exact words: ${link}`,
  ].filter(Boolean).join('\n');
}
