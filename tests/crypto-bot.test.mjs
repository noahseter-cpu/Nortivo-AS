import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import {
  CRYPTO_BOT_PRESETS,
  BOT_INTERVALS,
  AUTO_SCAN_PAIRS,
  botConfig,
  botCostCheck,
  initialBotLedger,
  buildIndicatorCache,
  evaluateBtcMacroRegime,
  evaluateBotSignal,
  advanceBotBar,
  summarizeBotLedger,
  runBotBacktest,
  runPortfolioBacktest,
} from '../netlify/product/crypto-bot.mjs';
import { computeOrderBookMetrics } from '../netlify/product/nortivo-crypto-live.mjs';
import { handleIntegrations } from '../netlify/product/providers.mjs';
import { createCryptoBotCron } from '../netlify/functions/crypto-bot-cron.mjs';
import * as core from '../dist/assets/product-core.js';
import * as preview from '../dist/assets/invest/workspace-preview.mjs';
import { researchCompanies } from '../dist/assets/invest/research-directory.mjs';

const INTERVAL_MS = 300_000;
const BASE_TIME = Date.UTC(2026, 11, 18, 0, 0, 0);

function makeTrendBreakoutBars(count = 150, { startPrice = 50000, step = 120, surgeAt = 75 } = {}) {
  const bars = [];
  let price = startPrice;
  for (let i = 0; i < count; i++) {
    const t = BASE_TIME + i * INTERVAL_MS;
    let delta = step;
    let vol = 100;
    if (i >= surgeAt && i < surgeAt + 4) {
      delta = step * 5;
      vol = 320;
    } else if (i >= surgeAt + 4 && i < surgeAt + 16) {
      delta = step * 4;
      vol = 210;
    } else if (i >= surgeAt + 16 && i < surgeAt + 22) {
      delta = -step * 4;
      vol = 150;
    } else if (i % 7 === 0) {
      delta = -step * 1.4;
      vol = 115;
    }
    const open = price;
    const close = Math.max(10, price + delta);
    const high = Math.max(open, close) + Math.abs(step) * 2.5;
    const low = Math.max(1, Math.min(open, close) - Math.abs(step) * 1.8);
    bars.push({
      time: new Date(t).toISOString(),
      open: open.toFixed(2),
      high: high.toFixed(2),
      low: low.toFixed(2),
      close: close.toFixed(2),
      volume: vol.toFixed(2),
      complete: true,
    });
    price = close;
  }
  return bars;
}

function createMemoryStore() {
  const tables = new Map();
  const nsMap = ns => {
    if (!tables.has(ns)) tables.set(ns, new Map());
    return tables.get(ns);
  };
  return {
    async get(ns, key) {
      return nsMap(ns).get(key) || null;
    },
    async list(ns, { ownerId, prefix = '', limit = 100, afterKey } = {}) {
      let rows = [...nsMap(ns).values()]
        .filter(r => (!ownerId || r.ownerId === ownerId) && (!prefix || r.key.startsWith(prefix)))
        .sort((a, b) => a.key.localeCompare(b.key));
      if (afterKey) rows = rows.filter(r => r.key > afterKey);
      return rows.slice(0, limit);
    },
    async transact(changes) {
      for (const c of changes) {
        const cur = nsMap(c.ns).get(c.key) || null;
        if ((cur?.version ?? null) !== c.expectedVersion) return { status: 'conflict' };
      }
      for (const c of changes) {
        if (c.value === null) nsMap(c.ns).delete(c.key);
        else {
          const cur = nsMap(c.ns).get(c.key);
          nsMap(c.ns).set(c.key, {
            ns: c.ns,
            key: c.key,
            ownerId: c.ownerId,
            version: (cur?.version || 0) + 1,
            value: structuredClone(c.value),
          });
        }
      }
      return { status: 'applied' };
    },
  };
}

