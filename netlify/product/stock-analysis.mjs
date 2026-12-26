import {trackForecast} from './stock-learning.mjs';
import {readWithin} from './adviser-deadline.mjs';
import {researchContext} from './stock-context.mjs';
import {adviserTerms,displayPrice,forecastPrice} from './stock-scenarios.mjs';
import {composeAdvisor,checkedWatch,currentAdvisor,watchStillCurrent,feedScopes,watchScopes,scopesCurrent} from './stock-adviser.mjs';
import {marketWatch} from './market-watch.mjs';
import {chartDiagnostics} from './stock-quant.mjs';
import { usMarketSession } from '../research/us-market-session.mjs';
import { fail } from '../terminal/security.mjs';
import { decimal, rightsFor, publishedSession, providerEvidenceScope, dataProviderFor, NORTIVO_ENGINE_PROVIDER, NORTIVO_ENGINE_NAME, ownerMarketActive } from './providers-core.mjs';
import { instrument } from './providers-data.mjs';
import { isOwnerContext } from './owner.mjs';
import { AI_MODELS } from './ai.mjs';

// These are descriptive screening rules. They never enter the order queue,
// broker risk checks or automation worker. All inputs come from server adapters.
const minute = 60_000, interval = 5 * minute, day = 86_400_000;
const iso = ms => new Date(ms).toISOString();
const avg = rows => rows.reduce((sum, n) => sum + n, 0) / rows.length;
const number = value => Number(value.toFixed(8));
const dollars = n => n === 0 ? '$0.00' : displayPrice(n,6);
// Preserve sub-cent differences between the five-minute close and a swing level.
const levelPrice = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:8,useGrouping:false}).format;
const percent = n => (n > 0 ? '+' : '') + n.toFixed(2) + '%';
const metric = (label, value) => ({ label, value });
const nowFor = ctx => typeof ctx.clock === 'function' ? ctx.clock() : ctx.now;

function invalid() {
  fail('PROVIDER_INVALID_DATA', 'The source did not confirm the selected listing and its price history.', 502);
}
function checkedBar(bar) {
  const [open, high, low, close] = ['open','high','low','close'].map(name => Number(decimal(bar[name])));
  const volume = Number(bar.volume);
  if (!open || !high || !low || !close || high < Math.max(open,close) || low > Math.min(open,close) ||
      !Number.isFinite(volume) || volume < 0 || volume > Number.MAX_SAFE_INTEGER) invalid();
  return { open, high, low, close, volume };
}
function blocked(base, ...reasons) {
  return { ...base, status:'blocked', regime:'unknown', canExplain:false,
    summary:reasons[0], blockers:reasons, metrics:[], evidence:[], counterevidence:[] };
}
function costs(base, price) {
  // A single hypothetical total, expressed relative to entry notional.
  const move = price * base.costs.roundTripCostBps / 10000;
  return { ...base.costs, breakEvenMove:move < .01 ? forecastPrice(move) : number(move) };
}
function costNote(base, price) {
  return 'Illustrative round trip of ' + base.costs.roundTripCostBps + ' bps costs ' +
    dollars(costs(base, price).breakEvenMove) + ' per share. Actual spreads, slippage and fees can differ.';
}

