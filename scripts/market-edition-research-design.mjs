import { readFileSync } from 'node:fs';

export const researchDesign = readFileSync(new URL('./market-edition-research-design.css', import.meta.url), 'utf8');

// The archive uses sibling-relative links. After import these links include the
// public collection path; the original controller still needs the tool slug.
export function restoreToolFigures(source) {
  return source.replace('r.getAttribute("href").replace(/\\//g,"")',
    'new URL(r.href).pathname.split("/").filter(Boolean).pop()');
}


// Reflect the current section in the same menu on topic pages and deep links.
function markMarketSection() {
  const nav = document.getElementById('site-nav');
  if (!nav) return;
  const route = location.pathname.split('/')[1];
  const groups = {
    markets: ['calendar','companies','dashboards','fed-rates','fx','markets','world'],
    'research-map': ['central-banks','chart-of-the-day','market-history','recession-watch','reports','research','research-map','analyzer'],
    'tools-map': ['tools-map','lab','simulators','leagues'],
    careers: ['careers','application-tracker','break-into-wall-street','cv-builder','division-test','firms','interview-prep','interview-simulator','recruiting-calendar']
  };
  const section = Object.keys(groups).find(key => groups[key].includes(route)) || route;
  for (const link of nav.querySelectorAll('a.nav__btn')) {
    if (link.origin === location.origin && link.pathname === '/' + section + '/') {
      link.setAttribute('aria-current', link.pathname === location.pathname ? 'page' : 'location');
    }
  }
}

export function addMarketSection(source) {
  if (source.includes('function markMarketSection(')) return source;
  return source + '\n;(' + markMarketSection.toString() + ')();\n';
}

