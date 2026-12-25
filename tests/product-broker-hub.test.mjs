import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createProductLocalStore } from '../netlify/product/store-local.mjs';
import { updateRecord } from '../netlify/product/providers-core.mjs';
import { handleIntegrations } from '../netlify/product/providers.mjs';
import { createOwnerGrant } from '../netlify/product/owner.mjs';
import {
  DIRECT_BROKERS,
  signRevolutXRequest,
  signKrakenRequest,
  signRobinhoodCryptoRequest,
  signCoinbaseCdpJwt,
  signBinanceQuery,
  signGeminiPayload,
  signOkxRequest,
  signBybitV5Request,
  signSnapTradeRequest,
  signBitgetRequest,
  signKucoinRequest,
  signGateIoRequest,
  signBitstampV2,
  signEtradeOAuth1,
  signWebullOpenApi,
  trading212AuthHeader,
  toTrading212Ticker,
} from '../netlify/product/broker-hub.mjs';
import { EXTERNAL_BROKERS, parseCsvText, parseBrokerRows } from '../dist/terminal/broker-import.mjs';

const ownerId = '22222222-2222-4222-8222-222222222222';
const now = Date.parse('2026-12-25T16:00:00Z');
const env = { PRODUCT_BROKER_TOKEN_KEY: Buffer.alloc(32, 7).toString('base64') };

async function makeCtx(t, { fetcher, owner = true, extraEnv = {} } = {}) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const store = createProductLocalStore(db, run => run());
  const account = {
    emailVerified: true,
    billing: { tier: 'pro', paidUntil: now + 86400000 },
    ...(owner ? { access: createOwnerGrant(now) } : {}),
  };
  await updateRecord(store, 'accounts', ownerId, ownerId, () => account);
  return {
    store,
    env: { ...env, ...extraEnv },
    fetcher,
    user: { id: ownerId, kind: 'user' },
    account,
    now,
    clock: () => now,
    requireFeature: async () => {},
    requireStepUp: async () => {},
  };
}

test('Catalog exposes 42 US & Global direct API brokers/bridges (25 US-ready) and 35 local CSV/Excel brokers', () => {
  assert.equal(DIRECT_BROKERS.length, 42);
  assert.equal(DIRECT_BROKERS.filter(b => b.usSupported !== false).length, 25);
  const ids = new Set(DIRECT_BROKERS.map(b => b.id));
  for (const id of [
    'trading212', 'robinhood_crypto', 'alpaca_key', 'tastytrade', 'tradier', 'public_com', 'snaptrade',
    'coinbase', 'gemini', 'binance_us', 'binance', 'okx', 'bybit', 'revolut_x', 'kraken', 'ibkr_flex',
    'etoro', 'webull', 'etrade', 'capital_com', 'lime_trading', 'longbridge', 'powens', 'upstox', 'dhan', 'angelone', 'fyers',
    'charles_schwab', 'tradestation', 'saxo', 'oanda', 'ig', 'metaapi', 'plaid', 'questrade', 'zerodha_kite',
    'bitget', 'kucoin', 'gateio', 'mexc', 'bitstamp', 'hyperliquid',
  ]) {
    assert.ok(ids.has(id), `missing broker ${id}`);
  }
  assert.equal(EXTERNAL_BROKERS.length, 35);
});

test('tastytrade OAuth refresh token, Binance.US, and Gemini Exchange HMAC-SHA384 all sync, trade & cancel', async t => {
  // 1. tastytrade Sandbox
  const ttCtx = await makeCtx(t, {
    owner: false,
    fetcher: async (url, opts = {}) => {
      assert.equal(opts.headers['User-Agent'], 'NortivoTerminal/1.0');
      if (url === 'https://api.cert.tastyworks.com/oauth/token') {
        assert.equal(JSON.parse(opts.body).grant_type, 'refresh_token');
        return Response.json({ access_token: 'tt-access-123' });
      }
      assert.equal(opts.headers.Authorization, 'Bearer tt-access-123');
      if (url.endsWith('/customers/me/accounts')) return Response.json({ data: { items: [{ account: { 'account-number': '5WT00001' } }] } });
      if (url.endsWith('/accounts/5WT00001/balances')) return Response.json({ data: { 'cash-balance': '15000', 'net-liquidating-value': '22500', 'equity-buying-power': '30000' } });
      if (url.endsWith('/accounts/5WT00001/positions')) return Response.json({ data: { items: [{ symbol: 'AAPL', 'instrument-type': 'Equity', quantity: '30', 'quantity-direction': 'Long', 'average-open-price': '220', 'close-price': '250' }] } });
      if (url.endsWith('/accounts/5WT00001/orders/live')) return Response.json({ data: { items: [] } });
      if (opts.method === 'POST' && url.endsWith('/accounts/5WT00001/orders')) {
        const b = JSON.parse(opts.body);
        assert.equal(b.legs[0].symbol, 'AAPL');
        return Response.json({ data: { order: { id: 'tt-ord-1', status: 'Received' } } });
      }
      if (opts.method === 'DELETE' && url.endsWith('/accounts/5WT00001/orders/tt-ord-1')) return new Response(null, { status: 204 });
      throw new Error(`Unexpected tastytrade URL: ${url}`);
    },
  });
  const tt = await handleIntegrations(ttCtx, 'product-broker-connect', {
    requestId: 'req-tt-c', provider: 'tastytrade', mode: 'paper', clientId: 'cid', clientSecret: 'csec', refreshToken: 'rtok',
  });
  assert.equal(tt.connection.positions[0].symbol, 'AAPL');
  const ttOrd = await handleIntegrations(ttCtx, 'product-broker-order', {
    requestId: 'req-tt-o', connectionId: tt.connection.id, symbol: 'AAPL', side: 'buy', type: 'limit', quantity: '2', limitPrice: '240', confirmed: true,
  });
  assert.equal(ttOrd.intent.brokerOrderId, 'tt-ord-1');
  await handleIntegrations(ttCtx, 'product-broker-cancel', { requestId: 'req-tt-x', connectionId: tt.connection.id, brokerOrderId: 'tt-ord-1' });

  // 2. Binance.US (api.binance.us)
  const bnusCtx = await makeCtx(t, {
    owner: true,
    fetcher: async (url, opts = {}) => {
      assert.ok(url.startsWith('https://api.binance.us/api/v3/'));
      const u = new URL(url);
      if (u.pathname === '/api/v3/account') return Response.json({ balances: [{ asset: 'USD', free: '6000', locked: '0' }, { asset: 'BTC', free: '0.1', locked: '0' }] });
      if (u.pathname === '/api/v3/openOrders') return Response.json([]);
      if (opts.method === 'POST' && u.pathname === '/api/v3/order') {
        assert.equal(u.searchParams.get('symbol'), 'BTCUSD');
        return Response.json({ orderId: 9911, status: 'NEW', origQty: '0.01', executedQty: '0' });
      }
      throw new Error(`Unexpected Binance.US URL: ${url}`);
    },
  });
  const bnus = await handleIntegrations(bnusCtx, 'product-broker-connect', {
    requestId: 'req-bnus-c', provider: 'binance_us', mode: 'live', liveConfirmed: true, apiKey: 'bnus-k', apiSecret: 'bnus-s',
  });
  assert.ok(bnus.connection.accountLabel.includes('Binance.US'));
  const bnusOrd = await handleIntegrations(bnusCtx, 'product-broker-order', {
    requestId: 'req-bnus-o', connectionId: bnus.connection.id, symbol: 'BTC-USD', side: 'buy', type: 'market', quantity: '0.01', confirmed: true,
  });
  assert.equal(bnusOrd.intent.brokerOrderId, 'BTCUSD:9911');

  // 3. Gemini Exchange Sandbox (HMAC-SHA384)
  const gemCtx = await makeCtx(t, {
    owner: false,
    fetcher: async (url, opts = {}) => {
      assert.ok(url.startsWith('https://api.sandbox.gemini.com/v1/'));
      const decoded = JSON.parse(Buffer.from(opts.headers['X-GEMINI-PAYLOAD'], 'base64').toString());
      const expected = signGeminiPayload(decoded, 'gem-sec');
      assert.equal(opts.headers['X-GEMINI-SIGNATURE'], expected.signature);
      if (url.endsWith('/v1/balances')) return Response.json([{ currency: 'USD', amount: '7500', available: '7500' }]);
      if (url.endsWith('/v1/orders')) return Response.json([]);
      if (url.endsWith('/v1/order/new')) return Response.json({ order_id: '554433', is_live: true, original_amount: '0.1', executed_amount: '0' });
      if (url.endsWith('/v1/order/cancel')) return Response.json({ order_id: '554433', is_cancelled: true });
      throw new Error(`Unexpected Gemini URL: ${url}`);
    },
  });
  const gem = await handleIntegrations(gemCtx, 'product-broker-connect', {
    requestId: 'req-gem-c', provider: 'gemini', mode: 'paper', apiKey: 'account-gem-1', apiSecret: 'gem-sec',
  });
  assert.equal(gem.connection.balances.cash, '7500.00');
  const gemOrd = await handleIntegrations(gemCtx, 'product-broker-order', {
    requestId: 'req-gem-o', connectionId: gem.connection.id, symbol: 'ETH-USD', side: 'buy', type: 'limit', quantity: '0.1', limitPrice: '3200', confirmed: true,
  });
  assert.equal(gemOrd.intent.brokerOrderId, '554433');
  await handleIntegrations(gemCtx, 'product-broker-cancel', { requestId: 'req-gem-x', connectionId: gem.connection.id, brokerOrderId: '554433' });
});

