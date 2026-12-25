const collectionPaths = new Set([
  'analyzer', 'application-tracker', 'break-into-wall-street', 'calendar', 'careers',
  'central-banks', 'chart-of-the-day', 'companies', 'contact', 'crypto', 'cv-builder',
  'dashboards', 'division-test', 'fed-rates', 'firms', 'fx', 'hedge-fund-data', 'interview-prep',
  'interview-simulator', 'lab', 'leagues', 'legal', 'live-markets', 'market-history',
  'markets', 'methodology', 'portfolio-monitor', 'privacy', 'recession-watch', 'recruiting-calendar',
  'reports', 'research', 'research-map', 'simulators', 'sources', 'tools-map', 'world',
]);
const publicFiles = new Set(['/404.html', '/feed.xml', '/robots.txt', '/sitemap.xml']);
const editionHomes = new Set(['/', '/index.html', '/en', '/en/', '/en/index.html', '/nb', '/nb/', '/nb/index.html']);
const tileSources = 'https://gibs.earthdata.nasa.gov https://ibasemaps-api.arcgis.com https://static-map-tiles-api.arcgis.com';
const deviceName = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$)(?:\.|$)/i;
const devicePrefix = '__nortivo_device__';

// Keep original public URLs while making the checkout portable on Windows.
export function marketEditionStoragePath(pathname) {
  return pathname.split('/').map(segment =>
    deviceName.test(segment) || segment.toLowerCase().startsWith(devicePrefix)
      ? devicePrefix + segment : segment
  ).join('/');
}

export const MARKET_EDITION_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${tileSources}`,
  "font-src 'self'",
  `connect-src 'self' ${tileSources}`,
  'frame-src https://www.tradingview-widget.com',
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export function marketEditionPolicy(pathname) {
  if (pathname === '/market-edition/crypto/liquidations/') {
    return MARKET_EDITION_CSP.replace(`connect-src 'self' ${tileSources}`,
      `connect-src 'self' ${tileSources} wss://fstream.binance.com/market/stream`);
  }
  return MARKET_EDITION_CSP;
}

export function marketEditionPath(pathname) {
  if (editionHomes.has(pathname)) return '/market-edition/';
  if (publicFiles.has(pathname)) return `/market-edition${pathname}`;
  if (/^\/account\/interviews(?:\/index\.html|\/)?$/.test(pathname)) return '/market-edition/account/interviews/';
  if (!/^\/(?:[a-z0-9_.-]+\/)*[a-z0-9_.-]*$/i.test(pathname)) return null;
  const segments = pathname.split('/');
  if (!collectionPaths.has(segments[1]) || segments.some(segment => segment.startsWith('.'))) return null;
  const path = pathname.endsWith('/index.html') ? pathname.slice(0, -'index.html'.length) : pathname;
  const directoryPath = path.endsWith('/') || /\.[a-z0-9]+$/i.test(path) ? path : `${path}/`;
  return `/market-edition${marketEditionStoragePath(directoryPath)}`;
}

export function isMarketEditionDocument(pathname) {
  return pathname.endsWith('/') || pathname.endsWith('.html');
}

export async function marketEditionResponse(request, pathname, fetcher = fetch) {
  const target = new URL(pathname, request.url);
  const options = { method: request.method, redirect: 'follow' };
  const source = await fetcher(target, options);
  const archive = source.status === 404
    ? await fetcher(new URL('/market-edition/404.html', target), options)
    : source;
  const headers = new Headers(archive.headers);
  // Let the edge runtime frame and encode the returned stream.
  for (const name of ['content-encoding', 'content-length', 'transfer-encoding']) headers.delete(name);
  headers.set('Content-Security-Policy', marketEditionPolicy(pathname));
  headers.set('Content-Language', 'en');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(request.method === 'HEAD' ? null : archive.body, {status: source.status, headers});
}
