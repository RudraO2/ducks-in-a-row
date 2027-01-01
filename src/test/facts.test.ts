import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Model } from '../engine/model.js';
import type { Fact, Room } from '../shared/room.js';
import { findMentions, left, readFact, retime, sameValue, shifted } from '../room/facts.js';
import { onlyKnownNumbers } from '../room/numbers.js';

const old = { kind: 'instant', iso: '2027-01-03T12:30:00.000Z', precision: 'minute', zone: 'Asia/Kolkata' } as const;
const room = { title: 'Test', zone: 'Asia/Kolkata' };
const today = new Date('2026-12-31T06:00:00Z');
const says = (value: object): Model => ({ ask: async () => ({ topic: 'Closes', question: 'When?', value: { type: 'date', date: null, time: null, zone: null, min: null, max: null, unit: null, currency: null, bound: 'exact', short: '', ...value } }) }) as unknown as Model;
const none = { ask: async () => Promise.reject(new Error('down')) } as unknown as Model;
const read = (words: string, model: Model) => readFact(model, room, { topic: 'Closes', question: 'When?', value: words, old: '3 Jan 2027, 6:00 pm IST', oldTyped: old }, today);

test('a shift is worked out by code, without a model', async () => {
  const cases: [string, string][] = [
    ['2 hours later', '2027-01-03T14:30:00.000Z'],
    ['extend by 30 min', '2027-01-03T13:00:00.000Z'],
    ['one day earlier', '2027-01-02T12:30:00.000Z'],
    ['+3h', '2027-01-03T15:30:00.000Z'],
  ];
  for (const [words, iso] of cases) {
    const told = await read(words, none);
    assert.equal(told.typed?.kind === 'instant' && told.typed.iso, iso, words);
  }
  assert.equal(shifted('9 pm', old), undefined);
  assert.equal(shifted('team of 5 people', old), undefined);
});

test('a full stop typed behind a value is not part of it', async () => {
  for (const [words, value] of [['Up to 5 people.', 'Up to 5 people'], ['€48.', '€48'], ['Until 9 p.m.', 'Until 9 p.m.'], ['Laptops only. No tablets.', 'Laptops only. No tablets.']] as const) {
    assert.equal((await readFact(none, room, { topic: 'Rule', question: 'Which?', value: words }, today)).value, value);
  }
});

test('a time alone keeps the day of the old value, also when the model picks another day', async () => {
  for (const words of ['9 pm same day', '9 pm', 'till 9:00 pm IST']) {
    const told = await read(words, says({ date: '2027-01-09', time: '21:00' }));
    assert.equal(told.typed?.kind === 'instant' && told.typed.iso, '2027-01-03T15:30:00.000Z', words);
  }
});

test('a time that was not typed is refused', async () => {
  const told = await read('moved to 4 Jan 9 pm', says({ date: '2027-01-04', time: '22:00' }));
  assert.equal(told.typed, undefined);
  const good = await read('moved to 4 Jan 9 pm', says({ date: '2027-01-04', time: '21:00' }));
  assert.equal(good.value, '4 Jan 2027, 9:00 pm IST');
});

test('a date in plain sight is read without the model, and an impossible one is not', async () => {
  for (const [typed, value] of [['4 Jan 2027, 8 pm', '4 Jan 2027, 8:00 pm IST'], ['January 5th at 21:30 IST', '5 Jan 2027, 9:30 pm IST'], ['4 Jan 12 am', '4 Jan 2027, 12:00 am IST']] as const) assert.equal((await read(typed, none)).value, value);
  for (const typed of ['31 Feb, 9 pm', '32 Jan', '4 Jan, 13 pm', '4 Jan 5 people']) assert.equal((await read(typed, none)).typed, undefined);
});

test('without the model the words stay as typed', async () => {
  assert.deepEqual(await read('to be announced', none), { topic: 'Closes', question: 'When?', value: 'to be announced' });
});

test('giving the time of a known day is a change', () => {
  assert.equal(sameValue({ value: '', typed: old }, { value: '', typed: { kind: 'instant', iso: '2027-01-03', precision: 'day' } }), false);
  assert.equal(sameValue({ value: '', typed: old }, { value: '', typed: { ...old } }), true);
});

