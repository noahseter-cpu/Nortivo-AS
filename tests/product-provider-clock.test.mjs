import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocalStore} from '../netlify/terminal/store-local.mjs';
import {createInitialState} from '../netlify/terminal/engine.mjs';
import {sha256} from '../netlify/terminal/security.mjs';
import {createOwnerGrant} from '../netlify/product/owner.mjs';
import {createProductHandler} from '../netlify/product/service.mjs';
import {getProviders} from '../netlify/product/providers.mjs';
import {createDataProviders,instrument,normalizeCandles,normalizeQuote} from '../netlify/product/providers-data.mjs';
import {analyzeStock} from '../netlify/product/stock-analysis.mjs';

// Explicit local fixtures. Advancing this clock simulates RTT without waiting or contacting a provider.
const START=Date.parse('2026-11-18T20:19:44.823Z');
const ORIGIN='https://invest.nortivo.no';
const USER='a1111111-1111-4111-8111-111111111111';
const RAW=Buffer.alloc(32,21).toString('base64url');
const ENV={PRODUCT_ENABLED:'true',TERMINAL_ORIGIN:ORIGIN,TERMINAL_SESSION_SECRET:'fixture-session-secret-at-least-thirty-two-characters',
  PRODUCT_OWNER_MARKET_PROVIDER:'nortivo',APCA_API_KEY_ID:'fixture-key-only',APCA_API_SECRET_KEY:'fixture-secret-only'};
async function fixture(t,{sourceTimestamp='2026-11-18T20:19:48.527Z',assetLatency=1000,tradeLatency=4000}={}) {
  let current=START;
  const legacy=await createLocalStore(':memory:');t.after(()=>legacy.close());
  const user={id:USER,kind:'user',email:'owner-clock@example.test',created_at:START-86400000};
  const account={emailVerified:true,access:createOwnerGrant(START-86400000),billing:{status:'none',paidUntil:null}};
  await legacy.createUser(user,createInitialState({now:START}));
  await legacy.createSession({token_hash:sha256(RAW),user_id:USER,created_at:START-1000,expires_at:START+3600000});
  await legacy.product.transact([{ns:'accounts',key:USER,ownerId:USER,expectedVersion:null,value:account}]);
  const sessionTimes=[];const getSession=legacy.getSession.bind(legacy);
  legacy.getSession=(hash,now)=>{sessionTimes.push(now);return getSession(hash,now);};
  const fetcher=async value=>{
    const url=new URL(value);
    if(url.hostname==='paper-api.alpaca.markets'&&url.pathname==='/v2/assets/AAPL'){
      current+=assetLatency;return Response.json({id:'fixture-AAPL',class:'us_equity',exchange:'NASDAQ',symbol:'AAPL',name:'Apple Inc.',status:'active'});
    }
    if(url.hostname==='data.alpaca.markets'&&url.pathname==='/v2/stocks/AAPL/trades/latest'){
      current+=tradeLatency;return Response.json({symbol:'AAPL',trade:{p:100.25,s:10,t:sourceTimestamp,i:42}});
    }
    throw new Error('Unexpected fixture destination.');
  };
  const clock=()=>current;
  return {legacy,user,account,fetcher,clock,sessionTimes,sourceTimestamp};
}
function quoteRequest(){return {httpMethod:'GET',rawUrl:`${ORIGIN}/.netlify/functions/terminal?action=product-quotes&instrumentId=XNAS%3AAAPL%3AUSD`,
  headers:{origin:ORIGIN,cookie:`nortivo_terminal=${RAW}`},queryStringParameters:{action:'product-quotes',instrumentId:'XNAS:AAPL:USD'}};}

test('handler market receipt advances across network RTT while source and authorization times remain unchanged',async t=>{
  const f=await fixture(t);
  const handler=createProductHandler({store:f.legacy,env:ENV,now:f.clock,fetcher:f.fetcher,legacyHandler:()=>{throw new Error('Legacy path is not expected.');}});
  const response=await handler(quoteRequest());assert.equal(response.statusCode,200,response.body);
  const {quote}=JSON.parse(response.body);
  assert.equal(quote.sourceTimestamp,f.sourceTimestamp);
  assert.equal(quote.asOf,new Date(f.sourceTimestamp).toISOString());
  assert.equal(quote.receivedAt,new Date(START+5000).toISOString());
  assert.ok(Date.parse(quote.receivedAt)>=Date.parse(quote.sourceTimestamp));
  assert.equal(quote.freshness,'current');
  assert.deepEqual(f.sessionTimes,[START]);
});

test('handler freshness uses completion time so a quote can become stale during an in-flight request',async t=>{
  const sourceTimestamp=new Date(START-1000).toISOString();
  const f=await fixture(t,{sourceTimestamp,assetLatency:0,tradeLatency:121000});
  const handler=createProductHandler({store:f.legacy,env:ENV,now:f.clock,fetcher:f.fetcher,legacyHandler:()=>{throw new Error('Unexpected legacy call.');}});
  const response=await handler(quoteRequest());assert.equal(response.statusCode,200,response.body);
  const {quote}=JSON.parse(response.body);
  assert.equal(quote.sourceTimestamp,sourceTimestamp);
  assert.equal(quote.receivedAt,new Date(START+121000).toISOString());
  assert.equal(quote.freshness,'stale');
  assert.deepEqual(f.sessionTimes,[START]);
});

test('direct provider fixtures retain an explicitly supplied fixed context time',async t=>{
  const f=await fixture(t,{sourceTimestamp:new Date(START-1000).toISOString()});
  const providers=getProviders({env:ENV,user:f.user,account:f.account,store:f.legacy.product,fetcher:f.fetcher,now:START});
  const {quote}=await providers.quotes({instrumentId:'XNAS:AAPL:USD'});
  assert.equal(quote.receivedAt,new Date(START).toISOString());
});

