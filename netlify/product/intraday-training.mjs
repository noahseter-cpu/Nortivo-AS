// Offline event loop. The tape stays outside strategies. All arms run on
// the same history. The live-in-simulation choice is made before the open.
import { usMarketSession } from '../research/us-market-session.mjs';
import { ticketBalance,ticketUnits,verifiedTicket,validSessionDate } from './paper-account.mjs';

const validOpen=b=>Number.isFinite(b?.open)&&b.open>0;
const clean=b=>b&&b.complete!==false&&[b.open,b.high,b.low,b.close].every(x=>Number.isFinite(x)&&x>0)
  &&b.high>=Math.max(b.open,b.close)&&b.low<=Math.min(b.open,b.close)&&Number.isFinite(b.volume)&&b.volume>=0;
const expose=b=>Object.freeze({open:b.open,high:b.high,low:b.low,close:b.close,volume:b.volume});
const sum=a=>a.reduce((n,x)=>n+x,0);
const avg=a=>sum(a)/a.length;

export function learnPrior(records,day){
  if(!validSessionDate(day))throw Error('Invalid training date');
  const stats=Object.entries(records).map(([version,history])=>{
    // Each arm can settle at most one ticket per session. Repeating a
    // profitable date would inflate both the hit count and the sample size.
    if(history.some((x,i)=>!validSessionDate(x.date)||(i&&x.date<=history[i-1].date)))
      throw Error('Invalid or repeated training date');
    if(history.some(x=>x.date>=day))throw Error('Unsettled label in training');
    // Older journals have only raw sizes. After the first unknown cash
    // flow those sizes are unsafe until an independently funded row appears.
    const labels=[];
    let legacyFundingKnown=true;
    for(const row of history){
      if(!(row.shares>0))continue;
      if(row.uncertain||row.gap){legacyFundingKnown=false;continue;}
      if(Object.hasOwn(row,'verifiedFill')){
        if(row.verifiedFill)labels.push(row.verifiedFill);
      }else if(legacyFundingKnown)labels.push(row);
    }
    const filled=labels.slice(-30);
    const values=filled.map(x=>{
      if(!Number.isFinite(x.before)||x.before<=0||!Number.isFinite(x.net)||!Number.isFinite(x.net/x.before))
        throw Error('Invalid settled training result');
      return x.net/x.before;
    }),n=values.length;
    const mean=n?avg(values):0;
    const se=n>1?Math.sqrt(sum(values.map(v=>(v-mean)**2))/(n*(n-1))):0;
    return {version,n,mean,se,score:mean-se,withoutBest:sum(values)-Math.max(0,...values)};
  });
  const candidates=stats.filter(s=>s.n>=5&&s.score>0&&s.withoutBest>0).sort((a,b)=>b.score-a.score);
  const choice=candidates[0]?.version??(stats.every(s=>s.n<5)?stats[0].version:'cash');
  return {choice,stats};
}

function wallet(){return {cash:700,verifiedCash:700,peak:700,drawdown:0,rows:[],position:null,pending:null};}
function mark(w,equity){
  w.peak=Math.max(w.peak,equity);
  w.drawdown=Math.max(w.drawdown,1-equity/w.peak);
}
function finish(w){
  const fills=w.rows.filter(r=>r.shares>0),nets=fills.map(r=>r.net);
  const verified=fills.map(r=>r.verifiedFill).filter(Boolean);
  const fees=sum(fills.map(r=>r.fees)),slippage=sum(fills.map(r=>r.slippage)),gross=sum(fills.map(r=>r.gross));
  if(w.position||w.pending||Math.abs(gross-fees-slippage-(w.cash-700))>1e-7)throw Error('Unbalanced book');
  return {balance:w.cash,net:w.cash-700,netPerTrade:nets.length?avg(nets):null,wins:nets.filter(x=>x>0).length,
    trades:nets.length,fees,slippage,gross,drawdownPct:w.drawdown*100,lessBestDay:sum(nets)-Math.max(0,...nets),
    verified:{trades:verified.length,wins:verified.filter(r=>r.net>0).length,net:w.verifiedCash-700},
    uncertain:fills.filter(x=>x.uncertain).length,days:w.rows.length};
}

