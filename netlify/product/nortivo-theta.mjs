// Nortivo Theta Quantitative Engine & Anti-Luck Statistical Validation Suite
// Pure mathematical engine — zero network I/O, strictly causal (zero lookahead),
// deterministic PRNG where stochastic sampling is used, and strict numerical guards.
//
// Core capabilities:
// 1. Information-driven Volume Bars & Dollar Bars (López de Prado volatility stabilization)
// 2. State-conditioned autoregressive empirical path density p_theta(x_{t+1} | x_{1:t})
//    with limit-order first-passage fill grid & GARCH(1,1) volatility benchmark
// 3. Triple-Barrier First-Passage Odds & Stop-Hunt Trap Detector + Barrier Optimizer
// 4. Online Sequential Particle Filter (live path pruning & Bayesian early-invalidation exit)
// 5. Causal Rolling Selectivity Gate (zero-hindsight top-decile "silence" abstention filter)
// 6. Indicator Collinearity & Spectral Effective Rank (Jacobi eigendecomposition N_eff)
// 7. Institutional Anti-Luck Validation Suite:
//    - Same-timestamp random coin-flip traders (1,000+ null baseline)
//    - Whole-day block bootstrap confidence intervals (2,000+ resamples)
//    - Brier score, Brier Skill Score, ECE & 10-decile sureness calibration monotonicity
//    - Purged & embargoed train/test splits
//    - Maker (limit) vs Taker (market) fee sensitivity & payoff skew decomposition
//    - Classic technical signals benchmark (BB, RSI, S/R, Sweep, FVG, MACD, Golden Cross)
//    - Synthetic martingale random-walk placebo test (proves zero lookahead)

const EPS = 1e-12;

const round = (n, digits = 6) => {
  if (!Number.isFinite(n)) return null;
  const f = 10 ** digits;
  const v = Math.round(n * f) / f;
  return Object.is(v, -0) ? 0 : v;
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function sampleStd(xs, mu = mean(xs)) {
  if (xs.length < 2) return 0;
  let sum = 0;
  for (let i = 0; i < xs.length; i++) {
    const d = xs[i] - mu;
    sum += d * d;
  }
  return Math.sqrt(sum / (xs.length - 1));
}

function quantileSorted(sorted, p) {
  if (!sorted.length) return 0;
  const idx = clamp(p, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function excessKurtosis(xs) {
  if (xs.length < 4) return null;
  const mu = mean(xs);
  const sd = sampleStd(xs, mu);
  if (sd <= EPS) return 0;
  let m4 = 0;
  for (let i = 0; i < xs.length; i++) {
    const z = (xs[i] - mu) / sd;
    m4 += z * z * z * z;
  }
  return m4 / xs.length - 3;
}

// Deterministic fast xorshift32 PRNG seeded from FNV-1a hash of a key string.
export function createDeterministicRng(seedKey = 'nortivo-theta-v1') {
  let state = 2166136261 >>> 0;
  const str = String(seedKey);
  for (let i = 0; i < str.length; i++) {
    state = Math.imul(state ^ str.charCodeAt(i), 16777619) >>> 0;
  }
  if (state === 0) state = 0x9e3779b9;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

function normalizeOhlcvBar(raw, index = 0) {
  if (!raw || typeof raw !== 'object' || raw.complete === false) return null;
  const open = Number(raw.open);
  const high = Number(raw.high);
  const low = Number(raw.low);
  const close = Number(raw.close);
  const volume = raw.volume === undefined || raw.volume === null ? 0 : Number(raw.volume);
  if (![open, high, low, close].every(v => Number.isFinite(v) && v > 0)) return null;
  if (!Number.isFinite(volume) || volume < 0) return null;
  const hi = Math.max(high, open, close);
  const lo = Math.min(low, open, close);
  const rawTime = raw.time;
  let timeMs = Number.isFinite(Number(rawTime)) && Number(rawTime) > 1e9 ? Number(rawTime) : Date.parse(rawTime);
  if (!Number.isFinite(timeMs)) timeMs = index * 60_000;
  const dateKey = typeof raw.sessionDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.sessionDate)
    ? raw.sessionDate
    : new Date(timeMs).toISOString().slice(0, 10);
  return { time: timeMs, open, high: hi, low: lo, close, volume, dateKey };
}

function normalizeSeries(rawBars) {
  if (!Array.isArray(rawBars)) return [];
  const out = [];
  for (let i = 0; i < rawBars.length; i++) {
    const b = normalizeOhlcvBar(rawBars[i], i);
    if (b) out.push(b);
  }
  return out;
}

// ============================================================================
// 1. INFORMATION-DRIVEN VOLUME & DOLLAR BARS (López de Prado)
// ============================================================================

function buildActivityBars(rawBars, { mode = 'volume', bucketSize = null, targetBarCount = null } = {}) {
  const source = normalizeSeries(rawBars);
  if (source.length < 4) {
    return {
      mode,
      bucketSize: null,
      sourceCount: source.length,
      barCount: 0,
      bars: [],
      diagnostics: { kurtosisBefore: null, kurtosisAfter: null, volatilityCvBefore: null, volatilityCvAfter: null },
    };
  }

  const weights = source.map(b => (mode === 'dollar' ? b.volume * ((b.high + b.low + b.close) / 3) : b.volume));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  if (totalWeight <= EPS) {
    return {
      mode,
      bucketSize: 0,
      sourceCount: source.length,
      barCount: 0,
      bars: [],
      diagnostics: { kurtosisBefore: null, kurtosisAfter: null, volatilityCvBefore: null, volatilityCvAfter: null },
    };
  }

  const desiredCount = Number.isFinite(targetBarCount) && targetBarCount >= 4
    ? Math.floor(targetBarCount)
    : Math.max(8, Math.round(source.length * 0.75));
  const threshold = Number.isFinite(bucketSize) && bucketSize > 0
    ? bucketSize
    : totalWeight / desiredCount;

  const bars = [];
  let accWeight = 0;
  let accVol = 0;
  let accDollar = 0;
  let curOpen = null;
  let curHigh = -Infinity;
  let curLow = Infinity;
  let curStart = null;
  let curSourceCount = 0;

  for (let i = 0; i < source.length; i++) {
    const b = source[i];
    const tp = (b.high + b.low + b.close) / 3;
    let remainingW = weights[i];
    let remainingVol = b.volume;

    // Handle zero-volume source candles cleanly by accumulating OHLC without emitting empty buckets
    if (remainingW <= EPS) {
      if (curOpen === null) {
        curOpen = b.open;
        curStart = b.time;
      }
      curHigh = Math.max(curHigh, b.high);
      curLow = Math.min(curLow, b.low);
      curSourceCount++;
      continue;
    }

    while (remainingW > EPS) {
      if (curOpen === null) {
        curOpen = b.open;
        curStart = b.time;
        curHigh = b.high;
        curLow = b.low;
        curSourceCount = 0;
      } else {
        curHigh = Math.max(curHigh, b.high);
        curLow = Math.min(curLow, b.low);
      }

      const needed = threshold - accWeight;
      if (remainingW + EPS >= needed) {
        const frac = needed / remainingW;
        const usedVol = remainingVol * frac;
        accWeight += needed;
        accVol += usedVol;
        accDollar += usedVol * tp;
        curSourceCount++;

        const durationMs = Math.max(0, b.time - curStart);
        bars.push({
          time: b.time,
          startTime: curStart,
          durationMs,
          dateKey: b.dateKey,
          open: round(curOpen, 8),
          high: round(curHigh, 8),
          low: round(curLow, 8),
          close: round(b.close, 8),
          volume: round(accVol, 6),
          dollarVolume: round(accDollar, 4),
          vwap: accVol > EPS ? round(accDollar / accVol, 8) : round(b.close, 8),
          sourceBars: curSourceCount,
          complete: true,
        });

        remainingW -= needed;
        remainingVol -= usedVol;
        accWeight = 0;
        accVol = 0;
        accDollar = 0;
        curOpen = null;
        curHigh = -Infinity;
        curLow = Infinity;
        curStart = null;
        curSourceCount = 0;
        if (remainingW <= threshold * 1e-9) break;
      } else {
        accWeight += remainingW;
        accVol += remainingVol;
        accDollar += remainingVol * tp;
        curSourceCount++;
        remainingW = 0;
        remainingVol = 0;
      }
    }
  }

  const timeRets = [];
  for (let i = 1; i < source.length; i++) timeRets.push(Math.log(source[i].close / source[i - 1].close));
  const actRets = [];
  for (let i = 1; i < bars.length; i++) actRets.push(Math.log(bars[i].close / bars[i - 1].close));

  const absTime = timeRets.map(Math.abs);
  const absAct = actRets.map(Math.abs);
  const cvTime = mean(absTime) > EPS ? sampleStd(absTime) / mean(absTime) : null;
  const cvAct = mean(absAct) > EPS ? sampleStd(absAct) / mean(absAct) : null;

  return {
    mode,
    bucketSize: round(threshold, 6),
    sourceCount: source.length,
    barCount: bars.length,
    totalVolume: round(source.reduce((a, b) => a + b.volume, 0), 6),
    emittedVolume: round(bars.reduce((a, b) => a + b.volume, 0), 6),
    bars,
    diagnostics: {
      kurtosisBefore: round(excessKurtosis(timeRets), 4),
      kurtosisAfter: round(excessKurtosis(actRets), 4),
      volatilityCvBefore: round(cvTime, 4),
      volatilityCvAfter: round(cvAct, 4),
    },
  };
}

export function buildVolumeBars(rawBars, opts = {}) {
  return buildActivityBars(rawBars, { ...opts, mode: 'volume' });
}

export function buildDollarBars(rawBars, opts = {}) {
  return buildActivityBars(rawBars, { ...opts, mode: 'dollar' });
}

// ============================================================================
// 2. INDICATOR COLLINEARITY & SPECTRAL EFFECTIVE RANK (Jacobi Eigensolver)
// ============================================================================

function jacobiEigenvalues(matrix, maxIter = 80) {
  const n = matrix.length;
  const A = matrix.map(row => row.slice());
  for (let iter = 0; iter < maxIter; iter++) {
    let maxVal = 0;
    let p = 0;
    let q = 1;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const aij = Math.abs(A[i][j]);
        if (aij > maxVal) {
          maxVal = aij;
          p = i;
          q = j;
        }
      }
    }
    if (maxVal < 1e-10) break;
    const app = A[p][p];
    const aqq = A[q][q];
    const apq = A[p][q];
    const tau = (aqq - app) / (2 * apq);
    const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;
    A[p][p] = app - t * apq;
    A[q][q] = aqq + t * apq;
    A[p][q] = 0;
    A[q][p] = 0;
    for (let r = 0; r < n; r++) {
      if (r === p || r === q) continue;
      const arp = A[r][p];
      const arq = A[r][q];
      A[r][p] = c * arp - s * arq;
      A[p][r] = A[r][p];
      A[r][q] = s * arp + c * arq;
      A[q][r] = A[r][q];
    }
  }
  return A.map((row, i) => Math.max(0, row[i])).sort((a, b) => b - a);
}

/**
 * Measures how many genuinely independent signals exist among K indicators
 * ("19 indicators all said buy" collinearity audit & SVD/PCA spectral rank).
 * Accepts `{ name: number[] }` map of equal-length aligned series.
 */
export function computeSignalOrthogonality(signalMap, { redundancyThreshold = 0.8 } = {}) {
  const names = Object.keys(signalMap || {}).filter(k => Array.isArray(signalMap[k]) && signalMap[k].length >= 5);
  const k = names.length;
  if (k === 0) {
    return {
      indicatorCount: 0,
      effectiveRank: 0,
      spectralEntropyRank: 0,
      redundancyRatio: 0,
      eigenvalues: [],
      redundantPairs: [],
      redundancyWarning: false,
    };
  }
  if (k === 1) {
    return {
      indicatorCount: 1,
      effectiveRank: 1,
      spectralEntropyRank: 1,
      redundancyRatio: 0,
      eigenvalues: [1],
      redundantPairs: [],
      redundancyWarning: false,
    };
  }

  const len = Math.min(...names.map(n => signalMap[n].length));
  const zSeries = names.map(name => {
    const raw = signalMap[name].slice(-len).map(Number);
    const valid = raw.every(Number.isFinite);
    if (!valid) return new Array(len).fill(0);
    const mu = mean(raw);
    const sd = sampleStd(raw, mu);
    if (sd <= EPS) return new Array(len).fill(0);
    return raw.map(v => (v - mu) / sd);
  });

  const corr = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (__, j) => (i === j ? 1 : 0)));
  const redundantPairs = [];

  for (let i = 0; i < k; i++) {
    for (let j = i + 1; j < k; j++) {
      let sum = 0;
      for (let t = 0; t < len; t++) sum += zSeries[i][t] * zSeries[j][t];
      const r = clamp(sum / (len - 1), -1, 1);
      corr[i][j] = r;
      corr[j][i] = r;
      if (Math.abs(r) >= redundancyThreshold) {
        redundantPairs.push({ a: names[i], b: names[j], correlation: round(r, 4) });
      }
    }
  }

  const eig = jacobiEigenvalues(corr);
  const sumLam = eig.reduce((a, b) => a + b, 0);
  const sumLamSq = eig.reduce((a, b) => a + b * b, 0);
  // Participation ratio N_eff = (sum lambda)^2 / sum(lambda^2), bounded in [1, k]
  const effectiveRank = sumLamSq > EPS ? clamp((sumLam * sumLam) / sumLamSq, 1, k) : 1;

  // Exponential of normalized Shannon spectral entropy: exp(-sum p_i ln p_i)
  let entropy = 0;
  for (const lam of eig) {
    if (lam > EPS && sumLam > EPS) {
      const p = lam / sumLam;
      entropy -= p * Math.log(p);
    }
  }
  const spectralEntropyRank = clamp(Math.exp(entropy), 1, k);
  const redundancyRatio = clamp(1 - effectiveRank / k, 0, 1);

  return {
    indicatorCount: k,
    sampleLength: len,
    effectiveRank: round(effectiveRank, 3),
    spectralEntropyRank: round(spectralEntropyRank, 3),
    redundancyRatio: round(redundancyRatio, 4),
    eigenvalues: eig.map(v => round(v, 4)),
    redundantPairs: redundantPairs.sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation)),
    redundancyWarning: effectiveRank < k * 0.55 || redundantPairs.length > 0,
  };
}

