// Loaded before bot.mjs in the test of the program: the world of fake.mjs takes the place of fetch.
import { writeFileSync } from 'node:fs';
import { MIN, article, fakeWorld, feed, flake, post, timeline } from './fake.mjs';

const w = fakeWorld();
const now = Date.now();
w.feed = feed(article(1, now - 60 * MIN));
w.x = timeline(post(flake(now - 60 * MIN)));
if (process.env.FAKE_ADMIN) w.roles[1].permissions = '8';
if (process.env.FAKE_401) w.fail = () => ({ status: 401, body: '{}' });
globalThis.fetch = async (...a) => { const r = await w.fetch(...a); writeFileSync(process.env.FAKE_OUT, JSON.stringify({ sent: w.sent(), calls: w.calls })); return r; };
