import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Model } from '../engine/model.js';
import type { ProduckPort, RouteCall } from '../engine/produck.js';
import type { Channel, Line, Room } from '../shared/room.js';

process.env.DUCKS_DATA = mkdtempSync(join(tmpdir(), 'ducks-room-'));
delete process.env.PRODUCK_DISCORD;
const { Context, Refusal } = await import('../room/context.js');
const { act } = await import('../room/act.js');
const { begin, react, reacts } = await import('../room/start.js');
const { loadRoom, change, keyFor, memberBy } = await import('../room/state.js');
const { shield } = await import('../room/shield.js');
const { take, ask } = await import('../room/inbox.js');
const { agrees, factFrom, wrongPages } = await import('../room/pages.js');
const { Wire, WireError } = await import('../room/wire.js');
const { signed, interact, discordPlace } = await import('../room/discord.js');
const { findLeads } = await import('../room/leads.js');
const { ring } = await import('../room/clock.js');
const { store } = await import('../server/store.js');
const { eventPage, eventCalendar, join: joinEvent } = await import('../room/event.js');
const { fromTelegram, fromHelper, switchGroup } = await import('../room/connect.js');
const { awake, closeMailbox, isDesk, mailbox, openedBy, Poll, Switch, visit, ask: helperAsk } = await import('../room/helper.js');

type Say = (system: string, prompt: string) => unknown;
/** A model that answers from a function, and fails like the real one when the function throws. */
const model = (say: Say): Model => ({ deadline: Infinity, ask: async (_: unknown, system: string, prompt: string) => say(system, prompt) }) as unknown as Model;
const down = model(() => {
  throw new Error('down');
});
const me = { id: 'owner', name: 'Organiser', role: 'owner' as const };
const quick = async (): Promise<void> => undefined;
const far = Date.now() + 60_000;
const context = (id: string, m: Model, wire = {}): InstanceType<typeof Context> => new Context(id, 'Organiser', undefined, { model: m, wire, pause: quick });

async function practice(m: Model = down): Promise<InstanceType<typeof Context>> {
  const { ctx } = await begin({ practice: true }, (id) => context(id, m), 'http://localhost', far);
  return ctx;
}
const room = async (ctx: { id: string }): Promise<Room> => (await loadRoom(ctx.id))!.room;
/** Nobody has decided how big a team can be. */
const undecided = (ctx: InstanceType<typeof Context>): Promise<unknown> => ctx.save(({ room }) => {
  const team = room.facts.find((f) => f.id === 'team')!;
  Object.assign(team, { value: '', state: 'open', options: [{ value: '1 to 4 people', from: 'Event page' }] });
  delete team.typed;
});

test('a moved deadline corrects every old post and posts the news, also when no model answers', async () => {
  const ctx = await practice();
  const { planId } = await act(ctx, { do: 'set-fact', factId: 'closes', value: '3 hours later' }, me, 'http://localhost', far);
  let r = await room(ctx);
  const plan = r.plans.find((p) => p.id === planId)!;
  const old = r.facts.find((f) => f.id === 'closes')!.value;
  assert.equal(plan.state, 'draft');
  assert.match(plan.changes[0]!.to, /9:00 pm IST$/);
  assert.equal(plan.steps.filter((s) => s.kind === 'edit').length, 3);
  assert.equal(plan.steps.filter((s) => s.kind === 'post').length, 3);
  assert.ok(plan.steps.some((s) => s.kind === 'hand' && s.channelId === 'campus' && s.before));
  assert.ok(plan.steps.some((s) => s.channelId === 'page-s1' && s.factId === 'closes'));
  assert.ok(plan.notes.some((n) => /1 reminder and 2 tasks will move/.test(n)));
  // Nothing is true and nothing is sent before the organiser says yes.
  assert.equal(r.posts.length, 4);
  await act(ctx, { do: 'approve-plan', planId: planId! }, me, 'http://localhost', far);
  r = await room(ctx);
  assert.match(r.facts.find((f) => f.id === 'closes')!.value, /9:00 pm IST$/);
  for (const p of r.posts.filter((p) => p.state === 'sent')) assert.ok(!p.text.includes(old) || p.text.includes('Before'), p.text);
  assert.equal(r.plans[0]!.state, 'partly');
  assert.equal(r.posts.find((p) => p.id === 'hello')!.before!.length, 1);
  assert.equal(r.tasks.filter((t) => t.moved).length, 2);
  // Pressing the button twice does not send twice.
  await assert.rejects(act(ctx, { do: 'approve-plan', planId: planId! }, me, 'http://localhost', far), Refusal);
  for (const s of r.plans[0]!.steps.filter((s) => s.kind === 'hand')) await act(ctx, { do: 'step-done', planId: planId!, stepId: s.id }, me, 'http://localhost', far);
  assert.equal((await room(ctx)).plans[0]!.state, 'done');
});

test('the newest wrong posts are corrected first, then comes the news, then what is further up', async () => {
  const ctx = await practice();
  await ctx.save(({ room }) => {
    const first = room.posts.find((p) => p.mentions.some((m) => m.factId === 'closes') && p.remoteId)!;
    room.posts = room.posts.filter((p) => p.channelId !== first.channelId);
    for (const n of [1, 2, 3, 4, 5]) room.posts.push({ ...structuredClone(first), id: `n${n}`, remoteId: `r${n}`, at: `2026-12-30T0${n}:00:00Z` });
  });
  const { planId } = await act(ctx, { do: 'set-fact', factId: 'closes', value: '3 hours later' }, me, 'http://localhost', far);
  const went: string[] = [];
  const edits = (await room(ctx)).plans.find((p) => p.id === planId)!.steps.filter((s) => s.postId?.startsWith('n'));
  assert.equal(edits.length, 5);
  const heard = new Context(ctx.id, 'Organiser', (e) => void (e.type === 'step' && e.step.state === 'done' && e.step.channelId === edits[0]!.channelId && went.push(e.step.postId ?? 'news')), { model: down, wire: {}, pause: quick });
  await act(heard, { do: 'approve-plan', planId: planId! }, me, 'http://localhost', far);
  assert.deepEqual(went, ['n5', 'n4', 'n3', 'news', 'n2', 'n1']);
});

test('a page that was wrong is right once the organiser decides the same', async () => {
  const ctx = await practice();
  const card = async () => (await room(ctx)).cards.find((c) => c.kind === 'page' && c.fix?.channelId === 'page-s2')!;
  assert.match((await card()).title, /9:00 pm IST$/);
  // Still wrong, so it has to say the newest value.
  const first = await act(ctx, { do: 'set-fact', factId: 'closes', value: '1 hour later' }, me, 'http://localhost', far);
  await act(ctx, { do: 'approve-plan', planId: first.planId! }, me, 'http://localhost', far);
  const c = await card();
  assert.ok(c.state === 'dismissed' || (c.state === 'open' && /7:00 pm IST$/.test(c.fix!.to)), JSON.stringify(c));
  const other = await practice();
  const { planId } = await act(other, { do: 'set-fact', factId: 'closes', value: '3 hours later' }, me, 'http://localhost', far);
  await act(other, { do: 'approve-plan', planId: planId! }, me, 'http://localhost', far);
  const right = (await room(other)).cards.find((c) => c.kind === 'page' && c.fix?.channelId === 'page-s2')!;
  assert.equal(right.state, 'done');
  assert.equal(right.why, 'The page says this already');
});

