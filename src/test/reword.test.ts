import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Model } from '../engine/model.js';
import { sayings, wrongNumber } from '../room/numbers.js';
import { asWritten, bothWays, fill, leans, onceOnly, review, stutters, switched, type Said, flipped } from '../room/reword.js';
import type { Room } from '../shared/room.js';

const room = {
  title: 'Pond Days', about: 'A weekend', facts: [
    { id: 'team', topic: 'Team size', question: 'How big can a team be?', value: '1 to 4 people', state: 'set', history: [] },
    { id: 'fee', topic: 'Entry fee', question: 'What does it cost?', value: 'Free', state: 'set', history: [] },
  ],
} as unknown as Room;
const told = { team: { topic: 'Team size', question: 'How big can a team be?', value: 'Up to 5 people' } };
const said: Said = { id: 'p', text: 'Teams can have 1 to 4 people, so a team of 5 is not allowed. https://ducks.example/rules', asked: 'Can a team have 5 people?' };
const LINK = ' https://ducks.example/rules';
const says = (...answers: (string | Error | undefined)[]) => {
  const asked: string[] = [];
  const model = { deadline: Infinity, ask: async (_: unknown, __: string, words: string) => {
    asked.push(words);
    const next = answers.length ? answers.shift() : new Error('down');
    if (next instanceof Error) throw next;
    return { messages: next === undefined ? [] : [{ id: 'p', rules: ['team', 'made up'], text: next, turned: true }] };
  } } as unknown as Model;
  return { asked, run: (message: Said = said) => review(model, room, [message], told, () => '1 to 4 people') };
};

test('a value fits into the middle of a sentence, and a name keeps its letter', () => {
  assert.equal(fill('Teams can have {new1}. {new1}!', '{new1}', 'Up to 5 people'), 'Teams can have up to 5 people. Up to 5 people!');
  assert.equal(fill('{new1} is fine. {new1}', '{new1}', 'up to 5 people'), 'Up to 5 people is fine. Up to 5 people');
  assert.equal(fill('We meet in {new1}', '{new1}', 'Hall B'), 'We meet in Hall B');
  assert.equal(fill('Closes {new1}', '{new1}', '10 Jan, 6 pm'), 'Closes 10 Jan, 6 pm');
  assert.equal(asWritten('Teams can have up to 5 people', 'Up to 5 people'), 'up to 5 people');
  assert.equal(asWritten('we meet in hall B', 'Hall B'), undefined);
});

test('a unit is said once, whoever brought it', () => {
  assert.equal(onceOnly('Teams can have {new1} people. See you', '{new1}', 'up to 5 people'), 'Teams can have {new1}. See you');
  assert.equal(onceOnly('Up to {new1} members', '{new1}', '5 people'), 'Up to {new1}');
  assert.equal(onceOnly('You have {new1} to build', '{new1}', '48 hours'), 'You have {new1} to build');
  assert.ok(stutters('Yes, up to up to 6 people.'));
  assert.ok(!stutters('Teams of up to 5, up from 4.'));
});

test('an answer is written again as a whole, and the question goes along', async () => {
  const m = says(`Yes, a team can have up to 5 people.${LINK}`);
  const { fixed, refused, read } = await m.run();
  assert.deepEqual(fixed.get('p'), { text: `Yes, a team can have up to 5 people.${LINK}`, turned: true });
  assert.equal(refused.size, 0);
  assert.ok(read.has('p'));
  assert.match(m.asked[0]!, /Can a team have 5 people/);
  assert.match(m.asked[0]!, /"old":"1 to 4 people","new":"Up to 5 people"/);
  assert.match(m.asked[0]!, /"still":"Free"/);
  // Nobody had asked, so there is nobody to call.
  assert.equal((await says('Teams can have up to 5 people.').run({ id: 'p', text: 'Teams can have 1 to 4 people.' })).fixed.get('p')!.turned, false);
});

