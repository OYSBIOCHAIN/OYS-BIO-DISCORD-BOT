// Finds what is new and posts it: one line and the bare link, from which Discord makes the preview. What is online at the first look
// counts as seen. An item is written down before it is sent, and before sending the bot looks in the channel: so a stop at any
// moment, or a link that somebody pasted by hand, gives no second post.
import { DiscordError } from './discord.mjs';
import { FeedError } from './feeds.mjs';

const MINUTE = 60_000;
const DAY = 1_440 * MINUTE;
const RULES = {
  perRound: 3, perDay: 10, // for each source; a broken answer cannot fill the channel
  maxAgeMs: 7 * DAY, // older items are only remembered
  unknownMs: DAY, // so long X is asked who wrote a post, then it is left out
};

// Is this article, post or release in one of the messages? `mark` is the part that every form of its link has.
export function isIn(messages, mark) {
  const re = new RegExp(`(?:^|[^0-9A-Za-z])${mark.replace(/[.+-]/g, '\\$&')}(?![0-9A-Za-z]|[.+-][0-9A-Za-z])`, 'i');
  const texts = (m) => [m?.content, ...(m?.embeds || []).map((e) => e?.url), ...(m?.message_snapshots || []).flatMap((s) => texts(s?.message))];
  return messages.some((m) => texts(m).some((t) => typeof t === 'string' && re.test(t)));
}

export function createSocial({ store, feeds, discord, log, everyMinutes = 60, now = Date.now, rules = {} }) {
  const R = { ...RULES, ...rules };
  const { state } = store;
  const lanes = {}; // for each source and for the channel: when to look again, failures in a row, the trouble that was logged
  for (const name of [...feeds.kinds, 'send']) lanes[name] = { next: 0, failed: 0, told: null };
  const authors = new Map(); // id of a waiting post -> { ours } or { fails, next } while X gives no answer
  let unsaved = false;
  const save = () => { unsaved = true; store.save(); unsaved = false; };

  // one line in the log for each trouble, longer pauses while it lasts, and the other sources go on
  async function step(name, everyMs, work) {
    const lane = lanes[name];
    const label = name === 'send' ? 'channel' : feeds.label(name);
    if (now() < lane.next) return;
    try {
      await work();
      lane.failed = 0;
      lane.next = now() + everyMs;
      if (lane.told) { lane.told = null; log(`${label}: works again`); }
    } catch (e) {
      if (e?.status === 401) throw new DiscordError('the token is not accepted. Put the current one in the token file', 401);
      const known = e instanceof FeedError || e instanceof DiscordError;
      const text = known ? e.message : e?.code ? `the state file cannot be written (${e.code})` : `internal ${e?.name}`;
      const pause = Math.min(Math.max(everyMs, 120 * MINUTE), Math.max(everyMs, 5 * MINUTE) * 2 ** lane.failed);
      lane.failed = Math.min(lane.failed + 1, 10);
      // the channel is tried again soon: it opens the moment somebody gives the bot its permissions
      lane.next = now() + (name === 'send' ? 5 * MINUTE : Math.max(e?.retryMs || 0, pause));
      if (lane.told !== text) { lane.told = text; log(`${label}: ${text}`); }
    }
  }

  async function look(kind) {
    const s = state[kind];
    const items = await feeds.read(kind);
    if (!s.ready) {
      Object.assign(s, { ready: true, after: items.length ? Math.max(...items.map((i) => i.at)) : now(), seen: items.map((i) => i.id) });
      save();
      log(`${feeds.label(kind)}: watched from now on; ${items.length} online already, not posted`);
      return;
    }
    // an older item that comes into view, because another one was deleted, is not new
    const fresh = items.filter((i) => !i.reply && i.at > s.after && !s.seen.includes(i.id));
    if (!fresh.length) return;
    for (const { id, at, link } of fresh.sort((a, b) => a.at - b.at)) {
      s.times = s.times.filter((t) => t <= now() && now() - t < DAY);
      if (now() - at > R.maxAgeMs || s.times.length >= R.perDay) continue;
      s.times.push(now());
      state.waiting.push({ kind, id, link, refused: 0, since: now() });
      lanes.send.next = 0;
    }
    s.seen = [...s.seen, ...fresh.map((i) => i.id)].slice(-500);
    save();
  }

  const leave = (w) => { state.waiting = state.waiting.filter((x) => x !== w); authors.delete(w.id); save(); };

  // The list of posts comes from a third party, so X itself is asked who wrote a post before its link goes out.
  // 'yes'; 'no' = left out for good; 'later' = X gave no clear answer yet, and the others do not wait for it.
  async function confirmed(w) {
    const known = authors.get(w.id) || { fails: 0, next: 0 };
    if (known.ours) return 'yes';
    if (now() >= known.next) {
      try {
        if (await feeds.isAuthor(w.id)) { authors.set(w.id, { ours: true }); return 'yes'; }
        log(`${w.link} is left out: X names another author`);
        return 'no';
      } catch (e) {
        if (!(e instanceof FeedError)) throw e;
        if (!known.fails) log(`${w.link} waits: X does not say who wrote it (${e.message})`);
        authors.set(w.id, { fails: known.fails + 1, next: now() + Math.max(e.retryMs, Math.min(60, 5 * 2 ** Math.min(known.fails, 5)) * MINUTE) });
      }
    }
    if (now() - w.since < R.unknownMs) return 'later';
    log(`${w.link} is left out: X did not say who wrote it in 24 hours`);
    return 'no';
  }

  async function send() {
    if (unsaved) save(); // nothing is sent before it is written down
    if (!state.waiting.length) return;
    await discord.mayPost();
    const messages = await discord.latest();
    let left = R.perRound;
    for (const w of [...state.waiting]) {
      if (!left) break;
      if (!isIn(messages, feeds.mark(w.kind, w.id, w.link))) {
        const may = w.kind === 'x' ? await confirmed(w) : 'yes';
        if (may === 'later') continue;
        if (may === 'yes') {
          left--;
          try {
            await discord.post(`${feeds.title(w.kind, w.link)}\n${w.link}`, `${w.kind.includes('/') ? 'release' : w.kind[0]}-${w.id}`.slice(0, 25));
            log(`posted ${w.link}`);
          } catch (e) {
            if (e?.status !== 400) throw e;
            if (++w.refused < 5) { save(); throw e; }
            log(`${w.link} is left out: Discord refused it five times`);
          }
        }
      }
      leave(w);
    }
  }

  return {
    async round() {
      for (const kind of feeds.kinds) await step(kind, everyMinutes * MINUTE, () => look(kind));
      await step('send', state.waiting.length ? 5 * MINUTE : 0, send);
    },
  };
}
