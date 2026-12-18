import assert from 'node:assert/strict';
import {test} from 'node:test';
import {instrument} from '../netlify/product/providers-data.mjs';
import {readTencentQuoteBatch,normalizeTencentQuote} from '../netlify/research/tencent-quote.mjs';
import {tencentSource} from '../services/terminal-pro/stream-sources.mjs';

const apple=instrument('XNAS:AAPL:USD'), microsoft=instrument('XNAS:MSFT:USD');
const start=Date.parse('2026-12-07T16:00:00Z');
const stamp='2026-12-07 11:00:00';
function line(symbol,observed=symbol+'.OQ',time=stamp,price='100'){
  const f=Array(73).fill('');
  Object.assign(f,{1:'Name',2:observed,3:price,4:'97',30:time,31:'3',32:'3.09'});
  return 'v_us'+symbol+'="'+f.join('~')+'";\n';
}
function harness(fetcher,open=true){
  const state={now:start,open,prices:[],alerts:[],requests:[]};
  const feed=tencentSource({
    clock:()=>state.now,session:()=>({open:state.open}),
    publish:(id,point)=>state.prices.push({id,...point}),
    status:(id,reason,until)=>state.alerts.push({id,reason,until}),
    fetcher:(url,opts)=>{
      state.requests.push({time:state.now,query:new URL(url).pathname.slice(3)});
      return fetcher(state.requests.length,opts);
    }
  });
  return Object.assign(state,feed,{tick(items,ms=1000){state.now+=ms;return feed.sync(items);}});
}

test('Tencent API keeps legacy fields, verifies the full class and exposes distinct observation and arrival times',async()=>{
  const batch=line('AAPL')+line('BRK.B','BRK.B.N')+line('SPY','SPY.AM');
  const requests=[];
  const q=await readTencentQuoteBatch(['AAPL','AAPL','BRK-B','BRK.B','SPY'],{
    fetcher:async url=>{requests.push(url);return new Response(batch);},
    clock:()=>start+4500,metadata:true
  });
  assert.deepEqual(requests,['https://qt.gtimg.cn/q=usAAPL,usBRK.B,usSPY']);
  assert.deepEqual([...q.values()].map(v=>v.venue),['XNAS','XNYS','XNYS','ARCX']);
  assert.equal(q.get('AAPL').observedAt,new Date(start).toISOString());
  assert.equal(q.get('AAPL').receivedAt,new Date(start+4500).toISOString());
  assert.equal(q.get('BRK-B').t,'BRK-B');
  for(const observed of ['AAPL.B','AAPL.B.N','AAPL.OQ.extra','AAPL.','MSFT.OQ'])
    assert.throws(()=>normalizeTencentQuote(line('AAPL',observed),'AAPL',start),/different ticker/);
  const old=normalizeTencentQuote(batch,'AAPL',start+4500);
  assert.equal(old.time,start/1000);
  assert.equal(old.asOf,new Date(start+4500).toISOString());
  assert.equal(Object.hasOwn(old,'venue'),false);
});

test('conflicting duplicates, malformed GBK and invalid wall times are isolated within the batch',async()=>{
  const raw=Buffer.from(line('AAPL')+line('AAPL','AAPL.OQ',stamp,'110')+line('MSFT')+line('SPY','SPY.AM')+line('SPY','SPY.AM'));
  // 0xff is invalid GBK. Bad text must not silently reach a healthy row.
  raw[raw.indexOf('Name',raw.indexOf('v_usMSFT'))]=0xff;
  const quotes=await readTencentQuoteBatch(['AAPL','MSFT','SPY'],{fetcher:async()=>new Response(raw),clock:()=>start});
  assert.deepEqual([...quotes.keys()],['SPY']);
  for(const time of ['2026-03-08 02:10:00','2026-11-01 01:40:00','2026-02-30 10:30:00','2026-12-07 11:00:06'])
    assert.throws(()=>normalizeTencentQuote(line('AAPL','AAPL.OQ',time),'AAPL',start),/observation time/);
  assert.equal(normalizeTencentQuote(line('AAPL','AAPL.OQ','2026-06-01 09:30:00'),'AAPL',start).time,
    Date.parse('2026-06-01T13:30:00Z')/1000);
});

