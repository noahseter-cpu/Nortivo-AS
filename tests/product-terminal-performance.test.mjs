import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import * as core from '../dist/assets/product-core.js';

const source = (await readFile(new URL('../dist/assets/product-client.js', import.meta.url), 'utf8'))
  .replace(/^import .*;\r?\n/gm, '').replace('export async function startProduct', 'async function startProduct');
const response = data => ({ ok: true, status: 200, json: async () => data });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

function harness(route) {
  const requests = [];
  const context = vm.createContext({ ...core, esc: core.escapeHtml, MarketChart: class {}, URL, URLSearchParams, Intl, Set, Map, Date, AbortController,
    location: { origin: 'https://invest.nortivo.no', pathname: '/en/terminal/', search: '' },
    sessionStorage: { getItem: () => null, setItem() {} },
    document: { querySelector: () => null, documentElement: {} }, console, setTimeout, clearTimeout,
    fetch: (url, options) => { const request = { url: new URL(url), options }; requests.push(request); return route(request.url, options); },
  });
  vm.runInContext(source, context);
  vm.runInContext('globalThis.__setResolution=value=>{resolution=value}', context);
  return { context, requests, run: code => vm.runInContext(code, context) };
}

function bootHarness(route) {
  const requests = [], app = { classList: { add() {}, remove() {} }, querySelector: () => null };
  const body = { classList: { add() {} }, append() {} };
  const document = { querySelector: selector => selector === '#app' ? app : null, createElement: () => ({ className: '', open: false, addEventListener() {}, close() {} }), body, documentElement: {} };
  const context = vm.createContext({ ...core, esc: core.escapeHtml, MarketChart: class {}, URL, URLSearchParams, Intl, Set, Map, Date, AbortController,
    location: { origin: 'https://invest.nortivo.no', pathname: '/en/terminal/', search: '', hash: '' },
    sessionStorage: { getItem: () => null, setItem() {} }, document, console, setTimeout, clearTimeout,
    fetch: (url, options) => { const request = { url: new URL(url), options }; requests.push(request); return route(request.url, options); },
  });
  vm.runInContext(source, context);
  return { context, requests, run: code => vm.runInContext(code, context) };
}

test('rapid instrument changes keep only the newest quote and news response', async () => {
  const firstQuote = deferred(), firstNews = deferred(), secondQuote = deferred(), secondNews = deferred();
  const h = harness(url => {
    const action = url.searchParams.get('action'), symbol = url.searchParams.get('symbol') || '';
    if (action === 'product-quotes') return url.searchParams.get('instrumentId')?.includes('AAPL') ? firstQuote.promise : secondQuote.promise;
    if (action === 'product-news') return symbol === 'AAPL' ? firstNews.promise : secondNews.promise;
    throw new Error(`unexpected ${action}`);
  });
  h.run(`renderTerminal=()=>{};notify=()=>{};terminalMode='provider';`);
  const first = h.run(`selectMarket({id:'XNAS:AAPL:USD',symbol:'AAPL',name:'Apple'})`);
  const second = h.run(`selectMarket({id:'XNAS:MSFT:USD',symbol:'MSFT',name:'Microsoft'})`);
  await flush();
  secondQuote.resolve(response({ quote: { instrumentId: 'XNAS:MSFT:USD', price: '500' } }));
  secondNews.resolve(response({ items: [{ id: 'msft-newest' }] }));
  await second;
  firstQuote.resolve(response({ quote: { instrumentId: 'XNAS:AAPL:USD', price: '100' } }));
  firstNews.resolve(response({ items: [{ id: 'aapl-stale' }] }));
  await first;
  assert.equal(h.run('selectedInstrument.symbol'), 'MSFT');
  assert.equal(h.run('marketData.quote.instrumentId'), 'XNAS:MSFT:USD');
  assert.equal(h.run('news[0].id'), 'msft-newest');
});

test('chart becomes visible after quote without waiting for optional news', async () => {
  const quote = deferred(), news = deferred(), h = harness(url => url.searchParams.get('action') === 'product-quotes'
    ? quote.promise : news.promise);
  let renders = 0;
  h.run(`globalThis.renders=0;renderTerminal=()=>{globalThis.renders++};notify=()=>{};terminalMode='provider';`);
  const pending = h.run(`selectMarket({id:'XNAS:AAPL:USD',symbol:'AAPL',name:'Apple'})`);
  await flush();
  quote.resolve(response({ quote: { instrumentId: 'XNAS:AAPL:USD', price: '100' } }));
  await flush();
  await flush();
  assert.equal(h.context.renders > 0, true);
  // The unresolved optional news request must not prevent the chart render.
  assert.equal(h.requests.some(request => request.url.searchParams.get('action') === 'product-news'), true);
  news.resolve(response({ items: [] }));
  await pending;
});

