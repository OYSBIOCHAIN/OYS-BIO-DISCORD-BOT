// The few calls to Discord: look at one channel, and write in it. The bot opens no gateway, so it is shown as offline.
import { readBody } from './http.mjs';

const API = 'https://discord.com/api/v10';
const USER_AGENT = 'DiscordBot (https://github.com/OYSBIOCHAIN/OYS-BIO-DISCORD-BOT, 1.0.0)';
const ADMINISTRATOR = 1n << 3n;
const NEEDED = { 'View Channel': 1n << 10n, 'Send Messages': 1n << 11n, 'Embed Links': 1n << 14n, 'Read Message History': 1n << 16n };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export class DiscordError extends Error {
  constructor(text, status = 0) { super(`Discord: ${text}`); this.status = status; }
}

// What the bot may do in the channel: @everyone and its roles first, then the channel's own rules for each of them
export function rightsIn({ guildId, memberId, memberRoles, roles, overwrites }) {
  const base = roles.filter((r) => r.id === guildId || memberRoles.includes(r.id)).reduce((n, r) => n | BigInt(r.permissions), 0n);
  if (base & ADMINISTRATOR) return { admin: true, missing: [] };
  let p = base;
  const apply = (test) => {
    const some = overwrites.filter(test);
    const sum = (side) => some.reduce((n, o) => n | BigInt(o[side] || 0), 0n);
    p = (p & ~sum('deny')) | sum('allow');
  };
  apply((o) => o.id === guildId);
  apply((o) => memberRoles.includes(o.id));
  apply((o) => o.id === memberId);
  return { admin: false, missing: Object.keys(NEEDED).filter((name) => !(p & NEEDED[name])) };
}

export function createDiscord({ token, channelId, fetchImpl = fetch, retryMs = 1_000 }) {
  let self = null;

  async function call(method, path, body) {
    for (let n = 1; ; n++) {
      let res;
      let text;
      try {
        res = await fetchImpl(API + path, {
          method, redirect: 'error', signal: AbortSignal.timeout(15_000),
          headers: { authorization: `Bot ${token}`, 'user-agent': USER_AGENT, ...(body ? { 'content-type': 'application/json' } : {}) },
          body: body ? JSON.stringify(body) : undefined,
        });
        text = await readBody(res, 4 * 1024 * 1024);
      } catch (e) {
        if (n === 3) throw new DiscordError(e?.name === 'TimeoutError' ? 'no answer in time' : e?.tooLarge ? e.message : 'no connection');
        await wait(retryMs * n);
        continue;
      }
      let json = null;
      try { json = JSON.parse(text); } catch { /* an error page, handled below */ }
      if (res.ok) return json;
      const pause = res.status === 429 ? Number(json?.retry_after ?? 1) * 1_000 : res.status >= 500 ? retryMs * n : null;
      if (pause === null || n === 3 || !(pause <= 30_000)) throw new DiscordError(`${res.status}${Number.isInteger(json?.code) ? `, code ${json.code}` : ''}`, res.status);
      await wait(pause);
    }
  }
  const me = async () => (self ??= await call('GET', '/users/@me'));

  async function rights() {
    const { id } = await me();
    const channel = await call('GET', `/channels/${channelId}`);
    if (!channel?.guild_id) throw new DiscordError('this is no channel of a server');
    const [roles, member] = await Promise.all([call('GET', `/guilds/${channel.guild_id}/roles`), call('GET', `/guilds/${channel.guild_id}/members/${id}`)]);
    return rightsIn({ guildId: channel.guild_id, memberId: id, memberRoles: member.roles, roles, overwrites: channel.permission_overwrites || [] });
  }
  return {
    me, rights,
    application: () => call('GET', '/applications/@me'),
    // an administrator is refused: a stolen token would then own the whole server
    async mayPost() {
      const { admin, missing } = await rights();
      if (admin) throw new DiscordError('the bot holds Administrator. Take it away; it needs four permissions in one channel only');
      if (missing.length) throw new DiscordError(`the bot still needs in the channel: ${missing.join(', ')}`);
    },
    async latest() {
      const list = await call('GET', `/channels/${channelId}/messages?limit=100`);
      if (!Array.isArray(list)) throw new DiscordError('the channel cannot be read');
      return list;
    },
    // Discord makes one message of two with the same nonce, so a repeated call is safe. Nobody is ever pinged.
    post: (content, nonce) => call('POST', `/channels/${channelId}/messages`, { content, nonce, enforce_nonce: true, allowed_mentions: { parse: [] } }),
  };
}
