import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import Stripe from 'stripe';
import * as OTPAuth from 'otpauth';
import { createLocalStore } from '../netlify/terminal/store-local.mjs';
import { createInitialState } from '../netlify/terminal/engine.mjs';
import { hashPassword } from '../netlify/terminal/auth.mjs';
import { COOKIE,csrfToken,SESSION_TTL,sha256,token } from '../netlify/terminal/security.mjs';
import { handlePublicAuth,ensureAccount,handleAccount } from '../netlify/product/auth.mjs';
import { handleMfa,requireStepUp } from '../netlify/product/mfa.mjs';
import { deriveEntitlements,requireEntitlement } from '../netlify/product/entitlements.mjs';
import { getPlanCatalog } from '../netlify/product/plans.mjs';
import { handleBilling,reconcileSubscription,processStripeEvent,billingReady,STRIPE_API_VERSION } from '../netlify/product/billing.mjs';
import { createStripeWebhookHandler } from '../netlify/functions/stripe-webhook.mjs';
import { BILLING_CONFIRMATION_MS } from '../netlify/product/billing-confirmation.mjs';
const NOW=Date.parse('2026-11-18T12:00:00Z');
const USER='a1111111-1111-4111-8111-111111111111';
const OTHER='b2222222-2222-4222-8222-222222222222';
const ENV={PRODUCT_ENABLED:'true',PRODUCT_TEST_MODE:'true',STRIPE_MODE:'test',STRIPE_SECRET_KEY:'sk_test_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture_only',STRIPE_PORTAL_CONFIGURATION:'bpc_fixture',STRIPE_PRICE_PORTFOLIO_MONTH:'price_pm',STRIPE_PRICE_PORTFOLIO_YEAR:'price_py',STRIPE_PRICE_PRO_MONTH:'price_tm',STRIPE_PRICE_PRO_YEAR:'price_ty',PRODUCT_ENCRYPTION_KEY:Buffer.alloc(32,17).toString('base64url')};
async function fixture(t){const legacyStore=await createLocalStore(':memory:');t.after(()=>legacyStore.close());const user={id:USER,kind:'user',email:'owner@example.test',password_hash:await hashPassword('a-valid-long-password'),name:'Owner',created_at:NOW,expires_at:null};await legacyStore.createUser(user,createInitialState({now:NOW}));const emails=[];const ctx={store:legacyStore.product,legacyStore,user,sessionHash:'a'.repeat(64),env:ENV,now:NOW,origin:'https://terminal.test',fetcher:()=>{throw Error('No network permitted in fixtures');},rate:async()=>{},ip:'fixture',testEmail:async m=>emails.push(m)};ctx.account=(await ensureAccount(ctx)).value;ctx.requireStepUp=scope=>requireStepUp(ctx,scope);return {ctx,emails};}
async function setAccount(ctx,patch){const r=await ctx.store.get('accounts',USER);await ctx.store.transact([{ns:'accounts',key:USER,ownerId:USER,expectedVersion:r.version,value:{...r.value,...patch}}]);ctx.account=(await ctx.store.get('accounts',USER)).value;}
async function billingMap(ctx){await ctx.store.transact([{ns:'billing_customers',key:'test:customer:cus_fixture',ownerId:USER,expectedVersion:null,value:{userId:USER,mode:'test'}},{ns:'billing_customers',key:`test:${USER}`,ownerId:USER,expectedVersion:null,value:{customerId:'cus_fixture',mode:'test'}}]);}
const sub=(extra={})=>{const s={id:'sub_fixture',customer:'cus_fixture',livemode:false,metadata:{nortivo_user:USER},status:'active',pending_update:null,cancel_at_period_end:false,latest_invoice:{id:'in_paid',status:'paid',amount_remaining:0},items:{data:[{id:'si_fixture',quantity:1,price:{id:'price_pm',livemode:false,currency:'usd',unit_amount:2000,type:'recurring',recurring:{interval:'month',interval_count:1}},current_period_start:NOW/1000-1000,current_period_end:NOW/1000+86400}]},...extra};if(!extra.latest_invoice){const i=s.items.data[0];s.latest_invoice.lines={has_more:false,data:[{currency:'usd',amount:i.price.unit_amount,parent:{subscription_item_details:{subscription:s.id,subscription_item:i.id}},pricing:{price_details:{price:i.price.id}},period:{start:i.current_period_start,end:i.current_period_end}}]};}return s;};

function proReady() {
 const ready = {configured:true,permissionsReady:true,reachable:true,freshness:'current'};
 return {
  market:{...ready,customerExecutionFeed:true},news:ready,calendar:ready,ai:ready,email:ready,
  broker:{...ready,purchasable:true},worker:ready,strategy:{supported:true},
 };
}

async function billingRequests(t) {
 const {ctx}=await fixture(t),{createTerminalHandler}=await import('../netlify/functions/terminal.mjs');
 await setAccount(ctx,{emailVerified:true});
 await billingMap(ctx);
 let created=0;
 const env={...ENV,TERMINAL_ORIGIN:ctx.origin,TERMINAL_SESSION_SECRET:'fixture-only-billing-session-secret'};
 const stripe={billingPortal:{sessions:{create:async()=>{created++;return {url:'https://billing.stripe.com/fixture'};}}},subscriptions:{list:async()=>({data:[],has_more:false})}};
 const handler=createTerminalHandler({store:ctx.legacyStore,env,now:()=>ctx.now,stripe});
 async function openSession() {
  const raw=token(),sessionHash=sha256(raw),created_at=ctx.now-86_400_000;
  await ctx.legacyStore.createSession({token_hash:sessionHash,user_id:USER,created_at,expires_at:created_at+SESSION_TTL});
  return {sessionHash,async post(action,body={},confirmation,override={}){
   const response=await handler({httpMethod:'POST',rawUrl:`${ctx.origin}/.netlify/functions/terminal?action=${action}`,queryStringParameters:{action},headers:{origin:ctx.origin,'content-type':'application/json',cookie:`${COOKIE}=${raw}`,'x-csrf-token':csrfToken(raw,env.TERMINAL_SESSION_SECRET),...(confirmation?{'x-nortivo-billing-confirmation':confirmation}:{}),...override},body:JSON.stringify(body)});
   return {status:response.statusCode,body:JSON.parse(response.body),headers:response.headers};
  }};
 }
 return {ctx,openSession,portalCalls:()=>created};
}

