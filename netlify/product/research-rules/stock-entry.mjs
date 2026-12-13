// One stock, one session prefix. Index agreement and execution are separate.
function validRange(bar) {
  return Number.isFinite(bar?.low) && Number.isFinite(bar.high) && Number.isFinite(bar.close)
    && bar.low > 0 && bar.low <= bar.close && bar.close <= bar.high;
}

export function entry(ctx) {
  const stock = ctx?.stock, prior = ctx?.prev?.stock;
  if (!Array.isArray(stock) || stock.length < 12 || stock.length > 59 || !validRange(prior)) return false;

  let sweptLow = null, reversed = false, pulledBack = false;
  for (let i = 0; i < stock.length; i++) {
    const bar = stock[i];
    if (!validRange(bar) || !Number.isFinite(bar.open) || bar.low > bar.open || bar.open > bar.high
        || !Number.isFinite(bar.volume) || bar.volume < 0) return false;

    // A fresh extreme cancels the old reversal, even on a possible signal bar.
    if (bar.low < prior.low && (sweptLow === null || bar.low < sweptLow)) {
      sweptLow = bar.low;
      reversed = false;
      pulledBack = false;
    }
    if (sweptLow === null) continue;

    if (!reversed) {
      if (i >= 9 && (i + 1) % 5 === 0 && bar.close > prior.low) {
        const previousHigh = Math.max(...stock.slice(i - 9, i - 4).map(b => b.high));
        reversed = bar.close > previousHigh;
      }
      continue;
    }

    if (bar.close < stock[i - 1].low) pulledBack = true;
    else if (pulledBack && bar.close > stock[i - 1].high) {
      if (i === stock.length - 1) return true;
      // A past signal cannot carry forward. The engine owns the attempt limit.
      sweptLow = null;
      reversed = false;
      pulledBack = false;
    }
  }
  return false;
}
