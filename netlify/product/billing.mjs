import Stripe from 'stripe';
import crypto from 'node:crypto';
import { fail,commandDigest,sha256 } from '../terminal/security.mjs';
import { selectedPlan,validatedJourney,PRICES,priceId } from './plans.mjs';
import { mfaConfigured } from './mfa.mjs';
export const STRIPE_API_VERSION='2026-10-28.endive';
const MODES=['test','live'];
export function stripeMode(env){return MODES.includes(env.STRIPE_MODE)?env.STRIPE_MODE:'test';}
export function createStripe(env){const mode=stripeMode(env),key=env.STRIPE_SECRET_KEY;if(typeof key!=='string'||!key.startsWith(`sk_${mode}_`))fail('BILLING_NOT_READY','Subscriptions are not configured for purchase.',503);return new Stripe(key,{apiVersion:STRIPE_API_VERSION,maxNetworkRetries:2,timeout:10000});}
function client(ctx){return ctx.stripe&&ctx.env.PRODUCT_TEST_MODE==='true'?ctx.stripe:createStripe(ctx.env);}
function validId(body){if(typeof body.requestId!=='string'||!/^[A-Za-z0-9_.:-]{8,128}$/.test(body.requestId))fail('INVALID_REQUEST_ID','Provide a unique request ID.',400);return body.requestId;}
function assertPrice(p,env,tier,interval,{active=false,amount=PRICES[tier][interval]}={}){if(!p||(active&&!p.active)||p.livemode!==(stripeMode(env)==='live')||p.currency!=='usd'||p.unit_amount!==amount||p.recurring?.interval!==interval||p.recurring?.interval_count!==1||p.type!=='recurring')fail('INVALID_BILLING_CATALOG','The subscription price configuration needs attention.',503);}
const LEGACY_PRICES={portfolio:{month:1000,year:9600},pro:{month:3000,year:28800}};
const sid=v=>typeof v==='string'?v:v?.id;
function subscriptionPlan(env,price){
 const id=sid(price);
 if(typeof id==='string'&&/^price_[A-Za-z0-9]+$/.test(id)){
  for(const [prefix,catalog] of [['STRIPE_PRICE',PRICES],['STRIPE_LEGACY_PRICE',LEGACY_PRICES]]){
   for(const [tier,prices] of Object.entries(catalog)){
    for(const [interval,amount] of Object.entries(prices)){
     if(env[`${prefix}_${tier.toUpperCase()}_${interval.toUpperCase()}`]!==id)continue;
     // Existing subscriptions can still point at the previously configured price.
     // Checkout separately requires the new catalog amount.
     const previousAmount=LEGACY_PRICES[tier][interval];
     const expectedAmount=prefix==='STRIPE_PRICE'&&price.unit_amount===previousAmount?previousAmount:amount;
     assertPrice(price,env,tier,interval,{amount:expectedAmount});
     return {tier,interval};
    }
   }
  }
 }
 fail('INVALID_SUBSCRIPTION','The subscription price is not supported.',409);
}
async function customerSubscriptions(stripe,customer){
 const result=[];let cursor;
 for(let page=0;page<100;page++){
  const rows=await stripe.subscriptions.list({customer,status:'all',limit:100,...(cursor?{starting_after:cursor}:{})});
  result.push(...rows.data);
  if(!rows.has_more)return result;
  const next=rows.data.at(-1)?.id;
  if(!next||next===cursor)fail('BILLING_PENDING','The subscription history could not be fully confirmed. Contact support.',409);
  cursor=next;
 }
 fail('BILLING_PENDING','The subscription history needs merchant review before another checkout.',409);
}
export function billingReady(ctx,tier='portfolio'){
 const r=ctx.readiness||{},configured=Boolean(ctx.env.STRIPE_SECRET_KEY?.startsWith(`sk_${stripeMode(ctx.env)}_`)&&ctx.env.STRIPE_WEBHOOK_SECRET&&ctx.env.STRIPE_PORTAL_CONFIGURATION);
 const readyState=s=>Boolean(s&&s.configured&&s.permissionsReady&&s.reachable===true&&!['stale','unavailable'].includes(s.freshness));
 const required=['market','news','calendar','ai','email',...(tier==='pro'?['broker','worker']:[])];
 let prices=true;try{const ids=[];for(const t of Object.keys(PRICES))for(const i of ['month','year'])ids.push(priceId(ctx.env,t,i));if(new Set(ids).size!==4)prices=false;}catch{prices=false;}
 const missing=required.filter(k=>!readyState(r[k]));
 if(tier==='pro'){
  const feed=r.market;
  if(!missing.includes('market')&&(feed.customerExecutionFeed!==true||feed.privateOwnerUse||!['current','market_closed'].includes(feed.freshness)))missing.push('market');
  if(r.broker?.purchasable!==true&&!missing.includes('broker'))missing.push('broker');
  if(r.strategy?.supported!==true)missing.push('strategy');
  if(!mfaConfigured(ctx.env))missing.push('mfa');
 }
 return {ready:configured&&prices&&missing.length===0,configured:configured&&prices,missing};
}
async function customerFor(ctx,stripe){
 const mode=stripeMode(ctx.env),key=`${mode}:${ctx.user.id}`;let old=await ctx.store.get('billing_customers',key);if(old)return old.value.customerId;
 const customer=await stripe.customers.create({email:ctx.user.email,name:ctx.user.name||undefined,metadata:{nortivo_user:ctx.user.id,nortivo_mode:mode}},{idempotencyKey:`nortivo:${mode}:customer:${ctx.user.id}`});
 if(customer.livemode!==(mode==='live'))fail('BILLING_MODE_MISMATCH','Billing configuration needs attention.',503);
 const result=await ctx.store.transact([{ns:'billing_customers',key,ownerId:ctx.user.id,expectedVersion:null,value:{customerId:customer.id,mode}},{ns:'billing_customers',key:`${mode}:customer:${customer.id}`,ownerId:ctx.user.id,expectedVersion:null,value:{userId:ctx.user.id,mode}}]);
 if(result.status==='conflict'){old=await ctx.store.get('billing_customers',key);if(!old||old.value.customerId!==customer.id)fail('BILLING_CONFLICT','Billing setup is still being confirmed.',409);}return customer.id;
}
async function mapping(ctx){const r=await ctx.store.get('billing_customers',`${stripeMode(ctx.env)}:${ctx.user.id}`);if(!r||r.ownerId!==ctx.user.id)fail('NO_SUBSCRIPTION','No subscription is connected to this account.',404);return r.value.customerId;}
async function activePrice(ctx,stripe,tier,interval){
 const id=priceId(ctx.env,tier,interval);
 const price=await stripe.prices.retrieve(id);
 if(price?.id!=null&&price.id!==id)fail('INVALID_BILLING_CATALOG','The subscription price configuration needs attention.',503);
 assertPrice(price,ctx.env,tier,interval,{active:true});
 return price;
}
async function verifyPrices(ctx,stripe){
 const verified=new Map();
 for(const tier of Object.keys(PRICES))for(const interval of ['month','year'])
  verified.set(tier+':'+interval,await activePrice(ctx,stripe,tier,interval));
 return verified;
}
function checkoutReturn(origin,path,journey,billing){const url=new URL(path,origin);for(const [key,value] of Object.entries({billing,tier:journey.selectedPlan.tier,interval:journey.selectedPlan.interval,locale:journey.locale,returnPath:journey.returnPath}))url.searchParams.set(key,value);return url.href;}
const isTerminal=s=>['canceled','incomplete_expired'].includes(s.status);
const isRenewalAction=action=>action==='product-cancel'||action==='product-resume';

async function ownedSub(ctx,stripe,account){
 const a=account??await ctx.store.get('accounts',ctx.user.id),customer=await mapping(ctx);
 const id=a?.value.billing?.subscriptionId;
 if(!id)fail('NO_SUBSCRIPTION','No active subscription is connected to this account.',404);
 return readSubscription(ctx,stripe,id,customer,ctx.user.id);
}

