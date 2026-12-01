import { researchCompanies } from './research-directory.mjs';

const desk = document.querySelector('[data-research-desk]');
const language = document.documentElement.lang === 'nb' ? 'nb' : 'en';
const locale = language === 'nb' ? 'nb-NO' : 'en-GB';
const t = (en, nb) => language === 'nb' ? nb : en;
const api = '/.netlify/functions/invest-research';
const companies = new Map(researchCompanies.map(company => [company.symbol, company]));

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function sourceLink(text, value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) {
      const link = element('a', text);
      link.href = url.href;
      return link;
    }
  } catch {
    // Missing or malformed source URLs do not become links.
  }
  return element('span', text);
}

function time(value, {timeZone = 'Europe/Oslo'} = {}) {
  if (typeof value !== 'string' || !value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const label = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    ...(dateOnly ? {timeZone: 'UTC'} : {timeStyle: 'short', timeZone})
  }).format(date);
  const node = element('time', label);
  node.dateTime = value;
  return node;
}

function number(value, options = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(locale, options).format(value);
}

function amount(value, unit, {compact = false} = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (unit === 'USD' || unit === 'NOK' || unit === 'EUR') {
    return number(value, {style: 'currency', currency: unit, currencyDisplay: 'code',
      notation: compact && Math.abs(value) >= 1e6 ? 'compact' : 'standard',
      minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2})
      .replace(/\s([A-Z]{3})$/, ' $1').replace(/^([A-Z]{3})\s/, '$1 ');
  }
  if (unit === 'USD/shares') return number(value, {style: 'currency', currency: 'USD', maximumFractionDigits: 2});
  if (unit === 'USD/unit') return `${amount(value, 'USD')} / ${t('unit', 'andel')}`;
  return number(value, {maximumFractionDigits: 2});
}

function reportMode(mode) {
  if (mode !== 'fixture') return;
  const label = desk.querySelector('[data-research-mode]');
  label.textContent = t('Local preview · Archived observations and example feed states',
    'Lokal forhåndsvisning · Historiske observasjoner og eksempler på datastatus');
  label.hidden = false;
}

function metadata(panel) {
  const info = element('p', null, 'iv-research-meta');
  if (panel.source) info.append(sourceLink(panel.source, panel.sourceUrl));
  const observation = time(panel.asOf);
  if (observation) info.append(observation);
  if (panel.status === 'fixture') info.append(element('span', t('Preview sample', 'Forhåndsvisning')));
  if (panel.basis === 'filed_snapshot') info.append(element('span', t('Filing archive', 'Meldingsarkiv')));
  if (panel.reason === 'partial_coverage') info.append(element('span', t('Some rates unavailable', 'Enkelte kurser er utilgjengelige')));
  return info;
}

function missingMessage(status) {
  const messages = {
    restricted: t('This feed requires separate access.', 'Denne datastrømmen krever egen tilgang.'),
    requires_configuration: t('The source has not been connected for this view.', 'Kilden er foreløpig ikke tilkoblet denne visningen.'),
    unavailable: t('Data is temporarily unavailable.', 'Data er midlertidig utilgjengelig.'),
    available: t('No observations in this period.', 'Ingen observasjoner i denne perioden.'),
    fixture: t('No entries in this preview.', 'Ingen oppføringer i denne forhåndsvisningen.')
  };
  return messages[status] || messages.unavailable;
}

function table(columns, rows) {
  const table = element('table', null, 'iv-research-table');
  const thead = table.createTHead();
  const row = thead.insertRow();
  for (const label of columns) {
    const header = element('th', label);
    header.scope = 'col';
    row.append(header);
  }
  const tbody = table.createTBody();
  for (const cells of rows) {
    const row = tbody.insertRow();
    cells.forEach((value, index) => {
      const cell = element(index === 0 ? 'th' : 'td');
      if (index === 0) cell.scope = 'row';
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value ?? '—';
      row.append(cell);
    });
  }
  return table;
}

