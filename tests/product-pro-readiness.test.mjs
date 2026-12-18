import test from 'node:test';
import assert from 'node:assert/strict';
import { billingReady, handleBilling } from '../netlify/product/billing.mjs';
import { getIntegrationReadiness } from '../netlify/product/providers.mjs';
import { createOwnerGrant } from '../netlify/product/owner.mjs';
import { QUOTE_CONTRACT, HISTORY_CONTRACT, NEWS_CONTRACT, CALENDAR_CONTRACT } from '../netlify/product/providers-data.mjs';
import { providerEvidenceScope } from '../netlify/product/providers-core.mjs';
import { createLocalStore } from '../netlify/terminal/store-local.mjs';

const now = Date.parse('2026-12-10T16:00:00Z');
const user = { id: 'a1111111-1111-4111-8111-111111111111', kind: 'user' };
const approved = { documentRef: 'test-only', externalDisplay: true, validUntil: '2099-01-01T00:00:00Z', markets: ['US'] };
async function fixture({ rights, health, worker, owner = false, at = now } = {}) {
  const ok = { reachable: true, lastSuccessAt: at, freshness: 'current' };
  const env = {
    PRODUCT_TEST_MODE: 'true', PRODUCT_ENCRYPTION_KEY: Buffer.alloc(32, 17).toString('base64url'),
    STRIPE_MODE: 'test', STRIPE_SECRET_KEY: 'sk_test_fixture', STRIPE_WEBHOOK_SECRET: 'fixture', STRIPE_PORTAL_CONFIGURATION: 'fixture',
    STRIPE_PRICE_PORTFOLIO_MONTH: 'price_pm', STRIPE_PRICE_PORTFOLIO_YEAR: 'price_py', STRIPE_PRICE_PRO_MONTH: 'price_tm', STRIPE_PRICE_PRO_YEAR: 'price_ty',
    TWELVE_DATA_API_KEY: 'fixture', FINNHUB_API_KEY: 'fixture', TRADING_ECONOMICS_API_KEY: 'fixture', OPENAI_API_KEY: 'fixture',
    ALPACA_OAUTH_CLIENT_ID: 'fixture', ALPACA_OAUTH_CLIENT_SECRET: 'fixture', ALPACA_OAUTH_REDIRECT_URI: 'https://example.test/',
    PRODUCT_BROKER_TOKEN_KEY: 'fixture', PRODUCT_ALPACA_PAPER_COMMERCIAL_APPROVAL: 'true', PRODUCT_ALPACA_APPROVAL_REFERENCE: 'test-only',
    PRODUCT_PROVIDER_RIGHTS_JSON: JSON.stringify({
      market: { ...approved, provider: 'twelve', delayMinutes: 0, nonDisplay: true, ...rights },
      news: { ...approved, provider: 'finnhub' },
      calendar: { ...approved, provider: 'tradingeconomics', markets: ['global'] },
    }),
    ...(owner && { PRODUCT_OWNER_MARKET_PROVIDER: 'nortivo', APCA_API_KEY_ID: 'fixture', APCA_API_SECRET_KEY: 'fixture' }),
  };
  const quote = provider => ({ ...ok, quoteFreshness: 'current', quoteAsOf: at, quoteSuccessAt: at, historySuccessAt: at, historyBars: 52,
    historyPublishedSession: '2026-12-09', historyPublishedBars: 52,
    quoteScope: providerEvidenceScope(env,provider), historyScope: providerEvidenceScope(env,provider) });
  const rows = {
    market: { ...quote('twelve'), provider: 'twelve', quoteContract: QUOTE_CONTRACT, historyContract: HISTORY_CONTRACT }, owner_market: { ...quote('alpaca'), provider: 'alpaca' },
    news: { ...ok, provider: 'finnhub', dataContract: NEWS_CONTRACT, dataScope: providerEvidenceScope(env,'finnhub') },
    calendar: { ...ok, provider: 'tradingeconomics', dataContract: CALENDAR_CONTRACT, dataScope: providerEvidenceScope(env,'tradingeconomics') }, ai: { ...ok, dataScope: providerEvidenceScope(env,'openai') },
    broker: { ...ok, appClientId: 'fixture', verifiedMode: 'live' },
    executor: { status: 'running', lastHeartbeatAt: at, lastCompletedAt: at, ...worker },
  };
  for (const [name, patches] of Object.entries(health || {})) Object.assign(rows[name], patches);
  const store = { async get(namespace, key) {
    assert.equal(namespace, key === 'executor' ? 'worker_health' : 'provider_health');
    return { value: rows[key] };
  }};
  const account = { emailVerified: true, ...(owner && { access: createOwnerGrant(now) }) };
  const ctx = { user, account, now: at, env, store };
  ctx.readiness = await getIntegrationReadiness(ctx, { brokerStatus: { connections: [], liveReleaseEnabled: true } });
  ctx.readiness.email = { configured: true, permissionsReady: true, reachable: true, freshness: 'current' };
  return ctx;
}

