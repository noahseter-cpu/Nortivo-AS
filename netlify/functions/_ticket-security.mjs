import crypto from 'node:crypto';
import {isKorvntHostname} from '../routing/application-routes.mjs';
import { createSupabaseStore } from '../terminal/store.mjs';
import { createRateLimiter } from '../../services/security-core/src/rate-limit.mjs';
import { createAuditLogger } from '../../services/security-core/src/audit.mjs';
import { createOperationsAuditSink } from '../security-core/telemetry.mjs';

export const LINK_TTL = 15 * 60 * 1000;
export const SESSION_TTL = 30 * 60 * 1000;
export const TICKET_COOKIE = 'nortivo_ticket';
const buckets = new Map();
const MAX_BUCKETS = 5000;
const PURPOSES = new Set(['email-proof', 'ticket-session']);
const warmSupportDenials = new Map();
const MAX_SUPPORT_DENIALS = 512;

export function header(event, name) {
  const entry = Object.entries(event.headers || {}).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return typeof entry?.[1] === 'string' ? entry[1] : '';
}

function configuredOrigin(value) {
  try {
    const url = new URL(value);
    const local = process.env.NETLIFY_DEV === 'true' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.username || url.password || isKorvntHostname(url.hostname) || (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) return '';
    return url.origin;
  } catch { return ''; }
}

function allowedOrigins() {
  const configured = [process.env.URL, process.env.DEPLOY_PRIME_URL, process.env.DEPLOY_URL]
    .map(configuredOrigin).filter(Boolean);
  if (process.env.NETLIFY_DEV === 'true') configured.push('http://localhost:8888', 'http://127.0.0.1:8888');
  return new Set(configured.length ? configured : ['https://nortivo.no', 'https://www.nortivo.no']);
}

export function siteOrigin(event = {}) {
  const allowed = allowedOrigins();
  // rawUrl is supplied by Netlify; it still has to match a configured deployment.
  const requestOrigin = configuredOrigin(event.rawUrl);
  if (requestOrigin && allowed.has(requestOrigin)) return requestOrigin;
  const preferred = process.env.CONTEXT === 'production' ? process.env.URL : process.env.DEPLOY_PRIME_URL || process.env.URL;
  return configuredOrigin(preferred) || [...allowed][0];
}

export function sameOrigin(event, { required = false } = {}) {
  if (header(event, 'sec-fetch-site') === 'cross-site') return false;
  if (event.rawUrl && !allowedOrigins().has(configuredOrigin(event.rawUrl))) return false;
  const origin = header(event, 'origin');
  const referer = header(event, 'referer');
  const source = origin || referer;
  if (!source) return !required;
  const normalized = configuredOrigin(source);
  if (!normalized || !allowedOrigins().has(normalized)) return false;
  return normalized === siteOrigin(event);
}

export function clientIp(event) {
  // Netlify sets this header. Never trust the user-controlled X-Forwarded-For chain.
  return header(event, 'x-nf-client-connection-ip').slice(0, 80) || 'unknown';
}

