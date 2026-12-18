// In-memory customer, subscription and event fixtures. No payment or network calls.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createLocalStore} from '../netlify/terminal/store-local.mjs';
import {billingAt,deriveEntitlements} from '../netlify/product/entitlements.mjs';
import {handleBilling, processStripeEvent} from '../netlify/product/billing.mjs';

const USER='00000000-0000-4000-8000-000000000501';
const NOW=Date.parse('2026-11-17T17:00:00Z');
const DAY=86_400_000;
const END=NOW+DAY;
const CUSTOMER='cus_offline';
const CURRENT='sub_current';
const OLD='sub_old';

function subscription(id, end, status='active') {
  const itemId='si_'+id;
  return {
    id, status, customer:CUSTOMER, livemode:false,
    cancel_at_period_end:false, metadata:{nortivo_user:USER},
    items:{data:[{
      id:itemId, quantity:1,
      current_period_start:(end-30*DAY)/1000, current_period_end:end/1000,
      price:{id:'price_pm',livemode:false,currency:'usd',type:'recurring',
        unit_amount:2000,recurring:{interval:'month',interval_count:1}}
    }]},
    latest_invoice:{id:'in_'+id,status:'paid',amount_remaining:0,lines:{data:[{
      parent:{subscription_item_details:{subscription:id,subscription_item:itemId}},
      pricing:{price_details:{price:'price_pm'}},period:{end:end/1000},
      currency:'usd',amount:2000
    }]}}
  };
}

async function fixture(t) {
  t.mock.method(globalThis,'fetch',()=>assert.fail('Network access disabled'));
  const memory=await createLocalStore(':memory:');
  t.after(()=>memory.close());
  const store=memory.product;
  const env={PRODUCT_TEST_MODE:'true',STRIPE_MODE:'test',STRIPE_PRICE_PORTFOLIO_MONTH:'price_pm'};
  const billing={mode:'test',tier:'portfolio',interval:'month',status:'active',
    customerId:CUSTOMER,subscriptionId:CURRENT,paidUntil:END,currentPeriodStart:END-30*DAY,
    currentPeriodEnd:END,nextCharge:END,cancelAtPeriodEnd:false,lastReconciledAt:NOW-100};
  const records=[
    ['accounts',USER,{emailVerified:true,billing}],
    ['billing_customers','test:'+USER,{customerId:CUSTOMER,mode:'test'}],
    ['billing_customers','test:customer:'+CUSTOMER,{userId:USER,mode:'test'}],
  ];
  const seeded=await store.transact(records.map(([ns,key,value])=>({
    ns,key,value,expectedVersion:null,ownerId:USER
  })));
  assert.equal(seeded.status,'applied');
  const subs=new Map([[CURRENT,subscription(CURRENT,END)],[OLD,subscription(OLD,NOW-DAY*31,'canceled')]]);
  const stripe={subscriptions:{
    async retrieve(id) {
      assert.ok(subs.has(id),'Unexpected in-memory subscription');
      return structuredClone(subs.get(id));
    },
    async list({customer}) {
      assert.equal(customer,CUSTOMER);
      return {data:structuredClone([...subs.values()]),has_more:false};
    }
  }};
  return {
    subs, stripe, store,
    context:now=>({env,store,user:{id:USER},stripe,now}),
    readBilling:async()=>(await store.get('accounts',USER)).value.billing
  };
}

test('retrying a lost cancellation response preserves the later successful resume',async t=>{
  const f=await fixture(t);
  const responses=new Map();
  let mutations=0;
  f.stripe.subscriptions.update=async (id,patch,{idempotencyKey})=>{
    assert.equal(id,CURRENT);
    if(responses.has(idempotencyKey))return structuredClone(responses.get(idempotencyKey));
    const next={...f.subs.get(id),cancel_at_period_end:patch.cancel_at_period_end};
    f.subs.set(id,next);
    responses.set(idempotencyKey,structuredClone(next));
    if(++mutations===1)throw new Error('Lost simulated response after commit');
    return structuredClone(next);
  };
  const cancel={requestId:'offline-cancel-A'};
  await assert.rejects(handleBilling(f.context(NOW),'product-cancel',cancel),/Lost simulated response/);
  assert.equal(f.subs.get(CURRENT).cancel_at_period_end,true);
  await handleBilling(f.context(NOW+100),'product-resume',{requestId:'offline-resume-B'});
  assert.equal((await f.readBilling()).cancelAtPeriodEnd,false);
  const retry=await handleBilling(f.context(NOW+200),'product-cancel',cancel);
  const stored=await f.readBilling();
  assert.equal(mutations,2,'A retry must replay, never apply a third change');
  assert.equal(f.subs.get(CURRENT).cancel_at_period_end,false,'Resume remains authoritative');
  assert.deepEqual({
    accountCanceled:stored.cancelAtPeriodEnd,apiCanceled:retry.billing.cancelAtPeriodEnd,
    nextCharge:stored.nextCharge
  },{accountCanceled:false,apiCanceled:false,nextCharge:END},
  'The account and returned billing summary must agree with the most recent provider state');
});

test('delayed cancellation of an old plan is acknowledged and never replaces the newer subscription',async t=>{
  const f=await fixture(t);
  const event={id:'evt_old',livemode:false,type:'customer.subscription.deleted',data:{object:{id:OLD}}};
  const observed=[];
  for(const time of [NOW,NOW+10,END+1]){
    // Re-deliver the identical terminal event on both sides of the newer
    // paid-through boundary. Duplicate delivery must stay harmless.
    const outcome=await processStripeEvent(f.context(time),f.stripe,event)
      .then(result=>result.received?'acknowledged':'unacknowledged',
        error=>{if(error.code!=='OVERLAPPING_SUBSCRIPTION')throw error;return error.code;});
    const marker=await f.store.get('billing_events','test:'+event.id);
    observed.push({outcome,processed:marker?.value.status==='processed',
      accountSubscription:(await f.readBilling()).subscriptionId});
  }
  const expected={outcome:'acknowledged',processed:true,accountSubscription:CURRENT};
  assert.deepEqual(observed,[expected,expected,expected],
    'A superseded terminal event should be recorded once and leave the current subscription intact');
});

function deletedEvent(id,subscriptionId=OLD) {
  return {id,livemode:false,type:'customer.subscription.deleted',data:{object:{id:subscriptionId}}};
}

test('a first delivery after expiry also preserves the current subscription',async t=>{
  const f=await fixture(t),before=await f.readBilling();
  const event=deletedEvent('evt_first_after_expiry');
  await processStripeEvent(f.context(END+1),f.stripe,event);
  assert.deepEqual(await f.readBilling(),before);
  assert.equal((await f.store.get('billing_events','test:'+event.id)).value.status,'processed');
});

test('a deleted payload cannot hide an active overlap reported by the provider',async t=>{
  const f=await fixture(t),before=await f.readBilling();
  f.subs.set(OLD,subscription(OLD,END));
  const event=deletedEvent('evt_overlap');
  await assert.rejects(processStripeEvent(f.context(NOW),f.stripe,event),{code:'OVERLAPPING_SUBSCRIPTION'});
  assert.deepEqual(await f.readBilling(),before);
  assert.equal(await f.store.get('billing_events','test:'+event.id),null);
});

test('an unrelated subscription owner cannot mark a deletion as processed',async t=>{
  const f=await fixture(t),before=await f.readBilling();
  f.subs.get(OLD).metadata.nortivo_user='other';
  const event=deletedEvent('evt_wrong_owner');
  await assert.rejects(processStripeEvent(f.context(NOW),f.stripe,event),{code:'BILLING_OWNER'});
  assert.deepEqual(await f.readBilling(),before);
  assert.equal(await f.store.get('billing_events','test:'+event.id),null);
});

test('current subscription cancellation is applied once and no longer forecasts a charge',async t=>{
  const f=await fixture(t);
  f.subs.get(CURRENT).status='canceled';
  const event=deletedEvent('evt_current',CURRENT);
  await processStripeEvent(f.context(NOW),f.stripe,event);
  const billing=await f.readBilling();
  assert.equal(billing.status,'canceled');
  assert.equal(billing.nextCharge,null);
  assert.equal(billing.paidUntil,END);
  assert.equal((await processStripeEvent(f.context(NOW+1),f.stripe,event)).duplicate,true);
});