test('provider contexts without an injected function or fixed time use the advancing wall clock',async t=>{
  const f=await fixture(t);t.mock.method(Date,'now',f.clock);
  const providers=getProviders({env:ENV,user:f.user,account:f.account,store:f.legacy.product,fetcher:f.fetcher});
  const {quote}=await providers.quotes({instrumentId:'XNAS:AAPL:USD'});
  assert.equal(quote.receivedAt,new Date(START+5000).toISOString());
  assert.equal(quote.sourceTimestamp,f.sourceTimestamp);
});

const now=Date.parse('2026-05-01T15:04:58Z'), apple=instrument('XNAS:AAPL:USD');
const listing={symbol:'AAPL',currency:'USD',mic_code:'XNAS'};
const rights={provider:'twelve',externalDisplay:true,nonDisplay:true,markets:['US'],documentRef:'clock-fixture',
  delayMinutes:0,cacheSeconds:60,validUntil:'2099-01-01'};
const quote={...listing,close:'101',timestamp:now/1000,is_market_open:true};
const candle=datetime=>({datetime,open:'100',high:'102',low:'99',close:'101',volume:'20000'});
const series=(values,interval='5min')=>({meta:{...listing,interval,exchange_timezone:'America/New_York'},values});

test('HTTP quote and candle prices require scalar numbers or decimal strings',()=>{
  const read=fields=>normalizeQuote({...quote,...fields},apple,{now,rights});
  assert.equal(read({close:101,timestamp:String(now/1000)}).executionEligible,true);
  assert.equal(read({previous_close:['99']}).previousClose,null);
  for(const fields of [{close:['101']},{close:[101]},{timestamp:[now/1000]},{timestamp:'0x'+(now/1000).toString(16)}])
    assert.throws(()=>read(fields),{code:'PROVIDER_INVALID_DATA'});
  for(const field of ['open','high','low','close','volume']){
    const row=candle('2026-05-01 14:55:00');
    row[field]=[row[field]];
    assert.throws(()=>normalizeCandles(series([row]),apple,now),{code:'PROVIDER_INVALID_DATA'});
  }
});

test('chart timestamps reject calendar rollover and preserve valid local dates and UTC offsets',()=>{
  const read=(stamp,interval)=>normalizeCandles(series([candle(stamp)],interval),apple,now)[0];
  for(const stamp of ['2026-04-31','2026-02-29','2026-03-08 02:30:00','2026-04-30 24:00:00',['2026-04-30']])
    assert.throws(()=>read(stamp,'1day'),{code:'PROVIDER_INVALID_DATA'});
  for(const stamp of ['2026-04-31 14:55:00','2026-04-30T24:00:00Z','2026-02-29T10:55:00-04:00',
    '2026-04-30','2026-05-01T10:55:00+29:00','not-a-time',null])
    assert.throws(()=>read(stamp,'5min'),{code:'PROVIDER_INVALID_DATA'});
  assert.equal(read('2024-02-29','1day').time,'2024-02-29T05:00:00.000Z');
  assert.equal(read('2026-05-01T10:55:00.000-04:00').time,'2026-05-01T14:55:00.000Z');
});

async function marketFixture(t,values){
  const db=await createLocalStore(':memory:');t.after(()=>db.close());
  const env={TWELVE_DATA_API_KEY:'fixture',PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({market:rights})};
  const fetcher=async url=>{
    const {pathname,searchParams}=new URL(url);
    if(searchParams.get('symbol')!=='AAPL')return Response.json({status:'error',code:404});
    if(pathname==='/quote')return Response.json(quote);
    assert.equal(pathname,'/time_series');
    return Response.json(series(values,searchParams.get('interval')));
  };
  const providers=createDataProviders(env,fetcher,db.product,()=>now);
  return {providers,env,store:db.product,user:{id:USER},entitlements:{tier:'pro'},requireFeature:async()=>{},rate:async()=>{},now};
}
test('a forming live candle stays visible, but an unfinished or impossible prior bar blocks adviser scenarios',async t=>{
  for(const change of [{},{complete:false},{datetime:'2026-04-31 14:55:00'}]){
    const rows=Array.from({length:19},(_,i)=>({
      ...candle(new Date(Date.parse('2026-05-01T13:30:00Z')+300000*i).toISOString()),
      close:(100+.02*i+.25*Math.sin(i)).toFixed(3)
    }));
    rows.at(-1).complete=false;
    Object.assign(rows.at(-2),change);
    const ctx=await marketFixture(t,rows);
    const {bars,chartStatus}=await ctx.providers.quotes({instrumentId:apple.id,resolution:'5min'});
    if(change.datetime)assert.equal(chartStatus,'unavailable');
    else assert.equal(bars.at(-1).complete,false);
    const assessment=await analyzeStock(ctx,{instrumentId:apple.id,analysis:'intraday',advisor:true,horizon:'30m'});
    assert.equal(Boolean(assessment.advisor.scenarios),!Object.keys(change).length);
  }
});
test('provisional daily history is excluded from published evidence and cannot conceal a gap',async t=>{
  const rows=[candle('2026-04-29'),{...candle('2026-04-30'),complete:false}];
  const ctx=await marketFixture(t,rows);
  assert.deepEqual((await ctx.providers.history({instrumentId:apple.id})).bars.map(b=>b.sessionDate),['2026-04-29']);
  const gap=await marketFixture(t,[...rows,candle('2026-05-01')]);
  await assert.rejects(gap.providers.history({instrumentId:apple.id}),{code:'PROVIDER_INVALID_DATA'});
});