test('changing back corrects the news as well', async () => {
  const ctx = await practice();
  const first = (await room(ctx)).facts.find((f) => f.id === 'closes')!.value;
  const one = await act(ctx, { do: 'set-fact', factId: 'closes', value: '3 hours later' }, me, '', far);
  await act(ctx, { do: 'approve-plan', planId: one.planId! }, me, '', far);
  const two = await act(ctx, { do: 'set-fact', factId: 'closes', value: '3 hours earlier' }, me, '', far);
  await act(ctx, { do: 'approve-plan', planId: two.planId! }, me, '', far);
  const r = await room(ctx);
  assert.equal(r.facts.find((f) => f.id === 'closes')!.value, first);
  const news = r.posts.filter((p) => p.kind === 'announcement' && p.channelId === 'help');
  assert.match(news[0]!.text, new RegExp(`Update. Entries close: ${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
});

test('two changes before the button is pressed become one announcement', async () => {
  const ctx = await practice();
  const a = await act(ctx, { do: 'set-fact', factId: 'closes', value: '1 hour later' }, me, '', far);
  const b = await act(ctx, { do: 'set-fact', factId: 'starts', value: '1 hour later' }, me, '', far);
  assert.equal(a.planId, b.planId);
  assert.equal((await room(ctx)).plans.at(-1)!.changes.length, 2);
});

test('a deadline that would fall behind another date is pointed out', async () => {
  const ctx = await practice();
  const { planId } = await act(ctx, { do: 'set-fact', factId: 'closes', value: '3 days later' }, me, '', far);
  assert.ok((await room(ctx)).plans.find((p) => p.id === planId)!.notes.some((n) => /after Results/.test(n)));
});

const sorted = (groups: object[]): Say => () => ({ mentions: [], groups: groups.map((g) => ({ card: null, title: 'T', why: '', grounds: [], answer: null, kind: 'question', ...g })) });
const heard = (id: string, text: string, channelId = 'help') => ({ id, channelId, who: 'Zoe', text, at: new Date().toISOString(), remoteId: id, bot: false });

test('an answer goes out alone only when a decided fact proves it', async () => {
  const m = model(sorted([
    { messages: ['a'], grounds: [{ id: 'fee', quote: 'Free' }], answer: 'It is Free.' },
    { messages: ['b'], grounds: [{ id: 'team', quote: '4' }], answer: 'Up to 4 people.' },
    { messages: ['c'], grounds: [{ id: 'closes', quote: 'x' }], answer: 'You have until 11 pm.' },
    { messages: ['d'], grounds: [{ id: 'nothing', quote: 'x' }], answer: 'Yes.' },
  ]));
  const ctx = await practice(m);
  await undecided(ctx);
  const { cards, alone } = await take(ctx, [heard('a', 'cost?'), heard('b', 'team?'), heard('c', 'when?'), heard('d', 'is that ok?')]);
  assert.equal(alone, 1);
  assert.deepEqual(cards.map((c) => c.state), ['done', 'open', 'open', 'open']);
  assert.ok(cards.slice(1).every((c) => c.answer === undefined));
  const post = (await room(ctx)).posts.at(-1)!;
  assert.equal(post.text, 'It is Free.');
  assert.deepEqual(post.mentions, [{ factId: 'fee', quote: 'Free' }]);
});

test('the same message is never answered twice, also when two readers meet', async () => {
  const m = model(sorted([{ messages: ['a'], grounds: [{ id: 'fee', quote: 'Free' }], answer: 'It is Free.' }]));
  const ctx = await practice(m);
  const other = context(ctx.id, m);
  const all = await Promise.all([take(ctx, [heard('a', 'cost?')]), take(other, [heard('a', 'cost?')])]);
  assert.equal(all.reduce((n, x) => n + x.alone, 0), 1);
  assert.equal((await room(ctx)).posts.filter((p) => p.kind === 'answer' && p.id !== 'answer-1').length, 1);
});

test('without a model questions and people in trouble still reach a person', async () => {
  const ctx = await practice();
  const { cards } = await take(ctx, [heard('a', 'where is the pond?'), heard('b', 'i feel sick, please help'), heard('c', 'nice')]);
  assert.deepEqual(cards.map((c) => c.kind).sort(), ['care', 'question']);
});

test('one answer reaches everybody who asked and is known the next time', async () => {
  const ctx = await practice(model(sorted([{ messages: ['a', 'b'], title: 'Certificate?' }])));
  const { cards } = await take(ctx, [heard('a', 'certificate?'), { ...heard('b', 'certificate?', 'group'), who: 'Max' }]);
  await act(ctx, { do: 'answer', cardId: cards[0]!.id, text: 'Yes, by mail.', keep: true }, me, '', far);
  const r = await room(ctx);
  assert.deepEqual(r.posts.slice(-2).map((p) => p.channelId).sort(), ['group', 'help']);
  assert.equal(r.notes.at(-1)!.text, 'Yes, by mail.');
  await assert.rejects(act(ctx, { do: 'answer', cardId: cards[0]!.id, text: 'Again', keep: false }, me, '', far), /already answered/);
});

/** Answers like the real model would, one job at a time. */
const clever: Say = (system, prompt) => {
  if (system.startsWith('Somebody') || /groups/.test(system)) return { groups: [] };
  if (system.startsWith('You get facts about an event')) {
    const posts = prompt.split('<posts>\n')[1]!.split('\n</posts>')[0]!.split('\n').map((l) => JSON.parse(l) as { id: string; text: string });
    return { mentions: posts.flatMap((p) => { const quote = /4 is the maximum|four at most/i.exec(p.text)?.[0]; return quote ? [{ post: p.id, fact: 'team', quote }] : []; }) };
  }
  if (system.startsWith('You look after the chats')) {
    const value = /"new":"([^"]+)"/.exec(prompt)![1]!;
    const sent = prompt.split('<messages>\n')[1]!.split('\n</messages>')[0]!.split('\n').map((l) => JSON.parse(l) as { id: string; we_said: string });
    return { messages: sent.filter((m) => /maximum|at most|up to/.test(m.we_said)).map((m) => ({ id: m.id, rules: ['team'], text: `${m.we_said.startsWith('Update: ') ? 'Update: ' : ''}Yes, teams can have ${value}.`, turned: !/yes/i.test(m.we_said) })) };
  }
  throw new Error('down');
};

test('a "no" that was given before anybody had decided becomes a "yes" when the rule allows it', async () => {
  for (const no of ['No, 4 is the maximum.', 'Sorry, four at most.']) {
    let say: Say = sorted([{ messages: ['a', 'b'], title: 'Can a team have 5 people?' }]);
    const ctx = await practice(model((system, prompt) => say(system, prompt)));
    await undecided(ctx);
    const { cards } = await take(ctx, [heard('a', 'can we be 5 people in one team?'), { ...heard('b', 'is a team of five ok?', 'group'), who: 'Max' }]);
    assert.equal((await room(ctx)).facts.find((f) => f.id === 'team')!.state, 'open');
    say = clever;
    await act(ctx, { do: 'answer', cardId: cards[0]!.id, text: no, keep: false }, me, '', far);
    const { planId } = await act(ctx, { do: 'set-fact', factId: 'team', value: 'up to 5 people' }, me, '', far);
    const plan = (await room(ctx)).plans.find((p) => p.id === planId)!;
    assert.equal(plan.steps.filter((s) => s.kind === 'edit' && s.before?.startsWith(no)).length, 2, no);
    await act(ctx, { do: 'approve-plan', planId: planId! }, me, '', far);
    const told = (await room(ctx)).posts.filter((p) => p.kind === 'answer' && p.id.startsWith(cards[0]!.id));
    assert.deepEqual(told.map((p) => p.text), ['Yes, teams can have up to 5 people.', 'Yes, teams can have up to 5 people.']);
    assert.ok(told.every((p) => p.mentions.some((m) => m.factId === 'team')));
  }
});

test('whoever was told "no" gets a reply when it becomes a "yes", once, and never the whole channel', async () => {
  let say: Say = sorted([{ messages: ['a', 'b'], title: 'Can a team have 5 people?' }]);
  const ctx = await practice(model((system, prompt) => say(system, prompt)));
  await undecided(ctx);
  const { cards } = await take(ctx, [heard('a', 'can we be 5 people in one team?'), { ...heard('b', 'is a team of five ok?', 'group'), who: 'Max' }]);
  say = clever;
  await act(ctx, { do: 'answer', cardId: cards[0]!.id, text: 'No, 4 is the maximum.', keep: false }, me, '', far);
  const change = async (value: string) => {
    const { planId } = await act(ctx, { do: 'set-fact', factId: 'team', value }, me, '', far);
    return (await room(ctx)).plans.find((p) => p.id === planId)!;
  };
  const first = await change('up to 5 people');
  const replies = first.steps.filter((s) => s.replyTo);
  assert.deepEqual(replies.map((s) => [s.channelId, s.who, s.replyTo, s.after]).sort(), [['group', 'Max', 'b', 'Update: Yes, teams can have up to 5 people.'], ['help', 'Zoe', 'a', 'Update: Yes, teams can have up to 5 people.']]);
  // Other words for the news do not change what these two read, and a place can be left out.
  await act(ctx, { do: 'edit-plan', planId: first.id, text: 'New rule: up to 5 people.', skip: [replies.find((s) => s.channelId === 'group')!.id], pin: true }, me, '', far);
  await act(ctx, { do: 'approve-plan', planId: first.id }, me, '', far);
  const sent = (await room(ctx)).posts.filter((p) => p.text.startsWith('Update: '));
  assert.deepEqual(sent.map((p) => [p.channelId, p.kind, p.replyTo, p.pinned ?? false]), [['help', 'answer', 'a', false]]);
  // In the practice event the person writes back, once.
  await ctx.save(({ room }) => {
    (room.chat ??= []).push({ id: 'a', channelId: 'help', who: 'Zoe', text: 'can we be 5 people in one team?', at: new Date(0).toISOString() });
    for (const p of room.posts) if (p.id === sent[0]!.id) p.at = new Date(Date.now() - 60_000).toISOString();
    assert.ok(reacts(room));
    react(room);
    react(room);
    assert.deepEqual(room.chat.filter((m) => m.id.startsWith('heard-')).map((m) => [m.who, m.channelId, /all five/.test(m.text)]), [['Zoe', 'help', true]]);
    assert.ok(!reacts(room));
  });
  // Still a yes: the words are corrected, and nobody is called a second time.
  const second = await change('up to 6 people');
  assert.equal(second.steps.filter((s) => s.replyTo).length, 0);
  await act(ctx, { do: 'approve-plan', planId: second.id }, me, '', far);
  assert.equal((await room(ctx)).posts.find((p) => p.id === sent[0]!.id)!.text, 'Update: Yes, teams can have up to 6 people.');
});

test('twelve people in one chat get a reply at once, in Slack everybody does, and the plan says who is left', async () => {
  let say: Say = sorted([]);
  const ctx = await practice(model((system, prompt) => say(system, prompt)));
  await undecided(ctx);
  say = clever;
  await ctx.save(({ room }) => {
    const at = new Date().toISOString();
    Object.assign(room.channels.find((c) => c.id === 'group')!, { kind: 'slack' });
    for (const channelId of ['help', 'group']) for (let i = 0; i < 15; i++) {
      (room.chat ??= []).push({ id: `q-${channelId}-${i}`, channelId, who: `P${i}`, text: 'can we be 5?', at, remoteId: `r${i}` });
      room.posts.push({ id: `a-${channelId}-${i}`, channelId, at, text: 'No, 4 is the maximum.', mentions: [], kind: 'answer', state: 'sent', remoteId: `x${i}`, replyTo: `q-${channelId}-${i}` });
    }
  });
  const { planId } = await act(ctx, { do: 'set-fact', factId: 'team', value: 'up to 5 people' }, me, '', far);
  const plan = (await room(ctx)).plans.find((p) => p.id === planId)!;
  const told = (id: string): number => plan.steps.filter((s) => s.replyTo?.startsWith(`q-${id}-`)).length;
  assert.deepEqual([told('help'), told('group')], [12, 15]);
  assert.equal(plan.steps.filter((s) => s.kind === 'edit' && s.postId?.startsWith('a-help-')).length, 15, 'every old answer is corrected');
  assert.deepEqual(plan.notes.filter((n) => /opposite answer/.test(n)), ['3 more people in #help got the opposite answer. 12 replies at once are the most, so they read it in the news']);
});

test('what somebody writes after a correction is read against the new answer, not the old one', async () => {
  let read = '';
  let say: Say = sorted([{ messages: ['a', 'b'], title: 'Can a team have 5 people?' }]);
  const ctx = await practice(model((system, prompt) => {
    if (!system.startsWith('People in the chat of an event')) return say(system, prompt);
    read = prompt;
    return { people: [{ message: 'c', turn: 'solved', why: '', also: false, draft: null }] };
  }));
  await undecided(ctx);
  const { cards } = await take(ctx, [heard('a', 'can we be 5 people in one team?'), { ...heard('b', 'five in a team ok?'), who: 'Max' }]);
  say = clever;
  await act(ctx, { do: 'answer', cardId: cards[0]!.id, text: 'No, 4 is the maximum.', keep: false }, me, '', far);
  await ctx.save(({ room }) => void Object.assign(room.cards.find((c) => c.id === cards[0]!.id)!, { basis: [{ label: 'Team size', quote: '1 to 4 people', factId: 'team' }] }));
  const { planId } = await act(ctx, { do: 'set-fact', factId: 'team', value: 'up to 5 people' }, me, '', far);
  await act(ctx, { do: 'approve-plan', planId: planId! }, me, '', far);
  const card = async () => (await room(ctx)).cards.find((c) => c.id === cards[0]!.id)!;
  assert.match((await room(ctx)).posts.find((p) => p.id.startsWith(cards[0]!.id))!.text, /Also for Max|^Yes/);
  assert.equal((await card()).answer, 'Yes, teams can have up to 5 people.');
  assert.equal((await card()).basis![0]!.quote, 'up to 5 people');
  const before = (await room(ctx)).cards.length;
  await take(ctx, [heard('c', 'oh nice, then all five of us are coming!!')]);
  assert.match(read, /"we_answered":"Yes, teams can have up to 5 people\."/);
  assert.ok(!read.includes('maximum'));
  assert.equal((await room(ctx)).cards.length, before);
  assert.equal((await card()).helped, true);
});

test('a wrong "no" never stays on top when no new words can be trusted', async () => {
  const ctx = await practice(model((system, prompt) => {
    if (!system.startsWith('You look after the chats')) throw new Error('down');
    return { messages: [{ id: 'told', rules: ['team'], text: 'No, 7 is the maximum.', turned: true }, { id: 'news', rules: ['team'], text: 'Bring your 7 friends.', turned: false }].filter((m) => prompt.includes(`"id":"${m.id}"`)) };
  }));
  await ctx.save(({ room }) => {
    (room.chat ??= []).push({ id: 'q', channelId: 'help', who: 'Ravi', text: 'can we be 5?', at: new Date().toISOString(), remoteId: 'q' });
    room.posts = [
      { id: 'told', channelId: 'help', at: new Date().toISOString(), kind: 'answer', state: 'sent', remoteId: 'told', replyTo: 'q', text: 'No, you would have to split up.', mentions: [] },
      { id: 'news', channelId: 'help', at: new Date().toISOString(), kind: 'announcement', state: 'sent', remoteId: 'news', text: 'Bring three friends.', mentions: [] },
    ];
  });
  const { planId } = await act(ctx, { do: 'set-fact', factId: 'team', value: 'up to 5 people' }, me, '', far);
  const steps = (await room(ctx)).plans.find((p) => p.id === planId)!.steps;
  assert.equal(steps.find((s) => s.postId === 'told')!.after, 'Team size: up to 5 people.');
  assert.equal(steps.find((s) => s.postId === 'news')!.after, 'Bring three friends.\n\nUpdate. Team size: up to 5 people.');
  assert.deepEqual(steps.filter((s) => s.replyTo).map((s) => [s.who, s.after]), [['Ravi', 'Update: Team size: up to 5 people.']]);
});

test('an answer that never names the rule is found too, and a change that touches nothing needs no plan', async () => {
  let say: Say = sorted([{ messages: ['a'], title: 'Do we pay on the bus?' }]);
  const ctx = await practice(model((system, prompt) => say(system, prompt)));
  await ctx.save(({ room }) => void room.facts.push({ ...room.facts.find((f) => f.id === 'fee')!, id: 'bus', topic: 'Bus', question: 'What does the bus cost?' }));
  const { cards } = await take(ctx, [heard('a', 'do i need coins for the shuttle?')]);
  say = () => { throw new Error('down'); };
  await act(ctx, { do: 'answer', cardId: cards[0]!.id, text: 'No, just get on.', keep: false }, me, '', far);
  assert.ok((await room(ctx)).posts.every((p) => !p.mentions.some((m) => m.factId === 'bus')), 'no quote ties it to the bus');
  let wrong = false;
  say = (system) => {
    if (!system.startsWith('You look after the chats')) throw new Error('down');
    return { messages: wrong ? [{ id: `${cards[0]!.id}-help`, rules: ['bus'], text: 'Yes, the bus costs 2 euros.', turned: true }] : [] };
  };
  assert.deepEqual(await act(ctx, { do: 'set-fact', factId: 'bus', value: 'Free for everybody' }, me, '', far), {});
  assert.equal((await room(ctx)).facts.find((f) => f.id === 'bus')!.value, 'Free for everybody');
  wrong = true;
  const { planId } = await act(ctx, { do: 'set-fact', factId: 'bus', value: '2 euros' }, me, '', far);
  const plan = (await room(ctx)).plans.find((p) => p.id === planId)!;
  assert.equal(plan.steps.find((s) => s.kind === 'edit')!.after, 'Yes, the bus costs 2 euros.');
  assert.equal(plan.steps.find((s) => s.replyTo)!.who, 'Zoe');
});

test('a correction never contradicts itself, also when no model answers', async () => {
  const ctx = await practice();
  await ctx.save(({ room }) => {
    Object.assign(room.facts.find((f) => f.id === 'team')!, { value: '1 to 4 people', state: 'set', typed: { kind: 'number', min: 1, max: 4, unit: 'people', bound: 'limit' } });
    room.posts.push({ id: 'told', channelId: 'help', at: new Date().toISOString(), kind: 'answer', state: 'sent', remoteId: 'told', text: 'Teams can have 1 to 4 people, so a team of 5 is not allowed.', mentions: [{ factId: 'team', quote: '1 to 4 people' }] });
    room.posts.push({ id: 'plain', channelId: 'help', at: new Date().toISOString(), kind: 'announcement', state: 'sent', remoteId: 'plain', text: 'Team size: 1 to 4 people.', mentions: [{ factId: 'team', quote: '1 to 4 people' }] });
  });
  const { planId } = await act(ctx, { do: 'set-fact', factId: 'team', value: 'up to 5 people' }, me, '', far);
  const steps = (await room(ctx)).plans.find((p) => p.id === planId)!.steps;
  const after = (id: string): string => steps.find((s) => s.postId === id)!.after;
  assert.ok(!/up to 5 people, so a team of 5 is not allowed/i.test(after('told')), after('told'));
  assert.match(after('told'), /up to 5 people/i);
  assert.equal(after('plain'), 'Team size: Up to 5 people.');
});

test('keys are hidden before anything is stored', async () => {
  const key = ['sk', 'ant', 'api03', 'a'.repeat(30)].join('-');
  const samples: [string, string][] = [
    [key, 'Anthropic key'],
    [`gh${'p'}_${'A1'.repeat(18)}`, 'GitHub token'],
    [`AI${'za'}${'Sy0'.repeat(11)}ab`, 'Google key'],
    [`mongodb+srv://bob:${'hunter22'}@db.example.net/x`, 'Database address with a password'],
  ];
  for (const [secret, name] of samples) {
    const got = shield(`help ${secret} fails`);
    assert.equal(got.key, name);
    assert.ok(!got.text.includes(secret));
  }
  assert.equal(shield(shield(`x ${key}`).text).key, 'Anthropic key');
  assert.equal(shield('my task-force desk is sk-etchy').key, undefined);
  const ctx = await practice();
  await take(ctx, [heard('k', `my key is ${key}`)]);
  assert.ok(!JSON.stringify(await loadRoom(ctx.id)).includes(key));
});

test('scams are caught and real Discord links are not', () => {
  assert.ok(shield('free nitro here https://dlscord-gift.example/x').scam);
  assert.ok(shield('Pay a small fee to claim your prize').scam);
  for (const fine of ['https://discord.gg/abc join us', 'https://support.discord.com/hc', 'the prize is free for all'])
    assert.equal(shield(fine).scam, undefined, fine);
});

const token = (): string => 'T';
const reply = (status: number, body: unknown, headers = {}): Response => new Response(JSON.stringify(body), { status, headers });
const ASK = { service: 'discord', what: 'Post', method: 'POST', path: '/channels/{c}/messages', params: { c: '1' }, body: { content: 'x' }, repeatable: true } as const;

test('Produck first, our own request when the service is not connected there', async () => {
  const lines: Omit<Line, 'id' | 'at'>[] = [];
  const calls: RouteCall[] = [];
  const produck: ProduckPort = { search: async () => [], close: async () => undefined, call: async (c) => (calls.push(c), { status: 401, headers: {}, body: 'access denied, not authenticated' }) };
  const wire = new Wire({ produck, token, produckId: () => 'my-discord', sleep: quick, onLine: (l) => lines.push(l), fetch: async () => reply(200, { id: '9' }) });
  assert.deepEqual(await wire.ask(ASK), { id: '9' });
  assert.equal(calls[0]!.route_id, 'my-discord:post:/channels/{c}/messages');
  assert.deepEqual(lines.map((l) => [l.via, l.outcome]), [['produck', 'retried'], ['direct', 'ok']]);
  await wire.ask(ASK);
  assert.equal(calls.length, 1, 'Produck rests for a while after it said no');
});

test('a busy service is given the time it asks for', async () => {
  const waits: number[] = [];
  let n = 0;
  const wire = new Wire({ token, produckId: () => undefined, sleep: async (ms) => void waits.push(ms), fetch: async () => (n++ === 0 ? reply(429, { retry_after: 2 }) : reply(200, {})) });
  await wire.ask(ASK);
  assert.deepEqual(waits, [2150]);
});

test('a message that may have arrived is not sent twice', async () => {
  let n = 0;
  const wire = new Wire({ token, produckId: () => undefined, sleep: quick, fetch: async () => { n++; throw new Error('The operation was aborted due to timeout'); } });
  await assert.rejects(wire.ask({ ...ASK, service: 'telegram', repeatable: false }), (e) => e instanceof WireError && e.trouble === 'maybe');
  assert.equal(n, 1);
  await assert.rejects(wire.ask(ASK), (e) => e instanceof WireError && e.trouble === 'down');
  assert.equal(n, 4, 'Discord knows doubles, so it is tried three times');
});

test('trouble is told in plain words and never shows a key', async () => {
  const wire = new Wire({ token: () => 'SECRETKEY', produckId: () => undefined, sleep: quick, fetch: async (url) => String(url).includes('telegram') ? Promise.reject(new Error(`failed ${String(url)}`)) : reply(403, { code: 50001, message: 'Missing Access' }) });
  await assert.rejects(wire.ask(ASK), /not in this channel any more/);
  const lines: unknown[] = [];
  const tg = new Wire({ token: () => 'SECRETKEY', produckId: () => undefined, sleep: quick, onLine: (l) => lines.push(l), fetch: async (url) => Promise.reject(new Error(`failed ${String(url)}`)) });
  await assert.rejects(tg.ask({ ...ASK, service: 'telegram' }), (e) => !String(e).includes('SECRETKEY'));
  assert.ok(!JSON.stringify(lines).includes('SECRETKEY'));
});

test('one failed channel does not stop the others, and a retry sends only what is missing', async () => {
  let broken = true;
  const sent: string[] = [];
  const fetcher = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const u = String(url);
    if (u.includes('/channels/22222222222222222/') && broken) return reply(500, {});
    sent.push(u);
    return reply(200, { id: String(sent.length), content: (JSON.parse(String(init?.body)) as { content: string }).content });
  };
  const wire = { token, produckId: () => undefined, sleep: quick, fetch: fetcher as typeof fetch };
  const { ctx } = await begin({ title: 'Real' }, (id) => context(id, down, wire), '', far);
  await change(ctx.id, ({ room }) => {
    for (const n of ['1', '2']) room.channels.push({ id: `c${n}`, kind: 'discord', name: `#c${n}`, mode: 'live', state: 'on', address: n.repeat(17) });
  });
  const { planId } = await act(ctx, { do: 'announce', brief: 'Bring scissors' }, me, '', far);
  await act(ctx, { do: 'approve-plan', planId: planId! }, me, '', far);
  let r = await room(ctx);
  assert.deepEqual(r.plans[0]!.steps.map((s) => s.state), ['done', 'failed']);
  assert.equal(r.plans[0]!.state, 'partly');
  broken = false;
  await act(ctx, { do: 'retry-plan', planId: planId! }, me, '', far);
  r = await room(ctx);
  assert.equal(r.plans[0]!.state, 'done');
  assert.equal(sent.length, 2);
  assert.equal(r.posts.length, 2);
});

