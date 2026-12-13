import assert from 'node:assert/strict';
import test from 'node:test';
import { stockFundamentals } from '../netlify/product/stock-fundamentals.mjs';

const now = Date.parse('2026-12-12T12:00:00Z');
const none = { filing: null, holdings: null };
const metrics = item => Object.fromEntries(item.metrics.map(({ label, value }) => [label, value]));

test('selected annual comparisons use the same dated 10-K and preserve the income basis', () => {
  const { filing } = stockFundamentals('XNAS:AAPL:USD', now);
  assert.equal(filing.period, '2026-09-26');
  assert.match(filing.url, /320193\/000032019326000026\/aapl-20260926\.htm$/);
  assert.deepEqual(metrics(filing), {
    'Revenue YoY': '+15.1%', 'Net income YoY': '+18.0%', 'Operating margin': '33.0%', 'Margin change YoY': '+1.0 pp',
  });
  const tesla = stockFundamentals('TSLA', now).filing;
  assert.equal(metrics(tesla)['Revenue YoY'], '-2.9%');
  assert.equal(metrics(tesla)['Net income YoY'], '-46.5%');
  assert.match(tesla.note, /common stockholders/);
});

test('a period end never releases a later annual report or its comparative figures', () => {
  for (const symbol of ['AAPL', 'MSFT', 'GOOGL', 'AMZN', 'NVDA', 'TSLA', 'META']) {
    const { filing, holdings } = stockFundamentals(symbol, now);
    assert.ok(filing && holdings);
    for (const item of [filing, holdings]) {
      assert.deepEqual(Object.keys(item).sort(), ['availableAt', 'metrics', 'note', 'period', 'source', 'url']);
      assert.equal(new URL(item.url).origin, 'https://www.sec.gov');
      assert.ok(Date.parse(item.period) < Date.parse(item.availableAt));
      assert.ok(Date.parse(item.availableAt) <= now);
      assert.ok(item.metrics.every(m => typeof m.label === 'string' && typeof m.value === 'string' && !/NaN|Infinity/.test(m.value)));
    }
    const cutoff = Date.parse(filing.availableAt);
    assert.equal(stockFundamentals(symbol, Date.parse(filing.period)).filing, null);
    assert.equal(stockFundamentals(symbol, cutoff - 1).filing, null);
    assert.deepEqual(stockFundamentals(symbol, cutoff).filing, filing);
  }
  assert.equal(stockFundamentals('AAPL', Date.parse('2026-11-04T04:59:59Z')).filing, null);
  assert.equal(stockFundamentals('AAPL', Date.parse('2026-11-04T05:00:00Z')).filing.availableAt, '2026-11-04T05:00:00.000Z');
});

test('13F disclosure lag, latest available quarter and single-manager scope', () => {
  const q2 = Date.parse('2026-08-15T05:00:00Z'), q3 = Date.parse('2026-11-17T05:00:00Z');
  assert.equal(stockFundamentals('AAPL', q2 - 1).holdings, null);
  const old = stockFundamentals('AAPL', q2).holdings;
  assert.equal(old.period, '2026-06-30');
  assert.match(old.url, /000135069426000003\/xslForm13F_X02\/infotable.xml$/);
  assert.deepEqual(metrics(old), { Shares: '364,377', 'Reported value': '$105,436,129' });
  assert.deepEqual(stockFundamentals('AAPL', q3 - 1).holdings, old);
  const recent = stockFundamentals('AAPL', q3).holdings;
  assert.equal(recent.period, '2026-09-30');
  assert.match(recent.url, /000135069426000004\/xslForm13F_X02\/infotable.xml$/);
  assert.match(recent.source, /Bridgewater Associates.*13F-HR/);
  assert.match(recent.note, /47 days after quarter-end.*One manager/);
  assert.deepEqual(metrics(recent), { Shares: '254,821', 'Reported value': '$84,860,489', 'Shares QoQ': '-30.1%' });
});

test('separate classes, missing earlier positions and undated shareholder reports stay distinct', () => {
  const alphabet = stockFundamentals('GOOGL', now).holdings;
  assert.equal(metrics(alphabet).Shares, '460,233');
  assert.match(alphabet.note, /Class A/);
  assert.deepEqual(stockFundamentals('GOOG', now), none);
  assert.equal(stockFundamentals('TSLA', Date.parse('2026-11-16T17:00:00Z')).holdings, null);
  assert.deepEqual(metrics(stockFundamentals('TSLA', now).holdings), { Shares: '7,220', 'Reported value': '$2,561,728' });
  const spy = stockFundamentals('ARCX:SPY:USD', now);
  assert.equal(spy.filing, null);
  assert.equal(metrics(spy.holdings).Units, '3,403,317');
});

test('unknown or mismatched listings, invalid clocks and dates before coverage return no evidence', () => {
  for (const id of ['XYZ', 'XNAS:SPY:USD', 'XNYS:AAPL:USD', 'XNAS:MSFT:EUR', 'constructor', '__proto__', '', {}, null]) {
    assert.deepEqual(stockFundamentals(id, now), none);
  }
  for (const t of [undefined, NaN, Infinity, null, 'today', Date.parse('2025-12-31T00:00:00Z')]) {
    assert.deepEqual(stockFundamentals('AAPL', t), none);
  }
  assert.deepEqual(stockFundamentals('XNAS:MSFT:USD', now), stockFundamentals('MSFT', now));
});
