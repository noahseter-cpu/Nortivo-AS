// Private research CLI. No exchange accounts, provider keys, fee-tier lookup or orders.
// Each page has at most 300 inclusive boundaries. A missing hour aborts the study.
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {CRYPTO_PAIRS,normalizeCryptoCandles} from '../netlify/product/crypto-data.mjs';
import {WARMUP,compareCrypto} from '../netlify/product/crypto-engine.mjs';

const hour=3600000, sample=90*24+WARMUP;
const iso=t=>new Date(t).toISOString();

export async function studyHourly({now=Date.now(),fetcher=fetch,pause=delay}={}){
  const end=Math.floor(now/hour)*hour;
  const runs=[];
  let requested=false;
  for(const pair of CRYPTO_PAIRS){
    let cutoff=end;
    const history=[];
    while(history.length<sample){
      const url=new URL('https://api.exchange.coinbase.com/products/'+pair+'/candles');
      url.searchParams.set('granularity','3600');
      url.searchParams.set('start',iso(cutoff-299*hour));
      url.searchParams.set('end',iso(cutoff));
      if(requested)await pause(1000);
      requested=true;
      const response=await fetcher(url,{signal:AbortSignal.timeout(12000),redirect:'error'});
      if(!response.ok)throw new Error(pair+' '+iso(cutoff)+' HTTP '+response.status+'. Study stopped.');
      const page=normalizeCryptoCandles(await response.json(),hour,cutoff);
      history.unshift(...page);
      cutoff=page[0].time;
    }
    const bars=history.slice(-sample);
    const result=compareCrypto({pair,interval:'1h',intervalMs:hour,bars,source:'Coinbase Exchange'}, {}, end);
    const {comparisons,...window}=result;
    // No provider candles, current quotes or individual fills in the report.
    runs.push({...window,comparisons:comparisons.map(({strategy,unscreened,net,holdout,stressed,warnings})=>
      ({strategy,unscreened,net,holdout,stressed,warnings}))});
  }
  return runs;
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  console.log(JSON.stringify(await studyHourly(),null,2));
}
