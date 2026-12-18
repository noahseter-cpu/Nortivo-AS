import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createLocalStore } from '../netlify/terminal/store-local.mjs';
import { createOwnerGrant } from '../netlify/product/owner.mjs';
import { requireEntitlement } from '../netlify/product/entitlements.mjs';
import { change } from '../netlify/product/providers-core.mjs';
import { cryptoAction, startCryptoClock, tickCryptoPaper } from '../netlify/product/crypto-paper.mjs';

const BASE = Date.parse('2026-12-12T17:00:00Z');
const STEP = 300_000;
const stamp = i => new Date(BASE + i * STEP).toISOString();
const pro = { emailVerified: true, billing: { tier: 'pro', paidUntil: BASE + 600 * STEP } };
const market = { pair: 'BTC-USD', interval: '5m' };
const start = (overrides = {}) => ({
  operation: 'start', ...market, strategy: 'breakout', paperOnly: true, requestId: randomUUID(), ...overrides,
});
const stop = runId => ({ operation: 'stop', runId, requestId: randomUUID() });

// Two successive breakouts. The first opportunity is already underway when
// the paper job starts, the second can fill at +1. A gap through the stop follows.
function candles(end) {
  return Array.from({length: 300}, (_, offset) => {
    const time = end - offset * STEP, i = (time - BASE) / STEP;
    const close = i < -1 ? 120 + i * .1 : 98;
    const row = i === -1 ? [119.65, 120.65, 119.85, 120.50, 20]
      : i === 0 ? [120.25, 121.30, 120.45, 121.15, 30]
      : i === 1 ? [120.90, 121.50, 121.10, 121.20, 10]
      : i === 2 ? [97, 100, 99, 98, 10] : [close - .75, close + .45, close, close, 10];
    return [time / 1000, ...row];
  });
}

async function desk(t) {
  const db = await createLocalStore(':memory:');
  t.after(() => db.close());
  const store = db.product;
  const state = { now: BASE + 10_000, requests: 0 };
  const ctx = {
    store, clock: () => state.now,
    env: { TERMINAL_LOCAL: 'true', PRODUCT_CRYPTO_FEED: 'fixture' },
    async fetcher(address, options) {
      state.requests++;
      const url = new URL(address);
      assert.equal(url.origin, 'https://api.exchange.coinbase.com');
      assert.equal(url.pathname, '/products/BTC-USD/candles');
      assert.equal(options.method, 'GET');
      assert.deepEqual(options.headers, { Accept: 'application/json' });
      assert.equal(url.searchParams.get('granularity'), '300');
      const response = await state.onFetch?.();
      return response ?? Response.json(candles(Date.parse(url.searchParams.get('end'))));
    },
  };
  async function user(initial = pro) {
    const id = randomUUID(), key = 'crypto-paper:' + id;
    async function set(account) {
      const row = await store.get('accounts', id);
      assert.equal((await store.transact([change('accounts', id, id, row, account)])).status, 'applied');
    }
    await set(initial);
    async function action(body) {
      const account = (await store.get('accounts', id)).value;
      return cryptoAction({
        ...ctx, user: { id, kind: 'user' }, account, now: state.now, method: body ? 'POST' : 'GET',
        requireFeature: feature => requireEntitlement(account, feature, state.now),
        rate: async (bucket, owner) => { assert.equal(bucket, 'crypto-paper'); assert.equal(owner, id); },
      }, body);
    }
    return { id, set, action, row: () => store.get('jobs', key) };
  }
  const next = count => { state.now = BASE + count * STEP + 1000; };
  const tick = () => tickCryptoPaper({ ...ctx });
  return { state, user, store, next, tick, ctx };
}

test('paper research has no orders, position or job side effects and refuses live execution', async t => {
  const { state, user, store } = await desk(t);
  const u = await user();
  await assert.rejects(u.action(start({ paperOnly: false })), { code: 'INVALID_SIMULATION' });
  await assert.rejects(u.action(start({ strategy: 'leveraged' })), { code: 'INVALID_SIMULATION' });
  await assert.rejects(u.action({ operation: 'live' }), { code: 'INVALID_SIMULATION' });
  await assert.rejects(u.action(start({ brokerId: randomUUID() })), { code: 'INVALID_SIMULATION' });
  await assert.rejects(u.action({ operation: 'backtest', ...market, bars: [] }), { code: 'INVALID_SIMULATION' });
  assert.equal(state.requests, 0);
  const result = await u.action({ operation: 'backtest', requestId: randomUUID(), ...market });
  assert.equal(result.mode, 'backtest');
  assert.equal(result.executionEligible, false);
  assert.equal(result.comparisons.length, 4);
  assert.deepEqual(await u.action(), { mode: 'paper', executionEligible: false, run: null });
  for (const ns of ['jobs', 'order_intents', 'broker_connections', 'broker_events', 'strategies']) {
    assert.deepEqual(await store.list(ns), []);
  }
});

