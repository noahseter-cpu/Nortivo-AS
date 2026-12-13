import test from 'node:test';
// No environment configuration or filesystem database. Each check starts an isolated paper account.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createProductLocalStore } from '../netlify/product/store-local.mjs';
import { updateRecord } from '../netlify/product/providers-core.mjs';
import { handleIntegrations } from '../netlify/product/providers.mjs';
import { brokerControl, encryptBrokerToken, syncBroker } from '../netlify/product/broker.mjs';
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
    await run(f);
    assert.equal(f.unexpected, false, 'Unexpected broker route');
  });
}

check('Open-session signal dispatches exactly once over repeated ticks', async f => {
  let reads = 0;
  f.duringHistory = () => { reads++; };
  await f.tick();
  await f.tick();
  assert.equal(f.posts.length, 1, 'Expected one mock submission');
  assert.equal(reads, 1, 'A completed daily decision should not spend more history credits');
});

check('A queued cancellation prevents submission', async f => {
  await enqueueOrder(f.ctx(), order);
  await cancelOrder(f.ctx(), cancel);
  assert.equal((await f.row()).value.status, 'canceled', 'Queued cancellation was lost');
  assert.equal(f.posts.length, 0, 'Mock submission despite local cancellation');
});

check('Owner can still request a verified manual reduction after Stop', async f => {
  f.positions = [{ symbol: 'AAPL', qty: '2' }];
  await brokerControl(f.ctx(), 'product-broker-stop', stop);
  await enqueueOrder(f.ctx(), { ...order, side: 'sell', reduceOnly: true });
  await f.dispatch();
  assert.equal(f.posts.length, 1, 'Manual risk reduction failed');
});

check('Elapsed intent is rejected at review start', async f => {
  const { intent } = await enqueueOrder(f.ctx(), order);
  f.now = intent.expiresAt + 1;
  await f.dispatch();
  assert.equal(f.posts.length, 0, 'Submission made after order expired');
});

check('Changing to another strategy at the same version stops the old buy', async f => {
  const other = { ...strategy, id: 'second', instrumentId: 'XNAS:MSFT:USD' };
  await f.put('strategies', prefix + other.id, other);
  f.duringHistory = () => brokerControl(f.ctx(), 'product-broker-consent', {
    requestId: 'consent-fixture', connectionId, risk, automationEnabled: true,
    strategyId: other.id, strategyVersion: other.version
  });
  await f.tick();
  assert.equal(f.posts.length, 0, 'Old strategy submitted after consent switched');
});

check('Stop during history retrieval blocks automated sells', async f => {
  f.positions = [{ symbol: 'AAPL', qty: '2' }];
  f.bars = barsFor('sell');
  f.duringHistory = () => brokerControl(f.ctx(), 'product-broker-stop', stop);
  await f.tick();
  assert.equal(f.posts.length, 0, 'Automated sell submitted after Stop');
});

check('Intent expiring during review cannot be dispatched', async f => {
  const { intent } = await enqueueOrder(f.ctx(), order);
  f.now = intent.expiresAt - 500;
  f.reviewDelay = 2000;
  await f.dispatch();
  const late = f.posts[0] - intent.expiresAt;
  assert.equal(f.posts.length, 0, 'Mock submission occurred ' + late + ' ms after expiry');
});

check('Closed weekend tick leaves Friday crossover actionable on Monday', async f => {
  f.now = Date.parse('2026-12-05T00:00:30Z');
  f.isOpen = false;
  await f.tick();
  assert.equal(f.posts.length, 0, 'Submitted while closed');
  f.now = monday;
  f.isOpen = true;
  await f.tick();
  await f.tick();
  assert.equal(f.posts.length, 1, 'No unique submission at next open, observed ' + f.posts.length);
});

for (const terminal of ['filled', 'canceled']) {
  check('Delayed DELETE acknowledgement preserves ' + terminal + ' state', async f => {
    await enqueueOrder(f.ctx(), order);
    const accepted = await f.dispatch();
    assert.equal(accepted.status, 'accepted', 'Initial order fixture failed');
    f.beforeDeleteAck = async () => {
      f.now += 100;
      f.latest = { ...f.latest, status: terminal, updated_at: new Date(f.now).toISOString(),
        filled_qty: terminal === 'filled' ? '1' : '0', filled_avg_price: terminal === 'filled' ? '100' : null };
      const merged = await applyBrokerOrder(f.ctx(), await f.row(), f.latest);
      assert.equal(merged.status, terminal, 'Initial final event was not recorded');
    };
    const response = await cancelOrder(f.ctx(), cancel);
    for (let i = 0; i < 3; i++) await reconcileIntent(f.ctx(), await f.row(), async () => f.latest, f.connection);
    const latest = (await f.row()).value;
    assert.equal(latest.status, terminal, 'After three identical broker polls the intent remains ' + latest.status);
    assert.equal(response.intent.status, terminal, 'Cancellation returned a stale state');
  });
}

check('Stop then re-authorize the same strategy during history must discard the earlier decision', async f => {
  f.duringHistory = async () => {
    await brokerControl(f.ctx(), 'product-broker-stop', stop);
    await brokerControl(f.ctx(), 'product-broker-consent', {
      requestId: 'new-consent', connectionId, risk, automationEnabled: true,
      strategyId: strategy.id, strategyVersion: strategy.version
    });
  };
  await f.tick();
  assert.equal(f.posts.length, 0);
  assert.equal((await f.store.list('order_intents', { ownerId })).length, 0);
  f.duringHistory = null;
  await f.tick();
  assert.equal(f.posts.length, 1);
});

