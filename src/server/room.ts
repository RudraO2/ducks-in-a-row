import { createHmac, timingSafeEqual } from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { z } from 'zod';
import type { Action, Card, Room, RoomEvent } from '../shared/room.js';
import { act } from '../room/act.js';
import { ring } from '../room/clock.js';
import { clockKey, fromHelper, switchGroup, fromTelegram, sync } from '../room/connect.js';
import { Context, Refusal } from '../room/context.js';
import { deskOf, openedBy, Poll, Switch } from '../room/helper.js';
import { interact, signed } from '../room/discord.js';
import { readDocs } from '../room/docs.js';
import { patrol } from '../room/follow.js';
import { eventCalendar, eventPage, join } from '../room/event.js';
import { answer, ask } from '../room/inbox.js';
import { resume } from '../room/plan.js';
import { come, forget, look, Press, press, Shown } from '../room/phone.js';
import { notify, permitted, pushKey, subscribe } from '../room/push.js';
import { begin } from '../room/start.js';
import { evening } from '../room/digest.js';
import { castOnPage, countVotes } from '../room/vote.js';
import { greet } from '../room/welcome.js';
import { loadRoom, memberBy, type SavedRoom } from '../room/state.js';
import { eventCard, eventPreview } from './card.js';
import { body, json, Problem, spend, stream } from './http.js';
import { SECRET } from './secret.js';
import { store } from './store.js';

/** The routes of the control room and of the public event page. */

const Id = z.string().regex(/^[\w-]{1,40}$/);
const RoomId = z.string().regex(/^[\w-]{4,24}$/);
const Line = z.string().trim().min(1).max(200);
const Long = z.string().trim().min(1).max(4_000);
const Kinds = z.enum(['discord', 'telegram', 'slack', 'whatsapp', 'email', 'page']);
const When = z.object({ factId: Id.optional(), offset: z.number().int().min(-600_000).max(600_000).optional(), at: z.iso.datetime({ offset: true }).optional() });

