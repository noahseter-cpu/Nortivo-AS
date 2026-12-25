import { copyFile, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ensurePublic, importMarketAsset, importMarketHtml, publicFiles } from './import-andra-edition.mjs';
import { buildKorvntHedgeFundData } from './build-korvnt-hedge-fund-data.mjs';
import { buildPublicPages, buildStandalonePreview } from './build-public-pages.mjs';
import { marketEditionStoragePath } from '../netlify/routing/market-edition.mjs';

const DEFAULT_MIRROR = '/Users/noahjulianchristensen-saeter/Documents/Standardprosjekt/andra-mirror/live';
const DEFAULT_REPO = '/Users/noahjulianchristensen-saeter/Documents/Standardprosjekt/github/andramarkets-site';
const DEFAULT_DIST = fileURLToPath(new URL('../dist', import.meta.url));

const NEW_DATES = [
  '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18',
  '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24',
];
const DASHBOARDS = [
  'commodities', 'credit-spreads', 'cross-asset-correlation', 'fx-majors',
  'global-indices', 'sector-heatmap', 'volatility-term-structure', 'watchlist-breadth',
];
const HF_MODULES = ['attention', 'insiders', 'jets', 'orbit', 'positioning', 'power', 'predictions', 'ships'];

const NORTIVO_CSS = [
  '<link rel="stylesheet" href="/market-edition/assets/site.css?v=77e45b06f2">',
  '<link rel="stylesheet" href="/market-edition/assets/theme.css?v=7aacf6e510">',
];

const NORTIVO_MONITOR_SHIM = `/* Nortivo Portfolio Monitor — local-first browser storage adapter (zero external DB dependencies). */
(function () {
  "use strict";
  var KEY = "nortivo-portfolio-monitor-v1";
  function readBooks() {
    try {
      var raw = localStorage.getItem(KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }
  function writeBooks(books) {
    try { localStorage.setItem(KEY, JSON.stringify(books)); } catch (e) {}
    return books;
  }
  window.AndraLeague = {
    ready: true,
    signed: function () { return true; },
    session: function () { return Promise.resolve({ signed: true, verified: true }); },
    fn: function (name, payload) {
      if (name !== "monitor") return Promise.resolve({ error: "unsupported" });
      var act = payload && payload.action;
      var books = readBooks();
      if (act === "state" || act === "refresh") {
        return Promise.resolve({ link: null, snap: null, books: books });
      }
      if (act === "save" && payload.broker && payload.book) {
        var next = books.filter(function (b) { return b && b.n !== payload.broker; });
        next.push({ n: String(payload.broker), kind: payload.kind || "file", on: new Date().toISOString(), book: payload.book });
        writeBooks(next);
        return Promise.resolve({ link: null, snap: null, books: next });
      }
      if (act === "delete" && payload.broker) {
        var kept = books.filter(function (b) { return b && b.n !== payload.broker; });
        writeBooks(kept);
        return Promise.resolve({ link: null, snap: null, books: kept });
      }
      if (act === "disconnect") {
        return Promise.resolve({ link: null, snap: null, books: books });
      }
      if (act === "connect") {
        return Promise.resolve({ error: "token" });
      }
      return Promise.resolve({ link: null, snap: null, books: books });
    }
  };
})();
`;

