import crypto from 'node:crypto';
import { fail, sha256, commandDigest, header, equalToken, isLocalRuntime, isActiveWorkspaceSession, authorizeWorkspaceAdmin } from '../terminal/security.mjs';
import { change, owned, updateRecord, requestId, readJsonResponse, clean, SYSTEM_OWNER, listAllRecords } from './providers-core.mjs';
import { liveRelease, requireLiveRelease } from './broker-release.mjs';
import { brokerVenue } from './providers-data.mjs';
import { requireEntitlement } from './entitlements.mjs';
import { requireStepUp } from './mfa.mjs';
import { DIRECT_BROKERS, isDirectAdapter, publicDirectConnection } from './broker-hub.mjs';

export const BROKER_MANAGEMENT_URL = 'https://app.alpaca.markets/';
export const brokerOAuthCookieName = env => isLocalRuntime(env) ? 'nortivo_broker_oauth_local' : '__Host-nortivo_broker_oauth';
export function brokerOAuthCookie(value, env, clear = false) { return `${brokerOAuthCookieName(env)}=${value}; Path=/; HttpOnly; ${isLocalRuntime(env) ? '' : 'Secure; '}SameSite=Lax; Max-Age=${clear ? 0 : 600}`; }
function oauthNonce(ctx) {
  const cookies = header(ctx.event || { headers: ctx.requestHeaders || {} }, 'cookie').split(';').map(x => x.trim()).filter(x => x.startsWith(`${brokerOAuthCookieName(ctx.env)}=`));
  const value = cookies.length === 1 ? cookies[0].slice(brokerOAuthCookieName(ctx.env).length + 1) : '';
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : '';
}
async function activeOAuthActor(ctx, sessionHash, ownerId, operatorBootstrap = false) {
  if (!/^[a-f0-9]{64}$/.test(sessionHash || '') || !ctx.legacyStore?.getSession) fail('BROKER_OAUTH_SESSION_REQUIRED', 'Sign in again and restart the broker connection.', 403);
  const now = ctx.clock?.() ?? ctx.now;
  const actor = await ctx.legacyStore.getSession(sessionHash, now);
  if (!isActiveWorkspaceSession(actor, now) || actor.kind !== 'user' || actor.id !== ownerId) fail('BROKER_OAUTH_SESSION_REQUIRED', 'The original sign-in expired or was revoked. Sign in and restart the broker connection.', 403);
  const account = await owned(ctx.store, 'accounts', ownerId, ownerId);
  if (account.value.disabled) fail('BROKER_OAUTH_SESSION_REQUIRED', 'This account is unavailable.', 403);
  if (operatorBootstrap) await authorizeWorkspaceAdmin(actor, ctx.env, ctx.store, sessionHash, now);
  else {
    requireEntitlement(account.value, 'broker.connect', now);
    await requireStepUp({ store: ctx.store, user: actor, sessionHash, now }, 'broker');
  }
  return actor;
}
function brokerReturnPath(ctx, state, status) {
  const path = state.returnPath;
  let allowed = false;
  try { allowed = /^\/(?:en|nb)\/terminal\/\?broker=connected$/.test(path || '') && new URL(state.redirectUri).origin === ctx.origin; } catch { /* reject invalid stored destinations */ }
  if (!allowed) fail('BROKER_OAUTH_INVALID', 'The broker return destination could not be verified.', 400);
  return path.replace('broker=connected', `broker=${status}`);
}
function brokerCallbackRedirect(ctx, path) {
  const clear = brokerOAuthCookie('', ctx.env, true); ctx.setOAuthCookie?.(clear);
  return { statusCode: 303, headers: { Location: path, 'Set-Cookie': clear, 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' }, body: '' };
}
function key(env) { const value = env.PRODUCT_BROKER_TOKEN_KEY || ''; if (!/^[A-Za-z0-9+/]{43}=$/.test(value) || Buffer.from(value, 'base64').length !== 32) fail('BROKER_NOT_CONFIGURED', 'Broker token encryption is not configured.', 503); return Buffer.from(value, 'base64'); }
export function encryptBrokerToken(raw, ownerId, connectionId, env, mode = 'paper') {
  const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key(env), iv); cipher.setAAD(Buffer.from(`${ownerId}:${connectionId}:${mode}:v1`));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(raw), 'utf8'), cipher.final()]);
  return { version: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') };
}
export function decryptBrokerToken(value, ownerId, connectionId, env, mode = 'paper') {
  try { const decipher = crypto.createDecipheriv('aes-256-gcm', key(env), Buffer.from(value.iv, 'base64')); decipher.setAAD(Buffer.from(`${ownerId}:${connectionId}:${mode}:v1`)); decipher.setAuthTag(Buffer.from(value.tag, 'base64')); return JSON.parse(Buffer.concat([decipher.update(Buffer.from(value.ciphertext, 'base64')), decipher.final()]).toString('utf8')); }
  catch { fail('BROKER_AUTHORIZATION_REQUIRED', 'Broker access needs to be connected again.', 403); }
}
export function brokerConfigured(env) { return Boolean(env.ALPACA_OAUTH_CLIENT_ID && env.ALPACA_OAUTH_CLIENT_SECRET && env.ALPACA_OAUTH_REDIRECT_URI && env.PRODUCT_BROKER_TOKEN_KEY); }
export function brokerPaperApproved(env) { return env.PRODUCT_ALPACA_PAPER_COMMERCIAL_APPROVAL === 'true' && typeof env.PRODUCT_ALPACA_APPROVAL_REFERENCE === 'string' && env.PRODUCT_ALPACA_APPROVAL_REFERENCE.length >= 8; }
export function publicConnection(value) {
  if (isDirectAdapter(value?.adapter)) return publicDirectConnection(value);
  return { id: value.id, provider: 'Alpaca', adapter: 'alpaca_oauth', mode: value.mode, canTrade: true, assetClasses: ['stocks', 'etfs'], accountLabel: value.accountLabel, status: value.status, authorized: value.status === 'connected', connectedAt: value.connectedAt, lastSyncAt: value.lastSyncAt || null, automationEnabled: value.automationEnabled === true, automationRevision: value.automationRevision ?? 0, risk: value.risk || null, positions: value.positions || [], balances: value.balances || null, orders: value.orders || [], stoppedReason: value.stoppedReason || null, manageUrl: BROKER_MANAGEMENT_URL };
}
export function publicBrokerPosition(position, mode) {
  const venue = brokerVenue(position.exchange), identified = venue && /^[A-Z][A-Z0-9.-]{0,14}$/.test(position.symbol || '') && (!position.asset_class || position.asset_class === 'us_equity');
  return { symbol: position.symbol, assetId: position.asset_id, instrumentId: identified ? `${venue}:${position.symbol}:USD` : null, venue: identified ? venue : null, quantity: position.qty, marketValue: position.market_value, averageEntryPrice: position.avg_entry_price, currency: 'USD', source: `Alpaca ${mode}`, origin: 'broker_synchronized' };
}
async function recordBrokerHealth(ctx, mode) {
  // A paper sync proves reachability only. Keep the separate live check and
  // its original deadline for this application, even if paper traffic is busy.
  try {
    const at = ctx.clock?.() ?? ctx.now;
    const appClientId = ctx.env.ALPACA_OAUTH_CLIENT_ID;
    await updateRecord(ctx.store, 'provider_health', 'broker', SYSTEM_OWNER, previous => {
      const current = previous?.appClientId === appClientId ? previous : null;
      const verifiedLive = current?.verifiedMode === 'live' ? current.lastSuccessAt : current?.lastLiveSuccessAt;
      const lastLiveSuccessAt = mode === 'live' ? at : verifiedLive ?? null;
      if (current?.lastSuccessAt > at) return current;
      return { provider:'Alpaca', appClientId, reachable:true, lastSuccessAt:at, verifiedMode:mode, lastLiveSuccessAt };
    });
  } catch { /* A failed status write cannot undo a committed broker link or refresh. */ }
}

