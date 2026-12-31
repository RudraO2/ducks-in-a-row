import { createPublicKey, verify } from 'node:crypto';
import type { Context } from './context.js';
import { findMentions } from './facts.js';
import { ask } from './inbox.js';
import { sourceLine } from './source.js';
import { loadRoom, newKey, now } from './state.js';
import { store } from '../server/store.js';

/** The /ask and /facts commands. Discord calls us, so an answer takes seconds, and nobody has to poll. */

export const COMMANDS = [
  { name: 'ask', description: 'Ask about the event. Answers come only from what the organisers decided', type: 1, options: [{ type: 3, name: 'question', description: 'Your question', required: true, max_length: 500 }] },
  { name: 'facts', description: 'The dates and rules as they are right now', type: 1 },
];
export const discordPlace = (channelId: string): string => `discord/${channelId}.json`;

/** Only Discord can sign with this key. */
export function signed(body: string, signature: string | null, time: string | null, publicKey = process.env.DISCORD_PUBLIC_KEY ?? ''): boolean {
  if (!signature || !time || !/^[\da-f]{128}$/i.test(signature) || !/^[\da-f]{64}$/i.test(publicKey)) return false;
  // An old request that somebody kept must not work again.
  if (Math.abs(Date.now() / 1000 - Number(time)) > 300) return false;
  const key = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(publicKey, 'hex')]), format: 'der', type: 'spki' });
  return verify(null, Buffer.from(time + body), key, Buffer.from(signature, 'hex'));
}

interface Interaction {
  type: number;
  token: string;
  application_id: string;
  channel_id?: string;
  channel?: { parent_id?: string };
  data?: { name?: string; options?: { name: string; value: unknown }[] };
  member?: { nick?: string; user?: { global_name?: string; username?: string } };
}

const quiet = { allowed_mentions: { parse: [] } };

export function interact(raw: string, make: (roomId: string) => Context, home: string, later: (p: Promise<unknown>) => void): unknown {
  const i = JSON.parse(raw) as Interaction;
  if (i.type === 1) return { type: 1 };
  if (i.type !== 2 || !i.channel_id) return { type: 4, data: { content: 'That does not work here.', flags: 64 } };
  later(work(i, make, home));
  // "Thinking…" Discord wants a first answer in three seconds. The list of facts is only for the person who asked,
  // so it can not get old in the channel.
  return { type: 5, ...(i.data?.name === 'facts' && { data: { flags: 64 } }) };
}

async function work(i: Interaction, make: (roomId: string) => Context, home: string): Promise<void> {
  let said: ((messageId: string) => Promise<void>) | undefined;
  let content = 'Something broke on our side. Please ask the organisers directly.';
  try {
    const place = await store.read<{ roomId: string }>(discordPlace(i.channel_id!)) ?? (i.channel?.parent_id ? await store.read<{ roomId: string }>(discordPlace(i.channel.parent_id)) : undefined);
    const saved = place && (await loadRoom(place.roomId));
    if (!saved) content = 'This channel is not connected to an event yet.';
    else if (i.data?.name === 'facts') {
      const facts = saved.room.facts.filter((f) => f.shown);
      content = `**${saved.room.title}**\n${facts.map((f) => `${f.topic}: ${f.state === 'open' || !f.value ? 'not decided yet' : f.value}`).join('\n')}\n<${home}/e/${saved.room.id}>`.slice(0, 1_900);
    } else {
      const question = String(i.data?.options?.find((o) => o.name === 'question')?.value ?? '').slice(0, 500);
      const who = i.member?.nick || i.member?.user?.global_name || i.member?.user?.username || 'Somebody';
      const ctx = make(place!.roomId);
      const channel = saved.room.channels.find((c) => c.address === i.channel_id);
      const got = await ask(ctx, question, who, channel?.id);
      content = `> ${question.replace(/\n/g, ' ')}\n${got.answer ?? 'The organisers have not answered this yet. I passed it on to them.'}${got.answer ? (sourceLine(ctx, saved.room, got.basis) ?? '').replace(/https:\S+/g, '<$&>').replace(/^(?=.)/, '\n') : ''}`.slice(0, 1_900);
      // Everybody can read this answer, so it is corrected like any other post when a fact changes.
      const text = content;
      if (got.answer && got.basis?.length && channel) said = async (messageId) => {
        const about = saved.room.facts.filter((f) => got.basis!.some((b) => b.factId === f.id));
        const mentions = about.length ? ((await findMentions(ctx.model, about, [{ id: 'a', text }])).get('a') ?? []) : [];
        await ctx.save(({ room }) => void room.posts.push({ id: newKey(), channelId: channel.id, at: now(), text, mentions, kind: 'answer', state: 'sent', remoteId: messageId, ...(channel.url && { url: `${channel.url}/${messageId}` }) }));
      };
      await ctx.finish();
    }
  } catch (error) {
    console.error(error);
  }
  // The token of the command is the permission. It works for fifteen minutes.
  for (let tries = 0; tries < 3; tries++) {
    const reply = await fetch(`https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}/messages/@original`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content, ...quiet }), signal: AbortSignal.timeout(8_000) }).catch(() => undefined);
    if (reply?.ok) {
      const { id } = (await reply.json().catch(() => ({}))) as { id?: string };
      if (id) await said?.(id).catch((error: unknown) => console.error(error));
      return;
    }
    if (reply && reply.status < 500 && reply.status !== 429) return;
    await new Promise((r) => setTimeout(r, 700 * (tries + 1)));
  }
}