test('billing routes require a fresh confirmation before reaching Stripe or returning an existing receipt',async t=>{
 const {ctx,openSession,portalCalls}=await billingRequests(t),first=await openSession(),second=await openSession();
 const request={requestId:'billing-confirmation-test'};
 for(const action of ['product-checkout','product-portal','product-change-preview','product-change','product-cancel','product-resume']){
  const result=await first.post(action,request);
  assert.equal(result.status,403,action);
  assert.equal(result.body.error.code,'BILLING_CONFIRMATION_REQUIRED',action);
 }
 assert.equal(portalCalls(),0);
 assert.equal(await ctx.store.get('receipts',`${USER}:billing:${request.requestId}`),null);
 assert.equal((await first.post('product-refresh',{requestId:'billing-refresh-test'})).status,200);

 const password={password:'a-valid-long-password'};
 assert.equal((await first.post('product-billing-confirm',password,undefined,{'x-csrf-token':''})).body.error.code,'CSRF_FAILED');
 assert.equal((await first.post('product-billing-confirm',{password:'incorrect-fixture-password'})).body.error.code,'PASSWORD_INVALID');
 const {status,body,headers}=await first.post('product-billing-confirm',password);
 assert.equal(status,200);
 assert.match(headers['Cache-Control'],/no-store/i);
 assert.equal(body.expiresAt,NOW+BILLING_CONFIRMATION_MS);
 const proof=await ctx.store.get('tokens',`billing-confirmation:${USER}`);
 assert.equal(proof.value.hash,sha256(body.confirmation));
 assert.equal(proof.value.sessionHash,first.sessionHash);
 assert.equal(JSON.stringify(proof).includes(body.confirmation),false);

 assert.equal((await second.post('product-portal',request,body.confirmation)).body.error.code,'BILLING_CONFIRMATION_REQUIRED');
 assert.equal((await first.post('product-portal',request,body.confirmation)).status,200);
 assert.equal((await first.post('product-portal',request)).body.error.code,'BILLING_CONFIRMATION_REQUIRED');
 assert.equal((await first.post('product-portal',request,body.confirmation)).body.duplicate,true);
 assert.equal(portalCalls(),1);
 ctx.now=body.expiresAt;
 assert.equal((await first.post('product-portal',request,body.confirmation)).body.error.code,'BILLING_CONFIRMATION_REQUIRED');
});

test('an enrolled account confirms billing with its password and an unused second factor',async t=>{
 const {ctx,openSession,portalCalls}=await billingRequests(t),browser=await openSession();
 const password={password:'a-valid-long-password'},recoveryCode='billing-test-recovery';
 const initial=await browser.post('product-billing-confirm',password);
 assert.equal(initial.status,200);
 await ctx.store.transact([{ns:'mfa',key:USER,ownerId:USER,expectedVersion:null,value:{enabled:true,createdAt:NOW,recoveryHashes:[sha256(recoveryCode)]}}]);
 const command={requestId:'billing-mfa-session-test'};
 assert.equal((await browser.post('product-portal',command,initial.body.confirmation)).body.error.code,'BILLING_CONFIRMATION_REQUIRED');
 assert.equal((await browser.post('product-billing-confirm',password)).body.error.code,'BILLING_FACTOR_REQUIRED');
 const confirmed=await browser.post('product-billing-confirm',{...password,recoveryCode});
 assert.equal(confirmed.status,200);
 assert.equal((await browser.post('product-billing-confirm',{...password,recoveryCode})).body.error.code,'MFA_INVALID');
 assert.equal(await ctx.store.get('mfa_sessions',browser.sessionHash),null);
 assert.equal((await browser.post('product-portal',command,confirmed.body.confirmation)).status,200);
 await ctx.legacyStore.deleteSession(browser.sessionHash);
 assert.equal((await browser.post('product-portal',command,confirmed.body.confirmation)).body.error.code,'AUTH_REQUIRED');
 assert.equal(portalCalls(),1);
});

test('a session revoked during billing authorization never opens the customer portal',async t=>{
 const {ctx,openSession,portalCalls}=await billingRequests(t),browser=await openSession();
 const confirmed=await browser.post('product-billing-confirm',{password:'a-valid-long-password'});
 assert.equal(confirmed.status,200);
 const lookup=ctx.legacyStore.getSession.bind(ctx.legacyStore);
 let reads=0;
 ctx.legacyStore.getSession=async(hash,time)=>{
  if(++reads===2)await ctx.legacyStore.deleteSession(hash);
  return lookup(hash,time);
 };
 const blocked=await browser.post('product-portal',{requestId:'billing-session-revoked-mid-request'},confirmed.body.confirmation);
 assert.equal(blocked.body.error.code,'AUTH_REQUIRED');
 assert.equal(portalCalls(),0);
});

test('same SQLite generic CAS is atomic, owner immutable, no ABA and bounded',async t=>{const {ctx}=await fixture(t);const put=(key,value,expectedVersion=null,ownerId=USER)=>({ns:'ai_usage',key,ownerId,expectedVersion,value});assert.equal((await ctx.store.transact([put('usage',{count:0})])).status,'applied');const r=await ctx.store.get('ai_usage','usage');assert.equal((await ctx.store.transact([put('usage',{count:1},r.version),put('quota',{count:1})])).status,'applied');assert.equal((await ctx.store.transact([put('usage',{count:9},r.version),put('uncommitted',{count:1})])).status,'conflict');assert.equal(await ctx.store.get('ai_usage','uncommitted'),null);await assert.rejects(()=>ctx.store.transact([put('usage',{count:9},2,OTHER)]),e=>e.code==='RECORD_OWNER');await ctx.store.transact([put('usage',null,2)]);assert.equal(await ctx.store.get('ai_usage','usage'),null);await assert.rejects(()=>ctx.store.transact([put('usage',{count:9},null,OTHER)]),e=>e.code==='RECORD_OWNER');await ctx.store.transact([put('usage',{count:2})]);assert.equal((await ctx.store.get('ai_usage','usage')).version,4);assert.equal((await ctx.store.transact([put('usage',{count:9},1)])).status,'conflict');await assert.rejects(()=>ctx.store.transact([put('huge',{text:'x'.repeat(250001)})]),e=>e.code==='RECORD_LIMIT');});

test('per-record AI CAS allows one concurrent quota reservation and all-or-nothing receipt',async t=>{const {ctx}=await fixture(t);await ctx.store.transact([{ns:'ai_usage',key:USER,ownerId:USER,expectedVersion:null,value:{requests:0,limit:1}}]);const reserve=async id=>{const r=await ctx.store.get('ai_usage',USER);return ctx.store.transact([{ns:'ai_usage',key:USER,ownerId:USER,expectedVersion:r.version,value:{requests:r.value.requests+1,limit:1}},{ns:'ai_requests',key:`${USER}:${id}`,ownerId:USER,expectedVersion:null,value:{reserved:true}}]);};const results=await Promise.all([reserve('a'),reserve('b')]);assert.equal(results.filter(r=>r.status==='applied').length,1);assert.equal((await ctx.store.list('ai_requests',{ownerId:USER})).length,1);assert.equal((await ctx.store.get('ai_usage',USER)).value.requests,1);});

