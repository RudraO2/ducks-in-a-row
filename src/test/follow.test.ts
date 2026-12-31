import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Model } from '../engine/model.js';
import type { Action, Room } from '../shared/room.js';

process.env.DUCKS_DATA = mkdtempSync(join(tmpdir(), 'ducks-follow-'));
process.env.VAPID_PUBLIC_KEY = '';
const { Context, Refusal } = await import('../room/context.js');
const { act } = await import('../room/act.js');
const { begin } = await import('../room/start.js');
const { loadRoom, change } = await import('../room/state.js');
const { take } = await import('../room/inbox.js');
const { patrol } = await import('../room/follow.js');

type Ask = (prompt: string) => unknown;
/** One function for each kind of request. The rest of the model is down. */
const model = (on: { sort?: Ask; turns?: Ask; tell?: Ask }): Model =>
  ({
    deadline: Infinity,
    ask: async (_: unknown, system: string, prompt: string) => {
      const say = system.startsWith('You sort') ? on.sort : system.startsWith('People in the chat') ? on.turns : system.startsWith('You are the right hand') ? on.tell : undefined;
      if (!say) throw new Error('down');
      return say(prompt);
    },
  }) as unknown as Model;
const me = { id: 'owner', name: 'Organiser', role: 'owner' as const };
const far = Date.now() + 60_000;
type Ctx = InstanceType<typeof Context>;
const context = (id: string, m: Model): Ctx => new Context(id, 'Organiser', undefined, { model: m, pause: async () => undefined });
async function practice(m: Model): Promise<Ctx> {
  const { ctx } = await begin({ practice: true }, (id) => context(id, m), 'http://localhost', far);
  await change(ctx.id, ({ room }) => void (room.chat = []));
  return ctx;
}
const room = async (ctx: { id: string }): Promise<Room> => (await loadRoom(ctx.id))!.room;
const go = (ctx: Ctx, a: Action) => act(ctx, a, me, 'http://localhost', far);
let n = 0;
const from = (who: string, text: string, more: object = {}) => {
  const id = `m${++n}`;
  return { id, channelId: 'help', who, text, at: new Date().toISOString(), remoteId: id, bot: false, ...more };
};
const group = (messages: string[], more: object = {}) => ({ messages, card: null, title: 'T', why: '', grounds: [], answer: null, kind: 'question', ...more });
/** Every message in a group of its own, sorted by what it says. */
const idsOf = (prompt: string): { id: string; text: string }[] => prompt.slice(prompt.indexOf('<messages>')).split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l) as { id: string; text: string });
const byWords: Ask = (p) => ({ groups: idsOf(p).map((m) => group([m.id], { title: m.text, kind: /stuck|not work/.test(m.text) ? 'care' : 'question' })) });
const turn = (t: string, more: object = {}): Ask => (p) => ({ people: p.split('\n').map((l) => ({ message: (JSON.parse(l) as { message: string }).message, turn: t, why: '', also: false, draft: null, ...more })) });

test('every message shows what became of it, and nothing is kept for long', async () => {
  const ctx = await practice(model({ sort: byWords }));
  const [q, talk] = [from('Zoe', 'is there food?'), from('Max', 'good morning everybody')];
  await take(ctx, [q, talk, from('bot', 'I am a bot?', { bot: true })]);
  let r = await room(ctx);
  assert.deepEqual(r.chat!.map((m) => [m.who, !!m.cardId]), [['Zoe', true], ['Max', false]]);
  assert.equal(r.chat![0]!.cardId, r.cards.at(-1)!.id);
  // Somebody asks the same thing again: the message joins the open card.
  await change(ctx.id, ({ room }) => {
    room.practice = false;
    room.chat![0]!.at = new Date(Date.now() - 4 * 86_400_000).toISOString();
    room.chat!.push(...Array.from({ length: 80 }, (_, i) => ({ ...from('Max', `hello ${i}`), channelId: 'group' })));
  });
  r = await room(ctx);
  assert.equal(r.chat!.filter((m) => m.channelId === 'group').length, 60);
  assert.ok(!r.chat!.some((m) => m.who === 'Zoe'), 'three days are over');
});

