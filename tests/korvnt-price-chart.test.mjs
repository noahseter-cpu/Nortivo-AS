import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { MARKET_TAPE_SYMBOLS } from '../netlify/functions/market-edition-data.mjs';
import { archivedLiveMarketsController } from '../scripts/public-pages/live-markets.mjs';
import { monitorReadings, readKorvntSnapshot } from '../scripts/korvnt-monitor.mjs';
import savedMonitor from '../scripts/korvnt-readings.json' with {type:'json'};

test('KORVNT overview matches the eight desks and all weekly positioning points', () => {
  assert.deepEqual(savedMonitor, monitorReadings());
  assert.equal(Object.keys(savedMonitor.desks).length, 8);
  assert.equal(savedMonitor.series.length, 8);
  assert.equal(savedMonitor.dates.length, 52);
  assert.equal(savedMonitor.hourly.length, 48);
});

const file = name => readFile(new URL('../dist/' + name, import.meta.url), 'utf8');

test('KORVNT power comparisons use the same UTC hour on the preceding day', async () => {
  const readings = new Map(readKorvntSnapshot('power').hourly);
  for (const lang of ['en', 'nb']) {
    const html = await file('korvnt/' + lang + '/index.html');
    const values = name => html.match(new RegExp('data-ks-' + name + '="([^"]+)"'))[1].split(',');
    const dates = values('dates');
    const previous = dates.map(date => new Date(Date.parse(date) - 86400000).toISOString());
    assert.equal(dates.length, 24);
    assert.deepEqual(values('series').map(Number), dates.map(date => readings.get(date.slice(0, 13))));
    assert.deepEqual(values('prior').map(Number), previous.map(date => readings.get(date.slice(0, 13))));
  }
});

test('all market tape links have local price series and dated closes at the chart anchor', async () => {
  const page = await file('live-markets/index.html');
  assert.match(page, /id="lm-chart"><section class="lm-prices"/);
  assert.doesNotMatch(page, /data-ck-allow|Load charts and quotes/);
  assert.match(page, /data-ck-open>TradingView settings/);
  const data = page.match(/<script type="application\/json" id="lm-price-data">([^<]+)<\/script>/);
  const { dates, closes } = JSON.parse(data[1]);
  assert.deepEqual(Object.keys(closes).sort(), [...MARKET_TAPE_SYMBOLS].sort());
  assert.deepEqual(dates, [...new Set(dates)].sort());
  assert.ok(dates.length >= 245);
  assert.ok(page.includes('Daily closes in USD through <time datetime="' + dates.at(-1) + '">'));
  for (const ticker of MARKET_TAPE_SYMBOLS) {
    const history = closes[ticker];
    assert.equal(history.length, dates.length);
    assert.ok(history.every(value => Number.isFinite(value) && value > 0));
    const market = ticker === 'SPY' ? 'AMEX' : 'NASDAQ';
    assert.ok(page.includes('data-market="' + market + ':' + ticker + '"'));
    assert.ok(page.includes('<span>' + ticker + '</span>$' + history.at(-1).toFixed(2)));
  }
});

test('local price controller is built without modifying the archive consent defaults or requiring another origin', async () => {
  for (const name of ['consent', 'markets']) {
    const original = await file('market-edition/assets/' + name + '.js');
    assert.equal(await file('live-markets/' + name + '.js'), archivedLiveMarketsController(name, original));
  }
  const controller = await readFile(new URL('../scripts/korvnt-price-chart.js', import.meta.url), 'utf8');
  assert.doesNotMatch(controller, /\bfetch\(|localStorage|sessionStorage|https?:\/\//);
});