function mountCompanyHistoryFigure() {
  const header = document.querySelector('.co .page__head');
  const data = document.querySelector('#co-data');
  if (!header || !data || header.querySelector('.co-history')) return;
  let snapshot;
  try { snapshot = JSON.parse(data.textContent); } catch { return; }
  if (!Array.isArray(snapshot?.hist)) return;
  const history = snapshot.hist.filter(row => Array.isArray(row) && /^\d{4}-\d{2}-\d{2}$/.test(row[0]) &&
    Number.isFinite(Date.parse(row[0])) && Number.isFinite(row[1]) && row[1] > 0);
  if (history.length < 2) return;

  const figure = document.createElement('figure');
  figure.className = 'co-history';
  figure.innerHTML = `
    <figcaption><span>Price history</span><strong></strong></figcaption>
    <div class="co-history__tools">
      <span class="co-history__readout"></span>
      <div role="group" aria-label="Price history period"></div>
    </div>
    <div class="co-history__plot">
      <canvas aria-hidden="true"></canvas>
      <input type="range" min="0" step="1" aria-label="Price on the selected date">
    </div>
    <div class="co-history__period"><time></time><time></time></div>`;
  const canvas = figure.querySelector('canvas');
  const context = canvas.getContext('2d');
  if (!context) return;
  const slider = figure.querySelector('input');
  const readout = figure.querySelector('.co-history__readout');
  const buttons = figure.querySelector('[role=group]');
  const percent = new Intl.NumberFormat('en', {
    style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero'
  });
  const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const decimals = Number.isInteger(snapshot.pd) && snapshot.pd >= 0 && snapshot.pd <= 8 ? snapshot.pd : 2;
  const price = new Intl.NumberFormat('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  // The feed can lead the historical close series. Preserve the separate
  // observation and leave a gap wherever sessions are missing.
  const lastClose = history.at(-1);
  const quoteDay = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'
  });
  let last = lastClose;
  let lastTimestamp = 0;
  function acceptQuote(quote) {
    if (!quote || typeof snapshot.t !== 'string' || quote.t !== snapshot.t.replace(/-([A-Z])$/, '.$1') ||
        quote.currency !== 'USD' || snapshot.cur !== '$' ||
        !Number.isFinite(quote.price) || quote.price <= 0 || !Number.isFinite(quote.time) ||
        quote.time <= lastTimestamp || quote.time * 1000 > Date.now() + 5000) return false;
    const day = quoteDay.format(quote.time * 1000);
    if (day <= lastClose[0]) return false;
    lastTimestamp = quote.time;
    if (last[0] === day && last[1] === quote.price) return false;
    if (last !== lastClose) history.pop();
    last = [day, quote.price];
    history.push(last);
    return true;
  }
  acceptQuote(snapshot.latestQuote);
  let points = history;
  let min, max;

  function draw(index) {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(width * ratio), h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const x = i => 5 + (width - 10) * i / (points.length - 1);
    const y = value => min === max ? height / 2 : height - 8 - (height - 16) * (value - min) / (max - min);
    context.strokeStyle = '#96a7bb42';
    context.lineWidth = 1;
    context.setLineDash([3, 5]);
    context.beginPath();
    for (const level of [8, height / 2, height - 8]) {
      context.moveTo(0, level);
      context.lineTo(width, level);
    }
    context.stroke();
    context.setLineDash([]);
    context.beginPath();
    const endIndex = points.length - (last === lastClose ? 1 : 2);
    for (let i = 0; i <= endIndex; i++) context.lineTo(x(i), y(points[i][1]));
    context.lineJoin = 'round';
    context.strokeStyle = '#d3dce6';
    context.lineWidth = 1.65;
    context.stroke();
    const shade = context.createLinearGradient(0, 0, 0, height);
    shade.addColorStop(0, '#c5d9f03b');
    shade.addColorStop(1, '#9db3ce00');
    context.lineTo(x(endIndex), height);
    context.lineTo(5, height);
    context.fillStyle = shade;
    context.fill();
    if (last !== lastClose) {
      const qx = x(points.length - 1);
      context.setLineDash([2, 4]);
      context.beginPath();
      context.moveTo(x(endIndex), y(lastClose[1]));
      context.lineTo(qx, y(last[1]));
      context.stroke();
      context.setLineDash([]);
      context.beginPath();
      context.arc(qx, y(last[1]), 3, 0, 2 * Math.PI);
      context.fillStyle = '#d3dce6';
      context.fill();
    }
    const cx = x(index), cy = y(points[index][1]);
    context.beginPath();
    context.moveTo(cx, 0);
    context.lineTo(cx, height);
    context.strokeStyle = '#c5d9f066';
    context.lineWidth = 1;
    context.stroke();
    context.beginPath();
    context.arc(cx, cy, 3.5, 0, 2 * Math.PI);
    context.fillStyle = '#f4f8ff';
    context.fill();
  }

  function inspect(index) {
    const [day, close] = points[index];
    const label = date.format(new Date(day)) + ' · ' + (snapshot.cur || '') + price.format(close) +
      (last !== lastClose && index === points.length - 1 ? ' · Quote' : '');
    readout.textContent = label;
    slider.value = index;
    slider.setAttribute('aria-valuetext', label);
    draw(index);
  }

  let activeMonths = 0;
  function period(button, months, preserve = false) {
    activeMonths = months;
    const selected = preserve && slider.valueAsNumber < points.length - 1 ? points[slider.valueAsNumber][0] : null;
    points = history.slice(periodStart(months));
    min = Math.min(...points.map(row => row[1]));
    max = Math.max(...points.map(row => row[1]));
    for (const item of buttons.children) item.setAttribute('aria-pressed', String(item === button));
    figure.querySelector('strong').textContent = percent.format(last[1] / points[0][1] - 1);
    const times = figure.querySelectorAll('time');
    [points[0], last].forEach(([day], i) => {
      times[i].dateTime = day;
      times[i].textContent = date.format(new Date(day));
    });
    slider.max = points.length - 1;
    const index = selected ? points.findIndex(([day]) => day === selected) : -1;
    inspect(index < 0 ? points.length - 1 : index);
  }

  function periodStart(months) {
    if (!months) return 0;
    const end = new Date(last[0]);
    const startDate = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - months, 1));
    const monthEnd = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - months + 1, 0));
    startDate.setUTCDate(Math.min(monthEnd.getUTCDate(), end.getUTCDate()));
    const threshold = startDate.toISOString().slice(0, 10);
    return history.findIndex(row => row[0] >= threshold);
  }
  for (const months of [1, 3, 6, 0]) {
    const start = periodStart(months);
    if (months && (start <= 0 || start >= history.length - 1)) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = months ? months + 'M' : 'All';
    button.setAttribute('aria-label', months ? months + (months === 1 ? ' month' : ' months') : 'Full history');
    button.addEventListener('click', () => period(button, months));
    buttons.append(button);
  }
  buttons.hidden = buttons.children.length < 2;
  slider.addEventListener('input', () => inspect(slider.valueAsNumber));
  slider.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || event.buttons) return;
    const fraction = Math.min(1, Math.max(0, event.offsetX / slider.clientWidth));
    inspect(Math.round(fraction * (points.length - 1)));
  });
  slider.addEventListener('pointerleave', () => {
    if (!slider.matches(':focus')) inspect(points.length - 1);
  });
  slider.addEventListener('blur', () => inspect(points.length - 1));
  header.append(figure);
  period(buttons.lastElementChild, 0);
  window.addEventListener('co-quote', event => {
    if (!acceptQuote(event.detail)) return;
    const active = buttons.querySelector('[aria-pressed="true"]');
    if (periodStart(activeMonths) >= history.length - 1) period(buttons.lastElementChild, 0);
    else period(active, activeMonths, true);
  });
  if ('ResizeObserver' in window) new ResizeObserver(() => draw(slider.valueAsNumber)).observe(canvas);
}

export function addCompanyHistoryFigure(source) {
  return source.includes('function mountCompanyHistoryFigure(') ? source : '(' + mountCompanyHistoryFigure.toString() + ')();\n' + source;
}