// All regular US equity sessions include 16:00 UTC (11 AM or noon ET).
// Matching the exchange date avoids interpreting a daily midnight as a close.
// Allow for the licensed delay and then a 15-minute publication buffer.
const publication = (close, delayMinutes) => Date.parse(close) + (15 + delayMinutes) * minute;
function lastSessions(now, delayMinutes) {
  const results = [];
  for (let t = Math.floor(now/day)*day + 16*60*minute, i = 0; i < 90 && results.length < 50; i++, t -= day) {
    const s = usMarketSession(t);
    if (s.open && publication(s.closesAt, delayMinutes) <= now) results.push([iso(t).slice(0,10), s.closesAt]);
  }
  return results.reverse();
}
function capturedAfterClose(data, end, now) {
  // The private IEX adapter instead tags each bar complete at its own source.
  if (data.privateOwnerUse) return true;
  const captured = Date.parse(data.barsFetchedAt);
  return Number.isFinite(captured) && captured >= end && captured <= now;
}
function stockAssessment(base, data, now, capture) {
  if (data.instrumentId !== base.instrumentId || data.historyType !== 'adjusted_daily') invalid();
  if (!base.session.open && !base.session.nextOpen) return blocked(base,'The trading calendar is unavailable.');
  const days = lastSessions(now, base.delayMinutes);
  if (days.length !== 50) return blocked(base,'The calendar cannot confirm 50 consecutive completed sessions.');
  if (!capturedAfterClose(data,publication(days.at(-1)[1],base.delayMinutes),now)) {
    return blocked(base,'The daily history has not refreshed since the latest close and publication buffer.');
  }
  const expected = new Set(days.map(([date]) => date)), available = new Map();
  for (const bar of data.bars) {
    const date = bar?.sessionDate ?? bar?.time?.slice(0,10);
    if (!expected.has(date) || bar.complete === false) continue;
    if ((data.privateOwnerUse && bar.complete !== true) || available.has(date) ||
        !Number.isFinite(Date.parse(bar.time)) || bar.time.slice(0,10) !== date) invalid();
    available.set(date, checkedBar(bar));
  }
  if (available.size !== 50) return blocked(base, 'Need 50 consecutive completed US sessions including the latest published close.');
  const bars = days.map(([date]) => available.get(date)), asOf = days.at(-1)[1];
  const closes = bars.map(row => row.close), price = closes.at(-1);
  const sma20 = avg(closes.slice(-20)), sma50 = avg(closes);
  const change5 = (price / closes.at(-6) - 1) * 100, change20 = (price / closes.at(-21) - 1) * 100;
  const peak = Math.max(...closes.slice(-20)), drawdown = (price / peak - 1) * 100;
  const ranges = bars.slice(-14).map(({high,low}, index) => {
    const prior = closes.at(index-15);
    return Math.max(high, prior) - Math.min(low, prior);
  });
  const trueRange = avg(ranges);
  const regime = price > sma20 && sma20 > sma50 && change20 > 0 ? 'uptrend'
    : price < sma20 && sma20 < sma50 && change20 < 0 ? 'downtrend' : 'mixed';
  const shortAgainst = (regime === 'uptrend' && change5 < 0) || (regime === 'downtrend' && change5 > 0);
  const summary = regime === 'mixed' ? 'The adjusted close, moving averages and 20-session change give mixed evidence.'
    : regime === 'uptrend' ? 'The adjusted close is above the 20-session average, which is above the 50-session average.'
    : 'The adjusted close is below the 20-session average, which is below the 50-session average.';
  capture?.({bars,reference:sma20,closeTimes:days.map(([,end])=>Date.parse(end))});
  return { ...base, status:'observed', regime, price, asOf, barAsOf:asOf, costs:costs(base, price), summary,
    chart:chartDiagnostics(bars),readings:{shortAgainst,belowPeak:drawdown<0},
    metrics:[metric('Adjusted close', dollars(price)),metric('20-session mean', dollars(sma20)),metric('50-session mean', dollars(sma50)),
      metric('5-session change', percent(change5)),metric('20-session change', percent(change20)),
      metric('From 20-session peak close', percent(drawdown)),metric('14-session mean true range', dollars(trueRange))],
    evidence:['Completed adjusted daily bars through ' + days.at(-1)[0] + '.',
      'The last five sessions changed by ' + percent(change5) + ' versus ' + percent(change20) + ' over twenty sessions.'],
    counterevidence:[shortAgainst ? 'The five-session move runs against the longer trend.'
      : 'Both averages use overlapping closes, so their alignment is not independent confirmation.',
      'Adjusted history can change after corporate actions. It does not show executable prices.', costNote(base, price)],
    blockers:[] };
}

