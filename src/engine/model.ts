import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { within } from './deadline.js';

export const MODEL = process.env.DUCKS_MODEL ?? 'claude-haiku-5-5';

/** Dollars per million tokens for prompts up to 100K tokens. */
const PRICE = { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 };

export interface Usage {
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  usd: number;
}

interface AskOptions {
  effort?: 'low' | 'medium' | 'high';
  maxTokens?: number;
  think?: boolean;
  slow?: number;
}

const SPARE_MODEL = 'subq-savant-1.4';
let restingUntil = 0;

export class Model {
  readonly usage: Usage = { modelCalls: 0, inputTokens: 0, outputTokens: 0, usd: 0 };
  readonly client: Anthropic;
  /** Nothing is asked after this moment, so that there is always time left to save and answer. */
  deadline = Infinity;

  /** Key of the second model. Not used in tests, which bring their own client. */
  private readonly spare: string | undefined;

  constructor(client?: Anthropic, spare = client ? undefined : process.env.SUBQ_API_KEY || undefined) {
    this.spare = spare;
    this.client = client ?? new Anthropic({ maxRetries: 0, timeout: 60_000 });
  }

  count(u: Anthropic.Usage): void {
    const read = u.cache_read_input_tokens ?? 0;
    const write = u.cache_creation_input_tokens ?? 0;
    this.usage.modelCalls++;
    this.usage.inputTokens += u.input_tokens + read + write;
    this.usage.outputTokens += u.output_tokens;
    this.usage.usd +=
      (u.input_tokens * PRICE.input + u.output_tokens * PRICE.output + read * PRICE.cacheRead + write * PRICE.cacheWrite) / 1e6;
  }

  /** How long the next call may take. */
  timeLeft(deadline = this.deadline): { timeout: number; maxRetries: number } {
    const left = Math.min(deadline, this.deadline) - Date.now();
    if (left < 2_000) throw new Error('The check took too long');
    return { timeout: Math.min(60_000, left), maxRetries: 0 };
  }

  /** One question, one typed answer. When Claude cannot be reached, a second model from another company gets the question. */
  async ask<T extends z.ZodType>(schema: T, system: string, prompt: string, options: AskOptions = {}): Promise<z.infer<T>> {
    if (this.spare && (restingUntil > Date.now())) {
      const reply = await this.askSpare(schema, system, prompt, options).catch(() => undefined);
      if (reply !== undefined) return reply;
    }
    try {
      return await this.askClaude(schema, system, prompt, options);
    } catch (error) {
      if (!this.spare) throw error;
      // Out of credits or a bad key does not pass in seconds. Do not knock on that door for a while.
      if (error instanceof Anthropic.APIError && [401, 402, 403].includes(error.status ?? 0) || /credit balance/i.test(String(error))) restingUntil = Date.now() + 5 * 60_000;
      console.error('Claude did not answer, asking SubQ:', error instanceof Error ? error.message.slice(0, 160) : error);
      return this.askSpare(schema, system, prompt, options);
    }
  }

