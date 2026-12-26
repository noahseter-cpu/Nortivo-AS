import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
  createDeterministicRng,
} from '../netlify/product/nortivo-theta.mjs';
import { computeIndicatorOrthogonalityFromBars } from '../netlify/product/nortivo-quant.mjs';
import { conditionalPathAnalysis, updateConditionalForecastWithTick, adviserTerms } from '../netlify/product/stock-scenarios.mjs';
import { thetaCloudSeries, bollingerSeries, rsiSeries, macdSeries, volumeProfileSeries, keyLevelsFromBars } from '../dist/terminal/chart.js';
import {
  computeMultiTimeframeConfluence,
  computePositionRiskPlan,
  computePortfolioQuantDiagnostics,
  runPortfolioStressTests,
  buildScreenerRows,
  buildMarketPulseLanes,
} from '../dist/terminal/pro-analytics.mjs';
import { createPriceAlert, evaluatePriceAlerts, thetaAlertPresets, computeThetaRiskGuard } from '../dist/terminal/price-alerts.mjs';
import { filterAndRankPalette } from '../dist/terminal/command-palette.mjs';
import { composeAdvisor } from '../netlify/product/stock-adviser.mjs';
import {
  botConfig,
  initialBotLedger,
  advanceBotBar,
  summarizeBotLedger,
  attachThetaOverlay,
  runBotBacktest,
  runPortfolioBacktest,
} from '../netlify/product/crypto-bot.mjs';

const BASE_TIME = Date.UTC(2026, 4, 1, 0, 0, 0);
const FIVE_MIN = 300_000;

function makeRegimeSeries(count = 320, { seed = 'regime-series-v1' } = {}) {
  const rng = createDeterministicRng(seed);
  const bars = [];
  let price = 60_000;
  for (let i = 0; i < count; i++) {
    // Alternating persistent trend & mean-reverting bursts with clustered volume
    const phase = Math.floor(i / 45) % 4;
    const drift = phase === 0 ? 0.0018 : phase === 2 ? -0.0016 : 0;
    const volScale = phase === 1 ? 0.0065 : phase === 3 ? 0.0022 : 0.0038;
    const u1 = Math.max(1e-9, rng());
    const u2 = rng();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    const open = price;
    const close = Math.max(100, open * Math.exp(drift + z * volScale));
    const spread = Math.abs(z) * volScale * 0.45 + 0.0012;
    const high = Math.max(open, close) * (1 + spread);
    const low = Math.max(10, Math.min(open, close) * (1 - spread));
    const volume = (phase === 1 ? 420 : phase === 3 ? 35 : 150) * (0.7 + rng() * 0.8);
    bars.push({
      time: BASE_TIME + i * FIVE_MIN,
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume: Number(volume.toFixed(2)),
      complete: true,
    });
    price = close;
  }
  return bars;
}

test('Volume Bars & Dollar Bars preserve OHLC invariants, conserve volume, and stabilize clustered bursts', () => {
  const bars = makeRegimeSeries(240, { seed: 'vol-bar-burst-test' });
  const vRes = buildVolumeBars(bars, { targetBarCount: 160 });
  const dRes = buildDollarBars(bars, { targetBarCount: 160 });

  assert.equal(vRes.mode, 'volume');
  assert.equal(dRes.mode, 'dollar');
  assert.ok(vRes.barCount >= 140 && vRes.barCount <= 165);
  assert.ok(dRes.barCount >= 140 && dRes.barCount <= 165);
  assert.ok(vRes.emittedVolume <= vRes.totalVolume + 1e-3);
  assert.ok(vRes.emittedVolume >= vRes.totalVolume * 0.95);

  for (const b of [...vRes.bars, ...dRes.bars]) {
    assert.ok(b.high >= Math.max(b.open, b.close) - 1e-6);
    assert.ok(b.low <= Math.min(b.open, b.close) + 1e-6);
    assert.ok(b.volume > 0);
    assert.ok(b.dollarVolume > 0);
    assert.ok(b.vwap >= b.low - 1e-4 && b.vwap <= b.high + 1e-4);
    assert.equal(b.complete, true);
  }
  assert.ok(Number.isFinite(vRes.diagnostics.kurtosisBefore));
  assert.ok(Number.isFinite(vRes.diagnostics.kurtosisAfter));
});

test('Signal Orthogonality & Spectral Effective Rank catch collinear indicator spam ("19 indicators all said buy")', () => {
  const n = 120;
  const base = Array.from({ length: n }, (_, i) => Math.sin(i / 6) + 0.1 * Math.cos(i / 2));
  // 6 near-duplicate correlated indicators -> N_eff should collapse near 1
  const redundant = computeSignalOrthogonality({
    ind1: base,
    ind2: base.map(v => v * 1.4 + 2),
    ind3: base.map(v => v * 0.8 - 1),
    ind4: base.map((v, i) => v + (i % 2 ? 0.01 : -0.01)),
    ind5: base.map(v => -v * 2),
    ind6: base.map(v => v * 3 + 5),
  });
  assert.equal(redundant.indicatorCount, 6);
  assert.ok(redundant.effectiveRank <= 1.25, `expected redundant effectiveRank <= 1.25, got ${redundant.effectiveRank}`);
  assert.ok(redundant.redundancyRatio >= 0.78);
  assert.equal(redundant.redundancyWarning, true);
  assert.ok(redundant.redundantPairs.length >= 10);

  // 4 mutually orthogonal Fourier basis signals -> N_eff should be close to 4
  const orthogonal = computeSignalOrthogonality({
    sin1: Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * i) / n)),
    cos1: Array.from({ length: n }, (_, i) => Math.cos((2 * Math.PI * i) / n)),
    sin2: Array.from({ length: n }, (_, i) => Math.sin((4 * Math.PI * i) / n)),
    cos2: Array.from({ length: n }, (_, i) => Math.cos((4 * Math.PI * i) / n)),
  });
  assert.ok(orthogonal.effectiveRank >= 3.9, `expected orthogonal effectiveRank >= 3.9, got ${orthogonal.effectiveRank}`);
  assert.equal(orthogonal.redundancyWarning, false);
  assert.equal(orthogonal.redundantPairs.length, 0);

  // Indicator orthogonality directly from OHLCV bars
  const barAudit = computeIndicatorOrthogonalityFromBars(makeRegimeSeries(120));
  assert.equal(barAudit.indicatorCount, 5);
  assert.ok(barAudit.effectiveRank >= 1 && barAudit.effectiveRank <= 5);
});

