import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkConfig, readConfig, readToken } from '../lib/config.mjs';
import { createDiscord, rightsIn } from '../lib/discord.mjs';
import { createFeeds, readAuthor, readMedium, readPosts, readReleases } from '../lib/feeds.mjs';
import { createLog } from '../lib/log.mjs';
import { createSocial, isIn } from '../lib/social.mjs';
import { openState } from '../lib/state.mjs';
import { CONFIG, MIN, TOKEN, article, articleLink, fakeWorld, feed, flake, hex, oembed, post, release, timeline } from './fake.mjs';

const X = CONFIG.x;
const onX = (id) => `New on X\nhttps://x.com/yourname/status/${id}`;
const onMedium = (n) => `New article on Medium\n${articleLink(n)}`;
const using = (body, config = CONFIG) => async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'social-'));
  const w = fakeWorld();
  Object.assign(w, { dir, file: path.join(dir, 'state.json'), logs: [], T0: w.now });
  const now = () => w.now;
  const log = (l) => w.logs.push(l);
  // a start of the bot: everything in memory is gone
  w.boot = (c = config) => {
    w.feeds = createFeeds(c, { fetchImpl: w.fetch, now, maxBytes: 100_000 });
    w.store = openState(dir, w.feeds, log);
    w.bot = createSocial({ store: w.store, feeds: w.feeds, discord: createDiscord({ token: TOKEN, channelId: c.channelId, fetchImpl: w.fetch, retryMs: 0 }), log, now });
  };
  w.wait = async (minutes = 60) => { w.now += minutes * MIN; await w.bot.round(); };
  w.feed = feed(article(2, w.T0 - 5 * MIN), article(1, w.T0 - 90 * MIN));
  w.x = timeline(post(flake(w.T0 - 3 * MIN)), post(flake(w.T0 - 99 * MIN)));
  w.boot();
  try { await body(w); } finally { rmSync(dir, { recursive: true, force: true }); }
};

// ---------------------------------------------------------------- reading
test('Medium: only ids, times and checked links come out', () => {
  const T = 1_780_000_000_000;
  const all = readMedium(feed(
    article(1, T, { title: '</title><link>https://evil.example</link> @everyone <!DOCTYPE' }), article(2, T - 1e3, { link: 'https://evil.example/x-' + hex(2) }),
    article(3, T - 2e3, { link: 'https://medium.com/some-journal/a-story-' + hex(3) }), article(4, T - 3e3, { topics: '' }), article(4, T - 3e3), article(5, T, { guid: 'https://evil.example/p/' + hex(5) })));
  assert.deepEqual(all.map((a) => a.link), [articleLink(1), `https://medium.com/p/${hex(2)}`, `https://medium.com/some-journal/a-story-${hex(3)}`, articleLink(4)]);
  assert.deepEqual(all.map((a) => a.reply), [false, false, false, true]);
  assert.deepEqual(readMedium(feed()), []);
  const one = feed(article(1, T));
  for (const bad of ['', '<html></html>', one.slice(0, -20), one.slice(0, 200), '<!DOCTYPE rss [<!ENTITY x SYSTEM "file:///etc/passwd">]>' + one, feed('<item><title>x</title></item>')]) assert.throws(() => readMedium(bad));
  const t = Date.now(); assert.throws(() => readMedium('<rss>' + '<!--'.repeat(200_000))); assert.throws(() => readMedium('<rss>' + '<item><guid'.repeat(150_000) + '</rss>')); assert.ok(Date.now() - t < 2_000);
});
test('X: only the account\'s own originals, and the link is built here', () => {
  const T = 1_780_000_000_000;
  const id = (n) => flake(T - n * MIN);
  const got = readPosts(timeline(post(id(9)), post(id(3)), post(id(3)), post(id(1), { replying_to: { screen_name: 'yourname' } }), post(id(2), { reposted_by: { screen_name: 'yourname' } }),
    post(id(4), { author: { id: '5', screen_name: 'yourname' } }), post(id(5), { author: { id: '4242', screen_name: 'other' } }), post(id(6) + '/../x'), post(Number(id(7))), post(flake(T + 99 * MIN)), null), X, T);
  assert.deepEqual(got.map((p) => p.link), [3, 9].map((n) => `https://x.com/yourname/status/${id(n)}`));
  assert.equal(got[0].at, T - 3 * MIN);
  for (const bad of ['', '{}', 'null', '{"code":500,"results":[]}', timeline(), timeline(post(id(1), { author: {} }))]) assert.throws(() => readPosts(bad, X, T));
  const undecided = post(id(1)); delete undecided.replying_to;
  assert.deepEqual(readPosts(timeline(undecided), X, T), [], 'when it is not said that it is an original, it is none');
});
test('the author in the words of X: ours, another one, or no clear answer', () => {
  assert.equal(readAuthor(oembed('12345', 'YourName'), X, '12345'), true); assert.equal(readAuthor(oembed('12345', 'yourname_'), X, '12345'), false);
  const one = JSON.parse(oembed('12345'));
  for (const bad of ['', '{}', 'null', '<html>', oembed('12346'), JSON.stringify({ ...one, author_url: 'https://x.com/other' }), JSON.stringify({ ...one, author_url: 'https://x.com.evil.example/yourname' })]) assert.throws(() => readAuthor(bad, X, '12345'));
});
test('a link is recognised in every form', () => {
  const id = '2137325594153246782';
  for (const content of [`https://x.com/a/status/${id}?s=20`, `look\nhttps://twitter.com/i/web/status/${id}`, `<https://fxtwitter.com/a/status/${id}>`]) assert.ok(isIn([{ content }], id), content);
  assert.ok(isIn([{ embeds: [{ url: `https://x.com/a/status/${id}` }] }], id)); assert.ok(isIn([{ message_snapshots: [{ message: { content: id } }] }], id));
  assert.ok(!isIn([{ content: `${id}1` }, { content: `1${id}` }, {}, null], id));
});

