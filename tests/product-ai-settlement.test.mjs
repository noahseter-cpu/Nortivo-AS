import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocalStore} from '../netlify/terminal/store-local.mjs';
import {deriveEntitlements} from '../netlify/product/entitlements.mjs';
import {explainAi,getAiUsage} from '../netlify/product/ai.mjs';
import {normalizeQuote,instrument,CURRENT_QUOTE_MAX_AGE_MS} from '../netlify/product/providers-data.mjs';

const now=Date.parse('2026-12-11T17:00:10Z');
const body={kind:'basic',requestId:'local-explanation-001',question:'Explain the supplied quote.',instrumentId:'XNAS:AAPL:USD'};
async function scenario(t,{failHealth=false,conflicts=0,delay=0}={}){
 const db=await createLocalStore(':memory:');
 t.after(()=>db.close());
 const base=db.product;
 let time=now, calls=0, healthErrors=0, rejected=0;
 const store={...base,transact:async changes=>{
   if(failHealth&&changes.some(c=>c.ns==='provider_health')&&healthErrors===0){
     healthErrors++;
     throw Object.assign(new Error('fixture telemetry write failed'),{code:'STORAGE_UNAVAILABLE'});
   }
   if(changes.some(c=>c.ns==='ai_requests'&&c.value.state==='completed')&&rejected<conflicts){
     rejected++;
     return {status:'conflict'};
   }
   return base.transact(changes);
 }};
 const rights={provider:'twelve',nonDisplay:true,aiProcessing:true,externalDisplay:true,delayMinutes:0,markets:['US'],validUntil:'2099-01-01',documentRef:'test-only'};
 const ctx={user:{kind:'user',id:'00000000-0000-4000-8000-000000000099'},env:{OPENAI_API_KEY:'fixture',PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({market:rights})},
  entitlements:{tier:'pro'},requireFeature:async()=>{},store,now,clock:()=>time,fetcher:async()=>{
   time+=delay;
   calls++;
   const answer={text:'The quote is from the supplied source.',citations:['quote'],uncertainty:'Fixture only.'};
   return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(answer)}]}],usage:{input_tokens:37,output_tokens:15}});
 }};
 const quote=normalizeQuote({symbol:'AAPL',mic_code:'XNAS',currency:'USD',close:'100',timestamp:now/1000-14,is_market_open:true},instrument(body.instrumentId),{now,rights});
 assert.equal(quote.freshness,'current');
 const ask=()=>explainAi({...ctx,now:time},body,{quotes:async()=>({quote})}).catch(e=>{if(!e.code)throw e;return {code:e.code};});
 const first=await ask();
 const retry=await ask();
 if(!calls)t.diagnostic(JSON.stringify({first,retry}));
 const record=(await base.get('ai_requests',ctx.user.id+':'+body.requestId)).value;
 const health=(await base.get('provider_health','ai'))?.value;
 const data={calls,healthErrors,rejected,first:first.code||'ok',retry:retry.code||'ok',replayed:!!retry.replayed,
   record:record.state,tokens:record.chargedTokens,reachable:health?.reachable,age:time-Date.parse(quote.asOf),label:first.sources?.[0].freshness};
 t.diagnostic(JSON.stringify(data));
 assert.equal(calls,1);
 return data;
}
test('Control - completed AI response and same-ID replay',async t=>{
 const x=await scenario(t);assert.deepEqual([x.first,x.replayed,x.record,x.reachable,x.label],['ok',true,'completed',true,'current']);
});
test('Failure of one local health write must not make completed AI unavailable',async t=>{
 const x=await scenario(t,{failHealth:true});
 assert.deepEqual([x.first,x.record,x.reachable===false],['ok','completed',false]);
});
for(const conflicts of [9,10])test('Same-ID AI settlement retry after '+conflicts+' write conflicts',async t=>{
 const x=await scenario(t,{conflicts});
 assert.ok(x.first==='ok'||x.first==='AI_SETTLEMENT_PENDING');
 assert.notEqual(x.retry,'AI_REQUEST_FAILED','A promised same-ID settlement retry was already terminal');
 assert.equal(x.record,'completed');
});
test('Basic quote explanation source should not describe an expired quote as current on delivery',async t=>{
 const x=await scenario(t,{delay:3000});
 assert.ok(x.age<=CURRENT_QUOTE_MAX_AGE_MS||x.label!=='current');
});

