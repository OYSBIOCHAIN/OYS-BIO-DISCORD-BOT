// Reads Medium (RSS), FxTwitter (the list of posts on X), X itself (who wrote a post) and GitHub (releases). Everything in the answers is
// untrusted: only ids, times, version tags and links that this file builds or checks come out, never a title or another text.
import { readBody } from './http.mjs';

const USER_AGENT = 'OysBioSocialBot/1.0 (+https://github.com/OYSBIOCHAIN/OYS-BIO-DISCORD-BOT)';
const MEDIUM_LINK = /^https:\/\/medium\.com\/(?:p\/|@?[\w.-]{1,80}\/(?:[\w%.~-]{1,400}-)?)[0-9a-f]{8,16}$/;
const POST_ID = /^\d{5,19}$/;
const MINUTE = 60_000;

export class FeedError extends Error {
  constructor(text, retryMs = 0) { super(text); this.retryMs = retryMs; }
}
const unreadable = () => new FeedError('the answer cannot be read');

// ---------------------------------------------------------------- Medium
const ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
const PLAIN = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

// CDATA becomes escaped text and comments go, so that a tag inside an article is never taken for a tag of the feed
function flatten(xml) {
  const parts = [];
  let at = 0;
  for (;;) {
    const from = xml.indexOf('<!', at);
    if (from < 0) return parts.concat(xml.slice(at)).join('');
    const [open, close] = xml.startsWith('<![CDATA[', from) ? ['<![CDATA[', ']]>'] : xml.startsWith('<!--', from) ? ['<!--', '-->'] : [];
    const to = open ? xml.indexOf(close, from + open.length) : -1;
    if (to < 0) throw unreadable(); // cut off, or a DOCTYPE with entities: a feed needs neither
    parts.push(xml.slice(at, from));
    if (close === ']]>') parts.push(xml.slice(from + open.length, to).replace(/[&<>]/g, (c) => ESCAPE[c]));
    at = to + close.length;
  }
}
function field(item, name) {
  const from = item.search(new RegExp(`<${name}[\\s>]`));
  const start = from < 0 ? 0 : item.indexOf('>', from) + 1;
  const end = start ? item.indexOf(`</${name}>`, start) : -1;
  return end < 0 ? '' : item.slice(start, end).replace(/&(amp|lt|gt|quot|apos);/g, (_, n) => PLAIN[n]).trim();
}
// The articles, newest first: { id, at, link, reply }. Medium lists answers to other people's stories in the same feed; they are
// the entries without a topic.
export function readMedium(text) {
  const xml = flatten(text);
  if (!/<rss[\s>]/.test(xml.slice(0, 1_000)) || !xml.trimEnd().endsWith('</rss>')) throw unreadable();
  const entries = xml.split('<item>').slice(1, 101).map((x) => x.slice(0, Math.max(0, x.indexOf('</item>'))));
  const found = new Map();
  for (const item of entries) {
    const id = /^https:\/\/medium\.com\/p\/([0-9a-f]{8,16})$/.exec(field(item, 'guid'))?.[1];
    const at = Date.parse(field(item, 'pubDate'));
    if (!id || !Number.isFinite(at) || found.has(id)) continue;
    const link = field(item, 'link').split(/[?#]/)[0];
    found.set(id, { id, at, link: MEDIUM_LINK.test(link) && link.endsWith(id) ? link : `https://medium.com/p/${id}`, reply: !/<category[\s>]/.test(item) });
  }
  if (entries.length && !found.size) throw unreadable();
  return [...found.values()].sort((a, b) => b.at - a.at);
}

// ---------------------------------------------------------------- X
export const postLink = (name, id) => `https://x.com/${name}/status/${id}`;
const parse = (text) => { try { return JSON.parse(text); } catch { throw unreadable(); } };

// The account's own posts, newest first: { id, at, link }. No replies, no reposts, nothing of another author, nothing from the
// future. The account is known by its number, which stays when a name is given to somebody else.
export function readPosts(text, x, now) {
  const json = parse(text);
  if (json?.code !== 200 || !Array.isArray(json.results)) throw unreadable();
  const own = json.results.slice(0, 100).filter((p) => p?.type === 'status' && typeof p.id === 'string' && POST_ID.test(p.id)
    && p.author?.id === x.id && String(p.author.screen_name).toLowerCase() === x.name.toLowerCase());
  if (!own.length) throw unreadable();
  const ids = new Set(own.filter((p) => p.replying_to === null && p.reposted_by === null).map((p) => p.id));
  return [...ids]
    .map((id) => ({ id, at: Number(BigInt(id) >> 22n) + 1_288_834_974_657, link: postLink(x.name, id) })) // an id holds its time
    .filter((p) => p.at < now + 10 * MINUTE)
    .sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? 1 : -1));
}
// Who wrote a post, in the words of X. true: this account; false: clearly another one; an unclear answer throws.
export function readAuthor(text, x, id) {
  const json = parse(text);
  const post = /^https:\/\/(?:x|twitter)\.com\/(\w{1,15})\/status\/(\d{1,19})$/.exec(json?.url);
  const author = /^https:\/\/(?:x|twitter)\.com\/(\w{1,15})$/.exec(json?.author_url);
  if (!post || !author || post[2] !== id || post[1].toLowerCase() !== author[1].toLowerCase()) throw unreadable();
  return author[1].toLowerCase() === x.name.toLowerCase();
}