test('a pasted announcement is read, and the room is kept when that fails', async () => {
  await assert.rejects(begin({ pasted: [{ label: 'Post', text: '  ' }] }, (id) => context(id, down), '', far), /name, or paste/);
  const said: string[] = [];
  // No time left: the reader gives up at once and needs no model.
  const { ctx } = await begin({ pasted: [{ label: 'Post', text: 'Entries close on 10 January 2027 at 6 pm IST' }] }, (id) => new Context(id, 'Organiser', (e) => void (e.type === 'say' && said.push(e.text)), { model: down, pause: quick }), '', Date.now() - 1);
  const r = await room(ctx);
  assert.equal(r.notes[0]!.text, 'Entries close on 10 January 2027 at 6 pm IST');
  assert.equal(r.link, undefined);
  assert.ok(r.facts.length > 0, 'the usual questions are there to fill in');
  assert.equal(r.cards[0]?.title, 'We could not read your post');
});

test('a Telegram group connects only with the code, and then its questions arrive', async () => {
  const wire = { token, produckId: () => undefined, sleep: quick, fetch: async () => reply(200, { ok: true, result: { username: 'duck_bot', message_id: 5, text: 'x' } }) };
  const m = model(sorted([{ messages: [], kind: 'chatter' }]));
  process.env.TELEGRAM_BOT_TOKEN = 'x';
  const { ctx } = await begin({ title: 'Real' }, (id) => context(id, m, wire), '', far);
  const { link } = await act(ctx, { do: 'connect', kind: 'telegram' }, me, '', far);
  delete process.env.TELEGRAM_BOT_TOKEN;
  const channel = (await room(ctx)).channels[0]!;
  assert.equal(link, `https://t.me/duck_bot?startgroup=${channel.code}`);
  const make = (id: string): InstanceType<typeof Context> => context(id, m, wire);
  const say = (text: string, id: number, chat = -1001) => fromTelegram({ message: { message_id: id, date: 1_800_000_000, text, chat: { id: chat, title: 'Hackers', type: 'supergroup' }, from: { first_name: 'Zoe' } } }, make);
  await say('is it free?', 1);
  assert.equal((await room(ctx)).cards.length, 0, 'a group that is not connected is not read');
  await say(`/start@duck_bot ${channel.code}`, 2);
  const now = (await room(ctx)).channels[0]!;
  assert.deepEqual([now.state, now.name, now.code], ['on', 'Hackers', undefined]);
  await say('is it free?', 3);
  assert.equal((await room(ctx)).cards.length, 1);
  await ctx.save(({ room }) => void room.posts.push({ id: 'old', channelId: now.id, at: '2026-12-31T00:00:00Z', text: 'We close at 6 pm', kind: 'announcement', state: 'sent', remoteId: '2', mentions: [{ factId: room.facts[0]!.id, quote: '6 pm' }] }));
  await fromTelegram({ message: { message_id: 4, date: 1_800_000_000, migrate_to_chat_id: -1002, chat: { id: -1001, title: 'Hackers', type: 'group' } } }, make);
  await say('is there food?', 5, -1002);
  const after = await room(ctx);
  assert.deepEqual([after.channels[0]!.address, after.posts[0]!.stuck], ['-1002', true]);
  assert.equal(after.cards.length, 3, 'the question after the move arrives, and the organiser hears about the old post');
});