test('somebody in trouble stays on the list until they say that it works', async () => {
  const on: { sort: Ask; turns?: Ask } = { sort: byWords };
  const ctx = await practice(model(on));
  await take(ctx, [from('Meera', 'the upload does not work, I am stuck', { from: 'p-meera' })]);
  let r = await room(ctx);
  const f = r.follows![0]!;
  assert.deepEqual([f.who, f.state, f.cardIds.length], ['Meera', 'open', 1]);

  await go(ctx, { do: 'answer', cardId: f.cardIds[0]!, text: 'Try a smaller photo.', keep: false });
  r = await room(ctx);
  assert.equal(r.follows![0]!.state, 'watching', 'an answer is not the end');

  // A message without any word that sounds like trouble. The code filter would leave it alone.
  on.turns = turn('still', { why: 'They tried twice', draft: 'Sorry! Can you send us the file in 43 minutes?' });
  await take(ctx, [from('Meera', 'tried twice now', { from: 'p-meera' })]);
  r = await room(ctx);
  assert.deepEqual([r.follows![0]!.state, r.follows![0]!.why, r.follows![0]!.cardIds.length], ['open', 'They tried twice', 2]);
  const again = r.cards.at(-1)!;
  assert.deepEqual([again.kind, again.state, again.answer], ['care', 'open', undefined], 'a draft with a number nobody gave is thrown away');
  assert.equal(r.chat!.at(-1)!.cardId, again.id);

  await go(ctx, { do: 'answer', cardId: again.id, text: 'Send it by mail.', keep: false });
  on.turns = turn('solved');
  await take(ctx, [from('Meera', 'went through, thanks', { from: 'p-meera' })]);
  r = await room(ctx);
  assert.deepEqual([r.follows![0]!.state, r.follows![0]!.by], ['solved', 'Meera']);
  assert.deepEqual(r.follows![0]!.path.map((p) => p.kind), ['said', 'sent', 'said', 'noticed', 'sent', 'said', 'noticed']);
  assert.equal(r.cards.filter((c) => c.state === 'open' && c.kind === 'care').length, 0);
});

test('an answer that did not help is never sent a second time by itself', async () => {
  const free = (p: string) => ({ groups: idsOf(p).map((m) => group([m.id], { title: 'Cost?', grounds: [{ id: 'fee', quote: 'Free' }], answer: 'It is Free.' })) });
  const ctx = await practice(model({ sort: free, turns: turn('still', { why: 'The form asks them for money' }) }));
  assert.equal((await take(ctx, [from('Zoe', 'what does it cost?')])).alone, 1);
  const { cards, alone } = await take(ctx, [from('Zoe', 'but what does it cost? the form wants money')]);
  assert.equal(alone, 0);
  assert.deepEqual([cards[0]!.kind, cards[0]!.why], ['care', 'The form asks them for money']);
  const f = (await room(ctx)).follows![0]!;
  assert.deepEqual(f.path.map((p) => p.kind), ['said', 'sent', 'said'], 'the whole story, from the first question on');
});

test('three questions without an answer are more than three questions', async () => {
  const ctx = await practice(model({ sort: byWords }));
  for (const text of ['is there food?', 'where do we park?']) await take(ctx, [from('Zoe', text)]);
  assert.equal((await room(ctx)).follows, undefined);
  await take(ctx, [from('Zoe', 'can we come earlier?')]);
  assert.match((await room(ctx)).follows![0]!.why, /Asked 3 times/);
});