function listing(items, render, {limit = items.length, moreLabel} = {}) {
  const list = element('ul', null, 'iv-research-list');
  for (const entry of items.slice(0, limit)) {
    const row = element('li');
    const contents = render(entry).filter(Boolean);
    contents[0]?.classList.add('iv-research-entry-title');
    row.append(...contents);
    list.append(row);
  }
  if (limit >= items.length) return list;
  const details = element('details', null, 'iv-research-more');
  details.append(element('summary', moreLabel(items.length - limit)), listing(items.slice(limit), render));
  const group = document.createDocumentFragment();
  group.append(list, details);
  return group;
}

function fillPanel(target, panel = {}, render) {
  target.removeAttribute('data-initial-state');
  const contents = metadata(panel);
  const items = Array.isArray(panel.items) ? panel.items : [];
  target.replaceChildren(contents);
  if (items.length) target.append(render(items, panel));
  else target.append(element('p', missingMessage(panel.status), 'iv-research-missing'));
}

function showFailure(target, retry) {
  const button = element('button', t('Try again', 'Prøv igjen'), 'iv-research-retry');
  button.type = 'button';
  button.addEventListener('click', retry);
  const notice = element('p', t('The research desk could not load this data.', 'Analysen kunne ikke laste disse dataene.'));
  notice.setAttribute('role', 'status');
  target.replaceChildren(notice, button);
}

async function request(symbol, signal) {
  const url = new URL(api, location.origin);
  if (symbol) url.searchParams.set('symbol', symbol);
  const result = await fetch(url, {
    credentials: 'omit',
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)])
  });
  if (!result.ok) throw new Error('Research request failed');
  return result.json();
}

async function loadOverview() {
  const panels = new Map([...desk.querySelectorAll('[data-research-panel]')]
    .map(node => [node.dataset.researchPanel, node]));
  for (const mount of panels.values()) {
    mount.setAttribute('aria-busy', 'true');
    mount.textContent = t('Loading observations…', 'Laster observasjoner …');
  }
  try {
    const {mode, overview} = await request(null, new AbortController().signal);
    reportMode(mode);
    fillPanel(panels.get('markets'), overview.fx, items => table(
      [t('Pair', 'Par'), t('Rate', 'Kurs')],
      items.map(entry => [`${entry.base} / ${entry.quote}`, number(entry.rate, {maximumFractionDigits: 6})])
    ));
    fillPanel(panels.get('calendar'), overview.calendar, items => listing(items, entry => [
      sourceLink(entry.title, entry.sourceUrl), time(entry.time),
      entry.country ? element('small', entry.country === 'United States' ? t('United States', 'USA') : entry.country) : null
    ], {limit: 5, moreLabel: count => t(`Show ${count} more releases`, `Vis ${count} til`)}));
    fillPanel(panels.get('news'), overview.news, items => listing(items, entry => [
      sourceLink(entry.title, entry.url), time(entry.publishedAt),
      entry.source ? element('small', entry.source) : null
    ], {limit: 4, moreLabel: count => t(`Show ${count} more releases`, `Vis ${count} til`)}));
  } catch {
    const [first, ...rest] = panels.values();
    showFailure(first, loadOverview);
    for (const mount of rest) mount.textContent = missingMessage('unavailable');
  } finally {
    for (const mount of panels.values()) mount.setAttribute('aria-busy', 'false');
  }
}

const metricNames = {
  Revenues: 'Inntekter',
  OperatingIncomeLoss: 'Driftsresultat',
  NetIncomeLoss: 'Årsresultat',
  NetAssets: 'Netto eiendeler',
  NetAssetValuePerUnit: 'Netto andelsverdi',
  TotalInvestmentIncome: 'Samlede investeringsinntekter'
};

function metricLabel(fact) {
  if (language === 'en') return fact.label;
  if (fact.tag === 'NetIncomeLoss' && fact.label?.includes('attributable')) {
    return 'Årsresultat tilordnet ordinære aksjonærer';
  }
  return metricNames[fact.tag] || fact.label;
}

