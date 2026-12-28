// What the bot has seen and what still waits, in one small file. It holds ids, times and links of public posts, nothing else.
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs';
import path from 'node:path';

const list = (v, test) => (Array.isArray(v) ? v.filter(test) : []);
const isId = (v) => typeof v === 'string' && /^[0-9a-f]{5,19}$/.test(v);

// Only what has the right form is taken over. A source whose account was changed in config.json starts anew.
export function cleanState(s, feeds) {
  const source = (kind) => {
    const old = s?.[kind]?.account === feeds.account(kind) ? s[kind] : null;
    return { account: feeds.account(kind), ready: old?.ready === true, after: Number(old?.after) || 0, seen: list(old?.seen, isId), times: list(old?.times, Number.isFinite) };
  };
  return {
    ...Object.fromEntries(feeds.kinds.map((kind) => [kind, source(kind)])),
    waiting: list(s?.waiting, (w) => feeds.kinds.includes(w?.kind) && s[w.kind]?.account === feeds.account(w.kind) && isId(w.id) && feeds.isLink(w.kind, w.id, w.link))
      .map((w) => ({ kind: w.kind, id: w.id, link: w.link, refused: Number(w.refused) || 0, since: Number(w.since) || 0 })),
  };
}
export function openState(dir, feeds, log = () => {}) {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'state.json');
  let state;
  try { state = cleanState(JSON.parse(readFileSync(file, 'utf8')), feeds); } catch (e) {
    if (e.code !== 'ENOENT') {
      if (!(e instanceof SyntaxError)) throw e;
      renameSync(file, `${file}.damaged`);
      log('the file with the seen posts was damaged; what is online now counts as seen');
    }
    state = cleanState(null, feeds);
  }
  return {
    state,
    save() { // first a whole new file, then its name: a stop at any moment leaves a good one
      const fd = openSync(`${file}.tmp`, 'w', 0o600);
      try { writeSync(fd, JSON.stringify(state)); fsyncSync(fd); } finally { closeSync(fd); }
      renameSync(`${file}.tmp`, file);
    },
  };
}
