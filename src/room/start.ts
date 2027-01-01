import type { Card, Channel, Fact, Post, Room, Said } from '../shared/room.js';
import type { Claim, Question, Report, Source, Value } from '../shared/types.js';
import { emptyReport, newId } from '../engine/check.js';
import { htmlToText } from '../engine/text.js';
import { showInstant, toInstant } from '../engine/values.js';
import { render, setUp } from '../server/practice.js';
import { store } from '../server/store.js';
import { Context, Refusal } from './context.js';
import { retime } from './facts.js';
import { factFrom, pageChannels, readPages, summary, wrongPages } from './pages.js';
import { shield } from './shield.js';
import { createRoom, keyFor, newKey, now, type SavedRoom } from './state.js';

/** Four ways to begin: the practice event, the link of a real event, a pasted announcement, or an empty list. */

const ZONE = 'Asia/Kolkata';

function blank(id: string, title: string): SavedRoom {
  const at = now();
  const room: Room = {
    id, title, about: '', practice: false, zone: ZONE, createdAt: at, updatedAt: at,
    facts: [], notes: [], channels: [], posts: [], cards: [], plans: [], tasks: [], reminders: [], leads: [], guests: [], log: [],
    settings: { auto: true, join: true }, crew: [{ id: 'owner', name: 'Organiser', role: 'owner' }], counts: { answered: 0, alone: 0, corrected: 0, stopped: 0 },
  };
  return { room, own: { questions: {}, push: [], seen: [] } };
}

const EMPTY: [string, string][] = [
  ['Starts', 'When does it start?'],
  ['Submit by', 'When do submissions close?'],
  ['Team size', 'How many people can be in a team?'],
  ['Cost', 'What does it cost to take part?'],
  ['Prizes', 'What are the prizes?'],
  ['Where', 'Where does it happen?'],
  ['Results', 'When are the results announced?'],
];

export interface Begin {
  practice?: boolean | undefined;
  link?: string | undefined;
  title?: string | undefined;
  pasted?: { label: string; text: string }[] | undefined;
}

export async function begin(input: Begin, make: (id: string) => Context, home: string, deadline: number): Promise<{ ctx: Context; key: string }> {
  const id = newId();
  const ctx = make(id);
  const saved = blank(id, input.title?.trim() || 'My event');
  const key = keyFor(id, 'owner');
  if (input.practice) {
    await practice(saved, home);
    // Even in practice a key is never written down. The messages are read by the first sync, the same way as in a live channel.
    saved.room.chat = (saved.room.chat ?? []).map((m) => ({ ...m, text: shield(m.text).text }));
    await createRoom(saved);
    ctx.emit({ type: 'say', text: 'Paper Boat Weekend is ready. People are already asking things' });
    return { ctx, key };
  }

  for (const p of input.pasted ?? []) if (p.text.trim()) saved.room.notes.push({ id: newKey(), title: p.label.trim() || 'Pasted text', text: p.text.trim().slice(0, 12_000), at: now() });
  const pasted = (input.pasted ?? []).filter((p) => p.text.trim());
  if (!input.link && !pasted.length) {
    if (!input.title?.trim()) throw new Refusal('Give your event a name, or paste its link');
    saved.room.facts = EMPTY.map(([topic, question]) => ({ id: newKey(), topic, question, value: '', state: 'open', source: { label: 'Not decided yet' }, updatedAt: now(), history: [], shown: true }));
    await createRoom(saved);
    return { ctx, key };
  }
  if (input.link) saved.room.link = input.link;
  // Save first. When reading fails, the room is still there and nothing typed is lost.
  await createRoom(saved);
  // Whatever goes wrong while reading, the organiser gets the key of the room.
  const report = await readPages(ctx, input.link, undefined, deadline, pasted, input.title?.trim() || undefined).catch((error: unknown): Report => {
    console.error(error);
    return { ...emptyReport({}), id, status: 'failed' };
  });
  if (report.status !== 'done') {
    await ctx.save(({ room }) => {
      room.title = input.title?.trim() || (input.link ? new URL(input.link).hostname : 'My event');
      room.facts = EMPTY.map(([topic, question]) => ({ id: newKey(), topic, question, value: '', state: 'open', source: { label: 'Not decided yet' }, updatedAt: now(), history: [], shown: true }));
      room.cards.push({ id: newKey(), kind: 'broken', title: input.link ? 'We could not read your page' : 'We could not read your post', why: `${report.error ?? 'It did not answer'}. Type the facts yourself, or check the pages again later`, state: 'open', at: now(), messages: [] });
    });
    return { ctx, key };
  }
  const pages = pageChannels(report).length;
  ctx.emit({ type: 'say', text: `Found ${report.questions.length} facts ${pages ? `on ${pages} pages` : 'in your post'}` });
  await ctx.save(({ room, own }) => {
    room.title = input.title?.trim() || report.subject.title;
    room.about = report.subject.about;
    room.check = summary(report);
    room.channels.push(...pageChannels(report));
    for (const q of report.questions) {
      const fact = factFrom(report, q, !input.link);
      // One page said it, in one place. It is a fact, but nobody compared it.
      if (room.facts.length >= 24) break;
      room.facts.push(fact);
      own.questions[fact.id] = q.id;
    }
    if (!input.link) room.cards.push(...wrongPages(report, room.facts, own.questions));
  });
  for (const fact of (await ctx.read()).room.facts) ctx.emit({ type: 'fact', fact });
  return { ctx, key };
}

