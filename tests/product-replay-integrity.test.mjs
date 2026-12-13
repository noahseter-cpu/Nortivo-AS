import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateAccount } from '../netlify/product/paper-account.mjs';
import { previousSession,replayStockDay } from '../netlify/product/stock-day-replay.mjs';
import { trainIntraday } from '../netlify/product/intraday-training.mjs';

const bar=(p=100)=>({open:p,high:p+.1,low:p-.1,close:p,volume:5000});
const tape=()=>Array.from({length:390},()=>bar());
const prev='2026-03-27',date='2026-03-30';
const signal=xs=>xs.length===16?{stop:99,target:103}:null;
function run(engine,stock){
  const prior=tape();
  if(engine==='paper'){
    const r=simulateAccount([{symbol:'AAPL',date:prev,bars:prior},{symbol:'AAPL',date,bars:stock}],signal,{market:'stocks'});
    const x=r.journal[0];return {entry:x.entry,exit:x.price,sell:x.sell,reason:x.reason,pnl:r.net};
  }
  if(engine==='stock'){
    const p=previousSession(prior);
    const x=replayStockDay({stock,spy:tape(),qqq:tape(),prev:{stock:p,spy:p,qqq:p}},ctx=>signal(ctx.stock),10000);
    return {entry:x.price,exit:x.exit,sell:x.sell,reason:x.reason,pnl:x.pnl};
  }
  const r=trainIntraday([{date,previousDate:prev,bars:{AAPL:stock},previous:{AAPL:prior}}],{v1:signal},{market:'stocks'});
  const x=r.accounts.adaptive[0];
  return {entry:x.entry,exit:x.exit,sell:x.sell,reason:x.reason,pnl:x.net};
}
// Decision at i=15. Valid $100 entry open at i=17. Valid $94 stop gap at i=18.
// The only change between pairs is whether a later close field is available.
for(const engine of ['training','paper','stock']){
  for(const damaged of [null,17,18])test(engine+' known opening fills survive an unavailable close on minute '+damaged,t=>{
    const stock=tape();
    stock[18]=bar(94);
    if(damaged!==null)stock[damaged].close=NaN;
    const x=run(engine,stock);
    t.diagnostic(JSON.stringify({engine,damaged,...x}));
    assert.deepEqual([x.entry,x.sell,x.exit],[100,18,94]);
  });
}

// A flat zero-volume interval can be a carried-forward price. At bar close,
// flag the provisional fill as uncertain before counting verified profits.
for(const engine of ['training','paper','stock']){
  for(const volume of [5000,0])test(engine+' verifies an entry only when its minute has reported trades, volume='+volume,t=>{
    const stock=tape(),prior=tape();
    stock[17]={open:100,high:100,low:100,close:100,volume};
    stock[18]=bar(104);
    let trade;
    if(engine==='stock'){
      const p=previousSession(prior);
      const x=replayStockDay({stock,spy:tape(),qqq:tape(),prev:{stock:p,spy:p,qqq:p}},ctx=>signal(ctx.stock),10000);
      trade={shares:x.shares,uncertain:x.gap,pnl:x.pnl};
    }else if(engine==='training'){
      const r=trainIntraday([{date,previousDate:prev,bars:{AAPL:stock},previous:{AAPL:prior}}],{v1:signal},{market:'stocks'});
      const x=r.accounts.adaptive[0];
      trade={shares:x.shares,uncertain:!!x.uncertain,pnl:x.net};
    }else{
      const x=simulateAccount([{symbol:'AAPL',date:prev,bars:prior},{symbol:'AAPL',date,bars:stock}],signal,{market:'stocks'}).journal[0];
      trade={shares:x.units,uncertain:x.uncertain,pnl:x.pnl};
    }
    t.diagnostic(JSON.stringify({engine,volume,...trade}));
    const certainProfit=!!(trade.shares>0&&!trade.uncertain&&trade.pnl>0);
    assert.equal(certainProfit,volume>0);
  });
}
