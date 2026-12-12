import shellCopy from '../../dist/assets/portal-copy.json' with { type: 'json' };

const companyPages = new Set(['about', 'arc', 'contact', 'privacy', 'products', 'reviews', 'services', 'studio', 'studio/services', 'support']);
const atmospherePages = new Set(['about', 'contact', 'privacy', 'products', 'reviews', 'services', 'studio', 'support']);
const stylesheet = '<link rel="stylesheet" href="/assets/field/company-shell.css">';
const searchScript = '<script defer src="/assets/field/company-search.js"></script>';
const atmosphereScript = '<script defer src="/market-edition/assets/space.js?v=nortivo-motion-5"></script>';
const reportNavigation = '<link rel="stylesheet" href="/assets/field/reading-flow.css">\n<script defer src="/assets/field/reading-flow.js"></script>';
const searchIcon = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.4 15.4 4 4"/></svg>';
const primary = [
  ['markets', '/markets/', 'shellMarkets'],
  ['research', '/research-map/', 'shellResearch'],
  ['funds', '/hedge-fund-data/', 'shellFunds'],
  ['tools', '/tools-map/', 'shellTools'],
  ['crypto', '/crypto/', 'shellCrypto'],
  ['careers', '/careers/', 'shellCareers'],
  ['terminal', '/terminal/', 'shellTerminal'],
  ['contact', '/contact/', 'shellContact'],
];
const footerLinks = [
  ['about', 'nav.about', 'About Nortivo', 'Om Nortivo'],
  ['invest', null, 'Nortivo Invest', 'Nortivo Invest'],
  ['services', 'nav.services', 'Services', 'Tjenester'],
  ['products', 'nav.products', 'Products', 'Produkter'],
  ['report-2026', 'publicMaster.shellReport'],
  ['studio', null, 'Project archive', 'Prosjektarkiv'],
  ['security', null, 'KORVNT Security', 'KORVNT Security'],
];
const footerHelp = [
  ['contact', 'publicMaster.shellContact'],
  ['support', 'master.supportLabel', 'Customer support', 'Kundestøtte'],
  ['reviews', 'audit.feedbackTitle', 'Feedback', 'Tilbakemelding'],
  ['privacy', 'publicMaster.shellPrivacy'],
  ['admin', null, 'Administration', 'Administrasjon'],
];
const localePath = (locale, page = '') => `/${locale}/${page && page + '/'}`;
const phrase = (locale, english, norwegian) => locale === 'nb' ? norwegian : english;
const dictionaryText = (locale, key, english, norwegian) => shellCopy[locale][key] ?? phrase(locale, english, norwegian);

function brand(locale) {
  return `<a href="${localePath(locale)}" class="brand" aria-label="Nortivo"><img class="company-symbol" src="/assets/brand/nortivo-approved.png" alt="" width="28" height="28">NORTIVO</a>`;
}

function navLink(locale, page, [target, href, name]) {
  const key = 'publicMaster.' + name;
  const path = target === 'contact' ? localePath(locale,'contact') : href;
  const brandAttributes = target === 'terminal' ? ' data-brand-destination="invest" data-brand-path="terminal/"' : '';
  const destination = target === 'terminal' ? 'https://invest.nortivo.no' + localePath(locale,'terminal') : path;
  return `<a href="${destination}"${brandAttributes}${target === page ? ' aria-current="page"' : ''} data-i18n="${key}">${shellCopy[locale][key]}</a>`;
}

function languageControls(locale, page) {
  const label = phrase(locale, 'Language', 'Språk');
  const options = [['nb','NO','Norsk'],['en','EN','English']];
  const controls = options.map(([code,text,name]) => page === 'report-2026'
    ? `<a href="${localePath(code,page)}" lang="${code}" hreflang="${code}" aria-label="${name}"${code === locale ? ' aria-current="page"' : ''}>${text}</a>`
    : `<button type="button" lang="${code}" data-language="${code}" aria-label="${name}" aria-pressed="${code === locale}">${text}</button>`);
  return `<div class="invest-languages" role="group" aria-label="${label}" data-i18n-aria="footer.language">${controls.join('')}</div>`;
}

function header(locale, page) {
  const label = phrase(locale, 'Main navigation', 'Hovedmeny');
  const links = primary.map(item => navLink(locale,page,item)).join('');
  return `<header class="site-header nt-header company-site-header">
  <div class="nav-shell">
    ${brand(locale)}
    <nav class="desktop-nav" aria-label="${label}" data-i18n-aria="nav.label">${links}</nav>
    <div class="header-tools">
      <button type="button" class="company-search-trigger" aria-haspopup="dialog" aria-controls="company-search" hidden>${searchIcon}<span>${phrase(locale,'Search','Søk')}</span></button>
      ${languageControls(locale,page)}
      <button type="button" class="menu-toggle" aria-controls="mobile-nav" aria-expanded="false"><span data-i18n="nav.menu">${phrase(locale,'Menu','Meny')}</span></button>
    </div>
  </div>
  <nav id="mobile-nav" class="mobile-nav" aria-label="${label}" data-i18n-aria="nav.label" hidden>${links}</nav>
</header>`;
}