test('concurrent starts, receipts and run IDs protect the persisted job from stale edits', async t => {
  const { user, state, tick, next } = await desk(t);
  const u = await user();
  const requests = [start(), start()];
  const outcomes = await Promise.allSettled(requests.map(body => u.action(body)));
  const winner = outcomes.findIndex(o => o.status === 'fulfilled');
  assert.notEqual(winner, -1);
  assert.equal(outcomes[1 - winner].reason.code, 'PAPER_CONFLICT');
  const result = outcomes[winner].value;
  assert.deepEqual(await u.action(requests[winner]), result);
  await assert.rejects(u.action({ ...requests[winner], strategy: 'trend' }), { code: 'PAPER_CONFLICT' });
  await assert.rejects(u.action(start({ runId: result.run.id })), { code: 'PAPER_CONFLICT' });
  await assert.rejects(u.action(stop(randomUUID())), { code: 'PAPER_CONFLICT' });
  const halt = stop(result.run.id);
  const ended = await u.action(halt);
  assert.equal(ended.run.status, 'stopped');
  assert.equal(ended.run.nextCheck, null);
  assert.deepEqual(await u.action(halt), ended);
  next(3);
  assert.deepEqual(await tick(), { due: 0, failed: 0 });
  assert.equal(state.requests, 1);
  const fresh = await u.action(start({ runId: result.run.id }));
  assert.notEqual(fresh.run.id, result.run.id);
  await assert.rejects(u.action(stop(result.run.id)), { code: 'PAPER_CONFLICT' });
  await u.action(halt);
  assert.deepEqual(await u.action(), fresh);
});

test('worker catches up once per completed bar, never before start or twice across workers', async t => {
  const { user, store, next, state, tick } = await desk(t);
  const u = await user();
  const result = await u.action(start());
  assert.equal(result.run.nextCheck, stamp(1));
  assert.equal(result.executionEligible, false);
  assert.deepEqual(await tick(), { due: 0, failed: 0 });
  next(1);
  assert.deepEqual(await tick(), { due: 1, failed: 0 });
  const firstClose = (await u.action()).run;
  assert.equal(firstClose.lastSignal.signal, 'entry');
  assert.deepEqual(firstClose.fills, []);
  assert.equal(firstClose.asOf, stamp(1));
  next(3);
  const before = await u.row();
  await Promise.all([tick(), tick()]);
  const row = await u.row();
  assert.equal(row.version, before.version + 1);
  assert.equal(row.value.ledger.steps, 2);
  const run = (await u.action()).run;
  assert.deepEqual(run.fills.map(f => [f.side, f.reason, f.barTime]), [
    ['buy', 'next_open', stamp(1)], ['sell', 'gap_stop', stamp(2)],
  ]);
  assert.ok(run.fills[1].price < 99);
  assert.ok(run.stats.fees > 0 && run.stats.slippage > 0);
  assert.equal(run.stats.closedTrades, 1);
  assert.equal(run.asOf, stamp(3));
  assert.equal(run.nextCheck, stamp(4));
  assert.deepEqual(await tick(), { due: 0, failed: 0 });
  assert.equal(state.requests, 3);
  assert.deepEqual(await store.list('order_intents'), []);
  assert.deepEqual(await store.list('broker_connections'), []);
});

test('paper ledgers are owner-scoped and workers stop using data when access ends', async t => {
  const { user, state, next, tick } = await desk(t);
  const owner = await user({ emailVerified: true, access: createOwnerGrant(BASE) });
  const paid = await user({ ...pro, billing: { ...pro.billing, paidUntil: BASE + STEP } });
  const free = await user({ emailVerified: true });
  await assert.rejects(free.action(start()), { code: 'UPGRADE_REQUIRED' });
  await assert.rejects(free.action({ operation: 'backtest', ...market }), { code: 'UPGRADE_REQUIRED' });
  assert.equal(state.requests, 0);
  const req = start();
  const a = await owner.action(req);
  assert.equal((await paid.action()).run, null);
  const b = await paid.action(req);
  assert.notEqual(a.run.id, b.run.id);
  await assert.rejects(paid.action(stop(a.run.id)), { code: 'PAPER_CONFLICT' });
  next(2);
  assert.deepEqual(await tick(), { due: 2, failed: 0 });
  assert.equal((await paid.action()).run.status, 'access_ended');
  assert.equal((await owner.action()).run.fills.length, 1);
  assert.equal((await free.action()).run, null);
  await owner.set({ ...pro, deletionRequest: { requested: true } });
  next(3);
  await tick();
  assert.equal((await owner.action()).run.status, 'access_ended');
  assert.equal(state.requests, 2);
  assert.equal((await paid.action(stop(b.run.id))).run.status, 'stopped');
});

