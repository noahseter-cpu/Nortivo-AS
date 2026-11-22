// Return one deliberate policy after the static/function response. This avoids
// combining the company's stricter static CSP with the geographic renderer's
// narrowly required WebAssembly permission.
export const OPERATIONS_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'sha256-W9isZ7K65dw04+sGbSAyiFtvwt94eXJiQXtiU8lmkRg='; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";

export default async function operationsHeaders(request, context) {
  const url = new URL(request.url);
  if (!['nortivo.no', 'www.nortivo.no'].includes(url.hostname)) {
    if(['korvnt.no','www.korvnt.no','security.nortivo.no','korvnt.nortivo.no'].includes(url.hostname)
      &&['GET','HEAD'].includes(request.method)&&/^\/operations\/?$/.test(url.pathname)){
      return new Response(null,{status:308,headers:{Location:'https://nortivo.no/operations/#workspace','Cache-Control':'private, no-store'}});
    }
    return new Response(null, { status:404, headers:{ 'Cache-Control':'private, no-store', 'X-Robots-Tag':'noindex, nofollow' } });
  }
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
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  return new Response(response.body, { status:response.status, statusText:response.statusText, headers });
}

export const config = { path: ['/operations', '/operations/*'] };