export async function getBrokerStatus(ctx) {
  const rows = await listAllRecords(ctx.store, 'broker_connections', { ownerId: ctx.user.id, prefix: `${ctx.user.id}:` });
  const release = await liveRelease(ctx);
  return { connections: rows.map(row => publicConnection(row.value)), supportedBrokers: DIRECT_BROKERS, liveReleaseEnabled: release.enabled, ...(release.enabled ? { liveReleaseExpiresAt: release.expiresAt } : {}), supportedModes: release.enabled ? ['paper', 'live'] : ['paper'], eligibility: 'Connect 62 official global broker APIs & open-finance bridges — including 32 Stock/ETF/Wealth APIs & bridges (Trading 212, IBKR Live Web API, eToro, Webull, Charles Schwab, E*TRADE, TradeStation, Alpaca, tastytrade, Tradier, Public.com, Saxo Bank, Capital.com, Lime Trading, Longbridge, KIS Korea/US, Questrade, Zerodha, Upstox, Dhan, Angel One, FYERS, Kalshi, SnapTrade, Plaid, Powens EU, Yodlee 17,000+, Flanks EU Private Banks, Salt Edge Nordics/EU, Vezgo, Wealthica, plus Nortivo Universal Broker Bridge to connect ANY custom broker), Futures/Prop/FX (Tradovate, TopstepX/ProjectX, DXtrade, MetaApi MT4/MT5 1,000+, OANDA, IG) and 23 Crypto & On-Chain platforms (incl. Firi Norway, Bitvavo EU, Deribit, Crypto.com, Bitfinex, Upbit, dYdX, Polymarket).', manageUrl: BROKER_MANAGEMENT_URL };
}
export async function connectBroker(ctx, body) {
  requestId(body.requestId); await ctx.requireFeature('broker.connect'); await ctx.requireStepUp('broker');
  const operatorBootstrap = ctx.brokerOperatorBootstrap === true;
  await activeOAuthActor(ctx, ctx.sessionHash, ctx.user.id, operatorBootstrap);
  if (typeof ctx.setOAuthCookie !== 'function') fail('BROKER_NOT_CONFIGURED', 'Broker browser authorization is not configured.', 503);
  if (!['paper', 'live'].includes(body.mode)) fail('INVALID_BROKER_MODE', 'Choose paper or live brokerage explicitly.', 400);
  if (body.mode === 'live') await requireLiveRelease(ctx);
  if (!brokerConfigured(ctx.env) || !brokerPaperApproved(ctx.env)) fail('BROKER_NOT_CONFIGURED', 'Broker connections await approved application configuration.', 503);
  key(ctx.env);
  const redirect = new URL(ctx.env.ALPACA_OAUTH_REDIRECT_URI);
  if (redirect.origin !== ctx.origin || redirect.pathname !== '/.netlify/functions/terminal' || redirect.searchParams.get('action') !== 'product-broker-callback') fail('BROKER_NOT_CONFIGURED', 'The registered broker return route does not match this website.', 503);
  const state = crypto.randomBytes(32).toString('base64url'), stateHash = sha256(state), nonce = crypto.randomBytes(32).toString('base64url'), connectionId = crypto.randomUUID();
  const locale = ctx.account?.locale === 'nb' ? 'nb' : 'en';
  const result = await ctx.store.transact([change('broker_states', stateHash, ctx.user.id, null, { ownerId: ctx.user.id, connectionId, mode: body.mode, redirectUri: redirect.href, returnPath: `/${locale}/terminal/?broker=connected`, sessionHash: ctx.sessionHash, bindingHash: sha256(nonce), operatorBootstrap, expiresAt: ctx.now + 600000, consumed: false }, ctx.now + 600000)]);
  if (result.status !== 'applied') fail('CONCURRENT_UPDATE', 'Broker connection could not start. Try again.', 409);
  ctx.setOAuthCookie(brokerOAuthCookie(nonce, ctx.env));
  const url = new URL('https://app.alpaca.markets/oauth/authorize');
  Object.entries({ response_type: 'code', client_id: ctx.env.ALPACA_OAUTH_CLIENT_ID, redirect_uri: redirect.href, state, scope: 'trading', env: body.mode }).forEach(([name, value]) => url.searchParams.set(name, value));
  return { authorizationUrl: url.href, mode: body.mode, scopes: ['trading'], expiresAt: ctx.now + 600000 };
}

