import { securityHeaders } from '../../services/security-core/src/headers.mjs';

export function leagueShareResponse(handle, method, origin = 'https://invest.nortivo.no') {
  if (!/^[A-Za-z0-9_.]{3,20}$/.test(handle)) return new Response(null, { status: 404 });
  const player = new URL('/leagues/', origin);
  player.searchParams.set('p', handle);
  const title = handle + ' · Nortivo Trading Leagues';
  const description = 'See this player’s results and session replays in Nortivo’s ranked trading simulator.';
  const share = new URL('/l/' + handle, origin);
  const headers = {
    ...securityHeaders({ api: false, https: share.protocol === 'https:' }),
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Language': 'en',
    'Cache-Control': 'public, max-age=300',
  };
  const image = 'https://nortivo.no/assets/brand/nortivo-approved.png';
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1"><title>' + title + '</title>'
    + '<meta name="description" content="' + description + '">'
    + '<link rel="canonical" href="' + share.href + '"><meta property="og:type" content="website">'
    + '<meta property="og:title" content="' + title + '"><meta property="og:description" content="' + description + '">'
    + '<meta property="og:url" content="' + share.href + '"><meta property="og:image" content="' + image + '">'
    + '<meta name="twitter:card" content="summary"><meta name="twitter:title" content="' + title + '">'
    + '<meta http-equiv="refresh" content="0;url=' + player.href + '"></head>'
    + '<body><main><h1>' + title + '</h1><p><a href="' + player.href + '">View player profile</a></p></main></body></html>';
  return new Response(method === 'HEAD' ? null : html, { headers });
}
