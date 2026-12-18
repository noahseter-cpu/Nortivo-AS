// Node 24. Synthetic market reads and paper broker only.

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLocalStore} from '../netlify/terminal/store-local.mjs';
import {createDataProviders} from '../netlify/product/providers-data.mjs';
import {createNortivoDataProviders} from '../netlify/product/providers-nortivo.mjs';
import {getIntegrationReadiness,handleIntegrations} from '../netlify/product/providers.mjs';
import {usMarketSession} from '../netlify/research/us-market-session.mjs';
import {runAccountTick} from '../netlify/product/worker.mjs';
import {encryptBrokerToken} from '../netlify/product/broker.mjs';
import {updateRecord} from '../netlify/product/providers-core.mjs';
const start=Date.parse('2026-12-07T15:00:00Z'),stock={instrumentId:'XNAS:AAPL:USD'};
const market={provider:'twelve',documentRef:'test-market-only',externalDisplay:true,markets:['US'],
  cacheSeconds:60,delayMinutes:0,nonDisplay:true,validUntil:'2099-01-01T00:00:00Z'};
const listing={symbol:'AAPL',currency:'USD',mic_code:'XNAS'};
const reply=(time,open=true)=>Response.json({...listing,close:'100',timestamp:time/1000,is_market_open:open});
async function fixture(t,respond) {
 const db=await createLocalStore(':memory:'); t.after(()=>db.close());
 const ctx={now:start,store:db.product,env:{TWELVE_DATA_API_KEY:'fixture-only',PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({
   market,fx:{...market,markets:['FX']}})}};
 const calls=[];
 const api=createDataProviders(ctx.env,async url=>{
   const {pathname,searchParams}=new URL(url);
   calls.push(pathname);
   return respond({pathname,searchParams,calls,now:ctx.now});
 },db.product,()=>ctx.now);
 return {api,calls,ctx};
}

test('Control: a fresh open price may be reused while current. A closed market price is ineligible.',async t=>{
 const {api,ctx,calls}=await fixture(t,({now,calls})=>reply(now,calls.length===1));
 assert.equal((await api.quotes(stock)).quote.executionEligible,true);
 ctx.now+=14000;
 assert.equal((await api.quotes(stock)).cacheHit,true);
 assert.equal(calls.length,1);
 ctx.now+=1000;
 assert.equal((await api.quotes(stock)).quote.executionEligible,false);
 assert.equal(calls.length,2);
});

test('reject weekly data on a daily strategy request before recording readiness or dispatching',async t=>{
 const {api,ctx}=await fixture(t,({pathname,searchParams,now})=>{
   if(pathname==='/quote') return reply(now);
   assert.equal(searchParams.get('interval'),'1day');
   // The last bar is Friday before a simulated Monday. Both Fridays and Mondays are plausible weekly labels.
   const friday=Date.parse('2026-12-04T00:00:00Z');
   const values=Array.from({length:52},(_,i)=>{
     const close=String(i<48?10:[12,11,10,15][i-48]);
     return {datetime:new Date(friday-(51-i)*7*86400000).toISOString().slice(0,10),
       open:close,high:close,low:close,close,volume:'1000'};
   });
   return Response.json({meta:{...listing,interval:'1week',exchange_timezone:'America/New_York'},values});
 });
 const ownerId='11111111-1111-4111-8111-111111111111',id='paper-fixture';
 const {store,env}=ctx;
 env.PRODUCT_BROKER_TOKEN_KEY=Buffer.alloc(32,3).toString('base64');
 const put=(ns,key,value)=>updateRecord(store,ns,key,ownerId,()=>value);
 await put('accounts',ownerId,{emailVerified:true,billing:{tier:'pro',paidUntil:start+86400000}});
 await put('strategies',ownerId+':daily',{id:'daily',version:1,connectionId:id,mode:'paper',...stock,
    fast:2,slow:3,enabled:true,quantity:'1'});
 await put('broker_connections',ownerId+':'+id,{id,ownerId,accountId:'fixture',mode:'paper',status:'connected',
   risk:{maxOrderNotional:'1000',maxPositionNotional:'5000',maxDailyLoss:'500',maxOrdersPerDay:10},
   automationEnabled:true,strategyId:'daily',strategyVersion:1,
   token:encryptBrokerToken({accessToken:'unused-fixture'},ownerId,id,env,'paper')});
 const timestamp=new Date(start).toISOString(), mockPosts=[];
 const fetcher=async (url,options)=>{
   const route=new URL(url).pathname;
   if(route==='/v2/orders'&&options.method==='POST'){
     const order=JSON.parse(options.body);
     mockPosts.push(order.side);
     return Response.json({...order,id:'paper-fixture-order',status:'accepted',updated_at:timestamp,filled_qty:'0'});
   }
   if(route==='/v2/account')return Response.json({id:'fixture',currency:'USD',status:'ACTIVE',equity:'10000',last_equity:'10000',buying_power:'10000'});
   if(['/v2/positions','/v2/orders'].includes(route))return Response.json([]);
   if(route==='/v2/clock')return Response.json({is_open:true,timestamp});
   if(route==='/v2/assets/AAPL')return Response.json({symbol:'AAPL',tradable:true,status:'active',class:'us_equity',exchange:'NASDAQ'});
   throw Error('Unexpected mock route');
 };
 await runAccountTick({store,env,ownerId,providers:api,fetcher,clock:()=>start}).catch(e=>{
   if(e.code!=='PROVIDER_INVALID_DATA')throw e;
 });
 const ready=await getIntegrationReadiness(ctx);
 t.diagnostic(JSON.stringify({requested:'1day',received:'1week',ready:ready.strategy.supported,mockPosts}));
 assert.deepEqual(mockPosts,[],'weekly bars were used to send a daily order to the in-memory broker');
 assert.equal(ready.strategy.supported,false);
});

