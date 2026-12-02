import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { chartStatistics } from '../dist/terminal/chart-statistics.mjs';

function candle(minute, close, complete) {
  return { time: new Date(Date.UTC(2026, 10, 16, 15, minute)).toISOString(),
    open: close, high: close + 2, low: close - 2, close, complete };
}

test('sample statistics use the selected interval without borrowing finer candles', () => {
  const market = { bars: [candle(1, 9000)], bars5m: [candle(5, 10000), candle(10, 11000)] };
  const result = chartStatistics({ sample: true, market, resolution: '5m' });
  assert.equal(result.count, 2);
  assert.ok(Math.abs(result.changePercent - 10) < 1e-8);
  assert.equal(result.low, 99.98);
  assert.equal(result.high, 110.02);
  assert.equal(result.sma20, null);
  assert.equal(chartStatistics({ sample: true, market, resolution: '1d' }), null);
});

test('provider analysis excludes forming or unconfirmed last bars and calculates SMA on 20 closes', () => {
  const bars = Array.from({ length: 20 }, (_, index) => candle(index, 100 + index, true));
  for (const complete of [false, undefined]) {
    const result = chartStatistics({ sample: false, market: { bars: [...bars, candle(20, 999, complete)] } });
    assert.equal(result.count, 20);
    assert.equal(result.through, bars.at(-1).time);
    assert.equal(result.sma20, 109.5);
    assert.equal(result.high, 121);
    assert.equal(result.excludedNewest, true);
  }
  const result = chartStatistics({ sample: false, market: { bars: [...bars, candle(20, 120, true)] } });
  assert.equal(result.count, 21);
  assert.equal(result.sma20, 110.5);
  assert.equal(result.excludedNewest, false);
});

test('missing, malformed and out-of-order candles do not produce spurious metrics', () => {
  assert.equal(chartStatistics({ market: { bars: [candle(0, 100, false)] } }), null);
  const valid = candle(1, 100, true);
  const market = { bars: [{ ...valid, low: 150 }, valid, candle(0, 110, true), { ...valid, high: Infinity }] };
  const result = chartStatistics({ market });
  assert.equal(result.count, 1);
  assert.equal(result.low, 98);
});