test('rapid timeframe changes do not let an older quote replace the selected resolution', async () => {
  const oldQuote = deferred(), newQuote = deferred();
  let quoteCalls = 0;
  const h = harness(url => url.searchParams.get('action') === 'product-quotes'
    ? (++quoteCalls === 1 ? oldQuote.promise : newQuote.promise) : response({ items: [] }));
  h.run(`renderTerminal=()=>{};notify=()=>{};terminalMode='provider';selectedInstrument={id:'XNAS:AAPL:USD',symbol:'AAPL'};__setResolution('1m');`);
  const old = h.run(`selectMarket(selectedInstrument)`);
  h.run(`__setResolution('5m')`);
  const newer = h.run(`selectMarket(selectedInstrument)`);
  await flush();
  newQuote.resolve(response({ quote: { instrumentId: 'XNAS:AAPL:USD', resolution: '5m', price: '105' } }));
  await newer;
  oldQuote.resolve(response({ quote: { instrumentId: 'XNAS:AAPL:USD', resolution: '1m', price: '101' } }));
  await old;
  assert.equal(h.run('marketData.quote.price'), '105');
});

test('terminal boot reuses the broker snapshot instead of issuing a duplicate status read', async () => {
  const h = harness(url => {
    const action = url.searchParams.get('action');
    if (action === 'product-broker-status') throw new Error('duplicate broker status read');
    if (action === 'product-strategy') return response({ strategies: [] });
    if (action === 'product-broker-orders') return response({ intents: [] });
    if (action === 'product-watchlist') return response({ instruments: [] });
    return response({ items: [], events: [], reminders: [] });
  });
  h.run(`terminalMode='sample';snapshot={broker:{connections:[{id:'paper-1'}]}};brokerStatus=null;loadContext=async()=>{};`);
  await h.run('loadTerminalData({initial:true})');
  assert.equal(h.requests.some(request => request.url.searchParams.get('action') === 'product-broker-status'), false);
});

test('a normal refresh still fetches fresh broker status after an initial boot', async () => {
  let brokerReads = 0;
  const h = harness(url => {
    const action = url.searchParams.get('action');
    if (action === 'product-broker-status') { brokerReads++; return response({ connections: [{ id: 'fresh' }] }); }
    if (action === 'product-strategy') return response({ strategies: [] });
    if (action === 'product-broker-orders') return response({ intents: [] });
    if (action === 'product-watchlist') return response({ instruments: [] });
    return response({ items: [], events: [], reminders: [] });
  });
  h.run(`terminalMode='sample';snapshot={broker:{connections:[{id:'cached'}]}};brokerStatus=snapshot.broker;loadContext=async()=>{};`);
  await h.run('loadTerminalData()');
  assert.equal(brokerReads, 1);
  assert.equal(h.run('brokerStatus.connections[0].id'), 'fresh');
});

test('a delayed watchlist cannot auto-select or repaint over account and billing screens', async () => {
  const watchlist = deferred(); let selections = 0, renders = 0;
  const h = harness(url => {
    const action = url.searchParams.get('action');
    if (action === 'product-watchlist') return watchlist.promise;
    if (action === 'product-strategy') return response({ strategies: [] });
    if (action === 'product-broker-orders') return response({ intents: [] });
    return response({ items: [], events: [], reminders: [] });
  });
  h.run(`globalThis.selections=0;globalThis.renders=0;location.pathname='/en/portfolio/';surface='account';terminalMode='provider';snapshot={broker:{connections:[]}};brokerStatus=null;loadContext=async()=>{};selectMarket=()=>{globalThis.selections++};renderTerminal=()=>{globalThis.renders++};`);
  const pending = h.run('loadTerminalData({initial:true})');
  await flush();
  watchlist.resolve(response({ instruments: [{ id: 'XNAS:AAPL:USD', symbol: 'AAPL' }] }));
  await pending;
  assert.equal(h.context.selections, 0);
  assert.equal(h.context.renders, 0);
  assert.equal(h.run('surface'), 'account');
});

