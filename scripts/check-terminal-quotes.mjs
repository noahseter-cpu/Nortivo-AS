// End-to-end diagnostic for a running --tencent loopback preview.
// Report observed ages and gaps only. Credentials and quote prices stay in memory.
import {once} from 'node:events';
import WebSocket from 'ws';
import {instrument} from '../netlify/product/providers-data.mjs';
import {TERMINAL_PATH} from '../netlify/product/api-contract.mjs';

const [port='4872',selected='XNAS:AAPL:USD',duration='50']=process.argv.slice(2);
if(!/^\d{1,5}$/.test(port)||Number(port)<1024||Number(port)>65535||
    !Number.isInteger(Number(duration))||Number(duration)<5||Number(duration)>180)
  throw Error('Expected port, US instrument ID and 5–180 seconds');
const origin='http://127.0.0.1:'+port;
const id=instrument(selected).id;

async function monitor(){
  const page=await fetch(origin+'/en/terminal/',{redirect:'error',signal:AbortSignal.timeout(5000)});
  await page.body?.cancel();
  const cookie=page.headers.get('set-cookie')?.split(';')[0];
  if(!cookie?.startsWith('nortivo_quotes_'+port+'='))throw Error();
  const headers={origin,cookie,'content-type':'application/json'};
  async function api(action,body){
    const response=await fetch(origin+TERMINAL_PATH+'?action='+action,{
      headers,method:body?'POST':'GET',body:body&&JSON.stringify(body),signal:AbortSignal.timeout(5000),redirect:'error'});
    if(!response.ok)throw Error();
    return response.json();
  }
  headers['x-csrf-token']=(await api('product')).csrfToken;
  const ws=new WebSocket(origin.replace('http:','ws:')+'/v1/quotes',{origin,handshakeTimeout:5000});
  let renewal,stop,done=false,ready=0,beats=0,lastSignal=0,worstGap=0,issues=0;
  const rows=new Map(),ages=[],intervals=[],unavailable=new Set();
  let started,firstSelectedMs=null;
  try{
    await once(ws,'open');
    started=Date.now();
    await new Promise((resolve,reject)=>{
      async function authorize(){
        try{
          const {ticket,renewAfterMs}=await api('product-stream-ticket',{instrumentId:id,watch:true});
          if(done)return;
          ws.send(JSON.stringify({type:'authorize',ticket}));
          renewal=setTimeout(authorize,renewAfterMs);
        }catch{reject();}
      }
      ws.on('close',()=>reject());
      ws.on('error',()=>reject());
      ws.on('message',raw=>{
        try{
          const {type,quote:q,instrumentId}=JSON.parse(raw);
          const now=Date.now();
          if(lastSignal)worstGap=Math.max(worstGap,now-lastSignal);
          lastSignal=now;
          if(type==='ready')ready++;
          if(type==='heartbeat')beats++;
          if(type==='status'){issues++;unavailable.add(instrumentId);}
          if(type!=='quote')return;
          const at=Date.parse(q.asOf),last=rows.get(q.instrumentId);
          if(q.source!=='Tencent'||q.executionEligible!==false||!Number.isFinite(at)||at<last?.at)throw Error();
          unavailable.delete(q.instrumentId);
          if(q.instrumentId===id && firstSelectedMs===null)firstSelectedMs=now-started;
          if(last?.at===at)return;
          if(q.marketOpen&&q.instrumentId===id){
            ages.push(now-at);
            if(last?.open)intervals.push(now-last.seen);
          }
          rows.set(q.instrumentId,{at,seen:now,open:q.marketOpen,freshness:q.freshness,count:(last?.count||0)+1});
        }catch{reject();}
      });
      stop=setTimeout(resolve,Number(duration)*1000);
      void authorize();
    });
    const last=rows.get(id),percentile=(list,q)=>list.sort((a,b)=>a-b)[Math.ceil(list.length*q)-1]??null;
    const maxSilenceMs=Math.max(worstGap,Date.now()-lastSignal);
    console.log(JSON.stringify({selected:id,durationSeconds:Number(duration),symbolsReceived:rows.size,
      selectedObservations:last?.count||0,latestObservation:last?new Date(last.at).toISOString():null,
      freshness:last?.freshness??'unavailable',firstSelectedMs,readyFrames:ready,heartbeats:beats,maxSilenceMs,statusFrames:issues,
      unresolvedSymbols:unavailable.size,selectedUnavailable:unavailable.has(id),
      openSession:{samples:ages.length,medianAgeMs:percentile(ages,.5),p95AgeMs:percentile(ages,.95),
        medianIntervalMs:percentile(intervals,.5),p95IntervalMs:percentile(intervals,.95)}},null,2));
    if(!last||unavailable.has(id)||!ready||maxSilenceMs>16000||Number(duration)>=50&&ready<2)process.exitCode=1;
  }finally{done=true;clearTimeout(renewal);clearTimeout(stop);ws.terminate();}
}
monitor().catch(()=>{
  console.error('Quote check failed. Verify the loopback --tencent preview, symbol and local connectivity.');
  process.exitCode=1;
});
