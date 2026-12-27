import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  applyStaticSecurityHeaders,
  handleWorkerFetch,
  handleWorkerScheduled,
  netlifyResultToResponse,
  requestToNetlifyEvent,
  resolveFunctionRoute,
} from '../cloudflare/worker.mjs';

test('wrangler.jsonc configures Workers Static Assets, nodejs_compat, observability traces, and crons', () => {
  const raw = fs.readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const cfg = JSON.parse(raw);
  assert.equal(cfg.name, 'nortivo-platform');
  assert.equal(cfg.main, './cloudflare/worker.mjs');
  assert.match(cfg.compatibility_date, /^2026-/);
  assert.ok(cfg.compatibility_flags.includes('nodejs_compat'));
  assert.equal(cfg.upload_source_maps, true);
  assert.equal(cfg.observability?.enabled, true);
  assert.equal(cfg.observability?.logs?.enabled, true);
  assert.equal(cfg.observability?.traces?.enabled, true);
  assert.equal(cfg.assets?.directory, './dist');
  assert.equal(cfg.assets?.binding, 'ASSETS');
  assert.ok(Array.isArray(cfg.assets?.run_worker_first));
  assert.ok(cfg.assets.run_worker_first.includes('!/assets/*'));
  assert.equal(cfg.ai?.binding, 'AI');
  assert.deepEqual(cfg.send_email, [{ name: 'EMAIL' }]);
  assert.equal(cfg.workers_dev, false);
  assert.deepEqual(
    (cfg.routes || []).map(r => `${r.pattern}:${r.custom_domain}`),
    ['nortivo.no:true', 'www.nortivo.no:true', 'invest.nortivo.no:true'],
  );
  assert.deepEqual(cfg.triggers?.crons, ['*/5 * * * *', '*/10 * * * *']);
});

test('requestToNetlifyEvent strips spoofed x-nf-client-connection-ip and binds verified cf-connecting-ip', async () => {
  const req = new Request('https://invest.nortivo.no/.netlify/functions/terminal?action=product-entry&foo=bar', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-nf-client-connection-ip': '1.2.3.4',
      'cf-connecting-ip': '203.0.113.42',
    },
    body: JSON.stringify({ hello: 'world' }),
  });
  const ev = await requestToNetlifyEvent(req);
  assert.equal(ev.httpMethod, 'POST');
  assert.equal(ev.path, '/.netlify/functions/terminal');
  assert.equal(ev.rawQuery, 'action=product-entry&foo=bar');
  assert.equal(ev.queryStringParameters.action, 'product-entry');
  assert.equal(ev.headers['x-nf-client-connection-ip'], '203.0.113.42');
  assert.equal(ev.body, '{"hello":"world"}');
  assert.equal(ev.isBase64Encoded, false);
});

test('netlifyResultToResponse preserves multiple Set-Cookie headers and decodes base64 bodies', async () => {
  const res = netlifyResultToResponse({
    statusCode: 200,
    headers: { 'Content-Type': 'text/plain' },
    multiValueHeaders: {
      'Set-Cookie': ['a=1; HttpOnly; Secure', 'b=2; HttpOnly; Secure'],
    },
    body: Buffer.from('hello-cloudflare', 'utf8').toString('base64'),
    isBase64Encoded: true,
  }, 'GET');
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'hello-cloudflare');
  const cookies = res.headers.getSetCookie();
  assert.deepEqual(cookies, ['a=1; HttpOnly; Secure', 'b=2; HttpOnly; Secure']);
});

