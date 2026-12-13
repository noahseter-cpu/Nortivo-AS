// Offline, weekly, spot-only research. The predictor accepts past closes
// and a ledger of matured labels. It never receives the market tape.
import { CRYPTO_PAIRS as pairs } from './crypto-data.mjs';

const day=86400000, cash=10000;
const iso=t=>new Date(t).toISOString().slice(0,10);
const round=x=>Number(x.toFixed(6));
const pct=x=>round(x*100);
const sum=xs=>xs.reduce((total,x)=>total+x,0);
const byPair=fn=>Object.fromEntries(pairs.map(p=>[p,fn(p)]));
const blank=()=>({n:0,up:0,total:0});
export const protocol=Object.freeze({
  version:2, anchor:'2022-03-01', validation:'2023-01-01', test:'2025-01-01', end:'2026-06-15',
  everyDays:7,delayDays:1,horizonDays:7,feeBps:60,slippageBps:10,initialUSD:cash,
  initialAllocationPct:12.5,slowDays:150,bandPct:3,reviewDays:[120,180],
  rules:['trend','breadth','channel','adaptive'],benchmark:'passive',
  selection:'Validation net and double-cost net both positive, maximum drawdown <=12%, at least 3 completed positions. Rank net minus drawdown. Allow cash.',
});
const emptyMemory=()=>({global:blank(),states:{},lastMaturity:null});
function observe(memory,state,change,at){
  for(const row of [memory.global,memory.states[state]??=blank()]){
    row.n++;
    if(change>0)row.up++;
    // A single extraordinary week cannot dominate a small state bucket.
    row.total+=Math.max(-.15,Math.min(.15,change));
  }
  memory.lastMaturity=at;
}
function forecast(hist,memory,prior,lookback){
  const info=byPair(pair=>{
    const observations=hist[pair],last=observations.at(-1);
    const distance=last/(sum(observations.slice(-lookback))/lookback)-1;
    return {distance,r28:last/observations.at(-29)-1,r84:last/observations.at(-85)-1};
  });
  const btcUp=info['BTC-USD'].distance>0;
  const broad=Object.values(info).filter(x=>x.distance>0).length>=2;
  const base=(memory.global.up+6)/(memory.global.n+12);
  return byPair(pair=>{
    const {distance,r28,r84}=info[pair];
    const state=[btcUp,distance>0,r28>0].map(Number).join('');
    const learned=memory.states[state]||blank();
    const probability=(learned.up+12*base)/(learned.n+12);
    const expectation=learned.total/(learned.n+12);
    const hold=prior[pair]?.rules||{};
    // Weekly adaptation of the closing-price channel. The old stop applies
    // to this observation. A ratchet becomes effective on the next check.
    const recent=hist[pair].slice(-60),last=recent.at(-1),top=Math.max(...recent);
    const midpoint=(top+Math.min(...recent))/2;
    const channel=hold.channel?last>=prior[pair].stop:last===top&&top>midpoint;
    const stop=channel?Math.max(prior[pair]?.stop??0,midpoint):null;
    const rules={
      trend:distance>(hold.trend?-.03:.03),
      breadth:broad&&btcUp&&r84>0&&distance>0,
      channel,
      adaptive:learned.n>=12&&distance>0&&
        (hold.adaptive?expectation>0:expectation>.007&&probability>=.50),
      passive:true,
    };
    return {state,stop,observations:learned.n,baseline:round(base),pUp:round(probability),
      meanPct:pct(expectation),aboveMeanPct:pct(distance),momentum28Pct:pct(r28),momentum84Pct:pct(r84),rules};
  });
}

function portfolio(rule,multiplier,emit,allocation){
  const fee=protocol.feeBps/10000*multiplier, slip=protocol.slippageBps/10000*multiplier;
  const positions=new Map(),exits=[];
  let balance=cash,peak=cash,worst=0,friction=0,exposure=0,days=0;
  const sellValue=(qty,price)=>qty*price*(1-slip)*(1-fee);
  const nav=price=>balance+sum([...positions].map(([p,x])=>sellValue(x.qty,price[p])));
  function mark(price){
    const equity=nav(price);
    peak=Math.max(peak,equity);worst=Math.max(worst,1-equity/peak);
    if(positions.size)exposure++;
    days++;
  }
  function rotate(at,price,target){
    // No resize for a continuing signal. Slot values float between trades.
    for(const [pair,pos] of positions){
      if(target?.[pair].rules[rule])continue;
      const net=sellValue(pos.qty,price[pair]);
      const proceeds=Math.abs(net-pos.debit)<=16*Number.EPSILON*pos.debit?pos.debit:net;
      const cost=pos.qty*price[pair]-proceeds;
      const pnl=proceeds-pos.debit;
      balance+=proceeds;friction+=cost;
      positions.delete(pair);exits.push(pnl);
      emit({type:'exit',at,rule,multiplier,pair,entered:pos.entered,state:pos.state,
        reason:target?'signal_off':'window_end',pnl:round(pnl),grossPnl:round(pnl+cost+pos.cost),
        friction:round(cost+pos.cost),result:pnl>0?'win':pnl<0?'loss':'flat'});
    }
    if(!target)return;
    const slot=nav(price)*allocation/100/pairs.length;
    for(const pair of pairs){
      if(!target[pair].rules[rule]||positions.has(pair))continue;
      const debit=Math.min(slot,balance);
      if(debit<=0)continue;
      const qty=debit/(price[pair]*(1+slip)*(1+fee)),cost=debit-qty*price[pair];
      balance-=debit;friction+=cost;
      positions.set(pair,{qty,debit,cost,entered:at,state:target[pair].state});
      emit({type:'entry',at,rule,multiplier,pair,debit:round(debit),state:target[pair].state});
    }
  }
  function summary(){
    const winners=exits.filter(p=>p>0),losers=exits.filter(p=>p<0);
    return {rule,multiplier,netPct:pct(balance/cash-1),maxDrawdownPct:pct(worst),
      closed:exits.length,wins:winners.length,losses:losers.length,netUSD:round(balance-cash),
      profitUSD:round(sum(winners)),lossUSD:round(sum(losers)),frictionUSD:round(friction),
      timeInMarketPct:days?pct(exposure/days):0};
  }
  return {rotate,mark,summary};
}

