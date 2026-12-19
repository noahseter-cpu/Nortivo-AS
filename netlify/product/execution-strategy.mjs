import crypto from 'node:crypto';
import { fail, commandDigest } from '../terminal/security.mjs';
import { change, owned, requestId, clean, listAllRecords, decimal } from './providers-core.mjs';
import { instrument } from './providers-data.mjs';

const validPeriods = (fast, slow) => Number.isInteger(fast) && Number.isInteger(slow) && fast >= 2 && slow > fast && slow <= 200;
const validQuantity = quantity => ['number', 'string'].includes(typeof quantity) && /^\d{1,5}$/.test(String(quantity)) && Number(quantity) >= 1;

// Versions saved before normalization may still carry a zero-padded size.
// Keep the original input in the request digest for stable retry receipts.
export function strategyQuantity(value) {
  if (!validQuantity(value)) fail('INVALID_STRATEGY', 'Choose a positive whole-share quantity.', 400);
  return String(Number(value));
}

export function validateStrategy(input) {
  if(!input||typeof input!=='object'||Array.isArray(input))fail('INVALID_STRATEGY','Provide a strategy to validate.',400);
  instrument(input.instrumentId);
  if (!validPeriods(input.fast, input.slow) || !validQuantity(input.quantity) || !['paper', 'live'].includes(input.mode) || typeof input.connectionId !== 'string' || input.enabled === true && !input.connectionId) fail('INVALID_STRATEGY', 'Use a daily moving-average crossover with 2–200 periods and a whole-share size. Enabled automation requires an account binding.', 400);
  return { name: clean(input.name || 'Daily moving-average crossover', 100), kind: 'sma_cross', instrumentId: input.instrumentId, fast: input.fast, slow: input.slow, quantity: String(input.quantity), connectionId: input.connectionId, mode: input.mode, enabled: input.enabled === true, timeframe: '1day', corporateActions: 'Adjusted history; broker positions are authoritative. No automatic split quantity changes.' };
}
// A single daily cutoff drives signals, fills, mark-to-market and sample size.
// Even a candle stamped midnight today cannot contribute its eventual close.
function completedDailyBars(bars, now, requireOpen) {
  if (!Array.isArray(bars) || bars.length > 5000) fail('PROVIDER_INVALID_DATA', 'Expected a bounded daily price series.', 502);
  const cutoff = new Date(now).toISOString().slice(0, 10);
  const closed = [];
  let previous = '', provisional = false;
  for (const bar of bars) {
    const stamp = typeof bar?.time === 'string' ? Date.parse(bar.time) : NaN;
    const day = bar?.sessionDate ?? (typeof bar?.time === 'string' ? bar.time.slice(0, 10) : null);
    if (!Number.isFinite(stamp) || typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day) ||
        new Date(stamp).toISOString().slice(0, 10) !== day) {
      fail('PROVIDER_INVALID_DATA', 'Expected a valid US daily session date.', 502);
    }
    if (stamp >= now || day >= cutoff) continue;
    if (bar.complete === false) { provisional = true; continue; }
    if (provisional || day <= previous || bar.timeKind === 'bar_open' || !decimal(bar.close) ||
        (requireOpen && !decimal(bar.open)) ||
        (bar.high !== undefined && (!decimal(bar.high) || Number(bar.high) < Math.max(Number(bar.open ?? bar.close), Number(bar.close)))) ||
        (bar.low !== undefined && (!decimal(bar.low) || Number(bar.low) > Math.min(Number(bar.open ?? bar.close), Number(bar.close))))) {
      fail('PROVIDER_INVALID_DATA', 'Daily bars must be complete, unique, chronological and have valid prices.', 502);
    }
    closed.push(bar);
    previous = day;
  }
  return closed;
}

// Validated daily prices carry at most eight decimals. Keep them exact
// through crossover comparisons and the simulated cash ledger.
const priceScale = 100000000n;
function scaled(value) {
  const [whole, fraction = ''] = String(value).split('.');
  return BigInt(whole) * priceScale + BigInt(fraction.padEnd(8, '0'));
}