test('a pending read cannot overwrite a manual stop or advance after account disablement', async t => {
  const { user, state, tick, next } = await desk(t);
  const u = await user(), v = await user();
  const { run } = await u.action(start());
  await v.action(start());
  state.onFetch = async () => {
    await u.action(stop(run.id));
    await v.set({ ...pro, disabled: true });
  };
  next(3);
  assert.deepEqual(await tick(), { due: 2, failed: 0 });
  assert.equal((await u.action()).run.status, 'stopped');
  assert.equal((await v.action()).run.status, 'access_ended');
  for (const account of [u, v]) assert.equal((await account.row()).value.lastClose, BASE);
});

test('rate limits leave the cursor intact and history gaps end the run without invented trades', async t => {
  const { user, state, next, tick } = await desk(t);
  const u = await user();
  await u.action(start());
  next(3);
  state.onFetch = () => new Response(null, { status: 429, headers: { 'Retry-After': '60' } });
  assert.deepEqual(await tick(), { due: 1, failed: 1 });
  assert.equal((await u.action()).run.asOf, stamp(0));
  state.onFetch = undefined;
  state.now += 60_000;
  assert.deepEqual(await tick(), { due: 1, failed: 0 });
  const { run } = await u.action();
  assert.equal(run.fills.length, 2);
  next(300);
  await tick();
  const gap = (await u.action()).run;
  assert.equal(gap.status, 'history_gap');
  assert.deepEqual(gap.fills, run.fills);
  assert.equal(gap.nextCheck, null);
});

test('the clock checks due simulations immediately, serializes ticks and supports shutdown', async t => {
  const { ctx, user, state, next } = await desk(t);
  const u = await user();
  await u.action(start());
  next(2);
  let onTick, stopped = false;
  const seen = Promise.withResolvers(), release = Promise.withResolvers();
  state.onFetch = async () => { seen.resolve(); await release.promise; };
  t.mock.method(globalThis, 'setInterval', (fn, ms) => {
    assert.equal(ms, 30_000);
    onTick = fn;
    return { id: 'timer' };
  });
  t.mock.method(globalThis, 'clearInterval', () => { stopped = true; });
  const errors = [];
  const shutdown = startCryptoClock(ctx, error => errors.push(error));
  await seen.promise;
  await onTick();
  assert.equal(state.requests, 2);
  release.resolve();
  await new Promise(resolve => setImmediate(resolve));
  shutdown();
  assert.equal(stopped, true);
  assert.equal((await u.action()).run.asOf, stamp(2));
  assert.deepEqual(errors, []);
});

test('one shared candle series yields separate cost vetoes and drawdown halts', async t => {
  const { user, state, next, tick } = await desk(t);
  const guarded = await user(), expensive = await user();
  await guarded.action(start({ config: { maxDrawdownPct: 1 } }));
  await expensive.action(start({ config: { feeBps: 250 } }));
  next(1);
  await tick();
  assert.equal((await guarded.action()).run.lastSignal.signal, 'entry');
  assert.equal((await expensive.action()).run.lastSignal.veto, 'costs');
  next(5);
  assert.deepEqual(await tick(), { due: 2, failed: 0 });
  const halted = (await guarded.action()).run;
  assert.equal(halted.status, 'drawdown_limit');
  assert.equal(halted.stats.halted, true);
  assert.equal(halted.asOf, stamp(3));
  assert.equal(halted.nextCheck, null);
  const skipped = (await expensive.action()).run;
  assert.deepEqual(skipped.fills, []);
  assert.equal(skipped.status, 'running');
  assert.equal(skipped.asOf, stamp(5));
  assert.equal(state.requests, 3);
});

test('start rechecks account access after history arrives before creating the job', async t => {
  const { user, state, store } = await desk(t);
  const u = await user();
  state.onFetch = () => u.set({ ...pro, disabled: true });
  await assert.rejects(u.action(start()), { code: 'UPGRADE_REQUIRED' });
  assert.equal(await u.row(), null);
  assert.deepEqual(await store.list('receipts', { ownerId: u.id }), []);
});

