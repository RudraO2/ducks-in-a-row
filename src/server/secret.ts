import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Signs the keys to rooms and reports. On your own machine it is made once and kept, so that keys still work after a restart. */
function kept(): string {
  const folder = process.env.DUCKS_DATA ?? '.data';
  const file = join(folder, 'secret');
  try {
    return readFileSync(file, 'utf8');
  } catch {
    const fresh = randomBytes(32).toString('hex');
    // A hosted function has no lasting disk. There CRON_SECRET has to be set.
    if (!process.env.VERCEL) {
      mkdirSync(folder, { recursive: true });
      writeFileSync(file, fresh, { mode: 0o600 });
    }
    return fresh;
  }
}
export const SECRET = process.env.CRON_SECRET || kept();
