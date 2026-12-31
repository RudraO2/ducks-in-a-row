import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeStream } from 'node:stream/web';
import { handle } from './app.js';
import { tickRooms } from './room.js';

const port = Number(process.env.PORT ?? 8787);
process.env.DUCKS_LOCAL = `http://localhost:${port}`;
const dist = join(import.meta.dirname, '../../web/dist');
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);
  if (/^\/(api|practice)\//.test(url.pathname)) {
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const reply = await handle(
      new Request(url, {
        method: req.method ?? 'GET',
        headers: Object.entries(req.headers).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v] as [string, string]] : [])),
        ...(hasBody && { body: Readable.toWeb(req) as unknown as ReadableStream, duplex: 'half' }),
      } as RequestInit),
    );
    res.writeHead(reply.status, Object.fromEntries(reply.headers));
    if (reply.body) Readable.fromWeb(reply.body as unknown as NodeStream).pipe(res);
    else res.end();
    return;
  }
  const file = join(dist, normalize(url.pathname));
  const real = file.startsWith(dist) && existsSync(file) && statSync(file).isFile() ? file : join(dist, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[extname(real)] ?? 'application/octet-stream' });
  createReadStream(real).pipe(res);
}).listen(port, () => console.log(`Ducks in a Row on http://localhost:${port}`));

// On your own computer this process is the clock. Hosted, a schedule calls /api/tick.
let busy = false;
setInterval(async () => {
  if (busy) return;
  busy = true;
  await tickRooms(process.env.PUBLIC_URL ?? `http://localhost:${port}`, Date.now() + 120_000).catch((error: unknown) => console.error(error));
  busy = false;
}, 60_000).unref();
