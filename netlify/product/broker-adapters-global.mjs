// Extended Global Multi-Broker Adapters for Nortivo Terminal Pro (31 total adapters with broker-hub.mjs).
// Real official REST/OAuth2/HMAC APIs — zero scraping, zero placeholder mocks:
//   Stocks/ETFs/Options: Charles Schwab, TradeStation, Saxo Bank, Questrade, Zerodha Kite Connect
//   FX/CFDs/MT4-MT5:     OANDA v20, IG Markets, MetaApi Cloud (1,000+ MT4/MT5 brokers: FTMO, IC Markets, Pepperstone, XM, Exness, etc.)
//   Universal Bridge:    Plaid Investments (12,000+ US/CA/UK/EU banks & brokerages: Fidelity, Vanguard, Merrill, Chase, SoFi, E*TRADE, etc.)
//   Crypto & On-Chain:   Bitget V2, KuCoin V1, Gate.io V4, MEXC V3, Bitstamp V2, Hyperliquid (0x wallet live Perps + Spot)
import crypto from 'node:crypto';
import { fail } from '../terminal/security.mjs';
import { readJsonResponse } from './providers-core.mjs';

function cleanSym(raw, { allowSlash = true } = {}) {
  const s = String(raw || '').trim().toUpperCase();
  const re = allowSlash ? /^[A-Z0-9][A-Z0-9.:/_-]{0,31}$/ : /^[A-Z0-9][A-Z0-9.:_-]{0,31}$/;
  if (!re.test(s)) fail('INVALID_SYMBOL', 'Enter a valid ticker or trading pair (e.g. AAPL, NVDA, EUR_USD, BTC-USD).', 400);
  return s;
}

function normCryptoPair(symbol, sep = '', defaultQuote = 'USDT') {
  const clean = cleanSym(symbol).replace(/[-/]/g, '');
  let base = clean;
  let quote = defaultQuote;
  for (const q of ['USDT', 'USDC', 'USD', 'EUR', 'GBP', 'BTC', 'ETH']) {
    if (clean.endsWith(q) && clean.length > q.length + 1) {
      base = clean.slice(0, -q.length);
      quote = (defaultQuote === 'USDT' && q === 'USD') ? 'USDT' : q;
      break;
    }
  }
  return `${base}${sep}${quote}`;
}

