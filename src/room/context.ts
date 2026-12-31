import type { Channel, Line, Room, RoomEvent, Vote } from '../shared/room.js';
import { Model } from '../engine/model.js';
import * as channels from './channels.js';
import { change, loadRoom, newKey, now, type SavedRoom } from './state.js';
import { Wire, type WireOptions } from './wire.js';

/** A request that cannot be done. The words are for the person. */
export class Refusal extends Error {}

/** One action on one room: who does it, how it talks to the world, and how it saves as it goes. */
export class Context {
  readonly model: Model;
  readonly wire: Wire;
  private lines: Line[] = [];
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    readonly id: string,
    readonly by: string,
    readonly emit: (e: RoomEvent) => void = () => undefined,
    readonly options: { model?: Model; wire?: Omit<WireOptions, 'onLine'>; deadline?: number; home?: string; pause?: (ms: number) => Promise<void> } = {},
  ) {
    this.model = options.model ?? new Model();
    if (options.deadline) this.model.deadline = Math.min(this.model.deadline, options.deadline);
    this.wire = new Wire({ ...options.wire, ...(options.deadline && { deadline: options.deadline }), onLine: (l) => this.line(l) });
  }

  /** The address of this app, for links in messages. */
  get home(): string | undefined {
    return this.options.home ?? process.env.PUBLIC_URL;
  }

  line(line: Omit<Line, 'id' | 'at'>): void {
    const full: Line = { id: newKey(), at: now(), ...line };
    this.lines.push(full);
    this.emit({ type: 'line', line: full });
  }

  async read(): Promise<SavedRoom> {
    const saved = await loadRoom(this.id);
    if (!saved) throw new Refusal('There is no room with that address');
    return saved;
  }

  /** Save one small change, after the ones before it. The log of outside calls goes with it. */
  save<T>(edit: (saved: SavedRoom) => T): Promise<T> {
    const run = async (): Promise<T> => {
      const lines = this.lines;
      this.lines = [];
      try {
        return (
          await change(this.id, (saved) => {
            saved.room.log.push(...lines);
            return edit(saved);
          })
        ).out;
      } catch (error) {
        this.lines = [...lines, ...this.lines];
        throw error;
      }
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** The room as it is after everything was saved. */
  async finish(): Promise<Room> {
    if (this.lines.length) await this.save(() => undefined);
    await this.queue;
    await this.wire.close();
    return (await this.read()).room;
  }

  // Talking to a channel. A practice channel behaves like a real one, but nothing leaves the app.

  async send(room: Room, channel: Channel, text: string, how: channels.Once): Promise<channels.Sent> {
    if (channel.mode !== 'practice') return channels.send(this.wire, channel, text, how);
    // Once per room the practice channel is "down" for a moment, so that people can see what happens then.
    const stumble = channel.kind === 'telegram' && !room.log.some((l) => l.via === 'practice' && l.outcome === 'retried') && !this.lines.some((l) => l.outcome === 'retried');
    if (stumble) {
      await this.pretend(channel, `Post in ${channel.name}`, 503, 'retried', 'Down on purpose, once, so that you can see a retry');
      await this.pause(700);
    }
    await this.pretend(channel, `Post in ${channel.name}`, 200, 'ok');
    return { remoteId: `p-${how.once}`, text };
  }

  async edit(channel: Channel, remoteId: string, text: string): Promise<channels.Sent> {
    if (channel.mode !== 'practice') return channels.edit(this.wire, channel, remoteId, text);
    await this.pretend(channel, `Correct a post in ${channel.name}`, 200, 'ok');
    return { remoteId, text };
  }

  async remove(channel: Channel, remoteId: string): Promise<void> {
    if (channel.mode !== 'practice') return channels.remove(this.wire, channel, remoteId);
    await this.pretend(channel, `Remove a message from ${channel.name}`, 200, 'ok');
  }

  async pin(channel: Channel, remoteId: string, on = true): Promise<void> {
    if (channel.mode !== 'practice') return channels.pin(this.wire, channel, remoteId, on);
    await this.pretend(channel, on ? `Pin a post in ${channel.name}` : `Take down an old pin in ${channel.name}`, 200, 'ok');
  }

  async poll(channel: Channel, vote: Pick<Vote, 'question' | 'options' | 'closes'>, once: string): Promise<channels.Sent & { pollId?: string }> {
    if (channel.mode !== 'practice') return channels.poll(this.wire, channel, vote, once);
    await this.pretend(channel, `Ask for a vote in ${channel.name}`, 200, 'ok');
    return { remoteId: `p-${once}` };
  }

  async count(channel: Channel, remoteId: string, options: number): Promise<channels.Count | undefined> {
    return channel.mode === 'practice' ? undefined : channels.count(this.wire, channel, remoteId, options);
  }

  async endPoll(channel: Channel, remoteId: string, options: number): Promise<channels.Count | undefined> {
    if (channel.mode !== 'practice') return channels.endPoll(this.wire, channel, remoteId, options);
    await this.pretend(channel, `Close the vote in ${channel.name}`, 200, 'ok');
    return undefined;
  }

  private pause(ms: number): Promise<void> {
    return this.options.pause ? this.options.pause(ms) : new Promise((r) => setTimeout(r, ms));
  }

  private async pretend(channel: Channel, what: string, status: number, outcome: Line['outcome'], note?: string): Promise<void> {
    const ms = 180 + Math.round(Math.random() * 380);
    await this.pause(ms);
    this.line({ via: 'practice', service: `Practice ${channel.kind}`, what, status, ms, outcome, ...(note && { note }) });
  }
}
