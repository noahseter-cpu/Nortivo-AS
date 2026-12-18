import { fail } from '../terminal/security.mjs';

// Research only. This module has no exchange client, broker, keys or order adapter.
export const STRATEGIES = Object.freeze(['trend','breakout','reversion','retest']);
export const WARMUP=55;
const avg=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
const round=(n,d=4)=>Number(n.toFixed(d));
const cents=amount=>Math.round(amount*100);
const iso=t=>new Date(t).toISOString();
const defaults={initialCash:10000,feeBps:60,slippageBps:10,riskBps:50,maxExposurePct:25,maxDrawdownPct:10};
const bounds={initialCash:[100,1000000],feeBps:[0,300],slippageBps:[0,300],riskBps:[1,100],maxExposurePct:[1,100],maxDrawdownPct:[1,30]};

export function paperConfig(options={}){
  if(!options||typeof options!=='object'||Array.isArray(options)||Object.keys(options).some(k=>!Object.hasOwn(bounds,k)))
    fail('INVALID_SIMULATION','Use supported spot simulation settings.',400);
  const config={...defaults,...options};
  for(const [name,[min,max]] of Object.entries(bounds)){
    if(!Number.isInteger(config[name])||config[name]<min||config[name]>max)
      fail('INVALID_SIMULATION','Check simulation costs, balance and risk limits.',400);
  }
  return config;
}
export function validateSeries(data,now) {
  const {bars,intervalMs}=data;
  if(!Array.isArray(bars)||bars.length<100||bars.length>3000||![300000,900000,3600000].includes(intervalMs)||!Number.isSafeInteger(now))
    fail('CRYPTO_HISTORY','Insufficient completed price history.',422);
  for(const [i,b] of bars.entries()){
    if(!b||b.complete===false||!Number.isSafeInteger(b.time)||b.time<0||b.time%intervalMs!==0||b.time+intervalMs>now||
       (i&&b.time-bars[i-1].time!==intervalMs)||![b.open,b.close,b.high,b.low].every(n=>Number.isFinite(n)&&n>=1e-8&&n<=1e12)||
       b.low>Math.min(b.open,b.close)||b.high<Math.max(b.open,b.close)||!Number.isFinite(b.volume)||b.volume<=0)
      fail('CRYPTO_HISTORY','The history has missing, unfinished or invalid bars.',422);
  }
}
// Bullish mirror of the three-candle breakout/retest. Freeze the gap
// endpoints when the third bar closes. Only the newest qualifying gap
// can be tested, once, during the next six candles. No zone redrawing.
function firstRetest(bars,i) {
  const bar=bars[i];
  for(let end=i-1;end>=i-6;end--){
    const before=bars[end-2],impulse=bars[end-1],after=bars[end];
    const floor=before.high,ceiling=after.low;
    if(ceiling<=floor||impulse.close<=impulse.open)continue;
    const prior=bars.slice(end-21,end-1);
    if(impulse.close<=Math.max(...prior.map(b=>b.high))||
       impulse.close-impulse.open<1.5*avg(prior.map(b=>b.high-b.low)))continue;
    if(bars.slice(end+1,i).some(b=>b.low<=ceiling))return null;
    if(bar.low<floor||bar.low>ceiling||bar.close<=ceiling)return null;
    return {floor,ceiling,formedAt:after.time,age:i-end};
  }
  return null;
}

