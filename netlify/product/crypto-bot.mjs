import { randomUUID } from 'node:crypto';
import { fail, commandDigest } from '../terminal/security.mjs';
import { deriveEntitlements } from './entitlements.mjs';
import { change, recordPages, requestId } from './providers-core.mjs';
import { cryptoInstrument, LIVE_CRYPTO_CATALOG } from './nortivo-crypto-live.mjs';

export const BOT_KEY_PREFIX = 'crypto-bot:';
export const BOT_INTERVALS = Object.freeze(['5m', '15m', '1h']);
export const BOT_INTERVAL_MS = Object.freeze({
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
});

export const AUTO_SCAN_PAIRS = Object.freeze([
  'BTC-USD',
  'ETH-USD',
  'SOL-USD',
  'XRP-USD',
  'BNB-USD',
  'SUI-USD',
]);

export const CRYPTO_BOT_PRESETS = Object.freeze([
  Object.freeze({
    id: 'confirmed_leader',
    name: 'Confirmed Leader',
    badge: 'Recommended · #1 Risk-Adjusted',
    lineage: 'Nortivo 2017–2026 study (+50.4% · 4.8–7.7% DD) + Mint Cup split-runner exits',
    summary: '2-bar confirmed breakout above 20-bar high in a rising trend, locking 50% at +2.0R then trailing the runner at 1.8× ATR.',
    rules: Object.freeze([
      '2-bar confirmed close above 20-bar channel high',
      'EMA 20 > EMA 50 with positive slow slope',
      '50% split take-profit at +2.0R → break-even stop',
      '1.8× ATR trailing runner + 3-bar anti-churn cooldown',
    ]),
    stats: Object.freeze({
      studyReturn: '+50.4%',
      studyDrawdown: '4.8–7.7%',
      splitR: 2.0,
      trailAtr: 1.8,
      stopAtr: 1.9,
      cooldownBars: 3,
      maxDailyEntries: 6,
    }),
  }),
  Object.freeze({
    id: 'volume_momentum',
    name: 'Momentum Runner',
    badge: '46.3% Win Archetype',
    lineage: 'Mint Cup #1 live archetype (trending-list-follower: 63/136 winning rounds, Hopscotch Roo & Velvet Rope Bouncer)',
    summary: 'Follows volume-backed leaders with EMA 9 > 21 > 50 alignment and healthy RSI expansion, taking 50% at +1.8R and trailing the rest.',
    rules: Object.freeze([
      'EMA 9 > EMA 21 > EMA 50 trend stack + 2-bar push',
      'Relative volume ≥ 1.25× & RSI 52–76 expansion',
      '50% split take-profit at +1.8R → break-even stop',
      '1.5× ATR trailing runner + fee-ceiling gate',
    ]),
    stats: Object.freeze({
      studyReturn: '63/136 W',
      studyDrawdown: '46.3% WR',
      splitR: 1.8,
      trailAtr: 1.5,
      stopAtr: 1.7,
      cooldownBars: 3,
      maxDailyEntries: 6,
    }),
  }),
  Object.freeze({
    id: 'turbo_scalper',
    name: 'Turbo Volume Scalper',
    badge: 'Mint Cup 02 Champ',
    lineage: 'Mint Cup 02 Champion Turbo Tuk-Tuk (volume pace surge) upgraded with post-R4 fee-ceiling & cooldown shields',
    summary: 'Captures sharp ≥2.0× volume surges with clean bullish candle bodies, taking quick 50% profits at +1.4R with a tight 1.3× ATR trail.',
    rules: Object.freeze([
      'Volume surge ≥ 2.0× average with strong bullish close',
      'Above EMA 21 with upward 2-bar continuation',
      '50% split take-profit at +1.4R → break-even stop',
      'Tight 1.3× ATR trail + 4-bar cooldown & 4/day cap',
    ]),
    stats: Object.freeze({
      studyReturn: '2.0× Vol',
      studyDrawdown: '4/day Cap',
      splitR: 1.4,
      trailAtr: 1.3,
      stopAtr: 1.4,
      cooldownBars: 4,
      maxDailyEntries: 4,
    }),
  }),
  Object.freeze({
    id: 'range_rebound',
    name: 'Disciplined Range Rebound',
    badge: 'Anti-Falling-Knife',
    lineage: 'Nortivo volatility-bounded reversion hardened with strict range-regime filter and 2-bar bullish recovery',
    summary: 'Only buys oversold lower-band sweeps inside verified flat regimes after a bullish recovery close, exiting toward the 20-bar mean.',
    rules: Object.freeze([
      'Strict flat range (|EMA20 − EMA50| ≤ 1.15× ATR)',
      'Lower 1.85σ band sweep + bullish recovery close',
      '50% partial exit at 20-bar mean → break-even stop',
      'Full exit at upper-mid target or regime breakdown',
    ]),
    stats: Object.freeze({
      studyReturn: 'Mean Rev',
      studyDrawdown: 'Range Only',
      splitR: 1.5,
      trailAtr: 1.4,
      stopAtr: 1.8,
      cooldownBars: 3,
      maxDailyEntries: 4,
    }),
  }),
]);

const PRESET_BY_ID = new Map(CRYPTO_BOT_PRESETS.map(p => [p.id, p]));
export const BOT_STRATEGIES = Object.freeze(CRYPTO_BOT_PRESETS.map(p => p.id));
export const BOT_WARMUP = 55;
const MAX_BOT_FILLS = 60;
const MAX_BOT_EVENTS = 40;
const MAX_CATCHUP_BARS = 48;

const DEFAULT_CONFIG = Object.freeze({
  initialCash: 25_000,
  feeBps: 10,
  slippageBps: 5,
  riskBps: 75,
  maxExposurePct: 35,
  maxDrawdownPct: 12,
});

