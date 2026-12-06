import test from 'node:test';
import assert from 'node:assert/strict';
import { createLeagueGame } from '../netlify/market-league/game.mjs';
import { SESSION_BARS, universe } from '../netlify/market-league/session.mjs';

const minuteMs = 1200;
const startsAt = Date.parse('2026-12-07T15:00:00Z');
const first = '4f720724-ae23-4684-9151-c0f1f8cf5234';
const second = 'b5a05393-71fa-49c4-b643-ef46645ef63b';
const monday = '2026-12-07';
const order = (overrides = {}) => ({ k: 'SPX', sd: 1, q: 1, from: 5, requestId: 'ranked-fill001', ...overrides });

function fixture(start = startsAt) {
  const profiles = new Map([[first, { handle: 'synthetic_player' }], [second, { handle: 'synthetic_second' }]]);
  const sessions = new Map();
  const scores = new Map();
  let time = start;
  const store = {
    async game(actor, action, input) {
      if (action === 'profile') return profiles.get(actor) || null;
      if (action === 'replay') {
        // The database only exposes completed prior-day runs, and only their display handles.
        if (input.day >= new Date(time).toISOString().slice(0, 10)) return null;
        const entry = [...profiles].find(([, p]) => !p.banned && p.handle === input.handle);
        const state = entry && sessions.get(entry[0] + ':' + input.day);
        return state?.status === 'done' ? structuredClone({ ...state, handle: input.handle }) : null;
      }
      const key = actor + ':' + input.day;
      let state = sessions.get(key);
      if (action === 'start' && !state) {
        state = { ...input, status: 'open', served: 0, version: 0, fills: [] };
        sessions.set(key, state);
      }
      if (action === 'session' || action === 'start') return state ? structuredClone(state) : null;
      if (!state || state.status !== 'open' || state.version !== input.version) return false;
      if (action === 'update') {
        state.served = input.served;
        state.fills = structuredClone(input.fills);
        state.version++;
        return true;
      }
      if (action === 'finish') {
        state.status = 'done';
        state.points = input.points;
        scores.set(key, { ret: input.ret, points: input.points, fills: structuredClone(state.fills) });
        return true;
      }
      throw new Error('Unexpected game operation: ' + action);
    },
  };
  const game = createLeagueGame({ store, now: () => time, seedSecret: 'synthetic-fixture-private-seed-only-2026' });
  return { game, setTime: value => { time = value; }, profiles, sessions, scores };
}

test('ranked game opens once on a New York weekday and shares only the news schedule initially', async () => {
  const f = fixture();
  assert.deepEqual(await f.game('start', {}), { error: 'signin' });
  assert.deepEqual(await f.game('start', {}, 'fixture-without-profile'), { error: 'name' });
  const created = await f.game('start', {}, first);
  const duplicate = await f.game('start', {}, first);
  const other = await f.game('start', {}, second);
  assert.deepEqual(created, duplicate);
  assert.equal(created.day, monday);
  assert.equal(created.dt, minuteMs);
  assert.equal(created.served, 0);
  assert.deepEqual(created.fills, []);
  assert.deepEqual(created.cal, other.cal);
  assert.ok(created.cal.every(event => event.act === null));
  assert.ok(!('seedPath' in created) && !('seedRegime' in created));
  const a = await f.game('bars', { from: 0 }, first);
  const b = await f.game('bars', { from: 0 }, second);
  assert.notDeepEqual(a.bars, b.bars);
  f.profiles.get(second).banned = true;
  assert.deepEqual(await f.game('start', {}, second), { error: 'banned' });
  const weekend = fixture(Date.parse('2026-12-06T19:00:00Z'));
  assert.deepEqual(await weekend.game('start', {}, first), { error: 'closed' });
});

