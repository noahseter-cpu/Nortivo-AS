import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalStore } from '../netlify/terminal/store-local.mjs';
import { createDataProviders } from '../netlify/product/providers-data.mjs';
import { createProviderTransport } from '../netlify/product/providers-core.mjs';

const START = Date.parse('2026-12-11T16:30:00Z');
const stock = { instrumentId: 'XNAS:AAPL:USD' };
function settings(rights = {}) {
  return {
    TERMINAL_ORIGIN:'https://invest.example.test',
    TWELVE_DATA_API_KEY:'fixture-only',
    PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({ market:{
      provider:'twelve', documentRef:'fixture-only', validUntil:'2099-01-01T00:00:00Z',
      externalDisplay:true, markets:['US'], cacheSeconds:60, nonDisplay:true, delayMinutes:0, ...rights,
    } }),
  };
}
function quote(at = START) {
  return Response.json({symbol:'AAPL', mic_code:'XNAS', currency:'USD', close:'100.50', is_market_open:true, timestamp:Math.floor(at/1000)});
}
async function fixture(t) {
  const database = await createLocalStore(':memory:');
  t.after(() => database.close());
  return database.product;
}

test('simultaneous commercial reads share one upstream request and return separate data', async t => {
  const store = await fixture(t);
  let calls = 0;
  const fetcher = async () => { calls++; return quote(); };
  const read = () => createDataProviders(settings({cacheSeconds:0}),fetcher,store,() => START).quotes(stock);
  const responses = await Promise.all(Array.from({length:10}, read));
  assert.equal(calls,1);
  assert.equal((await store.get('provider_meter','twelve')).value.upstreamRequests,1);
  responses[0].quote.price = '99';
  assert.equal(responses[1].quote.price,'100.50');
  await read();
  assert.equal(calls,2,'completed reads cannot bypass a zero-cache allowance');
});

test('provider scope, credentials, origin, deployment and request headers separate commercial reads', async t => {
  const store = await fixture(t), other = await fixture(t);
  let calls = 0;
  const fetcher = async () => { calls++; return quote(); };
  const read = (env,db = store,fetch = fetcher) => createDataProviders(env,fetch,db,() => START).quotes(stock);
  const responses = await Promise.all([
    read(settings()), read(settings({nonDisplay:false,delayMinutes:15})),
    read({...settings(),TWELVE_DATA_API_KEY:'rotated-fixture'}),
    read({...settings(),TERMINAL_ORIGIN:'https://preview.example.test'}),
    read(settings(),other), read(settings(),store,async () => fetcher()),
  ]);
  assert.equal(calls,6);
  assert.equal(responses[1].quote.executionEligible,false);
  const calendar = {provider:'tradingeconomics',documentRef:'calendar-only',validUntil:'2099-01-01T00:00:00Z',externalDisplay:true,markets:['global'],cacheSeconds:60};
  const calendarRead = key => createDataProviders({
    PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({calendar}),TRADING_ECONOMICS_API_KEY:key,
  }, async () => { calls++; return Response.json([]); },store,() => START).calendar();
  await calendarRead('first-fixture'); await calendarRead('next-fixture');
  assert.equal(calls,8);
  const privateRead = () => createProviderTransport({env:{},store,fetcher,clock:()=>START}).request({
    provider:'alpaca',capability:'owner_market',url:'https://fixture.test/owner',rights:{ready:true,cacheSeconds:0,scope:'owner_private'},
    normalize:value=>value,recordSuccess:false,
  });
  await Promise.all([privateRead(),privateRead()]);
  assert.equal(calls,10);
});

test('a changed licence or stale source cannot yield an executable cached quote', async t => {
  const store = await fixture(t);
  let now = START, calls = 0;
  const fetcher = async () => { calls++; return quote(START-14000); };
  const read = rights => createDataProviders(settings(rights),fetcher,store,() => now).quotes(stock);
  const old = await read();
  assert.equal(old.quote.freshness,'current');
  assert.equal(old.quote.executionEligible,true);
  now += 2000;
  const refreshed = await read();
  assert.equal(refreshed.cacheHit,false);
  assert.equal(refreshed.quote.freshness,'stale');
  assert.equal(refreshed.quote.executionEligible,false);
  assert.equal(refreshed.quote.receivedAt,new Date(now).toISOString());
  assert.equal(refreshed.quote.asOf,old.quote.asOf);
  const repeated = await read();
  assert.equal(repeated.cacheHit,true);
  assert.equal(repeated.quote.executionEligible,false);
  const changed = await read({nonDisplay:false,delayMinutes:15});
  assert.equal(changed.quote.delayMinutes,15);
  assert.equal(changed.quote.executionEligible,false);
  assert.equal(calls,3);
});

