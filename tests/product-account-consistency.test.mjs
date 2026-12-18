// In-memory customer, subscription and event fixtures. No payment or network calls.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createLocalStore} from '../netlify/terminal/store-local.mjs';
import {handleAccount} from '../netlify/product/auth.mjs';
import {deriveEntitlements} from '../netlify/product/entitlements.mjs';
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

import {handlePortfolio} from '../netlify/product/portfolio-service.mjs';
import {instrument as resolveInstrument} from '../netlify/product/providers-data.mjs';
for(const overlap of [false,true]) test('Renewal • '+ (overlap?'late provider resume must leave the newer confirmed cancellation intact':'control • sequential resume and cancel'),async t=>{
 const f=await fixture(t), started=Promise.withResolvers(), gate=Promise.withResolvers();
 f.stripe.subscriptions.update=async(id,patch)=>{
   if(overlap && !patch.cancel_at_period_end) { started.resolve(); await gate.promise; }
   const sub={...f.subs.get(id),cancel_at_period_end:patch.cancel_at_period_end};
   f.subs.set(id,sub);
   return structuredClone(sub);
 };
 await handleBilling(f.context(NOW),'product-cancel',{requestId:'base-cancel'});
 const resume=handleBilling(f.context(NOW+10),'product-resume',{requestId:'older-resume'});
 await (overlap?started.promise:resume);
 const last={requestId:'final-cancel'};
 const newer=await handleBilling(f.context(NOW+20),'product-cancel',last);
 assert.equal(newer.billing.cancelAtPeriodEnd,true);
 gate.resolve();
 await resume;
 const retry=await handleBilling(f.context(NOW+30),'product-cancel',last);
 const account=await f.readBilling();
 const state={provider:f.subs.get(CURRENT).cancel_at_period_end,account:account.cancelAtPeriodEnd,retry:retry.billing.cancelAtPeriodEnd,nextChargeScheduled:!!account.nextCharge};
 t.diagnostic(JSON.stringify(state));
 assert.deepEqual(state,{provider:true,account:true,retry:true,nextChargeScheduled:false});
});

async function portfolios(t,market={}) {
 const f=await fixture(t);
 const ctx={...f.context(NOW),user:{id:USER,kind:'user'},providers:{market},requireFeature:async()=>{}};
 let n=0;
 const execute=(command,store=f.store)=>handlePortfolio({...ctx,store,now:NOW+ ++n},'product-portfolio',{command,requestId:'portfolio-offline-'+n});
 const create=store=>execute({type:'portfolio_create',name:'Main '+n,displayCurrency:'USD'},store);
 return {store:f.store,create,execute};
}
const manual={id:'manual:EXAMPLE',symbol:'EXAMPLE',name:'Example',venue:'MANUAL',currency:'USD',assetType:'manual'};
for(const before of [false,true])test('Split • '+ (before?'do not multiply a pre-split price by post-split quantity':'control • fresh post-split valuation'),async t=>{
 const {create,execute,store}=await portfolios(t);
 const portfolioId=(await create()).portfolio.id;
 await execute({type:'opening_position',portfolioId,instrument:manual,quantity:'10',unitCost:'100',purchaseDate:'2026-11-10'});
 const mark=(price,day)=>execute({type:'valuation_set',portfolioId,instrumentId:manual.id,price,currency:'USD',asOf:'2026-11-'+day+'T10:00:00Z'});
 if(before)assert.equal((await mark('100','12')).summary.totalValue,'1000');
 const split=await execute({type:'transaction_add',kind:'split',portfolioId,instrumentId:manual.id,ratio:'2',date:'2026-11-16'});
 const {summary:s}=before?split:await mark('50','17');
 const persisted=(await store.get('portfolios',USER+':'+portfolioId)).value;
 t.diagnostic(JSON.stringify({total:s.totalValue,unrealized:s.displayUnrealizedPnl,status:s.valuationStatus,history:persisted.history.map(i=>i.totalValue)}));
 assert.equal(s.holdings[0].quantity,'20');
 if(!before||s.valuationStatus==='complete')assert.equal(s.totalValue,'1000');
 assert.equal(persisted.history.some(i=>i.totalValue==='2000'),false);
});

