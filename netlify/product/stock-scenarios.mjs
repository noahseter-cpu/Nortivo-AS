// Price-path sensitivity analysis. The eight assumptions have equal representation by
// design, not estimated odds. Costs are applied once, at the end of a single round trip.
import {fail} from '../terminal/security.mjs';
import {
  generateConditionalPaths,
  evaluateTripleBarrier,
  optimizeStopTarget,
  prunePathsWithObservation,
} from './nortivo-theta.mjs';

export const PATHS=4096;
export const SCENARIO_METHOD='block-resample-v2';
// Keep the original sequence of random draws for paired comparisons.
// The sampler and the history namespace are versioned independently of it.
const seedVersion='v1';
const roundoff=16*Number.EPSILON;
const round=x=>Number(x.toFixed(6));
// Price precision must survive conversion back to relative returns. Rounding
// a positive sub-cent median to zero would record a spurious total loss.
export const forecastPrice=x=>x>0&&x<1?Number(x.toPrecision(9)):round(x);
export function displayPrice(value,subDollarDigits=5){
  const digits=value>=1?2:value>0?Math.max(subDollarDigits,4-Math.floor(Math.log10(value))):subDollarDigits;
  return '$'+value.toFixed(Math.min(100,digits));
}
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const mean=xs=>sum(xs)/xs.length;
const sorted=xs=>[...xs].sort((a,b)=>a-b);
function quantile(xs,p) {
  const k=(xs.length-1)*p, i=Math.floor(k);
  return xs[i]+(xs[Math.min(i+1,xs.length-1)]-xs[i])*(k-i);
}
// Average exactly one tail of the empirical distribution. In 4,096 paths
// the worst 5% contains 204.8 observations and the worst 10% contains 409.6.
function lowerTailMean(ordered,divisor){
  const mass=ordered.length/divisor,whole=Math.floor(mass);
  return (sum(ordered.slice(0,whole))+(mass-whole)*ordered[whole])/mass;
}
// Inputs are the sorted net returns and one unrounded mean per equally
// represented family. Removing one family tests reliance on that assumption.
export function scenarioPayoff(ordered,caseMeans){
  const gains=ordered.filter(x=>x>0),losses=ordered.filter(x=>x<0);
  const win=gains.length?mean(gains):null,loss=losses.length?mean(losses):null;
  return {
    wins:gains.length,losses:losses.length,flat:ordered.length-gains.length-losses.length,
    averageWinPct:win===null?null:round(win),averageLossPct:loss===null?null:round(loss),
    expectedShortfall95Pct:round(lowerTailMean(ordered,20)),
    // Flat paths contribute nothing to the ratio of wins to losses.
    breakEvenWinPct:win===null||loss===null?null:round(100*(-loss)/(win-loss)),
    meanWithoutBestCasePct:round(mean(sorted(caseMeans).slice(0,-1)))
  };
}
export function adviserTicket({positionUsd:cash,roundTripFeeUsd,slippageBps},multiple=1) {
  const fee=multiple*roundTripFeeUsd,slip=multiple*slippageBps/1e4;
  const N=(cash-fee)/(1+slip);
  // N*r - F - N*s*(2+r) = 0. Reserve both fees, including the sell leg.
  // Keep full precision until presentation. A move that exactly pays the
  // costs can still leave a few ulps from divisions of decimal prices.
  function netPct(r){
    const profit=N*(r-slip*(2+r))-fee;
    return Math.abs(profit)<=roundoff*cash?0:100*profit/cash;
  }
  const threshold=(fee/N+2*slip)/(1-slip);
  // Test the rounded exit in the same ledger. Rounding to the nearest cent
  // can erase the whole fee on low-priced shares, or overstate exact ties.
  function coverPrice(entry,digits=Math.max(8,7-Math.floor(Math.log10(entry)))){
    const price=entry*(1+threshold), scale=10**digits;
    const units=Math.round(price*scale);
    if(!Number.isSafeInteger(units))return price;
    return (units+Number(netPct(units/scale/entry-1)<0))/scale;
  }
  return {netPct,coverPrice,flatCost:fee+2*N*slip,threshold};
}
export function adviserTerms(body) {
  const intraday=body.analysis==='intraday';
  const {positionUsd=intraday?250:1000,roundTripFeeUsd=2,slippageBps=2,
    lang='en',horizon=intraday?'close':'20d'}=body;
  if (![positionUsd,roundTripFeeUsd,slippageBps].every(Number.isFinite)||
      positionUsd<10||positionUsd>1e6||roundTripFeeUsd<0||roundTripFeeUsd>1000||
      2*roundTripFeeUsd>=positionUsd||slippageBps<0||slippageBps>200||
      !['nb','en'].includes(lang)||!(intraday?['30m','60m','close']:['5d','20d']).includes(horizon))
    fail('INVALID_ANALYSIS','Check the time window and budget. The budget must cover even twice the stated fees.',400);
  const normal=adviserTicket({positionUsd,roundTripFeeUsd,slippageBps});
  return {positionUsd,roundTripFeeUsd,slippageBps,horizon,lang,
    breakEvenPct:round(normal.threshold*100),costUsd:round(normal.flatCost)};
}
// Uniform draws from overlapping, non-wrapping triples give the edges
// less weight. Center each position over the starts that can reach it.
// Every prefix then has zero expected innovation, even at a partial bar.
export function centeredReturnBlocks(returns){
  const count=returns.length-2;
  const centers=[0,1,2].map(j=>mean(returns.slice(j,j+count)));
  return Array.from({length:count},(_,i)=>centers.map((center,j)=>returns[i+j]-center));
}
function generator(key){
  let state=2166136261;
  for(const c of key) state=Math.imul(state^c.charCodeAt(0),16777619);
  return ()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
}
export function forwardPaths({bars,analysis,asOf,decisionAt=asOf,session,instrumentId,barAsOf,price},terms) {
  const intra=analysis==='intraday',nb=terms.lang==='nb';
  // A validated quote may be a few seconds old. Start the holding period at
  // the assessment, without adding those seconds to time left in the session.
  const start=Date.parse(decisionAt),close=Date.parse(session.closesAt);
  const remaining=(close-start)/300000;
  if(intra&&(!Number.isFinite(remaining)||!(start>=Date.parse(asOf))))return null;
  const span=intra?(terms.horizon==='close'?remaining:parseInt(terms.horizon,10)/5):parseInt(terms.horizon,10);
  if(!Number.isFinite(span)||span<=0||span>78||(intra&&span>remaining)||bars.length<(intra?12:40))return null;
  const values=bars.map(b=>b.close);
  if(![price,...values].every(n=>Number.isFinite(n)&&n>0))return null;
  const returns=values.slice(1).map((v,i)=>Math.log(v/values[i]));
  if(!returns.every(r=>Number.isFinite(r)&&Math.abs(r)<Math.log(2)))return null;
  const avg=mean(returns),residuals=returns.map(r=>r-avg);
  const sigma=Math.sqrt(sum(residuals.map(r=>r*r))/(returns.length-1));
  if(!Number.isFinite(sigma)||sigma<1e-8)return null;
  const recent=mean(returns.slice(-Math.min(8,Math.ceil(returns.length/3))));
  const clip=v=>Math.min(0.35*sigma,Math.max(-0.35*sigma,v));
  const drift=clip(avg),momentum=clip(0.5*recent+0.5*avg);
  const anchor=Math.log(mean(values.slice(-10))/price);
  const steps=Math.ceil(span),random=generator([instrumentId,barAsOf,analysis,terms.horizon,seedVersion].join('|'));
  const blocks=centeredReturnBlocks(returns);
  const normal=adviserTicket(terms),stress=adviserTicket(terms,2);
  // A valid ticket may have room for doubled fees but no principal left at 3x.
  // Compare the very same paths. Additional diagnostics never consume RNG draws.
  const triple=terms.positionUsd>3*terms.roundTripFeeUsd?adviserTicket(terms,3):null;
  const tripled=[],drawdowns=[];
  const names=nb?['Nylig trend','Uten trend','Fortsatt momentum','Tilbake mot snittet','Trendskifte','Økt volatilitet','Positivt sjokk','Negativt sjokk']:
    ['Recent drift','Sideways','Momentum continues','Mean reversion','Trend reverses','Higher volatility','Upside shock','Downside shock'];
  const groupSize=PATHS/names.length, paths=[],doubled=[],cases=[],exits=[],caseMeans=[];
  const labels=nb?{'30m':'Neste 30 minutter','60m':'Neste 60 minutter',close:'Til børsslutt','5d':'5 børsdager','20d':'20 børsdager'}:
    {'30m':'Next 30 minutes','60m':'Next 60 minutes',close:'Until market close','5d':'5 trading sessions','20d':'20 trading sessions'};
  // Resample adjacent blocks to retain some serial dependence. Evolve a separate
  // income-free price path for each scenario. An incomplete final interval is scaled.
  for(let c=0;c<names.length;c++){
    const sample=[];
    for(let i=0;i<groupSize;i++){
      let log=0,peak=0,decline=0,block;
      const shockStep=Math.floor(random()*steps);
      for(let j=0;j<steps;j++){
        if(j%3===0)block=blocks[Math.floor(random()*blocks.length)];
        const dt=Math.min(1,span-j);
        const pull=c===3?clip((anchor-log)*0.2):0;
        const mu=[drift,0,momentum,pull,-momentum,0,0,0][c];
        const shock=j===shockStep&&c>=6?(c===6?1:-1)*sigma*(2+2*random()):0;
        log+=mu*dt+Math.sqrt(dt)*(block[j%3]*(c===5?1.6:1)+shock);
        peak=Math.max(peak,log);
        decline=Math.max(decline,peak-log);
      }
      if(!Number.isFinite(log)||Math.abs(log)>4)return null;
      // Centred blocks can cancel to within floating-point precision. An
      // unchanged exit must never count as a gain, even on a free ticket.
      const r=Math.abs(log)<=roundoff?0:Math.expm1(log);
      const exit=price*(1+r);
      exits.push(exit);
      // Peak-to-trough decline in simulated marks, including entry. Neither
      // intrabar extremes nor executable stop prices can be inferred from these.
      drawdowns.push(decline<=roundoff?0:-100*Math.expm1(-decline));
      if(triple)tripled.push(triple.netPct(r));
      sample.push(normal.netPct(r));doubled.push(stress.netPct(r));
    }
    paths.push(...sample);
    caseMeans.push(mean(sample));
    cases.push({label:names[c],medianPct:round(quantile(sorted(sample),.5)),positivePct:round(100*sample.filter(v=>v>0).length/groupSize)});
  }
  const ordered=sorted(paths),stressed=sorted(doubled);
  const payoff=scenarioPayoff(ordered,caseMeans);
  const good=payoff.wins;
  const prices=sorted(exits),drops=sorted(drawdowns);
  const drawdown={medianPct:round(quantile(drops,.5)),p90Pct:round(quantile(drops,.9))};
  const tripleCosts=triple?{positivePct:round(100*tripled.filter(x=>x>0).length/PATHS),
    meanPct:round(mean(tripled))}:null;
  // All paths have the same exit rule. Report market prices in USD separately
  // from returns on the full ticket after fees and adverse fills.
  const endpoint={
    startAt:intra?new Date(start).toISOString():null,
    endAt:intra?new Date(terms.horizon==='close'?close:start+span*300000).toISOString():null,
    entryPrice:price,breakEvenPrice:normal.coverPrice(price),
    aboveEntryCount:prices.filter(p=>p>price).length,meanPrice:forecastPrice(mean(prices)),
    p10:forecastPrice(quantile(prices,.1)),p50:forecastPrice(quantile(prices,.5)),p90:forecastPrice(quantile(prices,.9))
  };
  return {method:SCENARIO_METHOD,count:PATHS,caseSize:groupSize,sampleBars:bars.length,steps,endpoint,drawdown,tripleCosts,
    horizonLabel:labels[terms.horizon],positiveCount:good,positivePct:round(100*good/PATHS),
    stressMeanPct:round(mean(doubled)),stressPositivePct:round(100*doubled.filter(x=>x>0).length/PATHS),
    meanPct:round(mean(paths)),p10:round(quantile(ordered,.1)),p50:round(quantile(ordered,.5)),p90:round(quantile(ordered,.9)),
    worstDecilePct:round(lowerTailMean(ordered,10)),stressMedianPct:round(quantile(stressed,.5)),
    cases,majority:good>PATHS/2,robustCases:cases.filter(t=>t.medianPct>0).length,
    thinHistory:steps>returns.length||bars.length<20,calibrated:false,payoff};
}