test('a WhatsApp group works through the helper, and nothing is said there without a yes', async () => {
  const sorts = sorted([{ messages: ['ASKS'], title: 'When do submissions close?' }]);
  // Any other request fails, so the rest runs on code alone.
  const m = model((system, prompt) => {
    if (!system.startsWith('You sort')) throw new Error('down');
    return sorts(system, prompt);
  });
  const { ctx } = await begin({ title: 'Real' }, (id) => context(id, m, { sleep: async () => new Promise((r) => setTimeout(r, 5)) }), '', far);
  // One link for the whole WhatsApp. It names no group, and opening it connects none.
  const { link } = (await act(ctx, { do: 'connect', kind: 'whatsapp', live: true }, me, '', far)) as { link: string };
  const key = new URLSearchParams(new URL(link).hash.slice(1)).get('key')!;
  assert.ok(isDesk(openedBy(key)!));
  assert.equal(openedBy(key.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))), undefined);
  assert.equal((await room(ctx)).channels.length, 0);
  const flip = (more: object) => switchGroup(ctx.id, Switch.parse(more), (id) => context(id, m));
  const hackers = { name: 'Hackers', id: 'abcdefgh1234' };
  assert.deepEqual(await flip({}), { title: 'Real', groups: [] });
  await flip({ group: { name: 'Family', id: 'family123456' }, on: false });
  assert.equal((await room(ctx)).channels.length, 0, 'a group that was never on leaves no trace at the desk');

  const { groups } = await flip({ group: hackers, on: true });
  const channel = (await room(ctx)).channels[0]!;
  assert.deepEqual([channel.state, channel.name, channel.ask], ['on', 'Hackers', true]);
  const place = openedBy(groups[0]!.code)!;
  assert.deepEqual(place, { roomId: ctx.id, channelId: channel.id });
  assert.equal(awake(await mailbox(channel.id)), true, 'the switch came from the program, so it is running');
  // From here on as if the program was stopped.
  await closeMailbox(channel.id);

  const work: Promise<unknown>[] = [];
  const program = async (more: object = {}): Promise<{ jobs: { id: string; do: string; text?: string; target?: string }[] }> => {
    const got = await fromHelper(place, Poll.parse(more), (id) => context(id, m), (w) => void work.push(w));
    await Promise.all(work.splice(0));
    return got;
  };
  await assert.rejects(act(ctx, { do: 'check-channel', channelId: channel.id }, me, '', far), /not running/);
  await program({ group: hackers });

  // Off is off: nothing is taken in and nothing is planned there. On again is the same channel, with its history.
  await flip({ group: hackers, on: false });
  await assert.rejects(program({ heard: [{ id: 'W0', who: 'Zoe', text: 'when is the end?', at: new Date().toISOString() }] }), /turned off/);
  assert.equal((await room(ctx)).cards.length, 0);
  assert.equal((await flip({ group: hackers, on: true, auto: true })).groups[0]!.auto, true);
  assert.equal((await flip({ group: hackers, auto: false })).groups[0]!.auto, false);
  assert.deepEqual((await room(ctx)).channels.map((c) => [c.id, c.state, c.note]), [[channel.id, 'on', undefined]]);

  const at = new Date().toISOString();
  await program({ heard: [{ id: 'W1', who: 'Zoe', text: 'when is the end?', at }] });
  const card = (await room(ctx)).cards[0]!;
  assert.equal(card.state, 'open');

  // The organiser says yes. The program picks the job up, sends it, and brings the id back.
  const answering = act(ctx, { do: 'answer', cardId: card.id, text: 'Sunday, 6 pm', keep: false }, me, '', far);
  let jobs: Awaited<ReturnType<typeof program>>['jobs'] = [];
  for (let i = 0; i < 200 && !jobs.length; i++) {
    await new Promise((r) => setTimeout(r, 5));
    ({ jobs } = await program());
  }
  assert.deepEqual([jobs[0]?.do, jobs[0]?.text, jobs[0]?.target], ['post', 'Sunday, 6 pm', 'W1']);
  assert.equal((await program()).jobs.length, 0, 'a job is handed out once');
  await program({ results: [{ id: jobs[0]!.id, ok: true, remoteId: 'OUT1' }] });
  await answering;
  const after = await room(ctx);
  assert.deepEqual([after.cards[0]!.state, after.posts[0]!.remoteId], ['done', 'OUT1']);

  // They answered the next one on their phone.
  await program({ heard: [{ id: 'W2', who: 'Max', text: 'when is the end??', at }] });
  await program({ heard: [{ id: 'W3', who: 'Organiser', text: 'Sunday evening', at, mine: true, replyTo: 'W2' }] });
  assert.deepEqual((await room(ctx)).cards.map((c) => c.state), ['done', 'done']);

  // An old post cannot be corrected there any more, so only the news goes out.
  await ctx.save(({ room }) => {
    Object.assign(room.facts[1]!, { value: '10 Jan 2027, 6:00 pm IST', state: 'set' });
    room.posts.push({ id: 'old', channelId: channel.id, at: '2026-12-01T00:00:00Z', text: 'We close 10 Jan 2027, 6:00 pm IST', kind: 'announcement', state: 'sent', remoteId: 'OUT0', mentions: [{ factId: room.facts[1]!.id, quote: '10 Jan 2027, 6:00 pm IST' }] });
  });
  const { planId } = await act(ctx, { do: 'set-fact', factId: after.facts[1]!.id, value: '10 Jan 2027, 9:00 pm IST' }, me, '', far);
  const steps = (await room(ctx)).plans.find((p) => p.id === planId)!.steps;
  assert.deepEqual(steps.map((s) => [s.kind, s.state]).sort(), [['edit', 'skipped'], ['post', 'ready']]);

  // The group is turned off while the plan waits. That plan and the next one write nothing there, also not a fresh correction.
  await visit(channel.id, []);
  await flip({ group: hackers, on: false });
  assert.ok((await room(ctx)).plans.find((p) => p.id === planId)!.steps.every((s) => s.state === 'skipped'));
  await assert.rejects(ctx.send(await room(ctx), (await room(ctx)).channels[0]!, 'Hi', { once: 'x' }), /This group is off/);
  await ctx.save(({ room }) => {
    room.posts.push({ id: 'fresh', channelId: channel.id, at: new Date().toISOString(), text: 'We close 10 Jan 2027, 6:00 pm IST', kind: 'announcement', state: 'sent', remoteId: 'OUT5', mentions: [{ factId: room.facts[1]!.id, quote: '10 Jan 2027, 6:00 pm IST' }] });
  });
  const next = await act(ctx, { do: 'set-fact', factId: after.facts[1]!.id, value: '10 Jan 2027, 10:00 pm IST' }, me, '', far);
  const ready = (await room(ctx)).plans.filter((p) => p.state === 'draft' && (!next.planId || p.id === next.planId)).flatMap((p) => p.steps.filter((s) => s.channelId === channel.id && s.state === 'ready'));
  assert.deepEqual(ready, []);
});