for(const race of [false,true])test('Portfolio count • '+(race?'stale count during two parallel creates must still cap at 20':'control • serial creation capped at 20'),async t=>{
 const {create,store}=await portfolios(t);
 for(let i=1;i<=19;i++)await create();
 const gate=Promise.withResolvers(), start=Promise.withResolvers();
 const slow={...store,list:async(...args)=>{
   const rows=await store.list(...args);
   if(args[0]==='portfolios') {start.resolve();await gate.promise;}
   return rows;
 }};
 if(!race)await create();
 const attempt=create(race?slow:store).then(()=> 'accepted',e=>e.code);
 if(race){await start.promise;await create();gate.resolve();}
 const result=await attempt;
 const count=(await store.list('portfolios',{ownerId:USER,limit:100})).length;
 t.diagnostic(JSON.stringify({result,count}));
 assert.equal(count,20);assert.equal(result,'PORTFOLIO_LIMIT');
});

for(const mismatch of [false,true])test('Portfolio identity • '+(mismatch?'do not value an MSFT holding with an AAPL price':'control • matching stock and feed'),async t=>{
 const {create,execute}=await portfolios(t,{quote:async item=>{
  const {symbol,venue,currency,id}=resolveInstrument(item.id);
  return {quote:{instrumentId:id,symbol,venue,currency,price:'100',asOf:new Date(NOW).toISOString(),freshness:'current'}};
 }});
 const portfolioId=(await create()).portfolio.id;
 const stock={id:'XNAS:AAPL:USD',venue:'XNAS',currency:'USD',symbol:mismatch?'MSFT':'AAPL',name:mismatch?'Microsoft':'Apple',assetType:'stock'};
 const result=await execute({type:'opening_position',portfolioId,instrument:stock,quantity:'10',unitCost:'100',purchaseDate:'2026-11-10'}).catch(e=>{if(mismatch&&['INVALID_INSTRUMENT','INSTRUMENT_CONFLICT'].includes(e.code))return null;throw e;});
 if(!result)return;
 const h=result.summary.holdings[0];
 t.diagnostic(JSON.stringify({id:h.instrument.id,symbol:h.instrument.symbol,status:h.status,value:h.marketValue}));
 if(mismatch)assert.ok(h.instrument.symbol==='AAPL'||h.marketValue===null);
 else assert.equal(h.marketValue,'1000');
});

import {normalizeQuote,CURRENT_QUOTE_MAX_AGE_MS} from '../netlify/product/providers-data.mjs';
for (const slow of [false,true]) test('Portfolio freshness • '+(slow?'an expired first quote is no longer current when the batch finishes':'control • two fresh quotes'),async t=>{
 const {create,execute,store}=await portfolios(t);
 const portfolioId=(await create()).portfolio.id;
 for(const symbol of ['AAPL','MSFT'])await execute({type:'opening_position',portfolioId,instrument:{symbol,id:'XNAS:'+symbol+':USD',venue:'XNAS',currency:'USD',name:symbol,assetType:'stock'},quantity:'1',unitCost:'100',purchaseDate:'2026-11-10'});
 const start=NOW+1000;
 let clock=start;
 const market={quote:async item=>{
   if(item.symbol==='MSFT') {await Promise.resolve();clock+=slow?3000:0;}
   const stamp=item.symbol==='AAPL'?start-14000:clock;
   return {quote:normalizeQuote({symbol:item.symbol,mic_code:'XNAS',close:'100',currency:'USD',is_market_open:true,timestamp:stamp/1000},resolveInstrument(item.id),{now:clock,rights:{delayMinutes:0}})};
 }};
 const ctx={store,user:{id:USER,kind:'user'},clock:()=>clock,now:start,providers:{market},requireFeature:async()=>{}};
 const {summary:s}=await handlePortfolio(ctx,'product-portfolio',null,{portfolioId});
 const apple=s.holdings.find(h=>h.instrument.symbol==='AAPL');
 const ageMs=clock-Date.parse(apple.asOf);
 t.diagnostic(JSON.stringify({state:apple.status,ageMs,currentLimitMs:CURRENT_QUOTE_MAX_AGE_MS}));
 if(!slow)assert.equal(apple.status,'current');
 else assert.notEqual(apple.status,'current');
});