test('replaying a completed cancellation never returns a stale renewal status after resume',async t=>{
  const f=await fixture(t);
  let calls=0;
  f.stripe.subscriptions.update=async(id,patch)=>{
    calls++;
    f.subs.get(id).cancel_at_period_end=patch.cancel_at_period_end;
    return structuredClone(f.subs.get(id));
  };
  const cancel={requestId:'completed-cancel'};
  await handleBilling(f.context(NOW),'product-cancel',cancel);
  await handleBilling(f.context(NOW+1),'product-resume',{requestId:'completed-resume'});
  const replay=await handleBilling(f.context(NOW+2),'product-cancel',cancel);
  assert.equal(calls,2);
  assert.equal(replay.duplicate,true);
  assert.equal(replay.billing.cancelAtPeriodEnd,false);
  assert.deepEqual(replay.billing,await f.readBilling());
});

test('a pending cancellation is bound to its original subscription, even after replacement',async t=>{
  const f=await fixture(t),cancel={requestId:'lost-response-replaced'};
  const targets=[];
  f.stripe.subscriptions.update=async id=>{
    targets.push(id);
    throw Error('Simulated interruption');
  };
  await assert.rejects(handleBilling(f.context(NOW),'product-cancel',cancel),/Simulated interruption/);
  f.subs.set('sub_replacement',subscription('sub_replacement',END+DAY));
  f.subs.get(CURRENT).status='canceled';
  await processStripeEvent(f.context(END+1),f.stripe,{
    id:'evt_new',livemode:false,type:'customer.subscription.created',data:{object:{id:'sub_replacement'}}
  });
  await assert.rejects(handleBilling(f.context(END+2),'product-cancel',cancel),{code:'BILLING_CHANGED'});
  assert.deepEqual(targets,[CURRENT]);
  assert.equal((await f.readBilling()).subscriptionId,'sub_replacement');
});

test('a stale canonical read racing a same-timestamp resume is repeated without a second write',async t=>{
  const f=await fixture(t);
  const retrieve=f.stripe.subscriptions.retrieve;
  let reads=0,writes=0;
  f.stripe.subscriptions.update=async(id,patch)=>{
    writes++;
    f.subs.get(id).cancel_at_period_end=patch.cancel_at_period_end;
    return structuredClone(f.subs.get(id));
  };
  f.stripe.subscriptions.retrieve=async id=>{
    const captured=await retrieve(id);
    if(++reads===2)await handleBilling(f.context(NOW),'product-resume',{requestId:'concurrent-resume'});
    return captured;
  };
  const result=await handleBilling(f.context(NOW),'product-cancel',{requestId:'concurrent-cancel'});
  assert.equal(writes,2);
  assert.ok(reads>2);
  assert.equal(result.billing.cancelAtPeriodEnd,false);
  assert.equal((await f.readBilling()).nextCharge,END);
});

test('a delayed retry cannot release a newer schedule on the same contract',async t=>{
  const f=await fixture(t),body={requestId:'same-contract-new-schedule'};
  f.stripe.subscriptions.update=async()=>{throw Error('Interrupted');};
  await assert.rejects(handleBilling(f.context(NOW),'product-cancel',body),/Interrupted/);
  f.subs.get(CURRENT).schedule='schedule_replacement';
  f.stripe.subscriptionSchedules={release:async()=>assert.fail('Never release the new schedule')};
  await assert.rejects(handleBilling(f.context(NOW+1),'product-cancel',body),{code:'BILLING_CHANGED'});
});

test('a genuine overlap remains blocked after the cached paid period expires',async t=>{
  const f=await fixture(t),before=await f.readBilling();
  f.subs.set(CURRENT,subscription(CURRENT,END+30*DAY));
  f.subs.set(OLD,subscription(OLD,END+30*DAY));
  const event=deletedEvent('evt_overlap_renewed');
  await assert.rejects(processStripeEvent(f.context(END+1),f.stripe,event),{code:'OVERLAPPING_SUBSCRIPTION'});
  assert.deepEqual(await f.readBilling(),before);
  assert.equal(await f.store.get('billing_events','test:'+event.id),null);
});

test('a conflict while acknowledging an expired contract retries the marker atomically',async t=>{
  const f=await fixture(t),before=await f.readBilling();
  f.subs.get(OLD).status='incomplete_expired';
  f.subs.get(OLD).items.data[0].price.id='price_retired';
  const event=deletedEvent('evt_expired');
  let attempts=0;
  const transact=f.store.transact;
  f.store.transact=async changes=>{
    if(changes.some(c=>c.ns==='billing_events')){
      assert.ok(changes.some(c=>c.ns==='accounts'&&c.expectedVersion!=null));
      if(++attempts===1)return {status:'conflict'};
    }
    return transact(changes);
  };
  await processStripeEvent(f.context(NOW),f.stripe,event);
  assert.equal(attempts,2);
  assert.deepEqual(await f.readBilling(),before);
  assert.equal((await f.store.get('billing_events','test:'+event.id)).value.status,'processed');
});

test('retrying a cancel that never reached the provider cannot undo a later resume',async t=>{
  const f=await fixture(t);
  const calls=[];
  f.stripe.subscriptions.update=async(id,patch)=>{
    calls.push(patch.cancel_at_period_end);
    if(calls.length===1)throw Error('Interrupted before commit');
    f.subs.get(id).cancel_at_period_end=patch.cancel_at_period_end;
    return structuredClone(f.subs.get(id));
  };
  const cancel={requestId:'cancel-never-sent'};
  await assert.rejects(handleBilling(f.context(NOW),'product-cancel',cancel),/before commit/);
  await handleBilling(f.context(NOW+1),'product-resume',{requestId:'later-resume'});
  const result=await handleBilling(f.context(NOW+2),'product-cancel',cancel);
  assert.deepEqual(calls,[true,false]);
  assert.equal(result.superseded,true);
  assert.equal(result.billing.cancelAtPeriodEnd,false);
  assert.equal((await f.readBilling()).nextCharge,END);
});

test('a historical provider response cannot undo a change made outside the app',async t=>{
  const f=await fixture(t);
  let historical;
  f.stripe.subscriptions.update=async(id,patch)=>{
    if(historical)return historical;
    f.subs.get(id).cancel_at_period_end=patch.cancel_at_period_end;
    historical=structuredClone(f.subs.get(id));
    throw Error('Interrupted after commit');
  };
  const cancel={requestId:'cancel-then-portal'};
  await assert.rejects(handleBilling(f.context(NOW),'product-cancel',cancel),/after commit/);
  f.subs.get(CURRENT).cancel_at_period_end=false;
  const result=await handleBilling(f.context(NOW+2),'product-cancel',cancel);
  assert.equal(historical.cancel_at_period_end,true);
  assert.equal(result.billing.cancelAtPeriodEnd,false);
  assert.equal((await f.readBilling()).nextCharge,END);
});
// Check the public plan-change workflow. Everything here is in memory.
function planContext(f, now) {
  const ctx=f.context(now);
  const ready={configured:true,permissionsReady:true,reachable:true,freshness:'current'};
  ctx.readiness={market:{...ready,customerExecutionFeed:true},news:ready,calendar:ready,ai:ready,
    email:ready,broker:{...ready,purchasable:true},worker:ready,strategy:{supported:true}};
  Object.assign(ctx.env,{STRIPE_SECRET_KEY:'sk_test_dummy',STRIPE_WEBHOOK_SECRET:'dummy',
    STRIPE_PORTAL_CONFIGURATION:'dummy',PRODUCT_ENCRYPTION_KEY:Buffer.alloc(32,3).toString('base64url'),
    STRIPE_PRICE_PORTFOLIO_YEAR:'price_py',STRIPE_PRICE_PRO_MONTH:'price_tm',STRIPE_PRICE_PRO_YEAR:'price_ty'});
  f.stripe.prices={retrieve:async id=>{
    const [unit_amount,interval]={price_pm:[2000,'month'],price_py:[19200,'year'],price_tm:[7500,'month'],price_ty:[72000,'year']}[id];
    return {id,active:true,livemode:false,currency:'usd',unit_amount,type:'recurring',recurring:{interval,interval_count:1}};
  }};
  f.stripe.invoices={createPreview:async()=>({amount_due:100})};
  return ctx;
}

