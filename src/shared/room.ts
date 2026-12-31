import type { Value } from './types.js';

/**
 * A control room for one event. There is one list of facts. Everything that was ever said in a
 * channel is tied to the facts it mentions, so when a fact changes we know every place to correct.
 */

export type ChannelKind = 'discord' | 'telegram' | 'slack' | 'whatsapp' | 'email' | 'page';

export interface Channel {
  id: string;
  kind: ChannelKind;
  /** "#announcements", "Hackers' group", "Unstop listing". */
  name: string;
  /**
   * live: we post and edit ourselves. practice: a made-up channel inside the app.
   * hand: a person has to paste, such as a page somebody else runs.
   */
  mode: 'live' | 'practice' | 'hand';
  /** on: works. pairing: waiting for the code to be posted there. broken: the last call failed. */
  state: 'on' | 'pairing' | 'broken';
  /** Plain words about the state: "Bot was removed from the server". */
  note?: string;
  /** The code that proves the organiser can write in this channel. */
  code?: string;
  /** Where people can open it. */
  url?: string;
  /** Channel id at the provider. Never a secret. */
  address?: string;
  /** The last message we have read. */
  cursor?: string;
  /** Read here, but wait for a yes before each answer. */
  ask?: true;
  readAt?: string;
}

export interface Fact {
  id: string;
  /** Two or three words: "Submit by". */
  topic: string;
  /** What people ask: "When do submissions close?" */
  question: string;
  /** Short human words: "1 Jan 2027, 8:00 pm IST". Empty while nobody has decided. */
  value: string;
  typed?: Value;
  /** open: sources disagree or the answer is missing. The organiser has to choose. */
  state: 'set' | 'open';
  /** Answers found on the pages, when they differ. */
  options?: { value: string; from: string }[];
  /** Where it comes from. */
  source: { label: string; url?: string; quote?: string };
  updatedAt: string;
  history: { at: string; from: string; to: string; by: string }[];
  /** Shown on the public event page. */
  shown: boolean;
}

/** Anything longer than a fact: an FAQ entry, a rule, how to get credits. Answers may quote it. */
export interface Note {
  id: string;
  title: string;
  text: string;
  at: string;
  /** It is a part of a living document. The next reading of the document replaces it. */
  docId?: string;
  /** Where people can read it themselves. */
  url?: string;
}

/**
 * A page the crew keeps up to date where they already write: a Google Doc, a Notion page, a README.
 * It is read again and again. Its text answers questions, and a changed line becomes a plan.
 */
export interface Doc {
  id: string;
  url: string;
  title: string;
  state: 'on' | 'broken';
  /** Plain words: "The file is not shared with everyone". */
  note?: string;
  readAt: string;
  /** When its words were last different. */
  changedAt: string;
  hash: string;
}

/** The words in a post that state a fact. */
export interface Mention {
  factId: string;
  quote: string;
}

/** Something we said in a channel. */
export interface Post {
  id: string;
  channelId: string;
  at: string;
  text: string;
  mentions: Mention[];
  kind: 'announcement' | 'answer' | 'reminder';
  /** by-hand: a person pasted it, so a person has to correct it. */
  state: 'sent' | 'by-hand' | 'failed';
  /** Nobody can correct it any more, for example after Telegram gave the group a new id. */
  stuck?: true;
  remoteId?: string;
  url?: string;
  /** Older versions, newest last. */
  before?: { at: string; text: string }[];
  /** The message this answers. */
  replyTo?: string;
  /** The line under an answer that says where it comes from. */
  source?: string;
}

/** A message from somebody in a channel that matters to the organiser. Chatter is not kept. */
export interface Message {
  id: string;
  channelId: string;
  who: string;
  text: string;
  at: string;
  remoteId?: string;
  url?: string;
}

/**
 * Everything that needs a person, or that was handled without one, as one kind of card.
 * question: people ask something. care: somebody is stuck or upset. shield: a leaked key or a scam.
 * page: a page we cannot edit says something else. broken: a channel or a send failed.
 */
export interface Card {
  id: string;
  kind: 'question' | 'care' | 'shield' | 'page' | 'broken';
  /** One line: "Can I join with five people?" */
  title: string;
  /** Why it is here, in plain words. */
  why: string;
  state: 'open' | 'done' | 'dismissed';
  at: string;
  doneAt?: string;
  /** Who handled it: "Ducks" or the name of a crew member. */
  by?: string;
  messages: Message[];
  /** Suggested or sent answer. */
  answer?: string;
  /** What the answer rests on. Code has checked that these words exist. */
  basis?: { label: string; quote: string; url?: string; factId?: string; noteId?: string }[];
  /** kind page: the words to replace. */
  fix?: { channelId: string; page: string; url?: string; factId: string; from: string; to: string };
  /** A plan that waits for a yes and settles this card. */
  planId?: string;
  /** kind shield. */
  danger?: 'key' | 'scam';
}

