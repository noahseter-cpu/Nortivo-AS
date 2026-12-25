// Dedicated Global Stock & ETF Broker Adapters for Nortivo Terminal Pro (brings total to 42 official APIs/bridges).
// Real official REST / OAuth 1.0a / HMAC-SHA256 / Open Finance APIs — zero scraping, zero fake mocks:
//   Global / US / EU Stocks: eToro Public API, Webull OpenAPI, E*TRADE (OAuth 1.0a), Capital.com, Lime Trading (US DMA), Longbridge (US/HK/SG)
//   European Open Finance:   Powens Wealth API (1,800+ EU banks & stock brokers incl. Revolut Invest, Trade Republic, DEGIRO, BoursoBank, Fortuneo)
//   India NSE / BSE Stocks:  Upstox API v2, Dhan HQ API v2, Angel One SmartAPI, FYERS API v3
import crypto from 'node:crypto';
import { fail } from '../terminal/security.mjs';
import { readJsonResponse } from './providers-core.mjs';

function cleanStockSym(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9.:/_-]{0,31}$/.test(s)) {
    fail('INVALID_SYMBOL', 'Enter a valid stock or ETF ticker (e.g. AAPL, NVDA, EQNR.OL, 700.HK).', 400);
  }
  return s;
}

function pctEnc(str) {
  return encodeURIComponent(String(str)).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

// ---- Exported Cryptographic Signers (Unit-Tested) ----
export function signEtradeOAuth1({ method, url, consumerKey, consumerSecret, accessToken, tokenSecret, timestamp, nonce, extraParams = {} }) {
  const u = new URL(url);
  const baseUrl = `${u.origin}${u.pathname}`;
  const oauth = {
    oauth_consumer_key: consumerKey,
    oauth_nonce: nonce || crypto.randomBytes(16).toString('hex'),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(timestamp ?? Math.floor(Date.now() / 1000)),
    oauth_token: accessToken,
    oauth_version: '1.0',
  };
  const pairs = [];
  for (const [k, v] of u.searchParams.entries()) pairs.push([pctEnc(k), pctEnc(v)]);
  for (const [k, v] of Object.entries(extraParams)) pairs.push([pctEnc(k), pctEnc(v)]);
  for (const [k, v] of Object.entries(oauth)) pairs.push([pctEnc(k), pctEnc(v)]);
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  const paramStr = pairs.map(([k, v]) => `${k}=${v}`).join('&');
  const baseStr = `${method.toUpperCase()}&${pctEnc(baseUrl)}&${pctEnc(paramStr)}`;
  const signingKey = `${pctEnc(consumerSecret)}&${pctEnc(tokenSecret)}`;
  const sig = crypto.createHmac('sha1', signingKey).update(baseStr, 'utf8').digest('base64');
  const hdrParams = { ...oauth, oauth_signature: sig };
  return 'OAuth ' + Object.keys(hdrParams).sort().map(k => `${pctEnc(k)}="${pctEnc(hdrParams[k])}"`).join(', ');
}

export function signWebullOpenApi({ host, path, query = {}, body = '', appKey, appSecret, timestamp, nonce }) {
  const signHeaders = {
    host,
    'x-app-key': appKey,
    'x-signature-algorithm': 'HMAC-SHA256',
    'x-signature-nonce': nonce,
    'x-signature-version': '1.0',
    'x-timestamp': timestamp,
  };
  const all = { ...query, ...signHeaders };
  const sorted = Object.keys(all).sort().map(k => `${k}=${all[k]}`).join('&');
  const bodyMd5 = body ? crypto.createHash('md5').update(body, 'utf8').digest('hex').toUpperCase() : '';
  const payload = bodyMd5 ? `${path}&${sorted}&${bodyMd5}` : `${path}&${sorted}`;
  const encoded = encodeURIComponent(payload);
  return crypto.createHmac('sha256', `${appSecret}&`).update(encoded, 'utf8').digest('base64');
}

export const STOCK_BROKERS_EXT = Object.freeze([
  {
    id: 'etoro',
    name: 'eToro (Public API)',
    badge: 'ETOR',
    category: 'stocks',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'crypto'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market'],
    region: 'US / Europe / Norway / UK / Global',
    manageUrl: 'https://api-portal.etoro.com/',
    fields: [
      { name: 'apiKey', label: 'eToro Public API Key', secret: false, placeholder: 'x-api-key from Settings → Trading → API Key Management' },
      { name: 'userKey', label: 'eToro User Key', secret: true, placeholder: 'x-user-key (Demo or Real key)' },
    ],
    guide: 'Open eToro Web → Settings → Trading → API Key Management (or api-portal.etoro.com). Generate a Demo (Paper) or Real (Live) key pair with Read + Write permissions for stocks, ETFs & crypto.',
  },
  {
    id: 'webull',
    name: 'Webull (OpenAPI)',
    badge: 'WBL',
    category: 'stocks',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'options'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'US / UK / EU / HK / JP / AU',
    manageUrl: 'https://developer.webull.com/',
    fields: [
      { name: 'appKey', label: 'Webull App Key', secret: false, placeholder: 'App Key from developer.webull.com' },
      { name: 'appSecret', label: 'Webull App Secret', secret: true, placeholder: 'HMAC-SHA256 App Secret' },
      { name: 'accountId', label: 'Account ID (optional · auto-detected)', secret: false, optional: true, placeholder: 'Leave blank to auto-detect' },
      { name: 'region', label: 'Region (optional · us, eu, hk)', secret: false, optional: true, placeholder: 'us (default), eu, or hk' },
    ],
    guide: 'Register on developer.webull.com to obtain your official Webull OpenAPI App Key & App Secret. Supports Paper Sandbox (api.sandbox.webull.com) and Live accounts across US, EU & HK stocks/ETFs.',
  },
  {
    id: 'etrade',
    name: 'E*TRADE (Morgan Stanley)',
    badge: 'ETRD',
    category: 'stocks',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'options'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'US',
    manageUrl: 'https://developer.etrade.com/',
    fields: [
      { name: 'consumerKey', label: 'OAuth Consumer Key', secret: false, placeholder: 'Sandbox or Live Consumer Key' },
      { name: 'consumerSecret', label: 'OAuth Consumer Secret', secret: true, placeholder: 'OAuth 1.0a Consumer Secret' },
      { name: 'accessToken', label: 'OAuth Access Token', secret: true, placeholder: 'Authorized OAuth 1.0a Access Token' },
      { name: 'tokenSecret', label: 'OAuth Token Secret', secret: true, placeholder: 'Authorized OAuth 1.0a Token Secret' },
      { name: 'accountIdKey', label: 'Account ID Key (optional · auto-detected)', secret: false, optional: true, placeholder: 'Leave blank to auto-detect' },
    ],
    guide: 'Open developer.etrade.com → Create Sandbox (Paper) or Live key and complete OAuth 1.0a token authorization. Nortivo signs every request with HMAC-SHA1 for live portfolio sync and Preview + Place equity orders.',
  },
  {
    id: 'capital_com',
    name: 'Capital.com (Stocks & ETFs)',
    badge: 'CAP',
    category: 'stocks',
    usSupported: false,
    assetClasses: ['stocks', 'etfs', 'indices', 'fx'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit'],
    region: 'US & Global Stocks · EU / Norway / UK / AU Accounts',
    manageUrl: 'https://capital.com/',
    fields: [
      { name: 'apiKey', label: 'Capital.com API Key', secret: false, placeholder: 'X-CAP-API-KEY from Settings → API integrations' },
      { name: 'cstToken', label: 'Session CST Token', secret: true, placeholder: 'CST header from /api/v1/session' },
      { name: 'securityToken', label: 'Session X-SECURITY-TOKEN', secret: true, placeholder: 'X-SECURITY-TOKEN header from /api/v1/session' },
    ],
    guide: 'Open Capital.com → Settings → API integrations to generate a Demo (Paper) or Live API key and session CST + X-SECURITY-TOKEN. Trades 3,000+ US, European & Oslo stocks/ETFs.',
  },
  {
    id: 'lime_trading',
    name: 'Lime Trading (US DMA)',
    badge: 'LIME',
    category: 'stocks',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'options'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'US Direct Market Access',
    manageUrl: 'https://lime.co/api/',
    fields: [
      { name: 'accessToken', label: 'Lime API Bearer Token', secret: true, placeholder: 'Bearer access token from Lime Trader API' },
      { name: 'accountNumber', label: 'Account Number (optional · auto-detected)', secret: false, optional: true, placeholder: 'e.g. 12345678@vision' },
    ],
    guide: 'Direct Market Access (DMA) for US stocks, ETFs & options via api.lime.co. Paste your Lime Trader OAuth Bearer token for live balances, positions & smart-routed equity orders.',
  },
  {
    id: 'longbridge',
    name: 'Longbridge (US · HK · SG Stocks)',
    badge: 'LB',
    category: 'stocks',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'options'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit'],
    region: 'US / Hong Kong / Singapore / Global',
    manageUrl: 'https://open.longbridge.com/',
    fields: [
      { name: 'accessToken', label: 'Longbridge OAuth2 Access Token', secret: true, placeholder: 'Bearer token from open.longbridge.com' },
    ],
    guide: 'Open open.longbridge.com → Developer Center → generate an OAuth 2.0 Access Token. Supports both Paper simulation (x-papertrading: true) and Live US, HK & Singapore stock trading.',
  },
  {
    id: 'powens',
    name: 'Powens EU Open Finance (Revolut · Trade Republic · DEGIRO)',
    badge: 'POW',
    category: 'universal',
    usSupported: false,
    assetClasses: ['stocks', 'etfs', 'bonds', 'funds'],
    modes: ['live'],
    canTrade: false,
    orderTypes: [],
    region: 'Europe & UK (1,800+ Banks & Stock Brokers)',
    manageUrl: 'https://www.powens.com/',
    fields: [
      { name: 'domain', label: 'Powens Domain Prefix', secret: false, placeholder: 'e.g. my-app (for my-app.biapi.pro)' },
      { name: 'accessToken', label: 'Powens User Access Token', secret: true, placeholder: 'Bearer user token from Powens Connect' },
    ],
    guide: 'Official European Open Finance Wealth aggregator supporting Revolut Invest, Trade Republic, DEGIRO, BoursoBank, Fortuneo, Fineco, Scalable Capital, Saxo & 1,800+ EU institutions (live read-only holdings & ISINs).',
  },
  {
    id: 'upstox',
    name: 'Upstox (NSE / BSE Stocks)',
    badge: 'UPX',
    category: 'stocks',
    usSupported: false,
    assetClasses: ['stocks', 'etfs', 'options', 'futures'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'India (NSE / BSE · 13M+ Traders)',
    manageUrl: 'https://upstox.com/developer/api-documentation/',
    fields: [
      { name: 'accessToken', label: 'Upstox OAuth2 Access Token', secret: true, placeholder: 'Daily Bearer token from Upstox API v2' },
    ],
    guide: 'Open Upstox Developer Apps → authorize your app and paste your Upstox API v2 Bearer access token for live NSE/BSE holdings, margin & equity orders.',
  },
  {
    id: 'dhan',
    name: 'Dhan HQ (NSE / BSE Stocks)',
    badge: 'DHAN',
    category: 'stocks',
    usSupported: false,
    assetClasses: ['stocks', 'etfs', 'options', 'futures'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'India (NSE / BSE · Sandbox & Live)',
    manageUrl: 'https://dhanhq.co/',
    fields: [
      { name: 'clientId', label: 'Dhan Client ID', secret: false, placeholder: 'Numeric Dhan Client ID' },
      { name: 'accessToken', label: 'Dhan Access Token', secret: true, placeholder: 'Access token from web.dhan.co → My Profile → DhanHQ APIs' },
    ],
    guide: 'Open web.dhan.co → My Profile → DhanHQ Trading APIs to generate an Access Token. Choose Paper for Dhan Sandbox (sandbox.dhan.co/v2) or Live for real NSE/BSE execution.',
  },
  {
    id: 'angelone',
    name: 'Angel One (SmartAPI)',
    badge: 'ANG',
    category: 'stocks',
    usSupported: false,
    assetClasses: ['stocks', 'etfs', 'options', 'futures'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'India (NSE / BSE · 25M+ Traders)',
    manageUrl: 'https://smartapi.angelone.in/',
    fields: [
      { name: 'apiKey', label: 'SmartAPI Key (X-PrivateKey)', secret: false, placeholder: 'API Key from smartapi.angelone.in' },
      { name: 'jwtToken', label: 'SmartAPI Session JWT Token', secret: true, placeholder: 'Bearer JWT token from SmartAPI login' },
    ],
    guide: 'Open smartapi.angelone.in → create an app and paste your SmartAPI Key + session JWT token to sync holdings, funds & execute NSE/BSE equity orders.',
  },
  {
    id: 'fyers',
    name: 'FYERS (API v3 Stocks)',
    badge: 'FYR',
    category: 'stocks',
    usSupported: false,
    assetClasses: ['stocks', 'etfs', 'options', 'futures'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'India (NSE / BSE)',
    manageUrl: 'https://myapi.fyers.in/',
    fields: [
      { name: 'appId', label: 'FYERS App ID', secret: false, placeholder: 'e.g. ABCD1234-100' },
      { name: 'accessToken', label: 'FYERS Access Token', secret: true, placeholder: 'Session access_token from FYERS API v3' },
    ],
    guide: 'Open myapi.fyers.in → copy your App ID and active v3 Access Token to sync live holdings, funds & route NSE/BSE equity orders.',
  },
]);

// ---- Adapter 1: eToro Public API (Demo Paper & Live) ----
function createEtoroAdapter(creds, mode, fetcher) {
  const base = 'https://public-api.etoro.com/api/v1';
  const seg = mode === 'live' ? '' : '/demo';
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    let res;
    try {
      res = await fetcher(`${base}${path}`, {
        method,
        headers: {
          'x-api-key': creds.apiKey,
          'x-user-key': creds.userKey,
          'x-request-id': crypto.randomUUID(),
          Accept: 'application/json',
          ...(bodyObj ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'eToro Public API did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'eToro rejected the API key or User key. Verify Demo vs Real key.', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.message || j?.errorMessage || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `eToro rejected the order: ${String(detail).slice(0, 140)}` : 'eToro rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `eToro returned HTTP ${res.status}.`, 503);
    if (res.status === 204) return { accepted: true };
    return readJsonResponse(res, 1_500_000);
  }
  return {
    async sync() {
      const data = await call(`/trading/info${seg}/portfolio`);
      const pf = data?.clientPortfolio || data?.portfolio || data || {};
      const credit = Number(pf.credit ?? pf.cash ?? 0);
      const rawPos = Array.isArray(pf.positions) ? pf.positions : [];
      const positions = rawPos.map(p => {
        const units = Number(p.units ?? p.quantity ?? 0);
        const amt = Number(p.amount ?? p.marketValue ?? 0);
        return {
          symbol: String(p.symbol || p.instrumentName || p.instrumentID || p.instrumentId || ''),
          brokerSymbol: String(p.instrumentID ?? p.instrumentId ?? p.symbol ?? ''),
          assetClass: 'equity',
          quantity: String(p.isBuy === false ? -units : units),
          marketValue: String(amt.toFixed(2)),
          averageEntryPrice: p.openRate != null ? String(p.openRate) : null,
          currentPrice: p.currentRate != null ? String(p.currentRate) : null,
          unrealizedPl: p.netProfit != null ? String(p.netProfit) : null,
          currency: 'USD',
          source: `eToro ${mode}`,
          origin: 'broker_synchronized',
        };
      });
      const posVal = positions.reduce((s, p) => s + Number(p.marketValue || 0), 0);
      const equity = Number(pf.totalEquity ?? pf.equity ?? (credit + posVal));
      const orders = (Array.isArray(pf.orders) ? pf.orders : []).map(o => ({
        id: String(o.orderID ?? o.orderId ?? o.id),
        symbol: String(o.symbol || o.instrumentID || ''),
        side: o.isBuy === false ? 'sell' : 'buy',
        quantity: String(o.units ?? o.amount ?? '0'),
        filledQuantity: '0',
        type: 'market',
        status: String(o.status || 'pending').toLowerCase(),
        updatedAt: o.openDateTime || null,
      }));
      return {
        accountId: `etoro-${mode}-${creds.apiKey.slice(0, 6)}`,
        accountLabel: `eToro ${mode === 'live' ? 'Live' : 'Demo'} • ${creds.apiKey.slice(-6)}`,
        balances: { currency: 'USD', cash: String(credit.toFixed(2)), equity: String(equity.toFixed(2)), buyingPower: String(credit.toFixed(2)), lastEquity: String(equity.toFixed(2)) },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      if (order.type !== 'market') fail('UNSUPPORTED_ORDER', 'eToro Public API executes Market orders.', 400);
      let instrumentId = /^\d+$/.test(String(order.symbol)) ? Number(order.symbol) : null;
      const sym = cleanStockSym(order.symbol);
      if (!instrumentId) {
        const found = await call(`/market-data/search?internalSymbolFull=${encodeURIComponent(sym)}&query=${encodeURIComponent(sym)}`);
        const items = Array.isArray(found?.items) ? found.items : (Array.isArray(found) ? found : []);
        const hit = items.find(x => String(x.internalSymbolFull || x.symbol || '').toUpperCase() === sym) || items[0];
        if (!hit?.instrumentId && !hit?.instrumentID) fail('INVALID_SYMBOL', `eToro could not find instrument "${sym}".`, 400);
        instrumentId = Number(hit.instrumentId ?? hit.instrumentID);
      }
      const res = await call(`/trading/execution${seg}/market-open-orders/by-amount`, {
        method: 'POST',
        bodyObj: {
          instrumentId,
          amount: Number(order.quantity),
          leverage: 1,
          isBuy: order.side !== 'sell',
          transaction: order.side,
        },
      });
      return {
        brokerOrderId: String(res?.orderForOpen?.orderID ?? res?.orderId ?? res?.id ?? order.clientOrderId),
        status: 'accepted',
        symbol: sym,
        side: order.side,
        quantity: String(order.quantity),
        filledQuantity: '0',
        averageFillPrice: null,
      };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid eToro order ID.', 400);
      await call(`/trading/execution${seg}/market-open-orders/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId: String(brokerOrderId) };
    },
  };
}

// ---- Adapter 2: Webull Official OpenAPI (Sandbox Paper & Live) ----
const WEBULL_HOSTS = {
  us: { live: 'api.webull.com', paper: 'api.sandbox.webull.com' },
  eu: { live: 'api.webull.eu', paper: 'eu-api.uat.webullbroker.com' },
  hk: { live: 'api.webull.hk', paper: 'api.sandbox.webull.com' },
};
function createWebullAdapter(creds, mode, fetcher, clock) {
  const reg = WEBULL_HOSTS[String(creds.region || 'us').toLowerCase()] ? String(creds.region || 'us').toLowerCase() : 'us';
  const host = WEBULL_HOSTS[reg][mode === 'live' ? 'live' : 'paper'];
  async function call(path, { method = 'GET', query = {}, bodyObj = null } = {}) {
    const timestamp = new Date(clock()).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const nonce = crypto.randomUUID().replace(/-/g, '');
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
    const sig = signWebullOpenApi({ host, path, query, body: bodyStr, appKey: creds.appKey, appSecret: creds.appSecret, timestamp, nonce });
    const qs = new URLSearchParams(query).toString();
    let res;
    try {
      res = await fetcher(`https://${host}${path}${qs ? `?${qs}` : ''}`, {
        method,
        headers: {
          'x-app-key': creds.appKey,
          'x-timestamp': timestamp,
          'x-signature-algorithm': 'HMAC-SHA256',
          'x-signature-version': '1.0',
          'x-signature-nonce': nonce,
          'x-signature': sig,
          'x-version': 'v2',
          Accept: 'application/json',
          ...(bodyStr ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(bodyStr ? { body: bodyStr } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Webull OpenAPI did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Webull rejected the App Key or HMAC signature.', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.message || j?.msg || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `Webull rejected the order: ${String(detail).slice(0, 140)}` : 'Webull rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Webull returned HTTP ${res.status}.`, 503);
    return readJsonResponse(res, 1_500_000);
  }
  async function resolveAccountId() {
    if (creds.accountId) return creds.accountId;
    const res = await call('/account/list');
    const list = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
    const first = list[0];
    if (!first?.account_id) fail('BROKER_ACCOUNT_INELIGIBLE', 'No active Webull account was found.', 403);
    return String(first.account_id);
  }
  return {
    async sync() {
      const aid = await resolveAccountId();
      const [bal, posRes, ordRes] = await Promise.all([
        call('/account/balance', { query: { account_id: aid } }),
        call('/openapi/account/positions', { query: { account_id: aid } }),
        call('/broker/orders/open-orders/list', { query: { account_id: aid } }).catch(() => []),
      ]);
      const ccy = bal?.total_asset_currency || 'USD';
      const posList = Array.isArray(posRes) ? posRes : (Array.isArray(posRes?.holdings) ? posRes.holdings : (Array.isArray(posRes?.data) ? posRes.data : []));
      const positions = posList.map(p => ({
        symbol: String(p.symbol || p.ticker || ''),
        assetClass: String(p.instrument_type || 'EQUITY').toLowerCase(),
        quantity: String(p.quantity ?? p.qty ?? '0'),
        marketValue: String(p.market_value ?? '0'),
        averageEntryPrice: p.cost_price != null ? String(p.cost_price) : null,
        currentPrice: p.last_price != null ? String(p.last_price) : null,
        unrealizedPl: p.unrealized_profit_loss != null ? String(p.unrealized_profit_loss) : null,
        currency: p.currency || ccy,
        source: `Webull ${mode}`,
        origin: 'broker_synchronized',
      }));
      const ordList = Array.isArray(ordRes) ? ordRes : (Array.isArray(ordRes?.orders) ? ordRes.orders : []);
      const orders = ordList.map(o => ({
        id: String(o.client_order_id || o.order_id),
        symbol: String(o.symbol || ''),
        side: String(o.side || 'BUY').toLowerCase(),
        quantity: String(o.total_quantity ?? o.qty ?? '0'),
        filledQuantity: String(o.filled_quantity ?? '0'),
        type: String(o.order_type || 'LIMIT').toLowerCase(),
        limitPrice: o.limit_price ? String(o.limit_price) : null,
        stopPrice: o.stop_price ? String(o.stop_price) : null,
        status: String(o.status || 'working').toLowerCase(),
        updatedAt: o.place_time || null,
      }));
      return {
        accountId: aid,
        accountLabel: `Webull ${mode === 'live' ? 'Live' : 'Sandbox'} (${reg.toUpperCase()}) • ${aid.slice(-6)}`,
        balances: {
          currency: ccy,
          cash: String(bal?.total_cash_balance ?? bal?.cash_balance ?? '0'),
          equity: String(bal?.total_net_liquidation_value ?? bal?.net_liquidation_value ?? '0'),
          buyingPower: String(bal?.buying_power ?? bal?.total_cash_balance ?? '0'),
          lastEquity: String(bal?.total_net_liquidation_value ?? '0'),
        },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      const aid = await resolveAccountId();
      const symbol = cleanStockSym(order.symbol);
      const typeMap = { market: 'MARKET', limit: 'LIMIT', stop: 'STOP_LOSS', stop_limit: 'STOP_LOSS_LIMIT' };
      const res = await call('/trade/order/place', {
        method: 'POST',
        bodyObj: {
          account_id: aid,
          client_order_id: order.clientOrderId.slice(0, 36),
          symbol,
          instrument_type: 'EQUITY',
          market: reg.toUpperCase(),
          side: order.side.toUpperCase(),
          order_type: typeMap[order.type] || 'MARKET',
          time_in_force: String(order.timeInForce || 'day').toUpperCase() === 'GTC' ? 'GTC' : 'DAY',
          qty: order.quantity,
          ...(order.limitPrice ? { limit_price: order.limitPrice } : {}),
          ...(order.stopPrice ? { stop_price: order.stopPrice } : {}),
        },
      });
      return {
        brokerOrderId: String(res?.client_order_id || res?.order_id || order.clientOrderId),
        status: 'accepted',
        symbol,
        side: order.side,
        quantity: String(order.quantity),
        filledQuantity: '0',
        averageFillPrice: null,
      };
    },
    async cancelOrder(brokerOrderId) {
      const aid = await resolveAccountId();
      if (!/^[A-Za-z0-9_-]{2,64}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Webull order ID.', 400);
      await call('/trade/order/cancel', { method: 'POST', bodyObj: { account_id: aid, client_order_id: String(brokerOrderId) } });
      return { canceled: true, brokerOrderId: String(brokerOrderId) };
    },
  };
}

// ---- Adapter 3: E*TRADE Developer API v1 (OAuth 1.0a HMAC-SHA1 — Sandbox & Live) ----
function createEtradeAdapter(creds, mode, fetcher, clock) {
  const base = mode === 'live' ? 'https://api.etrade.com/v1' : 'https://apisb.etrade.com/v1';
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    const url = `${base}${path}`;
    const auth = signEtradeOAuth1({
      method,
      url,
      consumerKey: creds.consumerKey,
      consumerSecret: creds.consumerSecret,
      accessToken: creds.accessToken,
      tokenSecret: creds.tokenSecret,
      timestamp: Math.floor(clock() / 1000),
    });
    let res;
    try {
      res = await fetcher(url, {
        method,
        headers: { Authorization: auth, Accept: 'application/json', ...(bodyObj ? { 'Content-Type': 'application/json' } : {}) },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'E*TRADE API did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'E*TRADE rejected OAuth 1.0a tokens or signature.', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.Error?.message || j?.message || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `E*TRADE rejected the order: ${String(detail).slice(0, 140)}` : 'E*TRADE rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `E*TRADE returned HTTP ${res.status}.`, 503);
    return readJsonResponse(res, 1_500_000);
  }
  async function resolveAccountKey() {
    if (creds.accountIdKey) return { accountIdKey: creds.accountIdKey, accountName: creds.accountIdKey.slice(-6) };
    const res = await call('/accounts/list.json');
    const list = res?.AccountListResponse?.Accounts?.Account || [];
    const first = Array.isArray(list) ? list[0] : list;
    if (!first?.accountIdKey) fail('BROKER_ACCOUNT_INELIGIBLE', 'No active E*TRADE account was found.', 403);
    return first;
  }
  return {
    async sync() {
      const acct = await resolveAccountKey();
      const key = acct.accountIdKey;
      const [balRes, pfRes, ordRes] = await Promise.all([
        call(`/accounts/${encodeURIComponent(key)}/balance.json?instType=BROKERAGE&realTimeNAV=true`),
        call(`/accounts/${encodeURIComponent(key)}/portfolio.json`).catch(() => ({})),
        call(`/accounts/${encodeURIComponent(key)}/orders.json?status=OPEN`).catch(() => ({})),
      ]);
      const comp = balRes?.BalanceResponse?.Computed || {};
      const acctPf = pfRes?.PortfolioResponse?.AccountPortfolio || [];
      const rawPositions = (Array.isArray(acctPf) ? acctPf : [acctPf]).flatMap(a => Array.isArray(a?.Position) ? a.Position : []);
      const positions = rawPositions.map(p => ({
        symbol: String(p.Product?.symbol || p.symbolDescription || ''),
        assetClass: String(p.Product?.securityType || 'EQ').toLowerCase(),
        quantity: String(p.quantity ?? '0'),
        marketValue: String(p.marketValue ?? '0'),
        averageEntryPrice: p.pricePaid != null ? String(p.pricePaid) : null,
        currentPrice: p.Quick?.lastTrade != null ? String(p.Quick.lastTrade) : null,
        unrealizedPl: p.totalGain != null ? String(p.totalGain) : null,
        currency: 'USD',
        source: `E*TRADE ${mode}`,
        origin: 'broker_synchronized',
      }));
      const rawOrders = ordRes?.OrdersResponse?.Order || [];
      const orders = (Array.isArray(rawOrders) ? rawOrders : []).map(o => {
        const d = (o.OrderDetail || [])[0] || {};
        const inst = (d.Instrument || [])[0] || {};
        return {
          id: String(o.orderId),
          symbol: String(inst.Product?.symbol || ''),
          side: /SELL/i.test(String(inst.orderAction || '')) ? 'sell' : 'buy',
          quantity: String(inst.orderedQuantity ?? '0'),
          filledQuantity: String(inst.filledQuantity ?? '0'),
          type: String(d.priceType || 'MARKET').toLowerCase(),
          limitPrice: d.limitPrice ? String(d.limitPrice) : null,
          stopPrice: d.stopPrice ? String(d.stopPrice) : null,
          status: String(d.status || 'OPEN').toLowerCase(),
          updatedAt: d.placedTime ? new Date(Number(d.placedTime)).toISOString() : null,
        };
      });
      return {
        accountId: key,
        accountLabel: `E*TRADE ${mode === 'live' ? 'Live' : 'Sandbox'} • ${String(acct.accountId || key).slice(-6)}`,
        balances: {
          currency: 'USD',
          cash: String(comp.cashAvailableForInvestment ?? comp.cashBalance ?? '0'),
          equity: String(comp.RealTimeValues?.totalAccountValue ?? comp.totalAccountValue ?? '0'),
          buyingPower: String(comp.cashBuyingPower ?? comp.marginBuyingPower ?? comp.cashAvailableForInvestment ?? '0'),
          lastEquity: String(comp.RealTimeValues?.totalAccountValue ?? '0'),
        },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      const acct = await resolveAccountKey();
      const symbol = cleanStockSym(order.symbol);
      const priceTypeMap = { market: 'MARKET', limit: 'LIMIT', stop: 'STOP', stop_limit: 'STOP_LIMIT' };
      const clientOrderId = order.clientOrderId.replace(/[^A-Za-z0-9]/g, '').slice(0, 20);
      const orderDetail = [{
        allOrNone: 'false',
        priceType: priceTypeMap[order.type] || 'MARKET',
        orderTerm: String(order.timeInForce || 'day').toLowerCase() === 'gtc' ? 'GOOD_UNTIL_CANCEL' : 'GOOD_FOR_DAY',
        marketSession: 'REGULAR',
        ...(order.limitPrice ? { limitPrice: Number(order.limitPrice) } : {}),
        ...(order.stopPrice ? { stopPrice: Number(order.stopPrice) } : {}),
        Instrument: [{
          Product: { securityType: 'EQ', symbol },
          orderAction: order.side === 'sell' ? 'SELL' : 'BUY',
          quantityType: 'QUANTITY',
          quantity: Number(order.quantity),
        }],
      }];
      const preview = await call(`/accounts/${encodeURIComponent(acct.accountIdKey)}/orders/preview.json`, {
        method: 'POST',
        bodyObj: { PreviewOrderRequest: { orderType: 'EQ', clientOrderId, Order: orderDetail } },
      });
      const previewId = preview?.PreviewOrderResponse?.PreviewIds?.[0]?.previewId;
      if (!previewId) fail('BROKER_ORDER_REJECTED', 'E*TRADE order preview did not return a previewId.', 422);
      const placed = await call(`/accounts/${encodeURIComponent(acct.accountIdKey)}/orders/place.json`, {
        method: 'POST',
        bodyObj: { PlaceOrderRequest: { orderType: 'EQ', clientOrderId, PreviewIds: [{ previewId }], Order: orderDetail } },
      });
      const oid = placed?.PlaceOrderResponse?.OrderIds?.[0]?.orderId || clientOrderId;
      return { brokerOrderId: String(oid), status: 'accepted', symbol, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      const acct = await resolveAccountKey();
      if (!/^\d{1,24}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid E*TRADE order ID.', 400);
      await call(`/accounts/${encodeURIComponent(acct.accountIdKey)}/orders/cancel.json`, { method: 'PUT', bodyObj: { CancelOrderRequest: { orderId: Number(brokerOrderId) } } });
      return { canceled: true, brokerOrderId: String(brokerOrderId) };
    },
  };
}

// ---- Adapter 4: Capital.com REST API (Demo Paper & Live Global Stocks/ETFs) ----
function createCapitalComAdapter(creds, mode, fetcher) {
  const base = mode === 'live' ? 'https://api-capital.backend-capital.com/api/v1' : 'https://demo-api-capital.backend-capital.com/api/v1';
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    let res;
    try {
      res = await fetcher(`${base}${path}`, {
        method,
        headers: {
          'X-CAP-API-KEY': creds.apiKey,
          CST: creds.cstToken,
          'X-SECURITY-TOKEN': creds.securityToken,
          Accept: 'application/json',
          ...(bodyObj ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Capital.com API did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Capital.com rejected the API key or CST/X-SECURITY-TOKEN session.', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.errorCode || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `Capital.com rejected the order: ${detail}` : 'Capital.com rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Capital.com returned HTTP ${res.status}.`, 503);
    return readJsonResponse(res, 1_500_000);
  }
  return {
    async sync() {
      const [acctsRes, posRes, ordRes] = await Promise.all([
        call('/accounts'),
        call('/positions'),
        call('/workingorders').catch(() => ({ workingOrders: [] })),
      ]);
      const acct = (Array.isArray(acctsRes?.accounts) ? acctsRes.accounts : [])[0] || {};
      const ccy = acct.currency || 'USD';
      const positions = (Array.isArray(posRes?.positions) ? posRes.positions : []).map(item => {
        const p = item.position || {};
        const m = item.market || {};
        return {
          symbol: String(m.epic || m.instrumentName || ''),
          assetClass: String(m.instrumentType || 'shares').toLowerCase(),
          quantity: String(p.direction === 'SELL' ? -Number(p.size || 0) : Number(p.size || 0)),
          marketValue: p.level != null ? String((Number(p.size || 0) * Number(p.level)).toFixed(2)) : '0',
          averageEntryPrice: p.level != null ? String(p.level) : null,
          currentPrice: m.bid != null ? String(m.bid) : null,
          unrealizedPl: p.upl != null ? String(p.upl) : null,
          currency: p.currency || ccy,
          source: `Capital.com ${mode}`,
          origin: 'broker_synchronized',
        };
      });
      const orders = (Array.isArray(ordRes?.workingOrders) ? ordRes.workingOrders : []).map(item => {
        const w = item.workingOrderData || {};
        return {
          id: String(w.dealId),
          symbol: String(w.epic || ''),
          side: String(w.direction || 'BUY').toLowerCase(),
          quantity: String(w.orderSize ?? '0'),
          filledQuantity: '0',
          type: String(w.type || 'LIMIT').toLowerCase(),
          limitPrice: w.level != null ? String(w.level) : null,
          status: 'open',
          updatedAt: w.createdDateUTC || null,
        };
      });
      return {
        accountId: String(acct.accountId || `cap-${mode}`),
        accountLabel: `Capital.com ${mode === 'live' ? 'Live' : 'Demo'} • ${acct.accountId || ccy}`,
        balances: { currency: ccy, cash: String(acct.balance?.available ?? '0'), equity: String(acct.balance?.balance ?? '0'), buyingPower: String(acct.balance?.available ?? '0'), lastEquity: String(acct.balance?.balance ?? '0') },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      const epic = cleanStockSym(order.symbol);
      if (order.type === 'limit') {
        const res = await call('/workingorders', { method: 'POST', bodyObj: { epic, direction: order.side.toUpperCase(), size: Number(order.quantity), level: Number(order.limitPrice), type: 'LIMIT' } });
        return { brokerOrderId: String(res?.dealReference || order.clientOrderId), status: 'accepted', symbol: epic, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
      }
      if (order.type !== 'market') fail('UNSUPPORTED_ORDER', 'Capital.com supports Market and Limit orders.', 400);
      const res = await call('/positions', { method: 'POST', bodyObj: { epic, direction: order.side.toUpperCase(), size: Number(order.quantity) } });
      return { brokerOrderId: String(res?.dealReference || order.clientOrderId), status: 'accepted', symbol: epic, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^[A-Za-z0-9_-]{4,64}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Capital.com deal ID.', 400);
      await call(`/workingorders/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter 5: Lime Trading API (US DMA Stocks & Options) ----
function createLimeTradingAdapter(creds, fetcher) {
  const base = 'https://api.lime.co';
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    let res;
    try {
      res = await fetcher(`${base}${path}`, {
        method,
        headers: { Authorization: `Bearer ${creds.accessToken}`, Accept: 'application/json', ...(bodyObj ? { 'Content-Type': 'application/json' } : {}) },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Lime Trading API did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Lime Trading rejected the Bearer access token.', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.message || j?.error || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `Lime Trading rejected the order: ${String(detail).slice(0, 140)}` : 'Lime Trading rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Lime Trading returned HTTP ${res.status}.`, 503);
    if (res.status === 204) return { accepted: true };
    return readJsonResponse(res, 1_500_000);
  }
  async function resolveAccount() {
    const accounts = await call('/accounts');
    const list = Array.isArray(accounts) ? accounts : [];
    const chosen = creds.accountNumber ? list.find(a => a.account_number === creds.accountNumber) : list[0];
    if (!chosen?.account_number) fail('BROKER_ACCOUNT_INELIGIBLE', 'No Lime Trading account was found.', 403);
    return chosen;
  }
  return {
    async sync() {
      const acct = await resolveAccount();
      const num = acct.account_number;
      const [posRes, ordRes] = await Promise.all([
        call(`/accounts/${encodeURIComponent(num)}/positions`).catch(() => []),
        call(`/accounts/${encodeURIComponent(num)}/orders`).catch(() => []),
      ]);
      const positions = (Array.isArray(posRes) ? posRes : []).map(p => ({
        symbol: String(p.symbol || ''),
        assetClass: 'us_equity',
        quantity: String(p.quantity ?? '0'),
        marketValue: String(p.market_value ?? '0'),
        averageEntryPrice: p.average_open_price != null ? String(p.average_open_price) : null,
        currentPrice: p.current_price != null ? String(p.current_price) : null,
        currency: 'USD',
        source: 'Lime Trading',
        origin: 'broker_synchronized',
      }));
      const orders = (Array.isArray(ordRes) ? ordRes : []).map(o => ({
        id: String(o.order_id || o.id),
        symbol: String(o.symbol || ''),
        side: String(o.side || 'BUY').toLowerCase(),
        quantity: String(o.quantity ?? '0'),
        filledQuantity: String(o.executed_quantity ?? '0'),
        type: String(o.order_type || 'LIMIT').toLowerCase(),
        limitPrice: o.price ? String(o.price) : null,
        status: String(o.status || 'open').toLowerCase(),
        updatedAt: o.timestamp || null,
      }));
      return {
        accountId: num,
        accountLabel: `Lime Trading • ${num.slice(0, 12)}`,
        balances: { currency: 'USD', cash: String(acct.cash ?? '0'), equity: String(acct.account_value_total ?? acct.cash ?? '0'), buyingPower: String(acct.margin_buying_power ?? acct.non_margin_buying_power ?? acct.cash ?? '0'), lastEquity: String(acct.account_value_total ?? '0') },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      const acct = await resolveAccount();
      const symbol = cleanStockSym(order.symbol);
      const typeMap = { market: 'MARKET', limit: 'LIMIT', stop: 'STOP', stop_limit: 'STOP_LIMIT' };
      const res = await call('/orders', {
        method: 'POST',
        bodyObj: {
          account_number: acct.account_number,
          symbol,
          quantity: Number(order.quantity),
          side: order.side.toUpperCase(),
          order_type: typeMap[order.type] || 'MARKET',
          time_in_force: String(order.timeInForce || 'day').toUpperCase() === 'GTC' ? 'GTC' : 'DAY',
          exchange: 'auto',
          ...(order.limitPrice ? { price: Number(order.limitPrice) } : {}),
          ...(order.stopPrice ? { stop_price: Number(order.stopPrice) } : {}),
        },
      });
      return { brokerOrderId: String(res?.order_id || res?.id || order.clientOrderId), status: 'accepted', symbol, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^[A-Za-z0-9_-]{2,64}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Lime order ID.', 400);
      await call(`/orders/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter 6: Longbridge OpenAPI (US · HK · SG · CN Stocks — Paper & Live) ----
function createLongbridgeAdapter(creds, mode, fetcher) {
  const base = 'https://openapi.longbridge.com';
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    let res;
    try {
      res = await fetcher(`${base}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${creds.accessToken}`,
          Accept: 'application/json',
          ...(mode === 'paper' ? { 'x-papertrading': 'true' } : {}),
          ...(bodyObj ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
        },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Longbridge OpenAPI did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Longbridge rejected the OAuth2 access token.', 403);
    const data = await readJsonResponse(res, 1_500_000);
    if (!res.ok || (data?.code != null && data.code !== 0)) {
      fail('BROKER_ORDER_REJECTED', `Longbridge error: ${String(data?.message || `HTTP ${res.status}`).slice(0, 140)}`, 422);
    }
    return data?.data ?? data;
  }
  return {
    async sync() {
      const [acctRes, posRes, ordRes] = await Promise.all([
        call('/v1/asset/account'),
        call('/v1/asset/stock'),
        call('/v1/trade/order/today').catch(() => ({ orders: [] })),
      ]);
      const acct = (Array.isArray(acctRes?.list) ? acctRes.list : [])[0] || {};
      const ccy = acct.currency || 'USD';
      const channels = Array.isArray(posRes?.list) ? posRes.list : [];
      const positions = channels.flatMap(ch => Array.isArray(ch.stock_info) ? ch.stock_info : [ch]).filter(p => p.symbol).map(p => ({
        symbol: String(p.symbol).replace(/\.US$/, ''),
        brokerSymbol: String(p.symbol),
        assetClass: 'equity',
        quantity: String(p.quantity ?? '0'),
        marketValue: String(p.market_value ?? '0'),
        averageEntryPrice: p.cost_price != null ? String(p.cost_price) : null,
        currency: p.currency || ccy,
        source: `Longbridge ${mode}`,
        origin: 'broker_synchronized',
      }));
      const orders = (Array.isArray(ordRes?.orders) ? ordRes.orders : []).map(o => ({
        id: String(o.order_id),
        symbol: String(o.symbol || ''),
        side: String(o.side || 'Buy').toLowerCase(),
        quantity: String(o.quantity ?? '0'),
        filledQuantity: String(o.executed_quantity ?? '0'),
        type: String(o.order_type || 'LO').toLowerCase(),
        limitPrice: o.price ? String(o.price) : null,
        status: String(o.status || 'new').toLowerCase(),
        updatedAt: o.submitted_at || null,
      }));
      return {
        accountId: `lb-${mode}-${creds.accessToken.slice(0, 6)}`,
        accountLabel: `Longbridge ${mode === 'live' ? 'Live' : 'Paper'} • ${ccy}`,
        balances: { currency: ccy, cash: String(acct.total_cash ?? '0'), equity: String(acct.net_assets ?? '0'), buyingPower: String(acct.buy_power ?? acct.total_cash ?? '0'), lastEquity: String(acct.net_assets ?? '0') },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      if (!['market', 'limit'].includes(order.type)) fail('UNSUPPORTED_ORDER', 'Longbridge supports Market and Limit orders.', 400);
      const raw = cleanStockSym(order.symbol);
      const symbol = raw.includes('.') ? raw : `${raw}.US`;
      const res = await call('/v1/trade/order', {
        method: 'POST',
        bodyObj: {
          symbol,
          side: order.side === 'sell' ? 'Sell' : 'Buy',
          order_type: order.type === 'limit' ? 'LO' : 'MO',
          submitted_quantity: order.quantity,
          time_in_force: String(order.timeInForce || 'day').toLowerCase() === 'gtc' ? 'GTC' : 'Day',
          ...(order.type === 'limit' ? { submitted_price: order.limitPrice } : {}),
        },
      });
      return { brokerOrderId: String(res?.order_id || order.clientOrderId), status: 'accepted', symbol, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^[A-Za-z0-9_-]{2,64}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Longbridge order ID.', 400);
      await call('/v1/trade/order/cancel', { method: 'POST', bodyObj: { order_id: String(brokerOrderId) } });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter 7: Powens Open Finance (1,800+ EU Stock Brokers & Banks — Read-Only Live Sync) ----
function createPowensAdapter(creds, fetcher) {
  const domain = String(creds.domain || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,46}[a-z0-9]$/.test(domain)) {
    fail('INVALID_CREDENTIALS', 'Enter a valid Powens domain prefix (letters, digits, hyphens — e.g. my-company).', 400);
  }
  const base = `https://${domain}.biapi.pro/2.0`;
  async function call(path) {
    let res;
    try {
      res = await fetcher(`${base}${path}`, { headers: { Authorization: `Bearer ${creds.accessToken}`, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(12000) });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Powens Open Finance did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Powens rejected the user access token.', 403);
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Powens returned HTTP ${res.status}.`, 503);
    return readJsonResponse(res, 2_000_000);
  }
  return {
    async sync() {
      const [acctsRes, invRes] = await Promise.all([
        call('/users/me/accounts?all'),
        call('/users/me/investments'),
      ]);
      const accounts = Array.isArray(acctsRes?.accounts) ? acctsRes.accounts : [];
      const wealth = accounts.filter(a => ['market', 'pea', 'lifeinsurance', 'savings', 'checking'].includes(String(a.type || '').toLowerCase()));
      const primary = wealth[0] || accounts[0] || {};
      const ccy = primary.currency?.id || 'EUR';
      const totalEq = accounts.reduce((s, a) => s + Number(a.balance ?? 0), 0);
      const positions = (Array.isArray(invRes?.investments) ? invRes.investments : [])
        .filter(inv => Number(inv.quantity ?? 0) > 0)
        .map(inv => ({
          symbol: String(inv.code || inv.label || '').slice(0, 18),
          name: inv.label || null,
          isin: /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(String(inv.code || '')) ? inv.code : null,
          assetClass: 'equity',
          quantity: String(inv.quantity),
          marketValue: String(Number(inv.valuation ?? 0).toFixed(2)),
          averageEntryPrice: inv.unitprice != null ? String(inv.unitprice) : null,
          currentPrice: inv.unitvalue != null ? String(inv.unitvalue) : null,
          unrealizedPl: inv.diff != null ? String(inv.diff) : null,
          currency: ccy,
          source: primary.name || 'Powens EU',
          origin: 'broker_synchronized',
        }));
      return {
        accountId: `powens-${domain}-${String(primary.id || 'me')}`,
        accountLabel: `${primary.name || 'Powens EU'} • ${ccy}`,
        balances: { currency: ccy, cash: String(Number(primary.balance ?? 0).toFixed(2)), equity: String(totalEq.toFixed(2)), buyingPower: String(Number(primary.balance ?? 0).toFixed(2)), lastEquity: String(totalEq.toFixed(2)) },
        positions,
        orders: [],
      };
    },
    async placeOrder() { fail('BROKER_READ_ONLY', 'Powens Open Finance is read-only European portfolio sync (Revolut Invest, Trade Republic, DEGIRO, BoursoBank, etc.).', 403); },
    async cancelOrder() { fail('BROKER_READ_ONLY', 'Powens Open Finance is read-only.', 403); },
  };
}

// ---- Adapter 8: Upstox API v2 (India NSE/BSE) ----
function createUpstoxAdapter(creds, fetcher) {
  const base = 'https://api.upstox.com/v2';
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    let res;
    try {
      res = await fetcher(`${base}${path}`, {
        method,
        headers: { Authorization: `Bearer ${creds.accessToken}`, Accept: 'application/json', ...(bodyObj ? { 'Content-Type': 'application/json' } : {}) },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Upstox API did not respond in time.', 503);
    }
    const data = await readJsonResponse(res, 1_500_000);
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Upstox rejected the Bearer access token.', 403);
    if (!res.ok || data?.status === 'error') fail('BROKER_ORDER_REJECTED', `Upstox error: ${String(data?.errors?.[0]?.message || `HTTP ${res.status}`).slice(0, 140)}`, 422);
    return data?.data;
  }
  return {
    async sync() {
      const [funds, holdings, orders] = await Promise.all([
        call('/user/get-funds-and-margin'),
        call('/portfolio/long-term-holdings'),
        call('/order/retrieve-all').catch(() => []),
      ]);
      const cash = Number(funds?.equity?.available_margin ?? 0);
      const positions = (Array.isArray(holdings) ? holdings : []).map(h => {
        const qty = Number(h.quantity ?? 0);
        const px = Number(h.last_price ?? h.average_price ?? 0);
        return { symbol: String(h.trading_symbol || ''), brokerSymbol: String(h.instrument_token || h.trading_symbol || ''), assetClass: 'equity', quantity: String(qty), marketValue: String((qty * px).toFixed(2)), averageEntryPrice: h.average_price != null ? String(h.average_price) : null, currentPrice: h.last_price != null ? String(h.last_price) : null, unrealizedPl: h.pnl != null ? String(h.pnl) : null, currency: 'INR', source: 'Upstox', origin: 'broker_synchronized' };
      });
      const posVal = positions.reduce((s, p) => s + Number(p.marketValue || 0), 0);
      const open = (Array.isArray(orders) ? orders : []).filter(o => /open|pending/i.test(String(o.status || ''))).map(o => ({
        id: String(o.order_id), symbol: String(o.trading_symbol || ''), side: String(o.transaction_type || 'BUY').toLowerCase(), quantity: String(o.quantity ?? '0'), filledQuantity: String(o.filled_quantity ?? '0'), type: String(o.order_type || 'LIMIT').toLowerCase(), limitPrice: o.price ? String(o.price) : null, status: String(o.status || 'open').toLowerCase(), updatedAt: o.order_timestamp || null,
      }));
      return { accountId: `upx-${creds.accessToken.slice(0, 6)}`, accountLabel: `Upstox Live • INR`, balances: { currency: 'INR', cash: String(cash.toFixed(2)), equity: String((cash + posVal).toFixed(2)), buyingPower: String(cash.toFixed(2)), lastEquity: String((cash + posVal).toFixed(2)) }, positions, orders: open };
    },
    async placeOrder(order) {
      const symbol = cleanStockSym(order.symbol);
      const typeMap = { market: 'MARKET', limit: 'LIMIT', stop: 'SL-M', stop_limit: 'SL' };
      const res = await call('/order/place', {
        method: 'POST',
        bodyObj: { quantity: Number(order.quantity), product: 'D', validity: 'DAY', price: Number(order.limitPrice || 0), trigger_price: Number(order.stopPrice || 0), instrument_token: symbol, order_type: typeMap[order.type] || 'MARKET', transaction_type: order.side.toUpperCase(), disclosed_quantity: 0, is_amo: false },
      });
      return { brokerOrderId: String(res?.order_id || order.clientOrderId), status: 'accepted', symbol, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^[A-Za-z0-9_-]{2,64}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Upstox order ID.', 400);
      await call(`/order/cancel?order_id=${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter 9: Dhan HQ API v2 (Sandbox Paper & Live) ----
function createDhanAdapter(creds, mode, fetcher) {
  const base = mode === 'live' ? 'https://api.dhan.co/v2' : 'https://sandbox.dhan.co/v2';
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    let res;
    try {
      res = await fetcher(`${base}${path}`, {
        method,
        headers: { 'access-token': creds.accessToken, 'client-id': creds.clientId, Accept: 'application/json', ...(bodyObj ? { 'Content-Type': 'application/json' } : {}) },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Dhan HQ API did not respond in time.', 503);
    }
    const data = await readJsonResponse(res, 1_500_000);
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Dhan rejected the client ID or access token.', 403);
    if (!res.ok) fail('BROKER_ORDER_REJECTED', `Dhan error: ${String(data?.errorMessage || data?.internalErrorMessage || `HTTP ${res.status}`).slice(0, 140)}`, 422);
    return data;
  }
  return {
    async sync() {
      const [funds, holdings, orders] = await Promise.all([
        call('/fundlimit'),
        call('/holdings').catch(() => []),
        call('/orders').catch(() => []),
      ]);
      const cash = Number(funds?.availabelBalance ?? funds?.availableBalance ?? 0);
      const positions = (Array.isArray(holdings) ? holdings : []).map(h => {
        const qty = Number(h.totalQty ?? h.availableQty ?? 0);
        const px = Number(h.avgCostPrice ?? 0);
        return { symbol: String(h.tradingSymbol || ''), brokerSymbol: String(h.securityId || h.tradingSymbol || ''), assetClass: 'equity', quantity: String(qty), marketValue: String((qty * px).toFixed(2)), averageEntryPrice: h.avgCostPrice != null ? String(h.avgCostPrice) : null, currency: 'INR', source: `Dhan ${mode}`, origin: 'broker_synchronized' };
      });
      const posVal = positions.reduce((s, p) => s + Number(p.marketValue || 0), 0);
      const open = (Array.isArray(orders) ? orders : []).filter(o => /PENDING|TRANSIT/.test(String(o.orderStatus || ''))).map(o => ({
        id: String(o.orderId), symbol: String(o.tradingSymbol || ''), side: String(o.transactionType || 'BUY').toLowerCase(), quantity: String(o.quantity ?? '0'), filledQuantity: String(o.filledQty ?? '0'), type: String(o.orderType || 'LIMIT').toLowerCase(), limitPrice: o.price ? String(o.price) : null, status: String(o.orderStatus || 'pending').toLowerCase(), updatedAt: o.createTime || null,
      }));
      return { accountId: creds.clientId, accountLabel: `Dhan ${mode === 'live' ? 'Live' : 'Sandbox'} • ${creds.clientId.slice(-6)}`, balances: { currency: 'INR', cash: String(cash.toFixed(2)), equity: String((cash + posVal).toFixed(2)), buyingPower: String(cash.toFixed(2)), lastEquity: String((cash + posVal).toFixed(2)) }, positions, orders: open };
    },
    async placeOrder(order) {
      const sym = cleanStockSym(order.symbol);
      const typeMap = { market: 'MARKET', limit: 'LIMIT', stop: 'STOP_LOSS_MARKET', stop_limit: 'STOP_LOSS' };
      const res = await call('/orders', {
        method: 'POST',
        bodyObj: { dhanClientId: creds.clientId, transactionType: order.side.toUpperCase(), exchangeSegment: 'NSE_EQ', productType: 'CNC', orderType: typeMap[order.type] || 'MARKET', validity: 'DAY', securityId: sym, quantity: Number(order.quantity), price: Number(order.limitPrice || 0), triggerPrice: Number(order.stopPrice || 0) },
      });
      return { brokerOrderId: String(res?.orderId || order.clientOrderId), status: String(res?.orderStatus || 'accepted').toLowerCase(), symbol: sym, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^[A-Za-z0-9_-]{2,64}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Dhan order ID.', 400);
      await call(`/orders/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter 10: Angel One SmartAPI ----
function createAngelOneAdapter(creds, fetcher) {
  const base = 'https://apiconnect.angelone.in';
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    let res;
    try {
      res = await fetcher(`${base}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${creds.jwtToken}`,
          'X-PrivateKey': creds.apiKey,
          'X-UserType': 'USER',
          'X-SourceID': 'WEB',
          'X-ClientLocalIP': '127.0.0.1',
          'X-ClientPublicIP': '127.0.0.1',
          'X-MACAddress': '00:00:00:00:00:00',
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Angel One SmartAPI did not respond in time.', 503);
    }
    const data = await readJsonResponse(res, 1_500_000);
    if (res.status === 401 || res.status === 403 || data?.errorcode === 'AG8001') fail('BROKER_AUTHORIZATION_REQUIRED', 'Angel One rejected the SmartAPI key or session JWT.', 403);
    if (!res.ok || data?.status === false) fail('BROKER_ORDER_REJECTED', `Angel One error: ${String(data?.message || `HTTP ${res.status}`).slice(0, 140)}`, 422);
    return data?.data;
  }
  return {
    async sync() {
      const [rms, holdings, orders] = await Promise.all([
        call('/rest/secure/angelbroking/user/v1/getRMS'),
        call('/rest/secure/angelbroking/portfolio/v1/getHolding').catch(() => []),
        call('/rest/secure/angelbroking/order/v1/getOrderBook').catch(() => []),
      ]);
      const cash = Number(rms?.availablecash ?? rms?.net ?? 0);
      const positions = (Array.isArray(holdings) ? holdings : []).map(h => {
        const qty = Number(h.quantity ?? 0);
        const px = Number(h.ltp ?? h.averageprice ?? 0);
        return { symbol: String(h.tradingsymbol || ''), brokerSymbol: `${h.tradingsymbol}:${h.symboltoken || ''}`, assetClass: 'equity', quantity: String(qty), marketValue: String((qty * px).toFixed(2)), averageEntryPrice: h.averageprice != null ? String(h.averageprice) : null, currentPrice: h.ltp != null ? String(h.ltp) : null, unrealizedPl: h.profitandloss != null ? String(h.profitandloss) : null, currency: 'INR', source: 'Angel One', origin: 'broker_synchronized' };
      });
      const posVal = positions.reduce((s, p) => s + Number(p.marketValue || 0), 0);
      const open = (Array.isArray(orders) ? orders : []).filter(o => /open|pending/i.test(String(o.status || ''))).map(o => ({
        id: String(o.orderid), symbol: String(o.tradingsymbol || ''), side: String(o.transactiontype || 'BUY').toLowerCase(), quantity: String(o.quantity ?? '0'), filledQuantity: String(o.filledshares ?? '0'), type: String(o.ordertype || 'LIMIT').toLowerCase(), limitPrice: o.price ? String(o.price) : null, status: String(o.status || 'open').toLowerCase(), updatedAt: o.updatetime || null,
      }));
      return { accountId: `ang-${creds.apiKey.slice(0, 6)}`, accountLabel: `Angel One • ${creds.apiKey.slice(-6)}`, balances: { currency: 'INR', cash: String(cash.toFixed(2)), equity: String((cash + posVal).toFixed(2)), buyingPower: String(cash.toFixed(2)), lastEquity: String((cash + posVal).toFixed(2)) }, positions, orders: open };
    },
    async placeOrder(order) {
      const [sym, tok] = cleanStockSym(order.symbol).split(':');
      const typeMap = { market: 'MARKET', limit: 'LIMIT', stop: 'STOPLOSS_MARKET', stop_limit: 'STOPLOSS_LIMIT' };
      const res = await call('/rest/secure/angelbroking/order/v1/placeOrder', {
        method: 'POST',
        bodyObj: { variety: 'NORMAL', tradingsymbol: sym, symboltoken: tok || sym, transactiontype: order.side.toUpperCase(), exchange: 'NSE', ordertype: typeMap[order.type] || 'MARKET', producttype: 'DELIVERY', duration: 'DAY', price: String(order.limitPrice || '0'), triggerprice: String(order.stopPrice || '0'), quantity: String(order.quantity) },
      });
      return { brokerOrderId: String(res?.orderid || order.clientOrderId), status: 'accepted', symbol: sym, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^[A-Za-z0-9_-]{2,64}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Angel One order ID.', 400);
      await call('/rest/secure/angelbroking/order/v1/cancelOrder', { method: 'POST', bodyObj: { variety: 'NORMAL', orderid: String(brokerOrderId) } });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter 11: FYERS API v3 ----
function createFyersAdapter(creds, fetcher) {
  const base = 'https://api-t1.fyers.in/api/v3';
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    let res;
    try {
      res = await fetcher(`${base}${path}`, {
        method,
        headers: { Authorization: `${creds.appId}:${creds.accessToken}`, Accept: 'application/json', ...(bodyObj ? { 'Content-Type': 'application/json' } : {}) },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'FYERS API did not respond in time.', 503);
    }
    const data = await readJsonResponse(res, 1_500_000);
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'FYERS rejected the App ID or access token.', 403);
    if (!res.ok || data?.s === 'error') fail('BROKER_ORDER_REJECTED', `FYERS error: ${String(data?.message || `HTTP ${res.status}`).slice(0, 140)}`, 422);
    return data;
  }
  return {
    async sync() {
      const [fundsRes, holdRes, ordRes] = await Promise.all([
        call('/funds'),
        call('/holdings'),
        call('/orders').catch(() => ({ orderBook: [] })),
      ]);
      const fundLimit = Array.isArray(fundsRes?.fund_limit) ? fundsRes.fund_limit : [];
      const cashRow = fundLimit.find(f => /available|total balance/i.test(String(f.title || ''))) || fundLimit[0] || {};
      const cash = Number(cashRow.equityAmount ?? 0);
      const positions = (Array.isArray(holdRes?.holdings) ? holdRes.holdings : []).map(h => {
        const qty = Number(h.quantity ?? 0);
        const px = Number(h.ltp ?? h.costPrice ?? 0);
        return { symbol: String(h.symbol || ''), assetClass: 'equity', quantity: String(qty), marketValue: String((qty * px).toFixed(2)), averageEntryPrice: h.costPrice != null ? String(h.costPrice) : null, currentPrice: h.ltp != null ? String(h.ltp) : null, unrealizedPl: h.pl != null ? String(h.pl) : null, currency: 'INR', source: 'FYERS', origin: 'broker_synchronized' };
      });
      const posVal = positions.reduce((s, p) => s + Number(p.marketValue || 0), 0);
      const open = (Array.isArray(ordRes?.orderBook) ? ordRes.orderBook : []).filter(o => o.status === 6).map(o => ({
        id: String(o.id), symbol: String(o.symbol || ''), side: Number(o.side) === -1 ? 'sell' : 'buy', quantity: String(o.qty ?? '0'), filledQuantity: String(o.filledQty ?? '0'), type: String(o.type || '1'), limitPrice: o.limitPrice ? String(o.limitPrice) : null, status: 'open', updatedAt: o.orderDateTime || null,
      }));
      return { accountId: `fyr-${creds.appId.slice(0, 8)}`, accountLabel: `FYERS Live • ${creds.appId.slice(-6)}`, balances: { currency: 'INR', cash: String(cash.toFixed(2)), equity: String((cash + posVal).toFixed(2)), buyingPower: String(cash.toFixed(2)), lastEquity: String((cash + posVal).toFixed(2)) }, positions, orders: open };
    },
    async placeOrder(order) {
      const sym = cleanStockSym(order.symbol);
      const typeMap = { limit: 1, market: 2, stop: 3, stop_limit: 4 };
      const res = await call('/orders/sync', {
        method: 'POST',
        bodyObj: { symbol: sym.includes(':') ? sym : `NSE:${sym}-EQ`, qty: Number(order.quantity), type: typeMap[order.type] || 2, side: order.side === 'sell' ? -1 : 1, productType: 'CNC', limitPrice: Number(order.limitPrice || 0), stopPrice: Number(order.stopPrice || 0), validity: 'DAY', offlineOrder: false },
      });
      return { brokerOrderId: String(res?.id || order.clientOrderId), status: 'accepted', symbol: sym, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^[A-Za-z0-9_-]{2,64}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid FYERS order ID.', 400);
      await call('/orders/sync', { method: 'DELETE', bodyObj: { id: String(brokerOrderId) } });
      return { canceled: true, brokerOrderId };
    },
  };
}

export function extractStockExtCredentials(adapter, body) {
  const reqStr = (k, label, max = 4096) => {
    const v = String(body[k] ?? '').trim();
    if (!v || v.length > max) fail('INVALID_CREDENTIALS', `Provide a valid ${label}.`, 400);
    return v;
  };
  const optStr = (k, max = 512) => {
    const v = String(body[k] ?? '').trim();
    return v ? v.slice(0, max) : '';
  };
  if (adapter === 'etoro') {
    return { apiKey: reqStr('apiKey', 'eToro Public API Key', 256), userKey: reqStr('userKey', 'eToro User Key', 512) };
  }
  if (adapter === 'webull') {
    const accountId = optStr('accountId', 64);
    const region = optStr('region', 16) || 'us';
    return { appKey: reqStr('appKey', 'Webull App Key', 256), appSecret: reqStr('appSecret', 'Webull App Secret', 256), region, ...(accountId ? { accountId } : {}) };
  }
  if (adapter === 'etrade') {
    const accountIdKey = optStr('accountIdKey', 128);
    return { consumerKey: reqStr('consumerKey', 'E*TRADE Consumer Key', 256), consumerSecret: reqStr('consumerSecret', 'E*TRADE Consumer Secret', 256), accessToken: reqStr('accessToken', 'E*TRADE Access Token', 512), tokenSecret: reqStr('tokenSecret', 'E*TRADE Token Secret', 512), ...(accountIdKey ? { accountIdKey } : {}) };
  }
  if (adapter === 'capital_com') {
    return { apiKey: reqStr('apiKey', 'Capital.com API Key', 256), cstToken: reqStr('cstToken', 'Capital.com CST Token', 512), securityToken: reqStr('securityToken', 'Capital.com X-SECURITY-TOKEN', 512) };
  }
  if (adapter === 'lime_trading') {
    const accountNumber = optStr('accountNumber', 64);
    return { accessToken: reqStr('accessToken', 'Lime Bearer Access Token', 2048), ...(accountNumber ? { accountNumber } : {}) };
  }
  if (adapter === 'longbridge' || adapter === 'upstox') {
    return { accessToken: reqStr('accessToken', 'OAuth2 Access Token', 4096) };
  }
  if (adapter === 'powens') {
    const domain = reqStr('domain', 'Powens Domain Prefix', 64).toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{0,46}[a-z0-9]$/.test(domain)) fail('INVALID_CREDENTIALS', 'Enter a valid Powens domain prefix.', 400);
    return { domain, accessToken: reqStr('accessToken', 'Powens User Access Token', 4096) };
  }
  if (adapter === 'dhan') {
    return { clientId: reqStr('clientId', 'Dhan Client ID', 64), accessToken: reqStr('accessToken', 'Dhan Access Token', 2048) };
  }
  if (adapter === 'angelone') {
    return { apiKey: reqStr('apiKey', 'Angel One SmartAPI Key', 128), jwtToken: reqStr('jwtToken', 'Angel One JWT Token', 4096) };
  }
  if (adapter === 'fyers') {
    return { appId: reqStr('appId', 'FYERS App ID', 64), accessToken: reqStr('accessToken', 'FYERS Access Token', 2048) };
  }
  return null;
}

export function createStockExtAdapter(adapter, creds, mode, fetcher, clock) {
  if (adapter === 'etoro') return createEtoroAdapter(creds, mode, fetcher);
  if (adapter === 'webull') return createWebullAdapter(creds, mode, fetcher, clock);
  if (adapter === 'etrade') return createEtradeAdapter(creds, mode, fetcher, clock);
  if (adapter === 'capital_com') return createCapitalComAdapter(creds, mode, fetcher);
  if (adapter === 'lime_trading') return createLimeTradingAdapter(creds, fetcher);
  if (adapter === 'longbridge') return createLongbridgeAdapter(creds, mode, fetcher);
  if (adapter === 'powens') return createPowensAdapter(creds, fetcher);
  if (adapter === 'upstox') return createUpstoxAdapter(creds, fetcher);
  if (adapter === 'dhan') return createDhanAdapter(creds, mode, fetcher);
  if (adapter === 'angelone') return createAngelOneAdapter(creds, fetcher);
  if (adapter === 'fyers') return createFyersAdapter(creds, fetcher);
  return null;
}
