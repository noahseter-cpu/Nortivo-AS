import assert from 'node:assert/strict';
import test from 'node:test';
import {marketWatch} from '../netlify/product/market-watch.mjs';

const now=Date.parse('2026-12-12T12:00:00Z');
const date=m=>new Date(now+m*60000).toISOString();
const input={instrumentId:'XNAS:AAPL:USD'};
function ctx(){
  const grant={externalDisplay:true,nonDisplay:true,validUntil:'2099-01-01',documentRef:'fake-for-test'};
  return {env:{PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({
    news:{...grant,provider:'finnhub',markets:['US']},calendar:{...grant,provider:'tradingeconomics',markets:['global']},
  })},user:{id:'fixture'},entitlements:{tier:'pro'},clock:()=>now,
    rate:async()=>{},requireFeature:async()=>{}};
}
test('headlines exclude mismatched, duplicated, future and untrusted links',async()=>{
  const item={publishedAt:date(-90),title:'Company earnings update',url:'https://example.org/news',symbols:['AAPL']};
  const result=await marketWatch(ctx(),input,{
    news:async({symbol})=>{
      assert.equal(symbol,'AAPL');
      return {asOf:date(-2),items:[{...item,url:'javascript:nothing'},{...item,symbols:['MSFT']},
        {...item,publishedAt:date(10)},{...item,publishedAt:date(-1)},item,item]};
    },calendar:async()=>({asOf:date(0),events:[]}),
  });
  assert.equal(result.headlines.items.length,1);
  assert.equal(result.headlines.items[0].publishedAt,item.publishedAt);
  assert.deepEqual(result.flags,['headline']);
  assert.equal(result.executionEligible,false);
  assert.equal(result.holdings.period,'2026-09-30');
  assert.equal(result.disclosures.status,'disabled');
});
test('future scheduled releases cannot supply an actual result and estimates cannot create urgent alerts',async()=>{
  const e={title:'Inflation',country:'United States',importance:3,actual:'1.5%',consensus:'1.4%',status:'released'};
  const providers={news:async()=>({asOf:date(-12),items:[]}),calendar:async()=>({asOf:date(0),events:[
    {...e,time:date(10),updatedAt:date(-1)},{...e,time:date(-12),updatedAt:date(-5)},
    {...e,time:date(-7),updatedAt:date(9)},{...e,time:date(45),estimatedTime:true},{...e,time:date(46),importance:1}]})};
  const r=await marketWatch(ctx(),input,providers);
  assert.deepEqual(r.flags,['macro','partial']);
  assert.equal(r.headlines.status,'stale');
  assert.equal(r.calendar.items.length,4);
  assert.deepEqual(r.calendar.items.map(i=>i.actual),['1.5%',null,null,null]);
  assert.equal(r.calendar.items.at(-1).near,false);
});
test('no provider reads without authorization, partial coverage and venue mismatch are explicit',async()=>{
  const c=ctx();let reads=0;
  const p={news:()=>{reads++;},calendar:()=>{reads++;}};
  c.env={};
  const r=await marketWatch(c,{instrumentId:'XNYS:AAPL:USD'},p);
  assert.equal(reads,0);
  assert.equal(r.filing,null);assert.equal(r.holdings,null);
  assert.equal(r.calendar.status,'restricted');assert.deepEqual(r.flags,['partial']);
  c.entitlements.tier='free';
  await assert.rejects(marketWatch(c,input,p),{code:'UPGRADE_REQUIRED'});
  assert.equal(reads,0);
});

test('a slow calendar cannot keep expired news marked current',async()=>{
  const c=ctx();
  let wall=now;
  c.clock=()=>wall;
  const item={publishedAt:date(-8),title:'Company earnings update',url:'https://example.org/news',symbols:['AAPL']};
  const result=await marketWatch(c,input,{
    news:async()=>({asOf:new Date(now-359000).toISOString(),items:[item]}),
    calendar:async()=>{await new Promise(r=>setImmediate(r));wall+=2000;return {events:[],asOf:date(0)};}
  });
  assert.equal(result.headlines.status,'stale');
  assert.deepEqual(result.headlines.items,[]);
  assert.deepEqual(result.flags,['partial']);
});
test('the next hour of material calendar warnings is relative to delivery',async()=>{
  const c=ctx();
  let wall=now;
  c.clock=()=>wall;
  const event={title:'CPI',time:new Date(now+3601000).toISOString(),importance:3,country:'United States'};
  const result=await marketWatch(c,input,{
    news:async()=>{await new Promise(r=>setImmediate(r));wall+=2000;return {asOf:date(0),items:[]};},
    calendar:async()=>({events:[event],asOf:date(0)})
  });
  assert.equal(result.calendar.items[0].near,true);
  assert.deepEqual(result.flags,['macro']);
});

test('an unrelated slow calendar cannot carry earlier headlines into another provider identity',async()=>{
  const c=ctx();
  c.env.FINNHUB_API_KEY='initial-fixture';
  const result=await marketWatch(c,input,{
    news:async()=>({asOf:date(0),items:[{publishedAt:date(-10),title:'AAPL earnings update',
      url:'https://example.org/news',symbols:['AAPL']}]}),
    calendar:async()=>{
      await new Promise(resolve=>setImmediate(resolve));
      c.env.FINNHUB_API_KEY='rotated-fixture';
      return {asOf:date(0),events:[]};
    }
  });
  assert.equal(result.headlines.status,'restricted');
  assert.equal(result.headlines.items.length,0);
  assert.equal(result.calendar.status,'checked');
  assert.deepEqual(result.flags,['partial']);
});
