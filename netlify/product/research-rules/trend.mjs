// Sum recent log returns with linearly increasing weights. Dividing by
// their Euclidean norm keeps the scale comparable across horizons and
// assets. A single isolated positive jump can score at most one.
function momentum(bars, days) {
  let total = 0;
  let squared = 0;
  for (let i = 1; i <= days; i++) {
    const j = bars.length - days + i - 1;
    const r = i * Math.log(bars[j].close / bars[j - 1].close);
    total += r;
    squared += r * r;
  }
  return squared > 0 ? total / Math.sqrt(squared) : 0;
}

export function decide(bars, state) {
  const fast = momentum(bars, 30);
  const medium = momentum(bars, 90);
  const slow = momentum(bars, 180);
  const trend = (fast + medium + slow) / 3;
  if (state.held) {
    // Close-based exit signal only. Gaps and execution delay can increase losses.
    const peak = state.peakClose ?? state.entryPrice;
    return trend > 0 && fast > -1.25 && (peak == null || bars.at(-1).close > 0.75 * peak);
  }
  if (state.daysSinceExit !== null && state.daysSinceExit < 14) return false;
  return Math.min(fast, medium, slow) > 0 && trend > 1.25;
}
