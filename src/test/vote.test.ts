import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Model } from '../engine/model.js';
import type { Action, Room, Vote } from '../shared/room.js';
import { countVotes as perPerson } from '../../helper/rules.js';

process.env.DUCKS_DATA = mkdtempSync(join(tmpdir(), 'ducks-vote-'));
process.env.VAPID_PUBLIC_KEY = '';
const { Context } = await import('../room/context.js');
const { act } = await import('../room/act.js');
const { begin } = await import('../room/start.js');
const { loadRoom, change } = await import('../room/state.js');
const { castOnPage, countVotes, totals, winner } = await import('../room/vote.js');
const { fromTelegram, fromHelper, sync } = await import('../room/connect.js');
const { Poll, visit } = await import('../room/helper.js');
const { dayOf, evening, inShort } = await import('../room/digest.js');
const { eventPage } = await import('../room/event.js');

const me = { id: 'owner', name: 'Organiser', role: 'owner' as const };
const far = Date.now() + 60_000;
type Ctx = InstanceType<typeof Context>;
const model = (tell?: unknown): Model =>
  ({ deadline: Infinity, ask: async (_: unknown, system: string) => {
    if (tell && system.startsWith('You are the right hand')) return tell;
    throw new Error('down');
  } }) as unknown as Model;
const reply = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });

/** Discord and Telegram, as far as polls and greetings go. */
function services(): { calls: { url: string; method: string; body: any }[]; fetch: typeof fetch; votes: number[]; line: object[] } {
  const calls: { url: string; method: string; body: any }[] = [];
  const s = { calls, votes: [0, 0], line: [] as object[] } as ReturnType<typeof services>;
  let n = 100;
  s.fetch = (async (input: unknown, init: RequestInit = {}) => {
    const url = String(input);
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method: init.method ?? 'GET', body });
    const poll = { poll: { results: { answer_counts: s.votes.flatMap((count, i) => (count ? [{ id: i + 1, count }] : [])) } } };
    if (url.includes('/sendPoll')) return reply({ ok: true, result: { message_id: ++n, poll: { id: 'tg-poll' } } });
    if (url.includes('/stopPoll')) return reply({ ok: true, result: { options: [{ voter_count: 4 }, { voter_count: 1 }] } });
    if (url.includes('api.telegram.org')) return reply({ ok: true, result: { message_id: ++n, text: body?.text } });
    if (/messages\?/.test(url)) return reply(s.line);
    if (/expire$/.test(url) || (/messages\/\d+$/.test(url) && (init.method ?? 'GET') === 'GET')) return reply({ id: '1', ...poll });
    if (init.method === 'DELETE') return new Response(null, { status: 204 });
    return reply({ id: String(++n), content: body?.content });
  }) as typeof fetch;
  return s;
}
const context = (id: string, s: { fetch: typeof fetch }, m = model(), by = 'Organiser'): Ctx => new Context(id, by, undefined, { model: m, home: 'https://ducks.example', pause: async () => undefined, wire: { token: () => 'secret', produckId: () => undefined, sleep: async () => undefined, fetch: s.fetch } });
const room = async (ctx: { id: string }): Promise<Room> => (await loadRoom(ctx.id))!.room;
const go = (ctx: Ctx, a: Action) => act(ctx, a, me, 'https://ducks.example', far);

async function live(s: ReturnType<typeof services>, m = model()): Promise<Ctx> {
  const { ctx } = await begin({ title: 'Lake Hack' }, (id) => context(id, s, m), 'https://ducks.example', far);
  await change(ctx.id, ({ room }) => {
    room.channels = [
      { id: 'dc', kind: 'discord', name: '#general', mode: 'live', state: 'on', address: '1588173663767761018', url: 'https://discord.com/channels/1/1588173663767761018', cursor: '5' },
      { id: 'tg', kind: 'telegram', name: 'Hackers', mode: 'live', state: 'on', address: '-1001' },
      { id: 'mail', kind: 'email', name: 'Mailing list', mode: 'hand', state: 'on' },
    ];
    room.facts = [{ id: 'lunch', topic: 'Lunch', question: 'When is lunch?', value: '1 pm', state: 'set', source: { label: 'Organiser' }, updatedAt: '', history: [], shown: true }];
  });
  return ctx;
}
const vote = async (ctx: Ctx): Promise<Vote> => (await room(ctx)).votes!.at(-1)!;

