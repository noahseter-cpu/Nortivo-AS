// Multi-Broker Direct Connection & Execution Hub for Nortivo Terminal Pro.
// Supports real live/paper holdings sync + real Buy / Sell / Stop / Limit / Cancel execution across 31 official APIs & cloud bridges:
//   Stocks, ETFs & Options:
//     - Trading 212, Alpaca, Charles Schwab, TradeStation, tastytrade, Tradier, Public.com, Saxo Bank, Questrade, Zerodha Kite, IBKR Flex
//   Universal Bridges (13,000+ Brokers & Banks):
//     - SnapTrade (Robinhood Stocks, Fidelity, Schwab, Webull, E*TRADE, Wealthsimple & 20+ brokers)
//     - Plaid Investments (12,000+ US/CA/UK/EU banks & brokerages)
//     - MetaApi Cloud (1,000+ MetaTrader 4 & 5 FX/CFD/Prop brokers: FTMO, IC Markets, Pepperstone, XM, Exness, etc.)
//   FX & CFDs:
//     - OANDA v20 (Practice & Live), IG Markets (Demo & Live)
//   Crypto & On-Chain:
//     - Robinhood Crypto, Coinbase Advanced, Gemini, Binance.US, Binance Global, Kraken Pro, OKX, Bybit, Bitget, KuCoin, Gate.io, MEXC, Bitstamp, Revolut X, Hyperliquid
//
// All credentials are encrypted at rest with AES-256-GCM (never returned to the browser, never logged).
import crypto from 'node:crypto';
import { fail, commandDigest } from '../terminal/security.mjs';
import { change, owned, updateRecord, requestId, readJsonResponse } from './providers-core.mjs';
import { liveRelease } from './broker-release.mjs';
import { isOwnerContext } from './owner.mjs';
import { parseFlexAnswer, parseFlexStatement } from './ibkr-flex.mjs';
import {
  GLOBAL_BROKERS,
  extractGlobalCredentials,
  createGlobalAdapter,
  signBitgetRequest,
  signKucoinRequest,
  signGateIoRequest,
  signBitstampV2,
} from './broker-adapters-global.mjs';
import {
  STOCK_BROKERS_EXT,
  extractStockExtCredentials,
  createStockExtAdapter,
  signEtradeOAuth1,
  signWebullOpenApi,
} from './broker-adapters-stocks.mjs';
import {
  UNIVERSAL_BROKERS,
  extractUniversalCredentials,
  createUniversalAdapter,
  signNortivoBridgeRequest,
  signKalshiRsaPss,
  signBitvavoRequest,
  signFiriRequest,
  signCryptoComRequest,
  signBitfinexRequest,
  signUpbitJwt,
  assertSafeHttpsBase,
} from './broker-adapters-universal.mjs';

export {
  signBitgetRequest, signKucoinRequest, signGateIoRequest, signBitstampV2,
  signEtradeOAuth1, signWebullOpenApi,
  signNortivoBridgeRequest, signKalshiRsaPss, signBitvavoRequest, signFiriRequest,
  signCryptoComRequest, signBitfinexRequest, signUpbitJwt, assertSafeHttpsBase,
};

