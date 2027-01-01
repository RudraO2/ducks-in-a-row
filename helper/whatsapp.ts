import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import makeWASocket, { Browsers, DisconnectReason, fetchLatestBaileysVersion, jidNormalizedUser, makeCacheableSignalKeyStore, normalizeMessageContent, proto, useMultiFileAuthState, type WAMessage, type WAMessageKey, type WASocket } from 'baileys';
import QRCode from 'qrcode';
import { allowed, canEdit, countVotes, fingerprint, gap, nameOf, personOf, readAddress, withoutNumbers, type Heard, type Job, type Result } from './rules.ts';

/**
 * Connects WhatsApp groups to a Ducks in a Row desk. Your desk shows the line that starts it, under
 * Channels, WhatsApp. Everything else happens there: scan the code, switch groups on, pause.
 *
 * It is linked like WhatsApp Web. The login stays in ./.data on this computer. Every group starts
 * switched off, and only the groups you switch on are read. The names of the others are shown to you
 * at your desk while you choose, and to nobody else. Private chats never leave this process.
 */

const HOME = process.env.DUCKS_HELPER_DATA ?? join(import.meta.dirname, '.data');
const LOGIN = join(HOME, 'login');
/** For a test with one phone: treat what you type yourself like the message of a member. */
const TEST = process.argv.includes('--test');

/** The desk that this program works for. Its key can turn groups on and off there, and nothing else. */
interface Desk {
  site: string;
  key: string;
  title: string;
}
/** A group that is switched on. */
interface Link {
  code: string;
  jid: string;
  name: string;
  /** Answers go out without asking first. */
  auto: boolean;
  /** Everything up to here was handed to the desk. */
  upTo: number;
}
interface Kept {
  desk?: Desk;
  /** Never leaves this computer. See `personOf`. */
  secret: string;
  on: Link[];
  /** The main switch: groups are still read, but nothing is written in any of them. */
  paused: boolean;
  /** Messages we sent, by job: never the same job twice. */
  sent: { job: string; id: string; at: number; jid: string; text: string; gone?: true }[];
  /** Messages the desk got, so that an answer can still go under them after a restart, or after the group was off for a night. */
  heard: { id: string; jid: string; from?: string; mine?: true; text: string }[];
  /** Our polls. `message` holds the secret that opens the votes, so it stays here. Who voted for what stays here too. */
  polls: { id: string; jid: string; at: number; options: string[]; message: string; votes: Record<string, number[]>; told?: string }[];
}

mkdirSync(HOME, { recursive: true });
const file = join(HOME, 'state.json');
const kept: Kept = { secret: randomBytes(24).toString('hex'), on: [], paused: false, sent: [], heard: [], polls: [] };
try {
  Object.assign(kept, JSON.parse(readFileSync(file, 'utf8')));
} catch {
  // The first start.
}
function keep(): void {
  kept.sent = kept.sent.slice(-500);
  kept.heard = kept.heard.slice(-800);
  kept.polls = kept.polls.filter((p) => Date.now() - p.at < 31 * 864e5).slice(-20);
  writeFileSync(`${file}.new`, JSON.stringify(kept));
  renameSync(`${file}.new`, file);
}

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const say = (text: string): void => console.log(new Date().toLocaleTimeString('en-GB'), text);
/** Ends the rest of the loop that talks to the desk, because there is something to show. */
let wake = (): void => {};
const rest = (ms: number): Promise<void> => new Promise((r) => {
  const timer = setTimeout(r, ms);
  wake = () => (clearTimeout(timer), r());
});

// WhatsApp