test('existing identity, state/history and password stay intact while verification is additive',async t=>{const {ctx}=await fixture(t),before=await ctx.legacyStore.getState(USER);const a=await ensureAccount(ctx);assert.equal(a.value.emailVerified,false);assert.equal((await ctx.legacyStore.findUserByEmail(ctx.user.email)).id,USER);assert.deepEqual(await ctx.legacyStore.getState(USER),before);assert.equal((await ctx.legacyStore.findUserById(USER)).password_hash,ctx.user.password_hash);});

test('investment-host verification and recovery retain existing identity and keep one-time tokens in fragments',async t=>{
 const {ctx,emails}=await fixture(t),before=await ctx.legacyStore.getState(USER);ctx.origin='https://invest.nortivo.no';
 await handleAccount(ctx,'product-resend',{});
 const verify=new URL(emails.at(-1).url);assert.equal(verify.origin,ctx.origin);assert.equal(verify.pathname,'/en/portfolio/');assert.equal(verify.search,'');assert.ok(verify.hash.startsWith('#verify='));
 await handlePublicAuth({...ctx,user:null},'product-forgot',{email:ctx.user.email});
 const recovery=new URL(emails.at(-1).url);assert.equal(recovery.origin,ctx.origin);assert.equal(recovery.pathname,'/en/portfolio/');assert.equal(recovery.search,'');assert.ok(recovery.hash.startsWith('#reset='));
 assert.equal((await ctx.legacyStore.findUserByEmail(ctx.user.email)).id,USER);assert.deepEqual(await ctx.legacyStore.getState(USER),before);
});

test('registration retains journey; verification single-use, expiry, wrong-owner and recovery revoke all sessions',async t=>{const {ctx,emails}=await fixture(t);let created;await handlePublicAuth({...ctx,user:null},'signup',{email:'new@example.test',password:'a-valid-new-password',tier:'pro',interval:'year',locale:'nb',returnPath:'/nb/terminal/'},async user=>{created=user;return {ok:true};});created=await ctx.legacyStore.findUserByEmail('new@example.test');assert.ok(created.id!==USER);const stored=await ctx.store.get('accounts',created.id);assert.deepEqual(stored.value.selectedPlan,{tier:'pro',interval:'year'});assert.equal(stored.value.returnPath,'/nb/terminal/');const verify=new URL(emails[0].url).hash.slice('#verify='.length);await assert.rejects(()=>handlePublicAuth({...ctx,user:ctx.user},'product-verify',{token:verify}),e=>e.code==='TOKEN_OWNER');await assert.rejects(()=>handlePublicAuth({...ctx,user:null,now:NOW+86400001},'product-verify',{token:verify}),e=>e.code==='TOKEN_INVALID');await handlePublicAuth({...ctx,user:null},'product-verify',{token:verify});await assert.rejects(()=>handlePublicAuth({...ctx,user:null},'product-verify',{token:verify}),e=>e.code==='TOKEN_INVALID');await ctx.legacyStore.createSession({token_hash:'1'.repeat(64),user_id:USER,created_at:NOW,expires_at:NOW+100000});await ctx.legacyStore.createSession({token_hash:'2'.repeat(64),user_id:USER,created_at:NOW,expires_at:NOW+100000});await handlePublicAuth({...ctx,user:null},'product-forgot',{email:ctx.user.email});const reset=new URL(emails.at(-1).url).hash.slice('#reset='.length);await handlePublicAuth({...ctx,user:null},'product-reset',{token:reset,password:'a-valid-replaced-password'});assert.equal(await ctx.legacyStore.getSession('1'.repeat(64),NOW),null);assert.equal(await ctx.legacyStore.getSession('2'.repeat(64),NOW),null);await assert.rejects(()=>handlePublicAuth({...ctx,user:null},'product-reset',{token:reset,password:'a-valid-replaced-password'}),e=>e.code==='TOKEN_INVALID');assert.deepEqual((await ctx.legacyStore.getState(USER)).state,createInitialState({now:NOW}));});

test('OTP library enrollment encrypts secret, rejects replay and step-up expires',async t=>{const {ctx}=await fixture(t);await setAccount(ctx,{emailVerified:true});const enrollment=await handleMfa(ctx,'product-mfa-enroll',{password:'a-valid-long-password'});const stored=await ctx.store.get('mfa',USER);assert.equal(JSON.stringify(stored.value).includes(enrollment.secret),false);const otp=new OTPAuth.TOTP({secret:OTPAuth.Secret.fromBase32(enrollment.secret),period:30,digits:6,algorithm:'SHA1'});const code=otp.generate({timestamp:NOW});const confirmation=await handleMfa(ctx,'product-mfa-confirm',{code});assert.equal(confirmation.recoveryCodes.length,8);await assert.rejects(()=>handleMfa(ctx,'product-mfa-stepup',{code,scope:'execution'}),e=>e.code==='MFA_INVALID');await handleMfa({...ctx,now:NOW+30000},'product-mfa-stepup',{code:otp.generate({timestamp:NOW+30000}),scope:'execution'});await requireStepUp({...ctx,now:NOW+30000},'execution');await assert.rejects(()=>requireStepUp({...ctx,now:NOW+700000},'execution'),e=>e.code==='STEP_UP_REQUIRED');await handleMfa(ctx,'product-mfa-stepup',{recoveryCode:confirmation.recoveryCodes[0]});await assert.rejects(()=>handleMfa(ctx,'product-mfa-stepup',{recoveryCode:confirmation.recoveryCodes[0]}),e=>e.code==='MFA_INVALID');});

test('catalog is exact; tier-independent interval features and expiry preserve no unearned entitlements',()=>{const c=getPlanCatalog();assert.deepEqual(c.plans.map(p=>[p.prices.month.amount,p.prices.year.amount,p.prices.year.monthlyEquivalent,p.prices.year.savings]),[[2000,19200,1600,4800],[7500,72000,6000,18000]]);assert.equal(c.annualDiscountPercent,20);assert.equal(deriveEntitlements({emailVerified:true,billing:{tier:'portfolio',paidUntil:NOW+100}},NOW).features.includes('order.submit'),false);assert.throws(()=>requireEntitlement({emailVerified:true,billing:{tier:'pro',paidUntil:NOW-1}},'portfolio.write',NOW),e=>e.code==='UPGRADE_REQUIRED');assert.equal(deriveEntitlements({emailVerified:false,billing:{tier:'pro',paidUntil:NOW+1000}},NOW).tier,'none');});

test('checkout fails closed if mandatory service lacks a real successful readiness probe',async t=>{const {ctx}=await fixture(t);await setAccount(ctx,{emailVerified:true});let called=false;ctx.stripe={checkout:{sessions:{create:async()=>{called=true;}}}};assert.equal(billingReady({...ctx,readiness:{}},'portfolio').ready,false);await assert.rejects(()=>handleBilling(ctx,'product-checkout',{requestId:'checkout-test-01',tier:'portfolio',interval:'month'}),e=>e.code==='BILLING_NOT_READY');assert.equal(called,false);});