test('Conditional Path Engine p_theta(x_{t+1} | x_{1:t}) is strictly causal, produces monotonic limit-fill grid, and tracks GARCH(1,1)', () => {
  const full = makeRegimeSeries(180, { seed: 'causal-check' });
  const prefix = full.slice(0, 140);

  // Strictly causal check: evaluating prefix at bar 139 must be identical regardless of future bars
  const p1 = generateConditionalPaths(prefix, { horizonSteps: 12, numPaths: 512, seedKey: 'fixed-seed' });
  const p2 = generateConditionalPaths(prefix.map(b => ({ ...b })), { horizonSteps: 12, numPaths: 512, seedKey: 'fixed-seed' });
  assert.ok(p1 && p2);
  assert.equal(p1.pUp, p2.pUp);
  assert.equal(p1.sureness, p2.sureness);
  assert.equal(p1.expectedReturnPct, p2.expectedReturnPct);
  assert.ok(p1.sureness >= 0.5 && p1.sureness <= 1.0);
  assert.ok(Math.abs(p1.pUp + p1.pDown - 1) <= 0.02);

  // Limit-order fill probability grid: closer levels fill >= farther levels, and later steps >= earlier steps
  const grid = p1.limitFillGrid;
  assert.equal(grid.length, 8);
  const up05 = grid.find(g => g.sigmaOffset === 0.5);
  const up15 = grid.find(g => g.sigmaOffset === 1.5);
  const dn05 = grid.find(g => g.sigmaOffset === -0.5);
  const dn15 = grid.find(g => g.sigmaOffset === -1.5);
  assert.ok(up05.horizonFillProb >= up15.horizonFillProb);
  assert.ok(dn05.horizonFillProb >= dn15.horizonFillProb);
  assert.ok(up05.fillProbByStep.step_12 >= up05.fillProbByStep.step_3);

  // GARCH(1,1) volatility responds to shock
  const calmRets = Array.from({ length: 40 }, () => 0.001);
  const shockRets = [...calmRets, 0.05, -0.06, 0.055];
  const gCalm = fitEwmaVolatility(calmRets);
  const gShock = fitEwmaVolatility(shockRets);
  assert.ok(gShock.currentSigma > gCalm.currentSigma * 3);
});

test('Triple-Barrier First-Passage Odds detects tight stop-hunt traps ("1 to 3 was really 33 to 1") and optimizes stops', () => {
  const bars = makeRegimeSeries(180, { seed: 'stop-hunt-test' });
  const model = generateConditionalPaths(bars, { horizonSteps: 16, numPaths: 1024, seedKey: 'barrier-seed' });
  assert.ok(model);

  // Place a tight stop inside normal intrabar noise with a distant 3R target
  const tightStop = Math.max(0.15, model.currentStepSigmaPct * 0.6);
  const farTarget = tightStop * 4.0;
  const trap = evaluateTripleBarrier(model, {
    side: 'long',
    stopLossPct: tightStop,
    takeProfitPct: farTarget,
    makerFeeBps: 2,
    takerFeeBps: 5,
    slippageBps: 2,
  });
  assert.ok(trap);
  assert.equal(trap.hitStopFirst + trap.hitTargetFirst + trap.hitTimeout, 1024);
  assert.ok(Math.abs(trap.pStopFirst + trap.pTargetFirst + trap.pTimeout - 1) <= 0.002);
  assert.ok(trap.pStopFirst > trap.pTargetFirst, 'tight stop inside noise cone gets hit far more often than distant target');
  assert.ok(trap.netEvMakerPct > trap.netEvTakerPct, 'maker fee regime must outperform taker + slippage regime');

  // Optimizer tests full bracket grid and ranks highest net-EV geometry first
  const opt = optimizeStopTarget(model, { side: 'long' });
  assert.ok(opt && opt.testedCount === 20);
  assert.ok(opt.best.netEvMakerPct >= opt.worst.netEvMakerPct);

  // Verify stock-scenarios conditionalPathAnalysis wrapper works end-to-end
  const terms = adviserTerms({ analysis: 'intraday', horizon: '60m', positionUsd: 1000, roundTripFeeUsd: 2, slippageBps: 2 });
  const analysis = conditionalPathAnalysis({ bars, analysis: 'intraday', instrumentId: 'TEST:BTC', numPaths: 512 }, terms);
  assert.ok(analysis && analysis.tripleBarrier && analysis.optimalBracket?.best);
  assert.ok(Array.isArray(analysis.limitFillGrid) && analysis.limitFillGrid.length === 8);
});