/**
 * State-conditioned autoregressive path analysis p_theta(x_{t+1} | x_{1:t}) with
 * Triple-Barrier First-Passage Odds, Stop-Hunt Trap detection, Optimal Bracket search,
 * Limit-Order Fill Probability Grid, and GARCH(1,1) volatility baseline.
 */
export function conditionalPathAnalysis({
  bars,
  analysis = 'intraday',
  instrumentId = 'UNKNOWN',
  barAsOf = null,
  horizonSteps = null,
  numPaths = 1024,
  side = null,
  stopLossPct = null,
  takeProfitPct = null,
} = {}, terms = null) {
  if (!Array.isArray(bars) || bars.length < 36) return null;
  const intra = analysis === 'intraday';
  const defaultSteps = horizonSteps
    ?? (intra ? (terms?.horizon === '30m' ? 6 : terms?.horizon === '60m' ? 12 : 18) : (terms?.horizon === '5d' ? 5 : 20));
  const feeBps = terms && terms.positionUsd > 0 ? Math.max(0, (terms.roundTripFeeUsd / terms.positionUsd) * 5000) : 5;
  const slipBps = Number.isFinite(terms?.slippageBps) ? terms.slippageBps : 2;
  const model = generateConditionalPaths(bars, {
    horizonSteps: defaultSteps,
    numPaths,
    seedKey: `cond|${instrumentId}|${barAsOf || bars.length}|${defaultSteps}|${numPaths}`,
    retainPaths: true,
    feeBps,
    slippageBps: slipBps,
  });
  if (!model) return null;

  const evalSide = side || (model.direction === 'short' ? 'short' : 'long');
  const defaultStop = Number.isFinite(stopLossPct) ? stopLossPct : Math.max(0.25, Number((model.horizonSigmaPct * 0.75).toFixed(3)));
  const defaultTarget = Number.isFinite(takeProfitPct) ? takeProfitPct : Number((defaultStop * 2.0).toFixed(3));
  const tripleBarrier = evaluateTripleBarrier(model, {
    side: evalSide,
    stopLossPct: defaultStop,
    takeProfitPct: defaultTarget,
    makerFeeBps: Math.max(1, feeBps * 0.4),
    takerFeeBps: feeBps,
    slippageBps: slipBps,
  });
  const optimalBracket = optimizeStopTarget(model, {
    side: evalSide,
    makerFeeBps: Math.max(1, feeBps * 0.4),
    takerFeeBps: feeBps,
    slippageBps: slipBps,
  });

  const { _paths, ...publicModel } = model;
  return {
    ...publicModel,
    tripleBarrier,
    optimalBracket: optimalBracket
      ? { side: optimalBracket.side, testedCount: optimalBracket.testedCount, best: optimalBracket.best }
      : null,
    _model: model,
  };
}

export function updateConditionalForecastWithTick(analysisResult, observedPrices, opts = {}) {
  const model = analysisResult?._model || analysisResult;
  return prunePathsWithObservation(model, observedPrices, opts);
}