const annualPortfolio={tier:'portfolio',interval:'year'};
function scheduleMock(f) {
  const scheduled=[];
  f.stripe.subscriptionSchedules={
    create:async()=>({id:'sched_fixture',current_phase:{start_date:f.subs.get(CURRENT).items.data[0].current_period_start}}),
    update:async(id,payload)=>{scheduled.push(payload.phases[1].start_date*1000);return {id};}
  };
  return scheduled;
}

test('control: unchanged plan period schedules the exact previewed date',async t=>{
  const f=await fixture(t), scheduled=scheduleMock(f);
  const preview=await handleBilling(planContext(f,NOW),'product-change-preview',annualPortfolio);
  const result=await handleBilling(planContext(f,NOW+1000),'product-change',
    {requestId:'schedule-control',previewId:preview.previewId,...annualPortfolio});
  assert.equal(result.effectiveAt,preview.effectiveAt);
  assert.deepEqual(scheduled,[END]);
});

test('crossing a monthly renewal should require a new effective date preview before scheduling',async t=>{
  const f=await fixture(t),scheduled=scheduleMock(f);
  const preview=await handleBilling(planContext(f,END-60000),'product-change-preview',annualPortfolio);
  const commitAt=END+60000;
  assert.ok(commitAt<preview.expiresAt);
  f.subs.set(CURRENT,subscription(CURRENT,END+30*DAY));
  await processStripeEvent(f.context(END+1000),f.stripe,
    {id:'evt_renewal',type:'customer.subscription.updated',livemode:false,data:{object:{id:CURRENT}}});
  const result=await handleBilling(planContext(f,commitAt),'product-change',
    {requestId:'schedule-rolled-over',previewId:preview.previewId,...annualPortfolio})
    .catch(e=>{if(!['PREVIEW_EXPIRED','BILLING_CHANGED'].includes(e.code))throw e;return {requiresReview:true};});
  t.diagnostic(JSON.stringify({preview:new Date(preview.effectiveAt),accepted:result.effectiveAt&&new Date(result.effectiveAt),
    providerWrites:scheduled.length}));
  assert.equal(scheduled.length,0,'The previewed date passed, but an unreviewed later date was sent to the mock schedule');
  assert.equal(result.requiresReview,true);
});

test('lost upgrade answer retried after cancellation cannot restore a phantom next charge',async t=>{
  const f=await fixture(t), plan={tier:'pro',interval:'month'};
  const start=planContext(f,NOW),responses=new Map();
  let upgrades=0,cancellations=0;
  f.stripe.subscriptions.update=async (id,patch,{idempotencyKey:key})=>{
    assert.equal(id,CURRENT);
    if(responses.has(key))return structuredClone(responses.get(key));
    const sub=f.subs.get(id);
    if(patch.items){
      upgrades++;
      sub.items.data[0].price=await f.stripe.prices.retrieve(patch.items[0].price);
      sub.latest_invoice.lines.data[0].pricing.price_details.price=patch.items[0].price;
      sub.latest_invoice.lines.data[0].amount=100;
      responses.set(key,structuredClone(sub));
      throw Error('Lost upgrade response after mock commit');
    }
    assert.equal(patch.cancel_at_period_end,true);
    cancellations++;
    sub.cancel_at_period_end=true;
    responses.set(key,structuredClone(sub));
    return structuredClone(sub);
  };
  const preview=await handleBilling(start,'product-change-preview',plan);
  const request={requestId:'retry-lost-upgrade',previewId:preview.previewId,...plan};
  await assert.rejects(handleBilling(planContext(f,NOW+1000),'product-change',request),/Lost upgrade response/);
  const updated=id=>({id,type:'customer.subscription.updated',livemode:false,data:{object:{id:CURRENT}}});
  await processStripeEvent(f.context(NOW+2000),f.stripe,updated('evt_upgrade'));
  const cancel=await handleBilling(planContext(f,NOW+3000),'product-cancel',{requestId:'cancel-after-upgrade'});
  assert.equal(cancel.billing.cancelAtPeriodEnd,true);
  assert.equal(cancel.billing.tier,'pro');
  await processStripeEvent(f.context(NOW+4000),f.stripe,updated('evt_cancel'));
  const retry=await handleBilling(planContext(f,NOW+5000),'product-change',request);
  const replay=await processStripeEvent(f.context(NOW+6000),f.stripe,updated('evt_cancel'));
  assert.equal(replay.duplicate,true);
  const billing=await f.readBilling();
  const actual={upgrades,cancellations,providerCanceled:f.subs.get(CURRENT).cancel_at_period_end,
    storedCanceled:billing.cancelAtPeriodEnd,apiCanceled:retry.billing.cancelAtPeriodEnd,nextCharge:billing.nextCharge};
  t.diagnostic(JSON.stringify(actual));
  assert.deepEqual(actual,{upgrades:1,cancellations:1,providerCanceled:true,storedCanceled:true,apiCanceled:true,nextCharge:null});
});

for(const [change,mutate] of [
  ['item replaced',item=>{item.id='other-item';}],
  ['quantity changed',item=>{item.quantity=2;}],
  ['period start moved',item=>{item.current_period_start++;}],
  ['price remapped',(_item,ctx)=>{ctx.env.STRIPE_PRICE_PORTFOLIO_YEAR='price_other';}],
  ['late renewal on an unchanged provider snapshot',(_item,ctx)=>{ctx.clock=()=>END;}],
]){
  test('plan change rechecks its binding before writes when '+change,async t=>{
    const f=await fixture(t), preview=await handleBilling(planContext(f,END-300000),'product-change-preview',annualPortfolio);
    const ctx=planContext(f,END-1000),prices=ctx.stripe.prices.retrieve;
    mutate(f.subs.get(CURRENT).items.data[0],ctx);
    ctx.stripe.prices.retrieve=async id=>id==='price_other'?{...await prices('price_py'),id}:prices(id);
    ctx.stripe.subscriptionSchedules={create:async()=>assert.fail('Do not start a schedule for changed terms')};
    await assert.rejects(handleBilling(ctx,'product-change',
      {requestId:'changed-annual-plan',previewId:preview.previewId,...annualPortfolio}),e=>['BILLING_CHANGED','PREVIEW_EXPIRED'].includes(e.code));
  });
}

test('lost phase response cannot reschedule an expired period or mark a later period pending',async t=>{
  const f=await fixture(t),preview=await handleBilling(planContext(f,END-120000),'product-change-preview',annualPortfolio);
  const request={...annualPortfolio,requestId:'earlier-date-retry',previewId:preview.previewId};
  let creates=0,writes=0;
  f.stripe.subscriptionSchedules={
    create:async()=>{
      creates++;
      const sub=f.subs.get(CURRENT);
      sub.schedule='earlier_schedule';
      return {id:sub.schedule,current_phase:{start_date:sub.items.data[0].current_period_start}};
    },
    update:async()=>{writes++;throw Error('Lost phase response');},
  };
  await assert.rejects(handleBilling(planContext(f,END-60000),'product-change',request),/Lost phase response/);
  const next=subscription(CURRENT,END+30*DAY);
  next.schedule='earlier_schedule';
  f.subs.set(CURRENT,next);
  await assert.rejects(handleBilling(planContext(f,END+1000),'product-change',request),
    e=>['BILLING_CHANGED','PREVIEW_EXPIRED'].includes(e.code));
  assert.deepEqual({creates,writes},{creates:1,writes:1});
  assert.equal((await f.readBilling()).changePending,undefined);
});

