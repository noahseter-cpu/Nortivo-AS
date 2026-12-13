import test from 'node:test';
import assert from 'node:assert/strict';
import { chartDiagnostics } from '../netlify/product/stock-quant.mjs';

const bar = (close, volume = 100) => ({open:close, high:close, low:close, close, volume});
const near = (actual, expected) => assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < 1e-9,
  `Expected ${expected}, received ${actual}`);

test('constant compound growth and decay have perfect log fits and zero realized volatility', () => {
  for (const factor of [1.02, 0.98]) {
    const bars = Array.from({length:20}, (_, i) => bar(12 * factor ** i));
    const result = chartDiagnostics(bars);
    assert.equal(result.count, 20);
    near(result.slopePct, 100 * (factor - 1));
    assert.equal(result.rSquared, 1);
    assert.equal(result.volatilityPct, 0);
    assert.equal(result.efficiency, 1);
  }
});

test('six alternating closes use all five log returns and sample variance', () => {
  const result = chartDiagnostics([1, 2, 1, 2, 1, 2].map(price => bar(price)));
  // For log closes [0,L,0,L,0,L], centered sums are 17.5, 1.5L and 1.5L².
  assert.equal(result.count, 6);
  near(result.slopePct, 100 * (2 ** (3 / 35) - 1));
  near(result.rSquared, 3 / 35);
  near(result.volatilityPct, 100 * Math.log(2) * Math.sqrt(1.2));
  near(result.efficiency, 1 / 5);
  assert.equal(chartDiagnostics([1, 2, 1, 2, 1, 1].map(price => bar(price))).efficiency, 0);
});

test('only the latest twenty observations matter and the last bar cannot set its own baselines', () => {
  const bars = Array.from({length:19}, () => bar(10));
  bars[0].high = 15.000001;
  bars[3].low = 8.999999;
  bars.push({...bar(18, 300), high:25, low:1});
  const saved = structuredClone(bars);
  const result = chartDiagnostics([bar(1000, 5000), ...bars]);
  assert.deepEqual(result, chartDiagnostics(bars));
  assert.deepEqual(bars, saved);
  assert.equal(result.priorHigh, 15.000001);
  assert.equal(result.priorLow, 8.999999);
  assert.equal(result.volumeRatio, 3);
  bars.at(-1).volume = 0;
  assert.equal(chartDiagnostics(bars).volumeRatio, 0);
});

test('flat closes and zero-volume baselines leave undefined ratios null', () => {
  const bars = Array.from({length:6}, () => bar(123.456, 0));
  bars.at(-1).volume = 50;
  assert.deepEqual(chartDiagnostics(bars), {
    count:6, slopePct:0, rSquared:null, volatilityPct:0, efficiency:null,
    priorHigh:123.456, priorLow:123.456, volumeRatio:null,
  });
});

test('short, incomplete or malformed windows do not produce fictitious readings', () => {
  const prior = Array.from({length:5}, () => bar(100));
  const empty = chartDiagnostics([]);
  assert.equal(empty.count, 0);
  assert.equal(empty.slopePct, null);
  assert.deepEqual(chartDiagnostics(prior), empty);
  for (const bad of [null, bar(0), bar(Infinity), bar(NaN), {...bar(10), high:9}, {...bar(10), complete:false}]) {
    assert.deepEqual(chartDiagnostics([...prior, bad]), empty);
  }
  const result = chartDiagnostics([...prior, bar(101, NaN)]);
  assert.equal(result.volumeRatio, null);
  assert.ok(result.slopePct > 0);
});
