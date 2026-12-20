import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import * as core from '../dist/assets/product-core.js';
import * as preview from '../dist/assets/invest/workspace-preview.mjs';
import { researchCompanies } from '../dist/assets/invest/research-directory.mjs';
import { WIDGETS, METRICS, widgetNames, normalizeLayout } from '../dist/terminal/widget-layout.mjs';

const source = (await readFile(new URL('../dist/assets/product-client.js', import.meta.url), 'utf8'))
  .replace(/^import .*;\r?\n/gm, '')
  .replace('export async function startProduct', 'async function startProduct');

function harness({ owner = true, locale = 'en', billing = { status: 'none' }, usage = {}, ready = true } = {}) {
  const form = {
    elements: { tier: { value: 'pro', options: [{ value: 'portfolio' }, { value: 'pro' }] }, interval: { value: 'month' } },
    querySelector: () => ({}), addEventListener() {},
  };
  const nodes = new Map([['#billing-plan-form', form], ['#billing-readiness-note', {}], ['#billing-plan-disclosure', {}]]);
  const context = vm.createContext({ ...core, ...preview, researchCompanies, WIDGETS, METRICS, widgetNames, normalizeLayout, esc: core.escapeHtml, MarketChart: class {}, URL, URLSearchParams, Intl, Set, Map, Date,
    console, crypto: webcrypto,
    location: { pathname: `/${locale}/portfolio/`, search: '', origin: 'https://invest.nortivo.no', assign: () => {} },
    history: { replaceState() {} },
    sessionStorage: { getItem: () => null, setItem() {} },
    document: { querySelector: selector => nodes.get(selector) || null, documentElement: {} },
    setTimeout, clearTimeout,
  });
  vm.runInContext(source, context);
  vm.runInContext(`root={classList:{remove(){},add(){}},querySelector:()=>null};dialog={open:false};
    shell=html=>{globalThis.markup=html;};destroyChart=()=>{};footer=()=>'';
    bindForm=selector=>{globalThis.boundForms=(globalThis.boundForms||[]).concat(selector);};`, context);
  const snapshot = {
    user: { id: 'owner-ui-fixture', kind: 'user', email: 'fixture@example.test', name: 'Fixture', emailVerified: true },
    entitlements: { tier: 'pro', features: ['portfolio.write', 'market.read', 'ai.basic', 'ai.advanced'],
      ...(owner ? { reason: 'owner', billingExempt: true, unlimited: true } : { reason: 'paid' }) },
    billing,
    ai: { remainingRequests: null, requestLimit: null, remainingTokens: null, tokenLimit: null, resetAt: null, unlimited: owner, ...usage },
    readiness: { ai: { configured: ready, permissionsReady: ready, reachable: ready, freshness: ready ? 'current' : 'unavailable' } },
    capabilities: { admin: owner },
  };
  context.fixtureSnapshot = snapshot;
  vm.runInContext('snapshot=fixtureSnapshot;catalog={ready:false,capabilities:{signupEnabled:true}};', context);
  return { context, run: code => vm.runInContext(code, context) };
}

test('owner billing view grants access without checkout, renewal claims or subscription forms', async () => {
  const h = harness();
  await h.run("accountPage('billing')");
  assert.match(h.context.markup, /Owner access/);
  assert.match(h.context.markup, /No subscription required/);
  assert.match(h.context.markup, /Unlimited owner requests/);
  assert.doesNotMatch(h.context.markup, /No active subscription|No paid access|billing-plan-form|secure checkout|Cancel at period end/);
  assert.equal(h.context.boundForms, undefined);
  assert.match(h.run('subscriptionNotice()'), /No Nortivo subscription is required/);
});

test('owner billing and AI copy supports Norwegian without advertising a paid subscription', async () => {
  const h = harness({ locale: 'nb' });
  await h.run("accountPage('billing')");
  assert.match(h.context.markup, /Eiertilgang/);
  assert.match(h.context.markup, /Du trenger ikke abonnement/);
  assert.match(h.run('aiPanel(true)'), /Eierforespørsler: Ubegrenset/);
  assert.doesNotMatch(h.run('aiPanel(true)'), /Forespørsler igjen|Infinity|null/);
});