test('once a cached zero-delay quote exceeds 15s observation age, refresh on the next read',async t=>{
 const {api,ctx,calls}=await fixture(t,({now,calls})=>reply(calls.length===1?now-14000:now));
 assert.equal((await api.quotes(stock)).quote.executionEligible,true);
 ctx.now+=2000;
 const second=await api.quotes(stock);
 ctx.now+=13000;
 const third=await api.quotes(stock);
 t.diagnostic(JSON.stringify({at2s:second.quote.freshness,cacheHit:second.cacheHit,at15s:third.quote.freshness,upstreamReads:calls.length}));
 assert.equal(second.quote.freshness,'current','fresh upstream price available, but already stale at +2s');
 assert.equal(second.cacheHit,false);
 assert.equal(third.cacheHit,true);
 assert.equal(calls.length,2);
});

test('a shared provider throttle also covers the other capability using that key',async t=>{
 const {api,ctx,calls}=await fixture(t,({pathname,now})=>pathname==='/quote'
   ?new Response(null,{status:429,headers:{'retry-after':'60'}})
   :Response.json({symbol:'USD/NOK',rate:'10.2',timestamp:now/1000}));
 await assert.rejects(api.quotes(stock),{code:'PROVIDER_RATE_LIMIT'});
 ctx.now+=1000;
 await assert.rejects(api.quotes({instrumentId:'XNAS:MSFT:USD'}),{code:'PROVIDER_BACKOFF'});
 const fx=await api.fx('USD','NOK').then(v=>v.freshness,e=>e.code);
 t.diagnostic(JSON.stringify({elapsed:1000,retryAfter:60000,fx,calls}));
 assert.equal(fx,'PROVIDER_BACKOFF');
 assert.deepEqual(calls,['/quote']);
});

test('unrecognized market-open data must never mark a price execution-eligible',async t=>{
 const {api}=await fixture(t,({now})=>reply(now,'false'));
 const quote=await api.quotes(stock).then(r=>r.quote,e=>{if(e.code!=='PROVIDER_INVALID_DATA')throw e; return null;});
 t.diagnostic(JSON.stringify({input:'false',marketOpen:quote?.marketOpen,executionEligible:quote?.executionEligible}));
 assert.notEqual(quote?.executionEligible,true);
});

const daily=(dates,interval='1day')=>Response.json({
  meta:{...listing,interval,exchange_timezone:'America/New_York'},
  values:dates.map(datetime=>({datetime,open:'100',high:'101',low:'99',close:'100'})),
});

for(const [name,dates,interval] of [
  ['skipped session',['2026-12-02','2026-12-04']],
  ['regular holiday',['2026-11-26']],
  ['weekend',['2026-12-05']],
  ['weekly bars with daily labels',['2026-11-27','2026-12-04']],
  ['rolled date',['2026-02-30']],
  ['intraday label',['2026-12-04 14:30:00']],
  ['wrong interval',['2026-12-04'],'1month'],
  ['empty series',[]],
]) test('daily history rejects '+name+' before caching or marking success',async t=>{
  const {api,ctx}=await fixture(t,()=>daily(dates,interval));
  await assert.rejects(api.history(stock),{code:'PROVIDER_INVALID_DATA'});
  assert.equal((await ctx.store.list('provider_cache')).length,0);
  assert.equal((await ctx.store.get('provider_health','market'))?.value.historySuccessAt,undefined);
});

test('daily history accepts DST weekends, scheduled closures and an early close',async t=>{
  for(const dates of [['2026-03-06','2026-03-09'],['2026-11-25','2026-11-27','2026-11-30']]){
    const {api,calls}=await fixture(t,()=>daily(dates));
    const history=await api.history(stock);
    assert.deepEqual(history.bars.map(bar=>bar.sessionDate),dates);
    assert.equal((await api.history(stock)).cacheHit,true);
    assert.equal(calls.length,1);
  }
});

test('an unconfirmed exchange state stays unverified and ineligible even after a cache hit',async t=>{
  for(const open of ['true','false',null,1,0,undefined]){
    const {api,calls}=await fixture(t,({now})=>Response.json({...listing,is_market_open:open,close:'100',timestamp:now/1000}));
    for(let i=0;i<2;i++){
      const {quote}=await api.quotes(stock);
      assert.equal(quote.marketOpen,null);
      assert.equal(quote.freshness,'unverified');
      assert.equal(quote.executionEligible,false);
    }
    assert.equal(calls.length,1);
  }
});

test('independent consumers refresh an ageing quote together, then briefly share a stale observation',async t=>{
  const {api,ctx,calls}=await fixture(t,()=>reply(start-14000));
  await api.quotes(stock);
  ctx.now+=1000;
  assert.equal((await api.quotes(stock)).quote.freshness,'current');
  ctx.now+=1;
  const all=await Promise.all(Array.from({length:20},()=>api.quotes(stock)));
  assert.ok(all.every(r=>r.quote.freshness==='stale' && !r.quote.executionEligible));
  assert.equal(calls.length,2);
  ctx.now+=999;
  assert.equal((await api.quotes(stock)).cacheHit,true);
  ctx.now++;
  assert.equal((await api.quotes(stock)).cacheHit,false);
  assert.equal(calls.length,3);
});

