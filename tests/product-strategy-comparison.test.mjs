import test from 'node:test';
import assert from 'node:assert/strict';
import {simulateDaily,rankRules} from '../netlify/product/strategy-comparison.mjs';
const start=Date.parse('2025-01-01');
const data={BTC:Array.from({length:710},(_,i)=>({time:start+86400000*i,open:100,close:100}))};
test('comparison closes all entries, charges costs and uses the preceding 220 bars',()=>{
  const events=[];
  const r=simulateDaily(data,b=>{
    assert.equal(b.length,220);return true;
  },'venue',{record:e=>events.push(e)});
  assert.equal(events[0].through,'2025-08-31');
  assert.equal(events[1].at,'2025-09-02');
  assert.equal(events.at(-1).at,'2026-12-11');
  assert.equal(r.closed,1);assert.equal(r.losses,1);
  assert.ok(Math.abs(r.friction+r.netPct*100)<.0001);
  assert.ok(simulateDaily(data,()=>true,'venue',{cost:2}).netPct<r.netPct);
});
test('cash is preferred when drawdown or stressed results disqualify every candidate',()=>{
  const good={rule:'trend',closed:8,drawdownPct:5,netPct:4,doublePct:2,delayedPct:1};
  for(const failure of [{closed:2},{drawdownPct:13},{doublePct:-2},{delayedPct:0}]){
    assert.equal(rankRules([good],[{...good,...failure}])[0].eligible,false);
  }
  assert.equal(rankRules([good],[good])[0].eligible,true);
});

test('daily comparison rejects malformed warm-up days before a decision, and invalid later marks',()=>{
  for(const [day,change] of [[234,{time:start}],[234,{close:0}],[258,{open:Infinity}],[268,{complete:false}]]){
    const input=structuredClone(data);
    Object.assign(input.BTC[day],change);
    assert.throws(()=>simulateDaily(input,()=>true,'venue'),/daily|history|gap|price/i);
  }
});

test('a rule cannot alter source candles for later candidates or stress tests',()=>{
  const input=structuredClone(data);
  simulateDaily(input,bars=>{
    if(!Object.isFrozen(bars.at(-1)))bars.at(-1).close=123;
    return false;
  },'venue');
  assert.deepEqual(input,data);
});

test('break-even daily trade stays neutral at exactly equal costs, with small changes on each side',()=>{
  for(const tick of [-1e-8,0,1e-8]){
    const input=structuredClone(data);
    input.BTC.find(b=>b.time===Date.parse('2025-09-02')).open=.993006;
    input.BTC.find(b=>b.time===Date.parse('2026-12-11')).open=1.007006+tick;
    const result=simulateDaily(input,()=>true,'venue');
    assert.deepEqual([result.closed,result.wins,result.losses],[1,Number(tick>0),Number(tick<0)]);
  }
});