check('A prior session cannot be replayed after its next trading day', async f => {
  f.now = monday + 86400000;
  await f.put('accounts', ownerId, { emailVerified: true, billing: { tier: 'pro', paidUntil: f.now + 86400000 } });
  await f.tick();
  assert.equal(f.posts.length, 0);
});

check('Broker closure during calendar hours defers the signal until confirmed open', async f => {
  f.isOpen = false;
  await f.tick();
  assert.equal((await f.store.list('order_intents', { ownerId })).length, 0);
  f.isOpen = true;
  await f.tick();
  assert.equal(f.posts.length, 1);
});

check('Expiry during final entitlement check never transmits', async f => {
  const { intent } = await enqueueOrder(f.ctx(), order);
  let reviews = 0;
  f.now = intent.expiresAt - 500;
  f.requireFeature = () => { if (++reviews === 2) f.now += 500; };
  const result = await f.dispatch();
  assert.equal(f.posts.length, 0);
  assert.equal(result.status, 'expired');
  assert.equal(result.errorCode, 'ORDER_EXPIRED');
});

for (const [name, balances] of Object.entries({
  'missing baseline': { last_equity: null }, 'zero baseline': { last_equity: '0' },
  'missing current': { equity: null }, 'invalid baseline': { last_equity: 'bad' },
  'negative equity': { equity: '-1' }, 'hit loss limit': { equity: '9400' }
})) {
  check('Entry fails closed with ' + name, async f => {
    f.balances = balances;
    await enqueueOrder(f.ctx(), order);
    const result = await f.dispatch();
    assert.equal(result.status, 'rejected');
    assert.equal(result.errorCode, name === 'hit loss limit' ? 'DAILY_LOSS_LIMIT' : 'BROKER_EQUITY_UNVERIFIED');
    assert.equal(f.posts.length, 0);
  });
}

for (const age of [-1, 15000, 15001, 90000]) {
  check('Entry rechecks authorized quote age of ' + age + 'ms independently', async f => {
    await enqueueOrder(f.ctx(), order);
    const { quote } = await f.providers.quotes();
    f.providers.quotes = async () => ({ quote: { ...quote, asOf: new Date(f.now - age).toISOString() } });
    const result = await f.dispatch();
    assert.equal(f.posts.length, age === 15000 ? 1 : 0);
    if (age !== 15000) assert.equal(result.errorCode, 'STALE_DATA');
  });
}

check('Quote ageing out during final approval blocks a new entry', async f => {
  await enqueueOrder(f.ctx(), order);
  let reviews = 0;
  f.requireFeature = () => { if (++reviews === 2) f.now += 15001; };
  const result = await f.dispatch();
  assert.equal(result.errorCode, 'STALE_DATA');
  assert.equal(f.posts.length, 0);
});

check('A repeated daily bar cannot be acted on even if no order was originally needed', async f => {
  f.positions = [{ symbol: 'AAPL', qty: '2' }];
  await f.tick();
  assert.equal((await f.store.get('strategies', prefix + strategy.id)).value.lastEvaluatedBar, f.bars.at(-1).time);
  f.positions = [];
  await f.tick();
  assert.equal(f.posts.length, 0);
});

for (const side of ['buy', 'sell']) {
  for (const stage of ['queue', 'claim', 'claimed']) {
    check('Withdrawing approval during ' + stage + ' prevents an automated ' + side, async f => {
      if (side === 'sell') f.positions = [{ symbol: 'AAPL', qty: '2' }];
      f.bars = barsFor(side);
      const write = f.store.transact.bind(f.store);
      let changed = false;
      f.store.transact = async changes => {
        const status = stage === 'queue' ? 'pending' : 'submitting';
        if (!changed && changes.some(c => c.ns === 'order_intents' && c.value.status === status)) {
          changed = true;
          const result = stage === 'claimed' ? await write(changes) : null;
          await brokerControl(f.ctx(), 'product-broker-stop', stop);
          return result ?? write(changes);
        }
        return write(changes);
      };
      await f.tick();
      assert.equal(changed, true);
      assert.equal(f.posts.length, 0);
      const rows = await f.store.list('order_intents', { ownerId });
      if (stage === 'queue') assert.equal(rows.length, 0);
      else assert.equal(rows[0].value.status, 'rejected');
    });
  }
}

check('An earlier queued consent cannot survive Stop and re-approval of the same version', async f => {
  const write = f.store.transact.bind(f.store);
  let reset = false;
  f.store.transact = async changes => {
    const result = await write(changes);
    if (!reset && changes.some(c => c.ns === 'order_intents' && c.value.status === 'pending')) {
      reset = true;
      await brokerControl(f.ctx(), 'product-broker-stop', stop);
      await brokerControl(f.ctx(), 'product-broker-consent', { connectionId, requestId:'restart-same', risk,
        automationEnabled:true, strategyId:strategy.id, strategyVersion:strategy.version });
    }
    return result;
  };
  await f.tick();
  await f.tick();
  assert.equal(reset, true);
  assert.equal(f.posts.length, 0);
  const rows = await f.store.list('order_intents', { ownerId });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].value.errorCode, 'AUTOMATION_STOPPED');
});

check('Previously recorded final event heals a legacy pending cancellation on reconciliation', async f => {
  await enqueueOrder(f.ctx(), order);
  await f.dispatch();
  f.latest = { ...f.latest, status: 'filled', filled_qty: '1' };
  const filled = await applyBrokerOrder(f.ctx(), await f.row(), f.latest);
  await f.put('order_intents', prefix + order.requestId, { ...filled, status: 'pending_cancel' });
  await reconcileIntent(f.ctx(), await f.row(), async () => f.latest, f.connection);
  assert.equal((await f.row()).value.status, 'filled');
  assert.equal(f.posts.length, 1);
});