  /** SubQ speaks the common chat format. Its answer is checked against the same schema. */
  private async askSpare<T extends z.ZodType>(schema: T, system: string, prompt: string, options: AskOptions): Promise<z.infer<T>> {
    let last = 'no answer';
    for (let attempt = 0; attempt < 2; attempt++) {
      const reply = await fetch('https://api.subq.ai/v1/chat/completions', {
        method: 'POST',
        headers: { authorization: `Bearer ${this.spare}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: SPARE_MODEL,
          reasoning_effort: options.effort === 'high' ? 'high' : 'low',
          // Its thinking counts as well, so leave room for it.
          max_tokens: (options.maxTokens ?? 16_000) + 4_000,
          response_format: { type: 'json_schema', json_schema: { name: 'answer', schema: z.toJSONSchema(schema) } },
          messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
        }),
        signal: AbortSignal.timeout(this.timeLeft().timeout),
      }).catch((error: unknown) => {
        last = error instanceof Error ? error.message : String(error);
        return undefined;
      });
      if (!reply) continue;
      if (!reply.ok) {
        last = `SubQ answered ${reply.status}`;
        const wait = Math.min(Number(reply.headers.get('retry-after') ?? 1.5), 10) * 1000;
        if ((reply.status === 429 || reply.status >= 500) && attempt === 0 && Date.now() + wait + 3_000 < this.deadline) {
          await new Promise((done) => setTimeout(done, wait));
          continue;
        }
        break;
      }
      const body = (await reply.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
      const [input, output] = [body.usage?.prompt_tokens ?? 0, body.usage?.completion_tokens ?? 0];
      this.usage.modelCalls++;
      this.usage.inputTokens += input;
      this.usage.outputTokens += output;
      this.usage.usd += (input * 0.1 + output * 0.5) / 1e6;
      try {
        const good = schema.safeParse(JSON.parse(body.choices?.[0]?.message?.content ?? ''));
        if (good.success) return good.data as z.infer<T>;
        last = `the answer had the wrong form: ${good.error.issues[0]?.path.join('.')} ${good.error.issues[0]?.message}`;
      } catch {
        last = 'the answer was not JSON';
      }
    }
    throw new Error(`Neither model gave a usable answer: ${last}`);
  }

  /** Tries again once when the answer cannot be used. */
  private async askClaude<T extends z.ZodType>(
    schema: T,
    system: string,
    prompt: string,
    options: AskOptions = {},
  ): Promise<z.infer<T>> {
    let last = 'no answer';
    for (let attempt = 0; attempt < 2; attempt++) {
      this.timeLeft();
      const began = Date.now();
      try {
        const send = async (signal: AbortSignal) => this.client.messages.parse({
          model: MODEL,
          max_tokens: options.maxTokens ?? 16_000,
          system,
          ...(options.think === false && { thinking: { type: 'disabled' as const } }),
          output_config: { effort: options.effort ?? 'low', format: zodOutputFormat(schema) },
          messages: [{ role: 'user', content: prompt }],
        }, { ...this.timeLeft(), signal });
        const reply = await patient(() => firstOf(send, options.slow ?? 25_000), this.deadline);
        this.count(reply.usage);
        if (process.env.DUCKS_DEBUG) console.log(`MODEL ${Date.now() - began} ms, ${reply.usage.input_tokens} in, ${reply.usage.output_tokens} out: ${system.slice(0, 24)} ${/about: (.{0,24})/.exec(prompt)?.[1] ?? ''}`);
        if (reply.stop_reason === 'end_turn' && reply.parsed_output) return reply.parsed_output as z.infer<T>;
        last = `stopped with ${reply.stop_reason}`;
      } catch (error) {
        // Network trouble and a full house were retried before this.
        if (error instanceof Anthropic.APIError && !(error instanceof Anthropic.APIConnectionError)) throw error;
        last = error instanceof Error ? error.message : String(error);
      }
    }
    throw new Error(`The model gave no usable answer: ${last}`);
  }
}

/** Many checks at once can fill the account's share of the model, and servers stumble. That passes in seconds, so wait and ask again. */
export async function patient<T>(run: () => Promise<T>, deadline = Infinity, wait = 1_500): Promise<T> {
  for (let tries = 0; ; tries++) {
    try {
      return await within(deadline, run);
    } catch (error) {
      const busy = error instanceof Anthropic.APIError && (error.status === 429 || (error.status ?? 0) >= 500 || error instanceof Anthropic.APIConnectionError) && !(error instanceof Anthropic.APIConnectionTimeoutError);
      const pause = wait * (tries + 1) * (0.7 + Math.random() * 0.6);
      if (!busy || tries >= 6 || Date.now() + pause + 5_000 > deadline) throw error;
      await new Promise((done) => setTimeout(done, pause));
    }
  }
}

/** Now and then one reply takes a minute while its neighbours take seconds. Then ask again, and take whichever comes first. */
export async function firstOf<T>(send: (signal: AbortSignal) => Promise<T>, slow: number): Promise<T> {
  const stop = new AbortController();
  const runs = [send(stop.signal)];
  let timer: NodeJS.Timeout | undefined;
  const again = new Promise<T>((done, fail) => {
    timer = setTimeout(() => {
      runs.push(send(stop.signal));
      Promise.any(runs).then(done, () => fail(new Error('Both tries failed')));
    }, slow);
  });
  // An early failure is a real answer. It is not slowness.
  const first = runs[0]!.catch((error: unknown) => (runs.length > 1 ? again : Promise.reject(error)));
  try {
    return await Promise.race([first, again]);
  } finally {
    clearTimeout(timer);
    stop.abort();
    again.catch(() => undefined);
  }
}