async function interrupts(t){
  const db=await createLocalStore(':memory:');
  t.after(()=>db.close());
  const rights={provider:'twelve',nonDisplay:true,aiProcessing:true,externalDisplay:true,delayMinutes:0,markets:['US'],validUntil:'2099-01-01',documentRef:'test-only'};
  const env={OPENAI_API_KEY:'fixture',PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({market:rights})};
  const user={kind:'user',id:'00000000-0000-4000-8000-000000000098'};
  const base=db.product;
  const state={calls:0,time:now,quote:normalizeQuote({symbol:'AAPL',currency:'USD',mic_code:'XNAS',
    close:100,timestamp:now/1000-14,is_market_open:true},instrument(body.instrumentId),{now,rights})};
  const ctx={user,now,clock:()=>state.time,env,entitlements:{tier:'pro'},requireFeature:async()=>{},store:{...base},
    fetcher:async()=>{
      state.calls++;
      const answer={text:'Based on one supplied observation.',citations:['quote'],uncertainty:'Fixture only.'};
      return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(answer)}]}],usage:{input_tokens:37,output_tokens:15}});
    }};
  const ask=(request=body)=>explainAi({...ctx,now:state.time},request,{quotes:async()=>({quote:state.quote})});
  const record=async()=>(await base.get('ai_requests',user.id+':'+body.requestId))?.value;
  return {state,ask,ctx,base,record};
}

test('overlapping same-ID retries settle a saved answer exactly once after a lost commit reply',async t=>{
  const {state,ask,ctx,base,record}=await interrupts(t);
  let block=true,loseReceipt=true;
  ctx.store.transact=async changes=>{
    const final=changes.some(c=>c.ns==='ai_requests'&&c.value.state==='completed');
    if(final&&block)return {status:'conflict'};
    const result=await base.transact(changes);
    if(final&&loseReceipt&&result.status==='applied'){
      loseReceipt=false;
      throw new Error('reply interrupted after commit');
    }
    return result;
  };
  await assert.rejects(ask(),{code:'AI_SETTLEMENT_PENDING'});
  assert.equal((await record()).state,'settling');
  await assert.rejects(ask({...body,question:'A different request'}),{code:'IDEMPOTENCY_CONFLICT'});
  block=false;
  const results=await Promise.allSettled([ask(),ask(),ask()]);
  assert.ok(results.some(r=>r.status==='fulfilled'));
  for(const r of results){
    if(r.status==='rejected')assert.equal(r.reason.code,'AI_SETTLEMENT_PENDING');
    else assert.equal(r.value.replayed,true);
  }
  const answer=await ask();
  assert.equal(state.calls,1);assert.equal(loseReceipt,false);
  assert.equal(answer.usage.remainingRequests,199);
  assert.equal(answer.usage.remainingTokens,2200000-52);
  assert.equal((await record()).state,'completed');
  assert.equal((await record()).outcome,undefined);
});

test('quote freshness ages on replay without rewriting the saved observation',async t=>{
  const {state,ask,record}=await interrupts(t);
  const first=await ask();
  state.time+=1000;
  assert.equal((await ask()).sources[0].freshness,'current');
  state.time++;
  const reply=await ask();
  assert.equal(reply.sources[0].freshness,'stale');
  assert.equal(reply.sources[0].asOf,first.sources[0].asOf);
  assert.equal((await record()).result.sources[0].freshness,'current');
  assert.equal(state.calls,1);
});

test('a different instrument cannot be used as evidence for the requested stock',async t=>{
  const {state,ask,record}=await interrupts(t);
  state.quote={...state.quote,instrumentId:'XNAS:MSFT:USD',symbol:'MSFT'};
  await assert.rejects(ask(),{code:'PROVIDER_INVALID_DATA'});
  assert.equal(state.calls,0);assert.equal(await record(),undefined);
});

