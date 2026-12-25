// Multi-Broker Direct Connection & Execution Hub for Nortivo Terminal Pro.
// Supports real live/paper holdings sync + real Buy / Sell / Cancel order execution across:
//   - Alpaca Direct API Key (US Stocks, ETFs & Crypto — Paper & Live)
//   - Trading 212 Public API v0 (EU/UK/Norway Stocks & ETFs — Practice/Paper & Live)
//   - Revolut X Crypto Exchange API v1.0 (Ed25519 Signed — Live Crypto Spot)
//   - Kraken REST API v0 (HMAC-SHA512 Signed — Live Crypto Spot)
//   - Interactive Brokers Flex Web Service v3 (Global Multi-Asset — Live Read-Only Holdings)
//
// Credentials are encrypted at rest with AES-256-GCM (never returned to the browser, never logged).
import crypto from 'node:crypto';
import { fail, commandDigest } from '../terminal/security.mjs';
import { change, owned, updateRecord, requestId, readJsonResponse } from './providers-core.mjs';
import { liveRelease } from './broker-release.mjs';
import { isOwnerContext } from './owner.mjs';
import { parseFlexAnswer, parseFlexStatement } from './ibkr-flex.mjs';

export const DIRECT_BROKERS = Object.freeze([
  {
    id: 'alpaca_key',
    name: 'Alpaca (API Key)',
    assetClasses: ['stocks', 'etfs', 'crypto'],
    modes: ['paper', 'live'],
    canTrade: true,
    region: 'US / Global',
    manageUrl: 'https://app.alpaca.markets/',
    fields: [
      { name: 'apiKey', label: 'API Key ID', secret: false, placeholder: 'PK... (Paper) or AK... (Live)' },
      { name: 'apiSecret', label: 'API Secret Key', secret: true, placeholder: 'Secret generated in Alpaca Dashboard' },
    ],
    guide: 'Open Alpaca Dashboard → API Keys → Generate New Key (choose Paper for free simulated trading or Live for real money).',
  },
  {
    id: 'trading212',
    name: 'Trading 212',
    assetClasses: ['stocks', 'etfs'],
    modes: ['paper', 'live'],
    canTrade: true,
    region: 'Europe / Norway / UK',
    manageUrl: 'https://app.trading212.com/',
    fields: [
      { name: 'apiKey', label: 'Trading 212 API Key', secret: true, placeholder: 'Generated in Settings → API (Beta)' },
    ],
    guide: 'Open Trading 212 → Settings → API (Beta) → Generate API Key. Enable Account, Positions, and Orders permissions. Works on both Practice (Paper) and Invest Live accounts.',
  },
  {
    id: 'revolut_x',
    name: 'Revolut X (Crypto)',
    assetClasses: ['crypto'],
    modes: ['live'],
    canTrade: true,
    region: 'Europe / Norway / UK',
    manageUrl: 'https://exchange.revolut.com/',
    fields: [
      { name: 'apiKey', label: 'Revolut X API Key (64 chars)', secret: false, placeholder: '64-character API key from Revolut X' },
      { name: 'privateKeyPem', label: 'Ed25519 Private Key (PEM)', secret: true, placeholder: '-----BEGIN PRIVATE KEY----- ...' },
    ],
    guide: 'In Revolut X → Settings → API Keys, upload your Ed25519 public key, copy the 64-char API key, and paste your matching PKCS8 Ed25519 private key here. Note: Revolut Retail Stocks has no public trading API (use CSV sync for Revolut Stocks).',
  },
  {
    id: 'kraken',
    name: 'Kraken (Crypto)',
    assetClasses: ['crypto'],
    modes: ['live'],
    canTrade: true,
    region: 'Global / Europe',
    manageUrl: 'https://pro.kraken.com/',
    fields: [
      { name: 'apiKey', label: 'Kraken API Key', secret: false, placeholder: 'Public API Key from Kraken Pro' },
      { name: 'apiSecret', label: 'Kraken Private Key (Base64)', secret: true, placeholder: 'Private key from Kraken Pro' },
    ],
    guide: 'Open Kraken Pro → Settings → API → Create API key with Query Funds, Query Open Orders, and Create & Modify Orders permissions (leave Withdraw disabled).',
  },
  {
    id: 'ibkr_flex',
    name: 'Interactive Brokers (Flex)',
    assetClasses: ['stocks', 'etfs', 'bonds', 'options', 'futures'],
    modes: ['live'],
    canTrade: false,
    region: 'Global / Oslo Børs / EU / US',
    manageUrl: 'https://portal.interactivebrokers.com/',
    fields: [
      { name: 'flexToken', label: 'Flex Web Service Token', secret: true, placeholder: 'Token from Performance & Reports → Flex Queries' },
      { name: 'queryId', label: 'Flex Query ID', secret: false, placeholder: 'Numeric Query ID (e.g. 123456)' },
    ],
    guide: 'In IBKR Client Portal → Performance & Reports → Flex Queries, enable Flex Web Service, copy your token, and create an Activity Flex Query including Account Information, Cash Report, and Open Positions.',
  },
]);

export const DIRECT_BROKER_MAP = Object.freeze(Object.fromEntries(DIRECT_BROKERS.map(b => [b.id, b])));
export const isDirectAdapter = adapter => typeof adapter === 'string' && Object.hasOwn(DIRECT_BROKER_MAP, adapter);

function vaultKey(env) {
  const direct = env.PRODUCT_BROKER_TOKEN_KEY || '';
  if (/^[A-Za-z0-9+/]{43}=$/.test(direct) && Buffer.from(direct, 'base64').length === 32) {
    return Buffer.from(direct, 'base64');
  }
  const fallback = env.TERMINAL_SESSION_SECRET || env.ADMIN_SESSION_SECRET || env.SECURITY_CORE_RATE_KEY || '';
  if (fallback.length >= 32) {
    return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(fallback, 'utf8'), Buffer.from('nortivo:broker-hub:salt:v1'), Buffer.from('nortivo:broker-hub:aes256gcm'), 32));
  }
  fail('BROKER_NOT_CONFIGURED', 'Broker credential vault key is not configured.', 503);
}

