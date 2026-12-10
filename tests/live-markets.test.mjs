import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { createInvestResearch } from '../netlify/functions/invest-research.mjs';
import { liveMarketsPage } from '../scripts/public-pages/live-markets.mjs';

const source = await readFile(new URL('../dist/assets/invest/live-markets.js', import.meta.url), 'utf8');
const archiveSource = await readFile(new URL('../dist/market-edition/assets/markets.js', import.meta.url), 'utf8');

test('Live Markets uses one bilingual Invest route and attributes the embedded market data', () => {
  for (const locale of ['en', 'nb']) {
    const page = liveMarketsPage(locale);
    assert.ok(page.includes(`lang="${locale}"`));
    assert.ok(page.includes(`rel="canonical" href="https://invest.nortivo.no/${locale}/live-markets/"`));
    assert.equal((page.match(/data-chart-cell/g) || []).length, 4);
    assert.match(page, /data-lm-widget="market-quotes"/);
    assert.match(page, /data-lm-widget="ticker-tape"/);
    assert.match(page, /data-compare-form/);
    assert.match(page, /data-chart-layout data-lm-pending inert/);
    assert.doesNotMatch(page, /data-chart-layout hidden/);
    assert.match(page, /https:\/\/www\.tradingview\.com\/privacy-policy\//);
    assert.doesNotMatch(page, /<script[^>]*https:|andramarkets\.com|workers\.dev/);
  }
  assert.match(source, /const frameOrigin = 'https:\/\/www\.tradingview-widget\.com';/);
  assert.match(source, /iframe\.setAttribute\('sandbox', 'allow-scripts allow-same-origin'\);\s*iframe\.src = source;/);
});

test('the archive puts provider content in a sandboxed frame and sends only the public page path', () => {
  const classes = new Set();
  const handlers = new Map();
  const attributes = new Map();
  const frame = {
    style: {},
    setAttribute(name, value) { attributes.set(name, value); },
    addEventListener(name, callback) { handlers.set(name, callback); },
  };
  const mount = {
    child: null,
    getAttribute(name) { return name === 'aria-label' ? 'Market prices' : null; },
    append(node) { this.child = node; },
    contains(node) { return this.child === node; },
    replaceChildren() { this.child = null; },
  };
  const slot = {
    getAttribute(name) { return name === 'data-tv' ? 'tape' : null; },
    hasAttribute: () => false,
    querySelector: () => mount,
    classList: {
      add: (...values) => values.forEach(value => classes.add(value)),
      remove: (...values) => values.forEach(value => classes.delete(value)),
      contains: value => classes.has(value),
    },
  };
  let consent = false;
  let consentChanged;
  const window = { AndraConsent: { has: key => key === 'tv' && consent },
    ANDRA_MARKETS: { locale: 'en', tape: [['NASDAQ:AAPL', 'Apple']], chart: { symbol: 'NASDAQ:AAPL' } }, addEventListener() {} };
  vm.runInNewContext(archiveSource, {
    window, URL, CustomEvent,
    location: new URL('https://nortivo.example/market/?view=summary#overview'),
    document: {
      documentElement: {},
      querySelectorAll: selector => selector === '[data-tv]' ? [slot] : [],
      createElement(tag) { assert.equal(tag, 'iframe'); return frame; },
      dispatchEvent() {},
      addEventListener(name, listener) { if (name === 'nortivo-edition-consent') consentChanged = listener; },
      removeEventListener() {},
    },
    getComputedStyle: () => ({ colorScheme: 'dark', getPropertyValue: () => '' }),
    MutationObserver: class { observe() {} },
    setTimeout: () => 1,
    clearTimeout() {},
  });
  assert.equal(mount.child, null);
  window.AndraMarkets.mount(slot);
  assert.equal(mount.child, null);
  consent = true;
  consentChanged();
  assert.equal(mount.child, frame);
  assert.equal(attributes.get('sandbox'), 'allow-scripts allow-same-origin');
  assert.equal(frame.referrerPolicy, 'strict-origin-when-cross-origin');
  const url = new URL(frame.src);
  assert.equal(url.origin, 'https://www.tradingview-widget.com');
  assert.equal(url.pathname, '/embed-widget/ticker-tape/');
  assert.equal(url.searchParams.get('locale'), 'en');
  const settings = JSON.parse(decodeURIComponent(url.hash.slice(1)));
  assert.equal(settings['page-uri'], 'https://nortivo.example/market/');
  assert.deepEqual(settings.symbols, [{ proName: 'NASDAQ:AAPL', title: 'Apple' }]);
  handlers.get('load')();
  assert.ok(classes.has('is-ready'));
  window.AndraMarkets.unmount(slot);
  handlers.get('load')();
  assert.equal(mount.child, null);
  assert.ok(!classes.has('is-ready'));
});

test('the archive uses the official external Economic Map and retains the widget attribution', async () => {
  const page = await readFile(new URL('../dist/market-edition/live-markets/index.html', import.meta.url), 'utf8');
  assert.match(page, /\/assets\/markets\.js\?v=nortivo-frame-2/);
  assert.match(page, /data-tv-picks="lm-chart-slot"><\/div>/);
  assert.match(page, /https:\/\/www\.tradingview\.com\/widget-docs\/widgets\/economics\/economic-map\//);
  assert.match(page, /Track all markets on TradingView/);
  assert.doesNotMatch(archiveSource, /s3\.tradingview\.com\/external-embedding|widgets\.tradingview-widget\.com\/w\//);
});

test('archive widgets load one intersecting frame at a time and park only untouched summaries', () => {
  const start = archiveSource.indexOf('function observeMarketWidgets(slots)');
  const end = archiveSource.indexOf('function P()', start);
  assert.ok(start >= 0 && end > start);
  const cleanup = [];
  const timers = new Map();
  const listeners = new Map();
  let callback;
  let serial = 0;
  let now = 0;
  const slot = kind => ({
    kind,
    closest: () => null,
    getAttribute: () => kind,
    classList: new Set(),
  });
  const tape = slot('tape');
  const mini = slot('mini');
  const chart = slot('chart');
  const lifted = [];
  const doc = { hidden: false, addEventListener(name, listener) { listeners.set(name, listener); } };
  const context = {
    slots: [tape, mini, chart],
    Date: { now: () => now },
    document: doc,
    window: { IntersectionObserver: true, addEventListener() {} },
    IntersectionObserver: class {
      constructor(fn) { callback = fn; }
      observe() {}
    },
    setTimeout(fn, delay) {
      const key = ++serial;
      timers.set(key, { fn, delay });
      return key;
    },
    clearTimeout(id) { timers.delete(id); },
    m(target) { target.classList.add('is-mounted'); lifted.push(target.kind); },
    D(target) { target.classList.delete('is-mounted'); cleanup.push(target.kind); },
  };
  for (const target of context.slots) target.classList.contains = target.classList.has.bind(target.classList);
  vm.runInNewContext(archiveSource.slice(start, end) + '\nobserveMarketWidgets(slots);', context);
  function expire(delay) {
    for (const [id, timer] of timers) {
      if (timer.delay !== delay) continue;
      timers.delete(id);
      now += delay;
      timer.fn();
      return;
    }
    assert.fail('expected a pending timer after ' + delay + ' ms');
  }
  callback([{ target: mini, isIntersecting: true }, { target: chart, isIntersecting: true }]);
  listeners.get('scroll')();
  expire(180);
  assert.deepEqual(lifted, []);
  expire(180);
  assert.deepEqual(lifted, ['mini']);
  expire(180);
  assert.deepEqual(lifted, ['mini', 'chart']);
  callback([{ target: mini, isIntersecting: false }, { target: chart, isIntersecting: false }]);
  expire(600);
  expire(180);
  assert.deepEqual(cleanup, ['mini']);
  assert.equal(timers.size, 0);
});

test('planet hubs ship accessible links and stable stage styles in the first document', async () => {
  const assets = new URL('../dist/market-edition/assets/', import.meta.url);
  const theme = await readFile(new URL('andra-refresh-theme.css', assets), 'utf8');
  assert.match(theme, /\.front-planet\{position:absolute;top:0;left:0;width:100%/);
  for (const [route, texture] of [
    ['markets', 'jupiter'], ['research-map', 'moon'], ['tools-map', 'mars'], ['careers', 'neptune'],
  ]) {
    const page = await readFile(new URL('../dist/market-edition/' + route + '/index.html', import.meta.url), 'utf8');
    const head = page.split('</head>')[0];
    assert.match(head, /andra-refresh-theme\.css/);
    assert.match(page, /class="front-planet" data-planet=/);
    assert.ok(page.includes('/market-edition/assets/' + texture + '.jpg'));
    assert.ok((await readFile(new URL(texture + '.jpg', assets))).length > 10_000);
    assert.match(page, /<main[^>]+id="main"/);
    assert.match(page, /<a[^>]+href="\/forum\//);
  }
});

function createElement(tag) {
  return {
    tag, children: [], textContent: '',
    append(...children) { this.children.push(...children); },
  };
}

test('Live Markets reads the existing research API and labels local FX fixtures', async () => {
  const endpoint = '/.netlify/functions/invest-research';
  const origin = 'http://invest.localhost:4790';
  const handler = createInvestResearch({
    env: {},
    fixture: true,
    previewPort: 4790,
    clock: () => Date.parse('2026-12-01T12:00:00Z'),
  });
  const reply = await handler({ rawUrl: origin + endpoint, httpMethod: 'GET' });
  assert.equal(reply.statusCode, 200);

  async function renderRates(response) {
    const status = createElement('p');
    const mount = createElement('div');
    mount.querySelector = () => status;
    const context = vm.createContext({
      AbortSignal,
      document: { querySelector: () => null, createElement },
      mount,
      fetch: async (url, options) => {
        assert.equal(url, endpoint);
        assert.equal(options.credentials, 'omit');
        return response;
      },
    });
    vm.runInContext(source, context);
    await vm.runInContext('loadReferenceRates(mount, text => text, false)', context);
    return { status, mount };
  }

  const { status, mount } = await renderRates({ ok: true, json: async () => JSON.parse(reply.body) });
  assert.equal(status.textContent, 'Local preview · sample observations');
  const pairs = mount.children[0].children;
  assert.deepEqual(pairs.map(pair => pair.children[0].textContent), ['EUR/USD', 'EUR/NOK', 'EUR/GBP']);
  for (const pair of pairs) assert.match(pair.children[1].children[0].dateTime, /^\d{4}-\d{2}-\d{2}$/);

  const failed = await renderRates({ ok: false });
  assert.match(failed.status.textContent, /unavailable/);
  assert.equal(failed.mount.children.length, 0);
});

test('a failed market widget retries the latest selection and ignores obsolete frame events', () => {
  const frames = [];
  const retry = { hidden: true, addEventListener(_, callback) { this.click = callback; } };
  const placeholder = { hidden: false, textContent: '' };
  const mount = { querySelector: selector => selector === 'iframe' ? frames.findLast(frame => !frame.removed) : placeholder,
    append() {} };
  const slot = { dataset: { lmWidget: 'advanced-chart', options: '{"symbol":"NASDAQ:AAPL"}', title: 'Chart' },
    querySelector: selector => selector === '[data-widget-frame]' ? mount : selector === '[data-widget-retry]' ? retry : mount.querySelector(selector),
    setAttribute(name, value) { this[name] = value; }, removeAttribute(name) { delete this[name]; } };
  retry.closest = () => slot;
  const context = { frameState: new WeakMap(), pendingSettings: new WeakMap(),
    root: { querySelectorAll: () => [retry] },
    t: english => english,
    widgetSource: (kind, options) => kind + ':' + options.symbol,
    setTimeout: () => 1, clearTimeout() {},
    document: { createElement() { const frame = { events: {}, removed: false,
      setAttribute() {}, addEventListener(name, callback) { this.events[name] = callback; },
      remove() { this.removed = true; }, focus() { this.focused = true; } };
      frames.push(frame); return frame; } },
  };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('  function unmount('), source.indexOf('  function namedTicker(')), context);
  context.mountWidget(slot);
  const initial = frames[0];
  initial.events.error();
  assert.equal(slot.dataset.widgetState, 'unavailable');
  assert.equal(slot['aria-busy'], 'false');
  assert.equal(retry.hidden, false);
  initial.events.load();
  assert.equal(slot.dataset.widgetState, 'unavailable', 'a late load cannot revive a removed failed frame');
  // Settings can change while the provider is unavailable.
  context.pendingSettings.set(slot, { kind: 'advanced-chart', options: { symbol: 'NASDAQ:MSFT' }, title: 'Microsoft' });
  retry.click();
  assert.equal(frames.length, 2);
  assert.equal(frames[1].src, 'advanced-chart:NASDAQ:MSFT');
  assert.equal(slot['aria-busy'], 'true');
  assert.equal(retry.hidden, true);
  assert.equal(frames[1].focused, true);
  initial.events.load();
  assert.equal(slot.dataset.widgetState, 'loading');
  frames[1].events.load();
  assert.equal(slot.dataset.widgetState, 'loaded');
  assert.equal(slot['aria-busy'], 'false');
  assert.equal(placeholder.hidden, true);
});
