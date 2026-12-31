import type { Card, Room } from '../shared/room.js';
import type { Context } from './context.js';

/** The line under an answer that shows people where to read it themselves. */

export const eventLink = (ctx: Context, room: Room): string | undefined => (ctx.home?.startsWith('https://') ? `${ctx.home}/e/${room.id}` : undefined);

export const lineFor = (urls: string[]): string => `Source: ${urls.join(' and ')}`;

export function sourceLine(ctx: Context, room: Room, basis: Card['basis']): string | undefined {
  if (room.settings.links === false || room.practice || !basis?.length) return undefined;
  const own = eventLink(ctx, room);
  const urls = basis.flatMap((b) => {
    if (b.url) return [b.url];
    const shown = b.factId ? room.facts.find((f) => f.id === b.factId)?.shown : true;
    return own && shown ? [own] : [];
  });
  return urls.length ? lineFor([...new Set(urls)].slice(0, 2)) : undefined;
}

/** After a correction the old page may still say the old thing. Our own page never does. */
export function withNewSource(ctx: Context, room: Room, text: string, old: string | undefined): string {
  if (!old || !text.includes(old)) return text;
  const own = eventLink(ctx, room);
  return own ? text.replace(old, () => lineFor([own])) : text.replace(old, '').trim();
}
