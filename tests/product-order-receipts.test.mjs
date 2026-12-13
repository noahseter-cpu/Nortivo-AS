import test from 'node:test';
// No environment configuration or filesystem database. Each check starts an isolated paper account.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createProductLocalStore } from '../netlify/product/store-local.mjs';
import crypto from 'node:crypto';
import { approvalBytes } from '../netlify/product/broker-release.mjs';
import { updateRecord, SYSTEM_OWNER } from '../netlify/product/providers-core.mjs';
import { brokerControl, encryptBrokerToken } from '../netlify/product/broker.mjs';
import { acquireAccountLease, releaseAccountLease, applyBrokerOrder, cancelOrder, enqueueOrder, processOrder } from '../netlify/product/execution.mjs';
import { runAccountTick, createDurableWorker } from '../netlify/product/worker.mjs';

const ownerId = '11111111-1111-4111-8111-111111111111';
const prefix = ownerId + ':';
const connectionId = 'paper-fixture';
const instrumentId = 'XNAS:AAPL:USD';
const monday = Date.parse('2026-12-07T15:00:00Z');
const strategy = { id: 'first', version: 1, connectionId, mode: 'paper', instrumentId,
  quantity: '1', fast: 2, slow: 3, enabled: true };
const risk = { maxOrderNotional: '1000', maxPositionNotional: '5000', maxDailyLoss: '500', maxOrdersPerDay: 10 };
const order = { requestId: 'order-fixture', connectionId, instrumentId, side: 'buy', quantity: '1',
  type: 'market', timeInForce: 'day', confirmed: true };
const cancel = { requestId: 'cancel-fixture', intentId: order.requestId };
const stop = { requestId: 'stop-fixture', connectionId };
const barsFor = side => (side === 'sell' ? [12, 13, 14, 10] : [12, 11, 10, 15]).map((close, i) => ({
  time: '2026-12-0' + (i+1) + 'T05:00:00.000Z', close: String(close)
}));

async function fixture(db) {
  const store = createProductLocalStore(db, run => run());
  const put = (ns, key, value) => updateRecord(store, ns, key, ownerId, () => value);
  const env = { PRODUCT_BROKER_TOKEN_KEY: Buffer.alloc(32, 3).toString('base64') };
  const connection = { id: connectionId, ownerId, accountId: 'account-fixture', mode: 'paper',
    status: 'connected', risk, automationEnabled: true, strategyId: strategy.id, strategyVersion: 1,
    token: encryptBrokerToken({ accessToken: 'unused-fixture' }, ownerId, connectionId, env, 'paper') };
  await put('accounts', ownerId, { emailVerified: true, billing: { tier: 'pro', paidUntil: monday + 86400000 } });
  await put('broker_connections', prefix + connectionId, connection);
  await put('strategies', prefix + strategy.id, strategy);

  const f = { now: monday, isOpen: true, positions: [], posts: [], bars: barsFor('buy'),
    store, put, connection, unexpected: false };
  const clock = () => f.now;
  const iso = () => new Date(f.now).toISOString();
  const fetcher = async (url, options) => {
    const path = url.split('/v2/')[1];
    if (options.method === 'POST' && path === 'orders') {
      f.posts.push(f.now);
      f.latest = { ...JSON.parse(options.body), id: 'fixture-accepted', status: 'accepted',
        updated_at: iso(), filled_qty: '0' };
      return Response.json(f.postResponse?.(f.latest) ?? f.latest);
    }
    if (options.method === 'DELETE' && path.startsWith('orders/')) {
      (f.deleted ??= []).push(path);
      await f.beforeDeleteAck?.();
      return new Response(null, { status: 204 });
    }
    if (path === 'account') return Response.json({ id: connection.accountId, currency: 'USD', status: 'ACTIVE',
      buying_power: '10000', equity: '10000', last_equity: '10000', cash: '10000', ...f.balances });
    if (path === 'positions') {
      (f.snapshots ??= []).push(structuredClone(f.positions));
      return Response.json(f.positions);
    }
    if (path.startsWith('orders?')) return Response.json(f.openOrders ?? []);
    if (path.startsWith('orders:by_client_order_id')) return Response.json(f.latest);
    if (path.startsWith('orders/') && options.method==='GET') {
      const result=f.successors?.[path.slice(7)];
      return result?Response.json(result):new Response(null,{status:404});
    }
    if (path === 'clock') {
      const original = { is_open: f.isOpen, timestamp: iso() };
      f.now += f.reviewDelay || 0;
      return Response.json(original);
    }
    if (path === 'assets/AAPL') return Response.json({ tradable: true, status: 'active', class: 'us_equity',
      symbol: 'AAPL', exchange: 'NASDAQ' });
    f.unexpected = true;
    throw new Error('Unexpected mock route');
  };
  const providers = f.providers = {
    history: async () => { await f.duringHistory?.(); return { bars: f.bars }; },
    quotes: async () => ({ quote: { instrumentId, price: '100', freshness: 'current', executionEligible: true, asOf: iso() } })
  };
  f.ctx = () => ({ store, env, fetcher, user: { id: ownerId }, now: clock(), clock,
    requireStepUp: async () => {}, requireFeature: async () => f.requireFeature?.() });
  f.tick = () => runAccountTick({ store, env, fetcher, providers, ownerId, clock });
  f.row = () => store.get('order_intents', prefix + order.requestId);
  f.dispatch = async () => {
    const lease = await acquireAccountLease(store, ownerId, 'fixture-worker', clock());
    try { return await processOrder(f.ctx(), await f.row(), lease, providers); }
    finally { await releaseAccountLease(store, ownerId, lease, clock()); }
  };
  return f;
}

