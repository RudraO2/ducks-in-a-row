import { createHash } from 'node:crypto';

export interface PageLink {
  text: string;
  url: string;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', middot: '·', rarr: '→', times: '×' };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, code: string) => {
    if (code[0] === '#') {
      const n = code[1]?.toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
    }
    return ENTITIES[code.toLowerCase()] ?? all;
  });
}

/** Turn a page's HTML into readable text, one block per line. */
export function htmlToText(html: string): { text: string; title: string; links: PageLink[] } {
  const title = decodeEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').trim();
  const body = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|template|svg|head)\b[\s\S]*?<\/\1>/gi, ' ')
    // Words that are struck through are no longer said. Organisers leave old dates on the page this way.
    .replace(/<(del|s|strike)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(\w+)\b[^>]*style\s*=\s*["'][^"']*line-through[^"']*["'][^>]*>[^<]*<\/\1>/gi, ' ');
  const links: PageLink[] = [];
  for (const m of body.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    links.push({ url: decodeEntities(m[1]!), text: tidy(decodeEntities(m[2]!.replace(/<[^>]+>/g, ' '))) });
  }
  const text = body
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|\/dt|\/dd|\/td|\/th|\/button|\/a)\b[^>]*>/gi, '\n')
    // Neighbouring elements are drawn apart even when the code has no space between them.
    .replace(/<\/[a-z][^>]*>\s*(?=<[a-z])/gi, ' ')
    .replace(/<[^>]+>/g, '');
  return { text: tidyLines(decodeEntities(text)), title, links };
}

/** Remove markdown marks but keep the words, so that quotes read naturally. */
export function markdownToText(markdown: string): { text: string; links: PageLink[] } {
  const links: PageLink[] = [];
  const text = markdown
    .replace(/\\\n/g, '\n')
    .replace(/~~(?=\S)[^~\n]+~~/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[((?:[^[\]]|\[[^\]]*\])*)\]\((\S+?)(?:\s+"[^"]*")?\)/g, (_, label: string, url: string) => {
      const words = label.replace(/\\/g, '').trim();
      links.push({ text: tidy(words), url });
      return words;
    })
    .replace(/^\s{0,3}(#{1,6}|>)\s+/gm, '')
    .replace(/^\s*([-*_]\s*){3,}$/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,;:!?]|$)/gm, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!|~>])/g, '$1');
  return { text: tidyLines(decodeEntities(text)), links };
}

const tidy = (s: string): string => s.replace(/\s+/g, ' ').trim();

export function tidyLines(s: string): string {
  return s
    .replace(/\r/g, '')
    .replace(/[\u200b\u200c\u200d\u2060\ufeff]/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0\u202f]+/g, ' ').trim())
    .filter((line, i, all) => line !== '' || (i > 0 && all[i - 1] !== ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const hashOf = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 16);

export interface Located {
  quote: string;
  before: string;
  after: string;
  at: number;
}

/**
 * Find a quote in the page. Spacing, letter case and the style of dashes and quote marks
 * may differ. Everything else must match, and what we return is the page's own text.
 */
export function locate(page: string, quote: string, context = 160, after = -1): Located | undefined {
  const wanted = fold(quote.trim().replace(/^["“'‘]+|["”'’]+$/g, '').replace(/^\.\.\.|\.\.\.$/g, '')).text.trim();
  if (wanted.length < 2) return undefined;
  const { text, map } = fold(page);
  let from = 0;
  let at = -1;
  for (;;) {
    at = text.indexOf(wanted, from);
    if (at < 0) return undefined;
    // "4 members" must not match inside "14 members".
    const left = at === 0 || !(isWord(text[at - 1]!) && isWord(wanted[0]!));
    const end = at + wanted.length;
    const right = end >= text.length || !(isWord(text[end]!) && isWord(wanted[wanted.length - 1]!));
    if (left && right && map[at]! > after) break;
    from = at + 1;
  }
  const start = map[at]!;
  const stop = map[at + wanted.length - 1]! + 1;
  return {
    quote: page.slice(start, stop),
    before: page.slice(Math.max(0, start - context), start),
    after: page.slice(stop, stop + context),
    at: start,
  };
}

const isWord = (c: string): boolean => /[\p{L}\p{N}]/u.test(c);

/** Lower-case, single-spaced copy of the text, with a map back to the original positions. */
function fold(s: string): { text: string; map: number[] } {
  let text = '';
  const map: number[] = [];
  let space = false;
  for (let i = 0; i < s.length; i++) {
    let c = s[i]!;
    if (/\s/.test(c)) {
      if (space || text === '') continue;
      space = true;
      c = ' ';
    } else {
      space = false;
      if ('–—‐‑‒−'.includes(c)) c = '-';
      else if ('‘’‛′'.includes(c)) c = "'";
      else if ('“”„″'.includes(c)) c = '"';
      else {
        const low = c.toLowerCase();
        c = low.length === 1 ? low : c;
      }
    }
    text += c;
    map.push(i);
  }
  return { text, map };
}

const LITTLE = new Set(['the', 'what', 'when', 'how', 'does', 'are', 'for', 'and', 'you', 'can', 'must', 'many', 'much', 'who', 'which', 'where', 'will', 'there', 'any']);
const wordsOf = (s: string): Set<string> => new Set((s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((w) => !LITTLE.has(w)).map((w) => w.replace(/is(ation|e|ing|ed|es|ations)$/, 'iz$1').replace(/(ing|ed|es|s)$/, '')));

/** How many words two short texts share, from 0 to 1. */
export function likeness(a: string, b: string): number {
  const [x, y] = [wordsOf(a), wordsOf(b)];
  if (x.size === 0 || y.size === 0) return 0;
  return (2 * [...x].filter((w) => y.has(w)).length) / (x.size + y.size);
}
