import test from 'node:test';
import assert from 'node:assert/strict';
import {STRATEGIES,advancePaper,compareCrypto,initialLedger,paperConfig,evaluateSpot,screened,results} from '../netlify/product/crypto-engine.mjs';
const start=Date.UTC(2026,11,1), step=3600000;
function bar(i,price=100){
  return {time:start+i*step,open:price,high:price+1,low:price-1,close:price,volume:1000};
}
function dataset(n=255){
  const bars=Array.from({length:n},(_,i)=>bar(i,100+i/8+2*Math.sin(i/3)));
  return {bars,intervalMs:step,interval:'1h',pair:'BTC-USD',source:'fixture'};
}
const now=start+300*step;
const zero=paperConfig({feeBps:0,slippageBps:0});
const enter={signal:'entry',atr:2,close:100,exit:false};
test('spot limits cannot be weakened with unsupported modes, leverage or malformed values',()=>{
  for(const c of [{initialCash:Infinity},{maxExposurePct:101},{riskBps:0},{maxDrawdownPct:50},{feeBps:-1},{slippageBps:'1'},{leverage:2},{live:true},null]){
    assert.throws(()=>paperConfig(c),{code:'INVALID_SIMULATION'});
  }
});
test('entry size respects risk and purchase costs, and uses the following open',()=>{
  const s=initialLedger(zero);
  advancePaper(s,zero,enter,bar(1,101));
  assert.equal(s.position.qty,12.5);
  assert.equal(s.position.stop,97);
  assert.equal(s.fills[0].price,101);
  assert.equal(s.equity,zero.initialCash);
  const capped=paperConfig({maxExposurePct:5,feeBps:50,slippageBps:25});
  const c=initialLedger(capped);
  advancePaper(c,capped,enter,bar(1));
  assert.ok(c.cash>=9500&&c.cash<9500.01);
  assert.ok(c.equity<capped.initialCash);
  assert.ok(c.fees>0&&c.slippage>0);
  assert.equal(c.fills[0].price,100.25);
  assert.ok(c.position.qty*(100.25*1.005-96*.9975*.995)<=50);
});
test('gap through the stop realizes the worse fill and freezes subsequent entries',()=>{
  const cfg=paperConfig({feeBps:0,slippageBps:0,maxDrawdownPct:1});
  const s=initialLedger(cfg);
  advancePaper(s,cfg,enter,bar(1));
  advancePaper(s,cfg,enter,bar(2,85));
  assert.equal(s.fills[1].price,85);
  assert.equal(s.fills[1].reason,'gap_stop');
  assert.equal(s.halted,true);
  assert.equal(s.position,null);
  const frozen=structuredClone(s);
  for(let i=3;i<15;i++)advancePaper(s,cfg,enter,bar(i,100));
  assert.deepEqual(s,frozen);
});
test('bar close cannot ratchet its own stop before the earlier intrabar low',()=>{
  const s=initialLedger(zero);
  advancePaper(s,zero,enter,{...bar(1),high:118,close:114,low:97});
  assert.equal(s.fills.length,1);
  assert.equal(s.position.stop,110);
  advancePaper(s,zero,enter,{...bar(2,114),low:105});
  assert.equal(s.fills[1].price,110);
  assert.equal(s.closedTrades,1);
  assert.equal(results(s,zero).winRatePct,100);
});
test('breakout excludes its signal bar from the channel and requires volume',()=>{
  const bars=Array.from({length:60},(_,i)=>bar(i,100+i*.2));
  bars[59]={...bar(59,112),high:114,close:113,volume:1400};
  const signal=evaluateSpot(bars,59,'breakout');
  assert.equal(signal.signal,'entry');
  assert.equal(signal.channel,bars[58].high);
  bars[59].volume=1100;
  assert.equal(evaluateSpot(bars,59,'breakout').signal,'wait');
  bars[59].volume=100;
  assert.equal(evaluateSpot(bars,59,'breakout').veto,'low_volume');
});
test('friction veto leaves exits intact and uses the mean gap for reversals',()=>{
  const signal={...enter,mean:100.25};
  const rule=screened(signal,'reversion',paperConfig());
  assert.equal(rule.veto,'costs');assert.equal(rule.signal,'wait');
  assert.equal(rule.cost.scalePct,.25);assert.ok(rule.cost.breakEvenPct>1.4);
  assert.equal(screened(signal,'trend',paperConfig()).signal,'entry');
  assert.equal(screened({...signal,exit:true},'reversion',paperConfig()).exit,true);
  assert.equal(screened(signal,'reversion',zero).signal,'entry');
});
test('The friction screen rejects exact ties and still distinguishes real gains below display precision',()=>{
  // 99 * 1.01 and 101 * .99 both equal 99.99. The margin is zero.
  for(const factor of [1e-8,1,1e8]){
    for(const [feeBps,slippageBps] of [[100,0],[0,100]]){
      const cfg=paperConfig({feeBps,slippageBps});
      const check=atr=>screened({...enter,close:99*factor,atr:atr*factor},'trend',cfg);
      const tie=check(1);
      assert.equal(tie.cost.covered,false);
      assert.equal(tie.signal,'wait');
      assert.equal(tie.veto,'costs');
      assert.equal(check(1-1e-8).signal,'wait');
      assert.equal(check(1+1e-8).signal,'entry');
      assert.equal(check(1+1e-8).cost.scalePct,tie.cost.scalePct);
    }
  }
  const cfg=paperConfig({feeBps:100,slippageBps:0});
  const s=initialLedger(cfg);
  const entry=screened({...enter,close:98,atr:1},'trend',cfg);
  assert.equal(entry.signal,'entry');
  advancePaper(s,cfg,entry,bar(1,99));
  assert.equal(s.costSkips,1);
  assert.equal(s.fills.length,0);
});
test('a future spike cannot change earlier decisions in any strategy',()=>{
  const data=dataset();
  for(const rule of STRATEGIES){
    const t=90;
    const first=evaluateSpot(data.bars,t,rule);
    const altered=[...data.bars.slice(0,t+1),bar(t+1,9000)];
    assert.deepEqual(evaluateSpot(altered,t,rule),first);
  }
});
test('no candles are fabricated for invalid, future, incomplete or discontinuous data',()=>{
  for(const change of [
    rows=>rows.splice(70,1),rows=>rows.reverse(),rows=>rows[12].time+=1,rows=>rows[105].high=0,
    rows=>rows[2].volume=0,rows=>rows[44].close=NaN,rows=>rows.splice(0,200)]){
    const d=dataset();change(d.bars);
    assert.throws(()=>compareCrypto(d,{},now),{code:'CRYPTO_HISTORY'});
  }
  assert.throws(()=>compareCrypto(dataset(),{},start+step*254+500),{code:'CRYPTO_HISTORY'});
});
test('holdout uses its own flat ledger with the same history and starts at an open',()=>{
  const data=dataset();
  const r=compareCrypto(data,{},now);
  const suffix={...data,bars:data.bars.slice(-105)};
  const last=compareCrypto(suffix,{},now);
  assert.equal(r.executionEligible,false);
  assert.equal(r.bars,200);
  assert.equal(r.holdoutBars,50);
  assert.equal(r.holdoutStart,last.start);
  assert.equal(r.holdoutBuyHoldPct,last.buyHoldPct);
  for(const [i,c] of r.comparisons.entries()){
    assert.deepEqual(c.holdout,last.comparisons[i].net);
    assert.ok(c.warnings.includes('few_holdout_trades'));
    assert.ok(c.fills.every(row=>Date.parse(row.barTime)>=Date.parse(r.start)));
  }
});
test('flat data cannot generate profit or a fictitious win rate',()=>{
  const d=dataset();
  d.bars=d.bars.map((_,i)=>bar(i));
  const report=compareCrypto(d,{},now);
  assert.ok(report.buyHoldPct<0);
  for(const c of report.comparisons){
    assert.equal(c.net.closedTrades,0);assert.equal(c.net.winRatePct,null);
    assert.equal(c.net.returnPct,0);assert.equal(c.stressed.returnPct,0);
  }
});