export function addNoteOutline(html, relativePath) {
  if (!/^(reports|fx)\/\d{4}-\d{2}-\d{2}\/index\.html$/.test(relativePath) || html.includes('class="note-outline"')) return html;
  const headings = [...html.matchAll(/<h2\s+id="((?:s-|fx-)[\w-]+)">([^<>]+)<\/h2>/g)];
  if (headings.length < 2) return html;
  const items = headings.map(([, id, title]) => '<li><a href="#' + id + '">' + title + '</a></li>').join('');
  const outline = '<details class="note-outline"><summary>In this note <span>' + headings.length +
    ' sections</span></summary><nav aria-label="Sections in this note"><ul>' + items + '</ul></nav></details>';
  return html.replace(/(<aside class="report__side"[^>]*>[\s\S]*?)(<\/aside>)/, '$1' + outline + '$2');
}

export function groupDashboardSeries(html, relativePath) {
  if (!/^dashboards\/[a-z-]+\/index\.html$/.test(relativePath)) return html;
  const old = '<div class="dd__cgroup dd__show" hidden><span class="cl__glabel" id="dd-show-l">Show</span><div class="dd__toggles" role="group" aria-labelledby="dd-show-l"></div></div>';
  const next = '<details class="dd__cgroup dd__show" hidden><summary id="dd-show-l">Chart series</summary><div class="dd__toggles" role="group" aria-labelledby="dd-show-l"></div></details>';
  return html.replace(old, next);
}

const mixedUpSimulators = {
  'simulators/guess-the-fed/index.html': {
    previous: 'Panic Test', name: 'Guess the Fed', route: 'guess-the-fed',
    description: "Ten hidden months from the Fed's history since 1983. With the figures it had, will it cut, hold or hike?",
  },
  'simulators/portfolio-builder/index.html': {
    previous: 'Guess the Fed', name: 'Portfolio Builder', route: 'portfolio-builder',
    description: 'Split $10,000 between US stocks, bonds and cash and run it through ten hidden years, against the classic 60/40.',
  },
};

// These two archived covers belong to different games. Retain the simulator
// itself, its data and captions, and use its entry in Andra's simulator index.
export function correctSimulatorCover(html, relativePath) {
  const game = mixedUpSimulators[relativePath];
  if (!game) return html;
  let cover = html.replaceAll(game.previous, game.name)
    .replace(/(<(?:link rel="canonical" href|meta property="og:url" content)="[^"]*\/simulators\/)[\w-]+(\/")/g,
      (_match, prefix, suffix) => prefix + game.route + suffix)
    .replace(/(<meta (?:name="description"|property="og:description") content=")[^"]*(")/g,
      (_match, prefix, suffix) => prefix + game.description + suffix);
  if (game.route === 'guess-the-fed') cover = cover.replace(/(#)market-replays(">)(Market replays)(<\/a>)/, '$1strategy-games$2Strategy games$4');
  return cover;
}

function mountOpeningAllocation() {
  const form = document.querySelector('.pb-form');
  const placeholder = document.querySelector('.pb-empty');
  if (!form || !placeholder || placeholder.classList.contains('pb-allocation')) return;
  const preview = document.createElement('figure');
  preview.className = 'pb-empty pb-allocation';
  preview.dataset.pb = 'empty';
  preview.innerHTML = '<figcaption><span>Opening allocation</span><strong>$10,000</strong></figcaption><div class="pb-allocation__bar" aria-hidden="true"><i></i><i></i><i></i></div><dl></dl>';
  const bars = [...preview.querySelectorAll('i')];
  const fields = ['Stocks', 'Bonds', 'Cash'].map(name => {
    const row = document.createElement('div');
    const label = document.createElement('dt');
    const value = document.createElement('dd');
    label.textContent = name;
    row.append(label, value);
    preview.querySelector('dl').append(row);
    return value;
  });
  const dollar = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  const update = () => {
    const stocks = Number(form.querySelector('[data-pb="s"]').value);
    const bonds = Number(form.querySelector('[data-pb="b"]').value);
    [stocks, bonds, 100 - stocks - bonds].forEach((weight, i) => {
      bars[i].style.width = weight + '%';
      fields[i].textContent = dollar.format(weight * 100);
    });
  };
  placeholder.replaceWith(preview);
  form.addEventListener('input', update);
  update();
}

export function addOpeningAllocation(source) {
  return source.includes('function mountOpeningAllocation(') ? source : source + '\n;(' + mountOpeningAllocation.toString() + ')();\n';
}

export const simulatorWatermark = `
.term .ov::before {
  inset: 16px 18px auto auto;
  width: clamp(32px, 4.8vw, 72px);
  height: clamp(32px, 4.8vw, 72px);
  background-position: center; background-size: contain;
  opacity: .18;
}
@media (max-width: 700px), (max-height: 600px) {
  .term .ov::before { inset: 7px 7px auto auto; width: 23px; height: 23px; opacity: .12; }
}
`;