test('the helper hears that a reply is only for the person who asked', async () => {
  const wire = new Wire();
  const channel = { id: 'only-wa', kind: 'whatsapp', name: 'Group', mode: 'live', state: 'on' } as Channel;
  await visit(channel.id, []);
  const sent = helperAsk(wire, channel, 'Reply', { id: 'o1', do: 'post', text: 'Yes, five is fine now', target: 'their-question', only: true });
  let job;
  for (let i = 0; i < 40 && !job; i++) {
    await new Promise((r) => setTimeout(r, 50));
    [job] = await visit(channel.id, []);
  }
  assert.equal(job?.only, true, 'without this, a deleted question turns the reply into a message for the whole group');
  await visit(channel.id, [{ id: 'o1', ok: false, error: 'Their question is gone, so there was nothing to reply to' }]);
  await assert.rejects(sent, /question is gone/);
});

test('without the helper nothing is queued, and a job nobody picked up is taken back', async () => {
  const { ctx } = await begin({ title: 'Real' }, (id) => context(id, down, { sleep: async () => new Promise((r) => setTimeout(r, 5)) }), '', far);
  await switchGroup(ctx.id, { group: { name: 'Hackers', id: 'abcdefgh1234' }, on: true }, (id) => context(id, down));
  const channel = (await room(ctx)).channels[0]!;
  await closeMailbox(channel.id);
  const wire = new Wire({ sleep: async () => new Promise((r) => setTimeout(r, 5)), deadline: Date.now() + 5_200 });
  await assert.rejects(helperAsk(wire, channel, 'Post', { id: 'j1', do: 'post', text: 'Hi' }), (e: InstanceType<typeof WireError>) => e.trouble === 'down' && /not running/.test(e.message));
  await visit(channel.id, []);
  await assert.rejects(helperAsk(wire, channel, 'Post', { id: 'j1', do: 'post', text: 'Hi' }), (e: InstanceType<typeof WireError>) => e.trouble === 'down' && /pick it up/.test(e.message));
  assert.deepEqual(await visit(channel.id, []), [], 'it cannot go out later by surprise');
});