function check(label, run) {
  test(label, async t => {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    const f = await fixture(db);
    await run(f,t);
    assert.equal(f.unexpected, false, 'Unexpected broker route');
  });
}
const halt=f=>brokerControl(f.ctx(),'product-broker-stop',stop);
const read=async(f,key)=>(await f.store.get('order_intents',prefix+key)).value;
const advance=(f,ms=1000)=>{f.now+=ms;return new Date(f.now).toISOString()};

// The broker has replaced sale A with B. The order lookup knows about B before
// the open-orders snapshot catches up. Both reads still show the original share.
for(const listed of [true,false])check('Replacement still reserves the share, visible='+listed,async(f,t)=>{
  await halt(f);
  f.positions=[{symbol:'AAPL',qty:'1'}];
  const sale={...order,side:'sell',reduceOnly:true};
  await enqueueOrder(f.ctx(),sale);
  assert.equal((await f.dispatch()).status,'accepted');
  const prior=f.latest;
  const successor={...prior,id:'replacement-123',client_order_id:'broker-new-123',replaces:prior.id};
  f.latest={...prior,status:'replaced',updated_at:advance(f),replaced_by:successor.id};
  f.openOrders=listed?[successor]:[];
  const next={...sale,requestId:'replacement-test'};
  await enqueueOrder(f.ctx(),next);
  await f.tick();
  const a=await read(f,order.requestId),b=await read(f,next.requestId);
  t.diagnostic(JSON.stringify({listed,old:a.status,replacedBy:a.replacedBy,second:b.errorCode||b.status,posts:f.posts.length}));
  assert.equal(a.replacedBy,successor.id);
  assert.equal(f.posts.length,1,'replacement remains unresolved or already consumes the only share');
});

// A broker lookup performed to cancel an accepted two-share order observes
// one share already filled. The pre-delete observation must survive the ack.
for(const firstPoll of [true,false])check('Preserve the fill seen while cancelling, separate poll='+firstPoll,async(f,t)=>{
  await halt(f);
  await enqueueOrder(f.ctx(),{...order,quantity:'2'});
  assert.equal((await f.dispatch()).status,'accepted');
  f.latest={...f.latest,status:'partially_filled',filled_qty:'1',filled_avg_price:'99.80',updated_at:advance(f)};
  if(firstPoll)await f.tick();
  const result=(await cancelOrder(f.ctx(),cancel)).intent;
  const saved=await read(f,order.requestId);
  t.diagnostic(JSON.stringify({firstPoll,verified:f.latest.filled_qty,recorded:saved.filledQuantity,returned:result.filledQuantity,price:saved.averageFillPrice,status:saved.status,deletes:f.deleted.length}));
  assert.equal(f.deleted.length,1);
  assert.equal(saved.status,'pending_cancel');
  assert.deepEqual([saved.filledQuantity,result.filledQuantity,saved.averageFillPrice],['1','1','99.80']);
});