test('a message that is still true is read and left alone', async () => {
  for (const same of [undefined, said.text]) {
    const { fixed, refused, read } = await says(same).run();
    assert.deepEqual([fixed.size, refused.size, read.has('p')], [0, 0, true]);
  }
  assert.equal((await says(new Error('down')).run()).read.size, 0, 'nobody has read it, so the caller has to look itself');
});

test('a message with the old value in it is asked about once more, because it may be about last year', async () => {
  const last: Said = { id: 'p', text: 'Last year teams had 1 to 4 people.', holds: '1 to 4 people' };
  const quiet = says(undefined, undefined);
  const { fixed, refused, read } = await quiet.run(last);
  assert.deepEqual([fixed.size, refused.size, read.has('p'), quiet.asked.length], [0, 0, true, 2]);
  const overlooked = says(undefined, 'Teams have up to 5 people.');
  assert.equal((await overlooked.run({ ...last, text: 'Teams have 1 to 4 people.' })).fixed.get('p')!.text, 'Teams have up to 5 people.');
  assert.match(overlooked.asked[1]!, /you left it out, but it says/);
});

test('another language is pointed out once, and the second answer stands, because small words can mislead', async () => {
  const before: Said = { id: 'p', text: 'No, 4 is the maximum for a team.', asked: 'can we be five?' };
  const m = says('Haan, aap log team mein ho sakte hain.', 'Haan, aap log ek team mein ho sakte hain.');
  const { fixed, refused } = await m.run(before);
  assert.match(m.asked[1]!, /another language/);
  assert.deepEqual([fixed.get('p')?.text, refused.size], ['Haan, aap log ek team mein ho sakte hain.', 0]);
});

test('an answer that says no and yes is none', () => {
  for (const bad of ["No, it's €275 a head. Yes, €280 covers one place.", 'Haan, ho jayega. Nahi, 5 log max.', 'Non, 4 au maximum. Oui, vous pouvez venir.']) assert.ok(bothWays(bad), bad);
  for (const good of ['No, 4 is the maximum.', 'Yes, 5 is fine. Nobody has to split up.', 'Yes, 5 is fine. No need to split up.', 'No worries, a team can have up to 5 people.', 'Yes. Now go and build something!', 'Não, o máximo é 5.', 'No, los grupos son de 2 a 5. Si solo tienen hora y media, no les alcanza.', 'No, ocho no caben. Ya son cinco por grupo.']) assert.ok(!bothWays(good), good);
});

test('an answer stays in its language', () => {
  for (const [before, after] of [
    ["No, you'll need at least one more person on the booking.", 'Haan, aap akele ke liye bhi book kar sakte ho.'],
    ['No, per quello devi andare al cancello rosso, non al blu.', 'Yes, check-in is at the blue gate.'],
    ['Sure, bring them along and roll away. You can use the ones you have.', 'Nee, in het toernooi mogen alleen de dobbelstenen die wij leveren gebruikt worden.'],
    ['Ja, så er der endda plads til én mere.', 'No, there can only be six of you in one group.'],
    ['Tak, w jednej drużynie może być pięć osób.', 'No, a team can have up to four people.'],
    ['हाँ, चार लोग एक टीम में हो सकते हैं।', 'Yes, four people can be in one team.'],
  ] as const) assert.ok(switched(before, after), after);
  for (const [before, after] of [
    ['No, 4 is the maximum.', 'Yes, a team can have up to 5 people.'],
    ['Haan, dhai sau lagenge poori team ke.', 'Nahi, chaar sau lagenge poori team ke.'],
    ['Sí, los seis caben en el mismo grupo.', 'No, los grupos son de 2 a 5 personas.'],
    ['Nein, zu zweit seid ihr schon voll.', 'Ja, ihr könnt noch jemanden dazunehmen.'],
    ['Nope.', 'Yes, that is fine.'],
    ['No, dos de vosotros os quedaríais sin pase gratuito.', 'Sí, los cuatro podéis entrar con pase gratis.'],
    ['Ja, så er der endda plads til én mere.', 'Nej, der må højst være 6 ryttere i hver gruppe, så I er syv og kan ikke starte i samme gruppe.'],
    ['हाँ, चार लोग हो सकते हैं।', 'नहीं, एक टीम में तीन लोग ही हो सकते हैं।'],
  ] as const) assert.ok(!switched(before, after), after);
});

