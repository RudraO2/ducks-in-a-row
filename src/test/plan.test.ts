import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Model } from '../engine/model.js';
import type { Plan, Room } from '../shared/room.js';

process.env.DUCKS_DATA = mkdtempSync(join(tmpdir(), 'ducks-plan-'));
for (const s of ['DISCORD', 'SLACK', 'TELEGRAM']) delete process.env[`PRODUCK_${s}`];
const { Context, Refusal } = await import('../room/context.js');
const { act } = await import('../room/act.js');
const { begin } = await import('../room/start.js');
const { loadRoom } = await import('../room/state.js');
const { approvePlan, runPlan } = await import('../room/plan.js');
const { store } = await import('../server/store.js');

/**
 * What a change promises: it goes out as it was shown, once, to the people it is for, and never the older
 * of two rules after the newer one. The group here is a real Slack channel, and only Slack itself is made up.
 */

type Say = (system: string, prompt: string) => unknown;
const me = { id: 'owner', name: 'Organiser', role: 'owner' as const };
const far = Date.now() + 60_000;
const at = (minutes = 0): string => new Date(Date.now() - minutes * 60_000).toISOString();

/** Reads and writes like the real model would, as far as a change of the team size needs it. */
const clever: Say = (system, prompt) => {
  if (system.startsWith('You get facts about an event')) {
    const posts = prompt.split('<posts>\n')[1]!.split('\n</posts>')[0]!.split('\n').map((l) => JSON.parse(l) as { id: string; text: string });
    return { mentions: posts.flatMap((p) => { const quote = /\d(?= is the maximum)/.exec(p.text)?.[0]; return quote ? [{ post: p.id, fact: 'team', quote }] : []; }) };
  }
  if (!system.startsWith('You look after the chats')) throw new Error('down');
  const value = Number(/"new":"[^"]*?(\d+) people"/.exec(prompt)![1]);
  const sent = prompt.split('<messages>\n')[1]!.split('\n</messages>')[0]!.split('\n').map((l) => JSON.parse(l) as { id: string; we_said: string });
  return { messages: sent.filter((m) => /is the maximum/.test(m.we_said)).map((m) => {
    const yes = value >= 5;
    const rest = m.we_said.split('\n').slice(1).join('\n');
    return { id: m.id, rules: ['team'], language: 'English', text: `${m.we_said.startsWith('Update: ') ? 'Update: ' : ''}${yes ? 'Yes' : 'No'}, ${value} is the maximum.${rest && `\n${rest}`}`, turned: yes !== /^(?:Update: )?Yes/.test(m.we_said) };
  }) };
};

interface Sent { path: string; channel: string; thread: string | undefined; text: string }
/** A room with one Slack channel, in which these people asked whether five may join, and were told no. */
async function setUp(asked: { who: string; also?: string[] }[], say: Say = clever) {
  const sent: Sent[] = [];
  const slack = { fails: (_: Sent): boolean => false, says: 'msg_blocked', slow: 0 };
  let ts = 500;
  const fetch = (async (input: unknown, init: RequestInit = {}) => {
    const body = JSON.parse(String(init.body)) as Record<string, string>;
    const call: Sent = { path: new URL(String(input)).pathname.replace('/api/', ''), channel: body.channel!, thread: body.thread_ts, text: body.text! };
    if (slack.slow) await new Promise((r) => setTimeout(r, slack.slow));
    if (slack.fails(call)) return new Response(JSON.stringify({ ok: false, error: slack.says }));
    sent.push(call);
    return new Response(JSON.stringify({ ok: true, ts: body.ts ?? `${++ts}.0` }));
  }) as typeof globalThis.fetch;
  const model = { deadline: Infinity, ask: async (_: unknown, system: string, prompt: string) => say(system, prompt) } as unknown as Model;
  const open = (id: string): InstanceType<typeof Context> => new Context(id, 'Organiser', undefined, { model, wire: { fetch, token: () => 'xoxb', produckId: () => undefined, sleep: async () => undefined }, pause: async () => undefined });
  const { ctx } = await begin({ practice: true }, open, 'http://localhost', far);
  await ctx.save(({ room }) => {
    room.channels = [{ id: 'sl', kind: 'slack', name: '#general', mode: 'live', state: 'on', address: 'C1' }];
    Object.assign(room, { posts: [], cards: [], chat: [], check: undefined, notes: [] });
    asked.forEach(({ who, also = [] }, i) => {
      const messages = [who, ...also].map((name, n) => ({ id: `q${i}${n || ''}`, channelId: 'sl', who: name, from: `person-${name}`, text: 'can we be 5 in one team?', at: at(60 - i), remoteId: `${100 + i * 10 + n}.0` }));
      room.chat!.push(...messages);
      room.cards.push({ id: `c${i}`, kind: 'question', title: 'Five in a team?', why: '', state: 'done', at: at(60 - i), doneAt: at(59 - i), by: 'Ducks', answer: 'No, 4 is the maximum.', messages });
      room.posts.push({ id: `c${i}-sl`, channelId: 'sl', at: at(59 - i), text: `No, 4 is the maximum.${also.length ? `\n(Also for ${also.join(', ')})` : ''}`, mentions: [{ factId: 'team', quote: '4' }], kind: 'answer', state: 'sent', remoteId: `${200 + i}.0`, replyTo: `q${i}` });
    });
  });
  const room = async (): Promise<Room> => (await loadRoom(ctx.id))!.room;
  const change = async (value: string): Promise<Plan> => {
    const { planId } = await act(ctx, { do: 'set-fact', factId: 'team', value }, me, '', far);
    return (await room()).plans.find((p) => p.id === planId)!;
  };
  return { ctx, open: () => open(ctx.id), sent, slack, room, change, replies: () => sent.filter((s) => s.thread) };
}
const team = (r: Room): string => r.facts.find((f) => f.id === 'team')!.value;