test('existing Stripe records remain visible and manageable independently of owner access', async () => {
  const billing = { status: 'active', tier: 'portfolio', interval: 'year', customerId: 'cus_fixture', subscriptionId: 'sub_fixture',
    currentPeriodEnd: Date.parse('2027-11-18T12:00:00Z'), cancelAtPeriodEnd: true };
  const h = harness({ billing });
  await h.run("accountPage('billing')");
  assert.match(h.context.markup, /Existing billing/);
  assert.match(h.context.markup, /Nothing has been cancelled automatically/);
  assert.match(h.context.markup, /Nortivo Portfolio/);
  assert.match(h.context.markup, /Keep subscription/);
  assert.match(h.context.markup, /Invoices & payment method/);
  assert.doesNotMatch(h.context.markup, /billing-plan-form/);
  assert.equal(h.context.fixtureSnapshot.billing.subscriptionId, 'sub_fixture');
  assert.equal(h.context.fixtureSnapshot.billing.cancelAtPeriodEnd, true);
});

test('owner has no software AI request ceiling but provider availability still controls submission', () => {
  const healthy = harness();
  const html = healthy.run('aiPanel(true)');
  assert.match(html, /Owner requests: Unlimited/);
  assert.doesNotMatch(html.match(/<button type="submit"[^>]*>/)?.[0] || '', /disabled/);
  const unavailable = harness({ ready: false });
  assert.match(unavailable.run('aiPanel(true)').match(/<button type="submit"[^>]*>/)?.[0] || '', /disabled/);
  assert.match(unavailable.run('aiPanel(true)'), /Service unavailable/);
});

test('terminal research offers filed facts for an exact listing and excludes private quotes from AI', () => {
  const h = harness();
  h.run("selectedInstrument={id:'XNAS:AAPL:USD',symbol:'AAPL'};snapshot.readiness.market={privateOwnerUse:true};");
  const html = h.run('aiPanel(true)');
  assert.match(html, /value="filing">Filed annual results · AAPL/);
  assert.match(html, /value="education">General concepts/);
  assert.doesNotMatch(html, /value="quote"/);
  h.run("selectedInstrument.id='XNYS:AAPL:USD';");
  assert.doesNotMatch(h.run('aiPanel(true)'), /value="filing"/);
});

test('ordinary paid customers retain quota display and subscription management', async () => {
  const h = harness({ owner: false, billing: { status: 'active', tier: 'pro', interval: 'month', subscriptionId: 'sub_customer' },
    usage: { remainingRequests: 0, requestLimit: 200, resetAt: Date.parse('2026-12-01T00:00:00Z') } });
  await h.run("accountPage('billing')");
  assert.match(h.context.markup, /<h2>Nortivo Terminal Pro<\/h2>/);
  assert.match(h.context.markup, /<span class="p-status">Active<\/span>/);
  assert.match(h.context.markup, /billing-plan-form/);
  assert.match(h.run('aiPanel(true)'), /Remaining requests: 0 \/ 200/);
  assert.doesNotMatch(h.run('aiPanel(true)'), /Owner requests|Unlimited/);
});

test('an admin capability or email address alone never displays owner access', () => {
  const h = harness({ owner: false });
  h.run("snapshot.capabilities.admin=true;snapshot.user.email='owner@example.test';snapshot.ai.unlimited=true;");
  assert.equal(h.run('owner()'), false);
  assert.doesNotMatch(h.run('aiPanel(true)'), /Owner requests|Unlimited/);
  h.run("snapshot.entitlements.reason='owner';snapshot.entitlements.billingExempt=true;snapshot.user.emailVerified=false;");
  assert.equal(h.run('owner()'), false);
});

test('owner pricing opens its workspace and never starts checkout from a stale action', async () => {
  const h = harness();
  h.run('renderPricing()');
  assert.match(h.context.markup, /Owner access/);
  assert.match(h.context.markup, /data-product="workspace"/);
  assert.doesNotMatch(h.context.markup, /data-product="choose-plan"/);
  h.run("accountPage=async tab=>{globalThis.openedAccountTab=tab;};post=async()=>{throw new Error('Checkout must not run for an owner.');};");
  await h.run('checkout()');
  assert.equal(h.context.openedAccountTab, 'billing');
});