test('one vote goes to every channel, is counted together, and the winner becomes the fact', async () => {
  const s = services();
  const ctx = await live(s);
  const { voteId } = await go(ctx, { do: 'ask-all', question: 'When should lunch be?', options: ['1:30 pm', '2 pm', ' 2 PM '], minutes: 60, factId: 'lunch' });
  let v = await vote(ctx);
  assert.deepEqual([v.id, v.options, v.places.map((p) => [p.channelId, p.state])], [voteId, ['1:30 pm', '2 pm'], [['dc', 'done'], ['tg', 'done'], ['mail', 'hand'], ['public', 'done']]]);
  const asked = s.calls.find((c) => c.body?.poll)!;
  assert.deepEqual([asked.body.poll.duration, asked.body.poll.answers.length, asked.body.enforce_nonce], [1, 2, true]);
  assert.match(v.places[2]!.text!, /ducks\.example\/e\/[\w-]+#vote/);

  s.votes = [3, 2];
  await countVotes(ctx);
  await fromTelegram({ poll: { id: 'tg-poll', options: [{ voter_count: 3 }, { voter_count: 1 }] } }, (id) => context(id, s));
  await fromTelegram({ poll: { id: 'somebody-elses', options: [{ voter_count: 99 }] } }, () => assert.fail('not our poll'));
  // The same browser changes its mind. That is still one vote.
  for (const option of [0, 1]) await castOnPage(ctx, { voteId: v.id, option, voter: 'browser-one-1234' });
  await castOnPage(ctx, { voteId: v.id, option: 1, voter: 'browser-two-1234' });
  v = await vote(ctx);
  assert.deepEqual([totals(v), winner(v)], [[6, 5], 0]);
  assert.deepEqual(eventPage(await room(ctx)).votes[0]!.counts, [6, 5]);
  assert.ok(!JSON.stringify(await room(ctx)).includes('browser-one'), 'who voted is not in the room');

  await go(ctx, { do: 'vote', voteId: v.id, to: 'close' });
  v = await vote(ctx);
  assert.deepEqual([v.state, totals(v)], ['closed', [7, 5]], 'the last count of Telegram replaces the one before it');
  await assert.rejects(castOnPage(ctx, { voteId: v.id, option: 0, voter: 'browser-late-123' }), /closed/);

  const { planId } = await go(ctx, { do: 'vote', voteId: v.id, to: 'settle', option: 0 });
  const plan = (await room(ctx)).plans.find((p) => p.id === planId)!;
  assert.equal(plan.state, 'draft', 'nobody hears it before the crew says yes');
  assert.match(plan.text, /1:30 pm/);
  await go(ctx, { do: 'approve-plan', planId: planId! });
  assert.equal((await room(ctx)).facts[0]!.value, '1:30 pm');
  await assert.rejects(go(ctx, { do: 'vote', voteId: v.id, to: 'settle', option: 1 }), /decided already/);
});

test('a vote that fails in one channel can be tried again there only', async () => {
  const s = services();
  let broken = true;
  const fetcher = s.fetch;
  s.fetch = (async (url: string, init: RequestInit) => (broken && String(url).includes('sendPoll') ? reply({ ok: false, description: 'Bad Request: not enough rights' }, 400) : fetcher(url, init))) as typeof fetch;
  const ctx = await live(s);
  const { voteId } = await go(ctx, { do: 'ask-all', question: 'Pizza?', options: ['Yes', 'No'] });
  let v = await vote(ctx);
  assert.deepEqual(v.places.slice(0, 2).map((p) => p.state), ['done', 'failed']);
  assert.match(v.places[1]!.note!, /not allowed/);
  broken = false;
  await go(ctx, { do: 'vote', voteId: voteId!, to: 'retry' });
  v = await vote(ctx);
  assert.equal(v.places[1]!.state, 'done');
  assert.equal(s.calls.filter((c) => c.body?.poll).length, 1, 'Discord got it once');
  await assert.rejects(go(ctx, { do: 'ask-all', question: 'Only one?', options: ['Yes', ' yes'] }), /at least two/);
});

test('a vote whose time is over closes by itself, and two people level is no winner', async () => {
  const s = services();
  const ctx = await live(s);
  await go(ctx, { do: 'ask-all', question: 'Tea or coffee?', options: ['Tea', 'Coffee'], channelIds: ['dc'] });
  await change(ctx.id, ({ room }) => void (room.votes![0]!.closes = new Date(Date.now() - 1_000).toISOString()));
  s.votes = [2, 2];
  await go(ctx, { do: 'sync' });
  const v = await vote(ctx);
  assert.deepEqual([v.state, totals(v), winner(v)], ['closed', [2, 2], undefined]);
});

test('votes in a WhatsApp group come through the helper as numbers only', async () => {
  const s = services();
  const ctx = await live(s);
  await change(ctx.id, ({ room }) => void (room.channels = [{ id: 'wa', kind: 'whatsapp', name: 'Hackers', mode: 'live', state: 'on', address: 'abcdefgh1234' }]));
  const place = { roomId: ctx.id, channelId: 'wa' };
  await visit('wa', []);
  const slow = new Context(ctx.id, 'Organiser', undefined, { model: model(), home: 'https://ducks.example', wire: { sleep: async () => new Promise((r) => setTimeout(r, 5)) } });
  const asking = go(slow, { do: 'ask-all', question: 'Pizza?', options: ['Yes', 'No'] });
  let job;
  for (let i = 0; i < 200 && !job; i++) {
    [job] = await visit('wa', []);
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.deepEqual([job!.do, job!.text, job!.options], ['poll', 'Pizza?', ['Yes', 'No']]);
  await visit('wa', [{ id: job!.id, ok: true, remoteId: 'WA1' }]);
  await asking;
  const work: Promise<unknown>[] = [];
  await fromHelper(place, Poll.parse({ votes: [{ id: 'WA1', counts: perPerson(2, { a: [0], b: [1], c: [0], d: [] }) }, { id: 'other', counts: [9] }] }), (id) => context(id, s), (w) => void work.push(w));
  await Promise.all(work);
  assert.deepEqual(totals(await vote(ctx)), [2, 1]);
});

test('new people get one welcome together, and the one before it goes away', async () => {
  const s = services();
  const ctx = await live(s);
  const arrive = (id: string, name: string): object => ({ id, type: 7, content: '', author: { id: `9${id}`, global_name: name }, timestamp: new Date().toISOString() });
  s.line = [arrive('10', 'Asha')];
  await sync(ctx);
  assert.ok(!s.calls.some((c) => c.method === 'POST'), 'nobody is greeted before the crew turns it on');
  await go(ctx, { do: 'settings', welcome: true });
  s.line = [arrive('11', 'Ravi'), arrive('12', 'Meera')];
  await sync(ctx);
  const first = (await room(ctx)).posts.at(-1)!;
  assert.deepEqual([first.kind, first.channelId, first.mentions[0]!.factId], ['welcome', 'dc', 'lunch']);
  assert.match(first.text, /^Welcome Ravi and Meera to Lake Hack!\nLunch: 1 pm\n/);
  s.line = [arrive('13', 'Tom')];
  await sync(ctx);
  assert.equal((await room(ctx)).posts.length, 1, 'the next ones wait until some time has passed');
  await change(ctx.id, ({ own }) => void (own.arrived!.dc!.at = new Date(Date.now() - 3_600_000).toISOString()));
  s.line = [];
  await go(ctx, { do: 'sync' });
  const r = await room(ctx);
  assert.deepEqual(r.posts.map((p) => p.text.split('\n')[0]), ['Welcome Tom to Lake Hack!']);
  assert.ok(s.calls.some((c) => c.method === 'DELETE' && c.url.endsWith(first.remoteId!)));
  // A lunch that moves corrects the welcome as well.
  const { planId } = await go(ctx, { do: 'set-fact', factId: 'lunch', value: '2 pm' });
  assert.ok((await room(ctx)).plans.find((p) => p.id === planId)!.steps.some((x) => x.kind === 'edit' && /Lunch: 2 pm/.test(x.after)));
});

test('the evening summary counts what happened and comes once a day', async () => {
  const s = services();
  const ctx = await live(s);
  const at = new Date().toISOString();
  await change(ctx.id, ({ room }) => {
    const m = (id: string) => ({ id, channelId: 'dc', who: 'Zoe', text: '?', at });
    room.cards = [
      { id: 'a', kind: 'question', title: 'Is it free?', why: '', state: 'done', at, doneAt: at, by: 'Ducks', answer: 'Yes', messages: [m('1'), m('2')] },
      { id: 'b', kind: 'question', title: 'Food?', why: '', state: 'done', at, doneAt: at, by: 'Asha', answer: 'Yes', messages: [m('3')] },
      { id: 'c', kind: 'care', title: 'Stuck', why: '', state: 'open', at, messages: [m('4')] },
    ];
    room.facts[0]!.history.push({ at, from: '12 pm', to: '1 pm', by: 'Asha' });
  });
  const day = dayOf(await room(ctx));
  assert.deepEqual([day.questions, day.alone, day.waiting, day.changed], [3, 2, 1, [{ topic: 'Lunch', from: '12 pm', to: '1 pm' }]]);
  assert.equal(inShort(day), '3 questions answered, 2 without you. 1 thing still waits for you');
  assert.equal(await evening(ctx), false, 'off until somebody chooses an hour');
  await change(ctx.id, ({ room }) => void (room.settings.digest = 0));
  assert.deepEqual([await evening(ctx), await evening(ctx)], [true, false]);
  const { planId } = await go(ctx, { do: 'recap' });
  assert.match((await room(ctx)).plans.find((p) => p.id === planId)!.text, /Lunch is now 1 pm/);
  // Questions about the thing that changed are told with the change, and a vote that was decided is news.
  await change(ctx.id, ({ room }) => {
    const basis = [{ label: 'Lunch', quote: '1 pm', factId: room.facts[0]!.id }];
    room.cards.push({ id: 'd', kind: 'question', title: 'When is lunch?', why: '', state: 'done', at, doneAt: at, by: 'Ducks', answer: 'At 1 pm', basis, messages: [] });
    room.votes = [{ id: 'v', question: 'Tea or juice?', options: ['Tea', 'Juice'], by: 'Asha', at, closes: at, closedAt: at, state: 'closed', picked: 1, places: [{ channelId: 'dc', state: 'done', counts: [1, 4] }] }];
  });
  const later = await go(ctx, { do: 'recap' });
  const text = (await room(ctx)).plans.find((p) => p.id === later.planId)!.text;
  assert.match(text, /Tea or juice\? Juice, 4 of 5/);
  assert.doesNotMatch(text, /When is lunch/);
});

test('"let them choose" becomes a vote that waits for a yes', async () => {
  const s = services();
  const part = { id: null, title: null, text: null, options: [], channels: [], owner: null, minutes: null, at: null, on: null };
  const ctx = await live(s, model({ parts: [{ ...part, kind: 'vote', id: 'lunch', title: 'When should lunch be?', options: ['1:30 pm', '2 pm'], channels: ['dc'], minutes: 120 }, { ...part, kind: 'welcome', on: true }], tell: true, channels: [], pin: false, reply: null, ask: null }));
  const { orderId } = await go(ctx, { do: 'tell', text: 'let them choose lunch 1:30 or 2 in general, 2 hours. and greet new people' });
  const order = (await room(ctx)).orders!.find((x) => x.id === orderId)!;
  assert.deepEqual(order.parts.map((p) => p.what), ['Ask everybody: When should lunch be?', 'Welcome new people']);
  assert.equal(order.parts[0]!.detail, '1:30 pm · 2 pm. Open for 2 hours. #general');
  assert.equal((await room(ctx)).votes, undefined);
  await go(ctx, { do: 'order', orderId: orderId!, to: 'go' });
  const r = await room(ctx);
  assert.deepEqual([r.votes![0]!.factId, r.votes![0]!.places.length, r.settings.welcome], ['lunch', 2, true]);
});

test('in the practice event the made-up people vote', async () => {
  const s = services();
  const { ctx } = await begin({ practice: true }, (id) => context(id, s), 'http://localhost', far);
  await go(ctx, { do: 'ask-all', question: 'Pizza?', options: ['Yes', 'No'] });
  await change(ctx.id, ({ room }) => void (room.votes![0]!.at = new Date(Date.now() - 60_000).toISOString()));
  await countVotes(ctx);
  assert.ok(totals(await vote(ctx)).reduce((a, b) => a + b, 0) >= 15);
  assert.equal(s.calls.length, 0);
});

test('the fact a vote decides gets a short name', async () => {
  const { topicOf } = await import('../room/vote.js');
  assert.equal(topicOf('Pizza or biryani for dinner?'), 'Dinner');
  assert.equal(topicOf('When should lunch be?'), 'Lunch');
  assert.equal(topicOf('Hall A or Hall B for the closing show?'), 'Closing show');
});

test('new pinned news takes the place of the old pin, and only of our own about the same fact', async () => {
  const s = services();
  const ctx = await live(s);
  await change(ctx.id, ({ room }) => {
    const old = { channelId: 'dc', at: '2027-01-01T00:00:00Z', kind: 'announcement' as const, state: 'sent' as const, mentions: [{ factId: 'lunch', quote: '1 pm' }], text: 'Lunch is at 1 pm.' };
    room.posts = [{ ...old, id: 'a', remoteId: '71', pinned: true }, { ...old, id: 'b', remoteId: '72' }, { ...old, id: 'c', remoteId: '73', pinned: true, text: 'Bring a cup.', mentions: [] }];
  });
  const { planId } = await go(ctx, { do: 'set-fact', factId: 'lunch', value: '2 pm' });
  await go(ctx, { do: 'edit-plan', planId: planId!, pin: true });
  await go(ctx, { do: 'approve-plan', planId: planId! });
  const down = s.calls.filter((c) => c.method === 'DELETE').map((c) => /pins\/(\d+)$/.exec(c.url)?.[1]);
  assert.deepEqual(down, ['71']);
  const posts = (await room(ctx)).posts;
  assert.deepEqual(posts.filter((p) => p.pinned).map((p) => p.channelId + (p.remoteId === '73' ? ' other' : '')).sort(), ['dc', 'dc other', 'tg']);
});