async function readSubscription(ctx,stripe,id,customer,userId){
 const s=await stripe.subscriptions.retrieve(id,{expand:['latest_invoice','items.data.price']});
 if(s.id!==id||sid(s.customer)!==customer||s.metadata?.nortivo_user!==userId||s.livemode!==(stripeMode(ctx.env)==='live'))
  fail('BILLING_OWNER','Subscription ownership could not be verified.',403);
 return s;
}

async function coverageLines(stripe,invoice){
 if(!invoice?.lines?.has_more)return invoice?.lines?.data||[];
 const lines=[],seen=new Set();
 let cursor;
 for(let page=0;page<10&&stripe.invoices?.listLineItems;page++){
  const batch=await stripe.invoices.listLineItems(invoice.id,{limit:100,...(cursor?{starting_after:cursor}:{})});
  if(!Array.isArray(batch?.data))break;
  lines.push(...batch.data);
  if(!batch.has_more)return lines;
  cursor=batch.data.at(-1)?.id;
  if(!cursor||seen.has(cursor))break;
  seen.add(cursor);
 }
 fail('BILLING_PENDING','The full invoice could not be confirmed. Refresh billing or contact support.',409);
}

function singleSubscriptionItem(subscription){
 const items=subscription.items;
 if(items?.has_more||!Array.isArray(items?.data)||items.data.length!==1)return null;
 const item=items.data[0];
 return typeof item?.id==='string'&&item.id.trim()&&item.quantity===1?item:null;
}

async function subscriptionEvidence(ctx,stripe,subscription){
 const item=singleSubscriptionItem(subscription);
 if(!item)fail('INVALID_SUBSCRIPTION','The subscription configuration needs attention.',409);
 const plan=subscriptionPlan(ctx.env,item.price);
 let invoice=subscription.latest_invoice;if(typeof invoice==='string')invoice=await stripe.invoices.retrieve(invoice);
 const start=Number(item.current_period_start??subscription.current_period_start)*1000,end=Number(item.current_period_end??subscription.current_period_end)*1000;
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<=start)fail('INVALID_SUBSCRIPTION','The subscription dates need attention.',409);
 // Reconcile only evidence from the same contract and invoice. Older
 // expansions may omit customer, mode, currency or a line's start time.
 const settled=invoice?.status==='paid'&&invoice.amount_remaining===0&&
  !subscription.pending_update&&subscription.status==='active'&&
  (typeof subscription.latest_invoice!=='string'||invoice.id===subscription.latest_invoice)&&
  (invoice.customer==null||sid(invoice.customer)===sid(subscription.customer))&&
  (invoice.livemode==null||invoice.livemode===subscription.livemode)&&
  (invoice.currency==null||invoice.currency==='usd');
 const windows=[];
 for(const line of settled?await coverageLines(stripe,invoice):[]){
  if(!line||(line.invoice!=null&&sid(line.invoice)!==invoice.id)||(line.quantity!=null&&line.quantity!==1))continue;
  const detail=line.parent?.subscription_item_details;
  const links=[detail?.subscription,line.subscription,invoice.subscription,invoice.parent?.subscription_details?.subscription]
   .filter(link=>link!=null);
  if(!links.length||links.some(link=>sid(link)!==subscription.id)||
     sid(detail?.subscription_item)!==item.id||(line.subscription_item!=null&&sid(line.subscription_item)!==item.id)||
     sid(line.pricing?.price_details?.price)!==sid(item.price)||line.currency!=='usd'||
     !Number.isSafeInteger(line.amount)||line.amount<0||!Number.isSafeInteger(line.period?.end)||
     (line.period.start!=null&&!Number.isSafeInteger(line.period.start)))continue;
  const from=Math.max(start,(line.period.start??start/1000)*1000),to=Math.min(end,line.period.end*1000);
  if(from<to)windows.push({from,to});
 }
 // A paid invoice may explicitly cover disjoint segments. Union adjacent
 // lines only, preserving both paid portions without filling an unpaid gap.
 const periods=[];
 for(const {from,to} of windows.sort((a,b)=>a.from-b.from)){
  const prior=periods.at(-1);
  if(prior&&prior.paidUntil>=from)prior.paidUntil=Math.max(prior.paidUntil,to);
  else periods.push({...plan,paidFrom:from,paidUntil:to});
 }
 return {plan,start,end,periods};
}

// Keep the latest confirmed purchase at the top level for checkout and
// overlap checks. Preserve unexpired earlier windows on the same contract
// when the provider confirms a new period early. Never bridge an unpaid gap.
function purchasedCoverage(previous,subscriptionId,{plan,end,periods},now){
 const same=previous.subscriptionId===subscriptionId;
 const priorPaidPeriods=same?(previous.priorPaidPeriods??[]).filter(p=>p.paidUntil>now):[];
 const last={
  tier:same?previous.tier||null:null,interval:same?previous.interval||plan.interval:plan.interval,
  paidFrom:same?previous.paidFrom??previous.currentPeriodStart??null:null,
  paidUntil:same?previous.paidUntil||null:null
 };
 if(periods.at(-1)?.paidUntil!==end)return {...last,priorPaidPeriods};
 const start=periods[0].paidFrom;
 if(last.paidUntil>now&&last.paidFrom!=null)priorPaidPeriods.push(last);
 // Repeated provider observations can replace an overlapping future tier.
 // Clip any earlier purchase to that boundary, then merge adjacent like terms.
 const retained=priorPaidPeriods.filter(p=>p.paidFrom<start&&start>now)
  .map(p=>({...p,paidUntil:Math.min(start,p.paidUntil)}));
 for(const period of periods){
  const adjacent=retained.at(-1);
  if(adjacent?.paidUntil===period.paidFrom&&adjacent.tier===plan.tier&&adjacent.interval===plan.interval)
   adjacent.paidUntil=period.paidUntil;
  else retained.push(period);
 }
 const latest=retained.pop();
 return {...latest,priorPaidPeriods:retained.filter(p=>p.paidUntil>now)};
}