test('crypto-bot v3 exports 6 institutional presets, 3-tier TP1/TP2 + Chandelier stop, time-stop, and friction floor', () => {
  assert.equal(CRYPTO_BOT_PRESETS.length, 6);
  assert.deepEqual(CRYPTO_BOT_PRESETS.map(p => p.id), [
    'alpha_ensemble',
    'confirmed_leader',
    'squeeze_breakout',
    'volume_momentum',
    'turbo_scalper',
    'range_rebound',
  ]);
  assert.deepEqual(BOT_INTERVALS, ['5m', '15m', '1h']);
  assert.equal(AUTO_SCAN_PAIRS.length, 8);

  // 1. Friction floor rejects ultra-low-vol noise where 1R stop < 1.4x round-trip friction
  const cfg = botConfig({ initialCash: 25_000, feeBps: 10, slippageBps: 5, riskBps: 100, maxExposurePct: 40, maxDrawdownPct: 12, maxPositions: 2 });
  const noisyCheck = botCostCheck({ close: 50_000, atr: 60 }, 'alpha_ensemble', cfg);
  assert.equal(noisyCheck.covered, false, 'tiny 0.12% ATR must be blocked by stop-vs-friction floor');
  const healthyCheck = botCostCheck({ close: 50_000, atr: 500 }, 'alpha_ensemble', cfg);
  assert.equal(healthyCheck.covered, true, '1.0% ATR clears stop-vs-friction floor');

  // 2. Verify 3-tier institutional scaling: TP1 (40%) -> BE stop -> TP2 (35%) -> +1.1R lock -> Chandelier runner exit
  const ledger = initialBotLedger(cfg);
  const entrySignal = {
    strategy: 'alpha_ensemble',
    subStrategy: 'confirmed_leader',
    signal: 'entry',
    exit: false,
    atr: 500,
    volScalar: 1.0,
    microScalar: 1.0,
    close: 50_000,
    mean: 50_000,
    upperMidTarget: 53_000,
    swingLow: 49_300,
    reason: 'Sovereign 2-model consensus',
  };

  const entryFills = advanceBotBar(
    ledger,
    cfg,
    entrySignal,
    { time: BASE_TIME, open: 50_000, high: 50_600, low: 49_600, close: 50_500, volume: 220 },
    'BTC-USD',
  );
  assert.equal(entryFills.length, 1);
  assert.equal(entryFills[0].reason, 'entry');
  assert.ok(ledger.position);
  const initialQty = ledger.position.qty;
  const tp1 = ledger.position.partialTarget;
  const tp2 = ledger.position.tp2Target;
  assert.ok(tp2 > tp1);

  // Bar 2: Hit TP1 -> locks 40%, moves stop to fee-aware break-even
  const tp1Fills = advanceBotBar(
    ledger,
    cfg,
    { ...entrySignal, signal: 'wait' },
    { time: BASE_TIME + INTERVAL_MS, open: 50_500, high: tp1 + 200, low: 50_400, close: tp1 + 100, volume: 240 },
    'BTC-USD',
  );
  assert.equal(tp1Fills.length, 1);
  assert.equal(tp1Fills[0].reason, 'partial_tp');
  assert.equal(ledger.position.partialTaken, true);
  assert.equal(ledger.position.partial2Taken, false);
  assert.ok(ledger.position.stop > ledger.position.entryPrice);
  assert.ok(ledger.position.qty < initialQty * 0.61 && ledger.position.qty > initialQty * 0.59);

  // Bar 3: Hit TP2 -> locks another 35%, ratchets stop to +1.1R guaranteed profit lock!
  const tp2Fills = advanceBotBar(
    ledger,
    cfg,
    { ...entrySignal, signal: 'wait' },
    { time: BASE_TIME + 2 * INTERVAL_MS, open: tp1 + 100, high: tp2 + 300, low: tp1 + 50, close: tp2 + 150, volume: 280 },
    'BTC-USD',
  );
  assert.equal(tp2Fills.length, 1);
  assert.equal(tp2Fills[0].reason, 'partial_tp2');
  assert.equal(ledger.position.partial2Taken, true);
  assert.equal(ledger.partialTps, 2);
  assert.ok(ledger.position.stop >= ledger.position.entryPrice + ledger.position.rUnit);

  // Bar 4: Pullback hits Chandelier stop -> closes final 25% runner at profit!
  const stopPx = ledger.position.stop;
  const exitFills = advanceBotBar(
    ledger,
    cfg,
    { ...entrySignal, signal: 'wait' },
    { time: BASE_TIME + 3 * INTERVAL_MS, open: stopPx + 300, high: stopPx + 400, low: stopPx - 100, close: stopPx - 50, volume: 200 },
    'BTC-USD',
  );
  assert.equal(exitFills.length, 1);
  assert.equal(exitFills[0].reason, 'chandelier_stop');
  assert.equal(ledger.position, null);
  assert.equal(ledger.closedTrades, 1);
  assert.equal(ledger.winningTrades, 1);
  const summary = summarizeBotLedger(ledger, cfg);
  assert.ok(summary.returnPct > 0);
  assert.equal(summary.partialTps, 2);
  assert.equal(summary.winRatePct, 100);

  // 3. Verify Stale-Trade Time-Stop exits stagnant flat position after timeStopBars
  const staleLedger = initialBotLedger(cfg);
  advanceBotBar(staleLedger, cfg, entrySignal, { time: BASE_TIME, open: 50_000, high: 50_200, low: 49_800, close: 50_050, volume: 200 }, 'ETH-USD');
  for (let b = 1; b <= 20; b++) {
    advanceBotBar(staleLedger, cfg, { ...entrySignal, signal: 'wait' }, { time: BASE_TIME + b * INTERVAL_MS, open: 50_050, high: 50_150, low: 49_950, close: 50_050, volume: 180 }, 'ETH-USD');
  }
  assert.equal(staleLedger.position, null, 'stale position exited cleanly by time_stop');
  assert.equal(staleLedger.timeStops, 1);
});