function sessionWindow(now, session) {
  if (!session.open) return { reason:'The regular US equity session is closed or the trading calendar is unavailable.' };
  const midnight = Math.floor(now/day)*day;
  const open = Date.parse(usMarketSession(midnight + 8*60*minute).nextOpen), close = Date.parse(session.closesAt);
  if (!Number.isFinite(open) || open > now || !Number.isFinite(close)) return { reason:'The opening time could not be verified.' };
  const count = Math.floor((now-open)/interval);
  if (count < 6) return { reason:'Wait for six complete five-minute bars after the regular open.' };
  if (close-now <= 15*minute) return { reason:'Intraday screening stops 15 minutes before the scheduled close.' };
  return { open, count, end:open + count*interval };
}

// A turn is known at the second close. Reserve the final bar solely for testing
// prior structure, so it can neither create its own reference nor repaint it.
function swingCheck(bars) {
  const pivots = [], last = bars.at(-1);
  for (let i = 1; i < bars.length-1; i++) {
    const a = bars[i-1], b = bars[i];
    const high = a.close > a.open && b.close < b.open;
    const low = a.close < a.open && b.close > b.open;
    if (!high && !low) continue;
    // Flat candles can leave a missing turn. Require four alternating pivots.
    if (pivots.at(-1)?.high === high) pivots.length = 0;
    pivots.push({high, at:i, level:high ? Math.max(a.high,b.high) : Math.min(a.low,b.low)});
  }
  const unknown = {structure:{trend:'unknown',event:'unknown'},metrics:[],
    evidence:'Five-minute structure is unclear. The last two swing highs and lows must move in the same direction.'};
  if (pivots.length < 4) return unknown;
  const [h1,h2] = pivots.filter(p=>p.high).slice(-2), [l1,l2] = pivots.filter(p=>!p.high).slice(-2);
  const rising = h2.level > h1.level && l2.level > l1.level;
  if (!rising && !(h2.level < h1.level && l2.level < l1.level)) return unknown;
  const pivot = rising ? l2 : h2;
  const beyond = price => rising ? price < pivot.level : price > pivot.level;
  if (bars.slice(pivot.at+1,-1).some(b=>beyond(b.close))) {
    return {...unknown, evidence:'An earlier five-minute close already broke this swing level. New structure is unclear.'};
  }
  const crossed = beyond(rising ? last.low : last.high);
  const event = beyond(last.close) ? 'break' : last.close === pivot.level ? 'equal_close'
    : crossed ? (beyond(last.open) ? 'recovered' : 'wick_only') : 'held';
  const outcome = {
    break:'The last five-minute bar closed beyond it.',
    equal_close:'The last five-minute bar closed exactly at that level. No break.',
    wick_only:'Only the wick crossed it. No closing break.',
    recovered:'The last five-minute bar opened beyond it and closed back inside.',
    held:'The last five-minute bar stayed on the same side of that level.',
  };
  return {
    structure:{trend:rising?'rising':'falling',event,level:pivot.level,close:last.close},
    metrics:[metric('Prior swing highs',levelPrice(h1.level)+' → '+levelPrice(h2.level)),
      metric('Prior swing lows',levelPrice(l1.level)+' → '+levelPrice(l2.level))],
    evidence:(rising ? 'After rising swings, the reference is the latest swing low. '
      : 'After falling swings, the reference is the latest swing high. ') + outcome[event],
  };
}

