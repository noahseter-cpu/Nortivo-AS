import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLocalStore} from '../netlify/terminal/store-local.mjs';
import {analyzeStock} from '../netlify/product/stock-analysis.mjs';
import {forecastWeight,trackForecast} from '../netlify/product/stock-learning.mjs';
import {SCENARIO_METHOD} from '../netlify/product/stock-scenarios.mjs';
import {change} from '../netlify/product/providers-core.mjs';
import {explainAi} from '../netlify/product/ai.mjs';
import {createOwnerGrant} from '../netlify/product/owner.mjs';

const minute=60000,day=1440*minute;
const start=Date.parse('2026-12-10T17:00:10Z');
const iso=t=>new Date(t).toISOString();
const id='XNAS:AAPL:USD';
const intraday={analysis:'intraday',instrumentId:id,horizon:'30m',advisor:true};
const daily={...intraday,analysis:'stock',horizon:'5d'};
const rights=JSON.stringify({market:{provider:'twelve',externalDisplay:true,nonDisplay:true,aiProcessing:true,
  delayMinutes:0,documentRef:'learning-test',validUntil:'2099-01-01',markets:['US']}});
async function fixture(t,persistent=false){
  const dir=persistent?await mkdtemp(join(tmpdir(),'terminal-forecast-')):null;
  const file=dir?join(dir,'state.sqlite'):':memory:';
  let db=await createLocalStore(file);
  const ctx={legacyStore:db,store:db.product,user:{id:randomUUID(),kind:'user'},account:{},entitlements:{tier:'pro'},
    now:start,rate:async()=>{},requireFeature:async()=>{},
    env:{TERMINAL_LOCAL:'true',PRODUCT_PROVIDER_RIGHTS_JSON:rights},
    fetcher:async()=>assert.fail('Unexpected network call')};
  ctx.reopen=async()=>{
    db.close();db=await createLocalStore(file);
    ctx.legacyStore=db;ctx.store=db.product;
  };
  t.after(async()=>{db.close();if(dir)await rm(dir,{recursive:true,force:true});});
  return ctx;
}
const rows=ctx=>ctx.store.list('jobs',{ownerId:ctx.user.id,prefix:'stock-learning:'});
function bar(time,i){
  const close=Number((100+.08*i+.3*Math.sin(i)).toFixed(5));
  return {time:iso(time),open:close,close,low:(close-.1).toFixed(5),high:(close+.1).toFixed(5),
    timeKind:'bar_open',volume:1000+i,complete:true};
}
function providers(ctx,mutate=()=>{}){
  const source='Twelve Data';
  return {
    async quotes({instrumentId}){
      const [venue,symbol]=instrumentId.split(':');
      const bars=[0,1].flatMap(j=>Array.from({length:78},(_,i)=>bar(
        Date.parse('2026-12-10T14:30:00Z')+j*day+i*5*minute,i)));
      const row={instrumentId,source,bars,barsFetchedAt:iso(ctx.now),
        quote:{instrumentId,source,venue,symbol,currency:'USD',price:'103.00',
          asOf:iso(ctx.now),delayMinutes:0,freshness:'current',marketOpen:true}};
      mutate(row);
      return row;
    },
    async history({instrumentId}){
      const bars=Array.from({length:140},(_,i)=>bar(Date.parse('2026-09-01T00:00:00Z')+i*day,i));
      const row={instrumentId,source,historyType:'adjusted_daily',barsFetchedAt:iso(ctx.now),bars};
      mutate(row);
      return row;
    }
  };
}
const check=async(ctx,body=intraday,p=providers(ctx))=>(await analyzeStock(ctx,body,p)).advisor;

test('the constrained estimate starts flat, responds in both directions and forgets old samples',()=>{
  const match={raw:1,actual:1,importance:1},miss={...match,actual:-1};
  assert.equal(forecastWeight([]),0);
  assert.equal(forecastWeight([match]),.8);
  assert.equal(forecastWeight([match,miss]),0);
  assert.equal(forecastWeight([miss,match,match])>0,true);
  assert.equal(forecastWeight([{...match,actual:4}]),1);
  assert.ok(forecastWeight([{...match,importance:.1}])<.8);
  assert.equal(forecastWeight([match,...Array(128).fill(miss)]),0);
  assert.throws(()=>forecastWeight([{...match,actual:NaN}]));
});

