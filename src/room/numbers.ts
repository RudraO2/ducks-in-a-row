import type { Value } from '../shared/types.js';
import { digits, numbersIn } from '../engine/values.js';

/**
 * Every number in what we write has to come from somewhere: a rule, the question, or the message it replaces. But one
 * number has many faces, and a right "bis 18 Uhr" must not be thrown away because the rule says "6 pm".
 */

/** "A room", "step-free", "feel free" and "once you are in" are not numbers, "2 rooms" is. "No" is an answer or a plain "not", and only "no fee" is a zero. */
const NO_NUMBER = /\b(?:an?|one|una?|uno|uma?|ein|eine|een)\b|\p{L}+-free\b|\bfeel free\b|\bonce(?=\s+(?:you|we|they|it|the|your|that)\b)|\bno\b(?!\s+(?:\p{L}+\s+)?(?:fees?|costs?|charges?|price|payment|limit)\b)/giu;
/** In Spanish and Italian "solo" is "only", and "once" is eleven. */
const ROMANCE = /[¿¡ñáéíóúàèìòùãõ]|\b(?:el|los|las|que|para|del|pueden|puede|il|gli|che|sono|della)\b/i;
/** The numbers a text says. "18:00", "18h00" and "18.00 Uhr" are 18, "half an hour" is 30, "an hour and a half" is 1.5. */
const counted = (s: string): Set<number> =>
  numbersIn(
    (ROMANCE.test(s) ? s.replace(/\b(?:solo|once)\b/gi, ' ') : s)
      .replace(/\b(\d{1,2})\.(\d\d)(?=\s?(?:uhr|h|hrs?|wib|wita|wit)\b)/gi, '$1:$2')
      .replace(/\b(\d{1,2})[:h]00\b/gi, '$1')
      .replace(/\bhalf[ -](?:an )?hour\b/gi, '30 minutes')
      .replace(/\b(?:(?:an?|one) )?(hour|minute|day) and a half\b|\bone and a half (?=(?:hour|minute|day)s\b)/gi, ' 1.5 $1 ')
      .replace(/\b(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten) and a half\b/gi, (_, n: string) => ` ${[...numbersIn(n)][0]! + 0.5} `)
      .replace(NO_NUMBER, ' '),
  );

const HALF_DAY = /\b(\d{1,2})(?:[:.](\d\d))?\s*([ap])\.?\s?m\b/gi;
/** Times with an am or a pm, on a 24-hour clock. */
const hoursIn = (s: string): number[] => [...s.matchAll(HALF_DAY)].map(([, h, , half]) => (Number(h) % 12) + (half!.toLowerCase() === 'p' ? 12 : 0));
const withoutHours = (s: string): string => s.replace(HALF_DAY, (_, __, minutes?: string) => (minutes && minutes !== '00' ? ` ${minutes} ` : ' '));

interface Known {
  plain: Set<number>;
  /** Times of the day that may be said with an am or a pm. */
  hours: Set<number>;
}
const LATE = /\b(?:evening|afternoon|night|abends?|nachmittags?|soir|apr[eè]s-midi|tarde|noche|noite|sera|pomeriggio|avonds?|shaam|raat|malam|sore)\b/i;
/** All the ways to say the numbers in these texts: 9 pm is also 21 Uhr, 18:00 is also 6 pm, and noon is 12. */
function sayable(texts: string[]): Known {
  const [plain, hours] = [new Set<number>(), new Set<number>()];
  for (const s of texts) {
    for (const h of hoursIn(s)) hours.add(h), plain.add(h);
    // "Lunch is 1 to 2" leaves open which half of the day, so "1 pm" is fine. After "9 pm", "9 am" is not.
    for (const n of counted(withoutHours(s))) {
      plain.add(n);
      if (n > 24 || !Number.isInteger(n)) continue;
      for (const h of n > 12 ? [n % 24] : [n % 12, (n % 12) + 12]) hours.add(h);
      if (n < 12 && LATE.test(s)) plain.add(n + 12);
    }
    for (const [, h] of s.matchAll(/\b(1[3-9]|2[0-3])(?:[:.h]\d\d\b|\s?(?:h|hrs?|uhr)\b)/gi)) plain.add(Number(h) - 12);
    if (/\b(?:noon|midday|mittags?|midi|mezzogiorno|meio-dia|mediod[ií]a)\b/i.test(s)) hours.add(12), plain.add(12);
    if (/\b(?:midnight|mitternacht|minuit|mezzanotte|meia-noite|medianoche)\b/i.test(s)) hours.add(0), [0, 12, 24].forEach((n) => plain.add(n));
    for (const n of [...numbersIn(s), ...counted(s)]) plain.add(n);
  }
  return { plain, hours };
}
/** The first number in a text that is not known, as a person would say it. */
function invented(text: string, known: Known): string | undefined {
  const hour = hoursIn(text).find((h) => !known.hours.has(h));
  if (hour !== undefined) return `${hour % 12 || 12} ${hour < 12 ? 'am' : 'pm'}`;
  return [...counted(withoutHours(text))].find((n) => !known.plain.has(n))?.toString();
}

