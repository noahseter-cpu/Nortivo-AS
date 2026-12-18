import test from 'node:test';
import assert from 'node:assert/strict';
import { stockPortfolio,stockStudyEligible,previousSession,replayStockDay } from '../netlify/product/stock-day-replay.mjs';
import { forecastSession,fitPrior,predictionMetrics } from '../netlify/product/stock-day-forecast.mjs';
import { allow } from '../netlify/product/research-rules/stock-filter.mjs';
const bar=(close=100)=>({open:close,high:close+.5,low:close-.5,close,volume:30});
const series=(n=390)=>Array.from({length:n},()=>bar());
function sample(n=390) {
  const prior=previousSession(series());
  return {stock:series(n),spy:series(n),qqq:series(n),prev:{stock:prior,spy:prior,qqq:prior}};
}
const setup=ctx=>ctx.stock.length===16?{stop:99,target:102}:null;
test('stock replay gives only the completed prefix and leaves an execution delay',()=>{
  const s=sample(), lengths=[];
  s.stock[16]=bar(120);
  const r=replayStockDay(s,ctx=>{lengths.push(ctx.stock.length);return setup(ctx);},10000);
  assert.equal(r.buy,17);assert.equal(r.price,100);assert.equal(r.sell,385);
  assert.equal(lengths.at(-1),16);
  assert.equal(r.shares,99);
  assert.ok(Math.abs(r.pnl+3.96)<1e-9);
});
test('stop precedes ambiguous target and a gap below stop fills at the lower open',()=>{
  const s=sample();
  Object.assign(s.stock[17],{high:103,low:98});
  assert.equal(replayStockDay(s,setup,500).exit,99);
  s.stock[17]=bar();s.stock[18]=bar(94);
  assert.equal(replayStockDay(s,setup,500).exit,94);
  s.stock[17]=bar(98);
  assert.equal(replayStockDay(s,setup,500).reason,'opening-gap');
});
test('incomplete stock sessions cannot manufacture trades',()=>{
  const s=sample();
  s.stock[23]=null;
  assert.equal(replayStockDay(s,setup,500).gap,true);
  assert.equal(previousSession(s.stock),null);
  s.stock[4]=null;
  assert.equal(replayStockDay(s,setup,500).reason,'incomplete-prefix');
  assert.equal(replayStockDay(sample(210),setup,500).sell,205);
  assert.throws(()=>stockPortfolio([{},{}],['QQQ'],'breakout'));
});
test('index alignment waits for both completed five-minute closes',()=>{
  const s=sample();
  s.spy.length=s.qqq.length=14;
  s.spy[9]=bar(101);s.qqq[13]=bar(102);
  assert.equal(allow(s),false);
  s.qqq[9]=bar(101);assert.equal(allow(s),true);
});
test('future candle changes switch outcome without changing the prior probability or trade',()=>{
  const today={date:'2026-07-01',bars:{A:series()},spy:series(),qqq:series()};
  const prior={...structuredClone(today),date:'2026-06-30'};
  const history=Array.from({length:31},(_,i)=>({date:prior.date,x:[1,1,0,0,1,1,0,.5,.2],shares:3,pnl:i%2?5:-1}));
  const predict=()=>forecastSession(today,prior,['A'],fitPrior(history,today.date))[0];
  today.bars.A[15]=bar(101);today.bars.A[17]=bar(101);today.bars.A[18]=bar(104);
  const first=predict();
  today.bars.A[18]=bar(97);
  const second=predict();
  assert.ok(first.pnl>0&&second.pnl<0);
  for(const key of ['prob','asOf','x','signal','buy','price','accepted'])assert.deepEqual(first[key],second[key]);
  assert.throws(()=>fitPrior(history,prior.date),/future label/);
  assert.equal(predictionMetrics([first,second]).verified,2);
});

test('an unverified opening benchmark exit remains in the ledger without a verified win',()=>{
  const session=date=>({date,bars:{A:series()},spy:series(),qqq:series()});
  const days=[session('2026-03-27'),session('2026-03-30')];
  days[1].bars.A[385]={...bar(110),close:NaN};
  const {journal,summary}=stockPortfolio(days,['A'],'hold');
  assert.equal(journal[0].sell,385);
  assert.equal(journal[0].exit,110);
  assert.ok(summary.net>0);
  assert.equal(summary.missing,1);
  assert.deepEqual(summary.verified,{trades:0,wins:0,net:0});
});

test('stock replay cannot skip a sparse waiting minute or ignore a damaged gap-stop open',()=>{
  const s=sample();
  delete s.stock[16];
  assert.equal(replayStockDay(s,setup,500).reason,'missing-fill');
  s.stock[16]=bar();
  s.stock[19]=null;
  s.stock[20]={open:80,volume:0};
  const result=replayStockDay(s,setup,500);
  assert.deepEqual([result.sell,result.exit,result.gap],[20,80,true]);
});

