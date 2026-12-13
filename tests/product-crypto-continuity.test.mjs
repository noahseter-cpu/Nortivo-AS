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

import {compareCrypto} from '../netlify/product/crypto-engine.mjs';
for (const inactiveFirst of [true,false]) {
  test((inactiveFirst?'Control - expired account first':'Active account first')+' | 429 must not defer an expired paper job',async t=>{
    const {store,user,tick,state,next}=await desk(t);
    const users=[await user(),await user()];
    for (const u of users) await u.action(start());
    const rows=await store.list('jobs',{prefix:'crypto-paper:'});
    const expired=users.find(u=>u.id===rows[inactiveFirst?0:1].ownerId);
    await expired.set({...pro,billing:{tier:'pro',paidUntil:BASE+STEP}});
    state.onFetch=()=>new Response('',{status:429,headers:{'Retry-After':'60'}});
    next(2);
    const cycle=await tick();
    const after=(await expired.action()).run;
    state.onFetch=undefined;
    next(3);
    await expired.set(pro);
    await tick();
    const recovered=(await expired.action()).run;
    t.diagnostic(JSON.stringify({cycle,after:after.status,renewed:recovered.status,lapse:[stamp(1),new Date(state.now).toISOString()],fills:recovered.fills}));
    assert.deepEqual([after.status,recovered.status,recovered.fills.length],['access_ended','access_ended',0]);
  });
}
for(const price of [89.99,90,90.01]){
  test((price===90?'':'Control - ')+'breakout replay at '+price+' with 10% drawdown limit',t=>{
    const config={initialCash:1000,feeBps:0,slippageBps:0,riskBps:100,maxExposurePct:100,maxDrawdownPct:10};
    const bars=Array.from({length:112},(_,i)=>{
      const p=i<55?99.3+i*.005:i<57?100:price;
      return {time:BASE+i*STEP,open:p,low:i===55?99.53125:p-.25,high:i===55?100.03125:p+.25,close:p,volume:i===55?200:100};
    });
    const result=compareCrypto({...market,source:'fixture',intervalMs:STEP,bars},config,BASE+bars.length*STEP);
    const {net,fills,warnings}=result.comparisons.find(x=>x.strategy==='breakout');
    t.diagnostic(JSON.stringify({net,fills,warnings}));
    assert.equal(net.equity,Math.round(10*price*100)/100);
    assert.equal(net.halted,price<=90);
  });
}