for(const lost of [false,true]){
  test((lost?'interrupted':'completed')+' upgrade retry clears an obsolete payment link after payment settles',async t=>{
    const f=await fixture(t),plan={tier:'pro',interval:'month'};
    const preview=await handleBilling(planContext(f,NOW),'product-change-preview',plan);
    const request={...plan,requestId:'payment-then-retry',previewId:preview.previewId};
    let response,writes=0;
    f.stripe.subscriptions.update=async()=>{
      if(response)return structuredClone(response);
      writes++;
      const sub=f.subs.get(CURRENT);
      sub.pending_update={expires_at:(NOW+600000)/1000};
      sub.latest_invoice={status:'open',amount_remaining:100,hosted_invoice_url:'https://invoice.example.test/mock'};
      response=structuredClone(sub);
      if(lost)throw Error('Lost pending response');
      return response;
    };
    const first=handleBilling(planContext(f,NOW+100),'product-change',request);
    if(lost)await assert.rejects(first,/Lost pending response/);
    else assert.equal((await first).paymentRequired,true);
    const paid=subscription(CURRENT,END);
    paid.items.data[0].price=await f.stripe.prices.retrieve('price_tm');
    paid.latest_invoice.lines.data[0].pricing.price_details.price='price_tm';
    f.subs.set(CURRENT,paid);
    await processStripeEvent(f.context(NOW+200),f.stripe,{id:'evt_charge_paid',type:'customer.subscription.updated',livemode:false,data:{object:{id:CURRENT}}});
    const result=await handleBilling(planContext(f,NOW+300),'product-change',request);
    assert.equal(result.paymentRequired,false);
    assert.equal(result.paymentUrl,null);
    assert.equal(result.billing.tier,'pro');
    assert.equal(result.billing.changePending,null);
    assert.equal(writes,1);
  });
}

test('the upgrade confirmation re-reads payment state if a paid webhook races its canonical read',async t=>{
  const f=await fixture(t),plan={tier:'pro',interval:'month'};
  const preview=await handleBilling(planContext(f,NOW),'product-change-preview',plan);
  const original=f.stripe.subscriptions.retrieve;
  let writes=0,reads=0;
  f.stripe.subscriptions.update=async id=>{
    writes++;
    const sub=f.subs.get(id);
    sub.pending_update={expires_at:(NOW+600000)/1000};
    sub.latest_invoice={status:'open',amount_remaining:100,hosted_invoice_url:'https://invoice.example.test/mock'};
    return structuredClone(sub);
  };
  f.stripe.subscriptions.retrieve=async id=>{
    const before=await original(id);
    if(writes===1&&++reads===1){
      const paid=subscription(CURRENT,END);
      paid.items.data[0].price=await f.stripe.prices.retrieve('price_tm');
      paid.latest_invoice.lines.data[0].pricing.price_details.price='price_tm';
      f.subs.set(CURRENT,paid);
      await processStripeEvent(f.context(NOW+1000),f.stripe,{id:'evt_upgrade_race',type:'customer.subscription.updated',livemode:false,data:{object:{id:CURRENT}}});
    }
    return before;
  };
  const result=await handleBilling(planContext(f,NOW+1000),'product-change',{...plan,requestId:'upgrade-paid-race',previewId:preview.previewId});
  assert.equal(result.paymentRequired,false);
  assert.equal(result.paymentUrl,null);
  assert.equal(result.billing.tier,'pro');
  assert.equal(writes,1);
  assert.ok(reads>=3,'Initial canonical read, webhook read and refreshed confirmation');
});

test('renewal between schedule creation and phase update stops the phase write',async t=>{
  const f=await fixture(t);
  const preview=await handleBilling(planContext(f,END-120000),'product-change-preview',annualPortfolio);
  let creates=0;
  f.stripe.subscriptionSchedules={
    create:async()=>{
      creates++;
      const prior=f.subs.get(CURRENT).items.data[0];
      f.subs.set(CURRENT,{...subscription(CURRENT,END+30*DAY),schedule:'changed_schedule'});
      return {id:'changed_schedule',current_phase:{start_date:prior.current_period_start}};
    },
    update:async()=>assert.fail('Cannot write phases for a new billing period')
  };
  await assert.rejects(handleBilling(planContext(f,END-1000),'product-change',
    {...annualPortfolio,requestId:'schedule-mid-renewal',previewId:preview.previewId}),{code:'BILLING_CHANGED'});
  assert.equal(creates,1);
  assert.equal((await f.readBilling()).changePending,undefined);
});

test('a completed schedule retry after cancellation cannot report a released change as pending',async t=>{
  const f=await fixture(t),scheduled=scheduleMock(f);
  const preview=await handleBilling(planContext(f,NOW),'product-change-preview',annualPortfolio);
  const request={...annualPortfolio,requestId:'released-schedule',previewId:preview.previewId};
  const first=await handleBilling(planContext(f,NOW+100),'product-change',request);
  assert.equal(first.scheduled,true);
  const sub=f.subs.get(CURRENT);
  sub.schedule='sched_fixture';
  f.stripe.subscriptionSchedules.release=async()=>{sub.schedule=null;};
  f.stripe.subscriptions.update=async()=>{sub.cancel_at_period_end=true;return structuredClone(sub);};
  await handleBilling(planContext(f,NOW+200),'product-cancel',{requestId:'cancel-and-release'});
  assert.equal((await f.readBilling()).changePending,null);
  await assert.rejects(handleBilling(planContext(f,NOW+300),'product-change',request),{code:'BILLING_CHANGED'});
  assert.deepEqual(scheduled,[END]);
});

const updatedEvent=(id,customer=CUSTOMER)=>({
  id,livemode:false,type:'customer.subscription.updated',data:{object:{id:CURRENT,customer}}
});

for(const [source,gap] of [['webhook',0],['webhook',1],['webhook without customer',0],['refresh',0]]){
  test(source+' cannot remove a paid Pro update with delayed reads '+gap+'ms apart',async t=>{
    const f=await fixture(t);
    const ctx=planContext(f,NOW),original=f.stripe.subscriptions.retrieve;
    const observed=Promise.withResolvers(),release=Promise.withResolvers();
    let reads=0;
    f.stripe.subscriptions.retrieve=async id=>{
      const snapshot=await original(id);
      if(++reads===1){observed.resolve();await release.promise;}
      return snapshot;
    };
    const earlier=updatedEvent('evt_before_upgrade',source==='webhook without customer'?null:CUSTOMER);
    const inFlight=source==='refresh'?handleBilling(ctx,'product-refresh',{requestId:'delayed-refresh'}):
      processStripeEvent(ctx,f.stripe,earlier);
    await observed.promise;
    const paid=f.subs.get(CURRENT);
    paid.items.data[0].price=await f.stripe.prices.retrieve('price_tm');
    paid.latest_invoice.lines.data[0].pricing.price_details.price='price_tm';
    paid.latest_invoice.lines.data[0].amount=7500;
    const settlement=updatedEvent('evt_upgrade_paid');
    await processStripeEvent(planContext(f,NOW+gap),f.stripe,settlement);
    assert.equal((await f.readBilling()).tier,'pro');
    release.resolve();
    await inFlight;
    const redelivery=await processStripeEvent(planContext(f,NOW+200),f.stripe,settlement);
    assert.equal(redelivery.duplicate,true);
    const account=(await f.store.get('accounts',USER)).value;
    assert.equal(deriveEntitlements(account,NOW+300).tier,'pro');
    assert.ok(reads>=3,'The first stale read must be discarded and the latest provider state retrieved again');
    if(source!=='refresh')assert.equal((await f.store.get('billing_events','test:'+earlier.id)).value.status,'processed');
  });
}

async function lostSchedule(t) {
  const f=await fixture(t),sub=f.subs.get(CURRENT);
  const preview=await handleBilling(planContext(f,NOW),'product-change-preview',annualPortfolio);
  const body={requestId:'lost-schedule',previewId:preview.previewId,...annualPortfolio};
  const calls={creates:0,updates:0,reads:0};
  let schedule;
  f.stripe.subscriptionSchedules={
    create:async()=>{
      calls.creates++;
      sub.schedule='sched_offline';
      return {id:sub.schedule,current_phase:{start_date:sub.items.data[0].current_period_start}};
    },
    update:async (id,patch)=>{
      calls.updates++;
      if(!schedule){
        schedule={id,subscription:CURRENT,customer:CUSTOMER,livemode:false,status:'active',...structuredClone(patch)};
        throw Error('Lost response after schedule committed');
      }
      return structuredClone(schedule);
    },
    retrieve:async id=>{calls.reads++;assert.equal(id,sub.schedule);return structuredClone(schedule);}
  };
  await assert.rejects(handleBilling(planContext(f,NOW+1000),'product-change',body),/Lost response/);
  return {f,sub,schedule,calls,body,late:preview.expiresAt+1000};
}

