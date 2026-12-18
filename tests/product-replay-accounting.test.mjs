import test from 'node:test';
import assert from 'node:assert/strict';
import {simulateAccount} from '../netlify/product/paper-account.mjs';
import {trainIntraday,learnPrior} from '../netlify/product/intraday-training.mjs';
import {stockStudyEligible,stockPortfolio,replayStockDay} from '../netlify/product/stock-day-replay.mjs';
import {backtestStrategy} from '../netlify/product/execution-strategy.mjs';
import {replay} from '../netlify/product/crypto-replay.mjs';

const bar=(p=100)=>({open:p,high:p+.01,low:p-.01,close:p,volume:5000});
const tape=()=>Array.from({length:390},()=>bar());
const day=86400000;
const dates=Array.from({length:30},(_,i)=>new Date(Date.parse('2026-03-02')+day*i))
  .filter(d=>d.getUTCDay()%6).map(d=>d.toISOString().slice(0,10));

function accountFixture({volume=0,skipFirst=false,exit=131,target=100.31}={}){
  const days=['2026-03-27','2026-03-30','2026-03-31'].map(date=>({date,symbol:'AAPL',bars:tape()}));
  days[1].bars[0]=bar(99);
  days[1].bars[17]={...bar(),high:100,low:100,volume};
  days[1].bars[18]=bar(exit);
  days[2].bars[18]=bar(101);
  const idea=xs=>{
    const first=xs[0].open===99;
    if(xs.length!==16||(skipFirst&&first))return null;
    return {stop:98,target:first?130:target};
  };
  const sessions=days.slice(1).map(({date,bars},i)=>({
    date,previousDate:days[i].date,bars:{AAPL:bars},previous:{AAPL:days[i].bars},
  }));
  const paper=simulateAccount(days,idea,{market:'stocks'});
  const training=trainIntraday(sessions,{test:idea},{market:'stocks'});
  const stats=learnPrior({test:training.accounts.test},'2026-04-01').stats[0];
  return {paper,training,stats};
}

test('only a verified gain can fund an otherwise cost-vetoed trade and training label',()=>{
  const flat=accountFixture({skipFirst:true}),valid=accountFixture({volume:5000});
  assert.equal(flat.paper.journal[1].reason,'cost-veto');
  assert.equal(flat.training.accounts.test[1].reason,'cost-veto');
  assert.equal(valid.paper.verified.trades,2);
  assert.equal(valid.stats.n,2);
  const {paper,training,stats}=accountFixture();
  assert.equal(paper.trades,2);
  assert.ok(paper.journal[1].before>907&&paper.journal[1].pnl>0);
  assert.deepEqual(paper.verified,{trades:0,wins:0,net:0});
  for(const key of ['test','adaptive']){
    assert.equal(training.results[key].trades,2);
    assert.deepEqual(training.results[key].verified,paper.verified);
    assert.equal(training.accounts[key][1].verifiedFill,null);
  }
  assert.equal(stats.n,0);
});

test('a qualifying later ticket uses independent cash and return after an estimated profit or loss',()=>{
  const clean=accountFixture({skipFirst:true,target:101});
  for(const exit of [97,131]){
    const {paper,training,stats}=accountFixture({exit,target:101});
    assert.notEqual(paper.journal[1].before,700);
    assert.equal(paper.journal[1].verifiedFill.before,700);
    assert.deepEqual(paper.verified,clean.paper.verified);
    assert.equal(paper.verified.trades,1);
    assert.deepEqual(training.results.adaptive.verified,clean.training.results.adaptive.verified);
    assert.deepEqual(stats,clean.stats);
    assert.equal(stats.n,1);
  }
});

test('legacy rows without separate sizing do not carry unverified capital into learning',()=>{
  const history=dates.slice(0,3).map(date=>({date,before:700,shares:1,net:50}));
  history[1].uncertain=true;
  history[2].before=800;
  assert.equal(learnPrior({v1:history},dates[3]).stats[0].n,1);
});

function study({missing,exit=104,unverified=false}={}){
  const sessions=dates.map(date=>{
    const stock=tape();
    for(let i=15;i<19;i++)stock[i]=bar(101);
    stock[19]=bar(104);
    return {date,bars:{AAPL:stock},spy:tape(),qqq:tape()};
  });
  sessions.at(-1).bars.AAPL[19]=bar(exit);
  if(missing)sessions.at(-1).bars.AAPL[missing]=null;
  if(unverified)sessions[1].bars.AAPL[17].volume=0;
  const runs=[{},{bps:4},{lag:3},{lag:3,bps:4}].map(o=>stockPortfolio(sessions,['AAPL'],'breakout',o));
  const eligible=stockStudyEligible('breakout',...runs.map(r=>r.summary));
  return {eligible,runs};
}