const CONFIG_BOUNDS = Object.freeze({
  initialCash: [500, 1_000_000],
  feeBps: [0, 150],
  slippageBps: [0, 150],
  riskBps: [10, 200],
  maxExposurePct: [5, 80],
  maxDrawdownPct: [3, 30],
});

const round = (n, d = 4) => (Number.isFinite(n) ? Number(n.toFixed(d)) : 0);
const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
const round8 = n => Math.round((Number(n) || 0) * 1e8) / 1e8;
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
    fail('INVALID_BOT_STRATEGY', 'Choose one of the 4 proven crypto bot presets.', 400);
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

function rsiAt(closes, idx, period = 14) {
  if (idx < period) return 50;
  let gains = 0;
  let losses = 0;
  for (let j = idx - period + 1; j <= idx; j++) {
    const diff = closes[j] - closes[j - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss <= 1e-12) return avgGain > 0 ? 100 : 50;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function atrAt(bars, idx, period = 14) {
  const start = Math.max(1, idx - period + 1);
  let sum = 0;
  let count = 0;
  for (let j = start; j <= idx; j++) {
    const cur = bars[j];
    const prevClose = bars[j - 1].close;
    sum += Math.max(cur.high - cur.low, Math.abs(cur.high - prevClose), Math.abs(cur.low - prevClose));
    count++;
  }
  return count ? sum / count : 0;
}

export function buildIndicatorCache(bars) {
  const closes = bars.map(b => b.close);
  return {
    closes,
    ema9: emaSeries(closes, 9),
    ema20: emaSeries(closes, 20),
    ema21: emaSeries(closes, 21),
    ema50: emaSeries(closes, 50),
  };
}

export function botCostCheck(signal, strategyId, cfg, reference = signal.close) {
  const slip = cfg.slippageBps / 10_000;
  const fee = cfg.feeBps / 10_000;
  const breakEvenPct = 100 * (((1 + slip) * (1 + fee)) / ((1 - slip) * (1 - fee)) - 1);
  const preset = PRESET_BY_ID.get(strategyId) || CRYPTO_BOT_PRESETS[0];
  const distance = strategyId === 'range_rebound'
    ? Math.max(0, (signal.mean || reference) - reference)
    : preset.stats.splitR * preset.stats.stopAtr * (signal.atr || 0);
  const scalePct = reference > 0 ? (100 * distance) / reference : 0;
  const paid = reference * (1 + slip) * (1 + fee);
  const received = (reference + distance) * (1 - slip) * (1 - fee);
  const headroomRatio = breakEvenPct > 0 ? scalePct / breakEvenPct : 10;
  const covered = received > paid && headroomRatio >= 1.5 && breakEvenPct <= 2.2;
  return {
    breakEvenPct: round(breakEvenPct, 4),
    scalePct: round(scalePct, 4),
    headroomRatio: round(headroomRatio, 2),
    covered,
  };
}

export function evaluateBotSignal(bars, idx, strategyId, cache = null) {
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
  const atr = atrAt(bars, idx, 14);
  const rsi = rsiAt(ind.closes, idx, 14);
  const prevRsi = rsiAt(ind.closes, idx - 1, 14);

  const avgVol = avg(prior20.map(c => c.volume));
  const relativeVolume = avgVol > 0 ? bar.volume / avgVol : 1;
  const mean20 = avg(prior20.map(c => c.close));
  const sigma20 = Math.sqrt(avg(prior20.map(c => (c.close - mean20) ** 2)));
  const channelHigh20 = Math.max(...prior20.map(c => c.high));
  const priorChannelHigh = Math.max(...prior19BeforePrev.map(c => c.high));
  const lowerBand = mean20 - 1.85 * sigma20;
  const upperMidTarget = mean20 + 0.5 * sigma20;

  const rising = ema20 > ema50 && slowSlope > 0;
  const range = atr > 0 && Math.abs(ema20 - ema50) <= 1.15 * atr && Math.abs(slowSlope) <= 0.8 * atr;
  const falling = ema20 < ema50 && slowSlope < 0;
  const regime = range ? 'range' : rising ? 'rising' : falling ? 'falling' : 'mixed';

  const barRange = bar.high - bar.low;
  const body = Math.max(0, bar.close - bar.open);
  const closeStrength = barRange > 0 ? (bar.close - bar.low) / barRange : 0.5;

  let setup = false;
  let exit = false;
  let reason = 'monitoring';
  let score = 0;

  if (strategyId === 'confirmed_leader') {
    const twoBarBreakout = prev.close > priorChannelHigh && bar.close > priorChannelHigh && bar.close >= prev.close * 0.998;
    const followThroughBreakout = bar.close > channelHigh20 && prev.close > ema20 && bar.close > bar.open && relativeVolume >= 1.15;
    setup = rising && (twoBarBreakout || followThroughBreakout) && relativeVolume >= 1.0 && bar.close > ema20;
    exit = bar.close < ema50 && ema20 < ema50;
    if (setup) {
      reason = twoBarBreakout ? '2-bar confirmed channel breakout' : 'rising channel breakout';
      score = Math.min(100, Math.round(
        52
        + Math.min(20, relativeVolume * 10)
        + Math.min(15, (slowSlope / Math.max(atr, 1e-8)) * 18)
        + (twoBarBreakout ? 13 : 6),
      ));
    }
  } else if (strategyId === 'volume_momentum') {
    const stack = ema9 > ema21 && ema21 > ema50 && ema21Slope > 0;
    const push = bar.close > prev.close && prev.close > prev2.close && bar.close > bar.open;
    const notStretched = atr > 0 && (bar.close - ema9) <= 2.2 * atr;
    setup = stack && push && notStretched && relativeVolume >= 1.25 && rsi >= 52 && rsi <= 76;
    exit = bar.close < ema21 && ema9 < ema21;
    if (setup) {
      reason = 'EMA stack + volume leader push';
      score = Math.min(100, Math.round(
        50
        + Math.min(25, (relativeVolume - 1) * 18)
        + Math.min(15, closeStrength * 15)
        + (rsi >= 55 && rsi <= 68 ? 10 : 4),
      ));
    }
  } else if (strategyId === 'turbo_scalper') {
    const bullishImpulse = bar.close > bar.open && barRange > 0 && body >= 0.45 * barRange && closeStrength >= 0.7;
    const continuation = bar.close > prev.high || (bar.close > prev.close && prev.close >= prev2.close);
    setup = bar.close > ema21 && ema9 >= ema21 * 0.999 && bullishImpulse && continuation && relativeVolume >= 2.0 && rsi <= 78;
    exit = bar.close < ema9 && bar.close < bar.open;
    if (setup) {
      reason = `turbo ${round(relativeVolume, 1)}× volume surge`;
      score = Math.min(100, Math.round(
        54
        + Math.min(26, (relativeVolume - 1.5) * 12)
        + Math.min(20, closeStrength * 20),
      ));
    }
  } else {
    // range_rebound: strict flat regime + lower-band sweep + bullish recovery close
    const sweptLower = prev.low <= lowerBand || prev.close <= lowerBand;
    const bullishRecovery = bar.close > bar.open && bar.close >= lowerBand && bar.close < mean20 - 0.35 * atr;
    const rsiTurn = prevRsi <= 40 && rsi > prevRsi;
    setup = range && sigma20 > 0 && sweptLower && bullishRecovery && rsiTurn;
    exit = bar.close >= upperMidTarget || falling;
    if (setup) {
      reason = 'range lower-band bullish rebound';
      score = Math.min(100, Math.round(
        50
        + Math.min(22, ((mean20 - bar.close) / Math.max(atr, 1e-8)) * 12)
        + Math.min(16, (42 - prevRsi) * 0.8)
        + Math.min(12, closeStrength * 12),
      ));
    }
  }

  let veto = null;
  if (atr <= 0) veto = 'flat_market';
  else if (avgVol > 0 && relativeVolume < 0.35) veto = 'low_volume';
  else if (barRange > 3.5 * atr) veto = 'volatility_shock';

  return {
    strategy: strategyId,
    strategyName: preset.name,
    barTime: bar.time,
    signal: veto ? 'wait' : setup ? 'entry' : 'wait',
    exit,
    regime,
    veto,
    reason: veto ? `blocked (${veto})` : reason,
    score: veto || !setup ? 0 : score,
    atr,
    rsi: round(rsi, 2),
    relativeVolume: round(relativeVolume, 2),
    ema9,
    ema20,
    ema21,
    ema50,
    channel: channelHigh20,
    mean: mean20,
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
    fills: [],
    realizedPnl: 0,
    grossWinPnl: 0,
    grossLossPnl: 0,
    closedTrades: 0,
    winningTrades: 0,
    partialTps: 0,
    costSkips: 0,
    dailySkips: 0,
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

/**
 * Advance the bot paper ledger by one completed bar.
 * Implements Mint Cup + Nortivo risk protections:
 * - Gap-aware next-open fill
 * - 50% split partial take-profit → immediate fee-aware break-even stop move
 * - ATR trailing runner stop on remaining 50%
 * - Post-exit cooldown, daily entry limit, fee-ceiling filter, and max drawdown halt
 */
export function advanceBotBar(state, cfg, signal, bar, pair, screenConfig = cfg) {
  if (state.halted) return [];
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

  const closeFull = (refPrice, reason) => {
    const pos = state.position;
    if (!pos) return;
    const execPrice = refPrice * (1 - slip);
    const netProceeds = pos.qty * execPrice * (1 - fee);
    const remainingCostBasis = pos.costBasisRemaining;
    const legPnl = netProceeds - remainingCostBasis;
    const totalTradePnl = (pos.partialRealizedPnl || 0) + legPnl;
    recordFill('sell', pos.qty, refPrice, reason, legPnl);
    state.closedTrades++;
    state.realizedPnl += legPnl;
    if (totalTradePnl > 0) {
      state.winningTrades++;
      state.grossWinPnl += totalTradePnl;
    } else if (totalTradePnl < 0) {
      state.grossLossPnl += Math.abs(totalTradePnl);
    }
    state.position = null;
    state.cooldown = preset.stats.cooldownBars;
  };

  const takePartial = (refPrice, reason) => {
    const pos = state.position;
    if (!pos || pos.partialTaken) return;
    const sellQty = round8(pos.qty * 0.5);
    if (sellQty <= 1e-8) return;
    const execPrice = refPrice * (1 - slip);
    const netProceeds = sellQty * execPrice * (1 - fee);
    const halfBasis = pos.costBasisRemaining * (sellQty / pos.qty);
    const partialPnl = netProceeds - halfBasis;
    recordFill('sell', sellQty, refPrice, reason, partialPnl);
    state.realizedPnl += partialPnl;
    state.partialTps++;
    pos.qty = round8(pos.qty - sellQty);
    pos.costBasisRemaining = Math.max(0, pos.costBasisRemaining - halfBasis);
    pos.partialRealizedPnl = (pos.partialRealizedPnl || 0) + partialPnl;
    pos.partialTaken = true;
    // Ratchet stop to fee-aware break-even immediately after locking first 50%
    const breakEvenStop = pos.entryPrice * (1 + (2 * (fee + slip)) + 0.001);
    pos.stop = Math.max(pos.stop, breakEvenStop);
    pos.trailActive = true;
  };

  if (!state.position && !state.cooldown && signal.veto === 'fee_ceiling') {
    state.costSkips++;
  }

  const day = iso(bar.time).slice(0, 10);
  if (day !== state.entryDay) {
    state.entryDay = day;
    state.dayEntries = 0;
  }

  const samePairPos = state.position && state.position.pair === pair;
  const allowedOpen = signal.signal === 'entry'
    && signal.atr > 0
    && Math.abs(bar.open - signal.close) <= 1.25 * signal.atr;

  if (samePairPos && (signal.exit || bar.open <= state.position.stop)) {
    closeFull(bar.open, bar.open <= state.position.stop ? 'gap_stop' : 'rule_exit');
  } else if (!state.position && state.cooldown > 0) {
    state.cooldown--;
  } else if (!state.position && allowedOpen && state.dayEntries >= preset.stats.maxDailyEntries) {
    state.dailySkips++;
  } else if (!state.position && allowedOpen && !botCostCheck(signal, signal.strategy, screenConfig, bar.open).covered) {
    state.costSkips++;
  } else if (!state.position && allowedOpen) {
    const entryExec = bar.open * (1 + slip);
    let initialStop = bar.open - preset.stats.stopAtr * signal.atr;
    if (signal.strategy === 'range_rebound' && Number.isFinite(signal.swingLow)) {
      initialStop = Math.min(initialStop, signal.swingLow - 0.35 * signal.atr);
    }
    const riskPerUnit = entryExec * (1 + fee) - initialStop * (1 - slip) * (1 - fee);
    if (initialStop > 0 && riskPerUnit > 0) {
      const riskBudget = state.cash * (cfg.riskBps / 10_000);
      const riskQty = riskBudget / riskPerUnit;
      const maxExposureQty = (state.cash * (cfg.maxExposurePct / 100)) / (entryExec * (1 + fee));
      const qty = Math.floor(Math.min(riskQty, maxExposureQty) * 1e8) / 1e8;
      if (qty > 0 && qty * entryExec >= 10) {
        const { fillPrice, feeUsd } = recordFill('buy', qty, bar.open, 'entry');
        const totalCostBasis = qty * fillPrice + feeUsd;
        const rUnit = Math.max(fillPrice - initialStop, signal.atr * 0.5);
        const partialTarget = signal.strategy === 'range_rebound' && signal.mean > fillPrice
          ? Math.max(signal.mean, fillPrice + 1.1 * rUnit)
          : fillPrice + preset.stats.splitR * rUnit;
        const fullTarget = signal.strategy === 'range_rebound' && signal.upperMidTarget > partialTarget
          ? signal.upperMidTarget
          : null;
        state.dayEntries++;
        state.position = {
          pair,
          symbol: pair.split('-')[0],
          qty,
          initialQty: qty,
          entryPrice: round(fillPrice, 6),
          entryTime: iso(bar.time),
          costBasisRemaining: totalCostBasis,
          stop: round(initialStop, 6),
          initialStop: round(initialStop, 6),
          partialTarget: round(partialTarget, 6),
          fullTarget: fullTarget ? round(fullTarget, 6) : null,
          partialTaken: false,
          partialRealizedPnl: 0,
          trailActive: false,
          trailAtrMult: preset.stats.trailAtr,
          lastMarkPrice: bar.close,
          entryReason: signal.reason,
        };
      }
    }
  }

  if (state.position && state.position.pair === pair) {
    state.exposed++;
    const pos = state.position;
    pos.lastMarkPrice = bar.close;
    // Conservative intrabar ordering: protective stop evaluated BEFORE upside targets when ambiguous.
    if (bar.low <= pos.stop) {
      closeFull(pos.stop, pos.trailActive ? 'trailing_stop' : 'protective_stop');
    } else {
      if (!pos.partialTaken && pos.partialTarget && bar.high >= pos.partialTarget) {
        takePartial(pos.partialTarget, 'partial_tp');
      }
      if (state.position && pos.fullTarget && bar.high >= pos.fullTarget) {
        closeFull(pos.fullTarget, 'target_exit');
      } else if (state.position && signal.atr > 0) {
        const trailMult = pos.partialTaken ? pos.trailAtrMult : preset.stats.stopAtr;
        const candidateStop = bar.close - trailMult * signal.atr;
        if (candidateStop > pos.stop) {
          pos.stop = round(candidateStop, 6);
          if (pos.stop >= pos.entryPrice) pos.trailActive = true;
        }
      }
    }
  }

  state.steps++;
  const markPrice = state.position ? (state.position.pair === pair ? bar.close : state.position.lastMarkPrice || state.position.entryPrice) : 0;
  const openNetValue = state.position ? state.position.qty * markPrice * (1 - slip) * (1 - fee) : 0;
  state.equity = round2(state.cash + openNetValue);
  state.peak = Math.max(state.peak, state.equity);
  const dd = state.peak > 0 ? Math.max(0, (state.peak - state.equity) / state.peak) : 0;
  state.maxDrawdown = Math.max(state.maxDrawdown, dd);
  if (state.maxDrawdown * 100 >= cfg.maxDrawdownPct) {
    state.halted = true;
  }
  return stepFills;
}

export function summarizeBotLedger(state, cfg, markQuotePrice = null) {
  const slip = cfg.slippageBps / 10_000;
  const fee = cfg.feeBps / 10_000;
  let equity = state.equity;
  let unrealizedPnlUsd = 0;
  let unrealizedPnlPct = 0;
  let position = null;

  if (state.position) {
    const p = state.position;
    const mark = Number.isFinite(markQuotePrice) && markQuotePrice > 0
      ? markQuotePrice
      : Number(p.lastMarkPrice || p.entryPrice);
    const marketValue = p.qty * mark;
    const liquidationValue = marketValue * (1 - slip) * (1 - fee);
    unrealizedPnlUsd = round2(liquidationValue - p.costBasisRemaining);
    unrealizedPnlPct = p.costBasisRemaining > 0 ? round((unrealizedPnlUsd / p.costBasisRemaining) * 100, 2) : 0;
    equity = round2(state.cash + liquidationValue);
    position = {
      pair: p.pair,
      symbol: p.symbol,
      quantity: round8(p.qty),
      initialQuantity: round8(p.initialQty || p.qty),
      entryPrice: round(p.entryPrice, 6),
      markPrice: round(mark, 6),
      marketValueUsd: round2(marketValue),
      unrealizedPnlUsd,
      unrealizedPnlPct,
      stop: round(p.stop, 6),
      partialTarget: p.partialTarget ? round(p.partialTarget, 6) : null,
      fullTarget: p.fullTarget ? round(p.fullTarget, 6) : null,
      partialTaken: Boolean(p.partialTaken),
      trailActive: Boolean(p.trailActive),
      entryTime: p.entryTime,
      entryReason: p.entryReason || null,
    };
  }

  const returnPct = cfg.initialCash > 0 ? round(((equity / cfg.initialCash) - 1) * 100, 2) : 0;
  const maxDrawdownPct = round((state.maxDrawdown || 0) * 100, 2);
  const winRatePct = state.closedTrades > 0 ? round((100 * state.winningTrades) / state.closedTrades, 1) : null;
  const profitFactor = state.grossLossPnl > 1e-6
    ? round(state.grossWinPnl / state.grossLossPnl, 2)
    : state.grossWinPnl > 0 ? 9.99 : null;
  const exposurePct = state.steps > 0 ? round((100 * state.exposed) / state.steps, 1) : 0;

  return {
    cashUsd: round2(state.cash),
    equityUsd: round2(equity),
    initialCashUsd: round2(cfg.initialCash),
    returnPct,
    realizedPnlUsd: round2(state.realizedPnl || 0),
    unrealizedPnlUsd,
    unrealizedPnlPct,
    maxDrawdownPct,
    closedTrades: state.closedTrades || 0,
    winningTrades: state.winningTrades || 0,
    winRatePct,
    profitFactor,
    partialTps: state.partialTps || 0,
    costSkips: state.costSkips || 0,
    dailySkips: state.dailySkips || 0,
    feesUsd: round2(state.fees || 0),
    slippageUsd: round2(state.slippage || 0),
    exposurePct,
    steps: state.steps || 0,
    halted: Boolean(state.halted),
    cooldown: state.cooldown || 0,
    position,
  };
}

export function runBotBacktest(rawBars, { pair, interval = '5m', config = {}, now = Date.now(), source = "Nortivo's Engine (Consolidated Crypto)" } = {}) {
  const cfg = botConfig(config);
  const validInterval = validateBotInterval(interval);
  const intervalMs = BOT_INTERVAL_MS[validInterval];
  const bars = normalizeBotBars(rawBars, intervalMs, now);
  if (bars.length < BOT_WARMUP + 20) {
    fail('CRYPTO_HISTORY', `Need at least ${BOT_WARMUP + 20} completed ${validInterval} candles for ${pair} (got ${bars.length}).`, 422);
  }
  const ind = buildIndicatorCache(bars);
  const split = Math.max(BOT_WARMUP + 5, bars.length - Math.floor((bars.length - BOT_WARMUP) * 0.25));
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

    for (let i = BOT_WARMUP; i < bars.length; i++) {
      const base = evaluateBotSignal(bars, i - 1, preset.id, ind);
      const screened = screenBotSignal(base, preset.id, cfg);
      advanceBotBar(full, cfg, screened, bars[i], pair, cfg);
      advanceBotBar(stressed, stressedCfg, screened, bars[i], pair, cfg);
      if (i >= split) {
        advanceBotBar(holdout, cfg, screened, bars[i], pair, cfg);
      }
    }

    const current = screenBotSignal(evaluateBotSignal(bars, bars.length - 1, preset.id, ind), preset.id, cfg);
    const netSummary = summarizeBotLedger(full, cfg, last.close);
    const holdoutSummary = summarizeBotLedger(holdout, cfg, last.close);
    const stressSummary = summarizeBotLedger(stressed, stressedCfg, last.close);

    // Composite risk-adjusted score: only reward trade count when the strategy is net-positive,
    // so a losing bot never outranks a capital-preserving bot during choppy/down regimes.
    const ddPenalty = netSummary.maxDrawdownPct * 1.6;
    const profitQualityBonus = netSummary.returnPct > 0
      ? Math.min(4, netSummary.closedTrades * 0.7) + Math.min(3, netSummary.partialTps * 0.75)
      : 0;
    const stressBonus = netSummary.returnPct > 0 && stressSummary.returnPct > 0
      ? 2.5
      : stressSummary.returnPct < -1 ? -2.5 : 0;
    const compositeScore = round(
      netSummary.returnPct * 2.0
      + holdoutSummary.returnPct * 1.2
      + profitQualityBonus
      + stressBonus
      - ddPenalty
      - (netSummary.halted ? 25 : 0),
      2,
    );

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
        rsi: current.rsi,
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
      stressed: {
        returnPct: stressSummary.returnPct,
        maxDrawdownPct: stressSummary.maxDrawdownPct,
        closedTrades: stressSummary.closedTrades,
      },
      fills: full.fills.slice(-12),
    };
  });

  const ranked = [...comparisons].sort((a, b) => b.compositeScore - a.compositeScore);
  const recommendedStrategy = ranked[0]?.strategy || 'confirmed_leader';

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
    buyHoldPct,
    config: cfg,
    recommendedStrategy,
    comparisons,
  };
}

