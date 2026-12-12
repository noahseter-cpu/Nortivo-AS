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

function normalizeSearch(value) {
  return value.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase(locale).trim();
}

function initializeQuickFind() {
  const dialog = document.querySelector('[data-quick-dialog]');
  const trigger = document.querySelector('[data-quick-find]');
  if (!dialog || !trigger || typeof dialog.showModal !== 'function') return;

  const input = dialog.querySelector('input');
  const form = dialog.querySelector('form[role="search"]');
  const results = dialog.querySelector('[data-quick-results]');
  const status = dialog.querySelector('[data-quick-status]');
  const route = dialog.dataset.researchRoute;
  const report = document.querySelector('.iv-colophon a[href*="/report-2026/"]');
  const liveMarkets = document.querySelector('a[href$="/live-markets/"]');
  const sectionLinks = [
    [t('Live Markets', 'Live-markeder'), liveMarkets?.href, 'prices quotes indices crypto kurser indekser krypto'],
    [t('Companies', 'Selskaper'), route + '#companies', 'stocks equities issuer selskap aksjer'],
    [t('Currency reference rates', 'Valutakurser'), route + '#markets', 'currencies forex fx nok usd eur ecb valuta'],
    [t('Economic calendar', 'Økonomisk kalender'), route + '#calendar', 'bls bea employment inflation releases jobb inflasjon'],
    [t('Official market releases', 'Offisielle markedsmeldinger'), route + '#news', 'fed news federal reserve central bank nyheter'],
    [t('Sources and coverage', 'Kilder og dekning'), route + '#sources', 'sec edgar ecb bls data'],
    [t('Trading report', 'Handelsrapport'), report?.href, '2026 nortivo results resultat'],
    [t('Plans and pricing', 'Abonnementer og priser'), `/${language}/pricing/`, 'subscriptions price kostnad abonnement'],
    [t('My portfolio', 'Min portefølje'), `/${language}/portfolio/`, 'transactions holdings beholdninger'],
    [t('Invest support', 'Kundestøtte'), `/${language}/support/`, 'contact help hjelp kontakt'],
    ['Terminal Pro', `/${language}/terminal/`, 'charts quotes market charts handel aksjekurs']
  ].filter(([, href]) => href).map(([label, href, terms]) => ({label, href, terms}));
  const issuerLinks = researchCompanies.map(company => ({
    label: company.name,
    href: `${route}?symbol=${encodeURIComponent(company.symbol)}#company-detail`,
    description: company.symbol + ' · ' + company.exchange,
    terms: company.symbol + ' ' + company.industry
  }));
  let opener;
  let navigating = false;

  function list(groupTitle, entries) {
    const group = element('section', null, 'iv-quick-group');
    group.append(element('h3', groupTitle));
    const items = element('ul');
    for (const entry of entries) {
      const item = element('li');
      const link = element('a', entry.label);
      link.href = entry.href;
      if (entry.description) link.append(element('small', entry.description));
      item.append(link);
      items.append(item);
    }
    group.append(items);
    results.append(group);
  }

  function update() {
    const query = normalizeSearch(input.value);
    const parts = query.split(/\s+/).filter(Boolean);
    function find(entries, initial) {
      if (!query) return entries.slice(0, initial);
      return entries.map(entry => {
        const label = normalizeSearch(entry.label);
        const terms = normalizeSearch(entry.terms);
        const text = label + ' ' + terms;
        const rank = parts.every(part => text.includes(part))
          ? (label.startsWith(query) || terms.startsWith(query) ? 2 : 1)
          : 0;
        return {entry, rank};
      }).filter(match => match.rank).sort((a, b) => b.rank - a.rank).map(match => match.entry);
    }
    const issuers = find(issuerLinks, 4);
    const sections = find(sectionLinks, 5);
    const count = issuers.length + sections.length;
    results.replaceChildren();
    if (issuers.length) list(t('Companies', 'Selskaper'), issuers);
    if (sections.length) list(t('Sections', 'Seksjoner'), sections);
    status.textContent = count
      ? t(`${count} matches`, `${count} treff`)
      : t('No matches. Try a company name, ticker or section.', 'Ingen treff. Prøv et selskapsnavn, en ticker eller en seksjon.');
  }

  function open() {
    if (document.querySelector('dialog[open]')) return;
    opener = document.activeElement;
    navigating = false;
    input.value = '';
    update();
    dialog.showModal();
    input.focus({preventScroll: true});
  }

  input.addEventListener('input', update);
  trigger.addEventListener('click', open);
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.altKey) return;
    const key = event.key.toLowerCase();
    const editable = event.target.closest?.('input,select,textarea,[contenteditable="true"]');
    const shortcut = key === 'k' && (event.ctrlKey || event.metaKey);
    const slash = key === '/' && !event.ctrlKey && !event.metaKey && !editable;
    if (!shortcut && !slash || dialog.open || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    open();
  });
  dialog.addEventListener('keydown', event => {
    if (event.isComposing) return;
    // A populated search input otherwise consumes Escape to clear the query.
    if (event.key === 'Escape') {
      event.preventDefault();
      dialog.close();
      return;
    }
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    const links = [...results.querySelectorAll('a')];
    const active = links.indexOf(document.activeElement);
    if (active < 0 && document.activeElement !== input || !links.length) return;
    event.preventDefault();
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const target = active === -1 ? (delta > 0 ? links[0] : links.at(-1)) : links[active + delta] || input;
    target.focus();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    results.querySelector('a')?.click();
  });
  results.addEventListener('click', event => {
    if (event.metaKey || event.altKey || event.shiftKey || event.ctrlKey) return;
    if (!event.target.closest('a')) return;
    navigating = true;
    dialog.close();
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
  dialog.addEventListener('close', () => {
    if (!navigating) (opener instanceof HTMLElement ? opener : trigger).focus({preventScroll: true});
  });
  trigger.hidden = false;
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

function calendarSchedule(items) {
  const calendar = element('div', null, 'iv-release-calendar');
  const controls = element('fieldset', null, 'iv-release-controls');
  controls.append(element('legend', t('Release time zone', 'Tidssone for publisering')));
  const zones = [
    ['Europe/Oslo', 'Oslo'],
    ['America/New_York', 'New York']
  ];
  const output = element('div', null, 'iv-release-days');
  const dateAt = (value, timeZone) => {
    const parts = new Intl.DateTimeFormat('en-CA', {year:'numeric', month:'2-digit', day:'2-digit', timeZone})
      .formatToParts(value);
    return ['year','month','day'].map(key => parts.find(part => part.type === key)?.value).join('-');
  };
  const days = new Map();
  let zone = zones[0][0];
  let range = 0;
  const rangeGroup = element('fieldset', null, 'iv-release-controls');
  rangeGroup.append(element('legend', t('Show releases', 'Vis publiseringer')));

  function draw() {
    days.clear();
    output.replaceChildren();
    const localDay = dateAt(new Date(), zone);
    const today = new Date(localDay + 'T00:00:00Z');
    const until = new Date(today.getTime() + range * 86400000).toISOString().slice(0, 10);
    for (const item of items) {
      const next = new Date(item.time);
      if (!Number.isFinite(next.getTime())) continue;
      const key = dateAt(next, zone);
      if (range && (key < localDay || key >= until)) continue;
      if (!days.has(key)) days.set(key, []);
      days.get(key).push(item);
    }
    for (const [date, events] of [...days].sort(([a], [b]) => a.localeCompare(b))) {
      const group = element('div', null, 'iv-release-day');
      const heading = element('h3');
      heading.append(time(date));
      group.append(heading, listing(events, event => {
        const clock = element('time', new Intl.DateTimeFormat(locale, {timeStyle: 'short', timeZone: zone}).format(new Date(event.time)));
        clock.dateTime = event.time;
        return [sourceLink(event.title, event.sourceUrl), clock];
      }));
      output.append(group);
    }
    if (!days.size) output.append(element('p', t('No scheduled releases in this window.', 'Ingen planlagte publiseringer i perioden.'), 'iv-research-missing'));
  }

  function addChoice(group, label, selected, change) {
    const button = element('button', label);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(selected));
    button.addEventListener('click', () => {
      for (const sibling of group.querySelectorAll('button')) sibling.setAttribute('aria-pressed', String(sibling === button));
      change();
      draw();
    });
    group.append(button);
  }

  for (const [value, label] of zones) addChoice(controls, label, value === zone, () => { zone = value; });
  for (const [value, label] of [[0, t('All dates', 'Alle datoer')], [7, t('Next 7 days', 'Neste 7 dager')]]) {
    addChoice(rangeGroup, label, value === range, () => { range = value; });
  }
  calendar.append(controls, rangeGroup, output);
  draw();
  return calendar;
}

function currencyHistory(items) {
  const series = items.filter(item => item.base === 'EUR' && item.quote === 'NOK' &&
    Number.isFinite(item.rate) && item.rate > 0 && /^\d{4}-\d{2}-\d{2}$/.test(item.observationDate));
  if (!series.length) return element('p', missingMessage('available'), 'iv-research-missing');

  const figure = element('figure', null, 'iv-fx-history');
  const caption = element('figcaption', t('EUR / NOK reference-rate history', 'Historiske referansekurser for EUR / NOK'));
  const periods = element('fieldset', null, 'iv-release-controls');
  periods.append(element('legend', t('Observation window', 'Observasjonsperiode')));
  const graphic = element('div', null, 'iv-fx-plot');
  const details = element('details', null, 'iv-research-more');
  const values = element('div');
  details.append(element('summary', t('Dated observations', 'Daterte observasjoner')), values);
  const canvas = element('canvas');
  canvas.width = 600;
  canvas.height = 180;
  canvas.setAttribute('aria-hidden', 'true');
  const axes = element('div', null, 'iv-fx-dates');
  const context = canvas.getContext('2d');
  if (context) graphic.append(canvas, axes);

  function render(count) {
    const observations = series.slice(-count);
    const dates = observations.map(item => item.observationDate);
    values.replaceChildren(table(
      [t('Date', 'Dato'), t('NOK per EUR', 'NOK per EUR')],
      observations.map(item => [time(item.observationDate), number(item.rate, {maximumFractionDigits:6})])
    ));
    if (!context) return;
    axes.replaceChildren(time(dates[0]), time(dates.at(-1)));
    const rates = observations.map(item => item.rate);
    const low = Math.min(...rates);
    const high = Math.max(...rates);
    const inner = 18;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = '#3a3e48';
    context.lineWidth = 1;
    for (const ratio of [0, .5, 1]) {
      const y = inner + ratio * (canvas.height - inner * 2);
      context.beginPath();
      context.moveTo(inner, y);
      context.lineTo(canvas.width - inner, y);
      context.stroke();
    }
    context.beginPath();
    let lastX = 0;
    let lastY = 0;
    rates.forEach((rate, index) => {
      lastX = inner + index / Math.max(rates.length - 1, 1) * (canvas.width - inner * 2);
      const ratio = high === low ? .5 : (high - rate) / (high - low);
      lastY = inner + ratio * (canvas.height - inner * 2);
      if (index === 0) context.moveTo(lastX, lastY);
      else context.lineTo(lastX, lastY);
    });
    context.strokeStyle = '#c3b9ff';
    context.lineWidth = 3;
    context.stroke();
    context.beginPath();
    context.arc(lastX, lastY, 4, 0, Math.PI * 2);
    context.fillStyle = '#c3b9ff';
    context.fill();
  }

  for (const count of [7, 30]) {
    const button = element('button', t(`Last ${count}`, `Siste ${count}`));
    button.type = 'button';
    button.setAttribute('aria-label', t(`Last ${count} observations`, `Siste ${count} observasjoner`));
    button.setAttribute('aria-pressed', String(count === 30));
    button.addEventListener('click', () => {
      for (const other of periods.querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === button));
      render(count);
    });
    periods.append(button);
  }
  figure.append(caption, periods, graphic, details);
  render(30);
  return figure;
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
    if (overview.fxHistory) {
      const history = element('div', null, 'iv-fx-history-panel');
      fillPanel(history, overview.fxHistory, currencyHistory);
      panels.get('markets').append(history);
    }
    fillPanel(panels.get('calendar'), overview.calendar, calendarSchedule);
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

function annualChart(items) {
  const metrics = [
    ['Revenues', t('Revenue', 'Inntekter')],
    ['OperatingIncomeLoss', t('Operating income', 'Driftsresultat')],
    ['NetIncomeLoss', t('Net income', 'Årsresultat')]
  ].map(([tag, label]) => ({
    label,
    periods: items.filter(fact => fact.tag === tag && fact.unit === 'USD' && Number.isFinite(fact.value) && time(fact.end))
      .sort((a, b) => a.end.localeCompare(b.end))
  })).filter(metric => metric.periods.length >= 2);
  if (!metrics.length) return null;
  const graphic = element('figure', null, 'iv-revenue-figure');
  const caption = element('figcaption');
  const controls = element('fieldset', null, 'iv-release-controls');
  controls.append(element('legend', t('Financial measure', 'Regnskapspost')));
  const list = element('ol');

  function render(metric) {
    caption.textContent = metricLabel(metric.periods.at(-1));
    list.replaceChildren();
    const maximum = Math.max(...metric.periods.map(fact => Math.abs(fact.value))) || 1;
    for (const fact of metric.periods) {
      const row = element('li');
      const bar = element('meter');
      bar.classList.toggle('iv-meter-negative', fact.value < 0);
      bar.max = maximum;
      bar.value = Math.abs(fact.value);
      bar.setAttribute('aria-hidden', 'true');
      const value = element('strong', amount(fact.value, fact.unit, {compact: true}));
      row.append(time(fact.end), bar, value);
      list.append(row);
    }
  }

  for (const metric of metrics) {
    const button = element('button', metric.label);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(metric === metrics[0]));
    button.addEventListener('click', () => {
      for (const other of controls.querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === button));
      render(metric);
    });
    controls.append(button);
  }
  graphic.append(caption);
  if (metrics.length > 1) graphic.append(controls);
  graphic.append(list);
  render(metrics[0]);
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
  const index = element('nav', null, 'iv-company-index');
  index.setAttribute('aria-label', t('Company sections', 'Selskapsseksjoner'));
  const profile = panels.profile?.items?.[0];
  const issuer = profile?.sicDescription || company.industry;
  if (issuer) detail.append(element('p', `${company.exchange} · ${issuer}`, 'iv-research-meta'));
  detail.append(links);
  detail.append(index);

  function addPanel(title, name, build, indexLabel = title) {
    const section = element('section', null, 'iv-company-panel');
    section.id = 'company-' + name;
    const heading = element('h4', title);
    heading.id = section.id + '-title';
    heading.tabIndex = -1;
    section.setAttribute('aria-labelledby', heading.id);
    section.append(heading);
    const body = element('div');
    fillPanel(body, panels[name], build);
    section.append(body);
    detail.append(section);
    const jump = element('a', indexLabel);
    jump.href = '#' + section.id;
    jump.addEventListener('click', event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      heading.focus({preventScroll: true});
    });
    index.append(jump);
  }

  addPanel(t('Financial statements', 'Regnskap'), 'fundamentals', items => {
    const content = document.createDocumentFragment();
    const chart = annualChart(items);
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
    }, t('Comparison', 'Sammenligning'));
  }
  addPanel(t('Share price', 'Aksjekurs'), 'price', () => element('p', t('Open Terminal Pro to view eligible quotes.', 'Åpne Terminal Pro for tilgjengelige kurser.')));
  addPanel(t('Analyst coverage', 'Analytikerdekning'), 'analysts', () => element('p', t('See source for coverage.', 'Se kilden for dekning.')));
  target.replaceChildren(detail);
  const section = target.querySelectorAll('.iv-company-panel');
  for (const panel of section) {
    if ('#' + panel.id === location.hash) panel.scrollIntoView({block: 'start'});
  }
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
    if (currentLocation() === activeSymbol) return;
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

initializeQuickFind();
if (desk) initialize();