test('elapsed time and existing deliveries control bars and only in-window news is revealed', async () => {
  const { game, setTime } = fixture();
  await game('start', {}, first);
  assert.deepEqual(await game('bars', { from: 20 }, first), { error: 'bad_request' });
  assert.deepEqual(await game('bars', { from: 2 }, first), { error: 'bad_request' });
  const one = await game('bars', { from: 0 }, first);
  assert.equal(one.bars.length, 5);
  assert.equal(one.bars[0].length, universe.length);
  for (const row of one.bars) {
    for (const [open, high, low, close, volume] of row) {
      assert.ok(high >= Math.max(open, close) && low <= Math.min(open, close) && low > 0 && volume > 0);
    }
  }
  assert.deepEqual(await game('bars', { from: 0 }, first), one);
  assert.deepEqual(await game('bars', { from: 5 }, first), { from: 5, bars: [], news: [], wait: 6_000 });
  setTime(startsAt + 6_000);
  assert.equal((await game('bars', { from: 5 }, first)).bars.length, 5);
  setTime(startsAt + 60_000);
  const batched = await game('bars', { from: 10 }, first);
  assert.equal(batched.bars.length, 25);
  assert.ok(batched.news.every(event => event.m >= 10 && event.m < 35));
  assert.equal(batched.wait, 120);
});

test('orders use authoritative next opens, preserve receipts under concurrency and enforce buying power', async () => {
  const { game, sessions, setTime } = fixture();
  await game('start', {}, first);
  assert.deepEqual(await game('order', order(), first), { error: 'stale' });
  await game('bars', { from: 0 }, first);
  assert.deepEqual(await game('order', order({ q: 1_000 }), first), { error: 'power' });
  const [a, b] = await Promise.all([game('order', order(), first), game('order', order(), first)]);
  assert.deepEqual(a, b);
  assert.equal(a.bar, 5);
  assert.equal(sessions.get(first + ':' + monday).fills.length, 1);
  assert.deepEqual(await game('order', order({ q: 2 }), first), { error: 'bad_request' });
  setTime(startsAt + 6_000);
  const next = await game('bars', { from: 5 }, first);
  assert.equal(a.price, next.bars[0][0][0]);
  assert.deepEqual(await game('order', order({ requestId: 'ranked-fill002' }), first), { error: 'stale' });
  const close = await game('order', order({ requestId: 'ranked-fill003', sd: -1, from: 10 }), first);
  assert.equal(close.ok, true);
  assert.equal((await game('start', {}, first)).fills.length, 2);
});

test('score publication is idempotent, stays private until next day, and replay has no storage credentials or receipts', async () => {
  const { game, setTime, scores } = fixture();
  await game('start', {}, first);
  await game('bars', { from: 0 }, first);
  const submitted = await game('order', order(), first);
  assert.equal(submitted.ok, true);
  assert.deepEqual(await game('finish', {}, first), { error: 'early' });
  assert.deepEqual(await game('replay', { day: monday, handle: 'synthetic_player' }), { error: 'early' });
  setTime(startsAt + SESSION_BARS * minuteMs);
  let from = 5;
  while (from < SESSION_BARS) {
    const batch = await game('bars', { from }, first);
    assert.ok(batch.bars.length >= 5);
    from += batch.bars.length;
  }
  const result = await Promise.all([game('finish', {}, first), game('finish', {}, first)]);
  assert.deepEqual(result[0], result[1]);
  assert.ok(result[0].ok && Number.isFinite(result[0].points));
  assert.equal(scores.size, 1);
  assert.deepEqual(await game('start', {}, first), { error: 'played' });
  setTime(startsAt + 86_400_000);
  const replay = await game('replay', { day: monday, handle: 'synthetic_player' });
  assert.equal(replay.n, SESSION_BARS);
  assert.equal(Object.keys(replay.bars).length, universe.length);
  assert.equal(replay.bars.SPX[5][0], submitted.price);
  assert.equal(replay.points, result[0].points);
  assert.ok(!JSON.stringify(replay).includes('ranked-fill001'));
  assert.ok(!JSON.stringify(replay).includes(first));
  assert.ok(!('seedPath' in replay) && !('seedRegime' in replay));
});

test('a session can keep its New York day while finishing shortly after midnight', async () => {
  const boundary = Date.parse('2026-12-08T04:59:00Z');
  const { game, setTime } = fixture(boundary);
  assert.equal((await game('start', {}, first)).day, monday);
  setTime(boundary + 60_000);
  assert.equal((await game('bars', { day: monday, from: 0 }, first)).bars.length, 25);
  setTime(boundary + 16 * 60_000);
  assert.deepEqual(await game('bars', { day: monday, from: 0 }, first), { error: 'closed' });
});
