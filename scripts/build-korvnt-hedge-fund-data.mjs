import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { korvntHeader, KORVNT_PRESENTATION_VERSION } from './public-pages/security.mjs';

const tools = ['ships', 'orbit', 'jets', 'attention', 'predictions', 'positioning', 'insiders', 'power'];
const korvnt = 'https://korvnt.no';
const nortivo = 'https://nortivo.no';
const collection = '/hedge-fund-data/';
const mark = '/assets/security-core/core-symbol.svg';
const caption = 'Shipping, aviation, satellite observations and market positions. Each dataset includes its source and date.';
// Andra Markets V2 site/index.html uses this arrow in its section links.
const sectionArrow = '<svg class="arr" viewBox="0 0 64 10" aria-hidden="true"><path d="M0 5h62M57 1l5 4-5 4" fill="none" stroke="currentColor" stroke-width="1"/></svg>';

const snapshotCopy = new Map([
  ['Vessels at sea from live AIS, and how many cross each of the world\'s 28 chokepoints a day.',
    'Vessel positions from an AIS snapshot and daily counts at 28 shipping chokepoints.'],
  ['Business jets in the air now, by maker, and the airfields they use.',
    'A dated snapshot of business jets by manufacturer and the airfields they use.'],
  ['Fires, gas flares and industrial heat seen by satellite in the last 24 hours, and the night lights of thirteen places.',
    'Dated satellite observations of fires, gas flares, industrial heat and night lights.'],
  ['Live map of ships and the world\'s shipping chokepoints', 'Map of a vessel position snapshot and shipping chokepoints'],
  ['Live map of business jets', 'Map of a business jet position snapshot'],
  ['Aircraft by region, now', 'Aircraft by region in the snapshot'],
  ['business jets heard now', 'business jets in the snapshot'],
  ['vessels at sea</span>', 'vessels in the snapshot</span>'],
  ['lower 48, now', 'Lower 48 demand snapshot'],
]);

const masthead = `<div class="hf-masthead ks-site" id="top">${korvntHeader('en', { dataPage: true })}</div>`;

const landingFooter = `<footer class="hf-footer">
  <a href="/en/">KORVNT</a>
  <nav aria-label="Footer">
    <a href="/live-markets/">Live Markets</a>
    <a href="${nortivo}/legal/">Market data terms</a>
    <a href="${nortivo}/privacy/">Privacy</a>
  </nav>
</footer>`;

function replaceAnchor(markup, pattern, replacement) {
  if (!pattern.test(markup)) throw new Error(`Hedge Fund Data source markup changed: ${pattern}`);
  return markup.replace(pattern, replacement);
}