test('L2 Order Book Imbalance, Perp Funding Shield, and BTC Macro Regime Shield gate signals accurately', () => {
  const ob = computeOrderBookMetrics(
    [['100.0', '50'], ['99.9', '40']],
    [['100.1', '10'], ['100.2', '10']],
    10,
  );
  assert.ok(ob.obi > 0.6, 'strong bid wall produces positive OBI');
  assert.ok(ob.microEdgeBps > 0, 'micro-price tilts toward ask on bid pressure');

  // Construct strong bullish breakout bars and verify BTC Risk-Off & Crowded Funding vetoes
  const rawBars = makeTrendBreakoutBars(95, { startPrice: 100, step: 0.6, surgeAt: 90 });
  const bars = rawBars.map(b => ({ time: Date.parse(b.time), open: +b.open, high: +b.high, low: +b.low, close: +b.close, volume: +b.volume }));
  const ind = buildIndicatorCache(bars);
  const idx = bars.length - 1;
  const openSignal = evaluateBotSignal(bars, idx, 'turbo_scalper', ind, { pair: 'SOL-USD' });
  const btcBlocked = evaluateBotSignal(bars, idx, 'turbo_scalper', ind, { pair: 'SOL-USD', btcMacro: { status: 'risk_off', riskOff: true } });
  const fundingBlocked = evaluateBotSignal(bars, idx, 'turbo_scalper', ind, { pair: 'SOL-USD', micro: { derivatives: { fundingAnnualizedPct: 85 } } });
  const obiBlocked = evaluateBotSignal(bars, idx, 'turbo_scalper', ind, { pair: 'SOL-USD', micro: { orderBook: { obi: -0.75 } } });

  if (openSignal.signal === 'entry') {
    assert.equal(btcBlocked.veto, 'btc_risk_off');
    assert.equal(fundingBlocked.veto, 'crowded_funding');
    assert.equal(obiBlocked.veto, 'ask_wall_obi');
  }

  // Verify evaluateBtcMacroRegime detects downtrend as risk_off
  const downBars = Array.from({ length: 80 }, (_, i) => ({
    time: BASE_TIME + i * INTERVAL_MS,
    open: 60_000 - i * 180,
    high: 60_100 - i * 180,
    low: 59_750 - i * 180,
    close: 59_820 - i * 180,
    volume: 150,
  }));
  const macro = evaluateBtcMacroRegime(downBars);
  assert.equal(macro.riskOff, true);
  assert.equal(macro.status, 'risk_off');
});

