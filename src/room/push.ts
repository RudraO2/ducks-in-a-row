import { createHmac, timingSafeEqual } from 'node:crypto';
import { sendNotification } from 'web-push';
import type { Card, Room } from '../shared/room.js';
import { SECRET } from '../server/secret.js';
import { waited } from './follow.js';
import { change, loadRoom } from './state.js';

/** A tap on the shoulder: only for what needs a person, never for what was handled alone. */

const keys = (): { publicKey: string; privateKey: string } | undefined => {
  const [publicKey, privateKey] = [process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY];
  return publicKey && privateKey ? { publicKey, privateKey } : undefined;
};
export const pushKey = (): string | undefined => keys()?.publicKey;

/** Lets one phone send exactly this answer to exactly this card, and nothing else. */
const permit = (roomId: string, card: Card, who: string): string => createHmac('sha256', SECRET).update(`push:${roomId}:${card.id}:${who}:${card.answer ?? ''}`).digest('base64url').slice(0, 24);
export function permitted(room: Room, card: Card, given: string): Room['crew'][number] | undefined {
  return room.crew.find((m) => {
    const want = permit(room.id, card, m.id);
    return given.length === want.length && timingSafeEqual(Buffer.from(given), Buffer.from(want));
  });
}

export async function subscribe(id: string, who: string, s: { endpoint: string; keys: { p256dh: string; auth: string } }): Promise<void> {
  await change(id, ({ own }) => {
    own.push = [...own.push.filter((p) => p.endpoint !== s.endpoint), { endpoint: s.endpoint, keys: s.keys, who }].slice(-20);
  });
}

export async function notify(room: Room, cards: Card[], home: string): Promise<void> {
  const k = keys();
  const open = cards.filter((c) => c.state === 'open');
  if (!k || !open.length || room.practice) return;
  const saved = await loadRoom(room.id);
  if (!saved?.own.push.length) return;
  const [first] = [...open].sort((a, b) => rank(a) - rank(b));
  const one = open.length === 1 ? first! : undefined;
  const wait = one && waited(one);
  const who = one && [...new Set(one.messages.map((m) => m.who))];
  const sendable = one?.answer && (one.kind === 'question' || one.kind === 'care') ? one : undefined;
  const text = !one ? open.map((c) => c.title).slice(0, 3).join(' · ') : sendable ? `Send: “${sendable.answer!.slice(0, 160)}”` : wait ? `${who!.slice(0, 2).join(' and ')} ${who!.length > 1 ? 'have' : 'has'} waited ${wait}` : one.why;
  const payload = (member: string): string => JSON.stringify({ title: one ? one.title : `${open.length} things need you`, body: text, url: `/desk/${room.id}${one ? `?card=${one.id}` : ''}`, tag: one?.id ?? room.id, ...(sendable && { send: { id: room.id, cardId: sendable.id, permit: permit(room.id, sendable, member) } }) });
  const gone: string[] = [];
  await Promise.all(
    saved.own.push.map(({ endpoint, keys, who }) =>
      sendNotification({ endpoint, keys }, payload(who), { vapidDetails: { subject: home, ...k }, TTL: 3_600, urgency: first!.kind === 'shield' || first!.kind === 'care' ? 'high' : 'normal', timeout: 8_000 })
        .catch((error: { statusCode?: number }) => {
          if (error.statusCode === 404 || error.statusCode === 410) gone.push(endpoint);
          else console.error('push', error.statusCode);
        }),
    ),
  );
  if (gone.length) await change(room.id, ({ own }) => void (own.push = own.push.filter((p) => !gone.includes(p.endpoint))));
}

/** Anything else the crew should know, such as the end of a vote. */
export async function tellCrew(id: string, news: { title: string; body: string; url: string; tag: string }, home?: string): Promise<void> {
  const k = keys();
  const saved = await loadRoom(id);
  if (!k || !home?.startsWith('https://') || !saved?.own.push.length || saved.room.practice) return;
  await Promise.all(saved.own.push.map(({ endpoint, keys }) => sendNotification({ endpoint, keys }, JSON.stringify(news), { vapidDetails: { subject: home, ...k }, TTL: 6 * 3_600, urgency: 'normal', timeout: 8_000 }).catch((error: { statusCode?: number }) => console.error('push', error.statusCode))));
}
const rank = (c: Card): number => ['shield', 'care', 'broken', 'question', 'page'].indexOf(c.kind);