test('new words that can not be trusted are asked for once more, with the reason, then left to the caller', async () => {
  const good = `Yes, 5 is fine.${LINK}`;
  const bad: [string, RegExp][] = [
    [`Teams can have 1 to 4 people.${LINK}`, /number 1 of the old rule|number 4 of the old rule/],
    [`Up to 5 people, and you have until 9 pm.${LINK}`, /number 9|9 is in no rule|is in no rule/],
    ['Yes, 5 is fine. https://other.example', /links/],
    ['Yes, 5 is fine.', /links/],
    [`Yes, up to up to 5 people.${LINK}`, /twice/],
    [JSON.stringify({ question: 'Can a team have 5 people?', we_said: `Yes, 5 is fine.${LINK}` }), /plain message|links/],
    [`No, a team can have up to 5 people. Yes, 5 is fine.${LINK}`, /no and yes/],
    [`Yes, 5 is fine. ${'Really. '.repeat(50)}${LINK}`, /longer/],
  ];
  for (const [text, why] of bad) {
    const m = says(text, good);
    assert.equal((await m.run()).fixed.get('p')?.text, good, text);
    assert.match(/"refused":"([^"]+)"/.exec(m.asked[1]!)![1]!, why);
    const twice = await says(text, text).run();
    assert.deepEqual([twice.fixed.size, twice.refused.get('p')], [0, { rules: ['team'], turned: true }], text);
    // It was wrong the first time, so silence the second time does not make it true.
    assert.deepEqual((await says(text, undefined).run()).refused.get('p')?.rules, ['team']);
  }
});

test('every number in new words comes from a rule, the question or the message', () => {
  const rules = { changed: [['1 to 4 people', 'Up to 5 people'], ['10 Jan, 6:00 pm', '10 Jan, 9:00 pm']] as [string, string][], now: ['Up to 5 people', '10 Jan, 9:00 pm', 'Free'] };
  const wrong = (text: string, before: string, asked = ''): string | undefined => wrongNumber(text, before, asked, rules);
  assert.equal(wrong('Yes, a team of five is fine.', 'No, four at most.', 'Can we be 5?'), undefined);
  assert.equal(wrong('Entries close on 10 Jan at 9 pm.', 'Entries close on 10 Jan at 6 pm.'), undefined, 'the day stays, only the hour moved');
  assert.match(wrong('Entries close at 6 pm.', 'Entries close at 6 pm today.')!, /6 of the old rule/);
  assert.match(wrong('That is 3 hours later.', 'Entries close at 6 pm.')!, /3 is in no rule/);
  assert.match(wrong('No, four at most.', 'No, four at most.')!, /4 of the old rule/);
  // One of the two fours was never about teams.
  assert.equal(wrong('There are 4 judges, and a team can have up to 5 people.', 'There are 4 judges, and a team can have 4 people.'), undefined);
  assert.match(wrong('There are 4 judges, and a team can have 4 people.', 'There are 4 judges, and a team can have 4 people.')!, /4 of the old rule/);
});

test('a no that became a yes is news for that person, also when the model forgets to say so', () => {
  assert.ok(flipped('Nie, już macie komplet.', 'Tak, czwarta osoba się zmieści.'));
  assert.ok(flipped('Yes, that’s the place.', 'No, it’s Room 6.'));
  assert.ok(flipped('Sorry, we don’t take zip jobs.', 'Yes, we can take it.'));
  assert.ok(!flipped('Yes, up to 4.', 'Yes, up to 5.'));
  assert.ok(!flipped('No problem, bring it.', 'Yes, bring it.'));
  assert.ok(!flipped('Noon is the latest.', 'Yes, 3 pm.'));
  assert.ok(!flipped('We meet in Room 2.', 'No, in Room 3.'));
});

