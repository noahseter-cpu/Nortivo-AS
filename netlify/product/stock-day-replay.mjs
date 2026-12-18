// Offline research only. The rules receive completed session prefixes only.
import {validSessionDate} from './paper-account.mjs';
import {entry} from './research-rules/stock-entry.mjs';
import {allow} from './research-rules/stock-filter.mjs';
import {plan} from './research-rules/stock-exit.mjs';

const high = bars => Math.max(...bars.map(x=>x.high));
const low = bars => Math.min(...bars.map(x=>x.low));
const vwap = bars => bars.reduce((v,b)=>v+(b.high+b.low+b.close)*b.volume/3,0)/bars.reduce((v,b)=>v+b.volume,0);
const valid = b => b && b.complete !== false && [b.open,b.high,b.low,b.close].every(n=>Number.isFinite(n)&&n>0) &&
  b.high>=Math.max(b.open,b.close)&&b.low<=Math.min(b.open,b.close)&&Number.isFinite(b.volume)&&b.volume>=0;
const hasOpen=b=>Number.isFinite(b?.open)&&b.open>0;
const traded=b=>valid(b)&&b.volume>0;
const sizeFor=(budget,price,fee)=>Math.floor(budget/(price*(1+fee)));
function profit(shares,price,exit,fee){
  const paid=price*(1+fee),received=exit*(1-fee);
  return Math.abs(received-paid)<=16*Number.EPSILON*Math.max(received,paid)?0:shares*(received-paid);
}
function bracket(ctx,range){
  const stock=ctx.stock, price=stock.at(-1).close;
  const stop=(high(range)+low(range))/2;
  if(!(stop<price))return null;
  return {stop,target:price+2*(price-stop)};
}
function breakout(ctx) {
  const b=ctx.stock;
  if(b.length<16)return null;
  const range=b.slice(0,15),level=high(range);
  if(b.at(-2).close>level||b.at(-1).close<=level)return null;
  return bracket(ctx,range);
}
function momentum(ctx){
  const b=ctx.stock;
  if(b.length<40||b.length%5||!allow(ctx))return null;
  const range=b.slice(0,30),level=high(range);
  // A zero-volume prefix has no VWAP. A comparison against NaN must
  // never turn a missing confirmation into an entry.
  const previous=vwap(b.slice(0,-5)),current=vwap(b);
  if(!Number.isFinite(previous)||!Number.isFinite(current)||
     !(b.at(-6).close>Math.max(level,previous)&&b.at(-1).close>Math.max(level,current)))return null;
  return bracket(ctx,range);
}
export const intradayRules = Object.freeze({
  reversal:ctx=>entry(ctx)&&allow(ctx)?plan(ctx):null,
  breakout, momentum,
  // Same-day benchmark. No overnight carry and no index trades.
  hold:ctx=>ctx.stock.length===15?{stop:0,target:null}:null,
});

export function previousSession(bars) {
  if(!Array.isArray(bars)||![210,390].includes(bars.length)||!Array.from(bars).every(valid))return null;
  return {high:high(bars),low:low(bars),close:bars.at(-1).close};
}

export function replayStockDay({stock,spy,qqq,prev},signal,budget,{bps=2,lag=2}={}){
  const no=reason=>({reason,pnl:0,shares:0});
  // Missing context is an unresolved decision, not evidence for abstaining.
  const gap=reason=>({...no(reason),gap:true});
  if(![210,390].includes(stock.length)||stock.length!==spy.length||stock.length!==qqq.length||
     ![2,4].includes(bps)||![2,3].includes(lag)||!Number.isFinite(budget)||budget<=0)throw Error('Invalid stock replay');
  if(!prev?.stock||!prev.spy||!prev.qqq)return gap('missing-previous');
  const fee=bps/10000,stopTime=stock.length-5;
  for(let i=0;i<59;i++){
    if(![stock[i],spy[i],qqq[i]].every(valid))return gap('incomplete-prefix');
    const idea=signal({stock:stock.slice(0,i+1),spy:spy.slice(0,i+1),qqq:qqq.slice(0,i+1),prev});
    if(!idea)continue;
    const {stop,target}=idea;
    if(!Number.isFinite(stop)||stop<0||target!==null&&(!Number.isFinite(target)||target<=stop))throw Error('Invalid bracket');
    const buy=i+lag;
    if(!Array.from(stock.slice(i+1,buy)).every(valid)||!hasOpen(stock[buy]))
      return {...no('missing-fill'),signal:i,buy,stop,target,gap:true};
    const price=stock[buy].open;
    if(price<=stop||(target!==null&&profit(1,price,target,fee)<=0))return no('opening-gap');
    const shares=sizeFor(budget,price,fee);
    if(!shares)return no('insufficient-cash');
    let unverified=false;
    const fill=(sell,exit,reason,gap=false)=>({
      signal:i,buy,sell,stop,target,price,exit,reason,shares,
      gap:gap||unverified||!traded(stock[buy])||!traded(stock[sell]),
      cost:(price+exit)*shares*fee,pnl:profit(shares,price,exit,fee),
    });
    for(let j=buy;j<=stopTime;j++){
      const bar=stock[j];
      // Missing close or volume can downgrade a known opening fill, but
      // cannot erase the price or replace a gap with a better later exit.
      if(hasOpen(bar)){
        if(bar.open<=stop)return fill(j,bar.open,'gap-stop');
        if(target!==null&&bar.open>=target)return fill(j,target,'target');
        if(j===stopTime)return fill(j,bar.open,'time');
      }
      if(!valid(bar)){
        // An unseen stop or target cannot be resolved from subsequent bars.
        // Stress a missing interval as a stop or worse next open. Label it.
        let k=j+1;
        while(k<=stopTime&&!hasOpen(stock[k]))k++;
        if(k>stopTime)throw Error('Unpriceable forced close');
        if(stop>0)return fill(k,Math.min(stop,stock[k].open),'missing-minute',true);
        unverified=true;continue; // benchmark has no stop or target
      }
      if(bar.volume===0){unverified=true;continue;}
      if(bar.low<=stop)return fill(j,stop,'stop');
      if(target!==null&&bar.high>=target)return fill(j,target,'target');
    }
  }
  return no('no-setup');
}