test('one immutable prediction per origin, later confirmed exit only, atomic across retries and restarts',async t=>{
  const ctx=await fixture(t,true);
  const initial=await check(ctx);
  assert.equal(initial.learning.status,'collecting');
  assert.deepEqual(initial.learning.recentCheck,{windows:0,rawErrorPct:null,adaptiveErrorPct:null,
    flatErrorPct:null,lagging:false});
  assert.equal(initial.learning.pending,1);
  assert.equal(initial.learning.estimatePrice,103);
  const first=(await rows(ctx))[0].value.groups['30m'].pending[0];
  assert.equal(iso(first.target),'2026-12-10T17:35:00.000Z');
  ctx.now+=5000;
  const repeated=await check(ctx,{...intraday,positionUsd:9999,learning:{weight:1}},providers(ctx,r=>r.quote.price='104'));
  assert.equal(repeated.learning.pending,1);
  assert.deepEqual((await rows(ctx))[0].value.groups['30m'].pending,[first]);
  await ctx.reopen();
  ctx.now=first.target-1;
  assert.equal((await check(ctx)).learning.settled,0);
  const learnedRow=r=>{
    const close=first.raw>=0?104:102;
    Object.assign(r.bars[36],{open:close,close,low:close-1,high:close+1});
    r.quote.price='125';
  };
  ctx.now=first.target;
  const results=await Promise.all([check(ctx,intraday,providers(ctx,learnedRow)),check(ctx,intraday,providers(ctx,learnedRow))]);
  assert.equal(results.reduce((n,d)=>n+d.learning.newlySettled,0),1);
  const l=results[0].learning;
  assert.equal(l.settled,1);assert.equal(l.status,'active');
  assert.equal(l.adaptiveErrorPct,l.flatErrorPct);
  assert.ok(Math.abs(l.flatErrorPct-100/103)<1e-6);
  assert.ok(l.weight>0);
  assert.ok(Math.abs(l.estimatePrice-(125+l.weight*(results[0].scenarios.endpoint.p50-125)))<.0001);
  await ctx.reopen();
  const frozen=(await check(ctx)).learning;
  assert.equal(frozen.newlySettled,0);
  assert.equal(frozen.settled,1);
  assert.equal(frozen.weight,l.weight);
  assert.equal(frozen.rawErrorPct,l.rawErrorPct);
  assert.equal(frozen.recentCheck.windows,1);
  assert.deepEqual(frozen.recentCheck,l.recentCheck);
  // The two origins on either side of a boundary shared the same scoring
  // candle. The next distinct origin overlaps, so it must get less weight.
  assert.equal(frozen.pending,1);
  ctx.now+=5*minute;
  await check(ctx);
  const row=(await rows(ctx))[0].value;
  assert.doesNotMatch(JSON.stringify(row),/bars|symbol|positionUsd|question|email|entryPrice|news|forecastPrice/);
  const overlapping=row.groups['30m'].pending.at(-1);
  assert.ok(overlapping.importance<1);
});

// Seed the existing version-1 format. The estimates issued at each origin
// miss alternating rises and flat outcomes, even though both baselines do better.
const settledWindows=n=>Array.from({length:n},(_,i)=>{
  const bar=Date.parse('2026-12-09T14:30:00Z')+i*30*minute;
  return {bar,target:bar+30*minute,raw:2,adaptive:i%2?2:0,actual:i%2?0:2,importance:1};
});
async function loadLearning(t,samples){
  const ctx=await fixture(t);
  const key=['stock-learning',SCENARIO_METHOD,ctx.user.id,'twelve',id,'intraday'].join(':');
  const state={version:1,groups:{'30m':{pending:[],samples}}};
  await ctx.store.transact([change('jobs',key,ctx.user.id,null,state)]);
  const {learning}=await check(ctx);
  const saved=(await ctx.store.get('jobs',key)).value.groups['30m'];
  assert.equal(learning.settled,samples.length);
  assert.equal(learning.pending,1);
  assert.equal(learning.weight,Number(forecastWeight(samples).toFixed(6)));
  assert.equal(saved.pending[0].adaptive,forecastWeight(saved.samples)*saved.pending[0].raw);
  assert.equal(Object.hasOwn(saved,'recentCheck'),false);
  return learning;
}