function revenueChart(items) {
  const periods = items
    .filter(fact => fact.tag === 'Revenues' && fact.unit === 'USD' && Number.isFinite(fact.value) && fact.value > 0 && time(fact.end))
    .sort((a, b) => a.end.localeCompare(b.end));
  if (periods.length < 2) return null;
  const maximum = Math.max(...periods.map(fact => fact.value));
  const graphic = element('figure', null, 'iv-revenue-figure');
  graphic.append(element('figcaption', t('Annual revenue', 'Årlige inntekter')));
  const list = element('ol');
  for (const fact of periods) {
    const row = element('li');
    const bar = element('meter');
    bar.max = maximum;
    bar.value = fact.value;
    bar.setAttribute('aria-hidden', 'true');
    const value = element('strong', amount(fact.value, fact.unit, {compact: true}));
    row.append(time(fact.end), bar, value);
    list.append(row);
  }
  graphic.append(list);
  return graphic;
}

function renderDetail(target, company, panels) {
  const links = element('nav', null, 'iv-research-detail-links');
  links.setAttribute('aria-label', t('Company resources', 'Selskapskilder'));
  links.append(sourceLink(t('Open SEC EDGAR', 'Åpne SEC EDGAR'), company.sourceUrl));
  const terminal = element('a', t('Open Terminal Pro', 'Åpne Terminal Pro'));
  terminal.href = `/${language}/terminal/`;
  links.append(terminal);
  const detail = document.createDocumentFragment();
  const profile = panels.profile?.items?.[0];
  const issuer = profile?.sicDescription || company.industry;
  if (issuer) detail.append(element('p', `${company.exchange} · ${issuer}`, 'iv-research-meta'));
  detail.append(links);

  function addPanel(title, name, build) {
    const section = element('section', null, 'iv-company-panel');
    section.append(element('h4', title));
    const body = element('div');
    fillPanel(body, panels[name], build);
    section.append(body);
    detail.append(section);
  }

  addPanel(t('Financial statements', 'Regnskap'), 'fundamentals', items => {
    const content = document.createDocumentFragment();
    const chart = revenueChart(items);
    if (chart) content.append(chart);
    content.append(table(
      [t('Measure', 'Regnskapspost'), t('Period end', 'Periodens slutt'), t('Value', 'Verdi')],
      items.map(fact => [sourceLink(metricLabel(fact), fact.sourceUrl), time(fact.end), amount(fact.value, fact.unit)])
    ));
    return content;
  });
  addPanel(t('Company filings', 'Selskapsmeldinger'), 'filings', items => listing(items, filing => [
    sourceLink([filing.form, filing.primaryDocumentDescription].filter(Boolean).join(' · '), filing.sourceUrl),
    time(filing.filed || filing.reportDate)
  ]));
  if (panels.peers?.items?.length) {
    addPanel(t('Other companies in this directory', 'Andre selskaper i katalogen'), 'peers', items => {
      const group = element('div');
      group.append(table(
        [t('Company', 'Selskap'), t('Period end', 'Periodens slutt'), t('Revenue', 'Inntekter')],
        items.map(peer => [sourceLink(peer.symbol, peer.sourceUrl), time(peer.fiscalEnd), amount(peer.revenue, peer.unit)])
      ));
      group.append(element('p', t('Fiscal periods can differ across issuers.', 'Regnskapsperioder kan variere mellom utstedere.'), 'iv-research-missing'));
      return group;
    });
  }
  addPanel(t('Share price', 'Aksjekurs'), 'price', () => element('p', t('Open Terminal Pro to view eligible quotes.', 'Åpne Terminal Pro for tilgjengelige kurser.')));
  addPanel(t('Analyst coverage', 'Analytikerdekning'), 'analysts', () => element('p', t('See source for coverage.', 'Se kilden for dekning.')));
  target.replaceChildren(detail);
}

