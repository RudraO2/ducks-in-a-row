/** Leaked keys and scams are found by code, before any model or log sees the text. */

const KEYS: [string, RegExp][] = [
  ['Anthropic key', /\bsk-ant-[\w-]{16,}/g],
  ['OpenAI key', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}/g],
  ['Google key', /\bAIza[\w-]{30,}/g],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,})/g],
  ['Slack token', /\bxox[abeoprs]-[\w-]{10,}/g],
  ['AWS key', /\bA(?:KIA|SIA)[A-Z0-9]{16}\b/g],
  ['Hugging Face token', /\bhf_[A-Za-z0-9]{20,}/g],
  ['Produck key', /\bpk_(?!test_|live_)[\w-]{20,}/g],
  ['Stripe key', /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}/g],
  ['Telegram bot token', /\b\d{8,10}:AA[\w-]{32,}/g],
  ['Discord bot token', /\b[MNO][A-Za-z\d_-]{23,27}\.[\w-]{6}\.[\w-]{27,}/g],
  ['Supabase or JWT token', /\beyJ[\w-]{15,}\.eyJ[\w-]{15,}\.[\w-]{10,}/g],
  ['Private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g],
  ['Database address with a password', /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s:@/]+:[^\s@/]{4,}@[^\s]+/g],
];

export interface Shielded {
  /** The text without the secret. Only this version is ever stored. */
  text: string;
  /** "Anthropic key" */
  key?: string;
  scam?: string;
}

const hide = (secret: string): string => `${secret.slice(0, Math.min(6, Math.floor(secret.length / 4)))}…[hidden]`;

/** Well-known tricks. A model looks at the rest. */
const SCAMS: [string, RegExp][] = [
  ['A fake Discord or Steam address', /\bhttps?:\/\/(?!(?:[\w-]+\.)*(?:discord\.(?:com|gg|gift|new|dev|media)|discordapp\.(?:com|net)|steampowered\.com|steamcommunity\.com)(?:[/?#]|\s|$))[^\s/]*(?:d[i1l]sc[o0]r[db]|dlscord|discrod|steamcomm?unn?[i1l]t)[^\s]*/i],
  ['Free Nitro is a well-known trick', /\bfree\b[^\n]{0,30}\bnitro\b|\bnitro\b[^\n]{0,30}\bfree\b/i],
  ['It promises money for a small payment', /\b(?:double|triple)\s+(?:your|ur)\s+(?:money|crypto|btc|bitcoin|eth|usdt)\b|\b(?:send|pay|deposit)\b[^\n]{0,50}\b(?:claim|receive|unlock|release)\b[^\n]{0,30}\b(?:prize|reward|gift|airdrop|bonus)\b/i],
  ['It asks for a wallet phrase', /\b(?:seed|recovery|secret)\s+phrase\b[^\n]{0,60}\b(?:enter|send|verify|connect|share)\b|\b(?:connect|verify|validate)\s+(?:your|ur)\s+wallet\b/i],
];

export function shield(raw: string): Shielded {
  let text = raw;
  let key: string | undefined;
  for (const [name, pattern] of KEYS) {
    text = text.replace(pattern, (found) => {
      key ??= name;
      return hide(found);
    });
  }
  // Hidden before, in a practice chat that is read later.
  const hidden = /(\S{3,6})…\[hidden\]/.exec(text)?.[1];
  if (hidden) key ??= KEYS.find(([, pattern]) => pattern.source.includes(hidden))?.[0] ?? 'secret key';
  const scam = SCAMS.find(([, pattern]) => pattern.test(text))?.[0];
  return { text: scam ? text.replace(/\bhttps?:\/\/\S+/gi, '[link hidden]') : text, ...(key && { key }), ...(scam && { scam }) };
}
