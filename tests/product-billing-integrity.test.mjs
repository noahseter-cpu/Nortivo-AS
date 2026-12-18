// In-memory customer, subscription and event fixtures. No payment or network calls.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createLocalStore} from '../netlify/terminal/store-local.mjs';
import {handleBilling} from '../netlify/product/billing.mjs';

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


import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { createProductRemoteStore } from '../netlify/product/store.mjs';
import { handlePortfolio } from '../netlify/product/portfolio-service.mjs';
import { applyPortfolioCommand, calculateLedger, createPortfolio } from '../netlify/product/portfolio.mjs';

const asset={id:'XNAS:AAPL:USD',symbol:'AAPL',name:'Apple',venue:'XNAS',currency:'USD',assetType:'stock'};
async function postgres(t){
 const db=new PGlite();
 t.after(()=>db.close());
 await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;');
 for(const path of ['terminal.sql','product.sql'])await db.exec(await readFile(new URL('../supabase/'+path,import.meta.url),'utf8'));
 await db.exec('SET ROLE service_role');
 const query=async(sql,values)=>(await db.query(sql,values)).rows[0].result;
 const store=createProductRemoteStore((path,{body:b})=>{
  switch(path){
   case 'rpc/product_get':return query('SELECT public.product_get($1,$2) AS result',[b.p_ns,b.p_key]);
   case 'rpc/product_list':return query('SELECT public.product_list($1,$2,$3,$4) AS result',[b.p_ns,b.p_owner,b.p_prefix,b.p_limit]);
   case 'rpc/product_transact':return query('SELECT public.product_transact($1::jsonb) AS result',[JSON.stringify(b.p_changes)]);
   default:throw Error('Unexpected path');
  }
 });
 await store.transact([{ns:'accounts',key:USER,ownerId:USER,expectedVersion:null,value:{emailVerified:true}}]);
 return store;
}
async function book(store){
 let n=0;
 const send=command=>handlePortfolio({store,user:{kind:'user',id:USER},requireFeature:async()=>{},providers:{},now:NOW+(++n)},'product-portfolio',{requestId:'amend-fixture-'+n,command});
 const portfolioId=(await send({type:'portfolio_create',name:'My portfolio',displayCurrency:'USD'})).portfolio.id;
 const write=c=>send({portfolioId,...c});
 const opening=await write({type:'opening_position',instrument:asset,instrumentId:asset.id,quantity:'10',unitCost:'100',purchaseDate:'2026-11-01'});
 return {write,portfolioId,original:opening.portfolio.transactions[0]};
}
for(const sql of [false,true])test('Existing holding accepts a sale with identical listing fields • '+(sql?'PostgreSQL JSONB':'control SQLite'),async t=>{
 const store=sql?await postgres(t):(await fixture(t)).store;
 const {write,portfolioId}=await book(store);
 const existing=(await store.get('portfolios',USER+':'+portfolioId)).value.instruments[asset.id];
 assert.deepEqual(existing,asset);
 const sold=await write({type:'transaction_add',kind:'sell',instrument:asset,instrumentId:asset.id,quantity:'2',unitPrice:'120',date:'2026-11-16'}).catch(e=>{if(e.code==='INSTRUMENT_CONFLICT')return {error:e.code};throw e;});
 t.diagnostic(JSON.stringify({storedKeys:Object.keys(existing),inputKeys:Object.keys(asset),error:sold.error,remaining:sold.summary?.holdings[0].quantity}));
 assert.equal(sold.summary?.holdings[0].quantity,'8');
});

for(const drift of [false,true])test('Instant upgrade must not submit a changed invoice amount • '+(drift?'new preview differs':'control amount unchanged'),async t=>{
 const f=await fixture(t),plan={tier:'pro',interval:'month'};
 const start=planContext(f,NOW),commit=planContext(f,NOW+1000);
 let due=100,previews=0,writes=0;
 f.stripe.invoices.createPreview=async()=>{previews++;return {amount_due:due,currency:'usd'};};
 const preview=await handleBilling(start,'product-change-preview',plan);
 assert.equal(preview.amountDue,100);
 if(drift)due=500;
 f.stripe.subscriptions.update=async(id,patch)=>{
  writes++;
  const sub=f.subs.get(id);
  sub.items.data[0].price=await f.stripe.prices.retrieve(patch.items[0].price);
  sub.latest_invoice.lines.data[0].pricing.price_details.price=patch.items[0].price;
  sub.latest_invoice.lines.data[0].amount=due;
  sub.latest_invoice.amount_due=due;
  return structuredClone(sub);
 };
 const result=await handleBilling(commit,'product-change',{...plan,requestId:'approved-plan-upgrade',previewId:preview.previewId})
   .catch(e=>{if(['BILLING_CHANGED','PREVIEW_EXPIRED'].includes(e.code))return {blocked:e.code};throw e;});
 t.diagnostic(JSON.stringify({previewed:preview.amountDue,latest:due,previews,writes,tier:result.billing?.tier,blocked:result.blocked}));
 assert.equal(writes,drift?0:1);
});

