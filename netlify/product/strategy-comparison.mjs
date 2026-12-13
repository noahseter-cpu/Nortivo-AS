// Private research. Evaluate one decision at a time, with no symbol, future
// prices or external API available to the rules. All dates here are UTC.
const DAY=86400000;
const round=n=>Number(n.toFixed(6)),iso=t=>new Date(t).toISOString().slice(0,10);
// Regular policy meeting end dates, excluding notation votes. From
// https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm
// Wait until AFTER that day has closed. No inferred policy sentiment.
const statements=new Set([
  '2021 0127 0317 0428 0616 0728 0922 1103 1215',
  '2022 0126 0316 0504 0615 0727 0921 1102 1214',
  '2023 0201 0322 0503 0614 0726 0920 1101 1213',
  '2024 0131 0320 0501 0612 0731 0918 1107 1218',
  '2025 0129 0319 0507 0618 0730 0917 1029 1210',
  '2026 0128 0318 0429 0617 0729 0916 1028 1209',
].flatMap(s=>{
  const [year,...dates]=s.split(' ');
  return dates.map(d=>Date.parse(year+'-'+d.slice(0,2)+'-'+d.slice(2)));
}));
export const windows={
  development:['2017-09-01','2021-09-01'],
  validation:['2022-05-01','2025-01-01'],
  crossAsset:['2021-01-01','2025-01-01'],
  venue:['2025-09-01','2026-12-12'],
  recent:['2025-01-01','2026-12-12'],
};
// Run every candidate with the same delayed fills and entry allocation.
// Check the warm-up as well as the traded dates. Each candidate receives a
// private rolling window so it cannot modify a later replay's source bars.
export function simulateDaily(series,decide,window,{cost=1,delay=1,eventPause=false,record=()=>{}}={}){
  const [start,end]=windows[window].map(Date.parse),pairs=Object.keys(series).sort();
  const initial=10000,slip=.001*cost,fee=.006*cost;
  const ask=(1+slip)*(1+fee),bid=(1-slip)*(1-fee);
  const first=series[pairs[0]]?.[0]?.time,warmup=(start-first)/DAY;
  if(!Number.isInteger(warmup)||warmup<220||![1,2].includes(cost)||![1,2].includes(delay))throw Error('Invalid replay configuration');
  const read=(p,t)=>{
    const row=series[p]?.[(t-first)/DAY];
    if(row?.time!==t||row.complete===false||![row.open,row.close].every(x=>Number.isFinite(x)&&x>0))
      throw Error('Daily sample has a gap or invalid price');
    return row;
  };
  const history=new Map(pairs.map(p=>[p,Array.from({length:220},(_,i)=>
    Object.freeze({...read(p,start+(i-220)*DAY)}))]));
  let cash=initial,peak=initial,drawdown=0,totalCost=0,days=0,exposed=0,turns=0,paused=0;
  const positions=new Map(),pending=new Map(),exited=new Map(),returns=[],profits=[];
  const nav=prices=>cash+[...positions].reduce((v,[p,h])=>v+h.qty*prices[p]*bid,0);
  let prior=initial;
  for(let t=start;t<end;t+=DAY){
    const final=t+DAY===end,at=iso(t);
    const open={},close={},current={};
    for(const p of pairs){
      const row=read(p,t);
      open[p]=row.open;close[p]=row.close;
      current[p]=Object.freeze({...row});
    }
    const filled=new Set();
    for(const [p,h] of positions){
      if(!final&&pending.get(p)!==t)continue;
      const gross=h.qty*open[p],proceeds=gross*bid;
      const net=Math.abs(proceeds-h.debit)<=16*Number.EPSILON*h.debit?h.debit:proceeds,pnl=net-h.debit;
      cash+=net;totalCost+=gross-net;profits.push(pnl);positions.delete(p);
      pending.delete(p);exited.set(p,t);filled.add(p);
      record({type:'exit',pair:p,at,entry:iso(h.date),pnl:round(pnl),friction:round(h.cost+gross-net),
        result:pnl>0?'win':pnl<0?'loss':'flat',reason:final?'end':'rule'});
    }
    const slot=nav(open)*.125/pairs.length;
    for(const p of pairs){
      if(final||pending.get(p)!==t)continue;
      const debit=Math.min(cash,slot),qty=debit/(ask*open[p]);
      const paid=debit-qty*open[p];
      if(!(qty>0))throw Error('Insufficient virtual cash');
      cash-=debit;totalCost+=paid;
      positions.set(p,{qty,debit,cost:paid,date:t,price:open[p]*(1+slip),peakClose:null});
      record({type:'entry',pair:p,at,debit:round(debit)});
      pending.delete(p);filled.add(p);turns++;
    }
    if(t+(delay+1)*DAY<end)for(const p of pairs){
      if(filled.has(p)||pending.has(p))continue;
      const h=positions.get(p);
      const state={delay,held:!!h,entryPrice:h?.price??null,peakClose:h?.peakClose??null,
        daysHeld:h?(t-h.date)/DAY:0,daysSinceExit:exited.has(p)?(t-exited.get(p))/DAY:null};
      const desired=decide(history.get(p).slice(),Object.freeze(state));
      if(typeof desired!=='boolean')throw Error('Rule must return a boolean position target');
      if(desired===state.held){
        record({type:'hold',at,pair:p,through:iso(t-DAY),held:state.held});continue;
      }
      if(eventPause&&desired&&(statements.has(t-DAY)||statements.has(t-2*DAY))){paused++;continue;}
      pending.set(p,t+delay*DAY);
      record({type:'decision',at,pair:p,through:iso(t-DAY),fill:iso(t+delay*DAY),side:desired?'entry':'exit'});
    }
    for(const [p,tail] of history){
      tail.shift();
      tail.push(current[p]);
    }
    for(const [p,h] of positions)h.peakClose=Math.max(h.peakClose??0,close[p]);
    const equity=nav(close);
    returns.push(equity/prior-1);prior=equity;
    days++;if(positions.size)exposed++;
    peak=Math.max(peak,equity);
    drawdown=Math.max(drawdown,1-equity/peak);
  }
  if(pending.size||positions.size||turns!==profits.length)throw Error('Unsettled orders');
  const mean=returns.reduce((a,b)=>a+b,0)/days;
  const sd=Math.sqrt(returns.reduce((v,r)=>v+(r-mean)**2,0)/(days-1));
  return {netPct:round(100*(cash/initial-1)),drawdownPct:round(100*drawdown),sharpe:sd?round(Math.sqrt(365)*mean/sd):null,
    closed:turns,wins:profits.filter(p=>p>0).length,losses:profits.filter(p=>p<0).length,
    friction:round(totalCost),exposedPct:round(exposed*100/days),paused,
    withoutBestUSD:round(cash-initial-Math.max(0,...profits))};
}
export function compareDaily(series,rules,window,emit=()=>{}){
  return Object.entries({...rules,passive:()=>true}).map(([rule,decide])=>{
    const base=simulateDaily(series,decide,window,{record:event=>emit({rule,window,...event})});
    const stress=simulateDaily(series,decide,window,{cost:2});
    const late=simulateDaily(series,decide,window,{delay:2});
    const events=simulateDaily(series,decide,window,{eventPause:rule!=='passive'});
    return {rule,...base,doublePct:stress.netPct,delayedPct:late.netPct,
      fedPausePct:events.netPct,paused:events.paused};
  });
}
// Only development and validation can select. Both must be profitable after
// doubled costs and extra delay. Rank the worst stressed margin over drawdown.
export function rankRules(development,validation){
  return development.filter(r=>r.rule!=='passive').map(a=>{
    const b=validation.find(x=>x.rule===a.rule);
    const periods=[a,b];
    const eligible=periods.every(x=>x.closed>=3&&x.drawdownPct<=12&&
      Math.min(x.netPct,x.doublePct,x.delayedPct)>0);
    const score=Math.min(...periods.map(x=>Math.min(x.netPct,x.doublePct,x.delayedPct)/Math.max(x.drawdownPct,.01)));
    return {rule:a.rule,eligible,score:round(score)};
  }).sort((a,b)=>b.score-a.score);
}
