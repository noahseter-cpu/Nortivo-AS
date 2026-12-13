// Matched spot-market study. Public USD bars only. No symbol substitutions,
// carry-forward prices, venue splicing, account data or authenticated requests.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { normalizeCryptoCandles } from '../netlify/product/crypto-data.mjs';

const directory = fileURLToPath(new URL('../.local/engine/venues/', import.meta.url));
const sources = { coinbase: 'Coinbase Exchange', kraken: 'Kraken', alpaca: 'Alpaca US' };
const symbols = {
  'BTC-USD': { kraken: 'XBTUSD', result: 'XXBTZUSD', alpaca: 'BTC/USD' },
  'ETH-USD': { kraken: 'ETHUSD', result: 'XETHZUSD', alpaca: 'ETH/USD' },
  'SOL-USD': { kraken: 'SOLUSD', result: 'SOLUSD', alpaca: 'SOL/USD' },
};
const pairs = Object.keys(symbols);
const intervalMs = 86_400_000;
const start = Date.parse('2025-01-01T00:00:00Z');
const end = Date.parse('2026-12-12T00:00:00Z');
const days = (end - start) / intervalMs;
const iso = time => new Date(time).toISOString();

function check(valid, reason = 'Invalid venue data') {
  if (!valid) throw new Error(reason);
}

function verify(provider, data) {
  check(end <= Date.now() && Object.hasOwn(sources, provider));
  check(data?.source === sources[provider] && data.intervalMs === intervalMs && Object.keys(data).length === 3);
  check(data.series && Object.keys(data.series).length === pairs.length);
  for (const pair of pairs) {
    const bars = data.series[pair];
    check(Array.isArray(bars) && bars.length === days, pair + ' incomplete daily coverage');
    // Overlap the adjacent page to validate the 112-day remainder without
    // padding. Exact UTC timestamps are checked across the whole series.
    for (let right = days; right > 0; right -= 299) {
      const left = Math.max(0, right - 299);
      const rows = bars.slice(left, left + 299).map((bar, i) => {
        check(bar?.time === start + (left + i) * intervalMs && Object.keys(bar).length === 6,
          pair + ' invalid UTC sequence');
        return [bar.time / 1000, bar.low, bar.high, bar.open, bar.close, bar.volume];
      });
      check(normalizeCryptoCandles(rows, intervalMs, start + (left + 299) * intervalMs).length === 299);
    }
  }
  return data;
}

function readCache(dir, provider) {
  let data;
  try { data = JSON.parse(readFileSync(join(dir, provider + '.json'), 'utf8')); }
  catch { throw new Error('Cannot read ' + provider + ' cache.'); }
  return verify(provider, data);
}

export function loadVenues(dir = directory) {
  return Object.keys(sources).filter(provider => provider !== 'alpaca' || existsSync(join(dir, provider + '.json')))
    .map(provider => readCache(dir, provider));
}

// https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-candles
async function coinbase(pair, read) {
  const bars = [];
  for (let to = end; to > start; to -= 299 * intervalMs) {
    const from = to - 299 * intervalMs;
    const url = new URL('https://api.exchange.coinbase.com/products/' + pair + '/candles');
    url.search = new URLSearchParams({ granularity: '86400', start: iso(from), end: iso(to) });
    const full = normalizeCryptoCandles(await read(url), intervalMs, to);
    check(full.length === 299, pair + ' incomplete Coinbase page');
    bars.unshift(...full.filter(b => b.time >= start));
  }
  return bars;
}

function decimal(text) {
  check(typeof text === 'string' && /^\d+(?:\.\d+)?$/.test(text), 'Invalid Kraken decimal');
  return Number(text);
}