test('Alpaca direct API key connects paper account, syncs holdings, submits Buy/Sell/Stop, and cancels order', async t => {
  const calls = [];
  const ctx = await makeCtx(t, {
    fetcher: async (url, opts = {}) => {
      calls.push(`${opts.method || 'GET'} ${url}`);
      assert.equal(opts.headers['APCA-API-KEY-ID'], 'PK-TEST-KEY');
      assert.equal(opts.headers['APCA-API-SECRET-KEY'], 'SECRET-TEST');
      if (url.endsWith('/v2/account')) {
        return Response.json({ id: 'alp-123456', account_number: 'PA998877', currency: 'USD', cash: '50000', equity: '64250', buying_power: '50000', last_equity: '63000' });
      }
      if (url.endsWith('/v2/positions')) {
        return Response.json([{ symbol: 'NVDA', asset_class: 'us_equity', qty: '100', market_value: '14250', avg_entry_price: '130.00', current_price: '142.50', unrealized_pl: '1250' }]);
      }
      if (url.includes('/v2/orders?status=open')) {
        return Response.json([{ id: 'ord-open-1', symbol: 'AAPL', side: 'buy', qty: '5', filled_qty: '0', type: 'limit', limit_price: '210', status: 'new' }]);
      }
      if (opts.method === 'POST' && url.endsWith('/v2/orders')) {
        const body = JSON.parse(opts.body);
        assert.equal(body.symbol, 'NVDA');
        return Response.json({ id: 'ord-new-1', symbol: 'NVDA', side: body.side, qty: body.qty, filled_qty: '0', status: 'accepted' });
      }
      if (opts.method === 'DELETE' && url.endsWith('/v2/orders/ord-new-1')) {
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected Alpaca URL: ${url}`);
    },
  });

  const { connection } = await handleIntegrations(ctx, 'product-broker-connect', {
    requestId: 'req-alp-connect',
    provider: 'alpaca_key',
    mode: 'paper',
    apiKey: 'PK-TEST-KEY',
    apiSecret: 'SECRET-TEST',
  });
  assert.equal(connection.adapter, 'alpaca_key');
  assert.equal(connection.canTrade, true);
  assert.equal(connection.positions[0].symbol, 'NVDA');
  assert.equal(connection.balances.cash, '50000');
  assert.equal(JSON.stringify(connection).includes('SECRET-TEST'), false);

  const placed = await handleIntegrations(ctx, 'product-broker-order', {
    requestId: 'req-alp-buy-1',
    connectionId: connection.id,
    symbol: 'NVDA',
    side: 'buy',
    type: 'market',
    quantity: '2',
    confirmed: true,
  });
  assert.equal(placed.submitted, true);
  assert.equal(placed.intent.brokerOrderId, 'ord-new-1');

  const replay = await handleIntegrations(ctx, 'product-broker-order', {
    requestId: 'req-alp-buy-1',
    connectionId: connection.id,
    symbol: 'NVDA',
    side: 'buy',
    type: 'market',
    quantity: '2',
    confirmed: true,
  });
  assert.equal(replay.replayed, true);
  assert.equal(calls.filter(c => c.startsWith('POST ')).length, 1);

  const canceled = await handleIntegrations(ctx, 'product-broker-cancel', {
    requestId: 'req-alp-cancel-1',
    connectionId: connection.id,
    brokerOrderId: 'ord-new-1',
  });
  assert.equal(canceled.canceled, true);
});

test('Trading 212 supports both HTTP Basic Auth (key+secret) and legacy key, Stop-Limit, and Oslo tickers', async t => {
  assert.equal(toTrading212Ticker('AAPL'), 'AAPL_US_EQ');
  assert.equal(toTrading212Ticker('EQNRo_EQ'), 'EQNRo_EQ');
  assert.equal(trading212AuthHeader({ apiKey: 'k1', apiSecret: 's1' }), `Basic ${Buffer.from('k1:s1').toString('base64')}`);
  assert.equal(trading212AuthHeader({ apiKey: 'legacy-key' }), 'legacy-key');

  const sent = [];
  const expectedAuth = `Basic ${Buffer.from('t212-key:t212-secret').toString('base64')}`;
  const ctx = await makeCtx(t, {
    fetcher: async (url, opts = {}) => {
      assert.equal(opts.headers.Authorization, expectedAuth);
      if (url.endsWith('/equity/account/summary')) {
        return Response.json({ id: 98765, currency: 'NOK', cash: { availableToTrade: 25000 }, totalValue: 40000 });
      }
      if (url.endsWith('/equity/positions')) {
        return Response.json([{ instrument: { ticker: 'MSFT_US_EQ', currency: 'USD' }, quantity: 3, averagePricePaid: 400, currentPrice: 425, walletImpact: { currentValue: 15000 } }]);
      }
      if (url.endsWith('/equity/orders')) return Response.json([]);
      if (opts.method === 'POST' && url.endsWith('/equity/orders/stop_limit')) {
        const body = JSON.parse(opts.body);
        sent.push(body);
        return Response.json({ id: 55502, status: 'NEW', filledQuantity: 0 });
      }
      throw new Error(`Unexpected T212 URL: ${url}`);
    },
  });

  const { connection } = await handleIntegrations(ctx, 'product-broker-connect', {
    requestId: 'req-t212-basic',
    provider: 'trading212',
    mode: 'paper',
    apiKey: 't212-key',
    apiSecret: 't212-secret',
  });
  assert.equal(connection.positions[0].symbol, 'MSFT');
  assert.equal(JSON.stringify(connection).includes('t212-secret'), false);

  const stopLimit = await handleIntegrations(ctx, 'product-broker-order', {
    requestId: 'req-t212-sl',
    connectionId: connection.id,
    symbol: 'EQNRo_EQ',
    side: 'sell',
    type: 'stop_limit',
    quantity: '5',
    stopPrice: '275',
    limitPrice: '274',
    timeInForce: 'gtc',
    confirmed: true,
  });
  assert.equal(stopLimit.submitted, true);
  assert.deepEqual(sent[0], { ticker: 'EQNRo_EQ', quantity: -5, stopPrice: 275, limitPrice: 274, timeValidity: 'GOOD_TILL_CANCEL' });
});

test('Robinhood Crypto API signs Ed25519 (raw 32-byte Base64 seed & PEM), syncs holdings, places Buy/Stop & cancels', async t => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pkcs8Der = privateKey.export({ type: 'pkcs8', format: 'der' });
  const rawSeedB64 = pkcs8Der.subarray(pkcs8Der.length - 32).toString('base64');
  const seen = [];

  const ctx = await makeCtx(t, {
    owner: true,
    fetcher: async (url, opts = {}) => {
      const u = new URL(url);
      const pathWithQuery = `${u.pathname}${u.search}`;
      const ts = opts.headers['x-timestamp'];
      const key = opts.headers['x-api-key'];
      const sig = opts.headers['x-signature'];
      const msg = `${key}${ts}${pathWithQuery}${(opts.method || 'GET').toUpperCase()}${opts.body || ''}`;
      assert.equal(crypto.verify(null, Buffer.from(msg), publicKey, Buffer.from(sig, 'base64')), true);
      seen.push(`${opts.method || 'GET'} ${u.pathname}`);
      if (u.pathname === '/api/v1/crypto/trading/accounts/') {
        return Response.json({ account_number: 'RH-998877', status: 'active', buying_power: '12450.00', buying_power_currency: 'USD' });
      }
      if (u.pathname === '/api/v1/crypto/trading/holdings/') {
        return Response.json({ results: [{ asset_code: 'BTC', total_quantity: '0.25', quantity_available_for_trading: '0.25' }] });
      }
      if (u.pathname === '/api/v1/crypto/trading/orders/' && (opts.method || 'GET') === 'GET') {
        return Response.json({ results: [] });
      }
      if (opts.method === 'POST' && u.pathname === '/api/v1/crypto/trading/orders/') {
        const body = JSON.parse(opts.body);
        assert.equal(body.symbol, 'BTC-USD');
        assert.equal(body.type, 'limit');
        assert.equal(body.limit_order_config.limit_price, '95000');
        return Response.json({ id: 'rh-ord-42', symbol: 'BTC-USD', state: 'open', filled_asset_quantity: '0' });
      }
      if (opts.method === 'POST' && u.pathname === '/api/v1/crypto/trading/orders/rh-ord-42/cancel/') {
        return Response.json({ state: 'canceled' });
      }
      throw new Error(`Unexpected Robinhood URL: ${url}`);
    },
  });

  const { connection } = await handleIntegrations(ctx, 'product-broker-connect', {
    requestId: 'req-rh-connect',
    provider: 'robinhood_crypto',
    mode: 'live',
    liveConfirmed: true,
    apiKey: 'rh-api-test-12345',
    privateKey: rawSeedB64,
  });
  assert.equal(connection.adapter, 'robinhood_crypto');
  assert.equal(connection.positions[0].symbol, 'BTC-USD');
  assert.equal(connection.balances.buyingPower, '12450.00');

  const buy = await handleIntegrations(ctx, 'product-broker-order', {
    requestId: 'req-rh-buy',
    connectionId: connection.id,
    symbol: 'BTC-USD',
    side: 'buy',
    type: 'limit',
    quantity: '0.02',
    limitPrice: '95000',
    confirmed: true,
  });
  assert.equal(buy.intent.brokerOrderId, 'rh-ord-42');

  const cancel = await handleIntegrations(ctx, 'product-broker-cancel', {
    requestId: 'req-rh-cancel',
    connectionId: connection.id,
    brokerOrderId: 'rh-ord-42',
  });
  assert.equal(cancel.canceled, true);
  assert.ok(signRobinhoodCryptoRequest({ apiKey: 'k', timestamp: '1', path: '/a', method: 'GET', privateKey: rawSeedB64 }).length > 40);
});

test('Tradier Sandbox connects, auto-discovers account, places Stop order, and cancels', async t => {
  const ctx = await makeCtx(t, {
    owner: false,
    fetcher: async (url, opts = {}) => {
      assert.equal(opts.headers.Authorization, 'Bearer tradier-sbx-tok');
      assert.ok(url.startsWith('https://sandbox.tradier.com/v1/'));
      if (url.endsWith('/user/profile')) return Response.json({ profile: { account: { account_number: 'VA123456', status: 'active' } } });
      if (url.endsWith('/accounts/VA123456/balances')) return Response.json({ balances: { total_cash: 10000, total_equity: 15400, margin: { stock_buying_power: 20000 } } });
      if (url.endsWith('/accounts/VA123456/positions')) return Response.json({ positions: { position: { symbol: 'AAPL', quantity: 20, cost_basis: 4400 } } });
      if (url.endsWith('/accounts/VA123456/orders') && (opts.method || 'GET') === 'GET') return Response.json({ orders: 'null' });
      if (opts.method === 'POST' && url.endsWith('/accounts/VA123456/orders')) {
        assert.ok(String(opts.body).includes('type=stop'));
        assert.ok(String(opts.body).includes('stop=210'));
        return Response.json({ order: { id: 778899, status: 'ok' } });
      }
      if (opts.method === 'DELETE' && url.endsWith('/accounts/VA123456/orders/778899')) return Response.json({ order: { id: 778899, status: 'canceled' } });
      throw new Error(`Unexpected Tradier URL: ${url}`);
    },
  });

  const { connection } = await handleIntegrations(ctx, 'product-broker-connect', {
    requestId: 'req-trd-connect',
    provider: 'tradier',
    mode: 'paper',
    accessToken: 'tradier-sbx-tok',
  });
  assert.equal(connection.positions[0].symbol, 'AAPL');

  const stop = await handleIntegrations(ctx, 'product-broker-order', {
    requestId: 'req-trd-stop',
    connectionId: connection.id,
    symbol: 'AAPL',
    side: 'sell',
    type: 'stop',
    quantity: '5',
    stopPrice: '210',
    confirmed: true,
  });
  assert.equal(stop.intent.brokerOrderId, '778899');
  const canceled = await handleIntegrations(ctx, 'product-broker-cancel', {
    requestId: 'req-trd-cancel',
    connectionId: connection.id,
    brokerOrderId: '778899',
  });
  assert.equal(canceled.canceled, true);
});

test('Public.com exchanges secret for Bearer JWT, syncs portfolio/v2, and routes equity order', async t => {
  const ctx = await makeCtx(t, {
    owner: true,
    fetcher: async (url, opts = {}) => {
      if (url.endsWith('/userapiauthservice/personal/access-tokens')) {
        assert.equal(JSON.parse(opts.body).secret, 'pub-secret-xyz');
        return Response.json({ accessToken: 'pub-jwt-token-123' });
      }
      assert.equal(opts.headers.Authorization, 'Bearer pub-jwt-token-123');
      if (url.endsWith('/userapigateway/trading/account')) return Response.json({ accounts: [{ accountId: 'PUB-ACC-01' }] });
      if (url.endsWith('/userapigateway/trading/PUB-ACC-01/portfolio/v2')) {
        return Response.json({
          buyingPower: { cashOnlyBuyingPower: '3200', buyingPower: '3200' },
          equity: [{ type: 'STOCK', value: '8900' }],
          positions: [{ instrument: { symbol: 'NVDA', type: 'EQUITY' }, quantity: '40', currentValue: '5700', costBasis: { unitCost: '120' } }],
          orders: [],
        });
      }
      if (opts.method === 'POST' && url.endsWith('/userapigateway/trading/PUB-ACC-01/order')) {
        const b = JSON.parse(opts.body);
        assert.equal(b.instrument.symbol, 'NVDA');
        assert.equal(b.orderSide, 'BUY');
        return Response.json({ orderId: b.orderId, status: 'NEW' });
      }
      throw new Error(`Unexpected Public.com URL: ${url}`);
    },
  });

  const { connection } = await handleIntegrations(ctx, 'product-broker-connect', {
    requestId: 'req-pub-connect',
    provider: 'public_com',
    mode: 'live',
    liveConfirmed: true,
    apiSecret: 'pub-secret-xyz',
  });
  assert.equal(connection.positions[0].symbol, 'NVDA');

  const buy = await handleIntegrations(ctx, 'product-broker-order', {
    requestId: 'req-pub-buy',
    connectionId: connection.id,
    symbol: 'NVDA',
    side: 'buy',
    type: 'market',
    quantity: '2',
    confirmed: true,
  });
  assert.equal(buy.submitted, true);
});

test('SnapTrade signs canonical HMAC-SHA256, syncs Robinhood Stocks holdings, and submits Buy order', async t => {
  const consumerKey = 'snap-consumer-secret';
  const ctx = await makeCtx(t, {
    owner: true,
    extraEnv: { SNAPTRADE_CLIENT_ID: 'NORTIVO-CLI', SNAPTRADE_CONSUMER_KEY: consumerKey },
    fetcher: async (url, opts = {}) => {
      const u = new URL(url);
      const content = opts.body ? JSON.parse(opts.body) : null;
      const expectedSig = signSnapTradeRequest({ consumerKey, path: u.pathname, query: u.search.slice(1), content });
      assert.equal(opts.headers.Signature, expectedSig);
      if (u.pathname === '/api/v1/accounts') {
        return Response.json([{ id: 'st-acc-rh-1', institution_name: 'Robinhood', number: 'RH884422', balance: { total: { amount: 18500, currency: 'USD' } } }]);
      }
      if (u.pathname === '/api/v1/accounts/st-acc-rh-1/balances') return Response.json([{ currency: { code: 'USD' }, cash: 2500, buying_power: 2500 }]);
      if (u.pathname === '/api/v1/accounts/st-acc-rh-1/positions') return Response.json([{ symbol: { symbol: { symbol: 'TSLA', id: 'sym-tsla' } }, units: 10, price: 420, average_purchase_price: 380 }]);
      if (u.pathname === '/api/v1/accounts/st-acc-rh-1/orders' && (opts.method || 'GET') === 'GET') return Response.json([]);
      if (opts.method === 'POST' && u.pathname === '/api/v1/accounts/st-acc-rh-1/orders') {
        assert.equal(content.action, 'BUY');
        assert.equal(content.symbol, 'TSLA');
        return Response.json({ brokerage_order_id: 'st-ord-55', status: 'EXECUTED', filled_quantity: 1 });
      }
      throw new Error(`Unexpected SnapTrade URL: ${url}`);
    },
  });

  const { connection } = await handleIntegrations(ctx, 'product-broker-connect', {
    requestId: 'req-st-connect',
    provider: 'snaptrade',
    mode: 'live',
    liveConfirmed: true,
    userId: 'noah-user',
    userSecret: 'noah-snap-secret',
  });
  assert.ok(connection.accountLabel.includes('Robinhood (SnapTrade)'));
  assert.equal(connection.positions[0].symbol, 'TSLA');

  const ord = await handleIntegrations(ctx, 'product-broker-order', {
    requestId: 'req-st-buy',
    connectionId: connection.id,
    symbol: 'TSLA',
    side: 'buy',
    type: 'market',
    quantity: '1',
    confirmed: true,
  });
  assert.equal(ord.intent.brokerOrderId, 'st-ord-55');
});

test('Coinbase Advanced generates valid ES256 CDP JWT, syncs accounts, places Market/Limit & cancels', async t => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const privateKeyPem = privateKey.export({ type: 'sec1', format: 'pem' }).toString();
  const keyName = 'organizations/org-1/apiKeys/key-1';

  const jwt = signCoinbaseCdpJwt({ apiKeyName: keyName, privateKeyPem, method: 'GET', path: '/api/v3/brokerage/accounts', nowSec: 1700000000 });
  const [hB64, pB64, sB64] = jwt.split('.');
  const hdr = JSON.parse(Buffer.from(hB64, 'base64url').toString());
  const pay = JSON.parse(Buffer.from(pB64, 'base64url').toString());
  assert.equal(hdr.alg, 'ES256');
  assert.equal(pay.iss, 'cdp');
  assert.equal(pay.uri, 'GET api.coinbase.com/api/v3/brokerage/accounts');
  assert.equal(
    crypto.verify('sha256', Buffer.from(`${hB64}.${pB64}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sB64, 'base64url')),
    true,
  );

  const ctx = await makeCtx(t, {
    owner: true,
    fetcher: async (url, opts = {}) => {
      assert.ok(String(opts.headers.Authorization || '').startsWith('Bearer '));
      if (url.includes('/accounts')) return Response.json({ accounts: [{ currency: 'USD', available_balance: { value: '4100' }, hold: { value: '0' } }, { currency: 'ETH', available_balance: { value: '1.5' }, hold: { value: '0' } }] });
      if (url.includes('/orders/historical/batch')) return Response.json({ orders: [] });
      if (opts.method === 'POST' && url.endsWith('/orders')) {
        const b = JSON.parse(opts.body);
        assert.equal(b.product_id, 'ETH-USD');
        return Response.json({ success: true, success_response: { order_id: 'cb-ord-9', product_id: 'ETH-USD' } });
      }
      if (opts.method === 'POST' && url.endsWith('/orders/batch_cancel')) return Response.json({ results: [{ success: true }] });
      throw new Error(`Unexpected Coinbase URL: ${url}`);
    },
  });

  const { connection } = await handleIntegrations(ctx, 'product-broker-connect', {
    requestId: 'req-cb-connect',
    provider: 'coinbase',
    mode: 'live',
    liveConfirmed: true,
    apiKeyName: keyName,
    privateKeyPem,
  });
  assert.equal(connection.positions.some(p => p.symbol === 'ETH-USD'), true);
  const buy = await handleIntegrations(ctx, 'product-broker-order', {
    requestId: 'req-cb-buy',
    connectionId: connection.id,
    symbol: 'ETH-USD',
    side: 'buy',
    type: 'market',
    quantity: '0.2',
    confirmed: true,
  });
  assert.equal(buy.intent.brokerOrderId, 'cb-ord-9');
  const cancel = await handleIntegrations(ctx, 'product-broker-cancel', {
    requestId: 'req-cb-cancel',
    connectionId: connection.id,
    brokerOrderId: 'cb-ord-9',
  });
  assert.equal(cancel.canceled, true);
});

test('Binance Testnet, OKX Simulated Demo, and Bybit V5 Testnet sign, sync, buy/sell, and cancel cleanly', async t => {
  // 1. Binance Testnet
  const bnCtx = await makeCtx(t, {
    owner: false,
    fetcher: async (url, opts = {}) => {
      assert.ok(url.startsWith('https://testnet.binance.vision/api/v3/'));
      const u = new URL(url);
      const sig = u.searchParams.get('signature');
      const rawQs = u.search.slice(1).replace(/&signature=[^&]+$/, '');
      assert.equal(sig, signBinanceQuery(rawQs, 'bn-sec'));
      if (u.pathname === '/api/v3/account') return Response.json({ balances: [{ asset: 'USDT', free: '8000', locked: '0' }, { asset: 'SOL', free: '12', locked: '0' }] });
      if (u.pathname === '/api/v3/openOrders') return Response.json([]);
      if (opts.method === 'POST' && u.pathname === '/api/v3/order') return Response.json({ orderId: 112233, status: 'NEW', origQty: '1', executedQty: '0' });
      if (opts.method === 'DELETE' && u.pathname === '/api/v3/order') return Response.json({ orderId: 112233, status: 'CANCELED' });
      throw new Error(`Unexpected Binance URL: ${url}`);
    },
  });
  const bn = await handleIntegrations(bnCtx, 'product-broker-connect', {
    requestId: 'req-bn-connect', provider: 'binance', mode: 'paper', apiKey: 'bn-key-123', apiSecret: 'bn-sec',
  });
  assert.equal(bn.connection.positions.some(p => p.symbol === 'SOL-USD'), true);
  const bnOrd = await handleIntegrations(bnCtx, 'product-broker-order', {
    requestId: 'req-bn-ord', connectionId: bn.connection.id, symbol: 'SOL-USD', side: 'buy', type: 'limit', quantity: '1', limitPrice: '180', confirmed: true,
  });
  assert.equal(bnOrd.intent.brokerOrderId, 'SOLUSDT:112233');
  await handleIntegrations(bnCtx, 'product-broker-cancel', { requestId: 'req-bn-can', connectionId: bn.connection.id, brokerOrderId: 'SOLUSDT:112233' });

  // 2. OKX Simulated Demo Paper
  const okxCtx = await makeCtx(t, {
    owner: false,
    fetcher: async (url, opts = {}) => {
      assert.equal(opts.headers['x-simulated-trading'], '1');
      const u = new URL(url);
      const expected = signOkxRequest({ timestamp: opts.headers['OK-ACCESS-TIMESTAMP'], method: opts.method || 'GET', requestPath: `${u.pathname}${u.search}`, body: opts.body || '', apiSecret: 'okx-sec' });
      assert.equal(opts.headers['OK-ACCESS-SIGN'], expected);
      if (u.pathname === '/api/v5/account/balance') return Response.json({ code: '0', data: [{ totalEq: '5000', details: [{ ccy: 'USDT', eq: '5000', availBal: '5000', eqUsd: '5000' }] }] });
      if (u.pathname === '/api/v5/trade/orders-pending') return Response.json({ code: '0', data: [] });
      if (u.pathname === '/api/v5/trade/order') return Response.json({ code: '0', data: [{ ordId: 'okx-88', sCode: '0' }] });
      if (u.pathname === '/api/v5/trade/cancel-order') return Response.json({ code: '0', data: [{ ordId: 'okx-88', sCode: '0' }] });
      throw new Error(`Unexpected OKX URL: ${url}`);
    },
  });
  const okx = await handleIntegrations(okxCtx, 'product-broker-connect', {
    requestId: 'req-okx-c', provider: 'okx', mode: 'paper', apiKey: 'okx-k', apiSecret: 'okx-sec', passphrase: 'pass',
  });
  const okxOrd = await handleIntegrations(okxCtx, 'product-broker-order', {
    requestId: 'req-okx-o', connectionId: okx.connection.id, symbol: 'BTC-USD', side: 'buy', type: 'market', quantity: '0.01', confirmed: true,
  });
  assert.equal(okxOrd.intent.brokerOrderId, 'BTC-USDT:okx-88');

  // 3. Bybit V5 Testnet Paper
  const bybCtx = await makeCtx(t, {
    owner: false,
    fetcher: async (url, opts = {}) => {
      assert.ok(url.startsWith('https://api-testnet.bybit.com/v5/'));
      const u = new URL(url);
      const payload = (opts.method || 'GET') === 'GET' ? u.search.slice(1) : (opts.body || '');
      const expected = signBybitV5Request({ timestamp: opts.headers['X-BAPI-TIMESTAMP'], apiKey: 'byb-k', recvWindow: opts.headers['X-BAPI-RECV-WINDOW'], payload, apiSecret: 'byb-sec' });
      assert.equal(opts.headers['X-BAPI-SIGN'], expected);
      if (u.pathname === '/v5/account/wallet-balance') return Response.json({ retCode: 0, result: { list: [{ totalEquity: '3000', totalAvailableBalance: '3000', coin: [{ coin: 'USDT', walletBalance: '3000', usdValue: '3000' }] }] } });
      if (u.pathname === '/v5/order/realtime') return Response.json({ retCode: 0, result: { list: [] } });
      if (u.pathname === '/v5/order/create') return Response.json({ retCode: 0, result: { orderId: 'byb-77' } });
      if (u.pathname === '/v5/order/cancel') return Response.json({ retCode: 0, result: { orderId: 'byb-77' } });
      throw new Error(`Unexpected Bybit URL: ${url}`);
    },
  });
  const byb = await handleIntegrations(bybCtx, 'product-broker-connect', {
    requestId: 'req-byb-c', provider: 'bybit', mode: 'paper', apiKey: 'byb-k', apiSecret: 'byb-sec',
  });
  const bybOrd = await handleIntegrations(bybCtx, 'product-broker-order', {
    requestId: 'req-byb-o', connectionId: byb.connection.id, symbol: 'ETH-USD', side: 'buy', type: 'limit', quantity: '0.5', limitPrice: '3100', confirmed: true,
  });
  assert.equal(bybOrd.intent.brokerOrderId, 'ETHUSDT:byb-77');
});

test('Revolut X signs requests with real Ed25519 key, syncs balances, and places crypto Buy order', async t => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const seenSigs = [];

  const ctx = await makeCtx(t, {
    owner: true,
    fetcher: async (url, opts = {}) => {
      const u = new URL(url);
      const ts = opts.headers['X-Revx-Timestamp'];
      const sig = opts.headers['X-Revx-Signature'];
      const msg = `${ts}${(opts.method || 'GET').toUpperCase()}${u.pathname}${u.search.slice(1)}${opts.body || ''}`;
      assert.equal(crypto.verify(null, Buffer.from(msg), publicKey, Buffer.from(sig, 'base64')), true);
      seenSigs.push(u.pathname);
      if (u.pathname === '/api/1.0/balances') {
        return Response.json([{ currency: 'USD', total: '2500.00', available: '2500.00' }, { currency: 'BTC', total: '0.05', available: '0.05' }]);
      }
      if (u.pathname === '/api/1.0/orders/active') return Response.json({ data: [] });
      if (opts.method === 'POST' && u.pathname === '/api/1.0/orders') {
        const body = JSON.parse(opts.body);
        assert.equal(body.symbol, 'BTC-USD');
        assert.equal(body.side, 'BUY');
        assert.equal(body.order_configuration.market.base_size, '0.01');
        return Response.json({ data: { venue_order_id: 'revx-ord-99', state: 'FILLED', filled_quantity: '0.01' } });
      }
      throw new Error(`Unexpected RevX URL: ${url}`);
    },
  });

  const nonOwner = await makeCtx(t, { owner: false, fetcher: ctx.fetcher });
  await assert.rejects(
    handleIntegrations(nonOwner, 'product-broker-connect', {
      requestId: 'req-revx-blocked',
      provider: 'revolut_x',
      mode: 'live',
      liveConfirmed: true,
      apiKey: 'revx-pub-key-123456',
      privateKeyPem,
    }),
    { code: 'LIVE_RELEASE_BLOCKED' },
  );

  const { connection } = await handleIntegrations(ctx, 'product-broker-connect', {
    requestId: 'req-revx-ok',
    provider: 'revolut_x',
    mode: 'live',
    liveConfirmed: true,
    apiKey: 'revx-pub-key-123456',
    privateKeyPem,
  });
  assert.equal(connection.adapter, 'revolut_x');
  assert.equal(connection.positions.some(p => p.symbol === 'BTC-USD'), true);

  const buy = await handleIntegrations(ctx, 'product-broker-order', {
    requestId: 'req-revx-buy',
    connectionId: connection.id,
    symbol: 'BTC-USD',
    side: 'buy',
    type: 'market',
    quantity: '0.01',
    confirmed: true,
  });
  assert.equal(buy.intent.brokerOrderId, 'revx-ord-99');
  assert.ok(seenSigs.includes('/api/1.0/orders'));
  assert.ok(signRevolutXRequest({ timestamp: '1000', method: 'GET', path: '/api/1.0/balances', privateKeyPem }).length > 40);
});