test('one number has many faces, and only a strange one is refused', () => {
  const wrong = (text: string, now: string, old = '8 April at 5 pm', before = 'x', more = ''): string | undefined => wrongNumber(text, before, '', { changed: [[old, now]], now: [now, more] });
  for (const [text, now] of [
    ['Ja, bis 12 Uhr mittags.', '10 April at noon'], ['Yes, until 12 pm.', '10 April at noon'], ['Hasta las 12:00 del mediodía.', '10 April at noon'],
    ['Until 12 am.', '10 April at midnight'], ['Bis 24 Uhr.', '10 April at midnight'],
    ['Bis 18:00 Uhr.', '10 April, 6 pm'], ["Jusqu'à 18h00.", '10 April, 6 pm'], ['Bis 18.30 Uhr.', '10 April, 6:30 pm'],
    ['Until 6 pm.', '14 September pukul 18.00 WIB'], ['Renew by 6 pm.', 'Le 8 octobre à 18 h'], ['6 baje tak.', '18:00'],
    ['Until 9:30 p.m. on 12 October.', 'El 12 de octubre a las 9:30 de la noche'], ['Hasta las 9:30 p. m.', '12 October, 9.30 pm'], ['Bis 21:30 Uhr.', 'El 12 de octubre a las 9:30 de la noche'],
    ['You can book up to 30 minutes.', 'Up to half an hour per repair'], ['Half an hour per repair.', '30 minutes'],
  ] as const) assert.equal(wrong(text, now), undefined, `${text} | ${now}`);
  assert.equal(wrong('90 minutos por sesión.', 'Hora y media por sesión', '2 horas', 'x', sayings({ kind: 'duration', minMinutes: 90, maxMinutes: 90 })), undefined);
  assert.equal(wrong('An hour and a half.', '90 minutes', '2 hours', 'x', sayings({ kind: 'duration', minMinutes: 90, maxMinutes: 90 })), undefined);
  assert.equal(wrong('Up to 90 seconds.', 'Up to a minute and a half', 'One minute', 'x', sayings({ kind: 'duration', minMinutes: 0, maxMinutes: 1.5 })), undefined);
  const seconds = sayings({ kind: 'duration', minMinutes: 0, maxMinutes: 1.5 });
  assert.equal(wrong('The longest is 1 minute and 30 seconds, so 1:30.', 'Up to 90 seconds', 'One minute', 'x', seconds), undefined);
  assert.match(wrong('The longest is 1 minute and 40 seconds.', 'Up to 90 seconds', 'One minute', 'x', seconds)!, /40 is in no rule/);
  assert.equal(wrongNumber('Yes, 3.5 minutes is long enough.', 'x', 'is a three and a half minute piece long enough?', { changed: [['4 to 6 minutes', '3 to 5 minutes']], now: ['3 to 5 minutes'] }), undefined);
  assert.match(wrong('Until 1 pm.', '10 April at noon')!, /1 pm is in no rule/);
  assert.match(wrong('Until 12 pm.', '10 April, 3 pm')!, /12 pm is in no rule/);
  assert.match(wrong('Until 9 am.', '10 April, 9 pm')!, /9 am is in no rule/);
  assert.match(wrong('Bis 18:30 Uhr.', '10 April, 6 pm')!, /30 is in no rule/);
  assert.match(wrong('40 minutes per repair.', 'Up to half an hour per repair')!, /40 is in no rule/);
  // The hour is the same and the half of the day is not.
  assert.match(wrong('Doors open at 9 am.', '10 April, 9 pm', '10 April, 9 am', 'Doors open at 9 am.')!, /9 am of the old rule/);
  // Another number in the message happens to be the old hour on a smaller clock.
  assert.equal(wrong('A workshop for 6 people, until 20:00.', '10 April, 20:00', '10 April, 18:00', 'A workshop for 6 people, until 18:00.'), undefined);
  assert.equal(wrong('Entry is free, and we close at 9 pm.', '9 pm', 'midnight', 'Entry is free, and we close at midnight.'), undefined);
});