test('a missing instrument backs off alone while healthy observations continue and status changes stay bounded',async()=>{
  const h=harness(async n=>new Response(line('AAPL','AAPL.OQ','2026-12-07 11:00:0'+(n-1))+(n===7?line('MSFT'):'')));
  const pair=[apple,microsoft];
  await h.sync(pair);
  for(let i=0;i<6;i++)await h.tick(pair);
  assert.deepEqual(h.requests.map(x=>x.query),['usAAPL,usMSFT','usAAPL','usMSFT,usAAPL','usAAPL','usAAPL','usAAPL','usMSFT,usAAPL']);
  assert.equal(h.prices.filter(x=>x.id===apple.id).length,7);
  assert.equal(h.prices.filter(x=>x.id===microsoft.id).length,1);
  assert.deepEqual(h.alerts,[{id:microsoft.id,reason:'unavailable',until:start+2000}]);
  await h.tick(pair);
  assert.equal(h.alerts.length,2,'a fresh failure is reported after recovery');
  h.close();
});

test('reject mismatched venues, ambiguous listings, backwards observations and unchanged repeats',async()=>{
  const wrong=instrument('XNYS:AAPL:USD');
  const h=harness(async n=>new Response(n===1?line('AAPL','AAPL'):n===5?line('AAPL','AAPL.OQ','2026-12-07 10:59:59'):line('AAPL')));
  await h.sync([apple,wrong]);
  assert.equal(h.prices.length,0);
  await h.tick([apple,wrong],2000);
  await h.tick([apple,wrong]);
  await h.tick([apple,wrong]);
  await h.tick([apple,wrong]);
  assert.equal(h.requests.length,5);
  assert.deepEqual(h.prices.map(x=>x.id),[apple.id]);
  assert.equal(h.prices[0].at,start);
  assert.equal(h.alerts.at(-1).id,apple.id);
  h.close();
});

test('a disconnect or channel replacement cannot receive an in-flight batch',async()=>{
  for(const kind of ['close','detach','replace']){
    const held=Promise.withResolvers();
    let signal;
    const h=harness(async (_,opts)=>{signal=opts.signal;return held.promise;});
    const first=h.sync([apple]);
    if(kind==='close')h.close();
    else await h.tick(kind==='detach'?[]:[instrument(apple.id)],100);
    assert.equal(signal.aborted,kind!=='replace');
    held.resolve(new Response(line('AAPL')));
    await first;
    assert.equal(h.prices.length,0);
    assert.equal(h.alerts.length,0);
    h.close();
  }
});

test('a provider-wide HTTP-date cooldown survives rotation and channels joining during a pause',async()=>{
  const retry=new Date(start+12000).toUTCString();
  const h=harness(async n=>n===1?new Response('',{status:429,headers:{'retry-after':retry}}):new Response(line('MSFT')));
  await h.sync([apple]);
  await h.tick([]);
  for(let i=0;i<10;i++)await h.tick([microsoft]);
  assert.equal(h.requests.length,1);
  assert.deepEqual(h.alerts.map(x=>[x.id,x.reason,x.until]),[[apple.id,'rate_limited',start+12000],[microsoft.id,'rate_limited',start+12000]]);
  await h.tick([microsoft]);
  assert.equal(h.requests.length,2);assert.equal(h.prices.length,1);
  h.close();
});

