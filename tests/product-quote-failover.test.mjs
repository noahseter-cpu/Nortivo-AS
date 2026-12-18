import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes, randomUUID} from 'node:crypto';
import {once,EventEmitter} from 'node:events';
import {createServer} from 'node:http';
import {setImmediate as flush} from 'node:timers/promises';
import WebSocket from 'ws';
import {normalizeQuote,instrument} from '../netlify/product/providers-data.mjs';
import {attachQuoteServer} from '../services/terminal-pro/quote-server.mjs';
import {issueStreamGrant,verifyStreamGrant,streamSettings} from '../netlify/product/stream-grant.mjs';

const id='XNAS:AAPL:USD';
const licence=provider=>({provider,documentRef:'test-only',externalDisplay:true,streaming:true,
  delayMinutes:0,markets:['US'],validUntil:'2099-01-01'});
const permissions={market:licence('twelve'),tencent:licence('tencent'),'alpaca-iex':licence('alpaca')};
function context(now=Date.now()){
  return {now,sessionHash:randomUUID(),user:{id:randomUUID(),kind:'user',session_expires_at:now+90000},
    origin:'https://invest.nortivo.no',account:{},entitlements:{tier:'pro',paidUntil:now+90000},rate:async()=>{},
    env:{PRODUCT_QUOTE_STREAM_URL:'wss://quotes.example.test/v1/quotes',
      PRODUCT_CUSTOMER_QUOTE_FEED:'alpaca-iex',PRODUCT_TENCENT_FALLBACK:'true',
      PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify(permissions),PRODUCT_QUOTE_STREAM_SECRET:randomBytes(32).toString('hex')}};
}
test('SIP, IEX, and backup require separate display grants and honor the earliest licence expiry',async()=>{
  const ctx=context();
  assert.equal(streamSettings(ctx).fallback,'tencent');
  ctx.env.PRODUCT_CUSTOMER_QUOTE_FEED='alpaca-sip';
  assert.equal(streamSettings(ctx),null);
  ctx.env.PRODUCT_CUSTOMER_QUOTE_FEED='alpaca-iex';
  ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON=JSON.stringify({...permissions,tencent:{...permissions.tencent,delayMinutes:15}});
  assert.equal(streamSettings(ctx).fallback,undefined);
  const until=ctx.now+25000;
  ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON=JSON.stringify({...permissions,tencent:{...permissions.tencent,validUntil:new Date(until).toISOString()}});
  const {ticket}=await issueStreamGrant(ctx,{instrumentId:id});
  const grant=verifyStreamGrant(ticket,ctx.env.PRODUCT_QUOTE_STREAM_SECRET,ctx.origin,ctx.now);
  assert.equal(grant.feed,'alpaca-iex');
  assert.equal(grant.fallback,'tencent');
  assert.equal(grant.expiresAt,until);
  assert.equal(verifyStreamGrant(ticket,ctx.env.PRODUCT_QUOTE_STREAM_SECRET,ctx.origin,until),null);
});