// https://docs.kraken.com/api-reference/market-data/get-ohlc-data
async function kraken(pair, read) {
  const key = symbols[pair];
  const url = new URL('https://api.kraken.com/0/public/OHLC');
  url.search = new URLSearchParams({ pair: key.kraken, interval: '1440', since: String((start - intervalMs) / 1000) });
  const reply = await read(url);
  check(Array.isArray(reply?.error) && !reply.error.length, 'Kraken returned an error');
  const rows = reply.result?.[key.result];
  check(Array.isArray(rows) && rows.length >= days + 1 && rows.length <= 721, pair + ' incomplete Kraken window');
  // Kraken always appends a forming candle. Exclude it even when a stale
  // response would make its timestamp look eligible for this date window.
  const forming = rows.at(-1)?.[0] * 1000;
  check(Number.isSafeInteger(forming) && forming >= end && forming <= Date.now() &&
    forming % intervalMs === 0, pair + ' invalid Kraken cutoff');
  return rows.slice(0, -1).filter(row => row?.[0] * 1000 >= start && row[0] * 1000 < end).map(row => {
    check(Array.isArray(row) && row.length === 8 && Number.isSafeInteger(row[0]));
    const [epoch, open, high, low, close, , volume] = row;
    return { time: epoch * 1000, open: decimal(open), high: decimal(high), low: decimal(low),
      close: decimal(close), volume: decimal(volume) };
  });
}

// https://alpaca.markets/sdks/python/market_data.html
// https://docs.alpaca.markets/us/reference/cryptobars-1
async function alpaca(read) {
  const url = new URL('https://data.alpaca.markets/v1beta3/crypto/us/bars');
  url.search = new URLSearchParams({ symbols: pairs.map(p => symbols[p].alpaca).join(','),
    timeframe: '1Day', start: iso(start), end: iso(end - 1000), sort: 'asc', limit: '10000' });
  const reply = await read(url);
  check(reply?.bars && !reply.next_page_token, 'Incomplete Alpaca response');
  const series = {};
  for (const pair of pairs) {
    const rows = reply.bars[symbols[pair].alpaca];
    check(Array.isArray(rows), pair + ' missing Alpaca series');
    series[pair] = rows.map(row => {
      check(typeof row?.t === 'string' && row.t.endsWith('Z'), 'Invalid Alpaca timestamp');
      return { time: Date.parse(row.t), open: row.o, high: row.h, low: row.l, close: row.c, volume: row.v };
    });
  }
  return series;
}

// Networking is injected so importing the module is offline by default.
export async function fetchVenue(provider, read) {
  check(end <= Date.now() && Object.hasOwn(sources, provider) && typeof read === 'function');
  const series = provider === 'alpaca' ? await alpaca(read) : {};
  if (provider !== 'alpaca') {
    const obtain = provider === 'kraken' ? kraken : coinbase;
    for (const pair of pairs) series[pair] = await obtain(pair, read);
  }
  return verify(provider, { source: sources[provider], intervalMs, series });
}

async function populate() {
  let requested = false;
  async function read(url) {
    if (requested) await delay(1000);
    requested = true;
    const response = await fetch(url, { method: 'GET', credentials: 'omit', redirect: 'error',
      headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    try { return await response.json(); } catch { throw new Error('Invalid JSON response'); }
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  for (const provider of Object.keys(sources)) {
    const path = join(directory, provider + '.json');
    if (existsSync(path)) { readCache(directory, provider); continue; }
    let data;
    try { data = await fetchVenue(provider, read); }
    catch (error) {
      console.error(provider + ' skipped. ' + error.message);
      continue;
    }
    writeFileSync(path, JSON.stringify(data), { flag: 'wx', mode: 0o600, flush: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length > 1 || args.length && args[0] !== '--fetch') {
    throw new Error('Usage: node scripts/crypto-venues.mjs [--fetch]');
  }
  if (args.length) await populate();
  for (const data of loadVenues()) {
    console.log(JSON.stringify({ source: data.source, intervalMs, start: iso(start), endExclusive: iso(end),
      counts: Object.fromEntries(pairs.map(pair => [pair, data.series[pair].length])) }));
  }
}
