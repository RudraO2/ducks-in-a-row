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
  /** Somebody asked, a person answered once, and it was kept. */
  learned?: true;
  /** How many people it has answered since. */
  used?: number;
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
  kind: 'announcement' | 'answer' | 'reminder' | 'vote' | 'welcome';
  /** by-hand: a person pasted it, so a person has to correct it. */
  state: 'sent' | 'by-hand' | 'failed';
  /** Nobody can correct it any more, for example after Telegram gave the group a new id. */
  stuck?: true;
  remoteId?: string;
  url?: string;
  /** We pinned it. The next news about the same fact takes its place. */
  pinned?: true;
  /** Older versions, newest last. */
  before?: { at: string; text: string }[];
  /** The message this answers. */
  replyTo?: string;
  /** For an answer: everybody it was for, with what they had asked. Chat and cards forget sooner than we correct. */
  for?: Message[];
  /** The line under an answer that says where it comes from. */
  source?: string;
}

/** A message from somebody in a channel. */
export interface Message {
  id: string;
  channelId: string;
  who: string;
  /** The same for every message of one person on one service. It can not be turned back into an account or a number. */
  from?: string;
  text: string;
  at: string;
  remoteId?: string;
  url?: string;
}

/**
 * One message as it was read, and what became of it. Kept for three days, so that the crew can see
 * every decision. Without a card it was people talking to each other, and we said nothing.
 */
export interface Said extends Message {
  cardId?: string;
  /** Written by somebody of the crew. */
  crew?: true;
  /** The message it answers. */
  under?: string;
}

/**
 * Somebody who had trouble. We stay with them until they say that it works, not until a message was sent.
 * open: a person has to act. watching: they got an answer, and we wait to see if it helped.
 */
export interface Follow {
  id: string;
  /** Person, see `Message.from`, or their name where the service gives nothing better. */
  from: string;
  who: string;
  channelId: string;
  /** One line: "The upload keeps failing". */
  about: string;
  /** Why it needs a person now, in plain words. */
  why: string;
  state: 'open' | 'watching' | 'solved' | 'closed';
  since: string;
  lastAt: string;
  doneAt?: string;
  by?: string;
  cardIds: string[];
  /** What happened, oldest first. */
  path: { at: string; kind: 'said' | 'sent' | 'noticed'; text: string; by?: string }[];
}

/** Something the organiser told us to do, in their own words, and how we understood it. Nothing runs before they say yes. */
export interface Order {
  id: string;
  text: string;
  by: string;
  at: string;
  state: 'ready' | 'done' | 'dropped';
  parts: Part[];
  /** They asked us something instead. Only from what is in the room. */
  reply?: string;
  /** What we have to know first. */
  ask?: string;
}
export interface Part {
  id: string;
  /** "Lunch: 1:30 pm". */
  what: string;
  detail?: string;
  /** The change or announcement, with every message in it. */
  planId?: string;
  do?: Action;
  state: 'ready' | 'done' | 'failed' | 'skipped';
  note?: string;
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
  /** kind page: the words to replace. `line` is what our own copy of the document says now. */
  fix?: { channelId: string; page: string; url?: string; factId: string; from: string; to: string; line?: string; says?: { value: string; typed?: Value } };
  /** A plan that waits for a yes and settles this card. */
  planId?: string;
  /** kind shield. */
  danger?: 'key' | 'scam';
  /** Another member answered in the chat. The organiser only has to say if it is right. */
  offer?: { who: string; text: string; channelId: string };
  /** They wrote later that it worked. */
  helped?: true;
  /** When somebody pressed Send. Gone again once the answer is out. */
  sending?: string;
  /** The crew was told that somebody still waits. */
  nudged?: true;
}

export interface Step {
  id: string;
  channelId: string;
  /** edit: correct an old post in place. post: say it as a new message. hand: a person pastes it. */
  kind: 'edit' | 'post' | 'hand';
  postId?: string;
  /** For a page: the fact this line states. */
  factId?: string;
  /** For post: somebody was told something that is not true any more. This goes to them, under the message they wrote. */
  replyTo?: string;
  who?: string;
  /** Where their message is in the chat. */
  under?: string;
  /** For edit and hand: the words now there. */
  before?: string;
  after: string;
  state: 'ready' | 'running' | 'done' | 'failed' | 'skipped';
  /** Plain words: "Discord was busy, sent on the second try". */
  note?: string;
  ms?: number;
  /** When somebody began to send it. */
  since?: string;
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
  /** Another one each time a draft is written again. A yes counts for the version that was read. */
  rev?: string;
  yesAt?: string;
  /** Things to know before approving: "Two reminders move with it". */
  notes: string[];
  createdAt: string;
  by: string;
  /** A living document changed, and this plan follows it. */
  docId?: string;
  /** Pin the new message in every channel that lets us. */
  pin?: true;
}