export function consumeRateLimit(namespace, identifier, limit, windowMs, now = Date.now()) {
  for (const [key, bucket] of buckets) if (bucket.until <= now) buckets.delete(key);
  const key = `${namespace}:${crypto.createHash('sha256').update(String(identifier)).digest('hex')}`;
  let bucket = buckets.get(key);
  if (!bucket) {
    if (buckets.size >= MAX_BUCKETS) return false;
    bucket = { count: 0, until: now + windowMs };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  return bucket.count <= limit;
}

export function rateLimit(event, namespace, { email, ipLimit = 20, emailLimit = 3, windowMs = LINK_TTL } = {}) {
  const ipAllowed = consumeRateLimit(`${namespace}:ip`, clientIp(event), ipLimit, windowMs);
  // A blocked IP must not allocate arbitrary new email buckets and exhaust capacity.
  if (!ipAllowed) return false;
  const emailAllowed = !email || consumeRateLimit(`${namespace}:email`, email.toLowerCase(), emailLimit, windowMs);
  return emailAllowed;
}

// Active support endpoints use this shared atomic path. The older synchronous
// helpers above remain only for isolated legacy unit checks, never production enforcement.
export function createSharedSupportLimiter({ store, env = process.env, now = Date.now, auditSink, knownDenials = new Map() } = {}) {
  const root = env.SECURITY_CORE_RATE_KEY || env.ADMIN_SESSION_SECRET;
  if (typeof root !== 'string' || Buffer.byteLength(root) < 32) throw new Error('Support security is not configured.');
  const derive = purpose => crypto.createHmac('sha256', root).update(`nortivo:security-core:support:${purpose}:v1`).digest();
  const remote = store || createSupabaseStore(env);
  if (remote.kind !== 'supabase' && remote.durable !== true) throw new Error('A shared support rate store is required.');
  const rateKey = derive('rate');
  const consume = createRateLimiter({ store: { durable: true, consumeRateLimit: remote.consumeRateLimit.bind(remote) }, key: rateKey, now });
  const sink = auditSink === undefined ? createOperationsAuditSink({ env, store, now, business: 'nortivo' }) : auditSink;
  const audit = createAuditLogger({ key: derive('audit'), now, sink });
  return async (event, namespace, { email, ipLimit = 20, emailLimit = 3, serviceLimit, windowMs = LINK_TTL } = {}) => {
    const client = clientIp(event), requestId = crypto.randomUUID();
    const record = (eventName, decision, status, reason) => audit({ event: eventName, decision, status, reason, routeId: namespace, requestId, clientId: client });
    const limits = [{ scope: `${namespace}:connection`, identifier: client, limit: ipLimit, windowMs }];
    if (email) limits.push({ scope: `${namespace}:email`, identifier: email.toLowerCase(), limit: emailLimit, windowMs });
    if (serviceLimit) limits.push({ scope: `${namespace}:service`, identifier: 'support', limit: serviceLimit, windowMs });

    // Only a decision from the shared store can enter this bounded, process-local
    // cache. It never admits a request or grants a separate per-instance budget.
    const cacheKeys = limits.map(limit => crypto.createHmac('sha256', rateKey).update(JSON.stringify(limit)).digest('hex'));
    const checkedAt = now();
    for (const cacheKey of cacheKeys) {
      const until = knownDenials.get(cacheKey);
      if (until > checkedAt) return false;
      knownDenials.delete(cacheKey);
    }
    let index = 0;
    try {
      // A client must pass its own limits before drawing from the site's email budget.
      for (; index < limits.length; index++) await consume(limits[index]);
      await record('request_allowed', 'allow', 200, 'AUTHORIZED');
      return true;
    } catch (error) {
      const denied = error.code === 'RATE_LIMITED';
      await record(denied ? 'request_denied' : 'dependency_unavailable', 'deny', denied ? 429 : 503, denied ? 'RATE_LIMITED' : 'RATE_LIMIT_UNAVAILABLE');
      if (denied) {
        if (knownDenials.size >= MAX_SUPPORT_DENIALS) knownDenials.delete(knownDenials.keys().next().value);
        knownDenials.set(cacheKeys[index], checkedAt + error.retryAfter * 1000);
        return false;
      }
      throw error;
    }
  };
}

export async function sharedRateLimit(event, namespace, options) {
  return createSharedSupportLimiter({ knownDenials: warmSupportDenials })(event, namespace, options);
}

export function normalizeTicket(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

export function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

// A submission ID names a command, never a ticket-access credential. Scope the
// database key to its owner and this service; do not store the browser ID itself.
export function ticketSubmission(submissionId, { name, email, subject, message }) {
  if (typeof submissionId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(submissionId)) return null;
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error('Support is not configured.');
  const digest = value => crypto.createHmac('sha256', secret).update(value).digest('hex');
  return {
    key: digest(JSON.stringify(['nortivo:legacy-ticket:command:v1', email, submissionId.toLowerCase()])),
    fingerprint: digest(JSON.stringify(['nortivo:legacy-ticket:payload:v1', name, email, subject, message])),
  };
}

export function validTicket(value) {
  return /^NT-\d{4}-[A-Z0-9]{6}$/.test(value);
}

function key(purpose, use) {
  if (!PURPOSES.has(purpose)) throw new Error('Unsupported token purpose.');
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error('Support access is not configured.');
  return crypto.createHmac('sha256', secret).update(`nortivo:ticket-access:v1:${purpose}:${use}`).digest();
}

export function signaturesEqual(received, expected) {
  if (typeof received !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(received)) return false;
  const a = Buffer.from(received, 'base64url');
  const b = Buffer.from(expected, 'base64url');
  return a.toString('base64url') === received && a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function issueToken(purpose, { ticketNumber, email }, now = Date.now()) {
  const ttl = purpose === 'email-proof' ? LINK_TTL : SESSION_TTL;
  const payload = JSON.stringify({ purpose, ticketNumber, email, iat: now, exp: now + ttl });
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(purpose, 'encryption'), iv);
  cipher.setAAD(Buffer.from(`nortivo:${purpose}:v1`));
  const ciphertext = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
  const encoded = ['v1', iv.toString('base64url'), ciphertext.toString('base64url'), cipher.getAuthTag().toString('base64url')].join('.');
  const signature = crypto.createHmac('sha256', key(purpose, 'signature')).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

export function readToken(token, purpose, now = Date.now()) {
  try {
    if (typeof token !== 'string' || token.length > 1800) return null;
    const parts = token.split('.');
    if (parts.length !== 5 || parts[0] !== 'v1' || parts.slice(1).some(part => !/^[A-Za-z0-9_-]+$/.test(part))) return null;
    const encoded = parts.slice(0, 4).join('.');
    const expected = crypto.createHmac('sha256', key(purpose, 'signature')).update(encoded).digest('base64url');
    if (!signaturesEqual(parts[4], expected)) return null;
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[3], 'base64url');
    if (iv.length !== 12 || tag.length !== 16) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(purpose, 'encryption'), iv);
    decipher.setAAD(Buffer.from(`nortivo:${purpose}:v1`));
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(Buffer.from(parts[2], 'base64url')), decipher.final()]).toString('utf8');
    const claims = JSON.parse(plaintext);
    const ttl = purpose === 'email-proof' ? LINK_TTL : SESSION_TTL;
    if (claims.purpose !== purpose || !Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp)
      || claims.iat > now || claims.exp <= now || claims.exp - claims.iat !== ttl
      || !validTicket(claims.ticketNumber) || typeof claims.email !== 'string'
      || claims.email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(claims.email)
      || normalizeEmail(claims.email) !== claims.email) return null;
    return claims;
  } catch { return null; }
}

export function ticketSession(event) {
  try {
    const cookie = header(event, 'cookie');
    if (cookie.length > 8192) return null;
    const matches = cookie.split(';').map(value => value.trim()).filter(value => value.startsWith(`${TICKET_COOKIE}=`));
    if (matches.length !== 1) return null;
    return readToken(decodeURIComponent(matches[0].slice(TICKET_COOKIE.length + 1)), 'ticket-session');
  } catch { return null; }
}

export function ticketCookie(claims) {
  return `${TICKET_COOKIE}=${encodeURIComponent(issueToken('ticket-session', claims))}; Path=/.netlify/functions/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_TTL / 1000}`;
}
