// Fixed long exit prices at signal close i. The engine owns execution at i+2.
function validRange(bar) {
  return Number.isFinite(bar?.low) && Number.isFinite(bar.high) && Number.isFinite(bar.close)
    && bar.low > 0 && bar.low <= bar.close && bar.close <= bar.high;
}

function validMinute(bar) {
  return validRange(bar) && Number.isFinite(bar.open) && bar.low <= bar.open
    && bar.open <= bar.high && Number.isFinite(bar.volume) && bar.volume >= 0;
}

// Only completed bars. Collapse flat pivots and use the first different neighbor.
function beforePlateau(bars, i, field) {
  let left = i - 1;
  while (left >= 0 && bars[left][field] === bars[i][field]) left--;
  return left;
}

export function plan(ctx) {
  const bars = ctx?.stock, prior = ctx?.prev?.stock;
  if (!Array.isArray(bars) || bars.length < 3 || bars.length > 59 || !validRange(prior)) return null;
  let pullback = 1;
  for (let i = 0; i < bars.length; i++) {
    if (!validMinute(bars[i])) return null;
    // Do not fall back to the sweep low if this pullback is still unconfirmed.
    if (i && bars[i].close < bars[i - 1].low) pullback = i;
  }

  const signal = bars.at(-1);
  let laterHigh = signal.high, laterLow = signal.low;
  let trough = null, nearest = Infinity;
  for (let i = bars.length - 2; i >= 0; i--) {
    const {high, low} = bars[i];
    if (trough === null && i >= pullback && low < laterLow) {
      const left = beforePlateau(bars, i, 'low');
      if (left >= 0 && bars[left].low > low) trough = low;
    }
    if (high > laterHigh) {
      const left = beforePlateau(bars, i, 'high');
      if (left < 0 || bars[left].high < high) nearest = Math.min(nearest, high);
    }
    laterHigh = Math.max(laterHigh, high);
    laterLow = Math.min(laterLow, low);
  }
  if (prior.high > laterHigh) nearest = Math.min(nearest, prior.high);
  if (trough === null || !Number.isFinite(nearest)) return null;

  const cents = value => Math.floor(value * 100 + 1e-8);
  const stop = (cents(trough) - 1) / 100;
  const target = cents(nearest) / 100;
  if (!(Number.isFinite(stop) && Number.isFinite(target) && stop > 0 &&
        stop < signal.close && target > signal.high)) return null;

  // Screen the closest level at 2 bps each way. Recheck fill and stress in the engine.
  if (target * 0.9998 <= signal.close * 1.0002) return null;
  return {stop, target};
}
