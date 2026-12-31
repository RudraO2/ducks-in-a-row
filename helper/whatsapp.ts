import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import makeWASocket, { Browsers, DisconnectReason, fetchLatestBaileysVersion, jidNormalizedUser, makeCacheableSignalKeyStore, normalizeMessageContent, useMultiFileAuthState, type WAMessage, type WAMessageKey, type WASocket } from 'baileys';
import QRCode from 'qrcode';
import { allowed, canEdit, fingerprint, gap, nameOf, readCode, withoutNumbers, type Heard, type Job, type Result } from './rules.ts';
import { page } from './page.ts';

/**
 * Connects WhatsApp groups to a Ducks in a Row desk.
 *   npm start -- https://ducks-in-a-row-five.vercel.app CODE-FROM-YOUR-DESK
 *
 * It is linked like WhatsApp Web. The login stays in ./.data on this computer. Only the groups you
 * choose are read. Other groups and private chats never leave this process.
 */

const HOME = join(import.meta.dirname, '.data');
const LOGIN = join(HOME, 'login');
const PORT = Number(process.env.PORT ?? 8799);
const SITE = 'https://ducks-in-a-row-five.vercel.app';
/** For a test with one phone: treat what you type yourself like the message of a member. */
const TEST = process.argv.includes('--test');

interface Link {
  site: string;
  code: string;
  /** The group, once you chose it. */
  jid?: string;
  name?: string;
  /** Days of older messages to read once. */
  back?: number;
  /** Everything up to here was handed to the desk. */
  upTo?: number;
  trouble?: string;
}
interface Kept {
  links: Link[];
  /** Messages we sent, by job: never the same job twice. */
  sent: { job: string; id: string; at: number; jid: string; text: string }[];
}

mkdirSync(HOME, { recursive: true });
const file = join(HOME, 'state.json');
const kept: Kept = (() => {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Kept;
  } catch {
    return { links: [], sent: [] };
  }
})();
function keep(): void {
  kept.sent = kept.sent.slice(-500);
  writeFileSync(`${file}.new`, JSON.stringify(kept));
  renameSync(`${file}.new`, file);
}

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const lines: { at: number; text: string }[] = [];
function say(text: string): void {
  lines.unshift({ at: Date.now(), text });
  lines.length = Math.min(lines.length, 40);
  console.log(new Date().toLocaleTimeString('en-GB'), text);
}

// WhatsApp

let sock: WASocket | undefined;
let state: 'starting' | 'qr' | 'on' | 'off' = 'starting';
let qr = '';
let tries = 0;
const groups = new Map<string, { name: string; size: number }>();
const names = new Map<string, string>();
/** Texts of all groups from the last days, only in memory, until you choose a group. */
const recent = new Map<string, Heard[]>();
/** Needed to answer under a message or to remove one. */
const originals = new Map<string, WAMessage>();
const waiting = new Map<Link, Heard[]>();

const quiet = { level: 'silent', trace() {}, debug() {}, info() {}, warn() {}, error() {}, child: () => quiet } as never;
const me = (): string[] => [sock?.user?.id, sock?.user?.lid].flatMap((x) => (x ? [jidNormalizedUser(x)] : []));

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
  for (const link of kept.links) if (link.jid === got.jid && Date.parse(got.heard.at) >= (link.upTo ?? Infinity)) waiting.set(link, [...(waiting.get(link) ?? []), got.heard]);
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
  s.ev.on('groups.upsert', (list) => list.forEach((g) => groups.set(g.id, { name: g.subject, size: g.participants?.length ?? g.size ?? 0 })));
  s.ev.on('connection.update', (u) => {
    if (s !== sock) return;
    if (u.qr) {
      state = 'qr';
      void QRCode.toDataURL(u.qr, { margin: 1, width: 320 }).then((image) => (qr = image));
    }
    if (u.connection === 'open') {
      state = 'on';
      tries = 0;
      qr = '';
      say('WhatsApp is connected');
      void s.groupFetchAllParticipating().then(
        (all) => Object.values(all).forEach((g) => groups.set(g.id, { name: g.subject, size: g.participants.length })),
        () => say('WhatsApp did not give us the list of groups. Restart to try again'),
      );
    }
    if (u.connection !== 'close') return;
    const code = (u.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
    sock = undefined;
    if (code === DisconnectReason.loggedOut) {
      rmSync(LOGIN, { recursive: true, force: true });
      say('This computer was unlinked on the phone. Scan the new code to link it again');
      tries = 0;
    }
    if (code === DisconnectReason.connectionReplaced) {
      state = 'off';
      return say('Another copy of this program took over. This one stops here');
    }
    state = 'starting';
    const wait = code === DisconnectReason.restartRequired || code === DisconnectReason.loggedOut ? 500 : Math.min(60_000, 2_000 * 2 ** tries++);
    if (wait > 500) say(`Connection lost, trying again in ${Math.round(wait / 1000)} s`);
    setTimeout(() => void connect().catch((e: unknown) => say(`Could not connect: ${(e as Error).message}`)), wait);
  });
}