test('FX body 429 spans minute boundaries for the same key only and never stores that key',async t=>{
  const {api,ctx,calls}=await fixture(t,({pathname,now})=>pathname==='/exchange_rate'
    ? Response.json({status:'error',code:429},{headers:{'Retry-After':'90'}}) : reply(now));
  await assert.rejects(api.fx('USD','NOK'),{code:'PROVIDER_RATE_LIMIT'});
  ctx.now+=61000;
  const update=key=>createDataProviders({...ctx.env,TWELVE_DATA_API_KEY:key},async()=>reply(ctx.now),ctx.store,()=>ctx.now);
  const prior=update(ctx.env.TWELVE_DATA_API_KEY);
  await assert.rejects(prior.quotes(stock),{code:'PROVIDER_BACKOFF'});
  assert.equal((await update('rotated-key').quotes(stock)).quote.freshness,'current');
  await assert.rejects(prior.quotes(stock),{code:'PROVIDER_BACKOFF'});
  ctx.now+=29000;
  assert.equal((await api.quotes(stock)).quote.freshness,'current');
  assert.deepEqual(calls,['/exchange_rate','/quote']);
  const records=await Promise.all(['provider_health','provider_meter','provider_cache'].map(ns=>ctx.store.list(ns)));
  assert.doesNotMatch(JSON.stringify(records),/fixture-only|rotated-key|apikey=/i);
});

function sessionsThrough(date,count=52){
  const dates=[];
  for(let ts=Date.parse(date+'T17:00:00Z');dates.length<count&&ts>=Date.parse('2026-01-01');ts-=86400000) {
    if(usMarketSession(ts).open)dates.unshift(new Date(ts).toISOString().slice(0,10));
  }
  assert.equal(dates.length,count);
  return dates;
}
test('commercial readiness requires new evidence for each newly validated contract',async t=>{
  const dates=sessionsThrough('2026-12-04');
  const {api,ctx}=await fixture(t,({pathname,now})=>pathname==='/quote'?reply(now):daily(dates));
  await api.history(stock);
  const research=await getIntegrationReadiness(ctx);
  assert.equal(research.strategy.supported,true);
  assert.equal(research.market.customerExecutionFeed,false);
  await api.quotes(stock);
  const ready=await getIntegrationReadiness(ctx);
  assert.equal(ready.strategy.supported,true);
  assert.equal(ready.market.customerExecutionFeed,true);
});

test('revoked non-display authority blocks an in-flight daily read',async t=>{
  const {api,ctx}=await fixture(t,()=>{
    ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON=JSON.stringify({market:{...market,nonDisplay:false}});
    return daily(['2026-12-04']);
  });
  await assert.rejects(api.history(stock),{code:'NON_DISPLAY_PERMISSION_REQUIRED'});
});

for(const change of ['credential','licence'])test('quote and daily readiness independently expire after a '+change+' change',async t=>{
  const {api,ctx,calls}=await fixture(t,({pathname,now})=>pathname==='/quote'?reply(now):daily(sessionsThrough('2026-12-04')));
  const ready=async()=>{
    const r=await getIntegrationReadiness(ctx);
    return [r.market.customerExecutionFeed,r.strategy.supported];
  };
  await api.quotes(stock);await api.history(stock);
  assert.deepEqual(await ready(),[true,true]);
  ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON=JSON.stringify({market,fx:{...market,documentRef:'other-test-only',markets:['FX']}});
  assert.deepEqual(await ready(),[true,true]);
  if(change==='credential')ctx.env.TWELVE_DATA_API_KEY='replacement-key';
  else ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON=JSON.stringify({market:{...market,documentRef:'replacement-agreement'}});
  assert.deepEqual(await ready(),[false,false]);
  assert.equal(calls.length,2);
  await api.quotes(stock);
  assert.deepEqual(await ready(),[true,false]);
  await api.history(stock);
  assert.deepEqual(await ready(),[true,true]);
  assert.equal(calls.length,4);
  const stored=await ctx.store.list('provider_health');
  assert.doesNotMatch(JSON.stringify(stored),/fixture-only|replacement-key|replacement-agreement/);
});

test('an in-flight quote cannot authorize or establish readiness for a new credential',async t=>{
  const {api,ctx,calls}=await fixture(t,({now})=>{
    ctx.env.TWELVE_DATA_API_KEY='replacement-key';
    return reply(now);
  });
  await assert.rejects(api.quotes({...stock,resolution:'5min'}),{code:'COMMERCIAL_PERMISSION_REQUIRED'});
  assert.deepEqual(calls,['/quote']);
  assert.equal((await getIntegrationReadiness(ctx)).market.customerExecutionFeed,false);
});

test('the owner probe cannot promote archived data into strategy evidence',async t=>{
  for(const [date,success] of [['2026-05-01',false],['2026-12-04',true]]){
    const {api,ctx}=await fixture(t,()=>daily(sessionsThrough(date)));
    ctx.env.PRODUCT_ADMIN_USER_IDS='fixture-user';
    const probe=await handleIntegrations({...ctx,user:{id:'fixture-user'},providers:api},'product-health-probe',
      {requestId:'fixture-history',services:['strategy']});
    assert.equal(probe.results.strategy.barCount,52);
    assert.equal(probe.results.strategy.success,success);
    assert.equal(probe.readiness.strategy.supported,success);
  }
});