export interface Step {
  id: string;
  channelId: string;
  /** edit: correct an old post in place. post: say it as a new message. hand: a person pastes it. */
  kind: 'edit' | 'post' | 'hand';
  postId?: string;
  /** For a page: the fact this line states. */
  factId?: string;
  /** For edit and hand: the words now there. */
  before?: string;
  after: string;
  state: 'ready' | 'running' | 'done' | 'failed' | 'skipped';
  /** Plain words: "Discord was busy, sent on the second try". */
  note?: string;
  ms?: number;
}

/** What a change of one or more facts, or an announcement, will do everywhere. Nothing runs before the organiser approves it. */
export interface Plan {
  id: string;
  title: string;
  changes: { factId: string; topic: string; from: string; to: string }[];
  /** The new message for the channels. Editable until approved. */
  text: string;
  mentions: Mention[];
  steps: Step[];
  state: 'draft' | 'running' | 'done' | 'partly' | 'dropped';
  /** Things to know before approving: "Two reminders move with it". */
  notes: string[];
  createdAt: string;
  by: string;
  /** A living document changed, and this plan follows it. */
  docId?: string;
}

/** Hangs on a fact, so it moves when the fact moves. */
export interface When {
  factId?: string;
  /** Minutes from the fact. Negative is before. */
  offset?: number;
  /** A fixed time instead of a fact. */
  at?: string;
}

export interface Task {
  id: string;
  title: string;
  owner?: string;
  when: When;
  /** Worked out by code from `when`. */
  due?: string;
  done: boolean;
  /** The due time moved because a fact changed. */
  moved?: { from: string; at: string };
}

export interface Reminder {
  id: string;
  factId: string;
  offset: number;
  due?: string;
  channelIds: string[];
  /** "{topic}", "{value}" and "{left}" are filled in when it is sent, so it can never be old. */
  text: string;
  state: 'waiting' | 'sent' | 'missed' | 'failed';
  sentAt?: string;
}

/** A sponsor, college or community that could help, found through Produck. */
export interface Lead {
  id: string;
  name: string;
  what: 'sponsor' | 'partner';
  why: string;
  url: string;
  /** Copied from the page. */
  quote: string;
  contact?: string;
  mail?: { subject: string; text: string };
  state: 'new' | 'drafted' | 'contacted' | 'yes' | 'no';
}

export interface Guest {
  id: string;
  name: string;
  email: string;
  team?: string;
  at: string;
  state: 'in' | 'waiting' | 'left';
}

/** One call to the outside world, failed ones included. */
export interface Line {
  id: string;
  at: string;
  /** produck: through the router. direct: our own request. helper: the program on the organiser's computer. practice: nothing left the app. */
  via: 'produck' | 'direct' | 'practice' | 'helper';
  service: string;
  what: string;
  status: number;
  ms: number;
  outcome: 'ok' | 'retried' | 'failed';
  note?: string;
}

export interface Room {
  id: string;
  title: string;
  about: string;
  link?: string;
  /** A made-up event to try everything on. Its channels are inside the app. */
  practice: boolean;
  zone: string;
  createdAt: string;
  updatedAt: string;
  facts: Fact[];
  notes: Note[];
  docs?: Doc[];
  channels: Channel[];
  posts: Post[];
  /** Practice rooms only: everything people said in the made-up channels. What we said is in `posts`. */
  chat?: Message[];
  cards: Card[];
  plans: Plan[];
  tasks: Task[];
  reminders: Reminder[];
  leads: Lead[];
  guests: Guest[];
  log: Line[];
  /** The last check of the public pages. `id` opens /r/:id. */
  check?: { id: string; at: string; headline: string; differ: number };
  settings: {
    /** Answer at once when a fact or note settles it. Otherwise every answer waits for an OK. */
    auto: boolean;
    /** Put the link to the source under each answer. On when it is missing. */
    links?: boolean;
    /** Seats before the waiting list starts. */
    seats?: number;
    join: boolean;
  };
  crew: { id: string; name: string; role: 'owner' | 'crew' }[];
  /** For the "what did it save me" line. Counted, never estimated. */
  counts: { answered: number; alone: number; corrected: number; stopped: number; quiet?: number };
}