test('checkout rejects a previously configured price amount before contacting customer or payment APIs',async t=>{
 const {ctx}=await fixture(t);
 await setAccount(ctx,{emailVerified:true});
 ctx.readiness=Object.fromEntries(['market','news','calendar','ai','email'].map(key=>[key,{configured:true,permissionsReady:true,reachable:true,freshness:'current'}]));
 ctx.stripe={
  prices:{retrieve:async id=>({id,active:true,livemode:false,currency:'usd',unit_amount:1000,recurring:{interval:'month',interval_count:1},type:'recurring'})},
  customers:{create:async()=>assert.fail('No customer should be created for an outdated price')},
  checkout:{sessions:{create:async()=>assert.fail('No session should be created for an outdated price')}}
 };
 assert.equal(billingReady(ctx,'portfolio').ready,true);
 await assert.rejects(handleBilling(ctx,'product-checkout',{requestId:'stale-price-fixture',tier:'portfolio',interval:'month'}),e=>e.code==='INVALID_BILLING_CATALOG');
 assert.equal((await ctx.store.list('billing_customers',{ownerId:USER})).length,0);
});

test('durable signed webhook uses canonical subscription, deduplicates/out-of-order and preserves paid Portfolio on failed upgrade',async t=>{const {ctx}=await fixture(t);await setAccount(ctx,{emailVerified:true});await billingMap(ctx);let current=sub();const sdk=new Stripe('sk_test_fixture',{apiVersion:STRIPE_API_VERSION});const stripe={webhooks:sdk.webhooks,subscriptions:{retrieve:async()=>structuredClone(current)},invoices:{retrieve:async()=>current.latest_invoice}};ctx.stripe=stripe;const webhook=createStripeWebhookHandler({store:ctx.legacyStore,env:ENV,now:()=>NOW,stripe});const send=async event=>{const payload=JSON.stringify(event),signature=sdk.webhooks.generateTestHeaderString({payload,secret:ENV.STRIPE_WEBHOOK_SECRET});return webhook({httpMethod:'POST',body:payload,headers:{'stripe-signature':signature}});};const first={id:'evt_first',type:'customer.subscription.updated',livemode:false,data:{object:{id:'sub_fixture',status:'canceled'}}};assert.equal((await send(first)).statusCode,200);let a=(await ctx.store.get('accounts',USER)).value;assert.equal(a.billing.tier,'portfolio');assert.equal(deriveEntitlements(a,NOW).tier,'portfolio');assert.equal(JSON.parse((await send(first)).body).duplicate,true);current=sub({pending_update:{expires_at:NOW/1000+900},latest_invoice:{status:'open',amount_remaining:2000}});await processStripeEvent(ctx,stripe,{id:'evt_upgrade_failed',type:'customer.subscription.updated',livemode:false,data:{object:{id:'sub_fixture'}}});a=(await ctx.store.get('accounts',USER)).value;assert.equal(a.billing.tier,'portfolio');assert.ok(a.billing.changePending);await processStripeEvent(ctx,stripe,{id:'evt_old_arrived_late',type:'customer.subscription.updated',livemode:false,data:{object:{id:'sub_fixture',items:{data:[{price:'price_tm'}]}}}});assert.equal((await ctx.store.get('accounts',USER)).value.billing.tier,'portfolio');assert.equal((await webhook({httpMethod:'POST',body:'{}',headers:{'stripe-signature':'bad'}})).statusCode,400);assert.equal((await ctx.store.list('billing_events',{ownerId:USER})).length,3);});

test('an owned legacy subscription reconciles and can schedule a move to a current price',async t=>{
 const {ctx}=await fixture(t);
 await setAccount(ctx,{emailVerified:true});
 await billingMap(ctx);
 ctx.env={...ENV,STRIPE_LEGACY_PRICE_PORTFOLIO_MONTH:'price_legacyPm'};
 ctx.readiness=Object.fromEntries(['market','news','calendar','ai','email'].map(key=>[key,{configured:true,permissionsReady:true,reachable:true,freshness:'current'}]));

 const buildLegacy=overrides=>{
  const {data:[item]}=sub().items;
  return sub({items:{data:[{...item,price:{...item.price,id:'price_legacyPm',unit_amount:1000,active:false,...overrides}}]}});
 };
 let current=buildLegacy(),phases;
 const sellable={
  price_pm:[2000,'month'],
  price_py:[19200,'year'],
  price_tm:[7500,'month'],
  price_ty:[72000,'year'],
 };
 ctx.stripe={
  prices:{retrieve:async id=>{
   assert.ok(Object.hasOwn(sellable,id),'Only current price IDs can be used for sales');
   const [amount,interval]=sellable[id];
   return {id,active:true,livemode:false,currency:'usd',unit_amount:amount,recurring:{interval,interval_count:1},type:'recurring'};
  }},
  subscriptions:{retrieve:async()=>structuredClone(current)},
  subscriptionSchedules:{
   create:async()=>({id:'sub_sched_fixture',current_phase:{start_date:current.items.data[0].current_period_start}}),
   update:async(id,input)=>{phases=input.phases;current.schedule=id;return {id};},
  },
 };

 await assert.rejects(reconcileSubscription({...ctx,env:ENV},ctx.stripe,current),{code:'INVALID_SUBSCRIPTION'});
 await assert.rejects(reconcileSubscription(ctx,ctx.stripe,buildLegacy({unit_amount:2000})),{code:'INVALID_BILLING_CATALOG'});
 await assert.rejects(reconcileSubscription(ctx,ctx.stripe,{...current,metadata:{nortivo_user:OTHER}}),{code:'BILLING_OWNER'});

 const reconciliation=await reconcileSubscription(ctx,ctx.stripe,current);
 assert.equal(reconciliation.billing.tier,'portfolio');

 const previousConfiguredPrice=buildLegacy({id:ENV.STRIPE_PRICE_PORTFOLIO_MONTH});
 assert.equal((await reconcileSubscription({...ctx,env:ENV},ctx.stripe,previousConfiguredPrice)).billing.tier,'portfolio');
 const invalidConfiguredPrice=buildLegacy({id:ENV.STRIPE_PRICE_PORTFOLIO_MONTH,unit_amount:1010});
 await assert.rejects(reconcileSubscription({...ctx,env:ENV},ctx.stripe,invalidConfiguredPrice),{code:'INVALID_BILLING_CATALOG'});
 assert.equal(reconciliation.billing.paidUntil,NOW+86400000);

 const target={tier:'portfolio',interval:'year'};
 const preview=await handleBilling(ctx,'product-change-preview',target);
 assert.equal(preview.immediate,false);
 assert.equal(preview.futureRecurring.amountMinor,19200);
 const result=await handleBilling(ctx,'product-change',{...target,previewId:preview.previewId,requestId:'legacy-to-current-fixture'});
 assert.equal(result.scheduled,true);
 assert.equal(phases[0].items[0].price,'price_legacyPm');
 assert.equal(phases[1].items[0].price,'price_py');

 ctx.now++;
 const delayed={id:'evt_delayed_legacy',type:'customer.subscription.updated',livemode:false,data:{object:{id:current.id}}};
 assert.equal((await processStripeEvent(ctx,ctx.stripe,delayed)).received,true);
 const persisted=(await ctx.store.get('accounts',USER)).value.billing;
 assert.equal(persisted.tier,'portfolio');
 assert.equal(persisted.interval,'month');
 assert.equal(persisted.changePending.kind,'scheduled');
 assert.equal(persisted.changePending.interval,'year');
});

