import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { createInvestResearch } from '../netlify/functions/invest-research.mjs';
import { liveMarketsPage } from '../scripts/public-pages/live-markets.mjs';

const source = await readFile(new URL('../dist/assets/invest/live-markets.js', import.meta.url), 'utf8');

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