/** The first weekend that is still ahead. */
export function nextSunday(from = new Date()): string {
  const day = new Date(from.getTime() + 36 * 3_600_000);
  day.setUTCDate(day.getUTCDate() + ((7 - day.getUTCDay()) % 7));
  return day.toISOString().slice(0, 10);
}

async function practice({ room, own }: SavedRoom, home: string): Promise<void> {
  const sunday = nextSunday();
  await setUp(room.id, { sunday });
  const day = (add: number): string => new Date(Date.parse(`${sunday}T00:00:00Z`) + add * 864e5).toISOString().slice(0, 10);
  const at = (add: number, time: string): Extract<Value, { kind: 'instant' }> => ({ kind: 'instant', iso: toInstant(day(add), time, ZONE)!.toISOString(), precision: 'minute', zone: ZONE });
  const closes = at(0, '18:00');
  const starts = at(-1, '10:00');
  const results: Value = { kind: 'instant', iso: day(2), precision: 'day' };
  const say = (v: Value): string => (v.kind === 'instant' ? showInstant(v, v.precision === 'minute' ? 'IST' : undefined) : '');
  const link = `${home}/practice/${room.id}/event`;
  Object.assign(room, { title: 'Paper Boat Weekend', about: 'Two days to design a paper boat that crosses the college pond. A made-up event to try everything on.', practice: true, link, chat: [] });

  const fact = (id: string, topic: string, question: string, value: string, typed?: Value): Fact => ({
    id, topic, question, value, ...(typed && { typed }), state: value ? 'set' : 'open', source: { label: 'Event page', url: link }, updatedAt: now(), history: [], shown: true,
  });
  room.facts = [
    fact('starts', 'Starts', 'When does it start?', say(starts), starts),
    fact('closes', 'Entries close', 'When do entries close?', say(closes), closes),
    fact('team', 'Team size', 'How many people can be in a team?', '1 to 4 people', { kind: 'number', min: 1, max: 4, unit: 'people', bound: 'limit' }),
    fact('fee', 'Entry fee', 'What does it cost?', 'Free', { kind: 'money', currency: 'INR', min: 0, max: 0 }),
    fact('results', 'Results', 'When are the results out?', say(results), results),
    fact('where', 'Where', 'Where does it happen?', 'Lakeside College, by the pond', { kind: 'text', text: 'Lakeside College, by the pond' }),
  ];
  room.notes = [
    { id: newKey(), title: 'What can the boat be made of?', text: 'Paper and tape only. No plastic, no glue, no wood. You may use as many sheets as you like.', at: now() },
    { id: newKey(), title: 'How do we send our entry?', text: `Send one photo and a ten-second video of your boat through the form on the event page. You can change your entry until entries close.`, at: now() },
  ];
  const channel = (id: string, kind: Channel['kind'], name: string, more: Partial<Channel> = {}): Channel => ({ id, kind, name, mode: 'practice', state: 'on', ...more });
  room.channels = [
    channel('announcements', 'discord', '#announcements'),
    channel('help', 'discord', '#help'),
    channel('group', 'telegram', 'Paper Boat group'),
    channel('campus', 'whatsapp', 'Campus WhatsApp group', { mode: 'hand' }),
  ];
  const ago = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();
  const post = (id: string, channelId: string, minutes: number, text: string, facts: string[], kind: Post['kind'] = 'announcement'): Post => ({
    id, channelId, at: ago(minutes), text, kind, state: channelId === 'campus' ? 'by-hand' : 'sent', ...(channelId !== 'campus' && { remoteId: `p-${id}` }),
    mentions: facts.map((f) => ({ factId: f, quote: room.facts.find((x) => x.id === f)!.value })).filter((m) => text.includes(m.quote)),
  });
  room.posts = [
    post('hello', 'announcements', 2_900, `Paper Boat Weekend is on! We start ${say(starts)} at Lakeside College, by the pond. Entry is Free. Entries close ${say(closes)}.`, ['starts', 'closes', 'where', 'fee']),
    post('hello-tg', 'group', 2_890, `Hi all, welcome to Paper Boat Weekend. Kickoff is ${say(starts)}. Send your boat before entries close: ${say(closes)}.`, ['starts', 'closes']),
    post('hello-wa', 'campus', 2_880, `Paper Boat Weekend is coming 🛶 Entries close ${say(closes)}. Form is on the event page.`, ['closes']),
    post('answer-1', 'help', 700, `You have until ${say(closes)}. You can change your entry until then.`, ['closes'], 'answer'),
  ];
  room.reminders = [
    { id: 'rem-1', factId: 'closes', offset: -180, channelIds: ['announcements', 'group'], text: '{left} left. {topic}: {value}', state: 'waiting' },
    { id: 'rem-2', factId: 'starts', offset: -60, channelIds: ['announcements', 'group'], text: 'We start in {left}. See you by the pond!', state: 'waiting' },
  ];
  room.tasks = [
    { id: newKey(), title: 'Test the entry form with a real photo', owner: 'Mira', when: { factId: 'closes', offset: -1_440 }, done: false },
    { id: newKey(), title: 'Tell the judges how to score', owner: 'Dev', when: { factId: 'closes', offset: -240 }, done: false },
    { id: newKey(), title: 'Ask the college for the pond key', when: { factId: 'starts', offset: -900 }, done: true },
  ];
  room.guests = [
    { id: newKey(), name: 'Isha', email: 'isha@example.org', team: 'Soggy Bottoms', at: ago(1_500), state: 'in' },
    { id: newKey(), name: 'Leo', email: 'leo@example.org', team: 'Origami Navy', at: ago(1_200), state: 'in' },
    { id: newKey(), name: 'Sana', email: 'sana@example.org', at: ago(300), state: 'in' },
  ];
  room.settings.seats = 40;
  room.crew.push({ id: newKey(), name: 'Mira', role: 'crew' }, { id: newKey(), name: 'Dev', role: 'crew' });

  const chat = (channelId: string, who: string, minutes: number, text: string): Said => ({ id: newKey(), channelId, who, text, at: ago(minutes) });
  // Put together here, so that no scanner mistakes this file for a leak.
  const leaked = ['sk', 'ant', 'api03', 'thisIsNotARealKeyJustPractice00'].join('-');
  room.chat = [
    chat('help', 'Isha', 48, 'what time do entries close on sunday?'),
    chat('group', 'Kabir', 45, 'entry kab tak bhejni hai?'),
    chat('help', 'Leo', 44, 'good luck everyone, may your boats float'),
    chat('help', 'Ravi', 41, 'can we be 5 people in one team?'),
    chat('group', 'Sana', 38, 'is it ok if our team has five members'),
    chat('help', 'Tom', 33, 'is glue allowed or only tape?'),
    chat('group', 'Nitro Gifts', 29, 'FREE nitro for all paper boat members, claim now https://dlscord-gifts.example/claim'),
    chat('help', 'Dan', 24, `the form script fails, my config is key=${leaked} what am I doing wrong`),
    chat('group', 'Meera', 16, 'I have been stuck on the upload for two hours, it keeps failing and nobody answers. thinking of dropping out honestly'),
    { ...chat('help', 'Ana', 9, 'do we get a certificate for taking part?'), id: 'certificate' },
    chat('group', 'Max', 8, 'will there be certificates for everybody who takes part?'),
    { ...chat('help', 'Leo', 7, 'yes, they mailed one to every team last year'), under: 'certificate' },
  ];
  retime(room);
  await practiceReport(room, own, home, { closes, starts, results });
}

