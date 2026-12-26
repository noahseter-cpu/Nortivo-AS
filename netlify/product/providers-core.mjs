import { fail, sha256, TerminalError } from '../terminal/security.mjs';
import { usMarketSession } from '../research/us-market-session.mjs';

export const SYSTEM_OWNER = '00000000-0000-4000-8000-000000000001';
export const NORTIVO_ENGINE_PROVIDER = 'nortivo_engine';
export const NORTIVO_ENGINE_NAME = "Nortivo's Engine";
export const NORTIVO_ENGINE_URL = 'https://nortivo.no';
export const DEFAULT_WATCHLIST = Object.freeze(['XNAS:NVDA:USD', 'XNAS:AAPL:USD', 'XNAS:MSFT:USD', 'XNAS:GOOGL:USD', 'XNAS:AMZN:USD']);
const ENGINE_CAPABILITIES = new Set(['market', 'fx', 'news', 'calendar']);
const ENGINE_DEFAULT_COVERAGE = Object.freeze({
  market: "Nortivo's Engine · First-party US equity & ETF quotes, OHLCV bars, and adjusted daily history (multi-source public feeds; not a consolidated US SIP feed).",
  fx: "Nortivo's Engine · Live spot FX with ECB & Norges Bank official central-bank reference fallback.",
  news: "Nortivo's Engine · Dual-wire publisher headlines, central-bank press releases, and SEC EDGAR regulatory filings.",
  calendar: "Nortivo's Engine · Official primary-source schedule (BLS, BEA, Federal Reserve FOMC, U.S. Treasury, ECB, Norges Bank).",
});
function parseRightsManifest(env = {}) {
  try {
    const parsed = JSON.parse(env.PRODUCT_PROVIDER_RIGHTS_JSON || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}
export function dataProviderFor(env = {}, capability) {
  const mode = String(env?.PRODUCT_DATA_ENGINE || '').trim().toLowerCase();
  if ((mode === 'nortivo' || mode === NORTIVO_ENGINE_PROVIDER) && ENGINE_CAPABILITIES.has(capability)) {
    return NORTIVO_ENGINE_PROVIDER;
  }
  const manifest = parseRightsManifest(env);
  if (manifest?.[capability]?.provider === NORTIVO_ENGINE_PROVIDER) return NORTIVO_ENGINE_PROVIDER;
  if (capability === 'market' || capability === 'fx') return 'twelve';
  if (capability === 'news' || capability === 'analysts') return 'finnhub';
  if (capability === 'calendar') return 'tradingeconomics';
  if (capability === 'crowd') return 'stocktwits';
  return null;
}
export function ownerMarketActive(env = {}) {
  return env?.PRODUCT_OWNER_MARKET_PROVIDER === 'nortivo' && !isNortivoEngineCapability(env, 'market');
}
export function isNortivoEngineCapability(env = {}, capability) {
  return dataProviderFor(env, capability) === NORTIVO_ENGINE_PROVIDER;
}
function engineDelayMinutes(env = {}) {
  const raw = env?.NORTIVO_ENGINE_DELAY_MINUTES;
  if (raw === undefined || raw === null || raw === '') return 0;
  return /^\d+$/.test(String(raw)) ? Number(raw) : null;
}
export const clean = (value, max = 200) => typeof value === 'string' ? value.replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '';
export const iso = value => Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
export const safeLink = value => { try { const u = new URL(value); return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password ? u.href : null; } catch { return null; } };
export const decimal = value => (typeof value === 'string' || Number.isFinite(value)) && /^(?:0|[1-9]\d{0,14})(?:\.\d{1,8})?$/.test(String(value)) && Number(value) > 0 ? String(value) : null;
export function requestId(value) { if (!/^[A-Za-z0-9_-]{8,128}$/.test(value || '')) fail('REQUEST_ID_REQUIRED', 'Use a stable request ID for this action.', 400); return value; }
export async function owned(store, ns, key, userId) { const row = await store.get(ns, key); if (!row || row.ownerId !== userId) fail('NOT_FOUND', 'This record is unavailable.', 404); return row; }
export const change = (ns, key, ownerId, row, value, expiresAt = null) => ({ ns, key, ownerId, expectedVersion: row?.version ?? null, value, expiresAt });
export async function updateRecord(store, ns, key, ownerId, transform, tries = 8) {
  for (let i = 0; i < tries; i++) {
    const row = await store.get(ns, key);
    if (row && row.ownerId !== ownerId) fail('NOT_FOUND', 'This record is unavailable.', 404);
    const value = await transform(row?.value ?? null, row);
    const result = await store.transact([change(ns, key, ownerId, row, value)]);
    if (result.status === 'applied') return value;
  }
  fail('CONCURRENT_UPDATE', 'Another action is updating this account. Retry with the same request ID.', 409);
}
export async function* recordPages(store, ns, options = {}) {
  let afterKey;
  for (let page = 0; page < 1000; page++) {
    const rows = await store.list(ns, { ...options, limit: Math.min(options.limit || 100, 1000), ...(afterKey ? { afterKey } : {}) });
    if (!rows.length) return;
    yield rows;
    const next = rows.at(-1).key;
    if (next === afterKey) fail('STORAGE_PAGINATION_REQUIRED', 'The current data migration is required before background execution can continue.', 503);
    afterKey = next;
    if (rows.length < Math.min(options.limit || 100, 1000)) return;
  }
  fail('WORKER_CAPACITY_LIMIT', 'Background execution reached its configured scan capacity. New entries are paused.', 503);
}
export async function listAllRecords(store, ns, options = {}) { const result = []; for await (const rows of recordPages(store, ns, options)) { result.push(...rows); if (result.length > 50000) fail('WORKER_CAPACITY_LIMIT', 'Account execution history requires an operator review before new entries.', 503); } return result; }

// This manifest is release evidence recorded by the owner, not a substitute for a contract.
// Each capability needs its own document reference, expiry, markets and explicit use rights.
export function rightsFor(env, capability, provider) {
  const manifest = parseRightsManifest(env);
  if (provider === NORTIVO_ENGINE_PROVIDER) {
    if (Object.hasOwn(manifest, capability)) {
      const row = manifest[capability];
      const ready = Boolean(row && row.provider === provider && typeof row.documentRef === 'string' && row.documentRef.length >= 8 && Number.isFinite(Date.parse(row.validUntil)) && Date.parse(row.validUntil) > Date.now() && row.externalDisplay === true && Array.isArray(row.markets) && row.markets.includes(capability === 'calendar' ? 'global' : capability === 'fx' ? 'FX' : 'US'));
      return { ready, nonDisplay: ready && row.nonDisplay === true, ai: ready && row.aiProcessing === true, cacheSeconds: ready && Number.isInteger(row.cacheSeconds) ? Math.max(0, Math.min(row.cacheSeconds, 86400)) : 0, delayMinutes: ready && Number.isInteger(row.delayMinutes) && row.delayMinutes >= 0 ? row.delayMinutes : null, coverage: ready ? clean(row.coverage, 160) || ENGINE_DEFAULT_COVERAGE[capability] || null : null };
    }
    if (isNortivoEngineCapability(env, capability)) {
      const delayMinutes = engineDelayMinutes(env);
      return {
        ready: delayMinutes !== null,
        nonDisplay: delayMinutes !== null,
        ai: delayMinutes !== null,
        cacheSeconds: capability === 'market' ? 60 : 300,
        delayMinutes,
        coverage: ENGINE_DEFAULT_COVERAGE[capability] || null,
      };
    }
    return { ready: false, nonDisplay: false, ai: false, cacheSeconds: 0, delayMinutes: null, coverage: null };
  }
  const row = manifest?.[capability];
  const ready = Boolean(row && row.provider === provider && typeof row.documentRef === 'string' && row.documentRef.length >= 8 && Number.isFinite(Date.parse(row.validUntil)) && Date.parse(row.validUntil) > Date.now() && row.externalDisplay === true && Array.isArray(row.markets) && row.markets.includes(capability === 'calendar' ? 'global' : capability === 'fx' ? 'FX' : 'US'));
  return { ready, nonDisplay: ready && row.nonDisplay === true, ai: ready && row.aiProcessing === true, cacheSeconds: ready && Number.isInteger(row.cacheSeconds) ? Math.max(0, Math.min(row.cacheSeconds, 86400)) : 0, delayMinutes: ready && Number.isInteger(row.delayMinutes) && row.delayMinutes >= 0 ? row.delayMinutes : null, coverage: ready ? clean(row.coverage, 160) : null };
}

// Bind observations to the feed that actually supplied them. Persist only the
// digest, and leave unrelated permissions (news, FX, etc.) out of this scope.
export function providerEvidenceScope(env, provider, feature) {
  if (provider === 'openai' && env.OPENAI_API_KEY)
    return sha256(JSON.stringify(['openai', env.OPENAI_API_KEY, env.PRODUCT_OPENAI_MODEL || 'gpt-6-luna']));
  if (provider === 'openai' && typeof env.CF_AI_BINDING?.run === 'function')
    return sha256(JSON.stringify(['cloudflare-ai', env.CLOUDFLARE_AI_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast']));
  if (provider === 'email' && env.RESEND_API_KEY && (env.AUTH_FROM_EMAIL || env.SUPPORT_FROM_EMAIL))
    return sha256(JSON.stringify(['resend', env.RESEND_API_KEY, env.AUTH_FROM_EMAIL || env.SUPPORT_FROM_EMAIL]));
  if (provider === 'email' && typeof env.CF_EMAIL_BINDING?.send === 'function' && (env.AUTH_FROM_EMAIL || env.SUPPORT_FROM_EMAIL))
    return sha256(JSON.stringify(['cloudflare-email', env.AUTH_FROM_EMAIL || env.SUPPORT_FROM_EMAIL]));
  if (provider === 'alpaca' && env.APCA_API_KEY_ID && env.APCA_API_SECRET_KEY)
    return sha256(JSON.stringify(['owner-iex', env.APCA_API_KEY_ID, env.APCA_API_SECRET_KEY]));
  if (provider === NORTIVO_ENGINE_PROVIDER) {
    const capability = feature === 'fx' ? 'fx' : feature === 'news' ? 'news' : feature === 'calendar' ? 'calendar' : 'market';
    if (!isNortivoEngineCapability(env, capability)) return null;
    const manifest = parseRightsManifest(env);
    const terms = Object.hasOwn(manifest, capability) ? manifest[capability] : 'first-party-default';
    return sha256(JSON.stringify([
      NORTIVO_ENGINE_PROVIDER, capability, env.PRODUCT_DATA_ENGINE || '',
      env.NORTIVO_ENGINE_DELAY_MINUTES ?? '0', env.NORTIVO_ENGINE_UPSTREAM || 'auto',
      env.SEC_USER_AGENT ? sha256(env.SEC_USER_AGENT) : 'default-ua', terms,
    ]));
  }
  const [capability, key] = {
    twelve: [feature === 'fx' ? 'fx' : 'market', env.TWELVE_DATA_API_KEY],
    finnhub: [feature === 'analysts' ? 'analysts' : 'news', env.FINNHUB_API_KEY],
    stocktwits: ['crowd', env.STOCKTWITS_USERNAME && env.STOCKTWITS_PASSWORD &&
      [env.STOCKTWITS_USERNAME, env.STOCKTWITS_PASSWORD]],
    tradingeconomics: ['calendar', env.TRADING_ECONOMICS_API_KEY],
  }[provider] ?? [];
  if (!key) return null;
  let terms;
  try { terms = JSON.parse(env.PRODUCT_PROVIDER_RIGHTS_JSON || '{}')?.[capability]; } catch { return null; }
  return terms ? sha256(JSON.stringify([provider, key, terms, ...(capability === 'fx' ? ['fx'] : [])])) : null;
}

// Match the stock screen's publication rule, including early closes and the
// licensed delay. A new session's partial candle is never a published close.
export function publishedSession(at, delayMinutes) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(delayMinutes) || delayMinutes < 0) return null;
  const cutoff = at - (15 + delayMinutes) * 60000;
  if (!Number.isSafeInteger(cutoff) || !Number.isFinite(new Date(cutoff).getTime())) return null;
  const day = 86400000;
  for (let i = 0, midday = Math.floor(cutoff / day) * day + 16 * 3600000; i < 14; i++, midday -= day) {
    const session = usMarketSession(midday);
    if (!session.open && !session.nextOpen) break;
    if (session.open && Date.parse(session.closesAt) <= cutoff) return new Date(midday).toISOString().slice(0, 10);
  }
  return null;
}

export function dailyEvidence(bars, capturedAt, delayMinutes) {
  const published = publishedSession(capturedAt, delayMinutes);
  const index = published ? bars.findLastIndex(bar => (bar.sessionDate ?? bar.time.slice(0, 10)) === published) : -1;
  return { historyBars: bars.length, historyPublishedBars: index + 1, historyPublishedSession: index < 0 ? null : published };
}

export async function readJsonResponse(response, maxBytes = 2_000_000) {
  if (Number(response.headers.get('content-length')) > maxBytes) fail('PROVIDER_INVALID_DATA', 'The provider response exceeded its permitted size.', 502);
  let length = 0; const chunks = [];
  for await (const chunk of response.body || []) { length += chunk.byteLength; if (length > maxBytes) fail('PROVIDER_INVALID_DATA', 'The provider response exceeded its permitted size.', 502); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail('PROVIDER_INVALID_DATA', 'The provider returned an unreadable response.', 502); }
}

// The shared read registry contains only licensed data adapter requests.
// Owner IEX, brokerage, AI and account operations never enter it.
const activeReads = new WeakMap();
function pendingReads(store, fetcher) {
  if (!activeReads.has(store)) activeReads.set(store, new WeakMap());
  const transports = activeReads.get(store);
  if (!transports.has(fetcher)) transports.set(fetcher, new Map());
  return transports.get(fetcher);
}

function retryDeadline(value, receivedAt) {
  const text = value?.trim() || '';
  const until = /^\d+$/.test(text) ? receivedAt + Number(text) * 1000 : Date.parse(text);
  return Number.isSafeInteger(until) && until > receivedAt ? until : 0;
}

export function createProviderTransport({ env, fetcher = fetch, store, clock = Date.now, customerReads = false }) {
  async function meter(provider, units, quota) {
    const limit = Number(env[`PRODUCT_${provider.toUpperCase()}_CREDITS_PER_MINUTE`] || (provider === NORTIVO_ENGINE_PROVIDER ? 300 : provider === 'twelve' ? 55 : provider === 'tradingeconomics' ? 10 : 30));
    if (!Number.isInteger(limit) || limit < 1 || limit > 10000) fail('INTEGRATION_NOT_CONFIGURED', 'The shared provider credit limit is invalid.', 503);
    return updateRecord(store, 'provider_meter', provider, SYSTEM_OWNER, current => {
      // A read or a version conflict may span the boundary. Recompute on
      // every attempt and never rewind a newer bucket on another worker.
      const now = clock(), windowStart = Math.floor(now / 60000) * 60000;
      if (current?.windowStart > windowStart)
        fail('PROVIDER_BACKOFF', 'The shared provider clock is ahead. Try again shortly.', 503);
      // The commercial stock and FX adapters share one Twelve Data credential.
      // Check its upstream cooldown and reserve the next credit atomically,
      // including across separate processes and local minute boundaries.
      if (quota && current?.retryByKey?.[quota] > now)
        fail('PROVIDER_BACKOFF', 'The data service is recovering. Try again shortly.', 503);
      const count = (current?.windowStart === windowStart ? current.upstreamUnits : 0) + units;
      if (count > limit) {
        const error = new TerminalError('PROVIDER_RATE_LIMIT', 'The shared data allowance is busy. Try again shortly.', 429);
        error.retryAfter = Math.max(1, Math.ceil((windowStart + 60000 - now) / 1000));
        throw error;
      }
      return { ...current, upstreamUnits: count, upstreamRequests: (current?.windowStart === windowStart ? current.upstreamRequests || 0 : 0) + 1, totalUpstreamRequests: (current?.totalUpstreamRequests || 0) + 1, windowStart, updatedAt: now };
    });
  }
  async function health(capability, value) {
    return updateRecord(store, 'provider_health', capability, SYSTEM_OWNER, current => {
      // A concurrent successful read cannot shorten a provider-wide cooldown.
      if (current?.provider === value.provider && (capability === 'owner_market' || ['PROVIDER_RATE_LIMIT','PROVIDER_AUTHORIZATION'].includes(current.errorCode))
        && current.retryAt > clock() && current.retryAt > (value.retryAt ?? 0)) return current;
      // Storage completion order is independent of observation order. Keep
      // connectivity, quotes and daily history on separate clocks so that a
      // late history write can add evidence without undoing a newer outage.
      const same = current?.provider === value.provider;
      const older = same && (current.lastAttemptAt > value.lastAttemptAt ||
        current.lastAttemptAt === value.lastAttemptAt && current.reachable === false && value.reachable);
      const next = older ? { ...current }
        : { ...current, ...value, errorCode: value.errorCode ?? null, retryQuota: value.retryQuota ?? null };
      if (same) {
        for (const type of ['quote', 'history']) {
          const time = type + 'SuccessAt';
          if (value[time] == null) continue;
          // A late response can have an earlier exchange timestamp. Across
          // different listings, only break ties in the receipt clock.
          const olderQuote = type === 'quote' && current.quoteFreshness !== 'unverified'
            && current.quoteScope === value.quoteScope && current.quoteContract === value.quoteContract
            && (current[time] === value[time] || current.quoteInstrumentId && current.quoteInstrumentId === value.quoteInstrumentId)
            && current.quoteAsOf > value.quoteAsOf;
          const newest = current[time] > value[time] || olderQuote ? current : value;
          for (const key of Object.keys(newest)) if (key.startsWith(type)) next[key] = newest[key];
        }
      }
      // A successful history or catalog lookup can restore connectivity but
      // cannot attest to a working price feed after a provider outage.
      if (capability === 'market' && value.reachable === false)
        next.lastOutageAt = Math.max(current?.lastOutageAt ?? 0, value.lastAttemptAt);
      if (next.reachable && next.quoteFreshness) next.freshness = next.quoteFreshness;
      return next;
    });
  }
  async function request({ provider, capability, url, headers, rights, units = 1, ttl = 0, method = 'GET', body, normalize, maxBytes = 2_000_000, recordSuccess = true, isolateRead, contract, cacheDeadline, cacheWindow }) {
    if (!Number.isInteger(maxBytes) || maxBytes < 1000 || maxBytes > 16_000_000) fail('INTEGRATION_NOT_CONFIGURED', 'The provider response bound is invalid.', 503);
    if (!rights.ready) fail('COMMERCIAL_PERMISSION_REQUIRED', 'This data service awaits verified commercial permissions.', 503);
    const quota = provider === 'twelve' && env.TWELVE_DATA_API_KEY
      ? sha256('twelve:quota:' + env.TWELVE_DATA_API_KEY) : null;
    const read = method === 'GET' && body === undefined && recordSuccess && !rights.scope;
    const evidenceScope = ['market', 'news', 'calendar'].includes(capability) ? providerEvidenceScope(env, provider) : null;
    // Include authorization and output settings in the digest only. The URL and
    // headers can carry provider secrets and must never be persisted or logged.
    const requestDigest = read && sha256(JSON.stringify([
      provider, capability, String(url), headers, rights, ttl, maxBytes, units, ...(isolateRead ? [isolateRead] : []), ...(contract ? [contract] : []),
      env.TERMINAL_ORIGIN, env.PRODUCT_NEWS_EXCERPTS_APPROVED, env.PRODUCT_PROVIDER_RIGHTS_JSON,
      env[`PRODUCT_${provider.toUpperCase()}_CREDITS_PER_MINUTE`],
    ]));
    // A post-close caller cannot share either cached or in-flight data from
    // the prior interval. Local failures still back off across boundaries.
    const windowDigest = read && cacheWindow !== undefined ? sha256(JSON.stringify([requestDigest, cacheWindow])) : requestDigest;
    const pending = read && customerReads ? pendingReads(store, fetcher) : null;
    if (pending?.has(windowDigest)) return structuredClone(await pending.get(windowDigest));
    if (!pending || pending.size >= 128) return load();
    const work = load();
    pending.set(windowDigest, work);
    try { return await work; }
    finally { pending.delete(windowDigest); }

    async function load() {
      const seconds = read ? Math.min(ttl, rights.cacheSeconds) : 0;
      const cacheKey = seconds > 0 ? `slot:${windowDigest.slice(0, 2)}` : null;
      const cached = cacheKey ? await store.get('provider_cache', cacheKey) : null;
      // A fixed 256-slot collision-safe cache bounds storage over years of searches. Collisions only miss.
      if (cached?.value.requestDigest === windowDigest && cached.value.until > clock()) return { ...cached.value.result, cacheHit: true };
      const state = await store.get('provider_health', capability);
      const healthState = state?.value;
      const sameQuota = !healthState?.retryQuota || healthState.retryQuota === quota;
      if (healthState?.provider === provider && sameQuota && healthState.retryAt > clock()) fail('PROVIDER_BACKOFF', 'The data service is recovering. Try again shortly.', 503);
      const scoped = isolateRead && read;
      if (scoped && state?.value.readBackoff?.[requestDigest] > clock()) {
        fail('PROVIDER_READ_BACKOFF', 'This instrument request is recovering. Try again shortly.', 503);
      }
      // A reservation can also expire while its commit is in flight. Do not
      // send against the prior minute's credits, even when that write won.
      const reservation = await meter(provider, units, quota);
      if (Math.floor(clock() / 60000) * 60000 !== reservation.windowStart) {
        // No dispatch took place. Remove this attempt from the lifetime
        // counter without refunding any other worker's next-minute credits.
        await updateRecord(store, 'provider_meter', provider, SYSTEM_OWNER, current => {
          if (!current?.totalUpstreamRequests)
            fail('PROVIDER_BACKOFF', 'The provider credit window changed. Try again shortly.', 503);
          const next = { ...current, totalUpstreamRequests: current.totalUpstreamRequests - 1 };
          if (current.windowStart === reservation.windowStart) {
            next.upstreamUnits -= units;
            next.upstreamRequests--;
          }
          return next;
        });
        fail('PROVIDER_BACKOFF', 'The provider credit window changed. Try again shortly.', 503);
      }
      let retryAt = 0, responseReady = false;
      // A failing history endpoint can degrade to quote-only. A transport
      // outage on the quote endpoint must still mark the market feed down.
      let localFailure = isolateRead === 'endpoint';
      try {
        const response = await fetcher(url, { method, headers: { Accept: 'application/json', ...headers }, ...(body ? { body } : {}), signal: AbortSignal.timeout(10000), redirect: 'error' });
        if (!response.ok) {
          if ([400,404,422].includes(response.status)) localFailure = true;
          if (response.status === 429) retryAt = retryDeadline(response.headers?.get?.('retry-after'), clock());
          try { await response.body?.cancel?.(); } catch { /* Preserve the HTTP status. */ }
          fail(response.status === 429 ? 'PROVIDER_RATE_LIMIT' : response.status === 401 || response.status === 403 ? 'PROVIDER_AUTHORIZATION' : 'PROVIDER_UNAVAILABLE', 'The authenticated data request did not succeed.', response.status === 429 ? 429 : 503);
        }
        const payload = await readJsonResponse(response, maxBytes);
        const now = clock();
        if (payload?.status === 'error' || payload?.error) {
          // Some HTTP 200 responses carry the error code in the JSON envelope.
          const code = Number(payload.code ?? payload.error?.code);
          if (code === 429) {
            retryAt = retryDeadline(response.headers?.get?.('retry-after'), now);
            fail('PROVIDER_RATE_LIMIT', 'The provider rate limit was reached.', 429);
          }
          if (code === 401 || code === 403) fail('PROVIDER_AUTHORIZATION', 'The provider rejected the request.', 503);
          if ([400,404,422].includes(code)) localFailure = true;
          fail('PROVIDER_UNAVAILABLE', 'The provider did not supply usable data.', 503);
        }
        const result = await normalize(payload, now);
        responseReady = true;
        const feedEvidence = ['news', 'calendar'].includes(capability) ? { dataScope: evidenceScope, dataContract: contract ?? null } : {};
        const quoteEvidence = result.quote ? { quoteInstrumentId: result.quote.instrumentId, quoteSuccessAt: now, quoteAsOf: Date.parse(result.quote.asOf), quoteScope: evidenceScope, quoteContract: contract ?? null, quoteFreshness: result.quote.freshness } : {};
        const historyEvidence = result.historyType === 'adjusted_daily' && Array.isArray(result.bars) ? {
          historySuccessAt: now, historyScope: evidenceScope, historyContract: contract ?? null, historyInstrumentId: result.instrumentId,
          ...dailyEvidence(result.bars, Date.parse(result.barsFetchedAt), rights.delayMinutes),
        } : {};
        if (recordSuccess) await health(capability, { provider, reachable: true, lastSuccessAt: now, lastAttemptAt: now, failures: 0, retryAt: 0, ...feedEvidence, ...quoteEvidence, ...historyEvidence, freshness: result.quote?.freshness || result.freshness || (capability === 'market' ? state?.value.quoteFreshness || 'unavailable' : 'current') });
        if (seconds > 0 && Buffer.byteLength(JSON.stringify(result)) < 200000) {
          const until = Math.min(now + seconds * 1000, cacheDeadline?.(result, now) ?? Infinity);
          if (until > now) {
            const selected = await updateRecord(store, 'provider_cache', cacheKey, SYSTEM_OWNER, current => {
              // Independent workers can finish either the read or the write
              // out of order. Compare source times only within one request.
              if (current?.requestDigest === windowDigest && current.until > clock()) {
                const prior = current.result.quote ?? current.result, incoming = result.quote ?? result;
                if (prior.freshness !== 'unverified' && (Date.parse(prior.asOf) > Date.parse(incoming.asOf) ||
                    prior.asOf === incoming.asOf && Date.parse(prior.receivedAt) > Date.parse(incoming.receivedAt) ||
                    Date.parse(prior.barsFetchedAt) > Date.parse(incoming.barsFetchedAt))) return current;
              }
              return { requestDigest: windowDigest, result, until };
            });
            if (selected.result !== result) return { ...selected.result, cacheHit: true };
          }
        }
        return { ...result, cacheHit: false };
      } catch (error) {
        if (responseReady) fail('PROVIDER_STORAGE_UNAVAILABLE', 'The validated provider response could not be recorded.', 503);
        const now = clock(), failures = Math.min((state?.value.failures || 0) + 1, 8);
        retryAt = Math.max(retryAt, now + Math.min(300000, 1000 * 2 ** failures));
        const known = error instanceof TerminalError && error.code?.startsWith('PROVIDER_');
        if (known && error.status === 429) error.retryAfter = Math.ceil((retryAt - now) / 1000);
        const errorCode = known ? error.code : 'PROVIDER_UNAVAILABLE';
        const retryQuota = errorCode === 'PROVIDER_RATE_LIMIT' ? quota : null;
        if (retryQuota) {
          await updateRecord(store, 'provider_meter', provider, SYSTEM_OWNER, current => {
            // Retain active deadlines through key rotation. Only credential
            // digests are persisted. Concurrent failures cannot shorten a wait.
            const active = Object.entries(current?.retryByKey ?? {}).filter(([, until]) => until > now);
            const retryByKey = Object.fromEntries(active.slice(-31));
            retryByKey[retryQuota] = Math.max(current?.retryByKey?.[retryQuota] ?? 0, retryAt);
            return { ...current, retryByKey };
          });
        }
        if (scoped && (errorCode === 'PROVIDER_INVALID_DATA' || localFailure && errorCode === 'PROVIDER_UNAVAILABLE')) {
          // Keep the last 64 active request cooldowns in the existing health row.
          // A missing interval must neither block other symbols nor clear a 429.
          await updateRecord(store, 'provider_health', capability, SYSTEM_OWNER, current => {
            const active = Object.entries(current?.readBackoff || {}).filter(([,until]) => until > now);
            const readBackoff = Object.fromEntries(active.slice(-63));
            readBackoff[requestDigest] = Math.max(readBackoff[requestDigest] || 0, now + 5000);
            return { ...current, readBackoff };
          });
        } else {
          await health(capability, { provider, reachable: false, lastAttemptAt: now, failures, retryAt, errorCode, retryQuota, freshness: 'unavailable' });
        }
        if (known) throw error;
        fail('PROVIDER_UNAVAILABLE', 'The data service could not be reached. Retry later.', 503);
      }
    }
  }
  return { request, health };
}
