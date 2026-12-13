import test from 'node:test';
import assert from 'node:assert/strict';
import { stockDisclosures } from '../netlify/product/stock-disclosures.mjs';
import { researchCompanies } from '../dist/assets/invest/research-directory.mjs';

const listing='XNAS:AAPL:USD', cik='0000320193';
const env={TERMINAL_LOCAL:'true',PRODUCT_PUBLIC_EVENTS:'true',SEC_USER_AGENT:'Research team team@example.org'};
const now=Date.parse('2026-12-11T16:00:00Z');
const stamp='2026-12-11T13:30:00.000Z', accession='0001140361-26-042798';
const sample={form:'8-K',filingDate:'2026-12-11',acceptanceDateTime:stamp,accessionNumber:accession,items:'8.01,9.01',
  primaryDocument:'../../example.org/file.htm'};
function response(rows=[sample],overrides={}) {
  const recent=Object.fromEntries(Object.keys(sample).map(key=>[key,rows.map(r=>r[key])]));
  return Response.json({cik,tickers:['AAPL'],exchanges:['Nasdaq'],filings:{recent},...overrides});
}
function context(publicFetcher=async()=>response()) {
  return {env:{...env},now,publicFetcher,fetcher:()=>assert.fail('Must not use the quote adapter')};
}
const check=(ctx,id=listing)=>stockDisclosures(ctx,id);

test('requires local opt-in, a declared contact and a supported exact listing before any public request',async()=>{
  let calls=0;
  const ctx=context(()=>{calls++});
  for(const change of [{NETLIFY:'true'},{CONTEXT:'production'},{TERMINAL_LOCAL:'false'},{PRODUCT_PUBLIC_EVENTS:'false'},
    {SEC_USER_AGENT:undefined},{SEC_USER_AGENT:'Research only'},{SEC_USER_AGENT:'Test\nHeader mail@example.org'}]) {
    assert.deepEqual(await check({...ctx,env:{...env,...change}}),{source:'SEC EDGAR',status:'disabled',asOf:null,items:[]});
  }
  for(const id of ['XNYS:AAPL:USD','XNAS:AAPL:NOK','XNAS:AAPL:USD/..','ARCX:SPY:USD','XNAS:GOOG:USD','AAPL',null]){
    assert.equal((await check(ctx,id)).status,'unsupported');
  }
  assert.equal(calls,0);
});

test('all seven issuer identifiers agree with the dated research directory',async()=>{
  const companies=researchCompanies.filter(c=>c.type==='equity');
  assert.equal(companies.length,7);
  for(const company of companies){
    const ctx=context(async url=>{
      assert.equal(url,'https://data.sec.gov/submissions/CIK'+company.cik+'.json');
      return response([],{cik:company.cik,tickers:[company.symbol]});
    });
    const data=await check(ctx,'XNAS:'+company.symbol+':USD');
    assert.equal(data.status,'checked');
    assert.deepEqual(data.items,[]);
  }
});

test('preview quote fixtures are never used for the fixed public endpoint',async t=>{
  const ctx=context();
  delete ctx.publicFetcher;
  const transport=t.mock.method(globalThis,'fetch',async()=>response());
  const received=await check(ctx);
  assert.equal(transport.mock.callCount(),1);
  assert.equal(received.status,'checked');
});

test('coalesces identical reads, preserves original asOf and expires at 15 minutes',async()=>{
  const requests=[];
  const ctx=context(async (url,options)=>{requests.push({url,options});return response()});
  const [a,b]=await Promise.all([check(ctx),check(ctx)]);
  assert.deepEqual(a,b);assert.equal(requests.length,1);
  const {url,options}=requests[0];
  assert.equal(url,'https://data.sec.gov/submissions/CIK0000320193.json');
  assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');
  assert.ok(options.signal instanceof AbortSignal);
  assert.deepEqual(options.headers,{'User-Agent':env.SEC_USER_AGENT,Accept:'application/json'});
  assert.deepEqual(a,{source:'SEC EDGAR',status:'checked',asOf:new Date(now).toISOString(),items:[
    {title:'Form 8-K · Items 8.01, 9.01',publishedAt:stamp,
      url:'https://www.sec.gov/Archives/edgar/data/320193/000114036126042798/0001140361-26-042798-index.html'}]});
  a.items.length=0;
  ctx.now+=899999;
  assert.deepEqual(await check(ctx),b);
  ctx.now++;
  const next=await check(ctx);
  assert.equal(requests.length,2);assert.equal(next.asOf,new Date(ctx.now).toISOString());
  ctx.env.PRODUCT_PUBLIC_EVENTS='false';
  assert.equal((await check(ctx)).status,'disabled');
});

