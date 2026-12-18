import { readFileSync } from 'node:fs';
import { addCompanyHistoryFigure, addMarketSection, addNoteOutline, addOpeningAllocation, correctSimulatorCover, groupDashboardSeries, simulatorWatermark, researchDesign, restoreToolFigures } from './market-edition-research-design.mjs';
import { adaptCompanyNavigation, companyLayout } from './market-edition-company-navigation.mjs';
import { optimizeHomepageRenderer } from './market-edition-home-motion.mjs';
import { organizeMarketHome, styleMarketHomeJourneys } from './market-edition-home-content.mjs';
import { optimizeSharedSpace, optimizeSharedSpaceStyle, optimizeHomepageStyle } from './market-edition-scroll-style.mjs';
import { optimizeHedgeFundMap, optimizeLibraryMap, optimizeToolsAtoms } from './market-edition-map-motion.mjs';
import { isolateMarketWidgetController, isolateMarketWidgetHtml, stabilizeMarketWidgetStyle } from './market-edition-widget-isolation.mjs';
import { adaptEditionV2Consent, adaptEditionV2Html, adaptEditionV2Lab, adaptEditionV2Leagues, adaptEditionV2Quiz } from './market-edition-v2.mjs';
import { presentPublicInterior } from './market-edition-public-interiors.mjs';
import { adaptRankedTerminal } from './market-edition-ranked-terminal.mjs';
import { adaptMarketEditionCompanyQuote, stabilizeMarketEditionQuoteStyles } from './market-edition-company-quote.mjs';
import { stabilizeToolsMapHtml, stabilizeToolsMapRenderer } from './market-edition-tools-map.mjs';

const name = 'Nortivo';
const origin = 'https://nortivo.no';
const investOrigin = 'https://invest.nortivo.no';
const logo = '/assets/brand/nortivo-approved.png';
const terminal = `${investOrigin}/en/terminal/`;
const contact = `${origin}/en/contact/`;
const support = `${origin}/en/support/`;
const privacy = `${origin}/en/privacy/`;
const nasaTiles = JSON.stringify({
  sat: 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg',
  z: 8,
  att: 'NASA Blue Marble (GIBS)',
}).replaceAll('"', '&quot;');