test('a missing entry, waiting minute or delayed entry cannot qualify an incomplete stock study',()=>{
  assert.equal(study().eligible,true);
  const observed=study({exit:94});
  assert.ok(observed.runs[0].summary.drawdownPct>5);
  assert.equal(observed.eligible,false);
  for(const minute of [16,17,18]){
    const {eligible,runs}=study({missing:minute,exit:94});
    const run=runs[minute===18?2:0];
    assert.equal(run.journal.at(-1).reason,'missing-fill');
    assert.equal(run.journal.at(-1).shares,0);
    assert.equal(run.summary.trades,20);
    assert.equal(run.summary.missing,1);
    assert.equal(eligible,false);
  }
});

test('verified stock allocations omit the proceeds of estimated fills',()=>{
  const {runs}=study({unverified:true});
  for(const {journal,summary} of runs.slice(0,2)){
    assert.ok(journal[0].gap&&journal[0].pnl>0);
    assert.equal(journal[1].verifiedFill.shares,98);
    assert.ok(journal[1].shares>journal[1].verifiedFill.shares);
    assert.equal(summary.verified.trades,20);
  }
});

function crossover(fee){
  const bars=[41,40,40,42,30,30,30,30].map((close,i)=>({time:dates[i],open:i===4?40:close,close}));
  return backtestStrategy(bars,{fast:2,slow:3,quantity:1},{initialCash:100,fee,slippageBps:0,now:Date.parse('2026-04-01')});
}
test('reserve both commissions at entry without paying an exit commission on an open position',()=>{
  const result=crossover(30);
  assert.equal(result.endingEquity,30);
  assert.equal(result.risk.feesPaid,60);
  assert.equal(result.benchmark.endingEquity,60);
  assert.equal(result.stress.skippedBuys,1);
  for(const fee of [30.00000001,60]){
    const skipped=crossover(fee);
    assert.equal(skipped.risk.skippedBuys,1);
    assert.equal(skipped.endingEquity,100);
    assert.equal(skipped.risk.feesPaid,0);
    assert.equal(skipped.risk.maxDrawdownPercent,0);
    assert.equal(skipped.benchmark,null);
  }
});

test('weekly crypto forecasts require aligned warm-up and in-sample days for each asset',()=>{
  const start=Date.parse('2021-09-01'),anchor=Date.parse('2022-03-01');
  const series=Object.fromEntries(['BTC-USD','ETH-USD','SOL-USD'].map(p=>[p,Array.from({length:560},(_,i)=>{
    const time=start+i*day;
    return {time,open:100,close:p==='ETH-USD'&&time>=anchor?120:100};
  })]));
  const events=[];
  const run=input=>replay({series:input},{through:'training',emit:e=>events.push(e)});
  run(series);
  assert.equal(events[0].decisions['ETH-USD'].aboveMeanPct,0);
  for(const pair of Object.keys(series))for(const offset of [-1,30]){
    const broken=structuredClone(series);
    broken[pair].splice((anchor-start)/day+offset,1);
    events.length=0;
    assert.throws(()=>run(broken),/Misaligned daily history/);
    assert.equal(events.length,0);
  }
});

function bracketReplay({price=100,target=103,exit=105,minute=385,bps=2}={}){
  const prior=tape(),bars=Array.from({length:390},()=>bar(price));
  bars[minute]=bar(exit);
  const signal=xs=>xs.length===16?{stop:price-1,target}:null;
  const first='2026-03-27',date='2026-03-30';
  const paper=simulateAccount([{symbol:'A',date:first,bars:prior},{symbol:'A',date,bars}],signal,{market:'stocks'});
  const trainer=trainIntraday([{date,previousDate:first,bars:{A:bars},previous:{A:prior}}],{v1:signal},{market:'stocks'});
  const stock=replayStockDay({stock:bars,spy:prior,qqq:prior,prev:{stock:{},spy:{},qqq:{}}},ctx=>signal(ctx.stock),700,{bps});
  return {paper,trainer,stock};
}

test('the last scheduled open cannot improve a resting target, and a worse gap remains a loss',()=>{
  for(const minute of [384,385])for(const [exit,expected] of [[105,103],[95,95]]){
    const {paper,trainer,stock}=bracketReplay({exit,minute});
    assert.deepEqual([paper.journal[0].price,trainer.accounts.v1[0].exit,stock.exit],[expected,expected,expected]);
  }
});