test('the worker cannot silently splice a new feed into a persisted paper ledger', async t => {
  const { user, store, tick, next } = await desk(t);
  const u = await user();
  await u.action(start());
  const row = await u.row();
  await store.transact([change('jobs', row.key, u.id, row, { ...row.value, source: 'Retired fixture' })]);
  next(4);
  await tick();
  const { run } = await u.action();
  assert.equal(run.status, 'source_changed');
  assert.equal(run.nextCheck, null);
  assert.deepEqual(run.fills, []);
});

test('a later revision cannot turn a recorded wait into a retroactive entry', async t => {
  const {user,next,tick,state}=await desk(t);
  const u=await user();
  await u.action(start());
  next(1);
  const revised=candles(BASE+STEP);
  revised[1][5]=5;
  state.onFetch=()=>Response.json(revised);
  await tick();
  assert.equal((await u.action()).run.lastSignal.veto,'low_volume');
  next(2);
  state.onFetch=null;
  await tick();
  assert.deepEqual((await u.action()).run.fills,[]);
});

test('a renewal between ticks must cover every replayed minute, including the period boundary',async t=>{
  const {user,next,tick,state}=await desk(t);
  const initial={...pro,billing:{...pro.billing,paidUntil:BASE+STEP}};
  const contiguous=await user(initial),lapsed=await user(initial),unknown=await user(initial);
  for(const u of [contiguous,lapsed,unknown])await u.action(start());
  next(3);
  await contiguous.set({...pro,billing:{...pro.billing,currentPeriodStart:BASE+STEP}});
  await lapsed.set({...pro,billing:{...pro.billing,currentPeriodStart:BASE+STEP+1}});
  await unknown.set(pro);
  const before=state.requests;
  assert.deepEqual(await tick(),{due:3,failed:0});
  assert.equal(state.requests-before,1);
  assert.equal((await contiguous.action()).run.fills.length,2);
  for(const u of [lapsed,unknown]){
    const {run}=await u.action();
    assert.equal(run.status,'access_ended');
    assert.equal(run.asOf,stamp(0));
    assert.deepEqual(run.fills,[]);
  }
});

test('access expiring during a throttled read still ends the original job',async t=>{
  const {user,next,tick,state}=await desk(t);
  const u=await user({...pro,billing:{...pro.billing,paidUntil:BASE+3*STEP}});
  await u.action(start());
  next(2);
  state.onFetch=()=>{next(3);return new Response(null,{status:429});};
  assert.deepEqual(await tick(),{due:1,failed:1});
  assert.equal((await u.action()).run.status,'access_ended');
  await u.set(pro);
  next(4);
  assert.deepEqual(await tick(),{due:0,failed:0});
  assert.deepEqual((await u.action()).run.fills,[]);
});

test('backtest checks the current account after the provider read',async t=>{
  const {user,state}=await desk(t);
  const u=await user();
  state.onFetch=async()=>{await u.set({...pro,disabled:true});};
  await assert.rejects(u.action({operation:'backtest',...market}),{code:'UPGRADE_REQUIRED'});
  assert.equal(await u.row(),null);
});

test('a saved signal needs only 54 earlier bars to compute the next 55-bar signal',async t=>{
  const {user,next,tick}=await desk(t);
  const u=await user();
  await u.action(start());
  // 299 completed bars. With a 245-bar lag the first pending bar is index 54.
  next(245);
  await tick();
  const {run}=await u.action();
  assert.equal(run.status,'running');
  assert.equal(run.asOf,stamp(245));
  assert.equal(run.fills.length,2);
  next(491);
  await tick();
  const gap=(await u.action()).run;
  assert.equal(gap.status,'history_gap');
  assert.deepEqual(gap.fills,run.fills);
});

test('an early unpaid renewal cannot preempt the currently paid access window',async t=>{
  const {user,next,tick}=await desk(t);
  const existing=await user({...pro,billing:{tier:'pro',paidFrom:BASE-STEP,paidUntil:BASE+3*STEP}});
  await existing.action(start());
  const renewal={...pro,billing:{tier:'pro',paidFrom:BASE-STEP,paidUntil:BASE+3*STEP,currentPeriodStart:BASE+3*STEP}};
  await existing.set(renewal);
  const fresh=await user(renewal);
  next(1);
  await fresh.action(start());
  next(2);
  await tick();
  for(const u of [existing,fresh])assert.equal((await u.action()).run.status,'running');
  assert.equal((await existing.action()).run.fills.length,1);
  next(3);
  await tick();
  for(const u of [existing,fresh]){
    const {run}=await u.action();
    assert.equal(run.status,'access_ended');
    assert.equal(run.asOf,stamp(2));
  }
});

