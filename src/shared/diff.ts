/** A stretch of a text: the same as before, or something that went out and something that came in. */
export type Stretch = { same: string } | { out: string; in: string };

const word = (s: string): string => s.trim();

/**
 * Marks only the words that differ, so a long post can be checked at a glance. Nothing comes back when two texts
 * have too little in common, because then it is easier to read one after the other.
 */
export function compareWords(from: string, to: string): Stretch[] | undefined {
  const a = from.match(/\S+\s*/g) ?? [];
  const b = to.match(/\S+\s*/g) ?? [];
  if (a.length * b.length > 250_000) return undefined;
  const same = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length; i--; ) for (let j = b.length; j--; ) same[i]![j] = word(a[i]!) === word(b[j]!) ? same[i + 1]![j + 1]! + 1 : Math.max(same[i + 1]![j]!, same[i]![j + 1]!);
  if (same[0]![0]! < Math.max(a.length, b.length) * 0.4) return undefined;

  const all: Stretch[] = [];
  const change = (): { out: string; in: string } => {
    const last = all.at(-1);
    if (last && 'out' in last) return last;
    const fresh = { out: '', in: '' };
    all.push(fresh);
    return fresh;
  };
  for (let i = 0, j = 0; i < a.length || j < b.length; ) {
    if (i < a.length && j < b.length && word(a[i]!) === word(b[j]!)) {
      const last = all.at(-1);
      // The last word of the new text has no space behind it, but old words may still follow.
      const text = /\s$/.test(b[j]!) ? b[j]! : word(b[j]!) + (/\s*$/.exec(a[i]!)?.[0] ?? '');
      if (last && 'same' in last) last.same += text;
      else all.push({ same: text });
      i++, j++;
    } else if (j >= b.length || (i < a.length && same[i + 1]![j]! >= same[i]![j + 1]!)) change().out += a[i++]!;
    else change().in += b[j++]!;
  }

  // "1 to 4" became "up to 5". One word between two changes belongs to them, or the line reads like a riddle.
  return all.reduce<Stretch[]>((done, next) => {
    const [before, between] = [done.at(-2), done.at(-1)];
    if ('out' in next && before && 'out' in before && between && 'same' in between && !/\S\s+\S/.test(between.same)) {
      before.out += between.same + next.out;
      before.in += between.same + next.in;
      done.pop();
      return done;
    }
    done.push(next);
    return done;
  }, []);
}
