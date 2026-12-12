import { MARKET_EDITION_CSP } from './market-edition.mjs';
import { securityHeaders } from '../../services/security-core/src/headers.mjs';

export const HEDGE_FUND_ROOT = '/hedge-fund-data/';
export const HEDGE_FUND_MODULES = Object.freeze([
  'ships', 'jets', 'orbit', 'insiders', 'positioning', 'predictions', 'power', 'attention',
]);
export const HEDGE_FUND_NEWS = '/api/market-edition-data/news';

const modules = new Set(HEDGE_FUND_MODULES);
const landingAssets = new Set(['cx.js', 'connections.js', 'shell.css', 'atlas.js']);
const marketAssets = new Set([
  'site.css', 'site.js', 'theme.css', 'space.js',
  'space.webp', 'space-cloud.webp', 'space-stars-far.webp', 'space-stars-near.webp',
  'fonts/inter-latin.woff2', 'fonts/schibsted-grotesk-latin.woff2',
  'inline/d17826ca45bb841e9ecf48ab6babf9bcbe778c44fa4d48f2fda3ee6bfb3e5e00.js',
  'inline/775b0e354edf03a72a084aad8c57dd30e0bb235863f2d4ca1e5f445849eed732.js',
  'connections.css',
  'hf/landing-world.js', 'hf/landing.js', 'hf/landing.css',
  'hf/vendor/maplibre-gl.js', 'hf/vendor/maplibre-gl.css',
  ...HEDGE_FUND_MODULES.flatMap(module => ['hf/' + module + '.css', 'hf/' + module + '.js']),
]);

export function hedgeFundResource(pathname) {
  const path = pathname.replace(/^\/(?:market-edition|en|nb)(?=\/hedge-fund-data(?:\/|$))/, '');
  if (path === '/hedge-fund-data' || path === HEDGE_FUND_ROOT || path === HEDGE_FUND_ROOT + 'index.html') {
    return { path: HEDGE_FUND_ROOT, html: true };
  }
  if (!path.startsWith(HEDGE_FUND_ROOT)) return null;
  const [module, filename, ...extra] = path.slice(HEDGE_FUND_ROOT.length).split('/');
  if (filename == null && landingAssets.has(module)) return { path, html: false };
  if (extra.length || !modules.has(module)) return null;
  if (filename === 'data.js') return { path, html: false };
  if (filename == null || filename === '' || filename === 'index.html') {
    return { path: HEDGE_FUND_ROOT + module + '/', html: true };
  }
  return null;
}

export function hedgeFundAsset(path) {
  const prefix = '/market-edition/assets/';
  return path.startsWith(prefix) && marketAssets.has(path.slice(prefix.length));
}

export const HEDGE_FUND_CSP = MARKET_EDITION_CSP.replace(
  'frame-src https://www.tradingview-widget.com', "frame-src 'none'",
);

export async function hedgeFundDocument(request, context) {
  const source = await context.next();
  const headers = new Headers(source.headers);
  for (const [key, value] of Object.entries(securityHeaders({ api: false, https: true }))) {
    if (key !== 'Cache-Control' && key !== 'X-Robots-Tag') headers.set(key, value);
  }
  headers.set('Content-Security-Policy', HEDGE_FUND_CSP);
  headers.set('Content-Language', 'en');
  return new Response(request.method === 'HEAD' ? null : source.body, { status: source.status, headers });
}