test('valid empty news and calendar feeds verify independently with their current contracts',async t=>{
  const {api,ctx}=await fixture(t,()=>Response.json([]));
  Object.assign(ctx.env,{FINNHUB_API_KEY:'fixture-news',TRADING_ECONOMICS_API_KEY:'fixture-calendar',
    PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({market,news:{...market,provider:'finnhub'},
      calendar:{...market,markets:['global'],provider:'tradingeconomics'}})});
  await api.news();await api.calendar();
  const before=await getIntegrationReadiness(ctx);
  assert.equal(before.news.connected,true);
  assert.equal(before.calendar.connected,true);
  ctx.env.FINNHUB_API_KEY='replaced-news';
  const rotated=await getIntegrationReadiness(ctx);
  assert.equal(rotated.news.connected,false);
  assert.equal(rotated.calendar.connected,true);
});

test('archived history remains usable but neither old nor forming bars count as the latest published close',async t=>{
  for(const [through,count,supported] of [['2026-05-01',55,false],['2026-12-07',52,false],['2026-12-07',53,true]]){
    const {api,ctx}=await fixture(t,()=>daily(sessionsThrough(through,count)));
    assert.equal((await api.history(stock)).bars.length,count);
    const r=await getIntegrationReadiness(ctx);
    assert.equal(r.strategy.supported,supported);
    assert.equal(r.strategy.freshness,supported?'current':'unavailable');
  }
});

for(const [date,close,delay] of [['2026-11-27','18:00',0],['2026-07-06','20:00',15],['2026-12-07','21:00',0]])
test('daily readiness and cache roll over together after publication on '+date,async t=>{
  const {api,ctx,calls}=await fixture(t,()=>daily(sessionsThrough(date,53)));
  ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON=JSON.stringify({market:{...market,delayMinutes:delay}});
  ctx.now=Date.parse(date+'T'+close+':00Z')+(15+delay)*60000-1;
  await api.history(stock);
  assert.equal((await getIntegrationReadiness(ctx)).strategy.supported,true);
  ctx.now++;
  assert.equal((await getIntegrationReadiness(ctx)).strategy.supported,false);
  const result=await api.history(stock);
  assert.equal(result.cacheHit,false);
  assert.equal((await getIntegrationReadiness(ctx)).strategy.supported,true);
  assert.equal(calls.length,2);
});

test('post-close requests share a fresh quote and chart while the earlier chart is still in flight',{timeout:3000},async t=>{
  const started=Promise.withResolvers(),release=Promise.withResolvers();
  const boundary=Date.parse('2026-12-07T16:05:00Z');
  const {api,ctx,calls}=await fixture(t,async({pathname,now})=>{
    if(pathname==='/quote')return reply(now);
    if(now<boundary){started.resolve();await release.promise;}
    return Response.json({meta:{...listing,interval:'5min'},values:[
      {datetime:'2026-12-07T16:00:00Z',open:'100',low:'100',high:'101',close:now<boundary?'100':'101'}
    ]});
  });
  ctx.now=boundary-1000;
  const params={...stock,resolution:'5min'};
  const forming=api.quotes(params);
  await started.promise;
  ctx.now=boundary;
  const fresh=await Promise.all(Array.from({length:10},()=>api.quotes(params)));
  release.resolve();
  assert.equal((await forming).bars[0].close,'100');
  for(const result of [...fresh,await api.quotes(params)]){
    assert.equal(result.bars[0].close,'101');
    assert.equal(Date.parse(result.barsFetchedAt),boundary);
    assert.equal(Date.parse(result.quote.asOf),boundary);
  }
  assert.deepEqual(calls,['/quote','/time_series','/quote','/time_series']);
});

test('an earlier successful IEX quote cannot clear a concurrent 120-second owner cooldown',{timeout:3000},async t=>{
  const db=await createLocalStore(':memory:');t.after(()=>db.close());
  const started=Promise.withResolvers(),release=Promise.withResolvers();
  let now=start,trades=0;
  const api=createNortivoDataProviders({store:db.product,clock:()=>now,
    env:{APCA_API_KEY_ID:'fixture-only',APCA_API_SECRET_KEY:'fixture-only'},fetcher:async url=>{
      if(new URL(url).pathname==='/v2/assets/AAPL')return Response.json({class:'us_equity',exchange:'NASDAQ',symbol:'AAPL',name:'Fixture',status:'active'});
      assert.match(url,/trades\/latest/);
      if(++trades===1){started.resolve();await release.promise;}
      else if(trades===2)return new Response('',{status:429,headers:{'Retry-After':'120'}});
      return Response.json({symbol:'AAPL',trade:{p:101,s:10,t:new Date(now-1000).toISOString(),i:42}});
    }});
  const inFlight=api.quotes(stock);
  await started.promise;
  await assert.rejects(api.quotes(stock),{code:'PROVIDER_RATE_LIMIT'});
  await assert.rejects(api.quotes(stock),{code:'PROVIDER_BACKOFF'});
  release.resolve();await inFlight;
  const health=(await db.product.get('provider_health','owner_market')).value;
  assert.equal(health.retryAt,now+120000);
  assert.equal(health.reachable,false);
  now+=119999;
  await assert.rejects(api.quotes(stock),{code:'PROVIDER_BACKOFF'});
  assert.equal(trades,2);
  now++;
  assert.equal((await api.quotes(stock)).quote.freshness,'current');
  assert.equal(trades,3);
});

test('a Twelve Data wait never throttles a separate provider',async t=>{
  const {api,ctx,calls}=await fixture(t,({pathname})=>pathname==='/quote'
    ?new Response(null,{status:429,headers:{'retry-after':'60'}}):Response.json([]));
  ctx.env.TRADING_ECONOMICS_API_KEY='fixture-calendar';
  ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON=JSON.stringify({market,
    calendar:{...market,provider:'tradingeconomics',markets:['global']}});
  await assert.rejects(api.quotes(stock),{code:'PROVIDER_RATE_LIMIT'});
  await api.calendar();
  assert.equal(calls.length,2);
});