// ============================================================================
// 3. STATE-CONDITIONED AUTOREGRESSIVE PATH ENGINE p_theta(x_{t+1} | x_{1:t})
// ============================================================================

/**
 * Strictly causal GARCH(1,1) / EWMA conditional volatility estimator.
 * Used both as a state feature and as the honest benchmark volatility cone.
 */
export function fitEwmaVolatility(returns, { lambda = 0.94, alpha = 0.08, beta = 0.88 } = {}) {
  if (!returns.length) return { currentSigma: 0.005, unconditionalSigma: 0.005, series: [] };
  const mu = mean(returns);
  let varUncond = 0;
  for (let i = 0; i < returns.length; i++) varUncond += (returns[i] - mu) ** 2;
  varUncond = Math.max(varUncond / Math.max(1, returns.length - 1), 1e-10);
  const omega = Math.max(1e-12, (1 - alpha - beta) * varUncond);

  const series = new Array(returns.length);
  let h = varUncond;
  for (let i = 0; i < returns.length; i++) {
    const r = returns[i] - mu;
    // GARCH(1,1) recursion blended with EWMA stability floor
    const garchH = omega + alpha * r * r + beta * h;
    const ewmaH = (1 - lambda) * r * r + lambda * h;
    h = Math.max(1e-10, 0.65 * garchH + 0.35 * ewmaH);
    series[i] = Math.sqrt(h);
  }
  return {
    currentSigma: series.at(-1),
    unconditionalSigma: Math.sqrt(varUncond),
    series,
  };
}

function buildCausalFeatureMatrix(bars) {
  const n = bars.length;
  const logRets = new Array(n).fill(0);
  const rangePct = new Array(n).fill(0);
  const bodyRatio = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (i > 0) logRets[i] = Math.log(bars[i].close / bars[i - 1].close);
    rangePct[i] = bars[i].close > 0 ? (bars[i].high - bars[i].low) / bars[i].close : 0;
    const span = bars[i].high - bars[i].low;
    bodyRatio[i] = span > EPS ? (bars[i].close - bars[i].open) / span : 0;
  }
  const garch = fitEwmaVolatility(logRets.slice(1));
  const sigmaSeries = [garch.unconditionalSigma, ...garch.series];

  // Strictly causal 5-dimensional normalized market state vector at each index t:
  // [0] Vol-normalized 3-bar momentum
  // [1] Vol-normalized 10-bar momentum
  // [2] Volatility regime ratio log(sigma_t / sigma_uncond)
  // [3] Kaufman directional efficiency (8-bar) signed by move
  // [4] Relative volume z-score + signed candle body pressure
  const states = new Array(n);
  for (let i = 0; i < n; i++) {
    const sig = Math.max(sigmaSeries[i], 1e-6);
    const r3 = i >= 3 ? Math.log(bars[i].close / bars[i - 3].close) : logRets[i];
    const r10 = i >= 10 ? Math.log(bars[i].close / bars[i - 10].close) : r3;
    const mom3 = clamp(r3 / (sig * Math.sqrt(3)), -4, 4);
    const mom10 = clamp(r10 / (sig * Math.sqrt(10)), -4, 4);
    const volRatio = clamp(Math.log(sig / Math.max(garch.unconditionalSigma, 1e-6)), -2.5, 2.5);

    let er = 0;
    if (i >= 8) {
      let pathLen = 0;
      for (let j = i - 7; j <= i; j++) pathLen += Math.abs(bars[j].close - bars[j - 1].close);
      const net = bars[i].close - bars[i - 8].close;
      er = pathLen > EPS ? clamp((net / pathLen) * 2.5, -2.5, 2.5) : 0;
    }

    let volPress = bodyRatio[i];
    if (i >= 12) {
      let vSum = 0;
      for (let j = i - 11; j < i; j++) vSum += bars[j].volume;
      const avgV = vSum / 11;
      const rvol = avgV > EPS ? clamp(Math.log((bars[i].volume + EPS) / avgV), -2, 2) : 0;
      volPress = clamp(0.6 * bodyRatio[i] + 0.4 * Math.sign(logRets[i]) * Math.max(0, rvol), -2.5, 2.5);
    }

    states[i] = [mom3, mom10, volRatio, er, volPress];
  }

  return { logRets, rangePct, sigmaSeries, garch, states };
}

