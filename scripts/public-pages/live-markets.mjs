import { LIVE_MARKETS_SYMBOL } from '../../netlify/routing/live-markets-symbol.mjs';
import { readFileSync } from 'node:fs';
import { priceChart } from '../korvnt-price-chart.mjs';
import { korvntHeader, KORVNT_PRESENTATION_VERSION } from './security.mjs';
import { readKorvntSnapshot } from '../korvnt-monitor.mjs';
import { researchCompanies } from '../../dist/assets/invest/research-directory.mjs';

export const LIVE_MARKETS_CONTROLLERS = Object.freeze(['consent', 'site', 'markets', 'connections']);

// Offer a dated, first-party market view while the external widgets are off.
function positioningPreview() {
  const { cot } = readKorvntSnapshot('positioning');
  const names = ['E-mini S&P 500', 'E-mini Nasdaq-100', 'WTI crude oil', 'Gold', 'Euro', 'Bitcoin'];
  // Align by report date so a missing week never shifts the comparison.
  const series = names.map(name => {
    const rows = cot.find(item => item.n === name)?.w || [];
    return { name, values: new Map(rows.filter(row => Number.isFinite(row[4])).map(row => [row[0], row[4]])) };
  }).filter(item => item.values.size);
  if (!series.length) return '';
  const dates = [...series[0].values.keys()].filter(day => series.every(item => item.values.has(day))).sort().slice(-26);
  if (dates.length < 2) return '';
  const date = new Date(dates.at(-1) + 'T00:00:00Z');
  const iso = date.toISOString().slice(0, 10);
  const label = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const charts = series.map(({ name, values }) => {
    const weeks = dates.map(day => values.get(day));
    const position = weeks.at(-1);
    return `<figure><figcaption>${name.replace('&', '&amp;')}<b>${position > 0 ? '+' : ''}${position.toFixed(1)}%</b></figcaption>
      <div class="ks-plot"><canvas data-ks-series="${weeks.join(',')}" aria-hidden="true"></canvas></div></figure>`;
  });
  return `<section class="lm-positioning" aria-labelledby="lm-cot-title" data-ks-dates="${dates.join(',')}">
    <div><h2 id="lm-cot-title">Futures positioning</h2><p>CFTC · <time datetime="${iso}">${label}</time></p></div>
    <p>Speculators’ net positions as a share of open interest over ${dates.length} weeks.</p>
    <div class="lm-positioning-charts">${charts.join('')}</div>
    <a href="/hedge-fund-data/positioning/">Explore all futures positions <span aria-hidden="true">→</span></a>
  </section>`;
}

