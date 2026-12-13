import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import * as core from '../dist/assets/product-core.js';
import {createQuoteStream,normalizeStreamQuote} from '../dist/assets/terminal-stream.mjs';

const first='XNAS:AAPL:USD',second='XNAS:MSFT:USD';
const iso=ms=>new Date(ms).toISOString();
const quote=(id,time,extra={})=>({
  instrumentId:id,symbol:id.split(':')[1],currency:'USD',asOf:iso(time),price:'145.12',
  executionEligible:false,delayMinutes:0,freshness:'current',source:'Feed',...extra,
});
class Socket {
  send(data){this.sent=JSON.parse(data);}
  close(){this.closed=true;}
  frame(packet){this.onmessage({data:JSON.stringify(packet)});}
  tick(q){this.frame({type:'quote',quote:q});}
  ready(id=first,heartbeatMs=5000){this.frame({type:'ready',instrumentId:id,heartbeatMs});}
}
async function start(){
  let now=Date.now(),target={id:first,key:first,watch:true,watchIds:[second]};
  const sockets=[],prices=[],states=[],watch=[];
  const client=createQuoteStream({
    selection:()=>target,clock:()=>now,issue:async()=>({url:'wss://example.com/v1/quotes',ticket:'grant',renewAfterMs:42000}),
    Socket:class extends Socket {constructor(){super();sockets.push(this);}},
    onQuote:q=>prices.push(q),onState:s=>states.push(s),onWatch:(id,q)=>watch.push([id,q]),
  });
  const advance=async ms=>{now+=ms;client.sync();await Promise.resolve();};
  await advance(0);
  const socket=sockets[0];
  socket.onopen();
  return {client,socket,sockets,prices,watch,states,now,advance,select:id=>{target={id,key:id,watch:false};}};
}

test('only display-only quotes for authorized subscriptions reach each row in market-time order',async()=>{
  const {socket,now,prices,watch,states}=await start();
  assert.equal(socket.sent.type,'authorize');
  socket.tick(quote(first,now));
  assert.equal(prices.length,0);
  socket.ready();
  socket.tick(quote(first,now,{executionEligible:true}));
  socket.tick(quote(first,now+6000));
  socket.tick(quote(first,now,{currency:'EUR'}));
  socket.tick(quote(first,now,{symbol:'OTHER'}));
  socket.tick(quote(first,now,{price:0}));
  socket.tick(quote('XNAS:OTHER:USD',now));
  for(const id of [first,second]){
    socket.tick(quote(id,now));
    socket.tick(quote(id,now-1,{price:'1'}));
  }
  assert.deepEqual(prices.map(q=>q.price),['145.12']);
  assert.deepEqual(watch.map(([id,q])=>[id,q.price]),[[second,'145.12']]);
  socket.frame({type:'status',instrumentId:first,state:'rate_limited'});
  assert.deepEqual(states,['rate_limited']);
  assert.equal(watch.length,1);
  socket.frame({type:'status',instrumentId:second,state:'unavailable'});
  assert.deepEqual(watch.at(-1),[second,null]);
  socket.tick(quote(second,now-100));
  assert.equal(watch.length,2);
});

test('aged books expire before trades, and heartbeats never refresh market time',async()=>{
  const {socket,prices,client,now,advance,watch}=await start();
  socket.ready();
  socket.tick(quote(first,now,{bid:145,ask:146,bookAsOf:iso(now)}));
  socket.tick(quote(second,now,{freshness:'unverified',delayMinutes:null,fallback:true}));
  assert.equal(prices[0].ask,146);
  await advance(5001);
  assert.equal('ask' in prices.at(-1),false);
  assert.equal(prices.at(-1).freshness,'current');
  socket.frame({type:'heartbeat',at:now+5001});
  await advance(10000);
  assert.equal(prices.at(-1).freshness,'stale');
  assert.equal(watch.at(-1)[1].freshness,'stale');
  assert.equal(client.active,true);
  assert.equal(prices.at(-1).asOf,iso(now));
});