export async function reconcileSubscription(ctx,stripe,subscription,{eventId=null,expectedVersion,scheduleApproval}={}){
 const customer=sid(subscription.customer),mode=stripeMode(ctx.env),map=await ctx.store.get('billing_customers',`${mode}:customer:${customer}`);
 if(!map||map.ownerId!==subscription.metadata?.nortivo_user||subscription.livemode!==(mode==='live'))fail('BILLING_OWNER','Subscription ownership could not be verified.',403);
 const userId=map.ownerId,terminal=isTerminal(subscription);
 let evidence;
 for(let attempt=0;attempt<5;attempt++){
  const a=await ctx.store.get('accounts',userId);
  if(!a||a.ownerId!==userId)fail('BILLING_OWNER','The subscription account was not found.',403);
  if(expectedVersion!==undefined&&expectedVersion!==a.version)fail('BILLING_CONFLICT','The account changed during confirmation.',409);
  const previous=a.value.billing||{};
  const different=previous.subscriptionId&&previous.subscriptionId!==subscription.id;
  // A closed, unrelated contract cannot replace the linked one, even once
  // coverage lapses. Never infer terminal status from the webhook payload.
  const superseded=Boolean(different&&terminal);
  // A versioned observation was obtained after the last local revision.
  // Older unversioned callers cannot displace an already newer observation.
  let staleObservation=superseded||(expectedVersion===undefined&&previous.lastReconciledAt>ctx.now);
  const eventKey=`${mode}:${eventId}`;
  const event=eventId?await ctx.store.get('billing_events',eventKey):null;
  if(event?.value.status==='processed')return {duplicate:true,billing:previous};
  let billing=previous;
  if(!staleObservation){
   if(different){
    // A locally elapsed period may already have renewed at the provider.
    if(previous.paidUntil>ctx.now)fail('OVERLAPPING_SUBSCRIPTION','Another subscription is already connected. Contact support.',409);
    const linked=await stripe.subscriptions.retrieve(previous.subscriptionId);
    if(linked.id!==previous.subscriptionId||sid(linked.customer)!==customer||linked.metadata?.nortivo_user!==userId||linked.livemode!==subscription.livemode)fail('BILLING_OWNER','Subscription ownership could not be verified.',403);
    if(!isTerminal(linked))fail('OVERLAPPING_SUBSCRIPTION','Another subscription is already connected. Contact support.',409);
   }
   evidence??=await subscriptionEvidence(ctx,stripe,subscription);
   // A delayed provider read can describe a completed period even after
   // settlement of the next one. Keep both the purchase and renewal dates.
   staleObservation=!different&&!terminal&&previous.paidUntil>previous.currentPeriodStart&&
    evidence.end<=previous.currentPeriodStart;
  }
  if(!staleObservation){
   const {start,end}=evidence;
   billing={
    ...previous,mode,subscriptionId:subscription.id,customerId:customer,status:subscription.status,
    ...purchasedCoverage(previous,subscription.id,evidence,ctx.now),
    currentPeriodStart:start,currentPeriodEnd:end,
    cancelAtPeriodEnd:Boolean(subscription.cancel_at_period_end),
    nextCharge:terminal||subscription.cancel_at_period_end?null:end,
    changePending:subscription.pending_update
     ?{kind:'payment_pending',expiresAt:subscription.pending_update.expires_at*1000}
     :await pendingSchedule(ctx,stripe,userId,subscription,previous,scheduleApproval),
    lastReconciledAt:Math.max(previous.lastReconciledAt??0,ctx.now)
   };
  }else if(!eventId)return {billing,staleObservation:true};
  // Include the account revision in the same transaction even when the
  // event only acknowledges an older contract. Retry both on a conflict.
  const changes=[{ns:'accounts',key:userId,ownerId:userId,expectedVersion:a.version,value:staleObservation?a.value:{...a.value,billing}}];
  if(eventId)changes.push({ns:'billing_events',key:eventKey,ownerId:userId,expectedVersion:event?.version??null,
   value:{status:'processed',subscriptionId:subscription.id,processedAt:ctx.now,...(staleObservation?{staleObservation:true}:{})}});
  if((await ctx.store.transact(changes)).status==='applied')return {billing,...(staleObservation?{staleObservation:true}:{})};
 }
 fail('BILLING_CONFLICT','Subscription confirmation is busy. Retry shortly.',409);
}

// Older subscriptions may expose the billing boundary on the contract.
const renewalEnd=s=>s.items?.data?.[0]?.current_period_end??s.current_period_end;

async function changeRenewal(ctx,stripe,action,idem,op){
 const s=await ownedSub(ctx,stripe);
 // After an interrupted lookup, require the original terms before
 // confirming provider-side progress. Legacy unbound retries need a new request.
 if(!op.progress){
  const original=op.renewalTarget;
  if(original?.subscriptionId!==s.id||op.retry&&(
    original.periodEnd!==renewalEnd(s)*1000||original.scheduleId!==(sid(s.schedule)??null)))changedPlan();
 }
 // Bind retries to the original contract and schedule before any provider write.
 const target=op.progress??await op.setProgress({subscriptionId:s.id,scheduleId:sid(s.schedule)??null,periodEnd:renewalEnd(s)});
 if(target?.subscriptionId!==s.id||(s.schedule&&sid(s.schedule)!==target.scheduleId))fail('BILLING_CHANGED','Your subscription changed. Confirm the current plan before trying again.',409);
 // A lost request may never have reached Stripe. In that case there is no
 // cached provider response to prevent a retry undoing a later decision.
 // A stale "Keep subscription" click must not remove another tab's
 // scheduled plan change. Only explicit cancellation can release a schedule.
 if(s.schedule&&action==='product-resume'){
  if(s.cancel_at_period_end)changedPlan();
  return (await confirmCurrentSubscription(ctx,stripe,s.id)).result;
 }
 // A retry may cross a renewal boundary without changing the subscription ID.
 // Bind both provider writes to the period the original request observed.
 const requireCurrentPeriod=()=>{
  if(!Number.isSafeInteger(target.periodEnd)||target.periodEnd!==renewalEnd(s)||
    target.periodEnd*1000<=(ctx.clock?.()??ctx.now))
   fail('BILLING_CHANGED','The renewal period changed. Check the current renewal date before confirming.',409);
 };
 if(s.schedule&&await op.latestRenewal()){
  requireCurrentPeriod();
  await stripe.subscriptionSchedules.release(target.scheduleId,{preserve_cancel_date:false},{idempotencyKey:`${idem}:release`});
 }
 const update=(cancel,key)=>stripe.subscriptions.update(s.id,{
  cancel_at_period_end:cancel,expand:['latest_invoice','items.data.price']
 },{idempotencyKey:key});
 let repairDigest=target.repairDigest,correctedDigest;
 const dispatch=async (digest,cancel,key)=>{
  let error;
  requireCurrentPeriod();
  try{await update(cancel,key);}catch(cause){error=cause;}
  const latest=await op.renewalDecision();
  if(!latest||latest.digest===digest){
   if(error)throw error;
   return;
  }
  if(latest.subscriptionId!==s.id||typeof latest.cancelAtPeriodEnd!=='boolean'||latest.cancelAtPeriodEnd===cancel)return;
  if(target.periodEnd!==latest.periodEnd)changedPlan();
  // A timeout can follow a commit. Persist the competing choice before
  // the first confirmation read, which may itself fail. This includes a
  // corrective write overtaken by yet another authorized decision.
  repairDigest=latest.digest;
  await op.setProgress({...target,repairDigest});
 };
 let superseded=!(await op.latestRenewal());
 if(!superseded)await dispatch(op.digest,action==='product-cancel',idem);
 const beforeReconcile=async (current,accountVersion)=>{
  const latest=await op.renewalDecision();
  if(!latest||latest.digest===op.digest)return true;
  superseded=true;
  if(repairDigest!==latest.digest)return true;
  if(latest.subscriptionId!==s.id||typeof latest.cancelAtPeriodEnd!=='boolean'||
     Boolean(current.cancel_at_period_end)===latest.cancelAtPeriodEnd||isTerminal(current))return true;
  // A newer decision can also land while the confirmation read is
  // returning. Discard that stale read instead of issuing an extra write.
  if((await ctx.store.get('accounts',ctx.user.id))?.version!==accountVersion)return false;
  if(current.schedule||current.pending_update||!Number.isSafeInteger(latest.periodEnd)||renewalEnd(current)!==latest.periodEnd||
     latest.periodEnd*1000<=(ctx.clock?.()??ctx.now))changedPlan();
  if(correctedDigest===latest.digest)fail('BILLING_PENDING','Renewal confirmation is pending. Retry with the same request ID.',409);
  if((await op.renewalDecision())?.digest!==latest.digest)return false;
  correctedDigest=latest.digest;
  await dispatch(latest.digest,latest.cancelAtPeriodEnd,`${idem}:reconcile:${latest.digest}`);
  return false; // Only a fresh provider read can confirm the correction.
 };
 const {result}=await confirmCurrentSubscription(ctx,stripe,s.id,{beforeReconcile});
 return superseded?{...result,superseded:true}:result;
}

// Provider mutation responses may be historical on an idempotent retry. Read
// the current contract and repeat only that read if the account changed.
async function confirmCurrentSubscription(ctx,stripe,subscriptionId,{
 userId=ctx.user.id,customer,eventId,requireLinked=true,scheduleApproval,beforeReconcile,
}={}){
 customer??=await mapping(ctx);
 for(let attempt=0;attempt<3;attempt++){
  // Capture the revision before *every* provider read. Even two events
  // received in the same millisecond cannot both apply an old snapshot.
  const account=await ctx.store.get('accounts',userId);
  if(!account||account.ownerId!==userId)fail('BILLING_OWNER','The subscription account was not found.',403);
  if(!subscriptionId||(requireLinked&&account.value.billing?.subscriptionId!==subscriptionId))changedPlan();
  const current=await readSubscription(ctx,stripe,subscriptionId,customer,userId);
  if(beforeReconcile&&!(await beforeReconcile(current,account.version)))continue;
  try{
   const result=await reconcileSubscription(ctx,stripe,current,{expectedVersion:account.version,eventId,scheduleApproval});
   return {result,current};
  }
  catch(error){if(error.code!=='BILLING_CONFLICT'||attempt===2)throw error;}
 }
 fail('BILLING_PENDING','Renewal confirmation is pending. Retry with the same request ID.',409);
}