export function encryptDirectCredentials(raw, ownerId, connectionId, env, mode) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', vaultKey(env), iv);
  cipher.setAAD(Buffer.from(`direct:${ownerId}:${connectionId}:${mode}:v1`));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(raw), 'utf8'), cipher.final()]);
  return {
    version: 2,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

export function decryptDirectCredentials(value, ownerId, connectionId, env, mode) {
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', vaultKey(env), Buffer.from(value.iv, 'base64'));
    decipher.setAAD(Buffer.from(`direct:${ownerId}:${connectionId}:${mode}:v1`));
    decipher.setAuthTag(Buffer.from(value.tag, 'base64'));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(value.ciphertext, 'base64')), decipher.final()]).toString('utf8'));
  } catch {
    fail('BROKER_AUTHORIZATION_REQUIRED', 'Stored broker credentials could not be verified. Reconnect this broker.', 403);
  }
}

export function publicDirectConnection(value) {
  const meta = DIRECT_BROKER_MAP[value.adapter] || {};
  return {
    id: value.id,
    provider: meta.name || value.provider || 'Direct Broker',
    adapter: value.adapter,
    mode: value.mode,
    canTrade: meta.canTrade === true,
    assetClasses: meta.assetClasses || ['stocks'],
    accountLabel: value.accountLabel,
    status: value.status,
    authorized: value.status === 'connected',
    connectedAt: value.connectedAt,
    lastSyncAt: value.lastSyncAt || null,
    automationEnabled: false,
    automationRevision: value.automationRevision ?? 0,
    risk: value.risk || null,
    positions: value.positions || [],
    balances: value.balances || null,
    orders: value.orders || [],
    stoppedReason: value.stoppedReason || null,
    manageUrl: meta.manageUrl || null,
  };
}

function canUseLiveBroker(ctx, liveReleaseEnabled) {
  if (liveReleaseEnabled) return true;
  if (isOwnerContext(ctx)) return true;
  const admins = (ctx.env?.PRODUCT_ADMIN_USER_IDS || '').split(',').map(v => v.trim()).filter(Boolean);
  return Boolean(ctx.user?.id && admins.includes(ctx.user.id));
}

function cleanSymbol(raw, { allowSlash = true } = {}) {
  const s = String(raw || '').trim().toUpperCase();
  const re = allowSlash ? /^[A-Z0-9][A-Z0-9./_-]{0,23}$/ : /^[A-Z0-9][A-Z0-9._-]{0,23}$/;
  if (!re.test(s)) fail('INVALID_SYMBOL', 'Enter a valid ticker or trading pair (e.g. AAPL, NVDA, BTC-USD).', 400);
  return s;
}

function cleanPositiveNumber(raw, label) {
  const str = String(raw ?? '').trim();
  if (!/^\d+(?:\.\d{1,8})?$/.test(str) || !(Number(str) > 0)) {
    fail('INVALID_AMOUNT', `Enter a positive ${label}.`, 400);
  }
  return str;
}