test('idle heartbeat-enabled sockets reconnect without replaying old ticks or leaking prior selections',async()=>{
  const {socket,sockets,client,now,advance,select,prices,states}=await start();
  socket.ready();socket.tick(quote(first,now));
  await advance(16000);
  assert.equal(client.active,false);
  assert.equal(socket.closed,true);
  assert.deepEqual(states,['offline']);
  await advance(1600);
  const replacement=sockets[1];
  replacement.onopen();replacement.ready();
  replacement.tick(quote(first,now-1000));
  socket.tick(quote(first,now+17000));
  assert.equal(prices.length,1);
  select(second);
  await advance(0);
  replacement.tick(quote(first,now+17000));
  sockets[2].onopen();sockets[2].ready(second,null);
  sockets[2].tick(quote(second,now+17000));
  await advance(17000);
  assert.equal(client.active,true);
  assert.equal(prices.at(-1).instrumentId,second);
  assert.equal(prices.filter(q=>q.instrumentId===first).length,1);
});

test('crossed, stale and unverified books are stripped even on the initial snapshot',()=>{
  const now=Date.now(),book={bid:'145.1',ask:'145.2',bookAsOf:iso(now)};
  for(const changes of [{ask:140},{bookAsOf:iso(now-5001)},{delayMinutes:null},{freshness:'market_closed'},{freshness:'simulated'}]){
    const q=normalizeStreamQuote(quote(first,now,{...book,...changes}),now);
    assert.equal('ask' in q,false);
    if(changes.delayMinutes===null)assert.equal(q.freshness,'unverified');
  }
});

const source=(await readFile(new URL('../dist/assets/product-client.js',import.meta.url),'utf8'))
  .replace(/^import .*;\r?\n/gm,'').replace('export async function startProduct','async function startProduct');
function browser(){
  const socketList=[],events={},elements=Object.fromEntries(['#product-chart-value','.chart-indicators > span.muted','.chart-provenance','.p-chart-empty h2','.p-chart-empty h2 + p','.pt-modebar .p-status'].map(s=>[s,{dataset:{}}]));
  class WebSocket extends Socket {constructor(){super();socketList.push(this);}}
  const context=vm.createContext({...core,esc:core.escapeHtml,normalizeStreamQuote,URL,URLSearchParams,AbortController,
    WebSocket,createQuoteStream:opts=>createQuoteStream({...opts,Socket:WebSocket}),elements,console,
    location:{origin:'https://invest.nortivo.no',pathname:'/en/terminal/',search:''},
    sessionStorage:{getItem:()=>null,setItem(){}},
    document:{documentElement:{},addEventListener(name,fn){events[name]=fn;},querySelector:()=>null},window:{addEventListener(){}},
    setTimeout:()=>1,setInterval:()=>1,clearTimeout(){},clearInterval(){},first,second,
  });
  const run=code=>vm.runInContext(code,context);
  run(source);
  run(`
    root={querySelector:s=>elements[s]||null,querySelectorAll:()=>[]};
    snapshot={entitlements:{tier:'pro'},quoteStream:true}; surface='workspace';terminalMode='provider';
    watchlist=watchlistFromIds([first,second]);
    refreshProviderOverview=()=>true;queueTerminalRender=()=>{};loadMarketNews=async()=>{};
    post=async()=>({url:'wss://example.com/v1/quotes',ticket:'grant',renewAfterMs:42000});
    api=async()=>{throw Error('History offline')};
    notify=()=>{throw Error('Unexpected notification')};
    startQuotePolling();
  `);
  return {run,context,socketList,elements,events};
}

