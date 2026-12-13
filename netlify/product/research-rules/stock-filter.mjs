// Market context only. The selected stock supplies its own setup and prices.
function validRange(bar) {
  return Number.isFinite(bar?.low) && Number.isFinite(bar.high) && Number.isFinite(bar.close)
    && bar.low > 0 && bar.low <= bar.close && bar.close <= bar.high
}

function bullish(minutes, prior) {
  if (!validRange(prior)) return false
  for (const bar of minutes) {
    if (!validRange(bar) || !Number.isFinite(bar.open) || bar.open < bar.low ||
        bar.open > bar.high || !Number.isFinite(bar.volume) || bar.volume < 0) return false
  }

  // Only a finished close beyond the preceding five-minute range changes bias.
  let up = false
  const complete = minutes.length - minutes.length % 5
  for (let end = 10; end <= complete; end += 5) {
    let high = -Infinity, low = Infinity
    for (let i = end - 10; i < end - 5; i++) {
      high = Math.max(high, minutes[i].high)
      low = Math.min(low, minutes[i].low)
    }
    const close = minutes[end - 1].close
    if (close > high) up = true
    else if (close < low) up = false
  }
  return up && minutes[complete - 1].close > prior.low
}

export function allow(ctx) {
  const {spy, qqq, prev} = ctx ?? {}
  if (!Array.isArray(spy) || !Array.isArray(qqq) || spy.length !== qqq.length || spy.length < 10) return false
  return bullish(spy, prev?.spy) && bullish(qqq, prev?.qqq)
}