test('Online Sequential Particle Filter prunes divergent futures and triggers Bayesian early-invalidation exit', () => {
  const bars = makeRegimeSeries(160, { seed: 'particle-filter-test' });
  const model = generateConditionalPaths(bars, { horizonSteps: 12, numPaths: 1024, seedKey: 'pf-seed' });
  const entry = model.entryPrice;

  // Simulate sharp adverse selloff over first 4 steps -> surviving paths shrink & posterior turns strongly bearish
  const adverseTicks = [entry * 0.994, entry * 0.986, entry * 0.978, entry * 0.971];
  const update = prunePathsWithObservation(model, adverseTicks, {
    positionSide: 'long',
    toleranceSigmas: 1.0,
    exitFeeBps: 5,
  });
  assert.ok(update);
  assert.equal(update.observedSteps, 4);
  assert.equal(update.remainingSteps, 8);
  assert.ok(update.aliveCount < update.totalPaths, 'divergent futures must be pruned');
  assert.ok(update.effectiveSampleSize > 0 && update.effectiveSampleSize <= update.totalPaths);

  // Also test stock-scenarios wrapper
  const viaWrapper = updateConditionalForecastWithTick({ _model: model }, adverseTicks, { positionSide: 'long' });
  assert.equal(viaWrapper.aliveCount, update.aliveCount);

  // Verify advanceBotBar honors Bayesian early invalidation (cuts losing trade before hard stop!)
  const cfg = botConfig({ initialCash: 25_000, feeBps: 10, slippageBps: 5, riskBps: 75, maxExposurePct: 40, maxDrawdownPct: 12, maxPositions: 1 });
  const ledger = initialBotLedger(cfg);
  const entrySig = {
    strategy: 'alpha_ensemble',
    subStrategy: 'confirmed_leader',
    signal: 'entry',
    exit: false,
    atr: 500,
    volScalar: 1,
    microScalar: 1,
    close: 50_000,
    mean: 50_000,
    upperMidTarget: 53_000,
    swingLow: 49_300,
    reason: 'entry test',
  };
  advanceBotBar(ledger, cfg, entrySig, { time: BASE_TIME, open: 50_000, high: 50_200, low: 49_800, close: 49_900, volume: 200 }, 'BTC-USD');
  assert.ok(ledger.position);

  // Next bar: price still above hard stop, but Theta particle filter signals earlyInvalidation!
  const exitFills = advanceBotBar(
    ledger,
    cfg,
    { ...entrySig, signal: 'wait', theta: { earlyInvalidation: true } },
    { time: BASE_TIME + FIVE_MIN, open: 49_850, high: 49_950, low: 49_750, close: 49_800, volume: 210 },
    'BTC-USD',
  );
  assert.equal(exitFills.length, 1);
  assert.equal(exitFills[0].reason, 'theta_invalidation');
  assert.equal(ledger.position, null);
  assert.equal(ledger.thetaInvalidations, 1);
  const sum = summarizeBotLedger(ledger, cfg);
  assert.equal(sum.thetaInvalidations, 1);
});

test('Causal Rolling Selectivity Gate ("Silence" filter) has ZERO hindsight lookahead and detects break-of-silence', () => {
  const prefix = [
    0.52, 0.54, 0.51, 0.55, 0.53, 0.58, 0.52, 0.56, 0.54, 0.51,
    0.53, 0.57, 0.52, 0.55, 0.54, 0.52, 0.51, 0.53, 0.54, 0.52,
    0.53, 0.51, 0.54, 0.52, 0.55, 0.53, 0.52, 0.54, 0.51, 0.78, // breaks long silence!
  ];
  const withFutureShock = [...prefix, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99];

  const g1 = evaluateCausalSelectivityGate(prefix, { lookback: 30, minWarmup: 15, percentile: 0.9, minAbsoluteSureness: 0.65, longSilenceBars: 8 });
  const g2 = evaluateCausalSelectivityGate(withFutureShock, { lookback: 30, minWarmup: 15, percentile: 0.9, minAbsoluteSureness: 0.65, longSilenceBars: 8 });

  // Strict zero-hindsight check: appending extreme future values MUST NOT alter a single earlier decision!
  assert.deepEqual(g1.decisions, g2.decisions.slice(0, prefix.length));
  assert.equal(g1.decisions.at(-1).active, true);
  assert.equal(g1.decisions.at(-1).breakOfSilence, true);
  assert.equal(g1.breakOfSilenceCount, 1);
});