test('real chart shows escaped source coverage beside its original quote timestamp', () => {
  const h = harness();
  h.run(`resolution='1m';selectedInstrument={id:'XNAS:AAPL:USD',symbol:'AAPL',venue:'XNAS',currency:'USD',name:'Apple'};
    marketData={source:'Nortivo Data · Alpaca IEX (single venue)',quote:{symbol:'AAPL',price:'100',currency:'USD',asOf:'2026-11-18T19:17:00Z',freshness:'current',coverage:'IEX single venue <not consolidated>'},bars:[{time:'2026-11-18T19:16:00Z',open:'99',high:'101',low:'98',close:'100',volume:'10'}]};`);
  const html = h.run('productionChartPanel()');
  assert.match(html, /Nortivo Data · Alpaca IEX \(single venue\)/);
  assert.match(html, /IEX single venue &lt;not consolidated&gt;/);
  assert.match(html, /As of:/);
  assert.doesNotMatch(html, /<not consolidated>/);
});

test('chart panel offers the 1s/2s/5s live tick speed beside the timeframes for Pro provider data only', () => {
  const h = harness();
  h.run(`resolution='1m';snapshot={entitlements:{tier:'pro',features:[]}};terminalMode='provider';selectedInstrument={id:'XNAS:AAPL:USD',symbol:'AAPL',venue:'XNAS',currency:'USD',name:'Apple'};`);
  const html = h.run('productionChartPanel()');
  assert.match(html, /class="chart-tick-rate"/);
  for (const ms of [1000, 2000, 5000]) assert.match(html, new RegExp(`data-product="tick-rate"[^>]*data-rate="${ms}"`));
  h.run(`terminalMode='sample'`);
  assert.doesNotMatch(h.run('productionChartPanel()'), /chart-tick-rate/);
});

test('crypto overview widget and dedicated crypto desk render candlestick chart, tick selector, and paper spot trade form', () => {
  const h = harness();
  h.run(`snapshot={entitlements:{tier:'pro',features:[]}};terminalMode='provider';terminalView='crypto';
    cryptoQuotes=[{pair:'BTC-USD',price:'50000.00',bid:'49990.00',ask:'50010.00',spreadBps:4,change24hPct:2.4,venueCount:3,asOf:'2026-12-19T18:00:00Z'}];
    cryptoChartData={pair:'BTC-USD',interval:'5m',bars:[{time:'2026-12-19T17:55:00Z',open:'49900',high:'50100',low:'49850',close:'50000',volume:'15'}],quote:cryptoQuotes[0]};`);
  const widget = h.run('terminalCryptoWidget()');
  assert.match(widget, /pt-crypto-widget/);
  assert.match(widget, /BTC/);
  assert.match(widget, /data-product="crypto-select"/);
  const page = h.run('terminalPage()');
  assert.match(page, /pt-crypto-layout/);
  assert.match(page, /chart-surface/);
  assert.match(page, /chart-tick-rate/);
  assert.match(page, /data-product="crypto-timeframe"/);
  assert.match(page, /id="crypto-trade-form"/);
  assert.match(page, /<tr data-product="crypto-select" data-pair="BTC-USD"/);
  h.run(`watchlist=[{id:'XNAS:NVDA:USD',symbol:'NVDA',venue:'XNAS',currency:'USD',name:'NVIDIA Corporation'}];`);
  assert.match(h.run('marketListPanel()'), /<tr data-product="market-select" data-instrument="XNAS:NVDA:USD"/);
});

test('AI Adviser is prominent in sidebar/modebar and AI Research unblocks when configured but not yet probed', () => {
  const h = harness();
  h.run(`terminalMode='provider';snapshot.readiness.ai={provider:'OpenAI',model:'gpt-6-luna',configured:true,permissionsReady:true,authorized:true,reachable:null,freshness:'unavailable'};`);
  assert.match(h.run('terminalSidebar()'), /AI Stock Adviser/);
  const modebar = h.run('terminalModebar()');
  assert.match(modebar, /pt-ai-pill/);
  assert.match(modebar, /AI Adviser/);
  const aiHtml = h.run('aiPanel(true)');
  assert.match(aiHtml, /4,096 paths/);
  assert.doesNotMatch(aiHtml.match(/<button type="submit"[^>]*>/)?.[0] || '', /disabled/);
});