test('REST history failure still shows the authorized stream, source, backup, status and watchlist without fake candles',async()=>{
  const {run,socketList,elements}=browser();
  await run('selectMarket(watchlist[0])');
  const socket=socketList[0];socket.onopen();socket.ready();
  const now=Date.now();
  socket.tick(quote(first,now,{bid:'145.1',ask:'145.2',bookAsOf:iso(now)}));
  assert.equal(elements['#product-chart-value'].textContent,'145.12');
  assert.match(elements['.chart-provenance'].textContent,/Feed · .*\d\d:\d\d:\d\d.*Bid \/ ask/);
  assert.equal(elements['.pt-modebar .p-status'].textContent,'Current');
  socket.tick(quote(second,now));
  socket.frame({type:'status',instrumentId:first,state:'rate_limited'});
  assert.doesNotMatch(elements['.chart-provenance'].textContent,/Bid/);
  assert.equal(run('watchPrice(second).price'),'145.12');
  socket.tick(quote(first,now+100,{delayMinutes:null,fallback:true,source:'Tencent',freshness:'unverified'}));
  assert.match(elements['.chart-provenance'].textContent,/Tencent · Backup .*Delay unverified/);
  assert.equal(run('chartMarket()'),null);
  assert.equal(elements['.p-chart-empty h2'].textContent,'Quote only');
  assert.match(run('marketListPanel()'),/145\.12/);
  assert.match(run("locale='nb';productionChartPanel()"),/Tencent · Reservekilde .*Ukjent forsinkelse/);
  assert.equal(run('marketData.quote.executionEligible'),false);
});

test('late history and empty snapshots retain stream ticks while switching timeframes',async()=>{
  const {run,context,socketList,elements}=browser();
  const now=Date.now();
  context.history={quote:quote(first,now-1000,{price:'120'}),bars:[{time:iso(now-60000),open:120,high:125,low:116,close:124,volume:800}]};
  const pending=run("api=()=>new Promise(done=>{globalThis.deliver=done}); selectMarket(watchlist[0])");
  await new Promise(setImmediate);
  const socket=socketList[0];socket.onopen();socket.ready();socket.tick(quote(first,now));
  context.deliver(context.history);await pending;
  assert.equal(run('chartMarket().quote.priceMinor'),145.12*1e8);
  assert.equal(run('chartMarket().bars[0].close'),124*1e8);
  run("applyPolledMarket({quote:history.quote,bars:[]})");
  assert.equal(run('chartMarket().bars.length'),1);
  await run("resolution='1m'; api=async()=>({streamOnly:true,source:'Tencent',quote:null,bars:[]}); selectMarket(watchlist[0])");
  assert.equal(run('marketData.quote.price'),'145.12');
  assert.equal(run('chartMarket()'),null);
  socket.tick(quote(first,now+100,{price:'149'}));
  assert.equal(elements['#product-chart-value'].textContent,'149');
});

test('cached selected and watch quotes expire when the tab resumes before the next feed event',async()=>{
  const {run,context,events,socketList,elements}=browser();
  const now=Date.now();
  context.snapshotQuote=quote(first,now,{delayMinutes:null,freshness:'unverified',source:'Tencent'});
  await run("api=async()=>({streamOnly:true,source:'Tencent',quote:snapshotQuote,bars:[]});selectMarket(watchlist[0])");
  assert.match(run('productionChartPanel()'),/Quote only/);
  assert.match(run('productionChartPanel()'),/Delay unverified/);
  const socket=socketList[0];socket.onopen();socket.ready();socket.tick(quote(second,now));
  run('document.hidden=true');events.visibilitychange();
  assert.equal(socket.closed,true);
  context.oldTime=iso(now-20000);
  run("marketData.quote.asOf=oldTime;watchPrices.get(second).asOf=oldTime;document.hidden=false");
  events.visibilitychange();
  assert.equal(elements['.pt-modebar .p-status'].textContent,'Stale data');
  assert.equal(run('watchPrices.get(second).freshness'),'stale');
  assert.equal(run('watchPrice(second)'),null);
});

function candles(now){
  const time=iso(now-60000);
  return {quote:null,source:'Tencent',streamOnly:false,
    bars:[{time,open:121,high:125,low:119,close:123,volume:35}],
    history:{source:'History <Venue>',interval:'1min',asOf:time,stale:false}};
}

