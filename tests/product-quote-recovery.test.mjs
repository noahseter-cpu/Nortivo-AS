import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {randomBytes,randomUUID} from 'node:crypto';
import WebSocket from 'ws';
import {createLocalStore} from '../netlify/terminal/store-local.mjs';
import {createDataProviders} from '../netlify/product/providers-data.mjs';
import {analyzeStock} from '../netlify/product/stock-analysis.mjs';
import {attachQuoteServer} from '../services/terminal-pro/quote-server.mjs';
import {issueStreamGrant} from '../netlify/product/stream-grant.mjs';

const start=Date.parse('2026-12-11T16:00:00Z');
const ids=['AAPL','TSLA','NVDA','AMZN','MSFT','GOOGL','AMD','META','NFLX'].map(s=>'XNAS:'+s+':USD');
const chart={instrumentId:ids[0],resolution:'5min'};
const noHistory=()=>Response.json({status:'error',code:400,message:'private upstream message'});
function candle(symbol,interval){
  return Response.json({meta:{symbol,interval,mic_code:'XNAS',currency:'USD'},values:[
    {datetime:'2026-12-11 15:50:00',open:'99',close:'100',high:'101',low:'98'}
  ]});
}

async function provider(t,history,quote){
  const db=await createLocalStore(':memory:');t.after(()=>db.close());
  const calls=[],market={provider:'twelve',documentRef:'test-license',validUntil:'2099-01-01',markets:['US'],
    externalDisplay:true,delayMinutes:0,nonDisplay:true,cacheSeconds:0};
  const ctx={now:start,env:{TWELVE_DATA_API_KEY:'test-only',PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({market})},
    rate:async()=>{},requireFeature:async()=>{},user:{id:randomUUID()},entitlements:{tier:'pro'}};
  const api=createDataProviders(ctx.env,async input=>{
    const u=new URL(input),symbol=u.searchParams.get('symbol');
    calls.push([u.pathname,symbol]);
    if(u.pathname==='/quote')return quote?.(symbol)??Response.json({symbol,mic_code:'XNAS',close:'100',currency:'USD',
      is_market_open:true,timestamp:ctx.now/1000});
    return history(symbol,u.searchParams.get('interval'),ctx);
  },db.product,()=>ctx.now);
  return {ctx,api,calls,health:async()=>(await db.product.get('provider_health','market')).value};
}

test('a failed chart returns a display-only price and backs off only that listing and interval',async t=>{
  let broken=true;
  const {ctx,api,calls,health}=await provider(t,(s,i)=>broken&&s==='AAPL'&&i==='5min'?noHistory():candle(s,i));
  const result=await api.quotes(chart);
  assert.equal(result.quote.price,'100');
  assert.equal(result.quote.executionEligible,false);
  assert.equal(result.chartStatus,'unavailable');
  assert.deepEqual(result.bars,[]);
  assert.equal(result.barsFetchedAt,undefined);
  assert.equal((await health()).reachable,true);
  assert.doesNotMatch(JSON.stringify([result,await health()]),/private upstream|test-only/);
  const analysis=await analyzeStock(ctx,{instrumentId:ids[0],analysis:'intraday'},api);
  assert.equal(analysis.status,'blocked');
  assert.equal(analysis.canExplain,false);
  assert.equal(calls.filter(([url])=>url==='/time_series').length,1);
  const msft=await api.quotes({...chart,instrumentId:ids[4]});
  assert.equal(msft.quote.price,'100');
  assert.equal(msft.bars.length,1);
  assert.equal((await api.quotes({...chart,resolution:'15min'})).bars.length,1);
  broken=false;ctx.now+=5000;
  const recovered=await api.quotes(chart);
  assert.equal(recovered.bars.length,1);
  assert.equal(recovered.quote.executionEligible,true);
});

for(const [kind,history] of [
  ['invalid metadata',()=>candle('MSFT','5min')],
  ['missing rows',()=>Response.json({meta:{symbol:'AAPL',mic_code:'XNAS',currency:'USD',interval:'5min'},values:[]})],
  ['incorrect interval',()=>candle('AAPL','15min')],
  ['chart HTTP error',()=>new Response(null,{status:503})]
])test(kind+' leaves the selected quote available for display only',async t=>{
  const {api}=await provider(t,history);
  const result=await api.quotes(chart);
  assert.equal(result.chartStatus,'unavailable');
  assert.equal(result.quote.price,'100');
  assert.equal(result.quote.executionEligible,false);
  assert.deepEqual(result.bars,[]);
  assert.equal((await api.quotes({instrumentId:ids[4]})).quote.price,'100');
});