test('Axiom & Padre upgrades render telemetry strip, P1-P3 presets, Instant Trade dock, and bottom live ticker dock', async () => {
  const h = harness();
  h.run(`snapshot={entitlements:{tier:'pro',features:[]},readiness:{market:{configured:true,authorized:true,reachable:true,freshness:'current'}}};
    terminalMode='provider';terminalView='crypto';instantTradeOpen=true;activePreset='P2';
    cryptoQuotes=[
      {pair:'BTC-USD',price:'92000.00',bid:'91990.00',ask:'92010.00',spreadBps:2.1,change24hPct:3.2,venueCount:3,asOf:'2026-12-19T18:00:00Z'},
      {pair:'ETH-USD',price:'3400.00',bid:'3399.00',ask:'3401.00',spreadBps:3.0,change24hPct:1.8,venueCount:3,asOf:'2026-12-19T18:00:00Z'},
      {pair:'SOL-USD',price:'195.00',bid:'194.90',ask:'195.10',spreadBps:4.0,change24hPct:-0.9,venueCount:3,asOf:'2026-12-19T18:00:00Z'}
    ];
    cryptoSpotWallet={cashUsd:95000,startingCashUsd:100000,realizedPnlUsd:0,positions:[{pair:'BTC-USD',symbol:'BTC',quantity:0.06,avgCostUsd:85000}],fills:[]};
    cryptoChartData={pair:'BTC-USD',interval:'5m',bars:Array.from({length:30},(_,i)=>({time:new Date(1766160000000+i*300000).toISOString(),open:String(90000+i*50),high:String(90100+i*60),low:String(89900+i*40),close:String(90050+i*65),volume:String(120+i*5)})),quote:cryptoQuotes[0]};`);
  const page = h.run('terminalPage()');
  assert.match(page, /pt-chart-telemetry/);
  assert.match(page, /pt-pressure-svg/);
  assert.doesNotMatch(page, /style="width:/);
  assert.match(page, /91,550|91,840/);
  assert.match(page, /pt-preset-tabs/);
  assert.match(page, /data-preset="P1"/);
  assert.match(page, /data-preset="P2"/);
  assert.match(page, /data-preset="P3"/);
  assert.match(page, /pt-pos-strip/);
  assert.match(page, /pt-ticket-momentum/);
  assert.match(page, /\$2,500/);

  // Switch to sell side to confirm % sell grid + Sell Init.
  h.run(`cryptoSpotSide='sell';`);
  const sellTicket = h.run('cryptoTradePanel()');
  assert.match(sellTicket, /data-product="crypto-sell-pct"/);
  assert.match(sellTicket, /data-product="crypto-sell-init"/);
  assert.match(sellTicket, /Sell Init\./);

  // Instant Trade floating dock + quiet native footer + unified Holdings widget (stocks + crypto on Overview)
  const instant = h.run('instantTradeDock()');
  assert.match(instant, /pt-instant-dock/);
  assert.match(instant, /data-product="instant-buy"/);
  assert.match(instant, /data-product="instant-sell-pct"/);
  const footer = h.run('terminalBottomDock()');
  assert.match(footer, /pt-quiet-footer/);
  assert.doesNotMatch(footer, /data-dock-crypto|pt-bottom-dock/);
  assert.match(h.run('terminalHeader()'), /data-product="terminal-appearance"/);

  h.run(`terminalView='overview';brokerStatus={connections:[{id:'c1',status:'connected',mode:'paper',balances:{currency:'USD'},positions:[{instrumentId:'XNAS:NVDA:USD',symbol:'NVDA',quantity:'10',averagePrice:'140',marketValue:'1800',unrealizedPnl:'400',currency:'USD'}]}]};`);
  const holdings = h.run('terminalHoldingsWidget()');
  assert.match(holdings, /pt-holdings-widget/);
  assert.match(holdings, /NVDA/);
  assert.match(holdings, /Stock/);
  assert.match(holdings, /BTC/);
  assert.match(holdings, /Crypto/);
  assert.match(holdings, /Invested value/);
  assert.match(holdings, /pt-h-alloc-svg/);
  assert.match(holdings, /pt-h-spark/);
  assert.match(holdings, /pt-h-gauge/);
  assert.match(holdings, /data-product="holding-quick-sell"/);

  // Crypto vector coin emblems & Watchlist Stocks/Crypto inline tabs
  const { cryptoGlyph } = await import('../dist/terminal/issuer-logos.mjs');
  for (const coin of ['BTC-USD','ETH-USD','SOL-USD','XRP-USD','BNB-USD','DOGE-USD','ADA-USD','AVAX-USD','LINK-USD','DOT-USD','LTC-USD','BCH-USD','UNI-USD','ATOM-USD','SUI-USD']) {
    const svg = cryptoGlyph(coin);
    assert.match(svg, /pt-crypto-logo/);
    assert.doesNotMatch(svg, /style=/);
  }
  h.run(`watchlistTab='crypto';`);
  const cryptoWatch = h.run('marketListPanel()');
  assert.match(cryptoWatch, /data-product="watchlist-tab"/);
  assert.match(cryptoWatch, /data-pair="BTC-USD"/);
});

test('Axiom-inspired top-bar chrome, focused overview dock, and 4-tab visual Options modal stay CSP-clean', () => {
  const h = harness();
  h.run(`terminalMode='provider';terminalView='overview';snapshot.entitlements={tier:'pro',features:['market.read','ai.advanced'],reason:'owner',billingExempt:true,unlimited:true};`);
  const header = h.run('terminalHeader()');
  assert.match(header, /class="pt-topnav"/);
  assert.match(header, /class="pt-nav-more/);
  assert.match(header, /data-product="terminal-appearance"/);
  assert.match(header, />Options</);
  assert.doesNotMatch(header, /pt-connection-button/);
  assert.doesNotMatch(header, /\sstyle=/i);

  const overviewPage = h.run('terminalPage()');
  assert.match(overviewPage, /class="pt-overview-frame" data-overview-dock="desk"/);
  assert.match(overviewPage, /class="pt-dock-bar"/);
  assert.match(overviewPage, /data-product="overview-dock" data-dock="desk"/);
  assert.match(overviewPage, /data-product="overview-dock" data-dock="crypto"/);
  assert.match(overviewPage, /data-product="overview-dock" data-dock="intel"/);
  assert.match(overviewPage, /data-product="overview-dock" data-dock="all"/);
  assert.doesNotMatch(overviewPage, /\sstyle=/i);

  for (const tab of ['themes', 'interface', 'widgets', 'connections']) {
    const html = h.run(`optionsModalMarkup('${tab}')`);
    assert.match(html, new RegExp(`data-options-tab="${tab}"`));
    assert.doesNotMatch(html, /\sstyle=/i);
  }
  assert.match(h.run(`optionsModalMarkup('themes')`), /pt-theme-preview/);
  assert.match(h.run(`optionsModalMarkup('themes')`), /data-product="set-accent"/);
  assert.match(h.run(`optionsModalMarkup('interface')`), /data-product="set-nav"/);
  assert.match(h.run(`optionsModalMarkup('interface')`), /data-product="set-surface"/);
  assert.match(h.run(`optionsModalMarkup('widgets')`), /data-product="toggle-widget-vis"/);
  assert.match(h.run(`optionsModalMarkup('connections')`), /Nortivo Market Engine/);
  assert.equal(h.run('DEFAULT_TERMINAL_APPEARANCE.surface'), 'cards');
});

test('Interactive widget resizers, Custom Widget Builder (6 types), and 4-layout Starter Onboarding render CSP-clean', () => {
  const h = harness();
  h.run(`terminalMode='provider';terminalView='overview';arrangeMode=true;snapshot.entitlements={tier:'pro',features:['market.read','ai.advanced'],reason:'owner',billingExempt:true,unlimited:true};`);
  const page = h.run('terminalPage()');
  assert.match(page, /class="pt-arrange-bar panel"/);
  assert.match(page, /data-product="set-chart-h"/);
  assert.match(page, /data-product="set-rail-size"/);
  assert.match(page, /class="pt-splitter-h"/);
  assert.match(page, /data-product="open-custom-widget-builder"/);
  assert.match(page, /data-product="open-onboarding"/);
  assert.doesNotMatch(page, /\sstyle=/i);

  const onboarding = h.run(`onboardingModalMarkup('focused')`);
  for (const id of ['focused', 'crypto_bot', 'analyst', 'custom']) {
    assert.match(onboarding, new RegExp(`data-layout="${id}"`));
  }
  assert.match(onboarding, /Customize Your Own/);
  assert.doesNotMatch(onboarding, /\sstyle=/i);

  for (const type of ['ticker_board', 'quick_trade', 'price_targets', 'risk_calc', 'market_clock', 'desk_notes']) {
    const formHtml = h.run(`customWidgetBuilderMarkup(null, '${type}')`);
    assert.match(formHtml, new RegExp(`data-type="${type}"`));
    assert.doesNotMatch(formHtml, /\sstyle=/i);
    const cardHtml = h.run(`customWidgetCard({ id: 'cw_test', type: '${type}', ...customWidgetDefaults('${type}') }, 0, 2)`);
    assert.match(cardHtml, /pt-custom-widget/);
    assert.match(cardHtml, /data-product="custom-widget-resize"/);
    assert.doesNotMatch(cardHtml, /\sstyle=/i);
  }
});