const Actions = z.discriminatedUnion('do', [
  z.object({ do: z.literal('set-fact'), factId: Id.optional(), topic: z.string().max(60).optional(), question: z.string().max(200).optional(), value: z.string().max(300), shown: z.boolean().optional() }),
  z.object({ do: z.literal('remove-fact'), factId: Id }),
  z.object({ do: z.literal('announce'), brief: Long, channelIds: z.array(Id).max(30).optional() }),
  z.object({ do: z.literal('edit-plan'), planId: Id, rev: Id.optional(), text: z.string().max(4_000).optional(), skip: z.array(Id).max(400).optional(), pin: z.boolean().optional() }),
  z.object({ do: z.literal('approve-plan'), planId: Id, rev: Id.optional() }),
  z.object({ do: z.literal('retry-plan'), planId: Id }),
  z.object({ do: z.literal('drop-plan'), planId: Id }),
  z.object({ do: z.literal('step-done'), planId: Id, stepId: Id }),
  z.object({ do: z.literal('answer'), cardId: Id, text: Long, keep: z.boolean() }),
  z.object({ do: z.literal('card'), cardId: Id, to: z.enum(['done', 'dismissed', 'open']) }),
  z.object({ do: z.literal('reply'), messageId: z.string().min(1).max(200), text: Long, keep: z.boolean() }),
  z.object({ do: z.literal('accept'), cardId: Id }),
  z.object({ do: z.literal('follow'), followId: Id, to: z.enum(['solved', 'open']) }),
  z.object({ do: z.literal('ours'), from: z.string().min(1).max(200), who: z.string().max(80), yes: z.boolean() }),
  z.object({ do: z.literal('tell'), text: Long }),
  z.object({ do: z.literal('order'), orderId: Id, to: z.enum(['go', 'drop']), skip: z.array(Id).max(40).optional(), rev: Id.optional() }),
  z.object({ do: z.literal('ask-all'), question: Line, options: z.array(z.string().trim().max(120)).min(2).max(12), minutes: z.number().int().min(5).max(43_200).optional(), channelIds: z.array(Id).max(30).optional(), factId: Id.optional() }),
  z.object({ do: z.literal('vote'), voteId: Id, to: z.enum(['close', 'retry', 'settle', 'drop', 'pasted']), option: z.number().int().min(0).max(11).optional(), channelId: Id.optional() }),
  z.object({ do: z.literal('recap'), channelIds: z.array(Id).max(30).optional() }),
  z.object({ do: z.literal('remove-message'), cardId: Id }),
  z.object({ do: z.literal('sync') }),
  z.object({ do: z.literal('say'), channelId: Id, who: z.string().max(40), text: Long }),
  z.object({ do: z.literal('come-in'), channelId: Id, who: z.string().trim().min(1).max(40) }),
  z.object({ do: z.literal('ask-for'), text: Long, channelId: Id.optional() }),
  z.object({ do: z.literal('connect'), kind: Kinds, name: z.string().max(60).optional(), address: z.string().max(500).optional() }),
  z.object({ do: z.literal('channel'), channelId: Id, ask: z.boolean() }),
  z.object({ do: z.literal('check-channel'), channelId: Id }),
  z.object({ do: z.literal('remove-channel'), channelId: Id }),
  z.object({ do: z.literal('check-pages') }),
  z.object({ do: z.literal('add-task'), title: Line, owner: z.string().max(40).optional(), when: When }),
  z.object({ do: z.literal('task'), taskId: Id, done: z.boolean().optional(), owner: z.string().max(40).optional(), remove: z.boolean().optional() }),
  z.object({ do: z.literal('suggest-tasks') }),
  z.object({ do: z.literal('add-reminder'), factId: Id, offset: z.number().int().min(-100_000).max(100_000), channelIds: z.array(Id).min(1).max(30), text: z.string().max(500).optional() }),
  z.object({ do: z.literal('remove-reminder'), reminderId: Id }),
  z.object({ do: z.literal('find-leads'), what: z.enum(['sponsor', 'partner']), brief: z.string().max(500) }),
  z.object({ do: z.literal('draft-mail'), leadId: Id }),
  z.object({ do: z.literal('lead'), leadId: Id, state: z.enum(['new', 'drafted', 'contacted', 'yes', 'no']).optional(), remove: z.boolean().optional() }),
  z.object({ do: z.literal('add-note'), title: Line, text: z.string().trim().min(1).max(12_000) }),
  z.object({ do: z.literal('remove-note'), noteId: Id }),
  z.object({ do: z.literal('add-doc'), url: z.string().trim().min(4).max(2_000) }),
  z.object({ do: z.literal('read-docs') }),
  z.object({ do: z.literal('remove-doc'), docId: Id }),
  z.object({ do: z.literal('guest'), guestId: Id, state: z.enum(['in', 'waiting', 'left']) }),
  z.object({ do: z.literal('settings'), auto: z.boolean().optional(), links: z.boolean().optional(), welcome: z.boolean().optional(), digest: z.number().int().min(0).max(23).nullable().optional(), seats: z.number().int().min(1).max(100_000).nullable().optional(), join: z.boolean().optional(), title: z.string().max(120).optional(), about: z.string().max(500).optional() }),
  z.object({ do: z.literal('add-crew'), name: z.string().trim().min(1).max(40) }),
]);

const New = z.object({
  practice: z.boolean().optional(),
  link: z.string().trim().max(2_000).optional(),
  title: z.string().trim().max(120).optional(),
  pasted: z.array(z.object({ label: z.string().max(200), text: z.string().max(60_000) })).max(6).optional(),
});
const Ask = z.object({ id: RoomId, text: z.string().trim().min(2).max(1_000), who: z.string().trim().max(40).optional() });
const Join = z.object({ id: RoomId, name: z.string().trim().min(1).max(80), email: z.email().max(200), team: z.string().trim().max(80).optional() });
const Ballot = z.object({ id: RoomId, voteId: Id, option: z.number().int().min(0).max(11), voter: z.string().min(12).max(60) });
const Subscribe = z.object({ id: RoomId, subscription: z.object({ endpoint: z.url().max(1_000).refine((u) => u.startsWith('https://')), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }) });