test('latest twelve disjoint outcomes win over overlaps, duplicate labels and old errors',async t=>{
  const samples=settledWindows(13);
  samples[0].actual=25;
  const x=samples[11];
  samples.push({...x,bar:x.bar+5*minute,target:x.target+5*minute,actual:50},{...samples[12]});
  const l=await loadLearning(t,samples.reverse());
  assert.deepEqual(l.recentCheck,{windows:12,rawErrorPct:1,adaptiveErrorPct:2,flatErrorPct:1,lagging:true});
  assert.notEqual(l.recentCheck.flatErrorPct,l.flatErrorPct);
});

test('recent caution needs six non-overlapping outcomes and must trail both baselines beyond ties',async t=>{
  const five=settledWindows(5);
  const x=five[2];
  const short=await loadLearning(t,[...five,{...x},{...x,bar:x.bar+5*minute,target:x.target+5*minute}]);
  assert.equal(short.recentCheck.windows,5);
  assert.equal(short.recentCheck.lagging,false);
  const six=settledWindows(6);
  assert.equal((await loadLearning(t,six)).recentCheck.lagging,true);
  for(const actual of [0,2]){
    const single=await loadLearning(t,six.map(x=>({...x,actual,adaptive:1})));
    assert.equal(single.recentCheck.lagging,false);
  }
  const tied=await loadLearning(t,six.map(x=>({...x,adaptive:x.actual?1-1e-10:1+1e-10})));
  assert.equal(tied.recentCheck.lagging,false);
});

test('closing checks settle on a later session, skip ambiguous data and never substitute a newer quote',async t=>{
  const ctx=await fixture(t),body={...intraday,horizon:'close'};
  await check(ctx,body);
  ctx.now+=60*minute;
  assert.equal((await check(ctx,body)).learning.pending,1);
  ctx.now=start+day;
  for(const bad of [
    r=>r.bars.splice(77,1),r=>r.bars.push(r.bars[77]),r=>r.bars[77].complete=false,
    r=>r.bars[77].volume=0,r=>r.bars[77].timeKind='unknown',r=>r.bars[77].close=0
  ]){
    const d=await check(ctx,body,providers(ctx,bad));
    assert.equal(d.learning.settled,0);
  }
  const ok=await check(ctx,body);
  assert.equal(ok.learning.settled,1);
  assert.equal(ok.learning.scoring,'close');
  assert.equal(ok.learning.pending,1);
  assert.equal((await check(ctx,body)).learning.newlySettled,0);
});

test('daily forecasts follow exchange sessions, early close, publication buffer and adjusted prices',async t=>{
  const ctx=await fixture(t);
  ctx.now=Date.parse('2026-12-17T22:00:00Z');
  assert.equal((await check(ctx,daily)).learning.pending,1);
  const first=(await rows(ctx))[0].value.groups['5d'].pending[0];
  assert.equal(iso(first.target),'2026-12-24T18:00:00.000Z');
  ctx.now=first.target+15*minute-1;
  assert.equal((await check(ctx,daily)).learning.settled,0);
  ctx.now++;
  const adjusted=providers(ctx,r=>{
    for(const b of r.bars)for(const k of ['open','high','low','close'])b[k]=(Number(b[k])/2).toFixed(6);
  });
  const dailyResult=await check(ctx,daily,adjusted);
  assert.equal(dailyResult.learning.newlySettled,1);
  assert.equal(dailyResult.learning.scoring,'sessions');
  assert.ok(dailyResult.learning.flatErrorPct<5);
  const long=await check(ctx,{...daily,horizon:'20d'});
  assert.equal(long.learning.settled,0);
  assert.equal(long.learning.pending,1);
});