test('late background responses are discarded after the normal workspace clear', async () => {
  const delayedWatchlist = deferred(), delayedStrategy = deferred();
  const h = harness(url => {
    const action = url.searchParams.get('action');
    if (action === 'product-watchlist') return delayedWatchlist.promise;
    if (action === 'product-strategy') return delayedStrategy.promise;
    if (action === 'product-broker-orders') return response({ intents: [] });
    return response({ items: [], events: [], reminders: [] });
  });
  h.run(`surface='workspace';terminalMode='provider';snapshot={broker:{connections:[]}};brokerStatus=null;loadContext=async()=>{};`);
  const pending = h.run('loadTerminalData({initial:true})');
  await flush();
  h.run('clearPrivateWorkspace()');
  delayedWatchlist.resolve(response({ instruments: [{ id: 'XNAS/AAPL', symbol: 'AAPL' }] }));
  delayedStrategy.resolve(response({ strategies: [{ id: 'late-private-strategy' }] }));
  await pending;
  assert.equal(h.run('watchlist.length'), 0);
  assert.equal(h.run('strategies.length'), 0);
  assert.equal(h.run('selectedInstrument'), null);
});

test('interactive chart/navigation reads remain concurrent while mutations stay serialized', () => {
  assert.match(source, /const concurrent=\[[^\]]*terminal-view/);
  assert.match(source, /const concurrent=\[[^\]]*product-timeframe/);
  assert.match(source, /const concurrent=\[[^\]]*account/);
  assert.match(source, /const concurrent=\[[^\]]*billing/);
  assert.doesNotMatch(source.match(/const concurrent=\[[^\]]*\]/)?.[0] || '', /checkout|product-broker-order|product-portfolio/);
});

test('queued background render preserves a newly focused unsent AI field', async () => {
  const h = harness(() => response({ items: [] }));
  h.run(`globalThis.renders=0;globalThis.aiField={value:''};root={contains:()=>true,querySelector:()=>globalThis.aiField};dialog={open:false};surface='workspace';terminalMode='provider';renderTerminal=()=>{globalThis.renders++};document.activeElement={tagName:'BUTTON'};queueTerminalRender();document.activeElement={tagName:'TEXTAREA'};`);
  await flush();
  assert.equal(h.context.renders, 0);
  h.run(`document.activeElement={tagName:'BUTTON'};queueTerminalRender();`);
  await flush();
  assert.equal(h.context.renders, 1);
  h.run(`aiField.value='unsent question';queueTerminalRender();`);
  await flush();
  assert.equal(h.context.renders, 1);
  h.run(`aiField.value='';queueTerminalRender();`);
  await flush();
  assert.equal(h.context.renders, 2);
});

test('terminal startup renders from the compact product snapshot without loading legacy session or portfolio', async () => {
  const snapshot = { user: { id: 'owner-boot', kind: 'user', email: 'owner@example.test', emailVerified: true }, csrfToken: 'csrf-boot', entitlements: { tier: 'pro', features: [] }, broker: { connections: [{ id: 'cached-paper' }] }, readiness: {}, billing: { status: 'none' } };
  const h = bootHarness(url => {
    const action = url.searchParams.get('action');
    if (action === 'product-entry') return Promise.resolve(response({
      capabilities: { productEnabled: true }, sessionKind: 'user', product: snapshot,
    }));
    throw new Error(`unexpected startup GET: ${action}`);
  });
  h.run(`globalThis.rendered=0;globalThis.backgroundStarted=0;bindEvents=()=>{};renderWorkspace=()=>{globalThis.rendered++};loadTerminalReport=()=>{};loadTerminalData=()=>{globalThis.backgroundStarted++;return new Promise(()=>{})};`);
  const pending = h.run('startProduct()');
  const result = await pending;
  assert.equal(result, true);
  assert.deepEqual(h.run('snapshot.user'), snapshot.user);
  assert.equal(h.run('snapshot.csrfToken'), 'csrf-boot');
  assert.equal(h.run('brokerStatus.connections[0].id'), 'cached-paper');
  assert.equal(h.context.rendered, 1);
  assert.equal(h.context.backgroundStarted, 1);
  assert.deepEqual(h.requests.map(request => request.url.searchParams.get('action')), ['product-entry']);
});

