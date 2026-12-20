import { fail, TerminalError } from '../terminal/security.mjs';
import { decimal } from './providers-core.mjs';
import { computeIndicators, computeRiskAnalytics } from './nortivo-quant.mjs';

const DEFAULT_UA = 'NortivoEngine/1.0 (+https://nortivo.no; support@nortivo.no)';
export const NORTIVO_CRYPTO_SOURCE = "Nortivo's Engine (Consolidated Crypto)";
export const LIVE_CRYPTO_INTERVALS = Object.freeze(['1m', '5m', '15m', '1h', '1d']);

const INTERVAL_MS = Object.freeze({
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '1d': 86_400_000,
});

const COINBASE_GRANULARITY = Object.freeze({ '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '1d': 86400 });
const KRAKEN_INTERVAL = Object.freeze({ '1m': 1, '5m': 5, '15m': 15, '1h': 60, '1d': 1440 });

export const LIVE_CRYPTO_CATALOG = Object.freeze([
  ['BTC-USD', 'BTC', 'Bitcoin', 'BTC-USD', 'XXBTZUSD', 'BTC/USD', 'BTCUSDT'],
  ['ETH-USD', 'ETH', 'Ethereum', 'ETH-USD', 'XETHZUSD', 'ETH/USD', 'ETHUSDT'],
  ['SOL-USD', 'SOL', 'Solana', 'SOL-USD', 'SOLUSD', 'SOL/USD', 'SOLUSDT'],
  ['XRP-USD', 'XRP', 'XRP', 'XRP-USD', 'XXRPZUSD', 'XRP/USD', 'XRPUSDT'],
  ['BNB-USD', 'BNB', 'BNB', null, null, null, 'BNBUSDT'],
  ['ADA-USD', 'ADA', 'Cardano', 'ADA-USD', 'ADAUSD', 'ADA/USD', 'ADAUSDT'],
  ['AVAX-USD', 'AVAX', 'Avalanche', 'AVAX-USD', 'AVAXUSD', 'AVAX/USD', 'AVAXUSDT'],
  ['DOGE-USD', 'DOGE', 'Dogecoin', 'DOGE-USD', 'XDGUSD', 'DOGE/USD', 'DOGEUSDT'],
  ['LINK-USD', 'LINK', 'Chainlink', 'LINK-USD', 'LINKUSD', 'LINK/USD', 'LINKUSDT'],
  ['DOT-USD', 'DOT', 'Polkadot', 'DOT-USD', 'DOTUSD', 'DOT/USD', 'DOTUSDT'],
  ['LTC-USD', 'LTC', 'Litecoin', 'LTC-USD', 'XLTCZUSD', 'LTC/USD', 'LTCUSDT'],
  ['BCH-USD', 'BCH', 'Bitcoin Cash', 'BCH-USD', 'BCHUSD', 'BCH/USD', 'BCHUSDT'],
  ['UNI-USD', 'UNI', 'Uniswap', 'UNI-USD', 'UNIUSD', 'UNI/USD', 'UNIUSDT'],
  ['ATOM-USD', 'ATOM', 'Cosmos', 'ATOM-USD', 'ATOMUSD', 'ATOM/USD', 'ATOMUSDT'],
  ['SUI-USD', 'SUI', 'Sui', 'SUI-USD', 'SUIUSD', 'SUI/USD', 'SUIUSDT'],
].map(([pair, base, name, coinbase, krakenRest, krakenWs, binance]) => Object.freeze({
  id: `CRYPTO:${pair}:USD`,
  symbol: pair,
  pair,
  base,
  quote: 'USD',
  name,
  venue: 'CRYPTO',
  currency: 'USD',
  assetClass: 'crypto',
  coinbase,
  krakenRest,
  krakenWs,
  binance,
})));

const BY_PAIR = new Map(LIVE_CRYPTO_CATALOG.map(item => [item.pair, item]));
const BY_ID = new Map(LIVE_CRYPTO_CATALOG.map(item => [item.id, item]));
const KRAKEN_KEY_ALIASES = new Map([
  ['BTC-USD', ['XXBTZUSD', 'XBTUSD', 'XBT/USD', 'BTC/USD']],
  ['ETH-USD', ['XETHZUSD', 'ETHUSD', 'ETH/USD']],
  ['XRP-USD', ['XXRPZUSD', 'XRPUSD', 'XRP/USD']],
  ['DOGE-USD', ['XXDGZUSD', 'XDGUSD', 'XXDGUSD', 'DOGEUSD', 'DOGE/USD']],
  ['LTC-USD', ['XLTCZUSD', 'LTCUSD', 'LTC/USD']],
]);

export function cryptoInstrument(value) {
  if (typeof value !== 'string') fail('UNSUPPORTED_INSTRUMENT', 'Choose a supported crypto USD pair.', 400);
  const raw = value.trim().toUpperCase();
  const item = BY_ID.get(raw) || BY_PAIR.get(raw);
  if (!item) fail('UNSUPPORTED_INSTRUMENT', 'Choose a supported crypto USD pair.', 400);
  return { ...item };
}

export function fmtCryptoPrice(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  const str = num.toFixed(8).replace(/\.?0+$/, '');
  return decimal(str);
}

function posNum(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function nonNegNum(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function medianOf(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function bpsDiff(a, b) {
  const mid = (a + b) / 2;
  return mid > 0 ? (Math.abs(a - b) / mid) * 10_000 : null;
}

function isDirectUsdVenue(venue) {
  return venue === 'coinbase' || venue === 'kraken';
}

function krakenEntryFor(result, item) {
  if (!result || typeof result !== 'object') return null;
  const candidates = [item.krakenRest, ...(KRAKEN_KEY_ALIASES.get(item.pair) || [])].filter(Boolean);
  for (const key of candidates) {
    if (result[key]) return { key, row: result[key] };
  }
  const baseUpper = item.base === 'DOGE' ? 'XDG' : item.base === 'BTC' ? 'XBT' : item.base;
  for (const [key, row] of Object.entries(result)) {
    const clean = key.toUpperCase().replace(/^X([A-Z]{3})ZUSD$/, '$1USD');
    if (clean === `${baseUpper}USD` || clean === `${item.base}USD`) return { key, row };
  }
  return null;
}

/**
 * Pure, deterministic multi-exchange consolidated NBBO builder.
 * Filters stale venues (> maxStaleMs), rejects price outliers (> maxDivergenceBps
 * from median), and protects against crossed multi-venue quotes.
 */
export function consolidateCryptoQuotes(
  venueQuotes,
  { pair, now = Date.now(), maxStaleMs = 15_000, maxDivergenceBps = 150 } = {},
) {
  const item = pair ? (BY_PAIR.get(String(pair).toUpperCase()) || null) : null;
  const resolvedPair = item?.pair || (typeof pair === 'string' ? pair.toUpperCase() : null);
  const instrumentId = item?.id || (resolvedPair ? `CRYPTO:${resolvedPair}:USD` : null);
  const diagnostics = [];
  const fresh = [];

  for (const raw of Array.isArray(venueQuotes) ? venueQuotes : []) {
    if (!raw || typeof raw !== 'object' || !raw.venue) continue;
    const price = posNum(raw.price);
    const at = Number(raw.at);
    if (!price || !Number.isFinite(at) || at <= 0) {
      diagnostics.push({ venue: raw.venue, status: 'invalid' });
      continue;
    }
    if (at > now + 5000) {
      diagnostics.push({ venue: raw.venue, status: 'invalid', reason: 'future_timestamp' });
      continue;
    }
    const ageMs = Math.max(0, now - at);
    if (ageMs > maxStaleMs) {
      diagnostics.push({ venue: raw.venue, price: fmtCryptoPrice(price), at: new Date(at).toISOString(), ageMs, status: 'stale' });
      continue;
    }
    const rawBid = posNum(raw.bid);
    const rawAsk = posNum(raw.ask);
    const validBook = rawBid !== null && rawAsk !== null && rawBid <= rawAsk;
    fresh.push({
      venue: raw.venue,
      price,
      at,
      ageMs,
      bid: validBook ? rawBid : null,
      bidSize: validBook ? nonNegNum(raw.bidSize) : null,
      ask: validBook ? rawAsk : null,
      askSize: validBook ? nonNegNum(raw.askSize) : null,
      open24h: posNum(raw.open24h),
      high24h: posNum(raw.high24h),
      low24h: posNum(raw.low24h),
      volume24h: nonNegNum(raw.volume24h),
      vwap24h: posNum(raw.vwap24h),
      lastSize: nonNegNum(raw.lastSize),
      quoteCurrency: raw.quoteCurrency || (isDirectUsdVenue(raw.venue) ? 'USD' : 'USDT'),
    });
  }

  if (!fresh.length) {
    return {
      instrumentId,
      pair: resolvedPair,
      symbol: resolvedPair,
      venue: 'CRYPTO',
      currency: 'USD',
      assetClass: 'crypto',
      price: null,
      mid: null,
      bid: null,
      ask: null,
      bestBid: null,
      bestBidVenue: null,
      bestBidSize: null,
      bestAsk: null,
      bestAskVenue: null,
      bestAskSize: null,
      spreadBps: null,
      crossedMarket: false,
      arbSpreadBps: null,
      divergenceBps: null,
      divergenceWarning: false,
      open24h: null,
      high24h: null,
      low24h: null,
      volume24h: null,
      vwap24h: null,
      change24h: null,
      changePct24h: null,
      venueCount: 0,
      venues: diagnostics,
      asOf: null,
      bookAt: null,
      receivedAt: new Date(now).toISOString(),
      freshness: 'stale',
      marketOpen: true,
      executionEligible: false,
      source: NORTIVO_CRYPTO_SOURCE,
    };
  }

  const refMedian = medianOf(fresh.map(v => v.price));
  const included = [];
  let divergenceWarning = false;

  if (fresh.length === 1) {
    included.push(fresh[0]);
  } else if (fresh.length === 2) {
    const gapBps = bpsDiff(fresh[0].price, fresh[1].price);
    if (gapBps !== null && gapBps > maxDivergenceBps) {
      divergenceWarning = true;
      const usdVenues = fresh.filter(v => isDirectUsdVenue(v.venue));
      if (usdVenues.length === 1) {
        const kept = usdVenues[0];
        const dropped = fresh.find(v => v !== kept);
        included.push(kept);
        diagnostics.push({
          venue: dropped.venue,
          price: fmtCryptoPrice(dropped.price),
          at: new Date(dropped.at).toISOString(),
          ageMs: dropped.ageMs,
          status: 'outlier',
          deviationBps: Number(gapBps.toFixed(2)),
        });
      } else {
        included.push(...fresh);
      }
    } else {
      included.push(...fresh);
    }
  } else {
    for (const v of fresh) {
      const dev = bpsDiff(v.price, refMedian);
      if (dev !== null && dev > maxDivergenceBps) {
        diagnostics.push({
          venue: v.venue,
          price: fmtCryptoPrice(v.price),
          at: new Date(v.at).toISOString(),
          ageMs: v.ageMs,
          status: 'outlier',
          deviationBps: Number(dev.toFixed(2)),
        });
      } else {
        included.push(v);
      }
    }
    if (!included.length) {
      divergenceWarning = true;
      const preferred = fresh.filter(v => isDirectUsdVenue(v.venue));
      included.push(...(preferred.length ? preferred : [fresh[0]]));
    }
  }

  for (const v of included) {
    const dev = refMedian ? bpsDiff(v.price, refMedian) : 0;
    diagnostics.push({
      venue: v.venue,
      quoteCurrency: v.quoteCurrency,
      price: fmtCryptoPrice(v.price),
      bid: v.bid !== null ? fmtCryptoPrice(v.bid) : null,
      ask: v.ask !== null ? fmtCryptoPrice(v.ask) : null,
      at: new Date(v.at).toISOString(),
      ageMs: v.ageMs,
      deviationBps: dev !== null ? Number(dev.toFixed(2)) : 0,
      status: 'active',
    });
  }

  const includedPrices = included.map(v => v.price);
  const consolidatedPrice = medianOf(includedPrices);
  const minP = Math.min(...includedPrices);
  const maxP = Math.max(...includedPrices);
  const divergenceBps = includedPrices.length >= 2 && (minP + maxP) > 0
    ? Number((((maxP - minP) / ((maxP + minP) / 2)) * 10_000).toFixed(2))
    : 0;

  let bestBid = null, bestBidVenue = null, bestBidSize = null;
  let bestAsk = null, bestAskVenue = null, bestAskSize = null;
  const books = [];
  for (const v of included) {
    if (v.bid !== null && v.ask !== null) {
      books.push(v);
      if (bestBid === null || v.bid > bestBid) {
        bestBid = v.bid;
        bestBidVenue = v.venue;
        bestBidSize = v.bidSize;
      }
      if (bestAsk === null || v.ask < bestAsk) {
        bestAsk = v.ask;
        bestAskVenue = v.venue;
        bestAskSize = v.askSize;
      }
    }
  }

  let bid = bestBid, ask = bestAsk, crossedMarket = false, arbSpreadBps = null, spreadBps = null;
  if (bestBid !== null && bestAsk !== null) {
    if (bestBid > bestAsk) {
      crossedMarket = true;
      const arbMid = (bestBid + bestAsk) / 2;
      arbSpreadBps = arbMid > 0 ? Number((((bestBid - bestAsk) / arbMid) * 10_000).toFixed(2)) : null;
      // Select best uncrossed single-venue spread, preferring direct USD venues.
      books.sort((a, b) => {
        const usdDiff = Number(isDirectUsdVenue(b.venue)) - Number(isDirectUsdVenue(a.venue));
        if (usdDiff !== 0) return usdDiff;
        const spreadA = (a.ask - a.bid) / ((a.ask + a.bid) / 2);
        const spreadB = (b.ask - b.bid) / ((b.ask + b.bid) / 2);
        return spreadA - spreadB;
      });
      bid = books[0].bid;
      ask = books[0].ask;
    }
    const spreadMid = (ask + bid) / 2;
    spreadBps = spreadMid > 0 ? Number((((ask - bid) / spreadMid) * 10_000).toFixed(2)) : null;
  }

  const mid = bid !== null && ask !== null ? (bid + ask) / 2 : consolidatedPrice;
  const opens = included.map(v => v.open24h).filter(v => v !== null);
  const highs = included.map(v => v.high24h).filter(v => v !== null);
  const lows = included.map(v => v.low24h).filter(v => v !== null);
  const vols = included.map(v => v.volume24h).filter(v => v !== null);
  const vwaps = included.filter(v => v.vwap24h !== null);

  const open24h = opens.length ? medianOf(opens) : null;
  const high24h = highs.length ? Math.max(...highs) : null;
  const low24h = lows.length ? Math.min(...lows) : null;
  const volume24h = vols.length ? vols.reduce((a, b) => a + b, 0) : null;
  let vwap24h = null;
  if (vwaps.length) {
    const weighted = vwaps.filter(v => v.volume24h !== null && v.volume24h > 0);
    if (weighted.length) {
      const num = weighted.reduce((acc, v) => acc + v.vwap24h * v.volume24h, 0);
      const den = weighted.reduce((acc, v) => acc + v.volume24h, 0);
      vwap24h = den > 0 ? num / den : null;
    } else {
      vwap24h = medianOf(vwaps.map(v => v.vwap24h));
    }
  }

  const change24h = open24h !== null && open24h > 0 ? consolidatedPrice - open24h : null;
  const changePct24h = open24h !== null && open24h > 0 ? Number((((consolidatedPrice - open24h) / open24h) * 100).toFixed(4)) : null;
  const maxAt = Math.max(...included.map(v => v.at));
  const clampedAt = Math.min(maxAt, now);
  const lastSizeSum = included.reduce((acc, v) => acc + (v.lastSize || 0), 0);

  return {
    instrumentId,
    pair: resolvedPair,
    symbol: resolvedPair,
    venue: 'CRYPTO',
    currency: 'USD',
    assetClass: 'crypto',
    price: fmtCryptoPrice(consolidatedPrice),
    mid: fmtCryptoPrice(mid),
    bid: bid !== null ? fmtCryptoPrice(bid) : null,
    ask: ask !== null ? fmtCryptoPrice(ask) : null,
    bestBid: bestBid !== null ? fmtCryptoPrice(bestBid) : null,
    bestBidVenue,
    bestBidSize,
    bestAsk: bestAsk !== null ? fmtCryptoPrice(bestAsk) : null,
    bestAskVenue,
    bestAskSize,
    spreadBps,
    crossedMarket,
    arbSpreadBps,
    divergenceBps,
    divergenceWarning,
    previousClose: open24h !== null ? fmtCryptoPrice(open24h) : null,
    changePercent: changePct24h,
    open24h: open24h !== null ? fmtCryptoPrice(open24h) : null,
    high24h: high24h !== null ? fmtCryptoPrice(high24h) : null,
    low24h: low24h !== null ? fmtCryptoPrice(low24h) : null,
    volume24h: volume24h !== null ? Number(volume24h.toFixed(6)) : null,
    vwap24h: vwap24h !== null ? fmtCryptoPrice(vwap24h) : null,
    change24h: change24h !== null ? Number(change24h.toFixed(8)) : null,
    changePct24h,
    lastSize: lastSizeSum > 0 ? lastSizeSum : null,
    venueCount: included.length,
    venues: diagnostics,
    asOf: new Date(clampedAt).toISOString(),
    bookAt: clampedAt,
    receivedAt: new Date(now).toISOString(),
    freshness: now - clampedAt <= maxStaleMs ? 'current' : 'stale',
    marketOpen: true,
    executionEligible: false,
    source: NORTIVO_CRYPTO_SOURCE,
  };
}

export function computeOrderBookMetrics(bids, asks, depth = 10) {
  const cleanBids = (Array.isArray(bids) ? bids : [])
    .slice(0, depth)
    .map(r => [posNum(r?.[0]), nonNegNum(r?.[1])])
    .filter(([p, q]) => p !== null && q !== null && q > 0);
  const cleanAsks = (Array.isArray(asks) ? asks : [])
    .slice(0, depth)
    .map(r => [posNum(r?.[0]), nonNegNum(r?.[1])])
    .filter(([p, q]) => p !== null && q !== null && q > 0);
  if (!cleanBids.length || !cleanAsks.length) return null;
  const bestBid = cleanBids[0][0], bestBidQty = cleanBids[0][1];
  const bestAsk = cleanAsks[0][0], bestAskQty = cleanAsks[0][1];
  if (bestBid > bestAsk) return null;
  const mid = (bestBid + bestAsk) / 2;
  const bidDepthUsd = cleanBids.reduce((s, [p, q]) => s + p * q, 0);
  const askDepthUsd = cleanAsks.reduce((s, [p, q]) => s + p * q, 0);
  const totalDepthUsd = bidDepthUsd + askDepthUsd;
  const obi = totalDepthUsd > 0 ? (bidDepthUsd - askDepthUsd) / totalDepthUsd : 0;
  const topSum = bestBidQty + bestAskQty;
  const microPrice = topSum > 0 ? (bestAsk * bestBidQty + bestBid * bestAskQty) / topSum : mid;
  const microEdgeBps = mid > 0 ? ((microPrice - mid) / mid) * 10_000 : 0;
  const spreadBps = mid > 0 ? ((bestAsk - bestBid) / mid) * 10_000 : 0;
  return {
    bestBid: Number(bestBid.toFixed(8)),
    bestAsk: Number(bestAsk.toFixed(8)),
    mid: Number(mid.toFixed(8)),
    microPrice: Number(microPrice.toFixed(8)),
    microEdgeBps: Number(microEdgeBps.toFixed(3)),
    spreadBps: Number(spreadBps.toFixed(2)),
    bidDepthUsd: Math.round(bidDepthUsd),
    askDepthUsd: Math.round(askDepthUsd),
    obi: Number(obi.toFixed(4)),
    levels: Math.min(cleanBids.length, cleanAsks.length),
  };
}

function validateAndFormatBar(timeMs, open, high, low, close, volume) {
  const o = posNum(open), h = posNum(high), l = posNum(low), c = posNum(close);
  const v = nonNegNum(volume) ?? 0;
  if (!o || !h || !l || !c || !Number.isSafeInteger(timeMs) || timeMs <= 0) return null;
  if (l > Math.min(o, c) || h < Math.max(o, c) || l > h) return null;
  return {
    time: new Date(timeMs).toISOString(),
    open: fmtCryptoPrice(o),
    high: fmtCryptoPrice(h),
    low: fmtCryptoPrice(l),
    close: fmtCryptoPrice(c),
    volume: String(v),
    timeKind: 'bar_open',
    timeZone: 'UTC',
    complete: true,
  };
}

export function createNortivoCryptoProvider({ fetcher = fetch, clock = Date.now, userAgent = DEFAULT_UA } = {}) {
  const cache = new Map();
  const breakers = new Map();
  const stats = {
    cacheHits: 0,
    cacheMisses: 0,
    upstreams: {
      coinbase: { calls: 0, errors: 0, latencies: [] },
      kraken: { calls: 0, errors: 0, latencies: [] },
      binance: { calls: 0, errors: 0, latencies: [] },
    },
  };

  function getCache(key) {
    const entry = cache.get(key);
    if (!entry) { stats.cacheMisses++; return null; }
    if (clock() >= entry.expiresAt) { cache.delete(key); stats.cacheMisses++; return null; }
    stats.cacheHits++;
    return entry.value;
  }

  function setCache(key, value, ttlMs) {
    if (cache.size >= 256) cache.delete(cache.keys().next().value);
    cache.set(key, { value, expiresAt: clock() + ttlMs });
  }

  function breaker(name) {
    let b = breakers.get(name);
    if (!b) { b = { failures: 0, openUntil: 0, state: 'closed' }; breakers.set(name, b); }
    if (b.state === 'open' && clock() >= b.openUntil) b.state = 'half_open';
    return b;
  }

  function recordOutcome(name, ok, latencyMs) {
    const u = stats.upstreams[name];
    u.calls++;
    if (!ok) u.errors++;
    u.latencies.push(latencyMs);
    if (u.latencies.length > 50) u.latencies.shift();
    const b = breaker(name);
    if (ok) {
      b.failures = 0;
      b.openUntil = 0;
      b.state = 'closed';
    } else {
      b.failures++;
      if (b.failures >= 3) {
        const idx = Math.min(2, b.failures - 3);
        const waitMs = [15_000, 30_000, 60_000][idx];
        b.openUntil = clock() + waitMs;
        b.state = 'open';
      }
    }
  }

  async function fetchJson(venue, url, timeoutMs = 4000) {
    if (breaker(venue).state === 'open') {
      throw new Error(`${venue} circuit open`);
    }
    const t0 = performance.now();
    try {
      const res = await fetcher(url, {
        method: 'GET',
        headers: { 'User-Agent': userAgent, Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        try { await res.body?.cancel?.(); } catch {}
        throw new Error(`HTTP ${res.status}`);
      }
      const json = await res.json();
      recordOutcome(venue, true, Math.round(performance.now() - t0));
      return json;
    } catch (err) {
      recordOutcome(venue, false, Math.round(performance.now() - t0));
      throw err;
    }
  }

  async function fetchCoinbaseQuote(item, now) {
    if (!item.coinbase) return null;
    const json = await fetchJson('coinbase', `https://api.exchange.coinbase.com/products/${encodeURIComponent(item.coinbase)}/ticker`);
    const price = posNum(json?.price);
    if (!price) return null;
    const parsedTime = json?.time ? Date.parse(json.time) : NaN;
    return {
      venue: 'coinbase',
      quoteCurrency: 'USD',
      price,
      bid: posNum(json.bid),
      ask: posNum(json.ask),
      bidSize: nonNegNum(json.size),
      askSize: nonNegNum(json.size),
      volume24h: nonNegNum(json.volume),
      at: Number.isFinite(parsedTime) ? parsedTime : now,
    };
  }

  async function fetchKrakenBatch(items, now) {
    const eligible = items.filter(i => i.krakenRest);
    if (!eligible.length) return new Map();
    const pairParam = eligible.map(i => i.krakenRest).join(',');
    const json = await fetchJson('kraken', `https://api.kraken.com/0/public/Ticker?pair=${encodeURIComponent(pairParam)}`);
    if (Array.isArray(json?.error) && json.error.length) throw new Error(json.error[0]);
    const out = new Map();
    for (const item of eligible) {
      const hit = krakenEntryFor(json?.result, item);
      const r = hit?.row;
      if (!r) continue;
      const price = posNum(r.c?.[0]);
      if (!price) continue;
      out.set(item.pair, {
        venue: 'kraken',
        quoteCurrency: 'USD',
        price,
        bid: posNum(r.b?.[0]),
        bidSize: nonNegNum(r.b?.[2]),
        ask: posNum(r.a?.[0]),
        askSize: nonNegNum(r.a?.[2]),
        open24h: posNum(r.o),
        high24h: posNum(r.h?.[1]),
        low24h: posNum(r.l?.[1]),
        volume24h: nonNegNum(r.v?.[1]),
        vwap24h: posNum(r.p?.[1]),
        at: now,
      });
    }
    return out;
  }

  async function fetchBinanceBatch(items, now) {
    const eligible = items.filter(i => i.binance);
    if (!eligible.length) return new Map();
    const url = eligible.length === 1
      ? `https://data-api.binance.vision/api/v3/ticker/24hr?symbol=${encodeURIComponent(eligible[0].binance)}`
      : `https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(eligible.map(i => i.binance)))}`;
    const json = await fetchJson('binance', url);
    const rows = Array.isArray(json) ? json : json ? [json] : [];
    const bySym = new Map(rows.map(r => [String(r.symbol || '').toUpperCase(), r]));
    const out = new Map();
    for (const item of eligible) {
      const r = bySym.get(item.binance);
      if (!r) continue;
      const price = posNum(r.lastPrice);
      if (!price) continue;
      const closeTime = Number(r.closeTime);
      out.set(item.pair, {
        venue: 'binance',
        quoteCurrency: 'USDT',
        price,
        bid: posNum(r.bidPrice),
        bidSize: nonNegNum(r.bidQty),
        ask: posNum(r.askPrice),
        askSize: nonNegNum(r.askQty),
        open24h: posNum(r.openPrice),
        high24h: posNum(r.highPrice),
        low24h: posNum(r.lowPrice),
        volume24h: nonNegNum(r.volume),
        vwap24h: posNum(r.weightedAvgPrice),
        at: Number.isFinite(closeTime) && closeTime > 0 && closeTime <= now + 5000 ? closeTime : now,
      });
    }
    return out;
  }

  async function fetchBatchQuotes(items) {
    const now = clock();
    const cbPromises = items.map(item => fetchCoinbaseQuote(item, now).then(q => [item.pair, q]).catch(() => [item.pair, null]));
    const [cbEntries, krakenRes, binanceRes] = await Promise.all([
      Promise.all(cbPromises),
      fetchKrakenBatch(items, now).catch(() => new Map()),
      fetchBinanceBatch(items, now).catch(() => new Map()),
    ]);
    const cbMap = new Map(cbEntries.filter(([, v]) => v));
    return items.map(item => {
      const venueQuotes = [cbMap.get(item.pair), krakenRes.get(item.pair), binanceRes.get(item.pair)].filter(Boolean);
      return consolidateCryptoQuotes(venueQuotes, { pair: item.pair, now: clock() });
    });
  }

  async function fetchCandlesCoinbase(item, interval, limit, now) {
    if (!item.coinbase) throw new Error('Pair not on Coinbase');
    const gran = COINBASE_GRANULARITY[interval];
    const widthMs = INTERVAL_MS[interval];
    const rows = await fetchJson('coinbase', `https://api.exchange.coinbase.com/products/${encodeURIComponent(item.coinbase)}/candles?granularity=${gran}`);
    if (!Array.isArray(rows) || !rows.length) throw new Error('No Coinbase candles');
    const byTime = new Map();
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 6) continue;
      const [epochSec, low, high, open, close, vol] = row;
      const tMs = Number(epochSec) * 1000;
      if (!Number.isSafeInteger(tMs) || tMs + widthMs > now) continue;
      const bar = validateAndFormatBar(tMs, open, high, low, close, vol);
      if (bar) byTime.set(tMs, bar);
    }
    const bars = [...byTime.entries()].sort((a, b) => a[0] - b[0]).map(([, b]) => b).slice(-limit);
    if (!bars.length) throw new Error('No completed Coinbase candles');
    return { bars, venue: 'coinbase', source: 'Coinbase Exchange' };
  }

  async function fetchCandlesKraken(item, interval, limit, now) {
    if (!item.krakenRest) throw new Error('Pair not on Kraken');
    const ki = KRAKEN_INTERVAL[interval];
    const widthMs = INTERVAL_MS[interval];
    const json = await fetchJson('kraken', `https://api.kraken.com/0/public/OHLC?pair=${encodeURIComponent(item.krakenRest)}&interval=${ki}`);
    if (Array.isArray(json?.error) && json.error.length) throw new Error(json.error[0]);
    const hit = krakenEntryFor(json?.result, item);
    const rows = hit?.row;
    if (!Array.isArray(rows) || !rows.length) throw new Error('No Kraken candles');
    const byTime = new Map();
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 7) continue;
      const [epochSec, open, high, low, close, , vol] = row;
      const tMs = Number(epochSec) * 1000;
      if (!Number.isSafeInteger(tMs) || tMs + widthMs > now) continue;
      const bar = validateAndFormatBar(tMs, open, high, low, close, vol);
      if (bar) byTime.set(tMs, bar);
    }
    const bars = [...byTime.entries()].sort((a, b) => a[0] - b[0]).map(([, b]) => b).slice(-limit);
    if (!bars.length) throw new Error('No completed Kraken candles');
    return { bars, venue: 'kraken', source: 'Kraken Public' };
  }

  async function fetchCandlesBinance(item, interval, limit, now) {
    if (!item.binance) throw new Error('Pair not on Binance');
    const widthMs = INTERVAL_MS[interval];
    const safeLimit = Math.min(1000, Math.max(10, limit + 2));
    const rows = await fetchJson('binance', `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(item.binance)}&interval=${encodeURIComponent(interval)}&limit=${safeLimit}`);
    if (!Array.isArray(rows) || !rows.length) throw new Error('No Binance candles');
    const byTime = new Map();
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 6) continue;
      const [openTimeMs, open, high, low, close, vol] = row;
      const tMs = Number(openTimeMs);
      if (!Number.isSafeInteger(tMs) || tMs + widthMs > now) continue;
      const bar = validateAndFormatBar(tMs, open, high, low, close, vol);
      if (bar) byTime.set(tMs, bar);
    }
    const bars = [...byTime.entries()].sort((a, b) => a[0] - b[0]).map(([, b]) => b).slice(-limit);
    if (!bars.length) throw new Error('No completed Binance candles');
    return { bars, venue: 'binance', source: 'Binance.vision' };
  }

  function percentile(sorted, p) {
    if (!sorted.length) return null;
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
    return sorted[idx];
  }

  return {
    cryptoCatalog() {
      return {
        pairs: LIVE_CRYPTO_CATALOG.map(item => ({ ...item })),
        intervals: [...LIVE_CRYPTO_INTERVALS],
        source: NORTIVO_CRYPTO_SOURCE,
      };
    },

    async cryptoQuotes({ pair, instrumentId } = {}) {
      const item = cryptoInstrument(pair ?? instrumentId);
      const cacheKey = `cq:${item.pair}`;
      const cached = getCache(cacheKey);
      if (cached) return cached;
      const [quote] = await fetchBatchQuotes([item]);
      if (!quote.price) {
        fail('PROVIDER_UNAVAILABLE', `No live crypto quotes available for ${item.pair}.`, 503);
      }
      setCache(cacheKey, quote, 2000);
      return quote;
    },

    async cryptoQuotesBatch({ pairs } = {}) {
      const list = Array.isArray(pairs) && pairs.length ? pairs : LIVE_CRYPTO_CATALOG.map(i => i.pair);
      if (list.length > 25) fail('INVALID_BATCH', 'Provide 1–25 crypto pairs.', 400);
      const uniqueItems = [];
      const seen = new Set();
      for (const raw of list) {
        const item = cryptoInstrument(raw);
        if (!seen.has(item.pair)) { seen.add(item.pair); uniqueItems.push(item); }
      }
      const cacheKey = `cqb:${uniqueItems.map(i => i.pair).sort().join(',')}`;
      const cached = getCache(cacheKey);
      if (cached) return cached;
      const t0 = performance.now();
      const quotes = await fetchBatchQuotes(uniqueItems);
      const result = {
        quotes,
        availableCount: quotes.filter(q => q.price !== null).length,
        source: NORTIVO_CRYPTO_SOURCE,
        latencyMs: Math.round(performance.now() - t0),
        asOf: new Date(clock()).toISOString(),
      };
      setCache(cacheKey, result, 2000);
      return result;
    },

    async cryptoCandles({ pair, instrumentId, interval = '1h', limit = 250 } = {}) {
      const item = cryptoInstrument(pair ?? instrumentId);
      if (!LIVE_CRYPTO_INTERVALS.includes(interval)) {
        fail('INVALID_TIMEFRAME', 'Choose a supported crypto interval (1m, 5m, 15m, 1h, 1d).', 400);
      }
      const cappedLimit = Number.isInteger(limit) ? Math.min(500, Math.max(20, limit)) : 250;
      const cacheKey = `cc:${item.pair}:${interval}:${cappedLimit}`;
      const cached = getCache(cacheKey);
      if (cached) return cached;
      const now = clock();
      const loaders = [
        () => fetchCandlesCoinbase(item, interval, cappedLimit, now),
        () => fetchCandlesKraken(item, interval, cappedLimit, now),
        () => fetchCandlesBinance(item, interval, cappedLimit, now),
      ];
      let lastErr;
      for (const load of loaders) {
        try {
          const { bars, venue, source } = await load();
          const out = {
            instrumentId: item.id,
            pair: item.pair,
            interval,
            intervalMs: INTERVAL_MS[interval],
            bars,
            venue,
            source: `${NORTIVO_CRYPTO_SOURCE} / ${source}`,
            asOf: new Date(clock()).toISOString(),
            receivedAt: new Date(clock()).toISOString(),
            assetClass: 'crypto',
            executionEligible: false,
          };
          const ttlMs = interval === '1m' || interval === '5m' ? 15_000 : 60_000;
          setCache(cacheKey, out, ttlMs);
          return out;
        } catch (err) {
          lastErr = err;
        }
      }
      fail('PROVIDER_UNAVAILABLE', `Unable to fetch ${item.pair} ${interval} candles (${lastErr?.message || 'all venues unavailable'}).`, 503);
    },

    async cryptoAnalytics({ pair, instrumentId, interval = '1d', benchmarkPair = 'BTC-USD' } = {}) {
      const item = cryptoInstrument(pair ?? instrumentId);
      const useBench = benchmarkPair && String(benchmarkPair).toUpperCase() !== item.pair;
      const benchItem = useBench ? cryptoInstrument(benchmarkPair) : null;
      const [mainRes, benchRes] = await Promise.allSettled([
        this.cryptoCandles({ pair: item.pair, interval, limit: 300 }),
        benchItem ? this.cryptoCandles({ pair: benchItem.pair, interval, limit: 300 }) : Promise.resolve(null),
      ]);
      if (mainRes.status !== 'fulfilled') throw mainRes.reason;
      const bars = mainRes.value.bars;
      const benchmarkBars = benchRes.status === 'fulfilled' && benchRes.value ? benchRes.value.bars : null;
      const periodsPerYear = interval === '1d' ? 365 : 252;
      return {
        instrumentId: item.id,
        pair: item.pair,
        interval,
        benchmarkPair: benchmarkBars ? benchItem.pair : null,
        periodsPerYear,
        source: NORTIVO_CRYPTO_SOURCE,
        candleVenue: mainRes.value.venue,
        asOf: new Date(clock()).toISOString(),
        indicators: computeIndicators(bars),
        risk: computeRiskAnalytics(bars, { benchmarkBars, riskFreeRateAnnual: 0.04, periodsPerYear }),
      };
    },

    async cryptoMicrostructure({ pair, pairs, includeBook = true } = {}) {
      const requested = Array.isArray(pairs) && pairs.length
        ? pairs.map(p => cryptoInstrument(p))
        : pair
          ? [cryptoInstrument(pair)]
          : LIVE_CRYPTO_CATALOG.slice(0, 8);
      const now = clock();

      // 1. Live Kraken Futures perpetual funding rates, predicted funding, basis & open interest (30s batch cache)
      let fundingMap = getCache('cf:kraken');
      if (!fundingMap) {
        fundingMap = new Map();
        try {
          const json = await fetchJson('kraken', 'https://futures.kraken.com/derivatives/api/v3/tickers', 3500);
          for (const t of Array.isArray(json?.tickers) ? json.tickers : []) {
            if (typeof t?.symbol !== 'string' || !t.symbol.startsWith('PF_') || !t.symbol.endsWith('USD')) continue;
            const rawBase = t.symbol.slice(3, -3);
            const base = rawBase === 'XBT' ? 'BTC' : rawBase;
            const mark = posNum(t.markPrice);
            const index = posNum(t.indexPrice);
            if (!mark) continue;
            // Kraken PF_* fundingRate is absolute USD per contract per hour -> divide by markPrice for hourly rate
            const rawFund = Number(t.fundingRate);
            const rawPred = Number(t.fundingRatePrediction);
            const hourlyRate = Number.isFinite(rawFund) ? rawFund / mark : null;
            const predHourly = Number.isFinite(rawPred) ? rawPred / mark : null;
            const annualizedPct = hourlyRate !== null ? Number((hourlyRate * 24 * 365 * 100).toFixed(2)) : null;
            const predictedAnnualizedPct = predHourly !== null ? Number((predHourly * 24 * 365 * 100).toFixed(2)) : null;
            const basisBps = index ? Number((((mark - index) / index) * 10_000).toFixed(2)) : null;
            const oiContracts = nonNegNum(t.openInterest);
            const openInterestUsd = oiContracts !== null ? Math.round(oiContracts * mark) : null;
            const regime = annualizedPct === null ? 'neutral'
              : annualizedPct >= 55 ? 'crowded_long'
              : annualizedPct <= -12 ? 'short_squeeze_fuel'
              : annualizedPct >= 20 ? 'bullish_carry'
              : annualizedPct <= -4 ? 'hedged_bearish'
              : 'neutral';
            fundingMap.set(`${base}-USD`, {
              venue: 'kraken_futures',
              contract: t.symbol,
              fundingAnnualizedPct: annualizedPct,
              predictedFundingAnnualizedPct: predictedAnnualizedPct,
              basisBps,
              openInterestUsd,
              regime,
            });
          }
          if (fundingMap.size) setCache('cf:kraken', fundingMap, 30_000);
        } catch {
          // Derivatives overlay is advisory; spot engine remains 100% operational if unavailable.
        }
      }

      // 2. Live L2 Order Book Imbalance (OBI) & Micro-Price (5s cache per pair)
      const bookEntries = includeBook
        ? await Promise.all(requested.map(async item => {
          const bkKey = `cbk:${item.pair}`;
          const cachedBk = getCache(bkKey);
          if (cachedBk) return [item.pair, cachedBk];
          let book = null;
          if (item.coinbase) {
            try {
              const json = await fetchJson('coinbase', `https://api.exchange.coinbase.com/products/${encodeURIComponent(item.coinbase)}/book?level=2`, 2500);
              const metrics = computeOrderBookMetrics(json?.bids, json?.asks, 10);
              if (metrics) book = { venue: 'coinbase', ...metrics };
            } catch {}
          }
          if (!book && item.krakenRest) {
            try {
              const json = await fetchJson('kraken', `https://api.kraken.com/0/public/Depth?pair=${encodeURIComponent(item.krakenRest)}&count=10`, 2500);
              const hit = krakenEntryFor(json?.result, item);
              const metrics = computeOrderBookMetrics(hit?.row?.bids, hit?.row?.asks, 10);
              if (metrics) book = { venue: 'kraken', ...metrics };
            } catch {}
          }
          if (book) setCache(bkKey, book, 5_000);
          return [item.pair, book];
        }))
        : [];
      const bookMap = new Map(bookEntries);

      const items = requested.map(item => ({
        pair: item.pair,
        symbol: item.base,
        derivatives: fundingMap.get(item.pair) || null,
        orderBook: bookMap.get(item.pair) || null,
      }));
      return {
        asOf: new Date(now).toISOString(),
        source: `${NORTIVO_CRYPTO_SOURCE} · L2 Book & Kraken Perps`,
        items,
        byPair: Object.fromEntries(items.map(it => [it.pair, it])),
      };
    },

    stats() {
      const upstreams = {};
      for (const [name, u] of Object.entries(stats.upstreams)) {
        const sorted = [...u.latencies].sort((a, b) => a - b);
        upstreams[name] = {
          calls: u.calls,
          errors: u.errors,
          p50Ms: percentile(sorted, 50),
          p95Ms: percentile(sorted, 95),
          circuitState: breaker(name).state,
        };
      }
      return {
        pairsSupported: LIVE_CRYPTO_CATALOG.length,
        cacheSize: cache.size,
        cacheHits: stats.cacheHits,
        cacheMisses: stats.cacheMisses,
        upstreams,
      };
    },
  };
}
