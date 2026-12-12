import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { restoreToolFigures } from '../scripts/market-edition-research-design.mjs';
import { brandMarketHtml } from '../scripts/market-edition-brand.mjs';

// The recovered figure controller keyed its catalogue by a sibling link, while
// every imported link includes the public collection prefix.
test('tool illustrations resolve the same key from archive, localized and imported URLs', () => {
  const originalLookup = 'r.getAttribute("href").replace(/\\//g,"")';
  const readKey = new Function('r', 'return ' + restoreToolFigures(originalLookup));
  for (const path of ['/lab/black-scholes/', '/en/lab/black-scholes/', '/lab/black-scholes/?via=tools#chart']) {
    assert.equal(readKey(new URL(path, 'https://nortivo.no')), 'black-scholes');
  }
});

test('the simulator cover, canonical and social preview identify the game that actually runs', async () => {
  const pages = [
    ['guess-the-fed', 'Panic Test', 'panic-test', 'Guess the Fed', 'fed-config'],
    ['portfolio-builder', 'Guess the Fed', 'guess-the-fed', 'Portfolio Builder', 'pb-config'],
  ];
  for (const [slug, wrongTitle, wrongSlug, title, config] of pages) {
    const relative = 'simulators/' + slug + '/index.html';
    const captured = '<title>' + wrongTitle + ': Andra Markets Simulators</title><link rel="canonical" href="https://andramarkets.com/simulators/' +
      wrongSlug + '/"><meta property="og:url" content="https://andramarkets.com/simulators/' + wrongSlug + '/"><meta name="description" content="Wrong game"><h1 class="sim-title">' + wrongTitle + '</h1>';
    const transformed = brandMarketHtml(captured, relative);
    const shipping = await readFile(new URL('../dist/market-edition/' + relative, import.meta.url), 'utf8');
    for (const page of [transformed, shipping]) {
      assert.ok(page.includes('<h1 class="sim-title">' + title + '</h1>'));
      assert.ok(page.includes('<title>' + title + ': Nortivo Simulators</title>'));
      assert.ok(page.includes('<link rel="canonical" href="https://nortivo.no/simulators/' + slug + '/">'));
      assert.ok(page.includes('<meta property="og:url" content="https://nortivo.no/simulators/' + slug + '/">'));
      assert.ok(!page.includes('content="Wrong game"'));
    }
    assert.ok(shipping.includes('id="' + config + '"'));
  }
});

const edition = new URL('../dist/market-edition/', import.meta.url);
const read = path => readFile(new URL(path, edition), 'utf8');

test('daily notes, FX analyses and charts can be read in both date directions', async () => {
  for (const collection of ['reports', 'fx', 'chart-of-the-day']) {
    const dates = (await readdir(new URL(collection + '/', edition))).filter(name => /^\d{4}-\d\d-\d\d$/.test(name)).sort();
    assert.ok(dates.length > 1);
    for (const [i, day] of dates.entries()) {
      const page = await read(collection + '/' + day + '/index.html');
      for (const adjacent of [dates[i - 1], dates[i + 1]].filter(Boolean)) {
        assert.ok(page.includes('href="/' + collection + '/' + adjacent + '/"'), collection + ' ' + day + ' → ' + adjacent);
      }
    }
  }
});

test('coin comparisons use complete series for the displayed date and indexed coin pages', async () => {
  const compare = await read('crypto/compare/index.html');
  const index = await read('assets/search-index.js');
  const { coins, today, logo } = JSON.parse(compare.match(/id="cp-data">([^<]+)</)[1]);
  assert.equal(logo, '/assets/brand/nortivo-approved.png');
  assert.equal(new Set(coins.map(coin => coin.id)).size, coins.length);
  for (const { id, t0 } of coins) {
    const { s, p } = JSON.parse(await read('crypto/compare/data/' + id + '.json'));
    assert.equal(s, t0, id);
    assert.equal(Date.parse(s) + (p.length - 1) * 86_400_000, Date.parse(today), id);
    assert.ok(index.includes('"crypto/' + id + '/"'), id);
    const coin = await read('crypto/' + id + '/index.html');
    assert.ok(!coin.includes('Archived snapshot'), id);
  }
});

test('the company directory dates each price and keeps its US quotes consistent with the detail chart', async () => {
  const directory = await read('companies/index.html');
  const entries = [...directory.matchAll(/<tr [^>]*data-t="([^"]+)"[^>]*>(.*?)<\/tr>/g)];
  assert.ok(entries.length > 0);
  for (const [, ticker, row] of entries) {
    assert.match(row, /data-label="Close">[^<]+<time datetime="\d{4}-\d\d-\d\d">/, ticker);
  }
  for (const slug of ['aapl', 'brk-b']) {
    const detail = await read('companies/' + slug + '/index.html');
    const { t, hist, latestQuote } = JSON.parse(detail.match(/id="co-data">([^<]+)</)[1]);
    const symbol = t.replace(/-([A-Z])$/, '.$1');
    const row = entries.find(([, ticker]) => ticker === symbol)[2];
    const displayed = detail.match(/id="pf-px">([^<]+)</)[1];
    assert.ok(row.includes('data-label="Close">' + displayed + ' '), symbol);
    if (latestQuote) {
      assert.equal(latestQuote.t, symbol);
      assert.equal(latestQuote.currency, 'USD');
      assert.equal(Number(displayed.replace(/[$,]/g, '')), Number(latestQuote.price.toFixed(2)));
      const day = new Date(latestQuote.time * 1000).toLocaleDateString('sv-SE', { timeZone: 'America/New_York' });
      assert.ok(day > hist.at(-1)[0]);
      assert.ok(row.includes('datetime="' + day + '"'));
    }
  }
});