test('GitHub: only finished releases of this repository, and the link is built here', () => {
  const T = 1_780_000_000_000; const R = 'some-one/tool.js';
  const all = readReleases(JSON.stringify([release(R, 1, 'v1.0.0', T - 9 * MIN), release(R, 2, 'v1.1.0', T), release(R, 3, 'v2', T, { draft: true }), release(R, 4, 'v2', T, { prerelease: true }), release(R, 5, '../../x', T), release(R, 6, '@everyone', T), release(R, 7, 'v3', T + 99 * MIN), release('other/tool', 8, 'v9', T)]), 'Some-One/tool.js', T);
  assert.deepEqual(all.map((r) => r.link), ['v1.1.0', 'v1.0.0'].map((t) => `https://github.com/Some-One/tool.js/releases/tag/${t}`));
  assert.deepEqual(readReleases('[]', R, T), []); for (const bad of ['', '{}', 'null', '{"message":"Not Found"}', JSON.stringify([release('other/tool', 1, 'v1', T)])]) assert.throws(() => readReleases(bad, R, T));
  const mark = `${R}/releases/tag/v1.1.0`; assert.ok(isIn([{ content: `see https://github.com/Some-One/tool.js/releases/tag/v1.1.0.` }], mark)); assert.ok(!isIn([{ content: `https://github.com/${mark}-rc.1 https://github.com/${mark}.1 https://github.com/${mark}1` }], mark));
});

