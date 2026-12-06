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
  assert.match(page, /\/assets\/markets\.js\?v=nortivo-frame-1/);
  assert.match(page, /https:\/\/www\.tradingview\.com\/widget-docs\/widgets\/economics\/economic-map\//);
  assert.match(page, /Track all markets on TradingView/);
  assert.doesNotMatch(archiveSource, /s3\.tradingview\.com\/external-embedding|widgets\.tradingview-widget\.com\/w\//);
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