test('Pro accepts verified zero-delay commercial quotes during trading hours and market closure', async () => {
  for (const freshness of ['current', 'market_closed']) {
    const at = freshness === 'current' ? now : Date.parse('2026-12-10T21:00:00Z');
    const ctx = await fixture({ at, health: { market: { quoteFreshness: freshness, freshness } } });
    assert.equal(ctx.readiness.market.customerExecutionFeed, true);
    assert.deepEqual(billingReady(ctx, 'pro'), { ready: true, configured: true, missing: [] });
  }
});

test('Pro requires licensed customer execution data even if display and strategy history are available', async () => {
  for (const options of [
    { rights: { delayMinutes: 15 } }, { rights: { delayMinutes: null } }, { rights: { nonDisplay: false } },
    { owner: true }, { health: { market: { quoteFreshness: undefined } } },
    { health: { market: { quoteFreshness: 'delayed' } } },
    { health: { market: { quoteFreshness: 'unverified' } } },
    { rights: { delayMinutes: 15 }, health: { market: { quoteFreshness: 'market_closed', freshness: 'market_closed' } } },
  ]) {
    const ctx = await fixture(options);
    assert.equal(ctx.readiness.market.customerExecutionFeed, false);
    assert.ok(billingReady(ctx, 'pro').missing.includes('market'));
    assert.equal(billingReady(ctx, 'portfolio').ready, true);
  }
});

test('Pro fails closed on a missing feed flag, unverified display or unavailable MFA configuration', async () => {
  for (const freshness of ['unverified', 'delayed', 'unknown']) {
    const ctx = await fixture({ health: { market: { freshness } } });
    assert.deepEqual(billingReady(ctx, 'pro').missing, ['market']);
  }
  const ctx = await fixture();
  delete ctx.readiness.market.customerExecutionFeed;
  assert.deepEqual(billingReady(ctx, 'pro').missing, ['market']);
  for (const key of [undefined, 'invalid']) {
    const noMfa = await fixture();
    noMfa.env.PRODUCT_ENCRYPTION_KEY = key;
    assert.deepEqual(billingReady(noMfa, 'pro').missing, ['mfa']);
    assert.equal(billingReady(noMfa, 'portfolio').ready, true);
  }
});

test('Pro rejects invalid or future observations and requires a recent healthy worker cycle', async () => {
  for (const [name, property, gate] of [
    ['market', 'quoteSuccessAt', 'market'], ['market', 'historySuccessAt', 'strategy'],
    ['news', 'lastSuccessAt', 'news'], ['calendar', 'lastSuccessAt', 'calendar'],
    ['ai', 'lastSuccessAt', 'ai'], ['broker', 'lastSuccessAt', 'broker'],
    ['executor', 'lastHeartbeatAt', 'worker'], ['executor', 'lastCompletedAt', 'worker'],
  ]) {
    for (const timestamp of [now + 1, String(now), null]) {
      const ctx = await fixture({ health: { [name]: { [property]: timestamp } } });
      assert.deepEqual(billingReady(ctx, 'pro').missing, [gate], name + '.' + property);
    }
  }
  for (const worker of [
    { status: 'degraded' }, { status: 'stopped' }, { lastCompletedAt: now - 90000 },
    { lastHeartbeatAt: now - 45001, lastCompletedAt: now - 50000 },
    { lastHeartbeatAt: now - 1, lastCompletedAt: now },
  ]) {
    assert.deepEqual(billingReady(await fixture({ worker }), 'pro').missing, ['worker']);
  }
  assert.equal(billingReady(await fixture({ worker: { lastHeartbeatAt: now - 45000, lastCompletedAt: now - 89999 } }), 'pro').ready, true);
});