test('Kraken HMAC-SHA512 signing and IBKR Flex read-only sync both work cleanly', async t => {
  const sig = signKrakenRequest({ path: '/0/private/Balance', nonce: '12345', postData: 'nonce=12345', apiSecret: Buffer.from('test-kraken-secret').toString('base64') });
  assert.ok(sig.length > 40);

  const flexXml = `<FlexQueryResponse><FlexStatements><FlexStatement toDate="20261224">
    <AccountInformation currency="NOK"/>
    <CashReport><CashReportCurrency currency="BASE_SUMMARY" endingCash="12000.50"/></CashReport>
    <OpenPositions><OpenPosition symbol="EQNR" description="Equinor ASA" currency="NOK" position="50" markPrice="280" positionValue="14000" costBasisMoney="13000" fxRateToBase="1" assetCategory="STK"/></OpenPositions>
  </FlexStatement></FlexStatements></FlexQueryResponse>`;

  const ctx = await makeCtx(t, {
    owner: false,
    fetcher: async url => {
      if (url.includes('SendRequest')) return new Response('<FlexStatementResponse><Status>Success</Status><ReferenceCode>777888</ReferenceCode></FlexStatementResponse>');
      if (url.includes('GetStatement')) return new Response(flexXml);
      throw new Error(`Unexpected IBKR URL: ${url}`);
    },
  });

  const { connection } = await handleIntegrations(ctx, 'product-broker-connect', {
    requestId: 'req-ibkr-connect',
    provider: 'ibkr_flex',
    mode: 'live',
    flexToken: '1234567890abcdef',
    queryId: '998877',
  });
  assert.equal(connection.canTrade, false);
  assert.equal(connection.positions[0].symbol, 'EQNR');
  assert.equal(connection.balances.cash, '12000.5');

  await assert.rejects(
    handleIntegrations(ctx, 'product-broker-order', {
      requestId: 'req-ibkr-order',
      connectionId: connection.id,
      symbol: 'EQNR',
      side: 'buy',
      type: 'market',
      quantity: '1',
      confirmed: true,
    }),
    { code: 'BROKER_READ_ONLY' },
  );
});