for(const channel of ['retry before expiry','retry after expiry','webhook','refresh']){
  test('read-only schedule recovery from '+channel,async t=>{
    const {f,schedule,calls,body,late}=await lostSchedule(t);
    const at=channel==='retry before expiry'?NOW+2000:late;
    const ctx=planContext(f,at);
    if(channel==='webhook')await processStripeEvent(ctx,f.stripe,updatedEvent('evt_scheduled'));
    else if(channel==='refresh')await handleBilling(ctx,'product-refresh',{requestId:'recheck-plan'});
    else {
      const confirmed=await handleBilling(ctx,'product-change',body);
      assert.equal(confirmed.scheduled,true);
      assert.equal(confirmed.effectiveAt,END);
    }
    const expected={kind:'scheduled',...annualPortfolio,effectiveAt:END,scheduleId:schedule.id};
    assert.deepEqual((await f.readBilling()).changePending,expected);
    await processStripeEvent(planContext(f,at+100),f.stripe,updatedEvent('evt_after_schedule'));
    const refresh=await handleBilling(planContext(f,at+200),'product-refresh',{requestId:'second-recheck'});
    assert.deepEqual(refresh.billing.changePending,expected);
    assert.equal(refresh.billing.interval,'month','The next plan is still pending');
    assert.equal(calls.creates,1);
    assert.equal(calls.updates,1);
    assert.ok(calls.reads>=1);
  });
}

for(const [label,mutate] of [
  ['schedule ID',s=>{s.id='another';}],
  ['subscription',s=>{s.subscription='another';}],
  ['customer',s=>{s.customer='another';}],
  ['mode',s=>{s.livemode=true;}],
  ['released schedule',s=>{s.status='released';}],
  ['date',s=>{s.phases[1].start_date++;}],
  ['price',s=>{s.phases[1].items[0].price='price_tm';}],
  ['quantity',s=>{s.phases[1].items[0].quantity=2;}],
  ['provisional schedule',s=>{s.phases.pop();}],
  ['previous price',s=>{s.phases[0].items[0].price='price_tm';}],
  ['replaced item',(_s,sub)=>{sub.items.data[0].id='si_replaced';}],
]){
  test('expired confirmation never writes or restores a mismatched '+label,async t=>{
    const {f,sub,schedule,calls,body,late}=await lostSchedule(t);
    mutate(schedule,sub);
    await assert.rejects(handleBilling(planContext(f,late),'product-change',body),e=>['BILLING_CHANGED','PREVIEW_EXPIRED'].includes(e.code));
    await handleBilling(planContext(f,late+100),'product-refresh',{requestId:'recheck-mismatch'});
    assert.equal((await f.readBilling()).changePending,null);
    assert.equal(calls.creates,1);
    assert.equal(calls.updates,1);
  });
}

test('a pending schedule is cleared if the provider later replaces its future phase',async t=>{
  const {f,schedule,late,calls}=await lostSchedule(t);
  await processStripeEvent(planContext(f,late),f.stripe,updatedEvent('evt_recover'));
  assert.equal((await f.readBilling()).changePending.interval,'year');
  schedule.phases[1].items[0].price='price_tm';
  await processStripeEvent(planContext(f,late+100),f.stripe,updatedEvent('evt_replaced'));
  assert.equal((await f.readBilling()).changePending,null);
  assert.equal(calls.updates,1);
});

test('a delayed recovery read cannot put a released schedule back after a newer cancellation',async t=>{
  const {f,sub,late,calls}=await lostSchedule(t);
  const read=f.stripe.subscriptionSchedules.retrieve;
  f.stripe.subscriptionSchedules.retrieve=async id=>{
    const pending=await read(id);
    sub.schedule=null;
    sub.cancel_at_period_end=true;
    await processStripeEvent(planContext(f,late+100),f.stripe,updatedEvent('evt_cancel_wins'));
    return pending;
  };
  await processStripeEvent(planContext(f,late),f.stripe,updatedEvent('evt_late_schedule'));
  const billing=await f.readBilling();
  assert.equal(billing.changePending,null);
  assert.equal(billing.cancelAtPeriodEnd,true);
  assert.equal(calls.updates,1);
});

test('a verified provisional schedule can finish a still-approved request if the phase write never committed',async t=>{
  const f=await fixture(t),sub=f.subs.get(CURRENT);
  const preview=await handleBilling(planContext(f,NOW),'product-change-preview',annualPortfolio);
  const body={requestId:'phase-interrupted',previewId:preview.previewId,...annualPortfolio};
  let schedule,attempts=0,commits=0;
  const keys=new Set();
  f.stripe.subscriptionSchedules={
    create:async()=>{
      sub.schedule='sched_interrupted';
      return {id:sub.schedule,current_phase:{start_date:sub.items.data[0].current_period_start}};
    },
    update:async (id,patch,{idempotencyKey})=>{
      keys.add(idempotencyKey);
      if(++attempts===1){
        schedule={id,subscription:CURRENT,customer:CUSTOMER,livemode:false,status:'active',
          end_behavior:'release',phases:[structuredClone(patch.phases[0])]};
        throw Error('First mutation never reached provider');
      }
      commits++;
      schedule={...schedule,...structuredClone(patch)};
      return schedule;
    },
    retrieve:async ()=>structuredClone(schedule)
  };
  await assert.rejects(handleBilling(planContext(f,NOW+1000),'product-change',body),/First mutation/);
  const result=await handleBilling(planContext(f,NOW+2000),'product-change',body);
  assert.equal(result.scheduled,true);
  assert.equal(result.effectiveAt,END);
  assert.equal(commits,1);
  assert.equal(keys.size,1);
});

test('a late cancellation with a lost response leaves a newer resume in effect',async t=>{
  const f=await fixture(t),writes=[];
  const request={requestId:'cancel-with-delayed-timeout'};
  f.stripe.subscriptions.update=async(id,patch,{idempotencyKey})=>{
    writes.push({idempotencyKey,cancel:patch.cancel_at_period_end});
    if(writes.length===1){
      const newer=await handleBilling(f.context(NOW+1),'product-resume',{requestId:'newer-resume'});
      assert.equal(newer.billing.cancelAtPeriodEnd,false);
      f.subs.get(id).cancel_at_period_end=true;
      throw Error('Provider timed out after applying cancellation');
    }
    f.subs.get(id).cancel_at_period_end=patch.cancel_at_period_end;
    return structuredClone(f.subs.get(id));
  };
  const result=await handleBilling(f.context(NOW),'product-cancel',request);
  assert.equal(result.superseded,true);
  assert.equal(result.billing.nextCharge,END);
  assert.equal(f.subs.get(CURRENT).cancel_at_period_end,false);
  await handleBilling(f.context(NOW+2),'product-cancel',request);
  assert.deepEqual(writes.map(x=>x.cancel),[true,false,false]);
  assert.equal(new Set(writes.map(x=>x.idempotencyKey)).size,3);
});

test('an interrupted corrective write retries the newer renewal choice with a stable key',async t=>{
  const f=await fixture(t),keys=[];
  const request={requestId:'interrupted-resume'};
  f.stripe.subscriptions.update=async(id,patch,{idempotencyKey})=>{
    keys.push(idempotencyKey);
    if(keys.length===1)await handleBilling(f.context(NOW+1),'product-cancel',{requestId:'confirmed-cancel'});
    else if(keys.length===3)throw Error('Correction interrupted');
    f.subs.get(id).cancel_at_period_end=patch.cancel_at_period_end;
    return structuredClone(f.subs.get(id));
  };
  await assert.rejects(handleBilling(f.context(NOW),'product-resume',request),/Correction interrupted/);
  assert.equal((await f.readBilling()).cancelAtPeriodEnd,true);
  const retried=await handleBilling(f.context(NOW+2),'product-resume',request);
  assert.equal(retried.superseded,true);
  assert.equal(retried.billing.cancelAtPeriodEnd,true);
  assert.equal(f.subs.get(CURRENT).cancel_at_period_end,true);
  assert.equal(keys.length,4);
  assert.equal(keys[2],keys[3]);
  assert.notEqual(keys[1],keys[2]);
});

