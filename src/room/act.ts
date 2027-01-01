import type { Action, Room } from '../shared/room.js';
import { addReminder, addTask, ring, suggestTasks } from './clock.js';
import { checkChannel, connect, removeChannel, sync } from './connect.js';
import { Context, Refusal } from './context.js';
import { addDoc, readDocs, removeDoc } from './docs.js';
import { fillSeats } from './event.js';
import { patrol } from './follow.js';
import { accept, answer, askFor, removeMessage, replyTo, take } from './inbox.js';
import { draftMail, findLeads } from './leads.js';
import { checkPages } from './pages.js';
import { announce, approvePlan, dropPlan, editPlan, resume, runPlan, setFact, stepDone } from './plan.js';
import { shield } from './shield.js';
import { chooseHour, recap } from './digest.js';
import { teachPractice } from './start.js';
import { runOrder, tell } from './tell.js';
import { keyFor, newKey, now } from './state.js';
import { countVotes, onVote, startVote } from './vote.js';
import { greet, joined } from './welcome.js';

export interface Extra {
  key?: string;
  link?: string;
  planId?: string;
  cardId?: string;
  orderId?: string;
  voteId?: string;
}

/** What only the person who made the room may do. */
const OWNER = new Set<Action['do']>(['add-crew', 'remove-channel']);

