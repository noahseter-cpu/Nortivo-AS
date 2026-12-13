// Local in-memory stores and stubbed feeds only.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLocalStore} from '../netlify/terminal/store-local.mjs';
import {createDataProviders} from '../netlify/product/providers-data.mjs';
import {createNortivoDataProviders} from '../netlify/product/providers-nortivo.mjs';
import {analyzeStock} from '../netlify/product/stock-analysis.mjs';
const stock={instrumentId:'XNAS:AAPL:USD'}, start=Date.parse('2026-05-01T15:04:58Z');
const market={provider:'twelve',documentRef:'fixture-only',externalDisplay:true,markets:['US'],cacheSeconds:60,delayMinutes:0,nonDisplay:true,validUntil:'2099-01-01T00:00:00Z'};
const iso=t=>new Date(t).toISOString();
async function fixture(t,{badDate=false,partial=false,array=false,age=0}={}) {
 const db=await createLocalStore(':memory:');t.after(()=>db.close());
 const ctx={legacyStore:db,now:start,store:db.product,user:{id:'fixture'},entitlements:{tier:'pro'},requireFeature:async()=>{},rate:async()=>{},env:{TWELVE_DATA_API_KEY:'synthetic-a',PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({market,fx:{...market,markets:['FX']}})}};
 let calls=0;
 const fetcher=async url=>{
   const {pathname,searchParams}=new URL(url),interval=searchParams.get('interval');
   const listing={symbol:searchParams.get('symbol'),currency:'USD',mic_code:searchParams.get('mic_code')};
   if(pathname==='/exchange_rate')return Response.json({symbol:'USD/NOK',rate:'10.2',timestamp:(ctx.now-age)/1000,i:++calls});
   if(pathname==='/quote')return Response.json({...listing,close:array?['101']:'101',timestamp:ctx.now/1000,is_market_open:true});
   assert.equal(pathname,'/time_series');
   const values=[];
   for(let d=Date.parse('2026-05-01T13:30:00Z');d<=ctx.now;d+=300000){
     let datetime=iso(d).slice(0,19).replace('T',' ');
     if(badDate&&d===start-598000)datetime=datetime.replace('05-01','04-31');
     const fields=partial&&d===start-598000?{complete:false}:{};
     values.push({datetime,open:'100',high:'102',low:'99',close:(100+.02*values.length+.25*Math.sin(values.length)).toFixed(3),volume:'20000',...fields});
   }
   return Response.json({meta:{...listing,interval,exchange_timezone:'America/New_York'},values});
 };
 ctx.providers=createDataProviders(ctx.env,fetcher,ctx.store,()=>ctx.now);
 const analyze=()=>analyzeStock(ctx,{...stock,analysis:'intraday',advisor:true,horizon:'30m'});
 return {ctx,api:ctx.providers,analyze,fxCalls:()=>calls};
}
test('Control - valid scalar quote and completed history produce scenarios',async t=>{
 const f=await fixture(t);
 assert.equal((await f.api.quotes(stock)).quote.executionEligible,true);
 const a=await f.analyze();
 t.diagnostic(JSON.stringify({barAsOf:a.barAsOf,scenarios:a.advisor.scenarios?.count}));
 assert.ok(a.advisor.scenarios);
});
for(const [name,opts] of [['April 31 timestamp',{badDate:true}],['explicitly unfinished 14:55 bar',{partial:true}]])test('No scenarios with '+name,async t=>{
 const f=await fixture(t,opts);
 const a=await f.analyze().catch(e=>{if(e.code!=='PROVIDER_INVALID_DATA')throw e;});
 t.diagnostic(JSON.stringify({barAsOf:a?.barAsOf,scenarios:a?.advisor?.scenarios?.count,verdict:a?.advisor.verdict}));
 assert.equal(!!a?.advisor.scenarios,false);
});
test('A list in place of a scalar price cannot be execution eligible',async t=>{
 const f=await fixture(t,{array:true});
 const result=await f.api.quotes(stock).catch(e=>{if(e.code!=='PROVIDER_INVALID_DATA')throw e;});
 const q=result?.quote;
 t.diagnostic(JSON.stringify({price:q?.price,freshness:q?.freshness,eligible:q?.executionEligible}));
 assert.notEqual(q?.executionEligible,true);
});
test('Cached FX must be re-checked at the five minute deadline',async t=>{
 const f=await fixture(t,{age:299000});
 const read=()=>f.api.fx('USD','NOK');
 assert.equal((await read()).freshness,'current');
 f.ctx.now+=3000;
 const b=await read(),age=f.ctx.now-Date.parse(b.asOf);
 t.diagnostic(JSON.stringify({age,freshness:b.freshness,fxCalls:f.fxCalls()}));
 assert.ok(age<=300000||b.freshness!=='current');
});
async function owner(t,delay){
 const db=await createLocalStore(':memory:');t.after(()=>db.close());
 let now=start;
 const env={APCA_API_KEY_ID:'fake',APCA_API_SECRET_KEY:'fake'};
 const fetcher=async url=>{
  const {pathname}=new URL(url);
  if(pathname.startsWith('/v2/assets/'))return Response.json({id:'asset',class:'us_equity',exchange:'NASDAQ',symbol:'AAPL',name:'Fixture',status:'active'});
  if(pathname.endsWith('/trades/latest'))return Response.json({symbol:'AAPL',trade:{p:101,s:10,t:iso(start-119000),i:42}});
  assert.ok(pathname.endsWith('/bars'));
  await new Promise(r=>setImmediate(r));
  now+=delay;
  return Response.json({symbol:'AAPL',bars:[{t:'2026-05-01T14:50:00Z',o:100,h:102,l:99,c:101,v:20,n:10,vw:100.5}],next_page_token:null});
 };
 const api=createNortivoDataProviders({store:db.product,clock:()=>now,env,fetcher});
 const {quote:q}=await api.quotes({...stock,resolution:'5min'});
 t.diagnostic(JSON.stringify({age:now-Date.parse(q.asOf),freshness:q.freshness,receivedAt:q.receivedAt,eligible:q.executionEligible}));
 return q;
}
test('Control - private IEX data younger than 120 seconds',async t=>assert.equal((await owner(t,0)).freshness,'current'));
test('Private IEX data crossing 120 seconds while awaiting chart should be stale',async t=>assert.equal((await owner(t,2000)).freshness,'stale'));
import {portfolioSummary} from '../netlify/product/portfolio-service.mjs';
import {createPortfolio,applyPortfolioCommand} from '../netlify/product/portfolio.mjs';
async function portfolio(t,elapsed){
 const f=await fixture(t,{age:299000});
 await f.api.fx('USD','NOK');
 const blank=createPortfolio({name:'Fixture',displayCurrency:'NOK'},{now:start});
 const instrument={id:stock.instrumentId,symbol:'AAPL',name:'Fixture',venue:'XNAS',assetType:'stock',currency:'USD'};
 const state=applyPortfolioCommand(blank,{type:'opening_position',instrument,quantity:'1',unitCost:'100'},{now:start});
 const ctx={now:start,clock:()=>f.ctx.now,providers:{market:{quote:async item=>{
  f.ctx.now+=elapsed;return f.api.quotes({instrumentId:item.id});
 },fx:f.api.fx}}};
 const summary=await portfolioSummary(ctx,state);
 const fxTime=Date.parse(summary.conversions?.[0]?.asOf);
 t.diagnostic(JSON.stringify({total:summary.totalValue,fxAge:ctx.clock()-fxTime,valuation:summary.valuationStatus,fxCalls:f.fxCalls()}));
 return summary;
}
test('Control - valid FX completes portfolio valuation',async t=>assert.equal((await portfolio(t,0)).valuationStatus,'complete'));
test('Portfolio must refresh or omit FX exceeding 300s while waiting for quotes',async t=>{
 const v=await portfolio(t,3000);
 assert.ok(v.valuationStatus!=='complete'||start+3000-Date.parse(v.conversions[0].asOf)<=300000);
});
test('A local assessment crossing the session cutoff during forecast storage must be withheld',async t=>{
 const {ctx}=await fixture(t);
 ctx.env.TERMINAL_LOCAL='true';
 ctx.user.kind='user';ctx.user.id='00000000-1111-4222-8333-000000000001';
 ctx.account={};
 ctx.now=Date.parse('2026-05-01T19:44:59Z');
 let wall=ctx.now+990;
 ctx.clock=()=>wall;
 const commit=ctx.store.transact.bind(ctx.store);
 ctx.store.transact=async changes=>{
  const output=await commit(changes);
  if(changes.some(c=>c.ns==='jobs'))wall+=30;
  return output;
 };
 const body={...stock,analysis:'intraday',advisor:true,horizon:'close'};
 const first=await analyzeStock(ctx,body);
 const next=await analyzeStock(ctx,body);
 t.diagnostic(JSON.stringify({returned:iso(wall),before:first.status,learning:first.advisor.learning,scenarios:first.advisor.scenarios?.count,newCheck:next.status,reason:next.blockers}));
 assert.equal(wall,ctx.now+1020);
 assert.ok(!next.advisor.scenarios);
 assert.ok(!first.advisor.scenarios);
});
import {EventEmitter} from 'node:events';
import {twelveSource} from '../services/terminal-pro/stream-sources.mjs';
test('Streaming adapter accepts a scalar price and rejects list-shaped prices',t=>{
 let socket;
 class Stub extends EventEmitter{
   constructor(){super();socket=this;this.readyState=1;}
   send(){}
   terminate(){this.readyState=3;}
 }
 const points=[];
 const feed=twelveSource({clock:()=>start,apiKey:'fixture',Socket:Stub,publish:(id,q)=>points.push(q),status:()=>{}});
 t.after(()=>feed.close());
 feed.sync([{id:stock.instrumentId,venue:'XNAS',symbol:'AAPL'}]);
 socket.emit('open');
 const price=p=>socket.emit('message',JSON.stringify({event:'price',symbol:'AAPL',exchange:'NASDAQ',timestamp:start/1000,price:p,currency:'USD'}));
 price(101);
 assert.equal(points.length,1);
 price([102]);
 t.diagnostic(JSON.stringify({published:points.map(p=>p.price)}));
 assert.equal(points.length,1);
});

