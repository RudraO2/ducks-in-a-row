import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import type { Report } from '../shared/types.js';
import { Problem, spend } from './http.js';
import { loadReport } from './app.js';
import { act } from '../room/act.js';
import { Refusal } from '../room/context.js';
import { eventPage } from '../room/event.js';
import { ask } from '../room/inbox.js';
import { memberBy } from '../room/state.js';
import { crewContext, quietly, roomOf } from './room.js';

const EVENT = z.string().max(300).describe('Link of the event page, or its id');
const idOf = (event: string): string => /\/(?:e|desk)\/([\w-]+)/.exec(event)?.[1] ?? event.trim();
const say = (text: string, isError = false): { content: { type: 'text'; text: string }[]; isError: boolean } => ({ content: [{ type: 'text', text }], isError });
const problem = (error: unknown): ReturnType<typeof say> => {
  if (!(error instanceof Refusal || error instanceof Problem)) console.error(error);
  return say(error instanceof Refusal || error instanceof Problem ? error.message : 'Something broke on our side. Try again in a moment', true);
};

/** For other agents: check an event before you trust one page, ask an event, or prepare a change for the crew. */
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
  server.registerTool('event_facts', { description: 'The dates, rules and prizes of an event as its organisers decided them, with the latest changes. Use this instead of an old announcement.', inputSchema: { event: EVENT } }, async ({ event }) => {
    try {
      const page = eventPage((await roomOf(idOf(event))).room);
      const changes = page.changes.slice(0, 5).map((c) => `  ${c.topic}: was ${c.from}, now ${c.to} (${c.at})`);
      return say([`${page.title}${page.practice ? ' (a practice event, not a real one)' : ''}`, `${home}/e/${page.id}`, '', ...page.facts.map((f) => `${f.topic}: ${f.value || 'not decided yet'}`), ...(changes.length ? ['', 'Changed:', ...changes] : [])].join('\n'));
    } catch (error) {
      return problem(error);
    }
  });
  server.registerTool('ask_event', { description: 'Ask the organisers of an event a question. Answers come only from what they decided. A question without an answer goes to the crew.', inputSchema: { event: EVENT, question: z.string().min(2).max(1_000) } }, async ({ event, question }) => {
    try {
      const { room } = await roomOf(idOf(event));
      await spend(req, 'ask');
      const ctx = quietly(room.id, home, Date.now() + 60_000);
      const got = await ask(ctx, question, 'An agent').finally(() => ctx.finish());
      return say(got.answer ? [got.answer, ...(got.basis?.length ? ['', 'From:', ...got.basis.map((b) => `  "${b.quote}"`)] : [])].join('\n') : 'The organisers have not decided this yet. The question is now in their inbox.');
    } catch (error) {
      return problem(error);
    }
  });
  server.registerTool(
    'prepare_change',
    { description: 'For the crew of an event. Change a date, rule or prize and get the plan of everything that has to change with it. Nothing is posted: a person approves the plan at the desk. Needs the header x-room-key.', inputSchema: { event: EVENT, topic: z.string().max(60).describe('Name of the fact, as event_facts shows it'), value: z.string().min(1).max(300).describe('The new value, or a change such as "2 hours later"') } },
    async ({ event, topic, value }) => {
      try {
        const { room } = await roomOf(idOf(event));
        const me = memberBy(room, req.headers.get('x-room-key') ?? '');
        if (!me) return say('This needs the key of a crew member in the header x-room-key. It is the last part of the invite link', true);
        const fact = room.facts.find((f) => f.topic.toLowerCase() === topic.trim().toLowerCase());
        if (!fact) return say(`There is no fact with that name. These are here: ${room.facts.map((f) => f.topic).join(', ')}`, true);
        await spend(req, 'room');
        const ctx = crewContext(room.id, `${me.name}, with an agent`);
        const { planId } = await act(ctx, { do: 'set-fact', factId: fact.id, value }, me, home, Date.now() + 120_000);
        const after = await ctx.finish();
        const plan = after.plans.find((p) => p.id === planId);
        if (!plan) return say('Saved. Nothing else has to change.');
        return say([plan.title, '', ...plan.steps.map((s) => `- ${{ edit: 'Correct a message in', post: 'Post the news in', hand: 'By hand:' }[s.kind]} ${after.channels.find((c) => c.id === s.channelId)?.name ?? 'a channel that is gone'}`), '', `Nothing has been posted. Approve it here: ${home}/desk/${room.id}`].join('\n'));
      } catch (error) {
        return problem(error);
      }
    },
  );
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
