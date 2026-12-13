// Synthetic histories based on tests/product-stock-adviser.test.mjs.
// Headlines below are invented regression inputs, not reports of market events.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {adviserTerms,adviserTicket} from '../netlify/product/stock-scenarios.mjs';
import {composeAdvisor,currentAdvisor} from '../netlify/product/stock-adviser.mjs';
import {analyzeStock} from '../netlify/product/stock-analysis.mjs';
import {createDataProviders,normalizeEconomicCalendar} from '../netlify/product/providers-data.mjs';
import {createProviderTransport,rightsFor} from '../netlify/product/providers-core.mjs';
import {createProviderAdapters,normalizeNews} from '../netlify/terminal/providers.mjs';
import {createLocalStore} from '../netlify/terminal/store-local.mjs';

const now=Date.parse('2026-12-11T17:00:10Z');
const iso=t=>new Date(t).toISOString();
const daily={instrumentId:'XNAS:AAPL:USD',analysis:'stock',advisor:true,horizon:'20d'};
const rights=provider=>({provider,nonDisplay:true,aiProcessing:true,externalDisplay:true,delayMinutes:0,
  documentRef:'test-only',validUntil:'2099-01-01',markets:['US','global']});
const env={PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({market:rights('twelve'),news:rights('finnhub'),calendar:rights('tradingeconomics')})};
function bar(i,slow){
  const trend=slow ? .0003*i : .005*i-(i>=60 ? .10 : 0);
  const close=Number((100*Math.exp(trend+.008*Math.sin(i*1.12))).toFixed(4));
  return {open:(close-.1).toFixed(4),high:(close+.4).toFixed(4),low:(close-.4).toFixed(4),close,
    volume:1000+i*2,time:iso(now+(i-94)*86400000),timeKind:'exchange_session_date'};
}
async function assess(t,titles) {
  const ctx={user:{id:randomUUID(),kind:'user'},now,entitlements:{tier:'pro'},env,
    requireFeature:async()=>{},rate:async()=>{},fetcher:async()=>assert.fail('No network')};
  const items=titles.map((title,i)=>({title,url:'https://example.invalid/mock-'+i,publishedAt:iso(now-1000),symbols:['AAPL']}));
  const providers={
    history:async({instrumentId})=>({instrumentId,source:'Twelve Data',historyType:'adjusted_daily',barsFetchedAt:iso(now),
      bars:Array.from({length:96},(_,i)=>bar(i,instrumentId!==daily.instrumentId))}),
    news:async()=>({items,asOf:iso(now)}),calendar:async()=>({events:[],asOf:iso(now)})
  };
  const a=await analyzeStock(ctx,daily,providers),d=a.advisor;
  assert.equal(a.status,'observed');
  assert.equal(d.watch.headlines.status,'checked');
  assert.equal(d.scenarios.count,4096);
  t.diagnostic(JSON.stringify({titles,tags:d.watch.headlines.items.map(h=>h.tag),verdict:d.verdict,
    gains:d.scenarios.positiveCount,flags:d.watch.flags,headline:d.headline}));
  return d;
}
test('Control — identical synthetic prices yield Watch with quiet news, Avoid on an explicit trading halt', async t=>{
  assert.equal((await assess(t,[])).verdict,'watch');
  const d=await assess(t,['AAPL trading halted pending news']);
  assert.equal(d.watch.headlines.items[0].tag,'market_halt');
  assert.equal(d.verdict,'avoid');
});
test('An explicit halt with the ticker between trading and halted cannot retain Watch',async t=>{
  const d=await assess(t,['Trading in AAPL halted pending news']);
  assert.equal(d.watch.headlines.items[0].tag,'market_halt');
  assert.equal(d.verdict,'avoid');
});
test('A default browser setting cannot alone imply a financial default',async t=>{
  const d=await assess(t,['Apple changes the default browser setting for iPhone users']);
  assert.equal(d.watch.headlines.items[0].tag,null);
  assert.equal(d.verdict,'watch');
});