/** One question to every channel at once. Each service counts its own votes, and we add them up. */
export interface Vote {
  id: string;
  question: string;
  options: string[];
  by: string;
  at: string;
  closes: string;
  closedAt?: string;
  state: 'open' | 'closed';
  /** The fact that the winner decides. */
  factId?: string;
  places: VotePlace[];
  /** What the crew decided in the end. */
  picked?: number;
}
export interface VotePlace {
  /** `public` is the event page, for everybody whose channel has no polls. */
  channelId: string;
  /** hand: a person has to paste `text`. */
  state: 'ready' | 'done' | 'failed' | 'hand';
  counts: number[];
  remoteId?: string;
  url?: string;
  /** Where the service has no polls: the message with the link to vote. */
  text?: string;
  note?: string;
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
  /** What people said lately in the connected channels. What we said is in `posts`. */
  chat?: Said[];
  follows?: Follow[];
  orders?: Order[];
  votes?: Vote[];
  /** People in the channels who belong to the crew. What they write is never answered, and their replies count as answers. */
  ours?: { from: string; who: string }[];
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
    /** Greet new people, many at once, with what they need. */
    welcome?: boolean;
    /** The hour at which the crew hears about the day, 0 to 23. */
    digest?: number;
    /** Seats before the waiting list starts. */
    seats?: number;
    join: boolean;
  };
  crew: { id: string; name: string; role: 'owner' | 'crew' }[];
  /** For the "what did it save me" line. Counted, never estimated. */
  counts: { answered: number; alone: number; corrected: number; stopped: number; quiet?: number };
}

/** The WhatsApp of one crew member, as the program on their computer sees it. Nobody else in the crew gets this. */
export interface Phone {
  /** away: the program is not running. off: another copy of it took over. */
  state: 'away' | 'starting' | 'qr' | 'on' | 'off';
  /** The line that starts the program for this desk. */
  start: string;
  /** The code to scan, as a picture. */
  qr?: string;
  /** The name of the WhatsApp account. */
  who?: string;
  /** Groups are read, nothing is written. */
  paused?: boolean;
  /** Missing until the program has brought them. */
  groups?: { id: string; name: string; size: number; on: boolean; auto: boolean }[];
  /** What the program said about the last press that failed. */
  wrong?: string;
  /** Presses that are on their way. */
  waiting: PhonePress[];
}
export type PhonePress =
  /** back: days of older messages to read once. auto: answers that the facts prove go out without asking. */
  | { do: 'group'; group: string; on?: boolean; auto?: boolean; back?: number }
  | { do: 'pause'; paused: boolean }
  | { do: 'refresh' }
  | { do: 'unlink' };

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
  votes: { id: string; question: string; options: string[]; closes: string; open: boolean; counts: number[]; picked?: number }[];
  join: { open: boolean; seats?: number; taken: number };
}

export type Action =
  /** Without factId this adds a new fact. A new value for a fact that was already announced makes a plan. */
  | { do: 'set-fact'; factId?: string; topic?: string; question?: string; value: string; shown?: boolean }
  | { do: 'remove-fact'; factId: string }
  /** Write the first draft of an announcement from a few words. Makes a plan. */
  | { do: 'announce'; brief: string; channelIds?: string[] }
  | { do: 'edit-plan'; planId: string; rev?: string; text?: string; skip?: string[]; pin?: boolean }
  | { do: 'approve-plan'; planId: string; rev?: string }
  | { do: 'retry-plan'; planId: string }
  | { do: 'drop-plan'; planId: string }
  /** A person has pasted this step or corrected this page. */
  | { do: 'step-done'; planId: string; stepId: string }
  /** Send an answer to everybody who asked. With `keep`, the next person gets it at once. */
  | { do: 'answer'; cardId: string; text: string; keep: boolean }
  | { do: 'card'; cardId: string; to: 'done' | 'dismissed' | 'open' }
  /** Answer any message from the desk, also one that nobody asked us about. */
  | { do: 'reply'; messageId: string; text: string; keep: boolean }
  /** What another member answered is right. Keep it, and tell those who asked somewhere else. */
  | { do: 'accept'; cardId: string }
  | { do: 'follow'; followId: string; to: 'solved' | 'open' }
  /** This person in the chat belongs to the crew, or not any more. */
  | { do: 'ours'; from: string; who: string; yes: boolean }
  /** Say in your own words what should happen. Gives an order to look at. */
  | { do: 'tell'; text: string }
  | { do: 'order'; orderId: string; to: 'go' | 'drop'; skip?: string[]; rev?: string }
  /** Ask everybody. Every channel gets its own poll. */
  | { do: 'ask-all'; question: string; options: string[]; minutes?: number; channelIds?: string[]; factId?: string }
  /** settle: this answer is the fact from now on. Makes a plan. pasted: a person posted the link in `channelId`. */
  | { do: 'vote'; voteId: string; to: 'close' | 'retry' | 'settle' | 'drop' | 'pasted'; option?: number; channelId?: string }
  /** A message with what changed and what people asked today. Makes a plan. */
  | { do: 'recap'; channelIds?: string[] }
  /** Remove a dangerous message from its channel. */
  | { do: 'remove-message'; cardId: string }
  /** Read new messages in every channel. */
  | { do: 'sync' }
  /** Practice rooms only: speak as somebody in the community. */
  | { do: 'say'; channelId: string; who: string; text: string }
  /** Practice rooms only: somebody new comes in. */
  | { do: 'come-in'; channelId: string; who: string }
  /** Somebody asked in WhatsApp or anywhere else. Gives a card with the answer to paste back. */
  | { do: 'ask-for'; text: string; channelId?: string }
  /** For WhatsApp this is a group that a person pastes into. Groups that write by themselves are switched on in the WhatsApp panel, see `Phone`. */
  | { do: 'connect'; kind: ChannelKind; name?: string; address?: string }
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
  | { do: 'settings'; auto?: boolean; links?: boolean; welcome?: boolean; digest?: number | null; seats?: number | null; join?: boolean; title?: string; about?: string }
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
  | { type: 'done'; room: Room; key?: string; link?: string; planId?: string; cardId?: string; orderId?: string; voteId?: string }
  | { type: 'error'; message: string; room?: Room };
