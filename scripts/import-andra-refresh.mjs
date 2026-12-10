import { copyFile, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ensurePublic, importMarketAsset, importMarketHtml, publicFiles } from './import-andra-edition.mjs';
import { organizeMarketHome } from './market-edition-home-content.mjs';
import { localInterviewAsset, localInterviewPage } from './market-edition-interview.mjs';
import { marketEditionStoragePath } from '../netlify/routing/market-edition.mjs';

const fronts = new Set(['markets', 'research-map', 'tools-map', 'careers']);
const landings = new Set([
  'reports', 'fx', 'chart-of-the-day', 'calendar', 'companies', 'break-into-wall-street',
  ...fronts,
]);
const routeAssetFiles = [
  'front-planet.js', 'front-point.js', 'markets-front.js', 'research-front.js',
  'tools-front.js', 'careers-front.js', 'calendar-days.js', 'globe.js', 'search-index.js',
  'interview-core.js', 'interview-sim.js', 'your-interviews.js', 'interview.css',
];
const textures = ['jupiter.jpg', 'moon.jpg', 'mars.jpg', 'neptune.jpg'];
const dated = /^(?:reports|fx|chart-of-the-day)\/2026-12-0[789]\//;
const newCollections = /^(?:crypto\/(?:layerzero|compare)|calendar\/week\/2027-01-04|break-into-wall-street\/technicals\/(?:private-equity|probability-and-statistics))\//;
const interviews = new Set(['interview-simulator/index.html', 'account/interviews/index.html']);
const companyPage = /^companies\/[a-z0-9-]+\/index\.html$/;
const companyData = /(<script\b[^>]*\bid="co-data"[^>]*>)([\s\S]*?)(<\/script>)/i;
const publicListing = ['analyzer/', 'forum/', 'crypto/pulse/', 'crypto/liquidations/', 'account/interviews/'];

function scriptData(text, item) {
  const match = companyData.exec(text);
  if (!match) return null;
  const data = JSON.parse(match[2]);
  if (!data || typeof data.t !== 'string' || !/^[\w.&^-]{1,24}$/.test(data.t) ||
      !/^\d{4}-\d\d-\d\d$/.test(data.date) || !Array.isArray(data.peers)) {
    throw new Error(`Invalid company snapshot: ${item}`);
  }
  return data;
}

function newerCompanySnapshot(previous, next, file) {
  const stored = scriptData(previous, file);
  if (!stored || stored.t !== next.t || stored.date > next.date) return previous;
  const serialized = JSON.stringify(next).replaceAll('<', '\\u003c');
  return previous.replace(companyData, (_whole, open, body, close) => {
    try {
      if (JSON.stringify(JSON.parse(body)) === JSON.stringify(next)) return open + body + close;
    } catch { /* validated above */ }
    return open + serialized + close;
  });
}

function addPublicListings(sitemap, routes) {
  const additions = [...new Set(routes)]
    .map(route => `<url><loc>https://nortivo.no/${route}</loc></url>`)
    .filter(line => !sitemap.includes(line)).sort();
  return additions.length ? sitemap.replace('</urlset>', additions.join('\n') + '\n</urlset>') : sitemap;
}

