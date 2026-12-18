import { createCryptoPulseData } from '../netlify/functions/crypto-pulse-data.mjs';

export function createPreviewCryptoPulseData(previewOrigin) {
  const height = 911_100;
  const timestamp = Math.floor(Date.now() / 1000) - 100;
  const fees = [1.4, 2.4, 3.2, 4.4, 6.0, 7.5, 12.1];
  const data = new Map([
    ['/api/mempool', { count: 18_230, vsize: 9_950_000 }],
    ['/api/mempool/recent', []],
    ['/api/v1/fees/mempool-blocks', Array.from({ length: 8 }, (_, index) => ({
      blockVSize: 1_000_000 - index * 35_000,
      totalFees: 145_300 - index * 12_000,
      feeRange: fees.map(fee => fee * (1 - index / 11)),
    }))],
    ['/api/v1/blocks', Array.from({ length: 10 }, (_, index) => ({
      height: height - index, timestamp: timestamp - index * 590, tx_count: 2019 - index * 35,
      extras: { pool: { name: 'Local fixture' }, reward: 312_543_878, totalFees: 43_878 },
    }))],
    ['/api/blocks/tip/height', height],
  ]);
  return createCryptoPulseData({ previewOrigin, fetcher: async address => {
    const { origin, pathname } = new URL(address);
    if (origin !== 'https://mempool.space' || !data.has(pathname)) throw Error('Unknown local feed.');
    return Response.json(data.get(pathname));
  } });
}

// Local-only exchange-shaped rows. Index prices by absolute candle time so a
// refresh adds one observation without rewriting the paper ledger's history.
export function previewCryptoCandles(url) {
  const pair = /^\/products\/(BTC|ETH|SOL)-USD\/candles$/.exec(url.pathname)?.[1];
  const step = Number(url.searchParams.get('granularity'));
  const end = Date.parse(url.searchParams.get('end')) / 1000;
  if (url.origin !== 'https://api.exchange.coinbase.com' || !pair ||
      ![300, 900, 3600].includes(step) || !Number.isSafeInteger(end) || end % step !== 0)
    throw Error('Unsupported preview candle request.');
  const base = { BTC: 67000, ETH: 2450, SOL: 146 }[pair];
  const price = t => base * (1 + .025 * Math.sin(t / 16000) + .011 * Math.cos(t / 3700) + .003 * Math.sin(t / 600));
  return Array.from({length:299}, (_, index) => {
    const time = end - (index + 1) * step;
    const open = price(time), close = price(time + step);
    return [time, Math.min(open,close) * .999, Math.max(open,close) * 1.001, open, close,
      100 + 50 * Math.sin(time / 1300)];
  });
}
