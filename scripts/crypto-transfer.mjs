// Fixed panel for the second transfer study. No credentials or private account.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { normalizeCryptoCandles } from '../netlify/product/crypto-data.mjs';

const root=new URL('../.local/engine/transfer/',import.meta.url);
const symbols=['ADA-USD','DOGE-USD','DOT-USD','XLM-USD'];
const day=86400000, end=Date.parse('2026-12-12'), page=275, pages=7;
const urlFor=(symbol,index)=>new URL(symbol+'-'+index+'.json',root);
function parse(raw,until){
  if(until>Date.now())throw Error('Future observations unavailable');
  const bars=normalizeCryptoCandles(JSON.parse(raw),day,until).slice(-page);
  if(bars.length!==page||bars[0].time!==until-page*day)throw Error('Incomplete market history');
  return bars;
}
export function loadTransfer(){
  const series={};
  for(const symbol of symbols){
    series[symbol]=[];
    for(let i=0;i<pages;i++){
      series[symbol].unshift(...parse(readFileSync(urlFor(symbol,i),'utf8'),end-i*day*page));
    }
  }
  return {source:'Coinbase Exchange',series};
}
async function download(){
  mkdirSync(root,{recursive:true,mode:0o700});
  for(const symbol of symbols){
    for(let i=0;i<pages;i++){
      const file=urlFor(symbol,i);
      if(existsSync(file))continue;
      const until=end-i*day*page;
      const url=new URL('https://api.exchange.coinbase.com/products/'+symbol+'/candles');
      url.searchParams.set('granularity','86400');
      url.searchParams.set('start',new Date(until-day*page).toISOString());
      url.searchParams.set('end',new Date(until).toISOString());
      await wait(1050);
      const response=await fetch(url,{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw Error(symbol+' HTTP '+response.status);
      const raw=await response.text();
      parse(raw,until);
      writeFileSync(file,raw,{flag:'wx',mode:0o600});
    }
  }
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  if(process.argv[2]==='--fetch')await download();
  const {series}=loadTransfer();
  for(const [symbol,bars] of Object.entries(series))console.log(symbol,bars.length,'complete daily candles');
}
