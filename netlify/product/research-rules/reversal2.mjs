// Long/flat, completed daily bars. Require a reclaim of rising support.
// Decision at open t, fill at t+1. The first post-fill decision has daysHeld=1.
export function decide(bars, state) {
  if (bars.length < 220) return false;
  const p = bars.map(b => b.close);
  if (!p.every(v => Number.isFinite(v) && v > 0)) return false;
  const mean = a => a.reduce((sum, x) => sum + x, 0) / a.length;
  const sma = (days, offset = 0) => mean(p.slice(p.length - offset - days, p.length - offset));
  const last = p.at(-1);
  const support = sma(50);
  const priorSupport = sma(50, 1);
  const slow = sma(180);
  const risk = 0.15;

  if (state.held) {
    if (state.daysHeld >= 35 || last <= (1 - risk) * state.entryPrice || last < slow) return false;
    // Two closes under support confirm failure. One weak close can be a retest.
    if (last < support && p.at(-2) < priorSupport) return false;
    // Freeze the preceding 50-close high as observed at the original decision.
    // Exclude the intervening day(s) and all completed holding days.
    const end = p.length - state.daysHeld - (state.delay ?? 1);
    const target = Math.max(...p.slice(end - 50, end));
    return last < target;
  }

  if (state.daysSinceExit != null && state.daysSinceExit < 7) return false;
  if (!(support > slow && slow > sma(180, 30) && support > sma(50, 20))) return false;
  if (!(p.at(-2) < priorSupport && last >= support && last > p.at(-2))) return false;

  // Preserve the original volatility ceiling and stressed fee hurdle.
  const ranges = bars.slice(-14).map(({ high, low }, i) => {
    const previous = p.at(i - 15);
    return (Math.max(high, previous) - Math.min(low, previous)) / previous;
  });
  if (!(2 * mean(ranges) <= risk)) return false;
  const target = Math.max(...p.slice(-50));
  return target / last - 1 >= 3 * (2 * 0.014);
}