function searchDialog(locale) {
  return `<dialog id="company-search" class="company-search" aria-labelledby="company-search-title">
  <div class="company-search__header">
    ${searchIcon}
    <label id="company-search-title" class="company-search__sr" for="company-search-input">${phrase(locale,'Search Nortivo','Søk på Nortivo')}</label>
    <input id="company-search-input" type="search" role="combobox" aria-controls="company-search-results" aria-expanded="false" aria-autocomplete="list" placeholder="${phrase(locale,'Search companies, tools or pages','Søk etter selskaper, verktøy eller sider')}" autocomplete="off" spellcheck="false">
    <button type="button" class="company-search__close" aria-label="${phrase(locale,'Close search','Lukk søk')}"><span>Esc</span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="m7 7 10 10m0-10L7 17"/></svg></button>
  </div>
  <div id="company-search-results" class="company-search__results" role="listbox" aria-labelledby="company-search-title"></div>
  <div class="company-search__status" role="status" aria-live="polite"></div>
  <div class="company-search__keys" aria-hidden="true">${phrase(locale,'↑ ↓ to move · Enter to open','↑ ↓ for å bla · Enter for å åpne')}</div>
</dialog>`;
}

function footer(locale) {
  const link = ([page,key,en,nb]) => {
    const href = page === 'invest' ? 'https://invest.nortivo.no' + localePath(locale) : localePath(locale,page);
    const attributes = page === 'invest' ? ' data-brand-destination="invest"' : key ? ` data-i18n="${key}"` : '';
    return `<a href="${href}"${attributes}>${dictionaryText(locale,key,en,nb)}</a>`;
  };
  const text = (key,en,nb) => `<h2 data-i18n="${key}">${phrase(locale,en,nb)}</h2>`;
  return `<footer class="site-footer company-site-footer">
  <div class="company-footer-inner">
    <div class="company-footer-identity">${brand(locale)}<span data-i18n="footer.rights">© 2026 Nortivo</span></div>
    <nav class="company-footer-navigation" data-i18n-aria="nav.footer" aria-label="${phrase(locale,'Footer navigation','Bunnmeny')}">
      <div>${text('aboutRefine.footerCompany','Company','Selskap')}<div class="company-footer-links">${footerLinks.map(link).join('')}</div></div>
      <div>${text('aboutRefine.footerContact','Contact','Kontakt')}<div class="company-footer-links">${footerHelp.map(link).join('')}</div></div>
    </nav>
  </div>
</footer>`;
}

function embedCompanyCopy(html) {
  const previous = /<script type="application\/json" id="company-page-copy">[\s\S]*?<\/script>\n?/;
  const document = html.replace(previous, '');
  const keys = new Set(Array.from(
    document.matchAll(/\bdata-i18n(?:-placeholder|-aria|-title|-alt)?="(publicMaster\.[^"]+)"/g),
    match => match[1],
  ));
  if (!keys.size) return document;
  const copy = Object.fromEntries(['en', 'nb'].map(locale => [
    locale,
    Object.fromEntries([...keys].filter(key => Object.hasOwn(shellCopy[locale], key))
      .map(key => [key, shellCopy[locale][key]])),
  ]));
  const serialized = JSON.stringify(copy).replaceAll('<', '\\u003c');
  return document.replace('</body>', `<script type="application/json" id="company-page-copy">${serialized}</script>\n</body>`);
}

export function alignCompanyPage(html, locale, page) {
  if (!companyPages.has(page)) return html;
  if (atmospherePages.has(page)) {
    html = html
      .replace(/(<body\b[^>]*\bclass=")/, '$1company-atmosphere ')
      .replace('</head>', `${atmosphereScript}\n</head>`);
  }
  return embedCompanyCopy(html
    .replace('</head>', `${stylesheet}\n${searchScript}\n</head>`)
    .replace(/<header class="site-header nt-header"[^>]*>[\s\S]*?<\/header>/, header(locale,page))
    .replace(/<footer class="site-footer[^"]*"[^>]*>[\s\S]*?<\/footer>/, footer(locale))
    .replace('</body>', `${searchDialog(locale)}\n</body>`));
}

export function alignPublicReport(html, locale) {
  const oldHeader = /<header class="invest-shell report-header"[^>]*>[\s\S]*?<\/header>/;
  const sharedHeader = /<header class="site-header nt-header company-site-header"[^>]*>[\s\S]*?<\/header>/;
  const sharedFooter = /<footer class="site-footer company-site-footer"[^>]*>[\s\S]*?<\/footer>/;
  const sharedSearch = /<dialog id="company-search"[^>]*>[\s\S]*?<\/dialog>/;
  if (oldHeader.test(html)) html = html.replace('</head>', `${stylesheet}
<script defer src="/assets/site.js"></script>
<script defer src="/assets/brand/company.js"></script>
</head>`);
  if (!html.includes(searchScript)) html = html.replace('</head>', `${searchScript}\n${reportNavigation}\n</head>`);
  html = html.replace(oldHeader.test(html) ? oldHeader : sharedHeader, header(locale,'report-2026'));
  html = sharedFooter.test(html)
    ? html.replace(sharedFooter, footer(locale))
    : html.replace('</main>', `</main>\n${footer(locale)}`);
  const withSearch = sharedSearch.test(html)
    ? html.replace(sharedSearch, searchDialog(locale))
    : html.replace('</body>', `${searchDialog(locale)}\n</body>`);
  return embedCompanyCopy(withSearch);
}