// Jobs from the desk, one after the other

let line: Promise<unknown> = Promise.resolve();
async function work(link: Link, job: Job): Promise<Result> {
  const { id } = job;
  const no = (error: string): Result => ({ id, ok: false, error });
  const before = kept.sent.find((s) => s.job === id);
  if (before && job.do === 'post') return { id, ok: true, remoteId: before.id };
  if (!sock || state !== 'on') return no('WhatsApp is not connected on the helper computer');
  const jid = link.jid!;
  const target = kept.sent.find((s) => s.id === job.target);
  try {
    if (job.do === 'remove') {
      const key = target ? { remoteJid: jid, id: target.id, fromMe: true } : originals.get(job.target ?? '')?.key;
      if (!key) return no('The helper does not know this message any more. Remove it on your phone');
      await sock.sendMessage(jid, { delete: key });
      say('Removed a message');
      return { id, ok: true, remoteId: job.target! };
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
    await sock.sendPresenceUpdate('composing', jid).catch(() => undefined);
    await pause(gap(text.length));
    const quoted = job.target ? originals.get(job.target) : undefined;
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

type Ask = { group?: { name: string; id: string }; heard?: Heard[]; old?: boolean; results?: Result[] };
async function visit(link: Link, ask: Ask): Promise<Job[]> {
  const res = await fetch(`${link.site}/api/helper`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-helper-key': link.code }, body: JSON.stringify(ask), signal: AbortSignal.timeout(ask.old ? 280_000 : 30_000) });
  const body = (await res.json().catch(() => ({}))) as { jobs?: Job[]; error?: string };
  if (res.status === 403 || res.status === 410) {
    link.trouble = body.error ?? 'The desk does not know this group any more';
    keep();
    say(link.trouble);
  }
  if (!res.ok) throw new Error(body.error ?? `The desk answered ${res.status}`);
  return body.jobs ?? [];
}

async function serve(link: Link): Promise<void> {
  let results: Result[] = [];
  let hello = true;
  let active = Date.now();
  let failures = 0;
  while (kept.links.includes(link) && !link.trouble) {
    if (!link.jid || state !== 'on') {
      hello = true;
      await pause(1_000);
      continue;
    }
    const heard = (waiting.get(link) ?? []).slice(0, 60);
    // A computer that slept wakes up with old questions. They are not answered out of the blue.
    const old = heard.length > 0 && Date.now() - Date.parse(heard[0]!.at) > 10 * 60_000;
    const bringing = results;
    try {
      const jobs = await visit(link, { ...(hello && { group: { name: link.name ?? 'WhatsApp group', id: fingerprint(link.jid) } }), ...(heard.length && { heard, old }), ...(bringing.length && { results: bringing }) });
      hello = false;
      failures = 0;
      results = results.slice(bringing.length);
      waiting.set(link, (waiting.get(link) ?? []).slice(heard.length));
      if (heard.length) {
        link.upTo = Math.max(link.upTo ?? 0, Date.parse(heard.at(-1)!.at));
        keep();
        say(`Gave ${heard.length} ${heard.length === 1 ? 'message' : 'messages'} of ${link.name} to the desk`);
      }
      if (heard.length || jobs.length) active = Date.now();
      for (const job of jobs) line = line.then(async () => void results.push(await work(link, job)));
    } catch (error) {
      if (failures++ % 10 === 0) say(`The desk did not answer: ${(error as Error).message}. Nothing is lost, trying again`);
    }
    const wait = failures ? Math.min(30_000, 2_000 * failures) : Date.now() - active < 120_000 ? 2_500 : 8_000;
    for (let i = 0; i < wait / 250 && !(failures === 0 && (results.length || waiting.get(link)?.length)); i++) await pause(250);
  }
}

function choose(link: Link, jid: string, back: number): void {
  const since = Date.now() - back * 864e5;
  Object.assign(link, { jid, name: groups.get(jid)?.name ?? 'WhatsApp group', back, upTo: since });
  const list = (recent.get(jid) ?? []).filter((h) => Date.parse(h.at) >= since).sort((a, b) => a.at.localeCompare(b.at));
  waiting.set(link, back ? list : []);
  if (!back) link.upTo = Date.now();
  keep();
  say(`Reading ${link.name}${back ? ` and ${list.length} older messages` : ''}`);
}

function add(input: string): string | undefined {
  const got = readCode(input);
  if (!got) return 'That is not a code from your desk';
  if (kept.links.some((l) => l.code === got.code && !l.trouble)) return undefined;
  const link: Link = { site: got.site ?? SITE, code: got.code };
  kept.links = [...kept.links.filter((l) => l.code !== got.code), link];
  keep();
  void serve(link);
  return undefined;
}

// The page on this computer

const view = (): unknown => ({
  state, qr,
  links: kept.links.map((l) => ({ code: l.code.slice(0, 8), site: l.site, name: l.name, chosen: !!l.jid, trouble: l.trouble, waiting: waiting.get(l)?.length ?? 0 })),
  groups: [...groups].map(([jid, g]) => ({ id: fingerprint(jid), ...g, recent: recent.get(jid)?.length ?? 0 })).sort((a, b) => a.name.localeCompare(b.name)),
  lines: lines.slice(0, 12),
});

const host = `localhost:${PORT}`;
createServer(async (req, res) => {
  const reply = (status: number, body: unknown): void => void res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));
  // Only this page may talk to us, not a website that you have open.
  if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== `http://${host}`)) return reply(403, { error: 'Not allowed' });
  if (req.method === 'GET' && req.url === '/') return void res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page);
  if (req.method === 'GET' && req.url === '/state') return reply(200, view());
  if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return reply(404, { error: 'Nothing here' });
  let text = '';
  for await (const part of req) text += part;
  const input = JSON.parse(text || '{}') as { code?: string; link?: string; group?: string; back?: number };
  if (req.url === '/add') {
    const wrong = add(input.code ?? '');
    return wrong ? reply(400, { error: wrong }) : reply(200, {});
  }
  const link = kept.links.find((l) => l.code.startsWith(input.link ?? '-'));
  if (!link) return reply(404, { error: 'That group is not here any more' });
  if (req.url === '/choose') {
    const jid = [...groups.keys()].find((g) => fingerprint(g) === input.group);
    if (!jid) return reply(400, { error: 'Choose a group from the list' });
    choose(link, jid, Math.min(7, Math.max(0, Number(input.back) || 0)));
    return reply(200, {});
  }
  if (req.url === '/stop') {
    kept.links = kept.links.filter((l) => l !== link);
    waiting.delete(link);
    keep();
    say(`Stopped reading ${link.name ?? 'the group'}`);
    return reply(200, {});
  }
  return reply(404, { error: 'Nothing here' });
}).listen(PORT, '127.0.0.1', () => {
  console.log(`\nOpen http://${host} to link WhatsApp and choose the group.\nThis program has to stay open. Ctrl+C stops it.\n`);
});

process.on('unhandledRejection', (error) => say(`Something went wrong: ${error instanceof Error ? error.message : String(error)}`));
const given = process.argv.slice(2).filter((a) => !a.startsWith('--')).join(' ');
if (given) {
  const wrong = add(given);
  if (wrong) say(wrong);
}
for (const link of kept.links) if (!link.trouble && link.code !== readCode(given)?.code) void serve(link);
await connect();
