import { readFileSync } from 'node:fs';

export const researchDesign = readFileSync(new URL('./market-edition-research-design.css', import.meta.url), 'utf8');

// The archive uses sibling-relative links. After import these links include the
// public collection path; the original controller still needs the tool slug.
export function restoreToolFigures(source) {
  return source.replace('r.getAttribute("href").replace(/\\//g,"")',
    'new URL(r.href).pathname.split("/").filter(Boolean).pop()');
}

function mountCompanyHistoryFigure() {
  const header = document.querySelector('.co .page__head');
  const data = document.querySelector('#co-data');
  if (!header || !data || header.querySelector('.co-history')) return;
  let snapshot;
  try { snapshot = JSON.parse(data.textContent); } catch { return; }
  if (!Array.isArray(snapshot?.hist)) return;
  const points = snapshot.hist.filter(row => Array.isArray(row) && /^\d{4}-\d{2}-\d{2}$/.test(row[0]) &&
    Number.isFinite(Date.parse(row[0])) && Number.isFinite(row[1]));
  if (points.length < 2 || points[0][1] <= 0) return;

  const first = points[0], last = points.at(-1);
  const change = (last[1] / first[1] - 1) * 100;
  const changeText = new Intl.NumberFormat('en', {
    style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero',
  }).format(change / 100);
  const dateLabel = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const figure = document.createElement('figure');
  figure.className = 'co-history';
  figure.innerHTML = '<figcaption><span>Price history</span><strong></strong></figcaption><svg viewBox="0 0 480 104" preserveAspectRatio="none" aria-hidden="true" focusable="false"><defs><linearGradient id="co-history-fill" x2="0" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="currentColor" stop-opacity=".18"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><path class="co-history__grid" d="M0 12H480 M0 50H480 M0 88H480"/><path fill="url(#co-history-fill)" data-area/><path class="co-history__line" data-line/></svg><div class="co-history__period"><time></time><time></time></div>';
  const stat = figure.querySelector('strong');
  stat.textContent = changeText;
  const dates = figure.querySelectorAll('time');
  for (const [index, row] of [first, last].entries()) {
    dates[index].dateTime = row[0];
    dates[index].textContent = dateLabel.format(new Date(row[0] + 'T00:00:00Z'));
  }

  const prices = points.map(row => row[1]);
  const min = Math.min(...prices), max = Math.max(...prices);
  const line = prices.map((price, i) => {
    const x = i * 480 / (prices.length - 1);
    const y = max === min ? 50 : 91 - (price - min) / (max - min) * 82;
    return (i === 0 ? 'M' : 'L') + x.toFixed(2) + ' ' + y.toFixed(2);
  }).join(' ');
  figure.querySelector('[data-line]').setAttribute('d', line);
  figure.querySelector('[data-area]').setAttribute('d', line + ' L480 104 L0 104 Z');
  header.append(figure);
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