for(const [name,code,fail] of [
  ['HTTP 429','PROVIDER_RATE_LIMIT',()=>new Response(null,{status:429,headers:{'retry-after':'60'}})],
  ['embedded 429','PROVIDER_RATE_LIMIT',()=>Response.json({status:'error',code:429})],
  ['HTTP 403','PROVIDER_AUTHORIZATION',()=>new Response(null,{status:403})],
  ['embedded 401','PROVIDER_AUTHORIZATION',()=>Response.json({status:'error',code:'401'})],
])test(name+' retains shared market backoff',async t=>{
  const {api,calls}=await provider(t,fail);
  await assert.rejects(api.quotes(chart),{code});
  await assert.rejects(api.quotes({instrumentId:ids[4]}),{code:'PROVIDER_BACKOFF'});
  assert.equal(calls.length,2);
});

test('permission loss during chart failure never releases the quote',async t=>{
  const {api}=await provider(t,(_s,_i,ctx)=>{ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON='{}';return noHistory();});
  await assert.rejects(api.quotes(chart),{code:'COMMERCIAL_PERMISSION_REQUIRED'});
});

test('bad listing responses are isolated while a quote service outage retains shared cooldown',async t=>{
  const {api,calls,health}=await provider(t,null,symbol=>symbol==='AAPL'?noHistory():new Response(null,{status:503}));
  await assert.rejects(api.quotes(chart),{code:'PROVIDER_UNAVAILABLE'});
  await assert.rejects(api.quotes(chart),{code:'PROVIDER_READ_BACKOFF'});
  await assert.rejects(api.quotes({instrumentId:ids[4]}),{code:'PROVIDER_UNAVAILABLE'});
  assert.equal((await health()).reachable,false);
  await assert.rejects(api.quotes({instrumentId:ids[1]}),{code:'PROVIDER_BACKOFF'});
  assert.deepEqual(calls,[['/quote','AAPL'],['/quote','MSFT']]);
});

test('a concurrent incomplete chart cannot end the provider-wide retry deadline',async t=>{
  const started=Promise.withResolvers(),response=Promise.withResolvers();
  const {api,health,ctx}=await provider(t,symbol=>{
    if(symbol==='AAPL'){started.resolve();return response.promise;}
    return new Response(null,{status:429,headers:{'Retry-After':'60'}});
  });
  const read=api.quotes(chart);
  await started.promise;
  await assert.rejects(api.quotes({...chart,instrumentId:ids[1]}),{code:'PROVIDER_RATE_LIMIT'});
  response.resolve(noHistory());
  assert.equal((await read).quote.executionEligible,false);
  assert.equal((await health()).retryAt,ctx.now+60000);
  await assert.rejects(api.quotes({instrumentId:ids[2]}),{code:'PROVIDER_BACKOFF'});
});

async function scenario(t,{fixture=true,at=start,pointAt=at,syncDuration=0}={}){
  const server=createServer();
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const base='127.0.0.1:'+server.address().port,origin='http://'+base;
  const env={TERMINAL_LOCAL:'true',PRODUCT_STREAM_FIXTURE:'true',
    PRODUCT_QUOTE_STREAM_URL:'ws://'+base+'/v1/quotes',PRODUCT_QUOTE_STREAM_SECRET:randomBytes(48).toString('hex')};
  let now=at;
  const hub=attachQuoteServer(server,{env,origin,intervalMs:60000,clock:()=>now,
    fixture:fixture&&(({publish})=>({sync(rows){
      now+=syncDuration;
      for(const row of rows)publish(row.id,{price:100,at:pointAt,source:'Test'});
    },close(){}}))});
  t.after(()=>{hub.shutdown();server.close();});
  const open=async(index,watchlist=[])=>{
    const ctx={origin,env,now,account:{watchlist},user:{id:randomUUID(),session_expires_at:now+120000},
      sessionHash:randomUUID(),rate:async()=>{},entitlements:{tier:'pro',paidUntil:now+120000}};
    const {ticket,url}=await issueStreamGrant(ctx,{instrumentId:ids[index],watch:true});
    // A client close can precede the relay's own close event. Wait for both
    // before advancing the manual tick, without timing-dependent sleeps.
    const detached=new Promise(resolve=>server.once('upgrade',(_request,socket)=>socket.once('close',resolve)));
    const ws=new WebSocket(url,{origin}),frames=[];
    await once(ws,'open');
    ws.on('message',v=>frames.push(JSON.parse(v)));
    const first=new Promise(resolve=>{ws.once('message',v=>resolve(JSON.parse(v).type));ws.once('close',code=>resolve(code));});
    ws.send(JSON.stringify({type:'authorize',ticket}));
    const close=async()=>{const closed=once(ws,'close');ws.close();await Promise.all([closed,detached]);};
    return {ws,frames,first:await first,close};
  };
  const flush=async(ws)=>{
    hub.tick();
    const ack=once(ws,'pong');ws.ping();await ack;
  };
  return {open,flush,hub,advance:ms=>{now+=ms;}};
}