test('forged provider customer and subscription owner never grant access',async t=>{const {ctx}=await fixture(t);await setAccount(ctx,{emailVerified:true});await billingMap(ctx);await assert.rejects(()=>reconcileSubscription(ctx,{},sub({customer:'cus_foreign'})),e=>e.code==='BILLING_OWNER');await assert.rejects(()=>reconcileSubscription(ctx,{},sub({metadata:{nortivo_user:OTHER}})),e=>e.code==='BILLING_OWNER');assert.equal(deriveEntitlements((await ctx.store.get('accounts',USER)).value,NOW).tier,'none');});

test('Checkout exact price, concurrent tabs and idempotent retries create one session without access',async t=>{
 const {ctx}=await fixture(t);ctx.origin='https://invest.nortivo.no';await setAccount(ctx,{emailVerified:true,locale:'nb',returnPath:'https://evil.test/'});let created=0;const idemSessions=new Map(),sessions=new Map();
 ctx.readiness=proReady();
 ctx.stripe={prices:{retrieve:async id=>{const entry={price_pm:[2000,'month'],price_py:[19200,'year'],price_tm:[7500,'month'],price_ty:[72000,'year']}[id];return {id,active:true,livemode:false,currency:'usd',unit_amount:entry[0],recurring:{interval:entry[1],interval_count:1},type:'recurring'};}},customers:{create:async()=>({id:'cus_fixture',livemode:false})},subscriptions:{list:async()=>({data:[]})},checkout:{sessions:{create:async(input,options)=>{assert.deepEqual(input.line_items,[{price:'price_py',quantity:1}]);assert.equal(input.allow_promotion_codes,false);assert.equal(input.subscription_data.trial_period_days,undefined);for(const [url,state,path] of [[input.success_url,'pending','/nb/portfolio/'],[input.cancel_url,'canceled','/nb/pricing/']]){const target=new URL(url);assert.equal(target.origin,'https://invest.nortivo.no');assert.equal(target.pathname,path);for(const [key,value] of Object.entries({billing:state,tier:'portfolio',interval:'year',locale:'nb',returnPath:'/nb/portfolio/'}))assert.equal(target.searchParams.get(key),value);}if(!idemSessions.has(options.idempotencyKey)){const s={id:'cs_fixture',url:'https://checkout.stripe.com/fixture',status:'open',expires_at:NOW/1000+86400};created++;idemSessions.set(options.idempotencyKey,s);sessions.set(s.id,s);}return idemSessions.get(options.idempotencyKey);},retrieve:async id=>sessions.get(id)}}};
 const attempts=await Promise.allSettled([handleBilling(ctx,'product-checkout',{requestId:'checkout-concurrent-1',tier:'portfolio',interval:'year'}),handleBilling(ctx,'product-checkout',{requestId:'checkout-concurrent-2',tier:'portfolio',interval:'year'})]);assert.ok(attempts.some(r=>r.status==='fulfilled'));assert.equal(created,1);const retry=await handleBilling(ctx,'product-checkout',{requestId:'checkout-concurrent-1',tier:'portfolio',interval:'year'});assert.ok(retry.url);assert.equal(created,1);assert.equal(deriveEntitlements((await ctx.store.get('accounts',USER)).value,NOW).tier,'none');
});

test('canceled customer can resubscribe after a completed historical checkout without duplicate sessions',async t=>{
 const {ctx}=await fixture(t);await setAccount(ctx,{emailVerified:true});await billingMap(ctx);
 ctx.readiness=Object.fromEntries(['market','news','calendar','ai','email'].map(k=>[k,{configured:true,permissionsReady:true,reachable:true,freshness:'current'}]));
 await ctx.store.transact([{ns:'billing_checkout',key:`test:${USER}`,ownerId:USER,expectedVersion:null,value:{sessionId:'cs_old',idempotencyKey:'historical-key',plan:{tier:'portfolio',interval:'month'},expiresAt:NOW+86400000}}]);
 let created=0;const cache=new Map();
 ctx.stripe={prices:{retrieve:async id=>{const p={price_pm:[2000,'month'],price_py:[19200,'year'],price_tm:[7500,'month'],price_ty:[72000,'year']}[id];return {active:true,livemode:false,currency:'usd',unit_amount:p[0],recurring:{interval:p[1],interval_count:1},type:'recurring'};}},subscriptions:{list:async()=>({data:[{id:'sub_old',status:'canceled'}],has_more:false})},checkout:{sessions:{retrieve:async id=>id==='cs_old'?{id,status:'complete',subscription:'sub_old'}:{id,status:'open',expires_at:NOW/1000+86400,url:'https://checkout.stripe.com/new-fixture'},create:async(input,options)=>{assert.notEqual(options.idempotencyKey,'historical-key');if(!cache.has(options.idempotencyKey)){created++;cache.set(options.idempotencyKey,{id:'cs_new',url:'https://checkout.stripe.com/new-fixture'});}return cache.get(options.idempotencyKey);}}}};
 const request={requestId:'resubscribe-2026-fixture',tier:'portfolio',interval:'year'};
 const first=await handleBilling(ctx,'product-checkout',request),again=await handleBilling(ctx,'product-checkout',request);
 assert.equal(first.url,'https://checkout.stripe.com/new-fixture');assert.equal(again.duplicate,true);assert.equal(created,1);
 assert.equal((await ctx.store.get('billing_checkout',`test:${USER}`)).value.sessionId,'cs_new');
 assert.equal(deriveEntitlements((await ctx.store.get('accounts',USER)).value,NOW).tier,'none');
});