function stateDistanceSq(a, b) {
  let d = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    d += diff * diff;
  }
  return d;
}

/**
 * Generates N state-conditioned future price trajectories p_theta(x_{t+1:t+H} | x_{1:t})
 * using strictly causal kernel-weighted historical analog transition sampling scaled by
 * live GARCH(1,1) conditional volatility (never assumes i.i.d. Gaussian random walks).
 */
export function generateConditionalPaths(rawBars, {
  horizonSteps = 12,
  numPaths = 1024,
  kernelBandwidth = 1.35,
  topAnalogs = 48,
  seedKey = null,
  retainPaths = true,
  feeBps = 5,
  slippageBps = 2,
} = {}) {
  const bars = normalizeSeries(rawBars);
  const H = clamp(Math.round(Number(horizonSteps) || 12), 1, 96);
  const N = clamp(Math.round(Number(numPaths) || 1024), 64, 10240);
  if (bars.length < Math.max(36, H + 18)) return null;

  const { logRets, rangePct, sigmaSeries, garch, states } = buildCausalFeatureMatrix(bars);
  const currentIdx = bars.length - 1;
  const currentPrice = bars[currentIdx].close;
  const currentState = states[currentIdx];
  const currentSigma = Math.max(sigmaSeries[currentIdx], 1e-6);

  // Strictly causal historical analog pool: every analog ending at t_a + H <= currentIdx
  // so ZERO future bars are ever peeked at.
  const maxAnalogStart = currentIdx - H;
  const minAnalogStart = 12;
  const scored = [];
  for (let a = minAnalogStart; a <= maxAnalogStart; a++) {
    const distSq = stateDistanceSq(currentState, states[a]);
    scored.push({ idx: a, distSq });
  }
  if (scored.length < 8) return null;

  scored.sort((a, b) => a.distSq - b.distSq);
  const pool = scored.slice(0, Math.min(scored.length, Math.max(12, topAnalogs)));
  const inv2h2 = 1 / (2 * Math.max(0.25, kernelBandwidth) ** 2);

  // Build normalized kernel weights + cumulative CDF for fast O(log K) analog sampling
  const minD = pool[0].distSq;
  const weights = pool.map(p => Math.exp(-(p.distSq - minD) * inv2h2));
  const wSum = weights.reduce((a, b) => a + b, 0);
  const cdf = new Array(pool.length);
  let running = 0;
  for (let i = 0; i < pool.length; i++) {
    running += weights[i] / wSum;
    cdf[i] = running;
  }
  cdf[pool.length - 1] = 1;

  // Precompute volatility-normalized historical forward step sequences (with high/low wicks)
  const analogTrajectories = pool.map(p => {
    const baseSig = Math.max(sigmaSeries[p.idx], 1e-6);
    const steps = new Array(H);
    for (let s = 1; s <= H; s++) {
      const k = p.idx + s;
      const prevClose = bars[k - 1].close;
      const bar = bars[k];
      const normRet = logRets[k] / baseSig;
      const upWick = Math.max(0, Math.log(bar.high / Math.max(prevClose, bar.close))) / baseSig;
      const dnWick = Math.max(0, Math.log(Math.min(prevClose, bar.close) / bar.low)) / baseSig;
      steps[s - 1] = {
        normRet: clamp(normRet, -8, 8),
        upWick: clamp(upWick, 0, 8),
        dnWick: clamp(dnWick, 0, 8),
        normRange: clamp(rangePct[k] / baseSig, 0, 12),
      };
    }
    return steps;
  });

  const rng = createDeterministicRng(seedKey || `theta|${bars[currentIdx].time}|${currentPrice}|${H}|${N}`);
  const sampleAnalogIndex = () => {
    const u = rng();
    let lo = 0;
    let hi = cdf.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (cdf[mid] < u) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  // Generate N multi-step trajectories by stitching conditional state-weighted blocks
  // (preserves intrahorizon path autocorrelation + volatility clustering + empirical fat tails)
  const blockLen = Math.min(H, Math.max(2, Math.round(H / 3)));
  const pathCloses = retainPaths ? new Array(N) : null;
  const pathHighs = retainPaths ? new Array(N) : null;
  const pathLows = retainPaths ? new Array(N) : null;
  const terminalReturns = new Array(N);
  const pathMaxExcursions = new Array(N);
  const pathMinExcursions = new Array(N);
  const stepRangeAcc = new Array(H).fill(0);

  let upCount = 0;
  let downCount = 0;

  for (let p = 0; p < N; p++) {
    let logP = 0;
    let maxLog = 0;
    let minLog = 0;
    let stepSig = currentSigma;
    const closes = retainPaths ? new Float64Array(H) : null;
    const highs = retainPaths ? new Float64Array(H) : null;
    const lows = retainPaths ? new Float64Array(H) : null;

    let analog = analogTrajectories[sampleAnalogIndex()];
    let offset = 0;

    for (let s = 0; s < H; s++) {
      if (s > 0 && s % blockLen === 0) {
        // Stitch another state-conditioned analog block starting at same phase offset
        analog = analogTrajectories[sampleAnalogIndex()];
        offset = s;
      }
      const st = analog[Math.min(H - 1, offset + (s - offset))];
      const stepRet = st.normRet * stepSig;
      const hiLog = Math.max(logP, logP + stepRet) + st.upWick * stepSig;
      const loLog = Math.min(logP, logP + stepRet) - st.dnWick * stepSig;
      logP += stepRet;
      maxLog = Math.max(maxLog, hiLog);
      minLog = Math.min(minLog, loLog);

      if (retainPaths) {
        closes[s] = currentPrice * Math.exp(logP);
        highs[s] = currentPrice * Math.exp(hiLog);
        lows[s] = currentPrice * Math.exp(loLog);
      }
      stepRangeAcc[s] += st.normRange * stepSig * 100;

      // Evolve GARCH(1,1) variance step-by-step along this trajectory
      const nextVar = 0.04 * garch.unconditionalSigma ** 2 + 0.08 * stepRet * stepRet + 0.88 * stepSig * stepSig;
      stepSig = Math.sqrt(Math.max(1e-10, nextVar));
    }

    const r = Math.expm1(logP);
    terminalReturns[p] = r;
    pathMaxExcursions[p] = Math.expm1(maxLog);
    pathMinExcursions[p] = Math.expm1(minLog);
    if (r > EPS) upCount++;
    else if (r < -EPS) downCount++;

    if (retainPaths) {
      pathCloses[p] = closes;
      pathHighs[p] = highs;
      pathLows[p] = lows;
    }
  }

  const pUp = upCount / N;
  const pDown = downCount / N;
  const sureness = Math.max(pUp, pDown);
  const direction = pUp > pDown ? 'long' : pDown > pUp ? 'short' : 'flat';

  const sortedRets = terminalReturns.slice().sort((a, b) => a - b);
  const expectedRet = mean(terminalReturns);
  const tail5Count = Math.max(1, Math.floor(N * 0.05));
  const es95 = mean(sortedRets.slice(0, tail5Count));

  // Build compact Limit-Order First-Passage Fill Probability Grid (Words-1440 style)
  // For symmetric sigma offsets [-2.5σ .. +2.5σ], compute the exact % of simulated paths
  // that have traded through that price level by step s.
  const horizonSigma = currentSigma * Math.sqrt(H);
  const gridSigmas = [-2.0, -1.5, -1.0, -0.5, 0.5, 1.0, 1.5, 2.0];
  const checkpoints = [...new Set([Math.max(1, Math.round(H * 0.25)), Math.max(1, Math.round(H * 0.5)), H])];
  const limitFillGrid = gridSigmas.map(mult => {
    const levelReturn = mult * horizonSigma;
    const levelPrice = currentPrice * (1 + levelReturn);
    const byStep = {};
    for (const cp of checkpoints) {
      let touched = 0;
      if (retainPaths) {
        for (let p = 0; p < N; p++) {
          let hit = false;
          for (let s = 0; s < cp; s++) {
            if (mult > 0 ? pathHighs[p][s] >= levelPrice : pathLows[p][s] <= levelPrice) {
              hit = true;
              break;
            }
          }
          if (hit) touched++;
        }
      } else {
        for (let p = 0; p < N; p++) {
          if (mult > 0 ? pathMaxExcursions[p] >= levelReturn : pathMinExcursions[p] <= levelReturn) touched++;
        }
      }
      byStep[`step_${cp}`] = round(touched / N, 4);
    }
    return {
      sigmaOffset: mult,
      offsetPct: round(levelReturn * 100, 4),
      price: round(levelPrice, 6),
      fillProbByStep: byStep,
      horizonFillProb: byStep[`step_${H}`],
    };
  });

  // GARCH(1,1) normal benchmark band (90% prediction interval = ±1.64485σ√H)
  const garchHalfWidthPct = 1.64485 * horizonSigma * 100;
  const thetaP05Pct = quantileSorted(sortedRets, 0.05) * 100;
  const thetaP95Pct = quantileSorted(sortedRets, 0.95) * 100;

  // Fee-adjusted directional edge check
  const roundTripCostPct = 2 * ((feeBps + slippageBps) / 100);
  const directionalExpectedPct = (direction === 'short' ? -expectedRet : expectedRet) * 100;

  return {
    method: 'nortivo-theta-conditional-v1',
    asOfTime: bars[currentIdx].time,
    entryPrice: round(currentPrice, 8),
    horizonSteps: H,
    numPaths: N,
    analogPoolSize: pool.length,
    effectiveAnalogs: round((wSum * wSum) / weights.reduce((a, w) => a + w * w, 0), 2),
    direction,
    pUp: round(pUp, 4),
    pDown: round(pDown, 4),
    sureness: round(sureness, 4),
    expectedReturnPct: round(expectedRet * 100, 4),
    directionalNetEvPct: round(directionalExpectedPct - roundTripCostPct, 4),
    medianReturnPct: round(quantileSorted(sortedRets, 0.5) * 100, 4),
    p05Pct: round(thetaP05Pct, 4),
    p10Pct: round(quantileSorted(sortedRets, 0.1) * 100, 4),
    p90Pct: round(quantileSorted(sortedRets, 0.9) * 100, 4),
    p95Pct: round(thetaP95Pct, 4),
    expectedShortfall95Pct: round(es95 * 100, 4),
    currentStepSigmaPct: round(currentSigma * 100, 4),
    horizonSigmaPct: round(horizonSigma * 100, 4),
    perStepExpectedRangePct: stepRangeAcc.map(v => round(v / N, 4)),
    garchBaselineBand: {
      lowPct: round(-garchHalfWidthPct, 4),
      highPct: round(garchHalfWidthPct, 4),
      widthPct: round(2 * garchHalfWidthPct, 4),
      thetaWidthPct: round(thetaP95Pct - thetaP05Pct, 4),
    },
    limitFillGrid,
    _paths: retainPaths ? { closes: pathCloses, highs: pathHighs, lows: pathLows, entryPrice: currentPrice, horizonSteps: H } : null,
  };
}

// ============================================================================
// 4. TRIPLE-BARRIER FIRST-PASSAGE ODDS & STOP-HUNT OPTIMIZER
// ============================================================================

/**
 * Evaluates exact first-passage probabilities across simulated paths:
 * how many futures hit STOP first vs TARGET first vs TIME BARRIER.
 * Exposes "You call it 1 to 3 — it was 33 to 1" noise-stop traps.
 */
export function evaluateTripleBarrier(pathModel, {
  side = 'long',
  stopLossPct = 0.5,
  takeProfitPct = 1.5,
  makerFeeBps = 2,
  takerFeeBps = 5,
  slippageBps = 2,
} = {}) {
  const store = pathModel?._paths;
  if (!store || !store.closes?.length) return null;
  const isShort = side === 'short';
  const entry = store.entryPrice;
  const sl = Math.max(0.01, Number(stopLossPct)) / 100;
  const tp = Math.max(0.01, Number(takeProfitPct)) / 100;

  const stopPrice = isShort ? entry * (1 + sl) : entry * (1 - sl);
  const targetPrice = isShort ? entry * (1 - tp) : entry * (1 + tp);
  const N = store.closes.length;
  const H = store.horizonSteps;

  let hitStopFirst = 0;
  let hitTargetFirst = 0;
  let hitTimeout = 0;
  let timeoutRetSum = 0;

  for (let p = 0; p < N; p++) {
    const highs = store.highs[p];
    const lows = store.lows[p];
    const closes = store.closes[p];
    let resolved = false;
    for (let s = 0; s < H; s++) {
      const stopTouched = isShort ? highs[s] >= stopPrice : lows[s] <= stopPrice;
      const targetTouched = isShort ? lows[s] <= targetPrice : highs[s] >= targetPrice;
      // Conservative execution rule: if ambiguous within same candle, stop hits first.
      if (stopTouched) {
        hitStopFirst++;
        resolved = true;
        break;
      }
      if (targetTouched) {
        hitTargetFirst++;
        resolved = true;
        break;
      }
    }
    if (!resolved) {
      hitTimeout++;
      const endPx = closes[H - 1];
      const rawRet = isShort ? (entry - endPx) / entry : (endPx - entry) / entry;
      timeoutRetSum += rawRet;
    }
  }

  const pStopFirst = hitStopFirst / N;
  const pTargetFirst = hitTargetFirst / N;
  const pTimeout = hitTimeout / N;
  const timeoutMeanRetPct = hitTimeout > 0 ? (timeoutRetSum / hitTimeout) * 100 : 0;

  const nominalRiskReward = tp / sl;
  const trueOddsRatio = hitTargetFirst > 0 ? hitStopFirst / hitTargetFirst : Infinity;
  // Conditional win probability among barrier-resolved paths
  const resolvedCount = hitStopFirst + hitTargetFirst;
  const resolvedTargetWinProb = resolvedCount > 0 ? hitTargetFirst / resolvedCount : 0;

  const grossEvPct = pTargetFirst * (tp * 100) - pStopFirst * (sl * 100) + pTimeout * timeoutMeanRetPct;
  const makerRoundTripPct = 2 * (makerFeeBps / 100);
  const takerRoundTripPct = 2 * ((takerFeeBps + slippageBps) / 100);
  const netEvMakerPct = grossEvPct - makerRoundTripPct;
  const netEvTakerPct = grossEvPct - takerRoundTripPct;

  const noiseStopTrap = (pStopFirst >= 0.35 && trueOddsRatio > nominalRiskReward * 1.5)
    || (Number.isFinite(trueOddsRatio) && trueOddsRatio >= 8 && nominalRiskReward <= 4);

  return {
    side,
    entryPrice: round(entry, 6),
    stopPrice: round(stopPrice, 6),
    targetPrice: round(targetPrice, 6),
    stopLossPct: round(sl * 100, 4),
    takeProfitPct: round(tp * 100, 4),
    horizonSteps: H,
    totalPaths: N,
    hitStopFirst,
    hitTargetFirst,
    hitTimeout,
    pStopFirst: round(pStopFirst, 4),
    pTargetFirst: round(pTargetFirst, 4),
    pTimeout: round(pTimeout, 4),
    resolvedTargetWinProb: round(resolvedTargetWinProb, 4),
    timeoutMeanReturnPct: round(timeoutMeanRetPct, 4),
    nominalRiskReward: round(nominalRiskReward, 2),
    trueOddsRatio: Number.isFinite(trueOddsRatio) ? round(trueOddsRatio, 2) : null,
    noiseStopTrap,
    grossEvPct: round(grossEvPct, 4),
    netEvMakerPct: round(netEvMakerPct, 4),
    netEvTakerPct: round(netEvTakerPct, 4),
  };
}

export function optimizeStopTarget(pathModel, {
  side = null,
  stopMultiples = [0.75, 1.0, 1.5, 2.0, 2.5],
  rrMultiples = [1.25, 1.75, 2.25, 3.0],
  makerFeeBps = 2,
  takerFeeBps = 5,
  slippageBps = 2,
} = {}) {
  if (!pathModel?._paths) return null;
  const tradeSide = side || (pathModel.direction === 'short' ? 'short' : 'long');
  const baseSigmaPct = Math.max(0.15, pathModel.horizonSigmaPct || 0.5);

  const candidates = [];
  for (const sm of stopMultiples) {
    const slPct = clamp(sm * baseSigmaPct * 0.65, 0.15, 12);
    for (const rr of rrMultiples) {
      const tpPct = clamp(slPct * rr, 0.2, 24);
      const res = evaluateTripleBarrier(pathModel, {
        side: tradeSide,
        stopLossPct: slPct,
        takeProfitPct: tpPct,
        makerFeeBps,
        takerFeeBps,
        slippageBps,
      });
      if (res) candidates.push(res);
    }
  }
  candidates.sort((a, b) => (b.netEvMakerPct - a.netEvMakerPct) || (a.pStopFirst - b.pStopFirst));
  return {
    side: tradeSide,
    testedCount: candidates.length,
    best: candidates[0] || null,
    worst: candidates.at(-1) || null,
    candidates,
  };
}

// ============================================================================
// 5. ONLINE SEQUENTIAL PARTICLE FILTER (LIVE PATH PRUNING & EARLY EXIT)
// ============================================================================

/**
 * Sequential Importance Resampling / Path Pruning over pre-generated conditional paths:
 * As live observations arrive (steps 1..k), down-weights or prunes trajectories that diverged
 * from realized price ("10,240 futures -> 44 still alive") and recomputes the live posterior.
 * Emits `earlyInvalidation` when an open trade's updated posterior flips or turns negative EV.
 */
export function prunePathsWithObservation(pathModel, observedPrices, {
  positionSide = null,
  toleranceSigmas = 1.15,
  exitFeeBps = 5,
  minRemainingAdvantage = 0.0,
} = {}) {
  const store = pathModel?._paths;
  if (!store || !Array.isArray(observedPrices) || !observedPrices.length) return null;
  const k = Math.min(observedPrices.length, store.horizonSteps - 1);
  if (k < 1) return null;

  const N = store.closes.length;
  const H = store.horizonSteps;
  const stepSig = Math.max((pathModel.currentStepSigmaPct || 0.25) / 100, 1e-4);
  const tubeRadius = toleranceSigmas * stepSig;
  const logWeights = new Float64Array(N);
  const aliveMask = new Uint8Array(N);

  let maxLogW = -Infinity;
  let aliveCount = 0;

  for (let p = 0; p < N; p++) {
    const closes = store.closes[p];
    let logW = 0;
    let alive = 1;
    for (let s = 0; s < k; s++) {
      const obs = Number(observedPrices[s]);
      if (!Number.isFinite(obs) || obs <= 0) continue;
      const err = Math.log(closes[s] / obs);
      const scaled = err / (stepSig * Math.sqrt(s + 1));
      logW += -0.5 * scaled * scaled;
      if (Math.abs(err) > tubeRadius * Math.sqrt(s + 1)) alive = 0;
    }
    logWeights[p] = logW;
    aliveMask[p] = alive;
    if (alive) aliveCount++;
    if (logW > maxLogW) maxLogW = logW;
  }

  // Normalized posterior weights (strictly finite even when all paths exit hard tube)
  const weights = new Float64Array(N);
  let wSum = 0;
  for (let p = 0; p < N; p++) {
    const w = Math.exp(Math.max(-60, logWeights[p] - maxLogW));
    weights[p] = w;
    wSum += w;
  }
  let wSqSum = 0;
  const currentObs = Number(observedPrices[k - 1]);
  let postUp = 0;
  let postDown = 0;
  let expRemRet = 0;
  const weightedTerminal = [];

  for (let p = 0; p < N; p++) {
    const nw = wSum > EPS ? weights[p] / wSum : 1 / N;
    weights[p] = nw;
    wSqSum += nw * nw;
    const endPx = store.closes[p][H - 1];
    const remRet = (endPx - currentObs) / currentObs;
    expRemRet += nw * remRet;
    if (remRet > EPS) postUp += nw;
    else if (remRet < -EPS) postDown += nw;
    weightedTerminal.push({ r: remRet, w: nw });
  }

  weightedTerminal.sort((a, b) => a.r - b.r);
  const wQuantile = q => {
    let acc = 0;
    for (let i = 0; i < weightedTerminal.length; i++) {
      acc += weightedTerminal[i].w;
      if (acc >= q) return weightedTerminal[i].r;
    }
    return weightedTerminal.at(-1)?.r ?? 0;
  };

  const ess = wSqSum > EPS ? 1 / wSqSum : 0;
  const posteriorSureness = Math.max(postUp, postDown);
  const posteriorDirection = postUp > postDown ? 'long' : postDown > postUp ? 'short' : 'flat';

  let earlyInvalidation = false;
  let invalidationReason = null;
  if (positionSide === 'long' || positionSide === 'short') {
    const favoredProb = positionSide === 'long' ? postUp : postDown;
    const favoredExpPct = (positionSide === 'long' ? expRemRet : -expRemRet) * 100;
    const exitCostPct = exitFeeBps / 100;
    if (favoredProb < 0.45) {
      earlyInvalidation = true;
      invalidationReason = `posterior_flipped (${round(favoredProb * 100, 1)}% in favor)`;
    } else if (favoredExpPct < -exitCostPct - minRemainingAdvantage) {
      earlyInvalidation = true;
      invalidationReason = `negative_remaining_ev (${round(favoredExpPct, 3)}% vs exit cost ${round(exitCostPct, 3)}%)`;
    }
  }

  return {
    observedSteps: k,
    remainingSteps: H - k,
    totalPaths: N,
    aliveCount,
    survivalRate: round(aliveCount / N, 4),
    effectiveSampleSize: round(ess, 2),
    posteriorDirection,
    posteriorPUp: round(postUp, 4),
    posteriorPDown: round(postDown, 4),
    posteriorSureness: round(posteriorSureness, 4),
    expectedRemainingReturnPct: round(expRemRet * 100, 4),
    posteriorP10Pct: round(wQuantile(0.1) * 100, 4),
    posteriorP50Pct: round(wQuantile(0.5) * 100, 4),
    posteriorP90Pct: round(wQuantile(0.9) * 100, 4),
    earlyInvalidation,
    invalidationReason,
  };
}

// ============================================================================
// 6. CAUSAL ROLLING SELECTIVITY GATE (ZERO-HINDSIGHT "SILENCE" FILTER)
// ============================================================================

/**
 * Strictly causal rolling confidence gate:
 * Fires ONLY when `sureness[t]` beats BOTH `minAbsoluteSureness` (e.g. 0.65)
 * AND the rolling quantile (`percentile`, e.g. 0.90 = top 10% surest calls)
 * computed exclusively over prior steps `[t - lookback, t - 1]` (ZERO hindsight!).
 */
export function evaluateCausalSelectivityGate(surenessSeries, {
  lookback = 120,
  minWarmup = 20,
  percentile = 0.9,
  minAbsoluteSureness = 0.62,
  longSilenceBars = 8,
} = {}) {
  if (!Array.isArray(surenessSeries) || !surenessSeries.length) {
    return { decisions: [], activeCount: 0, activeRate: 0, breakOfSilenceCount: 0 };
  }
  const decisions = new Array(surenessSeries.length);
  let silentStreak = 0;
  let activeCount = 0;
  let breakOfSilenceCount = 0;

  for (let i = 0; i < surenessSeries.length; i++) {
    const val = Number(surenessSeries[i]);
    const windowStart = Math.max(0, i - lookback);
    const prior = [];
    for (let j = windowStart; j < i; j++) {
      const v = Number(surenessSeries[j]);
      if (Number.isFinite(v)) prior.push(v);
    }

    if (!Number.isFinite(val) || prior.length < minWarmup) {
      silentStreak++;
      decisions[i] = {
        index: i,
        sureness: Number.isFinite(val) ? round(val, 4) : null,
        rollingThreshold: null,
        active: false,
        silentStreak,
        breakOfSilence: false,
      };
      continue;
    }

    prior.sort((a, b) => a - b);
    const rollingThreshold = quantileSorted(prior, percentile);
    const effectiveThreshold = Math.max(minAbsoluteSureness, rollingThreshold);
    const active = val >= effectiveThreshold;
    const breakOfSilence = active && silentStreak >= longSilenceBars;

    if (active) {
      activeCount++;
      if (breakOfSilence) breakOfSilenceCount++;
      silentStreak = 0;
    } else {
      silentStreak++;
    }

    decisions[i] = {
      index: i,
      sureness: round(val, 4),
      rollingThreshold: round(rollingThreshold, 4),
      effectiveThreshold: round(effectiveThreshold, 4),
      active,
      silentStreak,
      breakOfSilence,
    };
  }

  return {
    lookback,
    percentile,
    minAbsoluteSureness,
    totalSteps: surenessSeries.length,
    activeCount,
    activeRate: round(activeCount / surenessSeries.length, 4),
    breakOfSilenceCount,
    decisions,
  };
}

// ============================================================================
// 7. INSTITUTIONAL ANTI-LUCK STATISTICAL VALIDATION SUITE
// ============================================================================

/**
 * Purged & embargoed chronological train/test split (zero lookback window leakage).
 */
export function purgedEmbargoSplit(bars, { trainRatio = 0.7, embargoBars = 30 } = {}) {
  const series = normalizeSeries(bars);
  const n = series.length;
  const embargo = Math.max(0, Math.round(embargoBars));
  const trainEnd = Math.floor(n * clamp(trainRatio, 0.2, 0.9));
  const testStart = Math.min(n, trainEnd + embargo);
  return {
    totalBars: n,
    trainCount: trainEnd,
    embargoBars: testStart - trainEnd,
    testCount: n - testStart,
    trainEndIndex: trainEnd - 1,
    testStartIndex: testStart,
    train: series.slice(0, trainEnd),
    embargo: series.slice(trainEnd, testStart),
    test: series.slice(testStart),
  };
}

/**
 * Benchmarks a strategy's exact trade timestamps against N random coin-flip traders
 * trading the EXACT SAME hours/bars (Frontier Research / Theta null-hypothesis test).
 * Input: array of `{ direction: 1 | -1, rawReturnPct: number, dateKey?: string }`.
 */
export function runSameTimestampRandomTraders(trades, {
  trials = 1000,
  roundTripFeePct = 0.04,
  seedKey = 'random-traders-v1',
} = {}) {
  const valid = (Array.isArray(trades) ? trades : []).filter(
    t => t && (t.direction === 1 || t.direction === -1) && Number.isFinite(t.rawReturnPct),
  );
  const m = valid.length;
  if (!m) {
    return {
      tradeCount: 0,
      trials: 0,
      modelAccuracyPct: null,
      modelNetReturnPct: 0,
      pValueAccuracy: 1,
      pValueReturn: 1,
      beatAllRandomAccuracy: false,
      beatAllRandomReturn: false,
      luckiestRandomAccuracyPct: null,
      luckiestRandomReturnPct: null,
      randomAccuracyBand95: [null, null],
      randomReturnBand95: [null, null],
    };
  }

  let modelWins = 0;
  let modelNet = 0;
  for (let i = 0; i < m; i++) {
    const gross = valid[i].direction * valid[i].rawReturnPct;
    if (gross > 0) modelWins++;
    modelNet += gross - roundTripFeePct;
  }
  const modelAcc = (modelWins / m) * 100;

  const T = clamp(Math.round(trials), 100, 10000);
  const rng = createDeterministicRng(`${seedKey}|${m}|${T}`);
  const randAccs = new Array(T);
  const randRets = new Array(T);
  let geAcc = 0;
  let geRet = 0;

  for (let t = 0; t < T; t++) {
    let w = 0;
    let net = 0;
    for (let i = 0; i < m; i++) {
      const side = rng() < 0.5 ? 1 : -1;
      const gross = side * valid[i].rawReturnPct;
      if (gross > 0) w++;
      net += gross - roundTripFeePct;
    }
    const acc = (w / m) * 100;
    randAccs[t] = acc;
    randRets[t] = net;
    if (acc >= modelAcc - 1e-9) geAcc++;
    if (net >= modelNet - 1e-9) geRet++;
  }

  randAccs.sort((a, b) => a - b);
  randRets.sort((a, b) => a - b);

  return {
    tradeCount: m,
    trials: T,
    roundTripFeePct: round(roundTripFeePct, 4),
    modelAccuracyPct: round(modelAcc, 2),
    modelNetReturnPct: round(modelNet, 4),
    pValueAccuracy: round((geAcc + 1) / (T + 1), 5),
    pValueReturn: round((geRet + 1) / (T + 1), 5),
    beatAllRandomAccuracy: geAcc === 0,
    beatAllRandomReturn: geRet === 0,
    luckiestRandomAccuracyPct: round(randAccs.at(-1), 2),
    luckiestRandomReturnPct: round(randRets.at(-1), 4),
    randomMedianAccuracyPct: round(quantileSorted(randAccs, 0.5), 2),
    randomMedianReturnPct: round(quantileSorted(randRets, 0.5), 4),
    randomAccuracyBand95: [round(quantileSorted(randAccs, 0.025), 2), round(quantileSorted(randAccs, 0.975), 2)],
    randomReturnBand95: [round(quantileSorted(randRets, 0.025), 4), round(quantileSorted(randRets, 0.975), 4)],
  };
}

/**
 * Whole-Day Block Bootstrap (default 2,000 resamples):
 * Resamples ENTIRE calendar days with replacement so intraday autocorrelation
 * never artificially inflates significance ("it held when we resampled the days 2,000 times").
 */
export function dayBlockBootstrap(datedTrades, { resamples = 2000, seedKey = 'day-bootstrap-v1' } = {}) {
  const byDay = new Map();
  for (const t of Array.isArray(datedTrades) ? datedTrades : []) {
    if (!t || !Number.isFinite(t.netReturnPct)) continue;
    const day = typeof t.dateKey === 'string' && t.dateKey ? t.dateKey : 'unknown';
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(t.netReturnPct);
  }
  const days = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, rs]) => rs);
  const D = days.length;
  if (D < 2) {
    const all = days.flat();
    const total = all.reduce((a, b) => a + b, 0);
    return {
      dayCount: D,
      tradeCount: all.length,
      resamples: 0,
      observedTotalReturnPct: round(total, 4),
      observedWinRatePct: all.length ? round((all.filter(x => x > 0).length / all.length) * 100, 2) : null,
      ci95TotalReturnPct: [null, null],
      ci95MeanReturnPct: [null, null],
      ci95WinRatePct: [null, null],
      probPositive: null,
      statisticallyPositive: false,
    };
  }

  const dayStats = days.map(rs => ({
    count: rs.length,
    sum: rs.reduce((a, b) => a + b, 0),
    wins: rs.filter(x => x > 0).length,
  }));

  const obsTotal = dayStats.reduce((a, d) => a + d.sum, 0);
  const obsCount = dayStats.reduce((a, d) => a + d.count, 0);
  const obsWins = dayStats.reduce((a, d) => a + d.wins, 0);

  const B = clamp(Math.round(resamples), 200, 10000);
  const rng = createDeterministicRng(`${seedKey}|${D}|${obsCount}|${B}`);
  const totals = new Array(B);
  const means = new Array(B);
  const winRates = new Array(B);
  let posCount = 0;

  for (let b = 0; b < B; b++) {
    let s = 0;
    let n = 0;
    let w = 0;
    for (let i = 0; i < D; i++) {
      const pick = dayStats[Math.floor(rng() * D)];
      s += pick.sum;
      n += pick.count;
      w += pick.wins;
    }
    totals[b] = s;
    means[b] = n > 0 ? s / n : 0;
    winRates[b] = n > 0 ? (w / n) * 100 : 0;
    if (s > 0) posCount++;
  }

  totals.sort((a, b) => a - b);
  means.sort((a, b) => a - b);
  winRates.sort((a, b) => a - b);
  const ciLo = quantileSorted(totals, 0.025);
  const ciHi = quantileSorted(totals, 0.975);

  return {
    dayCount: D,
    tradeCount: obsCount,
    resamples: B,
    observedTotalReturnPct: round(obsTotal, 4),
    observedMeanReturnPct: round(obsCount > 0 ? obsTotal / obsCount : 0, 4),
    observedWinRatePct: round(obsCount > 0 ? (obsWins / obsCount) * 100 : 0, 2),
    ci95TotalReturnPct: [round(ciLo, 4), round(ciHi, 4)],
    ci95MeanReturnPct: [round(quantileSorted(means, 0.025), 4), round(quantileSorted(means, 0.975), 4)],
    ci95WinRatePct: [round(quantileSorted(winRates, 0.025), 2), round(quantileSorted(winRates, 0.975), 2)],
    probPositive: round(posCount / B, 4),
    statisticallyPositive: ciLo > 0,
  };
}