// ---------------------------------------------------------------- GitHub
const TAG = /^[\w+-][\w.+-]{0,59}$/;
const releaseLink = (repo, tag) => `https://github.com/${repo}/releases/tag/${tag}`;
// The finished releases of a repository, newest first: { id, at, link }. No drafts, no pre-releases, nothing from the future.
export function readReleases(text, repo, now) {
  const json = parse(text);
  if (!Array.isArray(json)) throw unreadable();
  const own = json.slice(0, 100).filter((r) => String(r?.html_url).toLowerCase().startsWith(`https://github.com/${repo}/releases/`.toLowerCase()));
  if (json.length && !own.length) throw unreadable();
  return own
    .filter((r) => r.draft === false && r.prerelease === false && Number.isSafeInteger(r.id) && TAG.test(r.tag_name))
    .map((r) => ({ id: String(r.id), at: Date.parse(r.published_at), link: releaseLink(repo, r.tag_name) }))
    .filter((r) => Number.isFinite(r.at) && r.at < now + 10 * MINUTE)
    .sort((a, b) => b.at - a.at);
}

// ---------------------------------------------------------------- the questions
// A source is "medium", "x", or the name of a repository like "owner/name".
export function createFeeds({ medium, x, github = null }, { fetchImpl = fetch, now = Date.now, timeoutMs = 15_000, maxBytes = 2 * 1024 * 1024 } = {}) {
  async function ask(url, accept) {
    let res;
    try {
      res = await fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': USER_AGENT, accept } });
      if (res.ok) return await readBody(res, maxBytes);
    } catch (e) { throw new FeedError(e?.tooLarge ? e.message : e?.name === 'TimeoutError' ? 'no answer in time' : 'no connection'); }
    res.body?.cancel().catch(() => {});
    if (res.headers.get('x-ratelimit-remaining') === '0') throw new FeedError(`too many requests (${res.status})`, Math.max(MINUTE, Number(res.headers.get('x-ratelimit-reset')) * 1_000 - now() || 0));
    if ([401, 403, 451].includes(res.status)) throw new FeedError(`access is refused (${res.status})`, 360 * MINUTE);
    if (res.status === 429) throw new FeedError('too many requests (429)', Math.max(MINUTE, Number(res.headers.get('retry-after')) * 1_000 || 0));
    throw new FeedError(`an error (${res.status})`);
  }
  const posts = async (query) => readPosts(await ask(`https://api.fxtwitter.com/2/profile/${x.name}/statuses?count=20${query}`, 'application/json'), x, now());
  const read = {
    medium: async () => readMedium(await ask(`https://medium.com/feed/${medium}`, 'application/rss+xml, text/xml')),
    // FxTwitter has two lists of the same posts, and one may fail while the other works
    x: async () => { try { return await posts('&with_replies=1'); } catch (e) { if (e.retryMs) throw e; return posts(''); } },
  };
  const release = async (repo) => readReleases(await ask(`https://api.github.com/repos/${repo}/releases?per_page=10`, 'application/vnd.github+json'), repo, now());
  const isRepo = (kind) => kind.includes('/');
  const tagOf = (kind, link) => { const start = releaseLink(kind, ''); const tag = link.startsWith(start) ? link.slice(start.length) : ''; return TAG.test(tag) ? tag : null; };
  const kinds = [...(github || []), ...(medium ? ['medium'] : []), ...(x ? ['x'] : [])];
  return {
    kinds,
    names: kinds.map((k) => (isRepo(k) ? `GitHub ${k}` : k === 'medium' ? `Medium ${medium}` : `X @${x.name}`)),
    account: (kind) => (isRepo(kind) ? kind : kind === 'medium' ? medium : x?.id) ?? null,
    label: (kind) => (isRepo(kind) ? `GitHub ${kind}` : kind === 'medium' ? 'Medium' : 'X'),
    title: (kind, link) => (isRepo(kind) ? `New release: ${kind.split('/')[1]} ${tagOf(kind, link)}` : kind === 'medium' ? 'New article on Medium' : 'New on X'),
    // the part that every form of the link has
    mark: (kind, id, link) => (isRepo(kind) ? link.slice('https://github.com/'.length) : id),
    read: (kind) => (isRepo(kind) ? release(kind) : read[kind]()),
    isAuthor: async (id) => readAuthor(await ask(`https://publish.x.com/oembed?${new URLSearchParams({ url: postLink(x.name, id), omit_script: '1', dnt: '1' })}`, 'application/json'), x, id),
    isLink: (kind, id, link) => typeof link === 'string' && (isRepo(kind) ? tagOf(kind, link) !== null : kind === 'medium' ? MEDIUM_LINK.test(link) && link.endsWith(id) : Boolean(x) && POST_ID.test(id) && link === postLink(x.name, id)),
  };
}
