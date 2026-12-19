import WebSocket from 'ws';
import {
  LIVE_CRYPTO_CATALOG, consolidateCryptoQuotes,
} from '../../netlify/product/nortivo-crypto-live.mjs';
import { createLiveBarAggregator } from './live-bar-builder.mjs';

const COINBASE_WS_URL = 'wss://ws-feed.exchange.coinbase.com';
const KRAKEN_WS_URL = 'wss://ws.kraken.com/v2';
const BINANCE_WS_BASE = 'wss://data-stream.binance.vision/stream?streams=';

const BY_PAIR = new Map(LIVE_CRYPTO_CATALOG.map(i => [i.pair, i]));
const BY_COINBASE = new Map(LIVE_CRYPTO_CATALOG.filter(i => i.coinbase).map(i => [i.coinbase, i]));
const BY_KRAKEN_WS = new Map(LIVE_CRYPTO_CATALOG.filter(i => i.krakenWs).map(i => [i.krakenWs, i]));
const BY_BINANCE = new Map(LIVE_CRYPTO_CATALOG.filter(i => i.binance).map(i => [i.binance, i]));

function posNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function nonNegNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function resolvePair(item) {
  if (!item) return null;
  if (item.pair && BY_PAIR.has(item.pair)) return BY_PAIR.get(item.pair);
  if (item.symbol && BY_PAIR.has(item.symbol)) return BY_PAIR.get(item.symbol);
  if (typeof item.id === 'string' && item.id.startsWith('CRYPTO:')) {
    const p = item.id.split(':')[1];
    return BY_PAIR.get(p) || null;
  }
  return null;
}

/**
 * Real-time 3-exchange consolidated crypto WebSocket feedhandler.
 * Connects concurrently to Coinbase Exchange WS, Kraken WS v2, and Binance.vision
 * combined stream (bookTicker + 24hrMiniTicker), computes composite NBBO with
 * cross-exchange outlier rejection and stale-venue eviction, and builds live
 * forming 1m/5m/15m OHLCV candles.
 */
