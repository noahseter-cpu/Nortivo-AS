// Train only on completed, earlier sessions. No API keys, execution or text model.
import {validSessionDate as validDate} from './paper-account.mjs';
import {intradayRules,previousSession,replayStockDay} from './stock-day-replay.mjs';
import {allow} from './research-rules/stock-filter.mjs';
const clip=x=>Math.max(-3,Math.min(3,x));
const ret=xs=>100*(xs.at(-1).close/xs[0].open-1);
function features({stock,spy,qqq,prev}){
  const a=ret(stock),b=ret(spy),c=ret(qqq);
  const op=stock.slice(0,15),hi=Math.max(...op.map(x=>x.high)),lo=Math.min(...op.map(x=>x.low));
  return [1,a,b,c,a-(b+c)/2,100*(hi/lo-1),100*(stock[0].open/prev.stock.close-1),
    (stock.length-15)/45,100*(stock.at(-1).close/hi-1)].map(clip);
}
const probability=(weights,x)=>1/(1+Math.exp(-weights.reduce((sum,w,i)=>sum+w*x[i],0)));
const filled=r=>Number.isFinite(r.shares)&&r.shares>0;
const verified=r=>filled(r)&&!r.gap&&!r.uncertain;
// Regularized logit. Constant forecast baseline uses the same earlier fills.
export function fitPrior(history,date){
  if(!validDate(date)||history.some(r=>!validDate(r.date)))throw Error('Invalid forecast date');
  if(history.some(r=>r.date>=date))throw Error('Same-day or future label');
  const sample=history.filter(verified);
  if(sample.some(r=>!Number.isFinite(r.pnl)||!Array.isArray(r.x)||r.x.length!==9||
     !Array.from(r.x).every(v=>Number.isFinite(v)&&Math.abs(v)<=3)))throw Error('Invalid settled forecast label or features');
  const count=sample.length;
  const prior=(1+sample.filter(r=>r.pnl>0).length)/(2+count);
  const weights=Array(9).fill(0);
  weights[0]=Math.log(prior/(1-prior));
  for(let k=0;k<40&&count;k++){
    const grad=weights.map((w,j)=>j?0.15*w:0);
    for(const r of sample){
      const error=probability(weights,r.x)-Number(r.pnl>0);
      for(let j=0;j<grad.length;j++)grad[j]+=error*r.x[j]/count;
    }
    for(let j=0;j<grad.length;j++)weights[j]-=.25*grad[j];
  }
  // Imported journals may be ordered by instrument rather than by session.
  const asOf=sample.reduce((latest,r)=>!latest||r.date>latest?r.date:latest,null);
  return {prior,count,asOf,predict:ctx=>{
    const x=features(ctx);
    return {x,prob:probability(weights,x),agree:allow(ctx)};
  }};
}

export function forecastSession(today,yesterday,symbols,model){
  if(!validDate(today.date)||!validDate(yesterday.date)||(model.asOf!=null&&!validDate(model.asOf)))
    throw Error('Invalid forecast date');
  if(yesterday.date>=today.date||model.asOf>=today.date)throw Error('Out-of-order day');
  return symbols.map(symbol=>{
    const prev={stock:previousSession(yesterday.bars[symbol]),spy:previousSession(yesterday.spy),qqq:previousSession(yesterday.qqq)};
    let forecast=null;
    const context={stock:today.bars[symbol],spy:today.spy,qqq:today.qqq,prev};
    const result=replayStockDay(context,ctx=>{
      const setup=intradayRules.breakout(ctx);
      if(setup){
        const p=model.predict(ctx);
        forecast={...p,asOf:model.asOf,count:model.count,baseline:model.prior,
          accepted:model.count>=30&&p.agree&&p.prob>=model.prior};
      }
      return setup;
    },10000/symbols.length);
    return {date:today.date,symbol,...forecast,...result};
  });
}

export function predictionMetrics(rows){
  const valid=rows.filter(verified);
  const probabilityValue=p=>Number.isFinite(p)&&p>=0&&p<=1;
  if(rows.some(r=>filled(r)&&!Number.isFinite(r.pnl))||
     valid.some(r=>!probabilityValue(r.prob)||!probabilityValue(r.baseline)))throw Error('Invalid forecast result or probability');
  const score=key=>valid.length?valid.reduce((a,e)=>a+(e[key]-Number(e.pnl>0))**2,0)/valid.length:null;
  const outcome=trades=>{
    const net=trades.reduce((v,r)=>v+r.pnl,0);
    return {trades:trades.length,wins:trades.filter(r=>r.pnl>0).length,net,mean:trades.length?net/trades.length:null,
      lessBest:net-Math.max(0,...trades.map(r=>r.pnl))};
  };
  // The score and every comparison must refer to the same eligible fills.
  // Preserve the unfiltered ledger separately, including adverse estimates.
  const summarize=trades=>({all:outcome(trades),aligned:outcome(trades.filter(r=>r.agree)),
    accepted:outcome(trades.filter(r=>r.accepted))});
  const all=rows.filter(filled);
  return {verified:valid.length,brier:score('prob'),baseline:score('baseline'),...summarize(valid),
    gap:rows.filter(r=>r.gap||r.uncertain||r.reason==='missing-fill').length,raw:summarize(all)};
}
