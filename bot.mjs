#!/usr/bin/env node
// Posts new Medium articles, new posts on X and new releases on GitHub in one Discord channel.
//   node bot.mjs          runs until it is stopped
//   node bot.mjs check    looks only: settings, permissions, and what is online now
//   node bot.mjs test     posts the newest link once, to see it in the channel
import { fileURLToPath } from 'node:url';
import { ConfigError, readConfig, readToken } from './lib/config.mjs';
import { createDiscord } from './lib/discord.mjs';
import { createFeeds } from './lib/feeds.mjs';
import { createLog } from './lib/log.mjs';
import { createSocial } from './lib/social.mjs';
import { openState } from './lib/state.mjs';

const WRONG_SETTINGS = 78; // the systemd unit does not start the bot again after this code
const MESSAGE_CONTENT = (1 << 18) | (1 << 19); // flags of the application: this intent is on
const here = (name) => fileURLToPath(new URL(name, import.meta.url));

const command = process.argv[2] || 'run';
let log = createLog();
try {
  if (!['run', 'check', 'test'].includes(command)) throw new ConfigError('usage: node bot.mjs [check | test]');
  const config = readConfig(process.env.BOT_CONFIG || here('./config.json'));
  const token = readToken();
  log = createLog(token);
  const discord = createDiscord({ token, channelId: config.channelId });
  const feeds = createFeeds(config);
  if (command === 'check') await check(config, discord, feeds);
  else if (command === 'test') await test(discord, feeds);
  else run(config, discord, feeds);
} catch (e) {
  log(`stopped: ${e.message}`);
  process.exitCode = e instanceof ConfigError ? WRONG_SETTINGS : 1;
}

function run(config, discord, feeds) {
  const store = openState(process.env.STATE_DIRECTORY || here('./data'), feeds, log);
  const social = createSocial({ store, feeds, discord, log, everyMinutes: config.everyMinutes });
  let timer = null;
  let working = Promise.resolve();
  const stop = async (text, code) => {
    clearTimeout(timer);
    timer = null;
    await Promise.race([working, new Promise((r) => setTimeout(r, 5_000))]);
    log(`stopped: ${text}`);
    process.exit(code);
  };
  const turn = () => {
    working = social.round().then(
      () => { if (timer) timer = setTimeout(turn, 60_000); },
      (e) => { stop(e.message, e.status === 401 ? WRONG_SETTINGS : 1); },
    );
  };
  process.on('SIGTERM', () => stop('asked to stop', 0));
  process.on('SIGINT', () => stop('asked to stop', 0));
  log(`started: ${feeds.names.join(', ')}, every ${config.everyMinutes} minutes`);
  timer = setTimeout(turn, 0);
}

async function check(config, discord, feeds) {
  const [me, app, rights] = await Promise.all([discord.me(), discord.application(), discord.rights()]);
  log(`bot: ${me.username}, channel: ${config.channelId}`);
  if (rights.admin) log('WARN: the bot holds Administrator. Take it away; until then nothing is posted');
  else if (rights.missing.length) log(`WARN: the bot still needs in the channel: ${rights.missing.join(', ')}`);
  else log('OK: the permissions are right, and the bot is no administrator');
  if (!(app.flags & MESSAGE_CONTENT)) log('WARN: Message Content Intent is off, so a link that somebody pasted by hand is not seen and goes out again');
  for (const kind of feeds.kinds) {
    try {
      const items = await feeds.read(kind);
      log(`${feeds.label(kind)}: ${items.length} online`);
      for (const i of items.slice(0, 5)) log(`  ${new Date(i.at).toISOString().slice(0, 16)}  ${i.link}${i.reply ? '  (a reply or without a topic, never posted)' : ''}`);
    } catch (e) { log(`WARN: ${feeds.label(kind)}: ${e.message}`); }
  }
  log('nothing was changed');
}

async function test(discord, feeds) {
  await discord.mayPost();
  for (const kind of [...feeds.kinds].reverse()) {
    let item;
    try { item = (await feeds.read(kind)).find((i) => !i.reply); } catch (e) { log(`WARN: ${feeds.label(kind)}: ${e.message}`); }
    if (!item) continue;
    if (kind === 'x' && !await feeds.isAuthor(item.id)) throw new Error('X names another author for this post');
    await discord.post(`${feeds.title(kind, item.link)}\n${item.link}`, `test-${item.id}`.slice(0, 25));
    return log(`posted ${item.link}`);
  }
  throw new Error('there is nothing online to post');
}
