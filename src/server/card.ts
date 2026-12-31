import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ImageResponse } from '@vercel/og';
import type { EventPage } from '../shared/room.js';
import type { Question, Report, Row, Source } from '../shared/types.js';
import { answer, short, topicOf } from '../shared/reply.js';
import { xml } from './feeds.js';

// The rupee sign and accents live in the Ext fonts.
const TEXT = 'DM Sans, DM Sans Ext';
const TITLE = `Fredoka, Fredoka Ext, ${TEXT}`;

/** What a chat app shows when somebody pastes the link of a report: the answer, before anybody opens it. */

const files = join(process.cwd(), 'card');
const font = (name: string, file: string) => ({ name, data: readFileSync(join(files, `${file}.ttf`)), weight: 600 as const, style: 'normal' as const });
let kit: { fonts: ReturnType<typeof font>[]; ducks: Record<string, string> } | undefined;
const tools = (): NonNullable<typeof kit> =>
  (kit ??= {
    fonts: [font('Fredoka', 'fredoka-latin'), font('Fredoka Ext', 'fredoka-latin-ext'), font('DM Sans', 'dm-sans-latin'), font('DM Sans Ext', 'dm-sans-latin-ext')],
    ducks: JSON.parse(readFileSync(join(files, 'ducks.json'), 'utf8')) as Record<string, string>,
  });

const first = (report: Report): Question | undefined => report.questions.find((q) => q.state === 'disagree');
const cut = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);
const pages = (report: Report): number => report.sources.filter((s) => s.status === 'read' || s.status === 'cached').length;

function count(report: Report): string {
  const n = report.questions.filter((q) => q.state === 'disagree').length;
  const of = pages(report);
  if (of < 2) return 'One page so far';
  return n ? `${n} ${n === 1 ? 'answer differs' : 'answers differ'} across ${of} pages` : `${of} pages compared`;
}

export function words(report: Report): { title: string; about: string } {
  const q = first(report);
  if (!q) {
    const clear = pages(report) > 1 && !report.questions.some((x) => x.state === 'unclear') && report.questions.some((x) => x.state === 'agree');
    return { title: `${report.subject.title}: ${clear ? 'all in a row' : 'what the pages say'}`, about: `${count(report)}. See the exact words.` };
  }
  const pick = answer(q);
  const title = pick ? `${topicOf(q)}: ${short(pick.display)}` : `${topicOf(q)}: not settled yet`;
  const others = q.rows.filter((r) => r !== pick).map((r) => short(r.display)).join(', ');
  return { title: `${report.subject.title} · ${title}`, about: `${pick ? 'Some pages still say' : 'The pages say'} ${others}. ${count(report)}. See the exact words.` };
}

const head = (title: string, about: string, at: string, image: string, open: string): string => {
  const tag = (name: string, value: string): string => `<meta ${name.startsWith('og:') ? 'property' : 'name'}="${name}" content="${xml(value)}"/>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"/><title>${xml(title)}</title>
${[
    tag('description', about), tag('og:type', 'website'), tag('og:site_name', 'Ducks in a Row'), tag('og:url', at), tag('og:title', title), tag('og:description', about),
    tag('og:image', image), tag('og:image:width', '1200'), tag('og:image:height', '630'), tag('og:image:alt', title), tag('twitter:card', 'summary_large_image'), tag('theme-color', '#58c3e4'),
  ].join('\n')}
</head><body><h1>${xml(title)}</h1><p>${xml(about)}</p><a href="${xml(at)}">${open}</a></body></html>`;
};

const PLAIN = { title: 'Ducks in a Row', about: 'One duck per source. See which answers match and what to do when they differ.' };

export function preview(report: Report | undefined, home: string): string {
  const { title, about } = report ? words(report) : PLAIN;
  const at = report ? `${home}/r/${report.id}` : home;
  const image = report ? `${home}/api/card?id=${report.id}&v=${Date.parse(report.checkedAt ?? report.createdAt)}` : `${home}/og.png`;
  return head(title, about, at, image, 'Open the report');
}

export function eventPreview(page: EventPage | undefined, home: string): string {
  if (!page) return preview(undefined, home);
  const known = page.facts.filter((f) => f.value).slice(0, 4).map((f) => `${f.topic}: ${f.value}`).join('. ');
  return head(page.title, known || page.about || PLAIN.about, `${home}/e/${page.id}`, `${home}/api/event/card?id=${page.id}&v=${Date.parse(page.updatedAt)}`, 'Open the event');
}

type ReactElement = ConstructorParameters<typeof ImageResponse>[0];
type Node = ReactElement | string | false | undefined;
const el = (type: string, style: Record<string, unknown>, children?: Node | Node[], more: Record<string, unknown> = {}): ReactElement =>
  ({ type, key: null, props: { style: type === 'div' ? { display: 'flex', ...style } : style, ...(children !== undefined && { children }), ...more } }) as unknown as ReactElement;

const duckOf = (s: Source): string => (s.kind === 'site' && s.owner === 'third-party' ? 'visitor' : s.kind);

function flock(report: Report, row: Row, size: number): ReactElement[] {
  const said = new Set(row.claimIds);
  const ids = new Set(report.claims.filter((c) => said.has(c.id)).map((c) => c.sourceId));
  const { ducks } = tools();
  return report.sources.filter((s) => ids.has(s.id)).slice(0, 4).map((s) =>
    el('img', { marginLeft: 10 }, undefined, { width: size, height: Math.round(size * 0.773), src: `data:image/svg+xml;base64,${Buffer.from(ducks[duckOf(s)] ?? ducks.site!).toString('base64')}` }));
}