test('FX uses the remaining lifetime of the rate, including the exact five-minute boundary',async t=>{
  const {api,ctx,calls}=await fixture(t,({now})=>Response.json({symbol:'USD/NOK',rate:'10.2',timestamp:Math.floor((now-299000)/1000)}));
  const a=await api.fx('USD','NOK');
  ctx.now+=1000;
  const b=await api.fx('USD','NOK');
  assert.equal(b.cacheHit,true);assert.equal(a.asOf,b.asOf);
  ctx.now++;
  const c=await api.fx('USD','NOK');
  assert.equal(c.cacheHit,false);assert.equal(c.freshness,'current');
  assert.equal(calls.length,2);
});

test('FX rejects future and non-scalar timestamps, and permissions changed during a read',async t=>{
  for(const timestamp of [[start/1000],start/1000+1]){
    const {api}=await fixture(t,()=>Response.json({symbol:'USD/NOK',rate:'10.2',timestamp}));
    await assert.rejects(api.fx('USD','NOK'),{code:'PROVIDER_INVALID_DATA'});
  }
  const {api,ctx}=await fixture(t,()=>{
    ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON=JSON.stringify({market,fx:{...market,documentRef:'new-terms',markets:['FX']}});
    return Response.json({symbol:'USD/NOK',rate:'10.2',timestamp:start/1000});
  });
  await assert.rejects(api.fx('USD','NOK'),{code:'COMMERCIAL_PERMISSION_REQUIRED'});
});

test('a local cache failure cannot turn healthy FX into an upstream outage',async t=>{
  const {api,ctx}=await fixture(t,()=>Response.json({symbol:'USD/NOK',rate:'10.2',timestamp:start/1000}));
  const commit=ctx.store.transact;
  ctx.store.transact=async changes=>{
    if(changes.some(c=>c.ns==='provider_cache'))throw new Error('Local write interrupted');
    return commit(changes);
  };
  await assert.rejects(api.fx('USD','NOK'),{code:'PROVIDER_STORAGE_UNAVAILABLE'});
  assert.equal((await ctx.store.get('provider_health','fx')).value.reachable,true);
});

for(const close of ['2026-12-11T21:00:00Z','2026-11-27T18:00:00Z']){
  test('a quote and a delayed chart straddling '+close+' lose execution eligibility at the close',async t=>{
    const end=Date.parse(close);
    const {api,ctx}=await fixture(t,({pathname,now})=>{
      if(pathname==='/quote')return reply(now);
      assert.equal(pathname,'/time_series');
      ctx.now=end;
      return Response.json({meta:{...listing,interval:'5min'},values:[{
        datetime:new Date(end-300000).toISOString(),open:'100',low:'99',high:'101',close:'100',volume:'1000'}]});
    });
    ctx.now=end-1000;
    assert.equal((await api.quotes(stock)).quote.executionEligible,true);
    const {quote,chartStatus}=await api.quotes({...stock,resolution:'5min'});
    assert.equal(chartStatus,'available');
    assert.equal(quote.marketOpen,false);
    assert.equal(quote.freshness,'market_closed');
    assert.equal(quote.executionEligible,false);
  });
}
test('a pre-open observation does not become executable at the bell',async t=>{
  const {api,ctx}=await fixture(t,({now})=>reply(now-1000));
  ctx.now=Date.parse('2026-12-11T14:30:00Z');
  assert.equal((await api.quotes(stock)).quote.executionEligible,false);
});

for(const [receipt,source,ready] of [
  ['2026-12-11T17:00:00Z','2026-12-08T21:00:00Z',false], // Old close during trading.
  ['2026-12-11T17:00:00Z','2026-12-11T17:00:00Z',false], // Provider reports closed during trading.
  ['2026-12-13T17:00:00Z','2026-12-10T21:00:00Z',false], // Thursday predates the latest close.
  ['2026-12-13T17:00:00Z','2026-12-11T21:00:00Z',true],
  ['2026-12-28T14:29:59Z','2026-12-24T18:00:00Z',true], // Holiday and early close.
  ['2026-12-28T14:29:59Z','2026-12-24T18:00:01Z',false],
  ['2026-03-09T13:29:59Z','2026-03-06T21:00:00Z',true], // DST change.
]) test('closed quote from '+source+' at '+receipt+' has session-aware readiness',async t=>{
  const {api,ctx}=await fixture(t,()=>reply(Date.parse(source),false));
  ctx.now=Date.parse(receipt);
  assert.equal((await api.quotes(stock)).quote.executionEligible,false);
  assert.equal((await getIntegrationReadiness(ctx)).market.customerExecutionFeed,ready);
  if(ready&&receipt.endsWith('29:59Z')){
    ctx.now+=1000;
    assert.equal((await getIntegrationReadiness(ctx)).market.customerExecutionFeed,false);
  }
});

test('the execution feed expires from the quote time even when storage was updated recently',async t=>{
  const {api,ctx}=await fixture(t,({now})=>reply(now-14000));
  await api.quotes(stock);
  ctx.now+=1000;
  assert.equal((await getIntegrationReadiness(ctx)).market.customerExecutionFeed,true);
  ctx.now++;
  assert.equal((await getIntegrationReadiness(ctx)).market.customerExecutionFeed,false);
});

function pauseOnce(store,method,match){
  const started=Promise.withResolvers(),resume=Promise.withResolvers();
  const original=store[method].bind(store);
  store[method]=async(...args)=>{
    if(match(...args)){
      store[method]=original;
      started.resolve();await resume.promise;
    }
    return original(...args);
  };
  return {started:started.promise,release:resume.resolve};
}
const msft={instrumentId:'XNAS:MSFT:USD'};
const msftReply=now=>Response.json({...listing,symbol:'MSFT',close:'100',timestamp:Math.floor(now/1000),is_market_open:true});