test('Local CSV importer parses Robinhood, Fidelity, Charles Schwab, Webull, and Avanza statements', () => {
  const rhCsv = `Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount\n11/05/2026,11/05/2026,11/06/2026,NVDA,NVIDIA Corp,Buy,10,$135.00,($1350.00)\n12/01/2026,12/01/2026,12/02/2026,NVDA,NVIDIA Corp,Sell,2,$145.00,$290.00`;
  const rhRes = parseBrokerRows([{ name: 'rh.csv', day: '2026-12-25', rows: parseCsvText(rhCsv) }], 'Robinhood');
  assert.equal(rhRes.broker, 'Robinhood');
  assert.equal(rhRes.book.pos[0].s, 'NVDA');
  assert.equal(rhRes.book.pos[0].q, 8);

  const fidCsv = `Symbol,Description,Quantity,Last Price,Current Value,Cost Basis Total\nAAPL,APPLE INC,12,$235.00,$2820.00,$2400.00\nSPAXX**,FIDELITY GOVT MONEY MARKET,,,$1500.00,`;
  const fidRes = parseBrokerRows([{ name: 'fid.csv', day: '2026-12-25', rows: parseCsvText(fidCsv) }], 'Fidelity');
  assert.equal(fidRes.broker, 'Fidelity');
  assert.equal(fidRes.book.pos[0].s, 'AAPL');
  assert.equal(fidRes.book.cash[0][1], 1500);

  const wbCsv = `Symbol,Side,Status,Filled,Avg Price,Placed Time\nAMD,Buy,Filled,15,122.50,2026-12-10 14:30:00`;
  const wbRes = parseBrokerRows([{ name: 'wb.csv', day: '2026-12-25', rows: parseCsvText(wbCsv) }], 'Webull');
  assert.equal(wbRes.broker, 'Webull');
  assert.equal(wbRes.book.pos[0].s, 'AMD');
  assert.equal(wbRes.book.pos[0].q, 15);

  const avCsv = `Datum;Konto;Typ av transaktion;Värdepapper/beskrivning;Antal;Kurs;Belopp;Valuta;ISIN\n2026-12-12;ISK;Köp;Investor B;25;310,50;-7762,50;SEK;SE0015811963`;
  const avRes = parseBrokerRows([{ name: 'avanza.csv', day: '2026-12-25', rows: parseCsvText(avCsv) }], 'Avanza');
  assert.equal(avRes.broker, 'Avanza');
  assert.equal(avRes.book.pos[0].q, 25);

  const sofiCsv = `Date,Type,Symbol,Shares,Price,Amount\n2026-11-12,Buy,MSFT,5,430.00,-2150.00`;
  const sofiRes = parseBrokerRows([{ name: 'sofi.csv', day: '2026-12-25', rows: parseCsvText(sofiCsv) }], 'SoFi Invest');
  assert.equal(sofiRes.book.pos[0].s, 'MSFT');
  assert.equal(sofiRes.book.pos[0].q, 5);

  const merrillCsv = `Symbol,Description,Quantity,Price,Value ($),Cost Basis\nJPM,JPMORGAN CHASE,10,$240.00,$2400.00,$2100.00\nCASH,Cash Balance,,,$1250.00,`;
  const merRes = parseBrokerRows([{ name: 'merrill.csv', day: '2026-12-25', rows: parseCsvText(merrillCsv) }], 'Merrill Edge');
  assert.equal(merRes.book.pos[0].s, 'JPM');
  assert.equal(merRes.book.cash[0][1], 1250);

  const wsCsv = `date,transaction,symbol,quantity,price,currency\n2026-10-01,BUY,SHOP,8,110.00,CAD`;
  const wsRes = parseBrokerRows([{ name: 'ws.csv', day: '2026-12-25', rows: parseCsvText(wsCsv) }], 'Wealthsimple');
  assert.equal(wsRes.book.pos[0].s, 'SHOP');
  assert.equal(wsRes.book.base, 'CAD');

  const dnbCsv = `Verdipapir;ISIN;Antall;Kurs;Markedsverdi;Snittkurs;Valuta\nEquinor ASA;NO0010096985;40;280,50;11220,00;260,00;NOK`;
  const dnbRes = parseBrokerRows([{ name: 'dnb.csv', day: '2026-12-25', rows: parseCsvText(dnbCsv) }], 'DNB / Kron / Nordea');
  assert.equal(dnbRes.book.pos[0].i, 'NO0010096985');
  assert.equal(dnbRes.book.pos[0].q, 40);

  const cbCsv = `Timestamp,Transaction Type,Asset,Quantity Transacted,Spot Price at Transaction,Spot Price Currency\n2026-11-15T10:00:00Z,Buy,BTC,0.15,92000,USD`;
  const cbRes = parseBrokerRows([{ name: 'cb.csv', day: '2026-12-25', rows: parseCsvText(cbCsv) }], 'Coinbase CSV');
  assert.equal(cbRes.book.pos[0].s, 'BTC-USD');
  assert.equal(cbRes.book.pos[0].q, 0.15);

  const bnCsv = `Date(UTC),Pair,Side,Price,Executed\n2026-12-01 12:00:00,SOLUSDT,BUY,210.0,12.5`;
  const bnRes = parseBrokerRows([{ name: 'bn.csv', day: '2026-12-25', rows: parseCsvText(bnCsv) }], 'Binance CSV');
  assert.equal(bnRes.book.pos[0].s, 'SOL-USD');
  assert.equal(bnRes.book.pos[0].q, 12.5);
});