test('a guest entry token is kept for public sign-in requests without creating a private session', async () => {
  const h = bootHarness(url => {
    assert.equal(url.searchParams.get('action'), 'product-entry');
    return Promise.resolve(response({ capabilities: { productEnabled: true, signupEnabled: true }, sessionKind: 'guest', product: null, csrfToken: 'guest-token' }));
  });
  h.run(`bindEvents=()=>{};renderWorkspace=()=>{};loadTerminalReport=()=>{};`);
  assert.equal(await h.run('startProduct()'), true);
  assert.equal(h.run('snapshot'), null);
  assert.equal(h.run('session'), null);
  assert.equal(h.run('guestCsrfToken'), 'guest-token');
  h.run('clearPrivateWorkspace()');
  assert.equal(h.run('guestCsrfToken'), null);
});

test('signed-out entry waits to request a report or create a demo session', async () => {
  const h = bootHarness(url => {
    assert.equal(url.searchParams.get('action'), 'product-entry');
    return response({ capabilities: { productEnabled: true, signupEnabled: true }, sessionKind: null, product: null });
  });
  h.run(`bindEvents=()=>{};renderWorkspace=()=>{};loadTerminalReport=()=>{throw Error('eager report')};loadTerminalData=()=>{throw Error('eager data')};`);
  assert.equal(await h.run('startProduct()'), true);
  assert.equal(h.run('terminalSessionKind'), null);
  assert.equal(h.run('catalog.capabilities.signupEnabled'), true);
  assert.equal(h.requests.length, 1);
});

test('terminal startup consumes the entry response already in flight without a second request', async () => {
  const h = bootHarness(() => { throw Error('duplicate terminal entry request'); });
  h.context.prefetchedEntry = Promise.resolve(response({
    capabilities: { productEnabled: true, signupEnabled: true }, sessionKind: null, product: null
  }));
  h.run('bindEvents=()=>{};renderWorkspace=()=>{};');
  assert.equal(await h.run('startProduct({entryResponse:prefetchedEntry})'), true);
  assert.equal(h.run('catalog.capabilities.signupEnabled'), true);
  assert.equal(h.requests.length, 0);
});

test('non-terminal pricing and portfolio startup uses product-entry instead of unauthorized product reads', async () => {
  for (const pathname of ['/en/pricing/', '/en/portfolio/']) {
    const h = bootHarness(url => {
      const action = url.searchParams.get('action');
      if (action === 'product-entry') {
        return Promise.resolve(response({ capabilities: { productEnabled: true, signupEnabled: true }, sessionKind: null, product: null }));
      }
      if (action === 'product-plans') {
        return Promise.resolve(response({ ready: false, plans: [], capabilities: { signupEnabled: true } }));
      }
      throw new Error(`unexpected startup GET: ${action}`);
    });
    h.context.location.pathname = pathname;
    h.run('bindEvents=()=>{};renderPricing=()=>{globalThis.rendered="pricing"};renderWorkspace=()=>{globalThis.rendered="workspace"};');
    assert.equal(await h.run('startProduct()'), true);
    assert.deepEqual(h.requests.map(request => request.url.searchParams.get('action')).sort(), ['product-entry', 'product-plans']);
    assert.equal(h.run('snapshot'), null);
    assert.equal(h.run('session'), null);
    assert.equal(h.context.rendered, pathname.includes('/pricing/') ? 'pricing' : 'workspace');
  }
});

test('opening the first demo skips the anonymous session read and recovers from a concurrent login', async () => {
  const h = harness(() => { throw Error('unexpected fetch'); });
  h.run(`
    globalThis.actions=[];globalThis.recover=false;globalThis.arrivals=0;
    globalThis.trigger={innerHTML:'Demo',isConnected:true,closest:()=>({}),setAttribute(){},removeAttribute(){}};
    globalThis.fixture={user:{kind:'guest'},state:{catalog:[{symbol:'NVDA'}]}};
    globalThis.window={scrollTo(){}};
    root={querySelector:()=>null};terminalSessionKind=null;loadTerminalReport=()=>{};
    renderTerminal=()=>{arrivals++};
    post=async action=>{actions.push(action);if(recover)throw{code:'CSRF_FAILED',status:403};return fixture;};
    api=async action=>{actions.push(action);return fixture;};
  `);
  await h.run('openTerminalSample(trigger)');
  assert.deepEqual(Array.from(h.context.actions), ['guest']);
  assert.equal(h.run('selectedInstrument.symbol'), 'NVDA');
  h.run("actions.length=0;terminalSessionKind=null;terminalMode='provider';recover=true;");
  await h.run('openTerminalSample(trigger)');
  assert.deepEqual(Array.from(h.context.actions), ['guest', 'session']);
  assert.equal(h.context.arrivals, 2);
});

