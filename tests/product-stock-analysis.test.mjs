import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createLocalStore} from '../netlify/terminal/store-local.mjs';
import {createOwnerGrant} from '../netlify/product/owner.mjs';
import {createDataProviders} from '../netlify/product/providers-data.mjs';
import {explainAi,getAiUsage} from '../netlify/product/ai.mjs';
import {analyzeStock} from '../netlify/product/stock-analysis.mjs';
import {localizeStock} from '../dist/terminal/stock-language.mjs';

const instrumentId = 'XNAS:AAPL:USD', source = 'Twelve Data';
const regular = Date.parse('2026-12-11T15:00:15Z'), iso = time=>new Date(time).toISOString();
const intraday = {instrumentId,analysis:'intraday'}, daily = {instrumentId,analysis:'stock'};
const assumption = {provider:'twelve',markets:['US'],validUntil:'2099-01-01',externalDisplay:true,
  documentRef:'only-fixtures',nonDisplay:true,aiProcessing:true,delayMinutes:0};
const rights = (values={}) => JSON.stringify({market:{...assumption,...values}});
function ctx(now=regular) {
  return {now,user:{kind:'user',id:randomUUID()},account:{emailVerified:true},entitlements:{tier:'pro'},
    requireFeature:async key=>assert.ok(['market.read','ai.advanced','ai.basic'].includes(key)),
    rate:async key=>assert.equal(key,'product-stock-analysis'),
    env:{PRODUCT_PROVIDER_RIGHTS_JSON:rights(),TWELVE_DATA_API_KEY:'fixture'},
    fetcher:async()=>assert.fail('Real network requests forbidden')};
}
function candle(time,close,volume=100) {
  return {time,open:close,high:close+0.5,low:close-0.5,close,volume,timeKind:'bar_open'};
}
function session(now=regular) {
  const start=Date.parse('2026-12-11T14:30:00Z');
  const bars=[100,100,100,101,102,103,5000].map((c,i)=>candle(iso(start+300_000*i),c));
  const quote={instrumentId,source,symbol:'AAPL',venue:'XNAS',currency:'USD',price:'103.25',
    marketOpen:true,freshness:'current',delayMinutes:0,asOf:iso(now-5000),executionEligible:true};
  return {source,bars,quote,barsFetchedAt:iso(now)};
}
function history(now=regular) {
  const bars=Array.from({length:90},(_,i)=>{
    const time=iso(Date.parse('2026-12-11T05:00:00Z') + (i-89)*86400_000);
    return {...candle(time,100+i),sessionDate:time.slice(0,10),timeKind:'exchange_session_date'};
  });
  return {source,instrumentId,historyType:'adjusted_daily',bars,barsFetchedAt:iso(now)};
}
const quoteProvider=data=>({async quotes(params){
  assert.deepEqual(params,{instrumentId,resolution:'5min'});return data;
}});
test('daily analysis uses completed sessions, skips holidays, rejects gaps and isolates forward data',async()=>{
  const data=history(), providers={history:async p=>{assert.deepEqual(p,{instrumentId});return data;}};
  const baseline=await analyzeStock(ctx(),daily,providers);
  assert.equal(baseline.asOf,'2026-12-10T21:00:00.000Z');
  assert.equal(baseline.status,'observed');
  assert.equal(baseline.price,188);
  assert.equal(baseline.regime,'uptrend');
  assert.equal(baseline.executionEligible,false);
  assert.equal(baseline.canExplain,false);
  data.bars.at(-1).close=0;
  data.bars.find(row=>row.sessionDate==='2026-11-26').close=0;
  assert.deepEqual(await analyzeStock(ctx(),daily,providers),baseline);
  data.bars.splice(-3,1);
  assert.equal((await analyzeStock(ctx(),daily,providers)).status,'blocked');
  data.instrumentId='XNAS:TSLA:USD';
  await assert.rejects(analyzeStock(ctx(),daily,providers),{code:'PROVIDER_INVALID_DATA'});
});
test('a shortened session becomes a completed daily bar only after its publication buffer',async()=>{
  for(const [time,expected] of [['18:10','2026-11-25T21:00:00.000Z'],['18:16','2026-11-27T18:00:00.000Z']]){
    const now=Date.parse('2026-11-27T'+time+':00Z');
    const data=await analyzeStock(ctx(now),daily,{history:async()=>history(now)});
    assert.equal(data.asOf,expected);
  }
});
test('regular session assessment ignores partial and premarket candles and compares costs and volume',async()=>{
  const data=session(), providers=quoteProvider(data);
  const baseline=await analyzeStock(ctx(),{...intraday,bars:[{close:-1}],price:1000},providers);
  assert.equal(baseline.barAsOf,'2026-12-11T15:00:00.000Z');
  assert.equal(baseline.status,'observed');
  assert.equal(baseline.regime,'uptrend');
  assert.equal(baseline.costs.breakEvenMove,0.10325);
  assert.equal(baseline.price,103.25);
  assert.equal(baseline.executionEligible,false);
  assert.ok(baseline.counterevidence.length>1);
  assert.deepEqual(baseline.readings.structure,{trend:'unknown',event:'unknown'});
  assert.match(localizeStock(baseline,(_,nb)=>nb).evidence.at(-1),/uklart/);
  data.bars.at(-1).close=-100;
  data.bars.unshift(candle('2026-12-11T13:00:00Z',3000));
  assert.deepEqual(await analyzeStock(ctx(),intraday,providers),baseline);
  assert.equal((await analyzeStock(ctx(),{...intraday,roundTripCostBps:250},providers)).regime,'mixed');
  data.bars.at(-2).volume=1;
  assert.equal((await analyzeStock(ctx(),intraday,providers)).regime,'mixed');
  data.bars.at(-2).volume=100;data.quote.price='99.00';
  assert.equal((await analyzeStock(ctx(),intraday,providers)).regime,'mixed');
});
function swingFixture(last,falling=false) {
  const data=session();
  const rows=[[100,105,99,104],[104,106,100,101],[101,108,99,107],
    [107,109,102,103],[103,108,101.1234,107],last];
  rows.forEach(([open,high,low,close],i)=>{
    // Reflect around 105 to test both directions with the same chronology.
    const mirror=n=>Number((210-n).toFixed(4));
    Object.assign(data.bars[i],falling
      ? {open:mirror(open),high:mirror(low),low:mirror(high),close:mirror(close)}
      : {open,high,low,close});
  });
  return data;
}
test('five-minute turns use both wicks, a strictly later close, and the latest opposing swing in either direction',async()=>{
  for (const falling of [false,true]) {
    for (const [last,event] of [
      [[107,108,100,101.1233],'break'],[[107,108,100,101.1234],'equal_close'],
      [[107,108,100,101.1235],'wick_only'],[[100,104,99,103],'recovered'],[[107,108,102,103],'held'],
    ]) {
      const data=swingFixture(last,falling);
      const result=await analyzeStock(ctx(),intraday,quoteProvider(data));
      assert.deepEqual(result.readings.structure,{
        trend:falling?'falling':'rising',event,level:falling?108.8766:101.1234,close:data.bars[5].close,
      });
      assert.equal(result.executionEligible,false);
      const localized=localizeStock(result,(_,nb)=>nb);
      assert.strictEqual(localizeStock(result,(en)=>en),result);
      assert.deepEqual(localized.metrics.map(m=>m.value),result.metrics.map(m=>m.value));
      assert.equal(localized.metrics.at(falling?-2:-1).value,falling?'$111.00 → $108.8766':'$99.00 → $101.1234');
      assert.match(localized.evidence.at(-1),falling?/Siste topp/:/Siste bunn/);
      assert.match(localized.counterevidence.join(' '),/ettminuttsstolper.*indekser/);
      assert.match(result.counterevidence.join(' '),/One-minute.*cross-index/);
    }
  }
});
test('the test bar cannot create a fourth pivot or repeat an earlier break',async()=>{
  const incomplete=swingFixture([102,108,100,105]);
  incomplete.bars[4].close=102; // Fourth turn only becomes known on the test candle.
  assert.equal((await analyzeStock(ctx(),intraday,quoteProvider(incomplete))).readings.structure.event,'unknown');
  const old=swingFixture([107,110,100,101]), now=regular+300_000;
  old.quote.asOf=old.barsFetchedAt=iso(now);
  old.bars[6]=candle(old.bars[6].time,100);
  const result=await analyzeStock(ctx(now),intraday,quoteProvider(old));
  assert.equal(result.readings.structure.event,'unknown');
  assert.match(result.evidence.at(-1),/already broke/);
  assert.match(localizeStock(result,(_,nb)=>nb).evidence.at(-1),/tidligere/);
});
test('no intraday provider calls outside screening hours or with delayed permission',async()=>{
  for (const isoTime of ['2026-12-11T14:59:00Z','2026-11-27T17:49:00Z','2026-12-12T16:00:00Z','2026-12-25T18:00:00Z','2029-01-03T17:00:00Z']){
    const result=await analyzeStock(ctx(Date.parse(isoTime)),intraday,{});
    assert.equal(result.status,'blocked');assert.equal(result.canExplain,false);assert.equal(result.regime,'unknown');
  }
  const context=ctx();context.env.PRODUCT_PROVIDER_RIGHTS_JSON=rights({delayMinutes:15});
  assert.equal((await analyzeStock(context,intraday,{})).status,'blocked');
});
test('stale, delayed, future and late quotes and gapped, zero-volume or unfinished bars fail closed',async()=>{
  for (const change of [
    d=>{d.quote.asOf=iso(regular-31_000);},d=>{d.quote.asOf=iso(regular+1000);},
    d=>{d.quote.asOf=iso(regular-16_000);},d=>{d.quote.freshness='stale';},
    d=>{d.quote.marketOpen=false;},d=>{d.quote.delayMinutes=15;},
    d=>{d.bars[1].volume=0;},d=>{d.bars[2].complete=false;},d=>{d.bars.splice(2,1);},
  ]){
    const d=session();change(d);
    const result=await analyzeStock(ctx(),intraday,quoteProvider(d));
    assert.equal(result.status,'blocked');assert.equal(result.regime,'unknown');
    assert.equal(result.executionEligible,false);assert.deepEqual(result.metrics,[]);
  }
  const context=ctx();context.clock=()=>regular+45_000;
  assert.equal((await analyzeStock(context,intraday,quoteProvider(session()))).status,'blocked');
});
test('provider metadata, chronology, OHLC consistency and account permissions are checked',async()=>{
  for(const change of [
    d=>{d.quote.venue='XNYS';}, d=>{d.quote.source='Private feed';},
    d=>{d.bars[4].low=105;}, d=>{d.bars.push(d.bars[0]);},
    d=>{d.quote.privateOwnerUse=true;},d=>{d.bars[1].time=iso(regular-60_000);},
  ]){
    const d=session();change(d);
    await assert.rejects(analyzeStock(ctx(),intraday,quoteProvider(d)),{code:'PROVIDER_INVALID_DATA'});
  }
  for(const cost of [-1,'10',1e4,Infinity]){
    await assert.rejects(analyzeStock(ctx(),{...daily,roundTripCostBps:cost},{}),{code:'INVALID_ANALYSIS'});
  }
  const customer=ctx();
  customer.entitlements.tier='portfolio';
  await assert.rejects(analyzeStock(customer,daily,{}),{code:'UPGRADE_REQUIRED'});
  customer.entitlements.tier='pro'; customer.env.PRODUCT_PROVIDER_RIGHTS_JSON=rights({nonDisplay:false});
  await assert.rejects(analyzeStock(customer,daily,{}),{code:'NON_DISPLAY_PERMISSION_REQUIRED'});
});
async function storeContext(t) {
  const context=ctx(), local=await createLocalStore(':memory:');
  t.after(()=>local.close());
  context.store=local.product;
  context.env.OPENAI_API_KEY='fixture';
  return context;
}
test('real data-adapter boundary binds a quote and five-minute candles with exactly two upstream reads',async t=>{
  const context=await storeContext(t), seen=[];
  const data=session();
  const providers=createDataProviders(context.env,async address=>{
    const url=new URL(address);
    seen.push(url.pathname);
    const meta={symbol:'AAPL',mic_code:'XNAS',currency:'USD'};
    if(url.pathname==='/quote')return Response.json({...meta,close:data.quote.price,timestamp:Math.floor(Date.parse(data.quote.asOf)/1000),is_market_open:true});
    assert.equal(url.searchParams.get('interval'),'5min');
    return Response.json({meta:{...meta,interval:'5min'},values:data.bars.map(bar=>({...bar,datetime:bar.time}))});
  },context.store,()=>regular);
  const result=await analyzeStock(context,intraday,providers);
  assert.equal(result.regime,'uptrend');
  assert.deepEqual(seen,['/quote','/time_series']);
});
const ask=()=>({...intraday,requestId:randomUUID(),kind:'advanced',question:'Explain the evidence.'});
function model(review = {}) {
  const answer=typeof review==='string'
    ? {text:review,citations:['analysis'],uncertainty:'Volume can fade and costs vary.'}
    : {focus:'participation',caveat:'reversal',language:'en',citations:['analysis'],...review};
  return Response.json({status:'completed',usage:{input_tokens:110,output_tokens:70},
    output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(answer)}]}]});
}
test('AI only sees server assessment, cannot replace its numbers, and replays reuse the same request',async t=>{
  const context=await storeContext(t), request=ask(), providers=quoteProvider(session());
  context.fetcher=async (url,options)=>{
    assert.equal(url,'https://api.openai.com/v1/responses');
    const payload=JSON.parse(options.body),{evidence}=JSON.parse(payload.input);
    assert.equal(payload.store,false);assert.equal(payload.tools,undefined);
    assert.equal(evidence.facts[0].assessment.regime,'uptrend');
    assert.equal(evidence.facts[0].assessment.price,103.25);
    assert.equal(evidence.facts[0].assessment.executionEligible,false);
    assert.ok(!payload.input.includes(context.user.id));
    assert.equal(payload.text.format.type,'json_schema');
    assert.equal(payload.text.format.strict,true);
    assert.deepEqual(payload.text.format.schema.properties.focus.enum,['chart','structure','range','participation']);
    return model();
  };
  const result=await explainAi(context,{...request,price:500},providers);
  assert.equal(result.analysis.price,103.25);assert.equal(result.canExecuteOrders,false);
  assert.match(result.text,/volume matched/);
  assert.match(result.uncertainty,/round-trip cost/);
  assert.equal(result.sources[0].id,'analysis');
  context.fetcher=async()=>assert.fail('No second call');
  assert.equal((await explainAi(context,request,{})).replayed,true);
  await assert.rejects(explainAi(context,{...request,analysis:'stock'},{}),{code:'IDEMPOTENCY_CONFLICT'});
  await assert.rejects(explainAi(context,{...request,roundTripCostBps:35},{}),{code:'IDEMPOTENCY_CONFLICT'});
});
test('blocked or private evidence does not spend AI allowance or reach a model',async t=>{
  const context=await storeContext(t), data=session();
  data.quote.freshness='stale';
  await assert.rejects(explainAi(context,ask(),quoteProvider(data)),{code:'ANALYSIS_BLOCKED'});
  await assert.rejects(explainAi(context,{...ask(),portfolioId:'private'},{}),{code:'AI_CONFLICTING_EVIDENCE'});
  await assert.rejects(explainAi(context,{...ask(),kind:'basic'},{}),{code:'INVALID_ANALYSIS'});
  context.env.PRODUCT_PROVIDER_RIGHTS_JSON=rights({aiProcessing:false});
  await assert.rejects(explainAi(context,ask(),{}),{code:'AI_DATA_PERMISSION_REQUIRED'});
  context.account.access=createOwnerGrant(regular);context.env.PRODUCT_OWNER_MARKET_PROVIDER='nortivo';
  context.env.PRODUCT_PROVIDER_RIGHTS_JSON=rights();
  await assert.rejects(explainAi(context,ask(),{}),{code:'AI_DATA_PERMISSION_REQUIRED'});
  const ownerData={...history(),privateOwnerUse:true,source:'Nortivo IEX',coverage:'IEX only'};
  ownerData.bars.forEach(bar=>{bar.complete=true});
  const result=await analyzeStock(context,daily,{history:async()=>ownerData});
  assert.equal(result.status,'observed');assert.equal(result.canExplain,false);
  assert.equal((await getAiUsage(context)).remainingRequests,null);
  assert.equal((await getAiUsage(context)).usedRequests,0);
});
test('the written interpretation cannot supply a fabricated target or direct a trade',async t=>{
  const context=await storeContext(t);
  for (const answer of ['The price will reach $300.', 'Buy now.','Kjøp nå.',
    'Open a long position immediately.',{focus:'__proto__'},{focus:'peak'},
    {caveat:'Open a long position immediately.'},{language:'de'},
    {uncertainty:'Exit this market.'},{citations:[]},{citations:['price']}]){
    context.fetcher=async()=>model(answer);
    await assert.rejects(explainAi(context,ask(),quoteProvider(session())),{code:'AI_INVALID_RESPONSE'});
  }
});
test('a bar boundary refreshes chart and quote while the original forming candle remains ineligible',async t=>{
  const context=await storeContext(t), data=session();
  context.env.PRODUCT_PROVIDER_RIGHTS_JSON=rights({cacheSeconds:60});
  let time=Date.parse('2026-12-11T14:59:55Z'), histories=0;
  context.clock=()=>time;
  const providers=createDataProviders(context.env,async address=>{
    const url=new URL(address),meta={symbol:'AAPL',mic_code:'XNAS',currency:'USD'};
    if(url.pathname==='/quote')return Response.json({...meta,close:'103.25',timestamp:Math.floor(time/1000),is_market_open:true});
    histories++;
    return Response.json({meta:{...meta,interval:'5min'},values:data.bars.filter(bar=>Date.parse(bar.time)<=time)
      .map(bar=>({...bar,datetime:bar.time}))});
  },context.store,context.clock);
  const live=await providers.quotes({instrumentId,resolution:'5min'});
  assert.equal(live.barsFetchedAt,iso(time));
  time+=5_000;
  const oldChart=await analyzeStock(context,intraday,quoteProvider({...live,quote:{...live.quote,asOf:iso(time)}}));
  assert.equal(oldChart.status,'blocked');
  assert.match(oldChart.summary,/last interval closed/);
  const crossing=await analyzeStock(context,intraday,providers);
  assert.equal(crossing.status,'observed');
  assert.equal(crossing.barAsOf,iso(time));
  assert.equal(crossing.asOf,iso(time));
  assert.equal(histories,2);
  time+=40_000;
  assert.equal((await analyzeStock(context,intraday,providers)).status,'observed');
  assert.equal(histories,2);
});
test('daily publication timestamps reject stale, unavailable or future provenance, even with matching dates',async()=>{
  const data=history();
  for(const barsFetchedAt of [null,'',iso(regular+1000),'2026-12-10T20:59:59Z','2026-12-10T21:14:59Z']){
    const result=await analyzeStock(ctx(),daily,{history:async()=>({...data,barsFetchedAt})});
    assert.equal(result.status,'blocked');assert.equal(result.canExplain,false);
  }
});

