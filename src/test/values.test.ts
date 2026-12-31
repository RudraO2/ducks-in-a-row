import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Value } from '../shared/types.js';
import { namesDay, nearestYear, tellsChange, toValue } from '../engine/extract.js';
import { compare, namesZone, numbersIn, readZone, showInstant, showMoney, toInstant } from '../engine/values.js';

const at = (day: string, time: string, zone: string): Value => ({ kind: 'instant', iso: toInstant(day, time, zone)!.toISOString(), precision: 'minute', zone });
const day = (iso: string): Value => ({ kind: 'instant', iso, precision: 'day' });
const money = (min: number, max = min, bound?: 'limit' | 'about', currency = 'INR'): Value => ({ kind: 'money', currency, min, max, ...(bound && { bound }) });

test('one moment in two time zones is the same', () => {
  assert.equal(compare(at('2026-12-28', '13:30', 'America/New_York'), at('2026-12-29', '00:00', 'Asia/Kolkata')), 'same');
  assert.equal(compare(at('2026-12-30', '20:00', 'Asia/Kolkata'), at('2027-01-01', '20:00', 'Asia/Kolkata')), 'different');
});

test('EST written in summer still means New York time', () => {
  assert.equal(toInstant('2026-07-01', '12:00', readZone('EST')!)!.toISOString(), '2026-07-01T16:00:00.000Z');
});

test('a day and a time on that day fit together, and midnight fits both days', () => {
  assert.equal(compare(day('2026-12-30'), at('2026-12-30', '20:00', 'Asia/Kolkata')), 'same');
  assert.equal(compare(day('2026-12-29'), at('2026-12-30', '20:00', 'Asia/Kolkata')), 'different');
  assert.equal(compare(day('2026-03-05'), at('2026-03-05', '24:00', 'UTC')), 'same');
});

test('a time without a zone does not prove a clash when a zone could explain it', () => {
  const open: Value = { kind: 'instant', iso: '2026-03-01T18:00:00.000Z', precision: 'minute', zoneAssumed: true };
  assert.equal(compare(open, at('2026-03-01', '23:59', 'America/New_York')), 'unknown');
  assert.equal(compare(open, at('2026-03-04', '18:00', 'UTC')), 'different');
});

test('limits, amounts and lengths', () => {
  assert.equal(compare(money(0, 20_000, 'limit'), money(25_000)), 'different');
  assert.equal(compare(money(0, 20_000, 'limit'), money(0, 25_000, 'limit')), 'different');
  assert.equal(compare(money(1000), money(1050, 1050, 'about')), 'same');
  assert.equal(compare(money(10), money(10, 10, undefined, 'USD')), 'unknown');
  assert.equal(compare({ kind: 'duration', minMinutes: 1440, maxMinutes: 1440 }, { kind: 'duration', minMinutes: 2880, maxMinutes: 2880 }), 'different');
});

test('two spans with another upper end are two rules, and free is free in any currency', () => {
  const people = (min: number, max: number, bound?: 'range' | 'limit'): Value => ({ kind: 'number', min, max, unit: 'people', ...(bound && { bound }) });
  assert.equal(compare(people(1, 4, 'limit'), people(1, 5, 'range')), 'different');
  assert.equal(compare(people(1, 4, 'range'), people(0, 4, 'limit')), 'same');
  assert.equal(compare(people(3, 5, 'range'), people(4, 4)), 'same');
  assert.equal(compare(money(0), money(0, 0, undefined, '?')), 'same');
});

test('numbers are found in digits, words and Indian notation', () => {
  assert.ok(numbersIn('₹1,00,000 in prizes').has(100_000));
  assert.ok(numbersIn('two lakh rupees').has(200_000));
  assert.ok(numbersIn('₹25K').has(25_000));
  assert.ok(numbersIn('twenty five teams').has(25));
  assert.ok(!numbersIn('14 members').has(4));
});

const raw = { type: 'text', date: null, time: null, zone: null, min: null, max: null, unit: null, currency: null, bound: 'exact', short: 'x' } as const;