// A partial execution may have occurred before cancellation, even when the
// order has only been observed as accepted locally. A missing count is unknown.
for(const omit of [false,true])check('An incomplete cancellation report cannot release a sale, omit='+omit,async(f,t)=>{
  await halt(f);
  f.positions=[{symbol:'AAPL',qty:'1'}];
  const sale={...order,side:'sell',reduceOnly:true};
  await enqueueOrder(f.ctx(),sale);
  assert.equal((await f.dispatch()).status,'accepted');
  f.latest={...f.latest,status:'canceled',updated_at:advance(f),filled_qty:'0.5',filled_avg_price:'100'};
  if(omit)delete f.latest.filled_qty;
  const next={...sale,requestId:'second-sale-123'};
  await enqueueOrder(f.ctx(),next);
  let error;
  try{await f.tick();}catch(e){error=e.code;if(!['BROKER_EVENT_INVALID','BROKER_ORDER_UNRESOLVED'].includes(error))throw e;}
  const a=await read(f,order.requestId),b=await read(f,next.requestId);
  t.diagnostic(JSON.stringify({omit,old:a.status,reportedPrice:a.averageFillPrice,recordedQty:a.filledQuantity,second:b.status,posts:f.posts.length,error}));
  assert.equal(f.posts.length,1,'An unverified cancellation quantity must not release this sale');
});

// Boundary robustness: an unexpected upstream status must not re-enter a
// local queue state that can trigger another POST for the same request.
for(const brokerStatus of ['pending_new','pending'])check('Submitted order never becomes dispatchable again, broker status='+brokerStatus,async(f,t)=>{
  await halt(f);
  const attempted=[];
  f.postResponse=event=>{
    attempted.push(event.client_order_id);
    f.latest={...event,status:brokerStatus};
    return f.latest;
  };
  await enqueueOrder(f.ctx(),order);
  const outcome=await f.dispatch();
  advance(f);
  let error;
  try{await f.tick();}catch(e){error=e.code;if(e.code!=='BROKER_EVENT_INVALID')throw e;}
  const stored=await read(f,order.requestId);
  t.diagnostic(JSON.stringify({brokerStatus,first:outcome.status,second:stored.status,posts:attempted.length,uniqueIds:new Set(attempted).size,error}));
  assert.equal(attempted.length,1);
});

// Compare the broker's acknowledgment to the original limit ticket. The
// same disagreement is already rejected by the cancellation route.
for(const limit of ['99','120'])check('Broker acknowledgment must preserve the approved 99 USD limit, confirmed price='+limit,async(f,t)=>{
  await halt(f);
  f.postResponse=event=>({...event,limit_price:limit,status:'filled',filled_qty:'1',filled_avg_price:limit});
  await enqueueOrder(f.ctx(),{...order,type:'limit',limitPrice:'99'});
  const result=await f.dispatch();
  t.diagnostic(JSON.stringify({limit,approved:result.limitPrice,reported:result.averageFillPrice,status:result.status,error:result.errorCode}));
  assert.equal(result.status==='filled',limit==='99');
});

