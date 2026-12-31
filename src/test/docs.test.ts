import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Model } from '../engine/model.js';
import type { ProduckPort } from '../engine/produck.js';
import type { Room } from '../shared/room.js';

process.env.DUCKS_DATA = mkdtempSync(join(tmpdir(), 'ducks-docs-'));
const { Context, Refusal } = await import('../room/context.js');
const { act } = await import('../room/act.js');
const { begin } = await import('../room/start.js');
const { loadRoom } = await import('../room/state.js');
const { split, readDocs } = await import('../room/docs.js');
const { take } = await import('../room/inbox.js');
const { mayMatter } = await import('../room/genuine.js');
const { eventPage } = await import('../room/event.js');

const me = { id: 'owner', name: 'Organiser', role: 'owner' as const };
const far = Date.now() + 60_000;
const URL_ = 'https://handbook.invalid/quack';
const filler = 'Everybody is welcome, also when you have never written a line of code before.\nBring a laptop and a charger.';

/** A document that somebody edits, a chat that writes down what it was sent, and a model that quotes. */
async function setUp() {
  const doc = { text: '' };
  const sent: { url: string; body: any }[] = [];
  let reads = 0;
  const produck = { search: async () => [], close: async () => undefined, call: async () => (reads++, doc.text ? { status: 200, headers: {}, body: { data: { markdown: doc.text, metadata: { title: 'Crew handbook' } } } } : { status: 404, headers: {}, body: '' }) } as unknown as ProduckPort;
  const fetcher = async (url: string, init?: RequestInit): Promise<Response> => {
    const body = JSON.parse(String(init?.body));
    sent.push({ url, body });
    return new Response(JSON.stringify({ id: String(sent.length), content: body.content }), { status: 200 });
  };
  const ask = async (_: unknown, system: string, prompt: string): Promise<unknown> => {
    if (system.startsWith('You get the facts of an event and a document')) {
      const id = /"id":"([\w-]+)","question":"When do submissions close\?"/.exec(prompt)![1]!;
      const body = prompt.split('<document>')[1]!;
      return { lines: [...body.matchAll(/Submissions close at (.*?)\./g)].map((m) => ({ fact: id, quote: m[0], value: m[1] })) };
    }
    if (system.startsWith('You sort')) {
      const id = /"id":"([\w-]+)","title":"[^"]*","text":"[^"]*charger/.exec(prompt)?.[1];
      return { groups: [...prompt.split('<messages>')[1]!.matchAll(/"id":"([\w-]+)"/g)].map((m) => ({ messages: [m[1]], kind: 'question', card: null, title: 'What to bring?', why: '', grounds: id ? [{ id, quote: 'Bring a laptop and a charger' }] : [], answer: id ? 'A laptop and a charger.' : null })) };
    }
    throw new Error('down');
  };
  const wire = { token: () => 'secret', produckId: () => undefined, sleep: async () => undefined, fetch: fetcher as typeof fetch, produck };
  const make = (id: string): InstanceType<typeof Context> => new Context(id, 'Organiser', undefined, { model: { deadline: Infinity, ask } as unknown as Model, wire, home: 'https://ducks.example' });
  const { ctx } = await begin({ title: 'Pond Hack' }, make, 'https://ducks.example', far);
  await ctx.save(({ room }) => {
    room.channels.push({ id: 'c1', kind: 'discord', name: '#help', mode: 'live', state: 'on', address: '1'.repeat(17) });
    Object.assign(room.facts.find((f) => f.topic === 'Submit by')!, { value: '6 pm', state: 'set' });
    room.posts.push({ id: 'p1', channelId: 'c1', at: '2026-12-31T00:00:00Z', text: 'Submit by 6 pm!', kind: 'announcement', state: 'sent', remoteId: '9', mentions: [{ factId: room.facts.find((f) => f.topic === 'Submit by')!.id, quote: '6 pm' }] });
  });
  const room = async (): Promise<Room> => (await loadRoom(ctx.id))!.room;
  return { doc, sent, ctx, room, reads: () => reads };
}
const heard = (id: string, text: string) => ({ id, channelId: 'c1', who: 'Zoe', text, at: new Date().toISOString(), remoteId: id, bot: false });

