// Single-symbol, long-only paper research. No provider, execution or account API.
// A date-shaped string alone can normalize to a different trading day.
export const validSessionDate=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&
  Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const valid=b=>b&&b.complete!==false&&[b.open,b.high,b.low,b.close].every(x=>Number.isFinite(x)&&x>0)
  &&b.high>=Math.max(b.open,b.close)&&b.low<=Math.min(b.open,b.close)&&Number.isFinite(b.volume)&&b.volume>=0;
const hasOpen=b=>Number.isFinite(b?.open)&&b.open>0;
const traded=b=>valid(b)&&b.volume>0;
function publicBars(bars){
  return Object.freeze(Array.from(bars,b=>valid(b)?Object.freeze({open:b.open,high:b.high,low:b.low,close:b.close,volume:b.volume}):null));
}

// Both paper engines use fractional units and reserve both fixed fees.
// Verification rechecks the recorded entry against its own starting balance.
// It can resize or reject a recorded trade, never invent a skipped order.
// Use the same equality boundary for the cost screen, realized cash and
// verified returns. Only absorb arithmetic noise at the scale of the trade.
export function ticketBalance(before,shares,price,slip){
  const after=shares*price*(1-slip);
  return Math.abs(after-before)<=16*Number.EPSILON*Math.max(before,after)?before:after;
}
export function ticketUnits(cash,entry,target,fee,slip){
  if(cash<=2*fee)return 0;
  const paid=entry*(1+slip),units=(cash-2*fee)/paid;
  return ticketBalance(cash,units,target,slip)>cash?units:0;
}
export function verifiedTicket(before,trade,exit,fee,slip){
  if(trade.uncertain)return null;
  const shares=ticketUnits(before,trade.entry,trade.target,fee,slip);
  if(!shares)return null;
  const balance=ticketBalance(before,shares,exit,slip);
  return Object.freeze({before,shares,balance,net:balance-before});
}

export function simulateAccount(days,signal,{market,stress=false,delayed=false,record=()=>{}}={}){
  if(!['stocks','crypto'].includes(market)||days.length<2)throw Error('Missing account market or history');
  const coin=market==='crypto',fee=stress?2:1,slip=(coin ? .001 : .0002)*(stress ? 2 : 1),lag=delayed?3:2;
  let balance=700,peak=balance,dd=0,cost=0,slippage=0,gross=0;
  let verifiedBalance=balance;
  const journal=[],fills=[];
  function mark(equity){peak=Math.max(peak,equity);dd=Math.max(dd,1-equity/peak);}
  function execute(day,previous){
    const priorSource=previous.universe ? previous.universe[day.symbol] : previous.bars;
    if(!Array.isArray(priorSource)||(!previous.universe&&day.symbol!==previous.symbol))throw Error('Wrong prior symbol');
    const bars=publicBars(day.bars),prior=publicBars(priorSource);
    const last=coin?95:bars.length-5,cutoff=coin?80:bars.length-90;
    if(balance<=2*fee)return {reason:'exhausted'};
    if(prior.some(x=>!x))return {reason:'prior-gap'};
    for(let i=0;i+lag<=cutoff;i++){
      if(!bars[i])return {reason:'input-gap'};
      const proposal=signal(Object.freeze(bars.slice(0,i+1)),prior);
      if(proposal==null)continue;
      const {stop,target}=proposal;
      if(!(Number.isFinite(stop)&&Number.isFinite(target)&&stop>0&&stop<bars[i].close&&bars[i].close<target))throw Error('Invalid bracket on '+day.date);
      const buy=i+lag,decision={date:day.date,symbol:day.symbol,signal:i,buy,stop,target,signalPrice:bars[i].close};
      record({type:'decision',...decision});
      const skip=reason=>({...decision,reason});
      // At the opening auction only the open is observable. The public
      // signal tape deliberately drops rows with an invalid later close.
      if(bars.slice(i+1,buy).some(x=>!x)||!hasOpen(day.bars[buy]))return skip('entry-gap');
      const open=day.bars[buy].open;
      if(open<=stop||open>=target)return skip('invalidated');
      // Reserve both fixed fees. Fractional units, with no borrow or transfer.
      const units=ticketUnits(balance,open,target,fee,slip);
      if(!units)return skip('cost-veto');
      let unverified=false;
      function exit(sell,price,reason,uncertain=false){
        const grossPnl=units*(price-open),friction=units*(price+open)*slip;
        uncertain ||= unverified||!traded(bars[buy])||!traded(bars[sell]);
        return {...decision,entry:open,sell,price,units,reason,uncertain,gross:grossPnl,slippage:friction,fees:fee*2,
          pnl:ticketBalance(balance,units,price,slip)-balance};
      }
      for(let j=buy;j<=last;j++){
        const b=day.bars[j];
        if(hasOpen(b)){
          if(b.open<=stop)return exit(j,b.open,'gap-stop');
          if(b.open>=target)return exit(j,target,'target');
          if(j===last)return exit(j,b.open,'time');
        }
        if(!valid(b)){
          let k=j+1;
          while(k<=last&&!hasOpen(day.bars[k]))k++;
          if(k>last)throw Error('Missing liquidation print '+day.date);
          return exit(k,Math.min(stop,day.bars[k].open),'missing-minute',true);
        }
        // A carried mark on a no-trade interval cannot trigger an intrabar
        // bracket or justify inventing a stop fill at the following open.
        if(b.volume===0){unverified=true;continue;}
        if(b.low<=stop)return exit(j,stop,'stop');
        if(b.high>=target)return exit(j,target,'target');
        mark(units*b.close*(1-slip));
      }
    }
    return {reason:'no-signal'};
  }
  for(let i=0;i<days.length;i++){
    const d=days[i];
    if(!(coin?[96]:[210,390]).includes(d.bars.length)||!validSessionDate(d.date)||
        (i&&d.date<=days[i-1].date))throw Error('Invalid session order or size');
    if(!i)continue;
    const before=balance,row=execute(d,days[i-1]);
    if(row.units){
      balance+=row.pnl;
      if(balance< -1e-8)throw Error('Unfunded trade');
      gross+=row.gross;cost+=row.fees;slippage+=row.slippage;
      row.verifiedFill=verifiedTicket(verifiedBalance,row,row.price,fee,slip);
      if(row.verifiedFill)verifiedBalance=row.verifiedFill.balance;
      fills.push(row);mark(balance);
    }
    const event={date:d.date,symbol:d.symbol,before,...row,balance};
    journal.push(event);record({type:'outcome',...event});
  }
  const net=balance-700;
  const verified=fills.map(f=>f.verifiedFill).filter(Boolean);
  if(Math.abs(net-(gross-cost-slippage))>1e-7)throw Error('Accounting discrepancy');
  return {initial:700,balance,net,gross,fees:cost,slippage,trades:fills.length,wins:fills.filter(f=>f.pnl>0).length,
    losing:fills.filter(f=>f.pnl<0).length,netPerTrade:fills.length?net/fills.length:null,
    withoutBestDay:net-Math.max(0,...fills.map(f=>f.pnl)),drawdownPct:dd*100,uncertain:fills.filter(f=>f.uncertain).length,
    verified:{trades:verified.length,wins:verified.filter(f=>f.net>0).length,net:verifiedBalance-700},
    exhausted:balance<=fee*2,journal};
}
