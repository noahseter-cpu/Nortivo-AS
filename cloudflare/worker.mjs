// Cloudflare Worker unified entrypoint for Nortivo AS, Nortivo Invest & KORVNT.
// Replaces Netlify Functions (26), Edge Functions (3), Scheduled Crons (3), and
// netlify.toml headers/redirects behind Cloudflare Workers + Static Assets.
import languageRedirect from '../netlify/edge-functions/language.js';
import operationsHeaders from '../netlify/edge-functions/korvnt-operations.js';

import { createHandler as createAdminLogin } from '../netlify/functions/admin-login.mjs';
import { createHandler as createAdminLogout } from '../netlify/functions/admin-logout.mjs';
import { createHandler as createAdminProjects } from '../netlify/functions/admin-projects.mjs';
import { createHandler as createAdminSession } from '../netlify/functions/admin-session.mjs';
import { createHandler as createAdminTickets } from '../netlify/functions/admin-tickets.mjs';
import { createHandler as createAdminVibb } from '../netlify/functions/admin-vibb.mjs';
import { createCryptoBotCron } from '../netlify/functions/crypto-bot-cron.mjs';
import { createCryptoPulseData } from '../netlify/functions/crypto-pulse-data.mjs';
import { createFilingAnalyzer } from '../netlify/functions/filing-analyzer.mjs';
import { createInvestResearch } from '../netlify/functions/invest-research.mjs';
import { createKorvntInbox } from '../netlify/functions/korvnt-inbox.mjs';
import { createKorvntMonitor } from '../netlify/functions/korvnt-monitor.mjs';
import { createKorvntRegions } from '../netlify/functions/korvnt-regions.mjs';
import { createKorvntService } from '../netlify/functions/korvnt-service.mjs';
import { createOperationsFunction } from '../netlify/functions/korvnt-terminal.mjs';
import { createMarketEditionData } from '../netlify/functions/market-edition-data.mjs';
import { createOkxLiquidationsCron } from '../netlify/functions/okx-liquidations-cron.mjs';
import { createHandler as createReplyTicket } from '../netlify/functions/reply-ticket.mjs';
import { createStripeWebhookHandler } from '../netlify/functions/stripe-webhook.mjs';
import { createTerminalHandler } from '../netlify/functions/terminal.mjs';
import { handler as ticketAccessHandler } from '../netlify/functions/ticket-access.mjs';
import { handler as ticketsHandler } from '../netlify/functions/tickets.mjs';
import { createWorkflowInbox } from '../netlify/functions/workflow-inbox.mjs';

const DEFAULT_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'self'; object-src 'none'; form-action 'self'; frame-ancestors 'none'";
const OPERATIONS_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-hashes' 'sha256-W9isZ7K65dw04+sGbSAyiFtvwt94eXJiQXtiU8lmkRg=' 'sha256-BVJq0J0CcoIBO7ikkmisQ5kYoOnqxRUC37ihQ3YWZQQ='; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
const VIBB_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'self'; object-src 'none'; form-action 'self'; frame-ancestors 'none'";

const TRAILING_SLASH_REDIRECTS = new Set(['/operations', '/support', '/admin']);

function toProcessEnvObject(env) {
  const out = {};
  if (typeof process !== 'undefined' && process.env) {
    for (const [k, v] of Object.entries(process.env)) {
      if (typeof v === 'string') out[k] = v;
    }
  }
  if (env && typeof env === 'object') {
    for (const [k, v] of Object.entries(env)) {
      if (typeof v === 'string') out[k] = v;
    }
    if (typeof env.AI?.run === 'function') {
      Object.defineProperty(out, 'CF_AI_BINDING', { value: env.AI, enumerable: false, configurable: true });
    }
    if (typeof env.EMAIL?.send === 'function') {
      Object.defineProperty(out, 'CF_EMAIL_BINDING', { value: env.EMAIL, enumerable: false, configurable: true });
    }
  }
  return out;
}

function createEnvAdapter(envObj) {
  return {
    get(key) {
      const value = envObj[key];
      return typeof value === 'string' ? value : undefined;
    },
  };
}