export function cryptoStreamSource({
  publish,
  status,
  clock = Date.now,
  Socket = WebSocket,
  enabledVenues = ['coinbase', 'kraken', 'binance'],
  maxStaleMs = 15_000,
  maxDivergenceBps = 150,
} = {}) {
  const activeVenues = new Set(enabledVenues);
  const bars = createLiveBarAggregator({ intervals: ['1m', '5m', '15m'] });
  const wanted = new Map(); // instrumentId -> catalogItem
  const venueState = new Map(); // pair -> Map<venue, quote>
  const binancePartial = new Map(); // pair -> partial merged bookTicker/miniTicker
  const alertedUnavailable = new Set();
  let stopped = false;
  let lastKrakenPing = 0;

  const conns = {
    coinbase: { ws: null, state: 'closed', retryAt: 0, failures: 0, reconnects: 0, ticks: 0, key: '' },
    kraken: { ws: null, state: 'closed', retryAt: 0, failures: 0, reconnects: 0, ticks: 0, key: '' },
    binance: { ws: null, state: 'closed', retryAt: 0, failures: 0, reconnects: 0, ticks: 0, key: '', pendingKey: '', swapAt: 0 },
  };

  function closeVenue(name) {
    const c = conns[name];
    const old = c.ws;
    c.ws = null;
    c.key = '';
    c.state = 'closed';
    if (old) {
      try { old.terminate(); } catch { try { old.close(); } catch {} }
    }
  }

  function scheduleReconnect(name) {
    if (stopped) return;
    const c = conns[name];
    closeVenue(name);
    if (!wanted.size) return;
    c.failures += 1;
    c.reconnects += 1;
    const waitMs = Math.min(30_000, 1000 * 2 ** Math.min(5, c.failures - 1));
    c.retryAt = clock() + waitMs;
    c.state = 'reconnecting';
    checkAllUnavailable();
  }

  function checkAllUnavailable() {
    if (typeof status !== 'function') return;
    const now = clock();
    const anyVenueLive = [...activeVenues].some(v => conns[v]?.state === 'open');
    for (const [id, item] of wanted) {
      const map = venueState.get(item.pair);
      const hasFresh = map && [...map.values()].some(q => now - q.at <= maxStaleMs);
      if (!anyVenueLive && !hasFresh && !alertedUnavailable.has(id)) {
        alertedUnavailable.add(id);
        const earliestRetry = Math.min(...[...activeVenues].map(v => conns[v]?.retryAt || now + 2000));
        status(id, 'unavailable', earliestRetry);
      }
    }
  }

  function handleVenueQuote(pair, quote) {
    if (stopped) return;
    const item = BY_PAIR.get(pair);
    if (!item || !wanted.has(item.id)) return;
    const now = clock();
    let perVenue = venueState.get(pair);
    if (!perVenue) {
      perVenue = new Map();
      venueState.set(pair, perVenue);
    }
    perVenue.set(quote.venue, quote);
    conns[quote.venue].ticks += 1;

    const consolidated = consolidateCryptoQuotes([...perVenue.values()], {
      pair, now, maxStaleMs, maxDivergenceBps,
    });
    if (!consolidated.price) return;

    alertedUnavailable.delete(item.id);
    const agg = bars.ingest(item.id, {
      price: Number(consolidated.price),
      size: quote.lastSize || 0,
      at: consolidated.bookAt || now,
    });
    const point = {
      ...consolidated,
      at: consolidated.bookAt || now,
      ...(agg ? { tickDirection: agg.tickDirection, formingBar: agg.forming['1m'] } : {}),
    };
    publish(item.id, point);
  }

  function onCoinbaseMessage(raw) {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (msg?.type !== 'ticker') return;
    const item = BY_COINBASE.get(msg.product_id);
    if (!item) return;
    const price = posNum(msg.price);
    if (!price) return;
    const ts = msg.time ? Date.parse(msg.time) : clock();
    handleVenueQuote(item.pair, {
      venue: 'coinbase',
      quoteCurrency: 'USD',
      price,
      bid: posNum(msg.best_bid),
      bidSize: nonNegNum(msg.best_bid_size),
      ask: posNum(msg.best_ask),
      askSize: nonNegNum(msg.best_ask_size),
      open24h: posNum(msg.open_24h),
      high24h: posNum(msg.high_24h),
      low24h: posNum(msg.low_24h),
      volume24h: nonNegNum(msg.volume_24h),
      lastSize: nonNegNum(msg.last_size),
      at: Number.isFinite(ts) ? ts : clock(),
    });
  }

  function onKrakenMessage(raw) {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (msg?.channel !== 'ticker' || !Array.isArray(msg.data)) return;
    const now = clock();
    for (const row of msg.data) {
      const item = BY_KRAKEN_WS.get(row?.symbol);
      if (!item) continue;
      const price = posNum(row.last);
      if (!price) continue;
      handleVenueQuote(item.pair, {
        venue: 'kraken',
        quoteCurrency: 'USD',
        price,
        bid: posNum(row.bid),
        bidSize: nonNegNum(row.bid_qty),
        ask: posNum(row.ask),
        askSize: nonNegNum(row.ask_qty),
        high24h: posNum(row.high),
        low24h: posNum(row.low),
        volume24h: nonNegNum(row.volume),
        vwap24h: posNum(row.vwap),
        at: now,
      });
    }
  }

  function onBinanceMessage(raw) {
    let envelope;
    try { envelope = JSON.parse(raw.toString()); } catch { return; }
    const msg = envelope?.data ?? envelope;
    const sym = String(msg?.s || '').toUpperCase();
    const item = BY_BINANCE.get(sym);
    if (!item) return;
    const now = clock();
    const prev = binancePartial.get(item.pair) || { venue: 'binance', quoteCurrency: 'USDT' };
    if (msg.e === '24hrMiniTicker') {
      const price = posNum(msg.c);
      if (!price) return;
      const next = {
        ...prev,
        price,
        open24h: posNum(msg.o) ?? prev.open24h,
        high24h: posNum(msg.h) ?? prev.high24h,
        low24h: posNum(msg.l) ?? prev.low24h,
        volume24h: nonNegNum(msg.v) ?? prev.volume24h,
        at: Number.isFinite(Number(msg.E)) && Number(msg.E) > 0 ? Number(msg.E) : now,
      };
      binancePartial.set(item.pair, next);
      handleVenueQuote(item.pair, next);
    } else if (msg.b !== undefined && msg.a !== undefined) {
      const bid = posNum(msg.b);
      const ask = posNum(msg.a);
      const next = {
        ...prev,
        bid: bid ?? prev.bid,
        bidSize: nonNegNum(msg.B) ?? prev.bidSize,
        ask: ask ?? prev.ask,
        askSize: nonNegNum(msg.A) ?? prev.askSize,
        price: prev.price || (bid && ask ? (bid + ask) / 2 : null),
        at: now,
      };
      binancePartial.set(item.pair, next);
      if (next.price) handleVenueQuote(item.pair, next);
    }
  }

  function attachCommon(name, ws, onOpen, onMessage) {
    const c = conns[name];
    c.ws = ws;
    c.state = 'connecting';
    ws.on('open', () => {
      if (c.ws !== ws || stopped) return;
      c.state = 'open';
      c.failures = 0;
      onOpen();
    });
    ws.on('message', data => {
      if (c.ws !== ws || stopped) return;
      onMessage(data);
    });
    const lost = () => {
      if (c.ws === ws) scheduleReconnect(name);
    };
    ws.on('error', lost);
    ws.on('close', lost);
  }

  function syncCoinbase(items, now) {
    if (!activeVenues.has('coinbase')) return;
    const productIds = items.filter(i => i.coinbase).map(i => i.coinbase).sort();
    const c = conns.coinbase;
    if (!productIds.length) { closeVenue('coinbase'); return; }
    const key = productIds.join(',');
    if (!c.ws) {
      if (now < c.retryAt) return;
      const ws = new Socket(COINBASE_WS_URL, { handshakeTimeout: 10_000, maxPayload: 512 * 1024, perMessageDeflate: false });
      attachCommon('coinbase', ws, () => {
        ws.send(JSON.stringify({ type: 'subscribe', product_ids: productIds, channels: ['ticker'] }));
        c.key = key;
      }, onCoinbaseMessage);
    } else if (c.state === 'open' && c.key !== key) {
      const oldList = c.key ? c.key.split(',') : [];
      const remove = oldList.filter(p => !productIds.includes(p));
      const add = productIds.filter(p => !oldList.includes(p));
      if (remove.length) c.ws.send(JSON.stringify({ type: 'unsubscribe', product_ids: remove, channels: ['ticker'] }));
      if (add.length) c.ws.send(JSON.stringify({ type: 'subscribe', product_ids: add, channels: ['ticker'] }));
      c.key = key;
    }
  }

  function syncKraken(items, now) {
    if (!activeVenues.has('kraken')) return;
    const symbols = items.filter(i => i.krakenWs).map(i => i.krakenWs).sort();
    const c = conns.kraken;
    if (!symbols.length) { closeVenue('kraken'); return; }
    const key = symbols.join(',');
    if (!c.ws) {
      if (now < c.retryAt) return;
      const ws = new Socket(KRAKEN_WS_URL, { handshakeTimeout: 10_000, maxPayload: 512 * 1024, perMessageDeflate: false });
      attachCommon('kraken', ws, () => {
        ws.send(JSON.stringify({ method: 'subscribe', params: { channel: 'ticker', symbol: symbols } }));
        c.key = key;
        lastKrakenPing = clock();
      }, onKrakenMessage);
    } else if (c.state === 'open') {
      if (c.key !== key) {
        const oldList = c.key ? c.key.split(',') : [];
        const remove = oldList.filter(p => !symbols.includes(p));
        const add = symbols.filter(p => !oldList.includes(p));
        if (remove.length) c.ws.send(JSON.stringify({ method: 'unsubscribe', params: { channel: 'ticker', symbol: remove } }));
        if (add.length) c.ws.send(JSON.stringify({ method: 'subscribe', params: { channel: 'ticker', symbol: add } }));
        c.key = key;
      }
      if (now - lastKrakenPing >= 20_000) {
        c.ws.send(JSON.stringify({ method: 'ping' }));
        lastKrakenPing = now;
      }
    }
  }

  function syncBinance(items, now) {
    if (!activeVenues.has('binance')) return;
    const syms = items.filter(i => i.binance).map(i => i.binance.toLowerCase()).sort();
    const c = conns.binance;
    if (!syms.length) { closeVenue('binance'); return; }
    const key = syms.join(',');
    if (c.ws && c.key !== key) {
      // Debounce combined-stream URL rebuild by 500ms to prevent churn on rapid tab switches.
      if (c.pendingKey !== key) {
        c.pendingKey = key;
        c.swapAt = now + 500;
        return;
      }
      if (now < c.swapAt) return;
      closeVenue('binance');
    }
    if (!c.ws) {
      if (now < c.retryAt) return;
      const streams = syms.flatMap(s => [`${s}@bookTicker`, `${s}@miniTicker`]).join('/');
      const ws = new Socket(`${BINANCE_WS_BASE}${streams}`, { handshakeTimeout: 10_000, maxPayload: 512 * 1024, perMessageDeflate: false });
      c.key = key;
      c.pendingKey = key;
      attachCommon('binance', ws, () => {}, onBinanceMessage);
    }
  }

  function sync(instruments) {
    if (stopped) return;
    const nextWanted = new Map();
    for (const raw of Array.isArray(instruments) ? instruments : []) {
      const resolved = resolvePair(raw);
      if (resolved) nextWanted.set(resolved.id, resolved);
    }
    for (const [id, oldItem] of wanted) {
      if (!nextWanted.has(id)) {
        wanted.delete(id);
        bars.clear(id);
        venueState.delete(oldItem.pair);
        binancePartial.delete(oldItem.pair);
        alertedUnavailable.delete(id);
      }
    }
    for (const [id, item] of nextWanted) wanted.set(id, item);

    const items = [...wanted.values()];
    if (!items.length) {
      closeVenue('coinbase');
      closeVenue('kraken');
      closeVenue('binance');
      return;
    }
    const now = clock();
    syncCoinbase(items, now);
    syncKraken(items, now);
    syncBinance(items, now);
  }

  function stats() {
    const venues = {};
    let totalTicks = 0;
    for (const name of ['coinbase', 'kraken', 'binance']) {
      const c = conns[name];
      totalTicks += c.ticks;
      venues[name] = {
        enabled: activeVenues.has(name),
        state: c.state,
        ticks: c.ticks,
        reconnects: c.reconnects,
      };
    }
    return {
      activePairs: wanted.size,
      totalTicks,
      venues,
    };
  }

  return {
    sync,
    stats,
    close() {
      stopped = true;
      wanted.clear();
      venueState.clear();
      binancePartial.clear();
      alertedUnavailable.clear();
      bars.reset();
      closeVenue('coinbase');
      closeVenue('kraken');
      closeVenue('binance');
    },
  };
}
