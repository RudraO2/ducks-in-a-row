import type { EventPage, Room } from '../shared/room.js';
import { Refusal, type Context } from './context.js';
import { newKey, now } from './state.js';
import { totals } from './vote.js';

/** What everybody may see. Built field by field, so that nothing private slips in. */
export function eventPage(room: Room): EventPage {
  const facts = room.facts.filter((f) => f.shown);
  const taken = room.guests.filter((g) => g.state === 'in').length;
  return {
    id: room.id, title: room.title, about: room.about, ...(room.link && { link: room.link }), practice: room.practice, zone: room.zone, updatedAt: room.updatedAt,
    facts: facts.map((f) => ({ id: f.id, topic: f.topic, question: f.question, value: f.state === 'open' ? '' : f.value, ...(f.typed && f.state === 'set' && { typed: f.typed }), state: f.state, updatedAt: f.updatedAt })),
    changes: facts.flatMap((f) => f.history.filter((h) => h.from && h.to).map((h) => ({ at: h.at, topic: f.topic, from: h.from, to: h.to }))).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20),
    channels: room.channels.flatMap((c) => (c.url && c.state !== 'pairing' ? [{ kind: c.kind, name: c.name, url: c.url }] : [])),
    answers: room.notes.filter((n) => !n.docId).map((n) => ({ title: n.title, text: n.text })).slice(-30),
    votes: (room.votes ?? []).slice(-6).map((v) => ({ id: v.id, question: v.question, options: v.options, closes: v.closes, open: v.state === 'open' && Date.parse(v.closes) > Date.now(), counts: totals(v), ...(v.picked !== undefined && { picked: v.picked }) })),
    join: { open: room.settings.join, ...(room.settings.seats !== undefined && { seats: room.settings.seats }), taken },
  };
}

export async function join(ctx: Context, a: { name: string; email: string; team?: string | undefined }): Promise<{ state: 'in' | 'waiting' }> {
  return ctx.save(({ room }) => {
    if (!room.settings.join) throw new Refusal('Joining is closed');
    const email = a.email.toLowerCase();
    const known = room.guests.find((g) => g.email.toLowerCase() === email && g.state !== 'left');
    // The same person again changes their entry. They do not take a second seat.
    if (known) {
      Object.assign(known, { name: a.name, ...(a.team && { team: a.team }) });
      return { state: known.state as 'in' | 'waiting' };
    }
    if (room.guests.length >= 2_000) throw new Refusal('Joining is closed');
    const full = room.settings.seats !== undefined && room.guests.filter((g) => g.state === 'in').length >= room.settings.seats;
    const state = full ? 'waiting' : 'in';
    room.guests.push({ id: newKey(), name: a.name, email: a.email, ...(a.team && { team: a.team }), at: now(), state });
    return { state };
  });
}

/** Free seats go to whoever has waited longest. */
export function fillSeats(room: Room): number {
  let moved = 0;
  while (room.settings.seats === undefined || room.guests.filter((g) => g.state === 'in').length < room.settings.seats) {
    const next = room.guests.filter((g) => g.state === 'waiting').sort((a, b) => a.at.localeCompare(b.at))[0];
    if (!next) break;
    next.state = 'in';
    moved++;
  }
  return moved;
}

const esc = (s: string): string => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line: string): string {
  let out = '';
  let size = 0;
  for (const c of line) {
    const n = Buffer.byteLength(c);
    if (size + n > 74) {
      out += '\r\n ';
      size = 1;
    }
    out += c;
    size += n;
  }
  return out;
}
const stamp = (iso: string): string => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, '');

/** A calendar that follows the facts. People subscribe once, and a moved deadline moves in their calendar. */
export function eventCalendar(page: EventPage, home: string): string {
  const url = `${home}/e/${page.id}`;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ducks in a Row//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(page.title)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  for (const f of page.facts) {
    if (f.typed?.kind !== 'instant') continue;
    const day = f.typed.precision === 'day';
    const from = day ? f.typed.iso.replaceAll('-', '') : stamp(f.typed.iso);
    const next = day ? new Date(Date.parse(`${f.typed.iso}T00:00:00Z`) + 864e5).toISOString().slice(0, 10).replaceAll('-', '') : '';
    lines.push('BEGIN:VEVENT', `UID:${page.id}-${f.id}@ducks-in-a-row`, `DTSTAMP:${stamp(f.updatedAt)}`, `LAST-MODIFIED:${stamp(f.updatedAt)}`, `SEQUENCE:${Math.floor(Date.parse(f.updatedAt) / 1000) % 1_000_000_000}`, day ? `DTSTART;VALUE=DATE:${from}` : `DTSTART:${from}`, day ? `DTEND;VALUE=DATE:${next}` : 'DURATION:PT0S', `SUMMARY:${esc(`${page.title}: ${f.topic}`)}`, `DESCRIPTION:${esc(`${f.value}\n${url}`)}`, `URL:${url}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