const NORDNET_READER_SNIPPET = `    "Nordnet": function (rows, meta) {
      var t = under(rows, ["bokføringsdag", "transaksjonstype", "verdipapir", "antall", "kurs"]) ||
        under(rows, ["bokföringsdag", "transaktionstyp", "värdepapper", "antal", "kurs"]) ||
        under(rows, ["bogføringsdag", "transaktionstype", "værdipapir", "antal", "kurs"]) ||
        under(rows, ["booking date", "transaction type", "security", "quantity", "price"]);
      if (!t) return null;
      var list = t.map(function (r) {
        var dt = r["handelsdag"] || r["affärsdag"] || r["handelsdato"] || r["trade date"] || r["bokføringsdag"] || r["bokföringsdag"] || r["bogføringsdag"] || r["booking date"] || "";
        var typ = (r["transaksjonstype"] || r["transaktionstyp"] || r["transaktionstype"] || r["transaction type"] || "").toUpperCase();
        var sec = r["verdipapir"] || r["värdepapper"] || r["værdipapir"] || r["security"] || "";
        var isin = (r["isin"] || "").trim().toUpperCase();
        var q = number(r["antall"] || r["antal"] || r["quantity"], ",") || 0;
        var p = number(r["kurs"] || r["price"], ",");
        var u = (r["valuta"] || r["currency"] || "NOK").trim().toUpperCase();
        if (!q || (!sec && !isin)) return {};
        var buy = /KJØP|KØB|KÖP|BUY|TEGNING|INNSKUDD VERDIPAPIR/.test(typ);
        var sell = /SALG|SÄLJ|SELL|INNLØSNING/.test(typ);
        var split = /SPLITT|SPLIT/.test(typ);
        if (!buy && !sell && !split) return {};
        return { on: stamp(dt), i: ISIN.test(isin) ? isin : "", s: ISIN.test(isin) ? "" : sec, n: sec, u: u, q: sell ? -Math.abs(q) : Math.abs(q), p: p, how: split ? "same" : "trade" };
      });
      return replay(list, most(t.map(function (r) { return (r["valuta"] || r["currency"] || "NOK").trim().toUpperCase(); })) || "NOK");
    },
    "Interactive Brokers CSV": function (rows) {
      var t = under(rows, ["symbol", "quantity", "cost basis"]) ||
        under(rows, ["symbol", "quantity", "t. price"]) ||
        under(rows, ["symbol", "quantity", "mark price"]);
      if (!t) return null;
      var pos = [];
      t.forEach(function (r) {
        var s = (r.symbol || "").trim();
        var q = number(r.quantity);
        if (!s || !q || /^total/i.test(s)) return;
        var u = (r.currency || "USD").trim().toUpperCase();
        var p = number(r["close price"] || r["mark price"] || r["t. price"]);
        var cb = number(r["cost basis"]);
        var c = number(r["cost price"]) || (cb != null && q ? Math.abs(cb / q) : p);
        pos.push({ i: ISIN.test(r.isin || "") ? r.isin : "", s: s, n: r.description || s, a: "", u: u, q: q, p: p, on: null, c: c, d: null });
      });
      return pos.length ? { base: most(pos.map(function (x) { return x.u; })) || "USD", asof: null, cash: [], pos: pos } : null;
    },
    "DEGIRO":`;

const NORDNET_FILES_ENTRY = `    "Nordnet": ["all", "Log in to <b>Nordnet</b> and open <b>My Pages → Transactions &amp; Notes</b>.", "Choose all dates and click <b>Export CSV</b>."],
    "Interactive Brokers CSV": ["", "In IBKR Client Portal open <b>Performance &amp; Reports → Statements</b>.", "Export your <b>Open Positions</b> table as <b>CSV</b>."],
    "DEGIRO":`;

function escapeHtml(s) {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#x27;');
}

function formatShortDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d} ${months[m - 1]} ${y}`;
}

function capitalizeTag(tag) {
  const map = { equities: 'Equities', rates: 'Rates', fx: 'FX', commodities: 'Commodities', macro: 'Macro', credit: 'Credit' };
  return map[tag] || tag.charAt(0).toUpperCase() + tag.slice(1);
}

async function readIfExists(p) {
  try { return await readFile(p, 'utf8'); }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

function stripAndraChrome(html, { extraCss = [], extraHead = '' }) {
  let out = html
    // Remove Dec 25 Andra gear menu, language switcher, foreign hreflang alternates, cloudflare beacon, GA & external workers
    .replace(/<link\b[^>]*href="[^"]*gear\.css[^"]*"[^>]*>\s*/gi, '')
    .replace(/<link\b[^>]*href="[^"]*(?:site|theme)\.css[^"]*"[^>]*>\s*/gi, '')
    .replace(/<link\b[^>]*rel="alternate"[^>]*hreflang="(?:es|pt|fr|de)"[^>]*>\s*/gi, '')
    .replace(/<script\b[^>]*src="[^"]*lang\.js[^"]*"[^>]*><\/script>\s*/gi, '')
    .replace(/<script\b[^>]*src="https:\/\/static\.cloudflareinsights\.com\/[^"]*"[^>]*><\/script>\s*/gi, '')
    .replace(/<script\b[^>]*src="[^"]*(?:consent|site|space)\.js[^"]*"[^>]*><\/script>\s*/gi, '')
    .replace(/ data-ga="[^"]*"/gi, '')
    .replace(/https:\/\/andra-cascades\.pabloballesteros141\.workers\.dev/gi, '/api/market-edition-data');

  // Inject Nortivo's canonical stylesheets + optional page-specific stylesheets cleanly before </head>
  const cssBlock = [...NORTIVO_CSS, ...extraCss.map(href => `<link rel="stylesheet" href="${href}">`)].join('');
  out = out.replace('</head>', `${cssBlock}${extraHead}\n</head>`);

  // Re-attach Nortivo's canonical consent, site, and space scripts before </body> (before any page script if present)
  const coreScripts = '<script src="/market-edition/assets/consent.js?v=1defc60980" defer></script>' +
    '<script src="/market-edition/assets/site.js?v=91fcfe908e" defer></script>' +
    '<script src="/market-edition/assets/space.js?v=955bf487d0" defer></script>';
  if (/<script\b[^>]*src="[^"]*assets\/[^"]*"[^>]*><\/script>/i.test(out)) {
    out = out.replace(/(<script\b[^>]*src="[^"]*assets\/[^"]*"[^>]*><\/script>)/i, `${coreScripts}\n$1`);
  } else {
    out = out.replace('</body>', `${coreScripts}\n</body>`);
  }
  return out;
}

async function updateResearchLibrary(repoDir, targetEditionDir) {
  const idxPath = path.join(repoDir, 'data/reports/index.json');
  const pdfSrcDir = path.join(repoDir, 'data/reports/pdf');
  const pdfDstDir = path.join(targetEditionDir, 'research/pdf');
  const resHtmlPath = path.join(targetEditionDir, 'research/index.html');

  await mkdir(pdfDstDir, { recursive: true });
  const { reports } = JSON.parse(await readFile(idxPath, 'utf8'));
  const existingPdfs = new Set(await readdir(pdfDstDir));
  let copiedPdfs = 0;

  // Copy all PDFs from repo into dist/market-edition/research/pdf/
  const pdfSizeMb = new Map();
  for (const r of reports) {
    const file = `${r.slug}.pdf`;
    const from = path.join(pdfSrcDir, file);
    const to = path.join(pdfDstDir, file);
    try {
      const st = await stat(from);
      pdfSizeMb.set(r.slug, Math.max(0.1, st.size / (1024 * 1024)).toFixed(1));
      if (!existingPdfs.has(file)) {
        await copyFile(from, to);
        copiedPdfs++;
      }
    } catch {
      // If missing in repo pdf/, check existing
      if (existingPdfs.has(file)) {
        const st = await stat(to);
        pdfSizeMb.set(r.slug, Math.max(0.1, st.size / (1024 * 1024)).toFixed(1));
      }
    }
  }

  // Sort newest first (date desc, then numeric report ID desc)
  const validReports = reports.filter(r => pdfSizeMb.has(r.slug)).sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    const na = Number((/^2026-(\d+)/.exec(a.slug) || [0, 0])[1]);
    const nb = Number((/^2026-(\d+)/.exec(b.slug) || [0, 0])[1]);
    return nb - na;
  });

  const researchReports = validReports.filter(r => r.type !== 'weekly');
  const weeklyReports = validReports.filter(r => r.type === 'weekly');

  const tagCounts = { all: validReports.length, equities: 0, rates: 0, fx: 0, commodities: 0, macro: 0, credit: 0 };
  for (const r of validReports) {
    for (const t of (r.tags || [])) {
      if (t in tagCounts) tagCounts[t]++;
    }
  }

  const listItems = researchReports.map(r => {
    const tags = Array.isArray(r.tags) && r.tags.length ? r.tags : ['macro'];
    const primaryTopic = capitalizeTag(tags[0]);
    const title = String(r.title || '').replace(/\bAndra Markets\b/gi, 'Nortivo');
    const summary = String(r.summary || '').replace(/\bAndra Markets\b/gi, 'Nortivo');
    const q = `${title} ${summary} ${r.type || 'research'} ${tags.join(' ')}`.toLowerCase();
    const pages = Number.isFinite(r.pages) ? r.pages : 6;
    const mb = pdfSizeMb.get(r.slug) || '0.3';
    return `<li data-lib-item data-tags="${escapeHtml(tags.join(' '))}" data-q="${escapeHtml(q)}"><a href="/research/pdf/${escapeHtml(r.slug)}.pdf" target="_blank" rel="noopener" type="application/pdf"><span class="lib-res__topic">${escapeHtml(primaryTopic)}</span><span class="lib-res__body"><span class="lib-res__t">${escapeHtml(title)}</span><span class="lib-res__s">${escapeHtml(summary)}</span><span class="lib-res__m"><time datetime="${escapeHtml(r.date)}">${escapeHtml(formatShortDate(r.date))}</time> · PDF · ${pages} pages · ${mb} MB</span></span><svg class="icon" aria-hidden="true"><use href="#i-arrow-up-right"/></svg></a></li>`;
  }).join('');

  let html = await readFile(resHtmlPath, 'utf8');
  html = html
    .replace(/<ol class="lib-res">[\s\S]*?<\/ol>/, `<ol class="lib-res">${listItems}</ol>`)
    .replace(/<span>\d+ weekly review(?:s)?<\/span><span>\d+ research reports<\/span>/,
      `<span>${weeklyReports.length} weekly review${weeklyReports.length === 1 ? '' : 's'}</span><span>${researchReports.length} research reports</span>`);

  for (const [tag, count] of Object.entries(tagCounts)) {
    html = html.replace(
      new RegExp(`(data-lib-tag="${tag}"[^>]*>[^<]*<span class=chip__n>)\\d+(</span>)`),
      `$1${count}$2`,
    );
  }
  ensurePublic(html, 'research/index.html');
  await writeFile(resHtmlPath, html);
  return { copiedPdfs, totalReports: validReports.length, researchCount: researchReports.length };
}

export async function runDec25Refresh({ mirrorDir = DEFAULT_MIRROR, repoDir = DEFAULT_REPO, distDir = DEFAULT_DIST } = {}) {
  const target = path.join(distDir, 'market-edition');

  // Read Nortivo's canonical header & footer from existing reports/2026-12-11/index.html
  const refHtml = await readFile(path.join(target, 'reports/2026-12-11/index.html'), 'utf8');
  const canonicalHeader = (/<header class="site-header">[\s\S]*?<\/header>/i.exec(refHtml) || [])[0];
  const canonicalFooter = (/<footer class="site-footer">[\s\S]*?<\/footer>/i.exec(refHtml) || [])[0];
  if (!canonicalHeader || !canonicalFooter) {
    throw new Error('Could not extract canonical Nortivo header/footer from reports/2026-12-11/index.html');
  }

  // Build available files set from BOTH target and mirror so rewriteLocal resolves every link cleanly
  const available = new Set();
  for await (const [rel] of publicFiles(target)) available.add(rel);
  const mirrorEntries = new Map();
  for await (const [rel, file] of publicFiles(mirrorDir)) {
    mirrorEntries.set(rel, file);
    available.add(rel);
  }
  available.add('assets/crypto-live-20261210.css');
  available.add('assets/nortivo-monitor-shim.js');
  available.add('assets/monitor-files.js');
  available.add('assets/monitor.js');
  available.add('assets/monitor.css');
  available.add('assets/live-core.js');
  available.add('assets/crypto-fear.js');
  available.add('assets/crypto-liq.js');

  const inlineScripts = new Map();
  const newRoutes = [];
  const stats = { pages: 0, filesCopied: 0, hfUpdated: 0 };

  const outPath = rel => path.join(target, marketEditionStoragePath(rel));
  async function writeText(rel, text) {
    ensurePublic(text, rel);
    const to = outPath(rel);
    await mkdir(path.dirname(to), { recursive: true });
    if (await readIfExists(to) !== text) await writeFile(to, text);
  }
  async function copyAsset(rel, from) {
    const to = outPath(rel);
    await mkdir(path.dirname(to), { recursive: true });
    await copyFile(from, to);
    stats.filesCopied++;
  }
  async function importPage(rel, { extraCss = [], extraHead = '', transform = null } = {}) {
    const from = mirrorEntries.get(rel);
    if (!from) throw new Error(`Missing source page in mirror: ${rel}`);
    let raw = await readFile(from, 'utf8');
    raw = stripAndraChrome(raw, { extraCss, extraHead });
    if (transform) raw = transform(raw);
    let html = importMarketHtml(raw, rel, available, inlineScripts).replace(/^[\t ]+(?=\r?$)/gm, '');
    // Apply Nortivo's exact canonical header & footer AFTER brandMarketHtml so zero duplicate mobile nav links appear
    html = html
      .replace(/<header class="site-header">[\s\S]*?<\/header>/i, canonicalHeader)
      .replace(/<footer class="site-footer">[\s\S]*?<\/footer>/i, canonicalFooter);
    await writeText(rel, html);
    newRoutes.push(rel.replace(/index\.html$/, ''));
    stats.pages++;
  }

  // 1. Append Fear & Greed + Liquidations Heatmap CSS rules cleanly to crypto-live-20261210.css
  const mirrorSiteCss = await readFile(path.join(mirrorDir, 'assets/site.css'), 'utf8');
  const extraCryptoRules = [
    ...(mirrorSiteCss.match(/\.fg[hp]\b[^{]*\{[^}]*\}/g) || []),
    ...(mirrorSiteCss.match(/\.vr__replay[^{]*\{[^}]*\}/g) || []),
    ...(mirrorSiteCss.match(/\.lq__read[^{]*\{[^}]*\}/g) || []),
    ...(mirrorSiteCss.match(/\.lqm[^{]*\{[^}]*\}/g) || []),
  ].join('\n');
  const cryptoLiveCssPath = path.join(target, 'assets/crypto-live-20261210.css');
  let cryptoLiveCss = await readFile(cryptoLiveCssPath, 'utf8');
  if (!cryptoLiveCss.includes('/* dec25-fear-greed-and-liq-heatmap */')) {
    cryptoLiveCss = `${cryptoLiveCss.trimEnd()}\n\n/* dec25-fear-greed-and-liq-heatmap */\n${extraCryptoRules}\n`;
    await writeText('assets/crypto-live-20261210.css', cryptoLiveCss);
  }

  // 2. Import 9 new daily editions of reports/, fx/, chart-of-the-day/ + PDFs/images + landing indexes + feed.xml
  for (const col of ['reports', 'fx', 'chart-of-the-day']) {
    for (const day of NEW_DATES) {
      const prefix = `${col}/${day}/`;
      for (const [rel, from] of mirrorEntries) {
        if (!rel.startsWith(prefix)) continue;
        if (rel.endsWith('/index.html')) await importPage(rel);
        else if (/\.(?:pdf|png|jpg|jpeg|webp|svg)$/i.test(rel)) await copyAsset(rel, from);
      }
    }
    // Refresh collection landing page (reports/, fx/, chart-of-the-day/)
    await importPage(`${col}/index.html`);

    // Add missing bidirectional forward link on 2026-12-11/index.html -> 2026-12-14/
    const prevPath = path.join(target, col, '2026-12-11', 'index.html');
    let prevHtml = await readFile(prevPath, 'utf8');
    const nextHref = `/${col}/2026-12-14/`;
    if (!prevHtml.includes(`href="${nextHref}"`)) {
      const label = col === 'reports' ? 'Next note, 14 Dec 2026' : col === 'fx' ? 'Next analysis, 14 Dec 2026' : 'Next chart, 14 Dec 2026';
      const nextLink = `<a class="link" href="${nextHref}">${label} <svg class="icon" aria-hidden="true"><use href="#i-arrow-right"/></svg></a>`;
      prevHtml = prevHtml.replace(
        new RegExp(`(<a class="link" href="/${col}/2026-12-10/">[\\s\\S]*?<\\/a>)`),
        `$1${nextLink}`,
      );
      await writeText(`${col}/2026-12-11/index.html`, prevHtml);
    }
  }
  if (mirrorEntries.has('feed.xml')) {
    const feedRaw = await readFile(mirrorEntries.get('feed.xml'), 'utf8');
    await writeText('feed.xml', importMarketAsset(feedRaw, 'feed.xml'));
  }

  // 3. Refresh all 8 Market Dashboards + dashboards/index.html to Dec 24-25
  await importPage('dashboards/index.html');
  for (const dash of DASHBOARDS) {
    await importPage(`dashboards/${dash}/index.html`);
  }

  // 4. Refresh Macro & Economic Calendar to Dec 24 / Jan 23, 2027 (Oslo CET/CEST labels)
  const osloTz = raw => raw
    .replaceAll('New York and Madrid', 'New York and Oslo')
    .replaceAll(' Madrid</small>', ' Oslo</small>')
    .replaceAll('Europe/Madrid', 'Europe/Oslo');
  await importPage('recession-watch/index.html');
  await importPage('central-banks/index.html');
  await importPage('calendar/index.html', {
    extraCss: ['/market-edition/assets/andra-refresh-site.css?v=77e45b06f2', '/market-edition/assets/andra-refresh-theme.css?v=7aacf6e510'],
    transform: osloTz,
  });
  for (const wk of ['2027-01-04', '2027-01-11', '2027-01-18']) {
    if (mirrorEntries.has(`calendar/week/${wk}/index.html`)) {
      await importPage(`calendar/week/${wk}/index.html`, { transform: osloTz });
    }
  }

  // 5. Crypto updates: Fear & Greed Index, EURCV coin page, upgraded Liquidations Heatmap, refreshed crypto/index.html
  await writeText('assets/crypto-fear.js', importMarketAsset(await readFile(mirrorEntries.get('assets/crypto-fear.js'), 'utf8'), 'assets/crypto-fear.js'));
  await writeText('assets/crypto-liq.js', importMarketAsset(await readFile(mirrorEntries.get('assets/crypto-liq.js'), 'utf8'), 'assets/crypto-liq.js'));
  await importPage('crypto/fear-greed/index.html', {
    extraCss: ['/market-edition/assets/crypto-live-20261210.css'],
  });
  await importPage('crypto/liquidations/index.html', {
    extraCss: ['/market-edition/assets/crypto-live-20261210.css'],
  });
  if (mirrorEntries.has('crypto/societe-generale-forge-eurcv/index.html')) {
    await importPage('crypto/societe-generale-forge-eurcv/index.html');
  }
  await importPage('crypto/index.html', {
    transform: raw => raw
      // Preserve Nortivo's offline globe texture shim
      .replace(/crypto-globe\.js(?:\?[^"]*)?/g, 'crypto-globe.js?v=nortivo-textures-1')
      // Avoid broken crypto-sign.webp or external links; keep Nortivo assets
      .replace(/<script\b[^>]*src="[^"]*live-core\.js[^"]*"[^>]*><\/script>\s*/gi, '')
      .replace(/<script\b[^>]*src="[^"]*live-chart\.js[^"]*"[^>]*><\/script>\s*/gi, ''),
  });

  // 6. Research Library expansion: copy 240 new PDFs & refresh research/index.html in Nortivo's exact design
  const researchStats = await updateResearchLibrary(repoDir, target);

  // 7. Portfolio Monitor (/portfolio-monitor/) with local-first Nortivo storage + Revolut, Nordnet, DEGIRO, Trading 212, Trade Republic, Scalable, XTB, IBKR CSV
  await writeText('assets/nortivo-monitor-shim.js', NORTIVO_MONITOR_SHIM);
  const liveCoreRaw = await readFile(path.join(repoDir, 'assets/live-core.js'), 'utf8');
  await writeText('assets/live-core.js', importMarketAsset(liveCoreRaw, 'assets/live-core.js'));

  let monFilesRaw = await readFile(path.join(repoDir, 'assets/monitor-files.js'), 'utf8');
  if (!monFilesRaw.includes('"Nordnet":')) {
    monFilesRaw = monFilesRaw.replace('    "DEGIRO":', NORDNET_READER_SNIPPET);
  }
  await writeText('assets/monitor-files.js', importMarketAsset(monFilesRaw, 'assets/monitor-files.js'));

  let monJsRaw = await readFile(path.join(repoDir, 'assets/monitor.js'), 'utf8');
  if (!monJsRaw.includes('"Nordnet":')) {
    monJsRaw = monJsRaw.replace('    "DEGIRO":', NORDNET_FILES_ENTRY);
  }
  // Point dynamic lab-risk-* and monitor-facts/* loads cleanly at /market-edition/assets/
  monJsRaw = monJsRaw
    .replace('sc.src = BASE + "assets/" + P.files[key];', 'sc.src = "/market-edition/assets/" + P.files[key];')
    .replace('BASE + "assets/monitor-facts/"', '"/market-edition/assets/monitor-facts/"')
    .replace(/BASE \+ "assets\/logos\//g, '"/market-edition/assets/logos/');
  await writeText('assets/monitor.js', importMarketAsset(monJsRaw, 'assets/monitor.js'));

  const monCssRaw = await readFile(path.join(repoDir, 'assets/monitor.css'), 'utf8');
  await writeText('assets/monitor.css', importMarketAsset(monCssRaw, 'assets/monitor.css'));

  // Copy monitor-facts/0..59.js
  const mfSrc = path.join(mirrorDir, 'assets/monitor-facts');
  for (const f of (await readdir(mfSrc)).sort()) {
    if (!f.endsWith('.js')) continue;
    const raw = await readFile(path.join(mfSrc, f), 'utf8');
    await writeText(`assets/monitor-facts/${f}`, importMarketAsset(raw, `assets/monitor-facts/${f}`));
  }

  await importPage('portfolio-monitor/index.html', {
    extraCss: ['/market-edition/assets/monitor.css?v=nortivo-pm-2'],
    transform: raw => raw
      // Remove only the original un-prefixed mirror monitor.css link, keeping our /market-edition/assets/monitor.css?v=nortivo-pm-2
      .replace(/<link\b[^>]*href="\.\.\/assets\/monitor\.css[^"]*"[^>]*>\s*/gi, '')
      // Remove Andra Cloudflare-worker /spark quote poller so /portfolio-monitor/ emits zero 404s
      .replace(/<script\b[^>]*src="[^"]*live-core\.js[^"]*"[^>]*><\/script>\s*/gi, '')
      // Replace league-api.js with Nortivo local-first monitor storage shim so Simulated Broker + CSV/XLSX work immediately
      .replace(/<script\b[^>]*src="[^"]*league-api\.js[^"]*"[^>]*><\/script>/i,
        '<script src="/market-edition/assets/nortivo-monitor-shim.js?v=1" defer></script>')
      // Point embedded pm-data lab-risk files to Nortivo's exact un-hashed filenames
      .replace(/"us":"lab-risk-us\.js[^"]*"/, '"us":"lab-risk-us.js"')
      .replace(/"europe":"lab-risk-europe\.js[^"]*"/, '"europe":"lab-risk-europe.js"')
      .replace(/"asia":"lab-risk-asia\.js[^"]*"/, '"asia":"lab-risk-asia.js"')
      .replace(/"fx":"lab-risk-fx\.js[^"]*"/, '"fx":"lab-risk-fx.js"'),
  });

  // 8. Refresh all 8 Hedge Fund Data data.js datasets & rebuild KORVNT Hedge Fund Data + public pages cleanly
  for (const mod of HF_MODULES) {
    const srcData = path.join(mirrorDir, 'hedge-fund-data', mod, 'data.js');
    const raw = await readFile(srcData, 'utf8');
    await writeText(`hedge-fund-data/${mod}/data.js`, raw);
    stats.hfUpdated++;
  }
  await buildKorvntHedgeFundData(distDir);
  await buildPublicPages(distDir);
  await buildStandalonePreview(distDir);

  // 9. Merge new entries into search-index.js (preserving ALL existing Nortivo entries!)
  const dstSearchPath = path.join(target, 'assets/search-index.js');
  const srcSearchPath = path.join(mirrorDir, 'assets/search-index.js');
  const extractSearchJson = text => {
    const sandbox = { window: {} };
    vm.runInNewContext(text, sandbox, { timeout: 2000 });
    const items = sandbox.window.ANDRA_SEARCH;
    return Array.isArray(items) ? { prefix: 'window.ANDRA_SEARCH=', items, suffix: ';' } : null;
  };
  const dstIdx = extractSearchJson(await readFile(dstSearchPath, 'utf8'));
  const srcIdx = extractSearchJson(await readFile(srcSearchPath, 'utf8'));
  if (dstIdx && srcIdx) {
    const existingUrls = new Set(dstIdx.items.map(x => x.u));
    const allowedNew = /^(?:reports\/2026-12-(?:1[4-9]|2\d)\/|fx\/2026-12-(?:1[4-9]|2\d)\/|chart-of-the-day\/2026-12-(?:1[4-9]|2\d)\/|crypto\/(?:fear-greed|societe-generale-forge-eurcv)\/|portfolio-monitor\/|research\/pdf\/)/;
    let added = 0;
    for (const item of srcIdx.items) {
      if (!item?.u || existingUrls.has(item.u) || !allowedNew.test(item.u)) continue;
      dstIdx.items.push({
        ...item,
        t: String(item.t || '').replace(/\bAndra Markets\b/gi, 'Nortivo'),
        k: item.k ? String(item.k).replace(/\bAndra Markets\b/gi, 'Nortivo') : item.k,
      });
      existingUrls.add(item.u);
      added++;
    }
    if (!existingUrls.has('portfolio-monitor/')) {
      dstIdx.items.push({ g: 'Tools', t: 'Portfolio monitor', m: 'Broker CSV sync', u: 'portfolio-monitor/', k: 'Revolut Nordnet DEGIRO Trading 212 Trade Republic Scalable Capital XTB IBKR portfolio tracker' });
      added++;
    }
    if (!existingUrls.has('crypto/fear-greed/')) {
      dstIdx.items.push({ g: 'Pages', t: 'Crypto Fear & Greed Index', m: 'Crypto sentiment', u: 'crypto/fear-greed/', k: 'crypto fear greed sentiment index history' });
      added++;
    }
    const serializeSearchItem = item => {
      const parts = [];
      for (const key of ['g', 't', 'm', 'u', 'k']) {
        if (item[key] !== undefined) parts.push(`${key}:${JSON.stringify(item[key])}`);
      }
      return `{${parts.join(',')}}`;
    };
    await writeText('assets/search-index.js', `${dstIdx.prefix}[${dstIdx.items.map(serializeSearchItem).join(',')}]${dstIdx.suffix}\n`);
    stats.searchAdded = added;
  }

  // 10. Link Portfolio Monitor & Crypto Fear & Greed cleanly in tools-map/index.html
  const toolsMapPath = path.join(target, 'tools-map/index.html');
  let toolsMap = await readFile(toolsMapPath, 'utf8');
  if (!toolsMap.includes('href="/portfolio-monitor/"')) {
    toolsMap = toolsMap.replace(
      '<li><a href="/lab/portfolio-analyser/">Portfolio analyser</a></li>',
      '<li><a href="/portfolio-monitor/">Portfolio monitor (Broker CSV sync)</a></li><li><a href="/lab/portfolio-analyser/">Portfolio analyser</a></li>',
    );
  }
  if (!toolsMap.includes('href="/crypto/fear-greed/"')) {
    toolsMap = toolsMap.replace(
      '<li><a href="/crypto/liquidations/">',
      '<li><a href="/crypto/fear-greed/">Crypto Fear &amp; Greed Index</a></li><li><a href="/crypto/liquidations/">',
    );
  }
  await writeText('tools-map/index.html', toolsMap);

  // 11. Write extracted inline scripts & update sitemap.xml
  for (const [hash, script] of inlineScripts) {
    await writeText(`assets/inline/${hash}.js`, script);
  }
  const sitemapPath = path.join(target, 'sitemap.xml');
  let sitemap = await readFile(sitemapPath, 'utf8');
  const additions = [...new Set(newRoutes)]
    .map(r => `<url><loc>https://nortivo.no/${r}</loc></url>`)
    .filter(line => !sitemap.includes(line))
    .sort();
  if (additions.length) {
    sitemap = sitemap.replace('</urlset>', `${additions.join('\n')}\n</urlset>`);
    await writeText('sitemap.xml', sitemap);
  }

  return { ...stats, researchStats, inlineScriptsWritten: inlineScripts.size, sitemapAdded: additions.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  console.log(await runDec25Refresh());
}
