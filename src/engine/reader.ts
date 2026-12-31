import type { Source, SourceKind } from '../shared/types.js';
import { fetchPage, isOwnPractice } from './net.js';
import { message, RouteError, type Router } from './router.js';
import { hashOf, htmlToText, markdownToText, tidyLines, type PageLink } from './text.js';

export interface Page {
  url: string;
  title: string;
  text: string;
  links: PageLink[];
  via: string;
  hash: string;
  readAt: string;
  /** Set when this is somebody's stored copy and not the live page. */
  cached?: boolean;
  publishedAt?: string;
}

type Reader = { route: string; read: (url: string, router: Router, why: string, more: boolean, fresh: boolean, plain?: Promise<Page | undefined>) => Promise<Page> };

const page = (url: string, title: string, raw: { text: string; links: PageLink[] }, via: string, extra: Partial<Page> = {}): Page => ({
  url,
  title: title.trim() || new URL(url).hostname,
  text: raw.text,
  links: absolute(raw.links, url),
  via,
  hash: hashOf(raw.text),
  readAt: new Date().toISOString(),
  ...extra,
});

function absolute(links: PageLink[], base: string): PageLink[] {
  const seen = new Set<string>();
  const out: PageLink[] = [];
  for (const link of links) {
    try {
      const url = new URL(link.url, base);
      if (!/^https?:$/.test(url.protocol)) continue;
      url.hash = '';
      if (seen.has(url.href)) continue;
      seen.add(url.href);
      out.push({ text: link.text, url: url.href });
    } catch {
      // Not a link we can follow.
    }
  }
  return out;
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

interface Scraped {
  data?: { markdown?: string; metadata?: Record<string, unknown> };
}

/**
 * Asking for a live page is not enough. Measured on 31 Dec 2026: with maxAge 0 the reply can
 * still be a stored copy, marked "hit". A one-time address always gave the live page.
 */
const onceOnly = (url: string): string => {
  const once = new URL(url);
  once.searchParams.set('ducks', Date.now().toString(36));
  return once.href;
};

/** Some sites refuse an address they do not know. Any other trouble is the service's, and asking it again would cost credits. */
const refusedAddress = (error: unknown): undefined => {
  if (error instanceof RouteError && (error.failure === 'missing' || error.failure === 'bad-request')) return undefined;
  throw error;
};

const firecrawl: Reader = {
  route: 'firecrawl:post:/scrape',
  async read(url, router, why, more, fresh, plain) {
    const scrape = async (address: string, reason: string): Promise<Page & { stored: boolean }> => {
      const reply = await router.call({ route_id: this.route, body: { url: address, formats: ['markdown'], onlyMainContent: false, maxAge: 0 } }, reason, more);
      const data = (reply.body as Scraped).data;
      const code = Number(data?.metadata?.['statusCode'] ?? 200);
      if (code >= 400) throw new RouteError('missing', code, `The page answered with ${code}`);
      return { ...page(url, text(data?.metadata?.['title']), markdownToText(data?.markdown ?? ''), this.route), stored: data?.metadata?.['cacheState'] === 'hit' };
    };
    if (fresh) {
      const live = await scrape(onceOnly(url), why).catch(refusedAddress);
      if (live && !live.stored) return live;
    }
    const first = await scrape(url, why);
    if (!first.stored) return first;
    // The page's own HTML says the same: then we have the live words, and need not ask again.
    const same = steadier({ ...first, cached: true }, await plain);
    if (!same.cached) return same;
    const live = fresh ? undefined : await scrape(onceOnly(url), 'Got a stored copy, so ask for the live page').catch(() => undefined);
    // Some sites refuse an address they do not know. Then say that this is a stored copy.
    return live && !live.stored ? live : { ...first, cached: true };
  },
};

const jina: Reader = {
  route: 'jina:get:/{url}',
  async read(url, router, why, more) {
    const reply = await router.call({ route_id: this.route, path_params: { url } }, why, more);
    const body = reply.body as { data?: { title?: string; content?: string } } | string;
    const md = typeof body === 'string' ? body : (body.data?.content ?? '');
    return page(url, typeof body === 'string' ? '' : (body.data?.title ?? ''), markdownToText(md), this.route);
  },
};

export async function fetchPlain(url: string, deadline = Infinity): Promise<Page | undefined> {
  try {
    const res = await fetchPage(url, Math.min(8_000, deadline - Date.now()));
    if (res.status >= 400 || !/html/.test(res.type)) return undefined;
    const parsed = htmlToText(res.text);
    return page(url, parsed.title, parsed, 'direct');
  } catch {
    return undefined;
  }
}

const direct: Reader = {
  route: 'direct',
  async read(url, router, why, more) {
    const started = Date.now();
    try {
      const res = await fetchPage(url, router.remaining(15_000));
      if (res.status >= 400) throw new RouteError('missing', res.status, `The page answered with ${res.status}`);
      if (!/html|text|json|xml/.test(res.type)) throw new RouteError('bad-request', res.status, 'Not a text page');
      const parsed = /html/.test(res.type) ? htmlToText(res.text) : { text: tidyLines(res.text), title: '', links: [] };
      router.note('direct', why, res.status, Date.now() - started, 'ok', 'Read without the router');
      return page(url, parsed.title, parsed, 'direct');
    } catch (error) {
      const status = error instanceof RouteError ? error.status : 0;
      router.note('direct', why, status, Date.now() - started, more ? 'switched' : 'failed', message(error));
      throw error;
    }
  },
};

/** Exa keeps its own copy of the page. Better than nothing, but it may be old. */
const exaCopy: Reader = {
  route: 'exa:post:/search',
  async read(url, router, why, more) {
    const host = new URL(url).hostname;
    const reply = await router.call(
      { route_id: this.route, body: { query: url, includeDomains: [host], numResults: 3, contents: { text: true } } },
      why,
      more,
    );
    const results = (reply.body as { results?: { url: string; title?: string; text?: string; publishedDate?: string }[] }).results ?? [];
    const hit = results.find((r) => sameAddress(r.url, url));
    if (!hit?.text) throw new RouteError('missing', 200, 'No stored copy');
    return page(url, hit.title ?? '', markdownToText(hit.text), this.route, { cached: true, publishedAt: hit.publishedDate });
  },
};

const github: Reader = {
  route: 'github:get:/repos/{owner}/{repo}/readme',
  async read(url, router, why, more) {
    const [, owner, repo] = new URL(url).pathname.split('/');
    const reply = await router.call({ route_id: this.route, path_params: { owner: owner!, repo: repo! } }, why, more);
    const body = reply.body as { content?: string };
    const md = Buffer.from(body.content ?? '', 'base64').toString('utf8');
    return page(url, `${owner}/${repo} README`, markdownToText(md), this.route);
  },
};

const post: Reader = {
  route: 'supadata:get:/metadata',
  async read(url, router, why, more) {
    const reply = await router.call({ route_id: this.route, query: { url } }, why, more);
    const body = reply.body as { title?: string; description?: string; createdAt?: string; author?: { displayName?: string } };
    const words = tidyLines([body.title, body.description].filter(Boolean).join('\n\n'));
    return page(url, body.title || `Post by ${body.author?.displayName ?? 'unknown'}`, { text: words, links: [] }, this.route, {
      publishedAt: body.createdAt,
    });
  },
};

/** Google Docs and Slides have a text version of any file that is shared by link. */
const googleText: Reader = {
  route: 'direct',
  async read(url, router, why, more) {
    const m = /\/(presentation|document)\/d\/([\w-]+)/.exec(url)!;
    const started = Date.now();
    const res = await fetchPage(`https://docs.google.com/${m[1]}/d/${m[2]}/export${m[1] === 'document' ? '?format=txt' : '/txt'}`, router.remaining(15_000)).catch(
      (error: unknown) => {
        router.note('direct', why, 0, Date.now() - started, more ? 'switched' : 'failed', message(error));
        throw error;
      },
    );
    if (res.status >= 400 || /html/.test(res.type)) {
      const note = 'The file is not shared with everyone';
      router.note('direct', why, res.status, Date.now() - started, 'failed', note);
      throw new RouteError('login', res.status, note);
    }
    router.note('direct', why, res.status, Date.now() - started, 'ok', 'Read the shared text version');
    const words = tidyLines(res.text);
    return page(url, words.split('\n').find((l) => l.length > 3)?.slice(0, 80) ?? 'Slides', { text: words, links: [] }, 'direct');
  },
};

export function kindOf(url: string): SourceKind {
  const { hostname: h, pathname: p } = new URL(url);
  if (/docs\.google\.com$/.test(h)) return p.startsWith('/presentation') ? 'slides' : 'docs';
  if (/(^|\.)github\.com$/.test(h)) return 'repo';
  if (/(^|\.)(youtube\.com|youtu\.be|vimeo\.com|loom\.com)$/.test(h)) return 'video';
  if (/(^|\.)(x\.com|twitter\.com|instagram\.com|tiktok\.com|facebook\.com|linkedin\.com|threads\.net|threads\.com|reddit\.com)$/.test(h)) return 'social';
  if (/(^|\.)(unstop\.com|devpost\.com|devfolio\.co|lu\.ma|luma\.com|eventbrite\.\w+|meetup\.com|producthunt\.com|hackerearth\.com|internshala\.com|naukri\.com|g2\.com|capterra\.com)$/.test(h)) return 'listing';
  if (/^docs?\./.test(h) || /^\/docs?(\/|$)/.test(p)) return 'docs';
  if (/\.pdf$/i.test(p)) return 'pdf';
  return 'site';
}

/** Which ways to read this address, best first. */
export function readersFor(url: string): Reader[] {
  const { hostname, pathname } = new URL(url);
  if (isOwnPractice(new URL(url))) return [direct];
  if (/(^|\.)docs\.google\.com$/.test(hostname) && /\/(presentation|document)\/d\/[\w-]+/.test(pathname)) return [googleText, firecrawl];
  if (/(^|\.)github\.com$/.test(hostname) && /^\/[^/]+\/[^/]+\/?$/.test(pathname)) return [github, firecrawl, direct];
  if (/(^|\.)(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|x\.com|twitter\.com|facebook\.com)$/.test(hostname)) return [post, firecrawl];
  return [firecrawl, jina, direct, exaCopy];
}

/**
 * A page read in a browser can be caught halfway through an animation: we have seen a
 * prize of 20,000 read as 0 because the number was still counting up. So the page's own
 * HTML is fetched as a second witness. When it holds nearly all the same lines, its
 * numbers are the ones the author typed, and we use it.
 */
export function steadier(rendered: Page, plain: Page | undefined): Page {
  if (!plain) return rendered;
  const lines = [...new Set(rendered.text.split('\n').filter((l) => l.length > 12 && !/\d/.test(l)))];
  if (lines.length < 5) return rendered;
  const squash = (s: string): string => s.toLowerCase().replace(/[^\p{L}]+/gu, '');
  const hay = squash(plain.text);
  const shared = lines.filter((l) => hay.includes(squash(l))).length / lines.length;
  if (shared < 0.85) return rendered;
  // The plain page was fetched just now, so its text is live even if the other copy was stored.
  return { ...rendered, text: plain.text, hash: plain.hash, cached: false };
}

/** A login page or a robot check that answers "200 OK" in place of the page we asked for. */
export function isDoor({ title, text }: Pick<Page, 'title' | 'text'>): boolean {
  if (text.length > 2_500) return false;
  if (/^\s*(sign ?in|log ?in|login|just a moment|attention required|access denied|verify you are human|are you a robot|please wait)\b/i.test(title)) return true;
  return text.length < 900 && /\bpassword\b/i.test(text) && /\b(sign|log) ?in\b/i.test(text);
}

/** Read one page, moving down the list of readers until one of them works. */
export async function readPage(url: string, router: Router, why: string, fresh = false): Promise<Page> {
  // Skip readers we already know we cannot use, without adding noise to the log.
  const all = readersFor(url);
  const known = all.filter((r) => r.route === 'direct' || router.unusable(r.route) !== 'login');
  let last: unknown;
  let gone: unknown;
  for (const [i, reader] of known.entries()) {
    try {
      const witness = reader === firecrawl && known.includes(direct) ? fetchPlain(url, router.deadline) : undefined;
      const got = steadier(await reader.read(url, router, why, i < known.length - 1, fresh, witness), await witness);
      if (isDoor(got)) throw new RouteError('login', 200, 'The page asks for a login. Paste its text instead');
      if (got.text.length >= 80 || (kindOf(url) === 'social' && got.text.length > 0) || (kindOf(url) === 'video' && got.text.length > 0)) return got;
      last = new Error('The page had no text we could read');
    } catch (error) {
      last = error;
      if (error instanceof RouteError && ((error.failure === 'missing' && error.status >= 400) || (error.failure === 'login' && error.status === 200))) gone ??= error;
    }
  }
  // The page itself saying 404, or asking for a login, tells people more than "no stored copy".
  last = gone ?? last;
  throw last instanceof Error ? last : new Error('Could not be read');
}

export function sameAddress(a: string, b: string): boolean {
  const norm = (u: string): string => {
    try {
      const x = new URL(u);
      const tracking = /^(?:utm_.*|gclid|fbclid|msclkid|dclid|ref|ref_src|igshid|mc_cid|mc_eid)$/i;
      const query = [...x.searchParams].filter(([key]) => !tracking.test(key));
      query.sort(([a, b], [c, d]) => a < c ? -1 : a > c ? 1 : b < d ? -1 : b > d ? 1 : 0);
      return JSON.stringify([x.protocol, x.host.replace(/^www\./, ''), x.pathname.replace(/\/$/, ''), query]);
    } catch {
      return u;
    }
  };
  return norm(a) === norm(b);
}

export function sourceFrom(page: Page, id: string, owner: Source['owner'], kind = kindOf(page.url)): Source {
  return {
    id,
    url: page.url,
    title: page.title.replace(/\s+/g, ' ').slice(0, 120),
    kind,
    owner,
    status: page.cached ? 'cached' : 'read',
    ...(page.cached && { reason: 'Only an older stored copy could be read' }),
    ...(page.publishedAt && { statedAt: page.publishedAt }),
    readAt: page.readAt,
    ...(!page.cached && { liveAt: page.readAt }),
    via: page.via,
    hash: page.hash,
  };
}