export function createBrokerClient(env, fetcher = fetch) {
  return async function request(connection, route, options = {}) {
    if (!['paper', 'live'].includes(connection.mode)) fail('INVALID_BROKER_MODE', 'The broker account mode is invalid.', 403);
    // Live risk-increasing POST requires independently verified evidence each time. Read/cancel safety survives release suspension.
    let approval;
    if (connection.mode === 'live' && options.method === 'POST' && !options.verifiedRiskReduction) {
      if (!options.releaseContext) fail('LIVE_RELEASE_BLOCKED', 'Live submission requires the verified release context.', 403);
      approval = await requireLiveRelease(options.releaseContext, connection, { automation: options.automated === true });
    }
    const token = options.rawToken || decryptBrokerToken(connection.token, connection.ownerId, connection.id, env, connection.mode);
    if (token.expiresAt && token.expiresAt <= Date.now()) fail('BROKER_AUTHORIZATION_REQUIRED', 'Broker authorization expired. Connect again.', 403);
    // Live approval may have waited on storage. Run the final order checks
    // after that wait, outside the ambiguous transport error handler.
    if (options.beforeSend) await options.beforeSend();
    // A slow final account/lease read can outlive the earlier evidence.
    // No transport was attempted when either deadline fails here.
    if (approval) {
      const now = options.releaseContext.clock?.() ?? Date.now();
      if (!Number.isSafeInteger(now) || now >= approval.expiresAt)
        fail('LIVE_RELEASE_BLOCKED', 'The approved live transmission window expired during confirmation.', 403);
    }
    if (token.expiresAt && token.expiresAt <= Date.now()) fail('BROKER_AUTHORIZATION_REQUIRED', 'Broker authorization expired. Connect again.', 403);
    options.onTransmit?.();
    let response;
    try { response = await fetcher(`${connection.mode === 'paper' ? 'https://paper-api.alpaca.markets' : 'https://api.alpaca.markets'}/v2/${route}`, { method: options.method || 'GET', headers: { Authorization: `Bearer ${token.accessToken}`, Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}) }, ...(options.body ? { body: JSON.stringify(options.body) } : {}), signal: AbortSignal.timeout(10000), redirect: 'error' }); }
    catch { fail(options.method === 'POST' ? 'BROKER_OUTCOME_UNKNOWN' : 'BROKER_UNAVAILABLE', 'The broker did not confirm this request. Manage your account directly if needed.', 503); }
    if (response.status === 404 && options.allowMissing) return null;
    if (response.status === 401 || response.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'The broker rejected authorization. Connect again or manage the account directly.', 403);
    if (!response.ok) fail(response.status === 422 ? 'BROKER_ORDER_REJECTED' : options.method === 'POST' && response.status >= 500 ? 'BROKER_OUTCOME_UNKNOWN' : 'BROKER_UNAVAILABLE', 'The broker did not accept this request.', response.status === 422 ? 422 : 503);
    if (response.status === 204) return { accepted: true };
    try { return await readJsonResponse(response); }
    catch { fail(options.method === 'POST' ? 'BROKER_OUTCOME_UNKNOWN' : 'BROKER_UNAVAILABLE', 'The broker response could not be read.', 502); }
  };
}
export async function handleBrokerCallback(ctx, params) {
  const denied = params.error === 'access_denied';
  if (!/^[A-Za-z0-9_-]{43}$/.test(params.state || '') || !denied && (typeof params.code !== 'string' || !params.code || params.code.length > 500)) fail('BROKER_OAUTH_INVALID', 'Broker authorization could not be verified. Start again.', 400);
  const hash = sha256(params.state), row = await ctx.store.get('broker_states', hash);
  if (!row || row.value.ownerId !== row.ownerId || row.value.consumed || row.value.expiresAt <= ctx.now || !['paper', 'live'].includes(row.value.mode)) fail('BROKER_OAUTH_INVALID', 'This broker authorization is expired or already used.', 400);
  const nonce = oauthNonce(ctx);
  if (!nonce || !equalToken(sha256(nonce), row.value.bindingHash)) fail('BROKER_OAUTH_BROWSER_MISMATCH', 'Return to the browser that started this broker connection and try again.', 403);
  await activeOAuthActor(ctx, row.value.sessionHash, row.ownerId, row.value.operatorBootstrap === true);
  const returnPath = brokerReturnPath(ctx, row.value, denied ? 'cancelled' : 'connected');
  const consume = await ctx.store.transact([change('broker_states', hash, row.ownerId, row, { ...row.value, consumed: true, consumedAt: ctx.now }, row.value.expiresAt)]);
  if (consume.status !== 'applied') fail('BROKER_OAUTH_INVALID', 'This broker authorization was already used.', 409);
  if (denied) return brokerCallbackRedirect(ctx, returnPath);
  try {
  if (row.value.mode === 'live') await requireLiveRelease(ctx);
  if (!brokerConfigured(ctx.env) || !brokerPaperApproved(ctx.env)) fail('BROKER_NOT_CONFIGURED', 'Broker application configuration is unavailable.', 503);
  let response, data;
  try {
    response = await (ctx.fetcher || fetch)('https://api.alpaca.markets/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code: params.code, client_id: ctx.env.ALPACA_OAUTH_CLIENT_ID, client_secret: ctx.env.ALPACA_OAUTH_CLIENT_SECRET, redirect_uri: row.value.redirectUri }).toString(), signal: AbortSignal.timeout(10000), redirect: 'error' });
    if (!response.ok) throw new Error(); data = await readJsonResponse(response, 10000);
  } catch { fail('BROKER_OAUTH_EXCHANGE_FAILED', 'The broker did not complete authorization. Start again.', 503); }
  if (typeof data.access_token !== 'string' || data.access_token.length > 4000 || !String(data.scope || '').split(' ').includes('trading') || String(data.scope).split(' ').some(x => !['trading', ''].includes(x))) fail('BROKER_OAUTH_SCOPES', 'The broker returned an unexpected authorization scope.', 403);
  if (data.token_type && String(data.token_type).toLowerCase() !== 'bearer' || data.expires_in != null && (!Number.isSafeInteger(Number(data.expires_in)) || Number(data.expires_in) <= 0 || Number(data.expires_in) > 365 * 86400)) fail('BROKER_OAUTH_INVALID', 'The broker returned an unsupported token type or expiry.', 502);
  const tokenData = { accessToken: data.access_token, expiresAt: data.expires_in ? ctx.now + Number(data.expires_in) * 1000 : null };
  let value = { id: row.value.connectionId, ownerId: row.ownerId, mode: row.value.mode, status: 'connected', automationEnabled: false, token: encryptBrokerToken(tokenData, row.ownerId, row.value.connectionId, ctx.env, row.value.mode), connectedAt: ctx.now };
  const broker = createBrokerClient(ctx.env, ctx.fetcher), account = await broker(value, 'account');
  if (!/^[A-Za-z0-9-]{8,100}$/.test(account.id || '') || account.status !== 'ACTIVE') fail('BROKER_ACCOUNT_INELIGIBLE', 'This paper account is not active.', 403);
  await activeOAuthActor(ctx, row.value.sessionHash, row.ownerId, row.value.operatorBootstrap === true);
  value.accountId = account.id; value.accountLabel = `${value.mode === 'paper' ? 'Paper' : 'Live'} • ${clean(account.account_number, 24).slice(-6) || account.id.slice(-6)}`;
  const bindingKey = `binding:${value.mode}:${account.id}`, binding = await ctx.store.get('broker_connections', bindingKey);
  if (binding && binding.ownerId !== row.ownerId) fail('BROKER_ACCOUNT_ALREADY_BOUND', 'This brokerage account is already linked to another Nortivo account.', 409);
  const previous = binding ? await owned(ctx.store, 'broker_connections', `${row.ownerId}:${binding.value.connectionId}`, row.ownerId) : null;
  if (previous) value = { ...previous.value, ...value, id: previous.value.id, connectionRevision: (previous.value.connectionRevision ?? 0) + 1, token: encryptBrokerToken(tokenData, row.ownerId, previous.value.id, ctx.env, value.mode), liveConsent: null, syncRevision: null, automationEnabled: false, automationRevision: (previous.value.automationRevision ?? 0) + 1, stoppedReason: 'Reconnected. Review and authorize automation again; existing intents will reconcile against this same account.' };
  const result = await ctx.store.transact([change('broker_connections', `${row.ownerId}:${value.id}`, row.ownerId, previous, value), change('broker_connections', bindingKey, row.ownerId, binding, { ownerId: row.ownerId, connectionId: value.id, mode: value.mode })]);
  if (result.status !== 'applied') fail('BROKER_CONNECTION_CONFLICT', 'The brokerage account was updated concurrently. Start again.', 409);
  await recordBrokerHealth(ctx, value.mode);
  return brokerCallbackRedirect(ctx, returnPath);
  } catch {
    // Only a nonce/session-verified, consumed flow reaches here. No provider text or code
    // is reflected, and the browser immediately leaves the query-bearing callback URL.
    return brokerCallbackRedirect(ctx, returnPath.replace('broker=connected', 'broker=failed'));
  }
}
export async function syncBroker(ctx, connectionId) {
  const owner = ctx.user.id, key = `${owner}:${connectionId}`;
  const broker = createBrokerClient(ctx.env, ctx.fetcher);
  // Reserve an ordered revision before the concurrent reads. Two requests
  // can start within the same millisecond and finish in the opposite order.
  const connection = await updateRecord(ctx.store, 'broker_connections', key, owner, (current, row) => {
    if (!current) fail('NOT_FOUND', 'This broker connection is unavailable.', 404);
    if (current.status !== 'connected') fail('BROKER_AUTHORIZATION_REQUIRED', 'Connect this brokerage account again.', 403);
    if (current.lastSyncAt > ctx.now) fail('CONCURRENT_UPDATE', 'A newer account refresh has already completed.', 409);
    return { ...current, syncRevision: row.version + 1 };
  });
  function commitRefresh(fields) {
    return updateRecord(ctx.store, 'broker_connections', key, owner, current => {
      if (current?.status !== 'connected' || current.syncRevision !== connection.syncRevision ||
          current.accountId !== connection.accountId || current.mode !== connection.mode ||
          current.token?.iv !== connection.token?.iv)
        fail('CONCURRENT_UPDATE', 'A newer broker connection or account refresh superseded this request.', 409);
      return { ...current, ...fields };
    });
  }
  try {
    const [account, positions, orders] = await Promise.all([broker(connection, 'account'), broker(connection, 'positions'), broker(connection, 'orders?status=open&limit=500&nested=true')]);
    if (!account?.id || account.id !== connection.accountId || account.currency !== 'USD' || !Array.isArray(positions) || !Array.isArray(orders)) fail('BROKER_ACCOUNT_MISMATCH', 'The broker account and USD currency could not be verified.', 403);
    if (positions.some(p => !p || typeof p.symbol !== 'string' || !p.symbol.trim()) ||
        orders.some(o => !o || typeof o !== 'object' || (o.legs != null && (!Array.isArray(o.legs) || o.legs.some(leg => !leg || typeof leg !== 'object')))))
      fail('BROKER_SNAPSHOT_INVALID', 'The broker returned incomplete position or order details.', 502);
    if (orders.length >= 500) fail('BROKER_ORDER_SNAPSHOT_INCOMPLETE', 'The broker returned the maximum open-order page. A complete account snapshot is unavailable; manage the account directly at Alpaca.', 409);
    const value = await commitRefresh({
      lastSyncAt: ctx.now, accountStatus: account.status, tradingBlocked: account.trading_blocked || account.account_blocked,
      balances: { currency: account.currency, cash: account.cash, equity: account.equity,
        buyingPower: account.buying_power, lastEquity: account.last_equity },
      positions: positions.map(p => publicBrokerPosition(p, connection.mode)),
      orders: orders.map(o => ({
        id: o.id, clientOrderId: o.client_order_id, symbol: o.symbol, side: o.side, quantity: o.qty,
        filledQuantity: o.filled_qty, status: o.status, orderClass: o.order_class, type: o.type,
        updatedAt: o.updated_at, legs: (o.legs || []).map(x => ({
          id: x.id, symbol: x.symbol, side: x.side, type: x.type, status: x.status,
        })),
      })),
    });
    await recordBrokerHealth(ctx, value.mode);
    return publicConnection(value);
  } catch (error) {
    if (error.code === 'BROKER_AUTHORIZATION_REQUIRED') {
      await commitRefresh({ status: 'authorization_required', automationEnabled: false,
        stoppedReason: 'Broker authorization was revoked or expired.' });
    }
    throw error;
  }
}
export async function brokerControl(ctx, action, body) {
  requestId(body.requestId);
  const key = `${ctx.user.id}:${body.connectionId}`, row = await owned(ctx.store, 'broker_connections', key, ctx.user.id);
  if (action !== 'product-broker-stop' && !isDirectAdapter(row.value.adapter)) await ctx.requireStepUp('broker');
  if (action === 'product-broker-stop' || action === 'product-broker-disconnect') {
    const disconnect = action === 'product-broker-disconnect';
    const receiptKey = ctx.user.id + ':' + action + ':' + body.requestId;
    const digest = commandDigest({ action, connectionId: body.connectionId });
    // A delayed retry must not undo a later grant, even if two tabs made
    // the original request concurrently. Never retain a token in a receipt.
    for (let attempt = 0; attempt < 8; attempt++) {
      const receipt = await ctx.store.get('receipts', receiptKey);
      if (receipt) {
        if (receipt.ownerId !== ctx.user.id || receipt.value.digest !== digest)
          fail('IDEMPOTENCY_CONFLICT', 'This request ID belongs to another broker action.', 409);
        const latest = await owned(ctx.store, 'broker_connections', key, ctx.user.id);
        return { connection: publicConnection(latest.value), replayed: true, existingOrders: 'preserved', manageUrl: BROKER_MANAGEMENT_URL };
      }
      const current = attempt ? await owned(ctx.store, 'broker_connections', key, ctx.user.id) : row;
      const value = { ...current.value, automationEnabled: false, automationRevision: (current.value.automationRevision ?? 0) + 1,
        ...(disconnect ? { status: 'disconnected', token: null, disconnectedAt: ctx.now, connectionRevision: (current.value.connectionRevision ?? 0) + 1,
          stoppedReason: 'Disconnected. Existing broker orders remain at the broker.' }
        : { stoppedAt: ctx.now, stoppedReason: 'Stopped by account owner. Existing broker orders, including protective stops, remain active.' }) };
      if ((await ctx.store.transact([
        change('broker_connections', key, ctx.user.id, current, value, current.expiresAt),
        change('receipts', receiptKey, ctx.user.id, null, { digest, recordedAt: ctx.now }),
      ])).status !== 'applied') continue;
      return { connection: publicConnection(value), manageUrl: BROKER_MANAGEMENT_URL,
        ...(disconnect ? { revokeAtBroker: BROKER_MANAGEMENT_URL, message: 'Stored access was erased. Revoke the application in Alpaca to revoke the grant. Existing orders remain at the broker.' }
          : { existingOrders: 'preserved' }) };
    }
    fail('CONCURRENT_UPDATE', 'The broker account is busy. Retry with the same request ID.', 409);
  }
  if (action === 'product-broker-consent') {
    await ctx.requireFeature(body.automationEnabled === true ? 'automation.run' : 'broker.connect'); await ctx.requireStepUp('execution');
    const receiptKey = `${ctx.user.id}:broker-consent:${body.requestId}`;
    const digest = commandDigest(body);
    // A retry acknowledges the original decision. Read the account again so
    // a later Stop or replacement approval is reflected in the response.
    async function replayConsent() {
      const receipt = await ctx.store.get('receipts', receiptKey);
      if (!receipt) return null;
      if (receipt.ownerId !== ctx.user.id || receipt.value.digest !== digest)
        fail('IDEMPOTENCY_CONFLICT', 'This request ID already belongs to another approval.', 409);
      const current = await owned(ctx.store, 'broker_connections', key, ctx.user.id);
      return { connection: publicConnection(current.value), mode: current.value.mode, replayed: true };
    }
    const replay = await replayConsent();
    if (replay) return replay;
    // Older stored approvals have a request ID but no durable receipt.
    if (row.value.consent?.requestId === body.requestId ||
        (body.expectedAutomationRevision !== undefined && body.expectedAutomationRevision !== (row.value.automationRevision ?? 0)))
      fail('CONSENT_CONFLICT', 'The account changed. Review the current settings and confirm again.', 409);
    const r = body.risk;
    if (!r || !['maxOrderNotional', 'maxPositionNotional', 'maxDailyLoss'].every(k => /^\d{1,7}(?:\.\d{1,2})?$/.test(String(r[k])) && Number(r[k]) > 0) || !Number.isInteger(r.maxOrdersPerDay) || r.maxOrdersPerDay < 1 || r.maxOrdersPerDay > 100) fail('INVALID_RISK_LIMITS', 'Set positive position, order, daily-loss and frequency limits.', 400);
    if (body.automationEnabled === true && (!Number.isSafeInteger(body.strategyVersion) || body.strategyVersion < 1)) {
      fail('STRATEGY_VERSION_REQUIRED', 'Select and review a strategy version before enabling automation.', 400);
    }
    const strategy = body.automationEnabled === true ? await owned(ctx.store, 'strategies', `${ctx.user.id}:${body.strategyId}`, ctx.user.id) : null;
    if (strategy && strategy.value.version !== body.strategyVersion) {
      fail('STRATEGY_VERSION_CHANGED', 'The strategy changed. Review its latest version before enabling automation.', 409);
    }
    if (strategy && (strategy.value.enabled !== true || strategy.value.mode !== row.value.mode || strategy.value.connectionId !== body.connectionId)) fail('STRATEGY_NOT_READY', 'Choose a saved, enabled strategy for this account and mode.', 400);
    if (row.value.status !== 'connected') fail('BROKER_AUTHORIZATION_REQUIRED', 'Connect the paper account first.', 403);
    const liveConsent = row.value.mode === 'live' ? { acceptedAt: ctx.now, accountId: row.value.accountId, requestId: body.requestId } : null;
    if (row.value.mode === 'live') {
      if (body.liveConsentConfirmed !== true) fail('LIVE_CONSENT_REQUIRED', 'Confirm that this enables transmission to the selected real-money brokerage account.', 400);
      await requireLiveRelease(ctx, { ...row.value, liveConsent }, { automation: body.automationEnabled === true });
    }
    const value = {
      ...row.value, risk: r, automationEnabled: body.automationEnabled === true,
      automationRevision: (row.value.automationRevision ?? 0) + 1,
      strategyId: strategy?.value.id || null, strategyVersion: strategy?.value.version || null, liveConsent,
      consent: { acceptedAt: ctx.now, requestId: body.requestId, digest },
      stoppedReason: null,
    };
    const changes = [
      change('broker_connections', key, ctx.user.id, row, value, row.expiresAt),
      change('receipts', receiptKey, ctx.user.id, null, { digest, recordedAt: ctx.now }),
    ];
    // Fence both reviewed versions and the request receipt in one transaction.
    if (strategy) changes.push(change('strategies', strategy.key, ctx.user.id, strategy, strategy.value, strategy.expiresAt));
    if ((await ctx.store.transact(changes)).status !== 'applied') {
      const concurrent = await replayConsent();
      if (concurrent) return concurrent;
      fail('CONSENT_CONFLICT', 'The account or strategy changed. Review both before enabling automation.', 409);
    }
    return { connection: publicConnection(value), mode: row.value.mode };
  }
  fail('UNKNOWN_ACTION', 'This broker action is unavailable.', 404);
}