/**
 * Evaluates probability calibration & sharpness:
 * - Brier Score & Brier Skill Score (vs base-rate climatology)
 * - Expected Calibration Error (ECE across bins)
 * - 10-decile sureness-vs-accuracy monotonicity ("The surer Theta is, the more often it's right")
 * - Optional Winkler Interval Score vs GARCH(1,1) baseline band!
 * Input predictions: `{ prob: 0..1, outcome: 0|1, sureness?: 0.5..1, realizedRetPct?: number, p05Pct?: number, p95Pct?: number, garchLowPct?: number, garchHighPct?: number }`.
 */
export function computeCalibrationMetrics(predictions, { bins = 10, alpha = 0.1 } = {}) {
  const valid = (Array.isArray(predictions) ? predictions : []).filter(
    p => p && Number.isFinite(p.prob) && p.prob >= 0 && p.prob <= 1 && (p.outcome === 0 || p.outcome === 1),
  );
  const n = valid.length;
  if (!n) {
    return {
      count: 0,
      brierScore: null,
      climatologyBrier: null,
      brierSkillScore: null,
      ece: null,
      deciles: [],
      topDecileAccuracyPct: null,
      bottomDecileAccuracyPct: null,
      monotonicLiftPct: null,
      intervalAudit: null,
    };
  }

  let brierSum = 0;
  let outcomeSum = 0;
  for (let i = 0; i < n; i++) {
    const err = valid[i].prob - valid[i].outcome;
    brierSum += err * err;
    outcomeSum += valid[i].outcome;
  }
  const brierScore = brierSum / n;
  const baseRate = outcomeSum / n;
  const climatologyBrier = baseRate * (1 - baseRate);
  const brierSkillScore = climatologyBrier > EPS ? 1 - brierScore / climatologyBrier : 0;

  // Expected Calibration Error across equal-width probability bins
  const binBuckets = Array.from({ length: bins }, () => ({ sumP: 0, sumY: 0, count: 0 }));
  for (let i = 0; i < n; i++) {
    const bi = Math.min(bins - 1, Math.floor(valid[i].prob * bins));
    binBuckets[bi].sumP += valid[i].prob;
    binBuckets[bi].sumY += valid[i].outcome;
    binBuckets[bi].count++;
  }
  let ece = 0;
  for (const b of binBuckets) {
    if (b.count > 0) ece += (b.count / n) * Math.abs(b.sumP / b.count - b.sumY / b.count);
  }

  // Equal-frequency sureness deciles (1 = least sure -> 10 = surest)
  const ranked = valid
    .map(p => ({
      sureness: Number.isFinite(p.sureness) ? p.sureness : Math.max(p.prob, 1 - p.prob),
      correct: (p.prob >= 0.5 ? 1 : 0) === p.outcome ? 1 : 0,
    }))
    .sort((a, b) => a.sureness - b.sureness);

  const numDeciles = Math.min(10, Math.max(2, Math.floor(n / 2)));
  const deciles = [];
  for (let d = 0; d < numDeciles; d++) {
    const s = Math.floor((d * n) / numDeciles);
    const e = Math.floor(((d + 1) * n) / numDeciles);
    const slice = ranked.slice(s, e);
    if (!slice.length) continue;
    const acc = (slice.reduce((a, x) => a + x.correct, 0) / slice.length) * 100;
    const avgSure = mean(slice.map(x => x.sureness)) * 100;
    deciles.push({
      decile: d + 1,
      count: slice.length,
      avgSurenessPct: round(avgSure, 2),
      accuracyPct: round(acc, 2),
    });
  }

  const bottomDecile = deciles[0]?.accuracyPct ?? null;
  const topDecile = deciles.at(-1)?.accuracyPct ?? null;
  const monotonicLiftPct = topDecile !== null && bottomDecile !== null ? round(topDecile - bottomDecile, 2) : null;

  // Winkler Interval Score vs GARCH(1,1) baseline band (lower Winkler score = sharper + calibrated!)
  const withIntervals = valid.filter(
    p => Number.isFinite(p.realizedRetPct) && Number.isFinite(p.p05Pct) && Number.isFinite(p.p95Pct),
  );
  let intervalAudit = null;
  if (withIntervals.length) {
    const winkler = (lo, hi, y) => {
      const width = Math.max(0, hi - lo);
      if (y < lo) return width + (2 / alpha) * (lo - y);
      if (y > hi) return width + (2 / alpha) * (y - hi);
      return width;
    };
    let covModel = 0;
    let winkModel = 0;
    let widthModel = 0;
    let covGarch = 0;
    let winkGarch = 0;
    let widthGarch = 0;
    let garchCount = 0;

    for (const p of withIntervals) {
      if (p.realizedRetPct >= p.p05Pct && p.realizedRetPct <= p.p95Pct) covModel++;
      winkModel += winkler(p.p05Pct, p.p95Pct, p.realizedRetPct);
      widthModel += p.p95Pct - p.p05Pct;
      if (Number.isFinite(p.garchLowPct) && Number.isFinite(p.garchHighPct)) {
        garchCount++;
        if (p.realizedRetPct >= p.garchLowPct && p.realizedRetPct <= p.garchHighPct) covGarch++;
        winkGarch += winkler(p.garchLowPct, p.garchHighPct, p.realizedRetPct);
        widthGarch += p.garchHighPct - p.garchLowPct;
      }
    }
    const mWink = winkModel / withIntervals.length;
    const gWink = garchCount ? winkGarch / garchCount : null;
    intervalAudit = {
      count: withIntervals.length,
      targetCoveragePct: round((1 - alpha) * 100, 1),
      modelCoveragePct: round((covModel / withIntervals.length) * 100, 2),
      modelAvgWidthPct: round(widthModel / withIntervals.length, 4),
      modelWinklerScore: round(mWink, 4),
      garchCoveragePct: garchCount ? round((covGarch / garchCount) * 100, 2) : null,
      garchAvgWidthPct: garchCount ? round(widthGarch / garchCount, 4) : null,
      garchWinklerScore: gWink !== null ? round(gWink, 4) : null,
      beatsGarchSharpness: gWink !== null ? mWink < gWink : null,
    };
  }

  return {
    count: n,
    brierScore: round(brierScore, 5),
    climatologyBrier: round(climatologyBrier, 5),
    brierSkillScore: round(brierSkillScore, 4),
    ece: round(ece, 5),
    deciles,
    topDecileAccuracyPct: topDecile,
    bottomDecileAccuracyPct: bottomDecile,
    monotonicLiftPct,
    intervalAudit,
  };
}