test('delayed daily coverage waits for delay and publication buffer, including the original fetch time',async()=>{
  const afterClose=Date.parse('2026-12-11T21:15:05Z');
  const context=ctx(afterClose);
  context.env.PRODUCT_PROVIDER_RIGHTS_JSON=rights({delayMinutes:60});
  const data=history(afterClose), providers={history:async()=>data};
  const early=await analyzeStock(context,daily,providers);
  assert.equal(early.asOf,'2026-12-10T21:00:00.000Z');
  assert.equal(early.price,188);
  context.now=Date.parse('2026-12-11T22:15:00Z');
  assert.equal((await analyzeStock(context,daily,providers)).status,'blocked');
  data.barsFetchedAt=iso(context.now);
  const published=await analyzeStock(context,daily,providers);
  assert.equal(published.asOf,'2026-12-11T21:00:00.000Z');
  assert.equal(published.price,189);
  context.env.PRODUCT_PROVIDER_RIGHTS_JSON=rights({delayMinutes:null});
  const unavailable=await analyzeStock(context,daily,{});
  assert.equal(unavailable.status,'blocked');
  assert.match(localizeStock(unavailable,(_,nb)=>nb).summary,/Forsinkelsen i dagsdataene/);
});

test('AI delivery and replay reject quote expiry or crossing a bar boundary without a second model call',async t=>{
  for(const [at,age,elapsed] of [['15:01:15',29_000,15_000],['15:04:59',5_000,2_000]]){
    const context=await storeContext(t), request=ask();
    let clock=Date.parse('2026-12-11T'+at+'Z'), calls=0;
    context.now=clock;context.clock=()=>clock;
    const data=session(clock);
    data.quote.asOf=iso(clock-age);
    context.fetcher=async()=>{calls++;clock+=elapsed;return model();};
    await assert.rejects(explainAi(context,request,quoteProvider(data)),{code:'AI_ANALYSIS_EXPIRED'});
    await assert.rejects(explainAi(context,request,{}),{code:'AI_ANALYSIS_EXPIRED'});
    assert.equal(calls,1);
    assert.equal((await getAiUsage(context)).remainingRequests,199);
    assert.equal((await context.store.get('provider_health','ai')).value.reachable,true);
  }
});