test('probability scores, model learning and comparisons exclude uncertain wins and losses together',()=>{
  const day='2026-03-27';
  const row={date:day,shares:1,pnl:3,prob:.75,baseline:.5,accepted:true,agree:true,x:[1,1,0,0,1,1,0,.5,.2]};
  const rows=[row,{...row,gap:true,pnl:99},{...row,uncertain:true,pnl:-15}];
  const result=predictionMetrics(rows);
  assert.equal(result.verified,1);
  assert.equal(result.gap,2);
  assert.equal(result.brier,.0625);
  for(const bucket of ['all','aligned','accepted']){
    assert.equal(result[bucket].trades,1);
    assert.equal(result[bucket].net,3);
    assert.equal(result.raw[bucket].trades,3);
    assert.equal(result.raw[bucket].net,87);
  }
  assert.equal(fitPrior(rows,'2026-03-30').count,1);
  assert.equal(predictionMetrics(rows.slice(1)).brier,null);
});

test('a profitable variant with an estimated fill cannot qualify a stock study',()=>{
  const clean={trades:31,missing:0,drawdownPct:3,withoutBest:21,net:27};
  const scenarios=[clean,clean,clean,clean];
  assert.equal(stockStudyEligible('breakout',...scenarios),true);
  for(let i=0;i<scenarios.length;i++)
    assert.equal(stockStudyEligible('breakout',...scenarios.with(i,{...clean,missing:1})),false);
});

test('an unsorted training sample cannot hide a future label behind an older final row',()=>{
  const row={shares:1,pnl:3,x:[1,1,0,0,1,1,0,.5,.2]};
  const history=['2026-03-31','2026-03-27'].map(date=>({...row,date}));
  const model=fitPrior(history,'2026-04-01');
  const day=date=>({date,bars:{A:series()},spy:series(),qqq:series()});
  assert.throws(()=>forecastSession(day('2026-03-30'),day('2026-03-27'),['A'],model),/Out-of-order/);
  assert.equal(model.asOf,'2026-03-31');
  for(const date of ['2026-02-31',undefined])
    assert.throws(()=>fitPrior([{...row,date}],'2026-04-01'),/date/i);
});

test('unresolved forecasts count toward gaps, never toward losses, calibration or the raw fill count',()=>{
  const row={reason:'missing-fill',shares:0,pnl:0,gap:true,accepted:true,prob:.9,baseline:.5};
  const r=predictionMetrics([row,{reason:'no-setup',shares:0,pnl:0}]);
  assert.deepEqual([r.gap,r.verified,r.raw.all.trades,r.brier],[1,0,0,null]);
});

test('a signal based on an incomplete bar cannot enter the forecast or skip the gap count',()=>{
  const d=sample();
  d.stock[15].complete=false;
  const result=replayStockDay(d,setup,500);
  assert.equal(result.shares,0);
  assert.equal(predictionMetrics([result]).gap,1);
});

test('a damaged holding interval cannot be reported as verified in a buy and hold benchmark',()=>{
  const days=['2026-03-27','2026-03-30'].map(date=>({date,bars:{A:series()},spy:series(),qqq:series()}));
  days[1].bars.A[77]=null;
  days[1].bars.A[385]=bar(110);
  const {summary}=stockPortfolio(days,['A'],'hold');
  assert.equal(summary.wins,1);
  assert.equal(summary.verified.trades,0);
  assert.equal(summary.missing,1);
});

test('a missing stock profit or non-finite feature must not become a negative training label',()=>{
  const valid={date:'2026-03-27',shares:2,pnl:3,x:Array(9).fill(0)};
  for(const bad of [{pnl:undefined},{pnl:NaN},{x:[1]},{x:[...valid.x.slice(1),Infinity]}]){
    assert.throws(()=>fitPrior([{...valid,...bad}],'2026-03-30'));
  }
});

test('forecast metrics refuse malformed realized outcomes and invalid probability scores',()=>{
  const r={shares:1,pnl:2,prob:.7,baseline:.5};
  for(const bad of [{pnl:undefined},{pnl:NaN},{prob:null},{baseline:1.1},{prob:-.01}]){
    assert.throws(()=>predictionMetrics([{...r,...bad}]));
  }
});

test('momentum needs an observable prior VWAP and an actual close above the opening range',()=>{
  const days=['2026-03-27','2026-03-30'].map(date=>({date,bars:{A:series()},spy:series(),qqq:series()}));
  const today=days[1];
  for(const index of [today.spy,today.qqq])index.fill(bar(102),9);
  const stock=today.bars.A;
  for(let i=0;i<35;i++)stock[i].volume=0;
  stock.fill(bar(101),35,39);
  stock.fill(bar(102),39);
  stock[43]=bar(110);
  const summary=()=>stockPortfolio(days,['A'],'momentum').summary;
  assert.equal(summary().verified.trades,0);
  stock[34]=bar(101);
  stock[33]=bar();
  assert.equal(summary().verified.wins,1);
});