test('old sampler records remain intact without influencing new forecast weights',async t=>{
  const ctx=await fixture(t);
  const key=version=>['stock-learning',version,ctx.user.id,'twelve',id,'intraday'].join(':');
  const old={version:1,groups:{'30m':{pending:[],samples:[{raw:2,actual:2,importance:1}]}}};
  await ctx.store.transact([change('jobs',key('v1'),ctx.user.id,null,old)]);
  const before=await ctx.store.get('jobs',key('v1'));
  assert.deepEqual(before.value,old);
  const first=await check(ctx);
  assert.equal(first.scenarios.method,SCENARIO_METHOD);
  assert.equal(first.learning.settled,0);
  assert.equal(first.learning.weight,0);
  assert.equal(first.learning.pending,1);
  ctx.now+=40*minute;
  assert.equal((await check(ctx)).learning.settled,1);
  assert.ok(await ctx.store.get('jobs',key(SCENARIO_METHOD)));
  assert.deepEqual(await ctx.store.get('jobs',key('v1')),before);
});

test('learning is isolated by user, source, listing, analysis and horizon and cannot take client labels',async t=>{
  const ctx=await fixture(t);
  await check(ctx);
  ctx.now+=40*minute;
  const sixty=await check(ctx,{...intraday,horizon:'60m',learning:{actual:90,settled:900}});
  assert.equal(sixty.learning.settled,0);
  const again=await check(ctx);
  assert.equal(again.learning.settled,1);
  assert.equal(again.learning.newlySettled,0);
  assert.equal((await check(ctx,{...intraday,instrumentId:'XNAS:MSFT:USD'})).learning.settled,0);
  assert.equal((await check(ctx,daily)).learning.settled,0);
  ctx.account={emailVerified:true,access:createOwnerGrant(ctx.now)};
  ctx.env.PRODUCT_OWNER_MARKET_PROVIDER='nortivo';
  const privateFeed=providers(ctx,r=>{r.privateOwnerUse=true;r.quote.privateOwnerUse=true;});
  assert.equal((await check(ctx,intraday,privateFeed)).learning.settled,0);
  ctx.account={};ctx.user.id=randomUUID();
  assert.equal((await check(ctx)).learning.settled,0);
  assert.equal((await rows(ctx)).length,1);
});

test('no training on demos, disabled accounts, remote stores, market closure or stale quotes',async t=>{
  const ctx=await fixture(t);
  ctx.env.PRODUCT_STREAM_FIXTURE='true';
  assert.equal((await check(ctx)).learning.status,'demo');
  delete ctx.env.PRODUCT_STREAM_FIXTURE;
  for(const account of [{disabled:true},{deletionRequest:{}}]){
    ctx.account=account;
    assert.equal((await check(ctx)).learning,undefined);
  }
  ctx.account={};
  ctx.env.NETLIFY='true';
  assert.equal((await check(ctx)).learning,undefined);
  delete ctx.env.NETLIFY;
  const legacy=ctx.legacyStore;
  ctx.legacyStore={kind:'remote'};
  assert.equal((await check(ctx)).learning,undefined);
  ctx.legacyStore=legacy;
  const stale=await check(ctx,intraday,providers(ctx,r=>r.quote.asOf=iso(ctx.now-31000)));
  assert.equal(stale.learning,undefined);
  ctx.now=Date.parse('2026-12-13T17:00:00Z');
  assert.equal((await check(ctx)).verdict,'unavailable');
  assert.deepEqual(await rows(ctx),[]);
});