test('open monthly checkout cannot be returned for an annual or different-tier selection',async t=>{
 const {ctx}=await fixture(t);await setAccount(ctx,{emailVerified:true});await billingMap(ctx);
 ctx.readiness=proReady();
 await ctx.store.transact([{ns:'billing_checkout',key:`test:${USER}`,ownerId:USER,expectedVersion:null,value:{sessionId:'cs_monthly',idempotencyKey:'monthly-existing',plan:{tier:'portfolio',interval:'month'},expiresAt:NOW+86400000}}]);
 let created=0;
 ctx.stripe={prices:{retrieve:async id=>{const p={price_pm:[2000,'month'],price_py:[19200,'year'],price_tm:[7500,'month'],price_ty:[72000,'year']}[id];return {active:true,livemode:false,currency:'usd',unit_amount:p[0],recurring:{interval:p[1],interval_count:1},type:'recurring'};}},subscriptions:{list:async()=>({data:[],has_more:false})},checkout:{sessions:{retrieve:async(id,params)=>({
  id,status:'open',mode:'subscription',customer:'cus_fixture',client_reference_id:USER,
  expires_at:NOW/1000+86400,url:'https://checkout.stripe.com/monthly-fixture',
  line_items:params?.expand?.includes('line_items')?{has_more:false,data:[
   {quantity:1,price:{...await ctx.stripe.prices.retrieve('price_pm'),id:'price_pm'}}
  ]}:undefined
 }),create:async()=>{created++;throw Error('No second checkout permitted');}}}};
 for(const [tier,interval] of [['portfolio','year'],['pro','month']])await assert.rejects(handleBilling(ctx,'product-checkout',{requestId:`changed-open-${tier}-${interval}`,tier,interval}),e=>e.code==='CHECKOUT_EXISTS');
 const retained=await handleBilling(ctx,'product-checkout',{requestId:'retain-open-monthly',tier:'portfolio',interval:'month'});
 assert.equal(retained.url,'https://checkout.stripe.com/monthly-fixture');assert.equal(created,0);assert.equal(deriveEntitlements((await ctx.store.get('accounts',USER)).value,NOW).tier,'none');
});

test('checkout inspects all subscription pages before allowing another purchase',async t=>{
 const {ctx}=await fixture(t);await setAccount(ctx,{emailVerified:true});await billingMap(ctx);
 ctx.readiness=Object.fromEntries(['market','news','calendar','ai','email'].map(k=>[k,{configured:true,permissionsReady:true,reachable:true,freshness:'current'}]));
 let pages=0;
 ctx.stripe={prices:{retrieve:async id=>{const p={price_pm:[2000,'month'],price_py:[19200,'year'],price_tm:[7500,'month'],price_ty:[72000,'year']}[id];return {active:true,livemode:false,currency:'usd',unit_amount:p[0],recurring:{interval:p[1],interval_count:1},type:'recurring'};}},subscriptions:{list:async input=>{pages++;if(!input.starting_after)return {data:Array.from({length:100},(_,i)=>({id:`sub_closed_${i}`,status:'canceled'})),has_more:true};assert.equal(input.starting_after,'sub_closed_99');return {data:[{id:'sub_still_active',status:'active'}],has_more:false};}},checkout:{sessions:{create:async()=>{throw Error('No checkout should be created');}}}};
 await assert.rejects(handleBilling(ctx,'product-checkout',{requestId:'paged-checkout-fixture',tier:'portfolio',interval:'month'}),e=>e.code==='SUBSCRIPTION_EXISTS');assert.equal(pages,2);
});

test('canceled Stripe status cannot create a second charge while purchased access remains valid',async t=>{
 const {ctx}=await fixture(t);await setAccount(ctx,{emailVerified:true,billing:{tier:'portfolio',status:'canceled',paidUntil:NOW+86400000}});await billingMap(ctx);
 ctx.readiness=Object.fromEntries(['market','news','calendar','ai','email'].map(k=>[k,{configured:true,permissionsReady:true,reachable:true,freshness:'current'}]));
 let charged=false;
 ctx.stripe={prices:{retrieve:async id=>{const p={price_pm:[2000,'month'],price_py:[19200,'year'],price_tm:[7500,'month'],price_ty:[72000,'year']}[id];return {active:true,livemode:false,currency:'usd',unit_amount:p[0],recurring:{interval:p[1],interval_count:1},type:'recurring'};}},subscriptions:{list:async()=>({data:[{id:'sub_old',status:'canceled'}],has_more:false})},checkout:{sessions:{create:async()=>{charged=true;throw Error('No second charge');}}}};
 await assert.rejects(handleBilling(ctx,'product-checkout',{requestId:'remaining-paid-access',tier:'portfolio',interval:'year'}),e=>e.code==='SUBSCRIPTION_EXISTS');assert.equal(charged,false);assert.equal(deriveEntitlements((await ctx.store.get('accounts',USER)).value,NOW).tier,'portfolio');
});

test('upgrade uses replacement item and pending payment; downgrade is scheduled at actual renewal',async t=>{
 const {ctx}=await fixture(t);await setAccount(ctx,{emailVerified:true});await billingMap(ctx);let current=sub(),updated;
 ctx.readiness=proReady();
 ctx.stripe={prices:{retrieve:async id=>{const p={price_pm:[2000,'month'],price_py:[19200,'year'],price_tm:[7500,'month'],price_ty:[72000,'year']}[id];return {active:true,livemode:false,currency:'usd',unit_amount:p[0],recurring:{interval:p[1],interval_count:1},type:'recurring'};}},subscriptions:{retrieve:async()=>structuredClone(current),update:async(id,input)=>{updated=input;current=sub({pending_update:{expires_at:NOW/1000+900},latest_invoice:{status:'open',amount_remaining:2000,hosted_invoice_url:'https://invoice.stripe.com/fixture'}});return structuredClone(current);}},invoices:{createPreview:async()=>({amount_due:2000})},subscriptionSchedules:{create:async()=>({id:'sub_sched_fixture',current_phase:{start_date:NOW/1000-1000}}),update:async(id,input)=>{updated=input;return {id};}}};
 await reconcileSubscription(ctx,ctx.stripe,current);const preview=await handleBilling(ctx,'product-change-preview',{tier:'pro',interval:'month'});assert.equal(preview.amountDue,2000);assert.deepEqual(preview.futureRecurring,{amountMinor:7500,currency:'USD',interval:'month',intervalCount:1});const changed=await handleBilling(ctx,'product-change',{requestId:'paid-upgrade-pending-1',tier:'pro',interval:'month',previewId:preview.previewId});assert.deepEqual(updated.items,[{id:'si_fixture',price:'price_tm'}]);assert.equal(updated.payment_behavior,'pending_if_incomplete');assert.equal(updated.proration_behavior,'always_invoice');assert.equal(changed.paymentRequired,true);assert.equal(changed.billing.tier,'portfolio');
 current=sub({items:{data:[{id:'si_fixture',quantity:1,price:{id:'price_tm',livemode:false,currency:'usd',unit_amount:7500,type:'recurring',recurring:{interval:'month',interval_count:1}},current_period_start:NOW/1000-1000,current_period_end:NOW/1000+86400}]}});ctx.now=NOW+1;await reconcileSubscription(ctx,ctx.stripe,current);const down=await handleBilling(ctx,'product-change-preview',{tier:'portfolio',interval:'year'});assert.equal(down.immediate,false);assert.deepEqual(down.futureRecurring,{amountMinor:19200,currency:'USD',interval:'year',intervalCount:1});const scheduled=await handleBilling(ctx,'product-change',{requestId:'scheduled-downgrade-1',tier:'portfolio',interval:'year',previewId:down.previewId});assert.equal(scheduled.effectiveAt,NOW+86400000);assert.equal(updated.end_behavior,'release');assert.equal(updated.phases[0].items[0].price,'price_tm');assert.equal(updated.phases[1].items[0].price,'price_py');assert.equal((await ctx.store.get('accounts',USER)).value.billing.tier,'pro');assert.equal((await ctx.store.get('accounts',USER)).value.billing.changePending.kind,'scheduled');
});

