import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { adaptMarketEditionCompanyQuote } from '../scripts/market-edition-company-quote.mjs';

const bundle = await readFile(new URL('../dist/market-edition/assets/profile.js', import.meta.url), 'utf8');
const startTime = Date.parse('2026-12-04T21:00:05Z');
const livePrice = {
  t: 'AAPL', price: 345.87, change: -0.98, changePct: -0.28,
  currency: 'USD', source: 'Tencent', time: 1796418001,
};

test('company profiles fetch news and analyst data only when their tab opens', () => {
  const start = bundle.indexOf('function loadMarketEditionCompanyNews()');
  const end = bundle.indexOf('if(He(),loadMarketEditionCompanyNews(),', start);
  assert.ok(start > 0 && end > start);
  const pane = { hidden: true };
  const events = new Map();
  const requests = [];
  const load = runInNewContext(bundle.slice(start, end) + '\nloadMarketEditionCompanyNews', {
    _: 'company',
    u: id => id === 'co-pane-news' ? pane : null,
    De: () => requests.push('news'),
    Pe: () => requests.push('analysts'),
    window: {
      addEventListener: (name, callback) => events.set(name, callback),
      removeEventListener: name => events.delete(name),
    },
  });
  load();
  events.get('co-tab')();
  assert.deepEqual(requests, []);
  pane.hidden = false;
  events.get('co-tab')();
  assert.deepEqual(requests, ['news', 'analysts']);
  assert.equal(events.has('co-tab'), false);
});

function element(text = '') {
  return {
    children: [],
    writes: 0,
    get textContent() { return text + this.children.map(child => child.textContent).join(''); },
    set textContent(value) { this.writes++; text = value; this.children = []; },
    appendChild(child) { this.children.push(child); },
  };
}

function profile({ streaming = true, hidden = false, archive = false } = {}) {
  const markup = {
    'pf-px': element('$346.85'),
    'pf-chg': element('Archive movement'),
    'pf-qmeta': element('AAPL. Close 3 Dec 2026.'),
  };
  if (archive) markup['pf-qmeta'].hasAttribute = name => name === 'data-offline-archive';
  const start = bundle.indexOf('function marketEditionQuoteMeta(');
  const end = bundle.indexOf('function Ve(){', start);
  assert.ok(start > 0 && end > start);
  const formatter = bundle.match(/function Je\(e,t\)\{[^}]+}\)}/)?.[0];
  assert.ok(formatter);

  let now = startTime;
  let timerId = 0;
  const timers = new Map();
  const events = {};
  const connections = [];
  const requests = [];
  const context = {
    Date: class extends Date { static now() { return now; } },
    setTimeout(callback, delay) {
      timers.set(++timerId, { callback, due: now + delay });
      return timerId;
    },
    clearTimeout: id => timers.delete(id),
    document: {
      hidden,
      createTextNode: textContent => ({ textContent }),
      addEventListener(type, listener) { events[type] = listener; },
    },
    window: { addEventListener(type, listener) { events[type] = listener; } },
    EventSource: streaming ? class {
      constructor(url) { this.url = url; this.closed = false; connections.push(this); }
      close() { this.closed = true; }
      emit(message) { this.onmessage({ data: JSON.stringify(message) }); }
      fail() { this.onerror(); }
    } : undefined,
    D: { getAttribute: () => 'NasdaqGS' }, B: null, g: null, _: 'company', b: 'AAPL', I: '−', F: 'EUR ', fe: element(),
    oe: '/api/market-edition-data',
    u: id => markup[id], c: (_, attributes, textContent) => ({ ...attributes, textContent }),
    P: textContent => ({ textContent }), j: (value, digits, unit) => value.toFixed(digits) + unit,
    E() {}, Se() {}, he() {},
    N: path => new Promise((resolve, reject) => { requests.push({ path, resolve, reject }); }),
  };
  runInNewContext(formatter + '\n' + bundle.slice(start, end), context);
  context.He();

  return {
    markup, connections, requests,
    label: () => markup['pf-qmeta'].textContent,
    advance(duration) {
      const until = now + duration;
      for (let next; (next = [...timers].sort((a, b) => a[1].due - b[1].due)[0]) && next[1].due <= until;) {
        timers.delete(next[0]);
        now = next[1].due;
        next[1].callback();
      }
      now = until;
    },
    visibility(value) {
      context.document.hidden = value;
      events.visibilitychange();
    },
    resolve(data) {
      requests.at(-1).resolve(data);
      return Promise.resolve();
    },
    reject() {
      requests.at(-1).reject({ code: 'network' });
      return Promise.resolve();
    },
    tick(quote = livePrice, ts = Math.floor(now / 1000)) {
      connections.at(-1).emit({ type: 'tick', ts, provider: 'tencent', data: { AAPL: quote } });
    },
  };
}