check('Late partial fills update quantity without reopening a canceled order', async f => {
  await enqueueOrder(f.ctx(), { ...order, quantity: '3' });
  await f.dispatch();
  const canceled = { ...f.latest, status: 'canceled', filled_qty: '1' };
  await applyBrokerOrder(f.ctx(), await f.row(), canceled);
  const partial = { ...canceled, status: 'partially_filled', filled_qty: '2' };
  const after = await applyBrokerOrder(f.ctx(), await f.row(), partial);
  assert.equal(after.status, 'canceled');
  assert.equal(after.filledQuantity, '2');
  const final = await applyBrokerOrder(f.ctx(), await f.row(), { ...partial, status: 'filled', filled_qty: '3' });
  assert.equal(final.status, 'filled');
});

check('Broker session closing while awaiting approval prevents submission', async f => {
  await enqueueOrder(f.ctx(), order);
  const ctx = f.ctx();
  const fetcher = ctx.fetcher;
  ctx.fetcher = async (url, options) => url.endsWith('/clock') ? Response.json({
    timestamp: new Date(f.now).toISOString(), is_open: true, next_close: new Date(f.now + 500).toISOString(),
  }) : fetcher(url, options);
  let reviews = 0;
  f.requireFeature = () => { if (++reviews === 2) f.now += 500; };
  const lease = await acquireAccountLease(f.store, ownerId, 'worker', f.now);
  const result = await processOrder(ctx, await f.row(), lease, f.providers);
  assert.equal(result.errorCode, 'MARKET_CLOSED');
  assert.equal(f.posts.length, 0);
});

check('Overlapping worker ticks leave one active cycle and record the wait', async f => {
  const ctx = f.ctx();
  const get = ctx.fetcher;
  let nested = false;
  await brokerControl(ctx, 'product-broker-stop', stop);
  const worker = createDurableWorker({ store: f.store, env: ctx.env, clock: ctx.clock,
    fetcher: async (url, options) => {
      if (!nested) {
        nested = true;
        f.now += 1200;
        await worker.tick();
      }
      return get(url, options);
    }
  });
  try {
    await worker.start();
    const health = (await f.store.get('worker_health', 'executor')).value;
    assert.equal(health.skippedTicks, 1);
    assert.equal(health.lastTickMs, 1200);
    assert.equal(health.accountsExamined, 1);
    assert.equal(health.failures, 0);
    assert.equal(f.posts.length, 0);
  } finally { await worker.stop(); }
});

const consent = { requestId:'approve-fixture-1',connectionId,risk,automationEnabled:true,
  strategyId:strategy.id,strategyVersion:strategy.version };
const approve = f=>brokerControl(f.ctx(),'product-broker-consent',consent);
const halt = f=>brokerControl(f.ctx(),'product-broker-stop',stop);
const connectionOf = async f=>(await f.store.get('broker_connections',prefix+connectionId)).value;

for(const [label,prior,counted] of [
  ['half filled then expired',{status:'expired',brokerOrderId:'broker-earlier',filledQuantity:'0.5'},true],
  ['half filled then canceled',{status:'canceled',brokerOrderId:'broker-earlier',filledQuantity:'0.5'},true],
  ['expired at broker unfilled',{status:'expired',brokerOrderId:'broker-earlier'},true],
  ['locally canceled',{status:'canceled',canceledBeforeSubmission:true},false],
  ['expired in queue',{status:'expired',errorCode:'ORDER_EXPIRED'},false],
  ['expired after a local claim',{status:'expired',errorCode:'ORDER_EXPIRED',submissionStartedAt:monday-5000},false],
  ['blocked in risk review',{status:'rejected',errorCode:'POSITION_LIMIT'},false],
  ['rejected by broker',{status:'rejected',errorCode:'BROKER_ORDER_REJECTED'},true],
  ['queued before midnight and submitted today',{status:'expired',brokerOrderId:'broker-earlier',
    createdAt:monday-15*3600000-1000,submissionStartedAt:monday-15*3600000+1000},true],
  ['submitted yesterday then updated today',{status:'canceled',brokerOrderId:'broker-earlier',
    createdAt:monday-86400000,submissionStartedAt:monday-86400000,brokerUpdatedAt:monday-1000},false],
])check('daily order cap counts submissions on the correct day: '+label,async f=>{
  await updateRecord(f.store,'broker_connections',prefix+connectionId,ownerId,c=>({...c,risk:{...risk,maxOrdersPerDay:1}}));
  const earlier={id:'earlier-order',connectionId:'account-alias',accountId:f.connection.accountId,mode:'paper',
    symbol:'AAPL',side:'buy',quantity:'1',filledQuantity:'0',createdAt:monday-300000,...prior};
  if(earlier.filledQuantity!=='0')f.positions=[{symbol:'AAPL',qty:earlier.filledQuantity}];
  await f.put('order_intents',prefix+earlier.id,earlier);
  await enqueueOrder(f.ctx(),order);
  const result=await f.dispatch();
  assert.equal(result.errorCode??result.status,counted?'ORDER_FREQUENCY_LIMIT':'accepted');
  assert.equal(f.posts.length,counted?0:1);
});