test('a plan that nobody has approved can not go out through the button for a second try', async () => {
  const { ctx, change, sent, room } = await setUp([{ who: 'Ada' }]);
  const plan = await change('up to 5 people');
  await assert.rejects(act(ctx, { do: 'retry-plan', planId: plan.id }, me, '', far), Refusal);
  await act(ctx, { do: 'drop-plan', planId: plan.id }, me, '', far);
  await assert.rejects(act(ctx, { do: 'retry-plan', planId: plan.id }, me, '', far), Refusal);
  assert.deepEqual([sent.length, team(await room())], [0, '1 to 4 people']);
});

test('what goes out is what was shown, also when somebody writes the change again at that moment', async () => {
  const { open, change, sent, room } = await setUp([{ who: 'Ada' }]);
  const shown = await change('up to 5 people');
  const write = store.write.bind(store);
  let approved: Promise<unknown> | undefined;
  // The second version is half saved when the first one gets its yes.
  store.write = async (key: string, ...rest: unknown[]) => {
    const done = await (write as (...a: unknown[]) => Promise<boolean>)(key, ...rest);
    if (key.startsWith('room-plans/') && !approved) await (approved = approvePlan(open(), shown.id));
    return done;
  };
  try {
    await assert.rejects(change('up to 3 people'), /already on its way/);
  } finally {
    store.write = write;
  }
  await approved;
  assert.equal(team(await room()), 'up to 5 people');
  assert.ok(sent.length >= 3 && sent.every((s) => !/3/.test(s.text)), JSON.stringify(sent));
});

test('a yes to an older version of a change is not a yes to the newer one', async () => {
  const { ctx, change, sent, room } = await setUp([{ who: 'Ada' }]);
  const first = await change('up to 5 people');
  const second = await change('up to 3 people');
  assert.equal(first.id, second.id);
  await assert.rejects(act(ctx, { do: 'approve-plan', planId: first.id, rev: first.rev! }, me, '', far), /again/);
  await assert.rejects(act(ctx, { do: 'edit-plan', planId: first.id, rev: first.rev!, text: 'Teams can have up to 5 people.' }, me, '', far), /again/);
  assert.deepEqual([sent.length, team(await room())], [0, '1 to 4 people']);
  await act(ctx, { do: 'approve-plan', planId: second.id, rev: second.rev! }, me, '', far);
  assert.equal(team(await room()), 'up to 3 people');
});

test('two people who press the same button at the same moment send one message', async () => {
  const { open, change, replies, slack, room } = await setUp([{ who: 'Ada' }]);
  const plan = await change('up to 5 people');
  slack.fails = (s) => !!s.thread;
  await approvePlan(open(), plan.id);
  assert.equal((await room()).plans[0]!.steps.find((s) => s.replyTo)!.state, 'failed');
  Object.assign(slack, { fails: () => false, slow: 30 });
  await Promise.all([runPlan(open(), plan.id, true), runPlan(open(), plan.id, true), runPlan(open(), plan.id, true)]);
  assert.equal(replies().length, 1);
  assert.equal((await room()).plans[0]!.state, 'done');
});

