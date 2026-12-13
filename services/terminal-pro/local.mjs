import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { createTerminalProApi } from '../../netlify/product/terminal-api.mjs';
import { TERMINAL_PATH } from '../../netlify/product/api-contract.mjs';
import { createLocalStore } from '../../netlify/terminal/store-local.mjs';
import { BODY_LIMIT } from '../../netlify/terminal/security.mjs';

// API-only sandbox. Never import production credentials, send mail, start the
// worker, accept payment webhooks or contact external data or broker services.
export async function startSandbox(port = 0) {
  if (process.env.NETLIFY === 'true' || process.env.CONTEXT === 'production') {
    throw new Error('Local sandbox only.');
  }
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid port.');
  const store = await createLocalStore(':memory:');
  const server = createServer(async (req, res) => {
    function reject(status, code) {
      res.writeHead(status, {'Content-Type':'application/json', 'Cache-Control':'no-store', Connection:'close'});
      res.end(JSON.stringify({error:{code}}));
    }
    try {
      const url = new URL(req.url, origin);
      if (url.origin !== origin || req.headers.host !== url.host || url.username || url.password) return reject(403, 'INVALID_ORIGIN');
      if (url.pathname !== TERMINAL_PATH) return reject(404, 'NOT_FOUND');
      const chunks = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        if (size > BODY_LIMIT) return reject(413, 'INVALID_BODY');
        chunks.push(part);
      }
      const result = await api({
        httpMethod:req.method, rawUrl:url.href, queryStringParameters:Object.fromEntries(url.searchParams),
        headers:{...req.headers, 'x-nf-client-connection-ip':'127.0.0.1'}, body:Buffer.concat(chunks).toString('utf8'),
      });
      res.writeHead(result.statusCode, result.headers);
      res.end(result.body);
    } catch {
      reject(503, 'LOCAL_UNAVAILABLE');
    }
  });
  server.once('close', () => store.close());
  try {
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
  } catch (error) {
    store.close();
    throw error;
  }
  const origin = 'http://127.0.0.1:' + server.address().port;
  const api = createTerminalProApi({
    store,
    env:{
      TERMINAL_LOCAL:'true', PRODUCT_ENABLED:'true', TERMINAL_ORIGIN:origin,
      TERMINAL_SESSION_SECRET:randomBytes(48).toString('base64url'),
      PRODUCT_OWNER_MARKET_PROVIDER:'disabled', PRODUCT_LIVE_TRANSMISSION_ENABLED:'false',
    },
    fetcher:async () => { throw new Error('External providers are disabled in this sandbox.'); },
  });
  return { origin, close:() => new Promise(resolve => server.close(resolve)) };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const sandbox = await startSandbox(Number(process.argv[2] ?? '4499'));
  console.log('Terminal Pro API sandbox (ephemeral SQLite) ' + sandbox.origin + TERMINAL_PATH + '?action=product-entry');
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => sandbox.close());
}
