import { datasetSymbol } from './korvnt-dataset-symbols.mjs';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { snapshot, dateLabel } from './korvnt-desk-samples.mjs';
import { korvntHeader, KORVNT_PRESENTATION_VERSION } from './public-pages/security.mjs';

const tools = ['positioning', 'insiders', 'predictions', 'power', 'attention', 'ships', 'orbit', 'jets'];
const korvnt = 'https://korvnt.no';
const nortivo = 'https://nortivo.no';
const collection = '/hedge-fund-data/';
const mark = '/assets/security-core/core-symbol.svg';
const caption = 'Compare futures positions, insider transactions, prediction markets and physical activity. Each figure includes its observation date.';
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

function sampleTime(date) {
  return '<time datetime="' + date.slice(0,10) + '">' + dateLabel(date) + '</time>';
}

function populateDirectory(html, snapshots) {
  const series = [];
  const tiles = /<a class="ls__t" href="\/hedge-fund-data\/([a-z]+)\/"[^>]*>(<small>[^<]+<\/small>)[\s\S]*?<\/a>/g;
  const heads = new Map(Array.from(html.matchAll(tiles), match => [match[1], match[2]]));
  if (heads.size !== tools.length || tools.some(tool => !heads.has(tool))) throw Error('Incomplete KORVNT dataset directory');
  const page = html.replace(tiles, () => {
    const tool = tools[series.length], heading = heads.get(tool);
    const { value, text, date, chart, title, source, preview } = snapshots.get(tool);
    const [type, values] = chart;
    if (!values.length || !values.every(Number.isFinite) || (preview.labels && preview.labels.length !== values.length) ||
        (preview.sites && (!preview.sites.length || preview.sites.some(site => !site.slice(1).every(Number.isFinite))))) {
      throw Error('Incomplete KORVNT observations for ' + tool);
    }
    series.push({ tool, type, values, date, ...preview });
    return '<a class="ls__t" href="/hedge-fund-data/' + tool + '/" title="' + source + ' · ' + title + '">' +
      datasetSymbol(tool) + heading + '<b>' + value + '</b><span>' + text + '</span><canvas aria-hidden="true"></canvas><em>' +
      source + '</em>' + sampleTime(date) + '</a>';
  });
  if (series.length !== tools.length) throw Error('Incomplete KORVNT snapshot directory');
  const payload = JSON.stringify(series).replaceAll('<', '\\u003c');
  return replaceAnchor(page, /(<script type="application\/json" id="hf-landing">)[^<]+/, (_, opening) => opening + payload);
}

const agentPreview = `
  <section class="hf-atlas" aria-label="Data agent previews" hidden>
    <div class="hf-readout">
      <div class="hf-control">
        <label class="hf-picker">
          <span id="hf-agent" aria-hidden="true"></span>
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m2 4 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>
          <select id="hf-choose" aria-label="Preview a data agent"></select>
        </label>
        <button type="button" aria-label="Previous agent" id="hf-prev"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12 5-5 5 5 5"/></svg></button>
        <button type="button" aria-label="Next agent" id="hf-next"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5"/></svg></button>
        <button type="button" id="hf-pause" aria-label="Pause motion">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 5v10m6-10v10"/><path d="m7 5 7 5-7 5z"/></svg>
        </button>
      </div>
      <div class="hf-observation" aria-live="polite" aria-atomic="true">
        <h2 id="hf-name"></h2>
        <p class="hf-total"><strong id="hf-value"></strong><span id="hf-unit"></span>
          <label class="hf-instrument" hidden>
            <span id="hf-contract-name"></span>
            <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m2 4 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>
            <select id="hf-contract" aria-label="Futures contract"></select>
          </label>
        </p>
        <p id="hf-caption"></p>
        <p id="hf-source"></p>
      </div>
      <a class="go" id="hf-open" href="#row">Open dataset${sectionArrow}</a>
    </div>
    <figure class="hf-figure">
      <div id="hf-window" hidden>
        <div role="group" class="hf-view" aria-label="Position chart">
          <button type="button" data-plot="net" aria-pressed="true">Net position</button>
          <button type="button" data-plot="both" aria-pressed="false">Long / short</button>
        </div>
        <div role="group" aria-label="Chart period">
          <button type="button" data-weeks="13" aria-label="13 weeks">13W</button>
          <button type="button" data-weeks="26" aria-label="26 weeks">26W</button>
          <button type="button" data-weeks="52" aria-label="52 weeks">52W</button>
        </div>
      </div>
      <div class="hf-plot">
        <canvas id="cv" aria-hidden="true"></canvas>
        <canvas id="hf-trace" aria-hidden="true"></canvas>
        <input id="hf-scrub" aria-label="Inspect observations" type="range" min="0" max="1" step="1">
      </div>
      <figcaption>
        <span id="hf-legend"></span>
        <div class="hf-counts" id="hf-counts" hidden><span>Long <b id="hf-long"></b></span><span>Short <b id="hf-short"></b></span><span>Net <b id="hf-net"></b></span></div>
        <span id="hf-reading"></span>
        <strong id="hf-amount"></strong>
      </figcaption>
    </figure>
  </section>`;

