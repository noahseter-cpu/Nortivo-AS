// Keep price simulations separate from the evidence used to interpret them.
// A published article is a lead to verify, and syndication is not another vote.
import {displayPrice} from './stock-scenarios.mjs';
const day=86400000;
const positive=/\b(?:beats? (?:wall street|estimates|expectations|forecasts)|(?:raises?|raised|lifts?|lifted) (?:its )?(?:guidance|outlook|forecast)|record (?:revenue|earnings)|upgrades? to buy|wins? (?:a )?contract)\b/i;
const negative=/\b(?:miss(?:es|ed)? (?:wall street|estimates|expectations|forecasts)|(?:lowers?|cuts?|cut|slashed|slashes|withdraws?) (?:its )?(?:guidance|outlook|forecast)|profit warning|downgrades? to sell|(?:sales|earnings|profit|revenue) (?:declines?|drops?|falls?)|earnings miss)\b/i;
export function scanHeadlines(items,now){
  const sources=new Set(),down=new Set(),up=new Set();
  let validThrough=Infinity;
  const summary={count:0,publishers:0,positive:0,negative:0,mixed:0,negativeSources:0,positiveSources:0};
  for(const h of items){
    const published=Date.parse(h.publishedAt),age=now-published;
    if(!(age>=0&&age<=3*day))continue;
    // Keep the first expiry of every input to the scan, including rows
    // omitted from the five headlines that accompany the verdict.
    validThrough=Math.min(validThrough,published+3*day);
    if(h.recentFlag)validThrough=Math.min(validThrough,published+6*3600000);
    const source=h.source?.trim().toLowerCase();
    summary.count++;
    if(source)sources.add(source);
    // Skip speculation, questions and negations rather than infer direction.
    if(/\?|\b(?:not|no|never|denies|rumor|might|may|could|would|if|expected to|forecast to|set to)\b/i.test(h.title))continue;
    const pos=positive.test(h.title),neg=negative.test(h.title);
    if(pos&&neg){summary.mixed++;continue;}
    if(!pos&&!neg)continue;
    summary[pos?'positive':'negative']++;
    if(source&&source!=='finnhub'&&age<=6*3600000){
      (pos?up:down).add(source);
      validThrough=Math.min(validThrough,published+6*3600000);
    }
  }
  if(Number.isFinite(validThrough))summary.validThrough=validThrough;
  return {...summary,publishers:sources.size,negativeSources:down.size,positiveSources:up.size};
}