export function archivedLiveMarketsPage(original) {
  const company = 'https://nortivo.no';
  const portal = 'https://korvnt.no/live-markets/';
  const archiveHeader = /<header class="site-header">[\s\S]*?<\/header>/;
  const search = original.match(/<button class="search-btn"[^>]*>[\s\S]*?<\/button>/)?.[0];
  if (!archiveHeader.test(original) || !search) throw new Error('The archived Live Markets header changed');
  const masthead = `<div class="hf-masthead ks-site">${korvntHeader('en', { dataPage: true })}</div>`;
  const assets = '/assets/security-core/';
  return original
    .replace(archiveHeader, '')
    .replaceAll(company + '/live-markets/', portal)
    .replace('<body data-base="/"', `<body id="top" data-base="/" data-company-base="${company}/"`)
    .replace('class="has-scene"', 'class="has-scene lm-korvnt"')
    .replace(/href="\/(?!\/|assets\/|market-edition\/|hedge-fund-data\/)([^"]*)"/g, (_, route) => `href="${company}/${route}"`)
    .replaceAll('Live Markets: Nortivo', 'Live Markets · KORVNT')
    .replace('property="og:site_name" content="Nortivo"', 'property="og:site_name" content="KORVNT"')
    .replace(/(<link rel="(?:icon|apple-touch-icon)" href=")\/assets\/brand\/nortivo-approved\.png/g,
      `$1${assets}core-symbol.svg`)
    .replace('core-symbol.svg" type="image/png"', 'core-symbol.svg" type="image/svg+xml"')
    .replace('</head>', `<link rel="stylesheet" href="${assets}styles.css?v=${KORVNT_PRESENTATION_VERSION}">
<link rel="stylesheet" href="${assets}type.css">
<link rel="stylesheet" href="/live-markets/shell.css?v=korvnt-prices-2">
<script defer src="${assets}preview.js?v=${KORVNT_PRESENTATION_VERSION}"></script>
</head>`)
    .replace(/<a class="skip" href="#main">Skip to content<\/a>/, `$&\n${masthead}`)
    .replace('<section class="lm-sec reveal" aria-labelledby="lm-chart">',
      '<div id="lm-chart">' + priceChart() + '\n    <section class="lm-sec reveal" aria-labelledby="lm-tv-chart">')
    .replace('<h2 id="lm-chart">', '<h2 id="lm-tv-chart">')
    .replace('<section class="lm-sec cx cx-root"', '</div>\n    ' + positioningPreview() + '\n    <section class="lm-sec cx cx-root"')
    .replace('<a class="brand" href="https://nortivo.no/" aria-label="Nortivo, home">', '<a class="brand" href="/en/" aria-label="KORVNT home">')
    .replaceAll('src="/assets/brand/nortivo-approved.png"', 'src="/assets/security-core/core-symbol.svg"')
    .replace('<span class="brand__name">Nortivo</span>', '<span class="brand__name">KORVNT</span>')
    .replace('Research on US and global markets.', 'Market research and cybersecurity.')
    .replace('href="https://nortivo.no/contact/">Contact us', 'href="/en/#needs">Contact KORVNT')
    .replace(/<h1 class="page__title">Live Markets<\/h1>/, `<div class="lm-site-heading">$&${search}</div>`)
    .replace(/src="\/market-edition\/assets\/(consent|site|markets|connections)\.js(?:\?[^"]*)?"/g,
      (_, name) => `src="/live-markets/${name}.js?v=korvnt-prices-2"`)
    .replace("Indices, shares, currencies, commodities, bonds and crypto as they trade, on TradingView's charts.",
      "Track indices, shares, currencies, commodities, bonds and crypto. Some exchanges report delayed prices.")
    .replace(/\s*<p class="tv-ask">[\s\S]*?<\/p>/, '')
    .replace("Live Markets needs JavaScript: its quotes and charts are drawn by TradingView's widgets.",
      "The daily closing prices are shown above. Interactive charts require JavaScript.");
}

// The desk keeps the archived UI but sends company search and consent links
// back to Nortivo. Its own copies leave the other archive pages untouched.
const requestedSymbol = `function requestedLiveMarketsSymbol(){
  var symbols = new URL(location.href).searchParams.getAll("symbol");
  if (symbols.length === 1 && ${LIVE_MARKETS_SYMBOL}.test(symbols[0])) return symbols[0];
}`;
const relocatedSource = {
  site: [
    ['s.setAttribute("data-href",Ue+o.it.u)', 's.setAttribute("data-href",(document.body.dataset.companyBase||Ue)+o.it.u)'],
  ],
  consent: [
    ['b=p.getAttribute("data-base")||""', 'b=p.dataset.companyBase||p.getAttribute("data-base")||""'],
    // No third-party resource is requested on first visit. Keep the existing
    // preferences dialog and saved decisions, without an unsolicited banner.
    ['function x(){i||', 'function x(){if(document.querySelector(".lm-prices"))return;i||'],
  ],
  markets: [
    ['(document.body.getAttribute("data-base")||"")+"companies/go/"',
      '(document.body.dataset.companyBase||document.body.getAttribute("data-base")||"")+"companies/go/"'],
    ['J(l.chart.symbol,!1)', 'J(requestedLiveMarketsSymbol()||"NASDAQ:AAPL",!1)'],
    ['window.AndraMarkets={', 'document.addEventListener("korvnt:price",e=>{if(!O()&&' + LIVE_MARKETS_SYMBOL + '.test(e.detail))J(e.detail,!1)}),window.AndraMarkets={'],
    ['function J(t,e){', requestedSymbol + '\nfunction J(t,e){'],
  ],
  connections: [
    ['t&&t.getAttribute("data-tv-symbol")&&e(t.getAttribute("data-tv-symbol"))',
      't&&requestedLiveMarketsSymbol()&&t.getAttribute("data-tv-symbol")&&e(t.getAttribute("data-tv-symbol"))'],
  ],
};

