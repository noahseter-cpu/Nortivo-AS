import test from 'node:test';
import assert from 'node:assert/strict';
import {trainIntraday,learnPrior} from '../netlify/product/intraday-training.mjs';

const make=(n=390,p=100)=>Array.from({length:n},()=>({open:p,low:p-.1,high:p+.1,close:p,volume:400}));
function example(){
  return {date:'2026-03-30',previousDate:'2026-03-27',bars:{A:make(),Z:make(390,101)},previous:{A:make(),Z:make()}};
}
const rule=bars=>bars.length>=(bars[0].open===101?2:3)?{stop:98,target:110}:null;
const run=(d,opts={})=>trainIntraday([d],{v1:rule},{market:'stocks',...opts});
const events=r=>r.log[0].events.filter(x=>x.key==='adaptive');
test('one market clock, first qualifying name, no future fields or mutation, delayed orders',()=>{
  const d=example(),times=[],log=[];
  const strategy=(bars,prior,clock)=>{
    assert.ok([bars,bars[0],prior,prior[0],clock].every(Object.isFrozen));
    assert.deepEqual(Object.keys(bars[0]),['open','high','low','close','volume']);
    times.push(clock.at);
    return rule(bars);
  };
  const result=trainIntraday([d],{v1:strategy},{market:'stocks',record:e=>log.push(e)});
  const [decision,fill,exit]=events(result);
  assert.deepEqual(times,['2026-03-30T13:31:00.000Z','2026-03-30T13:31:00.000Z','2026-03-30T13:32:00.000Z','2026-03-30T13:32:00.000Z']);
  assert.equal(decision.symbol,'Z');
  assert.equal(decision.at,times.at(-1));
  assert.equal(decision.earliestFill,'2026-03-30T13:33:00.000Z');
  assert.equal(fill.at,decision.earliestFill);
  assert.equal(exit.at,'2026-03-30T19:55:00.000Z');
  assert.equal(result.results.adaptive.fees,2);
  assert.ok(fill.shares*fill.price*1.0002<=698.0000001);
  assert.ok(log.every((x,i)=>!i||x.at>=log[i-1].at));
  assert.equal(events(run(d,{delayed:true}))[1].at,'2026-03-30T13:34:00.000Z');
});
test('changing the future cannot change a decision or a known opening fill',()=>{
  const d=example(),baseline=events(run(d));
  d.bars.Z[3].low=10;d.bars.Z[3].high=160;
  const adverse=events(run(d));
  assert.deepEqual(adverse.slice(0,2),baseline.slice(0,2));
  assert.equal(adverse[2].reason,'stop');
  assert.equal(adverse[2].observed,'bar-close');
  assert.equal(adverse[2].at,'2026-03-30T13:34:00.000Z');
  d.bars.Z[3].close=NaN;
  const corrupted=run(d);
  assert.deepEqual(events(corrupted).slice(0,2),baseline.slice(0,2));
  assert.equal(corrupted.results.adaptive.uncertain,1);
  assert.equal(corrupted.results.adaptive.fees,2);
  assert.equal(events(corrupted)[2].reason,'unobserved');
  const timed=example();timed.bars.Z[385].low=NaN;
  assert.deepEqual(events(run(timed)),baseline);
});
test('a gap during the processing bar cancels even the last allowed entry for free',()=>{
  const d=example();d.bars.A[299]=null;
  const signal=b=>b.length===299?{stop:95,target:115}:null;
  const r=trainIntraday([d],{v1:signal},{market:'stocks'});
  assert.equal(events(r)[0].symbol,'A');
  assert.equal(events(r)[1].reason,'entry-gap');
  assert.equal(r.results.adaptive.fees,0);
  assert.equal(r.results.adaptive.balance,700);
});
test('cash or a learned choice depends on closed, certain earlier rows only',()=>{
  const past=[0,1,2,3,4].map(i=>({date:'2026-04-0'+(i+1),shares:1,net:-3,before:700}));
  const day='2026-04-06',good=past.map(x=>({...x,net:2}));
  assert.equal(learnPrior({a:past,b:good},day).choice,'b');
  assert.equal(learnPrior({a:past,b:good.map(x=>({...x,uncertain:true}))},day).choice,'cash');
  assert.equal(learnPrior({a:past},day).choice,'cash');
  assert.throws(()=>learnPrior({a:past},past.at(-1).date),/Unsettled/);
});
test('walk forward without resetting the wallet, keep running shadow versions on cash days',()=>{
  const dates=['2026-03-27','2026-03-30','2026-03-31','2026-04-01','2026-04-02','2026-04-06','2026-04-07','2026-04-08'];
  const series=dates.slice(1).map((date,i)=>({...example(),date,previousDate:dates[i]}));
  const r=trainIntraday(series,{v1:rule},{market:'stocks'});
  assert.deepEqual(r.log.map(x=>x.choice),['v1','v1','v1','v1','v1','cash','cash']);
  assert.equal(r.results.v1.trades,7);
  assert.equal(r.results.adaptive.trades,5);
  assert.equal(r.results.adaptive.fees,10);
  assert.ok(r.results.adaptive.net<-10);
  assert.equal(r.accounts.adaptive[4].balance,r.accounts.adaptive[6].balance);
  assert.equal(r.accounts.adaptive[0].balance,r.accounts.adaptive[1].before);
  assert.ok(r.accounts.adaptive[1].shares<r.accounts.adaptive[0].shares);
});
test('calendar enforces adjacent sessions, prior dates, DST, early close and crypto intervals',()=>{
  const d=example();
  assert.throws(()=>run({...d,previousDate:d.date}),/prior/);
  assert.throws(()=>run({...d,previousDate:'2026-03-26'}),/prior/);
  assert.throws(()=>run({...d,previousDate:'2026-03-29'}),/prior/);
  const early=run({date:'2026-11-27',previousDate:'2026-11-25',bars:{A:make(210)},previous:{A:make()}});
  assert.equal(events(early)[2].at,'2026-11-27T17:55:00.000Z');
  const c=trainIntraday([{date:'2026-11-27',previousDate:'2026-11-26',bars:{X:make(96)},previous:{X:make(96)}}],{v1:rule},{market:'crypto'});
  assert.equal(events(c)[0].at,'2026-11-27T00:45:00.000Z');
  assert.equal(events(c)[1].at,'2026-11-27T01:00:00.000Z');
  assert.equal(events(c)[2].at,'2026-11-27T23:45:00.000Z');
});

test('zero-volume opening exits are marked uncertain at close and never become training labels',()=>{
  const d=example();
  d.bars.Z[4]=make(1,112)[0];
  const baseline=run(d);
  assert.equal(baseline.results.adaptive.verified.wins,1);
  d.bars.Z[4].volume=0;
  const replay=run(d);
  assert.deepEqual(events(replay),events(baseline));
  assert.equal(replay.accounts.adaptive[0].exit,110);
  assert.equal(replay.results.adaptive.uncertain,1);
  assert.deepEqual(replay.results.adaptive.verified,{trades:0,wins:0,net:0});
  assert.equal(learnPrior({v1:replay.accounts.v1},'2026-03-31').stats[0].n,0);
});
