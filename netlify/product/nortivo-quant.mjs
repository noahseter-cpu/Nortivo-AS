// Pure institutional quant, technical indicator, risk, and factor analytics engine.
// Zero network I/O, strict numerical guards (never emits NaN or Infinity).

const round = (n, digits = 4) => {
  if (!Number.isFinite(n)) return null;
  const f = 10 ** digits;
  const v = Math.round(n * f) / f;
  return Object.is(v, -0) ? 0 : v;
};

function normalizeBar(bar) {
  if (!bar || typeof bar !== 'object') return null;
  const open = Number(bar.open);
  const high = Number(bar.high);
  const low = Number(bar.low);
  const close = Number(bar.close);
  const volume = bar.volume === undefined || bar.volume === null ? 0 : Number(bar.volume);
  if (![open, high, low, close].every(v => Number.isFinite(v) && v > 0)) return null;
  if (!Number.isFinite(volume) || volume < 0) return null;
  const dateKey = typeof bar.sessionDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(bar.sessionDate)
    ? bar.sessionDate
    : typeof bar.time === 'string' && bar.time.length >= 10
      ? bar.time.slice(0, 10)
      : null;
  return { open, high, low, close, volume, dateKey };
}

function sma(values, period) {
  if (values.length < period) return null;
  let sum = 0;
  for (let i = values.length - period; i < values.length; i++) sum += values[i];
  return sum / period;
}

function emaSeries(values, period) {
  if (values.length < period) return [];
  const k = 2 / (period + 1);
  let prev = 0;
  for (let i = 0; i < period; i++) prev += values[i];
  prev /= period;
  const out = [prev];
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

function emaLast(values, period) {
  const s = emaSeries(values, period);
  return s.length ? s.at(-1) : null;
}

function computeRsi14(closes, period = 14) {
  if (closes.length <= period) return null;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
  }
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function computeMacd(closes) {
  if (closes.length < 35) return { line: null, signal: null, histogram: null };
  const ema12 = emaSeries(closes, 12);
  const ema26 = emaSeries(closes, 26);
  const offset = 26 - 12;
  const macdLine = [];
  for (let i = 0; i < ema26.length; i++) {
    macdLine.push(ema12[i + offset] - ema26[i]);
  }
  const signalSeries = emaSeries(macdLine, 9);
  if (!signalSeries.length) return { line: null, signal: null, histogram: null };
  const line = macdLine.at(-1);
  const signal = signalSeries.at(-1);
  return {
    line: round(line, 4),
    signal: round(signal, 4),
    histogram: round(line - signal, 4),
  };
}

function computeBollinger(closes, period = 20, mult = 2) {
  if (closes.length < period) return null;
  const slice = closes.slice(-period);
  const mean = slice.reduce((a, b) => a + b, 0) / period;
  const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / period;
  const sd = Math.sqrt(variance);
  const upper = mean + mult * sd;
  const lower = mean - mult * sd;
  const last = closes.at(-1);
  const bandwidthPct = mean > 0 ? ((upper - lower) / mean) * 100 : null;
  const percentB = upper > lower ? (last - lower) / (upper - lower) : 0.5;
  return {
    upper: round(upper, 4),
    middle: round(mean, 4),
    lower: round(lower, 4),
    bandwidthPct: round(bandwidthPct, 2),
    percentB: round(percentB, 4),
  };
}

function computeAtrAndAdx(bars, period = 14) {
  if (bars.length <= period) {
    return { atr14: null, atrPct: null, adx14: { adx: null, plusDi: null, minusDi: null } };
  }
  const trs = [];
  const plusDms = [];
  const minusDms = [];
  for (let i = 1; i < bars.length; i++) {
    const cur = bars[i];
    const prev = bars[i - 1];
    const tr = Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close));
    const upMove = cur.high - prev.high;
    const downMove = prev.low - cur.low;
    const plusDm = upMove > downMove && upMove > 0 ? upMove : 0;
    const minusDm = downMove > upMove && downMove > 0 ? downMove : 0;
    trs.push(tr);
    plusDms.push(plusDm);
    minusDms.push(minusDm);
  }
  let smoothTr = 0;
  let smoothPlus = 0;
  let smoothMinus = 0;
  for (let i = 0; i < period; i++) {
    smoothTr += trs[i];
    smoothPlus += plusDms[i];
    smoothMinus += minusDms[i];
  }
  const dxs = [];
  let lastPlusDi = null;
  let lastMinusDi = null;
  const pushDi = () => {
    if (smoothTr <= 0) {
      lastPlusDi = 0;
      lastMinusDi = 0;
      dxs.push(0);
      return;
    }
    lastPlusDi = (100 * smoothPlus) / smoothTr;
    lastMinusDi = (100 * smoothMinus) / smoothTr;
    const sum = lastPlusDi + lastMinusDi;
    dxs.push(sum > 0 ? (100 * Math.abs(lastPlusDi - lastMinusDi)) / sum : 0);
  };
  pushDi();
  for (let i = period; i < trs.length; i++) {
    smoothTr = smoothTr - smoothTr / period + trs[i];
    smoothPlus = smoothPlus - smoothPlus / period + plusDms[i];
    smoothMinus = smoothMinus - smoothMinus / period + minusDms[i];
    pushDi();
  }
  const atr = smoothTr / period;
  const close = bars.at(-1).close;
  let adx = null;
  if (dxs.length >= period) {
    adx = dxs.slice(0, period).reduce((a, b) => a + b, 0) / period;
    for (let i = period; i < dxs.length; i++) {
      adx = (adx * (period - 1) + dxs[i]) / period;
    }
  }
  return {
    atr14: round(atr, 4),
    atrPct: close > 0 ? round((atr / close) * 100, 2) : null,
    adx14: {
      adx: round(adx, 2),
      plusDi: round(lastPlusDi, 2),
      minusDi: round(lastMinusDi, 2),
    },
  };
}

