import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Report } from '../src/shared/types.js';
import { analyse, emptyReport, pastedPage } from '../src/engine/check.js';
import { Model } from '../src/engine/model.js';
import { baseline } from './baseline.js';
import { scoreCase, summarise } from './score.js';

/**
 * npx tsx --env-file=.env.local bench/run.ts dev|test|round2 [--baseline] [--only=slug] [--out=name]
 * Reads fixed pages, so no provider is called. Only the model is used.
 */
const [set = 'dev', ...flags] = process.argv.slice(2);
const useBaseline = flags.includes('--baseline');
const only = flags.find((f) => f.startsWith('--only='))?.slice(7);
const out = flags.find((f) => f.startsWith('--out='))?.slice(6) ?? `${set}-${useBaseline ? 'baseline' : 'ducks'}`;
const root = join(import.meta.dirname, `cases-${set}`);
const slugs = readdirSync(root).filter((s) => !only || s.includes(only));
const DAY = '2026-12-31';

const results: { slug: string; report: Report; score: ReturnType<typeof scoreCase>; ms: number; usd: number; failed?: string }[] = [];
const queue = [...slugs];

async function work(): Promise<void> {
  for (let slug = queue.shift(); slug; slug = queue.shift()) {
    const dir = join(root, slug);
    const spec = JSON.parse(readFileSync(join(dir, 'case.json'), 'utf8'));
    const pages = spec.sources.map((s: { file: string; label: string; kind: never; owner: never; url: string }, i: number) =>
      pastedPage({ label: s.label, text: readFileSync(join(dir, s.file), 'utf8'), kind: s.kind, owner: s.owner, url: s.url }, `s${i + 1}`),
    );
    const report = emptyReport({});
    report.subject = { title: spec.subject, about: '' };
    const model = new Model();
    const started = Date.now();
    let failed: string | undefined;
    try {
      if (useBaseline) await baseline(report, pages, model);
      else await analyse(report, pages, { model, day: DAY });
      report.status = 'done';
    } catch (error) {
      failed = error instanceof Error ? error.message : String(error);
      report.status = 'failed';
    }
    results.push({ slug, report, score: scoreCase({ ...spec, dir } as never, report), ms: Date.now() - started, usd: model.usage.usd, ...(failed && { failed }) });
  }
}

await Promise.all(Array.from({ length: 5 }, work));
results.sort((a, b) => a.slug.localeCompare(b.slug));
mkdirSync(join(import.meta.dirname, 'results'), { recursive: true });
writeFileSync(join(import.meta.dirname, 'results', `${out}.json`), JSON.stringify({ set, runAt: new Date().toISOString(), summary: summarise(results.map((r) => r.score)), cases: results.map(({ report, ...r }) => ({ ...r, questions: report.questions.filter((q) => q.state !== 'single'), claims: report.claims })) }, null, 1));
for (const r of results) if (r.failed) console.log(`FAILED ${r.slug}: ${r.failed}`);
console.log(JSON.stringify(summarise(results.map((r) => r.score)), null, 1).slice(0, 9000));
const ms = results.map((r) => r.ms).sort((a, b) => a - b);
console.log(`cases ${results.length}, median ${ms[Math.floor(ms.length / 2)]} ms, slowest ${ms.at(-1)} ms, $${results.reduce((n, r) => n + r.usd, 0).toFixed(4)}`);
