import {isLocalRuntime} from '../terminal/security.mjs';
import {usMarketSession} from '../research/us-market-session.mjs';
import {change,dataProviderFor} from './providers-core.mjs';
import {SCENARIO_METHOD,forecastPrice} from './stock-scenarios.mjs';

const day=86400000, step=300000, limit=128;
const round=value=>Number(value.toFixed(6));
const scoring=h=>h==='close'?'close':h.endsWith('d')?'sessions':'next-bar';

// Fit y = weight * x in percentage points. An unchanged price is the anchor.
// A half-point regularizer and limited influence for large moves reduce the
// effect of a single outlier. Never reverse or amplify the scenario median.
export function forecastWeight(samples){
  let xy=0,xx=.5**2;
  for(const {raw,actual,importance} of samples.slice(-limit)){
    if(![raw,actual,importance].every(Number.isFinite)||importance<=0||importance>1)
      throw Error('Invalid completed forecast');
    const scale=Math.max(1,Math.abs(raw)/5,Math.abs(actual)/5);
    const w=importance/(scale*scale);
    xy+=w*raw*actual;
    xx+=w*raw*raw;
  }
  return Math.max(0,Math.min(1,xy/xx));
}

function scheduledClose(start,sessions){
  let t=Math.floor(start/day)*day+16*3600000;
  for(let i=0;i<60;i++){
    t+=day;
    const session=usMarketSession(t);
    if(!session.open&&!session.nextOpen)return null;
    if(session.open&&--sessions===0)return Date.parse(session.closesAt);
  }
  return null;
}

// The time index contains only confirmed historical closes. Rebuild both
// marks from the same snapshot so split adjustments do not become returns.
// Store ratios and forecast errors, never the OHLCV history or a user's ticket.
function settle(series,closes,bar,intraday){
  const cutoff=bar-(intraday?7:60)*day;
  let added=0;
  const pending=[];
  for(const p of series.pending){
    if(p.bar<cutoff)continue;
    const base=closes.get(p.bar),exit=closes.get(p.target);
    if(p.target>bar||!(base>0&&exit>0)){
      pending.push(p);
      continue;
    }
    const actual=100*(exit/(base*p.entryRatio)-1);
    if(!Number.isFinite(actual))continue;
    series.samples.push({bar:p.bar,target:p.target,actual,raw:p.raw,adaptive:p.adaptive,importance:p.importance});
    added++;
  }
  series.pending=pending;
  series.samples.sort((x,y)=>x.target-y.target);
  series.samples=series.samples.slice(-limit);
  return added;
}

function importance(series,bar,horizon,closes){
  if(!series.lastBar||horizon==='close')return 1;
  const periods=parseInt(horizon,10);
  if(horizon.endsWith('m'))return Math.min(1,(bar-series.lastBar)/(periods*60000));
  const elapsed=[...closes.keys()].filter(t=>t>series.lastBar&&t<=bar).length;
  return Math.min(1,elapsed/periods);
}

function errors(samples){
  const error=key=>samples.length?round(samples.reduce((sum,x)=>
    sum+Math.abs((key?x[key]:0)-x.actual),0)/samples.length):null;
  return {rawErrorPct:error('raw'),adaptiveErrorPct:error('adaptive'),flatErrorPct:error(null)};
}

// Caution only. settle() sorts samples by target. Walk backwards so the most
// recent completed window wins each overlap. Score the estimate issued then,
// never a new estimate fitted to the same outcomes.
function recentCheck(samples){
  const recent=[];
  let boundary=Infinity;
  for(let i=samples.length-1;i>=0&&recent.length<12;i--){
    const x=samples[i];
    if(!Number.isFinite(x.bar)||!Number.isFinite(x.target)||x.target<=x.bar||
        x.target>boundary||!Number.isFinite(x.adaptive))continue;
    recent.push(x);
    boundary=x.bar;
  }
  const e=errors(recent);
  const lagging=recent.length>=6&&e.adaptiveErrorPct>Math.max(e.rawErrorPct,e.flatErrorPct)+1e-9;
  return {windows:recent.length,...e,lagging};
}