test('the close cache expires when trading resumes and a fetch crossing the bell is discarded',async()=>{
  const held=Promise.withResolvers();
  const h=harness(async n=>n===2?held.promise:new Response(line('AAPL','AAPL.OQ',stamp,String(100+n))),false);
  await h.sync([apple]);
  await h.tick([apple],15000);
  assert.equal(h.requests.length,1);
  h.open=true;
  const atOpen=h.tick([apple]);
  h.open=false;held.resolve(new Response(line('AAPL','AAPL.OQ',stamp,'102')));
  await atOpen;
  assert.deepEqual(h.prices.map(x=>x.price),[101]);
  h.open=true;await h.tick([apple]);
  assert.deepEqual(h.prices.map(x=>x.price),[101,103]);
  h.close();
});

test('closed quotes survive disconnects only through the original minute, retaining both timestamps',async()=>{
  const h=harness(async()=>new Response(line('AAPL')),false);
  await h.sync([apple]);
  await h.tick([],25);
  await h.tick([apple],25);
  await h.tick([instrument(apple.id)],5000);
  await h.tick([],100);
  await h.tick([apple],54849);
  assert.equal(h.requests.length,1);
  assert.equal(h.prices.length,4);
  for(const point of h.prices)assert.deepEqual(point,h.prices[0]);
  assert.equal(h.prices[0].at,start);
  assert.equal(h.prices[0].receivedAt,new Date(start).toISOString());
  await h.tick([apple],1);
  assert.equal(h.requests.length,2);
  assert.equal(h.prices.length,4,'unchanged market data should not be repeatedly pushed');
  await h.tick([]);
  await h.tick([apple]);
  assert.equal(h.requests.length,2);
  assert.equal(h.prices[4].receivedAt,new Date(start+60000).toISOString());
  assert.equal(h.prices[4].at,start);
  h.close();
});

test('inactive closes are exact-listing only, expire at the bell and never restore an open-session point',async()=>{
  const h=harness(async n=>new Response(line('AAPL','AAPL.OQ',stamp,String(100+n))),false);
  await h.sync([apple]);
  await h.tick([instrument('XNYS:AAPL:USD')]);
  assert.equal(h.prices.length,1);
  assert.equal(h.alerts[0].reason,'unavailable');
  await h.tick([apple]);
  assert.equal(h.requests.length,2);
  assert.deepEqual(h.prices[1],h.prices[0]);
  await h.tick([]);
  h.open=true;
  await h.tick([apple]);
  await h.tick([]);
  h.open=false;
  await h.tick([apple]);
  assert.deepEqual(h.prices.map(p=>p.price),[101,101,103,104]);
  h.close();
});

test('an upstream pause invalidates inactive closes and never replays a rate-limited channel',async()=>{
  const h=harness(async n=>n===2?new Response('',{status:429,headers:{'retry-after':'15'}})
    :new Response(line('AAPL','AAPL.OQ',stamp,String(100+n))+line('MSFT')),false);
  await h.sync([apple,microsoft]);
  await h.tick([microsoft,instrument('XNAS:NVDA:USD')]);
  await h.tick([]);
  await h.tick([apple,microsoft]);
  assert.equal(h.requests.length,2);
  assert.equal(h.prices.length,2);
  assert.deepEqual(h.alerts.map(x=>x.reason),Array(4).fill('rate_limited'));
  await h.tick([apple,microsoft],13000);
  assert.equal(h.requests.length,3);
  assert.equal(h.prices.length,4);
  assert.equal(h.prices[2].price,103);
  h.close();
});

test('invalid and stale results cannot seed inactive closes',async()=>{
  const h=harness(async n=>new Response(n===1?line('AAPL','MSFT.OQ')+line('MSFT','MSFT.OQ','2026-11-30 10:59:59')
    :line('AAPL')+line('MSFT')),false);
  await h.sync([apple,microsoft]);
  await h.tick([]);
  assert.equal(h.prices.length,0);
  await h.tick([apple,microsoft]);
  assert.equal(h.requests.length,2);
  assert.equal(h.prices.length,2);
  h.close();
});