test('primary instrument capacity remains enforced and measurable',{timeout:5000},async t=>{
  const {open,hub}=await scenario(t);
  for(let i=0;i<8;i++)assert.equal((await open(i)).first,'ready');
  assert.equal(hub.stats().channels,8);
  assert.equal((await open(8)).first,4429);
  assert.equal(hub.stats().capacityRejections,1);
});

for(const displaced of [false,true])test((displaced?'evicted':'skipped')+' watch rows signal unavailability and recover without reconnect',{timeout:5000},async t=>{
  const {open,flush,hub}=await scenario(t);
  const first=await open(0);
  for(let i=1;i<7;i++)await open(i);
  const {ws,frames}=await open(7,[ids[8]]);
  await flush(ws);
  assert.equal(frames[0].type,'ready');
  assert(frames.some(f=>f.quote?.instrumentId===ids[7]));
  const missed=()=>frames.filter(f=>f.type==='status'&&f.instrumentId===ids[8]&&f.state==='unavailable');
  assert.equal(missed().length,1);
  await flush(ws);
  assert.equal(missed().length,1);
  assert.equal(hub.stats().pendingWatches,1);
  await first.close();
  await flush(ws);
  assert(frames.some(f=>f.quote?.instrumentId===ids[8]));
  assert.equal(hub.stats().pendingWatches,0);
  assert.equal(hub.stats().channels,8);
  if(displaced){
    const primary=await open(0);
    assert.equal(primary.first,'ready');
    await flush(ws);assert.equal(missed().length,2);
    await primary.close();
    await flush(ws);assert.equal(hub.stats().pendingWatches,0);
    assert.equal(frames.filter(f=>f.quote?.instrumentId===ids[8]).length,2);
  }
});

test('relay readiness accounts for configuration and source age without leaking symbols',async t=>{
  const idle=await scenario(t,{fixture:false});
  assert.equal(idle.hub.stats().ready,false);
  const {hub,open,flush,advance}=await scenario(t);
  const {ws}=await open(0);await flush(ws);
  assert.equal(hub.stats().ready,true);
  advance(16000);await flush(ws);
  assert.equal(hub.stats().staleChannels,1);
  assert.equal(hub.stats().ready,false);
  assert.doesNotMatch(JSON.stringify(hub.stats()),/AAPL|XNAS|USD/);
});

for(const at of [start,Date.parse('2026-12-12T17:00:00Z')])
test('a fixture published after tick entry remains simulated at '+new Date(at).toISOString(),async t=>{
  const {open,flush,advance,hub}=await scenario(t,{at,pointAt:at+1,syncDuration:1});
  const {ws,frames}=await open(0);
  await flush(ws);
  assert.equal(frames.at(-1).quote.freshness,'simulated');
  assert.equal(frames.at(-1).quote.executionEligible,false);
  assert.equal(hub.stats().ready,true);
  advance(15000);
  await flush(ws);
  assert.equal(frames.at(-1).quote.freshness,'stale');
  assert.equal(hub.stats().ready,false);
});

test('a genuinely future fixture timestamp is rejected even after sync',async t=>{
  const {open,flush}=await scenario(t,{pointAt:start+2,syncDuration:1});
  const {ws,frames}=await open(0);
  await flush(ws);
  assert.equal(frames.some(frame=>frame.quote),false);
});

test('expired grants cannot restore skipped watch rows', {timeout:5000},async t=>{
  const {open,hub,advance}=await scenario(t);
  for(let i=0;i<7;i++)await open(i);
  const {ws}=await open(7,[ids[8]]);
  assert.equal(hub.stats().pendingWatches,1);
  const expired=once(ws,'close');
  advance(60000);hub.tick();
  assert.equal((await expired)[0],4401);
  assert.equal(hub.stats().watchRecoveries,0);
  assert.equal(hub.stats().channels,0);
});