test('product main route preserves existing account/history, enforces actual CSRF and expires premium writes while retaining reads/export',async t=>{
 const {ctx,emails}=await fixture(t);const {createTerminalHandler}=await import('../netlify/functions/terminal.mjs');const env={...ENV,TERMINAL_ORIGIN:ctx.origin,TERMINAL_SESSION_SECRET:'a-test-secret-with-at-least-thirty-two-characters'};const handler=createTerminalHandler({store:ctx.legacyStore,env,now:()=>NOW,testEmail:ctx.testEmail});let cookie='',csrf='';
 const request=async(action,body,{headers={},params={}}={})=>{const query=new URLSearchParams({action,...params}),r=await handler({httpMethod:body===undefined?'GET':'POST',rawUrl:`${ctx.origin}/.netlify/functions/terminal?${query}`,queryStringParameters:Object.fromEntries(query),headers:{origin:ctx.origin,'content-type':'application/json',cookie,'x-csrf-token':csrf,...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});if(r.headers['Set-Cookie'])cookie=r.headers['Set-Cookie'].split(';')[0];const data=JSON.parse(r.body);if(data.csrfToken)csrf=data.csrfToken;return {status:r.statusCode,data,headers:r.headers};};
 const catalog=await request('product-plans');assert.equal(catalog.status,200);assert.equal(catalog.data.ready,false);assert.equal((await request('product')).status,401);
 let r=await request('login',{email:ctx.user.email,password:'a-valid-long-password'});assert.equal(r.status,200);assert.equal(r.data.user.id,USER);assert.ok(r.data.product);const before=(await ctx.legacyStore.getState(USER)).state;
 assert.equal((await request('product-portfolio',{requestId:'unverified-write-1',command:{type:'portfolio_create',name:'test',displayCurrency:'USD'}})).data.error.code,'EMAIL_VERIFICATION_REQUIRED');
 assert.equal((await request('product-resend',{}, {headers:{'x-csrf-token':'forged'}})).data.error.code,'CSRF_FAILED');assert.equal((await request('product-resend',{})).status,200);
 const verify=new URL(emails.at(-1).url).hash.slice('#verify='.length);assert.equal((await request('product-verify',{token:verify})).status,200);await setAccount(ctx,{billing:{tier:'portfolio',interval:'month',status:'active',paidUntil:NOW+10000}});
 r=await request('product-portfolio',{requestId:'portfolio-create-001',command:{type:'portfolio_create',name:'Existing portfolio',displayCurrency:'USD'}});assert.equal(r.status,200);const id=r.data.portfolio.id;
 assert.equal((await request('product-broker-connect',{requestId:'wrong-tier-broker-1',mode:'paper'})).data.error.code,'UPGRADE_REQUIRED');assert.equal((await request('command',{requestId:'no-legacy-engine-1',command:{type:'replay_advance'}})).data.error.code,'DEMO_READ_ONLY');
 await setAccount(ctx,{billing:{tier:'portfolio',interval:'month',status:'past_due',paidUntil:NOW-1}});assert.equal((await request('product-portfolio',undefined,{params:{portfolioId:id}})).status,200);assert.equal((await request('product-portfolio-export',undefined,{params:{portfolioId:id}})).status,200);assert.equal((await request('product-portfolio',{requestId:'expired-write-0001',command:{type:'portfolio_settings',portfolioId:id,name:'Cannot mutate'}})).data.error.code,'UPGRADE_REQUIRED');assert.deepEqual((await ctx.legacyStore.getState(USER)).state,before);
 const deleted=await request('product-deletion-request',{requestId:'deletion-request-001'});assert.equal(deleted.status,200);assert.equal(deleted.data.recordsRetained,true);assert.ok(await ctx.store.get('portfolios',`${USER}:${id}`));
});

test('lost Stripe change responses resume the same persisted upgrade/schedule intent and do not duplicate billing',async t=>{
 const {ctx}=await fixture(t);await setAccount(ctx,{emailVerified:true});await billingMap(ctx);let current=sub(),updateCalls=0,scheduleCreates=0,phaseCalls=0,failUpgrade=true,failPhase=true;const idem=new Map();
 ctx.readiness=proReady();
 ctx.stripe={prices:{retrieve:async id=>{const p={price_pm:[2000,'month'],price_py:[19200,'year'],price_tm:[7500,'month'],price_ty:[72000,'year']}[id];return {active:true,livemode:false,currency:'usd',unit_amount:p[0],recurring:{interval:p[1],interval_count:1},type:'recurring'};}},subscriptions:{retrieve:async()=>structuredClone(current),update:async(id,input,options)=>{if(!idem.has(options.idempotencyKey)){updateCalls++;current=sub({pending_update:{expires_at:NOW/1000+900},latest_invoice:{status:'open',amount_remaining:2000}});idem.set(options.idempotencyKey,structuredClone(current));}if(failUpgrade){failUpgrade=false;throw new Error('Fixture lost upgrade response');}return idem.get(options.idempotencyKey);}},invoices:{createPreview:async()=>({amount_due:2000})},subscriptionSchedules:{create:async(input,options)=>{if(!idem.has(options.idempotencyKey)){scheduleCreates++;const schedule={id:'sub_sched_retry_fixture',current_phase:{start_date:NOW/1000-1000}};idem.set(options.idempotencyKey,schedule);current.schedule=schedule.id;}return idem.get(options.idempotencyKey);},update:async(id,input,options)=>{if(!idem.has(options.idempotencyKey)){phaseCalls++;idem.set(options.idempotencyKey,{id});}if(failPhase){failPhase=false;throw new Error('Fixture lost schedule phases response');}return idem.get(options.idempotencyKey);}}};
 await reconcileSubscription(ctx,ctx.stripe,current);let preview=await handleBilling(ctx,'product-change-preview',{tier:'pro',interval:'month'});const upgrade={requestId:'retry-upgrade-lost-response',tier:'pro',interval:'month',previewId:preview.previewId};await assert.rejects(()=>handleBilling(ctx,'product-change',upgrade),/Fixture lost/);const after=await handleBilling(ctx,'product-change',upgrade);assert.equal(after.billing.tier,'portfolio');assert.equal(after.paymentRequired,true);assert.equal(updateCalls,1);
 current=sub({items:{data:[{id:'si_fixture',quantity:1,price:{id:'price_tm',livemode:false,currency:'usd',unit_amount:7500,type:'recurring',recurring:{interval:'month',interval_count:1}},current_period_start:NOW/1000-1000,current_period_end:NOW/1000+86400}]}});ctx.now++;await reconcileSubscription(ctx,ctx.stripe,current);preview=await handleBilling(ctx,'product-change-preview',{tier:'portfolio',interval:'year'});const downgrade={requestId:'retry-downgrade-lost-response',tier:'portfolio',interval:'year',previewId:preview.previewId};await assert.rejects(()=>handleBilling(ctx,'product-change',downgrade),/Fixture lost/);assert.ok(current.schedule);const done=await handleBilling(ctx,'product-change',downgrade);assert.equal(done.scheduled,true);assert.equal(scheduleCreates,1);assert.equal(phaseCalls,1);assert.equal((await ctx.store.get('accounts',USER)).value.billing.tier,'pro');
});

test('A login with a selected plan keeps the selection and concurrent account updates',async t=>{
 const {ctx}=await fixture(t);
 const transact=ctx.store.transact;
 let injected=false;
 ctx.store.transact=async changes=>{
  if(!injected&&changes.some(c=>c.ns==='accounts'&&c.value.selectedPlan)){
   injected=true;
   const row=await ctx.store.get('accounts',USER);
   await transact([{ns:'accounts',key:USER,ownerId:USER,expectedVersion:row.version,value:{...row.value,portfolioRevision:8}}]);
  }
  return transact(changes);
 };
 await handlePublicAuth({...ctx,user:null},'login',{email:ctx.user.email,password:'a-valid-long-password',tier:'pro',interval:'year',locale:'nb'},async user=>user);
 const account=(await ctx.store.get('accounts',USER)).value;
 assert.equal(account.portfolioRevision,8);
 assert.deepEqual(account.selectedPlan,{tier:'pro',interval:'year'});
 assert.equal(account.returnPath,'/nb/terminal/');
});

for(const [oldTier,nextTier] of [['pro','portfolio'],['portfolio','pro']]){
 test('Account snapshot crosses '+oldTier+' to '+nextTier+' while reading portfolios',async t=>{
  const {ctx}=await fixture(t);
  const {createTerminalHandler}=await import('../netlify/functions/terminal.mjs');
  const boundary=NOW+100;
  await setAccount(ctx,{emailVerified:true,billing:{
   tier:nextTier,paidFrom:boundary,paidUntil:boundary+86400000,
   priorPaidPeriods:[{tier:oldTier,paidFrom:NOW-86400000,paidUntil:boundary}],
  }});
  const raw=token();
  await ctx.legacyStore.createSession({token_hash:sha256(raw),user_id:USER,created_at:NOW,expires_at:NOW+SESSION_TTL});
  const env={...ENV,TERMINAL_ORIGIN:ctx.origin,TERMINAL_SESSION_SECRET:'fixture-only-product-session-secret'};
  const handler=createTerminalHandler({store:ctx.legacyStore,env,now:()=>ctx.now,fetcher:ctx.fetcher});
  const list=ctx.store.list;
  ctx.store.list=async (ns,options)=>{
   if(ns==='portfolios'){
    await new Promise(resolve=>setImmediate(resolve));
    ctx.now=boundary;
   }
   return list(ns,options);
  };
  const response=await handler({httpMethod:'GET',rawUrl:ctx.origin+'/.netlify/functions/terminal?action=product',
   queryStringParameters:{action:'product'},headers:{origin:ctx.origin,cookie:COOKIE+'='+raw}});
  assert.equal(response.statusCode,200);
  const result=JSON.parse(response.body);
  assert.equal(ctx.now,boundary);
  assert.equal(result.entitlements.tier,nextTier);
  assert.equal(result.billing.tier,nextTier);
  assert.equal(result.ai.requestLimit,nextTier==='pro'?200:30);
  assert.equal(result.readiness.worker.planIncluded,nextTier==='pro');
 });
}

for(const action of ['product-layout','product-portfolio'])test('Current plan is checked before saving '+action+' after a concurrent tier change',async t=>{
 const {ctx,openSession}=await billingRequests(t),session=await openSession();
 await setAccount(ctx,{emailVerified:true,billing:{tier:'pro',paidUntil:NOW+86_400_000}});
 const get=ctx.store.get;
 let reads=0;
 ctx.store.get=async(ns,key)=>{
  const row=await get(ns,key);
  if(ns==='accounts'&&key===USER&&++reads===1){
   const billing={tier:action==='product-layout'?'portfolio':null,paidUntil:NOW+86_400_000};
   await ctx.store.transact([{ns,key,ownerId:USER,expectedVersion:row.version,value:{...row.value,billing}}]);
  }
  return row;
 };
 const command=action==='product-layout'?{layout:null,revision:0}:{command:{type:'portfolio_create',name:'test'}};
 const result=await session.post(action,{requestId:'save-active-plan-only',...command});
 assert.equal(result.status,403);
 assert.equal(result.body.error.code,'UPGRADE_REQUIRED');
 assert.equal((await get('accounts',USER)).value.terminalLayout,undefined);
 assert.equal((await ctx.store.list('portfolios',{ownerId:USER})).length,0);
});

test('Changing a password retires an outstanding reset link and permits a fresh request',async t=>{
 const {ctx,emails}=await fixture(t);
 const recover=()=>handlePublicAuth({...ctx,user:null},'product-forgot',{email:ctx.user.email});
 await recover();
 const token=new URL(emails[0].url).hash.slice('#reset='.length);
 await handleAccount(ctx,'product-change-password',{currentPassword:'a-valid-long-password',password:'fresh-fixture-password'});
 await assert.rejects(handlePublicAuth({...ctx,user:null},'product-reset',{token,password:'unexpected-fixture-password'}),{code:'TOKEN_INVALID'});
 await recover();
 assert.equal(emails.length,2);
});

test('An unsuccessful recovery delivery does not suppress the next request',async t=>{
 const {ctx,emails}=await fixture(t);
 const body={email:ctx.user.email};
 const failed=await handlePublicAuth({...ctx,user:null,testEmail:async()=>{throw Error('Unavailable');}},'product-forgot',body);
 const retry=await handlePublicAuth({...ctx,user:null,now:NOW+1000},'product-forgot',body);
 assert.deepEqual(retry,failed);
 assert.equal(emails.length,1);
});