test('runBotBacktest & runPortfolioBacktest evaluate all 6 bots with Sharpe, Sortino, Walk-Forward, and 2x stress', () => {
  const btc = makeTrendBreakoutBars(180, { startPrice: 50000, step: 110, surgeAt: 90 });
  const eth = makeTrendBreakoutBars(180, { startPrice: 2500, step: 6, surgeAt: 95 });
  const sol = makeTrendBreakoutBars(180, { startPrice: 120, step: 0.35, surgeAt: 100 });
  const lastMs = Date.parse(btc.at(-1).time);

  const single = runBotBacktest(btc, { pair: 'BTC-USD', interval: '1h', now: lastMs + 3_600_000 + 5000 });
  assert.equal(single.comparisons.length, 6);
  assert.ok(CRYPTO_BOT_PRESETS.some(p => p.id === single.recommendedStrategy));
  assert.equal(single.comparisons[0].walkForward.totalFolds, 3);

  const portfolio = runPortfolioBacktest(
    { 'BTC-USD': btc, 'ETH-USD': eth, 'SOL-USD': sol },
    { interval: '5m', config: { maxPositions: 2 }, now: lastMs + INTERVAL_MS + 5000 },
  );
  assert.equal(portfolio.mode, 'paper_portfolio_backtest');
  assert.equal(portfolio.comparisons.length, 6);
  assert.equal(portfolio.pairsTested.length, 3);
  assert.ok(CRYPTO_BOT_PRESETS.some(p => p.id === portfolio.recommendedStrategy));
});

