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
  initialBotLedger,
  evaluateBotSignal,
  screenBotSignal,
  advanceBotBar,
  summarizeBotLedger,
  runBotBacktest,
  tickAllCryptoBots,
} from '../netlify/product/crypto-bot.mjs';
import { handleIntegrations } from '../netlify/product/providers.mjs';
import { createCryptoBotCron } from '../netlify/functions/crypto-bot-cron.mjs';
import * as core from '../dist/assets/product-core.js';
import * as preview from '../dist/assets/invest/workspace-preview.mjs';
import { researchCompanies } from '../dist/assets/invest/research-directory.mjs';

const INTERVAL_MS = 300_000;
const BASE_TIME = Date.UTC(2026, 11, 18, 0, 0, 0);

function makeTrendBreakoutBars(count = 140, { startPrice = 50000, step = 35, surgeAt = 72 } = {}) {
  const bars = [];
  let price = startPrice;
  for (let i = 0; i < count; i++) {
    const t = BASE_TIME + i * INTERVAL_MS;
    let delta = step;
    let vol = 100;
    if (i >= surgeAt && i < surgeAt + 3) {
      delta = step * 8;
      vol = 310;
    } else if (i >= surgeAt + 3 && i < surgeAt + 14) {
      delta = step * 6;
      vol = 210;
    } else if (i >= surgeAt + 14 && i < surgeAt + 20) {
      delta = -step * 5;
      vol = 150;
    } else if (i % 7 === 0) {
      delta = -step * 1.4;
      vol = 115;
    }
    const open = price;
    const close = Math.max(10, price + delta);
    const high = Math.max(open, close) + Math.abs(step) * 2.2;
    const low = Math.max(1, Math.min(open, close) - Math.abs(step) * 1.6);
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
        if ((cur?.version ?? null) !== c.expectedVersion) {
          return { status: 'conflict' };
        }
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

test('crypto-bot exports 4 empirically grounded presets, 50% split partial-TP + break-even trailing runner', () => {
  assert.equal(CRYPTO_BOT_PRESETS.length, 4);
  assert.deepEqual(CRYPTO_BOT_PRESETS.map(p => p.id), [
    'confirmed_leader',
    'volume_momentum',
    'turbo_scalper',
    'range_rebound',
  ]);
  assert.deepEqual(BOT_INTERVALS, ['5m', '15m', '1h']);
  assert.equal(AUTO_SCAN_PAIRS.length, 6);

  // Verify 50% split take-profit -> break-even ratchet -> trailing runner stop
  const cfg = botConfig({ initialCash: 25_000, feeBps: 10, slippageBps: 5, riskBps: 100, maxExposurePct: 40, maxDrawdownPct: 12 });
  const ledger = initialBotLedger(cfg);
  const entrySignal = {
    strategy: 'confirmed_leader',
    signal: 'entry',
    exit: false,
    atr: 500,
    close: 50_000,
    mean: 50_000,
    upperMidTarget: 52_000,
    swingLow: 49_400,
    reason: '2-bar confirmed channel breakout',
  };

  // Bar 1: Enter at 50,000 open -> initial stop ~ 50,000 - 1.9*500 = 49,050, partial target ~ 50,000 + 2.0*(~975) = ~51,950
  const entryFills = advanceBotBar(
    ledger,
    cfg,
    entrySignal,
    { time: BASE_TIME, open: 50_000, high: 50_600, low: 49_700, close: 50_500, volume: 200 },
    'BTC-USD',
  );
  assert.equal(entryFills.length, 1);
  assert.equal(entryFills[0].side, 'buy');
  assert.equal(entryFills[0].reason, 'entry');
  assert.ok(ledger.position);
  assert.equal(ledger.position.partialTaken, false);
  const initialQty = ledger.position.qty;
  const partialTarget = ledger.position.partialTarget;

  // Bar 2: Price surges past +2.0R partialTarget -> locks 50% (partial_tp) and ratchets stop >= entryPrice!
  const tpFills = advanceBotBar(
    ledger,
    cfg,
    { ...entrySignal, signal: 'wait' },
    { time: BASE_TIME + INTERVAL_MS, open: 50_500, high: partialTarget + 400, low: 50_400, close: partialTarget + 300, volume: 220 },
    'BTC-USD',
  );
  assert.equal(tpFills.length, 1);
  assert.equal(tpFills[0].side, 'sell');
  assert.equal(tpFills[0].reason, 'partial_tp');
  assert.equal(ledger.partialTps, 1);
  assert.ok(ledger.position);
  assert.equal(ledger.position.partialTaken, true);
  assert.equal(ledger.position.trailActive, true);
  assert.ok(ledger.position.qty < initialQty * 0.51 && ledger.position.qty > initialQty * 0.49);
  assert.ok(ledger.position.stop > ledger.position.entryPrice, 'stop ratchets above entry to fee-aware break-even');

  // Bar 3: Pullback hits trailing stop -> closes remaining 50% runner at a net profit!
  const stopPx = ledger.position.stop;
  const exitFills = advanceBotBar(
    ledger,
    cfg,
    { ...entrySignal, signal: 'wait' },
    { time: BASE_TIME + 2 * INTERVAL_MS, open: stopPx + 200, high: stopPx + 300, low: stopPx - 100, close: stopPx - 50, volume: 180 },
    'BTC-USD',
  );
  assert.equal(exitFills.length, 1);
  assert.equal(exitFills[0].reason, 'trailing_stop');
  assert.equal(ledger.position, null);
  assert.equal(ledger.closedTrades, 1);
  assert.equal(ledger.winningTrades, 1);
  assert.equal(ledger.cooldown, 3);
  const summary = summarizeBotLedger(ledger, cfg);
  assert.ok(summary.returnPct > 0);
  assert.equal(summary.partialTps, 1);
  assert.equal(summary.winRatePct, 100);
});

test('runBotBacktest evaluates all 4 bots with holdout, 2x stress, and recommends a winner', () => {
  const bars = makeTrendBreakoutBars(180);
  const lastMs = Date.parse(bars.at(-1).time);
  const bt = runBotBacktest(bars, {
    pair: 'BTC-USD',
    interval: '5m',
    now: lastMs + INTERVAL_MS + 5000,
  });
  assert.equal(bt.mode, 'paper_backtest');
  assert.equal(bt.executionEligible, false);
  assert.equal(bt.comparisons.length, 4);
  assert.ok(CRYPTO_BOT_PRESETS.some(p => p.id === bt.recommendedStrategy));
  for (const row of bt.comparisons) {
    assert.ok(typeof row.net.returnPct === 'number');
    assert.ok(typeof row.holdout.returnPct === 'number');
    assert.ok(typeof row.stressed.returnPct === 'number');
    assert.ok(typeof row.current.signal === 'string');
  }
});

test('product-crypto routes bot_state, bot_backtest, bot_start, bot_tick (AUTO Top-6), bot_stop, bot_reset and 24/7 cron', async () => {
  const store = createMemoryStore();
  const fullSeries = {
    'BTC-USD': makeTrendBreakoutBars(120, { startPrice: 60000, step: 25, surgeAt: 92 }),
    'ETH-USD': makeTrendBreakoutBars(120, { startPrice: 3000, step: 2, surgeAt: 95 }),
    'SOL-USD': makeTrendBreakoutBars(120, { startPrice: 160, step: 0.4, surgeAt: 90 }),
    'XRP-USD': makeTrendBreakoutBars(120, { startPrice: 2.0, step: 0.002, surgeAt: 105 }),
    'BNB-USD': makeTrendBreakoutBars(120, { startPrice: 600, step: 0.4, surgeAt: 106 }),
    'SUI-USD': makeTrendBreakoutBars(120, { startPrice: 3.5, step: 0.003, surgeAt: 108 }),
  };

  let visibleCount = 85;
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

  // 1. Initial bot_state is stopped & ready
  const initial = await handleIntegrations(makeCtx('GET'), 'product-crypto', null, { operation: 'bot_state' });
  assert.equal(initial.bot.status, 'stopped');
  assert.equal(initial.presets.length, 4);

  // 2. Live 4-bot backtest via product-crypto
  const bt = await handleIntegrations(makeCtx('POST'), 'product-crypto', { operation: 'bot_backtest', pair: 'AUTO', interval: '5m' });
  assert.equal(bt.pair, 'BTC-USD');
  assert.equal(bt.comparisons.length, 4);

  // 3. Activate AUTO Top-6 bot (idempotent)
  const startReq = {
    requestId: 'bot-start-req-001',
    operation: 'bot_start',
    strategy: 'confirmed_leader',
    pair: 'AUTO',
    interval: '5m',
    paperOnly: true,
    config: { initialCash: 25_000, riskBps: 75, maxExposurePct: 35, maxDrawdownPct: 12 },
  };
  const started = await handleIntegrations(makeCtx('POST'), 'product-crypto', startReq);
  assert.equal(started.bot.status, 'running');
  assert.equal(started.bot.pair, 'AUTO');
  assert.equal(started.bot.lastScan.pairsScanned, 6);
  const replayed = await handleIntegrations(makeCtx('POST'), 'product-crypto', startReq);
  assert.equal(replayed.bot.startedAt, started.bot.startedAt);

  // 4. Advance market clock by 12 closed candles and run 24/7 Netlify scheduled cron!
  visibleCount = 97;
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
  assert.equal(cronResult.scanned, 1);
  assert.equal(cronResult.due, 1);
  assert.equal(cronResult.advanced, 1);
  assert.equal(cronLog.event, 'crypto_bot_cron_completed');

  // Verify bot advanced via cron and can also tick manually on further bars
  visibleCount = 115;
  now = Date.parse(fullSeries['BTC-USD'][visibleCount - 1].time) + INTERVAL_MS + 1000;
  const ticked = await handleIntegrations(makeCtx('POST'), 'product-crypto', { operation: 'bot_tick' });
  assert.ok(ticked.advancedBars > 0);
  assert.ok(ticked.bot.summary.steps >= 12);

  // 5. Stop bot (closing open position if any) and reset cleanly
  const stopped = await handleIntegrations(makeCtx('POST'), 'product-crypto', {
    requestId: 'bot-stop-req-001',
    operation: 'bot_stop',
    closePosition: true,
  });
  assert.equal(stopped.bot.status, 'stopped');
  assert.equal(stopped.bot.summary.position, null);

  const reset = await handleIntegrations(makeCtx('POST'), 'product-crypto', {
    requestId: 'bot-reset-req-001',
    operation: 'bot_reset',
  });
  assert.equal(reset.bot.summary.steps, 0);
  assert.equal(reset.bot.summary.cashUsd, 25_000);
});

test('Terminal UI surfaces prominent Auto Crypto Bot across modebar, sidebar, Overview, Bot Studio, and Holdings with zero inline styles', async () => {
  const source = (await readFile(new URL('../dist/assets/product-client.js', import.meta.url), 'utf8'))
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export async function startProduct', 'async function startProduct');

  const context = vm.createContext({
    ...core,
    ...preview,
    researchCompanies,
    esc: core.escapeHtml,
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

  // 1. Stopped / Ready state: clear activation buttons in modebar, sidebar, Overview engine card
  const modebarReady = vm.runInContext('terminalModebar()', context);
  assert.match(modebarReady, /pt-bot-pill/);
  assert.match(modebarReady, /Auto Bot · Activate/);
  assert.doesNotMatch(modebarReady, /style=/);

  const sidebarReady = vm.runInContext('terminalSidebar()', context);
  assert.match(sidebarReady, /pt-nav-bot-badge/);
  assert.match(sidebarReady, /24\/7/);

  const overviewBotCard = vm.runInContext('terminalEnginePanel()', context);
  assert.match(overviewBotCard, /Auto Crypto Bot/);
  assert.match(overviewBotCard, /data-product="crypto-bot-quick-start"/);
  assert.match(overviewBotCard, /Activate Auto Bot/);
  assert.doesNotMatch(overviewBotCard, /style=/);

  // 2. Running state with open position + Top-6 scanner + 4-bot backtest
  vm.runInContext(`
    cryptoQuotes=[{pair:'SOL-USD',price:'212.50',bid:'212.40',ask:'212.60',change24hPct:4.2}];
    cryptoBotState={
      status:'running',
      strategy:'confirmed_leader',
      strategyName:'Confirmed Leader',
      pair:'AUTO',
      interval:'5m',
      config:{initialCash:25000,riskBps:75,maxExposurePct:35,maxDrawdownPct:12},
      lastScan:{
        mode:'auto_top6',pairsScanned:6,topPair:'SOL-USD',regime:'rising',signal:'entry',
        reason:'SOL-USD armed (score 88) — managing open runner',
        leaders:[
          {pair:'SOL-USD',price:212.5,regime:'rising',signal:'entry',score:88,rsi:62,relativeVolume:1.8},
          {pair:'BTC-USD',price:94200,regime:'rising',signal:'wait',score:0,rsi:58,relativeVolume:1.1}
        ],
        at:'2026-12-20T12:00:00Z'
      },
      summary:{
        cashUsd:18000,equityUsd:26120,initialCashUsd:25000,returnPct:4.48,realizedPnlUsd:520,
        unrealizedPnlUsd:600,unrealizedPnlPct:8.57,maxDrawdownPct:1.9,closedTrades:4,winningTrades:3,
        winRatePct:75,profitFactor:2.85,partialTps:2,costSkips:1,feesUsd:14.2,steps:48,halted:false,
        position:{pair:'SOL-USD',symbol:'SOL',quantity:35.8,entryPrice:195.5,markPrice:212.5,marketValueUsd:7607.5,unrealizedPnlUsd:600,unrealizedPnlPct:8.57,stop:199.2,partialTarget:218,partialTaken:true,trailActive:true}
      },
      fills:[{id:'f1',barTime:'2026-12-20T11:50:00Z',pair:'SOL-USD',side:'sell',reason:'partial_tp',quantity:17.9,price:210.5,realizedPnlUsd:268.5}],
      events:[{id:'e1',at:'2026-12-20T11:50:00Z',type:'fill',message:'SELL 17.9 SOL-USD @ $210.5 (partial_tp)'}]
    };
    cryptoBotBacktest={
      pair:'BTC-USD',interval:'5m',barsEvaluated:195,buyHoldPct:1.8,source:"Nortivo's Engine",
      recommendedStrategy:'confirmed_leader',
      comparisons:[
        {strategy:'confirmed_leader',name:'Confirmed Leader',net:{returnPct:3.9,maxDrawdownPct:1.4,winRatePct:66.7,profitFactor:2.4,closedTrades:6,partialTps:4},holdout:{returnPct:1.5},stressed:{returnPct:3.1},current:{signal:'entry',regime:'rising'}}
      ]
    };
  `, context);

  const modebarLive = vm.runInContext('terminalModebar()', context);
  assert.match(modebarLive, /pt-bot-pill is-running/);
  assert.match(modebarLive, /Auto Bot · ON \+4\.48%/);

  const studioHtml = vm.runInContext('cryptoBotStudioPanel()', context);
  assert.match(studioHtml, /RUNNING 24\/7/);
  assert.match(studioHtml, /Confirmed Leader/);
  assert.match(studioHtml, /Momentum Runner/);
  assert.match(studioHtml, /Turbo Volume Scalper/);
  assert.match(studioHtml, /Disciplined Range Rebound/);
  assert.match(studioHtml, /pt-bot-pos-bar/);
  assert.match(studioHtml, /pt-bot-scanner/);
  assert.match(studioHtml, /pt-bot-backtest-out/);
  assert.match(studioHtml, /data-product="crypto-bot-stop"/);
  assert.doesNotMatch(studioHtml, /style=/);

  const holdingsHtml = vm.runInContext('terminalHoldingsWidget()', context);
  assert.match(holdingsHtml, /AUTO BOT/);
  assert.match(holdingsHtml, /SOL/);
  assert.match(holdingsHtml, /Manage Bot/);
  assert.doesNotMatch(holdingsHtml, /style=/);

  // 3. Sample mode preserves read-only sample Trading engine card
  vm.runInContext(`terminalMode='sample';`, context);
  const sampleEngine = vm.runInContext('terminalEnginePanel()', context);
  assert.match(sampleEngine, /Trading engine/);
  assert.match(sampleEngine, /Read-only sample/);
});
