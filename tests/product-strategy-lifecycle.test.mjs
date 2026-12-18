import test from 'node:test';
import assert from 'node:assert/strict';
import {brokerControl} from '../netlify/product/broker.mjs';
import {createLocalStore} from '../netlify/terminal/store-local.mjs';
import {handleStrategy} from '../netlify/product/execution-strategy.mjs';
import {processOrder,acquireAccountLease} from '../netlify/product/execution.mjs';

const USER='11111111-1111-4111-8111-111111111111',OTHER='22222222-2222-4222-8222-222222222222';
const now=Date.now();
const input={name:'Daily test',instrumentId:'XNAS:AAPL:USD',fast:20,slow:50,quantity:'1',connectionId:'',mode:'paper',enabled:false};
async function fixture(t){const legacy=await createLocalStore(':memory:');t.after(()=>legacy.close());return {store:legacy.product,user:{id:USER},now,env:{},requireFeature:async()=>{},fetcher:async()=>{throw Error('No network expected');}};}
async function put(ctx,ns,key,value,owner=USER){const row=await ctx.store.get(ns,key);await ctx.store.transact([{ns,key,ownerId:owner,expectedVersion:row?.version??null,value}]);}

test('strategy reads survive expiry and remain owner-isolated; new changes still require Pro',async t=>{
 const ctx=await fixture(t);
 const created=await handleStrategy(ctx,'product-strategy',{requestId:'create-strategy-fixture',strategy:input});
 await put(ctx,'strategies',`${OTHER}:private`,{name:'Other private strategy'},OTHER);
 ctx.requireFeature=async()=>{throw Object.assign(new Error('Expired'),{code:'UPGRADE_REQUIRED',status:403});};
 const result=await handleStrategy(ctx,'product-strategy',null);
 assert.equal(result.strategies.length,1);assert.equal(result.strategies[0].id,created.strategy.id);
 await assert.rejects(handleStrategy(ctx,'product-strategy',{requestId:'new-expired-strategy',strategy:input}),e=>e.code==='UPGRADE_REQUIRED');
});

test('lost-response retries and concurrent tabs create exactly one strategy version',async t=>{
 const ctx=await fixture(t),body={requestId:'same-strategy-request',strategy:input};
 const results=await Promise.all(Array.from({length:6},()=>handleStrategy(ctx,'product-strategy',body)));
 assert.equal(new Set(results.map(r=>r.strategy.id)).size,1);assert.ok(results.every(r=>r.strategy.version===1));
 assert.equal((await ctx.store.list('strategies',{ownerId:USER})).length,1);
 await assert.rejects(handleStrategy(ctx,'product-strategy',{...body,strategy:{...input,fast:10}}),e=>e.code==='IDEMPOTENCY_CONFLICT');
});

test('moving a strategy atomically stops its previous connection and blocks queued old-version entry',async t=>{
 const ctx=await fixture(t),id='33333333-3333-4333-8333-333333333333';
 await put(ctx,'strategies',`${USER}:${id}`,{...input,id,version:1,connectionId:'connection-a',enabled:true});
 await put(ctx,'broker_connections',`${USER}:connection-a`,{id:'connection-a',mode:'paper',status:'connected',strategyId:id,strategyVersion:1,automationEnabled:true});
 await put(ctx,'broker_connections',`${USER}:connection-b`,{id:'connection-b',mode:'paper',status:'connected',automationEnabled:false});
 const updated=await handleStrategy(ctx,'product-strategy',{requestId:'move-strategy-fixture',strategyId:id,strategy:{...input,connectionId:'connection-b',enabled:true}});
 assert.equal(updated.strategy.version,2);
 assert.equal((await ctx.store.get('broker_connections',`${USER}:connection-a`)).value.automationEnabled,false);
 await put(ctx,'order_intents',`${USER}:old-queued-entry`,{id:'old-queued-entry',connectionId:'connection-a',mode:'paper',status:'pending',automated:true,strategyVersion:1,expiresAt:now+60000});
 const row=await ctx.store.get('order_intents',`${USER}:old-queued-entry`),lease=await acquireAccountLease(ctx.store,USER,'test-worker',now);
 const outcome=await processOrder(ctx,row,lease,{});
 assert.equal(outcome.status,'rejected');assert.equal(outcome.errorCode,'AUTOMATION_STOPPED');
});

async function approvalFixture(t,mode='paper'){
 const ctx=await fixture(t),connectionId='connection-a',key=`${USER}:${connectionId}`;
 ctx.requireStepUp=async()=>{};
 await put(ctx,'broker_connections',key,{id:connectionId,mode,status:'connected',automationEnabled:false});
 const {strategy}=await handleStrategy(ctx,'product-strategy',{requestId:'strategy-review-v1',strategy:{...input,connectionId,enabled:true,mode}});
 const risk={maxOrderNotional:'100',maxPositionNotional:'500',maxDailyLoss:'10',maxOrdersPerDay:4};
 const body={requestId:'approve-automation',connectionId,strategyId:strategy.id,strategyVersion:strategy.version,automationEnabled:true,risk};
 const connection=async()=>(await ctx.store.get('broker_connections',key)).value;
 const edit=()=>handleStrategy(ctx,'product-strategy',{requestId:'strategy-review-v2',strategyId:strategy.id,strategy:{...strategy,fast:9}});
 return {ctx,key,body,connection,edit};
}