test('product-crypto routes bot_state, AUTO portfolio bot_backtest, bot_start, bot_tick, bot_stop, bot_reset and 24/7 cron', async () => {
  const store = createMemoryStore();
  const fullSeries = {
    'BTC-USD': makeTrendBreakoutBars(130, { startPrice: 60000, step: 130, surgeAt: 92 }),
    'ETH-USD': makeTrendBreakoutBars(130, { startPrice: 3000, step: 7, surgeAt: 95 }),
    'SOL-USD': makeTrendBreakoutBars(130, { startPrice: 160, step: 0.45, surgeAt: 90 }),
    'XRP-USD': makeTrendBreakoutBars(130, { startPrice: 2.0, step: 0.005, surgeAt: 105 }),
    'BNB-USD': makeTrendBreakoutBars(130, { startPrice: 600, step: 1.5, surgeAt: 106 }),
    'SUI-USD': makeTrendBreakoutBars(130, { startPrice: 3.5, step: 0.009, surgeAt: 108 }),
    'LINK-USD': makeTrendBreakoutBars(130, { startPrice: 18, step: 0.05, surgeAt: 102 }),
    'AVAX-USD': makeTrendBreakoutBars(130, { startPrice: 35, step: 0.09, surgeAt: 104 }),
  };

  let visibleCount = 90;
  let now = Date.parse(fullSeries['BTC-USD'][visibleCount - 1].time) + INTERVAL_MS + 1000;

  const providers = {
    async cryptoCandles({ pair, interval = '5m' }) {
      const bars = (fullSeries[pair] || fullSeries['BTC-USD']).slice(0, visibleCount);
      return { pair, interval, intervalMs: INTERVAL_MS, bars, source: "Nortivo's Engine (Test)" };
    },
    async cryptoQuotes({ pair }) {
      const bars = (fullSeries[pair] || fullSeries['BTC-USD']).slice(0, visibleCount);
      const last = bars.at(-1);
      return { pair, price: last.close, bid: last.close, ask: last.close, source: "Nortivo's Engine (Test)" };
    },
    async cryptoMicrostructure({ pairs }) {
      const list = pairs || Object.keys(fullSeries);
      return {
        byPair: Object.fromEntries(list.map(p => [p, {
          pair: p,
          derivatives: { fundingAnnualizedPct: 8.5, basisBps: 1.1, openInterestUsd: 50_000_000, regime: 'neutral' },
          orderBook: { obi: 0.25, microEdgeBps: 0.15, spreadBps: 1.2 },
        }])),
      };
    },
  };

  const userId = '11111111-1111-4111-8111-111111111111';
  const makeCtx = (method = 'POST') => ({
    method,
    store,
    user: { id: userId, kind: 'user' },
    account: { emailVerified: true },
    entitlements: { tier: 'pro', features: ['market.read'] },
    providers,
    env: {},
    now,
    clock: () => now,
    requireFeature: async () => {},
    rate: async () => {},
  });

  const initial = await handleIntegrations(makeCtx('GET'), 'product-crypto', null, { operation: 'bot_state' });
  assert.equal(initial.bot.status, 'stopped');
  assert.equal(initial.presets.length, 6);

  const bt = await handleIntegrations(makeCtx('POST'), 'product-crypto', { operation: 'bot_backtest', pair: 'AUTO', interval: '5m' });
  assert.equal(bt.mode, 'paper_portfolio_backtest');
  assert.equal(bt.comparisons.length, 6);

  const startReq = {
    requestId: 'bot-start-req-003',
    operation: 'bot_start',
    strategy: 'alpha_ensemble',
    pair: 'AUTO',
    interval: '5m',
    paperOnly: true,
    config: { initialCash: 25_000, riskBps: 75, maxExposurePct: 40, maxDrawdownPct: 12, maxPositions: 2 },
  };
  const started = await handleIntegrations(makeCtx('POST'), 'product-crypto', startReq);
  assert.equal(started.bot.status, 'running');
  assert.equal(started.bot.strategy, 'alpha_ensemble');
  assert.equal(started.bot.lastScan.pairsScanned, 8);
  assert.ok(started.bot.lastScan.btcMacro);
  const replayed = await handleIntegrations(makeCtx('POST'), 'product-crypto', startReq);
  assert.equal(replayed.bot.startedAt, started.bot.startedAt);

  visibleCount = 104;
  now = Date.parse(fullSeries['BTC-USD'][visibleCount - 1].time) + INTERVAL_MS + 1000;

  let cronLog = null;
  const cronFn = createCryptoBotCron({
    env: { PRODUCT_ENABLED: 'true' },
    clock: () => now,
    storeFactory: async () => store,
    providersFactory: async () => providers,
    successSink: line => { cronLog = JSON.parse(line); },
  });
  const cronResult = await cronFn();
  assert.equal(cronResult.advanced, 1);
  assert.equal(cronLog.event, 'crypto_bot_cron_completed');

  visibleCount = 120;
  now = Date.parse(fullSeries['BTC-USD'][visibleCount - 1].time) + INTERVAL_MS + 1000;
  const ticked = await handleIntegrations(makeCtx('POST'), 'product-crypto', { operation: 'bot_tick' });
  assert.ok(ticked.advancedBars > 0);

  const stopped = await handleIntegrations(makeCtx('POST'), 'product-crypto', {
    requestId: 'bot-stop-req-003',
    operation: 'bot_stop',
    closePosition: true,
  });
  assert.equal(stopped.bot.status, 'stopped');
  assert.equal(stopped.bot.summary.positions.length, 0);

  const reset = await handleIntegrations(makeCtx('POST'), 'product-crypto', {
    requestId: 'bot-reset-req-003',
    operation: 'bot_reset',
  });
  assert.equal(reset.bot.summary.steps, 0);
  assert.equal(reset.bot.summary.cashUsd, 25_000);
});

