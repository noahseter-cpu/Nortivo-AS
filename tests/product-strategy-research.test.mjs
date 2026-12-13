import test from 'node:test';
import assert from 'node:assert/strict';
import { backtestStrategy, handleStrategy, signals } from '../netlify/product/execution-strategy.mjs';

const day = 86400000, epoch = Date.UTC(2024, 0, 1);
const strategy = { fast: 2, slow: 3, quantity: '1' };
const terms = { initialCash: 1000, fee: 2, slippageBps: 10, now: epoch + 200 * day };
const pattern = [10, 9, 8, 7, 8, 12, 13, 10, 7, 6];
function series(prices = pattern) {
  return prices.map((price, i) => ({
    time: new Date(epoch + day * i).toISOString(), open: String(price), close: String(price),
  }));
}
function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} differs from ${expected}`);
}

test('unequal closing prices can tie exactly, then cross by the smallest allowed decimal', () => {
  for (const [last, side] of [['100.10000001', 'buy'], ['100.09999999', 'sell']]) {
    const prices = ['100.12', '100.10', '100.09', '100.11', '100.10', '100.10', '100.10', last];
    const result = signals(series(prices), strategy, terms.now);
    assert.equal(result[0].signal, 'hold');
    assert.equal(result[0].fast, result[0].slow);
    assert.equal(result.at(-1).signal, side);
  }
  // A Number conversion before comparison would discard this genuine move.
  const large = '100000000000000';
  assert.equal(signals(series([large,large,large,large+'.00000001']),strategy,terms.now).at(-1).signal,'buy');
});

test('exact cash, slippage and fees preserve a flat round trip and a one-tick difference', () => {
  // $998 plus $0.998 slippage, the entry fee and the reserved exit fee.
  const run = (exit, initialCash = 1000.998) => {
    const bars = series();
    bars[6].open = '99.80';
    bars[8].open = exit;
    return backtestStrategy(bars, { ...strategy, quantity:'10' }, { ...terms, fee:1, initialCash });
  };
  const flat = run('100.20');
  assert.equal(flat.risk.closedTrades,1);
  assert.equal(flat.risk.realizedPnl,0);
  assert.equal(flat.risk.winRatePercent,0);
  assert.equal(flat.risk.profitFactor,null);
  assert.equal(flat.risk.slippagePaid,2);
  assert.equal(flat.endingEquity,flat.initialCash);
  assert.equal(flat.returnPercent,0);
  assert.equal(run('100.20000001').risk.realizedPnl,0.0000000999);
  assert.equal(run('100.19999999').risk.realizedPnl,-0.0000000999);
  assert.equal(run('100.20',1000.99799999).risk.skippedBuys,1);
  assert.doesNotThrow(()=>JSON.stringify(flat));
});

test('a pending buy cannot fill on a still-forming daily bar or use its eventual close', () => {
  const bars = series(), now = epoch + 6.5 * day;
  const expected = backtestStrategy(bars.slice(0, 6), strategy, { ...terms, now });
  assert.equal(signals(bars, strategy, now).at(-1).signal, 'buy');
  bars[6].close = '100000';
  const run = backtestStrategy(bars, strategy, { ...terms, now });
  assert.deepEqual(run, expected);
  assert.equal(run.curve.length, 6);
  assert.deepEqual(run.trades, []);
  assert.equal(run.endingEquity, 1000);
  assert.throws(() => backtestStrategy(bars, strategy, { now: epoch + 4.5 * day }), { code: 'INSUFFICIENT_HISTORY' });
});

test('provisional bars never affect fills, signals or marks even after midnight', () => {
  const bars = series().slice(0, 7);
  bars[6].complete = false;
  assert.deepEqual(signals(bars, strategy, terms.now), signals(bars.slice(0, 6), strategy, terms.now));
  assert.deepEqual(backtestStrategy(bars, strategy, terms), backtestStrategy(bars.slice(0, 6), strategy, terms));
  assert.throws(() => backtestStrategy([...bars, series()[7]], strategy, terms), { code: 'PROVIDER_INVALID_DATA' });
});

test('closed trades pay both sides and the benchmark buys the same size at the first eligible open', () => {
  const bars = series(), run = backtestStrategy(bars, strategy, terms);
  assert.deepEqual(run.trades.map(t => [t.signalTime, t.time, t.side]), [
    [bars[5].time, bars[6].time, 'buy'], [bars[7].time, bars[8].time, 'sell'],
  ]);
  near(run.endingEquity, 989.98);
  near(run.risk.realizedPnl, -10.02);
  near(run.risk.unrealizedPnl, 0);
  near(run.risk.maxDrawdownPercent, 1.002);
  near(run.risk.exposurePercent, 100 * 2 / 6);
  near(run.risk.feesPaid, 4);
  near(run.risk.slippagePaid, 0.02);
  assert.equal(run.risk.closedTrades, 1);
  assert.equal(run.risk.winRatePercent, 0);
  assert.equal(run.risk.profitFactor, 0);
  assert.equal(run.risk.openQuantity, 0);
  assert.equal(run.benchmark.start, bars[4].time);
  near(run.benchmark.endingEquity, 1000 - 8 * 1.001 - 2 + 6);
  near(run.stress.returnPercent, -1.404);
  assert.equal(run.holdout, null);
});

test('a position retained at the last close is never counted as a winning exit', () => {
  const run = backtestStrategy(series().slice(0, 7), { ...strategy, quantity: '2' }, terms);
  assert.equal(run.risk.openQuantity, 2);
  assert.equal(run.risk.closedTrades, 0);
  assert.equal(run.risk.profitFactor, null);
  assert.equal(run.risk.winRatePercent, null);
  near(run.risk.realizedPnl, 0);
  near(run.risk.unrealizedPnl, -2.026);
  near(run.risk.unrealizedPnl + run.initialCash, run.endingEquity);
  near(run.benchmark.endingEquity, 1000 - 2 * 8 * 1.001 - 2 + 2 * 13);
});

test('unaffordable entries are recorded, not financed, and unavailable benchmarks stay null', () => {
  const run = backtestStrategy(series(), { ...strategy, quantity: '500' }, terms);
  assert.equal(run.risk.skippedBuys, 1);
  assert.equal(run.risk.feesPaid, 0);
  assert.equal(run.risk.exposurePercent, 0);
  assert.equal(run.endingEquity, terms.initialCash);
  assert.equal(run.benchmark, null);
  assert.equal(run.holdout, null);
});

test('chronological holdout starts flat with prior warm-up and reruns costs on its own eligible sessions', () => {
  const bars = series(Array.from({ length: 124 }, (_, i) => pattern[i % pattern.length]));
  const run = backtestStrategy(bars, strategy, terms);
  assert.equal(run.sample.eligibleBars, 120);
  assert.equal(run.holdout.bars, 24);
  assert.equal(run.holdout.start, bars[100].time);
  assert.equal(run.holdout.end, bars.at(-1).time);
  const restarted = backtestStrategy(bars.slice(96), strategy, terms);
  near(run.holdout.returnPercent, restarted.returnPercent);
  near(run.holdout.maxDrawdownPercent, restarted.risk.maxDrawdownPercent);
  near(run.holdout.benchmarkReturnPercent, restarted.benchmark.returnPercent);
  assert.equal(run.holdout.closedTrades, restarted.risk.closedTrades);
  // Changing the tail cannot alter earlier signals, fills or equity.
  const altered = backtestStrategy([...bars.slice(0, 100), ...bars.slice(100).map(b => ({ ...b, close: '999' }))], strategy, terms);
  assert.deepEqual(run.curve.slice(0, 100), altered.curve.slice(0, 100));
  assert.deepEqual(run.trades.filter(t => t.time < bars[100].time), altered.trades.filter(t => t.time < bars[100].time));
  assert.notEqual(run.holdout.returnPercent, altered.holdout.returnPercent);
});

test('a crossover triggered before the test window can first fill on its first eligible open', () => {
  const prices = [...Array(78).fill(10), ...pattern.slice(0, 6), ...Array(20).fill(13)];
  const run = backtestStrategy(series(prices), strategy, terms);
  assert.equal(run.holdout.bars, 20);
  assert.equal(run.holdout.openQuantity, 1);
  near(run.holdout.returnPercent, -0.2013);
  near(run.holdout.benchmarkReturnPercent, run.holdout.returnPercent);
  assert.equal(backtestStrategy(series(prices.slice(0, -1)), strategy, terms).holdout, null);
});

test('non-daily, unordered, duplicate and corrupt data fail closed', () => {
  for (const invalid of [
    { timeKind: 'bar_open' }, { time: '2024-02-31' }, { time: series()[1].time },
    { close: '0' }, { close: 'NaN' }, { open: Infinity }, { high: '1' }, { low: '200' }, { sessionDate: '2026-01-01' },
  ]) {
    const bars = series();
    bars[3] = { ...bars[3], ...invalid };
    assert.throws(() => backtestStrategy(bars, strategy, terms), { code: 'PROVIDER_INVALID_DATA' });
  }
  assert.throws(() => backtestStrategy(series().reverse(), strategy, terms), { code: 'PROVIDER_INVALID_DATA' });
  for (const invalid of [{ fast: 0 }, { slow: 2 }, { quantity: -1 }, { quantity: '1.5' }, { quantity: [1] }]) {
    assert.throws(() => backtestStrategy(series(), { ...strategy, ...invalid }, terms), { code: 'INVALID_STRATEGY' });
  }
});

test('the API checks costs before a provider call and uses server time for all scenarios', async () => {
  const ctx = { now: epoch + 6.5 * day, requireFeature: async feature => assert.equal(feature, 'backtest.run') };
  let calls = 0;
  const providers = { async history() { calls++; return { bars: series(), source: 'Fixture' }; } };
  const invoke = costs => handleStrategy(ctx, 'product-backtest', {
    strategy: { ...strategy, instrumentId: 'XNAS:AAPL:USD', mode: 'paper', connectionId: '' }, costs,
  }, {}, providers);
  await assert.rejects(invoke({ fee: -1 }), { code: 'INVALID_BACKTEST_COSTS' });
  assert.equal(calls, 0);
  const run = await invoke(terms);
  assert.equal(calls, 1);
  assert.equal(run.sample.completedBars, 6);
  assert.equal(run.source, 'Fixture');
  assert.equal(run.trades.length, 0);
});