test('orders eligible reports by acceptance, limits four unique accessions and never trusts document paths or item markup',async()=>{
  const examples=['10-Q','10-K','8-K/A','20-F/A','6-K','4','S-1','8-K','8-K'].map((form,i)=>({
    ...sample,form,items:i===2?'2.02':'<b>unsafe</b>',accessionNumber:'0000320193-26-00000'+i,
    acceptanceDateTime:'2026-12-11T'+(10+i)+':00:00Z'}));
  examples.push(examples[4],{...sample,accessionNumber:'../other'},{...sample,form:'10-K<script>'});
  const data=await check(context(()=>response(examples.reverse())));
  assert.deepEqual(data.items.map(i=>i.title),['Form 6-K','Form 20-F/A','Form 8-K/A · Item 2.02','Form 10-K']);
  assert.ok(data.items.every(i=>i.url.startsWith('https://www.sec.gov/Archives/edgar/data/320193/')));
});

test('ET filing dates distinguish explicit UTC time, delayed dissemination, missing zones, and invalid calendar dates',async()=>{
  const read=(day,time,asOf)=>check({...context(()=>response([{...sample,filingDate:day,acceptanceDateTime:time}])),now:Date.parse(asOf)});
  const summer=await read('2026-06-10','2026-06-11T00:45:00Z','2026-06-11T00:46:00Z');
  assert.equal(summer.items[0].publishedAt,'2026-06-11T00:45:00.000Z');
  const offset=await read('2026-12-11','2026-12-11T09:10:00-05:00','2026-12-11T14:15:00Z');
  assert.equal(offset.items[0].publishedAt,'2026-12-11T14:10:00.000Z');
  for(const accepted of [null,'2026-12-11T16:00:00','2026-12-10T23:59:59Z']){
    assert.deepEqual((await read('2026-12-11',accepted,'2026-12-12T04:59:59Z')).items,[]);
    const item=(await read('2026-12-11',accepted,'2026-12-12T05:00:00Z')).items[0];
    assert.equal(item.publishedAt,'2026-12-12T05:00:00.000Z');assert.match(item.title,/time unavailable/);
  }
  for(const time of ['2026-12-12T21:00:00Z','2026-02-30T10:00:00Z','bad-time']){
    assert.deepEqual((await read('2026-12-11',time,'2026-12-14T00:00:00Z')).items,[]);
  }
});

test('bad issuer, invalid payloads, upstream failures and oversized streams yield private, cached unavailability',async()=>{
  for(const fail of [
    ()=>response([sample],{cik:'0000000001'}),()=>response([sample],{tickers:['MSFT']}),
    ()=>response([sample],{exchanges:['NYSE']}),()=>response([],{filings:{recent:{form:['8-K']}}}),
    ()=>new Response('service unavailable',{status:429}),()=>new Response('<html>'),
    ()=>new Response('{',{headers:{'content-type':'application/json'}}),
    ()=>Response.json('x'.repeat(1_000_001)),()=>{throw Error('sensitive upstream text')},
  ]){
    let calls=0;
    const ctx=context(()=>{calls++;return fail()});
    const report=await check(ctx);
    assert.deepEqual(report,{source:'SEC EDGAR',status:'unavailable',asOf:null,items:[]});
    assert.deepEqual(await check(ctx),report);assert.equal(calls,1);
  }
});
