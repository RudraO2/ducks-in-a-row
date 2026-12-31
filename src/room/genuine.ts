/**
 * Most of a busy chat is people talking to each other. Code reads every message first and passes on
 * only what could be a question, a cry for help or a trick, so chatter costs nothing.
 *
 * It is generous on purpose. The model still decides what a message is. This only decides what it
 * never has to see, and a script or a length we can not judge always goes through.
 */

/** Words that ask, wherever they stand. English, Hinglish, and a few more languages in Latin letters. */
const ASKS = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${[
    'how|what|whats|when|whens|where|wheres|which|who|whom|whose|why|any ?(?:one|body|update|chance|idea|news)s?|whether|wondering',
    'doubts?|quer(?:y|ies)|questions?|clarif\\w*|confirm\\w*|confus\\w*|explain|tell (?:me|us)|let (?:me|us) know|need|looking for|not sure|unsure|pls|plz|please|kindly|help|allowed|possible|eligible|mandatory|compulsory|required',
    'kab|kaha|kahan|kaise|kaisa|kaisi|kya|kyu|kyun|kyunki|kitn[aei]|kaun|kon|kaunsa|konsa|kidhar|kisko|kiska|kisse|mil(?:ega|egi|enge|ta|ti)|chahiye|batao|bata|bataiye|sakt[aei]|zaroori|zaruri',
    'cu[aá]ndo|c[oó]mo|d[oó]nde|qu[eé]|qui[eé]n|cu[aá]l|cu[aá]nt[oa]s?|puedo|podemos|hay|necesito',
    'wann|wo|wie|was|wer|welche\\w*|warum|kann|k[oö]nnen|darf|d[uü]rfen|gibt|muss|brauch\\w*',
    'quand|o[uù]|comment|combien|quel\\w*|pourquoi|peut|puis-je|besoin|quando|onde|quanto|quem|posso|podemos|preciso',
  ].join('|')})(?![\\p{L}\\p{N}])`,
  'iu',
);

/** "Is the form open", "can we", "do I": only at the start of a thought. Elsewhere these words are in every sentence. */
const OPENS = /(?:^|[.!,;:\n]\s*|\b(?:hi|hey|hello|guys|bro|sir|ma'?am|all|everyone|and|so|but|also|ok|okay|or|btw)[\s,]+)(?:is|are|was|can|could|do|does|did|will|would|should|shall|may|must|has|have|am)(?:n'?t)?\s+(?:i|we|you|u|he|she|they|it|its|there|this|that|these|the|a|an|my|our|your|any|some|all|everyone|teams?|solo|students?|only)\b/iu;

/** Somebody may be in trouble, or something does not work. */
const TROUBLE = /(?<![\p{L}\p{N}])(?:sick|ill|unwell|hurt\w*|pain\w*|bleed\w*|faint\w*|dizz\w*|injur\w*|allerg\w*|vomit\w*|fever|ambulance|doctor|medic\w*|unsafe|scared|afraid|panic\w*|anxi\w*|cry\w*|depress\w*|suicid\w*|kill\w*|die|dying|emergency|harass\w*|bull(?:y|ied|ying)|abus\w*|threat\w*|insult\w*|creep\w*|uncomfortable|touch(?:ed|ing)|follow(?:ed|ing) me|stalk\w*|alone|lonely|cope|overwhelm\w*|exhaust\w*|burn(?:t|ed) ?out|stuck|stranded|lost|missing|stolen|nobody|no ?one|ignored|unfair|cheat\w*|fight\w*|argu\w*|kicked|removed|quit\w*|leav(?:e|ing)|giv(?:e|ing) up|drop(?:ping)? out|withdraw\w*|hopeless|desperate\w*|error|errors|fail\w*|broken?|crash\w*|bug|issues?|problems?|trouble|unable|cannot|(?:ca|could|wo|would|do|does|did|is|are|was|has|have|should)n'?t|feel\w*|safe\w*|not (?:work\w*|open\w*|load\w*|able|getting|receiv\w*|feeling|ok|okay|coming)|still (?:not|no|waiting)|reject\w*|block\w*|expired|refund\w*|charged|nahi|nhi|nahin|bimar|beemar|dar|madad|pareshan|kharab|ayuda|enferm[oa]|perdid[oa]|hilfe|krank|aide|malade|ajuda|doente)(?![\p{L}\p{N}])/iu;

/** Money, logins and links: where the tricks are. */
const RISK = /https?:|www\.|(?<![\p{L}\p{N}])(?:[\w-]+\.(?:com|net|org|xyz|io|in|co|gg|ru|top|link|site|live|app)|dm|dms|inbox me|wallet|crypto|btc|bitcoin|eth|usdt|nft|airdrop\w*|nitro|gift\w*|giveaway\w*|won|winner\w*|claim\w*|pay\w*|paid|fees?|cost\w*|price\w*|free|upi|otp|passwords?|passcode|pin|log ?in|sign ?in|credentials?|verif\w*|earn\w*|invest\w*|profit\w*|loan\w*|cash|money|refer\w*|api keys?|tokens?)(?![\p{L}\p{N}])|[$€£₹]/iu;

/** What an organiser decides. "submission form link" is a question without a question mark. */
const EVENT = /(?<![\p{L}\p{N}])(?:submi\w*|deadline\w*|due|extend\w*|extension\w*|postpon\w*|resched\w*|cancel\w*|registr\w*|register\w*|sign ?ups?|rules?|prizes?|certificat\w*|swag|goodies|judg\w*|criteria|results?|venue|address|schedule|agenda|timings?|organi[sz]ers?|admins?|mods?|mentors?|credits?|entry|ticket\w*|wifi|wi-fi|food|parking|accommodation|team size|teammates?|solo|form)(?![\p{L}\p{N}])/iu;

/** "What?", "really??", "kya", "fr?": a reaction, not a question anybody could answer. */
const REACTION = /^(?:(?:what|wat|wut|wtf|why|who|how|huh|eh|oh|ohh*|really|seriously|rly|fr|sure|right|no|na|yes|yeah|yea|ok|okay|k|same|nice|wow|bro|bruh|dude|man|guys|yaar|yar|bhai|kya|kyu|kyun|acha|achha|accha|sach|matlab|is|it|hai|re|are|arre|lol|lmao|haha+|hehe+|and|so|then|u|you)[\s?!.,]*){1,3}$/iu;

/** "Tomorrow 8 pm right": a question that ends like one. */
const ENDS = /(?<![\p{L}\p{N}])(?:right|correct|na|or not|or no|hai na|verdad|oder|non)[\s.!…]*$/iu;

/** Letters we have no words for. Then the model reads it. */
const OTHER_SCRIPT = /[^\P{L}\p{Script=Latin}]/u;
const LONG = 45;

/** Could this be for the organiser? `false` means nobody has to read it, a model included. */
export function mayMatter(raw: string): boolean {
  const text = raw.normalize('NFC').replace(/[’‘`]/g, "'").replace(/<[@#:][^>\s]*>|@[\p{L}\p{N}_.~-]+/gu, ' ').trim();
  if (!/[\p{L}\p{N}]/u.test(text)) return false;
  if (REACTION.test(text)) return false;
  if (/[?¿？؟]/.test(text) || OTHER_SCRIPT.test(text)) return true;
  if (text.split(/\s+/).length >= LONG) return true;
  return ENDS.test(text) || ASKS.test(text) || OPENS.test(text) || TROUBLE.test(text) || RISK.test(text) || EVENT.test(text);
}
