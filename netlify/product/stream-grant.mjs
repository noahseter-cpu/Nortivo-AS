import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { fail, isLocalRuntime } from '../terminal/security.mjs';
import { isOwnerContext } from './owner.mjs';
import { instrument } from './providers-data.mjs';
import { cryptoInstrument } from './nortivo-crypto-live.mjs';
import { rightsFor, NORTIVO_ENGINE_PROVIDER, isNortivoEngineCapability } from './providers-core.mjs';

const signing = (secret, value) => createHmac('sha256',secret).update(value).digest();
export const streamSecretReady = env => typeof env.PRODUCT_QUOTE_STREAM_SECRET === 'string'
  && Buffer.byteLength(env.PRODUCT_QUOTE_STREAM_SECRET) >= 32
  && env.PRODUCT_QUOTE_STREAM_SECRET !== env.TERMINAL_SESSION_SECRET;

const streams=['twelve','tencent','alpaca-iex','alpaca-sip',NORTIVO_ENGINE_PROVIDER,'nortivo_crypto'];

function commercial(env,feed) {
  if(!streams.includes(feed))return null;
  if(feed==='nortivo_crypto'){
    let manifest;
    try{manifest=JSON.parse(env.PRODUCT_PROVIDER_RIGHTS_JSON||'{}');}catch{manifest={};}
    if(manifest&&Object.hasOwn(manifest,'crypto')){
      const licence=manifest.crypto;
      const validUntil=Date.parse(licence?.validUntil);
      return licence?.streaming===true&&validUntil>Date.now()?{feed,validUntil}:null;
    }
    return isNortivoEngineCapability(env,'market')?{feed}:null;
  }
  if(feed===NORTIVO_ENGINE_PROVIDER){
    const rights=rightsFor(env,'market',NORTIVO_ENGINE_PROVIDER);
    if(!rights.ready||rights.delayMinutes!==0)return null;
    let manifest;
    try{manifest=JSON.parse(env.PRODUCT_PROVIDER_RIGHTS_JSON||'{}');}catch{manifest={};}
    if(manifest&&Object.hasOwn(manifest,'market')){
      const licence=manifest.market;
      return licence?.streaming===true?{feed,validUntil:Date.parse(licence.validUntil)}:null;
    }
    return isNortivoEngineCapability(env,'market')?{feed}:null;
  }
  const key=feed==='twelve'?'market':feed;
  const rights=rightsFor(env,key,feed.startsWith('alpaca-')?'alpaca':feed);
  if (!rights.ready || rights.delayMinutes!==0)return null;
  const licence=JSON.parse(env.PRODUCT_PROVIDER_RIGHTS_JSON)[key];
  return licence.streaming===true?{feed,validUntil:Date.parse(licence.validUntil)}:null;
}

function streamFeed(ctx) {
  const {env}=ctx;
  if(isLocalRuntime(env)&&env.PRODUCT_STREAM_FIXTURE==='true'){
    const preview=env.PRODUCT_LOCAL_TENCENT==='true'&&/^http:\/\/127\.0\.0\.1:\d+$/.test(ctx.origin);
    return {feed:preview?'tencent':'fixture'};
  }
  const owner=isOwnerContext(ctx)&&streams.includes(env.PRODUCT_OWNER_QUOTE_FEED);
  const primary=owner?{feed:env.PRODUCT_OWNER_QUOTE_FEED}:commercial(env,env.PRODUCT_CUSTOMER_QUOTE_FEED);
  if(!primary||primary.feed==='tencent'||env.PRODUCT_TENCENT_FALLBACK!=='true')return primary;
  const backup=owner?{feed:'tencent'}:commercial(env,'tencent');
  if(!backup)return primary;
  return {...primary,fallback:'tencent',validUntil:owner?undefined:Math.min(primary.validUntil,backup.validUntil)};
}

export function streamSettings(ctx) {
  if (ctx.entitlements?.tier !== 'pro' || ctx.account?.disabled || ctx.account?.deletionRequest || !streamSecretReady(ctx.env)) return null;
  const {env,origin} = ctx;
  let endpoint;
  try { endpoint = new URL(env.PRODUCT_QUOTE_STREAM_URL); } catch { return null; }
  if (endpoint.pathname !== '/v1/quotes' || endpoint.search || endpoint.hash || endpoint.username || endpoint.password) return null;
  const local = isLocalRuntime(env) && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin) && endpoint.hostname === '127.0.0.1' && endpoint.protocol === 'ws:';
  if (!local && (origin !== 'https://invest.nortivo.no' || endpoint.protocol !== 'wss:')) return null;
  const source = streamFeed(ctx);
  return source && {url:endpoint.href,...source};
}

