import { check } from './engine/check.js';

const [url, ...rest] = process.argv.slice(2);
const json = rest.includes('--json');
const unplug = rest.filter((a) => a.startsWith('--unplug=')).flatMap((a) => a.slice(9).split(','));
if (!url) {
  console.error('Usage: npm run check -- <link> [--json] [--unplug=firecrawl,exa]');
  process.exit(2);
}

const report = await check(
  { url, unplug },
  {
    emit: (e) => {
      if (json) return;
      if (e.type === 'say') console.error(`  ${e.text}`);
      if (e.type === 'call') console.error(`  [${e.call.outcome}] ${e.call.route} ${e.call.status} ${e.call.ms} ms ${e.call.note ?? ''}`);
      if (e.type === 'source' && e.source.status !== 'reading') console.error(`  ${e.source.status}: ${e.source.title} (${e.source.via ?? e.source.reason})`);
    },
  },
);

if (json) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`\n${report.subject.title}\n${report.headline || report.error}\n`);
  const claims = new Map(report.claims.map((c) => [c.id, c]));
  const names = new Map(report.sources.map((s) => [s.id, s.title]));
  for (const q of report.questions) {
    if (q.state === 'single') continue;
    console.log(`${q.state.toUpperCase()}  ${q.label}  [${q.confidence}]`);
    for (const row of q.rows) {
      console.log(`   ${row.display}`);
      for (const id of row.claimIds) {
        const c = claims.get(id)!;
        console.log(`      ${names.get(c.sourceId)}: "${c.quote.replace(/\s+/g, ' ')}"`);
      }
    }
    if (q.state === 'disagree') console.log(`   Why: ${q.reasons.join(' | ')}\n   ${q.safe ?? ''}`);
  }
  console.log(`\n${report.stats.ms} ms, ${report.stats.modelCalls} model calls, $${report.stats.usd.toFixed(4)}`);
}
process.exit(report.status === 'failed' ? 2 : report.questions.some((q) => q.state === 'disagree') ? 1 : 0);