test('legacy or mismatched market, news and calendar evidence cannot satisfy checkout', async () => {
  for (const [name,property,gate] of [
    ['market','quoteScope','market'], ['market','historyScope','strategy'],
    ['market','historyPublishedSession','strategy'], ['market','historyPublishedBars','strategy'],
    ['news','dataContract','news'], ['calendar','dataContract','calendar'],
    ['news','dataScope','news'], ['calendar','dataScope','calendar'],
  ]) {
    for(const value of [undefined,'old-format']){
      const ctx=await fixture({health:{[name]:{[property]:value}}});
      assert.deepEqual(billingReady(ctx,'pro').missing,[gate],name+'.'+property);
    }
  }
});

test('checkout rejects a delayed Pro feed before calling Stripe', async t => {
  const ctx = await fixture({ rights: { delayMinutes: 15 } });
  const legacy = await createLocalStore(':memory:');
  t.after(() => legacy.close());
  ctx.store = legacy.product;
  ctx.stripe = new Proxy({}, { get() { assert.fail('Stripe must not be called'); } });
  await assert.rejects(handleBilling(ctx, 'product-checkout', {
    requestId: 'delayed-feed-checkout', tier: 'pro', interval: 'month',
  }), { code: 'BILLING_NOT_READY' });
});

test('old provider observations cannot attest to daily history or current-price validation after an upgrade', async () => {
  const old = await fixture({health: {market: {quoteContract: undefined, historyContract: undefined}}});
  assert.equal(old.readiness.market.customerExecutionFeed, false);
  assert.equal(old.readiness.strategy.supported, false);
  const partial = await fixture({health: {market: {historyContract: 'old-format'}}});
  assert.equal(partial.readiness.market.customerExecutionFeed, true);
  assert.equal(partial.readiness.strategy.supported, false);
  assert.equal((await fixture({owner:true})).readiness.strategy.supported, true);
});

test('worker evidence must still be fresh when the readiness reads finish', async () => {
  const ctx = await fixture({ worker: { lastHeartbeatAt: now-44990, lastCompletedAt: now-44990 } });
  assert.equal(ctx.readiness.worker.connected, true);
  const read = ctx.store.get;
  let wall = now;
  ctx.clock = () => wall;
  ctx.store.get = async (ns,key) => {
    const row = await read(ns,key);
    if (ns === 'worker_health') wall = now+20;
    return row;
  };
  const ready = await getIntegrationReadiness(ctx,{brokerStatus:{connections:[],liveReleaseEnabled:true}});
  assert.equal(ready.worker.connected,false);
});

test('AI release evidence belongs only to the checked model and account configuration', async () => {
  for (const patch of [{OPENAI_API_KEY:'replacement'}, {PRODUCT_OPENAI_MODEL:'gpt-6.1-terra'}, {OPENAI_API_KEY:''}]) {
    const ctx = await fixture();
    assert.equal(ctx.readiness.ai.connected,true);
    Object.assign(ctx.env,patch);
    const ready = await getIntegrationReadiness(ctx,{brokerStatus:{connections:[],liveReleaseEnabled:true}});
    assert.equal(ready.ai.connected,false);
    assert.equal(ready.ai.freshness,'unavailable');
    assert.equal(ready.ai.reachable,null);
  }
  for (const ai of [{dataScope:null},{lastSuccessAt:now+1},{lastSuccessAt:now-86400000}]) {
    const ctx = await fixture({health:{ai}});
    assert.equal(ctx.readiness.ai.connected,false);
  }
});
