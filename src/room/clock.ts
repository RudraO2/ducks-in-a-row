import { z } from 'zod';
import type { Post, Reminder, Room, Task, When } from '../shared/room.js';
import { Context, Refusal } from './context.js';
import { broken, clockKey } from './connect.js';
import { dueOf, left, momentOf, named } from './facts.js';
import { factOf, newKey, now } from './state.js';
import { store } from '../server/store.js';
import { WireError } from './wire.js';

/** Reminders and tasks. Both hang on a fact, so nobody has to move them when the date moves. */

/** Later than this, a reminder would only confuse people. */
const LATE_MS = 45 * 60_000;
const SAYS = '{left} left. {topic}: {value}';

export const fill = (room: Room, r: Pick<Reminder, 'factId' | 'text'>, at = Date.now()): string => {
  const f = factOf(room, r.factId);
  const moment = momentOf(f, room.zone) ?? at;
  // At the moment itself there is nothing left to count.
  const text = moment - at < 60_000 ? r.text.replace(/^\s*\{left\} left[.:,!]?\s*/i, '').replace(/\{left\}/g, 'no time') : r.text.replaceAll('{left}', left(moment - at));
  const words = text.replaceAll('{topic}', f?.topic ?? '').replaceAll('{value}', f?.value ?? '').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export async function addReminder(ctx: Context, a: { factId: string; offset: number; channelIds: string[]; text?: string | undefined }): Promise<void> {
  await ctx.save(({ room }) => {
    const fact = factOf(room, a.factId);
    if (momentOf(fact, room.zone) === undefined) throw new Refusal('Choose a fact that has a date');
    const ids = a.channelIds.filter((id) => room.channels.some((c) => c.id === id && c.mode !== 'hand'));
    if (!ids.length) throw new Refusal('Choose a channel that we can post in');
    const due = dueOf(room, a)!;
    if (Date.parse(due) < Date.now()) throw new Refusal('That moment has already passed');
    if (room.reminders.filter((r) => r.state === 'waiting').length >= 40) throw new Refusal('That is a lot of reminders. Remove one first');
    room.reminders.push({ id: newKey(), factId: a.factId, offset: a.offset, due, channelIds: ids, text: a.text?.trim() || SAYS, state: 'waiting' });
  });
  await store.write(clockKey(ctx.id), 1);
}

/** Send every reminder whose time has come. The claim is saved before the first message goes out. */
export async function ring(ctx: Context): Promise<number> {
  const { room } = await ctx.read();
  const due = (r: Reminder): boolean => r.state === 'waiting' && !!r.due && Date.parse(r.due) <= Date.now();
  if (!room.reminders.some(due)) return 0;
  const mine = await ctx.save(({ room }) =>
    room.reminders.filter(due).flatMap((r) => {
      const late = Date.now() - Date.parse(r.due!) > LATE_MS;
      Object.assign(r, { state: late ? 'missed' : 'sent', sentAt: now() });
      return late ? [] : [{ ...r }];
    }),
  );
  for (const r of mine) {
    const text = fill(room, r);
    const value = factOf(room, r.factId)?.value ?? '';
    const results = await Promise.all(
      r.channelIds.map(async (id) => {
        const channel = room.channels.find((c) => c.id === id);
        if (!channel) return false;
        const post: Post = { id: `${r.id}-${id}-${Date.parse(r.due!) / 60_000}`, channelId: id, at: now(), text, kind: 'reminder', state: 'sent', mentions: text.includes(value) && value ? [{ factId: r.factId, quote: value }] : [] };
        try {
          Object.assign(post, await ctx.send(room, channel, text, { once: `${r.id}${id}`.slice(0, 25) }), { text });
          await ctx.save(({ room }) => void room.posts.push(post));
          return true;
        } catch (error) {
          if (!(error instanceof WireError)) throw error;
          await broken(ctx, channel, error.message);
          return false;
        }
      }),
    );
    if (!results.some(Boolean)) await ctx.save(({ room }) => {
      const x = room.reminders.find((x) => x.id === r.id);
      if (x) x.state = 'failed';
    });
  }
  return mine.length;
}

export async function addTask(ctx: Context, a: { title: string; owner?: string | undefined; when: When }): Promise<void> {
  await ctx.save(({ room }) => {
    if (a.when.factId && !factOf(room, a.when.factId)) throw new Refusal('That fact is not here any more');
    const due = dueOf(room, a.when);
    room.tasks.push({ id: newKey(), title: a.title.trim(), ...(a.owner?.trim() && { owner: a.owner.trim() }), when: a.when, ...(due && { due }), done: false });
  });
}

const Tasks = z.object({
  tasks: z.array(z.object({ title: z.string().describe('What to do, at most nine words, starting with a verb'), fact: z.string().describe('Id of the date it hangs on'), hours: z.number().describe('Hours from that date. Negative is before') })),
});

export async function suggestTasks(ctx: Context): Promise<number> {
  const { room } = await ctx.read();
  const dates = room.facts.filter((f) => momentOf(f, room.zone) !== undefined);
  if (!dates.length) throw new Refusal('Add at least one date first, such as the start or the deadline');
  ctx.emit({ type: 'say', text: 'Thinking about what is easy to forget' });
  const reply = await ctx.model.ask(
    Tasks,
    'You have run many small community events. Suggest six to nine tasks that organisers forget, each tied to one of the given dates. Practical ones: test the form, brief the judges, check the stream, tell people what to bring, thank the sponsors. Do not repeat a task that exists. Do not suggest announcing a date, because that is automatic. Fit the kind of event.',
    `Event: ${room.title}. ${room.about}\n<dates>\n${dates.map((f) => JSON.stringify({ id: f.id, topic: f.topic, value: f.value })).join('\n')}\n</dates>\n<other_facts>\n${room.facts.filter((f) => f.value && !dates.includes(f)).map((f) => `${f.topic}: ${f.value}`).join('\n')}\n</other_facts>\n<tasks_now>\n${room.tasks.map((t) => t.title).join('\n')}\n</tasks_now>`,
    { effort: 'low', maxTokens: 3_000, slow: 10_000 },
  );
  return ctx.save(({ room }) => {
    const fresh = reply.tasks.flatMap((t): Task[] => {
      const fact = named(dates, t.fact, (f) => f.topic, (f) => f.question);
      if (!fact) return [];
      const when = { factId: fact.id, offset: Math.round(t.hours * 60) };
      const due = dueOf(room, when);
      return due && Date.parse(due) > Date.now() && !room.tasks.some((x) => x.title.toLowerCase() === t.title.toLowerCase()) ? [{ id: newKey(), title: t.title, when, due, done: false }] : [];
    });
    room.tasks.push(...fresh.slice(0, 9));
    return fresh.length;
  });
}