/**
 * Computes Maker (limit-order) vs Taker (market-order) fee sensitivity & Payoff Skew
 * ("And the winner still loses: right 56% wins 0.58%, wrong 44% loses 0.71%, fee 0.1%").
 */
export function makerVsTakerSensitivity(trades, { makerFeeBps = 2, takerFeeBps = 5, slippageBps = 2 } = {}) {
  const valid = (Array.isArray(trades) ? trades : []).filter(t => t && Number.isFinite(t.grossReturnPct));
  const evalRegime = rtFeePct => {
    const nets = valid.map(t => t.grossReturnPct - rtFeePct);
    const wins = nets.filter(x => x > 0);
    const losses = nets.filter(x => x < 0);
    const avgWin = wins.length ? mean(wins) : 0;
    const avgLoss = losses.length ? Math.abs(mean(losses)) : 0;
    const winRate = nets.length ? wins.length / nets.length : 0;
    const total = nets.reduce((a, b) => a + b, 0);
    const grossWins = wins.reduce((a, b) => a + b, 0);
    const grossLosses = Math.abs(losses.reduce((a, b) => a + b, 0));
    const profitFactor = grossLosses > EPS ? grossWins / grossLosses : grossWins > 0 ? 99 : 0;
    const breakEvenWinPct = avgWin + avgLoss > EPS ? (avgLoss / (avgWin + avgLoss)) * 100 : null;
    return {
      roundTripCostPct: round(rtFeePct, 4),
      trades: nets.length,
      winRatePct: round(winRate * 100, 2),
      avgWinPct: round(avgWin, 4),
      avgLossPct: round(-avgLoss, 4),
      payoffRatio: avgLoss > EPS ? round(avgWin / avgLoss, 3) : null,
      breakEvenWinPct: round(breakEvenWinPct, 2),
      netExpectancyPct: round(nets.length ? total / nets.length : 0, 4),
      totalNetReturnPct: round(total, 4),
      profitFactor: round(profitFactor, 3),
    };
  };

  const gross = evalRegime(0);
  const maker = evalRegime(2 * (makerFeeBps / 100));
  const taker = evalRegime(2 * ((takerFeeBps + slippageBps) / 100));
  return {
    gross,
    maker,
    taker,
    feeDeltaMakerToTakerPct: round(maker.totalNetReturnPct - taker.totalNetReturnPct, 4),
    feeSensitive: maker.totalNetReturnPct > 0 && taker.totalNetReturnPct <= 0,
  };
}

