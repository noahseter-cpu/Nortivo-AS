import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createLocalStore } from '../netlify/terminal/store-local.mjs';
import { commandDigest } from '../netlify/terminal/security.mjs';
import { createDataProviders, normalizeCatalog, normalizeQuote, normalizeEconomicCalendar, normalizeCandles } from '../netlify/product/providers-data.mjs';
import { createProviderTransport, rightsFor, SYSTEM_OWNER, change, listAllRecords, DEFAULT_WATCHLIST } from '../netlify/product/providers-core.mjs';
import { getIntegrationReadiness, handleIntegrations } from '../netlify/product/providers.mjs';
import { reserveAi, settleAi, getAiUsage, explainAi, buildAiEvidence } from '../netlify/product/ai.mjs';
import { createOwnerGrant } from '../netlify/product/owner.mjs';
import { encryptBrokerToken, decryptBrokerToken, createBrokerClient, connectBroker, handleBrokerCallback, brokerControl, syncBroker, brokerOAuthCookieName } from '../netlify/product/broker.mjs';
import { approvalBytes, liveRelease } from '../netlify/product/broker-release.mjs';
import { acquireAccountLease, assertAccountLease, enqueueOrder, mergeBrokerOrder, validateRisk, processOrder, reconcileIntent } from '../netlify/product/execution.mjs';
import { backtestStrategy, signals } from '../netlify/product/execution-strategy.mjs';
import { runAccountTick, createDurableWorker } from '../netlify/product/worker.mjs';
import { createPortfolio, applyPortfolioCommand } from '../netlify/product/portfolio.mjs';

// All upstream responses in this file are explicit fixtures. These tests do not establish provider connectivity.
const USER = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222';
const NOW = Date.now(), ORIGIN = 'https://nortivo.test';
const approved = (provider, markets = ['US']) => ({ provider, documentRef: 'fixture-approved-contract', validUntil: '2099-01-01T00:00:00Z', externalDisplay: true, markets, cacheSeconds: 300, nonDisplay: true, aiProcessing: true, delayMinutes: 0, coverage: 'Fixture US subset' });
const ENV = { TWELVE_DATA_API_KEY: 'fixture-not-a-key', FINNHUB_API_KEY: 'fixture-not-a-key', TRADING_ECONOMICS_API_KEY: 'fixture-not-a-key', PRODUCT_PROVIDER_RIGHTS_JSON: JSON.stringify({ market: approved('twelve'), news: approved('finnhub'), calendar: approved('tradingeconomics', ['global']), fx: approved('twelve', ['FX']) }), PRODUCT_BROKER_TOKEN_KEY: Buffer.alloc(32, 9).toString('base64'), ALPACA_OAUTH_CLIENT_ID: 'fixture-client', ALPACA_OAUTH_CLIENT_SECRET: 'fixture-not-secret', ALPACA_OAUTH_REDIRECT_URI: `${ORIGIN}/.netlify/functions/terminal?action=product-broker-callback`, PRODUCT_ALPACA_PAPER_COMMERCIAL_APPROVAL: 'true', PRODUCT_ALPACA_APPROVAL_REFERENCE: 'fixture-paper-approval', OPENAI_API_KEY: 'fixture-not-an-api-key' };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
async function fixture(t, env = ENV) {
  const legacy = await createLocalStore(':memory:'); t.after(() => legacy.close());
  const sessionHash = crypto.randomBytes(32).toString('hex'), user = { id: USER, kind: 'user', created_at: NOW };
  await legacy.createUser(user, {}); await legacy.createSession({ token_hash: sessionHash, user_id: USER, created_at: NOW, expires_at: NOW + 86400000 });
  const ctx = { store: legacy.product, legacyStore: legacy, sessionHash, user, account: { emailVerified: true, billing: { tier: 'pro', paidUntil: NOW + 86400000 } }, env, now: NOW, origin: ORIGIN, event: { headers: {} }, requireFeature: async () => {}, requireStepUp: async () => {}, fetcher: async () => { throw new Error('Unexpected fixture network request'); } };
  ctx.setOAuthCookie = value => { ctx.oauthCookie = value; ctx.event.headers.cookie = value.split(';')[0]; };
  await ctx.store.transact([change('accounts', USER, USER, null, ctx.account), change('mfa', USER, USER, null, { enabled:true }), change('mfa_sessions', sessionHash, USER, null, { scope:'security', verifiedAt:NOW, validUntil:NOW+600000 })]);
  return ctx;
}
async function put(ctx, ns, key, value, ownerId = USER) { const row = await ctx.store.get(ns, key); const result = await ctx.store.transact([change(ns, key, ownerId, row, value)]); assert.equal(result.status, 'applied'); }
function connection(ctx, mode = 'paper') { const c = { id: 'conn-test', ownerId: USER, accountId: 'account-12345', accountLabel: 'Fixture account', mode, status: 'connected', automationEnabled: true, strategyVersion: 1, risk: { maxOrderNotional: '1000', maxPositionNotional: '5000', maxDailyLoss: '500', maxOrdersPerDay: 10 } }; c.token = encryptBrokerToken({ accessToken: 'fixture-token' }, USER, c.id, ctx.env, mode); return c; }
function intent() { return { id: 'test-order-001', clientOrderId: 'ntv-fixture-001', connectionId: 'conn-test', accountId: 'account-12345', instrumentId: 'XNAS:AAPL:USD', symbol: 'AAPL', venue: 'XNAS', mode: 'paper', side: 'buy', quantity: '2', type: 'market', status: 'pending', filledQuantity: '0', createdAt: NOW, expiresAt: NOW + 120000 }; }
const event = (status, filled = '0', timestamp = NOW) => ({ id: 'broker-order-123', client_order_id: 'ntv-fixture-001', symbol: 'AAPL', side: 'buy', qty: '2', filled_qty: filled, status, updated_at: new Date(timestamp).toISOString() });
function quote(time = NOW) { return { instrumentId: 'XNAS:AAPL:USD', price: '100', freshness: 'current', executionEligible: true, asOf: new Date(time).toISOString() }; }
function account() { return { id: 'account-12345', status: 'ACTIVE', buying_power: '10000', equity: '10000', last_equity: '10000', cash: '10000', currency: 'USD' }; }