test('a reminder goes out once, counts the time left, and stays quiet when it is too late', async () => {
  const ctx = await practice();
  await act(ctx, { do: 'add-reminder', factId: 'closes', offset: -60, channelIds: ['announcements'] }, me, '', far);
  const mine = (await room(ctx)).reminders.at(-1)!.id;
  const before = (await room(ctx)).posts.length;
  assert.equal(await ring(ctx), 0);
  const due = (minutes: number) => change(ctx.id, ({ room }) => void Object.assign(room.reminders.find((r) => r.id === mine)!, { state: 'waiting', due: new Date(Date.now() - minutes * 60_000).toISOString() }));
  await due(1);
  // Two clocks at the same moment, as with an open desk and the schedule.
  const sent = await Promise.all([ring(context(ctx.id, down)), ring(context(ctx.id, down))]);
  assert.equal(sent[0]! + sent[1]!, 1);
  const r = await room(ctx);
  assert.equal(r.posts.length, before + 1);
  assert.match(r.posts.at(-1)!.text, /^\d+ (day|hour)s? .*left\. Entries close: .*6:00 pm IST$/);
  // The post holds the date, so a later change corrects it too.
  assert.equal(r.posts.at(-1)!.mentions[0]!.factId, 'closes');
  await due(120);
  assert.equal(await ring(ctx), 0);
  assert.equal((await room(ctx)).reminders.find((r) => r.id === mine)!.state, 'missed');
});