const CORE_BROKERS = Object.freeze([
  {
    id: 'trading212',
    name: 'Trading 212',
    badge: 'T212',
    category: 'stocks',
    usSupported: false,
    assetClasses: ['stocks', 'etfs'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'US & EU Stocks · EU / NO / UK Accounts',
    manageUrl: 'https://app.trading212.com/',
    fields: [
      { name: 'apiKey', label: 'Trading 212 API Key', secret: false, placeholder: 'API Key from Settings → API' },
      { name: 'apiSecret', label: 'Trading 212 API Secret (optional for legacy keys)', secret: true, optional: true, placeholder: 'API Secret from Settings → API' },
    ],
    guide: 'Connect your Trading 212 Practice or Live account with your API key and secret from Settings → API.',
  },
  {
    id: 'robinhood_crypto',
    name: 'Robinhood (Crypto API)',
    badge: 'RH',
    category: 'crypto',
    usSupported: true,
    assetClasses: ['crypto'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'US & EU / Global',
    manageUrl: 'https://robinhood.com/account/crypto',
    fields: [
      { name: 'apiKey', label: 'Robinhood Crypto API Key', secret: false, placeholder: 'rh-api-...' },
      { name: 'privateKey', label: 'Ed25519 Private Key (Base64 seed or PKCS8 PEM)', secret: true, multiline: true, placeholder: 'Base64 32-byte seed from Robinhood docs OR -----BEGIN PRIVATE KEY-----' },
    ],
    guide: 'Open Robinhood Web → Crypto API Credentials → Add Key with your Ed25519 public key. Paste your rh-api-... key and matching Ed25519 private key (either raw Base64 seed or PKCS8 PEM). For Robinhood Stocks & Options, connect via SnapTrade Universal or instant CSV sync.',
  },
  {
    id: 'alpaca_key',
    name: 'Alpaca',
    badge: 'ALP',
    category: 'stocks',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'crypto'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'US & Global',
    manageUrl: 'https://app.alpaca.markets/',
    fields: [
      { name: 'apiKey', label: 'API Key ID', secret: false, placeholder: 'PK... (Paper) or AK... (Live)' },
      { name: 'apiSecret', label: 'API Secret Key', secret: true, placeholder: 'Secret generated in Alpaca Dashboard' },
    ],
    guide: 'Open Alpaca Dashboard → API Keys → Generate New Key. Choose Paper for free $100k simulated US stocks/ETFs/crypto or Live for funded US & international accounts.',
  },
  {
    id: 'tastytrade',
    name: 'tastytrade',
    badge: 'TT',
    category: 'stocks',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'options', 'crypto'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'US & Global',
    manageUrl: 'https://my.tastytrade.com/',
    fields: [
      { name: 'clientId', label: 'OAuth Client ID', secret: false, placeholder: 'Client ID from Manage → Profile → API → OAuth' },
      { name: 'clientSecret', label: 'OAuth Client Secret', secret: true, placeholder: 'Client Secret from OAuth Application' },
      { name: 'refreshToken', label: 'OAuth Refresh Token', secret: true, placeholder: 'Personal grant refresh token (requires 2FA)' },
      { name: 'accountNumber', label: 'Account Number (optional · auto-detected)', secret: false, optional: true, placeholder: 'Leave blank to use your primary account' },
    ],
    guide: 'Open tastytrade → Manage → My Profile → API → OAuth Applications (or Certification Sandbox for Paper). Create a client with read + trade scopes and paste Client ID, Client Secret, and Personal Grant Refresh Token.',
  },
  {
    id: 'tradier',
    name: 'Tradier',
    badge: 'TRD',
    category: 'stocks',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'options'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'US & Global',
    manageUrl: 'https://dash.tradier.com/settings/api',
    fields: [
      { name: 'accessToken', label: 'Tradier API Access Token', secret: true, placeholder: 'Sandbox or Live Bearer access token' },
      { name: 'accountId', label: 'Account ID (optional · auto-detected)', secret: false, optional: true, placeholder: 'e.g. VA000001 (leave blank to auto-detect)' },
    ],
    guide: 'Open Tradier Dashboard → Settings → API Access. Copy your Sandbox token for free paper equity trading or your Production token for live US accounts.',
  },
  {
    id: 'public_com',
    name: 'Public.com',
    badge: 'PUB',
    category: 'stocks',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'crypto'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'US',
    manageUrl: 'https://public.com/settings/api',
    fields: [
      { name: 'apiSecret', label: 'Public Personal API Secret', secret: true, placeholder: 'Secret key from Public.com → Settings → API' },
      { name: 'accountId', label: 'Account ID (optional · auto-detected)', secret: false, optional: true, placeholder: 'Leave blank to use your primary brokerage account' },
    ],
    guide: 'Open Public.com → Settings → API → Generate Secret Key. Nortivo exchanges your secret for a short-lived Bearer JWT per request for real holdings sync and order routing.',
  },
  {
    id: 'snaptrade',
    name: 'SnapTrade Universal (20+ Brokers)',
    badge: 'ST',
    category: 'universal',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'options', 'crypto'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'US / Canada / Global (20+ Brokers)',
    manageUrl: 'https://app.snaptrade.com/',
    fields: [
      { name: 'userId', label: 'SnapTrade User ID', secret: false, placeholder: 'Registered SnapTrade userId' },
      { name: 'userSecret', label: 'SnapTrade User Secret', secret: true, placeholder: 'User secret returned by SnapTrade' },
      { name: 'clientId', label: 'SnapTrade Client ID (optional if workspace-configured)', secret: false, optional: true, placeholder: 'Client ID from SnapTrade Dashboard' },
      { name: 'consumerKey', label: 'SnapTrade Consumer Key (optional if workspace-configured)', secret: true, optional: true, placeholder: 'Consumer Key from SnapTrade Dashboard' },
      { name: 'accountId', label: 'Specific Account ID (optional)', secret: false, optional: true, placeholder: 'Leave blank to auto-select your first linked account' },
    ],
    guide: 'Connect Robinhood Stocks/Options, Fidelity, Charles Schwab, Webull, E*TRADE, Questrade, Wealthsimple, or Vanguard via SnapTrade API v1. Holdings sync across all 20+ brokers; live Buy/Sell executes wherever your brokerage permits API execution.',
  },
  {
    id: 'coinbase',
    name: 'Coinbase Advanced',
    badge: 'CB',
    category: 'crypto',
    usSupported: true,
    assetClasses: ['crypto'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop_limit'],
    region: 'US / Europe / Global',
    manageUrl: 'https://portal.cdp.coinbase.com/access/api',
    fields: [
      { name: 'apiKeyName', label: 'CDP API Key Name', secret: false, placeholder: 'organizations/.../apiKeys/... or key UUID' },
      { name: 'privateKeyPem', label: 'CDP Private Key (ES256 EC or Ed25519 PEM)', secret: true, multiline: true, placeholder: '-----BEGIN EC PRIVATE KEY----- ...' },
    ],
    guide: 'Open Coinbase Developer Platform → API Keys → Create API Key with View + Trade permissions (never enable Transfer). Paste the Key Name and EC/Ed25519 PEM private key.',
  },
  {
    id: 'gemini',
    name: 'Gemini Exchange',
    badge: 'GEM',
    category: 'crypto',
    usSupported: true,
    assetClasses: ['crypto'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop_limit'],
    region: 'US (All 50 States) / EU / NO / UK',
    manageUrl: 'https://exchange.gemini.com/settings/api',
    fields: [
      { name: 'apiKey', label: 'Gemini API Key', secret: false, placeholder: 'account-... (Sandbox or Production)' },
      { name: 'apiSecret', label: 'Gemini API Secret', secret: true, placeholder: 'HMAC-SHA384 API Secret' },
    ],
    guide: 'Regulated across all 50 US states, EU, Norway & UK. Create a Trader + Auditor API key (disable Fund Management) at exchange.gemini.com or exchange.sandbox.gemini.com (free Paper Sandbox).',
  },
  {
    id: 'binance_us',
    name: 'Binance.US',
    badge: 'BNUS',
    category: 'crypto',
    usSupported: true,
    assetClasses: ['crypto'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop_limit'],
    region: 'US',
    manageUrl: 'https://www.binance.us/usercenter/settings/api-management',
    fields: [
      { name: 'apiKey', label: 'Binance.US API Key', secret: false, placeholder: 'API Key from Binance.US' },
      { name: 'apiSecret', label: 'Binance.US Secret Key', secret: true, placeholder: 'HMAC-SHA256 Secret Key' },
    ],
    guide: 'Official Binance.US endpoint (api.binance.us) built specifically for US residents. Create an API key with Enable Reading + Spot Trading (keep Withdrawals disabled).',
  },
  {
    id: 'binance',
    name: 'Binance (Global)',
    badge: 'BN',
    category: 'crypto',
    usSupported: false,
    assetClasses: ['crypto'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop_limit'],
    region: 'Global / EU (Use Binance.US for US)',
    manageUrl: 'https://www.binance.com/en/my/settings/api-management',
    fields: [
      { name: 'apiKey', label: 'Binance API Key', secret: false, placeholder: 'API Key (Spot Testnet or Global Live)' },
      { name: 'apiSecret', label: 'Binance Secret Key', secret: true, placeholder: 'HMAC-SHA256 Secret Key' },
    ],
    guide: 'Use testnet.binance.vision keys for free Paper trading or Binance.com Global keys with Reading + Spot Trading (US residents: select Binance.US instead).',
  },
  {
    id: 'kraken',
    name: 'Kraken Pro',
    badge: 'KRK',
    category: 'crypto',
    usSupported: true,
    assetClasses: ['crypto'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit', 'stop', 'stop_limit'],
    region: 'US / Europe / Global',
    manageUrl: 'https://pro.kraken.com/',
    fields: [
      { name: 'apiKey', label: 'Kraken API Key', secret: false, placeholder: 'Public API Key from Kraken Pro' },
      { name: 'apiSecret', label: 'Kraken Private Key (Base64)', secret: true, placeholder: 'Private key from Kraken Pro' },
    ],
    guide: 'Open Kraken Pro → Settings → API → Create API key with Query Funds, Query Open Orders, and Create & Modify Orders permissions (leave Withdraw disabled).',
  },
  {
    id: 'okx',
    name: 'OKX Spot',
    badge: 'OKX',
    category: 'crypto',
    usSupported: true,
    assetClasses: ['crypto'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit'],
    region: 'US / Europe / Global',
    manageUrl: 'https://www.okx.com/account/my-api',
    fields: [
      { name: 'apiKey', label: 'OKX API Key', secret: false, placeholder: 'API Key from OKX' },
      { name: 'apiSecret', label: 'OKX Secret Key', secret: true, placeholder: 'Secret Key' },
      { name: 'passphrase', label: 'API Passphrase', secret: true, placeholder: 'Passphrase set when creating key' },
    ],
    guide: 'Create an OKX API v5 key with Read + Trade permissions (disable Withdraw). Choose Paper/Demo to route automatically to OKX Simulated Trading (x-simulated-trading: 1).',
  },
  {
    id: 'bybit',
    name: 'Bybit Spot V5',
    badge: 'BYB',
    category: 'crypto',
    usSupported: false,
    assetClasses: ['crypto'],
    modes: ['paper', 'live'],
    canTrade: true,
    orderTypes: ['market', 'limit'],
    region: 'Global / EU (Non-US Accounts)',
    manageUrl: 'https://www.bybit.com/app/user/api-management',
    fields: [
      { name: 'apiKey', label: 'Bybit API Key', secret: false, placeholder: 'API Key (Testnet or Mainnet)' },
      { name: 'apiSecret', label: 'Bybit Secret Key', secret: true, placeholder: 'Secret Key' },
    ],
    guide: 'Create a Bybit V5 Unified Trading API key with Read + Spot Trade permissions (disable Withdraw). Select Paper for testnet.bybit.com or Live for mainnet (Bybit does not onboard US residents).',
  },
  {
    id: 'revolut_x',
    name: 'Revolut X (Crypto)',
    badge: 'RVX',
    category: 'crypto',
    usSupported: false,
    assetClasses: ['crypto'],
    modes: ['live'],
    canTrade: true,
    orderTypes: ['market', 'limit'],
    region: 'EU / Norway / UK Accounts',
    manageUrl: 'https://exchange.revolut.com/',
    fields: [
      { name: 'apiKey', label: 'Revolut X API Key (64 chars)', secret: false, placeholder: '64-character API key from Revolut X' },
      { name: 'privateKeyPem', label: 'Ed25519 Private Key (PEM)', secret: true, multiline: true, placeholder: '-----BEGIN PRIVATE KEY----- ...' },
    ],
    guide: 'Revolut X exchange accounts are offered by Revolut in UK/EEA/Norway. Upload your Ed25519 public key in Settings → API Keys and paste the 64-char API key + PKCS8 private key here.',
  },
  {
    id: 'ibkr_flex',
    name: 'Interactive Brokers (Flex)',
    badge: 'IBKR',
    category: 'stocks',
    usSupported: true,
    assetClasses: ['stocks', 'etfs', 'bonds', 'options', 'futures'],
    modes: ['live'],
    canTrade: false,
    orderTypes: [],
    region: 'US / Oslo Børs / EU / Global',
    manageUrl: 'https://portal.interactivebrokers.com/',
    fields: [
      { name: 'flexToken', label: 'Flex Web Service Token', secret: true, placeholder: 'Token from Performance & Reports → Flex Queries' },
      { name: 'queryId', label: 'Flex Query ID', secret: false, placeholder: 'Numeric Query ID (e.g. 123456)' },
    ],
    guide: 'In IBKR Client Portal → Performance & Reports → Flex Queries, enable Flex Web Service, copy your token, and create an Activity Flex Query including Account Information, Cash Report, and Open Positions.',
  },
]);

export const DIRECT_BROKERS = Object.freeze([...CORE_BROKERS, ...STOCK_BROKERS_EXT, ...UNIVERSAL_BROKERS, ...GLOBAL_BROKERS]);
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
    badge: meta.badge || 'BRK',
    category: meta.category || 'stocks',
    adapter: value.adapter,
    mode: value.mode,
    canTrade: meta.canTrade === true,
    orderTypes: meta.orderTypes || ['market', 'limit'],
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

function cleanSymbol(raw, { allowSlash = true, allowColon = false } = {}) {
  const s = String(raw || '').trim().toUpperCase();
  const re = allowColon
    ? (allowSlash ? /^[A-Z0-9][A-Z0-9.:/_-]{0,39}$/ : /^[A-Z0-9][A-Z0-9.:_-]{0,39}$/)
    : (allowSlash ? /^[A-Z0-9][A-Z0-9./_-]{0,39}$/ : /^[A-Z0-9][A-Z0-9._-]{0,39}$/);
  if (!re.test(s)) fail('INVALID_SYMBOL', 'Enter a valid ticker or trading pair (e.g. AAPL, NVDA, EUR_USD, BTC-USD).', 400);
  return s;
}

function cleanPositiveNumber(raw, label) {
  const str = String(raw ?? '').trim();
  if (!/^\d+(?:\.\d{1,8})?$/.test(str) || !(Number(str) > 0)) {
    fail('INVALID_AMOUNT', `Enter a positive ${label}.`, 400);
  }
  return str;
}

function deterministicUuid(seed) {
  const h = crypto.createHash('sha256').update(String(seed)).digest();
  h[6] = (h[6] & 0x0f) | 0x40;
  h[8] = (h[8] & 0x3f) | 0x80;
  const hex = h.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function toArray(value) {
  if (Array.isArray(value)) return value;
  return value && typeof value === 'object' ? [value] : [];
}

function parseEd25519Key(rawKey, label = 'Ed25519 private key') {
  const cleaned = String(rawKey || '').trim().replace(/\\n/g, '\n');
  if (!cleaned) fail('INVALID_PRIVATE_KEY', `Paste a valid ${label}.`, 400);
  if (cleaned.includes('BEGIN')) {
    try {
      const keyObj = crypto.createPrivateKey({ key: cleaned, format: 'pem' });
      if (keyObj.asymmetricKeyType !== 'ed25519') {
        fail('INVALID_PRIVATE_KEY', `${label} must be an Ed25519 key.`, 400);
      }
      return keyObj;
    } catch (e) {
      if (e.code === 'INVALID_PRIVATE_KEY') throw e;
      fail('INVALID_PRIVATE_KEY', `Could not parse PEM ${label}.`, 400);
    }
  }
  // Support raw 32-byte (or 64-byte NaCl keypair) Base64 Ed25519 seed used by Robinhood official docs
  try {
    const raw = Buffer.from(cleaned.replace(/\s+/g, ''), 'base64');
    const seed = raw.length === 32 ? raw : raw.length === 64 ? raw.subarray(0, 32) : null;
    if (!seed) throw new Error('length');
    const pkcs8Prefix = Buffer.from('302e020100300506032b657004220420', 'hex');
    return crypto.createPrivateKey({ key: Buffer.concat([pkcs8Prefix, seed]), format: 'der', type: 'pkcs8' });
  } catch {
    fail('INVALID_PRIVATE_KEY', `Paste a valid Base64 32-byte Ed25519 seed or PKCS8 PEM ${label}.`, 400);
  }
}

function base64Url(input) {
  return Buffer.from(input).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function normalizeSpotPair(symbol, defaultQuote = 'USDT') {
  const clean = cleanSymbol(symbol).replace(/[-/]/g, '');
  if (/(USDT|USDC|USD|EUR|GBP|BTC|ETH)$/.test(clean) && clean.length > 4) {
    if (defaultQuote === 'USDT' && clean.endsWith('USD') && !clean.endsWith('BUSD') && !clean.endsWith('TUSD')) {
      return `${clean.slice(0, -3)}USDT`;
    }
    return clean;
  }
  return `${clean}${defaultQuote}`;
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
          stopPrice: o.stop_price ?? null,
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
        ...(order.limitPrice ? { limit_price: order.limitPrice } : {}),
        ...(order.stopPrice ? { stop_price: order.stopPrice } : {}),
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

// ---- Adapter 2: Trading 212 Public API v0 (HTTP Basic Auth + Legacy Key, Practice & Live) ----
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

export function trading212AuthHeader(creds) {
  if (creds.apiSecret) {
    return `Basic ${Buffer.from(`${creds.apiKey}:${creds.apiSecret}`, 'utf8').toString('base64')}`;
  }
  return creds.apiKey;
}

function createTrading212Adapter(creds, mode, fetcher) {
  const base = mode === 'live' ? 'https://live.trading212.com/api/v0' : 'https://demo.trading212.com/api/v0';
  const headers = { Authorization: trading212AuthHeader(creds), Accept: 'application/json' };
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
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Trading 212 rejected credentials. Enter both API Key + API Secret (Basic Auth) and verify Practice vs Live mode.', 403);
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
          stopPrice: o.stopPrice != null ? String(o.stopPrice) : null,
          status: String(o.status || 'open').toLowerCase(),
          updatedAt: o.dateModified || o.dateCreated || null,
        })),
      };
    },
    async placeOrder(order) {
      const ticker = toTrading212Ticker(order.symbol);
      const signedQty = order.side === 'sell' ? -Number(order.quantity) : Number(order.quantity);
      const tif = String(order.timeInForce || 'day').toUpperCase() === 'GTC' ? 'GOOD_TILL_CANCEL' : 'DAY';
      let path = '/equity/orders/market';
      let body = { ticker, quantity: signedQty };
      if (order.type === 'limit') {
        path = '/equity/orders/limit';
        body = { ticker, quantity: signedQty, limitPrice: Number(order.limitPrice), timeValidity: tif };
      } else if (order.type === 'stop') {
        path = '/equity/orders/stop';
        body = { ticker, quantity: signedQty, stopPrice: Number(order.stopPrice), timeValidity: tif };
      } else if (order.type === 'stop_limit') {
        path = '/equity/orders/stop_limit';
        body = { ticker, quantity: signedQty, stopPrice: Number(order.stopPrice), limitPrice: Number(order.limitPrice), timeValidity: tif };
      }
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

// ---- Adapter 3: Robinhood Official Crypto Trading API v1 (Ed25519 Signed) ----
export function signRobinhoodCryptoRequest({ apiKey, timestamp, path, method, body = '', privateKey }) {
  const keyObj = parseEd25519Key(privateKey, 'Robinhood Ed25519 private key');
  const message = `${apiKey}${timestamp}${path}${method.toUpperCase()}${body}`;
  return crypto.sign(null, Buffer.from(message, 'utf8'), keyObj).toString('base64');
}

function createRobinhoodCryptoAdapter(creds, fetcher, clock) {
  const host = 'https://trading.robinhood.com';
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    const timestamp = String(Math.floor(clock() / 1000));
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
    const sig = signRobinhoodCryptoRequest({ apiKey: creds.apiKey, timestamp, path, method, body: bodyStr, privateKey: creds.privateKey });
    let res;
    try {
      res = await fetcher(`${host}${path}`, {
        method,
        headers: {
          'x-api-key': creds.apiKey,
          'x-timestamp': timestamp,
          'x-signature': sig,
          Accept: 'application/json',
          ...(bodyStr ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(bodyStr ? { body: bodyStr } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Robinhood Crypto API did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Robinhood rejected the API key or Ed25519 signature.', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.errors?.[0]?.detail || j?.detail || j?.message || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `Robinhood rejected the order: ${String(detail).slice(0, 140)}` : 'Robinhood rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Robinhood Crypto API returned HTTP ${res.status}.`, 503);
    if (res.status === 204) return { accepted: true };
    return readJsonResponse(res, 1_000_000);
  }
  return {
    async sync() {
      const [account, holdingsRes, ordersRes] = await Promise.all([
        call('/api/v1/crypto/trading/accounts/'),
        call('/api/v1/crypto/trading/holdings/'),
        call('/api/v1/crypto/trading/orders/?state=open').catch(() => ({ results: [] })),
      ]);
      const buyingPower = String(account?.buying_power ?? '0');
      const currency = account?.buying_power_currency || 'USD';
      const holdings = Array.isArray(holdingsRes?.results) ? holdingsRes.results : (Array.isArray(holdingsRes) ? holdingsRes : []);
      const positions = holdings
        .filter(h => Number(h.total_quantity ?? 0) > 0)
        .map(h => {
          const code = String(h.asset_code || '').toUpperCase();
          return {
            symbol: code === 'USD' || code === 'USDC' ? code : `${code}-USD`,
            assetClass: 'crypto',
            quantity: String(h.total_quantity),
            available: String(h.quantity_available_for_trading ?? h.total_quantity),
            marketValue: null,
            averageEntryPrice: null,
            currency,
            source: 'Robinhood Crypto',
            origin: 'broker_synchronized',
          };
        });
      const open = Array.isArray(ordersRes?.results) ? ordersRes.results : [];
      return {
        accountId: String(account?.account_number || `rh-${creds.apiKey.slice(-6)}`),
        accountLabel: `Robinhood Crypto • ${String(account?.account_number || creds.apiKey).slice(-6)}`,
        balances: {
          currency,
          cash: buyingPower,
          equity: buyingPower,
          buyingPower,
          lastEquity: buyingPower,
        },
        positions,
        orders: open.map(o => ({
          id: String(o.id),
          clientOrderId: o.client_order_id || null,
          symbol: o.symbol || '',
          side: String(o.side || 'buy').toLowerCase(),
          quantity: String(o.market_order_config?.asset_quantity ?? o.limit_order_config?.asset_quantity ?? o.stop_loss_order_config?.asset_quantity ?? o.stop_limit_order_config?.asset_quantity ?? '0'),
          filledQuantity: String(o.filled_asset_quantity ?? '0'),
          type: String(o.type || 'market').toLowerCase(),
          limitPrice: o.limit_order_config?.limit_price ?? o.stop_limit_order_config?.limit_price ?? null,
          stopPrice: o.stop_loss_order_config?.stop_price ?? o.stop_limit_order_config?.stop_price ?? null,
          status: String(o.state || 'open').toLowerCase(),
          updatedAt: o.updated_at || o.created_at || null,
        })),
      };
    },
    async placeOrder(order) {
      const rawSym = cleanSymbol(order.symbol).replace('/', '-');
      const symbol = rawSym.includes('-') ? rawSym : `${rawSym}-USD`;
      const clientOrderId = deterministicUuid(order.clientOrderId);
      const tif = String(order.timeInForce || 'gtc').toLowerCase() === 'day' ? 'gfd' : 'gtc';
      const bodyObj = {
        client_order_id: clientOrderId,
        side: order.side,
        symbol,
        type: order.type === 'stop' ? 'stop_loss' : order.type,
      };
      if (order.type === 'market') {
        bodyObj.market_order_config = { asset_quantity: order.quantity };
      } else if (order.type === 'limit') {
        bodyObj.limit_order_config = { asset_quantity: order.quantity, limit_price: order.limitPrice, time_in_force: tif };
      } else if (order.type === 'stop') {
        bodyObj.stop_loss_order_config = { asset_quantity: order.quantity, stop_price: order.stopPrice, time_in_force: tif };
      } else if (order.type === 'stop_limit') {
        bodyObj.stop_limit_order_config = { asset_quantity: order.quantity, stop_price: order.stopPrice, limit_price: order.limitPrice, time_in_force: tif };
      }
      const placed = await call('/api/v1/crypto/trading/orders/', { method: 'POST', bodyObj });
      return {
        brokerOrderId: String(placed.id || clientOrderId),
        status: String(placed.state || 'open').toLowerCase(),
        symbol: placed.symbol || symbol,
        side: order.side,
        quantity: String(order.quantity),
        filledQuantity: String(placed.filled_asset_quantity ?? '0'),
        averageFillPrice: placed.average_price ?? null,
      };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^[A-Za-z0-9_-]{4,80}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Robinhood order ID.', 400);
      await call(`/api/v1/crypto/trading/orders/${encodeURIComponent(brokerOrderId)}/cancel/`, { method: 'POST' });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter 4: Tradier Brokerage API v1 (Sandbox Paper & Live US Stocks/ETFs/Options) ----
function createTradierAdapter(creds, mode, fetcher) {
  const base = mode === 'live' ? 'https://api.tradier.com/v1' : 'https://sandbox.tradier.com/v1';
  const headers = { Authorization: `Bearer ${creds.accessToken}`, Accept: 'application/json' };
  async function call(path, { method = 'GET', form = null } = {}) {
    let res;
    try {
      res = await fetcher(`${base}${path}`, {
        method,
        headers: form ? { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' } : headers,
        ...(form ? { body: new URLSearchParams(form).toString() } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Tradier did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Tradier rejected the access token. Verify Sandbox (Paper) vs Production (Live).', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.errors?.error || j?.fault?.faultstring || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `Tradier rejected the order: ${String(detail).slice(0, 140)}` : 'Tradier rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Tradier returned HTTP ${res.status}.`, 503);
    return readJsonResponse(res, 1_000_000);
  }
  async function resolveAccountId() {
    if (creds.accountId) return creds.accountId;
    const prof = await call('/user/profile');
    const accounts = toArray(prof?.profile?.account);
    const chosen = accounts.find(a => String(a.status || '').toLowerCase() === 'active') || accounts[0];
    if (!chosen?.account_number) fail('BROKER_ACCOUNT_INELIGIBLE', 'No active Tradier account was found for this token.', 403);
    return String(chosen.account_number);
  }
  return {
    async sync() {
      const accountId = await resolveAccountId();
      const [balRes, posRes, ordRes] = await Promise.all([
        call(`/accounts/${encodeURIComponent(accountId)}/balances`),
        call(`/accounts/${encodeURIComponent(accountId)}/positions`),
        call(`/accounts/${encodeURIComponent(accountId)}/orders`).catch(() => ({ orders: null })),
      ]);
      const bal = balRes?.balances || {};
      const cash = bal.total_cash ?? bal.cash?.cash_available ?? bal.margin?.cash_available ?? 0;
      const equity = bal.total_equity ?? bal.equity ?? cash;
      const buyingPower = bal.margin?.stock_buying_power ?? bal.cash?.cash_available ?? cash;
      const positions = toArray(posRes?.positions?.position).map(p => {
        const qty = Number(p.quantity ?? 0);
        const cost = Number(p.cost_basis ?? 0);
        return {
          symbol: String(p.symbol || ''),
          assetClass: 'us_equity',
          quantity: String(qty),
          marketValue: String(cost.toFixed(2)),
          averageEntryPrice: qty ? String((cost / qty).toFixed(4)) : '0',
          currentPrice: null,
          currency: 'USD',
          source: `Tradier ${mode}`,
          origin: 'broker_synchronized',
        };
      });
      const openStates = new Set(['open', 'pending', 'partially_filled']);
      const orders = toArray(ordRes?.orders?.order)
        .filter(o => openStates.has(String(o.status || '').toLowerCase()))
        .map(o => ({
          id: String(o.id),
          symbol: String(o.symbol || ''),
          side: String(o.side || 'buy').toLowerCase(),
          quantity: String(o.quantity ?? '0'),
          filledQuantity: String(o.exec_quantity ?? '0'),
          type: String(o.type || 'market').toLowerCase(),
          limitPrice: o.price != null ? String(o.price) : null,
          stopPrice: o.stop_price != null ? String(o.stop_price) : null,
          status: String(o.status || 'open').toLowerCase(),
          updatedAt: o.transaction_date || o.create_date || null,
        }));
      return {
        accountId,
        accountLabel: `Tradier ${mode === 'live' ? 'Live' : 'Sandbox'} • ${accountId.slice(-6)}`,
        balances: {
          currency: 'USD',
          cash: String(cash),
          equity: String(equity),
          buyingPower: String(buyingPower),
          lastEquity: String(equity),
        },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      const accountId = await resolveAccountId();
      const symbol = cleanSymbol(order.symbol, { allowSlash: false });
      const form = {
        class: 'equity',
        symbol,
        side: order.side,
        quantity: order.quantity,
        type: order.type,
        duration: String(order.timeInForce || 'day').toLowerCase() === 'gtc' ? 'gtc' : 'day',
        tag: order.clientOrderId.slice(0, 32),
        ...(order.limitPrice ? { price: order.limitPrice } : {}),
        ...(order.stopPrice ? { stop: order.stopPrice } : {}),
      };
      const res = await call(`/accounts/${encodeURIComponent(accountId)}/orders`, { method: 'POST', form });
      const ord = res?.order || {};
      if (!ord.id) fail('BROKER_ORDER_REJECTED', 'Tradier did not confirm an order ID.', 422);
      return {
        brokerOrderId: String(ord.id),
        status: String(ord.status || 'ok').toLowerCase(),
        symbol,
        side: order.side,
        quantity: String(order.quantity),
        filledQuantity: '0',
        averageFillPrice: null,
      };
    },
    async cancelOrder(brokerOrderId) {
      const accountId = await resolveAccountId();
      if (!/^\d{1,24}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Tradier order ID.', 400);
      await call(`/accounts/${encodeURIComponent(accountId)}/orders/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId: String(brokerOrderId) };
    },
  };
}

// ---- Adapter 5: Public.com Trading API (US Stocks, ETFs & Crypto — Official Secret→JWT) ----
function createPublicComAdapter(creds, fetcher) {
  const host = 'https://api.public.com';
  let cachedToken = null;
  async function bearerToken() {
    if (cachedToken) return cachedToken;
    let res;
    try {
      res = await fetcher(`${host}/userapiauthservice/personal/access-tokens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ validityInMinutes: 15, secret: creds.apiSecret }),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Public.com authentication service did not respond.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Public.com rejected the API secret key.', 403);
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Public.com auth returned HTTP ${res.status}.`, 503);
    const data = await readJsonResponse(res, 250_000);
    if (!data?.accessToken) fail('BROKER_AUTHORIZATION_REQUIRED', 'Public.com did not issue an access token.', 403);
    cachedToken = data.accessToken;
    return cachedToken;
  }
  async function call(path, { method = 'GET', body } = {}) {
    const token = await bearerToken();
    let res;
    try {
      res = await fetcher(`${host}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Public.com API did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Public.com rejected the access token.', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.message || j?.error || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `Public.com rejected the order: ${String(detail).slice(0, 140)}` : 'Public.com rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Public.com returned HTTP ${res.status}.`, 503);
    if (res.status === 204) return { accepted: true };
    return readJsonResponse(res, 1_000_000);
  }
  async function resolveAccountId() {
    if (creds.accountId) return creds.accountId;
    const res = await call('/userapigateway/trading/account');
    const accounts = Array.isArray(res?.accounts) ? res.accounts : toArray(res);
    const first = accounts[0];
    if (!first?.accountId) fail('BROKER_ACCOUNT_INELIGIBLE', 'No active Public.com brokerage account was found.', 403);
    return String(first.accountId);
  }
  return {
    async sync() {
      const accountId = await resolveAccountId();
      const pf = await call(`/userapigateway/trading/${encodeURIComponent(accountId)}/portfolio/v2`);
      const bp = pf?.buyingPower || {};
      const equityArr = Array.isArray(pf?.equity) ? pf.equity : [];
      const totalEq = equityArr.reduce((s, e) => s + Number(e.value ?? 0), 0);
      const cashVal = Number(bp.cashOnlyBuyingPower ?? bp.buyingPower ?? 0);
      const positions = (Array.isArray(pf?.positions) ? pf.positions : []).map(p => ({
        symbol: String(p.instrument?.symbol || p.symbol || ''),
        assetClass: String(p.instrument?.type || 'EQUITY').toLowerCase(),
        quantity: String(p.quantity ?? '0'),
        marketValue: String(p.currentValue ?? '0'),
        averageEntryPrice: p.costBasis?.unitCost != null ? String(p.costBasis.unitCost) : null,
        currentPrice: p.lastPrice?.lastPrice != null ? String(p.lastPrice.lastPrice) : null,
        unrealizedPl: p.costBasis?.gainValue != null ? String(p.costBasis.gainValue) : null,
        currency: 'USD',
        source: 'Public.com',
        origin: 'broker_synchronized',
      }));
      const orders = (Array.isArray(pf?.orders) ? pf.orders : []).map(o => ({
        id: String(o.orderId || o.id),
        symbol: String(o.instrument?.symbol || ''),
        side: String(o.side || o.orderSide || 'buy').toLowerCase(),
        quantity: String(o.quantity ?? '0'),
        filledQuantity: String(o.filledQuantity ?? '0'),
        type: String(o.type || o.orderType || 'market').toLowerCase(),
        limitPrice: o.limitPrice != null ? String(o.limitPrice) : null,
        stopPrice: o.stopPrice != null ? String(o.stopPrice) : null,
        status: String(o.status || 'open').toLowerCase(),
        updatedAt: o.createdAt || null,
      }));
      return {
        accountId,
        accountLabel: `Public.com Live • ${accountId.slice(-6)}`,
        balances: {
          currency: 'USD',
          cash: String(cashVal.toFixed(2)),
          equity: String((totalEq || cashVal).toFixed(2)),
          buyingPower: String(Number(bp.buyingPower ?? cashVal).toFixed(2)),
          lastEquity: String((totalEq || cashVal).toFixed(2)),
        },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      const accountId = await resolveAccountId();
      const rawSym = cleanSymbol(order.symbol);
      const isCrypto = rawSym.includes('-') || rawSym.includes('/');
      const symbol = isCrypto ? rawSym.split(/[-/]/)[0] : rawSym;
      const orderId = deterministicUuid(order.clientOrderId);
      const payload = {
        orderId,
        instrument: { symbol, type: isCrypto ? 'CRYPTO' : 'EQUITY' },
        orderSide: order.side.toUpperCase(),
        orderType: order.type.toUpperCase(),
        quantity: order.quantity,
        expiration: { timeInForce: String(order.timeInForce || 'day').toUpperCase() === 'GTC' ? 'GTC' : 'DAY' },
        ...(order.limitPrice ? { limitPrice: order.limitPrice } : {}),
        ...(order.stopPrice ? { stopPrice: order.stopPrice } : {}),
      };
      const res = await call(`/userapigateway/trading/${encodeURIComponent(accountId)}/order`, { method: 'POST', body: payload });
      return {
        brokerOrderId: String(res?.orderId || orderId),
        status: String(res?.status || 'accepted').toLowerCase(),
        symbol: rawSym,
        side: order.side,
        quantity: String(order.quantity),
        filledQuantity: '0',
        averageFillPrice: null,
      };
    },
    async cancelOrder(brokerOrderId) {
      const accountId = await resolveAccountId();
      if (!/^[A-Za-z0-9_-]{4,80}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Public.com order ID.', 400);
      await call(`/userapigateway/trading/${encodeURIComponent(accountId)}/order/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter 6: SnapTrade Universal Bridge (Robinhood Stocks, Fidelity, Schwab, Webull, E*TRADE & 20+ Brokers) ----
export function signSnapTradeRequest({ consumerKey, path, query, content = null }) {
  const sigContent = JSON.stringify({ content, path, query });
  return crypto.createHmac('sha256', String(consumerKey)).update(sigContent, 'utf8').digest('base64');
}

function createSnapTradeAdapter(creds, env, fetcher, clock) {
  const host = 'https://api.snaptrade.com';
  const clientId = creds.clientId || env?.SNAPTRADE_CLIENT_ID || '';
  const consumerKey = creds.consumerKey || env?.SNAPTRADE_CONSUMER_KEY || '';
  if (!clientId || !consumerKey) {
    fail('BROKER_NOT_CONFIGURED', 'Provide your SnapTrade Client ID and Consumer Key (or set SNAPTRADE_CLIENT_ID / SNAPTRADE_CONSUMER_KEY).', 400);
  }
  async function call(path, { method = 'GET', extraQuery = {}, bodyObj = null } = {}) {
    const timestamp = String(Math.floor(clock() / 1000));
    const qp = new URLSearchParams({
      clientId,
      timestamp,
      userId: creds.userId,
      userSecret: creds.userSecret,
      ...extraQuery,
    });
    const query = qp.toString();
    const sig = signSnapTradeRequest({ consumerKey, path, query, content: bodyObj });
    let res;
    try {
      res = await fetcher(`${host}${path}?${query}`, {
        method,
        headers: {
          Signature: sig,
          Accept: 'application/json',
          ...(bodyObj ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'SnapTrade API did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'SnapTrade rejected credentials or signature. Check Client ID, Consumer Key, User ID, and User Secret.', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.detail || j?.message || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `SnapTrade rejected the request: ${String(detail).slice(0, 140)}` : 'SnapTrade rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `SnapTrade returned HTTP ${res.status}.`, 503);
    return readJsonResponse(res, 1_500_000);
  }
  async function resolveAccount() {
    const accounts = await call('/api/v1/accounts');
    const list = Array.isArray(accounts) ? accounts : [];
    const chosen = creds.accountId ? list.find(a => String(a.id) === String(creds.accountId)) : list[0];
    if (!chosen?.id) fail('BROKER_ACCOUNT_INELIGIBLE', 'No connected brokerage account was found under this SnapTrade user.', 403);
    return chosen;
  }
  return {
    async sync() {
      const account = await resolveAccount();
      const aid = String(account.id);
      const [balList, posList, ordList] = await Promise.all([
        call(`/api/v1/accounts/${encodeURIComponent(aid)}/balances`),
        call(`/api/v1/accounts/${encodeURIComponent(aid)}/positions`),
        call(`/api/v1/accounts/${encodeURIComponent(aid)}/orders`, { extraQuery: { state: 'open' } }).catch(() => []),
      ]);
      const primaryBal = (Array.isArray(balList) ? balList : [])[0] || {};
      const currency = primaryBal?.currency?.code || account?.balance?.total?.currency || 'USD';
      const cash = Number(primaryBal?.cash ?? 0);
      const buyingPower = Number(primaryBal?.buying_power ?? cash);
      const positions = (Array.isArray(posList) ? posList : []).map(p => {
        const sym = p.symbol?.symbol?.symbol || p.symbol?.symbol || p.symbol || '';
        const qty = Number(p.units ?? 0);
        const px = Number(p.price ?? p.average_purchase_price ?? 0);
        return {
          symbol: String(sym),
          universalSymbolId: p.symbol?.symbol?.id || null,
          assetClass: 'equity',
          quantity: String(qty),
          marketValue: String((qty * px).toFixed(2)),
          averageEntryPrice: p.average_purchase_price != null ? String(p.average_purchase_price) : null,
          currentPrice: p.price != null ? String(p.price) : null,
          unrealizedPl: p.open_pnl != null ? String(p.open_pnl) : null,
          currency: p.currency?.code || currency,
          source: `${account.institution_name || 'SnapTrade'}`,
          origin: 'broker_synchronized',
        };
      });
      const posTotal = positions.reduce((s, p) => s + Number(p.marketValue || 0), 0);
      const totalEquity = Number(account?.balance?.total?.amount ?? (cash + posTotal));
      const orders = (Array.isArray(ordList) ? ordList : []).map(o => ({
        id: String(o.brokerage_order_id || o.id),
        symbol: String(o.universal_symbol?.symbol || o.symbol || ''),
        side: String(o.action || 'buy').toLowerCase(),
        quantity: String(o.total_quantity ?? '0'),
        filledQuantity: String(o.filled_quantity ?? '0'),
        type: String(o.order_type || 'market').toLowerCase(),
        limitPrice: o.limit_price != null ? String(o.limit_price) : null,
        stopPrice: o.stop_price != null ? String(o.stop_price) : null,
        status: String(o.status || 'open').toLowerCase(),
        updatedAt: o.time_updated || o.time_placed || null,
      }));
      const inst = account.institution_name || 'SnapTrade';
      return {
        accountId: aid,
        accountLabel: `${inst} (SnapTrade) • ${String(account.number || aid).slice(-6)}`,
        balances: {
          currency,
          cash: String(cash.toFixed(2)),
          equity: String(totalEquity.toFixed(2)),
          buyingPower: String(buyingPower.toFixed(2)),
          lastEquity: String(totalEquity.toFixed(2)),
        },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      const account = await resolveAccount();
      const aid = String(account.id);
      const symbol = cleanSymbol(order.symbol, { allowSlash: false });
      const typeMap = { market: 'Market', limit: 'Limit', stop: 'Stop', stop_limit: 'StopLimit' };
      const bodyObj = {
        account_id: aid,
        action: order.side.toUpperCase(),
        order_type: typeMap[order.type] || 'Market',
        time_in_force: String(order.timeInForce || 'day').toLowerCase() === 'gtc' ? 'GTC' : 'Day',
        symbol,
        units: Number(order.quantity),
        ...(order.limitPrice ? { price: Number(order.limitPrice) } : {}),
        ...(order.stopPrice ? { stop: Number(order.stopPrice) } : {}),
      };
      const res = await call(`/api/v1/accounts/${encodeURIComponent(aid)}/orders`, { method: 'POST', bodyObj });
      return {
        brokerOrderId: String(res?.brokerage_order_id || res?.id || order.clientOrderId),
        status: String(res?.status || 'accepted').toLowerCase(),
        symbol,
        side: order.side,
        quantity: String(order.quantity),
        filledQuantity: String(res?.filled_quantity ?? '0'),
        averageFillPrice: res?.execution_price != null ? String(res.execution_price) : null,
      };
    },
    async cancelOrder(brokerOrderId) {
      const account = await resolveAccount();
      const aid = String(account.id);
      if (!/^[A-Za-z0-9_-]{2,80}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid order ID.', 400);
      await call(`/api/v1/accounts/${encodeURIComponent(aid)}/orders/cancel`, { method: 'POST', bodyObj: { brokerage_order_id: brokerOrderId } });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter 7: Coinbase Advanced Trade API v3 (Official CDP ES256/EdDSA JWT) ----
export function signCoinbaseCdpJwt({ apiKeyName, privateKeyPem, method, host = 'api.coinbase.com', path, nowSec, nonce }) {
  const pem = String(privateKeyPem || '').trim().replace(/\\n/g, '\n');
  let keyObj;
  try {
    keyObj = crypto.createPrivateKey({ key: pem, format: 'pem' });
  } catch {
    fail('INVALID_PRIVATE_KEY', 'Paste a valid Coinbase CDP EC (ES256) or Ed25519 private key in PEM format.', 400);
  }
  const keyType = keyObj.asymmetricKeyType;
  if (keyType !== 'ec' && keyType !== 'ed25519') {
    fail('INVALID_PRIVATE_KEY', 'Coinbase CDP keys must be EC (ES256) or Ed25519 PEM private keys.', 400);
  }
  const alg = keyType === 'ed25519' ? 'EdDSA' : 'ES256';
  const ts = nowSec ?? Math.floor(Date.now() / 1000);
  const hdr = base64Url(JSON.stringify({ alg, kid: apiKeyName, typ: 'JWT', nonce: nonce || crypto.randomBytes(16).toString('hex') }));
  const cleanPath = String(path || '/').split('?')[0];
  const pay = base64Url(JSON.stringify({
    sub: apiKeyName,
    iss: 'cdp',
    nbf: ts,
    exp: ts + 120,
    uri: `${method.toUpperCase()} ${host}${cleanPath}`,
  }));
  const signingInput = `${hdr}.${pay}`;
  const sigBuf = keyType === 'ed25519'
    ? crypto.sign(null, Buffer.from(signingInput, 'utf8'), keyObj)
    : crypto.sign('sha256', Buffer.from(signingInput, 'utf8'), { key: keyObj, dsaEncoding: 'ieee-p1363' });
  return `${signingInput}.${base64Url(sigBuf)}`;
}

function createCoinbaseAdapter(creds, fetcher, clock) {
  const host = 'api.coinbase.com';
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    const jwt = signCoinbaseCdpJwt({
      apiKeyName: creds.apiKeyName,
      privateKeyPem: creds.privateKeyPem,
      method,
      host,
      path,
      nowSec: Math.floor(clock() / 1000),
    });
    let res;
    try {
      res = await fetcher(`https://${host}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${jwt}`,
          Accept: 'application/json',
          ...(bodyObj ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Coinbase Advanced Trade did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Coinbase rejected the CDP API key or JWT signature.', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.message || j?.error_details || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `Coinbase rejected the order: ${String(detail).slice(0, 140)}` : 'Coinbase rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `Coinbase returned HTTP ${res.status}.`, 503);
    return readJsonResponse(res, 1_500_000);
  }
  return {
    async sync() {
      const [accRes, ordRes] = await Promise.all([
        call('/api/v3/brokerage/accounts?limit=250'),
        call('/api/v3/brokerage/orders/historical/batch?order_status=OPEN&limit=100').catch(() => ({ orders: [] })),
      ]);
      const fiat = new Set(['USD', 'USDC', 'USDT', 'EUR', 'GBP']);
      let cashUsd = 0;
      const positions = [];
      for (const a of (Array.isArray(accRes?.accounts) ? accRes.accounts : [])) {
        const cur = String(a.currency || '').toUpperCase();
        const avail = Number(a.available_balance?.value ?? 0);
        const hold = Number(a.hold?.value ?? 0);
        const total = avail + hold;
        if (!cur || !(total > 0)) continue;
        if (cur === 'USD' || cur === 'USDC' || cur === 'USDT') cashUsd += total;
        positions.push({
          symbol: fiat.has(cur) ? cur : `${cur}-USD`,
          assetClass: 'crypto',
          quantity: String(total),
          available: String(avail),
          marketValue: (cur === 'USD' || cur === 'USDC' || cur === 'USDT') ? String(total.toFixed(2)) : null,
          averageEntryPrice: null,
          currency: 'USD',
          source: 'Coinbase Advanced',
          origin: 'broker_synchronized',
        });
      }
      const orders = (Array.isArray(ordRes?.orders) ? ordRes.orders : []).map(o => ({
        id: String(o.order_id),
        clientOrderId: o.client_order_id || null,
        symbol: String(o.product_id || ''),
        side: String(o.side || 'BUY').toLowerCase(),
        quantity: String(o.order_configuration?.limit_limit_gtc?.base_size ?? o.order_configuration?.market_market_ioc?.base_size ?? o.filled_size ?? '0'),
        filledQuantity: String(o.filled_size ?? '0'),
        type: String(o.order_type || 'limit').toLowerCase(),
        limitPrice: o.order_configuration?.limit_limit_gtc?.limit_price ?? null,
        status: String(o.status || 'open').toLowerCase(),
        updatedAt: o.created_time || null,
      }));
      return {
        accountId: `cb-${creds.apiKeyName.slice(-8)}`,
        accountLabel: `Coinbase Advanced • ${creds.apiKeyName.slice(-6)}`,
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
      const rawSym = cleanSymbol(order.symbol).replace('/', '-');
      const productId = rawSym.includes('-') ? rawSym : `${rawSym}-USD`;
      let orderConfig;
      if (order.type === 'market') {
        orderConfig = { market_market_ioc: { base_size: order.quantity } };
      } else if (order.type === 'limit') {
        orderConfig = { limit_limit_gtc: { base_size: order.quantity, limit_price: order.limitPrice, post_only: false } };
      } else if (order.type === 'stop_limit') {
        orderConfig = { stop_limit_stop_limit_gtc: { base_size: order.quantity, limit_price: order.limitPrice, stop_price: order.stopPrice, stop_direction: order.side === 'sell' ? 'STOP_DIRECTION_STOP_DOWN' : 'STOP_DIRECTION_STOP_UP' } };
      } else {
        fail('UNSUPPORTED_ORDER', 'Coinbase Advanced supports Market, Limit, and Stop-Limit orders.', 400);
      }
      const res = await call('/api/v3/brokerage/orders', {
        method: 'POST',
        bodyObj: {
          client_order_id: order.clientOrderId,
          product_id: productId,
          side: order.side.toUpperCase(),
          order_configuration: orderConfig,
        },
      });
      if (res?.success === false) {
        fail('BROKER_ORDER_REJECTED', `Coinbase rejected the order: ${String(res?.error_response?.message || res?.failure_reason || 'invalid order').slice(0, 140)}`, 422);
      }
      const ok = res?.success_response || res;
      return {
        brokerOrderId: String(ok?.order_id || order.clientOrderId),
        status: 'accepted',
        symbol: ok?.product_id || productId,
        side: order.side,
        quantity: String(order.quantity),
        filledQuantity: '0',
        averageFillPrice: null,
      };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^[A-Za-z0-9_-]{4,80}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Coinbase order ID.', 400);
      await call('/api/v3/brokerage/orders/batch_cancel', { method: 'POST', bodyObj: { order_ids: [brokerOrderId] } });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter 8: Binance Spot API v3 (HMAC-SHA256 — Testnet Paper & Live) ----
export function signBinanceQuery(queryString, apiSecret) {
  return crypto.createHmac('sha256', String(apiSecret)).update(String(queryString), 'utf8').digest('hex');
}

function createBinanceAdapter(creds, mode, fetcher, clock, { us = false } = {}) {
  const host = us ? 'https://api.binance.us' : (mode === 'live' ? 'https://api.binance.com' : 'https://testnet.binance.vision');
  const labelBrand = us ? 'Binance.US' : 'Binance';
  const defaultQuote = us ? 'USD' : 'USDT';
  async function call(path, { method = 'GET', params = {} } = {}) {
    const qp = new URLSearchParams({ ...params, recvWindow: '10000', timestamp: String(clock()) });
    const qs = qp.toString();
    const sig = signBinanceQuery(qs, creds.apiSecret);
    let res;
    try {
      res = await fetcher(`${host}${path}?${qs}&signature=${sig}`, {
        method,
        headers: { 'X-MBX-APIKEY': creds.apiKey, Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', `${labelBrand} did not respond in time.`, 503);
    }
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { /* ignore */ }
    if (res.status === 401 || res.status === 403 || data?.code === -2015 || data?.code === -1022) {
      fail('BROKER_AUTHORIZATION_REQUIRED', `${labelBrand} rejected credentials: ${String(data?.msg || 'check API key, secret, and account mode').slice(0, 120)}`, 403);
    }
    if (!res.ok) {
      if (res.status === 400 || res.status === 422) {
        fail('BROKER_ORDER_REJECTED', `${labelBrand} rejected the order: ${String(data?.msg || `HTTP ${res.status}`).slice(0, 140)}`, 422);
      }
      fail('BROKER_UNAVAILABLE', `${labelBrand} returned HTTP ${res.status}.`, 503);
    }
    return data;
  }
  return {
    async sync() {
      const [acc, openOrders] = await Promise.all([
        call('/api/v3/account'),
        call('/api/v3/openOrders').catch(() => []),
      ]);
      const stables = new Set(['USDT', 'USDC', 'USD', 'FDUSD', 'EUR']);
      let cashUsd = 0;
      const positions = [];
      for (const b of (Array.isArray(acc?.balances) ? acc.balances : [])) {
        const asset = String(b.asset || '').toUpperCase();
        const free = Number(b.free ?? 0);
        const locked = Number(b.locked ?? 0);
        const total = free + locked;
        if (!asset || !(total > 0)) continue;
        if (asset === 'USDT' || asset === 'USDC' || asset === 'USD' || asset === 'FDUSD') cashUsd += total;
        positions.push({
          symbol: stables.has(asset) ? asset : `${asset}-USD`,
          brokerSymbol: stables.has(asset) ? asset : `${asset}${defaultQuote}`,
          assetClass: 'crypto',
          quantity: String(total),
          available: String(free),
          marketValue: (asset === 'USDT' || asset === 'USDC' || asset === 'USD') ? String(total.toFixed(2)) : null,
          averageEntryPrice: null,
          currency: 'USD',
          source: `${labelBrand} ${mode}`,
          origin: 'broker_synchronized',
        });
      }
      const orders = (Array.isArray(openOrders) ? openOrders : []).map(o => ({
        id: `${o.symbol}:${o.orderId}`,
        symbol: String(o.symbol || ''),
        side: String(o.side || 'BUY').toLowerCase(),
        quantity: String(o.origQty ?? '0'),
        filledQuantity: String(o.executedQty ?? '0'),
        type: String(o.type || 'LIMIT').toLowerCase(),
        limitPrice: o.price && Number(o.price) > 0 ? String(o.price) : null,
        stopPrice: o.stopPrice && Number(o.stopPrice) > 0 ? String(o.stopPrice) : null,
        status: String(o.status || 'NEW').toLowerCase(),
        updatedAt: o.updateTime ? new Date(Number(o.updateTime)).toISOString() : null,
      }));
      return {
        accountId: `${us ? 'bnus' : 'bn'}-${mode}-${creds.apiKey.slice(0, 6)}`,
        accountLabel: `${labelBrand} ${mode === 'live' ? 'Live' : 'Testnet'} • ${creds.apiKey.slice(-6)}`,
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
      const symbol = normalizeSpotPair(order.symbol, defaultQuote);
      const params = {
        symbol,
        side: order.side.toUpperCase(),
        type: order.type === 'stop_limit' ? 'STOP_LOSS_LIMIT' : order.type.toUpperCase(),
        quantity: order.quantity,
        newClientOrderId: order.clientOrderId.slice(0, 36),
      };
      if (order.type === 'limit') {
        params.timeInForce = 'GTC';
        params.price = order.limitPrice;
      } else if (order.type === 'stop_limit') {
        params.timeInForce = 'GTC';
        params.price = order.limitPrice;
        params.stopPrice = order.stopPrice;
      } else if (order.type === 'stop') {
        fail('UNSUPPORTED_ORDER', `${labelBrand} Spot requires Stop-Limit (both stop price and limit price) for stop orders.`, 400);
      }
      const placed = await call('/api/v3/order', { method: 'POST', params });
      return {
        brokerOrderId: `${symbol}:${placed.orderId}`,
        status: String(placed.status || 'NEW').toLowerCase(),
        symbol,
        side: order.side,
        quantity: String(placed.origQty ?? order.quantity),
        filledQuantity: String(placed.executedQty ?? '0'),
        averageFillPrice: placed.fills?.[0]?.price ?? null,
      };
    },
    async cancelOrder(brokerOrderId) {
      const [sym, oid] = String(brokerOrderId || '').split(':');
      if (!sym || !/^\d{1,24}$/.test(oid || '')) fail('INVALID_ORDER_ID', `${labelBrand} cancel requires SYMBOL:ORDER_ID.`, 400);
      await call('/api/v3/order', { method: 'DELETE', params: { symbol: sym, orderId: oid } });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter 14: tastytrade Official OAuth2 REST API (US & Global Stocks/ETFs/Options — Sandbox & Live) ----
function createTastytradeAdapter(creds, mode, fetcher) {
  const host = mode === 'live' ? 'https://api.tastyworks.com' : 'https://api.cert.tastyworks.com';
  let accessToken = null;
  async function token() {
    if (accessToken) return accessToken;
    let res;
    try {
      res = await fetcher(`${host}/oauth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'NortivoTerminal/1.0' },
        body: JSON.stringify({
          grant_type: 'refresh_token',
          refresh_token: creds.refreshToken,
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'tastytrade OAuth service did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403 || res.status === 400) {
      fail('BROKER_AUTHORIZATION_REQUIRED', 'tastytrade rejected the OAuth client credentials or refresh token. Check Sandbox vs Live.', 403);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `tastytrade OAuth returned HTTP ${res.status}.`, 503);
    const data = await readJsonResponse(res, 250_000);
    if (!data?.access_token) fail('BROKER_AUTHORIZATION_REQUIRED', 'tastytrade did not issue an access token.', 403);
    accessToken = data.access_token;
    return accessToken;
  }
  async function call(path, { method = 'GET', bodyObj = null } = {}) {
    const tok = await token();
    let res;
    try {
      res = await fetcher(`${host}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${tok}`,
          Accept: 'application/json',
          'User-Agent': 'NortivoTerminal/1.0',
          ...(bodyObj ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'tastytrade API did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'tastytrade rejected the session token.', 403);
    if (res.status === 400 || res.status === 422) {
      let detail = '';
      try { const j = await res.json(); detail = j?.error?.message || j?.error?.errors?.[0]?.message || ''; } catch { /* ignore */ }
      fail('BROKER_ORDER_REJECTED', detail ? `tastytrade rejected the order: ${String(detail).slice(0, 140)}` : 'tastytrade rejected this order.', 422);
    }
    if (!res.ok) fail('BROKER_UNAVAILABLE', `tastytrade returned HTTP ${res.status}.`, 503);
    if (res.status === 204) return { accepted: true };
    return readJsonResponse(res, 1_500_000);
  }
  async function resolveAccountNumber() {
    if (creds.accountNumber) return creds.accountNumber;
    const res = await call('/customers/me/accounts');
    const items = Array.isArray(res?.data?.items) ? res.data.items : [];
    const acct = items[0]?.account?.['account-number'] || items[0]?.['account-number'];
    if (!acct) fail('BROKER_ACCOUNT_INELIGIBLE', 'No active tastytrade account was found.', 403);
    return String(acct);
  }
  return {
    async sync() {
      const acctNum = await resolveAccountNumber();
      const [balRes, posRes, ordRes] = await Promise.all([
        call(`/accounts/${encodeURIComponent(acctNum)}/balances`),
        call(`/accounts/${encodeURIComponent(acctNum)}/positions`),
        call(`/accounts/${encodeURIComponent(acctNum)}/orders/live`).catch(() => ({ data: { items: [] } })),
      ]);
      const bal = balRes?.data || {};
      const cash = Number(bal['cash-balance'] ?? bal['cash-available-to-withdraw'] ?? 0);
      const equity = Number(bal['net-liquidating-value'] ?? cash);
      const buyingPower = Number(bal['equity-buying-power'] ?? cash);
      const positions = (Array.isArray(posRes?.data?.items) ? posRes.data.items : []).map(p => {
        const qty = Number(p.quantity ?? 0) * (String(p['quantity-direction'] || '').toLowerCase() === 'short' ? -1 : 1);
        const px = Number(p['close-price'] ?? p['average-open-price'] ?? 0);
        return {
          symbol: String(p.symbol || ''),
          assetClass: String(p['instrument-type'] || 'Equity').toLowerCase(),
          quantity: String(qty),
          marketValue: String((Math.abs(qty) * px).toFixed(2)),
          averageEntryPrice: p['average-open-price'] != null ? String(p['average-open-price']) : null,
          currentPrice: p['close-price'] != null ? String(p['close-price']) : null,
          currency: 'USD',
          source: `tastytrade ${mode}`,
          origin: 'broker_synchronized',
        };
      });
      const orders = (Array.isArray(ordRes?.data?.items) ? ordRes.data.items : []).map(o => ({
        id: String(o.id),
        symbol: String(o['underlying-symbol'] || o.legs?.[0]?.symbol || ''),
        side: /sell/i.test(String(o.legs?.[0]?.action || '')) ? 'sell' : 'buy',
        quantity: String(o.legs?.[0]?.quantity ?? o.size ?? '0'),
        filledQuantity: String(o.legs?.[0]?.['filled-quantity'] ?? '0'),
        type: String(o['order-type'] || 'Market').toLowerCase(),
        limitPrice: o.price != null ? String(o.price) : null,
        stopPrice: o['stop-trigger'] != null ? String(o['stop-trigger']) : null,
        status: String(o.status || 'Live').toLowerCase(),
        updatedAt: o['updated-at'] || o['received-at'] || null,
      }));
      return {
        accountId: acctNum,
        accountLabel: `tastytrade ${mode === 'live' ? 'Live' : 'Sandbox'} • ${acctNum.slice(-6)}`,
        balances: {
          currency: 'USD',
          cash: String(cash.toFixed(2)),
          equity: String(equity.toFixed(2)),
          buyingPower: String(buyingPower.toFixed(2)),
          lastEquity: String(equity.toFixed(2)),
        },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      const acctNum = await resolveAccountNumber();
      const raw = cleanSymbol(order.symbol);
      const isCrypto = raw.includes('/') || raw.includes('-');
      const symbol = isCrypto ? raw.replace('-', '/') : raw;
      const typeMap = { market: 'Market', limit: 'Limit', stop: 'Stop', stop_limit: 'Stop Limit' };
      const bodyObj = {
        'time-in-force': String(order.timeInForce || 'day').toLowerCase() === 'gtc' ? 'GTC' : 'Day',
        'order-type': typeMap[order.type] || 'Market',
        ...(order.limitPrice ? { price: order.limitPrice, 'price-effect': order.side === 'buy' ? 'Debit' : 'Credit' } : {}),
        ...(order.stopPrice ? { 'stop-trigger': order.stopPrice } : {}),
        legs: [{
          'instrument-type': isCrypto ? 'Cryptocurrency' : 'Equity',
          symbol,
          quantity: Number(order.quantity),
          action: order.side === 'buy' ? 'Buy to Open' : 'Sell to Close',
        }],
      };
      const res = await call(`/accounts/${encodeURIComponent(acctNum)}/orders`, { method: 'POST', bodyObj });
      const ord = res?.data?.order || res?.data || {};
      return {
        brokerOrderId: String(ord.id || order.clientOrderId),
        status: String(ord.status || 'received').toLowerCase(),
        symbol: raw,
        side: order.side,
        quantity: String(order.quantity),
        filledQuantity: '0',
        averageFillPrice: null,
      };
    },
    async cancelOrder(brokerOrderId) {
      const acctNum = await resolveAccountNumber();
      if (!/^[A-Za-z0-9_-]{2,64}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid tastytrade order ID.', 400);
      await call(`/accounts/${encodeURIComponent(acctNum)}/orders/${encodeURIComponent(brokerOrderId)}`, { method: 'DELETE' });
      return { canceled: true, brokerOrderId: String(brokerOrderId) };
    },
  };
}

// ---- Adapter 15: Gemini Exchange REST API v1 (HMAC-SHA384 — US All 50 States + EU/NO/UK, Sandbox & Live) ----
export function signGeminiPayload(payloadObj, apiSecret) {
  const b64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64');
  const signature = crypto.createHmac('sha384', String(apiSecret)).update(b64, 'utf8').digest('hex');
  return { payload: b64, signature };
}

function createGeminiAdapter(creds, mode, fetcher, clock) {
  const host = mode === 'live' ? 'https://api.gemini.com' : 'https://api.sandbox.gemini.com';
  async function call(endpoint, extra = {}) {
    const body = { request: endpoint, nonce: String(clock()), ...extra };
    const { payload, signature } = signGeminiPayload(body, creds.apiSecret);
    let res;
    try {
      res = await fetcher(`${host}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain',
          'Content-Length': '0',
          'Cache-Control': 'no-cache',
          'X-GEMINI-APIKEY': creds.apiKey,
          'X-GEMINI-PAYLOAD': payload,
          'X-GEMINI-SIGNATURE': signature,
        },
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Gemini Exchange did not respond in time.', 503);
    }
    const data = await readJsonResponse(res, 1_000_000);
    if (res.status === 401 || res.status === 403 || /InvalidSignature|BadNonce|InvalidApiKey/i.test(String(data?.reason || ''))) {
      fail('BROKER_AUTHORIZATION_REQUIRED', `Gemini rejected credentials: ${String(data?.message || data?.reason || 'check key, secret & Sandbox vs Live').slice(0, 120)}`, 403);
    }
    if (!res.ok) {
      if (res.status === 400 || res.status === 422) {
        fail('BROKER_ORDER_REJECTED', `Gemini rejected the order: ${String(data?.message || data?.reason || `HTTP ${res.status}`).slice(0, 140)}`, 422);
      }
      fail('BROKER_UNAVAILABLE', `Gemini returned HTTP ${res.status}.`, 503);
    }
    return data;
  }
  return {
    async sync() {
      const [balArr, ordArr] = await Promise.all([
        call('/v1/balances'),
        call('/v1/orders').catch(() => []),
      ]);
      const fiat = new Set(['USD', 'GUSD', 'USDC', 'EUR', 'GBP']);
      let cashUsd = 0;
      const positions = [];
      for (const b of (Array.isArray(balArr) ? balArr : [])) {
        const ccy = String(b.currency || '').toUpperCase();
        const amt = Number(b.amount ?? 0);
        if (!ccy || !(amt > 0)) continue;
        if (ccy === 'USD' || ccy === 'GUSD' || ccy === 'USDC') cashUsd += amt;
        positions.push({
          symbol: fiat.has(ccy) ? ccy : `${ccy}-USD`,
          assetClass: 'crypto',
          quantity: String(amt),
          available: String(b.available ?? amt),
          marketValue: (ccy === 'USD' || ccy === 'GUSD' || ccy === 'USDC') ? String(amt.toFixed(2)) : null,
          averageEntryPrice: null,
          currency: 'USD',
          source: `Gemini ${mode === 'live' ? 'Live' : 'Sandbox'}`,
          origin: 'broker_synchronized',
        });
      }
      const orders = (Array.isArray(ordArr) ? ordArr : []).map(o => ({
        id: String(o.order_id || o.id),
        clientOrderId: o.client_order_id || null,
        symbol: String(o.symbol || '').toUpperCase(),
        side: String(o.side || 'buy').toLowerCase(),
        quantity: String(o.original_amount ?? '0'),
        filledQuantity: String(o.executed_amount ?? '0'),
        type: String(o.type || 'exchange limit').toLowerCase(),
        limitPrice: o.price != null ? String(o.price) : null,
        stopPrice: o.stop_price != null ? String(o.stop_price) : null,
        status: o.is_live ? 'open' : 'closed',
        updatedAt: o.timestampms ? new Date(Number(o.timestampms)).toISOString() : null,
      }));
      return {
        accountId: `gem-${mode}-${creds.apiKey.slice(-6)}`,
        accountLabel: `Gemini ${mode === 'live' ? 'Live' : 'Sandbox'} • ${creds.apiKey.slice(-6)}`,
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
      const sym = normalizeSpotPair(order.symbol, 'USD').toLowerCase();
      const payload = {
        client_order_id: order.clientOrderId.slice(0, 36),
        symbol: sym,
        amount: order.quantity,
        side: order.side,
        type: order.type === 'stop_limit' ? 'exchange stop limit' : 'exchange limit',
        price: order.limitPrice || order.referencePrice || (order.side === 'buy' ? '9999999' : '0.01'),
        ...(order.type === 'market' ? { options: ['immediate-or-cancel'] } : {}),
        ...(order.type === 'stop_limit' ? { stop_price: order.stopPrice } : {}),
      };
      if (order.type === 'stop') fail('UNSUPPORTED_ORDER', 'Gemini supports Market (IOC), Limit, and Stop-Limit orders.', 400);
      const placed = await call('/v1/order/new', payload);
      return {
        brokerOrderId: String(placed.order_id || placed.id || order.clientOrderId),
        status: placed.is_live ? 'open' : 'filled',
        symbol: sym.toUpperCase(),
        side: order.side,
        quantity: String(placed.original_amount ?? order.quantity),
        filledQuantity: String(placed.executed_amount ?? '0'),
        averageFillPrice: placed.avg_execution_price && Number(placed.avg_execution_price) > 0 ? String(placed.avg_execution_price) : null,
      };
    },
    async cancelOrder(brokerOrderId) {
      if (!/^\d{1,24}$/.test(String(brokerOrderId || ''))) fail('INVALID_ORDER_ID', 'Invalid Gemini order ID.', 400);
      await call('/v1/order/cancel', { order_id: String(brokerOrderId) });
      return { canceled: true, brokerOrderId: String(brokerOrderId) };
    },
  };
}

// ---- Adapter 9: OKX Spot API v5 (HMAC-SHA256 Base64 — Simulated Demo Paper & Live) ----
export function signOkxRequest({ timestamp, method, requestPath, body = '', apiSecret }) {
  return crypto.createHmac('sha256', String(apiSecret)).update(`${timestamp}${method.toUpperCase()}${requestPath}${body}`, 'utf8').digest('base64');
}

function createOkxAdapter(creds, mode, fetcher, clock) {
  const host = 'https://www.okx.com';
  async function call(requestPath, { method = 'GET', bodyObj = null } = {}) {
    const timestamp = new Date(clock()).toISOString();
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
    const sig = signOkxRequest({ timestamp, method, requestPath, body: bodyStr, apiSecret: creds.apiSecret });
    let res;
    try {
      res = await fetcher(`${host}${requestPath}`, {
        method,
        headers: {
          'OK-ACCESS-KEY': creds.apiKey,
          'OK-ACCESS-SIGN': sig,
          'OK-ACCESS-TIMESTAMP': timestamp,
          'OK-ACCESS-PASSPHRASE': creds.passphrase,
          Accept: 'application/json',
          ...(mode === 'paper' ? { 'x-simulated-trading': '1' } : {}),
          ...(bodyStr ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(bodyStr ? { body: bodyStr } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'OKX did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'OKX rejected the API key, secret, or passphrase.', 403);
    const data = await readJsonResponse(res, 1_000_000);
    if (data?.code && data.code !== '0') {
      const msg = String(data.msg || data.data?.[0]?.sMsg || 'OKX error').slice(0, 140);
      if (/invalid|passphrase|signature|api key|50111|50113|50114/i.test(`${data.code} ${msg}`)) {
        fail('BROKER_AUTHORIZATION_REQUIRED', `OKX rejected credentials: ${msg}`, 403);
      }
      fail('BROKER_ORDER_REJECTED', `OKX rejected the request: ${msg}`, 422);
    }
    return data?.data || [];
  }
  return {
    async sync() {
      const [balArr, ordArr] = await Promise.all([
        call('/api/v5/account/balance'),
        call('/api/v5/trade/orders-pending?instType=SPOT').catch(() => []),
      ]);
      const acct = balArr[0] || {};
      const details = Array.isArray(acct.details) ? acct.details : [];
      let cashUsd = 0;
      const positions = [];
      for (const d of details) {
        const ccy = String(d.ccy || '').toUpperCase();
        const eq = Number(d.eq ?? d.cashBal ?? 0);
        if (!ccy || !(eq > 0)) continue;
        if (ccy === 'USDT' || ccy === 'USDC' || ccy === 'USD') cashUsd += eq;
        positions.push({
          symbol: (ccy === 'USDT' || ccy === 'USDC' || ccy === 'USD') ? ccy : `${ccy}-USD`,
          brokerSymbol: (ccy === 'USDT' || ccy === 'USDC' || ccy === 'USD') ? ccy : `${ccy}-USDT`,
          assetClass: 'crypto',
          quantity: String(eq),
          available: String(d.availBal ?? eq),
          marketValue: d.eqUsd != null ? String(Number(d.eqUsd).toFixed(2)) : null,
          averageEntryPrice: null,
          currency: 'USD',
          source: `OKX ${mode === 'live' ? 'Live' : 'Demo'}`,
          origin: 'broker_synchronized',
        });
      }
      const totalEq = Number(acct.totalEq ?? cashUsd);
      const orders = (Array.isArray(ordArr) ? ordArr : []).map(o => ({
        id: `${o.instId}:${o.ordId}`,
        symbol: String(o.instId || ''),
        side: String(o.side || 'buy').toLowerCase(),
        quantity: String(o.sz ?? '0'),
        filledQuantity: String(o.accFillSz ?? '0'),
        type: String(o.ordType || 'limit').toLowerCase(),
        limitPrice: o.px && Number(o.px) > 0 ? String(o.px) : null,
        status: String(o.state || 'live').toLowerCase(),
        updatedAt: o.uTime ? new Date(Number(o.uTime)).toISOString() : null,
      }));
      return {
        accountId: `okx-${mode}-${creds.apiKey.slice(0, 6)}`,
        accountLabel: `OKX ${mode === 'live' ? 'Live' : 'Demo'} • ${creds.apiKey.slice(-6)}`,
        balances: {
          currency: 'USD',
          cash: String(cashUsd.toFixed(2)),
          equity: String(totalEq.toFixed(2)),
          buyingPower: String(cashUsd.toFixed(2)),
          lastEquity: String(totalEq.toFixed(2)),
        },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      const raw = cleanSymbol(order.symbol).replace('/', '-');
      const instId = raw.includes('-') ? raw.replace(/-USD$/, '-USDT') : `${raw}-USDT`;
      if (!['market', 'limit'].includes(order.type)) fail('UNSUPPORTED_ORDER', 'OKX Spot supports Market and Limit orders.', 400);
      const bodyObj = {
        instId,
        tdMode: 'cash',
        side: order.side,
        ordType: order.type,
        sz: order.quantity,
        ...(order.type === 'market' ? { tgtCcy: 'base_ccy' } : { px: order.limitPrice }),
        clOrdId: order.clientOrderId.replace(/[^A-Za-z0-9]/g, '').slice(0, 32),
      };
      const res = await call('/api/v5/trade/order', { method: 'POST', bodyObj });
      const first = res[0] || {};
      if (first.sCode && first.sCode !== '0') {
        fail('BROKER_ORDER_REJECTED', `OKX rejected the order: ${String(first.sMsg || first.sCode).slice(0, 140)}`, 422);
      }
      return {
        brokerOrderId: `${instId}:${first.ordId || order.clientOrderId}`,
        status: 'accepted',
        symbol: instId,
        side: order.side,
        quantity: String(order.quantity),
        filledQuantity: '0',
        averageFillPrice: null,
      };
    },
    async cancelOrder(brokerOrderId) {
      const [instId, ordId] = String(brokerOrderId || '').split(':');
      if (!instId || !ordId) fail('INVALID_ORDER_ID', 'OKX cancel requires INSTID:ORDER_ID.', 400);
      await call('/api/v5/trade/cancel-order', { method: 'POST', bodyObj: { instId, ordId } });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter 10: Bybit Spot API v5 (HMAC-SHA256 Hex — Testnet Paper & Live) ----
export function signBybitV5Request({ timestamp, apiKey, recvWindow = '5000', payload = '', apiSecret }) {
  return crypto.createHmac('sha256', String(apiSecret)).update(`${timestamp}${apiKey}${recvWindow}${payload}`, 'utf8').digest('hex');
}

function createBybitAdapter(creds, mode, fetcher, clock) {
  const host = mode === 'live' ? 'https://api.bybit.com' : 'https://api-testnet.bybit.com';
  const recvWindow = '5000';
  async function call(path, { method = 'GET', query = '', bodyObj = null } = {}) {
    const timestamp = String(clock());
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
    const sigPayload = method === 'GET' ? query : bodyStr;
    const sig = signBybitV5Request({ timestamp, apiKey: creds.apiKey, recvWindow, payload: sigPayload, apiSecret: creds.apiSecret });
    const url = `${host}${path}${query ? `?${query}` : ''}`;
    let res;
    try {
      res = await fetcher(url, {
        method,
        headers: {
          'X-BAPI-API-KEY': creds.apiKey,
          'X-BAPI-TIMESTAMP': timestamp,
          'X-BAPI-RECV-WINDOW': recvWindow,
          'X-BAPI-SIGN': sig,
          Accept: 'application/json',
          ...(bodyStr ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(bodyStr ? { body: bodyStr } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      fail('BROKER_UNAVAILABLE', 'Bybit did not respond in time.', 503);
    }
    if (res.status === 401 || res.status === 403) fail('BROKER_AUTHORIZATION_REQUIRED', 'Bybit rejected the API key or signature.', 403);
    const data = await readJsonResponse(res, 1_000_000);
    if (data?.retCode && data.retCode !== 0) {
      const msg = String(data.retMsg || 'Bybit error').slice(0, 140);
      if ([10003, 10004, 10005, 10006, 33004].includes(Number(data.retCode))) {
        fail('BROKER_AUTHORIZATION_REQUIRED', `Bybit rejected credentials: ${msg}`, 403);
      }
      fail('BROKER_ORDER_REJECTED', `Bybit rejected the request: ${msg}`, 422);
    }
    return data?.result || {};
  }
  return {
    async sync() {
      const [balRes, ordRes] = await Promise.all([
        call('/v5/account/wallet-balance', { query: 'accountType=UNIFIED' }),
        call('/v5/order/realtime', { query: 'category=spot' }).catch(() => ({ list: [] })),
      ]);
      const acct = (Array.isArray(balRes?.list) ? balRes.list : [])[0] || {};
      const coins = Array.isArray(acct.coin) ? acct.coin : [];
      let cashUsd = 0;
      const positions = [];
      for (const c of coins) {
        const sym = String(c.coin || '').toUpperCase();
        const qty = Number(c.walletBalance ?? 0);
        if (!sym || !(qty > 0)) continue;
        if (sym === 'USDT' || sym === 'USDC' || sym === 'USD') cashUsd += qty;
        positions.push({
          symbol: (sym === 'USDT' || sym === 'USDC' || sym === 'USD') ? sym : `${sym}-USD`,
          brokerSymbol: (sym === 'USDT' || sym === 'USDC' || sym === 'USD') ? sym : `${sym}USDT`,
          assetClass: 'crypto',
          quantity: String(qty),
          marketValue: c.usdValue != null ? String(Number(c.usdValue).toFixed(2)) : null,
          averageEntryPrice: null,
          currency: 'USD',
          source: `Bybit ${mode === 'live' ? 'Live' : 'Testnet'}`,
          origin: 'broker_synchronized',
        });
      }
      const totalEq = Number(acct.totalEquity ?? cashUsd);
      const orders = (Array.isArray(ordRes?.list) ? ordRes.list : []).map(o => ({
        id: `${o.symbol}:${o.orderId}`,
        symbol: String(o.symbol || ''),
        side: String(o.side || 'Buy').toLowerCase(),
        quantity: String(o.qty ?? '0'),
        filledQuantity: String(o.cumExecQty ?? '0'),
        type: String(o.orderType || 'Limit').toLowerCase(),
        limitPrice: o.price && Number(o.price) > 0 ? String(o.price) : null,
        status: String(o.orderStatus || 'New').toLowerCase(),
        updatedAt: o.updatedTime ? new Date(Number(o.updatedTime)).toISOString() : null,
      }));
      return {
        accountId: `byb-${mode}-${creds.apiKey.slice(0, 6)}`,
        accountLabel: `Bybit ${mode === 'live' ? 'Live' : 'Testnet'} • ${creds.apiKey.slice(-6)}`,
        balances: {
          currency: 'USD',
          cash: String(cashUsd.toFixed(2)),
          equity: String(totalEq.toFixed(2)),
          buyingPower: String(Number(acct.totalAvailableBalance ?? cashUsd).toFixed(2)),
          lastEquity: String(totalEq.toFixed(2)),
        },
        positions,
        orders,
      };
    },
    async placeOrder(order) {
      if (!['market', 'limit'].includes(order.type)) fail('UNSUPPORTED_ORDER', 'Bybit Spot supports Market and Limit orders.', 400);
      const symbol = normalizeSpotPair(order.symbol, 'USDT');
      const bodyObj = {
        category: 'spot',
        symbol,
        side: order.side === 'sell' ? 'Sell' : 'Buy',
        orderType: order.type === 'limit' ? 'Limit' : 'Market',
        qty: order.quantity,
        ...(order.type === 'market' ? { marketUnit: 'baseCoin' } : { price: order.limitPrice, timeInForce: 'GTC' }),
        orderLinkId: order.clientOrderId.slice(0, 36),
      };
      const res = await call('/v5/order/create', { method: 'POST', bodyObj });
      return {
        brokerOrderId: `${symbol}:${res.orderId || order.clientOrderId}`,
        status: 'accepted',
        symbol,
        side: order.side,
        quantity: String(order.quantity),
        filledQuantity: '0',
        averageFillPrice: null,
      };
    },
    async cancelOrder(brokerOrderId) {
      const [symbol, orderId] = String(brokerOrderId || '').split(':');
      if (!symbol || !orderId) fail('INVALID_ORDER_ID', 'Bybit cancel requires SYMBOL:ORDER_ID.', 400);
      await call('/v5/order/cancel', { method: 'POST', bodyObj: { category: 'spot', symbol, orderId } });
      return { canceled: true, brokerOrderId };
    },
  };
}

// ---- Adapter 11: Revolut X Crypto Exchange API v1.0 (Ed25519 Signed) ----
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
      if (!['market', 'limit'].includes(order.type)) fail('UNSUPPORTED_ORDER', 'Revolut X supports Market and Limit orders.', 400);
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

// ---- Adapter 12: Kraken Pro REST API v0 (HMAC-SHA512 Signed) ----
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
          source: 'Kraken Pro',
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
      const krakenType = { market: 'market', limit: 'limit', stop: 'stop-loss', stop_limit: 'stop-loss-limit' }[order.type] || 'market';
      const params = {
        pair: /USD$|EUR$|GBP$|USDT$/.test(pair) ? pair : `${pair}USD`,
        type: order.side,
        ordertype: krakenType,
        volume: order.quantity,
        ...(order.type === 'limit' ? { price: order.limitPrice } : {}),
        ...(order.type === 'stop' ? { price: order.stopPrice } : {}),
        ...(order.type === 'stop_limit' ? { price: order.stopPrice, price2: order.limitPrice } : {}),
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

// ---- Adapter 13: Interactive Brokers Flex Web Service v3 (Read-Only Live Sync) ----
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
      fail('BROKER_READ_ONLY', 'Interactive Brokers Flex is read-only holdings sync. Place orders at IBKR or connect a trading broker (Trading 212, Robinhood, Alpaca, Tradier, Public.com, SnapTrade, Coinbase, Binance, OKX, Bybit, Revolut X, Kraken).', 403);
    },
    async cancelOrder() {
      fail('BROKER_READ_ONLY', 'Interactive Brokers Flex is read-only.', 403);
    },
  };
}

function adapterFor(adapter, creds, mode, fetcher, clock, env) {
  if (adapter === 'alpaca_key') return createAlpacaKeyAdapter(creds, mode, fetcher);
  if (adapter === 'trading212') return createTrading212Adapter(creds, mode, fetcher);
  if (adapter === 'robinhood_crypto') return createRobinhoodCryptoAdapter(creds, fetcher, clock);
  if (adapter === 'tastytrade') return createTastytradeAdapter(creds, mode, fetcher);
  if (adapter === 'tradier') return createTradierAdapter(creds, mode, fetcher);
  if (adapter === 'public_com') return createPublicComAdapter(creds, fetcher);
  if (adapter === 'snaptrade') return createSnapTradeAdapter(creds, env, fetcher, clock);
  if (adapter === 'coinbase') return createCoinbaseAdapter(creds, fetcher, clock);
  if (adapter === 'gemini') return createGeminiAdapter(creds, mode, fetcher, clock);
  if (adapter === 'binance_us') return createBinanceAdapter(creds, 'live', fetcher, clock, { us: true });
  if (adapter === 'binance') return createBinanceAdapter(creds, mode, fetcher, clock, { us: false });
  if (adapter === 'okx') return createOkxAdapter(creds, mode, fetcher, clock);
  if (adapter === 'bybit') return createBybitAdapter(creds, mode, fetcher, clock);
  if (adapter === 'revolut_x') return createRevolutXAdapter(creds, fetcher, clock);
  if (adapter === 'kraken') return createKrakenAdapter(creds, fetcher, clock);
  if (adapter === 'ibkr_flex') return createIbkrFlexAdapter(creds, fetcher);
  const stockExtClient = createStockExtAdapter(adapter, creds, mode, fetcher, clock);
  if (stockExtClient) return stockExtClient;
  const universalClient = createUniversalAdapter(adapter, creds, mode, fetcher, clock);
  if (universalClient) return universalClient;
  const globalClient = createGlobalAdapter(adapter, creds, mode, fetcher, clock, env);
  if (globalClient) return globalClient;
  fail('UNKNOWN_BROKER', 'Unsupported broker adapter.', 400);
}

function extractCredentials(adapter, body, env) {
  const reqStr = (k, label, max = 4096) => {
    const v = String(body[k] ?? '').trim();
    if (!v || v.length > max) fail('INVALID_CREDENTIALS', `Provide a valid ${label}.`, 400);
    return v;
  };
  const optStr = (k, max = 512) => {
    const v = String(body[k] ?? '').trim();
    return v ? v.slice(0, max) : '';
  };
  if (adapter === 'alpaca_key') {
    return { apiKey: reqStr('apiKey', 'Alpaca API Key ID', 128), apiSecret: reqStr('apiSecret', 'Alpaca API Secret Key', 256) };
  }
  if (adapter === 'trading212') {
    const apiKey = reqStr('apiKey', 'Trading 212 API Key', 256);
    const apiSecret = optStr('apiSecret', 256);
    return apiSecret ? { apiKey, apiSecret } : { apiKey };
  }
  if (adapter === 'robinhood_crypto') {
    const apiKey = reqStr('apiKey', 'Robinhood Crypto API Key', 256);
    const privateKey = reqStr('privateKey', 'Ed25519 Private Key', 4096);
    signRobinhoodCryptoRequest({ apiKey, timestamp: '0', path: '/api/v1/crypto/trading/accounts/', method: 'GET', privateKey });
    return { apiKey, privateKey };
  }
  if (adapter === 'tradier') {
    const accessToken = reqStr('accessToken', 'Tradier Access Token', 512);
    const accountId = optStr('accountId', 64);
    return accountId ? { accessToken, accountId } : { accessToken };
  }
  if (adapter === 'public_com') {
    const apiSecret = reqStr('apiSecret', 'Public.com Personal API Secret', 512);
    const accountId = optStr('accountId', 64);
    return accountId ? { apiSecret, accountId } : { apiSecret };
  }
  if (adapter === 'snaptrade') {
    const userId = reqStr('userId', 'SnapTrade User ID', 128);
    const userSecret = reqStr('userSecret', 'SnapTrade User Secret', 256);
    const clientId = optStr('clientId', 128) || env?.SNAPTRADE_CLIENT_ID || '';
    const consumerKey = optStr('consumerKey', 256) || env?.SNAPTRADE_CONSUMER_KEY || '';
    if (!clientId || !consumerKey) {
      fail('INVALID_CREDENTIALS', 'Provide SnapTrade Client ID and Consumer Key (or configure workspace SnapTrade keys).', 400);
    }
    const accountId = optStr('accountId', 128);
    return { userId, userSecret, clientId, consumerKey, ...(accountId ? { accountId } : {}) };
  }
  if (adapter === 'coinbase') {
    const apiKeyName = reqStr('apiKeyName', 'Coinbase CDP API Key Name', 256);
    const privateKeyPem = reqStr('privateKeyPem', 'Coinbase CDP Private Key PEM', 4096);
    signCoinbaseCdpJwt({ apiKeyName, privateKeyPem, method: 'GET', path: '/api/v3/brokerage/accounts', nowSec: 1700000000 });
    return { apiKeyName, privateKeyPem };
  }
  if (adapter === 'tastytrade') {
    const clientId = reqStr('clientId', 'tastytrade OAuth Client ID', 256);
    const clientSecret = reqStr('clientSecret', 'tastytrade OAuth Client Secret', 256);
    const refreshToken = reqStr('refreshToken', 'tastytrade OAuth Refresh Token', 2048);
    const accountNumber = optStr('accountNumber', 64);
    return accountNumber ? { clientId, clientSecret, refreshToken, accountNumber } : { clientId, clientSecret, refreshToken };
  }
  if (adapter === 'gemini') {
    return { apiKey: reqStr('apiKey', 'Gemini API Key', 256), apiSecret: reqStr('apiSecret', 'Gemini API Secret', 256) };
  }
  if (adapter === 'binance_us' || adapter === 'binance') {
    return { apiKey: reqStr('apiKey', 'Binance API Key', 256), apiSecret: reqStr('apiSecret', 'Binance Secret Key', 256) };
  }
  if (adapter === 'okx') {
    return {
      apiKey: reqStr('apiKey', 'OKX API Key', 256),
      apiSecret: reqStr('apiSecret', 'OKX Secret Key', 256),
      passphrase: reqStr('passphrase', 'OKX API Passphrase', 256),
    };
  }
  if (adapter === 'bybit') {
    return { apiKey: reqStr('apiKey', 'Bybit API Key', 256), apiSecret: reqStr('apiSecret', 'Bybit Secret Key', 256) };
  }
  if (adapter === 'revolut_x') {
    const apiKey = reqStr('apiKey', 'Revolut X API Key', 128);
    const privateKeyPem = reqStr('privateKeyPem', 'Ed25519 Private Key PEM', 4096);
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
  const stockExtCreds = extractStockExtCredentials(adapter, body);
  if (stockExtCreds) return stockExtCreds;
  const universalCreds = extractUniversalCredentials(adapter, body);
  if (universalCreds) return universalCreds;
  const globalCreds = extractGlobalCredentials(adapter, body, env);
  if (globalCreds) return globalCreds;
  fail('UNKNOWN_BROKER', 'Unsupported broker adapter.', 400);
}

export async function connectDirectBroker(ctx, body) {
  requestId(body.requestId);
  await ctx.requireFeature('broker.connect');
  const dryRun = body.dryRun === true;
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
      fail('LIVE_RELEASE_BLOCKED', 'Live real-money trading is restricted to verified live releases or workspace owners. Connect a Paper/Practice/Testnet account or IBKR Flex read-only sync.', 403);
    }
    if (!dryRun && body.liveConfirmed !== true) {
      fail('LIVE_CONSENT_REQUIRED', 'Confirm that this connects a real-money live trading account.', 400);
    }
  }

  const creds = extractCredentials(adapter, body, ctx.env);
  const fetcher = ctx.fetcher || fetch;
  const clock = ctx.clock || (() => ctx.now || Date.now());
  const client = adapterFor(adapter, creds, mode, fetcher, clock, ctx.env);
  const t0 = Date.now();
  const synced = await client.sync();
  const latencyMs = Math.max(1, Date.now() - t0);

  if (dryRun) {
    return {
      dryRun: true,
      ok: true,
      latencyMs,
      adapter,
      provider: meta.name,
      mode,
      canTrade: meta.canTrade === true,
      accountLabel: synced.accountLabel,
      balances: synced.balances,
      positionsCount: Array.isArray(synced.positions) ? synced.positions.length : 0,
      ordersCount: Array.isArray(synced.orders) ? synced.orders.length : 0,
      samplePositions: (Array.isArray(synced.positions) ? synced.positions : []).slice(0, 4).map(p => ({
        symbol: p.symbol,
        quantity: p.quantity,
        marketValue: p.marketValue,
        currency: p.currency,
      })),
    };
  }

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
  const client = adapterFor(row.value.adapter, creds, row.value.mode, ctx.fetcher || fetch, clock, ctx.env);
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
  if (!['market', 'limit', 'stop', 'stop_limit'].includes(type)) fail('UNSUPPORTED_ORDER', 'Choose market, limit, stop, or stop_limit order type.', 400);
  const quantity = cleanPositiveNumber(body.quantity, 'order quantity');
  const limitPrice = ['limit', 'stop_limit'].includes(type) ? cleanPositiveNumber(body.limitPrice, 'limit price') : null;
  const stopPrice = ['stop', 'stop_limit'].includes(type) ? cleanPositiveNumber(body.stopPrice, 'stop trigger price') : null;

  const key = `${ctx.user.id}:${body.connectionId}`;
  const row = await owned(ctx.store, 'broker_connections', key, ctx.user.id);
  const conn = row.value;
  const symbol = conn.adapter === 'trading212' && String(body.symbol || '').includes('_')
    ? toTrading212Ticker(body.symbol)
    : cleanSymbol(body.symbol || body.instrumentId?.split(':')[1] || '', {
      allowColon: ['saxo', 'zerodha_kite', 'upstox', 'dhan', 'angelone', 'fyers', 'nortivo_bridge', 'ibkr_web', 'topstepx', 'dxtrade'].includes(conn.adapter),
    });
  const meta = DIRECT_BROKER_MAP[conn.adapter];
  if (!meta) fail('UNKNOWN_BROKER', 'This connection is not a direct broker.', 400);
  if (!meta.canTrade) fail('BROKER_READ_ONLY', `${meta.name} is read-only holdings sync.`, 403);
  if (Array.isArray(meta.orderTypes) && meta.orderTypes.length && !meta.orderTypes.includes(type)) {
    fail('UNSUPPORTED_ORDER', `${meta.name} supports: ${meta.orderTypes.join(', ')} orders.`, 400);
  }
  if (conn.status !== 'connected') fail('BROKER_AUTHORIZATION_REQUIRED', 'Reconnect this broker before placing orders.', 403);
  const release = await liveRelease(ctx);
  if (conn.mode === 'live' && !canUseLiveBroker(ctx, release.enabled)) {
    fail('LIVE_RELEASE_BLOCKED', 'Live real-money trading is restricted to verified live releases or workspace owners.', 403);
  }

  // Idempotency guard via order_intents
  const intentKey = `${ctx.user.id}:${rid}`;
  const digest = commandDigest({ connectionId: conn.id, symbol, side, quantity, type, limitPrice, stopPrice });
  const existing = await ctx.store.get('order_intents', intentKey);
  if (existing) {
    if (existing.ownerId !== ctx.user.id || existing.value.digest !== digest) {
      fail('IDEMPOTENCY_CONFLICT', 'This order request ID was already used.', 409);
    }
    return { intent: existing.value, replayed: true, mode: conn.mode };
  }

  // Risk guard: check estimated notional when limitPrice, stopPrice, or referencePrice is provided
  const refPx = Number(limitPrice || stopPrice || body.referencePrice || 0);
  const maxNotional = Number(conn.risk?.maxOrderNotional || 0);
  if (refPx > 0 && maxNotional > 0 && Number(quantity) * refPx > maxNotional) {
    fail('ORDER_LIMIT', `Estimated order value exceeds your $${maxNotional.toLocaleString('en-US')} per-order limit. Update risk limits to override.`, 409);
  }

  const creds = decryptDirectCredentials(conn.token, ctx.user.id, conn.id, ctx.env, conn.mode);
  const clock = ctx.clock || (() => ctx.now || Date.now());
  const client = adapterFor(conn.adapter, creds, conn.mode, ctx.fetcher || fetch, clock, ctx.env);
  const clientOrderId = `ntv-${crypto.createHash('sha256').update(`${ctx.user.id}:${rid}`).digest('hex').slice(0, 28)}`;

  const placed = await client.placeOrder({
    symbol,
    side,
    quantity,
    type,
    limitPrice,
    stopPrice,
    referencePrice: body.referencePrice || null,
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
    stopPrice,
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
  const client = adapterFor(conn.adapter, creds, conn.mode, ctx.fetcher || fetch, clock, ctx.env);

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