for(const method of ['get','transact'])test('a delayed '+method+' cannot rewind the provider minute',async t=>{
  const {api,ctx,calls}=await fixture(t,({now})=>msftReply(now));
  ctx.env.PRODUCT_TWELVE_CREDITS_PER_MINUTE='1';
  ctx.now=start+59990;
  const hold=pauseOnce(ctx.store,method,arg=>(method==='get'?arg:arg[0].ns)==='provider_meter');
  const pending=assert.rejects(api.quotes(stock),{code:'PROVIDER_RATE_LIMIT'});
  await hold.started;ctx.now+=20;
  await api.quotes(msft);
  hold.release();await pending;
  await assert.rejects(api.quotes(stock),{code:'PROVIDER_RATE_LIMIT'});
  const meter=(await ctx.store.get('provider_meter','twelve')).value;
  assert.equal(meter.windowStart,start+60000);
  assert.equal(meter.upstreamUnits,1);
  assert.equal(calls.length,1);
});

for(const outage of [false,true])test('an older provider write cannot replace '+(outage?'an outage':'a newer quote'),async t=>{
  const {api,ctx}=await fixture(t,({now,searchParams})=>searchParams.get('symbol')==='AAPL'
    ?reply(now-(outage?0:20000)):outage?new Response(null,{status:503}):msftReply(now));
  const hold=pauseOnce(ctx.store,'transact',changes=>changes[0].ns==='provider_health');
  const first=api.quotes(stock);
  await hold.started;ctx.now+=1000;
  if(outage)await assert.rejects(api.quotes(msft),{code:'PROVIDER_UNAVAILABLE'});
  else await api.quotes(msft);
  hold.release();await first;
  const state=(await ctx.store.get('provider_health','market')).value;
  assert.equal(state.lastAttemptAt,ctx.now);
  assert.equal(state.reachable,!outage);
  assert.equal((await getIntegrationReadiness(ctx)).market.customerExecutionFeed,!outage);
  if(outage)assert.ok(state.retryAt>ctx.now);
  else assert.equal(state.quoteSuccessAt,ctx.now);
});

test('quotes received in the same millisecond retain the newer source timestamp',async t=>{
  const {api,ctx}=await fixture(t,({now,searchParams})=>searchParams.get('symbol')==='AAPL'
    ?reply(now-20000):msftReply(now));
  const hold=pauseOnce(ctx.store,'transact',changes=>changes[0].ns==='provider_health');
  const first=api.quotes(stock);
  await hold.started;
  await api.quotes(msft);
  hold.release();await first;
  assert.equal((await ctx.store.get('provider_health','market')).value.quoteAsOf,ctx.now);
  assert.equal((await getIntegrationReadiness(ctx)).market.customerExecutionFeed,true);
});

test('a quote and daily history arriving out of order keep both evidence clocks',async t=>{
  const {api,ctx}=await fixture(t,({pathname,now})=>pathname==='/quote'
    ?reply(now):daily(sessionsThrough('2026-12-04')));
  const hold=pauseOnce(ctx.store,'transact',changes=>changes[0].ns==='provider_health');
  const history=api.history(stock);
  await hold.started;ctx.now+=1000;
  await api.quotes(stock);
  hold.release();await history;
  const state=(await ctx.store.get('provider_health','market')).value;
  assert.equal(state.historySuccessAt,start);
  assert.equal(state.quoteSuccessAt,ctx.now);
  const ready=await getIntegrationReadiness(ctx);
  assert.equal(ready.strategy.supported,true);
  assert.equal(ready.market.customerExecutionFeed,true);
});

test('an expired reservation or a clock rollback cannot dispatch against another minute',async t=>{
  const {api,ctx,calls}=await fixture(t,({now})=>reply(now));
  ctx.now=start+59000;
  const hold=pauseOnce(ctx.store,'transact',changes=>changes[0].ns==='provider_meter');
  const pending=assert.rejects(api.quotes(stock),{code:'PROVIDER_BACKOFF'});
  await hold.started;ctx.now+=1000;
  hold.release();await pending;
  assert.equal(calls.length,0);
  const abandoned=(await ctx.store.get('provider_meter','twelve')).value;
  assert.equal(abandoned.totalUpstreamRequests,0);
  assert.equal(abandoned.upstreamUnits,0);
  assert.equal(abandoned.upstreamRequests,0);
  await api.quotes(stock);
  ctx.now-=1000;
  await assert.rejects(api.quotes(msft),{code:'PROVIDER_BACKOFF'});
  assert.equal(calls.length,1);
});

test('refunding a missed dispatch preserves reservations made in the next minute',async t=>{
  const {api,ctx,calls}=await fixture(t,({now})=>msftReply(now));
  ctx.env.PRODUCT_TWELVE_CREDITS_PER_MINUTE='1';
  ctx.now=start+59000;
  const committed=Promise.withResolvers(),resume=Promise.withResolvers();
  const write=ctx.store.transact.bind(ctx.store);
  ctx.store.transact=async changes=>{
    const result=await write(changes);
    if(changes[0].ns==='provider_meter'){
      ctx.store.transact=write;
      committed.resolve();await resume.promise;
    }
    return result;
  };
  const pending=assert.rejects(api.quotes(stock),{code:'PROVIDER_BACKOFF'});
  await committed.promise;ctx.now+=1000;
  await api.quotes(msft);
  resume.resolve();await pending;
  await assert.rejects(api.quotes(stock),{code:'PROVIDER_RATE_LIMIT'});
  const row=(await ctx.store.get('provider_meter','twelve')).value;
  assert.equal(row.totalUpstreamRequests,1);
  assert.equal(row.upstreamUnits,1);
  assert.equal(row.windowStart,ctx.now);
  assert.equal(calls.length,1);
});

