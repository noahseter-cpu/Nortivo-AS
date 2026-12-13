// Private loopback chart history. Never used for advice, order routing or customer feeds.
import {setTimeout as pause} from 'node:timers/promises';
import {instrument} from '../../netlify/product/providers-data.mjs';
import {usMarketSession} from '../../netlify/research/us-market-session.mjs';

const times={
  '1min':['1m','5d',1], '5min':['5m','5d',5], '15min':['15m','1mo',15],
  '30min':['30m','1mo',30], '1h':['60m','1mo',60], '1day':['1d','1y',1440],
};
const venues={XNAS:['NMS','NGM','NCM','NAS'],XNYS:['NYQ'],ARCX:['PCX'],BATS:['BTS']};
const msDay=86400000;
const iso=ms=>new Date(ms).toISOString();
const mapped=s=>s.replace(/\.([A-Z])$/,'-$1');
const fields=['open','high','low','close','volume'];
const maxBytes=512*1024;
const dayOf=ms=>Math.floor(ms/msDay)*msDay;

// All US core hours fall on the same UTC calendar date. Consult the exchange
// calendar once per date, including on half days and across DST transitions.
function session(day){
  const open=Date.parse(usMarketSession(day+12*3600000).nextOpen);
  if(!Number.isFinite(open)||dayOf(open)!==day)return null;
  const close=Date.parse(usMarketSession(open).closesAt);
  return close>open?{open,close}:null;
}
function expectedEnd(now,width){
  for(let i=0;i<=7;i++){
    const s=session(dayOf(now)-i*msDay);
    if(!s)continue;
    if(now>=s.close)return s.close;
    if(now>=s.open+width)return s.open+Math.floor((now-s.open)/width)*width;
  }
  return null;
}

export function normalizePreviewHistory(payload,id,resolution,startedAt){
  const listing=instrument(id);
  if(!Object.hasOwn(times,resolution))throw Error('Invalid interval');
  const [interval,,minutes]=times[resolution],width=minutes*60000;
  const chart=payload?.chart;
  if(chart?.error||chart?.result?.length!==1)throw Error('Unavailable chart');
  const {meta,timestamp,indicators}=chart.result[0];
  if(!meta||meta.symbol!==mapped(listing.symbol)||meta.currency!=='USD'||
     !venues[listing.venue].includes(meta.exchangeName)||meta.exchangeTimezoneName!=='America/New_York'||
     !['EQUITY','ETF'].includes(meta.instrumentType)||
     !(meta.dataGranularity===interval||interval==='60m'&&meta.dataGranularity==='1h'))
    throw Error('Wrong chart listing or timeframe');
  const values=indicators?.quote?.[0];
  if(!Array.isArray(timestamp)||!timestamp.length||timestamp.length>2500||
    fields.some(f=>!Array.isArray(values?.[f])||values[f].length!==timestamp.length))throw Error('Invalid chart series');

  const dates=new Map(),rows=new Map();
  for(let i=0;i<timestamp.length;i++){
    const epoch=timestamp[i];
    if(!Number.isSafeInteger(epoch)||epoch<946684800||epoch>4102444800)throw Error('Invalid chart timestamp');
    const at=epoch*1000,day=dayOf(at);
    if(at>startedAt||startedAt-at>370*msDay)continue;
    if(!dates.has(day))dates.set(day,session(day));
    const s=dates.get(day);
    // Some responses append a quote at the closing bell, or at a mid-bar timestamp.
    if(!s||at<s.open||at>=s.close||(at-s.open)%width!==0)continue;
    const end=Math.min(at+width,s.close);
    if(end>startedAt)continue;
    const row=fields.map(f=>values[f][i]);
    if(row.some(v=>v===null))continue; // A missing interval stays a gap.
    const [o,h,l,c,v]=row;
    if(![o,h,l,c].every(p=>Number.isFinite(p)&&p>=1e-8&&p<1e12)||!Number.isSafeInteger(v)||v<0||
       h<Math.max(o,c)||l>Math.min(o,c))throw Error('Invalid OHLCV');
    const bar={time:iso(at),timeZone:'UTC',timeKind:'bar_open',volume:String(v)};
    if(resolution==='1day')bar.sessionDate=bar.time.slice(0,10);
    for(const f of fields.slice(0,4))bar[f]=String(Number(values[f][i].toFixed(8)));
    const old=rows.get(at);
    if(old&&fields.some(f=>bar[f]!==old.bar[f]))throw Error('Conflicting candle');
    rows.set(at,{bar,end});
  }
  const sorted=[...rows.values()].sort((a,b)=>a.end-b.end).slice(-500);
  if(sorted.length<2)throw Error('Too little history');
  const latest=sorted.at(-1).end;
  return {bars:sorted.map(row=>row.bar),barsFetchedAt:iso(startedAt),
    history:{source:'Yahoo Finance',interval:resolution,asOf:iso(latest),delayMinutes:null,
      stale:latest<expectedEnd(startedAt,width),executionEligible:false}};
}