async function upgradePreview(stripe,subscription,{itemId,targetPriceId,prorationDate}){
 const invoice=await stripe.invoices.createPreview({customer:sid(subscription.customer),subscription:subscription.id,
  subscription_details:{items:[{id:itemId,price:targetPriceId}],proration_behavior:'always_invoice',proration_date:prorationDate}});
 // The verified old and new price catalogs both require USD. Older
 // previews can omit their own currency. Never override an explicit one.
 if(!Number.isSafeInteger(invoice?.amount_due)||invoice.amount_due<0||
    (invoice.currency!==undefined&&invoice.currency!=='usd'))changedPlan();
 return invoice;
}

function invoiceReview(){
 fail('BILLING_REVIEW_REQUIRED','The provider invoice differs from your approved upgrade. Check billing and contact support before making another payment.',409);
}

function matchesUpgrade(current,invoice,approval){
 const pending=current.pending_update;
 const items=pending?pending.subscription_items:current.items.data;
 if(items!==undefined&&(!Array.isArray(items)||items.length!==1||items[0]?.quantity!==1||
    sid(items[0].price)!==approval.targetPriceId))return false;
 if(!invoice||approval.invoiceId&&invoice.id!==approval.invoiceId||
    (typeof current.latest_invoice==='string'&&invoice.id!==current.latest_invoice)||
    (invoice.customer!=null&&sid(invoice.customer)!==sid(current.customer))||
    (invoice.livemode!=null&&invoice.livemode!==current.livemode)||
    (pending&&invoice.status!=null&&invoice.status!=='open'))return false;
 const linked=[invoice.subscription,invoice.parent?.subscription_details?.subscription];
 if(linked.some(sub=>sub!=null&&sid(sub)!==current.id))return false;
 for(const line of invoice.lines?.data||[]){
  if(!line||(line.invoice!=null&&sid(line.invoice)!==invoice.id)||
     (line.currency!=null&&line.currency!=='usd')||
     (line.subscription_item!=null&&sid(line.subscription_item)!==approval.itemId))return false;
  const detail=line.parent?.subscription_item_details;
  if([line.subscription,detail?.subscription].some(sub=>sub!=null&&sid(sub)!==current.id))return false;
  if(detail?.subscription_item!=null&&sid(detail.subscription_item)!==approval.itemId)return false;
  // Credits for unused time can reference the original price.
  const price=sid(line.pricing?.price_details?.price??line.price);
  if(price&&line.amount>0&&price!==approval.targetPriceId)return false;
 }
 return true;
}

async function confirmUpgrade(ctx,stripe,subscriptionId,approval,op,previous){
 const {result,current}=await confirmCurrentSubscription(ctx,stripe,subscriptionId);
 const paymentRequired=Boolean(current.pending_update);
 // Completed requests may be retried after renewal. An unrelated invoice
 // must never supply a new payment link for an old request.
 if(previous&&!paymentRequired)return {...result,paymentRequired:false,paymentUrl:null};
 let invoice=current.latest_invoice;
 if(approval){
  if(typeof invoice==='string')invoice=await stripe.invoices.retrieve(invoice);
  // A pending upgrade has no settled coverage to check during reconciliation.
  // Validate all its lines before returning a hosted payment link. If the
  // page read fails, the reservation allows read-only recovery on retry.
  if(invoice?.lines?.has_more){
   const data=await coverageLines(stripe,invoice);
   if(!data.length)fail('BILLING_PENDING','The full invoice could not be confirmed. Refresh billing or contact support.',409);
   invoice={...invoice,lines:{data,has_more:false}};
  }
  const amount=invoice?.amount_due===undefined&&paymentRequired?invoice?.amount_remaining:invoice?.amount_due;
  const lines=invoice?.lines?.data;
  const usdLines=invoice?.currency===undefined&&lines?.length&&!invoice.lines.has_more&&lines.every(line=>line?.currency==='usd');
  if(!matchesUpgrade(current,invoice,approval)||(amount!==undefined&&amount!==approval.amountDue)||
     (invoice?.currency!==undefined&&invoice.currency!=='usd')||
     (paymentRequired&&(!Number.isSafeInteger(invoice?.amount_remaining)||invoice.amount_remaining<0||invoice.amount_remaining>approval.amountDue))||
     (approval.invoiceCurrency&&((invoice?.currency!==approval.invoiceCurrency&&!usdLines)||amount===undefined))){
   // The external write may already be effective. Preserve the confirmed
   // provider state but withhold any payment URL and never issue it again.
   if(op)await op.setProgress({...approval,reviewRequired:true});
   invoiceReview();
  }
  if(op&&paymentRequired&&invoice.id&&!approval.invoiceId)
   await op.setProgress({...approval,invoiceId:invoice.id});
 }
 const paymentUrl=paymentRequired?invoice?.hosted_invoice_url||null:null;
 if(paymentRequired&&(!Number.isSafeInteger(current.pending_update.expires_at)||
    current.pending_update.expires_at*1000<=(ctx.clock?.()??ctx.now)))changedPlan();
 if(previous&&(!approval||!previous.paymentRequired||previous.paymentUrl!==paymentUrl))invoiceReview();
 return {...result,paymentRequired,paymentUrl};
}

function changedPlan(){
 fail('BILLING_CHANGED','Your subscription changed. Preview the current terms again.',409);
}

function planItem(subscription){
 const item=singleSubscriptionItem(subscription);
 if(!item)changedPlan();
 if(!Number.isSafeInteger(item.current_period_start)||!Number.isSafeInteger(item.current_period_end)||
    item.current_period_start>=item.current_period_end)changedPlan();
 return item;
}

// Never derive the target date or price again from a subsequently renewed
// subscription. A retry with an unfinished write must honor the same terms.
function checkPlanTerms(ctx,subscription,preview){
 const item=planItem(subscription),now=ctx.clock?.()??ctx.now;
 if(preview.expiresAt<=now)fail('PREVIEW_EXPIRED','Preview the subscription change again.',409);
 if(subscription.id!==preview.subscriptionId||subscription.status!=='active'||subscription.pending_update||
    item.id!==preview.itemId||sid(item.price)!==preview.oldPrice||
    item.current_period_start!==preview.periodStart||item.current_period_end!==preview.periodEnd||
    now>=preview.periodEnd*1000||(!preview.immediate&&preview.effectiveAt!==preview.periodEnd*1000)||
    priceId(ctx.env,preview.target.tier,preview.target.interval)!==preview.targetPriceId||
    Boolean(subscription.cancel_at_period_end)!==preview.cancelAtPeriodEnd||
    preview.cancelAtPeriodEnd||preview.targetPriceId===preview.oldPrice)changedPlan();
}

// This index binds each provider schedule to the accepted local terms before
// any phase write. It lets a refresh or webhook recover a lost response even
// when the browser never retries. It is evidence, never an approval to write.
const scheduleKey=(ctx,userId,id)=>`${userId}:billing-schedule:${stripeMode(ctx.env)}:${sha256(id)}`;

function singlePhasePrice(phase,price){
 return phase?.items?.length===1&&phase.items[0]?.quantity===1&&sid(phase.items[0].price)===price;
}

