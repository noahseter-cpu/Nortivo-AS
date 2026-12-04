import { applicationHost } from './application-routes.mjs';

const collectionAgents = ['GPTBot', 'ClaudeBot', 'CCBot'];
const collectionProduct = new RegExp(`(?:^|[\\s(;])(?:${collectionAgents.join('|')})(?=[\\s;)/]|$)`, 'i');
const disallowedPaths = [
  ...['', '/en', '/nb'].flatMap(locale => ['admin', 'support', 'portfolio', 'terminal'].map(page => `${locale}/${page}`)),
  '/operations',
  '/api',
  '/.netlify/functions',
];

export function robotsText({ company = false } = {}) {
  const collectionRules = [...collectionAgents, 'Google-Extended'].map(agent => `User-agent: ${agent}`);
  const privatePaths = disallowedPaths.flatMap(path => [`Disallow: ${path}$`, `Disallow: ${path}/`]);
  return [
    ...collectionRules,
    'Disallow: /',
    '',
    'User-agent: *',
    ...privatePaths,
    ...(company ? ['', 'Sitemap: https://nortivo.no/sitemap.xml'] : []),
    '',
  ].join('\n');
}

export function crawlerResponse(url, { method, userAgent }) {
  if ((method !== 'GET' && method !== 'HEAD') || url.protocol !== 'https:' || url.port) return;
  const surface = applicationHost(url.hostname);
  const projectAlias = url.hostname === 'vermillion-mousse-5e3749.netlify.app';
  if (!surface && !projectAlias) return;

  if (url.pathname === '/robots.txt') {
    // The importable market archive must not supply the production crawler policy.
    return new Response(method === 'HEAD' ? null : robotsText({ company: surface === 'company' }), {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  // Google-Extended controls reuse without a distinct HTTP user-agent token.
  if (collectionProduct.test(userAgent || '')) {
    return new Response(null, {
      status: 403,
      headers: {
        'Cache-Control': 'private, no-store',
        'CDN-Cache-Control': 'no-store',
        'Netlify-CDN-Cache-Control': 'no-store',
      },
    });
  }
}