async function relay(t,now=Date.parse('2026-12-11T17:00:00Z')){
  const ctx=context(now);
  const server=createServer();
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  ctx.origin='http://127.0.0.1:'+server.address().port;
  Object.assign(ctx.env,{TERMINAL_LOCAL:'true',PRODUCT_QUOTE_STREAM_URL:ctx.origin.replace('http:','ws:')+'/v1/quotes'});
  const streams=[],requests=[];
  class Upstream extends EventEmitter{
    constructor(address){super();this.readyState=address.includes('twelvedata.com')?0:1;streams.push(this);}
    send(){}
    terminate(){}
    ping(){}
    frame(...events){this.emit('message',Buffer.from(JSON.stringify(events)));}
    ready(){this.frame({T:'success',msg:'authenticated'},{T:'subscription',trades:['AAPL'],quotes:['AAPL']});}
    trade(price,at=ctx.now){
      this.frame({T:'t',p:price,x:'V',S:'AAPL',i:1,z:'C',s:100,t:new Date(at).toISOString()});
    }
  }
  const hub=attachQuoteServer(server,{env:{...ctx.env,PRODUCT_STREAM_ALPACA_FEED:'iex',
    TWELVE_DATA_API_KEY:'fixture',PRODUCT_STREAM_ALPACA_KEY_ID:'test',PRODUCT_STREAM_ALPACA_SECRET_KEY:'test'},
    origin:ctx.origin,clock:()=>ctx.now,intervalMs:60000,Socket:Upstream,
    fetcher:async url=>{
      requests.push(url);
      const fields=Array(73).fill('');
      const stamp=new Date(ctx.now-5*3600000).toISOString().slice(0,19).replace('T',' ');
      Object.assign(fields,{1:'Apple',2:'AAPL.OQ',3:'105.12',4:'100',30:stamp,31:'5.12',32:'5.12'});
      return new Response('v_usAAPL="'+fields.join('~')+'";');
    }});
  t.after(()=>{hub.shutdown();server.close();});
  async function viewer(feed='alpaca-iex',backup=true){
    const ws=new WebSocket(ctx.env.PRODUCT_QUOTE_STREAM_URL,{origin:ctx.origin});
    await once(ws,'open');
    const frames=[],subject=randomUUID();
    ws.on('message',raw=>frames.push(JSON.parse(raw)));
    async function authorize(enabled){
      const {ticket}=await issueStreamGrant({...ctx,sessionHash:subject,env:{...ctx.env,
        PRODUCT_CUSTOMER_QUOTE_FEED:feed,PRODUCT_TENCENT_FALLBACK:String(enabled)}},{instrumentId:id});
      ws.send(JSON.stringify({type:'authorize',ticket}));
    }
    const ready=once(ws,'message');
    await authorize(backup);
    assert.equal(JSON.parse((await ready)[0]).heartbeatMs,5000);
    return {ws,frames,authorize,quotes:()=>frames.filter(x=>x.quote).map(x=>x.quote)};
  }
  const step=async(ms=0)=>{
    ctx.now+=ms;hub.tick();await flush();hub.tick();
    // Order the assertions after writes to each local socket have drained.
    await Promise.all([...peers].filter(ws=>ws.readyState===1).map(async ws=>{
      const pong=once(ws,'pong');ws.ping();await pong;
    }));
  };
  const peers=[];
  return {ctx,hub,streams,requests,step,async open(...args){
    const client=await viewer(...args);peers.push(client.ws);return client;
  }};
}

for(const offset of [0,1,4,6])test('Twelve relay preserves the next real tick after a '+offset+'s offset',{timeout:5000},async t=>{
  const {open,step,streams,ctx}=await relay(t);
  const client=await open('twelve',false);
  await step();
  const source=streams[0];
  source.readyState=1;source.emit('open');
  const tick=(price,shift)=>source.emit('message',JSON.stringify({
    event:'price',symbol:'AAPL',mic_code:'XNAS',currency:'USD',price,timestamp:Math.floor(ctx.now/1000)+shift
  }));
  tick(100,offset);
  await step();
  assert.equal(client.quotes().length,offset===0?1:0);
  ctx.now+=1000;
  tick(101,0);
  await step();
  assert.equal(client.quotes().at(-1)?.price,'101');
  for(const quote of client.quotes()){
    assert.equal(quote.freshness,'current');
    assert.equal(quote.executionEligible,false);
    assert.ok(Date.parse(quote.asOf)<=Date.parse(quote.receivedAt));
  }
});

test('a stalled stream uses one Tencent batch, isolates permissions and recovers without time reversal',{timeout:5000},async t=>{
  const {open,step,streams,requests,ctx,hub}=await relay(t);
  const a=await open(), b=await open('alpaca-iex',false);
  await step();
  assert.equal(streams.length,1);
  const source=streams[0];source.ready();source.trade(102);
  await step();
  assert.equal(a.quotes()[0].price,'102');
  assert.equal(a.quotes()[0].freshness,'current');
  assert.equal(hub.snapshot(id),null);
  ctx.now+=100;source.trade(103);await step();
  assert.equal(a.quotes().length,1);
  await step(100);
  assert.equal(a.quotes()[1].price,'103');
  await step(2800);
  assert.equal(requests.length,0);
  await step(1000);
  assert.equal(requests.length,1);
  const alt=a.quotes().at(-1);
  assert.equal(alt.source,'Tencent');
  assert.equal(alt.fallback,true);
  assert.equal(alt.delayMinutes,null);
  assert.equal(alt.freshness,'unverified');
  assert.equal(alt.executionEligible,false);
  assert.equal(b.quotes().length,2);
  source.trade(101,ctx.now-500);await step(200);
  assert.equal(a.quotes().length,3);
  source.trade(104);await step(200);
  assert.equal(a.quotes().at(-1).price,'104');
  assert.equal(a.quotes().at(-1).fallback,false);
  assert.equal(b.quotes().some(q=>q.fallback),false);
  await step(600);
  assert(a.frames.some(x=>x.type==='heartbeat'));
  const closed=once(a.ws,'close');await a.authorize(false);
  assert.equal((await closed)[0],4401);
  await step(4000);
  assert.equal(requests.length,1);
});

