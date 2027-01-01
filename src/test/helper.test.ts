import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allowed, canEdit, fingerprint, gap, nameOf, PER_HOUR, readAddress, withoutNumbers } from '../../helper/rules.ts';

test('phone numbers stay on the computer, dates and prizes do not get lost', () => {
  assert.equal(withoutNumbers('@919876543210 can you help?'), '@someone can you help?');
  assert.equal(withoutNumbers('call me on +91 98765 43210 or 98765-43210'), 'call me on [number hidden] or [number hidden]');
  for (const same of ['We close 10-01-2027 20:00', 'Prize is 20000 rupees', '2027-01-10T18:00', 'https://unstop.com/competitions/1838869', 'https://x.com/a/status/9876543210123', '9 to 5, room 1204']) assert.equal(withoutNumbers(same), same);
  assert.equal(nameOf('919876543210@s.whatsapp.net', 'Asha'), 'Asha');
  assert.doesNotMatch(nameOf('919876543210@s.whatsapp.net', '+91 98765 43210'), /\d{4}/);
  assert.doesNotMatch(fingerprint('919876543210-1600000000@g.us'), /9876543210/);
});

test('the helper writes slowly and stops at its limit', () => {
  const at = 1_800_000_000_000;
  assert.equal(allowed(Array(PER_HOUR).fill(at - 1_000), at), false);
  assert.equal(allowed(Array(PER_HOUR).fill(at - 3_700_000), at), true);
  assert.ok(gap(10, 0) >= 1_500 && gap(9_999, 1) <= 8_000);
  assert.deepEqual([canEdit(at - 14 * 60_000, at), canEdit(at - 15 * 60_000, at)], [true, false]);
});

test('the address of a desk is only accepted when nobody on the way can read its key', () => {
  const key = `abcdEF12.whatsapp-owner.${'x'.repeat(24)}`;
  assert.deepEqual(readAddress(`https://ducks.example/w/${key}`), { site: 'https://ducks.example', key });
  assert.deepEqual(readAddress(`http://localhost:8787/w/${key}`), { site: 'http://localhost:8787', key });
  for (const no of [`http://ducks.example/w/${key}`, `http://localhost.evil.example/w/${key}`, `file:///w/${key}`, `ducks/w/${key}`, 'https://ducks.example/w/abc', `https://ducks.example/desk/${key}`]) assert.equal(readAddress(no), undefined, no);
});