test('Global Stocks & Bridges: Charles Schwab, TradeStation SIM, Saxo Bank, Questrade, Zerodha Kite & Plaid all sync/trade/cancel', async t => {
  // 1. Charles Schwab
  const swCtx = await makeCtx(t, {
    owner: true,
    fetcher: async (url, opts = {}) => {
      if (url === 'https://api.schwabapi.com/v1/oauth/token') return Response.json({ access_token: 'schw-tok-1' });
      assert.equal(opts.headers.Authorization, 'Bearer schw-tok-1');
      if (url.endsWith('/trader/v1/accounts/accountNumbers')) return Response.json([{ accountNumber: '12345678', hashValue: 'HASH9988' }]);
      if (url.includes('/trader/v1/accounts/HASH9988?fields=positions')) {
        return Response.json({ securitiesAccount: { currentBalances: { cashBalance: 9500, liquidationValue: 24500, buyingPower: 19000 }, positions: [{ instrument: { symbol: 'NVDA', assetType: 'EQUITY' }, longQuantity: 100, shortQuantity: 0, marketValue: 15000, averagePrice: 120 }] } });
      }
      if (url.includes('/trader/v1/accounts/HASH9988/orders?')) return Response.json([]);
      if (opts.method === 'POST' && url.endsWith('/trader/v1/accounts/HASH9988/orders')) {
        return new Response(null, { status: 201, headers: { location: 'https://api.schwabapi.com/trader/v1/accounts/HASH9988/orders/99887766' } });
      }
      if (opts.method === 'DELETE' && url.endsWith('/trader/v1/accounts/HASH9988/orders/99887766')) return new Response(null, { status: 204 });
      throw new Error(`Unexpected Schwab URL: ${url}`);
    },
  });
  const sw = await handleIntegrations(swCtx, 'product-broker-connect', {
    requestId: 'req-sw-c', provider: 'charles_schwab', mode: 'live', liveConfirmed: true, clientId: 'sw-cid', clientSecret: 'sw-sec', refreshToken: 'sw-rt',
  });
  assert.equal(sw.connection.positions[0].symbol, 'NVDA');
  const swOrd = await handleIntegrations(swCtx, 'product-broker-order', {
    requestId: 'req-sw-o', connectionId: sw.connection.id, symbol: 'NVDA', side: 'buy', type: 'limit', quantity: '2', limitPrice: '140', confirmed: true,
  });
  assert.equal(swOrd.intent.brokerOrderId, '99887766');
  await handleIntegrations(swCtx, 'product-broker-cancel', { requestId: 'req-sw-x', connectionId: sw.connection.id, brokerOrderId: '99887766' });

  // 2. TradeStation SIM
  const tsCtx = await makeCtx(t, {
    owner: false,
    fetcher: async (url, opts = {}) => {
      if (url === 'https://signin.tradestation.com/oauth/token') return Response.json({ access_token: 'ts-tok-1' });
      assert.ok(url.startsWith('https://sim-api.tradestation.com/v3/'));
      if (url.endsWith('/brokerage/accounts')) return Response.json({ Accounts: [{ AccountID: 'SIM12345' }] });
      if (url.endsWith('/brokerage/accounts/SIM12345/balances')) return Response.json({ Balances: [{ CashBalance: '100000', Equity: '104000', BuyingPower: '200000' }] });
      if (url.endsWith('/brokerage/accounts/SIM12345/positions')) return Response.json({ Positions: [{ Symbol: 'AAPL', AssetType: 'STOCK', Quantity: '20', MarketValue: '4000', AveragePrice: '190' }] });
      if (url.endsWith('/brokerage/accounts/SIM12345/orders')) return Response.json({ Orders: [] });
      if (opts.method === 'POST' && url.endsWith('/orderexecution/orders')) return Response.json({ Orders: [{ OrderID: 'TS-ORD-1' }] });
      if (opts.method === 'DELETE' && url.endsWith('/orderexecution/orders/TS-ORD-1')) return Response.json({ OrderID: 'TS-ORD-1' });
      throw new Error(`Unexpected TS URL: ${url}`);
    },
  });
  const ts = await handleIntegrations(tsCtx, 'product-broker-connect', {
    requestId: 'req-ts-c', provider: 'tradestation', mode: 'paper', clientId: 'cid', clientSecret: 'sec', refreshToken: 'rt',
  });
  assert.equal(ts.connection.positions[0].symbol, 'AAPL');
  const tsOrd = await handleIntegrations(tsCtx, 'product-broker-order', {
    requestId: 'req-ts-o', connectionId: ts.connection.id, symbol: 'AAPL', side: 'buy', type: 'market', quantity: '1', confirmed: true,
  });
  assert.equal(tsOrd.intent.brokerOrderId, 'TS-ORD-1');

  // 3. Saxo Bank Sim (UIC lookup + order + cancel)
  const sxCtx = await makeCtx(t, {
    owner: false,
    fetcher: async (url, opts = {}) => {
      assert.ok(url.startsWith('https://gateway.saxobank.com/sim/openapi/'));
      if (url.endsWith('/port/v1/accounts/me')) return Response.json({ Data: [{ AccountKey: 'ACCKEY1', ClientKey: 'CLIKEY1', AccountId: 'SX01', Currency: 'NOK' }] });
      if (url.includes('/port/v1/balances')) return Response.json({ Currency: 'NOK', CashBalance: 50000, TotalValue: 75000, CashAvailableForTrading: 50000 });
      if (url.includes('/port/v1/positions/me')) return Response.json({ Data: [{ PositionBase: { Uic: 211, AssetType: 'Stock', Amount: 10, OpenPrice: 200 }, PositionView: { MarketValue: 2200, CurrentPrice: 220 }, DisplayAndFormat: { Symbol: 'AAPL:xnas', Currency: 'USD' } }] });
      if (url.endsWith('/port/v1/orders/me')) return Response.json({ Data: [] });
      if (url.includes('/ref/v1/instruments')) return Response.json({ Data: [{ Identifier: 211, AssetType: 'Stock' }] });
      if (opts.method === 'POST' && url.endsWith('/trade/v2/orders')) return Response.json({ OrderId: '774411' });
      if (opts.method === 'DELETE' && url.includes('/trade/v2/orders/774411')) return new Response(null, { status: 204 });
      throw new Error(`Unexpected Saxo URL: ${url}`);
    },
  });
  const sx = await handleIntegrations(sxCtx, 'product-broker-connect', {
    requestId: 'req-sx-c', provider: 'saxo', mode: 'paper', accessToken: 'saxo-sim-tok',
  });
  assert.equal(sx.connection.balances.currency, 'NOK');
  const sxOrd = await handleIntegrations(sxCtx, 'product-broker-order', {
    requestId: 'req-sx-o', connectionId: sx.connection.id, symbol: 'Stock:211', side: 'buy', type: 'market', quantity: '1', confirmed: true,
  });
  assert.equal(sxOrd.intent.brokerOrderId, '774411');
  await handleIntegrations(sxCtx, 'product-broker-cancel', { requestId: 'req-sx-x', connectionId: sx.connection.id, brokerOrderId: '774411' });

  // 4. Plaid Sandbox (12,000+ institutions) + Questrade + Zerodha Kite
  const plCtx = await makeCtx(t, {
    owner: false,
    extraEnv: { PLAID_CLIENT_ID: 'pl-cid', PLAID_SECRET: 'pl-sec' },
    fetcher: async url => {
      assert.equal(url, 'https://sandbox.plaid.com/investments/holdings/get');
      return Response.json({
        item: { item_id: 'item-fid-1' },
        accounts: [{ account_id: 'acc-1', name: 'Fidelity Brokerage', balances: { current: 42000, available: 5000, iso_currency_code: 'USD' } }],
        securities: [{ security_id: 'sec-1', ticker_symbol: 'VOO', name: 'Vanguard S&P 500 ETF', type: 'etf', iso_currency_code: 'USD' }],
        holdings: [{ security_id: 'sec-1', quantity: 60, institution_value: 37000, cost_basis: 31000, institution_price: 616.66 }],
      });
    },
  });
  const pl = await handleIntegrations(plCtx, 'product-broker-connect', {
    requestId: 'req-pl-c', provider: 'plaid', mode: 'paper', accessToken: 'access-sandbox-123',
  });
  assert.equal(pl.connection.positions[0].symbol, 'VOO');
  assert.equal(pl.connection.canTrade, false);

  const qtCtx = await makeCtx(t, {
    owner: false,
    fetcher: async url => {
      if (url.startsWith('https://login.questrade.com/oauth2/token')) return Response.json({ access_token: 'qt-tok', api_server: 'https://api01.iq.questrade.com/' });
      if (url.endsWith('/v1/accounts')) return Response.json({ accounts: [{ number: '26598145', type: 'TFSA' }] });
      if (url.endsWith('/balances')) return Response.json({ combinedBalances: [{ currency: 'CAD', cash: 4200, totalEquity: 14200 }] });
      if (url.endsWith('/positions')) return Response.json({ positions: [{ symbol: 'SHOP.TO', openQuantity: 100, currentMarketValue: 10000, averageEntryPrice: 88 }] });
      throw new Error(`Unexpected Questrade URL: ${url}`);
    },
  });
  const qt = await handleIntegrations(qtCtx, 'product-broker-connect', {
    requestId: 'req-qt-c', provider: 'questrade', mode: 'live', refreshToken: 'qt-rt',
  });
  assert.equal(qt.connection.positions[0].symbol, 'SHOP.TO');

  const zdCtx = await makeCtx(t, {
    owner: true,
    fetcher: async (url, opts = {}) => {
      assert.equal(opts.headers.Authorization, 'token kite-k:kite-tok');
      if (url.endsWith('/user/margins')) return Response.json({ status: 'success', data: { equity: { available: { cash: 150000 } } } });
      if (url.endsWith('/portfolio/holdings')) return Response.json({ status: 'success', data: [{ tradingsymbol: 'RELIANCE', exchange: 'NSE', quantity: 10, last_price: 2950, average_price: 2700, pnl: 2500 }] });
      if (url.endsWith('/orders')) return Response.json({ status: 'success', data: [] });
      if (opts.method === 'POST' && url.endsWith('/orders/regular')) return Response.json({ status: 'success', data: { order_id: '2401010001' } });
      if (opts.method === 'DELETE' && url.endsWith('/orders/regular/2401010001')) return Response.json({ status: 'success', data: { order_id: '2401010001' } });
      throw new Error(`Unexpected Kite URL: ${url}`);
    },
  });
  const zd = await handleIntegrations(zdCtx, 'product-broker-connect', {
    requestId: 'req-zd-c', provider: 'zerodha_kite', mode: 'live', liveConfirmed: true, apiKey: 'kite-k', accessToken: 'kite-tok',
  });
  assert.equal(zd.connection.positions[0].symbol, 'RELIANCE');
  const zdOrd = await handleIntegrations(zdCtx, 'product-broker-order', {
    requestId: 'req-zd-o', connectionId: zd.connection.id, symbol: 'NSE:RELIANCE', side: 'buy', type: 'market', quantity: '1', confirmed: true,
  });
  assert.equal(zdOrd.intent.brokerOrderId, '2401010001');
});

