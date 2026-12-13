import test from 'node:test';
import assert from 'node:assert/strict';
import {companyEvidence} from '../netlify/product/stock-company.mjs';

const id='XNAS:MSFT:USD',now=Date.parse('2026-12-11T16:00:00Z');
const env={TERMINAL_LOCAL:'true',PRODUCT_PUBLIC_EVENTS:'true',SEC_USER_AGENT:'Research team team@example.org'};
const read=(publicFetcher,at=now)=>companyEvidence({env,now:at,publicFetcher},id);
function sample(){
  const row={form:'10-Q',filed:'2026-10-29',accn:'0001193125-26-000123'};
  const pair=(a,b)=>({units:{USD:[
    {...row,start:'2026-07-01',end:'2026-09-30',val:a},
    {...row,start:'2025-07-01',end:'2025-09-30',val:b},
    {...row,start:'2026-01-01',end:'2026-09-30',val:9999},
  ]}});
  return {cik:789019,facts:{'us-gaap':{Revenues:pair(120,100),OperatingIncomeLoss:pair(36,20),NetIncomeLoss:pair(15,20)}}};
}

test('the offline fallback is the latest eligible SEC annual snapshot for the exact listing',async()=>{
  let calls=0;
  const publicFetcher=async()=>{calls++;return Response.json(sample())};
  for(const config of [{},{...env,CONTEXT:'production'},{...env,PRODUCT_PUBLIC_EVENTS:'false'},{...env,SEC_USER_AGENT:'bad'}]){
    const result=await companyEvidence({env:config,publicFetcher,now},'XNAS:AAPL:USD');
    assert.equal(result.status,'annual');assert.equal(result.period,'2026-09-26');
    assert.equal(result.revenueGrowthPct,15.1);assert.equal(result.incomeGrowthPct,18);
    assert.equal(result.marginPct,33);assert.equal(result.marginChangePp,1);
  }
  for(const wrong of ['MSFT','XNAS:MSFT:EUR','XNYS:MSFT:USD','ARCX:SPY:USD','foo',null]){
    assert.equal((await companyEvidence({env,publicFetcher,now},wrong)).status,'unavailable');
  }
  assert.equal((await companyEvidence({env:{},now:Date.parse('2026-01-10')},id)).status,'unavailable');
  assert.equal(calls,0);
});

test('same filing, same quarter, year over year. No YTD column or publication-day lookahead',async()=>{
  const fetcher=async()=>Response.json(sample());
  assert.equal((await read(fetcher,Date.parse('2026-10-30T04:59:59Z'))).status,'annual');
  const q=await read(fetcher);
  assert.deepEqual(q,{status:'quarter',period:'2026-09-30',source:'SEC Form 10-Q',
    availableAt:'2026-10-30T05:00:00.000Z',revenueGrowthPct:20,incomeGrowthPct:-25,marginPct:30,marginChangePp:10,
    url:'https://www.sec.gov/Archives/edgar/data/789019/000119312526000123/0001193125-26-000123-index.html'});
  assert.equal((await read(fetcher,Date.parse('2026-10-29T20:00:00Z'))).status,'annual');
  const older=sample();older.cik='0000320193';
  for(const t of Object.values(older.facts['us-gaap'])){
    t.units.USD[0].end='2026-09-25';
  }
  assert.equal((await companyEvidence({env,publicFetcher:async()=>Response.json(older),now},'XNAS:AAPL:USD')).status,'annual');
});

test('local endpoint and caching are bounded and use no other providers',async()=>{
  let calls=0,request;
  const fetcher=async(url,options)=>{calls++;request={url,options};return Response.json(sample())};
  const [a,b]=await Promise.all([read(fetcher),read(fetcher)]);
  assert.equal(a.status,'quarter');assert.equal(calls,1);
  assert.equal(request.url,'https://data.sec.gov/api/xbrl/companyfacts/CIK0000789019.json');
  assert.equal(request.options.credentials,'omit');assert.equal(request.options.redirect,'error');
  assert.equal(request.options.headers['User-Agent'],env.SEC_USER_AGENT);
  assert.ok(request.options.signal instanceof AbortSignal);
  a.marginPct=900;
  assert.deepEqual(await read(fetcher,now+899999),b);assert.equal(calls,1);
  await read(fetcher,now+900000);assert.equal(calls,2);
});

test('conflicting, partial or mismatched data falls back without inventing values',async()=>{
  for(const mutate of [
    (r,d)=>{d.cik=999999},
    r=>{r.Revenues.units.USD[1].accn='0001193125-26-000222'},
    r=>{r.Revenues.units.USD[1].start='2025-01-01'},
    r=>{r.Revenues.units.USD[0].val='120'},
    r=>{r.Revenues.units.USD[0].filed='2026-02-31'},
    r=>{r.OperatingIncomeLoss.units.USD[1].form='10-K'},
    r=>{r.OperatingIncomeLoss.units.USD.push({...r.OperatingIncomeLoss.units.USD[0],val:120})},
    r=>{r.Revenues.units.USD[0].accn='../fake'},
    r=>{delete r.Revenues.units.USD},
  ]){
    const body=sample();mutate(body.facts['us-gaap'],body);
    assert.equal((await read(async()=>Response.json(body))).status,'annual');
  }
  const body=sample();body.facts['us-gaap'].NetIncomeLoss.units.USD[1].val=-5;
  const q=await read(async()=>Response.json(body));
  assert.equal(q.status,'quarter');assert.equal(q.incomeGrowthPct,null);
});

test('failures cool down and expose only the checked annual data',async()=>{
  for(const fail of [
    ()=>new Response('private error',{status:429}),
    ()=>new Response('<html>'),
    ()=>Response.json(sample(),{headers:{'Content-Length':'20000000'}}),
    ()=>{throw Error('private transport error')},
  ]){
    let calls=0;
    const f=async()=>{calls++;return fail()};
    const a=await read(f);
    assert.equal(a.status,'annual');assert.deepEqual(await read(f),a);
    assert.equal(calls,1);assert.ok(!JSON.stringify(a).includes('private'));
  }
});