test('loss of market processing rights during reservation refunds the unsent AI request',async t=>{
  const {state,ask,ctx,base,record}=await interrupts(t);
  ctx.store.transact=async changes=>{
    const result=await base.transact(changes);
    if(changes.some(c=>c.ns==='ai_requests'&&c.value.state==='reserved'))ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON='{}';
    return result;
  };
  await assert.rejects(ask(),{code:'AI_DATA_PERMISSION_REQUIRED'});
  assert.equal(state.calls,0);
  assert.equal((await record()).chargedTokens,0);
  assert.equal((await base.get('provider_meter','openai:daily')).value.reservedTokens,0);
  assert.equal((await base.get('ai_usage',ctx.user.id+':2026-12')).value.requests,0);
});

test('retry can settle an already saved answer while the model is offline',async t=>{
  const {ctx,state,ask,base}=await interrupts(t);
  let blocked=true;
  ctx.store.transact=async changes=>blocked&&changes.some(c=>c.ns==='ai_requests'&&c.value.state==='completed')
    ?{status:'conflict'}:base.transact(changes);
  await assert.rejects(ask(),{code:'AI_SETTLEMENT_PENDING'});
  blocked=false;
  delete ctx.env.OPENAI_API_KEY;
  const retry=await ask();
  assert.equal(retry.replayed,true);
  assert.equal(retry.usage.remainingTokens,2199948);
  assert.equal(state.calls,1);
  await assert.rejects(ask({...body,requestId:'new-request-when-offline'}),{code:'AI_NOT_CONFIGURED'});
});

for(const interrupted of [false,true]){
  test((interrupted?'one transient read failure after success must not strand a receipt':'a transient staging write error recovers'),async t=>{
    const {state,ask,ctx,base,record}=await interrupts(t);
    let fired=false;
    function fault(){
      fired=true;
      throw Object.assign(new Error('Temporary storage fault'),{code:'STORAGE_UNAVAILABLE',status:503});
    }
    ctx.store.get=async(ns,key)=>{
      if(interrupted&&state.calls===1&&ns==='ai_requests'&&!fired)fault();
      return base.get(ns,key);
    };
    ctx.store.transact=async changes=>{
      if(!interrupted&&state.calls===1&&!fired&&changes.some(c=>c.ns==='ai_requests'))fault();
      return base.transact(changes);
    };
    const result=await ask();
    assert.equal(result.generated,true);
    assert.ok(fired);
    const retry=await ask(), r=await record();
    t.diagnostic(JSON.stringify({first:result.generated||result,replay:retry.replayed||retry,state:r.state,tokens:r.chargedTokens??r.reservedTokens,calls:state.calls}));
    assert.equal(state.calls,1);
    assert.equal(r.state,'completed');
    assert.equal(retry.replayed,true);
    assert.equal(r.chargedTokens,52);
  });
  test((interrupted?'AI input labels should age when reservation is delayed':'AI input labels agree with time at dispatch'),async t=>{
    const {state,ask,ctx,base}=await interrupts(t);
    let seen;
    ctx.store.transact=async changes=>{
      const commit=await base.transact(changes);
      if(changes.some(c=>c.ns==='ai_requests'&&c.value.state==='reserved'))state.time+=interrupted?2000:100;
      return commit;
    };
    const upstream=ctx.fetcher;
    ctx.fetcher=async(url,init)=>{
      const {facts,sources}=JSON.parse(JSON.parse(init.body).input).evidence;
      const q=facts.find(f=>f.type==='provider_quote');
      seen={age:state.time-Date.parse(q.asOf),fact:q.freshness,source:sources.find(s=>s.id==='quote').freshness,eligible:q.executionEligible};
      return upstream(url,init);
    };
    const res=await ask();
    assert.equal(res.sources[0].freshness,interrupted?'stale':'current');
    assert.equal(state.quote.freshness,'current');
    assert.ok(seen);
    t.diagnostic(JSON.stringify({...seen,response:res.sources[0].freshness}));
    if(seen.age>CURRENT_QUOTE_MAX_AGE_MS){
      assert.notEqual(seen.fact,'current');
      assert.notEqual(seen.source,'current');
      assert.notEqual(seen.eligible,true);
    } else assert.equal(seen.fact,'current');
  });
  test((interrupted?'quota display at delivery must roll over with the month':'delivery and replay agree in the same month'),async t=>{
    const {state,ask,ctx,base,record}=await interrupts(t);
    state.time=Date.parse('2026-12-31T23:59:59.900Z');
    const asOf=new Date(state.time).toISOString();
    state.quote={...state.quote,asOf,receivedAt:asOf};
    const upstream=ctx.fetcher;
    ctx.fetcher=async(...args)=>{state.time+=interrupted?150:50;return upstream(...args)};
    const first=await ask();
    const second=await ask();
    assert.equal(state.calls,1);
    const key=(await record()).usageKey;
    assert.equal((await base.get('ai_usage',key)).value.tokens,52);
    t.diagnostic(JSON.stringify({delivered:new Date(state.time).toISOString(),period:first.usage.period,requests:first.usage.remainingRequests,reset:first.usage.resetAt,replay:second.usage.period,afterReplay:second.usage.remainingRequests}));
    assert.equal(first.usage.period,new Date(state.time).toISOString().slice(0,7));
    assert.deepEqual(first.usage,second.usage);
  });
}