// Indicators see only the completed signal bar and earlier observations.
export function evaluateSpot(bars,i,strategy){
  if(!STRATEGIES.includes(strategy)||!Number.isInteger(i)||i<WARMUP-1||i>=bars.length)
    fail('INVALID_SIMULATION','Choose a strategy with sufficient completed history.',400);
  const b=bars[i], prior=bars.slice(i-20,i), recent=bars.slice(i-19,i+1);
  const fast=avg(recent.map(c=>c.close)),slow=avg(bars.slice(i-49,i+1).map(c=>c.close));
  const slope=slow-avg(bars.slice(i-54,i-4).map(c=>c.close));
  const atr=avg(bars.slice(i-13,i+1).map((c,j)=>{
    const p=bars[i-14+j].close;
    return Math.max(c.high-c.low,Math.abs(c.high-p),Math.abs(c.low-p));
  }));
  const volume=avg(prior.map(c=>c.volume));
  const relativeVolume=volume>0?b.volume/volume:0;
  const base=avg(prior.map(c=>c.close));
  const sigma=Math.sqrt(avg(prior.map(c=>(c.close-base)**2)));
  const channel=Math.max(...prior.map(c=>c.high));
  const rising=fast>slow&&slope>0;
  const range=Math.abs(fast-slow)<=atr && Math.abs(slope)<=atr;
  const regime=range?'range':rising?'rising':fast<slow&&slope<0?'falling':'mixed';
  let setup=false, exit=false, gap=null;
  if(strategy==='trend'){
    setup=rising&&b.close>fast&&bars[i-1].close<=base;
    exit=b.close<fast||fast<slow;
  }else if(strategy==='breakout'){
    setup=rising&&b.close>channel&&relativeVolume>=1.25;
    exit=b.close<Math.min(...prior.slice(-10).map(c=>c.low));
  }else if(strategy==='retest'){
    gap=firstRetest(bars,i);
    setup=rising&&!!gap;
  }else{
    setup=range&&sigma>0&&bars[i-1].close<base-2*sigma&&b.close>=base-2*sigma&&b.close<base;
    exit=b.close>=base||!range;
  }
  const veto=atr<=0?'flat_market':relativeVolume<0.5?'low_volume':b.high-b.low>3*atr?'large_shock':null;
  return {strategy,gap,signal:veto?'wait':setup?'entry':'wait',exit,regime,veto,atr,relativeVolume,fast,slow,channel,mean:base,close:b.close};
}