test('a late write cannot replay an earlier correction against a replacement schedule',async t=>{
  const f=await fixture(t);
  let mutations=0;
  f.stripe.subscriptions.update=async(id,patch)=>{
    if(++mutations===1){
      await handleBilling(f.context(NOW+1),'product-cancel',{requestId:'prior-cancel'});
      f.subs.get(id).schedule='schedule_created_after_cancel';
    }
    f.subs.get(id).cancel_at_period_end=patch.cancel_at_period_end;
    return structuredClone(f.subs.get(id));
  };
  const request={requestId:'older-resume-before-schedule'};
  await assert.rejects(handleBilling(f.context(NOW),'product-resume',request),{code:'BILLING_CHANGED'});
  await assert.rejects(handleBilling(f.context(NOW+2),'product-resume',request),{code:'BILLING_CHANGED'});
  assert.equal(mutations,2);
  assert.equal((await f.readBilling()).cancelAtPeriodEnd,true);
});

for(const recovery of ['retry','newer-resume','rollover','replacement-schedule','already-corrected']){
 test('renewal overlap survives a failed first confirmation read, '+recovery,async t=>{
  const f=await fixture(t),writes=[],retrieve=f.stripe.subscriptions.retrieve;
  let interrupt=false;
  f.stripe.subscriptions.retrieve=async id=>{
    if(interrupt){interrupt=false;throw Error('First confirmation read unavailable');}
    return retrieve(id);
  };
  f.stripe.subscriptions.update=async(id,patch)=>{
    writes.push(patch.cancel_at_period_end);
    if(writes.length===1){
      await handleBilling(f.context(NOW+1),'product-cancel',{requestId:'newer-cancel-before-read'});
      interrupt=true;
    }
    f.subs.get(id).cancel_at_period_end=patch.cancel_at_period_end;
    return structuredClone(f.subs.get(id));
  };
  const older={requestId:'older-resume-before-read'};
  const resume=()=>handleBilling(f.context(NOW+3),'product-resume',older);
  await assert.rejects(handleBilling(f.context(NOW),'product-resume',older),/First confirmation read/);
  assert.equal(f.subs.get(CURRENT).cancel_at_period_end,false);
  assert.equal((await f.readBilling()).cancelAtPeriodEnd,true);
  if(recovery==='rollover'||recovery==='replacement-schedule'){
    if(recovery==='rollover')f.subs.get(CURRENT).items.data[0].current_period_end+=86400;
    else f.subs.get(CURRENT).schedule='new_schedule';
    await assert.rejects(resume(),{code:'BILLING_CHANGED'});
    assert.deepEqual(writes,[false,true]);
    return;
  }
  if(recovery==='newer-resume')await handleBilling(f.context(NOW+2),'product-resume',{requestId:'subsequent-resume'});
  if(recovery==='already-corrected')f.subs.get(CURRENT).cancel_at_period_end=true;
  const expected=recovery!=='newer-resume';
  const result=await resume();
  assert.equal(result.superseded,true);
  assert.equal(result.billing.cancelAtPeriodEnd,expected);
  assert.equal(f.subs.get(CURRENT).cancel_at_period_end,expected);
  assert.equal((await f.readBilling()).cancelAtPeriodEnd,expected);
  assert.equal((await resume()).duplicate,true);
  assert.deepEqual(writes,recovery==='already-corrected'?[false,true]:[false,true,expected]);
 });
}

test('a correction overtaken by another decision recovers the latest choice after a read interruption',async t=>{
  const f=await fixture(t),writes=[],retrieve=f.stripe.subscriptions.retrieve;
  let interrupt=false;
  f.stripe.subscriptions.retrieve=async id=>{
    if(interrupt){interrupt=false;throw Error('Read after correction interrupted');}
    return retrieve(id);
  };
  f.stripe.subscriptions.update=async(id,patch)=>{
    const sequence=writes.push(patch.cancel_at_period_end);
    if(sequence===1)await handleBilling(f.context(NOW+1),'product-cancel',{requestId:'intermediate-cancel'});
    if(sequence===3){
      await handleBilling(f.context(NOW+2),'product-resume',{requestId:'final-resume'});
      interrupt=true;
    }
    f.subs.get(id).cancel_at_period_end=patch.cancel_at_period_end;
    return structuredClone(f.subs.get(id));
  };
  const original={requestId:'initial-resume'};
  await assert.rejects(handleBilling(f.context(NOW),'product-resume',original),/Read after correction interrupted/);
  assert.equal(f.subs.get(CURRENT).cancel_at_period_end,true);
  const result=await handleBilling(f.context(NOW+3),'product-resume',original);
  assert.equal(result.superseded,true);
  assert.equal(result.billing.cancelAtPeriodEnd,false);
  assert.equal((await f.readBilling()).nextCharge,END);
  assert.equal(f.subs.get(CURRENT).cancel_at_period_end,false);
  assert.deepEqual(writes,[false,true,true,false,false]);
});

test('A billing refresh retry reflects the newer cancellation instead of replaying the first snapshot',async t=>{
 const f=await fixture(t),request={requestId:'billing-refresh-on-retry'};
 assert.equal((await handleBilling(f.context(NOW),'product-refresh',request)).billing.cancelAtPeriodEnd,false);
 f.subs.get(CURRENT).cancel_at_period_end=true;
 await handleBilling(f.context(NOW+10),'product-refresh',{requestId:'billing-refresh-on-another-device'});
 const retry=await handleBilling(f.context(NOW+20),'product-refresh',request);
 assert.equal(retry.billing.cancelAtPeriodEnd,true);
 assert.equal(retry.billing.nextCharge,null);
});

test('Refresh reconciles the linked contract when a later abandoned checkout also ended',async t=>{
 const f=await fixture(t);
 const linked=subscription(CURRENT,END,'canceled');
 const abandoned=subscription('sub_incomplete',END+10000,'incomplete_expired');
 f.subs.clear();
 f.subs.set(abandoned.id,abandoned);
 f.subs.set(CURRENT,linked);
 const {billing}=await handleBilling(f.context(NOW),'product-refresh',{requestId:'linked-terminal-subscription'});
 assert.equal(billing.subscriptionId,CURRENT);
 assert.equal(billing.status,'canceled');
 assert.equal(billing.nextCharge,null);
 assert.equal(billing.paidUntil,END);
});

test('An unpaid renewal observation preserves the previously purchased period, and only that period',async t=>{
 const f=await fixture(t),renewal=subscription(CURRENT,END+30*DAY,'past_due');
 renewal.latest_invoice.status='open';
 renewal.latest_invoice.amount_remaining=2000;
 f.subs.set(CURRENT,renewal);
 const {billing}=await handleBilling(f.context(END-500),'product-refresh',{requestId:'early-renewal-confirmation'});
 assert.equal(billing.currentPeriodStart,END);
 assert.equal(billing.paidUntil,END);
 const account=(await f.store.get('accounts',USER)).value;
 assert.equal(deriveEntitlements(account,END-1).tier,'portfolio');
 assert.equal(deriveEntitlements(account,END).tier,'none');
});

test('Renewal payment proof on the second invoice line page restores purchased access',async t=>{
 const f=await fixture(t),renewal=subscription(CURRENT,END+30*DAY);
 const coverage=renewal.latest_invoice.lines.data[0];
 const charges=Array.from({length:100},(_,n)=>({id:'il_'+n,currency:'usd',amount:2}));
 renewal.latest_invoice.lines={has_more:true,data:charges.slice(0,10)};
 f.subs.set(CURRENT,renewal);
 const cursors=[];
 f.stripe.invoices={listLineItems:async(id,params)=>{
  assert.equal(id,renewal.latest_invoice.id);
  cursors.push(params.starting_after);
  if(!params.starting_after)return {has_more:true,data:charges};
  assert.equal(params.starting_after,'il_99');
  return {has_more:false,data:[{id:'il_100',...coverage}]};
 }};
 const {billing}=await handleBilling(f.context(END+10),'product-refresh',{requestId:'invoice-with-101-lines'});
 assert.equal(billing.paidUntil,END+30*DAY);
 assert.deepEqual(cursors,[undefined,'il_99']);
});