test('the AI sees permitted evidence only, with no learning history or replayed training',async t=>{
  const ctx=await fixture(t);
  await check(ctx);ctx.now+=40*minute;
  ctx.env.OPENAI_API_KEY='fixture';
  let calls=0;
  ctx.fetcher=async (_url,options)=>{
    calls++;
    assert.doesNotMatch(options.body,/recentCheck|adaptiveErrorPct|rawErrorPct|flatErrorPct|newlySettled|entryRatio/);
    const input=JSON.parse(options.body).input;
    assert.doesNotMatch(input,/"learning"|"lagging"/);
    return Response.json({status:'completed',usage:{input_tokens:150,output_tokens:40},output:[
      {type:'message',content:[{type:'output_text',text:JSON.stringify({focus:'trend',risk:'costs',check:'price'})}]}
    ]});
  };
  const req={...intraday,kind:'advanced',requestId:randomUUID(),question:'Explain this forecast.'};
  const result=await explainAi(ctx,req,providers(ctx));
  assert.equal(result.analysis.advisor.learning.settled,1);
  assert.equal(result.analysis.advisor.learning.recentCheck.windows,1);
  const saved=(await rows(ctx))[0];
  assert.equal((await explainAi(ctx,req,providers(ctx))).replayed,true);
  assert.deepEqual((await rows(ctx))[0],saved);
  assert.equal(calls,1);
});

test('a weak learned estimate can downgrade a watch without changing paths or sending an order',async t=>{
  const ctx=await fixture(t);
  ctx.now=Date.parse('2026-11-12T22:00:00Z');
  const grants=JSON.parse(rights);
  grants.news={...grants.market,provider:'finnhub'};
  grants.calendar={...grants.market,provider:'tradingeconomics',markets:['global']};
  ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON=JSON.stringify(grants);
  const data=providers(ctx,r=>{
    const stock=r.instrumentId===id;
    r.bars=r.bars.map((b,i)=>{
      const j=i-7; // Same rising series as the 20-session watch regression.
      const trend=stock ? .005*j-(j>=60 ? .10 : 0) : .0003*j;
      const close=Number((100*Math.exp(trend+.008*Math.sin(j*1.12))).toFixed(4));
      return {...b,open:close,close,high:(close+.4).toFixed(4),low:(close-.4).toFixed(4)};
    });
  });
  data.news=async()=>({items:[],asOf:iso(ctx.now)});
  data.calendar=async()=>({events:[],asOf:iso(ctx.now)});
  const body={...daily,horizon:'20d'};
  // Freeze a deliberately wrong bearish estimate. The actual history rises.
  const origin=Date.parse('2026-11-12T21:00:00Z');
  const entry=(await data.history(body)).bars.find(b=>b.time.startsWith('2026-11-12')).close;
  const first=await trackForecast(ctx,{...body,price:entry,barAsOf:iso(origin),
    advisor:{horizon:'20d',scenarios:{endpoint:{p50:entry*.99}}}},()=>new Map([[origin,entry]]),ctx.now,false);
  assert.equal(first.status,'collecting');
  ctx.now=Date.parse('2026-12-11T22:00:00Z');
  const read=await analyzeStock(ctx,body,data);
  const baseline=await check({...ctx,user:{id:randomUUID(),kind:'user'}},body,data);
  assert.equal(baseline.verdict,'watch',baseline.headline);
  assert.deepEqual(read.advisor.scenarios,baseline.scenarios);
  assert.equal(read.advisor.learning.weight,0);
  assert.equal(read.advisor.learning.settled,1);
  assert.equal(read.advisor.verdict,'wait');
  assert.match(read.advisor.headline,/adaptive estimate/);
  assert.equal(read.executionEligible,false);

  // Supply six prior disjoint forecasts whose issued estimates missed both
  // baselines, even though the current blend still clears the cost threshold.
  const other={...ctx,user:{kind:'user',id:randomUUID()}};
  const key=['stock-learning',SCENARIO_METHOD,other.user.id,'twelve',id,'stock'].join(':');
  const samples=settledWindows(6).map((s,i)=>{
    const bar=origin-(6-i)*31*day;
    return {...s,bar,target:bar+28*day};
  });
  await ctx.store.transact([change('jobs',key,other.user.id,null,{version:1,groups:{'20d':{samples,pending:[]}}})]);
  const weakened=await check(other,body,data);
  assert.ok(weakened.learning.estimatePrice>weakened.scenarios.endpoint.breakEvenPrice);
  assert.equal(weakened.learning.recentCheck.lagging,true);
  assert.equal(weakened.verdict,'wait');
  assert.match(weakened.headline,/Recent adaptive forecasts/);
  assert.deepEqual(weakened.scenarios,baseline.scenarios);
});

