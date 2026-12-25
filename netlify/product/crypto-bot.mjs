import { randomUUID } from 'node:crypto';
import { fail, commandDigest } from '../terminal/security.mjs';
import { deriveEntitlements } from './entitlements.mjs';
import { change, recordPages, requestId } from './providers-core.mjs';
import { cryptoInstrument, LIVE_CRYPTO_CATALOG } from './nortivo-crypto-live.mjs';
import {
  buildVolumeBars,
  computeSignalOrthogonality,
  generateConditionalPaths,
  evaluateTripleBarrier,
  optimizeStopTarget,
  prunePathsWithObservation,
  purgedEmbargoSplit,
  runSameTimestampRandomTraders,
  dayBlockBootstrap,
  makerVsTakerSensitivity,
  benchmarkClassicSignals,
  runThetaQuantStudy,
} from './nortivo-theta.mjs';

export { runThetaQuantStudy };

export const BOT_KEY_PREFIX = 'crypto-bot:';
export const BOT_INTERVALS = Object.freeze(['5m', '15m', '1h']);
export const BOT_INTERVAL_MS = Object.freeze({
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
});
const BARS_PER_YEAR = Object.freeze({
  '5m': 105_120,
  '15m': 35_040,
  '1h': 8_760,
});

export const AUTO_SCAN_PAIRS = Object.freeze([
  'BTC-USD',
  'ETH-USD',
  'SOL-USD',
  'XRP-USD',
  'BNB-USD',
  'SUI-USD',
  'LINK-USD',
  'AVAX-USD',
]);

export const CRYPTO_BOT_PRESETS = Object.freeze([
  Object.freeze({
    id: 'alpha_ensemble',
    name: 'Smart Auto-Pilot',
    badge: 'Flagship · Adaptive Meta-Bot',
    lineage: 'Multi-regime quant allocator: ADX + Kaufman ER + BB/KC Squeeze + 4× HTF + VWAP/OBV + BTC Shield + Perp Funding/L2 OBI',
    summary: 'Dynamically classifies live markets into Squeeze, Trend, Range, or Risk-Off Cash, scaling via volatility targeting and 3-tier Chandelier exits.',
    rules: Object.freeze([
      'Live 4-regime classifier (Squeeze · Trend · Range · Cash)',
      '4× Higher-Timeframe + BTC Macro Shield + Perp Funding filter',
      'Vol-targeted sizing + 3-tier TP (40% @ 1.6R, 35% @ 3.2R, 25% Chandelier)',
      'Auto drawdown throttle, L2 OBI confluence & 18-bar stale time-stop',
    ]),
    stats: Object.freeze({
      studyReturn: 'Multi-Regime',
      studyDrawdown: 'Vol-Targeted',
      split1R: 1.6,
      split2R: 3.2,
      splitR: 1.6,
      trailAtr: 2.0,
      stopAtr: 1.85,
      timeStopBars: 18,
      cooldownBars: 3,
      maxDailyEntries: 6,
    }),
  }),
  Object.freeze({
    id: 'confirmed_leader',
    name: 'Breakout Hunter',
    badge: '#1 Study · ADX/HTF Upgraded',
    lineage: 'Nortivo 2017–2026 study #1 (+50.4% · 4.8–7.7% DD) upgraded with ADX/ER chop filter, 4× HTF alignment & Chandelier runner',
    summary: '2-bar confirmed breakout above 20-bar high only when Kaufman ER, Wilder ADX, VWAP, and 4× HTF confirm clean directional flow.',
    rules: Object.freeze([
      '2-bar confirmed channel breakout + 4× HTF bullish alignment',
      'Kaufman ER ≥ 0.24 & Wilder ADX ≥ 18 (blocks sideways whipsaw)',
      '3-tier exit: 40% @ +1.8R → BE, 35% @ +3.4R → +1.1R, 25% Chandelier',
      'Vol-targeted sizing + 20-bar stale-trade time-stop',
    ]),
    stats: Object.freeze({
      studyReturn: '+50.4% study',
      studyDrawdown: '4.8–7.7% DD',
      split1R: 1.8,
      split2R: 3.4,
      splitR: 1.8,
      trailAtr: 2.1,
      stopAtr: 1.9,
      timeStopBars: 20,
      cooldownBars: 3,
      maxDailyEntries: 6,
    }),
  }),
  Object.freeze({
    id: 'squeeze_breakout',
    name: 'Coil & Surge',
    badge: 'Institutional BB-in-KC',
    lineage: 'Institutional compression-expansion engine: Bollinger inside Keltner squeeze release + VWAP breach + OBV accumulation',
    summary: 'Waits patiently for Bollinger Bands to compress inside Keltner Channels, then strikes the release expansion above VWAP with volume & OBV.',
    rules: Object.freeze([
      'Bollinger (20, 2σ) compression inside Keltner (20, 1.5 ATR)',
      'Expansion release above rolling VWAP + positive OBV slope',
      'Wilder DI+ > DI− directional dominance + ≥1.2× volume',
      '3-tier Chandelier runner (40% @ 1.8R, 35% @ 3.5R, 25% trail)',
    ]),
    stats: Object.freeze({
      studyReturn: 'BB-in-KC',
      studyDrawdown: 'VWAP + OBV',
      split1R: 1.8,
      split2R: 3.5,
      splitR: 1.8,
      trailAtr: 1.9,
      stopAtr: 1.75,
      timeStopBars: 16,
      cooldownBars: 3,
      maxDailyEntries: 5,
    }),
  }),
  Object.freeze({
    id: 'volume_momentum',
    name: 'Trend Rider',
    badge: 'Mint Cup #1 · CNMS Ranked',
    lineage: 'Mint Cup #1 archetype (trending-list-follower: 63/136 wins) upgraded with Vol-Normalized CNMS, OBV accumulation & BTC Shield',
    summary: 'Rotates into the highest risk-adjusted momentum leaders (CNMS) with EMA 9 > 21 > 50 + VWAP + OBV confirmation and Chandelier trailing.',
    rules: Object.freeze([
      'EMA 9 > 21 > 50 stack + 4× HTF & positive CNMS momentum',
      'Relative volume ≥ 1.25×, OBV rising & RSI 50–74 expansion',
      'BTC Macro Shield halts altcoin chases during BTC risk-off',
      '3-tier exit: 40% @ +1.6R, 35% @ +3.0R, 25% Chandelier 1.7× ATR',
    ]),
    stats: Object.freeze({
      studyReturn: '63/136 Wins',
      studyDrawdown: 'CNMS + BTC',
      split1R: 1.6,
      split2R: 3.0,
      splitR: 1.6,
      trailAtr: 1.7,
      stopAtr: 1.7,
      timeStopBars: 16,
      cooldownBars: 3,
      maxDailyEntries: 6,
    }),
  }),
  Object.freeze({
    id: 'turbo_scalper',
    name: 'Quick Spike Scalper',
    badge: 'Mint Cup 02 Champ',
    lineage: 'Mint Cup 02 Champion Turbo Tuk-Tuk upgraded with VWAP alignment, DI+ flow check, fee-ceiling & 12-bar time-stop',
    summary: 'Strikes sharp ≥1.9× volume surges with strong bullish candle closes above VWAP, locking rapid 3-tier profits with tight Chandelier trail.',
    rules: Object.freeze([
      '≥1.9× volume surge with ≥45% bullish body & top-30% close',
      'Above rolling VWAP & EMA 21 with DI+ > DI− buyer control',
      'Fast 3-tier scale: 45% @ +1.4R, 35% @ +2.5R, 20% 1.4× ATR',
      'Fee-ceiling gate, 4-bar cooldown, 4/day cap & 12-bar time-stop',
    ]),
    stats: Object.freeze({
      studyReturn: '≥1.9× Vol',
      studyDrawdown: '4/day Cap',
      split1R: 1.4,
      split2R: 2.5,
      splitR: 1.4,
      trailAtr: 1.4,
      stopAtr: 1.4,
      timeStopBars: 12,
      cooldownBars: 4,
      maxDailyEntries: 4,
    }),
  }),
  Object.freeze({
    id: 'range_rebound',
    name: 'Safe Dip Buyer',
    badge: 'Anti-Falling-Knife',
    lineage: 'Disciplined flat-regime mean reversion: ADX < 22 + Kaufman ER < 0.28 + VWAP/BB lower-band bullish reclaim',
    summary: 'Never catches falling knives: buys oversold lower-band sweeps strictly inside verified flat regimes after bullish recovery, targeting VWAP & upper band.',
    rules: Object.freeze([
      'Verified flat regime (ADX < 22, ER < 0.28, non-falling HTF)',
      'Lower 1.8σ band / VWAP sweep + bullish recovery & RSI turn',
      '50% partial exit at VWAP / 20-bar mean → break-even stop',
      'Full exit at upper-mid target, regime break, or 16-bar stop',
    ]),
    stats: Object.freeze({
      studyReturn: 'VWAP Mean',
      studyDrawdown: 'ADX < 22 Only',
      split1R: 1.35,
      split2R: 2.3,
      splitR: 1.35,
      trailAtr: 1.4,
      stopAtr: 1.75,
      timeStopBars: 16,
      cooldownBars: 3,
      maxDailyEntries: 4,
    }),
  }),
]);

const PRESET_BY_ID = new Map(CRYPTO_BOT_PRESETS.map(p => [p.id, p]));
export const BOT_STRATEGIES = Object.freeze(CRYPTO_BOT_PRESETS.map(p => p.id));
export const BOT_WARMUP = 60;
const MAX_BOT_FILLS = 80;
const MAX_BOT_EVENTS = 50;
const MAX_CATCHUP_BARS = 48;

const DEFAULT_CONFIG = Object.freeze({
  initialCash: 25_000,
  feeBps: 10,
  slippageBps: 5,
  riskBps: 75,
  maxExposurePct: 40,
  maxDrawdownPct: 12,
  maxPositions: 2,
});

const CONFIG_BOUNDS = Object.freeze({
  initialCash: [500, 1_000_000],
  feeBps: [0, 150],
  slippageBps: [0, 150],
  riskBps: [10, 200],
  maxExposurePct: [5, 85],
  maxDrawdownPct: [3, 30],
  maxPositions: [1, 3],
});

const round = (n, d = 4) => (Number.isFinite(n) ? Number(n.toFixed(d)) : 0);
const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
const round8 = n => Math.round((Number(n) || 0) * 1e8) / 1e8;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const iso = t => new Date(t).toISOString();
const avg = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function botConfig(options = {}) {
  if (options === null || options === undefined) return { ...DEFAULT_CONFIG };
  if (typeof options !== 'object' || Array.isArray(options)) {
    fail('INVALID_BOT_CONFIG', 'Provide valid automated bot configuration settings.', 400);
  }
  const merged = { ...DEFAULT_CONFIG };
  for (const [key, [min, max]] of Object.entries(CONFIG_BOUNDS)) {
    if (options[key] === undefined || options[key] === null || options[key] === '') continue;
    const num = Math.round(Number(options[key]));
    if (!Number.isFinite(num) || num < min || num > max) {
      fail('INVALID_BOT_CONFIG', `Setting ${key} must be between ${min} and ${max}.`, 400);
    }
    merged[key] = num;
  }
  return merged;
}

export function validateBotStrategy(value) {
  const id = typeof value === 'string' ? value.trim() : '';
  if (!PRESET_BY_ID.has(id)) {
    fail('INVALID_BOT_STRATEGY', 'Choose one of the 6 proven crypto bot presets.', 400);
  }
  return PRESET_BY_ID.get(id);
}

export function validateBotInterval(value) {
  const iv = typeof value === 'string' ? value.trim() : '5m';
  if (!BOT_INTERVALS.includes(iv)) {
    fail('INVALID_TIMEFRAME', 'Choose a supported bot timeframe (5m, 15m, 1h).', 400);
  }
  return iv;
}

export function validateBotPair(value) {
  const raw = typeof value === 'string' ? value.trim().toUpperCase() : 'AUTO';
  if (raw === 'AUTO') return 'AUTO';
  return cryptoInstrument(raw).pair;
}

export function normalizeBotBars(rawBars, intervalMs, now = Date.now()) {
  if (!Array.isArray(rawBars) || !rawBars.length) return [];
  const byTime = new Map();
  for (const raw of rawBars) {
    if (!raw || typeof raw !== 'object' || raw.complete === false) continue;
    const t = typeof raw.time === 'number' ? raw.time : Date.parse(raw.time);
    const open = Number(raw.open);
    const high = Number(raw.high);
    const low = Number(raw.low);
    const close = Number(raw.close);
    const volume = Number(raw.volume);
    if (!Number.isSafeInteger(t) || t <= 0) continue;
    if (Number.isFinite(intervalMs) && intervalMs > 0 && t + intervalMs > now + 1000) continue;
    if (![open, high, low, close].every(v => Number.isFinite(v) && v >= 1e-8 && v <= 1e12)) continue;
    if (low > Math.min(open, close) + 1e-9 || high + 1e-9 < Math.max(open, close) || low > high) continue;
    byTime.set(t, {
      time: t,
      open,
      high,
      low,
      close,
      volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
    });
  }
  return [...byTime.entries()].sort((a, b) => a[0] - b[0]).map(([, bar]) => bar);
}