/** One action of one crew member. Everything the desk can do passes through here. */
export async function act(ctx: Context, a: Action, me: Room['crew'][number], home: string, deadline: number): Promise<Extra> {
  if (OWNER.has(a.do) && me.role !== 'owner') throw new Refusal('Only the person who made this room can do that');
  switch (a.do) {
    case 'set-fact': {
      const out = await setFact(ctx, a);
      await teachPractice((await ctx.read()).room);
      return out;
    }
    case 'remove-fact':
      await ctx.save(({ room, own }) => {
        room.facts = room.facts.filter((f) => f.id !== a.factId);
        room.reminders = room.reminders.filter((r) => r.factId !== a.factId || r.state !== 'waiting');
        for (const t of room.tasks) if (t.when.factId === a.factId) t.when = t.due ? { at: t.due } : {};
        for (const p of room.posts) p.mentions = p.mentions.filter((m) => m.factId !== a.factId);
        delete own.questions[a.factId];
      });
      return {};
    case 'announce':
      return { planId: await announce(ctx, a.brief.trim(), a.channelIds) };
    case 'edit-plan':
      await editPlan(ctx, a);
      return { planId: a.planId };
    case 'approve-plan':
      await approvePlan(ctx, a.planId, a.rev);
      await teachPractice((await ctx.read()).room);
      return { planId: a.planId };
    case 'retry-plan':
      await runPlan(ctx, a.planId, true);
      return { planId: a.planId };
    case 'drop-plan':
      await dropPlan(ctx, a.planId);
      return {};
    case 'step-done':
      await stepDone(ctx, a.planId, a.stepId);
      return { planId: a.planId };
    case 'answer':
      await answer(ctx, a);
      return { cardId: a.cardId };
    case 'card':
      await ctx.save(({ room }) => {
        const c = room.cards.find((c) => c.id === a.cardId);
        if (!c) throw new Refusal('That card is not here any more');
        c.state = a.to;
        if (a.to === 'open') {
          delete c.doneAt;
          delete c.by;
        } else Object.assign(c, { doneAt: now(), by: me.name });
        for (const f of room.follows ?? [])
          if (a.to !== 'open' && f.state === 'open' && f.cardIds.includes(c.id) && !room.cards.some((x) => x.state === 'open' && f.cardIds.includes(x.id))) {
            f.path.push({ at: now(), kind: 'noticed', text: a.to === 'done' ? 'Handled outside the chat' : 'Put aside', by: me.name });
            Object.assign(f, a.to === 'done' ? { state: 'watching', why: 'Handled outside the chat. Waiting to see if it helped' } : { state: 'closed', doneAt: now(), by: me.name, why: 'Put aside' });
          }
      });
      return { cardId: a.cardId };
    case 'reply':
      return { cardId: await replyTo(ctx, a) };
    case 'accept':
      await accept(ctx, a.cardId);
      return { cardId: a.cardId };
    case 'follow':
      await ctx.save(({ room }) => {
        const f = room.follows?.find((f) => f.id === a.followId);
        if (!f) throw new Refusal('That person is not on the list any more');
        f.path.push({ at: now(), kind: 'noticed', text: a.to === 'solved' ? 'Marked as solved' : 'Opened again', by: me.name });
        if (a.to === 'open') {
          Object.assign(f, { state: 'open', why: 'Opened again by hand' });
          delete f.doneAt;
          delete f.by;
          return;
        }
        Object.assign(f, { state: 'solved', doneAt: now(), by: me.name, why: `${me.name} marked it as solved` });
        for (const c of room.cards) if (c.state === 'open' && c.kind === 'care' && f.cardIds.includes(c.id)) Object.assign(c, { state: 'done', doneAt: now(), by: me.name });
      });
      return {};
    case 'ours':
      await ctx.save(({ room }) => {
        room.ours = (room.ours ?? []).filter((p) => p.from !== a.from);
        if (a.yes) room.ours.push({ from: a.from, who: a.who.trim() || 'Somebody' });
      });
      return {};
    case 'tell':
      return { orderId: await tell(ctx, a.text.trim()) };
    case 'order':
      await runOrder(ctx, a, (x) => act(ctx, x, me, home, deadline));
      return { orderId: a.orderId };
    case 'ask-all':
      return { voteId: await startVote(ctx, a) };
    case 'vote':
      return onVote(ctx, a);
    case 'recap':
      return { planId: await recap(ctx, a.channelIds) };
    case 'remove-message':
      await removeMessage(ctx, a.cardId);
      return { cardId: a.cardId };
    case 'sync':
      await ring(ctx);
      await sync(ctx);
      await patrol(ctx);
      await countVotes(ctx);
      await greet(ctx);
      await resume(ctx);
      return {};
    case 'say': {
      const message = { id: newKey(), channelId: a.channelId, who: a.who.trim() || 'Somebody', text: a.text.trim(), at: now() };
      const { room } = await ctx.read();
      if (!room.practice) throw new Refusal('That works in the practice event only');
      if (!room.channels.some((c) => c.id === a.channelId && c.mode === 'practice')) throw new Refusal('Choose a practice channel');
      const { cards } = await take(ctx, [{ ...message, remoteId: message.id, bot: false }]);
      return cards[0] ? { cardId: cards[0].id } : {};
    }
    case 'come-in': {
      const { room } = await ctx.read();
      if (!room.channels.some((c) => c.id === a.channelId && c.mode === 'practice')) throw new Refusal('That works in the practice event only');
      if (!room.settings.welcome) throw new Refusal('Turn on the welcome first, under More');
      // Nobody wants to wait twenty minutes to see it.
      await ctx.save(({ own }) => void delete own.arrived?.[a.channelId]);
      await joined(ctx, a.channelId, [a.who]);
      return {};
    }
    case 'ask-for':
      return { cardId: await askFor(ctx, a.text, a.channelId) };
    case 'connect':
      return connect(ctx, a);
    case 'channel':
      await ctx.save(({ room }) => {
        const c = room.channels.find((c) => c.id === a.channelId);
        if (!c || c.mode === 'hand') throw new Refusal('That channel is not here any more');
        if (a.ask) c.ask = true;
        else delete c.ask;
      });
      return {};
    case 'check-channel':
      await checkChannel(ctx, a.channelId);
      return {};
    case 'remove-channel':
      await removeChannel(ctx, a.channelId);
      return {};
    case 'check-pages':
      await checkPages(ctx, deadline);
      return {};
    case 'add-task':
      await addTask(ctx, a);
      return {};
    case 'task':
      await ctx.save(({ room }) => {
        const t = room.tasks.find((t) => t.id === a.taskId);
        if (!t) throw new Refusal('That task is not here any more');
        if (a.remove) room.tasks = room.tasks.filter((x) => x !== t);
        if (a.done !== undefined) t.done = a.done;
        if (a.owner !== undefined) {
          if (a.owner.trim()) t.owner = a.owner.trim();
          else delete t.owner;
        }
      });
      return {};
    case 'suggest-tasks':
      if (!(await suggestTasks(ctx))) throw new Refusal('Nothing to add. Your list has it all');
      return {};
    case 'add-reminder':
      await addReminder(ctx, a);
      return {};
    case 'remove-reminder':
      await ctx.save(({ room }) => void (room.reminders = room.reminders.filter((r) => r.id !== a.reminderId)));
      return {};
    case 'find-leads':
      await findLeads(ctx, a.what, a.brief, deadline);
      return {};
    case 'draft-mail':
      await draftMail(ctx, a.leadId, deadline);
      return {};
    case 'lead':
      await ctx.save(({ room }) => {
        const l = room.leads.find((l) => l.id === a.leadId);
        if (l && a.state) l.state = a.state;
        if (a.remove) room.leads = room.leads.filter((l) => l.id !== a.leadId);
      });
      return {};
    case 'add-note':
      await ctx.save(({ room }) => {
        if (room.notes.filter((n) => !n.docId).length >= 100) throw new Refusal('That is a lot of answers. Remove one first');
        room.notes.push({ id: newKey(), title: a.title.trim(), text: a.text.trim(), at: now() });
      });
      return {};
    case 'remove-note':
      await ctx.save(({ room }) => void (room.notes = room.notes.filter((n) => n.id !== a.noteId)));
      return {};
    case 'add-doc':
      await addDoc(ctx, a.url, deadline);
      return {};
    case 'read-docs':
      return readDocs(ctx, deadline, true);
    case 'remove-doc':
      await removeDoc(ctx, a.docId);
      return {};
    case 'guest':
      await ctx.save(({ room }) => {
        const g = room.guests.find((g) => g.id === a.guestId);
        if (g) g.state = a.state;
        // A seat that became free goes to the next in line. Somebody moved by hand stays where they are.
        if (g && a.state === 'left') fillSeats(room);
      });
      return {};
    case 'settings':
      if (a.digest !== undefined) await chooseHour(ctx, a.digest);
      await ctx.save(({ room }) => {
        if (a.auto !== undefined) room.settings.auto = a.auto;
        if (a.links !== undefined) room.settings.links = a.links;
        if (a.welcome !== undefined) room.settings.welcome = a.welcome;
        if (a.join !== undefined) room.settings.join = a.join;
        if (a.seats === null) delete room.settings.seats;
        else if (a.seats !== undefined) room.settings.seats = a.seats;
        if (a.seats !== undefined) fillSeats(room);
        if (a.title?.trim()) room.title = a.title.trim();
        if (a.about !== undefined) room.about = a.about.trim();
      });
      return {};
    case 'add-crew': {
      const id = newKey();
      await ctx.save(({ room }) => {
        if (room.crew.length >= 30) throw new Refusal('That is a lot of people. Remove one first');
        room.crew.push({ id, name: a.name.trim(), role: 'crew' });
      });
      const key = keyFor(ctx.id, id);
      return { key, link: `${home}/desk/${ctx.id}#key=${key}` };
    }
  }
}
