// A separate historical experiment, never eligible for orders. All
// calculations use closes published before the decision. Delay one full day.
const day=86400000;
const iso=n=>new Date(n).toISOString().slice(0,10);
const mean=xs=>xs.reduce((total,x)=>total+x,0)/xs.length;
const round=n=>Number(n.toFixed(6));
const rules=['confirmed','channel','average','passive'];
export const plan={rules,capital:10000,sleeve:.125,lag:1,fee:.006,slip:.001,channelDays:60,
  venues:['2025-09-01','2026-12-12'],archive:['2017-09-01','2021-09-01'],diagnostic:['2022-05-01','2026-06-15']};

function observe(tail){
  const prices=tail.map(b=>b.close),last=prices.at(-1);
  const ranges=tail.slice(-20).map((b,i)=>Math.max(b.high,prices.at(i-21))-Math.min(b.low,prices.at(i-21)));
  const atr=mean(ranges),priorTop=Math.max(...prices.slice(-62,-2));
  const high=Math.max(...prices.slice(-60)),low=Math.min(...prices.slice(-60)),ma=mean(prices.slice(-200));
  return {last,atr,priorTop,midpoint:(high+low)/2,average:mean(prices.slice(-65)),
    breakout:last===high&&high>low,
    held:prices.at(-2)>priorTop&&last>priorTop&&last>ma&&ma>mean(prices.slice(-220,-20))};
}

export function confirmationStudy(data,window='archive',emit=()=>{}){
  if(!['archive','diagnostic','venues'].includes(window))throw Error('Invalid study window.');
  const [start,end]=plan[window].map(Date.parse);
  const pairs=window==='archive'?['BTC-USD','ETH-USD']:['BTC-USD','ETH-USD','SOL-USD'];
  const series=data.series,first=series[pairs[0]][0].time;
  const index=t=>(t-first)/day;
  if(index(start)<220||!Number.isInteger(index(start)))throw Error('Insufficient daily history.');
  const days=index(end)-index(start);
  // The first signal also consumes 220 observations preceding the window.
  // Check only this window, leaving later evaluation dates untouched.
  for(const pair of pairs)for(let t=start-220*day;t<end;t+=day){
    const b=series[pair]?.[index(t)];
    if(b?.time!==t||b.complete===false||![b.open,b.close,b.high,b.low].every(x=>Number.isFinite(x)&&x>0)||
       b.low>Math.min(b.open,b.close)||b.high<Math.max(b.open,b.close))
      throw Error('Incomplete or invalid daily history.');
  }
  function readDay(t){
    const i=index(t);
    const row={day:t,info:{},open:{},close:{}};
    for(const pair of pairs){
      const tape=series[pair];
      row.info[pair]=observe(tape.slice(i-220,i));
      row.open[pair]=tape[i].open;
      row.close[pair]=tape[i].close;
    }
    return row;
  }
  function run(rule,multiple,lag){
    const ask=(1+plan.fee*multiple)*(1+plan.slip*multiple);
    const bid=(1-plan.fee*multiple)*(1-plan.slip*multiple);
    const holdings=new Map(),pending=new Map(),trades=[],years={};
    let balance=plan.capital,peak=balance,drawdown=0,cost=0,yearStart=balance;
    const nav=marks=>balance+[...holdings].reduce((v,[p,h])=>v+h.qty*marks[p]*bid,0);
    const send=event=>{if(multiple===1&&lag===plan.lag)emit({window,rule,...event});};
    for(let i=0;i<days;i++){
      const row=readDay(start+i*day),at=iso(row.day),final=i===days-1;
      // Positions are closed on the last predeclared open. No last-day signal.
      for(const pair of pairs){
        const todo=pending.get(pair);
        if(todo?.fill===i)pending.delete(pair);
        const holding=holdings.get(pair);
        if(!holding||(!final&&!(todo?.fill===i&&todo.side==='exit')))continue;
        const gross=holding.qty*row.open[pair],proceeds=gross*bid;
        const net=Math.abs(proceeds-holding.debit)<=16*Number.EPSILON*holding.debit?holding.debit:proceeds,pnl=net-holding.debit;
        cost+=gross-net;balance+=net;holdings.delete(pair);
        const event={type:'exit',pair,at,entry:holding.entry,reason:final?'window_end':todo.reason,
          pnl:round(pnl),friction:round(gross-net+holding.cost),result:pnl>0?'win':pnl<0?'loss':'flat'};
        trades.push(pnl);send(event);
      }
      const slot=nav(row.open)*plan.sleeve/pairs.length;
      for(const pair of pairs){
        const todo=pending.get('entry/'+pair);
        if(todo?.fill!==i||final)continue;
        pending.delete('entry/'+pair);
        if(holdings.has(pair))throw Error('Duplicate entry.');
        const debit=Math.min(slot,balance),price=row.open[pair];
        if(debit<=0)continue;
        const qty=debit/(ask*price),paid=debit-qty*price;
        cost+=paid;balance-=debit;
        holdings.set(pair,{entry:at,qty,debit,cost:paid,stop:todo.stop});
        send({type:'entry',at,pair,debit:round(debit),decision:todo.at});
      }
      // The decision at t uses history through t-1 only. Holdings reflect
      // previously scheduled orders. A new action uses a later open.
      if(i+lag<days-1)for(const pair of pairs){
        if(pending.has(pair)||pending.has('entry/'+pair))continue;
        const pos=holdings.get(pair),x=row.info[pair];
        let side,reason,stop=null;
        if(!pos){
          const enter=rule==='passive'||(rule==='confirmed'&&x.held)||
            (rule==='channel'&&x.breakout)||(rule==='average'&&x.last>1.03*x.average);
          if(enter){
            side='entry';reason=rule;
            if(rule==='channel')stop=x.midpoint;
            if(rule==='confirmed')stop=Math.max(x.priorTop-x.atr,x.last-3*x.atr);
          }
        }else if(rule!=='passive'&&pos.entry!==at){
          const exit=rule==='average'?x.last<.97*x.average:x.last<pos.stop;
          if(exit){side='exit';reason=rule==='average'?'below_band':'close_below_stop';}
          else if(rule==='channel')pos.stop=Math.max(pos.stop,x.midpoint);
          else if(rule==='confirmed')pos.stop=Math.max(pos.stop,x.last-3*x.atr);
        }
        if(side){
          pending.set(side==='entry'?'entry/'+pair:pair,{side,reason,at,fill:i+lag,stop});
          send({type:'plan',at,side,reason,pair,asOf:iso(row.day-day),fill:iso(row.day+lag*day)});
        }
      }
      const equity=nav(row.close);
      peak=Math.max(peak,equity);drawdown=Math.max(drawdown,1-equity/peak);
      if(final||at.endsWith('12-31')){
        years[at.slice(0,4)]=round(100*(equity/yearStart-1));
        yearStart=equity;
      }
    }
    if(holdings.size||pending.size)throw Error('Unsettled ledger.');
    const wins=trades.filter(pnl=>pnl>0).length,losses=trades.filter(pnl=>pnl<0).length;
    return {netPct:round(100*(balance/plan.capital-1)),drawdownPct:round(100*drawdown),
      costUSD:round(cost),closed:trades.length,wins,losses,years};
  }
  return rules.map(rule=>({rule,...run(rule,1,1),doublePct:run(rule,2,1).netPct,extraDelayPct:run(rule,1,2).netPct}));
}