test('a value whose number is not in the quote is refused', () => {
  assert.equal(toValue({ ...raw, type: 'money', min: 25_000, max: 25_000, currency: 'INR' }, 'Up to ₹20,000 for 1st'), undefined);
  assert.equal(toValue({ ...raw, type: 'date', date: '2027-01-02', time: '20:00', zone: 'IST' }, 'closes Jan 1, 8 pm IST'), undefined);
  assert.deepEqual(toValue({ ...raw, type: 'money', min: 0, max: 0, currency: 'INR' }, 'Registering and submitting cost nothing'), { kind: 'money', currency: 'INR', min: 0, max: 0 });
});

test('a year or day in a quote outweighs other numbers nearby', () => {
  const date = { ...raw, type: 'date', date: '2027-03-06', time: '18:00' } as const;
  assert.equal(toValue(date, 'Doors close at 6 pm'), undefined);
  for (const quote of ['6 March 2026', '14 March 2027, 6 pm', '2027-03-14 at 6 pm', '14/03/2027 at 6 pm']) {
    assert.equal(toValue(date, quote, '6 March 2027'), undefined, quote);
  }
});

test('local amounts stay whole and unrelated numbers cannot supply a price', () => {
  for (const [text, n] of [['1,999', 1999], ['1.999,00', 1999], ['19.99', 19.99], ['1,00,000', 100000]] as const) {
    assert.deepEqual([...numbersIn(text)], [n]);
    assert.equal(toValue({ ...raw, type: 'money', min: n, max: n }, '€' + text)?.kind, 'money');
  }
  for (const quote of ['2 tickets cost $19.99', '$2,000', '₹2 lakh']) {
    assert.equal(toValue({ ...raw, type: 'money', min: 2, max: 2 }, quote), undefined);
  }
});

test('a day without a year means the closest one', () => {
  assert.equal(nearestYear('2026-01-01', 'Jan 1, 8:00 PM', '2026-12-31'), '2027-01-01');
  assert.equal(nearestYear('2024-01-01', 'Jan 1, 2024', '2026-12-31'), '2024-01-01');
  assert.equal(nearestYear('2027-03-14', '14 March', '2026-12-31'), '2027-03-14');
  assert.equal(nearestYear('2027-11-10', 'November 10', '2026-12-31'), '2027-11-10');
});

test('values are shown the way people write them', () => {
  assert.equal(showMoney('INR', 0, 20_000, 'limit'), 'Up to ₹20,000');
  assert.equal(showMoney('INR', 0, 0), 'Free');
  const v = at('2027-01-01', '20:00', 'Asia/Kolkata');
  assert.equal(v.kind === 'instant' && showInstant(v, 'IST'), '1 Jan 2027, 8:00 pm IST');
});

test('a number with separators is one number', () => {
  assert.deepEqual([...numbersIn('Fee: ₹20,000')], [20_000]);
  assert.ok(numbersIn('30.12.2026').has(12));
  assert.ok(numbersIn('1.500').has(1500));
  assert.equal(toValue({ ...raw, type: 'money', min: 0, max: 0, currency: 'INR' }, 'Fee: ₹20,000'), undefined);
  assert.equal(toValue({ ...raw, type: 'money', min: 0, max: 0, currency: 'INR' }, 'Fee: ₹0')?.kind, 'money');
});

test('month, clock and zone must be written on the page', () => {
  const quote = 'Entries close 14 March 2027, 6 pm IST';
  assert.equal(toValue({ ...raw, type: 'date', date: '2027-04-14', time: '18:00', zone: 'IST' }, quote), undefined);
  assert.deepEqual(toValue({ ...raw, type: 'date', date: '2027-03-14', time: '21:00', zone: 'IST' }, quote), { kind: 'instant', iso: '2027-03-14', precision: 'day' });
  const guessed = toValue({ ...raw, type: 'date', date: '2027-03-14', time: '18:00', zone: 'UTC' }, quote);
  assert.ok(guessed?.kind === 'instant' && guessed.zoneAssumed);
  const right = toValue({ ...raw, type: 'date', date: '2027-03-14', time: '18:00', zone: 'IST' }, quote);
  assert.ok(right?.kind === 'instant' && right.iso === '2027-03-14T12:30:00.000Z');
  assert.ok(toValue({ ...raw, type: 'date', date: '2027-03-14', time: '23:59', zone: null }, 'by 14 March, end of day')?.kind === 'instant');
});

test('times and zones that do not exist are refused', () => {
  assert.equal(toInstant('2027-03-14', '24:30', 'UTC'), undefined);
  assert.equal(toInstant('2027-03-14', '02:30', 'America/New_York'), undefined);
  assert.equal(readZone('UTC+99:90'), undefined);
  assert.equal(readZone('UTC+5:30'), '+05:30');
});