async function pendingSchedule(ctx,stripe,userId,subscription,previous,approval){
 const id=sid(subscription.schedule),now=ctx.clock?.()??ctx.now;
 if(!id||subscription.status!=='active')return null;
 const known=previous.changePending;
 if(!approval){
  const record=await ctx.store.get('receipts',scheduleKey(ctx,userId,id));
  if(record?.ownerId===userId)approval=record.value.approval;
 }
 // Previously confirmed schedules made before the approval index existed
 // can only retain the same active, unexpired schedule ID.
 if(!approval||!stripe.subscriptionSchedules?.retrieve){
  return previous.subscriptionId===subscription.id&&known?.kind==='scheduled'&&
   known.scheduleId===id&&known.effectiveAt>now?known:null;
 }
 const item=planItem(subscription);
 if(approval?.kind!=='schedule'||approval.scheduleId!==id||approval.subscriptionId!==subscription.id||
    approval.effectiveAt<=now||approval.effectiveAt!==approval.periodEnd*1000||
    approval.itemId!==item.id||approval.oldPrice!==sid(item.price)||
    approval.periodStart!==item.current_period_start||approval.periodEnd!==item.current_period_end||
    Boolean(subscription.cancel_at_period_end)!==approval.cancelAtPeriodEnd)return null;

 if(await scheduleStatus(stripe,subscription,approval)!=='committed'||
    approval.effectiveAt<=(ctx.clock?.()??ctx.now))return null;
 return {kind:'scheduled',...approval.target,effectiveAt:approval.effectiveAt,scheduleId:id};
}

async function scheduleStatus(stripe,subscription,approval){
 const id=approval.scheduleId;
 if(sid(subscription.schedule)!==id)return null;
 const schedule=await stripe.subscriptionSchedules.retrieve(id);
 if(schedule?.id!==id||(schedule.subscription!=null&&sid(schedule.subscription)!==subscription.id)||
    (schedule.customer!=null&&sid(schedule.customer)!==sid(subscription.customer))||
    (schedule.livemode!=null&&schedule.livemode!==subscription.livemode)||
    (schedule.status!=null&&schedule.status!=='active')||schedule.end_behavior!=='release'||
    !Array.isArray(schedule.phases))return null;
 const [current,next]=schedule.phases;
 if(!singlePhasePrice(current,approval.oldPrice)||current.start_date!==approval.phaseStart||
    current.end_date!==approval.periodEnd)return null;
 if(schedule.phases.length===1)return 'provisional';
 if(schedule.phases.length!==2||!singlePhasePrice(next,approval.targetPriceId)||
    next.start_date!==approval.periodEnd||
    (next.duration&&(next.duration.interval!==approval.target.interval||next.duration.interval_count!==1)))return null;
 return 'committed';
}

function checkoutExpired(){
 fail('CHECKOUT_EXPIRED','This checkout is no longer available. Refresh your subscription status before starting another checkout.',409);
}
const samePlan=(a,b)=>a?.tier===b.tier&&a?.interval===b.interval;
const checkoutOpen=(ctx,session)=>session?.status==='open'&&session.expires_at*1000>(ctx.clock?.()??ctx.now)&&
 typeof session.url==='string'&&session.url.length>0;

function requireCheckoutReady(ctx,plan){
 if(!ctx.account.emailVerified)fail('EMAIL_VERIFICATION_REQUIRED','Verify your email before checkout.',403);
 if(!billingReady(ctx,plan.tier).ready)fail('BILLING_NOT_READY','This plan is not available for purchase until its required services are verified.',503);
}

async function checkoutEligibility(ctx,stripe,customer){
 const existing=await customerSubscriptions(stripe,customer);
 if(existing.some(s=>!isTerminal(s)))fail('SUBSCRIPTION_EXISTS','Manage your existing subscription from account billing.',409);
 const currentAccount=await ctx.store.get('accounts',ctx.user.id),purchased=currentAccount?.value.billing;
 if(currentAccount?.ownerId!==ctx.user.id)fail('BILLING_OWNER','Billing account ownership could not be verified.',403);
 // Use the latest paid end, even between noncontiguous purchased periods.
 if(['portfolio','pro'].includes(purchased?.tier)&&Number(purchased.paidUntil)>ctx.now)
  fail('SUBSCRIPTION_EXISTS','Your purchased access is still valid. Manage it from account billing before starting another subscription.',409);
 return {currentAccount,existing};
}

// Reusing an open session must match the same terms as recovering a
// pending create. A plan name can outlive its underlying catalog price.
function checkCheckoutTerms(ctx,plan,customer,input){
 if(input.customer!==customer||input.client_reference_id!==ctx.user.id||
    input.line_items?.[0]?.price!==priceId(ctx.env,plan.tier,plan.interval)||
    !(input.expires_at*1000>(ctx.clock?.()??ctx.now)))checkoutExpired();
}

// Old records predate the saved create payload. Request the provider line
// items in the same read, and only require them when returning an open URL.
function readCheckout(stripe,value){
 const sessions=stripe.checkout.sessions;
 return value.input?sessions.retrieve(value.sessionId):sessions.retrieve(value.sessionId,{expand:['line_items']});
}

function checkOpenCheckout(ctx,plan,customer,value,session){
 // Saved input binds the originating request. It cannot override contrary
 // evidence from a newly created, resumed or subsequently retrieved session.
 if((session.mode!=null&&session.mode!=='subscription')||
    (session.customer!=null&&sid(session.customer)!==customer)||
    (session.client_reference_id!=null&&session.client_reference_id!==ctx.user.id)||
    (session.livemode!=null&&session.livemode!==(stripeMode(ctx.env)==='live'))||
    (session.currency!=null&&session.currency!=='usd'))checkoutExpired();
 if(value.input){
  checkCheckoutTerms(ctx,plan,customer,value.input);
  if(session.line_items==null)return;
 }else if(session.mode!=='subscription'||sid(session.customer)!==customer)checkoutExpired();
 const lines=session.line_items,line=lines?.data?.[0];
 if(!(value.expiresAt>(ctx.clock?.()??ctx.now))||lines?.has_more!==false||
    !Array.isArray(lines.data)||lines.data.length!==1||line?.quantity!==1||
    line.price?.id!==priceId(ctx.env,plan.tier,plan.interval))checkoutExpired();
 assertPrice(line.price,ctx.env,plan.tier,plan.interval,{active:true});
}

async function replayCheckout(ctx,plan,previous){
 requireCheckoutReady(ctx,plan);
 const record=await ctx.store.get('billing_checkout',`${stripeMode(ctx.env)}:${ctx.user.id}`);
 if(record?.ownerId!==ctx.user.id||!record.value.sessionId||!samePlan(record.value.plan,plan))checkoutExpired();
 const stripe=client(ctx),customer=await mapping(ctx);
 await checkoutEligibility(ctx,stripe,customer);
 const session=await readCheckout(stripe,record.value);
 // A duplicate request must never follow a replacement session or create one.
 if(!checkoutOpen(ctx,session)||session.id!==record.value.sessionId||session.url!==previous.url)checkoutExpired();
 checkOpenCheckout(ctx,plan,customer,record.value,session);
 // Completed receipts skip the initial catalog check. An archived price
 // can keep the same ID while the customer still holds the old session.
 await activePrice(ctx,stripe,plan.tier,plan.interval);
 if(!checkoutOpen(ctx,session))checkoutExpired();
 return {url:session.url,pending:true,duplicate:true};
}

function checkoutInput(ctx,account,plan,customer,expiresAt){
 const journey=validatedJourney({...plan,locale:account.locale,returnPath:account.returnPath}),{locale,returnPath}=journey;
 const metadata={nortivo_user:ctx.user.id,nortivo_mode:stripeMode(ctx.env)};
 return {mode:'subscription',customer,line_items:[{price:priceId(ctx.env,plan.tier,plan.interval),quantity:1}],
  payment_method_types:['card'],client_reference_id:ctx.user.id,metadata,subscription_data:{metadata},
  allow_promotion_codes:false,locale:locale==='nb'?'nb':'en',
  success_url:checkoutReturn(ctx.origin,returnPath,journey,'pending'),
  cancel_url:checkoutReturn(ctx.origin,`/${locale}/pricing/`,journey,'canceled'),expires_at:Math.floor(expiresAt/1000)};
}