test('an existing Tencent subscription seeds a new eligible viewer without re-stamping or polling twice',{timeout:5000},async t=>{
  const {open,step,requests}=await relay(t);
  const direct=await open('tencent',false);
  await step();
  const first=direct.quotes()[0];
  assert.equal(first.fallback,false);
  const a=await open();
  await step(1500);
  assert.equal(a.quotes()[0].receivedAt,first.receivedAt);
  assert.equal(a.quotes()[0].fallback,true);
  assert.equal(requests.length,2);
});

test('top of book expires independently and a cancelled trade is never replayed',{timeout:5000},async t=>{
  const {open,step,streams,ctx}=await relay(t);
  const a=await open('alpaca-iex',false);
  await step();
  const s=streams[0];s.ready();
  s.frame({T:'q',bp:101,ap:102,z:'C',S:'AAPL',t:new Date(ctx.now).toISOString()});
  s.trade(101.50);await step();
  assert.equal(a.quotes()[0].ask,'102');
  await step(5200);
  assert.equal(a.quotes().at(-1).ask,undefined);
  assert.equal(a.quotes().at(-1).freshness,'current');
  s.frame({T:'x',i:1,x:'V',S:'AAPL',z:'C',t:new Date(ctx.now).toISOString()});
  await step(250);
  assert.equal(a.frames.at(-1).state,'unavailable');
  const b=await open('alpaca-iex',false);
  await step(250);
  assert.equal(b.quotes().length,0);
  s.trade(105);await step(200);
  assert.equal(b.quotes()[0].price,'105');
  assert.equal(a.quotes().at(-1).price,'105');
});

const listing={symbol:'AAPL',currency:'USD',mic_code:'XNAS'};
for(const old of [false,true])test('Sunday snapshot agrees with HTTP at age '+(old?5:2)+' days',{timeout:5000},async t=>{
  const {open,step,streams,ctx,hub}=await relay(t,Date.parse('2026-12-13T17:00:00Z'));
  const client=await open('twelve',false);
  await step();
  const source=streams[0];
  source.readyState=1;source.emit('open');
  const timestamp=ctx.now/1000-(old?5:2)*86400;
  source.emit('message',JSON.stringify({...listing,event:'price',price:100,timestamp}));
  await step();
  const quote=client.quotes().at(-1);
  const ref=normalizeQuote({...listing,close:'100',timestamp,is_market_open:false},instrument(id),{now:ctx.now,rights:permissions.market});
  assert.equal(ref.freshness,old?'stale':'market_closed');
  assert.equal(hub.stats().staleChannels,Number(old));
  assert.equal(hub.stats().ready,!old);
  t.diagnostic(JSON.stringify({received:quote?.asOf,stream:quote?.freshness,http:ref.freshness}));
  assert.ok(quote);
  if(quote){
    assert.equal(quote.executionEligible,false);
    assert.equal(quote.freshness,ref.freshness);
  }
});

test('the opening bell requires a new trade and a new book before either is current',{timeout:5000},async t=>{
  const {open,step,streams,ctx,hub}=await relay(t,Date.parse('2026-12-11T14:29:59Z'));
  const client=await open('alpaca-iex',false);
  await step();
  const source=streams[0];source.ready();
  const book=()=>source.frame({T:'q',bp:101,ap:102,z:'C',S:'AAPL',t:new Date(ctx.now).toISOString()});
  book();source.trade(101);await step();
  await step(1200);
  assert.equal(client.quotes().at(-1).freshness,'unverified');
  assert.equal(hub.stats().ready,false);
  source.trade(102);await step(200);
  assert.equal(client.quotes().at(-1).freshness,'current');
  assert.equal(client.quotes().at(-1).bid,undefined);
  assert.equal(hub.stats().ready,true);
  book();await step(200);
  assert.equal(client.quotes().at(-1).bid,'101');
});

test('a dropped Alpaca trade subscription retracts the cached trade until a new sale arrives',{timeout:5000},async t=>{
  const {open,step,streams,hub}=await relay(t);
  const first=await open('alpaca-iex',false);
  await step();
  const source=streams[0];
  source.ready();
  source.trade(102);
  await step();
  assert.equal(first.quotes()[0].price,'102');
  source.frame({T:'subscription',trades:[],quotes:['AAPL']});
  await step(250);
  const second=await open('alpaca-iex',false);
  await step(250);
  assert.equal(second.quotes().length,0);
  assert.equal(first.frames.at(-1).state,'unavailable');
  assert.equal(hub.stats().ready,false);
  source.frame({T:'subscription',trades:['AAPL'],quotes:['AAPL']});
  await step(250);
  assert.equal(second.quotes().length,0);
  source.trade(103);
  await step(250);
  assert.equal(second.quotes()[0].price,'103');
  assert.equal(first.quotes().at(-1).price,'103');
  assert.equal(hub.stats().ready,true);
});
