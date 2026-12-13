// Daily, long/flat. Fade a lower-band excursion after a bounce in a rising market.
// A completed bar can only inform a later fill. No date, asset or external state.
export function decide(bars, state) {
  if (bars.length < 220) return false;
  const p = bars.map(b => b.close);
  if (!p.every(x => Number.isFinite(x) && x > 0)) return false;
  const mean = values => values.reduce((sum, x) => sum + x, 0) / values.length;
  const last = p.at(-1);
  const slow = mean(p.slice(-180));
  const rising = mean(p.slice(-50)) > slow && slow > mean(p.slice(-210, -30));
  const month = p.slice(-20);
  const center = mean(month);
  const sigma = Math.sqrt(mean(month.map(x => (x - center) ** 2)));
  const target = center + sigma;
  const risk = 0.15;
  if (state.held) {
    // Close-based exits only. A delayed order can realize a much larger loss.
    // A fresh ten-day closing low invalidates the bounce thesis.
    const failed = last <= (1 - risk) * state.entryPrice ||
      last < Math.min(...p.slice(-11, -1)) || (last < slow && p.at(-2) < slow);
    return !(failed || last >= target || state.daysHeld >= 35);
  }
  if (!rising || last < slow || (state.daysSinceExit != null && state.daysSinceExit < 7)) return false;
  // The risk allowance must cover two average daily ranges.
  const ranges = bars.slice(-14).map(({ high, low }, i) => {
    const previous = p.at(i - 15);
    return (Math.max(high, previous) - Math.min(low, previous)) / previous;
  });
  if (!(2 * mean(ranges) <= risk)) return false;
  // Price recently stretched below the lower band and has started to recover.
  const dip = Math.min(...p.slice(-5, -1)) <= center - 1.3 * sigma;
  // Require 3x the stressed round-trip cost in room to the upper band.
  const room = target / last - 1;
  return dip && last > p.at(-2) && room >= 3 * (2 * 0.014);
}