for (const side of ['buy','sell']) check('a delayed partial fill through an account alias waits for exact inventory before '+side, async f=>{
  await halt(f);
  const alias='secondary-connection';
  await f.put('broker_connections',prefix+alias,{...f.connection,id:alias,automationEnabled:false,
    token:encryptBrokerToken({accessToken:'alias'},ownerId,alias,f.ctx().env,'paper')});
  const ticket={...order,side,quantity:'2',reduceOnly:side==='sell'};
  f.positions=[{symbol:'AAPL',qty:'3.125'}];
  f.postResponse=event=>({...event,id:'partial-order-'+f.posts.length,status:'canceled',filled_qty:'1'});
  await enqueueOrder(f.ctx(),ticket);
  const first=await f.dispatch();
  assert.equal(first.filledQuantity,'1');
  const next={...ticket,connectionId:alias,requestId:'next-confirmed-order'};
  const queued=await enqueueOrder(f.ctx(),next);
  const read=async()=>(await f.store.get('order_intents',prefix+next.requestId)).value;
  await f.tick();
  assert.equal((await read()).waitingForPosition,true);
  f.now+=15000;
  await f.tick();
  assert.equal(f.posts.length,1);
  assert.equal((await read()).expiresAt,queued.intent.expiresAt);
  f.positions[0].qty=side==='sell'?'2.125':'4.125';
  await f.tick();
  assert.equal(f.posts.length,2);
  assert.equal((await read()).status,'canceled');
  assert.equal((await read()).waitingForPosition,false);
  await f.tick();
  assert.equal(f.posts.length,2);
});

for(const resolution of ['cancel','expire','recover']) check('reconciliation cannot extend consent or bypass a cap across midnight, '+resolution,async f=>{
  await halt(f);
  await updateRecord(f.store,'broker_connections',prefix+connectionId,ownerId,c=>({...c,risk:{...risk,maxPositionNotional:'100'}}));
  // Simulated broker clock stays open across a UTC boundary.
  f.now=Date.parse('2026-12-07T23:59:59Z');
  f.postResponse=event=>({...event,status:'filled',filled_qty:event.qty});
  await enqueueOrder(f.ctx(),order);
  assert.equal((await f.dispatch()).status,'filled');
  f.now+=2000;
  const next={...order,requestId:'following-order'};
  const queued=await enqueueOrder(f.ctx(),next);
  const read=async()=>(await f.store.get('order_intents',prefix+next.requestId)).value;
  // The initial fill is now older than a ticket's normal two-minute life.
  f.now=queued.intent.expiresAt-1;
  await f.tick();
  assert.equal((await read()).status,'pending');
  assert.equal((await read()).waitingForPosition,true);
  if(resolution==='cancel')await cancelOrder(f.ctx(),{...cancel,intentId:next.requestId});
  if(resolution==='expire')f.now=queued.intent.expiresAt;
  f.positions=[{symbol:'AAPL',qty:'1'}];
  await f.tick();
  const final=await read();
  assert.equal(final.status,{cancel:'canceled',expire:'expired',recover:'rejected'}[resolution]);
  if(resolution==='recover')assert.equal(final.errorCode,'POSITION_LIMIT');
  assert.equal(final.waitingForPosition,false);
  assert.equal(f.posts.length,1);
});

for(const faultAt of [1,2,3]) check('temporary account outage recovers on the next check without losing consent, read '+faultAt,async f=>{
  // The three reads cover account startup, pending review, and the final pre-POST check.
  await enqueueOrder(f.ctx(),order);
  const {store,clock,fetcher,env}=f.ctx();
  let reads=0;
  const flaky={...store,get:async(ns,key)=>{
    if(ns==='accounts'&&++reads===faultAt)throw new Error('Short storage outage');
    return store.get(ns,key);
  }};
  await assert.rejects(runAccountTick({store:flaky,ownerId,clock,env,fetcher,providers:f.providers}),{code:'ACCOUNT_READ_FAILED'});
  assert.equal((await connectionOf(f)).automationEnabled,true);
  assert.equal(f.posts.length,0);
  assert.equal((await f.row()).value.status,'pending');
  f.now+=15000;
  await f.tick();
  assert.equal((await f.row()).value.status,'accepted');
  assert.equal(f.posts.length,1);
});

check('control - ordinary Stop suppresses the next strategy tick',async f=>{
  await approve(f);
  await halt(f);
  await f.tick();
  assert.equal((await connectionOf(f)).automationEnabled,false);
  assert.equal(f.posts.length,0);
});

check('Retry of an already committed approval should preserve later Stop',async f=>{
  await approve(f);
  f.now+=100;
  await halt(f);
  const stopped=await connectionOf(f);
  assert.equal(stopped.automationEnabled,false);
  f.now+=100;
  // A delayed duplicate of the exact successful command. No new owner decision.
  await approve(f).catch(e=>{ if(e.code!=='CONSENT_CONFLICT')throw e; });
  const after=await connectionOf(f);
  await f.tick();
  assert.deepEqual([after.automationEnabled,f.posts.length],[false,0]);
});

check('control - an existing position before history suppresses the entry',async f=>{
  f.positions=[{symbol:'AAPL',qty:'1'}];
  await f.tick();
  assert.equal(f.posts.length,0);
});

check('The broker reports a new position before send. The flat-only crossover must stand down',async f=>{
  f.duringHistory=()=>{f.positions=[{symbol:'AAPL',qty:'1'}];};
  await f.tick();
  assert.equal(f.snapshots.length,2);
  assert.equal(f.posts.length,0);
});

check('control - a complete position snapshot blocks a buy above the position cap',async f=>{
  f.positions=[{symbol:'AAPL',qty:'50'}];
  await enqueueOrder(f.ctx(),order);
  const result=await f.dispatch();
  assert.equal(result.errorCode,'POSITION_LIMIT');
  assert.equal(f.posts.length,0);
});