function dailySignals(closed, { fast, slow }) {
  if (!validPeriods(fast, slow)) fail('INVALID_STRATEGY', 'Choose increasing moving-average periods from 2 to 200.', 400);
  const result = [];
  const sums = [0n];
  for (const bar of closed) sums.push(sums.at(-1) + scaled(bar.close));
  const f = BigInt(fast), s = BigInt(slow);
  let previous;
  for (let i = slow - 1; i < closed.length; i++) {
    const short = sums[i+1] - sums[i+1-fast], long = sums[i+1] - sums[i+1-slow];
    const current = short * s - long * f;
    if (i >= slow) {
      const signal = previous <= 0n && current > 0n ? 'buy' : previous >= 0n && current < 0n ? 'sell' : 'hold';
      const shortMean = Number(short) / Number(f * priceScale);
      const longMean = current === 0n ? shortMean : Number(long) / Number(s * priceScale);
      result.push({ time: closed[i].time, signal, fast: shortMean, slow: longMean });
    }
    previous = current;
  }
  return result;
}

export function signals(bars, strategy, now = Date.now()) {
  return dailySignals(completedDailyBars(bars, now, false), strategy);
}

function costsFor({ initialCash = 10000, fee = 1, slippageBps = 10 } = {}) {
  if (![initialCash, fee, slippageBps].every(Number.isFinite) || initialCash < 100 || initialCash > 10000000 ||
      fee < 0 || fee > 100 || slippageBps < 0 || slippageBps > 1000) {
    fail('INVALID_BACKTEST_COSTS', 'Choose valid starting cash, fees and slippage.', 400);
  }
  return { initialCash: Number(initialCash.toFixed(8)), fee: Number(fee.toFixed(8)), slippageBps: Number(slippageBps.toFixed(8)) };
}

// A simulation always starts flat. The first eligible order uses the preceding
// close, even on a restart. An open lot is marked without inventing an exit.
function simulate(closed, decisions, quantity, start, costs, { buyAndHold = false, trace = false } = {}) {
  const { initialCash, fee, slippageBps } = costs;
  // Eight decimal places for prices and eight for basis points, plus the
  // four-digit bps divisor. Keep products in 10^-20 USD until presentation.
  const rateScale = priceScale * 10000n, rate = scaled(slippageBps.toFixed(8));
  const starting = scaled(initialCash.toFixed(8)) * rateScale, charge = scaled(fee.toFixed(8)) * rateScale;
  const dollars = units => Number(String(units) + 'e-20');
  const shares = BigInt(quantity);
  const trades = [], curve = [];
  let cash = starting, held = 0, basis = 0n, endingEquity = starting, peak = starting;
  let maxDrawdownPercent = 0, investedBars = 0, skippedBuys = 0, feesPaid = 0n, slippagePaid = 0n;
  let grossProfit = 0n, grossLoss = 0n, closedTrades = 0, wins = 0;
  for (let i = trace ? 0 : start; i < closed.length; i++) {
    const bar = closed[i];
    const action = buyAndHold ? (i === start ? 'buy' : 'hold') : i < start ? 'hold' : decisions.get(closed[i - 1].time);
    if ((action === 'buy' && held === 0) || (action === 'sell' && held > 0)) {
      const buying = action === 'buy', open = scaled(bar.open);
      const price = open * (buying ? rateScale + rate : rateScale - rate);
      const amount = price * shares;
      // A later sale might not cover even its fixed commission. Hold that
      // amount in cash at entry, but only charge the fee on an actual sale.
      if (buying && cash < amount + 2n * charge) {
        skippedBuys++;
      } else {
        feesPaid += charge;
        slippagePaid += open * rate * shares;
        if (buying) {
          held = quantity;
          basis = amount + charge;
          cash -= basis;
        } else {
          const proceeds = amount - charge, pnl = proceeds - basis;
          cash += proceeds;
          closedTrades++;
          if (pnl > 0n) { grossProfit += pnl; wins++; }
          else grossLoss -= pnl;
          held = 0;
          basis = 0n;
        }
        if (trace) trades.push({ time: bar.time, side: action, quantity, price: dollars(price), fee, signalTime: closed[i - 1].time });
      }
    }
    endingEquity = cash + BigInt(held) * scaled(bar.close) * rateScale;
    if (held) investedBars++;
    if (endingEquity > peak) peak = endingEquity;
    maxDrawdownPercent = Math.max(maxDrawdownPercent, 100 * Number(peak - endingEquity) / Number(peak));
    if (trace) curve.push({ time: bar.time, equity: dollars(endingEquity) });
  }
  const risk = {
    maxDrawdownPercent, closedTrades, winRatePercent: closedTrades ? wins * 100 / closedTrades : null,
    profitFactor: grossLoss > 0n ? Number(grossProfit) / Number(grossLoss) : null,
    exposurePercent: investedBars * 100 / (closed.length - start),
    feesPaid: dollars(feesPaid), slippagePaid: dollars(slippagePaid), skippedBuys, openQuantity: held,
    realizedPnl: dollars(grossProfit - grossLoss), unrealizedPnl: dollars(endingEquity - cash - basis),
    ...institutionalRiskExtras({ curve, start, eligibleBars: closed.length - start, starting: dollars(starting), ending: dollars(endingEquity), maxDrawdownPercent, closedTrades, wins, grossProfit: dollars(grossProfit), grossLoss: dollars(grossLoss) }),
  };
  return { endingEquity: dollars(endingEquity), returnPercent: 100 * Number(endingEquity - starting) / Number(starting), trades, curve, risk };
}