// Compare friction to a scale, not a predicted return. A range trade has
// only the distance back to its mean. Retests have a fixed gross 2R target.
// Trend and breakout use a two-ATR scale rather than a price forecast.
export function costCheck(signal,strategy,cfg,reference=signal.close) {
  const slip=cfg.slippageBps/10000,fee=cfg.feeBps/10000;
  const breakEvenPct=100*((1+slip)*(1+fee)/((1-slip)*(1-fee))-1);
  const distance=strategy==='reversion'?signal.mean-reference:
    strategy==='retest'?(signal.gap?2*(reference-retestStop(signal)):0):2*signal.atr;
  const scalePct=100*Math.max(0,distance)/reference;
  // Compare the actual cost and proceeds for one unit. Subtracting 1 in a
  // percentage can turn exact ties into apparent gains. Scale the tolerance
  // to the instrument, including coins worth a small fraction of a dollar.
  const paid=reference*(1+slip)*(1+fee);
  const received=(reference+distance)*(1-slip)*(1-fee);
  const covered=received-paid>16*Number.EPSILON*Math.max(paid,received);
  return {breakEvenPct:round(breakEvenPct),scalePct:round(scalePct),covered};
}
export function screened(signal,strategy,cfg){
  const cost=costCheck(signal,strategy,cfg);
  return {...signal,strategy,cost,...(signal.signal==='entry'&&!cost.covered?{signal:'wait',veto:'costs'}:{})};
}
const retestStop=signal=>signal.gap.floor-.1*signal.atr;
export function initialLedger(cfg){
  return {cash:cfg.initialCash,peak:cfg.initialCash,equity:cfg.initialCash,maxDrawdown:0,position:null,
    fills:[],costSkips:0,realized:0,entryDay:null,dayEntries:0,dailySkips:0,closedTrades:0,winningTrades:0,fees:0,slippage:0,exposed:0,steps:0,halted:false,cooldown:0};
}
// One transition per completed bar. Fill the previous bar's signal at this open,
// then check stops. A gap through a stop fills at the worse open, never the stop.
export function advancePaper(state,cfg,signal,bar,screenConfig=cfg) {
  if(state.halted)return;
  const slip=cfg.slippageBps/10000,fee=cfg.feeBps/10000;
  const record=(side,qty,reference,reason)=>{
    const price=reference*(side==='buy'?1+slip:1-slip),cost=qty*price*fee;
    state.fees+=cost;state.slippage+=qty*Math.abs(price-reference);
    state.cash+=(side==='buy'?-1:1)*qty*price-cost;
    state.fills.push({barTime:iso(bar.time),side,reason,quantity:round(qty,8),price:round(price,8),fee:round(cost,6)});
    if(state.fills.length>40)state.fills.shift();
  };
  const sell=(reference,reason)=>{
    const p=state.position;
    record('sell',p.qty,reference,reason);
    state.closedTrades++;
    // Remove only floating-point noise from a round trip at break-even.
    const tolerance=16*Number.EPSILON*Math.max(1,Math.abs(p.before),Math.abs(state.cash));
    if(Math.abs(state.cash-p.before)<=tolerance)state.cash=p.before;
    const pnl=state.cash-p.before;
    state.realized=(state.realized??0)+pnl;
    if(pnl>0)state.winningTrades++;
    state.position=null;
    state.cooldown=3;
  };
  if(!state.position&&!state.cooldown&&signal.veto==='costs')state.costSkips++;
  // An upward gap can erase a reversal's room to the mean. Stress the
  // original screened decisions at higher costs using the same entry filter.
  const retest=signal.strategy==='retest',day=iso(bar.time).slice(0,10);
  if(day!==state.entryDay){state.entryDay=day;state.dayEntries=0;}
  const allowedOpen=signal.signal==='entry'&&Math.abs(bar.open-signal.close)<=signal.atr&&
    (!retest||bar.open>signal.gap.ceiling);
  if(state.position&&(signal.exit||bar.open<=state.position.stop)){
    sell(bar.open,bar.open<=state.position.stop?'gap_stop':'rule_exit');
  }else if(!state.position&&state.cooldown>0)state.cooldown--;
  else if(!state.position&&allowedOpen&&retest&&state.dayEntries>=3){
    state.dailySkips++;
  }else if(!state.position&&allowedOpen&&signal.cost&&!costCheck(signal,signal.strategy,screenConfig,bar.open).covered){
    state.costSkips++;
  }else if(!state.position&&allowedOpen){
    const price=bar.open*(1+slip),stop=retest?retestStop(signal):bar.open-2*signal.atr;
    const loss=price*(1+fee)-stop*(1-slip)*(1-fee);
    const riskQty=state.cash*cfg.riskBps/10000/loss;
    const exposureQty=state.cash*cfg.maxExposurePct/100/(price*(1+fee));
    const qty=Math.floor(Math.min(riskQty,exposureQty)*1e8)/1e8;
    if(qty>0 && stop>0){
      state.dayEntries++;
      state.position={qty,stop,before:state.cash,target:retest?bar.open+2*(bar.open-stop):null};
      record('buy',qty,bar.open,'next_open');
    }
  }
  if(state.position){
    state.exposed++;
    const {stop,target}=state.position;
    // The open is known. If the path inside this candle is ambiguous,
    // charge the stop before a possible target. Never assume price improvement.
    if(target&&bar.open>=target)sell(target,'target');
    else if(bar.low<=stop)sell(stop,'protective_stop');
    else if(target&&bar.high>=target)sell(target,'target');
    // A trailing adjustment based on this close applies from the next bar.
    else if(!target)state.position.stop=Math.max(stop,bar.close-2*signal.atr);
  }
  state.steps++;
  state.equity=state.cash+(state.position?.qty||0)*bar.close*(1-slip)*(1-fee);
  state.peak=Math.max(state.peak,state.equity);
  // Compare at the same cent precision as displayed equity. Count completed
  // 0.0001% steps so even a one-cent cushion on a large account is retained.
  const peakCents=cents(state.peak),equityCents=cents(state.equity);
  const drawdownUnits=Math.max(Math.round(state.maxDrawdown*1e6),
    Math.floor((peakCents-equityCents)*1e6/peakCents));
  state.maxDrawdown=drawdownUnits/1e6;
  if(drawdownUnits>=cfg.maxDrawdownPct*10000){
    // Close-mark circuit breaker: no fabricated closing fill. Freeze liquidation NAV.
    state.halted=true;
  }
}
export function results(state,cfg){
  return {equity:cents(state.equity)/100,returnPct:round((state.equity/cfg.initialCash-1)*100),
    maxDrawdownPct:round(state.maxDrawdown*100),closedTrades:state.closedTrades,
    avgClosedPnl:state.closedTrades&&Number.isFinite(state.realized)?round(state.realized/state.closedTrades,2):null,
    dailySkips:state.dailySkips??0,target:state.position?.target?round(state.position.target,8):null,
    winRatePct:state.closedTrades?round(100*state.winningTrades/state.closedTrades,2):null,
    exposurePct:state.steps?round(100*state.exposed/state.steps,2):0,
    costSkips:state.costSkips,fees:round(state.fees,2),slippage:round(state.slippage,2),halted:state.halted,
    openQty:round(state.position?.qty||0,8),stop:state.position?round(state.position.stop,8):null};
}