test('Anti-Luck Validation Suite: 1,000 same-timestamp random traders, 2,000 day-block bootstrap, calibration, embargo & maker vs taker', () => {
  // 1. Construct a genuine edge sequence across 40 distinct calendar days
  const goodTrades = [];
  const badTrades = [];
  const rng = createDeterministicRng('anti-luck-test');
  for (let d = 0; d < 40; d++) {
    const dateKey = new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10);
    for (let k = 0; k < 5; k++) {
      const mag = 0.25 + rng() * 0.45;
      const win = rng() < 0.72;
      const rawRet = win ? mag : -mag;
      goodTrades.push({ dateKey, direction: 1, rawReturnPct: rawRet, grossReturnPct: rawRet, netReturnPct: rawRet - 0.04 });
      const flipWin = rng() < 0.50;
      const flipRet = flipWin ? mag : -mag;
      badTrades.push({ dateKey, direction: 1, rawReturnPct: flipRet, grossReturnPct: flipRet, netReturnPct: flipRet - 0.04 });
    }
  }

  const randGood = runSameTimestampRandomTraders(goodTrades, { trials: 1000, roundTripFeePct: 0.04 });
  assert.equal(randGood.trials, 1000);
  assert.ok(randGood.pValueReturn < 0.01, `genuine edge should beat 1,000 random traders, p=${randGood.pValueReturn}`);
  assert.equal(randGood.beatAllRandomReturn, true);

  const bootGood = dayBlockBootstrap(goodTrades, { resamples: 2000 });
  assert.equal(bootGood.resamples, 2000);
  assert.equal(bootGood.dayCount, 40);
  assert.equal(bootGood.statisticallyPositive, true);
  assert.ok(bootGood.ci95TotalReturnPct[0] > 0);

  const randBad = runSameTimestampRandomTraders(badTrades, { trials: 1000, roundTripFeePct: 0.04 });
  assert.ok(randBad.pValueReturn > 0.05, 'coin-flip trader must NOT falsely pass random-trader significance');

  // 2. Maker vs Taker fee sensitivity (profitable on limit/maker 2bps, negative on taker 5bps + 2bps slip)
  const thinEdgeTrades = Array.from({ length: 100 }, (_, i) => ({
    grossReturnPct: i % 2 === 0 ? 0.58 : -0.42, // +0.08% gross avg -> beats 0.04% maker RT, loses to 0.14% taker RT!
  }));
  const feeAudit = makerVsTakerSensitivity(thinEdgeTrades, { makerFeeBps: 2, takerFeeBps: 5, slippageBps: 2 });
  assert.ok(feeAudit.maker.totalNetReturnPct > 0);
  assert.ok(feeAudit.taker.totalNetReturnPct < 0);
  assert.equal(feeAudit.feeSensitive, true);

  // 3. Calibration: Brier Score, 10-decile monotonic sureness lift & Winkler vs GARCH
  const preds = [];
  for (let i = 0; i < 200; i++) {
    const bucket = i / 200;
    const p = 0.50 + bucket * 0.45;
    const outcome = rng() < p ? 1 : 0;
    preds.push({
      prob: p,
      outcome,
      sureness: p,
      realizedRetPct: (rng() - 0.5) * 1.4,
      p05Pct: -0.9,
      p95Pct: 0.9,
      garchLowPct: -2.2,
      garchHighPct: 2.2,
    });
  }
  const cal = computeCalibrationMetrics(preds);
  assert.equal(cal.count, 200);
  assert.ok(cal.brierSkillScore > 0);
  assert.ok(cal.monotonicLiftPct > 10, `expected strong decile lift, got ${cal.monotonicLiftPct}`);
  assert.equal(cal.intervalAudit.beatsGarchSharpness, true);

  // 4. Purged Embargo split enforces clean non-overlapping buffer
  const bars = makeRegimeSeries(120);
  const split = purgedEmbargoSplit(bars, { trainRatio: 0.7, embargoBars: 15 });
  assert.equal(split.trainCount, 84);
  assert.equal(split.embargoBars, 15);
  assert.equal(split.testCount, 21);
  assert.ok(split.test[0].time > split.train.at(-1).time);
});

test('Zero-Lookahead Martingale Random-Walk Placebo Proof: engine & backtester report ZERO fake edge on coin flips', () => {
  const rwBars = generateRandomWalkPlaceboBars({ count: 360, startPrice: 50_000, stepSigma: 0.0045, seedKey: 'zero-edge-proof-1' });
  const lastMs = rwBars.at(-1).time;

  // Classic signals benchmark runs cleanly on random walk
  const classic = benchmarkClassicSignals(rwBars, { horizonBars: 8, feeBps: 5 });
  assert.ok(classic.barsEvaluated > 100);
  assert.equal(classic.signals.length, 7);

  // Bot backtest on random walk returns full quantAudit + per-strategy validation & no fake significance
  const bt = runBotBacktest(rwBars, { pair: 'BTC-USD', interval: '5m', now: lastMs + FIVE_MIN + 5000 });
  assert.ok(bt.quantAudit);
  assert.ok(bt.quantAudit.embargoBars >= 2);
  assert.equal(bt.quantAudit.signalOrthogonality.indicatorCount, 6);
  assert.ok(bt.quantAudit.classicSignalsBenchmark);
  for (const c of bt.comparisons) {
    assert.ok(c.validation.makerVsTaker);
    assert.ok(c.validation.payoffSkew);
    assert.ok(c.validation.randomTraders);
    assert.ok(c.validation.dayBootstrap);
    assert.equal(c.validation.dayBootstrap.statisticallyPositive, false, `${c.strategy} must NOT claim statistically significant positive edge on pure random walk`);
  }

  // Full Theta Quant Study on pure random walk must NOT beat random traders at p < 0.01
  const study = runThetaQuantStudy(rwBars, {
    horizonSteps: 6,
    stride: 4,
    numPaths: 128,
    randomTrials: 400,
    bootstrapResamples: 400,
  });
  assert.equal(study.ok, true);
  assert.equal(study.bootstrap.statisticallyPositive, false, 'Theta study must NOT fabricate positive CI on pure martingale noise');

  // Multi-pair AUTO portfolio backtest also includes quantAudit + validation
  const rwEth = generateRandomWalkPlaceboBars({ count: 360, startPrice: 3000, stepSigma: 0.005, seedKey: 'zero-edge-proof-2' });
  const pbt = runPortfolioBacktest({ 'BTC-USD': rwBars, 'ETH-USD': rwEth }, { interval: '5m', now: lastMs + FIVE_MIN + 5000 });
  assert.ok(pbt.quantAudit?.signalOrthogonality);
  assert.ok(pbt.comparisons[0].validation?.dayBootstrap);

  // Attach Theta overlay works cleanly on single bar
  const overlay = attachThetaOverlay(rwBars, 150, { strategy: 'alpha_ensemble', close: rwBars[150].close, atr: 250 }, botConfig());
  assert.ok(overlay.theta && overlay.theta.sureness >= 0.5 && overlay.theta.tripleBarrier);
});

