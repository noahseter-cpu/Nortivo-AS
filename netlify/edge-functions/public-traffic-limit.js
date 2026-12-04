// Netlify enforces this budget before rendering public pages. Requests within
// it continue to the normal router and keep their original cache behavior.
export default function publicTrafficLimit() {
  return;
}

export const config = {
  path: '/*',
  excludedPath: [
    '/robots.txt',
    '/sitemap.xml',
    '/.well-known/*',
    '/assets/*',
    '/market-edition/assets/*',
    '/terminal/*',
    '/operations/*',
    '/admin/*',
    '/en/admin/*',
    '/nb/admin/*',
    '/.netlify/functions/admin-*',
    '/.netlify/functions/stripe-webhook',
    '/.netlify/functions/terminal',
    '/api/market-edition-data/*',
    '/*.png',
    '/*.jpg',
    '/*.jpeg',
    '/*.gif',
    '/*.webp',
    '/*.svg',
    '/*.ico',
    '/*.woff',
    '/*.woff2',
    '/*.ttf',
  ],
  rateLimit: { windowLimit: 180, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