export const GLOBAL_BROKERS = Object.freeze([
  {
    id: 'charles_schwab',
    name: 'Charles Schwab',
    badge: 'SCHW',
    category: 'stocks',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'options'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'US & Global',
    manageUrl: 'https://developer.schwab.com/',
    fields: [
      { name: 'clientId', label: 'Schwab App Key (Client ID)', secret: false, placeholder: 'App Key from Schwab Developer Portal' },
      { name: 'clientSecret', label: 'Schwab App Secret', secret: true, placeholder: 'App Secret from Schwab Developer Portal' },
      { name: 'refreshToken', label: 'OAuth Refresh Token', secret: true, placeholder: '7-day OAuth2 refresh token' },
      { name: 'accountHash', label: 'Account Hash (optional · auto-detected)', secret: false, optional: true, placeholder: 'Auto-detected from /accounts/accountNumbers' },
    ],
    guide: 'Open Schwab Developer Portal → Trader API → create an app and generate an OAuth2 refresh token. Nortivo refreshes your 30-min Bearer token automatically for live positions & Market/Limit/Stop equity orders.',
  },
  {
    id: 'tradestation',
    name: 'TradeStation',
    badge: 'TS',
    category: 'stocks',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'options', 'futures'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'US & Global',
    manageUrl: 'https://www.tradestation.com/platforms-and-tools/trading-api/',
    fields: [
      { name: 'clientId', label: 'TradeStation API Key (Client ID)', secret: false, placeholder: 'Client ID from TradeStation' },
      { name: 'clientSecret', label: 'TradeStation Secret', secret: true, placeholder: 'Client Secret' },
      { name: 'refreshToken', label: 'OAuth Refresh Token (offline_access)', secret: true, placeholder: 'Long-lived refresh token' },
      { name: 'accountId', label: 'Account ID (optional · auto-detected)', secret: false, optional: true, placeholder: 'e.g. SIM123456 or live account ID' },
    ],
    guide: 'Works on both TradeStation Simulation (Paper, sim-api.tradestation.com) and Live accounts using your TradeStation v3 OAuth2 refresh token (with offline_access scope).',
  },
  {
    id: 'saxo',
    name: 'Saxo Bank',
    badge: 'SAXO',
    category: 'stocks',
    usSupported: false,
    assetClasses: ['stocks', 'etfs', 'fx', 'bonds', 'options'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop'],
    region: 'US & Global Markets · EU / Norway / UK / APAC Accounts',
    manageUrl: 'https://www.developer.saxo/openapi/token',
    fields: [
      { name: 'accessToken', label: 'Saxo OpenAPI Bearer Token', secret: true, placeholder: '24h Sim Token or Live OAuth Bearer Token' },
      { name: 'accountKey', label: 'Account Key (optional · auto-detected)', secret: false, optional: true, placeholder: 'Auto-detected from /port/v1/accounts/me' },
    ],
    guide: 'Open developer.saxo → OpenAPI → Copy your free 24-hour Simulation token (Paper) or Live OAuth access token. Trades US, Oslo Børs, European, UK & APAC equities and FX.',
  },
  {
    id: 'oanda',
    name: 'OANDA (FX & CFDs)',
    badge: 'OAN',
    category: 'fx',
    usSupported: true,
    assetClasses: ['fx', 'commodities', 'indices'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop'],
    region: 'US / Canada / EU / UK / Global',
    manageUrl: 'https://hub.oanda.com/apply/demo/',
    fields: [
      { name: 'accessToken', label: 'OANDA Personal Access Token', secret: true, placeholder: 'Manage API Access → Generate Token' },
      { name: 'accountId', label: 'OANDA Account ID (optional · auto-detected)', secret: false, optional: true, placeholder: 'e.g. 101-001-1234567-001' },
    ],
    guide: 'Open OANDA Portal → Manage API Access → Generate Token. Choose Paper for free fxPractice simulated FX/Metals/Indices trading or Live for fxTrade accounts (US, EU, UK, Canada & Global).',
  },
  {
    id: 'ig',
    name: 'IG Markets',
    badge: 'IG',
    category: 'fx',
    usSupported: true,
    assetClasses: ['stocks', 'fx', 'indices', 'commodities'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit'],
    region: 'US (FX) / UK / EU / Norway / Australia',
    manageUrl: 'https://labs.ig.com/',
    fields: [
      { name: 'apiKey', label: 'IG API Key', secret: false, placeholder: 'X-IG-API-KEY from My IG → Settings → API Keys' },
      { name: 'cstToken', label: 'CST Session Token (or OAuth Access Token)', secret: true, placeholder: 'CST token or Bearer OAuth token' },
      { name: 'securityToken', label: 'X-SECURITY-TOKEN (for CST auth · optional for OAuth)', secret: true, optional: true, placeholder: 'Leave blank if using OAuth Bearer token' },
      { name: 'accountId', label: 'IG Account ID (optional)', secret: false, optional: true, placeholder: 'e.g. Z6ABC' },
    ],
    guide: 'Open My IG → Settings → API Keys to create a Demo (Paper) or Live key. Supports both IG OAuth Bearer tokens and classic CST + X-SECURITY-TOKEN sessions.',
  },
  {
    id: 'metaapi',
    name: 'MetaTrader 4 & 5 (1,000+ Brokers)',
    badge: 'MT5',
    category: 'fx',
    usSupported: true,
    assetClasses: ['fx', 'indices', 'commodities', 'stocks', 'crypto'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop'],
    region: 'Global + US (1,000+ MT4 & MT5 Brokers)',
    manageUrl: 'https://app.metaapi.cloud/',
    fields: [
      { name: 'authToken', label: 'MetaApi Cloud Auth Token', secret: true, placeholder: 'Token from app.metaapi.cloud → API Access' },
      { name: 'accountId', label: 'MetaApi Account ID', secret: false, placeholder: 'UUID of your linked MT4 or MT5 account' },
      { name: 'region', label: 'MetaApi Server Region (optional · default new-york)', secret: false, optional: true, placeholder: 'new-york, london, singapore, tokyo' },
    ],
    guide: 'Link ANY MetaTrader 4 or MetaTrader 5 broker (IC Markets, Pepperstone, FTMO, XM, Exness, Eightcap, FP Markets, Admiral Markets, AvaTrade, FxPro, Tickmill, Vantage, Forex.com US) via MetaApi.cloud for live positions & real Market/Limit/Stop execution.',
  },
  {
    id: 'plaid',
    name: 'Plaid Investments (12,000+ Banks)',
    badge: 'PLD',
    category: 'universal',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'bonds', 'mutual_funds', 'crypto'],
    modes: ['paper', 'live'],
    canTrade: false,
    orderTypes: [],
    region: 'US / Canada / UK / Europe (12,000+ Institutions)',
    manageUrl: 'https://dashboard.plaid.com/',
    fields: [
      { name: 'accessToken', label: 'Plaid Item Access Token', secret: true, placeholder: 'access-production-... or access-sandbox-...' },
      { name: 'clientId', label: 'Plaid Client ID (optional if workspace-configured)', secret: false, optional: true, placeholder: 'Plaid Client ID' },
      { name: 'secret', label: 'Plaid Secret (optional if workspace-configured)', secret: true, optional: true, placeholder: 'Plaid Sandbox or Production Secret' },
    ],
    guide: 'Sync live holdings, cost basis & cash across Fidelity, Vanguard, Robinhood, E*TRADE, Merrill Edge, J.P. Morgan / Chase, SoFi Invest, M1 Finance, Wells Fargo, Betterment, Wealthfront, Ally Invest & 12,000+ institutions (Paper uses Plaid Sandbox).',
  },
  {
    id: 'questrade',
    name: 'Questrade',
    badge: 'QT',
    category: 'stocks',
    usSupported: false,
    assetClasses: ['stocks', 'etfs', 'options', 'bonds'],
    modes: ['live'],
    canTrade: false,
    orderTypes: [],
    region: 'US & Canadian Markets · Canada Accounts',
    manageUrl: 'https://apphub.questrade.com/',
    fields: [
      { name: 'refreshToken', label: 'Questrade API Refresh Token', secret: true, placeholder: 'Manual token from App Hub → Generate New Token' },
      { name: 'accountNumber', label: 'Account Number (optional · auto-detected)', secret: false, optional: true, placeholder: 'Leave blank to use primary account' },
    ],
    guide: 'Open Questrade → App Hub → Register a Personal App → Generate Refresh Token. Automatically syncs live US & Canadian stock/ETF positions, cash, and open orders.',
  },
  {
    id: 'zerodha_kite',
    name: 'Zerodha (Kite Connect)',
    badge: 'ZRD',
    category: 'stocks',
    usSupported: false,
    assetClasses: ['stocks', 'etfs', 'futures', 'options'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'India (NSE / BSE · 15M+ Traders)',
    manageUrl: 'https://developers.kite.trade/',
    fields: [
      { name: 'apiKey', label: 'Kite Connect API Key', secret: false, placeholder: 'API Key from developers.kite.trade' },
      { name: 'accessToken', label: 'Kite Daily Access Token', secret: true, placeholder: 'Session access_token from Kite Connect login' },
    ],
    guide: 'Open Zerodha Kite Connect Developer Console and paste your API Key + active daily Access Token to sync NSE/BSE holdings & route live Equity Market, Limit & SL orders.',
  },
  {
    id: 'bitget',
    name: 'Bitget Spot V2',
    badge: 'BGT',
    category: 'crypto',
    usSupported: false,
    assetClasses: ['crypto'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit'],
    region: 'Global / Europe / APAC',
    manageUrl: 'https://www.bitget.com/account/newapi',
    fields: [
      { name: 'apiKey', label: 'Bitget API Key', secret: false, placeholder: 'ACCESS-KEY from Bitget' },
      { name: 'apiSecret', label: 'Bitget Secret Key', secret: true, placeholder: 'HMAC-SHA256 Secret Key' },
      { name: 'passphrase', label: 'API Passphrase', secret: true, placeholder: 'Passphrase set when creating key' },
    ],
    guide: 'Open Bitget → API Management → Create API Key with Spot Read + Trade permissions (keep Withdraw disabled).',
  },
  {
    id: 'kucoin',
    name: 'KuCoin Spot',
    badge: 'KCS',
    category: 'crypto',
    usSupported: false,
    assetClasses: ['crypto'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit'],
    region: 'Global / Europe / APAC',
    manageUrl: 'https://www.kucoin.com/account/api',
    fields: [
      { name: 'apiKey', label: 'KuCoin API Key', secret: false, placeholder: 'KC-API-KEY' },
      { name: 'apiSecret', label: 'KuCoin Secret Key', secret: true, placeholder: 'HMAC-SHA256 Secret Key' },
      { name: 'passphrase', label: 'API Passphrase', secret: true, placeholder: 'Passphrase (auto-signed v2 HMAC)' },
    ],
    guide: 'Open KuCoin → API Management → Create API Key (v2) with General + Spot Trade permissions (disable Transfer/Withdraw).',
  },
  {
    id: 'gateio',
    name: 'Gate.io Spot V4',
    badge: 'GATE',
    category: 'crypto',
    usSupported: false,
    assetClasses: ['crypto'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit'],
    region: 'Global / Europe / APAC',
    manageUrl: 'https://www.gate.io/myaccount/api_key_manage',
    fields: [
      { name: 'apiKey', label: 'Gate.io APIv4 Key', secret: false, placeholder: 'APIv4 Key' },
      { name: 'apiSecret', label: 'Gate.io APIv4 Secret', secret: true, placeholder: 'HMAC-SHA512 Secret' },
    ],
    guide: 'Open Gate.io → API Management → Create APIv4 Key with Spot Account Read & Trade permissions (disable Withdraw).',
  },
  {
    id: 'mexc',
    name: 'MEXC Spot',
    badge: 'MEXC',
    category: 'crypto',
    usSupported: false,
    assetClasses: ['crypto'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit'],
    region: 'Global / Europe / APAC',
    manageUrl: 'https://www.mexc.com/user/openapi',
    fields: [
      { name: 'apiKey', label: 'MEXC Access Key', secret: false, placeholder: 'mx0v... Access Key' },
      { name: 'apiSecret', label: 'MEXC Secret Key', secret: true, placeholder: 'HMAC-SHA256 Secret Key' },
    ],
    guide: 'Open MEXC → API Management → Create API Key with Spot View & Trade permissions (disable Withdraw).',
  },
  {
    id: 'bitstamp',
    name: 'Bitstamp (by Robinhood)',
    badge: 'BST',
    category: 'crypto',
    usSupported: true,
    assetClasses: ['crypto'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit'],
    region: 'US / EU / Norway / UK / Global',
    manageUrl: 'https://www.bitstamp.net/account/security/api/',
    fields: [
      { name: 'apiKey', label: 'Bitstamp API Key', secret: false, placeholder: 'API Key from Security → API Access' },
      { name: 'apiSecret', label: 'Bitstamp API Secret', secret: true, placeholder: 'HMAC-SHA256 Secret' },
    ],
    guide: 'Regulated across the US, EU, Norway & UK (owned by Robinhood). Create an API key with Account Balance, Open Orders, Buy/Sell Limit/Market, and Cancel Order permissions.',
  },
  {
    id: 'hyperliquid',
    name: 'Hyperliquid (On-Chain Perps & Spot)',
    badge: 'HL',
    category: 'crypto',
    usSupported: true,
    assetClasses: ['crypto'],
    modes: ['live'],
    canTrade: false,
    orderTypes: [],
    region: 'Global + US (On-Chain · Zero Private Key)',
    manageUrl: 'https://app.hyperliquid.xyz/',
    fields: [
      { name: 'walletAddress', label: 'Hyperliquid Wallet Address (0x...)', secret: false, placeholder: '0x... public EVM address (read-only, no private key!)' },
    ],
    guide: 'Paste your public Hyperliquid 0x wallet address — zero private key or seed phrase ever requested! Syncs real-time perpetual positions, spot token balances, equity, margin & open orders.',
  },
]);

// ---- Cryptographic Signing Helpers (Exported for Unit Testing) ----
export function signBitgetRequest({ timestamp, method, requestPath, body = '', apiSecret }) {
  return crypto.createHmac('sha256', String(apiSecret)).update(`${timestamp}${method.toUpperCase()}${requestPath}${body}`, 'utf8').digest('base64');
}

export function signKucoinRequest({ timestamp, method, endpoint, body = '', apiSecret, passphrase }) {
  const sig = crypto.createHmac('sha256', String(apiSecret)).update(`${timestamp}${method.toUpperCase()}${endpoint}${body}`, 'utf8').digest('base64');
  const passSig = crypto.createHmac('sha256', String(apiSecret)).update(String(passphrase), 'utf8').digest('base64');
  return { sig, passSig };
}

export function signGateIoRequest({ method, path, query = '', body = '', timestamp, apiSecret }) {
  const bodyHash = crypto.createHash('sha512').update(body, 'utf8').digest('hex');
  const prehash = `${method.toUpperCase()}\n${path}\n${query}\n${bodyHash}\n${timestamp}`;
  return crypto.createHmac('sha512', String(apiSecret)).update(prehash, 'utf8').digest('hex');
}

export function signBitstampV2({ apiKey, method, host = 'www.bitstamp.net', path, query = '', contentType = '', nonce, timestamp, body = '', apiSecret }) {
  const msg = `BITSTAMP ${apiKey}${method.toUpperCase()}${host}${path}${query}${contentType}${nonce}${timestamp}v2${body}`;
  return crypto.createHmac('sha256', String(apiSecret)).update(msg, 'utf8').digest('hex').toUpperCase();
}

// ---- Adapter A: Charles Schwab Trader API (OAuth2 Refresh Token) ----
function createCharlesSchwabAdapter(creds, fetcher) {
  const host = 'https://api.schwabapi.com';
  let accessToken = null;
  async function token() {
    if (accessToken) return accessToken;
    const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`, 'utf8').toString('base64');
    let res;
    try {
      res = await fetcher(`${host}/v1/oauth/token`, {
        method: 'POST',
        headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: creds.refreshToken }).toString(),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Charles Schwab OAuth service did not respond in time.', 503);
    }
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      fail('BROKER_AUTHORIZATION_REQUIRED', 'Charles Schwab rejected the OAuth refresh token (note: Schwab refresh tokens expire every 7 days).', 403);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Charles Schwab OAuth returned HTTP ${res.status}.`, 503);
    const data = await readJsonResponse(res, 250_000);
    if (!data?.access_token) fail('BROKER_AUTHORIZATION_REQUIRED', 'Charles Schwab did not return an access token.', 403);
    accessToken = data.access_token;
    return accessToken;
  }
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    const tok = await token();
    let res;
    try {
      res = await fetcher(`${host}${path}`, {
        method,
        headers: { Authorization: `Bearer ${tok}`, Accept: 'application/json', ...(bodyObj ? { 'Content-Type': 'application/json' } : {}) },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Charles Schwab Trader API did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Charles Schwab rejected the access token.', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.message || j?.errors?.[0]?.title || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `Charles Schwab rejected the order: ${String(detail).slice(0, 140)}` : 'Charles Schwab rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Charles Schwab returned HTTP ${res.status}.`, 503);
    if (res.status === 201 || res.status === 204) {
      const loc = res.headers?.get?.('location') || '';
      return { createdId: loc.split('/').pop() || null };
    }
    return readJsonResponse(res, 1_500_000);
  }
  async function resolveHash() {
    if (creds.accountHash) return { hashValue: creds.accountHash, accountNumber: creds.accountHash.slice(-6) };
    const list = await call('/trader/v1/accounts/accountNumbers');
    const first = (Array.isArray(list) ? list : [])[0];
    if (!first?.hashValue) fail('BROKER_ACCOUNT_INELIGIBLE', 'No Charles Schwab brokerage accounts were found.', 403);
    return first;
  }
  return {
    async sync() {
      const acctMeta = await resolveHash();
      const [detail, openOrders] = await Promise.all([
        call(`/trader/v1/accounts/${encodeURIComponent(acctMeta.hashValue)}?fields=positions`),
        call(`/trader/v1/accounts/${encodeURIComponent(acctMeta.hashValue)}/orders?maxResults=50`).catch(() => []),
      ]);
      const sec = detail?.securitiesAccount || detail || {};
      const bal = sec.currentBalances || sec.initialBalances || {};
      const positions = (Array.isArray(sec.positions) ? sec.positions : []).map(p => {
        const qty = Number(p.longQuantity ?? 0) - Number(p.shortQuantity ?? 0);
        return {
          symbol: String(p.instrument?.symbol || ''),
          assetClass: String(p.instrument?.assetType || 'EQUITY').toLowerCase(),
          quantity: String(qty),
          marketValue: String(p.marketValue ?? '0'),
          averageEntryPrice: p.averagePrice != null ? String(p.averagePrice) : null,
          currentPrice: qty ? String((Number(p.marketValue || 0) / Math.abs(qty)).toFixed(4)) : null,
          unrealizedPl: p.longOpenProfitLoss != null ? String(p.longOpenProfitLoss) : null,
          currency: 'USD',
          source: 'Charles Schwab',
          origin: 'broker_synchronized',
        };
      });
      const working = new Set(['WORKING', 'PENDING_ACTIVATION', 'QUEUED', 'ACCEPTED', 'AWAITING_PARENT_ORDER']);
      const orders = (Array.isArray(openOrders) ? openOrders : [])
        .filter(o => working.has(String(o.status || '').toUpperCase()))
        .map(o => ({
          id: String(o.orderId),
          symbol: String(o.orderLegCollection?.[0]?.instrument?.symbol || ''),
          side: /SELL/i.test(String(o.orderLegCollection?.[0]?.instruction || '')) ? 'sell' : 'buy',
          quantity: String(o.quantity ?? o.orderLegCollection?.[0]?.quantity ?? '0'),
          filledQuantity: String(o.filledQuantity ?? '0'),
          type: String(o.orderType || 'MARKET').toLowerCase(),
          limitPrice: o.price != null ? String(o.price) : null,
          stopPrice: o.stopPrice != null ? String(o.stopPrice) : null,
          status: String(o.status || 'working').toLowerCase(),
          updatedAt: o.enteredTime || null,
        }));
      return {
        accountId: acctMeta.hashValue,
        accountLabel: `Charles Schwab • ${String(acctMeta.accountNumber || acctMeta.hashValue).slice(-6)}`,
        balances: {
          currency: 'USD',
          cash: String(bal.cashBalance ?? bal.availableFunds ?? '0'),
          equity: String(bal.liquidationValue ?? bal.equity ?? '0'),
          buyingPower: String(bal.buyingPower ?? bal.cashAvailableForTrading ?? bal.cashBalance ?? '0'),
          lastEquity: String(bal.liquidationValue ?? bal.equity ?? '0'),
        },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      const acctMeta = await resolveHash();
      const symbol = cleanSym(order.symbol, { allowSlash: false });
      const typeMap = { market: 'MARKET', limit: 'LIMIT', stop: 'STOP', stop_limit: 'STOP_LIMIT' };
      const bodyObj = {
        orderType: typeMap[order.type] || 'MARKET',
        session: 'NORMAL',
        duration: String(order.timeInForce || 'day').toLowerCase() === 'gtc' ? 'GOOD_TILL_CANCEL' : 'DAY',
        orderStrategyType: 'SINGLE',
        ...(order.limitPrice ? { price: order.limitPrice } : {}),
        ...(order.stopPrice ? { stopPrice: order.stopPrice } : {}),
        orderLegCollection: [{
          instruction: order.side === 'sell' ? 'SELL' : 'BUY',
          quantity: Number(order.quantity),
          instrument: { symbol, assetType: 'EQUITY' },
        }],
      };
      const res = await call(`/trader/v1/accounts/${encodeURIComponent(acctMeta.hashValue)}/orders`, { method: 'POST', bodyObj });
      return {
        brokerOrderId: String(res?.createdId || res?.orderId || order.clientOrderId),
        status: 'accepted',
        symbol,
        side: order.side,
        quantity: String(order.quantity),
        filledQuantity: '0',
        averageFillPrice: null,
      };
    },
    async cancelOrder(brokerOrderId) {
      const acctMeta = await resolveHash();
      if (!/^\d{1,24}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Charles Schwab order ID.', 400);
      await call(`/trader/v1/accounts/${encodeURIComponent(acctMeta.hashValue)}/orders/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId: String(brokerOrderId) };
    },
  };
}

// ---- Adapter B: TradeStation Web API v3 (Sim Paper & Live) ----
function createTradeStationAdapter(creds, mode, fetcher) {
  const apiHost = mode === 'live' ? 'https://api.tradestation.com/v3' : 'https://sim-api.tradestation.com/v3';
  let accessToken = null;
  async function token() {
    if (accessToken) return accessToken;
    let res;
    try {
      res = await fetcher('https://signin.tradestation.com/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          refresh_token: creds.refreshToken,
        }).toString(),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'TradeStation OAuth did not respond in time.', 503);
    }
    if (res.status === 400 || res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'TradeStation rejected OAuth credentials or refresh token.', 403);
    if (!res.ok) fail('BROKER_UNAVAILABLE', `TradeStation OAuth returned HTTP ${res.status}.`, 503);
    const data = await readJsonResponse(res, 250_000);
    if (!data?.access_token) fail('BROKER_AUTHORIZATION_REQUIRED', 'TradeStation did not return an access token.', 403);
    accessToken = data.access_token;
    return accessToken;
  }
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    const tok = await token();
    let res;
    try {
      res = await fetcher(`${apiHost}${path}`, {
        method,
        headers: { Authorization: `Bearer ${tok}`, Accept: 'application/json', ...(bodyObj ? { 'Content-Type': 'application/json' } : {}) },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'TradeStation API did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'TradeStation rejected the session token.', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.Message || j?.Orders?.[0]?.Message || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `TradeStation rejected the order: ${String(detail).slice(0, 140)}` : 'TradeStation rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `TradeStation returned HTTP ${res.status}.`, 503);
    return readJsonResponse(res, 1_500_000);
  }
  async function resolveAccountId() {
    if (creds.accountId) return creds.accountId;
    const res = await call('/brokerage/accounts');
    const first = (Array.isArray(res?.Accounts) ? res.Accounts : [])[0];
    if (!first?.AccountID) fail('BROKER_ACCOUNT_INELIGIBLE', 'No TradeStation account was found.', 403);
    return String(first.AccountID);
  }
  return {
    async sync() {
      const aid = await resolveAccountId();
      const [balRes, posRes, ordRes] = await Promise.all([
        call(`/brokerage/accounts/${encodeURIComponent(aid)}/balances`),
        call(`/brokerage/accounts/${encodeURIComponent(aid)}/positions`),
        call(`/brokerage/accounts/${encodeURIComponent(aid)}/orders`).catch(() => ({ Orders: [] })),
      ]);
      const bal = (Array.isArray(balRes?.Balances) ? balRes.Balances : [])[0] || {};
      const positions = (Array.isArray(posRes?.Positions) ? posRes.Positions : []).map(p => ({
        symbol: String(p.Symbol || ''),
        assetClass: String(p.AssetType || 'STOCK').toLowerCase(),
        quantity: String(p.Quantity ?? '0'),
        marketValue: String(p.MarketValue ?? '0'),
        averageEntryPrice: p.AveragePrice != null ? String(p.AveragePrice) : null,
        currentPrice: p.Last != null ? String(p.Last) : null,
        unrealizedPl: p.UnrealizedProfitLoss != null ? String(p.UnrealizedProfitLoss) : null,
        currency: 'USD',
        source: `TradeStation ${mode}`,
        origin: 'broker_synchronized',
      }));
      const orders = (Array.isArray(ordRes?.Orders) ? ordRes.Orders : [])
        .filter(o => ['ACK', 'OPN', 'DON', 'QUE'].includes(String(o.Status || '').toUpperCase()))
        .map(o => ({
          id: String(o.OrderID),
          symbol: String(o.Legs?.[0]?.Symbol || ''),
          side: /SELL/i.test(String(o.Legs?.[0]?.BuyOrSell || '')) ? 'sell' : 'buy',
          quantity: String(o.Legs?.[0]?.QuantityOrdered ?? '0'),
          filledQuantity: String(o.Legs?.[0]?.ExecQuantity ?? '0'),
          type: String(o.OrderType || 'Market').toLowerCase(),
          limitPrice: o.LimitPrice != null ? String(o.LimitPrice) : null,
          stopPrice: o.StopPrice != null ? String(o.StopPrice) : null,
          status: String(o.Status || 'open').toLowerCase(),
          updatedAt: o.OpenedDateTime || null,
        }));
      return {
        accountId: aid,
        accountLabel: `TradeStation ${mode === 'live' ? 'Live' : 'SIM'} • ${aid.slice(-6)}`,
        balances: {
          currency: 'USD',
          cash: String(bal.CashBalance ?? '0'),
          equity: String(bal.Equity ?? bal.MarketValue ?? '0'),
          buyingPower: String(bal.BuyingPower ?? bal.CashBalance ?? '0'),
          lastEquity: String(bal.Equity ?? '0'),
        },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      const aid = await resolveAccountId();
      const symbol = cleanSym(order.symbol, { allowSlash: false });
      const typeMap = { market: 'Market', limit: 'Limit', stop: 'StopMarket', stop_limit: 'StopLimit' };
      const bodyObj = {
        AccountID: aid,
        Symbol: symbol,
        Quantity: order.quantity,
        OrderType: typeMap[order.type] || 'Market',
        TradeAction: order.side === 'sell' ? 'SELL' : 'BUY',
        TimeInForce: { Duration: String(order.timeInForce || 'day').toLowerCase() === 'gtc' ? 'GTC' : 'DAY' },
        Route: 'Intelligent',
        ...(order.limitPrice ? { LimitPrice: order.limitPrice } : {}),
        ...(order.stopPrice ? { StopPrice: order.stopPrice } : {}),
      };
      const res = await call('/orderexecution/orders', { method: 'POST', bodyObj });
      const first = (Array.isArray(res?.Orders) ? res.Orders : [])[0] || res;
      if (first?.Error) fail('BROKER_ORDER_REJECTED', `TradeStation rejected the order: ${String(first.Message || first.Error).slice(0, 140)}`, 422);
      return {
        brokerOrderId: String(first?.OrderID || order.clientOrderId),
        status: 'accepted',
        symbol,
        side: order.side,
        quantity: String(order.quantity),
        filledQuantity: '0',
        averageFillPrice: null,
      };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^[A-Za-z0-9_-]{2,64}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid TradeStation order ID.', 400);
      await call(`/orderexecution/orders/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId: String(brokerOrderId) };
    },
  };
}

// ---- Adapter C: Saxo Bank OpenAPI (Sim Paper & Live) ----
function createSaxoAdapter(creds, mode, fetcher) {
  const base = mode === 'live' ? 'https://gateway.saxobank.com/openapi' : 'https://gateway.saxobank.com/sim/openapi';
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
      fail('BROKER_UNAVAILABLE', 'Saxo Bank OpenAPI did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Saxo Bank rejected the Bearer token (Sim tokens expire after 24h).', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.Message || j?.ErrorInfo?.Message || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `Saxo Bank rejected the order: ${String(detail).slice(0, 140)}` : 'Saxo Bank rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Saxo Bank returned HTTP ${res.status}.`, 503);
    if (res.status === 204) return { accepted: true };
    return readJsonResponse(res, 1_500_000);
  }
  async function resolveAccount() {
    const res = await call('/port/v1/accounts/me');
    const list = Array.isArray(res?.Data) ? res.Data : [];
    const chosen = creds.accountKey ? list.find(a => a.AccountKey === creds.accountKey) : list[0];
    if (!chosen?.AccountKey) fail('BROKER_ACCOUNT_INELIGIBLE', 'No Saxo Bank account was found for this token.', 403);
    return chosen;
  }
  return {
    async sync() {
      const acct = await resolveAccount();
      const [bal, posRes, ordRes] = await Promise.all([
        call(`/port/v1/balances?AccountKey=${encodeURIComponent(acct.AccountKey)}&ClientKey=${encodeURIComponent(acct.ClientKey)}`),
        call('/port/v1/positions/me?FieldGroups=PositionBase,PositionView,DisplayAndFormat'),
        call('/port/v1/orders/me').catch(() => ({ Data: [] })),
      ]);
      const ccy = bal?.Currency || acct.Currency || 'EUR';
      const positions = (Array.isArray(posRes?.Data) ? posRes.Data : []).map(p => ({
        symbol: String(p.DisplayAndFormat?.Symbol || p.PositionBase?.Uic || ''),
        brokerSymbol: `${p.PositionBase?.AssetType || 'Stock'}:${p.PositionBase?.Uic || ''}`,
        assetClass: String(p.PositionBase?.AssetType || 'Stock').toLowerCase(),
        quantity: String(p.PositionBase?.Amount ?? '0'),
        marketValue: p.PositionView?.MarketValue != null ? String(p.PositionView.MarketValue) : '0',
        averageEntryPrice: p.PositionBase?.OpenPrice != null ? String(p.PositionBase.OpenPrice) : null,
        currentPrice: p.PositionView?.CurrentPrice != null ? String(p.PositionView.CurrentPrice) : null,
        unrealizedPl: p.PositionView?.ProfitLossOnTrade != null ? String(p.PositionView.ProfitLossOnTrade) : null,
        currency: p.DisplayAndFormat?.Currency || ccy,
        source: `Saxo Bank ${mode}`,
        origin: 'broker_synchronized',
      }));
      const orders = (Array.isArray(ordRes?.Data) ? ordRes.Data : []).map(o => ({
        id: String(o.OrderId),
        symbol: String(o.DisplayAndFormat?.Symbol || o.Uic || ''),
        side: String(o.BuySell || 'Buy').toLowerCase(),
        quantity: String(o.Amount ?? '0'),
        filledQuantity: String(o.FilledAmount ?? '0'),
        type: String(o.OpenOrderType || 'Market').toLowerCase(),
        limitPrice: o.Price != null ? String(o.Price) : null,
        status: String(o.Status || 'Working').toLowerCase(),
        updatedAt: o.OrderTime || null,
      }));
      return {
        accountId: acct.AccountKey,
        accountLabel: `Saxo Bank ${mode === 'live' ? 'Live' : 'Sim'} • ${acct.AccountId || ccy}`,
        balances: {
          currency: ccy,
          cash: String(bal?.CashBalance ?? '0'),
          equity: String(bal?.TotalValue ?? bal?.CashBalance ?? '0'),
          buyingPower: String(bal?.CashAvailableForTrading ?? bal?.CashBalance ?? '0'),
          lastEquity: String(bal?.TotalValue ?? '0'),
        },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      const acct = await resolveAccount();
      // Resolve symbol -> Saxo UIC via /ref/v1/instruments (or accept AssetType:UIC directly)
      let assetType = 'Stock';
      let uic = null;
      if (/^[A-Za-z]+:\d+$/.test(order.symbol)) {
        const [at, u] = order.symbol.split(':');
        const map = { STOCK: 'Stock', ETF: 'Etf', FXSPOT: 'FxSpot', BOND: 'Bond', STOCKOPTION: 'StockOption', CFDONSTOCK: 'CfdOnStock' };
        assetType = map[at.toUpperCase()] || at;
        uic = Number(u);
      } else {
        const sym = cleanSym(order.symbol);
        const search = await call(`/ref/v1/instruments?Keywords=${encodeURIComponent(sym)}&AssetTypes=Stock,Etf,FxSpot`);
        const hit = (Array.isArray(search?.Data) ? search.Data : [])[0];
        if (!hit?.Identifier) fail('INVALID_SYMBOL', `Saxo Bank could not find instrument "${sym}".`, 400);
        uic = Number(hit.Identifier);
        assetType = hit.AssetType || 'Stock';
      }
      const typeMap = { market: 'Market', limit: 'Limit', stop: 'Stop' };
      if (!typeMap[order.type]) fail('UNSUPPORTED_ORDER', 'Saxo Bank supports Market, Limit, and Stop orders.', 400);
      const bodyObj = {
        AccountKey: acct.AccountKey,
        Uic: uic,
        AssetType: assetType,
        BuySell: order.side === 'sell' ? 'Sell' : 'Buy',
        Amount: Number(order.quantity),
        OrderType: typeMap[order.type],
        ManualOrder: true,
        OrderDuration: { DurationType: String(order.timeInForce || 'day').toLowerCase() === 'gtc' ? 'GoodTillCancel' : 'DayOrder' },
        ...(order.type === 'limit' ? { OrderPrice: Number(order.limitPrice) } : {}),
        ...(order.type === 'stop' ? { OrderPrice: Number(order.stopPrice) } : {}),
      };
      const res = await call('/trade/v2/orders', { method: 'POST', bodyObj });
      return {
        brokerOrderId: String(res?.OrderId || order.clientOrderId),
        status: 'accepted',
        symbol: order.symbol,
        side: order.side,
        quantity: String(order.quantity),
        filledQuantity: '0',
        averageFillPrice: null,
      };
    },
    async cancelOrder(brokerOrderId) {
      const acct = await resolveAccount();
      if (!/^\d{1,24}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Saxo Bank order ID.', 400);
      await call(`/trade/v2/orders/${encodeURIComponent(brokerOrderId)}?AccountKey=${encodeURIComponent(acct.AccountKey)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId: String(brokerOrderId) };
    },
  };
}

// ---- Adapter D: OANDA v20 REST API (Practice Paper & Live FX/Metals/Indices) ----
function createOandaAdapter(creds, mode, fetcher) {
  const base = mode === 'live' ? 'https://api-fxtrade.oanda.com/v3' : 'https://api-fxpractice.oanda.com/v3';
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
      fail('BROKER_UNAVAILABLE', 'OANDA v20 API did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'OANDA rejected the personal access token. Verify Practice vs Live.', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.errorMessage || j?.orderRejectTransaction?.rejectReason || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `OANDA rejected the order: ${String(detail).slice(0, 140)}` : 'OANDA rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `OANDA returned HTTP ${res.status}.`, 503);
    return readJsonResponse(res, 1_500_000);
  }
  async function resolveAccountId() {
    if (creds.accountId) return creds.accountId;
    const res = await call('/accounts');
    const first = (Array.isArray(res?.accounts) ? res.accounts : [])[0];
    if (!first?.id) fail('BROKER_ACCOUNT_INELIGIBLE', 'No active OANDA account was found.', 403);
    return String(first.id);
  }
  return {
    async sync() {
      const aid = await resolveAccountId();
      const [acctRes, ordRes] = await Promise.all([
        call(`/accounts/${encodeURIComponent(aid)}`),
        call(`/accounts/${encodeURIComponent(aid)}/pendingOrders`).catch(() => ({ orders: [] })),
      ]);
      const a = acctRes?.account || {};
      const ccy = a.currency || 'USD';
      const positions = (Array.isArray(a.positions) ? a.positions : [])
        .filter(p => Number(p.long?.units || 0) !== 0 || Number(p.short?.units || 0) !== 0)
        .map(p => {
          const longU = Number(p.long?.units || 0);
          const shortU = Number(p.short?.units || 0);
          const net = longU + shortU;
          const leg = longU !== 0 ? p.long : p.short;
          return {
            symbol: String(p.instrument || ''),
            assetClass: 'fx',
            quantity: String(net),
            marketValue: String(Number(p.unrealizedPL || 0).toFixed(2)),
            averageEntryPrice: leg?.averagePrice ?? null,
            unrealizedPl: p.unrealizedPL != null ? String(p.unrealizedPL) : null,
            currency: ccy,
            source: `OANDA ${mode}`,
            origin: 'broker_synchronized',
          };
        });
      const orders = (Array.isArray(ordRes?.orders) ? ordRes.orders : []).map(o => ({
        id: String(o.id),
        symbol: String(o.instrument || ''),
        side: Number(o.units || 0) < 0 ? 'sell' : 'buy',
        quantity: String(Math.abs(Number(o.units || 0))),
        filledQuantity: '0',
        type: String(o.type || 'LIMIT').toLowerCase(),
        limitPrice: o.price != null ? String(o.price) : null,
        status: String(o.state || 'pending').toLowerCase(),
        updatedAt: o.createTime || null,
      }));
      return {
        accountId: aid,
        accountLabel: `OANDA ${mode === 'live' ? 'Live' : 'Practice'} • ${aid.slice(-6)}`,
        balances: {
          currency: ccy,
          cash: String(a.balance ?? '0'),
          equity: String(a.NAV ?? a.balance ?? '0'),
          buyingPower: String(a.marginAvailable ?? a.balance ?? '0'),
          lastEquity: String(a.NAV ?? a.balance ?? '0'),
        },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      const aid = await resolveAccountId();
      const raw = cleanSym(order.symbol).replace(/[-/]/g, '_');
      const instrument = raw.includes('_') ? raw : (raw.length === 6 ? `${raw.slice(0, 3)}_${raw.slice(3)}` : `${raw}_USD`);
      const units = order.side === 'sell' ? `-${order.quantity}` : String(order.quantity);
      const typeMap = { market: 'MARKET', limit: 'LIMIT', stop: 'STOP' };
      if (!typeMap[order.type]) fail('UNSUPPORTED_ORDER', 'OANDA supports Market, Limit, and Stop orders.', 400);
      const ordObj = {
        type: typeMap[order.type],
        instrument,
        units,
        timeInForce: order.type === 'market' ? 'FOK' : 'GTC',
        ...(order.type === 'limit' ? { price: order.limitPrice } : {}),
        ...(order.type === 'stop' ? { price: order.stopPrice } : {}),
      };
      const res = await call(`/accounts/${encodeURIComponent(aid)}/orders`, { method: 'POST', bodyObj: { order: ordObj } });
      const tx = res?.orderFillTransaction || res?.orderCreateTransaction || {};
      return {
        brokerOrderId: String(tx.id || order.clientOrderId),
        status: res?.orderFillTransaction ? 'filled' : 'accepted',
        symbol: instrument,
        side: order.side,
        quantity: String(order.quantity),
        filledQuantity: res?.orderFillTransaction ? String(order.quantity) : '0',
        averageFillPrice: res?.orderFillTransaction?.price ?? null,
      };
    },
    async cancelOrder(brokerOrderId) {
      const aid = await resolveAccountId();
      if (!/^\d{1,24}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid OANDA order ID.', 400);
      await call(`/accounts/${encodeURIComponent(aid)}/orders/${encodeURIComponent(brokerOrderId)}/cancel`, { method: 'PUT' });
      return { canceled: true, brokerOrderId: String(brokerOrderId) };
    },
  };
}

// ---- Adapter E: IG Markets REST API (Demo Paper & Live) ----
function createIgAdapter(creds, mode, fetcher) {
  const base = mode === 'live' ? 'https://api.ig.com/gateway/deal' : 'https://demo-api.ig.com/gateway/deal';
  async function call(path, { method = 'GET', version = '2', bodyObj = null } = {}) {
    const authHeaders = creds.securityToken
      ? { CST: creds.cstToken, 'X-SECURITY-TOKEN': creds.securityToken }
      : { Authorization: `Bearer ${creds.cstToken}` };
    let res;
    try {
      res = await fetcher(`${base}${path}`, {
        method,
        headers: {
          'X-IG-API-KEY': creds.apiKey,
          VERSION: version,
          Accept: 'application/json; charset=UTF-8',
          ...(creds.accountId ? { 'IG-ACCOUNT-ID': creds.accountId } : {}),
          ...authHeaders,
          ...(bodyObj ? { 'Content-Type': 'application/json; charset=UTF-8' } : {}),
        },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'IG Markets API did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'IG Markets rejected the API key or session/OAuth token.', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.errorCode || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `IG Markets rejected the order: ${detail}` : 'IG Markets rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `IG Markets returned HTTP ${res.status}.`, 503);
    return readJsonResponse(res, 1_500_000);
  }
  return {
    async sync() {
      const [acctsRes, posRes, ordRes] = await Promise.all([
        call('/accounts', { version: '1' }),
        call('/positions', { version: '2' }),
        call('/workingorders', { version: '2' }).catch(() => ({ workingOrders: [] })),
      ]);
      const acct = (Array.isArray(acctsRes?.accounts) ? acctsRes.accounts : []).find(a => !creds.accountId || a.accountId === creds.accountId) || acctsRes?.accounts?.[0] || {};
      const ccy = acct.currency || 'USD';
      const positions = (Array.isArray(posRes?.positions) ? posRes.positions : []).map(item => {
        const p = item.position || {};
        const m = item.market || {};
        return {
          symbol: String(m.instrumentName || m.epic || ''),
          brokerSymbol: String(m.epic || ''),
          assetClass: String(m.instrumentType || 'cfd').toLowerCase(),
          quantity: String(p.direction === 'SELL' ? -Number(p.size || 0) : Number(p.size || 0)),
          marketValue: p.level != null ? String((Number(p.size || 0) * Number(p.level)).toFixed(2)) : '0',
          averageEntryPrice: p.level != null ? String(p.level) : null,
          currentPrice: m.bid != null ? String(m.bid) : null,
          currency: p.currency || ccy,
          source: `IG ${mode}`,
          origin: 'broker_synchronized',
        };
      });
      const orders = (Array.isArray(ordRes?.workingOrders) ? ordRes.workingOrders : []).map(item => {
        const w = item.workingOrderData || {};
        return {
          id: String(w.dealId),
          symbol: String(item.marketData?.instrumentName || w.epic || ''),
          side: String(w.direction || 'BUY').toLowerCase(),
          quantity: String(w.orderSize ?? '0'),
          filledQuantity: '0',
          type: String(w.orderType || 'LIMIT').toLowerCase(),
          limitPrice: w.orderLevel != null ? String(w.orderLevel) : null,
          status: 'open',
          updatedAt: w.createdDateUTC || null,
        };
      });
      return {
        accountId: String(acct.accountId || `ig-${mode}`),
        accountLabel: `IG ${mode === 'live' ? 'Live' : 'Demo'} • ${acct.accountId || ccy}`,
        balances: {
          currency: ccy,
          cash: String(acct.balance?.available ?? acct.balance?.balance ?? '0'),
          equity: String(acct.balance?.balance ?? '0'),
          buyingPower: String(acct.balance?.available ?? '0'),
          lastEquity: String(acct.balance?.balance ?? '0'),
        },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      const epic = cleanSym(order.symbol);
      if (order.type === 'limit') {
        const res = await call('/workingorders/otc', {
          method: 'POST',
          version: '2',
          bodyObj: {
            epic,
            expiry: '-',
            direction: order.side.toUpperCase(),
            size: Number(order.quantity),
            level: Number(order.limitPrice),
            type: 'LIMIT',
            currencyCode: 'USD',
            timeInForce: String(order.timeInForce || 'gtc').toLowerCase() === 'day' ? 'GOOD_TILL_DATE' : 'GOOD_TILL_CANCELLED',
            guaranteedStop: false,
          },
        });
        return { brokerOrderId: String(res?.dealReference || order.clientOrderId), status: 'accepted', symbol: epic, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
      }
      if (order.type !== 'market') fail('UNSUPPORTED_ORDER', 'IG Markets supports Market and Limit orders.', 400);
      const res = await call('/positions/otc', {
        method: 'POST',
        version: '2',
        bodyObj: { epic, expiry: '-', direction: order.side.toUpperCase(), size: Number(order.quantity), orderType: 'MARKET', currencyCode: 'USD', forceOpen: true, guaranteedStop: false },
      });
      return { brokerOrderId: String(res?.dealReference || order.clientOrderId), status: 'accepted', symbol: epic, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^[A-Za-z0-9_-]{4,64}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid IG deal ID.', 400);
      await call(`/workingorders/otc/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE', version: '2' });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter F: MetaApi Cloud (Universal MT4 & MT5 Bridge — 1,000+ Brokers) ----
const METAAPI_REGIONS = new Set(['new-york', 'london', 'singapore', 'tokyo', 'vint-hill', 'frankfurt', 'sydney', 'hong-kong', 'beijing']);
function createMetaApiAdapter(creds, mode, fetcher) {
  const rawRegion = String(creds.region || 'new-york').trim().toLowerCase();
  const region = METAAPI_REGIONS.has(rawRegion) ? rawRegion : 'new-york';
  const base = `https://mt-client-api-v1.${region}.agiliumtrade.ai/users/current/accounts/${encodeURIComponent(creds.accountId)}`;
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    let res;
    try {
      res = await fetcher(`${base}${path}`, {
        method,
        headers: { 'auth-token': creds.authToken, Accept: 'application/json', ...(bodyObj ? { 'Content-Type': 'application/json' } : {}) },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'MetaApi MT4/MT5 gateway did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'MetaApi rejected the auth token or account ID.', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.message || j?.stringCode || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `MetaTrader rejected the order: ${String(detail).slice(0, 140)}` : 'MetaTrader rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `MetaApi returned HTTP ${res.status}.`, 503);
    return readJsonResponse(res, 1_500_000);
  }
  return {
    async sync() {
      const [info, posList, ordList] = await Promise.all([
        call('/account-information'),
        call('/positions'),
        call('/orders').catch(() => []),
      ]);
      const ccy = info?.currency || 'USD';
      const brokerName = info?.broker || 'MT4/MT5';
      const positions = (Array.isArray(posList) ? posList : []).map(p => ({
        symbol: String(p.symbol || ''),
        assetClass: 'mt_cfd',
        quantity: String(p.type === 'POSITION_TYPE_SELL' ? -Number(p.volume || 0) : Number(p.volume || 0)),
        marketValue: p.currentPrice != null ? String((Number(p.volume || 0) * Number(p.currentPrice)).toFixed(2)) : '0',
        averageEntryPrice: p.openPrice != null ? String(p.openPrice) : null,
        currentPrice: p.currentPrice != null ? String(p.currentPrice) : null,
        unrealizedPl: p.profit != null ? String(p.profit) : null,
        currency: ccy,
        source: brokerName,
        origin: 'broker_synchronized',
      }));
      const orders = (Array.isArray(ordList) ? ordList : []).map(o => ({
        id: String(o.id),
        symbol: String(o.symbol || ''),
        side: /SELL/i.test(String(o.type || '')) ? 'sell' : 'buy',
        quantity: String(o.volume ?? '0'),
        filledQuantity: '0',
        type: String(o.type || '').toLowerCase(),
        limitPrice: o.openPrice != null ? String(o.openPrice) : null,
        status: String(o.state || 'placed').toLowerCase(),
        updatedAt: o.time || null,
      }));
      return {
        accountId: creds.accountId,
        accountLabel: `${brokerName} (${info?.platform?.toUpperCase() || 'MT5'}) • ${String(info?.login || creds.accountId).slice(-6)}`,
        balances: {
          currency: ccy,
          cash: String(info?.balance ?? '0'),
          equity: String(info?.equity ?? info?.balance ?? '0'),
          buyingPower: String(info?.freeMargin ?? info?.balance ?? '0'),
          lastEquity: String(info?.equity ?? '0'),
        },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      const symbol = cleanSym(order.symbol, { allowSlash: false });
      const actionMap = {
        'buy:market': 'ORDER_TYPE_BUY',
        'sell:market': 'ORDER_TYPE_SELL',
        'buy:limit': 'ORDER_TYPE_BUY_LIMIT',
        'sell:limit': 'ORDER_TYPE_SELL_LIMIT',
        'buy:stop': 'ORDER_TYPE_BUY_STOP',
        'sell:stop': 'ORDER_TYPE_SELL_STOP',
      };
      const actionType = actionMap[`${order.side}:${order.type}`];
      if (!actionType) fail('UNSUPPORTED_ORDER', 'MetaTrader supports Market, Limit, and Stop orders.', 400);
      const bodyObj = {
        actionType,
        symbol,
        volume: Number(order.quantity),
        ...(order.type === 'limit' ? { openPrice: Number(order.limitPrice) } : {}),
        ...(order.type === 'stop' ? { openPrice: Number(order.stopPrice) } : {}),
        comment: order.clientOrderId.slice(0, 26),
      };
      const res = await call('/trade', { method: 'POST', bodyObj });
      return {
        brokerOrderId: String(res?.orderId || res?.positionId || order.clientOrderId),
        status: String(res?.stringCode || 'accepted').toLowerCase(),
        symbol,
        side: order.side,
        quantity: String(order.quantity),
        filledQuantity: order.type === 'market' ? String(order.quantity) : '0',
        averageFillPrice: null,
      };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid MetaTrader order ID.', 400);
      await call('/trade', { method: 'POST', bodyObj: { actionType: 'ORDER_CANCEL', orderId: String(brokerOrderId) } });
      return { canceled: true, brokerOrderId: String(brokerOrderId) };
    },
  };
}

// ---- Adapter G: Plaid Investments Bridge (12,000+ US/CA/UK/EU Banks & Brokers) ----
function createPlaidAdapter(creds, mode, env, fetcher) {
  const host = mode === 'live' ? 'https://production.plaid.com' : 'https://sandbox.plaid.com';
  const clientId = creds.clientId || env?.PLAID_CLIENT_ID || '';
  const secret = creds.secret || env?.PLAID_SECRET || '';
  if (!clientId || !secret) fail('BROKER_NOT_CONFIGURED', 'Provide Plaid Client ID & Secret (or set PLAID_CLIENT_ID / PLAID_SECRET).', 400);
  return {
    async sync() {
      let res;
      try {
        res = await fetcher(`${host}/investments/holdings/get`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ client_id: clientId, secret, access_token: creds.accessToken }),
          redirect: 'error',
          signal: AbortSignal.timeout(12000),
        });
      } catch {
        fail('BROKER_UNAVAILABLE', 'Plaid Investments did not respond in time.', 503);
      }
      if (res.status === 400 || res.status === 401) {
        let detail = '';
        try { const j = await res.json(); detail = j?.error_message || j?.error_code || ''; } catch { /* ignore */ }
        fail('BROKER_AUTHORIZATION_REQUIRED', detail ? `Plaid rejected credentials: ${String(detail).slice(0, 120)}` : 'Plaid rejected credentials.', 403);
      }
      if (!res.ok) fail('BROKER_UNAVAILABLE', `Plaid returned HTTP ${res.status}.`, 503);
      const data = await readJsonResponse(res, 2_000_000);
      const secMap = Object.fromEntries((Array.isArray(data?.securities) ? data.securities : []).map(s => [s.security_id, s]));
      const accounts = Array.isArray(data?.accounts) ? data.accounts : [];
      const firstAcct = accounts[0] || {};
      const totalEq = accounts.reduce((s, a) => s + Number(a.balances?.current ?? 0), 0);
      const totalCash = accounts.reduce((s, a) => s + Number(a.balances?.available ?? 0), 0);
      const positions = (Array.isArray(data?.holdings) ? data.holdings : []).map(h => {
        const sec = secMap[h.security_id] || {};
        const qty = Number(h.quantity ?? 0);
        return {
          symbol: String(sec.ticker_symbol || sec.name || h.security_id).slice(0, 16),
          name: sec.name || null,
          assetClass: String(sec.type || 'equity').toLowerCase(),
          quantity: String(qty),
          marketValue: String(h.institution_value ?? '0'),
          averageEntryPrice: h.cost_basis != null && qty ? String((Number(h.cost_basis) / qty).toFixed(4)) : null,
          currentPrice: h.institution_price != null ? String(h.institution_price) : null,
          currency: h.iso_currency_code || sec.iso_currency_code || 'USD',
          source: firstAcct.name || 'Plaid Investments',
          origin: 'broker_synchronized',
        };
      });
      return {
        accountId: String(data?.item?.item_id || firstAcct.account_id || 'plaid'),
        accountLabel: `${firstAcct.name || 'Plaid Brokerage'} (${mode === 'live' ? 'Live' : 'Sandbox'})`,
        balances: {
          currency: firstAcct.balances?.iso_currency_code || 'USD',
          cash: String(totalCash.toFixed(2)),
          equity: String(totalEq.toFixed(2)),
          buyingPower: String(totalCash.toFixed(2)),
          lastEquity: String(totalEq.toFixed(2)),
        },
        positions,
        orders: [],
      };
    },
    async placeOrder() {
      fail('BROKER_READ_ONLY', 'Plaid Investments is read-only holdings sync across 12,000+ institutions. Use SnapTrade or a direct broker for order execution.', 403);
    },
    async cancelOrder() { fail('BROKER_READ_ONLY', 'Plaid Investments is read-only.', 403); },
  };
}

// ---- Adapter H: Questrade API v1 (Canada + US Stocks) ----
function createQuestradeAdapter(creds, fetcher) {
  return {
    async sync() {
      let authRes;
      try {
        authRes = await fetcher(`https://login.questrade.com/oauth2/token?grant_type=refresh_token&refresh_token=${encodeURIComponent(creds.refreshToken)}`, {
          method: 'POST',
          headers: { Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
        });
      } catch {
        fail('BROKER_UNAVAILABLE', 'Questrade OAuth did not respond in time.', 503);
      }
      if (!authRes.ok) fail('BROKER_AUTHORIZATION_REQUIRED', 'Questrade rejected the refresh token.', 403);
      const auth = await readJsonResponse(authRes, 250_000);
      const apiServer = String(auth?.api_server || '').replace(/\/$/, '');
      let validServer = false;
      try {
        const u = new URL(apiServer);
        validServer = u.protocol === 'https:' && (u.hostname === 'questrade.com' || u.hostname.endsWith('.questrade.com'));
      } catch { /* reject invalid server */ }
      if (!validServer || !auth?.access_token) fail('BROKER_AUTHORIZATION_REQUIRED', 'Questrade did not issue a valid API server and token.', 403);
      const hdrs = { Authorization: `Bearer ${auth.access_token}`, Accept: 'application/json' };
      const getJson = async p => {
        const r = await fetcher(`${apiServer}${p}`, { headers: hdrs, redirect: 'error', signal: AbortSignal.timeout(10000) });
        if (!r.ok) fail('BROKER_UNAVAILABLE', `Questrade returned HTTP ${r.status}.`, 503);
        return readJsonResponse(r, 1_500_000);
      };
      const acctsRes = await getJson('/v1/accounts');
      const acct = (Array.isArray(acctsRes?.accounts) ? acctsRes.accounts : []).find(a => !creds.accountNumber || String(a.number) === String(creds.accountNumber)) || acctsRes?.accounts?.[0];
      if (!acct?.number) fail('BROKER_ACCOUNT_INELIGIBLE', 'No Questrade account was found.', 403);
      const [balRes, posRes] = await Promise.all([
        getJson(`/v1/accounts/${encodeURIComponent(acct.number)}/balances`),
        getJson(`/v1/accounts/${encodeURIComponent(acct.number)}/positions`),
      ]);
      const bal = (Array.isArray(balRes?.combinedBalances) ? balRes.combinedBalances : balRes?.perCurrencyBalances || [])[0] || {};
      const ccy = bal.currency || 'CAD';
      const positions = (Array.isArray(posRes?.positions) ? posRes.positions : []).map(p => ({
        symbol: String(p.symbol || ''),
        assetClass: 'equity',
        quantity: String(p.openQuantity ?? '0'),
        marketValue: String(p.currentMarketValue ?? '0'),
        averageEntryPrice: p.averageEntryPrice != null ? String(p.averageEntryPrice) : null,
        currentPrice: p.currentPrice != null ? String(p.currentPrice) : null,
        unrealizedPl: p.openPnl != null ? String(p.openPnl) : null,
        currency: ccy,
        source: 'Questrade',
        origin: 'broker_synchronized',
      }));
      return {
        accountId: String(acct.number),
        accountLabel: `Questrade ${acct.type || ''} • ${String(acct.number).slice(-6)}`,
        balances: {
          currency: ccy,
          cash: String(bal.cash ?? '0'),
          equity: String(bal.totalEquity ?? '0'),
          buyingPower: String(bal.buyingPower ?? bal.cash ?? '0'),
          lastEquity: String(bal.totalEquity ?? '0'),
        },
        positions,
        orders: [],
      };
    },
    async placeOrder() { fail('BROKER_READ_ONLY', 'Questrade API is read-only holdings sync.', 403); },
    async cancelOrder() { fail('BROKER_READ_ONLY', 'Questrade API is read-only.', 403); },
  };
}

// ---- Adapter I: Zerodha Kite Connect v3 (India NSE/BSE) ----
function createZerodhaKiteAdapter(creds, fetcher) {
  const base = 'https://api.kite.trade';
  async function call(path, { method = 'GET', form = null } = {}) {
    let res;
    try {
      res = await fetcher(`${base}${path}`, {
        method,
        headers: {
          'X-Kite-Version': '3',
          Authorization: `token ${creds.apiKey}:${creds.accessToken}`,
          Accept: 'application/json',
          ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        },
        ...(form ? { body: new URLSearchParams(form).toString() } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Zerodha Kite Connect did not respond in time.', 503);
    }
    const data = await readJsonResponse(res, 1_500_000);
    if (res.status === 401 || res.status === 403 || data?.error_type === 'TokenException') {
      fail('BROKER_AUTHORIZATION_REQUIRED', 'Zerodha Kite rejected the API key or daily access token.', 403);
    }
    if (!res.ok || data?.status === 'error') {
      fail('BROKER_ORDER_REJECTED', `Zerodha Kite error: ${String(data?.message || `HTTP ${res.status}`).slice(0, 140)}`, 422);
    }
    return data?.data;
  }
  return {
    async sync() {
      const [margins, holdings, orders] = await Promise.all([
        call('/user/margins'),
        call('/portfolio/holdings'),
        call('/orders').catch(() => []),
      ]);
      const eq = margins?.equity || {};
      const cash = Number(eq.available?.cash ?? eq.net ?? 0);
      const positions = (Array.isArray(holdings) ? holdings : []).map(h => {
        const qty = Number(h.quantity ?? 0) + Number(h.t1_quantity ?? 0);
        const px = Number(h.last_price ?? h.average_price ?? 0);
        return {
          symbol: String(h.tradingsymbol || ''),
          brokerSymbol: `${h.exchange || 'NSE'}:${h.tradingsymbol || ''}`,
          assetClass: 'equity',
          quantity: String(qty),
          marketValue: String((qty * px).toFixed(2)),
          averageEntryPrice: h.average_price != null ? String(h.average_price) : null,
          currentPrice: h.last_price != null ? String(h.last_price) : null,
          unrealizedPl: h.pnl != null ? String(h.pnl) : null,
          currency: 'INR',
          source: 'Zerodha Kite',
          origin: 'broker_synchronized',
        };
      });
      const openOrd = (Array.isArray(orders) ? orders : [])
        .filter(o => ['OPEN', 'TRIGGER PENDING'].includes(String(o.status || '').toUpperCase()))
        .map(o => ({
          id: String(o.order_id),
          symbol: String(o.tradingsymbol || ''),
          side: String(o.transaction_type || 'BUY').toLowerCase(),
          quantity: String(o.quantity ?? '0'),
          filledQuantity: String(o.filled_quantity ?? '0'),
          type: String(o.order_type || 'LIMIT').toLowerCase(),
          limitPrice: o.price ? String(o.price) : null,
          stopPrice: o.trigger_price ? String(o.trigger_price) : null,
          status: String(o.status || 'open').toLowerCase(),
          updatedAt: o.order_timestamp || null,
        }));
      const posTotal = positions.reduce((s, p) => s + Number(p.marketValue || 0), 0);
      return {
        accountId: `kite-${creds.apiKey.slice(0, 6)}`,
        accountLabel: `Zerodha Kite • ${creds.apiKey.slice(-6)}`,
        balances: { currency: 'INR', cash: String(cash.toFixed(2)), equity: String((cash + posTotal).toFixed(2)), buyingPower: String(cash.toFixed(2)), lastEquity: String((cash + posTotal).toFixed(2)) },
        positions,
        orders: openOrd,
      };
    },
    async placeOrder(order) {
      const [exchange, sym] = order.symbol.includes(':') ? order.symbol.split(':') : ['NSE', cleanSym(order.symbol, { allowSlash: false })];
      const typeMap = { market: 'MARKET', limit: 'LIMIT', stop: 'SL-M', stop_limit: 'SL' };
      const res = await call('/orders/regular', {
        method: 'POST',
        form: {
          exchange,
          tradingsymbol: sym,
          transaction_type: order.side.toUpperCase(),
          quantity: order.quantity,
          product: 'CNC',
          order_type: typeMap[order.type] || 'MARKET',
          validity: 'DAY',
          ...(order.limitPrice ? { price: order.limitPrice } : {}),
          ...(order.stopPrice ? { trigger_price: order.stopPrice } : {}),
        },
      });
      return { brokerOrderId: String(res?.order_id || order.clientOrderId), status: 'accepted', symbol: sym, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^\d{1,24}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Kite order ID.', 400);
      await call(`/orders/regular/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId: String(brokerOrderId) };
    },
  };
}

// ---- Adapter J: Bitget Spot V2 (HMAC-SHA256 Base64) ----
function createBitgetAdapter(creds, fetcher, clock) {
  const host = 'https://api.bitget.com';
  async function call(requestPath, { method = 'GET', bodyObj = null } = {}) {
    const timestamp = String(clock());
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
    const sig = signBitgetRequest({ timestamp, method, requestPath, body: bodyStr, apiSecret: creds.apiSecret });
    let res;
    try {
      res = await fetcher(`${host}${requestPath}`, {
        method,
        headers: {
          'ACCESS-KEY': creds.apiKey,
          'ACCESS-SIGN': sig,
          'ACCESS-TIMESTAMP': timestamp,
          'ACCESS-PASSPHRASE': creds.passphrase,
          locale: 'en-US',
          Accept: 'application/json',
          ...(bodyStr ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(bodyStr ? { body: bodyStr } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Bitget did not respond in time.', 503);
    }
    const data = await readJsonResponse(res, 1_000_000);
    if (res.status === 401 || res.status === 403 || /^400(06|07|08|09|10|11)$/.test(String(data?.code || ''))) {
      fail('BROKER_AUTHORIZATION_REQUIRED', `Bitget rejected credentials: ${String(data?.msg || 'invalid key/passphrase').slice(0, 120)}`, 403);
    }
    if (!res.ok || (data?.code && data.code !== '00000')) {
      fail('BROKER_ORDER_REJECTED', `Bitget error: ${String(data?.msg || `HTTP ${res.status}`).slice(0, 140)}`, 422);
    }
    return data?.data;
  }
  return {
    async sync() {
      const [assets, openOrders] = await Promise.all([
        call('/api/v2/spot/account/assets'),
        call('/api/v2/spot/trade/unfilled-orders').catch(() => []),
      ]);
      let cashUsd = 0;
      const positions = [];
      for (const a of (Array.isArray(assets) ? assets : [])) {
        const coin = String(a.coin || '').toUpperCase();
        const total = Number(a.available ?? 0) + Number(a.frozen ?? 0) + Number(a.locked ?? 0);
        if (!coin || !(total > 0)) continue;
        if (coin === 'USDT' || coin === 'USDC' || coin === 'USD') cashUsd += total;
        positions.push({ symbol: (coin === 'USDT' || coin === 'USDC' || coin === 'USD') ? coin : `${coin}-USD`, assetClass: 'crypto', quantity: String(total), available: String(a.available ?? total), marketValue: (coin === 'USDT' || coin === 'USDC') ? String(total.toFixed(2)) : null, averageEntryPrice: null, currency: 'USD', source: 'Bitget', origin: 'broker_synchronized' });
      }
      const orders = (Array.isArray(openOrders) ? openOrders : []).map(o => ({
        id: `${o.symbol}:${o.orderId}`, symbol: String(o.symbol || ''), side: String(o.side || 'buy').toLowerCase(), quantity: String(o.size ?? '0'), filledQuantity: String(o.baseVolume ?? '0'), type: String(o.orderType || 'limit').toLowerCase(), limitPrice: o.price ? String(o.price) : null, status: String(o.status || 'live').toLowerCase(), updatedAt: o.uTime ? new Date(Number(o.uTime)).toISOString() : null,
      }));
      return { accountId: `bgt-${creds.apiKey.slice(0, 6)}`, accountLabel: `Bitget Live • ${creds.apiKey.slice(-6)}`, balances: { currency: 'USD', cash: String(cashUsd.toFixed(2)), equity: String(cashUsd.toFixed(2)), buyingPower: String(cashUsd.toFixed(2)), lastEquity: String(cashUsd.toFixed(2)) }, positions, orders };
    },
    async placeOrder(order) {
      if (!['market', 'limit'].includes(order.type)) fail('UNSUPPORTED_ORDER', 'Bitget Spot supports Market and Limit orders.', 400);
      const symbol = normCryptoPair(order.symbol, '', 'USDT');
      const res = await call('/api/v2/spot/trade/place-order', {
        method: 'POST',
        bodyObj: { symbol, side: order.side, orderType: order.type, force: 'gtc', size: order.quantity, ...(order.type === 'limit' ? { price: order.limitPrice } : {}), clientOid: order.clientOrderId.slice(0, 32) },
      });
      return { brokerOrderId: `${symbol}:${res?.orderId || order.clientOrderId}`, status: 'accepted', symbol, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      const [symbol, orderId] = String(brokerOrderId || '').split(':');
      if (!symbol || !orderId) fail('INVALID_ORDER_ID', 'Bitget cancel requires SYMBOL:ORDER_ID.', 400);
      await call('/api/v2/spot/trade/cancel-order', { method: 'POST', bodyObj: { symbol, orderId } });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter K: KuCoin Spot API v1 (HMAC-SHA256 v2) ----
function createKucoinAdapter(creds, fetcher, clock) {
  const host = 'https://api.kucoin.com';
  async function call(endpoint, { method = 'GET', bodyObj = null } = {}) {
    const timestamp = String(clock());
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
    const { sig, passSig } = signKucoinRequest({ timestamp, method, endpoint, body: bodyStr, apiSecret: creds.apiSecret, passphrase: creds.passphrase });
    let res;
    try {
      res = await fetcher(`${host}${endpoint}`, {
        method,
        headers: {
          'KC-API-KEY': creds.apiKey,
          'KC-API-SIGN': sig,
          'KC-API-TIMESTAMP': timestamp,
          'KC-API-PASSPHRASE': passSig,
          'KC-API-KEY-VERSION': '2',
          Accept: 'application/json',
          ...(bodyStr ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(bodyStr ? { body: bodyStr } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'KuCoin did not respond in time.', 503);
    }
    const data = await readJsonResponse(res, 1_000_000);
    if (res.status === 401 || res.status === 403 || /^40000[1-6]$/.test(String(data?.code || ''))) {
      fail('BROKER_AUTHORIZATION_REQUIRED', `KuCoin rejected credentials: ${String(data?.msg || 'invalid key').slice(0, 120)}`, 403);
    }
    if (!res.ok || (data?.code && data.code !== '200000')) {
      fail('BROKER_ORDER_REJECTED', `KuCoin error: ${String(data?.msg || `HTTP ${res.status}`).slice(0, 140)}`, 422);
    }
    return data?.data;
  }
  return {
    async sync() {
      const [accounts, ordRes] = await Promise.all([
        call('/api/v1/accounts?type=trade'),
        call('/api/v1/orders?status=active').catch(() => ({ items: [] })),
      ]);
      let cashUsd = 0;
      const positions = [];
      for (const a of (Array.isArray(accounts) ? accounts : [])) {
        const ccy = String(a.currency || '').toUpperCase();
        const bal = Number(a.balance ?? 0);
        if (!ccy || !(bal > 0)) continue;
        if (ccy === 'USDT' || ccy === 'USDC' || ccy === 'USD') cashUsd += bal;
        positions.push({ symbol: (ccy === 'USDT' || ccy === 'USDC' || ccy === 'USD') ? ccy : `${ccy}-USD`, assetClass: 'crypto', quantity: String(bal), available: String(a.available ?? bal), marketValue: (ccy === 'USDT' || ccy === 'USDC') ? String(bal.toFixed(2)) : null, averageEntryPrice: null, currency: 'USD', source: 'KuCoin', origin: 'broker_synchronized' });
      }
      const orders = (Array.isArray(ordRes?.items) ? ordRes.items : []).map(o => ({
        id: String(o.id), symbol: String(o.symbol || ''), side: String(o.side || 'buy').toLowerCase(), quantity: String(o.size ?? '0'), filledQuantity: String(o.dealSize ?? '0'), type: String(o.type || 'limit').toLowerCase(), limitPrice: o.price ? String(o.price) : null, status: 'open', updatedAt: o.createdAt ? new Date(Number(o.createdAt)).toISOString() : null,
      }));
      return { accountId: `kcs-${creds.apiKey.slice(0, 6)}`, accountLabel: `KuCoin Live • ${creds.apiKey.slice(-6)}`, balances: { currency: 'USD', cash: String(cashUsd.toFixed(2)), equity: String(cashUsd.toFixed(2)), buyingPower: String(cashUsd.toFixed(2)), lastEquity: String(cashUsd.toFixed(2)) }, positions, orders };
    },
    async placeOrder(order) {
      if (!['market', 'limit'].includes(order.type)) fail('UNSUPPORTED_ORDER', 'KuCoin Spot supports Market and Limit orders.', 400);
      const symbol = normCryptoPair(order.symbol, '-', 'USDT');
      const res = await call('/api/v1/orders', {
        method: 'POST',
        bodyObj: { clientOid: order.clientOrderId.slice(0, 36), side: order.side, symbol, type: order.type, size: order.quantity, ...(order.type === 'limit' ? { price: order.limitPrice } : {}) },
      });
      return { brokerOrderId: String(res?.orderId || order.clientOrderId), status: 'accepted', symbol, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^[A-Za-z0-9_-]{4,64}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid KuCoin order ID.', 400);
      await call(`/api/v1/orders/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter L: Gate.io Spot API v4 (HMAC-SHA512) ----
function createGateIoAdapter(creds, fetcher, clock) {
  const host = 'https://api.gateio.ws';
  async function call(path, { method = 'GET', query = '', bodyObj = null } = {}) {
    const timestamp = String(Math.floor(clock() / 1000));
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
    const sig = signGateIoRequest({ method, path, query, body: bodyStr, timestamp, apiSecret: creds.apiSecret });
    let res;
    try {
      res = await fetcher(`${host}${path}${query ? `?${query}` : ''}`, {
        method,
        headers: { KEY: creds.apiKey, Timestamp: timestamp, SIGN: sig, Accept: 'application/json', ...(bodyStr ? { 'Content-Type': 'application/json' } : {}) },
        ...(bodyStr ? { body: bodyStr } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Gate.io did not respond in time.', 503);
    }
    const data = await readJsonResponse(res, 1_000_000);
    if (res.status === 401 || res.status === 403 || /INVALID_KEY|INVALID_SIGNATURE/.test(String(data?.label || ''))) {
      fail('BROKER_AUTHORIZATION_REQUIRED', `Gate.io rejected credentials: ${String(data?.message || data?.label || 'invalid key').slice(0, 120)}`, 403);
    }
    if (!res.ok) fail('BROKER_ORDER_REJECTED', `Gate.io error: ${String(data?.message || data?.label || `HTTP ${res.status}`).slice(0, 140)}`, 422);
    return data;
  }
  return {
    async sync() {
      const [accounts, openRes] = await Promise.all([
        call('/api/v4/spot/accounts'),
        call('/api/v4/spot/open_orders').catch(() => []),
      ]);
      let cashUsd = 0;
      const positions = [];
      for (const a of (Array.isArray(accounts) ? accounts : [])) {
        const ccy = String(a.currency || '').toUpperCase();
        const total = Number(a.available ?? 0) + Number(a.locked ?? 0);
        if (!ccy || !(total > 0)) continue;
        if (ccy === 'USDT' || ccy === 'USDC' || ccy === 'USD') cashUsd += total;
        positions.push({ symbol: (ccy === 'USDT' || ccy === 'USDC' || ccy === 'USD') ? ccy : `${ccy}-USD`, assetClass: 'crypto', quantity: String(total), available: String(a.available ?? total), marketValue: (ccy === 'USDT' || ccy === 'USDC') ? String(total.toFixed(2)) : null, averageEntryPrice: null, currency: 'USD', source: 'Gate.io', origin: 'broker_synchronized' });
      }
      const orders = (Array.isArray(openRes) ? openRes : []).flatMap(g => (Array.isArray(g.orders) ? g.orders : [g])).map(o => ({
        id: `${o.currency_pair}:${o.id}`, symbol: String(o.currency_pair || ''), side: String(o.side || 'buy').toLowerCase(), quantity: String(o.amount ?? '0'), filledQuantity: String(o.filled_amount ?? '0'), type: String(o.type || 'limit').toLowerCase(), limitPrice: o.price ? String(o.price) : null, status: String(o.status || 'open').toLowerCase(), updatedAt: o.update_time ? new Date(Number(o.update_time) * 1000).toISOString() : null,
      }));
      return { accountId: `gate-${creds.apiKey.slice(0, 6)}`, accountLabel: `Gate.io Live • ${creds.apiKey.slice(-6)}`, balances: { currency: 'USD', cash: String(cashUsd.toFixed(2)), equity: String(cashUsd.toFixed(2)), buyingPower: String(cashUsd.toFixed(2)), lastEquity: String(cashUsd.toFixed(2)) }, positions, orders };
    },
    async placeOrder(order) {
      if (!['market', 'limit'].includes(order.type)) fail('UNSUPPORTED_ORDER', 'Gate.io Spot supports Market and Limit orders.', 400);
      const pair = normCryptoPair(order.symbol, '_', 'USDT');
      const res = await call('/api/v4/spot/orders', {
        method: 'POST',
        bodyObj: { currency_pair: pair, type: order.type, side: order.side, amount: order.quantity, ...(order.type === 'limit' ? { price: order.limitPrice, time_in_force: 'gtc' } : { time_in_force: 'ioc' }) },
      });
      return { brokerOrderId: `${pair}:${res?.id || order.clientOrderId}`, status: String(res?.status || 'open').toLowerCase(), symbol: pair, side: order.side, quantity: String(order.quantity), filledQuantity: String(res?.filled_amount ?? '0'), averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      const [pair, oid] = String(brokerOrderId || '').split(':');
      if (!pair || !oid) fail('INVALID_ORDER_ID', 'Gate.io cancel requires PAIR:ORDER_ID.', 400);
      await call(`/api/v4/spot/orders/${encodeURIComponent(oid)}`, { method: 'DELETE', query: `currency_pair=${encodeURIComponent(pair)}` });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter M: MEXC Spot API v3 (Binance-compatible HMAC-SHA256) ----
function createMexcAdapter(creds, fetcher, clock) {
  const host = 'https://api.mexc.com';
  async function call(path, { method = 'GET', params = {} } = {}) {
    const qs = new URLSearchParams({ ...params, recvWindow: '10000', timestamp: String(clock()) }).toString();
    const sig = crypto.createHmac('sha256', String(creds.apiSecret)).update(qs, 'utf8').digest('hex');
    let res;
    try {
      res = await fetcher(`${host}${path}?${qs}&signature=${sig}`, { method, headers: { 'X-MEXC-APIKEY': creds.apiKey, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(10000) });
    } catch {
      fail('BROKER_UNAVAILABLE', 'MEXC did not respond in time.', 503);
    }
    const data = await readJsonResponse(res, 1_000_000);
    if (res.status === 401 || res.status === 403 || data?.code === 700002 || data?.code === 700003) fail('BROKER_AUTHORIZATION_REQUIRED', 'MEXC rejected the API key or signature.', 403);
    if (!res.ok) fail('BROKER_ORDER_REJECTED', `MEXC error: ${String(data?.msg || `HTTP ${res.status}`).slice(0, 140)}`, 422);
    return data;
  }
  return {
    async sync() {
      const acc = await call('/api/v3/account');
      let cashUsd = 0;
      const positions = [];
      for (const b of (Array.isArray(acc?.balances) ? acc.balances : [])) {
        const asset = String(b.asset || '').toUpperCase();
        const total = Number(b.free ?? 0) + Number(b.locked ?? 0);
        if (!asset || !(total > 0)) continue;
        if (asset === 'USDT' || asset === 'USDC' || asset === 'USD') cashUsd += total;
        positions.push({ symbol: (asset === 'USDT' || asset === 'USDC' || asset === 'USD') ? asset : `${asset}-USD`, assetClass: 'crypto', quantity: String(total), available: String(b.free ?? total), marketValue: (asset === 'USDT' || asset === 'USDC') ? String(total.toFixed(2)) : null, averageEntryPrice: null, currency: 'USD', source: 'MEXC', origin: 'broker_synchronized' });
      }
      return { accountId: `mexc-${creds.apiKey.slice(0, 6)}`, accountLabel: `MEXC Live • ${creds.apiKey.slice(-6)}`, balances: { currency: 'USD', cash: String(cashUsd.toFixed(2)), equity: String(cashUsd.toFixed(2)), buyingPower: String(cashUsd.toFixed(2)), lastEquity: String(cashUsd.toFixed(2)) }, positions, orders: [] };
    },
    async placeOrder(order) {
      if (!['market', 'limit'].includes(order.type)) fail('UNSUPPORTED_ORDER', 'MEXC Spot supports Market and Limit orders.', 400);
      const symbol = normCryptoPair(order.symbol, '', 'USDT');
      const placed = await call('/api/v3/order', { method: 'POST', params: { symbol, side: order.side.toUpperCase(), type: order.type.toUpperCase(), quantity: order.quantity, ...(order.type === 'limit' ? { price: order.limitPrice } : {}) } });
      return { brokerOrderId: `${symbol}:${placed?.orderId || order.clientOrderId}`, status: 'accepted', symbol, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      const [symbol, orderId] = String(brokerOrderId || '').split(':');
      if (!symbol || !orderId) fail('INVALID_ORDER_ID', 'MEXC cancel requires SYMBOL:ORDER_ID.', 400);
      await call('/api/v3/order', { method: 'DELETE', params: { symbol, orderId } });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter N: Bitstamp API v2 (US & EU — Owned by Robinhood) ----
function createBitstampAdapter(creds, fetcher, clock) {
  const host = 'www.bitstamp.net';
  async function call(path, { form = null } = {}) {
    const timestamp = String(clock());
    const nonce = crypto.randomUUID();
    const bodyStr = form ? new URLSearchParams(form).toString() : '';
    const contentType = bodyStr ? 'application/x-www-form-urlencoded' : '';
    const sig = signBitstampV2({ apiKey: creds.apiKey, method: 'POST', host, path, contentType, nonce, timestamp, body: bodyStr, apiSecret: creds.apiSecret });
    let res;
    try {
      res = await fetcher(`https://${host}${path}`, {
        method: 'POST',
        headers: {
          'X-Auth': `BITSTAMP ${creds.apiKey}`,
          'X-Auth-Signature': sig,
          'X-Auth-Nonce': nonce,
          'X-Auth-Timestamp': timestamp,
          'X-Auth-Version': 'v2',
          Accept: 'application/json',
          ...(contentType ? { 'Content-Type': contentType } : {}),
        },
        ...(bodyStr ? { body: bodyStr } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Bitstamp did not respond in time.', 503);
    }
    const data = await readJsonResponse(res, 1_000_000);
    if (res.status === 401 || res.status === 403 || /API000[1-6]/.test(String(data?.code || ''))) {
      fail('BROKER_AUTHORIZATION_REQUIRED', `Bitstamp rejected credentials: ${String(data?.reason || data?.code || 'invalid key').slice(0, 120)}`, 403);
    }
    if (!res.ok || data?.status === 'error') {
      fail('BROKER_ORDER_REJECTED', `Bitstamp error: ${String(JSON.stringify(data?.reason || data?.message || res.status)).slice(0, 140)}`, 422);
    }
    return data;
  }
  return {
    async sync() {
      const [bal, openOrders] = await Promise.all([
        call('/api/v2/account_balances/'),
        call('/api/v2/open_orders/all/').catch(() => []),
      ]);
      let cashUsd = 0;
      const positions = [];
      for (const item of (Array.isArray(bal) ? bal : [])) {
        const ccy = String(item.currency || '').toUpperCase();
        const total = Number(item.total ?? 0);
        if (!ccy || !(total > 0)) continue;
        if (ccy === 'USD' || ccy === 'USDC' || ccy === 'USDT') cashUsd += total;
        positions.push({ symbol: ['USD', 'EUR', 'GBP', 'USDC', 'USDT'].includes(ccy) ? ccy : `${ccy}-USD`, assetClass: 'crypto', quantity: String(total), available: String(item.available ?? total), marketValue: ['USD', 'USDC', 'USDT'].includes(ccy) ? String(total.toFixed(2)) : null, averageEntryPrice: null, currency: 'USD', source: 'Bitstamp', origin: 'broker_synchronized' });
      }
      const orders = (Array.isArray(openOrders) ? openOrders : []).map(o => ({
        id: String(o.id), symbol: String(o.currency_pair || ''), side: Number(o.type) === 1 ? 'sell' : 'buy', quantity: String(o.amount ?? '0'), filledQuantity: '0', type: 'limit', limitPrice: o.price ? String(o.price) : null, status: 'open', updatedAt: o.datetime || null,
      }));
      return { accountId: `bst-${creds.apiKey.slice(0, 6)}`, accountLabel: `Bitstamp Live • ${creds.apiKey.slice(-6)}`, balances: { currency: 'USD', cash: String(cashUsd.toFixed(2)), equity: String(cashUsd.toFixed(2)), buyingPower: String(cashUsd.toFixed(2)), lastEquity: String(cashUsd.toFixed(2)) }, positions, orders };
    },
    async placeOrder(order) {
      if (!['market', 'limit'].includes(order.type)) fail('UNSUPPORTED_ORDER', 'Bitstamp supports Market and Limit orders.', 400);
      const pair = normCryptoPair(order.symbol, '', 'USD').toLowerCase();
      const path = order.type === 'market' ? `/api/v2/${order.side}/market/${pair}/` : `/api/v2/${order.side}/${pair}/`;
      const res = await call(path, { form: order.type === 'limit' ? { amount: order.quantity, price: order.limitPrice } : { amount: order.quantity } });
      return { brokerOrderId: String(res?.id || order.clientOrderId), status: 'accepted', symbol: pair.toUpperCase(), side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: res?.price ?? null };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^\d{1,24}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Bitstamp order ID.', 400);
      await call('/api/v2/cancel_order/', { form: { id: String(brokerOrderId) } });
      return { canceled: true, brokerOrderId: String(brokerOrderId) };
    },
  };
}

// ---- Adapter O: Hyperliquid On-Chain Perps & Spot (Read-Only Live Sync, Zero Private Key) ----
function createHyperliquidAdapter(creds, fetcher) {
  const endpoint = 'https://api.hyperliquid.xyz/info';
  async function info(bodyObj) {
    let res;
    try {
      res = await fetcher(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(bodyObj), redirect: 'error', signal: AbortSignal.timeout(10000) });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Hyperliquid info API did not respond in time.', 503);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Hyperliquid returned HTTP ${res.status}.`, 503);
    return readJsonResponse(res, 1_500_000);
  }
  return {
    async sync() {
      const user = creds.walletAddress;
      const [perps, spot, openOrders] = await Promise.all([
        info({ type: 'clearinghouseState', user }),
        info({ type: 'spotClearinghouseState', user }).catch(() => ({ balances: [] })),
        info({ type: 'openOrders', user }).catch(() => []),
      ]);
      const equity = Number(perps?.marginSummary?.accountValue ?? 0);
      const withdrawable = Number(perps?.withdrawable ?? 0);
      const positions = [];
      for (const ap of (Array.isArray(perps?.assetPositions) ? perps.assetPositions : [])) {
        const p = ap.position || ap;
        const sz = Number(p.szi ?? 0);
        if (!p.coin || sz === 0) continue;
        positions.push({
          symbol: `${p.coin}-PERP`,
          assetClass: 'crypto',
          quantity: String(sz),
          marketValue: String(Number(p.positionValue ?? 0).toFixed(2)),
          averageEntryPrice: p.entryPx != null ? String(p.entryPx) : null,
          unrealizedPl: p.unrealizedPnl != null ? String(p.unrealizedPnl) : null,
          currency: 'USD',
          source: 'Hyperliquid Perps',
          origin: 'broker_synchronized',
        });
      }
      for (const b of (Array.isArray(spot?.balances) ? spot.balances : [])) {
        const total = Number(b.total ?? 0);
        if (!b.coin || !(total > 0)) continue;
        positions.push({
          symbol: b.coin === 'USDC' ? 'USDC' : `${b.coin}-USD`,
          assetClass: 'crypto',
          quantity: String(total),
          marketValue: b.coin === 'USDC' ? String(total.toFixed(2)) : null,
          averageEntryPrice: null,
          currency: 'USD',
          source: 'Hyperliquid Spot',
          origin: 'broker_synchronized',
        });
      }
      const orders = (Array.isArray(openOrders) ? openOrders : []).map(o => ({
        id: String(o.oid), symbol: String(o.coin || ''), side: o.side === 'A' ? 'sell' : 'buy', quantity: String(o.sz ?? '0'), filledQuantity: '0', type: 'limit', limitPrice: o.limitPx ? String(o.limitPx) : null, status: 'open', updatedAt: o.timestamp ? new Date(Number(o.timestamp)).toISOString() : null,
      }));
      return {
        accountId: user,
        accountLabel: `Hyperliquid • ${user.slice(0, 6)}…${user.slice(-4)}`,
        balances: { currency: 'USD', cash: String(withdrawable.toFixed(2)), equity: String(equity.toFixed(2)), buyingPower: String(withdrawable.toFixed(2)), lastEquity: String(equity.toFixed(2)) },
        positions,
        orders,
      };
    },
    async placeOrder() { fail('BROKER_READ_ONLY', 'Hyperliquid wallet sync is read-only (we never ask for your Ethereum private key). Trade on app.hyperliquid.xyz.', 403); },
    async cancelOrder() { fail('BROKER_READ_ONLY', 'Hyperliquid wallet sync is read-only.', 403); },
  };
}

export function extractGlobalCredentials(adapter, body, env) {
  const reqStr = (k, label, max = 4096) => {
    const v = String(body[k] ?? '').trim();
    if (!v || v.length > max) fail('INVALID_CREDENTIALS', `Provide a valid ${label}.`, 400);
    return v;
  };
  const optStr = (k, max = 512) => {
    const v = String(body[k] ?? '').trim();
    return v ? v.slice(0, max) : '';
  };
  if (adapter === 'charles_schwab') {
    const accountHash = optStr('accountHash', 128);
    return { clientId: reqStr('clientId', 'Schwab App Key', 256), clientSecret: reqStr('clientSecret', 'Schwab App Secret', 256), refreshToken: reqStr('refreshToken', 'Schwab Refresh Token', 2048), ...(accountHash ? { accountHash } : {}) };
  }
  if (adapter === 'tradestation') {
    const accountId = optStr('accountId', 64);
    return { clientId: reqStr('clientId', 'TradeStation Client ID', 256), clientSecret: reqStr('clientSecret', 'TradeStation Secret', 256), refreshToken: reqStr('refreshToken', 'TradeStation Refresh Token', 2048), ...(accountId ? { accountId } : {}) };
  }
  if (adapter === 'saxo') {
    const accountKey = optStr('accountKey', 256);
    return { accessToken: reqStr('accessToken', 'Saxo OpenAPI Bearer Token', 4096), ...(accountKey ? { accountKey } : {}) };
  }
  if (adapter === 'oanda') {
    const accountId = optStr('accountId', 64);
    return { accessToken: reqStr('accessToken', 'OANDA Personal Access Token', 512), ...(accountId ? { accountId } : {}) };
  }
  if (adapter === 'ig') {
    const securityToken = optStr('securityToken', 512);
    const accountId = optStr('accountId', 64);
    return { apiKey: reqStr('apiKey', 'IG API Key', 256), cstToken: reqStr('cstToken', 'IG CST or OAuth Token', 4096), ...(securityToken ? { securityToken } : {}), ...(accountId ? { accountId } : {}) };
  }
  if (adapter === 'metaapi') {
    const region = optStr('region', 32) || 'new-york';
    return { authToken: reqStr('authToken', 'MetaApi Auth Token', 2048), accountId: reqStr('accountId', 'MetaApi Account ID', 128), region };
  }
  if (adapter === 'plaid') {
    const clientId = optStr('clientId', 128) || env?.PLAID_CLIENT_ID || '';
    const secret = optStr('secret', 256) || env?.PLAID_SECRET || '';
    if (!clientId || !secret) fail('INVALID_CREDENTIALS', 'Provide Plaid Client ID & Secret (or configure workspace Plaid keys).', 400);
    return { accessToken: reqStr('accessToken', 'Plaid Access Token', 512), clientId, secret };
  }
  if (adapter === 'questrade') {
    const accountNumber = optStr('accountNumber', 64);
    return { refreshToken: reqStr('refreshToken', 'Questrade Refresh Token', 512), ...(accountNumber ? { accountNumber } : {}) };
  }
  if (adapter === 'zerodha_kite') {
    return { apiKey: reqStr('apiKey', 'Kite API Key', 128), accessToken: reqStr('accessToken', 'Kite Access Token', 256) };
  }
  if (adapter === 'bitget' || adapter === 'kucoin') {
    return { apiKey: reqStr('apiKey', 'API Key', 256), apiSecret: reqStr('apiSecret', 'Secret Key', 256), passphrase: reqStr('passphrase', 'API Passphrase', 256) };
  }
  if (adapter === 'gateio' || adapter === 'mexc' || adapter === 'bitstamp') {
    return { apiKey: reqStr('apiKey', 'API Key', 256), apiSecret: reqStr('apiSecret', 'API Secret', 256) };
  }
  if (adapter === 'hyperliquid') {
    const walletAddress = reqStr('walletAddress', 'Hyperliquid 0x Wallet Address', 64);
    if (!/^0x[a-fA-F0-9]{40}$/.test(walletAddress)) fail('INVALID_CREDENTIALS', 'Enter a valid 42-character Ethereum/Hyperliquid address (0x...).', 400);
    return { walletAddress };
  }
  return null;
}

export function createGlobalAdapter(adapter, creds, mode, fetcher, clock, env) {
  if (adapter === 'charles_schwab') return createCharlesSchwabAdapter(creds, fetcher);
  if (adapter === 'tradestation') return createTradeStationAdapter(creds, mode, fetcher);
  if (adapter === 'saxo') return createSaxoAdapter(creds, mode, fetcher);
  if (adapter === 'oanda') return createOandaAdapter(creds, mode, fetcher);
  if (adapter === 'ig') return createIgAdapter(creds, mode, fetcher);
  if (adapter === 'metaapi') return createMetaApiAdapter(creds, mode, fetcher);
  if (adapter === 'plaid') return createPlaidAdapter(creds, mode, env, fetcher);
  if (adapter === 'questrade') return createQuestradeAdapter(creds, fetcher);
  if (adapter === 'zerodha_kite') return createZerodhaKiteAdapter(creds, fetcher);
  if (adapter === 'bitget') return createBitgetAdapter(creds, fetcher, clock);
  if (adapter === 'kucoin') return createKucoinAdapter(creds, fetcher, clock);
  if (adapter === 'gateio') return createGateIoAdapter(creds, fetcher, clock);
  if (adapter === 'mexc') return createMexcAdapter(creds, fetcher, clock);
  if (adapter === 'bitstamp') return createBitstampAdapter(creds, fetcher, clock);
  if (adapter === 'hyperliquid') return createHyperliquidAdapter(creds, fetcher);
  return null;
}
