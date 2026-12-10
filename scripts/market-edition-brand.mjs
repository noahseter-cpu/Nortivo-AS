import { optimizeHomepageRenderer } from './market-edition-home-motion.mjs';
import { organizeMarketHome, styleMarketHomeJourneys } from './market-edition-home-content.mjs';
import { optimizeSharedSpace, optimizeSharedSpaceStyle, optimizeHomepageStyle } from './market-edition-scroll-style.mjs';
import { optimizeLibraryMap, optimizeToolsAtoms } from './market-edition-map-motion.mjs';
import { isolateMarketWidgetController, isolateMarketWidgetHtml, stabilizeMarketWidgetStyle } from './market-edition-widget-isolation.mjs';
import { adaptEditionV2Consent, adaptEditionV2Html, adaptEditionV2Leagues, adaptEditionV2Quiz } from './market-edition-v2.mjs';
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
    .replace(/,"sameAs":\["https:\/\/www\.linkedin\.com\/company\/andramarkets\/","https:\/\/www\.tiktok\.com\/@andramarkets"\]/g, '')
    .replace(/<ul class="foot__social"[^>]*>[\s\S]*?<\/ul>/gi,
      `<ul class="foot__social" aria-label="Nortivo services"><li>${terminalLink()}</li><li><a href="${support}">Support</a></li></ul>`)
    .replace(/(src="[^"]*\/(?:library-map|tools-atoms)\.js)(?:\?[^"]*)?"/gi, '$1?v=nortivo-map-motion-4"')
    .replace(/Coming with the Nortivo subscription: a full memo on [^.]+, written for professionals\./gi,
      `Explore the company figures, valuation and source notes on this page. <a href="${investOrigin}/en/pricing/">Compare Nortivo plans</a> for platform access.`);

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

  if (relativePath === 'contact/index.html') {
    output = descriptions(output, 'Contact Nortivo about projects, support and the trading platform.')
      .replace(/<ul class="contact__list">[\s\S]*?<\/ul>/i, contactDirectory());
  } else if (relativePath === 'legal/index.html' || relativePath === 'privacy/index.html') {
    output = replacePolicyBody(output, relativePath.split('/')[0]);
  }
  if (relativePath === 'index.html') output = organizeMarketHome(output);
  return stabilizeToolsMapHtml(isolateMarketWidgetHtml(output, relativePath));
}

export function brandMarketAsset(text, relativePath) {
  let output = brandText(text);
  if (relativePath === 'assets/profile.js') output = adaptMarketEditionCompanyQuote(output);
  if (relativePath === 'assets/site.css') output = stabilizeMarketEditionQuoteStyles(output);
  if (relativePath === 'assets/consent.js' && output.includes('googletagmanager.com')) output = adaptEditionV2Consent(output);
  if (relativePath === 'assets/division-test.js' && output.includes('/auth/v1/')) output = adaptEditionV2Quiz(output);
  if (relativePath === 'assets/leagues.js') output = adaptEditionV2Leagues(output);
  if (relativePath === 'assets/terminal.js' && output.includes('window.AndraLeague')) output = adaptRankedTerminal(output);
  if (relativePath === 'assets/home.js') output = brandHomepageRenderer(output);
  if (relativePath === 'assets/space.js') output = optimizeSharedSpace(output);
  if (relativePath === 'assets/home.css') output = styleMarketHomeJourneys(optimizeHomepageStyle(output));
  if (relativePath === 'assets/library-map.js') output = optimizeLibraryMap(output);
  if (relativePath === 'assets/tools-atoms.js') output = optimizeToolsAtoms(output);
  if (relativePath === 'assets/tools-map.js') output = stabilizeToolsMapRenderer(output);
  if (relativePath === 'assets/markets.js') output = isolateMarketWidgetController(output);
  if (relativePath === 'assets/markets.css') output = stabilizeMarketWidgetStyle(output);
  if (relativePath === 'assets/theme.css') {
    output = optimizeSharedSpaceStyle(output);
    output += '\n.market-edition-terminal-mobile{display:none}@media(max-width:960px){.market-edition-terminal-mobile{display:block}}\nbody.has-scene:has(nav.tools-map){overflow-x:clip}\n@media(max-width:1440px){.wrap>.tools-map.is-live{margin-inline:calc(-1 * var(--gutter))}}\n';
  }
  if (/^assets\/hf\/[a-z-]+\.css$/i.test(relativePath)) {
    output += '\n.market-edition-mark{width:1.15em;height:1.15em;object-fit:contain;vertical-align:-.22em;margin-right:.4em}.market-edition-compact-brand,.market-edition-compact-terminal{color:inherit;white-space:nowrap;text-decoration:none}.market-edition-compact-terminal{margin-inline:.55rem;text-decoration:underline;text-underline-offset:.25em}\n';
  }
  return output;
}