function institutionalRiskExtras({ curve, start, eligibleBars, starting, ending, maxDrawdownPercent, closedTrades, wins, grossProfit, grossLoss }) {
  const round2 = v => Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
  const years = eligibleBars / 252;
  const cagrPercent = years > 0 && starting > 0 && ending > 0 ? round2((Math.pow(ending / starting, 1 / years) - 1) * 100) : null;
  const losses = closedTrades - wins;
  const avgWin = wins > 0 ? grossProfit / wins : null;
  const avgLoss = losses > 0 ? grossLoss / losses : null;
  const expectancyUsd = closedTrades > 0 ? round2((grossProfit - grossLoss) / closedTrades) : null;
  const payoffRatio = avgWin !== null && avgLoss !== null && avgLoss > 0 ? round2(avgWin / avgLoss) : null;

  let sharpeRatio = null;
  let sortinoRatio = null;
  let maxDrawdownBars = 0;
  if (curve.length >= 2) {
    const startIdx = Math.max(0, start);
    let peak = curve[startIdx]?.equity ?? starting;
    let peakIdx = startIdx;
    const rets = [];
    for (let i = startIdx; i < curve.length; i++) {
      const eq = curve[i].equity;
      if (eq >= peak) { peak = eq; peakIdx = i; }
      const len = i - peakIdx;
      if (len > maxDrawdownBars) maxDrawdownBars = len;
      if (i > startIdx && curve[i - 1].equity > 0) rets.push(eq / curve[i - 1].equity - 1);
    }
    if (rets.length >= 5) {
      const mu = rets.reduce((a, b) => a + b, 0) / rets.length;
      const varSum = rets.reduce((a, b) => a + (b - mu) ** 2, 0) / (rets.length - 1);
      const sd = Math.sqrt(varSum);
      const downSq = rets.reduce((a, r) => a + (r < 0 ? r * r : 0), 0) / rets.length;
      const dsd = Math.sqrt(downSq);
      if (sd > 0) sharpeRatio = round2((mu / sd) * Math.sqrt(252));
      if (dsd > 0) sortinoRatio = round2((mu / dsd) * Math.sqrt(252));
    }
  }
  const calmarRatio = cagrPercent !== null && maxDrawdownPercent > 0.01 ? round2(cagrPercent / maxDrawdownPercent) : null;
  return { cagrPercent, sharpeRatio, sortinoRatio, calmarRatio, expectancyUsd, payoffRatio, maxDrawdownBars };
}

function buyAndHold(closed, quantity, start, costs) {
  const { endingEquity, returnPercent, risk } = simulate(closed, null, quantity, start, costs, { buyAndHold: true });
  if (risk.skippedBuys) return null;
  return { endingEquity, returnPercent, maxDrawdownPercent: risk.maxDrawdownPercent, start: closed[start].time };
}