test('validate resolution before spending credits and assess quote freshness on receipt', async t => {
  const store = await fixture(t);
  let now = START, calls = 0;
  const providers = createDataProviders(settings(), async () => {
    calls++; now+=3000; return quote(START-119000);
  },store,() => now);
  await assert.rejects(providers.quotes({...stock,resolution:'42m'}),{code:'INVALID_TIMEFRAME'});
  assert.equal(calls,0);
  const result = await providers.quotes(stock);
  assert.equal(result.quote.receivedAt,new Date(now).toISOString());
  assert.equal(result.quote.freshness,'stale');
  assert.equal(result.quote.executionEligible,false);
});

for (const kind of ['seconds','HTTP date']) test('upstream 429 honors Retry-After in '+kind+' and releases failed reads',async t => {
  const store = await fixture(t);
  let now = START, calls = 0;
  const providers = createDataProviders(settings(),async () => {
    if (++calls>1) return quote(now);
    now+=2500;
    const delay = kind==='seconds' ? '90' : new Date(now+90500).toUTCString();
    return new Response('private upstream text',{status:429,headers:{'Retry-After':delay}});
  },store,()=>now);
  const deadline=START+(kind==='seconds'?92500:93000);
  const results=await Promise.allSettled([providers.quotes(stock),providers.quotes(stock)]);
  for (const result of results) {
    assert.equal(result.reason.code,'PROVIDER_RATE_LIMIT');
    assert.equal(result.reason.retryAfter,Math.ceil((deadline-now)/1000));
    assert.doesNotMatch(result.reason.message,/private upstream text/);
  }
  const health=(await store.get('provider_health','market')).value;
  assert.equal(health.retryAt,deadline);
  assert.doesNotMatch(JSON.stringify(health),/private upstream text|fixture-only/);
  now=deadline-1;
  await assert.rejects(providers.quotes(stock),{code:'PROVIDER_BACKOFF'});
  assert.equal(calls,1);
  now=deadline;
  assert.equal((await providers.quotes(stock)).quote.executionEligible,true);
  assert.equal(calls,2);
});

test('another in-flight success cannot prematurely end an upstream rate limit', async t => {
  const store = await fixture(t);
  const pending = Promise.withResolvers(), entered = Promise.withResolvers();
  let calls = 0;
  const providers = createDataProviders(settings(),async () => {
    if (++calls === 1) { entered.resolve(); return pending.promise; }
    return new Response(null,{status:429,headers:{'Retry-After':'60'}});
  },store,()=>START);
  const waiting = providers.quotes(stock);
  await entered.promise;
  await assert.rejects(providers.catalog({q:'Apple'}),{code:'PROVIDER_RATE_LIMIT'});
  pending.resolve(quote());
  assert.equal((await waiting).quote.price,'100.50');
  await assert.rejects(providers.catalog({q:'Tesla'}),{code:'PROVIDER_BACKOFF'});
  assert.equal(calls,2);
  assert.equal((await store.get('provider_health','market')).value.retryAt,START+60000);
});

test('local credit exhaustion reports the exact next fixed minute without another upstream charge',async t => {
  const store=await fixture(t);
  let now=START+41000, calls=0;
  const env={...settings({cacheSeconds:0}),PRODUCT_TWELVE_CREDITS_PER_MINUTE:'1'};
  const providers=createDataProviders(env,async()=>{calls++;return quote(now);},store,()=>now);
  await providers.quotes(stock);
  await assert.rejects(providers.quotes(stock),{code:'PROVIDER_RATE_LIMIT',retryAfter:19});
  assert.equal(calls,1);
  now+=19000;
  await providers.quotes(stock);
  assert.equal(calls,2);
});

test('in-flight licence changes cannot turn a display-only observation into an execution price',async t=>{
  const store=await fixture(t), env=settings({nonDisplay:false,delayMinutes:15});
  const providers=createDataProviders(env,async()=>{
    env.PRODUCT_PROVIDER_RIGHTS_JSON=settings().PRODUCT_PROVIDER_RIGHTS_JSON;
    return quote();
  },store,()=>START);
  await assert.rejects(providers.quotes(stock),{code:'COMMERCIAL_PERMISSION_REQUIRED'});
});