/** What anybody can see at /e/:id. */
export interface EventPage {
  id: string;
  title: string;
  about: string;
  link?: string;
  practice: boolean;
  zone: string;
  updatedAt: string;
  facts: Pick<Fact, 'id' | 'topic' | 'question' | 'value' | 'typed' | 'state' | 'updatedAt'>[];
  changes: { at: string; topic: string; from: string; to: string }[];
  channels: { kind: ChannelKind; name: string; url: string }[];
  /** Questions people asked before, with the answer the organisers gave. */
  answers: { title: string; text: string }[];
  join: { open: boolean; seats?: number; taken: number };
}

export type Action =
  /** Without factId this adds a new fact. A new value for a fact that was already announced makes a plan. */
  | { do: 'set-fact'; factId?: string; topic?: string; question?: string; value: string; shown?: boolean }
  | { do: 'remove-fact'; factId: string }
  /** Write the first draft of an announcement from a few words. Makes a plan. */
  | { do: 'announce'; brief: string; channelIds?: string[] }
  | { do: 'edit-plan'; planId: string; text?: string; skip?: string[] }
  | { do: 'approve-plan'; planId: string }
  | { do: 'retry-plan'; planId: string }
  | { do: 'drop-plan'; planId: string }
  /** A person has pasted this step or corrected this page. */
  | { do: 'step-done'; planId: string; stepId: string }
  /** Send an answer to everybody who asked. With `keep`, the next person gets it at once. */
  | { do: 'answer'; cardId: string; text: string; keep: boolean }
  | { do: 'card'; cardId: string; to: 'done' | 'dismissed' | 'open' }
  /** Remove a dangerous message from its channel. */
  | { do: 'remove-message'; cardId: string }
  /** Read new messages in every channel. */
  | { do: 'sync' }
  /** Practice rooms only: speak as somebody in the community. */
  | { do: 'say'; channelId: string; who: string; text: string }
  /** Somebody asked in WhatsApp or anywhere else. Gives a card with the answer to paste back. */
  | { do: 'ask-for'; text: string; channelId?: string }
  /** live: for WhatsApp, through the helper program. Without it a person pastes. */
  | { do: 'connect'; kind: ChannelKind; name?: string; address?: string; live?: boolean }
  /** ask: read this channel, but wait for a yes before each answer. */
  | { do: 'channel'; channelId: string; ask: boolean }
  | { do: 'check-channel'; channelId: string }
  | { do: 'remove-channel'; channelId: string }
  /** Look at the public pages again and make a card for each one that says something else. */
  | { do: 'check-pages' }
  | { do: 'add-task'; title: string; owner?: string; when: When }
  | { do: 'task'; taskId: string; done?: boolean; owner?: string; remove?: boolean }
  | { do: 'suggest-tasks' }
  | { do: 'add-reminder'; factId: string; offset: number; channelIds: string[]; text?: string }
  | { do: 'remove-reminder'; reminderId: string }
  | { do: 'find-leads'; what: Lead['what']; brief: string }
  | { do: 'draft-mail'; leadId: string }
  | { do: 'lead'; leadId: string; state?: Lead['state']; remove?: boolean }
  | { do: 'add-note'; title: string; text: string }
  | { do: 'remove-note'; noteId: string }
  /** Follow a document the crew edits somewhere else. */
  | { do: 'add-doc'; url: string }
  | { do: 'read-docs' }
  | { do: 'remove-doc'; docId: string }
  | { do: 'guest'; guestId: string; state: Guest['state'] }
  | { do: 'settings'; auto?: boolean; links?: boolean; seats?: number | null; join?: boolean; title?: string; about?: string }
  | { do: 'add-crew'; name: string };

/** One JSON object per line, for every action and for making a room. The last one is `done` or `error`. */
export type RoomEvent =
  /** What is happening, in a few words, while the person waits. */
  | { type: 'say'; text: string }
  | { type: 'step'; planId: string; step: Step }
  | { type: 'card'; card: Card }
  | { type: 'lead'; lead: Lead }
  | { type: 'fact'; fact: Fact }
  | { type: 'line'; line: Line }
  /** `key` comes only with a new room or a new crew member. `link` is a crew invite or a bot invite. */
  | { type: 'done'; room: Room; key?: string; link?: string; planId?: string; cardId?: string }
  | { type: 'error'; message: string; room?: Room };