function initialize() {
  const form = desk.querySelector('form[role="search"]');
  const search = form.querySelector('input');
  const rows = [...desk.querySelectorAll('[data-research-symbol]')];
  const status = desk.querySelector('[data-research-search-status]');
  const result = desk.querySelector('[data-research-detail]');
  const title = result.querySelector('h3');
  const items = result.querySelector('[data-research-detail-panels]');
  let activeRequest;
  let activeSymbol;

  function filter(query) {
    const clean = query.trim().toLocaleLowerCase(locale);
    const visible = rows.filter(link => {
      const company = companies.get(link.dataset.researchSymbol);
      const matches = !clean || `${company.symbol} ${company.name}`.toLocaleLowerCase(locale).includes(clean);
      link.parentElement.hidden = !matches;
      return matches;
    });
    status.textContent = !clean ? '' : visible.length
      ? `${visible.length} ${t(visible.length === 1 ? 'company found' : 'companies found', visible.length === 1 ? 'selskap funnet' : 'selskaper funnet')}`
      : t('No matches in this directory. Try another name or ticker.', 'Ingen treff i katalogen. Prøv et annet navn eller en annen ticker.');
    return visible;
  }

  function recordSelection(symbol) {
    for (const link of rows) {
      if (link.dataset.researchSymbol === symbol) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
    for (const link of document.querySelectorAll('.iv-lang a')) {
      const target = new URL(link.href, location.href);
      if (target.origin !== location.origin) continue;
      if (symbol) target.searchParams.set('symbol', symbol);
      else target.searchParams.delete('symbol');
      target.hash = location.hash;
      link.href = target.href;
    }
  }

  async function loadDetail(symbol, {focus = false} = {}) {
    activeRequest?.abort();
    const row = companies.get(symbol);
    activeSymbol = row?.symbol;
    recordSelection(activeSymbol);
    result.hidden = !row;
    if (!row) return;
    const controller = new AbortController();
    activeRequest = controller;
    title.textContent = `${row.name} · ${row.symbol}`;
    const loading = element('p', t('Loading company research…', 'Laster selskapsanalyse …'));
    loading.setAttribute('role', 'status');
    items.replaceChildren(loading);
    items.setAttribute('aria-busy', 'true');
    if (focus) title.focus({preventScroll: true});
    if (focus || location.hash === '#company-detail') result.scrollIntoView({block: 'start'});
    try {
      const payload = await request(row.symbol, controller.signal);
      if (controller.signal.aborted) return;
      reportMode(payload.mode);
      renderDetail(items, payload.company, payload.detail);
    } catch {
      if (controller.signal.aborted) return;
      showFailure(items, () => loadDetail(row.symbol, {focus: true}));
      items.append(sourceLink(t('Find the original SEC filings', 'Finn de opprinnelige meldingene hos SEC'), row.sourceUrl));
    } finally {
      if (activeRequest === controller) items.setAttribute('aria-busy', 'false');
    }
  }

  function select(symbol) {
    if (!companies.has(symbol)) return;
    const selected = new URL(desk.dataset.researchRoute, location.href);
    selected.searchParams.set('symbol', symbol);
    selected.hash = 'company-detail';
    if (selected.href !== location.href) history.pushState(null, '', selected.href);
    loadDetail(symbol, {focus: true});
  }

  function currentLocation() {
    return new URL(location.href).searchParams.get('symbol')?.toUpperCase();
  }

  rows.forEach(link => {
    const target = new URL(desk.dataset.researchRoute, location.href);
    target.searchParams.set('symbol', link.dataset.researchSymbol);
    target.hash = 'company-detail';
    link.href = target.href;
    link.addEventListener('click', event => {
      if (event.metaKey || event.altKey || event.shiftKey || event.ctrlKey) return;
      event.preventDefault();
      select(link.dataset.researchSymbol);
    });
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    const value = search.value.trim().toUpperCase();
    const visible = filter(search.value);
    if (companies.has(value)) select(value);
    else if (visible.length === 1) select(visible[0].dataset.researchSymbol);
  });
  search.addEventListener('input', () => filter(search.value));
  search.disabled = false;
  form.querySelector('button').disabled = false;

  addEventListener('popstate', () => {
    search.value = '';
    filter('');
    loadDetail(currentLocation());
  });
  addEventListener('hashchange', () => recordSelection(activeSymbol));

  const menu = document.querySelector('.iv-menu-button');
  const mobileNav = document.querySelector('.iv-mobile-nav');
  matchMedia('(min-width: 1181px)').addEventListener('change', event => {
    if (!event.matches || !menu || !mobileNav) return;
    const focusWasInside = mobileNav.contains(document.activeElement);
    mobileNav.hidden = true;
    menu.setAttribute('aria-expanded', 'false');
    if (focusWasInside) document.querySelector('.iv-brand')?.focus();
  });
  document.body.dataset.researchReady = 'true';
  loadDetail(currentLocation());
  loadOverview();
}

if (desk) initialize();