// ---- Adapter 1: Alpaca Direct API Key (Stocks, ETFs, Crypto — Paper & Live) ----
function createAlpacaKeyAdapter(creds, mode, fetcher) {
  const base = mode === 'live' ? 'https://api.alpaca.markets/v2' : 'https://paper-api.alpaca.markets/v2';
  const headers = {
    'APCA-API-KEY-ID': creds.apiKey,
    'APCA-API-SECRET-KEY': creds.apiSecret,
    Accept: 'application/json',
  };
  async function call(path, { method = 'GET', body } = {}) {
    let res;
    try {
      res = await fetcher(`${base}/${path}`, {
        method,
        headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
        ...(body ? { body: JSON.stringify(body) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Alpaca did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Alpaca rejected the API key or secret. Check mode (Paper vs Live) and key permissions.', 403);
    if (res.status === 422) {
      let detail = '';
      try { detail = (await res.json())?.message || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `Alpaca rejected the order: ${String(detail).slice(0, 140)}` : 'Alpaca rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Alpaca returned HTTP ${res.status}.`, 503);
    if (res.status === 204) return { accepted: true };
    return readJsonResponse(res, 1_000_000);
  }
  return {
    async sync() {
      const [account, positions, orders] = await Promise.all([
        call('account'),
        call('positions'),
        call('orders?status=open&limit=100'),
      ]);
      if (!account?.id) fail('BROKER_ACCOUNT_INELIGIBLE', 'Could not verify the Alpaca account.', 403);
      return {
        accountId: account.id,
        accountLabel: `Alpaca ${mode === 'live' ? 'Live' : 'Paper'} • ${String(account.account_number || account.id).slice(-6)}`,
        balances: {
          currency: account.currency || 'USD',
          cash: String(account.cash ?? '0'),
          equity: String(account.equity ?? account.portfolio_value ?? '0'),
          buyingPower: String(account.buying_power ?? account.cash ?? '0'),
          lastEquity: String(account.last_equity ?? account.equity ?? '0'),
        },
        positions: (Array.isArray(positions) ? positions : []).map(p => ({
          symbol: p.symbol,
          assetClass: p.asset_class || 'us_equity',
          quantity: String(p.qty),
          marketValue: String(p.market_value ?? '0'),
          averageEntryPrice: String(p.avg_entry_price ?? '0'),
          currentPrice: p.current_price != null ? String(p.current_price) : null,
          unrealizedPl: p.unrealized_pl != null ? String(p.unrealized_pl) : null,
          currency: account.currency || 'USD',
          source: `Alpaca ${mode}`,
          origin: 'broker_synchronized',
        })),
        orders: (Array.isArray(orders) ? orders : []).map(o => ({
          id: o.id,
          clientOrderId: o.client_order_id || null,
          symbol: o.symbol,
          side: o.side,
          quantity: String(o.qty ?? o.notional ?? '0'),
          filledQuantity: String(o.filled_qty ?? '0'),
          type: o.type,
          limitPrice: o.limit_price ?? null,
          status: o.status,
          updatedAt: o.updated_at || o.created_at || null,
        })),
      };
    },
    async placeOrder(order) {
      const symbol = cleanSymbol(order.symbol);
      const isCrypto = symbol.includes('/') || /-USD$/.test(symbol);
      const payload = {
        symbol: symbol.replace('-', '/'),
        qty: order.quantity,
        side: order.side,
        type: order.type,
        time_in_force: isCrypto ? 'gtc' : (order.timeInForce || 'day'),
        client_order_id: order.clientOrderId,
        ...(order.type === 'limit' ? { limit_price: order.limitPrice } : {}),
      };
      const placed = await call('orders', { method: 'POST', body: payload });
      return {
        brokerOrderId: placed.id,
        status: placed.status || 'accepted',
        symbol: placed.symbol || symbol,
        side: placed.side || order.side,
        quantity: String(placed.qty ?? order.quantity),
        filledQuantity: String(placed.filled_qty ?? '0'),
        averageFillPrice: placed.filled_avg_price ?? null,
      };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^[A-Za-z0-9_-]{4,100}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid order ID.', 400);
      await call(`orders/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter 2: Trading 212 Public API v0 (EU/UK/Norway Stocks & ETFs — Practice & Live) ----
export function toTrading212Ticker(symbol) {
  const raw = String(symbol || '').trim();
  // Preserve Trading 212's case-sensitive exchange suffixes (e.g. EQNRo_EQ for Oslo Børs, VODl_EQ for LSE).
  if (raw.includes('_')) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,23}$/.test(raw)) fail('INVALID_SYMBOL', 'Enter a valid Trading 212 ticker.', 400);
    return raw;
  }
  const s = cleanSymbol(raw, { allowSlash: false });
  return `${s}_US_EQ`;
}

function createTrading212Adapter(creds, mode, fetcher) {
  const base = mode === 'live' ? 'https://live.trading212.com/api/v0' : 'https://demo.trading212.com/api/v0';
  const headers = { Authorization: creds.apiKey, Accept: 'application/json' };
  async function call(path, { method = 'GET', body } = {}) {
    let res;
    try {
      res = await fetcher(`${base}${path}`, {
        method,
        headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
        ...(body ? { body: JSON.stringify(body) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Trading 212 did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Trading 212 rejected the API key. Check key permissions and Practice vs Live mode.', 403);
    if (res.status === 429) fail('BROKER_RATE_LIMITED', 'Trading 212 rate limit reached. Wait a few seconds and retry.', 429);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.message || j?.code || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `Trading 212 rejected the order: ${String(detail).slice(0, 140)}` : 'Trading 212 rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Trading 212 returned HTTP ${res.status}.`, 503);
    if (res.status === 204) return { accepted: true };
    return readJsonResponse(res, 1_000_000);
  }
  return {
    async sync() {
      let info = null;
      let cash = null;
      try {
        info = await call('/equity/account/summary');
      } catch {
        const [meta, cashOnly] = await Promise.all([
          call('/equity/account/info').catch(() => ({})),
          call('/equity/account/cash'),
        ]);
        info = meta;
        cash = cashOnly;
      }
      const [positions, orders] = await Promise.all([
        call('/equity/positions').catch(() => call('/equity/portfolio')),
        call('/equity/orders').catch(() => []),
      ]);
      const currency = info?.currency || info?.currencyCode || 'EUR';
      const cashAvail = info?.cash?.availableToTrade ?? cash?.free ?? 0;
      const totalVal = info?.totalValue ?? ((cash?.total ?? 0) + (cash?.invested ?? 0));
      const accountId = String(info?.id ?? `t212-${mode}`);
      return {
        accountId,
        accountLabel: `Trading 212 ${mode === 'live' ? 'Live' : 'Practice'} • ${currency}`,
        balances: {
          currency,
          cash: String(cashAvail),
          equity: String(totalVal),
          buyingPower: String(cashAvail),
          lastEquity: String(totalVal),
        },
        positions: (Array.isArray(positions) ? positions : []).map(p => {
          const ticker = p.instrument?.ticker || p.ticker || '';
          const qty = Number(p.quantity ?? 0);
          const avg = Number(p.averagePricePaid ?? p.averagePrice ?? 0);
          const cur = Number(p.currentPrice ?? avg);
          const mv = p.walletImpact?.currentValue ?? (qty * cur);
          return {
            symbol: ticker.replace(/_US_EQ$/, ''),
            brokerSymbol: ticker,
            assetClass: 'equity',
            quantity: String(qty),
            marketValue: String(Number.isFinite(mv) ? mv.toFixed(2) : '0'),
            averageEntryPrice: String(avg),
            currentPrice: String(cur),
            currency: p.instrument?.currency || currency,
            source: `Trading 212 ${mode}`,
            origin: 'broker_synchronized',
          };
        }),
        orders: (Array.isArray(orders) ? orders : []).map(o => ({
          id: String(o.id),
          symbol: String(o.ticker || '').replace(/_US_EQ$/, ''),
          brokerSymbol: o.ticker || '',
          side: Number(o.quantity) < 0 || String(o.side || '').toUpperCase() === 'SELL' ? 'sell' : 'buy',
          quantity: String(Math.abs(Number(o.quantity ?? 0))),
          filledQuantity: String(Math.abs(Number(o.filledQuantity ?? 0))),
          type: String(o.type || 'market').toLowerCase(),
          limitPrice: o.limitPrice != null ? String(o.limitPrice) : null,
          status: String(o.status || 'open').toLowerCase(),
          updatedAt: o.dateModified || o.dateCreated || null,
        })),
      };
    },
    async placeOrder(order) {
      const ticker = toTrading212Ticker(order.symbol);
      const signedQty = order.side === 'sell' ? -Number(order.quantity) : Number(order.quantity);
      const isLimit = order.type === 'limit';
      const path = isLimit ? '/equity/orders/limit' : '/equity/orders/market';
      const body = isLimit
        ? { ticker, quantity: signedQty, limitPrice: Number(order.limitPrice), timeValidity: 'DAY' }
        : { ticker, quantity: signedQty };
      const placed = await call(path, { method: 'POST', body });
      return {
        brokerOrderId: String(placed.id),
        status: String(placed.status || 'accepted').toLowerCase(),
        symbol: ticker.replace(/_US_EQ$/, ''),
        side: order.side,
        quantity: String(order.quantity),
        filledQuantity: String(Math.abs(Number(placed.filledQuantity ?? 0))),
        averageFillPrice: placed.fillPrice != null ? String(placed.fillPrice) : null,
      };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^\d{1,24}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Trading 212 order ID.', 400);
      await call(`/equity/orders/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId: String(brokerOrderId) };
    },
  };
}

// ---- Adapter 3: Revolut X Crypto Exchange API v1.0 (Ed25519 Signed) ----
export function signRevolutXRequest({ timestamp, method, path, query = '', body = '', privateKeyPem }) {
  let keyObj;
  try {
    keyObj = crypto.createPrivateKey({ key: privateKeyPem, format: 'pem' });
  } catch {
    fail('INVALID_PRIVATE_KEY', 'Paste a valid PKCS8 Ed25519 private key in PEM format (-----BEGIN PRIVATE KEY-----).', 400);
  }
  if (keyObj.asymmetricKeyType !== 'ed25519') {
    fail('INVALID_PRIVATE_KEY', 'Revolut X requires an Ed25519 private key.', 400);
  }
  const message = `${timestamp}${method.toUpperCase()}${path}${query}${body}`;
  return crypto.sign(null, Buffer.from(message, 'utf8'), keyObj).toString('base64');
}

function createRevolutXAdapter(creds, fetcher, clock) {
  const host = 'https://revx.revolut.com';
  async function call(path, { method = 'GET', query = '', bodyObj = null } = {}) {
    const timestamp = String(clock());
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
    const sig = signRevolutXRequest({ timestamp, method, path, query, body: bodyStr, privateKeyPem: creds.privateKeyPem });
    const url = `${host}${path}${query ? `?${query}` : ''}`;
    let res;
    try {
      res = await fetcher(url, {
        method,
        headers: {
          'X-Revx-API-Key': creds.apiKey,
          'X-Revx-Timestamp': timestamp,
          'X-Revx-Signature': sig,
          Accept: 'application/json',
          ...(bodyStr ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(bodyStr ? { body: bodyStr } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Revolut X did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Revolut X rejected the API key or Ed25519 signature.', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.message || j?.error || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `Revolut X rejected the order: ${String(detail).slice(0, 140)}` : 'Revolut X rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Revolut X returned HTTP ${res.status}.`, 503);
    if (res.status === 204) return { accepted: true };
    return readJsonResponse(res, 1_000_000);
  }
  return {
    async sync() {
      const [balRes, ordersRes] = await Promise.all([
        call('/api/1.0/balances').catch(() => call('/api/1.0/account/balances')),
        call('/api/1.0/orders/active').catch(() => ({ data: [] })),
      ]);
      const list = Array.isArray(balRes) ? balRes : (balRes?.data || balRes?.balances || []);
      const fiatCodes = new Set(['USD', 'EUR', 'GBP', 'NOK', 'USDC', 'USDT']);
      let cashUsd = 0;
      const positions = [];
      for (const b of list) {
        const currency = String(b.currency || b.asset || '').toUpperCase();
        const total = Number(b.total ?? (Number(b.available || 0) + Number(b.reserved || 0)));
        if (!currency || !(total > 0)) continue;
        if (fiatCodes.has(currency)) {
          if (currency === 'USD' || currency === 'USDC' || currency === 'USDT') cashUsd += total;
        }
        positions.push({
          symbol: fiatCodes.has(currency) ? currency : `${currency}-USD`,
          assetClass: 'crypto',
          quantity: String(b.total ?? total),
          available: String(b.available ?? total),
          marketValue: fiatCodes.has(currency) ? String(total.toFixed(2)) : null,
          averageEntryPrice: null,
          currency: 'USD',
          source: 'Revolut X',
          origin: 'broker_synchronized',
        });
      }
      const open = Array.isArray(ordersRes) ? ordersRes : (ordersRes?.data || []);
      return {
        accountId: `revx-${creds.apiKey.slice(0, 8)}`,
        accountLabel: `Revolut X Live • ${creds.apiKey.slice(-6)}`,
        balances: {
          currency: 'USD',
          cash: String(cashUsd.toFixed(2)),
          equity: String(cashUsd.toFixed(2)),
          buyingPower: String(cashUsd.toFixed(2)),
          lastEquity: String(cashUsd.toFixed(2)),
        },
        positions,
        orders: open.map(o => ({
          id: String(o.id || o.venue_order_id),
          clientOrderId: o.client_order_id || null,
          symbol: String(o.symbol || '').replace('/', '-'),
          side: String(o.side || '').toLowerCase(),
          quantity: String(o.quantity ?? o.base_size ?? '0'),
          filledQuantity: String(o.filled_quantity ?? '0'),
          type: String(o.type || 'limit').toLowerCase(),
          limitPrice: o.price != null ? String(o.price) : null,
          status: String(o.status || 'active').toLowerCase(),
          updatedAt: o.updated_at || o.created_at || null,
        })),
      };
    },
    async placeOrder(order) {
      const rawSym = cleanSymbol(order.symbol).replace('/', '-');
      const symbol = rawSym.includes('-') ? rawSym : `${rawSym}-USD`;
      const orderConfiguration = order.type === 'limit'
        ? { limit: { base_size: order.quantity, price: order.limitPrice } }
        : { market: { base_size: order.quantity } };
      const bodyObj = {
        client_order_id: order.clientOrderId,
        symbol,
        side: order.side.toUpperCase(),
        order_configuration: orderConfiguration,
      };
      const res = await call('/api/1.0/orders', { method: 'POST', bodyObj });
      const data = res?.data || res;
      return {
        brokerOrderId: String(data.venue_order_id || data.id || order.clientOrderId),
        status: String(data.state || data.status || 'accepted').toLowerCase(),
        symbol,
        side: order.side,
        quantity: String(order.quantity),
        filledQuantity: String(data.filled_quantity ?? '0'),
        averageFillPrice: data.average_fill_price ?? null,
      };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^[A-Za-z0-9_-]{4,100}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Revolut X order ID.', 400);
      await call(`/api/1.0/orders/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter 4: Kraken REST API v0 (HMAC-SHA512 Signed) ----
export function signKrakenRequest({ path, nonce, postData, apiSecret }) {
  let secretBuf;
  try {
    secretBuf = Buffer.from(apiSecret, 'base64');
    if (!secretBuf.length) throw new Error();
  } catch {
    fail('INVALID_PRIVATE_KEY', 'Kraken private key must be valid Base64.', 400);
  }
  const sha = crypto.createHash('sha256').update(String(nonce) + postData, 'utf8').digest();
  return crypto.createHmac('sha512', secretBuf).update(Buffer.concat([Buffer.from(path, 'utf8'), sha])).digest('base64');
}

function createKrakenAdapter(creds, fetcher, clock) {
  const host = 'https://api.kraken.com';
  async function call(path, params = {}) {
    const nonce = String(clock() * 1000);
    const form = new URLSearchParams({ nonce, ...params }).toString();
    const sig = signKrakenRequest({ path, nonce, postData: form, apiSecret: creds.apiSecret });
    let res;
    try {
      res = await fetcher(`${host}${path}`, {
        method: 'POST',
        headers: {
          'API-Key': creds.apiKey,
          'API-Sign': sig,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: form,
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Kraken did not respond in time.', 503);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Kraken returned HTTP ${res.status}.`, 503);
    const data = await readJsonResponse(res, 1_000_000);
    if (Array.isArray(data?.error) && data.error.length) {
      const msg = data.error.join('; ');
      if (/invalid key|permission denied|invalid signature/i.test(msg)) {
        fail('BROKER_AUTHORIZATION_REQUIRED', `Kraken rejected credentials: ${msg.slice(0, 120)}`, 403);
      }
      fail('BROKER_ORDER_REJECTED', `Kraken rejected the request: ${msg.slice(0, 140)}`, 422);
    }
    return data?.result || {};
  }
  const cleanAsset = code => ({ XXBT: 'BTC', XBT: 'BTC', XETH: 'ETH', ZUSD: 'USD', ZEUR: 'EUR', ZGBP: 'GBP' }[code] || code.replace(/^[XZ](?=[A-Z]{3}$)/, ''));
  return {
    async sync() {
      const [balances, openOrders] = await Promise.all([
        call('/0/private/Balance'),
        call('/0/private/OpenOrders').catch(() => ({ open: {} })),
      ]);
      let cashUsd = 0;
      const positions = [];
      for (const [asset, rawQty] of Object.entries(balances || {})) {
        const qty = Number(rawQty);
        if (!(qty > 0)) continue;
        const sym = cleanAsset(asset);
        if (sym === 'USD' || sym === 'USDC' || sym === 'USDT') cashUsd += qty;
        positions.push({
          symbol: ['USD', 'EUR', 'GBP', 'USDC', 'USDT'].includes(sym) ? sym : `${sym}-USD`,
          assetClass: 'crypto',
          quantity: String(rawQty),
          marketValue: ['USD', 'USDC', 'USDT'].includes(sym) ? String(qty.toFixed(2)) : null,
          averageEntryPrice: null,
          currency: 'USD',
          source: 'Kraken',
          origin: 'broker_synchronized',
        });
      }
      const orders = Object.entries(openOrders?.open || {}).map(([txid, o]) => ({
        id: txid,
        symbol: o.descr?.pair || '',
        side: o.descr?.type || 'buy',
        quantity: String(o.vol ?? '0'),
        filledQuantity: String(o.vol_exec ?? '0'),
        type: o.descr?.ordertype || 'limit',
        limitPrice: o.descr?.price && o.descr.price !== '0' ? String(o.descr.price) : null,
        status: o.status || 'open',
        updatedAt: o.opentm ? new Date(Number(o.opentm) * 1000).toISOString() : null,
      }));
      return {
        accountId: `kraken-${creds.apiKey.slice(0, 8)}`,
        accountLabel: `Kraken Live • ${creds.apiKey.slice(-6)}`,
        balances: {
          currency: 'USD',
          cash: String(cashUsd.toFixed(2)),
          equity: String(cashUsd.toFixed(2)),
          buyingPower: String(cashUsd.toFixed(2)),
          lastEquity: String(cashUsd.toFixed(2)),
        },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      const pair = cleanSymbol(order.symbol).replace(/[-/]/g, '').replace(/^BTC/, 'XBT');
      const params = {
        pair: /USD$|EUR$|GBP$|USDT$/.test(pair) ? pair : `${pair}USD`,
        type: order.side,
        ordertype: order.type,
        volume: order.quantity,
        ...(order.type === 'limit' ? { price: order.limitPrice } : {}),
      };
      const res = await call('/0/private/AddOrder', params);
      const txid = Array.isArray(res.txid) ? res.txid[0] : String(res.txid || '');
      return {
        brokerOrderId: txid,
        status: 'accepted',
        symbol: order.symbol,
        side: order.side,
        quantity: String(order.quantity),
        filledQuantity: '0',
        averageFillPrice: null,
      };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^[A-Za-z0-9_-]{4,64}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Kraken order ID.', 400);
      await call('/0/private/CancelOrder', { txid: brokerOrderId });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter 5: Interactive Brokers Flex Web Service v3 (Read-Only Live Sync) ----
function createIbkrFlexAdapter(creds, fetcher) {
  const FLEX = 'https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService/';
  async function flexCall(fn, q) {
    let res;
    try {
      res = await fetcher(`${FLEX}${fn}?${new URLSearchParams({ t: creds.flexToken, q, v: '3' })}`, {
        headers: { 'User-Agent': 'NortivoEngine/1.0' },
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Interactive Brokers Flex Web Service did not answer.', 503);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', 'Interactive Brokers Flex Web Service returned an error.', 503);
    return res.text();
  }
  return {
    async sync() {
      const initXml = await flexCall('SendRequest', creds.queryId);
      const init = parseFlexAnswer(initXml);
      if (!init?.ref) {
        const msg = init?.problem === 'token' ? 'IBKR Flex token was rejected.'
          : init?.problem === 'query' ? 'IBKR Flex Query ID was not found.'
            : 'IBKR Flex could not start the statement request.';
        fail('BROKER_AUTHORIZATION_REQUIRED', msg, 422);
      }
      let parsed = null;
      for (const delay of [0, 1500, 3000]) {
        if (delay) await new Promise(r => setTimeout(r, delay));
        const xml = await flexCall('GetStatement', init.ref);
        const ans = parseFlexAnswer(xml);
        if (!ans) {
          parsed = parseFlexStatement(xml);
          break;
        }
        if (ans.problem !== 'busy') {
          fail('BROKER_UNAVAILABLE', `IBKR Flex error (${ans.problem}).`, 422);
        }
      }
      if (!parsed?.snap) {
        const missing = parsed?.missing?.length ? ` Missing sections: ${parsed.missing.join(', ')}.` : '';
        fail('BROKER_SNAPSHOT_INVALID', `IBKR Flex statement was incomplete.${missing}`, 422);
      }
      const snap = parsed.snap;
      const posVal = snap.positions.reduce((s, p) => s + (Number(p.marketValue) || 0), 0);
      return {
        accountId: `ibkr-flex-${creds.queryId}`,
        accountLabel: `IBKR Flex • Query ${creds.queryId} (${snap.base})`,
        balances: {
          currency: snap.base,
          cash: String(snap.cash ?? 0),
          equity: String(Math.round((Number(snap.cash || 0) + posVal) * 100) / 100),
          buyingPower: String(snap.cash ?? 0),
          lastEquity: String(Math.round((Number(snap.cash || 0) + posVal) * 100) / 100),
        },
        positions: snap.positions.map(p => ({
          symbol: p.symbol,
          name: p.name,
          assetClass: p.assetClass || 'STK',
          isin: p.isin || null,
          quantity: String(p.quantity),
          marketValue: String(p.marketValue ?? '0'),
          averageEntryPrice: p.costBasis != null && p.quantity ? String((p.costBasis / p.quantity).toFixed(4)) : null,
          currentPrice: p.markPrice != null ? String(p.markPrice) : null,
          currency: snap.base,
          source: 'IBKR Flex',
          origin: 'broker_synchronized',
        })),
        orders: [],
      };
    },
    async placeOrder() {
      fail('BROKER_READ_ONLY', 'Interactive Brokers Flex is read-only holdings sync. Place orders at IBKR or connect a trading broker (Alpaca, Trading 212, Revolut X, Kraken).', 403);
    },
    async cancelOrder() {
      fail('BROKER_READ_ONLY', 'Interactive Brokers Flex is read-only.', 403);
    },
  };
}

function adapterFor(adapter, creds, mode, fetcher, clock) {
  if (adapter === 'alpaca_key') return createAlpacaKeyAdapter(creds, mode, fetcher);
  if (adapter === 'trading212') return createTrading212Adapter(creds, mode, fetcher);
  if (adapter === 'revolut_x') return createRevolutXAdapter(creds, fetcher, clock);
  if (adapter === 'kraken') return createKrakenAdapter(creds, fetcher, clock);
  if (adapter === 'ibkr_flex') return createIbkrFlexAdapter(creds, fetcher);
  fail('UNKNOWN_BROKER', 'Unsupported broker adapter.', 400);
}

function extractCredentials(adapter, body) {
  const reqStr = (k, label, max = 4096) => {
    const v = String(body[k] ?? '').trim();
    if (!v || v.length > max) fail('INVALID_CREDENTIALS', `Provide a valid ${label}.`, 400);
    return v;
  };
  if (adapter === 'alpaca_key') {
    return { apiKey: reqStr('apiKey', 'Alpaca API Key ID', 128), apiSecret: reqStr('apiSecret', 'Alpaca API Secret Key', 256) };
  }
  if (adapter === 'trading212') {
    return { apiKey: reqStr('apiKey', 'Trading 212 API Key', 256) };
  }
  if (adapter === 'revolut_x') {
    const apiKey = reqStr('apiKey', 'Revolut X API Key', 128);
    const privateKeyPem = reqStr('privateKeyPem', 'Ed25519 Private Key PEM', 4096);
    // Validate PEM locally before hitting network
    signRevolutXRequest({ timestamp: '0', method: 'GET', path: '/api/1.0/balances', privateKeyPem });
    return { apiKey, privateKeyPem };
  }
  if (adapter === 'kraken') {
    const apiKey = reqStr('apiKey', 'Kraken API Key', 256);
    const apiSecret = reqStr('apiSecret', 'Kraken Private Key', 512);
    signKrakenRequest({ path: '/0/private/Balance', nonce: '1', postData: 'nonce=1', apiSecret });
    return { apiKey, apiSecret };
  }
  if (adapter === 'ibkr_flex') {
    const flexToken = reqStr('flexToken', 'IBKR Flex Token', 128);
    const queryId = reqStr('queryId', 'IBKR Flex Query ID', 32);
    if (!/^[0-9]{1,12}$/.test(queryId)) fail('INVALID_CREDENTIALS', 'IBKR Flex Query ID must be numeric.', 400);
    return { flexToken, queryId };
  }
  fail('UNKNOWN_BROKER', 'Unsupported broker adapter.', 400);
}

export async function connectDirectBroker(ctx, body) {
  requestId(body.requestId);
  await ctx.requireFeature('broker.connect');
  const adapter = String(body.provider || '').trim();
  const meta = DIRECT_BROKER_MAP[adapter];
  if (!meta) fail('UNKNOWN_BROKER', 'Select a supported brokerage provider.', 400);
  const mode = String(body.mode || meta.modes[0]).trim();
  if (!meta.modes.includes(mode)) {
    fail('INVALID_BROKER_MODE', `${meta.name} supports: ${meta.modes.join(', ')}.`, 400);
  }
  const release = await liveRelease(ctx);
  if (mode === 'live' && meta.canTrade) {
    if (!canUseLiveBroker(ctx, release.enabled)) {
      fail('LIVE_RELEASE_BLOCKED', 'Live real-money trading is restricted to verified live releases or workspace owners. Connect a Paper/Practice account or IBKR Flex read-only sync.', 403);
    }
    if (body.liveConfirmed !== true) {
      fail('LIVE_CONSENT_REQUIRED', 'Confirm that this connects a real-money live trading account.', 400);
    }
  }

  const creds = extractCredentials(adapter, body);
  const fetcher = ctx.fetcher || fetch;
  const clock = ctx.clock || (() => ctx.now || Date.now());
  const client = adapterFor(adapter, creds, mode, fetcher, clock);
  const synced = await client.sync();

  const connectionId = crypto.randomUUID();
  const now = clock();
  const value = {
    id: connectionId,
    ownerId: ctx.user.id,
    adapter,
    provider: meta.name,
    mode,
    accountId: synced.accountId,
    accountLabel: synced.accountLabel,
    status: 'connected',
    automationEnabled: false,
    automationRevision: 0,
    token: encryptDirectCredentials(creds, ctx.user.id, connectionId, ctx.env, mode),
    connectedAt: now,
    lastSyncAt: now,
    balances: synced.balances,
    positions: synced.positions,
    orders: synced.orders,
    risk: { maxOrderNotional: '5000', maxPositionNotional: '25000', maxDailyLoss: '1000', maxOrdersPerDay: 25 },
  };
  const key = `${ctx.user.id}:${connectionId}`;
  const res = await ctx.store.transact([change('broker_connections', key, ctx.user.id, null, value)]);
  if (res.status !== 'applied') fail('CONCURRENT_UPDATE', 'Could not save broker connection. Try again.', 409);
  return { connection: publicDirectConnection(value) };
}

export async function syncDirectBroker(ctx, connectionId) {
  const key = `${ctx.user.id}:${connectionId}`;
  const row = await owned(ctx.store, 'broker_connections', key, ctx.user.id);
  if (row.value.status !== 'connected') fail('BROKER_AUTHORIZATION_REQUIRED', 'Reconnect this broker account first.', 403);
  const creds = decryptDirectCredentials(row.value.token, ctx.user.id, connectionId, ctx.env, row.value.mode);
  const clock = ctx.clock || (() => ctx.now || Date.now());
  const client = adapterFor(row.value.adapter, creds, row.value.mode, ctx.fetcher || fetch, clock);
  try {
    const synced = await client.sync();
    const updated = await updateRecord(ctx.store, 'broker_connections', key, ctx.user.id, current => ({
      ...current,
      accountLabel: synced.accountLabel,
      lastSyncAt: clock(),
      balances: synced.balances,
      positions: synced.positions,
      orders: synced.orders,
      stoppedReason: null,
    }));
    return publicDirectConnection(updated);
  } catch (error) {
    if (error.code === 'BROKER_AUTHORIZATION_REQUIRED') {
      await updateRecord(ctx.store, 'broker_connections', key, ctx.user.id, current => ({
        ...current,
        status: 'authorization_required',
        stoppedReason: error.message,
      }));
    }
    throw error;
  }
}

export async function submitDirectBrokerOrder(ctx, body) {
  const rid = requestId(body.requestId);
  await ctx.requireFeature('order.submit');
  if (body.confirmed !== true) fail('ORDER_CONFIRMATION_REQUIRED', 'Review and confirm this order before submitting to your broker.', 400);
  const side = String(body.side || '').toLowerCase();
  const type = String(body.type || 'market').toLowerCase();
  if (!['buy', 'sell'].includes(side)) fail('UNSUPPORTED_ORDER', 'Choose buy or sell.', 400);
  if (!['market', 'limit'].includes(type)) fail('UNSUPPORTED_ORDER', 'Choose market or limit order type.', 400);
  const quantity = cleanPositiveNumber(body.quantity, 'order quantity');
  const limitPrice = type === 'limit' ? cleanPositiveNumber(body.limitPrice, 'limit price') : null;

  const key = `${ctx.user.id}:${body.connectionId}`;
  const row = await owned(ctx.store, 'broker_connections', key, ctx.user.id);
  const conn = row.value;
  const symbol = conn.adapter === 'trading212' && String(body.symbol || '').includes('_')
    ? toTrading212Ticker(body.symbol)
    : cleanSymbol(body.symbol || body.instrumentId?.split(':')[1] || '');
  const meta = DIRECT_BROKER_MAP[conn.adapter];
  if (!meta) fail('UNKNOWN_BROKER', 'This connection is not a direct broker.', 400);
  if (!meta.canTrade) fail('BROKER_READ_ONLY', `${meta.name} is read-only holdings sync.`, 403);
  if (conn.status !== 'connected') fail('BROKER_AUTHORIZATION_REQUIRED', 'Reconnect this broker before placing orders.', 403);
  const release = await liveRelease(ctx);
  if (conn.mode === 'live' && !canUseLiveBroker(ctx, release.enabled)) {
    fail('LIVE_RELEASE_BLOCKED', 'Live real-money trading is restricted to verified live releases or workspace owners.', 403);
  }

  // Idempotency guard via order_intents
  const intentKey = `${ctx.user.id}:${rid}`;
  const digest = commandDigest({ connectionId: conn.id, symbol, side, quantity, type, limitPrice });
  const existing = await ctx.store.get('order_intents', intentKey);
  if (existing) {
    if (existing.ownerId !== ctx.user.id || existing.value.digest !== digest) {
      fail('IDEMPOTENCY_CONFLICT', 'This order request ID was already used.', 409);
    }
    return { intent: existing.value, replayed: true, mode: conn.mode };
  }

  // Risk guard: check estimated notional when limitPrice or referencePrice is provided
  const refPx = Number(limitPrice || body.referencePrice || 0);
  const maxNotional = Number(conn.risk?.maxOrderNotional || 0);
  if (refPx > 0 && maxNotional > 0 && Number(quantity) * refPx > maxNotional) {
    fail('ORDER_LIMIT', `Estimated order value exceeds your $${maxNotional.toLocaleString('en-US')} per-order limit. Update risk limits to override.`, 409);
  }

  const creds = decryptDirectCredentials(conn.token, ctx.user.id, conn.id, ctx.env, conn.mode);
  const clock = ctx.clock || (() => ctx.now || Date.now());
  const client = adapterFor(conn.adapter, creds, conn.mode, ctx.fetcher || fetch, clock);
  const clientOrderId = `ntv-${crypto.createHash('sha256').update(`${ctx.user.id}:${rid}`).digest('hex').slice(0, 28)}`;

  const placed = await client.placeOrder({
    symbol,
    side,
    quantity,
    type,
    limitPrice,
    timeInForce: body.timeInForce || 'day',
    clientOrderId,
  });

  const now = clock();
  const intent = {
    id: rid,
    digest,
    ownerId: ctx.user.id,
    connectionId: conn.id,
    adapter: conn.adapter,
    provider: meta.name,
    accountId: conn.accountId,
    mode: conn.mode,
    symbol: placed.symbol,
    side: placed.side,
    quantity: placed.quantity,
    type,
    limitPrice,
    timeInForce: body.timeInForce || 'day',
    clientOrderId,
    brokerOrderId: placed.brokerOrderId,
    status: placed.status,
    filledQuantity: placed.filledQuantity,
    averageFillPrice: placed.averageFillPrice,
    createdAt: now,
    brokerUpdatedAt: now,
  };
  await ctx.store.transact([change('order_intents', intentKey, ctx.user.id, null, intent)]);

  // Immediately refresh live positions/balances/open orders so Holdings reflects the trade
  let connection = null;
  try {
    connection = await syncDirectBroker(ctx, conn.id);
  } catch { /* order succeeded even if immediate refresh lagged */ }

  return { intent, connection, mode: conn.mode, submitted: true };
}

export async function cancelDirectBrokerOrder(ctx, body) {
  requestId(body.requestId);
  let connectionId = body.connectionId;
  let brokerOrderId = body.brokerOrderId;
  let intentRow = null;

  if (body.intentId && (!connectionId || !brokerOrderId)) {
    intentRow = await owned(ctx.store, 'order_intents', `${ctx.user.id}:${body.intentId}`, ctx.user.id);
    connectionId = intentRow.value.connectionId;
    brokerOrderId = intentRow.value.brokerOrderId;
  }
  if (!connectionId || !brokerOrderId) fail('INVALID_ORDER_ID', 'Specify the broker order ID to cancel.', 400);

  const key = `${ctx.user.id}:${connectionId}`;
  const row = await owned(ctx.store, 'broker_connections', key, ctx.user.id);
  const conn = row.value;
  const creds = decryptDirectCredentials(conn.token, ctx.user.id, conn.id, ctx.env, conn.mode);
  const clock = ctx.clock || (() => ctx.now || Date.now());
  const client = adapterFor(conn.adapter, creds, conn.mode, ctx.fetcher || fetch, clock);

  await client.cancelOrder(brokerOrderId);

  if (intentRow) {
    await updateRecord(ctx.store, 'order_intents', intentRow.key, ctx.user.id, current => ({
      ...current,
      status: 'canceled',
      brokerUpdatedAt: clock(),
    }));
  }
  let connection = null;
  try {
    connection = await syncDirectBroker(ctx, conn.id);
  } catch { /* ignore sync lag */ }

  return { canceled: true, brokerOrderId, connection };
}
