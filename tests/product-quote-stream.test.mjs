import test from 'node:test';
import assert from 'node:assert/strict';
import { once, EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { randomBytes,randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { attachQuoteServer } from '../services/terminal-pro/quote-server.mjs';
import { tencentSource,twelveSource } from '../services/terminal-pro/stream-sources.mjs';
import { issueStreamGrant,verifyStreamGrant,streamSettings } from '../netlify/product/stream-grant.mjs';
import { saveTerminalLayout,WIDGETS } from '../netlify/product/terminal-layout.mjs';
import { createLocalStore } from '../netlify/terminal/store-local.mjs';
import { instrument } from '../netlify/product/providers-data.mjs';

const selected='XNAS:AAPL:USD',other='XNAS:MSFT:USD',apple=instrument(selected);
function fixture(time=Date.now()) {
  const secret=randomBytes(32).toString('base64url');
  const rights={provider:'twelve',externalDisplay:true,streaming:true,documentRef:'fixture-only',
    validUntil:'2099-01-01',delayMinutes:0,markets:['US']};
  return {user:{kind:'user',id:randomUUID(),session_expires_at:time+360000},account:{watchlist:[selected,other]},
    now:time, origin:'https://invest.nortivo.no',sessionHash:randomUUID(),rate:async()=>{},
    entitlements:{tier:'pro',paidUntil:time+180000},env:{
      PRODUCT_QUOTE_STREAM_URL:'wss://quotes.example.test/v1/quotes',PRODUCT_QUOTE_STREAM_SECRET:secret,
      PRODUCT_CUSTOMER_QUOTE_FEED:'twelve',PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({market:rights}),
    }};
}
test('grants require Pro, a current commercial stream permission or an explicitly enabled owner feed',async()=>{
  const ctx=fixture();
  assert.equal(streamSettings({...ctx,account:{deletionRequest:true}}),null);
  assert.equal(streamSettings({...ctx,entitlements:{tier:'portfolio'}}),null);
  const {ticket,url}=await issueStreamGrant(ctx,{instrumentId:selected,watch:true});
  assert.equal(url,'wss://quotes.example.test/v1/quotes');
  const check=(time,origin=ctx.origin,grant=ticket)=>verifyStreamGrant(grant,ctx.env.PRODUCT_QUOTE_STREAM_SECRET,origin,time);
  assert.equal(check(ctx.now).id,selected);
  assert.deepEqual(check(ctx.now).watch.map(i=>i.id),[other]);
  assert.equal(check(ctx.now,'https://other.example.test'),null);
  assert.equal(check(ctx.now+15001),null);
  assert.equal(check(ctx.now,ctx.origin,'a'+ticket),null);
  assert.equal(check(ctx.now).expiresAt-ctx.now,60000);
  assert(!Buffer.from(ticket.split('.')[0],'base64url').toString().includes(ctx.sessionHash));
  const policy=JSON.parse(ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON);
  policy.market.streaming=false;ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON=JSON.stringify(policy);
  assert.equal(streamSettings(ctx),null);
  ctx.env.PRODUCT_OWNER_QUOTE_FEED='tencent';
  assert.equal(streamSettings(ctx),null);
  ctx.account={emailVerified:true,access:{role:'owner',active:true,grantedBy:'operator',grantedAt:1}};
  assert.equal(streamSettings(ctx).feed,'tencent');
  ctx.entitlements.paidUntil=ctx.now+6500;
  const short=await issueStreamGrant(ctx,{instrumentId:selected});
  assert.equal(check(ctx.now,ctx.origin,short.ticket).expiresAt,ctx.now+6500);
});

test('two WebSocket viewers share one instrument, reject replay, unsubscribe and expire', {timeout:6500},async t=>{
  const ctx=fixture();
  const server=createServer();
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='127.0.0.1:'+server.address().port;
  ctx.origin='http://'+base;
  Object.assign(ctx.env,{TERMINAL_LOCAL:'true',PRODUCT_STREAM_FIXTURE:'true',PRODUCT_QUOTE_STREAM_URL:'ws://'+base+'/v1/quotes'});
  const seen=[];
  const hub=attachQuoteServer(server,{env:ctx.env,origin:ctx.origin,clock:()=>ctx.now,intervalMs:60000,
    fixture:({publish})=>({sync(items){
      seen.push(items.map(i=>i.id));
      for(const item of items)publish(item.id,{at:ctx.now,price:'100.25',previousClose:'100',
        changePercent:item.id===selected ? 0 : null,source:'Fixture'});
    },close(){}})});
  t.after(()=>{hub.shutdown();server.close()});
  async function open(){
    const client=new WebSocket(ctx.env.PRODUCT_QUOTE_STREAM_URL,{origin:ctx.origin});
    await once(client,'open');return client;
  }
  async function authorize(client,ticket){
    const event=once(client,'message');
    client.send(JSON.stringify({type:'authorize',ticket}));
    assert.equal(JSON.parse((await event)[0]).type,'ready');
  }
  const a=await open(),b=await open(),c=await open();
  const first=await issueStreamGrant(ctx,{instrumentId:selected});
  await authorize(a,first.ticket);
  await authorize(b,(await issueStreamGrant({...ctx,sessionHash:randomUUID()},{instrumentId:selected})).ticket);
  const rejected=once(c,'close');
  c.send(JSON.stringify({type:'authorize',ticket:first.ticket}));
  assert.equal((await rejected)[0],4403);
  const pair=[once(a,'message'),once(b,'message')];
  hub.tick();
  for(const [packet] of await Promise.all(pair)){
    const {quote}=JSON.parse(packet);
    assert.equal(quote.instrumentId,selected);assert.equal(quote.price,'100.25');assert.equal(quote.executionEligible,false);
    assert.equal(quote.changePercent,0,'an explicit feed value takes priority over a fallback');
  }
  assert.deepEqual(seen,[[selected]]);
  assert.equal(hub.stats().fanout,2);
  ctx.now+=500;hub.tick();assert.equal(hub.stats().fanout,2);
  ctx.now+=41000;
  await authorize(a,(await issueStreamGrant(ctx,{instrumentId:selected,watch:true})).ticket);
  assert.equal(hub.stats().channels,2);
  const watched=new Promise(resolve=>{
    a.on('message',function read(raw){
      const {quote}=JSON.parse(raw);
      if(quote?.instrumentId===other){a.off('message',read);resolve(quote);}
    });
  });
  const expired=once(b,'close');
  ctx.now+=20000;hub.tick();
  assert.equal((await watched).changePercent,0.25);
  assert.equal((await expired)[0],4401);
  assert.equal(hub.stats().clients,1);
  const gone=once(a,'close');a.close();await gone;
  await new Promise(resolve=>setTimeout(resolve,20));
  hub.tick();assert.equal(hub.stats().channels,0);assert.deepEqual(seen.at(-1),[]);
});

test('Tencent batches symbols, coalesces slow reads and honors a provider-wide 429 cooldown',async()=>{
  let now=Date.parse('2026-12-07T16:00:00Z'), calls=0;
  const updates=[],states=[];
  function row(symbol){
    const fields=Array(40).fill('');fields[2]=symbol;fields[3]='100';fields[4]='98';fields[30]='2026-12-07 11:00:00';
    return 'v_us'+symbol+'="'+fields.join('~')+'";';
  }
  const feed=tencentSource({clock:()=>now,publish:(id,q)=>updates.push([id,q]),status:(id,state)=>states.push(state),fetcher:async url=>{
    calls++;assert.ok(url.includes('usAAPL,usMSFT'));
    if(calls===2)return new Response('',{status:429,headers:{'Retry-After':'95'}});
    now+=250;
    return new Response(row('AAPL')+row('MSFT'));
  }});
  const pair=[apple,instrument(other)];
  await Promise.all([feed.sync(pair),feed.sync(pair)]);
  assert.equal(calls,1);assert.equal(updates.length,2);
  assert.equal(updates[0][1].at,now-250);
  now+=750;await feed.sync(pair);assert.equal(calls,2);
  assert.deepEqual(states,['rate_limited','rate_limited']);
  now+=94000;await feed.sync([instrument('XNAS:NVDA:USD')]);assert.equal(calls,2);
  now+=1000;await feed.sync(pair);assert.equal(calls,3);
});

test('Twelve Data subscribes once per symbol, checks venue and currency and removes unused symbols',()=>{
  let connection,now=Date.now();
  const events=[],sent=[];
  class Socket extends EventEmitter {
    constructor(url,options){super();connection=this;this.readyState=1;
      assert(!url.includes('?'));assert.equal(options.headers['X-TD-APIKEY'],'fixture');
    }
    send(data){sent.push(JSON.parse(data))}
    terminate(){this.readyState=3;}
  }
  const feed=twelveSource({clock:()=>now,apiKey:'fixture',Socket,publish:(id,q)=>events.push([id,q]),status:()=>{}});
  const both=[apple,instrument(other)];
  feed.sync(both);connection.emit('open');feed.sync(both);
  assert.equal(sent.length,1);assert.equal(sent[0].params.symbols.length,2);
  const price={event:'price',symbol:'AAPL',exchange:'NASDAQ',timestamp:Math.floor(now/1000),price:203,previous_close:'200',currency:'USD'};
  for(const p of [{...price,currency:'EUR'},{...price,exchange:'NYSE'},{...price,price:-1},{...price,price:['203']},price])connection.emit('message',JSON.stringify(p));
  assert.equal(events.length,1);assert.equal(events[0][0],selected);assert.equal(events[0][1].previousClose,'200');
  now+=2000;feed.sync([apple]);
  assert.equal(sent[1].action,'unsubscribe');assert.equal(sent[1].params.symbols[0].symbol,'MSFT');
  feed.sync([]);assert.equal(connection.readyState,3);
});

test('account layouts validate the whole order, prevent lost updates and preserve unrelated records',async t=>{
  const local=await createLocalStore(':memory:');t.after(()=>local.close());
  const ctx={...fixture(),store:local.product},id=ctx.user.id;
  await ctx.store.transact([{ns:'accounts',key:id,ownerId:id,expectedVersion:null,value:{watchlist:[selected]}}]);
  const body={revision:0,requestId:randomUUID(),layout:{order:[...WIDGETS].reverse(),hidden:['calendar']}};
  const saved=await saveTerminalLayout(ctx,body);
  assert.equal(saved.revision,1);assert.deepEqual(await saveTerminalLayout(ctx,body),saved);
  await assert.rejects(saveTerminalLayout(ctx,{...body,layout:{order:['trend'],hidden:[]}}),{code:'INVALID_LAYOUT'});
  await assert.rejects(saveTerminalLayout(ctx,{...body,requestId:randomUUID()}),{code:'LAYOUT_CONFLICT'});
  const row=await ctx.store.get('accounts',id);
  assert.deepEqual(row.value.watchlist,[selected]);
  assert.deepEqual(row.value.terminalLayout.hidden,undefined);
  assert.deepEqual(row.value.terminalLayout.layout,saved.layout);
});

test('commercial grants expire with their provider licence, independently of private owner access',async()=>{
  for(const [feed,key] of [['twelve','market'],['tencent','tencent']]){
    const ctx=fixture();
    const validUntil=ctx.now+5000;
    const row=JSON.parse(ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON).market;
    ctx.env.PRODUCT_CUSTOMER_QUOTE_FEED=feed;
    ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON=JSON.stringify({[key]:{...row,provider:feed,validUntil:new Date(validUntil).toISOString()}});
    const check=(grant,now)=>verifyStreamGrant(grant.ticket,ctx.env.PRODUCT_QUOTE_STREAM_SECRET,ctx.origin,now);
    const commercial=await issueStreamGrant(ctx,{instrumentId:selected});
    assert.equal(check(commercial,ctx.now).expiresAt,validUntil);
    assert.equal(check(commercial,validUntil),null);
    assert.ok(commercial.renewAfterMs<5000);
    ctx.env.PRODUCT_OWNER_QUOTE_FEED='tencent';
    ctx.account={emailVerified:true,access:{role:'owner',active:true,grantedBy:'operator',grantedAt:1}};
    const owner=await issueStreamGrant(ctx,{instrumentId:selected});
    assert.equal(check(owner,ctx.now).expiresAt,ctx.now+60000);
  }
});

test('Tencent restores a closed-session quote after the last viewer disconnects',async()=>{
  let now=Date.parse('2026-12-12T16:00:00Z'),calls=0;
  const updates=[], fields=Array(40).fill('');
  fields[2]='AAPL';fields[3]='100';fields[4]='98';fields[30]='2026-12-11 16:00:00';
  const feed=tencentSource({clock:()=>now,publish:(id,q)=>updates.push([id,q]),status:()=>{},fetcher:async()=>{
    calls++;return new Response('v_usAAPL="'+fields.join('~')+'";');
  }});
  await feed.sync([apple]);
  now+=100;await feed.sync([]);
  now+=1500;await feed.sync([apple]);
  assert.equal(updates.length,2);
  assert.equal(updates[1][1].at,Date.parse('2026-12-11T21:00:00Z'));
  now+=2500;await feed.sync([apple]);
  assert.equal(updates.length,2,'steady sessions do not repeatedly send the previous close');
  const before=calls;
  await feed.sync([instrument(selected)]);
  assert.equal(calls,before,'a replacement channel between ticks reuses the last close');
  assert.equal(updates.length,3);
  assert.equal(updates[2][1].at,updates[1][1].at);
  feed.close();
});

test('Twelve Data retries only rejected subscriptions even while other quotes arrive',()=>{
  let socket,now=Date.now();
  const messages=[],states=[],prices=[];
  class Socket extends EventEmitter {
    constructor(){super();socket=this;this.readyState=1;}
    send(raw){messages.push(JSON.parse(raw))}
    terminate(){this.readyState=3;}
  }
  const feed=twelveSource({clock:()=>now,Socket,apiKey:'fixture',publish:id=>prices.push(id),
    status:(id,state,retryAt)=>states.push({id,state,retryAt})});
  const tick=(symbol)=>socket.emit('message',JSON.stringify({event:'price',symbol,currency:'USD',mic_code:'XNAS',price:100,timestamp:Math.floor(now/1000)}));
  const reject=()=>socket.emit('message',JSON.stringify({event:'subscribe-status',status:'partial',fails:[{symbol:'MSFT',mic_code:'XNAS'}]}));
  const items=[apple,instrument(other)];
  feed.sync(items);socket.emit('open');
  reject();tick('AAPL');
  assert.deepEqual(states,[{id:other,state:'unavailable',retryAt:now+2000}]);
  now+=1900;feed.sync(items);assert.equal(messages.length,1);
  now+=100;feed.sync(items);assert.deepEqual(messages[1],{action:'subscribe',params:{symbols:[{symbol:'MSFT',mic_code:'XNAS'}]}});
  reject();tick('AAPL');
  assert.equal(states[1].retryAt,now+4000);
  now+=2000;feed.sync(items);assert.equal(messages.length,2);
  now+=2000;feed.sync(items);assert.equal(messages.length,3);tick('MSFT');
  assert.deepEqual(prices,[selected,selected,other]);
  now+=2000;feed.sync(items);assert.equal(messages.length,3);
  feed.close();
});