const MARK = { settled: ['#c9f2d2', '#14532f'], likely: ['#fff0af', '#594111'], unsettled: ['#ffe6d6', '#8a3412'] } as const;

export function card(report: Report): Response {
  const q = first(report) ?? report.questions.find((x) => x.state === 'agree') ?? report.questions[0];
  const pick = q && (q.state === 'disagree' ? answer(q) : q.rows[0]);
  const state = q?.state === 'disagree' ? (pick ? q.confidence : 'unsettled') : undefined;
  const main = !q ? 'Nothing to compare yet' : pick ? short(pick.display) : 'Not settled yet';
  const rows = q ? (q.state === 'disagree' ? [...(pick ? [pick] : []), ...q.rows.filter((r) => r !== pick)] : q.rows.slice(0, 1)).slice(0, 3) : [];
  const size = main.length > 34 ? 50 : main.length > 24 ? 62 : 80;
  const tree = el('div', { width: 1200, height: 630, flexDirection: 'column', backgroundImage: 'linear-gradient(#aee4ff, #e6f9ff)', color: '#103552', fontFamily: TEXT }, [
    el('div', { padding: '40px 60px 0', justifyContent: 'space-between', alignItems: 'center', fontSize: 32 }, [
      el('div', { fontFamily: TITLE, fontSize: 38 }, cut(report.subject.title, 40)),
      el('div', { color: '#145586' }, count(report)),
    ]),
    el('div', { padding: '22px 60px 0', fontSize: 34, color: '#2f566d' }, q ? cut(q.label, 62) : ''),
    el('div', { padding: '2px 60px 0', alignItems: 'center', justifyContent: 'space-between' }, [
      el('div', { fontFamily: TITLE, fontSize: size, lineHeight: 1.15, maxWidth: 850 }, cut(main, 70)),
      state && el('div', { background: MARK[state][0], color: MARK[state][1], borderRadius: 40, padding: '10px 28px', fontSize: 34 }, state),
    ]),
    el('div', { flexDirection: 'column', marginTop: 'auto', background: '#58c3e4', padding: '6px 60px 14px' }, rows.map((r, i) =>
      el('div', { height: 92, alignItems: 'center', justifyContent: 'space-between', borderTop: i ? '3px solid #d9f5ff' : 'none' }, [
        el('div', { fontSize: 32 }, cut(short(r.display), 44)),
        el('div', { alignItems: 'flex-end' }, flock(report, r, 104)),
      ]))),
    el('div', { background: '#103552', color: '#fff', padding: '14px 60px', justifyContent: 'space-between', fontSize: 26 }, [
      el('div', {}, 'Each duck is a page. Same answer, same row.'), el('div', { fontFamily: TITLE }, 'Ducks in a Row'),
    ]),
  ]);
  return new ImageResponse(tree, { width: 1200, height: 630, fonts: tools().fonts, headers: { 'cache-control': 'public, max-age=300, s-maxage=3600' } });
}

/** The card of an event: its name and the facts people ask for, as they are now. */
export function eventCard(page: EventPage): Response {
  const facts = page.facts.filter((f) => f.value).slice(0, 4);
  const size = page.title.length > 34 ? 52 : page.title.length > 15 ? 76 : 96;
  const duck = (kind: string, width: number): ReactElement => el('img', {}, undefined, { width, height: Math.round(width * 0.773), src: `data:image/svg+xml;base64,${Buffer.from(tools().ducks[kind] ?? tools().ducks.site!).toString('base64')}` });
  const tree = el('div', { width: 1200, height: 630, flexDirection: 'column', backgroundImage: 'linear-gradient(#aee4ff, #e6f9ff)', color: '#103552', fontFamily: TEXT }, [
    el('div', { padding: '48px 60px 0', justifyContent: 'space-between', alignItems: 'flex-start' }, [
      el('div', { fontFamily: TITLE, fontSize: size, lineHeight: 1.1, maxWidth: 880 }, cut(page.title, 60)),
      duck('site', 150),
    ]),
    el('div', { flexDirection: 'column', marginTop: 'auto', background: '#58c3e4', padding: '10px 60px 18px' }, facts.length
      ? facts.map((f, i) => el('div', { height: 78, alignItems: 'center', borderTop: i ? '3px solid #d9f5ff' : 'none' }, [
          el('div', { width: 300, fontSize: 30, color: '#0c3a56' }, cut(f.topic, 20)),
          el('div', { fontSize: 36 }, cut(f.value, 44)),
        ]))
      : [el('div', { height: 90, alignItems: 'center', fontSize: 36 }, 'Dates and rules will be here soon')]),
    el('div', { background: '#103552', color: '#fff', padding: '14px 60px', justifyContent: 'space-between', fontSize: 26 }, [
      el('div', {}, 'The dates and rules as they are right now'), el('div', { fontFamily: TITLE }, 'Ducks in a Row'),
    ]),
  ]);
  return new ImageResponse(tree, { width: 1200, height: 630, fonts: tools().fonts, headers: { 'cache-control': 'public, max-age=60, s-maxage=300' } });
}