test('Deletion review counts connected broker accounts across pages, excluding binding and disconnected records',async t=>{
 const f=await fixture(t),ctx=f.context(NOW);
 const add=(key,value)=>({key,value,ns:'broker_connections',ownerId:USER,expectedVersion:null});
 for(let offset=0;offset<105;offset+=15){
  const rows=[];
  for(let i=offset;i<offset+15;i++){
   const id='connection-'+i;
   rows.push(add('binding:paper:account-'+i,{ownerId:USER,connectionId:id,mode:'paper'}));
   rows.push(add(USER+':'+id,{id,status:i===0?'disconnected':'connected',...(i===1?{disconnectedAt:NOW-1}:{})}));
  }
  assert.equal((await f.store.transact(rows)).status,'applied');
 }
 const request={requestId:'deletion-count-connections'};
 const result=await handleAccount(ctx,'product-deletion-request',request);
 assert.equal(result.brokerConnectionsToReview,103);
 assert.deepEqual(await handleAccount(ctx,'product-deletion-request',request),{...result,duplicate:true});
});

for(const cause of ['disabled','expired','updated'])test('Portfolio save checks account changes during quote lookup • '+cause,async t=>{
 const {requireEntitlement}=await import('../netlify/product/entitlements.mjs');
 const f=await fixture(t),{store}=f,ownerId=USER;
 const account=(await store.get('accounts',USER)).value;
 let time=NOW,calls=0;
 const stock={id:'XNAS:AAPL:USD',symbol:'AAPL',name:'Apple',venue:'XNAS',currency:'USD',assetType:'stock'};
 const ctx={...f.context(time),account,user:{id:USER,kind:'user'},clock:()=>time,
   requireFeature:(feature,value=account)=>requireEntitlement(value,feature,time),
   providers:{market:{quote:async()=>{
    if(!calls++){
     if(cause==='expired')time=END;
     else {
      const current=await store.get('accounts',USER);
      await store.transact([{ns:'accounts',ownerId,key:USER,expectedVersion:current.version,
       value:{...current.value,disabled:cause==='disabled',locale:'nb'}}]);
     }
    }
    return {};
   }}}
 };
 const run=(requestId,command)=>handlePortfolio(ctx,'product-portfolio',{requestId,command});
 const {portfolio:{id:portfolioId}}=await run('create-guarded-position',{type:'portfolio_create',name:'Main'});
 const pending=run('save-guarded-position',{type:'opening_position',portfolioId,instrument:stock,quantity:'1',unitCost:'120'});
 if(cause==='updated')assert.equal((await pending).portfolio.transactions.length,1);
 else await assert.rejects(pending,{code:'UPGRADE_REQUIRED'});
 const saved=await store.get('portfolios',USER+':'+portfolioId);
 assert.equal(saved.value.transactions.length,cause==='updated'?1:0);
 assert.equal((await store.get('accounts',USER)).value.locale,cause==='expired'?undefined:'nb');
 assert.equal((await store.list('receipts',{ownerId})).length,cause==='updated'?2:1);
});

for(const single of [true,false])test('Expired market access does not deliver a fresh provider price, single='+single,async t=>{
 const {requireEntitlement}=await import('../netlify/product/entitlements.mjs');
 const f=await fixture(t),{store}=f;
 const account=(await store.get('accounts',USER)).value;
 let time=END-1000;
 const instrument={id:'XNAS:AAPL:USD',symbol:'AAPL',name:'Apple',venue:'XNAS',currency:'USD',assetType:'stock'};
 const ctx={...f.context(time),account,user:{id:USER,kind:'user'},clock:()=>time,
   requireFeature:(feature,value=account)=>requireEntitlement(value,feature,time)};
 const run=(requestId,command)=>handlePortfolio(ctx,'product-portfolio',{requestId,command});
 const {portfolio:{id:portfolioId}}=await run('create-private-position',{type:'portfolio_create',name:'Main'});
 await run('save-private-position',{type:'opening_position',portfolioId,instrument,quantity:'1',unitCost:'120'});
 ctx.providers={market:{quote:async()=>{
   time=END;
   return {quote:{instrumentId:instrument.id,currency:'USD',price:'123',freshness:'current',asOf:new Date(time).toISOString()}};
 }}};
 const result=await handlePortfolio(ctx,'product-portfolio',null,single?{portfolioId}:{});
 const summary=single?result.summary:result.portfolios[0];
 assert.equal(time,END);
 assert.equal(summary.holdings[0].quantity,'1');
 assert.equal(summary.totalValue,null);
 assert.equal(summary.holdings[0].marketPrice,null);
});