test('company profile shows the Tencent snapshot, then applies only fresh ordered ticks as live quotes', async () => {
  const view = profile();
  assert.equal(view.requests[0].path, '/quote?t=AAPL');
  assert.equal(view.connections[0].url, '/api/market-stream?t=AAPL');
  await view.resolve(livePrice);
  assert.equal(view.markup['pf-px'].textContent, '$345.87');
  assert.match(view.markup['pf-chg'].textContent, /−\$0.98/);
  assert.match(view.label(), /^Recent quote, 4 Dec 2026 at 4:00:01 PM ET.*AAPL, NasdaqGS\. Tencent\./);
  assert.equal(view.markup['pf-qmeta'].children[0].class, undefined);

  view.tick({ ...livePrice, price: 346.10, time: livePrice.time + 2 });
  assert.equal(view.markup['pf-px'].textContent, '$346.10');
  assert.match(view.label(), /^Live quote, 4 Dec 2026 at 4:00:03 PM ET/);
  assert.equal(view.markup['pf-qmeta'].children[0].class, 'pf-live');
  const writes = view.markup['pf-qmeta'].writes;
  view.advance(1000);
  view.tick({ ...livePrice, price: 346.10, time: livePrice.time + 2 });
  view.tick(livePrice);
  assert.equal(view.markup['pf-qmeta'].writes, writes);
  assert.equal(view.markup['pf-px'].textContent, '$346.10');
  view.advance(8000);
  assert.match(view.label(), /^Recent quote/);
  assert.equal(view.requests.length, 1);
});

test('stream failures preserve new ticks, back off, then reconnect on tab visibility', async () => {
  const view = profile();
  view.tick();
  await view.resolve({ ...livePrice, price: 200, time: livePrice.time - 1 });
  assert.equal(view.markup['pf-px'].textContent, '$345.87');

  view.connections[0].fail();
  assert.equal(view.connections[0].closed, true);
  assert.equal(view.requests.length, 2);
  await view.reject();
  assert.match(view.label(), /^Cached quote.*Tencent\.$/);
  view.advance(14_999);
  assert.equal(view.connections.length, 1);
  view.advance(1);
  assert.equal(view.connections.length, 2);
  view.connections[1].emit({ type: 'unavailable' });
  await view.resolve({ ...livePrice, price: 199, time: livePrice.time - 1, stale: true });
  assert.equal(view.markup['pf-px'].textContent, '$345.87');
  view.advance(15_000);
  assert.equal(view.connections.length, 2);
  view.visibility(true);
  view.advance(90_000);
  assert.equal(view.connections.length, 2);
  assert.equal(view.requests.length, 3);
  view.visibility(false);
  assert.equal(view.connections.length, 3);
  assert.equal(view.requests.length, 4);
  view.visibility(true);
  assert.equal(view.connections[2].closed, true);
});

test('a silent stream falls back and market close sleeps until its announced retry time', async () => {
  const view = profile();
  await view.resolve(livePrice);
  view.advance(15_000);
  assert.equal(view.connections[0].closed, true);
  assert.equal(view.requests.length, 2);
  await view.resolve(livePrice);
  view.advance(15_000);
  assert.equal(view.connections.length, 2);
  view.connections[1].emit({ type: 'closed', retryAt: new Date(startTime + 180_000).toISOString() });
  assert.equal(view.connections[1].closed, true);
  assert.equal(view.requests.length, 3);
  await view.resolve(livePrice);
  view.advance(149_999);
  assert.equal(view.connections.length, 2);
  assert.match(view.label(), /^Last available quote/);
  view.advance(1);
  assert.equal(view.connections.length, 3);
});

test('a cached snapshot with the same source time changes the label and keeps the streamed price', async () => {
  const view = profile();
  await view.resolve(livePrice);
  view.tick();
  view.connections[0].fail();
  await view.resolve({ ...livePrice, stale: true, price: 340 });
  assert.match(view.label(), /^Cached quote/);
  assert.equal(view.markup['pf-px'].textContent, '$345.87');
});

test('planned stream renewal reconnects without a fallback request', async () => {
  const view = profile();
  await view.resolve(livePrice);
  view.tick();
  view.connections[0].emit({ type: 'renew' });
  view.advance(999);
  assert.equal(view.connections[0].closed, true);
  assert.equal(view.connections.length, 1);
  view.advance(1);
  assert.equal(view.connections.length, 2);
  assert.equal(view.requests.length, 1);
});

test('browsers without EventSource receive current snapshots and retain the archived close on invalid data', async () => {
  const view = profile({ streaming: false });
  await view.resolve({ ...livePrice, price: null });
  assert.equal(view.markup['pf-px'].textContent, '$346.85');
  assert.equal(view.label(), 'AAPL. Close 3 Dec 2026.');
  view.advance(60_000);
  assert.equal(view.requests.length, 2);
  await view.resolve({ ...livePrice, source: undefined, time: null });
  assert.match(view.label(), /^Last available quote\..*Finnhub\.$/);
  assert.equal(view.connections.length, 0);
});

test('published controller is safe to reuse during archive imports', () => {
  assert.equal(adaptMarketEditionCompanyQuote(bundle), bundle);
  assert.doesNotMatch(bundle, /Price: Finnhub, live|Last price at the close of/);
  assert.throws(() => adaptMarketEditionCompanyQuote('changed upstream'), /archived company quote controller has changed/);
});

test('offline company preview preserves the dated archive without scheduling provider requests',()=>{
  const view=profile({archive:true});
  assert.equal(view.markup['pf-px'].textContent,'$346.85');
  assert.equal(view.connections.length,0);
  assert.equal(view.requests.length,0);
});
