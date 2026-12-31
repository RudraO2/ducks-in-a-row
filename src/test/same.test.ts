import assert from 'node:assert/strict';
import { test } from 'node:test';
import { otherEditions } from '../engine/check.js';
import { namesIt } from '../engine/same.js';

const yes: [string, string][] = [
  ['Quackathon', 'QUACKATHON · DEC 30 – JAN 1 · 48-HOUR BUILD'],
  ['Quackathon: 24 Hour Coding Agent Hackathon by Produck', 'The Quackathon kicks off tonight'],
  ['Google Summer of Code 2026', 'How does GSoC work? Contributors apply in March'],
  ['Google Summer of Code (GSoC)', 'gsoc.example/faq'],
  ['Paper Boat Weekend', 'https://example.org/paperboatweekend/rules'],
  ['Paper Boat Weekend', 'Rules of the Paper-Boat Weekend 2027'],
  ['Hack The Future: AI & Open Source Hackathon', 'Welcome to Hack the Future! Teams of four'],
  ['Produck Quackathon', 'Quackathon by Produck'],
  ['Café Hack Días', 'cafe hack dias, reglas'],
  ['Smart India Hackathon 2026', 'SIH 2026: the Smart India Hackathon portal'],
  ['हैक जयपुर', 'हैक जयपुर के नियम'],
];
const no: [string, string][] = [
  ['Notion test event', 'MLH The Notion AI Challenge. Test your ideas. This event is for builders'],
  ['Notion test event', 'Synapse 2027, an 8-Hour Hackathon'],
  ['Online Hackathon 2027', 'A big online event. This hackathon is open to all'],
  ['Paper Boat Weekend', 'Bring paper. Later we go by boat, and next weekend there is a party'],
  ['Lakeside Hack', 'A hack for the city. The lakeside cafe is open from nine to five every day of the week'],
  ['My event', 'Host my next event here'],
  ['', 'anything'],
];

test('a page that names the event counts, in the ways people write names', () => {
  for (const [name, page] of yes) assert.equal(namesIt(page, [name]), true, `${name} in "${page}"`);
});
test('a page of another event does not count', () => {
  for (const [name, page] of no) assert.equal(namesIt(page, [name]), false, `${name} in "${page}"`);
});
test('the name the organiser typed counts next to the name on the page', () => {
  assert.equal(namesIt('Lakeside Hack rules', ['Event rules', 'Lakeside Hack']), true);
});

test('a page whose dates are all months away is another edition', () => {
  const day = (sourceId: string, iso: string) => ({ sourceId, value: { kind: 'instant' as const, iso, precision: 'day' as const } });
  const pages = [{ id: 'p1', kind: 'pasted' as const }, { id: 's2', kind: 'site' as const }, { id: 's3', kind: 'site' as const }, { id: 's4', kind: 'site' as const }];
  const claims = [day('p1', '2027-01-01'), day('s2', '2026-08-14'), day('s2', '2026-08-16'), day('s3', '2026-08-14'), day('s3', '2027-01-04'), day('s4', '2026-08-14')];
  // s3 has one date that fits. s4 has only one date, which is too little to judge by.
  assert.deepEqual([...otherEditions(claims, pages)], ['s2']);
  assert.equal(otherEditions(claims.slice(1), pages).size, 0, 'no date of the organiser, nothing to compare with');
});