for(const raced of [false,true])test('Initial scheduled change must not reintroduce a released change • '+(raced?'cancel in same millisecond':'control unchanged'),async t=>{
 const f=await fixture(t),plan={tier:'portfolio',interval:'year'};
 const ctx=planContext(f,NOW),commit=planContext(f,NOW+1),sub=f.subs.get(CURRENT);
 let schedule;
 f.stripe.subscriptions.update=async(id,patch)=>{sub.cancel_at_period_end=patch.cancel_at_period_end;return structuredClone(sub);};
 f.stripe.subscriptionSchedules={
  create:async()=>{sub.schedule='sched_local';return {id:sub.schedule,current_phase:{start_date:sub.items.data[0].current_period_start}};},
  release:async()=>{sub.schedule=null;schedule.status='released';},
  retrieve:async()=>structuredClone(schedule),
  update:async(id,patch)=>{
   schedule={id,status:'active',subscription:CURRENT,customer:CUSTOMER,livemode:false,...structuredClone(patch)};
   const ack=structuredClone(schedule);
   if(raced)await handleBilling(planContext(f,NOW+1),'product-cancel',{requestId:'cancel-during-plan-ack'});
   return ack;
  }
 };
 const preview=await handleBilling(ctx,'product-change-preview',plan);
 const res=await handleBilling(commit,'product-change',{...plan,previewId:preview.previewId,requestId:'schedule-annual-change'})
  .catch(e=>{if(e.code==='BILLING_CHANGED')return {blocked:e.code};throw e;});
 const stored=await f.readBilling();
 t.diagnostic(JSON.stringify({provider:schedule.status,scheduled:res.scheduled,cancel:stored.cancelAtPeriodEnd,pending:stored.changePending}));
 assert.deepEqual([Boolean(res.scheduled),Boolean(stored.changePending)],[!raced,!raced]);
});

import { handleAccount } from '../netlify/product/auth.mjs';
async function checkoutFixture(t) {
 const f=await fixture(t);
 f.subs.clear();
 const row=await f.store.get('accounts',USER),account={emailVerified:true,locale:'en',billing:{status:'none'}};
 assert.equal((await f.store.transact([{ns:'accounts',key:USER,ownerId:USER,expectedVersion:row.version,value:account}])).status,'applied');
 const ctx=now=>({...planContext(f,now),account,origin:'https://customer.invalid'});
 const body={requestId:'stable-checkout',tier:'portfolio',interval:'month'};
 const send=now=>handleBilling(ctx(now),'product-checkout',body);
 return {f,ctx,send,body};
}
for(const locale of ['en','nb'])test('Lost checkout acknowledgement preserves the initial idempotent payload • '+(locale==='en'?'control same locale':'language changed'),async t=>{
 const {f,ctx,send,body}=await checkoutFixture(t);
 const attempts=[];
 f.stripe.checkout={sessions:{
   create:async (params,{idempotencyKey})=>{
    attempts.push({params,idempotencyKey});
    if(attempts.length===1)throw Error('Simulated lost checkout response');
    return {id:'sess_orig',url:'https://checkout.invalid/session'};
   }
 }};
 await assert.rejects(send(NOW),/Simulated lost checkout response/);
 await handleAccount(ctx(NOW+500),'product-select-plan',{...body,locale});
 await send(NOW+1000);
 assert.equal(attempts.length,2);
 const sameKey=attempts[0].idempotencyKey===attempts[1].idempotencyKey;
 t.diagnostic(JSON.stringify({sameKey,locales:attempts.map(a=>a.params.locale),sameSuccessUrl:attempts[0].params.success_url===attempts[1].params.success_url}));
 assert.ok(sameKey);
 assert.deepEqual(attempts[1].params,attempts[0].params);
});
for(const expired of [false,true])test('Duplicate checkout does not direct a customer to an expired session • '+(expired?'expired':'control open'),async t=>{
 const {f,send}=await checkoutFixture(t);
 const first={id:'session_one',url:'https://checkout.invalid/initial',status:'open',expires_at:(NOW+DAY)/1000};
 let reads=0,creates=0;
 f.stripe.checkout={sessions:{
   create:async()=>{creates++;return structuredClone(first);},
   retrieve:async()=>{reads++;return structuredClone(first);}
 }};
 const initial=await send(NOW);
 if(expired)first.status='expired';
 const result=await send(NOW+(expired?DAY+1:2000)).catch(e=>{if(e.status===409)return {code:e.code};throw e;});
 t.diagnostic(JSON.stringify({expired,reads,creates,returnedInitialUrl:result.url===initial.url,error:result.code}));
 assert.equal(creates,1);
 assert.equal(result.url===initial.url,!expired);
});