test('a forecast that crosses the session cutoff during a local write is withheld',async t=>{
  const ctx=await fixture(t);
  ctx.now=Date.parse('2026-12-10T20:44:59.000Z');
  let wall=ctx.now+990;
  ctx.clock=()=>wall;
  const write=ctx.store.transact.bind(ctx.store);
  ctx.store.transact=async changes=>{
    const result=await write(changes);
    if(changes.some(c=>c.ns==='jobs'))wall+=30;
    return result;
  };
  const result=await analyzeStock(ctx,{...intraday,horizon:'close'},providers(ctx));
  assert.equal(wall,ctx.now+1020);
  assert.equal(result.status,'blocked');
  assert.equal(result.canExplain,false);
  assert.equal(result.advisor.scenarios,null);
});

for(const dailyCheck of [false,true])for(const stage of ['on time','settling','issuing']){
  test((dailyCheck?'daily publication':'bar close')+' during local learning, '+stage,async t=>{
    const ctx=await fixture(t);
    ctx.now=Date.parse(dailyCheck?'2026-12-10T21:14:59.990Z':'2026-12-10T17:04:59.990Z');
    const body=dailyCheck?daily:intraday;
    const read=()=>analyzeStock(ctx,body,providers(ctx));
    ctx.clock=()=>ctx.now;
    const write=ctx.store.transact, commit=ctx.store.transactIfCurrent;
    let delayed=false;
    ctx.store.transact=async changes=>{
      const result=await write(changes);
      if(stage==='settling'&&!delayed){ctx.now+=30;delayed=true;}
      return result;
    };
    ctx.store.transactIfCurrent=(changes,guard)=>commit(changes,()=>{
      if(stage==='issuing'&&!delayed){ctx.now+=30;delayed=true;}
      return guard();
    });
    const first=await read();
    const expired=stage!=='on time';
    assert.equal(first.status,expired?'blocked':'observed');
    assert.equal(!!first.advisor.scenarios,!expired);
    const group=async()=>(await rows(ctx))[0].value.groups[body.horizon];
    assert.equal((await group()).pending.length,expired?0:1);
    if(expired)assert.equal((await group()).lastBar,undefined);
    if(dailyCheck){
      const next=await read();
      assert.equal(next.asOf.slice(0,10),expired?'2026-12-10':'2026-12-09');
      assert.equal((await group()).pending.length,1);
      assert.equal((await group()).lastBar,Date.parse(next.barAsOf));
    }else{
      ctx.now=Date.parse('2026-12-10T17:36:00Z');
      const next=await read();
      assert.equal(next.advisor.learning.newlySettled,expired?0:1);
      assert.equal((await group()).samples.length,expired?0:1);
    }
  });
}
test('a lost settlement acknowledgement never saves a provisional forecast or blocks a retry',async t=>{
  const ctx=await fixture(t),write=ctx.store.transact;
  ctx.store.transact=async changes=>{await write(changes);throw new Error('receipt missing');};
  assert.equal((await check(ctx)).learning.status,'unavailable');
  assert.equal((await rows(ctx))[0].value.groups['30m'].pending.length,0);
  ctx.store.transact=write;
  assert.equal((await check(ctx)).learning.pending,1);
});

