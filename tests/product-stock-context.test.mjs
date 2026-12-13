import test from 'node:test';
import assert from 'node:assert/strict';
import {researchContext,scanHeadlines} from '../netlify/product/stock-context.mjs';
import {marketWatch} from '../netlify/product/market-watch.mjs';
const now=Date.parse('2026-12-11T17:00:10Z');
const t=delta=>new Date(now+delta*60000).toISOString();
const bars=Array.from({length:35},(_,i)=>({close:100+i}));
const a={price:134,chart:{priorHigh:133,priorLow:112,volumeRatio:1.2},analysis:'stock'};
const w=()=>({asOf:t(0),flags:[],managers:[],opinions:{},headlines:{},press:null});
const item=(title,source='Daily',minutes=-10)=>({title,source,publishedAt:t(minutes),symbols:['AAPL'],url:'https://example.com/'+encodeURIComponent(title)});
test('news scan separates negated claims, old stories, ambiguity and a recent multi-publisher risk',()=>{
  const scan=scanHeadlines([item('Company beats estimates'),item('Company cuts outlook','Ledger'),
    item('Company could cut outlook'),item('Company beats estimates but cuts guidance'),
    item('Company misses forecasts','Daily'),item('Company misses expectations','Old',-4400),
    item('Company misses expectations','Future',1)],now);
  assert.equal(scan.count,5);assert.equal(scan.positive,1);assert.equal(scan.negative,2);assert.equal(scan.mixed,1);
  const r=researchContext(a,{lang:'en'},bars,{...w(),headlines:{scan}});
  assert.equal(r.signals.headlineConflict,true);
  assert.ok(r.cautions.some(x=>x.includes('publishers')));
});
test('publisher scan covers more than five stories and keeps serious items visible',async()=>{
  const grant={markets:['US'],nonDisplay:true,externalDisplay:true,documentRef:'demo-only',provider:'finnhub',validUntil:'2099-01-01'};
  const ctx={env:{PRODUCT_PROVIDER_RIGHTS_JSON:JSON.stringify({news:grant})},user:{id:'fixture'},entitlements:{tier:'pro'},
    now,requireFeature:async()=>{},rate:async()=>{}};
  const items=Array.from({length:12},(_,i)=>item('Company routine update '+i));
  items.push(item('Company trading halt','News',-70),item('Profits miss expectations','One'),item('Company misses forecasts','Two'),
    {...item('COMPANY MISSES FORECASTS!', 'Three'),url:'https://example.org/copy'});
  const result=await marketWatch(ctx,{instrumentId:'XNAS:AAPL:USD'},{news:async()=>({asOf:t(0),items})},{extended:true});
  assert.equal(result.headlines.items.length,5);assert.equal(result.headlines.items[0].tag,'market_halt');
  assert.equal(result.headlines.scan.count,15);assert.equal(result.headlines.scan.negativeSources,2);
  assert.equal(result.company.status,'annual');assert.ok(result.managers.length>=2);
});
test('technical calculations and timing reflect the selected horizon',()=>{
  const watch=w();
  const r=researchContext(a,{lang:'en'},bars,watch);
  assert.equal(r.technical.rsi14,100);assert.equal(r.technical.ema9,130);assert.equal(r.technical.ema20,124.5);
  assert.equal(researchContext({...a,chart:{...a.chart,volumeRatio:.6}},{},bars,watch).signals.weakBreak,true);
  assert.equal(researchContext(a,{},bars.slice(0,10),watch).technical.rsi14,null);
  watch.opinions.crowd={values:{short:{mood:'BEARISH',activity:'HIGH'},long:{mood:'BEARISH',activity:'LOW'}}};
  assert.equal(researchContext(a,{},bars,watch).signals.crowdRisk,false);
  assert.equal(researchContext({...a,analysis:'intraday'},{},bars,watch).signals.crowdRisk,true);
});
test('institutional changes and slowing company metrics qualify longer views without timing day trades',()=>{
  const watch=w();
  watch.company={availableAt:t(-100),period:'2026-09-30',status:'quarter',source:'SEC Form 10-Q',revenueGrowthPct:-12,marginPct:6,marginChangePp:-1,incomeGrowthPct:3};
  watch.managers=[-5,-2,null].map(changePct=>({period:'2026-09-30',availableAt:t(-120),changePct}));
  watch.opinions.analysts={values:{period:'2026-12-01',positive:2,neutral:1,negative:6,total:9}};
  const daily=researchContext(a,{},bars,watch);
  assert.equal(daily.cautions.length,2);
  assert.equal(researchContext({...a,analysis:'intraday'},{},bars,watch).cautions.length,0);
  watch.managers[0].changePct=null;watch.company.period='2025-09-30';
  assert.equal(researchContext(a,{},bars,watch).cautions.length,0);
});