test('a second try never says an older rule after a newer one', async () => {
  const { ctx, change, replies, slack, room } = await setUp([{ who: 'Ada' }]);
  slack.fails = (s) => !!s.thread;
  const first = await change('up to 5 people');
  await act(ctx, { do: 'approve-plan', planId: first.id }, me, '', far);
  slack.fails = () => false;
  const second = await change('up to 3 people');
  await act(ctx, { do: 'approve-plan', planId: second.id }, me, '', far);
  await act(ctx, { do: 'retry-plan', planId: first.id }, me, '', far).catch(() => undefined);
  assert.deepEqual(replies().map((s) => s.text), ['Update: No, 3 is the maximum.']);
  const old = (await room()).plans.find((p) => p.id === first.id)!;
  assert.deepEqual([old.state, old.steps.find((s) => s.replyTo)!.state], ['done', 'skipped']);
  assert.match(old.steps.find((s) => s.replyTo)!.note!, /newer change/);
});

test('whoever has not heard of a yes yet hears of it with the next change', async () => {
  const { ctx, change, replies, slack } = await setUp([{ who: 'Ada' }]);
  slack.fails = (s) => !!s.thread;
  await act(ctx, { do: 'approve-plan', planId: (await change('up to 5 people')).id }, me, '', far);
  slack.fails = () => false;
  await act(ctx, { do: 'approve-plan', planId: (await change('up to 6 people')).id }, me, '', far);
  assert.deepEqual(replies().map((s) => s.text), ['Update: Yes, 6 is the maximum.']);
});

test('a reply to one person never lands in front of everybody', async () => {
  const { ctx, change, sent, replies, room } = await setUp([{ who: 'Ada' }, { who: 'Ben' }]);
  const plan = await change('up to 5 people');
  // The chat and the cards forget. The plan does not.
  await ctx.save(({ room }) => void Object.assign(room, { chat: [], cards: [] }));
  await act(ctx, { do: 'approve-plan', planId: plan.id }, me, '', far);
  assert.deepEqual(replies().map((s) => s.thread).sort(), ['100.0', '110.0']);
  assert.equal(sent.filter((s) => s.path === 'chat.postMessage' && !s.thread).length, 1, 'only the news is for all');
  // Not even the plan knows where: then it says so, and posts nothing.
  const next = await change('up to 3 people');
  await ctx.save(({ room }) => { for (const s of room.plans.find((p) => p.id === next.id)!.steps) if (s.replyTo) { delete s.under; s.replyTo = 'nobody'; } });
  const before = sent.length;
  await act(ctx, { do: 'approve-plan', planId: next.id }, me, '', far);
  assert.ok(sent.slice(before).every((s) => !s.text.startsWith('Update: ') || s.path === 'chat.update'), JSON.stringify(sent.slice(before)));
  assert.ok((await room()).plans.find((p) => p.id === next.id)!.steps.filter((s) => s.replyTo).every((s) => s.state !== 'done' && /question/.test(s.note!)));
});

test('everybody who shared an answer hears that it turned around', async () => {
  const { ctx, change, replies, sent } = await setUp([{ who: 'Ada', also: ['Ben', 'Cleo', 'Ada'] }]);
  const plan = await change('up to 5 people');
  assert.deepEqual(plan.steps.filter((s) => s.replyTo).map((s) => s.who), ['Ada', 'Ben', 'Cleo']);
  await act(ctx, { do: 'approve-plan', planId: plan.id }, me, '', far);
  assert.deepEqual(replies().map((s) => [s.thread, s.text]), [['100.0', 'Update: Yes, 5 is the maximum.'], ['101.0', 'Update: Yes, 5 is the maximum.'], ['102.0', 'Update: Yes, 5 is the maximum.']]);
  assert.equal(sent.find((s) => s.path === 'chat.update')!.text, 'Yes, 5 is the maximum.\n(Also for Ben, Cleo, Ada)');
  // The next turn reaches the three of them again, once each.
  const second = await change('up to 3 people');
  assert.deepEqual(second.steps.filter((s) => s.replyTo).map((s) => s.who).sort(), ['Ada', 'Ben', 'Cleo']);
});

