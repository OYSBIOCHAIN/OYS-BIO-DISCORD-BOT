// Settings come from config.json, the token from a file of its own. No message repeats what is in the token file.
import { readFileSync } from 'node:fs';
import path from 'node:path';

export class ConfigError extends Error {}
const must = (ok, text) => { if (!ok) throw new ConfigError(text); };

export function checkConfig(c) {
  must(c && typeof c === 'object' && !Array.isArray(c), 'config.json must hold one object');
  for (const key of Object.keys(c)) must(['channelId', 'medium', 'x', 'github', 'everyMinutes'].includes(key), `config.json: unknown setting "${key.slice(0, 40)}"`);
  const { channelId, medium = null, x = null, github = null, everyMinutes = 60 } = c;
  must(typeof channelId === 'string' && /^[1-9]\d{14,21}$/.test(channelId), 'config.json: channelId must be the id of a channel, in quotes');
  must(medium === null || (typeof medium === 'string' && /^@?[\w.-]{1,80}$/.test(medium)), 'config.json: medium must be "@name", the name of a publication, or null');
  if (x !== null) {
    must(typeof x === 'object' && typeof x.name === 'string' && /^\w{1,15}$/.test(x.name), 'config.json: x.name must be the name of the account, without @');
    must(typeof x.id === 'string' && /^[1-9]\d{0,18}$/.test(x.id), 'config.json: x.id must be the number of the account, in quotes (see README)');
  }
  if (github !== null) {
    must(Array.isArray(github) && github.length >= 1 && github.length <= 10 && github.every((r) => typeof r === 'string' && /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/(?!\.{1,2}$)[\w.-]{1,100}$/.test(r)), 'config.json: github must be a list of 1 to 10 public repositories like "owner/name", or null');
    must(new Set(github.map((r) => r.toLowerCase())).size === github.length, 'config.json: github names a repository twice');
  }
  must(medium !== null || x !== null || github !== null, 'config.json: set medium, x or github');
  must(Number.isInteger(everyMinutes) && everyMinutes >= 15 && everyMinutes <= 1440, 'config.json: everyMinutes must be a whole number from 15 to 1440');
  return { channelId, medium, x: x && { name: x.name, id: x.id }, github, everyMinutes };
}

export function readConfig(file) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch (e) { throw new ConfigError(`${path.basename(file)} cannot be read (${e.code || 'error'}); copy config.example.json and fill it in`); }
  let json;
  try { json = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new ConfigError(`${path.basename(file)} is not valid JSON`); }
  return checkConfig(json);
}

export function readToken(env = process.env) {
  const file = env.CREDENTIALS_DIRECTORY ? path.join(env.CREDENTIALS_DIRECTORY, 'discord-token') : env.DISCORD_TOKEN_FILE;
  must(file, 'no token file: set DISCORD_TOKEN_FILE to its path');
  let token;
  try { token = readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim(); } catch (e) { throw new ConfigError(`the token file cannot be read (${e.code || 'error'})`); }
  must(token.length <= 200 && /^[\w-]{18,}\.[\w-]{4,}\.[\w-]{20,}$/.test(token), 'the token file does not hold one Discord bot token');
  return token;
}
