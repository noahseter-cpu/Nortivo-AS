// Accounts are synthetic. --tencent uses actual, display-only stock observations.
// Default mode simulates stocks. Public exchange candles,
// central-bank releases and SEC filings use public endpoints without login.
import {readFile} from 'node:fs/promises';
import {previewCryptoCandles} from './crypto-pulse-preview.mjs';
import {existsSync} from 'node:fs';
import { startCryptoClock } from '../netlify/product/crypto-paper.mjs';
import { usMarketSession } from '../netlify/research/us-market-session.mjs';
import { createPreviewHistory } from '../services/terminal-pro/preview-history.mjs';
import { attachQuoteServer } from '../services/terminal-pro/quote-server.mjs';
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { createLocalStore } from '../netlify/terminal/store-local.mjs';
import { createInitialState } from '../netlify/terminal/engine.mjs';
import { sha256, cookie, BODY_LIMIT } from '../netlify/terminal/security.mjs';
import { createTerminalProApi } from '../netlify/product/terminal-api.mjs';
import { TERMINAL_PATH } from '../netlify/product/api-contract.mjs';
import { researchCompanies } from '../dist/assets/invest/research-directory.mjs';
import { previewResponse } from './serve.mjs';
import { previewListings } from './preview-listings.mjs';

if (process.env.NETLIFY || process.env.CONTEXT === 'production') throw Error('Local preview only');
const port = Number(process.argv[2] || 4864);
const origin = 'http://127.0.0.1:' + port;
const store = await createLocalStore(':memory:');
const userId = randomUUID(), now=Date.now(), token=randomBytes(32).toString('base64url');
const stocks = {AAPL:231,TSLA:312,NVDA:174,MSFT:434,AMZN:220,GOOGL:278};
const companies = new Map(researchCompanies.map(item=>[item.symbol,item.name]));
const id = symbol => 'XNAS:' + symbol + ':USD';
await store.createUser({id:userId,kind:'user',email:'preview@example.test',name:'Local Demo',password_hash:'unused',
  created_at:now,expires_at:null},createInitialState({now}));
await store.product.transact([{ns:'accounts',key:userId,ownerId:userId,expectedVersion:null,
  value:{emailVerified:true,watchlist:Object.keys(stocks).map(id),billing:{tier:'pro',paidUntil:now+86400000}}}]);