async function readChart(response){
  if(!response.ok||!response.body||Number(response.headers.get('content-length'))>maxBytes){
    await response.body?.cancel();
    throw Error('History unavailable');
  }
  const chunks=[];
  let length=0;
  for await(const chunk of response.body){
    length+=chunk.length;
    if(length>maxBytes)throw Error('Oversized chart');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function createPreviewHistory({fetcher=fetch,clock=Date.now}={}){
  // Bounded process memory only. Concurrent views of the same listing share a request.
  const cache=new Map(),pending=new Map();
  let cooldown=0;
  const timesRequested=[];
  function reserve(){
    const at=clock();
    while(timesRequested[0]<=at-60000)timesRequested.shift();
    if(at<cooldown||timesRequested.length>=30)return false;
    timesRequested.push(at);
    return true;
  }
  async function fetchChart(url){
    // Share the one retry between all waiters. Respect a provider-wide pause
    // even if another symbol triggered it while this request was in flight.
    for(let attempt=0;attempt<2;attempt++){
      if(attempt)await pause(150);
      if(!reserve())throw Error('History cooling down');
      let res;
      try{
        res=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(2100),
          headers:{Accept:'application/json','User-Agent':'Nortivo Terminal local market preview/1.0'}});
      }catch(err){
        if(!attempt&&(err.name==='TimeoutError'||err.name==='TypeError'))continue;
        throw err;
      }
      const retry=res.headers.get('retry-after');
      if(res.status===429||res.status===403||res.status>=500&&retry){
        const wait=/^\d+$/.test(retry)?Number(retry)*1000:Date.parse(retry)-clock();
        cooldown=Math.max(cooldown,clock()+Math.max(60000,Number.isFinite(wait)?wait:0));
      }else if(!attempt&&[502,503,504].includes(res.status)){
        await res.body?.cancel();
        continue;
      }
      return readChart(res);
    }
  }
  const save=(key,row)=>{
    cache.delete(key);
    cache.set(key,row);
    if(cache.size>64)cache.delete(cache.keys().next().value);
  };
  return async function history(id,resolution){
    const {symbol}=instrument(id);
    if(!Object.hasOwn(times,resolution)||!/^[A-Z][A-Z0-9]{0,5}(?:[.-][A-Z])?$/.test(symbol))return null;
    const key=id+'/'+resolution,now=clock(),cached=cache.get(key);
    const [interval,range,minutes]=times[resolution];
    const old=cached?.data;
    function result(data,forceStale=false){
      if(!data||now-Date.parse(data.barsFetchedAt)>msDay)return null;
      const end=expectedEnd(clock(),minutes*60000);
      const stale=forceStale||!end||Date.parse(data.history.asOf)<end;
      return {...data,history:{...data.history,stale}};
    }
    if(cached?.until>now)return result(old,cached.failed);
    if(pending.has(key))return pending.get(key);
    if(now<cooldown||pending.size>=4)return result(old,true);
    const request=async()=>{
      try{
        const url='https://query1.finance.yahoo.com/v8/finance/chart/'+mapped(symbol)+'?range='+range+'&interval='+interval;
        const data=normalizePreviewHistory(await fetchChart(url),id,resolution,now);
        if(old&&data.history.asOf<old.history.asOf)throw Error('Regressed history');
        const phase=usMarketSession(now);
        const until=phase.open?Math.min(now+30000,Date.parse(phase.closesAt)):
          Math.min(now+(data.history.stale?60000:900000),Date.parse(phase.nextOpen)||now+60000);
        save(key,{data,until});
        return result(data);
      }catch{
        save(key,{data:old,until:clock()+15000,failed:true});
        return result(old,true);
      }
    };
    const inFlight=request().finally(()=>pending.delete(key));
    pending.set(key,inFlight);
    return inFlight;
  };
}