function computeObv(bars) {
  let obv = 0;
  for (let i = 1; i < bars.length; i++) {
    if (bars[i].close > bars[i - 1].close) obv += bars[i].volume;
    else if (bars[i].close < bars[i - 1].close) obv -= bars[i].volume;
  }
  return Math.round(obv);
}

function classifyTrendRegime(close, sma50, sma200, adx, macdHist) {
  if (sma50 === null) return 'neutral';
  const above50 = close > sma50;
  const above200 = sma200 !== null ? close > sma200 : above50;
  const golden = sma200 !== null ? sma50 > sma200 : above50;
  const strong = adx !== null && adx >= 25;
  if (above50 && above200 && golden && strong && (macdHist === null || macdHist >= 0)) return 'strong_uptrend';
  if (above50 && (above200 || golden)) return 'uptrend';
  if (!above50 && !above200 && !golden && strong && (macdHist === null || macdHist <= 0)) return 'strong_downtrend';
  if (!above50 && (!above200 || !golden)) return 'downtrend';
  return 'neutral';
}

export function computeIndicators(rawBars) {
  const bars = Array.isArray(rawBars) ? rawBars.map(normalizeBar).filter(Boolean) : [];
  if (!bars.length) return null;
  const closes = bars.map(b => b.close);
  const lastClose = closes.at(-1);
  const sma20 = sma(closes, 20);
  const sma50 = sma(closes, 50);
  const sma200 = sma(closes, 200);
  const ema9 = emaLast(closes, 9);
  const ema20 = emaLast(closes, 20);
  const ema50 = emaLast(closes, 50);
  const ema200 = emaLast(closes, 200);
  const rsi14 = computeRsi14(closes, 14);
  const macd = computeMacd(closes);
  const bollinger20 = computeBollinger(closes, 20, 2);
  const { atr14, atrPct, adx14 } = computeAtrAndAdx(bars, 14);
  const obv = computeObv(bars);

  const volTail = bars.slice(-20);
  const avgVol20 = volTail.reduce((a, b) => a + b.volume, 0) / volTail.length;
  const rvol20 = avgVol20 > 0 ? round(bars.at(-1).volume / avgVol20, 2) : null;

  let pvSum = 0;
  let vSum = 0;
  for (const b of volTail) {
    const tp = (b.high + b.low + b.close) / 3;
    pvSum += tp * b.volume;
    vSum += b.volume;
  }
  const vwap20 = vSum > 0 ? round(pvSum / vSum, 4) : null;

  const w52 = bars.slice(-Math.min(252, bars.length));
  const high52 = Math.max(...w52.map(b => b.high));
  const low52 = Math.min(...w52.map(b => b.low));
  const range52w = {
    high: round(high52, 4),
    low: round(low52, 4),
    fromHighPct: high52 > 0 ? round(((lastClose / high52) - 1) * 100, 2) : null,
    fromLowPct: low52 > 0 ? round(((lastClose / low52) - 1) * 100, 2) : null,
    percentile: high52 > low52 ? round(((lastClose - low52) / (high52 - low52)) * 100, 1) : 50,
  };

  return {
    barsAnalyzed: bars.length,
    lastClose: round(lastClose, 4),
    sma20: round(sma20, 4),
    sma50: round(sma50, 4),
    sma200: round(sma200, 4),
    ema9: round(ema9, 4),
    ema20: round(ema20, 4),
    ema50: round(ema50, 4),
    ema200: round(ema200, 4),
    rsi14: round(rsi14, 2),
    macd,
    bollinger20,
    atr14,
    atrPct,
    adx14,
    obv,
    rvol20,
    vwap20,
    range52w,
    trendRegime: classifyTrendRegime(lastClose, sma50, sma200, adx14.adx, macd.histogram),
  };
}