// The first $100 limit buy is acknowledged but has not filled. The broker
// account starts with exactly $100 of buying power. Never combine old unused
// buying power with a newer accepted order lacking snapshot confirmation.
for(const lag of [false,true])check('$100 of buying power cannot cover two $100 accepted buys, snapshot lag='+lag,async(f,t)=>{
  await halt(f);
  f.balances={buying_power:'100',cash:'100',equity:'100',last_equity:'100'};
  f.postResponse=event=>({...event,id:'test-order-'+f.posts.length});
  const purchase={...order,type:'limit',limitPrice:'100'};
  await enqueueOrder(f.ctx(),purchase);
  const first=await f.dispatch();
  assert.equal(first.status,'accepted');
  f.latest.id=first.brokerOrderId;
  if(!lag){
    f.openOrders=[{...f.latest}];
    f.balances.buying_power='0';
  }
  advance(f);
  const next={...purchase,requestId:'next-order-123'};
  await enqueueOrder(f.ctx(),next);
  await f.tick();
  const second=await read(f,next.requestId);
  t.diagnostic(JSON.stringify({lag,available:f.balances.buying_power,first:first.status,second:second.errorCode??second.status,posts:f.posts.length,submittedNotional:100*f.posts.length}));
  assert.equal(f.posts.length,1);
});

for(const outcome of ['canceled','filled','visible','unlinked'])check('replacement chain rechecks its own id and position: '+outcome, async f=>{
  await halt(f);
  f.positions=[{symbol:'AAPL',qty:outcome==='visible'?'2':'1'}];
  const sell={...order,side:'sell',reduceOnly:true};
  await enqueueOrder(f.ctx(),sell);
  await f.dispatch();
  const next={...sell,requestId:'later-reduction'};
  const first=f.latest;
  const second={...first,id:'successor-1',replaces:first.id,client_order_id:'child-1',updated_at:advance(f)};
  f.latest={...first,status:'replaced',replaced_by:second.id,updated_at:advance(f)};
  await enqueueOrder(f.ctx(),next);
  await f.tick();
  await f.tick(); // missing successor lookup
  assert.equal((await read(f,next.requestId)).waitingForPosition,true);
  assert.equal(f.posts.length,1);
  const last={...second,id:'successor-2',replaces:second.id,client_order_id:'child-2',updated_at:advance(f)};
  f.successors={ [second.id]:{...second,status:'replaced',replaced_by:last.id} };
  await f.tick();
  assert.equal(f.posts.length,1);
  if(outcome==='visible')f.openOrders=[last]; // exactly one reservation, one share still available
  if(outcome==='filled')Object.assign(last,{status:'filled',filled_qty:'1',filled_avg_price:'101'});
  if(outcome==='canceled')last.status='canceled';
  if(outcome==='unlinked')last.replaces='different-order';
  f.successors[last.id]=last;
  advance(f);
  if(outcome==='unlinked'){
    await assert.rejects(f.tick(),{code:'BROKER_EVENT_INVALID'});
    assert.equal(f.posts.length,1);
    return;
  }
  await f.tick();
  if(outcome==='filled'){
    assert.equal((await read(f,next.requestId)).waitingForPosition,true);
    f.positions=[];
    await f.tick();
    assert.equal((await read(f,next.requestId)).errorCode,'RISK_REDUCTION_UNVERIFIED');
    assert.equal(f.posts.length,1);
  }else{
    assert.equal(f.posts.length,2);
    assert.equal((await read(f,next.requestId)).status,'accepted');
  }
  assert.equal((await f.row()).value.brokerOrderId,first.id);
  assert.equal((await f.row()).value.successors.length,2);
});

for(const listed of [true,false])check('a buy can proceed when buying power covers it after commitments, listed='+listed,async f=>{
  await halt(f);
  const ticket={...order,type:'limit',limitPrice:'100'};
  f.balances={buying_power:'100'};
  await enqueueOrder(f.ctx(),ticket);
  await f.dispatch();
  const next={...ticket,requestId:'another-purchase'};
  await enqueueOrder(f.ctx(),next);
  await f.tick();
  assert.equal((await read(f,next.requestId)).waitingForPosition,true);
  if(listed)f.openOrders=[{...f.latest}];
  else f.balances.buying_power='200';
  advance(f);
  await f.tick();
  assert.equal(f.posts.length,2);
  assert.equal((await read(f,next.requestId)).status,'accepted');
});

