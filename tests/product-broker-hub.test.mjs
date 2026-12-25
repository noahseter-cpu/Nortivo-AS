import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createProductLocalStore } from '../netlify/product/store-local.mjs';
import { updateRecord } from '../netlify/product/providers-core.mjs';
import { handleIntegrations } from '../netlify/product/providers.mjs';
import { createOwnerGrant } from '../netlify/product/owner.mjs';
import { signRevolutXRequest, signKrakenRequest, toTrading212Ticker } from '../netlify/product/broker-hub.mjs';

const ownerId = '22222222-2222-4222-8222-222222222222';
const now = Date.parse('2026-12-25T16:00:00Z');
const env = { PRODUCT_BROKER_TOKEN_KEY: Buffer.alloc(32, 7).toString('base64') };

async function makeCtx(t, { fetcher, owner = true } = {}) {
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
    env,
    fetcher,
    user: { id: ownerId, kind: 'user' },
    account,
    now,
    clock: () => now,
    requireFeature: async () => {},
    requireStepUp: async () => {},
  };
}

test('Alpaca direct API key connects paper account, syncs holdings, submits Buy/Sell, and cancels order', async t => {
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
        assert.equal(body.side, 'buy');
        assert.equal(body.qty, '2');
        return Response.json({ id: 'ord-new-1', symbol: 'NVDA', side: 'buy', qty: '2', filled_qty: '0', status: 'accepted' });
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
  // Secrets must never leak in public response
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

  // Replay same requestId returns idempotent replay without second POST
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

test('Trading 212 connects Practice account, normalizes ticker, and sends signed Buy/Sell quantities', async t => {
  assert.equal(toTrading212Ticker('AAPL'), 'AAPL_US_EQ');
  assert.equal(toTrading212Ticker('EQNRo_EQ'), 'EQNRo_EQ');
  const sent = [];
  const ctx = await makeCtx(t, {
    fetcher: async (url, opts = {}) => {
      assert.equal(opts.headers.Authorization, 't212-demo-key');
      if (url.endsWith('/equity/account/summary')) {
        return Response.json({ id: 98765, currency: 'NOK', cash: { availableToTrade: 25000 }, totalValue: 40000 });
      }
      if (url.endsWith('/equity/positions')) {
        return Response.json([{ instrument: { ticker: 'MSFT_US_EQ', currency: 'USD' }, quantity: 3, averagePricePaid: 400, currentPrice: 425, walletImpact: { currentValue: 15000 } }]);
      }
      if (url.endsWith('/equity/orders')) return Response.json([]);
      if (opts.method === 'POST' && url.endsWith('/equity/orders/limit')) {
        const body = JSON.parse(opts.body);
        sent.push(body);
        return Response.json({ id: 55501, status: 'NEW', filledQuantity: 0 });
      }
      throw new Error(`Unexpected T212 URL: ${url}`);
    },
  });

  const { connection } = await handleIntegrations(ctx, 'product-broker-connect', {
    requestId: 'req-t212-connect',
    provider: 'trading212',
    mode: 'paper',
    apiKey: 't212-demo-key',
  });
  assert.equal(connection.positions[0].symbol, 'MSFT');
  assert.equal(connection.balances.currency, 'NOK');

  // Sell order sends negative quantity to Trading 212 API v0
  const sell = await handleIntegrations(ctx, 'product-broker-order', {
    requestId: 'req-t212-sell',
    connectionId: connection.id,
    symbol: 'MSFT',
    side: 'sell',
    type: 'limit',
    quantity: '1',
    limitPrice: '430.50',
    confirmed: true,
  });
  assert.equal(sell.submitted, true);
  assert.deepEqual(sent[0], { ticker: 'MSFT_US_EQ', quantity: -1, limitPrice: 430.5, timeValidity: 'DAY' });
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

  // Non-owner cannot connect live trading without liveReleaseEnabled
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

  // Owner with explicit liveConfirmed connects and places verified Ed25519 Buy order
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
  // Standalone signing helper sanity check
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

  // Attempting to place an order on read-only IBKR Flex fails cleanly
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