test('a delayed demo response keeps the sign-in dialog and active surface in place', async () => {
  const result = deferred(), h = harness(() => { throw Error('unexpected fetch'); });
  h.context.result = result.promise;
  h.run(`
    globalThis.trigger={innerHTML:'Demo',isConnected:true,closest:()=>({}),setAttribute(){},removeAttribute(){}};
    terminalSessionKind=null;loadTerminalReport=()=>{};renderTerminal=()=>{throw Error('late repaint')};
    post=()=>result;
  `);
  const pending = h.run('openTerminalSample(trigger)');
  h.run('dialog={open:true};');
  result.resolve({ user: { kind:'guest' }, state:{catalog:[{symbol:'NVDA'}]} });
  await pending;
  assert.equal(h.run('terminalMode'), 'provider');
  assert.equal(h.run('sampleState'), null);
});

test('portfolio callers still await optional context loading', async () => {
  const feeds = deferred();
  const h = harness(url => ['product-news', 'product-calendar'].includes(url.searchParams.get('action')) ? feeds.promise : response({ reminders: [] }));
  h.run(`location.pathname='/en/portfolio/';summary={holdings:[]};selectedInstrument=null;loadReminders=async()=>{}`);
  const pending = h.run('loadContext()');
  await flush();
  const completed = await Promise.race([pending.then(() => true), Promise.resolve(false)]);
  assert.equal(completed, false);
  feeds.resolve(response({ items: [], events: [] }));
  await pending;
});

test('same market read key is deduplicated briefly and cleared after session expiry', async () => {
  const quote = deferred(); let quoteCalls = 0;
  const h = harness(url => url.searchParams.get('action') === 'product-quotes'
    ? (++quoteCalls, quote.promise) : response({ items: [] }));
  h.run(`root={classList:{remove(){},add(){}},querySelector:()=>null,innerHTML:''};dialog={open:false};renderTerminalEntry=()=>{};authScreen=()=>{};renderTerminal=()=>{};notify=()=>{};terminalMode='provider';`);
  const first = h.run(`selectMarket({id:'XNAS:AAPL:USD',symbol:'AAPL',name:'Apple'})`);
  await flush();
  quote.resolve(response({ quote: { instrumentId: 'XNAS:AAPL:USD', price: '100' } }));
  await first;
  const second = h.run(`selectMarket({id:'XNAS:AAPL:USD',symbol:'AAPL',name:'Apple'})`);
  await second;
  assert.equal(quoteCalls, 1);
  h.run(`clearPrivateWorkspace()`);
  assert.equal(h.run('marketReadCache.size'), 0);
});

test('sample symbol selection refreshes the mounted context and falls back when no reusable chart exists', async () => {
  const h = harness(() => { throw Error('sample selection must not read a provider'); });
  h.run(`
    terminalMode='sample';root={querySelector:()=>null};
    globalThis.canPatch=true;globalThis.patches=[];globalThis.fullRenders=0;
    refreshSampleChart=()=>{patches.push(selectedInstrument.symbol);return canPatch;};
    renderTerminal=()=>{fullRenders++;};
  `);
  await h.run("selectMarket({id:'AMD',symbol:'AMD',name:'AMD'})");
  assert.deepEqual(Array.from(h.context.patches), ['AMD']);
  assert.equal(h.context.fullRenders, 0);
  assert.equal(h.run('terminalSelections.sample.symbol'), 'AMD');
  h.run('canPatch=false;');
  await h.run("selectMarket({id:'MSFT',symbol:'MSFT',name:'Microsoft'})");
  assert.deepEqual(Array.from(h.context.patches), ['AMD', 'MSFT']);
  assert.equal(h.context.fullRenders, 1);
  assert.equal(h.requests.length, 0);
});

test('incremental sample chart rendering does not touch provider, account, dialog or non-chart screens', () => {
  const h = harness(() => { throw Error('unexpected provider read'); });
  h.run(`root={querySelector(){throw Error('unexpected DOM patch')}};chart={};dialog={open:false};`);
  for (const configuration of [
    "terminalMode='provider';surface='workspace';terminalView='overview';",
    "terminalMode='sample';surface='account';terminalView='overview';",
    "terminalMode='sample';surface='workspace';terminalView='research';",
    "terminalMode='sample';surface='workspace';terminalView='overview';dialog.open=true;",
    "terminalMode='sample';surface='workspace';terminalView='overview';dialog.open=false;chart=null;",
  ]) {
    h.run(configuration);
    assert.equal(h.run('refreshSampleChart()'), false);
  }
  assert.equal(h.requests.length, 0);
});