/** The WhatsApp program shows what it sees, or says that a group was switched. */
const Visit = z.union([z.strictObject({ phone: Shown }), Switch.strict()]);

/** Actions that ask the model or a paid service. The rest is only saved. */
const THINKS = new Set<Action['do']>(['set-fact', 'announce', 'edit-plan', 'say', 'ask-for', 'suggest-tasks', 'draft-mail', 'answer', 'reply', 'accept', 'tell', 'order', 'vote', 'recap', 'sync']);
const PAID = new Set<Action['do']>(['check-pages', 'find-leads', 'add-doc', 'read-docs']);

const WORK_MS = 270_000;

export async function roomOf(id: string | null | undefined): Promise<SavedRoom> {
  const saved = RoomId.safeParse(id).success ? await loadRoom(id!) : undefined;
  if (!saved) throw new Problem(404, 'There is no room with that address');
  return saved;
}

function crewOf(req: Request, room: Room): Room['crew'][number] {
  const me = memberBy(room, req.headers.get('x-room-key') ?? '');
  if (!me) throw new Problem(403, 'This desk belongs to a crew. Open it with the invite link you were given');
  return me;
}

const plain = (error: unknown): string => {
  if (error instanceof Refusal) return error.message;
  console.error(error);
  return 'Something broke on our side. Nothing was lost. Try again in a moment';
};

/** A no with a reason is for the person at the desk to read. */
const said = (error: unknown): never => {
  throw error instanceof Refusal ? new Problem(409, error.message) : error;
};

/** Tell the phones of the crew after the cards are saved, never before. */
async function tell(ctx: Context, cards: Card[], home: string): Promise<void> {
  if (!cards.length) return;
  const { room } = await ctx.read();
  await notify(room, cards.flatMap((c) => room.cards.find((x) => x.id === c.id) ?? []), home).catch((error: unknown) => console.error(error));
}

/** A context for work nobody is watching: a webhook, the clock, a slash command. */
export function quietly(id: string, home: string, deadline: number): Context {
  const cards: Card[] = [];
  const ctx: Context = new Context(id, 'Ducks', (e) => e.type === 'card' && cards.push(e.card), { deadline, home });
  const finish = ctx.finish.bind(ctx);
  ctx.finish = async () => {
    const room = await finish();
    await tell(ctx, cards.splice(0), home);
    return room;
  };
  return ctx;
}

/** For a crew member who works through an agent. */
export const crewContext = (id: string, who: string): Context => new Context(id, who, undefined, { deadline: Date.now() + WORK_MS });

/** Telegram repeats this word with every message, so nobody else can speak in its name. */
export const telegramSecret = (): string => createHmac('sha256', SECRET).update('telegram').digest('base64url');
const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const isRoomPath = (path: string): boolean => /^\/(api\/(room|event|push|telegram|discord|helper)(\/|$)|e\/)/.test(path);

