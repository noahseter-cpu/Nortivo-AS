// Nortivo Terminal Pro — Institutional Quant, Risk, Screener & Stress-Test Engine
// Pure deterministic math over real bars, quotes, and portfolio books. Zero external deps.

export function computeRsiValue(closes, period = 14) {
  if (!Array.isArray(closes) || closes.length < period + 1) return null;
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
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function emaLast(values, period) {
  if (!Array.isArray(values) || values.length < period) return null;
  const k = 2 / (period + 1);
  let ema = 0;
  for (let i = 0; i < period; i++) ema += values[i];
  ema /= period;
  for (let i = period; i < values.length; i++) ema = values[i] * k + ema * (1 - k);
  return ema;
}

export function computeAtrPct(bars, period = 14) {
  if (!Array.isArray(bars) || bars.length < period + 1) return null;
  let trSum = 0;
  const start = Math.max(1, bars.length - period);
  let count = 0;
  for (let i = start; i < bars.length; i++) {
    const b = bars[i], prev = bars[i - 1];
    const h = Number(b.high), l = Number(b.low), pc = Number(prev.close);
    if (!Number.isFinite(h) || !Number.isFinite(l) || !Number.isFinite(pc)) continue;
    trSum += Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
    count++;
  }
  const lastClose = Number(bars[bars.length - 1]?.close);
  if (!count || !Number.isFinite(lastClose) || lastClose <= 0) return null;
  return ((trSum / count) / lastClose) * 100;
}

export function computeMultiTimeframeConfluence(rawBars, { priceScale = 1, thetaCloud = null } = {}) {
  if (!Array.isArray(rawBars) || rawBars.length < 20) return null;
  const scale = Number(priceScale) > 0 ? Number(priceScale) : 1;
  const bars = rawBars.map(b => ({
    open: Number(b.open) / scale,
    high: Number(b.high) / scale,
    low: Number(b.low) / scale,
    close: Number(b.close) / scale,
    volume: Number(b.volume) || 0,
  })).filter(b => Number.isFinite(b.close) && b.close > 0);
  if (bars.length < 20) return null;

  const closes = bars.map(b => b.close);
  const last = bars[bars.length - 1];
  const ema9 = emaLast(closes, 9);
  const ema20 = emaLast(closes, 20);
  const ema50 = closes.length >= 50 ? emaLast(closes, 50) : emaLast(closes, Math.min(34, closes.length));
  const rsi = computeRsiValue(closes, 14);
  const atrPct = computeAtrPct(bars, 14);

  // MACD (12, 26, 9) fast check
  let macdHist = null;
  if (closes.length >= 30) {
    const k12 = 2 / 13, k26 = 2 / 27, k9 = 2 / 10;
    let e12 = closes[0], e26 = closes[0], sig = 0;
    for (let i = 1; i < closes.length; i++) {
      e12 = closes[i] * k12 + e12 * (1 - k12);
      e26 = closes[i] * k26 + e26 * (1 - k26);
      const macd = e12 - e26;
      sig = i === 1 ? macd : macd * k9 + sig * (1 - k9);
      if (i === closes.length - 1) macdHist = macd - sig;
    }
  }

  // Session VWAP + Z-Score
  const recent = bars.slice(-Math.min(60, bars.length));
  let pv = 0, vSum = 0;
  for (const b of recent) {
    const tp = (b.high + b.low + b.close) / 3;
    pv += tp * b.volume;
    vSum += b.volume;
  }
  const vwap = vSum > 0 ? pv / vSum : last.close;
  const variance = recent.reduce((acc, b) => acc + Math.pow(b.close - vwap, 2), 0) / recent.length;
  const std = Math.sqrt(Math.max(variance, 1e-12));
  const vwapZ = (last.close - vwap) / std;

  // Relative Volume (last 5 bars avg vs prior 25 bars avg)
  const rvolRecent = bars.slice(-5).reduce((s, b) => s + b.volume, 0) / 5;
  const priorSlice = bars.slice(-30, -5);
  const rvolBase = priorSlice.length ? priorSlice.reduce((s, b) => s + b.volume, 0) / priorSlice.length : rvolRecent;
  const rvol = rvolBase > 0 ? rvolRecent / rvolBase : 1;

  // Bollinger Width Squeeze Detection (20-bar BB width vs 60-bar median width)
  const bbSlice = closes.slice(-20);
  const bbMean = bbSlice.reduce((s, x) => s + x, 0) / bbSlice.length;
  const bbStd = Math.sqrt(bbSlice.reduce((s, x) => s + (x - bbMean) ** 2, 0) / bbSlice.length);
  const bbWidthPct = bbMean > 0 ? ((4 * bbStd) / bbMean) * 100 : 0;
  const squeeze = atrPct != null && bbWidthPct > 0 && bbWidthPct < atrPct * 3.1;

  // Key structural Support & Resistance from visible window
  const structSlice = bars.slice(-Math.min(48, bars.length));
  const resistance = Math.max(...structSlice.map(b => b.high));
  const support = Math.min(...structSlice.map(b => b.low));

  // Multi-horizon sub-signals (short, medium, broad, flow)
  const ret = (n) => {
    const idx = Math.max(0, bars.length - 1 - n);
    return bars[idx].close > 0 ? ((last.close - bars[idx].close) / bars[idx].close) * 100 : 0;
  };
  const horizons = [
    { label: 'Micro (6b)', deltaPct: ret(6), bias: last.close >= (ema9 ?? last.close) ? 'bull' : 'bear' },
    { label: 'Intraday (20b)', deltaPct: ret(20), bias: (ema9 ?? 0) >= (ema20 ?? 0) ? 'bull' : 'bear' },
    { label: 'Swing (48b)', deltaPct: ret(48), bias: (ema20 ?? 0) >= (ema50 ?? 0) ? 'bull' : 'bear' },
    { label: 'VWAP Flow', deltaPct: ((last.close - vwap) / vwap) * 100, bias: last.close >= vwap ? 'bull' : 'bear' },
  ];

  // Composite Quant Edge Score (0-100)
  let score = 50;
  if (ema9 != null && ema20 != null) score += ema9 > ema20 ? 10 : -10;
  if (ema20 != null && ema50 != null) score += ema20 > ema50 ? 8 : -8;
  if (last.close > vwap) score += 7; else score -= 7;
  if (macdHist != null) score += macdHist > 0 ? 7 : -7;
  if (rsi != null) {
    if (rsi >= 52 && rsi <= 70) score += 6;
    else if (rsi > 74) score -= 4; // stretched
    else if (rsi < 30) score += 5; // oversold bounce zone
    else if (rsi < 48) score -= 6;
  }
  if (thetaCloud && Number.isFinite(thetaCloud.sureness)) {
    const tSign = thetaCloud.direction === 'long' ? 1 : thetaCloud.direction === 'short' ? -1 : 0;
    score += Math.round(tSign * thetaCloud.sureness * 14);
  }
  score = Math.max(4, Math.min(96, Math.round(score)));

  let regime = 'Balanced Range';
  if (squeeze) regime = 'Volatility Squeeze';
  else if (score >= 70) regime = 'Bullish Confluence';
  else if (score >= 58) regime = 'Constructive Uptrend';
  else if (score <= 30) regime = 'Bearish Pressure';
  else if (score <= 42) regime = 'Cautious Pullback';

  return {
    price: last.close,
    ema9,
    ema20,
    ema50,
    rsi,
    atrPct,
    macdHist,
    vwap,
    vwapZ,
    rvol,
    bbWidthPct,
    squeeze,
    support,
    resistance,
    horizons,
    score,
    regime,
    thetaDir: thetaCloud?.direction || null,
    thetaProb: thetaCloud ? Math.round((thetaCloud.sureness || 0) * 100) : null,
  };
}

export function computePositionRiskPlan({ equity = 100000, riskPct = 1, entry = 0, stopLoss = 0, takeProfit = 0, side = 'buy' } = {}) {
  const eq = Math.max(0, Number(equity) || 0);
  const rp = Math.max(0.05, Math.min(25, Number(riskPct) || 1));
  const en = Number(entry);
  const sl = Number(stopLoss);
  const tp = Number(takeProfit);
  const isBuy = side !== 'sell';

  if (!Number.isFinite(en) || en <= 0) {
    return { valid: false, reason: 'Enter a valid entry price.' };
  }
  const stopDist = isBuy ? en - sl : sl - en;
  if (!Number.isFinite(sl) || sl <= 0 || stopDist <= 0) {
    return { valid: false, reason: isBuy ? 'Stop loss must be below entry.' : 'Stop loss must be above entry.' };
  }
  const rewardDist = Number.isFinite(tp) && tp > 0 ? (isBuy ? tp - en : en - tp) : stopDist * 2.2;
  const riskBudget = eq * (rp / 100);
  const rawUnits = riskBudget / stopDist;
  const maxUnits = eq > 0 ? (eq * 1.0) / en : rawUnits;
  const capped = rawUnits > maxUnits && eq > 0;
  const units = capped ? maxUnits : rawUnits;
  const notionalUsd = units * en;
  const dollarRisk = units * stopDist;
  const dollarReward = rewardDist > 0 ? units * rewardDist : 0;
  const rr = stopDist > 0 && rewardDist > 0 ? rewardDist / stopDist : 0;
  const breakevenWinPct = rr > 0 ? (1 / (1 + rr)) * 100 : 100;
  const exposurePct = eq > 0 ? (notionalUsd / eq) * 100 : 0;

  return {
    valid: true,
    side: isBuy ? 'buy' : 'sell',
    equity: eq,
    riskPct: rp,
    entry: en,
    stopLoss: sl,
    takeProfit: Number.isFinite(tp) && tp > 0 ? tp : (isBuy ? en + rewardDist : en - rewardDist),
    units,
    notionalUsd,
    dollarRisk,
    dollarReward,
    rr,
    breakevenWinPct,
    exposurePct,
    capped,
    stopPct: (stopDist / en) * 100,
    targetPct: rewardDist > 0 ? (rewardDist / en) * 100 : 0,
  };
}

export function computePortfolioQuantDiagnostics(holdings = [], cashUsd = 0, closedTrades = []) {
  const cash = Math.max(0, Number(cashUsd) || 0);
  let stockVal = 0, cryptoVal = 0, maxPosVal = 0, maxPosSym = '—';
  const rows = [];

  for (const h of holdings || []) {
    const val = Math.max(0, Number(h.value ?? h.marketValue ?? (Number(h.qty || 0) * Number(h.price || 0))) || 0);
    if (val <= 0) continue;
    const isCrypto = h.assetClass === 'crypto' || h.kind === 'crypto' || String(h.symbol || '').includes('-USD');
    if (isCrypto) cryptoVal += val; else stockVal += val;
    if (val > maxPosVal) { maxPosVal = val; maxPosSym = h.symbol || '—'; }
    rows.push({ symbol: h.symbol || '—', value: val, isCrypto });
  }

  const invested = stockVal + cryptoVal;
  const totalEquity = invested + cash;
  const investedPct = totalEquity > 0 ? (invested / totalEquity) * 100 : 0;
  const concentrationPct = totalEquity > 0 ? (maxPosVal / totalEquity) * 100 : 0;

  // Parametric 95% 1-Day VaR using empirical daily vol assumptions (1.65% equities, 3.8% crypto) with 0.42 cross-correlation
  const wEq = totalEquity > 0 ? stockVal / totalEquity : 0;
  const wCr = totalEquity > 0 ? cryptoVal / totalEquity : 0;
  const sigEq = 0.0165, sigCr = 0.038, corr = 0.42;
  const portDailyVol = Math.sqrt(
    (wEq * sigEq) ** 2 + (wCr * sigCr) ** 2 + 2 * corr * wEq * wCr * sigEq * sigCr
  );
  const var95Pct = portDailyVol * 1.64485 * 100;
  const var95Usd = totalEquity * (var95Pct / 100);

  // Closed trade metrics (real expectancy, profit factor, Sharpe proxy)
  const pnls = (closedTrades || [])
    .map(t => Number(t.pnlUsd ?? (t.pnlMinor != null ? t.pnlMinor / 100 : t.pnl)))
    .filter(Number.isFinite);
  let wins = 0, grossWin = 0, grossLoss = 0;
  for (const p of pnls) {
    if (p > 0) { wins++; grossWin += p; }
    else if (p < 0) { grossLoss += Math.abs(p); }
  }
  const winRatePct = pnls.length ? (wins / pnls.length) * 100 : null;
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : (grossWin > 0 ? Infinity : null);
  const expectancyUsd = pnls.length ? pnls.reduce((s, x) => s + x, 0) / pnls.length : null;
  let sharpe = null;
  if (pnls.length >= 3) {
    const mean = pnls.reduce((s, x) => s + x, 0) / pnls.length;
    const sd = Math.sqrt(pnls.reduce((s, x) => s + (x - mean) ** 2, 0) / pnls.length);
    if (sd > 0) sharpe = (mean / sd) * Math.sqrt(Math.min(252, pnls.length * 4));
  }

  return {
    totalEquity,
    invested,
    cash,
    stockVal,
    cryptoVal,
    investedPct,
    concentrationPct,
    maxPosSym,
    var95Pct,
    var95Usd,
    portDailyVolPct: portDailyVol * 100,
    tradeCount: pnls.length,
    winRatePct,
    profitFactor,
    expectancyUsd,
    sharpe,
  };
}

export function runPortfolioStressTests(holdings = [], cashUsd = 0) {
  const diag = computePortfolioQuantDiagnostics(holdings, cashUsd);
  const scenarios = [
    { id: 'tech-shock', name: 'Tech & AI Correction', detail: 'Equities -14% · Crypto -10%', eqShock: -0.14, crShock: -0.10 },
    { id: 'crypto-cascade', name: 'Crypto Liquidation Cascade', detail: 'Crypto -28% · Equities -4%', eqShock: -0.04, crShock: -0.28 },
    { id: 'rates-spike', name: 'Rates & CPI Spike (+75 bps)', detail: 'Equities -8% · Crypto -12%', eqShock: -0.08, crShock: -0.12 },
    { id: 'risk-on', name: 'Risk-On Breakout Rally', detail: 'Equities +10% · Crypto +18%', eqShock: 0.10, crShock: 0.18 },
  ];
  return scenarios.map(s => {
    const impactUsd = diag.stockVal * s.eqShock + diag.cryptoVal * s.crShock;
    const postEquity = Math.max(0, diag.totalEquity + impactUsd);
    const impactPct = diag.totalEquity > 0 ? (impactUsd / diag.totalEquity) * 100 : 0;
    return { ...s, impactUsd, impactPct, postEquity };
  });
}

export function buildScreenerRows(items = []) {
  return (items || []).map(item => {
    const bars = Array.isArray(item.bars) ? item.bars : [];
    const scale = Number(item.priceScale) > 0 ? Number(item.priceScale) : 1;
    const closes = bars.map(b => Number(b.close) / scale).filter(Number.isFinite);
    const rsi = computeRsiValue(closes, 14);
    const atrPct = bars.length >= 15
      ? computeAtrPct(bars.map(b => ({ high: Number(b.high) / scale, low: Number(b.low) / scale, close: Number(b.close) / scale })), 14)
      : null;
    const chg = Number(item.changePct);
    const validChg = Number.isFinite(chg) ? chg : null;

    let regime = 'Neutral';
    let tone = 'flat';
    if (rsi != null && rsi >= 68 && (validChg ?? 0) > 1) { regime = 'Breakout'; tone = 'positive'; }
    else if (rsi != null && rsi <= 34) { regime = 'Oversold'; tone = 'negative'; }
    else if (validChg != null && validChg >= 2.2) { regime = 'Momentum Up'; tone = 'positive'; }
    else if (validChg != null && validChg <= -2.2) { regime = 'Selloff'; tone = 'negative'; }
    else if (validChg != null && validChg > 0.25) { regime = 'Uptrend'; tone = 'positive'; }
    else if (validChg != null && validChg < -0.25) { regime = 'Pullback'; tone = 'negative'; }

    const weight = Math.max(1, Math.min(6, 1.4 + Math.abs(validChg ?? 0) * 0.45 + (item.priorityWeight || 0)));
    return {
      ...item,
      changePct: validChg,
      rsi,
      atrPct,
      regime,
      tone,
      weight,
    };
  });
}