function rebrandPage(input, tool, styleVersion, snapshots, atlasVersion) {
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
      `<a class="market-edition-compact-terminal" href="${collection}#agent-${tool}" aria-label="Back to Hedge Fund Data">Data tools</a>`);
    const heading = /<(b|div)( class="ttl")? role="heading" aria-level="1"( id="ttl")?>([^<]*)<\/\1>/;
    html = replaceAnchor(html, heading, (_match, _tag, className, id = '', title) =>
      `<h1${className ?? ' class="hf-map-title"'}${id}>${title || 'Insiders and contracts'}</h1>`);
    const sample = snapshots.get(tool);
    html = html.replace('Largest moves today', 'Largest daily moves')
      .replace(/(assets\/hf\/(?:attention|predictions|jets)\.js\?v=)[^"]+/, '$1sample-2')
      .replace(/(src="\/hedge-fund-data\/[a-z]+\/data\.js\?v=)[^"]+/, (_, path) => path + sample.version);
    if (tool === 'positioning') {
      html = replaceAnchor(html, /<\/body>/, `<script defer src="${collection}atlas.js?v=${atlasVersion}"></script></body>`);
    }
    if (map) {
      html = replaceAnchor(html, /<h1 class="hf-map-title">[^<]+<\/h1>/,
        '<div class="hf-map-heading">$&<span class="hf-sample">' + sampleTime(sample.date) + '</span></div>');
    } else if (tool === 'predictions') {
      html = replaceAnchor(html, /<span>As of<\/span>/, '<span class="hf-sample">' + sampleTime(sample.date) + '</span>');
    }
    return replaceAnchor(html, /src="\/market-edition\/assets\/connections\.js(?:\?[^"]*)?"/,
      'src="/hedge-fund-data/connections.js?v=korvnt-1"');
  }

  html = replaceAnchor(html, /<body data-base="\/" class="has-scene">/, '<body data-base="/" class="hf-hub">');
  html = replaceAnchor(html, /<header class="site-header">[\s\S]*?<\/header>/, masthead);
  // The full-screen desks do not opt in to Andra's cross-document transition.
  // Use the local entrance animations throughout rather than a one-sided capture.
  html = html
    .replace(/<style>[^<]*@view-transition[^<]*<\/style>/, '')
    .replace(/<link rel="stylesheet" href="\/market-edition\/assets\/hf\/landing.css[^>]*>/, '')
    .replace(/<script src="\/market-edition\/assets\/space.js[^>]*><\/script>/, '')
    .replaceAll('What ships, jets, satellites, filings, bets and readers show, before it reaches the prices.', caption);
  html = replaceAnchor(html, /\/market-edition\/assets\/hf\/landing\.js\?v=[^"]+/, collection + 'atlas.js?v=' + atlasVersion);
  html = replaceAnchor(html, /<main id="main" class="ls">[\s\S]*?<nav class="ls__row" id="row" aria-label="Hedge Fund Data">/,
    `<main id="main">
    <div class="hf-sky" aria-hidden="true"></div>
    <header class="hf-intro"><h1>Hedge Fund Data</h1><a class="go" href="#row">Browse datasets${sectionArrow}</a></header>
${agentPreview}
    <nav class="ls__row" id="row" aria-label="Datasets" tabindex="-1">`);
  html = html.replaceAll('<small>Jets</small>', '<small>Corporate jets</small>')
    .replaceAll('<small>Predictions</small>', '<small>Prediction markets</small>')
    .replaceAll('<small>Insiders</small>', '<small>Insiders and contracts</small>')
    .replaceAll('<small>From orbit</small>', '<small>Satellite heat</small>')
    .replaceAll('<small>Power</small>', '<small>Power and passengers</small>');
  html = populateDirectory(html, snapshots);
  return replaceAnchor(html, /<\/main>/, `</main>\n${landingFooter}`);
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
  const atlas = await readFile(new URL('./korvnt-hedge-fund-atlas.js', import.meta.url));
  const atlasVersion = createHash('sha256').update(atlas).digest('hex').slice(0, 10);
  const styleVersion = createHash('sha256').update(style).digest('hex').slice(0, 10);
  const snapshots = new Map(await Promise.all(tools.map(async tool => {
    const bytes = await readFile(path.join(suite, tool, 'data.js'));
    const data = JSON.parse(bytes.toString().trim().replace(/^window\.HFDATA\s*=\s*/, '').replace(/;$/, ''));
    const version = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
    return [tool, { ...snapshot(tool, data), bytes, version }];
  })));
  await Promise.all(['', ...tools].map(async tool => {
    const inputDir = path.join(suite, tool);
    const outputDir = path.join(output, tool);
    const html = await readFile(path.join(inputDir, 'index.html'), 'utf8');
    await mkdir(outputDir, { recursive: true });
    await writeFile(path.join(outputDir, 'index.html'), rebrandPage(html, tool, styleVersion, snapshots, atlasVersion));
    if (tool) await writeFile(path.join(outputDir, 'data.js'), snapshots.get(tool).bytes);
  }));
  await Promise.all([
    copyFile(path.join(suite, 'cx.js'), path.join(output, 'cx.js')),
    writeFile(path.join(output, 'shell.css'), style),
    writeFile(path.join(output, 'atlas.js'), atlas),
    readFile(path.join(marketEdition, 'assets', 'connections.js'), 'utf8')
      .then(source => writeFile(path.join(output, 'connections.js'), adaptConnections(source))),
  ]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await buildKorvntHedgeFundData(fileURLToPath(new URL('../dist', import.meta.url)));
}