test('bars before the first quote draw history, then only the live marker and labels change',async()=>{
  const {run,context,socketList,elements}=browser();
  const now=Date.now();
  context.data=candles(now);
  await run("resolution='1m';api=async()=>data;selectMarket(watchlist[0])");
  assert.equal(run('chartMarket().symbol'),'AAPL');
  assert.equal(run('chartMarket().quote'),null);
  assert.equal(run('marketData.quote'),null);
  const html=run('productionChartPanel()');
  assert.match(html,/Candles · History &lt;Venue&gt;/);
  assert.match(html,/chart-price number">—/);
  assert.match(html,/Waiting for a quote/);
  assert.match(html,/<canvas/);
  assert.doesNotMatch(html,/Quote only|Chart unavailable|<Venue>/);
  run(`
    globalThis.markers=[];
    chartViewKey=chartCacheKey();
    chart={market:chartMarket(),updateStreamPrice:value=>markers.push(value),
      update:()=>{throw Error('Ticks must not replace history')}};
  `);
  const socket=socketList[0];socket.onopen();socket.ready();
  socket.tick(quote(first,now,{freshness:'unverified',source:'Tencent',delayMinutes:null}));
  assert.equal(run('markers[0]'),145.12);
  assert.equal(run('chartMarket().bars===chart.market.bars'),true);
  assert.equal(run('chartMarket().bars[0].close'),123e8);
  assert.match(elements['.chart-provenance'].textContent,/Tencent .*Delay unverified/);
  assert.equal(elements['.chart-indicators > span.muted'].textContent,
    'Candles · History <Venue> · '+run("formatTerminalDate(data.history.asOf,'observed')"));
  assert.equal(elements['#product-chart-value'].textContent,'145.12');
  run("applyPolledMarket({quote:null,bars:[],source:'Tencent',streamOnly:true})");
  assert.match(elements['.chart-indicators > span.muted'].textContent,/History <Venue> .*Stale history/);
  assert.equal(run('chartMarket().bars[0].close'),123e8);
  assert.equal(run('marketData.streamOnly'),false);
});

test('a quote arriving first survives a null-quote history response and a stale response for another symbol',async()=>{
  const {run,context,socketList}=browser();
  const now=Date.now();
  context.data=candles(now);
  const pending=run("api=()=>new Promise(done=>{globalThis.deliver=done});selectMarket(watchlist[0])");
  await new Promise(setImmediate);
  const socket=socketList[0];socket.onopen();socket.ready();
  socket.tick(quote(first,now,{freshness:'unverified',source:'Tencent',delayMinutes:null}));
  context.deliver(context.data);
  await pending;
  assert.equal(run('chartMarket().quote.priceMinor'),145.12e8);
  assert.match(run('productionChartPanel()'),/Candles · History &lt;Venue&gt;/);
  const pendingOther=run("api=()=>new Promise(done=>{globalThis.late=done});selectMarket(watchlist[1])");
  assert.equal(run('chartMarket()'),null);
  assert.doesNotMatch(run('productionChartPanel()'),/History &lt;Venue&gt;|145\.12/);
  await run('selectMarket(watchlist[0])');
  context.late({...candles(now+500),history:{source:'Other instrument',asOf:iso(now+500),stale:false}});
  await pendingOther;
  assert.equal(run('chartMarket().symbol'),'AAPL');
  assert.equal(run('marketData.history.source'),'History <Venue>');
});

test('history polling works without a trade and respects the original snapshot delay and stale history',async()=>{
  const {run,context,elements}=browser();
  const now=Date.now();
  context.data=candles(now);
  await run('api=async()=>data;selectMarket(watchlist[0])');
  run("applyPolledMarket({...data,history:{...data.history,stale:true}})");
  assert.match(elements['.chart-indicators > span.muted'].textContent,/Stale history/);
  assert.equal(elements['.chart-provenance'].textContent,'Waiting for a quote');
  context.snapshotData={...candles(now),quote:quote(first,now,{source:'Tencent',delayMinutes:null})};
  await run("resolution='15m';api=async()=>snapshotData;selectMarket(watchlist[0])");
  assert.equal(run('marketData.quote.streamed'),true);
  assert.equal(run('marketData.quote.executionEligible'),false);
  assert.equal(run('marketData.quote.freshness'),'unverified');
});