test('credentials alone never authorize commercial display or claim a verified connection', async t => {
  const ctx = await fixture(t, { TWELVE_DATA_API_KEY: 'fixture' }); let calls = 0;
  const providers = createDataProviders(ctx.env, async () => { calls++; return json({}); }, ctx.store);
  await assert.rejects(providers.catalog({ q: 'AAPL' }), { code: 'COMMERCIAL_PERMISSION_REQUIRED' });
  assert.equal(calls, 0); const states = await getIntegrationReadiness(ctx);
  assert.equal(states.market.configured, true); assert.equal(states.market.permissionsReady, false); assert.equal(states.market.reachable, null);
});
test('instrument catalog filters unsupported currencies/assets and preserves venue disambiguation', () => {
  const data = { data: [{ symbol: 'ABC', instrument_name: 'One', country: 'United States', currency: 'USD', mic_code: 'XNAS', instrument_type: 'Common Stock' }, { symbol: 'ABC', instrument_name: 'Two', country: 'United States', currency: 'USD', mic_code: 'XNYS', instrument_type: 'ETF' }, { symbol: 'ABC', country: 'United States', currency: 'EUR', mic_code: 'XNAS', instrument_type: 'Common Stock' }] };
  assert.deepEqual(normalizeCatalog(data).map(x => x.id), ['XNAS:ABC:USD', 'XNYS:ABC:USD']);
});
test('quote freshness distinguishes delay, stale and market closed; exact venue is checked', () => {
  const openTime=Date.parse('2026-12-11T17:00:00Z');
  const p = { symbol: 'AAPL', currency: 'USD', mic_code: 'XNAS', close: '100.1234', timestamp: Math.floor(openTime / 1000), is_market_open: true }, i = { id: 'XNAS:AAPL:USD', symbol: 'AAPL', venue: 'XNAS' }, rights = { delayMinutes: 0, nonDisplay: true };
  assert.equal(normalizeQuote(p, i, { now: openTime, rights }).freshness, 'current');
  assert.equal(normalizeQuote({ ...p, timestamp: Math.floor((openTime - 300000) / 1000) }, i, { now: openTime, rights }).freshness, 'stale');
  assert.equal(normalizeQuote({ ...p, is_market_open: false }, i, { now: openTime, rights }).freshness, 'market_closed');
  assert.equal(normalizeQuote(p, i, { now: openTime, rights: { ...rights, delayMinutes: 15 } }).freshness, 'delayed');
  assert.throws(() => normalizeQuote({ ...p, mic_code: 'XNYS' }, i, { now: openTime, rights }), { code: 'PROVIDER_INVALID_DATA' });
});
test('cache hits spend no upstream credits; actual HTTP failures consume credits and enforce backoff', async t => {
  const ctx = await fixture(t); let calls = 0;
  const transport = createProviderTransport({ env: ctx.env, store: ctx.store, clock: () => NOW, fetcher: async () => { calls++; return json({ ok: true }); } });
  const options = { provider: 'twelve', capability: 'market', url: 'https://fixture.test/quote', rights: rightsFor(ctx.env, 'market', 'twelve'), ttl: 30, normalize: p => ({ success: p.ok }) };
  assert.equal((await transport.request(options)).cacheHit, false); assert.equal((await transport.request(options)).cacheHit, true); assert.equal(calls, 1);
  const meter = await ctx.store.list('provider_meter', { ownerId: SYSTEM_OWNER }); assert.equal(meter[0].value.upstreamUnits, 1);
  const failing = createProviderTransport({ env: ctx.env, store: ctx.store, clock: () => NOW, fetcher: async () => { calls++; return json({ error: 'private upstream text' }, 429); } });
  await assert.rejects(failing.request({ ...options, url: 'https://fixture.test/failure' }), { code: 'PROVIDER_RATE_LIMIT' });
  await assert.rejects(failing.request({ ...options, url: 'https://fixture.test/failure' }), { code: 'PROVIDER_BACKOFF' });
  assert.equal(calls, 2); assert.equal((await ctx.store.list('provider_meter', { ownerId: SYSTEM_OWNER }))[0].value.upstreamUnits, 2);
});
test('economic events preserve provider IDs/revisions/missing values and UTC precision across DST', () => {
  const rows = [{ CalendarId: '42', Date: '2026-10-25T01:30:00', Event: 'CPI', Country: 'Norway', Actual: '', Forecast: '2.5%', Previous: '2.4%', Revised: '2.3%', DateSpan: '1', Importance: 3, LastUpdate: '2026-10-25T02:00:00', URL: '/norway/inflation-cpi' }];
  const e = normalizeEconomicCalendar(rows)[0]; assert.equal(e.id, 'te:42'); assert.equal(e.time, '2026-10-25T01:30:00.000Z'); assert.equal(e.actual, null); assert.equal(e.consensus, '2.5%'); assert.equal(e.revised, '2.3%'); assert.equal(e.estimatedTime, true);
});
test('AI allowance reservations are atomic across tabs, requests are idempotent, settlement refunds unused tokens', async t => {
  const ctx = await fixture(t); const requests = await Promise.allSettled(Array.from({ length: 40 }, (_, i) => reserveAi(ctx, { requestId: `request-${i}`, digest: `digest-${i}`, inputBound: 100, outputBound: 100, tier: 'portfolio' })));
  assert.equal(requests.filter(x => x.status === 'fulfilled').length, 30); assert.equal((await getAiUsage(ctx, 'portfolio')).remainingRequests, 0);
  const replay = await reserveAi(ctx, { requestId: 'request-0', digest: 'digest-0', inputBound: 100, outputBound: 100, tier: 'portfolio' }); assert.equal(replay.replay, true);
  await assert.rejects(reserveAi(ctx, { requestId: 'request-0', digest: 'changed', inputBound: 100, outputBound: 100, tier: 'portfolio' }), { code: 'IDEMPOTENCY_CONFLICT' });
  await settleAi(ctx, 'request-0', { state: 'completed', inputTokens: 10, outputTokens: 20 }); assert.equal((await getAiUsage(ctx, 'portfolio')).remainingTokens, 150000 - 29 * 200 - 30);
});
test('AI unknown timeout remains charged and cannot trigger a duplicate provider call on same ID', async t => {
  const ctx = await fixture(t); let calls = 0; ctx.fetcher = async () => { calls++; throw new Error('fixture timeout'); };
  const body = { requestId: 'explanation-123', question: 'Explain diversification', kind: 'basic' };
  await assert.rejects(explainAi(ctx, body, {}), { code: 'AI_PROVIDER_UNAVAILABLE' }); await assert.rejects(explainAi(ctx, body, {}), { code: 'AI_REQUEST_FAILED' });
  assert.equal(calls, 1); assert.equal((await getAiUsage(ctx, 'pro')).remainingRequests, 199);
});
test('AI source IDs are server-authorized, credentials stay server-side, private account context is isolated', async t => {
  const ctx = await fixture(t); await put(ctx, 'portfolios', `${OTHER}:private`, { id: 'private', notes: 'private data' }, OTHER);
  await assert.rejects(explainAi(ctx, { requestId: 'private-attempt', question: 'Explain holdings', portfolioId: 'private' }, {}), { code: 'NOT_FOUND' });
  ctx.fetcher = async (url, options) => { assert.equal(url, 'https://api.openai.com/v1/responses'); const input = JSON.parse(options.body); assert.equal(input.store, false); assert.equal(input.tools, undefined); assert.match(input.instructions, /untrusted/); return json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ text: 'Diversification spreads exposure.', citations: ['invented'], uncertainty: '' }) }] }], usage: { input_tokens: 100, output_tokens: 20 } }); };
  await assert.rejects(explainAi(ctx, { requestId: 'bad-citation-123', question: 'Explain diversification' }, {}), { code: 'AI_INVALID_RESPONSE' });
});
test('advanced filing explanations cite the selected SEC report without any quote request', async t => {
  const ctx = await fixture(t, { OPENAI_API_KEY: 'fixture-not-an-api-key' });
  const features = [];
  ctx.requireFeature = async feature => features.push(feature);
  let modelCalls = 0;
  ctx.fetcher = async (url, options) => {
    modelCalls++;
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const { evidence } = JSON.parse(JSON.parse(options.body).input);
    assert.equal(evidence.sources.length, 1);
    assert.equal(evidence.sources[0].asOf, '2026-09-26');
    assert.match(evidence.sources[0].url, /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/320193\//);
    const [fact] = evidence.facts;
    assert.equal(fact.type, 'sec_filed_annual_facts');
    assert.equal(fact.filedAt, '2026-11-03');
    assert.equal(fact.metrics.length, 9);
    assert.equal(fact.metrics[0].value, 478_834_000_000);
    assert.equal(fact.metrics[0].unit, 'USD');
    assert.ok(evidence.limitations.some(text => text.includes('historical fiscal periods')));
    const answer = { text: 'Revenue for the period was 478.834 billion USD.', citations: ['filing'], uncertainty: 'See the fiscal dates.' };
    return json({
      status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(answer) }] }],
      usage: { input_tokens: 100, output_tokens: 50 },
    });
  };
  const body = { requestId: 'filing-request-001', kind: 'advanced', filingInstrumentId: 'XNAS:AAPL:USD', question: 'Explain annual revenue.' };
  const result = await explainAi(ctx, body, { quotes: () => assert.fail('Filings do not fetch quotes') });
  assert.deepEqual(features, ['ai.advanced']);
  assert.equal(result.canExecuteOrders, false);
  assert.equal(result.sources[0].basis, 'filed_snapshot');
  assert.equal(result.sources[0].id, 'filing');
  assert.equal((await explainAi(ctx, body, {})).replayed, true);
  await assert.rejects(explainAi(ctx, { ...body, filingInstrumentId: 'XNAS:NVDA:USD' }, {}), { code: 'IDEMPOTENCY_CONFLICT' });
  assert.equal(modelCalls, 1);
});
test('filing selection requires an advanced request and the exact supported listing', async t => {
  const ctx = await fixture(t);
  const body = { requestId: 'filing-request-002', kind: 'advanced', question: 'Explain the annual report.' };
  await assert.rejects(explainAi(ctx, { ...body, kind: 'basic', filingInstrumentId: 'XNAS:AAPL:USD' }, {}), { code: 'AI_FILING_REQUIRES_ADVANCED' });
  await assert.rejects(explainAi(ctx, { ...body, filingInstrumentId: null }, {}), { code: 'UNSUPPORTED_INSTRUMENT' });
  await assert.rejects(explainAi(ctx, { ...body, filingInstrumentId: 'XNAS:AAPL:NOK' }, {}), { code: 'UNSUPPORTED_INSTRUMENT' });
  for (const filingInstrumentId of ['XNYS:AAPL:USD', 'XNAS:GOOG:USD', 'XNAS:SPY:USD']) {
    await assert.rejects(explainAi(ctx, { ...body, filingInstrumentId }, {}), { code: 'AI_FILING_UNAVAILABLE' });
  }
  await assert.rejects(explainAi(ctx, { ...body, filingInstrumentId: 'XNAS:AAPL:USD', instrumentId: 'XNAS:AAPL:USD' }, {}), { code: 'AI_CONFLICTING_EVIDENCE' });
  assert.equal((await getAiUsage(ctx, 'pro')).remainingRequests, 200);
  const { facts, sources } = await buildAiEvidence(ctx, { ...body, filingInstrumentId: 'ARCX:SPY:USD' }, {});
  assert.equal(facts[0].form, 'N-30D');
  assert.equal(facts[0].metrics.length, 3);
  assert.equal(facts[0].metrics.find(metric => metric.tag === 'NetAssetValuePerUnit').unit, 'USD/unit');
  assert.equal(sources[0].filedAt, null);
});
test('AI keeps old request digests compatible and checks private IEX scope independently of quote rights', async t => {
  const ctx = await fixture(t), question = 'Explain diversification.';
  const requestId = 'old-request-001';
  const digest = commandDigest({ question, portfolioId: null, instrumentId: null, strategyId: null, newsId: null, eventId: null, advanced: false });
  await put(ctx, 'ai_requests', `${USER}:${requestId}`, { digest, state: 'completed', result: { text: 'Historical explanation.' } });
  assert.equal((await explainAi(ctx, { requestId, question }, {})).replayed, true);

  const body = { instrumentId: 'XNAS:AAPL:USD' };
  const allowedQuote = { ...quote(), source: 'Twelve Data' };
  assert.equal((await buildAiEvidence(ctx, body, { quotes: async () => ({ quote: allowedQuote }) })).sources[0].id, 'quote');
  for (const denied of [{ quote: { ...allowedQuote, privateOwnerUse: true } }, { quote: allowedQuote, privateOwnerUse: true }, { quote: { ...allowedQuote, source: 'Nortivo Data · Alpaca IEX (single venue)' } }]) {
    await assert.rejects(buildAiEvidence(ctx, body, { quotes: async () => denied }), { code: 'AI_DATA_PERMISSION_REQUIRED' });
  }
  const noQuote = { quotes: () => assert.fail('Unauthorized quote should never be fetched') };
  await assert.rejects(buildAiEvidence({ ...ctx, env: {} }, body, noQuote), { code: 'AI_DATA_PERMISSION_REQUIRED' });
  await assert.rejects(buildAiEvidence({ ...ctx, account: { ...ctx.account, access: createOwnerGrant(NOW) }, env: { ...ctx.env, PRODUCT_OWNER_MARKET_PROVIDER: 'nortivo' } }, body, noQuote), { code: 'AI_DATA_PERMISSION_REQUIRED' });
});
test('broker encryption binds actor, connection and paper/live mode; tampering fails closed', () => {
  const encrypted = encryptBrokerToken({ accessToken: 'fixture' }, USER, 'connection1', ENV);
  assert.equal(decryptBrokerToken(encrypted, USER, 'connection1', ENV).accessToken, 'fixture');
  assert.throws(() => decryptBrokerToken(encrypted, OTHER, 'connection1', ENV), { code: 'BROKER_AUTHORIZATION_REQUIRED' });
  assert.throws(() => decryptBrokerToken(encrypted, USER, 'connection1', ENV, 'live'), { code: 'BROKER_AUTHORIZATION_REQUIRED' });
});
test('broker OAuth state is unpredictable, single use, scoped trading only, paper fixed, replay rejected', async t => {
  const ctx = await fixture(t); const started = await connectBroker(ctx, { requestId: 'connect-123', mode: 'paper' }), url = new URL(started.authorizationUrl);
  assert.equal(url.searchParams.get('scope'), 'trading'); assert.equal(url.searchParams.get('env'), 'paper');
  assert.match(ctx.oauthCookie, /^__Host-nortivo_broker_oauth=[A-Za-z0-9_-]{43};/); assert.match(ctx.oauthCookie, /Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=600/); assert.doesNotMatch(ctx.oauthCookie, /Domain=|nortivo_terminal/);
  ctx.fetcher = async url => String(url).includes('oauth/token') ? json({ access_token: 'fixture-token', scope: 'trading' }) : json(account());
  const params = { state: url.searchParams.get('state'), code: 'fixture-code' }, result = await handleBrokerCallback(ctx, params);
  assert.equal(result.statusCode, 303); assert.equal(result.headers.Location, '/en/terminal/?broker=connected'); assert.equal(result.headers['Referrer-Policy'], 'no-referrer'); assert.equal(result.body, '');
  const binding = await ctx.store.get('broker_connections', 'binding:paper:account-12345'), connectionId = binding.value.connectionId;
  const saved = await ctx.store.get('broker_connections', `${USER}:${connectionId}`); assert.equal(saved.value.mode, 'paper'); assert.equal(saved.value.automationEnabled, false);
  await assert.rejects(handleBrokerCallback(ctx, params), { code: 'BROKER_OAUTH_INVALID' });
  const existing = await ctx.store.get('broker_connections', `${USER}:${connectionId}`);
  await put(ctx, 'broker_connections', existing.key, { ...existing.value, status: 'authorization_required', automationEnabled: true });
  const reconnect = await connectBroker(ctx, { requestId: 'reconnect-123', mode: 'paper' });
  const reconnectUrl = new URL(reconnect.authorizationUrl), restored = await handleBrokerCallback(ctx, { state: reconnectUrl.searchParams.get('state'), code: 'new-fixture-code' });
  assert.equal(restored.statusCode, 303);
  assert.equal((await ctx.store.get('broker_connections', 'binding:paper:account-12345')).value.connectionId, connectionId);
  assert.equal((await ctx.store.get('broker_connections', existing.key)).value.automationEnabled, false);
});
test('valid browser-bound broker denial consumes state, clears the cookie and redirects without exchanging a code', async t => {
  const ctx = await fixture(t); ctx.account.locale = 'nb';
  const started = await connectBroker(ctx, { requestId: 'cancel-connect-123', mode: 'paper' }), state = new URL(started.authorizationUrl).searchParams.get('state');
  let calls = 0; ctx.fetcher = async () => { calls++; throw new Error('Cancelled authorization must never reach the broker API'); };
  const result = await handleBrokerCallback({ ...ctx, user: null, sessionHash: null }, { state, error: 'access_denied', error_description: '<script>private provider text</script>' });
  assert.equal(result.statusCode, 303); assert.equal(result.headers.Location, '/nb/terminal/?broker=cancelled'); assert.equal(result.headers['Referrer-Policy'], 'no-referrer'); assert.match(result.headers['Set-Cookie'], /Max-Age=0/); assert.equal(result.body, ''); assert.equal(calls, 0);
  const hash = crypto.createHash('sha256').update(state).digest('hex'); assert.equal((await ctx.store.get('broker_states', hash)).value.consumed, true);
  assert.equal((await ctx.store.list('broker_connections', { ownerId: USER })).length, 0);
  await assert.rejects(handleBrokerCallback(ctx, { state, error: 'access_denied' }), { code: 'BROKER_OAUTH_INVALID' });
});
test('local broker OAuth cookie has a separate name and is never used in hosted production', async t => {
  const localOrigin = 'http://127.0.0.1:4420', ctx = await fixture(t, { ...ENV, TERMINAL_LOCAL: 'true', ALPACA_OAUTH_REDIRECT_URI: `${localOrigin}/.netlify/functions/terminal?action=product-broker-callback` }); ctx.origin = localOrigin;
  await connectBroker(ctx, { requestId: 'local-connect-123', mode: 'paper' });
  assert.match(ctx.oauthCookie, /^nortivo_broker_oauth_local=/); assert.match(ctx.oauthCookie, /HttpOnly; SameSite=Lax; Max-Age=600/); assert.doesNotMatch(ctx.oauthCookie, /Secure|Domain=/);
  assert.equal(brokerOAuthCookieName({ ...ctx.env, NETLIFY: 'true' }), '__Host-nortivo_broker_oauth');
});
test('revoking the initiating session during the broker exchange prevents persisting the connection', async t => {
  const ctx = await fixture(t), started = await connectBroker(ctx, { requestId: 'revoke-during-123', mode: 'paper' }), state = new URL(started.authorizationUrl).searchParams.get('state');
  ctx.fetcher = async url => {
    if (String(url).includes('oauth/token')) { await ctx.legacyStore.deleteSession(ctx.sessionHash); return json({ access_token: 'fixture-token', scope: 'trading' }); }
    return json(account());
  };
  const result = await handleBrokerCallback(ctx, { state, code: 'fixture-code' });
  assert.equal(result.statusCode, 303); assert.equal(result.headers.Location, '/en/terminal/?broker=failed'); assert.match(result.headers['Set-Cookie'], /Max-Age=0/); assert.equal(result.headers['Referrer-Policy'], 'no-referrer'); assert.equal(result.headers['Cache-Control'], 'no-store'); assert.equal(result.body, '');
  assert.equal((await ctx.store.list('broker_connections', { ownerId: USER })).length, 0);
});
test('trusted consumed OAuth failures clear the callback URL without reflecting provider data', async t => {
  const scenarios = [
    { name: 'token exchange failure', token: { error: 'private-provider-error-token' }, tokenStatus: 500, calls: 1 },
    { name: 'unexpected scope', token: { access_token: 'private-provider-error-token', scope: 'trading account:write' }, calls: 1 },
    { name: 'ineligible account', token: { access_token: 'private-provider-error-token', scope: 'trading' }, account: { ...account(), status: 'ACCOUNT_CLOSED' }, calls: 2 },
  ];
  for (const scenario of scenarios) await t.test(scenario.name, async sub => {
    const ctx = await fixture(sub); ctx.account.locale = 'nb';
    const started = await connectBroker(ctx, { requestId: 'failure-connect-123', mode: 'paper' }), state = new URL(started.authorizationUrl).searchParams.get('state');
    let calls = 0;
    ctx.fetcher = async url => { calls++; return String(url).includes('/oauth/token') ? json(scenario.token, scenario.tokenStatus || 200) : json(scenario.account || account()); };
    const result = await handleBrokerCallback({ ...ctx, user: null, sessionHash: null }, { state, code: 'callback-code-must-not-be-reflected' });
    assert.equal(result.statusCode, 303); assert.equal(result.headers.Location, '/nb/terminal/?broker=failed'); assert.match(result.headers['Set-Cookie'], /Max-Age=0/); assert.equal(result.headers['Referrer-Policy'], 'no-referrer'); assert.equal(result.headers['Cache-Control'], 'no-store'); assert.equal(result.body, '');
    assert.doesNotMatch(JSON.stringify(result), /private-provider-error-token|callback-code-must-not-be-reflected/); assert.equal(calls, scenario.calls);
    const hash = crypto.createHash('sha256').update(state).digest('hex'); assert.equal((await ctx.store.get('broker_states', hash)).value.consumed, true);
    assert.equal((await ctx.store.list('broker_connections', { ownerId: USER })).length, 0);
  });
});
test('trusted operator bootstrap trims the current administrator allowlist on callback', async t => {
  const ctx = await fixture(t, { ...ENV, PRODUCT_ADMIN_USER_IDS: ` ${OTHER}, ${USER} ` });
  ctx.account.billing = { status: 'none', tier: 'none', paidUntil: null }; await put(ctx, 'accounts', USER, ctx.account);
  const started = await connectBroker({ ...ctx, brokerOperatorBootstrap: true }, { requestId: 'trimmed-admin-123', mode: 'paper' }), state = new URL(started.authorizationUrl).searchParams.get('state');
  ctx.fetcher = async url => String(url).includes('/oauth/token') ? json({ access_token: 'fixture-token', scope: 'trading' }) : json(account());
  const result = await handleBrokerCallback({ ...ctx, user: null, sessionHash: null }, { state, code: 'fixture-code' }); assert.equal(result.statusCode, 303); assert.equal(result.headers.Location, '/en/terminal/?broker=connected');
  assert.equal((await ctx.store.get('accounts', USER)).value.billing.tier, 'none');
});
test('live flag alone cannot enable transmission; signed approvals bind build, app, country and account', async t => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519'), ctx = await fixture(t, { ...ENV, PRODUCT_LIVE_TRANSMISSION_ENABLED: 'true', PRODUCT_RELEASE_BUILD_ID: 'fixture-build', PRODUCT_BROKER_APPROVAL_PUBLIC_KEY: publicKey.export({ type: 'spki', format: 'pem' }) });
  assert.equal((await liveRelease(ctx)).enabled, false);
  const sign = value => ({ ...value, signature: crypto.sign(null, approvalBytes(value), privateKey).toString('base64') });
  await put(ctx, 'jobs', 'broker_live_release', sign({ type: 'broker_live_release', appClientId: ENV.ALPACA_OAUTH_CLIENT_ID, buildId: 'fixture-build', commercialApprovalReference: 'fixture-commercial', brokerApprovalReference: 'fixture-broker', securityReviewReference: 'fixture-security', sandboxEvidenceReference: 'fixture-sandbox', countries: ['NO'], automationApproved: true, verifiedAt: NOW, expiresAt: NOW + 86400000 }), SYSTEM_OWNER);
  assert.equal((await liveRelease(ctx)).enabled, true);
  const c = connection(ctx, 'live'); c.liveConsent = { acceptedAt: NOW, accountId: c.accountId };
  await put(ctx, 'jobs', `broker_eligibility:${c.accountId}`, sign({ type: 'broker_account_eligibility', ownerId: USER, accountId: c.accountId, country: 'NO', brokerApprovalReference: 'fixture-approved-norway', automationApproved: true, verifiedAt: NOW, expiresAt: NOW + 86400000 }));
  let called = 0; const broker = createBrokerClient(ctx.env, async url => { called++; assert.match(url, /^https:\/\/api\.alpaca\.markets\/v2\/orders$/); return json(event('accepted')); });
  await broker(c, 'orders', { method: 'POST', releaseContext: ctx, automated: true, body: { fixture: true } }); assert.equal(called, 1);
  await assert.rejects(broker(c, 'orders', { method: 'POST', body: {} }), { code: 'LIVE_RELEASE_BLOCKED' }); assert.equal(called, 1);
  assert.equal((await liveRelease({ ...ctx, env: { ...ctx.env, PRODUCT_RELEASE_BUILD_ID: 'changed' } })).enabled, false);
});
test('broker order lifecycle handles partial fills, out of order, cancellation races and replacement', () => {
  let current = { ...intent(), status: 'accepted' }; current = mergeBrokerOrder(current, event('partially_filled', '1', NOW + 1000)); assert.equal(current.filledQuantity, '1');
  current = mergeBrokerOrder(current, event('accepted', '0', NOW)); assert.equal(current.status, 'partially_filled');
  current = mergeBrokerOrder(current, event('pending_cancel', '1', NOW + 2000)); current = mergeBrokerOrder(current, event('filled', '2', NOW + 3000)); assert.equal(current.status, 'filled');
  assert.equal(mergeBrokerOrder(current, event('canceled', '1', NOW + 4000)).status, 'filled');
  assert.equal(mergeBrokerOrder({ ...intent(), status: 'accepted' }, { ...event('replaced'), replaced_by: 'replacement-123' }).replacedBy, 'replacement-123');
});
test('account leases fence expired workers and prevent concurrent holders', async t => {
  const ctx = await fixture(t), a = await acquireAccountLease(ctx.store, USER, 'a', NOW, 1000);
  assert.equal(await acquireAccountLease(ctx.store, USER, 'b', NOW + 1), null);
  const b = await acquireAccountLease(ctx.store, USER, 'b', NOW + 1001); assert.ok(b.fence > a.fence);
  await assert.rejects(assertAccountLease(ctx.store, USER, a, NOW + 1002), { code: 'WORKER_LEASE_LOST' });
});
test('risk rejects stale inputs and open-market uncertainty, allows verified reductions without stale-price dependence', async t => {
  const ctx = await fixture(t), c = connection(ctx), inputs = { intent: intent(), connection: c, quote: quote(), account: account(), positions: [], openOrders: [], recentIntents: [], clock: { is_open: true, timestamp: new Date(NOW).toISOString() }, now: NOW };
  assert.equal(validateRisk(inputs).estimatedNotional, '200.00000000');
  assert.throws(() => validateRisk({ ...inputs, quote: quote(NOW - 300000) }), { code: 'STALE_DATA' });
  assert.throws(() => validateRisk({ ...inputs, clock: { is_open: false } }), { code: 'MARKET_CLOSED' });
  assert.equal(validateRisk({ ...inputs, intent: { ...intent(), side: 'sell', reduceOnly: true }, quote: {}, positions: [{ symbol: 'AAPL', qty: '2' }] }).reduceOnly, true);
  assert.throws(() => validateRisk({ ...inputs, intent: { ...intent(), side: 'sell', reduceOnly: true }, quote: {}, positions: [{ symbol: 'AAPL', qty: '2' }], openOrders: [{ id: 'open-order-001', symbol: 'AAPL', side: 'sell', qty: '2', filled_qty: '0', type: 'stop' }] }), { code: 'RISK_REDUCTION_UNVERIFIED' });
});
test('idempotent queued order cannot change account payload or cross owner boundary', async t => {
  const ctx = await fixture(t); await put(ctx, 'broker_connections', `${USER}:conn-test`, connection(ctx));
  const body = { requestId: 'manual-order-123', connectionId: 'conn-test', instrumentId: 'XNAS:AAPL:USD', side: 'buy', quantity: '2', type: 'market', timeInForce: 'day', confirmed: true };
  const first = await enqueueOrder(ctx, body), second = await enqueueOrder(ctx, body); assert.equal(first.intent.clientOrderId, second.intent.clientOrderId); assert.equal(second.replayed, true);
  await assert.rejects(enqueueOrder(ctx, { ...body, quantity: '3' }), { code: 'IDEMPOTENCY_CONFLICT' });
  await assert.rejects(enqueueOrder({ ...ctx, user: { id: OTHER } }, body), { code: 'NOT_FOUND' });
});
test('ambiguous broker POST records unknown; restart queries original client ID and never resubmits', async t => {
  const ctx = await fixture(t), c = connection(ctx); await put(ctx, 'broker_connections', `${USER}:conn-test`, c); await put(ctx, 'order_intents', `${USER}:test-order-001`, intent());
  let posts = 0; ctx.fetcher = async (url, options) => {
    if (options.method === 'POST') { posts++; throw new Error('fixture ambiguous timeout'); }
    if (String(url).endsWith('/account')) return json(account()); if (String(url).endsWith('/positions')) return json([]); if (String(url).includes('/orders?')) return json([]); if (String(url).endsWith('/clock')) return json({ is_open: true, timestamp: new Date(NOW).toISOString() }); if (String(url).includes('/assets/')) return json({ symbol: 'AAPL', exchange: 'NASDAQ', class: 'us_equity', tradable: true, status: 'active' }); throw new Error('unexpected fixture route');
  };
  const lease = await acquireAccountLease(ctx.store, USER, 'worker1', NOW), row = await ctx.store.get('order_intents', `${USER}:test-order-001`);
  const result = await processOrder(ctx, row, lease, { quotes: async () => ({ quote: quote() }) }); assert.equal(result.status, 'unknown'); assert.equal(posts, 1);
  const stored = await ctx.store.get('order_intents', row.key); const reconciled = await reconcileIntent(ctx, stored, async () => event('partially_filled', '1'), c); assert.equal(reconciled.status, 'partially_filled'); assert.equal(posts, 1);
});
test('crash before transmission remains unresolved on broker 404 and is never blindly retried', async t => {
  const ctx = await fixture(t); await put(ctx, 'order_intents', `${USER}:test-order-001`, { ...intent(), status: 'submitting' });
  const row = await ctx.store.get('order_intents', `${USER}:test-order-001`); const value = await reconcileIntent(ctx, row, async () => null, connection(ctx)); assert.equal(value.status, 'manual_review');
});
test('billing loss stops queued new risk, preserves protective orders and permits owner stop', async t => {
  const ctx = await fixture(t), c = connection(ctx); c.orders = [{ id: 'protective-stop', type: 'stop', symbol: 'AAPL' }];
  await put(ctx, 'accounts', USER, { emailVerified: true, billing: { tier: 'pro', paidUntil: NOW - 1 } }); await put(ctx, 'broker_connections', `${USER}:conn-test`, c); await put(ctx, 'order_intents', `${USER}:test-order-001`, { ...intent(), automated: true, strategyVersion: 1 });
  let post = 0; const fetcher = async (url, options) => { if (options.method !== 'GET') post++; return String(url).endsWith('/account') ? json(account()) : String(url).endsWith('/positions') ? json([]) : json(c.orders); };
  await runAccountTick({ store: ctx.store, env: ctx.env, ownerId: USER, fetcher, clock: () => NOW, providers: {} });
  const saved = await ctx.store.get('broker_connections', `${USER}:conn-test`); assert.equal(saved.value.automationEnabled, false); assert.equal(saved.value.orders[0].id, 'protective-stop'); assert.equal(post, 0); assert.equal((await ctx.store.get('order_intents', `${USER}:test-order-001`)).value.status, 'rejected');
  const result = await brokerControl({ ...ctx, requireFeature: async () => { throw new Error('expired'); } }, 'product-broker-stop', { requestId: 'stop-after-expiry', connectionId: 'conn-test' }); assert.equal(result.existingOrders, 'preserved');
});
test('worker health requires real recent heartbeat and successful cycle, not an environment flag', async t => {
  const ctx = await fixture(t); assert.equal((await getIntegrationReadiness(ctx)).worker.connected, false);
  const worker = createDurableWorker({ store: ctx.store, env: ctx.env, clock: () => NOW }); await worker.start();
  assert.equal((await getIntegrationReadiness(ctx)).worker.connected, true); assert.equal((await getIntegrationReadiness({ ...ctx, now: NOW + 100000 })).worker.connected, false);
  await worker.stop();
});
test('backtest applies next-bar execution and costs; forming daily bar cannot create a signal', () => {
  const bars = [10, 9, 8, 7, 8, 12, 13, 10, 7, 6].map((n, i) => ({ time: new Date(Date.UTC(2026, 9, i + 1)).toISOString(), open: String(n), high: String(n + 1), low: String(n - 1), close: String(n), volume: '1000' }));
  const strategy = { fast: 2, slow: 3, quantity: '1' }, signal = signals(bars, strategy, Date.UTC(2026, 9, 10)); assert.ok(signal.every(x => x.time < '2026-10-10'));
  const result = backtestStrategy(bars, strategy, { initialCash: 1000, fee: 2, slippageBps: 10, now: Date.UTC(2026, 9, 11) }); assert.equal(result.simulated, true); assert.ok(result.trades.length > 0); assert.ok(result.trades[0].price > Number(bars.find(b => b.time === result.trades[0].time).open));
});
test('risk includes outstanding same-symbol buys and missing broker-visible reservations', async t => {
  const ctx = await fixture(t), c = connection(ctx); c.risk.maxPositionNotional = '1000';
  const inputs = { intent: { ...intent(), quantity: '6' }, connection: c, quote: quote(), account: account(), positions: [], openOrders: [{ id: 'open-order-001', client_order_id: 'prior', symbol: 'AAPL', side: 'buy', qty: '6', filled_qty: '0', limit_price: '100' }], recentIntents: [], clock: { is_open: true, timestamp: new Date(NOW).toISOString() }, now: NOW };
  assert.throws(() => validateRisk(inputs), { code: 'POSITION_LIMIT' });
  const accepted = { ...intent(), id: 'prior', clientOrderId: 'prior', quantity: '6', status: 'accepted' };
  assert.throws(() => validateRisk({ ...inputs, openOrders: [], recentIntents: [accepted] }), { code: 'POSITION_LIMIT' });
  assert.throws(() => validateRisk({ ...inputs, openOrders: [], recentIntents: [{ ...accepted, symbol: 'MSFT' }] }), { code: 'EXECUTION_UNRESOLVED' });
  // An unrelated open market buy is already reserved in the broker's available buying power;
  // the AAPL quote is never used to value it a second time.
  assert.throws(() => validateRisk({ ...inputs, openOrders: [{ id: 'open-order-001', symbol: 'MSFT', side: 'buy', qty: '10000', filled_qty: '0' }], account: { ...account(), buying_power: '100' } }), { code: 'BUYING_POWER' });
  assert.throws(() => validateRisk({ ...inputs, quote: { ...quote(), asOf: 'invalid' } }), { code: 'STALE_DATA' });
  assert.throws(() => validateRisk({ ...inputs, quote: quote(NOW + 120000) }), { code: 'STALE_DATA' });
});
test('AI facts use corrected effective ledger and deterministic holdings, never voided transactions or notes', async t => {
  const ctx = await fixture(t), selected = { id: 'XNAS:AAPL:USD', symbol: 'AAPL', name: 'Apple', venue: 'XNAS', currency: 'USD', assetType: 'stock' };
  let state = createPortfolio({ name: 'Private name not forwarded', displayCurrency: 'USD' }, { now: NOW });
  const apply = command => { state = applyPortfolioCommand(state, command, { now: NOW }); };
  apply({ type: 'opening_position', instrument: selected, quantity: '2', unitCost: '100', notes: 'DO NOT FORWARD PRIVATE NOTE' });
  apply({ type: 'transaction_correct', transactionId: state.transactions[0].id, replacement: { instrument: selected, quantity: '3', unitCost: '90' } });
  apply({ type: 'opening_position', instrument: selected, quantity: '9', unitCost: '200' });
  apply({ type: 'transaction_void', transactionId: state.transactions.at(-1).id });
  await put(ctx, 'portfolios', `${USER}:${state.id}`, state);
  const result = await buildAiEvidence(ctx, { portfolioId: state.id }, {}), fact = result.facts[0];
  assert.equal(fact.holdings[0].quantity, '3'); assert.equal(fact.holdings[0].costBasis, '270'); assert.equal(fact.effectiveTransactions.length, 1); assert.equal(fact.totalValue, null);
  assert.doesNotMatch(JSON.stringify(result), /DO NOT FORWARD|Private name/); assert.equal(fact.performance.available, false);
});
test('daily candle timestamps follow New York DST and retain session-date semantics', () => {
  const meta = { symbol: 'AAPL', currency: 'USD', mic_code: 'XNAS', interval: '1day', exchange_timezone: 'America/New_York' }, selected = { id: 'XNAS:AAPL:USD', symbol: 'AAPL', venue: 'XNAS' };
  const values = ['2026-03-06', '2026-03-09'].map(datetime => ({ datetime, open: '100', high: '102', low: '99', close: '101', volume: '10' }));
  const bars = normalizeCandles({ meta, values }, selected, NOW);
  assert.equal(bars[0].time, '2026-03-06T05:00:00.000Z'); assert.equal(bars[1].time, '2026-03-09T04:00:00.000Z'); assert.equal(bars[1].sessionDate, '2026-03-09'); assert.equal(bars[1].timeKind, 'exchange_session_date');
});
test('admin cold-start probes cannot be invoked by customers and never claim missing credentials succeeded', async t => {
  const ctx = await fixture(t, { PRODUCT_ADMIN_USER_IDS: USER });
  await assert.rejects(handleIntegrations({ ...ctx, user: { id: OTHER } }, 'product-health-probe', { requestId: 'probe-attempt-001', services: ['market'] }), { code: 'ADMIN_REQUIRED' });
  const result = await handleIntegrations(ctx, 'product-health-probe', { requestId: 'probe-missing-001', services: ['market', 'news', 'calendar', 'ai'] });
  assert.ok(Object.values(result.results).every(r => r.success === false)); assert.equal(result.readiness.market.connected, false); assert.equal(result.readiness.ai.connected, false);
});
test('watchlist and real-event reminders persist idempotently; reminder removal survives expiry', async t => {
  const ctx = await fixture(t); await put(ctx, 'accounts', USER, ctx.account);
  const body = { requestId: 'watchlist-add-001', type: 'add', instrumentId: 'XNAS:AAPL:USD' };
  assert.deepEqual((await handleIntegrations(ctx, 'product-watchlist', body)).instrumentIds, ['XNAS:AAPL:USD']);
  assert.equal((await handleIntegrations(ctx, 'product-watchlist', body)).instrumentIds.length, 1);
  await assert.rejects(handleIntegrations(ctx, 'product-watchlist', { ...body, type: 'remove' }), { code: 'IDEMPOTENCY_CONFLICT' });
  ctx.providers = { calendar: async () => ({ events: [{ id: 'te:1', title: 'Real provider fixture title', time: new Date(NOW + 3600000).toISOString(), estimatedTime: false }], asOf: new Date(NOW).toISOString() }) };
  const reminder = await handleIntegrations(ctx, 'product-reminders', { requestId: 'reminder-add-001', type: 'add', eventId: 'te:1', title: 'Spoofed client title', eventTime: '2000-01-01', leadMinutes: 5 });
  assert.equal(reminder.reminders[0].title, 'Real provider fixture title'); assert.equal(reminder.reminders[0].remindAt, NOW + 3300000); assert.equal(reminder.backgroundDelivery, false);
  ctx.requireFeature = async () => { throw new Error('expired subscription'); };
  assert.equal((await handleIntegrations(ctx, 'product-reminders', { requestId: 'reminder-remove-001', type: 'remove', eventId: 'te:1' })).reminders.length, 0);
});
test('restart scan finds unresolved orders after a thousand retained historical intents', async t => {
  const ctx = await fixture(t); await put(ctx, 'broker_connections', `${USER}:conn-test`, connection(ctx));
  for (let start = 0; start < 1001; start += 30) {
    const changes = Array.from({ length: Math.min(30, 1001 - start) }, (_, i) => change('order_intents', `${USER}:history-${String(start + i).padStart(5, '0')}`, USER, null, { ...intent(), id: `history-${start + i}`, status: 'filled', filledQuantity: '2' }));
    assert.equal((await ctx.store.transact(changes)).status, 'applied');
  }
  await put(ctx, 'order_intents', `${USER}:zz-unresolved`, { ...intent(), id: 'zz-unresolved', status: 'unknown' });
  await put(ctx, 'order_intents', `${USER}:aaa-pending`, intent());
  const rows = await listAllRecords(ctx.store, 'order_intents', { ownerId: USER }); assert.equal(rows.length, 1003); assert.equal(rows.at(-1).value.status, 'unknown');
  const lease = await acquireAccountLease(ctx.store, USER, 'paged-worker', NOW), pending = await ctx.store.get('order_intents', `${USER}:aaa-pending`);
  const result = await processOrder(ctx, pending, lease, { quotes: async () => { throw new Error('Must not request entry data while unresolved'); } });
  assert.equal(result.errorCode, 'EXECUTION_UNRESOLVED');
});
test('new accounts start with NVIDIA first in a top-5 US watchlist that users can edit down to empty', async t => {
  assert.deepEqual([...DEFAULT_WATCHLIST], ['XNAS:NVDA:USD', 'XNAS:AAPL:USD', 'XNAS:MSFT:USD', 'XNAS:GOOGL:USD', 'XNAS:AMZN:USD']);
  const ctx = await fixture(t); await put(ctx, 'accounts', USER, ctx.account);
  assert.deepEqual((await handleIntegrations({ ...ctx, account: { ...ctx.account } }, 'product-watchlist', null)).instrumentIds, [...DEFAULT_WATCHLIST]);
  assert.deepEqual((await handleIntegrations({ ...ctx, account: { ...ctx.account, watchlist: [] } }, 'product-watchlist', null)).instrumentIds, []);
  const seeded = { ...ctx.account, watchlist: [...DEFAULT_WATCHLIST] };
  await put(ctx, 'accounts', USER, seeded); ctx.account = seeded;
  const removed = await handleIntegrations(ctx, 'product-watchlist', { requestId: 'watchlist-rm-msft-001', type: 'remove', instrumentId: 'XNAS:MSFT:USD' });
  assert.deepEqual(removed.instrumentIds, ['XNAS:NVDA:USD', 'XNAS:AAPL:USD', 'XNAS:GOOGL:USD', 'XNAS:AMZN:USD']);
});