function rebrandPage(input, tool, styleVersion) {
  let html = input
    .replace(/(<title>[^<]+): Nortivo<\/title>/, '$1 · KORVNT</title>')
    .replace(/(<meta property="og:title" content="[^"]+): Nortivo">/, '$1 · KORVNT">')
    .replaceAll(nortivo + collection, korvnt + collection)
    .replace('property="og:site_name" content="Nortivo"', 'property="og:site_name" content="KORVNT"')
    .replace(nortivo + '/assets/nortivo-hero.webp', korvnt + '/assets/security-core/aperture-1586.jpg')
    .replace('content="Nortivo market research"', 'content="KORVNT Hedge Fund Data"')
    .replaceAll('/assets/brand/nortivo-approved.png', mark)
    .replace(/(<link rel="(?:icon|apple-touch-icon)" href="[^"]+") type="image\/png"/g, '$1 type="image/svg+xml"')
    .replace(/<link rel="alternate" type="application\/rss\+xml"[^>]*>\n?/g, '')
    .replace(/<script src="\/market-edition\/assets\/consent\.js(?:\?[^"]*)?" defer><\/script>/g, '');
  html = replaceAnchor(html, /<\/head>/, `<link rel="stylesheet" href="/assets/security-core/styles.css?v=${KORVNT_PRESENTATION_VERSION}">
<link rel="stylesheet" href="/assets/security-core/type.css">
<link rel="stylesheet" href="${collection}shell.css?v=${styleVersion}">
<script defer src="/assets/security-core/preview.js?v=${KORVNT_PRESENTATION_VERSION}"></script>
</head>`);
  for (const [before, after] of snapshotCopy) html = html.replaceAll(before, after);

  if (tool) {
    const map = ['ships', 'jets', 'orbit'].includes(tool);
    html = replaceAnchor(html, /<body data-base="\/">/,
      `<body data-base="/" class="hf-tool hf-tool--${map ? 'map' : 'desk'}">`);
    html = replaceAnchor(html, /<a class="skip" href="#main">Skip to content<\/a>/, `$&\n${masthead}`);
    const brand = /<a class="(?:fn|opt market-edition-compact-brand)"[^>]*><img[^>]+>Nortivo<\/a>/;
    const terminal = /<a class="market-edition-compact-terminal"[^>]*>Terminal<\/a>/;
    html = replaceAnchor(html, brand, '');
    html = replaceAnchor(html, terminal,
      `<a class="market-edition-compact-terminal" href="${collection}" aria-label="Back to Hedge Fund Data">Data tools</a>`);
    const heading = /<(b|div)( class="ttl")? role="heading" aria-level="1"( id="ttl")?>([^<]*)<\/\1>/;
    html = replaceAnchor(html, heading, (_match, _tag, className, id = '', title) =>
      `<h1${className ?? ' class="hf-map-title"'}${id}>${title || 'Insiders and contracts'}</h1>`);
    return replaceAnchor(html, /src="\/market-edition\/assets\/connections\.js(?:\?[^"]*)?"/,
      'src="/hedge-fund-data/connections.js?v=korvnt-1"');
  }

  html = replaceAnchor(html, /<body data-base="\/" class="has-scene">/,
    '<body data-base="/" class="has-scene hf-hub">');
  html = replaceAnchor(html, /<header class="site-header">[\s\S]*?<\/header>/, masthead);
  html = html
    .replace(/(landing\.js)\?v=[^"]+/, '$1?v=korvnt-motion-1')
    .replaceAll('What ships, jets, satellites, filings, bets and readers show, before it reaches the prices.', caption);
  // Keep the map and its positioned labels together, below the reading area.
  html = replaceAnchor(html, /<main id="main" class="ls">/, '<main id="main">');
  html = replaceAnchor(html, /(<canvas id="cv"[^>]*><\/canvas>)\s*<header class="ls__head">[\s\S]*?<\/header>/,
    `<header class="hf-intro"><h1>Hedge Fund Data</h1><p>${caption}</p><a class="go" href="#row">Browse datasets${sectionArrow}</a></header>
    <div class="ls">$1`);
  html = replaceAnchor(html, /<nav class="ls__row" id="row" aria-label="Hedge Fund Data">/,
    '<nav class="ls__row" id="row" aria-label="Datasets" tabindex="-1">');
  html = html.replaceAll('<small>Jets</small>', '<small>Corporate jets</small>')
    .replaceAll('<small>Predictions</small>', '<small>Prediction markets</small>')
    .replaceAll('<small>Insiders</small>', '<small>Insiders and contracts</small>')
    .replaceAll('<small>Power</small>', '<small>Power and passengers</small>');
  return replaceAnchor(html, /<\/main>/, `</div></main>\n${landingFooter}`);
}

function adaptConnections(source) {
  // The drawer is shared with other Nortivo pages. Only the KORVNT
  // bundle points application links across domains and removes the embed.
  let drawer = replaceAnchor(source, /const d=document\.body/,
    'const companyOrigin = location.hostname === "korvnt.localhost" || location.hostname === "security.localhost" ? "http://nortivo.localhost:" + location.port : "https://nortivo.no";\nconst d=document.body');
  drawer = drawer
    .replace(/\$\{d\}(?=companies\/|research\/|reports\/)/g, '${companyOrigin}/')
    .replaceAll('${d}live-markets/', '/live-markets/')
    .replaceAll('What the rest of Nortivo shows', 'Related data from KORVNT and Nortivo')
    .replaceAll('what the rest of Nortivo shows', 'related data from KORVNT and Nortivo')
    .replaceAll('Every figure is measured, dated and from the section named beside it. Nortivo draws no conclusion from them and forecasts nothing.',
      'Each figure names its source and date. The data describes historical observations.');
  drawer = replaceAnchor(drawer, /<div class="cx-chart">[\s\S]*?<\/p>(?=\$\{N\(t\)\})/,
    '<p class="cx-by"><a href="https://www.tradingview.com/chart/?symbol=${encodeURIComponent(t.tv)}" rel="noopener noreferrer nofollow" target="_blank">Open ${a(t.tvn||t.title)} chart on TradingView &#8599;</a></p>');
  return replaceAnchor(drawer, /;const n=c\.querySelector\("\.cx-chart"\);[\s\S]*?(?=}function I\(e\))/, ';w(c,e),c.scrollTop=0');
}

export async function buildKorvntHedgeFundData(distDir) {
  const marketEdition = path.join(distDir, 'market-edition');
  const suite = path.join(marketEdition, 'hedge-fund-data');
  const output = path.join(distDir, 'hedge-fund-data');
  const style = await readFile(new URL('./korvnt-hedge-fund-data.css', import.meta.url));
  const styleVersion = createHash('sha256').update(style).digest('hex').slice(0, 10);
  await Promise.all(['', ...tools].map(async tool => {
    const inputDir = path.join(suite, tool);
    const outputDir = path.join(output, tool);
    const html = await readFile(path.join(inputDir, 'index.html'), 'utf8');
    await mkdir(outputDir, { recursive: true });
    await writeFile(path.join(outputDir, 'index.html'), rebrandPage(html, tool, styleVersion));
    if (tool) await copyFile(path.join(inputDir, 'data.js'), path.join(outputDir, 'data.js'));
  }));
  await Promise.all([
    copyFile(path.join(suite, 'cx.js'), path.join(output, 'cx.js')),
    writeFile(path.join(output, 'shell.css'), style),
    readFile(path.join(marketEdition, 'assets', 'connections.js'), 'utf8')
      .then(source => writeFile(path.join(output, 'connections.js'), adaptConnections(source))),
  ]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await buildKorvntHedgeFundData(fileURLToPath(new URL('../dist', import.meta.url)));
}