function priceTest(t,roundTripFeeUsd,slippageBps) {
  const a={status:'observed',analysis:'intraday',instrumentId:'XNAS:FIX:USD',price:1.20,asOf:iso(now),
    barAsOf:iso(now-10000),session:{open:true,closesAt:'2026-12-11T21:00:00Z'},
    readings:{},chart:{priorLow:1.18,priorHigh:1.21,volumeRatio:1,slopePct:0}};
  const terms=adviserTerms({analysis:'intraday',horizon:'30m',positionUsd:1000,roundTripFeeUsd,slippageBps});
  const bars=Array.from({length:30},(_,i)=>({open:1.2,high:1.21,low:1.18,close:1.2-.005*(i%3),volume:5000}));
  const d=composeAdvisor(a,terms,{bars,reference:1.2,rangeHigh:1.21,decisionAt:iso(now)},null,null,false);
  const shown=Number(d.levels.find(x=>x.label==='Break-even price').value.slice(1));
  const projected=adviserTicket(terms).netPct(shown/a.price-1)*terms.positionUsd/100;
  t.diagnostic(JSON.stringify({entry:a.price,fee:roundTripFeeUsd,slippageBps,display:d.levels[0].value,
    threshold:d.scenarios.endpoint.breakEvenPrice,netAtDisplayUsd:projected}));
  assert.equal(shown,d.scenarios.endpoint.breakEvenPrice);
  if(roundTripFeeUsd===2)assert.equal(d.levels.find(l=>l.label.includes('cent'))?.value,'$1.21');
  return projected;
}
test('Control — no fee or slippage leaves flat exit at break-even',t=>assert.equal(priceTest(t,0,0),0));
test('The stated break-even exit should not imply a material loss after modeled costs',t=>{
  const profit=priceTest(t,2,2);
  assert.ok(profit>=0&&profit<.00001);
});

test('A debt default and suspension remain serious even with intervening words',async t=>{
  for(const [title,tag] of [
    ['AAPL defaults on its bond payments','balance_sheet'],
    ['AAPL bond default reported','balance_sheet'],
    ['Trading in $AAPL has been suspended','market_halt'],
    ['Nasdaq halts trading in AAPL pending an announcement','market_halt']
  ]) {
    const d=await assess(t,[title]);
    assert.equal(d.watch.headlines.items[0].tag,tag);
    assert.equal(d.verdict,'avoid');
  }
});
test('Unconfirmed and lifted halts warrant review without asserting a fresh halt',async t=>{
  for(const title of ['AAPL denies trading halt','AAPL trading halt lifted','Will AAPL trading be halted?','AAPL credit default swap prices rise']){
    const d=await assess(t,[title]);
    assert.equal(d.verdict,'wait');
    assert.ok(d.watch.flags.includes('headline'));
  }
});
test('A cached verdict under older headline rules expires independently of the path sampler',async t=>{
  const d=await assess(t,[]);
  assert.equal(currentAdvisor(d,env,now),true);
  const {verdictVersion,...old}=d;
  assert.equal(currentAdvisor(old,env,now),false);
  assert.equal(currentAdvisor({...old,verdictVersion:2},env,now),false);
});