test('quote-only queues patch the overview while broker and other full refreshes take precedence', async () => {
  const h = harness(() => { throw Error('unexpected request'); });
  h.run(`
    root={contains:()=>false,querySelector:()=>null};dialog={open:false};surface='workspace';
    globalThis.patches=0;globalThis.fullRenders=0;globalThis.canPatch=true;
    refreshProviderOverview=()=>{patches++;return canPatch;};renderTerminal=()=>{fullRenders++;};
  `);
  h.run('queueTerminalRender({chartOnly:true});queueTerminalRender({chartOnly:true});');
  await flush();
  assert.equal(h.context.patches, 1);
  assert.equal(h.context.fullRenders, 0);
  for (const order of [
    'queueTerminalRender({chartOnly:true});queueTerminalRender();',
    'queueTerminalRender();queueTerminalRender({chartOnly:true});',
  ]) { h.run(order); await flush(); }
  assert.equal(h.context.patches, 1);
  assert.equal(h.context.fullRenders, 2);
  h.run('canPatch=false;queueTerminalRender({chartOnly:true});');
  await flush();
  assert.equal(h.context.fullRenders, 3);
});

test('provider selections patch both loading and completed quote states without changing request fencing', async () => {
  const quote = deferred();
  const h = harness(url => url.searchParams.get('action') === 'product-quotes' ? quote.promise : response({ items: [] }));
  h.run(`
    root={contains:()=>false,querySelector:()=>null};dialog={open:false};surface='workspace';terminalMode='provider';
    globalThis.patches=[];globalThis.fullRenders=0;
    refreshProviderOverview=()=>{patches.push({loading:marketLoading,quote:marketData?.quote?.instrumentId||null});return true;};
    renderTerminal=()=>{fullRenders++;};loadMarketNews=async()=>{};
  `);
  const pending = h.run("selectMarket({id:'XNAS:AAPL:USD',symbol:'AAPL',name:'Apple'})");
  await flush();
  assert.equal(h.context.patches[0].loading, true);
  assert.equal(h.context.patches[0].quote, null);
  quote.resolve(response({ quote: { instrumentId: 'XNAS:AAPL:USD', symbol: 'AAPL', currency: 'USD', price: '100' } }));
  await pending; await flush();
  assert.equal(h.context.patches.at(-1).loading, false);
  assert.equal(h.context.patches.at(-1).quote, 'XNAS:AAPL:USD');
  assert.equal(h.context.fullRenders, 0);
  assert.equal(h.requests.length, 1);
});

test('provider overview patches remain outside signed-out, non-Invest, dialog and draft screens', () => {
  const h = harness(() => { throw Error('unexpected request'); });
  h.run(`
    root={contains:()=>false,querySelector:()=>null};dialog={open:false};surface='workspace';terminalMode='provider';terminalView='overview';
    snapshot={user:{id:'reader',kind:'user',emailVerified:true}};
    document.createElement=()=>{throw Error('unexpected DOM mutation')};
  `);
  for (const configuration of [
    "snapshot=null;",
    "snapshot={user:{id:'reader',kind:'user'}};location.origin='https://nortivo.no';",
    "location.origin='https://invest.nortivo.no';dialog.open=true;",
    "dialog.open=false;terminalView='research';",
    "terminalView='overview';workspaceDraftFocused=()=>true;",
  ]) { h.run(configuration); assert.equal(h.run('refreshProviderOverview()'), false); }
});

test('a draft opened after a quote was queued keeps its DOM and focus untouched', async () => {
  const h = harness(() => { throw Error('unexpected request'); });
  h.run(`
    root={contains:()=>false,querySelector:()=>null};dialog={open:false};surface='workspace';
    renderTerminal=refreshProviderOverview=()=>{throw Error('draft repaint')};
    queueTerminalRender({chartOnly:true});workspaceDraftFocused=()=>true;
  `);
  await flush();
  assert.equal(h.run('terminalRenderQueued'), false);
});