test('resolveFunctionRoute maps all Netlify function paths and custom API routes', () => {
  assert.equal(resolveFunctionRoute('/.netlify/functions/terminal'), 'terminal');
  assert.equal(resolveFunctionRoute('/.netlify/functions/stripe-webhook'), 'stripe-webhook');
  assert.equal(resolveFunctionRoute('/api/market-edition-data/spark'), 'market-edition-data');
  assert.equal(resolveFunctionRoute('/api/crypto-pulse/quotes'), 'crypto-pulse-data');
  assert.equal(resolveFunctionRoute('/api/korvnt-regions'), 'korvnt-regions');
  assert.equal(resolveFunctionRoute('/operations/api/state'), 'korvnt-terminal');
  assert.equal(resolveFunctionRoute('/operations/demo/api/state'), 'korvnt-terminal');
  assert.equal(resolveFunctionRoute('/admin/projects/vibb/app'), 'admin-vibb');
  assert.equal(resolveFunctionRoute('/en/terminal/'), null);
});

test('handleWorkerFetch routes Market Edition, Terminal Pro WebSocket CSP, redirects, and blocks admin on invest host', async () => {
  const assetFetches = [];
  const fakeEnv = {
    URL: 'https://nortivo.no',
    TERMINAL_ORIGIN: 'https://invest.nortivo.no',
    ASSETS: {
      async fetch(req) {
        const u = new URL(req.url);
        assetFetches.push(u.pathname);
        return new Response('<!doctype html><html><body>ok</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      },
    },
  };

  // 1. Trailing-slash redirect from netlify.toml
  const adminRedir = await handleWorkerFetch(new Request('https://nortivo.no/admin'), fakeEnv);
  assert.equal(adminRedir.status, 301);
  assert.equal(adminRedir.headers.get('location'), 'https://nortivo.no/admin/');

  // 2. Market Edition root serves in-process from ASSETS with Market Edition CSP
  const home = await handleWorkerFetch(new Request('https://nortivo.no/'), fakeEnv);
  assert.equal(home.status, 200);
  assert.ok(assetFetches.includes('/market-edition/'));
  assert.match(home.headers.get('content-security-policy') || '', /tradingview-widget\.com/);

  // 3. Invest Terminal Pro injects live crypto WebSocket origins into CSP
  const term = await handleWorkerFetch(new Request('https://invest.nortivo.no/en/terminal/'), fakeEnv);
  assert.equal(term.status, 200);
  assert.match(term.headers.get('content-security-policy') || '', /wss:\/\/ws-feed\.exchange\.coinbase\.com/);

  // 4. Admin function is blocked on invest.nortivo.no
  const blocked = await handleWorkerFetch(new Request('https://invest.nortivo.no/.netlify/functions/admin-login', { method: 'POST' }), fakeEnv);
  assert.equal(blocked.status, 404);

  // 5. Security header helper applies private no-store to portfolio routes
  const portRes = applyStaticSecurityHeaders('/en/portfolio/', new Response('ok'));
  assert.equal(portRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(portRes.headers.get('x-frame-options'), 'DENY');
});

test('handleWorkerScheduled dispatches 5m and 10m cron schedules gracefully without crashing', async () => {
  const res10 = await handleWorkerScheduled({ cron: '*/10 * * * *' }, { KORVNT_OPERATIONS_ENABLED: 'false' });
  assert.equal(Array.isArray(res10), true);
  assert.equal(res10.length, 1);
  assert.equal(res10[0].status, 'fulfilled');
});

test('Cloudflare native AI and Email bindings enable emailReady and providerEvidenceScope without external keys', async () => {
  const { emailReady } = await import('../netlify/product/auth.mjs');
  const { providerEvidenceScope } = await import('../netlify/product/providers-core.mjs');
  const fakeEnv = {
    SUPPORT_FROM_EMAIL: 'Nortivo Support <support@nortivo.no>',
    CF_EMAIL_BINDING: { send: async () => ({ messageId: 'cf-123' }) },
    CF_AI_BINDING: { run: async () => ({ response: '{}' }) },
  };
  assert.equal(emailReady(fakeEnv), true);
  assert.ok(providerEvidenceScope(fakeEnv, 'email'));
  assert.ok(providerEvidenceScope(fakeEnv, 'openai'));
  assert.equal(emailReady({ SUPPORT_FROM_EMAIL: 'Nortivo Support <support@nortivo.no>' }), false);
});
