import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareWords } from '../shared/diff.js';

const marked = (from: string, to: string): string | undefined =>
  compareWords(from, to)?.map((s) => ('same' in s ? s.same : `[${s.out.trim()}|${s.in.trim()}]${/\s*$/.exec(s.in || s.out)![0]}`)).join('');

test('a change is marked in pieces that can be read', () => {
  assert.equal(marked('No, a team can have 1 to 4 people.', 'Yes, a team can have up to 5 people.'), '[No,|Yes,] a team can have [1 to 4|up to 5] people.');
  assert.equal(marked('Entries close on 3 Jan, 6:00 pm IST.', 'Entries close on 3 Jan, 9:00 pm IST.'), 'Entries close on 3 Jan, [6:00|9:00] pm IST.');
  assert.equal(marked('Doors at 9. Bring tape. See you!', 'Doors at 9. Bring tape.'), 'Doors at 9. Bring tape. [See you!|]');
  assert.equal(marked('Bring tape.', 'Bring tape. See you!'), 'Bring tape. [|See you!]');
  assert.equal(marked('The same.', 'The same.'), 'The same.');
});

test('two texts with little in common are not torn into pieces', () => {
  assert.equal(marked('Yes, that covers it.', 'No, it is 350 per person now.'), undefined);
  assert.equal(marked('', 'Something new'), undefined);
});