check('cancel persists the partial fill before the DELETE and preserves a newer fill while awaiting its reply',async f=>{
  await halt(f);
  await enqueueOrder(f.ctx(),{...order,quantity:'3'});
  await f.dispatch();
  f.latest={...f.latest,status:'partially_filled',filled_qty:'1',filled_avg_price:'99',updated_at:advance(f)};
  let before;
  f.beforeDeleteAck=async()=>{
    before=(await f.row()).value.filledQuantity;
    await applyBrokerOrder(f.ctx(),await f.row(),{...f.latest,filled_qty:'2',filled_avg_price:'100',updated_at:advance(f)});
  };
  const {intent}=await cancelOrder(f.ctx(),cancel);
  assert.equal(before,'1');
  assert.deepEqual([intent.status,intent.filledQuantity,intent.averageFillPrice],['pending_cancel','2','100']);
});

check('a corrected cancellation preserves the known fill floor and unblocks the remaining holding',async f=>{
  await halt(f);
  f.positions=[{symbol:'AAPL',qty:'2'}];
  const sale={...order,side:'sell',reduceOnly:true};
  await enqueueOrder(f.ctx(),{...sale,quantity:'2'});
  await f.dispatch();
  f.latest={...f.latest,status:'partially_filled',filled_qty:'0.5',filled_avg_price:'101',updated_at:advance(f)};
  await f.tick();
  f.latest={...f.latest,status:'canceled',filled_qty:null,updated_at:advance(f)};
  await enqueueOrder(f.ctx(),{...sale,requestId:'last-reduction'});
  await assert.rejects(f.tick(),{code:'BROKER_EVENT_INVALID'});
  assert.equal((await f.row()).value.filledQuantity,'0.5');
  assert.equal(f.posts.length,1);
  f.positions=[{symbol:'AAPL',qty:'1.5'}];
  f.latest.filled_qty='0.5';
  await f.tick();
  assert.equal((await f.row()).value.status,'canceled');
  assert.equal(f.posts.length,2);
});

for(const status of ['accepted','canceled'])check('a same-timestamp replacement link is recovered once, successor '+status,async f=>{
  await halt(f);
  f.positions=[{symbol:'AAPL',qty:'1'}];
  const sell={...order,side:'sell',reduceOnly:true};
  await enqueueOrder(f.ctx(),sell);
  await f.dispatch();
  const original=f.latest;
  f.latest={...original,status:'replaced',replaced_by:null,updated_at:advance(f)};
  const next={...sell,requestId:'after-missing-link'};
  await enqueueOrder(f.ctx(),next);
  await f.tick();
  assert.equal((await read(f,next.requestId)).waitingForPosition,true);
  assert.equal(f.posts.length,1);

  const child={...original,id:'successor-1',replaces:original.id,client_order_id:'child-1',status,updated_at:advance(f)};
  f.successors={[child.id]:child};
  const linked={...f.latest,replaced_by:child.id};
  f.latest=linked;
  await f.tick();
  assert.equal((await f.row()).value.replacedBy,child.id);
  assert.equal(f.posts.length,1); // Wait for the child's own receipt.
  await f.tick();
  const saved=await f.row();
  assert.equal(saved.value.successors.length,1);
  assert.equal(saved.value.successors[0].status,status);
  assert.equal(f.posts.length,status==='canceled'?2:1);
  // The same observation cannot rewrite an established chain.
  await applyBrokerOrder(f.ctx(),saved,{...linked,replaced_by:'different-successor'});
  assert.equal((await f.row()).version,saved.version);
});

check('a legacy pending receipt with broker evidence can be reconciled but never posted twice',async f=>{
  await halt(f);
  await enqueueOrder(f.ctx(),order);
  const accepted=await f.dispatch();
  await f.put('order_intents',prefix+order.requestId,{...accepted,status:'pending'});
  await f.tick();
  assert.equal((await f.row()).value.status,'accepted');
  assert.equal(f.posts.length,1);
});

