import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { z } from 'zod';

export const MODEL = process.env.DUCKS_MODEL ?? 'claude-haiku-5-5';

/** Dollars per million tokens for prompts up to 100K tokens. */
const PRICE = { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 };

export interface Usage {
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  usd: number;
}

export class Model {
  readonly usage: Usage = { modelCalls: 0, inputTokens: 0, outputTokens: 0, usd: 0 };
  readonly client: Anthropic;
  /** Nothing is asked after this moment, so that there is always time left to save and answer. */
  deadline = Infinity;

  constructor(client?: Anthropic) {
    this.client = client ?? new Anthropic({ maxRetries: 2, timeout: 60_000 });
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
  timeLeft(): { timeout: number } {
    const left = this.deadline - Date.now();
    if (left < 2_000) throw new Error('The check took too long');
    return { timeout: Math.min(60_000, left) };
  }

  /** One question, one typed answer. Tries again once when the answer cannot be used. */
  async ask<T extends z.ZodType>(
    schema: T,
    system: string,
    prompt: string,
    options: { effort?: 'low' | 'medium' | 'high'; maxTokens?: number; think?: boolean } = {},
  ): Promise<z.infer<T>> {
    let last = 'no answer';
    for (let attempt = 0; attempt < 2; attempt++) {
      const time = this.timeLeft();
      const began = Date.now();
      try {
        const reply = await this.client.messages.parse({
          model: MODEL,
          max_tokens: options.maxTokens ?? 16_000,
          system,
          ...(options.think === false && { thinking: { type: 'disabled' as const } }),
          output_config: { effort: options.effort ?? 'low', format: zodOutputFormat(schema) },
          messages: [{ role: 'user', content: prompt }],
        }, time);
        this.count(reply.usage);
        if (process.env.DUCKS_DEBUG) console.log(`MODEL ${Date.now() - began} ms, ${reply.usage.input_tokens} in, ${reply.usage.output_tokens} out: ${system.slice(0, 24)} ${/about: (.{0,24})/.exec(prompt)?.[1] ?? ''}`);
        if (reply.stop_reason === 'end_turn' && reply.parsed_output) return reply.parsed_output as z.infer<T>;
        last = `stopped with ${reply.stop_reason}`;
      } catch (error) {
        // The SDK has already retried network trouble and rate limits.
        if (error instanceof Anthropic.APIError && !(error instanceof Anthropic.APIConnectionError)) throw error;
        last = error instanceof Error ? error.message : String(error);
      }
    }
    throw new Error(`The model gave no usable answer: ${last}`);
  }
}
