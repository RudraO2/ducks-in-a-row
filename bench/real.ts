import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Report } from '../src/shared/types.js';
import { analyse, emptyReport } from '../src/engine/check.js';
import { Model } from '../src/engine/model.js';
import { baseline } from './baseline.js';

/**
 * npx tsx --env-file=.env.local bench/real.ts [runs] [quackathon|gsoc]
 * Real pages, saved with two sample reports: the Quackathon on the first morning and Google Summer of Code 2027.
 * The mismatches below were checked by hand on the pages. Both sides must stand in one question.
 */
const SETS: Record<string, Record<string, [RegExp, RegExp]>> = {
  quackathon: {
    'submissions close': [/\b1 Jan|Jan(uary)? 1\b/i, /30 Dec|Dec(ember)? 30|24 hours after|24h after/i],
    'build length': [/48/, /24/],
    kickoff: [/30 Dec|Dec(ember)? 30/i, /29 Dec|Dec(ember)? 29/i],
    'first prize': [/20,000/, /25,000|25K/i],
    'second prize': [/10,000/, /15,000|15K/i],
  },
  gsoc: {
    'organisations open': [/Jan(uary)? 18|18 Jan/i, /Jan(uary)? 22|22 Jan/i],
    'organisations close': [/Feb(ruary)? 2\b|\b2 Feb/i, /Feb(ruary)? 6|\b6 Feb/i],
    'organisations announced': [/Feb(ruary)? 18|18 Feb/i, /Feb(ruary)? 21|21 Feb/i],
    'contributors open': [/Mar(ch)? 15|15 Mar/i, /Mar(ch)? 18|18 Mar/i],
    'contributors close': [/Mar(ch)? 30|30 Mar|15[–-]30/i, /Apr(il)? 2\b|\b2 Apr/i],
    'projects announced': [/Apr(il)? 29|29 Apr/i, /May 1\b|\b1 May/i],
    'coding starts': [/May 24|24 May/i, /June/i],
  },
};
const runs = Number(process.argv[2] ?? 10);
const only = process.argv[3];
const lines: string[] = [];
const say = (s: string): void => {
  lines.push(s);
  console.log(s);
};

/** Both answers are in one question that is shown as a mismatch, on different rows. */
function found(report: Report, [a, b]: [RegExp, RegExp]): boolean {
  return report.questions.some((q) => q.state === 'disagree' && q.rows.some((x, i) => a.test(x.display) && q.rows.some((y, j) => i !== j && b.test(y.display))));
}

for (const [name, want] of Object.entries(SETS)) {
  if (only && only !== name) continue;
  const saved = name === 'quackathon' ? 'quackathon-before' : name;
  const file = (n: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../samples', `${n}.json`), 'utf8'));
  const sample: Report = file(saved);
  const texts: Record<string, string> = file(`${saved}-texts`);
  const pages = sample.sources.filter((s) => texts[s.id]).map((s) => ({ source: { ...s, status: 'read' as const }, page: { text: texts[s.id]! } }));
  for (const who of ['engine', 'one prompt'] as const) {
    const hits: Record<string, number> = Object.fromEntries(Object.keys(want).map((k) => [k, 0]));
    const each: string[] = [];
    const times: number[] = [];
    let usd = 0;
    // Two at a time, so that the times mean something.
    let left = runs;
    const work = async (): Promise<void> => {
      while (left-- > 0) {
        const report = emptyReport({});
        report.subject = sample.subject;
        const model = new Model();
        const began = Date.now();
        try {
          if (who === 'engine') await analyse(report, pages, { model, day: '2026-12-31' });
          else await baseline(report, pages, model);
        } catch (error) {
          each.push('failed');
          say(`   a run failed: ${error instanceof Error ? error.message : String(error)}`);
          continue;
        }
        const got = Object.keys(want).filter((k) => found(report, want[k]!));
        for (const k of got) hits[k]!++;
        each.push(String(got.length));
        times.push(Date.now() - began);
        usd += model.usage.usd;
      }
    };
    await Promise.all([work(), work()]);
    const total = Object.values(hits).reduce((a, b) => a + b, 0);
    times.sort((a, b) => a - b);
    say(`${name}, ${who}: ${total} of ${runs * Object.keys(want).length} found, per run ${each.join(' ')}, median ${((times[Math.floor(times.length / 2)] ?? 0) / 1000).toFixed(1)} s, $${(usd / runs).toFixed(4)} a run`);
    say(`   ${Object.entries(hits).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  }
}
writeFileSync(join(import.meta.dirname, 'results', `real${only ? `-${only}` : ''}-latest.txt`), `${new Date().toISOString()}, ${runs} runs each\n${lines.join('\n')}\n`);