// ---------------------------------------------------------------- posting
test('the first look posts nothing; what is new goes out once, the oldest first, and pings nobody', using(async (w) => {
  await w.wait(0); await w.wait(); assert.deepEqual(w.sent(), []); assert.match(w.logs.join('\n'), /Medium: watched from now on; 2 online[^]*X: watched from now on; 2 online/);
  const id = flake(w.now + MIN);
  w.feed = feed(article(4, w.now + 3 * MIN), article(3, w.now), article(2, w.T0 - 5 * MIN));
  w.x = timeline(post(id), post(flake(w.T0 - 3 * MIN)));
  await w.wait(); assert.deepEqual(w.sent(), [onMedium(3), onMedium(4), onX(id)]);
  for (const p of w.posts) { assert.deepEqual(p.allowed_mentions, { parse: [] }); assert.equal(p.enforce_nonce, true); assert.ok(p.nonce.length <= 25); }
  await w.wait(); w.boot(); await w.wait(); assert.equal(w.posts.length, 3);
}));
test('what appears while the bot is off is posted after the start; replies, older and very old items are not', using(async (w) => {
  await w.wait(0);
  w.feed = feed(article(5, w.T0 + 40 * MIN, { topics: '' }), article(3, w.T0 + 30 * MIN), article(9, w.T0 - 500 * MIN));
  w.boot(); await w.wait(); assert.deepEqual(w.sent(), [onMedium(3)]);
  w.feed = feed(article(6, w.now)); w.x = timeline(post(flake(w.now))); w.boot(); await w.wait(9 * 1440); assert.equal(w.posts.length, 1);
}));
test('a link that somebody pasted by hand is not posted again', using(async (w) => {
  await w.wait(0);
  const id = flake(w.T0 + MIN);
  for (const content of [`https://twitter.com/yourname/status/${id}?s=20`, `https://medium.com/@yourname/other-words-${hex(3)}`]) w.messages.push({ author: { id: '777' }, content });
  w.x = timeline(post(id)); w.feed = feed(article(3, w.T0 + MIN));
  await w.wait(); await w.wait(); assert.deepEqual(w.posts, []); assert.deepEqual(w.store.state.waiting, []);
}));
test('a stop after sending, and an answer that got lost, give no second message; without a place to write nothing is sent', using(async (w) => {
  await w.wait(0);
  w.x = timeline(post(flake(w.T0 + MIN)));
  const save = w.store.save; w.store.save = () => { if (w.posts.length) throw Object.assign(new Error('x'), { code: 'ENOSPC' }); save(); };
  await w.wait(); assert.equal(w.sent().length, 1); assert.match(w.logs.at(-1), /cannot be written \(ENOSPC\)/);
  w.boot(); assert.equal(w.store.state.waiting.length, 1); await w.wait(); assert.equal(w.sent().length, 1); assert.equal(w.store.state.waiting.length, 0);
  w.x = timeline(post(flake(w.now))); w.lost = true; await w.wait(); w.lost = false; for (let n = 0; n < 4; n++) await w.wait(); assert.equal(w.sent().length, 2);
  w.boot(); w.store.save = () => { throw Object.assign(new Error('x'), { code: 'EROFS' }); }; w.x = timeline(post(flake(w.now)));
  for (let n = 0; n < 4; n++) await w.wait(); assert.equal(w.sent().length, 2);
}));
test('a broken or hostile answer cannot fill the channel', using(async (w) => {
  await w.wait(0);
  w.x = timeline(...Array.from({ length: 100 }, (_, n) => post(flake(w.T0 + MIN, n))));
  await w.wait(); assert.equal(w.sent().length, 3, 'three at a time');
  for (let n = 0; n < 12; n++) { w.x = timeline(...Array.from({ length: 50 }, (_, k) => post(flake(w.now, k)))); await w.wait(); }
  assert.equal(w.sent().length, 10, 'ten in 24 hours');
}));
test('one source in trouble: one line in the log, longer pauses, and the other goes on', using(async (w) => {
  await w.wait(0); const lines = w.logs.length;
  w.feed = { status: 503 }; for (let n = 0; n < 4; n++) await w.wait(); assert.deepEqual(w.logs.slice(lines), ['Medium: an error (503)']);
  w.x = timeline(post(flake(w.now))); await w.wait(); assert.equal(w.sent().length, 1);
  w.feed = feed(article(3, w.now)); await w.wait(180); assert.equal(w.sent().length, 2); assert.ok(w.logs.includes('Medium: works again'));
  const answers = [[{ status: 429, headers: { 'retry-after': '7200' } }, /too many requests/], [{ status: 403 }, /refused \(403\)/], ['<html>', /cannot be read/], ['x'.repeat(200_000), /too large/], [{ hang: true }, /no answer in time/]];
  for (const [answer, words] of answers) { w.boot(); w.feed = answer; await w.wait(); assert.match(w.logs.at(-1), words); }
  w.boot(); w.feed = feed(); w.x = { status: 429, headers: { 'retry-after': '18000' } }; await w.wait(); const n = w.asked.filter((h) => h === 'api.fxtwitter.com').length;
  for (let k = 0; k < 4; k++) await w.wait(); assert.equal(w.asked.filter((h) => h === 'api.fxtwitter.com').length, n, 'no question before the time that was named');
}));
test('when one list of FxTwitter fails, the other one is asked', using(async (w) => {
  w.x = { status: 404, body: '{}' }; w.xPlain = timeline(post(flake(w.T0 - MIN))); await w.wait(0); assert.equal(w.store.state.x.ready, true);
}));
test('a post that X names as another account\'s is never posted; one without a clear answer waits, 24 hours at most', using(async (w) => {
  await w.wait(0); const [bad, good] = [flake(w.T0 + MIN), flake(w.T0 + 2 * MIN)];
  w.author = (id) => oembed(id, id === bad ? 'somebody_else' : 'yourname'); w.x = timeline(post(good), post(bad));
  await w.wait(); w.boot(); await w.wait(); assert.deepEqual(w.sent(), [onX(good)]); assert.equal(w.logs.filter((l) => l.includes(bad)).length, 1);
  const late = flake(w.now); w.author = () => ({ status: 503 }); w.x = timeline(post(late)); w.feed = feed(article(3, w.now)); await w.wait(); assert.equal(w.sent().at(-1), onMedium(3), 'the others do not wait');
  w.author = (id) => oembed(id); await w.wait(120); assert.equal(w.sent().at(-1), onX(late));
  const never = flake(w.now); w.author = () => ({ status: 404 }); w.x = timeline(post(never)); for (let n = 0; n < 24; n++) await w.wait(); assert.equal(w.store.state.waiting.length, 1);
  await w.wait(120); assert.deepEqual(w.store.state.waiting, []); assert.ok(!w.sent().some((s) => s.includes(never)));
}));