function chartRead(bars){
  const closes=bars.map(b=>b.close);
  const ema=n=>{
    if(closes.length<n)return null;
    let e=closes.slice(0,n).reduce((s,c)=>s+c,0)/n;
    for(const c of closes.slice(n))e+=2*(c-e)/(n+1);
    return e;
  };
  let rsi=null;
  if(closes.length>=15){
    let gains=0,losses=0;
    for(let i=1;i<closes.length;i++){
      const diff=closes[i]-closes[i-1];
      const k=i<=14?1:13/14;
      gains=gains*k+Math.max(0,diff)/14;
      losses=losses*k+Math.max(0,-diff)/14;
    }
    if(gains+losses>0)rsi=100*gains/(gains+losses);
  }
  return {ema9:ema(9),ema20:ema(20),rsi14:rsi};
}
const signed=n=>Number.isFinite(n)?(n>0?'+':'')+n.toFixed(1):'—';
const pct=n=>Number.isFinite(n)?signed(n)+'%':'—';
const price=n=>Number.isFinite(n)?displayPrice(n):'—';
const checked=feed=>feed?.status==='checked';
function moodName(name,L){
  const labels={EXTREMELY_BEARISH:['Very bearish','Svært negativ'],BEARISH:['Bearish','Negativ'],
    NEUTRAL:['Neutral','Nøytral'],BULLISH:['Bullish','Positiv'],EXTREMELY_BULLISH:['Very bullish','Svært positiv'],
    EXTREMELY_LOW:['very low','svært lav'],LOW:['low','lav'],NORMAL:['normal','normal'],
    HIGH:['high','høy'],EXTREMELY_HIGH:['very high','svært høy']};
  return labels[name]?L(...labels[name]):'—';
}
export function researchContext(a,terms,bars,w){
  const intra=a.analysis==='intraday',now=Date.parse(w?.asOf);
  const L=(en,nb)=>terms.lang==='nb'?nb:en;
  const rows=[],cautions=[];
  const put=(id,label,summary,detail,tone='neutral')=>rows.push({id,label,summary,detail,tone});
  const missing=(id,label,detail)=>put(id,label,L('No reading','Ingen måling'),detail,'missing');
  const dayAge=at=>(now-Date.parse(at))/day;
  const fresh=(at,limit)=>dayAge(at)>=0&&dayAge(at)<=limit;
  const {ema9,ema20,rsi14}=chartRead(bars);
  const rising=ema20!==null&&ema9>ema20&&a.price>ema9;
  const falling=ema20!==null&&ema9<ema20&&a.price<ema9;
  const breakHigh=a.price>a.chart.priorHigh,breakLow=a.price<a.chart.priorLow;
  const weakBreak=breakHigh&&a.chart.volumeRatio!==null&&a.chart.volumeRatio<0.8;
  const trend=rising?L('Rising','Stigende'):falling?L('Falling','Fallende'):L('Mixed','Blandet');
  const range=breakHigh?L('above prior range','over tidligere intervall'):breakLow?L('below prior range','under tidligere intervall'):L('inside prior range','innenfor tidligere intervall');
  put('chart',L('Price & volume','Kurs og volum'),trend+' · '+range,
    'EMA 9 / 20 '+price(ema9)+' / '+price(ema20)+' · RSI 14 '+(rsi14?.toFixed(1)??'—')+' · '+
    L('Relative volume ','Relativt volum ')+(a.chart.volumeRatio?.toFixed(2)??'—')+'×',
    weakBreak||falling?'caution':rising?'support':'neutral');
  if(weakBreak)cautions.push(L('Price broke above the prior range on light volume.','Kursen brøt opp på lavt volum.'));
  if(falling)cautions.push(L('Price is below both averages and the shorter average is lower.','Kursen er under begge snitt, og det korte snittet er lavest.'));

  const scan=w?.headlines?.scan,press=w?.press?.scan;
  const headlineConflict=scan?.negativeSources>=2;
  const companyAlert=w?.press?.items?.some(h=>h.recentFlag)||press?.negativeSources>0;
  const macro=(w?.world||[]).some(feed=>checked(feed)&&feed.items.some(h=>fresh(h.publishedAt,1/24)&&
    /\b(?:FOMC statement|monetary policy decision|target range|(?:raises|cuts|lowers) (?:the )?(?:interest|policy) rate)\b/i.test(h.title)));
  const newsLabel=L('News','Nyheter');
  if(!scan&&!press)missing('news',newsLabel,L('Publisher and company feeds are unavailable.','Nyhets- og selskapskilder er utilgjengelige.'));
  else {
    const summary=[scan&&L(scan.count+' headlines · '+scan.publishers+' sources',scan.count+' overskrifter · '+scan.publishers+' kilder'),
      press&&L(press.count+' issuer updates',press.count+' fra selskapet')].filter(Boolean).join(' · ');
    const detail=scan?L('Last 72 hours. Headline wording suggests '+scan.positive+' positive, '+scan.negative+' negative and '+scan.mixed+' mixed developments. Other headlines were unclassified.',
      'Siste 72 timer. Ordlyden tyder på '+scan.positive+' positive, '+scan.negative+' negative og '+scan.mixed+' blandede saker. Resten er uklassifisert.'):
      L('Only the company newsroom was checked. Publisher coverage is missing.','Bare selskapets nyhetsrom ble sjekket. Ekstern dekning mangler.');
    put('news',newsLabel,summary,detail,headlineConflict||companyAlert||w.flags.includes('headline')?'caution':'neutral');
  }
  if(headlineConflict)cautions.push(L('Several publishers flagged negative developments in the last six hours. Verify the underlying news.','Flere medier meldte negative nyheter de siste seks timene. Sjekk originalkilden.'));
  if(companyAlert)cautions.push(L('Review the latest company announcement.','Les den siste meldingen fra selskapet.'));
  if(macro)cautions.push(L('A central bank issued a policy update in the past hour.','En sentralbank publiserte en pengepolitisk melding den siste timen.'));

  const c=w?.company,issuerLabel=L('Company','Selskap');
  let weakCompany=false;
  if(!c?.period||!fresh(c.availableAt,Infinity))missing('company',issuerLabel,L('No comparable filing for this listing.','Ingen sammenlignbar rapport for denne aksjen.'));
  else {
    const dated=!fresh(c.period,c.status==='quarter'?175:460);
    const changes=[c.revenueGrowthPct,c.marginChangePp,c.incomeGrowthPct].filter(Number.isFinite);
    weakCompany=!dated&&changes.filter(n=>n<0).length>=2;
    const strong=!dated&&changes.filter(n=>n>0).length>=2&&!changes.some(n=>n<0);
    put('company',issuerLabel,L('Revenue ','Omsetning ')+pct(c.revenueGrowthPct)+L(' · Profit ',' · Resultat ')+pct(c.incomeGrowthPct),
      c.source+' · '+c.period+L(' vs prior year. Operating margin ',' mot året før. Driftsmargin ')+
      (c.marginPct?.toFixed(1)??'—')+'% ('+signed(c.marginChangePp)+L(' pp).',' prosentpoeng).')+
      (dated?L(' Historical only.',' Kun historikk.'):''),
      weakCompany?'caution':strong?'support':'neutral');
  }
  const funds=w?.managers??[],period=funds.map(f=>f.period).sort().at(-1);
  const peers=funds.filter(f=>f.period===period&&Number.isFinite(f.changePct)&&fresh(f.availableAt,Infinity));
  const previous=funds.filter(f=>f.period===period&&!Number.isFinite(f.changePct)).length;
  const lower=peers.filter(f=>f.changePct<0).length,higher=peers.filter(f=>f.changePct>0).length;
  const shrinking=fresh(period,150)&&lower>=2&&lower>peers.length/2;
  const fundsLabel=L('Fund holdings','Fondsbeholdning');
  if(!funds.length)missing('managers',fundsLabel,L('No matching position in the selected filings.','Ingen treff i de valgte rapportene.'));
  else put('managers',fundsLabel,peers.length?
    L(higher+' higher · '+lower+' lower · '+(peers.length-lower-higher)+' unchanged',
      higher+' økte · '+lower+' reduserte · '+(peers.length-lower-higher)+' uendret'):L('No prior comparison','Mangler tidligere tall'),
    L('13F · '+period+'. Reported shares compared with last quarter. '+(previous?'No prior figure for '+previous+'. ':'')+'Current positions and intervening trades are unknown.',
      '13F · '+period+'. Antall rapporterte aksjer mot forrige kvartal. '+(previous?'Mangler tidligere tall for '+previous+'. ':'')+'Dagens beholdning og handler mellom rapportene er ukjent.'),
    shrinking?'caution':'neutral');

  const analysts=w?.opinions?.analysts?.values;
  const analystLabel=L('Analysts','Analytikere');
  const negativeRatings=analysts?.total>=5&&analysts.negative>analysts.total/2;
  if(!analysts)missing('analysts',analystLabel,L('No current Finnhub ratings.','Ingen oppdaterte vurderinger fra Finnhub.'));
  else {
    const prior=analysts.previous;
    const change=prior?100*(analysts.positive/analysts.total-prior.positive/prior.total):null;
    put('analysts',analystLabel,analysts.positive+L(' buy · ',' kjøp · ')+analysts.neutral+L(' hold · ',' hold · ')+analysts.negative+L(' sell',' selg'),
      'Finnhub · '+analysts.period+(prior?L(' · Change in buy share ',' · Endring i andel kjøp ')+signed(change)+L(' pp',' prosentpoeng'):''),
      negativeRatings?'caution':'neutral');
  }
  const social=w?.opinions?.crowd?.values;
  const active=intra?social?.short:social?.long;
  const busy=['HIGH','EXTREMELY_HIGH'].includes(active?.activity);
  const crowdRisk=busy&&(active.mood.endsWith('BEARISH')||active.mood==='EXTREMELY_BULLISH'&&(!rising||weakBreak));
  const crowdLabel=L('Crowd sentiment','Stemning');
  if(!active)missing('crowd',crowdLabel,L('No fresh Stocktwits reading.','Ingen ferske målinger fra Stocktwits.'));
  else {
    const line=r=>r?moodName(r.mood,L)+' ('+moodName(r.activity,L)+L(' activity)',' aktivitet)'):'—';
    put('crowd',crowdLabel,'15m '+line(social.short)+' · 24h '+line(social.long),
      L('Stocktwits discussion only. Activity describes message volume.','Kun diskusjoner på Stocktwits. Aktivitet viser meldingsvolum.'),
      crowdRisk?'caution':'neutral');
  }
  if(crowdRisk)cautions.push(L('Heavy discussion and sentiment warrant checking the underlying news.','Høy aktivitet og stemningen i diskusjonen gjør det viktig å sjekke nyhetene.'));
  // A quarter-end position is slow evidence. Never time an intraday trade from it.
  if(!intra&&weakCompany)cautions.push(L('At least two reported company measures weakened year over year.','Minst to av selskapets nøkkeltall svekket seg fra året før.'));
  if(!intra&&shrinking&&negativeRatings)cautions.push(L('Most comparable funds reported fewer shares and most analyst ratings were negative.','Flertallet av fondene rapporterte færre aksjer og flertallet av analytikerne var negative.'));
  return {rows,cautions,technical:{ema9,ema20,rsi14},signals:{weakBreak,falling,headlineConflict,companyAlert:Boolean(companyAlert),macro,crowdRisk:Boolean(crowdRisk),weakCompany,shrinking,negativeRatings:Boolean(negativeRatings)}};
}