function dispatchFixture(ctx, selected, { positions = [], openOrders = [] } = {}) {
  let posts = 0;
  ctx.fetcher = async (url, options) => {
    if (options.method === 'POST') {
      posts++; const sent = JSON.parse(options.body);
      return json({ id: 'broker-fixture-dispatch', client_order_id: sent.client_order_id, symbol: sent.symbol, side: sent.side, qty: sent.qty, filled_qty: '0', status: 'accepted', updated_at: new Date(NOW).toISOString() });
    }
    if (String(url).endsWith('/account')) return json({ ...account(), id: selected.accountId });
    if (String(url).endsWith('/positions')) return json(positions);
    if (String(url).includes('/orders?')) return json(openOrders);
    if (String(url).endsWith('/clock')) return json({ is_open: true, timestamp: new Date(NOW).toISOString() });
    if (String(url).includes('/assets/')) return json({ symbol: selected.symbol, exchange: 'NASDAQ', class: 'us_equity', tradable: true, status: 'active' });
    throw new Error('Unexpected fixture route');
  };
  return { get posts() { return posts; } };
}
test('verified reduction survives unrelated unresolved orders but not a same-account same-symbol unresolved sell', async t => {
  const scenarios = [
    { name: 'different account and instrument', prior: { connectionId: 'other-connection', accountId: 'other-account-123', symbol: 'AAPL', side: 'sell' }, expected: 'accepted' },
    { name: 'same account other instrument', prior: { connectionId: 'conn-test', accountId: 'account-12345', symbol: 'AAPL', side: 'sell' }, expected: 'accepted' },
    { name: 'same instrument unresolved buy with verified long position', prior: { connectionId: 'conn-test', accountId: 'account-12345', symbol: 'MSFT', side: 'buy' }, expected: 'accepted' },
    { name: 'same instrument unresolved sell', prior: { connectionId: 'conn-test', accountId: 'account-12345', symbol: 'MSFT', side: 'sell' }, expected: 'rejected' },
  ];
  for (const scenario of scenarios) await t.test(scenario.name, async sub => {
    const ctx = await fixture(sub), c = connection(ctx), current = { ...intent(), instrumentId: 'XNAS:MSFT:USD', symbol: 'MSFT', side: 'sell', reduceOnly: true };
    ctx.requireFeature = async () => { throw new Error('Expired subscriptions must not prevent a verified reduction'); };
    await put(ctx, 'broker_connections', `${USER}:conn-test`, c);
    await put(ctx, 'order_intents', `${USER}:${current.id}`, current);
    await put(ctx, 'order_intents', `${USER}:prior-unknown`, { ...intent(), ...scenario.prior, id: 'prior-unknown', status: 'unknown' });
    const upstream = dispatchFixture(ctx, current, { positions: [{ symbol: 'MSFT', qty: '2' }] }), lease = await acquireAccountLease(ctx.store, USER, 'reduction-worker', NOW);
    const result = await processOrder(ctx, await ctx.store.get('order_intents', `${USER}:${current.id}`), lease, { quotes: async () => { throw new Error('Reduction must not depend on a live quote'); } });
    assert.equal(result.status, scenario.expected); assert.equal(upstream.posts, scenario.expected === 'accepted' ? 1 : 0);
    if (scenario.expected === 'rejected') assert.equal(result.errorCode, 'EXECUTION_UNRESOLVED');
  });
});
test('new risk fences unresolved work only for the selected broker account and mode', async t => {
  const ctx = await fixture(t), c = connection(ctx), current = intent();
  await put(ctx, 'broker_connections', `${USER}:conn-test`, c); await put(ctx, 'order_intents', `${USER}:${current.id}`, current);
  await put(ctx, 'order_intents', `${USER}:unrelated-unknown`, { ...intent(), id: 'unrelated-unknown', status: 'unknown', connectionId: 'unrelated-connection', accountId: 'unrelated-account' });
  const upstream = dispatchFixture(ctx, current), lease = await acquireAccountLease(ctx.store, USER, 'scoped-worker', NOW);
  const result = await processOrder(ctx, await ctx.store.get('order_intents', `${USER}:${current.id}`), lease, { quotes: async () => ({ quote: quote() }) });
  assert.equal(result.status, 'accepted'); assert.equal(upstream.posts, 1);
});
test('invalid outstanding sell quantities cannot inflate reducible long quantity', async t => {
  const ctx = await fixture(t), inputs = { intent: { ...intent(), side: 'sell', reduceOnly: true }, connection: connection(ctx), quote: {}, account: account(), positions: [{ symbol: 'AAPL', qty: '2' }], recentIntents: [], clock: { is_open: true, timestamp: new Date(NOW).toISOString() }, now: NOW };
  for (const malformed of [{ qty: '-1', filled_qty: '0' }, { qty: '0', filled_qty: '0' }, { qty: '1', filled_qty: '2' }, { qty: '1', filled_qty: '-1' }, { qty: '1' }, { filled_qty: '0' }]) assert.throws(() => validateRisk({ ...inputs, openOrders: [{ id: 'open-order-001', symbol: 'AAPL', side: 'sell', ...malformed }] }), { code: 'BROKER_EVENT_INVALID' });
  assert.equal(validateRisk({ ...inputs, intent: { ...inputs.intent, quantity: '1' }, openOrders: [{ id: 'open-order-001', symbol: 'AAPL', side: 'sell', qty: '2', filled_qty: '1' }] }).reduceOnly, true);
});
test('risk changes between fencing commit and transmission reject before any broker POST', async t => {
  const ctx = await fixture(t), c = connection(ctx), current = intent();
  await put(ctx, 'broker_connections', `${USER}:conn-test`, c); await put(ctx, 'order_intents', `${USER}:${current.id}`, current);
  const upstream = dispatchFixture(ctx, current), lease = await acquireAccountLease(ctx.store, USER, 'risk-change-worker', NOW);
  const transact = ctx.store.transact.bind(ctx.store); let changed = false;
  ctx.store.transact = async changes => {
    const result = await transact(changes);
    if (!changed && result.status === 'applied' && changes.some(x => x.ns === 'order_intents' && x.value?.status === 'submitting')) {
      changed = true; const row = await ctx.store.get('broker_connections', `${USER}:conn-test`);
      assert.equal((await transact([change('broker_connections', row.key, USER, row, { ...row.value, risk: { ...row.value.risk, maxOrderNotional: '50' } })])).status, 'applied');
    }
    return result;
  };
  const result = await processOrder(ctx, await ctx.store.get('order_intents', `${USER}:${current.id}`), lease, { quotes: async () => ({ quote: quote() }) });
  assert.equal(changed, true); assert.equal(result.status, 'rejected'); assert.equal(result.errorCode, 'EXECUTION_CHANGED'); assert.equal(upstream.posts, 0);
});
test('maximum-size broker open-order page is unverified for entries, reductions and account sync', async t => {
  for (const reduceOnly of [false, true]) await t.test(reduceOnly ? 'reduction' : 'entry', async sub => {
    const ctx = await fixture(sub), c = connection(ctx), current = { ...intent(), side: reduceOnly ? 'sell' : 'buy', reduceOnly };
    await put(ctx, 'broker_connections', `${USER}:conn-test`, c); await put(ctx, 'order_intents', `${USER}:${current.id}`, current);
    const openOrders = Array.from({ length: 500 }, (_, i) => ({ id: `fixture-${i}`, symbol: 'AAPL', side: 'buy', qty: '1', filled_qty: '0' }));
    const upstream = dispatchFixture(ctx, current, { openOrders, positions: [{ symbol: 'AAPL', qty: '2' }] }), lease = await acquireAccountLease(ctx.store, USER, 'full-page-worker', NOW);
    const result = await processOrder(ctx, await ctx.store.get('order_intents', `${USER}:${current.id}`), lease, { quotes: async () => ({ quote: quote() }) });
    assert.equal(result.errorCode, 'BROKER_ORDER_SNAPSHOT_INCOMPLETE'); assert.equal(result.status, 'rejected'); assert.equal(upstream.posts, 0);
    await assert.rejects(syncBroker(ctx, c.id), { code: 'BROKER_ORDER_SNAPSHOT_INCOMPLETE' });
  });
});
test('nested active protective sells reserve long shares, while filled or canceled legs reserve none', async t => {
  const ctx = await fixture(t), inputs = { intent: { ...intent(), side: 'sell', quantity: '1', reduceOnly: true }, connection: connection(ctx), quote: {}, account: account(), positions: [{ symbol: 'AAPL', qty: '2' }], recentIntents: [], clock: { is_open: true, timestamp: new Date(NOW).toISOString() }, now: NOW };
  const stop = { id: 'protective-stop-123', client_order_id: 'protective-stop-client', symbol: 'AAPL', side: 'sell', type: 'stop', status: 'new', qty: '2', filled_qty: '0' };
  const parent = { id: 'bracket-parent-123', symbol: 'AAPL', side: 'buy', status: 'filled', qty: '2', filled_qty: '2', legs: [stop] };
  assert.throws(() => validateRisk({ ...inputs, openOrders: [parent] }), { code: 'RISK_REDUCTION_UNVERIFIED' });
  assert.equal(validateRisk({ ...inputs, intent: { ...inputs.intent, quantity: '2' }, openOrders: [{ ...parent, legs: [{ ...stop, status: 'filled', filled_qty: '2' }, { ...stop, id: 'canceled-stop-456', status: 'canceled' }] }] }).reduceOnly, true);
  assert.throws(() => validateRisk({ ...inputs, openOrders: [{ ...parent, legs: [{ ...stop, symbol: 'MSFT', qty: '1', filled_qty: '2' }] }] }), { code: 'BROKER_EVENT_INVALID' });
});
test('nested and top-level duplicate broker IDs reserve only the remaining quantity once; conflicts fail closed', async t => {
  const ctx = await fixture(t), inputs = { intent: { ...intent(), side: 'sell', quantity: '1', reduceOnly: true }, connection: connection(ctx), quote: {}, account: account(), positions: [{ symbol: 'AAPL', qty: '2' }], recentIntents: [], clock: { is_open: true, timestamp: new Date(NOW).toISOString() }, now: NOW };
  const partiallyFilled = { id: 'partial-protective-123', client_order_id: 'partial-stop-client', symbol: 'AAPL', side: 'sell', type: 'stop', status: 'partially_filled', qty: '2', filled_qty: '1' };
  const parent = { id: 'filled-bracket-123', symbol: 'AAPL', side: 'buy', status: 'filled', qty: '2', filled_qty: '2', legs: [partiallyFilled] };
  assert.equal(validateRisk({ ...inputs, openOrders: [parent, { ...partiallyFilled }] }).reduceOnly, true);
  assert.throws(() => validateRisk({ ...inputs, openOrders: [parent, { ...partiallyFilled, filled_qty: '0' }] }), { code: 'BROKER_EVENT_INVALID' });
});
test('nested order snapshot capacity is bounded even below the top-level page limit', async t => {
  const ctx = await fixture(t), legs = Array.from({ length: 499 }, (_, i) => ({ id: `nested-fixture-${i}`, symbol: 'MSFT', side: 'sell', type: 'limit', status: 'new', qty: '1', filled_qty: '0' }));
  const inputs = { intent: { ...intent(), side: 'sell', quantity: '1', reduceOnly: true }, connection: connection(ctx), quote: {}, account: account(), positions: [{ symbol: 'AAPL', qty: '2' }], recentIntents: [], clock: { is_open: true, timestamp: new Date(NOW).toISOString() }, now: NOW };
  assert.throws(() => validateRisk({ ...inputs, openOrders: [{ id: 'nested-root-123', symbol: 'MSFT', side: 'buy', status: 'filled', qty: '499', filled_qty: '499', legs }] }), { code: 'BROKER_ORDER_SNAPSHOT_INCOMPLETE' });
});