const REPOS = ['some-one/tool', 'some-one/site'];
test('releases: each repository on its own, what is there at the start is not posted, and a new one goes out once', using(async (w) => {
  w.releases['some-one/tool'] = [release('some-one/tool', 100001, 'v1.0.0', w.T0 - MIN)]; await w.wait(0); await w.wait(); assert.deepEqual(w.sent(), []);
  w.releases['some-one/tool'].unshift(release('some-one/tool', 100002, 'v1.1.0', w.now)); w.releases['some-one/site'] = { status: 404 };
  await w.wait(); w.boot(); await w.wait(); assert.deepEqual(w.sent(), ['New release: tool v1.1.0\nhttps://github.com/some-one/tool/releases/tag/v1.1.0']); assert.ok(w.posts.every((p) => p.nonce.length <= 25)); assert.ok(w.logs.includes('GitHub some-one/site: an error (404)')); assert.deepEqual([...new Set(w.asked)], ['api.github.com']);
  w.messages.unshift({ author: { id: '777' }, content: 'out now https://github.com/some-one/tool/releases/tag/v1.2.0' }); w.releases['some-one/tool'].unshift(release('some-one/tool', 100003, 'v1.2.0', w.now)); await w.wait(); assert.equal(w.posts.length, 1, 'pasted by hand already');
  w.releases['some-one/tool'] = { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(w.now / 1000 + 5 * 3600) } }; const n = w.asked.length; w.releases['some-one/site'] = []; for (let k = 0; k < 4; k++) await w.wait(); assert.ok(w.logs.includes('GitHub some-one/tool: too many requests (403)')); assert.ok(w.asked.length - n <= 5);
}, { ...CONFIG, medium: null, x: null, github: REPOS }));
test('a state file of version 1.0 keeps what it knows when GitHub is added', using(async (w) => {
  await w.wait(0); w.boot({ ...CONFIG, github: REPOS }); assert.equal(w.store.state.medium.ready, true); assert.equal(w.store.state[REPOS[0]].ready, false);
  w.feed = feed(article(3, w.now)); await w.wait(); assert.deepEqual(w.sent(), [onMedium(3)]); w.boot(); assert.deepEqual(Object.keys(w.store.state), ['medium', 'x', 'waiting']);
}));

