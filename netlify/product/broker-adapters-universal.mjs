// Universal Multi-Asset, Futures, Prop, Wealth-Aggregator, Nordic/APAC & Custom-Bridge Broker Adapters.
// Adds 20 real official APIs & bridges (brings Nortivo Terminal Pro total to 62 server-side adapters):
//   Live Multi-Asset / Futures / Prop / APAC / Custom:
//     - Interactive Brokers (Live Web API / Client Portal REST — 150+ global stock/options/futures exchanges)
//     - Tradovate (CME Futures / NinjaTrader / Apex / Bulenox — Demo & Live)
//     - TopstepX / ProjectX Gateway (Prop Futures: Topstep, MyFundedFutures, Tradeify)
//     - DXtrade (Multi-Asset & Prop Firms: FTMO DXtrade, FundedNext, Funding Pips, OANDA Prop)
//     - Korea Investment & Securities (KIS OpenAPI — US NASDAQ/NYSE + Korea KOSPI/KOSDAQ, Paper & Live)
//     - Kalshi (US CFTC-Regulated Prediction Markets — RSA-PSS SHA-256, Demo & Live)
//     - Nortivo Universal Broker Bridge (Our Own Open HMAC-SHA256 Protocol — connect literally ANY broker/TWS/OpenD/EMS!)
//   Global Stock & Bank Aggregators (22,000+ Institutions):
//     - Envestnet | Yodlee (17,000+ Global Banks & Stock Brokerages — Sandbox & Live)
//     - Flanks Wealth API (400+ European Private Banks & Stock Brokers: UBS, Julius Baer, Santander, BNP, Fineco, Swissquote)
//     - Salt Edge Open Finance v6 (5,000+ EU, UK & Nordic Banks & Brokers: DNB, Nordea, SEB, Swedbank, Revolut, ING, Comdirect)
//     - Vezgo Universal API (300+ Stock Brokers, Crypto Exchanges & Wallets)
//     - Wealthica (100+ Canadian & US Stock Brokers: TD Direct, RBC Direct, BMO, Scotia iTRADE, CIBC, National Bank)
//   Global & Nordic Crypto / Derivatives / On-Chain:
//     - Deribit (Options & Futures — Testnet & Live)
//     - Crypto.com Exchange v1 (US & Global)
//     - Bitfinex v2 (Global)
//     - Bitvavo v2 (Europe / NL #1 Exchange)
//     - Firi v2 (Norway's #1 Regulated Crypto Exchange)
//     - Upbit (Korea's #1 Exchange)
//     - dYdX v4 (On-Chain Perpetuals — Zero Private Key)
//     - Polymarket (On-Chain Prediction Markets — Zero Private Key)
import crypto from 'node:crypto';
import { fail } from '../terminal/security.mjs';
import { readJsonResponse } from './providers-core.mjs';

function cleanUniSym(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9.:/_-]{0,39}$/.test(s)) {
    fail('INVALID_SYMBOL', 'Enter a valid ticker, contract, or pair (e.g. AAPL, NVDA, NQM5, BTC-USD).', 400);
  }
  return s;
}

export function assertSafeHttpsBase(rawUrl, label = 'Gateway URL') {
  let u;
  try {
    u = new URL(String(rawUrl || '').trim());
  } catch {
    fail('INVALID_CREDENTIALS', `Provide a valid HTTPS ${label}.`, 400);
  }
  if (u.protocol !== 'https:') fail('INVALID_CREDENTIALS', `${label} must use HTTPS.`, 400);
  if (u.username || u.password) fail('INVALID_CREDENTIALS', `${label} must not embed credentials in the URL.`, 400);
  const h = u.hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h === 'metadata.google.internal' ||
    h === '0.0.0.0' ||
    h === '[::1]' ||
    h.startsWith('127.') ||
    h.startsWith('10.') ||
    h.startsWith('192.168.') ||
    h.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(h) ||
    /^\[?(fc|fd|fe80)/i.test(h)
  ) {
    fail('INVALID_CREDENTIALS', `${label} must point to a public HTTPS endpoint (private/local IPs are blocked for security).`, 400);
  }
  return `${u.origin}${u.pathname}`.replace(/\/+$/, '');
}

// ---- Exported Cryptographic Signers (Unit-Tested) ----
export function signNortivoBridgeRequest({ timestamp, method, path, body = '', sharedSecret }) {
  return crypto.createHmac('sha256', String(sharedSecret)).update(`${timestamp}.${method.toUpperCase()}.${path}.${body}`, 'utf8').digest('hex');
}

export function signKalshiRsaPss({ timestampMs, method, path, privateKeyPem }) {
  const pem = String(privateKeyPem || '').trim().replace(/\\n/g, '\n');
  let keyObj;
  try {
    keyObj = crypto.createPrivateKey({ key: pem, format: 'pem' });
  } catch {
    fail('INVALID_PRIVATE_KEY', 'Paste a valid Kalshi RSA private key in PEM format.', 400);
  }
  const cleanPath = String(path || '').split('?')[0];
  const msg = `${timestampMs}${method.toUpperCase()}${cleanPath}`;
  return crypto.sign('sha256', Buffer.from(msg, 'utf8'), {
    key: keyObj,
    padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
    saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
  }).toString('base64');
}

export function signBitvavoRequest({ timestamp, method, path, body = '', apiSecret }) {
  return crypto.createHmac('sha256', String(apiSecret)).update(`${timestamp}${method.toUpperCase()}${path}${body}`, 'utf8').digest('hex');
}

export function signFiriRequest({ timestamp, validity = '2000', apiSecret }) {
  const payload = JSON.stringify({ timestamp: String(timestamp), validity: String(validity) });
  return crypto.createHmac('sha256', String(apiSecret)).update(payload, 'utf8').digest('hex');
}

export function signCryptoComRequest({ method, id, apiKey, params = {}, nonce, apiSecret }) {
  const paramStr = Object.keys(params).sort().map(k => `${k}${params[k]}`).join('');
  const sigPayload = `${method}${id}${apiKey}${paramStr}${nonce}`;
  return crypto.createHmac('sha256', String(apiSecret)).update(sigPayload, 'utf8').digest('hex');
}

export function signBitfinexRequest({ apiPath, nonce, body = '', apiSecret }) {
  return crypto.createHmac('sha384', String(apiSecret)).update(`/api/${apiPath}${nonce}${body}`, 'utf8').digest('hex');
}

