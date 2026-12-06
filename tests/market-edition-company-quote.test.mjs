import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { adaptMarketEditionCompanyQuote } from '../scripts/market-edition-company-quote.mjs';

const bundle = await readFile(new URL('../dist/market-edition/assets/profile.js', import.meta.url), 'utf8');
const clock = Date.parse('2026-12-04T21:00:55Z');
const livePrice = {
  t: 'AAPL', price: 345.87, change: -0.98, changePct: -0.28,
  currency: 'USD', source: 'Tencent', time: 1796418001,
};

function element(text = '') {
  return {
    children: [],
    get textContent() { return text + this.children.map(child => child.textContent).join(''); },
    set textContent(value) { text = value; this.children = []; },
    appendChild(child) { this.children.push(child); },
  };
}

function profile() {
  const markup = {
    'pf-px': element('$346.85'),
    'pf-chg': element('Archive movement'),
    'pf-qmeta': element('AAPL. Close 3 Dec 2026.'),
  };
  const start = bundle.indexOf('function marketEditionQuoteMeta(');
  const end = bundle.indexOf('function He(){', start);
  assert.ok(start > 0 && end > start);
  const formatter = bundle.match(/function Je\(e,t\)\{[^}]+}\)}/)?.[0];
  assert.ok(formatter);
  const context = {
    Date: class extends Date { static now() { return clock; } },
    document: { createTextNode: textContent => ({ textContent }) },
    D: { getAttribute: () => 'NasdaqGS' }, B: null, g: null, _: 'company', b: 'AAPL', I: '−', F: 'EUR ', fe: element(),
    u: id => markup[id], c: (_, attributes, textContent) => ({ ...attributes, textContent }),
    P: textContent => ({ textContent }), j: (value, digits, unit) => value.toFixed(digits) + unit,
    E() {}, Se() {}, he() {},
  };
  runInNewContext(formatter + '\n' + bundle.slice(start, end), context);
  return {
    markup,
    load: data => { context.N = () => Promise.resolve(data); return context.K(true); },
    fail: () => { context.N = () => Promise.reject({ code: 'network' }); return context.K(false); },
  };
}

test('company profiles display the Tencent source, observed ET timestamp and recent USD quote', async () => {
  const view = profile();
  await view.load(livePrice);
  assert.equal(view.markup['pf-px'].textContent, '$345.87');
  assert.match(view.markup['pf-chg'].textContent, /−\$0.98/);
  assert.match(view.markup['pf-qmeta'].textContent, /Recent quote, 4 Dec 2026 at 4:00 PM ET.*AAPL, NasdaqGS\. Tencent\./);
  assert.equal(view.markup['pf-qmeta'].children[0].class, 'pf-live');
});

test('older, untimed and cached quotes are never treated as recent quotes', async () => {
  const view = profile();
  await view.load({ ...livePrice, time: livePrice.time - 86400 });
  assert.match(view.markup['pf-qmeta'].textContent, /^Last available quote, 3 Dec 2026/);
  assert.equal(view.markup['pf-qmeta'].children[0].class, undefined);
  await view.load({ ...livePrice, time: null, source: undefined });
  assert.match(view.markup['pf-qmeta'].textContent, /^Last available quote\..*Finnhub\.$/);
  await view.load({ ...livePrice, stale: true });
  assert.match(view.markup['pf-qmeta'].textContent, /^Cached quote, 4 Dec 2026/);
  assert.equal(view.markup['pf-qmeta'].children[0].class, undefined);
});

test('invalid or unavailable feed data retains the close or labels the last good quote cached', async () => {
  const view = profile();
  await view.load({ ...livePrice, price: null });
  await view.fail();
  assert.equal(view.markup['pf-px'].textContent, '$346.85');
  assert.equal(view.markup['pf-qmeta'].textContent, 'AAPL. Close 3 Dec 2026.');
  await view.load(livePrice);
  await view.fail();
  assert.equal(view.markup['pf-px'].textContent, '$345.87');
  assert.match(view.markup['pf-qmeta'].textContent, /^Cached quote.*Tencent\.$/);
});

test('published controller is safe to reuse during archive imports', () => {
  assert.equal(adaptMarketEditionCompanyQuote(bundle), bundle);
  assert.doesNotMatch(bundle, /Price: Finnhub, live|Last price at the close of/);
  assert.throws(() => adaptMarketEditionCompanyQuote('changed upstream'), /archived company quote controller has changed/);
});