let sock: WASocket | undefined;
let state: 'starting' | 'qr' | 'on' | 'off' = 'starting';
let qr = '';
let tries = 0;
const groups = new Map<string, { name: string; size: number }>();
/** WhatsApp gave us the whole list. Before that an empty list means nothing. */
let listed = false;
const names = new Map<string, string>();
/** Texts of all groups from the last days, only in memory, until you switch a group on. */
const recent = new Map<string, Heard[]>();
/** Needed to answer under a message or to remove one. */
const originals = new Map<string, WAMessage>();
function original(id = ''): WAMessage | undefined {
  const m = kept.heard.find((h) => h.id === id);
  return originals.get(id) ?? (m && { key: { id, remoteJid: m.jid, fromMe: !!m.mine, ...(m.from && { participant: m.from }) }, message: { conversation: m.text } });
}
const waiting = new Map<Link, Heard[]>();
/** How many people came into a group since the last visit to the desk. */
const arrived = new Map<Link, number>();

const quiet = { level: 'silent', trace() {}, debug() {}, info() {}, warn() {}, error() {}, child: () => quiet } as never;

function read(m: WAMessage): { jid: string; heard: Heard } | undefined {
  const jid = m.key.remoteJid;
  if (!jid?.endsWith('@g.us') || !m.key.id) return undefined;
  const c = normalizeMessageContent(m.message);
  const text = (c?.conversation ?? c?.extendedTextMessage?.text ?? c?.imageMessage?.caption ?? c?.videoMessage?.caption ?? c?.documentMessage?.caption ?? '').trim();
  if (!text) return undefined;
  const context = c?.extendedTextMessage?.contextInfo ?? c?.imageMessage?.contextInfo ?? c?.videoMessage?.contextInfo;
  const from = jidNormalizedUser(m.key.participant ?? m.participant ?? '');
  const mine = !!m.key.fromMe && !TEST;
  if (m.pushName && from) names.set(from, m.pushName);
  return {
    jid,
    heard: {
      id: m.key.id,
      who: m.key.fromMe ? sock?.user?.name || 'Organiser' : nameOf(from || m.key.id, names.get(from)),
      ...(from && { from: personOf(from, kept.secret) }),
      text: withoutNumbers(text).slice(0, 4_000),
      at: new Date(Number(m.messageTimestamp ?? 0) * 1000 || Date.now()).toISOString(),
      ...(mine && { mine: true }),
      ...(context?.stanzaId && context.quotedMessage && { replyTo: context.stanzaId }),
    },
  };
}

const ours = (id: string): boolean => kept.sent.some((s) => s.id === id);
function receive(m: WAMessage): void {
  const got = read(m);
  if (!got || ours(got.heard.id)) return;
  const list = recent.get(got.jid) ?? [];
  if (list.some((h) => h.id === got.heard.id)) return;
  recent.set(got.jid, [...list, got.heard].slice(-1_500));
  originals.set(got.heard.id, m);
  if (originals.size > 6_000) originals.delete(originals.keys().next().value!);
  for (const link of kept.on) if (link.jid === got.jid && Date.parse(got.heard.at) >= link.upTo) waiting.set(link, [...(waiting.get(link) ?? []), got.heard]);
}

/** Somebody removed a message. We never quote it again, and if the desk does not have it yet, it never will. */
function takeBack(jid: string, id: string): void {
  const rest = (from: Heard[]): Heard[] => from.filter((h) => h.id !== id);
  originals.delete(id);
  recent.set(jid, rest(recent.get(jid) ?? []));
  for (const [link, heard] of waiting) if (link.jid === jid) waiting.set(link, rest(heard));
  kept.heard = kept.heard.filter((h) => h.id !== id);
  const ours = kept.sent.find((s) => s.id === id);
  if (ours) ours.gone = true;
  if (kept.on.some((l) => l.jid === jid)) keep();
}

async function list(): Promise<void> {
  if (!sock || state !== 'on') return;
  const all = Object.values(await sock.groupFetchAllParticipating());
  groups.clear();
  // A community has a parent entry that nobody writes in.
  for (const g of all) if (!g.isCommunity) groups.set(g.id, { name: g.subject, size: g.participants.length });
  listed = true;
  wake();
}

