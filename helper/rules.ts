import { createHash } from 'node:crypto';

/** The parts without WhatsApp in them, so that they can be tested. */

export interface Heard {
  id: string;
  who: string;
  text: string;
  at: string;
  mine?: boolean;
  replyTo?: string;
}
export interface Job {
  id: string;
  do: 'post' | 'edit' | 'remove';
  text?: string;
  target?: string;
}
export interface Result {
  id: string;
  ok: boolean;
  remoteId?: string;
  error?: string;
}

/** Group ids can contain a phone number, so the desk only gets a fingerprint. */
export const fingerprint = (jid: string): string => createHash('sha256').update(jid).digest('base64url').slice(0, 22);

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

/** "https://ducks.example/ abc.def.ghi" in any order, also with quotes around it. */
export function readCode(input: string): { site?: string; code: string } | undefined {
  const words = input.trim().split(/[\s"']+/);
  const code = words.find((w) => /^[\w-]{6,}\.[\w-]{6,}\.[\w-]{24}$/.test(w));
  const site = words.find((w) => /^https?:\/\/[^/]+/.test(w));
  return code ? { code, ...(site && { site: new URL(site).origin }) } : undefined;
}