function stage(history,memory,name,start,end,lookback,events,allocation){
  const first=history?.series?.[pairs[0]]?.[0]?.time,index=(start-first)/day;
  if(!Number.isInteger(index)||index<180||end-start<10*day)throw Error('Insufficient warm-up or horizon.');
  // Only check this stage and its warm-up. Never inspect a later holdout.
  // Indexing every asset by BTC is safe only on the same UTC day grid.
  for(const pair of pairs){
    const rows=history.series[pair];
    for(let t=start-180*day;t<end;t+=day){
      const b=rows?.[(t-first)/day];
      if(b?.time!==t)throw Error('Misaligned daily history for '+pair);
    }
  }
  const emit=event=>events({stage:name,...event});
  const books=[...protocol.rules,'passive'].flatMap(rule=>[1,2].map(m=>portfolio(rule,m,emit,allocation)));
  // Validate price fields only as they become observable. The calendar
  // check above must never expose later prices before a forecast.
  const price=(bar,key)=>{
    const value=bar[key];
    if(bar.complete===false||!Number.isFinite(value)||value<=0)throw Error('Invalid daily history');
    return value;
  };
  const closes=byPair(p=>history.series[p].slice(index-180,index).map(x=>price(x,'close')));
  let prior=byPair(()=>({})),count=0,hits=0,brier=0,baseline=0;
  const pending=[];
  let weeks=0,firstFill=null,lastFill=null;
  for(let time=start;time<end;time+=day){
    // Forecast at the prior close. Even today's open is unread at this point.
    if((time-start)%(7*day)===0&&time+8*day<end){
      const decisions=forecast(closes,memory,prior,lookback);
      const f={made:time,entry:time+day,exit:time+8*day,decisions};
      pending.push(f);weeks++;
      prior=decisions;
      emit({type:'forecast',at:iso(time),lastCloseDay:iso(time-day),entry:iso(f.entry),exit:iso(f.exit),
        trainedThrough:memory.lastMaturity,labels:memory.global.n,decisions:structuredClone(decisions)});
    }
    const idx=(time-first)/day;
    const open=byPair(p=>price(history.series[p][idx],'open'));
    const due=pending.find(f=>f.exit===time),next=pending.find(f=>f.entry===time);
    if(due){
      for(const p of pairs){
        const change=open[p]/due.prices[p]-1,actual=Number(change>0),row=due.decisions[p];
        const success=Number(row.pUp>=.5)===actual;
        hits+=Number(success);count++;
        brier+=(row.pUp-actual)**2;baseline+=(row.baseline-actual)**2;
        emit({type:'outcome',at:iso(time),forecast:iso(due.made),pair:p,state:row.state,pUp:row.pUp,
          actualPct:pct(change),correct:success});
        observe(memory,row.state,change,iso(time));
      }
      pending.shift();lastFill=time;
    }
    if(next){next.prices=open;firstFill??=time;}
    if(due||next)for(const book of books)book.rotate(iso(time),open,next?.decisions);
    const close=byPair(p=>price(history.series[p][idx],'close'));
    for(const p of pairs){closes[p].shift();closes[p].push(close[p]);}
    if(firstFill)for(const book of books)book.mark(close);
  }
  if(pending.length||count!==weeks*pairs.length)throw Error('Unsettled forecast.');
  const stats=books.map(b=>b.summary());
  const rows=stats.filter(s=>s.multiplier===1).map(s=>({...s,
    doublePct:stats.find(x=>x.multiplier===2&&x.rule===s.rule).netPct}));
  const labelCount=memory.global.n;
  return {name,start:iso(start),endExclusive:iso(end),firstFill:iso(firstFill),lastFill:iso(lastFill),
    weeks,forecasts:count,hits,accuracyPct:pct(hits/count),brier:round(brier/count),
    baselineBrier:round(baseline/count),labelCount,rows};
}

export function selectRule(rows){
  const eligible=rows.filter(r=>protocol.rules.includes(r.rule)&&r.netPct>0&&r.doublePct>0&&r.maxDrawdownPct<=12&&r.closed>=3);
  return eligible.sort((a,b)=>(b.netPct-b.maxDrawdownPct)-(a.netPct-a.maxDrawdownPct))[0]?.rule??'cash';
}

// This is a sequence of simulated decisions. Neither the comparison portfolio
// nor a later score feeds the learner. Only settled price changes do.
export function replay(history,{through='test',lookback=150,emit=()=>{},allocation=protocol.initialAllocationPct}={}){
  if(!['training','validation','test'].includes(through)||![120,150,180].includes(lookback)||![12.5,25].includes(allocation))throw Error('Unsupported run.');
  const memory=emptyMemory(),stages=[],dates=[protocol.anchor,protocol.validation,protocol.test,protocol.end].map(Date.parse);
  let selected=null;
  for(const [i,name] of ['training','validation','test'].entries()){
    const result=stage(history,memory,name,dates[i],dates[i+1],lookback,emit,allocation);
    stages.push(result);
    if(name==='validation'){
      selected=selectRule(result.rows);
      emit({type:'selection',at:protocol.test,selected,lookback});
    }
    if(through===name)break;
  }
  return {executionEligible:false,lookback,selected,stages,memory,allocation};
}