test('what a member answered becomes ours only after a yes', async () => {
  const ctx = await practice(model({ sort: (p) => ({ groups: [group(idsOf(p).map((m) => m.id), { title: 'Certificate?' })] }) }));
  const q = from('Ana', 'do we get a certificate?');
  await take(ctx, [q, from('Tom', 'certificate for everybody?', { channelId: 'group' })]);
  await take(ctx, [from('Kim', 'same here for me', { under: q.id })]);
  assert.equal((await room(ctx)).cards.at(-1)!.offer, undefined);
  await take(ctx, [from('Leo', 'yes, everybody gets one by mail', { under: q.id })]);
  let r = await room(ctx);
  const card = r.cards.at(-1)!;
  assert.deepEqual([card.state, card.offer!.who], ['open', 'Leo']);
  const notes = r.notes.length;
  await go(ctx, { do: 'accept', cardId: card.id });
  r = await room(ctx);
  assert.deepEqual([r.cards.at(-1)!.state, r.cards.at(-1)!.by, r.notes.length], ['done', 'Leo', notes + 1]);
  assert.deepEqual(r.posts.filter((p) => p.id.startsWith(card.id)).map((p) => p.channelId), ['group'], 'only those who could not see it are told');
});

test('an answer given once is counted every time it helps again', async () => {
  const on: { sort: Ask } = { sort: byWords };
  const ctx = await practice(model(on));
  const { cards } = await take(ctx, [from('Zoe', 'is there food?')]);
  await go(ctx, { do: 'answer', cardId: cards[0]!.id, text: 'Yes, pizza at noon.', keep: true });
  const note = (await room(ctx)).notes.at(-1)!;
  on.sort = (p) => ({ groups: idsOf(p).map((m) => group([m.id], { grounds: [{ id: note.id, quote: 'pizza at noon' }], answer: 'Yes, pizza at noon.' })) });
  assert.equal((await take(ctx, [from('Max', 'do we get food?')])).alone, 1);
  const after = (await room(ctx)).notes.at(-1)!;
  assert.deepEqual([after.learned, after.used], [true, 1]);
});

test('the desk can answer any message, and knows who belongs to the crew', async () => {
  const ctx = await practice(model({ sort: byWords }));
  const talk = from('Max', 'see you all on sunday then');
  await take(ctx, [talk]);
  await go(ctx, { do: 'reply', messageId: talk.id, text: 'Bring dry socks!', keep: false });
  let r = await room(ctx);
  assert.deepEqual([r.posts.at(-1)!.text, r.posts.at(-1)!.replyTo], ['Bring dry socks!', talk.id]);
  await go(ctx, { do: 'ours', from: 'p-dev', who: 'Dev', yes: true });
  const cards = r.cards.length;
  await take(ctx, [from('Dev', 'who has the pond key?', { from: 'p-dev' })]);
  r = await room(ctx);
  assert.equal(r.cards.length, cards, 'the crew talks to each other');
  assert.equal(r.chat!.at(-1)!.crew, true);
});

test('nobody waits for long without the crew hearing of it, once', async () => {
  const ctx = await practice(model({ sort: byWords }));
  await take(ctx, [from('Zoe', 'is there food?')]);
  await change(ctx.id, ({ room }) => {
    room.practice = false;
    room.cards = room.cards.filter((c) => c.kind === 'question');
    room.cards.at(-1)!.at = new Date(Date.now() - 30 * 60_000).toISOString();
  });
  assert.equal((await patrol(ctx)).length, 1);
  assert.equal((await patrol(ctx)).length, 0);
});

const part = (kind: string, more: object = {}) => ({ kind, id: null, title: null, text: null, channels: [], owner: null, minutes: null, at: null, on: null, ...more });
const heardAs = (parts: object[], more: object = {}): Ask => () => ({ parts, tell: true, channels: [], pin: false, reply: null, ask: null, ...more });

