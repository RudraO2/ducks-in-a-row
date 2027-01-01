import type { Bound, Value } from '../shared/types.js';

/** Turning written values into comparable ones, and comparing them. No model in here. */

/** Many write EST all year and mean New York time. Whoever writes EDT means just that. */
const ZONES: Record<string, string> = {
  IST: 'Asia/Kolkata', UTC: 'UTC', GMT: 'UTC', Z: 'UTC',
  ET: 'America/New_York', EST: 'America/New_York', EDT: '-04:00',
  CT: 'America/Chicago', CST: 'America/Chicago', CDT: '-05:00',
  MT: 'America/Denver', MST: 'America/Denver', MDT: '-06:00',
  PT: 'America/Los_Angeles', PST: 'America/Los_Angeles', PDT: '-07:00',
  BST: 'Europe/London', WET: 'Europe/Lisbon', WEST: 'Europe/Lisbon',
  CET: 'Europe/Paris', CEST: 'Europe/Paris', EET: 'Europe/Helsinki', EEST: 'Europe/Helsinki',
  SAST: 'Africa/Johannesburg', WAT: 'Africa/Lagos', EAT: 'Africa/Nairobi',
  GST: 'Asia/Dubai', PKT: 'Asia/Karachi', NPT: 'Asia/Kathmandu',
  WIB: 'Asia/Jakarta', ICT: 'Asia/Bangkok', SGT: 'Asia/Singapore', MYT: 'Asia/Kuala_Lumpur', HKT: 'Asia/Hong_Kong', PHT: 'Asia/Manila',
  JST: 'Asia/Tokyo', KST: 'Asia/Seoul', AWST: 'Australia/Perth',
  AEST: 'Australia/Brisbane', AEDT: 'Australia/Sydney', AET: 'Australia/Sydney', NZST: 'Pacific/Auckland', NZDT: 'Pacific/Auckland',
  BRT: 'America/Sao_Paulo', ART: 'America/Argentina/Buenos_Aires',
};

/** Does the page name this zone, in these or in other words? "New York" and "ET" are one zone. */
export function namesZone(page: string, raw: string, zone: string): boolean {
  const low = page.toLowerCase();
  if (raw.length > 4 && low.includes(raw.trim().toLowerCase())) return true;
  if (zone.includes('/') && low.replace(/_/g, ' ').includes(zone.split('/').at(-1)!.replace(/_/g, ' ').toLowerCase())) return true;
  if (/^[+-]/.test(zone)) return page.replace(/\s/g, '').includes(raw.replace(/\s|UTC|GMT/gi, '')) || new RegExp(`\\b${raw.trim().replace(/[^\w]/g, '\\$&')}\\b`).test(page);
  const names = Object.keys(ZONES).filter((k) => ZONES[k] === zone && k.length > 1);
  return names.length > 0 && new RegExp(`\\b(${names.join('|')})\\b`).test(page);
}

/** "IST", "UTC+5:30", "+05:30" or "Asia/Kolkata" to something we can calculate with. */
export function readZone(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const s = raw.trim();
  const offset = /^(?:UTC|GMT)?\s*([+\-−])\s*(\d{1,2})(?::?(\d{2}))?$/i.exec(s);
  if (offset && (Number(offset[2]) > 14 || Number(offset[3] ?? 0) > 59)) return undefined;
  if (offset) return `${offset[1] === '+' ? '+' : '-'}${offset[2]!.padStart(2, '0')}:${offset[3] ?? '00'}`;
  const known = ZONES[s.toUpperCase()];
  if (known) return known;
  try {
    new Intl.DateTimeFormat('en', { timeZone: s });
    return s;
  } catch {
    return undefined;
  }
}