check('A returned position with missing shares must not be valued at zero',async f=>{
  f.positions=[{symbol:'AAPL',market_value:'5000.00',side:'long'}];
  await enqueueOrder(f.ctx(),order);
  const result=await f.dispatch();
  assert.equal(result.errorCode, 'BROKER_POSITION_INVALID');
  assert.equal(f.posts.length,0);
});

check('A completed order with no filled quantity should remain under reconciliation',async f=>{
  await enqueueOrder(f.ctx(),order);
  await f.dispatch();
  const update={...f.latest,status:'filled',updated_at:new Date(f.now+50).toISOString()};
  delete update.filled_qty;
  await applyBrokerOrder(f.ctx(),await f.row(),update).catch(e=>{if(e.code!=='BROKER_EVENT_INVALID')throw e;});
  assert.notEqual((await f.row()).value.status, 'filled');
  f.now+=100;
  f.latest={...update,filled_qty:'1',filled_avg_price:'100',updated_at:new Date(f.now).toISOString()};
  await halt(f);
  const tick=await f.tick();
  assert.equal(tick.status,'completed');
  const final=(await f.row()).value;
  assert.deepEqual([final.status, final.filledQuantity],['filled','1']);
});

check('A stalled connection must not strand a reduction on another independent account',async f=>{
  await halt(f);
  f.positions=[{symbol:'AAPL',qty:'2'}];
  await enqueueOrder(f.ctx(),{...order,side:'sell',reduceOnly:true});
  const firstId='a-earlier-broker';
  await f.put('broker_connections',prefix+firstId,{...f.connection,id:firstId,accountId:'other-account',automationEnabled:false,
    token:encryptBrokerToken({accessToken:'other-unused-fixture'},ownerId,firstId,f.ctx().env,'paper')});
  const {store,env,fetcher,clock}=f.ctx();
  let failedReads=0, healthyAccountReads=0;
  const failures=[];
  for (let n=0;n<9;n++) {
    const stub=async(url,opts)=>{
      // Only the independent first mock account fails. All healthy reads
      // still use the regular fixture. Both fixtures use invented test IDs.
      if (url.endsWith('/account') && opts.headers.Authorization.endsWith('other-unused-fixture')) {
        failedReads++;
        return new Response(null,{status:503});
      }
      if(url.endsWith('/account')) healthyAccountReads++;
      return fetcher(url,opts);
    };
    try{await runAccountTick({store,env,fetcher:stub,ownerId,clock,providers:f.providers});}
    catch(e){failures.push(e.code);}
    f.now+=15000;
  }
  // When the separate connection recovers or is disconnected the order has aged out.
  await updateRecord(store,'broker_connections',prefix+firstId,ownerId,c=>({...c,status:'disconnected'}));
  await f.tick();
  const final=(await f.row()).value;
  assert.equal(failedReads,9);
  assert.ok(healthyAccountReads > 0);
  assert.deepEqual([...new Set(failures)],['BROKER_UNAVAILABLE']);
  assert.equal(final.status, 'accepted');
  assert.equal(f.posts.length,1);
});

check('control - the worker picks up a valid fill on the next tick',async f=>{
  await enqueueOrder(f.ctx(),order);
  await f.dispatch();
  f.now+=100;
  f.latest={...f.latest,status:'filled',filled_qty:'1',filled_avg_price:'100',updated_at:new Date(f.now).toISOString()};
  await halt(f);
  const tick=await f.tick();
  assert.equal(tick.status,'completed');
  assert.equal(tick.reconciled,1);
  assert.equal((await f.row()).value.filledQuantity,'1');
});

check('control - the working broker sends the manual reduction alone',async f=>{
  await halt(f);
  f.positions=[{symbol:'AAPL',qty:'2'}];
  await enqueueOrder(f.ctx(),{...order,side:'sell',reduceOnly:true});
  await f.tick();
  assert.deepEqual([f.posts.length,f.latest.side],[1,'sell']);
});

check('a broker-visible outstanding buy reserves the flat entry', async f => {
  f.openOrders = [{ id: 'existing-order', symbol: 'AAPL', side: 'buy', status: 'accepted', qty: '1', filled_qty: '0' }];
  await f.tick();
  assert.equal(f.posts.length, 0);
});

check('a new position still permits an independently confirmed manual addition within limits', async f => {
  f.positions = [{ symbol: 'AAPL', qty: '1' }];
  await enqueueOrder(f.ctx(),order);
  assert.equal((await f.dispatch()).status, 'accepted');
});

check('a malformed completed fill cannot silently drop the order out of reconciliation', async f => {
  await enqueueOrder(f.ctx(), {...order, quantity:'2'});
  await f.dispatch();
  for(const filled_qty of ['1','0',null,'']) {
    await assert.rejects(applyBrokerOrder(f.ctx(),await f.row(),{...f.latest,status:'filled',filled_qty}),{code:'BROKER_EVENT_INVALID'});
  }
  assert.equal((await f.row()).value.status, 'accepted');
});

check('a legacy filled row with zero quantity is corrected by a verified poll without resubmission', async f => {
  await enqueueOrder(f.ctx(),order);
  await f.dispatch();
  await halt(f);
  await f.put('order_intents',prefix+order.requestId,{...(await f.row()).value,status:'filled',filledQuantity:'0'});
  f.latest={...f.latest,status:'filled',filled_qty:'1',filled_avg_price:'100'};
  await f.tick();
  assert.equal((await f.row()).value.filledQuantity,'1');
  assert.equal(f.posts.length,1);
});