async function reminderFixture(t){
  const ctx=await fixture(t);
  ctx.requireFeature=async()=>{};
  const data={events:[{id:'c1',time:new Date(NOW+10000).toISOString(),title:'Fixture'}],asOf:new Date(NOW).toISOString()};
  ctx.providers={calendar:async()=>data};
  const save=()=>handleIntegrations(ctx,'product-reminders',{type:'add',requestId:'remind-fixture-01',eventId:'c1'});
  return {ctx,save,data};
}
test('saved reminder retries use the original receipt even if the calendar is offline',async t=>{
  const {ctx,save}=await reminderFixture(t);
  const saved=await save();
  ctx.providers.calendar=async()=>{throw new Error('offline');};
  assert.deepEqual(JSON.parse(JSON.stringify(await save())),JSON.parse(JSON.stringify(saved)));
});
test('reminders are checked after the calendar response arrives',async t=>{
  const {ctx,save,data}=await reminderFixture(t);
  let wall=NOW;
  ctx.clock=()=>wall;
  ctx.providers.calendar=async()=>{wall+=11000;return data;};
  await assert.rejects(save(),{code:'EVENT_UNAVAILABLE'});
});
test('out of order calendar responses cannot roll back a newer reminder',async t=>{
  const {ctx,save,data}=await reminderFixture(t);
  const {reminders}=await save();
  ctx.account={...ctx.account,reminders};
  ctx.providers.calendar=async()=>({asOf:new Date(NOW-1000).toISOString(),events:[{...data.events[0],time:new Date(NOW+30000).toISOString()}]});
  await handleIntegrations(ctx,'product-calendar');
  const account=(await ctx.store.get('accounts',ctx.user.id)).value;
  assert.equal(account.reminders[0].eventTime,data.events[0].time);
});