test('automation requires an explicit, current positive integer strategy version',async t=>{
 const {ctx,body,connection,edit}=await approvalFixture(t),before=await connection();
 for(const strategyVersion of [undefined,null,'1',0,-1,1.1]){
  await assert.rejects(brokerControl(ctx,'product-broker-consent',{...body,strategyVersion}),{code:'STRATEGY_VERSION_REQUIRED',status:400});
 }
 const {strategy}=await edit();
 await assert.rejects(brokerControl(ctx,'product-broker-consent',body),{code:'STRATEGY_VERSION_CHANGED',status:409});
 assert.deepEqual(await connection(),before);
 await brokerControl(ctx,'product-broker-consent',{...body,strategyVersion:strategy.version});
 const approved=await connection();
 assert.equal(approved.automationEnabled,true);
 assert.equal(approved.strategyVersion,2);
 assert.equal(approved.strategyId,strategy.id);
 assert.deepEqual((await ctx.store.get('strategies',`${USER}:${strategy.id}`)).value,strategy);
});

for(const conflict of ['strategy edit','broker disconnect'])test(`concurrent ${conflict} during consent cannot approve automation`,async t=>{
 const {ctx,body,connection,edit}=await approvalFixture(t);
 const racing={...ctx,store:{...ctx.store,async transact(changes){
  if(conflict==='strategy edit')await edit();
  else await brokerControl(ctx,'product-broker-disconnect',{requestId:'disconnect-before-consent',connectionId:body.connectionId});
  return ctx.store.transact(changes);
 }}};
 await assert.rejects(brokerControl(racing,'product-broker-consent',body),{code:'CONSENT_CONFLICT',status:409});
 const after=await connection();
 assert.equal(after.automationEnabled,false);
 assert.equal(after.consent,undefined);
 if(conflict==='broker disconnect')assert.equal(after.status,'disconnected');
 else assert.equal((await ctx.store.get('strategies',`${USER}:${body.strategyId}`)).value.version,2);
});

test('manual paper limits require no strategy and live approval still requires separate confirmation',async t=>{
 const {ctx,body,connection}=await approvalFixture(t);
 const manual={requestId:'manual-limits',connectionId:body.connectionId,risk:body.risk,automationEnabled:false};
 await brokerControl(ctx,'product-broker-consent',manual);
 assert.deepEqual((await connection()).risk,manual.risk);
 assert.equal((await connection()).automationEnabled,false);
 const live=await approvalFixture(t,'live');
 for(const request of [manual,live.body])await assert.rejects(brokerControl(live.ctx,'product-broker-consent',request),{code:'LIVE_CONSENT_REQUIRED'});
 assert.equal((await live.connection()).consent,undefined);
});

test('concurrent retries share one receipt and neither a late duplicate nor a stale form can undo Stop',async t=>{
 const {ctx,body,connection}=await approvalFixture(t);
 const request={...body,expectedAutomationRevision:0};
 const approve=command=>brokerControl(ctx,'product-broker-consent',command);
 const results=await Promise.all([approve(request),approve(request)]);
 assert.equal(results.filter(r=>r.replayed).length,1);
 assert.equal((await connection()).automationRevision,1);
 await brokerControl(ctx,'product-broker-stop',{requestId:'stop-current',connectionId:body.connectionId});
 const stopped=await connection();
 const retry=await approve(request);
 assert.equal(retry.replayed,true);
 assert.equal(retry.connection.automationEnabled,false);
 assert.equal(retry.connection.automationRevision,2);
 await assert.rejects(approve({...request,requestId:'other-stale-form'}),{code:'CONSENT_CONFLICT'});
 await assert.rejects(approve({...request,risk:{...body.risk,maxDailyLoss:'11'}}),{code:'IDEMPOTENCY_CONFLICT'});
 assert.deepEqual(await connection(),stopped);
 const fresh=await approve({...request,requestId:'fresh-approval',expectedAutomationRevision:2});
 assert.equal(fresh.connection.automationEnabled,true);
 assert.equal(fresh.connection.automationRevision,3);
 await approve(request);
 assert.equal((await connection()).automationRevision,3);
});

test('strategy save normalizes accepted whole share sizes for order dispatch',async t=>{
  const ctx=await fixture(t);
  const result=await handleStrategy(ctx,'product-strategy',{requestId:'leading-size',strategy:{...input,quantity:'00001'}});
  assert.equal(result.strategy.quantity,'1');
});
