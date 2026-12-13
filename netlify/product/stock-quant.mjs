// Caller supplies consecutive completed bars in time order. All rates are
// per bar, so the same diagnostics work for five-minute and daily candles.
const sum = values => values.reduce((total, value) => total + value, 0);
const metric = value => Number.isFinite(value) ? Number(value.toFixed(10)) : null;
const unit = value => metric(Math.min(1, Math.max(0, value)));

export function chartDiagnostics(bars) {
  const sample = Array.isArray(bars) ? bars.slice(-20) : [];
  const count = sample.length;
  const empty = {count:0, slopePct:null, rSquared:null, volatilityPct:null,
    efficiency:null, priorHigh:null, priorLow:null, volumeRatio:null};
  if (count < 6) return empty;
  for (const bar of sample) {
    if (!bar || bar.complete === false ||
        ![bar.open, bar.high, bar.low, bar.close].every(p => Number.isFinite(p) && p > 0) ||
        bar.high < Math.max(bar.open, bar.close) || bar.low > Math.min(bar.open, bar.close)) return empty;
  }

  // Regress log price on the bar index with an intercept. Subtract the
  // first log price so a flat series has exactly zero total variation.
  const logStart = Math.log(sample[0].close);
  const logs = sample.map(b => Math.log(b.close) - logStart);
  const center = (count - 1) / 2, mean = sum(logs) / count;
  let xx = 0, xy = 0, yy = 0;
  for (let i = 0; i < count; i++) {
    const x = i - center, y = logs[i] - mean;
    xx += x * x;
    xy += x * y;
    yy += y * y;
  }

  const returns = logs.slice(1).map((log, i) => log - logs[i]);
  const averageReturn = sum(returns) / returns.length;
  const variance = sum(returns.map(r => (r - averageReturn) ** 2)) / (returns.length - 1);
  const last = sample.at(-1), prior = sample.slice(0, -1);
  const path = sum(prior.map((bar, i) => Math.abs(sample[i+1].close - bar.close)));
  const averageVolume = sample.every(b => Number.isFinite(b.volume) && b.volume >= 0)
    ? sum(prior.map(b => b.volume)) / prior.length : null;
  return {
    count,
    slopePct:metric(100 * Math.expm1(xy / xx)),
    rSquared:yy > 0 ? unit((xy * xy) / (xx * yy)) : null,
    volatilityPct:metric(100 * Math.sqrt(variance)),
    efficiency:path > 0 ? unit(Math.abs(last.close - sample[0].close) / path) : null,
    priorHigh:Math.max(...prior.map(b => b.high)),
    priorLow:Math.min(...prior.map(b => b.low)),
    volumeRatio:averageVolume > 0 ? metric(last.volume / averageVolume) : null,
  };
}