test('a rollover while reading usage cannot return an expired reset time',async t=>{
  const {state,ctx,base}=await interrupts(t);
  state.time=Date.parse('2026-12-31T23:59:59.999Z');
  const periods=[];
  ctx.store.get=async (ns,key)=>{
    periods.push(key.slice(-7));
    state.time++;
    return base.get(ns,key);
  };
  const quota=await getAiUsage(ctx);
  assert.deepEqual(periods,['2026-12','2027-01']);
  assert.equal(quota.period,'2027-01');
  assert.ok(quota.resetAt>state.time);
});
test('an abandoned request reports uncertainty without spending a second time',async t=>{
  const {state,ask,ctx,base,record}=await interrupts(t);
  ctx.store.transact=async changes=>changes.some(c=>c.ns==='ai_requests'&&c.value.state==='settling')
    ?{status:'conflict'}:base.transact(changes);
  await assert.rejects(ask(),{code:'AI_STORAGE_UNAVAILABLE'});
  await assert.rejects(ask(),{code:'AI_PENDING'});
  state.time+=180000;
  await assert.rejects(ask(),{code:'AI_REQUEST_UNCONFIRMED'});
  assert.equal(state.calls,1);
  assert.equal((await record()).state,'reserved');
});

test('actual explanation records a non-plaintext AI configuration fingerprint',async t=>{
  const {ask,base}=await interrupts(t);
  await ask();
  const row=(await base.get('provider_health','ai')).value;
  assert.match(row.dataScope,/^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(row).includes('fixture'),false);
});

test('an AI response completed during key rotation cannot certify the replacement',async t=>{
  const {ask,ctx,base}=await interrupts(t);
  const original=ctx.fetcher;
  ctx.fetcher=async()=>{ctx.env.OPENAI_API_KEY='rotated';return original();};
  await ask();
  assert.notEqual((await base.get('provider_health','ai'))?.value.reachable,true);
});