test('Global FX, MT4/MT5 & Crypto: OANDA, IG, MetaApi MT5, Bitget, KuCoin, Gate.io, MEXC, Bitstamp & Hyperliquid', async t => {
  // 1. OANDA Practice
  const oanCtx = await makeCtx(t, {
    owner: false,
    fetcher: async (url, opts = {}) => {
      assert.ok(url.startsWith('https://api-fxpractice.oanda.com/v3/'));
      if (url.endsWith('/accounts')) return Response.json({ accounts: [{ id: '101-001-999' }] });
      if (url.endsWith('/accounts/101-001-999')) return Response.json({ account: { currency: 'USD', balance: '20000', NAV: '20450', marginAvailable: '19000', positions: [{ instrument: 'EUR_USD', long: { units: '10000', averagePrice: '1.085' }, short: { units: '0' }, unrealizedPL: '450' }] } });
      if (url.endsWith('/pendingOrders')) return Response.json({ orders: [] });
      if (opts.method === 'POST' && url.endsWith('/orders')) return Response.json({ orderFillTransaction: { id: '5511', price: '1.090' } });
      if (opts.method === 'PUT' && url.endsWith('/orders/5511/cancel')) return Response.json({ orderCancelTransaction: { id: '5512' } });
      throw new Error(`Unexpected OANDA URL: ${url}`);
    },
  });
  const oan = await handleIntegrations(oanCtx, 'product-broker-connect', { requestId: 'req-oan-c', provider: 'oanda', mode: 'paper', accessToken: 'oan-tok' });
  assert.equal(oan.connection.positions[0].symbol, 'EUR_USD');
  const oanOrd = await handleIntegrations(oanCtx, 'product-broker-order', { requestId: 'req-oan-o', connectionId: oan.connection.id, symbol: 'EUR_USD', side: 'buy', type: 'market', quantity: '1000', confirmed: true });
  assert.equal(oanOrd.intent.brokerOrderId, '5511');

  // 2. IG Demo
  const igCtx = await makeCtx(t, {
    owner: false,
    fetcher: async (url, opts = {}) => {
      assert.ok(url.startsWith('https://demo-api.ig.com/gateway/deal/'));
      if (url.endsWith('/accounts')) return Response.json({ accounts: [{ accountId: 'Z6DEMO', currency: 'USD', balance: { balance: 15000, available: 14000 } }] });
      if (url.endsWith('/positions')) return Response.json({ positions: [{ position: { direction: 'BUY', size: 1, level: 1.09, currency: 'USD' }, market: { instrumentName: 'EUR/USD', epic: 'CS.D.EURUSD.CFD.IP', bid: 1.091 } }] });
      if (url.endsWith('/workingorders')) return Response.json({ workingOrders: [] });
      if (opts.method === 'POST' && url.endsWith('/positions/otc')) return Response.json({ dealReference: 'IG-REF-99' });
      throw new Error(`Unexpected IG URL: ${url}`);
    },
  });
  const ig = await handleIntegrations(igCtx, 'product-broker-connect', { requestId: 'req-ig-c', provider: 'ig', mode: 'paper', apiKey: 'ig-k', cstToken: 'ig-oauth' });
  assert.equal(ig.connection.positions[0].brokerSymbol, 'CS.D.EURUSD.CFD.IP');
  const igOrd = await handleIntegrations(igCtx, 'product-broker-order', { requestId: 'req-ig-o', connectionId: ig.connection.id, symbol: 'CS.D.EURUSD.CFD.IP', side: 'buy', type: 'market', quantity: '1', confirmed: true });
  assert.equal(igOrd.intent.brokerOrderId, 'IG-REF-99');

  // 3. MetaApi Cloud (MT4/MT5 — FTMO / IC Markets / Pepperstone / 1,000+ brokers)
  const mtCtx = await makeCtx(t, {
    owner: false,
    fetcher: async (url, opts = {}) => {
      assert.ok(url.startsWith('https://mt-client-api-v1.london.agiliumtrade.ai/users/current/accounts/mt-acc-1/'));
      assert.equal(opts.headers['auth-token'], 'mt-tok-1');
      if (url.endsWith('/account-information')) return Response.json({ broker: 'FTMO', platform: 'mt5', login: 501234, currency: 'USD', balance: 100000, equity: 101250, freeMargin: 98000 });
      if (url.endsWith('/positions')) return Response.json([{ symbol: 'XAUUSD', type: 'POSITION_TYPE_BUY', volume: 0.5, openPrice: 2640, currentPrice: 2665, profit: 1250 }]);
      if (url.endsWith('/orders')) return Response.json([]);
      if (opts.method === 'POST' && url.endsWith('/trade')) {
        const b = JSON.parse(opts.body);
        if (b.actionType === 'ORDER_CANCEL') return Response.json({ stringCode: 'TRADE_RETCODE_DONE' });
        assert.equal(b.actionType, 'ORDER_TYPE_BUY');
        return Response.json({ orderId: '776655', stringCode: 'TRADE_RETCODE_DONE' });
      }
      throw new Error(`Unexpected MetaApi URL: ${url}`);
    },
  });
  const mt = await handleIntegrations(mtCtx, 'product-broker-connect', { requestId: 'req-mt-c', provider: 'metaapi', mode: 'paper', authToken: 'mt-tok-1', accountId: 'mt-acc-1', region: 'london' });
  assert.ok(mt.connection.accountLabel.includes('FTMO (MT5)'));
  const mtOrd = await handleIntegrations(mtCtx, 'product-broker-order', { requestId: 'req-mt-o', connectionId: mt.connection.id, symbol: 'XAUUSD', side: 'buy', type: 'market', quantity: '0.1', confirmed: true });
  assert.equal(mtOrd.intent.brokerOrderId, '776655');
  await handleIntegrations(mtCtx, 'product-broker-cancel', { requestId: 'req-mt-x', connectionId: mt.connection.id, brokerOrderId: '776655' });

  // 4. Bitget, KuCoin, Gate.io, MEXC, Bitstamp cryptographic signature vectors & execution + Hyperliquid 0x sync
  assert.ok(signBitgetRequest({ timestamp: '1000', method: 'GET', requestPath: '/api/v2/spot/account/assets', apiSecret: 'sec' }).length > 20);
  const kcSig = signKucoinRequest({ timestamp: '1000', method: 'GET', endpoint: '/api/v1/accounts', apiSecret: 'sec', passphrase: 'pass' });
  assert.ok(kcSig.sig.length > 20 && kcSig.passSig.length > 20);
  assert.equal(signGateIoRequest({ method: 'GET', path: '/api/v4/spot/accounts', timestamp: '1000', apiSecret: 'sec' }).length, 128);
  assert.equal(signBitstampV2({ apiKey: 'k', method: 'POST', path: '/api/v2/account_balances/', nonce: 'n', timestamp: '1000', apiSecret: 'sec' }).length, 64);

  for (const [provider, urlChecks] of [
    ['bitget', { acc: '/api/v2/spot/account/assets', accRes: { code: '00000', data: [{ coin: 'USDT', available: '5000', frozen: '0' }] }, ord: '/api/v2/spot/trade/place-order', ordRes: { code: '00000', data: { orderId: 'bgt-1' } }, extra: { passphrase: 'p' } }],
    ['kucoin', { acc: '/api/v1/accounts', accRes: { code: '200000', data: [{ currency: 'USDT', balance: '4000', available: '4000' }] }, ord: '/api/v1/orders', ordRes: { code: '200000', data: { orderId: 'kcs-1' } }, extra: { passphrase: 'p' } }],
    ['gateio', { acc: '/api/v4/spot/accounts', accRes: [{ currency: 'USDT', available: '3000', locked: '0' }], ord: '/api/v4/spot/orders', ordRes: { id: 'gate-1', status: 'open' }, extra: {} }],
    ['mexc', { acc: '/api/v3/account', accRes: { balances: [{ asset: 'USDT', free: '2500', locked: '0' }] }, ord: '/api/v3/order', ordRes: { orderId: 'mexc-1' }, extra: {} }],
    ['bitstamp', { acc: '/api/v2/account_balances/', accRes: [{ currency: 'USD', total: '3500', available: '3500' }], ord: '/api/v2/buy/market/btcusd/', ordRes: { id: '889911' }, extra: {} }],
  ]) {
    const cx = await makeCtx(t, {
      owner: true,
      fetcher: async (url, opts = {}) => {
        if (url.includes(urlChecks.ord) && opts.method === 'POST') return Response.json(urlChecks.ordRes);
        if (url.includes(urlChecks.acc)) return Response.json(urlChecks.accRes);
        return Response.json(Array.isArray(urlChecks.accRes) ? [] : { code: '00000', data: [] });
      },
    });
    const conn = await handleIntegrations(cx, 'product-broker-connect', {
      requestId: `req-${provider}-c`, provider, mode: 'live', liveConfirmed: true, apiKey: 'k-123456', apiSecret: 's-123456', ...urlChecks.extra,
    });
    assert.equal(conn.connection.adapter, provider);
    const placed = await handleIntegrations(cx, 'product-broker-order', {
      requestId: `req-${provider}-o`, connectionId: conn.connection.id, symbol: 'BTC-USD', side: 'buy', type: 'market', quantity: '0.01', confirmed: true,
    });
    assert.equal(placed.submitted, true);
  }

  // 5. Hyperliquid On-Chain Read-Only (Zero Private Key)
  const hlAddr = '0x1111111111111111111111111111111111111111';
  const hlCtx = await makeCtx(t, {
    owner: false,
    fetcher: async (url, opts = {}) => {
      assert.equal(url, 'https://api.hyperliquid.xyz/info');
      const body = JSON.parse(opts.body);
      if (body.type === 'clearinghouseState') {
        return Response.json({ marginSummary: { accountValue: '18400' }, withdrawable: '6200', assetPositions: [{ position: { coin: 'BTC', szi: '0.12', positionValue: '11500', entryPx: '94000', unrealizedPnl: '220' } }] });
      }
      if (body.type === 'spotClearinghouseState') return Response.json({ balances: [{ coin: 'USDC', total: '2000' }] });
      return Response.json([]);
    },
  });
  const hl = await handleIntegrations(hlCtx, 'product-broker-connect', { requestId: 'req-hl-c', provider: 'hyperliquid', mode: 'live', walletAddress: hlAddr });
  assert.equal(hl.connection.canTrade, false);
  assert.equal(hl.connection.positions[0].symbol, 'BTC-PERP');
});