/**
 * Benchmarks famous classic textbook trading signals on any OHLCV history
 * (Bollinger Bands 20/2, RSI 14 30/70, Support/Resistance touch, Liquidity Sweep,
 * Fair Value Gap, MACD 12/26/9, Golden/Death Cross 50/200) — exposing win rate vs
 * true after-fee expectancy & payoff skew (exact #14 Carousel benchmark).
 */
export function benchmarkClassicSignals(rawBars, { horizonBars = 8, feeBps = 5 } = {}) {
  const bars = normalizeSeries(rawBars);
  const H = clamp(Math.round(horizonBars), 1, 48);
  const rtFeePct = 2 * (feeBps / 100);
  if (bars.length < 210 + H) return { barsEvaluated: 0, signals: [] };

  const closes = bars.map(b => b.close);
  const n = bars.length;

  // Precompute EMA 12, 26, MACD, SMA 20, 50, 200, RSI 14
  const ema = (vals, p) => {
    const k = 2 / (p + 1);
    const out = new Array(vals.length);
    out[0] = vals[0];
    for (let i = 1; i < vals.length; i++) out[i] = vals[i] * k + out[i - 1] * (1 - k);
    return out;
  };
  const ema12 = ema(closes, 12);
  const ema26 = ema(closes, 26);
  const macdLine = closes.map((_, i) => ema12[i] - ema26[i]);
  const macdSig = ema(macdLine, 9);

  const smaAt = (i, p) => {
    let s = 0;
    for (let j = i - p + 1; j <= i; j++) s += closes[j];
    return s / p;
  };

  const rsi = new Array(n).fill(50);
  let ag = 0;
  let al = 0;
  for (let i = 1; i < n; i++) {
    const d = closes[i] - closes[i - 1];
    const g = d > 0 ? d : 0;
    const l = d < 0 ? -d : 0;
    if (i <= 14) {
      ag += g / 14;
      al += l / 14;
    } else {
      ag = (ag * 13 + g) / 14;
      al = (al * 13 + l) / 14;
    }
    if (i >= 14) rsi[i] = al <= EPS ? 100 : 100 - 100 / (1 + ag / al);
  }

  const buckets = {
    bollinger_reversion: [],
    rsi_reversion: [],
    support_resistance: [],
    liquidity_sweep: [],
    fair_value_gap: [],
    macd_cross: [],
    golden_cross: [],
  };

  for (let i = 201; i < n - H; i++) {
    const fwdRetPct = ((closes[i + H] - closes[i]) / closes[i]) * 100;
    const push = (key, dir) => buckets[key].push({ direction: dir, grossReturnPct: dir * fwdRetPct, dateKey: bars[i].dateKey });

    // 1. Bollinger Bands (20, 2σ): close outside -> mean-revert back in
    const m20 = smaAt(i, 20);
    let v20 = 0;
    for (let j = i - 19; j <= i; j++) v20 += (closes[j] - m20) ** 2;
    const sd20 = Math.sqrt(v20 / 20);
    if (sd20 > EPS) {
      if (closes[i] < m20 - 2 * sd20) push('bollinger_reversion', 1);
      else if (closes[i] > m20 + 2 * sd20) push('bollinger_reversion', -1);
    }

    // 2. RSI(14): <30 long, >70 short
    if (rsi[i] < 30 && rsi[i - 1] >= 30) push('rsi_reversion', 1);
    else if (rsi[i] > 70 && rsi[i - 1] <= 70) push('rsi_reversion', -1);

    // 3. Support / Resistance (prior 24-bar high/low touch -> bounce)
    let pHi = -Infinity;
    let pLo = Infinity;
    for (let j = i - 24; j < i; j++) {
      if (bars[j].high > pHi) pHi = bars[j].high;
      if (bars[j].low < pLo) pLo = bars[j].low;
    }
    const tol = (pHi - pLo) * 0.02;
    if (bars[i].low <= pLo + tol && bars[i].close > pLo) push('support_resistance', 1);
    else if (bars[i].high >= pHi - tol && bars[i].close < pHi) push('support_resistance', -1);

    // 4. Liquidity Sweep (wick takes prior low/high and closes back inside)
    if (bars[i].low < pLo && bars[i].close > pLo) push('liquidity_sweep', 1);
    else if (bars[i].high > pHi && bars[i].close < pHi) push('liquidity_sweep', -1);

    // 5. Fair Value Gap (3-candle imbalance continuation)
    if (bars[i - 2].high < bars[i].low) push('fair_value_gap', 1);
    else if (bars[i - 2].low > bars[i].high) push('fair_value_gap', -1);

    // 6. MACD (12, 26, 9) crossover
    const prevDiff = macdLine[i - 1] - macdSig[i - 1];
    const curDiff = macdLine[i] - macdSig[i];
    if (prevDiff <= 0 && curDiff > 0) push('macd_cross', 1);
    else if (prevDiff >= 0 && curDiff < 0) push('macd_cross', -1);

    // 7. Golden / Death Cross (SMA 50 crosses SMA 200)
    const p50 = smaAt(i - 1, 50);
    const p200 = smaAt(i - 1, 200);
    const c50 = smaAt(i, 50);
    const c200 = smaAt(i, 200);
    if (p50 <= p200 && c50 > c200) push('golden_cross', 1);
    else if (p50 >= p200 && c50 < c200) push('golden_cross', -1);
  }

  const signals = Object.entries(buckets).map(([id, list]) => {
    const wins = list.filter(x => x.grossReturnPct > 0);
    const losses = list.filter(x => x.grossReturnPct < 0);
    const hitRatePct = list.length ? (wins.length / list.length) * 100 : null;
    const avgWinPct = wins.length ? mean(wins.map(x => x.grossReturnPct)) : null;
    const avgLossPct = losses.length ? mean(losses.map(x => x.grossReturnPct)) : null;
    const grossEvPct = list.length ? mean(list.map(x => x.grossReturnPct)) : null;
    const netEvPct = grossEvPct !== null ? grossEvPct - rtFeePct : null;
    return {
      id,
      signals: list.length,
      hitRatePct: round(hitRatePct, 2),
      avgWinPct: round(avgWinPct, 4),
      avgLossPct: round(avgLossPct, 4),
      grossEvPct: round(grossEvPct, 4),
      netEvPct: round(netEvPct, 4),
      profitableAfterFees: netEvPct !== null && netEvPct > 0,
    };
  }).sort((a, b) => (b.hitRatePct ?? -1) - (a.hitRatePct ?? -1));

  return {
    barsEvaluated: n - 201 - H,
    horizonBars: H,
    roundTripFeePct: round(rtFeePct, 4),
    signals,
  };
}

