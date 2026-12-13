import test from 'node:test';
import assert from 'node:assert/strict';
import { protocol,replay,selectRule } from '../netlify/product/crypto-replay.mjs';
const day=86400000,start=Date.parse('2021-09-01');
function fixture(fn=i=>100+i/10+8*Math.sin(i/16)){
  return {series:Object.fromEntries(['BTC-USD','ETH-USD','SOL-USD'].map((p,k)=>
    [p,Array.from({length:1748},(_,i)=>({time:start+i*day,open:fn(i,k),close:fn(i+1,k)}))]))};
}
function run(input,options={}){
  const events=[];
  return {summary:replay(input,{...options,emit:e=>events.push(e)}),events};
}
test('decisions cannot access a future open, close or unrevealed label',()=>{
  const original=fixture(),altered=fixture();
  const cutoff=Date.parse('2025-01-01');
  for(const bars of Object.values(altered.series))for(const b of bars){
    if(b.time>=cutoff){b.open*=7;b.close*=9;}
  }
  const a=run(original),b=run(altered);
  const past=e=>e.at<='2025-01-01';
  assert.deepEqual(a.events.filter(past),b.events.filter(past));
  assert.equal(a.summary.selected,b.summary.selected);
  assert.deepEqual(a.summary.stages.slice(0,2),b.summary.stages.slice(0,2));
  assert.notDeepEqual(a.summary.stages.at(-1),b.summary.stages.at(-1));
  const fs=a.events.filter(e=>e.type==='forecast');
  assert.equal(fs[0].labels,0);
  assert.equal(fs[1].labels,0);
  assert.equal(fs[2].labels,3);
  for(const e of fs){
    assert.ok(!e.trainedThrough||e.trainedThrough<e.at);
    assert.equal(Date.parse(e.entry)-Date.parse(e.at),day);
    assert.equal(Date.parse(e.exit)-Date.parse(e.entry),7*day);
    assert.equal(Date.parse(e.at)-Date.parse(e.lastCloseDay),day);
    for(const r of Object.values(e.decisions))assert.ok(r.pUp>=0&&r.pUp<=1);
  }
});
test('validation cannot even read a holdout day and produces the same initial selection',()=>{
  const input=fixture(),a=run(input);
  for(const bars of Object.values(input.series))bars.splice((Date.parse(protocol.test)-start)/day);
  const v=run(input,{through:'validation'});
  assert.equal(v.summary.selected,a.summary.selected);
  assert.deepEqual(v.events,a.events.slice(0,v.events.length));
  assert.equal(v.events.at(-1).type,'selection');
});
test('an idle rule earns zero, passive pays twice, no leaked future prices or fictitious wins',()=>{
  const result=run(fixture(()=>100));
  assert.equal(result.summary.selected,'cash');
  for(const stage of result.summary.stages){
    for(const row of stage.rows){
      if(row.rule==='passive'){
        assert.equal(row.closed,3);
        assert.ok(row.doublePct<row.netPct&&row.netPct<0);
        assert.ok(Math.abs(row.netUSD+row.frictionUSD)<.0001);
      }else{assert.equal(row.netPct,0);assert.equal(row.closed,0);}
    }
  }
});
test('every result has one previous prediction, all realized cash flows match the trade journal',()=>{
  const {summary,events}=run(fixture());
  const forecasts=new Map();let n=0;
  for(const e of events){
    if(e.type==='forecast'){forecasts.set(e.at,e);assert.equal(e.labels,n);}
    if(e.type==='outcome'){
      const f=forecasts.get(e.forecast);
      assert.equal(e.at,f.exit);assert.equal(e.pUp,f.decisions[e.pair].pUp);
      n++;
    }
  }
  assert.equal(n,forecasts.size*3);assert.equal(n,summary.memory.global.n);
  for(const s of summary.stages)for(const r of s.rows){
    const trades=events.filter(e=>e.stage===s.name&&e.type==='exit'&&e.rule===r.rule&&e.multiplier===1);
    assert.equal(r.closed,trades.length);
    assert.ok(Math.abs(trades.reduce((a,e)=>a+e.pnl,0)-r.netUSD)<.0001);
    for(const t of trades)assert.ok(Math.abs(t.grossPnl-t.friction-t.pnl)<.00001);
  }
});
test('selection can abstain and cannot promote a failed cost stress or passive benchmark',()=>{
  const good={rule:'trend',netPct:5,doublePct:2,closed:6,maxDrawdownPct:3};
  for(const patch of [{rule:'passive'},{maxDrawdownPct:13},{doublePct:-1},{closed:2},{netPct:0}]){
    assert.equal(selectRule([{...good,...patch}]),'cash');
  }
  assert.equal(selectRule([good]),'trend');
});

test('weekly history rejects invalid warm-up prices and malformed daily marks in the active stage',()=>{
  for(const [i,patch] of [[178,{close:null}],[185,{complete:false}],[192,{open:Infinity}],[200,{close:0}]]){
    const data=fixture();
    Object.assign(data.series['SOL-USD'][i],patch);
    assert.throws(()=>run(data,{through:'training'}),/history/i);
  }
});

test('exactly flat weekly exits cannot count as profitable on a rounding residual',()=>{
  const input=fixture(()=>3);
  for(const rows of Object.values(input.series)){
    for(const b of rows)b.open=b.time<=Date.parse('2022-03-02')?2.979018:3.021018;
  }
  const {summary,events}=run(input,{through:'training'});
  const passive=summary.stages[0].rows.find(r=>r.rule==='passive');
  assert.deepEqual([passive.closed,passive.wins,passive.losses],[3,0,0]);
  const exits=events.filter(e=>e.type==='exit'&&e.rule==='passive'&&e.multiplier===1);
  assert.ok(exits.every(e=>e.result==='flat'&&e.pnl===0));
});