test('intraday AI blocks replay after feed delay, permission, or session changes',async t=>{
  const context=await storeContext(t), request=ask();
  let calls=0;
  context.fetcher=async()=>{calls++;return model({language:'nb',focus:'range'});};
  const first=await explainAi(context,request,quoteProvider(session()));
  assert.match(first.text,/åpningsintervallet/);
  context.env.PRODUCT_PROVIDER_RIGHTS_JSON=rights({delayMinutes:60});
  await assert.rejects(explainAi(context,request,{}),{code:'AI_ANALYSIS_EXPIRED'});
  context.env.PRODUCT_PROVIDER_RIGHTS_JSON=rights({aiProcessing:false});
  await assert.rejects(explainAi(context,request,{}),{code:'AI_DATA_PERMISSION_REQUIRED'});
  context.env.PRODUCT_PROVIDER_RIGHTS_JSON=rights();
  context.now+=86400_000;
  await assert.rejects(explainAi(context,request,{}),{code:'AI_ANALYSIS_EXPIRED'});
  assert.equal(calls,1);
});

test('loss of permission during AI reservation prevents provider dispatch',async t=>{
  const context=await storeContext(t), request=ask(), underlying=context.store;
  context.store={...underlying,get:underlying.get.bind(underlying),
    transact:async rows=>{
      const result=await underlying.transact(rows);
      context.env.PRODUCT_PROVIDER_RIGHTS_JSON=rights({aiProcessing:false});
      return result;
    }};
  let calls=0;context.fetcher=async()=>{calls++;return model();};
  await assert.rejects(explainAi(context,request,quoteProvider(session())),{code:'AI_DATA_PERMISSION_REQUIRED'});
  assert.equal(calls,0);
  assert.equal((await getAiUsage(context)).remainingRequests,200);
  assert.equal((await context.store.get('provider_meter','openai:daily')).value.reservedTokens,0);
});

