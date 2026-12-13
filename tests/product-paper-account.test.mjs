import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulateAccount } from '../netlify/product/paper-account.mjs';
const day=(date,n=390)=>({date,symbol:'EX',bars:Array.from({length:n},()=>({open:100,high:101,low:99,close:100,volume:5}))});
const signal=t=>t.length===2?{stop:95,target:108}:null;
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-8);
test('a $700 run reserves two fixed fees and carries actual net cash between sessions',()=>{
  const market='stocks',records=[];
  const r=simulateAccount([day('2026-04-01'),day('2026-04-02'),day('2026-04-03')],signal,{market,record:e=>records.push(e)});
  assert.equal(r.initial,700);assert.equal(r.fees,4);assert.equal(r.trades,2);
  assert.equal(r.journal[0].buy,3);assert.equal(r.journal[0].sell,385);
  close(r.journal[0].units,698/100.02);
  close(r.journal[1].units,(r.journal[0].balance-2)/100.02);
  close(r.balance,700-4-r.slippage);assert.equal(records.map(x=>x.type).join(','),'decision,outcome,decision,outcome');
});
test('no fee when profit target cannot clear costs or when signal abstains',()=>{
  const base=[day('2026-08-15',96),day('2026-08-16',96)];
  for(const rule of [()=>null,()=>({stop:98,target:100.1})]){
    const r=simulateAccount(base,rule,{market:'crypto'});
    assert.equal(r.balance,700);assert.equal(r.fees,0);
  }
});
test('bad crypto gap cannot create negative cash or an automatic refill',()=>{
  const dates=[day('2026-08-15',96),day('2026-08-16',96),day('2026-08-17',96)];
  dates[1].bars[4]={open:.01,high:.02,low:.01,close:.01,volume:10};
  const r=simulateAccount(dates,signal,{market:'crypto'});
  assert.ok(r.exhausted&&r.balance>=0&&r.balance<2);
  assert.equal(r.fees,2);assert.equal(r.journal[1].reason,'exhausted');
});
test('future bars change profit but cannot change signal or its fill',()=>{
  const series=[day('2026-04-01'),day('2026-04-02')];
  const logs=[];
  for(const price of [110,90]){
    series[1].bars[4]={open:price,high:price,low:price,close:price,volume:1};
    const row=[];
    simulateAccount(series,(bars,prior)=>{
      assert.ok(Object.isFrozen(bars)&&Object.isFrozen(prior));assert.equal(prior[0].time,undefined);return signal(bars);
    },{market:'stocks',record:e=>row.push(e)});
    logs.push(row);
  }
  assert.deepEqual(logs[0][0],logs[1][0]);
  assert.ok(logs[0][1].pnl>0&&logs[1][1].pnl<0);
});

test('a provisional crypto exit retains the scheduled opening price and is excluded from verified results',()=>{
  for(const issue of [{volume:0},{volume:undefined},{close:NaN}]){
    const days=[day('2026-08-15',96),day('2026-08-16',96)];
    days[1].bars[95]={open:105,high:106,low:104,close:105,volume:5,...issue};
    const result=simulateAccount(days,signal,{market:'crypto'});
    assert.equal(result.journal[0].sell,95);
    assert.equal(result.journal[0].price,105);
    assert.ok(result.net>0);
    assert.equal(result.uncertain,1);
    assert.deepEqual(result.verified,{trades:0,wins:0,net:0});
  }
});

test('paper stress after a missing minute captures the first known open even without a closing mark',()=>{
  const days=[day('2026-04-01'),day('2026-04-02')];
  days[1].bars[5]=null;
  days[1].bars[6]={open:72,close:NaN};
  const result=simulateAccount(days,signal,{market:'stocks'});
  assert.equal(result.journal[0].price,72);
  assert.equal(result.journal[0].sell,6);
  assert.equal(result.uncertain,1);
  assert.equal(result.verified.trades,0);
});