// The delayed entry can encounter a gap even when the original trade was
// fully observed. No scenario used for selection may rely on an estimated fill.
export function stockStudyEligible(rule,base,stress,delay,stressed){
  return rule!=='hold'&&base.trades>=20&&base.drawdownPct<=5&&
    [base,stress,delay,stressed].every(r=>r.missing===0)&&
    Math.min(base.withoutBest,stress.net,delay.net,stressed.net)>0;
}

export function stockPortfolio(sessions,symbols,rule,options={}){
  if(!Object.hasOwn(intradayRules,rule)||!symbols.length||symbols.some(s=>['SPY','QQQ','SPX500','NAS100'].includes(s))||
    new Set(symbols).size!==symbols.length||sessions.length<2)throw Error('Invalid study universe');
  const journal=[],daily=[],verified=[],fee=(options.bps??2)/10000;
  let cash=10000,verifiedCash=cash,peak=cash,drawdown=0;
  for(let i=1;i<sessions.length;i++){
    const {date,bars,spy,qqq}=sessions[i],prior=sessions[i-1],before=cash,verifiedBudget=verifiedCash/symbols.length;
    if(!validSessionDate(prior.date)||!validSessionDate(date)||prior.date>=date)throw Error('Sessions out of order');
    const common={spy:previousSession(prior.spy),qqq:previousSession(prior.qqq)};
    for(const symbol of symbols){
      const prev={...common,stock:previousSession(prior.bars[symbol])};
      const result=replayStockDay({stock:bars[symbol],spy,qqq,prev},intradayRules[rule],before/symbols.length,options);
      // Equal opening allocations apply independently to the verified book.
      // Never recycle another symbol's same-day proceeds or an estimated exit.
      if(result.shares&&!result.gap){
        const shares=sizeFor(verifiedBudget,result.price,fee);
        if(shares){
          const pnl=profit(shares,result.price,result.exit,fee);
          result.verifiedFill={shares,pnl};
          verifiedCash+=pnl;verified.push(result.verifiedFill);
        }
      }
      journal.push({date,symbol,...result});cash+=result.pnl;
    }
    daily.push({date,pnl:cash-before});
    peak=Math.max(peak,cash);
    drawdown=Math.max(drawdown,1-cash/peak);
  }
  const trades=journal.filter(e=>e.shares>0),n=trades.length;
  const net=cash-10000,best=Math.max(0,...trades.map(e=>e.pnl));
  return {rule,journal,daily,summary:{days:daily.length,trades:n,wins:trades.filter(e=>e.pnl>0).length,
    losses:trades.filter(e=>e.pnl<0).length,net,netPct:net/100,drawdownPct:drawdown*100,average:n?net/n:null,
    verified:{trades:verified.length,wins:verified.filter(e=>e.pnl>0).length,net:verified.reduce((n,e)=>n+e.pnl,0)},
    // Count unresolved decisions even if we could not establish any shares.
    missing:journal.filter(e=>e.gap).length,withoutBest:net-best,cost:trades.reduce((a,e)=>a+e.cost,0),
    positiveDays:daily.filter(d=>d.pnl>0).length,negativeDays:daily.filter(d=>d.pnl<0).length}};
}