// Run raw upstream fixtures through the production adapters, in-memory cache
// and adviser. No news, calendar or market service is called.
const halt={headline:'AAPL trading halted pending news',source:'Test',related:'AAPL',datetime:now/1000-5,url:'https://example.invalid/story'};
const earlier={...halt,headline:'Markets open',datetime:now/1000-120};
const release={CalendarId:25,Date:iso(now-30000),Country:'United States',Importance:3,Event:'Test event',Actual:'25',Forecast:'20'};
async function feedFixture(t,news=[],calendar=[]){
  const db=await createLocalStore(':memory:');t.after(()=>db.close());
  const settings={FINNHUB_API_KEY:'offline',TRADING_ECONOMICS_API_KEY:'offline',
    PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({market:rights('twelve'),
      news:{...rights('finnhub'),cacheSeconds:300},calendar:{...rights('tradingeconomics'),cacheSeconds:120}})};
  const calls=[];
  const fetcher=async url=>{
    const path=new URL(url).pathname;
    calls.push(path);
    return Response.json(path.includes('/calendar/')?calendar:news);
  };
  const providers=createDataProviders(settings,fetcher,db.product,()=>now);
  providers.history=async({instrumentId})=>({instrumentId,source:'Twelve Data',historyType:'adjusted_daily',barsFetchedAt:iso(now),
    bars:Array.from({length:96},(_,i)=>bar(i,instrumentId!==daily.instrumentId))});
  const ctx={user:{id:randomUUID(),kind:'user'},now,entitlements:{tier:'pro'},env:settings,
    requireFeature:async()=>{},rate:async()=>{},fetcher:async()=>assert.fail('No network')};
  const review=async()=>{
    const {advisor}=await analyzeStock(ctx,daily,providers);
    assert.equal(advisor.scenarios.count,4096);
    return advisor;
  };
  return {settings,providers,review,calls,store:db.product};
}

test('A newer halt replaces a quiet edition at the same canonical URL in either input order',async t=>{
  for(const rows of [[earlier,halt],[halt,earlier],[{...earlier,url:halt.url+'?utm_source=x#top'},halt]]){
    const {review,providers}=await feedFixture(t,rows);
    const d=await review();
    assert.equal(d.verdict,'avoid');
    assert.deepEqual(d.watch.headlines.items.map(h=>h.title),[halt.headline]);
    const cached=await providers.news({symbol:'AAPL'});
    assert.equal(cached.cacheHit,true);
    assert.equal(cached.items[0].title,halt.headline);
  }
  const newer={...earlier,datetime:now/1000-1,headline:'AAPL trading halt lifted'};
  const lifted=await feedFixture(t,[halt,newer]);
  assert.equal((await lifted.review()).verdict,'wait');
  const syndicated={...newer,url:'https://example.invalid/other',datetime:now/1000};
  assert.deepEqual(normalizeNews([halt,newer,syndicated],{now}).map(x=>x.title),[newer.headline]);
  assert.equal(normalizeNews([null,halt,{...newer,datetime:now/1000+1}],{now})[0].title,halt.headline);
});

test('Only a valid empty list is quiet coverage. Malformed success envelopes cannot mark news healthy or enter cache',async t=>{
  const quiet=await feedFixture(t);
  assert.equal((await quiet.review()).verdict,'watch');
  for(const invalid of [{message:'service unavailable'},null,[null,{headline:'No publication time'}]]){
    const {review,store,providers,calls}=await feedFixture(t,invalid);
    const d=await review(), health=(await store.get('provider_health','news')).value;
    assert.equal(d.verdict,'wait');
    assert.equal(d.watch.headlines.status,'unavailable');
    assert.ok(d.watch.flags.includes('partial'));
    assert.equal(health.reachable,false);
    assert.equal(health.errorCode,'PROVIDER_INVALID_DATA');
    assert.ok(!health.lastSuccessAt);
    await assert.rejects(providers.news({symbol:'AAPL'}),{code:'PROVIDER_BACKOFF'});
    assert.equal(calls.filter(path=>path.endsWith('company-news')).length,1);
  }
});

test('Legacy terminal news adapter does not cache an invalid HTTP 200 response',async()=>{
  let calls=0;
  const adapter=createProviderAdapters({FINNHUB_API_KEY:'offline',TERMINAL_FINNHUB_COMMERCIAL_DISPLAY:'true',
    TERMINAL_FINNHUB_CAPABILITIES:'news'},async()=>Response.json(++calls===1?{}:[earlier,halt]));
  await assert.rejects(adapter.news({symbol:'AAPL'},now),{code:'PROVIDER_INVALID_DATA'});
  assert.equal((await adapter.news({symbol:'AAPL'},now)).items[0].title,halt.headline);
  await adapter.news({symbol:'AAPL'},now);
  assert.equal(calls,2);
});