/**
 * Generates a pure zero-edge symmetric martingale random-walk OHLCV series
 * ("I made this chart by flipping a coin — Pr(x_{t+h} > x_t | x_{0..t}) = 1/2")
 * to verify that any strategy or backtester exhibits ZERO lookahead leakage.
 */
export function generateRandomWalkPlaceboBars({
  count = 600,
  startPrice = 50_000,
  stepSigma = 0.004,
  intervalMs = 300_000,
  startTime = Date.UTC(2026, 0, 1, 0, 0, 0),
  seedKey = 'martingale-placebo-v1',
} = {}) {
  const rng = createDeterministicRng(seedKey);
  const bars = new Array(count);
  let price = startPrice;
  for (let i = 0; i < count; i++) {
    // Box-Muller normal innovation with exact zero drift
    const u1 = Math.max(1e-9, rng());
    const u2 = rng();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    const open = price;
    const close = Math.max(1, open * Math.exp(z * stepSigma));
    const wickUp = Math.abs(Math.sqrt(-2 * Math.log(Math.max(1e-9, rng()))) * Math.cos(2 * Math.PI * rng())) * stepSigma * 0.45;
    const wickDn = Math.abs(Math.sqrt(-2 * Math.log(Math.max(1e-9, rng()))) * Math.cos(2 * Math.PI * rng())) * stepSigma * 0.45;
    const high = Math.max(open, close) * (1 + wickUp);
    const low = Math.max(0.5, Math.min(open, close) * (1 - wickDn));
    const volume = 100 * Math.exp((rng() - 0.5) * 0.8);
    bars[i] = {
      time: startTime + i * intervalMs,
      open: round(open, 4),
      high: round(high, 4),
      low: round(low, 4),
      close: round(close, 4),
      volume: round(volume, 4),
      complete: true,
    };
    price = close;
  }
  return bars;
}