// The imported pages and the Nortivo support and account applications share
// an origin. Preserve the original state behavior under separate keys.
const archiveKey = /(["'`])andra-(?=(?:arrive|attention|consent|contract|fed|fund|insider|isim|markets|md|move|opened|panic|quiz|sim|tool-map|tq|tracker|trading-simulator)(?:[-$'"`]|\b))/g;

function brandText(text) {
  return text
    .replace(archiveKey, '$1nortivo-edition-')
    .replace(/\bAndra Markets\b/gi, name)
    .replaceAll('An Nortivo tool', 'A Nortivo tool')
    .replace(/https?:\/\/(?:www\.)?andramarkets\.com(?=[/?#\s"'<>]|$)/gi, origin);
}

function terminalLink(classes = '') {
  return `<a${classes ? ` class="${classes}"` : ''} href="${terminal}" data-market-terminal>Trading Terminal</a>`;
}

// The original renderer reads the red channel both as a sampling weight and
// as a light map. Use black for the background so it contributes no light.
function prepareNortivoLogoMask(image) {
  const source = document.createElement('canvas');
  source.width = image.naturalWidth;
  source.height = image.naturalHeight;
  const context = source.getContext('2d');
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, source.width, source.height);
  const { data } = pixels;
  let left = source.width;
  let top = source.height;
  let right = -1;
  let bottom = -1;

  for (let y = 0; y < source.height; y++) {
    for (let x = 0; x < source.width; x++) {
      const index = (y * source.width + x) * 4;
      const light = Math.max(0, data[index] - 16) * data[index + 3] / 255;
      data[index] = data[index + 1] = data[index + 2] = light;
      data[index + 3] = 255;
      if (light < 12) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }

  if (right < left) return source;
  const width = right - left + 1;
  const height = bottom - top + 1;
  const padding = Math.ceil(Math.max(width, height) * 0.08);
  const mask = document.createElement('canvas');
  mask.width = width + padding * 2;
  mask.height = height + padding * 2;
  mask.getContext('2d').putImageData(pixels, padding - left, padding - top);
  return mask;
}

function brandHomepageRenderer(text) {
  const sampler = 'function Pe(e){var t=document.createElement("canvas");t.width=e.naturalWidth,t.height=e.naturalHeight;var o=t.getContext("2d");o.drawImage(e,0,0);';
  const image = 'Ft.src=x0.horse';
  if (!text.includes(sampler) || !text.includes(image)) {
    throw new Error('The homepage particle renderer has changed. Check the Nortivo mark integration.');
  }
  return optimizeHomepageRenderer(text
    .replace(sampler, `${prepareNortivoLogoMask.toString()}\nfunction Pe(e){var t=prepareNortivoLogoMask(e),o=t.getContext("2d");e=t;`)
    .replace(image, 'Ft.src=x0.mark'));
}

function descriptions(html, copy) {
  return html.replace(/(<meta\b[^>]*(?:name="description"|property="og:description")[^>]*\bcontent=")[^"]*(")/gi, `$1${copy}$2`);
}

const contactDestinations = [
  [contact, 'Project enquiries', 'Open the contact form'],
  [support, 'Customer support', 'Open or track a support ticket'],
  [`${investOrigin}/en/support/`, 'Invest support', 'Get help with the trading platform'],
];

function contactDirectory() {
  return `<ul class="contact__list">${contactDestinations.map(([url, name, description]) => `<li><a class="contact__link" href="${url}"><svg class="icon contact__icon" aria-hidden="true"><use href="#i-envelope-simple"/></svg><span class="contact__name">${name}</span><span class="contact__addr">${description}</span><svg class="icon contact__arrow" aria-hidden="true"><use href="#i-arrow-up-right"/></svg></a></li>`).join('')}</ul>`;
}

function replacePolicyBody(html, kind) {
  const policy = kind === 'privacy' ? {
    lead: 'How the Nortivo market edition uses your browser and connects to market data providers.',
    sections: [
      ['controller', 'Nortivo privacy policy', `See the <a href="${privacy}">Nortivo privacy policy</a> for how Nortivo handles account, support and enquiry data.`],
      ['storage', 'Browser storage', 'Tools use browser storage for preferences and saved work. The page transition and homepage animation also remember their state for the session.'],
      ['hosting', 'Market data widgets', 'TradingView serves embedded charts and market widgets directly. Its data and privacy notices apply to those embeds.'],
      ['rights', 'Privacy questions', `Contact <a href="${support}">Nortivo support</a> about your information.`],
    ],
  } : {
    lead: 'Nortivo publishes market research and tools for information and education.',
    sections: [
      ['publisher', 'Contact Nortivo', `Use the <a href="${contact}">Nortivo contact form</a> for enquiries about this site.`],
      ['not-advice', 'Investment information', 'Market data, historical analysis and educational tools on this site are for general information. They do not provide a personal recommendation.'],
      ['research', 'Research archive', 'Reports and datasets show the source and date available in the archive. Read those dates alongside the charts and figures.'],
      ['performance', 'Past performance and forecasts', 'Historical results and simulations are subject to their stated assumptions and do not predict future returns.'],
      ['data', 'Data and delays', 'TradingView displays the exchange data available for each instrument. Some quotes may be delayed or indicative. See the <a href="/sources/">data sources</a> for the research archive.'],
      ['links', 'Trading platform', `The <a href="${terminal}">Trading Terminal</a> shows the available account modes, data sources and terms for that product.`],
    ],
  };
  return descriptions(html, policy.lead).replace(/<main\b[^>]*\bclass="page legal"[^>]*>[\s\S]*?<\/main>/i, main => {
    const header = main.match(/<header class="page__head">[\s\S]*?<\/header>/i)?.[0] ?? '';
    const heading = header.replace(/<p class="lede">[\s\S]*?<\/p>/i, `<p class="lede">${policy.lead}</p>`);
    const contents = policy.sections.map(([id, title]) => `<li><a href="#${id}">${title}</a></li>`).join('');
    const sections = policy.sections.map(([id, title, body]) => `<section aria-labelledby="${id}"><h2 id="${id}">${title}</h2><p>${body}</p></section>`).join('\n');
    return `<main id="main" class="page legal">
  <div class="wrap">
    ${heading}
    <div class="page__body">
      <nav class="legal__toc" aria-labelledby="legal-toc-h"><h2 id="legal-toc-h">On this page</h2><ol>${contents}</ol></nav>
      ${sections}
    </div>
  </div>
</main>`;
  });
}

export function brandMarketHtml(html, relativePath) {
  const iconRelations = new Set();
  let output = brandText(adaptEditionV2Html(html, relativePath))
    .replace(/<img\b(?=[^>]*\bsrc="[^"]*\/andra-mark-(?:dark|light)\.png(?:\?[^"]*)?")[^>]*>/gi, tag => tag
      .replace(/\bsrc="[^"]+"/i, `src="${logo}"`)
      .replace(/\bwidth="\d+"/i, 'width="40"')
      .replace(/\bheight="\d+"/i, 'height="40"'))
    .replace(/<link\b(?=[^>]*\brel="(?:icon|apple-touch-icon)")[^>]*>/gi, tag => {
      const rel = tag.includes('apple-touch-icon') ? 'apple-touch-icon' : 'icon';
      if (iconRelations.has(rel)) return '';
      iconRelations.add(rel);
      return `<link rel="${rel}" href="${logo}" type="image/png">`;
    })
    // Keep the archive's documented keyless path for the ships, jets and
    // orbit views. An imagery token is intentionally absent from the copy.
    .replace(/<meta\b(?=[^>]*\bname="hf-tiles")[^>]*>/gi, `<meta name="hf-tiles" content="${nasaTiles}">`)
    .replace(/(?:https:\/\/nortivo\.no)?\/assets\/og-image\.png/g, `${origin}/assets/nortivo-hero.webp`)
    .replace(/<meta\b[^>]*\bproperty="og:image:(?:width|height)"[^>]*>\s*/gi, '')
    .replace(/(<meta\b[^>]*\bproperty="og:image:alt"[^>]*\bcontent=")[^"]*(")/gi, '$1Nortivo market research$2')
    .replace(/https:\/\/nortivo\.no\/assets\/andra-horse\.png/g, `${origin}${logo}`)
    .replaceAll('"/market-edition/assets/andra-horse.png"', JSON.stringify(logo))
    .replace(/,"sameAs":\["https:\/\/www\.linkedin\.com\/company\/andramarkets\/","https:\/\/www\.tiktok\.com\/@andramarkets"\]/g, '')
    .replace(/<ul class="foot__social"[^>]*>[\s\S]*?<\/ul>/gi,
      `<ul class="foot__social" aria-label="Nortivo services"><li>${terminalLink()}</li><li><a href="${support}">Support</a></li></ul>`)
    .replace(/(src="[^"]*\/(?:library-map|tools-atoms)\.js)(?:\?[^"]*)?"/gi, '$1?v=nortivo-map-motion-4"')
    .replace(/Coming with the Nortivo subscription: a full memo on [^.]+, written for professionals\./gi,
      `Explore the company figures, valuation and source notes on this page. <a href="${investOrigin}/en/pricing/">Compare Nortivo plans</a> for platform access.`);

  if (relativePath === 'world/index.html' || relativePath === 'fx/index.html') {
    output = output.replace(/("topo":)"earth-relief\.jpg(?:\?[^"]*)?"/g, '$1null');
  }
  output = output.replace(/(src="[^"]*\/(?:earth|crypto-globe)\.js)(?:\?[^"]*)?"/g, '$1?v=nortivo-textures-1"');

  if (relativePath === 'index.html') {
    output = output
      .replace('<h1>Markets, on the record.</h1>', '<h1>Engineering the future of trading</h1>')
      .replaceAll('Nortivo: markets research platform', 'Nortivo | Engineering the future of trading')
      .replace(/href="[^"]*horse-particles\.webp(?:\?[^"]*)?" as="image" type="image\/webp"/i, `href="${logo}" as="image" type="image/png"`)
      .replace(/"horse"\s*:\s*"[^"]*horse-particles\.webp(?:\?[^"]*)?"/i, `"mark":"${logo}"`)
      .replace(/("(?:sign|saturn|ring)"\s*:\s*")assets\/(crypto-sign\.webp|saturn\.jpg|saturn-ring\.png)(?:\?[^"]*)?"/g,
        '$1/assets/nortivo-scenes/$2"')
      .replace(/((?:src|href)="[^"]*\/(home\.js|home\.css|space\.js))(?:\?[^"]*)?"/gi,
        (_, assetLink, asset) => `${assetLink}?v=nortivo-motion-${asset === 'home.js' ? 9 : asset === 'home.css' ? 6 : 5}"`)
      .replace(/(<nav class="nav"[^>]*>[\s\S]*?)<a href="contact\/">Contact<\/a>/i, `$1${terminalLink()}`)
      .replace(/(<nav\b[^>]*\bid="sheet"[^>]*>[\s\S]*?)(<\/nav>)/i, `$1${terminalLink()}$2`)
      .replace(/(<footer class="foot">[\s\S]*?)(<\/footer>)/i, `$1<span>${terminalLink()}</span>$2`);
    if (html.includes('/consent.js')) {
      output = output.replace(/(<section\b[^>]*\bid="tools"[^>]*>[\s\S]*?<ul class="links">[\s\S]*?)(<\/ul>)/i,
        '$1<li><a href="/leagues/">Ranked Trading Leagues</a></li><li><a href="/simulators/trade-the-history/">Trade the History</a></li>$2');
    }
  } else if (relativePath.startsWith('hedge-fund-data/') && !/<header class="site-header">/i.test(output)) {
    const mark = `<img class="market-edition-mark" src="${logo}" alt="" width="22" height="22">`;
    const compactTerminal = `<a class="market-edition-compact-terminal" href="${terminal}" data-market-terminal aria-label="Trading Terminal">Terminal</a>`;
    output = output
      .replace(/<span class="opt">Nortivo<\/span>/i, `<a class="opt market-edition-compact-brand" href="/" aria-label="Nortivo, home">${mark}Nortivo</a>${compactTerminal}`)
      .replace(/(<a class="fn"[^>]*>)(Nortivo)(<\/a>)/i, `$1${mark}$2$3${compactTerminal}`);
  } else {
    let terminalAdded = false;
    output = output
      .replace(/<a class="btn btn--sm btn--ghost contact-btn"[^>]*>[\s\S]*?<\/a>/gi, link => {
        const account = /\bhref="[^"]*\/account\/(?:\?[^"]*)?"/i.test(link);
        const terminal = terminalAdded ? '' : terminalLink('btn btn--sm btn--ghost contact-btn');
        terminalAdded = true;
        return terminal + (account ? link : '');
      })
      .replace(/(<nav\b[^>]*\bid="site-nav"[^>]*>[\s\S]*?)(<\/nav>)/i,
        `$1<div class="nav__group market-edition-terminal-mobile">${terminalLink('nav__btn')}</div>$2`);
  }

  if (relativePath === 'companies/con-ticker/index.html') {
    output = output.replace(/src="(?:\/companies\/con-ticker\/)?logo\.png"/, 'src="/companies/con/logo.png"');
  }
  if (relativePath === 'contact/index.html') {
    output = descriptions(output, 'Contact Nortivo about projects, support and the trading platform.')
      .replace(/<ul class="contact__list">[\s\S]*?<\/ul>/i, contactDirectory());
  } else if (relativePath === 'legal/index.html' || relativePath === 'privacy/index.html') {
    output = replacePolicyBody(output, relativePath.split('/')[0]);
  }
  if (relativePath === 'index.html') output = organizeMarketHome(output);
  output = addNoteOutline(output, relativePath);
  output = correctSimulatorCover(output, relativePath);
  output = groupDashboardSeries(output, relativePath);
  output = presentPublicInterior(output, relativePath);
  return stabilizeToolsMapHtml(isolateMarketWidgetHtml(output, relativePath));
}


// Both archive editions share this shell. Keep long market labels and the account
// control reachable at intermediate widths, including the simulated trading desk.
const interiorLayout = `
@media (min-width: 961px) and (max-width: 1200px) {
  :where(body:not([data-company-base])) .site-header .wrap { gap: 8px; padding-inline: max(16px, 2vw); }
  :where(body:not([data-company-base])) .site-header .brand { margin-right: 0; gap: 6px; }
  :where(body:not([data-company-base])) .site-header .nav { gap: 10px; }
}
@media (max-width: 960px) {
  :where(body:not([data-company-base])) .site-header .contact-btn[data-market-terminal] { display: none; }
  html.js :where(body:not([data-company-base])) .site-header .nav {
    justify-content: safe center;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-block: 12px max(20px, env(safe-area-inset-bottom));
  }
  html.js :where(body:not([data-company-base])) .site-header a.nav__btn { min-height: clamp(44px, 8svh, 76px); }
  body:not([data-company-base]):has(.site-header.is-open) > .ck { visibility: hidden; }
}
@media (max-width: 520px) {
  :where(body:not([data-company-base])) .site-header .brand { min-width: 0; gap: 6px; }
  :where(body:not([data-company-base])) .site-header .contact-btn[href*="/account/"] { display: inline-flex; }
}
@media (min-width: 900px) {
  .ch nav .ch__list { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: repeat(4, auto); }
  .ch__list li:nth-child(-n+4) a { margin-left: auto; text-align: right; }
  .ch nav .ch__list:has(li:nth-child(9)) { grid-template-rows: repeat(5, auto); row-gap: clamp(12px, 3vh, 32px); }
  .ch__list:has(li:nth-child(9)) li:nth-child(5) a { margin-left: auto; text-align: right; }
}
.cl-wrap { overflow-x: auto; }
.cl__table :is(.cl__prior, .cl__actual, .cl__act, .cl__react) { white-space: normal; overflow-wrap: anywhere; }
@media (max-width: 600px) {
  .term .top .tbrand { min-width: 0; flex-wrap: wrap; gap: 3px 10px; padding: 4px 0; }
  .term .top .tbrand em { white-space: normal; }
  .term .chartrow .ov {
    grid-template-columns: minmax(0, 1fr);
    place-items: safe center;
    padding: 12px;
    overflow-y: auto;
  }
  .term .chartrow .ov > div { width: 100%; min-width: 0; }
  .term .chartrow .ov .seg { display: flex; flex-wrap: wrap; }
  .term .chartrow .ov .seg button { flex: 1 1 40%; }
}
`;

// The archive includes day and night maps. A neutral texture lets the
// globe render when optional relief and cloud artwork are absent.
function restoreGlobeTextures(text, relativePath) {
  if (relativePath === 'assets/earth.js') {
    return text
      .replace('topo:$+g.tex.topo', 'topo:g.tex.topo?$+g.tex.topo:null')
      .replace('a.src=r}e&&', 'r&&(a.src=r)}e&&');
  }
  if (relativePath === 'assets/crypto-globe.js') {
    return text.replace(
      'gt("earth-day.jpg",0,"day"),gt("earth-night.jpg",1,"night"),gt("earth-clouds.jpg",2,"cloud",!0);',
      `var cloudTexture = n.createTexture();
n.activeTexture(n.TEXTURE2);
n.bindTexture(n.TEXTURE_2D, cloudTexture);
n.texImage2D(n.TEXTURE_2D, 0, n.LUMINANCE, 1, 1, 0, n.LUMINANCE, n.UNSIGNED_BYTE, new Uint8Array([0]));
n.uniform1i(w.cloud, 2);
gt("../earth-day.jpg", 0, "day");
gt("../earth-night.jpg", 1, "night");`
    );
  }
  return text;
}

export function brandMarketAsset(text, relativePath) {
  let output = restoreGlobeTextures(brandText(text), relativePath);
  if (relativePath === 'assets/terminal.css') {
    if (!output.includes('inset: 16px 18px auto auto')) output += simulatorWatermark;
    output = output.replace(/url\((?:\.\.\/\.\.\/)?andra-horse\.png\)/g, `url(../..${logo})`);
  }
  if (relativePath === 'assets/lab.js') output = adaptEditionV2Lab(output);
  if (relativePath === 'assets/company.js') output = addCompanyHistoryFigure(adaptCompanyNavigation(output));
  if (relativePath === 'assets/portfolio-game.js') output = addOpeningAllocation(output);
  if (relativePath === 'assets/tools-figure.js') output = restoreToolFigures(output);
  if (relativePath === 'assets/profile.js') output = adaptMarketEditionCompanyQuote(output);
  if (relativePath === 'assets/site.css') output = stabilizeMarketEditionQuoteStyles(output) + companyLayout;
  if (relativePath === 'assets/consent.js' && output.includes('googletagmanager.com')) output = adaptEditionV2Consent(output);
  if (relativePath === 'assets/division-test.js' && output.includes('/auth/v1/')) output = adaptEditionV2Quiz(output);
  if (relativePath === 'assets/leagues.js') output = adaptEditionV2Leagues(output);
  if (relativePath === 'assets/terminal.js' && output.includes('window.AndraLeague')) output = adaptRankedTerminal(output);
  if (relativePath === 'assets/home.js') output = brandHomepageRenderer(output);
  if (relativePath === 'assets/space.js') output = optimizeSharedSpace(output);
  if (relativePath === 'assets/home.css') output = styleMarketHomeJourneys(optimizeHomepageStyle(output));
  if (relativePath === 'assets/library-map.js') output = optimizeLibraryMap(output);
  if (relativePath === 'assets/hf/landing.js') output = optimizeHedgeFundMap(output);
  if (relativePath === 'assets/tools-atoms.js') output = optimizeToolsAtoms(output);
  if (relativePath === 'assets/tools-map.js') output = stabilizeToolsMapRenderer(output);
  if (relativePath === 'assets/site.js') {
    output = addMarketSection(output);
    output = output.replace('s.setAttribute("data-href",Ue+o.it.u)', 's.setAttribute("data-href",(document.body.dataset.companyBase||Ue)+o.it.u)');
  }
  if (relativePath === 'assets/consent.js') {
    output = readFileSync(new URL('./market-edition-consent.js', import.meta.url), 'utf8');
  }
  if (relativePath === 'assets/connections.js') {
    output = output.replace('t&&t.getAttribute("data-tv-symbol")&&e(t.getAttribute("data-tv-symbol"))',
      't&&(!p.hasAttribute("data-cx-select-first")||new URL(location.href).searchParams.has("symbol"))&&t.getAttribute("data-tv-symbol")&&e(t.getAttribute("data-tv-symbol"))');
  }
  if (relativePath === 'assets/markets.js') {
    output = isolateMarketWidgetController(output)
      .replace('(document.body.getAttribute("data-base")||"")+"companies/go/"',
        '(document.body.dataset.companyBase||document.body.getAttribute("data-base")||"")+"companies/go/"')
      .replace('J(l.chart.symbol,!1)', 'J(pageSymbol(l.chart.symbol),!1)')
      .replace('function J(t,e){', `function pageSymbol(fallback){
  if (!document.body?.dataset.companyBase) return fallback;
  const ticker = new URL(location.href).searchParams.get("symbol");
  return /^(?:[A-Z0-9]{1,12}:)?[A-Z0-9][A-Z0-9._!&-]{0,19}$/.test(ticker || "") ? ticker : fallback;
}
function J(t,e){`);
  }
  if (relativePath === 'assets/markets.css') output = stabilizeMarketWidgetStyle(output);
  if (relativePath === 'assets/theme.css') {
    output = optimizeSharedSpaceStyle(output);
    output += '\n.market-edition-terminal-mobile{display:none}@media(max-width:960px){.market-edition-terminal-mobile{display:block}}\nbody.has-scene:has(nav.tools-map){overflow-x:clip}\n@media(max-width:1440px){.wrap>.tools-map.is-live{margin-inline:calc(-1 * var(--gutter))}}\n';
    output += interiorLayout;
    output += '\n' + researchDesign;
  }
  if (/^assets\/hf\/[a-z-]+\.css$/i.test(relativePath)) {
    output += '\n.market-edition-mark{width:1.15em;height:1.15em;object-fit:contain;vertical-align:-.22em;margin-right:.4em}.market-edition-compact-brand,.market-edition-compact-terminal{color:inherit;white-space:nowrap;text-decoration:none}.market-edition-compact-terminal{margin-inline:.55rem;text-decoration:underline;text-underline-offset:.25em}\n';
  }
  return output;
}