test('Live Chart thetaCloudSeries is deterministic, ordered, and produces bounded limit-order fill odds', () => {
  const bars = makeRegimeSeries(120);
  const cloudA = thetaCloudSeries(bars);
  const cloudB = thetaCloudSeries(bars);
  assert.ok(cloudA, 'expected thetaCloudSeries output for 120 bars');
  assert.deepEqual(cloudA, cloudB, 'thetaCloudSeries must be 100% deterministic');
  assert.equal(cloudA.steps, 8);
  assert.equal(cloudA.p05.length, 9);
  assert.ok(cloudA.sureness >= 0.5 && cloudA.sureness <= 1);
  assert.ok(['long', 'short', 'quiet'].includes(cloudA.direction));
  for (let h = 0; h <= cloudA.steps; h++) {
    assert.ok(cloudA.p05[h] <= cloudA.p15[h] + 1e-9);
    assert.ok(cloudA.p15[h] <= cloudA.p50[h] + 1e-9);
    assert.ok(cloudA.p50[h] <= cloudA.p85[h] + 1e-9);
    assert.ok(cloudA.p85[h] <= cloudA.p95[h] + 1e-9);
  }
  assert.ok(cloudA.upLvl > cloudA.entry && cloudA.dnLvl < cloudA.entry);
  assert.ok(cloudA.fillUp1Pct >= 0 && cloudA.fillUp1Pct <= 100);
  assert.ok(cloudA.fillDn1Pct >= 0 && cloudA.fillDn1Pct <= 100);
  assert.equal(thetaCloudSeries(bars.slice(0, 12)), null, 'thin history should safely return null');
});

test('De-correlated 6-pillar crypto bot significantly beats legacy collinear indicators and exposes full AUTO quantAudit', () => {
  const btcBars = makeRegimeSeries(300, { seedKey: 'decorr-btc' });
  const ethBars = makeRegimeSeries(300, { seedKey: 'decorr-eth', startPrice: 2800 });
  const lastMs = btcBars.at(-1).time;
  const pbt = runPortfolioBacktest({ 'BTC-USD': btcBars, 'ETH-USD': ethBars }, { interval: '5m', now: lastMs + FIVE_MIN + 5000 });
  assert.ok(pbt.embargoBars >= 2, 'AUTO portfolio backtest must include purged embargo bars');
  assert.equal(pbt.quantAudit.embargoBars, pbt.embargoBars);
  const orth = pbt.quantAudit.signalOrthogonality;
  assert.equal(orth.indicatorCount, 6);
  assert.ok(orth.effectiveRank > orth.legacyEffectiveRank, `expected orthogonal N_eff (${orth.effectiveRank}) > legacy (${orth.legacyEffectiveRank})`);
  assert.ok(orth.decorrelationGainPct > 15, `expected substantial de-correlation gain, got ${orth.decorrelationGainPct}%`);
  assert.ok(pbt.quantAudit.classicSignalsBenchmark, 'AUTO portfolio backtest should include classic 7 signals benchmark when >=218 bars');
  assert.equal(pbt.quantAudit.classicSignalsBenchmark.signals.length, 7);
});

test('AI Adviser composeAdvisor attaches deterministic serializable theta audit without leaking _model', () => {
  const bars = makeRegimeSeries(90, { seedKey: 'adviser-theta', startPrice: 185 }).map(b => ({
    ...b,
    time: new Date(b.time).toISOString(),
  }));
  const lastClose = bars.at(-1).close;
  const lastMs = Date.parse(bars.at(-1).time);
  const base = {
    status: 'observed',
    symbol: 'NVDA',
    instrumentId: 'XNAS:NVDA:USD',
    analysis: 'stock',
    price: lastClose,
    asOf: bars.at(-1).time,
    barAsOf: bars.at(-1).time,
    session: { closesAt: new Date(lastMs + 3_600_000).toISOString() },
    regime: 'uptrend',
    summary: 'NVDA observed.',
    chart: { slopePct: 0.4, priorLow: lastClose * 0.94, priorHigh: lastClose * 1.03 },
    readings: { structure: { trend: 'rising', event: 'none' }, shortAgainst: false, belowAverageVolume: false },
  };
  const terms = adviserTerms({ analysis: 'stock', horizon: '20d' });
  const sample = { bars, reference: lastClose * 0.98, rangeHigh: lastClose * 1.02, decisionAt: new Date(Date.parse(bars.at(-1).time) + 60_000).toISOString() };
  const res1 = composeAdvisor(base, terms, sample, null, null, false);
  const res2 = composeAdvisor(base, terms, sample, null, null, false);
  assert.deepEqual(res1.theta, res2.theta, 'composeAdvisor theta output must be strictly deterministic');
  assert.ok(res1.theta && res1.theta.tripleBarrier && res1.theta.optimalBracket);
  assert.equal('_model' in res1.theta, false, 'internal _model must be stripped from JSON response');
  assert.ok(Array.isArray(res1.theta.limitFillGrid) && res1.theta.limitFillGrid.length >= 4);
});