test('the following open must still leave room for costs before the reversal target',()=>{
  const cfg=paperConfig(),ledger=initialLedger(cfg);
  const base={signal:'entry',atr:3.357,close:98,mean:99.75,exit:false};
  const s=screened(base,'reversion',cfg);
  assert.equal(s.signal,'entry');
  advancePaper(ledger,cfg,s,bar(1,100));
  assert.equal(ledger.costSkips,1);
  assert.equal(ledger.fills.length,0);
  assert.equal(ledger.steps,1);
  advancePaper(ledger,cfg,s,bar(2,98));
  assert.equal(ledger.fills.length,1);
  const unf=initialLedger(cfg);
  advancePaper(unf,cfg,base,bar(1,100));
  assert.equal(unf.fills.length,1);
});

function retestHistory(){
  const bars=Array.from({length:60},(_,i)=>bar(i,100+i/10));
  bars.push({...bar(60,110),open:106,low:105.5,high:111});
  bars.push({...bar(61,111),low:109});
  bars.push({...bar(62,110),low:108});
  return bars;
}
test('a gap must form, be retested once and close strictly higher within six candles',()=>{
  const bars=retestHistory(),check=(i=62)=>evaluateSpot(bars,i,'retest');
  assert.equal(check(61).signal,'wait');
  const signal=check();
  assert.equal(signal.signal,'entry');
  assert.deepEqual(signal.gap,{floor:106.9,ceiling:109,formedAt:bars[61].time,age:1});
  bars.push({...bar(63,110),low:108});
  assert.equal(check(63).signal,'wait');
  bars[62].close=109;
  assert.equal(check().signal,'wait');
  bars[62].close=110;bars[62].low=106;
  assert.equal(check().signal,'wait');
  for(let i=62;i<=67;i++)bars[i]=bar(i,112);
  bars.push({...bar(68,110),low:108});
  assert.equal(check(68).signal,'wait');
  bars[67]={...bar(67,110),low:108};
  assert.equal(check(67).signal,'entry');
});
test('retest orders use the fixed stop and 2R target, resolving ambiguous paths adversely',()=>{
  const signal=screened(evaluateSpot(retestHistory(),62,'retest'),'retest',zero);
  const ledger=initialLedger(zero);
  advancePaper(ledger,zero,signal,bar(63,109));
  assert.equal(ledger.fills.length,0);
  advancePaper(ledger,zero,signal,bar(64,110));
  const {stop,target}=ledger.position;
  assert.equal(target,110+2*(110-stop));
  assert.ok(stop<106.9);
  const wins=structuredClone(ledger);
  advancePaper(ledger,zero,signal,{...bar(65,110),low:stop-1,high:target+1});
  assert.equal(ledger.fills.at(-1).reason,'protective_stop');
  assert.equal(results(ledger,zero).avgClosedPnl,-50);
  advancePaper(wins,zero,signal,{...bar(65,110),high:target+1});
  assert.equal(wins.fills.at(-1).reason,'target');
  assert.equal(results(wins,zero).avgClosedPnl,100);
});
test('daily retest cap rolls at UTC midnight without resetting overall drawdown',()=>{
  const signal=screened(evaluateSpot(retestHistory(),62,'retest'),'retest',zero);
  const s=initialLedger(zero);
  s.entryDay=new Date(bar(64).time).toISOString().slice(0,10);s.dayEntries=3;
  s.maxDrawdown=.02;
  advancePaper(s,zero,signal,bar(64,110));
  assert.equal(s.dailySkips,1);
  assert.equal(s.fills.length,0);
  advancePaper(s,zero,signal,bar(72,110));
  assert.equal(s.dayEntries,1);assert.equal(s.maxDrawdown,.02);
  assert.equal(s.fills.length,1);
});