export function applyStaticSecurityHeaders(pathname, response) {
  const headers = new Headers(response.headers);
  if (!headers.has('X-Frame-Options')) headers.set('X-Frame-Options', 'DENY');
  if (!headers.has('X-Content-Type-Options')) headers.set('X-Content-Type-Options', 'nosniff');
  if (!headers.has('Referrer-Policy')) headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (!headers.has('Permissions-Policy')) headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  if (!headers.has('Strict-Transport-Security')) headers.set('Strict-Transport-Security', 'max-age=15552000');
  if (!headers.has('Content-Security-Policy')) headers.set('Content-Security-Policy', DEFAULT_CSP);

  if (pathname === '/terminal/icons.svg') {
    headers.set('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
  } else if (pathname.startsWith('/operations/')) {
    headers.set('Cache-Control', 'private, no-store');
    headers.set('X-Robots-Tag', 'noindex, nofollow');
    headers.set('Content-Security-Policy', OPERATIONS_CSP);
  } else if (pathname.startsWith('/admin/projects/vibb/')) {
    headers.set('Cache-Control', 'private, no-store, max-age=0');
    headers.set('X-Robots-Tag', 'noindex, nofollow');
    headers.set('Content-Security-Policy', VIBB_CSP);
  } else if (/^\/(?:(?:en|nb)\/)?portfolio\//.test(pathname)) {
    headers.set('Cache-Control', 'private, no-store');
    headers.set('X-Robots-Tag', 'noindex, nofollow');
  } else if (/^\/(?:(?:en|nb)\/)?(?:admin|support)\//.test(pathname)) {
    headers.set('Cache-Control', 'no-store');
    headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function verifiedClientIp(request) {
  return (request.headers.get('cf-connecting-ip') || '').trim().slice(0, 80);
}

export async function requestToNetlifyEvent(request) {
  const url = new URL(request.url);
  const headers = {};
  const multiValueHeaders = {};
  for (const [rawKey, value] of request.headers.entries()) {
    const key = rawKey.toLowerCase();
    // Never trust client-supplied x-nf-client-connection-ip; bind strictly to Cloudflare's verified IP.
    if (key === 'x-nf-client-connection-ip') continue;
    headers[key] = headers[key] ? `${headers[key]}, ${value}` : value;
    (multiValueHeaders[key] ||= []).push(value);
  }
  const cfIp = verifiedClientIp(request);
  if (cfIp) {
    headers['x-nf-client-connection-ip'] = cfIp;
    multiValueHeaders['x-nf-client-connection-ip'] = [cfIp];
  }

  const queryStringParameters = {};
  const multiValueQueryStringParameters = {};
  for (const [k, v] of url.searchParams.entries()) {
    queryStringParameters[k] = v;
    (multiValueQueryStringParameters[k] ||= []).push(v);
  }

  const method = request.method.toUpperCase();
  let body = '';
  let isBase64Encoded = false;
  if (method !== 'GET' && method !== 'HEAD') {
    const contentType = (headers['content-type'] || '').toLowerCase();
    const isBinary = contentType && !/^(?:text\/|application\/(?:json|x-www-form-urlencoded|xml|javascript))/.test(contentType) && !contentType.includes('+json');
    if (isBinary) {
      const buf = Buffer.from(await request.arrayBuffer());
      body = buf.toString('base64');
      isBase64Encoded = true;
    } else {
      body = await request.text();
    }
  }

  return {
    httpMethod: method,
    path: url.pathname,
    rawUrl: request.url,
    rawQuery: url.search ? url.search.slice(1) : '',
    queryStringParameters,
    multiValueQueryStringParameters,
    headers,
    multiValueHeaders,
    body,
    isBase64Encoded,
  };
}

export function netlifyResultToResponse(result, method = 'GET') {
  if (result instanceof Response) return result;
  if (!result || typeof result !== 'object') {
    return new Response(null, { status: 204 });
  }
  const status = Number.isInteger(result.statusCode) ? result.statusCode : 200;
  const headers = new Headers();
  if (result.headers && typeof result.headers === 'object') {
    for (const [k, v] of Object.entries(result.headers)) {
      if (v === undefined || v === null) continue;
      if (Array.isArray(v)) {
        for (const item of v) headers.append(k, String(item));
      } else {
        headers.set(k, String(v));
      }
    }
  }
  if (result.multiValueHeaders && typeof result.multiValueHeaders === 'object') {
    for (const [k, list] of Object.entries(result.multiValueHeaders)) {
      if (!Array.isArray(list)) continue;
      headers.delete(k);
      for (const item of list) headers.append(k, String(item));
    }
  }
  if (method === 'HEAD' || status === 204 || status === 304) {
    return new Response(null, { status, headers });
  }
  const body = result.isBase64Encoded
    ? Buffer.from(result.body || '', 'base64')
    : (result.body ?? '');
  return new Response(body, { status, headers });
}

function requestWithVerifiedIp(request) {
  const cfIp = verifiedClientIp(request);
  const headers = new Headers(request.headers);
  headers.delete('x-nf-client-connection-ip');
  if (cfIp) headers.set('x-nf-client-connection-ip', cfIp);
  return new Request(request, { headers });
}

export function createWorkerRuntime(envObj) {
  const v1 = {
    'admin-login': createAdminLogin(),
    'admin-logout': createAdminLogout(),
    'admin-projects': createAdminProjects(),
    'admin-session': createAdminSession(),
    'admin-tickets': createAdminTickets({ env: envObj }),
    'admin-vibb': createAdminVibb(),
    'filing-analyzer': createFilingAnalyzer({ env: envObj }),
    'invest-research': createInvestResearch({ env: envObj }),
    'korvnt-inbox': createKorvntInbox({ env: envObj }),
    'korvnt-service': createKorvntService({ env: envObj }),
    'reply-ticket': createReplyTicket(),
    'stripe-webhook': createStripeWebhookHandler({ env: envObj }),
    'terminal': createTerminalHandler({ env: envObj }),
    'ticket-access': ticketAccessHandler,
    'tickets': ticketsHandler,
    'workflow-inbox': createWorkflowInbox({ env: envObj }),
  };

  const marketEditionFn = createMarketEditionData({ env: envObj });
  const cryptoPulseFn = createCryptoPulseData();
  const korvntRegionsFn = createKorvntRegions();
  const korvntTerminalFn = createOperationsFunction();

  const v2 = {
    'crypto-pulse-data': cryptoPulseFn,
    'korvnt-regions': korvntRegionsFn,
    'korvnt-terminal': korvntTerminalFn,
    'market-edition-data': async (request, context) => {
      const event = await requestToNetlifyEvent(request);
      event.clientIp = context?.ip || verifiedClientIp(request);
      const res = await marketEditionFn(event);
      return netlifyResultToResponse(res, request.method.toUpperCase());
    },
  };

  const crons = {
    cryptoBot: createCryptoBotCron({ env: envObj }),
    korvntMonitor: createKorvntMonitor({ env: envObj }),
    okxLiquidations: createOkxLiquidationsCron({ env: envObj }),
  };

  return { v1, v2, crons };
}

export function resolveFunctionRoute(pathname) {
  if (pathname.startsWith('/.netlify/functions/')) {
    const rest = pathname.slice('/.netlify/functions/'.length);
    const name = rest.split('/')[0];
    if (name) return name;
  }
  if (pathname === '/api/market-edition-data' || pathname.startsWith('/api/market-edition-data/')) {
    return 'market-edition-data';
  }
  if (pathname.startsWith('/api/crypto-pulse/')) return 'crypto-pulse-data';
  if (pathname === '/api/korvnt-regions') return 'korvnt-regions';
  if (pathname.startsWith('/operations/api/') || pathname.startsWith('/operations/demo/api/')) {
    return 'korvnt-terminal';
  }
  if (pathname === '/admin/projects/vibb' || pathname.startsWith('/admin/projects/vibb/')) {
    return 'admin-vibb';
  }
  return null;
}

let cachedRuntimeKey = null;
let cachedRuntime = null;

function runtimeKeyFor(envObj) {
  return [
    envObj.PRODUCT_ENABLED || '',
    envObj.KORVNT_OPERATIONS_ENABLED || '',
    envObj.SUPABASE_URL || '',
    envObj.TERMINAL_ORIGIN || '',
    envObj.URL || '',
    typeof envObj.CF_AI_BINDING?.run === 'function' ? '1' : '0',
    typeof envObj.CF_EMAIL_BINDING?.send === 'function' ? '1' : '0',
  ].join('|');
}

function getRuntime(envObj) {
  const key = runtimeKeyFor(envObj);
  if (cachedRuntime && cachedRuntimeKey === key) return cachedRuntime;
  cachedRuntimeKey = key;
  cachedRuntime = createWorkerRuntime(envObj);
  return cachedRuntime;
}

async function fetchStaticAsset(env, targetRequest, pathnameOverride) {
  if (!env?.ASSETS?.fetch) {
    return new Response('Static assets binding not configured.', { status: 503 });
  }
  const res = await env.ASSETS.fetch(targetRequest);
  const path = pathnameOverride || new URL(targetRequest.url).pathname;
  return applyStaticSecurityHeaders(path, res);
}

export async function handleWorkerFetch(request, env, ctx) {
  const envObj = toProcessEnvObject(env);
  globalThis.__NORTIVO_CF_EMAIL__ = typeof env?.EMAIL?.send === 'function' ? env.EMAIL : null;
  const envAdapter = createEnvAdapter(envObj);
  const url = new URL(request.url);

  if (TRAILING_SLASH_REDIRECTS.has(url.pathname)) {
    const dest = new URL(url.href);
    dest.pathname = `${url.pathname}/`;
    return Response.redirect(dest.href, 301);
  }

  const cfCountry = request.cf?.country || '';
  const edgeContext = {
    geo: { country: { code: cfCountry } },
    fetchAsset: async (target, init) => {
      const req = target instanceof Request ? target : new Request(target, init);
      if (!env?.ASSETS?.fetch) return fetch(req);
      return env.ASSETS.fetch(req);
    },
    next: async () => fetchStaticAsset(env, request, url.pathname),
  };

  // 1. Operations edge security & CSP boundary (/operations/*)
  if (url.pathname === '/operations' || url.pathname.startsWith('/operations/')) {
    const opsResult = await operationsHeaders(request, edgeContext, envAdapter);
    if (opsResult instanceof Response) return opsResult;
  }

  // 2. Global language, cross-host, crawler, Market Edition & Hedge Fund Data router
  const edgeResult = await languageRedirect(request, edgeContext, envAdapter);
  if (edgeResult instanceof Response) return edgeResult;
  if (edgeResult instanceof URL) {
    const rewrittenRequest = new Request(edgeResult.href, {
      method: request.method,
      headers: request.headers,
    });
    return fetchStaticAsset(env, rewrittenRequest, edgeResult.pathname);
  }

  // 3. Backend API & function routes (preserving exact /.netlify/functions/* + /api/* paths)
  const fnName = resolveFunctionRoute(url.pathname);
  if (fnName) {
    const runtime = getRuntime(envObj);
    if (Object.hasOwn(runtime.v2, fnName)) {
      const safeReq = requestWithVerifiedIp(request);
      const fnContext = {
        ip: verifiedClientIp(request),
        geo: { country: { code: cfCountry } },
        waitUntil: promise => ctx?.waitUntil?.(promise),
      };
      return await runtime.v2[fnName](safeReq, fnContext);
    }
    if (Object.hasOwn(runtime.v1, fnName)) {
      const event = await requestToNetlifyEvent(request);
      const res = await runtime.v1[fnName](event, {});
      return netlifyResultToResponse(res, request.method.toUpperCase());
    }
    return new Response(JSON.stringify({ error: 'Not found.' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  // 4. Default static asset delivery with full security headers
  return fetchStaticAsset(env, request, url.pathname);
}

export async function handleWorkerScheduled(controller, env, ctx) {
  const envObj = toProcessEnvObject(env);
  globalThis.__NORTIVO_CF_EMAIL__ = typeof env?.EMAIL?.send === 'function' ? env.EMAIL : null;
  const runtime = getRuntime(envObj);
  const cron = controller?.cron || '';

  const runTasks = async () => {
    const jobs = [];
    if (!cron || cron === '*/5 * * * *') {
      jobs.push(
        { name: 'crypto-bot-cron', run: () => runtime.crons.cryptoBot() },
        { name: 'okx-liquidations-cron', run: () => runtime.crons.okxLiquidations() },
      );
    }
    if (!cron || cron === '*/10 * * * *') {
      jobs.push({ name: 'korvnt-monitor', run: () => runtime.crons.korvntMonitor() });
    }
    const settled = await Promise.allSettled(jobs.map(j => j.run()));
    for (let i = 0; i < settled.length; i++) {
      const item = settled[i];
      if (item.status === 'rejected') {
        console.error(JSON.stringify({
          level: 'error',
          event: 'cloudflare_cron_failed',
          cron,
          job: jobs[i].name,
          message: String(item.reason?.message || item.reason || 'unknown'),
        }));
      }
    }
    return settled;
  };

  const work = runTasks();
  if (ctx?.waitUntil) ctx.waitUntil(work);
  return work;
}

export default {
  fetch: handleWorkerFetch,
  scheduled: handleWorkerScheduled,
};
