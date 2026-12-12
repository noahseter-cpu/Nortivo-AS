// Opt-in loopback preview of the hosted UI. Use the local service in process,
// with no listener, forwarded credentials, private database or upstream fetch.
import path from 'node:path';
import {createKorvntServer} from '../services/korvnt-terminal/server/index.mjs';
import {hostedEntry} from './build-korvnt-terminal.mjs';
import {previewResponse} from './serve.mjs';
import {REVIEW_HOSTS} from '../netlify/routing/application-routes.mjs';

export async function createOperationsPreview({port, dataDir, distDir}) {
  const service = await createKorvntServer({port, dataDir:path.join(dataDir, 'operations-unused')});
  const previewOrigin = 'http://' + REVIEW_HOSTS.korvnt + ':' + port;
  const prefix = '/operations';
  return async (request, response, url, baseHeaders) => {
    const {method} = request;
    const read = method === 'GET' || method === 'HEAD';
    const entry = ['/operations', '/operations/', '/operations/index.html'].includes(url.pathname);
    function done(status, headers = {}, body = '') {
      const merged = new Headers(baseHeaders);
      for (const [key, value] of Object.entries(headers)) merged.set(key, value);
      response.writeHead(status, Object.fromEntries(merged));
      response.end(method === 'HEAD' ? '' : body);
    }
    if (url.pathname.includes('%')) return done(404);
    if (url.origin !== previewOrigin) {
      if (!entry || !read || url.hostname === REVIEW_HOSTS.invest) return done(404);
      const demo = url.searchParams.get('demo') === '1' ? '?demo=1' : '';
      return done(307, {Location:previewOrigin + prefix + '/' + demo + '#workspace'});
    }
    if ((request.headers.origin && request.headers.origin !== previewOrigin) ||
        request.headers['sec-fetch-site'] === 'cross-site' && !entry) return done(403);
    const route = entry ? '/' : url.pathname.slice(prefix.length);
    const json = {'Content-Type':'application/json; charset=utf-8'};
    if (!read) return done(403, json, JSON.stringify({error:{
      code:'LOCAL_PREVIEW', message:'Sign-in and changes are disabled in this local preview. Open the demonstration.'
    }}));
    if (route === '/api/session') return done(200, json, '{"authenticated":false,"organizations":[]}');
    if (!/^\/(?:$|demo\/api\/|assets\/|vendor\/cesium\/|[\w-]+\.(?:mjs|css)$)/.test(route) ||
        route.includes('//')) return done(404);

    // Only the pinned Cesium runtime and generated public market assets come
    // from dist. All editable web files are served directly from the service.
    if (route.startsWith('/vendor/cesium/') || /^\/assets\/market-(?:readings\.json|[a-z]+\.svg)$/.test(route)) {
      const asset = await previewResponse({url:route, method}, path.join(distDir, 'operations'));
      if (route.endsWith('.wasm')) asset.headers['Content-Type'] = 'application/wasm';
      return done(asset.status, asset.headers, asset.body);
    }
    const query = route.startsWith('/demo/api/') ? url.search : '';
    const result = await service.handle(new Request(service.origin + route + query, {method}));
    const headers = Object.fromEntries(result.headers);
    const body = entry && result.ok && method === 'GET'
      ? hostedEntry(await result.text()).replace('<html ', '<html data-operations-preview="readonly" ')
      : Buffer.from(await result.arrayBuffer());
    done(result.status, headers, body);
  };
}