export function archivedLiveMarketsController(name, original) {
  let source = original;
  for (const [before, after] of relocatedSource[name]) {
    if (!source.includes(before)) throw new Error(`The archived Live Markets ${name} controller changed: ${before}`);
    source = source.replace(before, after);
  }
  if (name === 'markets') return source + '\n' + readFileSync(new URL('../korvnt-price-chart.js', import.meta.url), 'utf8');
  return name === 'connections' ? requestedSymbol + '\n' + source : source;
}


const html = value => String(value).replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const chart = 'https://www.tradingview.com/chart/';
const provider = 'https://www.tradingview.com/';
const markets = [
  ['indices', 'Indices', 'Indekser', [
    ['FOREXCOM:SPXUSD', 'S&P 500'], ['FOREXCOM:NSXUSD', 'Nasdaq 100'],
    ['OANDA:EU50EUR', 'Euro Stoxx 50'], ['OANDA:DE30EUR', 'DAX'], ['OANDA:JP225USD', 'Nikkei 225'],
  ]],
  ['stocks', 'Stocks', 'Aksjer', [
    ['NASDAQ:NVDA', 'NVIDIA'], ['NASDAQ:AAPL', 'Apple'], ['NASDAQ:MSFT', 'Microsoft'],
    ['NASDAQ:AMZN', 'Amazon'], ['NASDAQ:GOOGL', 'Alphabet'], ['NASDAQ:META', 'Meta'], ['NASDAQ:TSLA', 'Tesla'],
  ]],
  ['fx', 'Currencies', 'Valuta', [
    ['FX_IDC:EURUSD', 'EUR/USD'], ['FX_IDC:GBPUSD', 'GBP/USD'], ['FX_IDC:USDJPY', 'USD/JPY'],
    ['FX_IDC:EURNOK', 'EUR/NOK'], ['FX_IDC:USDNOK', 'USD/NOK'],
  ]],
  ['commodities', 'Commodities', 'Råvarer', [
    ['OANDA:XAUUSD', 'Gold', 'Gull'], ['TVC:UKOIL', 'Brent'], ['TVC:USOIL', 'WTI'],
    ['OANDA:XAGUSD', 'Silver', 'Sølv'],
  ]],
  ['bonds', 'Bonds', 'Obligasjoner', [
    ['EUREX:FGBL1!', 'Bund 10Y'], ['EUREX:FGBM1!', 'Bobl 5Y'], ['NASDAQ:TLT', 'US Treasuries 20Y+'],
  ]],
  ['crypto', 'Crypto', 'Krypto', [
    ['BITSTAMP:BTCUSD', 'Bitcoin'], ['BITSTAMP:ETHUSD', 'Ether'], ['COINBASE:SOLUSD', 'Solana'],
  ]],
];
const topSymbols = ['FOREXCOM:SPXUSD', 'FOREXCOM:NSXUSD', 'OANDA:EU50EUR', 'FX_IDC:EURNOK', 'OANDA:XAUUSD', 'BITSTAMP:BTCUSD'];