test('one sentence becomes a plan, and nothing happens before the yes', async () => {
  const ctx = await practice(model({
    tell: heardAs([part('fact', { id: 'closes', text: '3 hours later' }), part('task', { title: 'Tell the caterer', owner: 'Mira', id: 'closes', minutes: -120 }), part('reminder', { id: 'closes', minutes: -30, channels: ['help'] }), part('fact', { id: 'nothing-like-it', title: 'Wifi', text: 'pond-guest' })], { pin: true, channels: ['announcements'] }),
  }));
  const { orderId } = await go(ctx, { do: 'tell', text: 'move the deadline 3 hours, pin it, only in announcements. Mira tells the caterer' });
  let r = await room(ctx);
  const order = r.orders!.find((o) => o.id === orderId)!;
  assert.deepEqual(order.parts.map((p) => p.state), ['ready', 'ready', 'ready', 'ready']);
  const plan = r.plans.find((p) => p.id === order.parts.find((x) => x.planId)!.planId)!;
  assert.equal(plan.pin, true);
  assert.deepEqual(plan.steps.filter((s) => !s.before && s.state === 'ready').map((s) => s.channelId), ['announcements']);
  assert.ok(plan.steps.filter((s) => s.before).every((s) => s.state === 'ready'), 'old posts are corrected everywhere');
  const old = r.facts.find((f) => f.id === 'closes')!.value;
  assert.ok(!r.facts.some((f) => f.topic === 'Wifi'));
  await go(ctx, { do: 'order', orderId: orderId!, to: 'go', skip: [order.parts.find((p) => p.do?.do === 'add-reminder')!.id] });
  r = await room(ctx);
  assert.notEqual(r.facts.find((f) => f.id === 'closes')!.value, old);
  assert.equal(r.facts.find((f) => f.topic === 'Wifi')!.value, 'pond-guest');
  assert.equal(r.tasks.at(-1)!.owner, 'Mira');
  assert.equal(r.reminders.length, 2, 'the part they took out stays out');
  assert.match(r.plans.find((p) => p.id === plan.id)!.steps.find((s) => s.channelId === 'announcements' && !s.before)!.note!, /Pinned/);
  await assert.rejects(go(ctx, { do: 'order', orderId: orderId!, to: 'go' }), Refusal);
});

test('a question to the desk is answered from the room, and an invented number is not passed on', async () => {
  const on: { tell: Ask } = { tell: heardAs([], { reply: 'Entry is Free, and nobody waits.' }) };
  const ctx = await practice(model(on));
  const said = async (text: string) => (await go(ctx, { do: 'tell', text }), (await room(ctx)).orders!.at(-1)!);
  assert.deepEqual([(await said('what does it cost?')).reply, (await room(ctx)).orders!.at(-1)!.state], ['Entry is Free, and nobody waits.', 'done']);
  on.tell = heardAs([], { reply: 'There are 731 people.' });
  assert.match((await said('how many people?')).reply!, /could not find/);
  on.tell = heardAs([part('fact', { id: 'closes', text: 'later 99' })]);
  assert.match((await said('make it later')).ask!, /Which day and time/);
  await assert.rejects(practice(model({})).then((c) => go(c, { do: 'tell', text: 'hello' })), /Nothing was changed/);
});

test('a plan sent or put away from its own card is not offered again by the sentence it came from', async () => {
  const ctx = await practice(model({ tell: heardAs([part('fact', { id: 'closes', text: '1 hour later' })]) }));
  const say = async () => {
    const { orderId } = await go(ctx, { do: 'tell', text: 'one hour more' });
    return (await room(ctx)).orders!.find((o) => o.id === orderId)!;
  };
  const first = await say();
  await go(ctx, { do: 'approve-plan', planId: first.parts[0]!.planId! });
  const sent = (await room(ctx)).orders!.find((o) => o.id === first.id)!;
  assert.deepEqual([sent.state, sent.parts[0]!.state], ['done', 'done']);
  await assert.rejects(go(ctx, { do: 'order', orderId: first.id, to: 'go' }), Refusal);
  const second = await say();
  await go(ctx, { do: 'drop-plan', planId: second.parts[0]!.planId! });
  assert.ok(!(await room(ctx)).orders!.some((o) => o.id === second.id), 'nothing is left of it');
});

test('dropping an order leaves everything as it was', async () => {
  const ctx = await practice(model({ tell: heardAs([part('fact', { id: 'closes', text: '1 hour later' }), part('note', { title: 'Dogs?', text: 'Dogs are welcome.' })]) }));
  const before = await room(ctx);
  const { orderId } = await go(ctx, { do: 'tell', text: 'one hour more, and dogs are welcome' });
  await go(ctx, { do: 'order', orderId: orderId!, to: 'drop' });
  const r = await room(ctx);
  assert.deepEqual([r.facts, r.notes, r.plans, r.orders], [before.facts, before.notes, before.plans, []]);
});
