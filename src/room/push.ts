import { sendNotification } from 'web-push';
import type { Card, Room } from '../shared/room.js';
import { change, loadRoom } from './state.js';

/** A tap on the shoulder: only for what needs a person, never for what was handled alone. */

const keys = (): { publicKey: string; privateKey: string } | undefined => {
  const [publicKey, privateKey] = [process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY];
  return publicKey && privateKey ? { publicKey, privateKey } : undefined;
};
export const pushKey = (): string | undefined => keys()?.publicKey;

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
  const payload = JSON.stringify({ title: open.length > 1 ? `${open.length} things need you` : first!.title, body: open.length > 1 ? open.map((c) => c.title).slice(0, 3).join(' · ') : first!.why, url: `/desk/${room.id}`, tag: room.id });
  const gone: string[] = [];
  await Promise.all(
    saved.own.push.map(({ endpoint, keys }) =>
      sendNotification({ endpoint, keys }, payload, { vapidDetails: { subject: home, ...k }, TTL: 3_600, urgency: first!.kind === 'shield' || first!.kind === 'care' ? 'high' : 'normal', timeout: 8_000 })
        .catch((error: { statusCode?: number }) => {
          if (error.statusCode === 404 || error.statusCode === 410) gone.push(endpoint);
          else console.error('push', error.statusCode);
        }),
    ),
  );
  if (gone.length) await change(room.id, ({ own }) => void (own.push = own.push.filter((p) => !gone.includes(p.endpoint))));
}
const rank = (c: Card): number => ['shield', 'care', 'broken', 'question', 'page'].indexOf(c.kind);
