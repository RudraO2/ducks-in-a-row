import { createHash, createHmac } from 'node:crypto';

/** The parts without WhatsApp in them, so that they can be tested. */

export interface Heard {
  id: string;
  who: string;
  from?: string;
  text: string;
  at: string;
  mine?: boolean;
  replyTo?: string;
}
export interface Job {
  id: string;
  do: 'post' | 'edit' | 'remove' | 'pin' | 'unpin' | 'poll';
  text?: string;
  options?: string[];
  target?: string;
  /** Only as a reply to `target`. Without that message it is not sent at all. */
  only?: true;
}
export interface Result {
  id: string;
  ok: boolean;
  remoteId?: string;
  error?: string;
}

/** Group ids can contain a phone number, so the desk only gets a fingerprint. */
export const fingerprint = (jid: string): string => createHash('sha256').update(jid).digest('base64url').slice(0, 22);

/** Tells the desk that two messages are from the same person. The secret stays on this computer, so nobody else can work out the number. */
export const personOf = (jid: string, secret: string): string => createHmac('sha256', secret).update(jid).digest('base64url').slice(0, 16);

/** Mentions arrive as phone numbers. The desk does not need them, and a public answer must not repeat them. */
export const withoutNumbers = (text: string): string => text.replace(/@\d{6,20}\b/g, '@someone').replace(/(?<![\w/=.])(?:\+\d[\d\s-]{8,15}\d|[6-9]\d{4}[\s-]?\d{5})(?!\w)/g, '[number hidden]');

/** The name a person chose. Without one, a nickname that stays the same but says nothing about them. */
export const nameOf = (jid: string, name?: string | null): string => {
  const chosen = name?.trim();
  return chosen && !/^\+?[\d\s()-]{8,}$/.test(chosen) ? chosen.slice(0, 60) : `Somebody ${fingerprint(jid).slice(0, 3)}`;
};

/** WhatsApp blocks numbers that behave like machines. We write slowly, and never more than this. */
export const PER_HOUR = 40;
export const gap = (length: number, random = Math.random()): number => 1_500 + Math.min(length * 18, 4_000) + random * 2_500;
export function allowed(sentAt: number[], at = Date.now()): boolean {
  return sentAt.filter((t) => at - t < 3_600_000).length < PER_HOUR;
}

/** WhatsApp takes corrections for fifteen minutes. */
export const canEdit = (sentAt: number, at = Date.now()): boolean => at - sentAt < 14.5 * 60_000;

/** Each person counts once, with their last choice. An empty choice takes the vote back. */
export function countVotes(options: number, votes: Record<string, number[]>): number[] {
  const counts = Array<number>(options).fill(0);
  for (const chosen of Object.values(votes)) for (const i of chosen) if (i >= 0 && i < options) counts[i]!++;
  return counts;
}

/** The address of a desk with its key, as the desk shows it: https://site/w/key */
export function readAddress(text: string): { site: string; key: string } | undefined {
  if (!URL.canParse(text)) return undefined;
  const { protocol, hostname, origin, pathname } = new URL(text);
  const key = /^\/w\/([\w-]{4,}\.[\w-]{4,}\.[\w-]{24})$/.exec(pathname)?.[1];
  // The key travels with every request, so only encrypted, or to this computer.
  return key && (protocol === 'https:' || (protocol === 'http:' && hostname === 'localhost')) ? { site: origin, key } : undefined;
}
