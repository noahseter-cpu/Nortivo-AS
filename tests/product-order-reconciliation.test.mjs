import test from 'node:test';
// No environment configuration or filesystem database. Each check starts an isolated paper account.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createProductLocalStore } from '../netlify/product/store-local.mjs';
import { updateRecord } from '../netlify/product/providers-core.mjs';
import { signals, backtestStrategy } from '../netlify/product/execution-strategy.mjs';
import { brokerControl, encryptBrokerToken } from '../netlify/product/broker.mjs';
import { acquireAccountLease, releaseAccountLease, applyBrokerOrder, cancelOrder, enqueueOrder, processOrder, reconcileIntent } from '../netlify/product/execution.mjs';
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

// These prices are integer cents. The 2/3 signal compares the mean of the
// last two observations to that of the last three using an exact reference.
for (const [end,holding] of [
  [[10011,10010,10010,10011],false],
  [[10011,10010,10010,10010],false],
  [[9989,9990,9990,9989],true],
  [[9989,9990,9990,9990],true],
]) check('Exact crossover on closes in cents '+end.join('/'),async (f,t)=>{
  const delta=i=>(end[i-1]+end[i])*3 - (end[i-2]+end[i-1]+end[i])*2;
  const expected=delta(2)<=0 && delta(3)>0 ? 'buy' : delta(2)>=0 && delta(3)<0 ? 'sell' : 'hold';
  f.bars=f.bars.map((bar,i)=>({...bar,close:(end[i]/100).toFixed(2)}));
  if(holding) f.positions=[{symbol:'AAPL',qty:'1'}];
  const actual=signals(f.bars,strategy,f.now).at(-1);
  await f.tick();
  const submitted=f.latest?.side??'hold';
  t.diagnostic(JSON.stringify({prices:end,fast:actual.fast,slow:actual.slow,expected,signal:actual.signal,mockOrder:submitted}));
  assert.deepEqual([actual.signal,submitted],[expected,expected]);
});

for(const side of ['buy','sell']) for(const lag of [false,true]) {
  check('Two distinct confirmed '+side+' orders respect one-share capacity, positions lag='+lag,async(f,t)=>{
    await brokerControl(f.ctx(),'product-broker-stop',stop);
    await updateRecord(f.store,'broker_connections',prefix+connectionId,ownerId,c=>({...c,risk:{...risk,maxOrderNotional:'100',maxPositionNotional:'100'}}));
    const start=side==='sell'?1:0;
    let shares=start;
    const current=()=>shares>0?[{symbol:'AAPL',qty:String(shares)}]:[];
    f.positions=current();
    const sent=[];
    f.postResponse=event=>{
      sent.push([event.side,event.qty]);
      shares+=(side==='buy'?1:-1)*Number(event.qty);
      if(!lag)f.positions=current();
      return {...event,id:'broker-trade-'+sent.length,status:'filled',filled_qty:event.qty,filled_avg_price:'100'};
    };
    for (const requestId of ['manual-fixture-one','manual-fixture-two']) {
      await enqueueOrder(f.ctx(), {...order,requestId,side,reduceOnly:side==='sell'});
    }
    await f.tick();
    const rows=await f.store.list('order_intents',{ownerId,prefix,limit:10});
    t.diagnostic(JSON.stringify({side,lag,initialShares:start,quote:100,positionLimit:100,submitted:sent,ifFilledShares:shares,
      states:rows.map(x=>x.value.errorCode??x.value.status)}));
    assert.equal(sent.length,1);
  });
}

for(const exit of [9321,9322,9323]) test('Stock daily backtest counts an exact fee-adjusted tie as neutral, exit cents '+exit,t=>{
  const dates=['01','02','03','04','07','08'];
  const bars=[9340,9330,9320,9360,9260,9314].map((close,i)=>({
    time:'2026-12-'+dates[i]+'T05:00:00Z',open:((i===4?9302:i===5?exit:close)/100).toFixed(2),close:(close/100).toFixed(2)
  }));
  const {trades,risk,endingEquity}=backtestStrategy(bars,{...strategy,quantity:'10'},
    {initialCash:1000,fee:1,slippageBps:0,now:Date.parse('2026-12-09T16:00:00Z')});
  const expectedCents=(exit-9302)*10-200;
  assert.deepEqual(trades.map(r=>[r.side,r.quantity,r.price,r.fee]),[['buy',10,93.02,1],['sell',10,exit/100,1]]);
  assert.equal(risk.closedTrades,1);
  t.diagnostic(JSON.stringify({exit,expectedCents,reportedPnl:risk.realizedPnl,endingEquity,winRate:risk.winRatePercent}));
  assert.equal(risk.winRatePercent,expectedCents>0?100:0);
});

// A denied entitlement and a failed read both withhold automation. A failed
// read must report degraded worker health, not a verified subscription loss.
for (const outage of [false,true]) check('An account lookup failure is observable separately from an expired subscription, outage='+outage, async(f,t)=>{
  const {store,env,fetcher,clock}=f.ctx();
  if(!outage)await f.put('accounts',ownerId,{emailVerified:true,billing:{tier:'pro',paidUntil:monday-1}});
  let failedReads=0;
  const unstable={...store,get:async(ns,key)=>{
    if(outage&&ns==='accounts'&&failedReads===0){
      failedReads++;
      throw Object.assign(new Error('Simulated brief storage outage'),{code:'STORAGE_UNAVAILABLE'});
    }
    return store.get(ns,key);
  }};
  const errors=[];
  const worker=createDurableWorker({store:unstable,env,fetcher,clock,onError:e=>errors.push(e.code)});
  let health;
  try{
    await worker.start();
    health=(await store.get('worker_health','executor')).value;
    assert.equal(f.posts.length,0);
  }finally{await worker.stop();}
  const account=(await store.get('accounts',ownerId)).value;
  const conn=(await store.get('broker_connections',prefix+connectionId)).value;
  t.diagnostic(JSON.stringify({outage,failedReads,stillPaid:account.billing.paidUntil>monday,health:health.status,failures:health.failures,errors,automation:conn.automationEnabled,reason:conn.stoppedReason}));
  if(outage){
    assert.equal(failedReads,1);
    assert.equal(health.status,'degraded');
    assert.doesNotMatch(conn.stoppedReason??'',/subscription no longer permits/i);
  }else{
    assert.equal(health.status,'running');
    assert.equal(conn.automationEnabled,false);
    assert.match(conn.stoppedReason,/subscription no longer permits/i);
  }
});