// ---------------------------------------------------------------- permissions
test('an administrator bot posts nothing, and says why; without Administrator the waiting post goes out', using(async (w) => {
  await w.wait(0); w.x = timeline(post(flake(w.T0 + MIN)));
  for (const permissions of ['8', String(8 + 84992)]) { w.roles[1].permissions = permissions; await w.wait(); }
  assert.deepEqual(w.posts, []); assert.equal(w.logs.filter((l) => /holds Administrator\. Take it away/.test(l)).length, 1);
  w.roles[1].permissions = '84992'; await w.wait(6); assert.equal(w.sent().length, 1);
}));
test('missing permissions are named, and the post waits for them', using(async (w) => {
  await w.wait(0); w.x = timeline(post(flake(w.T0 + MIN))); w.roles[1].permissions = '1024'; await w.wait();
  assert.match(w.logs.at(-1), /still needs in the channel: Send Messages, Embed Links, Read Message History$/);
  w.overwrites = [{ id: '9', type: 1, allow: '84992', deny: '0' }]; await w.wait(6); assert.equal(w.sent().length, 1);
  const base = { guildId: '1', memberId: '9', memberRoles: ['7'], roles: [{ id: '1', permissions: '84992' }, { id: '7', permissions: '0' }, { id: '8', permissions: '8' }] };
  assert.deepEqual(rightsIn({ ...base, overwrites: [] }), { admin: false, missing: [] }, 'a role of somebody else does not count');
  assert.deepEqual(rightsIn({ ...base, overwrites: [{ id: '1', allow: '0', deny: '2048' }] }).missing, ['Send Messages']);
  assert.deepEqual(rightsIn({ ...base, overwrites: [{ id: '1', allow: '0', deny: '2048' }, { id: '7', allow: '2048', deny: '0' }] }).missing, []);
}));
test('Discord refuses one message five times: it is left out; a refused token stops the bot', using(async (w) => {
  await w.wait(0); w.x = timeline(post(flake(w.T0 + MIN))); w.fail = (m) => (m === 'POST' ? { status: 400, body: '{"code":50035}' } : null);
  for (let n = 0; n < 6; n++) await w.wait(); assert.match(w.logs.join('\n'), /Discord: 400, code 50035[^]*refused it five times/); assert.deepEqual(w.store.state.waiting, []);
  w.fail = () => ({ status: 401, body: '{}' }); w.boot(); w.x = timeline(post(flake(w.now))); await assert.rejects(w.wait(), (e) => e.status === 401);
}));

