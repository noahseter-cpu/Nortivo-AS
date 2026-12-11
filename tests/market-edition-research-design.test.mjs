import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