export function compareCrypto(data,options,now){
  const cfg=paperConfig(options);
  validateSeries(data,now);
  const {bars,intervalMs}=data,last=bars.at(-1);
  const split=bars.length-Math.floor((bars.length-WARMUP)*.25);
  const stress={...cfg,feeBps:cfg.feeBps*2,slippageBps:cfg.slippageBps*2};
  function hold(start){
    const f=cfg.feeBps/10000,s=cfg.slippageBps/10000;
    return round((last.close*(1-s)*(1-f)/(bars[start].open*(1+s)*(1+f))-1)*100);
  }
  const comparisons=STRATEGIES.map(strategy=>{
    const raw=initialLedger(cfg),all=initialLedger(cfg),tail=initialLedger(cfg),costly=initialLedger(stress);
    for(let i=WARMUP;i<bars.length;i++){
      const base=evaluateSpot(bars,i-1,strategy),signal=screened(base,strategy,cfg);
      advancePaper(raw,cfg,base,bars[i]);
      advancePaper(all,cfg,signal,bars[i]);
      advancePaper(costly,stress,signal,bars[i],cfg);
      if(i>=split)advancePaper(tail,cfg,signal,bars[i]);
    }
    const current=screened(evaluateSpot(bars,bars.length-1,strategy),strategy,cfg);
    const warnings=[];
    if(tail.closedTrades<10)warnings.push('few_holdout_trades');
    if(all.halted||tail.halted)warnings.push('drawdown_limit');
    if(all.closedTrades&&costly.equity<=cfg.initialCash)warnings.push('cost_sensitive');
    if(all.costSkips)warnings.push('skipped_for_cost');
    if(!all.closedTrades)warnings.push('no_closed_trades');
    if(all.closedTrades&&all.equity<=cfg.initialCash)warnings.push('nonpositive_net_return');
    if(all.dailySkips)warnings.push('daily_entry_limit');
    return {strategy,current,unscreened:results(raw,cfg),net:results(all,cfg),holdout:results(tail,cfg),
      stressed:results(costly,stress),fills:all.fills,warnings};
  });
  return {mode:'backtest',executionEligible:false,config:cfg,pair:data.pair,interval:data.interval,source:data.source,
    sourceUrl:data.sourceUrl,asOf:iso(last.time+intervalMs),bars:bars.length-WARMUP,start:iso(bars[WARMUP].time),
    holdoutStart:iso(bars[split].time),holdoutBars:bars.length-split,buyHoldPct:hold(WARMUP),holdoutBuyHoldPct:hold(split),
    comparisons};
}
