import type { Question, Report } from '../shared/types.js';

/** Calendar and Atom feeds. A calendar app asks for the feed again by itself, so dates follow the organiser. */

const esc = (s: string): string => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Lines longer than 75 bytes must be folded. */
function fold(line: string): string {
  const out: string[] = [];
  let now = '';
  let size = 0;
  for (const c of line) {
    const n = Buffer.byteLength(c);
    if (size + n > (out.length ? 74 : 75)) {
      out.push(now);
      now = '';
      size = 0;
    }
    now += c;
    size += n;
  }
  out.push(now);
  return out.join('\r\n ');
}

const stamp = (iso: string): string => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, '');

interface Entry {
  question: Question;
  iso: string;
  allDay: boolean;
  display: string;
}

/** The date to live by: the picked answer, or the earliest one while nobody has settled it. */
export function dates(report: Report): Entry[] {
  const out: Entry[] = [];
  for (const question of report.questions) {
    const rows = question.rows.filter((r) => r.value.kind === 'instant');
    if (rows.length === 0) continue;
    const when = (i: number): number => {
      const v = rows[i]!.value;
      return v.kind === 'instant' ? Date.parse(v.precision === 'day' ? `${v.iso}T00:00:00Z` : v.iso) : 0;
    };
    const picked = question.pick !== undefined ? question.rows[question.pick] : undefined;
    // "Within 7 days" is the answer, but it is no date. Another date beside it means something else.
    if (picked && picked.value.kind !== 'instant') continue;
    const row = picked ? picked : rows.reduce((a, _, i) => (when(i) < when(rows.indexOf(a)) ? rows[i]! : a), rows[0]!);
    if (row.value.kind !== 'instant') continue;
    out.push({ question, iso: row.value.iso, allDay: row.value.precision === 'day' || !!row.value.zoneAssumed, display: row.display });
  }
  return out;
}

export function calendar(report: Report, home: string): string {
  const link = `${home}/r/${report.id}`;
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ducks in a Row//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(report.subject.title)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
  ];
  for (const e of dates(report)) {
    const open = e.question.state === 'disagree' && e.question.confidence === 'unsettled';
    const others = e.question.rows.filter((r) => r.display !== e.display).map((r) => r.display);
    const about = [
      e.question.label,
      e.question.state === 'disagree' ? `${open ? 'The sources disagree. This is the earliest date.' : 'The sources disagree. This is the likely date.'} Also stated: ${others.join('; ')}` : '',
      `Quotes and links: ${link}`,
    ].filter(Boolean);
    const day = e.iso.slice(0, 10).replace(/-/g, '');
    const next = new Date(Date.parse(`${e.iso.slice(0, 10)}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10).replace(/-/g, '');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${report.id}-${e.question.id}@ducks-in-a-row`,
      `DTSTAMP:${stamp(report.checkedAt ?? report.createdAt)}`,
      `SEQUENCE:${report.changes.filter((c) => c.questionId === e.question.id).length}`,
      ...(e.allDay ? [`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${next}`] : [`DTSTART:${stamp(e.iso)}`]),
      `SUMMARY:${esc(`${open ? 'Check: ' : ''}${report.subject.title}, ${e.question.label.replace(/\?$/, '')}`)}`,
      `DESCRIPTION:${esc(about.join('\n'))}`,
      `URL:${link}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT3H', `DESCRIPTION:${esc(report.subject.title)}`, 'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

export const xml = (s: string): string =>
  s.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function atom(report: Report, home: string): string {
  const link = `${home}/r/${report.id}`;
  const name = (id: string): string => report.sources.find((s) => s.id === id)?.title ?? 'A page';
  const entries = [...report.changes].reverse().map(
    (c, i) => `<entry><id>${link}#${report.changes.length - i}</id><title>${xml(`${c.label} ${c.from} is now ${c.to}`)}</title><updated>${c.at}</updated><link href="${link}"/><summary>${xml(`${name(c.sourceId)} changed from “${c.from}” to “${c.to}”.`)}</summary></entry>`,
  );
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><id>${link}</id><title>${xml(report.subject.title)}</title><updated>${report.changes.at(-1)?.at ?? report.createdAt}</updated><link href="${link}"/><link rel="self" href="${home}/api/feed?id=${report.id}"/><author><name>Ducks in a Row</name></author>
${entries.join('\n')}
</feed>`;
}
