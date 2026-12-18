import { randomUUID } from 'node:crypto';
import { fail, commandDigest } from '../terminal/security.mjs';
import { billingAt, deriveEntitlements } from './entitlements.mjs';
import { change, recordPages, requestId } from './providers-core.mjs';
import { readCryptoCandles,requireCurrentCryptoHistory } from './crypto-data.mjs';
import { STRATEGIES, WARMUP, advancePaper, compareCrypto, evaluateSpot, initialLedger, paperConfig, results, screened, validateSeries } from './crypto-engine.mjs';

const prefix='crypto-paper:';
// Check the same account revision under the transaction lock as the job.
// Preserve the exact row as the fallback for older versioned store adapters.
const accountGuard=(owner,row)=>({
  ...change('accounts',owner,owner,row,row.value,row.expiresAt),checkOnly:true
});
const iso=t=>new Date(t).toISOString();
const canRun=(account,now)=>!account?.disabled&&!account?.deletionRequest&&deriveEntitlements(account,now).tier==='pro';
// A renewal can arrive while this worker is asleep. Never backfill a gap in
// paid access. Overlapping or contiguous periods can share the same ledger.
function coverage(account,now,run){
  if(!canRun(account,now))return false;
  const {paidUntil,billingExempt}=deriveEntitlements(account,now);
  // The latest invoice can already describe a future, unpaid period.
  const billing=billingAt(account.billing,now);
  const start=billingExempt?account.access.grantedAt:Number(billing.paidFrom??billing.currentPeriodStart??0);
  if(!Number.isSafeInteger(start)||start<0||start>now)return false;
  if(!billingExempt&&!Number.isSafeInteger(paidUntil))return false;
  if(run){
    const through=Math.max(run.startedAt,run.lastClose,run.coveredUntil??0);
    if(start>through||(!start&&run.coveredUntil&&now>=run.coveredUntil))return false;
  }
  return {coveredUntil:paidUntil};
}
const view=run=>run?{
  id:run.id,pair:run.pair,interval:run.interval,strategy:run.strategy,config:run.config,
  source:run.source,status:run.status,startedAt:iso(run.startedAt),asOf:iso(run.lastClose),
  updatedAt:iso(run.updatedAt),nextCheck:run.status==='running'?iso(run.lastClose+run.intervalMs):null,
  stats:results(run.ledger,run.config),fills:run.ledger.fills,lastSignal:run.lastSignal,
}:null;
const response=row=>({mode:'paper',executionEligible:false,run:view(row?.value)});
const conflict=()=>fail('PAPER_CONFLICT','Refresh before changing this simulation.',409);

// A separate namespace key, worker and ledger. The only network operation is
// a public candle read. No trading credentials or execution functions are used.
export async function cryptoAction(ctx,body){
  const {store,now}=ctx,owner=ctx.user.id,key=prefix+owner;
  if(ctx.method==='GET'){
    const row=await store.get('jobs',key);
    if(row&&row.ownerId!==owner)conflict();
    return response(row);
  }
  if(!['start','backtest','stop'].includes(body?.operation))
    fail('INVALID_SIMULATION','Choose a paper operation.',400);
  const action=body.operation;
  const allowed=['operation','requestId',...(action!=='stop'?['pair','interval','config']:[]),
    ...(action!=='backtest'?['runId']:[]),...(action==='start'?['strategy','paperOnly']:[])];
  if(Object.keys(body).some(key=>!allowed.includes(key)))fail('INVALID_SIMULATION','Unsupported simulation parameters.',400);
  if(action!=='stop'){
    await ctx.requireFeature('backtest.run');
    if(!canRun(ctx.account,now))fail('UPGRADE_REQUIRED','Crypto simulations require Terminal Pro.',403);
  }
  await ctx.rate('crypto-paper',owner,20,60000);
  if(action==='backtest'){
    const config=paperConfig(body.config);
    const data=await readCryptoCandles(ctx,body);
    const account=await store.get('accounts',owner),checkedAt=ctx.clock();
    if(account?.ownerId!==owner||!coverage(account.value,checkedAt))fail('UPGRADE_REQUIRED','Check your subscription.',403);
    const result=compareCrypto(data,config,checkedAt);
    requireCurrentCryptoHistory(ctx,data,ctx.clock());
    return result;
  }
  const token=requestId(body.requestId), receiptKey=key+':'+token;
  const digest=commandDigest(body);
  const row=await store.get('jobs',key);
  if(row&&row.ownerId!==owner)conflict();
  // The receipt and job commit together. A concurrent retry may have read the
  // previous job before the winner committed, or lost the write race itself.
  async function replay(receipt){
    if(!receipt||receipt.ownerId!==owner||receipt.value.digest!==digest)conflict();
    const current=await store.get('jobs',key);
    if(!current||current.ownerId!==owner)conflict();
    return response(current);
  }
  const receipt=await store.get('receipts',receiptKey);
  if(receipt)return replay(receipt);
  if((body.runId??null)!==(row?.value.id??null))conflict();
  let next,guard;
  if(action==='stop'){
    if(!row)conflict();
    next={...row.value,status:'stopped',updatedAt:now};
  }else{
    if(row?.value.status==='running')conflict();
    if(!STRATEGIES.includes(body.strategy)||body.paperOnly!==true)
      fail('INVALID_SIMULATION','Select a strategy and confirm paper simulation.',400);
    const config=paperConfig(body.config);
    const data=await readCryptoCandles(ctx,body);
    const account=await store.get('accounts',owner);
    const startedAt=ctx.clock();
    requireCurrentCryptoHistory(ctx,data,startedAt);
    validateSeries(data,startedAt);
    const access=account?.ownerId===owner&&coverage(account.value,startedAt);
    if(!access)fail('UPGRADE_REQUIRED','Check your subscription.',403);
    guard=accountGuard(owner,account);
    next={id:randomUUID(),pair:data.pair,interval:data.interval,intervalMs:data.intervalMs,
      strategy:body.strategy,source:data.source,config,ledger:initialLedger(config),
      ...access,startedAt,status:'running',updatedAt:startedAt,lastClose:Date.parse(data.asOf),
      lastSignal:screened(evaluateSpot(data.bars,data.bars.length-1,body.strategy),body.strategy,config)};
  }
  const write=await store.transact([
    ...(guard?[guard]:[]),
    change('jobs',key,owner,row,next),
    change('receipts',receiptKey,owner,null,{digest,at:now},now+86400000),
  ]);
  if(write.status!=='applied')return replay(await store.get('receipts',receiptKey));
  return response({value:next});
}

