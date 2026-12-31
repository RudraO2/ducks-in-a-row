/**
 * Is a page we found ourselves about the subject at all? A small event is often not on the web yet, and then a
 * search returns pages of other events. A model that is asked to find something tends to accept them.
 * So a found page has to name the subject. Pages that the organiser links to do not come here.
 */

const GENERIC = new Set(
  'a an and at by for from in is of on or the to with our your my new official event events hackathon hackathons hack competition contest challenge workshop conference summit meetup fest festival program programme edition season round online virtual annual national international global page site website rules guide faq plan'.split(' '),
);
const SMALL = new Set(['of', 'and', 'the', 'for', 'in', 'on', 'by', 'to', 'a', 'an', 'at']);

const wordsOf = (s: string): string[] => s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const END = '\n';
const isYear = (w: string): boolean => /^(19|20)\d\d$/.test(w);

/** How far apart the words of a name may stand: "Quackathon by Produck" and "Produck's first Quackathon" are the same name. */
const SPREAD = 3;

/** "Quackathon: 24 hours of agents (by Produck)" is called "Quackathon" everywhere else. */
function callNames(name: string): string[] {
  const inside = [...name.matchAll(/\(([^)]{4,})\)/g)].map((m) => m[1]!);
  const outside = name.replace(/\([^)]*\)/g, ' ');
  return [...new Set([outside, outside.split(/\s[-–—|·]\s|[:|]|,\s|\s(?:by|presented by|hosted by)\s/i)[0]!, ...inside].map((s) => s.trim()).filter(Boolean))];
}

export const namesIt = (page: string, names: string[]): boolean => {
  // A name does not run across the end of a sentence.
  const said = page.split(/[.!?]\s|\n/).flatMap((line) => [...wordsOf(line), END]);
  return names.flatMap(callNames).some((n) => oneName(said, n));
};

function oneName(said: string[], name: string): boolean {
  const own = wordsOf(name).filter((w) => !isYear(w));
  if (!own.length) return false;
  // The name as it is written, also when a page or an address writes it as one word.
  const joined = own.join('');
  if (own.length > 1 && joined.length >= 6 && said.join(' ').replaceAll(' ', '').includes(joined)) return true;

  const special = [...new Set(own.filter((w) => !GENERIC.has(w)))];
  // "Online Hackathon 2027" has no word of its own. Only the exact name counts, and that did not match.
  if (!special.length) return false;
  if (special.length === 1 && own.length === 1) return special[0]!.length >= 5 && said.includes(special[0]!);
  // One word of its own is a brand as often as a name: "Notion event". Then the plain words have to stand next to it.
  const need = special.length === 1 ? [...new Set(own)] : special;
  const spread = special.length === 1 ? 1 : SPREAD;

  const last = new Map<string, number>();
  for (const [i, w] of said.entries()) {
    if (w === END) last.clear();
    if (!need.includes(w)) continue;
    last.set(w, i);
    if (last.size === need.length && i - Math.min(...last.values()) < need.length + spread) return true;
  }
  const letters = own.filter((w) => !SMALL.has(w));
  const short = [own, letters].map((l) => l.map((w) => w[0]).join('')).filter((s) => s.length >= 4);
  return short.some((s) => said.includes(s)) || (own.includes('of') && letters.length >= 3 && said.some((w) => w.length >= 4 && w.replace('o', '') === letters.map((l) => l[0]).join('')));
}