function meanOf(xs) {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

function sampleStd(xs, mu = meanOf(xs)) {
  if (xs.length < 2) return 0;
  let sum = 0;
  for (const x of xs) sum += (x - mu) ** 2;
  return Math.sqrt(sum / (xs.length - 1));
}

function empiricalTail(lossesAscDesc, q) {
  // Given daily returns sorted ascending, compute VaR and CVaR as positive loss percentages.
  const sorted = [...lossesAscDesc].sort((a, b) => a - b);
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.floor(sorted.length * q)));
  const tail = sorted.slice(0, Math.max(1, idx + 1));
  const varLoss = -sorted[idx] * 100;
  const cvarLoss = -meanOf(tail) * 100;
  return {
    varPct: round(Math.max(0, varLoss), 2),
    cvarPct: round(Math.max(0, cvarLoss), 2),
  };
}

function computeMoments(xs, mu, sd) {
  if (xs.length < 4 || sd <= 0) return { skewness: null, excessKurtosis: null };
  let m3 = 0;
  let m4 = 0;
  for (const x of xs) {
    const z = (x - mu) / sd;
    m3 += z ** 3;
    m4 += z ** 4;
  }
  const n = xs.length;
  return {
    skewness: round(m3 / n, 3),
    excessKurtosis: round(m4 / n - 3, 3),
  };
}

