import assert from 'node:assert/strict';
import { test } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import { firstOf, patient } from '../engine/model.js';

const after = <T>(ms: number, value: T): Promise<T> => new Promise((done) => setTimeout(() => done(value), ms));

test('a slow reply is asked for again, and the first one to come is used', async () => {
  let sent = 0;
  const signals: AbortSignal[] = [];
  const reply = await firstOf((signal) => (signals.push(signal), ++sent === 1 ? after(400, 'slow') : after(10, 'quick')), 30);
  assert.equal(reply, 'quick');
  assert.equal(sent, 2);
  assert.ok(signals[0]!.aborted);
});

test('a quick reply is asked for once, and a quick failure stays a failure', async () => {
  let sent = 0;
  assert.equal(await firstOf(() => (sent++, after(5, 'ok')), 60), 'ok');
  await assert.rejects(firstOf(() => (sent++, Promise.reject(new Error('no'))), 60), /no/);
  await after(90, 0);
  assert.equal(sent, 2);
});

test('a full house is waited out, other errors are not, and the end of the check is respected', async () => {
  const busy = () => Promise.reject(new Anthropic.RateLimitError(429, undefined, 'busy', new Headers()));
  let tries = 0;
  assert.equal(await patient(() => (++tries < 4 ? busy() : Promise.resolve('in')), Infinity, 1), 'in');
  assert.equal(tries, 4);
  tries = 0;
  await assert.rejects(patient(() => (tries++, Promise.reject(new Error('no'))), Infinity, 1), /no/);
  assert.equal(tries, 1);
  tries = 0;
  await assert.rejects(patient(() => (tries++, busy()), Date.now() + 1_000, 1), /busy/);
  assert.equal(tries, 1);
});
