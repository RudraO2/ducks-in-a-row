import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as channels from '../room/channels.js';
import { Wire, WireError } from '../room/wire.js';
import type { Channel } from '../shared/room.js';

const home = 'https://ducksdemo.slack.com/archives/C0D25JHJXCY';
const channel = (more: Partial<Channel> = {}): Channel => ({ id: 'sl', kind: 'slack', name: '#general', mode: 'live', state: 'on', address: 'C0D25JHJXCY', url: home, ...more });
type Call = { path: string; query: Record<string, string>; body: any };

/** Slack as the desk meets it. The answers below have the shape of real ones. */
function slack(answer: (path: string, query: Record<string, string>) => object): { wire: Wire; calls: Call[] } {
  const calls: Call[] = [];
  const wire = new Wire({ token: () => 'xoxb', produckId: () => undefined, sleep: async () => undefined, fetch: (async (input: unknown, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const call = { path: url.pathname.replace('/api', ''), query: Object.fromEntries(url.searchParams), body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    return new Response(JSON.stringify({ ok: true, ...answer(call.path, call.query) }));
  }) as typeof fetch });
  return { wire, calls };
}

test('nothing we post in Slack can ping everybody, and the desk keeps the words as written', async () => {
  const { wire, calls } = slack(() => ({ ts: '1798725780.276229' }));
  const sent = await channels.send(wire, channel(), 'Q&A in Hall <B>. <!channel>', { once: 'a' });
  assert.equal(calls[0]!.body.text, 'Q&amp;A in Hall &lt;B&gt;. &lt;!channel&gt;');
  assert.deepEqual(sent, { remoteId: '1798725780.276229', text: 'Q&A in Hall <B>. <!channel>', url: `${home}/p1798725780276229` });
});

test('Slack writes links, people and signs its own way. The desk reads plain words', async () => {
  const text = 'Hi <@U1>, is <https://a.b/rules?x=1&amp;y=2|the rule page> right, or <https://a.b>? Q&amp;A in <#C9|help>, 5 &gt; 3 <!here>';
  const { wire } = slack((path) => (path === '/users.info' ? { user: { real_name: 'Kim Park', profile: { display_name: 'Kim' } } } : { messages: [{ ts: '5.1', user: 'U2', text }] }));
  const { messages } = await channels.read(wire, channel());
  assert.equal(messages[0]!.text, 'Hi @Kim, is the rule page (https://a.b/rules?x=1&y=2) right, or https://a.b? Q&A in #help, 5 > 3 @here');
});

test('a question inside an old thread is read once, and the answer goes into that thread', async () => {
  const top = [{ ts: '30.0', user: 'U7', text: 'new' }, { ts: '10.0', thread_ts: '10.0', user: 'U7', text: 'News', latest_reply: '25.5' }, { ts: '8.0', thread_ts: '8.0', user: 'U7', text: 'Older', latest_reply: '9.0' }];
  const { wire, calls } = slack((path) => (path === '/conversations.history' ? { messages: top } : path === '/conversations.replies' ? { messages: [top[1], { ts: '25.5', thread_ts: '10.0', user: 'U7', text: 'For teams too?' }] } : path === '/users.info' ? { user: { name: 'lee' } } : { ts: '31.0' }));
  const { messages, cursor } = await channels.read(wire, channel({ cursor: '20.0' }));
  assert.deepEqual(messages.map((m) => [m.text, m.under]), [['For teams too?', '10.0'], ['new', undefined]]);
  assert.equal(cursor, '30.0');
  assert.deepEqual(calls.filter((c) => c.path === '/conversations.replies').map((c) => c.query.ts), ['10.0'], 'only the thread that moved is asked for');
  assert.equal(messages[0]!.url, `${home}/p255?thread_ts=10.0&cid=C0D25JHJXCY`);

  await channels.send(wire, channel(), 'Yes', { once: 'b', replyTo: messages[0]!.remoteId });
  await channels.send(wire, channel(), 'Hello', { once: 'c', replyTo: messages[1]!.remoteId });
  await channels.remove(wire, channel(), messages[0]!.remoteId);
  assert.deepEqual(calls.slice(-3).map((c) => c.body.thread_ts ?? c.body.ts), ['10.0', '30.0', '25.5']);
});

test('the bot joins a public Slack channel by itself, and asks for an invitation to a private one', async () => {
  let shut = false;
  const { wire, calls } = slack((path) => (path === '/conversations.info' ? { channel: { name: 'general', is_member: false, is_private: shut } } : path === '/auth.test' ? { url: 'https://ducksdemo.slack.com/' } : {}));
  assert.deepEqual(await channels.look(wire, channel({ url: undefined } as Partial<Channel>)), { name: '#general', url: home });
  assert.ok(calls.some((c) => c.path === '/conversations.join'));
  shut = true;
  await assert.rejects(channels.look(wire, channel()), (e) => e instanceof WireError && /\/invite/.test(e.message));
});