// ---------------------------------------------------------------- files
test('the state file: damaged, changed by hand, or of another account', using(async (w) => {
  await w.wait(0); writeFileSync(w.file, '{"medium":'); w.boot(); assert.ok(existsSync(`${w.file}.damaged`)); assert.equal(w.store.state.medium.ready, false);
  await w.wait(); const good = JSON.parse(readFileSync(w.file, 'utf8'));
  writeFileSync(w.file, JSON.stringify({ ...good, waiting: [{ kind: 'x', id: '12345', link: 'https://evil.example' }, { kind: 'medium', id: hex(1), link: 'https://evil.example/' + hex(1) }, null, { kind: 'x', id: '12345', link: 'https://x.com/yourname/status/12345' }] }));
  w.boot(); assert.equal(w.store.state.waiting.length, 1); assert.equal(w.store.state.x.ready, true);
  w.boot({ ...CONFIG, x: { name: 'other', id: '5' } }); assert.equal(w.store.state.x.ready, false); assert.equal(w.store.state.medium.ready, true); assert.deepEqual(w.store.state.waiting, []);
}));
test('one source alone works, and the other is never asked', using(async (w) => {
  await w.wait(0); w.feed = feed(article(3, w.now)); await w.wait(); assert.deepEqual(w.sent(), [onMedium(3)]); assert.deepEqual([...new Set(w.asked)], ['medium.com']);
}, { ...CONFIG, x: null }));
test('settings: clear refusals, and the example must be filled in first', () => {
  assert.deepEqual(checkConfig({ channelId: CONFIG.channelId, medium: 'some-journal' }), { channelId: CONFIG.channelId, medium: 'some-journal', x: null, github: null, everyMinutes: 60 });
  for (const bad of [null, [], {}, { ...CONFIG, channelId: 5 }, { ...CONFIG, medium: '../x' }, { ...CONFIG, medium: null, x: null }, { ...CONFIG, x: { name: '@a', id: '1' } }, { ...CONFIG, x: { name: 'a' } }, { ...CONFIG, x: { name: 'a', id: 2128134340941172737 } }, { ...CONFIG, github: 'a/b' }, { ...CONFIG, github: [] }, { ...CONFIG, github: ['a'] }, { ...CONFIG, github: ['a/..'] }, { ...CONFIG, github: ['a/b/c'] }, { ...CONFIG, github: ['a/b', 'A/B'] }, { ...CONFIG, everyMinutes: 1 }, { ...CONFIG, token: 'x' }]) assert.throws(() => checkConfig(bad), /config\.json/);
  assert.throws(() => readConfig(fileURLToPath(new URL('../config.example.json', import.meta.url))), /channelId must be/); assert.throws(() => readConfig('none.json'), /cannot be read \(ENOENT\)/);
});
test('the token: from a file only, and never in a message or in the log', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'social-')); const file = path.join(dir, 'discord-token');
  try {
    writeFileSync(file, `${TOKEN}\n`); assert.equal(readToken({ DISCORD_TOKEN_FILE: file }), TOKEN); assert.equal(readToken({ CREDENTIALS_DIRECTORY: dir }), TOKEN);
    writeFileSync(file, 'my-secret-words'); assert.throws(() => readToken({ DISCORD_TOKEN_FILE: file }), (e) => !e.message.includes('secret')); assert.throws(() => readToken({}), /no token file/);
    const lines = []; createLog('short-secret', (l) => lines.push(l))(`a ${TOKEN} b short-secret\nc`); assert.deepEqual(lines, ['a [token] b [token] c']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- the program itself
test('bot.mjs: check looks only, test posts once, run watches, an administrator is refused, a token that Discord refuses stops it', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'social-')); const at = (n) => path.join(dir, n);
  writeFileSync(at('token'), TOKEN); writeFileSync(at('config.json'), JSON.stringify(CONFIG)); mkdirSync(at('state'));
  let n = 0;
  const start = (args, env = {}, until = null) => new Promise((done) => {
    const out = at(`out${n++}`); let text = '';
    const p = spawn(process.execPath, ['--import', new URL('./fake-process.mjs', import.meta.url).href, fileURLToPath(new URL('../bot.mjs', import.meta.url)), ...args], { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, BOT_CONFIG: at('config.json'), DISCORD_TOKEN_FILE: at('token'), STATE_DIRECTORY: at('state'), FAKE_OUT: out, ...env } });
    for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { text += d; if (until?.test(text)) p.kill(); });
    p.on('close', (code) => done({ code, text, ...JSON.parse(existsSync(out) ? readFileSync(out, 'utf8') : '{}') }));
  });
  try {
    const [check, once, admin, adminTest, wrong, usage] = await Promise.all([start(['check']), start(['test']), start(['check'], { FAKE_ADMIN: '1' }), start(['test'], { FAKE_ADMIN: '1' }), start(['check'], { FAKE_401: '1' }), start(['nonsense'])]);
    assert.equal(check.code, 0, check.text); assert.match(check.text, /OK: the permissions are right[^]*Medium: 1 online[^]*X: 1 online[^]*nothing was changed/); assert.ok(check.calls.every((c) => c.startsWith('GET ')));
    assert.equal(once.code, 0, once.text); assert.equal(once.sent.length, 1); assert.match(once.sent[0], /^New on X\nhttps:\/\/x\.com\/yourname\/status\/\d+$/);
    assert.match(admin.text, /WARN: the bot holds Administrator/); assert.equal(adminTest.code, 1); assert.deepEqual(adminTest.sent, []);
    assert.equal(wrong.code, 1); assert.equal(usage.code, 78);
    const run = await start([], {}, /X: watched from now on/);
    assert.match(run.text, /started: Medium @yourname, X @yourname, every 60 minutes/); assert.deepEqual(run.sent, []); assert.ok(existsSync(at('state/state.json')));
    writeFileSync(at('state/state.json'), JSON.stringify({ x: { account: '4242', ready: true, after: 0, seen: [] } }));
    const refused = await start([], { FAKE_401: '1' }); assert.equal(refused.code, 78, refused.text); assert.match(refused.text, /token is not accepted/);
    for (const r of [check, once, admin, wrong, run, refused]) assert.ok(!r.text.includes(TOKEN));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