test('daily AI refreshes current session state but cannot carry an old close across publication',async t=>{
  const context=await storeContext(t), request={...ask(),analysis:'stock'};
  context.fetcher=async()=>model({focus:'peak',caveat:'overlap'});
  const initial=await explainAi(context,request,{history:async()=>history()});
  assert.match(initial.text,/highest close/);
  assert.equal(initial.analysis.session.open,true);
  context.now=Date.parse('2026-12-11T21:05:00Z');
  const replay=await explainAi(context,request,{});
  assert.equal(replay.replayed,true);
  assert.equal(replay.analysis.session.open,false);
  context.now=Date.parse('2026-12-11T21:15:00Z');
  await assert.rejects(explainAi(context,request,{}),{code:'AI_ANALYSIS_EXPIRED'});
});

test('AI can explain missing structure and confirmation without inventing a paired feed',async t=>{
  const context=await storeContext(t);
  context.fetcher=async()=>model({focus:'structure',caveat:'confirmation'});
  const result=await explainAi(context,ask(),quoteProvider(session()));
  assert.match(result.text,/unconfirmed/);
  assert.match(result.uncertainty,/no one-minute trigger or comparison/);
  assert.equal(result.canExecuteOrders,false);
});

test('AI can highlight measured path statistics but cannot choose the slope or fit values',async t=>{
  const context=await storeContext(t);
  context.fetcher=async()=>model({focus:'chart',caveat:'reversal'});
  const response=await explainAi(context,{...ask(),chart:{slopePct:777}},quoteProvider(session()));
  assert.ok(response.text.includes(response.analysis.chart.slopePct.toFixed(3)+'%'));
  assert.ok(response.text.includes('R² '+response.analysis.chart.rSquared.toFixed(2)));
  assert.doesNotMatch(response.text,/777\.000/);
});

for(const phase of ['dispatch','delivery','replay'])test('the licensed stock feed cannot change at '+phase,async t=>{
  const context=await storeContext(t),request=ask(),base=context.store;
  const rotate=()=>{context.env.TWELVE_DATA_API_KEY='replacement-fixture-key';};
  context.store={...base,transact:async changes=>{
    const result=await base.transact(changes);
    if(phase==='dispatch'&&changes.some(c=>c.ns==='ai_requests'&&c.value.state==='reserved'))rotate();
    return result;
  }};
  let calls=0;
  context.fetcher=async()=>{
    calls++;
    if(phase==='delivery')rotate();
    return model();
  };
  const run=()=>explainAi(context,request,quoteProvider(session()));
  if(phase==='replay'){
    const answer=await run();
    assert.equal(answer.sourceScopes,undefined);
    context.env.FINNHUB_API_KEY='unrelated-fixture-key';
    assert.equal((await run()).replayed,true);
    rotate();
  }
  await assert.rejects(run(),{code:'AI_ANALYSIS_EXPIRED'});
  assert.equal(calls,phase==='dispatch'?0:1);
  assert.equal((await getAiUsage(context)).remainingRequests,phase==='dispatch'?200:199);
});