export function liveMarketsPage(lang) {
  const t = (en, nb) => lang === 'nb' ? nb : en;
  const base = `/${lang}/`;
  const route = `${base}live-markets/`;
  const title = t('Live Markets', 'Markeder');
  const desc = t('Track indices, stocks, FX, commodities, bonds and crypto with charts, quotes and market data from TradingView.',
    'Følg indekser, aksjer, valuta, råvarer, obligasjoner og krypto med kursgrafer og markedsdata fra TradingView.');
  const brand = `<a class="lm-brand" href="${base}" aria-label="Nortivo Invest"><img src="/assets/brand/nortivo-approved.png" width="36" height="36" alt=""><strong>NORTIVO</strong><span>Invest</span></a>`;
  const tvLink = (text, href = provider, more = '') => `<a href="${html(href)}" target="_blank" rel="noopener noreferrer${more}">${text}</a>`;
  const chartLink = symbol => `${chart}?symbol=${encodeURIComponent(symbol)}`;
  const marketGroups = markets.map(([id, en, nb, entries]) => ({
    id, title: t(en, nb), symbols: entries.map(([symbol, name, translated]) => ({ symbol, name: t(name, translated || name) })),
  }));
  const directory = marketGroups.flatMap(group => group.symbols);
  const headline = topSymbols.map(symbol => directory.find(entry => entry.symbol === symbol));
  const source = t('TradingView data', 'Data fra TradingView');
  const openSource = t('Open on TradingView', 'Åpne i TradingView');
  const loading = t('Connecting to TradingView…', 'Kobler til TradingView …');
  const widget = (kind, label, config = {}, more = {}) => `<div class="lm-widget lm-widget--${more.size || kind}" data-lm-widget="${kind}" data-title="${html(label)}" data-options="${html(JSON.stringify(config))}"${more.follow ? ' data-follow' : ''}${more.eager ? ' data-eager' : ''}>
    <div class="lm-widget-frame" data-widget-frame><p data-widget-placeholder>${loading}</p></div>
    <div class="lm-widget-source">${tvLink(more.primaryLabel || openSource, more.href, ' nofollow')}<button type="button" data-widget-retry hidden aria-label="${html(t('Retry loading', 'Prøv å laste på nytt'))}: ${html(label)}">${t('Retry', 'Prøv igjen')}</button></div>
  </div>`;
  const section = (id, title, desc, contents) => `<section class="lm-section" id="${id}" aria-labelledby="${id}-title"><header class="lm-section-head"><h2 id="${id}-title">${title}</h2>${desc ? `<p>${desc}</p>` : ''}</header>${contents}</section>`;
  const nav = [
    ['chart', t('Chart', 'Graf')], ['quotes', t('Quotes', 'Kurser')], ['movers', t('Movers & news', 'Kursbevegelser og nyheter')],
    ['heatmap', t('Heatmaps', 'Varmekart')], ['currencies', t('FX', 'Valuta')], ['screener', t('Screener', 'Aksjefilter')],
  ];
  const indicatorOptions = [
    ['ma50', 'MA 50'], ['ma200', 'MA 200'], ['bollinger', 'Bollinger'], ['rsi', 'RSI'], ['macd', 'MACD'],
  ];
  const symbolInput = `<form class="lm-search" data-lm-search data-lm-pending inert role="search"><label for="lm-symbol">${t('Enter a ticker','Søk etter ticker')}</label><div><input id="lm-symbol" type="search" name="symbol" placeholder="NASDAQ:NVDA" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="32" required><button type="submit">${t('Show', 'Vis')}</button></div></form>`;
  const chartCells = [headline[0], headline[1], headline[4], headline[5]].map(({symbol,name}, index) =>
    `<div class="lm-chart-cell" data-chart-cell data-symbol="${symbol}"${index ? ' hidden' : ''}><div class="lm-chart-label"><span data-chart-label>${html(name)}</span><small data-chart-ticker>${symbol}</small>${index ? `<button type="button" data-promote-chart>${t('Focus chart','Fokuser graf')}</button>` : ''}</div>${widget('advanced-chart', `${title} · ${name}`, { symbol }, { href: chartLink(symbol), follow: index === 0, size: 'chart' })}</div>`).join('');
  const panelOptions = (field, entries, label) => `<label class="lm-widget-control" data-lm-pending inert>${label}<select name="${field}" data-widget-option>${entries.map(([value, name, kind]) => `<option value="${value}"${kind ? ` data-widget-kind="${kind}"` : ''}>${name}</option>`).join('')}</select></label>`;
  const panelWithOptions = (field, entries, label, mount) => `<div class="lm-widget-switch" data-widget-switch>${panelOptions(field, entries, label)}${mount}</div>`;

  return `<!doctype html>
<html lang="${lang}"><head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="theme-color" content="#08090b"><meta name="description" content="${html(desc)}">
  <title>${title} — Nortivo Invest</title><link rel="icon" href="/assets/brand/nortivo-approved.png">
  <link rel="canonical" href="https://invest.nortivo.no${route}">
  <link rel="alternate" hreflang="en" href="https://invest.nortivo.no/en/live-markets/">
  <link rel="alternate" hreflang="nb" href="https://invest.nortivo.no/nb/live-markets/">
  <link rel="stylesheet" href="/assets/market-edition-type.css">
  <link rel="stylesheet" href="/assets/invest/live-markets.css?v=2">
  <link rel="stylesheet" href="/assets/invest-sections.css">
  <script type="module" src="/assets/invest/live-markets.js?v=2"></script>
<link rel="stylesheet" href="/assets/invest/interiors.css?v=1"><script defer src="/assets/invest/interior-motion.js?v=1"></script></head><body class="lm-site">
  <a class="lm-skip" href="#main">${t('Skip to content','Hopp til innhold')}</a>
  <header class="lm-header">
    <div class="lm-wrap lm-header-inner">${brand}
      <nav class="lm-primary" aria-label="${t('Main navigation', 'Hovedmeny')}">
        <a href="${route}" aria-current="page">${title}</a><a href="${base}research/">${t('Research','Analyse')}</a><a href="${base}terminal/">Terminal Pro</a>
      </nav>
      <nav class="lm-language" aria-label="${t('Language', 'Språk')}">${['nb','en'].map(l => `<a href="/${l}/live-markets/" lang="${l}" hreflang="${l}"${l === lang ? ' aria-current="true"' : ''}>${l === 'en' ? 'EN' : 'NO'}</a>`).join('')}</nav>
    </div>
  </header>
  <main id="main" data-live-markets data-config="${html(JSON.stringify({ marketGroups, directory, researchCompanies: researchCompanies.map(({ symbol }) => symbol) }))}">
    <div class="lm-tape">${widget('ticker-tape', t('Global market ticker', 'Globale kurser'), { symbols: headline.map(({ symbol, name }) => ({ proName: symbol, title: name })), showSymbolLogo: true, displayMode: 'regular' }, { eager: true, size: 'tape', href: 'https://www.tradingview.com/markets/', primaryLabel: source })}</div>
    <div class="lm-hero"><div class="lm-wrap lm-hero-inner">
      <div><p class="iv-page-kicker">Nortivo Invest / ${t('Markets','Markeder')}</p><h1>${title}</h1><p>${t('From global indices to the Oslo krone, see what is moving and go straight to the chart.','Se hva som beveger seg fra globale indekser til den norske kronen, og gå rett til kursgrafen.')}</p></div>
      <p class="lm-data-source">${tvLink(source, provider, ' nofollow')}<br>${t('Timing depends on the venue and your data access.', 'Oppdateringstiden avhenger av handelsplassen og datatilgangen.')}</p>
    </div></div>
    <div class="lm-wrap lm-desk">
      <nav class="lm-jump" aria-label="${t('Market sections','Markedsseksjoner')}">${nav.map(([id, label]) => `<a href="#${id}">${label}</a>`).join('')}</nav>
      <section class="lm-mini-grid" aria-label="${t('Global benchmarks', 'Globale referanser')}">
        ${headline.map(({ symbol, name }) => `<div class="lm-mini"><a class="lm-mini-select" href="?symbol=${encodeURIComponent(symbol)}#chart" data-symbol-pick="${symbol}">${html(name)} <span aria-hidden="true">↘</span></a>${widget('mini-symbol-overview', name, { symbol, dateRange: '1D', chartOnly: false, noTimeScale: true, trendLineColor: '#c3b9ff', underLineColor: '#2a2448' }, { size: 'mini', href: chartLink(symbol), primaryLabel: 'TradingView' })}</div>`).join('')}
      </section>
      ${section('chart', t('Chart', 'Kursgraf'), t('Choose a market, open a ticker, or compare instruments on the same scale.', 'Velg marked og ticker eller sammenlign instrumenter med samme skala.'), `
        <div class="lm-chart-controls">
          <div class="lm-market-control" data-chart-category data-lm-pending inert><label for="lm-market">${t('Market','Marked')}</label><select id="lm-market">${marketGroups.map(({id,title})=>`<option value="${id}">${title}</option>`).join('')}</select></div>
          <div class="lm-market-control" data-chart-instruments data-lm-pending inert><label for="lm-instrument">${t('Instrument','Instrument')}</label><select id="lm-instrument">${marketGroups[0].symbols.map(({symbol,name})=>`<option value="${symbol}">${html(name)}</option>`).join('')}</select></div>
          ${symbolInput}
          <div class="lm-market-control lm-layout-control" data-chart-layout data-lm-pending inert><label for="lm-layout">${t('Layout','Oppsett')}</label><select id="lm-layout">${[[1,t('1 chart','1 graf')],[2,t('2 charts','2 grafer')],[4,t('4 charts','4 grafer')]].map(([n,label])=>`<option value="${n}">${label}</option>`).join('')}</select></div>
        </div>
        <p class="lm-control-status" data-lm-status role="status"></p>
        <details class="lm-chart-tools" data-chart-tools data-lm-pending inert><summary>${t('Compare & indicators','Sammenligning og indikatorer')}</summary>
          <div class="lm-tool-grid"><form class="lm-search" data-compare-form><label for="lm-compare">${t('Compare with a ticker', 'Sammenlign med ticker')}</label><div><input id="lm-compare" name="comparison" maxlength="32" spellcheck="false" autocomplete="off" placeholder="NASDAQ:MSFT" required><button type="submit">${t('Add','Legg til')}</button><button type="button" data-compare-clear hidden>${t('Clear', 'Fjern')}</button></div></form>
          <fieldset class="lm-indicators"><legend>${t('Indicators','Indikatorer')}</legend>${indicatorOptions.map(([id,label])=>`<label><input type="checkbox" value="${id}" data-indicator> ${label}</label>`).join('')}</fieldset></div>
        </details>
        <div class="lm-chart-grid" data-chart-grid data-layout="1">${chartCells}</div>
        <p class="lm-follow-note" data-follow-note hidden><a data-research-link href="${base}research/">${t('Read the company filings in Nortivo Research', 'Les selskapsmeldinger i Nortivo Analyse')}</a></p>
        <noscript><p class="lm-noscript">${t('Enable JavaScript to use the chart controls.', 'Aktiver JavaScript for å bruke kursgrafen.')} ${tvLink(openSource, chartLink(headline[0].symbol))}</p></noscript>`)}
      <div class="lm-context">
        ${section('instrument', t('In the chart','Instrument i grafen'), '', widget('symbol-info', t('Selected instrument details','Detaljer for valgt instrument'), { symbol: headline[0].symbol }, { follow: true, href: chartLink(headline[0].symbol), size: 'info' }))}
        ${section('reference-rates', t('ECB reference rates', 'ECB-referansekurser'), t('Daily EUR observations, separate from trading quotes.','Daglige EUR-observasjoner, adskilt fra handelskurser.'), `<div class="lm-rates" data-ecb-rates tabindex="0" role="region" aria-labelledby="reference-rates-title"><p role="status">${t('Loading daily reference rates…', 'Laster daglige referansekurser …')}</p></div><p class="lm-reference-source">${tvLink('European Central Bank', 'https://data.ecb.europa.eu/data/datasets/EXR')} <a href="${base}research/#markets">${t('View currency history','Se valutahistorikk')}</a></p>`)}
      </div>
      ${section('quotes',t('Quotes','Markedskurser'),t('Last price, change and session range across major markets.','Siste kurs, endring og dagsintervall på tvers av markedene.'), widget('market-quotes', t('Market quote table','Kurstabell'), {
        showSymbolLogo:false, symbolsGroups:marketGroups.map(group=>({name:group.title,symbols:group.symbols.map(({symbol,name})=>({name:symbol,displayName:name}))})),
      }, {size:'quotes', href:'https://www.tradingview.com/markets/'}))}
      <div class="lm-split">
        ${section('overview', t('Market overview','Markedsoversikt'), '', widget('market-overview',t('Market overview by asset class','Markedsoversikt etter aktivaklasse'), {
          dateRange:'12M', showChart:true, showSymbolLogo:false, tabs:marketGroups.map(group=>({title:group.title,symbols:group.symbols.map(({symbol,name})=>({s:symbol,d:name}))})),
        }, {size:'support', href:'https://www.tradingview.com/markets/'}))}
        ${section('focus',t('In focus','I fokus'),t('S&P 500 benchmark chart.','Kursgraf for S&P 500.'), widget('symbol-overview', 'S&P 500', {
          symbols:[[headline[0].name, headline[0].symbol+'|12M']], autosize:true, chartType:'area', lineColor:'#c3b9ff', topColor:'#3c315e', bottomColor:'#101118',
        }, {size:'support', href:chartLink(headline[0].symbol)}))}
      </div>
      <div class="lm-split">
        ${section('movers',t('Market movers','Kursbevegelser'),t('Most active, gainers and losers by exchange.','Mest omsatte, vinnere og tapere per handelsplass.'), panelWithOptions('exchange', [['US', 'US'], ['BME', t('Spain','Spania')]], t('Market','Marked'), widget('hotlists',t('Market movers','Kursbevegelser'),{exchange:'US', showChart:false, showSymbolLogo:false},{size:'support', href:'https://www.tradingview.com/markets/stocks-usa/market-movers-active/'})))}
        ${section('news',t('Market news','Markedsnyheter'),t('Headlines follow the selected listed stock when available.','Nyhetsoverskriftene følger den valgte børsaksjen når de er tilgjengelige.'), widget('timeline',t('TradingView news feed','Nyheter fra TradingView'),{feedMode:'all_symbols',displayMode:'regular'},{follow:true,size:'support',href:'https://www.tradingview.com/news/'}))}
      </div>
      ${section('heatmap', t('Heatmaps', 'Varmekart'), t('Compare relative size and price change across a market.', 'Sammenlign størrelse og kursendring på tvers av markedet.'), panelWithOptions('dataSource', [['SPX500', 'S&P 500', 'stock-heatmap'], ['NASDAQ100', 'Nasdaq 100', 'stock-heatmap'], ['Crypto', t('Crypto','Krypto'), 'crypto-coins-heatmap'], ['AllUSEtf', t('US ETFs','Amerikanske ETF-er'), 'etf-heatmap']], t('Market','Marked'), widget('stock-heatmap',t('Market heatmap','Varmekart for markedet'),{dataSource:'SPX500'}, {size:'heatmap', href:'https://www.tradingview.com/heatmap/stock/'})))}
      ${section('currencies',t('Currency matrix','Valutamatrise'),t('Read cross rates or switch to the session’s percentage moves.','Se krysskurser eller bytt til dagens prosentvise endringer.'), panelWithOptions('view',[['rates',t('Cross rates','Krysskurser'),'forex-cross-rates'],['change',t('Price change','Kursendring'),'forex-heat-map']],t('Measure','Måling'),widget('forex-cross-rates',t('Currency matrix','Valutamatrise'),{currencies:['EUR','USD','NOK','GBP','SEK','JPY','CHF','CAD','AUD']},{size:'fx',href:'https://www.tradingview.com/markets/currencies/rates-all/'})))}
      ${section('screener',t('Stock screener','Aksjefilter'),t('Filter and sort listed shares within a market.', 'Filtrer og sorter børsnoterte aksjer i et marked.'),panelWithOptions('market',[['america',t('United States','USA')],['norway',t('Norway','Norge')],['germany',t('Germany','Tyskland')],['uk',t('United Kingdom','Storbritannia')]], t('Market','Marked'), widget('screener',t('TradingView stock screener','Aksjefilter fra TradingView'),{market:'america',defaultColumn:'performance',defaultScreen:'most_capitalized',showToolbar:true},{size:'screener',href:'https://www.tradingview.com/screener/'})))}
      <section class="lm-sources" aria-label="${t('Sources','Kilder')}"><h2>${t('Data sources', 'Datakilder')}</h2><p>${t('TradingView hosts the embedded charts and prices. Some venues have delayed or indicative values. ECB reference rates are published observations. This page provides market information.', 'TradingView leverer kurser og grafer. Enkelte handelsplasser viser forsinkede eller indikative verdier. Referansekursene fra ECB er publiserte observasjoner. Siden gir markedsinformasjon.')}</p>
      <div>${tvLink(t('TradingView market coverage','Markedsdekning fra TradingView'), 'https://www.tradingview.com/widget-docs/available-markets/')} ${tvLink(t('TradingView privacy policy','TradingViews personvernpolicy'),'https://www.tradingview.com/privacy-policy/')} <a href="https://nortivo.no${base}privacy/">${t('Nortivo privacy','Nortivos personvern')}</a></div></section>
    </div>
  </main>
  <footer class="lm-footer"><div class="lm-wrap lm-footer-inner">${brand}<nav aria-label="${t('Footer navigation','Bunnmeny')}"><a href="https://nortivo.no/markets/">${t('Market directory','Markedsoversikt')}</a><a href="${base}research/">${t('Research','Analyse')}</a><a href="${base}support/">${t('Support','Kundestøtte')}</a></nav><small>© 2026 Nortivo</small></div></footer>
</body></html>`;
}
