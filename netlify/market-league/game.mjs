import { createHmac } from 'node:crypto';
import { createCalendar, generateSession, SESSION_BARS, universe } from './session.mjs';

const CHUNK = 5;
const MINUTE_MS = 1200;
const CHUNK_MS = CHUNK * MINUTE_MS;
const SESSION_MS = SESSION_BARS * MINUTE_MS;
const START_CASH = 100_000;
const MAX_GROSS = 2 * START_CASH;
const MAX_FILLS = 512;
const PRICE_FEE = .0002;
const STATE_RETRIES = 4;
const CACHE_SIZE = 8;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const handlePattern = /^[A-Za-z0-9_.]{3,20}$/;
const requestPattern = /^[A-Za-z0-9_-]{8,80}$/;
const seedPattern = /^[a-f0-9]{64}$/;
const symbols = new Set(universe.map(asset => asset.symbol));
const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
});

function validDay(day) {
  if (typeof day !== 'string' || !datePattern.test(day)) return false;
  const milliseconds = Date.parse(day + 'T12:00:00Z');
  return Number.isFinite(milliseconds) && new Date(milliseconds).toISOString().slice(0, 10) === day;
}

function weekday(day) {
  const weekday = new Date(day + 'T12:00:00Z').getUTCDay();
  return weekday >= 1 && weekday <= 5;
}

function playDay(value, time) {
  const today = dayFormatter.format(time);
  if (value === undefined || value === today) return today;
  // Allow a session already in progress to finish across the New York day boundary.
  if (validDay(value) && value === dayFormatter.format(time - 15 * 60_000)) return value;
  return null;
}

function eligibleBars(startedAt, time) {
  return Math.min(SESSION_BARS, CHUNK * (1 + Math.floor(Math.max(0, time - startedAt) / CHUNK_MS)));
}

function toFill({ k, sd, q, price, bar }) {
  return { k, sd, q, price, bar };
}

function fee(quantity, price) {
  return Math.max(1, Math.abs(quantity) * price * PRICE_FEE);
}

function accountFrom(fills) {
  let cash = START_CASH;
  const positions = new Map();
  for (const fill of fills) {
    const quantity = fill.sd * fill.q;
    const remaining = (positions.get(fill.k) || 0) + quantity;
    cash -= quantity * fill.price + fee(quantity, fill.price);
    if (remaining) positions.set(fill.k, remaining);
    else positions.delete(fill.k);
  }
  return { cash, positions };
}

function canFill(market, fills, order) {
  const { cash, positions } = accountFrom(fills);
  let equity = cash;
  let gross = 0;
  for (const [symbol, quantity] of positions) {
    const price = market[symbol][order.bar][0];
    equity += quantity * price;
    gross += Math.abs(quantity) * price;
  }
  const previous = positions.get(order.k) || 0;
  const next = previous + order.sd * order.q;
  const nextGross = gross + (Math.abs(next) - Math.abs(previous)) * order.price;
  const reducesRisk = Math.abs(next) <= Math.abs(previous) && (next === 0 || Math.sign(next) === Math.sign(previous));
  return reducesRisk || nextGross <= Math.min(MAX_GROSS, 2 * (equity - fee(order.q, order.price)));
}

function finalScore(market, fills) {
  const { cash, positions } = accountFrom(fills);
  let equity = cash;
  for (const [symbol, quantity] of positions) {
    const close = market[symbol][SESSION_BARS - 1][3];
    equity += quantity * close - fee(quantity, close);
  }
  const ret = (equity / START_CASH - 1) * 100;
  const benchmark = (market.SPX[SESSION_BARS - 1][3] / market.SPX[0][0] - 1) * 100;
  return { ret: Math.round(ret * 100) / 100, points: Math.round((ret - benchmark) * 100) / 100 };
}

function validState(state) {
  return state && seedPattern.test(state.seedRegime || '') && seedPattern.test(state.seedPath || '')
    && Number.isSafeInteger(state.startedAt) && Number.isSafeInteger(state.version)
    && Number.isInteger(state.served) && state.served >= 0 && state.served <= SESSION_BARS && state.served % CHUNK === 0
    && Array.isArray(state.fills) && state.fills.length <= MAX_FILLS;
}

function orderFields(body) {
  if (!symbols.has(body.k) || ![-1, 1].includes(body.sd)
    || typeof body.q !== 'number' || !Number.isFinite(body.q) || body.q < 1 || body.q > 1_000_000) return null;
  if (body.requestId !== undefined && (typeof body.requestId !== 'string' || !requestPattern.test(body.requestId))) return null;
  return { k: body.k, sd: body.sd, q: Math.trunc(body.q), id: body.requestId };
}

function orderResponse(fill) {
  return { ok: true, q: fill.q, price: fill.price, bar: fill.bar };
}