for(const [name,bad] of [
  ['local status',{status:'pending'}],
  ['order type',{type:'market'}],
  ['time in force',{time_in_force:'gtc'}],
  ['limit',{limit_price:'120'}],
  ['execution price',{filled_avg_price:'120'}],
])check('a conflicting '+name+' remains reviewable after a clean lookup and never gets resubmitted',async f=>{
  await halt(f);
  f.postResponse=event=>({...event,status:'filled',filled_qty:'1',filled_avg_price:'99',...bad,irrelevant:'omit this'});
  await enqueueOrder(f.ctx(),{...order,type:'limit',limitPrice:'99'});
  const first=await f.dispatch();
  assert.equal(first.status,'unknown');
  f.latest={...f.latest,status:'filled',filled_qty:'1',filled_avg_price:'98'};
  await f.tick();
  const saved=(await f.row()).value;
  assert.deepEqual([saved.status,saved.averageFillPrice,saved.errorCode],['filled','98',undefined]);
  const review=(await f.store.get('broker_events',prefix+'review:'+order.requestId)).value;
  assert.equal(review.issue,'BROKER_EVENT_INVALID');
  assert.equal(review.irrelevant,undefined);
  for(const [key,value] of Object.entries(bad))assert.equal(review[key],value);
  assert.equal(f.posts.length,1);
});

for (const reduceOnly of [true,false]) for (const available of ['0','1','2','bad','3']) {
  check('sell respects broker available shares without double counting visible orders, reduce='+reduceOnly+' available='+available,async f=>{
    await halt(f);
    f.positions=[{symbol:'AAPL',side:'long',qty:'2',qty_available:available}];
    f.openOrders=[{id:'sell-elsewhere',symbol:'AAPL',side:'sell',qty:'1',filled_qty:'0',status:'accepted'}];
    await enqueueOrder(f.ctx(),{...order,side:'sell',reduceOnly});
    const intent=await f.dispatch();
    if(['1','2'].includes(available)) {
      assert.equal(intent.status,'accepted');
      assert.equal(f.posts.length,1);
    }else{
      assert.equal(f.posts.length,0);
      assert.equal(intent.errorCode,available==='0' ? (reduceOnly?'RISK_REDUCTION_UNVERIFIED':'SHORTING_UNSUPPORTED') : 'BROKER_POSITION_INVALID');
    }
  });
}

for(const mismatch of [true,false]) check('same symbol must identify the actual equity for a reduction, conflicting class='+mismatch, async f=>{
  await halt(f);
  f.positions=[{symbol:'AAPL',qty:'2',asset_class:mismatch?'crypto':'us_equity'}];
  await enqueueOrder(f.ctx(),{...order,side:'sell',reduceOnly:true});
  const result=await f.dispatch();
  assert.equal(f.posts.length,mismatch?0:1);
  if(mismatch)assert.equal(result.errorCode,'BROKER_POSITION_INVALID');
});

for (const reduceOnly of [true,false]) check('disconnect and reconnect do not reauthorize an old manual order, reduction='+reduceOnly, async f=>{
  f.positions=[{symbol:'AAPL',qty:'2'}];
  const ticket={...order,...(reduceOnly?{side:'sell',reduceOnly}:{} )};
  await enqueueOrder(f.ctx(),ticket);
  await brokerControl(f.ctx(),'product-broker-disconnect',{connectionId,requestId:'disconnect-before-dispatch'});
  advance(f);
  await updateRecord(f.store,'broker_connections',prefix+connectionId,ownerId,current=>({
    ...current,connectedAt:f.now,token:f.connection.token,status:'connected',automationEnabled:false
  }));
  const result=await f.dispatch();
  assert.equal(f.posts.length,0);
  assert.equal(result.errorCode,'EXECUTION_CHANGED');
  await enqueueOrder(f.ctx(),{...ticket,requestId:'fresh-authorized-ticket'});
  await f.tick();
  assert.equal((await read(f,'fresh-authorized-ticket')).status,'accepted');
  assert.equal(f.posts.length,1);
});