test('an answer knows whom it was for when chat and cards have forgotten it', async () => {
  const sorted: Say = (system, prompt) => (system.startsWith('You sort the messages') ? { groups: [{ card: null, title: 'Five in a team?', why: '', grounds: [{ id: 'team', quote: '1 to 4 people' }], answer: 'No, 4 is the maximum.', kind: 'question', messages: ['a', 'b'] }] } : clever(system, prompt));
  const { ctx, change, room } = await setUp([], sorted);
  const { take } = await import('../room/inbox.js');
  await take(ctx, ['a', 'b'].map((id, n) => ({ id, channelId: 'sl', who: id === 'a' ? 'Ada' : 'Ben', from: id, text: 'can we be 5 in one team?', at: at(), remoteId: `${300 + n}.0`, bot: false })));
  assert.equal((await room()).posts.at(-1)!.text.split('\n')[0], 'No, 4 is the maximum.');
  await ctx.save(({ room }) => void Object.assign(room, { chat: [], cards: [] }));
  const plan = await change('up to 5 people');
  assert.deepEqual(plan.steps.filter((s) => s.replyTo).map((s) => [s.who, s.under]), [['Ada', '300.0'], ['Ben', '301.0']]);
});

test('"do not tell anybody" counts for the people who had asked as well', async () => {
  const heard: Say = (system, prompt) => {
    if (!system.startsWith('You are the right hand')) return clever(system, prompt);
    return { parts: [{ kind: 'fact', id: 'team', title: null, options: [], text: 'up to 5 people', channels: [], owner: null, minutes: null, at: null, on: null }], tell: false, channels: [], pin: false, reply: null, ask: null };
  };
  const { ctx, sent, room } = await setUp([{ who: 'Ada' }], heard);
  const { orderId } = await act(ctx, { do: 'tell', text: 'Teams can have up to 5 people. Do not tell anybody' }, me, '', far);
  const order = (await room()).orders!.find((o) => o.id === orderId)!;
  assert.match(order.parts[0]!.detail!, /1 person who got the old answer is not told/);
  await act(ctx, { do: 'order', orderId: orderId!, to: 'go' }, me, '', far);
  assert.deepEqual(sent.map((s) => [s.path, s.text]), [['chat.update', 'Yes, 5 is the maximum.']]);
  assert.equal(team(await room()), 'up to 5 people');
});

test('the old answer never goes out again when the new words name no rule', async () => {
  const say: Say = (system, prompt) => (system.startsWith('You look after the chats') ? { messages: [{ id: 'c0-sl', rules: [], language: 'English', text: 'Yes, 9 is fine.', turned: true }] } : clever(system, prompt));
  const { change } = await setUp([{ who: 'Ada' }], say);
  const { steps } = await change('up to 5 people');
  assert.equal(steps.find((s) => s.postId)!.after, 'Team size: up to 5 people.');
  assert.equal(steps.find((s) => s.replyTo)!.after, 'Update: Team size: up to 5 people.');
});

test('a message that could not be corrected is shown to the organiser', async () => {
  const say: Say = (system, prompt) => (system.startsWith('You look after the chats') ? { messages: [{ id: 'c0-sl', rules: [], language: 'English', text: 'Yes, 9 is fine.', turned: true }] } : clever(system, prompt));
  const { ctx, change } = await setUp([{ who: 'Ada' }], say);
  await ctx.save(({ room }) => void Object.assign(room.posts[0]!, { text: 'No, one of you has to find another team.', mentions: [] }));
  const plan = await change('up to 5 people');
  assert.equal(plan.steps.filter((s) => s.postId).length, 0);
  assert.ok(plan.notes.some((n) => /Look at it yourself: “No, one of you has to find another team\.”/.test(n)), plan.notes.join('\n'));
});