async function readExisting(location) {
  try { return await readFile(location, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

// The deploy ZIP has captured apps and network integrations. This refresh owns
// dated public content, datasets and the four visual hubs. Other apps use
// the Nortivo implementations and are intentionally outside the import selection.
export async function importAndraRefresh(sourceDir, targetDir) {
  const source = await realpath(sourceDir);
  const target = await realpath(targetDir);
  if (source === target || source.startsWith(target + path.sep) || target.startsWith(source + path.sep)) {
    throw new Error('Use separate source and Nortivo output directories.');
  }
  const entries = new Map();
  for await (const [relative, file] of publicFiles(source)) entries.set(relative, file);
  if (!entries.has('analyzer/index.html') || !entries.has('reports/2026-12-09/index.html')) {
    throw new Error('Use the extracted Dec 10 Andra site directory.');
  }
  const available = new Set(entries.keys());
  available.add('assets/andra-refresh-site.css');
  available.add('assets/andra-refresh-theme.css');

  const inline = new Map();
  const routes = [...publicListing];
  const counts = { pages: 0, companySnapshots: 0, comparisonSeries: 0 };
  const output = relative => path.join(target, marketEditionStoragePath(relative));
  async function write(relative, text) {
    ensurePublic(text, relative);
    const to = output(relative);
    await mkdir(path.dirname(to), { recursive: true });
    if (await readExisting(to) !== text) await writeFile(to, text);
  }
  async function copy(relative, from) {
    const to = output(relative);
    await mkdir(path.dirname(to), { recursive: true });
    await copyFile(from, to);
  }
  async function importPage(relative, raw) {
    const section = relative.split('/')[0];
    if (fronts.has(section) || relative === 'calendar/index.html') {
      raw = raw.replace(/assets\/(site|theme)\.css/g, 'assets/andra-refresh-$1.css');
    }
    if (interviews.has(relative)) raw = localInterviewPage(raw, relative === 'account/interviews/index.html');
    const html = importMarketHtml(raw, relative, available, inline).replace(/^[\t ]+(?=\r?$)/gm, '');
    await write(relative, html);
    if (!/http-equiv=["']refresh["']|<script>\s*location\.replace\(/i.test(raw)) {
      routes.push(relative.replace(/index\.html$/, ''));
    }
    counts.pages++;
  }

  for (const filename of routeAssetFiles) {
    const relative = 'assets/' + filename;
    const raw = await readFile(entries.get(relative), 'utf8');
    await write(relative, importMarketAsset(localInterviewAsset(raw, filename), relative));
  }
  for (const filename of ['site', 'theme']) {
    const relative = 'assets/' + filename + '.css';
    await write('assets/andra-refresh-' + filename + '.css',
      importMarketAsset(await readFile(entries.get(relative),'utf8'), relative));
  }
  for (const filename of textures) {
    const relative = 'assets/' + filename;
    if (!entries.has(relative)) throw new Error(`Missing Andra hub texture: ${filename}`);
    await copy(relative, entries.get(relative));
  }

  for (const [relative, from] of entries) {
    if (companyPage.test(relative)) {
      const raw = await readFile(from, 'utf8');
      const snapshot = scriptData(raw, relative);
      const previous = await readExisting(output(relative));
      if (!previous && snapshot) {
        await importPage(relative, raw);
      } else if (snapshot) {
        const updated = newerCompanySnapshot(previous, snapshot, relative);
        if (previous !== updated) {
          await write(relative, updated);
          counts.companySnapshots++;
        }
      }
      continue;
    }
    const isLanding = landings.has(relative.split('/')[0]) && relative.split('/').length === 2 && relative.endsWith('/index.html');
    const isNewCompanyLogo = /^companies\/(?:0100-hk|2099-hk|267250-ks|9983-t|con)\/logo\.(?:jpg|png|webp)$/.test(relative);
    if (!isLanding && !dated.test(relative) && !newCollections.test(relative) && !isNewCompanyLogo && !interviews.has(relative)) continue;
    if (relative.endsWith('/index.html')) await importPage(relative, await readFile(from, 'utf8'));
    else if (/\.(?:jpg|png|webp|pdf)$/.test(relative)) await copy(relative, from);
  }

  const comparisonPath = path.join(source, 'crypto/compare/data');
  for (const item of await readdir(comparisonPath, { withFileTypes: true })) {
    if (!item.isFile() || !/^[a-z0-9-]{1,64}\.json$/.test(item.name)) continue;
    const series = JSON.parse(await readFile(path.join(comparisonPath, item.name), 'utf8'));
    if (!/^\d{4}-\d\d-\d\d$/.test(series.s) || !Array.isArray(series.p) || series.p.length > 7000 ||
        !series.p.every(value => value === null || Number.isFinite(value) && value >= 0)) {
      throw new Error(`Invalid comparison history: ${item.name}`);
    }
    await write('crypto/compare/data/' + item.name, JSON.stringify({ s: series.s, p: series.p }) + '\n');
    counts.comparisonSeries++;
  }

  const home = await readFile(output('index.html'), 'utf8');
  const homeLinks = [
    ['tools', '/forum/', 'Community forum'],
  ];
  let linkedHome = home;
  for (const [section, href, label] of homeLinks) {
    const chapter = new RegExp(`(<section[^>]+id="${section}"[^>]*>[\\s\\S]*?<ul class="links">)([\\s\\S]*?)(</ul>)`);
    if (!chapter.test(linkedHome)) throw new Error(`Nortivo homepage chapter changed: ${section}`);
    linkedHome = linkedHome.replace(chapter, (whole, open, links, close) =>
      links.includes(`href="${href}"`) ? whole : open + links + `<li><a href="${href}">${label}</a></li>` + close);
  }
  await write('index.html', organizeMarketHome(linkedHome));
  const feed = 'feed.xml';
  if (entries.has(feed)) await write(feed, importMarketAsset(await readFile(entries.get(feed), 'utf8'), feed));
  for (const [hash, script] of inline) await write('assets/inline/' + hash + '.js', script);
  const sitemap = await readFile(output('sitemap.xml'), 'utf8');
  await write('sitemap.xml', addPublicListings(sitemap, routes));
  return counts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (!process.argv[2]) throw new Error('Usage: node scripts/import-andra-refresh.mjs EXTRACTED_SITE');
  const target = process.argv[3] || fileURLToPath(new URL('../dist/market-edition/', import.meta.url));
  console.log(await importAndraRefresh(process.argv[2], target));
}
