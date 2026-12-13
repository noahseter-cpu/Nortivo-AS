// Private research only. The fixed UTC end keeps the previously studied period
// out of the sample. Only an explicit --fetch contacts the public candles feed.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { CRYPTO_PAIRS, normalizeCryptoCandles } from '../netlify/product/crypto-data.mjs';

const directory = new URL('../.local/engine/', import.meta.url);
const cache = new URL('daily-history.json', directory);
const source = 'Coinbase Exchange';
const intervalMs = 86_400_000;
const start = Date.parse('2021-09-01T00:00:00Z');
const end = Date.parse('2026-06-15T00:00:00Z');
const days = (end - start) / intervalMs;
const iso = time => new Date(time).toISOString();

function check(valid) {
  if (!valid) throw new Error('Invalid daily history or incomplete UTC coverage.');
}

function* pages() {
  // 299 completed days leave room for the inclusive end bucket. The oldest
  // 253 days fit the normalizer's minimum, including for SOL.
  for (let to = end; to > start;) {
    const from = Math.max(start, to - 299 * intervalMs);
    yield { from, to, count: (to - from) / intervalMs };
    to = from;
  }
}

function verify(data) {
  check(end <= Date.now() && data?.source === source && data.intervalMs === intervalMs);
  check(Object.keys(data).length === 3 && data.series && Object.keys(data.series).length === CRYPTO_PAIRS.length);
  for (const pair of CRYPTO_PAIRS) {
    const bars = data.series[pair];
    check(Array.isArray(bars) && bars.length === days);
    for (const { from, to, count } of pages()) {
      const offset = (from - start) / intervalMs;
      const rows = bars.slice(offset, offset + count).map((bar, i) => {
        check(bar?.time === from + i * intervalMs && Object.keys(bar).length === 6);
        return [bar.time / 1000, bar.low, bar.high, bar.open, bar.close, bar.volume];
      });
      check(normalizeCryptoCandles(rows, intervalMs, to).length === count);
    }
  }
  return data;
}

export function loadHistory(path = cache) {
  let data;
  try {
    data = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new Error('Cannot read the private daily history cache.');
  }
  return verify(data);
}

export async function fetchHistory({ fetcher = fetch, pause = delay } = {}) {
  check(end <= Date.now());
  const series = {};
  let requested = false;
  for (const pair of CRYPTO_PAIRS) {
    const bars = [];
    for (const { from, to, count } of pages()) {
      const url = new URL('https://api.exchange.coinbase.com/products/' + pair + '/candles');
      url.searchParams.set('granularity', '86400');
      url.searchParams.set('start', iso(from));
      url.searchParams.set('end', iso(to));
      if (requested) await pause(1000);
      requested = true;
      const response = await fetcher(url, {
        method: 'GET', credentials: 'omit', redirect: 'error',
        headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error(pair + ' ' + iso(to) + ' HTTP ' + response.status + '. Download stopped.');
      let rows;
      try { rows = await response.json(); } catch { throw new Error('Invalid candle response.'); }
      const page = normalizeCryptoCandles(rows, intervalMs, to).filter(bar => bar.time >= from);
      check(page.length === count && page[0].time === from);
      bars.unshift(...page);
    }
    series[pair] = bars;
  }
  return verify({ source, intervalMs, series });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length > 1 || args.length && args[0] !== '--fetch') {
    throw new Error('Usage: node scripts/crypto-history.mjs [--fetch]');
  }
  if (args.length && !existsSync(cache)) {
    const data = await fetchHistory();
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    writeFileSync(cache, JSON.stringify(data), { flag: 'wx', mode: 0o600, flush: true });
  }
  const history = loadHistory();
  console.log(JSON.stringify({
    source: history.source, intervalMs, start: iso(start), endExclusive: iso(end),
    counts: Object.fromEntries(CRYPTO_PAIRS.map(pair => [pair, history.series[pair].length])),
  }));
}