test('replaying a model probe after a key change cannot certify the new configuration or charge again',async t=>{
  const ctx=await fixture(t,{...ENV,PRODUCT_ADMIN_USER_IDS:USER});
  let calls=0;
  ctx.fetcher=async()=>{
    calls++;
    const answer={text:'A synthetic explanation',citations:[],uncertainty:'Example only'};
    return json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(answer)}]}],usage:{input_tokens:30,output_tokens:15}});
  };
  const probe=requestId=>handleIntegrations(ctx,'product-health-probe',{requestId,services:['ai']});
  assert.equal((await probe('ai-probe-fixture-01')).results.ai.success,true);
  ctx.env.OPENAI_API_KEY='fixture-replaced';
  const replay=await probe('ai-probe-fixture-01');
  assert.equal(replay.results.ai.success,false);
  assert.equal(replay.results.ai.replayed,true);
  assert.equal(replay.readiness.ai.connected,false);
  assert.equal(calls,1);
  assert.equal((await probe('ai-probe-fixture-02')).readiness.ai.connected,true);
  assert.equal(calls,2);
});

test('an explanation empty after normalization cannot establish model readiness',async t=>{
  const ctx=await fixture(t);
  const answer={text:'<br> <br>',citations:[],uncertainty:''};
  ctx.fetcher=async()=>json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(answer)}]}],usage:{input_tokens:10,output_tokens:5}});
  await assert.rejects(explainAi(ctx,{requestId:'blank-model-reply',question:'Explain diversification'},{}),{code:'AI_INVALID_RESPONSE'});
  assert.notEqual((await ctx.store.get('provider_health','ai'))?.value.reachable,true);
});

