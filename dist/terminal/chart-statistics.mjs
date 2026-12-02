const sampleFrames = Object.freeze({
  '1m': 'bars', '5m': 'bars5m', '15m': 'bars15m',
  '1h': 'bars1h', '4h': 'bars4h', '1d': 'bars1d',
});

export function chartStatistics({ sample, market, resolution }) {
  const key = sample ? sampleFrames[resolution] : 'bars';
  const bars = market?.[key];
  if (!Array.isArray(bars) || !bars.length) return null;
  const scale = sample ? 100 : 1;
  let count = 0, first, last, rangeLow = Infinity, rangeHigh = -Infinity;
  let excludedNewest = false;
  const lastCloses = [];
  for (const [index, bar] of bars.entries()) {
    // The IEX feed marks completion. For feeds without that marker, the
    // newest candle might still be forming. The replay supplies closed bars.
    if (bar?.complete === false || (!sample && index === bars.length - 1 && bar?.complete !== true)) {
      excludedNewest ||= index === bars.length - 1;
      continue;
    }
    const time = Date.parse(bar?.time);
    const [open, high, low, close] = ['open', 'high', 'low', 'close'].map(field => Number(bar?.[field]) / scale);
    if (!Number.isFinite(time) || (last && time <= last.time) ||
        ![open, high, low, close].every(value => Number.isFinite(value) && value > 0) ||
        high < Math.max(open, close) || low > Math.min(open, close)) continue;
    if (!first) first = { time, open };
    last = { time, close };
    count++;
    rangeLow = Math.min(rangeLow, low);
    rangeHigh = Math.max(rangeHigh, high);
    lastCloses.push(close);
    if (lastCloses.length > 20) lastCloses.shift();
  }
  if (!count) return null;
  return {
    count, from: new Date(first.time).toISOString(), through: new Date(last.time).toISOString(),
    changePercent: (last.close / first.open - 1) * 100,
    low: rangeLow, high: rangeHigh, excludedNewest,
    sma20: lastCloses.length === 20 ? lastCloses.reduce((sum, value) => sum + value, 0) / 20 : null,
  };
}