export function createLeagueGame({ store, now = Date.now, seedSecret }) {
  const markets = new Map();

  function marketFor({ seedRegime, seedPath }) {
    const id = seedRegime + seedPath;
    if (markets.has(id)) {
      const market = markets.get(id);
      markets.delete(id);
      markets.set(id, market);
      return market;
    }
    const market = generateSession(seedRegime, seedPath);
    if (markets.size >= CACHE_SIZE) markets.delete(markets.keys().next().value);
    markets.set(id, market);
    return market;
  }

  async function start(actor, day, time) {
    if (!weekday(day)) return { error: 'closed' };
    let state = await store.game(actor, 'session', { day });
    if (!state) {
      if (typeof seedSecret !== 'string' || Buffer.byteLength(seedSecret) < 32) return { error: 'server' };
      const seed = label => createHmac('sha256', seedSecret).update('nortivo:ranked:v1:' + label).digest('hex');
      state = await store.game(actor, 'start', {
        day, seedRegime: seed('regime:' + day), seedPath: seed('path:' + day + ':' + actor), startedAt: time,
      });
    }
    if (!validState(state)) return { error: 'server' };
    if (state.status === 'done') return { error: 'played' };
    return {
      day, dt: MINUTE_MS, served: state.served, fills: state.fills.map(toFill),
      cal: createCalendar(state.seedRegime).map(event => ({ ...event, act: null })),
    };
  }

  async function bars(actor, day, body, time) {
    const from = body.from;
    if (!Number.isInteger(from) || from < 0 || from > SESSION_BARS || from % CHUNK !== 0) return { error: 'bad_request' };
    for (let attempt = 0; attempt < STATE_RETRIES; attempt++) {
      const state = await store.game(actor, 'session', { day });
      if (!state) return { error: 'closed' };
      if (!validState(state)) return { error: 'server' };
      if (from > state.served) return { error: 'bad_request' };
      const through = eligibleBars(state.startedAt, time);
      const wait = Math.max(120, CHUNK_MS - Math.max(0, time - state.startedAt) % CHUNK_MS);
      if (from >= through) return { from, bars: [], news: [], wait };
      // Reconnects can catch up on elapsed groups without polling each one.
      const to = Math.min(through, from + 5 * CHUNK);
      if (to > state.served) {
        if (state.status === 'done') return { error: 'closed' };
        const saved = await store.game(actor, 'update', { day, version: state.version, served: to, fills: state.fills });
        if (!saved) continue;
      }
      const market = marketFor(state);
      const result = Array.from({ length: to - from }, (_, i) => universe.map(asset => market[asset.symbol][from + i]));
      const news = createCalendar(state.seedRegime).filter(event => event.m >= from && event.m < to)
        .map(event => ({ m: event.m, act: event.act }));
      const catchUp = to < through;
      return { from, bars: result, news, wait: catchUp ? 120 : wait };
    }
    return { error: 'server' };
  }

  async function order(actor, day, body, time) {
    const details = orderFields(body);
    if (!details) return { error: 'power' };
    for (let attempt = 0; attempt < STATE_RETRIES; attempt++) {
      const state = await store.game(actor, 'session', { day });
      if (!state) return { error: 'closed' };
      if (!validState(state)) return { error: 'server' };
      const existing = details.id && state.fills.find(fill => fill.id === details.id);
      if (existing) {
        return existing.k === details.k && existing.sd === details.sd && existing.q === details.q
          ? orderResponse(existing) : { error: 'bad_request' };
      }
      if (state.status === 'done' || time - state.startedAt >= SESSION_MS || state.served >= SESSION_BARS) {
        return { error: 'closed' };
      }
      if (!state.served || state.served !== eligibleBars(state.startedAt, time)
        || (body.from !== undefined && body.from !== state.served)) return { error: 'stale' };
      if (state.fills.length >= MAX_FILLS) return { error: 'power' };
      const market = marketFor(state);
      const bar = state.served;
      const fill = { ...details, bar, price: market[details.k][bar][0] };
      if (!canFill(market, state.fills, fill)) return { error: 'power' };
      if (await store.game(actor, 'update', { day, version: state.version, served: state.served, fills: [...state.fills, fill] })) {
        return orderResponse(fill);
      }
    }
    return { error: 'server' };
  }

  async function finish(actor, day, time) {
    for (let attempt = 0; attempt < STATE_RETRIES; attempt++) {
      const state = await store.game(actor, 'session', { day });
      if (!state) return { error: 'closed' };
      if (!validState(state)) return { error: 'server' };
      if (state.status === 'done') return { ok: true, points: Number(state.points) };
      if (state.served !== SESSION_BARS || time - state.startedAt < SESSION_MS) return { error: 'early' };
      const score = finalScore(marketFor(state), state.fills);
      if (await store.game(actor, 'finish', { day, version: state.version, ...score })) return { ok: true, points: score.points };
    }
    return { error: 'server' };
  }

  return async (action, body = {}, actor = null) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'bad_request' };
    if (action === 'replay') {
      if (typeof body.handle !== 'string' || !handlePattern.test(body.handle) || !validDay(body.day)) return { error: 'bad_request' };
      const state = await store.game(null, 'replay', { handle: body.handle, day: body.day });
      if (!state || state.status !== 'done') return { error: 'early' };
      if (!validState(state)) return { error: 'server' };
      return {
        day: body.day, handle: state.handle, points: Number(state.points), fills: state.fills.map(toFill),
        bars: marketFor(state), n: SESSION_BARS, wait: 0,
      };
    }
    if (!['start', 'bars', 'order', 'finish'].includes(action)) return { error: 'bad_request' };
    if (!actor) return { error: 'signin' };
    const profile = await store.game(actor, 'profile', {});
    if (!profile) return { error: 'name' };
    if (profile.banned) return { error: 'banned' };
    const time = now();
    const day = playDay(action === 'start' ? undefined : body.day, time);
    if (!day) return { error: 'closed' };
    if (action === 'start') return start(actor, day, time);
    if (action === 'bars') return bars(actor, day, body, time);
    if (action === 'order') return order(actor, day, body, time);
    return finish(actor, day, time);
  };
}
