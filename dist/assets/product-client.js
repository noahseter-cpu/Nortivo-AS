import {issuerGlyph,cryptoGlyph} from '/terminal/issuer-logos.mjs?v=12';
import {brokerLogoHtml} from '/terminal/broker-logos.mjs?v=4';
import {WIDGETS,METRICS,widgetNames,normalizeLayout} from '/terminal/widget-layout.mjs';
import {bindWidgetMovement} from '/terminal/widget-movement.mjs';
import {createQuoteStream,normalizeStreamQuote} from './terminal-stream.mjs';
import {siteOrigin} from './site-context.js';
import {MarketChart,thetaCloudSeries} from '/terminal/chart.js?v=15';
import {chartStatistics} from '/terminal/chart-statistics.mjs';
import {computeMultiTimeframeConfluence,computePositionRiskPlan,computePortfolioQuantDiagnostics,runPortfolioStressTests,buildScreenerRows,buildMarketPulseLanes} from '/terminal/pro-analytics.mjs?v=2';
import {bindWorkspacePreview,workspacePreviewDialog,workspacePreviewDimensions,workspacePreviewUrl} from './invest/workspace-preview.mjs';
import {researchCompanies} from './invest/research-directory.mjs';
import {escapeHtml as esc,localeFromPath,readIntent,internalPath,safeWebUrl,decimalText,moneyText,dataState,registrationAvailable,intentPath,safeAuthDraft} from './product-core.js';

let locale=localeFromPath(location.pathname),root,dialog,snapshot=null,session=null,catalog=null,portfolio=null,summary=null,portfolios=[],selectedInstrument=null,marketData=null,news=[],events=[],strategies=[],brokerStatus=null,view='holdings',terminalView='overview',chart=null,toastTimer,callback=null,operationBusy=false;
let intent=readIntent(location.search,locale,storedIntent()),instrumentResults=[],selectedPortfolioId=null,authMode='login',newsSymbol='',resolution='5m',aiAnswer=null;
let terminalMode='provider',sampleState=null,watchlist=[],orderIntents=[];
let terminalSessionKind,guestCsrfToken=null;
let terminalReport=null,terminalReportLoading=false,terminalChartExpanded=false;
let lastDialogTrigger=null,terminalAuthOpen=false,terminalIntentPrepared=false;
let billingConfirmation=null;
let pollTimer=null,pollFailures=0,quoteStream=null,rescheduleFastTick=null;
let tickRateMs=(()=>{try{const v=Number(localStorage.getItem('nortivo.terminal.tickRateMs'));return [1000,2000,5000].includes(v)?v:1000;}catch{return 1000;}})();
const TERMINAL_THEMES=[
  {id:'obsidian',name:'Nordic Obsidian',en:'Graphite · Emerald & ivory',nb:'Grafitt · Smaragd & elfenben'},
  {id:'fjord',name:'Fjord Slate',en:'Steel slate · Glacier & mint',nb:'Nordisk skifer · Isblå & mint'},
  {id:'axiom',name:'Midnight',en:'Deep navy · Electric cobalt',nb:'Midnattsblå · Elektrisk kobolt'},
  {id:'emerald',name:'Emerald',en:'Carbon deck · Mint contrast',nb:'Karbonsort · Mintgrønn kontrast'},
  {id:'noir',name:'Stealth',en:'Pure monochrome · Zero noise',nb:'Ren monokrom · Null støy'},
  {id:'amber',name:'Amber Desk',en:'Warm slate · Gold accents',nb:'Varm skifer · Gullaksenter'},
];
const TERMINAL_ACCENTS=[
  {id:'platinum',labelEn:'Platinum',labelNb:'Platina'},
  {id:'cobalt',labelEn:'Cobalt',labelNb:'Kobolt'},
  {id:'emerald',labelEn:'Emerald',labelNb:'Smaragd'},
  {id:'amber',labelEn:'Amber',labelNb:'Rav'},
  {id:'crimson',labelEn:'Crimson',labelNb:'Karmosin'},
];
const TERMINAL_DOCKS=['desk','pulse','screener','crypto','intel','risk','history','custom','all'];
const RAIL_SIZES=['xs','sm','md','lg','xl'];
const CHART_HEIGHTS=['compact','normal','tall','cinema'];
const TERMINAL_FONTS=[
  {id:'editorial',label:'Nortivo Sans',descEn:'Balanced geometric sans + tabular mono',descNb:'Balansert sans + tabellmono'},
  {id:'crisp',label:'Inter Crisp',descEn:'Tight high-density trading typography',descNb:'Tett og skarp handelstypografi'},
  {id:'mono',label:'Mono Desk',descEn:'Full monospace terminal telemetry',descNb:'Full monospaced terminalvisning'},
];
const TERMINAL_PRESETS={
  P1:{id:'P1',nameEn:'Scalp',nameNb:'Skalp',buy:[100,250,500,1000],sellPct:[25,50,75,100],slippageBps:2},
  P2:{id:'P2',nameEn:'Standard',nameNb:'Standard',buy:[250,1000,2500,5000],sellPct:[20,35,50,100],slippageBps:5},
  P3:{id:'P3',nameEn:'Size',nameNb:'Størrelse',buy:[1000,5000,10000,25000],sellPct:[15,25,50,100],slippageBps:10},
};
const DEFAULT_TERMINAL_APPEARANCE={v:3,experience:'advanced',theme:'obsidian',accent:'platinum',font:'editorial',density:'comfortable',nav:'top',surface:'cards',overviewDock:'desk',railSize:'md',chartH:'normal',widgetSpans:{}};
let terminalAppearance=(()=>{try{const raw=JSON.parse(localStorage.getItem('nortivo.terminal.appearance')||'null')||{};const v3=Number(raw.v)>=3,v2=Number(raw.v)>=2;return {
  v:3,
  experience:v3?(raw.experience==='standard'?'standard':'advanced'):'advanced',
  theme:TERMINAL_THEMES.some(t=>t.id===raw.theme)?raw.theme:DEFAULT_TERMINAL_APPEARANCE.theme,
  accent:TERMINAL_ACCENTS.some(c=>c.id===raw.accent)?raw.accent:DEFAULT_TERMINAL_APPEARANCE.accent,
  font:TERMINAL_FONTS.some(f=>f.id===raw.font)?raw.font:DEFAULT_TERMINAL_APPEARANCE.font,
  density:v2&&raw.density==='compact'?'compact':'comfortable',
  nav:raw.nav==='side'?'side':'top',
  surface:v2&&raw.surface==='flush'?'flush':'cards',
  overviewDock:TERMINAL_DOCKS.includes(raw.overviewDock)?raw.overviewDock:'desk',
  railSize:RAIL_SIZES.includes(raw.railSize)?raw.railSize:'md',
  chartH:CHART_HEIGHTS.includes(raw.chartH)?raw.chartH:'normal',
  widgetSpans:raw.widgetSpans&&typeof raw.widgetSpans==='object'?raw.widgetSpans:{},
};}catch{return {...DEFAULT_TERMINAL_APPEARANCE,widgetSpans:{}};}})();
function isAdvancedMode(){return terminalAppearance.experience==='advanced';}
let optionsTab='themes',arrangeMode=false,botStudioTab='setup',onboardingSelected='focused';
let overviewAssetKind='stock',overviewDockCollapsed=false,watchSort={col:null,dir:1},cryptoBracketOpen=false,cryptoBracketDraft={riskPct:1,sl:'',tp:''};
let chartDrawTool='none',splitChartOpen=false,splitChart=null,splitSymbol='BTC-USD',screenerFilter='all',screenerSort={col:'chg',dir:-1};
let overviewRailTab='watchlist',overviewTradeSide='buy',overviewOrderType='market',overviewLimitPrice='',overviewTradeAmount='250';
let pulseScope='all',pulseMobileCol='breakouts',linkGroup='L1',chartDrawRailOpen=false,chartMagnetOn=false,chartDrawingsVisible=true;
const INDICATOR_PRESETS=[
  {id:'clean',nameEn:'Clean',nameNb:'Ren',flags:{ema9:false,ema20:false,vwap:false,theta:true,bb:false,vpvr:false,rsi:false,macd:false,levels:false}},
  {id:'quant',nameEn:'Quant Core',nameNb:'Quant Kjerne',flags:{ema9:true,ema20:true,vwap:true,theta:true,bb:false,vpvr:true,rsi:false,macd:false,levels:true}},
  {id:'momentum',nameEn:'Momentum',nameNb:'Momentum',flags:{ema9:true,ema20:false,vwap:true,theta:true,bb:true,vpvr:false,rsi:true,macd:true,levels:false}},
];
let riskSizerDraft={riskPct:1,entry:'',sl:'',tp:'',side:'buy',previewOn:false};
let pendingGoChord=false,pendingGoTimer=null,lastSheetDir='';
const PRICE_ALERTS_PREFIX='nortivo.terminal.priceAlerts.v1:';
function priceAlertsKey(){return PRICE_ALERTS_PREFIX+(user()?.id||'guest');}
function getPriceAlerts(){
  try{
    const raw=JSON.parse(localStorage.getItem(priceAlertsKey())||'[]');
    return Array.isArray(raw)?raw.filter(a=>a&&a.id&&a.symbol&&Number(a.targetPrice)>0).slice(0,60):[];
  }catch{return [];}
}
function saveLocalPriceAlerts(list){try{localStorage.setItem(priceAlertsKey(),JSON.stringify((list||[]).slice(0,60)));}catch{}}
function activePriceAlertsCount(symbol=null){
  const list=getPriceAlerts().filter(a=>a.active&&!a.triggeredAt);
  if(!symbol)return list.length;
  const s=String(symbol).toUpperCase();
  return list.filter(a=>a.symbol===s).length;
}
function checkLivePriceAlerts(symbol,price,assetKind='stock'){
  const px=Number(price);
  if(!symbol||!Number.isFinite(px)||px<=0)return;
  const sym=String(symbol).toUpperCase();
  const list=getPriceAlerts();
  if(!list.some(a=>a.active&&!a.triggeredAt&&a.symbol===sym))return;
  let changed=false;
  const triggered=[];
  const next=list.map(a=>{
    if(!a.active||a.triggeredAt||a.symbol!==sym)return a;
    const hit=a.condition==='above'?px>=a.targetPrice:px<=a.targetPrice;
    if(!hit)return a;
    changed=true;
    const done={...a,active:false,triggeredAt:new Date().toISOString(),triggeredPrice:px};
    triggered.push(done);
    return done;
  });
  if(!changed)return;
  saveLocalPriceAlerts(next);
  for(const hit of triggered){
    const dirTxt=hit.condition==='above'?L('crossed above','passerte over'):L('dropped below','falt under');
    notify(`${L('Alert','Varsel')}: ${hit.symbol} ${dirTxt} $${hit.targetPrice.toLocaleString('en-US',{maximumFractionDigits:4})}`,'alert');
  }
  import('/terminal/price-alerts.mjs?v=1').then(m=>m.playAlertChime?.()).catch(()=>{});
  refreshAlertBadge();
}
function refreshAlertBadge(){
  if(!root)return;
  const count=activePriceAlertsCount();
  for(const btn of root.querySelectorAll('[data-product="price-alerts"]')){
    let badge=btn.querySelector('.pt-alert-count');
    if(count>0){
      if(!badge){badge=document.createElement('em');badge.className='pt-alert-count';btn.append(badge);}
      badge.textContent=String(count);
    }else if(badge)badge.remove();
  }
}
function marketSessionClock(){
  try{
    const now=new Date();
    const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now);
    const get=t=>parts.find(p=>p.type===t)?.value||'';
    const wd=get('weekday'),mins=Number(get('hour'))*60+Number(get('minute'));
    const weekend=wd==='Sat'||wd==='Sun';
    const fmtRem=m=>{const h=Math.floor(m/60),mm=m%60;return h>0?`${h}h ${mm}m`:`${mm}m`;};
    if(!weekend&&mins>=570&&mins<960)return {state:'open',label:`NYSE ${L('Open','Åpen')} · ${fmtRem(960-mins)}`};
    if(!weekend&&mins>=240&&mins<570)return {state:'pre',label:`NYSE ${L('Pre-Market','Førhandel')} · ${fmtRem(570-mins)}`};
    if(!weekend&&mins>=960&&mins<1200)return {state:'after',label:`NYSE ${L('After-Hours','Etterhandel')}`};
    return {state:'closed',label:`NYSE ${L('Closed','Stengt')} · Crypto 24/7`};
  }catch{return {state:'closed',label:'Crypto 24/7'};}
}
function activeChartLevels(){
  if(terminalMode==='sample')return null;
  const isCrypto=terminalView==='crypto'||(terminalView==='overview'&&overviewAssetKind==='crypto');
  const sym=String(isCrypto?cryptoSelectedPair:(selectedInstrument?.symbol||'')).toUpperCase();
  if(!sym)return null;
  const alerts=getPriceAlerts().filter(a=>a.active&&!a.triggeredAt&&(a.symbol===sym||a.symbol===sym.split('-')[0]))
    .map(a=>({price:a.targetPrice,label:a.condition==='above'?'ALR ▲':'ALR ▼'}));
  const orders=allBrokerConnections().flatMap(c=>c.orders||[])
    .filter(o=>String(o.symbol||'').toUpperCase()===sym||String(o.symbol||'').toUpperCase()===sym.split('-')[0])
    .map(o=>({price:Number(o.limitPrice||o.stopPrice||0),label:`${o.side==='sell'?'SELL':'BUY'} ${String(o.type||'LMT').slice(0,3).toUpperCase()}`}))
    .filter(o=>o.price>0);
  const bot=[];
  if(isCrypto&&cryptoBotState?.summary){
    const list=cryptoBotState.summary.positions?.length?cryptoBotState.summary.positions:(cryptoBotState.summary.position?[cryptoBotState.summary.position]:[]);
    const bp=list.find(p=>p.pair===sym);
    if(bp){
      if(Number(bp.stop)>0)bot.push({price:Number(bp.stop),label:'BOT SL',kind:'sl'});
      if(Number(bp.partialTarget)>0&&!bp.partialTaken)bot.push({price:Number(bp.partialTarget),label:'BOT TP1',kind:'tp'});
      if(Number(bp.tp2Target)>0&&!bp.partial2Taken)bot.push({price:Number(bp.tp2Target),label:'BOT TP2',kind:'tp'});
    }
  }
  return (alerts.length||orders.length||bot.length)?{alerts,orders,bot}:null;
}
const CUSTOM_WIDGETS_KEY='nortivo.terminal.customWidgets.v1';
const CUSTOM_WIDGET_TYPES=[
  {id:'ticker_board',icon:'chart-candle',nameEn:'Price Tracker',nameNb:'Kursoversikt',descEn:'Track your favorite stocks & crypto side-by-side with 1-click chart switching',descNb:'Følg favorittaksjer og krypto direkte med 1-klikks grafbytte'},
  {id:'quick_trade',icon:'bolt',nameEn:'Quick Trade Pad',nameNb:'Hurtighandel-kort',descEn:'Dedicated 1-click Buy & Sell buttons for your chosen crypto or stock',descNb:'Dedikerte 1-klikks kjøp- og salgsknapper for valgt marked'},
  {id:'price_targets',icon:'activity',nameEn:'Price Target Monitor',nameNb:'Kursmål-overvåker',descEn:'Live progress bar tracking how close a coin or stock is to your target & stop',descNb:'Direkte fremdriftslinje mot ditt kursmål og stoppnivå'},
  {id:'risk_calc',icon:'chart-bar',nameEn:'Position Size Calculator',nameNb:'Posisjonskalkulator',descEn:'Interactive calculator for exact shares/coins, dollar risk, and 2R / 3R targets',descNb:'Interaktiv kalkulator for antall, risiko og 2R / 3R mål'},
  {id:'market_clock',icon:'clock',nameEn:'Global Market Clocks',nameNb:'Markedsklokker',descEn:'Live Oslo, New York, London & Tokyo clocks plus NYSE session status',descNb:'Direkte klokker for Oslo, New York, London og Tokyo + børsstatus'},
  {id:'desk_notes',icon:'book',nameEn:'Checklist & Desk Notes',nameNb:'Sjekkliste og notater',descEn:'Interactive pre-trade checklist and live notes saved in your workspace',descNb:'Interaktiv sjekkliste før handel og notater lagret i arbeidsområdet'},
];
let customWidgets=(()=>{try{const raw=JSON.parse(localStorage.getItem(CUSTOM_WIDGETS_KEY)||'[]');return Array.isArray(raw)?raw.filter(w=>w&&typeof w.id==='string'&&CUSTOM_WIDGET_TYPES.some(t=>t.id===w.type)).slice(0,12):[];}catch{return [];}})();
function saveCustomWidgets(){try{localStorage.setItem(CUSTOM_WIDGETS_KEY,JSON.stringify(customWidgets));}catch{}}
const STARTER_LAYOUTS=[
  {id:'focused',badgeEn:'Recommended',badgeNb:'Anbefalt',nameEn:'Focused Trader',nameNb:'Fokusert trader',descEn:'Large candlestick chart, clean right Watchlist, and Holdings + Auto Bot docked below.',descNb:'Stor lysestakegraf, ryddig overvåkningsliste til høyre, og beholdning + bot under.',tags:['Chart 75%','Watchlist','Holdings & Bot','Top Bar']},
  {id:'crypto_bot',badgeEn:'24/7 Crypto',badgeNb:'24/7 Krypto',nameEn:'Crypto & Auto Bot',nameNb:'Krypto og auto-bot',descEn:'Built for 24/7 crypto: Crypto Watchlist active, Crypto Markets dock open, and a custom BTC/ETH/SOL tracker ready.',descNb:'Laget for 24/7 krypto: kryptoliste aktiv, kryptomarkeder åpne og egen BTC/ETH/SOL-modul klar.',tags:['Crypto Feed','15 Coins','Auto Bot','Price Tracker']},
  {id:'analyst',badgeEn:'All-in-One',badgeNb:'Alt på én skjerm',nameEn:'Full Analyst Desk',nameNb:'Fullt analyseskrivebord',descEn:'Classic Left Sidebar + Watchlist, Chart, Live News, Economic Calendar, Market Breadth, and all research cards visible together.',descNb:'Klassisk venstremeny + overvåkningsliste, graf, nyheter, kalender og alle paneler samtidig.',tags:['Left Sidebar','News & Calendar','Market Breadth','All Panels']},
  {id:'custom',badgeEn:'Build Your Own',badgeNb:'Bygg selv',nameEn:'Customize Your Own',nameNb:'Tilpass ditt eget',descEn:'Start in interactive Arrange & Resize Mode and add custom widgets, resize panels, and place everything where you want.',descNb:'Start i interaktiv omorganiseringsmodus, legg til egne moduler og tilpass størrelse selv.',tags:['Drag & Swap','Resize Panels','Custom Widgets','Full Control']},
];
function onboardingStorageKey(){return `nortivo.terminal.onboarded.v1:${user()?.id||'guest'}`;}
function hasCompletedOnboarding(){try{return localStorage.getItem(onboardingStorageKey())==='1';}catch{return true;}}
function markOnboardingDone(){try{localStorage.setItem(onboardingStorageKey(),'1');}catch{}}
let activePreset=(()=>{try{const v=localStorage.getItem('nortivo.terminal.activePreset');return Object.hasOwn(TERMINAL_PRESETS,v)?v:'P1';}catch{return 'P1';}})();
let instantTradeOpen=(()=>{try{return localStorage.getItem('nortivo.terminal.instantTrade')==='1';}catch{return false;}})();
function currentPreset(){return TERMINAL_PRESETS[activePreset]||TERMINAL_PRESETS.P1;}
function saveTerminalPrefs(){try{localStorage.setItem('nortivo.terminal.appearance',JSON.stringify(terminalAppearance));localStorage.setItem('nortivo.terminal.activePreset',activePreset);localStorage.setItem('nortivo.terminal.instantTrade',instantTradeOpen?'1':'0');}catch{}}
function applyTerminalAppearance(){
  const target=typeof document!=='undefined'?document.documentElement:null;
  const apply=node=>{
    if(!node?.setAttribute)return;
    node.setAttribute('data-terminal-experience',terminalAppearance.experience||'standard');
    node.setAttribute('data-terminal-theme',terminalAppearance.theme);
    node.setAttribute('data-terminal-accent',terminalAppearance.accent);
    node.setAttribute('data-terminal-font',terminalAppearance.font);
    node.setAttribute('data-terminal-density',terminalAppearance.density);
    node.setAttribute('data-terminal-nav',terminalAppearance.nav);
    node.setAttribute('data-terminal-surface',terminalAppearance.surface);
  };
  apply(target);
  const shell=typeof root!=='undefined'&&root?.querySelector?root.querySelector('.pt-terminal-shell'):null;
  apply(shell);
}
function compactVolume(n){
  const v=Number(n);
  if(!Number.isFinite(v)||v<=0)return '—';
  if(v>=1e9)return (v/1e9).toFixed(2)+'B';
  if(v>=1e6)return (v/1e6).toFixed(2)+'M';
  if(v>=1e3)return (v/1e3).toFixed(1)+'K';
  return v.toFixed(v<10?2:0);
}
function candleTelemetry(bars){
  if(!Array.isArray(bars)||!bars.length)return null;
  let high=-Infinity,low=Infinity,totalVol=0,buyVol=0,sellVol=0;
  const slice=bars.slice(-60),recent=bars.slice(-24);
  for(const b of slice){
    const h=Number(b.high),l=Number(b.low),v=Number(b.volume||0);
    if(Number.isFinite(h)&&h>high)high=h;
    if(Number.isFinite(l)&&l<low)low=l;
    if(Number.isFinite(v)&&v>0)totalVol+=v;
  }
  for(const b of recent){
    const o=Number(b.open),c=Number(b.close),v=Number(b.volume||0);
    const weight=Number.isFinite(v)&&v>0?v:1;
    if(c>=o)buyVol+=weight;else sellVol+=weight;
  }
  const latest=Number(bars.at(-1)?.close);
  const delta=back=>{
    const prev=bars.length>back?Number(bars[bars.length-1-back]?.close):null;
    return Number.isFinite(latest)&&Number.isFinite(prev)&&prev>0?((latest-prev)/prev)*100:null;
  };
  const buyPct=(buyVol+sellVol)>0?(buyVol/(buyVol+sellVol))*100:50;
  return {high:Number.isFinite(high)?high:null,low:Number.isFinite(low)?low:null,totalVol,buyPct,d5:delta(5),d12:delta(12),d24:delta(24)};
}
function pressureBarSvg(buyPct){
  const clamped=Math.max(0,Math.min(100,Number.isFinite(buyPct)?buyPct:50));
  return `<svg class="pt-pressure-svg" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect class="pt-pressure-neg" x="0" y="0" width="100" height="6" rx="3"/><rect class="pt-pressure-pos" x="0" y="0" width="${clamped.toFixed(1)}" height="6" rx="3"/></svg>`;
}
function chartTelemetryStrip(bars,quote,position,isCrypto=false,priceScale=100,inline=false){
  const t=candleTelemetry(bars);
  const scale=Number.isFinite(Number(priceScale))&&Number(priceScale)>0?Number(priceScale):100;
  const fmtBar=v=>isCrypto?cryptoPriceText(v/scale):decimal((v/scale).toFixed(2));
  const fmtQ=v=>isCrypto?cryptoPriceText(v):decimal(Number(v).toFixed(2));
  const pill=(label,val,cls='')=>`<span class="pt-tel-item"><small>${label}</small><strong class="number ${cls}">${val}</strong></span>`;
  const pctBadge=(label,val)=>val==null?'':pill(label,(val>0?'+':'')+terminalPercent(val)+'%',val>0?'positive':val<0?'negative':'');
  const items=[];
  if(t?.high!=null&&t?.low!=null)items.push(pill('H/L',`${fmtBar(t.high)} / ${fmtBar(t.low)}`));
  if(t?.totalVol>0)items.push(pill(L('Vol','Vol'),compactVolume(t.totalVol)));
  if(quote?.bid!=null&&quote?.ask!=null&&Number(quote.ask)>0)items.push(pill('B/A',`${fmtQ(quote.bid)} / ${fmtQ(quote.ask)}`));
  if(!inline&&t?.d5!=null)items.push(pctBadge('5b',t.d5));
  if(t?.d24!=null)items.push(pctBadge('24b',t.d24));
  if(position){
    const avg=position.avgCostUsd??position.averagePrice;
    const pnl=position.pnl??position.unrealizedPnl;
    if(avg!=null)items.push(pill(L('Avg','Snitt'),isCrypto?cryptoPriceText(avg):decimal(avg),'pt-tel-entry'));
    if(pnl!=null&&Number.isFinite(Number(pnl)))items.push(pill('P&L',(Number(pnl)>0?'+':'')+money(Number(pnl).toFixed(2),'USD'),Number(pnl)>0?'positive':Number(pnl)<0?'negative':''));
  }
  const pressure=t?`<div class="pt-pressure" title="${L('Recent 24-bar bullish vs bearish candle volume','Siste 24 stolpers kjøps- mot salgsvolum')}"><small>${L('Flow','Flyt')}</small>${pressureBarSvg(t.buyPct)}<b class="number ${t.buyPct>=50?'positive':'negative'}">${Math.round(t.buyPct)}%</b></div>`:'';
  if(!items.length&&!pressure)return '';
  return `<div class="pt-chart-telemetry${inline?' is-inline':''} pt-adv-only"><div class="pt-tel-list">${items.join('')}</div>${pressure}</div>`;
}
function optionsModalMarkup(tab=optionsTab){
  const activeTab=['themes','interface','widgets','connections'].includes(tab)?tab:'themes';
  const a=terminalAppearance,tabs=[
    ['themes',L('Themes','Temaer')],
    ['interface',L('Interface','Grensesnitt')],
    ['widgets',L('Widgets','Paneler')],
    ['connections',L('Connections','Tilkoblinger')],
  ];
  let pane='';
  if(activeTab==='themes'){
    pane=`
      <section class="pt-app-section">
        <div class="pt-app-head"><h3>${L('Theme palette','Fargepalett')}</h3><small>${L('Updates canvas, hairlines and candlestick deck live','Oppdaterer arbeidsflate, linjer og grafer direkte')}</small></div>
        <div class="pt-theme-grid">${TERMINAL_THEMES.map(t=>`<button type="button" class="pt-theme-card${a.theme===t.id?' is-active':''}" data-product="set-theme" data-theme="${t.id}" aria-pressed="${a.theme===t.id}">
          <span class="pt-theme-preview" aria-hidden="true">
            <span class="pt-tp-bar"><i></i><i></i><i></i></span>
            <span class="pt-tp-body"><span class="pt-tp-chart"><b></b><b></b><b></b><b></b></span><span class="pt-tp-rail"><i></i><i></i><i></i></span></span>
          </span>
          <span class="pt-theme-meta"><strong>${esc(t.name)}</strong><small>${esc(L(t.en,t.nb))}</small></span>
        </button>`).join('')}</div>
      </section>
      <section class="pt-app-section">
        <div class="pt-app-head"><h3>${L('Accent color','Aksentfarge')}</h3><small>${L('Active tabs, focus rings and highlights','Aktive faner, markeringer og fremheving')}</small></div>
        <div class="pt-accent-row" role="group" aria-label="${L('Accent color','Aksentfarge')}">${TERMINAL_ACCENTS.map(c=>`<button type="button" class="pt-accent-pill${a.accent===c.id?' is-active':''}" data-product="set-accent" data-accent="${c.id}" aria-pressed="${a.accent===c.id}"><i class="pt-accent-dot" aria-hidden="true"></i><span>${L(c.labelEn,c.labelNb)}</span></button>`).join('')}</div>
      </section>`;
  }else if(activeTab==='interface'){
    pane=`
      <section class="pt-app-section">
        <div class="pt-app-head"><h3>${L('Experience mode','Bruksmodus')}</h3><small>${L('Terminal Pro 3.0 launches in full Advanced Mode by default — switch to Focused Standard anytime','Terminal Pro 3.0 starter i full Avansert modus som standard — bytt til rolig Standard når som helst')}</small></div>
        <div class="pt-visual-choice-grid">
          <button type="button" class="pt-visual-card${a.experience==='advanced'?' is-active':''}" data-product="set-experience" data-experience="advanced" aria-pressed="${a.experience==='advanced'}">
            <strong>${L('Advanced Mode (Default · 3.0)','Avansert modus (Standard · 3.0)')}</strong>
            <small>${L('Full Terminal Pro 3.0 cockpit: 3-column Market Pulse, integrated Trade & Flow rail, left drawing rail, θ Cloud, VPVR, Bollinger, RSI/MACD & 2× split.','Full Terminal Pro 3.0: 3-kolonners Market Pulse, integrert handel og ordreflyt, tegneverktøy, θ Cloud, VPVR, Bollinger, RSI/MACD og 2× todeling.')}</small>
          </button>
          <button type="button" class="pt-visual-card${a.experience!=='advanced'?' is-active':''}" data-product="set-experience" data-experience="standard" aria-pressed="${a.experience!=='advanced'}">
            <strong>${L('Standard Mode (Focused)','Standard-modus (Fokusert)')}</strong>
            <small>${L('Clean charts, plain-English metrics, holdings and 1-click trading with minimal chrome.','Ryddige grafer, enkle nøkkeltall, beholdning og handel uten støy.')}</small>
          </button>
        </div>
      </section>
      <section class="pt-app-section">
        <div class="pt-app-head"><h3>${L('Workspace chrome','Navigasjon og flater')}</h3><small>${L('Switch between full-width hairline cockpit and classic rails','Bytt mellom fullbreddes arbeidsflate og klassisk sidemeny')}</small></div>
        <div class="pt-visual-choice-grid">
          <button type="button" class="pt-visual-card${a.nav==='top'?' is-active':''}" data-product="set-nav" data-nav="top" aria-pressed="${a.nav==='top'}">
            <span class="pt-mini-ui pt-mini-top" aria-hidden="true"><i class="pt-mu-head"></i><i class="pt-mu-main"></i><i class="pt-mu-rail"></i></span>
            <strong>${L('Top navigation bar','Toppmeny')}</strong>
            <small>${L('Full-width chart canvas with clean top navigation','Full bredde for graf med ryddig toppnavigasjon')}</small>
          </button>
          <button type="button" class="pt-visual-card${a.nav==='side'?' is-active':''}" data-product="set-nav" data-nav="side" aria-pressed="${a.nav==='side'}">
            <span class="pt-mini-ui pt-mini-side" aria-hidden="true"><i class="pt-mu-nav"></i><i class="pt-mu-main"></i><i class="pt-mu-rail"></i></span>
            <strong>${L('Left sidebar','Venstre sidemeny')}</strong>
            <small>${L('Docked vertical navigation rail across all views','Fast sidemeny langs venstre kant')}</small>
          </button>
          <button type="button" class="pt-visual-card${a.surface==='cards'?' is-active':''}" data-product="set-surface" data-surface="cards" aria-pressed="${a.surface==='cards'}">
            <span class="pt-mini-ui pt-mini-cards" aria-hidden="true"><i class="pt-mu-main"></i><i class="pt-mu-rail"></i><i class="pt-mu-dock"></i></span>
            <strong>${L('Nortivo glass cards','Nortivo glasskort')}</strong>
            <small>${L('Signature frosted glass panels with soft depth (default)','Signaturpaneler i frostet glass med myk dybde (standard)')}</small>
          </button>
          <button type="button" class="pt-visual-card${a.surface==='flush'?' is-active':''}" data-product="set-surface" data-surface="flush" aria-pressed="${a.surface==='flush'}">
            <span class="pt-mini-ui pt-mini-flush" aria-hidden="true"><i class="pt-mu-main"></i><i class="pt-mu-rail"></i><i class="pt-mu-dock"></i></span>
            <strong>${L('Flush hairline grid','Sømløse linjer')}</strong>
            <small>${L('Optional flat 1px obsidian dividers without card gaps','Valgfrie flate 1px skillelinjer uten kortavstand')}</small>
          </button>
        </div>
      </section>
      <section class="pt-app-section">
        <div class="pt-app-head"><h3>${L('Typography & density','Typografi og tetthet')}</h3></div>
        <div class="pt-font-grid">${TERMINAL_FONTS.map(f=>`<button type="button" class="pt-choice-card${a.font===f.id?' is-active':''}" data-product="set-font" data-font="${f.id}" aria-pressed="${a.font===f.id}"><strong>${esc(f.label)}</strong><small>${esc(L(f.descEn,f.descNb))}</small></button>`).join('')}</div>
        <div class="pt-density-row">
          <div class="pt-seg-group" role="group" aria-label="${L('Density','Tetthet')}">
            <button type="button" class="pt-seg-pill${a.density==='compact'?' is-active':''}" data-product="set-density" data-density="compact" aria-pressed="${a.density==='compact'}">${L('Pro Compact','Kompakt Pro')}</button>
            <button type="button" class="pt-seg-pill${a.density==='comfortable'?' is-active':''}" data-product="set-density" data-density="comfortable" aria-pressed="${a.density==='comfortable'}">${L('Comfortable','Komfortabel')}</button>
          </div>
          <div class="pt-seg-group" role="group" aria-label="${L('Execution preset','Handelsprofil')}">
            ${Object.values(TERMINAL_PRESETS).map(p=>`<button type="button" class="pt-seg-pill${activePreset===p.id?' is-active':''}" data-product="terminal-preset" data-preset="${p.id}" aria-pressed="${activePreset===p.id}">${p.id} · ${L(p.nameEn,p.nameNb)}</button>`).join('')}
          </div>
        </div>
      </section>
      <section class="pt-app-section">
        <div class="pt-app-head"><h3>${L('Chart overlays, tick rate & quick trade','Graflag, oppdateringstakt og hurtighandel')}</h3></div>
        <div class="pt-toggle-pills">
          ${[['ema9','EMA 9'],['ema20','EMA 20'],['vwap','VWAP'],['theta','θ Cloud'],['vpvr','VPVR + POC'],['rsi','RSI (14)'],['macd','MACD'],['levels','Key Levels'],['bb','Bollinger (20,2σ)']].map(([k,lbl])=>`<button type="button" class="pt-opt-toggle${chartIndicators[k]?' is-on':''}" data-product="chart-indicator" data-indicator="${k}" aria-pressed="${Boolean(chartIndicators[k])}"><span class="pt-opt-dot" aria-hidden="true"></span>${lbl}</button>`).join('')}
          <button type="button" class="pt-opt-toggle${instantTradeOpen?' is-on':''}" data-product="toggle-instant-trade" aria-pressed="${instantTradeOpen}"><span class="pt-opt-dot" aria-hidden="true"></span>${L('Instant Trade Dock','Hurtighandel-dokk')}</button>
        </div>
        ${pro()?`<div class="pt-density-row pt-opt-tick-row"><span class="muted tiny">${L('Live quote tick cadence','Oppdateringstakt for direktekurser')}</span><div class="pt-seg-group" role="group" aria-label="${L('Tick speed','Oppdateringstakt')}">${[1000,2000,5000].map(ms=>`<button type="button" class="pt-seg-pill${tickRateMs===ms?' is-active':''}" data-product="tick-rate" data-rate="${ms}" aria-pressed="${tickRateMs===ms}">${ms/1000}s</button>`).join('')}</div></div>`:''}
      </section>`;
  }else if(activeTab==='widgets'){
    const layout=terminalLayout(),names=widgetNames(L);
    const modules=['chart','watchlist','positions','engine','crypto','news','calendar','trend','signals','risk','report'];
    const metricsVisible=METRICS.some(m=>!layout.hidden.includes(m));
    pane=`
      <section class="pt-app-section">
        <div class="pt-app-head"><h3>${L('Build your own custom widgets','Bygg dine egne moduler')}</h3><small>${L('Click any template to customize & add to your workspace','Klikk en mal for å tilpasse og legge til på skrivebordet')}</small></div>
        <div class="pt-cwb-types pt-cwb-studio-grid">${CUSTOM_WIDGET_TYPES.map(t=>`<button type="button" class="pt-cwb-type" data-product="cwb-pick-type" data-type="${t.id}">${terminalIcon(t.icon)}<span><strong>${L(t.nameEn,t.nameNb)}</strong><small>${L(t.descEn,t.descNb)}</small></span></button>`).join('')}</div>
        ${customWidgets.length?`<div class="pt-cw-active-list">${customWidgets.map(w=>`<div class="pt-cw-active-row"><span><strong>${esc(w.title||L('Custom widget','Egen modul'))}</strong><small>${esc(w.size==='full'?L('Full width','Full bredde'):w.size==='2'?L('Wide','Bred'):L('Standard','Standard'))}</small></span><div class="pt-cw-controls"><button type="button" class="pt-cw-btn" data-product="custom-widget-resize" data-cw-id="${esc(w.id)}">${w.size==='full'?L('Full','Full'):w.size==='2'?L('Wide','Bred'):L('Std','Std')}</button><button type="button" class="pt-cw-btn" data-product="custom-widget-edit" data-cw-id="${esc(w.id)}">${L('Edit','Rediger')}</button><button type="button" class="pt-cw-btn pt-cw-del" data-product="custom-widget-remove" data-cw-id="${esc(w.id)}" aria-label="${L('Remove widget','Fjern modul')}">×</button></div></div>`).join('')}</div>`:''}
      </section>
      <section class="pt-app-section">
        <div class="pt-app-head"><h3>${L('Workspace sizing & layouts','Størrelse og oppsett')}</h3><small>${L('Adjust watchlist width, chart height, or switch starter layouts','Juster bredde, grafhøyde eller bytt startoppsett')}</small></div>
        <div class="pt-density-row">
          <div class="pt-seg-group" role="group" aria-label="${L('Watchlist width','Bredde overvåkingsliste')}">
            ${[['xs','XS'],['sm','S'],['md','M'],['lg','L'],['xl','XL']].map(([id,lbl])=>`<button type="button" class="pt-seg-pill${(a.railSize||'md')===id?' is-active':''}" data-product="set-rail-size" data-size="${id}" aria-pressed="${(a.railSize||'md')===id}">${lbl}</button>`).join('')}
          </div>
          <div class="pt-seg-group" role="group" aria-label="${L('Chart height','Grafhøyde')}">
            ${[['compact','S'],['normal','M'],['tall','L'],['cinema','XL']].map(([id,lbl])=>`<button type="button" class="pt-seg-pill${(a.chartH||'normal')===id?' is-active':''}" data-product="set-chart-h" data-h="${id}" aria-pressed="${(a.chartH||'normal')===id}">${L('Chart','Graf')} ${lbl}</button>`).join('')}
          </div>
        </div>
        <div class="pt-opt-inline-actions">
          ${terminalButton(L('Add Custom Widget','Legg til egen modul'),'open-custom-widget-builder','plus','primary pt-opt-link-btn')}
          ${terminalButton(L('Starter Layouts (4)','Startoppsett (4)'),'open-onboarding','stack-2','pt-opt-link-btn')}
          ${terminalButton(L('Arrange & Resize','Omorganiser og endre størrelse'),'toggle-arrange-mode','arrows-maximize','pt-opt-link-btn')}
          ${terminalButton(L('Reorder list…','Rekkefølgeliste…'),'terminal-widgets','adjustments-horizontal','pt-opt-link-btn')}
        </div>
      </section>
      <section class="pt-app-section">
        <div class="pt-app-head"><h3>${L('Visible desk modules','Synlige paneler')}</h3><small>${L('Click any module to show or hide immediately','Klikk et panel for å vise eller skjule direkte')}</small></div>
        <div class="pt-widget-cards">
          <button type="button" class="pt-w-card${metricsVisible?' is-on':''}" data-product="toggle-widget-vis" data-widget="__metrics__" aria-pressed="${metricsVisible}">
            <span><strong>${L('Portfolio ribbon','Porteføljelinje')}</strong><small>${L('Unified account equity & metrics','Samlet egenkapital og nøkkeltall')}</small></span>
            <em class="pt-w-state">${metricsVisible?L('On','På'):L('Off','Av')}</em>
          </button>
          ${modules.map(id=>{const on=!layout.hidden.includes(id);return `<button type="button" class="pt-w-card${on?' is-on':''}" data-product="toggle-widget-vis" data-widget="${id}" aria-pressed="${on}">
            <span><strong>${esc(names[id]||id)}</strong><small>${id==='chart'?L('Candlestick chart & telemetry','Lysestakegraf og telemetri'):id==='watchlist'?L('Live stocks & crypto switcher','Direkte aksje- og kryptoliste'):id==='positions'?L('Unified stock & crypto holdings','Samlet aksje- og kryptobeholdning'):id==='engine'?L('24/7 automated crypto bot card','24/7 automatisk kryptorobot'):L('Overview module','Oversiktsmodul')}</small></span>
            <em class="pt-w-state">${on?L('On','På'):L('Off','Av')}</em>
          </button>`;}).join('')}
        </div>
      </section>`;
  }else{
    const feed=terminalFeedStatus(),conns=allBrokerConnections(),botOn=cryptoBotRunning();
    const aiReady=Boolean(snapshot?.readiness?.ai?.configured);
    const extBooks=getExternalBrokers();
    const connState=(state,label)=>`<span class="pt-conn-status" data-state="${esc(state)}"><i class="pt-conn-dot" aria-hidden="true"></i><span>${esc(label)}</span></span>`;
    pane=`
      <section class="pt-app-section">
        <div class="pt-app-head"><h3>${L('Live data & execution readiness','Direktedata og tilkoblingsstatus')}</h3><small>${L('Borderless system readiness across engine, AI, bot and brokerages','Status for kurser, KI, kryptorobot og meglere')}</small></div>
        <div class="pt-conn-list">
          <div class="pt-conn-row">
            <div><strong>${L('Nortivo Market Engine','Nortivo markedsdata')}</strong><small>${terminalMode==='sample'?L('Read-only sample replay active','Skrivebeskyttet eksempeldata aktiv'):`${tickRateMs/1000}s ${L('tick cadence · Same-origin feed','takt · Direkte markedsstrøm')}`}</small></div>
            <div class="pt-conn-right">${connState(feed.state,feed.label)}${button(L('Refresh','Oppdater'),'refresh-terminal')}</div>
          </div>
          <div class="pt-conn-row">
            <div><strong>${L('24/7 Automated Crypto Bot','24/7 automatisk kryptorobot')}</strong><small>${botOn?L('Running autonomous paper strategies','Kjører autonome papirstrategier'):L('Ready to activate on 8 live pairs','Klar til aktivering på 8 kryptopar')}</small></div>
            <div class="pt-conn-right">${connState(botOn?'current':'closed',botOn?L('Running','Kjører'):L('Standby','Klar'))}${button(L('Bot Studio','Bot-studio'),'open-crypto-bot')}</div>
          </div>
          <div class="pt-conn-row">
            <div><strong>${L('AI Stock & Day-Trade Adviser','KI-aksje- og intradagrådgiver')}</strong><small>${L('4,096-path Monte Carlo & Theta first-passage audit','4 096 forløp og Theta-revisjon')}</small></div>
            <div class="pt-conn-right">${connState(aiReady?'current':'unavailable',aiReady?L('Ready','Klar'):L('Unavailable','Utilgjengelig'))}${engineAccess()?button(L('Open AI','Åpne KI'),'stock-check'):''}</div>
          </div>
          <div class="pt-conn-row">
            <div><strong>${L('Connected Brokerages','Tilkoblede meglere')}</strong><small>${conns.length?conns.map(b=>`${b.accountLabel} (${b.canTrade===false?L('Holdings','Beholdning'):L('Buy/Sell','Kjøp/Selg')})`).join(' · '):L('120+ global stock, crypto, FX & futures brokers via Broker Hub','120+ globale aksje-, krypto-, FX- og futures-meglere via Meglerhub')}</small></div>
            <div class="pt-conn-right">${connState(conns.length?'current':'closed',conns.length?`${conns.length} ${L('Linked','Tilkoblet')}`:L('Not linked','Ikke tilkoblet'))}${button(L('Diagnostics','Diagnostikk'),'integration-status')}</div>
          </div>
        </div>
      </section>
      <section class="pt-app-section pt-opt-hub-card">
        <div class="pt-opt-hub-copy">
          ${brokerStackPreview(['robinhood_stocks','revolut_stocks','trading212','charles_schwab','ibkr_web','nordnet'])}
          <div>
            <h3>${L('Brokerage Hub & CSV Import','Meglerhub og CSV-import')}</h3>
            <small>${L('Connect direct APIs, SnapTrade / Plaid / MetaApi bridges, or local 10-language CSV / Excel statements.','Koble til direkte API-er, SnapTrade / Plaid / MetaApi-broer, eller lokal CSV / Excel.')}</small>
          </div>
        </div>
        <div class="pt-opt-hub-actions">
          ${button(L('Connect / Manage Brokers','Koble til / administrer meglere'),'broker','primary')}
          <a class="p-button" href="${companyPath('')}portfolio-monitor/" target="_blank" rel="noopener">${L('Portfolio Monitor ↗','Porteføljeovervåker ↗')}</a>
        </div>
        ${extBooks.length?`<div class="pt-ext-chips">${extBooks.map(entry=>`<span class="pt-ext-chip"><strong>${esc(entry.broker)}</strong><small class="number">${entry.book?.pos?.length||0} ${L('holdings','posisjoner')}${entry.demo?` · ${L('Demo','Demo')}`:''}</small><button type="button" class="pt-ext-rm" data-product="ext-broker-remove" data-broker="${esc(entry.broker)}" aria-label="${L('Remove','Fjern')} ${esc(entry.broker)}">×</button></span>`).join('')}</div>`:''}
      </section>`;
  }
  return `<div class="pt-appearance-modal pt-options-modal" data-options-tab="${activeTab}">
    <div class="pt-options-tabs" role="tablist" aria-label="${L('Terminal options','Terminalinnstillinger')}">${tabs.map(([id,label])=>`<button type="button" role="tab" class="pt-options-tab${activeTab===id?' is-active':''}" data-product="options-tab" data-tab="${id}" aria-selected="${activeTab===id}" tabindex="${activeTab===id?'0':'-1'}">${label}</button>`).join('')}</div>
    <div class="pt-options-pane" role="tabpanel">${pane}</div>
    <footer class="pt-options-foot">
      <button type="button" class="pt-opt-reset" data-product="reset-appearance">${L('Reset defaults','Tilbakestill standard')}</button>
      <button type="button" class="primary pt-opt-done" data-product="close-dialog">${L('Done','Ferdig')}</button>
    </footer>
  </div>`;
}
async function toggleDeskWidget(id){
  const current=terminalLayout();
  const hidden=new Set(current.hidden||[]);
  if(id==='__metrics__'){
    const anyOn=METRICS.some(m=>!hidden.has(m));
    for(const m of METRICS){if(anyOn)hidden.add(m);else hidden.delete(m);}
  }else if(WIDGETS.includes(id)){
    if(hidden.has(id))hidden.delete(id);else hidden.add(id);
  }else return;
  const next=normalizeLayout({order:[...current.order],hidden:[...hidden]});
  const account=layoutOwner();
  if(account){
    try{
      const saved=await post('product-layout',{layout:next,revision:snapshot?.terminalLayout?.revision??0});
      if(snapshot)snapshot.terminalLayout=saved;
    }catch{return;}
  }else sampleLayout=next;
  if(terminalView==='overview'){
    const slot=el('.pt-view-slot',root);
    if(slot){destroyChart();slot.innerHTML=terminalPage();mountChart();explainDisabledActions(slot);}
  }
  if(dialog?.open&&el('.pt-options-modal',dialog))openAppearanceDialog('widgets');
}
function applyOverviewDock(nextDock){
  if(!TERMINAL_DOCKS.includes(nextDock))return;
  const prev=terminalAppearance.overviewDock;
  terminalAppearance={...terminalAppearance,overviewDock:nextDock};
  saveTerminalPrefs();
  const frame=el('.pt-overview-frame',root);
  if(frame){
    frame.dataset.overviewDock=nextDock;
    for(const btn of frame.querySelectorAll('[data-product="overview-dock"]')){
      const active=btn.dataset.dock===nextDock;
      btn.classList.toggle('is-active',active);
      btn.setAttribute('aria-selected',String(active));
    }
    const existingIntel=el('.pt-dock-intel',frame);
    if(nextDock==='intel'&&!existingIntel){
      frame.append(parseHtmlNode(overviewDockIntelDrawer()));
    }else if(nextDock!=='intel'&&existingIntel){
      existingIntel.remove();
    }
    const existingScr=el('.pt-dock-screener',frame);
    if(nextDock==='screener'&&!existingScr){
      frame.append(parseHtmlNode(overviewScreenerPanel()));
    }else if(nextDock!=='screener'&&existingScr){
      existingScr.remove();
    }
    const existingPulse=el('.pt-dock-pulse',frame);
    if(nextDock==='pulse'&&!existingPulse){
      frame.append(parseHtmlNode(marketPulsePanel(false)));
    }else if(nextDock!=='pulse'&&existingPulse){
      existingPulse.remove();
    }
    if(prev==='all'||nextDock==='all')requestAnimationFrame(()=>chart?.requestDraw?.());
  }
  if(dialog?.open&&el('.pt-options-modal',dialog))openAppearanceDialog(optionsTab);
}
function openAppearanceDialog(tab=optionsTab,{focusTab=false,inPlace=false}={}){
  optionsTab=['themes','interface','widgets','connections'].includes(tab)?tab:'themes';
  const existingModal=dialog?.open&&el('.pt-options-modal',dialog);
  if(inPlace&&existingModal){
    const next=parseHtmlNode(optionsModalMarkup(optionsTab));
    existingModal.dataset.optionsTab=optionsTab;
    for(const btn of existingModal.querySelectorAll('.pt-options-tab')){
      const on=btn.dataset.tab===optionsTab;
      btn.classList.toggle('is-active',on);
      btn.setAttribute('aria-selected',String(on));
      btn.setAttribute('tabindex',on?'0':'-1');
    }
    const oldPane=el('.pt-options-pane',existingModal),newPane=el('.pt-options-pane',next);
    if(oldPane&&newPane){
      oldPane.replaceWith(newPane);
      newPane.classList.add('pt-pane-swap');
    }
    if(focusTab)el('.pt-options-tab[aria-selected="true"]',existingModal)?.focus();
    return;
  }
  showDialog(L('Terminal Options','Terminalinnstillinger'),optionsModalMarkup(optionsTab));
  if(focusTab)el('.pt-options-tab[aria-selected="true"]',dialog)?.focus();
}
function syncOptionsVisualSelection(){
  const modal=dialog?.open&&el('.pt-options-modal',dialog);
  if(!modal)return;
  const a=terminalAppearance;
  for(const btn of modal.querySelectorAll('[data-product="set-theme"]')){const on=btn.dataset.theme===a.theme;btn.classList.toggle('is-active',on);btn.setAttribute('aria-pressed',String(on));}
  for(const btn of modal.querySelectorAll('[data-product="set-accent"]')){const on=btn.dataset.accent===a.accent;btn.classList.toggle('is-active',on);btn.setAttribute('aria-pressed',String(on));}
  for(const btn of modal.querySelectorAll('[data-product="set-font"]')){const on=btn.dataset.font===a.font;btn.classList.toggle('is-active',on);btn.setAttribute('aria-pressed',String(on));}
  for(const btn of modal.querySelectorAll('[data-product="set-density"]')){const on=btn.dataset.density===a.density;btn.classList.toggle('is-active',on);btn.setAttribute('aria-pressed',String(on));}
  for(const btn of modal.querySelectorAll('[data-product="set-nav"]')){const on=btn.dataset.nav===a.nav;btn.classList.toggle('is-active',on);btn.setAttribute('aria-pressed',String(on));}
  for(const btn of modal.querySelectorAll('[data-product="set-surface"]')){const on=btn.dataset.surface===a.surface;btn.classList.toggle('is-active',on);btn.setAttribute('aria-pressed',String(on));}
  for(const btn of modal.querySelectorAll('[data-product="terminal-preset"]')){const on=btn.dataset.preset===activePreset;btn.classList.toggle('is-active',on);btn.setAttribute('aria-pressed',String(on));}
  for(const btn of modal.querySelectorAll('[data-product="tick-rate"]')){const on=Number(btn.dataset.rate)===tickRateMs;btn.classList.toggle('is-active',on);btn.setAttribute('aria-pressed',String(on));}
  for(const btn of modal.querySelectorAll('[data-product="toggle-instant-trade"]')){btn.classList.toggle('is-on',instantTradeOpen);btn.setAttribute('aria-pressed',String(instantTradeOpen));}
  for(const btn of modal.querySelectorAll('[data-product="chart-indicator"]')){const on=Boolean(chartIndicators[btn.dataset.indicator]);btn.classList.toggle('is-on',on);btn.setAttribute('aria-pressed',String(on));}
}
function instantTradeDock(){
  if(!instantTradeOpen||surface!=='workspace'||terminalMode==='sample')return '';
  const isCrypto=terminalView==='crypto'||(terminalView==='overview'&&overviewAssetKind==='crypto'),preset=currentPreset();
  const sym=isCrypto?cryptoSelectedPair:(selectedInstrument?.symbol||watchlist[0]?.symbol||'NVDA');
  const q=isCrypto?cryptoQuoteFor(cryptoSelectedPair):(marketData?.quote||watchPrice(selectedInstrument?.id));
  const priceText=isCrypto?(q?cryptoPriceText(q.price):'—'):(q?.price!=null?decimal(q.price):'—');
  const chg=isCrypto?q?.change24hPct:q?.changePercent;
  const heldCrypto=isCrypto?(cryptoSpotWallet?.positions||[]).find(p=>p.pair===cryptoSelectedPair):null;
  const heldStock=!isCrypto?(currentConnection()?.positions||[]).find(p=>p.instrumentId===selectedInstrument?.id||p.symbol===sym):null;
  const liveReady=isCrypto?Boolean(pro()&&Number(q?.ask||q?.price||0)>0):Boolean(selectedInstrument&&connectionCanTrade());
  return `<aside class="pt-instant-dock" aria-label="${L('Instant Trade','Hurtighandel')}">
    <div class="pt-instant-head">
      <div class="pt-instant-id">${isCrypto?terminalCryptoGlyph(sym):terminalInstrumentGlyph(sym)}<strong>${esc(sym)}</strong><span class="number" data-instant-price>${priceText}</span>${chg!=null?`<span class="pt-instant-chg number ${chg>0?'positive':chg<0?'negative':''}" data-instant-chg>${chg>0?'+':''}${terminalPercent(chg)}%</span>`:''}</div>
      <div class="pt-instant-actions">
        <div class="pt-preset-tabs" role="group" aria-label="${L('Presets','Profiler')}">${Object.keys(TERMINAL_PRESETS).map(id=>`<button type="button" class="pt-p-tab${activePreset===id?' is-active':''}" data-product="terminal-preset" data-preset="${id}" aria-pressed="${activePreset===id}">${id}</button>`).join('')}</div>
        ${!isCrypto&&engineAccess()?`<button type="button" class="pt-mini-ai" data-product="intraday-check" title="${L('Run 4,096-path Day-Trade AI','Kjør 4 096-forløps intradag KI')}">AI 4K</button>`:''}
        <button type="button" class="pt-instant-close" data-product="toggle-instant-trade" aria-label="${L('Close Instant Trade','Lukk hurtighandel')}">×</button>
      </div>
    </div>
    <div class="pt-instant-section">
      <span class="pt-instant-label positive">${terminalIcon('bolt')}${isCrypto?L('1-Click Instant Fill · Buy USD','1-klikks direkte kjøp · USD'):L('Prefill Broker Buy · USD','Forhåndsutfyll kjøp · USD')}</span>
      <div class="pt-instant-grid">${preset.buy.map(amt=>`<button type="button" class="pt-inst-buy" data-product="instant-buy" data-amount="${amt}" ${!liveReady?'disabled':''}>${isCrypto?'⚡ ':''}$${amt.toLocaleString('en-US')}</button>`).join('')}</div>
    </div>
    <div class="pt-instant-section">
      <span class="pt-instant-label negative">${terminalIcon('bolt')}${isCrypto?L('1-Click Instant Fill · Sell %','1-klikks direkte salg · %'):L('Prefill Broker Sell · %','Forhåndsutfyll salg · %')}</span>
      <div class="pt-instant-grid">${preset.sellPct.map(pct=>`<button type="button" class="pt-inst-sell" data-product="instant-sell-pct" data-pct="${pct}" ${isCrypto&&(!heldCrypto||!liveReady)?'disabled':!isCrypto&&!heldStock?'disabled':''}>${isCrypto?'⚡ ':''}${pct}%</button>`).join('')}</div>
    </div>
    <div class="pt-instant-foot">
      <span>${isCrypto?(!liveReady?L('Awaiting live NBBO quote','Venter på direkte NBBO-kurs'):heldCrypto?`${L('Held','Eid')}: ${decimal(String(heldCrypto.quantity))} ${esc(heldCrypto.symbol)}`:L('1-click live NBBO paper spot fill','1-klikks direkte NBBO papirfyll')):(connectionCanTrade()?L('Opens 2-step broker order review','Åpner 2-trinns bekreftelse hos megler'):L('Connect broker for live stock orders','Koble megler for aksjeordrer'))}</span>
      <span class="muted">${preset.id} · ${preset.slippageBps} bps</span>
    </div>
  </aside>`;
}
function terminalBottomDock(){
  const sample=terminalMode==='sample',feed=terminalFeedStatus(),sess=marketSessionClock();
  const dotState=sample?'sample':feed.state;
  const viewHasChartTick=['overview','crypto','trade'].includes(terminalView);
  const tickBtn=!sample&&pro()&&!viewHasChartTick?`<button type="button" class="pt-foot-tick" data-product="cycle-tick-rate" title="${L('Cycle live tick cadence (1s / 2s / 5s)','Bytt oppdateringstakt (1s / 2s / 5s)')}">${tickRateMs/1000}s ${L('tick','takt')}</button>`:'';
  return `<footer class="statusbar pt-quiet-footer"><span class="pt-footer-status"><i class="pt-live-dot" data-state="${esc(dotState)}" aria-hidden="true"></i><span class="pt-footer-label">${sample?`${L('Sample replay','Eksempelavspilling')} · ${date(sampleState?.replay?.asOf)}`:`${feed.state==='current'?L('Connection stable','Tilkobling stabil'):esc(feed.label)}`}</span><span class="pt-footer-sep" aria-hidden="true">·</span><span class="pt-footer-session" data-session="${esc(sess.state)}">${esc(sess.label)}</span>${tickBtn}</span><span class="pt-footer-links"><button type="button" class="pt-foot-keys" data-product="shortcuts-help" title="${L('Keyboard shortcuts (?)','Tastatursnarveier (?)')}">?</button><a href="${companyPath('support')}">${L('Support','Kundestøtte')}</a> · <a href="${companyPath('privacy')}">${L('Privacy','Personvern')}</a></span></footer>`;
}
let holdingsFilter='all',holdingsPnlMode='both',holdingsPrivacy=false;
const holdingLastValMap=new Map();
const HOLDING_ACCENTS={
  BTC:'#F7931A',ETH:'#627EEA',SOL:'#14F195',XRP:'#3B82F6',BNB:'#F3BA2F',ADA:'#2563EB',
  AVAX:'#E84142',DOGE:'#D4AF37',LINK:'#375BD2',DOT:'#E6007A',LTC:'#94A3B8',BCH:'#0AC18E',
  UNI:'#FF007A',ATOM:'#8B92FF',SUI:'#4DA2FF',NVDA:'#76B900',AAPL:'#E5E7EB',MSFT:'#38BDF8',
  GOOGL:'#FBBF24',AMZN:'#FB923C',META:'#60A5FA',TSLA:'#F43F5E',AMD:'#F87171',SPY:'#A78BFA',
};
function holdingAccent(symbol,kind){return HOLDING_ACCENTS[symbol]||(kind==='crypto'?'#26D97F':'#CBD5E1');}
function formatHoldingPnl(pnl,pnlPct,currency='USD'){
  if(holdingsPrivacy)return '••••';
  const sign=pnl>0?'+':'',pctSign=pnlPct>0?'+':'';
  const usd=`${sign}${money(pnl.toFixed(2),currency)}`;
  const pct=pnlPct!=null?`${pctSign}${terminalPercent(pnlPct)}%`:null;
  if(holdingsPnlMode==='pct'&&pct)return pct;
  if(holdingsPnlMode==='usd'||!pct)return usd;
  return `${usd} <em>(${pct})</em>`;
}
function holdingGaugeAttrs(pnlPct){
  const pct=Number.isFinite(Number(pnlPct))?Number(pnlPct):0;
  const mag=Math.min(48,Math.sqrt(Math.min(Math.abs(pct),100)/100)*48);
  const w=pct===0?0:Math.max(2.4,mag);
  return {x:pct>=0?50:Math.max(2,50-w),w,cls:pct>0?'is-pos':pct<0?'is-neg':'is-flat'};
}
function holdingGaugeSvg(pnlPct){
  const g=holdingGaugeAttrs(pnlPct);
  return `<svg class="pt-h-gauge" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true"><rect class="pt-h-gauge-track" x="0" y="0" width="100" height="4" rx="2"/><rect class="pt-h-gauge-zero" x="49.7" y="0" width="0.6" height="4"/><rect class="pt-h-gauge-fill ${g.cls}" data-holding-gauge-fill x="${g.x.toFixed(2)}" y="0" width="${g.w.toFixed(2)}" height="4" rx="2"/></svg>`;
}
function holdingSparklineSvg(row){
  let series=null;
  if(row.kind==='crypto'){
    const hit=cryptoChartCache.get(`${row.id}|${cryptoResolution}`)||cryptoChartCache.get(`${row.id}|5m`)||cryptoChartCache.get(`${row.id}|1m`);
    if(hit?.data?.bars?.length>=4)series=hit.data.bars.slice(-18).map(b=>Number(b.close)).filter(Number.isFinite);
  }else if(terminalMode==='sample'){
    const m=sampleState?.markets?.[row.symbol];
    const bars=m?.bars5m||m?.bars;
    if(bars?.length>=4)series=bars.slice(-18).map(b=>Number(b.close)).filter(Number.isFinite);
  }else{
    const hit=marketReadCache.get(marketReadKey(row.id,resolution))||marketReadCache.get(marketReadKey(row.id,'5m'));
    if(hit?.data?.bars?.length>=4)series=hit.data.bars.slice(-18).map(b=>Number(b.close)).filter(Number.isFinite);
  }
  const pct=Number.isFinite(Number(row.pnlPct))?Number(row.pnlPct):0;
  if(!series||series.length<4){
    const d=Math.max(-1,Math.min(1,pct/12));
    series=[0,d*0.18,-d*0.08,d*0.42,d*0.35,d*0.72,d*0.64,d];
  }
  const min=Math.min(...series),max=Math.max(...series),span=max-min||1;
  const pts=series.map((v,i)=>{
    const x=2+(i/(series.length-1))*54;
    const y=19-((v-min)/span)*15;
    return [x,y];
  });
  const line=pts.map(([x,y])=>`${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area=`2,21 ${line} 56,21`;
  const last=pts[pts.length-1];
  const tone=pct>0?'is-pos':pct<0?'is-neg':'is-flat';
  return `<svg class="pt-h-spark ${tone}" viewBox="0 0 58 22" aria-hidden="true"><polygon class="pt-h-spark-area" points="${area}"/><polyline class="pt-h-spark-line" points="${line}"/><circle class="pt-h-spark-dot" cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="2"/></svg>`;
}
function holdingsAllocationSvg(rows,cashUsd){
  const slices=rows.map(r=>({label:r.symbol,val:Math.max(0,r.val),color:holdingAccent(r.symbol,r.kind)}));
  if(cashUsd>0&&slices.length)slices.push({label:L('Cash','Kontant'),val:cashUsd,color:'rgba(148,163,184,.36)'});
  const total=slices.reduce((s,x)=>s+x.val,0);
  if(!(total>0))return '';
  let cursor=0;
  const gap=slices.length>1?0.7:0,usable=100-gap*(slices.length-1);
  const rects=[],legend=[];
  for(const sl of slices){
    const share=(sl.val/total)*100;
    const w=Math.max(1.2,(share/100)*usable);
    rects.push(`<rect x="${cursor.toFixed(2)}" y="0" width="${Math.min(w,100-cursor).toFixed(2)}" height="6" rx="2.5" fill="${sl.color}"/>`);
    cursor+=w+gap;
    if(legend.length<5)legend.push(`<span class="pt-h-leg-item"><svg class="pt-h-dot-svg" viewBox="0 0 8 8" aria-hidden="true"><circle cx="4" cy="4" r="3.5" fill="${sl.color}"/></svg>${esc(sl.label)} <b class="number">${Math.round(share)}%</b></span>`);
  }
  return `<div class="pt-h-alloc"><svg class="pt-h-alloc-svg" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">${rects.join('')}</svg><div class="pt-h-legend">${legend.join('')}</div></div>`;
}
function flashTick(node,dir){
  if(!node?.classList?.add||!node?.classList?.remove||!dir)return;
  const alt=node.__tickAlt=!node.__tickAlt;
  const cls=dir>0?(alt?'pt-tick-up-a':'pt-tick-up-b'):(alt?'pt-tick-dn-a':'pt-tick-dn-b');
  node.classList.remove('is-tick-up','is-tick-down','pt-tick-up-a','pt-tick-up-b','pt-tick-dn-a','pt-tick-dn-b');
  node.classList.add(cls);
  if(node.__tickT)clearTimeout(node.__tickT);
  node.__tickT=setTimeout(()=>node.classList?.remove('pt-tick-up-a','pt-tick-up-b','pt-tick-dn-a','pt-tick-dn-b'),540);
}
function patchHoldingsWidget({force=false}={}){
  if(!root||terminalView!=='overview')return;
  const host=el('[data-desk-widget="positions"]',root);
  if(!host)return;
  const snap=holdingsSnapshot();
  if(host.dataset?.holdingsSig===snap.sig){
    if(!snap.all.length){
      for(const pair of ['BTC-USD','ETH-USD','SOL-USD']){
        const tile=host.querySelector(`[data-launch-pair="${pair}"]`);
        if(!tile)continue;
        const q=cryptoQuoteFor(pair);
        if(!q)continue;
        const pNode=tile.querySelector('[data-launch-price]'),cNode=tile.querySelector('[data-launch-chg]');
        const nextP=cryptoPriceText(q.price);
        if(pNode&&pNode.textContent!==nextP){
          const prevNum=holdingLastValMap.get('launch:'+pair),curNum=Number(q.price);
          holdingLastValMap.set('launch:'+pair,curNum);
          pNode.textContent=nextP;
          if(prevNum&&curNum!==prevNum)flashTick(pNode,curNum-prevNum);
        }
        if(cNode&&q.change24hPct!=null){
          const chg=q.change24hPct,nextC=`${chg>0?'+':''}${terminalPercent(chg)}%`;
          if(cNode.textContent!==nextC){
            cNode.textContent=nextC;
            cNode.classList.toggle('positive',chg>0);
            cNode.classList.toggle('negative',chg<0);
          }
        }
      }
      return;
    }
    const totalValNode=el('[data-holding-total-val]',host),totalPnlNode=el('[data-holding-total-pnl]',host);
    if(totalValNode){
      const nextVal=holdingsPrivacy?'••••••':money(snap.totalVal.toFixed(2),'USD');
      if(totalValNode.textContent!==nextVal){
        const prevTot=holdingLastValMap.get('total');
        holdingLastValMap.set('total',snap.totalVal);
        totalValNode.textContent=nextVal;
        if(prevTot!=null&&snap.totalVal!==prevTot&&!holdingsPrivacy)flashTick(totalValNode,snap.totalVal-prevTot);
      }
    }
    if(totalPnlNode){
      const pnlKey=`${holdingsPrivacy?'h':'v'}|${holdingsPnlMode}|${snap.totalPnl.toFixed(2)}|${snap.totalPct==null?'':snap.totalPct.toFixed(2)}`;
      if(totalPnlNode.dataset.rendered!==pnlKey){
        totalPnlNode.dataset.rendered=pnlKey;
        const arrow=snap.totalPnl>0?'▲ ':snap.totalPnl<0?'▼ ':'';
        totalPnlNode.innerHTML=`${holdingsPrivacy?'':arrow}${formatHoldingPnl(snap.totalPnl,snap.totalPct,'USD')}`;
        totalPnlNode.classList.toggle('positive',snap.totalPnl>0);
        totalPnlNode.classList.toggle('negative',snap.totalPnl<0);
      }
    }
    for(const r of snap.all){
      const row=host.querySelector(`[data-holding-row="${r.id}"]`);
      if(!row)continue;
      const vNode=row.querySelector('[data-holding-val]'),pNode=row.querySelector('[data-holding-pnl]'),gNode=row.querySelector('[data-holding-gauge-fill]');
      if(vNode){
        const next=holdingsPrivacy?'••••':money(r.val.toFixed(2),r.currency);
        if(vNode.textContent!==next){
          const prevV=holdingLastValMap.get(r.id);
          holdingLastValMap.set(r.id,r.val);
          vNode.textContent=next;
          if(prevV!=null&&r.val!==prevV&&!holdingsPrivacy)flashTick(vNode,r.val-prevV);
        }
      }
      if(pNode){
        const rowKey=`${holdingsPrivacy?'h':'v'}|${holdingsPnlMode}|${r.pnl.toFixed(2)}|${r.pnlPct==null?'':r.pnlPct.toFixed(2)}`;
        if(pNode.dataset.rendered!==rowKey){
          pNode.dataset.rendered=rowKey;
          pNode.innerHTML=formatHoldingPnl(r.pnl,r.pnlPct,r.currency);
          pNode.classList.toggle('positive',r.pnl>0);
          pNode.classList.toggle('negative',r.pnl<0);
        }
      }
      if(gNode&&typeof gNode.setAttribute==='function'){
        const g=holdingGaugeAttrs(r.pnlPct);
        gNode.setAttribute('x',g.x.toFixed(2));
        gNode.setAttribute('width',g.w.toFixed(2));
        gNode.classList?.toggle('is-pos',g.cls==='is-pos');
        gNode.classList?.toggle('is-neg',g.cls==='is-neg');
        gNode.classList?.toggle('is-flat',g.cls==='is-flat');
      }
    }
    return;
  }
  if(force||!host.contains(document.activeElement))host.outerHTML=deskWidget('positions',terminalHoldingsWidget());
}
function patchLiveDock(){
  if(!root)return;
  patchHoldingsWidget();
  const instantP=el('[data-instant-price]',root),instantC=el('[data-instant-chg]',root);
  if(instantP){
    const isCrypto=terminalView==='crypto',q=isCrypto?cryptoQuoteFor(cryptoSelectedPair):(marketData?.quote||watchPrice(selectedInstrument?.id));
    if(q){
      instantP.textContent=isCrypto?cryptoPriceText(q.price):decimal(q.price);
      const chg=isCrypto?q.change24hPct:q.changePercent;
      if(instantC&&chg!=null){
        instantC.textContent=(chg>0?'+':'')+terminalPercent(chg)+'%';
        instantC.classList.toggle('positive',chg>0);instantC.classList.toggle('negative',chg<0);
      }
    }
  }
}
const watchPrices=new Map();
let cryptoQuotes=[],cryptoSelectedPair='BTC-USD',cryptoChartData=null,cryptoResolution='5m',cryptoSpotWallet=null,cryptoLoading=false,cryptoSpotSide='buy',cryptoSequence=0;
let cryptoBotState=null,cryptoBotBacktest=null,cryptoBotBusy=false,lastCryptoBotSync=0;
let cryptoBotForm={strategy:'alpha_ensemble',pair:'AUTO',interval:'1h',initialCash:25000,riskBps:75,maxExposurePct:40,maxDrawdownPct:12,maxPositions:2};
const CRYPTO_BOT_PRESETS_UI=Object.freeze([
  Object.freeze({
    id:'alpha_ensemble',
    name:'Smart Auto-Pilot',
    badge:'Best All-Around',
    metricA:'All Markets',
    metricB:'Auto Risk',
    plainSummary:'Adapts automatically to every market — trades breakouts in trends, buys dips in quiet markets, and stays in cash during crashes.',
    lineage:'4-regime quant allocator: ADX + Kaufman ER + BB/KC Squeeze + 4× HTF + VWAP/OBV + BTC Shield + Perp Funding/L2 OBI',
    summary:'Dynamically classifies live markets into Squeeze, Trend, Range, or Risk-Off Cash, scaling via volatility targeting and 3-tier Chandelier exits.',
    rules:['Switches automatically between Trend, Squeeze, Range, and Safe Cash','Checks Bitcoin market health, order book balance & futures funding','Takes profits in 3 steps and trails winners with a protective stop','Slows down automatically if drawdown rises or a trade stalls'],
  }),
  Object.freeze({
    id:'confirmed_leader',
    name:'Breakout Hunter',
    badge:'Steady Breakout',
    metricA:'+50.4% Study',
    metricB:'Low Drop',
    plainSummary:'Waits for a coin to break cleanly above recent highs for 2 candles in a row, skipping choppy fakeouts.',
    lineage:'Nortivo 2017–2026 study #1 upgraded with ADX/ER chop filter, 4× HTF alignment & Chandelier runner',
    summary:'2-bar confirmed breakout above 20-bar high only when Kaufman ER, Wilder ADX, VWAP, and 4× HTF confirm clean directional flow.',
    rules:['Buys only after 2 confirmed closes above the 20-bar high','Blocks choppy sideways noise using trend-strength filters (ADX & ER)','Locks partial profit early, moves stop to break-even, trails the rest','Auto-exits stalled trades after 20 bars to protect capital'],
  }),
  Object.freeze({
    id:'squeeze_breakout',
    name:'Coil & Surge',
    badge:'Explosive Moves',
    metricA:'Tight Coil',
    metricB:'High Reward',
    plainSummary:'Spots coins coiling tightly in quiet markets and buys the moment price breaks upward with strong buyer volume.',
    lineage:'Institutional compression-expansion engine: Bollinger inside Keltner squeeze release + VWAP breach + OBV accumulation',
    summary:'Waits patiently for Bollinger Bands to compress inside Keltner Channels, then strikes the release expansion above VWAP with volume & OBV.',
    rules:['Detects volatility compression (Bollinger Bands inside Keltner Channel)','Enters on upward expansion above average traded price (VWAP)','Requires strong buyer volume flow (OBV rising & DI+ > DI−)','Scales out in 3 profit steps with a trailing stop on the runner'],
  }),
  Object.freeze({
    id:'volume_momentum',
    name:'Trend Rider',
    badge:'Top Climbers',
    metricA:'Strong Trends',
    metricB:'BTC Shield',
    plainSummary:'Finds the fastest-climbing coins across the market and rides upward momentum while pausing if Bitcoin weakens.',
    lineage:'Mint Cup #1 archetype (trending-list-follower) upgraded with Vol-Normalized CNMS, OBV accumulation & BTC Shield',
    summary:'Rotates into the highest risk-adjusted momentum leaders (CNMS) with EMA 9 > 21 > 50 + VWAP + OBV confirmation and Chandelier trailing.',
    rules:['Ranks all top coins by momentum strength (CNMS) and picks the leaders','Requires clean aligned upward trend (EMA 9 > 21 > 50 + higher timeframe)','Bitcoin Macro Shield pauses altcoin entries during broad selloffs','Locks profits in 3 stages and lets the final 25% ride the trend'],
  }),
  Object.freeze({
    id:'turbo_scalper',
    name:'Quick Spike Scalper',
    badge:'Fast Surges',
    metricA:'Fast Entries',
    metricB:'4/Day Limit',
    plainSummary:'Catches sudden heavy buying spikes for quick profits, with strict daily trade limits and automatic fee protection.',
    lineage:'Mint Cup 02 Champion Turbo Tuk-Tuk upgraded with VWAP alignment, DI+ flow check, friction floor & 12-bar time-stop',
    summary:'Strikes sharp ≥1.9× volume surges with strong bullish candle closes above VWAP, locking rapid 3-tier profits with tight Chandelier trail.',
    rules:['Enters on ≥1.9× volume bursts with strong bullish closes above VWAP','Skips tiny moves where exchange fees would eat the reward','Strict discipline: max 4 trades/day, 4-bar cooldown, 12-bar exit cap','Takes 45% profit fast at 1.4R and trails the remaining runner'],
  }),
  Object.freeze({
    id:'range_rebound',
    name:'Safe Dip Buyer',
    badge:'Calm Markets',
    metricA:'Dip Bounce',
    metricB:'Crash Guard',
    plainSummary:'Buys sharp dips only in calm, sideways markets after buyers step back in — never tries to catch crashing coins.',
    lineage:'Disciplined flat-regime mean reversion: ADX < 22 + Kaufman ER < 0.28 + VWAP/BB lower-band bullish reclaim',
    summary:'Never catches falling knives: buys oversold lower-band sweeps strictly inside verified flat regimes after bullish recovery, targeting VWAP & upper band.',
    rules:['Trades strictly inside verified sideways markets (ADX < 22, low trend)','Waits for a dip to the lower band plus a green recovery candle','Takes 50% profit at the average price (VWAP) and secures break-even','Exits immediately if the sideways range breaks downward'],
  }),
]);
function cryptoBotPresetFor(id){return (cryptoBotState?.presets||CRYPTO_BOT_PRESETS_UI).find(p=>p.id===id)||CRYPTO_BOT_PRESETS_UI[0];}
function cryptoBotRunning(){return cryptoBotState?.status==='running';}
let directCryptoWs=null,directCryptoWsKey='',directCryptoWsRetry=null,directCryptoWsFail=0,directCryptoWsLive=false,lastDirectRowPatch=0;
const cryptoChartCache=new Map();
const CHART_WARM_TTL=300000;
const SESSION_CHART_CACHE_KEY='nortivo.terminal.chartCache.v1';
const SESSION_LAST_INST_KEY='nortivo.terminal.lastInstrument.v1';
const SESSION_CHART_TTL=600000;
function readLastInstrument(){
  try{
    const raw=JSON.parse(sessionStorage.getItem(SESSION_LAST_INST_KEY)||'null');
    if(raw&&typeof raw.id==='string'&&/^(XNAS|XNYS|ARCX|BATS):[A-Z][A-Z0-9.-]*:USD$/.test(raw.id)&&typeof raw.symbol==='string')return raw;
  }catch{}
  return null;
}
function saveLastInstrument(inst){
  if(!inst?.id||!/^(XNAS|XNYS|ARCX|BATS):[A-Z][A-Z0-9.-]*:USD$/.test(inst.id))return;
  try{sessionStorage.setItem(SESSION_LAST_INST_KEY,JSON.stringify({id:inst.id,symbol:inst.symbol,name:inst.name||inst.symbol,venue:inst.venue||inst.id.split(':')[0],currency:inst.currency||'USD'}));}catch{}
}
let stockPrewarmKey='',cryptoPrewarmKey='',stockTfWarmKey='',cryptoTfWarmKey='',watchlistTab='stocks';
let warmupTimer=null,warmupToken=0;
function stopChartWarmup(){warmupToken++;if(warmupTimer){clearTimeout(warmupTimer);warmupTimer=null;}}
function readSessionChartCache(key){
  try{
    const raw=sessionStorage.getItem(SESSION_CHART_CACHE_KEY);
    if(!raw)return null;
    const map=JSON.parse(raw);
    const hit=map?.[key];
    if(!hit||!Array.isArray(hit.bars)||!hit.bars.length||Date.now()-hit.receivedAt>SESSION_CHART_TTL)return null;
    return hit;
  }catch{return null;}
}
function writeSessionChartCache(key,payload){
  if(!payload?.bars?.length)return;
  try{
    let map={};
    try{map=JSON.parse(sessionStorage.getItem(SESSION_CHART_CACHE_KEY)||'{}')||{};}catch{map={};}
    const now=Date.now();
    for(const k of Object.keys(map)){if(!map[k]||now-map[k].receivedAt>SESSION_CHART_TTL)delete map[k];}
    map[key]={bars:payload.bars.slice(-220),quote:payload.quote||null,source:payload.source||'',venue:payload.venue||'',pair:payload.pair||'',interval:payload.interval||'',receivedAt:now};
    const keys=Object.keys(map).sort((a,b)=>(map[b].receivedAt||0)-(map[a].receivedAt||0));
    while(keys.length>10){delete map[keys.pop()];}
    sessionStorage.setItem(SESSION_CHART_CACHE_KEY,JSON.stringify(map));
  }catch{}
}
function clearSessionChartCache(){try{sessionStorage.removeItem(SESSION_CHART_CACHE_KEY);sessionStorage.removeItem(SESSION_LAST_INST_KEY);}catch{}}
let directCryptoCspBlocked=false;
if(typeof document!=='undefined'&&typeof document.addEventListener==='function'){
  document.addEventListener('securitypolicyviolation',e=>{
    if(String(e.effectiveDirective||e.violatedDirective||'').includes('connect-src'))directCryptoCspBlocked=true;
  });
}
function canDirectFetchCrypto(){
  return !directCryptoCspBlocked&&typeof window!=='undefined'&&window.__NORTIVO_ALLOW_DIRECT_CRYPTO__===true&&typeof AbortSignal?.timeout==='function';
}
let reminders=[],reminderTimer=null;
let surface='workspace',accountTab='account';
let authDraft={email:'',name:''},sessionExpired=false,sessionVersion=0,intentTouched=Boolean(new URLSearchParams(location.search).has('tier')||new URLSearchParams(location.search).has('interval')||storedIntent().tier);
const chartViews=new Map(),chartIndicators={ema9:false,ema20:false,vwap:false,theta:true,bb:false,vpvr:false,rsi:false,macd:false,levels:false};
let chartViewKey=null;
let marketSequence=0,newsSequence=0,marketPending=null,newsPending=null,terminalRenderQueued=false;
let marketLoading=false;
const marketReadCache=new Map(),stockPrefetchInFlight=new Map(),MARKET_READ_TTL=25000;
const terminalSelections={provider:null,sample:null};
const deliveredReminders=new Set();
const L=(en,nb)=>locale==='nb'?nb:en;
function syncPageLocale(){document.documentElement.lang=locale;const skip=document.querySelector('a.skip');if(skip)skip.textContent=L('Skip to workspace','Hopp til arbeidsområdet');}
const path=name=>`/${locale}/${name}/`;
const companyPath=name=>name?`${siteOrigin(name==='support'?'invest':'company')}/${locale}/${name}/`:`${siteOrigin('company')}/`;
function storedIntent(){try{return JSON.parse(sessionStorage.getItem('nortivo.product.intent')||'null')||{};}catch{return {};}}
function persistIntent(){intentTouched=true;intent=readIntent(new URLSearchParams(intent),locale);try{sessionStorage.setItem('nortivo.product.intent',JSON.stringify(intent));}catch{}return intent;}
function productHref(name,changes={}){return intentPath(name,{...intent,...changes,locale});}
function retainAuthDraft(){const form=el('#product-auth-form',dialog?.open?dialog:root);if(!form)return;const data=Object.fromEntries(new FormData(form));authDraft={...authDraft,...Object.fromEntries(Object.entries(safeAuthDraft(data)).filter(([key])=>key in data))};}
const EXTERNAL_BROKERS_UI=[
  {id:'Any Broker (Auto-Detect)',name:'Any Broker — Smart Universal CSV / Excel',region:'Worldwide (Auto-Maps Any Statement)',hintEn:'Upload ANY holdings or trade CSV/Excel export from any bank or stock broker worldwide (10 languages auto-mapped)',hintNb:'Last opp HVILKEN SOM HELST beholdnings- eller transaksjonsfil (CSV/Excel) fra hvilken som helst bank eller megler — kolonnene gjenkjennes automatisk'},
  {id:'Revolut',name:'Revolut Invest (Stocks & ETFs)',region:'Global / EU / Norway / UK / US',hintEn:'Invest → More → Documents → Account statement (Excel/CSV, all dates)',hintNb:'Invest → Mer → Dokumenter → Kontoutskrift (Excel/CSV, alle datoer)'},
  {id:'Trading 212',name:'Trading 212',region:'Europe / Norway / UK',hintEn:'Menu → History → Export CSV (all dates)',hintNb:'Meny → Historikk → Eksporter CSV (alle datoer)'},
  {id:'Robinhood',name:'Robinhood (Stocks & Options)',region:'US',hintEn:'Account → Reports & Statements → Generate Activity CSV (all dates)',hintNb:'Account → Reports & Statements → Generer aktivitets-CSV (alle datoer)'},
  {id:'Nordnet',name:'Nordnet',region:'Norway / Nordics',hintEn:'My Pages → Transactions & Notes → Export CSV (all dates)',hintNb:'Mine sider → Transaksjoner og sluttsedler → Eksporter CSV (alle datoer)'},
  {id:'DNB / Kron / Nordea',name:'DNB / Kron / Nordea (Nordic)',region:'Norway / Nordics',hintEn:'Spare / Aksjer / Fond → Export portfolio holdings or transactions CSV/XLSX',hintNb:'Spare / Aksjer / Fond → Eksporter beholdning eller transaksjoner (CSV/XLSX)'},
  {id:'Avanza',name:'Avanza',region:'Sweden / Nordics',hintEn:'Min Ekonomi → Transaktioner → Exportera CSV',hintNb:'Min Ekonomi → Transaktioner → Eksporter CSV'},
  {id:'Fidelity',name:'Fidelity',region:'US',hintEn:'Accounts & Trade → Portfolio → Positions → Download CSV',hintNb:'Accounts & Trade → Portfolio → Positions → Last ned CSV'},
  {id:'Charles Schwab',name:'Charles Schwab',region:'US',hintEn:'Accounts → Positions → Export CSV',hintNb:'Accounts → Positions → Eksporter CSV'},
  {id:'Webull',name:'Webull',region:'US / Global',hintEn:'Orders / Positions → Export CSV',hintNb:'Ordrer / Posisjoner → Eksporter CSV'},
  {id:'Vanguard',name:'Vanguard',region:'US / UK',hintEn:'My Accounts → Balances & Holdings → Download CSV',hintNb:'My Accounts → Balances & Holdings → Last ned CSV'},
  {id:'E*TRADE',name:'E*TRADE',region:'US',hintEn:'Portfolios → Download CSV',hintNb:'Porteføljer → Last ned CSV'},
  {id:'Merrill Edge',name:'Merrill Edge',region:'US',hintEn:'Accounts → Holdings → Export to CSV / Excel',hintNb:'Accounts → Holdings → Eksporter til CSV / Excel'},
  {id:'SoFi Invest',name:'SoFi Invest',region:'US',hintEn:'Invest → Account → Statements / Activity → Export CSV',hintNb:'Invest → Konto → Aktivitet → Eksporter CSV'},
  {id:'M1 Finance',name:'M1 Finance',region:'US',hintEn:'Invest → Holdings → Export CSV',hintNb:'Invest → Holdings → Eksporter CSV'},
  {id:'Wealthsimple',name:'Wealthsimple',region:'Canada',hintEn:'Activity → Export CSV (trade history)',hintNb:'Activity → Eksporter CSV (handelshistorikk)'},
  {id:'Questrade CSV',name:'Questrade (CSV)',region:'Canada / US',hintEn:'Reports → Account Activity or Positions → Export CSV/XLSX',hintNb:'Reports → Posisjoner eller aktivitet → Eksporter CSV/XLSX'},
  {id:'CommSec',name:'CommSec',region:'Australia (ASX)',hintEn:'Portfolio → Holdings → Download CSV',hintNb:'Portfolio → Holdings → Last ned CSV'},
  {id:'Stake',name:'Stake (AU / NZ / US)',region:'Australia / NZ / US',hintEn:'Reports → Trade Activity / Portfolio CSV',hintNb:'Reports → Handelsaktivitet / Portefølje CSV'},
  {id:'Interactive Brokers CSV',name:'Interactive Brokers (CSV)',region:'Global / Oslo Børs',hintEn:'Performance & Reports → Statements → Open Positions CSV',hintNb:'Performance & Reports → Statements → Open Positions CSV'},
  {id:'Saxo Bank',name:'Saxo Bank',region:'Europe / Nordics / Global',hintEn:'Portfolio → Positions → Export to Excel / CSV',hintNb:'Portefølje → Posisjoner → Eksporter til Excel / CSV'},
  {id:'eToro',name:'eToro',region:'Global / Europe',hintEn:'Portfolio → History → Account Statement → Export Excel/CSV',hintNb:'Portefølje → Historikk → Kontoutskrift → Eksporter Excel/CSV'},
  {id:'DEGIRO',name:'DEGIRO',region:'Europe',hintEn:'Portfolio → Export → CSV',hintNb:'Portefølje → Eksporter → CSV'},
  {id:'Trade Republic',name:'Trade Republic',region:'Europe',hintEn:'Profile → Account Statements → Transaction Export (CSV)',hintNb:'Profil → Kontoutskrifter → Transaksjonseksport (CSV)'},
  {id:'Scalable Capital',name:'Scalable Capital',region:'Europe',hintEn:'Transactions → Export CSV (all dates)',hintNb:'Transaksjoner → Eksporter CSV (alle datoer)'},
  {id:'XTB',name:'XTB',region:'Europe',hintEn:'Account History → Cash Operations → Export (CSV/XLSX)',hintNb:'Kontohistorikk → Cash Operations → Eksporter (CSV/XLSX)'},
  {id:'Lightyear',name:'Lightyear',region:'Europe / UK',hintEn:'Account → Statements → Download CSV (all dates)',hintNb:'Konto → Kontoutskrifter → Last ned CSV (alle datoer)'},
  {id:'Freetrade',name:'Freetrade',region:'United Kingdom',hintEn:'Activity → Export Activity CSV',hintNb:'Activity → Eksporter aktivitets-CSV'},
  {id:'Hargreaves Lansdown',name:'Hargreaves Lansdown',region:'United Kingdom (ISA / SIPP)',hintEn:'Portfolio → Holdings → Export to CSV / Excel',hintNb:'Portfolio → Holdings → Eksporter til CSV / Excel'},
  {id:'AJ Bell',name:'AJ Bell',region:'United Kingdom (ISA / SIPP)',hintEn:'Portfolio → Export Holdings CSV',hintNb:'Portfolio → Eksporter beholdning CSV'},
  {id:'Swissquote',name:'Swissquote',region:'Switzerland / Europe',hintEn:'Portfolio → Transactions → Export CSV',hintNb:'Portefølje → Transaksjoner → Eksporter CSV'},
  {id:'Flatex / Finanzen.net',name:'Flatex / Finanzen.net ZERO',region:'Germany / Austria',hintEn:'Depot → Umsätze / Bestand → CSV Export',hintNb:'Depot → Beholdning / Transaksjoner → CSV-eksport'},
  {id:'BoursoBank / Fortuneo',name:'BoursoBank / Fortuneo (PEA / CTO)',region:'France / Europe',hintEn:'Bourse → Portefeuille → Export CSV',hintNb:'Bourse → Portefølje → Eksporter CSV'},
  {id:'Coinbase CSV',name:'Coinbase (CSV)',region:'Global / US',hintEn:'Taxes & Reports → Statements → Transaction History CSV',hintNb:'Taxes & Reports → Statements → Transaksjonshistorikk CSV'},
  {id:'Kraken CSV',name:'Kraken (CSV)',region:'Global / US',hintEn:'History → Export → Trades CSV',hintNb:'Historikk → Eksporter → Trades CSV'},
  {id:'Binance CSV',name:'Binance (CSV)',region:'Global / US',hintEn:'Orders → Spot Order → Trade History → Export CSV',hintNb:'Ordrer → Spot → Handelshistorikk → Eksporter CSV'},
];
const POPULAR_BROKER_ROUTES=[
  {id:'robinhood_stocks',name:'Robinhood Stocks',badge:'RH',cat:'stocks',featured:true,usSupported:true,region:'US Stocks, ETFs & Options',via:'SnapTrade Live Buy/Sell · Plaid · Activity CSV · RH Crypto API',api:'snaptrade',apiLabel:'SnapTrade Live',altApi:'robinhood_crypto',altLabel:'Crypto API',csv:'Robinhood',tags:'robinhood stocks options etf'},
  {id:'revolut_stocks',name:'Revolut Invest',badge:'REV',cat:'stocks',featured:true,usSupported:true,region:'Europe / Norway / UK / US Stocks & ETFs',via:'Powens EU Open Finance · Instant Excel/CSV · Revolut X Crypto',api:'powens',apiLabel:'Powens EU Sync',altApi:'revolut_x',altLabel:'Revolut X',csv:'Revolut',tags:'revolut invest stocks etf app trading'},
  {id:'fidelity',name:'Fidelity',badge:'FID',cat:'stocks',featured:true,usSupported:true,region:'US Retail, IRA & 401k',via:'SnapTrade · Plaid Live · Positions CSV',api:'snaptrade',apiLabel:'SnapTrade Live',altApi:'plaid',altLabel:'Plaid Sync',csv:'Fidelity',tags:'fidelity investments ira 401k us stocks'},
  {id:'vanguard',name:'Vanguard',badge:'VGD',cat:'stocks',usSupported:true,region:'US / UK Index Funds & ETFs',via:'Plaid Live · SnapTrade · Holdings CSV',api:'plaid',apiLabel:'Plaid Live Sync',altApi:'snaptrade',altLabel:'SnapTrade',csv:'Vanguard',tags:'vanguard index etf voo vti'},
  {id:'nordnet',name:'Nordnet',badge:'NN',cat:'nordic',featured:true,usSupported:false,region:'Norway · Sweden · Denmark · Finland',via:'Instant CSV / Excel (NO/SE/DK/EN · Oslo Børs & US)',csv:'Nordnet',tags:'nordnet norge oslo bors nordic ask ikz stocks'},
  {id:'dnb_nordea',name:'DNB / Kron / Nordea / SpareBank 1',badge:'DNB',cat:'nordic',usSupported:false,region:'Norway & Nordics',via:'Instant Nordic Portfolio CSV / Excel',csv:'DNB / Kron / Nordea',tags:'dnb kron nordea sparebank sbanken norge fond aksjer stocks'},
  {id:'avanza',name:'Avanza',badge:'AVZ',cat:'nordic',usSupported:false,region:'Sweden / Nordics (ISK / KF)',via:'Instant CSV Sync',csv:'Avanza',tags:'avanza sweden isk stocks'},
  {id:'degiro',name:'DEGIRO',badge:'DEG',cat:'stocks',usSupported:false,region:'Europe (18 Countries)',via:'SnapTrade · Powens EU · CSV Sync',api:'snaptrade',apiLabel:'SnapTrade',altApi:'powens',altLabel:'Powens EU',csv:'DEGIRO',tags:'degiro europe stocks etf'},
  {id:'trade_republic',name:'Trade Republic',badge:'TR',cat:'stocks',usSupported:false,region:'Germany / Europe',via:'Powens EU Open Finance · Instant CSV',api:'powens',apiLabel:'Powens EU Sync',csv:'Trade Republic',tags:'trade republic germany europe stocks'},
  {id:'scalable',name:'Scalable Capital',badge:'SCL',cat:'stocks',usSupported:false,region:'Germany / Europe',via:'Powens EU · Instant CSV Sync',api:'powens',apiLabel:'Powens EU',csv:'Scalable Capital',tags:'scalable capital germany stocks'},
  {id:'xtb',name:'XTB',badge:'XTB',cat:'stocks',usSupported:false,region:'Europe / Global (0% Stocks & ETFs)',via:'Instant CSV / XLSX Sync',csv:'XTB',tags:'xtb xstation europe stocks'},
  {id:'lightyear',name:'Lightyear',badge:'LY',cat:'stocks',usSupported:false,region:'Europe / UK (US & EU Stocks)',via:'Instant CSV Sync',csv:'Lightyear',tags:'lightyear europe uk stocks'},
  {id:'freetrade',name:'Freetrade',badge:'FT',cat:'stocks',usSupported:false,region:'United Kingdom (GIA / ISA)',via:'Plaid UK · Instant CSV',api:'plaid',apiLabel:'Plaid UK',csv:'Freetrade',tags:'freetrade uk isa stocks'},
  {id:'hl_uk',name:'Hargreaves Lansdown',badge:'HL',cat:'stocks',usSupported:false,region:'United Kingdom (ISA / SIPP)',via:'Plaid UK · Instant CSV / Excel',api:'plaid',apiLabel:'Plaid UK',csv:'Hargreaves Lansdown',tags:'hargreaves lansdown uk isa sipp stocks'},
  {id:'ajbell',name:'AJ Bell',badge:'AJB',cat:'stocks',usSupported:false,region:'United Kingdom (ISA / SIPP)',via:'Plaid UK · Instant CSV',api:'plaid',apiLabel:'Plaid UK',csv:'AJ Bell',tags:'aj bell uk isa sipp stocks'},
  {id:'swissquote',name:'Swissquote',badge:'SQ',cat:'stocks',usSupported:false,region:'Switzerland / Europe',via:'Powens EU · Instant CSV',api:'powens',apiLabel:'Powens EU',csv:'Swissquote',tags:'swissquote switzerland europe stocks'},
  {id:'flatex',name:'Flatex / Finanzen.net ZERO',badge:'FLT',cat:'stocks',usSupported:false,region:'Germany / Austria',via:'Powens EU · Instant CSV',api:'powens',apiLabel:'Powens EU',csv:'Flatex / Finanzen.net',tags:'flatex finanzen.net zero germany austria stocks'},
  {id:'boursobank',name:'BoursoBank / Fortuneo / Fineco',badge:'BRS',cat:'stocks',usSupported:false,region:'France / Italy / Europe (PEA / CTO)',via:'Powens EU Open Finance · CSV',api:'powens',apiLabel:'Powens EU Sync',csv:'BoursoBank / Fortuneo',tags:'boursorama boursobank fortuneo fineco france italy pea stocks'},
  {id:'merrill',name:'Merrill Edge (Bank of America)',badge:'MER',cat:'stocks',usSupported:true,region:'US Brokerage & Banking',via:'Plaid Live · Holdings CSV',api:'plaid',apiLabel:'Plaid Live Sync',csv:'Merrill Edge',tags:'merrill lynch edge bofa bank of america stocks'},
  {id:'chase',name:'J.P. Morgan / Chase Invest',badge:'JPM',cat:'stocks',usSupported:true,region:'US Self-Directed Investing',via:'Plaid Investments Live Sync',api:'plaid',apiLabel:'Plaid Live Sync',tags:'chase jp morgan jpmorgan stocks'},
  {id:'sofi',name:'SoFi Invest',badge:'SOFI',cat:'stocks',usSupported:true,region:'US Stocks & ETFs',via:'Plaid Live · Activity CSV',api:'plaid',apiLabel:'Plaid Live Sync',csv:'SoFi Invest',tags:'sofi invest stocks'},
  {id:'m1',name:'M1 Finance',badge:'M1',cat:'stocks',usSupported:true,region:'US Pies & ETFs',via:'Plaid Live · Holdings CSV',api:'plaid',apiLabel:'Plaid Live Sync',csv:'M1 Finance',tags:'m1 finance pies stocks'},
  {id:'ally',name:'Ally Invest',badge:'ALLY',cat:'stocks',usSupported:true,region:'US Stocks & Options',via:'Plaid Investments Live Sync',api:'plaid',apiLabel:'Plaid Live Sync',tags:'ally invest stocks'},
  {id:'betterment',name:'Betterment & Wealthfront',badge:'BTR',cat:'stocks',usSupported:true,region:'US Automated ETF Portfolios',via:'Plaid Investments Live Sync',api:'plaid',apiLabel:'Plaid Live Sync',tags:'betterment wealthfront robo stocks'},
  {id:'moomoo',name:'Moomoo (Futu)',badge:'MOO',cat:'stocks',usSupported:true,region:'US / Singapore / AU / HK Stocks',via:'SnapTrade Bridge',api:'snaptrade',apiLabel:'SnapTrade Live',tags:'moomoo futu stocks'},
  {id:'wellsfargo',name:'Wells Fargo / Edward Jones / Raymond James',badge:'WFA',cat:'stocks',usSupported:true,region:'US Wealth & Brokerage',via:'Plaid Investments Live Sync',api:'plaid',apiLabel:'Plaid Live Sync',tags:'wells fargo edward jones raymond james ubs stocks'},
  {id:'wealthsimple',name:'Wealthsimple',badge:'WS',cat:'stocks',usSupported:false,region:'Canada (Stocks, ETFs & Crypto)',via:'SnapTrade · Activity CSV',api:'snaptrade',apiLabel:'SnapTrade Live',csv:'Wealthsimple',tags:'wealthsimple canada tfsa rrsp stocks'},
  {id:'commsec',name:'CommSec (Commonwealth Bank)',badge:'CMS',cat:'stocks',usSupported:false,region:'Australia (ASX Stocks)',via:'Instant CSV Sync',csv:'CommSec',tags:'commsec australia asx stocks'},
  {id:'stake',name:'Stake (Wall St & ASX)',badge:'STK',cat:'stocks',usSupported:false,region:'Australia / New Zealand / US',via:'Instant CSV Sync',csv:'Stake',tags:'stake australia nz us stocks'},
  {id:'pareto',name:'Pareto Securities',badge:'PAR',cat:'nordic',usSupported:false,region:'Norway / Sweden / Nordics',via:'Salt Edge · Nortivo Bridge · Universal CSV',api:'saltedge',apiLabel:'Salt Edge',altApi:'nortivo_bridge',altLabel:'Nortivo Bridge',csv:'Any Broker (Auto-Detect)',tags:'pareto securities norge oslo bors stocks'},
  {id:'nordic_banks',name:'Danske Bank / SEB / Swedbank / Handelsbanken',badge:'SEB',cat:'nordic',usSupported:false,region:'Norway / Sweden / Denmark / Finland',via:'Salt Edge Open Finance · Universal CSV',api:'saltedge',apiLabel:'Salt Edge Sync',csv:'Any Broker (Auto-Detect)',tags:'danske bank seb swedbank handelsbanken nordic stocks'},
  {id:'german_banks',name:'ING / Comdirect / Consorsbank / DKB',badge:'ING',cat:'stocks',usSupported:false,region:'Germany / Austria / Europe',via:'Salt Edge · Powens EU · Universal CSV',api:'saltedge',apiLabel:'Salt Edge Sync',altApi:'powens',altLabel:'Powens EU',csv:'Any Broker (Auto-Detect)',tags:'ing diba comdirect consorsbank dkb germany stocks'},
  {id:'swiss_private',name:'UBS / Julius Baer / Pictet / Lombard Odier',badge:'UBS',cat:'stocks',usSupported:false,region:'Switzerland & European Private Banking',via:'Flanks Private Wealth API (400+ Banks)',api:'flanks',apiLabel:'Flanks Wealth',csv:'Any Broker (Auto-Detect)',tags:'ubs julius baer pictet lombard odier switzerland private bank stocks'},
  {id:'spain_brokers',name:'Santander / BBVA / MyInvestor / Renta 4',badge:'SAN',cat:'stocks',usSupported:false,region:'Spain / Europe / LatAm',via:'Flanks Wealth · Powens EU · Universal CSV',api:'flanks',apiLabel:'Flanks Wealth',altApi:'powens',altLabel:'Powens EU',csv:'Any Broker (Auto-Detect)',tags:'santander bbva myinvestor renta 4 spain stocks'},
  {id:'italy_brokers',name:'Directa / Mediolanum / Intesa Sanpaolo',badge:'DIR',cat:'stocks',usSupported:false,region:'Italy / Europe',via:'Flanks Wealth · Powens EU · Universal CSV',api:'flanks',apiLabel:'Flanks Wealth',csv:'Any Broker (Auto-Detect)',tags:'directa mediolanum intesa sanpaolo fineco italy stocks'},
  {id:'france_brokers',name:'BNP Paribas / Société Générale / Bourse Direct',badge:'BNP',cat:'stocks',usSupported:false,region:'France / Europe (PEA / CTO)',via:'Powens EU · Flanks Wealth · Universal CSV',api:'powens',apiLabel:'Powens EU',altApi:'flanks',altLabel:'Flanks',csv:'Any Broker (Auto-Detect)',tags:'bnp paribas societe generale bourse direct france pea stocks'},
  {id:'investengine',name:'InvestEngine / IG Share Dealing (UK)',badge:'IE',cat:'stocks',usSupported:false,region:'United Kingdom (ISA / GIA / SIPP)',via:'IG Direct API · Plaid UK · Universal CSV',api:'ig',apiLabel:'IG API',altApi:'plaid',altLabel:'Plaid UK',csv:'Any Broker (Auto-Detect)',tags:'investengine uk isa etf stocks'},
  {id:'central_eu',name:'mBank / BUX / Degiro NL',badge:'BUX',cat:'stocks',usSupported:false,region:'Poland / Netherlands / Central Europe',via:'Powens EU · Salt Edge · Universal CSV',api:'powens',apiLabel:'Powens EU',csv:'Any Broker (Auto-Detect)',tags:'mbank bux poland netherlands europe stocks'},
  {id:'thinkorswim',name:'thinkorswim (Charles Schwab)',badge:'TOS',cat:'stocks',usSupported:true,region:'US Active Stocks, Options & Futures',via:'Charles Schwab Direct API · Nortivo Bridge',api:'charles_schwab',apiLabel:'Schwab Direct API',altApi:'nortivo_bridge',altLabel:'Nortivo Bridge',csv:'Charles Schwab',tags:'thinkorswim tos td ameritrade schwab stocks options'},
  {id:'cashapp',name:'Cash App Investing',badge:'CSH',cat:'stocks',usSupported:true,region:'US Fractional Stocks & Bitcoin',via:'Plaid Live · Yodlee · Universal CSV',api:'plaid',apiLabel:'Plaid Live',altApi:'yodlee',altLabel:'Yodlee',csv:'Any Broker (Auto-Detect)',tags:'cash app cashapp block square stocks'},
  {id:'firstrade',name:'Firstrade / Stash / Acorns / Ellevest',badge:'FST',cat:'stocks',usSupported:true,region:'US Retail Stocks & ETFs',via:'Plaid · Yodlee (17,000+) · Universal CSV',api:'plaid',apiLabel:'Plaid Live',altApi:'yodlee',altLabel:'Yodlee',csv:'Any Broker (Auto-Detect)',tags:'firstrade stash acorns ellevest us stocks'},
  {id:'td_rbc_ca',name:'TD Direct Investing / RBC Direct Investing',badge:'TD',cat:'stocks',usSupported:false,region:'Canada (TFSA / RRSP / Margin)',via:'Wealthica (100+ CA) · Yodlee · Universal CSV',api:'wealthica',apiLabel:'Wealthica Sync',altApi:'yodlee',altLabel:'Yodlee',csv:'Any Broker (Auto-Detect)',tags:'td direct rbc direct canada stocks tfsa rrsp'},
  {id:'bmo_scotia_ca',name:'BMO InvestorLine / Scotia iTRADE / CIBC / NBDB',badge:'BMO',cat:'stocks',usSupported:false,region:'Canada Major Bank Brokerages',via:'Wealthica · Yodlee · Universal CSV',api:'wealthica',apiLabel:'Wealthica Sync',altApi:'yodlee',altLabel:'Yodlee',csv:'Any Broker (Auto-Detect)',tags:'bmo investorline scotia itrade cibc national bank desjardins canada stocks'},
  {id:'au_nz_stocks',name:'Selfwealth / CMC Invest / Sharesies / Hatch',badge:'SW',cat:'stocks',usSupported:false,region:'Australia & New Zealand (ASX / NZX / US)',via:'Yodlee Global · Universal CSV',api:'yodlee',apiLabel:'Yodlee Sync',csv:'Any Broker (Auto-Detect)',tags:'selfwealth cmc invest pearler sharesies hatch australia nz stocks'},
  {id:'tiger_brokers',name:'Tiger Brokers (US · SG · AU · HK · NZ)',badge:'TGR',cat:'stocks',usSupported:false,region:'Singapore / Australia / NZ / HK / US Stocks',via:'SnapTrade · Nortivo Bridge · Universal CSV',api:'snaptrade',apiLabel:'SnapTrade',altApi:'nortivo_bridge',altLabel:'Nortivo Bridge',csv:'Any Broker (Auto-Detect)',tags:'tiger brokers trade up singapore australia hk stocks'},
  {id:'japan_stocks',name:'Rakuten Securities / SBI Securities',badge:'JP',cat:'stocks',usSupported:false,region:'Japan (TSE & US Stocks)',via:'Nortivo Bridge · Universal Smart CSV',api:'nortivo_bridge',apiLabel:'Nortivo Bridge',csv:'Any Broker (Auto-Detect)',tags:'rakuten sbi securities japan tokyo tse stocks'},
  {id:'latam_stocks',name:'XP Investimentos / BTG Pactual / GBM+ / NuInvest',badge:'XP',cat:'stocks',usSupported:false,region:'Brazil / Mexico / Latin America',via:'Nortivo Bridge · Universal Smart CSV',api:'nortivo_bridge',apiLabel:'Nortivo Bridge',csv:'Any Broker (Auto-Detect)',tags:'xp investimentos btg pactual nuinvest gbm brazil mexico latam stocks'},
  {id:'any_broker_world',name:'Any Other Stock Broker in the World',badge:'ANY',cat:'stocks',usSupported:true,region:'Worldwide — Zero Dead Ends',via:'Nortivo Universal Broker Bridge API · 10-Language Smart CSV/Excel',api:'nortivo_bridge',apiLabel:'Nortivo Bridge API',csv:'Any Broker (Auto-Detect)',tags:'any custom local bank broker webhook api csv excel'},
  {id:'ninjatrader_apex',name:'NinjaTrader / Apex Trader Funding / Bulenox',badge:'NT',cat:'fx',usSupported:true,region:'US & Global CME Futures & Prop Firms',via:'Tradovate Direct API (Demo & Live)',api:'tradovate',apiLabel:'Connect Tradovate',tags:'ninjatrader apex bulenox take profit trader earn2trade futures prop'},
  {id:'mff_tradeify',name:'MyFundedFutures / Tradeify / TickTickTrader',badge:'MFF',cat:'fx',usSupported:true,region:'US & Global Prop Futures',via:'TopstepX / ProjectX Gateway API',api:'topstepx',apiLabel:'Connect ProjectX',tags:'myfundedfutures tradeify tickticktrader topstep projectx futures prop'},
  {id:'fundednext_pips',name:'FundedNext / Funding Pips / Blueberry / Gooey',badge:'FN',cat:'fx',usSupported:true,region:'Global Prop & Multi-Asset CFDs',via:'DXtrade Direct API · MetaApi MT4/MT5',api:'dxtrade',apiLabel:'DXtrade API',altApi:'metaapi',altLabel:'MT4 / MT5',tags:'fundednext funding pips blueberry gooey prop dxtrade'},
  {id:'ftmo',name:'FTMO (Prop Trading)',badge:'FTMO',cat:'fx',usSupported:true,region:'Global Prop Firm (MT4 / MT5)',via:'MetaTrader 4 & 5 Live Execution',api:'metaapi',apiLabel:'Connect MT4/MT5',tags:'ftmo prop firm funded trader mt5'},
  {id:'icmarkets',name:'IC Markets',badge:'ICM',cat:'fx',usSupported:false,region:'Global / AU / EU FX & CFDs',via:'MetaTrader 4 & 5 Live Execution',api:'metaapi',apiLabel:'Connect MT4/MT5',tags:'ic markets icmarkets raw spread forex cfd'},
  {id:'pepperstone',name:'Pepperstone',badge:'PEP',cat:'fx',usSupported:false,region:'Global / UK / EU / AU FX & CFDs',via:'MetaTrader 4 & 5 Live Execution',api:'metaapi',apiLabel:'Connect MT4/MT5',tags:'pepperstone forex cfd mt5'},
  {id:'exness',name:'Exness',badge:'EXN',cat:'fx',usSupported:false,region:'Global FX, Gold & Indices',via:'MetaTrader 4 & 5 Live Execution',api:'metaapi',apiLabel:'Connect MT4/MT5',tags:'exness forex gold xauusd mt5'},
  {id:'xm',name:'XM Global',badge:'XM',cat:'fx',usSupported:false,region:'Global / EU / APAC FX & CFDs',via:'MetaTrader 4 & 5 Live Execution',api:'metaapi',apiLabel:'Connect MT4/MT5',tags:'xm forex mt4 mt5'},
  {id:'eightcap',name:'Eightcap',badge:'8CP',cat:'fx',usSupported:false,region:'Global FX, Crypto & Prop CFDs',via:'MetaTrader 4 & 5 Live Execution',api:'metaapi',apiLabel:'Connect MT4/MT5',tags:'eightcap prop forex cfd'},
  {id:'fpmarkets',name:'FP Markets',badge:'FPM',cat:'fx',usSupported:false,region:'Australia / EU / Global',via:'MetaTrader 4 & 5 Live Execution',api:'metaapi',apiLabel:'Connect MT4/MT5',tags:'fp markets forex cfd'},
  {id:'avatrade',name:'AvaTrade',badge:'AVA',cat:'fx',usSupported:false,region:'EU / UK / AU / Global',via:'MetaTrader 4 & 5 Live Execution',api:'metaapi',apiLabel:'Connect MT4/MT5',tags:'avatrade forex cfd'},
  {id:'admirals',name:'Admirals (Admiral Markets)',badge:'ADM',cat:'fx',usSupported:false,region:'EU / UK / Global',via:'MetaTrader 4 & 5 Live Execution',api:'metaapi',apiLabel:'Connect MT4/MT5',tags:'admirals admiral markets'},
  {id:'fxpro',name:'FxPro / Tickmill / Vantage',badge:'FXP',cat:'fx',usSupported:false,region:'Global FX & Indices',via:'MetaTrader 4 & 5 Live Execution',api:'metaapi',apiLabel:'Connect MT4/MT5',tags:'fxpro tickmill vantage axi roboforex'},
  {id:'forex_com',name:'FOREX.com (StoneX)',badge:'FRX',cat:'fx',usSupported:true,region:'US / Canada / UK / Global FX',via:'MetaTrader 4 & 5 Live Execution',api:'metaapi',apiLabel:'Connect MT4/MT5',tags:'forex.com forexcom stonex us fx'},
  {id:'cmc_plus500',name:'Any Other MT4 / MT5 Broker (1,000+)',badge:'MT4',cat:'fx',usSupported:true,region:'Any Broker Supporting MT4 or MT5',via:'MetaApi Cloud Bridge',api:'metaapi',apiLabel:'Connect Any MT4/MT5',tags:'mt4 mt5 metatrader fundednext apex topstep'},
];
let brokerCategoryFilter='stocks',brokerSearchQuery='',brokerUsOnly=false;
function renderBrokerLogo(id,badge='BRK',size='md',cat='stocks'){
  if(typeof brokerLogoHtml==='function')return brokerLogoHtml(id,badge,size,cat);
  const sz=size==='sm'?'is-sm':size==='lg'?'is-lg':'is-md';
  return `<span class="pt-blogo pt-blogo-fallback ${sz}" aria-hidden="true">${esc(String(badge||'BRK').slice(0,4))}</span>`;
}
function brokerStackPreview(ids=['robinhood_stocks','trading212','charles_schwab','revolut_stocks','ibkr_web']){
  return `<span class="pt-broker-stack" aria-hidden="true">${ids.map(id=>renderBrokerLogo(id,id.slice(0,2).toUpperCase(),'sm','stocks')).join('')}</span>`;
}
const EXT_KNOWN_IDS={NVDA:'XNAS:NVDA:USD',AAPL:'XNAS:AAPL:USD',MSFT:'XNAS:MSFT:USD',GOOGL:'XNAS:GOOGL:USD',GOOG:'XNAS:GOOGL:USD',AMZN:'XNAS:AMZN:USD',META:'XNAS:META:USD',TSLA:'XNAS:TSLA:USD',AMD:'XNAS:AMD:USD',AVGO:'XNAS:AVGO:USD',PLTR:'XNAS:PLTR:USD',NFLX:'XNAS:NFLX:USD',SPY:'ARCX:SPY:USD',QQQ:'XNAS:QQQ:USD',VOO:'ARCX:VOO:USD',JPM:'XNYS:JPM:USD',LLY:'XNYS:LLY:USD'};
function normalizeExtPos(pos){
  const raw=String(pos?.s||pos?.symbol||'').trim().toUpperCase();
  const base=raw.replace(/\.[A-Z]+$/,'').replace(/[^A-Z0-9.-]/g,'');
  return {symbol:raw||String(pos?.i||pos?.n||'ASSET').slice(0,12),instrumentId:EXT_KNOWN_IDS[base]||EXT_KNOWN_IDS[raw]||null};
}
let externalBrokersCache=null,extBrokerSelected='Revolut';
function extBrokerStorageKey(){return `nortivo.terminal.externalBrokers.v1:${user()?.id||'guest'}`;}
function getExternalBrokers(){
  if(externalBrokersCache)return externalBrokersCache;
  try{
    const raw=localStorage.getItem(extBrokerStorageKey());
    const parsed=raw?JSON.parse(raw):[];
    externalBrokersCache=Array.isArray(parsed)?parsed:[];
  }catch{externalBrokersCache=[];}
  return externalBrokersCache;
}
function saveExternalBrokers(list){
  externalBrokersCache=Array.isArray(list)?list:[];
  try{localStorage.setItem(extBrokerStorageKey(),JSON.stringify(externalBrokersCache));}catch{}
  return externalBrokersCache;
}
function upsertExternalBroker(entry){
  const next=getExternalBrokers().filter(b=>b&&b.broker!==entry.broker);
  next.push(entry);
  return saveExternalBrokers(next);
}
function removeExternalBroker(brokerName){
  return saveExternalBrokers(getExternalBrokers().filter(b=>b&&b.broker!==brokerName));
}
function clearPrivateWorkspace(){externalBrokersCache=null;guestCsrfToken=null;quoteStream?.disconnect();stopDirectCryptoStream();stopChartWarmup();clearSessionChartCache();holdingLastValMap.clear();holdingsFilter='all';holdingsPnlMode='both';holdingsPrivacy=false;watchPrices.clear();cryptoQuotes=[];cryptoChartData=null;cryptoChartCache.clear();cryptoSpotWallet=null;cryptoBotState=null;cryptoBotBacktest=null;cryptoBotBusy=false;lastCryptoBotSync=0;cryptoBotForm={strategy:'alpha_ensemble',pair:'AUTO',interval:'1h',initialCash:25000,riskBps:75,maxExposurePct:40,maxDrawdownPct:12,maxPositions:2};cryptoLoading=false;cryptoSequence++;stockPrewarmKey='';cryptoPrewarmKey='';stockTfWarmKey='';cryptoTfWarmKey='';watchlistTab='stocks';sampleLayout=null;billingConfirmation=null;sessionVersion++;invalidateMarketReads();snapshot=null;session=null;portfolio=null;summary=null;portfolios=[];watchlist=[];marketData=null;news=[];events=[];brokerStatus=null;strategies=[];orderIntents=[];reminders=[];aiAnswer=null;selectedPortfolioId=null;selectedInstrument=null;sampleState=null;terminalSelections.provider=null;terminalSelections.sample=null;}
function expireSession(){if(sessionExpired)return;retainAuthDraft();if(user()?.email&&!authDraft.email)authDraft.email=user().email;persistIntent();sessionExpired=true;clearPrivateWorkspace();terminalMode='provider';destroyChart();if(dialog?.open)closeDialog();if(isTerminal())renderTerminalEntry();authScreen('login');}

const el=(selector,scope=document)=>scope.querySelector(selector);
const money=(value,currency='USD')=>moneyText(value,currency,locale);
const decimal=value=>decimalText(value,locale);
const requestId=()=>crypto.randomUUID();
const providerResolution=()=>({'1m':'1min','5m':'5min','15m':'15min','1h':'1h','1d':'1day'})[resolution]||'5min';
const button=(label,action,cls='',attrs='')=>`<button type="button" class="${cls}" data-product="${action}" ${attrs}>${label}</button>`;
const field=(label,name,value='',type='text',attrs='',help='')=>`<label class="p-field"><span>${label}</span><input name="${name}" type="${type}" value="${esc(value)}" ${attrs}>${help?`<small>${help}</small>`:''}</label>`;
const password=(label,name='password',autocomplete='current-password',labelId='')=>`<label class="p-field"><span${labelId?` id="${labelId}"`:''}>${label}</span><span class="p-password"><input name="${name}" type="password" autocomplete="${autocomplete}"${labelId?` aria-labelledby="${labelId}"`:''} ${autocomplete==='current-password'?'':'minlength="12"'} maxlength="256" ${autocomplete==='current-password'?'':'aria-describedby="'+name+'-guidance"'} required><button type="button" data-product="show-password" aria-pressed="false">${L('Show','Vis')}</button></span>${autocomplete==='current-password'?'':`<small id="${name}-guidance">${L('Use at least 12 characters. You can paste a password or use your password manager.','Bruk minst 12 tegn. Du kan lime inn et passord eller bruke passordbehandleren.')}</small>`}</label>`;
const errorSlot=()=>'<p class="p-error" role="alert" data-error></p>';
const formActions=(label,extras='')=>`<div class="p-actions"><button type="submit" class="p-primary">${label}</button>${extras}</div>${errorSlot()}`;
const panel=(title,body,action='')=>`<section class="p-panel"><div class="p-panel-head"><h2>${title}</h2>${action}</div><div class="p-panel-body">${body}</div></section>`;
const rawStateName=key=>({upgrade:L('Upgrade required','Oppgradering kreves'),unavailable:L('Service unavailable','Tjenesten er utilgjengelig'),connect:L('Connect your broker','Koble til megleren'),stale:L('Stale data','Utdaterte data'),closed:L('Market closed','Markedet er stengt'),delayed:L('Delayed data','Forsinkede data'),unverified:L('Connection not verified','Tilkobling ikke bekreftet'),current:L('Current','Oppdatert')})[key]||key;
const stateLabel=key=>({pending:L('Pending','Venter'),submitting:L('Submitting','Sender'),unknown:L('Outcome unknown','Ukjent utfall'),manual_review:L('Needs review','Må gjennomgås'),new:L('Accepted','Godkjent'),accepted:L('Accepted','Godkjent'),partially_filled:L('Partially filled','Delvis utført'),filled:L('Filled','Utført'),rejected:L('Rejected','Avvist'),pending_cancel:L('Cancellation pending','Kansellering venter'),canceled:L('Cancelled','Kansellert'),cancelled:L('Cancelled','Kansellert'),expired:L('Expired','Utløpt'),replaced:L('Replaced','Erstattet'),connected:L('Connected','Tilkoblet'),disconnected:L('Disconnected','Frakoblet'),authorization_required:L('Authorization required','Godkjenning kreves'),manual:L('Manual valuation','Manuell verdi'),scheduled:L('Scheduled','Planlagt'),payment_pending:L('Payment pending','Betaling venter'),current:L('Current','Oppdatert'),delayed:L('Delayed','Forsinket'),stale:L('Stale','Utdatert'),market_closed:L('Market closed','Markedet er stengt'),unavailable:L('Unavailable','Utilgjengelig')})[key]||key;
const date=value=>value?formatTerminalDate(value,'date'):'—';
const has=feature=>(snapshot?.entitlements?.features||[]).includes(feature);
const paid=()=>['portfolio','pro'].includes(snapshot?.entitlements?.tier);
const pro=()=>snapshot?.entitlements?.tier==='pro';
const user=()=>snapshot?.user?.kind!=='guest'&&snapshot?.user?snapshot.user:((session?.user?.kind==='user')?session.user:null);
const owner=()=>Boolean(user()?.emailVerified&&snapshot?.entitlements?.tier==='pro'&&snapshot?.entitlements?.reason==='owner'&&snapshot?.entitlements?.billingExempt===true);
const ready=(tier=intent.tier)=>catalog?.availability?.[tier]?catalog.availability[tier].ready===true:(snapshot?.billing?.ready===true||catalog?.ready===true||catalog?.billingReady===true);
const canRegister=()=>registrationAvailable(catalog,snapshot);
const planName=tier=>tier==='pro'?'Nortivo Terminal Pro':'Nortivo Portfolio';
const total=(tier,interval)=>{const price=catalog?.plans?.find(plan=>plan.tier===tier)?.prices?.[interval]?.amount;return Number.isSafeInteger(price)&&price>=0?price/100:({portfolio:{month:20,year:192},pro:{month:75,year:720}})[tier]?.[interval]??20;};
const securityInput=data=>{const next={...data};if(next.code&&!/^\d{6}$/.test(next.code)){next.recoveryCode=next.code;delete next.code;}return next;};
function currencyMap(value){return value&&typeof value==='object'?Object.entries(value).map(([currency,amount])=>money(amount,currency)).join(' · ')||'—':'—';}
function fxDisclosure(){return `<p class="p-inline-note">${L('Cost basis and unrealized gain in the display currency use current disclosed FX, not historical currency performance.','Kostpris og urealisert gevinst i visningsvalutaen bruker oppgitt gjeldende valutakurs, ikke historisk valutaavkastning.')}</p>${(summary?.conversions||[]).length?`<ul class="p-list">${summary.conversions.map(rate=>`<li><span class="p-mono">${esc(rate.pair)} · ${decimal(rate.rate)}</span><span class="p-meta">${esc(rate.source||'—')} · ${date(rate.asOf)}</span></li>`).join('')}</ul>`:''}`;}
function displayTransactions(){const map=new Map((portfolio?.transactions||[]).map(transaction=>[transaction.id,{...transaction}]));for(const amendment of portfolio?.amendments||[]){const original=map.get(amendment.transactionId);if(!original)continue;map.set(amendment.transactionId,amendment.type==='void'?{...original,voided:true}:{...amendment.replacement,corrected:true});}return [...map.values()];}
function watchlistFromIds(ids){return ids.filter(id=>/^(XNAS|XNYS|ARCX|BATS):[A-Z][A-Z0-9.-]*:USD$/.test(id)).map(id=>{const known=[...instrumentResults,...watchlist].find(item=>item.id===id),[venue,symbol,currency]=id.split(':'),listed=typeof researchCompanies!=='undefined'?researchCompanies.find(item=>item.symbol===symbol):null;return known||{id,symbol,venue,currency,name:listed?.name||symbol,assetType:listed?.type==='etf'?'etf':listed?'stock':''};});}
async function loadWatchlist(){const data=await api('product-watchlist');watchlist=data.instruments||watchlistFromIds(data.instrumentIds||[]);}
async function loadReminders(){const version=sessionVersion;try{const data=await api('product-reminders');if(version===sessionVersion)reminders=data.reminders||[];}catch{if(version===sessionVersion)reminders=[];}}
function reminderControls(item){return `<div class="p-actions">${button(L('Remind in this app · 5 min before','Her i appen · 5 min før'),'add-reminder','',`data-id="${esc(item.id)}"`)}</div>`;}
function remindersPanel(){return `<section class="p-panel-body"><h3>${L('In-app reminders','Påminnelser i appen')}</h3><p class="p-meta">${L('This tab must be open. No email, push or background delivery is enabled. Provider revisions update the saved event time when the calendar refreshes.','Denne fanen må være åpen. Ingen e-post-, push- eller bakgrunnsvarsling er aktivert. Leverandørens revisjoner oppdaterer lagret hendelsestid ved kalenderoppdatering.')}</p><ul class="p-list">${reminders.map(item=>`<li><strong>${esc(item.title)}</strong><span class="p-meta">${date(item.remindAt)} · ${L('event','hendelse')}: ${date(item.eventTime)}</span>${button(L('Remove reminder','Fjern påminnelse'),'remove-reminder','',`data-id="${esc(item.eventId)}"`)}</li>`).join('')||`<li class="p-meta">${L('No reminders saved.','Ingen påminnelser lagret.')}</li>`}</ul></section>`;}
function startReminderChecks(){if(reminderTimer)return;reminderTimer=setInterval(()=>{if(document.hidden)return;for(const reminder of reminders){const key=`${reminder.eventId}:${reminder.remindAt}`,at=typeof reminder.remindAt==='number'?reminder.remindAt:Date.parse(reminder.remindAt),eventAt=typeof reminder.eventTime==='number'?reminder.eventTime:Date.parse(reminder.eventTime);if(Number.isFinite(at)&&at<=Date.now()&&eventAt>=Date.now()-60000&&!deliveredReminders.has(key)){deliveredReminders.add(key);notify(L('Event reminder: ','Hendelsespåminnelse: ')+reminder.title+' · '+date(reminder.eventTime));}}},15000);window.addEventListener('pagehide',()=>clearInterval(reminderTimer),{once:true});}
function portfolioWatchlistPanel(){return panel(L('Watchlist','Overvåkingsliste'),`<details><summary>${L('Search and manage instruments','Søk og administrer instrumenter')}</summary><form id="terminal-search-form" class="p-form"><label class="p-field"><span>${L('Exact symbol or company','Nøyaktig symbol eller selskap')}</span><input id="terminal-instrument-query" type="search" autocomplete="off"></label><button type="submit">${L('Search','Søk')}</button><div id="terminal-instrument-results" aria-live="polite"></div></form></details>${selectedInstrument?`<p class="p-source">${L('Selected','Valgt')}: ${esc(selectedInstrument.symbol)} · ${esc(selectedInstrument.venue)}</p>${button(L('Add selected instrument','Legg til valgt instrument'),'watchlist-add','',!paid()?'disabled':'')}`:''}<ul class="p-list">${watchlist.slice(0,8).map(item=>`<li><div class="p-actions">${button(esc(item.symbol),'holding-context','',`data-instrument="${esc(item.id)}"`)}${button(L('Remove','Fjern'),'watchlist-remove','',`data-instrument="${esc(item.id)}" ${!paid()?'disabled':''}`)}</div><span class="p-meta">${esc(item.venue)} · ${esc(item.currency)}</span></li>`).join('')}</ul>`);}
function status(kind,included=true){const state=dataState(snapshot?.readiness?.[kind],included);return `<span class="p-status" data-state="${state}">${rawStateName(state)}</span>`;}
function unavailable(kind,included=true){const state=dataState(snapshot?.readiness?.[kind],included),copy={upgrade:L('Available with Terminal Pro.','Tilgjengelig med Terminal Pro.'),connect:L('Connect this service to see your data here.','Koble til tjenesten for å se dataene dine her.'),unverified:L('This connection has not been checked yet.','Denne tilkoblingen er ikke kontrollert ennå.'),stale:L('The latest update is overdue. Previously received data keeps its original timestamp.','Siste oppdatering er forsinket. Tidligere mottatte data beholder sitt opprinnelige tidspunkt.'),unavailable:L('This service is currently unavailable. Check connections for details.','Tjenesten er utilgjengelig for øyeblikket. Se tilkoblingene for detaljer.')};return `<div class="pt-empty"><p>${copy[state]||L('No data is available for this view yet.','Det finnes ingen data for denne visningen ennå.')}</p>${button(state==='upgrade'?L('Compare plans','Sammenlign abonnementer'):L('View connections','Se tilkoblinger'),state==='upgrade'?'pricing':'integration-status')}</div>`;}
function errorText(error){
  const map={
    ADVISER_CHECK_TIMEOUT:L('No result after 20 seconds. Run the check again to refresh the data.','Ingen svar etter 20 sekunder. Kjør sjekken på nytt for å hente ferske data.'),
    ADVISER_AI_TIMEOUT:L('No AI reply after 40 seconds. This request may count toward your allowance. Check your usage before asking again.','Ingen KI-svar etter 40 sekunder. Forespørselen kan ha brukt av kvoten din. Sjekk forbruket før du spør igjen.'),
    ADVISER_DATA_TIMEOUT:L('Market prices did not arrive in time. Run a fresh check.','Kursene kom ikke i tide. Kjør en ny sjekk.'),
    AI_WINDOW_CONFLICT:L('Match the time in your question to the selected sale time.','Velg et salgstidspunkt som passer med spørsmålet ditt.'),
    AI_PROVIDER_UNAVAILABLE:L('The AI service could not confirm a result. Check your usage before asking again.','KI-tjenesten kunne ikke bekrefte et resultat. Sjekk forbruket før du spør igjen.'),
    ANALYSIS_BLOCKED:L('A current, authorized market check is required. Refresh the check and review any data restrictions.','Du trenger en oppdatert markedsanalyse med godkjent datatilgang. Kjør sjekken på nytt og se etter eventuelle begrensninger.'),
    AI_ANALYSIS_EXPIRED:L('The market evidence changed. Run the check again.','Markedsgrunnlaget er endret. Kjør sjekken på nytt.'),AUTH_REQUIRED:L('Your session ended. Sign in again; your saved records remain available.','Økten er avsluttet. Logg inn igjen; lagrede registreringer er beholdt.'),LOGIN_FAILED:L('The email or password was not accepted. Try again.','E-postadressen eller passordet ble ikke godtatt. Prøv igjen.'),INVALID_CREDENTIALS:L('Enter a valid email and a password with at least 12 characters.','Skriv inn en gyldig e-postadresse og et passord med minst 12 tegn.'),EMAIL_NOT_VERIFIED:L('Verify your email before continuing. You can request a new link below.','Bekreft e-postadressen før du fortsetter. Du kan be om en ny lenke nedenfor.'),PLAN_REQUIRED:L('Choose a plan to use this feature. Your existing records remain available.','Velg et abonnement for å bruke funksjonen. Eksisterende registreringer er beholdt.'),UPGRADE_REQUIRED:L('This feature requires Terminal Pro.','Denne funksjonen krever Terminal Pro.'),PROVIDER_UNAVAILABLE:L('The provider could not be reached. Your draft is retained; try again later.','Leverandøren kunne ikke nås. Utkastet er beholdt; prøv igjen senere.'),PROVIDER_NOT_CONFIGURED:L('This service is awaiting provider configuration and permissions.','Tjenesten venter på leverandøroppsett og tillatelser.'),INTEGRATION_NOT_CONFIGURED:L('Live market feed is offline in this environment. Explore Sample mode or connect a brokerage.','Direkte markedsstrøm er ikke aktivert her. Prøv Eksempelmodus eller koble til en megler.'),BILLING_CONFIRMATION_REQUIRED:L('Confirm your identity and try the billing action again.','Bekreft identiteten din og prøv betalingshandlingen på nytt.'),BILLING_FACTOR_REQUIRED:L('Enter an authenticator or recovery code.','Skriv inn en autentiseringskode eller gjenopprettingskode.'),MFA_INVALID:L('The code was not accepted. Use a new authenticator code or an unused recovery code.','Koden ble ikke godtatt. Bruk en ny kode fra appen eller en ubrukt gjenopprettingskode.'),PASSWORD_INVALID:L('The password was not accepted.','Passordet ble ikke godtatt.'),BILLING_NOT_READY:L('Subscriptions are not open yet. Required provider connections and permissions must be verified first.','Abonnementene er ikke åpnet ennå. Nødvendige leverandørtilkoblinger og tillatelser må bekreftes først.'),CSRF_FAILED:L('Your session changed. Refresh the page, then retry.','Økten er endret. Oppdater siden og prøv igjen.'),RATE_LIMITED:L('Too many requests. Wait a moment and retry.','For mange forespørsler. Vent litt og prøv igjen.'),AI_DATA_PERMISSION_REQUIRED:L('This market-data source is not licensed for AI. Choose filed results or general concepts.','Denne markedskilden er ikke lisensiert for KI. Velg innrapporterte resultater eller generelle begreper.'),AI_FILING_UNAVAILABLE:L('No filed annual results are available for this listing.','Ingen innrapporterte årsresultater er tilgjengelige for denne noteringen.'),AI_QUOTA_EXCEEDED:L('Your AI allowance is used up. See the reset time in the allowance panel.','KI-kvoten er brukt opp. Se tidspunktet for nullstilling i kvotepanelet.'),MFA_REQUIRED:L('Confirm with your authenticator before continuing.','Bekreft med autentiseringsappen før du fortsetter.'),TOKEN_INVALID:L('This link has expired or has already been used. Request a new link.','Lenken er utløpt eller allerede brukt. Be om en ny lenke.'),INVALID_TOKEN:L('This link has expired or has already been used. Request a new link.','Lenken er utløpt eller allerede brukt. Be om en ny lenke.'),OPTIONAL_FEED_TIMEOUT:L('The news or calendar feed did not respond in time. The workspace remains available; refresh to try again.','Nyhets- eller kalenderstrømmen svarte ikke i tide. Arbeidsområdet er tilgjengelig; oppdater for å prøve igjen.'),NETWORK_ERROR:L('Connection lost. Your draft is still here; reconnect and retry.','Tilkoblingen ble brutt. Utkastet er beholdt; koble til og prøv igjen.'),CONFLICT:L('Another tab changed this record. Refresh before editing it again.','En annen fane endret registreringen. Oppdater før du redigerer igjen.')};return map[error.code]||(locale==='en'&&error.message?error.message:L('The request could not be completed. Check your fields and retry.','Forespørselen kunne ikke fullføres. Kontroller feltene og prøv igjen.'));
}
async function api(action,{method='GET',body,params={},signal,entryResponse,billingProof}={}){
  const version=sessionVersion,url=new URL('/.netlify/functions/terminal',location.origin);
  url.searchParams.set('action',action);
  Object.entries(params).forEach(([key,value])=>{if(value!==undefined&&value!==null&&value!=='')url.searchParams.set(key,value);});
  // Bound optional reads and explicit adviser checks only. Never replay a timed-out AI request.
  const adviser=method==='POST'&&body?.advisor===true;
  const deadline=method==='GET'&&['product-news','product-calendar'].includes(action)?{ms:10000,code:'OPTIONAL_FEED_TIMEOUT'}:
    adviser&&action==='product-stock-analysis'?{ms:20000,code:'ADVISER_CHECK_TIMEOUT'}:
    adviser&&action==='product-ai'?{ms:40000,code:'ADVISER_AI_TIMEOUT'}:null;
  const controller=deadline?new AbortController():null;
  const abortError={code:deadline?.code||'REQUEST_SUPERSEDED'},readSignal=controller?.signal||(method==='GET'?signal:null);
  let timer;
  const request=async()=>{
    let response;
    try{
      response=entryResponse?await entryResponse:await fetch(url,{method,credentials:'same-origin',headers:{...(body?{'Content-Type':'application/json'}:{}),...((snapshot?.csrfToken||session?.csrfToken||guestCsrfToken)?{'X-CSRF-Token':snapshot?.csrfToken||session?.csrfToken||guestCsrfToken}:{}),...(billingProof?{'X-Nortivo-Billing-Confirmation':billingProof}:{})},...(readSignal?{signal:readSignal}:{}),...(body?{body:JSON.stringify(body)}:{})});
      if(!response)throw new Error('No response');
    }
    catch{throw readSignal?.aborted?abortError:{code:'NETWORK_ERROR'};}
    if(readSignal?.aborted)throw abortError;
    const data=await response.json().catch(()=>({}));
    if(readSignal?.aborted)throw abortError;
    if(version!==sessionVersion)throw{code:'AUTH_REQUIRED',status:401};
    if(!response.ok){const error={status:response.status,...(data.error||{code:'REQUEST_FAILED',message:L('The server could not complete this request.','Serveren kunne ikke fullføre forespørselen.')})};if(error.code==='AUTH_REQUIRED'&&user())expireSession();throw error;}
    return data;
  };
  if(!deadline)return request();
  try{return await Promise.race([request(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(abortError);},deadline.ms);})]);}
  finally{clearTimeout(timer);}
}

async function post(action,body={}){return api(action,{method:'POST',body:{requestId:requestId(),...body}});}

async function postBilling(action, body={}) {
  const command={requestId:requestId(),...body};
  const send=billingProof=>api(action,{method:'POST',body:command,billingProof});
  try { return await send(billingConfirmation); }
  catch(error) { if(error.code!=='BILLING_CONFIRMATION_REQUIRED')throw error; }
  billingConfirmation=null;
  const proof=await promptBillingConfirmation();
  if(!proof)return null;
  billingConfirmation=proof;
  return send(proof);
}

function promptBillingConfirmation() {
  const needsFactor=snapshot?.capabilities?.mfaEnabled===true;
  showDialog(L('Confirm billing access','Bekreft tilgang til betaling'),`<p>${L('Enter your password to continue with the billing action you selected.','Oppgi passordet ditt for å fortsette betalingshandlingen du valgte.')}</p><form id="billing-confirmation-form" class="p-form">${password(L('Current password','Nåværende passord'))}${field(L('Authenticator or recovery code','Autentiseringskode eller gjenopprettingskode'),'code','','text',`autocomplete="one-time-code" maxlength="40" ${needsFactor?'required':''}`,L('Fill this in if you use an authenticator. Use a new code if you just signed in.','Fyll ut hvis du bruker autentiseringsapp. Bruk en ny kode hvis du nettopp logget inn.'))}${formActions(L('Verify and continue','Bekreft og fortsett'))}</form>`);
  return new Promise(resolve=>{
    const onClose=()=>resolve(null);
    dialog.addEventListener('close',onClose,{once:true});
    bindForm('#billing-confirmation-form',async (data,form)=>{
      const result=await post('product-billing-confirm',securityInput(data));
      if(!form.isConnected||!dialog.open)return;
      form.reset();
      dialog.removeEventListener('close',onClose);
      closeDialog();
      resolve(result.confirmation);
    },{scope:dialog});
  });
}
function notify(message,tone='info'){const accountFeedback=el('.p-auth-console .p-auth-feedback');if(accountFeedback){accountFeedback.textContent=message;return;}if(terminalAuthOpen&&dialog?.open){let feedback=el('.pt-auth-feedback',dialog);if(!feedback){feedback=document.createElement('p');feedback.className='pt-auth-feedback';feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');el('.pt-auth-content',dialog)?.prepend(feedback);}feedback.textContent=message;return;}const node=el('#product-toast');if(!node)return;node.dataset.tone=tone||'info';node.textContent=message;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{node.textContent='';delete node.dataset.tone;},6500);}
function hrefIntent(name='portfolio',mode='signup',chosen=intent){persistIntent();return intentPath(name,{...chosen,locale},mode);}
function marketFamilyLinks(){
  const home=companyPath('');
  return `<a href="${home}research-map/">Research</a><a href="${home}tools-map/">${L('Tools','Verktøy')}</a>`;
}
function productHeader(active,terminalEntry=false){
  const accountAction=publicAccountEntry()||terminalEntry?'':button(user()?L('Account','Konto'):L('Log in','Logg inn'),user()?'account':'login');
  return `<header class="p-header">
    <a class="p-brand brand" href="${companyPath('')}" aria-label="Nortivo ${L('home','forside')}"><img class="nortivo-symbol" src="/assets/brand/nortivo-approved.png" width="40" height="40" alt="">NORTIVO</a>
    ${productSwitcher(active)}
    <nav class="p-nav" aria-label="${L('Main navigation','Hovedmeny')}">
      ${marketFamilyLinks()}
      <a href="${productHref('pricing')}" ${active==='pricing'?'aria-current="page"':''}>${L('Plans','Abonnementer')}</a>
    </nav>
    <div class="p-header-actions">${button(locale==='nb'?'EN':'NO','language','p-language',`aria-label="${L('Switch to Norwegian','Bytt til engelsk')}"`)}${accountAction}</div>
  </header>`;
}
function shell(content,active='portfolio'){
  syncPageLocale();
  root.innerHTML=`${productHeader(active)}${content}<div id="product-toast" class="p-toast" role="status" aria-live="polite"></div>`;
  explainDisabledActions(root);
}
function footer(){return `<footer class="p-footer"><span>${fromRankedLeague()?L('Ranked sessions use virtual funds.','Rangerte økter bruker virtuelle penger.'):L('Subscription charges in USD. Portfolio display currency is a separate setting.','Abonnement belastes i USD. Porteføljens visningsvaluta er en separat innstilling.')}</span><div class="p-actions"><a href="${companyPath('privacy')}">${L('Privacy','Personvern')}</a><a href="${companyPath('support')}">${L('Support','Kundestøtte')}</a></div></footer>`;}
function showDialog(title,body){if(terminalAuthOpen)destroyChart();if(!dialog.open)lastDialogTrigger=document.activeElement;dialog.innerHTML=`<div class="p-panel-head">${terminalAuthOpen?'<canvas class="p-auth-dialog-sky" data-nortivo-sky data-sky-variant="account" data-sky-drift aria-hidden="true"></canvas>':''}<h2 id="product-dialog-title" tabindex="-1">${title}</h2>${button(L('Close','Lukk'),'close-dialog','p-dialog-close')}</div><div class="p-panel-body">${body}</div>`;dialog.setAttribute('aria-labelledby','product-dialog-title');if(!dialog.open)dialog.showModal();explainDisabledActions(dialog);el('#product-dialog-title',dialog).focus();}
function closeDialog(){if(el('.pt-onboard-modal',dialog))markOnboardingDone();if(dialog.open){dialog.close();return;}if(terminalAuthOpen){terminalAuthOpen=false;surface='workspace';dialog.classList.remove('pt-terminal-auth');}dialog.innerHTML='';if(lastDialogTrigger?.isConnected)lastDialogTrigger.focus();if(isTerminal())mountChart();}
function isTerminal(){return /\/terminal\//.test(location.pathname);}
function bindForm(selector,handler,{scope=document,success=null}={}){const form=el(selector,scope);if(!form)return;form.addEventListener('submit',async event=>{event.preventDefault();if(form.dataset.busy==='true')return;form.dataset.busy='true';form.setAttribute('aria-busy','true');const submit=form.querySelector('[type=submit]'),label=submit?.textContent;if(submit){submit.disabled=true;submit.textContent=form.dataset.pendingLabel||L('Saving…','Lagrer…');}const error=el('[data-error]',form);if(error)error.textContent='';try{const data=Object.fromEntries(new FormData(form));await handler(data,form);if(success)notify(success);}catch(e){if(error)error.textContent=errorText(e);else notify(errorText(e));}finally{form.dataset.busy='false';form.removeAttribute('aria-busy');if(submit?.isConnected){submit.disabled=false;submit.textContent=label;}}});}
async function refreshSnapshot(){snapshot=await api('product');if(snapshot.selectedPlan&&!intentTouched)intent={...intent,...snapshot.selectedPlan,locale};persistIntent();return snapshot;}
function selectedIntentNotice(){if(callback&&!user())return `<div class="p-intent p-meta">${L('Your saved plan will be restored after this personal link is confirmed. Confirming the link does not start a subscription.','Det lagrede abonnementet hentes etter at den personlige lenken er bekreftet. Bekreftelsen starter ikke et abonnement.')}</div>`;return `<div class="p-intent p-meta"><span>${paid()?L('Selected plan · current access is shown in Account','Valgt abonnement · gjeldende tilgang vises under Konto'):L('Selected plan · not an active subscription','Valgt abonnement · ikke et aktivt abonnement')}</span><br><strong>${planName(intent.tier)}</strong> · ${intent.interval==='year'?L(`USD ${total(intent.tier,'year')} billed annually. No free trial.`,`USD ${total(intent.tier,'year')} belastes årlig. Ingen gratis prøveperiode.`):L(`USD ${total(intent.tier,'month')} per month. No free trial.`,`USD ${total(intent.tier,'month')} per måned. Ingen gratis prøveperiode.`)}<br><a href="${productHref('pricing')}">${L('Compare plans','Sammenlign abonnementene')}</a></div>`;}
function productArrow(back=false){
  return `<svg width="32" height="10" viewBox="0 0 32 10" fill="none" aria-hidden="true"><path d="${back?'M32 5H1m5 4L1 5l5-4':'M0 5h31m-5-4 5 4-5 4'}" stroke="currentColor"/></svg>`;
}
function publicAuthLayout(title,intro,body){
  const arrival=root.querySelector('.p-public-account')?'change':'enter';
  return `<main class="p-shell p-auth-entry" id="workspace" tabindex="-1">
      <section class="p-auth p-panel p-public-account" aria-labelledby="product-auth-title" data-arrival="${arrival}">
        <div class="p-auth-scene" aria-hidden="true">
          <canvas data-nortivo-sky data-sky-variant="account" data-sky-drift aria-hidden="true"></canvas>
          <div class="p-auth-globe"><img class="p-auth-earth" src="/assets/invest/account-earth-matte.webp" width="1536" height="1536" alt=""></div>
        </div>
        <div class="p-auth-edition">
          <a class="p-auth-return" href="${companyPath('')}">${productArrow(true)}Nortivo</a>
          <h1 id="product-auth-title">${title}</h1>
          ${intro?`<p class="p-auth-intro">${intro}</p>`: ''}
        </div>
        <div class="p-panel-body p-auth-console"><div class="p-auth-feedback" role="status" aria-live="polite"></div>${body}</div>
      </section>
      <footer class="p-footer"><span>Nortivo AS</span><div class="p-actions"><a href="${companyPath('privacy')}">${L('Privacy','Personvern')}</a><a href="${companyPath('support')}">${L('Support','Kundestøtte')}</a></div></footer>
    </main>`;
}
function switchAuthMode(mode){
  const publicForm=publicAccountEntry();
  if(callback)callback=null;
  if(publicForm&&!new URLSearchParams(location.search).has('auth')){
    const url=new URL(location.href);
    url.searchParams.set('auth',mode);
    history.replaceState(null,'',url.pathname+url.search+url.hash);
  }
  authScreen(mode);
  if(publicForm){
    const focusTarget=root.querySelector('.p-auth-tabs button[aria-pressed="true"],#product-auth-form input');
    focusTarget?.focus({preventScroll:true});
  }
}
function authScreen(mode='login'){
  retainAuthDraft();
  surface='auth';
  authMode=mode;
  const reset=mode==='reset',forgot=mode==='forgot',signup=mode==='signup',verify=mode==='verify';
  const terminalModal=isTerminal()&&!reset&&!verify;
  const publicEntry=publicAccountEntry();
  const guestEntry=publicEntry||(isTerminal()&&!user());
  const title=reset?L('Choose a new password','Velg et nytt passord')
    :forgot?L('Reset your password','Tilbakestill passordet')
    :verify?L('Confirm your email','Bekreft e-postadressen')
    :signup?L('Create your Nortivo account','Opprett Nortivo-kontoen din')
    :publicEntry?L('Sign in to Invest','Logg inn på Invest')
    :L('Welcome back','Velkommen tilbake');
  const intro=verify?L('Confirm this one-time link to verify the address. It will never start a subscription or trading.','Bekreft engangslenken for å bekrefte adressen. Dette starter aldri et abonnement eller handel.')
    :forgot?L('We will send a recovery link if this address has an account.','Vi sender en gjenopprettingslenke hvis adressen har en konto.')
    :reset?L('Use at least 12 characters. All other sessions are revoked when your password changes.','Bruk minst 12 tegn. Andre økter avsluttes når passordet endres.')
    :fromRankedLeague()?L('Sign in or create a free account to join the trading leagues.','Logg inn eller opprett en gratis konto for å delta i handelsligaene.')
    :guestEntry?''
    :L('Registration is free. A subscription starts after payment completes.','Registrering er gratis. Et abonnement starter når betalingen er fullført.');
  const query=new URLSearchParams(location.search);
  if(publicEntry&&query.has('auth')&&!reset&&!verify&&query.get('auth')!==mode&&typeof history!=='undefined'){
    query.set('auth',mode);
    history.replaceState(null,'',location.pathname+'?'+query+(location.hash||''));
  }
  const hasPlanSelection=callback||snapshot?.selectedPlan||
    ['portfolio','pro'].includes(query.get('tier'))||['month','year'].includes(query.get('interval'))||
    intent.tier==='pro'||intent.interval==='year';
  const planNotice=fromRankedLeague()||(guestEntry&&!hasPlanSelection)?'':selectedIntentNotice();
  const showPlanFirst=publicEntry&&(signup||Boolean(callback));
  const subscriptionsNotice=!fromRankedLeague()&&!ready()?`<p class="p-inline-note">${L('Subscriptions are not open yet. Creating a free account or selecting a plan does not provide paid access.','Abonnementene er ikke åpnet ennå. Gratis konto eller valg av abonnement gir ikke betalt tilgang.')}</p>`:'';
  const codeField=guestEntry?`<label class="p-field" for="product-auth-code">
    <span id="product-auth-code-label">${L('Two-step verification code','Totrinnskode')}</span>
    <input id="product-auth-code" name="code" type="text" autocomplete="one-time-code" maxlength="40" aria-labelledby="product-auth-code-label" aria-describedby="product-auth-code-help">
    <small id="product-auth-code-help">${L('If enabled, use an authenticator or recovery code.','Hvis aktivert, bruk en autentiserings- eller gjenopprettingskode.')}</small>
  </label>`:field(L('Authenticator or recovery code (if enabled)','Autentiseringskode eller gjenopprettingskode (hvis aktivert)'),'code','','text','autocomplete="one-time-code" maxlength="40"',L('If you enabled two-step verification, enter the six-digit authenticator code or one unused recovery code. Otherwise leave this blank.','Hvis du har aktivert totrinnsbekreftelse, oppgi den sekssifrede appkoden eller én ubrukt gjenopprettingskode. Ellers lar du feltet stå tomt.'));
  const nameField=signup?field(L('Name (optional)','Navn (valgfritt)'),'name',authDraft.name,'text','autocomplete="name" maxlength="80"'):'';
  const accountModeLinks=!guestEntry||verify?'':forgot||reset?button(L('Back to sign in','Tilbake til innlogging'),'login')
    :!signup?button(L('Forgot password?','Glemt passord?'),'forgot'):'';
  const planHelp=guestEntry&&subscriptionsNotice&&!forgot&&!reset&&!verify
    ?`<details class="p-auth-plan-help"><summary>${L('Free accounts and subscriptions','Gratis konto og abonnementer')}</summary>${subscriptionsNotice}<a href="${productHref('pricing')}">${L('View plans','Se abonnementer')}</a></details>`
    :guestEntry&&terminalModal&&!forgot&&!hasPlanSelection&&!fromRankedLeague()?`<div class="p-auth-links"><a href="${productHref('pricing')}">${L('View plans','Se abonnementer')}</a></div>`:'';
  const submitLabel=verify?L('Verify email','Bekreft e-post'):reset?L('Save new password','Lagre nytt passord'):forgot?L('Send recovery link','Send gjenopprettingslenke'):signup?L('Create free account','Opprett gratis konto'):L('Sign in','Logg inn');
  const authBody=`${showPlanFirst?planNotice:''}`
    +`${intro&&!publicEntry?`<p class="p-muted">${intro}</p>`:''}`
    +`${!reset&&!forgot&&!verify?`<div class="p-auth-tabs"${guestEntry?` role="group" aria-label="${L('Account access','Kontotilgang')}"`:''}>${button(L('Sign in','Logg inn'),'login','',`aria-pressed="${!signup}"`)}${button(canRegister()?L('Create account','Opprett konto'):L('Registration unavailable','Registrering utilgjengelig'),'signup','',`aria-pressed="${signup}" ${!canRegister()?'disabled':''}`)}</div>`:''}`
    +`${sessionExpired?`<p class="p-notice warning" role="status">${L('Your session ended. Sign in again to continue. Your saved records remain available; the interrupted action will not be repeated automatically.','Økten er avsluttet. Logg inn igjen for å fortsette. Lagrede registreringer er beholdt; den avbrutte handlingen gjentas ikke automatisk.')}</p>`:''}`
    +`${guestEntry?'':subscriptionsNotice}`
    +`<form id="product-auth-form" class="p-form" data-pending-label="${reset?L('Updating password…','Oppdaterer passord…'):forgot?L('Requesting link…','Bestiller lenke…'):signup?L('Creating account…','Oppretter konto…'):L('Signing in…','Logger inn…')}">`
    +`${guestEntry?'':nameField}`
    +`${!reset&&!verify?field(L('Email','E-post'),'email',authDraft.email||user()?.email||'','email','autocomplete="email" maxlength="160" required'):''}`
    +`${!forgot&&!verify?password(reset?L('New password','Nytt passord'):L('Password','Passord'),'password',signup||reset?'new-password':'current-password',guestEntry?'product-auth-password-label':''):''}`
    +`${guestEntry?nameField:''}`
    +`${!signup&&!reset&&!forgot&&!verify?(guestEntry?`<details class="p-auth-mfa"><summary>${L('Use a two-step verification code','Bruk en totrinnskode')}</summary>${codeField}</details>`:codeField):''}`
    +`${signup&&guestEntry&&!canRegister()?`<p class="p-notice" role="status">${L('Registration is temporarily unavailable. You can still sign in to an existing account.','Registrering er midlertidig utilgjengelig. Du kan fortsatt logge inn på en eksisterende konto.')}</p>${errorSlot()}`:formActions(submitLabel)}`
    +`</form>`
    +`${!guestEntry&&!verify?`<div class="p-actions">${button(forgot||reset?L('Back to sign in','Tilbake til innlogging'):L('Forgot password?','Glemt passord?'),forgot||reset?'login':'forgot')}${button(L('View plans','Se abonnementer'),'pricing')}</div>`:''}`
    +`${accountModeLinks?`<div class="p-actions p-auth-links">${accountModeLinks}</div>`:''}`
    +`${planHelp}`
    +`${showPlanFirst?'':planNotice}`;
  if(terminalModal){
    if(!root.querySelector('.pt-terminal-shell'))renderTerminal();
    surface='auth';
    terminalAuthOpen=true;
    dialog.classList.add('pt-terminal-auth');
    showDialog(title,`<div class="pt-auth-content${guestEntry?' p-auth-console':''}">${authBody}</div>`);
  }else if(guestEntry){
    shell(publicAuthLayout(title,intro,authBody),isTerminal()?'terminal':'portfolio');
  }else{
    shell(`<main class="p-shell" id="workspace" tabindex="-1"><section class="p-auth p-panel"><div class="p-panel-body"><h1>${title}</h1>${authBody}</div></section>${footer()}</main>`,isTerminal()?'terminal':'portfolio');
  }
  bindForm('#product-auth-form',async data=>{if(verify){const confirmed=await post('product-verify',{token:callback?.token});callback=null;if(confirmed.selectedPlan)intent={...intent,...confirmed.selectedPlan};if(confirmed.returnPath){if(!/[?&]tab=(account|billing|security)(?:&|$)/.test(intent.returnPath))intent.returnPath=internalPath(confirmed.returnPath,intent.returnPath);terminalIntentPrepared=true;}if(user()){await refreshSnapshot();await continueIntent();}else{authScreen('login');notify(L('Email verified. Sign in to continue with your saved plan.','E-posten er bekreftet. Logg inn for å fortsette med det lagrede abonnementet.'));}return;}if(reset){await post('product-reset',{token:callback?.token,password:data.password});callback=null;session=null;snapshot=null;authScreen('login');notify(L('Password updated. Sign in with your new password.','Passordet er oppdatert. Logg inn med det nye passordet.'));return;}if(forgot){await post('product-forgot',{email:data.email,locale});el('#product-auth-form').innerHTML=`<div class="p-notice" role="status">${L('If an account exists, its recovery email has been requested. Check your inbox and spam folder.','Hvis kontoen finnes, er gjenopprettingspost bestilt. Se i innboksen og søppelpostmappen.')}</div>`;return;}if(signup&&!canRegister())throw{code:'EMAIL_NOT_CONFIGURED',message:L('Registration opens when verification email is configured. You can sign in to an existing account.','Registrering åpner når bekreftelsespost er konfigurert. Du kan logge inn på en eksisterende konto.')};const explicitPlan=new URLSearchParams(location.search).has('tier');const result=await post(signup?'signup':'login',{...securityInput(data),...(signup||explicitPlan?intent:{})});if(signup){authScreen('login');notify(L('If registration can be completed, check your inbox for verification. Then sign in to continue.','Hvis registreringen kan fullføres, får du en bekreftelseslenke på e-post. Logg deretter inn for å fortsette.'));return;}session=result;sessionExpired=false;await refreshSnapshot();intent.returnPath=(terminalModal||/[?&]tab=(account|billing|security)(?:&|$)/.test(intent.returnPath)?intent.returnPath:(snapshot.onboarding?.returnPath||intent.returnPath)).replace(/^\/(en|nb)\//,`/${locale}/`);intent.locale=locale;persistIntent();if(snapshot.selectedPlan)await post('product-select-plan',intent);if(terminalModal&&dialog.open)closeDialog();if(!user()?.emailVerified)verificationScreen();else await continueIntent();});if(terminalModal)el('#product-auth-form [name=email]',dialog)?.focus();
}
function verificationScreen(){
  surface='verification';
  const title=L('Check your email','Sjekk e-posten din');
  const intro=L('Open the verification link to finish setting up your Nortivo account.','Åpne bekreftelseslenken for å fullføre registreringen av Nortivo-kontoen din.');
  const body=`<div class="p-auth-check"><h2>${L('Verify your email address','Bekreft e-postadressen din')}</h2>
    <p>${L('We sent a link to','Vi sendte en lenke til')} <strong>${esc(user()?.email||'')}</strong>.</p>
    <div class="p-actions">${button(L('I have verified my email','Jeg har bekreftet e-posten'),'check-verified','p-primary')}${button(L('Resend email','Send e-post på nytt'),'resend')}</div>
    <p class="p-error" data-account-error role="alert"></p></div>${snapshot?.selectedPlan?selectedIntentNotice():''}`;
  if(!isTerminal()){shell(publicAuthLayout(title,intro,body));return;}
  shell(`<main class="p-shell" id="workspace" tabindex="-1"><section class="p-auth p-panel"><div class="p-panel-body"><h1>${title}</h1>${body}</div></section>${footer()}</main>`);
}
function fromRankedLeague(){return new URLSearchParams(location.search).get('from')==='leagues';}
async function continueIntent(){if(!user()){authScreen('login');return;}if(!user().emailVerified){verificationScreen();return;}if(fromRankedLeague()){const invite=new URLSearchParams(location.search).get('join');location.assign(/^[A-Za-z0-9]{8}$/.test(invite||'')?'/leagues/?join='+encodeURIComponent(invite):'/leagues/');return;}const destination=new URL(internalPath(intent.returnPath,path(pro()?'terminal':'portfolio')),location.origin),tab=destination.searchParams.get('tab');if(['account','billing','security'].includes(tab)){await accountPage(tab==='billing'?'billing':'account');return;}if(paid()){location.assign(destination.pathname+destination.search+destination.hash);return;}await loadPortfolio();if(isTerminal())await loadTerminalData();else{await loadContext();await loadWatchlist();}renderWorkspace();}

function publicPricingTerms(tier){const month=total(tier,'month'),year=total(tier,'year'),saving=Math.max(0,month*12-year);const format=value=>decimalText(value,locale,2);return {equivalent:format(year/12),saving:format(saving),percent:format(month>0?saving/(month*12)*100:0),hasSaving:saving>0};}
function publicPurchaseState(tier){const state=catalog?.availability?.[tier];return state?.ready===true?'open':state?.ready===false?'closed':catalog?.ready===true?'open':catalog?.ready===false?'closed':'unknown';}
function publicPurchaseNote(tier){const state=publicPurchaseState(tier);return state==='open'?L('Purchases available for this plan.','Kjøp er tilgjengelig for dette abonnementet.'):state==='closed'?L('Purchases are not open for this plan. Existing records and account management remain available.','Kjøp er ikke åpnet for dette abonnementet. Eksisterende registreringer og kontoadministrasjon er tilgjengelige.'):L('Purchase availability could not be confirmed. Check again before choosing a plan.','Kjøpstilgjengeligheten kunne ikke bekreftes. Kontroller på nytt før du velger abonnement.');}
function publicAnnualSaving(tier){const terms=publicPricingTerms(tier);return terms.hasSaving?L(`Save USD ${terms.saving} per year (${terms.percent}%).`,`Spar USD ${terms.saving} per år (${terms.percent} %).`):L('Annual payment is charged upfront.','Årsbetaling belastes på forskudd.');}
function publicBillingDisclosure(tier,interval){const terms=publicPricingTerms(tier);return interval==='year'?L(`USD ${total(tier,'year')} charged upfront each year (USD ${terms.equivalent}/month equivalent). ${publicAnnualSaving(tier)} No trial.`,`USD ${total(tier,'year')} belastes på forskudd hvert år (tilsvarende USD ${terms.equivalent}/måned). ${publicAnnualSaving(tier)} Ingen prøveperiode.`):L(`USD ${total(tier,'month')} charged each month. No trial.`,`USD ${total(tier,'month')} belastes hver måned. Ingen prøveperiode.`);}
function pricingCardAction(tier){if(owner())return {label:L('Open workspace','Åpne arbeidsområdet'),action:'workspace'};if(user())return {label:paid()?L('View subscription','Se abonnement'):L('View billing','Se fakturering'),action:'pricing-billing'};return {label:ready(tier)?L('Choose','Velg')+' '+planName(tier):canRegister()?L('Create free account','Opprett gratis konto'):L('Sign in to existing account','Logg inn på eksisterende konto'),action:'choose-plan'};}
function openPricingBilling(){if(surface!=='pricing'||!user())return;const destination=new URL(productHref('portfolio'),location.origin);destination.searchParams.set('tab','billing');destination.searchParams.set('workspace',accountWorkspace());location.assign(destination.pathname+destination.search);}
function pricingAmounts(tier,interval){
  const year=interval==='year';
  const terms=publicPricingTerms(tier);
  const other=publicPricingTerms(tier==='portfolio'?'pro':'portfolio');
  const separateSaving=terms.hasSaving&&(!other.hasSaving||terms.percent!==other.percent);
  return `<div class="p-plan-price">$${total(tier,interval)}<small> / ${year?L('year','år'):L('month','måned')}</small></div>
    ${year?`<p class="p-plan-total">${L(`Upfront · USD ${terms.equivalent}/month equivalent`,`På forskudd · tilsvarer USD ${terms.equivalent}/måned`)}${separateSaving?' · '+publicAnnualSaving(tier):''}</p>`:''}`;
}

function selectPricingInterval(interval){
  if(interval===intent.interval)return;
  intent.interval=interval;
  persistIntent();
  history.replaceState(null,'',productHref('pricing')+(location.hash||''));
  for(const control of root.querySelectorAll('.p-billing-switch button')){
    control.setAttribute('aria-pressed',String(control.dataset.value===interval));
  }
  // Product links carry the selected interval when opened in a new tab.
  for(const link of root.querySelectorAll('.p-header a[href*="interval="]')){
    const address=new URL(link.href);
    address.searchParams.set('interval',interval);
    link.href=address.href;
  }
  const canAnimate=!matchMedia('(prefers-reduced-motion: reduce)').matches;
  for(const plan of root.querySelectorAll('.p-plan[data-plan]')){
    const amounts=plan.querySelector('.p-plan-terms');
    amounts.innerHTML=pricingAmounts(plan.dataset.plan,interval);
    if(canAnimate){
      amounts.querySelector('.p-plan-price').animate?.(
        [{opacity:.55,transform:'translateY(4px)'},{opacity:1,transform:'translateY(0)'}],
        {duration:220,easing:'cubic-bezier(.22,1,.36,1)'}
      );
    }
  }
  const cadence=interval==='year'?L('Annual prices','Årspriser'):L('Monthly prices','Månedspriser');
  const amounts=['portfolio','pro'].map(tier=>planName(tier)+' USD '+total(tier,interval)).join(', ');
  root.querySelector('.p-interval-announcement').textContent=cadence+'. '+amounts+'.';
}
function pricingPlanDetails(tier){
  return tier==='portfolio'?{
    intro:L('Track the investments and cash you manage yourself.','Følg investeringene og kontantene du forvalter selv.'),
    features:[
      L('Holdings, transactions and cash','Beholdninger, transaksjoner og kontanter'),
      L('Allocation and cost basis','Fordeling og kostpris'),
      L('Watchlists, news and portfolio explanations','Overvåkingslister, nyheter og porteføljeforklaringer'),
    ],
  }:{
    intro:L('Everything in Portfolio, plus institutional θ Cloud probability charts, 4,096-path scenario analytics and risk-first execution.','Alt i Portfolio, pluss institusjonelle θ Cloud-sannsynlighetsgrafer, scenarioanalyse med 4 096 forløp og risikostyrt utførelse.'),
    features:[
      L('Multi-pane Supercharts: θ Cloud density cones, VPVR Volume Profile, RSI/MACD, drawings & 2× split view','Flerpanels Supercharts: θ Cloud-tetthetskjegler, VPVR-volumprofil, RSI/MACD, tegninger og 2× todeling'),
      L('4,096-path conditional scenario engine, Quant Confluence matrix & institutional screener heatmap','Scenariomotor med 4 096 betingede forløp, Quant Confluence-matrise og institusjonelt varmekart'),
      L('θ Auto stop/target risk sizer, 95% 1D VaR stress tester, broker sync & 24/7 automated crypto bots','θ Auto stopp/mål risikokalkulator, 95 % 1D VaR-stresstest, meglerkobling og 24/7 kryptoroboter'),
    ],
  };
}

function pricingPlanCard(tier,showAvailability){
  const {intro,features}=pricingPlanDetails(tier);
  const {label,action}=pricingCardAction(tier);
  return `<section class="p-plan" data-plan="${tier}" aria-labelledby="plan-${tier}">
    <h2 id="plan-${tier}">${planName(tier)}</h2>
    <p>${intro}</p>
    <div class="p-plan-terms">${pricingAmounts(tier,intent.interval)}</div>
    ${showAvailability?`<p class="p-meta p-plan-availability">${publicPurchaseNote(tier)}</p>`:''}
    <ul class="p-plan-inclusions">${features.map(title=>`<li>${title}</li>`).join('')}</ul>
    <div class="p-plan-bottom">
      ${button(label,action,'p-primary',`data-tier="${tier}" aria-describedby="plan-${tier}"`)}
    </div>
    ${pricingPreview(tier)}
  </section>`;
}

function pricingPreview(tier){
  const terminal=tier==='pro';
  const preview=terminal?workspacePreviewUrl(locale):`/assets/invest/portfolio-preview-${locale}.webp`;
  const dimensions=terminal?workspacePreviewDimensions[locale]:{width:1440,height:810};
  const alt=terminal
    ?L('Terminal Pro workspace with a sample chart, watchlist, market news and trading engine.','Terminal Pro med eksempelgraf, overvåkingsliste, markedsnyheter og handelsmotor.')
    :L('Portfolio workspace with sample holdings, valuations, allocation and cash.','Portfolio med eksempelbeholdninger, verdivurderinger, fordeling og kontanter.');
  return `<details class="p-plan-preview">
    <summary>${L('Preview workspace','Forhåndsvis arbeidsområdet')}<span class="sr-only"> · ${planName(tier)}</span></summary>
    <figure>
      <a class="p-preview-asset" href="${preview}" target="_blank" rel="noopener" aria-label="${planName(tier)} · ${L('View full-size preview (opens in a new tab)','Se forhåndsvisning i full størrelse (åpnes i en ny fane)')}">
        <img src="${preview}" alt="${alt}" width="${dimensions.width}" height="${dimensions.height}" loading="lazy" decoding="async">
      </a>
      <figcaption><span>${L('Sample data','Eksempeldata')}</span>${terminal?`<a href="${path('terminal')}">${L('Explore Terminal Pro','Utforsk Terminal Pro')} ${productArrow()}</a>`:''}</figcaption>
    </figure>
  </details>`;
}

function renderPricing(){
  surface='pricing';
  root.classList.add('p-price-page');
  const year=intent.interval==='year',tiers=['portfolio','pro'];
  const ownerAccess=owner();
  const purchaseOpen=tiers.some(tier=>publicPurchaseState(tier)==='open');
  const purchaseMixed=purchaseOpen&&tiers.some(tier=>publicPurchaseState(tier)!=='open');
  const purchaseClosed=tiers.every(tier=>publicPurchaseState(tier)==='closed');
  const portfolioTerms=publicPricingTerms('portfolio'),proTerms=publicPricingTerms('pro');
  const sharedSaving=portfolioTerms.hasSaving&&portfolioTerms.percent===proTerms.percent;
  const included=L('Included','Inkludert');
  const rows=[
    [L('Holdings, cash and transactions','Beholdninger, kontanter og transaksjoner'),included,included],
    [L('Allocation and cost basis','Fordeling og kostpris'),included,included],
    [L('Watchlist, news and economic calendar','Overvåkingsliste, nyheter og økonomisk kalender'),L('Portfolio context','Porteføljekontekst'),L('Full views, screener & heatmap','Full visning, skjerm og varmekart')],
    [L('Supercharts, θ Cloud, VPVR/POC, RSI/MACD & 2× split','Supercharts, θ Cloud, VPVR/POC, RSI/MACD og 2× split'),'—',included],
    [L('4,096-path scenario engine & Quant Confluence','Scenariomotor (4 096 forløp) og Quant Confluence'),'—',L('Multi-timeframe confluence & AI review','Fler-tidsramme-konfluens og KI-vurdering')],
    [L('Position Risk Sizer & 95% 1D VaR stress tester','Posisjonskalkulator og 95 % 1D VaR-stresstest'),'—',included],
    [L('24/7 crypto desk, paper wallet & automated bots','24/7 kryptodesk, papirlommebok og automatiske roboter'),'—',L('6 quant presets + live backtest lab','6 quant-strategier + direkte tilbaketest')],
    [L('Broker sync, CSV import and order routing','Meglersynkronisering, CSV-import og ordreruting'),'—',L('Supported accounts & separate consent','Støttede kontoer og eget samtykke')],
  ];
  shell(`<main class="p-shell p-membership p-membership-pricing" id="workspace" tabindex="-1">
    <header class="p-price-heading p-membership-heading">
      <div class="p-membership-intro">
        <h1>${L('Plans and pricing','Abonnementer og priser')}</h1>
      </div>
      <canvas class="p-membership-sky" data-nortivo-sky data-sky-drift aria-hidden="true"></canvas>
      <div class="p-membership-art" aria-hidden="true"></div>
    </header>
    <div class="p-plan-control-row">
      <div class="p-billing-toggle">
        <div class="p-billing-switch" role="group" aria-label="${L('Billing interval','Betalingsintervall')}">
          ${button(L('Monthly','Månedlig'),'interval','',`data-value="month" aria-pressed="${!year}"`)}
          ${button(L('Annually','Årlig'),'interval','',`data-value="year" aria-pressed="${year}"`)}
        </div>
        <span class="p-saving">${sharedSaving?L(`Save ${portfolioTerms.percent}% annually`,`Spar ${portfolioTerms.percent} % årlig`):L('Annual billing upfront','Årsbetaling på forskudd')}</span>
      </div>
      ${ownerAccess?`<p class="p-pricing-owner p-meta">${L('Owner access includes both workspaces.','Eiertilgang inkluderer begge arbeidsområdene.')}</p>`:''}
      ${catalog?.readiness?.market?.provider==="Nortivo's Engine"?`<p class="p-meta p-pricing-engine">${L("Powered by Nortivo's Engine — first-party quotes, charts, filings & macro calendar.","Drevet av Nortivo's Engine — egne kurser, grafer, børsmeldinger og makrokalender.")}</p>`:''}
      ${!ownerAccess&&purchaseOpen&&!purchaseMixed?`<p class="p-meta p-pricing-state">${L('Subscriptions are available.','Abonnementer er tilgjengelige.')}</p>`:''}
      ${!ownerAccess&&!purchaseOpen?`<details class="p-purchase-notice" data-kind="warning">
        <summary>${purchaseClosed?L('Subscriptions are not open yet.','Abonnementene er ikke åpnet ennå.'):L('Purchase availability is unconfirmed.','Kjøpstilgjengeligheten er ikke bekreftet.')}</summary>
        <p>${catalog?.readiness?.market?.provider==="Nortivo's Engine"?L("Market data, filings and macro schedules run on Nortivo's Engine. Payment checkout and supported brokerage connections must be verified before purchases open.",'Markedsdata, børsmeldinger og makrokalender kjører på Nortivo\'s Engine. Betaling og støttede meglerkoblinger må bekreftes før kjøp åpnes.'):L('Required commercial data, news, calendar and payment connections must be verified before purchases open.','Nødvendige tilkoblinger for kommersielle markedsdata, nyheter, kalender og betaling må bekreftes før kjøp åpnes.')} ${canRegister()?L('Free account registration is available.','Gratis kontoregistrering er tilgjengelig.'):L('Registration opens when verification email is configured.','Registrering åpner når bekreftelsespost er konfigurert.')}</p>
      </details>`:''}
    </div>
    <span class="sr-only p-interval-announcement" role="status" aria-atomic="true"></span>
    <div class="p-plan-grid">${tiers.map(tier=>pricingPlanCard(tier,!ownerAccess&&purchaseMixed)).join('')}</div>
    <details class="p-compare" id="compare-workspaces" ${location.hash==='#compare-workspaces'?'open':''}>
      <summary>${L('Compare all features','Sammenlign alle funksjoner')}</summary>
      <div class="p-table-wrap" role="region" tabindex="0" aria-label="${L('Plan comparison','Sammenligning av abonnementer')}">
        <table><thead><tr><th scope="col">${L('Capability','Funksjon')}</th><th scope="col">Portfolio</th><th scope="col">Terminal Pro</th></tr></thead>
        <tbody>${rows.map(([capability,portfolio,pro])=>`<tr><th scope="row">${capability}</th><td>${portfolio}</td><td>${pro}</td></tr>`).join('')}</tbody></table>
      </div>
    </details>
    <p class="p-meta p-pricing-disclosure">${L('Prices in USD, plus any taxes shown at checkout. No free trial. Data coverage varies by provider. Broker and exchange fees may apply.','Priser i USD, pluss eventuelle avgifter som vises ved betaling. Ingen gratis prøveperiode. Datadekning varierer etter leverandør. Megler- og børsavgifter kan tilkomme.')}</p>
    ${footer()}
  </main>`,'pricing');
  if(location.hash==='#compare-workspaces')root.querySelector('#compare-workspaces')?.scrollIntoView();
}

async function loadPortfolio(id=selectedPortfolioId){const result=await api('product-portfolio',{params:id?{portfolioId:id}:{}});if(id){portfolio=result.portfolio;summary=result.summary;selectedPortfolioId=portfolio?.id||id;}else{portfolios=result.portfolios||[];if(portfolios.length){selectedPortfolioId=portfolios[0].id;return loadPortfolio(selectedPortfolioId);}portfolio=null;summary=null;}return result;}
function subscriptionNotice(){const bill=snapshot?.billing||{};if(!user())return '';if(!user().emailVerified)return `<div class="p-banner" data-kind="warning"><p>${L('Verify your email to save private records and choose a subscription.','Bekreft e-posten for å lagre private registreringer og velge et abonnement.')}</p>${button(L('Verify email','Bekreft e-post'),'verification')}</div>`;if(owner())return `<div class="p-banner" data-kind="owner"><p><strong>${L('Owner access','Eiertilgang')}</strong><br>${L('No Nortivo subscription is required for your account.','Du trenger ikke et Nortivo-abonnement for kontoen din.')}</p>${bill.customerId||bill.subscriptionId?button(L('Manage existing billing','Administrer eksisterende betaling'),'billing'):''}</div>`;if(['pending','incomplete','payment_pending','processing'].includes(bill.status)||new URLSearchParams(location.search).get('billing')==='pending')return `<div class="p-banner" data-kind="warning"><p><strong>${L('Confirming your payment','Bekrefter betalingen din')}</strong><br>${L('Your access updates automatically when payment completes.','Tilgangen din oppdateres automatisk når betalingen er fullført.')}</p>${button(L('Check payment','Kontroller betaling'),'refresh-billing')}</div>`;if(!paid())return `<div class="p-banner"><p><strong>${L('Your saved records remain available','De lagrede registreringene er beholdt')}</strong><br>${ready()?L('A subscription lets you add records and use the included tools.','Et abonnement lar deg legge til registreringer og bruke de inkluderte verktøyene.'):L('Subscriptions are not open yet. Your account and existing records remain available.','Abonnementene er ikke åpnet ennå. Kontoen og eksisterende registreringer er tilgjengelige.')}</p>${button(L('Plans & billing','Abonnement og betaling'),'billing')}</div>`;if(bill.cancelAtPeriodEnd||bill.changePending)return `<div class="p-banner" data-kind="warning"><p>${bill.cancelAtPeriodEnd?L('Your subscription ends on','Abonnementet ditt avsluttes'):L('Your plan change is scheduled for','Abonnementsendringen er planlagt til')} ${date(bill.currentPeriodEnd||bill.changePending?.effectiveAt)}.</p>${button(L('Manage subscription','Administrer abonnement'),'billing')}</div>`;return '';}
function currencyChoices(value='USD'){return ['USD','NOK','EUR','GBP','SEK','DKK','CHF','CAD','JPY'].map(currency=>`<option ${currency===value?'selected':''}>${currency}</option>`).join('');}
function portfolioGuestIntroduction() {
  const signup=canRegister();
  const steps=[
    [L('Create a portfolio','Opprett en portefølje'),L('Choose a name and a display currency.','Velg navn og visningsvaluta.')],
    [L('Add holdings or cash','Legg til beholdninger eller kontanter'),L('Record quantities and known purchase costs. You can leave missing dates or costs open.','Registrer antall og kjent kostpris. Du kan la ukjente datoer og kostnader stå åpne.')],
    [L('Review your history','Se historikken din'),L('Follow transactions, deposits and withdrawals over time.','Følg transaksjoner, innskudd og uttak over tid.')]
  ];
  return `<main class="p-shell p-guest-portfolio" id="workspace" tabindex="-1">
    <section class="p-onboarding" aria-labelledby="portfolio-title">
      <div class="p-guest-intro">
        <canvas class="p-guest-sky" data-nortivo-sky data-sky-drift aria-hidden="true"></canvas>
        <a class="p-guest-parent" href="/${locale}/">${productArrow(true)}Nortivo Invest</a>
        <h1 id="portfolio-title">${L('Your portfolio','Din portefølje')}</h1>
        <p class="p-guest-lead">${L('Track your holdings, cash and transactions in one place.','Følg beholdninger, kontanter og transaksjoner på ett sted.')}</p>
        <div class="p-actions">${signup?button(L('Create free account','Opprett gratis konto'),'signup','p-primary','aria-describedby="portfolio-entry-access"'):''}${button(L('Sign in','Logg inn'),'login',signup?'p-guest-secondary':'p-primary')}</div>
      </div>
      <div class="p-guest-desk">
        <section class="p-guest-access" aria-labelledby="portfolio-access-title">
          <h2 id="portfolio-access-title">${L('Portfolio access','Porteføljetilgang')}</h2>
          <p id="portfolio-entry-access">${signup?L('Account registration is free.','Det er gratis å opprette konto.'):''} ${L('An active subscription lets you add holdings, cash and transactions.','Med et aktivt abonnement kan du registrere beholdninger, kontanter og transaksjoner.')} ${ready('portfolio')?'':L('Portfolio purchases are not open yet.','Kjøp av Portfolio er ikke åpnet ennå.')}</p>
          <a class="p-guest-plans" href="${productHref('pricing')}">${L('Compare plans','Sammenlign abonnementer')} <span aria-hidden="true">→</span></a>
        </section>
        <ol class="p-guest-steps" aria-label="${L('Setting up a portfolio','Slik setter du opp en portefølje')}">${steps.map(([label,description])=>`<li><strong>${label}</strong><p>${description}</p></li>`).join('')}</ol>
      </div>
    </section>${footer()}</main>`;
}
function portfolioPage(){surface='workspace';destroyChart();root.classList.remove('p-price-page','p-terminal');document.title=L('Portfolio · Nortivo','Portefølje · Nortivo');if(!summary&&!user()){shell(portfolioGuestIntroduction());return;}const holdings=summary?.holdings||[],currency=summary?.displayCurrency||portfolio?.displayCurrency||'USD',tabs=[['holdings',L('Holdings','Beholdninger')],['transactions',L('Transactions','Transaksjoner')],['history',L('History','Historikk')],['insights',L('Research','Analyse')],['settings',L('Settings','Innstillinger')]];let body='';if(summary){const content=view==='transactions'?transactionsPanel():view==='history'?portfolioHistory():view==='settings'?portfolioSettings():view==='insights'?`<div class="p-stack">${aiPanel(false)}${newsPanel(false)}${calendarPanel(false)}</div>`:holdingsPanel(holdings,currency);body=`${portfolios.length>1?`<label class="p-field p-toolbar"><span>${L('Portfolio','Portefølje')}</span><select id="product-portfolio-select">${portfolios.map(item=>`<option value="${esc(item.id)}" ${item.id===selectedPortfolioId?'selected':''}>${esc(item.name)}</option>`).join('')}</select></label>`:''}<dl class="p-summary"><div><dt>${L('Current value','Nåverdi')}</dt><dd>${money(summary.totalValue,currency)}</dd><small>${summary.valuationStatus==='complete'?L('All holdings valued','Alle beholdninger verdsatt'):L('Partial valuation','Delvis verdsettelse')}</small></div><div><dt>${L('Unrealized gain / loss','Urealisert gevinst / tap')}</dt><dd>${money(summary.displayUnrealizedPnl,currency)}</dd><small>${L('Uses available cost and FX','Bruker tilgjengelig kostpris og valuta')}</small></div><div><dt>${L('Cash','Kontanter')}</dt><dd>${summary.cash?.length===1?money(summary.cash[0].amount,summary.cash[0].currency):L('By currency','Per valuta')}</dd><small>${L('Original currencies retained','Opprinnelige valutaer beholdes')}</small></div><div><dt>${L('Net contributions','Netto innskudd')}</dt><dd>${currencyMap(summary.netContributions)}</dd><small>${L('Deposits less withdrawals','Innskudd minus uttak')}</small></div></dl>${summary.valuationStatus!=='complete'?`<div class="p-banner" data-kind="warning"><div><strong>${L('Some values are missing','Noen verdier mangler')}</strong><p>${L('This total excludes unavailable prices or exchange rates.','Totalen utelater utilgjengelige kurser eller valutakurser.')}</p><details><summary>${L('View missing data','Se manglende data')}</summary><p>${L('Prices','Kurser')}: ${esc((summary.missingPrices||[]).map(x=>typeof x==='string'?x:x.symbol||x.instrumentId).join(', ')||'—')}<br>${L('FX','Valuta')}: ${esc((summary.missingFx||[]).map(x=>typeof x==='string'?x:JSON.stringify(x)).join(', ')||'—')}</p></details></div>${button(L('Set manual value','Sett manuell verdi'),'valuation','',!paid()?'disabled':'')}</div>`:''}<div class="p-toolbar" role="group" aria-label="${L('Portfolio views','Porteføljevisninger')}">${tabs.map(([key,label])=>button(label,'portfolio-view',view===key?'selected':'',`data-view="${key}" aria-pressed="${view===key}"`)).join('')}${button(L('Refresh','Oppdater'),'refresh-portfolio')}</div><div class="p-grid"><div class="p-stack">${content}${['holdings','transactions'].includes(view)?cashPanel():''}</div><aside class="p-stack">${view==='insights'?portfolioWatchlistPanel():allocationPanel(holdings,currency)}${view==='holdings'?panel(L('Portfolio context','Porteføljekontekst'),`<p>${L('Choose a holding to use it as context in Research. Manual records and broker positions stay separate.','Velg en beholdning for å bruke den som grunnlag i Analyse. Manuelle registreringer og meglerposisjoner holdes adskilt.')}</p>${button(L('Open Research','Åpne Analyse'),'portfolio-view','',`data-view="insights"`)}`):''}</aside></div>`;}else{const action=paid()?'new-portfolio':'billing',label=paid()?L('Create portfolio','Opprett portefølje'):L('View plans','Se abonnementer');body=`<section class="p-onboarding p-panel"><div class="p-panel-body"><h2>${L('Start your portfolio','Start porteføljen din')}</h2><p>${L('Track holdings, cash and transactions in your own portfolio. You can start with an existing position even when its original purchase date is unknown.','Følg beholdninger, kontanter og transaksjoner i din egen portefølje. Du kan starte med en eksisterende beholdning selv om opprinnelig kjøpsdato er ukjent.')}</p><p class="p-inline-note" id="portfolio-entry-access">${owner()?L('Owner access includes portfolio records without a subscription.','Eiertilgang inkluderer porteføljeregistreringer uten abonnement.'):L('Creating an account is free. Adding holdings, cash and transactions requires an active subscription.','Det er gratis å opprette konto. Registrering av beholdninger, kontanter og transaksjoner krever et aktivt abonnement.')} ${!owner()&&!ready('portfolio')?L('Portfolio purchases are not open yet.','Kjøp av Portfolio er ikke åpnet ennå.'):''}</p><div class="p-actions">${button(label,action,'p-primary','aria-describedby="portfolio-entry-access"')}<a class="p-button" href="${productHref('terminal',{tier:'pro',returnPath:path('terminal')})}">${L('Open Terminal Pro','Åpne Terminal Pro')}</a></div><ol class="pt-source-list"><li><strong>${L('Create a portfolio','Opprett en portefølje')}</strong><p>${L('Choose its name and display currency.','Velg navn og visningsvaluta.')}</p></li><li><strong>${L('Add holdings or cash','Legg til beholdninger eller kontanter')}</strong><p>${L('Enter quantities and known purchase costs. Missing details stay unknown.','Registrer antall og kjent kostpris. Manglende opplysninger forblir ukjente.')}</p></li><li><strong>${L('Record activity over time','Registrer aktivitet over tid')}</strong><p>${L('Build history from actual transactions and dated observations.','Bygg historikk fra faktiske transaksjoner og daterte observasjoner.')}</p></li></ol></div></section>`;}shell(`<main class="p-shell" id="workspace" tabindex="-1"><header class="p-page-heading"><div><h1>${summary?esc(summary.name):L('Your portfolio','Din portefølje')}</h1><p>${L('Manual holdings, cash and transactions.','Manuelle beholdninger, kontanter og transaksjoner.')}</p></div>${summary?`<div class="p-actions">${button(L('New portfolio','Ny portefølje'),'new-portfolio','',!paid()?'disabled':'')}${button(L('Add holding','Legg til beholdning'),'opening','p-primary',!paid()?'disabled':'')}</div>`:''}</header>${subscriptionNotice()}${body}${footer()}</main>`);el('#product-portfolio-select')?.addEventListener('change',async e=>{await loadPortfolio(e.target.value);selectedInstrument=summary?.holdings?.[0]?.instrument||null;await loadContext();portfolioPage();});bindPortfolioSettings();bindAI();el('#terminal-search-form')?.addEventListener('submit',event=>{event.preventDefault();searchInstruments();});}
function holdingsPanel(holdings,currency){return `<section class="p-panel"><div class="p-panel-head"><h2>${L('Holdings','Beholdninger')}</h2><span class="p-status">${L('Manually entered','Manuelt registrert')}</span></div>${holdings.length?`<div class="p-table-wrap" role="region" tabindex="0" aria-label="${L('Scrollable data table','Rullbar datatabell')}"><table><thead><tr><th scope="col">${L('Instrument','Instrument')}</th><th scope="col" class="p-right">${L('Quantity / cost','Antall / kostpris')}</th><th scope="col" class="p-right">${L('Current value','Nåverdi')}</th><th scope="col">${L('Data','Data')}</th><th scope="col">${L('Actions','Handlinger')}</th></tr></thead><tbody>${holdings.map(holding=>`<tr><th scope="row">${button(esc(holding.instrument.symbol),'holding-context','',`data-instrument="${esc(holding.instrument.id)}"`)}<small>${esc(holding.instrument.name)}<br>${esc(holding.instrument.venue)} · ${esc(holding.instrument.currency)} · ${esc(holding.instrument.assetType)}</small>${holding.lots?.length?`<details><summary>${L('Purchase lots','Kjøpsposter')} (${holding.lots.length})</summary><ul class="p-list">${holding.lots.map(lot=>`<li class="p-meta">${decimal(lot.quantity)} · ${money(lot.costBasis,holding.costCurrency)} · ${lot.purchaseDate?esc(lot.purchaseDate):L('Date unknown','Dato ukjent')}</li>`).join('')}</ul></details>`:''}</th><td class="p-right p-mono">${decimal(holding.quantity)}<small>${money(holding.costBasis,holding.costCurrency||holding.instrument.currency)}</small></td><td class="p-right p-mono">${money(holding.displayValue,currency)}<small>${money(holding.marketPrice,holding.marketCurrency||holding.instrument.currency)} / ${L('unit','enhet')}<br>${L('Unrealized','Urealisert')}: ${money(holding.unrealizedPnl,holding.costCurrency||holding.instrument.currency)}</small></td><td>${holding.valuationSource==='manual'?L('Manual valuation','Manuell verdi'):holding.valuationSource==='unavailable'?L('Unavailable','Utilgjengelig'):esc(holding.valuationSource||'—')}<small>${date(holding.asOf)}<br>${stateLabel(holding.status||'')}</small></td><td><div class="p-actions">${button(L('Record trade','Registrer handel'),'trade-transaction','',`data-instrument="${esc(holding.instrument.id)}" ${!paid()?'disabled':''}`)}${button(L('Set value','Sett verdi'),'valuation','',`data-instrument="${esc(holding.instrument.id)}" ${!paid()?'disabled':''}`)}</div></td></tr>`).join('')}</tbody></table></div>`:`<div class="p-empty"><h2>${L('Add what you already own','Legg til det du allerede eier')}</h2><p>${L('Use an opening position for existing holdings. Purchase dates can remain unknown. Future activity goes in the transaction ledger.','Bruk en åpningsbeholdning for det du allerede eier. Kjøpsdato kan være ukjent. Ny aktivitet føres i transaksjonshistorikken.')}</p>${button(L('Add holding','Legg til beholdning'),'opening','p-primary',!paid()?'disabled':'')}</div>`}<div class="p-panel-body"><p class="p-meta">${L('Corporate actions are not automatically applied. If a split is missing, record a split once after checking your broker records. Never adjust both quantity and a second split record. Today’s price change is not your investment return.','Selskapshendelser justeres ikke automatisk. Hvis en splitt mangler, registrer den én gang etter å ha kontrollert meglerens opplysninger. Ikke juster både antall og en ekstra splittpost. Dagens kursendring er ikke avkastningen på investeringen din.')}</p></div></section>`;}
function cashPanel(){return panel(L('Cash by currency','Kontanter per valuta'),`${summary?.cash?.length?`<ul class="p-list">${summary.cash.map(item=>`<li class="p-actions"><strong class="p-mono">${money(item.amount,item.currency)}</strong><span class="p-meta">${item.displayValue===null?L('FX unavailable','Valutakurs utilgjengelig'):money(item.displayValue,summary.displayCurrency)}</span></li>`).join('')}</ul>`:`<p class="p-muted">${L('No cash movements recorded. Add a deposit to establish your cash balance.','Ingen kontantbevegelser registrert. Legg til et innskudd for å etablere kontantbeholdningen.')}</p>`}<div class="p-actions">${button(L('Deposit','Innskudd'),'cash-transaction','',`data-kind="deposit" ${!paid()?'disabled':''}`)}${button(L('Withdrawal','Uttak'),'cash-transaction','',`data-kind="withdrawal" ${!paid()?'disabled':''}`)}${button(L('Dividend','Utbytte'),'cash-transaction','',`data-kind="dividend" ${!paid()?'disabled':''}`)}</div>`);}
function allocationPanel(holdings,currency){const valued=holdings.filter(item=>item.displayValue!==null);return panel(L('Allocation','Fordeling'),`${valued.length?`<ul class="p-list">${valued.map(holding=>`<li class="p-actions"><strong>${esc(holding.instrument.symbol)}</strong><span class="p-mono">${money(holding.displayValue,currency)}</span>${holding.allocationPercent!==undefined&&holding.allocationPercent!==null?`<span>${decimal(holding.allocationPercent)}%</span>`:''}</li>`).join('')}${(summary.cash||[]).map(cash=>`<li class="p-actions"><span>${L('Cash','Kontanter')} ${esc(cash.currency)}</span><strong class="p-mono">${money(cash.displayValue,currency)}</strong></li>`).join('')}</ul>`:`<p class="p-muted">${L('Allocation appears when holdings have supported prices and currency conversion.','Fordeling vises når beholdningene har støttede kurser og valutaomregning.')}</p>`}<p class="p-inline-note">${L('Incomplete prices or FX make allocation partial. Conversion timestamps and sources are shown with the valuation.','Manglende kurser eller valuta gir en delvis fordeling. Omregningens tidspunkt og kilde vises med verdsettelsen.')}</p>${fxDisclosure()}`);}
function kindLabel(kind){return ({opening:L('Opening position','Åpningsbeholdning'),opening_position:L('Opening position','Åpningsbeholdning'),buy:L('Buy','Kjøp'),sell:L('Sell','Salg'),deposit:L('Deposit','Innskudd'),withdrawal:L('Withdrawal','Uttak'),dividend:L('Dividend','Utbytte'),split:L('Split','Splitt')})[kind]||kind;}
function transactionsPanel(){const transactions=displayTransactions();return `<section class="p-panel"><div class="p-panel-head"><h2>${L('Transaction ledger','Transaksjonshistorikk')}</h2>${button(L('Add transaction','Legg til transaksjon'),'transaction','p-primary',!paid()?'disabled':'')}</div>${transactions.length?`<div class="p-table-wrap" role="region" tabindex="0" aria-label="${L('Scrollable data table','Rullbar datatabell')}"><table><thead><tr><th>${L('Type / date','Type / dato')}</th><th>${L('Instrument / currency','Instrument / valuta')}</th><th>${L('Quantity / amount','Antall / beløp')}</th><th>${L('Status','Status')}</th><th>${L('Actions','Handlinger')}</th></tr></thead><tbody>${[...transactions].reverse().map(transaction=>`<tr><td>${kindLabel(transaction.kind||transaction.type)}<small>${transaction.date||transaction.purchaseDate?esc(transaction.date||transaction.purchaseDate):L('Purchase date unknown','Kjøpsdato ukjent')}</small></td><td>${esc(transaction.instrument?.symbol||transaction.instrumentId||'—')}<small>${esc(transaction.currency||transaction.instrument?.currency||'')}</small></td><td class="p-mono">${decimal(transaction.quantity??transaction.amount)}<small>${transaction.unitPrice||transaction.unitCost?money(transaction.unitPrice||transaction.unitCost,transaction.currency||transaction.instrument?.currency):''}${transaction.fees?` · ${L('fees','gebyrer')} ${money(transaction.fees,transaction.currency||transaction.instrument?.currency)}`:''}</small></td><td>${transaction.voided||transaction.status==='void'?L('Voided','Annullert'):L('Recorded','Registrert')}<small>${esc(transaction.notes||'')}</small></td><td>${!transaction.voided&&transaction.status!=='void'?`<div class="p-actions">${button(L('Correct','Korriger'),'correct-transaction','',`data-id="${esc(transaction.id)}" ${!paid()?'disabled':''}`)}${button(L('Void','Annuller'),'void-transaction','p-danger',`data-id="${esc(transaction.id)}" ${!paid()?'disabled':''}`)}</div>`:'—'}</td></tr>`).join('')}</tbody></table></div>`:`<div class="p-empty"><h2>${L('Build a reliable record','Bygg en pålitelig historikk')}</h2><p>${L('Record buys, sells, deposits, withdrawals and dividends. Corrections and voids revalidate the entire ledger before saving.','Registrer kjøp, salg, innskudd, uttak og utbytte. Korreksjoner og annulleringer validerer hele historikken før lagring.')}</p></div>`}</section>`;}
function portfolioHistory(){const history=summary?.history||[];return panel(L('Recorded history','Registrert historikk'),`<p class="p-muted">${L('History starts with recorded observations. Opening holdings do not establish a past performance curve, dividend income or time-weighted return. Realized gains require enough dated trade history.','Historikken starter med registrerte observasjoner. Åpningsbeholdninger skaper ikke en tidligere resultatkurve, utbytteinntekt eller tidsvektet avkastning. Realiserte gevinster krever tilstrekkelig datert handelshistorikk.')}</p><dl class="p-detail"><div><dt>${L('Realized gains by currency','Realiserte gevinster per valuta')}</dt><dd>${currencyMap(summary.realizedPnl)}</dd></div><div><dt>${L('Recorded dividends by currency','Registrert utbytte per valuta')}</dt><dd>${currencyMap(summary.dividends)}</dd></div></dl>${history.length?`<div class="p-table-wrap" role="region" tabindex="0" aria-label="${L('Scrollable data table','Rullbar datatabell')}"><table><thead><tr><th>${L('Observation','Observasjon')}</th><th>${L('Value','Verdi')}</th><th>${L('Data status','Datastatus')}</th></tr></thead><tbody>${history.map(item=>`<tr><td>${date(item.asOf||item.recordedAt)}</td><td class="p-mono">${money(item.totalValue,item.currency||item.displayCurrency||summary.displayCurrency)}</td><td>${esc(item.valuationStatus||'—')}</td></tr>`).join('')}</tbody></table></div>`:`<div class="p-notice warning p-inline-note">${L('There is not enough recorded history to show performance. Deposits and withdrawals are cash flows, not investment gains.','Det er ikke nok registrert historikk til å vise avkastning. Innskudd og uttak er kontantstrømmer, ikke investeringsgevinst.')}</div>`}`);}
function portfolioSettings(){return panel(L('Portfolio settings','Porteføljeinnstillinger'),`<form id="product-portfolio-settings" class="p-form"><div class="p-fields">${field(L('Portfolio name','Porteføljenavn'),'name',portfolio.name,'text','required maxlength="80"')}<label class="p-field"><span>${L('Display currency','Visningsvaluta')}</span><select name="displayCurrency">${currencyChoices(portfolio.displayCurrency)}</select><small>${L('FX conversion does not change the original transaction currency.','Valutaomregning endrer ikke transaksjonens opprinnelige valuta.')}</small></label></div>${formActions(L('Save settings','Lagre innstillinger'))}</form>`);}
function bindPortfolioSettings(){bindForm('#product-portfolio-settings',async data=>{await portfolioCommand({type:'portfolio_settings',...data});portfolioPage();});}
async function portfolioCommand(command,id=requestId()){const result=await api('product-portfolio',{method:'POST',body:{requestId:id,command:{...command,...(command.type!=='portfolio_create'?{portfolioId:selectedPortfolioId}:{})}}});portfolio=result.portfolio;summary=result.summary;selectedPortfolioId=portfolio.id;const list=await api('product-portfolio');portfolios=list.portfolios||[];return result;}
function newPortfolio(){showDialog(L('Create portfolio','Opprett portefølje'),`<p class="p-muted">${L('Manually entered records stay separate from connected broker accounts.','Manuelle registreringer holdes adskilt fra tilkoblede meglerkontoer.')}</p><form id="new-portfolio-form" class="p-form"><div class="p-fields">${field(L('Name','Navn'),'name','','text','required maxlength="80" placeholder="'+L('Long-term investments','Langsiktige investeringer')+'"')}<label class="p-field"><span>${L('Display currency','Visningsvaluta')}</span><select name="displayCurrency">${currencyChoices(locale==='nb'?'NOK':'USD')}</select></label></div>${formActions(L('Create portfolio','Opprett portefølje'))}</form>`);const id=requestId();bindForm('#new-portfolio-form',async data=>{await portfolioCommand({type:'portfolio_create',...data},id);closeDialog();portfolioPage();openLedger('opening_position');},{scope:dialog});}
function instrumentFields(instrument=null){return `<div class="p-field full"><label for="instrument-query">${L('Search supported instruments','Søk i støttede instrumenter')}</label><div class="p-password"><input id="instrument-query" name="instrumentQuery" type="search" placeholder="${L('Symbol or company name','Symbol eller selskapsnavn')}" value="${esc(instrument?.symbol||'')}">${button(L('Search','Søk'),'instrument-search')}</div><div id="instrument-results" aria-live="polite"></div><small>${L('Select the exact instrument and venue. If coverage is unavailable, enter a manual instrument with a distinct identifier.','Velg riktig instrument og handelsplass. Hvis dekning mangler, registrer et manuelt instrument med egen identifikator.')}</small></div>${field(L('Instrument identifier','Instrumentidentifikator'),'instrumentId',instrument?.id||'','text','required maxlength="120"',L('Use the supported ID or manual:your-unique-id.','Bruk støttet ID eller manual:din-unike-id.'))}${field(L('Symbol','Symbol'),'symbol',instrument?.symbol||'','text','required maxlength="24"')}${field(L('Instrument name','Instrumentnavn'),'instrumentName',instrument?.name||'','text','required maxlength="160"')}${field(L('Venue / exchange','Handelsplass / børs'),'venue',instrument?.venue||'','text','required maxlength="24"')}<label class="p-field"><span>${L('Trading currency','Handelsvaluta')}</span><select name="currency">${currencyChoices(instrument?.currency||'USD')}</select></label><label class="p-field"><span>${L('Asset type','Aktivatype')}</span><select name="assetType">${[['stock',L('Stock','Aksje')],['etf','ETF'],['manual',L('Manual / unsupported','Manuell / uten dekning')]].map(([key,label])=>`<option value="${key}" ${instrument?.assetType===key?'selected':''}>${label}</option>`).join('')}</select></label>`;}
function instrumentFromForm(data){return {id:data.instrumentId,symbol:data.symbol,name:data.instrumentName,venue:data.venue,currency:data.currency,assetType:data.assetType};}
function openLedger(kind='buy',transactionId=null,instrumentId=null){const transactions=displayTransactions(),existing=transactionId?transactions.find(item=>item.id===transactionId):null;if(existing)kind=existing.kind||existing.type;const opening=['opening','opening_position'].includes(kind);if(opening)kind='opening_position';const instrument=existing?.instrument||portfolio?.instruments?.[existing?.instrumentId]||(summary?.holdings||[]).find(item=>item.instrument.id===instrumentId)?.instrument||null;selectedInstrument=instrument;const cash=['deposit','withdrawal'].includes(kind),dividend=kind==='dividend',split=kind==='split';showDialog(existing?L('Correct transaction','Korriger transaksjon'):opening?L('Add opening holding','Legg til åpningsbeholdning'):L('Record transaction','Registrer transaksjon'),`<p class="p-muted">${opening?L('Use this for an existing holding. Leave the purchase date blank when it is unknown.','Bruk dette for en eksisterende beholdning. La kjøpsdatoen stå tom når den er ukjent.'):L('Dates and currency must match your records. The complete ledger is checked before saving.','Datoer og valuta må stemme med registreringene dine. Hele historikken kontrolleres før lagring.')}</p>${!opening&&!existing?`<div class="p-toolbar" role="group" aria-label="${L('Transaction type','Transaksjonstype')}">${['buy','sell','deposit','withdrawal','dividend','split'].map(value=>button(kindLabel(value),'ledger-kind','',`data-kind="${value}" data-instrument="${esc(instrumentId||'')}" aria-pressed="${kind===value}"`)).join('')}</div>`:''}<form id="ledger-form" class="p-form"><div class="p-fields">${!cash?instrumentFields(instrument):`<label class="p-field"><span>${L('Currency','Valuta')}</span><select name="currency">${currencyChoices(existing?.currency||summary.displayCurrency)}</select></label>`}${!cash&&!split&&!dividend?field(L('Quantity (decimal allowed)','Antall (desimaler tillatt)'),'quantity',existing?.quantity||'','text','inputmode="decimal" pattern="[0-9]+([.][0-9]+)?" required',L('Use a dot as the decimal separator.','Bruk punktum som desimalskilletegn.')):''}${!cash&&!split&&!dividend?field(opening?L('Average unit cost','Gjennomsnittlig kostpris per enhet'):L('Unit price','Kurs per enhet'),opening?'unitCost':'unitPrice',existing?.unitCost||existing?.unitPrice||'','text',`inputmode="decimal" pattern="[0-9]+([.][0-9]+)?" ${opening?'':'required'}`,opening?L('Leave blank if purchase cost is unknown.','La stå tomt hvis kostprisen er ukjent.'):''):''}${cash||dividend?field(L('Amount','Beløp'),'amount',existing?.amount||'','text','inputmode="decimal" pattern="[0-9]+([.][0-9]+)?" required'):''}${split?field(L('Split ratio (new units per old unit)','Splittforhold (nye enheter per gammel enhet)'),'ratio',existing?.ratio||'','text','inputmode="decimal" pattern="[0-9]+([.][0-9]+)?" required',L('For 2-for-1 enter 2. This does not create a second price adjustment.','Skriv 2 ved 2-for-1. Dette oppretter ikke en ekstra kursjustering.')):''}${field(opening?L('Purchase date (optional)','Kjøpsdato (valgfritt)'):L('Transaction date','Transaksjonsdato'),opening?'purchaseDate':'date',existing?.purchaseDate||existing?.date||'','date',opening?'':'required')}${!split&&!cash?field(L('Fees in transaction currency','Gebyrer i transaksjonsvaluta'),'fees',existing?.fees||'0','text','inputmode="decimal" pattern="[0-9]+([.][0-9]+)?" required'):''}<label class="p-field full"><span>${L('Notes (optional)','Notater (valgfritt)')}</span><textarea name="notes" maxlength="1000">${esc(existing?.notes||'')}</textarea></label></div>${formActions(existing?L('Validate and save correction','Valider og lagre korreksjon'):L('Save record','Lagre registrering'))}</form>`);const id=requestId();bindForm('#ledger-form',async data=>{const record={...(opening?{}:{kind}),...(!cash?{instrument:instrumentFromForm(data),instrumentId:data.instrumentId}:{}),currency:data.currency,fees:data.fees||'0',notes:data.notes||''};if(opening){record.quantity=data.quantity;record.unitCost=data.unitCost;record.purchaseDate=data.purchaseDate||null;}else{record.date=data.date;if(cash||dividend)record.amount=data.amount;else if(split)record.ratio=data.ratio;else{record.quantity=data.quantity;record.unitPrice=data.unitPrice;}}await portfolioCommand(existing?{type:'transaction_correct',transactionId:existing.id,replacement:{...record,kind:opening?'opening':kind}}:{type:opening?'opening_position':'transaction_add',...record},id);closeDialog();view='transactions';portfolioPage();notify(L('Ledger validated and saved.','Historikken er validert og lagret.'));},{scope:dialog});}
async function searchInstruments(){const query=el('#instrument-query',dialog)||el('#terminal-instrument-query'),results=el('#instrument-results',dialog)||el('#terminal-instrument-results');if(!query||!results)return;results.innerHTML=`<p class="p-meta">${L('Searching…','Søker…')}</p>`;try{if(isTerminal()&&terminalMode==='sample'){const term=query.value.trim().toLowerCase();instrumentResults=(sampleState?.catalog||[]).filter(item=>!term||`${item.symbol} ${item.name}`.toLowerCase().includes(term)).map(item=>({...item,id:item.symbol,venue:'SAMPLE'}));}else{const data=await api('product-catalog',{params:{q:query.value}});instrumentResults=data.instruments||[];}results.innerHTML=instrumentResults.length?`<ul class="p-list">${instrumentResults.map((item,index)=>`<li>${button(terminalInstrumentResult(item),'instrument-select','',`data-index="${index}"`)}</li>`).join('')}</ul>`:`<p class="p-meta">${isTerminal()?L('No matching instruments in this data source. Try an exact symbol or company name.','Ingen matchende instrumenter i denne datakilden. Prøv et nøyaktig symbol eller selskapsnavn.'):L('No supported match. You can enter a manual identifier with its venue and currency in the holding form.','Ingen støttede treff. Du kan registrere en manuell identifikator med handelsplass og valuta i beholdningsskjemaet.')}</p>`;}catch(error){results.innerHTML=`<p class="p-error" role="alert">${esc(errorText(error))}</p>`;}}
function manualValuation(instrumentId){const holdings=summary?.holdings||[];if(!holdings.length){notify(L('Add a holding before entering its value.','Legg til en beholdning før du registrerer verdien.'));return;}showDialog(L('Set a manual valuation','Sett en manuell verdi'),`<p class="p-muted">${L('This is your own price observation. It remains explicitly labeled manual and is never described as a live provider quote.','Dette er din egen kursobservasjon. Den er tydelig merket som manuell og beskrives aldri som en direkte leverandørkurs.')}</p><form id="valuation-form" class="p-form"><label class="p-field"><span>${L('Instrument','Instrument')}</span><select name="instrumentId">${holdings.map(holding=>`<option value="${esc(holding.instrument.id)}" ${holding.instrument.id===instrumentId?'selected':''}>${esc(holding.instrument.symbol)} · ${esc(holding.instrument.venue)} · ${esc(holding.instrument.currency)}</option>`).join('')}</select></label><div class="p-fields">${field(L('Price per unit','Kurs per enhet'),'price','','text','inputmode="decimal" pattern="[0-9]+([.][0-9]+)?" required')}<label class="p-field"><span>${L('Price currency','Kursvaluta')}</span><select name="currency">${currencyChoices((holdings.find(h=>h.instrument.id===instrumentId)||holdings[0]).instrument.currency)}</select></label>${field(L('Observation time','Observasjonstidspunkt'),'asOf','','datetime-local','required')}</div>${formActions(L('Save manual value','Lagre manuell verdi'))}</form>`);const id=requestId();bindForm('#valuation-form',async data=>{await portfolioCommand({type:'valuation_set',...data,asOf:new Date(data.asOf).toISOString()},id);closeDialog();portfolioPage();},{scope:dialog});}
function voidTransaction(id){showDialog(L('Void this transaction?','Annullere transaksjonen?'),`<p>${L('The original record stays in the audit history. The entire ledger will be recalculated and the change will be rejected if it leaves invalid quantities or cash.','Den opprinnelige registreringen beholdes i revisjonshistorikken. Hele historikken beregnes på nytt, og endringen avvises hvis antall eller kontanter blir ugyldige.')}</p><form id="void-form">${formActions(L('Validate and void','Valider og annuller'))}</form>`);const receipt=requestId();bindForm('#void-form',async()=>{await portfolioCommand({type:'transaction_void',transactionId:id},receipt);closeDialog();portfolioPage();},{scope:dialog});}

function minorAmount(value,currency='USD'){if(value===null||value===undefined)return '—';try{const amount=BigInt(value),negative=amount<0n,abs=negative?-amount:amount;return money(`${negative?'-':''}${abs/100n}.${String(abs%100n).padStart(2,'0')}`,currency);}catch{return '—';}}
function billingStatus(value){return ({none:L('No active subscription','Ingen aktivt abonnement'),active:L('Active','Aktivt'),past_due:L('Payment needs attention','Betaling trenger oppfølging'),unpaid:L('Unpaid','Ubetalt'),incomplete:L('Payment pending','Betaling venter'),incomplete_expired:L('Checkout expired','Betalingsøkten er utløpt'),canceled:L('Ended','Avsluttet'),expired:L('Expired','Utløpt'),trialing:L('Billing status requires review','Betalingsstatus må kontrolleres')})[value]||L('Confirming your payment','Bekrefter betalingen din');}
function membershipBillingDetails(billing,{showPlan=true}={}){
  const tier=billing.tier||(paid()?snapshot.entitlements.tier:null);
  const interval=['month','year'].includes(billing.interval)?billing.interval:null;
  const ended=['canceled','incomplete_expired'].includes(billing.status);
  const rows=[
    [L('Current plan','Nåværende abonnement'),showPlan&&tier&&planName(tier)],
    [L('Billing interval','Betalingsintervall'),interval&&(interval==='year'?L('Annual','Årlig'):L('Monthly','Månedlig'))],
    [ended?L('Last billing period ended','Siste betalingsperiode avsluttet'):billing.cancelAtPeriodEnd?L('Access ends','Tilgangen avsluttes'):L('Next renewal','Neste fornyelse'),billing.currentPeriodEnd&&date(billing.currentPeriodEnd)]
  ].filter(([,value])=>value);
  return rows.length?`<dl class="p-detail">${rows.map(([name,value])=>`<div><dt>${name}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`:'';
}
function membershipBillingActions(billing,allowCancellation){
  const hasBilling=Boolean(billing.customerId||billing.subscriptionId);
  if(!hasBilling)return '';
  const pending=['pending','incomplete','payment_pending','processing'].includes(billing.status);
  const refresh=button(L('Refresh billing','Oppdater betaling'),'refresh-billing',pending||!billing.customerId?'p-primary':'');
  const portal=billing.customerId?button(L('Invoices & payment method','Fakturaer og betalingsmåte'),'portal',pending||billing.cancelAtPeriodEnd?'':'p-primary'):'';
  const resume=billing.cancelAtPeriodEnd?button(L('Keep subscription','Behold abonnementet'),'resume','p-primary'):'';
  const cancel=allowCancellation&&!billing.cancelAtPeriodEnd?button(L('Cancel at period end','Si opp ved periodeslutt'),'cancel-plan','p-danger'):'';
  const primary=resume||((pending||!billing.customerId)?refresh:portal);
  const remaining=[portal,refresh,cancel].filter(action=>action&&action!==primary).join('');
  return `<div class="p-actions p-billing-primary">${primary}</div>
    ${remaining?`<details class="p-billing-more p-disclosure">
      <summary>${L('More billing actions','Flere betalingsvalg')}</summary>
      <div class="p-actions">${remaining}</div>
    </details>`:''}`;
}

function ownerBillingPanels(billing={}){
  const existing=Boolean(billing.customerId||billing.subscriptionId);
  const ownerAccess=panel(L('Owner access','Eiertilgang'),`<p class="p-subscription-access">${L('No subscription required. Your account includes Terminal Pro and Portfolio tools.','Du trenger ikke abonnement. Kontoen din inkluderer verktøyene i Terminal Pro og Portfolio.')}</p>
    <p class="p-meta">${L('Unlimited owner requests. Provider limits, usage charges and trading safety controls still apply.','Ubegrensede eierforespørsler. Leverandørgrenser, brukspriser og sikkerhetskontroller for handel gjelder fortsatt.')}</p>`);
  const existingBilling=existing?panel(L('Existing billing','Eksisterende betaling'),`<span class="p-status">${billingStatus(billing.status)}</span>
    <p>${L('These billing records are separate from your owner access. Nothing has been cancelled automatically.','Disse betalingsregistreringene er adskilt fra eiertilgangen din. Ingenting er sagt opp automatisk.')}</p>
    ${membershipBillingDetails(billing)}${membershipPendingChange(billing.changePending)}${membershipBillingActions(billing,Boolean(billing.subscriptionId))}`):'';
  return `<div class="p-account-grid p-subscription-grid">${ownerAccess}${existingBilling}</div>`;
}

function membershipPendingChange(change){
  if(!change)return '';
  return `<div class="p-notice warning"><strong>${L('Pending change','Ventende endring')}</strong> · ${esc(stateLabel(change.kind||''))} ${change.tier?planName(change.tier):''}<br>
    ${change.effectiveAt?L('Effective','Gjelder fra'):L('Change expires','Endringen utløper')} ${date(change.effectiveAt||change.expiresAt)}.
    ${L('Your current plan stays active until the change is complete.','Nåværende abonnement forblir aktivt til endringen er fullført.')}</div>`;
}

function membershipPlanChange(){
  const selectedTier=intent.tier;
  const form=`<form id="billing-plan-form" class="p-form">
    <div class="p-billing-fields">
      <label class="p-field"><span>${L('Plan','Abonnement')}</span>
        <select name="tier">${['portfolio','pro'].map(tier=>`<option value="${tier}" ${selectedTier===tier?'selected':''}>${planName(tier)}</option>`).join('')}</select>
      </label>
      <fieldset class="p-membership-period"><legend>${L('Billing interval','Betalingsintervall')}</legend>
        ${['month','year'].map(interval=>`<label><input type="radio" name="interval" value="${interval}" ${intent.interval===interval?'checked':''}><span>${interval==='year'?L('Annually','Årlig'):L('Monthly','Månedlig')}</span></label>`).join('')}
      </fieldset>
    </div>
    <div id="billing-plan-disclosure" class="p-membership-total" role="status"></div>
    <p id="billing-readiness-note" class="p-meta" ${ready(selectedTier)?'hidden':''}>${L('Purchases are unavailable for the selected plan.','Kjøp er utilgjengelig for det valgte abonnementet.')}</p>
    ${formActions(paid()?L('Preview plan change','Forhåndsvis abonnementsendring'):L('Continue to secure checkout','Fortsett til sikker betaling'))}
  </form>`;
  const compare=`<a class="p-price-jump" href="${esc(productHref('pricing'))}#compare-workspaces">${L('Compare plans','Sammenlign abonnementer')} <span aria-hidden="true">↗</span></a>`;
  if(!paid())return panel(L('Choose a plan','Velg et abonnement'),form,compare);
  return `<div class="p-panel p-subscription-change">
    <details class="p-disclosure p-billing-change">
      <summary>${L('Change plan','Endre abonnement')}</summary>
      ${form}
      <p class="p-inline-note">${L('A downgrade takes effect at renewal by default. Your holdings, strategies and history stay saved. Stop, cancel and risk-reduction controls remain available.','En nedgradering gjelder som standard fra neste fornyelse. Beholdninger, strategier og historikk beholdes. Stopp-, kansellerings- og risikoreduserende kontroller forblir tilgjengelige.')}</p>
    </details>
    ${compare}
  </div>`;
}

function subscriptionPanels(billing){
  const current=paid();
  const subscription=panel(current?planName(snapshot.entitlements.tier):L('Your subscription','Abonnementet ditt'),`<span class="p-status">${billingStatus(billing.status)}</span>
    ${current?'':`<p>${L('Your saved records and account security are available.','Du har tilgang til lagrede opplysninger og kontosikkerhet.')}</p>`}
    ${membershipBillingDetails(billing,{showPlan:!current})}
    ${membershipPendingChange(billing.changePending)}${membershipBillingActions(billing,current)}
    ${billing.mode==='test'?`<p class="p-sandbox-note">${L('Test billing · Purchases here do not create a live subscription.','Testbetaling · Kjøp her oppretter ikke et aktivt abonnement.')}</p>`:''}`);
  return `<div class="p-account-grid p-subscription-grid">${subscription}${membershipPlanChange()}</div>`;
}

async function accountPage(tab='account'){
tab=tab==='billing'?'billing':'account';const entering=surface!=='account'||accountTab!==tab;surface='account';accountTab=tab;if(!user()){intent.returnPath=path('portfolio')+'?tab='+tab;persistIntent();authScreen('login');return;}const workspace=accountWorkspace(),address=new URL(productHref('portfolio'),location.origin);address.searchParams.set('tab',tab);address.searchParams.set('workspace',workspace);address.searchParams.delete('auth');history.replaceState(null,'',address.pathname+address.search);destroyChart();root.classList.remove('p-price-page','p-terminal');const billing=snapshot.billing||{};shell(`<main class="p-shell p-membership p-membership-account" data-membership-tab="${tab}" ${entering?'data-membership-enter':''} id="workspace" tabindex="-1">
<header class="p-membership-heading"><div class="p-membership-intro"><h1>${tab==='billing'?L('Subscription','Abonnement'):L('Account security','Kontosikkerhet')}</h1><p class="p-membership-identity">${esc(user().email)} <span>${user().emailVerified?L('Email verified','E-post bekreftet'):L('Email not verified','E-post ikke bekreftet')}</span></p></div><canvas class="p-membership-sky" data-nortivo-sky data-sky-drift aria-hidden="true"></canvas>
      <div class="p-membership-art" aria-hidden="true"></div></header>
<div class="p-membership-nav"><div class="p-toolbar" role="group" aria-label="${L('Account views','Kontovisninger')}">${button(L('Subscription','Abonnement'),'billing','',`aria-pressed="${tab==='billing'}"`)}${button(L('Security & sessions','Sikkerhet og økter'),'account','',`aria-pressed="${tab!=='billing'}"`)}</div><div class="p-actions">${button(L('Back to workspace','Tilbake til arbeidsområdet'),'workspace')}${button(L('Sign out','Logg ut'),'logout')}</div></div>
${tab==='billing'?owner()?ownerBillingPanels(billing):subscriptionPanels(billing):`<div class="p-account-grid">${panel(L('Password','Passord'),`<form id="password-change-form" class="p-form">${password(L('Current password','Nåværende passord'),'currentPassword')}${password(L('New password','Nytt passord'),'password','new-password')}${formActions(L('Change password','Endre passord'))}</form><p class="p-inline-note">${L('Changing your password revokes all sessions. Sign in again afterward.','Når du endrer passordet, avsluttes alle økter. Logg inn på nytt etterpå.')}</p>`)}${panel(L('Authenticator security','Sikkerhet med autentiseringsapp'),`<p>${snapshot.capabilities?.mfaEnabled?L('Authenticator protection is enabled. Confirm sensitive brokerage and execution actions with a current code.','Autentisering er aktivert. Bekreft sensitive megler- og utførelseshandlinger med en gjeldende kode.'):L('Set up an authenticator before sensitive brokerage and automation controls. Save recovery codes somewhere private.','Sett opp en autentiseringsapp før du bruker sensitive megler- og automatiseringskontroller. Oppbevar gjenopprettingskodene privat.')}</p><div class="p-actions">${snapshot.capabilities?.mfaEnabled?button(L('Confirm a sensitive action','Bekreft en sensitiv handling'),'stepup')+button(L('Disable authenticator','Deaktiver autentiseringsapp'),'mfa-disable','p-danger'):button(L('Set up authenticator','Sett opp autentiseringsapp'),'mfa-enroll','p-primary',snapshot.capabilities?.mfa===false?'disabled':'')}</div>`)}${panel(L('Active sessions','Aktive økter'),`<div id="product-sessions" class="p-loading" role="status">${L('Loading your sessions…','Laster øktene dine…')}</div><div class="p-actions">${button(L('Refresh sessions','Oppdater økter'),'sessions')}${button(L('Sign out all sessions','Logg ut alle økter'),'revoke-all','p-danger')}</div>`)}${panel(L('Account records','Kontoregistreringer'),`<p>${L('Your account, billing, existing history and brokerage safety controls remain available after paid access ends. Guest sample records stay separate from your private account.','Kontoen, betaling, eksisterende historikk og meglerens sikkerhetskontroller forblir tilgjengelige etter at betalt tilgang avsluttes. Gjestens eksempelregistreringer er adskilt fra den private kontoen.')}</p><div class="p-actions">${button(L('Export portfolio records','Eksporter porteføljeregistreringer'),'export-portfolio','',!selectedPortfolioId?'disabled':'')}${button(L('Export legacy paper ledger','Eksporter tidligere papirhistorikk'),'export-legacy')}${button(L('Request account deletion','Be om kontosletting'),'request-deletion','p-danger')}</div><p class="p-inline-note">${L('For account deletion, contact support so recurring billing and broker connections can be resolved together.','Kontakt kundestøtte for sletting av konto, slik at løpende betaling og meglertilkoblinger håndteres samlet.')}</p>`)}</div>`}${footer()}</main>`,accountWorkspace());if(tab==='billing'&&!owner()){const form=el('#billing-plan-form');const disclosure=()=>{const tier=form.elements.tier.value,interval=form.elements.interval.value;for(const option of form.elements.tier.options)option.textContent=planName(option.value)+' · USD '+total(option.value,interval)+' / '+(interval==='year'?L('year','år'):L('month','måned'));form.querySelector('[type=submit]').disabled=!ready(tier);el('#billing-readiness-note').hidden=ready(tier);el('#billing-plan-disclosure').textContent=publicBillingDisclosure(tier,interval);};form.addEventListener('change',()=>{intent={...intent,tier:form.elements.tier.value,interval:form.elements.interval.value};persistIntent();disclosure();});disclosure();bindForm('#billing-plan-form',async data=>{if(!ready(data.tier))throw{code:'BILLING_NOT_READY'};intent={...intent,...data};await post('product-select-plan',intent);if(paid()){const preview=await postBilling('product-change-preview',data);if(preview)showPlanPreview(preview,data);}else await checkout();});}else if(tab!=='billing'){bindForm('#password-change-form',async data=>{await post('product-change-password',data);clearPrivateWorkspace();authScreen('login');notify(L('Password changed. Sign in again.','Passordet er endret. Logg inn på nytt.'));});await loadSessions();}
}
async function loadSessions(){const node=el('#product-sessions');if(!node)return;try{const data=await api('product-sessions');node.classList.remove('p-loading');node.innerHTML=`<ul class="p-list">${(data.sessions||[]).map(item=>`<li><div class="p-actions"><strong>${item.current?L('This session','Denne økten'):L('Other session','Annen økt')}</strong>${button(L('Revoke','Avslutt'),'revoke-session','',`data-id="${esc(item.id)}"`)}</div><span class="p-meta">${L('Created','Opprettet')}: ${date(item.createdAt)} · ${L('Expires','Utløper')}: ${date(item.expiresAt)}</span></li>`).join('')}</ul>`;}catch(error){node.textContent=errorText(error);node.className='p-error';}}
async function checkout(){if(owner()){await accountPage('billing');return;}if(!user()){authScreen('signup');return;}if(!user().emailVerified){verificationScreen();return;}if(!ready())throw{code:'BILLING_NOT_READY'};if(paid()){await accountPage('billing');return;}const result=await postBilling('product-checkout',{tier:intent.tier,interval:intent.interval});if(!result)return;const url=safeWebUrl(result.url);if(!url)throw{code:'CHECKOUT_UNAVAILABLE',message:L('Checkout could not be opened. Retry from billing.','Betalingssiden kunne ikke åpnes. Prøv igjen fra betaling.')};location.assign(url);}
function showPlanPreview(preview,selection){showDialog(L('Review subscription change','Se gjennom abonnementsendringen'),`<p><strong>${planName(selection.tier)}</strong> · ${selection.interval==='year'?L(`USD ${total(selection.tier,'year')} upfront annually`,`USD ${total(selection.tier,'year')} på forskudd årlig`):L(`USD ${total(selection.tier,'month')} monthly`,`USD ${total(selection.tier,'month')} månedlig`)}</p><dl class="p-detail"><div><dt>${L('Charge due now (server preview)','Beløp nå (forhåndsvisning fra server)')}</dt><dd class="p-mono">${minorAmount(preview.amountDue,preview.currency||'USD')}</dd></div><div><dt>${L('Effective date','Virkningsdato')}</dt><dd>${date(preview.effectiveAt)}</dd></div><div><dt>${L('Future recurring charge','Fremtidig fast abonnementsbeløp')}</dt><dd class="p-mono">${preview.futureRecurring&&Number.isSafeInteger(preview.futureRecurring.amountMinor)?minorAmount(preview.futureRecurring.amountMinor,preview.futureRecurring.currency)+' / '+(preview.futureRecurring.interval==='year'?L('year','år'):L('month','måned')):'—'}</dd></div><div><dt>${L('Preview expires','Forhåndsvisningen utløper')}</dt><dd>${date(preview.expiresAt)}</dd></div></dl><div class="p-notice">${preview.immediate?L('The upgrade takes effect only after payment is confirmed. An unpaid upgrade leaves your existing paid access in place.','Oppgraderingen gjelder først etter bekreftet betaling. En ubetalt oppgradering beholder den eksisterende betalte tilgangen.'):L('This change is scheduled for renewal. Your current plan remains in place until the stated date.','Endringen er planlagt fra fornyelsen. Nåværende abonnement gjelder frem til oppgitt dato.')}</div><form id="plan-confirm-form">${formActions(L('Confirm change','Bekreft endring'))}</form>`);const id=requestId();bindForm('#plan-confirm-form',async()=>{const result=await postBilling('product-change',{requestId:id,...selection,previewId:preview.previewId});if(!result)return;if(result.paymentRequired&&safeWebUrl(result.paymentUrl)){await refreshSnapshot();showDialog(L('Complete upgrade payment','Fullfør oppgraderingsbetalingen'),`<p>${L('Your current plan stays active until payment is confirmed. Complete authentication or payment with Stripe.','Nåværende abonnement beholdes til betalingen er bekreftet. Fullfør autentisering eller betaling hos Stripe.')}</p><a class="p-button p-primary" href="${esc(safeWebUrl(result.paymentUrl))}">${L('Continue payment','Fortsett betalingen')}</a>`);return;}await refreshSnapshot();closeDialog();await accountPage('billing');notify(L('Change submitted. Billing status is confirmed by the server.','Endringen er sendt. Betalingsstatus bekreftes av serveren.'));},{scope:dialog});}
function confirmCancellation(){showDialog(L('Cancel at period end?','Si opp ved periodeslutt?'),`<p>${L('Your purchased access continues until','Den betalte tilgangen varer til')} <strong>${date(snapshot.billing.currentPeriodEnd)}</strong>. ${L('Records stay saved. New Pro analysis and risk-increasing automation stop when access ends. Existing positions are not sold automatically.','Registreringene beholdes. Ny Pro-analyse og automatisering som øker risiko, stanser når tilgangen avsluttes. Eksisterende posisjoner selges ikke automatisk.')}</p><form id="cancel-plan-form">${formActions(L('Schedule cancellation','Planlegg oppsigelse'))}</form>`);const id=requestId();bindForm('#cancel-plan-form',async()=>{if(!await postBilling('product-cancel',{requestId:id}))return;await refreshSnapshot();closeDialog();accountPage('billing');},{scope:dialog});}
function mfaEnroll(){showDialog(L('Set up authenticator','Sett opp autentiseringsapp'),`<form id="mfa-enroll-form" class="p-form">${password(L('Confirm your password','Bekreft passordet'))}${formActions(L('Create authenticator setup','Opprett autentiseringsoppsett'))}</form>`);bindForm('#mfa-enroll-form',async data=>{const setup=await post('product-mfa-enroll',data);showDialog(L('Add to your authenticator','Legg til i autentiseringsappen'),`<p>${L('Enter this setup key in your authenticator app. It is private and appears only during setup.','Skriv inn denne oppsettnøkkelen i autentiseringsappen. Den er privat og vises bare under oppsettet.')}</p><code class="p-key">${esc(setup.secret)}</code><form id="mfa-confirm-form" class="p-form">${field(L('Six-digit authenticator code','Sekssifret kode fra autentiseringsappen'),'code','','text','inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" required')}${formActions(L('Confirm authenticator','Bekreft autentiseringsappen'))}</form>`);bindForm('#mfa-confirm-form',async values=>{const confirmed=await post('product-mfa-confirm',values);await refreshSnapshot();showDialog(L('Save your recovery codes','Ta vare på gjenopprettingskodene'),`<p>${L('Store these privately. Each code can be used once when your authenticator is unavailable. They will not be shown again.','Oppbevar disse privat. Hver kode kan brukes én gang når autentiseringsappen er utilgjengelig. De vises ikke på nytt.')}</p><code class="p-key">${(confirmed.recoveryCodes||[]).map(esc).join('<br>')}</code>${button(L('I have saved the codes','Jeg har lagret kodene'),'finish-mfa','p-primary')}`);},{scope:dialog});},{scope:dialog});}
function stepUp(scope='security'){showDialog(L('Confirm sensitive action','Bekreft sensitiv handling'),`<form id="stepup-form" class="p-form"><label class="p-field"><span>${L('Action scope','Handlingsområde')}</span><select name="scope">${[['security',L('Account security','Kontosikkerhet')],['broker',L('Broker connection','Meglertilkobling')],['execution',L('Order and automation','Ordre og automatisering')]].map(([value,label])=>`<option value="${value}" ${value===scope?'selected':''}>${label}</option>`).join('')}</select></label>${field(L('Authenticator or recovery code','Autentiseringskode eller gjenopprettingskode'),'code','','text','autocomplete="one-time-code" required maxlength="40"')}${formActions(L('Confirm','Bekreft'))}</form>`);bindForm('#stepup-form',async data=>{await post('product-mfa-stepup',securityInput(data));closeDialog();notify(L('Sensitive action confirmed for this session. Retry your intended action.','Sensitiv handling er bekreftet for denne økten. Prøv den ønskede handlingen på nytt.'));},{scope:dialog});}
function disableMfa(){showDialog(L('Disable authenticator','Deaktiver autentiseringsapp'),`<form id="mfa-disable-form" class="p-form">${password(L('Password','Passord'))}${field(L('Authenticator or recovery code','Autentiseringskode eller gjenopprettingskode'),'code','','text','autocomplete="one-time-code" required maxlength="40"')}${formActions(L('Disable authenticator','Deaktiver autentiseringsapp'))}</form>`);bindForm('#mfa-disable-form',async data=>{await post('product-mfa-disable',securityInput(data));closeDialog();snapshot=null;session=null;authScreen('login');notify(L('Authenticator disabled. Sign in again.','Autentiseringsappen er deaktivert. Logg inn på nytt.'));},{scope:dialog});}
function newsPanel(compact=false){const items=news.filter(item=>!newsSymbol||item.symbols?.includes(newsSymbol));return panel(compact?L('Relevant news','Relevante nyheter'):L('Publisher news','Nyheter fra utgivere'),`${items.length?`<div class="pt-news-feed">${items.slice(0,compact?3:12).map(item=>`<article><p class="p-source">${esc(item.source||L('Source unavailable','Kilde utilgjengelig'))} · ${date(item.publishedAt)}</p><h3>${safeWebUrl(item.url)?`<a href="${esc(safeWebUrl(item.url))}" target="_blank" rel="noopener noreferrer">${esc(item.title)}</a>`:esc(item.title)}</h3>${item.summary?`<p>${esc(item.summary)}</p>`:''}${item.symbols?.length?`<p class="p-meta">${esc(item.symbols.join(' · '))}</p>`:''}</article>`).join('')}</div>`:unavailable('news',has('news.read'))}<p class="p-source">${L('Original reporting is separate from AI-generated explanations.','Original journalistikk er adskilt fra KI-genererte forklaringer.')}</p>`,`${status('news',has('news.read'))}${!compact?button(L('Search & filters','Søk og filtre'),'news-full'):''}`);}
function calendarPanel(compact=false){return panel(L('Economic calendar','Økonomisk kalender'),`${events.length?`<ul class="p-list">${events.slice(0,compact?3:12).map(item=>`<li><strong>${esc(item.title)}</strong><span class="p-meta">${date(item.time)} · ${esc(item.country)} · ${esc(item.currency)} · ${esc(item.importance||'')}</span>${compact?'':`<p class="p-meta">${L('Actual','Faktisk')}: ${esc(item.actual??'—')} · ${L('Consensus','Konsensus')}: ${esc(item.consensus??'—')} · ${L('Previous','Forrige')}: ${esc(item.previous??'—')} · ${L('Revised','Revidert')}: ${esc(item.revised??'—')} ${esc(item.unit||'')}</p>`}${safeWebUrl(item.url)?`<a class="p-meta" href="${esc(safeWebUrl(item.url))}" target="_blank" rel="noopener noreferrer">${esc(item.source||L('Original source','Originalkilde'))}</a>`:''}${reminderControls(item)}</li>`).join('')}</ul>`:unavailable('calendar')}<p class="p-source">${L('Times use your current timezone','Tidene bruker gjeldende tidssone')}: ${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}. ${L('No background reminders are enabled.','Ingen bakgrunnspåminnelser er aktivert.')}</p>`,`${status('calendar')}${isTerminal()?button(L('All events','Alle hendelser'),'calendar-full'):button(L('Reminders','Påminnelser'),'reminders-list')}`);}
function aiPanel(advanced=false){const usage=snapshot?.ai||{},included=has(advanced?'ai.advanced':'ai.basic'),state=dataState(snapshot?.readiness?.ai,included),available=['current','delayed','closed'].includes(state),canSubmit=available||(state==='unverified'&&snapshot?.readiness?.ai?.configured===true&&snapshot?.readiness?.ai?.authorized===true),context=selectedInstrument?`${esc(selectedInstrument.symbol)} · ${esc(selectedInstrument.venue||'')} · ${advanced?resolution:esc(summary?.name||L('Portfolio','Portefølje'))}`:esc(summary?.name||L('No instrument selected','Ingen instrumenter valgt'));return panel(advanced?L('AI research','KI-analyse'):L('Portfolio explanation','Porteføljeforklaring'),`<div class="pt-context"><span>${context}</span><span class="p-status" data-state="${state}">${rawStateName(state)}</span></div>${advanced?stockChecks():''}<p class="p-meta">${L('An on-demand explanation using available, timestamped evidence. It cannot place orders or change your risk limits.','En forklaring på forespørsel med tilgjengelig, tidsstemplet grunnlag. Den kan ikke legge inn ordrer eller endre risikogrenser.')}</p><form id="product-ai-form" class="p-form">${advanced?researchEvidenceField():''}<label class="p-field"><span>${L('Your question','Spørsmålet ditt')}</span><textarea name="question" maxlength="4000" required ${!included||!canSubmit?'disabled':''} placeholder="${advanced?L('What should I understand about this instrument or recorded signal?','Hva bør jeg forstå om dette instrumentet eller registrerte signalet?'):L('Explain my allocation or a portfolio term…','Forklar fordelingen min eller et porteføljebegrep…')}"></textarea></label><div class="p-actions"><button type="submit" class="p-primary" ${!included||!canSubmit?'disabled':''}>${L('Ask for an explanation','Be om en forklaring')}</button></div>${errorSlot()}</form>${!canSubmit?unavailable('ai',included):''}<p class="p-source">${included?owner()&&usage.unlimited===true?L('Owner requests: Unlimited. Provider availability and usage charges still apply.','Eierforespørsler: Ubegrenset. Leverandørens tilgjengelighet og brukspriser gjelder fortsatt.'):`${L('Remaining requests','Forespørsler igjen')}: ${usage.remainingRequests??'—'} / ${usage.requestLimit??'—'} · ${L('Resets','Nullstilles')}: ${date(usage.resetAt)}`:L('Your subscription does not include this AI tool. Availability is shown separately above.','Abonnementet ditt inkluderer ikke dette KI-verktøyet. Tilgjengeligheten vises separat ovenfor.')}</p>${aiAnswer?`<article class="p-ai-answer"><strong>${L('AI-generated explanation','KI-generert forklaring')}</strong><p>${esc(aiAnswer.text||aiAnswer.answer||'')}</p><p class="p-source">${L('Analysis requested','Analyse forespurt')}: ${date(aiAnswer.evidenceAsOf||aiAnswer.asOf)}</p>${aiAnswer.uncertainty?`<p>${esc(aiAnswer.uncertainty)}</p>`:''}${Array.isArray(aiAnswer.sources)?`<ul class="pt-source-list">${aiAnswer.sources.map(source=>`<li>${safeWebUrl(source.url)?`<a target="_blank" rel="noopener noreferrer" href="${esc(safeWebUrl(source.url))}">${esc(source.title||source.name||source.url)}</a>`:esc(source.title||source.name||'')}<span class="p-meta">${esc(aiSourceDate(source))}</span></li>`).join('')}</ul>`:''}</article>`:''}`);}
function researchFilingCompany() {
  const selected = selectedInstrument;
  return researchCompanies.find(company => {
    if (company.symbol !== selected?.symbol) return false;
    if (terminalMode === 'sample') return true;
    const venue = company.exchange === 'Nasdaq' ? 'XNAS' : 'ARCX';
    return selected.id === `${venue}:${company.symbol}:USD`;
  });
}

function researchEvidenceField() {
  const filing = researchFilingCompany();
  const quote = selectedInstrument && !snapshot?.readiness?.market?.privateOwnerUse;
  return `<label class="p-field">
    <span>${L('Evidence to use','Grunnlag for forklaringen')}</span>
    <select name="evidence">
      ${filing ? `<option value="filing">${L('Filed annual results','Innrapporterte årsresultater')} · ${esc(filing.symbol)}</option>` : ''}
      ${quote&&engineAccess()?`<option value="stock">${L('Daily trend and risk','Daglig trend og risiko')}</option><option value="intraday">${L('Intraday setup and costs','Intradag og kostnader')}</option>`:''}
      ${quote ? `<option value="quote">${L('Provider quote, when permitted','Leverandørkurs, når tillatt')} · ${esc(selectedInstrument.symbol)}</option>` : ''}
      <option value="education">${L('General concepts','Generelle begreper')}</option>
    </select>
  </label>`;
}

function bindAI() {
  bindForm('#product-ai-form', async data => {
    const advanced = isTerminal();
    const version = sessionVersion;
    const instrumentId = selectedInstrument?.id;
    const context = {};
    if (advanced) {
      if (['stock','intraday'].includes(data.evidence))Object.assign(context,{analysis:data.evidence,instrumentId});
      if (data.evidence === 'filing') context.filingInstrumentId = instrumentId;
      if (data.evidence === 'quote') context.instrumentId = instrumentId;
    } else {
      if (selectedPortfolioId) context.portfolioId = selectedPortfolioId;
      if (selectedInstrument) context.instrumentId = selectedInstrument.id;
    }
    const result = await api('product-ai', {
      method: 'POST',
      body: {requestId: requestId(), question: data.question, kind: advanced ? 'advanced' : 'basic', ...context},
    });
    if (version !== sessionVersion || (advanced && instrumentId !== selectedInstrument?.id)) return;
    await refreshSnapshot();
    if (version !== sessionVersion || (advanced && instrumentId !== selectedInstrument?.id)) return;
    aiAnswer = result;
    renderWorkspace();
  });
}

function aiSourceDate(source) {
  if (source.basis !== 'filed_snapshot') return date(source.asOf);
  const fiscalDate = value => new Intl.DateTimeFormat(locale === 'nb' ? 'nb-NO' : 'en-GB', {
    dateStyle: 'medium', timeZone: 'UTC',
  }).format(new Date(value));
  return `${L('Period end','Periodeslutt')} ${fiscalDate(source.asOf)}${source.filedAt ? ` · ${L('Filed','Innrapportert')} ${fiscalDate(source.filedAt)}` : ''}`;
}
async function loadContext(){
  if(!isTerminal()&&!selectedInstrument&&summary?.holdings?.length)selectedInstrument=summary.holdings[0].instrument;
  const version=sessionVersion;newsSymbol=selectedInstrument?.symbol||'';
  await Promise.allSettled([
    loadMarketNews(newsSymbol),
    api('product-calendar').then(data=>{if(version===sessionVersion){events=data.events||[];refreshOverviewFeed('calendar','.pt-terminal-calendar',terminalCalendarPanel);}}),
    loadReminders()
  ]);
}

function allBrokerConnections(){return (brokerStatus?.connections||snapshot?.broker?.connections||[]).filter(c=>c&&c.status==='connected');}
function tradableConnections(){return allBrokerConnections().filter(c=>c.canTrade!==false);}
function supportedDirectBrokers(){
  if(Array.isArray(brokerStatus?.supportedBrokers)&&brokerStatus.supportedBrokers.length)return brokerStatus.supportedBrokers;
  if(Array.isArray(snapshot?.broker?.supportedBrokers)&&snapshot.broker.supportedBrokers.length)return snapshot.broker.supportedBrokers;
  return [
    {id:'trading212',name:'Trading 212',badge:'T212',category:'stocks',usSupported:false,assetClasses:['stocks','etfs'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'US & EU Stocks · EU / NO / UK Accounts',manageUrl:'https://app.trading212.com/',fields:[{name:'apiKey',label:'Trading 212 API Key',secret:false,placeholder:'API Key from Settings → API'},{name:'apiSecret',label:'Trading 212 API Secret (optional for legacy keys)',secret:true,optional:true,primaryOptional:true,placeholder:'API Secret from Settings → API'}],guide:'Connect your Trading 212 Practice or Live account with your API key and secret from Settings → API.'},
    {id:'etoro',name:'eToro (Public API)',badge:'ETOR',category:'stocks',usSupported:true,assetClasses:['stocks','etfs','crypto'],modes:['paper','live'],canTrade:true,orderTypes:['market'],region:'US / Europe / Norway / UK / Global',manageUrl:'https://api-portal.etoro.com/',fields:[{name:'apiKey',label:'eToro Public API Key',secret:false,placeholder:'x-api-key'},{name:'userKey',label:'eToro User Key',secret:true,placeholder:'x-user-key (Demo or Real)'}],guide:'eToro Web → Settings → Trading → API Key Management (Demo Paper or Real).'},
    {id:'webull',name:'Webull (OpenAPI)',badge:'WBL',category:'stocks',usSupported:true,assetClasses:['stocks','etfs','options'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'US / UK / EU / HK / JP / AU',manageUrl:'https://developer.webull.com/',fields:[{name:'appKey',label:'Webull App Key',secret:false,placeholder:'App Key'},{name:'appSecret',label:'Webull App Secret',secret:true,placeholder:'App Secret'},{name:'accountId',label:'Account ID (optional)',secret:false,optional:true,placeholder:'Auto-detected if blank'},{name:'region',label:'Region (optional · us, eu, hk)',secret:false,optional:true,placeholder:'us, eu, or hk'}],guide:'Webull Developer Portal → OpenAPI App Key & Secret (Sandbox Paper or Live).'},
    {id:'charles_schwab',name:'Charles Schwab',badge:'SCHW',category:'stocks',usSupported:true,assetClasses:['stocks','etfs','options'],modes:['live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'US & Global',manageUrl:'https://developer.schwab.com/',fields:[{name:'clientId',label:'Schwab App Key (Client ID)',secret:false,placeholder:'App Key'},{name:'clientSecret',label:'Schwab App Secret',secret:true,placeholder:'App Secret'},{name:'refreshToken',label:'OAuth Refresh Token',secret:true,placeholder:'7-day OAuth2 refresh token'},{name:'accountHash',label:'Account Hash (optional)',secret:false,optional:true,placeholder:'Auto-detected if blank'}],guide:'Schwab Developer Portal → Trader API → OAuth2 refresh token.'},
    {id:'etrade',name:'E*TRADE (Morgan Stanley)',badge:'ETRD',category:'stocks',usSupported:true,assetClasses:['stocks','etfs','options'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'US',manageUrl:'https://developer.etrade.com/',fields:[{name:'consumerKey',label:'OAuth Consumer Key',secret:false,placeholder:'Consumer Key'},{name:'consumerSecret',label:'OAuth Consumer Secret',secret:true,placeholder:'Consumer Secret'},{name:'accessToken',label:'OAuth Access Token',secret:true,placeholder:'Access Token'},{name:'tokenSecret',label:'OAuth Token Secret',secret:true,placeholder:'Token Secret'},{name:'accountIdKey',label:'Account ID Key (optional)',secret:false,optional:true,placeholder:'Auto-detected if blank'}],guide:'developer.etrade.com → OAuth 1.0a Sandbox Paper or Live.'},
    {id:'tradestation',name:'TradeStation',badge:'TS',category:'stocks',usSupported:true,assetClasses:['stocks','etfs','options','futures'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'US & Global',manageUrl:'https://www.tradestation.com/platforms-and-tools/trading-api/',fields:[{name:'clientId',label:'TradeStation API Key',secret:false,placeholder:'Client ID'},{name:'clientSecret',label:'TradeStation Secret',secret:true,placeholder:'Secret'},{name:'refreshToken',label:'OAuth Refresh Token',secret:true,placeholder:'offline_access refresh token'},{name:'accountId',label:'Account ID (optional)',secret:false,optional:true,placeholder:'Auto-detected if blank'}],guide:'TradeStation v3 API (SIM Paper & Live).'},
    {id:'alpaca_key',name:'Alpaca',badge:'ALP',category:'stocks',usSupported:true,assetClasses:['stocks','etfs','crypto'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'US & Global',manageUrl:'https://app.alpaca.markets/',fields:[{name:'apiKey',label:'API Key ID',secret:false,placeholder:'PK... or AK...'},{name:'apiSecret',label:'API Secret Key',secret:true,placeholder:'Secret Key'}],guide:'Alpaca Dashboard → API Keys → Generate New Key (Paper or Live).'},
    {id:'tastytrade',name:'tastytrade',badge:'TT',category:'stocks',usSupported:true,assetClasses:['stocks','etfs','options','crypto'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'US & Global',manageUrl:'https://my.tastytrade.com/',fields:[{name:'clientId',label:'OAuth Client ID',secret:false,placeholder:'Client ID'},{name:'clientSecret',label:'OAuth Client Secret',secret:true,placeholder:'Client Secret'},{name:'refreshToken',label:'OAuth Refresh Token',secret:true,placeholder:'Refresh Token'},{name:'accountNumber',label:'Account Number (optional)',secret:false,optional:true,placeholder:'Auto-detected if blank'}],guide:'tastytrade → Manage → Profile → API → OAuth Applications (Sandbox Paper or Live).'},
    {id:'tradier',name:'Tradier',badge:'TRD',category:'stocks',usSupported:true,assetClasses:['stocks','etfs','options'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'US & Global',manageUrl:'https://dash.tradier.com/settings/api',fields:[{name:'accessToken',label:'Tradier API Access Token',secret:true,placeholder:'Sandbox or Live Bearer token'},{name:'accountId',label:'Account ID (optional)',secret:false,optional:true,placeholder:'Auto-detected if blank'}],guide:'Tradier Dashboard → Settings → API Access (Sandbox Paper or Live).'},
    {id:'public_com',name:'Public.com',badge:'PUB',category:'stocks',usSupported:true,assetClasses:['stocks','etfs','crypto'],modes:['live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'US',manageUrl:'https://public.com/settings/api',fields:[{name:'apiSecret',label:'Public Personal API Secret',secret:true,placeholder:'Secret key from Public.com'},{name:'accountId',label:'Account ID (optional)',secret:false,optional:true,placeholder:'Auto-detected if blank'}],guide:'Public.com → Settings → API → Generate Secret Key.'},
    {id:'saxo',name:'Saxo Bank',badge:'SAXO',category:'stocks',usSupported:false,assetClasses:['stocks','etfs','fx','bonds'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit','stop'],region:'US & Global Markets · EU / NO / UK / APAC Accounts',manageUrl:'https://www.developer.saxo/openapi/token',fields:[{name:'accessToken',label:'Saxo OpenAPI Bearer Token',secret:true,placeholder:'24h Sim Token or Live OAuth Token'},{name:'accountKey',label:'Account Key (optional)',secret:false,optional:true,placeholder:'Auto-detected if blank'}],guide:'developer.saxo → OpenAPI (free 24h Sim Paper or Live).'},
    {id:'capital_com',name:'Capital.com (Stocks & ETFs)',badge:'CAP',category:'stocks',usSupported:false,assetClasses:['stocks','etfs','indices','fx'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit'],region:'US & Global Stocks · EU / NO / UK / AU Accounts',manageUrl:'https://capital.com/',fields:[{name:'apiKey',label:'Capital.com API Key',secret:false,placeholder:'X-CAP-API-KEY'},{name:'cstToken',label:'Session CST Token',secret:true,placeholder:'CST token'},{name:'securityToken',label:'Session X-SECURITY-TOKEN',secret:true,placeholder:'Security token'}],guide:'Capital.com → Settings → API integrations (Demo Paper or Live).'},
    {id:'lime_trading',name:'Lime Trading (US DMA)',badge:'LIME',category:'stocks',usSupported:true,assetClasses:['stocks','etfs','options'],modes:['live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'US Direct Market Access',manageUrl:'https://lime.co/api/',fields:[{name:'accessToken',label:'Lime API Bearer Token',secret:true,placeholder:'Bearer token'},{name:'accountNumber',label:'Account Number (optional)',secret:false,optional:true,placeholder:'e.g. 12345678@vision'}],guide:'Direct Market Access for US equities & options via api.lime.co.'},
    {id:'longbridge',name:'Longbridge (US · HK · SG Stocks)',badge:'LB',category:'stocks',usSupported:true,assetClasses:['stocks','etfs','options'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit'],region:'US / Hong Kong / Singapore / Global',manageUrl:'https://open.longbridge.com/',fields:[{name:'accessToken',label:'Longbridge OAuth2 Access Token',secret:true,placeholder:'Bearer token'}],guide:'open.longbridge.com → OAuth 2.0 Access Token (Paper or Live).'},
    {id:'questrade',name:'Questrade',badge:'QT',category:'stocks',usSupported:false,assetClasses:['stocks','etfs','options'],modes:['live'],canTrade:false,orderTypes:[],region:'US & Canadian Markets · Canada Accounts',manageUrl:'https://apphub.questrade.com/',fields:[{name:'refreshToken',label:'Questrade Refresh Token',secret:true,placeholder:'Manual token from App Hub'},{name:'accountNumber',label:'Account Number (optional)',secret:false,optional:true,placeholder:'Auto-detected if blank'}],guide:'Questrade App Hub → Personal App Refresh Token.'},
    {id:'ibkr_flex',name:'Interactive Brokers (Flex)',badge:'IBKR',category:'stocks',usSupported:true,assetClasses:['stocks','etfs','bonds'],modes:['live'],canTrade:false,orderTypes:[],region:'US / Oslo Børs / EU / Global',manageUrl:'https://portal.interactivebrokers.com/',fields:[{name:'flexToken',label:'Flex Web Service Token',secret:true,placeholder:'Flex Token'},{name:'queryId',label:'Flex Query ID',secret:false,placeholder:'Query ID'}],guide:'IBKR Portal → Performance & Reports → Flex Queries.'},
    {id:'zerodha_kite',name:'Zerodha (Kite Connect)',badge:'ZRD',category:'stocks',usSupported:false,assetClasses:['stocks','etfs','futures','options'],modes:['live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'India (NSE / BSE · 15M+ Traders)',manageUrl:'https://developers.kite.trade/',fields:[{name:'apiKey',label:'Kite Connect API Key',secret:false,placeholder:'API Key'},{name:'accessToken',label:'Kite Daily Access Token',secret:true,placeholder:'Daily session access_token'}],guide:'Zerodha Kite Connect v3 API (NSE/BSE).'},
    {id:'upstox',name:'Upstox (NSE / BSE Stocks)',badge:'UPX',category:'stocks',usSupported:false,assetClasses:['stocks','etfs','options','futures'],modes:['live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'India (NSE / BSE · 13M+ Traders)',manageUrl:'https://upstox.com/developer/api-documentation/',fields:[{name:'accessToken',label:'Upstox OAuth2 Access Token',secret:true,placeholder:'Daily Bearer token'}],guide:'Upstox API v2 Bearer token.'},
    {id:'dhan',name:'Dhan HQ (NSE / BSE Stocks)',badge:'DHAN',category:'stocks',usSupported:false,assetClasses:['stocks','etfs','options','futures'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'India (NSE / BSE · Sandbox & Live)',manageUrl:'https://dhanhq.co/',fields:[{name:'clientId',label:'Dhan Client ID',secret:false,placeholder:'Client ID'},{name:'accessToken',label:'Dhan Access Token',secret:true,placeholder:'Access Token'}],guide:'DhanHQ v2 API (Sandbox Paper & Live).'},
    {id:'angelone',name:'Angel One (SmartAPI)',badge:'ANG',category:'stocks',usSupported:false,assetClasses:['stocks','etfs','options','futures'],modes:['live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'India (NSE / BSE · 25M+ Traders)',manageUrl:'https://smartapi.angelone.in/',fields:[{name:'apiKey',label:'SmartAPI Key',secret:false,placeholder:'X-PrivateKey'},{name:'jwtToken',label:'SmartAPI Session JWT',secret:true,placeholder:'Session JWT token'}],guide:'Angel One SmartAPI.'},
    {id:'fyers',name:'FYERS (API v3 Stocks)',badge:'FYR',category:'stocks',usSupported:false,assetClasses:['stocks','etfs','options','futures'],modes:['live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'India (NSE / BSE)',manageUrl:'https://myapi.fyers.in/',fields:[{name:'appId',label:'FYERS App ID',secret:false,placeholder:'App ID'},{name:'accessToken',label:'FYERS Access Token',secret:true,placeholder:'Access Token'}],guide:'FYERS API v3.'},
    {id:'snaptrade',name:'SnapTrade Universal (20+ Brokers)',badge:'ST',category:'universal',usSupported:true,assetClasses:['stocks','etfs','options','crypto'],modes:['live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'US / Canada / Global (20+ Brokers)',manageUrl:'https://app.snaptrade.com/',fields:[{name:'userId',label:'SnapTrade User ID',secret:false,placeholder:'User ID'},{name:'userSecret',label:'SnapTrade User Secret',secret:true,placeholder:'User Secret'},{name:'clientId',label:'SnapTrade Client ID (optional)',secret:false,optional:true,placeholder:'Client ID'},{name:'consumerKey',label:'SnapTrade Consumer Key (optional)',secret:true,optional:true,placeholder:'Consumer Key'},{name:'accountId',label:'Account ID (optional)',secret:false,optional:true,placeholder:'Auto-detected if blank'}],guide:'Connect Robinhood Stocks, Fidelity, Charles Schwab, Webull, E*TRADE & 20+ brokers via SnapTrade API v1.'},
    {id:'plaid',name:'Plaid Investments (12,000+ Banks)',badge:'PLD',category:'universal',usSupported:true,assetClasses:['stocks','etfs','bonds','crypto'],modes:['paper','live'],canTrade:false,orderTypes:[],region:'US / Canada / UK / EU (12,000+ Institutions)',manageUrl:'https://dashboard.plaid.com/',fields:[{name:'accessToken',label:'Plaid Item Access Token',secret:true,placeholder:'access-production-... or access-sandbox-...'},{name:'clientId',label:'Plaid Client ID (optional)',secret:false,optional:true,placeholder:'Client ID'},{name:'secret',label:'Plaid Secret (optional)',secret:true,optional:true,placeholder:'Plaid Secret'}],guide:'Live holdings sync across Fidelity, Vanguard, Merrill Edge, Chase, SoFi, E*TRADE & 12,000+ institutions.'},
    {id:'powens',name:'Powens EU Open Finance (Revolut · Trade Republic · DEGIRO)',badge:'POW',category:'universal',usSupported:false,assetClasses:['stocks','etfs','bonds','funds'],modes:['live'],canTrade:false,orderTypes:[],region:'Europe & UK (1,800+ Banks & Stock Brokers)',manageUrl:'https://www.powens.com/',fields:[{name:'domain',label:'Powens Domain Prefix',secret:false,placeholder:'e.g. my-app'},{name:'accessToken',label:'Powens User Access Token',secret:true,placeholder:'Bearer token'}],guide:'Official European Open Finance Wealth aggregator supporting Revolut Invest, Trade Republic, DEGIRO, BoursoBank, Fortuneo, Fineco & 1,800+ EU institutions.'},
    {id:'ibkr_web',name:'Interactive Brokers (Live Web API)',badge:'IBLP',category:'stocks',usSupported:true,assetClasses:['stocks','etfs','options','futures','bonds','fx'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'US / Oslo Børs / Europe / Global (150+ Exchanges)',manageUrl:'https://www.interactivebrokers.com/campus/ibkr-api-page/cpapi-v1/',fields:[{name:'accessToken',label:'IBKR OAuth Bearer / Gateway Token',secret:true,placeholder:'Bearer token'},{name:'gatewayUrl',label:'Web API Base URL (optional)',secret:false,optional:true,placeholder:'https://api.ibkr.com/v1/api'},{name:'accountId',label:'IBKR Account ID (optional)',secret:false,optional:true,placeholder:'U1234567 or DU1234567'}],guide:'Full live & paper Buy/Sell across 150+ global exchanges via IBKR Web API.'},
    {id:'nortivo_bridge',name:'Nortivo Universal Broker Bridge (Connect ANY Broker)',badge:'NTV',category:'universal',usSupported:true,assetClasses:['stocks','etfs','options','futures','fx','crypto'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'Any Broker on Earth (Custom HTTPS + HMAC-SHA256)',manageUrl:null,fields:[{name:'bridgeUrl',label:'Your Bridge Base URL (HTTPS)',secret:false,placeholder:'https://my-bridge.workers.dev'},{name:'sharedSecret',label:'Shared Signing Secret (HMAC-SHA256)',secret:true,placeholder:'Click Generate Secret or paste your own'},{name:'brokerLabel',label:'Account Display Name (optional)',secret:false,optional:true,placeholder:'e.g. Nordnet, IBKR TWS, NinjaTrader'}],guide:'Connect literally any broker on earth in 3 steps: generate a secret below, paste our 1-file Bridge Starter into a free Cloudflare Worker or Node server, then click Test Connection.'},
    {id:'yodlee',name:'Yodlee Wealth (17,000+ Global Banks & Brokers)',badge:'YDL',category:'universal',usSupported:true,assetClasses:['stocks','etfs','bonds','mutual_funds'],modes:['paper','live'],canTrade:false,orderTypes:[],region:'US / UK / EU / AU / CA / India (17,000+)',manageUrl:'https://developer.yodlee.com/',fields:[{name:'accessToken',label:'Yodlee User Bearer Token',secret:true,placeholder:'Bearer token'}],guide:'17,000+ global brokerages and banks via Envestnet | Yodlee API v1.1.'},
    {id:'flanks',name:'Flanks Wealth (400+ EU Private Banks & Brokers)',badge:'FLK',category:'universal',usSupported:false,assetClasses:['stocks','etfs','bonds','funds'],modes:['live'],canTrade:false,orderTypes:[],region:'Europe & Switzerland (400+ Private Banks)',manageUrl:'https://www.flanks.io/',fields:[{name:'accessToken',label:'Flanks OAuth2 Access Token',secret:true,placeholder:'Bearer token'},{name:'portfolioId',label:'Portfolio Token (optional)',secret:false,optional:true,placeholder:'All portfolios if blank'}],guide:'UBS, Julius Baer, Pictet, Santander, BBVA, BNP Paribas, Fineco, Swissquote & 400+ EU institutions.'},
    {id:'saltedge',name:'Salt Edge Open Finance (5,000+ EU & Nordic Banks)',badge:'SE',category:'universal',usSupported:false,assetClasses:['stocks','etfs','funds','cash'],modes:['live'],canTrade:false,orderTypes:[],region:'Norway / Nordics / Europe / UK (5,000+)',manageUrl:'https://www.saltedge.com/',fields:[{name:'appId',label:'Salt Edge App-id',secret:false,placeholder:'App-id'},{name:'secret',label:'Salt Edge Secret',secret:true,placeholder:'Secret'},{name:'connectionId',label:'Connection ID',secret:false,placeholder:'connection_id'}],guide:'DNB, Nordea, SEB, Swedbank, Handelsbanken, Danske Bank, Revolut, ING & 5,000+ EU institutions.'},
    {id:'vezgo',name:'Vezgo Universal (300+ Brokers, Exchanges & Wallets)',badge:'VZG',category:'universal',usSupported:true,assetClasses:['stocks','etfs','crypto'],modes:['live'],canTrade:false,orderTypes:[],region:'US / Canada / Europe / Global (300+)',manageUrl:'https://vezgo.com/',fields:[{name:'accessToken',label:'Vezgo User JWT Token',secret:true,placeholder:'Bearer JWT'}],guide:'300+ stock brokers, crypto exchanges & wallets via Vezgo API v1.'},
    {id:'wealthica',name:'Wealthica (100+ Canada & US Stock Brokers)',badge:'WLT',category:'universal',usSupported:true,assetClasses:['stocks','etfs','mutual_funds'],modes:['live'],canTrade:false,orderTypes:[],region:'Canada & US (TD · RBC · BMO · Scotia · CIBC)',manageUrl:'https://wealthica.com/',fields:[{name:'accessToken',label:'Wealthica Bearer Token',secret:true,placeholder:'Bearer token'}],guide:'100+ Canadian & US stock brokerages.'},
    {id:'kis',name:'Korea Investment & Securities (US & Korea Stocks)',badge:'KIS',category:'stocks',usSupported:false,assetClasses:['stocks','etfs'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit'],region:'US (NASDAQ/NYSE) & Korea (KOSPI/KOSDAQ)',manageUrl:'https://apiportal.koreainvestment.com/',fields:[{name:'appKey',label:'KIS App Key',secret:false,placeholder:'APP_KEY'},{name:'appSecret',label:'KIS App Secret',secret:true,placeholder:'APP_SECRET'},{name:'accountNo',label:'Account Number (8-digit)',secret:false,placeholder:'50123456'},{name:'productCode',label:'Product Code (optional)',secret:false,optional:true,placeholder:'01'}],guide:'Official KIS OpenAPI for US & Korean stocks (Paper & Live).'},
    {id:'tradovate',name:'Tradovate / NinjaTrader (CME Futures)',badge:'TDV',category:'fx',usSupported:true,assetClasses:['futures','indices','commodities'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'US & Global (CME · NinjaTrader · Apex · Bulenox)',manageUrl:'https://trader.tradovate.com/',fields:[{name:'accessToken',label:'Tradovate Access Token',secret:true,placeholder:'Bearer token'},{name:'accountId',label:'Account ID (optional)',secret:false,optional:true,placeholder:'Auto-detected'}],guide:'CME Futures (ES, NQ, MES, MNQ, GC, CL) Demo & Live.'},
    {id:'topstepx',name:'TopstepX / ProjectX (Prop Futures API)',badge:'TSX',category:'fx',usSupported:true,assetClasses:['futures','indices','commodities'],modes:['live'],canTrade:true,orderTypes:['market','limit','stop'],region:'US & Global (Topstep · MyFundedFutures · Tradeify)',manageUrl:'https://www.topstepx.com/',fields:[{name:'jwtToken',label:'ProjectX JWT Token',secret:true,placeholder:'Bearer JWT'},{name:'accountId',label:'Account ID (optional)',secret:false,optional:true,placeholder:'Auto-detected'}],guide:'ProjectX Gateway API for TopstepX, MyFundedFutures & Tradeify.'},
    {id:'dxtrade',name:'DXtrade (FTMO · FundedNext · Funding Pips)',badge:'DXT',category:'fx',usSupported:true,assetClasses:['stocks','fx','indices','commodities'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit','stop'],region:'US & Global (DXtrade Multi-Asset & Prop)',manageUrl:'https://dx.trade/',fields:[{name:'apiBaseUrl',label:'Broker DXtrade REST Base URL (HTTPS)',secret:false,placeholder:'https://trade.broker.com/dxsca-web'},{name:'sessionToken',label:'DXtrade Session Token',secret:true,placeholder:'Session token'},{name:'accountCode',label:'Account Code (optional)',secret:false,optional:true,placeholder:'Auto-detected'}],guide:'Any DXtrade multi-asset or prop firm over HTTPS.'},
    {id:'kalshi',name:'Kalshi (US Regulated Event Markets)',badge:'KAL',category:'stocks',usSupported:true,assetClasses:['events','macro'],modes:['paper','live'],canTrade:true,orderTypes:['limit'],region:'US (CFTC-Regulated · Fed · CPI · Earnings)',manageUrl:'https://kalshi.com/account/profile',fields:[{name:'apiKeyId',label:'Kalshi API Key ID',secret:false,placeholder:'UUID'},{name:'privateKeyPem',label:'RSA Private Key (PEM)',secret:true,multiline:true,placeholder:'-----BEGIN RSA PRIVATE KEY-----'}],guide:'US CFTC-regulated macro & earnings prediction contracts (Demo & Live).'},
    {id:'deribit',name:'Deribit (Crypto Options & Futures)',badge:'DBT',category:'crypto',usSupported:false,assetClasses:['crypto','options','futures'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit'],region:'Global / Europe (Testnet & Live)',manageUrl:'https://www.deribit.com/account/BTC/API',fields:[{name:'clientId',label:'Deribit Client ID',secret:false,placeholder:'Client ID'},{name:'clientSecret',label:'Deribit Client Secret',secret:true,placeholder:'Client Secret'}],guide:'Crypto options & futures (Testnet Paper & Live).'},
    {id:'crypto_com',name:'Crypto.com Exchange',badge:'CDC',category:'crypto',usSupported:true,assetClasses:['crypto'],modes:['live'],canTrade:true,orderTypes:['market','limit'],region:'US / Europe / Norway / Global',manageUrl:'https://crypto.com/exchange/user/settings/api-management',fields:[{name:'apiKey',label:'Crypto.com API Key',secret:false,placeholder:'API Key'},{name:'apiSecret',label:'Crypto.com Secret Key',secret:true,placeholder:'Secret Key'}],guide:'Crypto.com Exchange API v1.'},
    {id:'bitfinex',name:'Bitfinex',badge:'BFX',category:'crypto',usSupported:false,assetClasses:['crypto'],modes:['live'],canTrade:true,orderTypes:['market','limit','stop'],region:'Global / Europe (Non-US)',manageUrl:'https://setting.bitfinex.com/api',fields:[{name:'apiKey',label:'Bitfinex API Key',secret:false,placeholder:'API Key'},{name:'apiSecret',label:'Bitfinex API Secret',secret:true,placeholder:'API Secret'}],guide:'Bitfinex REST v2 API.'},
    {id:'bitvavo',name:'Bitvavo (Europe #1 EUR Exchange)',badge:'BVV',category:'crypto',usSupported:false,assetClasses:['crypto'],modes:['live'],canTrade:true,orderTypes:['market','limit'],region:'Europe / Netherlands / EEA',manageUrl:'https://account.bitvavo.com/user/api',fields:[{name:'apiKey',label:'Bitvavo API Key',secret:false,placeholder:'API Key'},{name:'apiSecret',label:'Bitvavo API Secret',secret:true,placeholder:'API Secret'}],guide:'Europe’s largest EUR spot exchange.'},
    {id:'firi',name:'Firi (Norway Regulated Exchange)',badge:'FIRI',category:'crypto',usSupported:false,assetClasses:['crypto'],modes:['live'],canTrade:true,orderTypes:['market','limit'],region:'Norway / Denmark / Nordics (NOK & EUR)',manageUrl:'https://platform.firi.com/settings/api',fields:[{name:'apiKey',label:'Firi Access Key',secret:false,placeholder:'Access Key'},{name:'clientId',label:'Firi Client ID',secret:false,placeholder:'Client ID'},{name:'apiSecret',label:'Firi API Secret',secret:true,placeholder:'API Secret'}],guide:'Norway’s #1 Finanstilsynet-registered crypto exchange.'},
    {id:'upbit',name:'Upbit (Korea #1 Exchange)',badge:'UPB',category:'crypto',usSupported:false,assetClasses:['crypto'],modes:['live'],canTrade:true,orderTypes:['market','limit'],region:'South Korea / APAC (KRW / BTC / USDT)',manageUrl:'https://upbit.com/mypage/open_api_management',fields:[{name:'accessKey',label:'Upbit Access Key',secret:false,placeholder:'Access Key'},{name:'secretKey',label:'Upbit Secret Key',secret:true,placeholder:'Secret Key'}],guide:'Upbit Open API v1.'},
    {id:'dydx',name:'dYdX v4 (On-Chain Perpetuals)',badge:'DYDX',category:'crypto',usSupported:false,assetClasses:['crypto','futures'],modes:['live'],canTrade:false,orderTypes:[],region:'Global On-Chain (Zero Private Key)',manageUrl:'https://trade.dydx.exchange/',fields:[{name:'walletAddress',label:'dYdX Chain Address (dydx1...)',secret:false,placeholder:'dydx1... public address'}],guide:'Read-only live dYdX v4 perpetuals sync (zero seed phrase).'},
    {id:'polymarket',name:'Polymarket (On-Chain Predictions)',badge:'POLY',category:'crypto',usSupported:false,assetClasses:['events','crypto'],modes:['live'],canTrade:false,orderTypes:[],region:'Global On-Chain (Zero Private Key)',manageUrl:'https://polymarket.com/',fields:[{name:'walletAddress',label:'Polymarket 0x Wallet Address',secret:false,placeholder:'0x... public address'}],guide:'Read-only live Polymarket open positions sync.'},
    {id:'metaapi',name:'MetaTrader 4 & 5 (1,000+ Brokers)',badge:'MT5',category:'fx',usSupported:true,assetClasses:['fx','indices','commodities','stocks','crypto'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit','stop'],region:'Global + US (1,000+ MT4 & MT5 Brokers)',manageUrl:'https://app.metaapi.cloud/',fields:[{name:'authToken',label:'MetaApi Cloud Auth Token',secret:true,placeholder:'Auth Token from app.metaapi.cloud'},{name:'accountId',label:'MetaApi Account ID',secret:false,placeholder:'UUID of MT4/MT5 account'},{name:'region',label:'Server Region (optional)',secret:false,optional:true,placeholder:'new-york, london, singapore'}],guide:'Connect ANY MetaTrader 4/5 broker (FTMO, IC Markets, Pepperstone, XM, Exness, Eightcap, AvaTrade, FOREX.com) via MetaApi.cloud.'},
    {id:'oanda',name:'OANDA (FX & CFDs)',badge:'OAN',category:'fx',usSupported:true,assetClasses:['fx','commodities','indices'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit','stop'],region:'US / Canada / EU / UK / Global',manageUrl:'https://hub.oanda.com/apply/demo/',fields:[{name:'accessToken',label:'OANDA Personal Access Token',secret:true,placeholder:'Personal Access Token'},{name:'accountId',label:'Account ID (optional)',secret:false,optional:true,placeholder:'Auto-detected if blank'}],guide:'OANDA v20 API (free fxPractice Paper & Live).'},
    {id:'ig',name:'IG Markets',badge:'IG',category:'fx',usSupported:true,assetClasses:['stocks','fx','indices','commodities'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit'],region:'US (FX) / UK / EU / NO / AU',manageUrl:'https://labs.ig.com/',fields:[{name:'apiKey',label:'IG API Key',secret:false,placeholder:'X-IG-API-KEY'},{name:'cstToken',label:'CST or OAuth Bearer Token',secret:true,placeholder:'CST or OAuth token'},{name:'securityToken',label:'X-SECURITY-TOKEN (optional)',secret:true,optional:true,placeholder:'Blank if OAuth'},{name:'accountId',label:'IG Account ID (optional)',secret:false,optional:true,placeholder:'e.g. Z6ABC'}],guide:'My IG → Settings → API Keys (Demo Paper or Live).'},
    {id:'robinhood_crypto',name:'Robinhood (Crypto API)',badge:'RH',category:'crypto',usSupported:true,assetClasses:['crypto'],modes:['live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'US & EU / Global',manageUrl:'https://robinhood.com/account/crypto',fields:[{name:'apiKey',label:'Robinhood Crypto API Key',secret:false,placeholder:'rh-api-...'},{name:'privateKey',label:'Ed25519 Private Key (Base64 seed or PKCS8 PEM)',secret:true,multiline:true,placeholder:'Base64 32-byte seed or -----BEGIN PRIVATE KEY-----'}],guide:'Robinhood Web → Crypto API Credentials (Ed25519 key pair).'},
    {id:'coinbase',name:'Coinbase Advanced',badge:'CB',category:'crypto',usSupported:true,assetClasses:['crypto'],modes:['live'],canTrade:true,orderTypes:['market','limit','stop_limit'],region:'US / Europe / Global',manageUrl:'https://portal.cdp.coinbase.com/access/api',fields:[{name:'apiKeyName',label:'CDP API Key Name',secret:false,placeholder:'organizations/.../apiKeys/...'},{name:'privateKeyPem',label:'CDP Private Key (ES256 EC or Ed25519 PEM)',secret:true,multiline:true,placeholder:'-----BEGIN EC PRIVATE KEY-----'}],guide:'Coinbase Developer Platform → API Keys (View + Trade).'},
    {id:'gemini',name:'Gemini Exchange',badge:'GEM',category:'crypto',usSupported:true,assetClasses:['crypto'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit','stop_limit'],region:'US (All 50 States) / EU / NO / UK',manageUrl:'https://exchange.gemini.com/settings/api',fields:[{name:'apiKey',label:'Gemini API Key',secret:false,placeholder:'account-... (Sandbox or Live)'},{name:'apiSecret',label:'Gemini API Secret',secret:true,placeholder:'HMAC-SHA384 Secret'}],guide:'Regulated in all 50 US states + EU/NO/UK (free Paper Sandbox & Live).'},
    {id:'binance_us',name:'Binance.US',badge:'BNUS',category:'crypto',usSupported:true,assetClasses:['crypto'],modes:['live'],canTrade:true,orderTypes:['market','limit','stop_limit'],region:'US',manageUrl:'https://www.binance.us/usercenter/settings/api-management',fields:[{name:'apiKey',label:'Binance.US API Key',secret:false,placeholder:'API Key from Binance.US'},{name:'apiSecret',label:'Binance.US Secret Key',secret:true,placeholder:'Secret Key'}],guide:'Official Binance.US endpoint (api.binance.us) for US accounts.'},
    {id:'binance',name:'Binance (Global)',badge:'BN',category:'crypto',usSupported:false,assetClasses:['crypto'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit','stop_limit'],region:'Global / EU (Use Binance.US for US)',manageUrl:'https://www.binance.com/en/my/settings/api-management',fields:[{name:'apiKey',label:'Binance API Key',secret:false,placeholder:'API Key (Testnet or Global Live)'},{name:'apiSecret',label:'Binance Secret Key',secret:true,placeholder:'Secret Key'}],guide:'Binance.com Global or testnet.binance.vision.'},
    {id:'kraken',name:'Kraken Pro',badge:'KRK',category:'crypto',usSupported:true,assetClasses:['crypto'],modes:['live'],canTrade:true,orderTypes:['market','limit','stop','stop_limit'],region:'US / Europe / Global',manageUrl:'https://pro.kraken.com/',fields:[{name:'apiKey',label:'Kraken API Key',secret:false,placeholder:'Public API Key'},{name:'apiSecret',label:'Kraken Private Key (Base64)',secret:true,placeholder:'Private Key'}],guide:'Kraken Pro → Settings → API → Query + Order permissions.'},
    {id:'okx',name:'OKX Spot',badge:'OKX',category:'crypto',usSupported:true,assetClasses:['crypto'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit'],region:'US / Europe / Global',manageUrl:'https://www.okx.com/account/my-api',fields:[{name:'apiKey',label:'OKX API Key',secret:false,placeholder:'API Key'},{name:'apiSecret',label:'OKX Secret Key',secret:true,placeholder:'Secret Key'},{name:'passphrase',label:'API Passphrase',secret:true,placeholder:'Passphrase'}],guide:'OKX API v5 (Paper uses Simulated Demo Trading).'},
    {id:'bybit',name:'Bybit Spot V5',badge:'BYB',category:'crypto',usSupported:false,assetClasses:['crypto'],modes:['paper','live'],canTrade:true,orderTypes:['market','limit'],region:'Global / EU (Non-US Accounts)',manageUrl:'https://www.bybit.com/app/user/api-management',fields:[{name:'apiKey',label:'Bybit API Key',secret:false,placeholder:'API Key (Testnet or Live)'},{name:'apiSecret',label:'Bybit Secret Key',secret:true,placeholder:'Secret Key'}],guide:'Bybit V5 Unified Trading API (Testnet Paper or Live).'},
    {id:'bitget',name:'Bitget Spot V2',badge:'BGT',category:'crypto',usSupported:false,assetClasses:['crypto'],modes:['live'],canTrade:true,orderTypes:['market','limit'],region:'Global / Europe / APAC',manageUrl:'https://www.bitget.com/account/newapi',fields:[{name:'apiKey',label:'Bitget API Key',secret:false,placeholder:'ACCESS-KEY'},{name:'apiSecret',label:'Bitget Secret Key',secret:true,placeholder:'Secret Key'},{name:'passphrase',label:'API Passphrase',secret:true,placeholder:'Passphrase'}],guide:'Bitget Spot V2 API.'},
    {id:'kucoin',name:'KuCoin Spot',badge:'KCS',category:'crypto',usSupported:false,assetClasses:['crypto'],modes:['live'],canTrade:true,orderTypes:['market','limit'],region:'Global / Europe / APAC',manageUrl:'https://www.kucoin.com/account/api',fields:[{name:'apiKey',label:'KuCoin API Key',secret:false,placeholder:'KC-API-KEY'},{name:'apiSecret',label:'KuCoin Secret Key',secret:true,placeholder:'Secret Key'},{name:'passphrase',label:'API Passphrase',secret:true,placeholder:'Passphrase'}],guide:'KuCoin API v2.'},
    {id:'gateio',name:'Gate.io Spot V4',badge:'GATE',category:'crypto',usSupported:false,assetClasses:['crypto'],modes:['live'],canTrade:true,orderTypes:['market','limit'],region:'Global / Europe / APAC',manageUrl:'https://www.gate.io/myaccount/api_key_manage',fields:[{name:'apiKey',label:'Gate.io APIv4 Key',secret:false,placeholder:'APIv4 Key'},{name:'apiSecret',label:'Gate.io APIv4 Secret',secret:true,placeholder:'Secret Key'}],guide:'Gate.io Spot APIv4.'},
    {id:'mexc',name:'MEXC Spot',badge:'MEXC',category:'crypto',usSupported:false,assetClasses:['crypto'],modes:['live'],canTrade:true,orderTypes:['market','limit'],region:'Global / Europe / APAC',manageUrl:'https://www.mexc.com/user/openapi',fields:[{name:'apiKey',label:'MEXC Access Key',secret:false,placeholder:'mx0v...'},{name:'apiSecret',label:'MEXC Secret Key',secret:true,placeholder:'Secret Key'}],guide:'MEXC Spot API v3.'},
    {id:'bitstamp',name:'Bitstamp (by Robinhood)',badge:'BST',category:'crypto',usSupported:true,assetClasses:['crypto'],modes:['live'],canTrade:true,orderTypes:['market','limit'],region:'US / EU / NO / UK / Global',manageUrl:'https://www.bitstamp.net/account/security/api/',fields:[{name:'apiKey',label:'Bitstamp API Key',secret:false,placeholder:'API Key'},{name:'apiSecret',label:'Bitstamp API Secret',secret:true,placeholder:'API Secret'}],guide:'Bitstamp API v2 (US, EU, Norway & UK).'},
    {id:'revolut_x',name:'Revolut X (Crypto)',badge:'RVX',category:'crypto',usSupported:false,assetClasses:['crypto'],modes:['live'],canTrade:true,orderTypes:['market','limit'],region:'EU / Norway / UK Accounts',manageUrl:'https://exchange.revolut.com/',fields:[{name:'apiKey',label:'Revolut X API Key (64 chars)',secret:false,placeholder:'64-char API key'},{name:'privateKeyPem',label:'Ed25519 Private Key (PEM)',secret:true,multiline:true,placeholder:'-----BEGIN PRIVATE KEY-----'}],guide:'Revolut X → Settings → API Keys (Ed25519 key pair).'},
    {id:'hyperliquid',name:'Hyperliquid (On-Chain Perps & Spot)',badge:'HL',category:'crypto',usSupported:true,assetClasses:['crypto'],modes:['live'],canTrade:false,orderTypes:[],region:'Global + US (On-Chain · Zero Private Key)',manageUrl:'https://app.hyperliquid.xyz/',fields:[{name:'walletAddress',label:'Hyperliquid Wallet Address (0x...)',secret:false,placeholder:'0x... public EVM address'}],guide:'Read-only live Perps & Spot wallet sync via public 0x address.'},
  ];
}
const POPULAR_ORDER_BY_CAT={
  stocks:['robinhood_stocks','revolut_stocks','trading212','charles_schwab','ibkr_web','fidelity','nordnet','etoro','webull'],
  crypto:['coinbase','binance','kraken','okx','bybit','revolut_x','gemini','bitvavo','firi'],
  fx:['metaapi','tradovate','oanda','ig','ftmo','topstepx','dxtrade','icmarkets','pepperstone'],
  bridges:['snaptrade','plaid','powens','yodlee','saltedge','flanks','nortivo_bridge','vezgo','wealthica'],
  all:['robinhood_stocks','revolut_stocks','trading212','charles_schwab','ibkr_web','fidelity','nordnet','coinbase','etoro'],
};
const BROKER_SHORT_META={
  robinhood_stocks:['Robinhood','US Stocks · SnapTrade'],
  robinhood_crypto:['Robinhood Crypto','US & EU Crypto API'],
  revolut_stocks:['Revolut Invest','EU · NO · UK · US'],
  trading212:['Trading 212','EU · NO · UK Stocks'],
  charles_schwab:['Charles Schwab','US & Options'],
  ibkr_web:['Interactive Brokers','150+ Global Exchanges'],
  ibkr_flex:['IBKR Flex Sync','150+ Exchanges · Sync'],
  fidelity:['Fidelity','US Retail & IRA'],
  nordnet:['Nordnet','Norway & Nordics'],
  etoro:['eToro','Global Stocks & Crypto'],
  webull:['Webull','US · UK · EU · APAC'],
  coinbase:['Coinbase','US & Global Crypto'],
  binance:['Binance','Global Crypto Spot'],
  kraken:['Kraken Pro','US & EU Crypto'],
  okx:['OKX','Global Crypto Spot'],
  bybit:['Bybit','Global Unified Spot'],
  revolut_x:['Revolut X','EU · NO · UK Crypto'],
  gemini:['Gemini','US 50 States & EU'],
  bitvavo:['Bitvavo','Europe EUR Crypto'],
  firi:['Firi','Norway Regulated'],
  metaapi:['MetaTrader 4 & 5','1,000+ FX & CFD'],
  tradovate:['Tradovate','US CME Futures'],
  oanda:['OANDA','US & Global FX'],
  ig:['IG Markets','FX · Indices · Stocks'],
  ftmo:['FTMO','Global Prop Firm'],
  topstepx:['TopstepX','Prop Futures API'],
  dxtrade:['DXtrade','Prop & Multi-Asset'],
  icmarkets:['IC Markets','Global FX & CFDs'],
  pepperstone:['Pepperstone','Global FX & CFDs'],
  snaptrade:['SnapTrade','20+ US & CA Brokers'],
  plaid:['Plaid','12,000+ Institutions'],
  powens:['Powens','1,800+ EU Brokers'],
  yodlee:['Yodlee','17,000+ Global Banks'],
  saltedge:['Salt Edge','5,000+ Nordic & EU'],
  flanks:['Flanks','400+ EU Private Banks'],
  nortivo_bridge:['Nortivo Bridge','Any Custom Broker'],
  vezgo:['Vezgo','300+ Brokers & Wallets'],
  wealthica:['Wealthica','100+ Canada & US'],
};
const BROKER_DIRECTORY_HIDDEN=new Set(['any_broker_world','cmc_plus500']);
function cleanBrokerRegion(region){
  return String(region||'Global').replace(/\s*\([^)]*\)/g,'').split('·')[0].trim();
}
function unifiedBrokerCatalog(){
  const direct=supportedDirectBrokers();
  const linkedSet=new Set(allBrokerConnections().map(c=>c.adapter));
  const items=[];
  for(const b of direct){
    const tabCat=b.category==='universal'?'bridges':b.category==='crypto'?'crypto':b.category==='fx'?'fx':'stocks';
    const meta=BROKER_SHORT_META[b.id];
    const shortName=meta?meta[0]:b.name.replace(/\s*\([^)]*\)/g,'').trim();
    const shortSub=meta?meta[1]:cleanBrokerRegion(b.region);
    items.push({
      id:b.id,
      kind:'direct',
      name:b.name,
      shortName,
      badge:b.badge||b.id.slice(0,3).toUpperCase(),
      cat:tabCat,
      logoCat:b.category||'stocks',
      usSupported:b.usSupported!==false,
      region:shortSub,
      fullRegion:b.region,
      linked:linkedSet.has(b.id),
      canTrade:Boolean(b.canTrade),
      tag:linkedSet.has(b.id)?L('Linked','Tilkoblet'):b.canTrade?L('Direct API','Direkte API'):L('Live Sync','Direkte synk'),
      tagTone:linkedSet.has(b.id)?'is-linked':b.canTrade?'is-trade':'is-sync',
      searchName:`${shortName} ${b.name} ${b.id} ${b.badge}`.toLowerCase(),
      search:`${shortName} ${b.name} ${b.id} ${b.badge} ${b.region} ${(b.assetClasses||[]).join(' ')}`.toLowerCase(),
      direct:b,
    });
  }
  for(const r of POPULAR_BROKER_ROUTES){
    const tabCat=r.cat==='fx'?'fx':r.cat==='crypto'?'crypto':'stocks';
    const hasLive=Boolean(r.api);
    const linked=Boolean((r.api&&linkedSet.has(r.api))||(r.altApi&&linkedSet.has(r.altApi)));
    const isTrade=['snaptrade','metaapi','nortivo_bridge','charles_schwab','tradovate','topstepx','dxtrade','ig'].includes(r.api);
    const meta=BROKER_SHORT_META[r.id];
    const shortName=meta?meta[0]:r.name.replace(/\s*\([^)]*\)/g,'').trim();
    const shortSub=meta?meta[1]:cleanBrokerRegion(r.region);
    items.push({
      id:r.id,
      kind:'route',
      name:r.name,
      shortName,
      badge:r.badge||r.id.slice(0,3).toUpperCase(),
      cat:tabCat,
      logoCat:r.cat||'stocks',
      usSupported:r.usSupported!==false,
      region:shortSub,
      fullRegion:r.region,
      linked,
      canTrade:isTrade,
      tag:linked?L('Linked','Tilkoblet'):isTrade?L('Live Trade','Direkte handel'):hasLive?L('Live Sync','Direkte synk'):L('CSV / Bridge','CSV / Bro'),
      tagTone:linked?'is-linked':isTrade?'is-trade':hasLive?'is-sync':'is-csv',
      searchName:`${shortName} ${r.name} ${r.id} ${r.badge}`.toLowerCase(),
      search:`${shortName} ${r.name} ${r.id} ${r.badge} ${r.region} ${r.via} ${r.tags||''}`.toLowerCase(),
      route:r,
    });
  }
  return items;
}
function brokerSearchRank(item,q){
  const sn=item.shortName.toLowerCase(),nm=item.name.toLowerCase(),id=item.id.toLowerCase(),bg=item.badge.toLowerCase();
  if(sn===q||id===q||bg===q)return 0;
  if(sn.startsWith(q)||nm.startsWith(q))return 1;
  if(sn.includes(q)||nm.includes(q))return 2;
  if(item.searchName.includes(q))return 3;
  return 4;
}
function brokerResultsMarkup(context='modal'){
  const catalog=unifiedBrokerCatalog().filter(x=>!BROKER_DIRECTORY_HIDDEN.has(x.id));
  const q=brokerSearchQuery.trim().toLowerCase();
  const activeTab=['stocks','crypto','fx','bridges','all'].includes(brokerCategoryFilter)?brokerCategoryFilter:'stocks';
  const matchItem=item=>{
    if(brokerUsOnly&&!item.usSupported)return false;
    if(q.length>=1)return item.search.includes(q);
    if(activeTab==='all')return true;
    return item.cat===activeTab;
  };
  const filtered=catalog.filter(matchItem);
  if(!filtered.length){
    return `<div class="pt-bh-empty" role="status" aria-live="polite">
      <strong>${L('No broker matched that search','Ingen megler matchet søket')}</strong>
      <p>${L('Connect any custom broker with Nortivo Bridge API or upload any CSV / Excel statement.','Koble til enhver egendefinert megler med Nortivo Bridge API eller last opp CSV / Excel.')}</p>
      <div class="pt-bh-empty-acts">
        ${button(L('Nortivo Bridge API','Nortivo Bridge API'),'broker-select','primary','data-broker-id="nortivo_bridge"')}
        ${button(L('Import CSV / Excel','Importer CSV / Excel'),'broker-select','','data-broker-id="any_broker_world" data-method-idx="1"')}
      </div>
    </div>`;
  }
  const popOrder=POPULAR_ORDER_BY_CAT[activeTab]||POPULAR_ORDER_BY_CAT.all;
  const popRank=id=>{const i=popOrder.indexOf(id);if(i>=0)return i;const j=POPULAR_ORDER_BY_CAT.all.indexOf(id);return j>=0?20+j:999;};
  const popIds=!q?(POPULAR_ORDER_BY_CAT[activeTab]||POPULAR_ORDER_BY_CAT.stocks):[];
  const popItems=popIds.map(id=>filtered.find(x=>x.id===id)).filter(Boolean);
  const popSet=new Set(popItems.map(x=>x.id));
  const dirItems=filtered.filter(x=>!popSet.has(x.id)).sort((a,b)=>(b.linked-a.linked)||(b.canTrade-a.canTrade)||a.shortName.localeCompare(b.shortName));
  const searchRanked=q?[...filtered].sort((a,b)=>brokerSearchRank(a,q)-brokerSearchRank(b,q)||(b.linked-a.linked)||(popRank(a.id)-popRank(b.id))||a.shortName.localeCompare(b.shortName)||a.name.localeCompare(b.name)):[];
  const popHtml=popItems.length?`<div class="pt-bh-section">
    <div class="pt-bh-sec-head"><span>${L('Popular','Populære')}</span></div>
    <div class="pt-bh-pop-grid">${popItems.map(item=>`<button type="button" class="pt-bh-pop-tile${item.linked?' is-linked':''}" data-product="broker-select" data-broker-id="${esc(item.id)}">
      ${renderBrokerLogo(item.id,item.badge,'md',item.logoCat)}
      <span class="pt-bh-pop-copy"><strong>${esc(item.shortName)}</strong><small>${esc(item.region)}</small><span class="pt-bh-pop-cap">${esc(item.tag)}</span></span>
      ${item.linked?`<span class="pt-bh-dot" aria-label="${L('Linked','Tilkoblet')}"></span>`:terminalIcon('chevron-right')}
    </button>`).join('')}</div>
  </div>`:'';
  const listSource=q?searchRanked:dirItems;
  const dirLabel=q?`${L('Matches','Treff')} (${listSource.length})`:activeTab==='stocks'?`${L('More stock brokers','Flere aksjemeglere')} (${listSource.length})`:activeTab==='crypto'?`${L('More crypto exchanges','Flere kryptobørser')} (${listSource.length})`:activeTab==='fx'?`${L('More FX, futures & prop desks','Flere FX-, futures- og prop-meglere')} (${listSource.length})`:activeTab==='bridges'?`${L('More Open Finance bridges','Flere Open Finance-broer')} (${listSource.length})`:`${L('More brokers','Flere meglere')} (${listSource.length})`;
  const listHtml=listSource.length?`<div class="pt-bh-section">
    <div class="pt-bh-sec-head"><span>${esc(dirLabel)}</span></div>
    <div class="pt-bh-list">${listSource.map(item=>`<button type="button" class="pt-bh-row${item.linked?' is-linked':''}" data-product="broker-select" data-broker-id="${esc(item.id)}">
      ${renderBrokerLogo(item.id,item.badge,'sm',item.logoCat)}
      <span class="pt-bh-row-copy"><strong>${esc(item.shortName)}</strong><small>${esc(item.region)}</small></span>
      <span class="pt-bh-tag ${item.tagTone}">${esc(item.tag)}</span>
      ${terminalIcon('chevron-right')}
    </button>`).join('')}</div>
  </div>`:'';
  return `<span class="sr-only" aria-live="polite">${filtered.length} ${L('brokers available','meglere tilgjengelig')}</span>${popHtml}${listHtml}`;
}
function brokerDirectoryMarkup(context='modal'){
  const catalog=unifiedBrokerCatalog().filter(x=>!BROKER_DIRECTORY_HIDDEN.has(x.id));
  const activeTab=['stocks','crypto','fx','bridges','all'].includes(brokerCategoryFilter)?brokerCategoryFilter:'stocks';
  const tabs=[
    ['stocks',L('Stocks','Aksjer')],
    ['crypto',L('Crypto','Krypto')],
    ['fx',L('FX & Futures','FX & Futures')],
    ['bridges',L('Bridges','Broer')],
    ['all',`${L('All','Alle')} (${catalog.length})`],
  ];
  const quickPaths=context==='modal'?`<div class="pt-bh-paths" role="group" aria-label="${L('Ways to connect','Måter å koble til')}">
      <button type="button" class="pt-bh-path" data-product="broker-filter" data-cat="stocks" data-ctx="${context}">
        <span class="pt-bh-path-ico">${terminalIcon('world')}</span>
        <span><strong>${L('120+ Brokers','120+ meglere')}</strong><small>${L('Guided 60s API link','Veiledet 60s API-kobling')}</small></span>
      </button>
      <button type="button" class="pt-bh-path" data-product="broker-select" data-broker-id="any_broker_world" data-method-idx="1">
        <span class="pt-bh-path-ico">${terminalIcon('download')}</span>
        <span><strong>${L('10-Sec File Drop','10-sek filslipp')}</strong><small>${L('CSV / Excel · Zero keys','CSV / Excel · Ingen nøkler')}</small></span>
      </button>
      <button type="button" class="pt-bh-path is-bridge" data-product="broker-select" data-broker-id="nortivo_bridge">
        <span class="pt-bh-path-ico">${terminalIcon('bolt')}</span>
        <span><strong>${L('Bridge Studio','Bro-studio')}</strong><small>${L('1-file relay · Any broker','1-fils bro · Enhver megler')}</small></span>
      </button>
    </div>`:'';
  return `<div class="pt-broker-hub" data-ctx="${context}">
    ${quickPaths}
    <div class="pt-bh-search-wrap">
      ${terminalIcon('search')}
      <input type="search" id="pt-broker-search" class="pt-broker-search-input" value="${esc(brokerSearchQuery)}" placeholder="${L('Search 120+ brokers…','Søk blant 120+ meglere…')}" aria-label="${L('Search brokers','Søk etter meglere')}" autocomplete="off">
      ${brokerSearchQuery?`<button type="button" class="pt-bh-clear" data-product="broker-search-clear" aria-label="${L('Clear search','Tøm søk')}">${terminalIcon('x')}</button>`:''}
    </div>
    <div class="pt-bh-bar">
      <div class="pt-bh-tabs" role="tablist" aria-label="${L('Broker categories','Meglerkategorier')}">${tabs.map(([id,label])=>`<button type="button" role="tab" class="pt-bh-tab${activeTab===id?' is-active':''}" data-product="broker-filter" data-cat="${id}" data-ctx="${context}" aria-selected="${activeTab===id}" tabindex="${activeTab===id?'0':'-1'}">${esc(label)}</button>`).join('')}</div>
      <button type="button" class="pt-bh-us-toggle${brokerUsOnly?' is-active':''}" data-product="broker-us-toggle" aria-pressed="${brokerUsOnly}">${L('US only','Kun USA')}</button>
    </div>
    <div class="pt-bh-list-wrap"><div class="pt-broker-results" role="tabpanel">${brokerResultsMarkup(context)}</div><i class="pt-bh-scroll-fade" aria-hidden="true"></i></div>
  </div>`;
}
function currentConnection(){const list=brokerStatus?.connections||snapshot?.broker?.connections||[];return list.find(c=>c.status==='connected'&&c.canTrade!==false)||list.find(c=>c.status==='connected')||list[0]||null;}
function executionLabel(){if(terminalMode==='sample')return L('Sample replay · read-only','Eksempelavspilling · skrivebeskyttet');const connection=currentConnection();if(!connection)return L('Market data · no execution account','Markedsdata · ingen utførelseskonto');return connection.mode==='live'?L('Connected live brokerage','Tilkoblet megler med ekte penger'):L('Market data · paper execution','Markedsdata · papirhandel');}
const terminalIcon=name=>`<svg class="icon-svg" aria-hidden="true" focusable="false"><use href="/terminal/icons.svg#${name}"></use></svg>`;
const terminalButton=(label,action,icon='',cls='',attrs='')=>button(`${icon?terminalIcon(icon):''}${label}`,action,cls,attrs);
const terminalIconButton=(label,action,icon,attrs='')=>terminalButton('',action,icon,'icon',`aria-label="${esc(label)}" title="${esc(label)}" ${attrs}`);
const terminalDateStyles = {
  date: {dateStyle:'medium',timeStyle:'short'},
  observed: {day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit'},
  time: {hour:'2-digit',minute:'2-digit'},
  day: {day:'numeric',month:'short'},
};
const terminalDateFormats = new Map(), terminalPercentFormats = new Map();
function formatTerminalDate(value, style) {
  try {
    const key = `${locale}:${style}`;
    if (!terminalDateFormats.has(key)) {
      terminalDateFormats.set(key, new Intl.DateTimeFormat(locale === 'nb' ? 'nb-NO' : 'en-GB', terminalDateStyles[style]));
    }
    return terminalDateFormats.get(key).format(new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value));
  } catch {return '—';}
}
const terminalTime = value => formatTerminalDate(value, 'time');
const terminalDay = value => formatTerminalDate(value, 'day');
function terminalPercent(value) {
  if (!terminalPercentFormats.has(locale)) {
    terminalPercentFormats.set(locale, new Intl.NumberFormat(locale === 'nb' ? 'nb-NO' : 'en-US', {minimumFractionDigits:2,maximumFractionDigits:2}));
  }
  return terminalPercentFormats.get(locale).format(Number(value));
}
const terminalTitles=()=>({overview:L('Overview','Oversikt'),pulse:L('Pulse','Puls'),markets:L('Markets','Markeder'),crypto:L('Crypto','Krypto'),trade:L('Trade','Handle'),bots:L('Trading bots','Handelsroboter'),strategy:L('Strategies','Strategier'),research:L('Research','Analyse'),news:L('News','Nyheter'),calendar:L('Calendar','Kalender'),analytics:L('Analytics','Statistikk'),reports:L('Reports','Rapporter')});
function terminalNav(v,ic,label){return terminalButton(`<span>${label}</span>`,'terminal-view',ic,`navlink ${terminalView===v?'active':''}`,`data-view="${v}" ${terminalView===v?'aria-current="page"':''}`);}
function prepareTerminalEntryIntent(){if(terminalIntentPrepared)return;terminalIntentPrepared=true;const query=new URLSearchParams(location.search);intent={...intent,locale,...(!query.has('tier')?{tier:'pro'}:{}),...(!query.has('returnPath')&&!query.has('returnTo')?{returnPath:path('terminal')}:{})};}
function renderTerminalEntry(){
  prepareTerminalEntryIntent();
  surface='workspace';
  root.classList.remove('p-price-page');
  root.classList.add('p-terminal');
  destroyChart();
  document.title=L('Sign in · Nortivo Terminal Pro','Logg inn · Nortivo Terminal Pro');
  syncPageLocale();
  const plans=productHref('pricing');
  const registrationOpen=canRegister();
  const preview=workspacePreviewUrl(locale);
  const previewSize=workspacePreviewDimensions[locale];
  root.innerHTML=`
    <div class="pt-terminal-shell pt-entry-shell">
      ${productHeader('terminal',true)}
      <main class="pt-entry" id="workspace" tabindex="-1">
        <section class="pt-entry-panel" aria-labelledby="terminal-entry-title">
          <canvas data-nortivo-sky data-sky-drift data-sky-variant="terminal" aria-hidden="true"></canvas>
          <div class="pt-entry-main">
            <a class="pt-entry-parent" href="/${locale}/">${productArrow(true)}Nortivo Invest</a>
            <h1 id="terminal-entry-title">Terminal Pro</h1>
            <p class="pt-entry-lead">${L('Probabilistic θ Cloud charts, 4,096-path scenario analytics and risk-first execution.','Probabilistiske θ Cloud-grafer, scenarioanalyse med 4 096 forløp og risikostyrt utførelse.')}</p>
            <div class="pt-entry-actions">
              <button class="primary nortivo-graphite-action" type="button" data-product="login">${L('Sign in','Logg inn')}<svg class="arr" width="64" height="10" viewBox="0 0 64 10" aria-hidden="true"><path d="M0 5h62M57 1l5 4-5 4" fill="none" stroke="currentColor"/></svg></button>
              ${terminalButton(registrationOpen?L('Create a free account','Opprett gratis konto'):L('Registration unavailable','Registrering utilgjengelig'),'signup','','pt-entry-register',registrationOpen?'':'disabled')}
            </div>
          </div>
          <section class="pt-entry-demo" aria-labelledby="terminal-demo-title">
            <div class="pt-entry-demo-caption">
              <h2 id="terminal-demo-title">${L('Workspace preview','Forhåndsvisning')}</h2>
              <a class="pt-preview-expand" href="${preview}" data-enlarge aria-haspopup="dialog">${L('Enlarge','Forstørr')}<span aria-hidden="true">↗</span></a>
            </div>
            <fieldset class="pt-preview-choices">
              <legend>${L('Preview the workspace or a specific panel','Vis hele terminalen eller et bestemt panel')}</legend>
              ${[['overview',L('Overview','Oversikt')],['chart',L('Chart','Kursgraf')],['watchlist',L('Watchlist','Overvåkingsliste')],['news',L('News','Nyheter')]].map(([key,name])=>`<label><input type="radio" name="terminal-preview" value="${key}" ${key==='overview'?'checked':''}><span>${name}</span></label>`).join('')}
            </fieldset>
            <a class="pt-entry-figure" href="${preview}" data-enlarge aria-haspopup="dialog" aria-label="${L('Enlarge the full Terminal Pro screenshot','Forstørr skjermbildet av hele Terminal Pro')}">
              <img src="${preview}" width="${previewSize.width}" height="${previewSize.height}" alt="${L('Terminal Pro with a sample NVIDIA chart, watchlist, news, trading engine and risk controls.','Terminal Pro med en eksempelgraf for NVIDIA, overvåkingsliste, nyheter, handelsmotor og risikokontroller.')}" fetchpriority="high" decoding="async">
            </a>
            <div class="pt-entry-demo-action">
              ${terminalButton(L('Open read-only demo','Åpne skrivebeskyttet demo'),'mode-sample','arrow-right')}
              <span>${L('Sample data','Eksempeldata')}</span>
            </div>
          </section>
        </section>
        ${workspacePreviewDialog(locale)}
        <section class="pt-entry-next" aria-labelledby="terminal-access-title">
          <h2 id="terminal-access-title">${L('Access and permissions','Tilgang og tillatelser')}</h2>
          <dl class="pt-entry-info">
            <div><dt>${L('Nortivo account','Nortivo-konto')}</dt><dd>${registrationOpen?L('Free registration with email verification.','Gratis registrering med bekreftelse på e-post.'):L('Registration is closed. Existing accounts can sign in.','Registrering er stengt. Eksisterende kontoer kan logge inn.')}</dd></div>
            <div><dt>${L('Trading tools','Handelsverktøy')}</dt><dd>${L('Paid tools require an eligible plan and connected providers.','Betalte verktøy krever riktig abonnement og tilkoblede leverandører.')}</dd></div>
            <div><dt>${L('Broker access','Meglertilgang')}</dt><dd>${L('Brokerage and automation require your separate approval.','Meglertilgang og automatisering krever egen godkjenning.')}</dd></div>
          </dl>
        </section>
        <footer class="pt-entry-footer" id="terminal-footer">
          <nav class="pt-entry-footer-nav" aria-label="${L('More from Nortivo','Mer fra Nortivo')}">
            <div>
              <strong><a href="/${locale}/">Nortivo Invest</a></strong>
              <a href="${path('portfolio')}">${L('Portfolio','Portefølje')}</a>
              <a href="${plans}">${L('Compare plans','Sammenlign abonnementer')}</a>
              <a href="${companyPath('support')}">${L('Invest support','Invest kundestøtte')}</a>
            </div>
            <div>
              <strong>${L('Explore','Utforsk')}</strong>
              ${marketFamilyLinks()}
            </div>
            <div>
              <strong>${L('Company','Selskap')}</strong>
              <a href="${companyPath('')}">${L('Nortivo home','Nortivo-forsiden')}</a>
              <a href="${companyPath('')}forum/">Forum</a>
              <a href="${siteOrigin('security')}/hedge-fund-data/">${L('Hedge Fund Data at KORVNT','Hedgefonddata hos KORVNT')}</a>
            </div>
          </nav>
          <div class="pt-entry-footer-legal">
            <span>© 2026 Nortivo</span>
            <a href="${companyPath('privacy')}">${L('Privacy and cookies','Personvern og informasjonskapsler')}</a>
          </div>
        </footer>
      </main>
    </div>
    <div id="product-toast" class="p-toast" role="status" aria-live="polite"></div>`;
  bindWorkspacePreview(root);
  explainDisabledActions(root);
  if(location.hash==='#terminal-footer')root.querySelector('#terminal-footer')?.scrollIntoView();
}

async function openTerminalSample(trigger) {
  const entry = trigger.closest('.pt-entry-shell');
  if (!entry && sampleState) {
    if (selectedInstrument) terminalSelections[terminalMode] = {...selectedInstrument};
    terminalMode = 'sample';
    const firstSample = (sampleState.catalog || [])[0];
    selectedInstrument = terminalSelections.sample || {...firstSample, id: firstSample?.symbol};
    renderTerminal();
    return;
  }
  const label = trigger.innerHTML;
  const version = sessionVersion;
  if (entry) {
    trigger.setAttribute('aria-busy', 'true');
    trigger.textContent = L('Opening demo…', 'Åpner demo…');
  }
  try {
    void loadTerminalReport();
    let result;
    if (entry && terminalSessionKind === null) {
      try {
        result = await post('guest');
      } catch (error) {
        // A different tab may have signed in since this entry screen loaded.
        if (error.code !== 'CSRF_FAILED') throw error;
        result = await api('session');
      }
    } else {
      try {
        result = await api('session');
      } catch (error) {
        if (error.status !== 401) throw error;
        result = await post('guest');
      }
    }
    if (!result.state) result = await api('session');
    if (version !== sessionVersion || (entry && (!trigger.isConnected || dialog?.open || surface !== 'workspace'))) return;
    session = result;
    snapshot = result.product || snapshot;
    terminalSessionKind = result.user?.kind ?? terminalSessionKind;
    sampleState = result.state;
    if (selectedInstrument) terminalSelections[terminalMode] = {...selectedInstrument};
    terminalMode = 'sample';
    const firstSample = (sampleState.catalog || [])[0];
    selectedInstrument = terminalSelections.sample || {...firstSample, id: firstSample?.symbol};
    renderTerminal();
    if (entry) {
      const workspace = root.querySelector('#workspace');
      workspace?.focus({preventScroll: true});
      window.scrollTo({top: 0, behavior: 'instant'});
    }
  } finally {
    if (entry && trigger.isConnected) {
      trigger.removeAttribute('aria-busy');
      trigger.innerHTML = label;
    }
  }
}

function terminalVerificationNotice(){if(terminalMode==='sample'||!user()||user().emailVerified)return '';return `<aside class="pt-verification-note" aria-label="${L('Verify your account','Bekreft kontoen din')}"><span>${terminalIcon('info-circle')}</span><div><strong>${L('Verify your email to continue','Bekreft e-posten for å fortsette')}</strong><p>${L('Use the link in your email before saving private records or starting a paid workspace.','Bruk lenken du fikk på e-post før du lagrer private registreringer eller starter et betalt arbeidsområde.')}</p></div>${button(L('Verify email','Bekreft e-post'),'verification')}</aside>`;}
const terminalBrandMark=()=>'<img class="brand-mark pt-brand-mark" src="/assets/brand/nortivo-approved.png" width="39" height="36" alt="" aria-hidden="true">';
function terminalInstrumentGlyph(symbol) {
  if(!symbol)return '';
  const logo=typeof issuerGlyph==='function' ? issuerGlyph(symbol) : '';
  return logo || `<span class="pt-symbol-icon pt-symbol-unknown" aria-hidden="true">${terminalIcon('chart-candle')}</span>`;
}
function terminalCryptoGlyph(symbolOrPair) {
  if(typeof cryptoGlyph==='function')return cryptoGlyph(symbolOrPair);
  return `<span class="pt-symbol-icon pt-symbol-unknown" aria-hidden="true">${terminalIcon('chart-candle')}</span>`;
}
function terminalInstrumentResult(item) {
  const code=esc(item.symbol), name=esc(item.name||item.symbol), venue=esc(item.venue), currency=esc(item.currency);
  if(!isTerminal())return `${code} · ${name} · ${venue} · ${currency}`;
  return `${terminalInstrumentGlyph(item.symbol)}<span class="pt-result-title"><strong>${code}</strong><small>${name}</small></span><small class="pt-result-market">${venue} · ${currency}</small>`;
}
function terminalTopNav(){
  const t=terminalTitles(),botRunning=cryptoBotRunning();
  const primary=[
    ['overview',t.overview],
    ['pulse',t.pulse],
    ['crypto',t.crypto],
    ['bots',L('Bots','Boter')],
    ['trade',t.trade],
    ['research',t.research],
  ];
  const secondary=[['markets','chart-candle'],['strategy','stack-2'],['news','news'],['calendar','calendar-event'],['analytics','chart-histogram'],['reports','chart-bar']];
  const secondaryActive=secondary.some(([v])=>v===terminalView);
  const items=primary.map(([v,label])=>{
    const badge=v==='bots'&&engineAccess()&&botRunning?`<em class="pt-nav-bot-badge is-running">ON</em>`:'';
    return `<button type="button" class="pt-topnav-link${terminalView===v?' active':''}" data-product="terminal-view" data-view="${v}" ${terminalView===v?'aria-current="page"':''}><span>${label}</span>${badge}</button>`;
  }).join('');
  const moreItems=secondary.map(([v,icon])=>`<button type="button" class="pt-more-item${terminalView===v?' active':''}" data-product="terminal-view" data-view="${v}" ${terminalView===v?'aria-current="page"':''}>${terminalIcon(icon)}<span>${t[v]}</span></button>`).join('')+
    (engineAccess()?`<div class="pt-more-sep" aria-hidden="true"></div><button type="button" class="pt-more-item" data-product="stock-check">${terminalIcon('activity')}<span>${L('AI Stock Adviser','KI-aksjerådgiver')}</span></button><button type="button" class="pt-more-item" data-product="crypto-lab">${terminalIcon('chart-candle')}<span>${L('Crypto lab','Kryptolab')}</span></button>`:'');
  return `<nav class="pt-topnav" aria-label="${L('Trading views','Handelsvisninger')}">${items}<details class="pt-nav-more${secondaryActive?' has-active':''}"><summary>${secondaryActive?esc(t[terminalView]):L('More','Mer')}${terminalIcon('chevron-down')}</summary><div class="pt-nav-more-menu">${moreItems}</div></details></nav>`;
}
function terminalHeader(){const adv=isAdvancedMode();return `<header class="appbar"><a class="brand" href="${companyPath('')}" aria-label="Nortivo ${L('home','forside')}">${terminalBrandMark()}NORTIVO</a>${productSwitcher('terminal')}${terminalTopNav()}<div class="pt-header-right">${terminalButton(`<span>${L('Search','Søk')}</span><kbd>⌘K</kbd>`,'terminal-search','search','search-trigger',`aria-label="${L('Command palette and search','Kommandopalett og søk')}"`)}<div class="pt-exp-switch" role="group" aria-label="${L('Workspace mode','Bruksmodus')}"><button type="button" class="pt-exp-btn${!adv?' is-active':''}" data-product="set-experience" data-experience="standard" aria-pressed="${!adv}">${L('Standard','Standard')}</button><button type="button" class="pt-exp-btn${adv?' is-active':''}" data-product="set-experience" data-experience="advanced" aria-pressed="${adv}">${L('Advanced','Avansert')}</button></div>${terminalButton(`<span>${L('Widgets','Moduler')}</span>`,'open-options-widgets','stack-2','pt-widgets-button pt-adv-only',`aria-label="${L('Customize widgets','Tilpass moduler')}" aria-haspopup="dialog"`)}${terminalButton(`<span>${L('Options','Alternativer')}</span>`,'terminal-appearance','adjustments-horizontal','pt-appearance-button',`aria-label="${L('Terminal options','Terminalinnstillinger')}" aria-haspopup="dialog"`)}${terminalButton(esc((user()?.name||user()?.email||'N').slice(0,1).toUpperCase()),user()?'account':'login','','profile',`aria-label="${user()?L('Account settings','Kontoinnstillinger'):L('Log in','Logg inn')}"`)}</div></header>`;}
function terminalBotPill(){
  if(!engineAccess())return '';
  const bot=cryptoBotState,running=bot?.status==='running',halted=bot?.status==='halted';
  const ret=bot?.summary?.returnPct;
  const retText=running&&Number.isFinite(ret)?` ${(ret>=0?'+':'')+terminalPercent(ret)}%`:'';
  const label=running?`${L('Auto Bot','Auto-bot')} · ON${retText}`:halted?`${L('Auto Bot','Auto-bot')} · ${L('Halted','Stanset')}`:`${L('Auto Bot','Auto-bot')} · ${L('Activate','Aktiver')}`;
  return `<button type="button" class="pt-bot-pill${running?' is-running':''}${halted?' is-halted':''}" data-product="open-crypto-bot" aria-label="${L('Open Automated Crypto Bot','Åpne automatisk kryptorobot')}"><i class="pt-bot-orb" aria-hidden="true"></i><span>${label}</span></button>`;
}
function terminalSidebar(){const t=terminalTitles(),botRunning=cryptoBotRunning(),group=(label,items)=>`<div class="pt-sidebar-group"><p class="pt-sidebar-label">${label}</p>${items.map(([v,i])=>terminalNav(v,i,t[v])).join('')}</div>`;const botsNav=terminalButton(`<span>${t.bots}</span>${engineAccess()?`<em class="pt-nav-bot-badge${botRunning?' is-running':''}">${botRunning?'ON':'24/7'}</em>`:''}`,'terminal-view','robot',`navlink pt-nav-bots ${terminalView==='bots'?'active':''}`,`data-view="bots" ${terminalView==='bots'?'aria-current="page"':''}`);return `<aside class="sidebar"><nav aria-label="${L('Trading workspace','Handelsarbeidsområde')}">${group(L('Workspace','Arbeidsområde'),[['overview','home'],['pulse','bolt'],['markets','chart-candle'],['crypto','chart-candle'],['trade','activity']])}<div class="pt-sidebar-group"><p class="pt-sidebar-label">${L('Automation','Automatisering')}</p>${botsNav}${terminalNav('strategy','stack-2',t.strategy)}${engineAccess()?terminalButton(`<span>${L('Crypto lab','Kryptolab')}</span>`,'crypto-lab','chart-candle','navlink'):''}</div><div class="pt-sidebar-group"><p class="pt-sidebar-label">${L('Intelligence','Innsikt')}</p>${engineAccess()?terminalButton(`<span>${L('AI Stock Adviser','KI-aksjerådgiver')}</span>`,'stock-check','activity','navlink pt-nav-adviser'):''}${[['research','file-search'],['news','news'],['calendar','calendar-event']].map(([v,i])=>terminalNav(v,i,t[v])).join('')}</div>${group(L('Records','Registreringer'),[['analytics','chart-histogram'],['reports','chart-bar']])}</nav>${terminalButton(`<span>${L('Settings','Innstillinger')}</span>`,user()?'account':'login','settings','navlink settings')}</aside>`;}
function quoteStateLabel(state){
  return state==='simulated'?L('Simulated','Simulert')
    :state==='rate_limited'?L('Rate limited','Begrenset kapasitet')
    :state==='offline'?L('Reconnecting','Kobler til på nytt')
    :state==='unverified'?L('Delay unverified','Ukjent forsinkelse')
    :rawStateName(state==='market_closed'?'closed':state||'unavailable');
}
function terminalFeedStatus(){
  const quote=marketData?.quote;
  if(pro() && snapshot?.quoteStream && quote?.streamed && quote.instrumentId===selectedInstrument?.id){
    const {freshness}=normalizeStreamQuote(quote);
    return {state:freshness==='market_closed'?'closed':freshness,label:quoteStateLabel(freshness)};
  }
  if(pro() && snapshot?.quoteStream && !quote && marketData?.history){
    return {state:marketData.streamState||'unverified',label:terminalChartProvenance(null,false)};
  }
  const state=dataState(snapshot?.readiness?.market,pro());
  if(state==='unavailable'&&pro()&&cryptoQuotes.length>0){
    return {state:'closed',label:L('US Closed · 24/7 Crypto Live','US stengt · 24/7 Krypto direkte')};
  }
  return {state,label:rawStateName(state)};
}
function terminalAccessLabel(sample,connection){
  if(sample)return L('Read-only · Trade, Backtest and Alerts disabled','Skrivebeskyttet · Handel, Historisk test og Varsler deaktivert');
  if(!connection&&selectedInstrument)return L('Connect an authorized broker to trade','Koble til en godkjent megler for å handle');
  const broker=connection
    ?connection.mode==='live'?L('Live brokerage','Megler med ekte penger'):L('Paper brokerage','Papirhandel')
    :L('No brokerage connected','Ingen megler tilkoblet');
  if(!selectedInstrument)return broker+' · '+L('Select an instrument to trade','Velg et instrument for å handle');
  return connectionCanTrade()?broker:broker+' · '+L('Trading needs an authorized connected account','Handel trenger en godkjent, tilkoblet konto');
}
function tickRateControl(sample,chartSlot=false){
  if(sample||!pro())return '';
  const buttons=[1000,2000,5000].map(ms=>button((ms/1000)+'s','tick-rate',tickRateMs===ms?'selected':'',`data-rate="${ms}" aria-pressed="${tickRateMs===ms}"`)).join('');
  if(chartSlot)return `<div class="chart-tick-rate" role="group" aria-label="${L('Live tick speed','Oppdateringstakt')}"><span class="chart-tick-label">${L('Tick','Takt')}</span>${buttons}</div>`;
  return `<div role="group" aria-label="${L('Tick speed','Oppdateringstakt')}">${buttons}</div>`;
}
function activeAvgEntryPrice(){
  if(terminalMode==='sample')return null;
  if(terminalView==='crypto'){
    const pos=(cryptoSpotWallet?.positions||[]).find(p=>p.pair===cryptoSelectedPair);
    return Number.isFinite(Number(pos?.avgCostUsd))?Number(pos.avgCostUsd):null;
  }
  const pos=(currentConnection()?.positions||[]).find(p=>p.instrumentId===selectedInstrument?.id||p.symbol===selectedInstrument?.symbol);
  return Number.isFinite(Number(pos?.averagePrice))?Number(pos.averagePrice):null;
}
const SHORT_ISSUER_LABELS={NVDA:'NVIDIA',AAPL:'Apple',MSFT:'Microsoft',GOOGL:'Alphabet',AMZN:'Amazon',AMD:'AMD',SPY:'S&P 500 ETF',QQQ:'Nasdaq 100',META:'Meta',TSLA:'Tesla'};
function shortCompanyName(name,symbol=''){
  const sym=String(symbol||'').toUpperCase();
  if(SHORT_ISSUER_LABELS[sym])return SHORT_ISSUER_LABELS[sym];
  const clean=String(name||symbol||'').replace(/,?\s+(Corporation|Incorporated|Holdings?,?\s*Inc\.?|Inc\.?|Corp\.?|Company|Co\.?|PLC|Ltd\.?|Limited|Class\s+[A-Z]|NV|N\.V\.|S\.A\.|SE|AG)\.?$/i,'').trim();
  return clean||symbol;
}
function watchMiniSparkSvg(barsOrNull,changePct,seedText=''){
  let pts=[];
  if(Array.isArray(barsOrNull)&&barsOrNull.length>=4){
    pts=barsOrNull.slice(-18).map(b=>Number(b.close??b.c)).filter(Number.isFinite);
  }
  if(pts.length<4){
    if(changePct==null||!Number.isFinite(Number(changePct))){
      return '<span class="pt-w-spark-empty" aria-hidden="true"></span>';
    }
    const pct=Number(changePct);
    const dir=pct>0.03?1:pct<-0.03?-1:0;
    pts=[50-dir*12,50-dir*8,50-dir*3,50+dir*2,50+dir*8,50+dir*14];
  }
  const min=Math.min(...pts),max=Math.max(...pts),span=max-min||1;
  const coords=pts.map((v,i)=>[Number(((i/(pts.length-1))*44).toFixed(1)),Number((15-((v-min)/span)*12).toFixed(1))]);
  const line=coords.map(([x,y],i)=>`${i?'L':'M'}${x} ${y}`).join(' ');
  const area=`${line} L44 17 L0 17 Z`;
  const tone=Number(changePct)>0?'is-pos':Number(changePct)<0?'is-neg':'is-flat';
  return `<svg class="pt-w-spark ${tone}" viewBox="0 0 44 17" preserveAspectRatio="none" aria-hidden="true"><path class="pt-w-spark-area" d="${area}"/><path class="pt-w-spark-line" d="${line}"/></svg>`;
}
function terminalTapeChips(sample){
  const chips=[];
  if(sample){
    for(const item of (sampleState?.catalog||[]).slice(0,4)){
      const q=sampleState?.markets?.[item.symbol]?.quote;
      const p=q?.priceMinor!=null?decimal(String(q.priceMinor/100)):'—';
      const c=q?.changePercent;
      const tone=c>0?'positive':c<0?'negative':'muted';
      const active=selectedInstrument?.symbol===item.symbol;
      chips.push(`<button type="button" class="pt-tape-chip${active?' is-active':''}" data-product="market-select" data-instrument="${esc(item.symbol)}">${terminalInstrumentGlyph(item.symbol)}<strong>${esc(item.symbol)}</strong><span class="number">${p}</span><em class="number ${tone}">${c!=null?`${c>0?'+':''}${terminalPercent(c)}%`:'—'}</em></button>`);
    }
  }else if(terminalView==='crypto'||terminalView==='bots'){
    for(const pair of ['BTC-USD','ETH-USD','SOL-USD','XRP-USD']){
      const q=cryptoQuoteFor(pair);
      const sym=pair.split('-')[0],c=q?.change24hPct,tone=c>0?'positive':c<0?'negative':'muted';
      const active=terminalView==='crypto'&&cryptoSelectedPair===pair;
      chips.push(`<button type="button" class="pt-tape-chip${active?' is-active':''}" data-product="crypto-select" data-pair="${esc(pair)}" data-tape-pair="${esc(pair)}">${terminalCryptoGlyph(sym)}<strong>${sym}</strong><span class="number" data-tape-price>${q?'$'+cryptoPriceText(q.price):'—'}</span><em class="number ${tone}" data-tape-chg>${c!=null?`${c>0?'+':''}${terminalPercent(c)}%`:''}</em></button>`);
    }
  }else{
    for(const item of (watchlist||[]).slice(0,3)){
      const q=item.id===selectedInstrument?.id?(marketData?.quote||watchPrice(item.id)):watchPrice(item.id);
      const p=q?.price!=null?decimal(q.price):'—';
      const c=q?.changePercent;
      const tone=c>0?'positive':c<0?'negative':'muted';
      chips.push(`<button type="button" class="pt-tape-chip${item.id===selectedInstrument?.id?' is-active':''}" data-product="market-select" data-instrument="${esc(item.id)}" data-tape-instrument="${esc(item.id)}">${terminalInstrumentGlyph(item.symbol)}<strong>${esc(item.symbol)}</strong><span class="number" data-tape-price>${p}</span><em class="number ${tone}" data-tape-chg>${c!=null?`${c>0?'+':''}${terminalPercent(c)}%`:''}</em></button>`);
    }
    for(const pair of ['BTC-USD','ETH-USD']){
      const q=cryptoQuoteFor(pair);
      if(!q)continue;
      const sym=pair.split('-')[0],c=q.change24hPct,tone=c>0?'positive':c<0?'negative':'muted';
      chips.push(`<button type="button" class="pt-tape-chip" data-product="crypto-select" data-pair="${esc(pair)}" data-tape-pair="${esc(pair)}">${terminalCryptoGlyph(sym)}<strong>${sym}</strong><span class="number" data-tape-price>$${cryptoPriceText(q.price)}</span><em class="number ${tone}" data-tape-chg>${c!=null?`${c>0?'+':''}${terminalPercent(c)}%`:''}</em></button>`);
    }
  }
  return chips.length?`<div class="pt-live-tape" aria-label="${L('Live market tape','Direkte markedsbånd')}">${chips.join('')}</div>`:'';
}
function terminalModebar(){const sample=terminalMode==='sample',adv=isAdvancedMode(),c=currentConnection(),feed=terminalFeedStatus();return `<div class="modebar pt-modebar"><div class="pt-context"><span class="pt-feed-pill" data-state="${esc(sample?'sample':feed.state)}"><i class="pt-feed-dot" aria-hidden="true"></i><span class="pt-feed-label">${sample?L('Sample','Eksempel'):esc(feed.label)}</span></span><span class="sr-only" id="terminal-chart-access">${terminalAccessLabel(sample,c)}</span>${!sample?`<span class="sr-only p-status" data-state="${esc(feed.state)}">${esc(feed.label)}</span>`:''}${terminalTapeChips(sample)}</div><div class="pt-mode-actions">${engineAccess()?terminalButton(L('AI Adviser','KI-rådgiver'),'stock-check','activity','pt-ai-pill','aria-haspopup="dialog"'):''}${!sample&&adv?`<button type="button" class="pt-instant-pill${instantTradeOpen?' is-active':''}" data-product="toggle-instant-trade" aria-pressed="${instantTradeOpen}">${L('Instant Trade','Hurtighandel')}</button>`:''}<div role="group" aria-label="${L('Data mode','Datamodus')}">${button(L('Provider','Leverandør'),'mode-provider',!sample?'selected':'',`aria-pressed="${!sample}"`)}${button(L('Sample','Eksempel'),'mode-sample',sample?'selected':'',`aria-pressed="${sample}"`)}</div>${terminalIconButton(L('Refresh workspace','Oppdater arbeidsområdet'),'refresh-terminal','refresh')}${!user()&&sample?button(canRegister()?L('Create account','Opprett konto'):L('Log in','Logg inn'),canRegister()?'signup':'login','primary'):''}</div></div>`;}
function liveMarketRegime(){
  if(terminalMode==='sample')return sampleState?.regime||null;
  let up=0,down=0,total=0;
  for(const item of watchlist){
    const q=item.id===selectedInstrument?.id?(marketData?.quote||watchPrice(item.id)):watchPrice(item.id);
    if(q?.changePercent!=null&&Number.isFinite(Number(q.changePercent))){
      total++;if(Number(q.changePercent)>0.05)up++;else if(Number(q.changePercent)<-0.05)down++;
    }
  }
  for(const q of cryptoQuotes.slice(0,8)){
    if(q?.change24hPct!=null&&Number.isFinite(Number(q.change24hPct))){
      total++;if(Number(q.change24hPct)>0.15)up++;else if(Number(q.change24hPct)<-0.15)down++;
    }
  }
  if(total<3)return null;
  const ratio=up/total;
  const label=ratio>=0.62?'bullish':ratio<=0.38?'bearish':'mixed';
  return {label,advancing:up,declining:down,total,live:true};
}
function quickStartStorageKey(){return `nortivo.terminal.quickstart.dismissed.v1:${user()?.id||'guest'}`;}
function quickStartDismissed(){try{return localStorage.getItem(quickStartStorageKey())==='1';}catch{return false;}}
function overviewQuickStartStrip(){
  if(!isAdvancedMode()||terminalMode!=='provider'||!pro()||quickStartDismissed()||holdingsSnapshot().all.length>0||cryptoBotRunning())return '';
  return `<div class="pt-quickstart-strip" role="region" aria-label="${L('Pro Quick Start','Pro hurtigstart')}">
    <div class="pt-qs-lead"><span class="badge">${L('60s Quick Start','60s hurtigstart')}</span><span>${L('Run your first institutional check in one click:','Kjør din første institusjonelle sjekk med ett klikk:')}</span></div>
    <div class="pt-qs-actions">
      ${terminalButton(L('1 · 4K Scenario Check','1 · 4K-scenariosjekk'),'stock-check','activity','pt-qs-btn')}
      ${terminalButton(L('2 · Live 24/7 Crypto','2 · Direkte 24/7 Krypto'),'switch-live-crypto','chart-candle','pt-qs-btn')}
      ${terminalButton(L('3 · VPVR + Split 2×','3 · VPVR + Split 2×'),'quickstart-pro-chart','stack-2','pt-qs-btn')}
      <button type="button" class="pt-qs-close" data-product="dismiss-quickstart" aria-label="${L('Dismiss quick start','Lukk hurtigstart')}">×</button>
    </div>
  </div>`;
}
function activeTelemetryBars(){
  const sample=terminalMode==='sample';
  if(sample){
    const sym=selectedInstrument?.symbol||(sampleState?.catalog||[])[0]?.symbol;
    const m=sym?sampleState?.markets?.[sym]:null;
    const bKey=({'1m':'bars','5m':'bars5m','15m':'bars15m','1h':'bars1h','4h':'bars4h','1d':'bars1d'})[resolution]||'bars5m';
    return {bars:m?.[bKey]||m?.bars||[],symbol:sym||'NVDA',scale:100};
  }
  if(overviewAssetKind==='crypto'||terminalView==='crypto'){
    const raw=cryptoChartData?.bars||cryptoChartCache.get(`${cryptoSelectedPair}|${cryptoResolution}`)?.data?.bars||cryptoChartCache.get(`${cryptoSelectedPair}|5m`)?.data?.bars||[];
    return {bars:terminalChartBars(raw),symbol:cryptoSelectedPair.split('-')[0],scale:100000000};
  }
  const rawEq=marketData?.bars||[];
  if(rawEq.length>=28)return {bars:terminalChartBars(rawEq),symbol:selectedInstrument?.symbol||'NVDA',scale:100000000};
  const rawCrypto=cryptoChartCache.get(`${cryptoSelectedPair}|5m`)?.data?.bars||cryptoChartData?.bars||[];
  if(rawCrypto.length>=28)return {bars:terminalChartBars(rawCrypto),symbol:cryptoSelectedPair.split('-')[0],scale:100000000};
  return {bars:[],symbol:selectedInstrument?.symbol||'NVDA',scale:100};
}
function terminalMetrics(){
  const sample=terminalMode==='sample',a=sample?sampleState?.account:null,c=currentConnection(),b=!sample?c?.balances:null;
  const r=sample?sampleState?.regime:liveMarketRegime();
  const botSum=!sample?cryptoBotState?.summary:null;
  const spotWallet=!sample?cryptoSpotWallet:null;
  const extBooks=!sample?getExternalBrokers():[];
  const extVal=extBooks.reduce((s,e)=>s+(e.book?.pos||[]).reduce((ps,p)=>ps+Number(p.q||0)*Number(p.p||p.c||0),0),0);
  const spotPositionsValue=(spotWallet?.positions||[]).reduce((s,p)=>{const q=cryptoQuoteFor(p.pair);return s+Number(q?.price||p.avgCostUsd||0)*Number(p.quantity||0);},0);
  const spotEquity=spotWallet?Number(spotWallet.cashUsd||0)+spotPositionsValue:null;
  const hasBotBook=Boolean(botSum&&(botSum.closedTrades>0||cryptoBotRunning()||(botSum.positions||[]).length));
  const hasSpotBook=Boolean(spotWallet&&((spotWallet.fills||[]).length||(spotWallet.positions||[]).length));
  const bookKind=sample?'sample':b?.equity!==undefined?'broker':hasBotBook?'bot':hasSpotBook?'spot':extVal>0?'csv':'unlinked';
  const card=(label,value,sub,cls='')=>`<div class="panel kpi ${cls}"><span class="kpi-label">${label}</span><strong class="kpi-value number">${value}</strong><span class="kpi-sub muted">${sub}</span></div>`;
  const connectCta=`<button type="button" class="pt-kpi-connect" data-product="broker">${L('Connect broker','Koble megler')} ${terminalIcon('chevron-right')}</button>`;
  const eqTitle=bookKind==='sample'?L('Sample portfolio value','Eksempelporteføljens verdi'):bookKind==='broker'?L('Broker portfolio value','Meglerporteføljens verdi'):bookKind==='bot'?L('Auto Bot equity','Auto-bot egenkapital'):bookKind==='spot'?L('Paper Crypto equity','Papirkrypto-verdi'):bookKind==='csv'?L('Imported CSV holdings','Importert CSV-verdi'):L('Paper Desk capacity','Papirdesk-kapasitet');
  const eqVal=bookKind==='sample'&&a?money(String(a.equityMinor/100),'USD'):bookKind==='broker'?money(b.equity,b.currency):bookKind==='bot'?money(botSum.equityUsd.toFixed(2),'USD'):bookKind==='spot'?money(spotEquity.toFixed(2),'USD'):bookKind==='csv'?money(extVal.toFixed(2),'USD'):money(Number(spotWallet?.cashUsd??100000).toFixed(0),'USD');
  const eqSub=bookKind==='sample'?L('Virtual USD ledger','Virtuell USD-hovedbok'):bookKind==='broker'?`${esc(c?.provider||'Broker')} · ${L('Synced','Synkronisert')}`:bookKind==='bot'||bookKind==='spot'||bookKind==='csv'?`${bookKind==='bot'?L('Paper bot','Papirbot'):bookKind==='spot'?L('Paper spot','Papirspot'):L('CSV book','CSV-bok')} · ${connectCta}`:connectCta;

  const {bars:telBars,symbol:telSym}=activeTelemetryBars();
  const hasLiveBars=Array.isArray(telBars)&&telBars.length>=28;
  const liveCloud=hasLiveBars?thetaCloudSeries(telBars):null;
  const liveConf=hasLiveBars?computeMultiTimeframeConfluence(telBars):null;

  const adv=isAdvancedMode();
  const hasWinRate=(bookKind==='sample'&&a?.winRate!=null)||(bookKind==='bot'&&botSum?.winRatePct!=null);
  const winLabel=hasWinRate?L('Win rate','Treffprosent'):adv?L('θ Cloud edge','θ Cloud-fordel'):L('Price outlook','Kursutsikt');
  const winVal=bookKind==='sample'&&a?.winRate!=null?decimal(Number(a.winRate).toFixed(1))+'%':bookKind==='bot'&&botSum?.winRatePct!=null?decimal(Number(botSum.winRatePct).toFixed(1))+'%':liveCloud?(adv?`${Math.round((liveCloud.pUp>=0.5?liveCloud.pUp:1-liveCloud.pUp)*100)}% ${liveCloud.pUp>=0.5?L('UP','OPP'):L('DOWN','NED')}`:`${Math.round((liveCloud.pUp>=0.5?liveCloud.pUp:1-liveCloud.pUp)*100)}% ${liveCloud.pUp>=0.5?L('Upward','Oppover'):L('Downward','Nedover')}`):L('Ready','Klar');
  const winSub=bookKind==='bot'&&hasWinRate?L('Auto Bot closed trades','Auto-bot lukkede handler'):hasWinRate?L('Closed account trades','Lukkede handler på kontoen'):liveCloud?`${esc(telSym)} · ${adv?L('8-bar density cone','8-stolpers tetthet'):L('Short-term trend','Kortsiktig trend')}`:L('Ready for live data','Klar for markedsdata');
  const winCls=!hasWinRate&&liveCloud?(liveCloud.pUp>=0.55?'positive':liveCloud.pUp<=0.45?'negative':''):'';

  const hasPf=(bookKind==='sample'&&a?.profitFactor!=null)||(bookKind==='bot'&&botSum?.profitFactor!=null);
  const pfLabel=hasPf?L('Profit factor','Profittfaktor'):L('Quant confluence','Quant-konfluens');
  const pfVal=bookKind==='sample'&&a?.profitFactor!=null?decimal(Number(a.profitFactor).toFixed(2)):bookKind==='bot'&&botSum?.profitFactor!=null?decimal(Number(botSum.profitFactor).toFixed(2)):liveConf?`${liveConf.score}/100`:L('Standby','Klar');
  const pfSub=bookKind==='bot'&&hasPf?L('Auto Bot gains / losses','Auto-bot gevinst / tap'):hasPf?L('Realized gains / losses','Realiserte gevinster / tap'):liveConf?`${esc(liveConf.label)} · RSI ${liveConf.rsi!=null?liveConf.rsi.toFixed(0):'—'}`:L('Multi-timeframe score','Fler-tidsramme score');
  const pfCls=!hasPf&&liveConf?(liveConf.score>=60?'positive':liveConf.score<=40?'negative':''):'';

  const cashLabel=bookKind==='sample'?L('Unrealized P&L','Urealisert resultat'):bookKind==='bot'?L('Bot cash reserve','Bot kontantreserve'):bookKind==='spot'?L('Paper Crypto cash','Papirkrypto kontanter'):bookKind==='broker'?L('Available cash','Tilgjengelige kontanter'):L('24/7 Crypto desk','24/7 Kryptodesk');
  const cashVal=bookKind==='sample'&&a?money(String(a.unrealizedPnlMinor/100),'USD'):bookKind==='broker'&&b?.cash!==undefined?money(b.cash,b.currency):bookKind==='bot'?money(botSum.cashUsd.toFixed(2),'USD'):bookKind==='spot'?money(Number(spotWallet.cashUsd||0).toFixed(2),'USD'):`${cryptoQuotes.length||CRYPTO_CATALOG.length} ${L('pairs','par')}`;
  const cashSub=bookKind==='sample'?L('Open virtual positions','Åpne virtuelle posisjoner'):bookKind==='broker'?L('At connected broker','Hos tilkoblet megler'):bookKind==='bot'||bookKind==='spot'?L('Paper execution book','Papirhandelsbok'):L('Live multi-exchange NBBO','Direkte flerbørs NBBO');
  const cashCls=bookKind==='sample'&&a?.unrealizedPnlMinor>0?'positive':bookKind==='sample'&&a?.unrealizedPnlMinor<0?'negative':'';

  const hasTrades=(bookKind==='sample'&&Number(a?.completedTrades)>0)||(bookKind==='bot'&&Number(botSum?.closedTrades)>0)||(bookKind==='spot'&&(spotWallet?.fills?.length||0)>0);
  const tradesLabel=hasTrades?L('Completed trades','Fullførte handler'):L('Realized ATR(14)','Realisert ATR(14)');
  const tradesVal=bookKind==='sample'&&Number(a?.completedTrades)>0?decimal(a.completedTrades):bookKind==='bot'&&Number(botSum?.closedTrades)>0?decimal(botSum.closedTrades):bookKind==='spot'&&(spotWallet?.fills?.length||0)>0?decimal((spotWallet.fills||[]).length):liveConf?.atrPct!=null?`${liveConf.atrPct.toFixed(2)}%`:L('Standby','Klar');
  const tradesSub=bookKind==='sample'&&hasTrades?L('Sample account only','Kun eksempelkonto'):bookKind==='bot'&&hasTrades?L('Auto Bot ledger','Auto-bot hovedbok'):bookKind==='spot'&&hasTrades?L('Paper spot fills','Papirspot-utførelser'):`${esc(telSym)} · ${L('14-bar range volatility','14-stolpers volatilitet')}`;

  const regTone=r?.label==='bullish'?'positive':r?.label==='bearish'?'negative':'';
  const regLabel=r?({bullish:adv?L('Bullish','Stigende'):L('Rising','Stigende'),bearish:adv?L('Bearish','Fallende'):L('Falling','Fallende'),mixed:L('Mixed','Blandet')})[r.label]||esc(r.label):cryptoQuotes.length?L('24/7 Crypto Live','24/7 Krypto direkte'):L('Session standby','Økt venter');
  const regSub=r?(r.live?`${r.advancing}/${r.total} ${L('advancing','stigende')}`:L('Sample price breadth','Eksempelets kursbredde')):L('Real-time breadth sync','Direkte breddesynk');
  return [
    card(eqTitle,eqVal,eqSub,'pt-equity'),
    card(winLabel,winVal,winSub,winCls),
    card(pfLabel,pfVal,pfSub,pfCls),
    card(cashLabel,cashVal,cashSub,cashCls),
    card(tradesLabel,tradesVal,tradesSub),
    `<div class="panel kpi kpi-regime"><div class="regime-icon">${terminalIcon('activity')}</div><div><span class="kpi-label">${adv?L('Market regime','Markedstilstand'):L('Market mood','Markedsstemning')}</span><strong class="kpi-value ${regTone}">${regLabel}</strong><span class="kpi-sub muted">${regSub}</span></div></div>`
  ];
}
function terminalTrendPanel(){const r=terminalMode==='sample'?sampleState?.regime:null,total=Number(r?.total),advancing=Number(r?.advancing),score=Number.isFinite(total)&&total>0&&Number.isFinite(advancing)?Math.min(100,Math.max(0,Math.round(advancing/total*100))):null,declining=r?.declining??null,unchanged=r&&declining!==null?Math.max(0,r.total-r.advancing-declining):null;return `<section class="panel pt-trend-panel"><div class="panel-heading"><h2>${L('Market breadth','Markedsbredde')}</h2>${terminalIconButton(L('Data sources','Datakilder'),'integration-status','info-circle')}</div><div class="trend"><div class="trend-score pt-breadth-ring${score===null?' pt-breadth-unavailable':''}" data-known="${score!==null}"><svg class="pt-breadth-ring-chart" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><circle class="pt-breadth-ring-track" cx="50" cy="50" r="44"></circle>${score===null?'':`<circle class="pt-breadth-ring-arc" cx="50" cy="50" r="44" pathLength="100" stroke-dasharray="${score} 100"></circle>`}</svg><div class="pt-breadth-ring-value"><strong class="number">${score===null?'—':score+'%'}</strong><small>${L('advancing','stigende')}</small></div></div><div class="trend-factors"><div class="trend-factor"><span>${L('Universe','Utvalg')}</span><strong>${r?.total??'—'}</strong></div><div class="trend-factor"><span>${L('Advancing','Stigende')}</span><strong class="${r?.advancing>0?'positive':''}">${r?.advancing??'—'}</strong></div><div class="trend-factor"><span>${L('Declining','Fallende')}</span><strong>${declining??'—'}</strong></div>${unchanged>0?`<div class="trend-factor"><span>${L('Unchanged','Uendret')}</span><strong>${unchanged}</strong></div>`:''}<small class="muted">${r?L('Sample · previous close','Eksempel · forrige sluttkurs'):L('Licensed coverage required','Krever lisensiert dekning')}</small></div></div></section>`;}
function terminalCompanyReport(compact=false){const r=terminalReport,sign=value=>Number(value)>0?'+':'',tone=value=>Number(value)>0?'positive':Number(value)<0?'negative':'';return `<section class="panel pt-report ${compact?'pt-report-compact':''}"><div class="panel-heading"><h2>${terminalIcon('chart-bar')}${L('Company history · 2026','Selskapshistorikk · 2026')}</h2><a class="pt-icon-link" href="${companyPath('report-2026')}" aria-label="${L('Full company report','Full selskapsrapport')}">${terminalIcon('arrow-up-right')}</a></div>${r?`<div class="report-summary"><p class="p-source">${L('Nortivo · NOK · 2 Jan–17 Nov 2026','Nortivo · NOK · 2. jan.–17. nov. 2026')}</p><div class="report-return number ${tone(r.returnOnOpeningEquityPercent)}">${sign(r.returnOnOpeningEquityPercent)}${decimal(r.returnOnOpeningEquityPercent)}%</div><p class="p-meta">${L('Return on opening equity','Avkastning på inngående egenkapital')}</p><div class="report-row"><span>${L('Trading P&L','Handelsresultat')}</span><span class="number">${money(String(r.profitOre/100),'NOK')}</span></div><div class="report-row"><span>${L('Sessions / trades','Økter / handler')}</span><span class="number">${decimal(r.sessions)} / ${decimal(r.trades)}</span></div><div class="report-row"><span>${L('Avg. session return on deployed capital','Snittavkastning per økt på anvendt kapital')}</span><span class="number ${tone(r.averageDeployedDailyPercent)}">${sign(r.averageDeployedDailyPercent)}${decimal(r.averageDeployedDailyPercent)}%</span></div><div class="report-row"><span>${L('Maximum drawdown','Største verdifall')}</span><span class="number negative">${decimal(r.maxDrawdownPercent)}%</span></div><p class="report-footnote">${compact?L('Company history · NOK · Separate from your account.','Selskapshistorikk · NOK · Adskilt fra kontoen din.'):L('Historical company results, separate from your account and from returns on total account equity per day.','Historiske selskapsresultater, adskilt fra kontoen din og fra daglig avkastning på samlet egenkapital.')} <a href="${companyPath('report-2026')}">${L('Full report, risk & method','Full rapport, risiko og metode')}</a></p></div>`:`<div class="pt-empty"><p>${L('Company report unavailable','Selskapsrapport utilgjengelig')}</p><a href="${companyPath('report-2026')}">${L('Open report','Åpne rapport')}</a></div>`}</section>`;}
async function loadTerminalReport(){
  if(terminalReport||terminalReportLoading)return;
  terminalReportLoading=true;
  try{
    const response=await fetch('/report-2026/summary.json',{credentials:'omit'});
    if(!response.ok)return;
    const data=await response.json();
    if(!Number.isFinite(data.profitOre)||!Number.isFinite(data.returnOnOpeningEquityPercent))return;
    terminalReport=data;
    const panel=el('.pt-report',root);
    if(panel&&!panel.contains(document.activeElement)){
      panel.outerHTML=deskWidget(panel.dataset.deskWidget,terminalCompanyReport(panel.classList.contains('pt-report-compact')));
    }
  }catch{}finally{terminalReportLoading=false;}
}
function engineAccess(){return pro()&&terminalMode==='provider';}
function stockChecks(){
  if(!engineAccess())return '';
  const sym=esc((selectedInstrument||watchlist[0])?.symbol||'NVDA');
  return `<div class="p-notice"><strong>${L('AI Stock & Day-Trade Adviser · 4,096 paths','KI-aksje- og intradagrådgiver · 4 096 forløp')}</strong><p class="p-meta">${L('Runs 4,096 conditional outcome paths, adaptive forecast learning, trading-cost stress tests, and AI review for','Kjører 4 096 betingede utfallsforløp, tilpasset prognoselæring, kostnadsstresstest og KI-vurdering for')} <strong>${sym}</strong>.</p><div class="p-actions">${terminalButton(L('AI Stock Adviser (5d / 20d)','KI-aksjerådgiver (5d / 20d)'),'stock-check','chart-histogram','primary')}${terminalButton(L('Day-Trade Adviser (30m / 60m / Close)','Intradag-rådgiver (30m / 60m / Slutt)'),'intraday-check','activity')}</div></div>`;
}
async function openEngineTool(tool){
  if(!engineAccess()||dialog.open)return;
  const fallbackStocks=watchlistFromIds(['XNAS:NVDA:USD','XNAS:AAPL:USD','XNAS:MSFT:USD','XNAS:GOOGL:USD','XNAS:AMZN:USD','XNAS:META:USD','XNAS:TSLA:USD','ARCX:SPY:USD']);
  const instrument=selectedInstrument||watchlist[0]||fallbackStocks[0];
  if(tool!=='crypto-lab'&&!instrument)return;
  const instruments=[...watchlist,...fallbackStocks];
  const version=sessionVersion;
  const active=()=>version===sessionVersion&&engineAccess()&&surface==='workspace';
  const {openEngine}=await import('/terminal/engine-tools.mjs?v=15');
  if(active()&&!dialog.open)openEngine({dialog,showDialog,L,esc,date,post,api,errorText,instrument,instruments,tool,active,
    usageChanged:()=>{api('product-ai-usage').then(data=>{if(active()&&snapshot)snapshot.ai=data;}).catch(()=>{});}});
}
function cryptoLauncher(){
  return engineAccess()?terminalButton(L('Crypto lab','Kryptolab'),'crypto-lab','chart-candle'):'';
}
function terminalResearchPanel(){const eligible=pro(),state=dataState(snapshot?.readiness?.market,eligible),available=['current','delayed','closed'].includes(state);return panel(L('Test a strategy','Test en strategi'),`<p class="p-meta">${L('Review historical rules and explicit trading costs before comparing results. A backtest is separate from live account performance.','Kontroller historiske regler og uttrykkelige handelskostnader før du sammenligner resultater. En historisk test er adskilt fra faktisk kontoavkastning.')}</p><div class="p-actions">${button(L('Run backtest','Kjør historisk test'),'backtest','',!eligible||!available?'disabled':'')}${button(L('Scan markets','Skann markeder'),'scan','',!eligible||!available?'disabled':'')}</div>${!available?unavailable('market',eligible):''}<div id="research-result" aria-live="polite"></div>`);}
function holdingsSnapshot(){
  const sample=terminalMode==='sample',currency=currentConnection()?.balances?.currency||'USD';
  const liveConns=sample?[]:allBrokerConnections();
  const stockRows=[];
  const brokerCryptoRows=[];
  if(sample){
    for(const row of (sampleState?.positions||[])){
      const sym=row.symbol||row.instrumentId||'—';
      const qty=Number(row.quantity||0);
      const val=Number(row.marketValueMinor||0)/100;
      const avg=Number(row.averagePrice||0);
      const pnl=Number(row.unrealizedPnlMinor||0)/100;
      const cost=avg>0&&qty>0?avg*qty:(val-pnl);
      const pnlPct=cost>0?(pnl/cost)*100:null;
      stockRows.push({kind:'stock',id:row.instrumentId||sym,symbol:sym,qty,avg,cost,val,pnl,pnlPct,currency:row.currency||currency});
    }
  }else{
    for(const conn of liveConns){
      for(const row of (conn.positions||[])){
        const sym=row.symbol||row.instrumentId||'—';
        const isCrypt=row.assetClass==='crypto'||/-USD$/.test(sym);
        const qty=Number(row.quantity||0);
        if(!(qty>0))continue;
        const liveQ=isCrypt?cryptoQuoteFor(sym.includes('-')?sym:`${sym}-USD`):(row.instrumentId?watchPrice(row.instrumentId):null);
        const curPx=liveQ?.price!=null?Number(liveQ.price):Number(row.currentPrice||0);
        const val=curPx>0?curPx*qty:Number(row.marketValue||0);
        const avg=Number(row.averageEntryPrice||row.averagePrice||0);
        const rawPnl=row.unrealizedPl!=null?Number(row.unrealizedPl):row.unrealizedPnl!=null?Number(row.unrealizedPnl):null;
        const cost=avg>0?avg*qty:(rawPnl!=null?val-rawPnl:val);
        const pnl=rawPnl!=null&&!liveQ?.price?rawPnl:(val-cost);
        const pnlPct=cost>0?(pnl/cost)*100:null;
        const item={kind:isCrypt?'crypto':'stock',id:row.instrumentId||`${conn.id}:${sym}`,pair:isCrypt?(sym.includes('-')?sym:`${sym}-USD`):null,symbol:sym,brokerSymbol:row.brokerSymbol||sym,qty,avg,cost,val,pnl,pnlPct,currency:row.currency||conn.balances?.currency||currency,brokerName:row.source||conn.provider,connectionId:conn.id,canTrade:conn.canTrade!==false,isBrokerLive:true};
        if(isCrypt)brokerCryptoRows.push(item);else stockRows.push(item);
      }
    }
  }
  if(!sample){
    for(const entry of getExternalBrokers()){
      for(const pos of (entry?.book?.pos||[])){
        const qty=Number(pos.q||0);
        if(!(qty>0))continue;
        const norm=normalizeExtPos(pos);
        const liveQ=norm.instrumentId?watchPrice(norm.instrumentId):null;
        const avg=Number(pos.c||pos.p||0);
        const mark=liveQ?.price!=null?Number(liveQ.price):Number(pos.p||avg);
        const val=mark*qty,cost=avg>0?avg*qty:val,pnl=val-cost,pnlPct=cost>0?(pnl/cost)*100:null;
        stockRows.push({kind:'stock',id:norm.instrumentId||`ext:${entry.broker}:${norm.symbol}`,symbol:norm.symbol,qty,avg,cost,val,pnl,pnlPct,currency:pos.u||'USD',brokerName:entry.broker,isExternal:true,clickableInstrument:norm.instrumentId});
      }
    }
  }
  const cryptoRows=[...brokerCryptoRows,...(!sample?(cryptoSpotWallet?.positions||[]).map(pos=>{
    const q=cryptoQuoteFor(pos.pair),live=Number(q?.price||pos.avgCostUsd||0),qty=Number(pos.quantity||0);
    const avg=Number(pos.avgCostUsd||0),val=live*qty,cost=avg*qty,pnl=val-cost,pnlPct=cost>0?(pnl/cost)*100:null;
    return {kind:'crypto',id:pos.pair,pair:pos.pair,symbol:pos.symbol||pos.pair.split('-')[0],qty,avg,cost,val,pnl,pnlPct,currency:'USD',isBot:false};
  }):[])];
  const botPositions=!sample?(cryptoBotState?.summary?.positions?.length?cryptoBotState.summary.positions:(cryptoBotState?.summary?.position?[cryptoBotState.summary.position]:[])):[];
  for(const botPos of botPositions){
    if(botPos&&Number(botPos.quantity)>1e-8){
      const q=cryptoQuoteFor(botPos.pair),live=Number(q?.price||botPos.markPrice||botPos.entryPrice||0),qty=Number(botPos.quantity||0);
      const avg=Number(botPos.entryPrice||0),val=live*qty,cost=avg*qty,pnl=val-cost,pnlPct=cost>0?(pnl/cost)*100:null;
      cryptoRows.push({kind:'crypto',id:`bot:${botPos.pair}`,pair:botPos.pair,symbol:botPos.symbol||botPos.pair.split('-')[0],qty,avg,cost,val,pnl,pnlPct,currency:'USD',isBot:true});
    }
  }
  const all=[...stockRows,...cryptoRows].sort((a,b)=>b.val-a.val);
  const totalVal=all.reduce((s,r)=>s+(Number.isFinite(r.val)?r.val:0),0);
  const totalPnl=all.reduce((s,r)=>s+(Number.isFinite(r.pnl)?r.pnl:0),0);
  const totalCost=all.reduce((s,r)=>s+(Number.isFinite(r.cost)?r.cost:0),0);
  const totalPct=totalCost>0?(totalPnl/totalCost)*100:null;
  const brokerCash=liveConns.reduce((s,c)=>s+(Number(c.balances?.cash)||0),0);
  const cryptoCash=!sample?Number(cryptoSpotWallet?.cashUsd??100000):Number((sampleState?.account?.cashMinor||sampleState?.account?.equityMinor||10000000)/100);
  const cashUsd=sample?cryptoCash:(brokerCash>0?brokerCash+cryptoCash:cryptoCash);
  const realizedUsd=!sample?Number(cryptoSpotWallet?.realizedPnlUsd||0):0;
  const filtered=holdingsFilter==='all'?all:all.filter(r=>r.kind===holdingsFilter);
  const sig=`${sample?'s':'p'}|${liveConns.length}|${holdingsFilter}|${holdingsPnlMode}|${holdingsPrivacy?'1':'0'}|${all.map(r=>`${r.kind}:${r.id}:${r.qty.toFixed(6)}`).join(',')}`;
  return {sample,stockRows,cryptoRows,all,filtered,totalVal,totalPnl,totalCost,totalPct,cashUsd,realizedUsd,sig};
}
function holdingPositionCard(r,totalVal,sample){
  const weight=totalVal>0?Math.round((r.val/totalVal)*100):0;
  const isCrypto=r.kind==='crypto';
  const qtyText=decimal(String(Number(r.qty.toFixed(isCrypto?4:2))));
  const avgText=r.avg>0?(isCrypto?cryptoPriceText(r.avg):decimal(r.avg.toFixed(2))):null;
  const valText=holdingsPrivacy?'••••':money(r.val.toFixed(2),r.currency);
  const pnlTone=r.pnl>0?'positive':r.pnl<0?'negative':'';
  const selectAttrs=r.isBot?`data-product="open-crypto-bot"`:isCrypto?`data-product="crypto-select" data-pair="${esc(r.pair||r.id)}"`:r.isExternal&&!r.clickableInstrument?`data-product="open-broker-import"`:`data-product="market-select" data-instrument="${esc(r.clickableInstrument||r.id)}"`;
  return `<article class="pt-h-card${r.isBot?' is-bot-pos':''}${r.isExternal?' is-ext-pos':''}" data-holding-row="${esc(r.id)}">
    <div class="pt-h-card-main">
      <button type="button" class="pt-h-asset-btn" ${selectAttrs}>
        <span class="pt-h-icon">${isCrypto?terminalCryptoGlyph(r.symbol):terminalInstrumentGlyph(r.symbol)}</span>
        <span class="pt-h-id"><strong>${esc(r.symbol)}${r.isBot?` <em class="pt-h-bot-tag">${L('AUTO BOT','AUTO-BOT')}</em>`:r.brokerName?` <em class="pt-h-broker-tag">${esc(r.brokerName)}</em>`:''}</strong><small class="number">${qtyText}${avgText?` · ${L('Avg','Snitt')} $${avgText}`:''}</small></span>
      </button>
      <div class="pt-h-spark-wrap">${holdingSparklineSvg(r)}</div>
      <div class="pt-h-metrics">
        <strong class="pt-h-val number" data-holding-val>${valText}</strong>
        <button type="button" class="pt-h-pnl-pill number ${pnlTone}" data-product="holdings-pnl-mode" data-holding-pnl title="${L('Toggle $ / %','Bytt $ / %')}">${formatHoldingPnl(r.pnl,r.pnlPct,r.currency)}</button>
      </div>
    </div>
    <div class="pt-h-gauge-row">${holdingGaugeSvg(r.pnlPct)}</div>
    <div class="pt-h-card-foot">
      <span class="pt-h-cost number">${L('Bought','Kjøpt')} ${holdingsPrivacy?'••••':money(r.cost.toFixed(0),r.currency)} · ${weight}%</span>
      <div class="pt-h-quick-acts">
        ${r.isBot?`<button type="button" class="pt-h-qs is-bot-manage" data-product="open-crypto-bot">${L('Manage Bot','Styr robot')}</button>`:r.isBrokerLive&&r.canTrade&&!sample?`<button type="button" class="pt-h-qs is-buy" data-product="broker-quick-trade" data-conn="${esc(r.connectionId)}" data-symbol="${esc(r.brokerSymbol||r.symbol)}" data-side="buy">${L('Buy','Kjøp')}</button><button type="button" class="pt-h-qs is-max" data-product="broker-quick-trade" data-conn="${esc(r.connectionId)}" data-symbol="${esc(r.brokerSymbol||r.symbol)}" data-side="sell" data-qty="${esc(String(r.qty))}">${L('Sell','Selg')}</button>`:isCrypto&&!sample?[25,50,100].map(p=>`<button type="button" class="pt-h-qs${p===100?' is-max':''}" data-product="holding-quick-sell" data-pair="${esc(r.pair||r.id)}" data-pct="${p}">${p===100?L('Max','Alt'):p+'%'}</button>`).join(''):`<button type="button" class="pt-h-qs is-neutral" ${selectAttrs}>${L('Chart','Graf')}</button>`}
      </div>
    </div>
  </article>`;
}
function terminalHoldingsWidget(){
  const snap=holdingsSnapshot(),{sample,stockRows,cryptoRows,all,filtered,totalVal,totalPnl,totalPct,cashUsd,realizedUsd,sig}=snap;
  const heroVal=all.length?totalVal:cashUsd;
  const heroText=holdingsPrivacy?'$••••••':money(heroVal.toFixed(2),'USD');
  const pnlTone=totalPnl>0?'positive':totalPnl<0?'negative':'';
  const arrow=totalPnl>0?'▲ ':totalPnl<0?'▼ ':'';
  const launchPairs=['BTC-USD','ETH-USD','SOL-USD'];
  const launchCards=sample
    ?['NVDA','AAPL','MSFT'].map(sym=>{
      const m=sampleState?.markets?.[sym],q=m?.quote,price=q?decimal(String(q.priceMinor/100)):'—',chg=q?.changePercent;
      const sparkRow={kind:'stock',id:sym,symbol:sym,pnlPct:chg??0};
      return `<article class="pt-h-launch-card" data-sample-card="${esc(sym)}">
        <button type="button" class="pt-h-launch-top" data-product="market-select" data-instrument="${esc(sym)}">
          <span class="pt-h-icon">${terminalInstrumentGlyph(sym)}</span>
          <span class="pt-h-id"><strong>${esc(sym)}</strong><small>${esc(shortCompanyName(m?.name,sym))}</small></span>
          <span class="pt-h-launch-spark">${holdingSparklineSvg(sparkRow)}</span>
          <span class="pt-h-launch-quote"><b class="number">$${price}</b><em class="number ${chg>0?'positive':chg<0?'negative':''}">${chg!=null?`${chg>0?'+':''}${terminalPercent(chg)}%`:'—'}</em></span>
        </button>
      </article>`;
    }).join('')
    :launchPairs.map(pair=>{
    const meta=cryptoMeta(pair),q=cryptoQuoteFor(pair),chg=q?.change24hPct;
    const sparkRow={kind:'crypto',id:pair,symbol:meta.symbol,pnlPct:chg??0};
    return `<article class="pt-h-launch-card" data-launch-pair="${esc(pair)}">
      <button type="button" class="pt-h-launch-top" data-product="crypto-select" data-pair="${esc(pair)}">
        <span class="pt-h-icon">${terminalCryptoGlyph(meta.symbol)}</span>
        <span class="pt-h-id"><strong>${esc(meta.symbol)}</strong><small>${esc(meta.name)}</small></span>
        <span class="pt-h-launch-spark">${holdingSparklineSvg(sparkRow)}</span>
        <span class="pt-h-launch-quote"><b class="number" data-launch-price>${q?cryptoPriceText(q.price):'—'}</b><em class="number ${chg>0?'positive':chg<0?'negative':''}" data-launch-chg>${chg!=null?`${chg>0?'+':''}${terminalPercent(chg)}%`:'—'}</em></span>
      </button>
      ${pro()?`<div class="pt-h-launch-buy"><span class="pt-h-buy-hint">${L('Instant fill','Direkte kjøp')}</span><div class="pt-h-buy-pills"><button type="button" class="pt-h-qb" data-product="holding-quick-buy" data-pair="${esc(pair)}" data-amount="250"${!q?' disabled':''}>⚡ +$250</button><button type="button" class="pt-h-qb is-hot" data-product="holding-quick-buy" data-pair="${esc(pair)}" data-amount="1000"${!q?' disabled':''}>⚡ +$1K</button></div></div>`:''}
    </article>`;
  }).join('');
  return `<section class="panel pt-holdings-widget" data-holdings-sig="${esc(sig)}">
    <div class="panel-heading">
      <h2><i class="pt-h-live-orb" aria-hidden="true"></i>${L('Holdings','Beholdning')}</h2>
      <div class="heading-actions">
        <button type="button" class="pt-h-eye${holdingsPrivacy?' is-hidden':''}" data-product="holdings-privacy" aria-pressed="${holdingsPrivacy}" title="${holdingsPrivacy?L('Show balances','Vis saldoer'):L('Hide balances','Skjul saldoer')}">${holdingsPrivacy?L('Show','Vis'):'•••'}</button>
        ${terminalIconButton(L('Open Trade desk','Åpne handel'),'terminal-view','arrow-right',`data-view="trade"`)}
      </div>
    </div>
    <div class="pt-h-hero ${all.length?pnlTone:''}">
      <div class="pt-h-hero-row">
        <div class="pt-h-hero-val">
          <span class="pt-h-sublabel">${all.length?L('Invested value','Investert verdi'):sample?L('Virtual buying power','Virtuell kjøpekraft'):L('Paper Crypto Buying Power','Papirkrypto kjøpekraft')}</span>
          <strong class="number" data-holding-total-val>${heroText}</strong>
        </div>
        ${all.length?`<button type="button" class="pt-h-hero-pill number ${pnlTone}" data-product="holdings-pnl-mode" data-holding-total-pnl title="${L('Click to toggle $ / %','Klikk for å bytte $ / %')}">${holdingsPrivacy?'':arrow}${formatHoldingPnl(totalPnl,totalPct,'USD')}</button>`:`<div class="pt-h-hero-acts">${!sample&&!currentConnection()?`<button type="button" class="pt-h-link-btn" data-product="broker">${L('+ Connect broker','+ Koble megler')}</button>`:''}<span class="pt-h-ready-pill">${sample?L('Demo mode','Demomodus'):L('24/7 Live','24/7 Direkte')}</span></div>`}
      </div>
      ${all.length?`<div class="pt-h-hero-meta">
        <span>${L('Cash','Kontanter')} <b class="number">${holdingsPrivacy?'••••':money(cashUsd.toFixed(0),'USD')}</b></span>
        ${realizedUsd!==0?`<span>${L('Realized','Realisert')} <b class="number ${realizedUsd>0?'positive':'negative'}">${holdingsPrivacy?'••••':`${realizedUsd>0?'+':''}${money(realizedUsd.toFixed(2),'USD')}`}</b></span>`:`<span>${all.length} ${L(all.length===1?'position':'positions',all.length===1?'posisjon':'posisjoner')}</span>`}
      </div>${holdingsAllocationSvg(all,cashUsd)}`:''}
    </div>
    ${all.length?`<div class="pt-h-filters" role="group" aria-label="${L('Filter holdings','Filtrer beholdning')}">
      <button type="button" class="pt-h-tab${holdingsFilter==='all'?' is-active':''}" data-product="holdings-filter" data-filter="all">${L('All','Alle')} <span>${all.length}</span></button>
      <button type="button" class="pt-h-tab${holdingsFilter==='crypto'?' is-active':''}" data-product="holdings-filter" data-filter="crypto">${L('Crypto','Krypto')} <span>${cryptoRows.length}</span></button>
      <button type="button" class="pt-h-tab${holdingsFilter==='stock'?' is-active':''}" data-product="holdings-filter" data-filter="stock">${L('Stocks','Aksjer')} <span>${stockRows.length}</span></button>
    </div>
    <div class="pt-h-list">${filtered.length?filtered.map(r=>holdingPositionCard(r,totalVal,sample)).join(''):`<p class="pt-h-empty-filter">${L('No positions in this bucket yet.','Ingen posisjoner i denne kategorien ennå.')}</p>`}</div>`
    :`<div class="pt-h-launchpad">
      <div class="pt-h-launch-list">${launchCards}</div>
    </div>`}
    <div class="pt-watch-footer">
      <span>${all.length?L('Tap P&L pill to switch $ / %','Trykk P&L for å bytte $ / %'):L('Instant fills track live P&L here','Handler spores direkte med P&L her')}</span>
      <div class="pt-holdings-links">${!sample?button(L('+ Broker CSV','+ Megler CSV'),'open-broker-import'):''}${terminalButton(L('Crypto','Krypto'),'terminal-view','','',`data-view="crypto"`)}${terminalButton(L('Trade','Handel'),'terminal-view','','',`data-view="trade"`)}</div>
    </div>
  </section>`;
}
// A signed-in workspace stores only widget IDs and order. No market,
// broker or strategy records are changed when a widget is removed.
let sampleLayout = null;
function layoutOwner() {return user() && (terminalMode!=='sample'||pro()) ? user().id : null;}
function terminalLayout() {
  return normalizeLayout(layoutOwner() ? snapshot?.terminalLayout?.layout : sampleLayout);
}
function extraWidget(id) {
  const sample=terminalMode==='sample', name=widgetNames(L)[id];
  const link=(view,label)=>terminalButton(label,'terminal-view','arrow-right','',`data-view="${view}"`);
  const pairs=rows=>`<dl>${rows.map(([k,v,symbol])=>`<div><dt>${symbol?terminalInstrumentGlyph(symbol):''}${esc(k)}</dt><dd>${esc(String(v))}</dd></div>`).join('')}</dl>`;
  const note=value=>`<p class="p-meta">${esc(value)}</p>`;
  let body;
  if(id==='candle'){
    const market=chartMarket(), key=({'1m':'bars','5m':'bars5m','15m':'bars15m','1h':'bars1h','4h':'bars4h','1d':'bars1d'})[resolution];
    const bar=(market?.[key]||market?.bars)?.at(-1);
    body=bar?note(market.symbol+' · '+resolution+' · '+date(bar.time))+
      pairs([[L('Open','Åpning'),'open'],[L('High','Høy'),'high'],[L('Low','Lav'),'low'],[L('Close','Slutt'),'close']]
        .map(([title,field])=>[title,decimal(String(bar[field]/(market.priceScale||100)))])
        .concat([[L('Volume','Volum'),bar.volume==null?'—':decimal(bar.volume)]])):
      note(L('No candles available for this instrument.','Ingen kursstolper tilgjengelig for dette instrumentet.'));
  } else if(id==='positions'){
    const rows=sample?sampleState?.positions:currentConnection()?.positions;
    const currency=currentConnection()?.balances?.currency||'USD';
    body=(rows?.length ? pairs(rows.map(row=>[
      (row.symbol||row.instrumentId)+' × '+decimal(row.quantity),
      sample?money(String(row.unrealizedPnlMinor/100),'USD'):row.unrealizedPnl!=null?money(row.unrealizedPnl,row.currency||currency):'—',row.symbol
    ]))+note(L('Unrealized P&L','Urealisert resultat')) :
      note(sample||currentConnection()?L('No open positions.','Ingen åpne posisjoner.'):L('Connect a broker to see positions.','Koble til en megler for å se posisjoner.')))+
      link('trade',L('View positions','Vis posisjoner'));
  } else if(id==='strategies'){
    const rows=sample?(sampleState?.strategy?[sampleState.strategy]:[]):strategies;
    body=(rows.length?pairs(rows.map(row=>[row.name||row.symbol||L('Example','Eksempel'),sample?L('Sample','Eksempel'):row.enabled?L('Enabled','Aktivert'):L('Disabled','Deaktivert')])):
      note(L('No saved strategies.','Ingen lagrede strategier.')))+link('strategy',L('Open strategies','Åpne strategier'));
  } else {
    body=note(selectedInstrument?.symbol||L('Choose an instrument','Velg et instrument'))+
      link('research',L('Open research','Åpne analyse'))+link('news',L('Read news','Les nyheter'))+link('calendar',L('View events','Vis hendelser'));
  }
  return `<section class="panel tw-extra"><div class="panel-heading"><h2>${name}</h2></div><div class="tw-extra-body">${body}</div></section>`;
}
function terminalWidgets() {
  const metrics=terminalMetrics();
  return {...Object.fromEntries(METRICS.map((id,i)=>[id,()=>metrics[i]])),
    watchlist:marketListPanel,trend:terminalTrendPanel,chart:productionChartPanel,news:terminalNewsPanel,calendar:terminalCalendarPanel,
    positions:terminalHoldingsWidget,engine:terminalEnginePanel,signals:terminalSignalPanel,risk:terminalRiskPanel,report:()=>terminalCompanyReport(true),crypto:terminalCryptoWidget,
    strategies:()=>extraWidget('strategies'),candle:()=>extraWidget('candle'),research:()=>extraWidget('research')};
}
function deskWidget(id,html) {
  if(!id||id==='chart'&&terminalChartExpanded)return html;
  const name=widgetNames(L)[id], tip=L('Move or remove','Flytt eller fjern')+' · '+name;
  const grip=`<button class="tw-grip" data-grip="${id}" type="button" title="${tip}" aria-label="${tip}" aria-haspopup="dialog"></button>`;
  const tagged=html.replace(/^(<\w+)/,`$1 data-desk-widget="${id}"`);
  const anchor=METRICS.includes(id)?/^<[^>]+>/:id==='chart'?/<div class="chart-symbol">/:/<h2>/;
  return tagged.replace(anchor,match=>match+grip);
}
function terminalOverview() {
  const widgets=terminalWidgets(), {order,hidden}=terminalLayout();
  const slot=(start,end)=>order.slice(start,end).filter(id=>!hidden.includes(id));
  const show=id=>deskWidget(id,widgets[id]());
  const group=(name,items)=>items.length ? `<div class="${name}" data-slots="${items.length}">${items.map(show).join('')}</div>` : '';
  const top=slot(0,6),left=slot(6,8),center=slot(8,9),right=slot(9,11),lower=slot(11);
  if(!top.length&&!left.length&&!center.length&&!right.length&&!lower.length)
    return `<div class="tw-blank">${terminalButton(L('Add widgets','Legg til paneler'),'terminal-widgets','plus')}</div>`;
  const rail=left.length ? right.length ? 'both' : 'left' : right.length ? 'right' : 'none';
  const summary=group(top.every(id=>METRICS.includes(id))?'kpis':'bottom-grid tw-summary',top);
  const middle=left.length||center.length||right.length?
    `<div class="main-grid" data-rails="${rail}" data-center="${center[0]||'none'}">${group('left-column',left)}${center.map(show).join('')}${group('right-column',right)}</div>`:'';
  return summary+middle+group('bottom-grid',lower);
}
function refreshExtraWidgets(...ids) {
  if(terminalView!=='overview'||!root?.querySelector)return;
  for(const id of ids){
    const panel=el('[data-desk-widget="'+id+'"]',root);
    if(panel&&!panel.contains(document.activeElement))panel.outerHTML=deskWidget(id,extraWidget(id));
  }
}
let layoutSaving=false;
function bindTerminalWidgets() {
  const identity=()=>[sessionVersion,layoutOwner(),terminalMode,terminalView,surface,locale].join('|');
  bindWidgetMovement({root,L,identity,layout:terminalLayout,
    active:()=>!layoutSaving&&surface==='workspace'&&terminalView==='overview'&&!dialog?.open&&(pro()||terminalMode==='sample'),
    revision:()=>snapshot?.terminalLayout?.revision??0,
    async save(layout,revision) {
      const key=identity(), account=layoutOwner();
      layoutSaving=true;
      try{
        if(account){
          const saved=await post('product-layout',{layout,revision});
          if(account!==layoutOwner()||!snapshot)return false;
          if(saved.revision>=(snapshot.terminalLayout?.revision??0))snapshot.terminalLayout=saved;
        }else sampleLayout=layout;
        if(key!==identity())return false;
        renderTerminal();
        return true;
      } catch(e) {
        if(key!==identity())return false;
        if(e.status===409){
          const latest=await api('product-layout').catch(()=>null);
          if(key!==identity())return false;
          if(latest){snapshot.terminalLayout=latest;renderTerminal();}
          notify(L('Layout changed in another tab. Check the latest layout and try again.','Oppsettet ble endret i en annen fane. Kontroller oppsettet og prøv igjen.'));
        }else notify(L('Couldn’t save your layout. Try again.','Kunne ikke lagre oppsettet. Prøv igjen.'));
        return false;
      } finally { layoutSaving=false; }
    }});
}
async function editTerminalWidgets() {
  if(layoutSaving)return;
  const version=sessionVersion,account=layoutOwner();
  const active=()=>sessionVersion===version && layoutOwner()===account && surface==='workspace' && terminalView==='overview';
  const {openWidgetEditor}=await import('/terminal/widgets.mjs');
  if(!active()||dialog.open)return;
  if(account && !snapshot?.terminalLayout){
    const stored=await api('product-layout');
    if(!active()||dialog.open)return;
    snapshot.terminalLayout=stored;
  }
  const revision=snapshot?.terminalLayout?.revision;
  openWidgetEditor({
    dialog, L, icon:terminalIcon, showDialog, closeDialog, account:Boolean(account),
    initial:terminalLayout(), defaults:WIDGETS,
    async commit(layout, id) {
      if(!active())return;
      if(account) {
        const result=await post('product-layout',{layout,revision,requestId:id});
        if(!active())return;
        snapshot.terminalLayout=result;
      } else sampleLayout=layout;
      closeDialog();
      renderTerminal();
      el('[data-product="terminal-widgets"]',root)?.focus({preventScroll:true});
    },
    async reload() {
      const result=await api('product-layout');
      if(!active())return;
      snapshot.terminalLayout=result;
      closeDialog();
      renderTerminal();
      await editTerminalWidgets();
    },
  });
}
function customWidgetDefaults(type){
  if(type==='ticker_board')return {title:L('My Price Board','Min kursoversikt'),symbols:'NVDA, AAPL, BTC-USD, ETH-USD, SOL-USD',size:'2'};
  if(type==='quick_trade')return {title:L('Quick Trade Pad','Hurtighandel'),symbol:'BTC-USD',amounts:'100, 250, 1000, 2500',size:'1'};
  if(type==='price_targets')return {title:L('Target Monitor','Kursmål'),symbol:'BTC-USD',targetPrice:'105000',stopPrice:'82000',size:'1'};
  if(type==='risk_calc')return {title:L('Position Size Calculator','Posisjonskalkulator'),account:'25000',riskPct:'1',entry:'150',stop:'142',size:'1'};
  if(type==='market_clock')return {title:L('Market Sessions','Markedsklokker'),size:'1'};
  return {title:L('Pre-Trade Checklist','Sjekkliste før handel'),items:'Trend confirmed on higher timeframe\nStop-loss placed before entry\nRisk kept at or under 1% of account',note:'',checks:{},size:'1'};
}
function lookupCustomQuote(rawSym){
  const sym=String(rawSym||'').trim().toUpperCase();
  if(!sym)return null;
  const isCrypto=sym.includes('-')||CRYPTO_CATALOG.some(c=>c.symbol===sym||c.pair===sym);
  if(isCrypto){
    const pair=sym.includes('-')?sym:`${sym}-USD`;
    const q=cryptoQuoteFor(pair);
    const base=pair.split('-')[0];
    return {kind:'crypto',key:pair,symbol:base,pair,price:q?.price!=null?Number(q.price):null,chg:q?.change24hPct!=null?Number(q.change24hPct):null};
  }
  const inst=(watchlist||[]).find(i=>i.symbol?.toUpperCase()===sym)||(terminalMode==='sample'?(sampleState?.catalog||[]).find(i=>i.symbol?.toUpperCase()===sym):null);
  const wq=inst?watchPrice(inst.id||inst.symbol):null;
  const sPrice=terminalMode==='sample'?sampleState?.quotes?.[sym]?.price??sampleState?.quotes?.[sym]?.last:null;
  const sChg=terminalMode==='sample'?sampleState?.quotes?.[sym]?.changePercent:null;
  const p=wq?.price!=null?Number(wq.price):selectedInstrument?.symbol?.toUpperCase()===sym&&marketData?.quote?.price!=null?Number(marketData.quote.price):sPrice!=null?Number(sPrice):null;
  const c=wq?.changePercent!=null?Number(wq.changePercent):selectedInstrument?.symbol?.toUpperCase()===sym&&marketData?.quote?.changePercent!=null?Number(marketData.quote.changePercent):sChg!=null?Number(sChg):null;
  return {kind:'stock',key:inst?.id||sym,symbol:sym,instrumentId:inst?.id||'',price:p,chg:c};
}
function calcRiskStats(w){
  const acct=Math.max(0,Number(w.account)||0),riskPct=Math.max(0,Math.min(50,Number(w.riskPct)||0));
  const entry=Math.max(0,Number(w.entry)||0),stop=Math.max(0,Number(w.stop)||0);
  const riskUsd=acct*(riskPct/100);
  const perUnit=Math.abs(entry-stop);
  const units=perUnit>0?riskUsd/perUnit:0;
  const notional=units*entry;
  const dir=entry>=stop?1:-1;
  const t2=perUnit>0?entry+dir*perUnit*2:0;
  const t3=perUnit>0?entry+dir*perUnit*3:0;
  return {riskUsd,units,notional,t2,t3,valid:entry>0&&perUnit>0&&acct>0};
}
function marketClockNow(tz){
  try{return new Intl.DateTimeFormat(locale==='nb'?'nb-NO':'en-GB',{timeZone:tz,hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());}catch{return '—';}
}
function customWidgetBody(w){
  if(w.type==='ticker_board'){
    const syms=String(w.symbols||'NVDA, BTC-USD, ETH-USD').split(/[,\s]+/).map(s=>s.trim().toUpperCase()).filter(Boolean).slice(0,10);
    const rows=syms.map(s=>{
      const q=lookupCustomQuote(s);
      const pTxt=q?.price!=null?(q.kind==='crypto'?'$'+cryptoPriceText(q.price):decimal(q.price.toFixed(2))):'—';
      const cTxt=q?.chg!=null?`${q.chg>0?'+':''}${terminalPercent(q.chg)}%`:'—';
      const tone=q?.chg>0?'positive':q?.chg<0?'negative':'muted';
      const action=q?.kind==='crypto'?`data-product="crypto-select" data-pair="${esc(q.pair)}"`:q?.instrumentId?`data-product="market-select" data-instrument="${esc(q.instrumentId)}"`:`data-product="terminal-search"`;
      return `<button type="button" class="pt-cw-ticker-row" ${action}><span class="pt-cw-t-id">${q?.kind==='crypto'?terminalCryptoGlyph(q.pair):terminalInstrumentGlyph(q?.symbol||s)}<strong>${esc(q?.symbol||s)}</strong><small>${q?.kind==='crypto'?'Crypto':'Stock'}</small></span><span class="pt-cw-t-val number"><b>${pTxt}</b><em class="${tone}">${cTxt}</em></span></button>`;
    }).join('');
    return `<div class="pt-cw-ticker-list">${rows||`<p class="p-meta">${L('Add symbols in widget settings.','Legg til symboler i innstillinger.')}</p>`}</div>`;
  }
  if(w.type==='quick_trade'){
    const q=lookupCustomQuote(w.symbol||'BTC-USD');
    const pair=q?.kind==='crypto'?q.pair:'BTC-USD';
    const amts=String(w.amounts||'100,250,1000,2500').split(/[,\s]+/).map(n=>Number(n)).filter(n=>Number.isFinite(n)&&n>0).slice(0,4);
    const list=amts.length?amts:[100,250,1000,2500];
    const pTxt=q?.price!=null?(q.kind==='crypto'?'$'+cryptoPriceText(q.price):decimal(q.price.toFixed(2))):'—';
    const tone=q?.chg>0?'positive':q?.chg<0?'negative':'muted';
    const disabled=terminalMode==='sample'||!pro()?'disabled':'';
    return `<div class="pt-cw-trade">
      <div class="pt-cw-trade-top"><span class="pt-cw-t-id">${q?.kind==='crypto'?terminalCryptoGlyph(pair):terminalInstrumentGlyph(q?.symbol||'NVDA')}<strong>${esc(q?.symbol||w.symbol||'BTC')}</strong></span><span class="pt-cw-trade-price number"><b>${pTxt}</b>${q?.chg!=null?`<em class="${tone}">${q.chg>0?'+':''}${terminalPercent(q.chg)}%</em>`:''}</span></div>
      <div class="pt-cw-amt-grid">${list.map(a=>`<button type="button" class="pt-qb-btn" data-product="holding-quick-buy" data-pair="${esc(pair)}" data-amount="${a}" ${disabled}>+$${a.toLocaleString('en-US')}</button>`).join('')}</div>
      <div class="pt-cw-trade-foot"><small class="muted">${terminalMode==='sample'?L('Sign in with Terminal Pro for instant paper execution','Logg inn med Terminal Pro for direkte papirhandel'):L('1-click spot paper buy on live NBBO','1-klikks papirkjøp på direkte kurs')}</small>${terminalButton(L('Open Desk','Åpne desk'),'crypto-select','arrow-up-right','',`data-pair="${esc(pair)}"`)}</div>
    </div>`;
  }
  if(w.type==='price_targets'){
    const q=lookupCustomQuote(w.symbol||'BTC-USD');
    const live=q?.price,target=Number(w.targetPrice)||0,stop=Number(w.stopPrice)||0;
    const span=target>stop?target-stop:0;
    const pct=live!=null&&span>0?Math.max(0,Math.min(100,((live-stop)/span)*100)):50;
    const toTarget=live>0&&target>0?((target-live)/live)*100:null;
    const toStop=live>0&&stop>0?((live-stop)/live)*100:null;
    const fmt=v=>v>0?(q?.kind==='crypto'?'$'+cryptoPriceText(v):'$'+decimal(v.toFixed(2))):'—';
    return `<div class="pt-cw-target">
      <div class="pt-cw-trade-top"><span class="pt-cw-t-id">${q?.kind==='crypto'?terminalCryptoGlyph(q.pair):terminalInstrumentGlyph(q?.symbol||'NVDA')}<strong>${esc(q?.symbol||w.symbol||'BTC')}</strong></span><strong class="number">${live!=null?fmt(live):'—'}</strong></div>
      <svg class="pt-cw-gauge" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect class="pt-cw-gauge-bg" x="0" y="0" width="100" height="8" rx="4"/><rect class="pt-cw-gauge-fill" x="0" y="0" width="${pct.toFixed(1)}" height="8" rx="4"/></svg>
      <div class="pt-cw-target-row">
        <div><small>${L('Stop level','Stoppnivå')}</small><strong class="number negative">${fmt(stop)}</strong><em>${toStop!=null?`${toStop>=0?'+':''}${terminalPercent(toStop)}% ${L('buffer','margin')}`:'—'}</em></div>
        <div class="right"><small>${L('Target level','Kursmål')}</small><strong class="number positive">${fmt(target)}</strong><em>${toTarget!=null?`${toTarget>=0?'+':''}${terminalPercent(toTarget)}% ${L('away','igjen')}`:'—'}</em></div>
      </div>
    </div>`;
  }
  if(w.type==='risk_calc'){
    const s=calcRiskStats(w);
    return `<div class="pt-cw-calc" data-rc-wrap="${esc(w.id)}">
      <div class="pt-cw-calc-inputs">
        <label><span>${L('Account ($)','Konto ($)')}</span><input type="number" step="any" data-rc-id="${esc(w.id)}" data-rc-field="account" value="${esc(String(w.account??25000))}"></label>
        <label><span>${L('Risk (%)','Risiko (%)')}</span><input type="number" step="0.1" data-rc-id="${esc(w.id)}" data-rc-field="riskPct" value="${esc(String(w.riskPct??1))}"></label>
        <label><span>${L('Entry ($)','Inngang ($)')}</span><input type="number" step="any" data-rc-id="${esc(w.id)}" data-rc-field="entry" value="${esc(String(w.entry??150))}"></label>
        <label><span>${L('Stop ($)','Stopp ($)')}</span><input type="number" step="any" data-rc-id="${esc(w.id)}" data-rc-field="stop" value="${esc(String(w.stop??142))}"></label>
      </div>
      <div class="pt-cw-calc-out" data-rc-out="${esc(w.id)}">
        <div><small>${L('Size to buy','Antall å kjøpe')}</small><strong class="number">${s.valid?decimal(s.units<10?s.units.toFixed(4):s.units.toFixed(2)):'—'}</strong></div>
        <div><small>${L('Position ($)','Posisjon ($)')}</small><strong class="number">${s.valid?money(s.notional.toFixed(0),'USD'):'—'}</strong></div>
        <div><small>${L('Max risk','Maks tap')}</small><strong class="number negative">${s.valid?money(s.riskUsd.toFixed(0),'USD'):'—'}</strong></div>
        <div><small>2R / 3R</small><strong class="number positive">${s.valid?`$${decimal(s.t2.toFixed(2))} / $${decimal(s.t3.toFixed(2))}`:'—'}</strong></div>
      </div>
    </div>`;
  }
  if(w.type==='market_clock'){
    const zones=[['Oslo','Europe/Oslo','CET'],['New York','America/New_York','NYSE'],['London','Europe/London','LSE'],['Tokyo','Asia/Tokyo','TSE']];
    const nyNow=new Date();
    const nyDay=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short'}).format(nyNow);
    const nyHr=Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',hour12:false}).format(nyNow));
    const nyMin=Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',minute:'2-digit'}).format(nyNow));
    const nyOpen=!['Sat','Sun'].includes(nyDay)&&(nyHr>9||(nyHr===9&&nyMin>=30))&&nyHr<16;
    return `<div class="pt-cw-clocks">
      <div class="pt-cw-clock-badges"><span class="badge ${nyOpen?'positive':''}">${L('US Stocks','USA-børs')}: ${nyOpen?L('Open','Åpen'):L('Closed','Stengt')}</span><span class="badge positive">${L('Crypto','Krypto')}: 24/7 ${L('Live','Direkte')}</span></div>
      <div class="pt-cw-clock-grid">${zones.map(([city,tz,code])=>`<div class="pt-cw-clock-cell"><span>${city} <small>${code}</small></span><strong class="number">${marketClockNow(tz)}</strong></div>`).join('')}</div>
    </div>`;
  }
  const lines=String(w.items||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean).slice(0,8);
  const checks=w.checks&&typeof w.checks==='object'?w.checks:{};
  return `<div class="pt-cw-notes">
    ${lines.length?`<ul class="pt-cw-checklist">${lines.map((line,i)=>{const done=Boolean(checks[i]);return `<li><button type="button" class="pt-cw-check${done?' is-done':''}" data-product="custom-note-toggle" data-cw-id="${esc(w.id)}" data-idx="${i}" aria-pressed="${done}"><i class="pt-cw-box" aria-hidden="true">${done?'✓':''}</i><span>${esc(line)}</span></button></li>`;}).join('')}</ul>`:''}
    <textarea class="pt-cw-textarea" data-cw-note="${esc(w.id)}" rows="2" placeholder="${L('Quick desk notes (saved locally)…','Hurtignotater (lagres lokalt)…')}">${esc(w.note||'')}</textarea>
  </div>`;
}
function customWidgetCard(w,idx,total){
  const size=w.size==='full'?'full':w.size==='2'?'2':'1';
  const sizeLabel=size==='full'?L('Full','Full'):size==='2'?L('Wide','Bred'):L('Std','Std');
  return `<section class="panel pt-custom-widget" data-cw-id="${esc(w.id)}" data-cw-size="${size}">
    <div class="panel-heading">
      <h2>${esc(w.title||L('Custom widget','Egen modul'))}</h2>
      <div class="pt-cw-controls">
        ${idx>0?`<button type="button" class="pt-cw-btn" data-product="custom-widget-move" data-cw-id="${esc(w.id)}" data-dir="-1" title="${L('Move left','Flytt venstre')}" aria-label="${L('Move left','Flytt venstre')}">←</button>`:''}
        ${idx<total-1?`<button type="button" class="pt-cw-btn" data-product="custom-widget-move" data-cw-id="${esc(w.id)}" data-dir="1" title="${L('Move right','Flytt høyre')}" aria-label="${L('Move right','Flytt høyre')}">→</button>`:''}
        <button type="button" class="pt-cw-btn pt-cw-size-btn" data-product="custom-widget-resize" data-cw-id="${esc(w.id)}" title="${L('Cycle width: Standard / Wide / Full','Bytt bredde: Standard / Bred / Full')}">${sizeLabel}</button>
        <button type="button" class="pt-cw-btn" data-product="custom-widget-edit" data-cw-id="${esc(w.id)}" title="${L('Edit widget','Rediger modul')}">${L('Edit','Rediger')}</button>
        <button type="button" class="pt-cw-btn pt-cw-del" data-product="custom-widget-remove" data-cw-id="${esc(w.id)}" aria-label="${L('Remove widget','Fjern modul')}">×</button>
      </div>
    </div>
    <div class="pt-cw-body">${customWidgetBody(w)}</div>
  </section>`;
}
function customWidgetsSection(){
  const dock=terminalAppearance.overviewDock||'desk';
  if(!customWidgets.length&&dock!=='custom')return '';
  const gallery=`<div class="pt-custom-gallery panel"><div class="pt-cg-head"><div><h3>${L('Customize your own widgets','Tilpass dine egne moduler')}</h3><p class="p-meta">${L('Click any widget below to customize and pin it to your workspace.','Klikk en modul under for å tilpasse og feste den til skrivebordet.')}</p></div>${terminalButton(L('Widgets Studio','Modulstudio'),'open-options-widgets','stack-2','pt-dock-customize','aria-haspopup="dialog"')}</div><div class="pt-cwb-types pt-cg-grid">${CUSTOM_WIDGET_TYPES.map(t=>`<button type="button" class="pt-cwb-type" data-product="cwb-pick-type" data-type="${t.id}">${terminalIcon(t.icon)}<span><strong>${L(t.nameEn,t.nameNb)}</strong><small>${L(t.descEn,t.descNb)}</small></span></button>`).join('')}</div></div>`;
  if(!customWidgets.length)return `<div class="pt-custom-grid pt-custom-gallery-wrap">${gallery}</div>`;
  return `<div class="pt-custom-grid">${customWidgets.map((w,i)=>customWidgetCard(w,i,customWidgets.length)).join('')}${dock==='custom'?`<div class="pt-cw-add-more" data-cw-size="full">${gallery}</div>`:''}</div>`;
}
function customWidgetBuilderMarkup(editId=null,chosenType=null){
  const editing=editId?customWidgets.find(w=>w.id===editId):null;
  const type=chosenType||editing?.type||'ticker_board';
  const defs=editing||{...customWidgetDefaults(type),type};
  let fields='';
  if(type==='ticker_board'){
    fields=`<label class="pt-cwb-field"><span>${L('Symbols (comma separated — stocks & crypto)','Symboler (kommaseparert — aksjer og krypto)')}</span><input name="symbols" type="text" value="${esc(defs.symbols||'NVDA, AAPL, BTC-USD, ETH-USD, SOL-USD')}" placeholder="NVDA, AAPL, BTC-USD, SOL-USD" required></label>`;
  }else if(type==='quick_trade'){
    fields=`<div class="pt-cwb-row"><label class="pt-cwb-field"><span>${L('Crypto pair','Kryptopar')}</span><select name="symbol">${CRYPTO_CATALOG.map(c=>`<option value="${esc(c.pair)}" ${(defs.symbol||'BTC-USD')===c.pair?'selected':''}>${esc(c.pair)} · ${esc(c.name)}</option>`).join('')}</select></label><label class="pt-cwb-field"><span>${L('Quick Buy USD buttons','Hurtigkjøp USD-knapper')}</span><input name="amounts" type="text" value="${esc(defs.amounts||'100, 250, 1000, 2500')}" placeholder="100, 250, 1000, 2500"></label></div>`;
  }else if(type==='price_targets'){
    fields=`<div class="pt-cwb-row3"><label class="pt-cwb-field"><span>${L('Symbol or pair','Symbol eller par')}</span><input name="symbol" type="text" value="${esc(defs.symbol||'BTC-USD')}" placeholder="BTC-USD or NVDA" required></label><label class="pt-cwb-field"><span>${L('Target price ($)','Kursmål ($)')}</span><input name="targetPrice" type="number" step="any" value="${esc(String(defs.targetPrice||'105000'))}" required></label><label class="pt-cwb-field"><span>${L('Stop / Alert ($)','Stopp / Varsel ($)')}</span><input name="stopPrice" type="number" step="any" value="${esc(String(defs.stopPrice||'82000'))}" required></label></div>`;
  }else if(type==='risk_calc'){
    fields=`<div class="pt-cwb-row"><label class="pt-cwb-field"><span>${L('Default Account ($)','Standardkonto ($)')}</span><input name="account" type="number" step="any" value="${esc(String(defs.account||'25000'))}"></label><label class="pt-cwb-field"><span>${L('Default Risk (%)','Standardrisiko (%)')}</span><input name="riskPct" type="number" step="0.1" value="${esc(String(defs.riskPct||'1'))}"></label></div>`;
  }else if(type==='desk_notes'){
    fields=`<label class="pt-cwb-field"><span>${L('Checklist items (one per line)','Sjekklistepunkter (ett per linje)')}</span><textarea name="items" rows="4">${esc(defs.items||customWidgetDefaults('desk_notes').items)}</textarea></label>`;
  }else{
    fields=`<p class="p-meta">${L('Displays live Oslo, New York, London & Tokyo clocks plus US market open/closed and 24/7 Crypto status.','Viser direkte klokker for Oslo, New York, London og Tokyo samt børsstatus.')}</p>`;
  }
  return `<div class="pt-cwb-modal">
    <div class="pt-cwb-types">${CUSTOM_WIDGET_TYPES.map(t=>`<button type="button" class="pt-cwb-type${type===t.id?' is-active':''}" data-product="cwb-pick-type" data-type="${t.id}" data-edit-id="${esc(editId||'')}" aria-pressed="${type===t.id}">${terminalIcon(t.icon)}<span><strong>${L(t.nameEn,t.nameNb)}</strong><small>${L(t.descEn,t.descNb)}</small></span></button>`).join('')}</div>
    <form id="custom-widget-form" class="pt-cwb-form" data-type="${esc(type)}" data-edit-id="${esc(editId||'')}">
      <div class="pt-cwb-row">
        <label class="pt-cwb-field"><span>${L('Widget title','Modultittel')}</span><input name="title" type="text" value="${esc(defs.title||L(CUSTOM_WIDGET_TYPES.find(x=>x.id===type)?.nameEn||'Custom','Egen'))}" required maxlength="48"></label>
        <label class="pt-cwb-field"><span>${L('Card width','Kortbredde')}</span><select name="size"><option value="1" ${(defs.size||'1')==='1'?'selected':''}>${L('Standard (1/3 width)','Standard (1/3 bredde)')}</option><option value="2" ${defs.size==='2'?'selected':''}>${L('Wide (2/3 width)','Bred (2/3 bredde)')}</option><option value="full" ${defs.size==='full'?'selected':''}>${L('Full width','Full bredde')}</option></select></label>
      </div>
      ${fields}
      <footer class="pt-options-foot">
        <button type="button" class="pt-opt-reset" data-product="close-dialog">${L('Cancel','Avbryt')}</button>
        <button type="submit" class="primary pt-opt-done">${editing?L('Save Widget','Lagre modul'):L('Add to Overview','Legg til på oversikt')}</button>
      </footer>
    </form>
  </div>`;
}
function openCustomWidgetBuilder(editId=null,chosenType=null){
  showDialog(editId?L('Edit Custom Widget','Rediger egen modul'):L('Add Custom Widget','Legg til egen modul'),customWidgetBuilderMarkup(editId,chosenType));
  const form=el('#custom-widget-form',dialog);
  if(!form)return;
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const fd=new FormData(form);
    const type=form.dataset.type||'ticker_board';
    const existingId=form.dataset.editId||'';
    const base=existingId?(customWidgets.find(w=>w.id===existingId)||{}):customWidgetDefaults(type);
    const next={
      ...base,
      id:existingId||`cw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,6)}`,
      type,
      title:String(fd.get('title')||base.title||'Widget').trim().slice(0,48),
      size:['1','2','full'].includes(String(fd.get('size')))?String(fd.get('size')):'1',
    };
    if(type==='ticker_board')next.symbols=String(fd.get('symbols')||base.symbols||'').trim();
    if(type==='quick_trade'){next.symbol=String(fd.get('symbol')||'BTC-USD').trim();next.amounts=String(fd.get('amounts')||'100,250,1000,2500').trim();}
    if(type==='price_targets'){next.symbol=String(fd.get('symbol')||'BTC-USD').trim().toUpperCase();next.targetPrice=String(fd.get('targetPrice')||'105000');next.stopPrice=String(fd.get('stopPrice')||'82000');}
    if(type==='risk_calc'){next.account=String(fd.get('account')||'25000');next.riskPct=String(fd.get('riskPct')||'1');}
    if(type==='desk_notes')next.items=String(fd.get('items')||'');
    if(existingId)customWidgets=customWidgets.map(w=>w.id===existingId?next:w);
    else customWidgets=[...customWidgets,next].slice(0,12);
    saveCustomWidgets();
    closeDialog();
    refreshCustomWidgetsArea();
    notify(existingId?L('Custom widget updated.','Egen modul oppdatert.'):L('Custom widget added to Overview.','Egen modul lagt til på oversikten.'));
  });
}
function refreshCustomWidgetsArea(){
  const frame=el('.pt-overview-frame',root);
  if(!frame)return;
  const old=el('.pt-custom-grid',frame);
  const html=customWidgetsSection();
  if(html){
    const next=parseHtmlNode(html);
    if(old)old.replaceWith(next);else frame.append(next);
  }else if(old)old.remove();
  const countBadge=el('[data-dock="custom"] .pt-dock-count',frame);
  if(countBadge)countBadge.textContent=String(customWidgets.length);
}
function onboardingModalMarkup(selectedId=onboardingSelected){
  const sel=STARTER_LAYOUTS.some(x=>x.id===selectedId)?selectedId:'focused';
  return `<div class="pt-onboard-modal">
    <p class="pt-onb-intro">${L('Pick a starting workspace tailored to how you trade — or build your own from scratch. You can resize, drag, and add custom widgets anytime.','Velg et startoppsett tilpasset hvordan du handler — eller bygg ditt eget fra bunnen. Du kan endre størrelse, dra og legge til egne moduler når som helst.')}</p>
    <div class="pt-onb-grid">${STARTER_LAYOUTS.map(item=>`<button type="button" class="pt-onb-card${sel===item.id?' is-active':''}" data-product="onboarding-pick" data-layout="${item.id}" aria-pressed="${sel===item.id}">
      <div class="pt-onb-wire pt-onb-wire-${item.id}" aria-hidden="true">
        ${item.id==='focused'?'<i class="w-top"></i><i class="w-chart"></i><i class="w-rail"></i><i class="w-b1"></i><i class="w-b2"></i>':
          item.id==='crypto_bot'?'<i class="w-top"></i><i class="w-chart"></i><i class="w-rail"></i><i class="w-wide"></i>':
          item.id==='analyst'?'<i class="w-side"></i><i class="w-left"></i><i class="w-chart"></i><i class="w-right"></i><i class="w-b1"></i><i class="w-b2"></i><i class="w-b3"></i>':
          '<i class="w-top"></i><i class="w-c1"></i><i class="w-c2"></i><i class="w-plus">+</i>'}
      </div>
      <div class="pt-onb-head"><strong>${L(item.nameEn,item.nameNb)}</strong><span class="pt-onb-badge${item.id==='focused'?' is-rec':''}">${L(item.badgeEn,item.badgeNb)}</span></div>
      <p>${L(item.descEn,item.descNb)}</p>
      <div class="pt-onb-tags">${item.tags.map(t=>`<span>${esc(t)}</span>`).join('')}</div>
    </button>`).join('')}</div>
    <footer class="pt-options-foot">
      <button type="button" class="pt-opt-reset" data-product="onboarding-skip">${L('Skip for now','Hopp over nå')}</button>
      <button type="button" class="primary pt-opt-done" data-product="onboarding-apply" data-layout="${sel}">${sel==='custom'?L('Start Customizing','Start tilpasning'):L('Apply Layout','Bruk oppsett')}</button>
    </footer>
  </div>`;
}
function openOnboardingDialog(){
  showDialog(L('Choose Your Terminal Pro Layout','Velg ditt Terminal Pro-oppsett'),onboardingModalMarkup(onboardingSelected));
}
function applyStarterLayout(id){
  markOnboardingDone();
  if(id==='focused'){
    terminalAppearance={...terminalAppearance,nav:'top',surface:'cards',density:'comfortable',overviewDock:'desk',railSize:'md',chartH:'normal'};
    arrangeMode=false;
    saveTerminalPrefs();applyTerminalAppearance();closeDialog();renderTerminal();
    if(!selectedInstrument&&watchlist.length&&terminalMode==='provider'&&pro())void selectMarket(watchlist[0]);
    else prewarmWatchlistCharts(resolution,sessionVersion);
    notify(L('Focused Trader layout ready.','Fokusert trader-oppsett aktivert.'));
  }else if(id==='crypto_bot'){
    terminalAppearance={...terminalAppearance,nav:'top',surface:'cards',density:'comfortable',overviewDock:'crypto',railSize:'md',chartH:'normal'};
    watchlistTab='crypto';arrangeMode=false;
    if(!customWidgets.some(w=>w.type==='ticker_board')){
      customWidgets=[{id:`cw_starter_${Date.now().toString(36)}`,type:'ticker_board',title:L('Live Crypto Leaders','Direkte kryptovinnere'),symbols:'BTC-USD, ETH-USD, SOL-USD, XRP-USD, SUI-USD',size:'full'},...customWidgets].slice(0,12);
      saveCustomWidgets();
    }
    saveTerminalPrefs();applyTerminalAppearance();closeDialog();renderTerminal();
    notify(L('Crypto & Auto Bot layout ready.','Krypto- og bot-oppsett aktivert.'));
  }else if(id==='analyst'){
    terminalAppearance={...terminalAppearance,nav:'side',surface:'cards',density:'comfortable',overviewDock:'all',railSize:'md',chartH:'normal'};
    arrangeMode=false;
    saveTerminalPrefs();applyTerminalAppearance();closeDialog();renderTerminal();
    if(!selectedInstrument&&watchlist.length&&terminalMode==='provider'&&pro())void selectMarket(watchlist[0]);
    else prewarmWatchlistCharts(resolution,sessionVersion);
    notify(L('Full Analyst Desk layout ready.','Fullt analyseskrivebord aktivert.'));
  }else{
    terminalAppearance={...terminalAppearance,nav:'top',surface:'cards',overviewDock:'desk'};
    arrangeMode=true;
    saveTerminalPrefs();applyTerminalAppearance();closeDialog();renderTerminal();
    openCustomWidgetBuilder();
  }
}
function maybePromptOnboarding(){
  if(typeof window==='undefined'||!isTerminal()||surface!=='workspace'||terminalMode!=='provider'||!user()||!pro()||dialog?.open)return;
  if(hasCompletedOnboarding())return;
  openOnboardingDialog();
}
function overviewArrangeToolbar(){
  if(!arrangeMode)return '';
  const a=terminalAppearance;
  return `<div class="pt-arrange-bar panel" role="region" aria-label="${L('Arrange and resize workspace','Omorganiser og endre størrelse')}">
    <div class="pt-arrange-left">
      <span class="badge positive">${L('Arrange Mode','Redigeringsmodus')}</span>
      <span class="muted tiny">${L('Drag any panel header to swap · Drag borders or use size buttons to resize','Dra paneloverskrifter for å bytte plass · Dra kanter eller bruk størrelsesknapper')}</span>
    </div>
    <div class="pt-arrange-controls">
      <div class="pt-arrange-grp"><span>${L('Chart Height','Grafhøyde')}</span><div role="group">${[['compact','S'],['normal','M'],['tall','L'],['cinema','XL']].map(([v,lbl])=>`<button type="button" class="${a.chartH===v?'is-active':''}" data-product="set-chart-h" data-h="${v}">${lbl}</button>`).join('')}</div></div>
      <div class="pt-arrange-grp"><span>${L('Watchlist','Liste')}</span><div role="group">${[['xs','XS'],['sm','S'],['md','M'],['lg','L'],['xl','XL']].map(([v,lbl])=>`<button type="button" class="${a.railSize===v?'is-active':''}" data-product="set-rail-size" data-size="${v}">${lbl}</button>`).join('')}</div></div>
      ${terminalButton(L('Custom Widget','Egen modul'),'open-custom-widget-builder','plus','primary')}
      ${terminalButton(L('Layouts','Oppsett'),'open-onboarding','stack-2')}
      ${terminalButton(L('Done','Ferdig'),'toggle-arrange-mode','check')}
    </div>
  </div>`;
}
function applyOverviewInteractiveEnhancements(){
  const frame=el('.pt-overview-frame',root);
  if(!frame)return;
  const grid=el('.main-grid',frame);
  if(grid&&!el('.pt-splitter-v',grid)&&el('.chart-panel',grid)&&el('.left-column [data-desk-widget="watchlist"]',grid)){
    grid.append(parseHtmlNode(`<div class="pt-splitter-v" role="separator" aria-orientation="vertical" aria-label="${L('Drag to resize Watchlist width','Dra for å endre bredde på overvåkningslisten')}" title="${L('Drag to resize Watchlist width','Dra for å endre bredde på overvåkningslisten')}"><i></i></div>`));
  }
  const spans=terminalAppearance.widgetSpans||{};
  for(const panel of frame.querySelectorAll('.bottom-grid > [data-desk-widget]')){
    const id=panel.dataset.deskWidget;
    const span=spans[id];
    if(span==='full'||span==='2')panel.setAttribute('data-w-span',span);else panel.removeAttribute('data-w-span');
    const head=panel.querySelector(':scope > .panel-heading');
    if(head&&!head.querySelector('.pt-w-inline-tools')){
      const tools=parseHtmlNode(`<div class="pt-w-inline-tools"><button type="button" class="pt-cw-btn" data-product="widget-move-step" data-widget="${esc(id)}" data-dir="-1" title="${L('Move left','Flytt venstre')}">←</button><button type="button" class="pt-cw-btn" data-product="widget-move-step" data-widget="${esc(id)}" data-dir="1" title="${L('Move right','Flytt høyre')}">→</button><button type="button" class="pt-cw-btn pt-cw-size-btn" data-product="widget-cycle-span" data-widget="${esc(id)}" title="${L('Resize width','Endre bredde')}">${span==='full'?'Full':span==='2'?'Wide':'Std'}</button></div>`);
      head.append(tools);
    }
  }
}
function bindInteractiveResizers(){
  if(!root||root.__ptResizersBound)return;
  root.__ptResizersBound=true;
  let activeDrag=null;
  root.addEventListener('pointerdown',event=>{
    const handle=event.target.closest('.pt-splitter-v, .pt-splitter-h');
    if(!handle||event.button!==0)return;
    const frame=el('.pt-overview-frame',root),grid=el('.main-grid',frame);
    if(!frame||!grid)return;
    event.preventDefault();
    activeDrag={kind:handle.classList.contains('pt-splitter-v')?'v':'h',startX:event.clientX,startY:event.clientY,rect:grid.getBoundingClientRect(),pointer:event.pointerId};
    handle.setPointerCapture?.(event.pointerId);
    document.body.classList.add('pt-resizing');
  });
  window.addEventListener('pointermove',event=>{
    if(!activeDrag||event.pointerId!==activeDrag.pointer)return;
    const frame=el('.pt-overview-frame',root);
    if(!frame)return;
    if(activeDrag.kind==='v'){
      const rightWidth=Math.max(200,Math.min(520,activeDrag.rect.right-event.clientX));
      const next=rightWidth<262?'xs':rightWidth<305?'sm':rightWidth<355?'md':rightWidth<415?'lg':'xl';
      if(terminalAppearance.railSize!==next){
        terminalAppearance={...terminalAppearance,railSize:next};
        frame.dataset.railSize=next;
        requestAnimationFrame(()=>chart?.requestDraw?.());
      }
    }else{
      const nextH=Math.max(360,Math.min(860,event.clientY-activeDrag.rect.top));
      const next=nextH<470?'compact':nextH<600?'normal':nextH<720?'tall':'cinema';
      if(terminalAppearance.chartH!==next){
        terminalAppearance={...terminalAppearance,chartH:next};
        frame.dataset.chartH=next;
        requestAnimationFrame(()=>chart?.requestDraw?.());
      }
    }
  });
  const endDrag=event=>{
    if(!activeDrag||(event?.pointerId!=null&&event.pointerId!==activeDrag.pointer))return;
    activeDrag=null;
    document.body.classList.remove('pt-resizing');
    saveTerminalPrefs();
    requestAnimationFrame(()=>chart?.requestDraw?.());
  };
  window.addEventListener('pointerup',endDrag,true);
  window.addEventListener('pointercancel',endDrag,true);
}
function overviewDockBar(){
  const adv=isAdvancedMode(),dock=terminalAppearance.overviewDock||'desk';
  const heldCount=holdingsSnapshot().all.length;
  const botOn=cryptoBotRunning();
  const tabs=[
    ['desk',L('Holdings & Bot','Beholdning og bot'),heldCount?`<em class="pt-dock-count">${heldCount}</em>`:botOn?`<i class="pt-dock-live" aria-hidden="true"></i>`:'',false],
    ['pulse',L('Pulse','Puls'),`<em class="pt-dock-count">3×</em>`,false],
    ['screener',L('Screener','Skjerm'),'',true],
    ['crypto',L('Crypto','Krypto'),`<em class="pt-dock-count">${cryptoQuotes.length||CRYPTO_CATALOG.length}</em>`,false],
    ['intel',L('News','Nyheter'),'',false],
    ['risk',L('Risk','Risiko'),'',true],
    ['history',L('History','Historikk'),'',false],
    ['custom',L('Custom','Egne'),`<em class="pt-dock-count">${customWidgets.length}</em>`,true],
    ['all',L('Full Desk','Fullt'),'',true],
  ];
  return `<div class="pt-dock-bar" role="tablist" aria-label="${L('Lower workspace panels','Nedre paneler')}"><div class="pt-dock-tabs">${tabs.map(([id,label,meta,advOnly])=>`<button type="button" role="tab" class="pt-dock-tab${dock===id?' is-active':''}${advOnly?' pt-adv-only':''}" data-product="overview-dock" data-dock="${id}" aria-selected="${dock===id}"><span>${label}</span>${meta}</button>`).join('')}</div>${adv?`<div class="pt-dock-right">${terminalButton(`<span>${overviewDockCollapsed?L('Show Dock','Vis dokk'):L('Focus','Fokus')}</span>`,'toggle-dock-collapse','arrows-maximize',`pt-dock-customize${overviewDockCollapsed?' is-active':''}`,`aria-pressed="${overviewDockCollapsed}" title="${L('Toggle Focus mode (Z)','Veksle fokusmodus (Z)')}"`)}${terminalButton(`<span>${L('Widget','Modul')}</span>`,'open-custom-widget-builder','plus','pt-dock-customize','aria-haspopup="dialog"')}${terminalButton(`<span>${arrangeMode?L('Done','Ferdig'):L('Arrange','Endre')}</span>`,'toggle-arrange-mode','arrows-maximize',`pt-dock-customize${arrangeMode?' is-active':''}`)}</div>`:''}</div>`;
}
function overviewDockIntelDrawer(){
  return `<div class="pt-dock-intel">${terminalNewsPanel()}${terminalCalendarPanel()}${terminalTrendPanel()}</div>`;
}
function gatherScreenerDataset(){
  const sample=terminalMode==='sample',raw=[];
  if(sample){
    for(const item of (sampleState?.catalog||[])){
      const m=sampleState?.markets?.[item.symbol];
      const q=m?.quote;
      raw.push({
        id:item.symbol,symbol:item.symbol,name:shortCompanyName(item.name,item.symbol),kind:'stock',
        price:q?.priceMinor!=null?q.priceMinor/100:null,changePct:q?.changePercent??null,
        bars:m?.bars5m||m?.bars||[],priceScale:100,action:'market-select',attrName:'data-instrument',attrVal:item.symbol,
        priorityWeight:item.symbol==='NVDA'?1.8:item.symbol==='AAPL'?1.4:item.symbol==='MSFT'?1.3:0.6,
      });
    }
  }else{
    for(const item of (watchlist||[])){
      const q=item.id===selectedInstrument?.id?(marketData?.quote||watchPrice(item.id)):watchPrice(item.id);
      const cached=item.id===selectedInstrument?.id?marketData?.bars:(marketReadCache.get(marketReadKey(item.id,resolution))?.data?.bars||null);
      raw.push({
        id:item.id,symbol:item.symbol,name:shortCompanyName(item.name,item.symbol),kind:'stock',
        price:q?.price!=null?Number(q.price):null,changePct:q?.changePercent!=null?Number(q.changePercent):null,
        bars:cached||[],priceScale:1,action:'market-select',attrName:'data-instrument',attrVal:item.id,
        priorityWeight:item.symbol==='NVDA'?1.6:item.symbol==='AAPL'||item.symbol==='MSFT'?1.2:0.5,
      });
    }
    for(const item of CRYPTO_CATALOG.slice(0,12)){
      const q=cryptoQuoteFor(item.pair);
      const cached=cryptoChartCache.get(`${item.pair}|${cryptoResolution}`)?.data?.bars||cryptoChartCache.get(`${item.pair}|5m`)?.data?.bars||null;
      raw.push({
        id:item.pair,symbol:item.symbol,pair:item.pair,name:item.name,kind:'crypto',
        price:q?.price!=null?Number(q.price):null,changePct:q?.change24hPct!=null?Number(q.change24hPct):null,
        spreadBps:q?.spreadBps!=null?Number(q.spreadBps):null,
        bars:cached||[],priceScale:1,action:terminalView==='overview'?'overview-crypto-select':'crypto-select',attrName:'data-pair',attrVal:item.pair,
        priorityWeight:item.symbol==='BTC'?2.0:item.symbol==='ETH'?1.5:item.symbol==='SOL'?1.1:0.3,
      });
    }
  }
  return buildScreenerRows(raw);
}
function marketPulsePanel(standalone=false){
  const sample=terminalMode==='sample',preset=currentPreset();
  const rawAll=gatherScreenerDataset();
  const scoped=rawAll.filter(r=>pulseScope==='all'||r.kind===pulseScope);
  const lanes=buildMarketPulseLanes(scoped);
  const heldMap=new Map(holdingsSnapshot().all.map(h=>[String(h.symbol||'').toUpperCase(),h]));
  const cols=[
    {id:'breakouts',title:L('Momentum & Breakouts','Momentum og utbrudd'),dot:'is-up',rows:lanes.breakouts},
    {id:'flow',title:L('Active Flow & Movers','Aktiv flyt og bevegelse'),dot:'is-neutral',rows:lanes.flow},
    {id:'dips',title:L('Pullbacks & Dip Setups','Tilbakefall og bunnoppsett'),dot:'is-down',rows:lanes.dips},
  ];
  const qbAmounts=preset.buy.slice(0,3);
  const renderCard=r=>{
    const isCrypto=r.kind==='crypto',held=heldMap.get(String(r.symbol||'').toUpperCase());
    const pxText=r.price!=null?(isCrypto?'$'+cryptoPriceText(r.price):'$'+decimal(r.price.toFixed(2))):'—';
    const chgText=r.changePct!=null?`${r.changePct>0?'+':''}${terminalPercent(r.changePct)}%`:'—';
    const selectAction=isCrypto?(standalone?'crypto-select':'overview-crypto-select'):'market-select';
    const selectAttr=isCrypto?`data-pair="${esc(r.pair||r.id)}"`:`data-instrument="${esc(r.attrVal||r.id)}"`;
    const quickButtons=sample
      ?`<button type="button" class="pt-pulse-qb" data-product="${selectAction}" ${selectAttr}>${L('Open Chart','Åpne graf')}</button>`
      :isCrypto
        ?qbAmounts.map(amt=>`<button type="button" class="pt-pulse-qb is-crypto" data-product="holding-quick-buy" data-pair="${esc(r.pair||r.id)}" data-amount="${amt}"${!(r.price>0)?' disabled':''}>⚡ $${amt>=1000?(amt/1000)+'K':amt}</button>`).join('')
        :`${qbAmounts.slice(0,2).map(amt=>`<button type="button" class="pt-pulse-qb is-stock" data-product="pulse-stage-stock" data-instrument="${esc(r.attrVal||r.id)}" data-amount="${amt}">$${amt>=1000?(amt/1000)+'K':amt}</button>`).join('')}<button type="button" class="pt-pulse-qb" data-product="pulse-stage-stock" data-instrument="${esc(r.attrVal||r.id)}" data-amount="0">${L('Trade →','Handle →')}</button>`;
    return `<article class="pt-pulse-card" data-pulse-id="${esc(r.id)}">
      <div class="pt-pulse-top">
        <button type="button" class="pt-pulse-id" data-product="${selectAction}" ${selectAttr}>
          ${isCrypto?terminalCryptoGlyph(r.symbol):terminalInstrumentGlyph(r.symbol)}
          <span class="pt-pulse-name"><strong>${esc(r.symbol)}</strong><em class="pt-pulse-venue">${isCrypto?'24/7':'US'}</em><small>${esc(r.name)}</small></span>
        </button>
        <div class="pt-pulse-quote number">
          <strong>${pxText}</strong>
          <span class="${r.tone}">${chgText}</span>
        </div>
      </div>
      <div class="pt-pulse-mid">
        <div class="pt-pulse-spark">${watchMiniSparkSvg(r.bars,r.changePct,r.symbol)}</div>
        <div class="pt-pulse-flow" title="${L('Recent bar buy vs sell volume ratio','Kjøps- mot salgsvolum i siste stolper')}">
          ${pressureBarSvg(r.buyPct)}
          <span class="number ${r.buyPct>=52?'positive':r.buyPct<=48?'negative':'muted'}">${r.buyPct}% B</span>
        </div>
        <div class="pt-pulse-pills number">
          <span class="pt-pulse-tag is-${r.tone}">${esc(r.setupTag)}</span>
          ${r.rsi!=null?`<span>RSI ${r.rsi.toFixed(0)}</span>`:''}
          ${r.atrPct!=null?`<span>ATR ${r.atrPct.toFixed(1)}%</span>`:''}
          ${r.spreadBps!=null?`<span>${r.spreadBps.toFixed(1)}bp</span>`:''}
        </div>
      </div>
      <div class="pt-pulse-foot">
        <span class="pt-pulse-pos number">${held?`${L('Pos','Pos')}: <b class="${held.pnl>=0?'positive':'negative'}">${held.pnl>=0?'+':''}${money(held.pnl.toFixed(0),'USD')}</b>`:`<span class="muted">${isCrypto?L('Paper 1-click','Papir 1-klikk'):L('Stage to ticket','Last til billett')}</span>`}</span>
        <div class="pt-pulse-acts">${quickButtons}</div>
      </div>
    </article>`;
  };
  return `<section class="panel pt-pulse-board${standalone?' is-standalone':' pt-dock-pulse'}" data-pulse-mobile-col="${esc(pulseMobileCol)}" aria-label="${L('Market Pulse 3-Column Scanner','Market Pulse 3-kolonners skanner')}">
    <div class="pt-pulse-toolbar">
      <div class="pt-pulse-tb-left">
        <h2>${terminalIcon('bolt')}${L('Market Pulse','Markedspuls')}</h2>
        <div class="pt-pulse-scope" role="group" aria-label="${L('Asset scope','Aktivaklasse')}">
          ${[['all',L('All Live','Alle direkte')],['stock',L('US Stocks','US-aksjer')],['crypto',L('Crypto 24/7','Krypto 24/7')]].map(([id,lbl])=>`<button type="button" class="pt-pulse-scope-btn${pulseScope===id?' is-active':''}" data-product="pulse-scope" data-scope="${id}" aria-pressed="${pulseScope===id}">${lbl}</button>`).join('')}
        </div>
      </div>
      <div class="pt-pulse-tb-right">
        <span class="pt-pulse-hint">${L('Hover column to freeze order','Hold over kolonne for å låse rekkefølge')}</span>
        <button type="button" class="pt-link-chip${linkGroup?' is-linked':''}" data-product="cycle-link-group" title="${L('Widget link group','Koblingsgruppe')}">${linkGroup||'□'}</button>
        <div class="pt-preset-tabs" role="group" aria-label="${L('Quick-buy presets','Hurtigkjøp-profiler')}">${Object.keys(TERMINAL_PRESETS).map(id=>`<button type="button" class="pt-p-tab${activePreset===id?' is-active':''}" data-product="terminal-preset" data-preset="${id}" aria-pressed="${activePreset===id}">${id}</button>`).join('')}</div>
      </div>
    </div>
    <div class="pt-pulse-mobile-tabs" role="tablist" aria-label="${L('Pulse lanes','Pulskolonner')}">
      ${cols.map(c=>`<button type="button" role="tab" class="pt-pulse-mtab${pulseMobileCol===c.id?' is-active':''}" data-product="pulse-mobile-col" data-col="${c.id}" aria-selected="${pulseMobileCol===c.id}">${esc(c.title)} <em>${c.rows.length}</em></button>`).join('')}
    </div>
    <div class="pt-pulse-grid">
      ${cols.map(c=>`<div class="pt-pulse-col" data-pulse-col="${c.id}">
        <div class="pt-pulse-col-head">
          <span class="pt-pulse-col-title"><i class="pt-pulse-dot ${c.dot}" aria-hidden="true"></i><strong>${esc(c.title)}</strong><em class="number">${c.rows.length}</em></span>
          <span class="pt-hover-freeze-badge" aria-hidden="true">⏸ ${L('PAUSED','PAUSET')}</span>
        </div>
        <div class="pt-pulse-col-list">${c.rows.length?c.rows.map(renderCard).join(''):`<p class="pt-pulse-empty">${L('Waiting for live quotes in this lane.','Venter på direktekurser i denne kolonnen.')}</p>`}</div>
      </div>`).join('')}
    </div>
  </section>`;
}
function overviewScreenerPanel(standalone=false){
  const allRows=gatherScreenerDataset();
  const filtered=allRows.filter(r=>{
    if(screenerFilter==='stock')return r.kind==='stock';
    if(screenerFilter==='crypto')return r.kind==='crypto';
    if(screenerFilter==='gainers')return (r.changePct??-999)>0.2;
    if(screenerFilter==='oversold')return (r.rsi!=null&&r.rsi<42)||(r.changePct!=null&&r.changePct<-0.8);
    return true;
  });
  const sorted=[...filtered].sort((a,b)=>{
    const c=screenerSort.col;
    const cmp=c==='symbol'?a.symbol.localeCompare(b.symbol)
      :c==='price'?((a.price??-1)-(b.price??-1))
      :c==='rsi'?((a.rsi??-1)-(b.rsi??-1))
      :c==='atr'?((a.atrPct??-1)-(b.atrPct??-1))
      :((a.changePct??-999)-(b.changePct??-999));
    return cmp*screenerSort.dir;
  });
  const hmClass=pct=>{
    if(pct==null)return 'pt-hm-0';
    if(pct>=3)return 'pt-hm-p3';
    if(pct>=1)return 'pt-hm-p2';
    if(pct>0.05)return 'pt-hm-p1';
    if(pct<=-3)return 'pt-hm-n3';
    if(pct<=-1)return 'pt-hm-n2';
    if(pct<-0.05)return 'pt-hm-n1';
    return 'pt-hm-0';
  };
  const wClass=w=>w>=3.2?'pt-hm-w3':w>=2.2?'pt-hm-w2':'pt-hm-w1';
  const filters=[['all',L('All','Alle')],['stock',L('Stocks','Aksjer')],['crypto',L('Crypto 24/7','Krypto 24/7')],['gainers',L('Gainers','Vinnere')],['oversold',L('Pullbacks / Oversold','Tilbakefall')]];
  const sortArrow=c=>screenerSort.col===c?(screenerSort.dir>0?' ↑':' ↓'):'';
  return `<section class="panel pt-screener-panel${standalone?' is-standalone':' pt-dock-screener'}" aria-label="${L('Institutional Market Screener & Heatmap','Institusjonell skjerm og varmekart')}">
    <div class="panel-heading">
      <h2>${terminalIcon('chart-candle')}${L('Institutional Screener & Heatmap','Institusjonell skjerm og varmekart')}</h2>
      <div class="pt-scr-filters" role="group" aria-label="${L('Filter screener','Filtrer skjerm')}">
        ${filters.map(([id,lbl])=>`<button type="button" class="pt-scr-pill${screenerFilter===id?' is-active':''}" data-product="screener-filter" data-filter="${id}">${lbl}</button>`).join('')}
      </div>
    </div>
    <div class="pt-scr-layout">
      <div class="pt-hm-box">
        <div class="pt-hm-head"><span>${L('Live Market Heatmap','Direkte varmekart')}</span><span class="muted tiny">${sorted.length} ${L('instruments','instrumenter')}</span></div>
        <div class="pt-heatmap-grid">
          ${sorted.slice(0,12).map(r=>`<button type="button" class="pt-hm-tile ${hmClass(r.changePct)} ${wClass(r.weight)}" data-product="${r.action}" ${r.attrName}="${esc(r.attrVal)}">
            <span class="pt-hm-top">${r.kind==='crypto'?terminalCryptoGlyph(r.symbol):terminalInstrumentGlyph(r.symbol)}<strong>${esc(r.symbol)}</strong></span>
            <span class="pt-hm-chg number">${r.changePct!=null?`${r.changePct>0?'+':''}${terminalPercent(r.changePct)}%`:'—'}</span>
            <span class="pt-hm-px number">${r.price!=null?(r.kind==='crypto'?'$'+cryptoPriceText(r.price):decimal(r.price.toFixed(2))):'—'}</span>
          </button>`).join('')}
        </div>
      </div>
      <div class="pt-scr-table-wrap table-wrap">
        <table class="watch-table pt-scr-table">
          <thead><tr>
            <th><button type="button" class="pt-sort-btn${screenerSort.col==='symbol'?' is-sorted':''}" data-product="screener-sort" data-col="symbol">${L('Asset','Aktiva')}${sortArrow('symbol')}</button></th>
            <th class="right"><button type="button" class="pt-sort-btn${screenerSort.col==='price'?' is-sorted':''}" data-product="screener-sort" data-col="price">${L('Price','Kurs')}${sortArrow('price')}</button></th>
            <th class="right"><button type="button" class="pt-sort-btn${screenerSort.col==='chg'?' is-sorted':''}" data-product="screener-sort" data-col="chg">${L('Change','Endr.')}${sortArrow('chg')}</button></th>
            <th class="pt-w-spark-col">${L('Trend','Trend')}</th>
            <th class="right"><button type="button" class="pt-sort-btn${screenerSort.col==='rsi'?' is-sorted':''}" data-product="screener-sort" data-col="rsi">RSI(14)${sortArrow('rsi')}</button></th>
            <th class="right"><button type="button" class="pt-sort-btn${screenerSort.col==='atr'?' is-sorted':''}" data-product="screener-sort" data-col="atr">ATR%${sortArrow('atr')}</button></th>
            <th>${L('Regime','Tilstand')}</th>
          </tr></thead>
          <tbody>
            ${sorted.map(r=>`<tr data-product="${r.action}" ${r.attrName}="${esc(r.attrVal)}">
              <td><span class="pt-watch-symbol">${r.kind==='crypto'?terminalCryptoGlyph(r.symbol):terminalInstrumentGlyph(r.symbol)}<span class="pt-w-name"><b>${esc(r.symbol)}</b><small>${esc(r.name)}</small></span></span></td>
              <td class="right number">${r.price!=null?(r.kind==='crypto'?'$'+cryptoPriceText(r.price):decimal(r.price.toFixed(2))):'—'}</td>
              <td class="right number"><span class="pt-chg-pill ${r.tone}">${r.changePct!=null?`${r.changePct>0?'+':''}${terminalPercent(r.changePct)}%`:'—'}</span></td>
              <td class="pt-w-spark-col">${watchMiniSparkSvg(r.bars,r.changePct,r.symbol)}</td>
              <td class="right number ${r.rsi!=null&&r.rsi>=68?'positive':r.rsi!=null&&r.rsi<=34?'negative':''}">${r.rsi!=null?r.rsi.toFixed(1):'—'}</td>
              <td class="right number muted">${r.atrPct!=null?r.atrPct.toFixed(2)+'%':'—'}</td>
              <td><span class="pt-regime-tag is-${r.tone}">${esc(r.regime)}</span></td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>
  </section>`;
}
function terminalPage(){if(terminalMode==='sample'&&terminalView!=='overview')return terminalSamplePage();if(terminalView==='overview'){const dock=terminalAppearance.overviewDock||'desk';return `<div class="pt-overview-frame" data-overview-dock="${esc(dock)}" data-dock-collapsed="${overviewDockCollapsed?'1':'0'}" data-rail-size="${esc(terminalAppearance.railSize||'md')}" data-chart-h="${esc(terminalAppearance.chartH||'normal')}" data-arrange="${arrangeMode?'1':'0'}">${overviewArrangeToolbar()}${overviewDockBar()}${terminalOverview()}<div class="pt-splitter-h" role="separator" aria-orientation="horizontal" aria-label="${L('Drag to resize chart height','Dra for å endre grafhøyde')}" title="${L('Drag to resize chart height','Dra for å endre grafhøyde')}"><i></i></div>${dock==='pulse'?marketPulsePanel(false):''}${dock==='intel'?overviewDockIntelDrawer():''}${dock==='screener'?overviewScreenerPanel():''}${customWidgetsSection()}</div>`;}const titles=terminalTitles(),descriptions={pulse:L('3-column real-time breakout, active flow & pullback radar across US equities and 24/7 crypto.','3-kolonners sanntidsskanner for utbrudd, aktiv flyt og tilbakefall på aksjer og 24/7 krypto.'),markets:L('Your instrument list and chart, with source and timestamp.','Instrumentlisten og grafen din, med kilde og tidspunkt.'),crypto:L('Live 24/7 multi-exchange crypto charts and paper spot trading desk.','Direkte 24/7 kryptografer fra flere børser og papirhandel for spot.'),trade:L('Review positions, execution requests and account risk in one place.','Se posisjoner, ordreforespørsler og kontorisiko på ett sted.'),bots:L('Manage the process that runs your saved strategy rules.','Administrer prosessen som kjører de lagrede strategireglene dine.'),strategy:L('Define, review and test rules before enabling execution.','Definer, vurder og test regler før utførelse aktiveres.'),research:L('Ask a question with your selected instrument and current evidence in context.','Still et spørsmål med valgt instrument og gjeldende grunnlag i kontekst.'),news:L('Publisher reporting, with original sources and publication times.','Utgivernes journalistikk, med originalkilder og publiseringstidspunkter.'),calendar:L('Scheduled events, releases and your in-app reminders.','Planlagte hendelser, publiseringer og påminnelsene dine i appen.'),analytics:L('Account results require a complete, dated record.','Kontoresultater krever en fullstendig, datert historikk.'),reports:L('Find your records and Nortivo’s separate historical report.','Finn registreringene dine og Nortivos adskilte historiske rapport.')};let body='',actions='';switch(terminalView){case'pulse':body=marketPulsePanel(true);actions=terminalButton(L('Overview Cockpit','Oversikt'),'terminal-view','chart-candle','',`data-view="overview"`);break;case'markets':body=`<div class="p-stack"><div class="pt-market-page">${marketListPanel()}${productionChartPanel()}</div>${isAdvancedMode()?overviewScreenerPanel(true):''}</div>`;actions=terminalButton(L('Find instrument','Finn instrument'),'terminal-search','search');break;case'crypto':body=`<div class="pt-crypto-layout">${cryptoMarketsPanel()}<div class="pt-crypto-center">${cryptoChartPanel()}${cryptoPositionsBlotter()}</div>${cryptoTradePanel()}</div>`;actions=`${engineAccess()?terminalButton(cryptoBotRunning()?L('Auto Bot · ON','Auto-bot · PÅ'):`${L('Auto Bot','Auto-bot')} · ${esc(cryptoMeta(cryptoSelectedPair).symbol)}`,'open-crypto-bot','robot',cryptoBotRunning()?'primary':'',`data-pair="${esc(cryptoSelectedPair)}"`):''}${isAdvancedMode()?cryptoLauncher():''}`;break;case'trade':body=`<div class="pt-reading-layout"><div class="p-stack">${productionChartPanel()}${terminalPositionsPanel()}</div><aside class="p-stack">${tradeDockedTicketPanel()}${ordersPanel()}${riskConnectionPanel()}</aside></div>`;actions=`${terminalButton(L('New order','Ny ordre'),'broker-order','plus','primary',!connectionCanTrade()?'disabled':'')}`;break;case'bots':actions=cryptoLauncher();body=`<div class="pt-bot-page">${cryptoBotStudioPanel()}<details class="panel pt-bot-broker-details"><summary class="pt-bot-broker-summary"><span>${terminalIcon('shield-check')}<strong>${L('Stock Broker Automation (Alpaca Equity)','Aksjemegler-automatisering (Alpaca)')}</strong></span><span class="muted tiny">${currentConnection()?esc(currentConnection().accountLabel):L('Optional · Separate from 24/7 Crypto Bot','Valgfritt · Adskilt fra 24/7 kryptorobot')}</span></summary><div class="pt-workspace-grid pt-bot-broker-body">${riskConnectionPanel()}${panel(L('Equity automation checklist','Sjekkliste for aksjeautomatisering'),`<ol class="pt-source-list"><li>${L('Connect an eligible paper or live broker account.','Koble til en kvalifisert konto for papirhandel eller ekte handel.')}</li><li>${L('Save and review a strategy in Strategies.','Lagre og kontroller en strategi under Strategier.')}</li><li>${L('Confirm account limits and explicit automation consent.','Bekreft kontogrenser og uttrykkelig samtykke til automatisering.')}</li><li>${L('Enable only when the data and engine connection are ready.','Aktiver først når data- og motortilkoblingen er klar.')}</li></ol><p class="p-meta">${L('Stopping prevents new entries. Existing broker orders and protective stops remain at the broker.','Stopp hindrer nye innganger. Eksisterende meglerordrer og beskyttelsesordrer forblir hos megleren.')}</p>${terminalButton(L('Review strategies','Se strategier'),'terminal-view','stack-2','',`data-view="strategy"`)}`)}</div></details></div>`;break;case'strategy':actions=cryptoLauncher();body=`<div class="pt-workspace-grid">${terminalStrategiesPanel()}<div class="p-stack">${terminalResearchPanel()}${terminalSignalPanel()}</div></div>`;break;case'research':body=`<div class="pt-reading-layout"><div class="p-stack">${aiPanel(true)}</div><aside class="p-stack">${terminalResearchContext()}${terminalResearchPanel()}${terminalSignalPanel()}</aside></div>`;break;case'news':body=`<div class="pt-reading">${newsPanel(false)}</div>`;break;case'calendar':body=`<div class="pt-reading-layout">${calendarPanel(false)}${panel(L('Your reminders','Påminnelsene dine'),remindersPanel())}</div>`;break;case'analytics':body=`<div class="pt-workspace-grid">${terminalAnalyticsPanel()}<div class="p-stack">${terminalPositionsPanel()}${terminalRiskPanel()}</div></div>`;break;case'reports':body=`<div class="pt-report-grid">${terminalRecordsPanel()}${terminalCompanyReport()}</div>`;break;}return terminalScreen(titles[terminalView]||titles.overview,descriptions[terminalView]||'',body,actions);}
function parseHtmlNode(html){const tpl=document.createElement('template');tpl.innerHTML=html.trim();return tpl.content.firstElementChild;}
function setChartLoadingState(loading){const panel=el('#chart-panel',root);if(panel)panel.classList.toggle('is-loading',Boolean(loading));}
function refreshInstantTradeDock(){
  const shell=el('.pt-terminal-shell',root);if(!shell)return;
  const existing=el('.pt-instant-dock',shell);
  const html=instantTradeDock();
  if(html){
    const next=parseHtmlNode(html);
    if(existing)existing.replaceWith(next);else shell.append(next);
  }else if(existing)existing.remove();
  for(const btn of root.querySelectorAll('[data-product="toggle-instant-trade"]')){
    btn.classList.toggle('is-active',instantTradeOpen);
    btn.classList.toggle('primary',instantTradeOpen&&btn.closest('.chart-footer')!==null);
    btn.setAttribute('aria-pressed',String(instantTradeOpen));
  }
}
function refreshWatchlistPanel(){
  if(!root)return;
  const current=el('.pt-watchlist:not(.pt-crypto-list)',root);
  if(!current)return;
  const id=current.dataset.deskWidget;
  current.outerHTML=id?deskWidget(id,marketListPanel()):marketListPanel();
}
function refreshCryptoTradeOnly(){
  if(!root||terminalView!=='crypto')return false;
  const current=el('.pt-crypto-trade',root);
  if(!current)return false;
  current.replaceWith(parseHtmlNode(cryptoTradePanel()));
  const blotter=el('.pt-crypto-blotter',root);
  if(blotter)blotter.replaceWith(parseHtmlNode(cryptoPositionsBlotter()));
  bindCryptoTradeForm();
  explainDisabledActions(root);
  return true;
}
function refreshCryptoDesk(){
  if(terminalView!=='crypto'||surface!=='workspace'||dialog?.open||!root)return false;
  const current=el('#chart-panel',root),layout=el('.pt-crypto-layout',root);
  if(!current||!layout)return false;
  const market=cryptoChartMarket(),oldSurface=el('.chart-surface',current);
  const next=parseHtmlNode(cryptoChartPanel());
  const reusable=market&&chart&&chart.container===oldSurface&&chartViewKey?.startsWith('crypto|');
  if(reusable){
    const previousKey=chartViewKey,viewState=chart.getViewState?.();
    if(viewState&&previousKey)chartViews.set(previousKey,viewState);
    chartViewKey=chartCacheKey();
    chart.update(market,{timeframe:cryptoResolution,indicators:{...chartIndicators},avgEntryPrice:activeAvgEntryPrice(),levels:activeChartLevels()});
    const saved=chartViews.get(chartViewKey);if(saved&&chartViewKey!==previousKey)chart.restoreViewState?.(saved);
    for(const selector of ['.chart-symbol','.chart-quote','.chart-provenance']){
      const from=el(selector,next),to=el(selector,current);
      if(from&&to)to.replaceWith(from);
    }
    const fromMeta=el('.chart-meta',next),toMeta=el('.chart-meta',current);
    if(fromMeta&&toMeta)toMeta.replaceWith(fromMeta);
    for(const btn of current.querySelectorAll('[data-product="crypto-timeframe"]')){
      const active=btn.dataset.resolution===cryptoResolution;
      btn.classList.toggle('selected',active);btn.setAttribute('aria-pressed',String(active));
    }
    current.classList.toggle('is-loading',Boolean(cryptoLoading));
  }else if(market){
    destroyChart();
    current.replaceWith(next);
    mountChart();
  }else{
    for(const selector of ['.chart-symbol','.chart-quote']){
      const from=el(selector,next),to=el(selector,current);
      if(from&&to)to.replaceWith(from);
    }
    for(const btn of current.querySelectorAll('[data-product="crypto-timeframe"]')){
      const active=btn.dataset.resolution===cryptoResolution;
      btn.classList.toggle('selected',active);btn.setAttribute('aria-pressed',String(active));
    }
    current.classList.toggle('is-loading',Boolean(cryptoLoading));
  }
  for(const row of root.querySelectorAll('.pt-crypto-list tr[data-pair]')){
    row.classList.toggle('selected',row.dataset.pair===cryptoSelectedPair);
  }
  refreshCryptoTradeOnly();
  refreshInstantTradeDock();
  return true;
}
function swapTerminalView(){
  const workspace=el('#workspace',root),slot=el('.pt-view-slot',root);
  if(!workspace||!slot||!el('.pt-terminal-shell',root)){renderTerminal();return;}
  destroyChart();
  document.title=`${terminalTitles()[terminalView]||'Terminal Pro'} · Nortivo`;
  const topnav=el('.pt-topnav',root);
  if(topnav)topnav.replaceWith(parseHtmlNode(terminalTopNav()));
  for(const btn of root.querySelectorAll('.sidebar [data-view], .mobile-tabs [data-view]')){
    const on=btn.dataset.view===terminalView;
    btn.classList.toggle('active',on);
    if(on)btn.setAttribute('aria-current','page');else btn.removeAttribute('aria-current');
  }
  const modebar=el('.pt-modebar',workspace);
  if(modebar)modebar.replaceWith(parseHtmlNode(terminalModebar()));
  const ctx=el('.pt-view-context',workspace);
  if(ctx)ctx.innerHTML=terminalView==='overview'?`<h1 class="sr-only">${L('Terminal overview','Terminaloversikt')}</h1>`:'';
  slot.innerHTML=terminalPage();
  const footer=el('.pt-quiet-footer',workspace);
  if(footer)footer.replaceWith(parseHtmlNode(terminalBottomDock()));
  refreshInstantTradeDock();
  applyOverviewInteractiveEnhancements();bindInteractiveResizers();
  mountChart();bindAI();bindCryptoTradeForm();explainDisabledActions(workspace);
}
function terminalMobileExecBar(){
  if(terminalMode==='sample')return '';
  const isCrypto=terminalView==='crypto'||(terminalView==='overview'&&overviewAssetKind==='crypto');
  const sym=isCrypto?cryptoMeta(cryptoSelectedPair).symbol:(selectedInstrument?.symbol||'NVDA');
  return `<div class="pt-mobile-exec-bar" role="region" aria-label="${L('Quick mobile actions','Hurtighandlinger mobil')}"><button type="button" class="pt-meb-buy" data-product="mobile-quick-trade" data-side="buy">${L('Buy','Kjøp')} ${esc(sym)}</button><button type="button" class="pt-meb-sell" data-product="mobile-quick-trade" data-side="sell">${L('Sell','Selg')} ${esc(sym)}</button><button type="button" class="pt-meb-aux" data-product="terminal-view" data-view="pulse">${terminalIcon('bolt')}<span>${L('Pulse','Puls')}</span></button>${engineAccess()?`<button type="button" class="pt-meb-aux" data-product="stock-check">${terminalIcon('activity')}<span>AI</span></button>`:''}</div>`;
}
function renderTerminal(){if(!user()&&terminalMode!=='sample'){renderTerminalEntry();return;}applyTerminalAppearance();const focused=root.contains(document.activeElement)?document.activeElement:null,focusData=focused?.dataset?{...focused.dataset}:null;const tabScroll=root.querySelector('.mobile-tabs')?.scrollLeft||0;surface='workspace';root.classList.remove('p-price-page');root.classList.add('p-terminal');destroyChart();document.title=`${terminalTitles()[terminalView]||'Terminal Pro'} · Nortivo`;syncPageLocale();const t=terminalTitles(),mobileOrder=['overview','pulse','crypto','bots','trade','research',...Object.keys(t).filter(v=>!['overview','pulse','crypto','bots','trade','research'].includes(v))],mobileLabels={...t,bots:L('Bots','Boter')};root.innerHTML=`<div class="pt-terminal-shell" data-terminal-experience="${esc(terminalAppearance.experience)}" data-terminal-theme="${esc(terminalAppearance.theme)}" data-terminal-accent="${esc(terminalAppearance.accent)}" data-terminal-font="${esc(terminalAppearance.font)}" data-terminal-density="${esc(terminalAppearance.density)}" data-terminal-nav="${esc(terminalAppearance.nav)}" data-terminal-surface="${esc(terminalAppearance.surface)}">${terminalHeader()}<div class="layout">${terminalSidebar()}<main class="workspace" id="workspace" tabindex="-1">${terminalModebar()}${terminalVerificationNotice()}<div class="pt-view-context">${terminalView==='overview'?`<h1 class="sr-only">${L('Terminal overview','Terminaloversikt')}</h1>`:''}</div><nav class="mobile-tabs" aria-label="${L('Trading tools','Handelsverktøy')}">${mobileOrder.filter(v=>t[v]).map(v=>terminalButton(mobileLabels[v]||t[v],'terminal-view','',terminalView===v?'active':'',`data-view="${v}" ${terminalView===v?'aria-current="page"':''}`)).join('')}${terminalButton(L('Settings','Innstillinger'),user()?'account':'login','settings')}</nav><div class="pt-view-slot">${terminalPage()}</div>${terminalBottomDock()}${terminalMobileExecBar()}</main></div>${instantTradeDock()}</div><div id="product-toast" class="p-toast" role="status" aria-live="polite"></div>`;applyOverviewInteractiveEnhancements();bindInteractiveResizers();mountChart();bindAI();bindCryptoTradeForm();explainDisabledActions(root);maybePromptOnboarding();const tabs=root.querySelector('.mobile-tabs');
  if (tabs?.clientWidth) {
    tabs.scrollLeft=tabScroll;
    const selected=tabs.querySelector('[aria-current="page"]');
    if (selected) {
      const rail=tabs.getBoundingClientRect(), tab=selected.getBoundingClientRect();
      if(tab.left<rail.left) tabs.scrollLeft+=tab.left-rail.left;
      else if(tab.right>rail.right) tabs.scrollLeft+=tab.right-rail.right;
    }
  }
  if(focusData?.product){
    const controls=[...root.querySelectorAll('[data-product]')];
    const equivalent=controls.find(node=>node.getClientRects().length&&Object.entries(focusData).every(([key,value])=>node.dataset[key]===value));
    equivalent?.focus({preventScroll:true});
  }
}
function watchPrice(id) {
  const q=watchPrices.get(id);
  if(!q || ['stale','offline','rate_limited','unavailable'].includes(q.freshness) ||
    ['current','unverified'].includes(q.freshness) && Date.now()-Date.parse(q.asOf)>15000)return null;
  return q;
}
function updateWatchRow(id,q){
  if(!watchlist.some(i=>i.id===id))return;
  const prior=watchPrices.get(id);
  if(q && (q.instrumentId!==id || Date.parse(q.asOf)<Date.parse(prior?.asOf)))return;
  if(q)watchPrices.set(id,withChange(q,prior));else watchPrices.delete(id);
  const current=watchPrice(id);
  const change=current?.changePercent;
  const tape=Array.from(root?.querySelectorAll?.('[data-tape-instrument]')||[]).find(b=>b.dataset.tapeInstrument===id);
  const prevVal=Number(prior?.price),curVal=Number(current?.price),dir=Number.isFinite(prevVal)&&Number.isFinite(curVal)&&curVal!==prevVal?curVal-prevVal:0;
  if(tape){
    const tp=tape.querySelector('[data-tape-price]'),tc=tape.querySelector('[data-tape-chg]');
    if(tp){const nextP=current?decimal(current.price):'—';if(tp.textContent!==nextP){tp.textContent=nextP;if(dir)flashTick(tp,dir);}}
    if(tc){tc.textContent=change!=null?(change>0?'+':'')+terminalPercent(change)+'%':'';tc.classList.toggle('positive',change>0);tc.classList.toggle('negative',change<0);tc.classList.toggle('muted',!(change>0||change<0));}
  }
  if(current?.symbol&&Number.isFinite(curVal)&&curVal>0)checkLivePriceAlerts(current.symbol,curVal,'stock');
  if(id===selectedInstrument?.id)return;
  const row=Array.from(root.querySelectorAll('.watch-table [data-instrument]')).find(b=>b.dataset.instrument===id)?.closest('tr');
  if(!row)return;
  const priceCell=row.querySelector('[data-watch-price]')||row.cells[2];
  const percent=row.querySelector('[data-watch-chg]')||row.cells[3];
  if(priceCell){const nextP=current?decimal(current.price):'—';if(priceCell.textContent!==nextP){priceCell.textContent=nextP;if(dir)flashTick(priceCell,dir);}}
  if(percent){
    percent.textContent=change!=null?(change>0?'+':'')+terminalPercent(change)+'%':'—';
    percent.classList.toggle('positive',change>0);percent.classList.toggle('negative',change<0);percent.classList.toggle('flat',!(change>0||change<0));
  }
  const spark=row.querySelector('.pt-w-spark');
  if(spark){spark.classList.toggle('is-pos',change>0);spark.classList.toggle('is-neg',change<0);spark.classList.toggle('is-flat',!(change>0||change<0));}
  row.title=current?terminalChartProvenance(current,false):'';
}
function overviewTradeRailPane(){
  const sample=terminalMode==='sample',isCrypto=!sample&&overviewAssetKind==='crypto',preset=currentPreset();
  const buy=overviewTradeSide!=='sell',isLimit=overviewOrderType==='limit';
  const sym=isCrypto?cryptoMeta(cryptoSelectedPair).symbol:(selectedInstrument?.symbol||watchlist[0]?.symbol||'NVDA');
  const pair=isCrypto?cryptoSelectedPair:(selectedInstrument?.id||sym);
  const q=isCrypto?cryptoQuoteFor(cryptoSelectedPair):(sample?sampleState?.markets?.[sym]?.quote:(marketData?.quote||watchPrice(selectedInstrument?.id)));
  const rawPrice=isCrypto?Number(q?.price||0):(sample&&q?Number(q.priceMinor||0)/100:Number(q?.price||0));
  const ask=Number(q?.ask||rawPrice||0),bid=Number(q?.bid||rawPrice||0),mid=(ask>0&&bid>0)?(ask+bid)/2:rawPrice;
  const refPx=isLimit&&Number(overviewLimitPrice)>0?Number(overviewLimitPrice):(buy?(ask||rawPrice):(bid||rawPrice));
  const fmtPx=v=>!(v>0)?'—':isCrypto?cryptoPriceText(v):decimal(v.toFixed(2));
  const wallet=cryptoSpotWallet||{cashUsd:100000,startingCashUsd:100000,positions:[]};
  const conn=currentConnection(),canTradeStock=connectionCanTrade();
  const heldCrypto=isCrypto?(wallet.positions||[]).find(p=>p.pair===cryptoSelectedPair):null;
  const heldStock=!isCrypto&&!sample?(conn?.positions||[]).find(p=>p.instrumentId===selectedInstrument?.id||p.symbol===sym):null;
  const cashAvail=isCrypto?Number(wallet.cashUsd||0):Number(conn?.balances?.buyingPower||conn?.balances?.cash||100000);
  const heldVal=isCrypto&&heldCrypto?(Number(rawPrice||heldCrypto.avgCostUsd)*Number(heldCrypto.quantity||0)):heldStock?Number(heldStock.marketValue||Number(heldStock.quantity||0)*rawPrice||0):0;
  const amtNum=Math.max(1,Number(overviewTradeAmount)||Number(preset.buy[1]||250));
  const estUnits=refPx>0?amtNum/refPx:0;
  const feeRate=isCrypto?0.001:0.0;
  const estFee=amtNum*feeRate;
  const spreadBps=q?.spreadBps!=null?Number(q.spreadBps):(ask>0&&bid>0&&mid>0?((ask-bid)/mid)*10000:null);
  const breakEven=refPx>0?(buy?refPx*(1+feeRate*2):refPx*(1-feeRate*2)):0;
  const modeBadge=sample?`<span class="pt-rt-mode is-sample"><i></i>${L('Sample','Eksempel')}</span>`:isCrypto?`<span class="pt-rt-mode is-paper"><i></i>${L('Paper Crypto · 24/7','Papirkrypto · 24/7')}</span>`:canTradeStock?`<span class="pt-rt-mode is-live"><i></i>${esc(conn?.provider||'Broker')} · ${esc(conn?.mode||'Paper')}</span>`:`<span class="pt-rt-mode is-paper"><i></i>${L('US Equity Ticket','Aksjebillett')}</span>`;
  const allocPcts=[0,25,50,75,100];
  const ctaDisabled=sample||(isCrypto?!(refPx>0&&pro()):false);
  const ctaLabel=sample?L('Sample · Read-only','Eksempel · Lesevisning'):isCrypto?(buy?`${L('Buy','Kjøp')} $${Math.round(amtNum).toLocaleString('en-US')} ${esc(sym)}`:`${L('Sell','Selg')} $${Math.round(amtNum).toLocaleString('en-US')} ${esc(sym)}`):canTradeStock?(buy?`${L('Review Buy','Se over kjøp')} · ${esc(sym)}`:`${L('Review Sell','Se over salg')} · ${esc(sym)}`):L('Connect Broker to Execute','Koble megler for handel');
  return `<div class="pt-rt-ticket">
    <div class="pt-rt-ctx">${modeBadge}<div class="pt-preset-tabs" role="group" aria-label="${L('Presets','Profiler')}">${Object.keys(TERMINAL_PRESETS).map(id=>`<button type="button" class="pt-p-tab${activePreset===id?' is-active':''}" data-product="terminal-preset" data-preset="${id}" aria-pressed="${activePreset===id}">${id}</button>`).join('')}</div></div>
    <div class="pt-rt-ba" role="group" aria-label="${L('Order side','Ordreside')}">
      <button type="button" class="pt-rt-side is-sell${!buy?' is-active':''}" data-product="rail-side" data-side="sell" aria-pressed="${!buy}"><small>${L('Sell · Bid','Salg · Bud')}</small><strong class="number">${fmtPx(bid)}</strong></button>
      <button type="button" class="pt-rt-side is-buy${buy?' is-active':''}" data-product="rail-side" data-side="buy" aria-pressed="${buy}"><small>${L('Buy · Ask','Kjøp · Tilbud')}</small><strong class="number">${fmtPx(ask)}</strong></button>
    </div>
    <div class="pt-rt-body">
      <div class="pt-rt-types" role="group" aria-label="${L('Order type','Ordretype')}">
        <button type="button" class="${!isLimit?'is-active':''}" data-product="rail-order-type" data-type="market">${L('Market','Marked')}</button>
        <button type="button" class="${isLimit?'is-active':''}" data-product="rail-order-type" data-type="limit">${L('Limit','Limit')}</button>
        <div class="pt-rt-px-fills">
          <button type="button" data-product="rail-px-fill" data-px="${bid>0?bid:''}" title="${L('Fill Bid price','Fyll budkurs')}">BID</button>
          <button type="button" data-product="rail-px-fill" data-px="${mid>0?mid:''}" title="${L('Fill Mid price','Fyll midtkurs')}">MID</button>
          <button type="button" data-product="rail-px-fill" data-px="${ask>0?ask:''}" title="${L('Fill Ask price','Fyll tilbudskurs')}">ASK</button>
        </div>
      </div>
      ${isLimit?`<label class="pt-rt-field"><span>${L('Limit Price (USD)','Limitkurs (USD)')}</span><input type="number" step="any" min="0" data-rail-field="limit" value="${esc(overviewLimitPrice||(mid>0?mid.toFixed(isCrypto?cryptoPriceDecimals(mid):2):''))}" placeholder="${fmtPx(mid)}"></label>`:''}
      <label class="pt-rt-field"><span>${L('Amount (USD)','Beløp (USD)')} · <em class="number">${buy?`${L('Avail','Tilgj.')} $${Math.round(cashAvail).toLocaleString('en-US')}`:`${L('Held','Eid')} $${Math.round(heldVal).toLocaleString('en-US')}`}</em></span><input type="number" step="any" min="1" data-rail-field="amount" value="${esc(String(overviewTradeAmount))}"></label>
      <div class="pt-rt-chips">${buy?preset.buy.map(v=>`<button type="button" class="pt-rt-chip${Number(overviewTradeAmount)===v?' is-active':''}" data-product="rail-amt-chip" data-amount="${v}">$${v>=1000?(v/1000)+'K':v}</button>`).join(''):preset.sellPct.map(p=>`<button type="button" class="pt-rt-chip" data-product="rail-alloc-pct" data-pct="${p}">${p}%</button>`).join('')}</div>
      <div class="pt-rt-alloc" role="group" aria-label="${L('Allocation percentage','Andel prosent')}">${allocPcts.map(p=>`<button type="button" class="pt-rt-alloc-btn" data-product="rail-alloc-pct" data-pct="${p}">${p}%</button>`).join('')}</div>
      <div class="pt-rt-receipt number">
        <div><span>${L('Est. units','Est. enheter')}</span><strong>${estUnits>0?`${estUnits.toFixed(isCrypto?(estUnits<1?5:3):2)} ${esc(sym)}`:'—'}</strong></div>
        <div><span>${L('Spread / Fee','Spread / Gebyr')}</span><strong>${spreadBps!=null?spreadBps.toFixed(1)+'bp':'—'} · $${estFee.toFixed(2)}</strong></div>
        <div><span>${L('Break-even','Nullpunkt')}</span><strong>${fmtPx(breakEven)}</strong></div>
      </div>
    </div>
    <div class="pt-rt-foot">
      <button type="button" class="pt-rt-submit ${buy?'is-buy':'is-sell'}" data-product="rail-submit" data-pair="${esc(pair)}" ${ctaDisabled?'disabled':''}>${ctaLabel}</button>
      <div class="pt-rt-acct number">
        <span><small>${L('Avail','Tilgj.')}</small><b>$${Math.round(cashAvail).toLocaleString('en-US')}</b></span>
        <span><small>${esc(sym)} ${L('Pos','Pos')}</small><b>$${Math.round(heldVal).toLocaleString('en-US')}</b></span>
        <span><small>${L('Profile','Profil')}</small><b>${preset.id} · ${preset.slippageBps}bp</b></span>
      </div>
    </div>
  </div>`;
}
function overviewFlowRailPane(){
  const sample=terminalMode==='sample',isCrypto=!sample&&overviewAssetKind==='crypto';
  const m=chartMarket(),bars=m?.bars||[],scale=m?.priceScale||100;
  const q=isCrypto?cryptoQuoteFor(cryptoSelectedPair):(sample?m?.quote:(marketData?.quote||watchPrice(selectedInstrument?.id)));
  const sym=isCrypto?cryptoMeta(cryptoSelectedPair).symbol:(selectedInstrument?.symbol||'NVDA');
  const tel=candleTelemetry(bars);
  const buyPct=tel?Math.round(tel.buyPct):50;
  const fmtBarPx=v=>isCrypto?cryptoPriceText(v/scale):decimalText((v/scale).toFixed(2),locale,2);
  const recentBars=[...bars].slice(-14).reverse();
  const bid=Number(q?.bid||0),ask=Number(q?.ask||0),mid=(bid>0&&ask>0)?(bid+ask)/2:0;
  const spreadBps=q?.spreadBps!=null?Number(q.spreadBps):(mid>0?((ask-bid)/mid)*10000:null);
  return `<div class="pt-flow-rail">
    <div class="pt-flow-ratio">
      <div class="pt-flow-ratio-head"><span>${esc(sym)} · ${L('Orderflow Balance','Ordreflyt-balanse')}</span><span class="number"><b class="positive">${buyPct}% B</b> / <b class="negative">${100-buyPct}% S</b></span></div>
      ${pressureBarSvg(buyPct)}
      <div class="pt-flow-moms number">
        <div><small>5b</small><b class="${(tel?.d5??0)>=0?'positive':'negative'}">${tel?.d5!=null?(tel.d5>=0?'+':'')+terminalPercent(tel.d5)+'%':'—'}</b></div>
        <div><small>12b</small><b class="${(tel?.d12??0)>=0?'positive':'negative'}">${tel?.d12!=null?(tel.d12>=0?'+':'')+terminalPercent(tel.d12)+'%':'—'}</b></div>
        <div><small>24b</small><b class="${(tel?.d24??0)>=0?'positive':'negative'}">${tel?.d24!=null?(tel.d24>=0?'+':'')+terminalPercent(tel.d24)+'%':'—'}</b></div>
        <div><small>${L('Spread','Spread')}</small><b>${spreadBps!=null?spreadBps.toFixed(1)+'bp':'—'}</b></div>
      </div>
    </div>
    <div class="pt-flow-tape-head">
      <span>${L('Recent Bar Prints (Click → Limit)','Siste kurstrykk (Klikk → Limit)')}</span>
      <span class="pt-hover-freeze-badge" aria-hidden="true">⏸ ${L('PAUSED','PAUSET')}</span>
    </div>
    <div class="pt-flow-tape-wrap">
      <table class="watch-table pt-flow-tape">
        <thead><tr><th>${L('Price','Kurs')}</th><th class="right">${L('Vol','Vol')}</th><th class="right">Δ%</th><th class="right">${L('Time','Tid')}</th></tr></thead>
        <tbody>
          ${recentBars.length?recentBars.map(b=>{
            const up=b.close>=b.open,dp=b.open>0?((b.close-b.open)/b.open)*100:0;
            const pxNum=b.close/scale;
            return `<tr data-product="rail-px-fill" data-px="${pxNum.toFixed(isCrypto?cryptoPriceDecimals(pxNum):2)}" data-open-trade="1"><td class="number ${up?'positive':'negative'}">${fmtBarPx(b.close)}</td><td class="right number">${compactVolume(b.volume)}</td><td class="right number ${up?'positive':'negative'}">${dp>=0?'+':''}${dp.toFixed(2)}%</td><td class="right number muted">${terminalTime(b.time)}</td></tr>`;
          }).join(''):`<tr><td colspan="4" class="muted">${L('Awaiting live bars for flow tape.','Venter på direkte kurspunkter for flyt.')}</td></tr>`}
        </tbody>
      </table>
    </div>
    <div class="pt-flow-venues number">
      <span>${isCrypto?L('Venues: Coinbase · Kraken · Binance','Børser: Coinbase · Kraken · Binance'):`${L('Venue','Børs')}: ${esc(selectedInstrument?.venue||'US')}`}</span>
      <span>${bid>0&&ask>0?`${isCrypto?cryptoPriceText(bid):decimal(bid.toFixed(2))} / ${isCrypto?cryptoPriceText(ask):decimal(ask.toFixed(2))}`:L('Real bar telemetry','Ekte stolpetelemetri')}</span>
    </div>
  </div>`;
}
function marketListPanel(){
  const sample=terminalMode==='sample',adv=isAdvancedMode(),onOverview=terminalView==='overview',railTab=onOverview&&adv?overviewRailTab:'watchlist';
  const showCrypto=!sample&&watchlistTab==='crypto',rawInstruments=sample?(sampleState?.catalog||[]).map(item=>({...item,id:item.symbol,venue:'SAMPLE',currency:'USD'})):watchlist,alreadyWatched=Boolean(selectedInstrument&&watchlist.some(i=>i.id===selectedInstrument.id));
  const heldSyms=new Set(holdingsSnapshot().all.map(r=>String(r.symbol||'').toUpperCase()));
  const alertSyms=new Set(getPriceAlerts().filter(a=>a.active&&!a.triggeredAt).map(a=>a.symbol));
  const sortIcon=col=>watchSort.col===col?(watchSort.dir>0?' ↑':' ↓'):'';
  const sortTh=(col,label,cls='')=>`<th class="${cls}"><button type="button" class="pt-sort-btn${watchSort.col===col?' is-sorted':''}" data-product="watch-sort" data-col="${col}">${label}${sortIcon(col)}</button></th>`;
  const microDot=sym=>{
    const s=String(sym||'').toUpperCase(),hasA=alertSyms.has(s)||alertSyms.has(`${s}-USD`),hasH=heldSyms.has(s);
    if(hasA)return `<i class="pt-w-badge is-alert" title="${L('Active price alert','Aktivt prisvarsel')}"></i>`;
    if(hasH)return `<i class="pt-w-badge is-held" title="${L('Position held','Posisjon eid')}"></i>`;
    return '';
  };
  let cryptoList=[...CRYPTO_CATALOG.slice(0,8)];
  if(showCrypto&&watchSort.col){
    cryptoList.sort((a,b)=>{
      const qa=cryptoQuoteFor(a.pair),qb=cryptoQuoteFor(b.pair);
      const cmp=watchSort.col==='symbol'?a.symbol.localeCompare(b.symbol):watchSort.col==='price'?((Number(qa?.price)||0)-(Number(qb?.price)||0)):((Number(qa?.change24hPct)||-999)-(Number(qb?.change24hPct)||-999));
      return cmp*watchSort.dir;
    });
  }
  let instruments=[...rawInstruments];
  if(!showCrypto&&watchSort.col){
    instruments.sort((a,b)=>{
      const qa=sample?sampleState?.markets?.[a.symbol]?.quote:(a.id===selectedInstrument?.id?marketData?.quote||watchPrice(a.id):watchPrice(a.id));
      const qb=sample?sampleState?.markets?.[b.symbol]?.quote:(b.id===selectedInstrument?.id?marketData?.quote||watchPrice(b.id):watchPrice(b.id));
      const pa=sample&&qa?qa.priceMinor/100:Number(qa?.price||0),pb=sample&&qb?qb.priceMinor/100:Number(qb?.price||0);
      const cmp=watchSort.col==='symbol'?a.symbol.localeCompare(b.symbol):watchSort.col==='price'?(pa-pb):((Number(qa?.changePercent)||-999)-(Number(qb?.changePercent)||-999));
      return cmp*watchSort.dir;
    });
  }
  const cryptoRowAction=onOverview?'overview-crypto-select':'crypto-select';
  const railTabBar=onOverview&&adv?`<div class="pt-rail-tabs" role="tablist" aria-label="${L('Right cockpit mode','Høyre panelmodus')}">${[['watchlist',L('Watchlist','Liste')],['trade',L('Trade','Handle')],['flow',L('Flow','Flyt')]].map(([id,lbl])=>`<button type="button" role="tab" class="pt-rail-tab${railTab===id?' is-active':''}" data-product="rail-tab" data-tab="${id}" aria-selected="${railTab===id}">${lbl}</button>`).join('')}</div>`:'';
  const headingTitle=railTab==='trade'?L('Execution Ticket','Handelsbillett'):railTab==='flow'?L('Live Orderflow','Direkte ordreflyt'):L('Watchlist','Overvåkingsliste');
  if(railTab==='trade'){
    return `<section class="panel pt-watchlist pt-rail-mode-trade"><div class="panel-heading"><h2>${headingTitle}</h2><div class="heading-actions"><button type="button" class="pt-link-chip${linkGroup?' is-linked':''}" data-product="cycle-link-group" title="${L('Link group','Koblingsgruppe')}">${linkGroup||'□'}</button></div></div>${railTabBar}${overviewTradeRailPane()}</section>`;
  }
  if(railTab==='flow'){
    return `<section class="panel pt-watchlist pt-rail-mode-flow"><div class="panel-heading"><h2>${headingTitle}</h2><div class="heading-actions"><button type="button" class="pt-link-chip${linkGroup?' is-linked':''}" data-product="cycle-link-group" title="${L('Link group','Koblingsgruppe')}">${linkGroup||'□'}</button></div></div>${railTabBar}${overviewFlowRailPane()}</section>`;
  }
  return `<section class="panel pt-watchlist"><div class="panel-heading"><h2>${headingTitle}</h2><div class="heading-actions">${terminalIconButton(L('Find an instrument','Finn et instrument'),'terminal-search','plus')}${selectedInstrument&&!sample&&!alreadyWatched?terminalIconButton(L('Add selected instrument','Legg til valgt instrument'),'watchlist-add','list'):''}</div></div>${railTabBar}${!sample?`<div class="segmented">${terminalButton(L('Stocks','Aksjer'),'watchlist-tab','',!showCrypto?'selected':'',`data-tab="stocks" aria-pressed="${!showCrypto}"`)}${terminalButton(L('Crypto','Krypto'),'watchlist-tab','',showCrypto?'selected':'',`data-tab="crypto" aria-pressed="${showCrypto}"`)}</div>`:''}<div class="table-wrap">${showCrypto?`<table class="watch-table"><thead><tr>${sortTh('symbol',L('Asset','Aktiva'))}<th class="pt-w-spark-col">${L('Trend','Trend')}</th>${sortTh('price',L('Price','Kurs'),'right')}${sortTh('chg','24h','right')}</tr></thead><tbody>${cryptoList.map(item=>{const q=cryptoQuoteFor(item.pair),chg=q?.change24hPct,tone=chg>0?'positive':chg<0?'negative':'flat',cachedBars=cryptoChartCache.get(`${item.pair}|5m`)?.data?.bars,isSel=(onOverview?overviewAssetKind==='crypto'&&cryptoSelectedPair===item.pair:cryptoSelectedPair===item.pair);return `<tr data-product="${cryptoRowAction}" data-pair="${esc(item.pair)}" data-crypto-row="${esc(item.pair)}" class="${isSel?'selected':''}"><td>${terminalButton(`${terminalCryptoGlyph(item.symbol)}<span class="pt-w-name"><b>${esc(item.symbol)}${microDot(item.symbol)}</b><small>${esc(item.name)}</small></span>`,cryptoRowAction,'','pt-watch-symbol',`data-pair="${esc(item.pair)}" title="${esc(item.name)}"`)}</td><td class="pt-w-spark-col">${watchMiniSparkSvg(cachedBars,chg,item.pair)}</td><td class="right number" data-crypto-price>${q?cryptoPriceText(q.price):'—'}</td><td class="right number"><span class="pt-chg-pill ${tone}" data-crypto-chg>${chg!=null?`${chg>0?'+':''}${terminalPercent(chg)}%`:'—'}</span>${onOverview&&adv?`<button type="button" class="pt-w-qtrade" data-product="rail-quick-trade" data-kind="crypto" data-pair="${esc(item.pair)}" title="${L('Open execution ticket','Åpne handelsbillett')}">⚡</button>`:''}</td></tr>`;}).join('')}</tbody></table>`:`<table class="watch-table"><thead><tr>${sortTh('symbol',L('Asset','Aktiva'))}<th class="pt-w-spark-col">${L('Trend','Trend')}</th>${sortTh('price',L('Price','Kurs'),'right')}${sortTh('chg',L('Change','Endr.'),'right')}</tr></thead><tbody>${instruments.map(item=>{const m=sample?sampleState?.markets?.[item.symbol]:null,quote=sample?m?.quote:item.id===selectedInstrument?.id?marketData?.quote||watchPrice(item.id):watchPrice(item.id),price=sample&&quote?String(quote.priceMinor/100):quote?.price,change=quote?.changePercent??(sample?null:watchPrice(item.id)?.changePercent),tone=change>0?'positive':change<0?'negative':'flat',bars=sample?(m?.bars5m||m?.bars):item.id===selectedInstrument?.id?marketData?.bars:(marketReadCache.get(marketReadKey(item.id,resolution))?.data?.bars||null),dispName=shortCompanyName(item.name,item.symbol),isSel=!(onOverview&&overviewAssetKind==='crypto')&&(sample?item.symbol===selectedInstrument?.symbol:item.id===selectedInstrument?.id);return `<tr data-product="market-select" data-instrument="${esc(item.id)}" class="${isSel?'selected':''}"${!sample&&quote?' title="'+esc(terminalChartProvenance(quote,false))+'"':''}><td>${terminalButton(`${terminalInstrumentGlyph(item.symbol)}<span class="pt-w-name"><b>${esc(item.symbol)}${microDot(item.symbol)}</b><small>${esc(dispName)}</small></span>`,'market-select','','pt-watch-symbol',`data-instrument="${esc(item.id)}" title="${esc(item.name||item.symbol)} · ${esc(item.venue)}"`)}</td><td class="pt-w-spark-col">${watchMiniSparkSvg(bars,change,item.symbol)}</td><td class="right number" data-watch-price>${price!==undefined?decimal(price):'—'}</td><td class="right number"><span class="pt-chg-pill ${tone}" data-watch-chg>${change!=null?`${change>0?'+':''}${terminalPercent(change)}%`:'—'}</span>${onOverview&&adv&&!sample?`<button type="button" class="pt-w-qtrade" data-product="rail-quick-trade" data-kind="stock" data-instrument="${esc(item.id)}" title="${L('Open execution ticket','Åpne handelsbillett')}">⚡</button>`:''}</td></tr>`;}).join('')}</tbody></table>${!instruments.length?`<div class="pt-compact-empty"><strong>${L('Your markets, in one list','Markedene dine, i én liste')}</strong><p>${L('Find an exact instrument and venue to build your watchlist.','Finn riktig instrument og handelsplass for å bygge listen.')}</p>${terminalButton(L('Find instrument','Finn instrument'),'terminal-search','plus')}</div>`:''}`}</div>${!sample?`<div class="pt-watch-footer">${showCrypto?`<span>${L('24/7 live · Charts inline','24/7 direkte · Grafes her')}</span>${terminalButton(L('Crypto Desk','Kryptodesken'),'terminal-view','','',`data-view="crypto"`)}`:selectedInstrument?`<span>${esc(selectedInstrument.symbol)} · ${esc(selectedInstrument.venue)}</span>${terminalIconButton(L('Remove selected instrument','Fjern valgt instrument'),'watchlist-remove','trash',`data-instrument="${esc(selectedInstrument.id)}"`)}`:`<span>${L('Prices require licensed coverage','Kurser krever lisensiert dekning')}</span>`}</div>`:`<div class="pt-watch-footer"><span>${L('Sample universe','Eksempelunivers')} · ${instruments.length} ${L('instruments','instrumenter')}</span></div>`}</section>`;
}

const normalizedChartBars = new WeakMap();
function terminalChartBars(bars) {
  let normalized = normalizedChartBars.get(bars);
  if (!normalized) {
    const price = value => Number(value) * 100000000;
    normalized = bars.map(bar => ({ time: bar.time, open: price(bar.open), high: price(bar.high),
      low: price(bar.low), close: price(bar.close), volume: Number(bar.volume) }));
    normalizedChartBars.set(bars, normalized);
  }
  return normalized;
}

function equalChartBars(previous, latest) {
  if (previous === latest) return true;
  if (!previous || !latest || previous.length !== latest.length) return false;
  return previous.every((bar, index) => {
    const next = latest[index];
    return bar.time === next.time && bar.open === next.open && bar.high === next.high &&
      bar.low === next.low && bar.close === next.close && bar.volume === next.volume;
  });
}

function chartMarket(){
  if(terminalMode==='sample'){
    const symbol=selectedInstrument?.symbol||sampleState?.watchlist?.[0];
    return sampleState?.markets?.[symbol]||null;
  }
  if(terminalView==='crypto'||(terminalView==='overview'&&overviewAssetKind==='crypto'))return cryptoChartMarket();
  if(!marketData?.bars?.length)return null;
  const quote=marketData.quote, symbol=selectedInstrument?.symbol||quote?.symbol;
  if(!symbol || quote?.instrumentId && selectedInstrument && quote.instrumentId!==selectedInstrument.id)return null;
  // History and the current trade are independent. A candle close is never a live quote.
  const bars=terminalChartBars(marketData.bars);
  const series=({'1m':'bars','5m':'bars5m','15m':'bars15m','1h':'bars1h','4h':'bars4h','1d':'bars1d'})[resolution]||'bars';
  const precision=String(quote?.price??marketData.bars.at(-1).close).split('.')[1]?.length||0;
  return {symbol,currency:quote?.currency||selectedInstrument?.currency||'USD',priceScale:100000000,
    priceDecimals:Math.min(8,Math.max(2,precision)),name:selectedInstrument?.name||symbol,
    quote:quote?{priceMinor:Number(quote.price)*100000000,asOf:quote.asOf,streamed:quote.streamed}:null,
    bars,[series]:bars};
}
function terminalEnginePanel(){
  const sample=terminalMode==='sample';
  if(!sample&&pro()){
    const bot=cryptoBotState,running=bot?.status==='running',halted=bot?.status==='halted';
    const preset=cryptoBotPresetFor(bot?.strategy||cryptoBotForm.strategy);
    const sum=bot?.summary||null;
    const openPositions=sum?.positions?.length?sum.positions:(sum?.position?[sum.position]:[]);
    const pos=openPositions[0]||null;
    const eq=sum?money(sum.equityUsd.toFixed(2),'USD'):money(String(cryptoBotForm.initialCash),'USD');
    const ret=sum?.returnPct??0;
    const retTone=ret>0?'positive':ret<0?'negative':'';
    const slots=bot?.config?.maxPositions||cryptoBotForm.maxPositions||2;
    const pairLabel=(bot?.pair||cryptoBotForm.pair)==='AUTO'?`${L('AUTO Top 8','AUTO Topp 8')} (${slots}×)`:esc(bot?.pair||cryptoBotForm.pair);
    const intervalLabel=esc(bot?.interval||cryptoBotForm.interval);
    const posText=openPositions.length>1?`${openPositions.length} ${L('active slots','aktive pos.')} (${sum.unrealizedPnlPct>=0?'+':''}${terminalPercent(sum.unrealizedPnlPct)}%)`:pos?`${decimal(String(Number(pos.quantity.toFixed(4))))} ${esc(pos.symbol)} (${pos.unrealizedPnlPct>=0?'+':''}${terminalPercent(pos.unrealizedPnlPct)}%)`:running?L('Scanning 8 leaders…','Skanner 8 ledere…'):L('Flat · Ready','Klar til start');
    const btcStatus=bot?.lastScan?.btcMacro?.status;
    const shieldLabel=btcStatus==='risk_off'?L('BTC Risk-Off Shield','BTC Risk-Off Skjold'):btcStatus==='bullish'?L('BTC Bullish · Active','BTC Stigende · Aktiv'):L('ADX/ER + BTC Shield','ADX/ER + BTC-skjold');
    const scanNote=bot?.lastScan?.reason||(running?L('Running 24/7 with ADX/ER regime gating, BTC shield & 5m background cron.','Kjører 24/7 med ADX/ER-regimefilter, BTC-skjold og 5m bakgrunnsjobb.'):L('Institutional 4-regime meta-bot: BB/KC Squeeze, HTF Breakout, CNMS Momentum, Perp Funding & 3-tier Chandelier exits.','Institusjonell 4-regimes meta-robot: Squeeze, HTF-utbrudd, CNMS, funding-filter og 3-trinns Chandelier.'));
    const statusBadge=running?L('24/7 Running','24/7 Kjører'):halted?L('DD Halted','DD Stanset'):L('Quant v3 · 24/7','Quant v3 · 24/7');
    const radarItems=(bot?.lastScan?.leaders?.length?bot.lastScan.leaders.slice(0,4).map(l=>{const sym=l.pair.split('-')[0],q=cryptoQuoteFor(l.pair);return {pair:l.pair,sym,price:q?.price??l.price,chg:q?.change24hPct,tag:l.signal==='entry'?L('Buy Signal','Kjøpssignal'):(l.regime||'scan').replace(/_/g,' ')};}):['BTC-USD','ETH-USD','SOL-USD','XRP-USD'].map(pair=>{const sym=pair.split('-')[0],q=cryptoQuoteFor(pair);return {pair,sym,price:q?.price,chg:q?.change24hPct,tag:L('24/7 Watch','24/7 Overvåk')};}));
    const radarRow=`<div class="pt-engine-radar" aria-label="${L('Bot live universe','Robotens markedsradar')}">${radarItems.map(item=>{const tone=item.chg>0?'positive':item.chg<0?'negative':'flat';return `<button type="button" class="pt-er-tile" data-product="crypto-select" data-pair="${esc(item.pair)}"><div class="pt-er-top">${terminalCryptoGlyph(item.sym)}<strong>${esc(item.sym)}</strong><span class="pt-chg-pill ${tone}">${item.chg!=null?`${item.chg>0?'+':''}${terminalPercent(item.chg)}%`:'—'}</span></div><div class="pt-er-bot"><b class="number">${item.price!=null?'$'+cryptoPriceText(item.price):'—'}</b><small>${esc(item.tag)}</small></div></button>`;}).join('')}</div>`;
    return `<section class="panel pt-engine pt-engine-bot${running?' is-running':''}"><div class="panel-heading"><h2><i class="pt-bot-orb${running?' is-live':''}" aria-hidden="true"></i>${L('Auto Crypto Bot','Automatisk kryptorobot')}</h2><span class="badge ${running?'positive':halted?'amber':''}">${statusBadge}</span></div><div class="pt-engine-bot-grid"><div class="engine-step"><span>${L('Quant engine','Quant-motor')}</span><strong>${esc(preset.name)}</strong><small>${pairLabel} · ${intervalLabel}</small></div><div class="engine-step"><span>${L('Paper equity','Simulert verdi')}</span><strong class="number">${eq}</strong><small class="number ${retTone}">${sum?`${ret>=0?'+':''}${terminalPercent(ret)}%${sum.sharpe!=null?` · Sh ${decimal(String(sum.sharpe))}`:''}`:L('Vol-scaled · 10 bps','Vol-skalert · 10 bps')}</small></div><div class="engine-step"><span>${L('Positions','Posisjoner')}</span><strong class="number">${posText}</strong><small>${pos&&pos.stop?`${pos.partial2Taken?'+1.1R Lock':pos.trailActive?'BE Trail':L('Stop','Stopp')} $${cryptoPriceText(pos.stop)}`:L('3-Tier TP · Chandelier','3-trinns TP · Chandelier')}</small></div><div class="engine-step"><span>${L('Risk shields','Risikoskjold')}</span><strong>${((bot?.config?.riskBps||cryptoBotForm.riskBps)/100).toFixed(2)}% / ${bot?.config?.maxDrawdownPct||cryptoBotForm.maxDrawdownPct}% DD</strong><small>${esc(shieldLabel)}</small></div></div>${radarRow}<p class="pt-engine-bot-scan">${esc(scanNote)}</p><div class="engine-controls">${running?`${terminalButton(L('Stop Bot','Stopp robot'),'crypto-bot-stop','player-stop','pt-btn-danger',cryptoBotBusy?'disabled':'')}${terminalButton(L('Tick Now','Kjør nå'),'crypto-bot-tick','refresh','',cryptoBotBusy?'disabled':'')}${terminalButton(L('Bot Studio','Robotstudio'),'open-crypto-bot','robot')}`:`${terminalButton(L('Activate Auto Bot','Aktiver kryptorobot'),'crypto-bot-quick-start','player-play','primary pt-bot-activate-btn',cryptoBotBusy?'disabled':'')}${terminalButton(L('Configure & Backtest','Tilpass og test'),'open-crypto-bot','adjustments-horizontal')}`}</div></section>`;
  }
  const c=sample?null:currentConnection(),worker=dataState(snapshot?.readiness?.worker,pro()),running=!!(!sample&&c?.automationEnabled&&worker==='current'),text=sample?L('Read-only sample','Skrivebeskyttet eksempel'):running?L('Running','Kjører'):c?.automationEnabled?L('Waiting for connection','Venter på tilkobling'):L('Stopped','Stanset');return `<section class="panel pt-engine pt-engine-spec"><div class="panel-heading"><h2>${terminalIcon('robot')}${L('Trading engine','Handelsmotor')}</h2><span class="badge ${running?'positive':''}">${text}</span></div><div class="pt-engine-bot-grid">${[[L('Market data','Markedsdata'),sample?L('Fixed replay','Fast avspilling'):rawStateName(dataState(snapshot?.readiness?.market,pro())),sample?L('Deterministic bars','Deterministiske stolper'):L('Provider feed','Leverandørstrøm')],[L('Saved strategies','Lagrede strategier'),sample?L('EMA 9 / 20','EMA 9 / 20'):String(strategies.length),sample?L('Long-only example','Eksempelregel'):L('Validated rules','Validerte regler')],[L('Risk limits','Risikogrenser'),sample?L('Example caps','Eksempelgrenser'):c?.risk?L('Configured','Angitt'):L('Not set','Ikke angitt'),L('Pre-trade checks','Førhandelskontroll')],[L('Execution','Utførelse'),sample?L('Disabled','Deaktivert'):c?.mode||L('Not connected','Ikke tilkoblet'),sample?L('Read-only replay','Skrivebeskyttet'):L('Broker routed','Meglerstyrt')]].map(([label,value,sub])=>`<div class="engine-step"><span>${label}</span><strong>${esc(value)}</strong><small>${esc(sub)}</small></div>`).join('')}</div><div class="engine-controls">${terminalButton(L('Manage bots','Administrer roboter'),'terminal-view','robot','',`data-view="bots"`)}${sample?'':terminalButton(L('Enable','Aktiver'),'automation-consent','player-play','primary',!pro()||!c?'disabled':'')}${!sample&&c?terminalButton(L('Stop','Stopp'),'broker-stop','player-stop'):''}</div><p class="engine-description" id="terminal-engine-access">${sample?L('Explore the example without starting a process or placing orders.','Utforsk eksempelet uten å starte en prosess eller legge inn ordrer.'):!pro()?L('Terminal Pro is required to enable automation. Existing stop controls remain available.','Terminal Pro kreves for å aktivere automatisering. Eksisterende stoppkontroller er tilgjengelige.'):!c?L('Connect an eligible broker account before enabling automation.','Koble til en kvalifisert meglerkonto før automatisering aktiveres.'):L('Review strategy rules, account limits and consent before enabling automation.','Kontroller strategiregler, kontogrenser og samtykke før automatisering aktiveres.')}</p></section>`;
}
function cryptoBotStudioPanel(){
  if(!pro()){
    return panel(L('Automated Crypto Trading Bot','Automatisk kryptohandelsrobot'),`<div class="pt-empty"><h2>${L('Terminal Pro required','Terminal Pro kreves')}</h2><p>${L('Upgrade to Terminal Pro to run 24/7 automated crypto bots built on Nortivo’s Engine.','Oppgrader til Terminal Pro for å kjøre automatiske 24/7 kryptoroboter bygget på Nortivos motor.')}</p>${button(L('View Terminal Pro','Se Terminal Pro'),'pricing','primary')}</div>`);
  }
  const bot=cryptoBotState,running=bot?.status==='running',halted=bot?.status==='halted';
  const sum=bot?.summary||null;
  const openPositions=sum?.positions?.length?sum.positions:(sum?.position?[sum.position]:[]);
  const selectedId=cryptoBotForm.strategy||bot?.strategy||'alpha_ensemble';
  const activePreset=cryptoBotPresetFor(selectedId);
  const runningPreset=cryptoBotPresetFor(bot?.strategy||selectedId);
  const eq=sum?money(sum.equityUsd.toFixed(2),'USD'):money(String(cryptoBotForm.initialCash),'USD');
  const ret=sum?.returnPct??0;
  const retTone=ret>0?'positive':ret<0?'negative':'';
  const statusLabel=running?L('Live 24/7','Aktiv 24/7'):halted?L('Safety Paused','Sikkerhetspause'):L('Standby','Klar');
  const slots=cryptoBotForm.maxPositions||2;
  const pairLabel=cryptoBotForm.pair==='AUTO'?`${L('Top 8 Crypto Auto','Topp 8 krypto auto')} (${slots} ${L('max open','maks åpne')})`:cryptoBotForm.pair;
  const leaders=bot?.lastScan?.leaders||[];
  const fills=bot?.fills||[];
  const logEvents=bot?.events||[];
  const bt=cryptoBotBacktest;
  const scan=bot?.lastScan||null;
  const btcMacro=scan?.btcMacro||null;
  const tab=['setup','scanner','backtest','activity'].includes(botStudioTab)?botStudioTab:'setup';

  const humanRegime=r=>{
    const s=String(r||'quiet');
    if(s.includes('trend'))return L('Trending Up','Opptrend');
    if(s.includes('squeeze'))return L('Breakout Coil','Spenningsutbrudd');
    if(s.includes('range'))return L('Sideways Range','Sidelengs');
    if(s.includes('risk_off')||s.includes('bear'))return L('Risk-Off Caution','Forsiktig / Fall');
    return L('Waiting for Setup','Venter på oppsett');
  };

  const botSparkPaths={
    alpha_ensemble:'M2 18 L18 16 L34 17 L50 12 L68 13 L86 7 L102 8 L118 3',
    squeeze_breakout:'M2 15 L22 15 L44 15 L60 14 L74 8 L92 9 L106 5 L118 4',
    htf_trend:'M2 19 L24 16 L44 14 L66 11 L88 8 L104 6 L118 3',
    cnms_momentum:'M2 18 L20 14 L38 15 L56 9 L78 10 L96 5 L118 3',
    mean_reversion:'M2 14 L18 18 L34 10 L52 15 L68 7 L86 11 L102 6 L118 4',
    funding_squeeze:'M2 17 L26 16 L48 18 L66 11 L82 12 L100 5 L118 3',
  };
  const presetCards=CRYPTO_BOT_PRESETS_UI.map(p=>{
    const isSel=selectedId===p.id,isLive=running&&bot?.strategy===p.id;
    const sparkD=botSparkPaths[p.id]||botSparkPaths.alpha_ensemble;
    return `<article class="pt-bot-card-v2${isSel?' is-selected':''}${isLive?' is-live':''}">
      <button type="button" class="pt-bot-card-hit" data-product="crypto-bot-select-preset" data-strategy="${esc(p.id)}" aria-pressed="${isSel}">
        <div class="pt-bot-preset-top">
          <span class="pt-bot-preset-badge${p.id==='alpha_ensemble'?' is-top':''}">${esc(p.badge)}</span>
          ${isLive?`<span class="badge positive">${L('Running','Kjører')}</span>`:`<i class="pt-bot-radio${isSel?' is-on':''}" aria-hidden="true"></i>`}
        </div>
        <h3>${esc(p.name)}</h3>
        <svg class="pt-bot-spark" viewBox="0 0 120 22" preserveAspectRatio="none" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" d="${sparkD}"/></svg>
        <p class="pt-bot-plain">${esc(p.plainSummary||p.summary)}</p>
        <div class="pt-bot-preset-metrics">${esc(p.metricA)} · ${esc(p.metricB)}</div>
      </button>
    </article>`;
  }).join('');

  const thetaChip=scan?.theta?`<span class="pt-bot-intel-chip is-theta${scan.theta.noiseStopTrap?' is-warn':''}" title="${L('Theta state-conditioned probability cone & first-passage stop-hunt guard','Theta tilstandsbetinget sannsynlighetskjegle og stoppjakt-vern')}"><strong>θ Cloud:</strong> ${Math.round((scan.theta.sureness||0.5)*100)}% ${scan.theta.direction==='long'?L('Up','Opp'):scan.theta.direction==='short'?L('Down','Ned'):L('Flat','Nøytral')}${scan.theta.noiseStopTrap?` · ${L('Stop-Trap!','Stoppfelle!')}`:scan.theta.optimalStopPct!=null?` · ${L('Opt','Opt')} ${terminalPercent(scan.theta.optimalStopPct)}%/${terminalPercent(scan.theta.optimalTargetPct)}%`:''}</span>`:'';
  const intelStrip=scan?`<div class="pt-bot-intel-strip">
    <span class="pt-bot-intel-chip${btcMacro?.riskOff?' is-warn':btcMacro?.bullish?' is-pos':''}" title="${L('Checks Bitcoin trend health before opening altcoin trades','Sjekker Bitcoins trend før altcoin-handler')}"><strong>${L('BTC Macro','BTC Makro')}:</strong> ${btcMacro?(btcMacro.riskOff?L('Caution (Risk-Off)','Forsiktig'):btcMacro.bullish?L('Healthy Uptrend','Sun opptrend'):L('Neutral','Nøytral')):L('Monitoring','Overvåker')}</span>
    <span class="pt-bot-intel-chip" title="${L('Current detected market behavior','Oppdaget markedsatferd')}"><strong>${L('Market Mood','Marked')}:</strong> ${esc(humanRegime(scan.regime))}</span>
    ${thetaChip}
    ${scan.fundingAnnualizedPct!=null?`<span class="pt-bot-intel-chip${scan.fundingAnnualizedPct>=50?' is-warn':scan.fundingAnnualizedPct<=-10?' is-pos':''}" title="${L('Futures leverage crowding gauge (blocks overheated longs)','Måler belåning i futures-markedet')}"><strong>${L('Perp Funding','Perp Funding')}:</strong> ${scan.fundingAnnualizedPct>=50?L('Crowded','Overopphetet'):scan.fundingAnnualizedPct<=-10?L('Squeeze Fuel','Klem-drivstoff'):L('Balanced','Balansert')} (${scan.fundingAnnualizedPct>=0?'+':''}${terminalPercent(scan.fundingAnnualizedPct)}%)</span>`:''}
    ${scan.obi!=null?`<span class="pt-bot-intel-chip${scan.obi>=0.2?' is-pos':scan.obi<=-0.35?' is-warn':''}" title="${L('Live order book buying vs selling pressure','Direkte kjøps- mot salgspress i ordreboken')}"><strong>${L('L2 Book OBI','L2 Book OBI')}:</strong> ${scan.obi>=0.15?L('Buyers Leading','Kjøpere leder'):scan.obi<=-0.2?L('Sellers Heavy','Selgere leder'):L('Even','Jevnt')} (${scan.obi>=0?'+':''}${Math.round(scan.obi*100)}%)</span>`:''}
  </div>`:'';

  const posBars=openPositions.length?`<div class="pt-bot-positions-stack">${openPositions.map(pos=>`<div class="pt-bot-pos-bar">
    <div class="pt-bot-pos-asset">${terminalCryptoGlyph(pos.symbol)}<div><strong>${esc(pos.pair)}</strong><small class="number">${decimal(String(Number(pos.quantity.toFixed(5))))} ${esc(pos.symbol)} · ${L('Bought at','Kjøpt på')} $${cryptoPriceText(pos.entryPrice)}</small></div></div>
    <div class="pt-bot-pos-stat"><span>${L('Current price','Nåkurs')}</span><strong class="number">$${cryptoPriceText(pos.markPrice)}</strong></div>
    <div class="pt-bot-pos-stat"><span>${L('Open P&L','Åpen gevinst')}</span><strong class="number ${pos.unrealizedPnlUsd>=0?'positive':'negative'}">${pos.unrealizedPnlUsd>=0?'+':''}${money(pos.unrealizedPnlUsd.toFixed(2),'USD')} (${pos.unrealizedPnlPct>=0?'+':''}${terminalPercent(pos.unrealizedPnlPct)}%)</strong></div>
    <div class="pt-bot-pos-stat"><span>${pos.trailActive?L('Trailing stop','Glidende stopp'):L('Safety stop','Stopptap')}</span><strong class="number">$${cryptoPriceText(pos.stop)}</strong></div>
    <div class="pt-bot-pos-stat"><span>${pos.partial2Taken?L('Final runner','Siste del'):pos.partialTaken?L('Next target','Neste mål'):L('First target','Første mål')}</span><strong class="number">${pos.partial2Taken?L('Trailing stop','Glidende stopp'):pos.partialTaken?(pos.tp2Target?'$'+cryptoPriceText(pos.tp2Target):L('Trailing','Glidende')):(pos.partialTarget?'$'+cryptoPriceText(pos.partialTarget):'—')}</strong></div>
  </div>`).join('')}</div>`:'';

  const scannerStrip=leaders.length?`<div class="pt-bot-scanner-grid">${leaders.map(l=>`<div class="pt-bot-scan-tile${l.signal==='entry'?' is-armed':''}">
    <div class="pt-bot-scan-top">${terminalCryptoGlyph(l.pair.split('-')[0])}<strong>${esc(l.pair.split('-')[0])}</strong><span class="pt-bot-scan-sig ${l.signal==='entry'?'positive':''}">${l.signal==='entry'?L('Ready to Buy','Klar til kjøp'):esc(humanRegime(l.regime))}</span></div>
    <div class="pt-bot-scan-meta number"><strong>$${cryptoPriceText(l.price)}</strong><span>${L('Trend','Trend')} ${Math.round(l.adx||0)}</span><span>${L('Score','Poeng')} ${l.cnms>=0?'+':''}${l.cnms??0}</span></div>
    <div class="pt-bot-scan-meta number muted"><span>${l.fundingAnnualizedPct!=null?`Funding ${l.fundingAnnualizedPct>=0?'+':''}${Math.round(l.fundingAnnualizedPct)}%`:`Vol ${decimal(String(l.relativeVolume))}×`}</span>${l.obi!=null?`<span>Book ${l.obi>=0?'+':''}${Math.round(l.obi*100)}%</span>`:''}</div>
  </div>`).join('')}</div>`:`<div class="pt-bot-empty-tab"><p class="p-meta">${L('Activate the bot or run a live check to scan BTC, ETH, SOL, XRP, BNB, SUI, LINK, and AVAX in real time.','Aktiver roboten eller kjør en sjekk for å skanne topp 8 kryptopar direkte.')}</p>${terminalButton(L('Activate Crypto Bot','Aktiver kryptorobot'),'crypto-bot-start','player-play','primary pt-bot-activate-btn',cryptoBotBusy?'disabled':'')}</div>`;

  const winnerRow=bt?(bt.comparisons||[]).find(c=>c.strategy===bt.recommendedStrategy)||(bt.comparisons||[])[0]:null;
  const qa=bt?.quantAudit||null,wv=winnerRow?.validation||null;
  const classicLabels={
    bollinger_reversion:L('Bollinger Bands (20, 2σ)','Bollinger-bånd (20, 2σ)'),
    rsi_reversion:L('RSI(14) Oversold/Bought','RSI(14) Oversolgt/Kjøpt'),
    support_resistance:L('Support & Resistance','Støtte og motstand'),
    liquidity_sweep:L('Liquidity Sweep','Likviditetssveip'),
    fair_value_gap:L('Fair Value Gap (FVG)','Fair Value Gap (FVG)'),
    macd_cross:L('MACD (12/26/9) Cross','MACD (12/26/9)-kryss'),
    golden_cross:L('Golden / Death Cross 50/200','Gyldent / Dødskryss 50/200'),
  };
  const quantScorecard=(qa||wv)?(()=>{
    const orth=qa?.signalOrthogonality,vb=qa?.volumeBarDiagnostics,cs=qa?.classicSignalsBenchmark;
    const mv=wv?.makerVsTaker,ps=wv?.payoffSkew,rt=wv?.randomTraders,bb=wv?.dayBootstrap;
    const kurtDrop=(vb&&Number.isFinite(vb.kurtosisBefore)&&Number.isFinite(vb.kurtosisAfter)&&vb.kurtosisBefore>0)?Math.round(((vb.kurtosisBefore-vb.kurtosisAfter)/vb.kurtosisBefore)*100):null;
    return `<section class="pt-quant-audit">
      <div class="pt-quant-head">
        <div><h4>${L('Institutional Anti-Luck & Signal Orthogonality Audit','Institusjonell antiflaks- og ortogonalitetsrevisjon')}</h4><small>${L('Audits the #1 strategy against maker/taker fees, 500 same-timestamp random traders, whole-day block bootstrap, purged embargo & 6 orthogonal pillars.','Kontrollerer #1-strategien mot maker/taker-gebyr, 500 tilfeldige tradere, dags-bootstrap, karantene-holdout og 6 uavhengige faktorer.')}</small></div>
        ${(qa?.embargoBars||bt?.embargoBars)?`<span class="badge positive">${L('Purged Holdout','Karantene-holdout')} · +${qa?.embargoBars||bt.embargoBars} ${L('bars','stolper')}</span>`:''}
      </div>
      <div class="pt-quant-grid">
        ${mv?`<div class="pt-quant-card"><small>${L('Maker vs Taker & Payoff Skew','Maker vs Taker og skjevhet')}</small><strong class="number"><span class="${mv.makerNetPct>=0?'positive':'negative'}">${mv.makerNetPct>=0?'+':''}${terminalPercent(mv.makerNetPct)}%</span> / <span class="${mv.takerNetPct>=0?'positive':'negative'}">${mv.takerNetPct>=0?'+':''}${terminalPercent(mv.takerNetPct)}%</span></strong><span class="number">${ps?.payoffRatio!=null?`${L('Payoff','Forhold')} ${decimal(String(ps.payoffRatio))}× · ${L('BE Win','Nullpunkt')} ${terminalPercent(ps.breakEvenWinPct)}%`:L('Too few closed trades for skew','For få lukkede handler ennå')}</span></div>`:''}
        ${rt?`<div class="pt-quant-card"><small>${L('Random Traders & Day Bootstrap','Tilfeldige tradere og dags-bootstrap')}</small><strong class="number ${rt.pValueReturn!=null&&rt.pValueReturn<=0.10?'positive':''}">p = ${rt.pValueReturn!=null?rt.pValueReturn.toFixed(3):'—'} · ${bb?.probPositive!=null?Math.round(bb.probPositive*100)+'% P(>0)':'—'}</strong><span class="number">${bb?.ci95TotalReturnPct?`${L('95% CI','95 % KI')} [${bb.ci95TotalReturnPct[0]>=0?'+':''}${terminalPercent(bb.ci95TotalReturnPct[0])}%, ${bb.ci95TotalReturnPct[1]>=0?'+':''}${terminalPercent(bb.ci95TotalReturnPct[1])}%]`:L('Awaiting ≥2 trading days','Venter på ≥2 handelsdager')}</span></div>`:''}
        ${orth?`<div class="pt-quant-card"><small>${L('Signal Orthogonality (6 Pillars)','Signal-ortogonalitet (6 pilarer)')}</small><strong class="number positive">N_eff ${decimal(String(orth.effectiveRank))} / ${orth.indicatorCount}</strong><span class="number">${orth.legacyEffectiveRank!=null?`${L('Was','Før')} ${decimal(String(orth.legacyEffectiveRank))} (${orth.decorrelationGainPct>=0?'+':''}${terminalPercent(orth.decorrelationGainPct)}% ${L('gain','bedre')})`:`${Math.round((1-(orth.redundancyRatio||0))*100)}% ${L('independent','uavhengig')}`}</span></div>`:''}
        ${vb?`<div class="pt-quant-card"><small>${L('Volume-Bar Tail Normalization','Volumstolpe-normalisering')}</small><strong class="number">${vb.kurtosisBefore!=null?decimal(String(Number(vb.kurtosisBefore).toFixed(1))):'—'} → ${vb.kurtosisAfter!=null?decimal(String(Number(vb.kurtosisAfter).toFixed(1))):'—'}</strong><span class="number">${kurtDrop!=null?`${kurtDrop>0?'-'+kurtDrop+'% '+L('fat-tail kurtosis','halefedme'):L('Kurtosis tracked','Kurtosis målt')}`:L('Excess kurtosis audit','Overskuddskurtosis')}</span></div>`:''}
      </div>
      ${cs?.signals?.length?`<details class="pt-quant-classic"><summary>${L('Classic 7 Signals Reality Check (Why High Win Rate ≠ Profit After Fees)','Realitetssjekk: 7 klassiske signaler (høy treffprosent ≠ gevinst etter gebyr)')}</summary><div class="table-wrap"><table class="watch-table"><thead><tr><th>${L('Classic Signal','Klassisk signal')}</th><th class="right">${L('Signals','Signaler')}</th><th class="right">${L('Hit Rate','Treff %')}</th><th class="right">${L('Avg Win / Loss','Snitt gev./tap')}</th><th class="right">${L('Net EV (After Fees)','Netto EV (etter gebyr)')}</th></tr></thead><tbody>${cs.signals.map(s=>`<tr><td><strong>${esc(classicLabels[s.id]||s.id)}</strong>${s.hitRatePct>=50&&!s.profitableAfterFees?` <span class="badge amber">${L('Fee Trap','Gebyrfelle')}</span>`:''}</td><td class="right number">${s.signals}</td><td class="right number">${s.hitRatePct!=null?terminalPercent(s.hitRatePct)+'%':'—'}</td><td class="right number">${s.avgWinPct!=null?'+'+terminalPercent(s.avgWinPct)+'%':'—'} / ${s.avgLossPct!=null?terminalPercent(s.avgLossPct)+'%':'—'}</td><td class="right number ${s.netEvPct>0?'positive':'negative'}">${s.netEvPct!=null?(s.netEvPct>=0?'+':'')+terminalPercent(s.netEvPct)+'%':'—'}</td></tr>`).join('')}</tbody></table></div></details>`:''}
    </section>`;
  })():'';

  const btSection=bt?`<div class="pt-bot-backtest-out">
    <div class="pt-bot-bt-head">
      <div><strong>${L('Live 6-Bot Test Results','Resultat for alle 6 roboter')} · ${esc(bt.pair)} (${esc(bt.interval)})</strong><p class="p-meta">${bt.barsEvaluated} ${L('recent candles tested','nylige lysestaker testet')} · ${L('Buy & Hold benchmark','Kjøp og hold')}: <span class="number ${bt.buyHoldPct>=0?'positive':'negative'}">${bt.buyHoldPct>=0?'+':''}${terminalPercent(bt.buyHoldPct)}%</span></p></div>
      ${terminalButton(`${L('Select #1 Winner','Velg #1 vinner')}: ${esc(cryptoBotPresetFor(bt.recommendedStrategy).name)}`,'crypto-bot-use-winner','circle-check','primary',`data-strategy="${esc(bt.recommendedStrategy)}"`)}
    </div>
    <div class="table-wrap"><table class="watch-table pt-bot-bt-table">
      <thead><tr><th>${L('Strategy','Strategi')}</th><th class="right">${L('Return','Avkastning')}</th><th class="right">${L('Purged Holdout','Holdout')}</th><th class="right">${L('Maker / Taker','Maker / Taker')}</th><th class="right">${L('Max Drop','Maks fall')}</th><th class="right">${L('Sharpe / PF','Sharpe / PF')}</th><th class="right">${L('Anti-Luck p','Antiflaks p')}</th><th>${L('Now','Nå')}</th></tr></thead>
      <tbody>${(bt.comparisons||[]).map(c=>{
        const win=c.strategy===bt.recommendedStrategy,mv=c.validation?.makerVsTaker,pv=c.validation?.randomTraders?.pValueReturn;
        return `<tr class="${win?'is-winner':''}"><td><strong>${esc(c.name)}</strong>${win?` <span class="badge positive">#1</span>`:''}</td><td class="right number ${c.net.returnPct>=0?'positive':'negative'}">${c.net.returnPct>=0?'+':''}${terminalPercent(c.net.returnPct)}%</td><td class="right number ${c.holdout.returnPct>=0?'positive':'negative'}">${c.holdout.returnPct>=0?'+':''}${terminalPercent(c.holdout.returnPct)}%</td><td class="right number">${mv?`<span class="${mv.makerNetPct>=0?'positive':'negative'}">${mv.makerNetPct>=0?'+':''}${terminalPercent(mv.makerNetPct)}%</span> / <span class="${mv.takerNetPct>=0?'positive':'negative'}">${mv.takerNetPct>=0?'+':''}${terminalPercent(mv.takerNetPct)}%</span>`:'—'}</td><td class="right number">${terminalPercent(c.net.maxDrawdownPct)}%</td><td class="right number">${c.net.sharpe!=null?decimal(String(c.net.sharpe)):'—'} / ${c.net.profitFactor!=null?decimal(String(c.net.profitFactor)):'—'}</td><td class="right number ${pv!=null&&pv<=0.10?'positive':''}">${pv!=null?pv.toFixed(2):'—'}</td><td><span class="badge ${c.current.signal==='entry'?'positive':''}">${esc(c.current.signal==='entry'?L('Buy Signal','Kjøpssignal'):humanRegime(c.current.regime))}</span></td></tr>`;
      }).join('')}</tbody>
    </table></div>
    ${quantScorecard}
  </div>`:`<div class="pt-bot-empty-tab"><h3>${L('Test all 6 strategies on live market history','Test alle 6 strategiene på ferske markedsdata')}</h3><p class="p-meta">${L('Runs a fair apples-to-apples simulation across recent live candles — including realistic trading fees, slippage, 500 random-trader anti-luck tests, and 6-pillar orthogonality audits.','Kjører en rettferdig simulering på ferske lysestaker inkludert gebyrer, 500 tilfeldige tradere og ortogonalitetsrevisjon.')}</p>${terminalButton(cryptoBotBusy?L('Running test…','Kjører test…'):L('Compare All 6 Bots Live','Sammenlign alle 6 direkte'),'crypto-bot-backtest','chart-histogram','primary',cryptoBotBusy?'disabled':'')}</div>`;

  const subTabs=[
    ['setup',L('Strategies','Strategier'),''],
    ['scanner',L('Live Radar','Direkte radar'),leaders.length?`<em class="pt-dock-count">${leaders.length}</em>`:''],
    ['backtest',L('Backtest','Tilbaketest'),bt?`<em class="pt-dock-count">6</em>`:''],
    ['activity',L('History','Historikk'),fills.length?`<em class="pt-dock-count">${fills.length}</em>`:''],
  ];

  return `<div class="pt-bot-studio" data-bot-tab="${tab}">
    <section class="panel pt-bot-hero-v2${running?' is-running':''}">
      <div class="pt-bot-hero-top">
        <div class="pt-bot-hero-title">
          <div class="pt-bot-hero-badges">
            <span class="pt-bot-status-pill${running?' is-running':halted?' is-halted':''}"><i class="pt-bot-orb${running?' is-live':''}" aria-hidden="true"></i>${statusLabel}</span>
            <span class="muted tiny">${L('24/7 Automated Paper Crypto · Live Prices','24/7 automatisk papirkrypto · Direkte kurser')}</span>
          </div>
          <h2>${esc(running?runningPreset.name:activePreset.name)} <span class="pt-bot-pair-tag">${esc(running?(bot.pair==='AUTO'?`${L('Top 8 Auto','Topp 8 auto')} · ${bot.config?.maxPositions||2}×`:bot.pair):pairLabel)} · ${esc(running?bot.interval:cryptoBotForm.interval)}</span></h2>
          <p class="pt-bot-hero-sub">${esc(running?(bot?.lastScan?.reason||runningPreset.plainSummary):activePreset.plainSummary)}</p>
        </div>
        <div class="pt-bot-hero-actions">
          ${running?`${terminalButton(L('Stop Bot','Stopp robot'),'crypto-bot-stop','player-stop','pt-btn-danger',cryptoBotBusy?'disabled':'')}${openPositions.length?terminalButton(L('Close Positions','Lukk posisjoner'),'crypto-bot-stop-close','x','',cryptoBotBusy?'disabled':''):''}${terminalButton(L('Check Now','Sjekk nå'),'crypto-bot-tick','refresh','',cryptoBotBusy?'disabled':'')}`:`${terminalButton(cryptoBotBusy?L('Testing…','Tester…'):L('Compare All 6 Bots Live','Sammenlign alle 6 direkte'),'crypto-bot-backtest','chart-histogram','',cryptoBotBusy?'disabled':'')}${sum&&(sum.closedTrades>0||sum.steps>0||halted)?terminalButton(L('Reset','Nullstill'),'crypto-bot-reset','refresh','',cryptoBotBusy?'disabled':''):''}`}
        </div>
      </div>
      <div class="pt-bot-kpis-v2">
        <div class="pt-bot-kpi"><span>${L('Bot Balance','Robotsaldo')}</span><strong class="number">${eq}</strong><small class="number">${L('Available cash','Ledig kontant')}: ${sum?money(sum.cashUsd.toFixed(0),'USD'):money(String(cryptoBotForm.initialCash),'USD')}</small></div>
        <div class="pt-bot-kpi"><span>${L('Total Return','Total avkastning')}</span><strong class="number ${retTone}">${ret>=0?'+':''}${terminalPercent(ret)}%</strong><small class="number">${L('Banked profit','Realisert')}: ${sum?`${sum.realizedPnlUsd>=0?'+':''}${money(sum.realizedPnlUsd.toFixed(2),'USD')}`:'$0.00'}</small></div>
        <div class="pt-bot-kpi"><span>${L('Win Rate & Edge','Treffprosent')}</span><strong class="number">${sum?.winRatePct!=null?terminalPercent(sum.winRatePct)+'%':'—'} ${sum?.profitFactor!=null?`· ${decimal(String(sum.profitFactor))} PF`:''}</strong><small>${L('Sharpe / Sortino','Sharpe / Sortino')}: <span class="number">${sum?.sharpe!=null?decimal(String(sum.sharpe)):'—'} / ${sum?.sortino!=null?decimal(String(sum.sortino)):'—'}</span></small></div>
        <div class="pt-bot-kpi"><span>${L('Safety Protection','Sikkerhetsvern')}</span><strong class="number ${sum&&sum.maxDrawdownPct>=(bot?.config?.maxDrawdownPct||12)*0.7?'negative':''}">${sum?terminalPercent(sum.maxDrawdownPct)+'%':'0.0%'} ${L('drop','fall')}</strong><small>${L('Auto-pauses at','Pauser ved')} ${bot?.config?.maxDrawdownPct||cryptoBotForm.maxDrawdownPct}% · ${sum?sum.partialTps:0} ${L('profit locks','gevinstlås')}</small></div>
      </div>
      ${intelStrip}
      ${posBars}
    </section>

    <div class="pt-bot-tabs panel" role="tablist" aria-label="${L('Bot workspace sections','Bot-seksjoner')}">
      ${subTabs.map(([id,label,meta])=>`<button type="button" role="tab" class="pt-bot-tab-btn${tab===id?' is-active':''}" data-product="bot-studio-tab" data-tab="${id}" aria-selected="${tab===id}"><span>${label}</span>${meta}</button>`).join('')}
    </div>

    <div class="pt-bot-pane" data-pane="setup">
      <div class="pt-bot-setup-layout">
        <section class="panel pt-bot-strategies-col">
          <div class="panel-heading"><h2>${L('Pick a strategy','Velg en strategi')}</h2><span class="muted tiny">${L('Plain-English goals · Institutional quant rules inside','Klare mål · Institusjonelle regler under panseret')}</span></div>
          <div class="pt-bot-presets-v2">${presetCards}</div>
        </section>
        <aside class="panel pt-bot-config-col">
          <div class="panel-heading"><h2>${L('Configure & launch','Tilpass og start')}</h2><span class="badge">${esc(activePreset.name)}</span></div>
          <div class="pt-bot-config-stack">
            <label class="pt-bot-cfg-group"><span>${L('What should the bot trade?','Hva skal roboten handle?')}</span><select data-bot-field="pair"><option value="AUTO" ${cryptoBotForm.pair==='AUTO'?'selected':''}>${L('Auto · Pick best of Top 8 Crypto','Auto · Velg beste av topp 8 krypto')}</option>${CRYPTO_CATALOG.map(c=>`<option value="${esc(c.pair)}" ${cryptoBotForm.pair===c.pair?'selected':''}>${esc(c.pair)} · ${esc(c.name)}</option>`).join('')}</select></label>
            <div class="pt-bot-cfg-group"><span>${L('Starting paper balance','Startkapital (papir)')}</span><div class="pt-bot-pills" role="group">${[10000,25000,50000,100000].map(cap=>`<button type="button" class="pt-bot-chip${cryptoBotForm.initialCash===cap?' is-active':''}" data-product="crypto-bot-capital" data-capital="${cap}">$${cap/1000}k</button>`).join('')}</div></div>
            ${isAdvancedMode()?`
            ${cryptoBotForm.pair==='AUTO'?`<div class="pt-bot-cfg-group"><span>${L('Max simultaneous trades','Maks samtidige handler')}</span><div class="pt-bot-pills" role="group">${[1,2,3].map(n=>`<button type="button" class="pt-bot-chip${(cryptoBotForm.maxPositions||2)===n?' is-active':''}" data-product="crypto-bot-slots" data-slots="${n}">${n} ${n===1?L('coin','mynt'):L('coins','mynter')}</button>`).join('')}</div></div>`:''}
            <div class="pt-bot-cfg-group"><span>${L('Decision speed (candle interval)','Sjekkhastighet (tidsramme)')}</span><div class="pt-bot-pills" role="group">${[['5m',L('5m · Fast','5m · Rask')],['15m',L('15m · Balanced','15m · Balansert')],['1h',L('1h · Steady','1t · Rolig')]].map(([iv,lbl])=>`<button type="button" class="pt-bot-chip${cryptoBotForm.interval===iv?' is-active':''}" data-product="crypto-bot-interval" data-interval="${iv}">${lbl}</button>`).join('')}</div></div>
            <div class="pt-bot-cfg-group"><span>${L('Risk per trade','Risiko per handel')}</span><div class="pt-bot-pills" role="group">${[[50,'0.5%'],[75,'0.75%'],[100,'1.0%'],[150,'1.5%']].map(([bps,lbl])=>`<button type="button" class="pt-bot-chip${cryptoBotForm.riskBps===bps?' is-active':''}" data-product="crypto-bot-risk" data-risk="${bps}">${lbl}</button>`).join('')}</div></div>
            <div class="pt-bot-cfg-group"><span>${L('Emergency safety stop (max total loss)','Sikkerhetsstopp (maks totalt tap)')}</span><div class="pt-bot-pills" role="group">${[8,12,15].map(dd=>`<button type="button" class="pt-bot-chip${cryptoBotForm.maxDrawdownPct===dd?' is-active':''}" data-product="crypto-bot-dd" data-dd="${dd}">${dd}%</button>`).join('')}</div></div>
            <details class="pt-bot-adv-rules">
              <summary>${L('How this strategy works (Advanced rules)','Slik virker strategien (Avanserte regler)')}</summary>
              <ul class="pt-bot-preset-rules">${activePreset.rules.map(r=>`<li>${esc(r)}</li>`).join('')}</ul>
              <small class="pt-bot-preset-lineage">${esc(activePreset.lineage)}</small>
            </details>`:`
            <details class="pt-bot-adv-rules">
              <summary>${L('Fine-tune speed, risk & strategy rules','Tilpass hastighet, risiko og regler')}</summary>
              <div class="pt-bot-adv-stack">
                ${cryptoBotForm.pair==='AUTO'?`<div class="pt-bot-cfg-group"><span>${L('Max simultaneous trades','Maks samtidige handler')}</span><div class="pt-bot-pills" role="group">${[1,2,3].map(n=>`<button type="button" class="pt-bot-chip${(cryptoBotForm.maxPositions||2)===n?' is-active':''}" data-product="crypto-bot-slots" data-slots="${n}">${n} ${n===1?L('coin','mynt'):L('coins','mynter')}</button>`).join('')}</div></div>`:''}
                <div class="pt-bot-cfg-group"><span>${L('Decision speed','Sjekkhastighet')}</span><div class="pt-bot-pills" role="group">${[['5m',L('5m · Fast','5m · Rask')],['15m',L('15m · Balanced','15m · Balansert')],['1h',L('1h · Steady','1t · Rolig')]].map(([iv,lbl])=>`<button type="button" class="pt-bot-chip${cryptoBotForm.interval===iv?' is-active':''}" data-product="crypto-bot-interval" data-interval="${iv}">${lbl}</button>`).join('')}</div></div>
                <div class="pt-bot-cfg-group"><span>${L('Risk per trade','Risiko per handel')}</span><div class="pt-bot-pills" role="group">${[[50,'0.5%'],[75,'0.75%'],[100,'1.0%'],[150,'1.5%']].map(([bps,lbl])=>`<button type="button" class="pt-bot-chip${cryptoBotForm.riskBps===bps?' is-active':''}" data-product="crypto-bot-risk" data-risk="${bps}">${lbl}</button>`).join('')}</div></div>
                <div class="pt-bot-cfg-group"><span>${L('Emergency safety stop','Sikkerhetsstopp')}</span><div class="pt-bot-pills" role="group">${[8,12,15].map(dd=>`<button type="button" class="pt-bot-chip${cryptoBotForm.maxDrawdownPct===dd?' is-active':''}" data-product="crypto-bot-dd" data-dd="${dd}">${dd}%</button>`).join('')}</div></div>
                <ul class="pt-bot-preset-rules">${activePreset.rules.map(r=>`<li>${esc(r)}</li>`).join('')}</ul>
              </div>
            </details>`}
            <div class="pt-bot-cfg-launch">
              ${running?terminalButton(L('Stop Bot','Stopp robot'),'crypto-bot-stop','player-stop','pt-btn-danger',cryptoBotBusy?'disabled':''):terminalButton(L('Activate Crypto Bot','Aktiver kryptorobot'),'crypto-bot-start','player-play','primary pt-bot-activate-btn',cryptoBotBusy?'disabled':'')}
            </div>
          </div>
        </aside>
      </div>
    </div>

    <div class="pt-bot-pane" data-pane="scanner">
      <section class="panel"><div class="panel-heading"><h2>${L('Live Top-8 Crypto Market Radar','Direkte topp-8 markedsradar')}</h2><span class="muted tiny">${esc(bot?.lastScan?.at?`${L('Updated','Oppdatert')} ${date(bot.lastScan.at)}`:L('Scans every 5 minutes 24/7','Skanner hvert 5. minutt 24/7'))}</span></div><div class="p-panel-body">${scannerStrip}</div></section>
    </div>

    <div class="pt-bot-pane" data-pane="backtest">
      <section class="panel"><div class="panel-heading"><h2>${L('Backtest Lab · Live Strategy Comparison','Tilbaketest · Direkte sammenligning')}</h2>${terminalButton(cryptoBotBusy?L('Running…','Kjører…'):L('Compare All 6 Bots Live','Sammenlign alle 6 direkte'),'crypto-bot-backtest','refresh','',cryptoBotBusy?'disabled':'')}</div><div class="p-panel-body">${btSection}</div></section>
    </div>

    <div class="pt-bot-pane" data-pane="activity">
      <div class="pt-workspace-grid pt-bot-activity-grid">
        <section class="panel"><div class="panel-heading"><h2>${L('Automated Trade Fills','Automatiske utførelser')}</h2><span class="badge">${fills.length}</span></div><div class="p-panel-body">${fills.length?`<div class="table-wrap"><table class="watch-table"><thead><tr><th>${L('Time','Tid')}</th><th>${L('Pair','Par')}</th><th>${L('Side','Side')}</th><th>${L('Reason','Årsak')}</th><th class="right">${L('Price','Kurs')}</th><th class="right">P&amp;L</th></tr></thead><tbody>${fills.slice(0,20).map(f=>`<tr><td class="number">${esc(date(f.barTime))}</td><td><strong>${esc(f.pair)}</strong></td><td class="${f.side==='buy'?'positive':'negative'}">${f.side==='buy'?L('BUY','KJØP'):L('SELL','SALG')}</td><td><span class="badge">${esc(f.reason)}</span></td><td class="right number">$${cryptoPriceText(f.price)}</td><td class="right number ${f.realizedPnlUsd>0?'positive':f.realizedPnlUsd<0?'negative':''}">${f.realizedPnlUsd!=null?`${f.realizedPnlUsd>=0?'+':''}${money(f.realizedPnlUsd.toFixed(2),'USD')}`:'—'}</td></tr>`).join('')}</tbody></table></div>`:`<p class="p-meta">${L('No trades yet. Activate the bot and trades will appear here automatically with entry price, safety stop, and realized profit.','Ingen handler ennå. Aktiver roboten så vises utførte handler her automatisk.')}</p>`}</div></section>
        <section class="panel"><div class="panel-heading"><h2>${L('24/7 Activity Log','24/7 Aktivitetslogg')}</h2><span class="muted tiny">${bot?.lastEvaluatedAt?`${L('Last check','Sist sjekket')} ${esc(date(bot.lastEvaluatedAt))}`:L('Waiting','Venter')}</span></div><div class="p-panel-body">${logEvents.length?`<ul class="pt-bot-log">${logEvents.slice(0,15).map(ev=>`<li class="pt-bot-log-${esc(ev.type||'info')}"><time class="number">${esc(date(ev.at))}</time><span>${esc(ev.message)}</span></li>`).join('')}</ul>`:`<p class="p-meta">${L('Once running, every market check, safety pause, buy, partial profit lock, and trailing stop exit is logged here.','Når roboten kjører, logges hver markedssjekk, kjøp og gevinstlås her.')}</p>`}</div></section>
      </div>
    </div>
  </div>`;
}
function refreshCryptoBotSurfaces(force=false){
  if(!root||!isTerminal()||surface!=='workspace'||terminalMode!=='provider')return;
  const pill=el('.pt-modebar .pt-bot-pill',root);
  if(pill){
    const nextHtml=terminalBotPill();
    if(nextHtml&&pill.outerHTML!==nextHtml)pill.outerHTML=nextHtml;
  }
  const topnav=el('.pt-topnav',root);
  if(topnav){const nextNav=parseHtmlNode(terminalTopNav());if(topnav.outerHTML!==nextNav.outerHTML)topnav.replaceWith(nextNav);}
  for(const navBadge of root.querySelectorAll('.sidebar .pt-nav-bot-badge')){
    const running=cryptoBotRunning();
    navBadge.textContent=running?'ON':'';
    navBadge.classList.toggle('is-running',running);
  }
  const activeTag=document.activeElement?.tagName||'';
  const editingField=/^(INPUT|SELECT|TEXTAREA)$/.test(activeTag);
  if(terminalView==='overview'){
    const eng=el('.pt-engine',root);
    if(eng&&(force||!eng.contains(document.activeElement)||!editingField)){
      const nextHtml=deskWidget(eng.dataset.deskWidget||'engine',terminalEnginePanel());
      if(eng.outerHTML!==nextHtml)eng.outerHTML=nextHtml;
    }
    patchHoldingsWidget();
  }else if(terminalView==='bots'){
    const studio=el('.pt-bot-studio',root);
    if(studio&&(force||!studio.contains(document.activeElement)||!editingField)){
      const nextHtml=cryptoBotStudioPanel();
      if(studio.outerHTML!==nextHtml)studio.outerHTML=nextHtml;
    }else if(!studio&&!dialog?.open)swapTerminalView();
  }
}
async function loadCryptoBot(version=sessionVersion){
  if(!pro()||terminalMode!=='provider')return;
  lastCryptoBotSync=Date.now();
  try{
    const data=await api('product-crypto',{params:{operation:'bot_state'}});
    if(version!==sessionVersion||terminalMode!=='provider')return;
    cryptoBotState=data.bot?{...data.bot,presets:data.presets||CRYPTO_BOT_PRESETS_UI}:null;
    if(cryptoBotState?.status==='running'){
      cryptoBotForm={
        strategy:cryptoBotState.strategy||cryptoBotForm.strategy,
        pair:cryptoBotState.pair||cryptoBotForm.pair,
        interval:cryptoBotState.interval||cryptoBotForm.interval,
        initialCash:cryptoBotState.config?.initialCash||cryptoBotForm.initialCash,
        riskBps:cryptoBotState.config?.riskBps||cryptoBotForm.riskBps,
        maxExposurePct:cryptoBotState.config?.maxExposurePct||cryptoBotForm.maxExposurePct,
        maxDrawdownPct:cryptoBotState.config?.maxDrawdownPct||cryptoBotForm.maxDrawdownPct,
        maxPositions:cryptoBotState.config?.maxPositions||cryptoBotForm.maxPositions||2,
      };
    }
    refreshCryptoBotSurfaces();
  }catch{}
}
async function cryptoBotStart(overrides={}){
  if(!pro()||terminalMode!=='provider'||cryptoBotBusy)return;
  cryptoBotBusy=true;
  refreshCryptoBotSurfaces(true);
  try{
    const cfg={...cryptoBotForm,...overrides};
    cryptoBotForm=cfg;
    const res=await post('product-crypto',{
      operation:'bot_start',
      strategy:cfg.strategy,
      pair:cfg.pair,
      interval:cfg.interval,
      paperOnly:true,
      config:{
        initialCash:cfg.initialCash,
        riskBps:cfg.riskBps,
        maxExposurePct:cfg.maxExposurePct,
        maxDrawdownPct:cfg.maxDrawdownPct,
        maxPositions:cfg.pair==='AUTO'?(cfg.maxPositions||2):1,
        feeBps:10,
        slippageBps:5,
      },
    });
    cryptoBotState=res.bot?{...res.bot,presets:res.presets||CRYPTO_BOT_PRESETS_UI}:cryptoBotState;
    lastCryptoBotSync=Date.now();
    notify(`${L('Activated','Aktiverte')} ${cryptoBotPresetFor(cfg.strategy).name} (${cfg.pair==='AUTO'?`AUTO Top 8 · ${cfg.maxPositions||2}×`:cfg.pair} · ${cfg.interval}) — 24/7 ${L('quant engine live','quant-motor aktiv')}.`);
  }finally{
    cryptoBotBusy=false;
    refreshCryptoBotSurfaces(true);
  }
}
async function cryptoBotStop(closePosition=false){
  if(!pro()||terminalMode!=='provider'||cryptoBotBusy)return;
  cryptoBotBusy=true;
  refreshCryptoBotSurfaces(true);
  try{
    const res=await post('product-crypto',{operation:'bot_stop',closePosition});
    cryptoBotState=res.bot?{...res.bot,presets:cryptoBotState?.presets||CRYPTO_BOT_PRESETS_UI}:cryptoBotState;
    notify(closePosition?L('Automated crypto bot stopped and open position closed.','Automatisk kryptorobot stanset og åpen posisjon lukket.'):L('Automated crypto bot paused.','Automatisk kryptorobot satt på pause.'));
  }finally{
    cryptoBotBusy=false;
    refreshCryptoBotSurfaces(true);
  }
}
async function cryptoBotTick(){
  if(!pro()||terminalMode!=='provider'||cryptoBotBusy)return;
  cryptoBotBusy=true;
  refreshCryptoBotSurfaces(true);
  try{
    const res=await post('product-crypto',{operation:'bot_tick'});
    cryptoBotState=res.bot?{...res.bot,presets:cryptoBotState?.presets||CRYPTO_BOT_PRESETS_UI}:cryptoBotState;
    lastCryptoBotSync=Date.now();
    notify(res.advancedBars>0?`${L('Evaluated','Evaluerte')} ${res.advancedBars} ${L('new candle(s)','nye lysestaker')} · ${res.newFills?.length||0} ${L('fill(s)','utførelser')}.`:L('Bot is synced with the latest completed candle.','Roboten er synkronisert med siste lukkede lysestake.'));
  }finally{
    cryptoBotBusy=false;
    refreshCryptoBotSurfaces(true);
  }
}
async function cryptoBotRunBacktest(){
  if(!pro()||terminalMode!=='provider'||cryptoBotBusy)return;
  botStudioTab='backtest';
  cryptoBotBusy=true;
  refreshCryptoBotSurfaces(true);
  try{
    const res=await post('product-crypto',{
      operation:'bot_backtest',
      pair:cryptoBotForm.pair,
      interval:cryptoBotForm.interval,
      config:{
        initialCash:cryptoBotForm.initialCash,
        riskBps:cryptoBotForm.riskBps,
        maxExposurePct:cryptoBotForm.maxExposurePct,
        maxDrawdownPct:cryptoBotForm.maxDrawdownPct,
        maxPositions:cryptoBotForm.pair==='AUTO'?(cryptoBotForm.maxPositions||2):1,
        feeBps:10,
        slippageBps:5,
      },
    });
    cryptoBotBacktest=res;
    notify(`${L('Compared all 6 bots on','Sammenlignet alle 6 roboter på')} ${res.pair} (${res.interval}) — #1: ${cryptoBotPresetFor(res.recommendedStrategy).name}`);
  }finally{
    cryptoBotBusy=false;
    refreshCryptoBotSurfaces(true);
  }
}
async function cryptoBotReset(){
  if(!pro()||terminalMode!=='provider'||cryptoBotBusy)return;
  cryptoBotBusy=true;
  refreshCryptoBotSurfaces(true);
  try{
    const res=await post('product-crypto',{operation:'bot_reset'});
    cryptoBotState=res.bot?{...res.bot,presets:cryptoBotState?.presets||CRYPTO_BOT_PRESETS_UI}:cryptoBotState;
    notify(L('Automated crypto bot ledger reset.','Kryptorobotens regnskap er nullstilt.'));
  }finally{
    cryptoBotBusy=false;
    refreshCryptoBotSurfaces(true);
  }
}
function terminalSignalPanel(){
  const sample=terminalMode==='sample',signals=sample?(sampleState?.signals||[]):[],s=[...signals].reverse().find(item=>item.symbol===selectedInstrument?.symbol)||null;
  const m=chartMarket(),activeRes=(terminalView==='crypto'||(terminalView==='overview'&&overviewAssetKind==='crypto'))?cryptoResolution:resolution;
  const keys={'1m':'bars','5m':'bars5m','15m':'bars15m','1h':'bars1h','4h':'bars4h','1d':'bars1d'};
  const rawBars=m?.[keys[activeRes]]||m?.bars||[];
  const conf=rawBars.length>=20?computeMultiTimeframeConfluence(rawBars,{priceScale:m?.priceScale||100,thetaCloud:chart?.thetaCloud||null}):null;
  const fmtP=v=>{if(v==null||!Number.isFinite(v))return '—';return v>=1000?decimal(v.toFixed(2)):v<10?v.toFixed(3):decimal(v.toFixed(2));};
  const toneCls=conf?(conf.score>=58?'positive':conf.score<=42?'negative':''):'';
  return `<section class="panel pt-signal"><div class="panel-heading"><h2>${terminalIcon('activity')}${L('Quant Confluence & Signals','Kvant-konfluens og signaler')}</h2><span class="badge ${toneCls}">${conf?esc(conf.regime):s?date(s.time):'—'}</span></div>${conf?`<div class="pt-quant-matrix">
    <div class="pt-qm-head">
      <div class="pt-qm-score-wrap">
        <span class="muted tiny">${L('Composite Edge','Samlet styrke')} (${esc(m?.symbol||selectedInstrument?.symbol||'—')})</span>
        <strong class="number pt-qm-score ${toneCls}">${conf.score}<span>/100</span></strong>
      </div>
      <progress class="pt-qm-meter" max="100" value="${conf.score}" aria-label="${L('Composite quant edge score','Samlet kvant-poengsum')}"></progress>
    </div>
    <div class="pt-qm-horizons">
      ${conf.horizons.map(h=>`<div class="pt-qm-h"><span>${esc(h.label)}</span><strong class="number ${h.bias==='bull'?'positive':'negative'}">${h.deltaPct>=0?'+':''}${h.deltaPct.toFixed(2)}%</strong></div>`).join('')}
    </div>
    <div class="pt-qm-stats number">
      <div><span>RSI(14)</span><strong class="${conf.rsi!=null&&conf.rsi>=68?'positive':conf.rsi!=null&&conf.rsi<=32?'negative':''}">${conf.rsi!=null?conf.rsi.toFixed(1):'—'}</strong></div>
      <div><span>VWAP Z</span><strong class="${conf.vwapZ>0?'positive':conf.vwapZ<0?'negative':''}">${conf.vwapZ>=0?'+':''}${conf.vwapZ.toFixed(2)}σ</strong></div>
      <div><span>RVOL</span><strong>${conf.rvol.toFixed(2)}x</strong></div>
      <div><span>ATR(14)</span><strong>${conf.atrPct!=null?conf.atrPct.toFixed(2)+'%':'—'}</strong></div>
      <div><span>${L('Support','Støtte')}</span><strong>${fmtP(conf.support)}</strong></div>
      <div><span>${L('Resistance','Motstand')}</span><strong>${fmtP(conf.resistance)}</strong></div>
    </div>
    <div class="pt-qm-foot">
      <span class="muted tiny">${conf.squeeze?L('Bollinger squeeze active · Breakout watch','Bollinger-skvis aktiv · Bruddovervåkning'):L('Live technical math on visible bars','Direkte teknisk beregning på kursstolper')}</span>
      ${conf.thetaProb!=null?`<span class="badge">${L('θ Cloud','θ-sky')} ${conf.thetaProb}% ${conf.thetaDir==='long'?'UP':conf.thetaDir==='short'?'DOWN':'FLAT'}</span>`:''}
    </div>
  </div>`:s?`<div class="signal-content"><div><strong>${esc(s.symbol)} · ${esc(s.decision||'')}</strong>${[[L('Reference','Referanse'),s.priceMinor!==undefined?money(String(s.priceMinor/100),'USD'):'—'],[L('Quantity','Antall'),s.quantity??'—'],[L('Target','Mål'),s.takeProfitMinor?money(String(s.takeProfitMinor/100),'USD'):'—'],[L('Stop','Stopp'),s.stopLossMinor?money(String(s.stopLossMinor/100),'USD'):'—']].map(([label,value])=>`<div class="signal-price-row"><span>${label}</span><span class="number">${value}</span></div>`).join('')}</div><div class="signal-rules">${(s.conditions||[]).filter(item=>item.enabled!==false).slice(0,4).map(item=>`<div class="signal-condition">${terminalIcon(item.met?'circle-check':'info-circle')}<span>${esc(item.label||item.id)}</span></div>`).join('')}<small class="muted">${L('Fixed sample evidence','Fast eksempelgrunnlag')}</small></div></div>`:`<div class="pt-compact-empty"><strong>${L('Awaiting candle series','Venter på kursserie')}</strong><p>${L('Select any live stock or 24/7 crypto pair to compute real-time confluence, RSI, VWAP Z-score and structure levels.','Velg en aksje eller et 24/7 kryptopar for direkte konfluens, RSI, VWAP og nivåer.')}</p>${terminalButton(L('Open research','Åpne analyse'),'terminal-view','file-search','',`data-view="research"`)}</div>`}</section>`;
}
function terminalRiskPanel(){const sample=terminalMode==='sample',c=sample?null:currentConnection(),risk=c?.risk,sr=sample?sampleState?.risk:null,a=sample?sampleState?.account:null;const sampleRows=sr&&a?[[L('Portfolio exposure','Porteføljeeksponering'),a.equityMinor?Math.max(0,(a.equityMinor-a.cashMinor)/a.equityMinor*100):0],[L('Daily loss limit used','Daglig tapsgrense brukt'),sr.maxDailyLossMinor?Math.min(100,Math.max(0,-sr.dailyPnlMinor/sr.maxDailyLossMinor*100)):0],[L('Max. position size','Maks. posisjonsstørrelse'),sr.maxPositionBps/100]]:[];return `<section class="panel pt-risk"><div class="panel-heading"><h2>${terminalIcon('shield-check')}${L('Risk management','Risikostyring')}</h2>${sample?'':terminalIconButton(L('Broker and risk settings','Megler og risikoinnstillinger'),'broker','settings')}</div>${sample?`<div class="risk-lines">${sampleRows.map(([label,value])=>`<div class="risk-line"><span>${label}</span><progress class="risk-progress" max="100" value="${Math.min(100,Math.max(0,value))}" aria-label="${label}"></progress><span class="number">${terminalPercent(value)}%</span></div>`).join('')||`<p class="p-meta">${L('No sample risk values','Ingen eksempelrisikoverdier')}</p>`}</div><div class="risk-footer">${terminalIcon('info-circle')}${L('Sample account limits · read-only','Eksempelkontoens grenser · skrivebeskyttet')}</div>`:`<div class="pt-risk-values">${[[L('Max. order value','Maks. ordreverdi'),risk?.maxOrderNotional],[L('Max. position value','Maks. posisjonsverdi'),risk?.maxPositionNotional],[L('Daily loss limit','Daglig tapsgrense'),risk?.maxDailyLoss]].map(([label,value])=>`<div><span>${label}</span><strong class="number">${value!==undefined?money(value,'USD'):'—'}</strong></div>`).join('')}<div><span>${L('Orders per day','Ordrer per dag')}</span><strong class="number">${risk?.maxOrdersPerDay??'—'}</strong></div></div><div class="risk-footer ${risk?'':'amber'}">${terminalIcon(risk?'shield-check':'info-circle')}${risk?L('Limits checked before new orders','Grenser kontrolleres før nye ordrer'):L('Connect account and confirm limits','Koble til konto og bekreft grenser')}</div>`}</section>`;}
function terminalSamplePage(){const t=terminalTitles(),copy={pulse:L('3-column breakout, active flow & pullback radar across sample instruments.','3-kolonners utbrudd-, flyt- og tilbakefallsradar på eksempelinstrumenter.'),markets:L('Explore fixed sample instruments and their recorded price history.','Utforsk faste eksempelinstrumenter og registrert kurshistorikk.'),crypto:L('Live 24/7 multi-exchange crypto quotes and paper trading require Provider mode.','Direkte 24/7 kryptokurser og papirhandel krever leverandørmodus.'),trade:L('Inspect virtual positions and recorded orders without placing a trade.','Se virtuelle posisjoner og registrerte ordrer uten å handle.'),bots:L('See how a trading engine separates data, rules, risk and execution.','Se hvordan en handelsmotor skiller data, regler, risiko og utførelse.'),strategy:L('Read the rules used by the example replay.','Les reglene som brukes i eksempelavspillingen.'),research:L('Understand the selected instrument and the limits of this sample.','Forstå det valgte instrumentet og begrensningene i eksempelet.'),news:L('Fictional stories illustrate a source-led reading experience.','Fiktive saker viser en leseopplevelse med tydelige kilder.'),calendar:L('Fixed fictional events, shown in your local timezone.','Faste fiktive hendelser, vist i din lokale tidssone.'),analytics:L('Only recorded virtual activity contributes to these metrics.','Kun registrert virtuell aktivitet inngår i disse målene.'),reports:L('Sample account records and company history, clearly separated.','Eksempelkontoens registreringer og selskapshistorikk, tydelig adskilt.')};let body='';switch(terminalView){case'pulse':body=marketPulsePanel(true);break;case'markets':body=`<div class="p-stack"><div class="pt-market-page">${marketListPanel()}${productionChartPanel()}</div>${overviewScreenerPanel(true)}</div>`;break;case'crypto':body=panel(L('Live 24/7 Crypto','Direkte 24/7 krypto'),`<div class="pt-empty"><h2>${L('Switch to Provider mode for live crypto','Bytt til leverandørmodus for direkte krypto')}</h2><p>${L('Consolidated live 24/7 crypto candlestick charts and paper spot trading run on Nortivo’s Engine in Provider mode.','Konsoliderte 24/7 lysestakegrafer og papirhandel for krypto kjører på Nortivos motor i leverandørmodus.')}</p>${button(L('Use provider data','Bruk leverandørdata'),'mode-provider','primary')}</div>`);break;case'trade':body=`<div class="pt-reading-layout"><div class="p-stack">${productionChartPanel()}${terminalPositionsPanel(true)}</div><aside class="p-stack">${panel(L('Recorded sample orders','Registrerte eksempelordrer'),sampleOrdersTable())}${terminalRiskPanel()}</aside></div>`;break;case'bots':body=`<div class="pt-workspace-grid">${terminalEnginePanel()}${panel(L('Execution model','Utførelsesmodell'),`<dl class="p-detail"><div><dt>${L('Mode','Modus')}</dt><dd>${L('Read-only replay','Skrivebeskyttet avspilling')}</dd></div><div><dt>${L('Broker connection','Meglertilkobling')}</dt><dd>${L('None','Ingen')}</dd></div></dl><p>${L('The example describes paper execution on a later eligible candle, including adverse slippage and fees. It does not reproduce real exchange liquidity.','Eksempelet beskriver papirutførelse ved et senere kvalifisert kurspunkt, med negativ kursglidning og gebyrer. Det gjenskaper ikke faktisk børslikviditet.')}</p><details><summary>${L('Model details','Modelldetaljer')}</summary><dl class="p-detail">${['fillTiming','fee','liquidity'].map(k=>`<div><dt>${esc(k==='fillTiming'?L('Fill timing','Utførelsestid'):k==='fee'?L('Fees','Gebyrer'):L('Liquidity','Likviditet'))}</dt><dd>${esc(sampleState?.executionModel?.[k]||'—')}</dd></div>`).join('')}</dl></details>`)}</div>`;break;case'strategy':body=`<div class="pt-workspace-grid">${terminalSampleStrategyPanel()}${terminalSignalPanel()}</div>`;break;case'research':body=`<div class="pt-reading-layout"><div class="p-stack">${terminalResearchContext()}${terminalSignalPanel()}</div>${panel(L('AI explanation','KI-forklaring'),`<div class="pt-empty"><h2>${L('Sample context, without a generated forecast','Eksempelgrunnlag uten en generert prognose')}</h2><p>${L('AI requests are disabled in the read-only sample. The selected instrument, candle interval and recorded rule evidence remain visible alongside this explanation. Switch to provider data to use an available AI connection.','KI-forespørsler er deaktivert i det skrivebeskyttede eksempelet. Det valgte instrumentet, kursintervallet og det registrerte regelgrunnlaget vises sammen med denne forklaringen. Bytt til leverandørdata for å bruke en tilgjengelig KI-tilkobling.')}</p>${button(L('Use provider data','Bruk leverandørdata'),'mode-provider')}</div>`)}</div>`;break;case'news':body=sampleNewsPanel();break;case'calendar':body=sampleCalendarPanel();break;case'analytics':body=`<div class="pt-workspace-grid">${terminalAnalyticsPanel(true)}${terminalRiskPanel()}</div>`;break;case'reports':body=`<div class="pt-report-grid">${terminalRecordsPanel(true)}${terminalCompanyReport()}</div>`;break;}return terminalScreen(t[terminalView],copy[terminalView]||'',body,`<span class="badge amber">${L('Read-only sample','Skrivebeskyttet eksempel')}</span>`);}
function terminalNewsPanel(){const sample=terminalMode==='sample',items=sample?(sampleState?.news||[]):news.filter(item=>!newsSymbol||item.symbols?.includes(newsSymbol));return `<section class="panel pt-terminal-news"><div class="panel-heading"><h2>${terminalIcon('news')}${L('News intelligence','Nyhetsoversikt')}</h2>${terminalIconButton(L('All news','Alle nyheter'),'terminal-view','arrow-right',`data-view="news"`)}</div><div class="news-filter"><span class="badge ${sample?'amber':''}">${sample?L('Fictional sample','Fiktivt eksempel'):items.length?rawStateName(dataState(snapshot?.readiness?.news,pro())):L('No stories','Ingen saker')}</span>${terminalButton(L('AI analysis','KI-analyse'),'focus-ai','file-search')}</div><div class="news-list">${items.slice(0,3).map(item=>`<article class="news-item"><div class="news-art">${terminalIcon(item.category==='macro'?'world':item.category==='sector'?'stack-2':'news')}</div><div>${!sample&&safeWebUrl(item.url)?`<a class="news-title" href="${esc(safeWebUrl(item.url))}" target="_blank" rel="noopener noreferrer">${esc(item.title)}</a>`:`<strong class="news-title">${esc(item.title)}</strong>`}<p class="news-time">${sample?L('Fictional','Fiktiv'):esc(item.source)} · ${date(item.publishedAt)}</p></div></article>`).join('')||`<div class="pt-compact-empty"><strong>${L('No current news feed','Ingen oppdatert nyhetsstrøm')}</strong><p>${L('Publisher news appears when a permitted source is connected.','Utgivernes nyheter vises når en tillatt kilde er tilkoblet.')}</p>${button(L('Connection status','Tilkoblingsstatus'),'integration-status')}</div>`}</div></section>`;}
function terminalCalendarPanel(){const sample=terminalMode==='sample',items=sample?sampleState?.calendar||[]:events;return `<section class="panel pt-terminal-calendar"><div class="panel-heading"><h2>${terminalIcon('calendar-event')}${L('Economic calendar','Økonomisk kalender')}</h2>${terminalButton(L('View all','Vis alle'),'terminal-view','arrow-right','',`data-view="calendar"`)}</div><div class="calendar-list">${items.slice(0,3).map(item=>`<article class="calendar-event"><time class="number">${terminalTime(item.scheduledAt||item.time)}</time><span class="country">${esc(item.country||item.currency||'')}</span><div>${esc(item.title)}<small>${sample?L('Fictional sample','Fiktivt eksempel'):esc(item.importance||'')}</small></div></article>`).join('')||`<div class="pt-compact-empty"><strong>${L('Awaiting calendar connection','Venter på kalendertilkobling')}</strong><p>${L('Scheduled events will appear with their source and local time.','Planlagte hendelser vises med kilde og lokal tid.')}</p></div>`}</div><div class="pt-calendar-source">${sample?L('Fixed fictional events','Faste fiktive hendelser'):esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}</div></section>`;}
function chartHistoryLabel(){
  const history=marketData?.history,quote=marketData?.quote;
  const source=history?.source||marketData?.source||quote?.source||L('Awaiting provider','Venter på leverandør');
  if(!marketData?.bars?.length || !history)return source;
  const asOf=history.asOf||marketData.bars.at(-1).time;
  const interval=({'1min':'1m','5min':'5m','15min':'15m','1day':'1d'})[history.interval]||history.interval;
  return [L('Candles','Kursstolper'),source,interval!==resolution?interval:null,
    formatTerminalDate(asOf,'observed'),history.stale?L('Stale history','Utdatert historikk'):null].filter(Boolean).join(' · ');
}
function terminalChartProvenance(quote, sample) {
  if(!quote)return marketData?.streamState?quoteStateLabel(marketData.streamState):L('Waiting for a quote','Venter på kurs');
  if(sample)return [L('As of','Fra')+': '+date(quote.asOf), L('Fixed fictional sample','Fast fiktivt eksempel')].join(' · ');
  if(quote.streamed)quote=normalizeStreamQuote(quote);
  const freshness=quoteStateLabel(quote.freshness);
  const book=quote.streamed && quote.bid!=null && quote.ask!=null;
  return [quote.source,quote.fallback?L('Backup','Reservekilde'):null,
    quote.streamed && quote.delayMinutes===null && quote.freshness==='market_closed'?quoteStateLabel('unverified'):null,
    (quote.streamed?'':L('As of: ','Fra: '))+formatTerminalDate(quote.asOf,'observed'),freshness,
    book?L('Bid / ask ','Kjøp / salg ')+decimal(quote.bid)+' / '+decimal(quote.ask):null,
    !quote.streamed&&quote.coverage].filter(Boolean).join(' · ');
}
function chartEmptyText(quote,symbol){
  const marketState=dataState(snapshot?.readiness?.market,pro());
  if(marketLoading&&marketState!=='unavailable')return [L('Loading chart…','Laster graf…'),L('Fetching '+symbol+' candles. You can keep using the workspace.','Henter kurspunkter for '+symbol+'. Du kan fortsatt bruke arbeidsområdet.')];
  if(!selectedInstrument)return [L('Your next decision starts here','Neste beslutning starter her'),L('Choose an instrument to open its chart, news and research in one workspace.','Velg et instrument for å samle graf, nyheter og analyse i ett arbeidsområde.')];
  if(quote?.streamed||marketData?.streamOnly)return [
    quote?L('Quote only','Kun kurs'):terminalChartProvenance(null,false),
    L('Candle history is unavailable for '+symbol+'.','Kurshistorikk er ikke tilgjengelig for '+symbol+'.')];
  if(marketState==='unavailable'){
    if(pro()&&cryptoQuotes.length>0)return [L('US Equities Closed · 24/7 Crypto Live','US-børs stengt · 24/7 Krypto direkte'),L('Equity candles for '+symbol+' resume at the next US session. Jump directly into live streaming crypto below or inspect Sample replay.','Aksjestolper for '+symbol+' starter ved neste US-økt. Hopp direkte til direkte krypto under eller utforsk Eksempelmodus.')];
    return [L('Market feed offline','Markedsstrøm frakoblet'),L('Live equity candles for '+symbol+' are unavailable right now. Explore Sample mode or switch to 24/7 Crypto.','Direkte aksjestolper for '+symbol+' er utilgjengelige akkurat nå. Prøv Eksempelmodus eller 24/7 Krypto.')];
  }
  return [L('Chart unavailable','Grafen er utilgjengelig'),L('The provider did not return a chart. Refresh or choose another instrument.','Leverandøren returnerte ingen graf. Oppdater eller velg et annet instrument.')];
}
const CRYPTO_CATALOG=Object.freeze([
  ['BTC-USD','BTC','Bitcoin'],['ETH-USD','ETH','Ethereum'],['SOL-USD','SOL','Solana'],
  ['XRP-USD','XRP','XRP'],['BNB-USD','BNB','BNB'],['ADA-USD','ADA','Cardano'],
  ['AVAX-USD','AVAX','Avalanche'],['DOGE-USD','DOGE','Dogecoin'],['LINK-USD','LINK','Chainlink'],
  ['DOT-USD','DOT','Polkadot'],['LTC-USD','LTC','Litecoin'],['BCH-USD','BCH','Bitcoin Cash'],
  ['UNI-USD','UNI','Uniswap'],['ATOM-USD','ATOM','Cosmos'],['SUI-USD','SUI','Sui'],
].map(([pair,symbol,name])=>Object.freeze({pair,symbol,name})));
function cryptoMeta(pair){return CRYPTO_CATALOG.find(item=>item.pair===pair)||{pair:pair||'BTC-USD',symbol:(pair||'BTC-USD').split('-')[0],name:(pair||'BTC-USD').split('-')[0]};}
function cryptoPriceDecimals(value){const n=Number(value);if(!Number.isFinite(n)||n<=0)return 2;if(n>=100)return 2;if(n>=1)return 3;if(n>=0.01)return 4;return 6;}
function cryptoPriceText(value){const n=Number(value);if(!Number.isFinite(n)||n<=0)return '—';return decimalText(n.toFixed(cryptoPriceDecimals(n)),locale,cryptoPriceDecimals(n));}
function cryptoQuoteFor(pair){return (cryptoChartData?.pair===pair&&cryptoChartData.quote)||cryptoQuotes.find(item=>item.pair===pair)||null;}
function cryptoChartMarket(){
  if(!cryptoChartData?.bars?.length)return null;
  const meta=cryptoMeta(cryptoChartData.pair),q=cryptoChartData.quote||cryptoQuoteFor(cryptoChartData.pair);
  const bars=terminalChartBars(cryptoChartData.bars);
  const series=({'1m':'bars','5m':'bars5m','15m':'bars15m','1h':'bars1h','4h':'bars4h','1d':'bars1d'})[cryptoResolution]||'bars';
  const refPrice=Number(q?.price??cryptoChartData.bars.at(-1).close);
  return {symbol:meta.pair,currency:'USD',priceScale:100000000,priceDecimals:cryptoPriceDecimals(refPrice),name:meta.name,
    quote:q&&Number.isFinite(Number(q.price))?{priceMinor:Number(q.price)*100000000,bidMinor:Number.isFinite(Number(q.bid))&&Number(q.bid)>0?Number(q.bid)*100000000:null,askMinor:Number.isFinite(Number(q.ask))&&Number(q.ask)>0?Number(q.ask)*100000000:null,asOf:q.asOf,streamed:true}:null,
    bars,[series]:bars};
}
function cryptoProvenanceText(q){
  if(!q)return L('24/7 consolidated crypto · Nortivo’s Engine (Coinbase · Kraken · Binance)','24/7 konsolidert krypto · Nortivos motor (Coinbase · Kraken · Binance)');
  const bits=[q.source||"Nortivo's Engine (Consolidated Crypto)"];
  if(q.bid&&q.ask)bits.push(`${L('Bid','Kjøp')} ${cryptoPriceText(q.bid)} / ${L('Ask','Salg')} ${cryptoPriceText(q.ask)}`);
  if(q.spreadBps!=null)bits.push(`${decimal(Number(q.spreadBps).toFixed(1))} bps`);
  if(q.venueCount)bits.push(`${q.venueCount} ${L('venues','børser')}`);
  if(q.asOf)bits.push(`${L('As of','Per')}: ${date(q.asOf)}`);
  return bits.join(' · ');
}
function terminalCryptoWidget(){
  const sample=terminalMode==='sample',top=CRYPTO_CATALOG.slice(0,6);
  return `<section class="panel pt-crypto-widget"><div class="panel-heading"><h2>${terminalIcon('chart-candle')}${L('Crypto markets','Kryptomarkeder')}</h2><div class="heading-actions"><span class="badge ${sample?'amber':'positive'}">${sample?L('Provider only','Kun leverandør'):L('24/7 Live','24/7 Direkte')}</span>${terminalIconButton(L('Open Crypto desk','Åpne kryptoseksjonen'),'terminal-view','arrow-right',`data-view="crypto"`)}</div></div><div class="table-wrap"><table class="watch-table"><thead><tr><th>${L('Pair','Par')}</th><th class="right">${L('Price','Kurs')}</th><th class="right">24h %</th></tr></thead><tbody>${top.map(item=>{const q=!sample?cryptoQuoteFor(item.pair):null,chg=q?.change24hPct;return `<tr data-product="crypto-select" data-pair="${esc(item.pair)}" data-crypto-row="${esc(item.pair)}" class="${cryptoSelectedPair===item.pair?'selected':''}"><td>${terminalButton(`${terminalCryptoGlyph(item.symbol)}<strong>${esc(item.symbol)}</strong><span class="muted"> ${esc(item.name)}</span>`,'crypto-select','','pt-watch-symbol',`data-pair="${esc(item.pair)}"`)}</td><td class="right number" data-crypto-price>${q?cryptoPriceText(q.price):'—'}</td><td class="right number ${chg>0?'positive':chg<0?'negative':''}" data-crypto-chg>${chg!=null?`${chg>0?'+':''}${terminalPercent(chg)}%`:'—'}</td></tr>`;}).join('')}</tbody></table></div><div class="pt-watch-footer"><span>${sample?L('Switch to Provider mode for live crypto','Bytt til leverandørmodus for direkte krypto'):L('Coinbase · Kraken · Binance NBBO','Coinbase · Kraken · Binance NBBO')}</span>${terminalButton(L('Trade crypto','Handle krypto'),'terminal-view','activity','',`data-view="crypto"`)}</div></section>`;
}
function cryptoMarketsPanel(){
  return `<section class="panel pt-watchlist pt-crypto-list"><div class="panel-heading"><h2>${L('Crypto markets','Kryptomarkeder')}</h2><span class="badge positive">24/7</span></div><div class="pt-crypto-filter-wrap"><input type="search" class="pt-crypto-filter" data-crypto-filter placeholder="${L('Filter pairs…','Filtrer par…')}" aria-label="${L('Filter crypto pairs','Filtrer kryptopar')}" autocomplete="off"></div><div class="table-wrap"><table class="watch-table"><thead><tr><th>${L('Pair','Par')}</th><th class="pt-w-spark-col">${L('Trend','Trend')}</th><th class="right">${L('Price','Kurs')}</th><th class="right">24h</th></tr></thead><tbody>${CRYPTO_CATALOG.map(item=>{const q=cryptoQuoteFor(item.pair),chg=q?.change24hPct,tone=chg>0?'positive':chg<0?'negative':'flat',cachedBars=cryptoChartCache.get(`${item.pair}|5m`)?.data?.bars;return `<tr data-product="crypto-select" data-pair="${esc(item.pair)}" data-crypto-row="${esc(item.pair)}" data-filter-text="${esc((item.symbol+' '+item.name).toLowerCase())}" class="${cryptoSelectedPair===item.pair?'selected':''}"><td>${terminalButton(`${terminalCryptoGlyph(item.symbol)}<span class="pt-w-name"><b>${esc(item.symbol)}</b><small>${esc(item.name)}</small></span>`,'crypto-select','','pt-watch-symbol',`data-pair="${esc(item.pair)}" title="${esc(item.name)}"`)}</td><td class="pt-w-spark-col">${watchMiniSparkSvg(cachedBars,chg,item.pair)}</td><td class="right number" data-crypto-price>${q?cryptoPriceText(q.price):'—'}</td><td class="right number"><span class="pt-chg-pill ${tone}" data-crypto-chg>${chg!=null?`${chg>0?'+':''}${terminalPercent(chg)}%`:'—'}</span></td></tr>`;}).join('')}</tbody></table></div><div class="pt-watch-footer"><span>${L('15 live pairs · Multi-exchange feed','15 direkte par · Flerbørs-strøm')}</span></div></section>`;
}
function chartProDrawBar(hasMarket){
  if(!hasMarket)return '';
  const drawCnt=chart?.drawings?.length||0;
  return `<div class="pt-pro-draw-bar" role="group" aria-label="${L('Chart drawing tools','Tegneverktøy')}">
    <button type="button" class="pt-draw-btn${chartDrawRailOpen?' is-active':''}" data-product="toggle-draw-rail" aria-pressed="${chartDrawRailOpen}" title="${L('Toggle drawing rail ([)','Vis/skjul tegnelinje ([)')}">${L('Tools','Verktøy')}${drawCnt?` (${drawCnt})`:''}</button>
    <button type="button" class="pt-draw-btn" data-product="chart-export-png" title="${L('Download Retina PNG snapshot','Last ned PNG-bilde')}">PNG</button>
  </div>`;
}
function drawRailIcon(kind){
  const paths={
    crosshair:'<path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><circle cx="12" cy="12" r="2.2"/>',
    hline:'<path d="M3 12h18"/><circle cx="12" cy="12" r="2"/>',
    trend:'<path d="M4 18 20 6"/><circle cx="5.5" cy="17" r="1.8"/><circle cx="18.5" cy="7" r="1.8"/>',
    fib:'<path d="M4 6h16M4 11h16M4 16h16M4 20h10"/>',
    magnet:'<path d="M6 4v7a6 6 0 0 0 12 0V4"/><path d="M6 8h3M15 8h3"/>',
    eye:'<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.5"/>',
    eyeOff:'<path d="M3 3l18 18"/><path d="M10.6 10.6a2.5 2.5 0 0 0 3.5 3.5"/><path d="M6.7 6.7C4.2 8.2 2.5 12 2.5 12s3.5 6 9.5 6c1.9 0 3.6-.5 5-1.3"/><path d="M14.2 6.3A9.7 9.7 0 0 1 21.5 12s-1.2 2.1-3.3 3.8"/>',
    trash:'<path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13"/>',
    collapse:'<path d="M15 6l-6 6 6 6"/>',
  };
  return `<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[kind]||''}</svg>`;
}
function chartLeftDrawRail(hasMarket){
  if(!hasMarket||!isAdvancedMode())return '';
  const drawCnt=chart?.drawings?.length||0;
  return `<aside class="pt-draw-rail" data-draw-rail="${chartDrawRailOpen?'open':'collapsed'}" aria-label="${L('Chart drawing rail','Tegneverktøy')}">
    <button type="button" class="pt-dr-btn is-cursor${chartDrawTool==='none'?' is-active':''}" data-product="chart-draw-tool" data-tool="none" title="${L('Crosshair cursor','Trådkors')}" aria-pressed="${chartDrawTool==='none'}">${drawRailIcon('crosshair')}</button>
    <button type="button" class="pt-dr-btn${chartDrawTool==='hline'?' is-active':''}" data-product="chart-draw-tool" data-tool="hline" title="${L('Horizontal Level (Alt+H)','Horisontal linje (Alt+H)')}" aria-pressed="${chartDrawTool==='hline'}">${drawRailIcon('hline')}</button>
    <button type="button" class="pt-dr-btn${chartDrawTool==='trend'?' is-active':''}" data-product="chart-draw-tool" data-tool="trend" title="${L('Trendline (Alt+T)','Trendlinje (Alt+T)')}" aria-pressed="${chartDrawTool==='trend'}">${drawRailIcon('trend')}</button>
    <button type="button" class="pt-dr-btn${chartDrawTool==='fib'?' is-active':''}" data-product="chart-draw-tool" data-tool="fib" title="${L('Fibonacci Retracement (Alt+F)','Fibonacci (Alt+F)')}" aria-pressed="${chartDrawTool==='fib'}">${drawRailIcon('fib')}</button>
    <span class="pt-dr-sep" aria-hidden="true"></span>
    <button type="button" class="pt-dr-btn${chartMagnetOn?' is-active':''}" data-product="toggle-chart-magnet" title="${L('OHLC Magnet Snap (M)','OHLC-magnet (M)')}" aria-pressed="${chartMagnetOn}">${drawRailIcon('magnet')}</button>
    <button type="button" class="pt-dr-btn${!chartDrawingsVisible?' is-muted':''}" data-product="toggle-draw-vis" title="${chartDrawingsVisible?L('Hide drawings','Skjul tegninger'):L('Show drawings','Vis tegninger')}" aria-pressed="${!chartDrawingsVisible}">${drawRailIcon(chartDrawingsVisible?'eye':'eyeOff')}</button>
    ${drawCnt?`<button type="button" class="pt-dr-btn is-danger" data-product="chart-draw-clear" title="${L('Clear all drawings','Fjern alle tegninger')}">${drawRailIcon('trash')}</button>`:''}
    <button type="button" class="pt-dr-btn pt-dr-collapse" data-product="toggle-draw-rail" title="${L('Collapse rail ([)','Skjul linje ([)')}">${drawRailIcon('collapse')}</button>
  </aside>`;
}
function chartIndicatorsPopover(){
  const activeCnt=Object.values(chartIndicators).filter(Boolean).length;
  const groups=[
    {title:L('Price Overlays','Prisoverlegg'),items:[['ema9','EMA 9'],['ema20','EMA 20'],['vwap','VWAP'],['bb','Bollinger (20,2σ)'],['theta','θ Cloud']]},
    {title:L('Structure & Oscillators','Struktur og oscillatorer'),items:[['vpvr','VPVR + POC'],['levels','Key Levels'],['rsi','RSI (14)'],['macd','MACD (12,26,9)']]},
  ];
  return `<details class="pt-ind-menu"><summary class="pt-ind-trigger" aria-label="${L('All chart indicators','Alle grafindikatorer')}"><span>${L('Indicators','Indikatorer')}</span><em class="number">${activeCnt}</em>${terminalIcon('chevron-down')}</summary><div class="pt-ind-pop"><div class="pt-ind-presets">${INDICATOR_PRESETS.map(p=>`<button type="button" class="pt-ind-preset" data-product="ind-preset" data-preset="${p.id}">${L(p.nameEn,p.nameNb)}</button>`).join('')}</div>${groups.map(g=>`<div class="pt-ind-group"><span class="pt-ind-gtitle">${esc(g.title)}</span>${g.items.map(([k,lbl])=>`<button type="button" class="pt-ind-item${chartIndicators[k]?' is-on':''}" data-product="chart-indicator" data-indicator="${k}" aria-pressed="${Boolean(chartIndicators[k])}"><span>${esc(lbl)}</span><em>${chartIndicators[k]?L('ON','PÅ'):L('OFF','AV')}</em></button>`).join('')}</div>`).join('')}</div></details>`;
}
function splitChartCandidates(){
  if(terminalMode==='sample')return (sampleState?.catalog||[]).map(i=>({id:i.symbol,label:i.symbol,kind:'sample'}));
  const out=[];
  for(const c of CRYPTO_CATALOG.slice(0,6))out.push({id:c.pair,label:c.pair,kind:'crypto'});
  for(const w of (watchlist||[]).slice(0,6))out.push({id:w.id,label:w.symbol,kind:'stock'});
  return out;
}
function splitChartPaneHtml(){
  if(!splitChartOpen)return '';
  const cands=splitChartCandidates();
  const primarySym=chartMarket()?.symbol||selectedInstrument?.symbol||'';
  if(!cands.some(c=>c.id===splitSymbol)||splitSymbol===primarySym){
    const alt=cands.find(c=>c.id!==primarySym&&c.label!==primarySym)||cands[0];
    if(alt)splitSymbol=alt.id;
  }
  const activeCand=cands.find(c=>c.id===splitSymbol)||cands[0];
  return `<div class="pt-split-pane" aria-label="${L('Companion comparison chart','Sammenligningsgraf')}">
    <div class="pt-split-head">
      <span class="pt-split-title">${L('Split 2×','Delt 2×')}</span>
      <div class="pt-split-pills">${cands.slice(0,5).map(c=>`<button type="button" class="pt-split-sym${c.id===activeCand?.id?' is-active':''}" data-product="split-symbol" data-sym="${esc(c.id)}">${esc(c.label.replace('-USD',''))}</button>`).join('')}</div>
    </div>
    <div class="pt-split-surface chart-surface"><canvas tabindex="0" role="img" aria-label="${L('Secondary comparison chart','Sekundær sammenligningsgraf')}"></canvas><div class="chart-tooltip"></div><div class="chart-controls"><button data-chart-action="in">+</button><button data-chart-action="out">−</button><button data-chart-action="reset">${L('Reset','Nullstill')}</button></div></div>
  </div>`;
}
function cryptoChartPanel(inlineOverview=false){
  const adv=isAdvancedMode(),market=cryptoChartMarket(),meta=cryptoMeta(cryptoSelectedPair),q=cryptoChartData?.pair===cryptoSelectedPair?cryptoChartData.quote||cryptoQuoteFor(cryptoSelectedPair):cryptoQuoteFor(cryptoSelectedPair),chg=q?.change24hPct;
  const held=(cryptoSpotWallet?.positions||[]).find(p=>p.pair===meta.pair);
  const livePos=held?{...held,pnl:(Number(q?.price||held.avgCostUsd)-held.avgCostUsd)*held.quantity}:null;
  const alertCnt=activePriceAlertsCount();
  const indList=adv?[['ema9','EMA 9'],['vwap','VWAP'],['theta','θ Cloud'],['vpvr','VPVR']]:[['ema9',L('Trend EMA','Trend EMA')],['vwap','VWAP'],['theta',L('Forecast','Prognose')]];
  const tfList=adv?['1m','5m','15m','1h','1d']:['5m','15m','1h','1d'];
  return `<section class="panel chart-panel ${terminalChartExpanded?'chart-expanded':''}${adv&&splitChartOpen?' is-split':''}${cryptoLoading?' is-loading':''}" id="chart-panel" aria-label="${L('Crypto chart','Kryptograf')}"><div class="chart-header"><div class="chart-symbol">${adv&&splitChartOpen?`<button type="button" class="pt-link-chip${linkGroup?' is-linked':''}" data-product="cycle-link-group" title="${L('Sync link group','Synk koblingsgruppe')}">${linkGroup||'□'}</button>`:''}${terminalCryptoGlyph(meta.symbol)}<strong>${esc(meta.pair)}</strong><span class="chart-company">${esc(meta.name)}</span></div><div class="chart-quote"><strong id="product-chart-value"${q?'':' data-empty="1"'} class="chart-price number">${q?cryptoPriceText(q.price):'—'}</strong>${chg!=null?`<span id="crypto-chart-change" class="chart-change ${chg>0?'positive':chg<0?'negative':''}">${chg>0?'+':''}${terminalPercent(chg)}%</span>`:`<span id="crypto-chart-change" class="chart-change"></span>`}</div><div class="timeframes" role="group" aria-label="${L('Chart timeframe','Grafintervall')}">${tfList.map(value=>button(value==='1d'?'D':value,'crypto-timeframe',cryptoResolution===value?'selected':'',`data-resolution="${value}" aria-pressed="${cryptoResolution===value}"`)).join('')}${adv?`<button type="button" class="pt-split-toggle${splitChartOpen?' selected':''}" data-product="toggle-split-chart" aria-pressed="${splitChartOpen}" title="${L('Toggle dual split chart','Veksle todelt graf')}">2×</button>`:''}${terminalIconButton(terminalChartExpanded?L('Collapse chart','Lukk utvidet graf'):L('Expand chart','Utvid grafen'),'terminal-expand-chart','arrows-maximize',`aria-pressed="${terminalChartExpanded}"`)}</div></div><div class="chart-meta"><div class="chart-indicators">${indList.map(([key,label])=>button(label,'chart-indicator',`pt-indicator ${chartIndicators[key]?'selected':''}`,`data-indicator="${key}" aria-pressed="${chartIndicators[key]}"`)).join('')}${adv?chartIndicatorsPopover():''}<span class="muted">${market?L('24/7 Live','24/7 Direkte'):L('Connecting','Kobler til')} · ${esc(cryptoResolution)}</span></div>${chartTelemetryStrip(market?.bars,q,livePos,true,market?.priceScale||100000000,true)}<span class="pt-chart-ccy">USD</span></div>${market?`<p class="chart-provenance">${esc(cryptoProvenanceText(q))}</p><div class="pt-chart-stage${adv&&splitChartOpen?' is-split':''}${adv&&chartDrawRailOpen?' has-draw-rail':''}">${chartLeftDrawRail(true)}<div class="chart-surface"><canvas tabindex="0" role="img" aria-label="${L('Candlestick chart','Lysestakegraf')}"></canvas><div class="chart-tooltip"></div><div class="chart-controls"><button data-chart-action="in" aria-label="${L('Zoom in','Zoom inn')}">+</button><button data-chart-action="out" aria-label="${L('Zoom out','Zoom ut')}">−</button><button data-chart-action="reset">${L('Reset','Tilbakestill')}</button></div></div>${adv?splitChartPaneHtml():''}</div>`:`<div class="p-chart-empty" role="status" aria-live="polite"><p class="chart-provenance">${esc(cryptoProvenanceText(q))}</p><div class="pt-chart-empty-icon">${terminalCryptoGlyph(meta.symbol)}</div><h2>${cryptoLoading?L('Loading live crypto candles…','Laster direkte kryptostolper…'):L('Crypto chart awaiting candles','Kryptografen venter på kurspunkter')}</h2><p>${L('Real OHLCV candles from Coinbase, Kraken and Binance with live 24/7 forming bar updates.','Ekte OHLCV-kurspunkter fra Coinbase, Kraken og Binance med direkte 24/7 oppdatering.')}</p>${terminalButton(L('Reload chart','Last graf på nytt'),'crypto-select','refresh','',`data-pair="${esc(meta.pair)}"`)}</div>`}<div class="chart-footer">${inlineOverview?terminalButton(L('Open Crypto Desk ↗','Åpne kryptodesken ↗'),'terminal-view','arrow-up-right','primary',`data-view="crypto"`):''}${terminalButton(`${L('Alerts','Varsler')}${alertCnt?`<em class="pt-alert-count">${alertCnt}</em>`:''}`,'price-alerts','bell')}${adv?chartProDrawBar(Boolean(market)):''}${adv?terminalIconButton(L('Chart data','Grafdata'),'terminal-chart-data','list'):''}${tickRateControl(false,true)}</div>${market?`<details class="chart-data"><summary>${L('Recent candles & keyboard guide','Siste kurspunkter og tastaturveiledning')}</summary><p class="p-meta">${L('Arrow keys pan · Shift+Drag measures · Double-click resets · +/− zoom.','Piltaster flytter · Shift+Dra måler · Dobbeltklikk nullstiller · +/− zoomer.')}</p><div class="p-table-wrap" role="region" tabindex="0" aria-label="${L('Scrollable data table','Rullbar datatabell')}"></div></details>`:''}</section>`;
}
function cryptoPositionsBlotter(){
  const wallet=cryptoSpotWallet||{cashUsd:100000,startingCashUsd:100000,realizedPnlUsd:0,positions:[],fills:[]};
  const positions=(wallet.positions||[]).map(pos=>{const pq=cryptoQuoteFor(pos.pair),live=Number(pq?.price||pos.avgCostUsd),value=live*pos.quantity,cost=pos.avgCostUsd*pos.quantity,pnl=value-cost,pnlPct=cost>0?(pnl/cost)*100:0;return {...pos,live,value,cost,pnl,pnlPct};});
  return `<section class="panel pt-crypto-blotter"><div class="panel-heading"><h2>${L('Crypto positions','Kryptoposisjoner')}</h2>${button(L('Reset $100k','Nullstill $100k'),'crypto-spot-reset')}</div><div class="p-panel-body">${positions.length?`<div class="table-wrap"><table class="watch-table"><thead><tr><th>${L('Asset','Eiendel')}</th><th class="right">${L('Qty','Ant.')}</th><th class="right">${L('Value','Verdi')}</th><th class="right">P&amp;L</th><th class="right">${L('Quick Exit','Hurtigsalg')}</th></tr></thead><tbody>${positions.map(p=>`<tr><td>${button(`${terminalCryptoGlyph(p.symbol)}<span>${esc(p.symbol)}</span>`,'crypto-select','pt-watch-symbol',`data-pair="${esc(p.pair)}"`)}</td><td class="right number">${decimal(String(p.quantity))}</td><td class="right number">${money(p.value.toFixed(2),'USD')}</td><td class="right number ${p.pnl>0?'positive':p.pnl<0?'negative':''}">${p.pnl>0?'+':''}${money(p.pnl.toFixed(2),'USD')}</td><td class="right"><span class="pt-blotter-exits">${[25,50,100].map(pct=>`<button type="button" class="pt-h-qs${pct===100?' is-max':''}" data-product="holding-quick-sell" data-pair="${esc(p.pair)}" data-pct="${pct}">${pct===100?L('Close','Lukk'):pct+'%'}</button>`).join('')}</span></td></tr>`).join('')}</tbody></table></div>`:`<p class="p-meta">${L('Buy BTC, ETH, SOL or any listed pair with your $100,000 paper wallet at live 3-exchange NBBO prices.','Kjøp BTC, ETH, SOL eller et annet par med papirlommeboken på $100 000 til direkte NBBO-kurser.')}</p>`}${(wallet.fills||[]).length?`<details class="pt-crypto-fills"><summary>${L('Recent paper fills','Siste papirhandler')} (${wallet.fills.length})</summary><div class="table-wrap"><table class="watch-table"><thead><tr><th>${L('Side','Side')}</th><th>${L('Pair','Par')}</th><th class="right">${L('Price','Kurs')}</th><th class="right">USD</th></tr></thead><tbody>${[...wallet.fills].reverse().slice(0,12).map(f=>`<tr><td>${f.side==='buy'?L('Buy','Kjøp'):L('Sell','Selg')}</td><td>${esc(f.symbol)}</td><td class="right number">${cryptoPriceText(f.price)}</td><td class="right number">${money(Number(f.notionalUsd).toFixed(2),'USD')}</td></tr>`).join('')}</tbody></table></div></details>`:''}</div></section>`;
}
function cryptoTradePanel(){
  const meta=cryptoMeta(cryptoSelectedPair),q=cryptoQuoteFor(cryptoSelectedPair),wallet=cryptoSpotWallet||{cashUsd:100000,startingCashUsd:100000,realizedPnlUsd:0,positions:[],fills:[]};
  const buy=cryptoSpotSide!=='sell',ask=Number(q?.ask||q?.price||0),bid=Number(q?.bid||q?.price||0),refPx=buy?ask:bid,nbboReady=refPx>0,preset=currentPreset();
  const positions=(wallet.positions||[]).map(pos=>{const pq=cryptoQuoteFor(pos.pair),live=Number(pq?.price||pos.avgCostUsd),value=live*pos.quantity,cost=pos.avgCostUsd*pos.quantity,pnl=value-cost,pnlPct=cost>0?(pnl/cost)*100:0;return {...pos,live,value,cost,pnl,pnlPct};});
  const posValue=positions.reduce((sum,p)=>sum+p.value,0),equity=wallet.cashUsd+posValue,totalReturn=wallet.startingCashUsd>0?((equity-wallet.startingCashUsd)/wallet.startingCashUsd)*100:0;
  const held=positions.find(p=>p.pair===meta.pair);
  const tel=candleTelemetry(cryptoChartMarket()?.bars);
  const defAmt=buy?(preset.buy[1]||1000):(held?Math.max(1,Number(held.value.toFixed(2))):250);
  const estUnits=nbboReady?defAmt/refPx:0;
  const estFee=defAmt*0.001;
  const spreadTxt=q?.spreadBps!=null?`${decimal(Number(q.spreadBps).toFixed(1))} bps`:'—';
  const momTile=(label,val)=>`<div class="pt-mom-cell"><small>${label}</small><strong class="number ${val>0?'positive':val<0?'negative':''}">${val!=null?(val>0?'+':'')+terminalPercent(val)+'%':'—'}</strong></div>`;
  const adv=isAdvancedMode();
  return `<aside class="p-stack pt-crypto-trade"><section class="panel"><div class="panel-heading"><h2>${terminalCryptoGlyph(meta.symbol)}${L('Trade','Handle')} ${esc(meta.symbol)}</h2><div class="pt-preset-tabs pt-adv-only" role="group" aria-label="${L('Execution presets','Handelsprofiler')}">${Object.keys(TERMINAL_PRESETS).map(id=>`<button type="button" class="pt-p-tab${activePreset===id?' is-active':''}" data-product="terminal-preset" data-preset="${id}" aria-pressed="${activePreset===id}">${id}</button>`).join('')}</div>${!adv?`<span class="badge">${L('Paper','Papir')}</span>`:''}</div><div class="p-panel-body"><div class="pt-crypto-stats"><div><span>${L('Paper equity','Simulert verdi')}</span><strong class="number">$${Math.round(equity).toLocaleString('en-US')}</strong></div><div><span>${L('Available','Tilgjengelig')}</span><strong class="number">$${Math.round(wallet.cashUsd).toLocaleString('en-US')}</strong></div><div><span>${L('Return','Avkastning')}</span><strong class="number ${totalReturn>0?'positive':totalReturn<0?'negative':''}">${totalReturn>0?'+':''}${terminalPercent(totalReturn)}%</strong></div></div><div class="pt-pos-strip"><div><small>${L('Invested','Investert')}</small><b class="number">${held?money(held.cost.toFixed(2),'USD'):'$0.00'}</b></div><div><small>${L('Remaining','Beholdning')}</small><b class="number">${held?money(held.value.toFixed(2),'USD'):'$0.00'}</b></div><div><small>${L('Avg entry','Snittkurs')}</small><b class="number">${held?cryptoPriceText(held.avgCostUsd):'—'}</b></div><div><small>${L('Live P&L','Direkte P&L')}</small><b class="number ${held&&held.pnl>0?'positive':held&&held.pnl<0?'negative':''}">${held?(held.pnl>0?'+':'')+money(held.pnl.toFixed(2),'USD'):'$0.00'}</b></div></div><div class="pt-crypto-side pt-ba-split" role="group" aria-label="${L('Order side','Ordreside')}"><button type="button" class="pt-ba-sell${!buy?' selected pt-side-sell':''}" data-product="crypto-side" data-side="sell" aria-pressed="${!buy}"><small>${L('Sell · Bid','Salg · Kjøpskurs')}</small><strong class="number" data-crypto-bid>${bid>0?cryptoPriceText(bid):'—'}</strong></button><button type="button" class="pt-ba-buy${buy?' selected pt-side-buy':''}" data-product="crypto-side" data-side="buy" aria-pressed="${buy}"><small>${L('Buy · Ask','Kjøp · Salgskurs')}</small><strong class="number" data-crypto-ask>${ask>0?cryptoPriceText(ask):'—'}</strong></button></div><form id="crypto-trade-form" class="p-form"><label class="p-field"><span>${L('Amount (USD)','Beløp (USD)')}</span><input name="notionalUsd" type="number" inputmode="decimal" min="${buy?10:1}" max="1000000" step="any" value="${esc(String(defAmt))}" required></label>${buy?`<div class="pt-crypto-presets pt-qb-grid" aria-label="${L('Prefill USD amount','Forhåndsutfyll USD-beløp')}">${preset.buy.map(v=>button('$'+v.toLocaleString('en-US'),'crypto-preset',`pt-qb-btn pt-prefill-chip${v===(preset.buy[1]||1000)?' is-active':''}`,`data-amount="${v}" title="${L('Prefill amount (does not submit)','Forhåndsutfyll beløp (sender ikke ordre)')}"`)).join('')}</div><div class="pt-rt-alloc pt-adv-only" role="group" aria-label="${L('Allocation % of available cash','Andel % av kontanter')}">${[0,25,50,75,100].map(p=>`<button type="button" class="pt-rt-alloc-btn" data-product="crypto-alloc-pct" data-pct="${p}">${p}%</button>`).join('')}</div>`:`<div class="pt-crypto-presets pt-qs-grid">${preset.sellPct.map(p=>button(p+'%','crypto-sell-pct','pt-qs-btn pt-prefill-chip',`data-pct="${p}" ${!held?'disabled':''}`)).join('')}${held&&held.value>held.cost?button(L('Sell Init.','Selg innsats'),'crypto-sell-init','pt-qs-btn pt-prefill-chip pt-qs-init',`data-amount="${held.cost.toFixed(2)}"`):''}</div>`}<div class="pt-ticket-est-row number"><span data-est-units>${nbboReady?`${L('Est.','Est.')} ${estUnits.toFixed(estUnits<1?5:3)} ${esc(meta.symbol)}`:L('Est. — units','Est. — enheter')}</span><span data-est-fee>${L('Fee','Gebyr')} $${estFee.toFixed(2)} · ${L('Spread','Spread')} ${spreadTxt}</span></div>${adv?`<details class="pt-theta-bracket"${cryptoBracketOpen?' open':''}><summary><span>${L('Bracket / Risk (θ)','Stopp / Mål & Risiko (θ)')}</span><small class="muted">${cryptoBracketDraft.riskPct}% ${L('risk','risiko')}</small></summary><div class="pt-tb-body"><div class="pt-tb-risk-row">${[0.5,1,2].map(r=>`<button type="button" class="pt-tb-pill${cryptoBracketDraft.riskPct===r?' is-active':''}" data-product="crypto-bracket-risk" data-risk-pct="${r}">${r}%</button>`).join('')}<button type="button" class="pt-tb-theta-btn" data-product="crypto-bracket-theta">${L('Use θ SL/TP','Bruk θ SL/TP')}</button></div><div class="pt-tb-inputs"><label><span>${L('Stop Loss','Stopptap')}</span><input type="number" step="any" data-tb-field="sl" value="${esc(cryptoBracketDraft.sl)}" placeholder="${nbboReady?cryptoPriceText(buy?refPx*0.985:refPx*1.015):'—'}"></label><label><span>${L('Take Profit','Kursmål')}</span><input type="number" step="any" data-tb-field="tp" value="${esc(cryptoBracketDraft.tp)}" placeholder="${nbboReady?cryptoPriceText(buy?refPx*1.032:refPx*0.968):'—'}"></label></div><div class="pt-tb-audit" data-tb-audit aria-live="polite"></div></div></details>`:''}<p class="p-meta">${held?`${L('Holding','Beholdning')}: ${decimal(String(held.quantity))} ${esc(meta.symbol)} (${money(held.value.toFixed(2),'USD')})`:L('No paper position in this pair yet.','Ingen papirposisjon i dette paret ennå.')} · ${L('0.10% fee · Paper spot','0,10 % gebyr · Papirhandel')}</p><div class="pt-crypto-submit-wrap"><button type="submit" class="pt-crypto-submit ${buy?'is-buy':'is-sell'}" ${!nbboReady?'disabled':''}>${!nbboReady?L('Awaiting live NBBO','Venter på direkte NBBO'):buy?`${L('Buy','Kjøp')} ${esc(meta.symbol)} (${L('Paper','Papir')})`:`${L('Sell','Selg')} ${esc(meta.symbol)} (${L('Paper','Papir')})`}</button></div></form>${tel?`<div class="pt-ticket-momentum pt-adv-only"><div class="pt-mom-grid">${momTile('5b',tel.d5)}${momTile('12b',tel.d12)}${momTile('24b',tel.d24)}${momTile('24h',q?.change24hPct)}</div><div class="pt-pressure-full"><div class="pt-pressure-labels"><span class="positive">${L('Buy vol','Kjøpsvol.')} ${Math.round(tel.buyPct)}%</span><span class="negative">${L('Sell vol','Salgsvol.')} ${100-Math.round(tel.buyPct)}%</span></div>${pressureBarSvg(tel.buyPct)}</div></div>`:''}</div></section></aside>`;
}
function tradeDockedTicketPanel(){
  const conn=currentConnection(),canTrade=connectionCanTrade();
  const sym=selectedInstrument?.symbol||'NVDA',q=marketData?.quote||watchPrice(selectedInstrument?.id),px=Number(q?.price||0);
  const ccy=conn?.balances?.currency||selectedInstrument?.currency||'USD';
  const refEquity=Number(conn?.balances?.equity||conn?.balances?.buyingPower||cryptoSpotWallet?.cashUsd||100000);
  const entryVal=Number(riskSizerDraft.entry)>0?Number(riskSizerDraft.entry):(px>0?px:150);
  const isBuy=riskSizerDraft.side!=='sell';
  const slVal=Number(riskSizerDraft.sl)>0?Number(riskSizerDraft.sl):Number((entryVal*(isBuy?0.98:1.02)).toFixed(2));
  const tpVal=Number(riskSizerDraft.tp)>0?Number(riskSizerDraft.tp):Number((entryVal*(isBuy?1.05:0.95)).toFixed(2));
  const plan=computePositionRiskPlan({equity:refEquity,riskPct:riskSizerDraft.riskPct,entry:entryVal,stopLoss:slVal,takeProfit:tpVal,side:riskSizerDraft.side});
  const adv=isAdvancedMode();
  const sizerHtml=`<div class="pt-risk-sizer">
    <div class="pt-rs-head">
      <span>${L('Institutional Position Sizer','Institusjonell størrelseskalkulator')}</span>
      <div class="pt-rs-side" role="group">
        <button type="button" class="pt-rs-sbtn${isBuy?' is-buy':''}" data-product="risk-sizer-side" data-side="buy">${L('Long','Kjøp')}</button>
        <button type="button" class="pt-rs-sbtn${!isBuy?' is-sell':''}" data-product="risk-sizer-side" data-side="sell">${L('Short','Salg')}</button>
      </div>
    </div>
    <div class="pt-rs-pcts" role="group" aria-label="${L('Risk per trade','Risiko per handel')}">
      ${[0.5,1,1.5,2].map(p=>`<button type="button" class="pt-rs-pill${riskSizerDraft.riskPct===p?' is-active':''}" data-product="risk-sizer-pct" data-pct="${p}">${p}%</button>`).join('')}
      <button type="button" class="pt-rs-pill pt-rs-theta" data-product="risk-sizer-theta">${L('θ Auto','θ Auto')}</button>
    </div>
    <div class="pt-rs-inputs number">
      <label><span>${L('Entry','Inngang')}</span><input type="number" step="any" data-rs-field="entry" value="${esc(String(entryVal))}"></label>
      <label><span>${L('Stop Loss','Stopp')}</span><input type="number" step="any" data-rs-field="sl" value="${esc(String(slVal))}"></label>
      <label><span>${L('Target','Mål')}</span><input type="number" step="any" data-rs-field="tp" value="${esc(String(tpVal))}"></label>
    </div>
    ${plan.valid?`<div class="pt-rs-out number">
      <div><span>${L('Exact size','Eksakt antall')}</span><strong>${plan.units>=10?Math.floor(plan.units):plan.units.toFixed(2)} ${esc(sym)}</strong></div>
      <div><span>${L('Notional','Verdi')}</span><strong>${money(plan.notionalUsd.toFixed(0),ccy)}</strong></div>
      <div><span>${L('Risk / Reward','Risiko / Mål')}</span><strong class="positive">1 : ${plan.rr.toFixed(2)}R</strong></div>
      <div><span>${L('Max loss','Maks tap')}</span><strong class="negative">-${money(plan.dollarRisk.toFixed(0),ccy)}</strong></div>
      <div><span>${L('Target profit','Målgevinst')}</span><strong class="positive">+${money(plan.dollarReward.toFixed(0),ccy)}</strong></div>
      <div><span>${L('Breakeven WR','Nullpunkt')}</span><strong>${plan.breakevenWinPct.toFixed(1)}%</strong></div>
    </div>`:`<p class="p-meta">${esc(plan.reason)}</p>`}
    <div class="pt-rs-bar">
      <button type="button" class="pt-rs-preview${riskSizerDraft.previewOn?' is-active':''}" data-product="risk-sizer-preview" aria-pressed="${riskSizerDraft.previewOn}">${riskSizerDraft.previewOn?L('Hide chart bracket','Skjul nivåer på graf'):L('Preview SL/TP on chart','Vis SL/TP på graf')}</button>
    </div>
  </div>`;
  return `<section class="panel pt-trade-ticket-dock"><div class="panel-heading"><h2>${terminalInstrumentGlyph(sym)}${adv?L('Order & Risk Desk','Ordre- og risikodesk'):L('Order Desk','Ordredesk')} · ${esc(sym)}</h2><span class="badge${canTrade?' positive':''}">${canTrade?esc(conn?.mode||'Paper'):L('Broker','Megler')}</span></div><div class="p-panel-body pt-dock-ticket-body"><div class="pt-dock-ticket-row"><div><small>${L('Reference','Referanse')}</small><strong class="number">${px>0?money(px.toFixed(2),ccy):'—'}</strong></div><div><small>${L('Account base','Kontobase')}</small><strong class="number">${money(refEquity.toFixed(0),ccy)}</strong></div><div><small>${L('Routing','Ruting')}</small><strong>${canTrade?esc(conn?.provider||'Broker'):L('Unlinked','Ikke koblet')}</strong></div></div>
  ${adv?sizerHtml:`<details class="pt-std-adv-fold"><summary>${L('Position size & risk calculator','Posisjons- og risikokalkulator')}</summary>${sizerHtml}</details>`}
  <div class="pt-dock-ticket-acts">${canTrade?`${terminalButton(L('Buy','Kjøp'),'broker-quick-trade','plus','pt-dock-buy',`data-conn="${esc(conn.id)}" data-symbol="${esc(sym)}" data-side="buy" data-qty="${plan.valid?Math.max(1,Math.floor(plan.units)):''}"`)}${terminalButton(L('Sell','Selg'),'broker-quick-trade','minus','pt-dock-sell',`data-conn="${esc(conn.id)}" data-symbol="${esc(sym)}" data-side="sell" data-qty="${plan.valid?Math.max(1,Math.floor(plan.units)):''}"`)}`:`${terminalButton(L('Connect broker to execute','Koble megler for å handle'),'broker','bolt','primary')}${terminalButton(L('Price Alert','Prisvarsel'),'price-alerts','bell')}`}</div></div></section>`;
}
function patchCryptoRows(){
  if(!root)return;
  for(const q of cryptoQuotes){
    if(!q?.pair)continue;
    const prevPx=holdingLastValMap.get('cr:'+q.pair),curPx=Number(q.price),dir=prevPx!=null&&Number.isFinite(curPx)&&curPx!==prevPx?curPx-prevPx:0;
    if(Number.isFinite(curPx)&&curPx>0){holdingLastValMap.set('cr:'+q.pair,curPx);checkLivePriceAlerts(q.pair,curPx,'crypto');}
    for(const row of root.querySelectorAll(`[data-crypto-row="${q.pair}"]`)){
      const priceCell=row.querySelector('[data-crypto-price]'),chgCell=row.querySelector('[data-crypto-chg]');
      if(priceCell){const nextP=cryptoPriceText(q.price);if(priceCell.textContent!==nextP){priceCell.textContent=nextP;if(dir)flashTick(priceCell,dir);}}
      if(chgCell){
        const chg=q.change24hPct;
        chgCell.textContent=chg!=null?`${chg>0?'+':''}${terminalPercent(chg)}%`:'—';
        chgCell.classList.toggle('positive',chg>0);chgCell.classList.toggle('negative',chg<0);chgCell.classList.toggle('flat',!(chg>0||chg<0));
      }
      const spark=row.querySelector('.pt-w-spark');
      if(spark){const chg=q.change24hPct;spark.classList.toggle('is-pos',chg>0);spark.classList.toggle('is-neg',chg<0);spark.classList.toggle('is-flat',!(chg>0||chg<0));}
    }
    const tape=root.querySelector(`[data-tape-pair="${q.pair}"]`);
    if(tape){
      const tp=tape.querySelector('[data-tape-price]'),tc=tape.querySelector('[data-tape-chg]');
      if(tp){const nextP='$'+cryptoPriceText(q.price);if(tp.textContent!==nextP){tp.textContent=nextP;if(dir)flashTick(tp,dir);}}
      if(tc){const chg=q.change24hPct;tc.textContent=chg!=null?`${chg>0?'+':''}${terminalPercent(chg)}%`:'';tc.classList.toggle('positive',chg>0);tc.classList.toggle('negative',chg<0);tc.classList.toggle('muted',!(chg>0||chg<0));}
    }
  }
  patchLiveDock();
  if(terminalMode==='provider'&&pro()&&cryptoQuotes.length>0){
    const pill=el('.pt-modebar .pt-feed-pill',root);
    if(pill&&pill.dataset.state==='unavailable'){
      const feed=terminalFeedStatus();
      pill.dataset.state=feed.state;
      const lbl=el('.pt-feed-label',pill);
      if(lbl)lbl.textContent=feed.label;
    }
    const emptyStage=el('#chart-panel .p-chart-empty',root);
    if(emptyStage&&!el('.pt-empty-crypto-row',emptyStage))refreshProviderOverview();
  }
}
function patchCryptoLive(q,tradeSize=0){
  const activeCryptoChart=terminalView==='crypto'||(terminalView==='overview'&&overviewAssetKind==='crypto');
  if(!root||!q||!activeCryptoChart||q.pair!==cryptoSelectedPair)return;
  const prevPx=holdingLastValMap.get('crLive:'+q.pair),curPx=Number(q.price),dir=prevPx!=null&&Number.isFinite(curPx)&&curPx!==prevPx?curPx-prevPx:0;
  if(Number.isFinite(curPx)&&curPx>0){holdingLastValMap.set('crLive:'+q.pair,curPx);checkLivePriceAlerts(q.pair,curPx,'crypto');}
  const priceNode=el('#product-chart-value',root);
  if(priceNode){const nextP=cryptoPriceText(q.price);if(priceNode.textContent!==nextP){priceNode.textContent=nextP;if(dir)flashTick(priceNode,dir);}if(priceNode.dataset)delete priceNode.dataset.empty;}
  const chgNode=el('#crypto-chart-change',root);
  if(chgNode){
    const chg=q.change24hPct;
    chgNode.textContent=chg!=null?`${chg>0?'+':''}${terminalPercent(chg)}%`:'';
    chgNode.classList.toggle('positive',chg>0);chgNode.classList.toggle('negative',chg<0);
  }
  const prov=el('.chart-provenance',root);if(prov)prov.textContent=cryptoProvenanceText(q);
  const askNode=el('[data-crypto-ask]',root);
  if(askNode&&Number(q.ask||q.price)>0){const nextA=cryptoPriceText(q.ask||q.price);if(askNode.textContent!==nextA){askNode.textContent=nextA;if(dir)flashTick(askNode,dir);}}
  const bidNode=el('[data-crypto-bid]',root);
  if(bidNode&&Number(q.bid||q.price)>0){const nextB=cryptoPriceText(q.bid||q.price);if(bidNode.textContent!==nextB){bidNode.textContent=nextB;if(dir)flashTick(bidNode,dir);}}
  if(chart?.market?.symbol===q.pair&&Number.isFinite(Number(q.price))){
    chart.updateStreamPrice?.(Number(q.price),{...liveCandleMeta({...q,marketOpen:true}),tradeSize});
  }
  syncCryptoTicketEstimate();
  patchLiveDock();
  if(terminalMode==='provider'&&pro()&&cryptoQuotes.length>0){
    const pill=el('.pt-modebar .pt-feed-pill',root);
    if(pill&&pill.dataset.state==='unavailable'){
      const feed=terminalFeedStatus();
      pill.dataset.state=feed.state;
      const lbl=el('.pt-feed-label',pill);
      if(lbl)lbl.textContent=feed.label;
    }
    const emptyStage=el('#chart-panel .p-chart-empty',root);
    if(emptyStage&&!el('.pt-empty-crypto-row',emptyStage))refreshProviderOverview();
  }
}
function stopDirectCryptoStream(){
  if(directCryptoWsRetry){clearTimeout(directCryptoWsRetry);directCryptoWsRetry=null;}
  directCryptoWsLive=false;directCryptoWsKey='';
  if(directCryptoWs){const ws=directCryptoWs;directCryptoWs=null;try{ws.onclose=ws.onerror=ws.onmessage=null;ws.close();}catch{}}
}
function applyDirectCryptoTick(pair,price,bid,ask,open24h,tradeSize,asOf){
  if(!Number.isFinite(price)||price<=0)return;
  const prev=cryptoQuoteFor(pair);
  const change24hPct=Number.isFinite(open24h)&&open24h>0?((price-open24h)/open24h)*100:prev?.change24hPct??null;
  const b=Number.isFinite(bid)&&bid>0?bid:price,a=Number.isFinite(ask)&&ask>0?ask:price;
  const spreadBps=b>0&&a>=b?((a-b)/((a+b)/2))*10000:prev?.spreadBps??null;
  const next={...(prev||{}),pair,price:String(price),bid:String(b),ask:String(a),spreadBps,change24hPct,asOf:asOf||new Date().toISOString(),source:"Nortivo's Engine (Live WebSocket)"};
  const idx=cryptoQuotes.findIndex(item=>item.pair===pair);
  if(idx>=0)cryptoQuotes[idx]=next;else cryptoQuotes.push(next);
  if(cryptoChartData?.pair===pair)cryptoChartData={...cryptoChartData,quote:next};
  if(terminalView==='crypto'&&pair===cryptoSelectedPair){
    patchCryptoLive(next,tradeSize);
    if(chart?.hasPendingLive?.())void loadCryptoChart(pair,cryptoResolution);
  }
  const now=Date.now();
  if(now-lastDirectRowPatch>=250){
    lastDirectRowPatch=now;
    patchCryptoRows();
  }
}
function syncDirectCryptoStream(){
  if(!canDirectFetchCrypto()||typeof WebSocket!=='function'||!isTerminal()||!pro()||terminalMode!=='provider'||surface!=='workspace'||document.hidden||(snapshot?.quoteStream&&terminalView!=='crypto')){
    stopDirectCryptoStream();return;
  }
  const useBinance=cryptoSelectedPair==='BNB-USD'||directCryptoWsFail%2===1;
  const pairs=[...new Set([cryptoSelectedPair,...CRYPTO_CATALOG.slice(0,6).map(i=>i.pair)])].filter(p=>useBinance||p!=='BNB-USD');
  const key=(useBinance?'bn:':'cb:')+pairs.join(',');
  if(directCryptoWs&&directCryptoWsKey===key&&directCryptoWs.readyState<=1)return;
  stopDirectCryptoStream();
  directCryptoWsKey=key;
  const version=sessionVersion;
  try{
    if(!useBinance){
      const ws=new WebSocket('wss://ws-feed.exchange.coinbase.com');
      directCryptoWs=ws;
      ws.onopen=()=>{
        if(directCryptoWs!==ws||version!==sessionVersion)return;
        directCryptoWsLive=true;directCryptoWsFail=0;
        try{ws.send(JSON.stringify({type:'subscribe',product_ids:pairs,channels:['ticker']}));}catch{}
      };
      ws.onmessage=event=>{
        if(directCryptoWs!==ws||version!==sessionVersion)return;
        try{
          const msg=JSON.parse(event.data);
          if(msg.type==='ticker'&&msg.product_id&&msg.price){
            applyDirectCryptoTick(msg.product_id,Number(msg.price),Number(msg.best_bid),Number(msg.best_ask),Number(msg.open_24h),Number(msg.last_size||0),msg.time);
          }
        }catch{}
      };
      ws.onerror=()=>{try{ws.close();}catch{}};
      ws.onclose=()=>{
        if(directCryptoWs!==ws)return;
        directCryptoWs=null;directCryptoWsLive=false;directCryptoWsKey='';directCryptoWsFail++;
        if(version===sessionVersion&&!document.hidden&&pro()&&terminalMode==='provider'&&surface==='workspace'){
          directCryptoWsRetry=setTimeout(syncDirectCryptoStream,Math.min(12000,1000*2**Math.min(directCryptoWsFail,3)));
        }
      };
    }else{
      const map=new Map(pairs.map(p=>[p.replace('-USD','USDT').toLowerCase(),p]));
      const streams=[...map.keys()].map(s=>`${s}@trade`).join('/');
      const ws=new WebSocket(`wss://stream.binance.com:9443/stream?streams=${streams}`);
      directCryptoWs=ws;
      ws.onopen=()=>{if(directCryptoWs===ws&&version===sessionVersion){directCryptoWsLive=true;}};
      ws.onmessage=event=>{
        if(directCryptoWs!==ws||version!==sessionVersion)return;
        try{
          const env=JSON.parse(event.data),d=env?.data;
          const pair=d?.s?map.get(d.s.toLowerCase()):null;
          if(pair&&d?.p){
            applyDirectCryptoTick(pair,Number(d.p),NaN,NaN,NaN,Number(d.q||0),d.T?new Date(d.T).toISOString():undefined);
          }
        }catch{}
      };
      ws.onerror=()=>{try{ws.close();}catch{}};
      ws.onclose=()=>{
        if(directCryptoWs!==ws)return;
        directCryptoWs=null;directCryptoWsLive=false;directCryptoWsKey='';directCryptoWsFail++;
        if(version===sessionVersion&&!document.hidden&&pro()&&terminalMode==='provider'&&surface==='workspace'){
          directCryptoWsRetry=setTimeout(syncDirectCryptoStream,Math.min(12000,1000*2**Math.min(directCryptoWsFail,3)));
        }
      };
    }
  }catch{directCryptoWsLive=false;}
}
async function fetchDirectCryptoCandles(pair,tf,limit=250){
  if(!canDirectFetchCrypto())return null;
  const gran=({'1m':60,'5m':300,'15m':900,'1h':3600,'1d':86400})[tf];
  const widthMs=({'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'1d':86400000})[tf];
  if(!gran||!widthMs)return null;
  const now=Date.now();
  const fmtBar=(tMs,o,h,l,c,v)=>{
    const open=Number(o),high=Number(h),low=Number(l),close=Number(c),vol=Number(v||0);
    if(!Number.isFinite(open)||!Number.isFinite(high)||!Number.isFinite(low)||!Number.isFinite(close)||open<=0||close<=0||high<Math.max(open,close)||low>Math.min(open,close)||low<=0)return null;
    return {time:new Date(tMs).toISOString(),open:String(open),high:String(high),low:String(low),close:String(close),volume:String(Number.isFinite(vol)&&vol>=0?vol:0),complete:true};
  };
  if(pair!=='BNB-USD'){
  try{
    const res=await fetch(`https://api.exchange.coinbase.com/products/${encodeURIComponent(pair)}/candles?granularity=${gran}`,{credentials:'omit',signal:AbortSignal.timeout(3000)});
    if(res.ok){
      const rows=await res.json();
      if(Array.isArray(rows)&&rows.length){
        const byTime=new Map();
        for(const row of rows){
          if(!Array.isArray(row)||row.length<6)continue;
          const tMs=Number(row[0])*1000;
          if(!Number.isSafeInteger(tMs)||tMs+widthMs>now)continue;
          const bar=fmtBar(tMs,row[3],row[2],row[1],row[4],row[5]);
          if(bar)byTime.set(tMs,bar);
        }
        const bars=[...byTime.entries()].sort((a,b)=>a[0]-b[0]).map(([,b])=>b).slice(-limit);
        if(bars.length)return {bars,source:'Coinbase Exchange',venue:'coinbase'};
      }
    }
  }catch{}
  }
  try{
    const sym=pair.replace('-USD','USDT');
    const res=await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(sym)}&interval=${encodeURIComponent(tf)}&limit=${Math.min(500,limit+2)}`,{credentials:'omit',signal:AbortSignal.timeout(3000)});
    if(res.ok){
      const rows=await res.json();
      if(Array.isArray(rows)&&rows.length){
        const byTime=new Map();
        for(const row of rows){
          if(!Array.isArray(row)||row.length<6)continue;
          const tMs=Number(row[0]);
          if(!Number.isSafeInteger(tMs)||tMs+widthMs>now)continue;
          const bar=fmtBar(tMs,row[1],row[2],row[3],row[4],row[5]);
          if(bar)byTime.set(tMs,bar);
        }
        const bars=[...byTime.entries()].sort((a,b)=>a[0]-b[0]).map(([,b])=>b).slice(-limit);
        if(bars.length)return {bars,source:'Binance.vision',venue:'binance'};
      }
    }
  }catch{}
  return null;
}
async function fetchDirectCryptoBatch(){
  if(!canDirectFetchCrypto())return null;
  try{
    const map=new Map(CRYPTO_CATALOG.map(i=>[i.pair.replace('-USD','USDT'),i.pair]));
    const syms=encodeURIComponent(JSON.stringify([...map.keys()]));
    const res=await fetch(`https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${syms}`,{credentials:'omit',signal:AbortSignal.timeout(3500)});
    if(!res.ok)return null;
    const rows=await res.json();
    if(!Array.isArray(rows)||!rows.length)return null;
    const nowIso=new Date().toISOString();
    const quotes=[];
    for(const r of rows){
      const pair=map.get(r?.symbol);
      const price=Number(r?.lastPrice);
      if(!pair||!Number.isFinite(price)||price<=0)continue;
      const bid=Number(r?.bidPrice),ask=Number(r?.askPrice),chg=Number(r?.priceChangePercent);
      const b=Number.isFinite(bid)&&bid>0?bid:price,a=Number.isFinite(ask)&&ask>0?ask:price;
      const spreadBps=b>0&&a>=b?((a-b)/((a+b)/2))*10000:null;
      quotes.push({pair,price:String(price),bid:String(b),ask:String(a),spreadBps,change24hPct:Number.isFinite(chg)?chg:null,asOf:nowIso,source:"Nortivo's Engine (Direct Feed)"});
    }
    return quotes.length?quotes:null;
  }catch{return null;}
}
async function loadCryptoQuotes(version=sessionVersion){
  if(!pro()||terminalMode!=='provider')return;
  try{
    const direct=await fetchDirectCryptoBatch();
    if(direct&&version===sessionVersion&&terminalMode==='provider'){
      for(const q of direct){
        const idx=cryptoQuotes.findIndex(item=>item.pair===q.pair);
        if(idx>=0){
          const prev=cryptoQuotes[idx];
          if(!directCryptoWsLive||Date.now()-Date.parse(prev.asOf||0)>8000)cryptoQuotes[idx]=q;
        }else cryptoQuotes.push(q);
      }
      patchCryptoRows();
      return;
    }
    const data=await api('product-crypto',{params:{operation:'batch'}});
    if(version!==sessionVersion||terminalMode!=='provider')return;
    cryptoQuotes=data.quotes||[];
    patchCryptoRows();
  }catch{}
}
async function loadCryptoSpot(version=sessionVersion){
  if(!pro()||terminalMode!=='provider')return;
  try{
    const data=await api('product-crypto',{params:{operation:'spot_state'}});
    if(version!==sessionVersion||terminalMode!=='provider')return;
    cryptoSpotWallet=data.wallet||null;
    if(terminalView==='crypto'&&surface==='workspace'&&!dialog?.open&&!workspaceDraftFocused()){
      if(!refreshCryptoTradeOnly())renderTerminal();
    }else if(terminalView==='overview'&&surface==='workspace'&&!dialog?.open)patchHoldingsWidget();
  }catch{}
}
function runGentleWarmup(tasks,version=sessionVersion){
  stopChartWarmup();
  if(!pro()||terminalMode!=='provider'||!isTerminal()||surface!=='workspace'||dialog?.open||document.hidden||!tasks.length)return;
  const token=++warmupToken;
  let index=0;
  const step=()=>{
    warmupTimer=null;
    if(token!==warmupToken||version!==sessionVersion||terminalMode!=='provider'||surface!=='workspace'||dialog?.open||document.hidden||index>=tasks.length)return;
    const task=tasks[index++];
    Promise.resolve().then(task).catch(()=>{}).finally(()=>{
      if(token===warmupToken&&version===sessionVersion&&index<tasks.length){
        warmupTimer=setTimeout(step,350);
      }
    });
  };
  warmupTimer=setTimeout(step,900);
}
function prewarmCryptoCharts(tf=cryptoResolution,version=sessionVersion){
  if(!pro()||terminalMode!=='provider'||!canDirectFetchCrypto())return;
  const runKey=`${version}|${cryptoSelectedPair}|${tf}`;
  if(cryptoPrewarmKey===runKey)return;
  cryptoPrewarmKey=runKey;
  const tasks=[];
  for(const altTf of ['1m','5m','15m']){
    if(altTf===tf)continue;
    const key=`${cryptoSelectedPair}|${altTf}`,hit=cryptoChartCache.get(key);
    if(hit&&Date.now()-hit.receivedAt<CHART_WARM_TTL)continue;
    tasks.push(async()=>{
      const candles=await fetchDirectCryptoCandles(cryptoSelectedPair,altTf,250);
      if(version!==sessionVersion||terminalMode!=='provider'||!candles?.bars?.length)return;
      const entry={pair:cryptoSelectedPair,interval:altTf,bars:candles.bars,quote:cryptoQuoteFor(cryptoSelectedPair),source:candles.source,venue:candles.venue};
      cryptoChartCache.set(key,{data:entry,receivedAt:Date.now()});
      writeSessionChartCache(`crypto|${key}`,entry);
      while(cryptoChartCache.size>40)cryptoChartCache.delete(cryptoChartCache.keys().next().value);
    });
  }
  for(const pair of CRYPTO_CATALOG.slice(0,4).map(item=>item.pair)){
    if(pair===cryptoSelectedPair)continue;
    const key=`${pair}|${tf}`,hit=cryptoChartCache.get(key);
    if(hit&&Date.now()-hit.receivedAt<CHART_WARM_TTL)continue;
    tasks.push(async()=>{
      const candles=await fetchDirectCryptoCandles(pair,tf,250);
      if(version!==sessionVersion||terminalMode!=='provider'||!candles?.bars?.length)return;
      const entry={pair,interval:tf,bars:candles.bars,quote:cryptoQuoteFor(pair),source:candles.source,venue:candles.venue};
      cryptoChartCache.set(key,{data:entry,receivedAt:Date.now()});
      writeSessionChartCache(`crypto|${key}`,entry);
      while(cryptoChartCache.size>40)cryptoChartCache.delete(cryptoChartCache.keys().next().value);
    });
  }
  if(tasks.length)runGentleWarmup(tasks,version);
}
function prewarmCryptoTimeframes(){}
async function loadCryptoChart(pair=cryptoSelectedPair,tf=cryptoResolution){
  if(!pro()||terminalMode!=='provider')return;
  stopChartWarmup();
  const version=sessionVersion,seq=++cryptoSequence,cacheKey=`${pair}|${tf}`;
  let cached=cryptoChartCache.get(cacheKey);
  if(!cached){
    const saved=readSessionChartCache(`crypto|${cacheKey}`);
    if(saved){cached={data:saved,receivedAt:saved.receivedAt};cryptoChartCache.set(cacheKey,cached);}
  }
  const warm=cached&&Date.now()-cached.receivedAt<CHART_WARM_TTL?cached.data:null;
  if(warm){
    cryptoChartData={...warm,quote:cryptoQuoteFor(pair)||warm.quote};
    cryptoLoading=false;
    if(surface==='workspace'&&!dialog?.open){
      if(terminalView==='crypto'){if(!refreshCryptoDesk())renderTerminal();}
      else if(terminalView==='overview'&&overviewAssetKind==='crypto'){if(!refreshProviderOverview())renderTerminal();}
    }
    if(Date.now()-cached.receivedAt<30000){prewarmCryptoCharts(tf,version);return;}
  }else{
    cryptoLoading=true;
    if(surface==='workspace'&&!dialog?.open){
      if(terminalView==='crypto'){if(!refreshCryptoDesk())renderTerminal();}
      else if(terminalView==='overview'&&overviewAssetKind==='crypto'){if(!refreshProviderOverview())renderTerminal();}
    }
  }
  try{
    const existingQ=cryptoQuoteFor(pair);
    const directCandles=await fetchDirectCryptoCandles(pair,tf,250);
    if(version!==sessionVersion||seq!==cryptoSequence||terminalMode!=='provider')return;
    let candles=directCandles,quote=existingQ;
    if(!candles){
      const quoteFresh=existingQ&&Number.isFinite(Number(existingQ.price))&&(directCryptoWsLive||Date.now()-Date.parse(existingQ.asOf||0)<12000);
      [candles,quote]=await Promise.all([
        api('product-crypto',{params:{operation:'candles',pair,interval:tf,limit:250}}),
        quoteFresh?Promise.resolve(existingQ):api('product-crypto',{params:{operation:'quote',pair}}).catch(()=>existingQ),
      ]);
    }else if(!existingQ?.price){
      const lastBar=candles.bars.at(-1);
      if(lastBar)quote={pair,price:String(lastBar.close),bid:String(lastBar.close),ask:String(lastBar.close),asOf:lastBar.time,source:candles.source};
    }
    if(version!==sessionVersion||seq!==cryptoSequence||terminalMode!=='provider')return;
    const next={pair,interval:tf,bars:candles.bars||[],quote:quote||cryptoQuoteFor(pair),source:candles.source,venue:candles.venue};
    cryptoChartData=next;
    if(next.bars.length){
      cryptoChartCache.set(cacheKey,{data:next,receivedAt:Date.now()});
      writeSessionChartCache(`crypto|${cacheKey}`,next);
      while(cryptoChartCache.size>40)cryptoChartCache.delete(cryptoChartCache.keys().next().value);
    }
    if(quote?.pair){
      const idx=cryptoQuotes.findIndex(item=>item.pair===quote.pair);
      if(idx>=0)cryptoQuotes[idx]=quote;else cryptoQuotes.push(quote);
    }
    cryptoLoading=false;
    if(surface==='workspace'&&!dialog?.open){
      if(terminalView==='crypto'){if(!refreshCryptoDesk())renderTerminal();}
      else if(terminalView==='overview'&&overviewAssetKind==='crypto'){if(!refreshProviderOverview())renderTerminal();}
    }
    prewarmCryptoCharts(tf,version);
  }catch{
    if(version===sessionVersion&&seq===cryptoSequence){
      cryptoLoading=false;
      if(surface==='workspace'&&!dialog?.open){
        if(terminalView==='crypto'){if(!warm){if(!refreshCryptoDesk())renderTerminal();}else setChartLoadingState(false);}
        else if(terminalView==='overview'&&overviewAssetKind==='crypto'){if(!warm){if(!refreshProviderOverview())renderTerminal();}else setChartLoadingState(false);}
      }
    }
  }
}
async function loadCryptoWorkspace(){
  if(!pro()||terminalMode!=='provider')return;
  await Promise.allSettled([loadCryptoQuotes(),loadCryptoChart(cryptoSelectedPair,cryptoResolution),loadCryptoSpot()]);
}
function syncCryptoTicketEstimate(){
  const form=el('#crypto-trade-form',root);
  if(!form)return;
  const meta=cryptoMeta(cryptoSelectedPair),q=cryptoQuoteFor(cryptoSelectedPair),buy=cryptoSpotSide!=='sell';
  const px=Number(buy?(q?.ask||q?.price||0):(q?.bid||q?.price||0));
  const usd=Number(form.elements?.notionalUsd?.value||0);
  const unitsEl=el('[data-est-units]',form),feeEl=el('[data-est-fee]',form);
  if(unitsEl)unitsEl.textContent=px>0&&usd>0?`${L('Est.','Est.')} ${(usd/px).toFixed(usd/px<1?5:3)} ${meta.symbol}`:L('Est. — units','Est. — enheter');
  if(feeEl){
    const spreadTxt=q?.spreadBps!=null?`${decimal(Number(q.spreadBps).toFixed(1))} bps`:'—';
    feeEl.textContent=`${L('Fee','Gebyr')} $${(Math.max(0,usd)*0.001).toFixed(2)} · ${L('Spread','Spread')} ${spreadTxt}`;
  }
}
async function updateCryptoBracketAudit(applyOptimal=false){
  const form=el('#crypto-trade-form',root),out=el('[data-tb-audit]',form||root);
  if(!form||!out)return;
  const q=cryptoQuoteFor(cryptoSelectedPair),buy=cryptoSpotSide!=='sell';
  const entry=Number(buy?(q?.ask||q?.price||0):(q?.bid||q?.price||0));
  if(!(entry>0)){out.textContent=L('Awaiting live NBBO to size risk.','Venter på direkte NBBO for risikoberegning.');chart?.setPreviewBracket?.(null);return;}
  try{
    const {computeThetaRiskGuard}=await import('/terminal/price-alerts.mjs?v=1');
    const wallet=cryptoSpotWallet||{cashUsd:100000,positions:[]};
    const posVal=(wallet.positions||[]).reduce((s,p)=>s+Number(cryptoQuoteFor(p.pair)?.price||p.avgCostUsd||0)*Number(p.quantity||0),0);
    const equity=Number(wallet.cashUsd||100000)+posVal;
    const slIn=el('[data-tb-field="sl"]',form),tpIn=el('[data-tb-field="tp"]',form);
    const tc=chart?.thetaCloud||null;
    const res=computeThetaRiskGuard({
      entry,
      stopLoss:applyOptimal?null:Number(slIn?.value||0),
      takeProfit:applyOptimal?null:Number(tpIn?.value||0),
      accountEquity:equity,
      riskPct:cryptoBracketDraft.riskPct||1,
      side:buy?'buy':'sell',
      thetaCloud:tc,
      feeBps:10,
    });
    if(applyOptimal&&res.valid){
      const d=cryptoPriceDecimals(entry);
      if(slIn){slIn.value=res.optimalSl.toFixed(d);cryptoBracketDraft.sl=slIn.value;}
      if(tpIn){tpIn.value=res.optimalTp.toFixed(d);cryptoBracketDraft.tp=tpIn.value;}
      const usdIn=form.elements?.notionalUsd;
      if(usdIn&&res.positionUsd>=10){usdIn.value=res.positionUsd.toFixed(2);syncCryptoTicketEstimate();}
    }
    if(!res.valid){
      out.innerHTML=`<span class="negative">${L('Stop must sit on the risk side and target on the reward side.','Stopp må ligge på risikosiden og mål på gevinstsiden.')}</span>`;
      chart?.setPreviewBracket?.(null);
      return;
    }
    chart?.setPreviewBracket?.({entry,sl:res.stopLoss,tp:res.takeProfit,side:buy?'buy':'sell'});
    out.innerHTML=`<div class="pt-tb-metrics number"><span>R:R <b>1:${res.rMultiple.toFixed(2)}</b></span><span>${L('Size','Størrelse')} <b>$${Math.round(res.positionUsd).toLocaleString('en-US')}</b></span><span>${L('Risk','Risiko')} <b class="negative">-$${Math.round(res.riskUsd)}</b></span></div>${res.stopInNoiseTrap?`<p class="pt-tb-trap">${L('Stop-Hunt Guard: SL sits inside','Stoppjakt-vern: SL ligger i')} ±${res.noiseFloorPct.toFixed(2)}% ${L('intrabar noise — click Use θ SL/TP.','støysone — klikk Bruk θ SL/TP.')}</p>`:`<p class="pt-tb-ok">${L('Clears intrabar noise cone','Klarer intrabar-støy')} (±${res.noiseFloorPct.toFixed(2)}%)</p>`}`;
  }catch{}
}
function bindCryptoTradeForm(){
  if(terminalView!=='crypto')return;
  const form=el('#crypto-trade-form',root);
  if(form){
    form.addEventListener('input',event=>{
      if(event.target?.name==='notionalUsd')syncCryptoTicketEstimate();
      const tb=event.target?.dataset?.tbField;
      if(tb==='sl'||tb==='tp'){cryptoBracketDraft[tb]=event.target.value;void updateCryptoBracketAudit(false);}
    });
    const det=el('.pt-theta-bracket',form);
    if(det)det.addEventListener('toggle',()=>{
      cryptoBracketOpen=det.open;
      if(det.open)void updateCryptoBracketAudit(false);
      else chart?.setPreviewBracket?.(null);
    });
    if(cryptoBracketOpen)void updateCryptoBracketAudit(false);
  }
  bindForm('#crypto-trade-form',async data=>{
    const op=cryptoSpotSide==='sell'?'spot_sell':'spot_buy';
    const res=await post('product-crypto',{operation:op,pair:cryptoSelectedPair,notionalUsd:Number(data.notionalUsd)});
    cryptoSpotWallet=res.wallet||cryptoSpotWallet;
    if(res.quote?.pair){const idx=cryptoQuotes.findIndex(i=>i.pair===res.quote.pair);if(idx>=0)cryptoQuotes[idx]=res.quote;}
    if(!refreshCryptoDesk())renderTerminal();
    patchHoldingsWidget();
    notify(`${op==='spot_buy'?L('Bought','Kjøpte'):L('Sold','Solgte')} ${decimal(String(res.fill.quantity))} ${res.fill.symbol} @ $${cryptoPriceText(res.fill.price)} (${L('paper','papir')})`,'success');
  });
}
function productionChartPanel(){
  if(terminalMode!=='sample'&&terminalView==='overview'&&overviewAssetKind==='crypto')return cryptoChartPanel(true);
  const adv=isAdvancedMode(),market=chartMarket(),sample=terminalMode==='sample',quote=sample?market?.quote:marketData?.quote,symbol=selectedInstrument?.symbol||L('Select a market','Velg et marked'),change=quote?.changePercent??(sample?null:watchPrice(selectedInstrument?.id)?.changePercent),empty=market?null:chartEmptyText(quote,symbol),barsKey=({'1m':'bars','5m':'bars5m','15m':'bars15m','1h':'bars1h','4h':'bars4h','1d':'bars1d'})[resolution],activeBars=market?.[barsKey]||market?.bars,heldPos=!sample?(currentConnection()?.positions||[]).find(p=>p.instrumentId===selectedInstrument?.id||p.symbol===selectedInstrument?.symbol):null;
  const alertCnt=sample?0:activePriceAlertsCount();
  const indList=adv?[['ema9','EMA 9'],['vwap','VWAP'],['theta','θ Cloud'],['vpvr','VPVR']]:[['ema9',L('Trend EMA','Trend EMA')],['vwap','VWAP'],['theta',L('Forecast','Prognose')]];
  const tfList=adv?['1m','5m','15m','1h','1d']:['5m','15m','1h','1d'];
  const emptyCryptoCards=(!market&&pro()&&cryptoQuotes.length>0)?`<div class="pt-empty-crypto-row">${['BTC-USD','ETH-USD','SOL-USD'].map(pair=>{const q=cryptoQuoteFor(pair),sym=pair.split('-')[0],chg=q?.change24hPct,tone=chg>0?'positive':chg<0?'negative':'muted';return `<button type="button" class="pt-empty-crypto-card" data-product="${terminalView==='overview'?'overview-crypto-select':'crypto-select'}" data-pair="${esc(pair)}">${terminalCryptoGlyph(sym)}<span class="pt-ec-sym"><strong>${sym}</strong><small>24/7 Live</small></span><span class="pt-ec-px number"><b>${q?'$'+cryptoPriceText(q.price):'—'}</b><em class="${tone}">${chg!=null?`${chg>0?'+':''}${terminalPercent(chg)}%`:'—'}</em></span></button>`;}).join('')}</div>`:'';
  return `<section class="panel chart-panel ${terminalChartExpanded?'chart-expanded':''}${adv&&splitChartOpen?' is-split':''}${marketLoading?' is-loading':''}" id="chart-panel" aria-label="${L('Market chart','Markedsgraf')}"><div class="chart-header"><div class="chart-symbol">${adv&&splitChartOpen?`<button type="button" class="pt-link-chip${linkGroup?' is-linked':''}" data-product="cycle-link-group" title="${L('Sync link group','Synk koblingsgruppe')}">${linkGroup||'□'}</button>`:''}${terminalInstrumentGlyph(selectedInstrument?.symbol||market?.symbol)}<strong>${esc(symbol)}</strong><span class="chart-company">${esc(selectedInstrument?.name===symbol?'':selectedInstrument?.name||'')}</span></div><div class="chart-quote"><strong id="product-chart-value"${quote?'':' data-empty="1"'} class="chart-price number">${quote?sample?decimal(String(quote.priceMinor/100)):decimal(quote.price):'—'}</strong>${change!=null?`<span class="chart-change ${change>0?'positive':change<0?'negative':''}">${change>0?'+':''}${terminalPercent(change)}%</span>`:''}</div><div class="timeframes" role="group" aria-label="${L('Chart timeframe','Grafintervall')}">${tfList.map(value=>button(value==='1d'?'D':value,'product-timeframe',resolution===value?'selected':'',`data-resolution="${value}" aria-pressed="${resolution===value}"`)).join('')}${adv?`<button type="button" class="pt-split-toggle${splitChartOpen?' selected':''}" data-product="toggle-split-chart" aria-pressed="${splitChartOpen}" title="${L('Toggle dual split chart','Veksle todelt graf')}">2×</button>`:''}${terminalIconButton(terminalChartExpanded?L('Collapse chart','Lukk utvidet graf'):L('Expand chart','Utvid grafen'),'terminal-expand-chart','arrows-maximize',`aria-pressed="${terminalChartExpanded}"`)}</div></div><div class="chart-meta"><div class="chart-indicators">${indList.map(([key,label])=>button(label,'chart-indicator',`pt-indicator ${chartIndicators[key]?'selected':''}`,`data-indicator="${key}" aria-pressed="${chartIndicators[key]}"`)).join('')}${adv?chartIndicatorsPopover():''}<span class="muted">${sample?L('Sample replay','Eksempelavspilling'):esc(chartHistoryLabel())}</span></div>${adv?chartTelemetryStrip(activeBars,quote,heldPos,false,market?.priceScale||100,true):''}<span class="pt-chart-ccy">${esc(market?.currency||selectedInstrument?.currency||'USD')}</span></div>${market?`<p class="chart-provenance">${esc(terminalChartProvenance(quote,sample))}</p><div class="pt-chart-stage${adv&&splitChartOpen?' is-split':''}${adv&&chartDrawRailOpen?' has-draw-rail':''}">${chartLeftDrawRail(true)}<div class="chart-surface"><canvas tabindex="0" role="img" aria-label="${L('Candlestick chart','Lysestakegraf')}"></canvas><div class="chart-tooltip"></div><div class="chart-controls"><button data-chart-action="in" aria-label="${L('Zoom in','Zoom inn')}">+</button><button data-chart-action="out" aria-label="${L('Zoom out','Zoom ut')}">−</button><button data-chart-action="reset">${L('Reset','Tilbakestill')}</button></div></div>${adv?splitChartPaneHtml():''}</div>`:`<div class="p-chart-empty" ${marketLoading?'role="status" aria-live="polite"':''}><p class="chart-provenance">${quote?esc(terminalChartProvenance(quote,false)):''}</p><div class="pt-chart-empty-icon">${terminalIcon('chart-candle')}</div><h2>${esc(empty[0])}</h2><p>${esc(empty[1])}</p>${emptyCryptoCards}<div class="p-actions">${pro()?terminalButton(L('Switch to 24/7 Crypto','Bytt til 24/7 Krypto'),'switch-live-crypto','arrow-right','primary'):''}${terminalButton(L('Explore sample','Se eksempel'),'mode-sample','player-play',pro()?'':'primary')}${terminalButton(L('Find instrument','Finn instrument'),'terminal-search','search')}</div><span class="p-meta">${rawStateName(dataState(snapshot?.readiness?.market,pro()))} · ${L('No illustrative prices in production','Ingen eksempelkurser i produksjon')}</span></div>`}<div class="chart-footer">${terminalView==='trade'?'':terminalButton(L('Trade','Handle'),'broker-order','adjustments-horizontal','primary',sample||!selectedInstrument||!connectionCanTrade()?'disabled':'')}${engineAccess()?terminalButton(L('AI Check','KI-sjekk'),'intraday-check','activity'):terminalButton(L('Signals','Signaler'),'terminal-view','activity','',`data-view="research"`)}${terminalButton(`${L('Alerts','Varsler')}${alertCnt?`<em class="pt-alert-count">${alertCnt}</em>`:''}`,'price-alerts','bell','',sample?'disabled':'')}${adv?chartProDrawBar(Boolean(market)):''}${adv?terminalIconButton(L('Chart data','Grafdata'),'terminal-chart-data','list'):''}${tickRateControl(sample,true)}</div>${market?`<details class="chart-data"><summary>${L('Recent candles & keyboard guide','Siste kurspunkter og tastaturveiledning')}</summary><p class="p-meta">${L('Arrow keys pan · Shift+Drag measures · Double-click resets · +/− zoom.','Piltaster flytter · Shift+Dra måler · Dobbeltklikk nullstiller · +/− zoomer.')}</p><div class="p-table-wrap" role="region" tabindex="0" aria-label="${L('Scrollable data table','Rullbar datatabell')}"></div></details>`:''}</section>`;
}

function refreshProviderOverview(){
  if(terminalMode!=='provider'||terminalView!=='overview'||surface!=='workspace'||dialog?.open||!user()||!isTerminal()||workspaceDraftFocused()||location.origin!==siteOrigin('invest'))return false;
  const current=el('#chart-panel',root),watch=el('.pt-watchlist',root),context=el('.pt-modebar',root);
  if(!current||!context||!el('.main-grid',root))return false;
  const parse=html=>{const template=document.createElement('template');template.innerHTML=html;return template.content.firstElementChild;};
  const next=parse(deskWidget('chart',productionChartPanel())),market=chartMarket(),oldSurface=el('.chart-surface',current);
  const reusable=market&&chart&&chart.container===oldSurface&&chartViewKey?.startsWith('provider|')&&chart.market?.currency===market.currency;
  if(market&&chart&&!reusable)return false;
  const focused=root.contains(document.activeElement)?document.activeElement:null,focusData=focused?.dataset?{...focused.dataset}:null;
  const details=el('.chart-data',current),table=details&&el('.p-table-wrap',details);
  const tableState=details?{open:details.open,top:table?.scrollTop||0,left:table?.scrollLeft||0}:null;
  const list=watch&&el('.table-wrap',watch),listTop=list?.scrollTop||0,listLeft=list?.scrollLeft||0;
  if(reusable){
    const previousKey=chartViewKey,viewState=chart.getViewState?.();
    if(viewState&&previousKey)chartViews.set(previousKey,viewState);
    // Update against the existing layout before replacing quote labels.
    chartViewKey=chartCacheKey();
    chart.update(market,{timeframe:resolution,indicators:{...chartIndicators},avgEntryPrice:activeAvgEntryPrice(),levels:activeChartLevels()});
    const saved=chartViews.get(chartViewKey);if(saved&&chartViewKey!==previousKey)chart.restoreViewState?.(saved);
    // Never detach the canvas or its zoom controls: moving a focused node to a
    // detached template loses browser focus even when its identity survives.
    for(const selector of ['.chart-symbol','.chart-quote','.chart-provenance'])el(selector,current).replaceWith(el(selector,next));
    const fromMeta=el('.chart-meta',next),toMeta=el('.chart-meta',current);
    if(fromMeta&&toMeta)toMeta.replaceWith(fromMeta);
    for(const control of current.querySelectorAll('[data-product="product-timeframe"],[data-product="chart-indicator"]')){
      const selector=control.dataset.product==='product-timeframe'?`[data-resolution="${control.dataset.resolution}"]`:`[data-indicator="${control.dataset.indicator}"]`,from=el(selector,next);
      if(from){control.className=from.className;control.setAttribute('aria-pressed',from.getAttribute('aria-pressed'));}
    }
    explainDisabledActions(next);
    const fromFooter=el('.chart-footer',next),toFooter=el('.chart-footer',current);
    if(fromFooter&&toFooter&&fromFooter.outerHTML!==toFooter.outerHTML)toFooter.replaceWith(fromFooter);
    if(current.className!==next.className)current.className=next.className;
  }else{destroyChart();current.replaceWith(next);}
  const displayed=reusable?current:next,nextDetails=el('.chart-data',displayed);
  if(nextDetails&&tableState){nextDetails.open=tableState.open;if(tableState.open)syncChartDataTable(nextDetails);const target=el('.p-table-wrap',nextDetails);if(target&&tableState.open){if(tableState.top)target.scrollTop=tableState.top;if(tableState.left)target.scrollLeft=tableState.left;}}
  if(watch){
    const nextWatch=parse(deskWidget('watchlist',marketListPanel()));
    if(watch.outerHTML!==nextWatch.outerHTML){
      watch.replaceWith(nextWatch);
      const nextList=el('.table-wrap',nextWatch);if(nextList){if(listTop)nextList.scrollTop=listTop;if(listLeft)nextList.scrollLeft=listLeft;}
    }
  }
  const nextModebar=parse(terminalModebar());
  if(nextModebar.outerHTML!==context.outerHTML){
    const curActions=el('.pt-mode-actions',context),nextActions=el('.pt-mode-actions',nextModebar);
    const curBadges=[...context.querySelectorAll('.pt-context > .badge')].map(n=>n.outerHTML).join('');
    const nextBadges=[...nextModebar.querySelectorAll('.pt-context > .badge')].map(n=>n.outerHTML).join('');
    if(curActions&&nextActions&&curActions.innerHTML===nextActions.innerHTML&&curBadges===nextBadges){
      const curAcc=el('#terminal-chart-access',context),nextAcc=el('#terminal-chart-access',nextModebar);
      if(curAcc&&nextAcc&&curAcc.textContent!==nextAcc.textContent)curAcc.textContent=nextAcc.textContent;
      const curSt=el('.pt-context .p-status',context),nextSt=el('.pt-context .p-status',nextModebar);
      if(curSt&&nextSt){
        if(curSt.textContent!==nextSt.textContent)curSt.textContent=nextSt.textContent;
        if(curSt.dataset.state!==nextSt.dataset.state)curSt.dataset.state=nextSt.dataset.state;
      }
    }else{
      context.replaceWith(nextModebar);
    }
  }
  // The same renderers remain authoritative for prices, freshness, access and
  // selected-instrument news. Unrelated account/broker panels stay in place.
  const feed=el('.pt-terminal-news',root);
  if(feed&&!feed.contains(document.activeElement)){const html=deskWidget('news',terminalNewsPanel());if(feed.outerHTML!==html)feed.replaceWith(parse(html));}
  const kpiStrip=el('.kpis',root);
  if(kpiStrip&&!kpiStrip.contains(document.activeElement)){
    const {order,hidden}=terminalLayout(),top=order.slice(0,6).filter(id=>!hidden.includes(id));
    if(top.length&&top.every(id=>METRICS.includes(id))){
      const freshMetrics=terminalMetrics();
      const kpiHtml=`<div class="kpis" data-slots="${top.length}">${top.map(id=>deskWidget(id,freshMetrics[METRICS.indexOf(id)])).join('')}</div>`;
      if(kpiStrip.outerHTML!==kpiHtml)kpiStrip.replaceWith(parse(kpiHtml));
    }
  }
  refreshExtraWidgets('candle','research');
  patchLiveDock();
  if(!reusable)mountChart();
  explainDisabledActions(displayed);
  if(focused&&!focused.isConnected&&focusData?.product)[...root.querySelectorAll('[data-product]')].find(node=>Object.entries(focusData).every(([key,value])=>node.dataset[key]===value))?.focus({preventScroll:true});
  return true;
}

function refreshSampleChart(){
  // A sample selection changes only chart context, never the account or feeds.
  // Keep the live canvas and delegated controls instead of rebuilding the desk.
  if(terminalMode!=='sample'||surface!=='workspace'||dialog?.open||!['overview','markets','trade'].includes(terminalView)||!chart)return false;
  const panel=el('#chart-panel',root),market=chartMarket();
  if(!panel||!market||chart.container!==el('.chart-surface',panel))return false;
  const template=document.createElement('template');template.innerHTML=deskWidget(panel.dataset.deskWidget,productionChartPanel());
  const next=template.content.firstElementChild;
  const selectors=['.chart-symbol','.chart-quote','.chart-meta','.chart-provenance','.chart-data'];
  if(selectors.some(selector=>!el(selector,panel)||!el(selector,next)))return false;
  const focused=root.contains(document.activeElement)?document.activeElement:null;
  const focusData=focused?.dataset?{...focused.dataset}:null;
  const oldDetails=el('.chart-data',panel),table=el('.p-table-wrap',oldDetails);
  const open=oldDetails.open,tableTop=table?.scrollTop||0,tableLeft=table?.scrollLeft||0;
  const previousKey=chartViewKey,viewState=chart.getViewState?.();
  if(viewState&&previousKey)chartViews.set(previousKey,viewState);
  // Read chart geometry before changing labels, avoiding a forced desk layout.
  // Its ResizeObserver still redraws if the resulting panel size really changes.
  chartViewKey=chartCacheKey();
  chart.update(market,{timeframe:resolution,indicators:{...chartIndicators}});
  const saved=chartViews.get(chartViewKey);if(saved&&chartViewKey!==previousKey)chart.restoreViewState?.(saved);
  for(const selector of selectors)el(selector,panel).replaceWith(el(selector,next));
  for(const control of panel.querySelectorAll('[data-product="product-timeframe"]')){const selected=control.dataset.resolution===resolution;control.classList.toggle('selected',selected);control.setAttribute('aria-pressed',String(selected));}
  const details=el('.chart-data',panel);details.open=open;if(open)syncChartDataTable(details);
  const nextTable=el('.p-table-wrap',details);if(nextTable&&open){if(tableTop)nextTable.scrollTop=tableTop;if(tableLeft)nextTable.scrollLeft=tableLeft;}
  for(const control of root.querySelectorAll('.watch-table [data-product="market-select"]'))control.closest('tr')?.classList.toggle('selected',control.dataset.instrument===selectedInstrument?.symbol);
  const signal=el('.pt-signal',root);if(signal)signal.outerHTML=deskWidget(signal.dataset.deskWidget,terminalSignalPanel());
  const kpiStrip=el('.kpis',root);
  if(kpiStrip&&!kpiStrip.contains(document.activeElement)){
    const {order,hidden}=terminalLayout(),top=order.slice(0,6).filter(id=>!hidden.includes(id));
    if(top.length&&top.every(id=>METRICS.includes(id))){
      const freshMetrics=terminalMetrics();
      const kpiHtml=`<div class="kpis" data-slots="${top.length}">${top.map(id=>deskWidget(id,freshMetrics[METRICS.indexOf(id)])).join('')}</div>`;
      if(kpiStrip.outerHTML!==kpiHtml)kpiStrip.outerHTML=kpiHtml;
    }
  }
  refreshExtraWidgets('candle','research');
  const account=el('.pt-account-summary',root);if(account)account.outerHTML=terminalAccountSummary();
  if(focused&&!focused.isConnected&&focusData?.product)[...root.querySelectorAll('[data-product]')].find(node=>Object.entries(focusData).every(([key,value])=>node.dataset[key]===value))?.focus({preventScroll:true});
  return true;
}

const chartTableSources = new WeakMap();
function syncChartDataTable(details) {
  if (!details?.open) return;
  const market = chartMarket(), table = el('.p-table-wrap', details), activeRes = terminalView === 'crypto' ? cryptoResolution : resolution;
  if (!market || !table) return;
  const bars = market[({ '1m': 'bars', '5m': 'bars5m', '15m': 'bars15m', '1h': 'bars1h', '4h': 'bars4h', '1d': 'bars1d' })[activeRes]] || market.bars;
  const current = chartTableSources.get(table);
  if (current?.bars === bars && current?.resolution === activeRes && current?.locale === locale) return;
  table.innerHTML = chartTable(market);
  chartTableSources.set(table, { bars, resolution: activeRes, locale });
}

function chartTable(market){const activeRes=terminalView==='crypto'?cryptoResolution:resolution,bars=market[({'1m':'bars','5m':'bars5m','15m':'bars15m','1h':'bars1h','4h':'bars4h','1d':'bars1d'})[activeRes]]||market.bars||[];return `<table><caption>${L('Last available completed candles','Siste tilgjengelige fullførte kurspunkter')} · ${esc(market.currency||'USD')}</caption><thead><tr><th>${L('Time','Tid')}</th><th>O</th><th>H</th><th>L</th><th>C</th><th>${L('Volume','Volum')}</th></tr></thead><tbody>${bars.slice(-20).map(bar=>`<tr><td>${date(bar.time)}</td>${[bar.open,bar.high,bar.low,bar.close].map(value=>`<td class="p-mono">${decimal(String(value/(market.priceScale||100)))}</td>`).join('')}<td class="p-mono">${decimal(bar.volume)}</td></tr>`).join('')}</tbody></table>`;}
function resolveSplitMarket(){
  if(!splitChartOpen)return null;
  if(terminalMode==='sample'){
    const m=sampleState?.markets?.[splitSymbol]||Object.values(sampleState?.markets||{})[1]||Object.values(sampleState?.markets||{})[0];
    return m||null;
  }
  const cHit=cryptoChartCache.get(`${splitSymbol}|${cryptoResolution}`)||cryptoChartCache.get(`${splitSymbol}|5m`);
  if(cHit?.data?.bars?.length){
    const bars=terminalChartBars(cHit.data.bars);
    const q=cryptoQuoteFor(splitSymbol)||cHit.data.quote;
    return {symbol:splitSymbol,currency:'USD',priceScale:100000000,priceDecimals:Number(q?.price||0)>=1000?2:4,bars,bars5m:bars,quote:q?{priceMinor:Number(q.price)*100000000,asOf:q.asOf,streamed:true}:null};
  }
  const sHit=marketReadCache.get(marketReadKey(splitSymbol,resolution));
  if(sHit?.data?.bars?.length){
    const bars=terminalChartBars(sHit.data.bars);
    const q=watchPrice(splitSymbol)||sHit.data.quote;
    return {symbol:splitSymbol.split(':')[1]||splitSymbol,currency:'USD',priceScale:100000000,priceDecimals:2,bars,bars5m:bars,quote:q?{priceMinor:Number(q.price)*100000000,asOf:q.asOf,streamed:Boolean(q.streamed)}:null};
  }
  return chartMarket();
}
function mountSplitChart(){
  if(splitChart){splitChart.destroy();splitChart=null;}
  if(!splitChartOpen||!root)return;
  const container=el('.pt-split-surface',root),market=resolveSplitMarket();
  if(!container||!market)return;
  splitChart=new MarketChart(container,{t:key=>({warmupChart:L('No candles yet.','Ingen kurspunkter ennå.'),event:L('Event','Hendelse'),chart:L('chart','graf'),bars:L('bars','stolper'),lastPrice:L('last','siste'),chartKeyboard:''})[key]||key,time:terminalTime,date,day:terminalDay});
  splitChart.update(market,{timeframe:resolution,indicators:{ema9:chartIndicators.ema9,ema20:chartIndicators.ema20,vwap:chartIndicators.vwap,theta:chartIndicators.theta}});
}
function syncDrawToolbarUi(){
  const footer=el('#chart-panel .chart-footer',root);
  const bar=footer&&el('.pt-pro-draw-bar',footer);
  if(bar)bar.replaceWith(parseHtmlNode(chartProDrawBar(Boolean(chartMarket()))));
  const stage=el('#chart-panel .pt-chart-stage',root);
  if(stage){
    stage.classList.toggle('has-draw-rail',Boolean(isAdvancedMode()&&chartDrawRailOpen));
    const rail=el('.pt-draw-rail',stage);
    const nextHtml=chartLeftDrawRail(Boolean(chartMarket()));
    if(rail&&nextHtml)rail.replaceWith(parseHtmlNode(nextHtml));
    else if(!rail&&nextHtml)stage.prepend(parseHtmlNode(nextHtml));
    else if(rail&&!nextHtml)rail.remove();
  }
}
function mountChart(){if(chart)return;destroyChart();const container=el('#chart-panel > .pt-chart-stage > .chart-surface, #chart-panel > .chart-surface',root)||el('.chart-surface',root),market=chartMarket(),isCrypto=terminalView==='crypto'||(terminalView==='overview'&&overviewAssetKind==='crypto'),activeRes=isCrypto?cryptoResolution:resolution;if(!container||!market)return;chart=new MarketChart(container,{t:key=>({warmupChart:L('No completed candles for this interval.','Ingen fullførte kurspunkter for intervallet.'),event:L('Event','Hendelse'),chart:L('candlestick chart','lysestakegraf'),bars:L('candles','kurspunkter'),lastPrice:L('last price','siste kurs'),chartKeyboard:L('Arrow keys pan. Plus and minus zoom. Data table follows.','Piltaster flytter. Pluss og minus zoomer. Datatabell følger.')})[key]||key,time:terminalTime,date,day:terminalDay,onDrawChange:(_cnt,tool)=>{chartDrawTool=tool;syncDrawToolbarUi();}});chartViewKey=chartCacheKey();chart.setMagnet(chartMagnetOn);chart.setDrawingsVisible(chartDrawingsVisible);chart.update(market,{timeframe:activeRes,indicators:{...chartIndicators},avgEntryPrice:activeAvgEntryPrice(),levels:activeChartLevels()});if(chartDrawTool!=='none')chart.setDrawTool(chartDrawTool);const saved=chartViews.get(chartViewKey);if(saved)chart.restoreViewState?.(saved);if(splitChartOpen)mountSplitChart();}
function sampleNewsPanel(){const items=sampleState?.news||[];return panel(L('Sample newsroom','Eksempelnyheter'),`<p class="pt-section-note">${L('Fixed fictional stories for the replay. These are not current financial news.','Faste fiktive saker for avspillingen. Dette er ikke aktuelle finansnyheter.')}</p><div class="pt-news-feed">${items.map(item=>`<article><p class="p-source">${L('Fictional sample','Fiktivt eksempel')} · ${date(item.publishedAt)}</p><h3>${esc(item.title)}</h3>${item.summary?`<p>${esc(item.summary)}</p>`:''}<p class="p-meta">${esc((item.symbols||[]).join(' · '))}</p></article>`).join('')||`<div class="pt-empty"><h3>${L('No sample stories at this time','Ingen eksempelsaker på dette tidspunktet')}</h3><p>${L('The replay only shows stories published before its current timestamp.','Avspillingen viser bare saker publisert før gjeldende avspillingstidspunkt.')}</p></div>`}</div>`);}
function sampleCalendarPanel(){return panel(L('Sample event calendar','Eksempelets hendelseskalender'),`<p class="pt-section-note">${L('Fixed fictional events. Times are local; reminders and background updates are disabled.','Faste fiktive hendelser. Tidene er lokale; påminnelser og bakgrunnsoppdateringer er deaktivert.')}</p><div class="p-table-wrap" role="region" tabindex="0" aria-label="${L('Scrollable data table','Rullbar datatabell')}"><table><caption>${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}</caption><thead><tr><th>${L('Time','Tid')}</th><th>${L('Event','Hendelse')}</th><th>${L('Actual','Faktisk')}</th><th>${L('Consensus','Konsensus')}</th><th>${L('Status','Status')}</th></tr></thead><tbody>${(sampleState?.calendar||[]).map(item=>`<tr><td>${date(item.scheduledAt)}</td><th scope="row">${esc(item.title)}<small>${esc(item.country||item.currency||'')}</small></th><td class="number">${esc(item.actual??'—')}</td><td class="number">${esc(item.consensus??'—')}</td><td>${stateLabel(item.status||'scheduled')}</td></tr>`).join('')||`<tr><td colspan="5">${L('No events in this sample','Ingen hendelser i dette eksempelet')}</td></tr>`}</tbody></table></div>`);}
function engineStrategyPanel(){const connection=currentConnection();return panel(L('Strategy & engine','Strategi og handelsmotor'),`<div class="p-actions"><span class="p-status">${connection?.automationEnabled?L('Automation enabled','Automatisering aktivert'):L('Automation stopped','Automatisering stanset')}</span>${status('worker',pro())}</div><ul class="p-list">${strategies.slice(0,4).map(strategy=>`<li><strong>${esc(strategy.name)}</strong><span class="p-meta">${esc(strategy.instrumentId)} · SMA ${strategy.fast}/${strategy.slow} · v${strategy.version} · ${strategy.enabled?L('enabled','aktivert'):L('disabled','deaktivert')}</span>${button(L('Edit strategy','Rediger strategi'),'edit-strategy','',`data-id="${esc(strategy.id)}" ${!pro()?'disabled':''}`)}</li>`).join('')||`<li class="p-meta">${L('Save a supported strategy, bind its account, then review risk and automation consent separately. Signing in never starts the engine.','Lagre en støttet strategi, knytt den til kontoen og gå deretter gjennom risiko og automatiseringssamtykke separat. Innlogging starter aldri handelsmotoren.')}</li>`}</ul><div class="p-actions">${button(L('New strategy','Ny strategi'),'new-strategy','',!pro()?'disabled':'')}${button(L('Enable automation','Aktiver automatisering'),'automation-consent','p-primary',!pro()||!connection||terminalMode==='sample'?'disabled':'')}${button(L('Stop automation','Stans automatisering'),'broker-stop','p-danger',!connection?'disabled':'')}</div><p class="p-source">${L('Execution runs in a separate worker. A running state requires a verified heartbeat. Stop prevents new entries; existing broker orders and protective stops remain active.','Utførelse kjører i en separat bakgrunnsprosess. Kjørende status krever bekreftet livstegn. Stopp hindrer nye innganger; eksisterende meglerordrer og beskyttelsesordrer forblir aktive.')}</p>`);}
function riskConnectionPanel(){
  const connections=allBrokerConnections(),connection=currentConnection(),risk=connection?.risk;
  return panel(L('Connected brokerages & risk','Tilkoblede meglere og risiko'),`
    ${connections.length?`<div class="pt-conn-mini-list">${connections.map(c=>`<div class="pt-conn-mini-row">
      <div class="pt-conn-mini-id">${renderBrokerLogo(c.adapter,c.badge||'BRK','sm','stocks')}<div><strong>${esc(c.accountLabel)}</strong><small class="p-source">${esc(c.mode).toUpperCase()} · ${c.balances?money(c.balances.equity,c.balances.currency):'—'} · ${(c.positions||[]).length} ${L('pos','pos')}</small></div></div>
      <div class="pt-conn-mini-act">${c.canTrade!==false?button(L('Trade','Handle'),'broker-quick-trade','primary',`data-conn="${esc(c.id)}" data-side="buy"`):''}${button(L('Sync','Synk'),'broker-sync','',`data-id="${esc(c.id)}"`)}</div>
    </div>`).join('')}</div>`:`<div class="pt-trade-broker-cta">
      ${brokerStackPreview(['robinhood_stocks','revolut_stocks','trading212','charles_schwab','ibkr_web','coinbase'])}
      <strong>${L('Connect a brokerage account','Koble til en meglerkonto')}</strong>
      <p class="p-source">${L('Sync live holdings and route Market, Limit, and Stop orders across 120+ global brokers.','Synkroniser beholdning og send markeds-, limit- og stopp-ordrer hos 120+ globale meglere.')}</p>
    </div>`}
    ${risk?`<dl class="p-detail"><div><dt>${L('Maximum order','Maksimal ordre')}</dt><dd>${money(risk.maxOrderNotional)}</dd></div><div><dt>${L('Position exposure','Posisjonseksponering')}</dt><dd>${money(risk.maxPositionNotional)}</dd></div><div><dt>${L('Daily loss limit','Daglig tapsgrense')}</dt><dd>${money(risk.maxDailyLoss)}</dd></div><div><dt>${L('Orders per day','Ordrer per dag')}</dt><dd>${risk.maxOrdersPerDay}</dd></div></dl>`:''}
    <div class="pt-trade-broker-actions">
      ${button(connections.length?L('Manage brokerages','Administrer meglere'):L('Connect brokerage','Koble til megler'),'broker','')}
      <div class="pt-trade-broker-sub">${button(L('Risk limits','Risikogrenser'),'risk-limits','',!connection?'disabled':'')}${button(L('2FA status','2FA-status'),'stepup')}${safeWebUrl(connection?.manageUrl)?`<a class="p-button" target="_blank" rel="noopener noreferrer" href="${esc(safeWebUrl(connection.manageUrl))}">${L('Broker portal ↗','Meglerportal ↗')}</a>`:''}</div>
    </div>`);
}
function connectionCanTrade(){return tradableConnections().length>0&&(pro()||allBrokerConnections().some(c=>c.positions?.length));}
function ordersPanel(){
  const liveOpen=allBrokerConnections().flatMap(c=>(c.orders||[]).map(o=>({...o,connectionId:c.id,accountLabel:c.accountLabel,adapter:c.adapter})));
  const symGlyph=sym=>/-USD$|USDT$/i.test(String(sym||''))?terminalCryptoGlyph(sym):terminalInstrumentGlyph(sym);
  const canOrder=connectionCanTrade(),hasOrders=Boolean(liveOpen.length||orderIntents.length);
  return panel(L('Live broker orders & intents','Direkte meglerordrer og intensjoner'),`${liveOpen.length?`<div class="pt-live-orders-head"><strong>${L('Open broker orders','Åpne meglerordrer')} (${liveOpen.length})</strong></div><ul class="p-list">${liveOpen.map(o=>`<li><div class="p-actions"><strong class="pt-order-sym">${symGlyph(o.symbol)}<span>${o.side==='buy'?L('Buy','Kjøp'):L('Sell','Selg')} ${esc(o.quantity)} ${esc(o.symbol)}</span></strong><span class="p-status">${esc(o.status)}</span></div><span class="p-meta">${esc(o.accountLabel)} · ${esc(o.type)}${o.limitPrice?` @ ${esc(o.limitPrice)}`:''}${o.stopPrice?` · Stop ${esc(o.stopPrice)}`:''} · ${L('Filled','Utført')}: ${esc(o.filledQuantity||'0')}</span>${button(L('Cancel order','Kanseller ordre'),'broker-live-cancel','p-danger',`data-conn="${esc(o.connectionId)}" data-order="${esc(o.id)}"`)}</li>`).join('')}</ul>`:''}${orderIntents.length?`<ul class="p-list">${orderIntents.slice(-8).reverse().map(order=>`<li><div class="p-actions"><strong class="pt-order-sym">${symGlyph(order.symbol)}<span>${order.side==='buy'?L('Buy','Kjøp'):L('Sell','Selg')} ${esc(order.quantity)} ${esc(order.symbol)}</span></strong><span class="p-status">${stateLabel(order.status)}</span></div><span class="p-meta">${order.provider?`${esc(order.provider)} · `:''}${esc(order.type||'market')}${order.limitPrice?` @ ${esc(order.limitPrice)}`:''}${order.stopPrice?` · Stop ${esc(order.stopPrice)}`:''} · ${L('Filled','Utført')}: ${esc(order.filledQuantity||'0')} / ${esc(order.quantity)} · ${date(order.createdAt)}${order.reason?`<br>${esc(order.reason)}`:''}</span>${!['filled','canceled','cancelled','rejected','expired','replaced'].includes(order.status)?button(L('Request cancellation','Be om kansellering'),'cancel-order','',`data-id="${esc(order.id)}"`):''}</li>`).join('')}</ul>`:(!liveOpen.length?`<p class="p-meta">${L('No live orders placed yet. Submit Market, Limit, and Stop orders once a brokerage is linked below.','Ingen direkte ordrer registrert ennå. Send markeds-, limit- og stopp-ordrer når en megler er koblet til under.')}</p>`:'')}<div class="p-actions">${canOrder||hasOrders?`${button(L('New Buy / Sell order','Ny kjøp/salg-ordre'),'broker-order','primary',!canOrder?'disabled':'')}${button(L('Refresh orders','Oppdater ordrer'),'refresh-orders')}${currentConnection()?.positions?.length?button(L('Reduce a position','Reduser en posisjon'),'reduce-order'):''}`:button(L('Refresh orders','Oppdater ordrer'),'refresh-orders')}</div>`);
}
function marketReadKey(instrumentId,requestedResolution=resolution){return [sessionVersion,user()?.id||'guest',terminalMode,instrumentId,requestedResolution].join('|');}
function invalidateMarketReads(){marketSequence++;newsSequence++;marketPending?.controller.abort();marketPending=null;newsPending=null;stockPrefetchInFlight.clear();marketReadCache.clear();marketLoading=false;}
function workspaceDraftFocused(){return Boolean(root?.querySelector?.('#product-ai-form textarea')?.value?.trim())||root?.contains?.(document.activeElement)&&['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName);}
let terminalChartRenderOnly=false;
function queueTerminalRender({chartOnly=false}={}){
  if(!root||!isTerminal()||surface!=='workspace'||dialog?.open||workspaceDraftFocused())return;
  if(terminalRenderQueued){if(!chartOnly)terminalChartRenderOnly=false;return;}
  terminalRenderQueued=true;
  terminalChartRenderOnly=chartOnly;
  Promise.resolve().then(()=>{const partial=terminalChartRenderOnly;terminalRenderQueued=false;terminalChartRenderOnly=false;if(root&&isTerminal()&&surface==='workspace'&&!dialog?.open&&!workspaceDraftFocused()){if(!partial||!refreshProviderOverview())renderTerminal();}});
}
function refreshTerminalAccountPanels() {
  if (!root || !isTerminal() || terminalView !== 'overview' || terminalMode !== 'provider' ||
      surface !== 'workspace' || dialog?.open || !user() || workspaceDraftFocused()) return false;
  const metrics = terminalMetrics();
  const panels = [
    ...METRICS.map((id,i)=>['[data-desk-widget="'+id+'"]',()=>metrics[i],id]),
    ['[data-desk-widget="positions"]',terminalHoldingsWidget,'positions'],
    ['[data-desk-widget="strategies"]',()=>extraWidget('strategies'),'strategies'],
    ['.pt-watchlist', marketListPanel, 'watchlist'],
    ['.pt-modebar', terminalModebar],
    ['.pt-engine', terminalEnginePanel, 'engine'],
    ['.pt-risk', terminalRiskPanel, 'risk'],
  ].filter(([, ,id])=>!id||!terminalLayout().hidden.includes(id));
  const current = panels.map(([selector]) => el(selector, root));
  if (current.some(panel => !panel)) return false;
  const focused = document.activeElement;
  for (const [index, [selector, render, id]] of panels.entries()) {
    const panel = current[index];
    if (id === 'positions' && panel.dataset?.holdingsSig === holdingsSnapshot().sig) { patchHoldingsWidget(); continue; }
    const html = deskWidget(id,render());
    if (html === panel.outerHTML) continue;
    const focusData = panel.contains(focused) ? focused?.dataset : null;
    const scroll = el('.table-wrap', panel);
    const left = scroll?.scrollLeft || 0, top = scroll?.scrollTop || 0;
    panel.outerHTML = html;
    const replacement = el(selector, root);
    const list = el('.table-wrap', replacement);
    if (list) {
      list.scrollLeft = left;
      list.scrollTop = top;
    }
    if (focused === panel) replacement.focus({ preventScroll: true });
    else if (focusData?.product) {
      [...replacement.querySelectorAll('[data-product]')]
        .find(control => Object.entries(focusData).every(([key, value]) => control.dataset[key] === value))
        ?.focus({ preventScroll: true });
    }
  }
  const trade = el('#chart-panel .chart-footer [data-product="broker-order"]', root);
  if (trade) {
    trade.disabled = !selectedInstrument || !connectionCanTrade();
    if (trade.disabled) trade.setAttribute('aria-describedby','terminal-chart-access');
    else trade.removeAttribute('aria-describedby');
  }
  explainDisabledActions(root);
  return true;
}

function refreshOverviewFeed(view, selector, render) {
  if (!root || !isTerminal() || terminalMode === 'sample' || surface !== 'workspace' || dialog?.open) return;
  if (terminalView === view) {
    queueTerminalRender();
    return;
  }
  if (terminalView !== 'overview') return;
  const panel = el(selector, root);
  if (!panel || panel.contains(document.activeElement)) return;
  panel.outerHTML = deskWidget(panel.dataset.deskWidget,render());
}
function patchWatchRowSpark(id,bars,change){
  if(!root||!bars?.length)return;
  const row=Array.from(root.querySelectorAll('.watch-table [data-instrument]')).find(b=>b.dataset.instrument===id)?.closest('tr');
  const cell=row?.querySelector('.pt-w-spark-col');
  if(cell)cell.innerHTML=watchMiniSparkSvg(bars,change,id);
}
function prefetchStockChart(instrumentId,requestedResolution=resolution,version=sessionVersion){
  if(!instrumentId||!pro()||terminalMode!=='provider'||!isTerminal()||surface!=='workspace'||document.hidden)return null;
  const key=marketReadKey(instrumentId,requestedResolution);
  const hit=marketReadCache.get(key);
  if(hit&&Date.now()-hit.receivedAt<MARKET_READ_TTL)return Promise.resolve(hit.data);
  if(stockPrefetchInFlight.has(key))return stockPrefetchInFlight.get(key);
  const apiResolution=({'1m':'1min','5m':'5min','15m':'15min','1h':'1h','1d':'1day'})[requestedResolution]||'5min';
  const promise=api('product-quotes',{params:{instrumentId,resolution:apiResolution}}).then(data=>{
    if(version!==sessionVersion||terminalMode!=='provider')return null;
    if(data?.quote?.instrumentId&&data.quote.instrumentId!==instrumentId)return null;
    if(data?.quote&&(data.streamOnly||data.quote.streamed||data.source==='Tencent')){
      data={...data,quote:normalizeStreamQuote({...data.quote,streamed:true,executionEligible:false})};
    }
    if(data?.bars?.length||data?.quote){
      marketReadCache.set(key,{data,receivedAt:Date.now()});
      if(data?.bars?.length)writeSessionChartCache(`stock|${instrumentId}|${requestedResolution}`,data);
      while(marketReadCache.size>48)marketReadCache.delete(marketReadCache.keys().next().value);
    }
    if(data?.quote?.instrumentId&&watchlist.some(i=>i.id===data.quote.instrumentId)){
      updateWatchRow(data.quote.instrumentId,normalizeStreamQuote({...data.quote,streamed:true,executionEligible:false}));
    }
    if(data?.bars?.length&&requestedResolution===resolution){
      patchWatchRowSpark(instrumentId,data.bars,data.quote?.changePercent??watchPrice(instrumentId)?.changePercent);
    }
    return data;
  }).catch(()=>null).finally(()=>{if(stockPrefetchInFlight.get(key)===promise)stockPrefetchInFlight.delete(key);});
  stockPrefetchInFlight.set(key,promise);
  return promise;
}
function prefetchCryptoChart(pair,tf=cryptoResolution,version=sessionVersion){
  if(!pair||!pro()||terminalMode!=='provider'||!canDirectFetchCrypto())return null;
  const key=`${pair}|${tf}`,hit=cryptoChartCache.get(key);
  if(hit&&Date.now()-hit.receivedAt<60000)return Promise.resolve(hit.data);
  return fetchDirectCryptoCandles(pair,tf,250).then(candles=>{
    if(version!==sessionVersion||terminalMode!=='provider'||!candles?.bars?.length)return null;
    const entry={pair,interval:tf,bars:candles.bars,quote:cryptoQuoteFor(pair),source:candles.source,venue:candles.venue};
    cryptoChartCache.set(key,{data:entry,receivedAt:Date.now()});
    writeSessionChartCache(`crypto|${key}`,entry);
    while(cryptoChartCache.size>48)cryptoChartCache.delete(cryptoChartCache.keys().next().value);
    return entry;
  }).catch(()=>null);
}
function readMarket(instrumentId,requestedResolution=resolution){
  const key=marketReadKey(instrumentId,requestedResolution),cached=marketReadCache.get(key);
  if(cached&&Date.now()-cached.receivedAt<MARKET_READ_TTL)return Promise.resolve(cached.data);
  if(stockPrefetchInFlight.has(key))return stockPrefetchInFlight.get(key).then(data=>data||readMarket(instrumentId,requestedResolution));
  if(marketPending?.key===key)return marketPending.promise;
  marketPending?.controller.abort();
  const controller=new AbortController(),version=sessionVersion;
  const apiResolution=({'1m':'1min','5m':'5min','15m':'15min','1h':'1h','1d':'1day'})[requestedResolution]||'5min';
  const promise=api('product-quotes',{params:{instrumentId,resolution:apiResolution},signal:controller.signal}).then(data=>{
    if(data.quote?.instrumentId && data.quote.instrumentId!==instrumentId)throw Error('Unexpected instrument');
    if(data.quote && (data.streamOnly || data.quote.streamed || data.source==='Tencent')){
      data={...data,quote:normalizeStreamQuote({...data.quote,streamed:true,executionEligible:false})};
    }
    if(version===sessionVersion&&!controller.signal.aborted){marketReadCache.set(key,{data,receivedAt:Date.now()});while(marketReadCache.size>48)marketReadCache.delete(marketReadCache.keys().next().value);}
    return data;
  }).finally(()=>{if(marketPending?.promise===promise)marketPending=null;});
  marketPending={key,promise,controller};return promise;
}
function loadMarketNews(symbol=''){
  const version=sessionVersion,sequence=++newsSequence;
  if(newsPending?.symbol===symbol&&newsPending.version===version){newsSequence--;return newsPending.promise;}
  const promise=api('product-news',{params:symbol?{symbol}:{}}).then(data=>{
    if(version===sessionVersion&&sequence===newsSequence&&newsSymbol===symbol){
      news=data.items||[];
      refreshOverviewFeed('news', '.pt-terminal-news', terminalNewsPanel);
    }
  }).catch(()=>{}).finally(()=>{if(newsPending?.promise===promise)newsPending=null;});
  newsPending={symbol,version,promise};return promise;
}
function prewarmWatchlistCharts(requestedResolution=resolution,version=sessionVersion){
  if(!pro()||terminalMode!=='provider'||!isTerminal()||surface!=='workspace'||document.hidden||!watchlist.length)return;
  const peers=watchlist.slice(0,8).filter(item=>item?.id&&item.id!==selectedInstrument?.id);
  const runKey=`${version}|${selectedInstrument?.id||''}|${requestedResolution}|${peers.map(i=>i.id).join(',')}`;
  if(stockPrewarmKey===runKey)return;
  stockPrewarmKey=runKey;
  // Priority 1: Fetch ALL Watchlist stocks' quotes + full candles in ONE single parallel edge batch request!
  const queue=peers.filter(item=>{
    const key=marketReadKey(item.id,requestedResolution);
    const hit=marketReadCache.get(key);
    return !(hit&&Date.now()-hit.receivedAt<CHART_WARM_TTL)&&!stockPrefetchInFlight.has(key);
  });
  const apiResolution=({'1m':'1min','5m':'5min','15m':'15min','1h':'1h','1d':'1day'})[requestedResolution]||'5min';
  const warmStockBatch=async()=>{
    if(queue.length){
      const batchPromise=api('product-quotes',{params:queue.length>1?{instrumentIds:queue.map(i=>i.id).join(','),resolution:apiResolution}:{instrumentId:queue[0].id,resolution:apiResolution}}).then(batch=>{
        const map=new Map();
        const items=batch?.quotes||(batch?.quote||batch?.bars?[batch]:[]);
        for(const raw of items){
          const id=raw?.quote?.instrumentId||raw?.instrumentId;
          if(!id)continue;
          let data=raw;
          if(data?.quote&&(data.streamOnly||data.quote.streamed||data.source==='Tencent')){
            data={...data,quote:normalizeStreamQuote({...data.quote,streamed:true,executionEligible:false})};
          }
          map.set(id,data);
        }
        return map;
      }).catch(()=>new Map());
      for(const item of queue){
        const key=marketReadKey(item.id,requestedResolution);
        const singlePromise=batchPromise.then(map=>{
          if(version!==sessionVersion||terminalMode!=='provider')return null;
          const data=map.get(item.id)||null;
          if(!data)return null;
          if(data?.bars?.length||data?.quote){
            marketReadCache.set(key,{data,receivedAt:Date.now()});
            if(data?.bars?.length)writeSessionChartCache(`stock|${item.id}|${requestedResolution}`,data);
            while(marketReadCache.size>48)marketReadCache.delete(marketReadCache.keys().next().value);
          }
          if(data?.quote?.instrumentId&&watchlist.some(i=>i.id===data.quote.instrumentId)){
            updateWatchRow(data.quote.instrumentId,normalizeStreamQuote({...data.quote,streamed:true,executionEligible:false}));
          }
          if(data?.bars?.length&&requestedResolution===resolution){
            patchWatchRowSpark(item.id,data.bars,data.quote?.changePercent??watchPrice(item.id)?.changePercent);
          }
          return data;
        }).finally(()=>{if(stockPrefetchInFlight.get(key)===singlePromise)stockPrefetchInFlight.delete(key);});
        stockPrefetchInFlight.set(key,singlePromise);
      }
      await batchPromise;
    }
    // Priority 2: Warm alternate timeframes for the active stock once Watchlist peers are ready.
    if(version!==sessionVersion||terminalMode!=='provider'||!selectedInstrument||document.hidden)return;
    const altTasks=[];
    for(const tf of ['1m','5m','15m','1h']){
      if(tf===requestedResolution)continue;
      const key=marketReadKey(selectedInstrument.id,tf),hit=marketReadCache.get(key);
      if(hit&&Date.now()-hit.receivedAt<CHART_WARM_TTL)continue;
      const instId=selectedInstrument.id;
      altTasks.push(()=>prefetchStockChart(instId,tf,version));
    }
    if(altTasks.length)runGentleWarmup(altTasks,version);
  };
  setTimeout(()=>{if(version===sessionVersion&&terminalMode==='provider'&&!document.hidden)void warmStockBatch();},80);
}
async function refreshWatchlistBatch(version=sessionVersion){
  if(!pro()||terminalMode!=='provider'||watchlist.length<1)return;
  const ids=watchlist.slice(0,8).map(item=>item.id).filter(id=>!/\.US:USD$/.test(id));
  if(!ids.length)return;
  try{
    const batch=await api('product-quotes',{params:ids.length>1?{instrumentIds:ids.join(',')}:{instrumentId:ids[0]}});
    if(version!==sessionVersion||terminalMode!=='provider')return;
    const items=batch?.quotes||(batch?.quote?[{quote:batch.quote}]:[]);
    for(const item of items){
      const q=item?.quote;
      if(q?.instrumentId&&watchlist.some(entry=>entry.id===q.instrumentId)){
        updateWatchRow(q.instrumentId,normalizeStreamQuote({...q,streamed:true,executionEligible:false}));
      }
    }
  }catch{}
}
function prewarmInstrumentTimeframes(){}
async function selectMarket(instrument){
  stopChartWarmup();
  const oldId=selectedInstrument?.id,oldSymbol=selectedInstrument?.symbol,mode=terminalMode,requestedResolution=resolution,version=sessionVersion,sequence=++marketSequence;
  if(mode==='provider'&&oldId&&oldId!==instrument?.id&&marketData?.quote?.instrumentId===oldId){
    watchPrices.set(oldId,withChange(marketData.quote,watchPrices.get(oldId)));
  }
  terminalSelections[mode]={...instrument};selectedInstrument=instrument;if(mode==='provider')saveLastInstrument(instrument);newsSymbol=instrument.symbol;aiAnswer=null;quoteStream?.sync();
  if(mode==='sample'){
    marketLoading=false;
    if(!refreshSampleChart())renderTerminal();
    return;
  }
  if(oldSymbol!==instrument.symbol)news=[];
  const key=marketReadKey(instrument.id,requestedResolution);
  let cached=marketReadCache.get(key);
  if(!cached){
    const saved=readSessionChartCache(`stock|${instrument.id}|${requestedResolution}`);
    if(saved){cached={data:saved,receivedAt:Date.now()-MARKET_READ_TTL-100};marketReadCache.set(key,cached);}
  }
  const recent=cached&&Date.now()-cached.receivedAt<MARKET_READ_TTL?cached.data:null;
  const warm=!recent&&cached?.data?.bars?.length&&Date.now()-cached.receivedAt<CHART_WARM_TTL?cached.data:null;
  const last=marketData?.quote?.instrumentId===instrument.id?marketData.quote:watchPrice(instrument.id);
  const hadBars=Boolean(marketData?.bars?.length&&oldId===instrument.id);
  if(recent||warm){
    marketData=mergeQuoteHistory(recent||warm);
    marketLoading=false;
  }else if(hadBars){
    marketData={...marketData,quote:last||marketData.quote};
    marketLoading=true;
  }else{
    marketData=last?{quote:last}:null;
    marketLoading=true;
  }
  if(!refreshProviderOverview())renderTerminal();
  if(oldSymbol!==instrument.symbol)void loadMarketNews(instrument.symbol);
  if(recent){
    prewarmWatchlistCharts(requestedResolution,version);
    return;
  }
  try{
    const data=await readMarket(instrument.id,requestedResolution);
    if(version!==sessionVersion||sequence!==marketSequence||terminalMode!==mode||selectedInstrument?.id!==instrument.id||resolution!==requestedResolution)return;
    if(data?.quote?.instrumentId)watchPrices.set(data.quote.instrumentId,withChange(data.quote,watchPrices.get(data.quote.instrumentId)));
    if(data?.bars?.length)writeSessionChartCache(`stock|${instrument.id}|${requestedResolution}`,data);
    if(marketData!==data||marketLoading){marketData=mergeQuoteHistory(data);marketLoading=false;queueTerminalRender({chartOnly:true});}
    prewarmWatchlistCharts(requestedResolution,version);
  }catch(error){
    if(version===sessionVersion&&sequence===marketSequence&&terminalMode===mode){
      marketLoading=false;
      if(snapshot?.quoteStream && quoteStream)marketData={...marketData,streamOnly:true};
      else if(!warm&&error.code!=='REQUEST_SUPERSEDED'&&error.code!=='INTEGRATION_NOT_CONFIGURED')notify(errorText(error));
      queueTerminalRender({chartOnly:true});
    }
  }
}
async function loadTerminalData({initial=false}={}){
  const version=sessionVersion;
  if(initial&&snapshot?.broker)brokerStatus=snapshot.broker;
  const apply=(action,callback)=>api(action).then(data=>{if(version===sessionVersion)callback(data);});
  const tasks=[
    ...(initial&&brokerStatus?[]:[apply('product-broker-status',data=>brokerStatus=data)]),
    apply('product-strategy',data=>strategies=data.strategies||[]),
    apply('product-broker-orders',data=>orderIntents=data.intents||[]),
    apply('product-watchlist',data=>{
      watchlist=data.instruments||watchlistFromIds(data.instrumentIds||[]);
      if(!selectedInstrument&&watchlist.length&&terminalMode==='provider'&&isTerminal()&&surface==='workspace'&&!workspaceDraftFocused())void selectMarket(watchlist[0]);
      if(watchlist.length>1&&pro()&&terminalMode==='provider'&&isTerminal()&&surface==='workspace'&&!workspaceDraftFocused()){
        void refreshWatchlistBatch(version);
        prewarmWatchlistCharts(resolution,version);
      }
    })
  ];
  if(pro()&&terminalMode==='provider'&&isTerminal()&&surface==='workspace'){
    syncDirectCryptoStream();
    void loadCryptoBot(version);
    if(terminalView==='crypto')void loadCryptoWorkspace();
    else {void loadCryptoQuotes(version);void loadCryptoSpot(version);}
  }
  const chartRead=selectedInstrument&&terminalMode!=='sample'?selectMarket(selectedInstrument):null;
  void loadContext();
  const results=await Promise.allSettled(tasks);
  if (version===sessionVersion && results.some(result=>result.status==='fulfilled')) {
    if (!refreshTerminalAccountPanels()) queueTerminalRender();
  }
  await chartRead;
}
const DIRECT_CSV_MAP={
  trading212:'Trading 212',etoro:'eToro',webull:'Webull',charles_schwab:'Charles Schwab',
  etrade:'E*TRADE',saxo:'Saxo Bank',ibkr_web:'Interactive Brokers CSV',ibkr_flex:'Interactive Brokers CSV',
  questrade:'Questrade CSV',coinbase:'Coinbase CSV',binance:'Binance CSV',binance_us:'Binance CSV',
  kraken:'Kraken CSV',
};
function brokerSheetMethods(item){
  const directList=supportedDirectBrokers();
  const findDirect=id=>directList.find(x=>x.id===id);
  const methods=[];
  if(item.kind==='direct'&&item.direct){
    methods.push({type:'api',label:item.direct.id==='nortivo_bridge'?L('Bridge Studio · Any Broker','Bro-studio · Enhver megler'):item.direct.canTrade?L('Direct API · Trade','Direkte API · Handel'):L('Direct API · Sync','Direkte API · Synk'),provider:item.direct});
    if(item.id==='ibkr_web'&&findDirect('ibkr_flex'))methods.push({type:'api',label:L('Flex Sync','Flex-synk'),provider:findDirect('ibkr_flex')});
    else if(item.id==='ibkr_flex'&&findDirect('ibkr_web'))methods.push({type:'api',label:L('Live Web API','Direkte Web-API'),provider:findDirect('ibkr_web')});
    const csvId=DIRECT_CSV_MAP[item.id];
    if(csvId&&EXTERNAL_BROKERS_UI.some(e=>e.id===csvId))methods.push({type:'csv',label:L('CSV / Excel','CSV / Excel'),csvId});
  }else if(item.route){
    const r=item.route;
    if(r.api&&findDirect(r.api))methods.push({type:'api',label:r.apiLabel||findDirect(r.api).name,provider:findDirect(r.api)});
    if(r.altApi&&findDirect(r.altApi))methods.push({type:'api',label:r.altLabel||findDirect(r.altApi).name,provider:findDirect(r.altApi)});
    if(r.csv)methods.push({type:'csv',label:L('CSV / Excel','CSV / Excel'),csvId:r.csv});
    if(!r.api&&findDirect('nortivo_bridge'))methods.push({type:'api',label:L('Bridge Studio','Bro-studio'),provider:findDirect('nortivo_bridge')});
  }
  return methods;
}
function brokerMethodSubtitle(m){
  if(!m)return '';
  if(m.type==='csv')return L('Easiest (~10 sec) · Drag & drop your broker statement. No API keys or passwords needed.','Enklest (~10 sek) · Dra og slipp kontoutskriften din. Ingen API-nøkler eller passord trengs.');
  const b=m.provider;
  if(!b)return '';
  if(b.id==='nortivo_bridge')return L('Universal 1-file HTTPS relay · Connects Nordnet, TWS, NinjaTrader, or any custom broker safely with HMAC signing.','Universell 1-fils HTTPS-bro · Kobler Nordnet, TWS, NinjaTrader eller enhver megler sikkert med HMAC-signering.');
  if(b.category==='universal')return L('Open Finance bridge · Links holdings across multiple brokerages through one official aggregator token.','Open Finance-bro · Synkroniserer beholdning på tvers av flere meglere via én offisiell nøkkel.');
  if(b.canTrade)return L('Direct API (~60 sec) · Syncs live balances & holdings and routes Buy / Sell orders straight to your broker.','Direkte API (~60 sek) · Synkroniserer direkte saldo og beholdning og sender kjøps- og salgsordrer direkte.');
  return L('Read-only API (~45 sec) · Automatically syncs live balances and holdings. Never places trades or withdraws funds.','Kun lesetilgang (~45 sek) · Synkroniserer automatisk saldo og beholdning. Legger aldri inn ordrer eller uttak.');
}
function brokerGuidedSteps(b,item){
  const name=item?.shortName||b.name;
  if(b.id==='nortivo_bridge'){
    return [
      {n:'1',title:L('Generate a signing secret','Lag signeringsnøkkel'),desc:L('Click Generate Secret below (32-byte HMAC-SHA256) and copy it.','Klikk Lag nøkkel nedenfor (32-byte HMAC-SHA256) og kopier den.')},
      {n:'2',title:L('Deploy the 1-file Bridge Starter','Start 1-fils bro-mal'),desc:L('Paste the starter code below into a free Cloudflare Worker or Node server with BRIDGE_SECRET set.','Lim inn startkoden under i en gratis Cloudflare Worker eller Node-server med BRIDGE_SECRET.')},
      {n:'3',title:L('Paste URL → Test → Connect','Lim inn URL → Test → Koble til'),desc:L('Enter your HTTPS URL, click Test Connection to preview balances, then save.','Skriv inn HTTPS-adressen, klikk Test tilkobling for forhåndsvisning, og lagre.')},
    ];
  }
  if(b.id==='robinhood_crypto'||b.id==='revolut_x'){
    return [
      {n:'1',title:L('Generate your Ed25519 keypair here','Lag Ed25519-nøkkelpar her'),desc:L('Click Generate Keypair below — your private key fills automatically and never leaves until encrypted.','Klikk Lag nøkkelpar under — privatnøkkelen fylles ut automatisk.')},
      {n:'2',title:`${L('Paste the Public Key in','Lim inn offentlig nøkkel hos')} ${name}`,desc:L('Open API Settings, create a key using the copied Public Key (Read + Trade, never Withdrawals).','Åpne API-innstillinger og opprett nøkkel med offentlig nøkkel (Les + Handel, aldri uttak).')},
      {n:'3',title:L('Paste your API Key → Test → Connect','Lim inn API-nøkkel → Test → Koble til'),desc:L('Click Test Connection to verify live access before saving.','Klikk Test tilkobling for å bekrefte direkte tilgang før lagring.')},
    ];
  }
  if(b.id==='coinbase'){
    return [
      {n:'1',title:L('Create a CDP API key on Coinbase','Opprett CDP API-nøkkel på Coinbase'),desc:L('Open Coinbase Developer Platform → API Keys → Create Key (View + Trade permissions only).','Åpne Coinbase Developer Platform → API Keys → Create Key (kun View + Trade).')},
      {n:'2',title:L('Import cdp_api_key.json or paste','Importer cdp_api_key.json eller lim inn'),desc:L('Click Import JSON file below (or paste the JSON) — both fields fill automatically.','Klikk Importer JSON-fil under (eller lim inn JSON) — begge felt fylles ut automatisk.')},
      {n:'3',title:L('Test Connection & Connect','Test og koble til'),desc:L('Verify your Coinbase balances and holdings in one click before saving.','Bekreft Coinbase-saldo og beholdning med ett klikk før lagring.')},
    ];
  }
  if(b.id==='alpaca_key'){
    return [
      {n:'1',title:L('Open Alpaca → API Keys','Åpne Alpaca → API Keys'),desc:L('Use Paper for a free $100k simulated US account (PK...) or Live for funded accounts (AK...).','Bruk Paper for gratis $100k papirkonto (PK...) eller Live for ekte konto (AK...).')},
      {n:'2',title:L('Paste Key ID & Secret','Lim inn Key ID og Secret'),desc:L('Nortivo auto-detects Paper vs Live from your PK/AK prefix.','Nortivo velger automatisk Papir eller Ekte fra PK/AK-prefikset.')},
      {n:'3',title:L('Test Connection & Connect','Test og koble til'),desc:L('Preview your Alpaca equity & holdings live, then save.','Forhåndsvis Alpaca-egenkapital og posisjoner direkte før du lagrer.')},
    ];
  }
  if(b.id==='trading212'){
    return [
      {n:'1',title:L('Open Trading 212 → Settings → API','Åpne Trading 212 → Innstillinger → API'),desc:L('Switch to Practice or Invest/ISA, then generate an API key with Account, Portfolio & Orders enabled.','Velg Øvingskonto eller Invest/ISA og lag en API-nøkkel med Konto, Portefølje og Ordrer.')},
      {n:'2',title:L('Paste API Key & Secret below','Lim inn API-nøkkel og Secret under'),desc:L('Choose Paper / Practice for demo keys or Live for real accounts.','Velg Papir / Demo for øvingsnøkler eller Ekte for live konto.')},
      {n:'3',title:L('Test Connection & Connect','Test og koble til'),desc:L('Click Test Connection to confirm your positions before linking.','Klikk Test tilkobling for å bekrefte posisjonene dine før tilkobling.')},
    ];
  }
  if(b.id==='hyperliquid'||b.id==='dydx'||b.id==='polymarket'){
    return [
      {n:'1',title:L('Copy your public wallet address','Kopier din offentlige lommebokadresse'),desc:L('No API key, no signature, and never a seed phrase or private key.','Ingen API-nøkkel, ingen signatur og aldri privatnøkkel eller seed phrase.')},
      {n:'2',title:L('Paste address & Test Connection','Lim inn adresse og test'),desc:L('Nortivo reads live on-chain balances and open positions directly.','Nortivo henter direkte saldo og åpne posisjoner rett fra blokkjeden.')},
      {n:'3',title:L('Save to live Holdings','Lagre i direkte Beholdning'),desc:L('Your positions appear immediately in Terminal Pro Holdings.','Posisjonene vises umiddelbart i Beholdning i Terminal Pro.')},
    ];
  }
  return [
    {n:'1',title:`${L('Open','Åpne')} ${name} ${L('API settings','API-innstillinger')}`,desc:b.guide},
    {n:'2',title:L('Enable Read (+ Trade if desired)','Aktiver Les (+ Handel om ønsket)'),desc:L('Keep Withdrawals OFF. Copy the credentials shown and paste them below.','La alltid Uttak være AV. Kopier nøklene og lim dem inn nedenfor.')},
    {n:'3',title:L('Test Connection → Connect','Test tilkobling → Koble til'),desc:L('Preview your live balances & holdings first, then save encrypted with AES-256.','Forhåndsvis direkte saldo og beholdning først, og lagre AES-256-kryptert.')},
  ];
}
let activeBridgeTab='cf';
function brokerBridgeSnippet(tab,secretVal){
  const secHint=secretVal&&secretVal.length>=16?'/* set BRIDGE_SECRET to your generated secret */':'/* set BRIDGE_SECRET in env */';
  if(tab==='node'){
    return `// Nortivo Universal Broker Bridge — Node.js 20+ (Zero dependencies)
// Run: BRIDGE_SECRET="your-secret" PORT=8787 node nortivo-bridge.mjs
import http from 'node:http';
import crypto from 'node:crypto';

const SECRET = process.env.BRIDGE_SECRET || ''; ${secHint}
const verify = (req, body) => {
  const ts = req.headers['x-nortivo-timestamp'] || '';
  const sig = req.headers['x-nortivo-signature'] || '';
  const path = new URL(req.url, 'http://localhost').pathname;
  const expected = crypto.createHmac('sha256', SECRET)
    .update(\`\${ts}.\${req.method.toUpperCase()}.\${path}.\${body}\`).digest('hex');
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
};

http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks).toString('utf8');
  if (!SECRET || !verify(req, body)) { res.writeHead(401); return res.end('Unauthorized'); }
  const path = new URL(req.url, 'http://localhost').pathname;
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'GET' && path === '/sync') {
    // TODO: Fetch balances, positions & open orders from your broker
    return res.end(JSON.stringify({
      accountId: 'my-desk-1', accountLabel: 'My Custom Broker',
      balances: { currency: 'USD', equity: '25000.00', cash: '10000.00', buyingPower: '25000.00' },
      positions: [{ symbol: 'AAPL', quantity: '10', marketValue: '2300.00', averageEntryPrice: '215.00' }],
      orders: [],
    }));
  }
  if (req.method === 'POST' && path === '/order') {
    const order = JSON.parse(body || '{}'); // { symbol, side, type, quantity, limitPrice, stopPrice, clientOrderId }
    // TODO: Forward order to your broker API / TWS / Nordnet
    return res.end(JSON.stringify({ brokerOrderId: order.clientOrderId, status: 'accepted' }));
  }
  if (req.method === 'DELETE' && path.startsWith('/order/')) {
    const orderId = decodeURIComponent(path.slice('/order/'.length));
    // TODO: Cancel orderId at your broker
    return res.end(JSON.stringify({ canceled: true, brokerOrderId: orderId }));
  }
  res.writeHead(404); res.end(JSON.stringify({ error: 'Not found' }));
}).listen(Number(process.env.PORT || 8787));`;
  }
  if(tab==='spec'){
    return `Nortivo Universal Broker Bridge Protocol v1
───────────────────────────────────────────
Every request from Nortivo includes 4 headers:
  X-Nortivo-Protocol:  1
  X-Nortivo-Mode:      paper | live
  X-Nortivo-Timestamp: <unix-seconds>
  X-Nortivo-Signature: hex(HMAC-SHA256(sharedSecret, "{timestamp}.{METHOD}.{path}.{body}"))

1) GET /sync  (Sync balances, positions & open orders)
   → 200 JSON:
   {
     "accountId": "desk-01",
     "accountLabel": "Nordnet / TWS",
     "balances": { "currency": "USD", "equity": "25000", "cash": "12000", "buyingPower": "25000" },
     "positions": [{ "symbol": "NVDA", "quantity": "15", "marketValue": "2100", "averageEntryPrice": "130" }],
     "orders": []
   }

2) POST /order  (Submit order)
   ← Body: { "symbol", "side", "type", "quantity", "limitPrice", "stopPrice", "timeInForce", "clientOrderId" }
   → 200 JSON: { "brokerOrderId": "ord-123", "status": "accepted" }

3) DELETE /order/:id  (Cancel open order)
   → 200 JSON: { "canceled": true }`;
  }
  return `// Nortivo Universal Broker Bridge — Cloudflare Worker (Free · 1 File)
// 1. Create a Worker at dash.cloudflare.com → Paste this code → Add secret BRIDGE_SECRET
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const body = request.method === 'GET' ? '' : await request.text();
    const ts = request.headers.get('X-Nortivo-Timestamp') || '';
    const sig = request.headers.get('X-Nortivo-Signature') || '';
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.BRIDGE_SECRET || ''), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(\`\${ts}.\${request.method.toUpperCase()}.\${url.pathname}.\${body}\`));
    const expected = [...new Uint8Array(mac)].map(b => b.toString(16).padStart(2, '0')).join('');
    if (!env.BRIDGE_SECRET || sig !== expected) return new Response('Unauthorized', { status: 401 });

    if (request.method === 'GET' && url.pathname === '/sync') {
      // TODO: Replace with live fetch to your broker API
      return Response.json({
        accountId: 'bridge-1', accountLabel: 'My Broker Desk',
        balances: { currency: 'USD', equity: '25000.00', cash: '10000.00', buyingPower: '25000.00' },
        positions: [{ symbol: 'AAPL', quantity: '10', marketValue: '2300.00', averageEntryPrice: '215.00' }],
        orders: [],
      });
    }
    if (request.method === 'POST' && url.pathname === '/order') {
      const order = JSON.parse(body || '{}');
      return Response.json({ brokerOrderId: order.clientOrderId || crypto.randomUUID(), status: 'accepted' });
    }
    if (request.method === 'DELETE' && url.pathname.startsWith('/order/')) {
      return Response.json({ canceled: true, brokerOrderId: decodeURIComponent(url.pathname.slice(7)) });
    }
    return Response.json({ error: 'Not found' }, { status: 404 });
  },
};`;
}
function cleanPastedBrokerValue(fieldName,raw){
  let v=String(raw??'').trim();
  if((v.startsWith('"')&&v.endsWith('"'))||(v.startsWith("'")&&v.endsWith("'")))v=v.slice(1,-1).trim();
  if(/^[A-Z0-9_]{3,32}=/.test(v)&&!v.includes('BEGIN '))v=v.replace(/^[A-Z0-9_]{3,32}=/,'').trim();
  if(fieldName==='bridgeUrl')v=v.replace(/\/sync\/?$/i,'').replace(/\/+$/,'');
  return v;
}
function brokerErrorFriendlyHint(error,b,mode){
  const msg=errorText(error);
  const low=msg.toLowerCase();
  const hints=[];
  if(b?.id==='nortivo_bridge'){
    if(low.includes('401')||low.includes('403')||low.includes('signature'))hints.push(L('Check that BRIDGE_SECRET on your bridge matches the exact Shared Signing Secret above.','Sjekk at BRIDGE_SECRET på broen din er identisk med signeringsnøkkelen over.'));
    else if(low.includes('404'))hints.push(L('Enter your root Base URL (without /sync) and make sure GET /sync returns JSON.','Skriv inn rot-URL-en (uten /sync) og sørg for at GET /sync returnerer JSON.'));
    else if(low.includes('https')||low.includes('private/local'))hints.push(L('Nortivo connects from the cloud, so the bridge URL must be public HTTPS (e.g. Cloudflare Worker or Cloudflare Tunnel).','Nortivo kobler fra skyen, så URL-en må være offentlig HTTPS (f.eks. Cloudflare Worker eller Tunnel).'));
    else if(low.includes('respond')||low.includes('reach'))hints.push(L('Verify your Worker/server is deployed and reachable over HTTPS.','Kontroller at din Worker/server kjører og svarer over HTTPS.'));
  }else{
    if(low.includes('401')||low.includes('403')||low.includes('reject')||low.includes('invalid')){
      if(b?.modes?.includes('paper')&&b?.modes?.includes('live'))hints.push(mode==='live'?L('Using a Paper/Demo key? Switch Account Mode above to Paper / Practice.','Bruker du en demokonto-nøkkel? Bytt Kontomodus over til Papir / Demo.'):L('Using a Live key? Switch Account Mode above to Live.','Bruker du en ekte nøkkel? Bytt Kontomodus over til Ekte.'));
      hints.push(L('Confirm the API key has Read/Portfolio permission enabled and no extra spaces.','Bekreft at API-nøkkelen har Les/Portefølje-tilgang og ingen ekstra mellomrom.'));
    }
    if(b?.id==='alpaca_key'&&low.includes('401'))hints.push(L('Alpaca PK... keys are Paper; AK... keys are Live.','Alpaca PK...-nøkler er Papir; AK...-nøkler er Ekte.'));
  }
  return {msg,hint:hints.join(' ')};
}
async function generateEd25519KeypairForBroker(providerId){
  if(!globalThis.crypto?.subtle)throw new Error(L('Your browser does not support built-in key generation.','Nettleseren din støtter ikke innebygd nøkkelgenerering.'));
  const kp=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
  const pubRaw=new Uint8Array(await crypto.subtle.exportKey('raw',kp.publicKey));
  const pkcs8=new Uint8Array(await crypto.subtle.exportKey('pkcs8',kp.privateKey));
  const toB64=u8=>{let s='';for(const b of u8)s+=String.fromCharCode(b);return btoa(s);};
  const pubB64=toB64(pubRaw);
  const pkcs8B64=toB64(pkcs8);
  const pem=`-----BEGIN PRIVATE KEY-----\n${pkcs8B64.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----`;
  // PKCS8 Ed25519 wraps the 32-byte raw seed in the last 32 bytes
  const seedB64=toB64(pkcs8.slice(-32));
  return {
    publicKeyB64:pubB64,
    privateValue:providerId==='robinhood_crypto'?seedB64:pem,
  };
}
function showBrokerConnectedCard(connection,b,item){
  const pos=Array.isArray(connection?.positions)?connection.positions:[];
  const bal=connection?.balances;
  const ccy=bal?.currency||'USD';
  showDialog(L('Brokerage connected','Megler tilkoblet'),`
    <div class="pt-broker-sheet pt-bs-success" data-sheet-dir="forward">
      <div class="pt-bs-ok-head">
        <div class="pt-bs-ok-badge">${terminalIcon('shield-check')}<span>${L('Verified & Encrypted','Verifisert og kryptert')}</span></div>
        <div class="pt-bs-hero">
          ${renderBrokerLogo(item?.id||b.id,item?.badge||b.badge||'BRK','lg',item?.logoCat||b.category||'stocks')}
          <div class="pt-bs-hero-copy">
            <h3>${esc(connection?.accountLabel||item?.shortName||b.name)}</h3>
            <p>${esc(b.name)} · ${esc(String(connection?.mode||'paper').toUpperCase())} · ${connection?.canTrade===false?L('Holdings sync','Kun beholdning'):L('Holdings + Buy/Sell','Beholdning + Handel')}</p>
          </div>
        </div>
      </div>
      <div class="pt-bs-ok-metrics">
        <div><small>${L('Equity','Egenkapital')}</small><strong class="number">${bal?money(bal.equity,ccy):'—'}</strong></div>
        <div><small>${L('Cash','Kontanter')}</small><strong class="number">${bal?money(bal.cash,ccy):'—'}</strong></div>
        <div><small>${L('Holdings synced','Posisjoner synkronisert')}</small><strong class="number">${pos.length}</strong></div>
      </div>
      ${pos.length?`<div class="pt-bs-ok-pos">${pos.slice(0,4).map(p=>`<span class="pt-bs-ok-chip"><strong>${esc(p.symbol)}</strong><span>${decimal(String(p.quantity))}</span></span>`).join('')}${pos.length>4?`<span class="pt-bs-ok-chip">+${pos.length-4} ${L('more','flere')}</span>`:''}</div>`:''}
      <div class="pt-bs-ok-acts">
        <button type="button" class="primary" data-product="broker-success-holdings">${L('View in Holdings','Åpne i Beholdning')}</button>
        ${connection?.canTrade!==false?`<button type="button" data-product="broker-success-trade" data-conn="${esc(connection.id)}">${L('Place a Trade','Legg inn ordre')}</button>`:''}
        <button type="button" data-product="broker">${L('Manage Brokers','Administrer meglere')}</button>
      </div>
    </div>`);
}
function openBrokerSheet(itemId,methodIdx=0,{focusTab=false}={}){
  const catalog=unifiedBrokerCatalog();
  const item=catalog.find(x=>x.id===itemId)||catalog.find(x=>x.direct?.id===itemId)||catalog[0];
  if(!item)return;
  const methods=brokerSheetMethods(item);
  const idx=Math.max(0,Math.min(Number(methodIdx)||0,Math.max(0,methods.length-1)));
  const active=methods[idx]||methods[0];
  const allowLive=Boolean(brokerStatus?.liveReleaseEnabled||snapshot?.capabilities?.admin);
  let bodyPane='';
  if(active?.type==='api'&&active.provider){
    const b=active.provider;
    const isBridge=b.id==='nortivo_bridge';
    const isEd25519=b.id==='robinhood_crypto'||b.id==='revolut_x';
    const isCoinbase=b.id==='coinbase';
    const isPrimaryOpt=f=>f.primaryOptional||(b.id==='trading212'&&f.name==='apiSecret');
    const reqFields=(b.fields||[]).filter(f=>!f.optional||isPrimaryOpt(f));
    const optFields=(b.fields||[]).filter(f=>f.optional&&!isPrimaryOpt(f));
    const liveOnlyBlocked=!allowLive&&b.canTrade&&b.modes.every(m=>m==='live');
    const defaultMode=b.modes.find(m=>!(m==='live'&&b.canTrade&&!allowLive))||b.modes[0];
    const steps=brokerGuidedSteps(b,item);
    const renderField=f=>{
      const extraBtn=isBridge&&f.name==='sharedSecret'
        ?`<button type="button" class="pt-bs-inline-btn" data-product="broker-gen-secret">${L('Generate','Lag nøkkel')}</button><button type="button" class="pt-bs-inline-btn" data-product="broker-copy-secret">${L('Copy','Kopier')}</button>`
        :'';
      if(f.multiline||f.name==='privateKeyPem'){
        return `<label class="p-field"><span class="pt-bs-flabel"><span>${esc(f.label)}</span><em class="pt-bs-fhint" data-field-hint="${esc(f.name)}"></em></span><textarea name="${esc(f.name)}" rows="3" placeholder="${esc((f.placeholder||'').slice(0,56))}" autocomplete="off" ${f.optional?'':'required'}></textarea></label>`;
      }
      if(f.secret){
        return `<label class="p-field"><span class="pt-bs-flabel"><span>${esc(f.label)}</span><em class="pt-bs-fhint" data-field-hint="${esc(f.name)}"></em></span><div class="pt-bs-secret-wrap"><input name="${esc(f.name)}" type="password" placeholder="${esc((f.placeholder||'').slice(0,56))}" autocomplete="off" ${f.optional?'':'required'}>${extraBtn}<button type="button" class="pt-bs-eye" data-product="show-password" aria-pressed="false">${L('Show','Vis')}</button></div></label>`;
      }
      return `<label class="p-field"><span class="pt-bs-flabel"><span>${esc(f.label)}</span><em class="pt-bs-fhint" data-field-hint="${esc(f.name)}"></em></span><input name="${esc(f.name)}" type="text" placeholder="${esc((f.placeholder||'').slice(0,56))}" autocomplete="off" ${f.optional?'':'required'}></label>`;
    };
    const bridgeFlowHtml=isBridge?`
      <div class="pt-bridge-diagram" aria-label="${L('How Nortivo Bridge works','Hvordan Nortivo Bridge fungerer')}">
        <span><strong>${L('Your Broker','Din megler')}</strong><small>${L('Nordnet · TWS · Any API','Nordnet · TWS · Enhver API')}</small></span>
        <i aria-hidden="true">⇄</i>
        <span class="is-mid"><strong>${L('1-File Bridge','1-fils bro')}</strong><small>${L('Free Worker / Node · HMAC','Gratis Worker / Node · HMAC')}</small></span>
        <i aria-hidden="true">⇄</i>
        <span><strong>Nortivo Pro</strong><small>${L('Holdings + Buy/Sell','Beholdning + Handel')}</small></span>
      </div>`:'';
    const bridgeStarterHtml=isBridge?`
      <details class="pt-bs-adv pt-bridge-studio" open>
        <summary>${L('1-File Bridge Starter Code & Protocol (Copy & Deploy)','1-fils bro-startkode og protokoll (Kopier og start)')}</summary>
        <div class="pt-bridge-bar">
          <div class="pt-bridge-tabs" role="tablist">
            <button type="button" role="tab" class="${activeBridgeTab==='cf'?'is-active':''}" data-product="broker-bridge-tab" data-btab="cf" aria-selected="${activeBridgeTab==='cf'}">${L('Cloudflare Worker (Free)','Cloudflare Worker (Gratis)')}</button>
            <button type="button" role="tab" class="${activeBridgeTab==='node'?'is-active':''}" data-product="broker-bridge-tab" data-btab="node" aria-selected="${activeBridgeTab==='node'}">Node.js (0 Deps)</button>
            <button type="button" role="tab" class="${activeBridgeTab==='spec'?'is-active':''}" data-product="broker-bridge-tab" data-btab="spec" aria-selected="${activeBridgeTab==='spec'}">${L('3-Endpoint Spec','3-endepunkts spec')}</button>
          </div>
          <button type="button" class="pt-bs-inline-btn" data-product="broker-bridge-copy">${L('Copy code','Kopier kode')}</button>
        </div>
        <pre class="pt-bridge-code" id="pt-bridge-code">${esc(brokerBridgeSnippet(activeBridgeTab,''))}</pre>
      </details>`:'';
    const ed25519HelperHtml=isEd25519?`
      <div class="pt-bs-magic">
        <div class="pt-bs-magic-row">
          <div><strong>${L('Need an Ed25519 keypair?','Trenger du et Ed25519-nøkkelpar?')}</strong><small>${L('Generate it right here in 1 click — zero terminal or OpenSSL needed.','Lag det her med 1 klikk — ingen terminal eller OpenSSL kreves.')}</small></div>
          <button type="button" class="pt-bs-inline-btn is-accent" data-product="broker-gen-ed25519" data-provider="${esc(b.id)}">${L('Generate Keypair','Lag nøkkelpar')}</button>
        </div>
        <div class="pt-bs-pub-box is-hidden" data-ed25519-out>
          <small>${L('Public Key — paste this into','Offentlig nøkkel — lim inn hos')} ${esc(item.shortName)}:</small>
          <div class="pt-bs-pub-row"><code data-ed25519-pub></code><button type="button" class="pt-bs-inline-btn" data-product="broker-copy-pub">${L('Copy Public Key','Kopier offentlig nøkkel')}</button></div>
        </div>
      </div>`:'';
    const coinbaseHelperHtml=isCoinbase?`
      <div class="pt-bs-magic">
        <div class="pt-bs-magic-row">
          <div><strong>${L('Have cdp_api_key.json from Coinbase?','Har du cdp_api_key.json fra Coinbase?')}</strong><small>${L('Import the downloaded JSON file to auto-fill both fields instantly.','Importer JSON-filen for å fylle ut begge feltene automatisk.')}</small></div>
          <button type="button" class="pt-bs-inline-btn is-accent" data-product="broker-cdp-file-pick">${L('Import JSON File','Importer JSON-fil')}</button>
          <input type="file" id="pt-cdp-json-file" accept=".json,application/json" hidden>
        </div>
      </div>`:'';
    bodyPane=`
      <p class="pt-bs-method-note">${esc(brokerMethodSubtitle(active))}</p>
      ${bridgeFlowHtml}
      <ol class="pt-bs-steps" aria-label="${L('Setup steps','Oppsettstrinn')}">
        ${steps.map((s,si)=>`<li><span class="pt-bs-step-num">${esc(s.n)}</span><div class="pt-bs-step-copy"><strong>${esc(s.title)}</strong><small>${esc(s.desc)}</small></div>${si===0&&safeWebUrl(b.manageUrl)?`<a class="pt-bs-ext" href="${esc(safeWebUrl(b.manageUrl))}" target="_blank" rel="noopener noreferrer">${L('Open Portal','Åpne portal')} ↗</a>`:''}</li>`).join('')}
      </ol>
      <div class="pt-bs-perms" role="list" aria-label="${L('Requested permissions','Forespurte rettigheter')}">
        <div role="listitem"><small>${L('Balances','Saldoer')}</small><strong>${L('Read-only sync','Lesetilgang')}</strong></div>
        <div role="listitem"><small>${L('Execution','Utførelse')}</small><strong data-bs-exec data-can-trade="${b.canTrade?'1':'0'}">${b.canTrade?(defaultMode==='paper'?L('Simulated paper orders','Simulerte papirordrer'):L('Live Buy & Sell orders','Ekte kjøp og salg')):L('Holdings only','Kun beholdning')}</strong></div>
        <div role="listitem"><small>${L('Withdrawals','Uttak')}</small><strong>${L('Never permitted','Aldri tillatt')}</strong></div>
      </div>
      ${ed25519HelperHtml}${coinbaseHelperHtml}
      ${liveOnlyBlocked?`<p class="p-inline-note">${L('Live real-money trading is pending release activation on this workspace.','Ekte handel venter på aktivering i dette arbeidsområdet.')}</p>`:''}
      <form id="direct-broker-form" class="p-form pt-bs-form" data-provider="${esc(b.id)}">
        <div class="p-fields pt-bs-stack">
          <div class="p-field"><span>${L('Account mode','Kontomodus')}</span>
            <input type="hidden" name="mode" value="${esc(defaultMode)}">
            <div class="pt-bs-mode-seg" role="group" aria-label="${L('Account mode','Kontomodus')}">
              ${b.modes.map(m=>`<button type="button" class="${m===defaultMode?'is-active':''}" data-product="broker-sheet-mode" data-mode="${esc(m)}" aria-pressed="${m===defaultMode}" ${m==='live'&&b.canTrade&&!allowLive?'disabled':''}>${m==='paper'?L('Paper / Practice','Papir / Demo'):b.canTrade?L('Live · Real money','Ekte · Ekte penger'):L('Live · Holdings','Ekte · Beholdning')}</button>`).join('')}
            </div>
          </div>
          ${reqFields.map(renderField).join('')}
        </div>
        ${optFields.length?`<details class="pt-bs-adv"><summary>${L('Optional settings','Valgfrie innstillinger')} (${optFields.length})</summary><div class="p-fields pt-bs-stack">${optFields.map(renderField).join('')}</div></details>`:''}
        ${b.canTrade&&b.modes.includes('live')?`<label class="p-check pt-bs-live-check${defaultMode==='live'?'':' is-hidden'}"><input type="checkbox" name="liveConfirmed" value="true"><span>${L('Confirm real-money Buy & Sell order access for this Live account.','Bekreft kjøps- og salgstilgang med ekte penger for denne ekte kontoen.')}</span></label>`:''}
        <div class="pt-bs-test-res is-hidden" data-broker-test-result role="status" aria-live="polite"></div>
        <p class="p-error" role="alert" data-error></p>
        <div class="pt-bs-submit">
          <div class="pt-bs-submit-row">
            <button type="button" class="pt-bs-test-btn" data-product="broker-sheet-test" ${!pro()||liveOnlyBlocked?'disabled':''}>${L('Test Connection','Test tilkobling')}</button>
            <button type="submit" class="primary" ${!pro()||liveOnlyBlocked?'disabled':''}>${L('Verify & Connect','Verifiser og koble til')}</button>
          </div>
          <span class="pt-bs-lock">${terminalIcon('shield-check')}${L('AES-256 encrypted server-side · Credentials never stored in browser','AES-256-kryptert på server · Nøkler lagres aldri i nettleseren')}</span>
        </div>
      </form>
      ${bridgeStarterHtml}`;
  }else if(active?.type==='csv'){
    const meta=EXTERNAL_BROKERS_UI.find(e=>e.id===active.csvId)||EXTERNAL_BROKERS_UI[0];
    extBrokerSelected=meta.id;
    bodyPane=`
      <p class="pt-bs-method-note">${esc(brokerMethodSubtitle(active))}</p>
      <div class="pt-bs-csv-box pt-bs-dropzone" data-csv-dropzone>
        <div class="pt-bs-csv-icon">${terminalIcon('download')}</div>
        <h4>${L('Drag & drop statement from','Dra og slipp kontoutskrift fra')} ${esc(item.shortName)}</h4>
        <p class="pt-bs-csv-hint">${esc(locale==='nb'?meta.hintNb:meta.hintEn)}</p>
        <input type="file" id="pt-sheet-csv-file" accept=".csv,.tsv,.txt,.xlsx" multiple hidden>
        <p class="p-error" role="alert" data-error></p>
        <div class="pt-bs-csv-acts">
          <button type="button" class="primary" data-product="broker-sheet-csv-pick">${L('Choose CSV or Excel file','Velg CSV- eller Excel-fil')}</button>
          <button type="button" data-product="ext-broker-demo">${L('Try sample portfolio','Prøv eksempelportefølje')}</button>
        </div>
        <span class="pt-bs-lock">${terminalIcon('shield-check')}${L('Parsed 100% locally in your browser · Files never leave your device','Leses 100 % lokalt i nettleseren · Filer forlater aldri enheten din')}</span>
      </div>`;
  }
  const dirAttr=lastSheetDir?` data-sheet-dir="${esc(lastSheetDir)}"`:'';
  lastSheetDir='';
  showDialog(L('Connect a brokerage','Koble til megler'),`
    <div class="pt-broker-sheet"${dirAttr}>
      <div class="pt-bs-top">
        <button type="button" class="pt-bs-back" data-product="broker">${terminalIcon('arrow-right')}<span>${L('All brokers','Alle meglere')}</span></button>
        <span class="pt-bh-tag ${item.tagTone}">${esc(item.tag)}</span>
      </div>
      <div class="pt-bs-hero">
        ${renderBrokerLogo(item.id,item.badge,'lg',item.logoCat)}
        <div class="pt-bs-hero-copy">
          <h3>${esc(item.shortName)}</h3>
          <p>${esc(item.fullRegion||item.region)}</p>
        </div>
      </div>
      ${methods.length>1?`<div class="pt-bs-methods" role="tablist" aria-label="${L('Connection method','Tilkoblingsmetode')}">${methods.map((m,i)=>`<button type="button" role="tab" class="pt-bs-method${i===idx?' is-active':''}" data-product="broker-sheet-method" data-broker-id="${esc(item.id)}" data-method-idx="${i}" aria-selected="${i===idx}" tabindex="${i===idx?'0':'-1'}">${esc(m.label)}</button>`).join('')}</div>`:''}
      <div class="pt-bs-body" role="tabpanel">${bodyPane}</div>
    </div>`);
  if(focusTab)el('.pt-bs-method[aria-selected="true"]',dialog)?.focus();
  if(active?.type==='api'&&active.provider){
    const b=active.provider;
    const formEl=el('#direct-broker-form',dialog);
    const modeInput=formEl&&el('[name=mode]',formEl);
    const liveWrap=formEl&&el('.pt-bs-live-check',formEl);
    if(modeInput&&liveWrap)liveWrap.classList.toggle('is-hidden',modeInput.value!=='live');
    const applyModeSwitch=nextMode=>{
      if(!formEl||!modeInput||!b.modes.includes(nextMode))return;
      if(nextMode==='live'&&b.canTrade&&!allowLive)return;
      modeInput.value=nextMode;
      for(const btn of formEl.querySelectorAll('[data-product="broker-sheet-mode"]')){
        const on=btn.dataset.mode===nextMode;btn.classList.toggle('is-active',on);btn.setAttribute('aria-pressed',String(on));
      }
      if(liveWrap)liveWrap.classList.toggle('is-hidden',nextMode!=='live');
      const execNode=el('[data-bs-exec]',dialog);
      if(execNode&&execNode.dataset.canTrade==='1')execNode.textContent=nextMode==='paper'?L('Simulated paper orders','Simulerte papirordrer'):L('Live Buy & Sell orders','Ekte kjøp og salg');
    };
    const setHint=(fieldName,text,tone='')=>{
      const h=formEl&&el(`[data-field-hint="${fieldName}"]`,formEl);
      if(!h)return;
      h.textContent=text||'';
      h.dataset.tone=tone;
    };
    const applyCoinbaseJson=txt=>{
      try{
        const obj=JSON.parse(txt);
        const kName=obj?.name||obj?.apiKeyName;
        const pKey=obj?.privateKey||obj?.privateKeyPem;
        if(kName&&pKey&&formEl){
          const a=el('[name=apiKeyName]',formEl),p=el('[name=privateKeyPem]',formEl);
          if(a)a.value=String(kName).trim();
          if(p)p.value=String(pKey).trim();
          setHint('apiKeyName',L('Loaded from JSON ✓','Lastet fra JSON ✓'),'ok');
          setHint('privateKeyPem',L('EC key ready ✓','EC-nøkkel klar ✓'),'ok');
          notify(L('Loaded Coinbase CDP credentials from JSON.','Lastet Coinbase CDP-nøkler fra JSON.'),'success');
          return true;
        }
      }catch{}
      return false;
    };
    const cdpInput=el('#pt-cdp-json-file',dialog);
    if(cdpInput)cdpInput.addEventListener('change',async()=>{
      const file=cdpInput.files?.[0];cdpInput.value='';
      if(!file)return;
      const txt=await file.text();
      if(!applyCoinbaseJson(txt))notify(L('That JSON file did not contain Coinbase name + privateKey fields.','JSON-filen inneholdt ikke Coinbase name + privateKey.'),'warn');
    });
    const updateBrokerFieldHint=(inp,commitClean=false)=>{
      if(!inp?.name)return;
      const raw=inp.value||'';
      if(b.id==='coinbase'&&raw.trim().startsWith('{')&&raw.includes('privateKey')){
        if(applyCoinbaseJson(raw.trim()))return;
      }
      const cleaned=cleanPastedBrokerValue(inp.name,raw);
      if(cleaned!==raw&&(commitClean||(!raw.endsWith(' ')&&!raw.endsWith('\n'))))inp.value=cleaned;
      if(inp.name==='bridgeUrl'){
        if(!cleaned)setHint('bridgeUrl','');
        else if(/^https:\/\/[^/\s]+\.[^/\s]+/i.test(cleaned))setHint('bridgeUrl',L('HTTPS valid ✓','HTTPS gyldig ✓'),'ok');
        else setHint('bridgeUrl',L('Use https://...','Bruk https://...'),'warn');
      }else if(inp.name==='sharedSecret'){
        if(!cleaned)setHint('sharedSecret','');
        else if(cleaned.length>=16)setHint('sharedSecret',L('Strong secret ✓','Sterk nøkkel ✓'),'ok');
        else setHint('sharedSecret',L('Use 16+ chars','Bruk 16+ tegn'),'warn');
      }else if(b.id==='alpaca_key'&&inp.name==='apiKey'){
        if(/^PK[A-Z0-9]{10,}$/i.test(cleaned)){applyModeSwitch('paper');setHint('apiKey',L('Paper key detected ✓','Papirnøkkel gjenkjent ✓'),'ok');}
        else if(/^AK[A-Z0-9]{10,}$/i.test(cleaned)){applyModeSwitch('live');setHint('apiKey',L('Live key detected ✓','Ekte nøkkel gjenkjent ✓'),'ok');}
        else setHint('apiKey','');
      }
    };
    if(formEl){
      formEl.addEventListener('input',ev=>updateBrokerFieldHint(ev.target,false));
      formEl.addEventListener('focusout',ev=>updateBrokerFieldHint(ev.target,true));
    }
    const collectBrokerPayload=(dryRun=false)=>{
      const fd=new FormData(formEl);
      const data=Object.fromEntries(fd.entries());
      const payload={requestId:requestId(),provider:b.id,mode:data.mode||b.modes[0],dryRun,liveConfirmed:data.liveConfirmed==='true'||Boolean(el('[name=liveConfirmed]',formEl)?.checked)};
      for(const f of b.fields){
        const val=cleanPastedBrokerValue(f.name,data[f.name]??'');
        if(val||!f.optional)payload[f.name]=val;
      }
      return payload;
    };
    const testBtn=el('[data-product="broker-sheet-test"]',formEl);
    const testOut=el('[data-broker-test-result]',formEl);
    if(testBtn)testBtn.addEventListener('click',async()=>{
      if(!formEl.reportValidity())return;
      const errEl=el('[data-error]',formEl);
      if(errEl)errEl.textContent='';
      testBtn.disabled=true;
      const origTxt=testBtn.textContent;
      testBtn.textContent=L('Testing…','Tester…');
      if(testOut){testOut.classList.remove('is-hidden','is-ok','is-err');testOut.innerHTML=`<span class="pt-bs-t-spin">${L('Checking credentials & reading balances…','Sjekker nøkler og henter saldo…')}</span>`;}
      try{
        const payload=collectBrokerPayload(true);
        const res=await post('product-broker-connect',payload);
        const ccy=res.balances?.currency||'USD';
        if(testOut){
          testOut.classList.add('is-ok');
          testOut.innerHTML=`<div class="pt-bs-t-head"><strong>${L('Connection verified','Tilkobling bekreftet')} · ${res.latencyMs||1} ms</strong><span>${esc(res.accountLabel||b.name)}</span></div>
            <div class="pt-bs-t-stats"><span>${L('Equity','Egenkapital')}: <strong class="number">${res.balances?money(res.balances.equity,ccy):'—'}</strong></span><span>${L('Cash','Kontanter')}: <strong class="number">${res.balances?money(res.balances.cash,ccy):'—'}</strong></span><span>${L('Holdings','Posisjoner')}: <strong class="number">${res.positionsCount??0}</strong></span></div>
            <small>${L('Everything looks good — click Verify & Connect to save.','Alt ser bra ut — klikk Verifiser og koble til for å lagre.')}</small>`;
        }
        notify(`${L('Verified','Bekreftet')} ${res.accountLabel||b.name} (${res.latencyMs||1} ms)`,'success');
      }catch(error){
        const {msg,hint}=brokerErrorFriendlyHint(error,b,modeInput?.value||defaultMode);
        if(testOut){
          testOut.classList.add('is-err');
          testOut.innerHTML=`<strong>${L('Connection check failed','Tilkoblingstest feilet')}</strong><p>${esc(msg)}</p>${hint?`<small>${esc(hint)}</small>`:''}`;
        }
        if(errEl)errEl.textContent=hint?`${msg} ${hint}`:msg;
      }finally{
        testBtn.disabled=false;
        testBtn.textContent=origTxt;
      }
    });
    bindForm('#direct-broker-form',async()=>{
      const submitBtn=el('button[type="submit"]',formEl);
      const origLabel=submitBtn?.textContent;
      if(submitBtn)submitBtn.textContent=L('Connecting & syncing…','Kobler til og synkroniserer…');
      try{
        const payload=collectBrokerPayload(false);
        const res=await post('product-broker-connect',payload);
        await loadTerminalData();
        patchHoldingsWidget({force:true});
        showBrokerConnectedCard(res.connection,b,item);
        notify(`${L('Connected','Koblet til')} ${res.connection?.accountLabel||b.name} (${res.connection?.positions?.length||0} ${L('holdings synced','posisjoner synkronisert')}).`,'success');
      }catch(error){
        const {msg,hint}=brokerErrorFriendlyHint(error,b,modeInput?.value||defaultMode);
        if(submitBtn&&origLabel)submitBtn.textContent=origLabel;
        throw {message:hint?`${msg} ${hint}`:msg};
      }
    },{scope:dialog});
  }else if(active?.type==='csv'){
    const fileInput=el('#pt-sheet-csv-file',dialog);
    const errEl=el('.pt-bs-csv-box [data-error]',dialog);
    const dropZone=el('[data-csv-dropzone]',dialog);
    const processCsvFiles=async files=>{
      if(!files.length)return;
      if(errEl)errEl.textContent='';
      try{
        const {parseBrokerFileBytes}=await import('/terminal/broker-import.mjs?v=5');
        const payload=await Promise.all(files.map(async f=>({name:f.name,day:new Date(f.lastModified||Date.now()).toISOString().slice(0,10),bytes:new Uint8Array(await f.arrayBuffer())})));
        const res=await parseBrokerFileBytes(payload,active.csvId);
        if(res.error){
          const msg=res.error==='pdf'?L('PDF statements are not supported — export as CSV or Excel (.xlsx).','PDF støttes ikke — eksporter som CSV eller Excel (.xlsx).'):res.error==='empty'?L('No open holdings found in that file.','Fant ingen åpne posisjoner i filen.'):L('Could not read that statement format. Check the export instructions above.','Kunne ikke lese dette filformatet. Sjekk eksportveiledningen over.');
          if(errEl)errEl.textContent=msg;
          notify(msg);
          return;
        }
        upsertExternalBroker({broker:res.broker,importedAt:new Date().toISOString(),demo:false,book:res.book});
        patchHoldingsWidget({force:true});
        closeDialog();
        notify(`${L('Imported','Importerte')} ${res.book.pos.length} ${L('holdings from','posisjoner fra')} ${res.broker}${res.autoDetected?` (${L('auto-detected','autogjenkjent')})`:''}.`,'success');
      }catch{
        const msg=L('Could not parse the selected file.','Kunne ikke lese den valgte filen.');
        if(errEl)errEl.textContent=msg;
        notify(msg);
      }
    };
    if(fileInput)fileInput.addEventListener('change',async()=>{
      const files=[...(fileInput.files||[])];
      fileInput.value='';
      await processCsvFiles(files);
    });
    if(dropZone){
      const setDrag=(on,ev)=>{ev.preventDefault();ev.stopPropagation();dropZone.classList.toggle('is-dragover',on);};
      dropZone.addEventListener('dragenter',ev=>setDrag(true,ev));
      dropZone.addEventListener('dragover',ev=>setDrag(true,ev));
      dropZone.addEventListener('dragleave',ev=>setDrag(false,ev));
      dropZone.addEventListener('drop',async ev=>{setDrag(false,ev);const files=[...(ev.dataTransfer?.files||[])];await processCsvFiles(files);});
    }
  }
}
function openDirectBrokerDialog(providerId){
  openBrokerSheet(providerId,0);
}
function brokerPage(){
  const connections=brokerStatus?.connections||snapshot?.broker?.connections||[];
  const symGlyph=sym=>/-USD$|USDT$/i.test(String(sym||''))?terminalCryptoGlyph(sym):terminalInstrumentGlyph(sym);
  const dirAttr=lastSheetDir?` data-sheet-dir="${esc(lastSheetDir)}"`:'';
  lastSheetDir='';
  showDialog(L('Connect a brokerage','Koble til en megler'),`
    <div class="pt-bh-shell"${dirAttr}>
      ${connections.length?`<div class="pt-bh-connected">${connections.map(connection=>`<section class="pt-conn-card">
        <div class="pt-conn-card-head">
          <div class="pt-conn-card-id">${renderBrokerLogo(connection.adapter,connection.badge||'BRK','md','stocks')}<div><h3>${esc(connection.accountLabel)}</h3><small>${esc(connection.provider||'Broker')} · ${esc(connection.mode).toUpperCase()} · ${connection.canTrade===false?L('Holdings sync','Kun beholdning'):L('Holdings + Buy/Sell','Beholdning + Handel')}</small></div></div>
          <span class="p-status" data-state="${connection.status==='connected'?'current':'unavailable'}">${stateLabel(connection.status)}</span>
        </div>
        ${connection.stoppedReason?`<p class="p-meta">${esc(connection.stoppedReason)}</p>`:''}
        ${connection.positions?.some(p=>Number.isFinite(Number(p.quantity))&&!Number.isInteger(Number(p.quantity)))?`<p class="p-inline-note">${L('Automation trades whole shares only. Manage fractional shares at your broker.','Automatisk handel støtter bare hele aksjer. Brøkdeler av aksjer må du håndtere hos megleren din.')}</p>`:''}
        ${connection.balances?`<dl class="p-detail pt-conn-metrics"><div><dt>${L('Equity','Egenkapital')}</dt><dd class="number">${money(connection.balances.equity,connection.balances.currency)}</dd></div><div><dt>${L('Cash','Kontanter')}</dt><dd class="number">${money(connection.balances.cash,connection.balances.currency)}</dd></div><div><dt>${L('Buying power','Kjøpekraft')}</dt><dd class="number">${money(connection.balances.buyingPower||connection.balances.cash,connection.balances.currency)}</dd></div><div><dt>${L('Open orders','Åpne ordrer')}</dt><dd class="number">${(connection.orders||[]).length}</dd></div></dl>`:''}
        ${connection.positions?.length?`<div class="p-table-wrap" role="region" tabindex="0" aria-label="${L('Scrollable data table','Rullbar datatabell')}"><table><caption>${L('Live broker positions','Direkte meglerposisjoner')}</caption><tbody>${connection.positions.map(position=>`<tr><th><span class="pt-order-sym">${symGlyph(position.symbol)}<span>${esc(position.symbol)}</span></span></th><td class="number">${decimal(position.quantity)}</td><td class="number">${position.marketValue!=null?money(position.marketValue,position.currency||connection.balances?.currency||'USD'):'—'}</td>${connection.canTrade!==false?`<td>${button(L('Buy','Kjøp'),'broker-quick-trade','',`data-conn="${esc(connection.id)}" data-symbol="${esc(position.brokerSymbol||position.symbol)}" data-side="buy"`)} ${button(L('Sell','Selg'),'broker-quick-trade','',`data-conn="${esc(connection.id)}" data-symbol="${esc(position.brokerSymbol||position.symbol)}" data-side="sell" data-qty="${esc(String(position.quantity))}"`)}</td>`:''}</tr>`).join('')}</tbody></table></div>`:''}
        <div class="p-actions pt-conn-card-acts">
          ${connection.canTrade!==false&&connection.status==='connected'?button(L('Buy / Sell','Kjøp / Selg'),'broker-quick-trade','p-primary',`data-conn="${esc(connection.id)}" data-side="buy"`):''}
          ${button(L('Sync','Synkroniser'),'broker-sync','',`data-id="${esc(connection.id)}"`)}
          ${connection.adapter==='alpaca_oauth'?button(L('Stop automation','Stans automatisering'),'broker-stop','p-danger',`data-id="${esc(connection.id)}"`):''}
          ${button(L('Disconnect','Koble fra'),'broker-disconnect','',`data-id="${esc(connection.id)}"`)}
          ${safeWebUrl(connection.manageUrl)?`<a class="p-button" href="${esc(safeWebUrl(connection.manageUrl))}" target="_blank" rel="noopener noreferrer">${L('Portal ↗','Portal ↗')}</a>`:''}
        </div>
      </section>`).join('')}</div>`:''}
      ${brokerDirectoryMarkup('modal')}
      <footer class="pt-bh-footer">
        <span class="pt-bs-lock">${terminalIcon('shield-check')}${L('AES-256 encrypted · Passwords are never requested','AES-256-kryptert · Vi ber aldri om passord')}</span>
        <div class="pt-bh-foot-links">
          <button type="button" class="pt-bh-foot-btn" data-product="broker-select" data-broker-id="nortivo_bridge">${L('Custom Bridge API','Egen bro-API')}</button>
          <button type="button" class="pt-bh-foot-btn" data-product="broker-select" data-broker-id="any_broker_world" data-method-idx="1">${L('Import CSV / Excel','Importer CSV / Excel')}</button>
        </div>
      </footer>
    </div>`);
  if(typeof window!=='undefined'&&window.innerWidth>760)el('#pt-broker-search',dialog)?.focus({preventScroll:true});
}
function strategyForm(strategyId=null){const existing=strategies.find(item=>item.id===strategyId),connection=currentConnection();showDialog(existing?L('Edit strategy','Rediger strategi'):L('Create strategy','Opprett strategi'),`<p class="p-muted">${L('A saved strategy does not start automation. Review the account and risk limits in a separate consent step.','En lagret strategi starter ikke automatisering. Se gjennom konto og risikogrenser i et separat samtykketrinn.')}</p><form id="strategy-product-form" class="p-form"><div class="p-fields">${field(L('Name','Navn'),'name',existing?.name||'Daily SMA crossover','text','required maxlength="100"')}<label class="p-field"><span>${L('Instrument','Instrument')}</span><select name="instrumentId" required>${[...watchlist,...(selectedInstrument?[selectedInstrument]:[])].filter((item,index,all)=>all.findIndex(i=>i.id===item.id)===index).map(item=>`<option value="${esc(item.id)}" ${item.id===existing?.instrumentId?'selected':''}>${esc(item.symbol)} · ${esc(item.venue)}</option>`).join('')}</select></label>${field(L('Fast SMA period','Rask SMA-periode'),'fast',existing?.fast||'9','number','min="2" max="199" required')}${field(L('Slow SMA period','Langsom SMA-periode'),'slow',existing?.slow||'20','number','min="3" max="200" required')}${field(L('Whole-share size','Helt antall aksjer'),'quantity',existing?.quantity||'1','text','pattern="[1-9][0-9]*" inputmode="numeric" required')}<label class="p-field"><span>${L('Paper account','Papirkonto')}</span><select name="connectionId"><option value="">${L('Research only, no account','Kun analyse, ingen konto')}</option>${(brokerStatus?.connections||[]).map(item=>`<option value="${esc(item.id)}" ${item.id===(existing?.connectionId||connection?.id)?'selected':''}>${esc(item.accountLabel)}</option>`).join('')}</select></label><label class="p-check"><input type="checkbox" name="enabled" ${existing?.enabled?'checked':''}><span>${L('Enable this saved definition (automation requires separate consent)','Aktiver denne lagrede definisjonen (automatisering krever separat samtykke)')}</span></label></div>${formActions(L('Save validated strategy','Lagre validert strategi'))}</form>`);const id=requestId();bindForm('#strategy-product-form',async(data,form)=>{await api('product-strategy',{method:'POST',body:{requestId:id,...(existing?{strategyId:existing.id}:{}),strategy:{...data,fast:Number(data.fast),slow:Number(data.slow),mode:(brokerStatus?.connections||[]).find(item=>item.id===data.connectionId)?.mode||'paper',enabled:form.elements.enabled.checked}}});await loadTerminalData();closeDialog();renderTerminal();},{scope:dialog});}
function automationConsent(){const connection=currentConnection();if(!connection)return;const reviewed=strategies.filter(item=>item.enabled&&item.connectionId===connection.id).map(({id,name,version})=>({id,name,version}));showDialog(L('Enable account automation','Aktiver kontoautomatisering'),`<p class="p-notice warning">${L('This enables the selected strategy on the selected account after server checks. Review every limit. Existing broker orders remain your responsibility when automation stops.','Dette aktiverer den valgte strategien på den valgte kontoen etter serverkontroller. Gå gjennom hver grense. Eksisterende meglerordrer er fortsatt ditt ansvar når automatiseringen stanser.')}</p><form id="automation-consent-form" class="p-form"><p><strong>${esc(connection.accountLabel)} · ${esc(connection.mode)}</strong></p><label class="p-field"><span>${L('Enabled strategy','Aktivert strategi')}</span><select name="strategyId" required>${reviewed.map(item=>`<option value="${esc(item.id)}">${esc(item.name)} · v${item.version}</option>`).join('')}</select></label><div class="p-fields">${field(L('Maximum order notional (USD)','Maksimalt ordrebeløp (USD)'),'maxOrderNotional',connection.risk?.maxOrderNotional||'','text','inputmode="decimal" required')}${field(L('Maximum position notional (USD)','Maksimalt posisjonsbeløp (USD)'),'maxPositionNotional',connection.risk?.maxPositionNotional||'','text','inputmode="decimal" required')}${field(L('Daily loss limit (USD)','Daglig tapsgrense (USD)'),'maxDailyLoss',connection.risk?.maxDailyLoss||'','text','inputmode="decimal" required')}${field(L('Maximum orders per day','Maksimalt antall ordrer per dag'),'maxOrdersPerDay',connection.risk?.maxOrdersPerDay||'','number','min="1" max="100" required')}</div><label class="p-check"><input type="checkbox" name="consent" required><span>${L('I authorize only this account, saved strategy version and these risk limits. I understand how to stop new entries and manage existing orders directly at the broker.','Jeg godkjenner kun denne kontoen, den lagrede strategiversjonen og disse risikogrensene. Jeg forstår hvordan nye innganger stanses og eksisterende ordrer håndteres direkte hos megleren.')}</span></label>${formActions(L('Enable this automation','Aktiver denne automatiseringen'))}</form>`);const id=requestId(),expectedAutomationRevision=connection.automationRevision??0;bindForm('#automation-consent-form',async data=>{await api('product-broker-consent',{method:'POST',body:{requestId:id,connectionId:connection.id,expectedAutomationRevision,strategyId:data.strategyId,strategyVersion:reviewed.find(item=>item.id===data.strategyId)?.version,automationEnabled:true,...(connection.mode==='live'?{liveConsentConfirmed:true}:{}),risk:{maxOrderNotional:data.maxOrderNotional,maxPositionNotional:data.maxPositionNotional,maxDailyLoss:data.maxDailyLoss,maxOrdersPerDay:Number(data.maxOrdersPerDay)}}});await loadTerminalData();closeDialog();renderTerminal();},{scope:dialog});}

let brokerOrderDraft=null;
function brokerOrder(reduceOnly=false,draft=null){
  const tradable=tradableConnections();
  const connection=(draft?.connectionId&&tradable.find(c=>c.id===draft.connectionId))||tradable[0]||currentConnection();
  if(!connection||connection.canTrade===false){brokerPage();return;}
  const isDirect=connection.adapter&&connection.adapter!=='alpaca_oauth';
  const defaultSym=draft?.symbol||(terminalView==='crypto'?cryptoSelectedPair:selectedInstrument?.symbol)||(connection.positions?.[0]?.symbol)||'NVDA';
  const selected=draft?.instrumentId||(reduceOnly?null:selectedInstrument?.id);
  const allowedTypes=isDirect?(connection.orderTypes?.length?connection.orderTypes:['market','limit','stop','stop_limit']):['market','limit'];
  const typeLabels={market:L('Market','Marked'),limit:'Limit',stop:'Stop',stop_limit:L('Stop-Limit','Stop-Limit')};
  const liveRefPx=(terminalView==='crypto'?Number(cryptoQuotes.find(q=>q.pair===defaultSym)?.price||cryptoChartData?.quote?.price||0):Number(marketData?.quote?.price||0));
  const ccy=connection.balances?.currency||'USD';
  showDialog(reduceOnly?L('Reduce an existing position','Reduser en eksisterende posisjon'):L('Place Broker Buy / Sell Order','Legg inn kjøps- eller salgsordre'),`
    <p class="p-notice warning"><strong>${esc(connection.accountLabel)}</strong> · ${connection.mode==='live'?L('LIVE BROKERAGE · REAL MONEY','EKTE MEGLERKONTO · EKTE PENGER'):L('PAPER / PRACTICE · SIMULATED MONEY','PAPIR / DEMO · SIMULERTE PENGER')}${connection.balances?` · ${L('Buying power','Kjøpekraft')}: ${money(connection.balances.buyingPower||connection.balances.cash,ccy)}`:''}</p>
    <form id="broker-order-form" class="p-form">
      <div class="p-fields">
        ${tradable.length>1?`<label class="p-field"><span>${L('Broker account','Meglerkonto')}</span><select name="connectionId">${tradable.map(c=>`<option value="${esc(c.id)}" ${c.id===connection.id?'selected':''}>${esc(c.accountLabel)} (${esc(c.mode)})</option>`).join('')}</select></label>`:`<input type="hidden" name="connectionId" value="${esc(connection.id)}">`}
        ${isDirect?`<label class="p-field"><span>${L('Ticker / Trading Pair','Ticker / Handelspar')}</span><input name="symbol" type="text" value="${esc(defaultSym)}" placeholder="${connection.assetClasses?.includes('crypto')&&!connection.assetClasses?.includes('stocks')?'BTC-USD, ETH-USD, SOL-USD':'AAPL, NVDA, MSFT or EQNRo_EQ'}" required></label>`:`<label class="p-field"><span>${L('Instrument','Instrument')}</span><select name="instrumentId" required>${reduceOnly?(connection.positions||[]).map(position=>{const match=position.instrumentId?{id:position.instrumentId,symbol:position.symbol}:watchlist.find(item=>item.symbol===position.symbol)||instrumentResults.find(item=>item.symbol===position.symbol);return match?`<option value="${esc(match.id)}">${esc(position.symbol)} · ${decimal(position.quantity)} ${L('held','eid')}</option>`:'';}).join(''):[...watchlist,...(selectedInstrument?[selectedInstrument]:[])].filter((item,index,all)=>all.findIndex(i=>i.id===item.id)===index).map(item=>`<option value="${esc(item.id)}" ${item.id===selected?'selected':''}>${esc(item.symbol)} · ${esc(item.venue)} · ${esc(item.currency)}</option>`).join('')}</select></label>`}
        <label class="p-field"><span>${L('Side','Retning')}</span><select name="side">${reduceOnly?'':`<option value="buy" ${draft?.side==='buy'?'selected':''}>${L('Buy','Kjøp')}</option>`}<option value="sell" ${reduceOnly||draft?.side==='sell'?'selected':''}>${L('Sell','Selg')}</option></select></label>
        ${field(isDirect?L('Quantity (shares or crypto units)','Antall (aksjer eller kryptoenheter)'):L('Whole shares','Helt antall aksjer'),'quantity',draft?.quantity||'','text',isDirect?'inputmode="decimal" required':'pattern="[1-9][0-9]*" inputmode="numeric" required')}
        <label class="p-field"><span>${L('Order type','Ordretype')}</span><select name="type">${allowedTypes.map(t=>`<option value="${t}" ${draft?.type===t?'selected':''}>${esc(typeLabels[t]||t)}</option>`).join('')}</select></label>
        ${field(L('Limit price (Limit & Stop-Limit)','Limitkurs (Limit & Stop-Limit)'),'limitPrice',draft?.limitPrice||'','text','inputmode="decimal"')}
        ${allowedTypes.some(t=>t==='stop'||t==='stop_limit')?field(L('Stop trigger price (Stop & Stop-Limit)','Stoppkurs (Stop & Stop-Limit)'),'stopPrice',draft?.stopPrice||'','text','inputmode="decimal"'):''}
        <label class="p-field"><span>${L('Time in force','Gyldighet')}</span><select name="timeInForce"><option value="day" ${draft?.timeInForce==='day'?'selected':''}>${L('Day','Dag')}</option><option value="gtc" ${draft?.timeInForce==='gtc'?'selected':''}>GTC</option></select></label>
      </div>
      <div class="pt-order-estimate" id="pt-order-estimate">${liveRefPx>0?`${L('Reference price','Referansekurs')}: <strong>${money(liveRefPx.toFixed(2),ccy)}</strong>`:''}</div>
      ${formActions(L('Review order details','Se gjennom ordredetaljer'))}
    </form>`);
  const updateEst=()=>{
    const form=el('#broker-order-form',dialog),out=el('#pt-order-estimate',dialog);
    if(!form||!out)return;
    const q=Number(form.elements.quantity?.value||0);
    const lim=Number(form.elements.limitPrice?.value||0),stp=Number(form.elements.stopPrice?.value||0);
    const px=lim||stp||liveRefPx||0;
    const baseTxt=q>0&&px>0?`${L('Estimated order value','Estimert ordreverdi')}: <strong class="number">${money((q*px).toFixed(2),ccy)}</strong>${connection.risk?.maxOrderNotional?` · ${L('Cap','Grense')}: ${money(connection.risk.maxOrderNotional,'USD')}`:''}`:(liveRefPx>0?`${L('Reference price','Referansekurs')}: <strong class="number">${money(liveRefPx.toFixed(2),ccy)}</strong>`:'');
    let thetaNote='';
    if(liveRefPx>0&&stp>0){
      const distPct=Math.abs(liveRefPx-stp)/liveRefPx*100;
      const noisePct=Math.max(0.35,(chart?.thetaCloud?.horizonSigPct||1.4)*0.55);
      thetaNote=distPct<noisePct?`<span class="pt-tb-trap"> · ${L('Stop-Hunt Guard','Stoppjakt-vern')}: ${distPct.toFixed(2)}% &lt; ±${noisePct.toFixed(2)}% ${L('noise','støy')}</span>`:`<span class="pt-tb-ok"> · ${L('Stop distance','Stoppavstand')} ${distPct.toFixed(2)}%</span>`;
    }
    out.innerHTML=baseTxt+thetaNote;
  };
  el('#broker-order-form',dialog)?.addEventListener('input',updateEst);
  updateEst();
  bindForm('#broker-order-form',async data=>{
    if(['limit','stop_limit'].includes(data.type)&&!/^\d+(?:\.\d+)?$/.test(String(data.limitPrice||'').trim()))throw{code:'INVALID_LIMIT_PRICE',message:L('Enter a positive limit price.','Skriv inn en positiv limitkurs.')};
    if(['stop','stop_limit'].includes(data.type)&&!/^\d+(?:\.\d+)?$/.test(String(data.stopPrice||'').trim()))throw{code:'INVALID_STOP_PRICE',message:L('Enter a positive stop trigger price.','Skriv inn en positiv stoppkurs.')};
    const chosen=tradable.find(c=>c.id===data.connectionId)||connection;
    brokerOrderDraft={...data,connectionId:chosen.id,reduceOnly,referencePrice:liveRefPx>0?String(liveRefPx):undefined};
    reviewBrokerOrder(chosen);
  },{scope:dialog});
}
function reviewBrokerOrder(connection){
  const draft=brokerOrderDraft;
  const isDirect=connection.adapter&&connection.adapter!=='alpaca_oauth';
  const instrument=!isDirect?([...watchlist,...instrumentResults,...(selectedInstrument?[selectedInstrument]:[])].find(item=>item.id===draft.instrumentId)||watchlistFromIds([draft.instrumentId])[0]):null;
  const labelSym=isDirect?String(draft.symbol||'').toUpperCase():(instrument?.symbol||draft.instrumentId);
  const ccy=connection.balances?.currency||instrument?.currency||'USD';
  const pxSummary=draft.type==='limit'?money(draft.limitPrice,ccy):draft.type==='stop'?`Stop @ ${money(draft.stopPrice,ccy)}`:draft.type==='stop_limit'?`Stop ${money(draft.stopPrice,ccy)} · Limit ${money(draft.limitPrice,ccy)}`:L('Market price at execution','Markedspris ved utførelse');
  showDialog(L('Confirm broker order','Bekreft meglerordre'),`
    <p class="p-notice warning"><strong>${esc(connection.accountLabel)} · ${esc(connection.mode).toUpperCase()}</strong></p>
    <dl class="p-detail">
      <div><dt>${L('Broker','Megler')}</dt><dd>${esc(connection.provider||'Broker')}</dd></div>
      <div><dt>${L('Asset','Instrument')}</dt><dd>${esc(labelSym)}${instrument?.venue?` · ${esc(instrument.venue)}`:''} · ${esc(ccy)}</dd></div>
      <div><dt>${L('Side / quantity','Retning / antall')}</dt><dd>${draft.side==='buy'?L('Buy','Kjøp'):L('Sell','Selg')} ${decimal(draft.quantity)}</dd></div>
      <div><dt>${L('Order type','Ordretype')}</dt><dd>${esc(draft.type)} · ${pxSummary}</dd></div>
      <div><dt>${L('Duration','Varighet')}</dt><dd>${esc(String(draft.timeInForce||'day').toUpperCase())}</dd></div>
    </dl>
    <p class="p-meta">${L('Submitting transmits this order to your connected brokerage account. Execution, partial fills and commissions are handled by your broker.','Innsending sender ordren til din tilkoblede meglerkonto. Utførelse, delutførelser og kurtasje håndteres av megleren.')}</p>
    <form id="broker-order-confirm-form"><label class="p-check"><input type="checkbox" required><span>${L('I confirm this exact account, symbol, side and quantity.','Jeg bekrefter konto, symbol, retning og antall.')}</span></label>${formActions(connection.mode==='live'?L('Submit live order','Send ordre med ekte penger'):L('Submit paper order','Send papirordre'),button(L('Edit order','Rediger ordre'),'edit-broker-order'))}</form>`);
  const id=requestId();
  bindForm('#broker-order-confirm-form',async()=>{
    const body={requestId:id,...draft,confirmed:true};
    if(!['limit','stop_limit'].includes(draft.type))delete body.limitPrice;
    if(!['stop','stop_limit'].includes(draft.type))delete body.stopPrice;
    const res=await api('product-broker-order',{method:'POST',body});
    await loadTerminalData();
    patchHoldingsWidget({force:true});
    closeDialog();
    renderTerminal();
    notify(res.submitted?`${L('Order submitted to','Ordre sendt til')} ${connection.provider} (${esc(res.intent?.status||'accepted')}).`:L('Order intent saved. Check its broker-confirmed status.','Ordreintensjonen er lagret. Kontroller den meglerbekreftede statusen.'));
  },{scope:dialog});
}
function backtestDiagnostics(r){
  if(!r.risk)return '';
  const percent=n=>Number.isFinite(n)?decimal(n)+'%':'—';
  const row=(name,v)=>`<div><dt>${name}</dt><dd>${esc(String(v))}</dd></div>`;
  return `<dl class="p-detail">
    ${row(L('Buy and hold · same quantity','Kjøp og behold · samme antall'),percent(r.benchmark?.returnPercent))}
    ${row(L('Max drawdown','Største verdifall'),percent(r.risk.maxDrawdownPercent))}
    ${row(L('Exposure','Eksponering'),percent(r.risk.exposurePercent))}
    ${row(L('Closed trades','Lukkede handler'),r.risk.closedTrades)}
    ${row(L('Fees and slippage · USD','Gebyr og prisglidning · USD'),decimal(r.risk.feesPaid+r.risk.slippagePaid))}
    ${row(L('Last 20% · flat restart','Siste 20 % · ny start'),percent(r.holdout?.returnPercent))}
    ${row(L('Same period · buy and hold','Samme periode · kjøp og behold'),percent(r.holdout?.benchmarkReturnPercent))}
    ${row(L('Doubled costs','Doble kostnader'),percent(r.stress?.returnPercent))}
  </dl>${r.warnings.map(w=>`<p class="p-meta">${esc(w)}</p>`).join('')}`;
}
function backtestForm(){showDialog(L('Backtest a saved strategy','Test en lagret strategi historisk'),`<p class="p-notice warning">${L('Simulation, not live or customer returns. Historical data, missing bars, fees and slippage affect the result.','Simulering, ikke faktisk handel eller kundeavkastning. Historiske data, manglende kurspunkter, gebyrer og prisglidning påvirker resultatet.')}</p><form id="backtest-form" class="p-form"><label class="p-field"><span>${L('Saved strategy','Lagret strategi')}</span><select name="strategyId" required>${strategies.map(strategy=>`<option value="${esc(strategy.id)}">${esc(strategy.name)} · v${strategy.version}</option>`).join('')}</select></label><div class="p-fields">${field(L('Initial simulated cash (USD)','Simulert startkapital (USD)'),'initialCash','10000','number','min="100" max="10000000" step="0.01" required')}${field(L('Fee per fill (USD)','Gebyr per utførelse (USD)'),'fee','1','number','min="0" max="100" step="0.01" required')}${field(L('Slippage (basis points)','Prisglidning (basispunkter)'),'slippageBps','5','number','min="0" max="1000" step="1" required')}</div>${formActions(L('Run simulation','Kjør simulering'))}</form><div id="backtest-results" aria-live="polite"></div>`);const id=requestId();bindForm('#backtest-form',async data=>{const result=await api('product-backtest',{method:'POST',body:{requestId:id,strategyId:data.strategyId,costs:{initialCash:Number(data.initialCash),fee:Number(data.fee),slippageBps:Number(data.slippageBps)}}});el('#backtest-results',dialog).innerHTML=`<hr class="p-separator"><h3>${L('Simulated result','Simulert resultat')}</h3><dl class="p-detail"><div><dt>${L('Starting cash','Startkapital')}</dt><dd>${money(result.initialCash)}</dd></div><div><dt>${L('Ending equity','Sluttverdi')}</dt><dd>${money(result.endingEquity)}</dd></div><div><dt>${L('Simulated return','Simulert avkastning')}</dt><dd>${decimal(result.returnPercent)}%</dd></div><div><dt>${L('Simulated trades','Simulerte handler')}</dt><dd>${Array.isArray(result.trades)?result.trades.length:esc(result.trades)}</dd></div></dl>${backtestDiagnostics(result)}<p class="p-source">${esc(typeof result.source==='object'?result.source.name||result.source.provider:result.source||'')}</p><p class="p-meta">${esc(Array.isArray(result.assumptions)?result.assumptions.join(' '):typeof result.assumptions==='object'?JSON.stringify(result.assumptions):result.assumptions||'')}</p>`;},{scope:dialog});}
function scanForm(){showDialog(L('Scan supported instruments','Skann støttede instrumenter'),`<p class="p-muted">${L('Choose up to eight watchlist instruments. A scan is evidence from completed data, not an order or a forecast.','Velg opptil åtte instrumenter i overvåkingslisten. En skanning er grunnlag fra fullførte data, ikke en ordre eller en prognose.')}</p><form id="scan-form" class="p-form">${watchlist.map(item=>`<label class="p-check"><input type="checkbox" name="instrumentIds" value="${esc(item.id)}"><span>${esc(item.symbol)} · ${esc(item.venue)}</span></label>`).join('')}${formActions(L('Run scan','Kjør skanning'))}</form><div id="scan-results" aria-live="polite"></div>`);const id=requestId();bindForm('#scan-form',async(data,form)=>{const ids=new FormData(form).getAll('instrumentIds');if(!ids.length||ids.length>8)throw{code:'INVALID_SCAN',message:L('Choose one to eight instruments.','Velg ett til åtte instrumenter.')};const result=await api('product-scan',{method:'POST',body:{requestId:id,instrumentIds:ids}});el('#scan-results',dialog).innerHTML=`<hr class="p-separator"><p class="p-meta">${esc(typeof result.definition==='string'?result.definition:JSON.stringify(result.definition))} · ${date(result.asOf)}</p><ul class="p-list">${(result.results||[]).map(item=>`<li><strong>${esc(item.instrumentId)}</strong><span class="p-meta">${item.signal?`${esc(item.signal.signal)} · ${date(item.signal.time)}`:L('Insufficient current history','Utilstrekkelig oppdatert historikk')}</span></li>`).join('')}</ul>`;},{scope:dialog});}
function integrationStatus(){const titles={market:L('Market data','Markedsdata'),news:L('News','Nyheter'),calendar:L('Calendar','Kalender'),broker:L('Brokerage','Megler'),ai:L('AI explanations','KI-forklaringer'),worker:L('Trading engine','Handelsmotor'),strategy:L('Strategy tools','Strategiverktøy'),email:L('Account email','Konto-e-post'),billing:L('Payments','Betalinger')},features={market:'market.read',news:'news.read',calendar:'calendar.read',broker:'broker.connect',ai:isTerminal()?'ai.advanced':'ai.basic',worker:'automation.run'};showDialog(L('Connections','Tilkoblinger'),`<p>${L('Check which services are available and which tools your subscription includes. Account access is shown separately from service availability.','Se hvilke tjenester som er tilgjengelige, og hvilke verktøy abonnementet ditt inkluderer. Kontotilgang vises adskilt fra tjenestens tilgjengelighet.')}</p><ul class="p-list">${Object.entries(snapshot?.readiness||catalog?.readiness||{}).map(([key,state])=>`<li><div class="p-actions"><h3>${titles[key]||esc(key)}</h3><span class="p-status" data-state="${dataState(state)}">${rawStateName(dataState(state))}</span></div><p class="p-meta">${esc(state.provider||L('No provider selected','Ingen leverandør valgt'))}${features[key]?` · ${has(features[key])?L('Included in your plan','Inkludert i abonnementet ditt'):L('Not included in your plan','Ikke inkludert i abonnementet ditt')}`:''}</p>${key==='broker'?button(L('Manage brokerage','Administrer megler'),'broker'):''}<details><summary>${L('Connection details','Tilkoblingsdetaljer')}</summary><dl class="p-detail"><div><dt>${L('Configuration','Oppsett')}</dt><dd>${state.configured?L('Configured','Konfigurert'):L('Pending','Venter')}</dd></div><div><dt>${L('Data permissions','Datatillatelser')}</dt><dd>${state.permissionsReady?L('Confirmed','Bekreftet'):L('Pending','Venter')}</dd></div><div><dt>${L('Last connection check','Siste tilkoblingskontroll')}</dt><dd>${state.reachable===true?L('Successful','Vellykket'):state.reachable===false?L('Failed','Mislyktes'):L('Not checked','Ikke kontrollert')}</dd></div>${state.authorizationRequired?`<div><dt>${L('Account authorization','Kontogodkjenning')}</dt><dd>${state.authorized?L('Approved','Godkjent'):L('Required','Kreves')}</dd></div>`:''}${state.coverage?`<div><dt>${L('Coverage','Dekning')}</dt><dd>${esc(typeof state.coverage==='string'?state.coverage:JSON.stringify(state.coverage))}</dd></div>`:''}</dl></details></li>`).join('')||`<li>${L('Connection status is not available yet.','Tilkoblingsstatus er ikke tilgjengelig ennå.')}</li>`}</ul>${snapshot?.capabilities?.admin?`<details><summary>${L('Owner tools','Eierverktøy')}</summary><div class="p-actions">${button(L('Inspect operational health','Se driftsstatus'),'admin-health')}${button(L('Check provider connections','Kontroller leverandørtilkoblinger'),'admin-probe')}${button(L('Verify AI model','Bekreft KI-modell'),'admin-probe-ai')}</div></details>`:''}`);}
function fullNews(){showDialog(L('News research','Nyhetsanalyse'),`<p class="p-meta">${L('Search the loaded licensed articles. Selected instrument context','Søk i de innlastede lisensierte artiklene. Valgt instrumentkontekst')}: ${esc(selectedInstrument?.symbol||L('All markets','Alle markeder'))}.</p><div class="p-fields"><label class="p-field"><span>${L('Headline search','Overskriftssøk')}</span><input id="news-loaded-search" type="search" autocomplete="off"></label><label class="p-field"><span>${L('Publisher','Utgiver')}</span><select id="news-publisher"><option value="">${L('All publishers','Alle utgivere')}</option>${[...new Set(news.map(item=>item.source))].map(source=>`<option>${esc(source)}</option>`).join('')}</select></label></div><div id="full-news-results" aria-live="polite"></div>`);const display=()=>{const query=el('#news-loaded-search',dialog).value.trim().toLowerCase(),source=el('#news-publisher',dialog).value,items=news.filter(item=>(!query||item.title.toLowerCase().includes(query))&&(!source||item.source===source));el('#full-news-results',dialog).innerHTML=items.length?`<ul class="p-list">${items.map(item=>`<li><h3>${safeWebUrl(item.url)?`<a href="${esc(safeWebUrl(item.url))}" target="_blank" rel="noopener noreferrer">${esc(item.title)}</a>`:esc(item.title)}</h3><span class="p-meta">${esc(item.source)} · ${date(item.publishedAt)} · ${esc((item.symbols||[]).join(', '))}</span>${item.summary?`<p>${esc(item.summary)}</p>`:''}</li>`).join('')}</ul>`:`<p class="p-notice p-inline-note">${L('No loaded articles match these filters.','Ingen innlastede artikler passer filtrene.')}</p>`;};el('#news-loaded-search',dialog).addEventListener('input',display);el('#news-publisher',dialog).addEventListener('change',display);display();}
function fullCalendar(){showDialog(L('Economic event research','Økonomisk hendelsesanalyse'),`<p class="p-meta">${L('Provider release times use your timezone','Leverandørens publiseringstider bruker tidssonen din')}: ${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}. ${L('Missing release values remain unknown.','Manglende publiserte verdier forblir ukjente.')}</p><div class="p-fields"><label class="p-field"><span>${L('Country','Land')}</span><select id="calendar-country"><option value="">${L('All countries','Alle land')}</option>${[...new Set(events.map(item=>item.country))].map(value=>`<option>${esc(value)}</option>`).join('')}</select></label><label class="p-field"><span>${L('Currency','Valuta')}</span><select id="calendar-currency"><option value="">${L('All currencies','Alle valutaer')}</option>${[...new Set(events.map(item=>item.currency).filter(Boolean))].map(value=>`<option>${esc(value)}</option>`).join('')}</select></label><label class="p-field"><span>${L('Importance','Viktighet')}</span><select id="calendar-importance"><option value="">${L('All levels','Alle nivåer')}</option>${[...new Set(events.map(item=>item.importance).filter(Boolean))].map(value=>`<option>${esc(value)}</option>`).join('')}</select></label></div><div id="full-calendar-results" aria-live="polite"></div>${remindersPanel()}`);const display=()=>{const country=el('#calendar-country',dialog).value,currency=el('#calendar-currency',dialog).value,importance=el('#calendar-importance',dialog).value,items=events.filter(item=>(!country||item.country===country)&&(!currency||item.currency===currency)&&(!importance||String(item.importance)===importance));el('#full-calendar-results',dialog).innerHTML=items.length?`<ul class="p-list">${items.map(item=>`<li><h3>${esc(item.title)}</h3><span class="p-meta">${date(item.time)} · ${esc(item.country)} · ${esc(item.currency)} · ${esc(item.importance??'')}</span><dl class="p-detail"><div><dt>${L('Actual','Faktisk')}</dt><dd>${esc(item.actual??'—')} ${esc(item.unit||'')}</dd></div><div><dt>${L('Consensus','Konsensus')}</dt><dd>${esc(item.consensus??'—')}</dd></div><div><dt>${L('Previous','Forrige')}</dt><dd>${esc(item.previous??'—')}</dd></div><div><dt>${L('Revised','Revidert')}</dt><dd>${esc(item.revised??'—')}</dd></div></dl>${safeWebUrl(item.url)?`<a class="p-meta" href="${esc(safeWebUrl(item.url))}" target="_blank" rel="noopener noreferrer">${esc(item.source||L('Original source','Originalkilde'))}</a>`:''}${reminderControls(item)}</li>`).join('')}</ul>`:`<p class="p-notice p-inline-note">${L('No loaded events match these filters.','Ingen innlastede hendelser passer filtrene.')}</p>`;};for(const id of ['calendar-country','calendar-currency','calendar-importance'])el('#'+id,dialog).addEventListener('change',display);display();}
async function exportRecords(legacy=false){let blob;if(legacy){const response=await fetch('/.netlify/functions/terminal?action=export',{credentials:'same-origin'});if(!response.ok){const error=await response.json().catch(()=>({}));throw error.error||{code:'EXPORT_UNAVAILABLE'};}blob=await response.blob();}else{const data=await api('product-portfolio-export',{params:{portfolioId:selectedPortfolioId}});blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});}const url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download=legacy?'nortivo-paper-history.csv':'nortivo-portfolio.json';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function renderWorkspace(){if(sessionExpired&&!user()){authScreen('login');return;}if(isTerminal())renderTerminal();else portfolioPage();}
async function changeLanguage(){if(dialog.open)return;const drafts=[...root.querySelectorAll('form[id]')].map(form=>({id:form.id,fields:[...form.elements].filter(control=>control.name).map(control=>({name:control.name,type:control.type,value:control.value,checked:control.checked}))}));const next=locale==='nb'?'en':'nb';locale=next;intent={...intent,locale:next,returnPath:intent.returnPath.replace(/^\/(en|nb)\//,`/${next}/`)};const route=location.pathname.replace(/^\/(?:(?:en|nb)\/)?/,`/${next}/`),query=new URLSearchParams(location.search);query.set('locale',next);if(query.has('returnPath'))query.set('returnPath',intent.returnPath);if(query.has('returnTo'))query.set('returnTo',intent.returnPath);history.replaceState(null,'',route+'?'+query+location.hash);document.documentElement.lang=next;persistIntent();if(surface==='pricing')renderPricing();else if(surface==='auth')authScreen(authMode);else if(surface==='verification')verificationScreen();else if(surface==='account')await accountPage(accountTab);else renderWorkspace();for(const draft of drafts){const form=el('#'+draft.id,root);if(!form)continue;const used=new Set();for(const saved of draft.fields){const control=[...form.elements].find((node,index)=>node.name===saved.name&&node.type===saved.type&&!used.has(index));if(!control)continue;used.add([...form.elements].indexOf(control));if(saved.type==='checkbox'||saved.type==='radio')control.checked=saved.checked;else control.value=saved.value;}if(draft.id==='billing-plan-form')form.dispatchEvent(new Event('change',{bubbles:true}));}el('[data-product="language"]',root)?.focus();if(user()&&snapshot.selectedPlan){try{await post('product-select-plan',intent);}catch(error){notify(errorText(error));}}}
// Stream ticks are display-only. Never replace provider bars with synthetic
// candles or send these prices to the execution engine.
function mergeQuoteHistory(data){
  const q=marketData?.quote;
  if(!q)return !data.quote && marketData?.streamState?{...data,streamState:marketData.streamState}:data;
  // A quote can beat the initial candles, including an empty quote-only snapshot.
  if(!data.quote)return {...data,quote:q};
  if(q.instrumentId!==data.quote.instrumentId)return data;
  const incoming=Date.parse(data.quote.asOf), previous=Date.parse(q.asOf);
  const healthy=point=>Number(point.price)>0 && ['current','market_closed','delayed','unverified','simulated'].includes(point.freshness);
  if(Number.isFinite(previous) && (!Number.isFinite(incoming) || incoming<previous ||
    healthy(q)&&(!healthy(data.quote)||q.streamed && incoming===previous))){
    return {...data,quote:withChange(q,data.quote)};
  }
  return data;
}
function withChange(q,reference){
  const previous=q.previousClose || (q.instrumentId===reference?.instrumentId && q.source===reference.source?reference.previousClose:null);
  return {...q,previousClose:previous,changePercent:q.changePercent??(Number(previous)>0?(Number(q.price)/Number(previous)-1)*100:null)};
}
function receiveQuote(q){
  if(selectedInstrument?.id!==q.instrumentId || terminalMode!=='provider' || !pro() || surface!=='workspace')return;
  const prior=marketData?.quote;
  if(prior?.instrumentId===q.instrumentId && Date.parse(q.asOf)<Date.parse(prior.asOf))return;
  const quote=withChange(q,prior);
  if(watchlist.some(i=>i.id===q.instrumentId))watchPrices.set(q.instrumentId,quote);
  marketData={...marketData,quote,streamState:null};
  patchQuote(quote);
  if(chart?.market?.symbol===q.symbol && chartViewKey===chartCacheKey())chart.updateStreamPrice?.(Number(q.price),liveCandleMeta(q));
}
function liveCandleMeta(q){return {asOf:q.asOf,formingBar:q.formingBar,marketOpen:q.marketOpen};}
function patchQuote(quote){
  const history=el('.chart-indicators > span.muted',root);
  if(history){
    const caption=chartHistoryLabel();
    if(history.textContent!==caption)history.textContent=caption;
  }
  const provenance=el('.chart-provenance',root);
  const label=terminalChartProvenance(quote,false);
  if(provenance && provenance.textContent!==label)provenance.textContent=label;
  const status=el('.pt-modebar .p-status',root);
  const feedPill=el('.pt-modebar .pt-feed-pill',root);
  const footDot=el('.pt-quiet-footer .pt-live-dot',root);
  if(status||feedPill||footDot){
    const feed=terminalFeedStatus();
    if(status){
      if(status.textContent!==feed.label)status.textContent=feed.label;
      if(status.dataset&&status.dataset.state!==feed.state)status.dataset.state=feed.state;
    }
    if(feedPill){
      if(feedPill.dataset&&feedPill.dataset.state!==feed.state)feedPill.dataset.state=feed.state;
      const lbl=feedPill.querySelector?.('.pt-feed-label');
      if(lbl&&lbl.textContent!==feed.label)lbl.textContent=feed.label;
    }
    if(footDot&&footDot.dataset&&footDot.dataset.state!==feed.state)footDot.dataset.state=feed.state;
  }
  if(!quote)return;
  const price=decimal(quote.price), change=quote.changePercent;
  const prevP=holdingLastValMap.get('eq:'+quote.instrumentId),curP=Number(quote.price),dir=prevP!=null&&Number.isFinite(curP)&&curP!==prevP?curP-prevP:0;
  if(Number.isFinite(curP)&&curP>0){holdingLastValMap.set('eq:'+quote.instrumentId,curP);if(quote.symbol)checkLivePriceAlerts(quote.symbol,curP,'stock');}
  const row=el('.watch-table tr.selected',root);
  const watchPrice=row?.querySelector('[data-watch-price]');
  const node=el('#product-chart-value',root);
  if(node){if(node.textContent!==price){node.textContent=price;if(dir)flashTick(node,dir);}if(node.dataset)delete node.dataset.empty;else node.removeAttribute?.('data-empty');}
  if(watchPrice && watchPrice.textContent!==price){watchPrice.textContent=price;if(dir)flashTick(watchPrice,dir);}
  if(row && row.title!==label)row.title=label;
  if(!marketData?.bars?.length && quote.streamed){
    const [title,detail]=chartEmptyText(quote,quote.symbol);
    for(const [selector,value] of [['.p-chart-empty h2',title],['.p-chart-empty h2 + p',detail]]){
      const target=el(selector,root);
      if(target&&target.textContent!==value)target.textContent=value;
    }
  }
  let changeNode=el('.chart-change',root);
  if(!changeNode && change!=null && node?.parentElement){
    changeNode=document.createElement('span');changeNode.className='chart-change';node.after(changeNode);
  }
  for(const target of [changeNode,row?.querySelector('[data-watch-chg]')]){
    if(!target)continue;
    const value=change!=null && Number.isFinite(Number(change))?(change>0?'+':'')+terminalPercent(change)+'%':'—';
    if(target.textContent!==value)target.textContent=value;
    target.classList.toggle('positive', change>0);
    target.classList.toggle('negative', change<0);
    target.classList.toggle('flat', !(change>0||change<0));
  }
  patchLiveDock();
}
function applyPolledMarket(data) {
  data=mergeQuoteHistory(data);
  const oldMarket = chartMarket();
  // A late or empty history response must not roll back the last visible candle.
  if(oldMarket && (!data.bars?.length || Date.parse(data.bars.at(-1).time)<Date.parse(marketData.bars.at(-1).time))){
    data={...data,bars:marketData.bars,source:marketData.source,streamOnly:false,
      history:marketData.history?{...marketData.history,stale:true}:undefined};
  }
  const barsChanged = !equalChartBars(marketData?.bars, data.bars);
  marketData = barsChanged ? data : { ...data, bars: marketData?.bars };
  if (surface !== 'workspace' || dialog?.open) return;

  const market = chartMarket();
  if (!oldMarket && market) {
    queueTerminalRender({ chartOnly: true });
    return;
  }

  patchQuote(data.quote);
  if (chart && market && (barsChanged || oldMarket?.priceDecimals !== market.priceDecimals)) {
    chart.update(market, { timeframe: resolution, indicators: { ...chartIndicators }, avgEntryPrice: activeAvgEntryPrice(), levels: activeChartLevels() });
  } else if(data.quote && chart && market && (data.quote.streamed || chart.market?.quote?.streamed) &&
    chart.market?.symbol===market.symbol && chartViewKey===chartCacheKey()){
    chart.updateStreamPrice?.(Number(data.quote.price),liveCandleMeta(data.quote));
  }
  if (barsChanged) {syncChartDataTable(el('.chart-data', root));refreshExtraWidgets('candle');}
}

function startQuotePolling() {
  if (pollTimer || !isTerminal()) return;
  if(!quoteStream && typeof WebSocket==='function' && typeof createQuoteStream==='function'){
    quoteStream=createQuoteStream({
      selection:()=>{
        if(document.hidden || !pro() || !snapshot?.quoteStream || surface!=='workspace' ||
          terminalMode!=='provider' || !selectedInstrument?.id)return null;
        const id=selectedInstrument.id, watch=!snapshot.terminalLayout?.layout?.hidden?.includes('watchlist');
        const watchIds=watch?watchlist.map(i=>i.id).filter(v=>v!==id && !/\.US:USD$/.test(v)).slice(0,7):[];
        return {id,watch,watchIds,key:sessionVersion+'|'+id+'|'+(watch?watchIds.join(','):'off')};
      },
      issue:(instrumentId,watch)=>post('product-stream-ticket',{instrumentId,watch}),
      onWatch:updateWatchRow,
      onQuote:receiveQuote,
      onState:state=>{
        if(state==='offline')for(const id of [...watchPrices.keys()])updateWatchRow(id,null);
        if(marketData?.quote?.streamed){
          const {bid,ask,bookAsOf,...q}=marketData.quote;
          receiveQuote({...q,freshness:state});
        }else if(!marketData?.quote){
          marketData={...marketData,streamOnly:!marketData?.bars?.length,streamState:state};
          if(marketData.bars?.length)patchQuote(null);
          const heading=el('.p-chart-empty h2',root);
          if(heading)heading.textContent=chartEmptyText(null,selectedInstrument?.symbol)[0];
        }
      },
    });
    // Include snapshots and cached selections even before a socket's first trade.
    const sync=()=>{
      quoteStream.sync();
      if(document.hidden)stopDirectCryptoStream();else syncDirectCryptoStream();
      const q=marketData?.quote;
      if(q?.streamed){
        const next=normalizeStreamQuote(q);
        if(next!==q)receiveQuote(next);
      }
      if(terminalMode!=='provider' || surface!=='workspace')return;
      for(const [id,point] of watchPrices){
        if(id===selectedInstrument?.id)continue;
        if(!watchlist.some(i=>i.id===id)){watchPrices.delete(id);continue;}
        const next=normalizeStreamQuote(point);
        if(next!==point)updateWatchRow(id,next);
      }
    };
    let heart;
    const visibility=()=>{
      clearInterval(heart);
      if(document.hidden)quoteStream.disconnect();
      else{sync();heart=setInterval(sync,500);}
    };
    visibility();
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pagehide',()=>{clearInterval(heart);quoteStream.disconnect()});
    window.addEventListener('pageshow',event=>{if(event.persisted){visibility();startQuotePolling()}});
  }
  const tick = async () => {
    pollTimer = null;
    if (!document.hidden && !dialog?.open && pro() && terminalMode === 'provider' && selectedInstrument &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
      const instrumentId=selectedInstrument.id, requestedResolution=resolution, version=sessionVersion, sequence=marketSequence;
      const current=()=>selectedInstrument?.id===instrumentId && terminalMode==='provider' &&
        resolution===requestedResolution && sessionVersion===version && sequence===marketSequence;
      try {
        const data = marketPending ? null : await readMarket(instrumentId, requestedResolution);
        if ((data?.quote || data?.bars?.length || data?.streamOnly) && current()) applyPolledMarket(data);
        if(current())pollFailures = 0;
      } catch {
        if(current()){
          pollFailures++;
          if(marketData?.history && !marketData.history.stale){
            marketData={...marketData,history:{...marketData.history,stale:true}};
            if(surface==='workspace' && !dialog?.open)patchQuote(marketData.quote);
          }
          if (pollFailures === 1 && !marketData?.quote?.streamed) notify(L('Data refresh failed. The chart retains its timestamped last-known values.',
            'Dataoppdateringen mislyktes. Grafen beholder tidsstemplede sist kjente verdier.'));
        }
      }
    }
    pollTimer = setTimeout(tick, Math.min(120000, (quoteStream?.active ? 60000 : 30000) * 2 ** Math.min(pollFailures, 2)));
  };
  pollTimer = setTimeout(tick, 30000);
  window.addEventListener('pagehide', () => { clearTimeout(pollTimer); pollTimer = null; }, { once: true });
  // Quote-only fast refresh: a ~600 byte request without candles, only while the market is open
  // and no WebSocket relay is delivering ticks. Full candle refresh stays on the slower timer above.
  let fastTimer = null, fastFailures = 0, fastGen = 0, fastCount = 0, lastWatchBatch = 0, lastCryptoBatch = 0;
  const fastTick = async () => {
    const gen = fastGen, t0 = Date.now();
    let wait = tickRateMs;
    try {
      if (!document.hidden && !dialog?.open && pro() && surface === 'workspace' && terminalMode === 'provider' &&
          !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        const version = sessionVersion;
        let backedOff = false;
        const marketUnavailable = dataState(snapshot?.readiness?.market, pro()) === 'unavailable';
        syncDirectCryptoStream();
        if (terminalView === 'crypto' || (terminalView === 'overview' && overviewAssetKind === 'crypto')) {
          const pair = cryptoSelectedPair, seq = cryptoSequence;
          if (!directCryptoWsLive && !marketUnavailable) {
            const q = await api('product-crypto', { params: { operation: 'quote', pair } });
            if ((terminalView === 'crypto' || (terminalView === 'overview' && overviewAssetKind === 'crypto')) && cryptoSelectedPair === pair && sessionVersion === version && seq === cryptoSequence && q?.price) {
              if (cryptoChartData?.pair === pair) cryptoChartData = { ...cryptoChartData, quote: q };
              const idx = cryptoQuotes.findIndex(item => item.pair === pair);
              if (idx >= 0) cryptoQuotes[idx] = q; else cryptoQuotes.push(q);
              patchCryptoLive(q);
              patchCryptoRows();
            }
          } else if (chart?.liveCandle && !chart.offset) {
            chart.draw();
          }
          if (!marketUnavailable && chart?.hasPendingLive?.()) void loadCryptoChart(pair, cryptoResolution);
          fastFailures = 0;
          fastCount++;
          const batchEvery = marketUnavailable ? 60000 : (directCryptoWsLive ? 45000 : 8000);
          if (Date.now() - lastCryptoBatch >= batchEvery) {
            lastCryptoBatch = Date.now();
            if (!marketUnavailable) await loadCryptoQuotes(version);
          }
          if (!marketUnavailable && !quoteStream?.active && watchlist.length && Date.now() - lastWatchBatch >= 20000) {
            lastWatchBatch = Date.now();
            void refreshWatchlistBatch(version);
          }
        } else if (marketUnavailable && !quoteStream?.active) {
          // Offline circuit-breaker: avoid 503/400 console storms when market readiness is unavailable.
          backedOff = true;
          fastFailures++;
          wait = Math.min(120000, 30000 * 2 ** Math.min(fastFailures, 2));
        } else {
          if (!quoteStream?.active && selectedInstrument && marketData?.quote?.marketOpen === true && !marketPending) {
            const instrumentId = selectedInstrument.id, sequence = marketSequence;
            const data = await api('product-quotes', { params: { instrumentId } });
            if (selectedInstrument?.id === instrumentId && sessionVersion === version && sequence === marketSequence &&
                terminalMode === 'provider' && data?.quote?.instrumentId === instrumentId &&
                Number.isFinite(Number(data.quote.price)) && Date.parse(data.quote.asOf) >= Date.parse(marketData?.quote?.asOf || 0)) {
              marketData = { ...marketData, quote: data.quote };
              watchPrices.set(instrumentId, withChange(data.quote, watchPrices.get(instrumentId)));
              patchQuote(data.quote);
              if (chart?.market?.symbol === selectedInstrument.symbol) chart.updateStreamPrice?.(Number(data.quote.price),liveCandleMeta(data.quote));
              if (chart?.hasPendingLive?.()) {
                readMarket(instrumentId, resolution).then(next => {
                  if (selectedInstrument?.id === instrumentId && terminalMode === 'provider' && sequence === marketSequence && next?.bars?.length) applyPolledMarket(next);
                }).catch(() => {});
              }
            }
            fastFailures = 0;
          } else if (chart?.liveCandle && !chart.offset && marketData?.quote?.marketOpen === true) {
            chart.draw();
          }
          fastCount++;
          const missingWatch = watchlist.some(item => !watchPrice(item.id) && item.id !== selectedInstrument?.id);
          const watchInterval = marketData?.quote?.marketOpen === true ? 4000 : (missingWatch ? 4000 : 30000);
          if (!quoteStream?.active && watchlist.length && Date.now() - lastWatchBatch >= watchInterval) {
            lastWatchBatch = Date.now();
            await refreshWatchlistBatch(version);
            fastFailures = 0;
          }
          const cryptoBatchEvery = directCryptoWsLive ? 45000 : 10000;
          if (Date.now() - lastCryptoBatch >= cryptoBatchEvery) {
            lastCryptoBatch = Date.now();
            await loadCryptoQuotes(version);
            fastFailures = 0;
          }
        }
        if (cryptoBotRunning() && Date.now() - lastCryptoBotSync >= 65000) {
          void loadCryptoBot(version);
        }
        if (!backedOff) wait = Math.max(120, tickRateMs - (Date.now() - t0));
      }
    } catch {
      fastFailures++;
      wait = Math.min(30000, Math.max(tickRateMs, 2000) * 2 ** Math.min(fastFailures, 4));
    }
    if (gen !== fastGen) return;
    fastTimer = setTimeout(fastTick, wait);
  };
  rescheduleFastTick = () => { fastGen++; clearTimeout(fastTimer); fastTimer = setTimeout(fastTick, 0); };
  fastTimer = setTimeout(fastTick, 1000);
  window.addEventListener('pagehide', () => { clearTimeout(fastTimer); fastTimer = null; stopDirectCryptoStream(); }, { once: true });
}
async function refreshWorkspace(){if(!user()){renderWorkspace();return;}await refreshSnapshot();if(isTerminal())await loadTerminalData();else{await loadPortfolio();await loadContext();await loadWatchlist();}renderWorkspace();}
function bindProductSwitcher() {
  const closeOutside = event => {
    const menu = root.querySelector('.pt-system[open]');
    if (menu && !menu.contains(event.target)) menu.open = false;
  };
  document.addEventListener('pointerdown', closeOutside);
  document.addEventListener('focusin', closeOutside);
  root.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const menu = event.target.closest('.pt-system[open]');
    if (!menu) return;
    event.stopPropagation();
    menu.open = false;
    menu.querySelector('summary').focus();
  });
}

async function openCommandPalette(){
  const {filterAndRankPalette}=await import('/terminal/command-palette.mjs?v=1');
  const sample=terminalMode==='sample',titles=terminalTitles();
  const stockList=sample?(sampleState?.catalog||[]).map(i=>({...i,id:i.symbol,venue:'SAMPLE'})):watchlist;
  const baseItems=[];
  for(const item of stockList){
    const q=sample?sampleState?.markets?.[item.symbol]?.quote:(item.id===selectedInstrument?.id?(marketData?.quote||watchPrice(item.id)):watchPrice(item.id));
    const px=sample&&q?decimal(String(q.priceMinor/100)):(q?.price!=null?decimal(q.price):'');
    const chg=q?.changePercent;
    baseItems.push({id:'st:'+item.id,group:'market',defaultRank:10,symbol:item.symbol,title:item.symbol,subtitle:shortCompanyName(item.name,item.symbol),keywords:`stock equity ${item.venue||''}`,meta:px,chg,icon:terminalInstrumentGlyph(item.symbol),run:async()=>{overviewAssetKind='stock';closeDialog();await selectMarket({...item,id:item.id||item.symbol});}});
  }
  if(!sample){
    for(const item of CRYPTO_CATALOG){
      const q=cryptoQuoteFor(item.pair);
      baseItems.push({id:'cr:'+item.pair,group:'crypto',defaultRank:20,symbol:item.symbol,title:item.pair,subtitle:item.name,keywords:`crypto coin ${item.symbol}`,meta:q?'$'+cryptoPriceText(q.price):'',chg:q?.change24hPct,icon:terminalCryptoGlyph(item.symbol),run:()=>{closeDialog();if(terminalView==='overview'){overviewAssetKind='crypto';cryptoSelectedPair=item.pair;if(!refreshProviderOverview())renderTerminal();if(pro())void loadCryptoChart(item.pair,cryptoResolution);}else{cryptoSelectedPair=item.pair;terminalView='crypto';swapTerminalView();if(pro())void loadCryptoWorkspace();}}});
    }
  }
  const actions=[
    ...(engineAccess()?[
      {id:'act:ai',group:'action',defaultRank:15,symbol:'AI',title:L('AI Adviser · 4,096 paths','KI-rådgiver · 4 096 forløp'),subtitle:L('Monte Carlo + Theta Stop-Hunt audit','Monte Carlo + Theta-revisjon'),keywords:'advisor backtest theta Shift+A',meta:'Shift+A',run:()=>{closeDialog();void openEngineTool('stock-check');}},
      {id:'act:intraday',group:'action',defaultRank:18,symbol:'DAY',title:L('Day-Trade AI Adviser','Intradag KI-rådgiver'),subtitle:L('30m / 60m / Close tactical check','30m / 60m / Slutt taktisk sjekk'),keywords:'day trade scalp intraday',meta:'AI 4K',run:()=>{closeDialog();void openEngineTool('intraday-check');}},
      {id:'act:bot',group:'action',defaultRank:22,symbol:'BOT',title:cryptoBotRunning()?L('Manage 24/7 Auto Bot','Administrer 24/7 Auto-bot'):L('Activate 24/7 Auto Bot','Aktiver 24/7 Auto-bot'),subtitle:L('Autonomous 6-strategy crypto studio','Autonomt kryptostudio'),keywords:'bot auto crypto strategy',meta:'G B',run:()=>{closeDialog();terminalView='bots';swapTerminalView();if(pro())void loadCryptoBot();}},
    ]:[]),
    ...(!sample?[
      {id:'act:alert',group:'action',defaultRank:16,symbol:'ALR',title:L('New Price Alert','Nytt prisvarsel'),subtitle:L('Above / below & θ ±1σ targets','Over / under & θ ±1σ nivåer'),keywords:'alert price bell alarm',meta:'A',run:()=>{closeDialog();void openPriceAlertsDialog();}},
      {id:'act:instant',group:'action',defaultRank:24,symbol:'⚡',title:instantTradeOpen?L('Close Instant Trade Dock','Lukk hurtighandel'):L('Open Instant Trade Dock','Åpne hurtighandel'),subtitle:L('1-click paper crypto & broker prefill','1-klikks krypto og meglerbillett'),keywords:'instant quick buy sell',meta:'I',run:()=>{closeDialog();instantTradeOpen=!instantTradeOpen;saveTerminalPrefs();refreshInstantTradeDock();}},
      {id:'act:csv',group:'action',defaultRank:35,symbol:'CSV',title:L('Export Fills CSV','Eksporter utførelser (CSV)'),subtitle:L('Download bot, paper spot & broker intents','Last ned bot-, spot- og meglerhandler'),keywords:'export download csv fills',meta:'CSV',run:()=>{closeDialog();exportFillsCsv();}},
    ]:[]),
    {id:'act:keys',group:'action',defaultRank:40,symbol:'?',title:L('Keyboard Shortcuts','Tastatursnarveier'),subtitle:L('Timeframes, navigation & chart tools','Tidsrammer, navigasjon og grafverktøy'),keywords:'hotkey shortcut keymap help',meta:'?',run:()=>{closeDialog();openShortcutsHelpDialog();}},
  ];
  for(const a of actions)baseItems.push({...a,icon:`<span class="pt-pal-ico">${terminalIcon('bolt')}</span>`});
  const viewHot={overview:'G O',pulse:'G P',crypto:'G C',bots:'G B',trade:'G T',research:'G R'};
  for(const [v,lbl] of Object.entries(titles)){
    baseItems.push({id:'vw:'+v,group:'view',defaultRank:30,symbol:v.toUpperCase(),title:lbl,subtitle:L('Switch workspace view','Bytt visning'),keywords:`view page tab ${v}`,meta:viewHot[v]||'',icon:`<span class="pt-pal-ico">${terminalIcon('arrow-right')}</span>`,run:()=>{closeDialog();if(terminalView!==v){terminalView=v;swapTerminalView();if(v==='crypto'&&!sample&&pro())void loadCryptoWorkspace();if(v==='bots'&&!sample&&pro())void loadCryptoBot();}}});
  }
  for(const [ind,lbl,key] of [['theta','θ Cloud','T'],['vwap','VWAP','V'],['ema9','EMA 9','E'],['ema20','EMA 20','E'],['bb','Bollinger Bands (20, 2σ)','BB'],['vpvr','VPVR + POC','VP'],['rsi','RSI (14)','RSI'],['macd','MACD (12,26,9)','MACD'],['levels','Key Levels (PDH/PDL)','LVL']]){
    baseItems.push({id:'ov:'+ind,group:'overlay',defaultRank:45,symbol:lbl,title:`${L('Toggle','Slå av/på')} ${lbl}`,subtitle:chartIndicators[ind]?L('Currently ON','Aktiv nå'):L('Currently OFF','Av nå'),keywords:`indicator overlay chart ${ind}`,meta:key,icon:`<span class="pt-pal-ico">${terminalIcon('chart-candle')}</span>`,run:()=>{closeDialog();chartIndicators[ind]=!chartIndicators[ind];for(const btn of root?.querySelectorAll?.(`[data-product="chart-indicator"][data-indicator="${ind}"]`)||[]){btn.setAttribute('aria-pressed',String(chartIndicators[ind]));btn.classList.toggle('selected',chartIndicators[ind]);btn.classList.toggle('is-on',chartIndicators[ind]);}if(chart&&chartMarket())chart.update(chartMarket(),{timeframe:(terminalView==='crypto'||(terminalView==='overview'&&overviewAssetKind==='crypto'))?cryptoResolution:resolution,indicators:{...chartIndicators},avgEntryPrice:activeAvgEntryPrice(),levels:activeChartLevels()});notify(`${lbl}: ${chartIndicators[ind]?L('On','På'):L('Off','Av')}`,'info');}});
  }
  baseItems.push(
    {id:'ov:split2x',group:'overlay',defaultRank:46,symbol:'2×',title:L('Toggle 2× Split Chart','Veksle 2× todelt graf'),subtitle:splitChartOpen?L('Currently ON','Aktiv nå'):L('Currently OFF','Av nå'),keywords:'split dual chart compare',meta:'Shift+S',icon:`<span class="pt-pal-ico">${terminalIcon('stack-2')}</span>`,run:()=>{closeDialog();el('[data-product="toggle-split-chart"]',root)?.click();}},
    {id:'ov:magnet',group:'overlay',defaultRank:47,symbol:'MAG',title:L('Toggle OHLC Magnet Snap','Veksle OHLC-magnet'),subtitle:chartMagnetOn?L('Currently ON','Aktiv nå'):L('Currently OFF','Av nå'),keywords:'magnet snap ohlc draw',meta:'M',icon:`<span class="pt-pal-ico">${terminalIcon('chart-candle')}</span>`,run:()=>{closeDialog();chartMagnetOn=!chartMagnetOn;chart?.setMagnet?.(chartMagnetOn);syncDrawToolbarUi();notify(`${L('OHLC Magnet','OHLC-magnet')}: ${chartMagnetOn?L('On','På'):L('Off','Av')}`,'info');}},
    {id:'ov:png',group:'overlay',defaultRank:48,symbol:'PNG',title:L('Export Retina Chart PNG','Eksporter Retina graf-PNG'),subtitle:L('Download clean chart snapshot','Last ned rent grafbilde'),keywords:'export png screenshot download chart',meta:'PNG',icon:`<span class="pt-pal-ico">${terminalIcon('arrow-up-right')}</span>`,run:()=>{closeDialog();el('[data-product="chart-export-png"]',root)?.click();}},
  );
  for(const t of TERMINAL_THEMES){
    baseItems.push({id:'th:'+t.id,group:'theme',defaultRank:55,symbol:t.name,title:`${L('Theme','Tema')}: ${t.name}`,subtitle:L(t.en,t.nb),keywords:`theme palette color ${t.id}`,meta:terminalAppearance.theme===t.id?L('Active','Aktiv'):'',icon:`<span class="pt-pal-ico">${terminalIcon('adjustments-horizontal')}</span>`,run:()=>{closeDialog();terminalAppearance={...terminalAppearance,theme:t.id};saveTerminalPrefs();applyTerminalAppearance();if(chart&&chartMarket())chart.update(chartMarket(),{timeframe:(terminalView==='crypto'||(terminalView==='overview'&&overviewAssetKind==='crypto'))?cryptoResolution:resolution,indicators:{...chartIndicators},avgEntryPrice:activeAvgEntryPrice(),levels:activeChartLevels()});}});
  }
  if(!sample){
    for(const b of unifiedBrokerCatalog().filter(x=>!BROKER_DIRECTORY_HIDDEN.has(x.id))){
      baseItems.push({id:'bk:'+b.id,group:'broker',defaultRank:65,symbol:b.badge,title:b.shortName,subtitle:`${L('Connect broker','Koble megler')} · ${b.region}`,keywords:`broker connect ${b.search}`,meta:b.tag,icon:renderBrokerLogo(b.id,b.badge,'sm',b.logoCat),run:()=>{lastSheetDir='forward';openBrokerSheet(b.id,0);}});
    }
  }
  let activeCat='all',activeIdx=0,remoteItems=[],remoteTimer=null,remoteToken=0,rendered=[];
  const groupNames={market:L('Stocks','Aksjer'),crypto:L('Crypto','Krypto'),action:L('Actions','Handlinger'),view:L('Views','Visninger'),overlay:L('Chart Overlays','Graflag'),broker:L('Brokerages','Meglere'),theme:L('Themes','Temaer')};
  showDialog(L('Command Palette','Kommandopalett'),`<div class="pt-palette">
    <div class="pt-pal-search-wrap">${terminalIcon('search')}<input id="pt-palette-input" type="search" placeholder="${L('Jump to symbol, crypto, broker, theme or action…','Hopp til symbol, krypto, megler, tema eller handling…')}" autocomplete="off"><kbd class="pt-pal-esc">ESC</kbd></div>
    <div class="pt-pal-cats" role="tablist" aria-label="${L('Filter results','Filtrer treff')}">${[['all',L('All','Alle')],['market',L('Stocks','Aksjer')],['crypto',L('Crypto','Krypto')],['action',L('Actions','Handlinger')],['broker',L('Brokers','Meglere')]].map(([id,lbl])=>`<button type="button" role="tab" class="pt-pal-cat${id==='all'?' is-active':''}" data-pal-cat="${id}" aria-selected="${id==='all'}">${lbl}</button>`).join('')}</div>
    <div id="pt-palette-list" class="pt-pal-list" role="listbox"></div>
    <footer class="pt-pal-foot"><span><kbd>↑</kbd><kbd>↓</kbd> ${L('Navigate','Naviger')} · <kbd>↵</kbd> ${L('Select','Velg')}</span><span><kbd>1</kbd>–<kbd>5</kbd> TF · <kbd>?</kbd> ${L('All keys','Alle taster')}</span></footer>
  </div>`);
  const input=el('#pt-palette-input',dialog),listBox=el('#pt-palette-list',dialog);
  const renderList=()=>{
    const q=input.value||'';
    const pool=[...baseItems,...remoteItems].filter(it=>activeCat==='all'||it.group===activeCat);
    rendered=filterAndRankPalette(pool,q,26);
    if(activeIdx>=rendered.length)activeIdx=0;
    if(!rendered.length){listBox.innerHTML=`<p class="pt-pal-empty">${L('No matches found. Press Enter to search global exchanges.','Ingen treff. Trykk Enter for globalt søk.')}</p>`;return;}
    let html='',lastGroup='';
    rendered.forEach((it,idx)=>{
      if(it.group!==lastGroup){lastGroup=it.group;html+=`<div class="pt-pal-group">${esc(groupNames[it.group]||it.group)}</div>`;}
      const chgHtml=it.chg!=null&&Number.isFinite(Number(it.chg))?`<span class="pt-pal-chg number ${it.chg>0?'positive':it.chg<0?'negative':''}">${it.chg>0?'+':''}${terminalPercent(it.chg)}%</span>`:'';
      html+=`<button type="button" role="option" class="pt-pal-row${idx===activeIdx?' is-active':''}" data-pal-idx="${idx}" aria-selected="${idx===activeIdx}">${it.icon||''}<span class="pt-pal-copy"><strong>${esc(it.title)}</strong><small>${esc(it.subtitle||'')}</small></span><span class="pt-pal-right">${it.meta?`<span class="pt-pal-meta number">${esc(it.meta)}</span>`:''}${chgHtml}</span></button>`;
    });
    listBox.innerHTML=html;
  };
  const triggerRemote=q=>{
    clearTimeout(remoteTimer);
    if(sample||!user()||q.trim().length<2){remoteItems=[];renderList();return;}
    const tok=++remoteToken;
    remoteTimer=setTimeout(async()=>{
      try{
        const res=await api('product-catalog',{params:{q:q.trim()}});
        if(tok!==remoteToken||!dialog.open)return;
        const existing=new Set(stockList.map(x=>x.id));
        remoteItems=(res.instruments||[]).filter(i=>!existing.has(i.id)).slice(0,8).map(item=>({
          id:'rm:'+item.id,group:'market',defaultRank:12,symbol:item.symbol,title:item.symbol,subtitle:`${item.name||item.symbol} · ${item.venue||''}`,keywords:`remote ${item.symbol} ${item.name||''}`,meta:item.currency||'USD',icon:terminalInstrumentGlyph(item.symbol),
          run:async()=>{overviewAssetKind='stock';closeDialog();await selectMarket(item);}
        }));
        renderList();
      }catch{}
    },180);
  };
  input.addEventListener('input',()=>{activeIdx=0;renderList();triggerRemote(input.value);});
  input.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();closeDialog();return;}
    if(e.key==='ArrowDown'){e.preventDefault();activeIdx=rendered.length?(activeIdx+1)%rendered.length:0;renderList();el('.pt-pal-row.is-active',listBox)?.scrollIntoView({block:'nearest'});}
    else if(e.key==='ArrowUp'){e.preventDefault();activeIdx=rendered.length?(activeIdx-1+rendered.length)%rendered.length:0;renderList();el('.pt-pal-row.is-active',listBox)?.scrollIntoView({block:'nearest'});}
    else if(e.key==='Enter'){e.preventDefault();const hit=rendered[activeIdx];if(hit)void hit.run();}
  });
  dialog.querySelector('.pt-palette')?.addEventListener('click',e=>{
    const catBtn=e.target.closest('[data-pal-cat]');
    if(catBtn){activeCat=catBtn.dataset.palCat;activeIdx=0;for(const b of dialog.querySelectorAll('[data-pal-cat]')){const on=b===catBtn;b.classList.toggle('is-active',on);b.setAttribute('aria-selected',String(on));}renderList();return;}
    const row=e.target.closest('[data-pal-idx]');
    if(row){const hit=rendered[Number(row.dataset.palIdx)];if(hit)void hit.run();}
  });
  renderList();
  input.focus();
}
async function openPriceAlertsDialog(activeTab='alerts',prefillPrice=null){
  const mod=await import('/terminal/price-alerts.mjs?v=1');
  const isCrypto=terminalView==='crypto'||(terminalView==='overview'&&overviewAssetKind==='crypto');
  const sym=isCrypto?cryptoSelectedPair:(selectedInstrument?.symbol||watchlist[0]?.symbol||'NVDA');
  const q=isCrypto?cryptoQuoteFor(cryptoSelectedPair):(marketData?.quote||watchPrice(selectedInstrument?.id));
  const curPx=Number(q?.price||0);
  const dec=isCrypto?cryptoPriceDecimals(curPx):2;
  const prePx=Number.isFinite(Number(prefillPrice))&&Number(prefillPrice)>0?Number(prefillPrice):null;
  const defCond=prePx&&curPx>0&&prePx<curPx?'below':'above';
  const defTarget=prePx?prePx.toFixed(dec):(curPx>0?(curPx*1.02).toFixed(dec):'');
  const presets=mod.thetaAlertPresets(chart?.thetaCloud||null,curPx,isCrypto?100000000:100);
  const alerts=getPriceAlerts();
  const activeAlerts=alerts.filter(a=>a.active&&!a.triggeredAt),triggeredAlerts=alerts.filter(a=>!a.active||a.triggeredAt);
  const soundOn=mod.alertSoundEnabled();
  const bodyHtml=activeTab==='calendar'
    ?`<div class="pt-alerts-cal">${remindersPanel()}</div>`
    :`<form id="pt-price-alert-form" class="p-form pt-al-form">
        <div class="pt-al-grid">
          <label class="p-field"><span>${L('Symbol','Symbol')}</span><input name="symbol" type="text" value="${esc(sym)}" required></label>
          <label class="p-field"><span>${L('Condition','Betingelse')}</span><select name="condition"><option value="above"${defCond==='above'?' selected':''}>${L('Crosses above','Passerer over')}</option><option value="below"${defCond==='below'?' selected':''}>${L('Drops below','Faller under')}</option></select></label>
          <label class="p-field"><span>${L('Target price (USD)','Målkurs (USD)')}</span><input name="targetPrice" type="number" step="any" min="0.000001" value="${esc(defTarget)}" placeholder="${curPx>0?curPx.toFixed(dec):'150.00'}" required></label>
        </div>
        ${presets.length?`<div class="pt-al-presets"><span>${L('Quick θ presets','Hurtig θ-nivå')}:</span>${presets.map(p=>`<button type="button" class="pt-al-preset" data-al-cond="${p.condition}" data-al-px="${p.price.toFixed(dec)}">${esc(p.label)} · $${p.price.toFixed(dec)}</button>`).join('')}</div>`:''}
        <div class="pt-al-actions">
          <button type="submit" class="primary">${L('Create price alert','Opprett prisvarsel')}</button>
          <label class="pt-al-sound"><input type="checkbox" id="pt-al-sound-toggle" ${soundOn?'checked':''}><span>${L('Chime on trigger','Lydvarsel ved treff')}</span></label>
        </div>
      </form>
      <div class="pt-al-lists">
        <h4>${L('Active alerts','Aktive varsler')} (${activeAlerts.length})</h4>
        ${activeAlerts.length?`<ul class="pt-al-list">${activeAlerts.map(a=>`<li><span class="pt-al-sym"><strong>${esc(a.symbol)}</strong><small>${a.condition==='above'?L('Above','Over'):L('Below','Under')} <b class="number">$${Number(a.targetPrice).toLocaleString('en-US',{maximumFractionDigits:4})}</b></small></span><button type="button" class="pt-al-del" data-al-del="${esc(a.id)}" aria-label="${L('Delete alert','Slett varsel')}">×</button></li>`).join('')}</ul>`:`<p class="p-meta">${L('No active alerts yet. Alerts evaluate live on every quote tick and plot as quiet dashed lines on your chart.','Ingen aktive varsler ennå. Varsler vurderes direkte på hver kursoppdatering og tegnes som stille linjer i grafen.')}</p>`}
        ${triggeredAlerts.length?`<h4>${L('Triggered','Utløst')} (${triggeredAlerts.length})</h4><ul class="pt-al-list is-triggered">${triggeredAlerts.slice(0,6).map(a=>`<li><span class="pt-al-sym"><strong>${esc(a.symbol)}</strong><small>${a.condition==='above'?L('Crossed','Passerte'):L('Dropped','Falt')} $${Number(a.targetPrice).toLocaleString('en-US',{maximumFractionDigits:4})}</small></span><button type="button" class="pt-al-del" data-al-del="${esc(a.id)}" aria-label="${L('Remove','Fjern')}">×</button></li>`).join('')}</ul>`:''}
      </div>`;
  showDialog(L('Price Alerts & Reminders','Prisvarsler og påminnelser'),`<div class="pt-alerts-modal">
    <div class="pt-options-tabs" role="tablist">
      <button type="button" role="tab" class="pt-options-tab${activeTab==='alerts'?' is-active':''}" data-al-tab="alerts" aria-selected="${activeTab==='alerts'}">${L('Price Alerts','Prisvarsler')} (${activeAlerts.length})</button>
      <button type="button" role="tab" class="pt-options-tab${activeTab==='calendar'?' is-active':''}" data-al-tab="calendar" aria-selected="${activeTab==='calendar'}">${L('Calendar Reminders','Kalenderpåminnelser')}</button>
    </div>
    <div class="pt-alerts-body">${bodyHtml}</div>
  </div>`);
  const wrap=el('.pt-alerts-modal',dialog);
  wrap?.addEventListener('click',e=>{
    const tabBtn=e.target.closest('[data-al-tab]');
    if(tabBtn){void openPriceAlertsDialog(tabBtn.dataset.alTab);return;}
    const pre=e.target.closest('[data-al-px]');
    if(pre){
      const form=el('#pt-price-alert-form',dialog);
      if(form){form.elements.condition.value=pre.dataset.alCond;form.elements.targetPrice.value=pre.dataset.alPx;form.elements.targetPrice.focus();}
      return;
    }
    const del=e.target.closest('[data-al-del]');
    if(del){
      saveLocalPriceAlerts(getPriceAlerts().filter(a=>a.id!==del.dataset.alDel));
      refreshAlertBadge();
      if(chart&&chartMarket())chart.update(chartMarket(),{timeframe:isCrypto?cryptoResolution:resolution,indicators:{...chartIndicators},avgEntryPrice:activeAvgEntryPrice(),levels:activeChartLevels()});
      void openPriceAlertsDialog('alerts');
    }
  });
  el('#pt-al-sound-toggle',dialog)?.addEventListener('change',e=>{mod.setAlertSoundEnabled(e.target.checked);if(e.target.checked)mod.playAlertChime();});
  if(activeTab==='alerts'){
    bindForm('#pt-price-alert-form',async data=>{
      const created=mod.createPriceAlert({symbol:data.symbol,assetKind:/-USD$/i.test(data.symbol)?'crypto':'stock',condition:data.condition,targetPrice:Number(data.targetPrice)});
      if(!created)throw{code:'INVALID_ALERT',message:L('Enter a valid symbol and positive target price.','Oppgi et gyldig symbol og positiv målkurs.')};
      saveLocalPriceAlerts([created,...getPriceAlerts()]);
      refreshAlertBadge();
      if(chart&&chartMarket())chart.update(chartMarket(),{timeframe:isCrypto?cryptoResolution:resolution,indicators:{...chartIndicators},avgEntryPrice:activeAvgEntryPrice(),levels:activeChartLevels()});
      notify(`${L('Alert set','Varsel lagret')}: ${created.symbol} ${created.condition==='above'?'≥':'≤'} $${created.targetPrice}`,'success');
      await openPriceAlertsDialog('alerts');
    },{scope:dialog});
  }
}
function openShortcutsHelpDialog(){
  const k=(...parts)=>parts.map(p=>p.startsWith('~')?`<span class="pt-key-sep">${esc(p.slice(1))}</span>`:`<kbd>${esc(p)}</kbd>`).join('');
  const rows=[
    [L('Command Palette (Stocks, Crypto, Brokers, Actions)','Kommandopalett (Aksjer, Krypto, Meglere, Handlinger)'),k('⌘K','~/','/')],
    [L('Switch chart timeframe (1m · 5m · 15m · 1h · D)','Bytt tidsramme (1m · 5m · 15m · 1t · D)'),k('1','~–','5')],
    [L('Next / previous Watchlist or Crypto symbol','Neste / forrige instrument i listen'),k('J','~/','K')],
    [L('Jump to Overview · Pulse · Crypto · Bots · Trade · Research','Hopp til Oversikt · Puls · Krypto · Boter · Handel · Analyse'),k('G','~→','O','P','C','B','T','R')],
    [L('Switch Execution Preset (P1 · P2 · P3)','Bytt handelsprofil (P1 · P2 · P3)'),k('Alt','~+','1','~–','3')],
    [L('Drop H-Line / Alert at crosshair · Trend · Fib','Sett linje / varsel ved trådkors · Trend · Fib'),k('Alt','~+','H','A','T','F')],
    [L('Toggle OHLC Magnet · Drawing Rail · 2× Split','Veksle OHLC-magnet · Tegnelinje · 2× todeling'),k('M','[','Shift','~+','S')],
    [L('Toggle θ Cloud · VWAP · EMA 9/20 overlays','Slå av/på θ Cloud · VWAP · EMA 9/20'),k('T','V','E')],
    [L('Open Price Alerts · Run AI Adviser 4K','Åpne prisvarsler · Kjør KI-rådgiver 4K'),k('A','~/','Shift','~+','A')],
    [L('Instant Trade Dock · Expand chart · Focus mode','Hurtighandel-dokk · Utvid graf · Fokusmodus'),k('I','F','Z')],
    [L('Measure price Δ, % change, bars & duration','Mål kursendring, %, stolper og tid i grafen'),k('Shift','~+','Drag')],
    [L('Reset chart zoom & snap back to live edge','Tilbakestill zoom og hopp til nåtid'),k('Double-Click')],
  ];
  showDialog(L('Keyboard Shortcuts','Tastatursnarveier'),`<div class="pt-keys-modal"><dl class="pt-keys-list">${rows.map(([desc,keysHtml])=>`<div><dd>${esc(desc)}</dd><dt>${keysHtml}</dt></div>`).join('')}</dl></div>`);
}
function exportFillsCsv(){
  const rows=[['book','timestamp','symbol','side','quantity','price_usd','notional_usd','realized_pnl_usd','reason']];
  for(const f of (cryptoBotState?.fills||[]))rows.push(['auto_crypto_bot',f.barTime||'',f.pair||'',f.side||'',f.quantity??'',f.price??'',f.notionalUsd??'',f.realizedPnlUsd??'',f.reason||'']);
  for(const f of (cryptoSpotWallet?.fills||[]))rows.push(['paper_crypto_spot',f.at||f.time||'',f.pair||f.symbol||'',f.side||'',f.quantity??'',f.price??'',f.notionalUsd??'',f.realizedPnlUsd??'','paper_spot']);
  for(const o of (orderIntents||[]))rows.push(['broker_intent',o.createdAt||'',o.symbol||'',o.side||'',o.quantity??'',o.limitPrice||o.stopPrice||'',o.notional??'','',o.status||'']);
  if(rows.length<=1){notify(L('No fills recorded yet to export.','Ingen utførelser registrert for eksport ennå.'),'warn');return;}
  const csv=rows.map(r=>r.map(v=>`"${String(v??'').replace(/"/g,'""')}"`).join(',')).join('\n');
  const blob=new Blob([csv],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=`nortivo-fills-${new Date().toISOString().slice(0,10)}.csv`;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  notify(`${L('Exported','Eksporterte')} ${rows.length-1} ${L('fills to CSV.','utførelser til CSV.')}`,'success');
}
function stepWatchlist(delta){
  const isCrypto=terminalView==='crypto'||(terminalView==='overview'&&watchlistTab==='crypto');
  if(isCrypto&&terminalMode!=='sample'){
    const list=CRYPTO_CATALOG.map(c=>c.pair);
    const idx=Math.max(0,list.indexOf(cryptoSelectedPair));
    const next=list[(idx+delta+list.length)%list.length];
    if(terminalView==='overview'){
      overviewAssetKind='crypto';cryptoSelectedPair=next;
      if(!refreshProviderOverview())renderTerminal();
      if(pro())void loadCryptoChart(next,cryptoResolution);
    }else{
      cryptoSelectedPair=next;if(!refreshCryptoDesk())swapTerminalView();
      if(pro())void loadCryptoChart(next,cryptoResolution);
    }
    return;
  }
  const list=terminalMode==='sample'?(sampleState?.catalog||[]).map(i=>({...i,id:i.symbol})):watchlist;
  if(!list.length)return;
  const idx=list.findIndex(i=>(terminalMode==='sample'?i.symbol===selectedInstrument?.symbol:i.id===selectedInstrument?.id));
  const next=list[((idx<0?0:idx)+delta+list.length)%list.length];
  overviewAssetKind='stock';
  if(next)void selectMarket(next);
}

function bindEvents(){
  if(isTerminal()&&typeof bindWidgetMovement==='function')bindTerminalWidgets();
  bindProductSwitcher();startQuotePolling();startReminderChecks();if(isTerminal()){
    const handlePrefetch=event=>{const hit=event.target?.closest?.('[data-product="market-select"],[data-product="crypto-select"],[data-product="overview-crypto-select"]');if(!hit||terminalMode!=='provider'||!pro())return;if(hit.dataset.product==='market-select'&&hit.dataset.instrument&&hit.dataset.instrument!==selectedInstrument?.id){void prefetchStockChart(hit.dataset.instrument,resolution);}else if((hit.dataset.product==='crypto-select'||hit.dataset.product==='overview-crypto-select')&&hit.dataset.pair&&hit.dataset.pair!==cryptoSelectedPair){void prefetchCryptoChart(hit.dataset.pair,cryptoResolution);}};
    root.addEventListener('pointerenter',handlePrefetch,true);
    root.addEventListener('focusin',handlePrefetch,true);
    root.addEventListener('toggle',event=>{if(event.target.matches('.chart-data'))syncChartDataTable(event.target);},true);
    root.addEventListener('change',event=>{const field=event.target.closest('[data-bot-field]');if(field){if(field.dataset.botField==='pair'){cryptoBotForm={...cryptoBotForm,pair:field.value||'AUTO'};cryptoBotBacktest=null;refreshCryptoBotSurfaces();}}});
    root.addEventListener('input',event=>{
      if(event.target?.matches?.('[data-crypto-filter]')){
        const q=(event.target.value||'').trim().toLowerCase();
        for(const row of root.querySelectorAll('.pt-crypto-list tbody tr[data-filter-text]'))row.hidden=Boolean(q&&!row.dataset.filterText.includes(q));
        return;
      }
      const rc=event.target.closest('[data-rc-id]');if(rc){const w=customWidgets.find(x=>x.id===rc.dataset.rcId);if(w){w[rc.dataset.rcField]=rc.value;saveCustomWidgets();const out=el(`[data-rc-out="${w.id}"]`,root);if(out){const s=calcRiskStats(w);out.innerHTML=`<div><small>${L('Size to buy','Antall å kjøpe')}</small><strong class="number">${s.valid?decimal(s.units<10?s.units.toFixed(4):s.units.toFixed(2)):'—'}</strong></div><div><small>${L('Position ($)','Posisjon ($)')}</small><strong class="number">${s.valid?money(s.notional.toFixed(0),'USD'):'—'}</strong></div><div><small>${L('Max risk','Maks tap')}</small><strong class="number negative">${s.valid?money(s.riskUsd.toFixed(0),'USD'):'—'}</strong></div><div><small>2R / 3R</small><strong class="number positive">${s.valid?`$${decimal(s.t2.toFixed(2))} / $${decimal(s.t3.toFixed(2))}`:'—'}</strong></div>`;}}return;}
      const rsf=event.target.closest('[data-rs-field]');if(rsf){riskSizerDraft={...riskSizerDraft,[rsf.dataset.rsField]:rsf.value};const dock=el('.pt-trade-ticket-dock',root);if(dock){const en=Number(el('[data-rs-field="entry"]',dock)?.value||0),sl=Number(el('[data-rs-field="sl"]',dock)?.value||0),tp=Number(el('[data-rs-field="tp"]',dock)?.value||0);if(riskSizerDraft.previewOn)chart?.setPreviewBracket?.({entry:en,sl,tp});const conn=currentConnection(),sym=selectedInstrument?.symbol||'NVDA',ccy=conn?.balances?.currency||selectedInstrument?.currency||'USD',eq=Number(conn?.balances?.equity||conn?.balances?.buyingPower||cryptoSpotWallet?.cashUsd||100000);const plan=computePositionRiskPlan({equity:eq,riskPct:riskSizerDraft.riskPct,entry:en,stopLoss:sl,takeProfit:tp,side:riskSizerDraft.side});const out=el('.pt-rs-out',dock);if(out&&plan.valid){out.innerHTML=`<div><span>${L('Exact size','Eksakt antall')}</span><strong>${plan.units>=10?Math.floor(plan.units):plan.units.toFixed(2)} ${esc(sym)}</strong></div><div><span>${L('Notional','Verdi')}</span><strong>${money(plan.notionalUsd.toFixed(0),ccy)}</strong></div><div><span>${L('Risk / Reward','Risiko / Mål')}</span><strong class="positive">1 : ${plan.rr.toFixed(2)}R</strong></div><div><span>${L('Max loss','Maks tap')}</span><strong class="negative">-${money(plan.dollarRisk.toFixed(0),ccy)}</strong></div><div><span>${L('Target profit','Målgevinst')}</span><strong class="positive">+${money(plan.dollarReward.toFixed(0),ccy)}</strong></div><div><span>${L('Breakeven WR','Nullpunkt')}</span><strong>${plan.breakevenWinPct.toFixed(1)}%</strong></div>`;}}return;}
      const noteEl=event.target.closest('[data-cw-note]');if(noteEl){const w=customWidgets.find(x=>x.id===noteEl.dataset.cwNote);if(w){w.note=noteEl.value;saveCustomWidgets();}return;}
      const rf=event.target.closest('[data-rail-field]');if(rf){if(rf.dataset.railField==='amount')overviewTradeAmount=rf.value;else if(rf.dataset.railField==='limit')overviewLimitPrice=rf.value;const rail=el('.pt-watchlist',root);if(rail&&overviewRailTab==='trade'){const amt=Math.max(0,Number(overviewTradeAmount)||0),btn=el('.pt-rt-submit',rail);if(btn&&overviewAssetKind==='crypto'&&terminalMode!=='sample'){const sym=cryptoMeta(cryptoSelectedPair).symbol;btn.textContent=`${overviewTradeSide==='sell'?L('Sell','Selg'):L('Buy','Kjøp')} $${Math.round(amt).toLocaleString('en-US')} ${sym}`;}}return;}
    });
  }
  document.addEventListener('keydown',event=>{
    if(!isTerminal()||surface!=='workspace')return;
    const mod=event.metaKey||event.ctrlKey;
    if(mod&&event.key.toLowerCase()==='k'){event.preventDefault();if(dialog?.open)closeDialog();void openCommandPalette();return;}
    if(dialog?.open||['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName))return;
    if(event.altKey&&!mod){
      if(event.key==='ArrowDown'){event.preventDefault();stepWatchlist(1);}
      else if(event.key==='ArrowUp'){event.preventDefault();stepWatchlist(-1);}
      else if(['1','2','3'].includes(event.key)){
        const pid=`P${event.key}`;
        if(Object.hasOwn(TERMINAL_PRESETS,pid)){event.preventDefault();activePreset=pid;saveTerminalPrefs();syncOptionsVisualSelection();refreshCryptoTradeOnly();refreshInstantTradeDock();refreshWatchlistPanel();const pNode=el('.pt-pulse-board',root);if(pNode)pNode.replaceWith(parseHtmlNode(marketPulsePanel(pNode.classList.contains('is-standalone'))));notify(`${L('Execution preset','Handelsprofil')}: ${pid}`,'info');}
      }else if(event.key.toLowerCase()==='h'){
        const hp=chart?.getHoverPrice?.();
        if(hp){event.preventDefault();chart.addHorizontalLevel(hp);notify(`${L('Level placed','Nivå plassert')}: ${hp.toFixed(chart.priceDecimals||2)}`,'info');}
        else{event.preventDefault();el('[data-product="chart-draw-tool"][data-tool="hline"]',root)?.click();}
      }else if(event.key.toLowerCase()==='a'&&terminalMode!=='sample'){
        event.preventDefault();void openPriceAlertsDialog('alerts',chart?.getHoverPrice?.()||null);
      }else if(event.key.toLowerCase()==='t'){
        event.preventDefault();el('[data-product="chart-draw-tool"][data-tool="trend"]',root)?.click();
      }else if(event.key.toLowerCase()==='f'){
        event.preventDefault();el('[data-product="chart-draw-tool"][data-tool="fib"]',root)?.click();
      }
      return;
    }
    if(mod||event.altKey)return;
    const key=event.key;
    if(pendingGoChord){
      pendingGoChord=false;clearTimeout(pendingGoTimer);
      const map={o:'overview',p:'pulse',c:'crypto',b:'bots',t:'trade',r:'research'};
      const nextView=map[key.toLowerCase()];
      if(nextView){event.preventDefault();if(terminalView!==nextView){terminalView=nextView;terminalChartExpanded=false;swapTerminalView();if(nextView==='crypto'&&terminalMode==='provider'&&pro())void loadCryptoWorkspace();if(nextView==='bots'&&terminalMode==='provider'&&pro())void loadCryptoBot();}return;}
    }
    if(key==='/'){event.preventDefault();void openCommandPalette();return;}
    if(key==='?'){event.preventDefault();openShortcutsHelpDialog();return;}
    if(key==='['){event.preventDefault();chartDrawRailOpen=!chartDrawRailOpen;syncDrawToolbarUi();requestAnimationFrame(()=>chart?.requestDraw?.());return;}
    if(key==='g'&&!event.shiftKey){pendingGoChord=true;clearTimeout(pendingGoTimer);pendingGoTimer=setTimeout(()=>pendingGoChord=false,900);return;}
    if(['1','2','3','4','5'].includes(key)&&!event.shiftKey){
      const tfs=['1m','5m','15m','1h','1d'],tf=tfs[Number(key)-1];
      event.preventDefault();
      const isCrypto=terminalView==='crypto'||(terminalView==='overview'&&overviewAssetKind==='crypto');
      if(isCrypto&&terminalMode!=='sample'){if(cryptoResolution!==tf){cryptoResolution=tf;if(!refreshCryptoDesk()&&!refreshProviderOverview())swapTerminalView();if(pro())void loadCryptoChart(cryptoSelectedPair,tf);}}
      else{if(resolution!==tf){resolution=tf;if(terminalMode==='sample'){if(!refreshSampleChart())renderTerminal();}else if(selectedInstrument)void selectMarket(selectedInstrument);}}
      return;
    }
    const low=key.toLowerCase();
    if(low==='j'&&!event.shiftKey){event.preventDefault();stepWatchlist(1);}
    else if(low==='k'&&!event.shiftKey){event.preventDefault();stepWatchlist(-1);}
    else if(low==='m'&&!event.shiftKey){event.preventDefault();chartMagnetOn=!chartMagnetOn;chart?.setMagnet?.(chartMagnetOn);syncDrawToolbarUi();notify(`${L('OHLC Magnet','OHLC-magnet')}: ${chartMagnetOn?L('On','På'):L('Off','Av')}`,'info');}
    else if(key==='S'&&event.shiftKey&&isAdvancedMode()){event.preventDefault();el('[data-product="toggle-split-chart"]',root)?.click();}
    else if(low==='t'&&!event.shiftKey){event.preventDefault();el('[data-product="chart-indicator"][data-indicator="theta"]',root)?.click();}
    else if(low==='v'&&!event.shiftKey){event.preventDefault();el('[data-product="chart-indicator"][data-indicator="vwap"]',root)?.click();}
    else if(low==='e'&&!event.shiftKey){event.preventDefault();el('[data-product="chart-indicator"][data-indicator="ema9"]',root)?.click();}
    else if(low==='i'&&!event.shiftKey&&terminalMode!=='sample'){event.preventDefault();instantTradeOpen=!instantTradeOpen;saveTerminalPrefs();refreshInstantTradeDock();}
    else if(key==='A'&&event.shiftKey&&engineAccess()){event.preventDefault();void openEngineTool('stock-check');}
    else if(low==='a'&&!event.shiftKey&&terminalMode!=='sample'){event.preventDefault();void openPriceAlertsDialog();}
    else if(low==='f'&&!event.shiftKey){event.preventDefault();el('[data-product="terminal-expand-chart"]',root)?.click();}
    else if(low==='z'&&!event.shiftKey&&terminalView==='overview'){event.preventDefault();el('[data-product="toggle-dock-collapse"]',root)?.click();}
    else if(key==='Escape'&&terminalChartExpanded){terminalChartExpanded=false;el('#chart-panel',root)?.classList.remove('chart-expanded');document.body.classList.remove('chart-open');requestAnimationFrame(()=>chart?.requestDraw?.());}
    else if(key==='Escape'&&instantTradeOpen){instantTradeOpen=false;saveTerminalPrefs();refreshInstantTradeDock();}
  });
  document.addEventListener('click',event=>{
    if(event.target?.id==='product-toast'){event.target.textContent='';delete event.target.dataset.tone;clearTimeout(toastTimer);return;}
    if(!event.target.closest('.pt-nav-more')){for(const d of root?.querySelectorAll?.('.pt-nav-more[open]')||[])d.removeAttribute('open');}
    if(!event.target.closest('.pt-ind-menu')){for(const d of root?.querySelectorAll?.('.pt-ind-menu[open]')||[])d.removeAttribute('open');}
  });
  document.addEventListener('click',async event=>{const target=event.target.closest('[data-product]');if(!target||target.disabled)return;const moreDetails=target.closest('.pt-nav-more');if(moreDetails)moreDetails.removeAttribute('open');const action=target.dataset.product;if(action==='language'){event.preventDefault();await changeLanguage();if(publicAccountEntry())root.querySelector('.p-header-actions .p-language')?.focus({preventScroll:true});return;}if(action==='show-password'){const input=target.parentElement?.querySelector?.('input')||target.previousElementSibling,show=input.type==='password';input.type=show?'text':'password';target.textContent=show?L('Hide','Skjul'):L('Show','Vis');target.setAttribute('aria-pressed',String(show));return;}const concurrent=['terminal-entry','terminal-view','open-crypto-bot','bot-studio-tab','broker-filter','broker-select','broker-sheet-method','broker-sheet-mode','broker-us-toggle','broker-sheet-csv-pick','broker-search-clear','broker-bridge-tab','broker-bridge-copy','broker-gen-secret','broker-copy-secret','broker-gen-ed25519','broker-copy-pub','broker-cdp-file-pick','broker-sheet-test','broker-success-holdings','broker-success-trade','holding-open-crypto','overview-crypto-select','switch-live-crypto','toggle-dock-collapse','watch-sort','cycle-tick-rate','price-alerts','shortcuts-help','export-fills-csv','crypto-bracket-risk','crypto-bracket-theta','crypto-bot-select-preset','crypto-bot-interval','crypto-bot-slots','crypto-bot-capital','crypto-bot-risk','crypto-bot-dd','crypto-bot-use-winner','watchlist-tab','holdings-filter','holdings-pnl-mode','holdings-privacy','terminal-search','terminal-appearance','options-tab','open-options-widgets','overview-dock','set-experience','set-theme','set-accent','set-font','set-density','set-nav','set-surface','set-rail-size','set-chart-h','toggle-arrange-mode','widget-cycle-span','widget-move-step','open-custom-widget-builder','cwb-pick-type','custom-widget-move','custom-widget-resize','custom-widget-edit','custom-widget-remove','custom-note-toggle','open-onboarding','onboarding-pick','onboarding-apply','onboarding-skip','reset-appearance','toggle-widget-vis','terminal-preset','toggle-instant-trade','chart-indicator','chart-draw-tool','chart-draw-clear','chart-export-png','toggle-split-chart','split-symbol','screener-filter','screener-sort','risk-sizer-pct','risk-sizer-side','risk-sizer-theta','risk-sizer-preview','quickstart-pro-chart','dismiss-quickstart','terminal-expand-chart','terminal-chart-data','close-dialog','login','signup','forgot','instrument-select','market-select','product-timeframe','tick-rate','crypto-select','crypto-timeframe','crypto-side','crypto-preset','crypto-sell-pct','crypto-sell-init','crypto-alloc-pct','rail-tab','rail-quick-trade','rail-side','rail-order-type','rail-px-fill','rail-alloc-pct','rail-amt-chip','pulse-scope','pulse-mobile-col','pulse-stage-stock','cycle-link-group','toggle-draw-rail','toggle-chart-magnet','toggle-draw-vis','ind-preset','mobile-quick-trade','account','billing','integration-status'].includes(action);if(operationBusy&&!concurrent)return;const ownsLock=!concurrent;if(ownsLock)operationBusy=true;try{switch(action){case'rail-tab':{const next=target.dataset.tab;if(['watchlist','trade','flow'].includes(next)&&overviewRailTab!==next){overviewRailTab=next;refreshWatchlistPanel();}break;}case'rail-quick-trade':{event.stopPropagation();const kind=target.dataset.kind;overviewRailTab='trade';if(kind==='crypto'&&target.dataset.pair){overviewAssetKind='crypto';cryptoSelectedPair=target.dataset.pair;if(!refreshProviderOverview())renderTerminal();if(pro())void loadCryptoChart(target.dataset.pair,cryptoResolution);}else if(target.dataset.instrument){const item=watchlist.find(w=>w.id===target.dataset.instrument);overviewAssetKind='stock';if(item)void selectMarket(item);else refreshWatchlistPanel();}break;}case'rail-side':{overviewTradeSide=target.dataset.side==='sell'?'sell':'buy';refreshWatchlistPanel();break;}case'rail-order-type':{overviewOrderType=target.dataset.type==='limit'?'limit':'market';refreshWatchlistPanel();break;}case'rail-px-fill':{const px=target.dataset.px;if(px){overviewOrderType='limit';overviewLimitPrice=String(Number(px));if(target.dataset.openTrade==='1')overviewRailTab='trade';refreshWatchlistPanel();}break;}case'rail-amt-chip':{const amt=Number(target.dataset.amount);if(amt>0){overviewTradeAmount=String(amt);refreshWatchlistPanel();}break;}case'rail-alloc-pct':{const pct=Number(target.dataset.pct);if(Number.isFinite(pct)&&pct>=0&&pct<=100){const isCr=overviewAssetKind==='crypto',buy=overviewTradeSide!=='sell';const wallet=cryptoSpotWallet||{cashUsd:100000,positions:[]},conn=currentConnection();const heldCr=isCr?(wallet.positions||[]).find(p=>p.pair===cryptoSelectedPair):null;const heldSt=!isCr?(conn?.positions||[]).find(p=>p.instrumentId===selectedInstrument?.id||p.symbol===selectedInstrument?.symbol):null;const q=isCr?cryptoQuoteFor(cryptoSelectedPair):(marketData?.quote||watchPrice(selectedInstrument?.id));const px=Number(q?.price||0);const basis=buy?(isCr?Number(wallet.cashUsd||0):Number(conn?.balances?.buyingPower||conn?.balances?.cash||100000)):(isCr&&heldCr?Number(px||heldCr.avgCostUsd)*Number(heldCr.quantity||0):heldSt?Number(heldSt.marketValue||Number(heldSt.quantity||0)*px||0):0);const calc=pct===0?0:Math.max(1,Math.round(basis*(pct/100)));overviewTradeAmount=String(calc||currentPreset().buy[0]||100);refreshWatchlistPanel();}break;}case'rail-submit':{const amt=Number(overviewTradeAmount)||0,buy=overviewTradeSide!=='sell';if(terminalMode==='sample')break;if(overviewAssetKind==='crypto'){if(!(amt>=1)){notify(L('Enter a USD amount first.','Oppgi et USD-beløp først.'),'warn');break;}const op=buy?'spot_buy':'spot_sell';const res=await post('product-crypto',{operation:op,pair:cryptoSelectedPair,notionalUsd:amt});cryptoSpotWallet=res.wallet||cryptoSpotWallet;if(res.quote?.pair){const idx=cryptoQuotes.findIndex(i=>i.pair===res.quote.pair);if(idx>=0)cryptoQuotes[idx]=res.quote;}patchHoldingsWidget({force:true});refreshWatchlistPanel();notify(`${buy?L('Bought','Kjøpte'):L('Sold','Solgte')} ${decimal(String(res.fill.quantity))} ${res.fill.symbol} @ $${cryptoPriceText(res.fill.price)} (${L('paper','papir')})`,'success');}else{const conn=currentConnection();if(!conn||!connectionCanTrade()){brokerPage();break;}if(!selectedInstrument)break;const q=marketData?.quote||watchPrice(selectedInstrument.id),px=Number(overviewOrderType==='limit'&&Number(overviewLimitPrice)>0?overviewLimitPrice:q?.price||0);const qty=px>0&&amt>0?Math.max(1,Math.floor(amt/px)):1;brokerOrder(!buy,{instrumentId:selectedInstrument.id,side:buy?'buy':'sell',quantity:String(qty),type:overviewOrderType,limitPrice:overviewOrderType==='limit'?overviewLimitPrice:''});}break;}case'crypto-alloc-pct':{const pct=Number(target.dataset.pct),input=el('#crypto-trade-form [name=notionalUsd]',root);const cash=Number(cryptoSpotWallet?.cashUsd??100000);if(input&&Number.isFinite(pct)&&pct>=0&&pct<=100){input.value=String(pct===0?10:Math.max(10,Math.round(cash*(pct/100))));syncCryptoTicketEstimate();input.focus();}break;}case'pulse-scope':{const sc=target.dataset.scope;if(['all','stock','crypto'].includes(sc)){pulseScope=sc;const node=el('.pt-pulse-board',root);if(node)node.replaceWith(parseHtmlNode(marketPulsePanel(node.classList.contains('is-standalone'))));}break;}case'pulse-mobile-col':{const col=target.dataset.col;if(['breakouts','flow','dips'].includes(col)){pulseMobileCol=col;const node=el('.pt-pulse-board',root);if(node){node.dataset.pulseMobileCol=col;for(const b of node.querySelectorAll('[data-product="pulse-mobile-col"]')){const on=b.dataset.col===col;b.classList.toggle('is-active',on);b.setAttribute('aria-selected',String(on));}}}break;}case'pulse-stage-stock':{const id=target.dataset.instrument,amt=Number(target.dataset.amount)||0;const item=watchlist.find(w=>w.id===id||w.symbol===id);overviewAssetKind='stock';overviewRailTab='trade';if(amt>0)overviewTradeAmount=String(amt);if(terminalView!=='overview'){terminalView='overview';swapTerminalView();}if(item)await selectMarket(item);else refreshWatchlistPanel();notify(`${L('Staged','Klar i billett')}: ${item?.symbol||id}${amt>0?` · $${amt}`:''}`,'info');break;}case'cycle-link-group':{const order=['L1','L2','L3','L4',''];linkGroup=order[(order.indexOf(linkGroup)+1)%order.length];for(const b of root?.querySelectorAll?.('[data-product="cycle-link-group"]')||[]){b.textContent=linkGroup||'□';b.classList.toggle('is-linked',Boolean(linkGroup));}notify(linkGroup?`${L('Linked widgets on channel','Koblede paneler på kanal')} ${linkGroup}`:L('Widget link group unlinked','Koblingsgruppe frakoblet'),'info');break;}case'toggle-draw-rail':{chartDrawRailOpen=!chartDrawRailOpen;syncDrawToolbarUi();requestAnimationFrame(()=>chart?.requestDraw?.());break;}case'toggle-chart-magnet':{chartMagnetOn=!chartMagnetOn;chart?.setMagnet?.(chartMagnetOn);syncDrawToolbarUi();notify(`${L('OHLC Magnet Snap','OHLC-magnet')}: ${chartMagnetOn?L('On','På'):L('Off','Av')}`,'info');break;}case'toggle-draw-vis':{chartDrawingsVisible=!chartDrawingsVisible;chart?.setDrawingsVisible?.(chartDrawingsVisible);syncDrawToolbarUi();break;}case'ind-preset':{const pr=INDICATOR_PRESETS.find(p=>p.id===target.dataset.preset);if(pr){Object.assign(chartIndicators,pr.flags);if(chart&&chartMarket())chart.update(chartMarket(),{timeframe:(terminalView==='crypto'||(terminalView==='overview'&&overviewAssetKind==='crypto'))?cryptoResolution:resolution,indicators:{...chartIndicators},avgEntryPrice:activeAvgEntryPrice(),levels:activeChartLevels()});if(!refreshProviderOverview()&&!refreshCryptoDesk())renderTerminal();notify(`${L('Indicator bundle','Indikatorpakke')}: ${L(pr.nameEn,pr.nameNb)}`,'info');}break;}case'mobile-quick-trade':{const side=target.dataset.side==='sell'?'sell':'buy';overviewTradeSide=side;cryptoSpotSide=side;if(terminalView==='crypto'){el('#crypto-trade-form',root)?.scrollIntoView({behavior:'smooth',block:'center'});}else if(terminalView==='overview'){overviewRailTab='trade';refreshWatchlistPanel();el('.pt-watchlist',root)?.scrollIntoView({behavior:'smooth',block:'center'});}else{terminalView='overview';overviewRailTab='trade';swapTerminalView();requestAnimationFrame(()=>el('.pt-watchlist',root)?.scrollIntoView({behavior:'smooth',block:'center'}));}break;}case'chart-draw-tool':{const t=target.dataset.tool;chartDrawTool=t==='none'?'none':(chartDrawTool===t?'none':t);chart?.setDrawTool?.(chartDrawTool);syncDrawToolbarUi();notify(chartDrawTool==='none'?L('Crosshair cursor active.','Trådkors aktivt.'):chartDrawTool==='hline'?L('Click chart to place horizontal level.','Klikk i grafen for å plassere nivålinje.'):L('Click & drag on chart to draw.','Klikk og dra i grafen for å tegne.'),'info');break;}case'chart-draw-clear':{chart?.clearDrawings?.();chartDrawTool='none';syncDrawToolbarUi();notify(L('Cleared drawings for this symbol.','Tegninger fjernet for dette symbolet.'),'info');break;}case'chart-export-png':{const url=chart?.exportPng?.(terminalMode==='sample'?'Sample':'Live');if(url){const a=document.createElement('a');a.href=url;a.download=`Nortivo-${(chart?.symbol||'chart').replace(/[^A-Za-z0-9_-]/g,'')}-${chart?.timeframe||'5m'}.png`;a.click();notify(L('Downloaded Retina chart PNG.','Lastet ned Retina PNG-bilde.'),'success');}break;}case'toggle-split-chart':{splitChartOpen=!splitChartOpen;const cands=splitChartCandidates();const activeSym=chartMarket()?.symbol;const alt=cands.find(c=>c.id!==activeSym&&c.label!==activeSym);if(splitChartOpen&&alt&&(!splitSymbol||splitSymbol===activeSym))splitSymbol=alt.id;if(terminalView==='overview'||terminalView==='crypto'||terminalView==='markets'||terminalView==='trade'){destroyChart();renderTerminal();}break;}case'quickstart-pro-chart':{chartIndicators.vpvr=true;splitChartOpen=true;const cands=splitChartCandidates();const activeSym=chartMarket()?.symbol;const alt=cands.find(c=>c.id!==activeSym&&c.label!==activeSym);if(alt)splitSymbol=alt.id;destroyChart();renderTerminal();notify(L('Activated VPVR Volume Profile + 2× Split View.','Aktiverte VPVR-volumprofil + 2× todelt graf.'),'success');break;}case'dismiss-quickstart':{try{localStorage.setItem(quickStartStorageKey(),'1');}catch{}el('.pt-quickstart-strip',root)?.remove();break;}case'split-symbol':{const sym=target.dataset.sym;if(sym){splitSymbol=sym;for(const b of root.querySelectorAll('[data-product="split-symbol"]'))b.classList.toggle('is-active',b.dataset.sym===sym);mountSplitChart();}break;}case'screener-filter':{const f=target.dataset.filter;if(f){screenerFilter=f;const node=el('.pt-screener-panel',root);if(node)node.replaceWith(parseHtmlNode(overviewScreenerPanel(node.classList.contains('is-standalone'))));}break;}case'screener-sort':{const c=target.dataset.col;if(c){screenerSort=screenerSort.col===c?{col:c,dir:-screenerSort.dir}:{col:c,dir:c==='symbol'?1:-1};const node=el('.pt-screener-panel',root);if(node)node.replaceWith(parseHtmlNode(overviewScreenerPanel(node.classList.contains('is-standalone'))));}break;}case'risk-sizer-pct':{const p=Number(target.dataset.pct);if(p>0){riskSizerDraft={...riskSizerDraft,riskPct:p};const dock=el('.pt-trade-ticket-dock',root);if(dock)dock.replaceWith(parseHtmlNode(tradeDockedTicketPanel()));}break;}case'risk-sizer-side':{riskSizerDraft={...riskSizerDraft,side:target.dataset.side==='sell'?'sell':'buy',sl:'',tp:''};const dock=el('.pt-trade-ticket-dock',root);if(dock)dock.replaceWith(parseHtmlNode(tradeDockedTicketPanel()));break;}case'risk-sizer-theta':{const m=chartMarket(),tc=chart?.thetaCloud;const px=Number(marketData?.quote?.price||watchPrice(selectedInstrument?.id)?.price||(m?.bars?.at(-1)?.close/(m?.priceScale||100))||150);const isB=riskSizerDraft.side!=='sell';const scale=m?.priceScale||100;const sl=tc?Number(((isB?tc.dnLvl:tc.upLvl)/scale).toFixed(2)):Number((px*(isB?0.98:1.02)).toFixed(2));const tp=tc?Number(((isB?tc.upLvl:tc.dnLvl)/scale).toFixed(2)):Number((px*(isB?1.045:0.955)).toFixed(2));riskSizerDraft={...riskSizerDraft,entry:String(Number(px.toFixed(2))),sl:String(sl),tp:String(tp),previewOn:true};chart?.setPreviewBracket?.({entry:px,sl,tp});const dock=el('.pt-trade-ticket-dock',root);if(dock)dock.replaceWith(parseHtmlNode(tradeDockedTicketPanel()));notify(L('Applied θ Cloud volatility Stop-Loss & Take-Profit levels.','Brukte θ-skyens stopp- og målnivåer.'),'info');break;}case'risk-sizer-preview':{riskSizerDraft={...riskSizerDraft,previewOn:!riskSizerDraft.previewOn};if(riskSizerDraft.previewOn){const dock=el('.pt-trade-ticket-dock',root);const en=Number(el('[data-rs-field="entry"]',dock)?.value||riskSizerDraft.entry),sl=Number(el('[data-rs-field="sl"]',dock)?.value||riskSizerDraft.sl),tp=Number(el('[data-rs-field="tp"]',dock)?.value||riskSizerDraft.tp);chart?.setPreviewBracket?.({entry:en,sl,tp});}else chart?.setPreviewBracket?.(null);const dock=el('.pt-trade-ticket-dock',root);if(dock)dock.replaceWith(parseHtmlNode(tradeDockedTicketPanel()));break;}case'toggle-dock-collapse':{overviewDockCollapsed=!overviewDockCollapsed;const frame=el('.pt-overview-frame',root);if(frame){frame.dataset.dockCollapsed=overviewDockCollapsed?'1':'0';const dockBar=el('.pt-dock-bar',frame);if(dockBar)dockBar.replaceWith(parseHtmlNode(overviewDockBar()));}requestAnimationFrame(()=>chart?.requestDraw?.());break;}case'switch-live-crypto':{if(!pro())break;cryptoSelectedPair=cryptoSelectedPair||'BTC-USD';if(terminalView==='overview'){overviewAssetKind='crypto';watchlistTab='crypto';if(!refreshProviderOverview())renderTerminal();syncDirectCryptoStream();void loadCryptoChart(cryptoSelectedPair,cryptoResolution);if(!cryptoQuotes.length)void loadCryptoQuotes();}else{terminalView='crypto';terminalChartExpanded=false;swapTerminalView();void loadCryptoWorkspace();}break;}case'broker-sheet-mode':{const nextMode=target.dataset.mode;const form=el('#direct-broker-form',dialog);const modeInput=form&&el('[name=mode]',form);if(nextMode&&modeInput){modeInput.value=nextMode;for(const btn of form.querySelectorAll('[data-product="broker-sheet-mode"]')){const on=btn.dataset.mode===nextMode;btn.classList.toggle('is-active',on);btn.setAttribute('aria-pressed',String(on));}const liveWrap=el('.pt-bs-live-check',form);if(liveWrap)liveWrap.classList.toggle('is-hidden',nextMode!=='live');const execNode=el('[data-bs-exec]',dialog);if(execNode&&execNode.dataset.canTrade==='1')execNode.textContent=nextMode==='paper'?L('Simulated paper orders','Simulerte papirordrer'):L('Live Buy & Sell orders','Ekte kjøp og salg');}break;}case'crypto-lab':case'stock-check':case'intraday-check':if(dialog?.open&&el('.pt-options-modal',dialog))closeDialog();await openEngineTool(action);break;case'open-crypto-bot':{if(dialog?.open&&el('.pt-options-modal',dialog))closeDialog();if(target.dataset.pair&&!cryptoBotRunning()){cryptoBotForm={...cryptoBotForm,pair:target.dataset.pair};cryptoBotBacktest=null;}const prevView=terminalView;terminalView='bots';terminalChartExpanded=false;if(prevView!==terminalView)swapTerminalView();else refreshCryptoBotSurfaces();if(terminalMode==='provider'&&pro())void loadCryptoBot();break;}case'crypto-bot-select-preset':{const strat=target.dataset.strategy;if(CRYPTO_BOT_PRESETS_UI.some(p=>p.id===strat)){cryptoBotForm={...cryptoBotForm,strategy:strat};refreshCryptoBotSurfaces();}break;}case'crypto-bot-interval':{const iv=target.dataset.interval;if(['5m','15m','1h'].includes(iv)&&cryptoBotForm.interval!==iv){cryptoBotForm={...cryptoBotForm,interval:iv};cryptoBotBacktest=null;refreshCryptoBotSurfaces();}break;}case'crypto-bot-slots':{const slots=Number(target.dataset.slots);if([1,2,3].includes(slots)&&cryptoBotForm.maxPositions!==slots){cryptoBotForm={...cryptoBotForm,maxPositions:slots};cryptoBotBacktest=null;refreshCryptoBotSurfaces();}break;}case'crypto-bot-capital':{const cap=Number(target.dataset.capital);if(cap>=500&&cap<=1000000){cryptoBotForm={...cryptoBotForm,initialCash:cap};refreshCryptoBotSurfaces();}break;}case'crypto-bot-risk':{const risk=Number(target.dataset.risk);if(risk>=10&&risk<=200){cryptoBotForm={...cryptoBotForm,riskBps:risk};refreshCryptoBotSurfaces();}break;}case'crypto-bot-dd':{const dd=Number(target.dataset.dd);if(dd>=3&&dd<=30){cryptoBotForm={...cryptoBotForm,maxDrawdownPct:dd};refreshCryptoBotSurfaces();}break;}case'crypto-bot-use-winner':{const strat=target.dataset.strategy;if(CRYPTO_BOT_PRESETS_UI.some(p=>p.id===strat)){cryptoBotForm={...cryptoBotForm,strategy:strat};refreshCryptoBotSurfaces();notify(`${L('Selected','Valgte')} ${cryptoBotPresetFor(strat).name}. ${L('Click Activate Crypto Bot to run 24/7.','Klikk Aktiver kryptorobot for å starte 24/7.')}`);}break;}case'crypto-bot-quick-start':await cryptoBotStart();break;case'crypto-bot-start':await cryptoBotStart();break;case'crypto-bot-stop':await cryptoBotStop(false);break;case'crypto-bot-stop-close':await cryptoBotStop(true);break;case'crypto-bot-tick':await cryptoBotTick();break;case'crypto-bot-backtest':await cryptoBotRunBacktest();break;case'crypto-bot-reset':await cryptoBotReset();break;case'terminal-widgets':if(dialog?.open&&el('.pt-options-modal',dialog))closeDialog();await editTerminalWidgets();break;case'terminal-appearance':openAppearanceDialog();break;case'open-options-widgets':openAppearanceDialog('widgets');break;case'open-broker-import':{if(target.dataset.csv&&EXTERNAL_BROKERS_UI.some(b=>b.id===target.dataset.csv))extBrokerSelected=target.dataset.csv;openAppearanceDialog('connections');if(target.dataset.csv)requestAnimationFrame(()=>el('.pt-ext-brokers',dialog)?.scrollIntoView({behavior:'smooth',block:'nearest'}));break;}case'ext-broker-pick':{el('#pt-ext-file',dialog)?.click();break;}case'ext-broker-demo':{const {demoExternalBrokerBooks}=await import('/terminal/broker-import.mjs?v=5');saveExternalBrokers(demoExternalBrokerBooks());patchHoldingsWidget({force:true});if(el('.pt-broker-sheet',dialog))closeDialog();else openAppearanceDialog('connections');notify(L('Loaded demo Revolut & Nordnet portfolio into Holdings.','Lastet demo-portefølje for Revolut og Nordnet inn i Beholdning.'));break;}case'ext-broker-remove':{const bn=target.dataset.broker;if(bn){removeExternalBroker(bn);patchHoldingsWidget();openAppearanceDialog('connections');notify(`${L('Removed','Fjernet')} ${bn}.`);}break;}case'options-tab':{const nextTab=target.dataset.tab;if(['themes','interface','widgets','connections'].includes(nextTab))openAppearanceDialog(nextTab,{focusTab:true,inPlace:true});break;}case'overview-dock':{applyOverviewDock(target.dataset.dock);refreshCustomWidgetsArea();break;}case'bot-studio-tab':{const nextTab=target.dataset.tab;if(['setup','scanner','backtest','activity'].includes(nextTab)){botStudioTab=nextTab;const studio=el('.pt-bot-studio',root);if(studio){studio.dataset.botTab=nextTab;for(const btn of studio.querySelectorAll('[data-product="bot-studio-tab"]')){const on=btn.dataset.tab===nextTab;btn.classList.toggle('is-active',on);btn.setAttribute('aria-selected',String(on));}}}break;}case'toggle-arrange-mode':{if(dialog?.open&&el('.pt-options-modal',dialog))closeDialog();arrangeMode=!arrangeMode;if(terminalView!=='overview'){terminalView='overview';swapTerminalView();}else{const frame=el('.pt-overview-frame',root);if(frame){frame.dataset.arrange=arrangeMode?'1':'0';const bar=el('.pt-arrange-bar',frame);if(arrangeMode&&!bar)frame.prepend(parseHtmlNode(overviewArrangeToolbar()));else if(!arrangeMode&&bar)bar.remove();const dockBar=el('.pt-dock-bar',frame);if(dockBar)dockBar.replaceWith(parseHtmlNode(overviewDockBar()));applyOverviewInteractiveEnhancements();}}break;}case'set-rail-size':{const sz=target.dataset.size;if(RAIL_SIZES.includes(sz)){terminalAppearance={...terminalAppearance,railSize:sz};saveTerminalPrefs();const frame=el('.pt-overview-frame',root);if(frame){frame.dataset.railSize=sz;for(const b of frame.querySelectorAll('[data-product="set-rail-size"]'))b.classList.toggle('is-active',b.dataset.size===sz);}if(dialog?.open&&el('.pt-options-modal',dialog))openAppearanceDialog('widgets');requestAnimationFrame(()=>chart?.requestDraw?.());}break;}case'set-chart-h':{const h=target.dataset.h;if(CHART_HEIGHTS.includes(h)){terminalAppearance={...terminalAppearance,chartH:h};saveTerminalPrefs();const frame=el('.pt-overview-frame',root);if(frame){frame.dataset.chartH=h;for(const b of frame.querySelectorAll('[data-product="set-chart-h"]'))b.classList.toggle('is-active',b.dataset.h===h);}if(dialog?.open&&el('.pt-options-modal',dialog))openAppearanceDialog('widgets');requestAnimationFrame(()=>chart?.requestDraw?.());}break;}case'widget-cycle-span':{const wid=target.dataset.widget;if(wid){const cur=terminalAppearance.widgetSpans?.[wid]||'1';const next=cur==='1'?'2':cur==='2'?'full':'1';const nextSpans={...(terminalAppearance.widgetSpans||{}),[wid]:next};if(next==='1')delete nextSpans[wid];terminalAppearance={...terminalAppearance,widgetSpans:nextSpans};saveTerminalPrefs();const panelNode=el(`.bottom-grid > [data-desk-widget="${wid}"]`,root);if(panelNode){if(next==='1')panelNode.removeAttribute('data-w-span');else panelNode.setAttribute('data-w-span',next);target.textContent=next==='full'?'Full':next==='2'?'Wide':'Std';}}break;}case'widget-move-step':{const wid=target.dataset.widget,dir=Number(target.dataset.dir)||0;const layout=terminalLayout();const idx=layout.order.indexOf(wid);if(idx>=11&&dir){const targetIdx=idx+dir;if(targetIdx>=11&&targetIdx<layout.order.length){const nextOrder=[...layout.order];[nextOrder[idx],nextOrder[targetIdx]]=[nextOrder[targetIdx],nextOrder[idx]];const nextLayout=normalizeLayout({order:nextOrder,hidden:[...layout.hidden]});const account=layoutOwner();if(account){try{const saved=await post('product-layout',{layout:nextLayout,revision:snapshot?.terminalLayout?.revision??0});if(snapshot)snapshot.terminalLayout=saved;}catch{break;}}else sampleLayout=nextLayout;const slot=el('.pt-view-slot',root);if(slot){destroyChart();slot.innerHTML=terminalPage();applyOverviewInteractiveEnhancements();mountChart();explainDisabledActions(slot);}}}break;}case'open-custom-widget-builder':if(dialog?.open&&el('.pt-options-modal',dialog))closeDialog();openCustomWidgetBuilder();break;case'cwb-pick-type':openCustomWidgetBuilder(target.dataset.editId||null,target.dataset.type);break;case'custom-widget-edit':openCustomWidgetBuilder(target.dataset.cwId);break;case'custom-widget-remove':{const cid=target.dataset.cwId;customWidgets=customWidgets.filter(w=>w.id!==cid);saveCustomWidgets();refreshCustomWidgetsArea();if(dialog?.open&&el('.pt-options-modal',dialog))openAppearanceDialog('widgets');notify(L('Custom widget removed.','Egen modul fjernet.'));break;}case'custom-widget-resize':{const cid=target.dataset.cwId;customWidgets=customWidgets.map(w=>w.id===cid?{...w,size:w.size==='1'||!w.size?'2':w.size==='2'?'full':'1'}:w);saveCustomWidgets();refreshCustomWidgetsArea();if(dialog?.open&&el('.pt-options-modal',dialog))openAppearanceDialog('widgets');break;}case'custom-widget-move':{const cid=target.dataset.cwId,dir=Number(target.dataset.dir)||0;const i=customWidgets.findIndex(w=>w.id===cid),j=i+dir;if(i>=0&&j>=0&&j<customWidgets.length){const next=[...customWidgets];[next[i],next[j]]=[next[j],next[i]];customWidgets=next;saveCustomWidgets();refreshCustomWidgetsArea();}break;}case'custom-note-toggle':{const cid=target.dataset.cwId,idx=Number(target.dataset.idx);const w=customWidgets.find(x=>x.id===cid);if(w&&Number.isInteger(idx)){w.checks={...(w.checks||{}),[idx]:!w.checks?.[idx]};saveCustomWidgets();refreshCustomWidgetsArea();}break;}case'open-onboarding':if(dialog?.open&&el('.pt-options-modal',dialog))closeDialog();openOnboardingDialog();break;case'onboarding-pick':{const lid=target.dataset.layout;if(STARTER_LAYOUTS.some(x=>x.id===lid)){onboardingSelected=lid;if(dialog?.open&&el('.pt-onboard-modal',dialog))openOnboardingDialog();}break;}case'onboarding-apply':{applyStarterLayout(target.dataset.layout||onboardingSelected);break;}case'onboarding-skip':{markOnboardingDone();closeDialog();if(!selectedInstrument&&watchlist.length&&terminalMode==='provider'&&pro())void selectMarket(watchlist[0]);else prewarmWatchlistCharts(resolution,sessionVersion);break;}case'toggle-widget-vis':{await toggleDeskWidget(target.dataset.widget);break;}case'set-experience':{const exp=target.dataset.experience==='advanced'?'advanced':'standard';if(terminalAppearance.experience!==exp){terminalAppearance={...terminalAppearance,experience:exp};if(exp==='standard'){splitChartOpen=false;arrangeMode=false;instantTradeOpen=false;chartDrawTool='none';if(['screener','risk','custom','all'].includes(terminalAppearance.overviewDock))terminalAppearance.overviewDock='desk';}saveTerminalPrefs();applyTerminalAppearance();destroyChart();renderTerminal();if(dialog?.open&&el('.pt-options-modal',dialog))openAppearanceDialog('interface');notify(exp==='advanced'?L('Advanced Mode enabled — full quant overlays, split view, drawings & screener unlocked.','Avansert modus aktivert — quant-verktøy, 2× todeling, tegninger og varmekart låst opp.'):L('Standard Mode enabled — clean, calm everyday workspace.','Standard-modus aktivert — ryddig arbeidsflate uten støy.'),'info');}break;}case'set-theme':{const t=target.dataset.theme;if(TERMINAL_THEMES.some(x=>x.id===t)){terminalAppearance={...terminalAppearance,theme:t};saveTerminalPrefs();applyTerminalAppearance();if(chart&&chartMarket())chart.update(chartMarket(),{timeframe:(terminalView==='crypto'||(terminalView==='overview'&&overviewAssetKind==='crypto'))?cryptoResolution:resolution,indicators:{...chartIndicators},avgEntryPrice:activeAvgEntryPrice(),levels:activeChartLevels()});syncOptionsVisualSelection();}break;}case'set-accent':{const c=target.dataset.accent;if(TERMINAL_ACCENTS.some(x=>x.id===c)){terminalAppearance={...terminalAppearance,accent:c};saveTerminalPrefs();applyTerminalAppearance();syncOptionsVisualSelection();}break;}case'set-font':{const f=target.dataset.font;if(TERMINAL_FONTS.some(x=>x.id===f)){terminalAppearance={...terminalAppearance,font:f};saveTerminalPrefs();applyTerminalAppearance();syncOptionsVisualSelection();}break;}case'set-density':{const d=target.dataset.density==='comfortable'?'comfortable':'compact';terminalAppearance={...terminalAppearance,density:d};saveTerminalPrefs();applyTerminalAppearance();requestAnimationFrame(()=>chart?.requestDraw?.());syncOptionsVisualSelection();break;}case'set-nav':{const n=target.dataset.nav==='side'?'side':'top';terminalAppearance={...terminalAppearance,nav:n};saveTerminalPrefs();applyTerminalAppearance();requestAnimationFrame(()=>chart?.requestDraw?.());syncOptionsVisualSelection();break;}case'set-surface':{const s=target.dataset.surface==='cards'?'cards':'flush';terminalAppearance={...terminalAppearance,surface:s};saveTerminalPrefs();applyTerminalAppearance();requestAnimationFrame(()=>chart?.requestDraw?.());syncOptionsVisualSelection();break;}case'reset-appearance':{terminalAppearance={...DEFAULT_TERMINAL_APPEARANCE};activePreset='P1';saveTerminalPrefs();applyTerminalAppearance();applyOverviewDock('desk');if(chart&&chartMarket())chart.update(chartMarket(),{timeframe:(terminalView==='crypto'||(terminalView==='overview'&&overviewAssetKind==='crypto'))?cryptoResolution:resolution,indicators:{...chartIndicators},avgEntryPrice:activeAvgEntryPrice(),levels:activeChartLevels()});requestAnimationFrame(()=>chart?.requestDraw?.());syncOptionsVisualSelection();notify(L('Terminal options reset to default.','Terminalinnstillingene er tilbakestilt.'),'info');break;}case'terminal-preset':{const p=target.dataset.preset;if(Object.hasOwn(TERMINAL_PRESETS,p)){activePreset=p;saveTerminalPrefs();syncOptionsVisualSelection();refreshCryptoTradeOnly();refreshInstantTradeDock();refreshWatchlistPanel();const pNode=el('.pt-pulse-board',root);if(pNode)pNode.replaceWith(parseHtmlNode(marketPulsePanel(pNode.classList.contains('is-standalone'))));}break;}case'toggle-instant-trade':{instantTradeOpen=!instantTradeOpen;saveTerminalPrefs();refreshInstantTradeDock();syncOptionsVisualSelection();if(instantTradeOpen&&terminalView==='crypto'&&pro()&&terminalMode==='provider'&&!cryptoSpotWallet)void loadCryptoSpot();break;}case'watch-sort':{const col=target.dataset.col;if(['symbol','price','chg'].includes(col)){watchSort=watchSort.col===col?{col,dir:-watchSort.dir}:{col,dir:col==='symbol'?1:-1};refreshWatchlistPanel();}break;}case'overview-crypto-select':{const pair=target.dataset.pair;if(pair){overviewAssetKind='crypto';cryptoSelectedPair=pair;const cKey=`${pair}|${cryptoResolution}`;let hit=cryptoChartCache.get(cKey);if(!hit){const s=readSessionChartCache(`crypto|${cKey}`);if(s){hit={data:s,receivedAt:s.receivedAt};cryptoChartCache.set(cKey,hit);}}if(hit&&Date.now()-hit.receivedAt<CHART_WARM_TTL){cryptoChartData={...hit.data,quote:cryptoQuoteFor(pair)||hit.data.quote};cryptoLoading=false;}if(!refreshProviderOverview())renderTerminal();if(terminalMode==='provider'&&pro()){syncDirectCryptoStream();void loadCryptoChart(pair,cryptoResolution);if(!cryptoQuotes.length)void loadCryptoQuotes();}}break;}case'cycle-tick-rate':{const rates=[1000,2000,5000],next=rates[(rates.indexOf(tickRateMs)+1)%rates.length];tickRateMs=next;try{localStorage.setItem('nortivo.terminal.tickRateMs',String(next));}catch{}rescheduleFastTick?.();for(const btn of root.querySelectorAll('[data-product="cycle-tick-rate"]'))btn.textContent=`${next/1000}s ${L('tick','takt')}`;syncOptionsVisualSelection();notify(`${L('Live tick cadence','Oppdateringstakt')}: ${next/1000}s`,'info');break;}case'price-alerts':{void openPriceAlertsDialog('alerts');break;}case'shortcuts-help':{openShortcutsHelpDialog();break;}case'export-fills-csv':{exportFillsCsv();break;}case'crypto-bracket-risk':{const r=Number(target.dataset.riskPct);if([0.5,1,2].includes(r)){cryptoBracketDraft={...cryptoBracketDraft,riskPct:r};for(const b of root.querySelectorAll('.pt-tb-pill'))b.classList.toggle('is-active',Number(b.dataset.riskPct)===r);const sum=el('.pt-theta-bracket summary small',root);if(sum)sum.textContent=`${r}% ${L('risk','risiko')}`;void updateCryptoBracketAudit(false);}break;}case'crypto-bracket-theta':{void updateCryptoBracketAudit(true);break;}case'watchlist-tab':{const next=target.dataset.tab==='crypto'?'crypto':'stocks';if(watchlistTab!==next){watchlistTab=next;refreshWatchlistPanel();}break;}case'holdings-filter':{const f=target.dataset.filter;if(['all','crypto','stock'].includes(f)&&holdingsFilter!==f){holdingsFilter=f;patchHoldingsWidget({force:true});if(terminalView==='trade')swapTerminalView();}break;}case'holdings-pnl-mode':{holdingsPnlMode=holdingsPnlMode==='both'?'pct':holdingsPnlMode==='pct'?'usd':'both';patchHoldingsWidget({force:true});if(terminalView==='trade')swapTerminalView();break;}case'holdings-privacy':{holdingsPrivacy=!holdingsPrivacy;patchHoldingsWidget({force:true});if(terminalView==='trade')swapTerminalView();break;}case'holding-quick-buy':{const pair=target.dataset.pair,amt=Number(target.dataset.amount);if(!pair||!(amt>0)||!pro()||terminalMode!=='provider')break;const res=await post('product-crypto',{operation:'spot_buy',pair,notionalUsd:amt});cryptoSpotWallet=res.wallet||cryptoSpotWallet;if(res.quote?.pair){const idx=cryptoQuotes.findIndex(i=>i.pair===res.quote.pair);if(idx>=0)cryptoQuotes[idx]=res.quote;else cryptoQuotes.push(res.quote);}patchHoldingsWidget({force:true});if(terminalView==='trade')swapTerminalView();notify(`${L('Bought','Kjøpte')} ${decimal(String(res.fill.quantity))} ${res.fill.symbol} @ $${cryptoPriceText(res.fill.price)} (${L('paper','papir')})`,'success');break;}case'holding-quick-sell':{const pair=target.dataset.pair,pct=Number(target.dataset.pct);if(!pair||!(pct>0&&pct<=100)||!pro()||terminalMode!=='provider')break;const held=(cryptoSpotWallet?.positions||[]).find(p=>p.pair===pair);if(!held)break;const q=cryptoQuoteFor(pair),live=Number(q?.bid||q?.price||held.avgCostUsd),heldVal=live*held.quantity;const body=pct>=100?{operation:'spot_sell',pair,sellAll:true}:{operation:'spot_sell',pair,notionalUsd:Math.max(1,Number((heldVal*pct/100).toFixed(2)))};const res=await post('product-crypto',body);cryptoSpotWallet=res.wallet||cryptoSpotWallet;patchHoldingsWidget({force:true});if(terminalView==='trade')swapTerminalView();notify(`${L('Sold','Solgte')} ${decimal(String(res.fill.quantity))} ${res.fill.symbol} @ $${cryptoPriceText(res.fill.price)} (${L('paper','papir')})`);break;}case'instant-buy':{const amt=Number(target.dataset.amount);if(!(amt>0))break;if(terminalView==='crypto'){const res=await post('product-crypto',{operation:'spot_buy',pair:cryptoSelectedPair,notionalUsd:amt});cryptoSpotWallet=res.wallet||cryptoSpotWallet;if(res.quote?.pair){const idx=cryptoQuotes.findIndex(i=>i.pair===res.quote.pair);if(idx>=0)cryptoQuotes[idx]=res.quote;}if(!refreshCryptoDesk())renderTerminal();patchHoldingsWidget();notify(`${L('Bought','Kjøpte')} ${decimal(String(res.fill.quantity))} ${res.fill.symbol} @ $${cryptoPriceText(res.fill.price)} (${L('paper','papir')})`,'success');}else{const connection=currentConnection();if(!connection||!connectionCanTrade()){notify(L('Connect an authorized broker account to place equity orders.','Koble til en godkjent meglerkonto for å legge inn aksjeordrer.'));break;}if(!selectedInstrument)break;const px=Number(marketData?.quote?.price||watchPrice(selectedInstrument.id)?.price||0);const qty=px>0?Math.max(1,Math.floor(amt/px)):1;brokerOrder(false,{instrumentId:selectedInstrument.id,side:'buy',quantity:String(qty),type:'market'});}break;}case'instant-sell-pct':{const pct=Number(target.dataset.pct);if(!(pct>0&&pct<=100))break;if(terminalView==='crypto'){const held=(cryptoSpotWallet?.positions||[]).find(p=>p.pair===cryptoSelectedPair);if(!held){notify(L('No open crypto position to sell.','Ingen åpen kryptoposisjon å selge.'));break;}const q=cryptoQuoteFor(cryptoSelectedPair),live=Number(q?.bid||q?.price||held.avgCostUsd),heldVal=live*held.quantity;const body=pct>=100?{operation:'spot_sell',pair:cryptoSelectedPair,sellAll:true}:{operation:'spot_sell',pair:cryptoSelectedPair,notionalUsd:Math.max(1,Number((heldVal*pct/100).toFixed(2)))};const res=await post('product-crypto',body);cryptoSpotWallet=res.wallet||cryptoSpotWallet;if(!refreshCryptoDesk())renderTerminal();patchHoldingsWidget();notify(`${L('Sold','Solgte')} ${decimal(String(res.fill.quantity))} ${res.fill.symbol} @ $${cryptoPriceText(res.fill.price)} (${L('paper','papir')})`);}else{const connection=currentConnection();if(!connection||!connectionCanTrade()||!selectedInstrument)break;const held=(connection.positions||[]).find(p=>p.instrumentId===selectedInstrument.id||p.symbol===selectedInstrument.symbol);const totalQty=Math.floor(Number(held?.quantity||0));if(totalQty<1){notify(L('No open stock shares held in this instrument.','Ingen aksjer eid i dette instrumentet.'));break;}const qty=Math.max(1,Math.min(totalQty,Math.round(totalQty*pct/100)));brokerOrder(true,{instrumentId:selectedInstrument.id,side:'sell',quantity:String(qty),type:'market'});}break;}case'crypto-sell-pct':{const pct=Number(target.dataset.pct),input=el('#crypto-trade-form [name=notionalUsd]',root);const held=(cryptoSpotWallet?.positions||[]).find(p=>p.pair===cryptoSelectedPair);if(input&&held&&pct>0){const q=cryptoQuoteFor(cryptoSelectedPair),live=Number(q?.bid||q?.price||held.avgCostUsd),val=live*held.quantity;input.value=Math.max(1,Number((val*pct/100).toFixed(2)));input.focus();}break;}case'crypto-sell-init':{const input=el('#crypto-trade-form [name=notionalUsd]',root);if(input&&target.dataset.amount){input.value=target.dataset.amount;input.focus();}break;}case'terminal-entry':terminalMode='provider';selectedInstrument=null;terminalView='overview';renderTerminal();break;case'terminal-view':if(Object.hasOwn(terminalTitles(),target.dataset.view)){const prevView=terminalView;terminalView=target.dataset.view;terminalChartExpanded=false;if(terminalView==='crypto'&&terminalMode==='provider'&&pro()){const cKey=`${cryptoSelectedPair}|${cryptoResolution}`;let cached=cryptoChartCache.get(cKey);if(!cached){const s=readSessionChartCache(`crypto|${cKey}`);if(s){cached={data:s,receivedAt:s.receivedAt};cryptoChartCache.set(cKey,cached);}}if(cached&&Date.now()-cached.receivedAt<CHART_WARM_TTL)cryptoChartData={...cached.data,quote:cryptoQuoteFor(cryptoSelectedPair)||cached.data.quote};}if(prevView!==terminalView)swapTerminalView();if(terminalView==='crypto'&&terminalMode==='provider'&&pro())void loadCryptoWorkspace();if(terminalView==='bots'&&terminalMode==='provider'&&pro())void loadCryptoBot();}break;case'holding-open-crypto':case'crypto-select':{const pair=target.dataset.pair;if(pair){const wasCrypto=terminalView==='crypto';cryptoSelectedPair=pair;if(!wasCrypto){terminalView='crypto';terminalChartExpanded=false;}const cKey=`${pair}|${cryptoResolution}`;let hit=cryptoChartCache.get(cKey);if(!hit){const s=readSessionChartCache(`crypto|${cKey}`);if(s){hit={data:s,receivedAt:s.receivedAt};cryptoChartCache.set(cKey,hit);}}if(hit&&Date.now()-hit.receivedAt<CHART_WARM_TTL){cryptoChartData={...hit.data,quote:cryptoQuoteFor(pair)||hit.data.quote};cryptoLoading=false;}if(wasCrypto){if(!refreshCryptoDesk())swapTerminalView();}else swapTerminalView();if(terminalMode==='provider'&&pro()){syncDirectCryptoStream();void loadCryptoChart(pair,cryptoResolution);if(!cryptoQuotes.length)void loadCryptoQuotes();if(!cryptoSpotWallet)void loadCryptoSpot();}}break;}case'crypto-timeframe':{const tf=target.dataset.resolution;if(['1m','5m','15m','1h','1d'].includes(tf)&&tf!==cryptoResolution){cryptoResolution=tf;const cKey=`${cryptoSelectedPair}|${tf}`;let hit=cryptoChartCache.get(cKey);if(!hit){const s=readSessionChartCache(`crypto|${cKey}`);if(s){hit={data:s,receivedAt:s.receivedAt};cryptoChartCache.set(cKey,hit);}}if(hit&&Date.now()-hit.receivedAt<CHART_WARM_TTL){cryptoChartData={...hit.data,quote:cryptoQuoteFor(cryptoSelectedPair)||hit.data.quote};cryptoLoading=false;}if(!refreshCryptoDesk())swapTerminalView();if(terminalMode==='provider'&&pro())void loadCryptoChart(cryptoSelectedPair,tf);}break;}case'crypto-side':{cryptoSpotSide=target.dataset.side==='sell'?'sell':'buy';if(!refreshCryptoTradeOnly())swapTerminalView();break;}case'crypto-preset':{const input=el('#crypto-trade-form [name=notionalUsd]',root);if(input&&target.dataset.amount){input.value=target.dataset.amount;for(const b of root.querySelectorAll('.pt-qb-grid .pt-qb-btn'))b.classList.toggle('is-active',b===target);input.classList.remove('is-synced');void input.offsetWidth;input.classList.add('is-synced');setTimeout(()=>input.classList.remove('is-synced'),260);syncCryptoTicketEstimate();input.focus();}break;}case'crypto-sell-all':{const pair=target.dataset.pair||cryptoSelectedPair;const res=await post('product-crypto',{operation:'spot_sell',pair,sellAll:true});cryptoSpotWallet=res.wallet||cryptoSpotWallet;if(!refreshCryptoDesk())renderTerminal();patchHoldingsWidget();notify(`${L('Sold','Solgte')} ${decimal(String(res.fill.quantity))} ${res.fill.symbol} @ $${cryptoPriceText(res.fill.price)} (${L('paper','papir')})`,'success');break;}case'crypto-spot-reset':{const res=await post('product-crypto',{operation:'spot_reset'});cryptoSpotWallet=res.wallet||cryptoSpotWallet;if(!refreshCryptoDesk())renderTerminal();patchHoldingsWidget();notify(L('Paper crypto wallet reset to $100,000.','Papirlommeboken for krypto er nullstilt til $100 000.'),'info');break;}case'terminal-search':await openCommandPalette();break;case'chart-indicator':{const name=target.dataset.indicator;if(Object.hasOwn(chartIndicators,name)){chartIndicators[name]=!chartIndicators[name];target.setAttribute('aria-pressed',String(chartIndicators[name]));target.classList.toggle('selected',chartIndicators[name]);target.classList.toggle('is-on',chartIndicators[name]);const activeCnt=Object.values(chartIndicators).filter(Boolean).length;for(const btn of root?.querySelectorAll?.(`[data-product="chart-indicator"][data-indicator="${name}"]`)||[]){btn.setAttribute('aria-pressed',String(chartIndicators[name]));btn.classList.toggle('selected',chartIndicators[name]);btn.classList.toggle('is-on',chartIndicators[name]);const st=btn.querySelector('em');if(st)st.textContent=chartIndicators[name]?L('ON','PÅ'):L('OFF','AV');}for(const cntEl of root?.querySelectorAll?.('.pt-ind-trigger em')||[])cntEl.textContent=String(activeCnt);chart?.update(chartMarket(),{timeframe:(terminalView==='crypto'||(terminalView==='overview'&&overviewAssetKind==='crypto'))?cryptoResolution:resolution,indicators:{...chartIndicators},avgEntryPrice:activeAvgEntryPrice(),levels:activeChartLevels()});syncOptionsVisualSelection();}break;}case'terminal-expand-chart':{terminalChartExpanded=!terminalChartExpanded;const panelNode=el('#chart-panel',root);if(panelNode){panelNode.classList.toggle('chart-expanded',terminalChartExpanded);document.body.classList.toggle('chart-open',terminalChartExpanded);target.setAttribute('aria-pressed',String(terminalChartExpanded));requestAnimationFrame(()=>chart?.requestDraw?.());}else renderTerminal();break;}case'terminal-chart-data':{const details=el('.chart-data',root);if(details){details.open=!details.open;syncChartDataTable(details);details.scrollIntoView({block:'nearest'});}break;}case'close-dialog':closeDialog();break;case'login':case'signup':case'forgot':switchAuthMode(action);break;case'pricing':persistIntent();location.assign(productHref('pricing'));break;case'account':await accountPage();break;case'billing':await accountPage('billing');break;case'workspace':{const destination=accountWorkspace();location.assign(productHref(destination));break;}case'logout':await post('logout');sessionExpired=false;authDraft={email:'',name:''};clearPrivateWorkspace();if(isTerminal()){terminalMode='provider';renderTerminal();}authScreen('login');break;case'verification':verificationScreen();break;case'check-verified':await refreshSnapshot();if(user()?.emailVerified)await continueIntent();else notify(L('Verification has not been confirmed yet. Use the email link first.','Bekreftelse er ikke registrert ennå. Bruk e-postlenken først.'));break;case'resend':await post('product-resend');notify(L('A new verification email has been requested. Check your inbox.','En ny bekreftelsespost er bestilt. Se i innboksen.'));break;case'interval':selectPricingInterval(target.dataset.value==='year'?'year':'month');break;case'pricing-billing':openPricingBilling();break;case'choose-plan':intent={tier:target.dataset.tier,interval:intent.interval,locale,returnPath:path(target.dataset.tier==='pro'?'terminal':'portfolio')};persistIntent();if(user()){await post('product-select-plan',intent);await refreshSnapshot();await accountPage('billing');}else location.assign(hrefIntent('portfolio',canRegister()?'signup':'login',intent));break;case'checkout':await checkout();break;case'portal':{const result=await postBilling('product-portal');if(!result)break;const url=safeWebUrl(result.url);if(!url)throw{code:'PORTAL_UNAVAILABLE'};location.assign(url);break;}case'refresh-billing':await post('product-refresh');await refreshSnapshot();if(new URLSearchParams(location.search).get('billing')==='pending'&&paid())history.replaceState(null,'',location.pathname);await refreshWorkspace();notify(L('Subscription status updated.','Abonnementsstatus oppdatert.'));break;case'cancel-plan':confirmCancellation();break;case'resume':if(!await postBilling('product-resume'))break;await refreshSnapshot();accountPage('billing');break;case'sessions':await loadSessions();break;case'revoke-session':case'revoke-all':{const result=await post('product-revoke',action==='revoke-all'?{all:true}:{sessionId:target.dataset.id});if(result.signInRequired){clearPrivateWorkspace();authScreen('login');}else await loadSessions();break;}case'mfa-enroll':mfaEnroll();break;case'finish-mfa':closeDialog();await accountPage();break;case'mfa-disable':disableMfa();break;case'stepup':stepUp(target.dataset.scope||'security');break;case'new-portfolio':if(!paid())await accountPage('billing');else newPortfolio();break;case'opening':openLedger('opening_position');break;case'transaction':openLedger('buy');break;case'cash-transaction':openLedger(target.dataset.kind);break;case'trade-transaction':openLedger('buy',null,target.dataset.instrument);break;case'ledger-kind':openLedger(target.dataset.kind,null,target.dataset.instrument);break;case'correct-transaction':openLedger('buy',target.dataset.id);break;case'void-transaction':voidTransaction(target.dataset.id);break;case'valuation':manualValuation(target.dataset.instrument);break;case'portfolio-view':
  view=target.dataset.view;
  portfolioPage();
  root.querySelector('.p-toolbar [data-product="portfolio-view"][aria-pressed="true"]')?.focus();
  break;case'refresh-portfolio':await loadPortfolio();await loadContext();portfolioPage();break;case'export-portfolio':await exportRecords();break;case'export-legacy':await exportRecords(true);break;case'instrument-search':await searchInstruments();break;case'instrument-select':{const instrument=instrumentResults[Number(target.dataset.index)];if(!instrument)break;if(el('#ledger-form',dialog)){const form=el('#ledger-form',dialog);for(const [key,value]of Object.entries({instrumentId:instrument.id,symbol:instrument.symbol,instrumentName:instrument.name,venue:instrument.venue,currency:instrument.currency,assetType:instrument.assetType}))if(form.elements[key])form.elements[key].value=value;selectedInstrument=instrument;el('#instrument-results',dialog).innerHTML=`<p class="p-notice">${L('Selected','Valgt')}: ${esc(instrument.name)} · ${esc(instrument.venue)} · ${esc(instrument.currency)}</p>`;}else if(isTerminal()){if(dialog.open)closeDialog();await selectMarket(instrument);}else{selectedInstrument=instrument;newsSymbol=instrument.symbol;await loadContext();portfolioPage();}break;}case'market-select':{overviewAssetKind='stock';const instrument=terminalMode==='sample'?(sampleState?.catalog||[]).find(item=>item.symbol===target.dataset.instrument):watchlist.find(item=>item.id===target.dataset.instrument)||watchlistFromIds([target.dataset.instrument])[0];if(instrument)await selectMarket({...instrument,id:instrument.id||instrument.symbol});break;}case'watchlist-add':case'watchlist-remove':if(selectedInstrument||target.dataset.instrument){await post('product-watchlist',{type:action==='watchlist-add'?'add':'remove',instrumentId:target.dataset.instrument||selectedInstrument.id});if(isTerminal()){await loadTerminalData();renderTerminal();}else{await loadWatchlist();portfolioPage();}}break;case'mode-provider':if(selectedInstrument)terminalSelections[terminalMode]={...selectedInstrument};terminalMode='provider';marketData=null;selectedInstrument=terminalSelections.provider||watchlist[0]||null;if(user()){await loadTerminalData();if(terminalSelections.provider&&selectedInstrument?.id!==terminalSelections.provider.id)await selectMarket(terminalSelections.provider);}renderTerminal();break;case'mode-sample':await openTerminalSample(target);break;case'product-timeframe':resolution=target.dataset.resolution;if(terminalMode==='sample'){if(!refreshSampleChart())renderTerminal();}else if(selectedInstrument)await selectMarket(selectedInstrument);else renderTerminal();break;case'tick-rate':{const ms=Number(target.dataset.rate);if([1000,2000,5000].includes(ms)){tickRateMs=ms;try{localStorage.setItem('nortivo.terminal.tickRateMs',String(ms));}catch{}rescheduleFastTick?.();for(const btn of root.querySelectorAll('[data-product="tick-rate"]')){const active=Number(btn.dataset.rate)===ms;btn.classList.toggle('selected',active);btn.setAttribute('aria-pressed',String(active));}for(const btn of root.querySelectorAll('[data-product="cycle-tick-rate"]'))btn.textContent=`${ms/1000}s ${L('tick','takt')}`;syncOptionsVisualSelection();}break;}case'integration-status':integrationStatus();break;case'admin-probe':await post('product-health-probe',{services:['market','strategy','news','calendar']});await refreshSnapshot();integrationStatus();break;case'admin-probe-ai':await post('product-health-probe',{services:['ai']});await refreshSnapshot();integrationStatus();break;case'admin-health':{const health=await api('product-health');showDialog(L('Owner operational health','Driftsstatus for eieren'),`<pre class="p-key">${esc(JSON.stringify(health,null,2))}</pre>`);break;}case'refresh-terminal':await refreshWorkspace();break;case'focus-ai':if(isTerminal()){terminalView='research';renderTerminal();}el('#product-ai-form textarea')?.focus();(el('#product-ai-form')||el('.pt-screen-head',root))?.scrollIntoView({block:'nearest'});break;case'broker':if(dialog?.open&&el('.pt-broker-sheet',dialog))lastSheetDir='back';brokerPage();break;case'broker-select':if(dialog?.open&&el('.pt-bh-shell',dialog))lastSheetDir='forward';openBrokerSheet(target.dataset.brokerId,Number(target.dataset.methodIdx||0));break;case'broker-sheet-method':openBrokerSheet(target.dataset.brokerId,Number(target.dataset.methodIdx||0),{focusTab:true});break;case'broker-sheet-csv-pick':{el('#pt-sheet-csv-file',dialog)?.click();break;}case'broker-cdp-file-pick':{el('#pt-cdp-json-file',dialog)?.click();break;}case'broker-bridge-tab':{const nextTab=target.dataset.btab;if(['cf','node','spec'].includes(nextTab)){activeBridgeTab=nextTab;for(const b of dialog.querySelectorAll('[data-product="broker-bridge-tab"]')){const on=b.dataset.btab===nextTab;b.classList.toggle('is-active',on);b.setAttribute('aria-selected',String(on));}const pre=el('#pt-bridge-code',dialog);const secVal=el('#direct-broker-form [name=sharedSecret]',dialog)?.value||'';if(pre)pre.textContent=brokerBridgeSnippet(nextTab,secVal);}break;}case'broker-bridge-copy':{const pre=el('#pt-bridge-code',dialog);if(pre?.textContent){try{await navigator.clipboard.writeText(pre.textContent);const orig=target.textContent;target.textContent=L('Copied ✓','Kopiert ✓');setTimeout(()=>{if(target.isConnected)target.textContent=orig;},1600);notify(L('Copied Bridge starter code to clipboard.','Kopierte bro-startkoden til utklippstavlen.'),'success');}catch{notify(L('Select and copy the code block manually.','Merk og kopier kodeblokken manuelt.'),'warn');}}break;}case'broker-gen-secret':{const inp=el('#direct-broker-form [name=sharedSecret]',dialog);if(inp&&globalThis.crypto?.getRandomValues){const bytes=new Uint8Array(32);crypto.getRandomValues(bytes);const hex=[...bytes].map(b=>b.toString(16).padStart(2,'0')).join('');inp.value=hex;inp.type='text';const eye=inp.parentElement?.querySelector?.('[data-product="show-password"]');if(eye){eye.textContent=L('Hide','Skjul');eye.setAttribute('aria-pressed','true');}inp.dispatchEvent(new Event('input',{bubbles:true}));try{await navigator.clipboard.writeText(hex);notify(L('Generated & copied 32-byte HMAC signing secret.','Genererte og kopierte 32-byte HMAC-nøkkel.'),'success');}catch{notify(L('Generated 32-byte HMAC signing secret.','Genererte 32-byte HMAC-nøkkel.'),'success');}}break;}case'broker-copy-secret':{const inp=el('#direct-broker-form [name=sharedSecret]',dialog);if(inp?.value){try{await navigator.clipboard.writeText(inp.value);notify(L('Copied signing secret to clipboard.','Kopierte signeringsnøkkelen.'),'success');}catch{notify(L('Copy the secret from the field.','Kopier nøkkelen fra feltet.'),'warn');}}else notify(L('Generate or enter a secret first.','Lag eller skriv inn en nøkkel først.'),'warn');break;}case'broker-gen-ed25519':{try{const kp=await generateEd25519KeypairForBroker(target.dataset.provider||'robinhood_crypto');const privEl=el('#direct-broker-form [name=privateKey], #direct-broker-form [name=privateKeyPem]',dialog);if(privEl){privEl.value=kp.privateValue;privEl.dispatchEvent(new Event('input',{bubbles:true}));}const out=el('[data-ed25519-out]',dialog),pubEl=el('[data-ed25519-pub]',dialog);if(pubEl)pubEl.textContent=kp.publicKeyB64;if(out)out.classList.remove('is-hidden');try{await navigator.clipboard.writeText(kp.publicKeyB64);notify(L('Generated Ed25519 keypair! Public Key copied — paste it into your broker.','Ed25519-nøkkelpar opprettet! Offentlig nøkkel kopiert — lim inn hos megleren.'),'success');}catch{notify(L('Generated Ed25519 keypair! Copy the Public Key below into your broker.','Ed25519-nøkkelpar opprettet! Kopier offentlig nøkkel under til megleren.'),'success');}}catch(e){notify(e?.message||L('Could not generate Ed25519 keypair in this browser.','Kunne ikke generere Ed25519-nøkkelpar i denne nettleseren.'),'warn');}break;}case'broker-copy-pub':{const pubEl=el('[data-ed25519-pub]',dialog);if(pubEl?.textContent){try{await navigator.clipboard.writeText(pubEl.textContent);notify(L('Public Key copied to clipboard.','Offentlig nøkkel kopiert.'),'success');}catch{notify(L('Select and copy the Public Key text.','Merk og kopier offentlig nøkkel.'),'warn');}}break;}case'broker-success-holdings':{closeDialog();terminalView='overview';renderTerminal();applyOverviewDock('desk');break;}case'broker-success-trade':{const connId=target.dataset.conn||currentConnection()?.id;closeDialog();if(connId)brokerOrder(false,{connectionId:connId,side:'buy'});else{terminalView='trade';renderTerminal();}break;}case'broker-search-clear':{brokerSearchQuery='';const inp=el('#pt-broker-search',dialog);if(inp){inp.value='';inp.focus();}target.remove();const hub=el('.pt-broker-hub',dialog);const resBox=hub&&el('.pt-broker-results',hub);if(resBox)resBox.innerHTML=brokerResultsMarkup(hub.dataset.ctx||'modal');break;}case'broker-us-toggle':{brokerUsOnly=!brokerUsOnly;target.classList.toggle('is-active',brokerUsOnly);target.setAttribute('aria-pressed',String(brokerUsOnly));const hub=el('.pt-broker-hub',dialog);const resBox=hub&&el('.pt-broker-results',hub);if(resBox)resBox.innerHTML=brokerResultsMarkup(hub.dataset.ctx||'modal');break;}case'broker-filter':{brokerCategoryFilter=target.dataset.cat||'stocks';const hub=el('.pt-broker-hub',dialog);if(hub){const ctx=hub.dataset.ctx||target.dataset.ctx||'modal';for(const btn of hub.querySelectorAll('.pt-bh-tab')){const active=btn.dataset.cat===brokerCategoryFilter;btn.classList.toggle('is-active',active);btn.setAttribute('aria-selected',String(active));btn.tabIndex=active?0:-1;}const resBox=el('.pt-broker-results',hub);if(resBox)resBox.innerHTML=brokerResultsMarkup(ctx);}else brokerPage();break;}case'direct-broker-form':openDirectBrokerDialog(target.dataset.provider);break;case'broker-quick-trade':brokerOrder(false,{connectionId:target.dataset.conn||currentConnection()?.id,symbol:target.dataset.symbol||undefined,side:target.dataset.side||'buy',quantity:target.dataset.qty||''});break;case'broker-live-cancel':{const connId=target.dataset.conn,ordId=target.dataset.order;if(!connId||!ordId)break;await post('product-broker-cancel',{connectionId:connId,brokerOrderId:ordId});await loadTerminalData();renderTerminal();notify(L('Order cancellation requested at broker.','Ordrekansellering sendt til megleren.'));break;}case'broker-connect':{const result=await post('product-broker-connect',{mode:target.dataset.mode||'paper'}),url=safeWebUrl(result.authorizationUrl);if(!url)throw{code:'BROKER_AUTHORIZATION_REQUIRED'};location.assign(url);break;}case'broker-sync':await post('product-broker-sync',{connectionId:target.dataset.id||currentConnection()?.id});await loadTerminalData();brokerPage();break;case'broker-stop':await post('product-broker-stop',{connectionId:target.dataset.id||currentConnection()?.id});await loadTerminalData();if(dialog.open)closeDialog();renderTerminal();notify(L('New automated entries stopped. Existing orders and protective stops remain at the broker.','Nye automatiske innganger er stanset. Eksisterende ordrer og beskyttelsesordrer er fortsatt hos megleren.'));break;case'broker-disconnect':disconnectBroker(target.dataset.id);break;case'risk-limits':accountRiskForm();break;case'request-deletion':requestDeletion();break;case'new-strategy':strategyForm();break;case'edit-strategy':strategyForm(target.dataset.id);break;case'automation-consent':automationConsent();break;case'broker-order':brokerOrder(false);break;case'reduce-order':brokerOrder(true);break;case'edit-broker-order':brokerOrder(brokerOrderDraft.reduceOnly,brokerOrderDraft);break;case'cancel-order':cancelBrokerOrder(target.dataset.id);break;case'refresh-orders':{const result=await api('product-broker-orders');orderIntents=result.intents||[];renderTerminal();break;}case'holding-context':{const instrument=(summary?.holdings||[]).find(item=>item.instrument.id===target.dataset.instrument)?.instrument||watchlist.find(item=>item.id===target.dataset.instrument);if(instrument){selectedInstrument=instrument;newsSymbol=instrument.symbol;await loadContext();portfolioPage();}break;}case'reminders-list':showDialog(L('In-app reminders','Påminnelser i appen'),remindersPanel());break;case'news-full':fullNews();break;case'calendar-full':fullCalendar();break;case'add-reminder':await post('product-reminders',{type:'add',eventId:target.dataset.id,leadMinutes:5});await loadReminders();if(dialog.open)fullCalendar();else renderWorkspace();notify(L('Reminder saved. Keep this tab open for in-app delivery.','Påminnelsen er lagret. Hold fanen åpen for varsling i appen.'));break;case'remove-reminder':await post('product-reminders',{type:'remove',eventId:target.dataset.id});await loadReminders();fullCalendar();break;case'backtest':backtestForm();break;case'scan':scanForm();break;case'retry-product':location.reload();break;}}catch(error){const node=el('[data-error]',dialog.open?dialog:root)||el('[data-account-error]');if(node)node.textContent=errorText(error);notify(errorText(error));}finally{if(ownsLock)operationBusy=false;}});dialog.addEventListener('input',event=>{if(event.target?.id==='pt-broker-search'){brokerSearchQuery=event.target.value||'';const wrap=event.target.closest('.pt-bh-search-wrap');const clr=wrap&&el('.pt-bh-clear',wrap);if(brokerSearchQuery&&!clr&&wrap)wrap.insertAdjacentHTML('beforeend',`<button type="button" class="pt-bh-clear" data-product="broker-search-clear" aria-label="${L('Clear search','Tøm søk')}">${terminalIcon('x')}</button>`);else if(!brokerSearchQuery&&clr)clr.remove();const hub=event.target.closest('.pt-broker-hub');const resBox=hub&&el('.pt-broker-results',hub);if(resBox)resBox.innerHTML=brokerResultsMarkup(hub.dataset.ctx||'modal');}});dialog.addEventListener('keydown',event=>{const tab=event.target?.closest?.('[role="tab"]');if(!tab)return;const list=tab.closest('[role="tablist"]');if(!list)return;const tabs=[...list.querySelectorAll('[role="tab"]')];const i=tabs.indexOf(tab);let next=-1;if(event.key==='ArrowRight')next=(i+1)%tabs.length;else if(event.key==='ArrowLeft')next=(i-1+tabs.length)%tabs.length;else if(event.key==='Home')next=0;else if(event.key==='End')next=tabs.length-1;if(next>=0){event.preventDefault();tabs[next].focus();tabs[next].click();}});dialog.addEventListener('close',()=>{if(dialog.open)return;if(el('.pt-onboard-modal',dialog))markOnboardingDone();if(el('.pt-bh-shell',dialog)||el('.pt-broker-sheet',dialog)){brokerSearchQuery='';brokerUsOnly=false;}if(terminalAuthOpen){terminalAuthOpen=false;surface='workspace';dialog.classList.remove('pt-terminal-auth');}dialog.innerHTML='';if(lastDialogTrigger?.isConnected)lastDialogTrigger.focus();if(isTerminal())mountChart();});}
function disconnectBroker(connectionId){showDialog(L('Disconnect brokerage access?','Koble fra meglertilgangen?'),`<p>${L('This stops new automation and erases Nortivo’s stored access. Existing positions, orders and protective stops remain at the broker. Revoke the app grant directly at the broker as well.','Dette stanser ny automatisering og sletter Nortivos lagrede tilgang. Eksisterende posisjoner, ordrer og beskyttelsesordrer forblir hos megleren. Trekk også tilbake apptilgangen direkte hos megleren.')}</p><form id="disconnect-form">${formActions(L('Disconnect stored access','Koble fra lagret tilgang'))}</form>`);const id=requestId();bindForm('#disconnect-form',async()=>{await api('product-broker-disconnect',{method:'POST',body:{requestId:id,connectionId}});await loadTerminalData();closeDialog();renderTerminal();},{scope:dialog});}
function cancelBrokerOrder(intentId){showDialog(L('Request order cancellation','Be om ordrekansellering'),`<p>${L('The broker may fill an order before cancellation is confirmed. Refresh the original order status. Protective orders are not cancelled automatically by stopping automation.','Megleren kan utføre en ordre før kansellering er bekreftet. Oppdater den opprinnelige ordrestatusen. Beskyttelsesordrer kanselleres ikke automatisk når automatisering stanses.')}</p><form id="cancel-order-form">${formActions(L('Request cancellation','Be om kansellering'))}</form>`);const id=requestId();bindForm('#cancel-order-form',async()=>{await api('product-broker-cancel',{method:'POST',body:{requestId:id,intentId}});await loadTerminalData();closeDialog();renderTerminal();},{scope:dialog});}
function accountRiskForm(){const connection=currentConnection();if(!connection)return;showDialog(L('Account risk limits','Kontorisikogrenser'),`<p><strong>${esc(connection.accountLabel)} · ${esc(connection.mode)}</strong></p><p class="p-muted">${L('Saving limits does not enable automation. New risk-increasing orders are checked against these limits and provider freshness.','Lagring av grenser aktiverer ikke automatisering. Nye ordrer som øker risiko, kontrolleres mot disse grensene og dataenes aktualitet.')}</p><form id="account-risk-form" class="p-form"><div class="p-fields">${field(L('Maximum order notional (USD)','Maksimalt ordrebeløp (USD)'),'maxOrderNotional',connection.risk?.maxOrderNotional||'','text','inputmode="decimal" required')}${field(L('Maximum position notional (USD)','Maksimalt posisjonsbeløp (USD)'),'maxPositionNotional',connection.risk?.maxPositionNotional||'','text','inputmode="decimal" required')}${field(L('Daily loss limit (USD)','Daglig tapsgrense (USD)'),'maxDailyLoss',connection.risk?.maxDailyLoss||'','text','inputmode="decimal" required')}${field(L('Maximum orders per day','Maksimalt antall ordrer per dag'),'maxOrdersPerDay',connection.risk?.maxOrdersPerDay||'','number','min="1" max="100" required')}</div>${formActions(L('Save limits with automation stopped','Lagre grenser med automatisering stanset'))}</form>`);const id=requestId(),expectedAutomationRevision=connection.automationRevision??0;bindForm('#account-risk-form',async data=>{await api('product-broker-consent',{method:'POST',body:{requestId:id,connectionId:connection.id,expectedAutomationRevision,automationEnabled:false,risk:{maxOrderNotional:data.maxOrderNotional,maxPositionNotional:data.maxPositionNotional,maxDailyLoss:data.maxDailyLoss,maxOrdersPerDay:Number(data.maxOrdersPerDay)}}});await loadTerminalData();closeDialog();renderTerminal();},{scope:dialog});}
function requestDeletion(){showDialog(L('Request account deletion','Be om kontosletting'),`<p class="p-notice warning">${L('This records a deletion request and stops new risk-increasing access. Billing and broker connections must be resolved before records are deleted. Existing orders and protective stops remain at the broker. Export the records you need first.','Dette registrerer en sletteforespørsel og stanser ny tilgang som øker risiko. Betaling og meglertilkoblinger må håndteres før registreringer slettes. Eksisterende ordrer og beskyttelsesordrer forblir hos megleren. Eksporter registreringene du trenger først.')}</p><form id="deletion-request-form"><label class="p-check"><input type="checkbox" required><span>${L('I want support to resolve my subscription and connections before deleting this account.','Jeg ønsker at kundestøtte håndterer abonnementet og tilkoblingene før kontoen slettes.')}</span></label>${formActions(L('Record deletion request','Registrer sletteforespørselen'))}</form>`);const id=requestId();bindForm('#deletion-request-form',async()=>{await api('product-deletion-request',{method:'POST',body:{requestId:id}});await refreshSnapshot();closeDialog();await accountPage();notify(L('Deletion request recorded. Billing and broker review are required before deletion.','Sletteforespørselen er registrert. Betaling og megler må gjennomgås før sletting.'));},{scope:dialog});}
function openAuthCallback(){
  const fragment=new URLSearchParams(location.hash.slice(1));
  const kind=fragment.has('verify')?'verify':fragment.has('reset')?'reset':null;
  if(!kind)return false;
  callback={kind,token:fragment.get(kind)};
  history.replaceState(null,'',location.pathname+location.search);
  if(dialog?.open)closeDialog();
  authScreen(kind);
  return true;
}
export async function startProduct({entryResponse}={}){
  root=el('#app');if(!root)return false;
  const terminal=isTerminal();
  let accountRead;
  try{
    if(terminal){
      const entry=await api('product-entry',{entryResponse});
      if(entry.capabilities?.productEnabled!==true)return false;
      catalog={productEnabled:true,capabilities:entry.capabilities};
      terminalSessionKind=entry.sessionKind;
      accountRead={data:entry.product,csrfToken:entry.csrfToken||null};
    }else{
      accountRead=api('product-entry').then(entry=>({data:entry.product,csrfToken:entry.csrfToken||null}),error=>({error}));
      catalog=await api('product-plans');
    }
  }
  catch(error){
    if(['PRODUCT_DISABLED','NOT_FOUND'].includes(error.code)&&terminal)return false;
    catalog={productEnabled:false,ready:false};
    if(error.status!==404){document.body.classList.add('product-app');root.innerHTML=`<main class="p-shell"><section class="p-auth p-panel"><div class="p-panel-body"><h1>${L('The workspace could not connect','Arbeidsområdet kunne ikke koble til')}</h1><p class="p-error">${esc(errorText(error))}</p><button type="button" data-product="retry-product">${L('Refresh page','Oppdater siden')}</button></div></section></main>`;root.querySelector('[data-product=retry-product]')?.addEventListener('click',()=>location.reload());return true;}
  }
  document.body.classList.add('product-app');root.classList.add('product-app');dialog=document.createElement('dialog');dialog.className='p-dialog';document.body.append(dialog);bindEvents();
  const result=await accountRead;
  if(result.data){snapshot=result.data;session={user:snapshot.user,csrfToken:snapshot.csrfToken,product:snapshot};guestCsrfToken=null;}
  else{if(result.error&&result.error.status!==401)notify(errorText(result.error));session=null;snapshot=null;guestCsrfToken=result.csrfToken||null;}
  globalThis.addEventListener?.('hashchange',openAuthCallback);
  if(openAuthCallback())return true;
  if(/\/pricing\//.test(location.pathname)){renderPricing();return true;}
  const query=new URLSearchParams(location.search),requestedTab=query.get('tab');
  if(!user()&&['account','billing','security'].includes(requestedTab)){authScreen('login');return true;}
  if(query.has('auth')){if(user())await continueIntent();else authScreen(['signup','forgot'].includes(query.get('auth'))?query.get('auth'):'login');return true;}
  if(user()&&['account','billing','security'].includes(requestedTab)){await accountPage(requestedTab==='billing'?'billing':'account');return true;}
  if(isTerminal()){
    brokerStatus=snapshot?.broker||null;
    if(user()&&pro()&&terminalMode==='provider'&&!selectedInstrument){
      const restored=readLastInstrument();
      if(restored){
        selectedInstrument=restored;
        terminalSelections.provider={...restored};
        const savedBars=readSessionChartCache(`stock|${restored.id}|${resolution}`);
        if(savedBars){
          marketData=savedBars;
          marketReadCache.set(marketReadKey(restored.id,resolution),{data:savedBars,receivedAt:Date.now()-MARKET_READ_TTL-100});
        }
      }
    }
    renderWorkspace();
    if(user()){void loadTerminalReport();void loadTerminalData({initial:true});}
  }else{
    if(user()){try{await loadPortfolio();await Promise.all([loadContext(),loadWatchlist()]);}catch(error){notify(errorText(error));}}
    renderWorkspace();
  }
  if(query.get('billing')==='pending'&&user()){let checks=0;const timer=setInterval(async()=>{if(++checks>6||document.hidden){clearInterval(timer);return;}try{await post('product-refresh');await refreshSnapshot();if(paid()){clearInterval(timer);history.replaceState(null,'',location.pathname);await refreshWorkspace();}}catch{clearInterval(timer);}},5000);}
  return true;
}

function publicAccountEntry(){return surface==='auth'&&!user()&&!isTerminal();}
function productSwitcher(active){
  const label=publicAccountEntry()?L('Nortivo account','Nortivo-konto'):active==='pricing'?L('Plans & pricing','Abonnement'):active==='terminal'?'Terminal Pro':L('Portfolio','Portefølje');
  return `<details class="pt-system"><summary>${label} ${terminalIcon('chevron-down')}</summary>
    <nav aria-label="${L('Nortivo products','Nortivo-produkter')}">
      <a href="/${locale}/">Nortivo Invest</a>
      <a href="${productHref('portfolio',{tier:'portfolio',returnPath:path('portfolio')})}" ${active==='portfolio'&&!publicAccountEntry()?'aria-current="page"':''}>${L('Portfolio','Portefølje')}</a>
      <a href="${productHref('terminal',{tier:'pro',returnPath:path('terminal')})}" ${active==='terminal'?'aria-current="page"':''}>Terminal Pro</a>
      <a href="${siteOrigin('security')}${path('live-markets')}">${L('Live Markets','Markeder')}</a>
      <a href="${productHref('pricing')}" ${active==='pricing'?'aria-current="page"':''}>${L('Plans & pricing','Abonnementer og priser')}</a>
      ${marketFamilyLinks()}<a href="${companyPath('support')}">${L('Support','Kundestøtte')}</a>
      ${button(locale==='nb'?'English':'Norsk','language')}
    </nav></details>`;
}

function destroyChart(){if(splitChart){splitChart.destroy();splitChart=null;}if(chart){const state=chart.getViewState?.();if(state&&chartViewKey)chartViews.set(chartViewKey,state);chart.destroy();chart=null;}chartViewKey=null;}

function chartCacheKey(){return (terminalView==='crypto'||(terminalView==='overview'&&overviewAssetKind==='crypto'))?`crypto|${cryptoSelectedPair}|${cryptoResolution}`:`${terminalMode}|${selectedInstrument?.id||selectedInstrument?.symbol||''}|${resolution}`;}

function terminalAccountSummary(){const sample=terminalMode==='sample',c=currentConnection(),a=sampleState?.account,b=c?.balances;return `<div class="pt-account-summary pt-context"><span><span class="muted">${sample?L('Sample account','Eksempelkonto'):L('Account','Konto')}</span> <strong>${sample&&a?money(String(a.equityMinor/100),'USD'):b?.equity!==undefined?money(b.equity,b.currency):esc(c?.accountLabel||L('Not connected','Ikke tilkoblet'))}</strong></span>${selectedInstrument?`<span><strong>${esc(selectedInstrument.symbol)}</strong> <span class="muted">${esc(selectedInstrument.venue||'')} · ${esc(selectedInstrument.currency||'USD')} · ${resolution}</span></span>`:''}<span class="muted">${sample?`${L('Fixed replay','Fast avspilling')} · ${date(sampleState?.replay?.asOf)}`:c?`${L('Last sync','Sist synkronisert')} · ${date(c.lastSyncAt)}`:L('Connect an account to see balances','Koble til en konto for å se saldoer')}</span></div>`;}

function terminalScreen(title,description,body,actions=''){return `<div class="pt-page"><header class="pt-screen-head"><div><h1>${title}</h1><p>${description}</p></div>${actions?`<div class="pt-screen-actions">${actions}</div>`:''}</header>${body}</div>`;}

function terminalResearchContext() {
  const sample = terminalMode === 'sample';
  const market = sample ? chartMarket() : marketData;
  const quote = market?.quote;
  const filing = researchFilingCompany();
  const stats = chartStatistics({sample, market, resolution});
  const source = sample ? L('Fictional sample replay','Fiktiv eksempelavspilling') : quote?.source || market?.source;
  const currency = quote?.currency || market?.currency;
  const price = value => new Intl.NumberFormat(locale === 'nb' ? 'nb-NO' : 'en-US', {
    minimumFractionDigits: 2, maximumFractionDigits: 8,
  }).format(value);
  const filingUrl = filing ? `${siteOrigin('invest')}${path('research')}?symbol=${encodeURIComponent(filing.symbol)}` : null;
  return panel(L('Research context','Analysegrunnlag'), `
    <dl class="p-detail">
      <div><dt>${L('Instrument','Instrument')}</dt><dd>${esc(selectedInstrument?.symbol || L('None selected','Ingen valgt'))}</dd></div>
      <div><dt>${L('Interval','Intervall')}</dt><dd>${esc(resolution)}</dd></div>
      <div><dt>${L('Chart source','Grafkilde')}</dt><dd>${esc(source || L('Not available','Ikke tilgjengelig'))}</dd></div>
      <div><dt>${L('Quote time','Tidspunkt for kurs')}</dt><dd>${date(quote?.asOf)}${!sample && quote?.freshness ? ` · ${esc(stateLabel(quote.freshness))}` : ''}</dd></div>
    </dl>
    ${stats ? `
      <h3>${L('Chart statistics','Grafstatistikk')}</h3>
      <p class="p-meta">${stats.count} ${L('candles','kurspunkter')} · ${date(stats.from)} – ${date(stats.through)}</p>
      <dl class="p-detail">
        <div><dt>${L('First open to last close','Første åpning til siste sluttkurs')}</dt><dd>${stats.changePercent > 0 ? '+' : ''}${terminalPercent(stats.changePercent)}%</dd></div>
        <div><dt>${L('Low to high','Laveste til høyeste kurs')}</dt><dd>${price(stats.low)} – ${price(stats.high)} ${esc(currency || '')}</dd></div>
        <div><dt>${L('20-candle average close','Gjennomsnitt av 20 sluttkurser')}</dt><dd>${stats.sma20 == null ? L('Fewer than 20 candles','Færre enn 20 kurspunkter') : `${price(stats.sma20)} ${esc(currency || '')}`}</dd></div>
      </dl>
      ${stats.excludedNewest ? `<p class="p-meta">${L('The newest candle is excluded until its close is confirmed.','Det nyeste kurspunktet er utelatt til sluttkursen er bekreftet.')}</p>` : ''}
      ${!sample && quote?.coverage ? `<p class="p-source">${esc(quote.coverage)}</p>` : ''}
    ` : `<p class="p-meta">${L('No completed candles are available for this interval.','Ingen fullførte kurspunkter er tilgjengelige for dette intervallet.')}</p>`}
    ${filingUrl ? `<p class="p-source"><a href="${esc(filingUrl)}">${L('Open filed results for','Åpne innrapporterte resultater for')} ${esc(filing.symbol)}</a> · SEC EDGAR</p>` : ''}
  `);
}

function terminalPositionsPanel(sample=false){const snap=holdingsSnapshot(),rows=sample?snap.stockRows:snap.all;return panel(sample?L('Virtual positions','Virtuelle posisjoner'):L('Live holdings · Stocks & Crypto','Direkte beholdning · Aksjer og krypto'),rows.length?`${holdingsAllocationSvg(rows,snap.cashUsd)}<div class="pt-h-list pt-h-list-trade">${rows.map(r=>holdingPositionCard(r,snap.totalVal,sample)).join('')}</div>`:`<div class="pt-empty"><h3>${L('No open positions yet','Ingen åpne posisjoner ennå')}</h3><p>${sample?L('This replay snapshot contains no open virtual positions.','Dette avspillingsbildet inneholder ingen åpne virtuelle posisjoner.'):L('Deploy from your $100k paper crypto wallet or connect a broker to see live position cards and P&L here.','Bruk papirlommeboken på $100k eller koble til en megler for å se direkte posisjonskort og P&L her.')}</p></div>`);}

function terminalStrategiesPanel(){return panel(L('Saved strategies','Lagrede strategier'),`<p class="p-meta">${L('Define the instrument, rule periods and order size. Saving a strategy does not start a bot.','Angi instrument, regelperioder og ordrestørrelse. Lagring av en strategi starter ikke en robot.')}</p>${strategies.length?`<ul class="p-list">${strategies.map(s=>`<li><div class="p-actions"><strong>${esc(s.name)}</strong><span class="p-status">${s.enabled?L('Enabled','Aktivert'):L('Disabled','Deaktivert')}</span></div><dl class="p-detail"><div><dt>${L('Instrument','Instrument')}</dt><dd>${esc(s.instrumentId)}</dd></div><div><dt>${L('Rule','Regel')}</dt><dd>SMA ${esc(s.fast)} / ${esc(s.slow)}</dd></div><div><dt>${L('Version','Versjon')}</dt><dd>${esc(s.version)}</dd></div></dl>${button(L('Edit strategy','Rediger strategi'),'edit-strategy','',`data-id="${esc(s.id)}" ${!pro()?'disabled':''}`)}</li>`).join('')}</ul>`:`<div class="pt-empty"><h3>${L('Define your first strategy','Definer den første strategien din')}</h3><p>${L('Start with a supported moving-average rule, then use Research to test its assumptions.','Start med en støttet regel for glidende gjennomsnitt, og bruk Analyse til å teste forutsetningene.')}</p></div>`}<div class="p-actions">${button(L('New strategy','Ny strategi'),'new-strategy','p-primary',!pro()?'disabled':'')}${terminalButton(L('Open Research','Åpne Analyse'),'terminal-view','file-search','',`data-view="research"`)}</div>`);}

function terminalAnalyticsPanel(sample=false){
  const holdingsSnap=holdingsSnapshot();
  const diagHoldings=sample?(sampleState?.positions||[]).map(p=>({symbol:p.symbol,value:(p.marketValueMinor??0)/100,assetClass:'stock'})):holdingsSnap.all.map(r=>({symbol:r.symbol,value:r.value,assetClass:r.kind==='crypto'?'crypto':'stock'}));
  const diagCash=sample?(sampleState?.account?.cashMinor??10000000)/100:holdingsSnap.cashUsd;
  const diagClosed=sample?(sampleState?.closedTrades||[]):[...(cryptoBotState?.closedTrades||[])];
  const qDiag=computePortfolioQuantDiagnostics(diagHoldings,diagCash,diagClosed);
  const stressList=runPortfolioStressTests(diagHoldings,diagCash);
  const stressBlock=`<div class="pt-quant-diag">
    <div class="pt-qd-head"><strong>${L('Portfolio Risk & 4-Scenario Stress Tester','Porteføljerisiko og stresstest (4 scenarioer)')}</strong><span class="badge">${L('95% 1D VaR','95 % 1D VaR')}: ${money(qDiag.var95Usd.toFixed(0),'USD')} (${qDiag.var95Pct.toFixed(2)}%)</span></div>
    <div class="pt-qd-kpis number">
      <div><span>${L('Total Equity','Total egenkapital')}</span><strong>${money(qDiag.totalEquity.toFixed(0),'USD')}</strong></div>
      <div><span>${L('Invested','Investert')}</span><strong>${qDiag.investedPct.toFixed(1)}%</strong></div>
      <div><span>${L('Top Position','Største posisjon')}</span><strong>${esc(qDiag.maxPosSym)} (${qDiag.concentrationPct.toFixed(1)}%)</strong></div>
      <div><span>${L('Est. Daily Vol','Est. daglig vol.')}</span><strong>${qDiag.portDailyVolPct.toFixed(2)}%</strong></div>
    </div>
    <div class="pt-stress-grid number">
      ${stressList.map(s=>`<div class="pt-stress-card">
        <div class="pt-stress-name"><strong>${esc(s.name)}</strong><small>${esc(s.detail)}</small></div>
        <div class="pt-stress-val ${s.impactUsd>0?'positive':s.impactUsd<0?'negative':'muted'}">${s.impactUsd>0?'+':''}${money(s.impactUsd.toFixed(0),'USD')} <em>(${s.impactPct>0?'+':''}${s.impactPct.toFixed(2)}%)</em></div>
      </div>`).join('')}
    </div>
  </div>`;
  const stressSection=isAdvancedMode()?stressBlock:`<details class="pt-std-adv-fold"><summary>${L('Portfolio Risk & 4-Scenario Stress Tester','Porteføljerisiko og stresstest (4 scenarioer)')}</summary>${stressBlock}</details>`;
  if(sample){
    const a=sampleState?.account,closed=sampleState?.closedTrades||[],metrics=[[L('Closed trades','Lukkede handler'),decimal(a?.completedTrades??0)],[L('Win rate','Treffprosent'),a?.winRate==null?'—':`${decimal(Number(a.winRate).toFixed(1))}%`],[L('Profit factor','Profittfaktor'),a?.profitFactor==null?'—':decimal(Number(a.profitFactor).toFixed(2))],[L('Gross realized profit','Brutto realisert gevinst'),a?money(String(a.grossProfitMinor/100),'USD'):'—'],[L('Gross realized loss','Brutto realisert tap'),a?money(String(a.grossLossMinor/100),'USD'):'—']];
    return panel(L('Account performance','Kontoresultater'),`<dl class="p-detail">${metrics.map(([label,value])=>`<div><dt>${label}</dt><dd class="number">${value}</dd></div>`).join('')}</dl>${stressSection}<p class="p-source">${L('Sample account only','Kun eksempelkonto')} · ${date(a?.metricPeriod?.from)} – ${date(a?.metricPeriod?.to)}</p>${closed.length?`<div class="p-table-wrap" role="region" tabindex="0" aria-label="${L('Scrollable data table','Rullbar datatabell')}"><table><caption>${L('Closed virtual lots','Lukkede virtuelle poster')}</caption><thead><tr><th>${L('Instrument','Instrument')}</th><th>${L('Net result · USD','Nettoresultat · USD')}</th></tr></thead><tbody>${closed.map(t=>`<tr><th scope="row">${esc(t.symbol||'—')}</th><td class="number">${money(String(t.pnlMinor/100),'USD')}</td></tr>`).join('')}</tbody></table></div>`:`<div class="pt-empty"><h3>${L('No closed trades in this replay','Ingen lukkede handler i avspillingen')}</h3><p>${L('Win rate and profit factor remain unavailable until there are enough completed trades.','Treffprosent og profittfaktor forblir utilgjengelige til det finnes nok fullførte handler.')}</p></div>`}<details><summary>${L('Metric definitions','Definisjoner')}</summary><p>${L('Win rate measures profitable closed lots after allocated fees. Profit factor compares total closed-lot profit with total closed-lot loss. Open positions and company history are excluded.','Treffprosent måler lønnsomme lukkede poster etter fordelte gebyrer. Profittfaktor sammenligner samlet gevinst med samlet tap i lukkede poster. Åpne posisjoner og selskapshistorikk er utelatt.')}</p></details>`);
  }
  const botSum=cryptoBotState?.summary||null,spot=cryptoSpotWallet||null,conns=allBrokerConnections(),extBooks=getExternalBrokers();
  const botFills=cryptoBotState?.fills||[],spotFills=spot?.fills||[];
  const totalFills=botFills.length+spotFills.length+orderIntents.length;
  const spotPosVal=(spot?.positions||[]).reduce((s,p)=>s+Number(cryptoQuoteFor(p.pair)?.price||p.avgCostUsd||0)*Number(p.quantity||0),0);
  const spotEq=spot?Number(spot.cashUsd||0)+spotPosVal:100000;
  const extVal=extBooks.reduce((s,e)=>s+(e.book?.pos||[]).reduce((ps,p)=>ps+Number(p.q||0)*Number(p.p||p.c||0),0),0);
  const brokerEq=conns.reduce((s,c)=>s+Number(c.balances?.equity||0),0);
  return panel(L('Multi-Book Analytics & Fills','Flerboks-analyse og utførelser'),`
    <div class="pt-analytics-books">
      <article class="pt-ab-card">
        <div class="pt-ab-head"><strong>${L('Auto Crypto Bot (Paper)','Auto-kryptorobot (Papir)')}</strong><span class="badge ${cryptoBotRunning()?'positive':''}">${cryptoBotRunning()?L('Running','Kjører'):L('Standby','Klar')}</span></div>
        <dl class="p-detail">
          <div><dt>${L('Equity','Egenkapital')}</dt><dd class="number">${botSum?money(botSum.equityUsd.toFixed(2),'USD'):'—'}</dd></div>
          <div><dt>${L('Return / Max DD','Avkastning / Maks fall')}</dt><dd class="number">${botSum?`${botSum.returnPct>=0?'+':''}${terminalPercent(botSum.returnPct)}% / ${terminalPercent(botSum.maxDrawdownPct)}%`:'—'}</dd></div>
          <div><dt>${L('Win Rate / PF','Treff % / PF')}</dt><dd class="number">${botSum?.winRatePct!=null?`${terminalPercent(botSum.winRatePct)}%`:'—'} / ${botSum?.profitFactor!=null?decimal(String(botSum.profitFactor)):'—'}</dd></div>
          <div><dt>${L('Closed trades','Lukkede handler')}</dt><dd class="number">${botSum?.closedTrades??0}</dd></div>
        </dl>
      </article>
      <article class="pt-ab-card">
        <div class="pt-ab-head"><strong>${L('Paper Crypto Spot','Papirkrypto Spot')}</strong><span class="badge">${spotFills.length} ${L('fills','handler')}</span></div>
        <dl class="p-detail">
          <div><dt>${L('Equity','Egenkapital')}</dt><dd class="number">${money(spotEq.toFixed(2),'USD')}</dd></div>
          <div><dt>${L('Realized P&L','Realisert P&L')}</dt><dd class="number ${Number(spot?.realizedPnlUsd||0)>0?'positive':Number(spot?.realizedPnlUsd||0)<0?'negative':''}">${Number(spot?.realizedPnlUsd||0)>=0?'+':''}${money(Number(spot?.realizedPnlUsd||0).toFixed(2),'USD')}</dd></div>
          <div><dt>${L('Open positions','Åpne posisjoner')}</dt><dd class="number">${(spot?.positions||[]).length}</dd></div>
          <div><dt>${L('Cash available','Tilgjengelig kontant')}</dt><dd class="number">${money(Number(spot?.cashUsd??100000).toFixed(2),'USD')}</dd></div>
        </dl>
      </article>
      <article class="pt-ab-card">
        <div class="pt-ab-head"><strong>${L('Brokerages & Imported CSV','Meglere og importert CSV')}</strong><span class="badge">${conns.length} ${L('API','API')} · ${extBooks.length} CSV</span></div>
        <dl class="p-detail">
          <div><dt>${L('Synced broker equity','Meglersynkronisert verdi')}</dt><dd class="number">${conns.length?money(brokerEq.toFixed(2),'USD'):'—'}</dd></div>
          <div><dt>${L('Imported CSV exposure','Importert CSV-verdi')}</dt><dd class="number">${extBooks.length?money(extVal.toFixed(2),'USD'):'—'}</dd></div>
          <div><dt>${L('Broker order intents','Ordreintensjoner')}</dt><dd class="number">${orderIntents.length}</dd></div>
        </dl>
        <p class="p-source">${L('Books are never blended silently. Broker returns are shown only from verified execution histories.','Bøkene blandes aldri stille. Megleravkastning vises kun fra verifisert ordrehistorikk.')}</p>
      </article>
    </div>
    ${stressSection}
    <div class="p-actions">
      ${terminalButton(`${L('Export Fills CSV','Eksporter utførelser (CSV)')} (${totalFills})`,'export-fills-csv','download','primary',totalFills?'':'disabled')}
      ${button(L('Manage brokerages','Administrer meglere'),'broker')}
      <a class="p-button" href="${path('portfolio')}">${L('Recorded portfolio history','Registrert porteføljehistorikk')}</a>
    </div>`);
}

function terminalRecordsPanel(sample=false){return panel(L('Your records','Registreringene dine'),`<p>${sample?L('This sample account uses virtual USD balances and fixed fictional prices. Its records are separate from Nortivo’s historical NOK report.','Denne eksempelkontoen bruker virtuelle USD-saldoer og faste fiktive kurser. Registreringene er adskilt fra Nortivos historiske NOK-rapport.'):L('Manual portfolio records, broker activity and Nortivo’s company report are kept separately. Choose the record you need.','Manuelle porteføljeregistreringer, megleraktivitet og Nortivos selskapsrapport holdes adskilt. Velg registreringen du trenger.')}</p><ul class="p-list">${sample?`<li><strong>${L('Replay snapshot','Avspillingsbilde')}</strong><span class="p-meta">${date(sampleState?.replay?.asOf)} · ${L('Read-only virtual account','Skrivebeskyttet virtuell konto')}</span></li><li><strong>${L('Recorded fills','Registrerte utførelser')}</strong><span class="number">${sampleState?.fills?.length??0}</span></li>`:`<li><a href="${path('portfolio')}">${L('Manual portfolio ledger & export','Manuell porteføljehistorikk og eksport')}</a><span class="p-meta">${L('Holdings, cash movements and dated observations.','Beholdninger, kontantbevegelser og daterte observasjoner.')}</span></li><li>${terminalButton(L('Broker order history','Meglerens ordrehistorikk'),'terminal-view','list','',`data-view="trade"`)}<span class="p-meta">${L('Requests and their latest execution status.','Forespørsler og deres siste utførelsesstatus.')}</span></li><li>${button(L('Export legacy paper history','Eksporter tidligere papirhistorikk'),'export-legacy')}<span class="p-meta">${L('Earlier virtual trading records, if available.','Tidligere registreringer av virtuell handel, hvis tilgjengelig.')}</span></li>`}</ul>`);}

function terminalSampleStrategyPanel(){const s=sampleState?.strategy;return panel(L('Example strategy rules','Eksempelets strategiregler'),s?`<dl class="p-detail"><div><dt>${L('Rule','Regel')}</dt><dd>EMA ${esc(s.fastPeriod??s.fast??'—')} / ${esc(s.slowPeriod??s.slow??'—')}</dd></div><div><dt>${L('Quantity','Antall')}</dt><dd>${decimal(s.quantity)}</dd></div><div><dt>${L('Instrument','Instrument')}</dt><dd>${esc(sampleState?.settings?.selectedSymbol||selectedInstrument?.symbol||'—')}</dd></div></dl><p>${L('The example evaluates a long-only EMA trend rule on completed one-minute candles. Optional VWAP and volume conditions belong to the replay rules. This read-only view does not evaluate a new signal.','Eksempelet vurderer en EMA-trendregel med kun kjøp på fullførte ettminuttskurser. Valgfrie VWAP- og volumvilkår tilhører avspillingsreglene. Denne skrivebeskyttede visningen vurderer ikke et nytt signal.')}</p><details><summary>${L('Rule details','Regeldetaljer')}</summary><p>${esc(s.description||'')}</p></details>`:L('No strategy rules are available in this snapshot.','Ingen strategiregler finnes i dette bildet.'));}

function sampleOrdersTable(){const orders=sampleState?.orders||[];return orders.length?`<div class="p-table-wrap" role="region" tabindex="0" aria-label="${L('Scrollable data table','Rullbar datatabell')}"><table><thead><tr><th>${L('Instrument / side','Instrument / retning')}</th><th>${L('Quantity','Antall')}</th><th>${L('Status','Status')}</th></tr></thead><tbody>${orders.map(o=>`<tr><th>${esc(o.symbol)}<small>${o.side==='buy'?L('Buy','Kjøp'):L('Sell','Selg')}</small></th><td class="number">${decimal(o.quantity)}</td><td>${stateLabel(o.status)}</td></tr>`).join('')}</tbody></table></div>`:`<div class="pt-empty"><h3>${L('No sample orders recorded','Ingen eksempelordrer registrert')}</h3><p>${L('There are no orders at this replay timestamp. Trade entry and cancellation are disabled in this sample.','Det finnes ingen ordrer ved dette avspillingstidspunktet. Ordreinngang og kansellering er deaktivert i eksempelet.')}</p></div>`;}

function accountWorkspace(){const current=location.pathname;if(new URLSearchParams(location.search).has('tab')){const requestedWorkspace=new URLSearchParams(location.search).get('workspace');if(['terminal','portfolio'].includes(requestedWorkspace))return requestedWorkspace;const destination=internalPath(intent.returnPath,path('portfolio'));return /\/terminal\//.test(destination)?'terminal':'portfolio';}if(/\/terminal\//.test(current))return 'terminal';if(/\/portfolio\//.test(current))return 'portfolio';const target=internalPath(intent.returnPath,snapshot?.onboarding?.returnPath||path('portfolio'));return /\/terminal\//.test(target)?'terminal':'portfolio';}


function disabledActionReason(action){
 const ledger=['watchlist-add','watchlist-remove','opening','valuation','new-portfolio','transaction','cash-transaction','trade-transaction','correct-transaction','void-transaction'];
 if(ledger.includes(action))return !user()?L('Sign in to your account first.','Logg inn på kontoen din først.'):!user().emailVerified?L('Verify your email before changing records.','Bekreft e-posten før du endrer registreringer.'):L('An active subscription is required to change records. Existing records remain available.','Et aktivt abonnement kreves for å endre registreringer. Eksisterende registreringer er tilgjengelige.');
 if(['new-strategy','edit-strategy','backtest','scan','broker-connect'].includes(action)&&!pro())return L('This action requires Terminal Pro; service connections must also be available.','Handlingen krever Terminal Pro; tjenestetilkoblingene må også være tilgjengelige.');
 if(action==='automation-consent')return !pro()?L('Terminal Pro is required to enable automation.','Terminal Pro kreves for å aktivere automatisering.'):L('Connect an eligible broker account before enabling automation.','Koble til en kvalifisert meglerkonto før automatisering aktiveres.');
 if(['risk-limits','broker-stop'].includes(action))return L('No broker account is connected for this action.','Ingen meglerkonto er tilkoblet for denne handlingen.');
 if(action==='reduce-order')return L('There are no synchronized positions to reduce. Refresh a connected broker account.','Det finnes ingen synkroniserte posisjoner å redusere. Oppdater en tilkoblet meglerkonto.');
 if(action==='broker-order')return !selectedInstrument?L('Select an instrument before reviewing an order.','Velg et instrument før du gjennomgår en ordre.'):L('Order tools require an authorized connected broker account.','Ordreverktøy krever en godkjent, tilkoblet meglerkonto.');
 if(['portal','refresh-billing'].includes(action))return L('A billing account is created when checkout begins. There are no billing records to open yet.','En betalingskonto opprettes når betaling startes. Det finnes ingen betalingsregistreringer å åpne ennå.');
 if(action==='mfa-enroll')return L('Authenticator setup is currently unavailable. Contact support for help.','Oppsett av autentiseringsapp er utilgjengelig for øyeblikket. Kontakt kundestøtte for hjelp.');
 if(action==='export-portfolio')return L('Select a saved portfolio before exporting its records.','Velg en lagret portefølje før du eksporterer registreringene.');
 if(action==='signup')return L('Registration opens when verification email is configured. Existing accounts can still sign in.','Registrering åpner når bekreftelsespost er konfigurert. Eksisterende kontoer kan fortsatt logge inn.');
 return '';
}
function explainDisabledActions(scope){
 const groups=new Map();let index=0;
 for(const control of scope.querySelectorAll('[data-product]:disabled')){
  const action=control.dataset.product,engine=control.closest('.pt-engine'),chartPanel=control.closest('.chart-panel');
  if(engine){control.setAttribute('aria-describedby','terminal-engine-access');continue;}
  if(chartPanel){control.setAttribute('aria-describedby','terminal-chart-access');continue;}
  const reason=disabledActionReason(action);if(!reason)continue;
  const group=control.closest('.p-panel,.pt-screen-head,.pt-entry-main,.p-auth-tabs')||control.parentElement;
  if(!group)continue;if(!groups.has(group))groups.set(group,{controls:[],reasons:new Set()});const entry=groups.get(group);entry.controls.push(control);entry.reasons.add(reason);
 }
 for(const [group,entry] of groups){let note=group.querySelector('[data-disabled-help]');if(!note){note=document.createElement('p');note.className='p-inline-note p-disabled-help';note.dataset.disabledHelp='';group.append(note);}note.id=`${scope===dialog?'dialog':'workspace'}-access-reason-${++index}`;note.textContent=[...entry.reasons].join(' ');for(const control of entry.controls)control.setAttribute('aria-describedby',note.id);}
}