test('An unchanged active price does not create a schedule blocking subsequent changes',async t=>{
 const f=await fixture(t);
 await assert.rejects(handleBilling(planContext(f,NOW),'product-change-preview',{tier:'portfolio',interval:'month'}),{code:'PLAN_UNCHANGED'});
});

test('A pending cancellation cannot be silently replaced by a fresh plan schedule',async t=>{
 const f=await fixture(t);
 f.subs.get(CURRENT).cancel_at_period_end=true;
 await assert.rejects(handleBilling(planContext(f,NOW),'product-change-preview',annualPortfolio),{code:'BILLING_CHANGE_PENDING'});
});

for(const owner of [CURRENT,OLD,null]){
 test('Invoice parent can identify a subscription for an otherwise matching paid line • '+(owner||'no linkage'),async t=>{
  const f=await fixture(t),renewal=subscription(CURRENT,END+30*DAY);
  const invoice=renewal.latest_invoice;
  invoice.lines.data[0].parent.subscription_item_details.subscription=null;
  if(owner)invoice.parent={type:'subscription_details',subscription_details:{subscription:{id:owner}}};
  f.subs.set(CURRENT,renewal);
  const {billing}=await handleBilling(f.context(END+100),'product-refresh',{requestId:'invoice-with-parent'});
  assert.equal(billing.paidUntil,owner===CURRENT?END+30*DAY:END);
 });
}

test('Contiguous same-tier early renewal has no gap and expires at the new actual end',async t=>{
 const f=await fixture(t);
 f.subs.set(CURRENT,subscription(CURRENT,END+30*DAY));
 const {billing}=await handleBilling(f.context(END-500),'product-refresh',{requestId:'contiguous-early-payment'});
 const account={emailVerified:true,billing};
 assert.equal(deriveEntitlements(account,END-1).tier,'portfolio');
 assert.equal(deriveEntitlements(account,END+1).tier,'portfolio');
 assert.equal(deriveEntitlements(account,END+30*DAY).tier,'none');
});

test('No entitlement is extended across a genuine unpaid gap',async t=>{
 const f=await fixture(t);
 f.subs.set(CURRENT,subscription(CURRENT,END+31*DAY));
 const {billing}=await handleBilling(f.context(END+1000),'product-refresh',{requestId:'later-paid-contract'});
 const account={emailVerified:true,billing};
 assert.equal(deriveEntitlements(account,END+1000).tier,'none');
 assert.equal(deriveEntitlements(account,END+DAY).tier,'portfolio');
});

test('A stalled invoice line cursor keeps the previous account coverage and requests reconciliation',async t=>{
 const f=await fixture(t),renewal=subscription(CURRENT,END+30*DAY);
 renewal.latest_invoice.lines.has_more=true;
 f.subs.set(CURRENT,renewal);
 let calls=0;
 f.stripe.invoices={listLineItems:async()=>{calls++;return {has_more:true,data:[{id:'line_stalled'}]};}};
 await assert.rejects(handleBilling(f.context(END+10),'product-refresh',{requestId:'invoice-stalled-page'}),{code:'BILLING_PENDING'});
 assert.equal((await f.readBilling()).paidUntil,END);
 assert.equal(calls,2);
});

for(const [tier,gap] of [['pro',0],['portfolio',DAY],['pro',DAY]]){
 test('Early '+tier+' payment preserves access until expiry with a gap of '+gap+'ms',async t=>{
  const f=await fixture(t),ctx=planContext(f,NOW),start=END+gap;
  const next=subscription(CURRENT,start+30*DAY);
  if(tier==='pro'){
   next.items.data[0].price=await f.stripe.prices.retrieve('price_tm');
   next.latest_invoice.lines.data[0].pricing.price_details.price='price_tm';
   next.latest_invoice.lines.data[0].amount=7500;
  }
  f.subs.set(CURRENT,next);
  for(const id of ['evt_early','evt_early','evt_repeat']){
   await processStripeEvent(ctx,f.stripe,updatedEvent(id));
  }
  const billing=await f.readBilling();
  const access=now=>deriveEntitlements({billing,emailVerified:true},now);
  assert.equal(billing.priorPaidPeriods.length,1);
  assert.equal(access(END-1).tier,'portfolio');
  assert.equal(access(END-1).paidUntil,END);
  assert.equal(billingAt(billing,END-1).paidFrom,END-30*DAY);
  assert.equal(billingAt(billing,END-1).tier,'portfolio');
  if(gap){
   assert.equal(access(END).tier,'none');
   assert.equal(access(start-1).tier,'none');
   assert.equal(billingAt(billing,start-1).tier,null);
  }
  assert.equal(access(start).tier,tier);
  assert.equal(access(start).paidUntil,start+30*DAY);
  assert.equal(access(start+30*DAY).tier,'none');
  assert.equal(billingAt(billing,start).paidFrom,start);
  assert.equal(deriveEntitlements({billing,emailVerified:true,disabled:true},END-1).tier,'none');
  // A delayed observation for the prior invoice cannot roll the paid period back.
  f.subs.set(CURRENT,subscription(CURRENT,END));
  await processStripeEvent(ctx,f.stripe,updatedEvent('evt_late_old_invoice'));
  assert.deepEqual(await f.readBilling(),billing);
 });
}

test('An interrupted and unsent upgrade rechecks readiness on retry',async t=>{
 const f=await fixture(t),target={tier:'pro',interval:'month'};
 const preview=await handleBilling(planContext(f,NOW),'product-change-preview',target);
 const body={...target,requestId:'upgrade-retry-readiness',previewId:preview.previewId};
 let writes=0;
 f.stripe.subscriptions.update=async()=>{writes++;throw Error('unexpected write');};
 const interrupted=planContext(f,NOW+100);
 f.stripe.invoices.createPreview=async()=>{throw Error('preview interrupted');};
 await assert.rejects(handleBilling(interrupted,'product-change',body),/preview interrupted/);
 const retry=planContext(f,NOW+200);
 retry.readiness.worker={configured:false};
 await assert.rejects(handleBilling(retry,'product-change',body),{code:'BILLING_NOT_READY'});
 assert.equal(writes,0);
});

test('An already committed upgrade can be confirmed even during a service outage',async t=>{
 const f=await fixture(t),target={tier:'pro',interval:'month'};
 const preview=await handleBilling(planContext(f,NOW),'product-change-preview',target);
 const body={...target,requestId:'upgrade-confirm-readiness',previewId:preview.previewId};
 let writes=0;
 f.stripe.subscriptions.update=async()=>{
  writes++;
  const sub=f.subs.get(CURRENT);
  sub.items.data[0].price=await f.stripe.prices.retrieve('price_tm');
  sub.latest_invoice.lines.data[0].pricing.price_details.price='price_tm';
  sub.latest_invoice.amount_due=100;
  throw Error('lost acknowledgement');
 };
 await assert.rejects(handleBilling(planContext(f,NOW+100),'product-change',body),/lost acknowledgement/);
 const retry=planContext(f,NOW+200);
 retry.readiness.worker={configured:false};
 const result=await handleBilling(retry,'product-change',body);
 assert.equal(result.billing.tier,'pro');
 assert.equal(writes,1);
});

test('A stale resume leaves a newer annual schedule in place',async t=>{
 const f=await fixture(t),scheduled=scheduleMock(f),ctx=planContext(f,NOW);
 const preview=await handleBilling(ctx,'product-change-preview',annualPortfolio);
 await handleBilling(ctx,'product-change',{...annualPortfolio,requestId:'planned-annual',previewId:preview.previewId});
 assert.deepEqual(scheduled,[END]);
 f.subs.get(CURRENT).schedule='sched_fixture';
 f.stripe.subscriptionSchedules.release=async()=>assert.fail('resume must preserve schedule');
 f.stripe.subscriptions.update=async()=>assert.fail('already renewing');
 const body={requestId:'other-tab-resume'};
 for(const offset of [100,200]){
  const result=await handleBilling(f.context(NOW+offset),'product-resume',body);
  assert.equal(result.billing.changePending.scheduleId,'sched_fixture');
  assert.equal(result.billing.changePending.interval,'year');
 }
});