export async function roomRoutes(req: Request, url: URL, path: string, home: string): Promise<Response> {
  const deadline = Date.now() + WORK_MS;
  const query = url.searchParams.get('id');

  const shared = /^\/e\/([^/]+)$/.exec(path);
  if (shared && req.method === 'GET') {
    const saved = RoomId.safeParse(shared[1]).success ? await loadRoom(shared[1]!) : undefined;
    return new Response(eventPreview(saved && eventPage(saved.room), home), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' } });
  }

  switch (`${req.method} ${path}`) {
    case 'POST /api/room/new': {
      const input = await body(req, New);
      if (input.link) {
        if (!/^https?:\/\//i.test(input.link)) input.link = `https://${input.link}`;
        if (!URL.canParse(input.link)) throw new Problem(400, 'That does not look like a web address');
      }
      await spend(req, input.link || input.pasted?.length ? 'check' : 'open');
      return stream<RoomEvent>(async (emit) => {
        try {
          const { ctx, key } = await begin(input, (id) => new Context(id, 'Organiser', emit, { deadline, home }), home, deadline - 15_000);
          emit({ type: 'done', room: await ctx.finish(), key });
        } catch (error) {
          emit({ type: 'error', message: plain(error) });
        }
      });
    }
    case 'GET /api/room': {
      const { room } = await roomOf(query);
      return json({ room, me: crewOf(req, room).id });
    }
    case 'GET /api/room/phone': {
      const { room } = await roomOf(query);
      return json(await look(room, crewOf(req, room).id, home).catch(said));
    }
    case 'POST /api/room/phone': {
      const input = await body(req, z.object({ id: RoomId, press: Press }));
      const { room } = await roomOf(input.id);
      return json(await press(room, crewOf(req, room).id, input.press, home).catch(said));
    }
    case 'POST /api/room/do': {
      const raw = await body(req, z.looseObject({ id: RoomId, do: z.string() }));
      const { room } = await roomOf(raw.id);
      const me = crewOf(req, room);
      const parsed = Actions.safeParse(raw);
      if (!parsed.success) throw new Problem(400, 'Something in the request is missing or has the wrong form');
      const action = parsed.data as Action;
      if (PAID.has(action.do)) await spend(req, room.practice && action.do === 'check-pages' ? 'practice' : 'check');
      else if (THINKS.has(action.do) && action.do !== 'sync') await spend(req, 'room');
      return stream<RoomEvent>(async (emit) => {
        const cards: Card[] = [];
        const ctx = new Context(raw.id, me.name, (e) => {
          if (e.type === 'card') cards.push(e.card);
          emit(e);
        }, { deadline, home });
        try {
          const extra = await act(ctx, action, me, home, deadline - 15_000);
          const after = await ctx.finish();
          emit({ type: 'done', room: after, ...extra });
          if (action.do === 'sync') waitUntil(tell(ctx, cards, home));
        } catch (error) {
          const message = plain(error);
          const after = await ctx.finish().catch(() => undefined);
          emit({ type: 'error', message, ...(after && { room: after }) });
        }
      });
    }
    case 'GET /api/event':
      return json(eventPage((await roomOf(query)).room));
    case 'POST /api/event/ask': {
      const input = await body(req, Ask);
      await roomOf(input.id);
      await spend(req, 'ask');
      const ctx = quietly(input.id, home, Date.now() + 60_000);
      try {
        return json(await ask(ctx, input.text, input.who || 'A visitor'));
      } finally {
        waitUntil(ctx.finish().catch((error: unknown) => console.error(error)));
      }
    }
    case 'POST /api/event/join': {
      const input = await body(req, Join);
      await roomOf(input.id);
      await spend(req, 'ask');
      const ctx = new Context(input.id, 'Event page');
      try {
        return json(await join(ctx, input));
      } catch (error) {
        if (error instanceof Refusal) throw new Problem(409, error.message);
        throw error;
      }
    }
    case 'POST /api/event/vote': {
      const input = await body(req, Ballot);
      await roomOf(input.id);
      // A whole campus can sit behind one address.
      await spend(req, 'vote');
      const ctx = new Context(input.id, 'Event page');
      try {
        await castOnPage(ctx, input);
        return json(eventPage(await ctx.finish()));
      } catch (error) {
        if (error instanceof Refusal) throw new Problem(409, error.message);
        throw error;
      }
    }
    case 'GET /api/event/calendar':
      return new Response(eventCalendar(eventPage((await roomOf(query)).room), home), { headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'inline; filename="event.ics"', 'cache-control': 'max-age=300' } });
    case 'GET /api/event/card':
      return eventCard(eventPage((await roomOf(query)).room));
    case 'GET /api/push/key': {
      const key = pushKey();
      if (!key) throw new Problem(503, 'Notifications are not set up on this server');
      return json({ key });
    }
    case 'POST /api/push/subscribe': {
      const input = await body(req, Subscribe);
      const { room } = await roomOf(input.id);
      await subscribe(room.id, crewOf(req, room).id, input.subscription);
      return json({ ok: true });
    }
    case 'POST /api/push/send': {
      // The "Send it" button in a notification. The page may be closed, so the permit is the key.
      const input = await body(req, z.object({ id: RoomId, cardId: Id, permit: z.string().max(60) }));
      const { room } = await roomOf(input.id);
      const card = room.cards.find((c) => c.id === input.cardId);
      const who = card?.answer && permitted(room, card, input.permit);
      if (!card?.answer || !who) throw new Problem(409, 'This changed since the notification. Open the desk');
      const ctx = new Context(room.id, who.name, undefined, { deadline, home });
      try {
        await answer(ctx, { cardId: card.id, text: card.answer, keep: card.kind === 'question' && !card.basis?.length });
        await ctx.finish();
        return json({ ok: true });
      } catch (error) {
        if (error instanceof Refusal) throw new Problem(409, error.message);
        throw error;
      }
    }
    case 'POST /api/telegram': {
      if (!same(req.headers.get('x-telegram-bot-api-secret-token') ?? '', telegramSecret())) throw new Problem(401, 'Not allowed');
      const update = (await req.json()) as Parameters<typeof fromTelegram>[0];
      waitUntil(fromTelegram(update, (id) => quietly(id, home, deadline)).catch((error: unknown) => console.error(error)));
      return json({ ok: true });
    }
    case 'POST /api/helper': {
      const place = openedBy(req.headers.get('x-helper-key') ?? '');
      if (!place) throw new Problem(403, 'This address does not open a desk. Copy the line from your desk again, under Channels, WhatsApp');
      const refused = (error: unknown): never => {
        throw error instanceof Refusal ? new Problem(410, error.message) : error;
      };
      const owner = deskOf(place);
      if (owner) {
        const input = await body(req, Visit);
        return json(await ('phone' in input ? come(place, owner, input.phone) : switchGroup(place.roomId, input, (id) => new Context(id, 'WhatsApp'))).catch(refused));
      }
      const poll = await body(req, Poll);
      return json(
        await fromHelper(place, poll, (id) => quietly(id, home, deadline), waitUntil).catch(refused),
      );
    }
    case 'POST /api/discord': {
      const raw = await req.text();
      if (!signed(raw, req.headers.get('x-signature-ed25519'), req.headers.get('x-signature-timestamp'))) throw new Problem(401, 'Not allowed');
      return json(interact(raw, (id) => quietly(id, home, Date.now() + 120_000), home, waitUntil));
    }
    default:
      throw new Problem(404, 'Nothing here');
  }
}

/** The clock: reminders, new messages and plans that were cut off, in every room that has something to do. */
export async function tickRooms(home: string, deadline: number): Promise<{ rooms: number; reminders: number }> {
  const totals = { rooms: 0, reminders: 0 };
  await forget().catch((error: unknown) => console.error(error));
  const keys = await store.keys(clockKey('').replace('.json', ''));
  for (let i = 0; i < keys.length && Date.now() < deadline - 30_000; i += 4) {
    await Promise.all(
      keys.slice(i, i + 4).map(async (key) => {
        const id = key.slice(key.lastIndexOf('/') + 1, -5);
        const saved = await loadRoom(id);
        const alive = saved && (saved.room.channels.some((c) => c.mode === 'live') || saved.room.reminders.some((r) => r.state === 'waiting') || saved.room.plans.some((p) => p.state === 'running') || !!saved.room.docs?.length || saved.room.settings.digest !== undefined || !!saved.room.votes?.some((v) => v.state === 'open'));
        if (!alive) return void (await store.remove(key));
        const ctx = quietly(id, home, deadline);
        try {
          totals.reminders += await ring(ctx);
          await sync(ctx);
          await patrol(ctx);
          await countVotes(ctx);
          await greet(ctx);
          await evening(ctx);
          await resume(ctx);
          await readDocs(ctx, deadline);
          totals.rooms++;
        } catch (error) {
          console.error(id, error);
        } finally {
          await ctx.finish().catch((error: unknown) => console.error(error));
        }
      }),
    );
  }
  return totals;
}
