import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import type { Report } from '../shared/types.js';
import { loadReport } from './app.js';

/** The same check for other agents: ask before you trust a date you found on one page. */
export async function mcp(req: Request, home: string, run: (input: { url?: string; pasted?: { label: string; text: string; from?: 'organiser' | 'someone' }[] }) => Promise<Report>): Promise<Response> {
  const server = new McpServer({ name: 'ducks-in-a-row', version: '0.1.0' });
  server.registerTool(
    'check_link',
    {
      description:
        'Find out whether the official sources about an event, job, admission, course or product agree on dates, prices, limits and rules. Give a link, or an announcement as text, or both. Takes about a minute. Returns each question with the answers, exact quotes, links, and which answer to go with.',
      inputSchema: { url: z.string().url().optional(), announcement: z.string().max(60_000).optional().describe('Text of a message about the subject'), from_organiser: z.boolean().optional().describe('False when somebody else wrote the announcement') },
    },
    async ({ url, announcement, from_organiser }) => {
      const report = await run({ ...(url && { url }), ...(announcement && { pasted: [{ label: 'Announcement', text: announcement, from: from_organiser === false ? 'someone' as const : 'organiser' as const }] }) });
      return { content: [{ type: 'text', text: report.status === 'failed' ? report.error! : inWords(report, home) }], isError: report.status === 'failed' };
    },
  );
  server.registerTool('get_report', { description: 'Read a finished report by its id', inputSchema: { id: z.string() } }, async ({ id }) => {
    try {
      return { content: [{ type: 'text', text: inWords(await loadReport(id), home) }] };
    } catch (error) {
      return { content: [{ type: 'text', text: error instanceof Error ? error.message : 'Not found' }], isError: true };
    }
  });
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(req);
}

export function inWords(report: Report, home: string): string {
  const claims = new Map(report.claims.map((c) => [c.id, c]));
  const pages = new Map(report.sources.map((s) => [s.id, s]));
  const lines = [`${report.subject.title}: ${report.headline}`, `Report: ${home}/r/${report.id}`, ''];
  for (const q of report.questions) {
    lines.push(`${q.label} [${q.state}${q.state === 'disagree' ? `, ${q.confidence}` : ''}]`);
    q.rows.forEach((row, i) => {
      lines.push(`  ${q.state === 'disagree' && q.pick === i ? 'go with: ' : ''}${row.display}`);
      for (const id of row.claimIds) {
        const c = claims.get(id)!;
        const s = pages.get(c.sourceId);
        lines.push(`    "${c.quote.replace(/\s+/g, ' ')}" ${s?.title ?? ''} ${s?.url ?? ''}`.trimEnd());
      }
    });
    if (q.safe) lines.push(`  until settled: ${q.safe}`);
  }
  const bad = report.sources.filter((s) => s.status === 'failed');
  if (report.notes?.length) lines.push('', ...report.notes);
  if (bad.length) lines.push('', `Not read: ${bad.map((s) => `${s.title} (${s.reason})`).join('; ')}`);
  return lines.join('\n');
}