test('when search services are down, the next one is asked, and nobody asks a dead one twice', async () => {
  const asked: string[] = [];
  const produck = { search: async () => [], close: async () => undefined, call: async ({ route_id }: RouteCall) => {
    asked.push(route_id.split(':')[0]!);
    return route_id.startsWith('firecrawl') ? { status: 200, headers: {}, body: { data: { web: [{ url: 'https://maker.example/community', title: 'Maker', description: 'Maker gives free credits to every student hackathon in India that asks two weeks before.' }] } } } : { status: 504, headers: {}, body: '' };
  } } as unknown as ProduckPort;
  const { ctx } = await begin({ title: 'Pond Hack' }, (id) => context(id, model((system) => system.startsWith('Write three') ? { queries: ['a', 'b', 'c'] } : { leads: [
    { page: 0, name: 'Maker', why: 'Gives credits to student hackathons.', quote: 'free credits to every student hackathon in India' },
    { page: 0, name: 'Maker Gold', why: 'Pays.', quote: 'pays one lakh to every event' },
  ] }), { produck }), 'http://localhost', far);
  assert.equal(await findLeads(ctx, 'sponsor', 'tools', far), 1);
  assert.deepEqual(asked, ['exa', 'tavily', 'firecrawl', 'firecrawl', 'firecrawl']);
  assert.deepEqual((await room(ctx)).leads.map((l) => l.name), ['Maker']);
});

test('/facts and /ask answer in Discord, and nobody can be pinged through them', async (t) => {
  const ctx = await practice();
  await store.write(discordPlace('123456789012345678'), { roomId: ctx.id });
  const replies: { url: string; body: any }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    replies.push({ url, body: JSON.parse(String(init.body)) });
    return new Response('{"id":"777"}');
  });
  const run = async (channel: string, data: { name: string; options?: unknown }): Promise<string> => {
    let work: Promise<unknown> = Promise.resolve();
    const first = interact(JSON.stringify({ type: 2, token: 'tok', application_id: '9', channel_id: channel, data, member: { nick: 'Kim' } }), (id) => context(id, down), 'https://ducks.example', (p) => void (work = p));
    assert.deepEqual(first, data.name === 'facts' ? { type: 5, data: { flags: 64 } } : { type: 5 });
    await work;
    return replies.at(-1)!.body.content;
  };
  assert.deepEqual(interact('{"type":1}', () => ctx, '', () => undefined), { type: 1 });
  assert.match(await run('123456789012345678', { name: 'facts' }), /Entries close: .*6:00 pm IST/);
  assert.match(await run('123456789012345678', { name: 'ask', options: [{ name: 'question', value: '@everyone can my brother come?' }] }), /passed it on to them/);
  assert.match(await run('999', { name: 'facts' }), /not connected/);
  assert.ok(replies.every((r) => r.body.allowed_mentions.parse.length === 0 && r.url.endsWith('/webhooks/9/tok/messages/@original')));
});

