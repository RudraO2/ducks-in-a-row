import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

/**
 * A thin client for Produck's hosted MCP router. It has two tools, `search` and
 * `execute`, and both take a string of JavaScript.
 */

const ENDPOINT = process.env.PRODUCK_MCP_URL ?? 'https://agentic.tryproduck.com/mcp';

export interface RouteCall {
  route_id: string;
  path_params?: Record<string, string>;
  query?: Record<string, string>;
  body?: unknown;
}

export interface RouteReply {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

export interface RouteHit {
  routeId: string;
  summary?: string;
  access: 'public' | 'ready' | 'instant' | 'connect_required' | 'unknown';
}

export interface ProduckPort {
  search(query: string, provider?: string): Promise<RouteHit[]>;
  call(spec: RouteCall, timeoutMs: number): Promise<RouteReply>;
  close(): Promise<void>;
}

interface ToolOutput {
  result?: unknown;
  error?: unknown;
}

export class ProduckClient implements ProduckPort {
  private client?: Promise<Client>;

  constructor(private readonly key: string) {
    if (!key) throw new Error('PRODUCK_API_KEY is missing');
  }

  private connect(): Promise<Client> {
    this.client ??= (async () => {
      const client = new Client({ name: 'ducks-in-a-row', version: '0.1.0' });
      const transport = new StreamableHTTPClientTransport(new URL(ENDPOINT), {
        requestInit: { headers: { Authorization: `Bearer ${this.key}` } },
      });
      await client.connect(transport as Transport);
      return client;
    })();
    // A failed connection must not be remembered, or every later call fails too.
    this.client.catch(() => (this.client = undefined));
    return this.client;
  }

  private async run(tool: 'search' | 'execute', code: string, timeoutMs: number): Promise<unknown> {
    const ask = async (): Promise<Awaited<ReturnType<Client['callTool']>>> =>
      (await this.connect()).callTool({ name: tool, arguments: { code } }, undefined, { timeout: timeoutMs });
    const reply = await ask().catch((error: unknown) => {
      // The router forgets a session after a while. Then nothing has run yet, so start a new one and ask again.
      if (!/session (not found|expired|terminated|has ended)|(no|invalid|unknown) (valid )?session|not initialized/i.test(String(error))) throw error;
      this.client = undefined;
      return ask();
    });
    let out = reply.structuredContent as ToolOutput | undefined;
    if (!out) {
      const first = (reply.content as { type: string; text?: string }[] | undefined)?.[0];
      try {
        out = JSON.parse(first?.text ?? '') as ToolOutput;
      } catch {
        throw new Error(`Produck ${tool} sent something unreadable`);
      }
    }
    if (out.error) throw new Error(typeof out.error === 'string' ? out.error : JSON.stringify(out.error));
    return out.result;
  }

  async search(query: string, provider?: string): Promise<RouteHit[]> {
    // Without a provider the router ranks services. Ask again inside the best ones to get routes.
    const code = provider
      ? `async () => { const r = await produck.search(${JSON.stringify(query)}, { provider: ${JSON.stringify(provider)}, limit: 5 }); return r.candidates ?? []; }`
      : `async () => {
          const q = ${JSON.stringify(query)};
          const top = (await produck.search(q, { limit: 4 })).providers ?? [];
          const found = await Promise.all(top.map((p) => produck.search(q, { provider: p.id, limit: 3 }).catch(() => ({}))));
          return found.flatMap((f) => f.candidates ?? []);
        }`;
    const rows = (await this.run('search', code, 20_000)) as {
      routeId: string;
      summary?: string;
      auth_status?: RouteHit['access'];
    }[];
    return (Array.isArray(rows) ? rows : []).map((r) => ({
      routeId: r.routeId,
      summary: r.summary,
      access: r.auth_status ?? 'unknown',
    }));
  }

  async call(spec: RouteCall, timeoutMs: number): Promise<RouteReply> {
    const out = (await this.run('execute', `async () => produck.call(${JSON.stringify(spec)})`, timeoutMs)) as
      | Partial<RouteReply>
      | undefined;
    return { status: out?.status ?? 0, headers: out?.headers ?? {}, body: out?.body };
  }

  async close(): Promise<void> {
    const client = await this.client?.catch(() => undefined);
    this.client = undefined;
    await client?.close().catch(() => undefined);
  }
}