for(const delay of ['cache commit','response'])test('a late '+delay+' cannot roll a newer cached observation back',async t=>{
  const held=Promise.withResolvers(),release=Promise.withResolvers();
  const {api,ctx}=await fixture(t,async({now})=>{
    if(delay==='response'){held.resolve();await release.promise;}
    return reply(now);
  });
  const hold=delay==='cache commit'?pauseOnce(ctx.store,'transact',changes=>changes[0].ns==='provider_cache'):
    {started:held.promise,release:release.resolve};
  const first=api.quotes(stock);
  await hold.started;
  ctx.now+=4000;
  // Independent request pools can share the same backing store.
  const other=createDataProviders(ctx.env,async()=>reply(ctx.now),ctx.store,()=>ctx.now);
  const current=await other.quotes(stock);
  ctx.now+=500;
  hold.release();
  const original=await first;
  const cached=await api.quotes(stock);
  const latest=Date.parse(current.quote.asOf);
  assert.equal(latest,ctx.now-500);
  assert.equal(cached.cacheHit,true);
  assert.equal(Date.parse(cached.quote.asOf),latest);
  assert.equal(Date.parse(original.quote.asOf),latest);
  assert.equal(cached.quote.receivedAt,current.quote.receivedAt);
  assert.equal((await ctx.store.get('provider_health','market')).value.quoteAsOf,latest);
});

test('a successful daily history request cannot restore a failed quote feed',async t=>{
  const {api,ctx}=await fixture(t,({pathname,searchParams,now})=>pathname==='/quote'
    ?searchParams.get('symbol')==='MSFT'?new Response(null,{status:503}):reply(now)
    :daily(sessionsThrough('2026-12-04')));
  await api.quotes(stock);
  ctx.now+=1000;
  await assert.rejects(api.quotes(msft),{code:'PROVIDER_UNAVAILABLE'});
  assert.equal((await getIntegrationReadiness(ctx)).market.customerExecutionFeed,false);
  ctx.now+=3000;
  await api.history(stock);
  const after=await getIntegrationReadiness(ctx);
  assert.equal(after.strategy.supported,true);
  assert.equal(after.market.customerExecutionFeed,false);
  ctx.now+=12000;
  await api.quotes(stock);
  assert.equal((await getIntegrationReadiness(ctx)).market.customerExecutionFeed,true);
});

test('a late exchange rate response cannot replace a newer cached rate',async t=>{
  const held=Promise.withResolvers(),release=Promise.withResolvers();
  const rate=(now,rate)=>Response.json({symbol:'USD/NOK',rate,timestamp:now/1000});
  const {api,ctx}=await fixture(t,async({now})=>{
    held.resolve();await release.promise;
    return rate(now,'10');
  });
  const first=api.fx('USD','NOK');
  await held.promise;
  ctx.now+=4000;
  const other=createDataProviders(ctx.env,async()=>rate(ctx.now,'11'),ctx.store,()=>ctx.now);
  const newer=await other.fx('USD','NOK');
  release.resolve();
  assert.equal((await first).rate,newer.rate);
  assert.equal((await api.fx('USD','NOK')).rate,newer.rate);
});

for(const feed of ['news','calendar','catalog'])test(feed+' checks the originating provider configuration at delivery',async t=>{
  const {api,ctx}=await fixture(t,()=>{
    ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON='{}';
    return Response.json(feed==='catalog'?{data:[]}:[]);
  });
  Object.assign(ctx.env,{FINNHUB_API_KEY:'fixture-news',TRADING_ECONOMICS_API_KEY:'fixture-calendar',
    PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({market,news:{...market,provider:'finnhub'},
      calendar:{...market,markets:['global'],provider:'tradingeconomics'}})});
  await assert.rejects(api[feed]({q:'AAPL'}),{code:'COMMERCIAL_PERMISSION_REQUIRED'});
});

test('a permission change cannot deliver a cached article excerpt',async t=>{
  const {api,ctx,calls}=await fixture(t,()=>Response.json([{source:'Fixture',headline:'Example',
    url:'https://example.org/a',summary:'Excerpt',datetime:start/1000}]));
  Object.assign(ctx.env,{FINNHUB_API_KEY:'fixture-news',PRODUCT_NEWS_EXCERPTS_APPROVED:'true',
    PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({news:{...market,provider:'finnhub'}})});
  assert.equal((await api.news()).items[0].summary,'Excerpt');
  const get=ctx.store.get;
  ctx.store.get=async (...args)=>{
    const response=await get(...args);
    if(args[0]==='provider_cache')ctx.env.PRODUCT_NEWS_EXCERPTS_APPROVED='false';
    return response;
  };
  const news=await api.news();
  assert.equal(news.items[0].summary,null);
  assert.equal(calls.length,1);
});

test('a premarket observation cannot stand in for a delayed regular-session quote',async t=>{
  const {api,ctx}=await fixture(t,({now})=>reply(now-900000));
  ctx.now=Date.parse('2026-12-07T14:31:00Z');
  ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON=JSON.stringify({market:{...market,delayMinutes:15}});
  const {quote}=await api.quotes(stock);
  assert.equal(quote.freshness,'unverified');
  assert.equal(quote.executionEligible,false);
});