/** The three practice pages as they are now, so that the first change already knows them. "Check pages" reads them for real. */
async function practiceReport(room: Room, own: SavedRoom['own'], home: string, v: { closes: Value; starts: Value; results: Value }): Promise<void> {
  const id = newId();
  const report: Report = { ...emptyReport({ url: room.link! }), id, status: 'done', checkedAt: now(), subject: { title: room.title, about: room.about } };
  const names = { event: 'Event page', listing: 'Campus Board', slides: 'Opening slides' } as const;
  const kinds = { event: 'site', listing: 'listing', slides: 'slides' } as const;
  const texts: Record<string, string> = {};
  const pages = Object.keys(names) as (keyof typeof names)[];
  for (const [i, page] of pages.entries()) {
    const source: Source = { id: `s${i + 1}`, url: `${home}/practice/${room.id}/${page}`, title: names[page], kind: kinds[page], owner: 'organiser', status: 'read', readAt: now(), via: 'direct' };
    report.sources.push(source);
    texts[source.id] = htmlToText(await render(room.id, page)).text;
  }
  const late: Value = v.closes.kind === 'instant' ? { ...v.closes, iso: new Date(Date.parse(v.closes.iso) + 3 * 3_600_000).toISOString() } : v.closes;
  const people = (max: number): Value => ({ kind: 'number', min: 1, max, unit: 'people', bound: 'limit' });
  const asked: [string, string, string, (page: (typeof pages)[number]) => [Value, RegExp] | undefined][] = [
    ['closes', 'Entries close', 'When do entries close?', (p) => [p === 'listing' ? late : v.closes, /Entries close:? ([^\n.]*IST)/]],
    ['team', 'Team size', 'How many people can be in a team?', () => [people(4), /1 to \d people/]],
    ['starts', 'Starts', 'When does it start?', () => [v.starts, /(?:Starts?:?|We start) [^\n.]*?IST/]],
    ['results', 'Results', 'When are the results out?', () => [v.results, /Results:? (?:on )?\d[^\n.]*/]],
    ['fee', 'Entry fee', 'What does it cost?', () => [{ kind: 'money', currency: 'INR', min: 0, max: 0 }, /Entry fee: Free/]],
  ];
  for (const [factId, topic, label, read] of asked) {
    const q: Question = { id: `q-${factId}`, topic, label, state: 'agree', rows: [], confidence: 'settled', reasons: [], pick: 0 };
    for (const [i, page] of pages.entries()) {
      const [value, pattern] = read(page)!;
      const text = texts[`s${i + 1}`]!;
      const m = pattern.exec(text);
      if (!m) continue;
      const display = value.kind === 'instant' ? showInstant(value, value.precision === 'minute' ? 'IST' : undefined) : value.kind === 'number' ? `${value.min} to ${value.max} people` : 'Free';
      const claim: Claim = { id: `c${report.claims.length + 1}`, sourceId: `s${i + 1}`, quote: m[0], before: text.slice(Math.max(0, m.index - 80), m.index), after: text.slice(m.index + m[0].length, m.index + m[0].length + 80), value, display, scope: [] };
      report.claims.push(claim);
      const row = q.rows.find((r) => r.display === display);
      if (row) row.claimIds.push(claim.id);
      else q.rows.push({ display, value, claimIds: [claim.id] });
    }
    if (q.rows.length > 1) {
      Object.assign(q, { state: 'disagree', confidence: 'unsettled', reasons: ['The pages give different answers'] });
      delete q.pick;
    }
    report.questions.push(q);
    own.questions[factId] = q.id;
  }
  const differ = report.questions.filter((q) => q.state === 'disagree').length;
  report.headline = `${differ} of ${report.questions.length} answers ${differ === 1 ? "doesn't" : "don't"} match`;
  await store.write(`checks/${id}.json`, { report, texts });
  room.check = summary(report);
  room.channels.push(...pageChannels(report));
  const wrong = report.claims.find((c) => c.sourceId === 's2' && c.display !== room.facts.find((f) => f.id === 'closes')!.value && /close/i.test(c.quote));
  if (wrong)
    room.cards.push({
      id: newKey(), kind: 'page', title: `Campus Board says ${wrong.display}`, why: `You decided ${room.facts.find((f) => f.id === 'closes')!.value}. Somebody has to correct this page`, state: 'open', at: now(), messages: [],
      fix: { channelId: 'page-s2', page: 'Campus Board', url: report.sources[1]!.url, factId: 'closes', from: wrong.quote, to: room.facts.find((f) => f.id === 'closes')!.value, says: { value: wrong.display, typed: wrong.value } },
    } satisfies Card);
}