function offsetMinutes(zone: string, at: Date): number {
  const fixed = /^([+-])(\d{2}):(\d{2})$/.exec(zone);
  if (fixed) return (fixed[1] === '+' ? 1 : -1) * (Number(fixed[2]) * 60 + Number(fixed[3]));
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    })
      .formatToParts(at)
      .map((p) => [p.type, Number(p.value)]),
  ) as Record<string, number>;
  const local = Date.UTC(parts['year']!, parts['month']! - 1, parts['day']!, parts['hour']!, parts['minute']!, parts['second']!);
  return Math.round((local - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

export function isRealDay(day: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return false;
  const d = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day;
}

/** Wall-clock time in a zone to a moment. "24:00" is midnight at the end of that day. */
export function toInstant(day: string, time: string, zone: string): Date | undefined {
  const t = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(time.trim());
  if (!isRealDay(day) || !t || Number(t[2]) > 59 || Number(t[1]) * 60 + Number(t[2]) > 24 * 60) return undefined;
  const guess = Date.parse(`${day}T00:00:00Z`) + (Number(t[1]) * 60 + Number(t[2])) * 60_000;
  let at = new Date(guess - offsetMinutes(zone, new Date(guess)) * 60_000);
  at = new Date(guess - offsetMinutes(zone, at) * 60_000);
  // On the night the clocks go forward an hour is missing. A time inside it does not exist.
  return at.getTime() + offsetMinutes(zone, at) * 60_000 === guess ? at : undefined;
}

function wall(value: Extract<Value, { kind: 'instant' }>): Date {
  const at = new Date(value.iso);
  return new Date(at.getTime() + offsetMinutes(value.zone ?? 'UTC', at) * 60_000);
}

export type Relation = 'same' | 'different' | 'unknown';

const near = (a: number, b: number, slack = 1e-9): boolean => Math.abs(a - b) <= slack * Math.max(1, Math.abs(a), Math.abs(b));

function compareRanges(a: { min: number; max: number; bound?: Bound }, b: { min: number; max: number; bound?: Bound }): Relation {
  if (near(a.min, b.min) && near(a.max, b.max)) return 'same';
  const [x, y] = [a.bound ?? 'exact', b.bound ?? 'exact'];
  if (x === 'limit' && y === 'limit') {
    // "up to 4" and "1 to 4" are the same limit. "up to 4" and "up to 5" are not.
    if (!near(a.max, b.max)) return 'different';
    const low = Math.max(a.min, b.min);
    return low <= 1 || near(a.min, b.min) ? 'same' : 'different';
  }
  if (x === 'about' || y === 'about') {
    const [m, n] = [(a.min + a.max) / 2, (b.min + b.max) / 2];
    return Math.abs(m - n) <= 0.15 * Math.max(m, n) ? 'same' : 'different';
  }
  // "1 to 4 people" and "1 to 5 people" overlap, but they are two rules.
  const spans = (v: typeof a): boolean => v.min < v.max && v.bound !== 'least';
  if (spans(a) && spans(b) && !near(a.max, b.max) && (near(a.min, b.min) || (a.min <= 1 && b.min <= 1))) return 'different';
  // "at least 16" and "at least 18" are two rules, although 20 satisfies both.
  if (x === 'least' && y === 'least') return 'different';
  // Anything that can be true at once is not a contradiction.
  const low = Math.max(a.min, b.min);
  const high = Math.min(a.max, b.max);
  return low <= high || near(low, high) ? 'same' : 'different';
}

export function compare(a: Value, b: Value): Relation {
  if (a.kind === 'instant' && b.kind === 'instant') {
    if (a.precision === 'day' && b.precision === 'day') return a.iso === b.iso ? 'same' : 'different';
    if (a.precision === 'minute' && b.precision === 'minute') {
      if (Math.abs(Date.parse(a.iso) - Date.parse(b.iso)) <= 60_000) return 'same';
      if (!a.zoneAssumed && !b.zoneAssumed) return 'different';
      const gap = Math.abs(wall(a).getTime() - wall(b).getTime());
      if (gap <= 60_000) return 'same';
      // One of them names no time zone. A gap that a time zone could explain proves nothing.
      if (a.zoneAssumed && b.zoneAssumed) return 'different';
      return gap <= 14 * 3_600_000 ? 'unknown' : 'different';
    }
    const [day, minute] = a.precision === 'day' ? [a, b] : [b, a];
    const local = wall(minute);
    const today = local.toISOString().slice(0, 10);
    if (today === day.iso) return 'same';
    // Midnight belongs to the day that ends and to the day that starts.
    const justBefore = new Date(local.getTime() - 60_000).toISOString().slice(0, 10);
    return local.getUTCHours() === 0 && local.getUTCMinutes() === 0 && justBefore === day.iso ? 'same' : 'different';
  }
  if (a.kind === 'duration' && b.kind === 'duration')
    return compareRanges({ min: a.minMinutes, max: a.maxMinutes, bound: a.bound }, { min: b.minMinutes, max: b.maxMinutes, bound: b.bound });
  if (a.kind === 'money' && b.kind === 'money' && a.max === 0 && b.max === 0) return 'same';
  if (a.kind === 'money' && b.kind === 'money') return a.currency === b.currency ? compareRanges(a, b) : 'unknown';
  if (a.kind === 'number' && b.kind === 'number') {
    const [x, y] = [measure(a.unit), measure(b.unit)];
    if (x.name !== y.name) return 'unknown';
    const scaled = (v: typeof a, by: number): typeof a => ({ ...v, min: v.min * by, max: v.max * by });
    return compareRanges(scaled(a, x.size), scaled(b, y.size));
  }
  if (a.kind === 'text' && b.kind === 'text') return a.text.trim().toLowerCase() === b.text.trim().toLowerCase() ? 'same' : 'unknown';
  return 'unknown';
}

/** Units that measure something cannot be mixed. "people" and "members" can, they only name what is counted. */
const MEASURES: Record<string, [string, number]> = {
  byte: ['byte', 1], kb: ['byte', 1e3], mb: ['byte', 1e6], gb: ['byte', 1e9], tb: ['byte', 1e12],
  mm: ['metre', 1e-3], cm: ['metre', 1e-2], m: ['metre', 1], km: ['metre', 1e3], mile: ['metre', 1609.344],
  g: ['gram', 1], kg: ['gram', 1e3], '%': ['percent', 1], percent: ['percent', 1], word: ['word', 1], page: ['page', 1], character: ['character', 1],
};
export function measure(unit: string): { name: string; size: number } {
  const known = MEASURES[unit.trim().toLowerCase().replace(/(?<=..)s$/, '')];
  return known ? { name: known[0], size: known[1] } : { name: 'count', size: 1 };
}

const UNIT_MINUTES: Record<string, number> = { minute: 1, hour: 60, day: 1440, week: 10_080, month: 43_830, year: 525_960 };

export function toMinutes(n: number, unit: string): number | undefined {
  const per = UNIT_MINUTES[unit.toLowerCase().replace(/s$/, '')];
  return per === undefined ? undefined : n * per;
}

const WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30,
  forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, once: 1, twice: 2, half: 0.5, free: 0, zero: 0, no: 0, nil: 0,
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, solo: 1, single: 1, individual: 1, pair: 2, couple: 2, a: 1, an: 1,
};
const SCALE: Record<string, number> = {
  hundred: 100, k: 1e3, thousand: 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, l: 1e5, m: 1e6, mn: 1e6, million: 1e6, crore: 1e7, crores: 1e7, cr: 1e7, bn: 1e9, billion: 1e9,
};

/** A separator inside an amount never creates a second, smaller amount. */
export function readAmount(raw: string): number | undefined {
  const s = raw.replace(/[' \u202f]/g, '');
  if (/^\d+$/.test(s)) return Number(s);
  if (/^(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d+)?$/.test(s)) return Number(s.replaceAll(',', ''));
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(s)) return Number(s.replaceAll('.', '').replace(',', '.'));
  if (/^\d+[.,]\d{1,2}$/.test(s)) return Number(s.replace(',', '.'));
  return undefined;
}

/** Where the zero of each script stands. The other nine follow it. */
const ZEROS = [0x660, 0x6f0, 0x7c0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xde6, 0xe50, 0xed0, 0xf20, 0x1040, 0x1090, 0x17e0, 0x1810, 0xff10];
/** "५" and "٥" are a 5 for everybody who can read them, so they are one for us. */
export const digits = (s: string): string => s.replace(/[^\P{Nd}0-9]/gu, (c) => {
  const code = c.codePointAt(0)!;
  const n = code - (ZEROS.findLast((z) => z <= code) ?? code);
  return n < 10 ? String(n) : c;
});

/** Every number the text states, in digits or words, with "20k", "1,00,000" and "2 lakh" worked out. */
export function numbersIn(s: string): Set<number> {
  const out = new Set<number>();
  const low = digits(s).toLowerCase();
  for (const m of low.matchAll(/\d+(?:(?:[.,'\u202f]|\s(?=\d{3}\b))\d+)*/g)) {
    const raw = m[0];
    if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(raw)) {
      for (const part of raw.split('.')) out.add(Number(part));
      continue;
    }
    const n = readAmount(raw);
    if (n === undefined) continue;
    const label = /^\s*([a-z]+)\b/.exec(low.slice(m.index! + raw.length))?.[1];
    const scale = SCALE[label ?? ''];
    if (!scale || label === 'm' || label === 'l') out.add(n);
    if (scale) out.add(n * scale);
  }
  const words = low.split(/[^a-z]+/);
  words.forEach((w, i) => {
    const n = WORDS[w];
    if (n === undefined) return;
    const next = words[i + 1] ?? '';
    if (!SCALE[next]) out.add(n);
    if (n >= 20 && (WORDS[next] ?? 99) < 10) out.add(n + WORDS[next]!);
    if (SCALE[next]) out.add(n * SCALE[next]!);
  });
  // Lengths that are said without a number.
  if (/\bfortnight\b/.test(low)) for (const n of [1, 2, 14]) out.add(n);
  if (/\ban? (minute|hour|day|week|month|year|dozen)\b/.test(low)) out.add(1);
  if (/\bdozen\b/.test(low)) out.add(12);
  if (/\bhalf an hour\b/.test(low)) for (const n of [0.5, 30]) out.add(n);
  return out;
}

const fmt = (n: number): string => new Intl.NumberFormat('en', { maximumFractionDigits: 2 }).format(n);

export function showInstant(value: Extract<Value, { kind: 'instant' }>, label?: string): string {
  if (value.precision === 'day') {
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(
      new Date(`${value.iso}T00:00:00Z`),
    );
  }
  const local = wall(value);
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(local);
  const [h, m] = [local.getUTCHours(), local.getUTCMinutes()];
  const clock = `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  const zone = label?.includes('/') ? `${label.split('/').at(-1)!.replace(/_/g, ' ')} time` : label;
  return `${day}, ${clock}${value.zoneAssumed || !zone ? '' : ` ${zone}`}`;
}

export function showMoney(currency: string, min: number, max: number, bound?: Bound): string {
  const one = (n: number): string => {
    try {
      return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en', { style: 'currency', currency, currencyDisplay: 'narrowSymbol', maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
    } catch {
      return `${currency} ${fmt(n)}`;
    }
  };
  if (min === max) return max === 0 ? 'Free' : `${bound === 'about' ? 'About ' : ''}${one(max)}`;
  if (bound === 'limit' && min <= 1) return `Up to ${one(max)}`;
  if (bound === 'least' || max >= 1e15) return `${one(min)} or more`;
  return `${one(min)} to ${one(max)}`;
}