// A grant contains no session token or account details. It authorizes a single
// selection and up to seven saved symbols for at most one minute. Renewal repeats the normal API checks.
export async function issueStreamGrant(ctx,body) {
  const settings = streamSettings(ctx);
  if (!settings) fail('STREAM_DISABLED','Streaming is unavailable for this account.',403);
  if (typeof body?.instrumentId !== 'string') fail('INVALID_SYMBOL','Select an instrument.',400);
  const {id} = instrument(body.instrumentId);
  if (settings.feed === 'tencent' && /\.US:USD$/.test(id)) fail('INVALID_SYMBOL','Choose the base US symbol.',400);
  await ctx.rate('stream-ticket',ctx.user.id,30,60000);
  const secret=ctx.env.PRODUCT_QUOTE_STREAM_SECRET;
  const expiresAt=Math.min(ctx.now+60000, Number(ctx.user.session_expires_at),
    ctx.entitlements.paidUntil ?? Infinity, settings.validUntil ?? Infinity);
  if (!Number.isSafeInteger(expiresAt) || expiresAt<=ctx.now+1000) fail('AUTH_REQUIRED','Refresh your session.',401);
  const watch=[];
  if(body.watch===true && Array.isArray(ctx.account?.watchlist)){
    for(const key of ctx.account.watchlist){
      if(key===id || typeof key!=='string' || watch.includes(key) || /\.US:USD$/.test(key))continue;
      try { watch.push(instrument(key).id); } catch { continue; }
      if(watch.length===7)break;
    }
  }
  const payload=Buffer.from(JSON.stringify({
    v:1, origin:ctx.origin, instrumentId:id, watch, feed:settings.feed, nonce:randomUUID(),
    ...(settings.fallback&&!/\.US:USD$/.test(id)?{fallback:settings.fallback}:{}),
    subject:signing(secret,'stream-session:'+ctx.sessionHash).toString('base64url'),
    issuedAt:ctx.now, expiresAt,
  })).toString('base64url');
  return {url:settings.url, ticket:payload+'.'+signing(secret,'quote-v1:'+payload).toString('base64url'),
    renewAfterMs:Math.min(42000,expiresAt-ctx.now-500)};
}

export async function issueCryptoStreamGrant(ctx,body) {
  if (ctx.entitlements?.tier !== 'pro' || ctx.account?.disabled || ctx.account?.deletionRequest || !streamSecretReady(ctx.env)) {
    fail('STREAM_DISABLED','Streaming is unavailable for this account.',403);
  }
  const {env,origin} = ctx;
  let endpoint;
  try { endpoint = new URL(env.PRODUCT_QUOTE_STREAM_URL); } catch { fail('STREAM_DISABLED','Streaming is unavailable for this account.',403); }
  if (endpoint.pathname !== '/v1/quotes' || endpoint.search || endpoint.hash || endpoint.username || endpoint.password) {
    fail('STREAM_DISABLED','Streaming is unavailable for this account.',403);
  }
  const local = isLocalRuntime(env) && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin) && endpoint.hostname === '127.0.0.1' && endpoint.protocol === 'ws:';
  if (!local && (origin !== 'https://invest.nortivo.no' || endpoint.protocol !== 'wss:')) {
    fail('STREAM_DISABLED','Streaming is unavailable for this account.',403);
  }
  const cryptoAllowed = (local && env.PRODUCT_CRYPTO_STREAM === 'true')
    || (isOwnerContext(ctx) && env.PRODUCT_CRYPTO_STREAM === 'true')
    || commercial(env,'nortivo_crypto');
  if (!cryptoAllowed) fail('STREAM_DISABLED','Crypto streaming is unavailable for this account.',403);
  const target = cryptoInstrument(body?.pair ?? body?.instrumentId);
  await ctx.rate('stream-ticket',ctx.user.id,30,60000);
  const validUntil = typeof cryptoAllowed === 'object' ? cryptoAllowed.validUntil : undefined;
  const expiresAt=Math.min(ctx.now+60000, Number(ctx.user.session_expires_at),
    ctx.entitlements.paidUntil ?? Infinity, validUntil ?? Infinity);
  if (!Number.isSafeInteger(expiresAt) || expiresAt<=ctx.now+1000) fail('AUTH_REQUIRED','Refresh your session.',401);
  const watch=[];
  if(Array.isArray(body?.watchPairs)){
    for(const raw of body.watchPairs){
      try {
        const w = cryptoInstrument(raw);
        if(w.id===target.id || watch.includes(w.id))continue;
        watch.push(w.id);
      } catch { continue; }
      if(watch.length===7)break;
    }
  }
  const secret=ctx.env.PRODUCT_QUOTE_STREAM_SECRET;
  const payload=Buffer.from(JSON.stringify({
    v:1, origin:ctx.origin, instrumentId:target.id, watch, feed:'nortivo_crypto', nonce:randomUUID(),
    subject:signing(secret,'stream-session:'+ctx.sessionHash).toString('base64url'),
    issuedAt:ctx.now, expiresAt,
  })).toString('base64url');
  return {url:endpoint.href, ticket:payload+'.'+signing(secret,'quote-v1:'+payload).toString('base64url'),
    renewAfterMs:Math.min(42000,expiresAt-ctx.now-500)};
}

export function verifyStreamGrant(ticket,secret,origin,now) {
  if (typeof ticket!=='string' || ticket.length>1500 || !/^[\w-]+\.[\w-]{43}$/.test(ticket)) return null;
  const [payload,mac]=ticket.split('.');
  const expected=signing(secret,'quote-v1:'+payload);
  const actual=Buffer.from(mac,'base64url');
  if (actual.length!==expected.length || !timingSafeEqual(actual,expected)) return null;
  try {
    const grant=JSON.parse(Buffer.from(payload,'base64url'));
    if (grant.v!==1 || grant.origin!==origin || !Number.isSafeInteger(grant.issuedAt) ||
        !Number.isSafeInteger(grant.expiresAt) || grant.issuedAt>now+1000 || now-grant.issuedAt>15000 ||
        grant.expiresAt<=now || grant.expiresAt-grant.issuedAt>60000 || !grant.nonce ||
        !grant.subject || !['fixture',...streams].includes(grant.feed) ||
        grant.fallback!==undefined&&(grant.fallback!=='tencent'||['fixture','tencent','nortivo_crypto'].includes(grant.feed))) return null;
    if(!Array.isArray(grant.watch)||grant.watch.length>7)return null;
    const parse=grant.feed==='nortivo_crypto'?cryptoInstrument:instrument;
    return {...grant,...parse(grant.instrumentId),watch:grant.watch.map(parse)};
  } catch { return null; }
}