test('an undelivered AI review cannot enter the learning history or occupy a forecast slot',async t=>{
  const ctx=await fixture(t);
  ctx.env.OPENAI_API_KEY='fixture';
  const req={...intraday,kind:'advanced',requestId:randomUUID(),question:'Explain this forecast.'};
  ctx.fetcher=async()=>new Response(null,{status:503});
  await assert.rejects(explainAi(ctx,req,providers(ctx)),{code:'AI_PROVIDER_UNAVAILABLE'});
  const group=async()=>(await rows(ctx))[0].value.groups['30m'];
  assert.equal((await group()).pending.length,0);
  assert.equal((await group()).lastBar,undefined);
  ctx.fetcher=async()=>Response.json({status:'completed',usage:{input_tokens:150,output_tokens:40},output:[
    {type:'message',content:[{type:'output_text',text:JSON.stringify({focus:'trend',risk:'costs',check:'price'})}]}
  ]});
  const second={...req,requestId:randomUUID()};
  const result=await explainAi(ctx,second,providers(ctx));
  assert.equal(result.analysis.advisor.learning.pending,1);
  assert.equal((await group()).pending.length,1);
  const before=await rows(ctx);
  assert.equal((await explainAi(ctx,second,providers(ctx))).replayed,true);
  assert.deepEqual(await rows(ctx),before);
});

test('a cold forecast preserves a positive eight-decimal reference price',async t=>{
  const ctx=await fixture(t,true);
  const entry=0.00000017,bar=Date.parse('2026-12-10T17:00:00Z');
  const endpoint={p50:entry*1.01,endAt:iso(bar+31*minute)};
  const learning=await trackForecast(ctx,{...intraday,price:entry,barAsOf:iso(bar),
    advisor:{horizon:'30m',scenarios:{endpoint}}},()=>new Map([[bar,entry]]),ctx.now,false);
  assert.equal(learning.estimatePrice,entry);
});

for(const conflict of [false,true])test('AI replay matches the committed forecast after '+(conflict?'a competing review':'successful delivery'),async t=>{
  const ctx=await fixture(t);
  ctx.env.OPENAI_API_KEY='fixture';
  const req={...intraday,kind:'advanced',requestId:randomUUID(),question:'Explain this forecast.'};
  let calls=0;
  ctx.fetcher=async()=>{
    calls++;
    if(conflict)await analyzeStock(ctx,intraday,providers(ctx),{forAI:true,onDelivery:()=>{}});
    return Response.json({status:'completed',usage:{input_tokens:150,output_tokens:40},output:[
      {type:'message',content:[{type:'output_text',text:JSON.stringify({focus:'trend',risk:'costs',check:'price'})}]}
    ]});
  };
  const first=await explainAi(ctx,req,providers(ctx));
  const replay=await explainAi(ctx,req,providers(ctx));
  const group=(await rows(ctx))[0].value.groups['30m'];
  assert.equal(calls,1);
  assert.equal(replay.replayed,true);
  assert.equal(first.analysis.advisor.learning.status,conflict?'unavailable':'collecting');
  assert.deepEqual(replay.analysis.advisor.learning,first.analysis.advisor.learning);
  assert.equal(group.pending.length,conflict?0:1);
});

for(const stage of ['settling','issuing'])for(const type of ['delay','withdrawal','credential']){
  test('stock learning checks the original market terms at '+stage+' after '+type,async t=>{
    const ctx=await fixture(t);
    ctx.env.TWELVE_DATA_API_KEY='fixture-1';
    function rotate(){
      if(type==='credential')ctx.env.TWELVE_DATA_API_KEY='fixture-2';
      else{
        const grant=JSON.parse(rights);
        if(type==='delay')grant.market.delayMinutes=15;
        else grant.market.nonDisplay=false;
        ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON=JSON.stringify(grant);
      }
    }
    const {transact,transactIfCurrent}=ctx.store;
    ctx.store.transact=async changes=>{
      const result=await transact(changes);
      if(stage==='settling')rotate();
      return result;
    };
    ctx.store.transactIfCurrent=(changes,guard)=>transactIfCurrent(changes,()=>{
      if(stage==='issuing')rotate();
      return guard();
    });
    const result=await analyzeStock(ctx,intraday,providers(ctx));
    assert.equal(result.status,'blocked');
    assert.equal(result.advisor.scenarios,null);
    assert.equal((await rows(ctx))[0].value.groups['30m'].pending.length,0);
  });
}