for(const edge of ['age','closing bell'])test('delayed readiness expires at the '+edge,async t=>{
  const {api,ctx}=await fixture(t,({now})=>reply(now-900000));
  if(edge==='closing bell')ctx.now=Date.parse('2026-12-07T20:59:59Z');
  ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON=JSON.stringify({market:{...market,delayMinutes:15}});
  assert.equal((await api.quotes(stock)).quote.freshness,'delayed');
  assert.equal((await getIntegrationReadiness(ctx)).market.freshness,'delayed');
  ctx.now+=edge==='age'?120001:1000;
  const state=await getIntegrationReadiness(ctx);
  assert.equal(state.market.freshness,'stale');
  assert.equal(state.market.customerExecutionFeed,false);
});

test('IEX health uses the actual trade age rather than the latest request time',async t=>{
  const db=await createLocalStore(':memory:');t.after(()=>db.close());
  const {createOwnerGrant}=await import('../netlify/product/owner.mjs');
  const ctx={store:db.product,now:start,user:{kind:'user'},
    account:{emailVerified:true,access:createOwnerGrant(start-1000)},
    env:{APCA_API_KEY_ID:'fixture-only',APCA_API_SECRET_KEY:'fixture-only',PRODUCT_OWNER_MARKET_PROVIDER:'nortivo'}};
  const api=createNortivoDataProviders({...ctx,clock:()=>ctx.now,fetcher:async url=>{
    if(new URL(url).pathname==='/v2/assets/AAPL')return Response.json({class:'us_equity',exchange:'NASDAQ',symbol:'AAPL',name:'Fixture',status:'active'});
    return Response.json({symbol:'AAPL',trade:{p:101,s:10,t:new Date(start-119000).toISOString(),i:42}});
  }});
  assert.equal((await api.quotes(stock)).quote.freshness,'current');
  ctx.now+=1000;
  assert.equal((await getIntegrationReadiness(ctx)).market.freshness,'current');
  ctx.now++;
  const state=await getIntegrationReadiness(ctx);
  assert.equal(state.market.freshness,'stale');
  assert.equal(state.market.customerExecutionFeed,false);
});

test('conflicting economic releases sharing a timestamp cannot be selected by row order',async()=>{
  const {normalizeEconomicCalendar}=await import('../netlify/product/providers-data.mjs');
  const a={CalendarId:'1',Event:'CPI',Date:new Date(start-60000).toISOString(),
    LastUpdate:new Date(start-30000).toISOString(),Actual:'1.2%'};
  const b={...a,Actual:'2.5%'},revision={...a,LastUpdate:new Date(start-1000).toISOString(),Actual:'1.4%'};
  for(const editions of [[a,b],[b,a],[a,b,b]]){
    assert.throws(()=>normalizeEconomicCalendar(editions,start),{code:'PROVIDER_INVALID_DATA'});
    for(const rows of [[revision,...editions],[...editions,revision]])
      assert.equal(normalizeEconomicCalendar(rows,start)[0].actual,'1.4%');
  }
  assert.equal(normalizeEconomicCalendar([a,a],start)[0].actual,'1.2%');
});

for(const [problem,interval,rows] of [
  ['5-minute spacing under a 30-minute label','30min',[['14:30'],['14:35']]],
  ['duplicate session under distinct daily timestamps','1day',[['00:00'],['09:30']]],
  ['unrepresentable volume','5min',[['14:30','9'.repeat(315)]]],
]){
  test('HTTP chart rejects '+problem+' and preserves only the non-executable quote',async t=>{
    const {api}=await fixture(t,({pathname,now})=>pathname==='/quote'?reply(now):Response.json({
      meta:{...listing,interval,exchange_timezone:'America/New_York'},
      values:rows.map(([hm,volume='100'])=>({datetime:'2026-12-07 '+hm+':00',open:'100',high:'101',low:'99',close:'100',volume}))
    }));
    const result=await api.quotes({...stock,resolution:interval});
    assert.equal(result.chartStatus,'unavailable');
    assert.equal(result.quote.executionEligible,false);
    assert.equal(result.quote.price,'100');
    assert.deepEqual(result.bars,[]);
  });
}
test('a 30-minute chart permits empty intervals without synthesizing missing bars',async t=>{
  const {api}=await fixture(t,({pathname,now})=>pathname==='/quote'?reply(now):Response.json({
    meta:{...listing,interval:'30min'},
    values:['14:30','13:30'].map(hm=>({datetime:'2026-12-07 '+hm+':00',open:'100',high:'101',low:'99',close:'100',volume:'80'}))
  }));
  const result=await api.quotes({...stock,resolution:'30min'});
  assert.equal(result.chartStatus,'available');
  assert.equal(result.bars.length,2);
});

for(const [name,times,expected] of [
  ['a shortened opening interval',['14:30','15:00','16:00'],'available'],
  ['repeated half-hour candles',['14:30','15:00','15:30','16:00'],'unavailable'],
  ['regular hour bars anchored at the open',['14:30','15:30','16:30'],'available']
])test('hourly chart handles '+name,async t=>{
  const {api,ctx}=await fixture(t,({pathname,now})=>pathname==='/quote'?reply(now):Response.json({
    meta:{...listing,interval:'1h'},
    values:times.map(hm=>({datetime:'2026-12-07 '+hm+':00',open:'100',high:'101',low:'99',close:'100',volume:'80'}))
  }));
  ctx.now=Date.parse('2026-12-07T17:00:00Z');
  const result=await api.quotes({...stock,resolution:'1h'});
  assert.equal(result.chartStatus,expected);
  assert.equal(result.bars.length,expected==='available'?times.length:0);
});