test('5 MB and 5 GB are not one limit, and 1 GB is 1000 MB', () => {
  const size = (max: number, unit: string): Value => ({ kind: 'number', min: 0, max, unit, bound: 'limit' });
  assert.equal(compare(size(5, 'MB'), size(5, 'GB')), 'different');
  assert.equal(compare(size(1000, 'MB'), size(1, 'GB')), 'same');
  assert.equal(compare(size(5, 'pages'), size(5, 'MB')), 'unknown');
  assert.equal(compare(size(5, 'people'), size(5, 'members')), 'same');
});

test('the day of the month is not a clock time', () => {
  const quote = 'February 02, 2027 1:00 PM Org Application Deadline';
  assert.deepEqual(toValue({ ...raw, type: 'date', date: '2027-02-02', time: '14:00', zone: null }, quote), { kind: 'instant', iso: '2027-02-02', precision: 'day' });
  const one = toValue({ ...raw, type: 'date', date: '2027-02-02', time: '13:00', zone: 'America/New_York' }, quote, '', `${quote}. All times in America/New_York`);
  assert.ok(one?.kind === 'instant' && one.iso === '2027-02-02T18:00:00.000Z' && showInstant(one, 'America/New_York') === '2 Feb 2027, 1:00 pm New York time');
});

test('a zone counts when the page names it in any of its names', () => {
  assert.ok(namesZone('All times in America/New_York timezone', 'ET', 'America/New_York'));
  assert.ok(namesZone('8 pm IST', 'IST', 'Asia/Kolkata'));
  assert.ok(!namesZone('We meet at 8 pm', 'ET', 'America/New_York'));
  assert.ok(namesZone('at 20:00 (UTC +5:30)', 'UTC+5:30', '+05:30'));
});

test('a clock time may stand away from its day, if the page names that day', () => {
  const at = { type: 'date', short: '', min: null, max: null, unit: null, currency: null, bound: 'exact', date: '2027-12-18', time: '05:40', zone: null } as const;
  const quote = 'The boat leaves at 05:40';
  assert.equal(toValue(at, quote, '', `Sunrise trip, 18 December 2027\n\n${quote}`)?.kind, 'instant');
  assert.equal(toValue(at, quote, '', `Sunrise trip, 11 December 2027\n\n${quote}`), undefined);
});

test('lengths said without a number', () => {
  assert.ok(numbersIn('lasts a fortnight').has(14));
  assert.ok(numbersIn('a dozen seats').has(12));
  assert.ok(numbersIn('takes an hour').has(1));
  assert.ok(!numbersIn('a day out').has(2));
});

test('a stamp that says when a page was saved is no change of plan', () => {
  for (const t of ['Updated On: 29 Dec 26, 10:09 AM EST', 'Last updated: 2026-12-29', 'Page last modified on Monday', 'Updated an hour ago', 'The data on this page gets updated every 15 minutes.']) assert.equal(tellsChange(t), false, t);
  for (const t of ['We moved kickoff by a day', 'Updated: the deadline is extended to 5 Jan', 'The updated deadline is 5 Jan', 'Last updated 29 Dec. The venue has changed']) assert.equal(tellsChange(t), true, t);
});

test('a span that names its month once gives both of its days', () => {
  for (const words of ['Application period: March 15–30, 2027, at 18:00 UTC', '15–30 March 2027', 'March 15th through the 30th', 'March 15-30 at 18:00 UTC', 'March 15–30\nApply now'])
    for (const date of ['2027-03-15', '2027-03-30']) assert.ok(namesDay(words, date), `${words} ${date}`);
  const end = { ...raw, type: 'date' as const, date: '2027-03-30', time: '18:00', zone: 'UTC' };
  assert.deepEqual(toValue(end, 'Application period: March 15–30, 2027, at 18:00 UTC'), { kind: 'instant', iso: '2027-03-30T18:00:00.000Z', precision: 'minute', zone: 'UTC' });
  for (const [words, date] of [['March 15–30', '2027-03-20'], ['March 15 - 18:00 UTC', '2027-03-18'], ['March 1 - 5 pm', '2027-03-05'], ['March 15 to 30 people', '2027-03-30']] as const)
    assert.equal(namesDay(words, date), false, words);
});
