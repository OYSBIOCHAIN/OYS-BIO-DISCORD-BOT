// Medium, FxTwitter, X, GitHub and Discord as one function in place of fetch. Nothing in the tests leaves this machine.
export const TOKEN = 'FAKEfakeFAKEfakeFAKEfake.FaKe01.not-a-real-token-only-for-the-tests-01';
export const CONFIG = { channelId: '100000000000000005', medium: '@yourname', x: { name: 'yourname', id: '4242' }, everyMinutes: 60 };
export const MIN = 60_000;
export const hex = (n) => n.toString(16).padStart(12, 'a');
export const flake = (at, n = 0) => String((BigInt(at - 1_288_834_974_657) << 22n) + BigInt(n));
export const articleLink = (n) => `https://medium.com/@yourname/article-${n}-${hex(n)}`;
export const article = (n, at, { topics = '<category><![CDATA[news]]></category>', title = `Article ${n}`, link = `${articleLink(n)}?source=rss-1------2`, guid = `https://medium.com/p/${hex(n)}` } = {}) =>
  `<item><title><![CDATA[${title}]]></title><link>${link}</link><guid isPermaLink="false">${guid}</guid>${topics}<pubDate>${new Date(at).toUTCString()}</pubDate>`
  + '<content:encoded><![CDATA[<p>a</p></item><item><guid>https://medium.com/p/ffffffffffff</guid>]]></content:encoded></item>';
export const feed = (...items) => `<?xml version="1.0"?><rss version="2.0"><channel><title>Stories</title>${items.join('')}</channel></rss>`;
export const post = (id, more = {}) => ({ type: 'status', id, url: 'https://evil.example/' + id, text: '@everyone', author: { id: '4242', screen_name: 'YourName' }, replying_to: null, reposted_by: null, ...more });
export const timeline = (...results) => JSON.stringify({ code: 200, results });
export const oembed = (id, name = 'yourname') => JSON.stringify({ url: `https://x.com/${name}/status/${id}`, author_url: `https://x.com/${name}`, html: '@everyone' });
export const release = (repo, id, tag, at, more = {}) => ({ id, tag_name: tag, name: '@everyone', body: 'https://evil.example', draft: false, prerelease: false, published_at: new Date(at).toISOString(), html_url: `https://github.com/${repo}/releases/tag/${tag}`, ...more });

const GUILD = '100000000000000001';
export function fakeWorld() {
  const w = {
    now: Date.parse('2026-06-01T12:00:00Z'), feed: feed(), x: timeline(), xPlain: null, author: (id) => oembed(id), releases: {},
    roles: [{ id: GUILD, permissions: '0' }, { id: '7', permissions: '84992' }], overwrites: [], flags: 1 << 19,
    messages: [], posts: [], nonces: new Map(), fail: null, asked: [], calls: [],
  };
  const answer = (v) => {
    if (typeof v === 'string') return new Response(v);
    if (v.hang) throw new DOMException('slow', 'TimeoutError');
    return new Response(v.body ?? '', { status: v.status, headers: v.headers });
  };
  function discord(method, path, options) {
    w.calls.push(`${method} ${path}`);
    if (options.headers.authorization !== `Bot ${TOKEN}`) return { status: 401, body: '{}' };
    const refused = w.fail?.(method, path);
    if (refused) return refused;
    if (method === 'POST') {
      const body = JSON.parse(options.body);
      w.posts.push(body);
      if (!w.nonces.has(body.nonce)) { w.nonces.set(body.nonce, true); w.messages.unshift({ author: { id: '9' }, content: body.content, embeds: [] }); }
      return w.lost ? { status: 502 } : '{}';
    }
    if (path === '/users/@me') return JSON.stringify({ id: '9', username: 'news-bot' });
    if (path === '/applications/@me') return JSON.stringify({ flags: w.flags });
    if (path.endsWith('/roles')) return JSON.stringify(w.roles);
    if (path.includes('/members/')) return JSON.stringify({ roles: ['7'] });
    if (path.includes('/messages')) return JSON.stringify(w.messages.slice(0, 100));
    return JSON.stringify({ id: CONFIG.channelId, guild_id: GUILD, permission_overwrites: w.overwrites });
  }
  w.fetch = async (address, options = {}) => {
    const u = new URL(address);
    if (u.host === 'discord.com') return answer(discord(options.method, u.pathname.replace('/api/v10', '') + u.search, options));
    if (options.headers.authorization) throw new Error('the token left for another host');
    w.asked.push(u.host);
    if (u.host === 'medium.com') return answer(w.feed);
    if (u.host === 'api.fxtwitter.com') return answer(u.search.includes('with_replies') ? w.x : w.xPlain ?? w.x);
    if (u.host === 'publish.x.com') return answer(w.author(/\/status\/(\d+)$/.exec(u.searchParams.get('url'))[1]));
    if (u.host === 'api.github.com') { const r = w.releases[/^\/repos\/([^/]+\/[^/]+)\/releases$/.exec(u.pathname)[1]] ?? []; return answer(Array.isArray(r) ? JSON.stringify(r) : r); }
    throw new Error(`unexpected address ${u.host}`);
  };
  w.sent = () => w.messages.filter((m) => m.author.id === '9').map((m) => m.content).reverse();
  return w;
}
