import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/** Plain page fetch, used when no router route can deliver a page. Public addresses only. */

export function isPublicAddress(ip: string): boolean {
  const v4 = /^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/i.exec(ip);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && (b === 168 || b === 0)) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    return true;
  }
  const v6 = ip.toLowerCase();
  // Only 2000::/3 is public. Everything else is local, reserved or mapped.
  return /^[23][0-9a-f]{3}:/.test(v6) && !v6.startsWith('2001:db8') && !v6.startsWith('2002:');
}

/** On your own computer the practice pages have no public address, so they are allowed by name. */
export const isOwnPractice = (url: URL): boolean => url.origin === process.env.DUCKS_LOCAL && url.pathname.startsWith('/practice/');

export async function assertPublic(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('That is not a web address');
  }
  if (isOwnPractice(url)) return url;
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only web addresses work here');
  if (url.username || url.password) throw new Error('Addresses with a login inside are not allowed');
  if (url.port && url.port !== '80' && url.port !== '443') throw new Error('Only normal web ports are allowed');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const found = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (found.length === 0) throw new Error('No website answers at that address');
  if (!found.every((f) => isPublicAddress(f.address))) throw new Error('That address is not on the public web');
  return url;
}

const MAX_BYTES = 4_000_000;

export async function fetchPage(raw: string, timeoutMs = 15_000): Promise<{ status: number; type: string; text: string; url: string }> {
  let url = await assertPublic(raw);
  const signal = AbortSignal.timeout(timeoutMs);
  for (let hop = 0; hop < 6; hop++) {
    const res = await fetch(url, {
      redirect: 'manual',
      signal,
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; DucksInARow/0.1)',
        accept: 'text/html,text/plain,application/xhtml+xml;q=0.9,*/*;q=0.5',
        'accept-language': 'en',
      },
    });
    const next = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && next) {
      await res.body?.cancel();
      url = await assertPublic(new URL(next, url).href);
      continue;
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body ?? []) {
      size += chunk.length;
      if (size > MAX_BYTES) break;
      chunks.push(chunk);
    }
    return {
      status: res.status,
      type: res.headers.get('content-type') ?? '',
      text: Buffer.concat(chunks).toString('utf8'),
      url: url.href,
    };
  }
  throw new Error('Too many redirects');
}