for(const action of ['product-broker-stop','product-broker-disconnect'])check('delayed '+action+' retry cannot override a later connection or approval', async f=>{
  const command={connectionId,requestId:'prior-stop-choice'};
  const submit=()=>brokerControl(f.ctx(),action,command);
  await Promise.all([submit(),submit()]);
  const get=async()=>(await f.store.get('broker_connections',prefix+connectionId)).value;
  assert.equal((await get()).automationRevision,1);
  advance(f);
  if(action==='product-broker-disconnect')await updateRecord(f.store,'broker_connections',prefix+connectionId,ownerId,current=>({
    ...current,connectedAt:f.now,token:f.connection.token,status:'connected'
  }));
  await brokerControl(f.ctx(),'product-broker-consent',{connectionId,requestId:'approved-after-stop',risk,
    automationEnabled:true,strategyId:strategy.id,strategyVersion:strategy.version});
  const approved=await get(), retry=await submit();
  assert.equal(retry.replayed,true);
  assert.equal(retry.connection.automationEnabled,true);
  assert.deepEqual(await get(),approved);
  await brokerControl(f.ctx(),action,{...command,requestId:'next-stop-choice'});
  assert.equal((await get()).automationEnabled,false);
});

for (const mode of ['paper','live'])check('independent exit survives a separate '+mode+' account missing automation prerequisites',async f=>{
  await halt(f);
  f.positions=[{symbol:'AAPL',qty:'1'}];
  await enqueueOrder(f.ctx(),{...order,side:'sell',reduceOnly:true});
  const first='a-first-connection',accountId='account-first01';
  const {store,env,fetcher,clock}=f.ctx();
  await f.put('broker_connections',prefix+first,{...f.connection,mode,id:first,accountId,
    token:encryptBrokerToken({accessToken:'first-fixture'},ownerId,first,env,mode)});
  await f.put('strategies',prefix+strategy.id,{...strategy,mode,connectionId:first});
  const stub=async(url,opts)=>{
    if(opts.headers.Authorization.endsWith('first-fixture')){
      if(url.endsWith('/account'))return Response.json({id:accountId,currency:'USD',status:'ACTIVE'});
      if(url.endsWith('/positions'))return Response.json([]);
      if(opts.method==='POST')throw Error('unexpected first POST');
    }
    return fetcher(url,opts);
  };
  const code=mode==='live'?'LIVE_RELEASE_BLOCKED':'NON_DISPLAY_PERMISSION_REQUIRED';
  if(mode==='paper')f.providers.history=async()=>{throw Object.assign(Error('mock data not permitted'),{code});};
  await assert.rejects(runAccountTick({store,env,clock,ownerId,providers:f.providers,fetcher:stub}),{code});
  assert.equal((await f.row()).value.status,'accepted');
  assert.equal(f.posts.length,1);
});

for(const disconnected of [true,false])check('disconnect during order lookup fences a late cancel, disconnected='+disconnected,async f=>{
  await halt(f);
  await enqueueOrder(f.ctx(),order);
  await f.dispatch();
  const ctx=f.ctx(),fetcher=ctx.fetcher;
  ctx.fetcher=async(url,options)=>{
    const result=await fetcher(url,options);
    if(disconnected&&url.includes('orders:by_client_order_id'))
      await brokerControl(f.ctx(),'product-broker-disconnect',{connectionId,requestId:'disconnect-mid-cancel'});
    return result;
  };
  if (disconnected) await assert.rejects(cancelOrder(ctx,cancel),{code:'EXECUTION_CHANGED'});
  else assert.equal((await cancelOrder(ctx,cancel)).intent.status,'pending_cancel');
  assert.equal(f.deleted?.length??0,disconnected?0:1);
});

