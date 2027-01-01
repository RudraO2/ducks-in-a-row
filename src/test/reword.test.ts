import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Model } from '../engine/model.js';
import { asWritten, fill, leans, onceOnly, reword, stutters } from '../room/reword.js';
import type { Post, Room } from '../shared/room.js';

const source = 'Source: https://ducks.example/e/abc';
const post = (more: Partial<Post> = {}): Post => ({ id: 'p', channelId: 'c', at: '', kind: 'answer', state: 'sent', replyTo: 'q', source, text: `Teams can have 1 to 4 people, so a team of 5 is not allowed.\n${source}`, mentions: [{ factId: 'team', quote: '1 to 4 people' }], ...more });
const room = { chat: [{ id: 'q', text: 'Can a team have 5 people?' }], cards: [] } as unknown as Room;
const told = { team: { topic: 'Team size', question: 'How big can a team be?', value: 'Up to 5 people' } };
const says = (...answers: (string | Error)[]) => {
  const asked: string[] = [];
  const model = { deadline: Infinity, ask: async (_: unknown, __: string, words: string) => {
    asked.push(words);
    const next = answers.shift() ?? new Error('down');
    if (next instanceof Error) throw next;
    return { messages: [{ id: 'p', text: next }] };
  } } as unknown as Model;
  return { asked, run: async (p = post()) => (await reword(model, room, [p], told, () => '1 to 4 people')).get('p')?.text };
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

test('a "yes" can become a "no"', async () => {
  const yes = post({ text: 'Yes, 5 is fine.', mentions: [{ factId: 'team', quote: '5 is fine' }] });
  delete yes.source;
  assert.equal(await says('No, a team can have {new1}.').run(yes), 'No, a team can have up to 5 people.');
});

test('what followed from the old value is changed too, and the source line stays', async () => {
  const m = says('Teams can have {new1}, so a team of 5 is fine.');
  assert.equal(await m.run(), `Teams can have up to 5 people, so a team of 5 is fine.\n${source}`);
  assert.match(m.asked[0]!, /Can a team have 5 people/);
});

test('a rewrite that can not be trusted is asked for once more, then left to the caller', async () => {
  const good = 'Teams can have {new1}.';
  for (const bad of ['{new1}', 'Teams can have up to 5 people.', 'Teams can have {new1}, not 1 to 4 people.', 'Teams can have {new1}. You have until 9 pm.', 'Teams can have {new1}. See https://other.example', 'Teams can have {new1} and {new2}.', `Teams can have {new1}. ${'Really. '.repeat(30)}`]) {
    const m = says(bad, good);
    assert.equal(await m.run(), `Teams can have up to 5 people.\n${source}`, bad);
    assert.equal(m.asked.length, 2);
    assert.equal(await says(bad, bad).run(), undefined);
  }
  assert.equal(await says(new Error('down')).run(), undefined);
  // The unit came with the value, so this one is repaired and not thrown away.
  assert.equal(await says('Teams can have {new1} people.').run(), 'Teams can have up to 5 people.\n' + source);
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