// Revalidate just before AI transmission and again at delivery, including
// idempotent replays. Do not refresh an old interpretation with newer prices.
export function currentAssessment(ctx, assessment) {
  const now = nowFor(ctx), session = usMarketSession(now);
  const marketProvider = dataProviderFor(ctx.env, 'market');
  const expectedSource = marketProvider === NORTIVO_ENGINE_PROVIDER ? NORTIVO_ENGINE_NAME : 'Twelve Data';
  const rights = rightsFor(ctx.env, 'market', marketProvider);
  if (assessment?.status !== 'observed' || !assessment.canExplain || assessment.source !== expectedSource ||
      !rights.ai || !rights.nonDisplay || rights.delayMinutes === null || assessment.delayMinutes !== rights.delayMinutes ||
      (!session.open && !session.nextOpen)) return null;
  if (assessment.analysis === 'intraday') {
    const window = sessionWindow(now,session), stamp = Date.parse(assessment.asOf);
    if (rights.delayMinutes !== 0 || window.reason || window.end !== Date.parse(assessment.barAsOf) ||
        !Number.isFinite(stamp) || stamp < window.end || stamp > now || now-stamp > 30_000) return null;
  } else if (assessment.analysis !== 'stock' || lastSessions(now,rights.delayMinutes).at(-1)?.[1] !== assessment.asOf) return null;
  if (!currentAdvisor(assessment.advisor,ctx.env,now)) return null;
  return { ...assessment, session };
}
function intradayAssessment(base, data, now, capture) {
  const window = sessionWindow(now, base.session);
  if (window.reason) return blocked(base, window.reason);
  const q = data.quote, stamp = Date.parse(q?.asOf);
  if (q?.instrumentId !== base.instrumentId || q.symbol !== base.symbol || q.currency !== 'USD' ||
      q.venue !== base.instrumentId.split(':')[0] || q.source !== data.source || !decimal(q.price) || !Number.isFinite(stamp)) invalid();
  const snapshot = { ...base, asOf:iso(stamp) };
  if (q.marketOpen === false || q.freshness !== 'current' || q.delayMinutes !== 0 || now < stamp ||
      now-stamp > 30_000 || stamp < window.end) {
    return blocked(snapshot, 'Need a current, undelayed quote from the last 30 seconds at or after the last completed bar.');
  }
  if (!capturedAfterClose(data,window.end,now)) {
    return blocked(snapshot,'The five-minute history was not confirmed after the last interval closed.');
  }
  const records = new Map();
  for (const bar of data.bars) {
    const at = Date.parse(bar?.time);
    if (!Number.isFinite(at)) invalid();
    if (at < window.open || at >= window.end || bar.complete === false) continue;
    if ((data.privateOwnerUse && bar.complete !== true) || records.has(at) || (at-window.open) % interval || bar.timeKind !== 'bar_open') invalid();
    records.set(at, checkedBar(bar));
  }
  if (records.size !== window.count) return blocked(snapshot, 'The regular session has missing or unfinished five-minute bars.');
  const bars = Array.from({length:window.count}, (_,i) => records.get(window.open + i*interval));
  if (bars.some(bar => bar.volume <= 0)) return blocked(snapshot, 'Session volume is missing or zero in at least one interval.');
  const price = Number(q.price), last = bars.at(-1), previous = bars.at(-2);
  const volume = bars.reduce((sum, row) => sum + row.volume, 0);
  const vwap = bars.reduce((sum, row) => sum + (row.high + row.low + row.close) / 3 * row.volume, 0) / volume;
  const high = Math.max(...bars.slice(0,3).map(b => b.high)), low = Math.min(...bars.slice(0,3).map(b => b.low));
  const volumeRatio = last.volume / avg(bars.slice(-6,-1).map(row => row.volume));
  const fee = costs(base, price), recent = [previous.close, last.close, price];
  const above = Math.min(...recent) > Math.max(high, vwap) + fee.breakEvenMove;
  const below = Math.max(...recent) < Math.min(low, vwap) - fee.breakEvenMove;
  const regime = volumeRatio < 1 ? 'mixed' : above ? 'uptrend' : below ? 'downtrend' : 'mixed';
  const swing = swingCheck(bars);
  const summary = regime === 'mixed' ? 'Price, opening range, estimated VWAP and volume do not all confirm a direction.'
    : 'Two completed closes and the latest quote are ' + (above?'above':'below') +
      ' the opening range and estimated VWAP by more than the assumed costs.';
  capture?.({bars,reference:vwap,rangeHigh:high,decisionAt:iso(now)});
  return { ...snapshot, price, regime, costs:fee, barAsOf:iso(window.end), summary, status:'observed',
    chart:chartDiagnostics(bars),readings:{belowAverageVolume:volumeRatio<1,rangeCleared:above||below,structure:swing.structure},
    metrics:[metric('Last quote', dollars(price)),metric('Opening 15 min', dollars(low)+' – '+dollars(high)),
      metric('Session VWAP estimate', dollars(vwap)),metric('Last two closes', levelPrice(previous.close)+' → '+levelPrice(last.close)),
      metric('Volume vs previous 5 bars', volumeRatio.toFixed(2)+'×'),metric('Minutes to close', String(Math.floor((Date.parse(base.session.closesAt)-now)/minute))),
      ...swing.metrics],
    evidence:['The quote is ' + percent((price/vwap-1)*100) + ' from the session’s volume-weighted typical bar price.',
      'The latest five-minute volume is ' + volumeRatio.toFixed(2) + '× the average of the previous five intervals.',swing.evidence],
    counterevidence:[volumeRatio < 1 ? 'The latest volume is below the recent average.' :
      'A return inside the opening range or a cross back through estimated VWAP would weaken a breakout.',
      'Bar-based VWAP approximates individual trades. No bid/ask spread, market depth or news has been verified.',
      'One-minute bars and cross-index comparisons were not checked for confirmation.',
      costNote(base, price)], blockers:[] };
}