test('an unchanged polled candle series updates the quote without redrawing the chart or touching the hidden table', () => {
  const h = harness(() => { throw Error('unexpected fetch'); });
  h.run(`
    globalThis.updates=0;
    globalThis.priceNode={textContent:'100'};
    globalThis.detailsNode={open:false,querySelector(){throw Error('hidden table was built')}};
    globalThis.makeBars=(low='90')=>[
      {time:'2026-11-17T15:15:00Z',open:'101',high:'110',low:'90',close:'102',volume:'10'},
      {time:'2026-11-17T15:20:00Z',open:'102',high:'110',low,close:'103',volume:'10'},
      {time:'2026-11-17T15:25:00Z',open:'103',high:'110',low:'90',close:'104',volume:'10'},
    ];
    globalThis.makeMarket=(price,bars)=>({quote:{price,symbol:'AAPL',currency:'USD',freshness:'current'},bars});
    root={querySelector:selector=>({'#product-chart-value':priceNode,'.chart-data':detailsNode}[selector]||null)};
    chart={update:()=>updates++};
    marketData=makeMarket('100',makeBars());globalThis.originalBars=chartMarket().bars;
    applyPolledMarket(makeMarket('101',makeBars()));
  `);
  assert.equal(h.run('priceNode.textContent'), '101');
  assert.equal(h.context.updates, 0);
  assert.equal(h.run('chartMarket().bars===originalBars'), true);
  h.run("applyPolledMarket(makeMarket('101',makeBars('89')));");
  assert.equal(h.context.updates, 1);
  assert.equal(h.run('chartMarket().bars[1].low'), 89 * 100000000);
});

test('opening the recent candle table renders the newest history once', () => {
  const h = harness(() => { throw Error('unexpected fetch'); });
  h.run(`
    globalThis.tableWrites=0;
    globalThis.tableNode={set innerHTML(markup){tableWrites++;this.content=markup;}};
    globalThis.detailsNode={open:false,querySelector:()=>tableNode};
    const bar={time:'2026-11-17T15:15:00Z',open:'101',high:'110',low:'90',close:'102',volume:'10'};
    marketData={quote:{price:'100',symbol:'AAPL',currency:'USD'},bars:[bar]};
    syncChartDataTable(detailsNode);
    detailsNode.open=true;
    syncChartDataTable(detailsNode);
    syncChartDataTable(detailsNode);
  `);
  assert.equal(h.context.tableWrites, 1);
  assert.match(h.context.tableNode.content, /Last available completed candles/);
  assert.match(h.context.tableNode.content, /102/);
});

test('boot account reads apply a single overview update after their results settle', async () => {
  const watchlist = deferred(), strategies = deferred();
  const h = harness(url => {
    const action = url.searchParams.get('action');
    if (action === 'product-watchlist') return watchlist.promise;
    if (action === 'product-strategy') return strategies.promise;
    if (action === 'product-broker-orders') return Promise.resolve(response({ intents: [] }));
    throw Error('unexpected '+action);
  });
  h.run(`
    globalThis.updates=0;
    snapshot={broker:{connections:[]}};
    loadContext=async()=>{};
    refreshTerminalAccountPanels=()=>{updates++;return true;};
    renderTerminal=()=>{throw Error('full terminal repaint')};
  `);
  const initial = h.run('loadTerminalData({initial:true})');
  strategies.resolve(response({ strategies: [{ id: 'saved' }] }));
  await flush();
  assert.equal(h.context.updates, 0);
  watchlist.resolve(response({ instruments: [] }));
  await initial;
  assert.equal(h.context.updates, 1);
  assert.equal(h.run('strategies[0].id'), 'saved');
});