async function operation(ctx,action,body,work){
 const requestId=validId(body),ownerId=ctx.user.id,key=`${ownerId}:billing:${requestId}`,digest=commandDigest({...body,action});
 const renewal=isRenewalAction(action),latestKey=`${ownerId}:renewal:${stripeMode(ctx.env)}`;
 let r=await ctx.store.get('receipts',key);
 const retry=Boolean(r);
 if(r){
  if(r.value.digest!==digest)fail('REQUEST_ID_REUSED','This request ID belongs to a different billing action.',409);
  if(r.value.result){
   if(action==='product-checkout')return replayCheckout(ctx,selectedPlan(body),r.value.result);
   if(action==='product-change'&&r.value.result.billing){
    const result=await confirmUpgrade(ctx,client(ctx),r.value.result.billing.subscriptionId,r.value.approval,null,r.value.result);
    return {...result,duplicate:true};
   }
   if(action==='product-change'&&r.value.result.scheduled){
    const stripe=client(ctx);
    let billing=(await ctx.store.get('accounts',ownerId))?.value.billing;
    if(stripe.subscriptionSchedules?.retrieve){
     const {result}=await confirmCurrentSubscription(ctx,stripe,billing?.subscriptionId);
     billing=result.billing;
    }
    const pending=billing?.changePending;
    const {tier,interval,effectiveAt}=r.value.result;
    if(pending?.kind!=='scheduled'||pending.tier!==tier||pending.interval!==interval||
       pending.effectiveAt!==effectiveAt||effectiveAt<=(ctx.clock?.()??ctx.now))changedPlan();
   }
   if(!renewal&&action!=='product-refresh')return {...r.value.result,duplicate:true};
   const current=await ctx.store.get('accounts',ownerId);
   if(action==='product-refresh'&&!current?.value.billing?.subscriptionId)return {status:'none',duplicate:true};
   return {billing:current?.value.billing??null,duplicate:true};
  }
 }else{
  const pending={digest,status:'pending',createdAt:ctx.now};
  const changes=[{ns:'receipts',key,ownerId,expectedVersion:null,value:pending}];
  if(renewal){
   // The first provider read may fail before setProgress runs. Reserve
   // the local terms atomically so a retry cannot adopt a new contract.
   const account=await ctx.store.get('accounts',ownerId);
   const billing=account?.value.billing;
   if(account?.ownerId!==ownerId||!billing?.subscriptionId)
    fail('NO_SUBSCRIPTION','No active subscription is connected to this account.',404);
   pending.renewalTarget={subscriptionId:billing.subscriptionId,periodEnd:billing.currentPeriodEnd??null,
    scheduleId:billing.changePending?.scheduleId??null};
   changes.push({ns:'accounts',key:ownerId,ownerId,expectedVersion:account.version,value:account.value,checkOnly:true});
   // Only a new request may advance the last accepted renewal decision.
   const latest=await ctx.store.get('receipts',latestKey);
   changes.push({ns:'receipts',key:latestKey,ownerId,expectedVersion:latest?.version??null,value:{digest}});
  }
  if((await ctx.store.transact(changes)).status==='conflict')fail('BILLING_PENDING','This billing action is already being confirmed. Retry with its original request ID.',409);
  r=await ctx.store.get('receipts',key);
 }
 const renewalDecision=async()=>(await ctx.store.get('receipts',latestKey))?.value;
 const latestRenewal=async()=>(await renewalDecision())?.digest===digest;
 const setProgress=async (progress,preview)=>{
  for(let i=0;i<5;i++){
   const current=await ctx.store.get('receipts',key);
   if(current.value.progress?.reviewRequired)invoiceReview();
   if(current.value.progress?.previewChanged)changedPlan();
   if(current.value.status==='complete')fail('BILLING_PENDING','This action has just completed. Refresh your subscription status.',409);
   if(renewal&&current.value.progress&&!progress.repairDigest)return current.value.progress;
   if(preview&&current.value.progress)return current.value.progress;
   const changes=[{ns:'receipts',key,ownerId,expectedVersion:current.version,value:{...current.value,progress}}];
   if(preview){
    // Claim a preview atomically with its request. Two tabs cannot submit
    // the same approval using different provider idempotency keys.
    if(preview.value.claimedBy&&preview.value.claimedBy!==digest)changedPlan();
    changes.push({ns:'billing_previews',key:preview.key,ownerId,expectedVersion:preview.version,
      value:{...preview.value,claimedBy:digest},expiresAt:preview.value.expiresAt});
    // Different previews of the same contract may also overlap. Serialize
    // them until the first receipt completes or its authorization expires.
    // Allow an extra minute for an already dispatched provider request.
    const slot=`${ownerId}:plan-change:${stripeMode(ctx.env)}:${sha256(progress.subscriptionId)}`;
    const claim=await ctx.store.get('billing_previews',slot);
    if(claim&&claim.value.key!==key&&claim.value.until>(ctx.clock?.()??ctx.now)){
     const prior=await ctx.store.get('receipts',claim.value.key);
     if(prior?.value.status!=='complete'&&!prior?.value.progress?.previewChanged)
      fail('BILLING_PENDING','Another subscription change is still being confirmed. Refresh your subscription status.',409);
    }
    const until=progress.expiresAt+60000;
    changes.push({ns:'billing_previews',key:slot,ownerId,expectedVersion:claim?.version??null,value:{key,until},expiresAt:until});
   }
   if(renewal&&!progress.repairDigest){
    const latest=await ctx.store.get('receipts',latestKey);
    if(latest?.value.digest===digest)changes.push({ns:'receipts',key:latestKey,ownerId,expectedVersion:latest.version,
      value:{digest,subscriptionId:progress.subscriptionId,periodEnd:progress.periodEnd,cancelAtPeriodEnd:action==='product-cancel'}});
   }
   if(progress.kind==='schedule'&&progress.scheduleId){
    const schedule=scheduleKey(ctx,ownerId,progress.scheduleId);
    const index=await ctx.store.get('receipts',schedule);
    if(index){
     if(index.ownerId!==ownerId||index.value.digest!==digest)changedPlan();
    }else changes.push({ns:'receipts',key:schedule,ownerId,expectedVersion:null,
      value:{digest,approval:progress},expiresAt:progress.effectiveAt});
   }
   if((await ctx.store.transact(changes)).status==='applied')return progress;
   if(preview)changedPlan();
  }
  fail('BILLING_PENDING','Billing progress is still being confirmed. Retry with the same request ID.',409);
 };
 const result=await work(`nortivo:${stripeMode(ctx.env)}:${sha256(key)}`,{digest,progress:r.value.progress,renewalTarget:r.value.renewalTarget,retry,setProgress,latestRenewal,renewalDecision});
 const fresh=await ctx.store.get('receipts',key);
 if(fresh.value.progress?.reviewRequired)invoiceReview();
 if(fresh.value.progress?.previewChanged)changedPlan();
 const receipt={digest,status:'complete',createdAt:r.value.createdAt,result};
 if(fresh.value.progress?.kind==='upgrade'&&result.paymentRequired){
  const {amountDue,invoiceCurrency,targetPriceId,itemId,invoiceId}=fresh.value.progress;
  receipt.approval={amountDue,invoiceCurrency:invoiceCurrency??null,targetPriceId,itemId,invoiceId:invoiceId??null};
 }
 if(fresh.value.status==='complete'||(await ctx.store.transact([{ns:'receipts',key,ownerId,expectedVersion:fresh.version,value:receipt}])).status!=='applied')fail('BILLING_PENDING','Billing confirmation is still pending. Retry with its original request ID.',409);
 return result;
}
export async function handleBilling(ctx,action,body={}){
 const stripe=client(ctx);
 if(action==='product-checkout')return operation(ctx,action,body,async idem=>{
  const plan=selectedPlan(body);
  requireCheckoutReady(ctx,plan);
  await verifyPrices(ctx,stripe);
  const customer=await customerFor(ctx,stripe);
  const {currentAccount,existing}=await checkoutEligibility(ctx,stripe,customer);
  const key=`${stripeMode(ctx.env)}:${ctx.user.id}`;let record=await ctx.store.get('billing_checkout',key);
  let replaceCheckout=!record||record.value.expiresAt<=(ctx.clock?.()??ctx.now);
  if(record?.value.sessionId){
   const previous=await readCheckout(stripe,record.value);
   if(previous.id!==record.value.sessionId)checkoutExpired();
   if(checkoutOpen(ctx,previous)){
    if(!samePlan(record.value.plan,plan))fail('CHECKOUT_EXISTS','Finish or wait for your existing checkout before choosing another plan.',409);
    checkOpenCheckout(ctx,plan,customer,record.value,previous);
    return {url:previous.url,pending:true};
   }
   if(previous.status==='complete'){
    // A completed historical checkout must not trap a canceled customer. A
    // missing/in-flight subscription still remains pending, never a new charge.
    const prior=existing.find(s=>s.id===sid(previous.subscription));
    if(!prior||!isTerminal(prior))fail('BILLING_PENDING','Your payment is being confirmed. Refresh your subscription status.',409);
    replaceCheckout=true;
   }else if(previous.status==='expired'||previous.expires_at*1000<=(ctx.clock?.()??ctx.now))replaceCheckout=true;
   else fail('BILLING_PENDING','The earlier checkout is still being confirmed.',409);
  }
  if(replaceCheckout){
   if(record?.value.idempotencyKey===idem)checkoutExpired();
   const expiresAt=(ctx.clock?.()??ctx.now)+86400000;
   // Reserve the exact provider input before sending. A retry after a lost
   // acknowledgement must keep even the original language and return URLs.
   const value={idempotencyKey:idem,plan,expiresAt,input:checkoutInput(ctx,currentAccount.value,plan,customer,expiresAt)};
   const res=await ctx.store.transact([{ns:'billing_checkout',key,ownerId:ctx.user.id,expectedVersion:record?.version??null,value}]);
   if(res.status!=='applied')fail('BILLING_PENDING','Another checkout is being confirmed. Retry shortly.',409);
   record=await ctx.store.get('billing_checkout',key);
  }
  if(!samePlan(record.value.plan,plan))fail('CHECKOUT_EXISTS','Finish or wait for your existing checkout before choosing another plan.',409);
  const {input,idempotencyKey}=record.value;
  if(!input){
   const expiry=new Date(record.value.expiresAt);
   const until=Number.isSafeInteger(record.value.expiresAt)&&Number.isFinite(expiry.getTime())?' after '+expiry.toISOString():' once the previous checkout expires';
   fail('BILLING_PENDING','An earlier checkout is unconfirmed. Refresh your subscription status. If no subscription appears, start a new checkout'+until+'.',409);
  }
  checkCheckoutTerms(ctx,plan,customer,input);
  const checkout=await stripe.checkout.sessions.create(input,{idempotencyKey});
  if(!checkout?.id)checkoutExpired();
  checkOpenCheckout(ctx,plan,customer,record.value,checkout);
  const saved=await ctx.store.transact([{ns:'billing_checkout',key,ownerId:ctx.user.id,expectedVersion:record.version,value:{...record.value,sessionId:checkout.id}}]);
  if(saved.status!=='applied'){
   const latest=await ctx.store.get('billing_checkout',key);
   if(latest?.value.sessionId!==checkout.id||latest.value.idempotencyKey!==idempotencyKey)
    fail('BILLING_PENDING','Another checkout is being confirmed. Retry shortly.',409);
  }
  // An idempotent create can replay the very first response. Check current
  // session state before returning a recovered checkout URL.
  if(!replaceCheckout&&stripe.checkout.sessions.retrieve){
   const latest=await stripe.checkout.sessions.retrieve(checkout.id);
   if(latest?.id!==checkout.id||!checkoutOpen(ctx,latest))checkoutExpired();
   checkOpenCheckout(ctx,plan,customer,record.value,latest);
   return {url:latest.url,pending:true};
  }
  if(!checkout.url||checkout.status!=null&&checkout.status!=='open'||
     (checkout.expires_at??input.expires_at)*1000<=(ctx.clock?.()??ctx.now))checkoutExpired();
  return {url:checkout.url,pending:true};
 });
 if(action==='product-portal')return operation(ctx,action,body,async idem=>{const customer=await mapping(ctx);const portal=await stripe.billingPortal.sessions.create({customer,configuration:ctx.env.STRIPE_PORTAL_CONFIGURATION,return_url:`${ctx.origin}/${ctx.account.locale==='nb'?'nb':'en'}/portfolio/`},{idempotencyKey:idem});return {url:portal.url};});
 if(action==='product-refresh')return operation(ctx,action,body,async()=>{
  const customer=await mapping(ctx),list=await customerSubscriptions(stripe,customer);
  const active=list.filter(s=>!isTerminal(s));
  if(active.length>1)fail('OVERLAPPING_SUBSCRIPTION','Multiple subscriptions need merchant review. No extra access was granted.',409);
  const linked=(await ctx.store.get('accounts',ctx.user.id))?.value.billing?.subscriptionId;
  // A later abandoned checkout can sort before the actual canceled contract.
  const s=active[0]||list.find(row=>row.id===linked)||list[0];
  if(!s)return {status:'none'};
  const {result}=await confirmCurrentSubscription(ctx,stripe,s.id,{customer,requireLinked:false});
  return result;
 });
 if(action==='product-change-preview'){
  const verifiedPrices=await verifyPrices(ctx,stripe);
  const target=selectedPlan(body),s=await ownedSub(ctx,stripe),item=planItem(s),old=subscriptionPlan(ctx.env,item.price);
  if(s.status!=='active')fail('BILLING_PAYMENT_REQUIRED','Resolve the current subscription payment before changing plans.',409);
  if(s.pending_update||s.schedule)fail('BILLING_CHANGE_PENDING','Resolve the pending subscription change first.',409);
  if(s.cancel_at_period_end)fail('BILLING_CHANGE_PENDING','Your subscription is set to end. Resume it before changing plans.',409);
  const immediate=target.tier==='pro'&&old.tier==='portfolio',prorationDate=Math.floor(ctx.now/1000);
  const targetPriceId=priceId(ctx.env,target.tier,target.interval);
  if(sid(item.price)===targetPriceId)fail('PLAN_UNCHANGED','This plan and billing interval are already active.',409);
  const invoice=immediate?await upgradePreview(stripe,s,{itemId:item.id,targetPriceId,prorationDate}):null;
  const targetPrice=verifiedPrices.get(`${target.tier}:${target.interval}`);
  const futureRecurring={amountMinor:targetPrice.unit_amount,currency:targetPrice.currency.toUpperCase(),
   interval:targetPrice.recurring.interval,intervalCount:targetPrice.recurring.interval_count};
  const id=crypto.randomUUID(),value={
   subscriptionId:s.id,itemId:item.id,oldPrice:sid(item.price),targetPriceId,target,immediate,prorationDate,
   periodStart:item.current_period_start,periodEnd:item.current_period_end,cancelAtPeriodEnd:Boolean(s.cancel_at_period_end),
   amountDue:invoice?.amount_due??null,invoiceCurrency:invoice?.currency??null,currency:'USD',futureRecurring,
   effectiveAt:immediate?ctx.now:item.current_period_end*1000,expiresAt:ctx.now+600000,
  };
  checkPlanTerms(ctx,s,value);
  await ctx.store.transact([{ns:'billing_previews',key:`${ctx.user.id}:${id}`,ownerId:ctx.user.id,expectedVersion:null,value,expiresAt:value.expiresAt}]);
  return {previewId:id,...value};
 }
 if(action==='product-change')return operation(ctx,action,body,async (idem,op)=>{
  await verifyPrices(ctx,stripe);
  const plan=selectedPlan(body);
  let progress=op.progress;
  if(progress?.reviewRequired)invoiceReview();
  if(progress?.previewChanged)changedPlan();
  const s=await ownedSub(ctx,stripe);
  if(!progress){
   const p=await ctx.store.get('billing_previews',`${ctx.user.id}:${body.previewId}`);
   if(!p||p.ownerId!==ctx.user.id||p.value.target.tier!==plan.tier||p.value.target.interval!==plan.interval)
    fail('PREVIEW_EXPIRED','Preview the subscription change again.',409);
   checkPlanTerms(ctx,s,p.value);
   if(s.schedule)changedPlan();
   if(!billingReady(ctx,plan.tier).ready)fail('BILLING_NOT_READY','The selected plan services are not ready.',503);
   progress=await op.setProgress({...p.value,kind:p.value.immediate?'upgrade':'schedule'},p);
  }
  if(s.id!==progress.subscriptionId||progress.target.tier!==plan.tier||progress.target.interval!==plan.interval)changedPlan();
  // An interrupted upgrade may already be applied or awaiting payment. Only
  // reconcile in that case, even if its original preview has since expired.
  if(progress.kind==='upgrade'&&op.progress&&(s.pending_update||sid(planItem(s).price)===progress.targetPriceId))
   return confirmUpgrade(ctx,stripe,s.id,progress,op);

  // Once a schedule exists, an interrupted confirmation may only observe
  // matching committed phases after expiry. Never repeat a write on stale terms.
  if(progress.kind==='schedule'&&progress.scheduleId&&stripe.subscriptionSchedules?.retrieve){
   if(sid(s.schedule)!==progress.scheduleId)changedPlan();
   const {result}=await confirmCurrentSubscription(ctx,stripe,s.id,{scheduleApproval:progress});
   const pending=result.billing.changePending;
   if(pending?.kind==='scheduled'&&pending.scheduleId===progress.scheduleId)
    return {scheduled:true,effectiveAt:pending.effectiveAt,...plan};
   // Only a still-valid, unchanged provisional schedule may finish its
   // interrupted phase write with the original idempotency key.
   checkPlanTerms(ctx,s,progress);
   if(await scheduleStatus(stripe,s,progress)!=='provisional')changedPlan();
  }

  checkPlanTerms(ctx,s,progress);
  // A saved preview can precede the first write. A retry may reconcile a
  // committed payment above, but must still qualify before any new write.
  if(!billingReady(ctx,plan.tier).ready)fail('BILLING_NOT_READY','The selected plan services are not ready.',503);
  if(progress.kind==='upgrade'){
   if(s.schedule)changedPlan();
   let invoice;
   try{invoice=await upgradePreview(stripe,s,progress);}
   catch(error){
    if(error.code==='BILLING_CHANGED')await op.setProgress({...progress,previewChanged:true});
    throw error;
   }
   if(invoice.amount_due!==progress.amountDue||progress.currency!=='USD'||
      (progress.invoiceCurrency&&invoice.currency!==progress.invoiceCurrency)){
    await op.setProgress({...progress,previewChanged:true});
    changedPlan();
   }
   const current=await ownedSub(ctx,stripe);
   checkPlanTerms(ctx,current,progress);
   if(current.schedule)changedPlan();
   const updated=await stripe.subscriptions.update(s.id,{
    items:[{id:progress.itemId,price:progress.targetPriceId}],payment_behavior:'pending_if_incomplete',
    proration_behavior:'always_invoice',proration_date:progress.prorationDate,expand:['latest_invoice','items.data.price'],
   },{idempotencyKey:idem});
   const invoiceId=sid(updated?.latest_invoice);
   if(invoiceId)progress=await op.setProgress({...progress,invoiceId});
   return confirmUpgrade(ctx,stripe,s.id,progress,op);
  }
  if(progress.scheduleId){
   if(sid(s.schedule)!==progress.scheduleId)changedPlan();
  }else{
   if(!op.progress){
    const latest=await ownedSub(ctx,stripe);
    checkPlanTerms(ctx,latest,progress);
    if(latest.schedule)changedPlan();
   }
   const schedule=await stripe.subscriptionSchedules.create({from_subscription:s.id},{idempotencyKey:`${idem}:schedule`});
   if((s.schedule&&sid(s.schedule)!==schedule.id)||!schedule.id||!Number.isSafeInteger(schedule.current_phase?.start_date)||
      (schedule.current_phase.end_date!=null&&schedule.current_phase.end_date!==progress.periodEnd))changedPlan();
   progress=await op.setProgress({...progress,scheduleId:schedule.id,phaseStart:schedule.current_phase.start_date});
  }
  const current=await ownedSub(ctx,stripe);
  checkPlanTerms(ctx,current,progress);
  if((current.schedule||op.progress?.scheduleId)&&sid(current.schedule)!==progress.scheduleId)changedPlan();
  const account=await ctx.store.get('accounts',ctx.user.id);
  if(account?.ownerId!==ctx.user.id||account.value.billing?.subscriptionId!==s.id)changedPlan();
  const acknowledged=await stripe.subscriptionSchedules.update(progress.scheduleId,{
   end_behavior:'release',proration_behavior:'none',phases:[
    {start_date:progress.phaseStart,end_date:progress.periodEnd,items:[{price:progress.oldPrice,quantity:1}],proration_behavior:'none'},
    {start_date:progress.periodEnd,items:[{price:progress.targetPriceId,quantity:1}],duration:{interval:plan.interval,interval_count:1},proration_behavior:'none'},
   ],
  },{idempotencyKey:`${idem}:phases`});
  if(acknowledged?.id!==progress.scheduleId)changedPlan();
  if(stripe.subscriptionSchedules.retrieve){
   // The acknowledgement can arrive after cancellation. Use the same
   // versioned contract and phase checks as lost-response recovery.
   const {result}=await confirmCurrentSubscription(ctx,stripe,s.id,{scheduleApproval:progress});
   const pending=result.billing.changePending;
   if(pending?.kind!=='scheduled'||pending.scheduleId!==progress.scheduleId)changedPlan();
  }else{
   // An adapter without phase reads can only confirm the exact account
   // revision captured before the write. Never retry with a newer revision.
   const billing=account.value.billing;
   if(billing.lastReconciledAt>ctx.now||progress.effectiveAt<=(ctx.clock?.()??ctx.now)||
      Boolean(billing.cancelAtPeriodEnd)!==progress.cancelAtPeriodEnd)changedPlan();
   const changePending={kind:'scheduled',...plan,effectiveAt:progress.effectiveAt,scheduleId:progress.scheduleId};
   const value={...account.value,billing:{...billing,changePending}};
   if((await ctx.store.transact([{ns:'accounts',key:ctx.user.id,ownerId:ctx.user.id,expectedVersion:account.version,value}])).status!=='applied')changedPlan();
  }
  return {scheduled:true,effectiveAt:progress.effectiveAt,...plan};
 });
 if(isRenewalAction(action))return operation(ctx,action,body,(idem,op)=>changeRenewal(ctx,stripe,action,idem,op));
 fail('NOT_FOUND','Billing action not found.',404);
}
export async function processStripeEvent(ctx,stripe,event){
 const mode=stripeMode(ctx.env);if(event.livemode!==(mode==='live'))fail('BILLING_MODE_MISMATCH','Webhook mode did not match.',400);
 const prior=await ctx.store.get('billing_events',`${mode}:${event.id}`);if(prior?.value.status==='processed')return {received:true,duplicate:true};
 let subscriptionId;const object=event.data?.object;
 if(event.type.startsWith('customer.subscription.'))subscriptionId=object.id;
 else if(event.type.startsWith('invoice.'))subscriptionId=sid(object.parent?.subscription_details?.subscription||object.subscription);
 else if(event.type==='checkout.session.completed'||event.type==='checkout.session.async_payment_succeeded')subscriptionId=sid(object.subscription);
 else return {received:true,ignored:true};
 if(!subscriptionId)return {received:true,ignored:true};
 // Some thin event payloads omit the customer. Use the first read only
 // for routing, then retrieve authoritative state after reading the account.
 const customer=sid(object.customer)??sid((await stripe.subscriptions.retrieve(subscriptionId)).customer);
 const linked=customer&&await ctx.store.get('billing_customers',`${mode}:customer:${customer}`);
 if(!linked?.ownerId)fail('BILLING_OWNER','Subscription ownership could not be verified.',403);
 await confirmCurrentSubscription(ctx,stripe,subscriptionId,{
  customer,userId:linked.ownerId,eventId:event.id,requireLinked:false,
 });
 return {received:true};
}