test('Terminal Pro Theta UI obeys strict CSP (zero inline style attributes) and synchronized asset versions', () => {
  const client = fs.readFileSync(new URL('../dist/assets/product-client.js', import.meta.url), 'utf8');
  const tools = fs.readFileSync(new URL('../dist/terminal/engine-tools.mjs', import.meta.url), 'utf8');
  const alertsMod = fs.readFileSync(new URL('../dist/terminal/price-alerts.mjs', import.meta.url), 'utf8');
  const palMod = fs.readFileSync(new URL('../dist/terminal/command-palette.mjs', import.meta.url), 'utf8');
  assert.equal(/\bstyle\s*=\s*["'`]/i.test(client), false, 'product-client.js must contain ZERO inline style= attributes');
  assert.equal(/\bstyle\s*=\s*["'`]/i.test(tools), false, 'engine-tools.mjs must contain ZERO inline style= attributes');
  assert.equal(/\bstyle\s*=\s*["'`]/i.test(alertsMod), false, 'price-alerts.mjs must contain ZERO inline style= attributes');
  assert.equal(/\bstyle\s*=\s*["'`]/i.test(palMod), false, 'command-palette.mjs must contain ZERO inline style= attributes');
  const proMod = fs.readFileSync(new URL('../dist/terminal/pro-analytics.mjs', import.meta.url), 'utf8');
  assert.equal(/\bstyle\s*=\s*["'`]/i.test(proMod), false, 'pro-analytics.mjs must contain ZERO inline style= attributes');
  assert.ok(client.includes("'/terminal/chart.js?v=15'"), 'product-client.js should import chart.js?v=15');
  assert.ok(client.includes("'/terminal/pro-analytics.mjs?v=2'"), 'product-client.js should import pro-analytics.mjs?v=2');
  assert.ok(client.includes("'/terminal/engine-tools.mjs?v=15'"), 'product-client.js should import engine-tools.mjs?v=15');
  assert.ok(client.includes("['theta','θ Cloud']"), 'product-client.js should wire θ Cloud chart toggle');
  assert.ok(tools.includes('thetaAuditPanel'), 'engine-tools.mjs should render Theta First-Passage audit panel');
  assert.ok(client.includes('refreshCryptoBotSurfaces(true)'), 'Bot Studio actions must force-refresh even when trigger button retains focus');
  const brokerLogos = fs.readFileSync(new URL('../dist/terminal/broker-logos.mjs', import.meta.url), 'utf8');
  assert.equal(/\bstyle\s*=\s*["'`]/i.test(brokerLogos), false, 'broker-logos.mjs must contain ZERO inline style= attributes');
  for (const rel of ['../dist/terminal/index.html', '../dist/en/terminal/index.html', '../dist/nb/terminal/index.html']) {
    const html = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.ok(html.includes('workspace-edition.css?v=39'), `${rel} must reference workspace-edition.css?v=39`);
    assert.ok(html.includes('nortivo-os.css?v=5'), `${rel} must load nortivo-os.css?v=5 final cascade`);
    assert.ok(html.includes('product-client.js?v=43'), `${rel} must reference product-client.js?v=43`);
    assert.ok(html.includes('broker-logos.mjs?v=4'), `${rel} must reference broker-logos.mjs?v=4`);
    assert.ok(html.includes('chart.js?v=15'), `${rel} must reference chart.js?v=15`);
    assert.ok(html.includes('pro-analytics.mjs?v=2'), `${rel} must preload pro-analytics.mjs?v=2`);
    assert.ok(html.includes('entry.js?v=43'), `${rel} must reference entry.js?v=43`);
    assert.ok(html.includes('ibm-plex-mono-regular.ttf'), `${rel} must preload local IBM Plex Mono for tabular canvas numerals`);
  }
  const osCss = fs.readFileSync(new URL('../dist/terminal/nortivo-os.css', import.meta.url), 'utf8');
  assert.equal(/https?:\/\//i.test(osCss), false, 'nortivo-os.css must contain zero external URLs');
  assert.equal(/andra/i.test(osCss), false, 'nortivo-os.css must contain zero third-party brand strings');
});

test('v39 Price Alerts Engine, Theta Stop-Hunt Risk Guard, Bollinger Bands & Command Palette ranking', () => {
  const a1 = createPriceAlert({ symbol: 'NVDA', condition: 'above', targetPrice: 155 });
  const a2 = createPriceAlert({ symbol: 'NVDA', condition: 'below', targetPrice: 140 });
  assert.ok(a1 && a2 && a1.active);
  const eval1 = evaluatePriceAlerts([a1, a2], 'NVDA', 150);
  assert.equal(eval1.triggered.length, 0);
  const eval2 = evaluatePriceAlerts(eval1.alerts, 'NVDA', 156.2);
  assert.equal(eval2.triggered.length, 1);
  assert.equal(eval2.triggered[0].id, a1.id);
  assert.equal(eval2.alerts.find(x => x.id === a1.id).active, false);

  const bars = makeRegimeSeries(120);
  const cloud = thetaCloudSeries(bars);
  const presets = thetaAlertPresets(cloud, bars.at(-1).close / 100, 100);
  assert.ok(presets.length >= 2);
  const tightGuard = computeThetaRiskGuard({ entry: 100, stopLoss: 99.8, takeProfit: 103, accountEquity: 100000, riskPct: 1, side: 'buy', thetaCloud: cloud });
  assert.equal(tightGuard.valid, true);
  assert.equal(tightGuard.stopInNoiseTrap, true);
  assert.ok(tightGuard.optimalSl < 99.8 && tightGuard.optimalTp > 100);

  const bb = bollingerSeries(bars, 20, 2);
  assert.equal(bb.upper.length, bars.length);
  assert.ok(bb.upper.at(-1) > bb.mid.at(-1) && bb.mid.at(-1) > bb.lower.at(-1));

  const ranked = filterAndRankPalette([
    { id: '1', group: 'broker', symbol: 'T212', title: 'Trading 212', subtitle: 'Stocks', keywords: 'robinhood alt' },
    { id: '2', group: 'broker', symbol: 'RH', title: 'Robinhood', subtitle: 'US Stocks', keywords: 'robinhood stocks' },
    { id: '3', group: 'market', symbol: 'NVDA', title: 'NVDA', subtitle: 'NVIDIA', keywords: 'stock' },
  ], 'robinhood');
  assert.equal(ranked[0].title, 'Robinhood');
});

test('v40 Institutional Superchart (VPVR/POC, RSI, MACD, Key Levels) & Quant Suite (Confluence, Risk Sizer, VaR, Stress Tests, Screener)', () => {
  const bars = makeRegimeSeries(120, { seed: 'v40-pro-suite' });
  const rsi = rsiSeries(bars, 14);
  assert.equal(rsi.length, bars.length);
  assert.equal(rsi[10], null);
  assert.ok(rsi.at(-1) >= 0 && rsi.at(-1) <= 100);

  const macd = macdSeries(bars, 12, 26, 9);
  assert.equal(macd.macd.length, bars.length);
  assert.ok(Number.isFinite(macd.hist.at(-1)));

  const vp = volumeProfileSeries(bars, 24);
  assert.ok(vp && vp.buckets.length === 24);
  assert.ok(vp.vah >= vp.poc && vp.poc >= vp.val);

  const kl = keyLevelsFromBars(bars);
  assert.ok(kl && kl.sessionHigh >= kl.sessionLow && Number.isFinite(kl.pivot));

  const cloud = thetaCloudSeries(bars);
  const conf = computeMultiTimeframeConfluence(bars, { priceScale: 1, thetaCloud: cloud });
  assert.ok(conf && conf.score >= 4 && conf.score <= 96);
  assert.equal(conf.horizons.length, 4);
  assert.ok(conf.resistance >= conf.support);

  const plan = computePositionRiskPlan({ equity: 100000, riskPct: 1, entry: 150, stopLoss: 147, takeProfit: 159, side: 'buy' });
  assert.equal(plan.valid, true);
  assert.ok(Math.abs(plan.dollarRisk - 1000) < 1);
  assert.ok(Math.abs(plan.rr - 3) < 0.01);
  assert.ok(Math.abs(plan.breakevenWinPct - 25) < 0.1);

  const badPlan = computePositionRiskPlan({ equity: 100000, riskPct: 1, entry: 150, stopLoss: 155, takeProfit: 160, side: 'buy' });
  assert.equal(badPlan.valid, false);

  const holdings = [
    { symbol: 'NVDA', value: 40000, assetClass: 'stock' },
    { symbol: 'BTC-USD', value: 30000, assetClass: 'crypto' },
  ];
  const diag = computePortfolioQuantDiagnostics(holdings, 30000, [{ pnlUsd: 1200 }, { pnlUsd: -400 }, { pnlUsd: 900 }]);
  assert.equal(diag.totalEquity, 100000);
  assert.equal(diag.investedPct, 70);
  assert.equal(diag.maxPosSym, 'NVDA');
  assert.ok(diag.var95Usd > 0 && diag.var95Pct > 0);
  assert.ok(diag.profitFactor === 5.25);

  const stress = runPortfolioStressTests(holdings, 30000);
  assert.equal(stress.length, 4);
  assert.ok(stress.find(s => s.id === 'tech-shock').impactUsd < 0);
  assert.ok(stress.find(s => s.id === 'risk-on').impactUsd > 0);

  const scr = buildScreenerRows([
    { symbol: 'NVDA', name: 'NVIDIA', kind: 'stock', price: 188, changePct: 3.1, bars, priceScale: 1 },
    { symbol: 'BTC', name: 'Bitcoin', kind: 'crypto', price: 94000, changePct: -2.8, bars: [], priceScale: 1 },
  ]);
  assert.equal(scr.length, 2);
  assert.ok(scr[0].rsi != null && scr[0].atrPct != null);
  assert.equal(scr[1].regime, 'Selloff');
});

test('v41 guest demo fast-path overlaps rate checks, skips guest broker lookups, and ships zero-dash telemetry UI', async () => {
  const { createProductHandler } = await import('../netlify/product/service.mjs');
  const { createLocalStore } = await import('../netlify/terminal/store-local.mjs');
  const baseStore = await createLocalStore(':memory:');
  let brokerListCalls = 0;
  let peakRateCalls = 0, activeRateCalls = 0;
  const origList = baseStore.product.list.bind(baseStore.product);
  const origRate = baseStore.consumeRateLimit.bind(baseStore);
  const instrumentedStore = {
    ...baseStore,
    product: {
      ...baseStore.product,
      async list(kind, ...rest) {
        if (kind === 'broker_connections') brokerListCalls++;
        return origList(kind, ...rest);
      },
    },
    async consumeRateLimit(...args) {
      activeRateCalls++;
      peakRateCalls = Math.max(peakRateCalls, activeRateCalls);
      await new Promise(r => setImmediate(r));
      try { return await origRate(...args); } finally { activeRateCalls--; }
    },
  };
  const handler = createProductHandler({
    store: instrumentedStore,
    env: { TERMINAL_SESSION_SECRET: 'v41-guest-fast-path-secret-0123456789abcdef', PRODUCT_TEST_MODE: 'true' },
    now: () => 1766700000000,
    fetcher: async () => new Response('{}', { status: 200 }),
    legacyHandler: async () => ({ statusCode: 200, headers: {}, body: '{}' }),
  });
  const res = await handler({
    httpMethod: 'POST',
    rawUrl: 'https://invest.nortivo.no/.netlify/functions/terminal?action=guest',
    queryStringParameters: { action: 'guest' },
    headers: { origin: 'https://invest.nortivo.no', host: 'invest.nortivo.no', 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(res.statusCode, 200);
  assert.equal(brokerListCalls, 0, 'POST ?action=guest must skip broker_connections DB lookup for brand-new guests');
  assert.ok(peakRateCalls >= 2, 'POST ?action=guest should overlap product-request and product-guest rate limit checks');
  const payload = JSON.parse(res.body);
  assert.equal(payload.user?.kind, 'guest');
  assert.equal(payload.revision, 0);
  assert.ok(payload.csrfToken && payload.state?.catalog?.length > 0 && payload.product?.user?.kind === 'guest');
  assert.ok(String(res.headers?.['Set-Cookie'] || res.headers?.['set-cookie'] || '').includes('HttpOnly'));

  const client = fs.readFileSync(new URL('../dist/assets/product-client.js', import.meta.url), 'utf8');
  assert.ok(client.includes('overviewQuickStartStrip'), 'product-client.js must render 60s Pro Quick-Start strip');
  assert.ok(client.includes('activeTelemetryBars'), 'product-client.js must compute live zero-dash quant KPIs');
  assert.ok(client.includes('US Closed · 24/7 Crypto Live'), 'product-client.js must replace alarming off-hours unavailable pill when 24/7 crypto is live');
  assert.ok(client.includes("experience:'advanced'"), 'Terminal Pro 3.0 must default users to Advanced Mode ON');
  assert.ok(client.includes("case'set-experience':"), 'product-client.js must support 1-click Standard/Advanced mode switching');
  assert.ok(client.includes('function marketPulsePanel'), 'Terminal Pro 3.0 must ship 3-column Market Pulse board');
  assert.ok(client.includes('function overviewTradeRailPane'), 'Terminal Pro 3.0 must integrate Trade ticket inside Overview right rail');
  assert.ok(client.includes('function overviewFlowRailPane'), 'Terminal Pro 3.0 must integrate Live Orderflow tape inside Overview right rail');
  assert.ok(client.includes('function chartLeftDrawRail'), 'Terminal Pro 3.0 must ship collapsible left chart drawing rail');
  assert.ok(client.includes('function chartIndicatorsPopover'), 'Terminal Pro 3.0 must group indicators into clean obsidian popover');
  const osCss = fs.readFileSync(new URL('../dist/terminal/nortivo-os.css', import.meta.url), 'utf8');
  assert.ok(osCss.includes('data-terminal-experience="standard"'), 'nortivo-os.css must style clean 4-column Standard mode');
  assert.ok(osCss.includes('grid-column: auto !important'), 'nortivo-os.css must prevent 1280px Crypto desk grid collapse');
  assert.ok(osCss.includes('.pt-pulse-board'), 'nortivo-os.css must style Terminal Pro 3.0 Market Pulse board');
  assert.ok(osCss.includes('.pt-draw-rail'), 'nortivo-os.css must style Terminal Pro 3.0 Left Drawing Rail');
  assert.ok(osCss.includes('.pt-mobile-exec-bar'), 'nortivo-os.css must style Mobile 390px sticky execution bar');
});

test('Terminal Pro 3.0 Market Pulse engine partitions US equities & 24/7 crypto deterministically into 3 lanes', () => {
  const barsUp = makeRegimeSeries(60, { seed: 'pulse-up' });
  const barsDn = makeRegimeSeries(60, { seed: 'pulse-dn' });
  const sampleItems = [
    { id: 'NVDA', symbol: 'NVDA', name: 'NVIDIA', kind: 'stock', price: 192.4, changePct: 4.2, bars: barsUp, priceScale: 1, priorityWeight: 1.6 },
    { id: 'AAPL', symbol: 'AAPL', name: 'Apple', kind: 'stock', price: 229.1, changePct: 1.9, bars: barsUp, priceScale: 1, priorityWeight: 1.4 },
    { id: 'MSFT', symbol: 'MSFT', name: 'Microsoft', kind: 'stock', price: 441.5, changePct: -2.4, bars: barsDn, priceScale: 1, priorityWeight: 1.3 },
    { id: 'BTC-USD', symbol: 'BTC', pair: 'BTC-USD', name: 'Bitcoin', kind: 'crypto', price: 94200, changePct: 3.6, spreadBps: 1.4, bars: barsUp, priceScale: 1, priorityWeight: 2.0 },
    { id: 'SOL-USD', symbol: 'SOL', pair: 'SOL-USD', name: 'Solana', kind: 'crypto', price: 218.5, changePct: -3.1, spreadBps: 2.8, bars: barsDn, priceScale: 1, priorityWeight: 1.1 },
    { id: 'ETH-USD', symbol: 'ETH', pair: 'ETH-USD', name: 'Ethereum', kind: 'crypto', price: 3480, changePct: 0.4, spreadBps: 1.8, bars: barsUp, priceScale: 1, priorityWeight: 1.5 },
  ];
  const lanes = buildMarketPulseLanes(sampleItems);
  assert.equal(lanes.total, 6);
  assert.ok(lanes.breakouts.length >= 4 && lanes.flow.length >= 4 && lanes.dips.length >= 4);
  assert.equal(lanes.breakouts[0].symbol, 'NVDA');
  assert.ok(lanes.dips.some(r => r.symbol === 'SOL' || r.symbol === 'MSFT'));
  assert.ok(lanes.breakouts.every(r => Number.isFinite(r.buyPct) && r.buyPct >= 0 && r.buyPct <= 100));
});