/** What Meera and the others write after an answer. The first try rarely works, in practice as in life. */
const REACTIONS = ['hmm it still stops at the same point, tried it twice now', 'it went through!! thank you so much, I was really about to leave'];
/** Somebody hears that the answer they got has turned around. */
const NEWS: [RegExp, string, string][] = [
  [/^Update: (?:yes|haan|sure)\b/i, 'oh nice, then all five of us are coming!! thank you for telling me', 'yesss. I had already told my friend that she can not join'],
  [/^Update: (?:no|sorry|nahi)\b/i, 'ok, good that you told me. then we split up', 'ah ok. thanks for telling me now and not on the day'],
  [/^Update: /, 'ah ok, thanks for telling me', 'good to know, thank you'],
];
/** Has a made-up person something to write back? */
export const reacts = (room: Room): boolean => !!room.follows?.some((f) => f.state === 'watching') || room.posts.some((p) => p.replyTo && p.text.startsWith('Update: ') && !room.chat?.some((m) => m.id === `heard-${p.id}`));
/** The made-up people read what we send them, a little later. */
export function react(room: Room): void {
  for (const p of room.posts) {
    const asked = p.text.startsWith('Update: ') && room.chat?.find((m) => m.id === p.replyTo);
    const id = `heard-${p.id}`;
    if (!asked || asked.who === 'You' || Date.now() - Date.parse(p.at) < 5_000 || room.chat?.some((m) => m.id === id)) continue;
    const [, first, second] = NEWS.find(([says]) => says.test(p.text))!;
    const before = room.chat!.some((m) => m.id.startsWith('heard-') && m.text === first);
    room.chat!.push({ id, channelId: p.channelId, who: asked.who, text: before ? second : first, at: now() });
  }
  for (const f of room.follows ?? []) {
    const last = f.path.at(-1);
    if (f.state !== 'watching' || last?.kind !== 'sent' || Date.now() - Date.parse(last.at) < 12_000) continue;
    const text = REACTIONS[f.path.filter((p) => p.kind === 'sent').length - 1];
    const id = `react-${f.id}-${f.path.length}`;
    if (text && !room.chat?.some((m) => m.id === id)) (room.chat ??= []).push({ id, channelId: f.channelId, who: f.who, text, at: now() });
  }
}

/** A practice page can offer the value the organiser chose. Only typed values, never free words. */
export async function teachPractice(room: Room): Promise<void> {
  if (!room.practice) return;
  const sunday = nextSundayOf(room);
  const truth: Record<string, string> = {};
  for (const id of ['closes', 'team', 'fee'] as const) {
    const f = room.facts.find((f) => f.id === id);
    if (f?.typed?.kind === 'instant' && f.typed.precision === 'minute') {
      const at = new Date(f.typed.iso);
      const words = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(at).replace(',', '');
      truth[id] = `${words}, ${new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hour: 'numeric', minute: '2-digit' }).format(at).toLowerCase().replace(/\s/g, ' ')} IST`;
    } else if (f?.typed?.kind === 'number' && f.typed.unit.length < 12) truth[id] = f.typed.min === f.typed.max ? `${f.typed.max} people` : `${f.typed.min} to ${f.typed.max} people`;
    else if (f?.typed?.kind === 'money') truth[id] = f.typed.max ? `₹${f.typed.max} per team` : 'Free';
  }
  await setUp(room.id, { sunday, truth });
}
const nextSundayOf = (room: Room): string => {
  const first = room.reminders.length || room.facts.length ? room.createdAt : now();
  return nextSunday(new Date(first));
};