export function computeRiskAnalytics(rawBars, { benchmarkBars = null, riskFreeRateAnnual = 0.04, periodsPerYear = 252 } = {}) {
  const bars = Array.isArray(rawBars) ? rawBars.map(normalizeBar).filter(Boolean) : [];
  if (bars.length < 20) return null;
  const ppy = Number.isFinite(periodsPerYear) && periodsPerYear >= 1 && periodsPerYear <= 366 ? periodsPerYear : 252;
  const rfAnnual = Number.isFinite(riskFreeRateAnnual) && riskFreeRateAnnual >= -0.05 && riskFreeRateAnnual <= 0.25
    ? riskFreeRateAnnual
    : 0.04;
  const rfDaily = rfAnnual / ppy;

  const returns = [];
  const returnsByDate = new Map();
  for (let i = 1; i < bars.length; i++) {
    const r = bars[i].close / bars[i - 1].close - 1;
    if (!Number.isFinite(r)) continue;
    returns.push(r);
    if (bars[i].dateKey) returnsByDate.set(bars[i].dateKey, r);
  }
  if (returns.length < 19) return null;

  const first = bars[0].close;
  const last = bars.at(-1).close;
  const tradingDays = returns.length;
  const totalReturnPct = (last / first - 1) * 100;
  const years = tradingDays / ppy;
  const cagrPct = years > 0 && last > 0 && first > 0 ? (Math.pow(last / first, 1 / years) - 1) * 100 : null;

  const mu = meanOf(returns);
  const excess = returns.map(r => r - rfDaily);
  const muExcess = meanOf(excess);
  const sd = sampleStd(returns, mu);
  const annualizedVolatilityPct = sd * Math.sqrt(ppy) * 100;

  let downSq = 0;
  for (const e of excess) if (e < 0) downSq += e * e;
  const downsideDevDaily = Math.sqrt(downSq / returns.length);
  const downsideDeviationPct = downsideDevDaily * Math.sqrt(ppy) * 100;

  const sharpeRatio = sd > 0 ? (muExcess / sd) * Math.sqrt(ppy) : null;
  const sortinoRatio = downsideDevDaily > 0 ? (muExcess / downsideDevDaily) * Math.sqrt(ppy) : null;

  let peak = bars[0].close;
  let peakIdx = 0;
  let maxDd = 0;
  let maxDdBars = 0;
  let ddSqSum = 0;
  for (let i = 0; i < bars.length; i++) {
    const c = bars[i].close;
    if (c >= peak) {
      peak = c;
      peakIdx = i;
    }
    const dd = peak > 0 ? (peak - c) / peak : 0;
    const ddLen = i - peakIdx;
    if (dd > maxDd) maxDd = dd;
    if (ddLen > maxDdBars) maxDdBars = ddLen;
    ddSqSum += (dd * 100) ** 2;
  }
  const maxDrawdownPct = maxDd * 100;
  const currentDrawdownPct = peak > 0 ? ((peak - last) / peak) * 100 : 0;
  const ulcerIndex = Math.sqrt(ddSqSum / bars.length);
  const calmarRatio = cagrPct !== null && maxDrawdownPct > 0.01 ? cagrPct / maxDrawdownPct : null;

  const tail95 = empiricalTail(returns, 0.05);
  const tail99 = empiricalTail(returns, 0.01);
  const { skewness, excessKurtosis } = computeMoments(returns, mu, sd);

  let benchmark = null;
  if (Array.isArray(benchmarkBars) && benchmarkBars.length >= 20) {
    const bmNorm = benchmarkBars.map(normalizeBar).filter(Boolean);
    const bmRetByDate = new Map();
    for (let i = 1; i < bmNorm.length; i++) {
      const r = bmNorm[i].close / bmNorm[i - 1].close - 1;
      if (Number.isFinite(r) && bmNorm[i].dateKey) bmRetByDate.set(bmNorm[i].dateKey, r);
    }
    const sx = [];
    const sy = [];
    for (const [date, rS] of returnsByDate) {
      if (!bmRetByDate.has(date)) continue;
      sx.push(bmRetByDate.get(date));
      sy.push(rS);
    }
    if (sx.length >= 20) {
      const mx = meanOf(sx);
      const my = meanOf(sy);
      let cov = 0;
      let varX = 0;
      let varY = 0;
      const active = [];
      let upB = 0, upS = 0, upCount = 0;
      let dnB = 0, dnS = 0, dnCount = 0;
      for (let i = 0; i < sx.length; i++) {
        const dx = sx[i] - mx;
        const dy = sy[i] - my;
        cov += dx * dy;
        varX += dx * dx;
        varY += dy * dy;
        active.push(sy[i] - sx[i]);
        if (sx[i] > 0) { upB += sx[i]; upS += sy[i]; upCount++; }
        else if (sx[i] < 0) { dnB += sx[i]; dnS += sy[i]; dnCount++; }
      }
      const beta = varX > 0 ? cov / varX : null;
      const corr = varX > 0 && varY > 0 ? cov / Math.sqrt(varX * varY) : null;
      const rSquared = corr !== null ? corr * corr : null;
      const alphaDaily = beta !== null ? (my - rfDaily) - beta * (mx - rfDaily) : null;
      const alphaAnnualPct = alphaDaily !== null ? alphaDaily * ppy * 100 : null;
      const teDaily = sampleStd(active);
      const trackingErrorPct = teDaily * Math.sqrt(ppy) * 100;
      const informationRatio = teDaily > 0 ? (meanOf(active) / teDaily) * Math.sqrt(ppy) : null;
      const upsideCapturePct = upCount > 0 && upB > 0 ? (upS / upB) * 100 : null;
      const downsideCapturePct = dnCount > 0 && dnB < 0 ? (dnS / dnB) * 100 : null;
      benchmark = {
        overlapDays: sx.length,
        beta: round(beta, 3),
        alphaAnnualPct: round(alphaAnnualPct, 2),
        correlation: round(corr, 3),
        rSquared: round(rSquared, 3),
        trackingErrorPct: round(trackingErrorPct, 2),
        informationRatio: round(informationRatio, 2),
        upsideCapturePct: round(upsideCapturePct, 1),
        downsideCapturePct: round(downsideCapturePct, 1),
      };
    }
  }

  return {
    tradingDays,
    riskFreeRateAnnualPct: round(rfAnnual * 100, 2),
    totalReturnPct: round(totalReturnPct, 2),
    cagrPct: round(cagrPct, 2),
    annualizedVolatilityPct: round(annualizedVolatilityPct, 2),
    downsideDeviationPct: round(downsideDeviationPct, 2),
    sharpeRatio: round(sharpeRatio, 2),
    sortinoRatio: round(sortinoRatio, 2),
    calmarRatio: round(calmarRatio, 2),
    maxDrawdownPct: round(maxDrawdownPct, 2),
    maxDrawdownBars: maxDdBars,
    currentDrawdownPct: round(currentDrawdownPct, 2),
    ulcerIndex: round(ulcerIndex, 2),
    var95DailyPct: tail95.varPct,
    cvar95DailyPct: tail95.cvarPct,
    var99DailyPct: tail99.varPct,
    cvar99DailyPct: tail99.cvarPct,
    skewness,
    excessKurtosis,
    benchmark,
  };
}