export function backtestStrategy(bars, strategy, options = {}) {
  const costs = costsFor(options), now = options.now ?? Date.now();
  if (!validQuantity(strategy.quantity)) fail('INVALID_STRATEGY', 'Choose a positive whole-share quantity.', 400);
  const closed = completedDailyBars(bars, now, true);
  const decisions = new Map(dailySignals(closed, strategy).map(s => [s.time, s.signal]));
  const start = strategy.slow + 1, quantity = Number(strategy.quantity), eligible = closed.length - start;
  if (eligible < 1) fail('INSUFFICIENT_HISTORY', 'More completed daily bars are required for this strategy.', 409);
  const result = simulate(closed, decisions, quantity, start, costs, { trace: true });
  const benchmark = buyAndHold(closed, quantity, start, costs);
  const higherCosts = { ...costs, fee: costs.fee * 2, slippageBps: costs.slippageBps * 2 };
  const stressed = simulate(closed, decisions, quantity, start, higherCosts);
  const stress = {
    feePerOrder: higherCosts.fee, slippageBps: higherCosts.slippageBps, returnPercent: stressed.returnPercent,
    maxDrawdownPercent: stressed.risk.maxDrawdownPercent, skippedBuys: stressed.risk.skippedBuys,
  };
  const tail = Math.floor(eligible / 5);
  let holdout = null;
  if (tail >= 20) {
    const split = closed.length - tail;
    const test = simulate(closed, decisions, quantity, split, costs);
    holdout = {
      start: closed[split].time, end: closed.at(-1).time, bars: tail,
      returnPercent: test.returnPercent, maxDrawdownPercent: test.risk.maxDrawdownPercent,
      closedTrades: test.risk.closedTrades, openQuantity: test.risk.openQuantity,
      benchmarkReturnPercent: buyAndHold(closed, quantity, split, costs)?.returnPercent ?? null,
    };
  }
  const warnings = [];
  if (result.risk.closedTrades < 5) warnings.push('Fewer than five closed trades. Win rate and profit factor have little evidence.');
  if (result.risk.skippedBuys) warnings.push('Some entries exceeded the available simulated cash.');
  if (result.risk.openQuantity) warnings.push('An open position contributes unrealized P&L. No exit has been assumed.');
  if (!benchmark) warnings.push('The same-share benchmark exceeded starting cash at its first open.');
  if (!holdout) warnings.push('The final 20% contained fewer than 20 eligible sessions. No holdout was computed.');
  else if (!holdout.closedTrades) warnings.push('No round trips closed in the holdout window.');
  if (closed.some((bar, i) => i && Date.parse(bar.time) - Date.parse(closed[i - 1].time) > 7 * 86400000))
    warnings.push('History has a gap longer than seven days. Simulated fills use the next available daily open.');
  return {
    simulated: true, mode: 'backtest', currency: 'USD', initialCash: costs.initialCash, ...result,
    benchmark, holdout, stress, warnings,
    sample: { completedBars: closed.length, eligibleBars: eligible, firstEligibleSession: closed[start].time, lastSession: closed.at(-1).time },
    assumptions: {
      feePerOrder: costs.fee, slippageBps: costs.slippageBps,
      fill: 'Long only. Each crossover fills at the next available completed daily open with adverse slippage. Entries reserve both fees. The exit fee is paid only on sale. Today’s UTC bar is excluded.',
      history: 'Provider-adjusted daily OHLC. Timestamps label sessions, not exact fills. No extra dividends or reconstructed portfolio history.',
      benchmark: 'Buy the same quantity at the first eligible open with identical costs. Retain unused cash and mark at the last close.',
      risk: 'Drawdown uses closing equity including initial cash. Exposure counts invested closes after warm-up. Win rate and profit factor use round trips after costs.',
      holdout: 'Flat restart on the final 20% of eligible sessions with fixed rules and preceding prices for warm-up. Reusing this window to tune parameters compromises its independence.',
      stress: 'Same rules with double fees and slippage. Changed affordability can change which entries fill.',
      limitations: 'No queue, liquidity, tax, spread or borrow simulation. Missing sessions and selection bias can affect results. Cash, fees and slippage in basis points use eight decimal places. Net trade results use exact decimal arithmetic before display.',
    },
  };
}
export async function handleStrategy(ctx, action, body, params, providers) {
  if (action === 'product-strategy' && !body) { return { strategies: (await listAllRecords(ctx.store,'strategies',{ownerId:ctx.user.id,prefix:`${ctx.user.id}:`})).map(row => row.value) }; }
  if (action === 'product-strategy') {
    const rid=requestId(body.requestId),input=validateStrategy(body.strategy),id=body.strategyId||crypto.randomUUID(),key=`${ctx.user.id}:${id}`;
    const receiptKey=`${ctx.user.id}:strategy:${rid}`,digest=commandDigest({strategyId:body.strategyId||null,input});
    for(let attempt=0;attempt<8;attempt++){
      const receipt=await ctx.store.get('receipts',receiptKey);
      if(receipt){if(receipt.ownerId!==ctx.user.id||receipt.value.digest!==digest)fail('IDEMPOTENCY_CONFLICT','This request ID belongs to another strategy change.',409);return {strategy:(await owned(ctx.store,'strategies',`${ctx.user.id}:${receipt.value.strategyId}`,ctx.user.id)).value,replayed:true};}
      await ctx.requireFeature('strategy.write');
      const previous=await ctx.store.get('strategies',key);if(previous&&previous.ownerId!==ctx.user.id)fail('NOT_FOUND','Strategy not found.',404);
      const value={...input,quantity:strategyQuantity(input.quantity),id,version:(previous?.value.version||0)+1,createdAt:previous?.value.createdAt||ctx.now,updatedAt:ctx.now};
      const changes=[change('strategies',key,ctx.user.id,previous,value),change('receipts',receiptKey,ctx.user.id,null,{digest,strategyId:id,version:value.version,recordedAt:ctx.now})];
      // Moving a strategy must stop the old binding in the same transaction as
      // its version change. Already queued old-version entries then fail closed.
      for(const connectionId of new Set([previous?.value.connectionId,input.connectionId].filter(Boolean))){
        const connection=await owned(ctx.store,'broker_connections',`${ctx.user.id}:${connectionId}`,ctx.user.id);
        if(connection.value.strategyId===id)changes.push(change('broker_connections',connection.key,ctx.user.id,connection,{...connection.value,automationEnabled:false,stoppedReason:'Strategy changed. Review and authorize this version before restarting.'}));
      }
      if((await ctx.store.transact(changes)).status==='applied')return {strategy:value,replayed:false};
    }
    fail('CONCURRENT_UPDATE','The strategy changed. Retry with the same request ID.',409);
  }
  if (action === 'product-backtest') {
    await ctx.requireFeature('backtest.run'); const strategy = body.strategyId ? (await owned(ctx.store, 'strategies', `${ctx.user.id}:${body.strategyId}`, ctx.user.id)).value : validateStrategy(body.strategy);
    const costs = costsFor(body.costs ?? {});
    const { bars, source } = await providers.history({ instrumentId: strategy.instrumentId });
    return { ...backtestStrategy(bars, strategy, { ...costs, now: ctx.now }), source, strategyVersion: strategy.version || null };
  }
  if (action === 'product-scan') {
    await ctx.requireFeature('scan.run');
    if (!Array.isArray(body.instrumentIds) || body.instrumentIds.length < 1 || body.instrumentIds.length > 8 || new Set(body.instrumentIds).size !== body.instrumentIds.length) fail('INVALID_SCAN', 'Select 1–8 distinct supported instruments for a bounded scan.', 400);
    for (const instrumentId of body.instrumentIds) instrument(instrumentId);
    const results = await Promise.all(body.instrumentIds.map(async instrumentId => {
      const { bars, source } = await providers.history({ instrumentId });
      return { instrumentId, signal: signals(bars, { fast: 20, slow: 50 }, ctx.now).at(-1) || null, source };
    }));
    return { results, definition: 'Completed daily 20/50 simple moving-average crossover', asOf: new Date(ctx.now).toISOString() };
  }
  fail('UNKNOWN_ACTION', 'Strategy action is unavailable.', 404);
}