for (const pause of ['receipt read','meter read','reservation conflict','after commit']) {
  test('AI reservations crossing midnight during '+pause+' use the correct allowance',async t=>{
    const {state,ctx,ask,base,record}=await interrupts(t);
    const before=Date.parse('2026-12-31T23:59:59.900Z');
    state.time=before;
    const asOf=new Date(before).toISOString();
    state.quote={...state.quote,asOf,receivedAt:asOf};
    ctx.env.PRODUCT_AI_DAILY_PROVIDER_TOKEN_LIMIT='5000';
    ctx.store.get=async (ns,key)=>{
      const row=await base.get(ns,key);
      if((ns==='ai_requests'&&pause==='receipt read')||(ns==='provider_meter'&&pause==='meter read'))
        state.time=before+200;
      return row;
    };
    ctx.store.transact=async changes=>{
      if(state.time===before&&changes.some(c=>c.ns==='ai_requests'&&c.value.state==='reserved')){
        if(pause==='reservation conflict'){state.time+=200;return {status:'conflict'};}
        if(pause==='after commit'){
          const commit=await base.transact(changes);
          state.time+=200;
          return commit;
        }
      }
      return base.transact(changes);
    };
    let request=body;
    if(pause==='after commit'){
      await assert.rejects(ask(),{code:'AI_WINDOW_CHANGED'});
      assert.equal(state.calls,0);
      const key=(await record()).usageKey;
      assert.equal((await base.get('ai_usage',key)).value.requests,0);
      assert.equal((await base.get('provider_meter','openai:daily')).value.reservedTokens,0);
      request={...body,requestId:'fresh-window-retry'};
    }
    const answer=await ask(request);
    assert.equal(answer.usage.period,'2027-01');
    assert.equal(answer.usage.remainingRequests,199);
    const meter=(await base.get('provider_meter','openai:daily')).value;
    assert.equal(meter.day,'2027-01-01');
    assert.ok(meter.reservedTokens>2500);
    await assert.rejects(ask({...body,requestId:'second-request'}),{code:'AI_PROVIDER_BUDGET'});
    assert.equal(state.calls,1);
  });
}

for(const nextTier of ['portfolio','none','pro']){
  test('AI rechecks the plan when a paid period ends during reservation, next tier '+nextTier,async t=>{
    const {state,ctx,base,ask,record}=await interrupts(t);
    const end=state.time+10;
    const current={tier:'pro',paidFrom:end-86400000,paidUntil:end};
    ctx.account={emailVerified:true,billing:nextTier==='none'?current:{
      tier:nextTier,paidFrom:end,paidUntil:end+86400000,priorPaidPeriods:[current],
    }};
    ctx.entitlements=deriveEntitlements(ctx.account,state.time);
    ctx.store.transact=async changes=>{
      const result=await base.transact(changes);
      if(changes.some(c=>c.ns==='ai_requests'&&c.value.state==='reserved'))state.time=end;
      return result;
    };
    if(nextTier==='pro')await ask();
    else await assert.rejects(ask(),{code:'AI_PLAN_CHANGED'});
    assert.equal(state.calls,nextTier==='pro'?1:0);
    const usage=await getAiUsage(ctx,ctx.entitlements.tier);
    assert.equal(usage.requestLimit,{pro:200,portfolio:30,none:0}[nextTier]);
    assert.equal((await record()).chargedTokens,nextTier==='pro'?52:0);
  });
}

for(const phase of ['dispatch','delivery','replay']){
  test('basic AI quote loses its current label across the closing bell during '+phase,async t=>{
    const {state,ctx,base,ask}=await interrupts(t);
    const close=Date.parse('2026-12-11T21:00:00Z');
    state.time=close-100;
    const observed=new Date(close-1000).toISOString();
    state.quote={...state.quote,asOf:observed,receivedAt:observed};
    ctx.store.transact=async changes=>{
      const commit=await base.transact(changes);
      if(phase==='dispatch'&&changes.some(c=>c.ns==='ai_requests'&&c.value.state==='reserved'))state.time=close;
      return commit;
    };
    const upstream=ctx.fetcher;
    let quote;
    ctx.fetcher=async(url,options)=>{
      quote=JSON.parse(JSON.parse(options.body).input).evidence.facts.find(f=>f.type==='provider_quote');
      if(phase==='delivery')state.time=close;
      return upstream(url,options);
    };
    let answer=await ask();
    if(phase==='replay'){
      assert.equal(answer.sources[0].freshness,'current');
      state.time=close;
      answer=await ask();
    }
    assert.equal(state.calls,1);
    assert.equal(state.quote.freshness,'current');
    if(phase==='dispatch'){
      assert.notEqual(quote.freshness,'current');
      assert.equal(quote.executionEligible,false);
      assert.equal(quote.marketOpen,false);
    }
    assert.notEqual(answer.sources[0].freshness,'current');
    assert.equal(answer.sources[0].asOf,observed);
  });
}