export function trainIntraday(sessions,rules,{market,stress=false,delayed=false,rotation=false,record=()=>{}}={}){
  const coin=market==='crypto',fee=stress?2:1,slip=(coin ? .001 : .0002)*(stress?2:1),lag=delayed?3:2;
  if(!['stocks','crypto'].includes(market)||!Object.keys(rules).length)throw Error('Missing series or rules');
  const arms=Object.keys(rules),books=Object.fromEntries([...arms,'adaptive'].map(k=>[k,wallet()]));
  const versions=Object.fromEntries(arms.map(k=>[k,books[k].rows]));
  const log=[],symbolsSeen=new Set();
  let prevDate='',examined=0,skipped=0;
  for(let d=0;d<sessions.length;d++){
    const {date,bars,previous,previousDate}=sessions[d];
    if(!validSessionDate(date)||!validSessionDate(previousDate)||previousDate>=date)throw Error('Invalid prior date');
    if(date<=prevDate)throw Error('Sessions must be chronological');
    const {choice,stats}=learnPrior(versions,date);
    const names=Object.keys(bars).sort(),size=bars[names[0]]?.length;
    if(!names.length||!(coin?[96]:[390,210]).includes(size)||names.some(x=>bars[x].length!==size))throw Error('Invalid market clock');
    // No sleeps or wall-clock reads. The exchange calendar anchors every price event.
    const step=coin?900000:60000;
    const open=coin?Date.parse(date):Date.parse(usMarketSession(Date.parse(date)+12*3600000).nextOpen);
    const end=coin?open+86400000:Date.parse(usMarketSession(open).closesAt);
    const priorClock=coin?null:usMarketSession(Date.parse(previousDate)+16*3600000);
    const priorEnd=coin?Date.parse(previousDate)+86400000:Date.parse(priorClock.nextOpen);
    if(!coin&&!priorClock.open)throw Error('Invalid prior session');
    if(!Number.isFinite(open)||priorEnd!==open||new Date(open).toISOString().slice(0,10)!==date||open+size*step!==end)
      throw Error('Calendar or prior session mismatch '+date);
    const stamp=i=>new Date(open+i*step).toISOString();
    const last=coin?95:size-5,cutoff=coin?80:size-90;
    const expectedPrior=coin?96:(Date.parse(priorClock.closesAt)-Date.parse(usMarketSession(Date.parse(previousDate)+12*3600000).nextOpen))/step;
    const prior={},prefix={},universe=rotation?[names[d%names.length]]:names;
    const session={date,previousDate,opensAt:stamp(0),closesAt:stamp(size),asOf:prevDate||null,choice,stats,available:universe.length,events:[]};
    const emit=(index,event)=>{
      const e=Object.freeze({at:stamp(index),...event});
      session.events.push(e);record({date,...e});
    };
    emit(0,{type:'preopen',choice,previousDate,asOf:session.asOf});
    for(const symbol of universe){
      if(!previous[symbol]||previous[symbol].length!==expectedPrior||!Array.from(previous[symbol]).every(clean)){
        skipped++;continue;
      }
      prior[symbol]=Object.freeze(previous[symbol].map(expose));prefix[symbol]=[];
      symbolsSeen.add(symbol);examined++;
    }
    for(const [key,w] of Object.entries(books)){
      w.attempted=w.cash<=2*fee||(key==='adaptive'&&choice==='cash');
      w.row={date,before:w.cash,net:0,reason:w.cash<=2*fee?'exhausted':w.attempted?'no-edge':'flat'};
    }
    for(let i=0;i<=last;i++){
      const settle=(key,w,price,reason,at)=>{
        const pos=w.position,{symbol,shares,entry}=pos;
        const gross=shares*(price-entry),slippage=shares*(entry+price)*slip,fees=2*fee;
        w.cash=ticketBalance(w.row.before,shares,price,slip);
        Object.assign(w.row,pos,{exit:price,sell:i,gross,fees,slippage,net:w.cash-w.row.before,reason});
        w.position=null;mark(w,w.cash);
        emit(at,{type:'exit',key,price,i,symbol,reason,net:w.row.net,observed:at===i?'open':'bar-close'});
      };
      // Open auction. Never inspect a later print to grant or deny a fill.
      for(const [key,w] of Object.entries(books)){
        if(w.pending?.buy===i){
          const request=w.pending;w.pending=null;
          const b=bars[request.symbol][i],p=b?.open;
          const cancel=reason=>{
            w.row.reason=reason;
            emit(i,{type:'cancel',key,symbol:request.symbol,reason,i});
          };
          if(!validOpen(b)||!prefix[request.symbol]){cancel('entry-gap');continue;}
          if(p<=request.stop||p>=request.target){cancel('invalidated');continue;}
          const shares=ticketUnits(w.cash,p,request.target,fee,slip);
          if(!shares){cancel('cost-veto');continue;}
          w.position={...request,entry:p,shares};
          emit(i,{key,type:'fill',symbol:request.symbol,i,price:p,shares});
        }
        const pos=w.position;
        if(!pos)continue;
        const {symbol,stop,target}=pos,b=bars[symbol][i];
        if(!validOpen(b)){
          if(i===last)throw Error('Cannot price liquidation');
          pos.uncertain=true;continue;
        }
        if(pos.uncertain)settle(key,w,Math.min(b.open,stop),'unobserved',i);
        else if(b.open<=stop)settle(key,w,b.open,'gap',i);
        else if(b.open>=target)settle(key,w,target,'target',i);
        else if(i===last)settle(key,w,b.open,'session-end',i);
      }
      // Brackets were set before entry. The exact intrabar fill time is unknown.
      for(const [key,w] of Object.entries(books)){
        // An exit at this open is already recorded. Only now can we test
        // whether the interval later confirmed trading at all.
        if(w.row.sell===i){
          const closed=bars[w.row.symbol][i];
          if(!clean(closed)||closed.volume===0)w.row.uncertain=true;
        }
        const pos=w.position;
        if(!pos)continue;
        const b=bars[pos.symbol][i];
        if(!clean(b)){pos.uncertain=true;continue;}
        if(b.volume===0){w.row.uncertain=true;continue;}
        if(b.low<=pos.stop)settle(key,w,pos.stop,'stop',i+1);
        else if(b.high>=pos.target)settle(key,w,pos.target,'target',i+1);
        else mark(w,pos.shares*b.close*(1-slip));
      }
      if(i>=cutoff)continue;
      // At close append just this completed minute to each eligible stream.
      for(const symbol of Object.keys(prefix)){
        const bar=bars[symbol][i];
        if(!clean(bar)){delete prefix[symbol];continue;}
        prefix[symbol].push(expose(bar));
      }
      if(i+lag>cutoff)continue;
      const clock=Object.freeze({at:stamp(i+1),earliestFill:stamp(i+lag),sessionClose:stamp(size),previousDate});
      const offers={};
      for(const key of arms){
        if(books[key].attempted&&(choice!==key||books.adaptive.attempted))continue;
        for(const symbol of Object.keys(prefix)){
          const proposal=rules[key](Object.freeze(prefix[symbol].slice()),prior[symbol],clock);
          if(!proposal)continue;
          const {stop,target}=proposal,close=prefix[symbol].at(-1).close;
          if(!(Number.isFinite(stop)&&stop>0&&stop<close&&Number.isFinite(target)&&target>close))throw Error('Invalid proposal '+key+' '+date);
          // Fixed alphabetical tie-break at this timestamp, never the eventual winner.
          offers[key]={symbol,signal:i,buy:i+lag,stop,target,close};
          break;
        }
      }
      for(const [key,w] of Object.entries(books)){
        const v=key==='adaptive'?choice:key;
        if(w.attempted||!offers[v])continue;
        w.attempted=true;w.pending=offers[v];
        emit(i+1,{type:'decision',key,version:v,earliestFill:clock.earliestFill,...w.pending});
      }
    }
    for(const w of Object.values(books)){
      if(w.position||w.pending)throw Error('Overnight position');
      // Only now do we know whether the entry and exit minutes traded.
      if(w.row.shares){
        w.row.verifiedFill=verifiedTicket(w.verifiedCash,w.row,w.row.exit,fee,slip);
        if(w.row.verifiedFill)w.verifiedCash=w.row.verifiedFill.balance;
      }
      w.rows.push({...w.row,balance:w.cash});
    }
    emit(size,{type:'close',balance:books.adaptive.cash,net:books.adaptive.row.net,reason:books.adaptive.row.reason});
    log.push(session);prevDate=date;
  }
  return {symbols:[...symbolsSeen].sort(),examined,skipped,log,
    results:Object.fromEntries(Object.entries(books).map(([k,w])=>[k,finish(w)])),
    accounts:Object.fromEntries(Object.entries(books).map(([k,w])=>[k,w.rows]))};
}