export function signUpbitJwt({ accessKey, secretKey, query = '' }) {
  const b64u = x => Buffer.from(x).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  const header = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadObj = { access_key: accessKey, nonce: crypto.randomUUID() };
  if (query) {
    payloadObj.query_hash = crypto.createHash('sha512').update(query, 'utf8').digest('hex');
    payloadObj.query_hash_alg = 'SHA512';
  }
  const payload = b64u(JSON.stringify(payloadObj));
  const sig = crypto.createHmac('sha256', String(secretKey)).update(`${header}.${payload}`, 'utf8').digest('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${header}.${payload}.${sig}`;
}

export const UNIVERSAL_BROKERS = Object.freeze([
  {
    id: 'ibkr_web',
    name: 'Interactive Brokers (Live Web API)',
    badge: 'IBLP',
    category: 'stocks',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'options', 'futures', 'bonds', 'fx'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'US / Oslo Børs / Europe / Global (150+ Exchanges)',
    manageUrl: 'https://www.interactivebrokers.com/campus/ibkr-api-page/cpapi-v1/',
    fields: [
      { name: 'accessToken', label: 'IBKR OAuth Bearer / Gateway Token', secret: true, placeholder: 'Bearer token from IBKR Web API or secured gateway' },
      { name: 'gatewayUrl', label: 'Web API Base URL (optional · default https://api.ibkr.com/v1/api)', secret: false, optional: true, placeholder: 'https://api.ibkr.com/v1/api or your HTTPS Client Portal proxy' },
      { name: 'accountId', label: 'IBKR Account ID (optional · auto-detected)', secret: false, optional: true, placeholder: 'e.g. U1234567 or DU1234567 (Paper)' },
    ],
    guide: 'Full live & paper Buy/Sell/Limit/Stop trading across 150+ stock exchanges (NYSE, NASDAQ, Oslo Børs, LSE, Xetra, Tokyo, HK, ASX) via IBKR Web API (api.ibkr.com/v1/api) or your own HTTPS Client Portal Gateway.',
  },
  {
    id: 'nortivo_bridge',
    name: 'Nortivo Universal Broker Bridge (Connect ANY Broker)',
    badge: 'NTV',
    category: 'universal',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'options', 'futures', 'fx', 'crypto'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'Any Broker on Earth (Custom HTTPS + HMAC-SHA256)',
    manageUrl: null,
    fields: [
      { name: 'bridgeUrl', label: 'Your Bridge Base URL (HTTPS)', secret: false, placeholder: 'https://my-bridge.workers.dev' },
      { name: 'sharedSecret', label: 'Shared Signing Secret (HMAC-SHA256)', secret: true, placeholder: 'Click Generate Secret or paste your own' },
      { name: 'brokerLabel', label: 'Account Display Name (optional)', secret: false, optional: true, placeholder: 'e.g. Nordnet, IBKR TWS, NinjaTrader' },
    ],
    guide: 'Connect literally any broker on earth in 3 steps: generate a secret below, paste our 1-file Bridge Starter into a free Cloudflare Worker or Node server, then click Test Connection.',
  },
  {
    id: 'yodlee',
    name: 'Yodlee Wealth (17,000+ Global Banks & Brokers)',
    badge: 'YDL',
    category: 'universal',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'bonds', 'mutual_funds'],
    modes: ['paper', 'live'],
    canTrade: false,
    orderTypes: [],
    region: 'US / UK / Europe / Australia / Canada / India (17,000+)',
    manageUrl: 'https://developer.yodlee.com/',
    fields: [
      { name: 'accessToken', label: 'Yodlee User Bearer Token', secret: true, placeholder: 'Bearer access token from Yodlee FastLink / Auth' },
    ],
    guide: 'Sync live stock, ETF, mutual fund & bond holdings across 17,000+ global brokerages and banks (US, UK, EU, Canada, Australia, India) using Envestnet | Yodlee API v1.1 (Paper uses Yodlee Sandbox).',
  },
  {
    id: 'flanks',
    name: 'Flanks Wealth (400+ EU Private Banks & Brokers)',
    badge: 'FLK',
    category: 'universal',
    usSupported: false,
    assetClasses: ['stocks', 'etfs', 'bonds', 'funds'],
    modes: ['live'],
    canTrade: false,
    orderTypes: [],
    region: 'Europe & Switzerland (400+ Private Banks & Brokers)',
    manageUrl: 'https://www.flanks.io/',
    fields: [
      { name: 'accessToken', label: 'Flanks OAuth2 Access Token', secret: true, placeholder: 'Bearer token from api.flanks.io' },
      { name: 'portfolioId', label: 'Portfolio / Credentials Token (optional)', secret: false, optional: true, placeholder: 'Leave blank to sync all linked portfolios' },
    ],
    guide: 'Connect European private banks & wealth brokers — UBS, Julius Baer, Pictet, Lombard Odier, Santander, BBVA, BNP Paribas, Société Générale, Fineco, Mediolanum, Swissquote, MyInvestor, Renta 4 & 400+ institutions.',
  },
  {
    id: 'saltedge',
    name: 'Salt Edge Open Finance (5,000+ EU & Nordic Banks)',
    badge: 'SE',
    category: 'universal',
    usSupported: false,
    assetClasses: ['stocks', 'etfs', 'funds', 'cash'],
    modes: ['live'],
    canTrade: false,
    orderTypes: [],
    region: 'Norway / Nordics / Europe / UK (5,000+ Institutions)',
    manageUrl: 'https://www.saltedge.com/',
    fields: [
      { name: 'appId', label: 'Salt Edge App-id', secret: false, placeholder: 'App-id from Salt Edge Dashboard' },
      { name: 'secret', label: 'Salt Edge Secret', secret: true, placeholder: 'Secret from Salt Edge Dashboard' },
      { name: 'connectionId', label: 'Connection ID', secret: false, placeholder: 'Authorized Salt Edge connection_id' },
    ],
    guide: 'European PSD2 & Open Finance connectivity across 5,000+ Nordic, UK & European banks and investment accounts — including DNB, Nordea, SEB, Swedbank, Handelsbanken, Danske Bank, SpareBank 1, Revolut, ING & Comdirect.',
  },
  {
    id: 'vezgo',
    name: 'Vezgo Universal (300+ Brokers, Exchanges & Wallets)',
    badge: 'VZG',
    category: 'universal',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'crypto'],
    modes: ['live'],
    canTrade: false,
    orderTypes: [],
    region: 'US / Canada / Europe / Global (300+ Connectors)',
    manageUrl: 'https://vezgo.com/',
    fields: [
      { name: 'accessToken', label: 'Vezgo User JWT Token', secret: true, placeholder: 'Bearer token from api.vezgo.com/v1/auth/token' },
    ],
    guide: 'Aggregate live stock, ETF, crypto exchange & Web3 wallet holdings across 300+ platforms via Vezgo API v1.',
  },
  {
    id: 'wealthica',
    name: 'Wealthica (100+ Canada & US Stock Brokers)',
    badge: 'WLT',
    category: 'universal',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'mutual_funds'],
    modes: ['live'],
    canTrade: false,
    orderTypes: [],
    region: 'Canada & US (TD Direct · RBC · BMO · Scotia · CIBC)',
    manageUrl: 'https://wealthica.com/',
    fields: [
      { name: 'accessToken', label: 'Wealthica Bearer Token', secret: true, placeholder: 'OAuth Bearer token from Wealthica API' },
    ],
    guide: 'Connect TD Direct Investing, RBC Direct Investing, BMO InvestorLine, Scotia iTRADE, CIBC Investor’s Edge, National Bank Direct Brokerage, Desjardins, Wealthsimple, Questrade & 100+ North American brokers.',
  },
  {
    id: 'kis',
    name: 'Korea Investment & Securities (US & Korea Stocks)',
    badge: 'KIS',
    category: 'stocks',
    usSupported: false,
    assetClasses: ['stocks', 'etfs'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit'],
    region: 'US Stocks (NASDAQ/NYSE) & Korea (KOSPI/KOSDAQ)',
    manageUrl: 'https://apiportal.koreainvestment.com/',
    fields: [
      { name: 'appKey', label: 'KIS App Key', secret: false, placeholder: 'APP_KEY from KIS Developers' },
      { name: 'appSecret', label: 'KIS App Secret', secret: true, placeholder: 'APP_SECRET from KIS Developers' },
      { name: 'accountNo', label: 'Account Number (8-digit CANO)', secret: false, placeholder: 'e.g. 50123456' },
      { name: 'productCode', label: 'Account Product Code (optional · default 01)', secret: false, optional: true, placeholder: '01' },
    ],
    guide: 'Official Korea Investment & Securities OpenAPI (Paper VTS & Live) for trading US stocks (NASDAQ/NYSE/AMEX) and Korean equities.',
  },
  {
    id: 'tradovate',
    name: 'Tradovate / NinjaTrader (CME Futures)',
    badge: 'TDV',
    category: 'fx',
    usSupported: true,
    assetClasses: ['futures', 'indices', 'commodities'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'US & Global (CME · E-mini · Micro Futures · Apex · Bulenox)',
    manageUrl: 'https://trader.tradovate.com/',
    fields: [
      { name: 'accessToken', label: 'Tradovate API Access Token', secret: true, placeholder: 'Bearer accessToken from Tradovate API' },
      { name: 'accountId', label: 'Account ID (optional · auto-detected)', secret: false, optional: true, placeholder: 'Numeric account ID' },
    ],
    guide: 'Trade CME Futures (ES, NQ, MES, MNQ, GC, CL) on Demo (Paper) or Live Tradovate, NinjaTrader, Apex Trader Funding & Bulenox accounts.',
  },
  {
    id: 'topstepx',
    name: 'TopstepX / ProjectX (Prop Futures API)',
    badge: 'TSX',
    category: 'fx',
    usSupported: true,
    assetClasses: ['futures', 'indices', 'commodities'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop'],
    region: 'US & Global (Topstep · MyFundedFutures · Tradeify)',
    manageUrl: 'https://www.topstepx.com/',
    fields: [
      { name: 'jwtToken', label: 'ProjectX / TopstepX JWT Token', secret: true, placeholder: 'Bearer JWT from /api/Auth/loginKey' },
      { name: 'accountId', label: 'Account ID (optional · auto-detected)', secret: false, optional: true, placeholder: 'Numeric ProjectX accountId' },
    ],
    guide: 'Official ProjectX Gateway API (api.topstepx.com) for TopstepX, MyFundedFutures, Tradeify & TickTickTrader prop futures accounts.',
  },
  {
    id: 'dxtrade',
    name: 'DXtrade (FTMO · FundedNext · Funding Pips)',
    badge: 'DXT',
    category: 'fx',
    usSupported: true,
    assetClasses: ['stocks', 'fx', 'indices', 'commodities'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop'],
    region: 'US & Global (DXtrade Multi-Asset & Prop Brokers)',
    manageUrl: 'https://dx.trade/',
    fields: [
      { name: 'apiBaseUrl', label: 'Broker DXtrade REST Base URL (HTTPS)', secret: false, placeholder: 'https://trade.yourbroker.com/dxsca-web' },
      { name: 'sessionToken', label: 'DXtrade Session Token (DXAPI)', secret: true, placeholder: 'Session token returned by /login' },
      { name: 'accountCode', label: 'Account Code (optional · auto-detected)', secret: false, optional: true, placeholder: 'e.g. default:12345' },
    ],
    guide: 'Connect any DXtrade broker or prop firm (FTMO DXtrade, FundedNext, Funding Pips, Gooey, OANDA Prop) over HTTPS for live holdings & Market/Limit/Stop orders.',
  },
  {
    id: 'kalshi',
    name: 'Kalshi (US Regulated Event Markets)',
    badge: 'KAL',
    category: 'stocks',
    usSupported: true,
    assetClasses: ['events', 'macro'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['limit'],
    region: 'US (CFTC-Regulated · Fed · CPI · Earnings · Macro)',
    manageUrl: 'https://kalshi.com/account/profile',
    fields: [
      { name: 'apiKeyId', label: 'Kalshi API Key ID (UUID)', secret: false, placeholder: 'API Key UUID from Kalshi Settings' },
      { name: 'privateKeyPem', label: 'RSA Private Key (PEM)', secret: true, multiline: true, placeholder: '-----BEGIN RSA PRIVATE KEY----- ...' },
    ],
    guide: 'US CFTC-regulated prediction markets (Fed rate cuts, CPI, GDP, S&P closes, earnings). Signed with RSA-PSS SHA-256 (Demo Paper & Live).',
  },
  {
    id: 'deribit',
    name: 'Deribit (Crypto Options & Futures)',
    badge: 'DBT',
    category: 'crypto',
    usSupported: false,
    assetClasses: ['crypto', 'options', 'futures'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit'],
    region: 'Global / Europe (Testnet Paper & Live)',
    manageUrl: 'https://www.deribit.com/account/BTC/API',
    fields: [
      { name: 'clientId', label: 'Deribit Client ID', secret: false, placeholder: 'API Client ID (Testnet or Live)' },
      { name: 'clientSecret', label: 'Deribit Client Secret', secret: true, placeholder: 'API Client Secret' },
    ],
    guide: 'World’s #1 crypto options & futures exchange. Choose Paper for test.deribit.com or Live for www.deribit.com.',
  },
  {
    id: 'crypto_com',
    name: 'Crypto.com Exchange',
    badge: 'CDC',
    category: 'crypto',
    usSupported: true,
    assetClasses: ['crypto'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit'],
    region: 'US / Europe / Norway / Global',
    manageUrl: 'https://crypto.com/exchange/user/settings/api-management',
    fields: [
      { name: 'apiKey', label: 'Crypto.com API Key', secret: false, placeholder: 'API Key from Exchange API Management' },
      { name: 'apiSecret', label: 'Crypto.com Secret Key', secret: true, placeholder: 'HMAC-SHA256 Secret Key' },
    ],
    guide: 'Official Crypto.com Exchange API v1 (Read + Trade, keep Withdrawals disabled). Available in US, EU, Norway & Global.',
  },
  {
    id: 'bitfinex',
    name: 'Bitfinex',
    badge: 'BFX',
    category: 'crypto',
    usSupported: false,
    assetClasses: ['crypto'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop'],
    region: 'Global / Europe (Non-US)',
    manageUrl: 'https://setting.bitfinex.com/api',
    fields: [
      { name: 'apiKey', label: 'Bitfinex API Key', secret: false, placeholder: 'API Key from Bitfinex Settings' },
      { name: 'apiSecret', label: 'Bitfinex API Secret', secret: true, placeholder: 'HMAC-SHA384 Secret' },
    ],
    guide: 'Official Bitfinex REST v2 API (Wallets Read + Orders Write, disable Withdrawals).',
  },
  {
    id: 'bitvavo',
    name: 'Bitvavo (Europe #1 EUR Exchange)',
    badge: 'BVV',
    category: 'crypto',
    usSupported: false,
    assetClasses: ['crypto'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit'],
    region: 'Europe / Netherlands / EEA',
    manageUrl: 'https://account.bitvavo.com/user/api',
    fields: [
      { name: 'apiKey', label: 'Bitvavo API Key', secret: false, placeholder: 'API Key from Bitvavo' },
      { name: 'apiSecret', label: 'Bitvavo API Secret', secret: true, placeholder: 'HMAC-SHA256 Secret' },
    ],
    guide: 'Europe’s largest EUR spot exchange (MiCA-compliant). Create an API key with View + Trade permissions (disable Withdraw).',
  },
  {
    id: 'firi',
    name: 'Firi (Norway Regulated Exchange)',
    badge: 'FIRI',
    category: 'crypto',
    usSupported: false,
    assetClasses: ['crypto'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit'],
    region: 'Norway / Denmark / Nordics (NOK & EUR)',
    manageUrl: 'https://platform.firi.com/settings/api',
    fields: [
      { name: 'apiKey', label: 'Firi Access Key', secret: false, placeholder: 'firi-access-key from Settings → API' },
      { name: 'clientId', label: 'Firi Client ID', secret: false, placeholder: 'firi-user-clientid' },
      { name: 'apiSecret', label: 'Firi API Secret', secret: true, placeholder: 'HMAC-SHA256 Secret' },
    ],
    guide: 'Norway’s #1 Finanstilsynet-registered crypto exchange (NOK & EUR pairs). Enable Read + Trade only (keep Withdraw disabled).',
  },
  {
    id: 'upbit',
    name: 'Upbit (Korea #1 Exchange)',
    badge: 'UPB',
    category: 'crypto',
    usSupported: false,
    assetClasses: ['crypto'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit'],
    region: 'South Korea / APAC (KRW / BTC / USDT)',
    manageUrl: 'https://upbit.com/mypage/open_api_management',
    fields: [
      { name: 'accessKey', label: 'Upbit Access Key', secret: false, placeholder: 'Open API Access Key' },
      { name: 'secretKey', label: 'Upbit Secret Key', secret: true, placeholder: 'Open API Secret Key' },
    ],
    guide: 'Official Upbit Open API v1 (HS256 JWT + SHA-512 query signing) for balances and KRW/USDT/BTC spot orders.',
  },
  {
    id: 'dydx',
    name: 'dYdX v4 (On-Chain Perpetuals)',
    badge: 'DYDX',
    category: 'crypto',
    usSupported: false,
    assetClasses: ['crypto', 'futures'],
    modes: ['live'],
    canTrade: false,
    orderTypes: [],
    region: 'Global On-Chain (Zero Private Key)',
    manageUrl: 'https://trade.dydx.exchange/',
    fields: [
      { name: 'walletAddress', label: 'dYdX Chain Address (dydx1...)', secret: false, placeholder: 'dydx1... public address (read-only, no seed phrase!)' },
    ],
    guide: 'Paste your public dydx1... address — zero private key ever requested! Syncs live dYdX v4 perpetual positions, equity, margin & open orders.',
  },
  {
    id: 'polymarket',
    name: 'Polymarket (On-Chain Predictions)',
    badge: 'POLY',
    category: 'crypto',
    usSupported: false,
    assetClasses: ['events', 'crypto'],
    modes: ['live'],
    canTrade: false,
    orderTypes: [],
    region: 'Global On-Chain (Zero Private Key)',
    manageUrl: 'https://polymarket.com/',
    fields: [
      { name: 'walletAddress', label: 'Polymarket Proxy / 0x Wallet Address', secret: false, placeholder: '0x... public Polygon address (read-only!)' },
    ],
    guide: 'Paste your public 0x Polymarket address — zero private key requested! Syncs live open prediction market positions, share counts & P&L.',
  },
]);

// ---- 1. Interactive Brokers Live Web API ----
function createIbkrWebAdapter(creds, mode, fetcher) {
  const base = creds.gatewayUrl ? assertSafeHttpsBase(creds.gatewayUrl, 'IBKR Web API URL') : 'https://api.ibkr.com/v1/api';
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    let res;
    try {
      res = await fetcher(`${base}${path}`, {
        method,
        headers: { Authorization: `Bearer ${creds.accessToken}`, Accept: 'application/json', ...(bodyObj ? { 'Content-Type': 'application/json' } : {}) },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Interactive Brokers Web API did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Interactive Brokers Web API rejected the session/OAuth token.', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.error || j?.message || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `IBKR rejected the order: ${String(detail).slice(0, 140)}` : 'IBKR rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `IBKR Web API returned HTTP ${res.status}.`, 503);
    return readJsonResponse(res, 2_000_000);
  }
  async function resolveAccountId() {
    if (creds.accountId) return creds.accountId;
    const accts = await call('/portfolio/accounts');
    const first = (Array.isArray(accts) ? accts : [])[0];
    const id = first?.accountId || first?.id;
    if (!id) fail('BROKER_ACCOUNT_INELIGIBLE', 'No IBKR trading account was found.', 403);
    return String(id);
  }
  return {
    async sync() {
      const aid = await resolveAccountId();
      const [sum, posList, ordRes] = await Promise.all([
        call(`/portfolio/${encodeURIComponent(aid)}/summary`),
        call(`/portfolio/${encodeURIComponent(aid)}/positions/0`).catch(() => []),
        call('/iserver/account/orders').catch(() => ({ orders: [] })),
      ]);
      const ccy = sum?.netliquidation?.currency || sum?.totalcashvalue?.currency || 'USD';
      const positions = (Array.isArray(posList) ? posList : []).map(p => ({
        symbol: String(p.contractDesc || p.ticker || p.conid || ''),
        brokerSymbol: p.conid ? String(p.conid) : String(p.contractDesc || ''),
        assetClass: String(p.assetClass || 'STK').toLowerCase(),
        quantity: String(p.position ?? '0'),
        marketValue: String(p.mktValue ?? '0'),
        averageEntryPrice: p.avgCost != null ? String(p.avgCost) : null,
        currentPrice: p.mktPrice != null ? String(p.mktPrice) : null,
        unrealizedPl: p.unrealizedPnl != null ? String(p.unrealizedPnl) : null,
        currency: p.currency || ccy,
        source: `IBKR ${mode}`,
        origin: 'broker_synchronized',
      }));
      const orders = (Array.isArray(ordRes?.orders) ? ordRes.orders : []).filter(o => !/Filled|Cancelled|Inactive/i.test(String(o.status || ''))).map(o => ({
        id: String(o.orderId),
        symbol: String(o.ticker || o.orderDesc || ''),
        side: String(o.side || 'BUY').toLowerCase(),
        quantity: String(o.remainingQuantity ?? o.totalSize ?? '0'),
        filledQuantity: String(o.filledQuantity ?? '0'),
        type: String(o.orderType || 'LMT').toLowerCase(),
        limitPrice: o.price ? String(o.price) : null,
        status: String(o.status || 'submitted').toLowerCase(),
        updatedAt: o.lastExecutionTime || null,
      }));
      return {
        accountId: aid,
        accountLabel: `IBKR Web API (${mode === 'live' ? 'Live' : 'Paper'}) • ${aid}`,
        balances: {
          currency: ccy,
          cash: String(sum?.totalcashvalue?.amount ?? '0'),
          equity: String(sum?.netliquidation?.amount ?? '0'),
          buyingPower: String(sum?.buyingpower?.amount ?? sum?.totalcashvalue?.amount ?? '0'),
          lastEquity: String(sum?.netliquidation?.amount ?? '0'),
        },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      const aid = await resolveAccountId();
      let conid = /^\d+$/.test(String(order.symbol)) ? Number(order.symbol) : null;
      const sym = cleanUniSym(order.symbol);
      if (!conid) {
        const search = await call('/iserver/secdef/search', { method: 'POST', bodyObj: { symbol: sym, name: false, secType: 'STK' } });
        const hit = (Array.isArray(search) ? search : [])[0];
        if (!hit?.conid) fail('INVALID_SYMBOL', `IBKR could not resolve contract ID for "${sym}".`, 400);
        conid = Number(hit.conid);
      }
      const typeMap = { market: 'MKT', limit: 'LMT', stop: 'STP', stop_limit: 'STP_LIMIT' };
      let res = await call(`/iserver/account/${encodeURIComponent(aid)}/orders`, {
        method: 'POST',
        bodyObj: {
          orders: [{
            conid,
            orderType: typeMap[order.type] || 'MKT',
            side: order.side.toUpperCase(),
            quantity: Number(order.quantity),
            tif: String(order.timeInForce || 'day').toUpperCase() === 'GTC' ? 'GTC' : 'DAY',
            ...(order.limitPrice ? { price: Number(order.limitPrice) } : {}),
            ...(order.stopPrice ? { auxPrice: Number(order.stopPrice) } : {}),
          }],
        },
      });
      let first = Array.isArray(res) ? res[0] : res;
      if (first?.id && !first?.order_id) {
        const confirmed = await call(`/iserver/reply/${encodeURIComponent(first.id)}`, { method: 'POST', bodyObj: { confirmed: true } });
        first = Array.isArray(confirmed) ? confirmed[0] : confirmed;
      }
      return { brokerOrderId: String(first?.order_id || first?.orderId || order.clientOrderId), status: String(first?.order_status || 'submitted').toLowerCase(), symbol: sym, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      const aid = await resolveAccountId();
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid IBKR order ID.', 400);
      await call(`/iserver/account/${encodeURIComponent(aid)}/order/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId: String(brokerOrderId) };
    },
  };
}

// ---- 2. Nortivo Universal Broker Bridge (Our Own Open HMAC-SHA256 Protocol — Connect ANY Broker!) ----
function createNortivoBridgeAdapter(creds, mode, fetcher, clock) {
  const base = assertSafeHttpsBase(creds.bridgeUrl, 'Nortivo Bridge URL').replace(/\/sync$/i, '');
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    const timestamp = String(Math.floor(clock() / 1000));
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
    const sig = signNortivoBridgeRequest({ timestamp, method, path, body: bodyStr, sharedSecret: creds.sharedSecret });
    let res;
    try {
      res = await fetcher(`${base}${path}`, {
        method,
        headers: {
          'X-Nortivo-Protocol': '1',
          'X-Nortivo-Mode': mode,
          'X-Nortivo-Timestamp': timestamp,
          'X-Nortivo-Signature': sig,
          Accept: 'application/json',
          ...(bodyStr ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(bodyStr ? { body: bodyStr } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', `Could not reach ${base}${path} within 12s. Confirm the bridge is running and publicly accessible over HTTPS.`, 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Your bridge rejected the HMAC signature (HTTP 401/403). Make sure both sides use the exact same Shared Signing Secret.', 403);
    if (res.status === 404) fail('BROKER_UNAVAILABLE', `Your bridge returned HTTP 404 on ${path}. Check that your Base URL is the root domain (without /sync) and implements GET /sync.`, 503);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.error || j?.message || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `Bridge rejected order: ${String(detail).slice(0, 140)}` : 'Bridge rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Your Nortivo Bridge returned HTTP ${res.status} on ${path}.`, 503);
    return readJsonResponse(res, 2_000_000);
  }
  return {
    async sync() {
      const data = await call('/sync');
      const label = creds.brokerLabel || data?.accountLabel || data?.broker || 'Nortivo Bridge';
      const ccy = data?.balances?.currency || 'USD';
      return {
        accountId: String(data?.accountId || `bridge-${crypto.createHash('sha256').update(base).digest('hex').slice(0, 8)}`),
        accountLabel: `${label} (${mode === 'live' ? 'Live' : 'Paper'})`,
        balances: {
          currency: ccy,
          cash: String(data?.balances?.cash ?? '0'),
          equity: String(data?.balances?.equity ?? data?.balances?.cash ?? '0'),
          buyingPower: String(data?.balances?.buyingPower ?? data?.balances?.cash ?? '0'),
          lastEquity: String(data?.balances?.equity ?? '0'),
        },
        positions: (Array.isArray(data?.positions) ? data.positions : []).map(p => ({
          symbol: String(p.symbol || ''),
          assetClass: String(p.assetClass || 'equity'),
          quantity: String(p.quantity ?? '0'),
          marketValue: p.marketValue != null ? String(p.marketValue) : '0',
          averageEntryPrice: p.averageEntryPrice != null ? String(p.averageEntryPrice) : null,
          currentPrice: p.currentPrice != null ? String(p.currentPrice) : null,
          unrealizedPl: p.unrealizedPl != null ? String(p.unrealizedPl) : null,
          currency: p.currency || ccy,
          source: label,
          origin: 'broker_synchronized',
        })),
        orders: (Array.isArray(data?.orders) ? data.orders : []).map(o => ({
          id: String(o.id),
          symbol: String(o.symbol || ''),
          side: String(o.side || 'buy').toLowerCase(),
          quantity: String(o.quantity ?? '0'),
          filledQuantity: String(o.filledQuantity ?? '0'),
          type: String(o.type || 'market').toLowerCase(),
          limitPrice: o.limitPrice ?? null,
          stopPrice: o.stopPrice ?? null,
          status: String(o.status || 'open').toLowerCase(),
          updatedAt: o.updatedAt || null,
        })),
      };
    },
    async placeOrder(order) {
      const symbol = cleanUniSym(order.symbol);
      const res = await call('/order', {
        method: 'POST',
        bodyObj: { symbol, side: order.side, type: order.type, quantity: order.quantity, limitPrice: order.limitPrice, stopPrice: order.stopPrice, timeInForce: order.timeInForce, clientOrderId: order.clientOrderId },
      });
      return { brokerOrderId: String(res?.brokerOrderId || res?.id || order.clientOrderId), status: String(res?.status || 'accepted').toLowerCase(), symbol, side: order.side, quantity: String(order.quantity), filledQuantity: String(res?.filledQuantity ?? '0'), averageFillPrice: res?.averageFillPrice ?? null };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^[A-Za-z0-9_.:-]{1,80}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid bridge order ID.', 400);
      await call(`/order/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId: String(brokerOrderId) };
    },
  };
}

// ---- 3-7. Global Wealth Aggregators: Yodlee, Flanks, Salt Edge, Vezgo, Wealthica ----
function createYodleeAdapter(creds, mode, fetcher) {
  const base = mode === 'live' ? 'https://production.api.yodlee.com/ysl' : 'https://sandbox.api.yodlee.com/ysl';
  async function getJson(path) {
    let res;
    try {
      res = await fetcher(`${base}${path}`, { headers: { Authorization: `Bearer ${creds.accessToken}`, 'Api-Version': '1.1', Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(12000) });
    } catch { fail('BROKER_UNAVAILABLE', 'Yodlee API did not respond in time.', 503); }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Yodlee rejected the user access token.', 403);
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Yodlee returned HTTP ${res.status}.`, 503);
    return readJsonResponse(res, 2_000_000);
  }
  return {
    async sync() {
      const [acctRes, holdRes] = await Promise.all([getJson('/accounts?accountType=INVESTMENT'), getJson('/holdings')]);
      const accounts = Array.isArray(acctRes?.account) ? acctRes.account : [];
      const first = accounts[0] || {};
      const ccy = first.balance?.currency || 'USD';
      const totalEq = accounts.reduce((s, a) => s + Number(a.balance?.amount ?? 0), 0);
      const totalCash = accounts.reduce((s, a) => s + Number(a.cash?.amount ?? 0), 0);
      const positions = (Array.isArray(holdRes?.holding) ? holdRes.holding : []).filter(h => Number(h.quantity ?? 0) > 0).map(h => ({
        symbol: String(h.symbol || h.cusipNumber || h.isin || h.description || '').slice(0, 18),
        name: h.description || null,
        isin: h.isin || null,
        assetClass: String(h.holdingType || 'stock').toLowerCase(),
        quantity: String(h.quantity),
        marketValue: String(Number(h.value?.amount ?? 0).toFixed(2)),
        averageEntryPrice: h.costBasis?.amount && h.quantity ? String((Number(h.costBasis.amount) / Number(h.quantity)).toFixed(4)) : null,
        currentPrice: h.price?.amount != null ? String(h.price.amount) : null,
        currency: h.value?.currency || ccy,
        source: first.providerName || 'Yodlee',
        origin: 'broker_synchronized',
      }));
      return { accountId: String(first.id || `yodlee-${mode}`), accountLabel: `${first.providerName || 'Yodlee Wealth'} (${mode === 'live' ? 'Live' : 'Sandbox'})`, balances: { currency: ccy, cash: String(totalCash.toFixed(2)), equity: String(totalEq.toFixed(2)), buyingPower: String(totalCash.toFixed(2)), lastEquity: String(totalEq.toFixed(2)) }, positions, orders: [] };
    },
    async placeOrder() { fail('BROKER_READ_ONLY', 'Yodlee is read-only holdings sync across 17,000+ institutions.', 403); },
    async cancelOrder() { fail('BROKER_READ_ONLY', 'Yodlee is read-only.', 403); },
  };
}

function createFlanksAdapter(creds, fetcher) {
  const base = 'https://api.flanks.io/v0';
  async function getJson(path) {
    let res;
    try { res = await fetcher(`${base}${path}`, { headers: { Authorization: `Bearer ${creds.accessToken}`, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(12000) }); }
    catch { fail('BROKER_UNAVAILABLE', 'Flanks Wealth API did not respond in time.', 503); }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Flanks rejected the OAuth2 token.', 403);
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Flanks returned HTTP ${res.status}.`, 503);
    return readJsonResponse(res, 2_000_000);
  }
  return {
    async sync() {
      const path = creds.portfolioId ? `/bank/credentials/${encodeURIComponent(creds.portfolioId)}/data` : '/bank/credentials/data';
      const data = await getJson(path);
      const portfolios = Array.isArray(data?.portfolios) ? data.portfolios : (Array.isArray(data) ? data : [data]);
      const first = portfolios[0] || {};
      const ccy = first.currency || 'EUR';
      const positions = portfolios.flatMap(pf => Array.isArray(pf?.investments) ? pf.investments : (Array.isArray(pf?.positions) ? pf.positions : [])).map(inv => ({
        symbol: String(inv.ticker || inv.isin || inv.name || '').slice(0, 18),
        name: inv.name || null,
        isin: inv.isin || null,
        assetClass: String(inv.asset_class || 'equity').toLowerCase(),
        quantity: String(inv.quantity ?? inv.shares ?? '0'),
        marketValue: String(Number(inv.market_value ?? inv.valuation ?? 0).toFixed(2)),
        averageEntryPrice: inv.average_price != null ? String(inv.average_price) : null,
        currentPrice: inv.price != null ? String(inv.price) : null,
        currency: inv.currency || ccy,
        source: first.bank_name || 'Flanks EU',
        origin: 'broker_synchronized',
      }));
      const totalEq = portfolios.reduce((s, pf) => s + Number(pf?.total_value ?? pf?.balance ?? 0), 0) || positions.reduce((s, p) => s + Number(p.marketValue || 0), 0);
      const totalCash = portfolios.reduce((s, pf) => s + Number(pf?.cash ?? 0), 0);
      return { accountId: String(first.id || creds.portfolioId || 'flanks'), accountLabel: `${first.bank_name || 'Flanks Private Bank'} • ${ccy}`, balances: { currency: ccy, cash: String(totalCash.toFixed(2)), equity: String(totalEq.toFixed(2)), buyingPower: String(totalCash.toFixed(2)), lastEquity: String(totalEq.toFixed(2)) }, positions, orders: [] };
    },
    async placeOrder() { fail('BROKER_READ_ONLY', 'Flanks Wealth API is read-only portfolio aggregation across 400+ EU private banks.', 403); },
    async cancelOrder() { fail('BROKER_READ_ONLY', 'Flanks is read-only.', 403); },
  };
}

function createSaltEdgeAdapter(creds, fetcher) {
  const base = 'https://www.saltedge.com/api/v6';
  return {
    async sync() {
      let res;
      try {
        res = await fetcher(`${base}/accounts?connection_id=${encodeURIComponent(creds.connectionId)}`, {
          headers: { 'App-id': creds.appId, Secret: creds.secret, Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(12000),
        });
      } catch { fail('BROKER_UNAVAILABLE', 'Salt Edge Open Finance did not respond in time.', 503); }
      if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Salt Edge rejected App-id or Secret.', 403);
      if (!res.ok) fail('BROKER_UNAVAILABLE', `Salt Edge returned HTTP ${res.status}.`, 503);
      const data = await readJsonResponse(res, 2_000_000);
      const accounts = Array.isArray(data?.data) ? data.data : [];
      const first = accounts[0] || {};
      const ccy = first.currency_code || 'NOK';
      let totalEq = 0;
      const positions = [];
      for (const a of accounts) {
        totalEq += Number(a.balance ?? 0);
        const assets = Array.isArray(a.extra?.assets) ? a.extra.assets : [];
        for (const item of assets) {
          positions.push({ symbol: String(item.ticker || item.isin || item.name || '').slice(0, 18), name: item.name || null, isin: item.isin || null, assetClass: 'equity', quantity: String(item.quantity ?? '0'), marketValue: String(Number(item.value ?? 0).toFixed(2)), currency: item.currency || a.currency_code || ccy, source: a.name || 'Salt Edge', origin: 'broker_synchronized' });
        }
      }
      return { accountId: creds.connectionId, accountLabel: `${first.name || 'Salt Edge Open Finance'} • ${ccy}`, balances: { currency: ccy, cash: String(totalEq.toFixed(2)), equity: String(totalEq.toFixed(2)), buyingPower: String(totalEq.toFixed(2)), lastEquity: String(totalEq.toFixed(2)) }, positions, orders: [] };
    },
    async placeOrder() { fail('BROKER_READ_ONLY', 'Salt Edge Open Finance is read-only account & investment sync.', 403); },
    async cancelOrder() { fail('BROKER_READ_ONLY', 'Salt Edge is read-only.', 403); },
  };
}

function createVezgoAdapter(creds, fetcher) {
  const base = 'https://api.vezgo.com/v1';
  return {
    async sync() {
      let res;
      try { res = await fetcher(`${base}/accounts`, { headers: { Authorization: `Bearer ${creds.accessToken}`, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(12000) }); }
      catch { fail('BROKER_UNAVAILABLE', 'Vezgo API did not respond in time.', 503); }
      if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Vezgo rejected the Bearer JWT.', 403);
      if (!res.ok) fail('BROKER_UNAVAILABLE', `Vezgo returned HTTP ${res.status}.`, 503);
      const list = await readJsonResponse(res, 2_000_000);
      const accounts = Array.isArray(list) ? list : (Array.isArray(list?.accounts) ? list.accounts : []);
      const first = accounts[0] || {};
      const ccy = first.fiat_ticker || 'USD';
      const totalEq = accounts.reduce((s, a) => s + Number(a.fiat_value ?? 0), 0);
      const positions = accounts.flatMap(a => Array.isArray(a.balances) ? a.balances.map(b => ({ ...b, _src: a.provider?.display_name || a.name || 'Vezgo' })) : []).filter(b => Number(b.amount ?? 0) > 0).map(b => ({
        symbol: String(b.ticker || ''),
        assetClass: String(b.asset_type || 'equity').toLowerCase(),
        quantity: String(b.amount),
        marketValue: b.fiat_value != null ? String(Number(b.fiat_value).toFixed(2)) : null,
        currency: b.fiat_ticker || ccy,
        source: b._src,
        origin: 'broker_synchronized',
      }));
      return { accountId: String(first.id || 'vezgo'), accountLabel: `${first.provider?.display_name || 'Vezgo'} • ${ccy}`, balances: { currency: ccy, cash: '0', equity: String(totalEq.toFixed(2)), buyingPower: '0', lastEquity: String(totalEq.toFixed(2)) }, positions, orders: [] };
    },
    async placeOrder() { fail('BROKER_READ_ONLY', 'Vezgo is read-only portfolio aggregation across 300+ platforms.', 403); },
    async cancelOrder() { fail('BROKER_READ_ONLY', 'Vezgo is read-only.', 403); },
  };
}

function createWealthicaAdapter(creds, fetcher) {
  const base = 'https://api.wealthica.com/v1';
  async function getJson(path) {
    let res;
    try { res = await fetcher(`${base}${path}`, { headers: { Authorization: `Bearer ${creds.accessToken}`, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(12000) }); }
    catch { fail('BROKER_UNAVAILABLE', 'Wealthica API did not respond in time.', 503); }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Wealthica rejected the Bearer token.', 403);
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Wealthica returned HTTP ${res.status}.`, 503);
    return readJsonResponse(res, 2_000_000);
  }
  return {
    async sync() {
      const [insts, posRes] = await Promise.all([getJson('/institutions'), getJson('/positions')]);
      const institutions = Array.isArray(insts) ? insts : [];
      const first = institutions[0] || {};
      const totalEq = institutions.reduce((s, i) => s + Number(i.value ?? 0), 0);
      const totalCash = institutions.reduce((s, i) => s + Number(i.cash ?? 0), 0);
      const positions = (Array.isArray(posRes) ? posRes : []).filter(p => Number(p.quantity ?? 0) > 0).map(p => ({
        symbol: String(p.security?.symbol || p.symbol || ''),
        name: p.security?.name || null,
        assetClass: 'equity',
        quantity: String(p.quantity),
        marketValue: String(Number(p.market_value ?? 0).toFixed(2)),
        averageEntryPrice: p.book_value && p.quantity ? String((Number(p.book_value) / Number(p.quantity)).toFixed(4)) : null,
        currentPrice: p.security?.last_price != null ? String(p.security.last_price) : null,
        currency: p.security?.currency || 'CAD',
        source: first.name || 'Wealthica',
        origin: 'broker_synchronized',
      }));
      return { accountId: String(first._id || first.id || 'wealthica'), accountLabel: `${first.name || 'Wealthica'} • CAD`, balances: { currency: 'CAD', cash: String(totalCash.toFixed(2)), equity: String(totalEq.toFixed(2)), buyingPower: String(totalCash.toFixed(2)), lastEquity: String(totalEq.toFixed(2)) }, positions, orders: [] };
    },
    async placeOrder() { fail('BROKER_READ_ONLY', 'Wealthica is read-only holdings sync across 100+ Canadian & US brokers.', 403); },
    async cancelOrder() { fail('BROKER_READ_ONLY', 'Wealthica is read-only.', 403); },
  };
}

// ---- 8. Korea Investment & Securities (KIS OpenAPI — US & Korea Stocks, Paper & Live) ----
function createKisAdapter(creds, mode, fetcher) {
  const host = mode === 'live' ? 'https://openapi.koreainvestment.com:9443' : 'https://openapivts.koreainvestment.com:29443';
  const acntPrdtCd = creds.productCode || '01';
  let tok = null;
  async function token() {
    if (tok) return tok;
    let res;
    try {
      res = await fetcher(`${host}/oauth2/tokenP`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ grant_type: 'client_credentials', appkey: creds.appKey, appsecret: creds.appSecret }),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch { fail('BROKER_UNAVAILABLE', 'KIS OAuth did not respond in time.', 503); }
    if (!res.ok) fail('BROKER_AUTHORIZATION_REQUIRED', 'KIS rejected App Key or App Secret.', 403);
    const data = await readJsonResponse(res, 250_000);
    if (!data?.access_token) fail('BROKER_AUTHORIZATION_REQUIRED', 'KIS did not issue an access token.', 403);
    tok = data.access_token;
    return tok;
  }
  async function call(path, { method = 'GET', trId, bodyObj = null } = {}) {
    const accessToken = await token();
    let res;
    try {
      res = await fetcher(`${host}${path}`, {
        method,
        headers: { Authorization: `Bearer ${accessToken}`, appkey: creds.appKey, appsecret: creds.appSecret, tr_id: trId, Accept: 'application/json', ...(bodyObj ? { 'Content-Type': 'application/json; charset=utf-8' } : {}) },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch { fail('BROKER_UNAVAILABLE', 'KIS API did not respond in time.', 503); }
    const data = await readJsonResponse(res, 1_500_000);
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'KIS rejected the token.', 403);
    if (!res.ok || (data?.rt_cd && data.rt_cd !== '0')) fail('BROKER_ORDER_REJECTED', `KIS error: ${String(data?.msg1 || `HTTP ${res.status}`).slice(0, 140)}`, 422);
    return data;
  }
  return {
    async sync() {
      const trId = mode === 'live' ? 'TTTS3012R' : 'VTTS3012R';
      const qs = new URLSearchParams({ CANO: creds.accountNo, ACNT_PRDT_CD: acntPrdtCd, OVRS_EXCG_CD: 'NASD', TR_CRCY_CD: 'USD', CTX_AREA_FK200: '', CTX_AREA_NK200: '' }).toString();
      const data = await call(`/uapi/overseas-stock/v1/trading/inquire-balance?${qs}`, { trId });
      const positions = (Array.isArray(data?.output1) ? data.output1 : []).filter(p => Number(p.ovrs_cblc_qty ?? 0) > 0).map(p => ({
        symbol: String(p.ovrs_pdno || ''),
        name: p.ovrs_item_name || null,
        assetClass: 'us_equity',
        quantity: String(p.ovrs_cblc_qty),
        marketValue: String(p.ovrs_stck_evlu_amt ?? '0'),
        averageEntryPrice: p.pchs_avg_pric != null ? String(p.pchs_avg_pric) : null,
        currentPrice: p.now_pric2 != null ? String(p.now_pric2) : null,
        unrealizedPl: p.frcr_evlu_pfls_amt != null ? String(p.frcr_evlu_pfls_amt) : null,
        currency: 'USD',
        source: `KIS ${mode}`,
        origin: 'broker_synchronized',
      }));
      const out2 = data?.output2 || {};
      const eq = Number(out2.tot_evlu_pfls_amt ?? 0) + Number(out2.frcr_pchs_amt1 ?? 0);
      return { accountId: `${creds.accountNo}-${acntPrdtCd}`, accountLabel: `KIS ${mode === 'live' ? 'Live' : 'Paper'} • ${creds.accountNo.slice(-4)}`, balances: { currency: 'USD', cash: String(out2.ovrs_tot_pfls ?? '0'), equity: String(eq.toFixed(2)), buyingPower: String(eq.toFixed(2)), lastEquity: String(eq.toFixed(2)) }, positions, orders: [] };
    },
    async placeOrder(order) {
      if (!['market', 'limit'].includes(order.type)) fail('UNSUPPORTED_ORDER', 'KIS US stocks supports Market and Limit orders.', 400);
      const sym = cleanUniSym(order.symbol);
      const trId = mode === 'live' ? (order.side === 'sell' ? 'TTTT1006U' : 'TTTT1002U') : (order.side === 'sell' ? 'VTTT1001U' : 'VTTT1002U');
      const res = await call('/uapi/overseas-stock/v1/trading/order', {
        method: 'POST',
        trId,
        bodyObj: { CANO: creds.accountNo, ACNT_PRDT_CD: acntPrdtCd, OVRS_EXCG_CD: 'NASD', PDNO: sym, ORD_QTY: String(order.quantity), OVRS_ORD_UNPR: order.type === 'limit' ? String(order.limitPrice) : '0', ORD_SVR_DVSN_CD: '0', ORD_DVSN: '00' },
      });
      return { brokerOrderId: String(res?.output?.ODNO || order.clientOrderId), status: 'accepted', symbol: sym, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder() { fail('UNSUPPORTED_ORDER', 'Cancel KIS overseas orders from your KIS terminal or specify exchange code.', 400); },
  };
}

// ---- 9. Tradovate (CME Futures / NinjaTrader — Demo & Live) ----
function createTradovateAdapter(creds, mode, fetcher) {
  const base = mode === 'live' ? 'https://live.tradovateapi.com/v1' : 'https://demo.tradovateapi.com/v1';
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    let res;
    try {
      res = await fetcher(`${base}${path}`, { method, headers: { Authorization: `Bearer ${creds.accessToken}`, Accept: 'application/json', ...(bodyObj ? { 'Content-Type': 'application/json' } : {}) }, ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}), redirect: 'error', signal: AbortSignal.timeout(10000) });
    } catch { fail('BROKER_UNAVAILABLE', 'Tradovate API did not respond in time.', 503); }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Tradovate rejected the Bearer access token.', 403);
    if (!res.ok) fail('BROKER_ORDER_REJECTED', `Tradovate returned HTTP ${res.status}.`, 422);
    return readJsonResponse(res, 1_500_000);
  }
  async function resolveAccount() {
    const list = await call('/account/list');
    const arr = Array.isArray(list) ? list : [];
    const chosen = creds.accountId ? arr.find(a => String(a.id) === String(creds.accountId)) : arr[0];
    if (!chosen?.id) fail('BROKER_ACCOUNT_INELIGIBLE', 'No Tradovate futures account was found.', 403);
    return chosen;
  }
  return {
    async sync() {
      const acct = await resolveAccount();
      const [posList, cashList, ordList] = await Promise.all([
        call('/position/list').catch(() => []),
        call('/cashBalance/list').catch(() => []),
        call('/order/list').catch(() => []),
      ]);
      const cash = (Array.isArray(cashList) ? cashList : []).find(c => String(c.accountId) === String(acct.id)) || cashList?.[0] || {};
      const positions = (Array.isArray(posList) ? posList : []).filter(p => Number(p.netPos ?? 0) !== 0).map(p => ({
        symbol: String(p.contractId || p.symbol || ''),
        assetClass: 'futures',
        quantity: String(p.netPos),
        marketValue: String(Number(p.netPrice ?? 0).toFixed(2)),
        averageEntryPrice: p.netPrice != null ? String(p.netPrice) : null,
        currency: 'USD',
        source: `Tradovate ${mode}`,
        origin: 'broker_synchronized',
      }));
      const orders = (Array.isArray(ordList) ? ordList : []).filter(o => o.ordStatus === 'Working').map(o => ({
        id: String(o.id), symbol: String(o.contractId || ''), side: String(o.action || 'Buy').toLowerCase(), quantity: String(o.orderQty ?? '0'), filledQuantity: '0', type: String(o.orderType || 'Limit').toLowerCase(), limitPrice: o.price ? String(o.price) : null, status: 'working', updatedAt: o.timestamp || null,
      }));
      return { accountId: String(acct.id), accountLabel: `Tradovate ${mode === 'live' ? 'Live' : 'Demo'} • ${acct.name || acct.id}`, balances: { currency: 'USD', cash: String(cash.amount ?? '0'), equity: String(cash.amount ?? '0'), buyingPower: String(cash.amount ?? '0'), lastEquity: String(cash.amount ?? '0') }, positions, orders };
    },
    async placeOrder(order) {
      const acct = await resolveAccount();
      const symbol = cleanUniSym(order.symbol);
      const typeMap = { market: 'Market', limit: 'Limit', stop: 'Stop', stop_limit: 'StopLimit' };
      const res = await call('/order/placeOrder', {
        method: 'POST',
        bodyObj: { accountId: Number(acct.id), accountSpec: acct.name, action: order.side === 'sell' ? 'Sell' : 'Buy', symbol, orderQty: Number(order.quantity), orderType: typeMap[order.type] || 'Market', isAutomated: false, ...(order.limitPrice ? { price: Number(order.limitPrice) } : {}), ...(order.stopPrice ? { stopPrice: Number(order.stopPrice) } : {}) },
      });
      if (res?.failureReason) fail('BROKER_ORDER_REJECTED', `Tradovate rejected order: ${res.failureText || res.failureReason}`, 422);
      return { brokerOrderId: String(res?.orderId || order.clientOrderId), status: 'accepted', symbol, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^\d{1,24}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Tradovate order ID.', 400);
      await call('/order/cancelOrder', { method: 'POST', bodyObj: { orderId: Number(brokerOrderId) } });
      return { canceled: true, brokerOrderId: String(brokerOrderId) };
    },
  };
}

// ---- 10. TopstepX / ProjectX Gateway API ----
function createTopstepXAdapter(creds, fetcher) {
  const base = 'https://api.topstepx.com';
  async function call(path, bodyObj = {}) {
    let res;
    try { res = await fetcher(`${base}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${creds.jwtToken}`, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(bodyObj), redirect: 'error', signal: AbortSignal.timeout(10000) }); }
    catch { fail('BROKER_UNAVAILABLE', 'TopstepX / ProjectX API did not respond in time.', 503); }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'TopstepX rejected the JWT token.', 403);
    const data = await readJsonResponse(res, 1_500_000);
    if (!res.ok || data?.success === false) fail('BROKER_ORDER_REJECTED', `TopstepX error: ${String(data?.errorMessage || `HTTP ${res.status}`).slice(0, 140)}`, 422);
    return data;
  }
  async function resolveAccount() {
    const res = await call('/api/Account/search', { onlyActiveAccounts: true });
    const list = Array.isArray(res?.accounts) ? res.accounts : [];
    const chosen = creds.accountId ? list.find(a => String(a.id) === String(creds.accountId)) : list[0];
    if (!chosen?.id) fail('BROKER_ACCOUNT_INELIGIBLE', 'No active TopstepX / ProjectX account was found.', 403);
    return chosen;
  }
  return {
    async sync() {
      const acct = await resolveAccount();
      const [posRes, ordRes] = await Promise.all([
        call('/api/Position/searchOpen', { accountId: acct.id }).catch(() => ({ positions: [] })),
        call('/api/Order/searchOpen', { accountId: acct.id }).catch(() => ({ orders: [] })),
      ]);
      const positions = (Array.isArray(posRes?.positions) ? posRes.positions : []).map(p => ({
        symbol: String(p.contractId || ''), assetClass: 'futures', quantity: String(p.type === 2 ? -Number(p.size || 0) : Number(p.size || 0)), marketValue: String(p.averagePrice ?? '0'), averageEntryPrice: p.averagePrice != null ? String(p.averagePrice) : null, currency: 'USD', source: 'TopstepX', origin: 'broker_synchronized',
      }));
      const orders = (Array.isArray(ordRes?.orders) ? ordRes.orders : []).map(o => ({
        id: String(o.id), symbol: String(o.contractId || ''), side: o.side === 1 ? 'sell' : 'buy', quantity: String(o.size ?? '0'), filledQuantity: '0', type: String(o.type), limitPrice: o.limitPrice ? String(o.limitPrice) : null, status: 'open', updatedAt: o.creationTimestamp || null,
      }));
      return { accountId: String(acct.id), accountLabel: `TopstepX • ${acct.name || acct.id}`, balances: { currency: 'USD', cash: String(acct.balance ?? '0'), equity: String(acct.balance ?? '0'), buyingPower: String(acct.balance ?? '0'), lastEquity: String(acct.balance ?? '0') }, positions, orders };
    },
    async placeOrder(order) {
      const acct = await resolveAccount();
      const contractId = cleanUniSym(order.symbol);
      const typeMap = { limit: 1, market: 2, stop: 4 };
      if (!typeMap[order.type]) fail('UNSUPPORTED_ORDER', 'TopstepX supports Market, Limit, and Stop orders.', 400);
      const res = await call('/api/Order/place', { accountId: Number(acct.id), contractId, type: typeMap[order.type], side: order.side === 'sell' ? 1 : 0, size: Number(order.quantity), ...(order.limitPrice ? { limitPrice: Number(order.limitPrice) } : {}), ...(order.stopPrice ? { stopPrice: Number(order.stopPrice) } : {}) });
      return { brokerOrderId: String(res?.orderId || order.clientOrderId), status: 'accepted', symbol: contractId, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      const acct = await resolveAccount();
      if (!/^\d{1,24}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid TopstepX order ID.', 400);
      await call('/api/Order/cancel', { accountId: Number(acct.id), orderId: Number(brokerOrderId) });
      return { canceled: true, brokerOrderId: String(brokerOrderId) };
    },
  };
}

// ---- 11. DXtrade Multi-Asset & Prop REST API ----
function createDxtradeAdapter(creds, mode, fetcher) {
  const base = assertSafeHttpsBase(creds.apiBaseUrl, 'DXtrade REST Base URL');
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    let res;
    try { res = await fetcher(`${base}${path}`, { method, headers: { Authorization: `DXAPI ${creds.sessionToken}`, Accept: 'application/json', ...(bodyObj ? { 'Content-Type': 'application/json' } : {}) }, ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}), redirect: 'error', signal: AbortSignal.timeout(10000) }); }
    catch { fail('BROKER_UNAVAILABLE', 'DXtrade API did not respond in time.', 503); }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'DXtrade rejected the session token.', 403);
    if (!res.ok) fail('BROKER_ORDER_REJECTED', `DXtrade returned HTTP ${res.status}.`, 422);
    if (res.status === 204) return { accepted: true };
    return readJsonResponse(res, 1_500_000);
  }
  async function resolveCode() {
    if (creds.accountCode) return creds.accountCode;
    const res = await call('/accounts/metrics');
    const first = (Array.isArray(res?.metrics) ? res.metrics : (Array.isArray(res) ? res : []))[0];
    if (!first?.account) fail('BROKER_ACCOUNT_INELIGIBLE', 'No DXtrade account was found.', 403);
    return String(first.account);
  }
  return {
    async sync() {
      const code = await resolveCode();
      const [metRes, posRes, ordRes] = await Promise.all([
        call(`/accounts/${encodeURIComponent(code)}/metrics`).catch(() => ({})),
        call(`/accounts/${encodeURIComponent(code)}/positions`).catch(() => ({ positions: [] })),
        call(`/accounts/${encodeURIComponent(code)}/orders`).catch(() => ({ orders: [] })),
      ]);
      const m = metRes?.metrics?.[0] || metRes || {};
      const ccy = m.currency || 'USD';
      const positions = (Array.isArray(posRes?.positions) ? posRes.positions : []).map(p => ({
        symbol: String(p.symbol || ''), assetClass: 'cfd', quantity: String(p.side === 'SELL' ? -Number(p.quantity || 0) : Number(p.quantity || 0)), marketValue: String(p.openPrice ?? '0'), averageEntryPrice: p.openPrice != null ? String(p.openPrice) : null, currency: ccy, source: 'DXtrade', origin: 'broker_synchronized',
      }));
      const orders = (Array.isArray(ordRes?.orders) ? ordRes.orders : []).map(o => ({
        id: String(o.orderCode || o.orderId), symbol: String(o.instrument || ''), side: String(o.side || 'BUY').toLowerCase(), quantity: String(o.quantity ?? '0'), filledQuantity: '0', type: String(o.type || 'LIMIT').toLowerCase(), limitPrice: o.limitPrice ? String(o.limitPrice) : null, status: String(o.status || 'accepted').toLowerCase(), updatedAt: o.issueTime || null,
      }));
      return { accountId: code, accountLabel: `DXtrade (${mode === 'live' ? 'Live' : 'Demo'}) • ${code.slice(-8)}`, balances: { currency: ccy, cash: String(m.balance ?? '0'), equity: String(m.equity ?? m.balance ?? '0'), buyingPower: String(m.marginFree ?? m.balance ?? '0'), lastEquity: String(m.equity ?? '0') }, positions, orders };
    },
    async placeOrder(order) {
      const code = await resolveCode();
      const symbol = cleanUniSym(order.symbol);
      const typeMap = { market: 'MARKET', limit: 'LIMIT', stop: 'STOP' };
      if (!typeMap[order.type]) fail('UNSUPPORTED_ORDER', 'DXtrade supports Market, Limit, and Stop orders.', 400);
      const res = await call(`/accounts/${encodeURIComponent(code)}/orders`, { method: 'POST', bodyObj: { orderCode: order.clientOrderId.slice(0, 32), type: typeMap[order.type], instrument: symbol, quantity: Number(order.quantity), side: order.side.toUpperCase(), tif: 'GTC', ...(order.limitPrice ? { limitPrice: Number(order.limitPrice) } : {}), ...(order.stopPrice ? { stopPrice: Number(order.stopPrice) } : {}) } });
      return { brokerOrderId: String(res?.orderId || order.clientOrderId), status: 'accepted', symbol, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      const code = await resolveCode();
      await call(`/accounts/${encodeURIComponent(code)}/orders/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- 12. Kalshi US Event Markets (RSA-PSS SHA-256 — Demo & Live) ----
function createKalshiAdapter(creds, mode, fetcher, clock) {
  const host = mode === 'live' ? 'https://api.elections.kalshi.com' : 'https://demo-api.kalshi.co';
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    const ts = String(clock());
    const sig = signKalshiRsaPss({ timestampMs: ts, method, path, privateKeyPem: creds.privateKeyPem });
    let res;
    try {
      res = await fetcher(`${host}${path}`, { method, headers: { 'KALSHI-ACCESS-KEY': creds.apiKeyId, 'KALSHI-ACCESS-TIMESTAMP': ts, 'KALSHI-ACCESS-SIGNATURE': sig, Accept: 'application/json', ...(bodyObj ? { 'Content-Type': 'application/json' } : {}) }, ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}), redirect: 'error', signal: AbortSignal.timeout(10000) });
    } catch { fail('BROKER_UNAVAILABLE', 'Kalshi API did not respond in time.', 503); }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Kalshi rejected the API key or RSA-PSS signature.', 403);
    if (!res.ok) fail('BROKER_ORDER_REJECTED', `Kalshi returned HTTP ${res.status}.`, 422);
    return readJsonResponse(res, 1_500_000);
  }
  return {
    async sync() {
      const [bal, posRes, ordRes] = await Promise.all([
        call('/trade-api/v2/portfolio/balance'),
        call('/trade-api/v2/portfolio/positions?settlement_status=unsettled').catch(() => ({ market_positions: [] })),
        call('/trade-api/v2/portfolio/orders?status=resting').catch(() => ({ orders: [] })),
      ]);
      const cash = Number(bal?.balance ?? 0) / 100;
      const pv = Number(bal?.portfolio_value ?? 0) / 100;
      const positions = (Array.isArray(posRes?.market_positions) ? posRes.market_positions : []).filter(p => Number(p.position ?? 0) !== 0).map(p => ({
        symbol: String(p.ticker || ''), assetClass: 'events', quantity: String(p.position), marketValue: String((Number(p.market_exposure ?? 0) / 100).toFixed(2)), currency: 'USD', source: `Kalshi ${mode}`, origin: 'broker_synchronized',
      }));
      const orders = (Array.isArray(ordRes?.orders) ? ordRes.orders : []).map(o => ({
        id: String(o.order_id), symbol: String(o.ticker || ''), side: String(o.action || 'buy').toLowerCase(), quantity: String(o.remaining_count ?? o.count ?? '0'), filledQuantity: String(o.fill_count ?? '0'), type: 'limit', limitPrice: o.yes_price ? String(o.yes_price / 100) : null, status: String(o.status || 'resting').toLowerCase(), updatedAt: o.created_time || null,
      }));
      return { accountId: `kal-${creds.apiKeyId.slice(0, 8)}`, accountLabel: `Kalshi ${mode === 'live' ? 'Live' : 'Demo'} • USD`, balances: { currency: 'USD', cash: cash.toFixed(2), equity: (cash + pv).toFixed(2), buyingPower: cash.toFixed(2), lastEquity: (cash + pv).toFixed(2) }, positions, orders };
    },
    async placeOrder(order) {
      if (order.type !== 'limit') fail('UNSUPPORTED_ORDER', 'Kalshi event orders require a Limit price (0.01–0.99 USD).', 400);
      const ticker = cleanUniSym(order.symbol);
      const cents = Math.max(1, Math.min(99, Math.round(Number(order.limitPrice) * 100)));
      const res = await call('/trade-api/v2/portfolio/orders', { method: 'POST', bodyObj: { ticker, client_order_id: order.clientOrderId, action: order.side, side: 'yes', type: 'limit', count: Math.max(1, Math.round(Number(order.quantity))), yes_price: cents } });
      return { brokerOrderId: String(res?.order?.order_id || order.clientOrderId), status: String(res?.order?.status || 'resting').toLowerCase(), symbol: ticker, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      await call(`/trade-api/v2/portfolio/orders/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- 13-20. Deribit, Crypto.com, Bitfinex, Bitvavo, Firi (Norway), Upbit, dYdX v4, Polymarket ----
function createDeribitAdapter(creds, mode, fetcher) {
  const base = mode === 'live' ? 'https://www.deribit.com/api/v2' : 'https://test.deribit.com/api/v2';
  let tok = null;
  async function token() {
    if (tok) return tok;
    const qs = new URLSearchParams({ grant_type: 'client_credentials', client_id: creds.clientId, client_secret: creds.clientSecret }).toString();
    const res = await fetcher(`${base}/public/auth?${qs}`, { redirect: 'error', signal: AbortSignal.timeout(10000) });
    const data = await readJsonResponse(res, 250_000);
    if (!res.ok || !data?.result?.access_token) fail('BROKER_AUTHORIZATION_REQUIRED', 'Deribit rejected Client ID or Client Secret.', 403);
    tok = data.result.access_token;
    return tok;
  }
  async function call(endpoint, params = {}) {
    const t = await token();
    const qs = new URLSearchParams(params).toString();
    const res = await fetcher(`${base}/${endpoint}${qs ? `?${qs}` : ''}`, { headers: { Authorization: `Bearer ${t}`, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(10000) });
    const data = await readJsonResponse(res, 1_500_000);
    if (!res.ok || data?.error) fail('BROKER_ORDER_REJECTED', `Deribit error: ${String(data?.error?.message || `HTTP ${res.status}`).slice(0, 140)}`, 422);
    return data?.result;
  }
  return {
    async sync() {
      const [btcSum, posList, ordList] = await Promise.all([
        call('private/get_account_summary', { currency: 'BTC' }),
        call('private/get_positions', { currency: 'BTC' }).catch(() => []),
        call('private/get_open_orders_by_currency', { currency: 'BTC' }).catch(() => []),
      ]);
      const positions = (Array.isArray(posList) ? posList : []).filter(p => Number(p.size ?? 0) !== 0).map(p => ({
        symbol: String(p.instrument_name || ''), assetClass: 'crypto', quantity: String(p.size), marketValue: String(p.mark_price ?? '0'), averageEntryPrice: p.average_price != null ? String(p.average_price) : null, unrealizedPl: p.floating_profit_loss != null ? String(p.floating_profit_loss) : null, currency: 'BTC', source: `Deribit ${mode}`, origin: 'broker_synchronized',
      }));
      const orders = (Array.isArray(ordList) ? ordList : []).map(o => ({ id: String(o.order_id), symbol: String(o.instrument_name || ''), side: String(o.direction || 'buy'), quantity: String(o.amount ?? '0'), filledQuantity: String(o.filled_amount ?? '0'), type: String(o.order_type || 'limit'), limitPrice: o.price ? String(o.price) : null, status: String(o.order_state || 'open'), updatedAt: null }));
      return { accountId: `dbt-${creds.clientId.slice(0, 6)}`, accountLabel: `Deribit ${mode === 'live' ? 'Live' : 'Testnet'} • BTC`, balances: { currency: 'BTC', cash: String(btcSum?.available_funds ?? '0'), equity: String(btcSum?.equity ?? '0'), buyingPower: String(btcSum?.available_funds ?? '0'), lastEquity: String(btcSum?.equity ?? '0') }, positions, orders };
    },
    async placeOrder(order) {
      if (!['market', 'limit'].includes(order.type)) fail('UNSUPPORTED_ORDER', 'Deribit supports Market and Limit orders.', 400);
      const sym = cleanUniSym(order.symbol);
      const res = await call(`private/${order.side}`, { instrument_name: sym, amount: order.quantity, type: order.type, ...(order.type === 'limit' ? { price: order.limitPrice } : {}) });
      return { brokerOrderId: String(res?.order?.order_id || order.clientOrderId), status: String(res?.order?.order_state || 'open'), symbol: sym, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) { await call('private/cancel', { order_id: String(brokerOrderId) }); return { canceled: true, brokerOrderId }; },
  };
}

function createCryptoComAdapter(creds, fetcher, clock) {
  const host = 'https://api.crypto.com/exchange/v1';
  async function rpc(method, params = {}) {
    const id = clock();
    const nonce = id;
    const sig = signCryptoComRequest({ method, id, apiKey: creds.apiKey, params, nonce, apiSecret: creds.apiSecret });
    const res = await fetcher(`${host}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ id, method, api_key: creds.apiKey, params, nonce, sig }), redirect: 'error', signal: AbortSignal.timeout(10000) });
    const data = await readJsonResponse(res, 1_500_000);
    if (res.status === 401 || res.status === 403 || data?.code === 40101) fail('BROKER_AUTHORIZATION_REQUIRED', 'Crypto.com rejected API key or signature.', 403);
    if (!res.ok || (data?.code != null && data.code !== 0)) fail('BROKER_ORDER_REJECTED', `Crypto.com error: ${String(data?.message || data?.code || res.status).slice(0, 140)}`, 422);
    return data?.result;
  }
  return {
    async sync() {
      const res = await rpc('private/user-balance');
      const acct = (Array.isArray(res?.data) ? res.data : [])[0] || {};
      const positions = (Array.isArray(acct.position_balances) ? acct.position_balances : []).filter(b => Number(b.quantity ?? 0) > 0).map(b => ({
        symbol: ['USD', 'USDC', 'USDT'].includes(b.instrument_name) ? b.instrument_name : `${b.instrument_name}-USD`, assetClass: 'crypto', quantity: String(b.quantity), marketValue: b.market_value != null ? String(b.market_value) : null, currency: 'USD', source: 'Crypto.com', origin: 'broker_synchronized',
      }));
      return { accountId: `cdc-${creds.apiKey.slice(0, 6)}`, accountLabel: `Crypto.com Live • ${creds.apiKey.slice(-6)}`, balances: { currency: 'USD', cash: String(acct.total_available_balance ?? '0'), equity: String(acct.total_cash_balance ?? '0'), buyingPower: String(acct.total_available_balance ?? '0'), lastEquity: String(acct.total_cash_balance ?? '0') }, positions, orders: [] };
    },
    async placeOrder(order) {
      if (!['market', 'limit'].includes(order.type)) fail('UNSUPPORTED_ORDER', 'Crypto.com supports Market and Limit orders.', 400);
      const sym = cleanUniSym(order.symbol).replace('/', '_').replace('-', '_');
      const inst = sym.includes('_') ? sym : `${sym}_USD`;
      const res = await rpc('private/create-order', { instrument_name: inst, side: order.side.toUpperCase(), type: order.type.toUpperCase(), quantity: order.quantity, ...(order.type === 'limit' ? { price: order.limitPrice } : {}), client_oid: order.clientOrderId.slice(0, 36) });
      return { brokerOrderId: String(res?.order_id || order.clientOrderId), status: 'accepted', symbol: inst, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) { await rpc('private/cancel-order', { order_id: String(brokerOrderId) }); return { canceled: true, brokerOrderId }; },
  };
}

function createBitfinexAdapter(creds, fetcher, clock) {
  const host = 'https://api.bitfinex.com';
  async function call(apiPath, bodyObj = {}) {
    const nonce = String(clock() * 1000);
    const body = JSON.stringify(bodyObj);
    const sig = signBitfinexRequest({ apiPath, nonce, body, apiSecret: creds.apiSecret });
    const res = await fetcher(`${host}/${apiPath}`, { method: 'POST', headers: { 'bfx-nonce': nonce, 'bfx-apikey': creds.apiKey, 'bfx-signature': sig, 'Content-Type': 'application/json', Accept: 'application/json' }, body, redirect: 'error', signal: AbortSignal.timeout(10000) });
    const data = await readJsonResponse(res, 1_500_000);
    if (res.status === 401 || res.status === 403 || (Array.isArray(data) && data[0] === 'error' && /apikey|auth/i.test(String(data[2] || '')))) fail('BROKER_AUTHORIZATION_REQUIRED', 'Bitfinex rejected API key or signature.', 403);
    if (!res.ok) fail('BROKER_ORDER_REJECTED', `Bitfinex returned HTTP ${res.status}.`, 422);
    return data;
  }
  return {
    async sync() {
      const [wallets, orders] = await Promise.all([call('v2/auth/r/wallets'), call('v2/auth/r/orders').catch(() => [])]);
      let cashUsd = 0;
      const positions = [];
      for (const w of (Array.isArray(wallets) ? wallets : [])) {
        if (!Array.isArray(w)) continue;
        const ccy = String(w[1] || '').toUpperCase();
        const bal = Number(w[2] ?? 0);
        if (!ccy || !(bal > 0)) continue;
        if (ccy === 'USD' || ccy === 'UST') cashUsd += bal;
        positions.push({ symbol: ccy === 'USD' || ccy === 'UST' ? 'USD' : `${ccy}-USD`, assetClass: 'crypto', quantity: String(bal), marketValue: ccy === 'USD' || ccy === 'UST' ? bal.toFixed(2) : null, currency: 'USD', source: 'Bitfinex', origin: 'broker_synchronized' });
      }
      return { accountId: `bfx-${creds.apiKey.slice(0, 6)}`, accountLabel: `Bitfinex Live • ${creds.apiKey.slice(-6)}`, balances: { currency: 'USD', cash: cashUsd.toFixed(2), equity: cashUsd.toFixed(2), buyingPower: cashUsd.toFixed(2), lastEquity: cashUsd.toFixed(2) }, positions, orders: (Array.isArray(orders) ? orders : []).filter(Array.isArray).map(o => ({ id: String(o[0]), symbol: String(o[3] || ''), side: Number(o[6] || 0) < 0 ? 'sell' : 'buy', quantity: String(Math.abs(Number(o[6] || 0))), filledQuantity: '0', type: String(o[8] || 'EXCHANGE LIMIT').toLowerCase(), limitPrice: o[16] ? String(o[16]) : null, status: 'open', updatedAt: null })) };
    },
    async placeOrder(order) {
      const sym = cleanUniSym(order.symbol).replace(/[-/]/g, '');
      const pair = sym.startsWith('t') ? sym : `t${sym.endsWith('USD') ? sym : `${sym}USD`}`;
      const typeMap = { market: 'EXCHANGE MARKET', limit: 'EXCHANGE LIMIT', stop: 'EXCHANGE STOP' };
      const amt = order.side === 'sell' ? `-${order.quantity}` : String(order.quantity);
      const res = await call('v2/auth/w/order/submit', { type: typeMap[order.type] || 'EXCHANGE MARKET', symbol: pair, amount: amt, ...(order.limitPrice ? { price: String(order.limitPrice) } : order.stopPrice ? { price: String(order.stopPrice) } : {}) });
      return { brokerOrderId: String(res?.[4]?.[0]?.[0] || order.clientOrderId), status: 'accepted', symbol: pair, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) { await call('v2/auth/w/order/cancel', { id: Number(brokerOrderId) }); return { canceled: true, brokerOrderId }; },
  };
}

function createBitvavoAdapter(creds, fetcher, clock) {
  const host = 'https://api.bitvavo.com';
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    const timestamp = String(clock());
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
    const sig = signBitvavoRequest({ timestamp, method, path, body: bodyStr, apiSecret: creds.apiSecret });
    const res = await fetcher(`${host}${path}`, { method, headers: { 'Bitvavo-Access-Key': creds.apiKey, 'Bitvavo-Access-Signature': sig, 'Bitvavo-Access-Timestamp': timestamp, 'Bitvavo-Access-Window': '10000', Accept: 'application/json', ...(bodyStr ? { 'Content-Type': 'application/json' } : {}) }, ...(bodyStr ? { body: bodyStr } : {}), redirect: 'error', signal: AbortSignal.timeout(10000) });
    const data = await readJsonResponse(res, 1_500_000);
    if (res.status === 401 || res.status === 403 || data?.errorCode === 305) fail('BROKER_AUTHORIZATION_REQUIRED', 'Bitvavo rejected API key or signature.', 403);
    if (!res.ok) fail('BROKER_ORDER_REJECTED', `Bitvavo error: ${String(data?.error || `HTTP ${res.status}`).slice(0, 140)}`, 422);
    return data;
  }
  return {
    async sync() {
      const [bal, open] = await Promise.all([call('/v2/balance'), call('/v2/ordersOpen').catch(() => [])]);
      let cashEur = 0;
      const positions = [];
      for (const b of (Array.isArray(bal) ? bal : [])) {
        const total = Number(b.available ?? 0) + Number(b.inOrder ?? 0);
        if (!b.symbol || !(total > 0)) continue;
        if (b.symbol === 'EUR') cashEur += total;
        positions.push({ symbol: b.symbol === 'EUR' ? 'EUR' : `${b.symbol}-EUR`, assetClass: 'crypto', quantity: String(total), available: String(b.available ?? total), marketValue: b.symbol === 'EUR' ? total.toFixed(2) : null, currency: 'EUR', source: 'Bitvavo', origin: 'broker_synchronized' });
      }
      const orders = (Array.isArray(open) ? open : []).map(o => ({ id: `${o.market}:${o.orderId}`, symbol: String(o.market || ''), side: String(o.side || 'buy'), quantity: String(o.amount ?? '0'), filledQuantity: String(o.filledAmount ?? '0'), type: String(o.orderType || 'limit'), limitPrice: o.price ? String(o.price) : null, status: String(o.status || 'new'), updatedAt: null }));
      return { accountId: `bvv-${creds.apiKey.slice(0, 6)}`, accountLabel: `Bitvavo Live • ${creds.apiKey.slice(-6)}`, balances: { currency: 'EUR', cash: cashEur.toFixed(2), equity: cashEur.toFixed(2), buyingPower: cashEur.toFixed(2), lastEquity: cashEur.toFixed(2) }, positions, orders };
    },
    async placeOrder(order) {
      if (!['market', 'limit'].includes(order.type)) fail('UNSUPPORTED_ORDER', 'Bitvavo supports Market and Limit orders.', 400);
      const raw = cleanUniSym(order.symbol).replace('/', '-');
      const market = raw.includes('-') ? raw : `${raw}-EUR`;
      const res = await call('/v2/order', { method: 'POST', bodyObj: { market, side: order.side, orderType: order.type, amount: order.quantity, ...(order.type === 'limit' ? { price: order.limitPrice } : {}) } });
      return { brokerOrderId: `${market}:${res?.orderId || order.clientOrderId}`, status: String(res?.status || 'new'), symbol: market, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) {
      const [market, orderId] = String(brokerOrderId || '').split(':');
      if (!market || !orderId) fail('INVALID_ORDER_ID', 'Bitvavo cancel requires MARKET:ORDER_ID.', 400);
      await call(`/v2/order?market=${encodeURIComponent(market)}&orderId=${encodeURIComponent(orderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId };
    },
  };
}

function createFiriAdapter(creds, fetcher, clock) {
  const host = 'https://api.firi.com';
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    const timestamp = String(Math.floor(clock() / 1000));
    const validity = '2000';
    const sig = signFiriRequest({ timestamp, validity, apiSecret: creds.apiSecret });
    const sep = path.includes('?') ? '&' : '?';
    const res = await fetcher(`${host}${path}${sep}timestamp=${timestamp}&validity=${validity}`, {
      method,
      headers: { 'firi-access-key': creds.apiKey, 'firi-user-clientid': creds.clientId, 'firi-user-signature': sig, Accept: 'application/json', ...(bodyObj ? { 'Content-Type': 'application/json' } : {}) },
      ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    const data = await readJsonResponse(res, 1_500_000);
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Firi rejected the Access Key, Client ID or HMAC signature.', 403);
    if (!res.ok) fail('BROKER_ORDER_REJECTED', `Firi error: ${String(data?.message || `HTTP ${res.status}`).slice(0, 140)}`, 422);
    return data;
  }
  return {
    async sync() {
      const [bal, open] = await Promise.all([call('/v2/balances'), call('/v2/orders').catch(() => [])]);
      let cashNok = 0;
      const positions = [];
      for (const b of (Array.isArray(bal) ? bal : [])) {
        const total = Number(b.balance ?? 0);
        if (!b.currency || !(total > 0)) continue;
        if (b.currency === 'NOK') cashNok += total;
        positions.push({ symbol: b.currency === 'NOK' ? 'NOK' : `${b.currency}-NOK`, assetClass: 'crypto', quantity: String(total), available: String(b.available ?? total), marketValue: b.currency === 'NOK' ? total.toFixed(2) : null, currency: 'NOK', source: 'Firi Norway', origin: 'broker_synchronized' });
      }
      const orders = (Array.isArray(open) ? open : []).map(o => ({ id: String(o.id), symbol: String(o.market || ''), side: String(o.type || 'bid') === 'ask' ? 'sell' : 'buy', quantity: String(o.amount ?? '0'), filledQuantity: '0', type: 'limit', limitPrice: o.price ? String(o.price) : null, status: 'open', updatedAt: o.created_at || null }));
      return { accountId: `firi-${creds.clientId.slice(0, 6)}`, accountLabel: `Firi Norway • NOK`, balances: { currency: 'NOK', cash: cashNok.toFixed(2), equity: cashNok.toFixed(2), buyingPower: cashNok.toFixed(2), lastEquity: cashNok.toFixed(2) }, positions, orders };
    },
    async placeOrder(order) {
      if (!['market', 'limit'].includes(order.type)) fail('UNSUPPORTED_ORDER', 'Firi supports Market and Limit orders.', 400);
      const raw = cleanUniSym(order.symbol).replace(/[-/]/g, '');
      const market = /(NOK|EUR)$/.test(raw) ? raw : `${raw}NOK`;
      const res = await call('/v2/orders', { method: 'POST', bodyObj: { market, type: order.side === 'sell' ? 'ask' : 'bid', amount: String(order.quantity), ...(order.type === 'limit' ? { price: String(order.limitPrice) } : {}) } });
      return { brokerOrderId: String(res?.id || order.clientOrderId), status: 'accepted', symbol: market, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) { await call(`/v2/orders/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' }); return { canceled: true, brokerOrderId }; },
  };
}

function createUpbitAdapter(creds, fetcher) {
  const host = 'https://api.upbit.com';
  async function call(path, { method = 'GET', query = '', bodyObj = null } = {}) {
    const qStr = bodyObj ? new URLSearchParams(bodyObj).toString() : query;
    const jwt = signUpbitJwt({ accessKey: creds.accessKey, secretKey: creds.secretKey, query: qStr });
    const res = await fetcher(`${host}${path}${query ? `?${query}` : ''}`, {
      method,
      headers: { Authorization: `Bearer ${jwt}`, Accept: 'application/json', ...(bodyObj ? { 'Content-Type': 'application/json' } : {}) },
      ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    const data = await readJsonResponse(res, 1_500_000);
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Upbit rejected Access Key or JWT signature.', 403);
    if (!res.ok) fail('BROKER_ORDER_REJECTED', `Upbit error: ${String(data?.error?.message || `HTTP ${res.status}`).slice(0, 140)}`, 422);
    return data;
  }
  return {
    async sync() {
      const [bal, open] = await Promise.all([call('/v1/accounts'), call('/v1/orders', { query: 'state=wait' }).catch(() => [])]);
      let cashKrw = 0;
      const positions = [];
      for (const b of (Array.isArray(bal) ? bal : [])) {
        const total = Number(b.balance ?? 0) + Number(b.locked ?? 0);
        if (!b.currency || !(total > 0)) continue;
        if (b.currency === 'KRW') cashKrw += total;
        positions.push({ symbol: b.currency === 'KRW' ? 'KRW' : `KRW-${b.currency}`, assetClass: 'crypto', quantity: String(total), averageEntryPrice: b.avg_buy_price ? String(b.avg_buy_price) : null, marketValue: b.currency === 'KRW' ? total.toFixed(0) : null, currency: 'KRW', source: 'Upbit', origin: 'broker_synchronized' });
      }
      const orders = (Array.isArray(open) ? open : []).map(o => ({ id: String(o.uuid), symbol: String(o.market || ''), side: o.side === 'ask' ? 'sell' : 'buy', quantity: String(o.volume ?? '0'), filledQuantity: String(o.executed_volume ?? '0'), type: String(o.ord_type || 'limit'), limitPrice: o.price ? String(o.price) : null, status: 'open', updatedAt: o.created_at || null }));
      return { accountId: `upb-${creds.accessKey.slice(0, 6)}`, accountLabel: `Upbit Live • KRW`, balances: { currency: 'KRW', cash: cashKrw.toFixed(0), equity: cashKrw.toFixed(0), buyingPower: cashKrw.toFixed(0), lastEquity: cashKrw.toFixed(0) }, positions, orders };
    },
    async placeOrder(order) {
      if (!['market', 'limit'].includes(order.type)) fail('UNSUPPORTED_ORDER', 'Upbit supports Market and Limit orders.', 400);
      const raw = cleanUniSym(order.symbol).replace('/', '-');
      const market = raw.includes('-') ? raw : `KRW-${raw}`;
      const bodyObj = { market, side: order.side === 'sell' ? 'ask' : 'bid', ord_type: order.type === 'limit' ? 'limit' : (order.side === 'sell' ? 'market' : 'price'), ...(order.type === 'limit' ? { volume: order.quantity, price: order.limitPrice } : order.side === 'sell' ? { volume: order.quantity } : { price: order.quantity }) };
      const res = await call('/v1/orders', { method: 'POST', bodyObj });
      return { brokerOrderId: String(res?.uuid || order.clientOrderId), status: String(res?.state || 'wait'), symbol: market, side: order.side, quantity: String(order.quantity), filledQuantity: '0', averageFillPrice: null };
    },
    async cancelOrder(brokerOrderId) { await call('/v1/order', { method: 'DELETE', query: `uuid=${encodeURIComponent(brokerOrderId)}` }); return { canceled: true, brokerOrderId }; },
  };
}

function createDydxAdapter(creds, fetcher) {
  const base = 'https://indexer.dydx.trade/v4';
  return {
    async sync() {
      const res = await fetcher(`${base}/addresses/${encodeURIComponent(creds.walletAddress)}/subaccountNumber/0`, { headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(10000) });
      if (!res.ok) fail('BROKER_UNAVAILABLE', `dYdX v4 indexer returned HTTP ${res.status}.`, 503);
      const data = await readJsonResponse(res, 1_500_000);
      const sub = data?.subaccount || {};
      const positions = Object.values(sub.openPerpetualPositions || {}).map(p => ({
        symbol: `${p.market}-PERP`, assetClass: 'crypto', quantity: String(p.size ?? '0'), marketValue: String(p.entryPrice ? (Math.abs(Number(p.size)) * Number(p.entryPrice)).toFixed(2) : '0'), averageEntryPrice: p.entryPrice != null ? String(p.entryPrice) : null, unrealizedPl: p.unrealizedPnl != null ? String(p.unrealizedPnl) : null, currency: 'USD', source: 'dYdX v4', origin: 'broker_synchronized',
      }));
      return { accountId: creds.walletAddress, accountLabel: `dYdX v4 • ${creds.walletAddress.slice(0, 8)}…${creds.walletAddress.slice(-4)}`, balances: { currency: 'USD', cash: String(sub.freeCollateral ?? '0'), equity: String(sub.equity ?? '0'), buyingPower: String(sub.freeCollateral ?? '0'), lastEquity: String(sub.equity ?? '0') }, positions, orders: [] };
    },
    async placeOrder() { fail('BROKER_READ_ONLY', 'dYdX v4 wallet sync is read-only (zero seed phrase requested).', 403); },
    async cancelOrder() { fail('BROKER_READ_ONLY', 'dYdX v4 sync is read-only.', 403); },
  };
}

function createPolymarketAdapter(creds, fetcher) {
  return {
    async sync() {
      const res = await fetcher(`https://data-api.polymarket.com/positions?user=${encodeURIComponent(creds.walletAddress)}`, { headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(10000) });
      if (!res.ok) fail('BROKER_UNAVAILABLE', `Polymarket returned HTTP ${res.status}.`, 503);
      const list = await readJsonResponse(res, 1_500_000);
      const positions = (Array.isArray(list) ? list : []).filter(p => Number(p.size ?? 0) > 0).map(p => ({
        symbol: String(p.slug || p.title || p.asset || 'POLY').slice(0, 24), name: p.title || null, assetClass: 'events', quantity: String(p.size), marketValue: String(Number(p.currentValue ?? 0).toFixed(2)), averageEntryPrice: p.avgPrice != null ? String(p.avgPrice) : null, currentPrice: p.curPrice != null ? String(p.curPrice) : null, unrealizedPl: p.cashPnl != null ? String(p.cashPnl) : null, currency: 'USD', source: 'Polymarket', origin: 'broker_synchronized',
      }));
      const total = positions.reduce((s, p) => s + Number(p.marketValue || 0), 0);
      return { accountId: creds.walletAddress, accountLabel: `Polymarket • ${creds.walletAddress.slice(0, 6)}…${creds.walletAddress.slice(-4)}`, balances: { currency: 'USD', cash: '0.00', equity: total.toFixed(2), buyingPower: '0.00', lastEquity: total.toFixed(2) }, positions, orders: [] };
    },
    async placeOrder() { fail('BROKER_READ_ONLY', 'Polymarket wallet sync is read-only (zero private key requested).', 403); },
    async cancelOrder() { fail('BROKER_READ_ONLY', 'Polymarket sync is read-only.', 403); },
  };
}

export function extractUniversalCredentials(adapter, body) {
  const reqStr = (k, label, max = 4096) => {
    const v = String(body[k] ?? '').trim();
    if (!v || v.length > max) fail('INVALID_CREDENTIALS', `Provide a valid ${label}.`, 400);
    return v;
  };
  const optStr = (k, max = 512) => {
    const v = String(body[k] ?? '').trim();
    return v ? v.slice(0, max) : '';
  };
  if (adapter === 'ibkr_web') {
    const gatewayUrl = optStr('gatewayUrl', 256);
    if (gatewayUrl) assertSafeHttpsBase(gatewayUrl, 'IBKR Web API URL');
    const accountId = optStr('accountId', 64);
    return { accessToken: reqStr('accessToken', 'IBKR Web API Bearer Token', 4096), ...(gatewayUrl ? { gatewayUrl } : {}), ...(accountId ? { accountId } : {}) };
  }
  if (adapter === 'nortivo_bridge') {
    const bridgeUrl = assertSafeHttpsBase(reqStr('bridgeUrl', 'Bridge HTTPS URL', 512), 'Bridge URL');
    const sharedSecret = reqStr('sharedSecret', 'HMAC-SHA256 Shared Secret', 512);
    const brokerLabel = optStr('brokerLabel', 64);
    return { bridgeUrl, sharedSecret, ...(brokerLabel ? { brokerLabel } : {}) };
  }
  if (adapter === 'yodlee' || adapter === 'vezgo' || adapter === 'wealthica') {
    return { accessToken: reqStr('accessToken', 'Access Token', 4096) };
  }
  if (adapter === 'flanks') {
    const portfolioId = optStr('portfolioId', 128);
    return { accessToken: reqStr('accessToken', 'Flanks Access Token', 4096), ...(portfolioId ? { portfolioId } : {}) };
  }
  if (adapter === 'saltedge') {
    return { appId: reqStr('appId', 'Salt Edge App-id', 128), secret: reqStr('secret', 'Salt Edge Secret', 256), connectionId: reqStr('connectionId', 'Salt Edge Connection ID', 128) };
  }
  if (adapter === 'kis') {
    const productCode = optStr('productCode', 8) || '01';
    return { appKey: reqStr('appKey', 'KIS App Key', 256), appSecret: reqStr('appSecret', 'KIS App Secret', 512), accountNo: reqStr('accountNo', 'KIS Account Number', 32), productCode };
  }
  if (adapter === 'tradovate') {
    const accountId = optStr('accountId', 64);
    return { accessToken: reqStr('accessToken', 'Tradovate Access Token', 4096), ...(accountId ? { accountId } : {}) };
  }
  if (adapter === 'topstepx') {
    const accountId = optStr('accountId', 64);
    return { jwtToken: reqStr('jwtToken', 'TopstepX JWT Token', 4096), ...(accountId ? { accountId } : {}) };
  }
  if (adapter === 'dxtrade') {
    const apiBaseUrl = assertSafeHttpsBase(reqStr('apiBaseUrl', 'DXtrade REST Base URL', 512), 'DXtrade URL');
    const accountCode = optStr('accountCode', 128);
    return { apiBaseUrl, sessionToken: reqStr('sessionToken', 'DXtrade Session Token', 2048), ...(accountCode ? { accountCode } : {}) };
  }
  if (adapter === 'kalshi') {
    const apiKeyId = reqStr('apiKeyId', 'Kalshi API Key ID', 128);
    const privateKeyPem = reqStr('privateKeyPem', 'Kalshi RSA Private Key PEM', 8192);
    signKalshiRsaPss({ timestampMs: '1700000000000', method: 'GET', path: '/trade-api/v2/portfolio/balance', privateKeyPem });
    return { apiKeyId, privateKeyPem };
  }
  if (adapter === 'deribit') {
    return { clientId: reqStr('clientId', 'Deribit Client ID', 128), clientSecret: reqStr('clientSecret', 'Deribit Client Secret', 256) };
  }
  if (adapter === 'crypto_com' || adapter === 'bitfinex' || adapter === 'bitvavo') {
    return { apiKey: reqStr('apiKey', 'API Key', 256), apiSecret: reqStr('apiSecret', 'API Secret', 512) };
  }
  if (adapter === 'firi') {
    return { apiKey: reqStr('apiKey', 'Firi Access Key', 256), clientId: reqStr('clientId', 'Firi Client ID', 128), apiSecret: reqStr('apiSecret', 'Firi API Secret', 512) };
  }
  if (adapter === 'upbit') {
    return { accessKey: reqStr('accessKey', 'Upbit Access Key', 256), secretKey: reqStr('secretKey', 'Upbit Secret Key', 256) };
  }
  if (adapter === 'dydx') {
    const walletAddress = reqStr('walletAddress', 'dYdX Address', 80);
    if (!/^dydx1[a-z0-9]{30,60}$/.test(walletAddress)) fail('INVALID_CREDENTIALS', 'Enter a valid dYdX v4 address (dydx1...).', 400);
    return { walletAddress };
  }
  if (adapter === 'polymarket') {
    const walletAddress = reqStr('walletAddress', 'Polymarket 0x Address', 64);
    if (!/^0x[a-fA-F0-9]{40}$/.test(walletAddress)) fail('INVALID_CREDENTIALS', 'Enter a valid 42-character 0x Polygon wallet address.', 400);
    return { walletAddress };
  }
  return null;
}

export function createUniversalAdapter(adapter, creds, mode, fetcher, clock) {
  if (adapter === 'ibkr_web') return createIbkrWebAdapter(creds, mode, fetcher);
  if (adapter === 'nortivo_bridge') return createNortivoBridgeAdapter(creds, mode, fetcher, clock);
  if (adapter === 'yodlee') return createYodleeAdapter(creds, mode, fetcher);
  if (adapter === 'flanks') return createFlanksAdapter(creds, fetcher);
  if (adapter === 'saltedge') return createSaltEdgeAdapter(creds, fetcher);
  if (adapter === 'vezgo') return createVezgoAdapter(creds, fetcher);
  if (adapter === 'wealthica') return createWealthicaAdapter(creds, fetcher);
  if (adapter === 'kis') return createKisAdapter(creds, mode, fetcher);
  if (adapter === 'tradovate') return createTradovateAdapter(creds, mode, fetcher);
  if (adapter === 'topstepx') return createTopstepXAdapter(creds, fetcher);
  if (adapter === 'dxtrade') return createDxtradeAdapter(creds, mode, fetcher);
  if (adapter === 'kalshi') return createKalshiAdapter(creds, mode, fetcher, clock);
  if (adapter === 'deribit') return createDeribitAdapter(creds, mode, fetcher);
  if (adapter === 'crypto_com') return createCryptoComAdapter(creds, fetcher, clock);
  if (adapter === 'bitfinex') return createBitfinexAdapter(creds, fetcher, clock);
  if (adapter === 'bitvavo') return createBitvavoAdapter(creds, fetcher, clock);
  if (adapter === 'firi') return createFiriAdapter(creds, fetcher, clock);
  if (adapter === 'upbit') return createUpbitAdapter(creds, fetcher);
  if (adapter === 'dydx') return createDydxAdapter(creds, fetcher);
  if (adapter === 'polymarket') return createPolymarketAdapter(creds, fetcher);
  return null;
}
