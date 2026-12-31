/** The contract shared by the engine, the API, the web app and the benchmark. */

export type SourceKind =
  | 'site' | 'listing' | 'slides' | 'docs' | 'repo' | 'video' | 'social' | 'pdf' | 'pasted' | 'other';

/** Who controls the page. Only organiser pages can settle a question on their own. */
export type Owner = 'organiser' | 'third-party' | 'unknown';

export interface Source {
  id: string;
  /** Empty for pasted text. */
  url: string;
  title: string;
  kind: SourceKind;
  owner: Owner;
  /**
   * cached: we only got an old copy. A cached copy can never start a disagreement.
   * unused: read, but it is about another edition or something else.
   */
  status: 'reading' | 'read' | 'cached' | 'failed' | 'unused';
  /** Plain words, shown to people, when status is 'failed', 'cached' or 'unused'. */
  reason?: string;
  /** Date the page itself gives for when it was written or updated. */
  statedAt?: string;
  /** Exact words that show the page was written after a change of plan: "We moved kickoff by a day". */
  afterChange?: string;
  readAt?: string;
  /** Last time we saw this text on the live page. */
  liveAt?: string;
  /** Route that delivered the text, for example "firecrawl:post:/scrape", "direct" or "pasted". */
  via?: string;
  /** Hash of the text, used to notice changes. */
  hash?: string;
}

/**
 * How a number is meant. limit: "up to 4", "1 to 4 members". least: "1,000+".
 * about: "around 500". Missing means exact.
 */
export type Bound = 'exact' | 'limit' | 'least' | 'about' | 'range';

export type Value =
  | { kind: 'instant'; iso: string; precision: 'minute' | 'day'; zone?: string; zoneAssumed?: boolean }
  | { kind: 'duration'; minMinutes: number; maxMinutes: number; bound?: Bound }
  | { kind: 'money'; currency: string; min: number; max: number; bound?: Bound }
  | { kind: 'number'; min: number; max: number; unit: string; bound?: Bound }
  | { kind: 'text'; text: string };

export interface Claim {
  id: string;
  sourceId: string;
  /** Copied word for word from the source. Code has checked that it is there. */
  quote: string;
  /** A little text on each side of the quote, for the evidence view. */
  before: string;
  after: string;
  value: Value;
  /** The value in short human words: "1 Jan 2027, 8:00 pm IST", "48 hours". */
  display: string;
  /** Limits on who or what the statement covers: "students", "Pro plan", "2025 edition". */
  scope: string[];
  /** The text says it replaces an earlier statement: "extended to", "now closes". */
  supersedes?: boolean;
}

/** One value and every source that gives it. In the app this is one row of ducks. */
export interface Row {
  display: string;
  value: Value;
  claimIds: string[];
}

export interface Question {
  id: string;
  /** What a person would ask: "When do submissions close?" */
  label: string;
  /** The same in two or three words, for a table: "Submit by". */
  topic?: string;
  /** What sort of question it is: start, finish, cost, prize, size and so on. */
  kind?: string;
  /**
   * agree: two or more sources, one answer.
   * disagree: sources that are about the same thing give different answers.
   * unclear: the answers differ, but they may not be about the same thing.
   * single: only one source says anything.
   */
  state: 'agree' | 'disagree' | 'unclear' | 'single';
  /** Strongest row first. */
  rows: Row[];
  /** Index into rows of the answer to go with. Missing when nobody has settled it. */
  pick?: number;
  confidence: 'settled' | 'likely' | 'unsettled';
  /** Short reasons in plain words, most important first. */
  reasons: string[];
  /** What to do until it is settled: "Plan for 31 Dec, 7:30 pm. It is the earlier one." */
  safe?: string;
  /** Message to send to the organiser, ready to copy. Only when disagree. */
  ask?: string;
}

/** One line in the "how it was done" log. One per provider call, failed ones included. */
export interface Call {
  id: string;
  at: string;
  route: string;
  /** Why the call was made, in a few words. */
  why: string;
  status: number;
  ms: number;
  outcome: 'ok' | 'retried' | 'switched' | 'skipped' | 'failed';
  /** Plain words: "Out of credits, moved to Exa". */
  note?: string;
}

/** Replacement text for the owner of a page. */
export interface Fix {
  sourceId: string;
  questionId: string;
  claimId: string;
  from: string;
  to: string;
}

export interface Change {
  at: string;
  questionId: string;
  label: string;
  sourceId: string;
  from: string;
  to: string;
}

export interface Report {
  id: string;
  version: 1;
  input: { url?: string; pasted?: { label: string; text: string }[] };
  subject: { title: string; about: string; edition?: string };
  status: 'running' | 'done' | 'failed';
  error?: string;
  createdAt: string;
  checkedAt?: string;
  /** One sentence that sums it up: "2 of 6 answers don't match." */
  headline: string;
  /** Things that went less well than hoped, in plain words. */
  notes?: string[];
  sources: Source[];
  claims: Claim[];
  questions: Question[];
  calls: Call[];
  changes: Change[];
  watch?: { every: 'hour' | 'day'; until?: string; nextAt?: string };
  stats: { ms: number; modelCalls: number; inputTokens: number; outputTokens: number; usd: number };
}

/** Streamed as one JSON object per line while a report is being made. */
export type Progress =
  | { type: 'start'; report: Report }
  | { type: 'say'; text: string }
  | { type: 'subject'; subject: Report['subject'] }
  | { type: 'source'; source: Source }
  | { type: 'claims'; sourceId: string; claims: Claim[] }
  | { type: 'call'; call: Call }
  | { type: 'question'; question: Question }
  | { type: 'done'; report: Report }
  | { type: 'error'; message: string };