async function brokerReadiness(t){
  const ctx=await fixture(t,{...ENV});
  const c=connection(ctx);
  await put(ctx,'broker_connections',USER+':'+c.id,c);
  ctx.fetcher=async url=>json(String(url).endsWith('/account')?account():[]);
  const read=async()=> (await getIntegrationReadiness(ctx,{brokerStatus:{connections:[],liveReleaseEnabled:true}})).broker;
  return {ctx,c,read};
}
test('paper sync does not erase or extend separate live provider evidence',async t=>{
  const {ctx,c,read}=await brokerReadiness(t);
  await put(ctx,'provider_health','broker',{provider:'Alpaca',appClientId:ctx.env.ALPACA_OAUTH_CLIENT_ID,
    reachable:true,verifiedMode:'live',lastSuccessAt:NOW-86400000+100},SYSTEM_OWNER);
  assert.equal((await read()).purchasable,true);
  await syncBroker(ctx,c.id);
  assert.equal((await read()).purchasable,true);
  ctx.now+=101;
  assert.equal((await read()).purchasable,false);
  assert.equal((await read()).reachable,true);
});
test('broker health telemetry loss cannot invalidate the committed account refresh',async t=>{
  const {ctx,c}=await brokerReadiness(t);
  const get=ctx.store.get;
  ctx.store={...ctx.store,get:async(ns,key)=>{
    if(ns==='provider_health')throw Error('offline');
    return get(ns,key);
  }};
  assert.equal((await syncBroker(ctx,c.id)).lastSyncAt,NOW);
  assert.equal((await get('broker_connections',USER+':'+c.id)).value.lastSyncAt,NOW);
});
test('null provider configuration leaves catalog services unavailable without breaking plan reads',async t=>{
  const ctx=await fixture(t,{...ENV,PRODUCT_PROVIDER_RIGHTS_JSON:'null'});
  const result=await getIntegrationReadiness(ctx,{brokerStatus:{connections:[],liveReleaseEnabled:false}});
  for(const key of ['market','news','calendar'])assert.equal(result[key].permissionsReady,false);
});