check('web consent requires the reviewed revision even on the first save', async f => {
  const submit = expectedAutomationRevision => handleIntegrations(f.ctx(), 'product-broker-consent', { ...consent, expectedAutomationRevision });
  for (const revision of [undefined, null, '0', -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(submit(revision), { code: 'CONSENT_CONFLICT' });
  }
  const approved = await submit(0);
  assert.equal(approved.connection.automationRevision, 1);
  await halt(f);
  const replay = await submit(0);
  assert.equal(replay.replayed, true);
  assert.equal(replay.connection.automationEnabled, false);
  assert.equal(replay.connection.automationRevision, 2);
});

check('a failed account and its alias share the dispatch lock and report the original connection', async f => {
  await halt(f);
  f.positions = [{ symbol: 'AAPL', qty: '2' }];
  await enqueueOrder(f.ctx(), { ...order, side: 'sell', reduceOnly: true });
  const id = 'a-earlier-alias';
  await f.put('broker_connections', prefix + id, { ...f.connection, id, automationEnabled: false,
    token: encryptBrokerToken({ accessToken: 'mock-alias' }, ownerId, id, f.ctx().env, 'paper') });
  const { store, env, fetcher, clock } = f.ctx();
  const errors = [];
  const worker = createDurableWorker({ store, env, clock, onError: e => errors.push(e), fetcher: (url, opts) =>
    opts.headers.Authorization.endsWith('mock-alias') && url.endsWith('/account')
      ? new Response(null, { status: 503 }) : fetcher(url, opts) });
  try {
    await worker.start();
    assert.deepEqual(errors, [{ ownerId, connectionId: id, code: 'BROKER_UNAVAILABLE' }]);
    assert.equal((await store.get('worker_health', 'executor')).value.status, 'degraded');
    assert.equal((await f.row()).value.status, 'pending');
    assert.equal(f.posts.length, 0);
  } finally { await worker.stop(); }
});

check('an unresolved sale on another connection for this account blocks duplicate reductions', async f => {
  await halt(f);
  f.positions = [{ symbol: 'AAPL', qty: '2' }];
  await enqueueOrder(f.ctx(), { ...order, side: 'sell', reduceOnly: true });
  await f.put('order_intents', prefix + 'old-sale', { ...(await f.row()).value, id: 'old-sale',
    connectionId: 'earlier-alias', status: 'unknown' });
  assert.equal((await f.dispatch()).errorCode, 'EXECUTION_UNRESOLVED');
  assert.equal(f.posts.length, 0);
});

check('a local accepted buy blocks another crossover before the broker lists the first order', async f => {
  await enqueueOrder(f.ctx(), order);
  assert.equal((await f.dispatch()).status, 'accepted');
  await f.tick();
  assert.equal(f.posts.length, 1);
});

check('an inconsistent broker POST acknowledgement reconciles without resubmission', async f => {
  await halt(f);
  f.postResponse = order => ({ ...order, status: 'filled', filled_qty: null });
  await enqueueOrder(f.ctx(), order);
  assert.equal((await f.dispatch()).status, 'unknown');
  f.latest = { ...f.latest, status: 'filled', filled_qty: '1' };
  await f.tick();
  assert.equal((await f.row()).value.status, 'filled');
  assert.equal(f.posts.length, 1);
});

check('a vanished legacy fill goes to manual review without creating a replacement order', async f => {
  await enqueueOrder(f.ctx(), order);
  await f.dispatch();
  const old = { ...(await f.row()).value, status: 'filled', filledQuantity: '0' };
  await f.put('order_intents', prefix + order.requestId, old);
  const row = await f.row();
  await reconcileIntent(f.ctx(), row, async () => null, f.connection);
  assert.equal((await f.row()).value.status, 'manual_review');
  assert.equal(f.posts.length, 1);
});

for (const [label, positions] of [
  ['duplicate', [{ symbol: 'AAPL', qty: '1' }, { symbol: 'AAPL', qty: '2' }]],
  ['unverified', [{ symbol: 'AAPL', qty: ['1'] }]],
  ['contradictory', [{ symbol: 'AAPL', qty: '1', side: 'short' }]],
  ['unidentified', [{ qty: '50' }]],
]) check(label + ' broker position rows cannot authorize an entry', async f => {
  f.positions = positions;
  await enqueueOrder(f.ctx(), order);
  const result = await f.dispatch();
  assert.ok(['BROKER_POSITION_INVALID', 'BROKER_SNAPSHOT_INVALID'].includes(result.errorCode));
  assert.equal(f.posts.length, 0);
});

const issue = async f => {
  await enqueueOrder(f.ctx(), order);
  const accepted = await f.dispatch();
  assert.equal(accepted.status, 'accepted');
};
const reserve = { id:'working-sell', symbol:'AAPL', side:'sell', qty:'2', filled_qty:'0', status:'accepted' };
for (const omitted of ['none','side','symbol','id']) {
  check('Existing sell reserves the entire holding even when the provider omits ' + omitted, async f => {
    await halt(f);
    f.positions = [{ symbol:'AAPL', qty:'2' }];
    const outstanding = {...reserve};
    delete outstanding[omitted];
    f.openOrders = [outstanding];
    await enqueueOrder(f.ctx(), {...order,side:'sell',quantity:'2',reduceOnly:true});
    const result = await f.dispatch();
    assert.equal(result.status,'rejected');
    assert.equal(f.posts.length,0);
  });
}
for (const mismatch of [false,true]) {
  check('Cancel checks the broker lookup identity, mismatch=' + mismatch, async f => {
    await issue(f);
    if(mismatch)f.latest={ ...f.latest,id:'different-working-order',client_order_id:'another-request',symbol:'MSFT' };
    let outcome;
    try {outcome=(await cancelOrder(f.ctx(),cancel)).intent.status;}
    catch(e) {outcome=e.code;}
    assert.equal(outcome,mismatch?'BROKER_EVENT_INVALID':'pending_cancel');
    assert.deepEqual(f.deleted??[],mismatch?[]:['orders/fixture-accepted']);
    assert.equal((await f.row()).value.status,mismatch?'accepted':'pending_cancel');
  });
}

for (const fractional of [false,true]) {
  check('An independent manual reduction survives an earlier account with fractional holding=' + fractional, async f=>{
    await halt(f);
    f.positions=[{symbol:'AAPL',qty:'2'}];
    await enqueueOrder(f.ctx(),{...order,side:'sell',reduceOnly:true});
    const first='a-earlier-broker', firstAccount='other-account';
    await f.put('broker_connections', prefix+first, {...f.connection,id:first,accountId:firstAccount,automationEnabled:true,
      token:encryptBrokerToken({accessToken:'other-fixture'},ownerId,first,f.ctx().env,'paper')});
    await f.put('strategies',prefix+strategy.id,{...strategy,connectionId:first});
    f.bars=barsFor('sell');
    const {store,env,fetcher,clock}=f.ctx();
    let healthyReads=0, healthyPosts=0, otherPosts=0;
    const stub=async(url,opts)=>{
      const other=opts.headers.Authorization.endsWith('other-fixture');
      if (other && url.endsWith('/account'))return Response.json({id:firstAccount,currency:'USD',status:'ACTIVE',buying_power:'10000',equity:'10000',last_equity:'10000'});
      if (other && url.endsWith('/positions'))return Response.json([{symbol:'AAPL',qty:fractional?'0.5':'1'}]);
      if(!other && url.endsWith('/account'))healthyReads++;
      if(opts.method==='POST'){
        if(other) {
          otherPosts++;
          return Response.json({...JSON.parse(opts.body),id:'other-order-001',status:'accepted',
            updated_at:new Date(f.now).toISOString(),filled_qty:'0'});
        }
        healthyPosts++;
      }
      return fetcher(url,opts);
    };
    const errors=[];
    for(let n=0;n<9;n++) {
      try{await runAccountTick({store,env,clock,ownerId,providers:f.providers,fetcher:stub});}
      catch(e){ errors.push(e.code); }
      if(healthyPosts)break;
      f.now+=15000;
    }
    await updateRecord(store,'broker_connections',prefix+first,ownerId,c=>({...c,status:'disconnected'}));
    if(!healthyPosts)await f.tick();
    const final=(await f.row()).value.status;
    assert.deepEqual(errors,[]);
    assert.equal(otherPosts,fractional?0:1);
    assert.ok(healthyReads>0);
    assert.equal(final,'accepted');
    assert.equal(healthyPosts,1);
  });
}

for (const delayed of [false,true]) {
  check('An older overlapping refresh cannot overwrite a more recent broker position, overlap='+delayed, async f=>{
    const old=f.ctx(), start=old.now;
    let release,arrived;
    const waiting=new Promise(ok=>arrived=ok);
    const resume=new Promise(ok=>release=ok);
    const refresh=syncBroker({...old,fetcher:async(url,opts)=>{
      if(url.endsWith('/positions')){
        arrived();await resume;
        return Response.json([]);
      }
      return old.fetcher(url,opts);
    }},connectionId);
    await waiting;
    if(!delayed){release();await refresh;}
    f.now+=1000;
    f.positions=[{symbol:'AAPL',qty:'3'}];
    await syncBroker(f.ctx(),connectionId);
    if(delayed){release();await refresh.catch(e=>{if(e.code!=='CONCURRENT_UPDATE')throw e;});}
    const c=(await f.store.get('broker_connections',prefix+connectionId)).value;
    assert.deepEqual([c.lastSyncAt-start,c.positions[0]?.quantity],[1000,'3']);
  });
}

for (const delayed of [false, true]) {
  check('An immediately filled manual buy cannot be repeated by a flat-only crossover in the same tick, position lag='+delayed,async f=>{
    // Simulate a broker where the order response precedes its holdings read model.
    // There are no intervening sells and the mock broker retains inventory.
    await enqueueOrder(f.ctx(),order);
    const {store,env,clock,fetcher}=f.ctx();
    const fills=[];
    let shares=0;
    const broker=async(url,opts)=>{
      if (opts.method==='POST') {
        const body=JSON.parse(opts.body);
        assert.equal(body.side,'buy');
        shares+=Number(body.qty);
        fills.push({qty:body.qty,symbol:body.symbol});
        if (!delayed) f.positions=[{symbol:body.symbol,qty:String(shares)}];
        return Response.json({...body,id:'order-result-'+shares,status:'filled',filled_qty:body.qty,
          filled_avg_price:'100',updated_at:new Date(f.now).toISOString()});
      }
      return fetcher(url,opts);
    };
    await runAccountTick({store,env,ownerId,fetcher:broker,clock,providers:f.providers});
    assert.equal(fills.length,1);
    assert.equal((await f.row()).value.status,'filled');
    assert.equal(shares,1);
  });
}

check('a mismatch in a single order field never authorizes a cancellation', async f => {
  await enqueueOrder(f.ctx(), { ...order, type: 'limit', limitPrice:'101.50' });
  assert.equal((await f.dispatch()).status, 'accepted');
  const accepted = f.latest;
  for (const bad of [{id:'wrong-id-001'}, {client_order_id:'wrong-client'}, {side:'sell'}, {symbol:'MSFT'},
    {qty:'2'}, {limit_price:'102'}, {type:'market'}, {time_in_force:'gtc'}, {replaced_by:'new-order-001'}]) {
    f.latest = {...accepted, ...bad};
    await assert.rejects(cancelOrder(f.ctx(), cancel), {code:bad.replaced_by ? 'BROKER_ORDER_UNRESOLVED' : 'BROKER_EVENT_INVALID'});
  }
  assert.equal(f.deleted, undefined);
  f.latest = {...accepted,limit_price:'101.5'};
  assert.equal((await cancelOrder(f.ctx(),cancel)).intent.status,'pending_cancel');
  assert.equal(f.deleted.length,1);
});

check('a malformed nested reservation cannot authorize a reduction', async f => {
  f.positions = [{symbol:'AAPL',qty:'2'}];
  const leg = {...reserve};
  delete leg.side;
  f.openOrders = [{id:'parent-order',symbol:'AAPL',side:'buy',status:'filled',qty:'2',filled_qty:'2',legs:[leg]}];
  await enqueueOrder(f.ctx(), {...order,side:'sell',reduceOnly:true});
  assert.equal((await f.dispatch()).errorCode,'BROKER_EVENT_INVALID');
  assert.equal(f.posts.length,0);
});

check('a different broker order cannot erase the local sell reservation by sharing a client ID', async f => {
  f.positions = [{symbol:'AAPL',qty:'2'}];
  f.openOrders = [{...reserve, symbol:'MSFT', client_order_id:'other-client'}];
  await enqueueOrder(f.ctx(), {...order,side:'sell',reduceOnly:true});
  await f.put('order_intents',prefix+'local-sale',{...(await f.row()).value,id:'local-sale',status:'accepted',
    clientOrderId:'other-client',brokerOrderId:'local-order-id',quantity:'2'});
  assert.equal((await f.dispatch()).errorCode,'BROKER_EVENT_INVALID');
  assert.equal(f.posts.length,0);
});

check('a supported automatic sell can only use whole shares from a fractional position', async f => {
  f.bars = barsFor('sell');
  f.positions = [{symbol:'AAPL',qty:'1.99999999'}];
  await f.put('strategies',prefix+strategy.id,{...strategy,quantity:'3'});
  await f.tick();
  assert.deepEqual([f.posts.length,f.latest.side,f.latest.qty],[1,'sell','1']);
});

for (const outcome of ['success', 'revoked']) check('a late ' + outcome + ' refresh within one millisecond loses to a newer read', async f => {
  const ctx=f.ctx(), gate=Promise.withResolvers(), started=Promise.withResolvers();
  const first=syncBroker({...ctx, fetcher:async(url, opts)=>{
    if (url.endsWith('/positions')) {
      started.resolve();
      await gate.promise;
      return outcome === 'success' ? Response.json([]) : new Response(null,{status:401});
    }
    return ctx.fetcher(url,opts);
  }},connectionId);
  await started.promise;
  f.positions=[{symbol:'AAPL',qty:'7'}];
  await syncBroker(f.ctx(),connectionId);
  gate.resolve();
  await assert.rejects(first, {code:'CONCURRENT_UPDATE'});
  const saved=await connectionOf(f);
  assert.deepEqual([saved.status,saved.automationEnabled,saved.positions[0].quantity],['connected',true,'7']);
});

for (const [name,change,expected] of [
  ['a partial buy later cancelled', {status:'canceled',quantity:'2'},0],
  ['a confirmed buy through an alias', {connectionId:'linked-alias'},0],
  ['a buy in another account', {connectionId:'another',accountId:'unrelated'},1],
  ['a prior-day fill', {brokerUpdatedAt:monday-86400000,createdAt:monday-86400000},1],
  ['another symbol', {symbol:'MSFT'},1],
]) check('flat-only entry after worker restart considers '+name, async f => {
  await f.put('order_intents',prefix+'old-fill',{id:'old-fill',connectionId,accountId:f.connection.accountId,
    clientOrderId:'prior-order',symbol:'AAPL',mode:'paper',side:'buy',quantity:'1',filledQuantity:'1',
    status:'filled',brokerUpdatedAt:monday-1000,createdAt:monday-2000,...change});
  await f.tick();
  assert.equal(f.posts.length,expected);
});

for (const offset of [-20, 0, 20]) check('fill ordering survives partial-sale cancellation, sell offset ' + offset, async f => {
  const basic = { connectionId, accountId:f.connection.accountId, mode:'paper', symbol:'AAPL',
    createdAt:monday-1000, filledQuantity:'1' };
  await f.put('order_intents',prefix+'past-buy',{ ...basic,id:'past-buy',clientOrderId:'client-buy',
    status:'filled',side:'buy',quantity:'1',brokerUpdatedAt:monday-100 });
  const sale={ ...basic,id:'past-sale',brokerOrderId:'broker-sale',clientOrderId:'client-sale',
    status:'partially_filled',side:'sell',quantity:'2',brokerUpdatedAt:monday-100+offset,
    firstFillAt:monday-100+offset,lastFillAt:monday-100+offset };
  await f.put('order_intents',prefix+sale.id,sale);
  await applyBrokerOrder(f.ctx(),await f.store.get('order_intents',prefix+sale.id),{
    id:sale.brokerOrderId,client_order_id:sale.clientOrderId,side:'sell',symbol:'AAPL',qty:'2',
    status:'canceled',filled_qty:'1',updated_at:new Date(monday-10).toISOString()
  });
  await f.tick();
  assert.equal(f.posts.length,offset>0?1:0);
});
