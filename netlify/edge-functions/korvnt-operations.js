// Return one deliberate policy after the static/function response. This avoids
// combining the company's stricter static CSP with the geographic renderer's
// narrowly required WebAssembly permission.
export const OPERATIONS_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-hashes' 'sha256-W9isZ7K65dw04+sGbSAyiFtvwt94eXJiQXtiU8lmkRg=' 'sha256-BVJq0J0CcoIBO7ikkmisQ5kYoOnqxRUC37ihQ3YWZQQ='; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";

import { applicationRoute } from '../routing/application-routes.mjs';

export default async function operationsHeaders(request, context, env=globalThis.Netlify?.env) {
  const url = new URL(request.url);
  const route=applicationRoute(url,{method:request.method,korvntReady:env?.get?.('KORVNT_SITE_READY')==='true',korvntAliasReady:env?.get?.('KORVNT_ALIAS_READY')==='true'});
  if(route?.kind==='redirect')return new Response(null,{status:route.status,headers:{Location:route.location,'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}});
  if(url.hostname!=='korvnt.no'||route?.kind!=='pass')return new Response(null, { status:route?.status||404, headers:{ 'Cache-Control':'private, no-store', 'X-Robots-Tag':'noindex, nofollow' } });
  // Let native function routes resolve normally. API responses already return
  // their own security headers and never contain the geographic document.
  if(/^\/operations\/(?:demo\/)?api\//.test(url.pathname))return;
  const response = await context.next();
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', OPERATIONS_CSP);
  headers.set('Cache-Control', 'private, no-store');
  headers.set('CDN-Cache-Control', 'no-store');
  headers.set('Netlify-CDN-Cache-Control', 'no-store');
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  return new Response(response.body, { status:response.status, statusText:response.statusText, headers });
}

export const config = { path: ['/operations', '/operations/*'] };