test('plan readiness rechecks expiry when a slow health read outlasts release approval',async t=>{
  const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519');
  const ctx=await fixture(t,{...ENV,PRODUCT_LIVE_TRANSMISSION_ENABLED:'true',PRODUCT_RELEASE_BUILD_ID:'fixture-build',
    PRODUCT_BROKER_APPROVAL_PUBLIC_KEY:publicKey.export({type:'spki',format:'pem'})});
  const approval={type:'broker_live_release',appClientId:ENV.ALPACA_OAUTH_CLIENT_ID,buildId:'fixture-build',
    commercialApprovalReference:'fixture-company',brokerApprovalReference:'fixture-broker',
    securityReviewReference:'fixture-review',sandboxEvidenceReference:'fixture-paper',countries:['NO'],automationApproved:true,
    verifiedAt:NOW,expiresAt:NOW+100};
  const signature=crypto.sign(null,approvalBytes(approval),privateKey).toString('base64');
  await put(ctx,'jobs','broker_live_release',{...approval,signature},SYSTEM_OWNER);
  assert.equal((await getIntegrationReadiness(ctx)).broker.liveReleaseEnabled,true);
  const get=ctx.store.get;
  let wall=NOW;
  ctx.clock=()=>wall;
  ctx.store={...ctx.store,get:async(ns,key)=>{
    if(ns==='worker_health'){await new Promise(r=>setImmediate(r));wall=NOW+100;}
    return get(ns,key);
  }};
  const readiness=await getIntegrationReadiness(ctx);
  assert.equal(readiness.broker.liveReleaseEnabled,false);
  assert.equal(readiness.broker.mode,'paper');
});