async function connect(): Promise<void> {
  const auth = await useMultiFileAuthState(LOGIN);
  const version = await fetchLatestBaileysVersion().then((v) => v.version, () => undefined);
  const s = makeWASocket({
    auth: { creds: auth.state.creds, keys: makeCacheableSignalKeyStore(auth.state.keys, quiet) },
    ...(version && { version }),
    logger: quiet,
    browser: Browsers.appropriate('Ducks in a Row'),
    // Your phone keeps ringing as before.
    markOnlineOnConnect: false,
    syncFullHistory: false,
    getMessage: async (key: WAMessageKey) => {
      const poll = kept.polls.find((x) => x.id === key.id);
      if (poll) return proto.Message.decode(Buffer.from(poll.message, 'base64'));
      const mine = kept.sent.find((x) => x.id === key.id);
      return mine ? { conversation: mine.text } : (originals.get(key.id ?? '')?.message ?? undefined);
    },
  });
  sock = s;
  s.ev.on('creds.update', auth.saveCreds);
  s.ev.on('contacts.upsert', (list) => list.forEach((c) => c.notify && names.set(jidNormalizedUser(c.id), c.notify)));
  s.ev.on('messaging-history.set', ({ messages, contacts }) => {
    for (const c of contacts) if (c.notify ?? c.name) names.set(jidNormalizedUser(c.id), (c.notify ?? c.name)!);
    const since = Date.now() - 7 * 864e5;
    for (const m of messages) if (Number(m.messageTimestamp ?? 0) * 1000 > since) receive(m);
  });
  s.ev.on('messages.upsert', ({ messages }) => messages.forEach(receive));
  // Votes arrive locked. The library opens them with the poll we kept, and we only remember the choice.
  s.ev.on('messages.update', (list) => {
    for (const { key, update } of list) {
      if (update.message === null && key.remoteJid && key.id) takeBack(key.remoteJid, key.id);
      const poll = kept.polls.find((p) => p.id === key.id);
      if (!poll || !update.pollUpdates?.length) continue;
      const hashes = poll.options.map((o) => createHash('sha256').update(o).digest('base64'));
      for (const u of update.pollUpdates) {
        const k = u.pollUpdateMessageKey;
        const voter = k?.fromMe ? 'me' : jidNormalizedUser(k?.participant ?? k?.remoteJid ?? '');
        if (voter && u.vote) poll.votes[voter === 'me' ? voter : personOf(voter, kept.secret)] = (u.vote.selectedOptions ?? []).map((x) => hashes.indexOf(Buffer.from(x).toString('base64'))).filter((i) => i >= 0);
      }
      keep();
    }
  });
  s.ev.on('group-participants.update', ({ id, participants, action }) => {
    const link = kept.on.find((l) => l.jid === id);
    if (link && action === 'add') arrived.set(link, (arrived.get(link) ?? 0) + participants.length);
  });
  s.ev.on('groups.upsert', (list) => {
    for (const g of list) groups.set(g.id, { name: g.subject, size: g.participants?.length ?? g.size ?? 0 });
    wake();
  });
  s.ev.on('connection.update', (u) => {
    if (s !== sock) return;
    if (u.qr) {
      state = 'qr';
      void QRCode.toDataURL(u.qr, { margin: 1, width: 320 }).then((image) => {
        qr = image;
        wake();
      });
    }
    if (u.connection === 'open') {
      state = 'on';
      tries = 0;
      qr = '';
      say('WhatsApp is connected');
      void list().catch(() => say('WhatsApp did not give us the list of groups. Press Refresh at your desk'));
    }
    if (u.connection !== 'close') return;
    const code = (u.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
    sock = undefined;
    if (code === DisconnectReason.loggedOut) {
      rmSync(LOGIN, { recursive: true, force: true });
      groups.clear();
      listed = false;
      recent.clear();
      kept.heard = [];
      keep();
      say('This computer was unlinked on the phone. Scan the new code to link it again');
      tries = 0;
    }
    if (code === DisconnectReason.connectionReplaced) {
      state = 'off';
      return say('Another copy of this program took over. This one stops here');
    }
    // Nobody scanned in time. That is no failure: the next code comes right away.
    const unscanned = state === 'qr' && code !== DisconnectReason.restartRequired;
    state = 'starting';
    const wait = unscanned ? 1_000 : code === DisconnectReason.restartRequired || code === DisconnectReason.loggedOut ? 500 : Math.min(60_000, 2_000 * 2 ** tries++);
    if (wait > 1_000) say(`Connection lost, trying again in ${Math.round(wait / 1000)} s`);
    setTimeout(() => void connect().catch((e: unknown) => say(`Could not connect: ${(e as Error).message}`)), wait);
  });
}

// Jobs from the desk, one after the other

let line: Promise<unknown> = Promise.resolve();
async function work(link: Link, job: Job): Promise<Result> {
  const { id } = job;
  const no = (error: string): Result => ({ id, ok: false, error });
  const before = kept.sent.find((s) => s.job === id);
  if (before && (job.do === 'post' || job.do === 'poll')) return { id, ok: true, remoteId: before.id };
  if (!kept.on.includes(link)) return no('This group was just switched off');
  if (kept.paused) return no('Writing in WhatsApp is paused. Switch it on under My WhatsApp groups');
  if (!sock || state !== 'on') return no('WhatsApp is not connected on the helper computer');
  const { jid } = link;
  const target = kept.sent.find((s) => s.id === job.target);
  if (target?.gone && job.do !== 'remove') return no('This message was removed in WhatsApp');
  try {
    if (job.do === 'remove') {
      const key = target ? { remoteJid: jid, id: target.id, fromMe: true } : original(job.target)?.key;
      if (!key) return no('The helper does not know this message any more. Remove it on your phone');
      await sock.sendMessage(jid, { delete: key });
      say('Removed a message');
      return { id, ok: true, remoteId: job.target! };
    }
    if (job.do === 'pin' || job.do === 'unpin') {
      if (!target) return no('The helper did not write this message, so it cannot pin it');
      const pin = { remoteJid: jid, id: target.id, fromMe: true };
      await sock.sendMessage(jid, job.do === 'pin' ? { pin, type: proto.PinInChat.Type.PIN_FOR_ALL, time: 604_800 } : { pin, type: proto.PinInChat.Type.UNPIN_FOR_ALL });
      say(job.do === 'pin' ? 'Pinned a message' : 'Took down an old pin');
      return { id, ok: true, remoteId: target.id };
    }
    const text = job.text?.trim();
    if (!text) return no('There is nothing to send');
    if (job.do === 'edit') {
      if (!target) return no('The helper did not write this message, so it cannot correct it');
      if (target.text === text) return { id, ok: true, remoteId: target.id };
      if (!canEdit(target.at)) return no('WhatsApp allows corrections for 15 minutes only');
      await sock.sendMessage(jid, { text, edit: { remoteJid: jid, id: target.id, fromMe: true } });
      target.text = text;
      keep();
      say(`Corrected: ${text.slice(0, 70)}`);
      return { id, ok: true, remoteId: target.id };
    }
    if (!allowed(kept.sent.map((s) => s.at))) return no('That is a lot of messages for one hour. WhatsApp could block your number, so we wait');
    if (job.do === 'poll') {
      const options = job.options ?? [];
      if (options.length < 2) return no('A poll needs two answers');
      await pause(gap(text.length));
      const sent = await sock.sendMessage(jid, { poll: { name: text, values: options, selectableCount: 1 } });
      if (!sent?.key.id || !sent.message) return no('WhatsApp did not confirm the poll');
      kept.sent.push({ job: id, id: sent.key.id, at: Date.now(), jid, text });
      kept.polls.push({ id: sent.key.id, jid, at: Date.now(), options, message: Buffer.from(proto.Message.encode(proto.Message.fromObject(sent.message)).finish()).toString('base64'), votes: {} });
      keep();
      say(`Asked: ${text.slice(0, 70)}`);
      return { id, ok: true, remoteId: sent.key.id };
    }
    const quoted = original(job.target);
    if (job.only && !quoted) return no('Their question could not be found, so this reply was not sent');
    await sock.sendPresenceUpdate('composing', jid).catch(() => undefined);
    await pause(gap(text.length));
    const sent = await sock.sendMessage(jid, { text }, quoted ? { quoted } : {});
    if (!sent?.key.id) return no('WhatsApp did not confirm the message');
    kept.sent.push({ job: id, id: sent.key.id, at: Date.now(), jid, text });
    keep();
    say(`Sent: ${text.slice(0, 70)}`);
    return { id, ok: true, remoteId: sent.key.id };
  } catch (error) {
    const words = error instanceof Error ? error.message : String(error);
    return no(/forbidden|not-authorized|403/i.test(words) ? 'WhatsApp does not allow this in the group' : `WhatsApp refused it: ${words.slice(0, 120)}`);
  }
}

// The desk

async function call<T>(site: string, key: string, ask: unknown, ms = 30_000): Promise<T> {
  const res = await fetch(`${site}/api/helper`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-helper-key': key }, body: JSON.stringify(ask), signal: AbortSignal.timeout(ms) });
  const body = (await res.json().catch(() => ({}))) as T & { error?: unknown };
  // Only the desk itself can send this program away. A server in front of it also says 403, when it wants to see a browser.
  const why = typeof body.error === 'string' ? body.error : undefined;
  if (!res.ok) throw Object.assign(new Error(why ?? `The desk answered ${res.status}`), { gone: !!why && (res.status === 403 || res.status === 410) });
  return body;
}
interface Known {
  title: string;
  groups: { id: string; name: string; auto: boolean; code: string }[];
}

/** One loop for each group that is on. It ends when the group is switched off, here or at the desk. */
async function serve(link: Link): Promise<void> {
  let results: Result[] = [];
  let hello = true;
  let active = Date.now();
  let failures = 0;
  while (kept.on.includes(link) && kept.desk) {
    if (state !== 'on') {
      hello = true;
      await pause(1_000);
      continue;
    }
    const heard = (waiting.get(link) ?? []).slice(0, 60);
    // A computer that slept wakes up with old questions. They are not answered out of the blue.
    const old = heard.length > 0 && Date.now() - Date.parse(heard[0]!.at) > 10 * 60_000;
    const bringing = results;
    const votes = kept.polls.filter((p) => p.jid === link.jid).map((p) => ({ p, counts: countVotes(p.options.length, p.votes) })).filter(({ p, counts }) => p.told !== String(counts) && counts.some((n) => n > 0 || p.told)).slice(0, 10);
    const joined = Math.min(500, arrived.get(link) ?? 0);
    try {
      const ask = { ...(hello && { group: { name: link.name, id: fingerprint(link.jid) } }), ...(heard.length && { heard, old }), ...(bringing.length && { results: bringing }), ...(votes.length && { votes: votes.map(({ p, counts }) => ({ id: p.id, counts })) }), ...(joined && { joined }) };
      const { jobs = [] } = await call<{ jobs?: Job[] }>(kept.desk.site, link.code, ask, old ? 280_000 : 30_000);
      hello = false;
      failures = 0;
      results = results.slice(bringing.length);
      for (const { p, counts } of votes) p.told = String(counts);
      if (votes.length) keep();
      if (joined) arrived.set(link, (arrived.get(link) ?? 0) - joined);
      waiting.set(link, (waiting.get(link) ?? []).filter((h) => !heard.includes(h)));
      if (heard.length) {
        for (const { id, text } of heard) {
          const key = originals.get(id)?.key;
          if (key) kept.heard.push({ id, jid: link.jid, ...(key.participant && { from: key.participant }), ...(key.fromMe && { mine: true }), text });
        }
        link.upTo = Math.max(link.upTo, Date.parse(heard.at(-1)!.at));
        keep();
        say(`Gave ${heard.length} ${heard.length === 1 ? 'message' : 'messages'} of ${link.name} to the desk`);
      }
      if (heard.length || jobs.length) active = Date.now();
      for (const job of jobs)
        line = line.then(async () => {
          const result = await work(link, job);
          // The list may have been replaced while this was typing, so it is looked up only now.
          results.push(result);
        });
    } catch (error) {
      if ((error as { gone?: boolean }).gone) {
        off(link);
        return say(`${link.name} is off now. ${(error as Error).message}`);
      }
      if (failures++ % 10 === 0) say(`The desk did not answer: ${(error as Error).message}. Nothing is lost, trying again`);
    }
    const wait = failures ? Math.min(30_000, 2_000 * failures) : Date.now() - active < 120_000 ? 2_500 : 8_000;
    for (let i = 0; i < wait / 250 && !(failures === 0 && (results.length || waiting.get(link)?.length)); i++) await pause(250);
  }
}

function off(link: Link): void {
  kept.on = kept.on.filter((l) => l !== link);
  waiting.delete(link);
  arrived.delete(link);
  keep();
}

/** `back`: days of older messages to read once. */
async function turn(jid: string, on: boolean, back: number): Promise<void> {
  const desk = kept.desk;
  if (!desk) throw new Error('This program does not know your desk yet');
  const group = { id: fingerprint(jid), name: (groups.get(jid)?.name || 'WhatsApp group').slice(0, 120) };
  const now = kept.on.find((l) => l.jid === jid);
  if (!on) {
    // Off here means off, also when the desk cannot be reached.
    if (now) off(now);
    say(`${group.name} is off`);
    return void (await call(desk.site, desk.key, { group, on: false }));
  }
  if (now) return;
  const known = await call<Known>(desk.site, desk.key, { group, on: true });
  const mine = known.groups.find((g) => g.id === group.id);
  if (!mine) throw new Error('The desk did not take the group. Try again');
  const since = back ? Date.now() - back * 864e5 : Date.now();
  const older = back ? (recent.get(jid) ?? []).filter((h) => Date.parse(h.at) >= since).sort((a, b) => a.at.localeCompare(b.at)) : [];
  const link: Link = { jid, name: group.name, code: mine.code, auto: mine.auto, upTo: since };
  waiting.set(link, older);
  kept.on.push(link);
  keep();
  say(`${group.name} is on${older.length ? `, with ${older.length} older messages` : ''}`);
  void serve(link);
}

async function mode(jid: string, auto: boolean): Promise<void> {
  const link = kept.on.find((l) => l.jid === jid);
  if (!link || !kept.desk) throw new Error('Switch the group on first');
  await call(kept.desk.site, kept.desk.key, { group: { id: fingerprint(jid), name: link.name }, auto });
  link.auto = auto;
  keep();
  say(auto ? `${link.name}: proven answers go out by themselves` : `${link.name}: every answer waits for your yes`);
}

/** Somebody may have changed something at the desk. */
async function compare(): Promise<void> {
  const desk = kept.desk;
  if (!desk) return;
  const known = await call<Known>(desk.site, desk.key, {});
  desk.title = known.title;
  for (const link of [...kept.on]) {
    const there = known.groups.find((g) => g.id === fingerprint(link.jid));
    if (there) link.auto = there.auto;
    else off(link);
  }
  keep();
}

async function open(site: string, key: string): Promise<void> {
  const known = await call<Known>(site, key, {});
  // Another desk never inherits what was switched on for this one.
  if (kept.desk?.key !== key || kept.desk.site !== site) for (const link of [...kept.on]) off(link);
  kept.desk = { site, key, title: known.title };
  keep();
  say(`Working for ${known.title}`);
}

// The panel at the desk

interface Press {
  id: string;
  press: { do: 'group'; group: string; on?: boolean; auto?: boolean; back?: number } | { do: 'pause'; paused: boolean } | { do: 'refresh' } | { do: 'unlink' };
}
async function press({ press: p }: Press): Promise<void> {
  if (p.do === 'refresh') await Promise.all([list(), compare()]);
  if (p.do === 'unlink') await sock?.logout();
  if (p.do === 'pause') {
    kept.paused = p.paused;
    keep();
    say(p.paused ? 'Paused. Groups are read, nothing is written' : 'Writing again in the groups that are on');
  }
  if (p.do === 'group') {
    const jid = [...groups.keys()].find((g) => fingerprint(g) === p.group);
    if (!jid) throw new Error('This group is not in your WhatsApp any more');
    if (p.on !== undefined) await turn(jid, p.on, p.back ?? 0);
    if (p.auto !== undefined) await mode(jid, p.auto);
  }
}
const overview = (): { id: string; name: string; size: number; on: boolean; auto: boolean }[] =>
  [...groups].map(([jid, g]) => {
    const link = kept.on.find((l) => l.jid === jid);
    return { id: fingerprint(jid), name: g.name.slice(0, 120), size: g.size, on: !!link, auto: !!link?.auto };
  });

/** Shows the desk what this program sees while you look at it there, and does what you press. */
async function mirror(): Promise<void> {
  let look = false;
  let told = '';
  let wrong = '';
  let did: string[] = [];
  let silent = 0;
  for (;;) {
    const desk = kept.desk;
    if (!desk) {
      say('Start this program with the line from your desk. You find it under Channels, WhatsApp');
      process.exit(1);
    }
    const all = look ? overview() : [];
    const now = JSON.stringify(all);
    const phone: Record<string, unknown> = { state, ...(look && { ...(qr && state === 'qr' && { qr }), ...(sock?.user?.name && { who: sock.user.name.slice(0, 80) }), paused: kept.paused, ...(wrong && { wrong: wrong.slice(0, 300) }), ...(state === 'on' && listed && now !== told && { groups: all }) }), did };
    try {
      const got: { look: boolean; presses: Press[] } = await call(desk.site, desk.key, { phone });
      if (silent) say('The desk answers again');
      silent = 0;
      did = [];
      // Somebody just opened the panel, so everything is shown once. Later only what changed.
      const began = got.look && !look;
      told = got.look && look && state === 'on' && listed ? now : '';
      look = got.look;
      for (const p of got.presses) {
        wrong = await press(p).then(() => '', (error: unknown) => (error as Error).message);
        did.push(p.id);
      }
      if (!began && !got.presses.length) await rest(look ? 1_200 : 8_000);
    } catch (error) {
      if ((error as { gone?: boolean }).gone) {
        say((error as Error).message);
        process.exit(1);
      }
      if (silent++ % 20 === 0) say(`Your desk did not answer: ${(error as Error).message}. Trying again`);
      await rest(Math.min(30_000, 2_000 * silent));
    }
  }
}

process.on('unhandledRejection', (error) => say(`Something went wrong: ${error instanceof Error ? error.message : String(error)}`));
const address = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (address) {
  const got = readAddress(address);
  if (!got) {
    say('This address is not complete. Copy the whole line from your desk, under Channels, WhatsApp');
    process.exit(1);
  }
  for (let tries = 1; ; tries++) {
    try {
      await open(got.site, got.key);
      break;
    } catch (error) {
      if ((error as { gone?: boolean }).gone) {
        say(`Your desk did not take this address: ${(error as Error).message}`);
        process.exit(1);
      }
      say(`Your desk did not answer: ${(error as Error).message}. Trying again`);
      await pause(Math.min(30_000, 2_000 * tries));
    }
  }
}
for (const link of kept.on) void serve(link);
void mirror();
await connect();
console.log('\nOpen your desk, then Channels, WhatsApp. The code to scan and your groups are there.\nThis program has to stay open. Ctrl+C stops it.\n');