test('a line that changes in the document becomes a plan, and nothing moves before the yes', async () => {
  const { doc, sent, ctx, room } = await setUp();
  doc.text = `${filler}\nSubmissions close at 6 pm.`;
  await act(ctx, { do: 'add-doc', url: URL_ }, me, '', far);
  assert.equal((await room()).docs![0]!.title, 'Crew handbook');
  await assert.rejects(act(ctx, { do: 'add-doc', url: URL_ }, me, '', far), Refusal);

  doc.text = `${filler}\nSubmissions close at 9 pm.`;
  const { planId } = await act(ctx, { do: 'read-docs' }, me, '', far);
  let r = await room();
  assert.equal(r.facts.find((f) => f.topic === 'Submit by')!.value, '6 pm');
  assert.deepEqual([sent.length, r.cards.at(-1)!.planId, r.cards.at(-1)!.state], [0, planId, 'open']);
  await act(ctx, { do: 'approve-plan', planId: planId! }, me, '', far);
  r = await room();
  const fact = r.facts.find((f) => f.topic === 'Submit by')!;
  assert.deepEqual([fact.value, fact.source.url, fact.source.quote], ['9 pm', URL_, 'Submissions close at 9 pm.']);
  assert.equal(r.posts.find((p) => p.id === 'p1')!.text, 'Submit by 9 pm!');
  assert.equal(r.cards.find((c) => c.planId === planId)!.state, 'done');
  // Reading it again finds nothing new.
  assert.deepEqual(await act(ctx, { do: 'read-docs' }, me, '', far), {});
});

test('an answer from the document carries its link, a hand-written one does not', async () => {
  const { doc, sent, ctx, room } = await setUp();
  doc.text = filler;
  await act(ctx, { do: 'add-doc', url: URL_ }, me, '', far);
  await take(ctx, [heard('m1', 'what should I bring?')]);
  assert.equal(sent.at(-1)!.body.content, `A laptop and a charger.\nSource: ${URL_}`);
  await act(ctx, { do: 'settings', links: false }, me, '', far);
  await take(ctx, [heard('m2', 'what do we need with us?')]);
  assert.equal(sent.at(-1)!.body.content, 'A laptop and a charger.');
  await act(ctx, { do: 'settings', links: true, auto: false }, me, '', far);
  await take(ctx, [heard('m3', 'what to pack?')]);
  await act(ctx, { do: 'answer', cardId: (await room()).cards.at(-1)!.id, text: 'Just yourself.', keep: false }, me, '', far);
  assert.equal(sent.at(-1)!.body.content, 'Just yourself.');
  assert.deepEqual(eventPage(await room()).answers, [], 'the document is not copied to the public page');
});

test('a changed fact corrects the source line, and asks a person to correct the document', async () => {
  const { doc, ctx, room } = await setUp();
  doc.text = `${filler}\nSubmissions close at 6 pm.`;
  await act(ctx, { do: 'add-doc', url: URL_ }, me, '', far);
  await ctx.save(({ room }) => {
    const id = room.facts.find((f) => f.topic === 'Submit by')!.id;
    room.posts.push({ id: 'a1', channelId: 'c1', at: '2026-12-31T00:00:00Z', text: `6 pm.\nSource: ${URL_}`, source: `Source: ${URL_}`, kind: 'answer', state: 'sent', remoteId: '10', mentions: [{ factId: id, quote: '6 pm' }] });
  });
  const factId = (await room()).facts.find((f) => f.topic === 'Submit by')!.id;
  const { planId } = await act(ctx, { do: 'set-fact', factId, value: '9 pm' }, me, '', far);
  await act(ctx, { do: 'approve-plan', planId: planId! }, me, '', far);
  const r = await room();
  assert.equal(r.posts.find((p) => p.id === 'a1')!.text, `9 pm.\nSource: https://ducks.example/e/${r.id}`);
  const card = r.cards.find((c) => c.kind === 'page')!;
  assert.match(card.title, /Crew handbook still says the old thing/);
  assert.match(card.fix!.from, /6 pm/);
  assert.ok(r.notes.every((n) => !n.text.includes('close at 6 pm.')), 'answers no longer rest on the old line');
  // Somebody corrects the document, and the card is finished without a click.
  doc.text = `${filler}\nSubmissions close at 9 pm.`;
  await act(ctx, { do: 'read-docs' }, me, '', far);
  assert.equal((await room()).cards.find((c) => c.id === card.id)!.state, 'done');
});

