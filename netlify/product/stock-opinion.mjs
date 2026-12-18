import {fail} from '../terminal/security.mjs';
import {rightsFor,providerEvidenceScope} from './providers-core.mjs';

const day=86400000;
const sentiment=new Set(['EXTREMELY_BEARISH','BEARISH','NEUTRAL','BULLISH','EXTREMELY_BULLISH']);
const volume=new Set(['EXTREMELY_LOW','LOW','NORMAL','HIGH','EXTREMELY_HIGH']);
const feeds={
  crowd:{provider:'stocktwits',maxAge:180000},
  analysts:{provider:'finnhub',maxAge:3600000}
};
const absent=(key,status)=>({source:feeds[key].provider,status,asOf:null});
const allowed=(key,env,ai=false)=>{
  const grant=rightsFor(env,key,feeds[key].provider);
  return grant.nonDisplay&&(!ai||grant.ai);
};
function ratingCurrent(period,now){
  if(typeof period!=='string'||!/^\d{4}-\d\d-\d\d$/.test(period))return false;
  const at=Date.parse(period);
  return at<=now&&now-at<65*day&&new Date(at).toISOString().slice(0,10)===period;
}
function normalizeRatings(payload,symbol,now){
  const known=new Map(),ambiguous=new Set();
  if(!Array.isArray(payload))fail('PROVIDER_INVALID_DATA','The recommendation history is invalid.',502);
  for(const r of payload.slice(0,48)){
    if(r?.symbol!==symbol||!ratingCurrent(r.period,now))continue;
    const counts=[r.strongBuy,r.buy,r.hold,r.sell,r.strongSell];
    if(!counts.every(n=>Number.isSafeInteger(n)&&n>=0&&n<500))continue;
    const total=counts.reduce((a,b)=>a+b,0);
    if(!total)continue;
    if(known.has(r.period))ambiguous.add(r.period);
    known.set(r.period,{period:r.period,positive:r.strongBuy+r.buy,neutral:r.hold,negative:r.sell+r.strongSell,total});
  }
  const recent=[...known.keys()].filter(p=>!ambiguous.has(p)).sort().reverse();
  return recent.length?{...known.get(recent[0]),previous:known.get(recent[1])??null}:null;
}
function normalizeCrowd(payload,symbol){
  const data=payload?.data;
  if(!data||[payload.symbol,data.symbol].some(x=>x!=null&&x!==symbol))
    fail('PROVIDER_INVALID_DATA','The sentiment response does not match the listing.',502);
  function reading(period){
    const mood=data.sentiment?.[period]?.labelNormalized;
    const activity=data.messageVolume?.[period]?.labelNormalized;
    if(!sentiment.has(mood)||!volume.has(activity))return null;
    return {mood,activity};
  }
  const short=reading('15m'),long=reading('24h');
  return short||long?{short,long}:null;
}

// Only aggregate fields from fixed provider endpoints. Never pass user posts,
// account handles, raw provider payloads or credentials to the client or model.
export function opinionProviders(transport,env){
  async function read(key,symbol,url,headers,normalize,ttl){
    if(!allowed(key,env))fail('NON_DISPLAY_PERMISSION_REQUIRED','Research permission is required.',503);
    if(!/^[A-Z][A-Z0-9.-]{0,14}$/.test(symbol))fail('INVALID_SYMBOL','Check the US listing.',400);
    const provider=feeds[key].provider;
    const scope=providerEvidenceScope(env,provider,key);
    const reading=await transport.request({provider,capability:key,rights:rightsFor(env,key,provider),
      url,headers,ttl,maxBytes:120000,normalize:(data,now)=>({symbol,source:provider,asOf:new Date(now).toISOString(),
        values:normalize(data,symbol,now)})});
    if(!allowed(key,env)||!scope||scope!==providerEvidenceScope(env,provider,key))
      fail('COMMERCIAL_PERMISSION_REQUIRED','Research permissions changed. Request a new reading.',503);
    return reading;
  }
  return {
    async analysts({symbol}){
      if(!env.FINNHUB_API_KEY)fail('INTEGRATION_NOT_CONFIGURED','Analyst ratings are not configured.',503);
      return read('analysts',symbol,'https://finnhub.io/api/v1/stock/recommendation?symbol='+encodeURIComponent(symbol),
        {'X-Finnhub-Token':env.FINNHUB_API_KEY},normalizeRatings,1800);
    },
    async crowd({symbol}){
      const user=env.STOCKTWITS_USERNAME,pass=env.STOCKTWITS_PASSWORD;
      if(!user||!pass||user.includes(':'))fail('INTEGRATION_NOT_CONFIGURED','Social sentiment is not configured.',503);
      return read('crowd',symbol,'https://api-gw-prd.stocktwits.com/api-middleware/external/sentiment/v2/'+encodeURIComponent(symbol)+'/detail',
        {Authorization:'Basic '+Buffer.from(user+':'+pass).toString('base64')},normalizeCrowd,90);
    }
  };
}
export function filterOpinions(opinions,env,now,ai=false,demo=false){
  const result={};
  for(const [key,config] of Object.entries(feeds)){
    const row=opinions?.[key];
    const age=now-Date.parse(row?.asOf);
    if(demo||!allowed(key,env,ai))result[key]=absent(key,demo?'demo':'restricted');
    else if(row?.status!=='checked')result[key]=absent(key,row?.status??'unavailable');
    else if(!(age>=0&&age<=config.maxAge)||row.source!==config.provider)result[key]=absent(key,'stale');
    // A short-lived cached response can contain monthly figures whose
    // coverage window ends before the response itself expires.
    else if(key==='analysts'&&!ratingCurrent(row.values?.period,now))result[key]=absent(key,'stale');
    else if(key==='analysts'&&row.values.previous&&!ratingCurrent(row.values.previous.period,now))
      result[key]={...row,values:{...row.values,previous:null}};
    else result[key]=row;
  }
  return result;
}
export async function opinionSnapshot(ctx,symbol,providers){
  const result={};
  // A fast response can outlive its original permissions while another
  // channel is pending. Keep the digests in memory only for this comparison.
  const scope=key=>providerEvidenceScope(ctx.env,feeds[key].provider,key);
  const before=new Map(Object.keys(feeds).map(key=>[key,scope(key)]));
  await Promise.all(Object.keys(feeds).map(async key=>{
    try{
      if(!allowed(key,ctx.env)){result[key]=absent(key,'restricted');return;}
      await ctx.requireFeature('news.read');
      const row=await providers[key]({symbol});
      if(row?.symbol!==symbol||row.source!==feeds[key].provider||!row.values)result[key]=absent(key,'unavailable');
      else result[key]={source:row.source,asOf:row.asOf,status:'checked',values:row.values};
    }catch(e){
      result[key]=absent(key,e.code==='PROVIDER_RATE_LIMIT'?'rate_limited':e.code==='INTEGRATION_NOT_CONFIGURED'?'disabled':'unavailable');
    }
  }));
  for(const [key,identity] of before)
    if(result[key].status==='checked'&&identity!==scope(key))result[key]=absent(key,'restricted');
  return filterOpinions(result,ctx.env,ctx.clock?.()??ctx.now);
}