/** An hour and a half is also 90 minutes and 1 h 30, and 90 seconds are 1 minute and 30 seconds. To be added to the grounds. */
export function sayings(value: Value | undefined): string {
  if (value?.kind !== 'duration') return '';
  const all = [value.minMinutes, value.maxMinutes].flatMap((m) => [m, m / 60, m / 1_440, m / 10_080, ...(m < 10 ? [m * 60] : []), ...(m % 1 ? [Math.floor(m), Math.round((m % 1) * 60)] : []), ...(m > 60 ? [Math.floor(m / 60), m % 60] : [])]);
  return [...new Set(all)].filter((n) => n > 0 && Number.isInteger(Math.round(n * 1e6) / 1e4)).join(', ');
}

/**
 * A head count from the question may be said again ("yes, 4 is fine"), but never a time, a date or a price: "until 9 pm,
 * right?" must not turn into "yes, 9 pm".
 */
const headCounts = (asked: string): string => asked.replace(/[$€£₹]\s?\d[\d.,]*|\d[\d.,:]*\s*(?:[ap]\.?\s?m\b|[$€£₹%]|(?:rs|inr|usd|eur|h|hrs?|hours?|baje|uhr|st|nd|rd|th|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b)|(?:rs\.?|inr|usd|eur|at|by|until|till|um|bis|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*\d[\d.,:]*|\d+[:/.]\d+/gi, ' ');

export function onlyKnownNumbers(answer: string, grounds: string[], asked = ''): boolean {
  const known = sayable(grounds.map(digits));
  for (const [n] of headCounts(digits(asked)).matchAll(/\b\d{1,2}\b/g)) known.plain.add(Number(n));
  return invented(digits(answer), known) === undefined;
}

interface Rules {
  /** What each changed rule said, and what it says now. */
  changed: [from: string, to: string][];
  /** Everything that is true today. */
  now: string[];
}
/**
 * For a message that was written again after a rule changed. Every number in it must come from somewhere, and a number
 * that only the old rule had must be gone. Returns what is wrong in plain words, for the second try.
 */
export function wrongNumber(text: string, before: string, asked: string, rules: Rules): string | undefined {
  return faulty(digits(text), digits(before), digits(asked), { changed: rules.changed.map(([from, to]) => [digits(from), digits(to)]), now: rules.now.map(digits) });
}
function faulty(text: string, before: string, asked: string, rules: Rules): string | undefined {
  const strange = invented(text, sayable([...rules.now, asked, before]));
  if (strange) return `the number ${strange} is in no rule, not in the question and not in the message. Say it without that number`;
  const people = [...counted(headCounts(asked))].filter((n) => n < 100).join(' ');
  const [today, said] = [sayable([...rules.now, people]), sayable([asked])];
  // "4 judges, and at most 4 in a team" keeps one of its two fours.
  const times = (s: string, n: number): number => (s.match(/\d+(?:[.,]\d+)*|\p{L}+/gu) ?? []).filter((w) => counted(w).has(n)).length;
  const all = (s: string): number[] => [...counted(s), ...hoursIn(s)];
  for (const [from, to] of rules.changed) {
    // "Is it 6 pm?" must not become "yes, 6 pm". Next to the new time, "6 pm is early enough" is fine.
    const told = all(to).some((n) => !all(from).includes(n) && all(text).includes(n));
    const now = (known: 'plain' | 'hours', n: number): boolean => today[known].has(n) || (told && said[known].has(n));
    const over = all(from).find((n) => !now('plain', n) && times(text, n) >= Math.max(1, times(before, n)));
    if (over !== undefined) return `it still has the number ${over} of the old rule`;
    const late = hoursIn(from).find((h) => !now('hours', h) && hoursIn(text).filter((x) => x === h).length >= Math.max(1, hoursIn(before).filter((x) => x === h).length));
    if (late !== undefined) return `it still has ${late % 12 || 12} ${late < 12 ? 'am' : 'pm'} of the old rule`;
  }
  return undefined;
}