function emaSeries(values, period) {
  const k = 2 / (period + 1);
  const out = new Array(values.length);
  let ema = values[0];
  out[0] = ema;
  for (let i = 1; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

/**
 * Vectorized O(N) Institutional Quant Feature Engine:
 * - EMAs (9, 20, 21, 50, 100)
 * - Wilder ATR(14), Wilder ADX(14), DI+(14), DI-(14), Wilder RSI(14)
 * - Kaufman Efficiency Ratio ER(14)
 * - Bollinger Bands (20, 2.0) & Keltner Channels (20, 1.5 ATR) + Squeeze Bar Counter
 * - Rolling 48-bar Institutional VWAP & Standard Deviation Bands
 * - On-Balance Volume (OBV) & OBV EMA(20) accumulation slope
 * - Realized Vol(20) vs Baseline Vol(60) -> Volatility-Targeting Scalar
 * - Composite Normalized Momentum Score (CNMS)
 * - Strictly Causal 4x Higher-Timeframe (HTF) Trend Alignment (zero lookahead)
 */
export function buildIndicatorCache(bars) {
  const n = bars.length;
  const closes = new Array(n);
  const tr = new Array(n);
  const atr14 = new Array(n);
  const adx14 = new Array(n);
  const plusDi14 = new Array(n);
  const minusDi14 = new Array(n);
  const rsi14 = new Array(n);
  const er14 = new Array(n);
  const obv = new Array(n);
  const vwap48 = new Array(n);
  const vwapStd48 = new Array(n);
  const bbMid = new Array(n);
  const bbUpper = new Array(n);
  const bbLower = new Array(n);
  const kcUpper = new Array(n);
  const kcLower = new Array(n);
  const squeeze = new Array(n);
  const squeezeCount = new Array(n);
  const logRet = new Array(n);
  const realizedVol20 = new Array(n);
  const volScalar = new Array(n);
  const volRegimeZ = new Array(n);
  const flowZScore = new Array(n);
  const vwapZScore = new Array(n);
  const barPressure = new Array(n);
  const cnms = new Array(n);
  const htfAligned = new Array(n);
  const htfFalling = new Array(n);

  for (let i = 0; i < n; i++) {
    closes[i] = bars[i].close;
    logRet[i] = i > 0 && bars[i - 1].close > 0 ? Math.log(bars[i].close / bars[i - 1].close) : 0;
  }

  const ema9 = emaSeries(closes, 9);
  const ema20 = emaSeries(closes, 20);
  const ema21 = emaSeries(closes, 21);
  const ema50 = emaSeries(closes, 50);
  const ema100 = emaSeries(closes, 100);

  // Wilder ATR, ADX, DI+, DI-, RSI & OBV
  let smoothTr = 0, smoothPlusDm = 0, smoothMinusDm = 0, smoothDx = 0;
  let avgGain = 0, avgLoss = 0;
  let runningObv = 0;
  const dxArr = new Array(n).fill(0);

  for (let i = 0; i < n; i++) {
    const b = bars[i];
    if (i === 0) {
      tr[0] = b.high - b.low;
      atr14[0] = tr[0];
      adx14[0] = 20;
      plusDi14[0] = 20;
      minusDi14[0] = 20;
      rsi14[0] = 50;
      obv[0] = 0;
      continue;
    }
    const prev = bars[i - 1];
    const trueRange = Math.max(b.high - b.low, Math.abs(b.high - prev.close), Math.abs(b.low - prev.close));
    tr[i] = trueRange;

    const upMove = b.high - prev.high;
    const downMove = prev.low - b.low;
    const plusDm = upMove > downMove && upMove > 0 ? upMove : 0;
    const minusDm = downMove > upMove && downMove > 0 ? downMove : 0;

    if (i < 14) {
      smoothTr += trueRange;
      smoothPlusDm += plusDm;
      smoothMinusDm += minusDm;
      atr14[i] = smoothTr / i;
      plusDi14[i] = 20;
      minusDi14[i] = 20;
      adx14[i] = 20;
    } else if (i === 14) {
      smoothTr += trueRange;
      smoothPlusDm += plusDm;
      smoothMinusDm += minusDm;
      atr14[i] = smoothTr / 14;
      const pdi = smoothTr > 0 ? (100 * smoothPlusDm) / smoothTr : 0;
      const mdi = smoothTr > 0 ? (100 * smoothMinusDm) / smoothTr : 0;
      plusDi14[i] = pdi;
      minusDi14[i] = mdi;
      const diSum = pdi + mdi;
      dxArr[i] = diSum > 0 ? (100 * Math.abs(pdi - mdi)) / diSum : 0;
      smoothDx = dxArr[i];
      adx14[i] = smoothDx;
    } else {
      smoothTr = smoothTr - smoothTr / 14 + trueRange;
      smoothPlusDm = smoothPlusDm - smoothPlusDm / 14 + plusDm;
      smoothMinusDm = smoothMinusDm - smoothMinusDm / 14 + minusDm;
      atr14[i] = smoothTr / 14;
      const pdi = smoothTr > 0 ? (100 * smoothPlusDm) / smoothTr : 0;
      const mdi = smoothTr > 0 ? (100 * smoothMinusDm) / smoothTr : 0;
      plusDi14[i] = pdi;
      minusDi14[i] = mdi;
      const diSum = pdi + mdi;
      const dx = diSum > 0 ? (100 * Math.abs(pdi - mdi)) / diSum : 0;
      dxArr[i] = dx;
      smoothDx = (smoothDx * 13 + dx) / 14;
      adx14[i] = smoothDx;
    }

    // Wilder RSI(14)
    const chg = b.close - prev.close;
    const gain = chg > 0 ? chg : 0;
    const loss = chg < 0 ? -chg : 0;
    if (i <= 14) {
      avgGain += gain / 14;
      avgLoss += loss / 14;
    } else {
      avgGain = (avgGain * 13 + gain) / 14;
      avgLoss = (avgLoss * 13 + loss) / 14;
    }
    rsi14[i] = avgLoss <= 1e-12 ? (avgGain > 0 ? 100 : 50) : 100 - 100 / (1 + avgGain / avgLoss);

    // OBV
    if (b.close > prev.close) runningObv += b.volume;
    else if (b.close < prev.close) runningObv -= b.volume;
    obv[i] = runningObv;
  }

  const obvEma20 = emaSeries(obv, 20);

  // Rolling ER(14), BB(20,2), KC(20,1.5), Squeeze Counter, VWAP(48), RealizedVol(20), VolScalar, CNMS
  for (let i = 0; i < n; i++) {
    // Kaufman ER(14)
    if (i < 14) {
      er14[i] = 0.25;
    } else {
      const direction = Math.abs(closes[i] - closes[i - 14]);
      let volatility = 0;
      for (let j = i - 13; j <= i; j++) volatility += Math.abs(closes[j] - closes[j - 1]);
      er14[i] = volatility > 1e-12 ? direction / volatility : 0;
    }

    // BB(20, 2.0) & KC(20, 1.5)
    const bbStart = Math.max(0, i - 19);
    const bbLen = i - bbStart + 1;
    let sumC = 0;
    for (let j = bbStart; j <= i; j++) sumC += closes[j];
    const mean = sumC / bbLen;
    let varC = 0;
    for (let j = bbStart; j <= i; j++) varC += (closes[j] - mean) ** 2;
    const std = Math.sqrt(varC / bbLen);
    bbMid[i] = mean;
    bbUpper[i] = mean + 2.0 * std;
    bbLower[i] = mean - 2.0 * std;
    kcUpper[i] = ema20[i] + 1.5 * atr14[i];
    kcLower[i] = ema20[i] - 1.5 * atr14[i];
    const inSqueeze = i >= 20 && std > 0 && bbUpper[i] <= kcUpper[i] && bbLower[i] >= kcLower[i];
    squeeze[i] = inSqueeze;
    squeezeCount[i] = inSqueeze ? (i > 0 ? squeezeCount[i - 1] + 1 : 1) : 0;

    // Rolling 48-bar Institutional VWAP & std dev
    const vStart = Math.max(0, i - 47);
    let pv = 0, volSum = 0;
    for (let j = vStart; j <= i; j++) {
      const tp = (bars[j].high + bars[j].low + bars[j].close) / 3;
      const w = bars[j].volume > 0 ? bars[j].volume : 1;
      pv += tp * w;
      volSum += w;
    }
    const vw = volSum > 0 ? pv / volSum : closes[i];
    let vwVar = 0;
    for (let j = vStart; j <= i; j++) {
      const tp = (bars[j].high + bars[j].low + bars[j].close) / 3;
      const w = bars[j].volume > 0 ? bars[j].volume : 1;
      vwVar += w * ((tp - vw) ** 2);
    }
    vwap48[i] = vw;
    vwapStd48[i] = volSum > 0 ? Math.sqrt(vwVar / volSum) : std;

    // Realized Vol(20) & Baseline Vol(60)
    const rStart = Math.max(1, i - 19);
    const rCount = Math.max(1, i - rStart + 1);
    let rMean = 0;
    for (let j = rStart; j <= i; j++) rMean += logRet[j];
    rMean /= rCount;
    let rVar = 0;
    for (let j = rStart; j <= i; j++) rVar += (logRet[j] - rMean) ** 2;
    const rv20 = Math.sqrt(rVar / rCount);
    realizedVol20[i] = rv20;

    const bStart = Math.max(1, i - 59);
    const bCount = Math.max(1, i - bStart + 1);
    let bMean = 0;
    for (let j = bStart; j <= i; j++) bMean += logRet[j];
    bMean /= bCount;
    let bVar = 0;
    for (let j = bStart; j <= i; j++) bVar += (logRet[j] - bMean) ** 2;
    const baseVol = Math.sqrt(bVar / bCount);
    volScalar[i] = rv20 > 1e-6 && baseVol > 1e-6 ? clamp(baseVol / rv20, 0.45, 1.35) : 1.0;

    // 6 Orthogonal Quantitative Pillars:
    // 1. Volatility expansion/compression regime (log ratio of short vs baseline realized vol)
    volRegimeZ[i] = rv20 > 1e-6 && baseVol > 1e-6 ? round(clamp(Math.log(rv20 / baseVol), -2.5, 2.5), 4) : 0;

    // 2. Anchored fair-value location (VWAP z-score)
    const vwapDenom = Math.max(vwapStd48[i], atr14[i] * 0.25, closes[i] * 1e-4);
    vwapZScore[i] = round(clamp((closes[i] - vwap48[i]) / vwapDenom, -4, 4), 4);

    // 3. Intrabar rejection / candle efficiency pressure
    const rng = bars[i].high - bars[i].low;
    barPressure[i] = rng > 1e-12 ? round(clamp((bars[i].close - bars[i].open) / rng, -1, 1), 4) : 0;

    // 4. Independent volume participation shock (relative volume surprise)
    const vLookStart = Math.max(0, i - 19);
    let vAvg = 0;
    for (let j = vLookStart; j < i; j++) vAvg += bars[j].volume;
    const vCount = Math.max(1, i - vLookStart);
    vAvg /= vCount;
    const rvolLog = vAvg > 1e-9 ? clamp(Math.log((bars[i].volume + 1e-9) / vAvg), -2.5, 2.5) : 0;
    flowZScore[i] = round(rvolLog, 4);

    // 5. Composite Normalized Momentum Score (CNMS)
    const ret12 = i >= 12 && closes[i - 12] > 0 ? (closes[i] / closes[i - 12] - 1) : 0;
    const ret36 = i >= 36 && closes[i - 36] > 0 ? (closes[i] / closes[i - 36] - 1) : ret12;
    const denom = Math.max(rv20 * Math.sqrt(12), 0.004);
    cnms[i] = round((0.45 * ret12 + 0.55 * ret36) / denom, 3);
  }

  // Strictly Causal 4x Higher-Timeframe Trend Alignment (zero lookahead!)
  const htfCloses = [];
  let htfEma12 = closes[0], htfEma26 = closes[0];
  const k12 = 2 / 13, k26 = 2 / 27;
  for (let i = 0; i < n; i++) {
    if ((i + 1) % 4 === 0) {
      const c = closes[i];
      htfCloses.push(c);
      if (htfCloses.length === 1) { htfEma12 = c; htfEma26 = c; }
      else {
        htfEma12 = c * k12 + htfEma12 * (1 - k12);
        htfEma26 = c * k26 + htfEma26 * (1 - k26);
      }
    }
    const bull = closes[i] >= htfEma26 * 0.998 && htfEma12 >= htfEma26 * 0.999;
    const bear = closes[i] < htfEma26 * 0.996 && htfEma12 < htfEma26 * 0.998;
    htfAligned[i] = bull;
    htfFalling[i] = bear;
  }

  return {
    closes, ema9, ema20, ema21, ema50, ema100,
    atr14, adx14, plusDi14, minusDi14, rsi14, er14,
    obv, obvEma20, vwap48, vwapStd48,
    bbMid, bbUpper, bbLower, kcUpper, kcLower, squeeze, squeezeCount,
    realizedVol20, volScalar, volRegimeZ, flowZScore, vwapZScore, barPressure,
    cnms, htfAligned, htfFalling,
  };
}

/**
 * Evaluate Bitcoin's live macro regime to act as a portfolio-wide Risk-Off Shield for altcoins.
 */
export function evaluateBtcMacroRegime(btcBars, idx = null, cache = null) {
  if (!Array.isArray(btcBars) || btcBars.length < BOT_WARMUP) {
    return { status: 'neutral', riskOff: false, bullish: false, adx: 20, er: 0.25, cnms: 0 };
  }
  const ind = cache || buildIndicatorCache(btcBars);
  const i = idx === null ? btcBars.length - 1 : Math.min(idx, btcBars.length - 1);
  if (i < BOT_WARMUP - 1) return { status: 'neutral', riskOff: false, bullish: false, adx: 20, er: 0.25, cnms: 0 };
  const close = btcBars[i].close;
  const ema20 = ind.ema20[i], ema50 = ind.ema50[i];
  const slowSlope = ema50 - ind.ema50[Math.max(0, i - 5)];
  const adx = ind.adx14[i], er = ind.er14[i];
  const riskOff = close < ema50 && ema20 < ema50 && slowSlope < 0 && (adx >= 20 || ind.minusDi14[i] > ind.plusDi14[i] + 5);
  const bullish = close > ema50 && ema20 > ema50 && slowSlope >= 0;
  return {
    status: riskOff ? 'risk_off' : bullish ? 'bullish' : 'neutral',
    riskOff,
    bullish,
    adx: round(adx, 1),
    er: round(er, 2),
    cnms: ind.cnms[i],
    close: round(close, 2),
  };
}

export function botCostCheck(signal, strategyId, cfg, reference = signal.close) {
  const slip = cfg.slippageBps / 10_000;
  const fee = cfg.feeBps / 10_000;
  const breakEvenPct = 100 * (((1 + slip) * (1 + fee)) / ((1 - slip) * (1 - fee)) - 1);
  const preset = PRESET_BY_ID.get(strategyId) || CRYPTO_BOT_PRESETS[0];
  const isRange = strategyId === 'range_rebound' || signal.subStrategy === 'range_rebound';
  const stopDist = preset.stats.stopAtr * (signal.atr || 0);
  const stopPct = reference > 0 ? (100 * stopDist) / reference : 0;
  const distance = isRange
    ? Math.max(0, (signal.mean || reference) - reference)
    : preset.stats.split1R * stopDist;
  const scalePct = reference > 0 ? (100 * distance) / reference : 0;
  const paid = reference * (1 + slip) * (1 + fee);
  const received = (reference + distance) * (1 - slip) * (1 - fee);
  const headroomRatio = breakEvenPct > 0 ? scalePct / breakEvenPct : 10;
  // Institutional friction floor: stop distance must exceed 1.4x round-trip friction
  // and first target must exceed 2.1x round-trip friction so low-vol noise never churns fees.
  const stopClearsFriction = breakEvenPct <= 0 || stopPct >= breakEvenPct * 1.4;
  const covered = received > paid && stopClearsFriction && headroomRatio >= 2.1 && breakEvenPct <= 2.2;
  return {
    breakEvenPct: round(breakEvenPct, 4),
    stopPct: round(stopPct, 4),
    scalePct: round(scalePct, 4),
    headroomRatio: round(headroomRatio, 2),
    covered,
  };
}

/**
 * Evaluate one strategy at bar index `idx` with optional macro BTC shield and live microstructure overlay.
 */
export function evaluateBotSignal(bars, idx, strategyId, cache = null, { pair = 'BTC-USD', btcMacro = null, micro = null } = {}) {
  const preset = validateBotStrategy(strategyId);
  if (!Number.isInteger(idx) || idx < BOT_WARMUP - 1 || idx >= bars.length) {
    fail('INVALID_BOT_HISTORY', 'Insufficient completed candles to evaluate signal.', 400);
  }
  const ind = cache || buildIndicatorCache(bars);
  const bar = bars[idx];
  const prev = bars[idx - 1];
  const prev2 = bars[idx - 2];
  const prior20 = bars.slice(idx - 20, idx);
  const prior19BeforePrev = bars.slice(idx - 21, idx - 1);

  const ema9 = ind.ema9[idx];
  const ema20 = ind.ema20[idx];
  const ema21 = ind.ema21[idx];
  const ema50 = ind.ema50[idx];
  const slowSlope = ema50 - ind.ema50[idx - 5];
  const ema21Slope = ema21 - ind.ema21[idx - 3];
  const atr = ind.atr14[idx];
  const adx = ind.adx14[idx];
  const plusDi = ind.plusDi14[idx];
  const minusDi = ind.minusDi14[idx];
  const er = ind.er14[idx];
  const rsi = ind.rsi14[idx];
  const prevRsi = ind.rsi14[idx - 1];
  const vwap = ind.vwap48[idx];
  const vwapStd = ind.vwapStd48[idx];
  const obvRising = ind.obv[idx] >= ind.obvEma20[idx] && ind.obv[idx] >= ind.obv[idx - 2];
  const volScalar = ind.volScalar[idx];
  const cnms = ind.cnms[idx];
  const htfBull = ind.htfAligned[idx];
  const htfBear = ind.htfFalling[idx];

  const avgVol = avg(prior20.map(c => c.volume));
  const relativeVolume = avgVol > 0 ? bar.volume / avgVol : 1;
  const mean20 = ind.bbMid[idx];
  const sigma20 = (ind.bbUpper[idx] - mean20) / 2;
  const channelHigh20 = Math.max(...prior20.map(c => c.high));
  const priorChannelHigh = Math.max(...prior19BeforePrev.map(c => c.high));
  const lowerBand = Math.min(mean20 - 1.8 * sigma20, vwap - 1.55 * vwapStd);
  const upperMidTarget = Math.max(mean20 + 0.55 * sigma20, vwap + 0.45 * vwapStd);

  // Squeeze compression -> release state
  const recentSqueezeBars = Math.max(ind.squeezeCount[idx - 1], ind.squeezeCount[idx - 2]);
  const squeezeReleased = recentSqueezeBars >= 2 && !ind.squeeze[idx];
  const squeezeTightBreaking = ind.squeezeCount[idx] >= 3 && bar.close > ind.bbUpper[idx];

  const rising = ema20 > ema50 && slowSlope > 0;
  const trending = rising && adx >= 18 && er >= 0.22 && plusDi > minusDi;
  const flatRange = atr > 0 && adx < 22 && er < 0.28 && Math.abs(ema20 - ema50) <= 1.2 * atr && !htfBear;
  const falling = ema20 < ema50 && slowSlope < 0;

  const regime = (squeezeReleased || squeezeTightBreaking) && bar.close > vwap && !htfBear
    ? 'squeeze_release'
    : trending && htfBull
      ? 'trend_expansion'
      : flatRange
        ? 'mean_revert_range'
        : falling || (btcMacro?.riskOff && pair !== 'BTC-USD')
          ? 'risk_off'
          : rising ? 'rising' : 'chop';

  const barRange = bar.high - bar.low;
  const body = Math.max(0, bar.close - bar.open);
  const closeStrength = barRange > 0 ? (bar.close - bar.low) / barRange : 0.5;
  const volRegime = ind.volRegimeZ?.[idx] ?? 0;
  const vwapZ = ind.vwapZScore?.[idx] ?? 0;
  const flowZ = ind.flowZScore?.[idx] ?? 0;
  const barPress = ind.barPressure?.[idx] ?? 0;

  // Orthogonal conviction adjustment: rewards independent factor confirmation
  // (efficiency + volume surprise + candle absorption + clean volatility) and penalizes
  // chasing overextended VWAP blow-offs (>2.4σ) instead of double-counting collinear oscillators.
  const orthogonalBonus = Math.round(
    clamp(er * 14, 0, 8)
    + clamp(flowZ * 4.5, -4, 7)
    + clamp(barPress * 6, -4, 6)
    + (volRegime >= -0.4 && volRegime <= 0.65 ? 3 : -3)
    - (vwapZ > 2.4 ? Math.min(12, (vwapZ - 2.4) * 6) : 0),
  );

  // Individual strategy signal detectors
  const detectConfirmedLeader = () => {
    const twoBar = prev.close > priorChannelHigh && bar.close > priorChannelHigh && bar.close >= prev.close * 0.998;
    const highEffBreak = bar.close > channelHigh20 && prev.close > ema20 && bar.close > bar.open && er >= 0.30 && relativeVolume >= 1.35;
    const ok = rising && htfBull && adx >= 19 && er >= 0.24 && plusDi > minusDi && bar.close > vwap * 0.999 && (twoBar || highEffBreak) && relativeVolume >= 1.05;
    const exitRule = (bar.close < ema50 && ema20 < ema50) || (htfBear && minusDi > plusDi + 6);
    const sc = ok ? clamp(Math.round(
      52 + Math.min(14, cnms * 6) + Math.min(12, er * 26) + (twoBar ? 8 : 4) + (obvRising ? 4 : 0) + orthogonalBonus,
    ), 1, 100) : 0;
    return { ok, exitRule, score: sc, reason: twoBar ? '2-bar HTF confirmed breakout' : 'high-efficiency orthogonal breakout' };
  };

  const detectSqueezeBreakout = () => {
    const release = (recentSqueezeBars >= 3 && !ind.squeeze[idx]) || (ind.squeezeCount[idx] >= 4 && bar.close > ind.bbUpper[idx]);
    const bullishBar = bar.close > bar.open && closeStrength >= 0.62 && bar.close > vwap && bar.close > ema20;
    const ok = release && bullishBar && !htfBear && plusDi > minusDi && obvRising && relativeVolume >= 1.2 && rsi >= 50 && rsi <= 75;
    const exitRule = (bar.close < ema21 && bar.close < vwap) || (minusDi > plusDi + 8 && bar.close < ema20);
    const sc = ok ? clamp(Math.round(
      58 + Math.min(14, recentSqueezeBars * 3) + orthogonalBonus,
    ), 1, 100) : 0;
    return { ok, exitRule, score: sc, reason: `BB/KC squeeze release (${recentSqueezeBars}b coil · VWAP+OBV)` };
  };

  const detectVolumeMomentum = () => {
    const stack = ema9 > ema21 && ema21 > ema50 && ema21Slope > 0;
    const push = bar.close > prev.close && prev.close > prev2.close && bar.close > bar.open;
    const notStretched = atr > 0 && (bar.close - ema9) <= 2.1 * atr;
    const ok = stack && htfBull && adx >= 20 && er >= 0.25 && plusDi > minusDi && push && notStretched && bar.close > vwap && obvRising && cnms >= 0.45 && relativeVolume >= 1.25 && rsi >= 52 && rsi <= 74;
    const exitRule = (bar.close < ema21 && ema9 < ema21) || htfBear;
    const sc = ok ? clamp(Math.round(
      50 + Math.min(18, cnms * 9) + orthogonalBonus + (er >= 0.32 ? 5 : 0),
    ), 1, 100) : 0;
    return { ok, exitRule, score: sc, reason: `CNMS ${cnms} orthogonal leader + flow` };
  };

  const detectTurboScalper = () => {
    const bullishImpulse = bar.close > bar.open && barRange > 0 && body >= 0.45 * barRange && closeStrength >= 0.7;
    const continuation = bar.close > prev.high || (bar.close > prev.close && prev.close >= prev2.close);
    const ok = bar.close > ema21 && bar.close > vwap && ema9 >= ema21 * 0.999 && plusDi > minusDi && bullishImpulse && continuation && relativeVolume >= 1.9 && rsi <= 77;
    const exitRule = bar.close < ema9 && bar.close < bar.open;
    const sc = ok ? clamp(Math.round(
      54 + Math.min(20, (relativeVolume - 1.5) * 11) + orthogonalBonus + (obvRising ? 4 : 0),
    ), 1, 100) : 0;
    return { ok, exitRule, score: sc, reason: `turbo ${round(relativeVolume, 1)}× vol + VWAP surge` };
  };

  const detectRangeRebound = () => {
    const sweptLower = prev.low <= lowerBand || prev.close <= lowerBand;
    const bullishRecovery = bar.close > bar.open && closeStrength >= 0.55 && bar.close >= lowerBand && bar.close < Math.max(mean20, vwap) - 0.45 * atr;
    const rsiTurn = prevRsi <= 35 && rsi > prevRsi + 1;
    const ok = flatRange && sigma20 > 0 && sweptLower && bullishRecovery && rsiTurn && !btcMacro?.riskOff;
    const exitRule = bar.close >= upperMidTarget || falling || htfBear;
    const sc = ok ? clamp(Math.round(
      52 + Math.min(16, Math.abs(Math.min(0, vwapZ)) * 8) + Math.min(14, (38 - prevRsi) * 0.8) + Math.min(10, closeStrength * 10),
    ), 1, 100) : 0;
    return { ok, exitRule, score: sc, reason: 'flat-regime deep VWAP/BB rebound' };
  };

  let setup = false;
  let exit = false;
  let reason = 'monitoring';
  let score = 0;
  let subStrategy = strategyId;

  if (strategyId === 'alpha_ensemble') {
    // High-conviction regime-routed ensemble: routes ONLY A+ setups matching the active regime
    const sq = detectSqueezeBreakout();
    const cl = detectConfirmedLeader();
    const vm = detectVolumeMomentum();
    const ts = detectTurboScalper();
    const rr = detectRangeRebound();
    const candidates = [
      sq.ok && sq.score >= 66 ? { ...sq, sub: 'squeeze_breakout', bonus: 8 } : null,
      cl.ok && cl.score >= 68 ? { ...cl, sub: 'confirmed_leader', bonus: 6 } : null,
      ts.ok && ts.score >= 68 && htfBull ? { ...ts, sub: 'turbo_scalper', bonus: 5 } : null,
      vm.ok && (cl.ok || ts.ok || (vm.score >= 74 && er >= 0.30)) ? { ...vm, sub: 'volume_momentum', bonus: 3 } : null,
      rr.ok && regime === 'mean_revert_range' && rr.score >= 70 && prevRsi <= 32 ? { ...rr, sub: 'range_rebound', bonus: 0 } : null,
    ].filter(Boolean).sort((a, b) => (b.score + b.bonus) - (a.score + a.bonus));

    if (candidates.length && regime !== 'risk_off') {
      const best = candidates[0];
      setup = true;
      subStrategy = best.sub;
      score = Math.min(100, best.score + (candidates.length >= 2 ? 8 : 0));
      reason = candidates.length >= 2
        ? `Sovereign ${candidates.length}-model consensus (${best.reason})`
        : `Sovereign [${regime.replace(/_/g, ' ')}] · ${best.reason}`;
    } else {
      reason = regime === 'risk_off'
        ? 'Risk-Off Cash Shield active'
        : `Awaiting A+ setup · ${regime.replace(/_/g, ' ')} (ADX ${round(adx, 0)} · ER ${round(er, 2)})`;
    }
    exit = (bar.close < ema50 && ema20 < ema50 && minusDi > plusDi + 4) || (htfBear && bar.close < vwap);
  } else if (strategyId === 'confirmed_leader') {
    const r = detectConfirmedLeader();
    setup = r.ok; exit = r.exitRule; score = r.score; if (r.ok) reason = r.reason;
  } else if (strategyId === 'squeeze_breakout') {
    const r = detectSqueezeBreakout();
    setup = r.ok; exit = r.exitRule; score = r.score; if (r.ok) reason = r.reason;
  } else if (strategyId === 'volume_momentum') {
    const r = detectVolumeMomentum();
    setup = r.ok; exit = r.exitRule; score = r.score; if (r.ok) reason = r.reason;
  } else if (strategyId === 'turbo_scalper') {
    const r = detectTurboScalper();
    setup = r.ok; exit = r.exitRule; score = r.score; if (r.ok) reason = r.reason;
  } else {
    const r = detectRangeRebound();
    setup = r.ok; exit = r.exitRule; score = r.score; if (r.ok) reason = r.reason;
  }

  // Institutional Overlays: BTC Macro Shield + Live Perpetual Funding & L2 Order Book Imbalance
  let veto = null;
  let microScalar = 1.0;

  if (atr <= 0) veto = 'flat_market';
  else if (avgVol > 0 && relativeVolume < 0.35) veto = 'low_volume';
  else if (barRange > 3.5 * atr) veto = 'volatility_shock';
  else if (setup && pair !== 'BTC-USD' && btcMacro?.riskOff && subStrategy !== 'range_rebound') {
    veto = 'btc_risk_off';
  }

  if (setup && !veto && micro) {
    const fundPct = micro.derivatives?.fundingAnnualizedPct;
    const obi = micro.orderBook?.obi;
    if (Number.isFinite(fundPct) && fundPct >= 75) {
      veto = 'crowded_funding';
    } else if (Number.isFinite(fundPct) && fundPct >= 50) {
      microScalar *= 0.6;
      score = Math.max(1, score - 8);
    } else if (Number.isFinite(fundPct) && fundPct <= -10) {
      microScalar *= 1.1;
      score = Math.min(100, score + 7);
    }
    if (!veto && Number.isFinite(obi)) {
      if (obi <= -0.55) {
        veto = 'ask_wall_obi';
      } else if (obi >= 0.2) {
        score = Math.min(100, score + 5);
      }
    }
  }

  return {
    strategy: strategyId,
    subStrategy,
    strategyName: preset.name,
    barTime: bar.time,
    signal: veto ? 'wait' : setup ? 'entry' : 'wait',
    exit,
    regime,
    veto,
    reason: veto ? `shielded (${veto.replace(/_/g, ' ')})` : reason,
    score: veto || !setup ? 0 : score,
    atr,
    adx: round(adx, 1),
    er: round(er, 2),
    rsi: round(rsi, 2),
    cnms,
    volScalar: round(volScalar, 2),
    microScalar: round(microScalar, 2),
    htfBull,
    obvRising,
    squeezeBars: recentSqueezeBars,
    relativeVolume: round(relativeVolume, 2),
    ema9, ema20, ema21, ema50,
    vwap,
    channel: channelHigh20,
    mean: Math.max(mean20, vwap),
    upperMidTarget,
    lowerBand,
    close: bar.close,
    swingLow: Math.min(bar.low, prev.low),
  };
}

export function screenBotSignal(signal, strategyId, cfg) {
  const cost = botCostCheck(signal, strategyId, cfg);
  if (signal.signal === 'entry' && !cost.covered) {
    return {
      ...signal,
      cost,
      signal: 'wait',
      veto: 'fee_ceiling',
      reason: `skipped (fee floor ${cost.breakEvenPct}% vs move ${cost.scalePct}%)`,
      score: 0,
    };
  }
  return { ...signal, cost };
}

export function initialBotLedger(cfg) {
  return {
    cash: round2(cfg.initialCash),
    peak: round2(cfg.initialCash),
    equity: round2(cfg.initialCash),
    maxDrawdown: 0,
    position: null,
    positions: [],
    fills: [],
    tradeReturns: [],
    datedTrades: [],
    equityCurve: [round2(cfg.initialCash)],
    realizedPnl: 0,
    grossWinPnl: 0,
    grossLossPnl: 0,
    closedTrades: 0,
    winningTrades: 0,
    consecutiveLosses: 0,
    partialTps: 0,
    timeStops: 0,
    thetaInvalidations: 0,
    costSkips: 0,
    dailySkips: 0,
    shieldSkips: 0,
    fees: 0,
    slippage: 0,
    exposed: 0,
    steps: 0,
    halted: false,
    cooldown: 0,
    entryDay: null,
    dayEntries: 0,
  };
}

function syncPositionsList(state) {
  if (!Array.isArray(state.positions)) {
    state.positions = state.position ? [state.position] : [];
  }
  state.positions = state.positions.filter(p => p && Number(p.qty) > 1e-8);
  state.position = state.positions[0] || null;
}

/**
 * Advance the institutional bot paper ledger by one completed bar for `pair`.
 * Features:
 * - Volatility-Targeted Sizing + Drawdown Risk Throttle + Consecutive-Loss Shield + Funding/OBI Scalar
 * - 3-Tier Institutional Scaling (TP1 40% -> fee-aware break-even, TP2 35% -> +1.1R lock, 25% Chandelier Runner)
 * - Chandelier Trailing Stop (highestHighSinceEntry - trailAtr * ATR)
 * - Stale-Trade Time-Stop (recycles stagnant capital out of dead chop)
 * - Multi-position portfolio support (up to cfg.maxPositions concurrent leaders in AUTO mode)
 */
export function advanceBotBar(state, cfg, signal, bar, pair, screenConfig = cfg, { advanceClock = true } = {}) {
  if (state.halted) return [];
  syncPositionsList(state);
  const preset = PRESET_BY_ID.get(signal.strategy) || CRYPTO_BOT_PRESETS[0];
  const slip = cfg.slippageBps / 10_000;
  const fee = cfg.feeBps / 10_000;
  const stepFills = [];

  const recordFill = (side, qty, refPrice, reason, pnlDelta = null) => {
    const fillPrice = refPrice * (side === 'buy' ? 1 + slip : 1 - slip);
    const notional = qty * fillPrice;
    const feeUsd = notional * fee;
    state.fees += feeUsd;
    state.slippage += qty * Math.abs(fillPrice - refPrice);
    state.cash += (side === 'buy' ? -1 : 1) * notional - feeUsd;
    const fill = {
      id: randomUUID(),
      barTime: iso(bar.time),
      pair,
      side,
      reason,
      quantity: round8(qty),
      price: round(fillPrice, 6),
      notionalUsd: round2(notional),
      feeUsd: round(feeUsd, 4),
      realizedPnlUsd: pnlDelta === null ? null : round2(pnlDelta),
    };
    state.fills.push(fill);
    if (state.fills.length > MAX_BOT_FILLS) state.fills.shift();
    stepFills.push(fill);
    return { fillPrice, feeUsd, fill };
  };

  const getPos = () => state.positions.find(p => p.pair === pair) || null;

  const closeFull = (pos, refPrice, reason) => {
    const execPrice = refPrice * (1 - slip);
    const netProceeds = pos.qty * execPrice * (1 - fee);
    const remainingBasis = pos.costBasisRemaining;
    const legPnl = netProceeds - remainingBasis;
    const totalTradePnl = (pos.partialRealizedPnl || 0) + legPnl;
    const tradeReturnPct = pos.initialCostBasis > 0 ? (totalTradePnl / pos.initialCostBasis) * 100 : 0;

    recordFill('sell', pos.qty, refPrice, reason, legPnl);
    state.closedTrades++;
    state.realizedPnl += legPnl;
    state.tradeReturns = Array.isArray(state.tradeReturns) ? state.tradeReturns : [];
    state.tradeReturns.push(round(tradeReturnPct, 3));
    if (state.tradeReturns.length > 200) state.tradeReturns.shift();

    const rawRetPct = pos.entryPrice > 0 ? ((refPrice - pos.entryPrice) / pos.entryPrice) * 100 : tradeReturnPct;
    state.datedTrades = Array.isArray(state.datedTrades) ? state.datedTrades : [];
    state.datedTrades.push({
      dateKey: iso(bar.time).slice(0, 10),
      direction: 1,
      rawReturnPct: round(rawRetPct, 4),
      grossReturnPct: round(rawRetPct, 4),
      netReturnPct: round(tradeReturnPct, 4),
    });
    if (state.datedTrades.length > 500) state.datedTrades.shift();

    if (totalTradePnl > 0) {
      state.winningTrades++;
      state.grossWinPnl += totalTradePnl;
      state.consecutiveLosses = 0;
    } else if (totalTradePnl < 0) {
      state.grossLossPnl += Math.abs(totalTradePnl);
      state.consecutiveLosses = (state.consecutiveLosses || 0) + 1;
    }
    if (reason === 'time_stop') state.timeStops = (state.timeStops || 0) + 1;
    if (reason === 'theta_invalidation') state.thetaInvalidations = (state.thetaInvalidations || 0) + 1;
    state.positions = state.positions.filter(p => p.pair !== pos.pair);
    syncPositionsList(state);
    state.cooldown = preset.stats.cooldownBars + ((state.consecutiveLosses || 0) >= 2 ? 2 : 0);
  };

  const takePartial = (pos, fractionOfInitial, refPrice, reason, nextStopPrice) => {
    const targetQty = round8(Math.min(pos.qty * 0.85, (pos.initialQty || pos.qty) * fractionOfInitial));
    if (targetQty <= 1e-8 || targetQty >= pos.qty - 1e-8) return false;
    const execPrice = refPrice * (1 - slip);
    const netProceeds = targetQty * execPrice * (1 - fee);
    const basisChunk = pos.costBasisRemaining * (targetQty / pos.qty);
    const partialPnl = netProceeds - basisChunk;
    recordFill('sell', targetQty, refPrice, reason, partialPnl);
    state.realizedPnl += partialPnl;
    state.partialTps++;
    pos.qty = round8(pos.qty - targetQty);
    pos.costBasisRemaining = Math.max(0, pos.costBasisRemaining - basisChunk);
    pos.partialRealizedPnl = (pos.partialRealizedPnl || 0) + partialPnl;
    if (nextStopPrice > pos.stop) {
      pos.stop = round(nextStopPrice, 6);
      pos.trailActive = true;
    }
    return true;
  };

  const existingPos = getPos();
  const maxSlots = Math.max(1, Number(cfg.maxPositions || 1));

  if (!existingPos && !state.cooldown) {
    if (signal.veto === 'fee_ceiling') state.costSkips++;
    else if (signal.veto === 'btc_risk_off' || signal.veto === 'crowded_funding' || signal.veto === 'ask_wall_obi') {
      state.shieldSkips = (state.shieldSkips || 0) + 1;
    }
  }

  const day = iso(bar.time).slice(0, 10);
  if (day !== state.entryDay) {
    state.entryDay = day;
    state.dayEntries = 0;
  }

  const allowedOpen = signal.signal === 'entry'
    && signal.atr > 0
    && Math.abs(bar.open - signal.close) <= 1.25 * signal.atr;

  if (existingPos && (signal.exit || bar.open <= existingPos.stop)) {
    closeFull(existingPos, bar.open, bar.open <= existingPos.stop ? 'gap_stop' : 'rule_exit');
  } else if (
    existingPos
    && signal.theta?.earlyInvalidation === true
    && (!existingPos.partialTaken || signal.theta?.forceExit === true)
  ) {
    // Bayesian / particle-filter early invalidation: cut losing trades fast when conditional posterior flips
    closeFull(existingPos, bar.open, 'theta_invalidation');
  } else if (!existingPos && state.positions.length === 0 && state.cooldown > 0 && advanceClock) {
    state.cooldown--;
  } else if (!existingPos && state.positions.length < maxSlots && state.cooldown === 0 && allowedOpen) {
    if (state.dayEntries >= preset.stats.maxDailyEntries) {
      state.dailySkips++;
    } else if (!botCostCheck(signal, signal.strategy, screenConfig, bar.open).covered) {
      state.costSkips++;
    } else {
      const entryExec = bar.open * (1 + slip);
      const isRangeTrade = signal.strategy === 'range_rebound' || signal.subStrategy === 'range_rebound';
      let initialStop = bar.open - preset.stats.stopAtr * signal.atr;
      if (isRangeTrade && Number.isFinite(signal.swingLow)) {
        initialStop = Math.min(initialStop, signal.swingLow - 0.35 * signal.atr);
      }
      const riskPerUnit = entryExec * (1 + fee) - initialStop * (1 - slip) * (1 - fee);
      if (initialStop > 0 && riskPerUnit > 0) {
        // Institutional dynamic risk scaling: Volatility Target × DD Throttle × Loss-Streak Shield × Microstructure
        const currentDdPct = state.peak > 0 ? Math.max(0, (state.peak - state.equity) / state.peak) * 100 : 0;
        const ddThrottle = currentDdPct >= cfg.maxDrawdownPct * 0.5 ? 0.5 : 1.0;
        const streakThrottle = (state.consecutiveLosses || 0) >= 2 ? 0.7 : 1.0;
        const volMult = clamp(Number(signal.volScalar || 1), 0.45, 1.35);
        const microMult = clamp(Number(signal.microScalar || 1), 0.5, 1.15);
        const effRiskBps = cfg.riskBps * volMult * ddThrottle * streakThrottle * microMult;

        const totalEquity = Math.max(state.cash, state.equity || state.cash);
        const riskBudget = totalEquity * (effRiskBps / 10_000);
        const riskQty = riskBudget / riskPerUnit;

        // Per-slot exposure budget keeps total portfolio exposure inside cfg.maxExposurePct
        const usedNotional = state.positions.reduce((s, p) => s + p.qty * (p.lastMarkPrice || p.entryPrice), 0);
        const remainingExpUsd = Math.max(0, totalEquity * (cfg.maxExposurePct / 100) - usedNotional);
        const perSlotCapUsd = Math.min(remainingExpUsd, (totalEquity * (cfg.maxExposurePct / 100)) / (maxSlots > 1 ? 1.35 : 1), state.cash * 0.96);
        const exposureQty = perSlotCapUsd / (entryExec * (1 + fee));
        const qty = Math.floor(Math.min(riskQty, exposureQty) * 1e8) / 1e8;

        if (qty > 0 && qty * entryExec >= 15) {
          const { fillPrice, feeUsd } = recordFill('buy', qty, bar.open, 'entry');
          const totalCostBasis = qty * fillPrice + feeUsd;
          const rUnit = Math.max(fillPrice - initialStop, signal.atr * 0.5);
          const tp1 = isRangeTrade && signal.mean > fillPrice
            ? Math.max(signal.mean, fillPrice + 1.05 * rUnit)
            : fillPrice + preset.stats.split1R * rUnit;
          const tp2 = isRangeTrade
            ? null
            : fillPrice + preset.stats.split2R * rUnit;
          const fullTarget = isRangeTrade && signal.upperMidTarget > tp1
            ? signal.upperMidTarget
            : null;
          state.dayEntries++;
          const newPos = {
            pair,
            symbol: pair.split('-')[0],
            qty,
            initialQty: qty,
            entryPrice: round(fillPrice, 6),
            entryTime: iso(bar.time),
            initialCostBasis: totalCostBasis,
            costBasisRemaining: totalCostBasis,
            rUnit: round(rUnit, 6),
            stop: round(initialStop, 6),
            initialStop: round(initialStop, 6),
            highestHigh: bar.high,
            partialTarget: round(tp1, 6),
            tp2Target: tp2 ? round(tp2, 6) : null,
            fullTarget: fullTarget ? round(fullTarget, 6) : null,
            partialTaken: false,
            partial2Taken: false,
            partialRealizedPnl: 0,
            trailActive: false,
            trailAtrMult: preset.stats.trailAtr,
            barsHeld: 0,
            lastMarkPrice: bar.close,
            entryReason: signal.reason,
            subStrategy: signal.subStrategy || signal.strategy,
          };
          state.positions.push(newPos);
          syncPositionsList(state);
        }
      }
    }
  }

  const activePos = getPos();
  if (activePos) {
    activePos.barsHeld = (activePos.barsHeld || 0) + 1;
    activePos.lastMarkPrice = bar.close;
    activePos.highestHigh = Math.max(activePos.highestHigh || bar.high, bar.high);

    // Conservative intrabar path: evaluate protective/trailing stop BEFORE upside targets
    if (bar.low <= activePos.stop) {
      closeFull(
        activePos,
        activePos.stop,
        activePos.partial2Taken ? 'chandelier_stop' : activePos.trailActive ? 'trailing_stop' : 'protective_stop',
      );
    } else {
      const breakEvenStop = activePos.entryPrice * (1 + 2 * (fee + slip) + 0.001);
      // Tier 1: Lock 40% (50% for range) at TP1 -> move stop to fee-aware break-even
      if (!activePos.partialTaken && activePos.partialTarget && bar.high >= activePos.partialTarget) {
        const frac1 = activePos.subStrategy === 'range_rebound' ? 0.5 : activePos.subStrategy === 'turbo_scalper' ? 0.45 : 0.4;
        if (takePartial(activePos, frac1, activePos.partialTarget, 'partial_tp', breakEvenStop)) {
          activePos.partialTaken = true;
        }
      }
      // Tier 2: Lock 35% at TP2 (+3.0R-3.5R) -> ratchet stop to +1.1R guaranteed profit lock
      if (getPos() && activePos.partialTaken && !activePos.partial2Taken && activePos.tp2Target && bar.high >= activePos.tp2Target) {
        const lockStop = activePos.entryPrice + 1.1 * (activePos.rUnit || signal.atr);
        if (takePartial(activePos, 0.35, activePos.tp2Target, 'partial_tp2', lockStop)) {
          activePos.partial2Taken = true;
        }
      }
      // Full target (range trades) OR Stale-Trade Time-Stop OR Chandelier Trailing Stop
      if (getPos() && activePos.fullTarget && bar.high >= activePos.fullTarget) {
        closeFull(activePos, activePos.fullTarget, 'target_exit');
      } else if (
        getPos()
        && !activePos.partialTaken
        && preset.stats.timeStopBars
        && activePos.barsHeld >= preset.stats.timeStopBars
        && bar.close < activePos.entryPrice + 0.45 * (activePos.rUnit || signal.atr)
      ) {
        closeFull(activePos, bar.close, 'time_stop');
      } else if (getPos() && signal.atr > 0) {
        // Chandelier Exit: trails highestHighSinceEntry - mult * ATR (strictly monotonic upward)
        const mult = activePos.partial2Taken
          ? activePos.trailAtrMult * 0.85
          : activePos.partialTaken
            ? activePos.trailAtrMult
            : preset.stats.stopAtr * 1.15;
        const chandelier = activePos.highestHigh - mult * signal.atr;
        if (chandelier > activePos.stop) {
          activePos.stop = round(chandelier, 6);
          if (activePos.stop >= activePos.entryPrice) activePos.trailActive = true;
        }
      }
    }
  }

  if (advanceClock) {
    if (state.positions.length > 0) state.exposed++;
    state.steps++;
    const openNetValue = state.positions.reduce((sum, p) => {
      const mk = p.pair === pair ? bar.close : (p.lastMarkPrice || p.entryPrice);
      return sum + p.qty * mk * (1 - slip) * (1 - fee);
    }, 0);
    state.equity = round2(state.cash + openNetValue);
    state.equityCurve = Array.isArray(state.equityCurve) ? state.equityCurve : [round2(cfg.initialCash)];
    state.equityCurve.push(state.equity);
    if (state.equityCurve.length > 260) state.equityCurve.shift();
    state.peak = Math.max(state.peak, state.equity);
    const dd = state.peak > 0 ? Math.max(0, (state.peak - state.equity) / state.peak) : 0;
    state.maxDrawdown = Math.max(state.maxDrawdown, dd);
    if (state.maxDrawdown * 100 >= cfg.maxDrawdownPct) {
      state.halted = true;
    }
  }
  syncPositionsList(state);
  return stepFills;
}

function computeRiskRatios(equityCurve, tradeReturns, interval = '5m', returnPct = 0, maxDrawdownPct = 0) {
  const curve = Array.isArray(equityCurve) ? equityCurve : [];
  let sharpe = null, sortino = null;
  if (curve.length >= 15) {
    const rets = [];
    for (let i = 1; i < curve.length; i++) {
      if (curve[i - 1] > 0) rets.push((curve[i] - curve[i - 1]) / curve[i - 1]);
    }
    const activeRets = rets.filter(r => r !== 0);
    if (activeRets.length >= 4) {
      const mean = avg(rets);
      const variance = avg(rets.map(r => (r - mean) ** 2));
      const std = Math.sqrt(variance);
      const downVar = avg(rets.map(r => (r < 0 ? r * r : 0)));
      const downStd = Math.sqrt(downVar);
      const annFactor = Math.sqrt(BARS_PER_YEAR[interval] || 8_760);
      if (std > 1e-9) sharpe = round(clamp((mean / std) * annFactor, -9.99, 9.99), 2);
      if (downStd > 1e-9) sortino = round(clamp((mean / downStd) * annFactor, -9.99, 9.99), 2);
    }
  }
  const calmar = maxDrawdownPct > 0.05
    ? round(clamp(returnPct / maxDrawdownPct, -25, 25), 2)
    : returnPct > 0 ? 9.99 : 0;

  // Deterministic 100-iteration trade-return bootstrap for honest 5th-percentile tail check
  let monteCarloP05Pct = null, monteCarloMedianPct = null;
  if (Array.isArray(tradeReturns) && tradeReturns.length >= 3) {
    let seed = 0x9e3779b9;
    const nextRand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const outcomes = [];
    const m = tradeReturns.length;
    for (let run = 0; run < 100; run++) {
      let eq = 1;
      for (let k = 0; k < m; k++) {
        const pick = tradeReturns[Math.floor(nextRand() * m)];
        eq *= 1 + (pick / 100) * 0.35;
      }
      outcomes.push((eq - 1) * 100);
    }
    outcomes.sort((a, b) => a - b);
    monteCarloP05Pct = round(outcomes[4], 2);
    monteCarloMedianPct = round(outcomes[49], 2);
  }
  return { sharpe, sortino, calmar, monteCarloP05Pct, monteCarloMedianPct };
}

export function summarizeBotLedger(state, cfg, markQuoteMapOrPrice = null, interval = '5m') {
  syncPositionsList(state);
  const slip = cfg.slippageBps / 10_000;
  const fee = cfg.feeBps / 10_000;
  const getMark = (pair, fallback) => {
    if (typeof markQuoteMapOrPrice === 'number' && Number.isFinite(markQuoteMapOrPrice) && markQuoteMapOrPrice > 0) {
      return markQuoteMapOrPrice;
    }
    if (markQuoteMapOrPrice && typeof markQuoteMapOrPrice === 'object') {
      const px = Number(markQuoteMapOrPrice[pair]);
      if (Number.isFinite(px) && px > 0) return px;
    }
    return fallback;
  };

  let totalLiq = 0, totalUnrealizedUsd = 0, totalBasis = 0;
  const positions = state.positions.map(p => {
    const mark = getMark(p.pair, Number(p.lastMarkPrice || p.entryPrice));
    const marketValue = p.qty * mark;
    const liqVal = marketValue * (1 - slip) * (1 - fee);
    const uPnl = round2(liqVal - p.costBasisRemaining);
    const uPct = p.costBasisRemaining > 0 ? round((uPnl / p.costBasisRemaining) * 100, 2) : 0;
    totalLiq += liqVal;
    totalUnrealizedUsd += uPnl;
    totalBasis += p.costBasisRemaining;
    return {
      pair: p.pair,
      symbol: p.symbol,
      quantity: round8(p.qty),
      initialQuantity: round8(p.initialQty || p.qty),
      entryPrice: round(p.entryPrice, 6),
      markPrice: round(mark, 6),
      marketValueUsd: round2(marketValue),
      unrealizedPnlUsd: uPnl,
      unrealizedPnlPct: uPct,
      stop: round(p.stop, 6),
      partialTarget: p.partialTarget ? round(p.partialTarget, 6) : null,
      tp2Target: p.tp2Target ? round(p.tp2Target, 6) : null,
      fullTarget: p.fullTarget ? round(p.fullTarget, 6) : null,
      partialTaken: Boolean(p.partialTaken),
      partial2Taken: Boolean(p.partial2Taken),
      trailActive: Boolean(p.trailActive),
      barsHeld: p.barsHeld || 0,
      entryTime: p.entryTime,
      entryReason: p.entryReason || null,
      subStrategy: p.subStrategy || null,
    };
  });

  const equity = round2(state.cash + totalLiq);
  const returnPct = cfg.initialCash > 0 ? round(((equity / cfg.initialCash) - 1) * 100, 2) : 0;
  const maxDrawdownPct = round((state.maxDrawdown || 0) * 100, 2);
  const winRatePct = state.closedTrades > 0 ? round((100 * state.winningTrades) / state.closedTrades, 1) : null;
  const profitFactor = state.grossLossPnl > 1e-6
    ? round(state.grossWinPnl / state.grossLossPnl, 2)
    : state.grossWinPnl > 0 ? 9.99 : null;
  const expectancyUsd = state.closedTrades > 0 ? round2((state.realizedPnl || 0) / state.closedTrades) : null;
  const exposurePct = state.steps > 0 ? round((100 * state.exposed) / state.steps, 1) : 0;
  const unrealizedPnlPct = totalBasis > 0 ? round((totalUnrealizedUsd / totalBasis) * 100, 2) : 0;
  const ratios = computeRiskRatios(state.equityCurve, state.tradeReturns, interval, returnPct, maxDrawdownPct);

  const winReturns = (Array.isArray(state.tradeReturns) ? state.tradeReturns : []).filter(r => r > 0);
  const lossReturns = (Array.isArray(state.tradeReturns) ? state.tradeReturns : []).filter(r => r < 0);
  const avgWinPct = winReturns.length ? round(avg(winReturns), 3) : null;
  const avgLossPct = lossReturns.length ? round(avg(lossReturns), 3) : null;
  const payoffRatio = avgWinPct !== null && avgLossPct !== null && Math.abs(avgLossPct) > 1e-6
    ? round(avgWinPct / Math.abs(avgLossPct), 2)
    : null;
  const breakEvenWinPct = avgWinPct !== null && avgLossPct !== null && (avgWinPct + Math.abs(avgLossPct)) > 1e-6
    ? round((Math.abs(avgLossPct) / (avgWinPct + Math.abs(avgLossPct))) * 100, 1)
    : null;

  return {
    cashUsd: round2(state.cash),
    equityUsd: equity,
    initialCashUsd: round2(cfg.initialCash),
    returnPct,
    realizedPnlUsd: round2(state.realizedPnl || 0),
    unrealizedPnlUsd: round2(totalUnrealizedUsd),
    unrealizedPnlPct,
    maxDrawdownPct,
    closedTrades: state.closedTrades || 0,
    winningTrades: state.winningTrades || 0,
    winRatePct,
    avgWinPct,
    avgLossPct,
    payoffRatio,
    breakEvenWinPct,
    profitFactor,
    expectancyUsd,
    sharpe: ratios.sharpe,
    sortino: ratios.sortino,
    calmar: ratios.calmar,
    monteCarloP05Pct: ratios.monteCarloP05Pct,
    monteCarloMedianPct: ratios.monteCarloMedianPct,
    partialTps: state.partialTps || 0,
    timeStops: state.timeStops || 0,
    thetaInvalidations: state.thetaInvalidations || 0,
    costSkips: state.costSkips || 0,
    shieldSkips: state.shieldSkips || 0,
    dailySkips: state.dailySkips || 0,
    feesUsd: round2(state.fees || 0),
    slippageUsd: round2(state.slippage || 0),
    exposurePct,
    steps: state.steps || 0,
    halted: Boolean(state.halted),
    cooldown: state.cooldown || 0,
    position: positions[0] || null,
    positions,
  };
}

function scoreStrategyResult(netSummary, holdoutSummary, stressSummary, wfPositiveFolds = 0) {
  const ddPenalty = netSummary.maxDrawdownPct * 1.65;
  const profitQualityBonus = netSummary.returnPct > 0
    ? Math.min(4.5, netSummary.closedTrades * 0.65)
      + Math.min(3.0, netSummary.partialTps * 0.75)
      + (netSummary.sharpe > 0 ? Math.min(4.0, netSummary.sharpe * 0.9) : 0)
    : 0;
  const stressBonus = netSummary.returnPct > 0 && stressSummary.returnPct > 0
    ? 2.5
    : stressSummary.returnPct < -1 ? -2.5 : 0;
  const wfBonus = netSummary.returnPct > 0 ? wfPositiveFolds * 0.8 : 0;
  return round(
    netSummary.returnPct * 2.0
    + holdoutSummary.returnPct * 1.25
    + profitQualityBonus
    + stressBonus
    + wfBonus
    - ddPenalty
    - (netSummary.halted ? 25 : 0),
    2,
  );
}

/**
 * Attaches strictly causal Theta conditional path density, Triple-Barrier Stop-Hunt Trap
 * analysis, optimal stop/target geometry, and optional live particle-filter early-invalidation
 * checks onto any crypto bot signal without mutating historical bars or peeking forward.
 */
export function attachThetaOverlay(bars, idx, signal, cfg, {
  horizonSteps = 12,
  numPaths = 256,
  openPos = null,
  observedPricesSinceEntry = null,
  entryPathModel = null,
} = {}) {
  if (!Array.isArray(bars) || idx < BOT_WARMUP - 1 || idx >= bars.length) return signal;
  const preset = PRESET_BY_ID.get(signal.strategy) || CRYPTO_BOT_PRESETS[0];
  const prefix = bars.slice(0, idx + 1);
  const model = generateConditionalPaths(prefix, {
    horizonSteps,
    numPaths,
    retainPaths: true,
    feeBps: cfg.feeBps,
    slippageBps: cfg.slippageBps,
    seedKey: `bot-theta|${signal.strategy}|${bars[idx].time}|${horizonSteps}|${numPaths}`,
  });
  if (!model) return signal;

  const stopPct = signal.close > 0 && signal.atr > 0
    ? Math.max(0.2, ((preset.stats.stopAtr * signal.atr) / signal.close) * 100)
    : 1.0;
  const tpPct = stopPct * preset.stats.split1R;
  const barrier = evaluateTripleBarrier(model, {
    side: 'long',
    stopLossPct: stopPct,
    takeProfitPct: tpPct,
    makerFeeBps: Math.max(1, Math.round(cfg.feeBps * 0.4)),
    takerFeeBps: cfg.feeBps,
    slippageBps: cfg.slippageBps,
  });
  const optimal = optimizeStopTarget(model, {
    side: 'long',
    makerFeeBps: Math.max(1, Math.round(cfg.feeBps * 0.4)),
    takerFeeBps: cfg.feeBps,
    slippageBps: cfg.slippageBps,
  });

  let particleUpdate = null;
  let earlyInvalidation = false;
  if (openPos && entryPathModel && Array.isArray(observedPricesSinceEntry) && observedPricesSinceEntry.length >= 1) {
    particleUpdate = prunePathsWithObservation(entryPathModel, observedPricesSinceEntry, {
      positionSide: 'long',
      exitFeeBps: cfg.feeBps + cfg.slippageBps,
    });
    earlyInvalidation = Boolean(particleUpdate?.earlyInvalidation);
  } else if (openPos && model.direction === 'short' && model.sureness >= 0.65 && model.directionalNetEvPct > 0) {
    earlyInvalidation = true;
  }

  return {
    ...signal,
    theta: {
      method: model.method,
      direction: model.direction,
      pUp: model.pUp,
      pDown: model.pDown,
      sureness: model.sureness,
      expectedReturnPct: model.expectedReturnPct,
      garchBaselineBand: model.garchBaselineBand,
      tripleBarrier: barrier,
      noiseStopTrap: Boolean(barrier?.noiseStopTrap),
      optimalStopPct: optimal?.best?.stopLossPct ?? null,
      optimalTargetPct: optimal?.best?.takeProfitPct ?? null,
      particleUpdate,
      earlyInvalidation,
      _model: model,
    },
  };
}

function buildStrategyValidation(ledger, cfg) {
  const trades = Array.isArray(ledger.datedTrades) ? ledger.datedTrades : [];
  const makerFeeBps = Math.max(1, Math.round(cfg.feeBps * 0.4));
  const takerFeeBps = cfg.feeBps;
  const slippageBps = cfg.slippageBps;
  const feeAudit = makerVsTakerSensitivity(trades, { makerFeeBps, takerFeeBps, slippageBps });
  const randomTraders = runSameTimestampRandomTraders(trades, {
    trials: 500,
    roundTripFeePct: 2 * ((cfg.feeBps + cfg.slippageBps) / 100),
    seedKey: `bot-rand|${trades.length}|${cfg.feeBps}`,
  });
  const dayBootstrap = dayBlockBootstrap(trades, {
    resamples: 500,
    seedKey: `bot-boot|${trades.length}|${cfg.feeBps}`,
  });
  return {
    makerVsTaker: {
      makerNetPct: feeAudit.maker.totalNetReturnPct,
      takerNetPct: feeAudit.taker.totalNetReturnPct,
      feeDeltaPct: feeAudit.feeDeltaMakerToTakerPct,
      feeSensitive: feeAudit.feeSensitive,
    },
    payoffSkew: {
      winRatePct: feeAudit.taker.winRatePct,
      avgWinPct: feeAudit.taker.avgWinPct,
      avgLossPct: feeAudit.taker.avgLossPct,
      payoffRatio: feeAudit.taker.payoffRatio,
      breakEvenWinPct: feeAudit.taker.breakEvenWinPct,
      netExpectancyPct: feeAudit.taker.netExpectancyPct,
    },
    randomTraders: {
      trials: randomTraders.trials,
      pValueReturn: randomTraders.pValueReturn,
      beatAllRandomReturn: randomTraders.beatAllRandomReturn,
      luckiestRandomReturnPct: randomTraders.luckiestRandomReturnPct,
      randomReturnBand95: randomTraders.randomReturnBand95,
    },
    dayBootstrap: {
      dayCount: dayBootstrap.dayCount,
      resamples: dayBootstrap.resamples,
      ci95TotalReturnPct: dayBootstrap.ci95TotalReturnPct,
      probPositive: dayBootstrap.probPositive,
      statisticallyPositive: dayBootstrap.statisticallyPositive,
    },
  };
}

function buildIndicatorOrthogonalityForCache(ind, startIdx) {
  const slice = arr => (Array.isArray(arr) ? arr.slice(startIdx) : []);
  // Audit the 6 de-correlated quant pillars driving bot scoring (momentum, efficiency,
  // volatility regime, volume surprise, VWAP structure, and intrabar absorption).
  const orthogonalAudit = computeSignalOrthogonality({
    cnms: slice(ind.cnms),
    er14: slice(ind.er14),
    volRegimeZ: slice(ind.volRegimeZ),
    flowZScore: slice(ind.flowZScore),
    vwapZScore: slice(ind.vwapZScore),
    barPressure: slice(ind.barPressure),
  });
  // Keep legacy collinear oscillator baseline for transparent before/after comparison
  const bbPos = slice(ind.closes).map((c, idx) => {
    const hi = ind.bbUpper[startIdx + idx];
    const lo = ind.bbLower[startIdx + idx];
    return hi > lo ? (c - lo) / (hi - lo) : 0.5;
  });
  const diSpread = slice(ind.plusDi14).map((p, idx) => p - ind.minusDi14[startIdx + idx]);
  const legacyAudit = computeSignalOrthogonality({
    rsi14: slice(ind.rsi14),
    adx14: slice(ind.adx14),
    diSpread,
    er14: slice(ind.er14),
    cnms: slice(ind.cnms),
    bbPosition: bbPos,
  });
  return {
    ...orthogonalAudit,
    legacyEffectiveRank: legacyAudit.effectiveRank,
    legacyRedundancyRatio: legacyAudit.redundancyRatio,
    decorrelationGainPct: legacyAudit.effectiveRank > 0
      ? round(((orthogonalAudit.effectiveRank - legacyAudit.effectiveRank) / legacyAudit.effectiveRank) * 100, 1)
      : 0,
  };
}

export function runBotBacktest(rawBars, { pair, interval = '5m', config = {}, now = Date.now(), source = "Nortivo's Engine (Consolidated Crypto)", btcBars = null } = {}) {
  const cfg = botConfig({ ...config, maxPositions: 1 });
  const validInterval = validateBotInterval(interval);
  const intervalMs = BOT_INTERVAL_MS[validInterval];
  const bars = normalizeBotBars(rawBars, intervalMs, now);
  if (bars.length < BOT_WARMUP + 20) {
    fail('CRYPTO_HISTORY', `Need at least ${BOT_WARMUP + 20} completed ${validInterval} candles for ${pair} (got ${bars.length}).`, 422);
  }
  const ind = buildIndicatorCache(bars);
  const normBtc = btcBars ? normalizeBotBars(btcBars, intervalMs, now) : null;
  const btcInd = normBtc && normBtc.length >= BOT_WARMUP ? buildIndicatorCache(normBtc) : null;
  const btcIdxByTime = normBtc ? new Map(normBtc.map((b, i) => [b.time, i])) : null;

  const evalSpan = bars.length - BOT_WARMUP;
  const embargoBars = Math.min(12, Math.max(2, Math.floor(evalSpan * 0.05)));
  const splitInfo = purgedEmbargoSplit(bars.slice(BOT_WARMUP), { trainRatio: 0.72, embargoBars });
  const split = Math.max(BOT_WARMUP + 5, BOT_WARMUP + splitInfo.testStartIndex);
  const foldSize = Math.max(15, Math.floor(evalSpan / 3));
  const stressedCfg = { ...cfg, feeBps: Math.min(150, cfg.feeBps * 2), slippageBps: Math.min(150, cfg.slippageBps * 2) };

  const last = bars.at(-1);
  const holdStart = bars[BOT_WARMUP];
  const slip = cfg.slippageBps / 10_000;
  const fee = cfg.feeBps / 10_000;
  const buyHoldPct = round((((last.close * (1 - slip) * (1 - fee)) / (holdStart.open * (1 + slip) * (1 + fee))) - 1) * 100, 2);

  const comparisons = CRYPTO_BOT_PRESETS.map(preset => {
    const full = initialBotLedger(cfg);
    const holdout = initialBotLedger(cfg);
    const stressed = initialBotLedger(stressedCfg);
    const folds = [initialBotLedger(cfg), initialBotLedger(cfg), initialBotLedger(cfg)];

    for (let i = BOT_WARMUP; i < bars.length; i++) {
      const bIdx = btcIdxByTime?.get(bars[i - 1].time);
      const btcMacro = normBtc && Number.isInteger(bIdx) ? evaluateBtcMacroRegime(normBtc, bIdx, btcInd) : null;
      const base = evaluateBotSignal(bars, i - 1, preset.id, ind, { pair, btcMacro });
      const screened = screenBotSignal(base, preset.id, cfg);
      advanceBotBar(full, cfg, screened, bars[i], pair, cfg);
      advanceBotBar(stressed, stressedCfg, screened, bars[i], pair, cfg);
      if (i >= split) advanceBotBar(holdout, cfg, screened, bars[i], pair, cfg);
      const foldNum = Math.min(2, Math.floor((i - BOT_WARMUP) / foldSize));
      advanceBotBar(folds[foldNum], cfg, screened, bars[i], pair, cfg);
    }

    const latestBtcMacro = normBtc ? evaluateBtcMacroRegime(normBtc, normBtc.length - 1, btcInd) : null;
    const current = screenBotSignal(evaluateBotSignal(bars, bars.length - 1, preset.id, ind, { pair, btcMacro: latestBtcMacro }), preset.id, cfg);
    const netSummary = summarizeBotLedger(full, cfg, last.close, validInterval);
    const holdoutSummary = summarizeBotLedger(holdout, cfg, last.close, validInterval);
    const stressSummary = summarizeBotLedger(stressed, stressedCfg, last.close, validInterval);
    const foldReturns = folds.map(f => summarizeBotLedger(f, cfg, last.close, validInterval).returnPct);
    const wfPositiveFolds = foldReturns.filter(r => r > 0).length;
    const wfAvgPct = round(avg(foldReturns), 2);
    const compositeScore = scoreStrategyResult(netSummary, holdoutSummary, stressSummary, wfPositiveFolds);

    return {
      strategy: preset.id,
      name: preset.name,
      badge: preset.badge,
      lineage: preset.lineage,
      compositeScore,
      current: {
        signal: current.signal,
        regime: current.regime,
        reason: current.reason,
        score: current.score,
        adx: current.adx,
        er: current.er,
        rsi: current.rsi,
        cnms: current.cnms,
        volScalar: current.volScalar,
        relativeVolume: current.relativeVolume,
        cost: current.cost,
      },
      net: netSummary,
      holdout: {
        returnPct: holdoutSummary.returnPct,
        maxDrawdownPct: holdoutSummary.maxDrawdownPct,
        closedTrades: holdoutSummary.closedTrades,
        winRatePct: holdoutSummary.winRatePct,
      },
      walkForward: {
        avgReturnPct: wfAvgPct,
        positiveFolds: wfPositiveFolds,
        totalFolds: 3,
        folds: foldReturns,
      },
      stressed: {
        returnPct: stressSummary.returnPct,
        maxDrawdownPct: stressSummary.maxDrawdownPct,
        closedTrades: stressSummary.closedTrades,
      },
      validation: buildStrategyValidation(full, cfg),
      fills: full.fills.slice(-14),
    };
  });

  const ranked = [...comparisons].sort((a, b) => b.compositeScore - a.compositeScore);
  const recommendedStrategy = ranked[0]?.strategy || 'alpha_ensemble';
  const volBarsAudit = buildVolumeBars(bars);
  const orthogonality = buildIndicatorOrthogonalityForCache(ind, BOT_WARMUP);
  const classicSignals = bars.length >= 218 ? benchmarkClassicSignals(bars, { horizonBars: 8, feeBps: cfg.feeBps }) : null;

  return {
    mode: 'paper_backtest',
    executionEligible: false,
    pair,
    interval: validInterval,
    source,
    asOf: iso(last.time + intervalMs),
    barsEvaluated: bars.length - BOT_WARMUP,
    start: iso(holdStart.time),
    holdoutStart: iso(bars[split].time),
    embargoBars: splitInfo.embargoBars,
    buyHoldPct,
    config: cfg,
    recommendedStrategy,
    quantAudit: {
      embargoBars: splitInfo.embargoBars,
      signalOrthogonality: orthogonality,
      volumeBarDiagnostics: volBarsAudit.diagnostics,
      classicSignalsBenchmark: classicSignals,
    },
    comparisons,
  };
}

/**
 * Multi-Pair AUTO Portfolio Backtest: evaluates all 6 strategies across the live Top-6/Top-8
 * universe simultaneously with BTC Macro Regime Shield and up to `cfg.maxPositions` concurrent leaders!
 */
export function runPortfolioBacktest(seriesMap, { interval = '5m', config = {}, now = Date.now(), source = "Nortivo's Engine (Consolidated Crypto)" } = {}) {
  const cfg = botConfig(config);
  const validInterval = validateBotInterval(interval);
  const intervalMs = BOT_INTERVAL_MS[validInterval];

  const precomputed = [];
  for (const [pair, rawBars] of Object.entries(seriesMap || {})) {
    const bars = normalizeBotBars(rawBars, intervalMs, now);
    if (bars.length < BOT_WARMUP + 20) continue;
    precomputed.push({
      pair,
      bars,
      ind: buildIndicatorCache(bars),
      byTime: new Map(bars.map((b, idx) => [b.time, idx])),
    });
  }
  if (!precomputed.length) {
    fail('CRYPTO_HISTORY', `Insufficient live ${validInterval} history across AUTO scanner pairs.`, 422);
  }

  const btcEntry = precomputed.find(s => s.pair === 'BTC-USD') || precomputed[0];
  const evalBars = btcEntry.bars.slice(BOT_WARMUP);
  const timeline = evalBars.map(b => b.time);
  const embargoBars = Math.min(12, Math.max(2, Math.floor(timeline.length * 0.05)));
  const splitInfo = purgedEmbargoSplit(evalBars, { trainRatio: 0.72, embargoBars });
  const splitIdx = Math.max(5, Math.min(timeline.length - 5, splitInfo.testStartIndex));
  const stressedCfg = { ...cfg, feeBps: Math.min(150, cfg.feeBps * 2), slippageBps: Math.min(150, cfg.slippageBps * 2) };

  // Equal-weight universe Buy & Hold benchmark
  const bhList = precomputed.map(s => {
    const first = s.bars[BOT_WARMUP], last = s.bars.at(-1);
    return first && last && first.open > 0 ? ((last.close / first.open) - 1) * 100 : 0;
  });
  const buyHoldPct = round(avg(bhList), 2);
  const lastMarks = Object.fromEntries(precomputed.map(s => [s.pair, s.bars.at(-1).close]));

  const runOneStrategy = (presetId, useCfg, startIdx = 0) => {
    const ledger = initialBotLedger(useCfg);
    for (let tIdx = startIdx; tIdx < timeline.length; tIdx++) {
      if (ledger.halted) break;
      const barTime = timeline[tIdx];
      const bIdx = btcEntry.byTime.get(barTime);
      const btcMacro = Number.isInteger(bIdx) && bIdx >= BOT_WARMUP
        ? evaluateBtcMacroRegime(btcEntry.bars, bIdx - 1, btcEntry.ind)
        : null;

      // 1. Manage all currently open positions first
      const openPairs = new Set(ledger.positions.map(p => p.pair));
      for (const openPair of openPairs) {
        const s = precomputed.find(x => x.pair === openPair);
        const idx = s?.byTime.get(barTime);
        if (!s || !Number.isInteger(idx) || idx < BOT_WARMUP) continue;
        const sig = screenBotSignal(evaluateBotSignal(s.bars, idx - 1, presetId, s.ind, { pair: s.pair, btcMacro }), presetId, cfg);
        advanceBotBar(ledger, useCfg, sig, s.bars[idx], s.pair, cfg, { advanceClock: false });
      }

      // 2. If slots available & cooldown clear, pick highest-scoring confirmed leader(s)
      const openSlots = Math.max(0, useCfg.maxPositions - ledger.positions.length);
      if (openSlots > 0 && ledger.cooldown === 0) {
        const candidates = [];
        for (const s of precomputed) {
          if (ledger.positions.some(p => p.pair === s.pair)) continue;
          const idx = s.byTime.get(barTime);
          if (!Number.isInteger(idx) || idx < BOT_WARMUP) continue;
          const sig = screenBotSignal(evaluateBotSignal(s.bars, idx - 1, presetId, s.ind, { pair: s.pair, btcMacro }), presetId, cfg);
          if (sig.signal === 'entry') candidates.push({ s, idx, sig });
        }
        candidates.sort((a, b) => (b.sig.score + b.sig.cnms * 4) - (a.sig.score + a.sig.cnms * 4));
        for (const pick of candidates.slice(0, openSlots)) {
          advanceBotBar(ledger, useCfg, pick.sig, pick.s.bars[pick.idx], pick.s.pair, cfg, { advanceClock: false });
        }
      }

      // 3. Advance portfolio clock once per timestamp
      const refIdx = Number.isInteger(bIdx) && bIdx >= BOT_WARMUP ? bIdx : btcEntry.bars.length - 1;
      const refSig = { strategy: presetId, signal: 'wait', exit: false, atr: btcEntry.ind.atr14[refIdx - 1] || 1, close: btcEntry.bars[refIdx - 1].close };
      advanceBotBar(ledger, useCfg, refSig, btcEntry.bars[refIdx], '__PORTFOLIO_CLOCK__', cfg, { advanceClock: true });
    }
    return ledger;
  };

  const comparisons = CRYPTO_BOT_PRESETS.map(preset => {
    const full = runOneStrategy(preset.id, cfg, 0);
    const holdout = runOneStrategy(preset.id, cfg, splitIdx);
    const stressed = runOneStrategy(preset.id, stressedCfg, 0);
    const latestBtcMacro = evaluateBtcMacroRegime(btcEntry.bars, btcEntry.bars.length - 1, btcEntry.ind);
    const current = screenBotSignal(
      evaluateBotSignal(btcEntry.bars, btcEntry.bars.length - 1, preset.id, btcEntry.ind, { pair: btcEntry.pair, btcMacro: latestBtcMacro }),
      preset.id,
      cfg,
    );
    const netSummary = summarizeBotLedger(full, cfg, lastMarks, validInterval);
    const holdoutSummary = summarizeBotLedger(holdout, cfg, lastMarks, validInterval);
    const stressSummary = summarizeBotLedger(stressed, stressedCfg, lastMarks, validInterval);
    const wfPositiveFolds = (netSummary.returnPct > 0 ? 1 : 0) + (holdoutSummary.returnPct > 0 ? 1 : 0) + (stressSummary.returnPct > 0 ? 1 : 0);
    const compositeScore = scoreStrategyResult(netSummary, holdoutSummary, stressSummary, wfPositiveFolds);

    return {
      strategy: preset.id,
      name: preset.name,
      badge: preset.badge,
      lineage: preset.lineage,
      compositeScore,
      current: {
        signal: current.signal,
        regime: current.regime,
        reason: current.reason,
        score: current.score,
        adx: current.adx,
        er: current.er,
        rsi: current.rsi,
        cnms: current.cnms,
        volScalar: current.volScalar,
        relativeVolume: current.relativeVolume,
        cost: current.cost,
      },
      net: netSummary,
      holdout: {
        returnPct: holdoutSummary.returnPct,
        maxDrawdownPct: holdoutSummary.maxDrawdownPct,
        closedTrades: holdoutSummary.closedTrades,
        winRatePct: holdoutSummary.winRatePct,
      },
      walkForward: {
        avgReturnPct: round((netSummary.returnPct + holdoutSummary.returnPct) / 2, 2),
        positiveFolds: wfPositiveFolds,
        totalFolds: 3,
      },
      stressed: {
        returnPct: stressSummary.returnPct,
        maxDrawdownPct: stressSummary.maxDrawdownPct,
        closedTrades: stressSummary.closedTrades,
      },
      validation: buildStrategyValidation(full, cfg),
      fills: full.fills.slice(-14),
    };
  });

  const ranked = [...comparisons].sort((a, b) => b.compositeScore - a.compositeScore);
  const recommendedStrategy = ranked[0]?.strategy || 'alpha_ensemble';
  const orthogonality = buildIndicatorOrthogonalityForCache(btcEntry.ind, BOT_WARMUP);
  const volBarsAudit = buildVolumeBars(btcEntry.bars);
  const classicSignals = btcEntry.bars.length >= 218
    ? benchmarkClassicSignals(btcEntry.bars, { horizonBars: 8, feeBps: cfg.feeBps })
    : null;

  return {
    mode: 'paper_portfolio_backtest',
    executionEligible: false,
    pair: `AUTO (${precomputed.length} Leaders)`,
    pairsTested: precomputed.map(s => s.pair),
    interval: validInterval,
    source,
    asOf: iso(timeline.at(-1) + intervalMs),
    barsEvaluated: timeline.length,
    start: iso(timeline[0]),
    holdoutStart: iso(timeline[splitIdx]),
    embargoBars: splitInfo.embargoBars,
    buyHoldPct,
    config: cfg,
    recommendedStrategy,
    quantAudit: {
      embargoBars: splitInfo.embargoBars,
      signalOrthogonality: orthogonality,
      volumeBarDiagnostics: volBarsAudit.diagnostics,
      classicSignalsBenchmark: classicSignals,
    },
    comparisons,
  };
}

function defaultBotRecord(now) {
  const config = { ...DEFAULT_CONFIG };
  return {
    version: 3,
    status: 'stopped',
    strategy: 'alpha_ensemble',
    pair: 'AUTO',
    interval: '1h',
    paperOnly: true,
    config,
    ledger: initialBotLedger(config),
    startedAt: null,
    stoppedAt: null,
    lastEvaluatedAt: null,
    lastBarTime: null,
    lastScan: null,
    events: [],
    updatedAt: now,
  };
}

function pushEvent(record, now, type, message, pair = null) {
  record.events = Array.isArray(record.events) ? record.events : [];
  record.events.push({
    id: randomUUID(),
    at: iso(now),
    type,
    pair,
    message: String(message).slice(0, 220),
  });
  if (record.events.length > MAX_BOT_EVENTS) {
    record.events = record.events.slice(-MAX_BOT_EVENTS);
  }
}

export function formatBotState(raw, now, markQuoteMapOrPrice = null) {
  const rec = raw && typeof raw === 'object' ? raw : defaultBotRecord(now);
  const cfg = botConfig(rec.config || DEFAULT_CONFIG);
  const preset = PRESET_BY_ID.get(rec.strategy) || CRYPTO_BOT_PRESETS[0];
  const ledger = rec.ledger || initialBotLedger(cfg);
  const summary = summarizeBotLedger(ledger, cfg, markQuoteMapOrPrice, rec.interval || '5m');

  return {
    status: ledger.halted ? 'halted' : rec.status === 'running' ? 'running' : 'stopped',
    paperOnly: true,
    strategy: preset.id,
    strategyName: preset.name,
    strategyBadge: preset.badge,
    strategyLineage: preset.lineage,
    pair: rec.pair || 'AUTO',
    activePair: summary.position?.pair || (rec.pair === 'AUTO' ? rec.lastScan?.topPair || 'BTC-USD' : rec.pair),
    interval: rec.interval || '5m',
    config: cfg,
    startedAt: rec.startedAt ? iso(rec.startedAt) : null,
    stoppedAt: rec.stoppedAt ? iso(rec.stoppedAt) : null,
    lastEvaluatedAt: rec.lastEvaluatedAt ? iso(rec.lastEvaluatedAt) : null,
    lastBarTime: rec.lastBarTime ? iso(rec.lastBarTime) : null,
    lastScan: rec.lastScan || null,
    summary,
    fills: Array.isArray(ledger.fills) ? ledger.fills.slice(-30).reverse() : [],
    events: Array.isArray(rec.events) ? rec.events.slice(-20).reverse() : [],
    updatedAt: rec.updatedAt ? iso(rec.updatedAt) : iso(now),
  };
}

async function loadCandlesForPair(providers, pair, interval, now, limit = 180) {
  const intervalMs = BOT_INTERVAL_MS[interval];
  const res = await providers.cryptoCandles({ pair, interval, limit });
  const bars = normalizeBotBars(res?.bars, intervalMs, now);
  return { pair, bars, source: res?.source || "Nortivo's Engine (Consolidated Crypto)" };
}

async function loadMicrostructureSafe(providers, pairs) {
  if (typeof providers?.cryptoMicrostructure !== 'function') return {};
  try {
    const res = await providers.cryptoMicrostructure({ pairs, includeBook: true });
    return res?.byPair || {};
  } catch {
    return {};
  }
}

/**
 * Evaluate a running bot record against fresh completed candles + BTC Macro Shield + Live Perp Funding & L2 OBI.
 */
export async function evaluateRunningBot(record, providers, now = Date.now()) {
  if (!record || record.status !== 'running' || record.ledger?.halted) {
    return { advancedBars: 0, newFills: [], markPrices: {} };
  }
  syncPositionsList(record.ledger);
  const cfg = botConfig(record.config || DEFAULT_CONFIG);
  const interval = validateBotInterval(record.interval);
  const strategy = validateBotStrategy(record.strategy).id;
  const isAuto = record.pair === 'AUTO';
  const heldPairs = record.ledger.positions.map(p => p.pair);

  const pairsToFetch = isAuto
    ? [...new Set([...heldPairs, ...AUTO_SCAN_PAIRS])]
    : [...new Set([record.pair, 'BTC-USD'])];

  const [settled, microByPair] = await Promise.all([
    Promise.allSettled(pairsToFetch.map(p => loadCandlesForPair(providers, p, interval, now, 180))),
    loadMicrostructureSafe(providers, isAuto ? [...AUTO_SCAN_PAIRS] : [record.pair]),
  ]);
  const seriesList = settled
    .filter(r => r.status === 'fulfilled' && r.value.bars.length >= BOT_WARMUP + 2)
    .map(r => r.value);

  if (!seriesList.length) {
    record.lastEvaluatedAt = now;
    pushEvent(record, now, 'warning', 'Live candle feed temporarily unavailable; retrying next cycle.');
    return { advancedBars: 0, newFills: [], markPrices: {} };
  }

  const precomputed = seriesList.map(s => ({
    ...s,
    ind: buildIndicatorCache(s.bars),
    byTime: new Map(s.bars.map((b, idx) => [b.time, idx])),
  }));
  const btcSeries = precomputed.find(s => s.pair === 'BTC-USD') || null;
  const markPrices = Object.fromEntries(precomputed.map(s => [s.pair, s.bars.at(-1).close]));

  let advancedBars = 0;
  const newFills = [];

  if (!isAuto) {
    const target = precomputed.find(s => s.pair === record.pair) || precomputed[0];
    const bars = target.bars;
    const lastSeen = Number.isSafeInteger(record.lastBarTime) ? record.lastBarTime : bars.at(-1).time;
    const dueIndices = [];
    for (let i = BOT_WARMUP; i < bars.length; i++) {
      if (bars[i].time > lastSeen) dueIndices.push(i);
    }
    const capped = dueIndices.slice(-MAX_CATCHUP_BARS);
    for (let cPos = 0; cPos < capped.length; cPos++) {
      const idx = capped[cPos];
      const isLatestBar = cPos === capped.length - 1;
      const bIdx = btcSeries?.byTime.get(bars[idx - 1].time);
      const btcMacro = btcSeries && Number.isInteger(bIdx) ? evaluateBtcMacroRegime(btcSeries.bars, bIdx, btcSeries.ind) : null;
      const sig = screenBotSignal(
        evaluateBotSignal(bars, idx - 1, strategy, target.ind, { pair: target.pair, btcMacro, micro: isLatestBar ? microByPair[target.pair] : null }),
        strategy,
        cfg,
      );
      const fills = advanceBotBar(record.ledger, { ...cfg, maxPositions: 1 }, sig, bars[idx], target.pair, cfg);
      for (const fill of fills) {
        newFills.push(fill);
        pushEvent(record, now, 'fill', `${fill.side.toUpperCase()} ${fill.quantity} ${fill.pair} @ $${fill.price} (${fill.reason})`, fill.pair);
      }
      record.lastBarTime = bars[idx].time;
      advancedBars++;
      if (record.ledger.halted) {
        record.status = 'halted';
        pushEvent(record, now, 'halt', `Max drawdown limit (${cfg.maxDrawdownPct}%) reached. Bot halted safely.`, target.pair);
        break;
      }
    }
    const latestBtc = btcSeries ? evaluateBtcMacroRegime(btcSeries.bars, btcSeries.bars.length - 1, btcSeries.ind) : null;
    const latestSig = screenBotSignal(
      evaluateBotSignal(bars, bars.length - 1, strategy, target.ind, { pair: target.pair, btcMacro: latestBtc, micro: microByPair[target.pair] }),
      strategy,
      cfg,
    );
    const latestTheta = attachThetaOverlay(bars, bars.length - 1, latestSig, cfg, { horizonSteps: 12, numPaths: 192 }).theta;
    const publicTheta = latestTheta
      ? {
          direction: latestTheta.direction,
          pUp: latestTheta.pUp,
          pDown: latestTheta.pDown,
          sureness: latestTheta.sureness,
          expectedReturnPct: latestTheta.expectedReturnPct,
          noiseStopTrap: latestTheta.noiseStopTrap,
          trueOddsRatio: latestTheta.tripleBarrier?.trueOddsRatio ?? null,
          optimalStopPct: latestTheta.optimalStopPct,
          optimalTargetPct: latestTheta.optimalTargetPct,
          garchBaselineBand: latestTheta.garchBaselineBand,
        }
      : null;
    record.lastScan = {
      mode: 'single_pair',
      pairsScanned: 1,
      topPair: target.pair,
      btcMacro: latestBtc,
      regime: latestSig.regime,
      signal: latestSig.signal,
      reason: latestSig.reason,
      adx: latestSig.adx,
      er: latestSig.er,
      rsi: latestSig.rsi,
      cnms: latestSig.cnms,
      volScalar: latestSig.volScalar,
      relativeVolume: latestSig.relativeVolume,
      score: latestSig.score,
      price: round(bars.at(-1).close, 6),
      fundingAnnualizedPct: microByPair[target.pair]?.derivatives?.fundingAnnualizedPct ?? null,
      obi: microByPair[target.pair]?.orderBook?.obi ?? null,
      theta: publicTheta,
      at: iso(now),
    };
  } else {
    // AUTO Multi-Pair Portfolio Scanner (up to cfg.maxPositions concurrent leaders + BTC Macro Shield)
    const latestCommonTime = Math.max(...precomputed.map(s => s.bars.at(-1).time));
    const lastSeen = Number.isSafeInteger(record.lastBarTime) ? record.lastBarTime : latestCommonTime;
    const allDueTimes = [...new Set(
      precomputed.flatMap(s => s.bars.slice(BOT_WARMUP).map(b => b.time).filter(t => t > lastSeen)),
    )].sort((a, b) => a - b).slice(-MAX_CATCHUP_BARS);

    for (let tPos = 0; tPos < allDueTimes.length; tPos++) {
      if (record.ledger.halted) break;
      const barTime = allDueTimes[tPos];
      const isLatestBar = tPos === allDueTimes.length - 1;
      const bIdx = btcSeries?.byTime.get(barTime);
      const btcMacro = btcSeries && Number.isInteger(bIdx) && bIdx >= BOT_WARMUP
        ? evaluateBtcMacroRegime(btcSeries.bars, bIdx - 1, btcSeries.ind)
        : null;

      // 1. Manage all open positions
      for (const pos of [...record.ledger.positions]) {
        const held = precomputed.find(s => s.pair === pos.pair);
        const idx = held?.byTime.get(barTime);
        if (!held || !Number.isInteger(idx) || idx < BOT_WARMUP) continue;
        const sig = screenBotSignal(
          evaluateBotSignal(held.bars, idx - 1, strategy, held.ind, { pair: held.pair, btcMacro, micro: isLatestBar ? microByPair[held.pair] : null }),
          strategy,
          cfg,
        );
        const fills = advanceBotBar(record.ledger, cfg, sig, held.bars[idx], held.pair, cfg, { advanceClock: false });
        for (const fill of fills) {
          newFills.push(fill);
          pushEvent(record, now, 'fill', `${fill.side.toUpperCase()} ${fill.quantity} ${fill.pair} @ $${fill.price} (${fill.reason})`, fill.pair);
        }
      }

      // 2. Scan remaining pairs for highest-scoring entries if slots are open
      const freeSlots = Math.max(0, cfg.maxPositions - record.ledger.positions.length);
      if (freeSlots > 0 && record.ledger.cooldown === 0) {
        const candidates = [];
        for (const s of precomputed) {
          if (record.ledger.positions.some(p => p.pair === s.pair)) continue;
          const idx = s.byTime.get(barTime);
          if (!Number.isInteger(idx) || idx < BOT_WARMUP) continue;
          const sig = screenBotSignal(
            evaluateBotSignal(s.bars, idx - 1, strategy, s.ind, { pair: s.pair, btcMacro, micro: isLatestBar ? microByPair[s.pair] : null }),
            strategy,
            cfg,
          );
          if (sig.signal === 'entry') candidates.push({ s, idx, sig });
        }
        candidates.sort((a, b) => (b.sig.score + b.sig.cnms * 4) - (a.sig.score + a.sig.cnms * 4));
        for (const pick of candidates.slice(0, freeSlots)) {
          const fills = advanceBotBar(record.ledger, cfg, pick.sig, pick.s.bars[pick.idx], pick.s.pair, cfg, { advanceClock: false });
          for (const fill of fills) {
            newFills.push(fill);
            pushEvent(record, now, 'fill', `AUTO selected ${pick.s.pair} (score ${pick.sig.score} · CNMS ${pick.sig.cnms}) — ${fill.side.toUpperCase()} ${fill.quantity} @ $${fill.price}`, pick.s.pair);
          }
        }
      }

      // 3. Advance portfolio clock once
      const ref = btcSeries || precomputed[0];
      const rIdx = ref.byTime.get(barTime);
      if (Number.isInteger(rIdx) && rIdx >= BOT_WARMUP) {
        const refSig = { strategy, signal: 'wait', exit: false, atr: ref.ind.atr14[rIdx - 1] || 1, close: ref.bars[rIdx - 1].close };
        advanceBotBar(record.ledger, cfg, refSig, ref.bars[rIdx], '__PORTFOLIO_CLOCK__', cfg, { advanceClock: true });
      }
      record.lastBarTime = barTime;
      advancedBars++;
      if (record.ledger.halted) {
        record.status = 'halted';
        pushEvent(record, now, 'halt', `Max drawdown limit (${cfg.maxDrawdownPct}%) reached. Bot halted safely.`);
        break;
      }
    }

    const latestBtc = btcSeries ? evaluateBtcMacroRegime(btcSeries.bars, btcSeries.bars.length - 1, btcSeries.ind) : null;
    const latestSignals = precomputed.map(s => {
      const m = microByPair[s.pair] || null;
      const sig = screenBotSignal(
        evaluateBotSignal(s.bars, s.bars.length - 1, strategy, s.ind, { pair: s.pair, btcMacro: latestBtc, micro: m }),
        strategy,
        cfg,
      );
      return {
        pair: s.pair,
        price: round(s.bars.at(-1).close, 6),
        regime: sig.regime,
        signal: sig.signal,
        score: sig.score,
        adx: sig.adx,
        er: sig.er,
        rsi: sig.rsi,
        cnms: sig.cnms,
        volScalar: sig.volScalar,
        relativeVolume: sig.relativeVolume,
        fundingAnnualizedPct: m?.derivatives?.fundingAnnualizedPct ?? null,
        obi: m?.orderBook?.obi ?? null,
        reason: sig.reason,
      };
    }).sort((a, b) => (b.score - a.score) || (b.cnms - a.cnms) || (b.relativeVolume - a.relativeVolume));

    const top = latestSignals[0];
    const topSeries = precomputed.find(s => s.pair === top?.pair) || precomputed[0];
    const topThetaRaw = topSeries && top
      ? attachThetaOverlay(topSeries.bars, topSeries.bars.length - 1, { strategy, close: topSeries.bars.at(-1).close, atr: topSeries.ind.atr14.at(-1) }, cfg, { horizonSteps: 12, numPaths: 192 }).theta
      : null;
    const topTheta = topThetaRaw
      ? {
          direction: topThetaRaw.direction,
          pUp: topThetaRaw.pUp,
          pDown: topThetaRaw.pDown,
          sureness: topThetaRaw.sureness,
          expectedReturnPct: topThetaRaw.expectedReturnPct,
          noiseStopTrap: topThetaRaw.noiseStopTrap,
          trueOddsRatio: topThetaRaw.tripleBarrier?.trueOddsRatio ?? null,
          optimalStopPct: topThetaRaw.optimalStopPct,
          optimalTargetPct: topThetaRaw.optimalTargetPct,
          garchBaselineBand: topThetaRaw.garchBaselineBand,
        }
      : null;
    record.lastScan = {
      mode: 'auto_portfolio',
      pairsScanned: latestSignals.length,
      topPair: top?.pair || 'BTC-USD',
      btcMacro: latestBtc,
      regime: top?.regime || 'chop',
      signal: top?.signal || 'wait',
      reason: top?.signal === 'entry'
        ? `${top.pair} armed (score ${top.score} · ADX ${top.adx} · ER ${top.er}) — executes next bar`
        : latestBtc?.riskOff
          ? `BTC Risk-Off Shield active (ADX ${latestBtc.adx}) · Preserving capital across ${latestSignals.length} pairs`
          : `Scanning ${latestSignals.length} leaders · Top: ${top?.pair || 'BTC-USD'} (${String(top?.regime || 'chop').replace(/_/g, ' ')} · CNMS ${top?.cnms ?? 0})`,
      adx: top?.adx ?? null,
      er: top?.er ?? null,
      rsi: top?.rsi ?? null,
      cnms: top?.cnms ?? null,
      volScalar: top?.volScalar ?? null,
      relativeVolume: top?.relativeVolume ?? null,
      score: top?.score ?? 0,
      price: top?.price ?? null,
      fundingAnnualizedPct: top?.fundingAnnualizedPct ?? null,
      obi: top?.obi ?? null,
      theta: topTheta,
      leaders: latestSignals.slice(0, 8),
      at: iso(now),
    };
  }

  record.lastEvaluatedAt = now;
  record.updatedAt = now;
  return { advancedBars, newFills, markPrices };
}

function assertProAccess(ctx) {
  const tier = (ctx.entitlements || deriveEntitlements(ctx.account || {}, ctx.now)).tier;
  if (tier !== 'pro' || ctx.account?.disabled || ctx.account?.deletionRequest) {
    fail('UPGRADE_REQUIRED', 'Automated crypto trading requires Terminal Pro.', 403);
  }
}

async function fetchLiveMarks(providers, pairs) {
  const list = [...new Set((pairs || []).filter(Boolean))];
  if (!list.length || typeof providers?.cryptoQuotes !== 'function') return {};
  const out = {};
  await Promise.allSettled(list.map(async pair => {
    try {
      const q = await providers.cryptoQuotes({ pair });
      const px = Number(q?.bid || q?.price);
      if (Number.isFinite(px) && px > 0) out[pair] = px;
    } catch {}
  }));
  return out;
}

export async function cryptoBotAction(ctx, body, providers, operation) {
  await ctx.requireFeature('market.read');
  assertProAccess(ctx);
  if (typeof providers?.cryptoCandles !== 'function') {
    fail('INTEGRATION_NOT_CONFIGURED', "Automated crypto bots require Nortivo's Engine.", 503);
  }

  const owner = ctx.user.id;
  const key = BOT_KEY_PREFIX + owner;
  const now = ctx.clock?.() ?? ctx.now;

  if (operation === 'bot_state') {
    const row = await ctx.store.get('jobs', key);
    if (row && row.ownerId !== owner) fail('NOT_FOUND', 'This record is unavailable.', 404);
    const record = row?.value ? structuredClone(row.value) : defaultBotRecord(now);
    let markPrices = {};

    const intervalMs = BOT_INTERVAL_MS[record.interval] || 300_000;
    const due = record.status === 'running'
      && !record.ledger?.halted
      && (!Number.isSafeInteger(record.lastBarTime) || now >= record.lastBarTime + intervalMs * 2);

    if (due) {
      try {
        const res = await evaluateRunningBot(record, providers, now);
        markPrices = res.markPrices || {};
        if (res.advancedBars > 0 || !row?.value?.lastEvaluatedAt) {
          await ctx.store.transact([change('jobs', key, owner, row, record)]);
        }
      } catch {}
    }

    syncPositionsList(record.ledger);
    const openPairs = record.ledger.positions.map(p => p.pair);
    if (openPairs.length) {
      const liveMarks = await fetchLiveMarks(providers, openPairs);
      markPrices = { ...markPrices, ...liveMarks };
    }

    return {
      mode: 'paper',
      executionEligible: false,
      presets: CRYPTO_BOT_PRESETS,
      intervals: BOT_INTERVALS,
      autoPairs: AUTO_SCAN_PAIRS,
      pairs: LIVE_CRYPTO_CATALOG.map(c => c.pair),
      bot: formatBotState(record, now, markPrices),
    };
  }

  if (operation === 'bot_backtest') {
    await ctx.rate('crypto-bot', owner, 20, 60_000);
    const rawPair = validateBotPair(body?.pair ?? 'AUTO');
    const interval = validateBotInterval(body?.interval ?? '5m');
    const cfg = botConfig(body?.config || {});

    if (rawPair === 'AUTO' && body?.portfolio !== false) {
      // Real multi-pair AUTO portfolio backtest across Top 6 leaders with BTC Macro Shield!
      const universe = AUTO_SCAN_PAIRS.slice(0, 6);
      const settled = await Promise.allSettled(
        universe.map(p => providers.cryptoCandles({ pair: p, interval, limit: 250 }).then(r => [p, r])),
      );
      const seriesMap = {};
      let src = "Nortivo's Engine (Consolidated Crypto)";
      for (const r of settled) {
        if (r.status === 'fulfilled' && r.value[1]?.bars?.length) {
          seriesMap[r.value[0]] = r.value[1].bars;
          src = r.value[1].source || src;
        }
      }
      if (Object.keys(seriesMap).length >= 2) {
        return runPortfolioBacktest(seriesMap, { interval, config: cfg, now, source: src });
      }
    }

    const targetPair = rawPair === 'AUTO' ? 'BTC-USD' : rawPair;
    const [mainRes, btcRes] = await Promise.allSettled([
      providers.cryptoCandles({ pair: targetPair, interval, limit: 250 }),
      targetPair !== 'BTC-USD' ? providers.cryptoCandles({ pair: 'BTC-USD', interval, limit: 250 }) : Promise.resolve(null),
    ]);
    if (mainRes.status !== 'fulfilled') throw mainRes.reason;
    return runBotBacktest(mainRes.value?.bars, {
      pair: targetPair,
      interval,
      config: cfg,
      now,
      source: mainRes.value?.source || "Nortivo's Engine (Consolidated Crypto)",
      btcBars: btcRes.status === 'fulfilled' ? btcRes.value?.bars : null,
    });
  }

  if (operation === 'bot_tick') {
    await ctx.rate('crypto-bot', owner, 30, 60_000);
    for (let attempt = 0; attempt < 4; attempt++) {
      const row = await ctx.store.get('jobs', key);
      if (row && row.ownerId !== owner) fail('NOT_FOUND', 'This record is unavailable.', 404);
      if (!row?.value || row.value.status !== 'running') {
        fail('BOT_NOT_RUNNING', 'Activate the automated crypto bot before running a cycle.', 409);
      }
      const record = structuredClone(row.value);
      const { advancedBars, newFills, markPrices } = await evaluateRunningBot(record, providers, now);
      const liveMarks = await fetchLiveMarks(providers, record.ledger.positions.map(p => p.pair));
      const commit = await ctx.store.transact([change('jobs', key, owner, row, record)]);
      if (commit.status === 'applied') {
        return {
          mode: 'paper',
          executionEligible: false,
          advancedBars,
          newFills,
          bot: formatBotState(record, now, { ...markPrices, ...liveMarks }),
        };
      }
    }
    fail('CONCURRENT_UPDATE', 'Your automated crypto bot updated in another request. Try again.', 409);
  }

  const token = requestId(body?.requestId);
  const receiptKey = `${key}:${token}`;
  const digest = commandDigest({ operation, ...body });
  await ctx.rate('crypto-bot', owner, 20, 60_000);

  const prior = await ctx.store.get('receipts', receiptKey);
  if (prior) {
    if (prior.ownerId !== owner || prior.value?.digest !== digest) {
      fail('IDEMPOTENCY_CONFLICT', 'That request ID was already used for another crypto bot action.', 409);
    }
    return prior.value.result;
  }

  if (operation === 'bot_start') {
    const preset = validateBotStrategy(body?.strategy ?? 'alpha_ensemble');
    const pair = validateBotPair(body?.pair ?? 'AUTO');
    const interval = validateBotInterval(body?.interval ?? '1h');
    const cfg = botConfig({ ...(body?.config || {}), ...(pair !== 'AUTO' ? { maxPositions: 1 } : {}) });

    const seedPairs = pair === 'AUTO' ? [...AUTO_SCAN_PAIRS] : [...new Set([pair, 'BTC-USD'])];
    const [settled, microByPair] = await Promise.all([
      Promise.allSettled(seedPairs.map(p => loadCandlesForPair(providers, p, interval, now, 180))),
      loadMicrostructureSafe(providers, pair === 'AUTO' ? [...AUTO_SCAN_PAIRS] : [pair]),
    ]);
    const validSeries = settled
      .filter(r => r.status === 'fulfilled' && r.value.bars.length >= BOT_WARMUP + 1)
      .map(r => r.value);

    if (!validSeries.length) {
      fail('PROVIDER_UNAVAILABLE', `Unable to load live ${interval} candles from Nortivo's Engine. Try again in a moment.`, 503);
    }

    const precomputed = validSeries.map(s => ({ ...s, ind: buildIndicatorCache(s.bars) }));
    const btcSeries = precomputed.find(s => s.pair === 'BTC-USD') || null;
    const latestBtc = btcSeries ? evaluateBtcMacroRegime(btcSeries.bars, btcSeries.bars.length - 1, btcSeries.ind) : null;
    const scanTargets = pair === 'AUTO' ? precomputed : precomputed.filter(s => s.pair === pair);
    const latestBarTime = Math.max(...scanTargets.map(s => s.bars.at(-1).time));

    const latestSignals = scanTargets.map(s => {
      const m = microByPair[s.pair] || null;
      const sig = screenBotSignal(
        evaluateBotSignal(s.bars, s.bars.length - 1, preset.id, s.ind, { pair: s.pair, btcMacro: latestBtc, micro: m }),
        preset.id,
        cfg,
      );
      return {
        pair: s.pair,
        price: round(s.bars.at(-1).close, 6),
        regime: sig.regime,
        signal: sig.signal,
        score: sig.score,
        adx: sig.adx,
        er: sig.er,
        rsi: sig.rsi,
        cnms: sig.cnms,
        volScalar: sig.volScalar,
        relativeVolume: sig.relativeVolume,
        fundingAnnualizedPct: m?.derivatives?.fundingAnnualizedPct ?? null,
        obi: m?.orderBook?.obi ?? null,
        reason: sig.reason,
      };
    }).sort((a, b) => (b.score - a.score) || (b.cnms - a.cnms) || (b.relativeVolume - a.relativeVolume));
    const top = latestSignals[0];

    for (let attempt = 0; attempt < 5; attempt++) {
      const existing = await ctx.store.get('receipts', receiptKey);
      if (existing) {
        if (existing.ownerId !== owner || existing.value?.digest !== digest) {
          fail('IDEMPOTENCY_CONFLICT', 'That request ID was already used for another crypto bot action.', 409);
        }
        return existing.value.result;
      }
      const row = await ctx.store.get('jobs', key);
      if (row && row.ownerId !== owner) fail('NOT_FOUND', 'This record is unavailable.', 404);

      const keepLedger = body?.resume === true
        && row?.value?.ledger
        && !row.value.ledger.halted
        && row.value.strategy === preset.id
        && row.value.pair === pair
        && row.value.interval === interval;

      const record = keepLedger ? structuredClone(row.value) : defaultBotRecord(now);
      record.version = 3;
      record.status = 'running';
      record.strategy = preset.id;
      record.pair = pair;
      record.interval = interval;
      record.paperOnly = true;
      record.config = cfg;
      if (!keepLedger) {
        record.ledger = initialBotLedger(cfg);
        record.events = [];
      }
      record.startedAt = keepLedger && record.startedAt ? record.startedAt : now;
      record.stoppedAt = null;
      record.lastEvaluatedAt = now;
      record.lastBarTime = latestBarTime;
      record.lastScan = {
        mode: pair === 'AUTO' ? 'auto_portfolio' : 'single_pair',
        pairsScanned: latestSignals.length,
        topPair: top?.pair || (pair === 'AUTO' ? 'BTC-USD' : pair),
        btcMacro: latestBtc,
        regime: top?.regime || 'chop',
        signal: top?.signal || 'wait',
        reason: top?.signal === 'entry'
          ? `${top.pair} armed (score ${top.score} · ADX ${top.adx}) — executes at next candle open`
          : pair === 'AUTO'
            ? `24/7 Sovereign Scanner armed across ${latestSignals.length} leaders (up to ${cfg.maxPositions} slots) · Top: ${top?.pair}`
            : `24/7 Quant Bot armed on ${pair} (${String(top?.regime || 'chop').replace(/_/g, ' ')} · ADX ${top?.adx ?? '—'})`,
        adx: top?.adx ?? null,
        er: top?.er ?? null,
        rsi: top?.rsi ?? null,
        cnms: top?.cnms ?? null,
        volScalar: top?.volScalar ?? null,
        relativeVolume: top?.relativeVolume ?? null,
        score: top?.score ?? 0,
        price: top?.price ?? null,
        fundingAnnualizedPct: top?.fundingAnnualizedPct ?? null,
        obi: top?.obi ?? null,
        leaders: latestSignals.slice(0, 8),
        at: iso(now),
      };
      record.updatedAt = now;
      pushEvent(
        record,
        now,
        'start',
        `Activated ${preset.name} on ${pair === 'AUTO' ? `AUTO Top ${latestSignals.length} (${cfg.maxPositions} slots)` : pair} (${interval}, $${cfg.initialCash.toLocaleString()} paper capital).`,
        pair === 'AUTO' ? top?.pair || null : pair,
      );

      const result = {
        mode: 'paper',
        executionEligible: false,
        presets: CRYPTO_BOT_PRESETS,
        bot: formatBotState(record, now, top?.price ? { [top.pair]: top.price } : null),
      };
      const commit = await ctx.store.transact([
        change('jobs', key, owner, row, record),
        change('receipts', receiptKey, owner, null, { digest, result, at: now }, now + 86_400_000),
      ]);
      if (commit.status === 'applied') return result;
    }
    fail('CONCURRENT_UPDATE', 'Your automated crypto bot changed. Retry with a new request.', 409);
  }

  if (operation === 'bot_stop') {
    for (let attempt = 0; attempt < 5; attempt++) {
      const existing = await ctx.store.get('receipts', receiptKey);
      if (existing) {
        if (existing.ownerId !== owner || existing.value?.digest !== digest) {
          fail('IDEMPOTENCY_CONFLICT', 'That request ID was already used for another crypto bot action.', 409);
        }
        return existing.value.result;
      }
      const row = await ctx.store.get('jobs', key);
      if (row && row.ownerId !== owner) fail('NOT_FOUND', 'This record is unavailable.', 404);
      const record = row?.value ? structuredClone(row.value) : defaultBotRecord(now);
      const cfg = botConfig(record.config || DEFAULT_CONFIG);
      syncPositionsList(record.ledger);

      if (body?.closePosition === true && record.ledger.positions.length) {
        const liveMarks = await fetchLiveMarks(providers, record.ledger.positions.map(p => p.pair));
        const slip = cfg.slippageBps / 10_000;
        const fee = cfg.feeBps / 10_000;
        for (const pos of [...record.ledger.positions]) {
          const closePrice = liveMarks[pos.pair] || pos.lastMarkPrice || pos.entryPrice;
          const fillPrice = closePrice * (1 - slip);
          const notional = pos.qty * fillPrice;
          const feeUsd = notional * fee;
          const netProceeds = notional - feeUsd;
          const legPnl = netProceeds - pos.costBasisRemaining;
          const totalTradePnl = (pos.partialRealizedPnl || 0) + legPnl;

          record.ledger.fees += feeUsd;
          record.ledger.slippage += pos.qty * Math.abs(fillPrice - closePrice);
          record.ledger.cash = round2(record.ledger.cash + netProceeds);
          record.ledger.realizedPnl += legPnl;
          record.ledger.closedTrades++;
          if (totalTradePnl > 0) {
            record.ledger.winningTrades++;
            record.ledger.grossWinPnl += totalTradePnl;
          } else if (totalTradePnl < 0) {
            record.ledger.grossLossPnl += Math.abs(totalTradePnl);
          }
          record.ledger.fills.push({
            id: randomUUID(),
            barTime: iso(now),
            pair: pos.pair,
            side: 'sell',
            reason: 'manual_stop_close',
            quantity: round8(pos.qty),
            price: round(fillPrice, 6),
            notionalUsd: round2(notional),
            feeUsd: round(feeUsd, 4),
            realizedPnlUsd: round2(legPnl),
          });
          if (record.ledger.fills.length > MAX_BOT_FILLS) record.ledger.fills.shift();
          pushEvent(record, now, 'fill', `Closed ${pos.pair} @ $${round(fillPrice, 6)} on bot stop (${legPnl >= 0 ? '+' : ''}$${round2(legPnl)}).`, pos.pair);
        }
        record.ledger.positions = [];
        record.ledger.position = null;
        record.ledger.equity = round2(record.ledger.cash);
      }

      record.status = 'stopped';
      record.stoppedAt = now;
      record.updatedAt = now;
      pushEvent(record, now, 'stop', 'Automated crypto bot paused by user.');

      const result = {
        mode: 'paper',
        executionEligible: false,
        bot: formatBotState(record, now),
      };
      const commit = await ctx.store.transact([
        change('jobs', key, owner, row, record),
        change('receipts', receiptKey, owner, null, { digest, result, at: now }, now + 86_400_000),
      ]);
      if (commit.status === 'applied') return result;
    }
    fail('CONCURRENT_UPDATE', 'Your automated crypto bot changed. Retry with a new request.', 409);
  }

  if (operation === 'bot_reset') {
    for (let attempt = 0; attempt < 5; attempt++) {
      const existing = await ctx.store.get('receipts', receiptKey);
      if (existing) {
        if (existing.ownerId !== owner || existing.value?.digest !== digest) {
          fail('IDEMPOTENCY_CONFLICT', 'That request ID was already used for another crypto bot action.', 409);
        }
        return existing.value.result;
      }
      const row = await ctx.store.get('jobs', key);
      if (row && row.ownerId !== owner) fail('NOT_FOUND', 'This record is unavailable.', 404);
      if (row?.value?.status === 'running') {
        fail('BOT_RUNNING', 'Stop the automated crypto bot before resetting its ledger.', 409);
      }
      const next = defaultBotRecord(now);
      const result = {
        mode: 'paper',
        executionEligible: false,
        bot: formatBotState(next, now),
      };
      const commit = await ctx.store.transact([
        change('jobs', key, owner, row, next),
        change('receipts', receiptKey, owner, null, { digest, result, at: now }, now + 86_400_000),
      ]);
      if (commit.status === 'applied') return result;
    }
    fail('CONCURRENT_UPDATE', 'Your automated crypto bot changed. Retry with a new request.', 409);
  }

  fail('INVALID_REQUEST', 'Unsupported crypto bot operation.', 400);
}

/**
 * Scheduled 24/7 background runner (invoked by Netlify Scheduled Function every 5 minutes).
 */
export async function tickAllCryptoBots({ store, providers, clock = Date.now } = {}) {
  if (!store || !providers) {
    return { scanned: 0, due: 0, advanced: 0, fills: 0, errors: 0 };
  }
  const now = clock();
  let scanned = 0, due = 0, advanced = 0, fills = 0, errors = 0;

  for await (const rows of recordPages(store, 'jobs', { prefix: BOT_KEY_PREFIX, limit: 100 })) {
    for (const row of rows) {
      scanned++;
      const val = row?.value;
      if (!val || val.status !== 'running' || val.ledger?.halted) continue;
      const intervalMs = BOT_INTERVAL_MS[val.interval] || 300_000;
      const isDue = !Number.isSafeInteger(val.lastBarTime) || now >= val.lastBarTime + intervalMs * 2;
      if (!isDue) continue;
      due++;
      try {
        const record = structuredClone(val);
        const res = await evaluateRunningBot(record, providers, now);
        if (res.advancedBars > 0) {
          const commit = await store.transact([change('jobs', row.key, row.ownerId, row, record)]);
          if (commit.status === 'applied') {
            advanced++;
            fills += res.newFills.length;
          }
        }
      } catch {
        errors++;
      }
    }
  }
  return { scanned, due, advanced, fills, errors };
}
