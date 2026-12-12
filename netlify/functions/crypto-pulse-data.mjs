import { createTransport } from '../../services/market-data/transport.mjs';
import { jsonResponse } from '../../services/security-core/src/headers.mjs';
import { createResearchCache } from '../research/cache.mjs';

const endpoint = '/api/crypto-pulse';
const provider = 'mempool';
const providerOrigin = 'https://mempool.space';
const publicOrigins = new Set(['https://nortivo.no', 'https://www.nortivo.no']);
const quantiles = [0, 0.10, 0.25, 0.50, 0.75, 0.90, 1];
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;
const nonnegativeInteger = value => Number.isSafeInteger(value) && value >= 0;
const nonnegativeNumber = value => Number.isFinite(value) && value >= 0;

function normalizeMempool(body) {
  if (!nonnegativeInteger(body?.count) || !nonnegativeInteger(body.vsize)) return null;
  return { count: body.count, vsize: body.vsize };
}

function normalizeFees(body) {
  if (!Array.isArray(body) || body.length === 0 || body.length > 20) return null;
  const bands = body.map(block => {
    if (!Number.isFinite(block?.blockVSize) || block.blockVSize <= 0 || !nonnegativeNumber(block.totalFees) ||
      !Array.isArray(block.feeRange) || block.feeRange.length < 2 || block.feeRange.length > 100 ||
      !block.feeRange.every(nonnegativeNumber)) return null;
    const feeRange = block.feeRange.length === quantiles.length
      ? block.feeRange
      : quantiles.map(percentile => block.feeRange[Math.round((block.feeRange.length - 1) * percentile)]);
    return { blockVSize: block.blockVSize, totalFees: block.totalFees, feeRange };
  });
  return bands.every(Boolean) ? bands : null;
}

function normalizeBlocks(body) {
  if (!Array.isArray(body) || body.length === 0 || body.length > 20) return null;
  const blocks = body.map(block => {
    if (!positiveInteger(block?.height) || !positiveInteger(block.timestamp) || !positiveInteger(block.tx_count)) return null;
    const { height, timestamp, tx_count } = block;
    const pool = block.extras?.pool?.name;
    const name = typeof pool === 'string' && /^[\p{L}\p{M}\p{N} ._@!()+-]{1,90}$/u.test(pool.trim()) ? pool.trim() : 'an unidentified miner';
    const reward = block.extras?.reward;
    const totalFees = block.extras?.totalFees;
    return { height, timestamp, tx_count, extras: {
      pool: { name },
      reward: nonnegativeInteger(reward) ? reward : 0,
      totalFees: nonnegativeInteger(totalFees) ? totalFees : 0,
    } };
  });
  return blocks.every(Boolean) ? blocks : null;
}

function normalizeRecent(body) {
  if (!Array.isArray(body) || body.length > 20) return null;
  return body.filter(tx => typeof tx?.txid === 'string' && /^[a-f0-9]{64}$/.test(tx.txid) &&
      nonnegativeInteger(tx.fee) && positiveInteger(tx.vsize) && nonnegativeInteger(tx.value))
    .slice(0, 12)
    .map(({ txid, fee, vsize, value }) => ({ txid, fee, vsize, value }));
}

const feeds = new Map([
  ['/mempool', { normalize: normalizeMempool, ttl: 30 }],
  ['/mempool/recent', { normalize: normalizeRecent, ttl: 6 }],
  ['/v1/fees/mempool-blocks', { normalize: normalizeFees, ttl: 30 }],
  ['/v1/blocks', { normalize: normalizeBlocks, ttl: 20 }],
  ['/blocks/tip/height', { normalize: value => positiveInteger(value) ? value : null, ttl: 12 }],
]);

export const config = { path: '/api/crypto-pulse/*' };

export function createCryptoPulseData({ fetcher = fetch, clock = Date.now, previewOrigin, publicData = false } = {}) {
  if (previewOrigin && !/^http:\/\/nortivo\.localhost:[0-9]{4,5}$/.test(previewOrigin)) {
    throw new Error('Crypto data fixtures require a Nortivo loopback origin.');
  }
  const transport = createTransport({ store: createResearchCache(clock), fetcher, clock, timeoutMs: 3000 });
  return async function cryptoPulseData(request) {
    const url = new URL(request.url);
    const https = !previewOrigin;
    if ((previewOrigin ? url.origin !== previewOrigin : !publicOrigins.has(url.origin)) || url.username || url.password) {
      return jsonResponse(404, { error: 'Data feed not found.' }, { https });
    }
    if (request.method !== 'GET') return jsonResponse(405, { error: 'Use GET.' }, { https, allow: 'GET' });
    const origin = request.headers.get('origin'), fetchSite = request.headers.get('sec-fetch-site');
    if ((origin && origin !== url.origin) || ['cross-site', 'same-site'].includes(fetchSite)) {
      return jsonResponse(403, { error: 'Use the Nortivo Crypto Pulse page.' }, { https });
    }
    const path = url.pathname.slice(endpoint.length);
    const feed = url.pathname.startsWith(endpoint + '/') && !url.search && feeds.get(path);
    if (!feed) return jsonResponse(404, { error: 'Data feed not found.' }, { https });
    try {
      const result = await transport.request({ provider, url: providerOrigin + '/api' + path, ttlMs: feed.ttl * 1000, maxBytes: 350_000 });
      const value = feed.normalize(result.body);
      if (value === null) throw new Error('Invalid market data.');
      const response = jsonResponse(200, value, { https });
      if (previewOrigin) {
        response.headers.set('X-Nortivo-Crypto-Source', publicData ? 'mempool.space' : 'local-fixture');
      } else {
        const ttl = Math.max(1, feed.ttl - Math.floor(result.cache.ageMs / 1000));
        response.headers.set('Cache-Control', `public, max-age=${ttl}`);
        response.headers.set('Netlify-CDN-Cache-Control', `public, durable, s-maxage=${ttl}`);
        response.headers.set('X-Nortivo-Crypto-Source', 'mempool.space');
      }
      return response;
    } catch (error) {
      const rateLimited = error?.code === 'rate_limited';
      return jsonResponse(rateLimited ? 429 : 503, { error: 'Bitcoin data is temporarily unavailable.' },
        { https, retryAfter: rateLimited ? Math.max(1, error.details?.retryAfterSeconds || 6) : 12 });
    }
  };
}

export default createCryptoPulseData();