test('Calendar retains schedule and forecasts but actuals need a valid, timely provider update',async t=>{
  const unconfirmed=await feedFixture(t,[],[release]);
  const d=await unconfirmed.review();
  assert.ok(d.watch.flags.includes('macro'));
  assert.equal(d.watch.calendar.items[0].actual,null);
  assert.equal(d.watch.calendar.items[0].consensus,null);
  for(const LastUpdate of [undefined,null,'','bad','2026-12-11','2026-02-30T12:00:00Z',iso(now+1),iso(now-31000)]){
    const [event]=normalizeEconomicCalendar([{...release,LastUpdate}],now);
    assert.equal(event.actual,null);
    assert.equal(event.status,'scheduled_or_pending');
    assert.equal(event.consensus,'20');
    assert.notEqual(event.updatedAt,release.Date);
  }
  const valid={...release,LastUpdate:iso(now-5000),Actual:0};
  for(const rows of [[release,valid],[valid,release],[valid,{...release,LastUpdate:iso(now+1)}]]){
    const [event]=normalizeEconomicCalendar(rows,now);
    assert.equal(event.updatedAt,valid.LastUpdate);
    assert.equal(event.actual,'0');
    assert.equal(event.status,'released');
  }
  assert.equal(normalizeEconomicCalendar([{...valid,DateSpan:1}],now)[0].actual,null);
  const confirmed=await feedFixture(t,[],[valid]);
  assert.equal((await confirmed.review()).watch.calendar.items[0].actual,'0');
});

test('Pre-repair provider caches cannot restore missing halt warnings or fabricated release times',async t=>{
  const {settings,providers,store}=await feedFixture(t,[halt],[release]);
  const transport=createProviderTransport({env:settings,store,fetcher:async()=>Response.json([]),clock:()=>now});
  for(const [provider,capability,url,headers,ttl,result,read] of [
    ['finnhub','news','https://finnhub.io/api/v1/company-news?symbol=AAPL&from=2026-12-04&to=2026-12-11',
      {'X-Finnhub-Token':'offline'},300,{items:[]},()=>providers.news({symbol:'AAPL'})],
    ['tradingeconomics','calendar','https://api.tradingeconomics.com/calendar/country/all/2026-12-10/2026-12-18?f=json',
      {Authorization:'offline'},120,{events:[{actual:'25',updatedAt:release.Date}]},()=>providers.calendar()]
  ]){
    const old={provider,capability,url,headers,ttl,rights:rightsFor(settings,capability,provider),normalize:()=>result};
    await transport.request(old);
    assert.equal((await transport.request(old)).cacheHit,true);
    const fresh=await read();
    assert.equal(fresh.cacheHit,false);
    if(capability==='news')assert.equal(fresh.items[0].title,halt.headline);
    else assert.equal(fresh.events[0].actual,null);
    assert.equal((await read()).cacheHit,true);
  }
});

test('Cent threshold agrees with an independent ledger, including exact ties',()=>{
  for(const [cash,fee,bps,entry] of [[202,2,0,100],[1000,2,2,1.20],[250,2,2,101.76],[1000,2,20,.51],[1000,0,0,19.99]]) {
    const ticket=adviserTicket({positionUsd:cash,roundTripFeeUsd:fee,slippageBps:bps});
    const shares=(cash-fee)/(entry*(1+bps/10000));
    const result=exit=>shares*exit*(1-bps/10000)-cash;
    const threshold=ticket.coverPrice(entry);
    const cent=ticket.coverPrice(entry,2);
    assert.ok(result(threshold)>=-1e-10&&result(threshold)<.00003);
    assert.ok(result(cent)>=-1e-10&&result(cent-.01)<0);
    if(cash===202)assert.equal(cent,101);
    if(fee===0)assert.equal(cent,entry);
  }
});