for(const fractional of [false,true])test('Reverse split preserves all independently representable lots • '+(fractional?'half-unit ties':'control exact halves'),async t=>{
 const f=await fixture(t);
 const p=(await handlePortfolio({...f.context(NOW),user:{kind:'user',id:USER},requireFeature:async()=>{}},'product-portfolio',{requestId:'reverse-create',command:{type:'portfolio_create',name:'Shares'}})).portfolio;
 let n=0;
 const write=command=>handlePortfolio({...f.context(NOW+(++n)),user:{kind:'user',id:USER},requireFeature:async()=>{}},'product-portfolio',
  {requestId:'reverse-lot-'+n,command:{portfolioId:p.id,...command}});
 const quantities=[...Array(4).fill(fractional?'1.00000001':'1.00000002'),'0.00000002'];
 let basis;
 for(const quantity of quantities)basis=(await write({type:'opening_position',instrument:asset,quantity,unitCost:'100',purchaseDate:'2026-11-01'})).summary.holdings[0].costBasis;
 const split=await write({type:'transaction_add',instrumentId:asset.id,kind:'split',date:'2026-11-15',ratio:'0.5'}).catch(e=>{
  if(e.code==='INVALID_SPLIT')return {code:e.code};throw e;
 });
 const holding=split.summary?.holdings[0];
 t.diagnostic(JSON.stringify({before:quantities,expectedAfter:fractional?'2.00000003':'2.00000005',actual:holding?.quantity,error:split.code}));
 assert.equal(holding?.quantity,fractional?'2.00000003':'2.00000005');
 assert.equal(holding.lots.length,5);
 assert.equal(holding.costBasis,basis);
});

async function upgradeFixture(t){
 const f=await fixture(t), plan={tier:'pro',interval:'month'};
 const start=planContext(f,NOW),commit=planContext(f,NOW+1000);
 const terms={amount_due:100,currency:'usd'};
 const requests=[],updates=[];
 f.stripe.invoices.createPreview=async params=>{
  requests.push(structuredClone(params));
  return {...terms};
 };
 const sub=f.subs.get(CURRENT);
 const invoice={id:'in_upgrade',status:'open',amount_remaining:100,...terms,hosted_invoice_url:'https://checkout.invalid/invoice'};
 f.stripe.subscriptions.update=async(id,params)=>{
  assert.equal(id,CURRENT);
  updates.push(structuredClone(params));
  sub.pending_update={expires_at:END/1000};
  sub.latest_invoice=invoice;
  return structuredClone(sub);
 };
 const {previewId}=await handleBilling(start,'product-change-preview',plan);
 const submit=(requestId='upgrade-approval')=>handleBilling(commit,'product-change',{...plan,requestId,previewId});
 return {f,sub,submit,invoice,terms,requests,updates};
}