export function crossSourcePriceCheck(primaryPrice, secondaryPrice, { maxDivergenceBps = 200 } = {}) {
  const a = Number(primaryPrice);
  const b = Number(secondaryPrice);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) {
    return { verified: false, divergenceBps: null, alert: 'missing_price' };
  }
  const mid = (a + b) / 2;
  const divergenceBps = round((Math.abs(a - b) / mid) * 10_000, 1);
  const verified = divergenceBps !== null && divergenceBps <= maxDivergenceBps;
  return {
    verified,
    divergenceBps,
    alert: verified ? null : 'price_divergence',
  };
}

import {
  buildVolumeBars,
  buildDollarBars,
  computeSignalOrthogonality,
  fitEwmaVolatility,
  generateConditionalPaths,
  evaluateTripleBarrier,
  optimizeStopTarget,
  prunePathsWithObservation,
  evaluateCausalSelectivityGate,
  purgedEmbargoSplit,
  runSameTimestampRandomTraders,
  dayBlockBootstrap,
  computeCalibrationMetrics,
  makerVsTakerSensitivity,
  benchmarkClassicSignals,
  generateRandomWalkPlaceboBars,
  runThetaQuantStudy,
} from './nortivo-theta.mjs';

export {
  buildVolumeBars,
  buildDollarBars,
  computeSignalOrthogonality,
  fitEwmaVolatility,
  generateConditionalPaths,
  evaluateTripleBarrier,
  optimizeStopTarget,
  prunePathsWithObservation,
  evaluateCausalSelectivityGate,
  purgedEmbargoSplit,
  runSameTimestampRandomTraders,
  dayBlockBootstrap,
  computeCalibrationMetrics,
  makerVsTakerSensitivity,
  benchmarkClassicSignals,
  generateRandomWalkPlaceboBars,
  runThetaQuantStudy,
};

/**
 * Computes spectral effective rank (N_eff) and pairwise collinearity across
 * core technical indicator streams extracted directly from completed OHLCV bars.
 */
export function computeIndicatorOrthogonalityFromBars(rawBars, { window = 60 } = {}) {
  const bars = Array.isArray(rawBars) ? rawBars.map(normalizeBar).filter(Boolean) : [];
  if (bars.length < 40) return computeSignalOrthogonality({});
  const closes = bars.map(b => b.close);
  const n = closes.length;
  const e12 = emaSeries(closes, 12);
  const e26 = emaSeries(closes, 26);
  const offset = 26 - 12;
  const macdLine = e26.map((v, i) => e12[i + offset] - v);
  const macdSig = emaSeries(macdLine, 9);
  const sigOffset = 26 + 9 - 2;

  const rsiArr = [];
  const macdArr = [];
  const bbArr = [];
  const rocArr = [];
  const volArr = [];
  const start = Math.max(35, n - Math.max(20, window));

  for (let i = start; i < n; i++) {
    const r = computeRsi14(closes.slice(0, i + 1), 14);
    const bb = computeBollinger(closes.slice(0, i + 1), 20, 2);
    const mIdx = i - sigOffset;
    const mh = mIdx >= 0 && mIdx < macdSig.length ? macdLine[i - 25] - macdSig[mIdx] : 0;
    const roc10 = closes[i - 10] > 0 ? (closes[i] / closes[i - 10] - 1) * 100 : 0;
    const vSlice = bars.slice(i - 19, i + 1);
    const vMean = vSlice.reduce((a, b) => a + b.volume, 0) / vSlice.length;
    const rvol = vMean > 0 ? bars[i].volume / vMean : 1;
    if (r !== null && bb) {
      rsiArr.push(r);
      macdArr.push(mh);
      bbArr.push(bb.percentB);
      rocArr.push(roc10);
      volArr.push(rvol);
    }
  }

  return computeSignalOrthogonality({
    rsi14: rsiArr,
    macdHist: macdArr,
    bollingerPercentB: bbArr,
    roc10: rocArr,
    relativeVolume20: volArr,
  });
}