for(const op of ['start','backtest'])test('a candle boundary during the last account read invalidates '+op,async t=>{
  const {user,state,store,next}=await desk(t);
  const u=await user();
  const get=store.get.bind(store);
  t.mock.method(store,'get',async(...args)=>{
    const row=await get(...args);
    if(args[0]==='accounts'&&state.requests)next(1);
    return row;
  });
  const body=op==='start'?start():{operation:'backtest',...market};
  await assert.rejects(u.action(body),{code:'PROVIDER_STALE'});
  assert.equal(await u.row(),null);
});

for (const operation of ['start','stop']) {
  for (const pause of ['receipts','write']) test('overlapping paper '+operation+' retries at '+pause+' return one committed result', async t=>{
    const {user,ctx,store}=await desk(t);
    const u=await user();
    const body=operation==='start'?start():stop((await u.action(start())).run.id);
    const blocked=Promise.withResolvers(),resume=Promise.withResolvers();
    let delayed=false;
    async function delayOnce(){
      if(delayed)return;
      delayed=true;
      blocked.resolve();
      await resume.promise;
    }
    ctx.store={...store,
      async get(ns,key){
        if(ns==='receipts'&&pause==='receipts')await delayOnce();
        return store.get(ns,key);
      },
      async transact(changes){
        if(pause==='write'&&changes.some(c=>c.ns==='receipts'))await delayOnce();
        return store.transact(changes);
      },
    };
    const earlier=u.action(body);
    await blocked.promise;
    const committed=await u.action(body).finally(resume.resolve);
    assert.deepEqual(await earlier,committed);
    assert.deepEqual(await u.action(),committed);
    assert.equal((await u.row()).version,operation==='start'?1:2);
  });
}

test('a paid future downgrade preserves the active paper run only until Pro coverage ends',async t=>{
  const {user,next,tick}=await desk(t);
  const end=BASE+2*STEP;
  const account=await user({emailVerified:true,billing:{
    tier:'portfolio',paidFrom:end,paidUntil:end+86400000,
    priorPaidPeriods:[{tier:'pro',paidFrom:BASE-STEP,paidUntil:end}],
  }});
  const first=await account.action(start());
  assert.equal(first.run.status,'running');
  next(1);
  await tick();
  assert.equal((await account.action()).run.status,'running');
  next(2);
  await tick();
  assert.equal((await account.action()).run.status,'access_ended');
});

for(const phase of ['start','advance'])test('a disabled account cannot commit a paper '+phase+' after the final read',async t=>{
  const {user,store,tick,next}=await desk(t);
  const u=await user();
  if(phase==='advance')await u.action(start());
  const transact=store.transact.bind(store);
  let changed=false;
  store.transact=async changes=>{
    if(!changed&&changes.some(c=>c.ns==='jobs')){
      changed=true;
      await u.set({...pro,disabled:true});
    }
    return transact(changes);
  };
  if(phase==='start'){
    await assert.rejects(u.action(start()),{code:'PAPER_CONFLICT'});
    assert.equal(await u.row(),null);
    assert.equal((await store.list('receipts',{ownerId:u.id})).length,0);
  }else{
    const before=(await u.row()).value;
    next(3);
    await tick();
    const after=(await u.row()).value;
    assert.equal(after.lastClose,before.lastClose);
    assert.deepEqual(after.ledger,before.ledger);
    assert.equal(after.status,'access_ended');
  }
  assert.equal(changed,true);
});

test('ordinary paper work never rewrites the account or its billing version',async t=>{
  const {user,store,tick,next}=await desk(t);
  const u=await user(),before=await store.get('accounts',u.id);
  await u.action(start());
  next(3);
  await tick();
  assert.ok((await u.row()).value.lastClose>BASE);
  assert.deepEqual(await store.get('accounts',u.id),before);
});

test('shutdown during a paper candle read leaves its ledger unchanged and prevents further ticks',async t=>{
  const {ctx,user,state,next}=await desk(t);
  const u=await user();
  await u.action(start());
  const before=await u.row();
  next(2);
  const entered=Promise.withResolvers(),resume=Promise.withResolvers();
  state.onFetch=async()=>{entered.resolve();await resume.promise;};
  let scheduled;
  t.mock.method(globalThis,'setInterval',fn=>{scheduled=fn;return 1;});
  t.mock.method(globalThis,'clearInterval',()=>{});
  const errors=[];
  const shutdown=startCryptoClock(ctx,error=>errors.push(error));
  await entered.promise;
  shutdown();
  resume.resolve();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(await u.row(),before);
  next(3);
  await scheduled();
  assert.equal(state.requests,2);
  assert.deepEqual(errors,[]);
});