await store.createSession({token_hash:sha256(token),user_id:userId,created_at:now,expires_at:now+86400000});
const reports=new Map([
  ['/.netlify/functions/terminal/local-study/day-trading',new URL('../.local/engine/intraday/report.html',import.meta.url)],
  ['/.netlify/functions/terminal/local-study/daily',new URL('../.local/engine/confirmed-v1/report.html',import.meta.url)],
  ['/.netlify/functions/terminal/local-study/weekly',new URL('../.local/engine/weekly-v2/report.html',import.meta.url)],
]);
const env={PRODUCT_PUBLIC_EVENTS:'true',SEC_USER_AGENT:'Nortivo Research support@nortivo.no',PRODUCT_ENABLED:'true',TERMINAL_ORIGIN:origin,TERMINAL_LOCAL:'true',TERMINAL_SESSION_SECRET:randomBytes(48).toString('hex'),
  PRODUCT_CRYPTO_FEED:'coinbase',PRODUCT_STREAM_FIXTURE:'true',PRODUCT_QUOTE_STREAM_URL:'ws://127.0.0.1:'+port+'/v1/quotes',
  PRODUCT_QUOTE_STREAM_SECRET:randomBytes(32).toString('hex'), FINNHUB_API_KEY:'fixture', TRADING_ECONOMICS_API_KEY:'fixture',
  TWELVE_DATA_API_KEY:'fixture',PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({
  news:{provider:'finnhub',documentRef:'fixture-only',validUntil:'2099-01-01T00:00:00Z',markets:['US'],externalDisplay:true},
  calendar:{provider:'tradingeconomics',documentRef:'fixture-only',validUntil:'2099-01-01T00:00:00Z',markets:['global'],externalDisplay:true},
  market:{provider:'twelve',documentRef:'fixture-only',validUntil:'2099-01-01T00:00:00Z',markets:['US'],externalDisplay:true,nonDisplay:true,delayMinutes:0}
})};
const offline=process.argv.includes('--offline');
const researchOnly=process.argv.includes('--public-research');
const tencent=process.argv.includes('--tencent');
if([tencent,offline,researchOnly].filter(Boolean).length>1)throw Error('Choose a single preview mode');
if(offline)env.PRODUCT_CRYPTO_FEED='fixture';
const listings=tencent?await previewListings():null;
// Browsers share cookies across loopback ports. Leave the simulated session alone.
const sessionCookie=cookie(token,86400000,true);
const quoteCookie='nortivo_quotes_'+port+'='+token;
const previewCookie=tencent?sessionCookie.replace(/^[^;]+/,quoteCookie):sessionCookie;
if(tencent){
  env.PRODUCT_LOCAL_TENCENT='true';
  env.localTencentSnapshot=id=>hub.snapshot(id);
  const history=createPreviewHistory();
  env.localChartHistory=(id,resolution)=>{
    const [venue,symbol]=id.split(':');
    const listing=listings.search(symbol).find(row=>row.symbol===symbol&&row.mic_code===venue);
    return listing?history(id,resolution):null;
  };
  delete env.PRODUCT_CRYPTO_FEED;
  delete env.FINNHUB_API_KEY;
  delete env.TRADING_ECONOMICS_API_KEY;
}
if(offline||tencent){env.PRODUCT_PUBLIC_EVENTS='false';delete env.SEC_USER_AGENT;}
const price=(symbol,t)=>Number(((stocks[symbol]||123)+Math.sin(t/6800)*0.35+Math.cos(t/4900)*0.11).toFixed(2));
async function fixture(address,options) {
  const u=new URL(address), symbol=u.searchParams.get('symbol'), t=Date.now();
  if(tencent&&u.pathname!=='/symbol_search')throw Error('Only stock quotes are available in this preview');
  if(offline&&u.origin==='https://api.exchange.coinbase.com')return Response.json(previewCryptoCandles(u));
  if(!offline&&!researchOnly&&u.origin==='https://api.exchange.coinbase.com'&&/^\/products\/(BTC|ETH|SOL)-USD\/candles$/.test(u.pathname))
    return fetch(u,{method:'GET',signal:options?.signal,redirect:'error'});
  if(u.hostname==='finnhub.io'||u.hostname.endsWith('tradingeconomics.com'))return Response.json([]);
  const meta={symbol,mic_code:u.searchParams.get('mic_code')||'XNAS',currency:'USD'};
  if(u.pathname==='/quote')return Response.json({...meta,close:String(price(symbol,t)),previous_close:String((stocks[symbol]||123)-2),timestamp:Math.floor(t/1000),is_market_open:true});
  if(u.pathname==='/symbol_search'){
    if(listings)return Response.json({data:listings.search(symbol)});
    const term=symbol.trim().toLowerCase();
    const data=Object.keys(stocks).filter(key=>(key+' '+companies.get(key)).toLowerCase().includes(term))
      .map(key=>({...meta,symbol:key,country:'United States',instrument_type:'Common Stock',instrument_name:companies.get(key)}));
    return Response.json({data});
  }
  if(u.pathname==='/time_series'){
    const interval=u.searchParams.get('interval');
    const step=({'1min':1,'5min':5,'15min':15,'30min':30,'1h':60,'1day':1440}[interval]||5)*60000;
    if(interval==='1day'){
      const values=[];
      for(let day=Math.floor(t/86400000)*86400000;day>=Date.UTC(2026,0,1)&&values.length<180;day-=86400000){
        const s=usMarketSession(day+16*3600000);
        if(!s.open||Date.parse(s.closesAt)>t)continue;
        const j=day/86400000,n=values.length;
        const open=(stocks[symbol]||123)*(1-n*.0008+.043*Math.cos(j/7+(symbol==='SPY'?1.5:0))),close=open*(1+.01*Math.sin(j));
        values.push({datetime:new Date(day).toISOString().slice(0,10),open:open.toFixed(2),close:close.toFixed(2),
          high:(Math.max(open,close)+1).toFixed(2),low:(Math.min(open,close)-1).toFixed(2),volume:String(230000+j)});
      }
      return Response.json({meta:{...meta,interval,exchange_timezone:'America/New_York'},values:values.reverse()});
    }
    const point=i=>(stocks[symbol]||123)+0.014*i+2.4*Math.sin(i/29)+0.51*Math.sin(i/4.4)+0.24*Math.sin(i*3.44)+0.44*Math.cos(i/2.13);
    return Response.json({meta:{...meta,interval,exchange_timezone:'America/New_York'},values:Array.from({length:300},(_,j)=>{
      const i=j-299, a=point(i-1), b=point(i);
      return {datetime:new Date(Math.floor(t/step)*step+i*step).toISOString().slice(0,interval==='1day'?10:19).replace('T',' '),
        open:a.toFixed(2),high:(Math.max(a,b)+0.23).toFixed(2),low:(Math.min(a,b)-0.17).toFixed(2),close:b.toFixed(2),volume:String(15000+j*17)};
    })});
  }
  throw Error('Provider unavailable in local preview');
}
const stopPaper=researchOnly||tencent?()=>{}:startCryptoClock({store:store.product,env,fetcher:fixture});
const api=createTerminalProApi({store,env,fetcher:fixture});
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,origin);
  if(url.origin!==origin||req.headers.host!==url.host){res.writeHead(403);return res.end()}
  if(tencent){
    const attached=(req.headers.cookie||'').split(/;\s*/).includes(quoteCookie);
    req.headers.cookie=attached?sessionCookie.split(';')[0]:'';
  }
  if(!tencent&&reports.has(url.pathname)){
    if(req.method!=='GET'||!(req.headers.cookie||'').split(/;\s*/).includes(cookie(token,86400000,true).split(';')[0])){
      res.writeHead(403);return res.end();
    }
    const html=await readFile(reports.get(url.pathname));
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store',
      'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"});
    return res.end(html);
  }
  if(url.pathname===TERMINAL_PATH){
    const params=Object.fromEntries(url.searchParams);
    if(req.method!=='GET'&&!['product-layout','product-stream-ticket','product-crypto','product-stock-analysis','product-market-watch'].includes(params.action)){res.writeHead(403);return res.end('{}')}
    if(tencent&&req.method!=='GET'&&!['product-layout','product-stream-ticket'].includes(params.action)){
      res.writeHead(403,{'Content-Type':'application/json','Cache-Control':'no-store'});
      return res.end(JSON.stringify({error:{code:'QUOTES_ONLY',message:'This preview only shows market prices and chart history.'}}));
    }
    const chunks=[];let n=0;for await(const part of req){n+=part.length;if(n>BODY_LIMIT){res.writeHead(413);return res.end()}chunks.push(part)}
    const result=await api({httpMethod:req.method,rawUrl:url.href,queryStringParameters:params,headers:{...req.headers,'x-nf-client-connection-ip':'127.0.0.1'},body:Buffer.concat(chunks).toString()});
    res.writeHead(result.statusCode,result.headers);
    if(listings&&params.action==='product-catalog'&&result.statusCode===200)
      return res.end(JSON.stringify({...JSON.parse(result.body),...listings.metadata}));
    if(tencent)return res.end(result.body);
    if(params.action==='product-market-watch'&&result.statusCode===200){
      const watch=JSON.parse(result.body);
      watch.calendar.status=watch.headlines.status='demo';
      return res.end(JSON.stringify(watch));
    }
    if(params.action==='product-crypto'&&req.method==='GET'&&result.statusCode===200&&[...reports.values()].every(file=>existsSync(file)))
      return res.end(JSON.stringify({...JSON.parse(result.body),localStudies:true}));
    return res.end(result.body.replaceAll('Twelve Data','Simulated · Local preview')
      .replace('"quoteStream":true','"quoteStream":true,"simulatedQuotes":true'));
  }
  const r=await previewResponse(req);
  if(/^\/(en|nb)\/terminal\/$/.test(url.pathname))r.headers['Set-Cookie']=previewCookie;
  res.writeHead(r.status,{...r.headers,'Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; connect-src 'self' ws://127.0.0.1:"+port+"; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'"});
  res.end(r.body);
 }catch{res.writeHead(500);res.end()}
});
const hub=attachQuoteServer(server,{env:tencent?{...env,TWELVE_DATA_API_KEY:undefined}:env,origin,
  fixture:tencent?undefined:({publish})=>{
  let last=0;
  return {sync(items){
    const t=Date.now();
    if(!items.length || t-last<1000)return;
    last=t;
    for(const i of items)publish(i.id,{price:price(i.symbol,t),at:t,source:'Local preview',previousClose:(stocks[i.symbol]||123)-2});
  },close(){}};
}});
server.on('close',stopPaper);
server.listen(port,'127.0.0.1',()=>console.log((tencent?'Tencent quote preview ':'Simulated Pro preview ')+origin+'/en/terminal/'));