test('an answer to /ask that everybody can read is corrected when the fact changes', async (t) => {
  const start = await practice();
  const close = (await room(start)).facts.find((f) => f.topic === 'Entries close')!;
  const channel = (await room(start)).channels.find((c) => c.kind === 'discord')!;
  await change(start.id, ({ room }) => void (room.channels.find((c) => c.id === channel.id)!.address = '223456789012345678'));
  await store.write(discordPlace('223456789012345678'), { roomId: start.id });
  const smart = model((system, prompt) => {
    if (!system.startsWith('You sort the messages')) throw new Error('down');
    const id = /"id":"([\w-]+)"[^\n]*until when/.exec(prompt)![1]!;
    return { groups: [{ messages: [id], kind: 'question', card: null, title: 'When do entries close?', why: '', grounds: [{ id: close.id, quote: close.value }], answer: `Entries close on ${close.value}.` }] };
  });
  t.mock.method(globalThis, 'fetch', async () => new Response('{"id":"4242"}'));
  let work: Promise<unknown> = Promise.resolve();
  interact(JSON.stringify({ type: 2, token: 'tok', application_id: '9', channel_id: '223456789012345678', data: { name: 'ask', options: [{ name: 'question', value: 'until when can we send it?' }] }, member: { nick: 'Kim' } }), (id) => context(id, smart), 'https://ducks.example', (p) => void (work = p));
  await work;
  const post = (await room(start)).posts.find((p) => p.remoteId === '4242')!;
  assert.deepEqual([post.channelId, post.kind, post.mentions], [channel.id, 'answer', [{ factId: close.id, quote: close.value }]]);
  const { planId } = await act(start, { do: 'set-fact', factId: close.id, value: '3 Jan 2027, 8 pm' }, me, 'http://localhost', far);
  const step = (await room(start)).plans.find((p) => p.id === planId)!.steps.find((s) => s.postId === post.id)!;
  assert.equal(step.kind, 'edit');
  assert.match(step.after, /8:00 pm/);
});

test('only Discord can call the command route', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const hex = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');
  const at = String(Math.floor(Date.now() / 1000));
  const good = sign(null, Buffer.from(`${at}{"type":1}`), privateKey).toString('hex');
  assert.equal(signed('{"type":1}', good, at, hex), true);
  assert.equal(signed('{"type":2}', good, at, hex), false);
  const old = String(Number(at) - 900);
  assert.equal(signed('{"type":1}', sign(null, Buffer.from(`${old}{"type":1}`), privateKey).toString('hex'), old, hex), false);
});

test('a key opens one room for one person', async () => {
  const [a, b] = [await practice(), await practice()];
  const [ra, rb] = [await room(a), await room(b)];
  assert.equal(memberBy(ra, keyFor(ra.id, 'owner'))?.role, 'owner');
  assert.equal(memberBy(rb, keyFor(ra.id, 'owner')), undefined);
  assert.equal(memberBy(ra, 'owner.wrong'), undefined);
  await assert.rejects(act(a, { do: 'add-crew', name: 'X' }, { ...me, role: 'crew' }, '', far), Refusal);
});

test('the event page shows nothing private', async () => {
  const ctx = await practice();
  await joinEvent(ctx, { name: 'Kim', email: 'kim@example.org' });
  const r = await room(ctx);
  r.facts[0]!.shown = false;
  const page = eventPage(r);
  const text = JSON.stringify(page);
  for (const secret of ['kim@example.org', 'isha@example.org', 'Mira', r.facts[0]!.question]) assert.ok(!text.includes(secret), secret);
  assert.equal(page.join.taken, 4);
  const ics = eventCalendar(page, 'http://localhost');
  assert.match(ics, /DTSTART:\d{8}T123000Z/);
  assert.ok(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75));
});

test('full means waiting, and a free seat goes to the first in line', async () => {
  const ctx = await practice();
  await act(ctx, { do: 'settings', seats: 3 }, me, '', far);
  assert.deepEqual(await joinEvent(ctx, { name: 'A', email: 'a@example.org' }), { state: 'waiting' });
  assert.deepEqual(await joinEvent(ctx, { name: 'A', email: 'A@example.org' }), { state: 'waiting' });
  const r = await room(ctx);
  assert.equal(r.guests.length, 4);
  await act(ctx, { do: 'guest', guestId: r.guests[0]!.id, state: 'left' }, me, '', far);
  assert.equal((await room(ctx)).guests.at(-1)!.state, 'in');
});

test('a question on the public page gets a proven answer or goes to the organisers', async () => {
  const ctx = await practice(model((_, prompt) => (sorted(/<messages>[^]*cost/.test(prompt) ? [{ messages: [/"id":"([^"]+)","from"/.exec(prompt)![1]], grounds: [{ id: 'fee', quote: 'Free' }], answer: 'It is Free.' }] : [{ messages: [/"id":"([^"]+)","from"/.exec(prompt)![1]] }])('', ''))));
  assert.equal((await ask(ctx, 'What does it cost?', 'Kim')).answer, 'It is Free.');
  assert.deepEqual(await ask(ctx, 'Can my brother come?', 'Kim'), { waiting: true });
  assert.equal((await room(ctx)).cards.at(-1)!.why.startsWith('Asked on the event page'), true);
});

test('the pasted words of the organiser win against a page, and the page becomes work to do', () => {
  const at = (iso: string) => ({ kind: 'instant' as const, iso, precision: 'minute' as const, zone: 'Asia/Kolkata' });
  const report = {
    sources: [{ id: 's1', kind: 'pasted', title: 'Post', url: '', status: 'read' }, { id: 's2', kind: 'site', title: 'Event page', url: 'https://ducks.example', status: 'read' }],
    claims: [{ id: 'c1', sourceId: 's1', quote: '1 Jan, 8 PM' }, { id: 'c2', sourceId: 's2', quote: '31 Dec, 8 PM' }],
    questions: [],
  } as unknown as Parameters<typeof factFrom>[0];
  const q = { id: 'q1', label: 'When do submissions close?', state: 'disagree', confidence: 'unsettled', rows: [{ display: '31 Dec 2026, 8:00 pm IST', value: at('2026-12-31T14:30:00Z'), claimIds: ['c2'] }, { display: '1 Jan 2027, 8:00 pm IST', value: at('2027-01-01T14:30:00Z'), claimIds: ['c1'] }] } as unknown as Parameters<typeof factFrom>[1];
  report.questions.push(q);
  assert.equal(factFrom(report, q).state, 'open', 'with a link the organiser still has to choose');
  const fact = factFrom(report, q, true);
  assert.deepEqual([fact.state, fact.value], ['set', '1 Jan 2027, 8:00 pm IST']);
  assert.deepEqual(wrongPages(report, [fact], { [fact.id]: 'q1' }).map((c) => [c.title, c.fix!.from]), [['Event page says 31 Dec 2026, 8:00 pm IST', '31 Dec, 8 PM']]);
});

test('words may differ a little between pages, dates may not', () => {
  const text = (t: string) => ({ value: t, typed: { kind: 'text' as const, text: t } });
  assert.equal(agrees(text('Lakeside College pond'), text('Lakeside College, by the pond')), true);
  assert.equal(agrees(text('Online'), text('Lakeside College')), false);
  const at = (iso: string) => ({ value: iso, typed: { kind: 'instant' as const, iso, precision: 'minute' as const } });
  assert.equal(agrees(at('2027-01-03T12:30:00Z'), at('2027-01-03T15:30:00Z')), false);
});

test('twenty people change a room at the same moment and nothing is lost', async () => {
  const ctx = await practice();
  await Promise.all(Array.from({ length: 20 }, (_, i) => act(context(ctx.id, down), { do: 'add-task', title: `Task ${i}`, when: {} }, me, '', far)));
  assert.equal((await room(ctx)).tasks.length, 23);
});
