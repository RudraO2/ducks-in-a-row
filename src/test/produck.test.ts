import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import type { Call } from '../shared/types.js';

/** A small stand-in for the hosted router. `refuse` is how many tool calls it turns away first. */
let refuse = 0;
let ran = 0;
const server = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString();
  if (text.includes('tools/call') && refuse-- > 0) {
    res.writeHead(401, { 'content-type': 'application/json' });
    return void res.end('{"jsonrpc":"2.0","id":5,"error":{"code":-32000,"message":"access denied, not authenticated"}}');
  }
  const mcp = new McpServer({ name: 'pond', version: '1' });
  mcp.registerTool('execute', { inputSchema: { code: z.string() } }, async () => {
    ran++;
    return { content: [{ type: 'text', text: JSON.stringify({ result: { status: 200, headers: {}, body: 'quack' } }) }] };
  });
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true } as ConstructorParameters<typeof WebStandardStreamableHTTPServerTransport>[0]);
  await mcp.connect(transport);
  const reply = await transport.handleRequest(new Request('http://pond/', { method: req.method!, headers: req.headers as Record<string, string>, ...(text && { body: text }) }));
  res.writeHead(reply.status, Object.fromEntries(reply.headers));
  res.end(await reply.text());
});
await new Promise<void>((r) => server.listen(0, r));
process.env.PRODUCK_MCP_URL = `http://localhost:${(server.address() as AddressInfo).port}/mcp`;
const { ProduckClient } = await import('../engine/produck.js');
const { Router } = await import('../engine/router.js');
const clients: InstanceType<typeof ProduckClient>[] = [];
after(async () => {
  await Promise.all(clients.map((c) => c.close()));
  server.close();
  server.closeAllConnections();
});

const calls: Call[] = [];
const resting = new Map<string, number>();
const ask = (): Promise<unknown> => {
  const client = new ProduckClient('key');
  clients.push(client);
  return new Router(client, { resting, onCall: (c) => calls.push(c) }).call({ route_id: 'exa:post:/search', body: {} }, 'Search');
};

test('a good key that is turned away for a moment is shown again, and the work runs once', async () => {
  refuse = 2;
  assert.deepEqual((await ask() as { body: unknown }).body, 'quack');
  assert.equal(ran, 1);
  assert.deepEqual(calls.map((c) => c.outcome), ['retried', 'retried', 'ok']);
  assert.match(calls[0]!.note!, /did not let us in/);
});

test('a router that keeps us out does not put the service behind it on the bench', async () => {
  refuse = 99;
  await assert.rejects(ask(), /did not let us in/);
  assert.equal(resting.size, 0);
  refuse = 0;
  await ask();
});