function advance(previous,a,closes,now){
  const {horizon,scenarios:s}=a.advisor;
  const bar=Date.parse(a.barAsOf),intraday=a.analysis==='intraday';
  if(!Number.isFinite(bar)||bar>now||!(closes.get(bar)>0))throw Error('Missing base close');
  const state=previous?structuredClone(previous):{version:1,groups:{}};
  if(state.version!==1||state.asOf>now||state.bar>bar)throw Error('Out-of-order check');
  let newlySettled=0;
  for(const [id,series] of Object.entries(state.groups)){
    const n=settle(series,closes,bar,intraday);
    if(id===horizon)newlySettled=n;
  }
  state.asOf=now;
  state.bar=bar;
  if(!s)return {state,summary:null};
  const series=state.groups[horizon]??={pending:[],samples:[]};
  const {samples,pending}=series;
  const raw=100*(s.endpoint.p50/a.price-1);
  const weight=forecastWeight(samples);
  const target=intraday?Math.ceil(Date.parse(s.endpoint.endAt)/step)*step:
    scheduledClose(bar,parseInt(horizon,10));
  // Freeze the first forecast per completed origin bar. For "to close",
  // repeated observations share the same closing print and get one label.
  let proposal;
  if(target>now&&bar>(series.lastBar??0)&&target!==series.lastTarget){
    proposal={bar,target,entryRatio:a.price/closes.get(bar),raw,adaptive:weight*raw,
      importance:importance(series,bar,horizon,closes)};
  }
  return {state,proposal,summary:{
    status:samples.length?'active':'collecting',settled:samples.length,newlySettled,
    pending:Math.min(160,pending.length+Number(!!proposal)),
    scoring:scoring(horizon),weight:round(weight),estimatePrice:forecastPrice(a.price*(1+weight*raw/100)),
    ...errors(samples),recentCheck:recentCheck(samples)
  }};
}

function appendForecast(series,proposal){
  if(series.pending.length>=160)series.pending.shift();
  series.pending.push(proposal);
  series.lastBar=proposal.bar;
  series.lastTarget=proposal.target;
}

// First settle previously issued predictions. Keep the new one only in
// memory until delivery, so a lost acknowledgement, blocked response or
// abandoned calculation cannot occupy a slot or influence the next score.
export async function trackForecast(ctx,a,getCloses,now,owner,deferIssue){
  if(a.advisor.demo||ctx.env.PRODUCT_STREAM_FIXTURE==='true')return {status:'demo'};
  if(!isLocalRuntime(ctx.env)||ctx.legacyStore?.kind!=='local-sqlite'||!ctx.store||
      ctx.legacyStore.product!==ctx.store||ctx.user?.kind!=='user'||ctx.account?.disabled||
      ctx.account?.deletionRequest||ctx.entitlements?.tier!=='pro')return null;
  const id=ctx.user.id;
  // Keep the old records intact. Their forecasts used another sampling law
  // and cannot estimate the error or weight of the current method.
  const key=['stock-learning',SCENARIO_METHOD,id,owner?'iex':dataProviderFor(ctx.env,'market'),a.instrumentId,a.analysis].join(':');
  try{
    const closes=getCloses();
    for(let retry=0;retry<5;retry++){
      const row=await ctx.store.get('jobs',key);
      if(row&&row.ownerId!==id)return {status:'unavailable'};
      const {state,summary,proposal}=advance(row?.value,a,closes,now);
      if(!row&&!summary)return null;
      const series=state.groups[a.advisor.horizon];
      if(proposal&&!deferIssue)appendForecast(series,proposal);
      const commit=await ctx.store.transact([change('jobs',key,id,row,state)]);
      if(commit.status!=='applied')continue;
      if(proposal&&deferIssue){
        // Never overwrite a newer check or a competing origin. The staged
        // record is now one revision newer, even for the first insert.
        const staged={version:(row?.version??0)+1};
        deferIssue((isCurrent,receipt)=>{
          appendForecast(series,proposal);
          const write=change('jobs',key,id,staged,state);
          // An AI response may claim this forecast only if both records commit.
          return ctx.store.transactIfCurrent(receipt?[write,receipt]:[write],isCurrent).status;
        });
      }
      return summary;
    }
  }catch{
    // Optional history must never replace a failed read with invented data.
  }
  return {status:'unavailable'};
}
