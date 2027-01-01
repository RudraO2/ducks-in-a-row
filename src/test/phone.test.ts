import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Phone, PhonePress } from '../shared/room.js';

process.env.DUCKS_DATA = mkdtempSync(join(tmpdir(), 'ducks-phone-'));
process.env.DUCKS_VISITOR_LIMIT = '0';
process.env.VAPID_PUBLIC_KEY = '';
delete process.env.BLOB_READ_WRITE_TOKEN;
delete process.env.PUBLIC_URL;
const { handle } = await import('../server/app.js');
const { store } = await import('../server/store.js');
const { change, keyFor, loadRoom } = await import('../room/state.js');
const { begin } = await import('../room/start.js');
const { Context } = await import('../room/context.js');
const { forget } = await import('../room/phone.js');
const { readAddress } = await import('../../helper/rules.js');

const site = 'http://localhost:8787';
async function call<T>(path: string, headers: Record<string, string>, body?: unknown): Promise<T & { status: number; error?: string }> {
  const res = await handle(new Request(site + path, { ...(body !== undefined && { method: 'POST', body: JSON.stringify(body) }), headers: { 'content-type': 'application/json', ...headers } }));
  return { ...((await res.json()) as T & { error?: string }), status: res.status };
}
interface Answer {
  look: boolean;
  presses: { id: string; press: PhonePress }[];
}
async function desk() {
  const down = { deadline: Infinity, ask: async () => Promise.reject(new Error('down')) } as never;
  const { ctx } = await begin({ title: 'Real' }, (id) => new Context(id, 'Organiser', undefined, { model: down }), site, Date.now() + 60_000);
  await change(ctx.id, ({ room }) => void room.crew.push({ id: 'dev', name: 'Dev', role: 'crew' }));
  const as = (member: string) => ({
    look: () => call<Phone>(`/api/room/phone?id=${ctx.id}`, { 'x-room-key': keyFor(ctx.id, member) }),
    press: (press: unknown) => call<Phone>('/api/room/phone', { 'x-room-key': keyFor(ctx.id, member) }, { id: ctx.id, press }),
  });
  const owner = as('owner');
  const { key } = readAddress((await owner.look()).start.split(' ').at(-1)!)!;
  const program = (phone: unknown) => call<Answer>('/api/helper', { 'x-helper-key': key }, { phone });
  return { id: ctx.id, key, owner, dev: as('dev'), program, file: `phone/${ctx.id}.owner.json` };
}
const family = { id: 'family123456', name: 'Family', size: 9, on: false, auto: false };
const hackers = { id: 'abcdefgh1234', name: 'Hackers', size: 60, on: false, auto: false };
const QR = 'data:image/png;base64,iVBORw0KGgo=';

test('the code and the groups appear at the desk of their owner, and a switch there reaches the program', async () => {
  const { id, key, owner, program } = await desk();
  assert.equal((await owner.look()).state, 'away');
  assert.match((await owner.press({ do: 'group', group: hackers.id, on: true })).error!, /not running/);

  // The panel is open, so the program is asked to show everything.
  assert.deepEqual([(await program({ state: 'qr' })).look, (await program({ state: 'qr', qr: QR })).status], [true, 200]);
  const scan = await owner.look();
  assert.deepEqual([scan.state, scan.qr], ['qr', QR]);
  await program({ state: 'on', who: 'Rudra', paused: false, groups: [family, hackers] });
  const shown = await owner.look();
  assert.deepEqual([shown.state, shown.qr, shown.who, shown.groups?.map((g) => g.name)], ['on', undefined, 'Rudra', ['Family', 'Hackers']]);
  assert.equal((await loadRoom(id))!.room.channels.length, 0, 'looking connects nothing');

  const pressed = await owner.press({ do: 'group', group: hackers.id, on: true, back: 1 });
  assert.equal(pressed.waiting.length, 1);
  const { presses } = await program({ state: 'on', who: 'Rudra', paused: false });
  assert.deepEqual(presses[0]!.press, { do: 'group', group: hackers.id, on: true, back: 1 });
  assert.deepEqual((await program({ state: 'on', who: 'Rudra', paused: false })).presses, [], 'a press is handed out once');
  // The program switches it on with the same key, and says that it is done.
  const on = await call<{ groups: { id: string }[] }>('/api/helper', { 'x-helper-key': key }, { group: { id: hackers.id, name: hackers.name }, on: true });
  assert.deepEqual(on.groups.map((g) => g.id), [hackers.id]);
  await program({ state: 'on', who: 'Rudra', paused: false, groups: [family, { ...hackers, on: true }], did: [presses[0]!.id] });
  const after = await owner.look();
  assert.deepEqual([after.waiting, after.groups?.find((g) => g.on)?.name], [[], 'Hackers']);
  assert.deepEqual((await loadRoom(id))!.room.channels.map((c) => [c.name, c.state, c.ask]), [['Hackers', 'on', true]], 'every answer waits for a yes until they say otherwise');

  await program({ state: 'on', who: 'Rudra', paused: false, wrong: 'This group is not in your WhatsApp any more' });
  assert.match((await owner.look()).wrong!, /not in your WhatsApp/);
  assert.equal((await owner.press({ do: 'refresh' })).wrong, undefined, 'an old complaint goes with the next press');
});

test('nobody else in the crew sees the groups, and nobody without a key', async () => {
  const { id, key, owner, dev, program } = await desk();
  await program({ state: 'on', who: 'Rudra', groups: [family, hackers] });
  const other = await dev.look();
  assert.deepEqual([other.state, other.groups, other.who], ['away', undefined, undefined]);
  assert.notEqual(other.start, (await owner.look()).start);
  assert.match((await dev.press({ do: 'group', group: hackers.id, on: true })).error!, /not running/);
  assert.equal((await call(`/api/room/phone?id=${id}`, {})).status, 403);
  assert.equal((await call('/api/helper', { 'x-helper-key': key.replace('whatsapp-owner', 'whatsapp-dev') }, { phone: { state: 'on', groups: [] } })).status, 403);
  // Something that is not the picture of a code is not shown as one.
  assert.equal((await program({ state: 'qr', qr: 'https://evil.example/x.png' })).status, 400);
  assert.equal((await owner.press({ do: 'group', group: '../room', on: true })).status, 400);
});

test('the names of groups are gone when nobody looks any more', async () => {
  const { owner, program, file } = await desk();
  await program({ state: 'on', who: 'Rudra', groups: [family, hackers] });
  assert.match(JSON.stringify(await store.read(file)), /Family/);
  const close = async (): Promise<void> => {
    const entry = (await store.entry<{ lookedAt: string }>(file))!;
    await store.write(file, { ...entry.value, lookedAt: '2026-01-01T00:00:00.000Z' });
  };
  // The panel was closed. The next visit takes them away, and asks for no more of them.
  await close();
  assert.equal((await program({ state: 'on', who: 'Rudra', groups: [family, hackers] })).look, false);
  assert.doesNotMatch(JSON.stringify(await store.read(file)), /Family|Rudra/);

  // The program was closed together with the panel, so the clock does it.
  await owner.look();
  await program({ state: 'on', who: 'Rudra', groups: [family, hackers] });
  await forget();
  assert.match(JSON.stringify(await store.read(file)), /Family/, 'still open');
  await close();
  await forget();
  assert.doesNotMatch(JSON.stringify(await store.read(file)), /Family|Rudra/);
});