test('reminders and tasks follow their fact, and a sent one goes out again for a later date', () => {
  const at = Date.now() + 5 * 864e5;
  const fact = (iso: string) => ({ id: 'f', value: 'x', typed: { kind: 'instant', iso, precision: 'minute' } });
  const r = {
    zone: 'Asia/Kolkata', facts: [fact(new Date(at).toISOString())],
    tasks: [{ id: 't', when: { factId: 'f', offset: -60 }, done: false }],
    reminders: [{ id: 'a', factId: 'f', offset: -60, state: 'waiting' }],
  } as unknown as Room;
  retime(r);
  assert.equal(r.reminders[0]!.due, new Date(at - 3_600_000).toISOString());
  r.reminders[0]!.state = 'sent';
  r.facts = [fact(new Date(at + 7_200_000).toISOString())] as Room['facts'];
  const moved = retime(r);
  assert.equal(moved.tasks.length, 1);
  assert.equal(r.tasks[0]!.moved!.from, new Date(at - 3_600_000).toISOString());
  assert.equal(r.reminders[0]!.state, 'waiting');
});

test('numbers in an answer need a source', () => {
  assert.equal(onlyKnownNumbers('Until 6:00 pm', ['3 Jan 2027, 6:00 pm IST']), true);
  assert.equal(onlyKnownNumbers('Up to 5 people', ['1 to 4 people']), false);
  assert.equal(left(3 * 3_600_000), '3 hours');
});

test('an answer may repeat what is known, and never a time or price that only the question said', () => {
  const ok = (answer: string, fact: string, asked = '') => onlyKnownNumbers(answer, [fact], asked);
  assert.ok(ok('Ja, bis 12 Uhr mittags.', '10 April 2027 at noon'));
  assert.ok(ok('Yes, until 12 pm.', '10 April 2027 at noon'));
  assert.ok(ok('Bis 18:00 Uhr.', '10 April 2027, 6 pm'));
  assert.ok(ok("Jusqu'à 18h00.", '10 April 2027, 6 pm'));
  assert.ok(ok('Until 12 am.', 'midnight'));
  assert.ok(!ok('Until 1 pm.', '10 April 2027 at noon'));
  assert.ok(!ok('Until 12 pm.', '10 April 2027, 3 pm'));
  assert.ok(!ok('Bis 18:30 Uhr.', '10 April 2027, 6 pm'));
  assert.equal(ok('Yes, the venue is step-free. A quiet room is available.', 'The venue is step-free; quiet room on request.'), true);
  assert.equal(ok('Arranca el 15 de enero de 2027 a las 18:00.', 'Starts 15 Jan 2027, 6:00 pm CET'), true);
  assert.equal(ok('Yes, 4 is fine. Teams have 1 to 5 people.', '1 to 5 people', 'we are 4, ok?'), true);
  // "No" opens an answer. In front of a noun it is a zero, and a zero needs a source.
  assert.equal(ok('No, teams can have 1 to 4 people.', '1 to 4 people', 'can we be 5?'), true);
  assert.equal(ok('There is no fee.', '1 to 4 people'), false);
  assert.equal(ok('There is no entry fee.', '1 to 4 people'), false);
  // "No" in the middle of a Spanish or Italian sentence is a "not", and "solo" is "only".
  assert.equal(ok('No, los grupos son de 2 a 5 personas, así que seis no caben.', '2 a 5 personas'), true);
  assert.equal(ok('Solo pueden ser 5 personas.', 'hasta 5 personas'), true);
  assert.equal(ok('Solo entries are fine.', 'up to 5 people'), false);
  assert.equal(ok('Feel free to ask once you are in the hall.', 'Hall B'), true);
  assert.equal(ok('Yes, until 9 pm.', '3 Jan 2027, 8:00 pm IST', 'open until 9 pm, right?'), false);
  assert.equal(ok('Yes, until 9.', '3 Jan 2027, 8:00 pm IST', 'open until 9 right?'), false);
  assert.equal(ok('Yes, it costs 500.', 'There is a fee', 'is it 500 rs?'), false);
  assert.equal(ok('Yes, on 4 Jan.', '3 Jan 2027', 'is it 4 jan?'), false);
  assert.equal(ok('There are 300 seats.', 'Seats are limited'), false);
});

test('an undecided "how many" is only answered by words with an amount in them', async () => {
  const fact = { id: 'team', topic: 'Team size', question: 'How many people can be in a team?', value: '', state: 'open', shown: true, source: { label: '' }, updatedAt: '', history: [] } satisfies Fact;
  const reads = (quote: string): Model => ({ deadline: Infinity, ask: async () => ({ mentions: [{ post: 'p', fact: 'team', quote }] }) }) as unknown as Model;
  const found = async (text: string, quote: string) => (await findMentions(reads(quote), [fact], [{ id: 'p', text, asked: 'can we be 5?' }])).get('p')!.map((m) => m.quote);
  assert.deepEqual(await found('Sorry, four at most.', 'four at most'), ['four at most']);
  assert.deepEqual(await found('No glue. Paper and tape only.', 'Paper and tape only'), []);
});