function defaultBotRecord(now) {
  const config = { ...DEFAULT_CONFIG };
  return {
    version: 2,
    status: 'stopped',
    strategy: 'confirmed_leader',
    pair: 'AUTO',
    interval: '5m',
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

export function formatBotState(raw, now, markQuotePrice = null) {
  const rec = raw && typeof raw === 'object' ? raw : defaultBotRecord(now);
  const cfg = botConfig(rec.config || DEFAULT_CONFIG);
  const preset = PRESET_BY_ID.get(rec.strategy) || CRYPTO_BOT_PRESETS[0];
  const ledger = rec.ledger || initialBotLedger(cfg);
  const summary = summarizeBotLedger(ledger, cfg, markQuotePrice);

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

async function loadCandlesForPair(providers, pair, interval, now, limit = 160) {
  const intervalMs = BOT_INTERVAL_MS[interval];
  const res = await providers.cryptoCandles({ pair, interval, limit });
  const bars = normalizeBotBars(res?.bars, intervalMs, now);
  return { pair, bars, source: res?.source || "Nortivo's Engine (Consolidated Crypto)" };
}

/**
 * Evaluate a running bot record against fresh completed candles.
 * Mutates `record` in place and returns { advancedBars, newFills, markPrice }.
 */
export async function evaluateRunningBot(record, providers, now = Date.now()) {
  if (!record || record.status !== 'running' || record.ledger?.halted) {
    return { advancedBars: 0, newFills: [], markPrice: null };
  }
  const cfg = botConfig(record.config || DEFAULT_CONFIG);
  const interval = validateBotInterval(record.interval);
  const intervalMs = BOT_INTERVAL_MS[interval];
  const strategy = validateBotStrategy(record.strategy).id;
  const isAuto = record.pair === 'AUTO';
  const openPos = record.ledger?.position || null;

  // Determine which pairs to load
  const pairsToFetch = openPos
    ? [openPos.pair]
    : isAuto
      ? [...AUTO_SCAN_PAIRS]
      : [record.pair];

  const settled = await Promise.allSettled(
    pairsToFetch.map(p => loadCandlesForPair(providers, p, interval, now, 160)),
  );
  const seriesList = settled
    .filter(r => r.status === 'fulfilled' && r.value.bars.length >= BOT_WARMUP + 2)
    .map(r => r.value);

  if (!seriesList.length) {
    record.lastEvaluatedAt = now;
    pushEvent(record, now, 'warning', 'Live candle feed temporarily unavailable; retrying next cycle.');
    return { advancedBars: 0, newFills: [], markPrice: null };
  }

  let advancedBars = 0;
  const newFills = [];
  let markPrice = null;

  if (!isAuto || openPos) {
    // Manage single target pair or active open position
    const target = seriesList[0];
    const bars = target.bars;
    const ind = buildIndicatorCache(bars);
    const lastSeen = Number.isSafeInteger(record.lastBarTime) ? record.lastBarTime : bars.at(-1).time;
    const dueIndices = [];
    for (let i = BOT_WARMUP; i < bars.length; i++) {
      if (bars[i].time > lastSeen) dueIndices.push(i);
    }
    const capped = dueIndices.slice(-MAX_CATCHUP_BARS);
    for (const idx of capped) {
      const sig = screenBotSignal(evaluateBotSignal(bars, idx - 1, strategy, ind), strategy, cfg);
      const fills = advanceBotBar(record.ledger, cfg, sig, bars[idx], target.pair, cfg);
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
      // If AUTO mode closed the open position, stop single-pair loop so next cycle can scan all 6 pairs
      if (isAuto && !record.ledger.position) break;
    }

    const latestSig = screenBotSignal(evaluateBotSignal(bars, bars.length - 1, strategy, ind), strategy, cfg);
    markPrice = bars.at(-1).close;
    record.lastScan = {
      mode: openPos ? 'managing_position' : 'single_pair',
      pairsScanned: 1,
      topPair: target.pair,
      regime: latestSig.regime,
      signal: latestSig.signal,
      reason: latestSig.reason,
      rsi: latestSig.rsi,
      relativeVolume: latestSig.relativeVolume,
      score: latestSig.score,
      price: round(markPrice, 6),
      at: iso(now),
    };
  } else {
    // AUTO Top-6 scanner mode while flat: advance closed bars across the universe, picking highest-scoring confirmed leader
    const precomputed = seriesList.map(s => ({
      ...s,
      ind: buildIndicatorCache(s.bars),
      byTime: new Map(s.bars.map((b, idx) => [b.time, idx])),
    }));

    const latestCommonTime = Math.max(...precomputed.map(s => s.bars.at(-1).time));
    const lastSeen = Number.isSafeInteger(record.lastBarTime) ? record.lastBarTime : latestCommonTime;
    const allDueTimes = [...new Set(
      precomputed.flatMap(s => s.bars.slice(BOT_WARMUP).map(b => b.time).filter(t => t > lastSeen)),
    )].sort((a, b) => a - b).slice(-MAX_CATCHUP_BARS);

    for (const barTime of allDueTimes) {
      if (record.ledger.halted) break;
      if (record.ledger.position) {
        const held = precomputed.find(s => s.pair === record.ledger.position.pair);
        const idx = held?.byTime.get(barTime);
        if (held && Number.isInteger(idx) && idx >= BOT_WARMUP) {
          const sig = screenBotSignal(evaluateBotSignal(held.bars, idx - 1, strategy, held.ind), strategy, cfg);
          const fills = advanceBotBar(record.ledger, cfg, sig, held.bars[idx], held.pair, cfg);
          for (const fill of fills) {
            newFills.push(fill);
            pushEvent(record, now, 'fill', `${fill.side.toUpperCase()} ${fill.quantity} ${fill.pair} @ $${fill.price} (${fill.reason})`, fill.pair);
          }
          markPrice = held.bars[idx].close;
        }
      } else {
        // Scan all 6 pairs at barTime and choose the highest-scoring confirmed entry
        let best = null;
        for (const s of precomputed) {
          const idx = s.byTime.get(barTime);
          if (!Number.isInteger(idx) || idx < BOT_WARMUP) continue;
          const sig = screenBotSignal(evaluateBotSignal(s.bars, idx - 1, strategy, s.ind), strategy, cfg);
          if (sig.signal === 'entry' && (!best || sig.score > best.sig.score)) {
            best = { s, idx, sig };
          }
        }
        if (best) {
          const fills = advanceBotBar(record.ledger, cfg, best.sig, best.s.bars[best.idx], best.s.pair, cfg);
          for (const fill of fills) {
            newFills.push(fill);
            pushEvent(record, now, 'fill', `AUTO selected ${best.s.pair} (score ${best.sig.score}) — ${fill.side.toUpperCase()} ${fill.quantity} @ $${fill.price}`, best.s.pair);
          }
          markPrice = best.s.bars[best.idx].close;
        } else {
          // Advance clock & cooldown cleanly using BTC-USD (or first available) as reference bar
          const ref = precomputed[0];
          const idx = ref.byTime.get(barTime);
          if (Number.isInteger(idx) && idx >= BOT_WARMUP) {
            const sig = screenBotSignal(evaluateBotSignal(ref.bars, idx - 1, strategy, ref.ind), strategy, cfg);
            advanceBotBar(record.ledger, cfg, { ...sig, signal: 'wait' }, ref.bars[idx], ref.pair, cfg);
          }
        }
      }
      record.lastBarTime = barTime;
      advancedBars++;
      if (record.ledger.halted) {
        record.status = 'halted';
        pushEvent(record, now, 'halt', `Max drawdown limit (${cfg.maxDrawdownPct}%) reached. Bot halted safely.`);
        break;
      }
    }

    // Build live scanner snapshot across all 6 pairs
    const latestSignals = precomputed.map(s => {
      const sig = screenBotSignal(evaluateBotSignal(s.bars, s.bars.length - 1, strategy, s.ind), strategy, cfg);
      return {
        pair: s.pair,
        price: round(s.bars.at(-1).close, 6),
        regime: sig.regime,
        signal: sig.signal,
        score: sig.score,
        rsi: sig.rsi,
        relativeVolume: sig.relativeVolume,
        reason: sig.reason,
      };
    }).sort((a, b) => (b.score - a.score) || (b.relativeVolume - a.relativeVolume));

    const top = latestSignals[0];
    record.lastScan = {
      mode: 'auto_top6',
      pairsScanned: latestSignals.length,
      topPair: top?.pair || 'BTC-USD',
      regime: top?.regime || 'mixed',
      signal: top?.signal || 'wait',
      reason: top?.signal === 'entry'
        ? `${top.pair} armed (score ${top.score}) — executes at next candle open`
        : `Scanning ${latestSignals.length} leaders · Top: ${top?.pair || 'BTC-USD'} (${top?.regime || 'mixed'})`,
      rsi: top?.rsi ?? null,
      relativeVolume: top?.relativeVolume ?? null,
      score: top?.score ?? 0,
      price: top?.price ?? null,
      leaders: latestSignals.slice(0, 6),
      at: iso(now),
    };
  }

  record.lastEvaluatedAt = now;
  record.updatedAt = now;
  return { advancedBars, newFills, markPrice };
}

function assertProAccess(ctx) {
  const tier = (ctx.entitlements || deriveEntitlements(ctx.account || {}, ctx.now)).tier;
  if (tier !== 'pro' || ctx.account?.disabled || ctx.account?.deletionRequest) {
    fail('UPGRADE_REQUIRED', 'Automated crypto trading requires Terminal Pro.', 403);
  }
}

async function fetchLiveMarkPrice(providers, pair) {
  if (!pair || typeof providers?.cryptoQuotes !== 'function') return null;
  try {
    const q = await providers.cryptoQuotes({ pair });
    const px = Number(q?.bid || q?.price);
    return Number.isFinite(px) && px > 0 ? px : null;
  } catch {
    return null;
  }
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
    let record = row?.value ? structuredClone(row.value) : defaultBotRecord(now);
    let markPrice = null;

    // Auto catch-up if running and at least one full candle elapsed since last evaluation
    const intervalMs = BOT_INTERVAL_MS[record.interval] || 300_000;
    const due = record.status === 'running'
      && !record.ledger?.halted
      && (!Number.isSafeInteger(record.lastBarTime) || now >= record.lastBarTime + intervalMs * 2);

    if (due) {
      try {
        const res = await evaluateRunningBot(record, providers, now);
        markPrice = res.markPrice;
        if (res.advancedBars > 0 || !row?.value?.lastEvaluatedAt) {
          await ctx.store.transact([change('jobs', key, owner, row, record)]);
        }
      } catch {
        // Non-fatal: still return last persisted state
      }
    }

    if (record.ledger?.position?.pair) {
      const liveMark = await fetchLiveMarkPrice(providers, record.ledger.position.pair);
      if (liveMark) markPrice = liveMark;
    }

    return {
      mode: 'paper',
      executionEligible: false,
      presets: CRYPTO_BOT_PRESETS,
      intervals: BOT_INTERVALS,
      autoPairs: AUTO_SCAN_PAIRS,
      pairs: LIVE_CRYPTO_CATALOG.map(c => c.pair),
      bot: formatBotState(record, now, markPrice),
    };
  }

  if (operation === 'bot_backtest') {
    await ctx.rate('crypto-bot', owner, 20, 60_000);
    const rawPair = validateBotPair(body?.pair ?? 'BTC-USD');
    const targetPair = rawPair === 'AUTO' ? 'BTC-USD' : rawPair;
    const interval = validateBotInterval(body?.interval ?? '5m');
    const cfg = botConfig(body?.config || {});
    const candles = await providers.cryptoCandles({ pair: targetPair, interval, limit: 250 });
    return runBotBacktest(candles?.bars, {
      pair: targetPair,
      interval,
      config: cfg,
      now,
      source: candles?.source || "Nortivo's Engine (Consolidated Crypto)",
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
      const { advancedBars, newFills, markPrice } = await evaluateRunningBot(record, providers, now);
      const liveMark = record.ledger?.position?.pair
        ? (await fetchLiveMarkPrice(providers, record.ledger.position.pair)) || markPrice
        : markPrice;
      const commit = await ctx.store.transact([change('jobs', key, owner, row, record)]);
      if (commit.status === 'applied') {
        return {
          mode: 'paper',
          executionEligible: false,
          advancedBars,
          newFills,
          bot: formatBotState(record, now, liveMark),
        };
      }
    }
    fail('CONCURRENT_UPDATE', 'Your automated crypto bot updated in another request. Try again.', 409);
  }

  // Idempotent state-changing lifecycle commands: bot_start, bot_stop, bot_reset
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
    const preset = validateBotStrategy(body?.strategy ?? 'confirmed_leader');
    const pair = validateBotPair(body?.pair ?? 'AUTO');
    const interval = validateBotInterval(body?.interval ?? '5m');
    const cfg = botConfig(body?.config || {});

    // Pre-fetch live candles to seed lastBarTime and verify live feed connectivity
    const seedPairs = pair === 'AUTO' ? [...AUTO_SCAN_PAIRS] : [pair];
    const settled = await Promise.allSettled(
      seedPairs.map(p => loadCandlesForPair(providers, p, interval, now, 160)),
    );
    const validSeries = settled
      .filter(r => r.status === 'fulfilled' && r.value.bars.length >= BOT_WARMUP + 1)
      .map(r => r.value);

    if (!validSeries.length) {
      fail('PROVIDER_UNAVAILABLE', `Unable to load live ${interval} candles from Nortivo's Engine. Try again in a moment.`, 503);
    }

    const latestBarTime = Math.max(...validSeries.map(s => s.bars.at(-1).time));
    const latestSignals = validSeries.map(s => {
      const ind = buildIndicatorCache(s.bars);
      const sig = screenBotSignal(evaluateBotSignal(s.bars, s.bars.length - 1, preset.id, ind), preset.id, cfg);
      return {
        pair: s.pair,
        price: round(s.bars.at(-1).close, 6),
        regime: sig.regime,
        signal: sig.signal,
        score: sig.score,
        rsi: sig.rsi,
        relativeVolume: sig.relativeVolume,
        reason: sig.reason,
      };
    }).sort((a, b) => (b.score - a.score) || (b.relativeVolume - a.relativeVolume));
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
        mode: pair === 'AUTO' ? 'auto_top6' : 'single_pair',
        pairsScanned: latestSignals.length,
        topPair: top?.pair || (pair === 'AUTO' ? 'BTC-USD' : pair),
        regime: top?.regime || 'mixed',
        signal: top?.signal || 'wait',
        reason: top?.signal === 'entry'
          ? `${top.pair} armed (score ${top.score}) — executes at next candle open`
          : pair === 'AUTO'
            ? `Live 24/7 scanner armed across ${latestSignals.length} leaders · Top: ${top?.pair}`
            : `Live 24/7 bot armed on ${pair} (${top?.regime || 'mixed'} regime)`,
        rsi: top?.rsi ?? null,
        relativeVolume: top?.relativeVolume ?? null,
        score: top?.score ?? 0,
        price: top?.price ?? null,
        leaders: latestSignals.slice(0, 6),
        at: iso(now),
      };
      record.updatedAt = now;
      pushEvent(
        record,
        now,
        'start',
        `Activated ${preset.name} on ${pair === 'AUTO' ? 'AUTO Top 6' : pair} (${interval}, $${cfg.initialCash.toLocaleString()} paper capital).`,
        pair === 'AUTO' ? top?.pair || null : pair,
      );

      const result = {
        mode: 'paper',
        executionEligible: false,
        presets: CRYPTO_BOT_PRESETS,
        bot: formatBotState(record, now, top?.price ?? null),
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

      if (body?.closePosition === true && record.ledger?.position) {
        const pos = record.ledger.position;
        const closePrice = (await fetchLiveMarkPrice(providers, pos.pair)) || pos.lastMarkPrice || pos.entryPrice;
        const slip = cfg.slippageBps / 10_000;
        const fee = cfg.feeBps / 10_000;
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
        record.ledger.position = null;
        record.ledger.equity = round2(record.ledger.cash);
        pushEvent(record, now, 'fill', `Closed ${pos.pair} @ $${round(fillPrice, 6)} on bot stop (${legPnl >= 0 ? '+' : ''}$${round2(legPnl)}).`, pos.pair);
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
 * Advances all running automated crypto paper bots whose next candle has closed.
 */
export async function tickAllCryptoBots({ store, providers, clock = Date.now } = {}) {
  if (!store || !providers) {
    return { scanned: 0, due: 0, advanced: 0, fills: 0, errors: 0 };
  }
  const now = clock();
  let scanned = 0;
  let due = 0;
  let advanced = 0;
  let fills = 0;
  let errors = 0;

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