test('on a weekend only the most recent session can be restored without a new read',async()=>{
  let now=Date.parse('2026-12-12T16:00:00Z');
  const queries=[],updates=[];
  const source=tencentSource({
    clock:()=>now,status:()=>{},publish:(id,q)=>updates.push({id,...q}),
    fetcher:async url=>{
      queries.push(new URL(url).pathname);
      return new Response(line('AAPL','AAPL.OQ','2026-12-11 16:00:00')+
        line('MSFT','MSFT.OQ',queries.length===1?'2026-12-10 16:00:00':'2026-12-11 16:00:00'));
    }
  });
  await source.sync([apple,microsoft]);
  await source.sync([]);
  now+=2500;
  await source.sync([apple,microsoft]);
  assert.deepEqual(queries,['/q=usAAPL,usMSFT','/q=usMSFT']);
  assert.deepEqual(updates.at(-2),updates[0]);
  assert.equal(updates.at(-1).at,Date.parse('2026-12-11T21:00:00Z'));
  source.close();
});

test('inactive cache bounds symbol churn and prefers the most recently detached listings',async()=>{
  const groups=[0,1,2].map(g=>Array.from({length:50},(_,i)=>instrument('XNAS:S'+(50*g+i)+':USD')));
  const h=harness(async n=>new Response((groups[n-1]||[groups[0][0]]).map(i=>line(i.symbol)).join('')),false);
  for(const group of groups)await h.tick(group);
  await h.tick([]);
  await h.tick([groups[0][0],groups[2][0]]);
  assert.equal(h.prices.length,152);
  assert.equal(h.requests.length,4);
  assert.equal(h.requests[3].query,'usS0');
  assert.deepEqual(h.prices[150],h.prices[100]);
  h.close();
});

test('large sets rotate through batches of at most 50 without overlapping one-second reads',async()=>{
  const items=Array.from({length:55},(_,i)=>instrument('XNAS:S'+i+':USD'));
  const h=harness(async()=>new Response(items.map(i=>line(i.symbol)).join('')));
  await h.sync(items);
  await h.tick(items,999);await h.tick(items,1);
  assert.equal(h.requests.length,2);
  assert.ok(h.requests.every(x=>x.query.split(',').length<=50));
  assert.equal(h.prices.length,55);
  h.close();
});

test('a new ambiguous venue during an open batch prevents an unqualified quote from reaching the wrong listing',async()=>{
  const held=Promise.withResolvers();
  const other=instrument('XNYS:AAPL:USD');
  const h=harness(async n=>n===1?held.promise:new Response(line('AAPL','AAPL.OQ')));
  const pending=h.sync([apple]);
  await h.tick([apple,other],100);
  held.resolve(new Response(line('AAPL','AAPL')));
  await pending;
  assert.deepEqual(h.prices,[]);
  await h.tick([apple,other],2000);
  assert.deepEqual(h.prices.map(q=>q.id),[apple.id]);
  h.close();
});

test('ambiguous venues cannot reuse an unqualified inactive Tencent close',async()=>{
  const other=instrument('XNYS:AAPL:USD');
  const h=harness(async()=>new Response(line('AAPL','AAPL')),false);
  await h.sync([apple]);
  await h.tick([],100);
  await h.tick([apple,other],100);
  assert.equal(h.prices.length,1);
  await h.tick([apple,other],1000);
  assert.equal(h.prices.length,1);
  h.close();
});

for(const confirmed of [false,true])test('an active Tencent close survives new venue ambiguity only if confirmed='+confirmed,async()=>{
  const other=instrument('XNYS:AAPL:USD');
  const h=harness(async n=>new Response(line('AAPL',confirmed||n>1?'AAPL.OQ':'AAPL')),false);
  await h.sync([apple]);
  await h.tick([apple,other],100);
  assert.equal(h.alerts.filter(alert=>alert.id===apple.id).length,confirmed?0:1);
  await h.tick([apple,other],1000);
  assert.deepEqual(h.prices.map(q=>q.id),confirmed?[apple.id]:[apple.id,apple.id]);
  h.close();
});