for(const freshness of ['market_closed','delayed']){
  test('a saved '+freshness+' AI quote cannot carry its label into another session',async t=>{
    const {state,ask}=await interrupts(t);
    const closed=freshness==='market_closed';
    state.time=Date.parse(closed?'2026-12-11T21:01:00Z':'2026-12-11T17:00:00Z');
    const asOf=new Date(state.time-(closed?60000:900000)).toISOString();
    state.quote={...state.quote,asOf,receivedAt:new Date(state.time).toISOString(),freshness,
      delayMinutes:closed?0:15,executionEligible:false,marketOpen:!closed};
    assert.equal((await ask()).sources[0].freshness,freshness);
    state.time=Date.parse('2026-12-14T17:00:00Z');
    const replay=await ask();
    assert.equal(replay.sources[0].freshness,'stale');
    assert.equal(replay.sources[0].asOf,asOf);
    assert.equal(state.calls,1);
  });
}

for(const phase of ['delivery','replay','configuration only'])test('strategy explanations respect signal permission at '+phase,async t=>{
  const {ctx,state,ask,base}=await interrupts(t);
  const ownerId=ctx.user.id;
  await base.transact([{ns:'strategies',ownerId,key:ownerId+':demo',expectedVersion:null,
    value:{kind:'daily_sma_crossover',version:1,instrumentId:body.instrumentId,lastSignal:'buy',updatedAt:now}}]);
  const request={requestId:body.requestId,kind:'advanced',question:'Explain this strategy.',strategyId:'demo'};
  const revoke=()=>{ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON='{}';};
  if(phase==='configuration only')revoke();
  ctx.fetcher=async(_url,options)=>{
    state.calls++;
    const strategy=JSON.parse(JSON.parse(options.body).input).evidence.facts[0];
    assert.equal(strategy.lastSignal,phase==='configuration only'?undefined:'buy');
    if(phase==='delivery')revoke();
    const answer={text:'Explanation.',citations:['strategy'],uncertainty:'Fixture.'};
    return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(answer)}]}],
      usage:{input_tokens:37,output_tokens:15}});
  };
  if(phase==='configuration only'){
    await ask(request);
    assert.equal((await ask(request)).replayed,true);
  }else{
    if(phase==='replay'){await ask(request);revoke();}
    await assert.rejects(ask(request),{code:'AI_DATA_PERMISSION_REQUIRED'});
  }
  assert.equal(state.calls,1);
});

for(const phase of ['dispatch','delivery','replay'])test('article excerpt approval is rechecked at '+phase,async t=>{
  const {ctx,base,state,record}=await interrupts(t);
  const news={...JSON.parse(ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON).market,provider:'finnhub'};
  Object.assign(ctx.env,{PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({news}),FINNHUB_API_KEY:'fixture-news',
    PRODUCT_NEWS_EXCERPTS_APPROVED:'true'});
  const request={requestId:body.requestId,question:'Explain the article.',newsId:'article-1'};
  const providers={news:async()=>({items:[{id:request.newsId,title:'Issuer update',summary:'Licensed text'}]})};
  const revoke=()=>{ctx.env.PRODUCT_NEWS_EXCERPTS_APPROVED='false';};
  ctx.store.transact=async changes=>{
    const result=await base.transact(changes);
    if(phase==='dispatch'&&changes.some(c=>c.ns==='ai_requests'&&c.value.state==='reserved'))revoke();
    return result;
  };
  ctx.fetcher=async(_url,options)=>{
    state.calls++;
    assert.match(JSON.parse(options.body).input,/Licensed text/);
    if(phase==='delivery')revoke();
    const answer={text:'Issuer update.',citations:['news'],uncertainty:'Fixture.'};
    return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(answer)}]}],
      usage:{input_tokens:37,output_tokens:15}});
  };
  const run=()=>explainAi(ctx,request,providers);
  if(phase==='replay'){await run();revoke();}
  await assert.rejects(run(),{code:'AI_DATA_PERMISSION_REQUIRED'});
  assert.equal(state.calls,phase==='dispatch'?0:1);
  assert.equal((await record()).chargedTokens,phase==='dispatch'?0:52);
});