async function advance(ctx,row,feedBlocked){
  const {store,clock}=ctx,owner=row.ownerId,run=structuredClone(row.value);
  if(row.key!==prefix+owner||run.status!=='running'||clock()<run.lastClose+run.intervalMs)return;
  let guard;
  const eligible=async()=>{
    const account=await store.get('accounts',owner);
    const access=account?.ownerId===owner&&coverage(account.value,clock(),row.value);
    if(!access)return false;
    guard=accountGuard(owner,account);
    Object.assign(run,access);
    return true;
  };
  // Never persist speculative fills when access changes at commit. The
  // original job revision also protects a concurrent stop or replacement.
  const endAccess=()=>ctx.isActive()&&store.transact([change('jobs',row.key,owner,row,{
    ...row.value,status:'access_ended',updatedAt:clock()
  })]);
  const save=async status=>{
    if(!ctx.isActive())return;
    if(status==='access_ended')return endAccess();
    const result=await store.transact([
      guard,change('jobs',row.key,owner,row,{...run,status,updatedAt:clock()})
    ]);
    if(result.status==='conflict'&&!await eligible())return endAccess();
    // If a harmless account update won, the next tick rechecks the original cursor.
    return result;
  };
  if(!await eligible())return save('access_ended');
  if(!ctx.isActive())return;
  if(feedBlocked)return false;
  let data;
  try{data=await readCryptoCandles(ctx,run);}
  catch(error){
    if(!ctx.isActive())return;
    if(!await eligible())await save('access_ended');
    throw error;
  }
  if(!ctx.isActive())return;
  if(!await eligible())return save('access_ended');
  const checkedAt=clock();
  requireCurrentCryptoHistory(ctx,data,checkedAt);
  validateSeries(data,checkedAt);
  if(run.source!==data.source||data.intervalMs!==run.intervalMs)return save('source_changed');
  const bars=data.bars, start=bars.findIndex(b=>b.time===run.lastClose);
  // The preceding decision is already saved. The first pending candle
  // itself contributes the final observation of the next warm-up window.
  if(start<WARMUP-1)return save('history_gap');
  for(let i=start;i<bars.length;i++){
    const bar=bars[i];
    // Never assign an entry to a candle that began before the user started.
    // A revision to a historical candle cannot rewrite a recorded decision.
    // Skip the first fill on legacy runs without a saved signal.
    if(bar.time>=run.startedAt && run.lastSignal){
      advancePaper(run.ledger,run.config,run.lastSignal,bar);
    }
    run.lastClose=bar.time+run.intervalMs;
    run.lastSignal=screened(evaluateSpot(bars,i,run.strategy),run.strategy,run.config);
    if(run.ledger.halted)return save('drawdown_limit');
  }
  return save('running');
}
export async function tickCryptoPaper({store,env,fetcher=fetch,clock=Date.now,isActive=()=>true}){
  let due=0,failed=0;
  const blocked=new Set();
  for await(const page of recordPages(store,'jobs',{prefix})){
    for(const row of page){
      if(!isActive())return {due,failed};
      const r=row.value;
      if(r.status!=='running'||clock()<r.lastClose+r.intervalMs)continue;
      due++;
      const key=r.pair+'/'+r.interval;
      try{if(await advance({store,env,clock,fetcher,isActive},row,blocked.has(key))===false)failed++;}
      catch(error){
        failed++;
        if(['PROVIDER_RATE_LIMIT','PROVIDER_STALE','INTEGRATION_NOT_CONFIGURED','COMMERCIAL_PERMISSION_REQUIRED'].includes(error.code))blocked.add(key);
      }
    }
  }
  return {due,failed};
}
export function startCryptoClock(ctx,onError=()=>{}){
  let busy=false,stopped=false;
  const isActive=()=>!stopped;
  async function tick(){
    if(busy||stopped)return;
    busy=true;
    try{const {failed}=await tickCryptoPaper({...ctx,isActive});if(!stopped&&failed)onError(failed);}
    catch{if(!stopped)onError(1);}finally{busy=false;}
  }
  const timer=setInterval(tick,30000);
  void tick();
  return ()=>{stopped=true;clearInterval(timer);};
}
