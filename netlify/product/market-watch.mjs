import {readWithin} from './adviser-deadline.mjs';
import {fail} from '../terminal/security.mjs';
import {instrument} from './providers-data.mjs';
import {providerEvidenceScope,rightsFor,dataProviderFor,NORTIVO_ENGINE_PROVIDER,NORTIVO_ENGINE_NAME} from './providers-core.mjs';
import {stockFundamentals,bridgewaterPosition} from './stock-fundamentals.mjs';
import {managerPositions} from './stock-managers.mjs';
import {companyEvidence} from './stock-company.mjs';
import {issuerPress} from './stock-press.mjs';
import {opinionSnapshot} from './stock-opinion.mjs';
import {scanHeadlines} from './stock-context.mjs';

import {publicEvents} from './public-events.mjs';
import {stockDisclosures} from './stock-disclosures.mjs';

const minute=60_000;
// A mention is a lead to verify. Financial context distinguishes a debt
// default from a default app or setting, and an uncertain report only vetoes Watch.
const halt=/\b(?:(?:trading|shares?|stock)(?: (?:in|of) [\w.$-]+)? (?:has been |have been |is |are |was |were |be )?(?:halt|halted|suspension|suspended)|(?:halts?|halted|suspends?|suspended) trading|delisting)\b/i;
const distress=/\b(?:bankruptcy|chapter 11|debt restructuring|going concern|(?:debt|bond|loan|payment|credit|sovereign) defaults?|default(?:s|ed|ing)? on (?:its |a |the )?(?:debt|bonds?|loans?|payments?|notes?|obligations?|interest))\b/i;
const ambiguous=/\?|\b(?:no|not|denies|denied|avoids?|avoided|could|may|might|would|possible|potential|risk of|rumou?rs?|resumes?|resumed|lifted|ended)\b/i;
const titles=[
  ['regulatory',/\b(?:recall|indictment|antitrust|subpoena|sec investigation|lawsuit)\b/i],
  ['financial_report',/\b(?:earnings|guidance|profit warning|restatement|quarterly results)\b/i],
  ['corporate_action',/\b(?:merger|acquisition|takeover|buyback|share offering|stock split)\b/i],
];
function headlineTag(row,symbol){
  const title=row.title.replace(/\s+/g,' ');
  const severe=halt.test(title)?'market_halt':distress.test(title)?'balance_sheet':null;
  if(severe){
    // Syndicated headlines can refer to several issuers. A mention alone
    // does not attribute a suspension or insolvency to the selected stock.
    const named=title.toUpperCase().split(/[^A-Z0-9.-]+/).includes(symbol);
    if(ambiguous.test(title)||row.symbols.length>1&&!named||/\bcredit default swaps?\b/i.test(title))return 'event_review';
    return severe;
  }
  if(/\b(?:trading|shares?)\b.{0,60}\b(?:halt(?:ed)?|suspend(?:ed)?|suspension)\b/i.test(title))return 'event_review';
  return titles.find(([,pattern])=>pattern.test(title))?.[0]??null;
}
function publishedLink(value){
  try{
    const u=new URL(value);
    if(u.protocol==='https:'&&!u.username&&!u.password)return u.href;
  }catch{}
  return null;
}
function news(items,symbol,received,now,defaultSource='Finnhub'){
  const selected=[];
  const seen=new Set(),titlesSeen=new Set();
  // Issuer feeds can also send updates out of order. Resolve duplicates by
  // publication time without mutating source order or letting future rows win.
  const newest=items.slice(0,100).filter(row=>Number.isFinite(Date.parse(row?.publishedAt)))
    .sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
  for(const row of newest){
    const t=Date.parse(row?.publishedAt);
    if(!(t<=received&&now-t<=3*24*60*minute)||!Array.isArray(row.symbols)||!row.symbols.includes(symbol))continue;
    const url=publishedLink(row.url);
    if(!url||seen.has(url)||typeof row.title!=='string'||!row.title.trim())continue;
    const normalized=row.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    if(!normalized)continue;
    seen.add(url);
    if(titlesSeen.has(normalized))continue;
    titlesSeen.add(normalized);
    const tag=headlineTag(row,symbol);
    selected.push({title:row.title.slice(0,260),source:String(row.source||defaultSource).slice(0,100),
      publishedAt:row.publishedAt,url,tag,recentFlag:Boolean(tag&&now-t<=6*60*minute)});
  }
  const order=h=>h.recentFlag?(['market_halt','balance_sheet'].includes(h.tag)?2:1):0;
  return selected.sort((a,b)=>order(b)-order(a)||Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
}
function releases(events,received,now){
  const rows=[];
  for(const event of events.slice(0,1000)){
    const time=Date.parse(event?.time),diff=time-now;
    if(!Number.isFinite(time)||diff < -30*minute||diff>24*60*minute||event.importance!==3||
      event.country!=='United States'||!event.title)continue;
    // Never show an unreleased number, even if a revised feed pre-populates it.
    // A scheduled time is a calendar warning, never proof of a release.
    const updated=Date.parse(event.updatedAt);
    const known=time<=received&&updated>=time&&updated<=received&&!event.estimatedTime&&event.status==='released';
    rows.push({title:event.title,time:event.time,url:publishedLink(event.url),
      estimated:Boolean(event.estimatedTime),near:!event.estimatedTime&&diff<=60*minute,
      actual:known?event.actual:null,consensus:known?event.consensus:null});
  }
  return rows.sort((a,b)=>Number(b.near)-Number(a.near)||Date.parse(a.time)-Date.parse(b.time));
}
export async function marketWatch(ctx,body,providers=ctx.providers,{extended=false}={}){
  const listing=instrument(body?.instrumentId);
  await ctx.requireFeature('market.read');
  if(ctx.entitlements?.tier!=='pro')fail('UPGRADE_REQUIRED','Market watch requires Terminal Pro.',403);
  await ctx.rate('market-watch',ctx.user.id,8,60_000);
  const clock=()=>ctx.clock?.()??ctx.now;
  const optional=async(name,provider,limit,read,extract)=>{
    const absent=status=>({status,items:[],source:provider,asOf:null});
    try{
      await ctx.requireFeature(name+'.read');
      const scope=providerEvidenceScope(ctx.env,provider,name);
      const allowed=()=>rightsFor(ctx.env,name,provider).nonDisplay&&
        scope===providerEvidenceScope(ctx.env,provider,name);
      if(!allowed())return absent('restricted');
      const data=await read(),now=clock(),received=Date.parse(data?.asOf);
      if(!allowed())return absent('restricted');
      if(!Number.isFinite(received)||received>now||now-received>limit*minute)return absent('stale');
      // Check the provider timestamp on receipt and at the shared decision time.
      // A slower sibling can move a release into the next hour or expire this feed.
      return end=>{
        try{
          if(!allowed())return absent('restricted');
          if(received>end||end-received>limit*minute)return absent('stale');
          return {source:provider,asOf:data.asOf,status:'checked',items:extract(data,received,end)};
        }catch{return absent('unavailable');}
      };
    }catch(error){
      return absent(error.code==='PROVIDER_RATE_LIMIT'?'rate_limited':'unavailable');
    }
  };
  // Keep timely warnings even if an unrelated source stalls. Only the
  // on-demand adviser has this shorter wait budget.
  const timeout=Symbol('source-deadline');
  let incomplete=false;
  async function bounded(read,missing=null){
    if(!extended)return read;
    const value=await readWithin(read,5000,timeout);
    if(value!==timeout)return value;
    incomplete=true;
    return missing;
  }
  const newsProvider = dataProviderFor(ctx.env, 'news');
  const calendarProvider = dataProviderFor(ctx.env, 'calendar');
  const defaultNewsSource = newsProvider === NORTIVO_ENGINE_PROVIDER ? NORTIVO_ENGINE_NAME : 'Finnhub';
  const unavailable=source=>({source,status:'unavailable',items:[],asOf:null});
  const [newsRead,calendarRead,world,disclosures,company,press,opinions]=await Promise.all([
    bounded(optional('news',newsProvider,6,()=>providers.news({symbol:listing.symbol}),
      (d,t,n)=>news(d.items,listing.symbol,t,n,defaultNewsSource)),unavailable(newsProvider)),
    bounded(optional('calendar',calendarProvider,3,()=>providers.calendar(),
      (d,t,n)=>releases(d.events,t,n)),unavailable(calendarProvider)),
    bounded(publicEvents(ctx).catch(()=>({sources:[]})),{sources:[]}),
    bounded(stockDisclosures(ctx,listing.id).catch(()=>unavailable('SEC EDGAR')),unavailable('SEC EDGAR')),
    extended?bounded(companyEvidence(ctx,listing.id).catch(()=>null)):null,
    extended?bounded(issuerPress(ctx,listing.id).catch(()=>null)):null,
    extended?bounded(opinionSnapshot(ctx,listing.symbol,providers).catch(()=>null)):null
  ]);
  const now=clock();
  const headlines=typeof newsRead==='function'?newsRead(now):newsRead;
  const calendar=typeof calendarRead==='function'?calendarRead(now):calendarRead;
  const extra=incomplete?{incomplete:true}:{};
  if(extended){
    const managers=managerPositions(listing.id,now);
    const b=bridgewaterPosition(listing.id,now);
    if(b)managers.push(b);
    if(headlines.status==='checked')headlines.scan=scanHeadlines(headlines.items,now);
    if(calendar.status==='checked'){
      // Estimated releases can precede a timed release in the display list.
      // The first new one-hour warning must expire even a truncated snapshot.
      let validThrough=Infinity;
      for(const event of calendar.items){
        const at=Date.parse(event.time);
        if(!event.estimated&&!event.near)validThrough=Math.min(validThrough,at-60*minute-1);
        validThrough=Math.min(validThrough,at+30*minute);
      }
      if(Number.isFinite(validThrough))calendar.validThrough=validThrough;
    }
    if(press?.status==='checked'){
      press.items=news(press.items.map(row=>({...row,symbols:[listing.symbol],source:press.source})),listing.symbol,now,now);
      press.scan=scanHeadlines(press.items,now);
    }
    Object.assign(extra,{managers,company,press,opinions});
  }
  headlines.items=headlines.items.slice(0,5);
  calendar.items=calendar.items.slice(0,5);
  const flags=[];
  if(headlines.items.some(h=>h.recentFlag))flags.push('headline');
  if(calendar.items.some(e=>e.near))flags.push('macro');
  if(incomplete||[headlines,calendar].some(feed=>feed.status!=='checked'))flags.push('partial');
  if(disclosures.items.some(x=>now-Date.parse(x.publishedAt)<=24*60*minute))flags.push('filing');
  const fundamentals=stockFundamentals(listing.id,now);
  return {symbol:listing.symbol,asOf:new Date(now).toISOString(),flags,headlines,calendar,
    ...fundamentals,...extra,world:world.sources,disclosures,executionEligible:false};
}