for (const action of ['product-cancel','product-resume']) {
 test('An unsent '+action+' cannot carry over to a later renewal period',async t=>{
  const f=await fixture(t),body={requestId:'change-at-renewal-'+action};
  const requested=action==='product-cancel';
  f.subs.get(CURRENT).cancel_at_period_end=!requested;
  let calls=0;
  f.stripe.subscriptions.update=async (id,patch)=>{
   if(++calls===1)throw Error('Simulated interruption before mutation');
   f.subs.get(id).cancel_at_period_end=patch.cancel_at_period_end;
   return structuredClone(f.subs.get(id));
  };
  await assert.rejects(handleBilling(f.context(NOW),action,body),/interruption/);
  const next=subscription(CURRENT,END+30*DAY);
  next.cancel_at_period_end=!requested;
  f.subs.set(CURRENT,next);
  await assert.rejects(handleBilling(f.context(END+1),action,body),{code:'BILLING_CHANGED'});
  assert.equal(calls,1);
  assert.equal(next.cancel_at_period_end,!requested);
 });
}

for (const field of ['customer','livemode','currency','invoice ID','later invoice period','invalid invoice start','different line item','wrong line invoice','wrong line quantity']) {
 test('Renewal ignores contradictory payment evidence • '+field,async t=>{
  const f=await fixture(t),renewal=subscription(CURRENT,END+30*DAY);
  const invoice=renewal.latest_invoice,line=invoice.lines.data[0];
  if(field==='customer')invoice.customer={id:'cus_other'};
  if(field==='livemode')invoice.livemode=true;
  if(field==='currency')invoice.currency='eur';
  if(field==='invoice ID'){
    renewal.latest_invoice=invoice.id;
    f.stripe.invoices={retrieve:async()=>({...invoice,id:'in_older'})};
  }
  if(field==='later invoice period'){
    line.period.start=line.period.end;
    line.period.end+=30*DAY/1000;
  }
  if(field==='invalid invoice start')line.period.start='unknown';
  if(field==='different line item')line.subscription_item='si_wrong';
  if(field==='wrong line invoice')line.invoice='in_other';
  if(field==='wrong line quantity')line.quantity=0;
  f.subs.set(CURRENT,renewal);
  const {billing}=await handleBilling(f.context(END+10),'product-refresh',{requestId:'conflicting-invoice-proof'});
  assert.equal(billing.paidUntil,END);
  assert.equal(deriveEntitlements({emailVerified:true,billing},END+10).tier,'none');
 });
}

test('An explicitly later paid line cannot bridge a gap before its service starts',async t=>{
 const f=await fixture(t),renewal=subscription(CURRENT,END+30*DAY);
 const invoice=renewal.latest_invoice;
 Object.assign(invoice,{customer:{id:CUSTOMER},livemode:false,currency:'usd'});
 invoice.lines.data[0].period.start=(END+DAY)/1000;
 f.subs.set(CURRENT,renewal);
 const {billing}=await handleBilling(f.context(END-100),'product-refresh',{requestId:'later-invoice-period'});
 const at=time=>deriveEntitlements({emailVerified:true,billing},time).tier;
 assert.equal(at(END-1),'portfolio');
 assert.equal(at(END),'none');
 assert.equal(at(END+DAY),'portfolio');
 assert.equal(at(END+30*DAY),'none');
});

for(const gap of [false,true])test('Separated paid invoice lines only cover contiguous service, gap='+gap,async t=>{
 const f=await fixture(t),renewal=subscription(CURRENT,END+30*DAY);
 const invoice=renewal.latest_invoice,line=invoice.lines.data[0];
 Object.assign(line,{invoice:invoice.id,quantity:1});
 const middle=(END+10*DAY)/1000,extra=gap?DAY/1000:0;
 invoice.lines.data=[
  {...line,period:{start:END/1000,end:middle}},
  {...line,period:{start:middle+extra,end:line.period.end}},
 ];
 f.subs.set(CURRENT,renewal);
 const {billing}=await handleBilling(f.context(END-100),'product-refresh',{requestId:'split-service-proof'});
 const at=time=>deriveEntitlements({emailVerified:true,billing},time).tier;
 assert.equal(at(END-1),'portfolio');
 assert.equal(at(END),'portfolio');
 assert.equal(at(middle*1000),gap?'none':'portfolio');
 assert.equal(at((middle+extra)*1000),'portfolio');
 assert.equal(at(END+30*DAY),'none');
});

for (const change of ['replacement','renewal','schedule','unchanged']) {
 test('Interrupted first subscription lookup binds cancellation to its original terms • '+change,async t=>{
  const f=await fixture(t),body={requestId:'interrupted-initial-cancel'};
  const retrieve=f.stripe.subscriptions.retrieve;
  f.stripe.subscriptions.retrieve=async()=>{throw Error('Interrupted lookup');};
  await assert.rejects(handleBilling(f.context(NOW),'product-cancel',body),/Interrupted lookup/);
  f.stripe.subscriptions.retrieve=retrieve;
  const retryAt=change==='renewal'||change==='replacement'?END+1:NOW+1;
  if(change==='replacement'){
   f.subs.get(CURRENT).status='canceled';
   f.subs.set('sub_new',subscription('sub_new',END+30*DAY));
   await processStripeEvent(f.context(retryAt),f.stripe,{
    id:'evt_new_contract',livemode:false,type:'customer.subscription.created',data:{object:{id:'sub_new'}}
   });
  }
  if(change==='renewal')f.subs.set(CURRENT,subscription(CURRENT,END+30*DAY));
  if(change==='schedule')f.subs.get(CURRENT).schedule='sched_new';
  const writes=[];
  f.stripe.subscriptionSchedules={release:async id=>{writes.push(id);f.subs.get(CURRENT).schedule=null;}};
  f.stripe.subscriptions.update=async(id,patch)=>{
   writes.push(id);
   f.subs.get(id).cancel_at_period_end=patch.cancel_at_period_end;
   return structuredClone(f.subs.get(id));
  };
  const retry=handleBilling(f.context(retryAt),'product-cancel',body);
  if(change==='unchanged'){
   assert.equal((await retry).billing.cancelAtPeriodEnd,true);
   assert.deepEqual(writes,[CURRENT]);
  }else{
   await assert.rejects(retry,{code:'BILLING_CHANGED'});
   assert.deepEqual(writes,[]);
  }
 });
}

for(const issue of ['missing item identity','incomplete item list']){
 test('A renewal webhook requires one identifiable subscription item • '+issue,async t=>{
  const f=await fixture(t),renewal=subscription(CURRENT,END+30*DAY);
  const event=updatedEvent('evt_incomplete_renewal');
  if(issue==='missing item identity'){
   delete renewal.items.data[0].id;
   delete renewal.latest_invoice.lines.data[0].parent.subscription_item_details.subscription_item;
  }else renewal.items.has_more=true;
  f.subs.set(CURRENT,renewal);
  await assert.rejects(processStripeEvent(f.context(END+1),f.stripe,event),{code:'INVALID_SUBSCRIPTION'});
  assert.equal((await f.readBilling()).paidUntil,END);
  assert.equal(await f.store.get('billing_events','test:'+event.id),null);
  f.subs.set(CURRENT,subscription(CURRENT,END+30*DAY));
  await processStripeEvent(f.context(END+2),f.stripe,event);
  assert.equal((await f.readBilling()).paidUntil,END+30*DAY);
 });
}

test('Plan changes reject a partial item list before requesting invoice terms',async t=>{
 const f=await fixture(t),ctx=planContext(f,NOW);
 f.subs.get(CURRENT).items.has_more=true;
 let previews=0;
 f.stripe.invoices.createPreview=async()=>{previews++;return {amount_due:100};};
 await assert.rejects(handleBilling(ctx,'product-change-preview',{tier:'pro',interval:'month'}),{code:'BILLING_CHANGED'});
 assert.equal(previews,0);
});