test('a fractional ticket must clear both fixed fees without mistaking machine noise for profit',()=>{
  // Exact cost-neutral exit. Price = 0.35 * 698 * 0.9998, exit = 0.35 * 700 * 1.0002.
  for(const tick of [-1e-8,0,1e-8]){
    const {paper,trainer}=bracketReplay({price:244.25114,target:245.049+tick,exit:246,minute:18});
    assert.equal(paper.trades,Number(tick>0));
    assert.equal(trainer.results.v1.trades,Number(tick>0));
  }
  const {paper,trainer}=bracketReplay({price:244.25114,target:250,exit:245.049});
  for(const book of [paper,trainer.results.v1,trainer.results.adaptive]){
    assert.equal(book.trades,1);
    assert.deepEqual([book.wins,book.net,book.verified.wins,book.verified.net],[0,0,0,0]);
  }
});

test('stock cost screen and realized winners agree at the exact spread boundary',()=>{
  const price=4.999,exit=5.001;
  for(const tick of [-1e-8,0,1e-8]){
    const {stock}=bracketReplay({price,target:exit+tick,exit:5.2,minute:18});
    assert.equal(stock.shares>0,tick>0);
    assert.equal(Math.sign(bracketReplay({price,target:6,exit:exit+tick}).stock.pnl),Math.sign(tick));
  }
});

test('a missing decision prefix or prior session cannot leave a winning study qualified',()=>{
  const {eligible,runs}=study({missing:8});
  assert.equal(runs[0].journal.at(-1).reason,'incomplete-prefix');
  assert.equal(runs[0].summary.missing,1);
  assert.equal(eligible,false);
  const sessions=dates.map(date=>({date,bars:{AAPL:tape()},spy:tape(),qqq:tape()}));
  sessions[0].qqq[350]=null;
  const prior=stockPortfolio(sessions,['AAPL'],'breakout');
  assert.equal(prior.journal[0].reason,'missing-previous');
  assert.equal(prior.summary.missing,1);
});

test('an unfinished exit cannot become a verified winner in any of the three intraday replays',()=>{
  const prev='2026-03-27',date='2026-03-30',bars=tape(),prior=tape();
  bars[19]={...bar(110),complete:false};
  const rule=xs=>xs.length===16?{stop:98,target:105}:null;
  const paper=simulateAccount([{date:prev,symbol:'A',bars:prior},{date,symbol:'A',bars}],rule,{market:'stocks'});
  const trainer=trainIntraday([{date,previousDate:prev,bars:{A:bars},previous:{A:prior}}],{v1:rule},{market:'stocks'});
  const stock=replayStockDay({stock:bars,spy:prior,qqq:prior,prev:{stock:{},spy:{},qqq:{}}},ctx=>rule(ctx.stock),700);
  for(const trade of [paper.journal[0],trainer.accounts.v1[0],stock])assert.equal(trade.sell,19);
  assert.deepEqual([paper.verified.wins,trainer.results.v1.verified.wins,stock.gap],[0,0,true]);
  assert.equal(learnPrior({v1:trainer.accounts.v1},'2026-03-31').stats[0].n,0);
});

test('a provisional signal bar is never shown as complete to a stock or crypto intraday rule',()=>{
  for(const market of ['stocks','crypto']){
    const date='2026-03-30',previousDate=market==='stocks'?'2026-03-27':'2026-03-29';
    const bars=tape().slice(0,market==='stocks'?390:96),prior=structuredClone(bars);
    bars[15].complete=false;
    const rule=xs=>xs.length===16?{stop:98,target:105}:null;
    const paper=simulateAccount([{date:previousDate,symbol:'A',bars:prior},{date,symbol:'A',bars}],rule,{market});
    const trainer=trainIntraday([{date,previousDate,bars:{A:bars},previous:{A:prior}}],{v1:rule},{market});
    assert.deepEqual([paper.trades,trainer.results.v1.trades],[0,0]);
  }
});

test('the adaptive selector rejects undated, impossible or duplicate training days and impossible balances',()=>{
  const good={date:'2026-03-27',shares:1,net:3,before:700};
  for(const bad of [{date:undefined},{date:'2026-02-31'},{before:0},{net:NaN}]){
    assert.throws(()=>learnPrior({v1:[{...good,...bad}]},'2026-03-30'));
  }
  assert.throws(()=>learnPrior({v1:[good,good]},'2026-03-30'));
  assert.throws(()=>learnPrior({v1:[good]},'2026-04-31'));
});

test('a nonexistent prior date cannot alias a subsequent March session',()=>{
  const date='2026-03-04',previousDate='2026-02-31',bars=tape();
  assert.throws(()=>trainIntraday([{date,previousDate,bars:{A:bars},previous:{A:bars}}],{v1:()=>null},{market:'stocks'}));
  assert.throws(()=>simulateAccount([previousDate,date].map(date=>({date,bars,symbol:'A'})),()=>null,{market:'stocks'}));
  assert.throws(()=>stockPortfolio([previousDate,date].map(date=>({date,bars:{A:bars},spy:bars,qqq:bars})),['A'],'hold'));
});