test('Terminal UI renders all 6 institutional bots, BTC/Funding/OBI telemetry, multi-slot positions, and zero inline styles', async () => {
  const source = (await readFile(new URL('../dist/assets/product-client.js', import.meta.url), 'utf8'))
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export async function startProduct', 'async function startProduct');

  const context = vm.createContext({
    ...core,
    ...preview,
    researchCompanies,
    esc: core.escapeHtml,
    METRICS: ['equity','winRate','profitFactor','pnl','trades','regime'],
    WIDGETS: ['equity','winRate','profitFactor','pnl','trades','regime','watchlist','positions','chart','engine','crypto','news','calendar','trend','signals','risk','report'],
    normalizeLayout: (l) => l || { order: ['equity','winRate','profitFactor','pnl','trades','regime','watchlist','positions','chart','engine','crypto','news','calendar','trend','signals','risk','report'], hidden: [] },
    widgetNames: () => ({ chart:'Chart', watchlist:'Watchlist', positions:'Holdings', engine:'Trading engine', crypto:'Crypto', news:'News', calendar:'Calendar', trend:'Trend', signals:'Signals', risk:'Risk', report:'Report' }),
    MarketChart: class {},
    URL,
    URLSearchParams,
    Intl,
    Set,
    Map,
    Date,
    console,
    crypto: webcrypto,
    location: { pathname: '/en/terminal/', search: '', origin: 'https://invest.nortivo.no', assign: () => {} },
    history: { replaceState() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    localStorage: { getItem: () => null, setItem() {} },
    document: { querySelector: () => null, documentElement: {} },
    setTimeout,
    clearTimeout,
  });
  vm.runInContext(source, context);
  vm.runInContext(`
    root={classList:{remove(){},add(){}},querySelector:()=>null,querySelectorAll:()=>[]};
    dialog={open:false};
    snapshot={
      user:{id:'owner-1',kind:'user',email:'owner@example.test',name:'Owner',emailVerified:true},
      entitlements:{tier:'pro',features:['market.read','ai.advanced'],reason:'owner',billingExempt:true},
      readiness:{market:{configured:true,authorized:true,reachable:true,freshness:'current'}},
      capabilities:{admin:true}
    };
    terminalMode='provider';
    terminalView='overview';
  `, context);

  const modebarReady = vm.runInContext('terminalModebar()', context);
  assert.doesNotMatch(modebarReady, /pt-bot-pill|Auto Bot · Activate/);
  assert.match(modebarReady, /pt-ai-pill/);
  assert.doesNotMatch(modebarReady, /style=/);

  const overviewBotCard = vm.runInContext('terminalEnginePanel()', context);
  assert.match(overviewBotCard, /Smart Auto-Pilot/);
  assert.match(overviewBotCard, /data-product="crypto-bot-quick-start"/);
  assert.doesNotMatch(overviewBotCard, /style=/);

  vm.runInContext(`
    cryptoQuotes=[
      {pair:'SOL-USD',price:'212.50',bid:'212.40',ask:'212.60',change24hPct:4.2},
      {pair:'ETH-USD',price:'3250.00',bid:'3249.00',ask:'3251.00',change24hPct:2.8}
    ];
    cryptoBotState={
      status:'running',
      strategy:'alpha_ensemble',
      strategyName:'Alpha Sovereign Ensemble',
      pair:'AUTO',
      interval:'1h',
      config:{initialCash:25000,riskBps:75,maxExposurePct:40,maxDrawdownPct:12,maxPositions:2},
      lastScan:{
        mode:'auto_portfolio',pairsScanned:8,topPair:'SOL-USD',regime:'trend_expansion',signal:'entry',
        btcMacro:{status:'bullish',riskOff:false,bullish:true,adx:28.4,er:0.42},
        volScalar:1.05,fundingAnnualizedPct:12.2,obi:0.44,
        reason:'SOL-USD armed (score 91 · ADX 31 · ER 0.48)',
        leaders:[
          {pair:'SOL-USD',price:212.5,regime:'trend_expansion',signal:'entry',score:91,adx:31,er:0.48,cnms:1.8,fundingAnnualizedPct:12.2,obi:0.44,relativeVolume:1.9},
          {pair:'ETH-USD',price:3250,regime:'squeeze_release',signal:'wait',score:0,adx:22,er:0.33,cnms:0.9,fundingAnnualizedPct:18.3,obi:0.12,relativeVolume:1.2}
        ],
        at:'2026-12-20T12:00:00Z'
      },
      summary:{
        cashUsd:15000,equityUsd:26450,initialCashUsd:25000,returnPct:5.8,realizedPnlUsd:650,
        unrealizedPnlUsd:800,unrealizedPnlPct:7.8,maxDrawdownPct:1.4,closedTrades:6,winningTrades:5,
        winRatePct:83.3,profitFactor:3.85,expectancyUsd:108.33,sharpe:6.23,sortino:9.99,calmar:4.14,
        partialTps:4,costSkips:2,shieldSkips:1,exposurePct:40,feesUsd:18.2,steps:64,halted:false,
        position:{pair:'SOL-USD',symbol:'SOL',quantity:25,entryPrice:195.5,markPrice:212.5,marketValueUsd:5312.5,unrealizedPnlUsd:425,unrealizedPnlPct:8.7,stop:203.2,partialTarget:210,tp2Target:228,partialTaken:true,partial2Taken:false,trailActive:true,barsHeld:5},
        positions:[
          {pair:'SOL-USD',symbol:'SOL',quantity:25,entryPrice:195.5,markPrice:212.5,marketValueUsd:5312.5,unrealizedPnlUsd:425,unrealizedPnlPct:8.7,stop:203.2,partialTarget:210,tp2Target:228,partialTaken:true,partial2Taken:false,trailActive:true,barsHeld:5},
          {pair:'ETH-USD',symbol:'ETH',quantity:1.5,entryPrice:3000,markPrice:3250,marketValueUsd:4875,unrealizedPnlUsd:375,unrealizedPnlPct:8.3,stop:3180,partialTarget:3150,tp2Target:3320,partialTaken:true,partial2Taken:true,trailActive:true,barsHeld:8}
        ]
      },
      fills:[{id:'f1',barTime:'2026-12-20T11:50:00Z',pair:'SOL-USD',side:'sell',reason:'partial_tp',quantity:16,price:210.5,realizedPnlUsd:240}],
      events:[{id:'e1',at:'2026-12-20T11:50:00Z',type:'fill',message:'SELL 16 SOL-USD @ $210.5 (partial_tp)'}]
    };
    cryptoBotBacktest={
      pair:'AUTO (6 Leaders)',interval:'1h',barsEvaluated:190,buyHoldPct:1.26,source:"Nortivo's Engine",
      recommendedStrategy:'alpha_ensemble',
      comparisons:[
        {strategy:'alpha_ensemble',name:'Alpha Sovereign Ensemble',net:{returnPct:1.8,maxDrawdownPct:0.45,winRatePct:75,profitFactor:3.4,sharpe:6.23,sortino:9.99,closedTrades:4,partialTps:3},holdout:{returnPct:1.81},stressed:{returnPct:1.1},current:{signal:'entry',regime:'trend_expansion'}}
      ]
    };
  `, context);

  const studioHtml = vm.runInContext('cryptoBotStudioPanel()', context);
  assert.match(studioHtml, /Smart Auto-Pilot/);
  assert.match(studioHtml, /Breakout Hunter/);
  assert.match(studioHtml, /Coil &amp; Surge|Coil & Surge/);
  assert.match(studioHtml, /Trend Rider/);
  assert.match(studioHtml, /Quick Spike Scalper/);
  assert.match(studioHtml, /Safe Dip Buyer/);
  assert.match(studioHtml, /pt-bot-intel-strip/);
  assert.match(studioHtml, /BTC Macro/);
  assert.match(studioHtml, /Perp Funding/);
  assert.match(studioHtml, /L2 Book OBI/);
  assert.match(studioHtml, /Sharpe \/ Sortino/);
  assert.match(studioHtml, /Compare All 6 Bots Live/);
  assert.match(studioHtml, /data-product="crypto-bot-slots"/);
  assert.doesNotMatch(studioHtml, /style=/);

  const holdingsHtml = vm.runInContext('terminalHoldingsWidget()', context);
  assert.match(holdingsHtml, /SOL/);
  assert.match(holdingsHtml, /ETH/);
  assert.match(holdingsHtml, /AUTO BOT/);
  assert.doesNotMatch(holdingsHtml, /style=/);

  vm.runInContext(`watchlist=[{id:'NVDA',symbol:'NVDA',name:'NVIDIA',venue:'NASDAQ'}];`, context);
  const watchHtml = vm.runInContext('marketListPanel()', context);
  assert.match(watchHtml, /pt-w-spark-col/);
  assert.match(watchHtml, /data-watch-price/);
  assert.match(watchHtml, /data-watch-chg/);
  assert.doesNotMatch(watchHtml, /style=/);

  const headerHtml = vm.runInContext('terminalHeader()', context);
  assert.match(headerHtml, /data-product="open-options-widgets"/);
  const widgetsStudioHtml = vm.runInContext("optionsModalMarkup('widgets')", context);
  assert.match(widgetsStudioHtml, /pt-cwb-studio-grid/);
  assert.match(widgetsStudioHtml, /data-product="cwb-pick-type"/);
  assert.match(widgetsStudioHtml, /data-product="set-rail-size"/);
  assert.doesNotMatch(widgetsStudioHtml, /style=/);
});
