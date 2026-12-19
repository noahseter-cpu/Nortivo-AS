import http from 'node:http';
import { Readable } from 'node:stream';
import { readFile, realpath, stat } from 'node:fs/promises';
import { resolve, join, relative, extname, sep, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { openStore } from './store.mjs';
import { privatePath, defaultDir, packageRoot } from './setup.mjs';
import { identity } from './identity.mjs';
import { sampleData, demoAnchor, demoOrganization } from './datasets.mjs';
import { families, loadData, project, search, snapshot, windowFor, moduleEnabled } from './workspace.mjs';
import { mutate, ingest, verification } from './actions.mjs';
import { bodyText, fields, parse, mac, requireCap, missing, reject, ApiError } from './common.mjs';
const policy =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-hashes' 'sha256-W9isZ7K65dw04+sGbSAyiFtvwt94eXJiQXtiU8lmkRg=' 'sha256-BVJq0J0CcoIBO7ikkmisQ5kYoOnqxRUC37ihQ3YWZQQ='; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
const headers = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': policy,
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'x-frame-options': 'DENY',
};
const json = (body, status = 200, extra = {}) =>
  Response.json(body, { status, headers: { ...headers, ...extra } });
function result(v) {
  return json(v.body, 200, v.cookie ? { 'set-cookie': v.cookie } : {});
}
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.xml': 'application/xml',
  '.ktx2': 'image/ktx2',
  '.bin': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.svgz': 'image/svg+xml',
};
mime['.txt'] = 'text/plain; charset=utf-8';
async function staticFile(path, webRoot, method) {
  let root = webRoot,
    name = path.slice(1);
  if (['/', '/demo', '/demo/'].includes(path)) name = 'index.html';
  else if (path.startsWith('/vendor/cesium/')) {
    root = join(packageRoot, 'node_modules', 'cesium', 'Build', 'Cesium');
    name = path.slice('/vendor/cesium/'.length);
    if (name !== 'Cesium.js' && !/^(?:Widgets|Assets|Workers|ThirdParty)\/[\w./-]+$/.test(name)) missing();
  } else if (!/^(?:[\w-]+\.(?:mjs|css)|assets\/[\w./-]+)$/.test(name)) missing();
  if (name.split('/').some((s) => !s || s.startsWith('.')) || !mime[extname(name).toLowerCase()]) missing();
  try {
    const base = await realpath(root),
      target = await realpath(join(base, name)),
      sub = relative(base, target);
    if (sub.startsWith('..' + sep) || isAbsolute(sub) || !sub || !(await stat(target)).isFile()) missing();
    return new Response(method === 'HEAD' ? null : await readFile(target), {
      headers: { ...headers, 'content-type': mime[extname(name).toLowerCase()] },
    });
  } catch {
    missing();
  }
}
export async function createKorvntServer({
  dataDir = defaultDir(false),
  host = '127.0.0.1',
  port = 4545,
  now = Date.now,
  webRoot = join(packageRoot, 'web'),
  websiteTransport,
} = {}) {
  if (host !== '127.0.0.1' || !Number.isInteger(port) || port < 1 || port > 65535)
    throw Error('Use a fixed IPv4 loopback port.');
  const authority = host + ':' + port,
    origin = 'http://' + authority;
  const dir = privatePath(dataDir);
  let db, auth;
  function storage() {
    if (!db) {
      db = openStore(dir);
      auth = identity(db, now);
    }
    return db;
  }
  const demo = sampleData(),
    demoOrg = demoOrganization();
  async function handle(req, { clientId = 'local' } = {}) {
    try {
      const u = new URL(req.url);
      if (u.origin !== origin || (req.headers.has('host') && req.headers.get('host') !== authority))
        reject(403, 'HOST', 'Unrecognized local host.');
      if (req.headers.has('origin') && req.headers.get('origin') !== origin)
        reject(403, 'ORIGIN', 'Unrecognized origin.');
      const path = u.pathname;
      if (path.includes('%') || path.includes('\\') || path.includes('//')) missing();
      const read = req.method === 'GET',
        write = req.method === 'POST';
      if (path.startsWith('/demo/api/')) {
        if (!read) reject(403, 'DEMO_READ_ONLY', 'Demo records are read only.');
        const [, , , family, recordId, extra] = path.split('/');
        if (extra !== undefined) missing();
        if (family === 'session' && !recordId)
          return json({ authenticated: false, organizations: [demoOrg] });
        if (family === 'snapshot' && !recordId)
          return json(snapshot(demo, demoOrg, u.searchParams, demoAnchor, 'demo'));
        if (family === 'search' && !recordId) return json(search(demo, demoOrg, u.searchParams.get('q')));
        if (Object.hasOwn(families, family) && recordId)
          return json({
            [families[family]]: project(
              family,
              demo[family].find((x) => x.id === recordId),
              demoOrg,
            ),
          });
        missing();
      }
      if (!path.startsWith('/api/')) {
        if (!read && req.method !== 'HEAD') missing();
        return await staticFile(path, webRoot, req.method);
      }
      if (!read && !write) reject(405, 'METHOD', 'Unsupported method.');
      if (write && !path.startsWith('/api/hooks/') && req.headers.get('origin') !== origin)
        reject(403, 'ORIGIN', 'Same-origin request required.');
      const store = storage();
      if (path.startsWith('/api/hooks/')) {
        if (!write || !/^\/api\/hooks\/src-[a-zA-Z0-9-]{1,80}$/.test(path)) missing();
        if (req.headers.has('cookie') || req.headers.has('origin'))
          reject(403, 'SOURCE_ONLY', 'A server source is required.');
        const source = path.split('/').at(-1);
        store.limit('hook-client', clientId, now(), 120, 60000);
        if (!store.get('SELECT id FROM source_routes WHERE id=?', source)) missing();
        store.limit('hook', source, now(), 60, 60000);
        const raw = await bodyText(req);
        return json(ingest(store, source, { sign: mac, parse }, raw, req.headers, now));
      }
      if (write && path === '/api/login')
        return result(await auth.login(parse(await bodyText(req, 2048)), clientId));
      if (read && path === '/api/session') {
        try {
          return json(auth.summary(await auth.verify(req)));
        } catch (e) {
          if (e.status === 401) return json({ authenticated: false, organizations: [] });
          throw e;
        }
      }
      const session = await auth.verify(req);
      if (write) auth.checkCsrf(req, session);
      if (write && path === '/api/logout') {
        fields(parse(await bodyText(req, 2048)), []);
        return result(auth.logout(session));
      }
      const p = path.split('/').slice(1);
      if (p[1] !== 'organizations' || p.length < 4) missing();
      const current = () => auth.orgs(session).find((g) => g.id === p[2]) ?? missing();
      let org = current();
      requireCap(org, 'workspace.read');
      if (org.expires != null)
        store.once(org.id, session.id, 'managed-access', session.sessionHash, 'access', () => ({
          id: store.audit(org.id, session.id, 'managed.access', org.id, now()).id,
        }));
      const parts = p.slice(3),
        [family, recordId] = parts;
      if (!moduleEnabled(org, family)) missing();
      if (read) store.limit('workspace-read', session.id + '|' + org.id, now(), 120, 60000);
      if (read && parts.length === 1) {
        if (family === 'snapshot' || family === 'export') {
          if (family === 'export') {
            requireCap(org, 'export.read');
            store.limit('export', session.id + '|' + org.id, now(), 10, 60000);
          }
          const window = windowFor(u.searchParams, now()),
            data = loadData(store, org, window);
          const report = snapshot(data, org, u.searchParams, now(), store.config.kind);
          if (family === 'export') store.audit(org.id, session.id, 'workspace.exported', org.id, now());
          return json(
            report,
            200,
            family === 'export'
              ? { 'content-disposition': 'attachment; filename="korvnt-workspace.json"' }
              : {},
          );
        }
        if (family === 'search') return json(search(loadData(store, org), org, u.searchParams.get('q')));
      }
      if (read && parts.length === 2 && Object.hasOwn(families, family)) {
        const r = store.need(org.id, family, recordId);
        const proof = family === 'assets' && org.capabilities.includes('asset.write') && verification(r);
        return json({
          [families[family]]: project(family, r, org),
          ...(proof ? { verification: proof } : {}),
        });
      }
      if (write) {
        store.limit('write', session.id + '|' + org.id, now(), 90, 60000);
        const b = parse(await bodyText(req));
        const authorize = async (cap) => {
          const s = await auth.verify(req);
          org = auth.orgs(s).find((v) => v.id === p[2]) ?? missing();
          if (cap) requireCap(org, cap);
        };
        await authorize();
        const actor = auth.summary(session).user;
        return json(
          await mutate({ store, org, actor, parts, b, now, recheck: authorize, transport: websiteTransport }),
        );
      }
      missing();
    } catch (e) {
      const status = e instanceof ApiError ? e.status : [401, 403].includes(e.status) ? e.status : 503;
      const code =
        e instanceof ApiError
          ? e.code
          : status === 401
            ? 'AUTH_REQUIRED'
            : status === 403
              ? 'FORBIDDEN'
              : 'UNAVAILABLE';
      return json(
        {
          error: {
            code,
            message:
              e instanceof ApiError
                ? e.message
                : status === 401
                  ? 'Sign in to this workspace.'
                  : status === 403
                    ? 'Permission required.'
                    : 'The private workspace is unavailable.',
          },
        },
        status,
      );
    }
  }
  const server = http.createServer(
    { maxHeaderSize: 16384, requestTimeout: 10000, headersTimeout: 8000 },
    async (req, res) => {
      try {
        if (req.headers.host !== authority || !req.url?.startsWith('/') || req.url.startsWith('//')) {
          res.writeHead(403, headers);
          res.end();
          return;
        }
        const options = { method: req.method, headers: req.headers };
        if (!['GET', 'HEAD'].includes(req.method)) {
          options.body = Readable.toWeb(req);
          options.duplex = 'half';
        }
        const response = await handle(new Request(origin + req.url, options), {
          clientId: req.socket.remoteAddress || 'unknown',
        });
        res.writeHead(response.status, Object.fromEntries(response.headers));
        if (!response.body) {
          res.end();
          return;
        }
        Readable.fromWeb(response.body)
          .on('error', () => res.destroy())
          .pipe(res);
      } catch {
        if (!res.headersSent) res.writeHead(400, headers);
        res.end();
      }
    },
  );
  server.requestTimeout = 10000;
  const close = async () => {
    if (server.listening) await new Promise((r) => server.close(r));
    db?.close();
    db = null;
  };
  return { server, handle, close, origin };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values } = parseArgs({
    options: { port: { type: 'string' }, 'data-dir': { type: 'string' }, fixture: { type: 'boolean' } },
  });
  const port = Number(values.port || 4545),
    runtime = await createKorvntServer({ port, dataDir: values['data-dir'] || defaultDir(!!values.fixture) });
  runtime.server.listen(port, '127.0.0.1', () => console.log('KORVNT Terminal running at ' + runtime.origin));
}
