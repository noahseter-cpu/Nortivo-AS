import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmationStudy } from '../netlify/product/crypto-confirmation.mjs';

const fixture=(fn=i=>100+i/10+6*Math.sin(i/12))=>{
  const series={};
  for(const pair of ['BTC-USD','ETH-USD'])series[pair]=Array.from({length:1704},(_,i)=>{
    const close=fn(i),open=fn(i-1);
    return {time:Date.UTC(2017,0,1+i),open,close,high:Math.max(open,close)+1,low:Math.min(open,close)-1};
  });
  return {series};
};
function run(data){
  const events=[];
  return {rows:confirmationStudy(data,'archive',e=>events.push(e)),events};
}
test('confirmed breakout needs a second closing day, then a full day of delay',()=>{
  const impulse=i=>i===250?150:i<250?80+.05*Math.min(i,170):86;
  const rejected=run(fixture(impulse));
  const passed=run(fixture(i=>i===251?125:impulse(i)));
  const trigger=e=>e.rule==='confirmed'&&e.type==='plan'&&e.side==='entry';
  assert.equal(rejected.events.filter(trigger).length,0);
  assert.equal(passed.events.filter(trigger).length,2);
  const first=passed.events.find(trigger);
  assert.equal(Date.parse(first.at)-Date.parse(first.asOf),86400000);
  assert.equal(Date.parse(first.fill)-Date.parse(first.at),86400000);
});
test('changing future prices cannot affect earlier plans, position sizing or outcomes',()=>{
  const a=fixture(),b=fixture();
  for(const bars of Object.values(b.series))for(const x of bars.slice(950))for(const k of ['open','close','low','high'])x[k]*=12;
  const early=e=>Date.parse(e.at)<Date.UTC(2017,0,951);
  const left=run(a),right=run(b);
  assert.deepEqual(left.events.filter(early),right.events.filter(early));
  assert.notDeepEqual(left.rows,right.rows);
  for(const r of left.rows){
    const exits=left.events.filter(e=>e.rule===r.rule&&e.type==='exit');
    assert.equal(exits.length,r.closed);
    assert.ok(Math.abs(exits.reduce((a,e)=>a+e.pnl,0)-100*r.netPct)<.001);
    assert.ok(Math.abs(exits.reduce((a,e)=>a+e.friction,0)-r.costUSD)<.001);
  }
});
test('no synthetic gains from flat prices and no missing bars',()=>{
  const data=fixture(()=>100);
  const result=run(data);
  assert.ok(result.rows.every(r=>r.netPct<=0));
  assert.equal(result.rows.at(-1).closed,2);
  data.series['BTC-USD'].splice(420,1);
  assert.throws(()=>run(data),/Incomplete/);
});

test('confirmation study validates the entire 220-day warm-up before scoring a breakout',()=>{
  for(const [day,patch] of [[242,{time:Date.UTC(2017,10,1)}],[242,{high:0}],[311,{open:0}],[336,{complete:false}]]){
    const data=fixture();
    Object.assign(data.series['ETH-USD'][day],patch);
    assert.throws(()=>run(data),/history/i);
  }
});

test('passive round trips with equal all-in cost and proceeds produce flat journal events',()=>{
  const input=fixture(()=>2);
  for(const rows of Object.values(input.series)){
    Object.assign(rows.find(b=>b.time===Date.parse('2017-09-02')),{open:.993006,low:.99});
    rows.find(b=>b.time===Date.parse('2021-08-31')).open=1.007006;
  }
  const {rows,events}=run(input);
  const passive=rows.find(r=>r.rule==='passive');
  assert.deepEqual([passive.closed,passive.wins,passive.losses],[2,0,0]);
  const exits=events.filter(e=>e.rule==='passive'&&e.type==='exit');
  assert.ok(exits.every(e=>e.result==='flat'&&e.pnl===0));
});
