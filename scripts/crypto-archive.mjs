// Independent, fixed UTC sample preceding the three-pair study. Only --fetch
// contacts the public candles endpoint. Neither CLI mode prints market values.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { normalizeCryptoCandles } from '../netlify/product/crypto-data.mjs';

const directory = new URL('../.local/engine/', import.meta.url);
const cache = new URL('daily-archive.json', directory);
const reserveCache = new URL('cross-asset.json', directory);
const source = 'Coinbase Exchange';
const pairs = ['BTC-USD', 'ETH-USD'];
const intervalMs = 86_400_000;
const start = Date.parse('2017-01-01T00:00:00Z');
const end = Date.parse('2021-09-01T00:00:00Z');
const original = {pairs,start,end};
const reserve = {
  pairs:['LTC-USD','BCH-USD','LINK-USD'],start:Date.parse('2020-01-01T00:00:00Z'),
  end:Date.parse('2026-12-12T00:00:00Z'),
};
const pageDays = 299;
const iso = time => new Date(time).toISOString();

function check(valid) {
  if (!valid) throw new Error('Invalid daily archive or incomplete UTC coverage.');
}

function verify(data,{start,end,pairs}) {
  const days=(end-start)/intervalMs;
  check(end <= Date.now() && data?.source === source && data.intervalMs === intervalMs);
  check(Object.keys(data).length === 3 && data.series && Object.keys(data.series).length === pairs.length);
  for (const pair of pairs) {
    const bars = data.series[pair];
    check(Array.isArray(bars) && bars.length === days);
    // Only the sampled dates are stored. Overlap the adjacent page to keep
    // the oldest validation window above the normalizer's 250-bar minimum.
    for (let right = days; right > 0; right -= pageDays) {
      const left = Math.max(0, right - pageDays);
      const rows = bars.slice(left, left + pageDays).map((bar, i) => {
        check(bar?.time === start + (left + i) * intervalMs && Object.keys(bar).length === 6);
        return [bar.time / 1000, bar.low, bar.high, bar.open, bar.close, bar.volume];
      });
      const cutoff = start + (left + pageDays) * intervalMs;
      check(normalizeCryptoCandles(rows, intervalMs, cutoff).length === pageDays);
    }
  }
  return data;
}

export function loadArchive(path = cache) {return load(path,original);}
export function loadReserve(path = reserveCache) {return load(path,reserve);}
function load(path,setting) {
  let data;
  try {
    data = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new Error('Cannot read the private daily archive.');
  }
  return verify(data,setting);
}

export const fetchArchive=options=>fetchDays(original,options);
export const fetchReserve=options=>fetchDays(reserve,options);
async function fetchDays(setting,{fetcher=fetch,pause=delay}={}) {
  const {start,end,pairs}=setting;
  check(end <= Date.now());
  const series = {};
  let requested = false;
  for (const pair of pairs) {
    const bars = [];
    for (let to = end; to > start; to -= pageDays * intervalMs) {
      const from = to - pageDays * intervalMs;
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
      // Drop pre-sample buckets only after normalizing the full page.
      const page = normalizeCryptoCandles(rows, intervalMs, to).filter(bar => bar.time >= start);
      check(page[0]?.time === Math.max(start, from));
      bars.unshift(...page);
    }
    series[pair] = bars;
  }
  return verify({ source, intervalMs, series },setting);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if(args.length===1&&args[0]==='--reserve'){
    if(!existsSync(reserveCache)){
      const data=await fetchReserve();
      mkdirSync(directory,{recursive:true,mode:0o700});
      writeFileSync(reserveCache,JSON.stringify(data),{flag:'wx',mode:0o600,flush:true});
    }
    const tape=loadReserve();
    console.log('Reserve counts',Object.values(tape.series).map(b=>b.length));
  }else{
  if (args.length > 1 || args.length && args[0] !== '--fetch') {
    throw new Error('Usage: node scripts/crypto-archive.mjs [--fetch]');
  }
  if (args.length && !existsSync(cache)) {
    const data = await fetchArchive();
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    writeFileSync(cache, JSON.stringify(data), { flag: 'wx', mode: 0o600, flush: true });
  }
  const archive = loadArchive();
  console.log(JSON.stringify({
    source: archive.source, intervalMs, start: iso(start), endExclusive: iso(end),
    counts: Object.fromEntries(pairs.map(pair => [pair, archive.series[pair].length])),
  }));
}
}
