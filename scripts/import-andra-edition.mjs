import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { brandMarketAsset, brandMarketHtml } from './market-edition-brand.mjs';
import { recoverComparisonHistory } from './market-edition-v2.mjs';
import { marketEditionStoragePath } from '../netlify/routing/market-edition.mjs';

export const MARKET_EDITION_PREFIX = '/market-edition';
const origin = 'https://nortivo.no';
const sourceOrigin = 'https://andramarkets.com';
const archiveApi = 'https://andra-profile-api.pabloballesteros141.workers.dev';
const nortivoApi = '/api/market-edition-data';
const publicExtensions = new Set(['.html', '.css', '.js', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.pdf', '.woff2', '.txt', '.xml']);
const textExtensions = new Set(['.html', '.css', '.js', '.xml', '.txt']);
const htmlTokens = /<!--[\s\S]*?-->|<(script|style)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>([\s\S]*?)<\/\1\s*>|<\/?[a-z][\w:-]*\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi;
const htmlAttributes = /(\s)([\w:-]+)(\s*=\s*)(["'])([\s\S]*?)\4/g;
const credentialQuery = /(?:\?|&|&amp;)(?:token|api[_-]?key|access[_-]?token|secret|password|signature|client_secret|authorization)=[\w.%:-]{8,}/i;
const credentialLiteral = /\b(?:sk-(?:proj-|svcacct-)?[a-z0-9_-]{30,}|AKIA[A-Z0-9]{16}|pk\.[A-Za-z0-9_-]{28,}|gh[pousr]_[A-Za-z0-9]{24,}|sb_(?:secret|publishable)_[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,})\b/;

export function ensurePublic(text, relativePath) {
  if (credentialQuery.test(text) || credentialLiteral.test(text)) {
    throw new Error(`A credential-shaped value remains in ${relativePath}. Remove it before importing this file.`);
  }
}

function isWithin(parent, possibleChild) {
  const relative = path.relative(parent, possibleChild);
  return relative === '' || !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

export async function* publicFiles(root, current = root) {
  const entries = await readdir(current, { withFileTypes: true });
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name, 'en'))) {
    if (entry.name.startsWith('.')) continue;
    const file = path.join(current, entry.name);
    if (entry.isDirectory()) yield* publicFiles(root, file);
    else if (entry.isFile() && publicExtensions.has(path.extname(file).toLowerCase())) {
      yield [path.relative(root, file).split(path.sep).join('/'), file];
    }
  }
}

function rewriteLocal(value, documentUrl, files) {
  if (!value || /^(?:#|[a-z][\w+.-]*:(?!\/\/))/i.test(value)) return value;
  let url;
  let localPath;
  try {
    url = new URL(value, documentUrl);
    if (url.origin !== origin && url.origin !== sourceOrigin) return value;
    localPath = decodeURIComponent(url.pathname.slice(1));
  } catch {
    return value;
  }
  if (localPath.startsWith('assets/')) {
    if (!files.has(localPath)) return value;
    const storage = marketEditionStoragePath(localPath);
    const pathname = storage === localPath ? url.pathname : '/' + storage.split('/').map(encodeURIComponent).join('/');
    const asset = MARKET_EDITION_PREFIX + pathname + url.search + url.hash;
    return /^https?:\/\//i.test(value) ? origin + asset : asset;
  }
  const directory = localPath.replace(/\/$/, '');
  const indexPath = directory ? directory + '/index.html' : 'index.html';
  if (!files.has(localPath) && !files.has(indexPath)) return value;
  const route = files.has(indexPath) && !url.pathname.endsWith('/') ? url.pathname + '/' : url.pathname;
  return (/^https?:\/\//i.test(value) ? origin : '') + route + url.search + url.hash;
}

function rewriteStyle(text, documentUrl, files) {
  return text.replace(/url\(\s*(["']?)([^)"'\s]+)\1\s*\)/gi, (full, quote, value) => {
    const resolved = rewriteLocal(value, documentUrl, files);
    return resolved === value ? full : `url(${quote}${resolved}${quote})`;
  });
}

function rewriteJsonAssets(text, documentUrl, files) {
  return text.replace(/"((?:https?:\/\/[^/"\s]+\/|\/?(?:\.\.?\/)*)assets\/[^"\\\s]+)"/gi,
    (full, value) => JSON.stringify(rewriteLocal(value, documentUrl, files)));
}

function rewriteTag(tag, documentUrl, files) {
  if (/^<meta\b/i.test(tag) && /http-equiv\s*=\s*["']?content-security-policy/i.test(tag)) return '';
  if (/^<body\b/i.test(tag)) {
    return tag.includes('data-base=') ? tag.replace(/\bdata-base\s*=\s*["'][^"']*["']/i, 'data-base="/"') : tag.replace(/>$/, ' data-base="/">');
  }
  return tag.replace(htmlAttributes, (full, lead, name, separator, quote, value) => {
    let updated = value;
    const key = name.toLowerCase();
    if (key === 'srcset') {
      if (/\bdata:/i.test(value)) return full;
      updated = value.replace(/(^|,)(\s*)(\S+?)(?=\s|,|$)/g,
        (candidate, delimiter, spacing, url) => delimiter + spacing + rewriteLocal(url, documentUrl, files));
    } else if (key === 'style') {
      updated = rewriteStyle(value, documentUrl, files);
    } else if (key === 'data-planet') {
      updated = rewriteJsonAssets(value, documentUrl, files);
    } else if (['src', 'href', 'xlink:href', 'poster', 'action'].includes(key)
      || (key === 'content' || key.startsWith('data-')) && /(?:^|\/)assets\//i.test(value)) {
      updated = rewriteLocal(value, documentUrl, files);
    }
    return updated === value ? full : lead + name + separator + quote + updated + quote;
  });
}

export function importMarketHtml(text, relativePath, files, inlineScripts) {
  const documentUrl = new URL('/' + relativePath, origin);
  const branded = brandMarketHtml(text, relativePath).replaceAll(archiveApi, nortivoApi);
  return branded.replace(htmlTokens, (token, element, attributes, content) => {
    if (!element) return token.startsWith('<!--') ? token : rewriteTag(token, documentUrl, files);
    if (element.toLowerCase() === 'style') return `<style${attributes}>${rewriteStyle(content, documentUrl, files)}</style>`;
    const opening = rewriteTag(`<script${attributes}>`, documentUrl, files);
    if (relativePath === 'index.html' && /\bsrc\s*=\s*["']https:\/\/static\.cloudflareinsights\.com\//i.test(attributes)) return '';
    if (/\bsrc\s*=/i.test(attributes)) return `${opening}${content}</script>`;
    const type = /\btype\s*=\s*["']([^"']+)["']/i.exec(attributes)?.[1]?.toLowerCase();
    if (type === 'speculationrules') return '';
    if (type && !['module', 'text/javascript', 'application/javascript'].includes(type)) {
      return `${opening}${rewriteJsonAssets(content, documentUrl, files)}</script>`;
    }
    const source = rewriteJsonAssets(content, documentUrl, files);
    const hash = createHash('sha256').update(source).digest('hex');
    inlineScripts.set(hash, source);
    return `${opening.slice(0, -1)} src="${MARKET_EDITION_PREFIX}/assets/inline/${hash}.js"></script>`;
  });
}

export function importMarketAsset(text, relativePath) {
  if (relativePath.includes('/vendor/')) return text;
  const branded = brandMarketAsset(text, relativePath).replaceAll(archiveApi, nortivoApi);
  if (relativePath.endsWith('.js')) {
    // These modules build asset URLs from the body's global data-base value.
    return branded.replace(/(\+\s*["'])assets\//g, (_match, leading) => leading + 'market-edition/assets/');
  }
  // Stylesheets resolve relative paths inside their new namespace already.
  return relativePath.endsWith('.css') ? branded.replace(/url\(\s*(["']?)\/assets\//gi,
    (prefix, quote, offset) => relativePath === 'assets/home.css' &&
      branded.startsWith('brand/nortivo-approved.png', offset + prefix.length)
      ? prefix : `url(${quote}${MARKET_EDITION_PREFIX}/assets/`) : branded;
}

export async function importAndraEdition(sourceDir, targetDir) {
  const root = await realpath(sourceDir);
  const target = path.join(await realpath(path.dirname(path.resolve(targetDir))), path.basename(targetDir));
  const actualTarget = await realpath(target).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return target;
  });
  if (isWithin(root, actualTarget) || isWithin(actualTarget, root)) throw new Error('Select separate archive source and output directories.');
  const entries = [];
  for await (const file of publicFiles(root)) entries.push(file);
  const files = new Set(entries.map(([relative]) => relative));
  if (!files.has('index.html') || !files.has('assets/home.js') || !files.has('live-markets/index.html')) {
    throw new Error('Select the recovered Andra site directory, including its homepage and assets.');
  }
  const v2 = files.has('leagues/index.html') && files.has('assets/league-api.js');
  const comparison = v2 && files.has('crypto/compare/index.html')
    ? await recoverComparisonHistory(new Map(entries)) : null;

  const inlineScripts = new Map();
  const publicRoutes = [];
  let documents = 0;
  for (const [relative, source] of entries) {
    if (v2 && relative === 'assets/account.js') continue;
    const destination = path.join(target, marketEditionStoragePath(relative));
    const extension = path.extname(relative).toLowerCase();
    await mkdir(path.dirname(destination), { recursive: true });
    if (extension === '.svg') {
      const svg = (await readFile(source, 'utf8')).replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trimEnd() + '\n';
      ensurePublic(svg, relative);
      await writeFile(destination, svg);
      continue;
    }
    if (!textExtensions.has(extension)) {
      await copyFile(source, destination);
      continue;
    }
    let content = v2 && relative === 'assets/league-api.js'
      ? await readFile(new URL('./market-edition-league-client.js', import.meta.url), 'utf8')
      : relative === 'crypto/compare/index.html' && comparison
        ? comparison.html
        : await readFile(source, 'utf8');
    if (extension === '.html') {
      documents++;
      const redirectPage = /<meta\b[^>]*http-equiv=["']refresh["']|<script>\s*location\.replace\(/i.test(content);
      if (!['404.html', 'account/index.html'].includes(relative) && !redirectPage) {
        publicRoutes.push('/' + relative.replace(/(^|\/)index\.html$/, '$1'));
      }
      content = importMarketHtml(content, relative, files, inlineScripts).replace(/^[\t ]+(?=\r?$)/gm, '');
    } else {
      content = importMarketAsset(content, relative);
    }
    ensurePublic(content, relative);
    await writeFile(destination, content);
  }
  for (const [relative, content] of comparison?.histories ?? []) {
    const destination = path.join(target, marketEditionStoragePath(relative));
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, content);
  }

  const inlinePath = path.join(target, 'assets', 'inline');
  await mkdir(inlinePath, { recursive: true });
  for (const image of ['home-tools-map.webp', 'home-markets.webp']) {
    const source = new URL('../dist/market-edition/assets/' + image, import.meta.url);
    await writeFile(path.join(target, 'assets', image), await readFile(source));
  }
  if (files.has('assets/tools-map.js')) {
    const mapStyle = await readFile(new URL('../dist/market-edition/assets/tools-map.css', import.meta.url));
    await writeFile(path.join(target, 'assets', 'tools-map.css'), mapStyle);
  }
  for (const [hash, script] of inlineScripts) {
    ensurePublic(script, `assets/inline/${hash}.js`);
    await writeFile(path.join(inlinePath, hash + '.js'), script);
  }
  const inventory = {
    sourceFiles: files.size,
    documents,
    externalizedInlineScripts: inlineScripts.size,
    ...(comparison ? { cryptoComparisonSeries: comparison.histories.size } : {}),
    sections: [...new Set([...files].filter(file => file.includes('/')).map(file => file.split('/')[0]))].sort(),
  };
  const sitemap = publicRoutes.map(route => `<url><loc>${new URL(route, origin).href.replaceAll('&', '&amp;')}</loc></url>`).join('\n');
  await writeFile(path.join(target, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemap}\n</urlset>\n`);
  await writeFile(path.join(target, 'market-edition.json'), JSON.stringify(inventory, null, 2) + '\n');
  return inventory;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const source = process.argv[2];
  if (!source) throw new Error('Usage: node scripts/import-andra-edition.mjs PATH_TO_RECOVERED_SITE');
  const target = process.argv[3] || fileURLToPath(new URL('../dist/market-edition/', import.meta.url));
  const result = await importAndraEdition(source, target);
  console.log(`Imported ${result.sourceFiles} files, including ${result.documents} pages and ${result.externalizedInlineScripts} extracted scripts.`);
}