for(const expiry of ['release','eligibility','max age','valid'])check('signed approvals must still cover actual dispatch, scenario='+expiry,async f=>{
  const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519');
  Object.assign(f.ctx().env,{PRODUCT_LIVE_TRANSMISSION_ENABLED:'true',PRODUCT_RELEASE_BUILD_ID:'build-fixture',
    ALPACA_OAUTH_CLIENT_ID:'app-fixture',PRODUCT_BROKER_APPROVAL_PUBLIC_KEY:publicKey.export({type:'spki',format:'pem'})});
  const record=(nsKey,owner,fields)=>updateRecord(f.store,'jobs',nsKey,owner,()=>({
    ...fields,signature:crypto.sign(null,approvalBytes(fields),privateKey).toString('base64')
  }));
  await record('broker_live_release',SYSTEM_OWNER,{
    type:'broker_live_release',appClientId:'app-fixture',buildId:'build-fixture',commercialApprovalReference:'fixture-commerce',
    brokerApprovalReference:'fixture-broker',securityReviewReference:'fixture-review',sandboxEvidenceReference:'fixture-sandbox',
    countries:['NO'],automationApproved:true,verifiedAt:monday,expiresAt:monday+(expiry==='release'?100:60000)
  });
  const {accountId}=f.connection;
  await record('broker_eligibility:'+accountId,ownerId,{
    type:'broker_account_eligibility',ownerId,accountId,country:'NO',brokerApprovalReference:'fixture-broker',automationApproved:true,
    verifiedAt:expiry==='max age'? monday-30*86400000+99 : monday,expiresAt:monday+(expiry==='eligibility'?100:60000)
  });
  await f.put('broker_connections',prefix+connectionId,{
    ...f.connection,mode:'live',liveConsent:{acceptedAt:monday,accountId},
    token:encryptBrokerToken({accessToken:'unused-live-test-fixture'},ownerId,connectionId,f.ctx().env,'live')
  });
  await enqueueOrder(f.ctx(),order);
  let reads=0;
  f.requireFeature=()=>{ if(++reads===2) advance(f,100); };
  const intent=await f.dispatch();
  assert.equal(reads,2);
  assert.equal(f.posts.length,expiry==='valid'?1:0);
  assert.equal(intent.status,expiry==='valid'?'accepted':'rejected');
  if(expiry!=='valid') assert.equal(intent.errorCode,'LIVE_RELEASE_BLOCKED');
});

for (const point of ['review','claimed']) check('worker shutdown during '+point+' prevents new transmissions until a fresh tick',async f=>{
  await halt(f);
  f.positions=[{symbol:'AAPL',qty:'1'}];
  await enqueueOrder(f.ctx(),{...order,side:'sell',reduceOnly:true});
  const {store,env,clock,fetcher}=f.ctx();
  const errors=[];
  let stopOnce=true;
  const pause=async()=>{ if(stopOnce){stopOnce=false;await worker.stop();} };
  const worker=createDurableWorker({store,env,clock,onError:e=>errors.push(e),
    fetcher:async(url,opts)=>{
      if(point==='review'&&url.endsWith('/assets/AAPL'))await pause();
      return fetcher(url,opts);
    }});
  const transact=store.transact.bind(store);
  store.transact=async changes=>{
    const res=await transact(changes);
    if(point==='claimed'&&changes.some(c=>c.ns==='order_intents'&&c.value.status==='submitting'))await pause();
    return res;
  };
  try{
    await worker.start();
    assert.equal(stopOnce,false);
    assert.equal(f.posts.length,0);
    assert.equal((await f.row()).value.status,'pending');
    assert.equal((await store.get('worker_health','executor')).value.status,'stopped');
    await worker.start();
    assert.equal(f.posts.length,1);
    assert.equal((await f.row()).value.status,'accepted');
    assert.deepEqual(errors,[]);
  }finally{await worker.stop();}
});

check('a failed initial worker heartbeat permits a subsequent restart',async f=>{
  await halt(f);
  const {store,env,clock,fetcher}=f.ctx();
  const worker=createDurableWorker({store,env,clock,fetcher});
  const write=store.transact.bind(store);
  let offline=true;
  store.transact=async changes=>{
    if(offline&&changes.some(c=>c.ns==='worker_health'))throw Error('initial outage');
    return write(changes);
  };
  try{
    await assert.rejects(worker.start(),/initial outage/);
    offline=false;
    await worker.start();
    assert.equal((await store.get('worker_health','executor'))?.value.status,'running');
  }finally{await worker.stop();}
});