// Full backtest with 100 synthetic five-minute bars. A single long on the
// next open at $99. Net cost at 1% per side is exactly the proceeds at $101.
// Below / above controls differ only in the price of the exit.
for(const [exitCents,expected] of [[10099,0],[10101,100],[10100,0]]) {
 test('Crypto trend, exit cents '+exitCents+' should give '+expected+' percent wins',()=>{
  const base=Date.parse('2026-12-07T00:00:00Z');
  const bars=Array.from({length:100},(_,i)=>{
    const x=i<34?96:i<54?98:i===54?99:101;
    return {time:base+300000*i,open:i===55?99:i===56?exitCents/100:x,
      low:i===55?97:x-1.15,high:i===55?99.5:x+1.15,close:i===55?97.5:x,volume:i>56?1:100};
  });
  const result=compareCrypto({bars,intervalMs:300000,interval:'5m',pair:'SOL-USD',source:'synthetic'},
    {initialCash:1000,feeBps:100,slippageBps:0},base+bars.length*300000);
  const trend=result.comparisons.find(x=>x.strategy==='trend');
  const {equity,closedTrades,avgClosedPnl,winRatePct}=trend.net;
  const prices=trend.fills.map(x=>x.price);
  if (exitCents===10100) assert.deepEqual([avgClosedPnl, equity], [0, 1000]);
  assert.deepEqual(prices,[99,exitCents/100]);
  assert.equal(closedTrades,1);
  assert.equal(winRatePct,expected);
 });
}