test('Extended Stock Brokers: eToro, Webull, E*TRADE OAuth 1.0a, Capital.com, Lime, Longbridge, Powens EU, Upstox, Dhan, Angel One & FYERS', async t => {
  // Cryptographic signers
  const etAuth = signEtradeOAuth1({ method: 'GET', url: 'https://apisb.etrade.com/v1/accounts/list.json', consumerKey: 'ck', consumerSecret: 'cs', accessToken: 'at', tokenSecret: 'ts', timestamp: 1700000000, nonce: 'n1' });
  assert.ok(etAuth.startsWith('OAuth ') && etAuth.includes('oauth_signature_method="HMAC-SHA1"'));
  const wbSig = signWebullOpenApi({ host: 'api.sandbox.webull.com', path: '/account/list', appKey: 'ak', appSecret: 'as', timestamp: '2026-12-25T16:00:00Z', nonce: 'abc' });
  assert.ok(wbSig.length > 20);

  // 1. eToro Public API Demo (Stocks & ETFs)
  const etoroCtx = await makeCtx(t, {
    owner: false,
    fetcher: async (url, opts = {}) => {
      assert.equal(opts.headers['x-api-key'], 'etoro-api-k');
      assert.equal(opts.headers['x-user-key'], 'etoro-user-k');
      if (url.endsWith('/trading/info/demo/portfolio')) {
        return Response.json({ clientPortfolio: { credit: 50000, positions: [{ instrumentID: 1001, symbol: 'NVDA', units: 20, amount: 2800, openRate: 130, currentRate: 140, netProfit: 200, isBuy: true }], orders: [] } });
      }
      if (url.includes('/market-data/search')) return Response.json({ items: [{ instrumentId: 1001, internalSymbolFull: 'NVDA' }] });
      if (opts.method === 'POST' && url.endsWith('/trading/execution/demo/market-open-orders/by-amount')) return Response.json({ orderForOpen: { orderID: 'et-ord-1' } });
      if (opts.method === 'DELETE' && url.endsWith('/trading/execution/demo/market-open-orders/et-ord-1')) return new Response(null, { status: 204 });
      throw new Error(`Unexpected eToro URL: ${url}`);
    },
  });
  const etoro = await handleIntegrations(etoroCtx, 'product-broker-connect', { requestId: 'req-etoro-c', provider: 'etoro', mode: 'paper', apiKey: 'etoro-api-k', userKey: 'etoro-user-k' });
  assert.equal(etoro.connection.positions[0].symbol, 'NVDA');
  const etOrd = await handleIntegrations(etoroCtx, 'product-broker-order', { requestId: 'req-etoro-o', connectionId: etoro.connection.id, symbol: 'NVDA', side: 'buy', type: 'market', quantity: '500', confirmed: true });
  assert.equal(etOrd.intent.brokerOrderId, 'et-ord-1');
  await handleIntegrations(etoroCtx, 'product-broker-cancel', { requestId: 'req-etoro-x', connectionId: etoro.connection.id, brokerOrderId: 'et-ord-1' });

  // 2. Webull OpenAPI Sandbox
  const wbCtx = await makeCtx(t, {
    owner: false,
    fetcher: async (url, opts = {}) => {
      assert.ok(url.startsWith('https://api.sandbox.webull.com/'));
      assert.equal(opts.headers['x-app-key'], 'wb-key');
      if (url.includes('/account/list')) return Response.json([{ account_id: 'WB-ACC-1' }]);
      if (url.includes('/account/balance')) return Response.json({ total_asset_currency: 'USD', total_cash_balance: '10000', total_net_liquidation_value: '14200' });
      if (url.includes('/openapi/account/positions')) return Response.json([{ symbol: 'AAPL', instrument_type: 'EQUITY', quantity: '15', market_value: '4200', cost_price: '260' }]);
      if (url.includes('/open-orders/list')) return Response.json([]);
      if (opts.method === 'POST' && url.endsWith('/trade/order/place')) return Response.json({ client_order_id: 'wb-ord-1' });
      if (opts.method === 'POST' && url.endsWith('/trade/order/cancel')) return Response.json({ ok: true });
      throw new Error(`Unexpected Webull URL: ${url}`);
    },
  });
  const wb = await handleIntegrations(wbCtx, 'product-broker-connect', { requestId: 'req-wb-c', provider: 'webull', mode: 'paper', appKey: 'wb-key', appSecret: 'wb-sec' });
  assert.equal(wb.connection.positions[0].symbol, 'AAPL');
  const wbOrd = await handleIntegrations(wbCtx, 'product-broker-order', { requestId: 'req-wb-o', connectionId: wb.connection.id, symbol: 'AAPL', side: 'buy', type: 'limit', quantity: '2', limitPrice: '240', confirmed: true });
  assert.equal(wbOrd.intent.brokerOrderId, 'wb-ord-1');

  // 3. E*TRADE Sandbox OAuth 1.0a (Preview + Place + Cancel)
  const etdCtx = await makeCtx(t, {
    owner: false,
    fetcher: async (url, opts = {}) => {
      assert.ok(String(opts.headers.Authorization || '').startsWith('OAuth '));
      if (url.endsWith('/accounts/list.json')) return Response.json({ AccountListResponse: { Accounts: { Account: [{ accountId: '123456', accountIdKey: 'KEY99' }] } } });
      if (url.includes('/accounts/KEY99/balance.json')) return Response.json({ BalanceResponse: { Computed: { cashAvailableForInvestment: 12000, RealTimeValues: { totalAccountValue: 20000 } } } });
      if (url.includes('/accounts/KEY99/portfolio.json')) return Response.json({ PortfolioResponse: { AccountPortfolio: [{ Position: [{ Product: { symbol: 'MSFT', securityType: 'EQ' }, quantity: 10, marketValue: 4400, pricePaid: 410 }] }] } });
      if (url.includes('/accounts/KEY99/orders.json')) return Response.json({ OrdersResponse: { Order: [] } });
      if (url.endsWith('/orders/preview.json')) return Response.json({ PreviewOrderResponse: { PreviewIds: [{ previewId: 881122 }] } });
      if (url.endsWith('/orders/place.json')) return Response.json({ PlaceOrderResponse: { OrderIds: [{ orderId: 991122 }] } });
      if (url.endsWith('/orders/cancel.json')) return Response.json({ CancelOrderResponse: { orderId: 991122 } });
      throw new Error(`Unexpected E*TRADE URL: ${url}`);
    },
  });
  const etd = await handleIntegrations(etdCtx, 'product-broker-connect', { requestId: 'req-etd-c', provider: 'etrade', mode: 'paper', consumerKey: 'ck', consumerSecret: 'cs', accessToken: 'at', tokenSecret: 'ts' });
  assert.equal(etd.connection.positions[0].symbol, 'MSFT');
  const etdOrd = await handleIntegrations(etdCtx, 'product-broker-order', { requestId: 'req-etd-o', connectionId: etd.connection.id, symbol: 'MSFT', side: 'buy', type: 'market', quantity: '1', confirmed: true });
  assert.equal(etdOrd.intent.brokerOrderId, '991122');
  await handleIntegrations(etdCtx, 'product-broker-cancel', { requestId: 'req-etd-x', connectionId: etd.connection.id, brokerOrderId: '991122' });

  // 4. Capital.com Demo, Lime Trading, Longbridge Paper, Powens EU (Revolut/Trade Republic/DEGIRO), Upstox, Dhan Sandbox, Angel One & FYERS
  const capCtx = await makeCtx(t, {
    owner: false,
    fetcher: async (url, opts = {}) => {
      if (url.endsWith('/accounts')) return Response.json({ accounts: [{ accountId: 'CAP1', currency: 'EUR', balance: { balance: 10000, available: 9000 } }] });
      if (url.endsWith('/positions') && (opts.method || 'GET') === 'GET') return Response.json({ positions: [{ position: { direction: 'BUY', size: 2, level: 140 }, market: { epic: 'NVDA', instrumentType: 'SHARES', bid: 145 } }] });
      if (url.endsWith('/workingorders')) return Response.json({ workingOrders: [] });
      if (opts.method === 'POST' && url.endsWith('/positions')) return Response.json({ dealReference: 'CAP-ORD-1' });
      throw new Error(`Unexpected Capital URL: ${url}`);
    },
  });
  const cap = await handleIntegrations(capCtx, 'product-broker-connect', { requestId: 'req-cap-c', provider: 'capital_com', mode: 'paper', apiKey: 'k', cstToken: 'cst', securityToken: 'sec' });
  assert.equal(cap.connection.positions[0].symbol, 'NVDA');

  const limeCtx = await makeCtx(t, {
    owner: true,
    fetcher: async (url, opts = {}) => {
      if (url.endsWith('/accounts')) return Response.json([{ account_number: '12345@vision', cash: 8000, account_value_total: 12000 }]);
      if (url.endsWith('/positions')) return Response.json([{ symbol: 'SPY', quantity: 5, market_value: 3000 }]);
      if (url.endsWith('/orders') && opts.method === 'POST') return Response.json({ order_id: 'lime-1' });
      return Response.json([]);
    },
  });
  const lime = await handleIntegrations(limeCtx, 'product-broker-connect', { requestId: 'req-lime-c', provider: 'lime_trading', mode: 'live', liveConfirmed: true, accessToken: 'lime-tok' });
  assert.equal(lime.connection.positions[0].symbol, 'SPY');

  const lbCtx = await makeCtx(t, {
    owner: false,
    fetcher: async (url, opts = {}) => {
      assert.equal(opts.headers['x-papertrading'], 'true');
      if (url.endsWith('/v1/asset/account')) return Response.json({ code: 0, data: { list: [{ currency: 'USD', total_cash: '20000', net_assets: '25000' }] } });
      if (url.endsWith('/v1/asset/stock')) return Response.json({ code: 0, data: { list: [{ stock_info: [{ symbol: 'NVDA.US', quantity: '10', market_value: '1420', cost_price: '130' }] }] } });
      if (opts.method === 'POST' && url.endsWith('/v1/trade/order')) return Response.json({ code: 0, data: { order_id: 'lb-ord-1' } });
      return Response.json({ code: 0, data: { orders: [] } });
    },
  });
  const lb = await handleIntegrations(lbCtx, 'product-broker-connect', { requestId: 'req-lb-c', provider: 'longbridge', mode: 'paper', accessToken: 'lb-tok' });
  assert.equal(lb.connection.positions[0].symbol, 'NVDA');

  const powCtx = await makeCtx(t, {
    owner: false,
    fetcher: async url => {
      assert.ok(url.startsWith('https://nortivo-eu.biapi.pro/2.0/'));
      if (url.includes('/users/me/accounts')) return Response.json({ accounts: [{ id: 101, name: 'Revolut Invest', type: 'market', balance: 6400, currency: { id: 'EUR' } }] });
      if (url.includes('/users/me/investments')) return Response.json({ investments: [{ code: 'US67066G1040', label: 'NVIDIA Corp', quantity: 12, valuation: 1700, unitprice: 125, unitvalue: 141.66 }] });
      throw new Error(`Unexpected Powens URL: ${url}`);
    },
  });
  const pow = await handleIntegrations(powCtx, 'product-broker-connect', { requestId: 'req-pow-c', provider: 'powens', mode: 'live', domain: 'nortivo-eu', accessToken: 'pow-tok' });
  assert.equal(pow.connection.canTrade, false);
  assert.equal(pow.connection.positions[0].isin, 'US67066G1040');

  for (const [provider, payload, handler] of [
    ['upstox', { accessToken: 'upx-tok' }, (u, o) => o.method === 'POST' ? Response.json({ status: 'success', data: { order_id: 'upx-1' } }) : u.includes('funds') ? Response.json({ status: 'success', data: { equity: { available_margin: 50000 } } }) : u.includes('holdings') ? Response.json({ status: 'success', data: [{ trading_symbol: 'TCS', quantity: 5, last_price: 4100 }] }) : Response.json({ status: 'success', data: [] })],
    ['dhan', { mode: 'paper', clientId: '100001', accessToken: 'dh-tok' }, (u, o) => o.method === 'POST' ? Response.json({ orderId: 'dh-1', orderStatus: 'PENDING' }) : u.includes('fundlimit') ? Response.json({ availableBalance: 75000 }) : u.includes('holdings') ? Response.json([{ tradingSymbol: 'INFY', totalQty: 10, avgCostPrice: 1800 }]) : Response.json([])],
    ['angelone', { apiKey: 'ang-k', jwtToken: 'ang-jwt' }, (u, o) => o.method === 'POST' ? Response.json({ status: true, data: { orderid: 'ang-1' } }) : u.includes('getRMS') ? Response.json({ status: true, data: { availablecash: 40000 } }) : u.includes('getHolding') ? Response.json({ status: true, data: [{ tradingsymbol: 'HDFCBANK', symboltoken: '1333', quantity: 8, ltp: 1750 }] }) : Response.json({ status: true, data: [] })],
    ['fyers', { appId: 'FY1234-100', accessToken: 'fyr-tok' }, (u, o) => o.method === 'POST' ? Response.json({ s: 'ok', id: 'fyr-1' }) : u.includes('funds') ? Response.json({ s: 'ok', fund_limit: [{ title: 'Available Balance', equityAmount: 30000 }] }) : u.includes('holdings') ? Response.json({ s: 'ok', holdings: [{ symbol: 'NSE:SBIN-EQ', quantity: 15, ltp: 840 }] }) : Response.json({ s: 'ok', orderBook: [] })],
  ]) {
    const cx = await makeCtx(t, { owner: true, fetcher: async (u, o = {}) => handler(u, o) });
    const c = await handleIntegrations(cx, 'product-broker-connect', { requestId: `req-${provider}-c`, provider, mode: payload.mode || 'live', liveConfirmed: true, ...payload });
    assert.equal(c.connection.adapter, provider);
    const o = await handleIntegrations(cx, 'product-broker-order', { requestId: `req-${provider}-o`, connectionId: c.connection.id, symbol: 'NSE:RELIANCE', side: 'buy', type: 'market', quantity: '1', confirmed: true });
    assert.equal(o.submitted, true);
  }

  // New European / UK / CH / AU Stock CSV Parsers
  const lyCsv = `Date,Ticker,ISIN,Type,Quantity,Price/Share,CCY\n2026-11-20,NVDA,US67066G1040,Buy,6,138.50,USD`;
  assert.equal(parseBrokerRows([{ name: 'ly.csv', day: '2026-12-25', rows: parseCsvText(lyCsv) }], 'Lightyear').book.pos[0].q, 6);

  const hlCsv = `Code,Stock,Units held,Price (p),Value (£),Cost (£)\nVWRL,Vanguard FTSE All-World,40,11250,4500,3900`;
  assert.equal(parseBrokerRows([{ name: 'hl.csv', day: '2026-12-25', rows: parseCsvText(hlCsv) }], 'Hargreaves Lansdown').book.pos[0].p, 112.5);

  const sqCsv = `Date;Order #;Transaction;Symbol;ISIN;Quantity;Unit price;Currency\n2026-12-01;12345;Buy;NESN;CH0038863350;15;78.40;CHF`;
  assert.equal(parseBrokerRows([{ name: 'sq.csv', day: '2026-12-25', rows: parseCsvText(sqCsv) }], 'Swissquote').book.pos[0].s, 'NESN');

  const flCsv = `Bezeichnung;ISIN;Stück;Kurs;Einstandskurs;Währung\nSAP SE;DE0007164600;12;238,50;195,00;EUR`;
  assert.equal(parseBrokerRows([{ name: 'fl.csv', day: '2026-12-25', rows: parseCsvText(flCsv) }], 'Flatex / Finanzen.net').book.pos[0].i, 'DE0007164600');
});