test('patchHoldingsWidget updates live P&L in place without replacing outerHTML or blinking empty-state buttons', () => {
  const h = harness(() => { throw Error('unexpected fetch'); });
  h.run(`
    terminalMode='provider';terminalView='overview';
    globalThis.outerWrites=0;
    const emptySig=holdingsSnapshot().sig;
    globalThis.emptyHost={
      dataset:{holdingsSig:emptySig},
      contains:()=>false,
      querySelector:()=>null,
      set outerHTML(_){outerWrites++;},
    };
    root={querySelector:selector=>selector==='[data-desk-widget="positions"]'?emptyHost:null};
    patchHoldingsWidget();
    patchHoldingsWidget();
    patchHoldingsWidget();
  `);
  assert.equal(h.context.outerWrites, 0, 'Empty holdings widget must never rewrite outerHTML on live ticks.');

  h.run(`
    cryptoSpotWallet={cashUsd:90000,startingCashUsd:100000,positions:[{pair:'BTC-USD',symbol:'BTC',quantity:0.1,avgCostUsd:90000}]};
    cryptoQuotes=[{pair:'BTC-USD',price:'95000'}];
    const activeSig=holdingsSnapshot().sig;
    const mkNode=()=>({textContent:'',innerHTML:'',dataset:{},classes:new Set(),classList:{toggle(k,v){v?this.s.add(k):this.s.delete(k);},s:null}});
    const valNode=mkNode(), pnlNode=mkNode(), rowVal=mkNode(), rowPnl=mkNode();
    for (const n of [valNode,pnlNode,rowVal,rowPnl]) n.classList.s=n.classes;
    const row={querySelector:s=>({'[data-holding-val]':rowVal,'[data-holding-pnl]':rowPnl})[s]||null};
    globalThis.activeHost={
      dataset:{holdingsSig:activeSig},
      contains:()=>false,
      querySelector:s=>({'[data-holding-total-val]':valNode,'[data-holding-total-pnl]':pnlNode,'[data-holding-row="BTC-USD"]':row})[s]||null,
      set outerHTML(_){outerWrites++;},
    };
    root={querySelector:selector=>selector==='[data-desk-widget="positions"]'?activeHost:null};
    patchHoldingsWidget();
    cryptoQuotes=[{pair:'BTC-USD',price:'96000'}];
    patchHoldingsWidget();
    globalThis.lastVal=valNode.textContent;
    globalThis.lastRowVal=rowVal.textContent;
  `);
  assert.equal(h.context.outerWrites, 0, 'Active holdings ticks must patch text cells in place without rewriting outerHTML.');
  assert.match(h.context.lastVal, /9,600/);
  assert.match(h.context.lastRowVal, /9,600/);
});

test('every frontend CRYPTO_CATALOG pair is accepted by backend cryptoInstrument', async () => {
  const { cryptoInstrument } = await import('../netlify/product/nortivo-crypto-live.mjs');
  const h = harness(() => { throw Error('unexpected fetch'); });
  const pairs = h.run('CRYPTO_CATALOG.map(c=>c.pair)');
  assert.ok(pairs.length >= 15);
  for (const pair of pairs) {
    assert.equal(cryptoInstrument(pair).pair, pair);
  }
});

test('dynamic Holdings widget renders Revolut hero, sparklines, allocation SVG, P&L gauge, and quick-trade pills with zero inline styles', () => {
  const h = harness(() => { throw Error('unexpected fetch'); });
  h.run(`
    terminalMode='provider';terminalView='overview';
    snapshot={user:{id:'u1',kind:'user',emailVerified:true},entitlements:{tier:'pro',features:['market.read']}};
    cryptoQuotes=[{pair:'BTC-USD',price:'96500',change24hPct:3.2},{pair:'ETH-USD',price:'3420',change24hPct:-1.1},{pair:'SOL-USD',price:'212',change24hPct:6.4}];
    cryptoSpotWallet={cashUsd:100000,startingCashUsd:100000,realizedPnlUsd:0,positions:[]};
    globalThis.emptyHtml=terminalHoldingsWidget();
    cryptoSpotWallet={cashUsd:90000,startingCashUsd:100000,realizedPnlUsd:420.5,positions:[{pair:'BTC-USD',symbol:'BTC',quantity:0.1,avgCostUsd:90000}]};
    globalThis.activeHtml=terminalHoldingsWidget();
  `);
  // Empty state shows Pump.fun / Revolut Quick-Deploy launchpad with 1-click buy pills
  assert.match(h.context.emptyHtml, /pt-h-launchpad/);
  assert.match(h.context.emptyHtml, /data-product="holding-quick-buy"/);
  assert.match(h.context.emptyHtml, /\+\$250/);
  assert.match(h.context.emptyHtml, /\+\$1K/);
  assert.doesNotMatch(h.context.emptyHtml, /\sstyle=/i, 'Must stay CSP style-src self compliant.');
  // Active state shows Revolut hero + allocation bar + sparklines + Pump.fun P&L gauge + Axiom quick-sell chips
  assert.match(h.context.activeHtml, /pt-h-alloc-svg/);
  assert.match(h.context.activeHtml, /pt-h-spark/);
  assert.match(h.context.activeHtml, /pt-h-gauge/);
  assert.match(h.context.activeHtml, /data-product="holding-quick-sell"/);
  assert.match(h.context.activeHtml, /data-product="holdings-pnl-mode"/);
  assert.match(h.context.activeHtml, /data-product="holdings-privacy"/);
  assert.doesNotMatch(h.context.activeHtml, /\sstyle=/i, 'Must stay CSP style-src self compliant.');
});