test('a time or a price in the question does not bring the old rule back', () => {
  const wrong = (text: string, asked: string, from: string, to: string, before = 'x'): string | undefined => wrongNumber(text, before, asked, { changed: [[from, to]], now: [to] });
  assert.match(wrong('Yes, the deadline is 6 pm.', 'Is the deadline 6 pm?', '10 Jan, 6:00 pm', '10 Jan, 9:00 pm')!, /6 (?:pm )?of the old rule/);
  assert.match(wrong('Ja, bis 18 Uhr.', 'Geht es bis 18 Uhr?', '10 Jan, 6:00 pm', '10 Jan, 9:00 pm')!, /of the old rule/);
  assert.match(wrong('Yes, that is 200.', 'Is it 200 each?', '200 per person', '350 per person')!, /200 of the old rule/);
  assert.match(wrong('Yes, until 6 pm.', 'Is it 6 pm?', '10 Jan, 6:00 pm', 'To be announced')!, /of the old rule/);
  // With the new value beside it, the one from the question tells nobody anything wrong.
  assert.equal(wrong('Yes, 6 pm is early enough, it closes at 9 pm.', 'Can I hand in at 6 pm?', '10 Jan, 6:00 pm', '10 Jan, 9:00 pm'), undefined);
  assert.equal(wrong('No, 200 does not cover it. It is 350 per person.', 'Is 200 enough?', '200 per person', '350 per person'), undefined);
  // People are counted in the question, and "yes, 4 is fine" is as true as before.
  assert.equal(wrong('Yes, 4 is fine.', 'can we be 4?', '1 to 4 people', '1 to 5 people'), undefined);
  assert.equal(wrong('Yes, the four of you can come.', 'the four of us?', '1 to 4 people', '1 to 5 people'), undefined);
});

test('a digit is a number in every script', () => {
  const wrong = (text: string): string | undefined => wrongNumber(text, 'अधिकतम ४ सदस्य।', 'हम पाँच हो सकते हैं?', { changed: [['1 to 4 people', 'Up to 5 people']], now: ['Up to 5 people'] });
  for (const five of ['अधिकतम ५ सदस्य।', 'الحد الأقصى ٥ أعضاء.', 'حداکثر ۵ نفر.', '最大５人です。', 'সর্বোচ্চ ৫ জন।', 'สูงสุด ๕ คน']) assert.equal(wrong(five), undefined, five);
  for (const nine of ['अधिकतम ९ सदस्य।', 'الحد الأقصى ٩ أعضاء.', 'حداکثر ۹ نفر.', '最大９人です。', 'সর্বোচ্চ ৯ জন।', 'สูงสุด ๙ คน']) assert.match(wrong(nine)!, /9 is in no rule/, nine);
  assert.match(wrong('अधिकतम ४ सदस्य।')!, /4 of the old rule/);
});

test('a message that draws a conclusion from the value leans on it, and a plain one does not', () => {
  const team = (text: string): boolean => leans(text, ['1 to 4 people'], false);
  assert.ok(team('Teams can have 1 to 4 people, so a team of 5 is not allowed.'));
  assert.ok(team('1 to 4 people, sorry'));
  assert.ok(team('1 to 4 people. Five do not fit.'));
  assert.ok(leans('Yes, 5 is fine', ['Yes, 5 is fine'], false, ['1 to 5 people']));
  assert.ok(!leans('Only students can enter', ['Only students'], false, ['Only students']));
  assert.ok(!team('Team size: 1 to 4 people.'));
  assert.ok(!team('Team size: 1 to 4 people. https://ducks.example/e/5'));
  const closes = (text: string): boolean => leans(text, ['9:00 pm'], true);
  assert.ok(closes('Submissions close at 9:00 pm, so 9:30 pm is too late.'));
  assert.ok(!closes('Submissions close at 9:00 pm. Late entries are not accepted. Keep the video under 3 minutes.'));
  assert.ok(!closes('Submissions close at 9:00 pm. Results at 11 pm.'));
});
