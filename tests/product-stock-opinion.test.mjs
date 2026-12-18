import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocalStore} from '../netlify/terminal/store-local.mjs';
import {createDataProviders} from '../netlify/product/providers-data.mjs';
import {filterOpinions,opinionSnapshot} from '../netlify/product/stock-opinion.mjs';

const now=Date.parse('2026-12-11T18:20:00Z');
const config=(provider,aiProcessing=false)=>({provider,validUntil:'2099-01-01',documentRef:'only-fixtures',
  externalDisplay:true,nonDisplay:true,markets:['US'],cacheSeconds:300,aiProcessing});
const env=()=>({PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({analysts:config('finnhub',true),crowd:config('stocktwits')}),
  FINNHUB_API_KEY:'test-analyst',STOCKTWITS_USERNAME:'fixture',STOCKTWITS_PASSWORD:'only-fixture'});
const ctx=()=>({now,env:env(),requireFeature:async key=>assert.equal(key,'news.read')});
const detail={data:{symbol:'AAPL',sentiment:{'15m':{labelNormalized:'BEARISH'},'24h':{labelNormalized:'BULLISH'}},
  messageVolume:{'15m':{labelNormalized:'HIGH'},'24h':{labelNormalized:'LOW'}},posts:['private-message']}};
const row={symbol:'AAPL',period:'2026-12-01',strongBuy:1,buy:4,hold:2,sell:3,strongSell:0,comment:'private-comment'};
async function providers(t,c,fetcher){
  const db=await createLocalStore(':memory:');t.after(()=>db.close());
  return createDataProviders(c.env,fetcher,db.product,()=>c.now);
}
test('only validated aggregate fields leave the transport and separate grants control model inputs',async t=>{
  const c=ctx(),reads=[];
  const p=await providers(t,c,async(url,options)=>{
    assert.equal(options.redirect,'error');
    assert.doesNotMatch(url,/fixture|test-analyst/);
    reads.push(url);
    if(url==='https://finnhub.io/api/v1/stock/recommendation?symbol=AAPL'){
      assert.equal(options.headers['X-Finnhub-Token'],'test-analyst');
      return Response.json([{...row,period:'2026-12-12'},{...row,period:'2026-11-01'},row]);
    }
    assert.equal(url,'https://api-gw-prd.stocktwits.com/api-middleware/external/sentiment/v2/AAPL/detail');
    assert.equal(options.headers.Authorization,'Basic '+Buffer.from('fixture:only-fixture').toString('base64'));
    return Response.json(detail);
  });
  const out=await opinionSnapshot(c,'AAPL',p);
  assert.deepEqual(out.crowd.values.short,{mood:'BEARISH',activity:'HIGH'});
  assert.equal(out.analysts.values.positive,5);assert.equal(out.analysts.values.total,10);
  assert.equal(out.analysts.values.previous.period,'2026-11-01');
  assert.doesNotMatch(JSON.stringify(out),/private|fixture|test-analyst/);
  const filtered=filterOpinions(out,c.env,c.now,true);
  assert.equal(filtered.crowd.status,'restricted');assert.equal(filtered.crowd.values,undefined);
  assert.equal(filtered.analysts.status,'checked');
  assert.equal(filterOpinions(out,c.env,now+180001).crowd.status,'stale');
  assert.equal(filterOpinions(out,c.env,now-1000).analysts.status,'stale');
  assert.deepEqual(await opinionSnapshot(c,'AAPL',p),out);assert.equal(reads.length,2);
});
test('no permission or credentials means no calls, no invented neutral reading',async t=>{
  const c=ctx();let calls=0;
  delete c.env.STOCKTWITS_PASSWORD;delete c.env.FINNHUB_API_KEY;
  const p=await providers(t,c,async()=>{calls++;return Response.json({});});
  assert.equal((await opinionSnapshot(c,'AAPL',p)).crowd.status,'disabled');
  c.env=env();delete c.env.PRODUCT_PROVIDER_RIGHTS_JSON;
  const missing=await opinionSnapshot(c,'AAPL',p);
  assert.equal(missing.analysts.status,'restricted');assert.ok(!missing.crowd.values);assert.equal(calls,0);
});
test('rejects ticker mismatch, negative counts, old, future, duplicate and malformed samples',async t=>{
  const c=ctx();
  const p=await providers(t,c,async url=>url.includes('stocktwits')?
    Response.json({data:{...detail.data,symbol:'MSFT'}}):
    Response.json([row,row,{...row,symbol:'IBM'},{...row,period:'2026-11-20',buy:-2},{...row,period:'2026-01-01'},{...row,period:'2026-12-12'}]));
  const out=await opinionSnapshot(c,'AAPL',p);
  assert.equal(out.crowd.status,'unavailable');assert.equal(out.analysts.status,'unavailable');
});

for(const latest of [true,false])test('cached ratings stop using an out-of-window '+(latest?'current':'comparison')+' period',async t=>{
  const c=ctx(),cutoff=Date.parse('2026-10-07')+65*86400000;
  c.now=cutoff-1000;
  const data=[{...row,period:'2026-10-07'}];
  if(!latest)data.unshift(row);
  const api=await providers(t,c,async url=>Response.json(url.includes('stocktwits')?detail:data));
  const initial=await opinionSnapshot(c,'AAPL',api);
  assert.equal(initial.analysts.status,'checked');
  if(!latest)assert.equal(initial.analysts.values.previous.period,'2026-10-07');
  c.now=cutoff;
  for(const reading of [filterOpinions(initial,c.env,c.now),await opinionSnapshot(c,'AAPL',api)]){
    if(latest)assert.equal(reading.analysts.status,'stale');
    else{
      assert.equal(reading.analysts.status,'checked');
      assert.equal(reading.analysts.values.previous,null);
    }
  }
});

for(const key of ['analysts','crowd'])test('a pending '+key+' read must not inherit a changed provider identity',async t=>{
  const c=ctx(),credential=key==='analysts'?'FINNHUB_API_KEY':'STOCKTWITS_PASSWORD';
  const api=await providers(t,c,async()=>{
    c.env[credential]='rotated-fixture';
    return Response.json(key==='analysts'?[row]:detail);
  });
  await assert.rejects(api[key]({symbol:'AAPL'}),{code:'COMMERCIAL_PERMISSION_REQUIRED'});
  const fresh=await api[key]({symbol:'AAPL'});
  assert.equal(fresh.symbol,'AAPL');
  assert.equal(fresh.cacheHit,false);
});

test('a fast recommendation is suppressed if its identity changes while waiting for the second source',async()=>{
  const c=ctx();
  const providers={
    analysts:async()=>({symbol:'AAPL',source:'finnhub',asOf:new Date(now).toISOString(),values:{period:row.period}}),
    crowd:async()=>{
      await new Promise(resolve=>setImmediate(resolve));
      c.env.FINNHUB_API_KEY='rotated-fixture';
      return {symbol:'AAPL',source:'stocktwits',asOf:new Date(now).toISOString(),values:{short:{mood:'BULLISH',activity:'LOW'}}};
    }
  };
  const result=await opinionSnapshot(c,'AAPL',providers);
  assert.equal(result.analysts.status,'restricted');
  assert.equal(result.analysts.values,undefined);
  assert.equal(result.crowd.status,'checked');
});
