import { fail, isLocalRuntime } from '../terminal/security.mjs';
import { createProviderTransport } from './providers-core.mjs';

export const CRYPTO_PAIRS = Object.freeze(['BTC-USD', 'ETH-USD', 'SOL-USD']);
const seconds = Object.freeze({ '5m': 300, '15m': 900, '1h': 3600 });
export const CRYPTO_INTERVALS = Object.freeze(Object.keys(seconds));
const MIN_BARS = 250;
const MAX_ROWS = 300;

// The shared equity helper requires US market permissions. These permissions
// cover a separate source and derived analytics, never brokerage or AI export.
function feedSettings(env, fetcher, now) {
  const feed = env.PRODUCT_CRYPTO_FEED;
  const simulated = feed === 'fixture' && isLocalRuntime(env) && typeof fetcher === 'function' && fetcher !== globalThis.fetch;
  if (!simulated && feed !== 'coinbase') {
    fail('INTEGRATION_NOT_CONFIGURED', 'Crypto spot history is not enabled.', 503);
  }
  if (isLocalRuntime(env)) return { simulated, cacheSeconds: 3600, validUntil: Infinity };
  let evidence;
  try { evidence = JSON.parse(env.PRODUCT_PROVIDER_RIGHTS_JSON)?.crypto; } catch { /* Deny absent evidence. */ }
  const validUntil = Date.parse(evidence?.validUntil);
  if (evidence?.provider !== feed || typeof evidence.documentRef !== 'string' || evidence.documentRef.trim().length < 8 ||
      !Array.isArray(evidence.markets) || !evidence.markets.includes('crypto') ||
      evidence.externalDisplay !== true || evidence.nonDisplay !== true || evidence.derivedWorks !== true ||
      evidence.delayMinutes !== 0 || !(validUntil > now)) {
    fail('COMMERCIAL_PERMISSION_REQUIRED', 'Crypto history and research require current provider permissions.', 503);
  }
  const cacheSeconds = Number.isInteger(evidence.cacheSeconds) ? Math.max(0, Math.min(evidence.cacheSeconds, 3600)) : 0;
  return { simulated: false, cacheSeconds, validUntil };
}

function invalid() { fail('PROVIDER_INVALID_DATA', 'Invalid or incomplete crypto candle history.', 502); }

// Coinbase returns bucket starts in seconds, usually newest first. It can
// omit intervals with no ticks, include a live bucket and return earlier
// buckets than requested. Never impute an open, high, low, close or volume.
export function normalizeCryptoCandles(rows, intervalMs, cutoff) {
  if (!Array.isArray(rows) || rows.length > MAX_ROWS || !Number.isSafeInteger(intervalMs) || intervalMs <= 0 ||
      !Number.isSafeInteger(cutoff) || cutoff % intervalMs !== 0) invalid();
  const bars = [];
  let previous, direction;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 6) invalid();
    const [epoch, low, high, open, close, volume] = row;
    const time = epoch * 1000;
    if (!Number.isSafeInteger(epoch) || !Number.isSafeInteger(time) || time <= 0 || time % intervalMs || time > cutoff) invalid();
    if (previous !== undefined) {
      const sign = Math.sign(time - previous);
      if (!sign || direction && direction !== sign) invalid();
      direction = sign;
    }
    previous = time;
    if (time === cutoff || time < cutoff - (MAX_ROWS - 1) * intervalMs) continue;
    if (![low, high, open, close, volume].every(v => Number.isFinite(v) && v > 0 && v <= Number.MAX_SAFE_INTEGER) ||
        low > Math.min(open, close) || high < Math.max(open, close)) invalid();
    bars.push({ time, open, high, low, close, volume });
  }
  if (direction === -1) bars.reverse();
  if (bars.length < MIN_BARS) invalid();
  if (bars.at(-1).time + intervalMs !== cutoff) {
    fail('PROVIDER_STALE', 'The latest completed crypto candle is missing.', 503);
  }
  for (let i = 1; i < bars.length; i++) {
    if (bars[i].time - bars[i - 1].time !== intervalMs) invalid();
  }
  return bars;
}

// A later asynchronous account check can outlast the candle or licence that
// was valid when the provider returned. Check again before consuming the data.
export function requireCurrentCryptoHistory({env,fetcher=fetch},data,now){
  feedSettings(env,fetcher,now);
  const step=seconds[data.interval]*1000,cutoff=Math.floor(now/step)*step;
  if(data.intervalMs!==step||Date.parse(data.asOf)!==cutoff||data.bars?.at(-1)?.time!==cutoff-step)
    fail('PROVIDER_STALE','A new candle has closed. Refresh the crypto history.',503);
}

export async function readCryptoCandles({ env, store, clock = Date.now, fetcher = fetch }, { pair, interval } = {}) {
  if (!CRYPTO_PAIRS.includes(pair)) fail('UNSUPPORTED_INSTRUMENT', 'Choose a supported crypto spot pair.', 400);
  if (!CRYPTO_INTERVALS.includes(interval)) fail('INVALID_TIMEFRAME', 'Choose a supported crypto interval.', 400);
  const now = clock(), intervalMs = seconds[interval] * 1000;
  const rights = feedSettings(env, fetcher, now);
  const cutoff = Math.floor(now / intervalMs) * intervalMs;
  const url = new URL('https://api.exchange.coinbase.com/products/' + pair + '/candles');
  url.searchParams.set('granularity', String(seconds[interval]));
  url.searchParams.set('start', new Date(cutoff - (MAX_ROWS - 1) * intervalMs).toISOString());
  url.searchParams.set('end', new Date(cutoff).toISOString());

  // Bucket boundaries participate in the shared request digest. A new close
  // always causes a read, even if the previous request was seconds ago.
  const transport = createProviderTransport({ env, store, fetcher, clock, customerReads: true });
  const result = await transport.request({
    provider: rights.simulated ? 'crypto-fixture' : 'coinbase', capability: 'crypto',
    url: url.href, ttl: seconds[interval], maxBytes: 128000,
    rights: { ...rights, ready: true, schema: 'spot-candles-v1' },
    normalize: (rows, receivedAt) => ({
      pair, interval, intervalMs, bars: normalizeCryptoCandles(rows, intervalMs, cutoff),
      source: rights.simulated ? 'Simulated · Local preview' : 'Coinbase Exchange',
      sourceUrl: rights.simulated ? null : url.href,
      receivedAt: new Date(receivedAt).toISOString(), asOf: new Date(cutoff).toISOString(),
      freshness: rights.simulated ? 'simulated' : 'current', executionEligible: false,
    }),
  });
  const current = clock();
  if (current >= rights.validUntil) fail('COMMERCIAL_PERMISSION_REQUIRED', 'Crypto feed permissions expired.', 503);
  if (Math.floor(current / intervalMs) * intervalMs !== cutoff || Date.parse(result.asOf) !== cutoff) {
    fail('PROVIDER_STALE', 'A new candle has closed. Refresh the crypto history.', 503);
  }
  return result;
}