test('two of the crew who answer the same card at once send one answer', async () => {
  const { ctx, open, sent, slack, room } = await setUp([{ who: 'Ada' }]);
  await ctx.save(({ room }) => {
    room.posts = [];
    Object.assign(room.cards[0]!, { state: 'open' });
    delete room.cards[0]!.answer;
  });
  slack.slow = 30;
  const both = await Promise.allSettled(['Yes, bring five.', 'Sure, five is ok.'].map((text) => act(open(), { do: 'answer', cardId: 'c0', text, keep: false }, me, '', far)));
  assert.deepEqual(both.map((b) => b.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(sent.length, 1);
  assert.deepEqual([(await room()).cards[0]!.state, (await room()).cards[0]!.sending], ['done', undefined]);
  // When it did not arrive, the next press is a new try.
  await ctx.save(({ room }) => void Object.assign(room.cards[0]!, { state: 'open' }, (room.posts = [], {})));
  slack.fails = () => true;
  await assert.rejects(act(open(), { do: 'answer', cardId: 'c0', text: 'Yes.', keep: false }, me, '', far));
  slack.fails = () => false;
  await act(open(), { do: 'answer', cardId: 'c0', text: 'Yes.', keep: false }, me, '', far);
  assert.equal(sent.length, 2);
});

test('a reply whose question was deleted is left out, and nobody else reads it', async () => {
  const { Wire, WireError } = await import('../room/wire.js');
  const channels = await import('../room/channels.js');
  const bodies: any[] = [];
  const answers = { discord: { message: 'Invalid Form Body', code: 50035, errors: { message_reference: { _errors: [{ code: 'REPLIES_UNKNOWN_MESSAGE', message: 'Unknown message' }] } } }, telegram: { ok: false, error_code: 400, description: 'Bad Request: message to be replied not found' } };
  for (const kind of ['discord', 'telegram'] as const) {
    const wire = new Wire({ token: () => 'key', produckId: () => undefined, sleep: async () => undefined, fetch: (async (_: unknown, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      bodies.push(body);
      return new Response(JSON.stringify(answers[kind]), { status: 400 });
    }) as typeof globalThis.fetch });
    const channel = { id: 'x', kind, name: '#help', mode: 'live' as const, state: 'on' as const, address: '1' };
    await assert.rejects(channels.send(wire, channel, 'Update: yes', { once: 'a', replyTo: '7', ping: true }), (e) => e instanceof WireError && e.trouble === 'gone' && /nothing to reply to/.test(e.message));
  }
  assert.deepEqual([bodies[0].message_reference.fail_if_not_exists, bodies[0].allowed_mentions.replied_user, bodies[1].reply_parameters.allow_sending_without_reply], [true, true, false]);

  const { ctx, change, slack, room, sent } = await setUp([{ who: 'Ada' }]);
  slack.says = 'thread_not_found';
  slack.fails = (s) => !!s.thread;
  const plan = await change('up to 5 people');
  await act(ctx, { do: 'approve-plan', planId: plan.id }, me, '', far);
  const r = await room();
  assert.deepEqual([r.plans[0]!.state, r.plans[0]!.steps.find((s) => s.replyTo)!.state, r.channels[0]!.state], ['done', 'skipped', 'on']);
  assert.deepEqual(sent.map((s) => s.path), ['chat.update', 'chat.postMessage']);
});

test('a plan that was cut off goes on, also when the chat around it never rests', async () => {
  const { ctx, change, sent, room } = await setUp([{ who: 'Ada' }, { who: 'Ben' }]);
  const plan = await change('up to 5 people');
  const { resume } = await import('../room/plan.js');
  const cut = (minutes: number) => ctx.save(({ room }) => {
    const p = room.plans.find((p) => p.id === plan.id)!;
    Object.assign(p, { state: 'running', yesAt: at(minutes) });
    const reply = p.steps.find((s) => s.replyTo)!;
    Object.assign(reply, { state: 'running', since: at(minutes) });
  });
  await cut(0);
  await resume(ctx);
  assert.equal(sent.length, 0, 'it may still be on its way');
  await cut(5);
  await resume(ctx);
  const steps = (await room()).plans.find((p) => p.id === plan.id)!.steps;
  // The reply that was on its way may have arrived, so a person looks. Everything else goes out.
  assert.deepEqual(steps.map((s) => [s.kind, !!s.replyTo, s.state]), [['edit', false, 'done'], ['edit', false, 'done'], ['post', true, 'failed'], ['post', true, 'done'], ['post', false, 'done']]);
});

test('two of the crew who change two rules at the same moment get one plan with both', async () => {
  const { ctx, open, room } = await setUp([{ who: 'Ada' }]);
  await ctx.save(({ room }) => {
    for (const id of ['closes', 'fee']) {
      const { value } = room.facts.find((f) => f.id === id)!;
      room.posts.push({ id, channelId: 'sl', at: at(), text: `For your notes: ${value}`, mentions: [{ factId: id, quote: value }], kind: 'announcement', state: 'sent', remoteId: id });
    }
  });
  const set = (factId: string, value: string) => act(open(), { do: 'set-fact', factId, value }, me, '', far);
  const ids = await Promise.all([set('team', 'up to 5 people'), set('closes', '1 hour later'), set('fee', '200 rupees')]);
  assert.equal(new Set(ids.map((x) => x.planId)).size, 1);
  const plans = (await room()).plans;
  assert.deepEqual([plans.length, plans[0]!.changes.map((c) => c.factId).sort()], [1, ['closes', 'fee', 'team']]);
  assert.equal((await store.keys('room-plans/')).filter((k) => k.includes(plans[0]!.id)).length, 1, 'the values of older versions are gone');
  await approvePlan(open(), plans[0]!.id, plans[0]!.rev);
  const r = await room();
  assert.equal(team(r), 'up to 5 people');
  assert.match(r.facts.find((f) => f.id === 'closes')!.value, /7:00 pm IST$/);
});
