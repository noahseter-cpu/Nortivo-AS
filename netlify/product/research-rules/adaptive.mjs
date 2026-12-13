// Two of three horizons must agree. Scale log momentum by realized variation
// to reduce the effect of a single jump. The dead band limits turnover.
export function decide(bars, state) {
  const scores = []
  let net = 0
  let variation = 0
  for (let k = 1; k <= 126; k++) {
    const r = Math.log(bars.at(-k).close / bars.at(-k - 1).close)
    net += r
    variation += r * r
    if (k === 21 || k === 63 || k === 126) {
      scores.push(variation > 0 ? net / Math.sqrt(variation) : 0)
    }
    // This triggers a delayed exit request, not an intraday fill.
    if (k === 63 && state.held && state.peakClose !== null) {
      const dailyRms = Math.sqrt(variation / k)
      const trailingLoss = Math.max(0.15, Math.min(0.30, 5 * dailyRms))
      if (bars.at(-1).close < state.peakClose * (1 - trailingLoss)) return false
    }
  }
  const score = scores.sort((a, b) => a - b)[1]
  return score > (state.held ? -0.25 : 0.75)
}