// Include past sessions for previously issued intraday forecasts. Only the
// originally scheduled timestamps are looked up. Never use a newer quote in
// place of a missing or ambiguous closing bar.
function learningCloses(sample,data,a){
  if(sample.closeTimes)return new Map(sample.closeTimes.map((t,i)=>[t,sample.bars[i].close]));
  const last=Date.parse(a.barAsOf);
  const map=new Map();
  for(const b of data.bars){
    const t=Date.parse(b?.time)+interval;
    if(!Number.isFinite(t)||t>last||t<last-7*day||t%interval)continue;
    if(map.has(t)||b.timeKind!=='bar_open'||b.complete===false||data.privateOwnerUse&&b.complete!==true){
      map.set(t,null);
      continue;
    }
    try{
      const checked=checkedBar(b);
      map.set(t,checked.volume>0?checked.close:null);
    }catch{map.set(t,null);}
  }
  return map;
}

export async function analyzeStock(ctx, body, providers = ctx.providers, {forAI=false,onDelivery}={}) {
  const {instrumentId, analysis, roundTripCostBps = 10} = body || {};
  if (typeof instrumentId !== 'string' || !['stock','intraday'].includes(analysis) ||
      !Number.isFinite(roundTripCostBps) || roundTripCostBps < 0 || roundTripCostBps > 500) {
    fail('INVALID_ANALYSIS','Choose stock or intraday analysis, a listing and a round-trip cost from 0 to 500 bps.',400);
  }
  const selected = instrument(instrumentId);
  const terms = body.advisor===true ? adviserTerms(body) : null;
  const demo = ctx.env.TERMINAL_LOCAL==='true' && ctx.env.PRODUCT_STREAM_FIXTURE==='true';
  const unavailable = (base,reason) => {
    const a=blocked(base,reason);
    if (terms) a.advisor=composeAdvisor(a,terms,null,null,null,demo);
    return a;
  };
  await ctx.requireFeature('market.read');
  if (ctx.entitlements?.tier !== 'pro') fail('UPGRADE_REQUIRED','Stock analysis requires Terminal Pro.',403);
  const owner = isOwnerContext(ctx) && ownerMarketActive(ctx.env);
  const marketProvider = dataProviderFor(ctx.env, 'market');
  const expectedSource = marketProvider === NORTIVO_ENGINE_PROVIDER ? NORTIVO_ENGINE_NAME : 'Twelve Data';
  const rights = () => rightsFor(ctx.env, 'market', marketProvider);
  function checkPermission() {
    if (!owner && !rights().nonDisplay) fail('NON_DISPLAY_PERMISSION_REQUIRED','Stock analysis requires provider permission for calculations.',503);
  }
  checkPermission();
  await ctx.rate('product-stock-analysis',ctx.user.id,12,60_000);
  const delayMinutes = owner ? 0 : rights().delayMinutes;
  const marketScope = () => providerEvidenceScope(ctx.env, owner ? 'alpaca' : marketProvider);
  const originalScope = marketScope();
  // A benchmark read, learning update or SQLite lock can outlive the grant
  // that supplied these observations. Never relabel them under new terms.
  const sameFeed = () => originalScope === marketScope() &&
    owner === (isOwnerContext(ctx) && ownerMarketActive(ctx.env)) &&
    (owner || rights().nonDisplay && rights().delayMinutes === delayMinutes);
  const feedChanged = 'The market feed terms changed during analysis. Run a new check.';
  const makeBase = now => ({
    instrumentId, analysis, symbol:selected.symbol, asOf:null, barAsOf:null, price:null, delayMinutes,
    source:null, coverage:null, canExplain:false, executionEligible:false, session:usMarketSession(now),
    costs:{roundTripCostBps:terms?number(terms.breakEvenPct*100):roundTripCostBps, breakEvenMove:null},
  });
  const intraday = analysis === 'intraday';
  if (!intraday && delayMinutes === null) return unavailable(makeBase(nowFor(ctx)),'The daily feed delay is unverified.');
  if (intraday) {
    const now = nowFor(ctx), base = makeBase(now), window = sessionWindow(now,base.session);
    if (window.reason) return unavailable(base,window.reason);
    if (!owner && rights().delayMinutes !== 0) return unavailable(base,'The licensed feed is delayed or its delay is unverified.');
  }
  const read = async id => intraday ? providers.quotes({instrumentId:id,resolution:'5min'}) : providers.history({instrumentId:id});
  const index = instrument(selected.symbol==='SPY'?'XNAS:QQQ:USD':'ARCX:SPY:USD');
  const before=terms?feedScopes(ctx.env):null;
  const timedOut=Symbol('quote-deadline');
  const [data,other,watch] = await Promise.all([
    terms ? readWithin(read(instrumentId),15000,timedOut) : read(instrumentId),
    terms ? readWithin(read(index.id).catch(()=>null),6500,null) : null,
    terms ? readWithin(marketWatch(ctx,{instrumentId},providers,{extended:true}).catch(()=>null),6500,null) : null
  ]);
  if(data===timedOut)fail('ADVISER_DATA_TIMEOUT','The price feed took too long. No scenario results were issued.',504);
  checkPermission();
  const valid = d => d && Array.isArray(d.bars) && d.bars.length<=5000 &&
    (owner ? d.privateOwnerUse : !d.privateOwnerUse && !d.quote?.privateOwnerUse && d.source===expectedSource);
  if (!valid(data)) invalid();
  const now = nowFor(ctx), base = makeBase(now);
  if (!owner && rights().delayMinutes !== delayMinutes) return unavailable(base,'The feed delay changed during analysis.');
  if (!sameFeed()) return unavailable(base,feedChanged);
  base.source = data.source;
  base.coverage = data.coverage || data.quote?.coverage || rights().coverage || 'Consolidated coverage unverified.';
  base.canExplain = !owner && !demo && rights().ai && Boolean((ctx.env.OPENAI_API_KEY && Object.hasOwn(AI_MODELS,ctx.env.PRODUCT_OPENAI_MODEL || 'gpt-6-luna')) || typeof ctx.env.CF_AI_BINDING?.run === 'function');
  const assess = intraday ? intradayAssessment : stockAssessment;
  let sample, peer;
  const a=assess(base,data,now,value=>{sample=value;});
  if(!terms)return a;
  if(sample && valid(other) && data.source===other.source){
    try{
      const assessment=assess({...base,instrumentId:index.id,symbol:index.symbol},other,now,
        value=>{peer=value;});
      if(peer)peer.assessment=assessment;
    }catch{peer=null;} // A broken comparison never substitutes for the selected listing.
  }
  // A model with fewer rights must never make an active local warning disappear.
  const local=checkedWatch(watch,ctx.env,now,false,demo);
  const permitted=checkedWatch(watch,ctx.env,now,true,demo);
  const excludedRisk=local?.flags.some(flag=>flag!=='partial'&&!permitted.flags.includes(flag));
  const snapshot=forAI?permitted:local;
  const watchGrants=watchScopes(before,snapshot);
  if(!scopesCurrent(ctx.env,watchGrants))return unavailable(base,feedChanged);
  a.advisor=composeAdvisor(a,terms,sample,peer,snapshot,demo);
  let issueForecast;
  if(sample){
    const learning=await trackForecast(ctx,a,()=>learningCloses(sample,data,a),now,owner,
      issue=>{issueForecast=issue;});
    const d=a.advisor;
    if(learning&&d.scenarios){
      d.learning=learning;
      // A weak adaptive track record can only add caution. Keep detailed local
      // scores in learning, which is excluded from the external explanation.
      if(learning.recentCheck?.lagging&&d.verdict==='watch'){
        d.verdict='wait';
        d.headline=terms.lang==='nb'?'Det tilpassede anslaget har nylig truffet dårligere enn både scenariomedianen og uendret kurs.':
          'Recent adaptive forecasts missed by more than both the scenario median and an unchanged price.';
      }else if(learning.status==='active'&&d.verdict==='watch'&&learning.estimatePrice<=d.scenarios.endpoint.breakEvenPrice){
        d.verdict='wait';
        d.headline=terms.lang==='nb'?'Det tilpassede anslaget dekker ikke handelskostnadene.':
          'The adaptive estimate does not clear trading costs.';
      }
    }
  }
  // Any caution derived from a local-only input must survive in the AI view
  // or the assessment stays local. Compare before authorizing transmission.
  const otherView=sample&&a.canExplain?researchContext(a,terms,sample.bars,forAI?local:permitted):null;
  const localView=forAI?otherView:a.advisor.context;
  const aiView=forAI?a.advisor.context:otherView;
  const excludedContext=localView?.cautions.some(caution=>!aiView?.cautions.includes(caution));
  if(!a.advisor.scenarios||excludedRisk||excludedContext)a.canExplain=false;
  if(intraday&&sample){
    a.counterevidence.splice(1,2,terms.lang==='nb'?'VWAP er et anslag. Spread og ordrebok er ukjente.':
      'VWAP is an estimate. Bid/ask spreads and market depth are unknown.');
  }
  if(!sample)return a;
  // The publication delay applies to daily history even after a regular
  // session ends. Use the same calendar as the history cache.
  let end,reason;
  function isCurrent(){
    end=nowFor(ctx);
    a.session=usMarketSession(end);
    if(!sameFeed()||!scopesCurrent(ctx.env,watchGrants)){
      reason=feedChanged;
      return false;
    }
    if(!watchStillCurrent(snapshot,ctx.env,end,forAI,demo)){
      reason='The market warnings changed during analysis. Run a new check.';
      return false;
    }
    if(!intraday){
      reason='A new daily close is due. Run a new check.';
      return (a.session.open||!!a.session.nextOpen)&&
        publishedSession(end,delayMinutes)===a.barAsOf.slice(0,10);
    }
    const window=sessionWindow(end,a.session);
    reason=window.reason||'The intraday data changed during analysis. Run a new check.';
    const fresh=stamp=>{const age=end-Date.parse(stamp);return age>=0&&age<=30000;};
    return !window.reason&&window.end===Date.parse(a.barAsOf)&&fresh(a.asOf)&&
      (!a.advisor.benchmark||fresh(a.advisor.benchmark.asOf));
  }
  if(!isCurrent())return unavailable(makeBase(end),reason);
  if(issueForecast&&forAI){
    // An internal model input is still private. Only the request which
    // actually delivers a valid answer can admit its forecast to learning.
    onDelivery?.(receipt=>issueForecast(isCurrent,receipt));
  }else if(issueForecast){
    let status;
    try{status=issueForecast(isCurrent);}catch{status='unavailable';}
    if(status!=='applied'){
      if(status==='expired'||!isCurrent())return unavailable(makeBase(end),reason);
      a.advisor.learning={status:'unavailable'};
    }
  }
  return a;
}
