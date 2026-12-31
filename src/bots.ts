import { COMMANDS } from './room/discord.js';
import { telegramSecret } from './server/room.js';

/**
 * Tells Discord and Telegram where this server lives. Run it once after you deploy:
 *   npm run bots -- https://your-address.example
 */

const home = process.argv[2]?.replace(/\/+$/, '');
if (!home?.startsWith('https://')) {
  console.error('Usage: npm run bots -- https://your-address.example');
  process.exit(2);
}

async function call(name: string, url: string, init: RequestInit): Promise<any> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
  const text = await res.text();
  // The address of a Telegram request contains the token, so it is never printed.
  if (!res.ok) throw new Error(`${name}: ${res.status} ${text.slice(0, 200)}`);
  return JSON.parse(text);
}
const json = (method: string, body: unknown, headers = {}): RequestInit => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const { DISCORD_BOT_TOKEN: discord, TELEGRAM_BOT_TOKEN: telegram, DISCORD_PUBLIC_KEY: key } = process.env;
let failed = false;

const job = async (name: string, work: () => Promise<string>): Promise<void> => {
  try {
    console.log(`${name}: ${await work()}`);
  } catch (error) {
    failed = true;
    console.error(error instanceof Error ? error.message : error);
  }
};

if (discord)
  await job('Discord', async () => {
    const auth = { authorization: `Bot ${discord}` };
    const app = await call('Discord', 'https://discord.com/api/v10/applications/@me', { headers: auth });
    const done = await call('Discord', `https://discord.com/api/v10/applications/${app.id}/commands`, json('PUT', COMMANDS, auth));
    if (!key) return `${done.length} commands added. They will answer after you set DISCORD_PUBLIC_KEY=${app.verify_key} on the server and run this again`;
    // Discord calls the address at once and refuses it if the signature check is wrong.
    await call('Discord', 'https://discord.com/api/v10/applications/@me', json('PATCH', { interactions_endpoint_url: `${home}/api/discord` }, auth));
    return `${done.length} commands added, answers come from ${home}/api/discord`;
  });
if (telegram)
  await job('Telegram', async () => {
    const api = `https://api.telegram.org/bot${telegram}`;
    const me = await call('Telegram', `${api}/getMe`, {});
    await call('Telegram', `${api}/setWebhook`, json('POST', { url: `${home}/api/telegram`, secret_token: telegramSecret(), allowed_updates: ['message', 'my_chat_member', 'poll'], max_connections: 10 }));
    return `@${me.result.username} sends new messages to ${home}/api/telegram${me.result.can_read_all_group_messages ? '' : '. It cannot read groups yet: tell @BotFather /setprivacy, Disable, then add the bot to the group again'}`;
  });
if (!discord && !telegram) console.log('No bot tokens are set, see .env.example');
if (failed) process.exitCode = 1;