for(const drift of [{currency:'eur'},{currency:undefined},{amount_due:500},{amount_due:-1},{amount_due:100.5}]){
 test('Changed or ambiguous upgrade terms consume the original approval • '+Object.entries(drift).flat().join('='),async t=>{
  const {terms,submit,requests,updates}=await upgradeFixture(t);
  Object.assign(terms,drift);
  await assert.rejects(submit(),{code:'BILLING_CHANGED'});
  assert.deepEqual(requests[0],requests[1]);
  Object.assign(terms,{currency:'usd',amount_due:100});
  await assert.rejects(submit(),{code:'BILLING_CHANGED'});
  await assert.rejects(submit('second-tab-upgrade'),{code:'BILLING_CHANGED'});
  assert.equal(updates.length,0);
  assert.equal(requests.length,2);
 });
}

test('Two tabs submitting the same approval can make only one provider change',async t=>{
 const {submit,requests,updates}=await upgradeFixture(t);
 const results=await Promise.allSettled([submit(),submit('another-request')]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(results.find(r=>r.status==='rejected').reason.code,'BILLING_CHANGED');
 assert.equal(updates.length,1);
 assert.deepEqual(requests[0],requests[1]);
 assert.equal(updates[0].proration_date,requests[0].subscription_details.proration_date);
});

for(const drift of [{currency:'eur'},{amount_due:500},{amount_remaining:500},{currency:undefined}]){
 test('Provider invoice drift after dispatch requires durable review • '+Object.entries(drift).flat().join('='),async t=>{
  const {f,submit,invoice,updates}=await upgradeFixture(t);
  Object.assign(invoice,drift);
  await assert.rejects(submit(),{code:'BILLING_REVIEW_REQUIRED'});
  assert.equal((await f.readBilling()).tier,'portfolio');
  Object.assign(invoice,{currency:'usd',amount_due:100,amount_remaining:100});
  await assert.rejects(submit(),{code:'BILLING_REVIEW_REQUIRED'});
  assert.equal(updates.length,1);
 });
}

test('Lost acknowledgement on a mismatched invoice cannot dispatch the change twice',async t=>{
 const {f,submit,invoice,updates}=await upgradeFixture(t);
 const update=f.stripe.subscriptions.update;
 f.stripe.subscriptions.update=async(...args)=>{await update(...args);throw Error('Lost invoice response');};
 invoice.amount_due=500;
 await assert.rejects(submit(),/Lost invoice response/);
 await assert.rejects(submit(),{code:'BILLING_REVIEW_REQUIRED'});
 await assert.rejects(submit(),{code:'BILLING_REVIEW_REQUIRED'});
 assert.equal(updates.length,1);
});

test('Completed request replay verifies the current invoice before sharing a payment URL',async t=>{
 const {submit,invoice,updates}=await upgradeFixture(t);
 assert.equal((await submit()).paymentUrl,invoice.hosted_invoice_url);
 assert.equal((await submit()).paymentUrl,invoice.hosted_invoice_url);
 invoice.amount_due=500;
 await assert.rejects(submit(),{code:'BILLING_REVIEW_REQUIRED'});
 invoice.amount_due=100;
 invoice.hosted_invoice_url='https://checkout.invalid/other';
 await assert.rejects(submit(),{code:'BILLING_REVIEW_REQUIRED'});
 assert.equal(updates.length,1);
});

for(const status of ['complete','expired','open']){
 test('Lost checkout response retrieves current status before returning a cached creation URL • '+status,async t=>{
  const {f,send}=await checkoutFixture(t);
  const first={id:'session_original',url:'https://checkout.invalid/original',status:'open',expires_at:(NOW+DAY)/1000};
  const keys=[];
  f.stripe.checkout={sessions:{
   create:async(params,{idempotencyKey})=>{
    keys.push(idempotencyKey);
    if(keys.length===1)throw Error('Original acknowledgement lost');
    return {...first};
   },
   retrieve:async id=>{assert.equal(id,first.id);return {...first,status};}
  }};
  await assert.rejects(send(NOW),/Original acknowledgement lost/);
  if(status==='open')assert.equal((await send(NOW+100)).url,first.url);
  else await assert.rejects(send(NOW+100),{code:'CHECKOUT_EXPIRED'});
  assert.equal(keys.length,2);
  assert.equal(keys[0],keys[1]);
 });
}

test('A true listing mismatch still blocks the sale after a JSONB round trip',async t=>{
 const {write}=await book(await postgres(t));
 const sale={type:'transaction_add',kind:'sell',instrumentId:asset.id,quantity:'2',unitPrice:'120',date:'2026-11-16'};
 for(const patch of [{assetType:'etf'},{name:'Different Name'},{currency:'NOK'}]){
  await assert.rejects(write({...sale,instrument:{...asset,...patch}}),{code:'INSTRUMENT_CONFLICT'});
 }
 const sold=await write({...sale,instrument:asset});
 assert.equal(sold.summary.holdings[0].quantity,'8');
 assert.equal(sold.summary.holdings[0].costBasis,'800');
});

test('Splits below the precision needed for all lots still require an explicit correction',async t=>{
 const {write}=await book((await fixture(t)).store);
 await write({type:'opening_position',instrument:asset,quantity:'0.00000001',unitCost:'100',purchaseDate:'2026-11-01'});
 const split=ratio=>write({type:'transaction_add',instrumentId:asset.id,kind:'split',date:'2026-11-15',ratio});
 await split('0.00000002');
 await assert.rejects(split('0.05'),{code:'INVALID_SPLIT'});
});

test('Independent previews cannot issue competing updates while the original provider call is in flight',async t=>{
 const {f,submit,updates}=await upgradeFixture(t);
 const ctx=planContext(f,NOW+1000);
 f.stripe.invoices.createPreview=async()=>({amount_due:100,currency:'usd'});
 const plan={tier:'pro',interval:'month'};
 const {previewId}=await handleBilling(ctx,'product-change-preview',plan);
 const update=f.stripe.subscriptions.update;
 let attempts=0;
 f.stripe.subscriptions.update=async(...args)=>{
  attempts++;
  if(attempts===1)await assert.rejects(handleBilling(ctx,'product-change',{...plan,previewId,requestId:'second-plan-change'}),{code:'BILLING_PENDING'});
  return update(...args);
 };
 assert.equal((await submit()).paymentRequired,true);
 assert.equal(updates.length,1);
});

test('A fresh approval can replace an invoice rejected before dispatch',async t=>{
 const {f,terms,submit,updates}=await upgradeFixture(t);
 terms.amount_due=500;
 await assert.rejects(submit(),{code:'BILLING_CHANGED'});
 const ctx=planContext(f,NOW+2000),plan={tier:'pro',interval:'month'};
 f.stripe.invoices.createPreview=async()=>({amount_due:100,currency:'usd'});
 const {previewId}=await handleBilling(ctx,'product-change-preview',plan);
 const approved=await handleBilling(ctx,'product-change',{...plan,previewId,requestId:'reviewed-again'});
 assert.equal(approved.paymentRequired,true);
 assert.equal(updates.length,1);
});

test('Existing split history replays the same FIFO cost, realized gain and remaining quantity',()=>{
 let state=createPortfolio({name:'Legacy ledger'},{now:NOW});
 const write=command=>{state=applyPortfolioCommand(state,command,{now:NOW});};
 const holding=()=>calculateLedger(JSON.parse(JSON.stringify(state))).holdings.get(asset.id);
 for(let n=0;n<3;n++)write({type:'opening_position',instrument:asset,quantity:'0.00000003',unitCost:'100',purchaseDate:'2026-11-01'});
 const add=(date,input)=>write({type:'transaction_add',instrumentId:asset.id,date,...input});
 add('2026-11-02',{kind:'split',ratio:'0.4'});
 assert.deepEqual(holding().lots.map(lot=>lot.quantity),[1n,1n,2n]);
 add('2026-11-03',{kind:'sell',quantity:'0.00000002',unitPrice:'500'});
 assert.equal(holding().realized,400n);
 add('2026-11-04',{kind:'split',ratio:'0.5'});
 assert.equal(holding().quantity,1n);
 assert.equal(holding().realized,400n);
 assert.equal(holding().lots[0].cost,300n);
});

for(const [label,mutate] of [
 ['matching approval',null],
 ['annual target',sub=>{sub.pending_update.subscription_items[0].price.id='price_ty';}],
 ['quantity',sub=>{sub.pending_update.subscription_items[0].quantity=2;}],
 ['invoice owner',sub=>{sub.latest_invoice.customer='cus_another';}],
 ['linked contract',sub=>{sub.latest_invoice.parent.subscription_details.subscription='sub_other';}],
 ['invoice item',sub=>{sub.latest_invoice.lines.data[1].pricing.price_details.price='price_ty';}],
]){
 test('Lost upgrade response checks the pending target and invoice • '+label,async t=>{
  const {sub,f,submit,invoice,updates}=await upgradeFixture(t);
  const update=f.stripe.subscriptions.update;
  f.stripe.subscriptions.update=async(...args)=>{
   await update(...args);
   sub.pending_update.subscription_items=[{price:{id:'price_tm'},quantity:1}];
   invoice.customer=CUSTOMER;
   invoice.parent={subscription_details:{subscription:CURRENT}};
   invoice.lines={data:[['price_pm',-25],['price_tm',125]].map(([price,amount])=>({
    amount,currency:'usd',pricing:{price_details:{price}},parent:{subscription_item_details:{subscription:CURRENT,subscription_item:sub.items.data[0].id}}
   }))};
   throw Error('Lost response');
  };
  await assert.rejects(submit(),/Lost response/);
  if(mutate){
   mutate(sub);
   await assert.rejects(submit(),{code:'BILLING_REVIEW_REQUIRED'});
   await assert.rejects(submit(),{code:'BILLING_REVIEW_REQUIRED'});
  }else{
   assert.equal((await submit()).paymentUrl,invoice.hosted_invoice_url);
   assert.equal((await submit()).paymentUrl,invoice.hosted_invoice_url);
   invoice.id='in_other';
   await assert.rejects(submit(),{code:'BILLING_REVIEW_REQUIRED'});
  }
  assert.equal(updates.length,1);
 });
}

test('Changed invoice ID after the provider acknowledgement requires review even for identical amounts',async t=>{
 const {f,submit,invoice,updates}=await upgradeFixture(t);
 const update=f.stripe.subscriptions.update;
 f.stripe.subscriptions.update=async(...args)=>{
  const response=await update(...args);
  invoice.id='in_replaced';
  return response;
 };
 await assert.rejects(submit(),{code:'BILLING_REVIEW_REQUIRED'});
 await assert.rejects(submit(),{code:'BILLING_REVIEW_REQUIRED'});
 assert.equal(updates.length,1);
});

test('Unacknowledged legacy checkout stays pending with guidance until its actual expiration',async t=>{
 const {f,send}=await checkoutFixture(t);
 const value={idempotencyKey:'earlier-key',plan:{tier:'portfolio',interval:'month'},expiresAt:END};
 await f.store.transact([{ns:'billing_checkout',key:'test:'+USER,ownerId:USER,expectedVersion:null,value}]);
 let creates=0;
 f.stripe.checkout={sessions:{create:async()=>{creates++;return {id:'cs_new',url:'https://checkout.invalid/fresh'};}}};
 await assert.rejects(send(NOW),e=>e.code==='BILLING_PENDING'&&e.message.includes(new Date(END).toISOString()));
 assert.equal(creates,0);
 assert.equal((await send(END+1000)).url,'https://checkout.invalid/fresh');
 assert.equal(creates,1);
});

test('An expired pending upgrade cannot return the invoice link even before provider cleanup',async t=>{
 const {submit,sub,updates}=await upgradeFixture(t);
 assert.equal((await submit()).paymentRequired,true);
 sub.pending_update.expires_at=NOW/1000;
 await assert.rejects(submit(),e=>['BILLING_CHANGED','BILLING_REVIEW_REQUIRED'].includes(e.code));
 assert.equal(updates.length,1);
});

for(const reason of ['outage','new subscription','prepaid gap']){
 test('Replaying an open checkout rechecks purchase eligibility after '+reason,async t=>{
  const {f,ctx,send,body}=await checkoutFixture(t);
  const session={id:'one_checkout',url:'https://checkout.invalid/open',status:'open',expires_at:(NOW+DAY)/1000};
  let writes=0;
  f.stripe.checkout={sessions:{create:async()=>{writes++;return session;},retrieve:async()=>session}};
  await send(NOW);
  const retry=ctx(NOW+100);
  if(reason==='outage')retry.readiness.market={configured:false};
  if(reason==='new subscription')f.subs.set(CURRENT,subscription(CURRENT,END));
  if(reason==='prepaid gap'){
   const row=await f.store.get('accounts',USER);
   const billing={tier:'portfolio',paidFrom:END,paidUntil:END+DAY};
   await f.store.transact([{ns:'accounts',key:USER,ownerId:USER,expectedVersion:row.version,value:{...row.value,billing}}]);
  }
  const code=reason==='outage'?'BILLING_NOT_READY':'SUBSCRIPTION_EXISTS';
  await assert.rejects(handleBilling(retry,'product-checkout',body),{code});
  assert.equal(writes,1);
 });
}

for (const sameRequest of [true,false]) {
 test('An open checkout cannot survive a price catalog change, same request='+sameRequest,async t=>{
  const {f,ctx,send,body}=await checkoutFixture(t);
  const session={id:'one_checkout',url:'https://checkout.invalid/open',status:'open',expires_at:(NOW+DAY)/1000};
  let writes=0;
  f.stripe.checkout={sessions:{create:async()=>{writes++;return session;},retrieve:async()=>session}};
  await send(NOW);
  const retry=ctx(NOW+100);
  retry.env.STRIPE_PRICE_PORTFOLIO_MONTH='price_replacement';
  const get=f.stripe.prices.retrieve;
  f.stripe.prices.retrieve=async id=>({...await get(id==='price_replacement'?'price_pm':id),id});
  const request=sameRequest?body:{...body,requestId:'alternative-checkout'};
  await assert.rejects(handleBilling(retry,'product-checkout',request),{code:'CHECKOUT_EXPIRED'});
  assert.equal(writes,1);
 });
}

for(const sameRequest of [true,false]){
 test('Legacy checkout verifies the provider line before reusing the link, same request='+sameRequest,async t=>{
  const {f,ctx,send,body}=await checkoutFixture(t);
  const session={id:'cs_existing',url:'https://checkout.invalid/legacy',status:'open',expires_at:END/1000,
    customer:CUSTOMER,client_reference_id:USER,mode:'subscription'};
  const price={...subscription(CURRENT,END).items.data[0].price,active:true};
  let lines={data:[{quantity:1,price}],has_more:false},creates=0;
  const value={sessionId:session.id,idempotencyKey:'earlier-key',plan:{tier:'portfolio',interval:'month'},expiresAt:END};
  await f.store.transact([{ns:'billing_checkout',key:'test:'+USER,ownerId:USER,expectedVersion:null,value}]);
  f.stripe.checkout={sessions:{
   retrieve:async(id,params)=>{assert.equal(id,session.id);return {...session,line_items:params?.expand?.includes('line_items')?lines:undefined};},
   create:async()=>{creates++;throw Error('Never replace an open session');}
  }};
  assert.equal((await send(NOW)).url,session.url);
  const request=sameRequest?body:{...body,requestId:'another-request'};
  const replay=()=>handleBilling(ctx(NOW+500),'product-checkout',request);
  const [line]=lines.data;
  for(lines of [undefined,{has_more:false,data:[{...line,price:{...price,id:'price_old'}}]},
      {has_more:true,data:[line]},{has_more:false,data:[line,line]},{has_more:false,data:[{...line,quantity:2}]}]){
   await assert.rejects(replay(),{code:'CHECKOUT_EXPIRED'});
  }
  lines={has_more:false,data:[{...line,price:{...price,unit_amount:1000}}]};
  await assert.rejects(replay(),{code:'INVALID_BILLING_CATALOG'});
  lines={has_more:false,data:[line]};
  assert.equal((await replay()).url,session.url);
  assert.equal(creates,0);
 });
}

for (const [label,patch] of [
 ['price',{pricing:{price_details:{price:'price_unapproved'}}}],
 ['invoice',{invoice:'in_unrelated'}],
 ['currency',{currency:'eur'}],
 ['item',{subscription_item:'si_unrelated'}]
]) test('A pending upgrade checks '+label+' on every invoice page before sharing a payment URL', async t=>{
 const {f,submit,invoice,updates}=await upgradeFixture(t);
 const approved={id:'line_one',amount:50,invoice:invoice.id,currency:'usd',pricing:{price_details:{price:'price_tm'}}};
 invoice.lines={has_more:true,data:[approved]};
 const pages=[];
 f.stripe.invoices.listLineItems=async(id,{starting_after})=>{
  pages.push(starting_after);
  assert.equal(id,invoice.id);
  return !starting_after?invoice.lines:{data:[{...approved,id:'line_two',...patch}],has_more:false};
 };
 await assert.rejects(submit(),{code:'BILLING_REVIEW_REQUIRED'});
 assert.deepEqual(pages,[undefined,approved.id]);
 await assert.rejects(submit(),{code:'BILLING_REVIEW_REQUIRED'});
 assert.equal(updates.length,1);
});

test('Unconfirmed upgrade invoice pages block payment until a complete retry without a second update',async t=>{
 const {f,submit,updates,invoice}=await upgradeFixture(t);
 const line={id:'line_one',amount:100,currency:'usd',pricing:{price_details:{price:'price_tm'}}};
 invoice.lines={data:[line],has_more:true};
 await assert.rejects(submit(),{code:'BILLING_PENDING'});
 f.stripe.invoices.listLineItems=async()=>({data:[line],has_more:false});
 assert.equal((await submit()).paymentUrl,invoice.hosted_invoice_url);
 assert.equal(updates.length,1);
});

for(const [field,value] of Object.entries({customer:'cus_unrelated',mode:'payment',client_reference_id:'other-user',livemode:true,currency:'eur'})){
 test('Saved checkout cannot override a contradictory provider '+field+' on replay or reuse',async t=>{
  const {f,send,body,ctx}=await checkoutFixture(t);
  const session={id:'cs_local',url:'https://checkout.invalid/open',status:'open',expires_at:(NOW+DAY)/1000,
    customer:CUSTOMER,mode:'subscription',client_reference_id:USER,livemode:false,currency:'usd'};
  let creates=0;
  f.stripe.checkout={sessions:{create:async()=>{creates++;return session;},retrieve:async()=>({...session,[field]:value})}};
  assert.equal((await send(NOW)).url,session.url);
  await assert.rejects(send(NOW+200),{code:'CHECKOUT_EXPIRED'});
  await assert.rejects(handleBilling(ctx(NOW+300),'product-checkout',{...body,requestId:'new-session-request'}),{code:'CHECKOUT_EXPIRED'});
  assert.equal(creates,1);
 });
}

test('A resumed checkout checks the current provider session even after a lost creation receipt',async t=>{
 const {f,send}=await checkoutFixture(t);
 let creates=0;
 const session={id:'local',url:'https://checkout.invalid/session',status:'open',expires_at:(NOW+DAY)/1000};
 f.stripe.checkout={sessions:{
  create:async()=>{if(!creates++)throw Error('Lost response');return session;},
  retrieve:async()=>({...session,customer:'cus_unrelated'})
 }};
 await assert.rejects(send(NOW),/Lost response/);
 await assert.rejects(send(NOW+100),{code:'CHECKOUT_EXPIRED'});
});

test('A checkout with an explicit wrong provider reference cannot be returned to the customer',async t=>{
 const {f,send}=await checkoutFixture(t);
 f.stripe.checkout={sessions:{create:async()=>({id:'local',url:'https://checkout.invalid/open',client_reference_id:'other-user'})}};
 await assert.rejects(send(NOW),{code:'CHECKOUT_EXPIRED'});
});

test('Completed checkout retry cannot resurrect an archived price under its unchanged ID',async t=>{
 const {f,ctx,send,body}=await checkoutFixture(t);
 const session={id:'local',url:'https://checkout.invalid/session',status:'open',expires_at:(NOW+DAY)/1000};
 let creates=0;
 f.stripe.checkout={sessions:{create:async()=>{creates++;return session;},retrieve:async()=>session}};
 await send(NOW);
 const next=ctx(NOW+100),get=next.stripe.prices.retrieve;
 next.stripe.prices.retrieve=async id=>({...await get(id),active:id!=='price_pm'});
 await assert.rejects(handleBilling(next,'product-checkout',body),{code:'INVALID_BILLING_CATALOG'});
 assert.equal(creates,1);
});

test('Matching amounts on another catalog ID cannot confirm the selected price',async t=>{
 const {f,ctx,body}=await checkoutFixture(t);
 let creates=0;
 f.stripe.checkout={sessions:{create:async()=>{creates++;return {id:'local',url:'https://checkout.invalid/session'};}}};
 const current=ctx(NOW),get=current.stripe.prices.retrieve;
 current.stripe.prices.retrieve=async id=>({...await get(id),id:'price_unrelated'});
 await assert.rejects(handleBilling(current,'product-checkout',body),{code:'INVALID_BILLING_CATALOG'});
 assert.equal(creates,0);
});