/**
 * Full Walk-Forward Theta Quant Research Pipeline on any OHLCV series:
 * - Purged & embargoed evaluation
 * - Conditional path generation at rolling stride with causal 30d/rolling top-10% selectivity gate
 * - Calibration (Brier score, 10-decile lift, Winkler vs GARCH)
 * - Same-timestamp random coin-flip traders + whole-day block bootstrap
 * - Maker vs Taker sensitivity & classic signals comparison
 */
export function runThetaQuantStudy(rawBars, {
  horizonSteps = 8,
  stride = 4,
  numPaths = 256,
  lookbackCalls = 60,
  selectivityPercentile = 0.9,
  minAbsoluteSureness = 0.58,
  makerFeeBps = 2,
  takerFeeBps = 5,
  slippageBps = 2,
  randomTrials = 500,
  bootstrapResamples = 1000,
  useVolumeBars = false,
} = {}) {
  const prepared = useVolumeBars ? buildVolumeBars(rawBars) : null;
  const series = useVolumeBars ? prepared.bars : normalizeSeries(rawBars);
  const H = clamp(Math.round(horizonSteps), 1, 48);
  const stepStride = Math.max(1, Math.round(stride));
  const minHistory = Math.max(48, H + 24);

  if (series.length < minHistory + H + 12) {
    return { ok: false, reason: 'insufficient_history', barsAvailable: series.length };
  }

  const evalPoints = [];
  for (let i = minHistory; i < series.length - H; i += stepStride) {
    const prefix = series.slice(0, i + 1);
    const pred = generateConditionalPaths(prefix, {
      horizonSteps: H,
      numPaths,
      retainPaths: false,
      seedKey: `study|${series[i].time}|${i}`,
    });
    if (!pred) continue;
    const entry = series[i].close;
    const future = series[i + H].close;
    const realizedRetPct = ((future - entry) / entry) * 100;
    const dir = pred.direction === 'short' ? -1 : 1;
    evalPoints.push({
      index: i,
      time: series[i].time,
      dateKey: series[i].dateKey,
      direction: dir,
      probUp: pred.pUp,
      sureness: pred.sureness,
      p05Pct: pred.p05Pct,
      p95Pct: pred.p95Pct,
      garchLowPct: pred.garchBaselineBand.lowPct,
      garchHighPct: pred.garchBaselineBand.highPct,
      realizedRetPct,
      grossReturnPct: dir * realizedRetPct,
    });
  }

  const gate = evaluateCausalSelectivityGate(
    evalPoints.map(e => e.sureness),
    {
      lookback: Math.min(lookbackCalls, Math.max(10, Math.floor(evalPoints.length * 0.4))),
      minWarmup: Math.min(12, Math.max(5, Math.floor(evalPoints.length * 0.15))),
      percentile: selectivityPercentile,
      minAbsoluteSureness,
    },
  );

  const selectiveTrades = [];
  for (let k = 0; k < evalPoints.length; k++) {
    if (gate.decisions[k]?.active) {
      const e = evalPoints[k];
      selectiveTrades.push({
        ...e,
        netReturnPct: e.grossReturnPct - 2 * (makerFeeBps / 100),
      });
    }
  }

  const allPredictions = evalPoints.map(e => ({
    prob: e.probUp,
    outcome: e.realizedRetPct > 0 ? 1 : 0,
    sureness: e.sureness,
    realizedRetPct: e.realizedRetPct,
    p05Pct: e.p05Pct,
    p95Pct: e.p95Pct,
    garchLowPct: e.garchLowPct,
    garchHighPct: e.garchHighPct,
  }));

  const calibration = computeCalibrationMetrics(allPredictions);
  const feeAudit = makerVsTakerSensitivity(selectiveTrades, { makerFeeBps, takerFeeBps, slippageBps });
  const randomTraders = runSameTimestampRandomTraders(
    selectiveTrades.map(t => ({ direction: t.direction, rawReturnPct: t.realizedRetPct, dateKey: t.dateKey })),
    { trials: randomTrials, roundTripFeePct: 2 * (makerFeeBps / 100) },
  );
  const bootstrap = dayBlockBootstrap(selectiveTrades, { resamples: bootstrapResamples });
  const classicBenchmark = benchmarkClassicSignals(series, { horizonBars: H, feeBps: takerFeeBps });

  return {
    ok: true,
    barType: useVolumeBars ? 'volume' : 'time',
    volumeBarDiagnostics: prepared?.diagnostics || null,
    barsEvaluated: series.length,
    totalCalls: evalPoints.length,
    selectiveCalls: selectiveTrades.length,
    selectivityRatePct: evalPoints.length ? round((selectiveTrades.length / evalPoints.length) * 100, 2) : 0,
    breakOfSilenceCalls: gate.breakOfSilenceCount,
    calibration,
    feeAudit,
    randomTraders,
    bootstrap,
    classicBenchmark,
  };
}