test('paper drawdown uses a later equity peak and freezes at the stated limit',()=>{
  const cfg=paperConfig({initialCash:1000,maxDrawdownPct:7});
  const ledger=initialLedger(cfg);
  ledger.cash=1234;
  const wait={signal:'wait'};
  advancePaper(ledger,cfg,wait,bar(1));
  assert.equal(ledger.peak,1234);
  ledger.cash=1147.63;
  advancePaper(ledger,cfg,wait,bar(2));
  assert.equal(ledger.halted,false);
  ledger.cash=1147.62;
  advancePaper(ledger,cfg,wait,bar(3));
  assert.equal(results(ledger,cfg).maxDrawdownPct,7);
  assert.equal(ledger.halted,true);
  const frozen=structuredClone(ledger);
  advancePaper(ledger,cfg,enter,bar(4));
  assert.deepEqual(ledger,frozen);
});

test('a one-cent cushion above the threshold on a large balance is not an early halt',()=>{
  const cfg=paperConfig({initialCash:1000000,maxDrawdownPct:10});
  const ledger=initialLedger(cfg);
  ledger.cash=900000.01;
  advancePaper(ledger,cfg,{signal:'wait'},bar(1));
  assert.ok(results(ledger,cfg).maxDrawdownPct<10);
  assert.equal(ledger.halted,false);
  ledger.cash=900000;
  advancePaper(ledger,cfg,{signal:'wait'},bar(2));
  assert.equal(results(ledger,cfg).maxDrawdownPct,10);
  assert.equal(ledger.halted,true);
});

test('explicitly unfinished exchange candles are not accepted as closed simply because the hour elapsed',()=>{
  const data=dataset();
  data.bars[81].complete=false;
  assert.throws(()=>compareCrypto(data,{},now),{code:'CRYPTO_HISTORY'});
});

for(const cash of [90.0049,90.005,90.0051]){
  test('drawdown and visible paper equity use the same cent at '+cash,()=>{
    const cfg=paperConfig({initialCash:100,maxDrawdownPct:10});
    const ledger=initialLedger(cfg);
    ledger.cash=cash;
    advancePaper(ledger,cfg,{signal:'wait'},bar(1));
    const stats=results(ledger,cfg);
    assert.equal(stats.equity,cash<90.005?90:90.01);
    assert.equal(stats.halted,stats.equity<=90);
    assert.equal(stats.maxDrawdownPct,stats.halted?10:9.99);
  });
}