test('a fact that moves twice leaves one line to correct, and none when it moves back', async () => {
  const { doc, ctx, room } = await setUp();
  doc.text = `${filler}\nSubmissions close at 6 pm.`;
  await act(ctx, { do: 'add-doc', url: URL_ }, me, '', far);
  const factId = (await room()).facts.find((f) => f.topic === 'Submit by')!.id;
  const decide = async (value: string) => {
    const { planId } = await act(ctx, { do: 'set-fact', factId, value }, me, '', far);
    await act(ctx, { do: 'approve-plan', planId: planId! }, me, '', far);
    return (await room()).cards.filter((c) => c.kind === 'page' && c.state === 'open');
  };
  await decide('9 pm');
  const [card, ...more] = await decide('10 pm');
  assert.equal(more.length, 0);
  assert.match(card!.fix!.from, /close at 6 pm/, 'the document itself was never touched');
  assert.match(card!.fix!.to, /close at 10 pm/);
  assert.match(card!.why, /10 pm/);
  assert.deepEqual(await decide('6 pm'), []);
});

test('the clock does not pay for a document every five minutes, and a lost one is told once', async () => {
  const { doc, ctx, room, reads } = await setUp();
  doc.text = filler;
  await act(ctx, { do: 'add-doc', url: URL_ }, me, '', far);
  const before = reads();
  await readDocs(ctx, far);
  assert.equal(reads(), before);
  doc.text = '';
  await ctx.save(({ room }) => void (room.docs![0]!.readAt = '2026-01-01T00:00:00Z'));
  await readDocs(ctx, far);
  await readDocs(ctx, far);
  const r = await room();
  assert.equal(r.docs![0]!.state, 'broken');
  assert.equal(r.cards.filter((c) => c.kind === 'broken').length, 1);
  assert.ok(r.notes.length > 0, 'what it said before is kept');
  await act(ctx, { do: 'remove-doc', docId: r.docs![0]!.id }, me, '', far);
  assert.equal((await room()).notes.length, 0);
});

test('a long document is cut into pieces under its own headings', () => {
  const parts = split(`Welcome\n${'A line about the pond. '.repeat(20)}\nPrizes\n${'Money for the winners. '.repeat(20)}`, 'Handbook');
  assert.deepEqual(parts.map((p) => p.title), ['Handbook', 'Prizes']);
  assert.ok(split('x'.repeat(9_000), 'Wall').every((p) => p.text.length <= 2_500));
});

test('chatter never costs a call, and nothing that could matter is dropped', async () => {
  for (const text of ['hi', 'Yeah', 'Omg', 'Noice', '?', 'what??', 'Bro is so unemployed lol', 'I love you', '@someone', 'It will start at 8pm', '😂😂', 'thanks bro']) assert.equal(mayMatter(text), false, text);
  for (const text of ['tomorrow 8pm right', 'submission deadline', 'where to submittt??', 'kab tak submit karna hai', 'i dont feel safe here', 'can we be five', 'so is it open', 'free nitro at bit.ly/x', 'cuándo termina', 'कब है', 'I cant find the form', 'does any one got the problem statement', 'wo ist der Raum']) assert.equal(mayMatter(text), true, text);
  const { ctx, room } = await setUp();
  let asked = 0;
  const count = new Context(ctx.id, 'Ducks', undefined, { model: { deadline: Infinity, ask: async () => (asked++, { groups: [] }) } as unknown as Model });
  await take(count, [heard('q1', 'lol'), heard('q2', 'Nah man'), heard('q3', 'good morning')]);
  assert.deepEqual([asked, (await room()).counts.quiet], [0, 3]);
});