test('malformed calendar fields and catalog rows do not discard valid neighbors',async()=>{
  const {normalizeEconomicCalendar,normalizeCatalog}=await import('../netlify/product/providers-data.mjs');
  const row={CalendarId:99,Event:'Release',Date:iso(start-30000),URL:1234,Importance:[3]};
  const events=normalizeEconomicCalendar([row,{...row,CalendarId:[27],URL:'/item'}],start);
  assert.equal(events.length,1);
  assert.equal(events[0].url,'https://tradingeconomics.com/calendar');
  assert.equal(events[0].importance,null);
  const item={symbol:'AAPL',mic_code:'XNAS',currency:'USD',country:'United States',instrument_type:'Common Stock'};
  const catalog=normalizeCatalog({data:[null,{...item,symbol:['MSFT']},item]});
  assert.deepEqual(catalog.map(x=>x.id),[stock.instrumentId]);
});

test('malformed symbol quotes stay isolated from the rest of the feed',async t=>{
  const db=await createLocalStore(':memory:');t.after(()=>db.close());
  const env={TWELVE_DATA_API_KEY:'fixture',PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({market})};
  const api=createDataProviders(env,async address=>{
    const symbol=new URL(address).searchParams.get('symbol');
    return Response.json(symbol==='AAPL'?null:{symbol,currency:'USD',mic_code:'XNAS',close:102,timestamp:start/1000,is_market_open:true});
  },db.product,()=>start);
  await assert.rejects(api.quotes(stock),{code:'PROVIDER_INVALID_DATA'});
  const {quote}=await api.quotes({instrumentId:'XNAS:MSFT:USD'});
  assert.equal(quote.freshness,'current');
});
