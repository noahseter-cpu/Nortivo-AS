// The public and operator hosts use the same source tree with separate allowlists.
import { marketEditionPath, isMarketEditionDocument } from './market-edition.mjs';
import { LIVE_MARKETS_SYMBOL } from './live-markets-symbol.mjs';
import { hedgeFundAsset, hedgeFundResource, HEDGE_FUND_NEWS } from './hedge-fund-data.mjs';
export const APPLICATION_HOSTS=Object.freeze({company:'nortivo.no',invest:'invest.nortivo.no',korvnt:'korvnt.no',korvntWww:'www.korvnt.no',security:'security.nortivo.no',securityAlias:'korvnt.nortivo.no'});
export const REVIEW_HOSTS=Object.freeze({company:'nortivo.localhost',invest:'invest.localhost',security:'security.localhost',korvnt:'korvnt.localhost'});
const liveMarketsPage = /^\/(?:(?:en|nb)\/)?live-markets(?:\/index\.html|\/)?$/;
const liveMarketsAsset = /^\/(?:live-markets\/(?:shell\.css|(?:markets|connections|site|consent)\.js)|market-edition\/assets\/(?:markets\.css|(?:markets-config|search-index)\.js))$/;
const supported=value=>value==='en'||value==='nb';
const publicAsset=/^\/(?:favicon\.png|assets\/security-core\/(?:styles\.css|type\.css|core-symbol\.svg|preview\.js|regions\.js|distance\.webp|crosswind\.webp|ridge(?:-(?:1500|2400|3300))?\.webp|enquiry\.js|terminal-showcase\.jpg|aperture-(?:960|1586)\.jpg|korvnt-signal\.webp|enquiry-process(?:-768)?\.png)|assets\/brand\/(?:korvnt-aperture\.png|nortivo-approved\.png)|assets\/(?:workflow-chat\.js|workflow-client\.js|workflows\.css)|assets\/fonts\/[A-Za-z0-9_-]+\.(?:woff2|ttf))$/;
const documents=new Set(['/','/index.html','/en','/en/','/en/index.html','/nb','/nb/','/nb/index.html']);
const introduction=/^\/(?:en\/|nb\/)?security(?:\/index\.html|\/)?$/;
const endpoint='/.netlify/functions/korvnt-service';
const staffEndpoint='/.netlify/functions/korvnt-inbox';
const operationsEndpoint='/.netlify/functions/korvnt-terminal';
const operationsPath=/^\/operations(?:\/|$)/;
const ownershipProof='/.well-known/korvnt-verification.txt';
const leaguePage=/^\/(?:en\/|nb\/)?(leagues|simulators\/trading-simulator)(?:\/index\.html|\/)?$/;
const accountPage=/^\/(?:en\/|nb\/)?account(?:\/index\.html|\/)?$/;
const simulatorQueries=new Set(['league','mode','g','t','episode','length','seed','asset','lang','s','period','days']);
function marketProductTarget(url,hostname,pathname,parameters) {
 const destination=new URL(pathname,url);
 destination.hostname=hostname;
 for(const [name,value] of url.searchParams){
  if(!destination.searchParams.has(name)&&parameters.has(name)&&/^[A-Za-z0-9_.-]{1,64}$/.test(value))destination.searchParams.set(name,value);
 }
 return destination;
}
export function applicationHost(hostname,{preview=false}={}){
 const map=preview?REVIEW_HOSTS:APPLICATION_HOSTS;
 if(hostname===map.company||(!preview&&hostname==='www.nortivo.no')||(preview&&['localhost','127.0.0.1','[::1]'].includes(hostname)))return 'company';
 return Object.keys(map).find(name=>name!=='company'&&hostname===map[name])||null;
}
export function isKorvntHostname(hostname){
 return ['korvnt.no','www.korvnt.no','korvnt.nortivo.no','security.nortivo.no','korvnt.localhost','security.localhost'].includes(hostname.toLowerCase().replace(/\.$/,''));
}
export function applicationRoute(input,{preview=false,korvntReady=false,korvntAliasReady=false,language='en',method='GET',marketEdition=false}={}){
 const url=input instanceof URL?input:new URL(input),surface=applicationHost(url.hostname,{preview});
 const deny=(status=404)=>({kind:'deny',status,surface});
 if(!surface)return isKorvntHostname(url.hostname)||hedgeFundResource(url.pathname)||liveMarketsPage.test(url.pathname)?deny():null;
 const locale=/^\/(en|nb)(?:\/|$)/.exec(url.pathname)?.[1]||(supported(language)?language:'en');
 let decoded;try{decoded=decodeURIComponent(url.pathname);}catch{return deny(400);}
 if(/[\\\u0000-\u001f]/.test(decoded))return deny(400);
 const read=method==='GET'||method==='HEAD';
 const data=hedgeFundResource(decoded);
 const onKorvnt=isKorvntHostname(url.hostname);
 const dataReady=preview||korvntReady;
 if(decoded==='/api/korvnt-regions'){
  if(surface!=='korvnt'||method!=='GET'||url.pathname!==decoded||url.search||(!preview&&(url.protocol!=='https:'||url.port)))return deny();
  return dataReady?{kind:'pass',surface}:deny(503);
 }
 if(liveMarketsPage.test(decoded)){
  if(!read||!preview&&(url.protocol!=='https:'||url.port))return deny();
  if(!dataReady||(!preview&&onKorvnt&&surface!=='korvnt'&&!korvntAliasReady))return deny(503);
  const pathname='/live-markets/';
  if(surface==='korvnt'&&url.pathname===pathname){
   return {kind:'rewrite',path:'/live-markets/index.html',surface,locale:'en',page:'archive-live-markets'};
  }
  const target=new URL(pathname,url);
  target.hostname=preview?REVIEW_HOSTS.korvnt:APPLICATION_HOSTS.korvnt;
  const symbols=url.searchParams.getAll('symbol');
  if(symbols.length===1&&LIVE_MARKETS_SYMBOL.test(symbols[0]))target.searchParams.set('symbol',symbols[0]);
  target.hash=target.searchParams.has('symbol')?'lm-chart':'top';
  return {kind:'redirect',status:/^\/(en|nb)\//.test(decoded)?308:307,location:target.href,surface,page:'live-markets'};
 }
 if(data&&(onKorvnt||marketEdition&&dataReady&&['company','invest'].includes(surface))){
  if(!read||!preview&&(url.protocol!=='https:'||url.port))return deny();
  if(onKorvnt&&(!dataReady||(!preview&&surface!=='korvnt'&&!korvntAliasReady)))return deny(503);
  if(surface==='korvnt'&&decoded===data.path)return {kind:'pass',surface,page:'hedge-fund-data',html:data.html};
  const destination=new URL(data.path,url);
  destination.hostname=preview?REVIEW_HOSTS.korvnt:APPLICATION_HOSTS.korvnt;
  if(data.html)destination.hash='top';
  return {kind:'redirect',status:308,location:destination.href,surface};
 }
 // The console belongs to KORVNT. It reuses the owner's account repository,
 // but its host-only session, MFA proof audience and API remain separate.
 if(operationsPath.test(decoded)||decoded===operationsEndpoint){
  if(!preview&&(url.protocol!=='https:'||url.port))return deny();
  if(surface==='korvnt'&&url.protocol==='https:'&&!url.port&&decoded!==operationsEndpoint){
   if(!read&&!(method==='POST'&&/^\/operations\/api\//.test(decoded)))return deny();
   return preview||korvntReady?{kind:'pass',surface}:deny(503);
  }
  if((surface==='company'||isKorvntHostname(url.hostname))&&read&&/^\/operations(?:\/index\.html|\/)?$/.test(decoded)){
   if(!preview&&!korvntReady)return deny(503);
   const target=new URL('https://korvnt.no/operations/');
   if(url.searchParams.get('demo')==='1')target.searchParams.set('demo','1');
   target.hash='workspace';
   return {kind:'redirect',status:308,location:target.href,surface};
  }
  return deny();
 }
 if(decoded===ownershipProof&&read&&['company','invest','korvnt'].includes(surface)){
  if(surface==='korvnt'&&!preview&&!korvntReady)return deny(503);
  return {kind:'pass',surface};
 }
 if(isKorvntHostname(url.hostname)){
  const alias=!preview&&surface!=='korvnt';
  const home=documents.has(decoded)||introduction.test(decoded),asset=publicAsset.test(decoded)||hedgeFundAsset(decoded)||liveMarketsAsset.test(decoded);
  if(!preview&&(url.protocol!=='https:'||url.port))return deny();
  if(decoded===endpoint && !alias && ['GET','POST'].includes(method)){
   return preview||korvntReady?{kind:'pass',surface}:deny(503);
  }
  if(decoded===HEDGE_FUND_NEWS&&!alias&&method==='GET')return dataReady?{kind:'pass',surface}:deny(503);
  if(!read||(!home&&!asset))return deny();
  if(!preview && (!korvntReady || (alias && !korvntAliasReady)))return deny(503);
  if(alias){
   const target=new URL(home?'/'+locale+'/':decoded,'https://korvnt.no');
   if(supported(url.searchParams.get('lang')))target.searchParams.set('lang',url.searchParams.get('lang'));
   // An explicit fragment prevents the browser from carrying a private fragment across hosts.
   target.hash='top';
   return {kind:'redirect',status:308,location:target.href,surface};
  }
  if(asset)return {kind:'pass',surface};
  return {kind:'rewrite',path:'/korvnt/'+locale+'/index.html',surface,locale};
 }
 if(decoded===endpoint || (decoded===staffEndpoint && surface!=='company') || /^\/korvnt(?:\/|$)/i.test(decoded))return deny();
 if(read&&marketEdition&&(surface==='company'||surface==='invest')){
  const hosts=preview?REVIEW_HOSTS:APPLICATION_HOSTS;
  const sharedPlayer=/^\/l\/([A-Za-z0-9_.]{3,20})\/?$/.exec(decoded);
  if(sharedPlayer)return {kind:'league-share',handle:sharedPlayer[1],surface};
  if(accountPage.test(decoded)){
   const fromLeague=url.searchParams.get('from')==='leagues';
   const target=marketProductTarget(url,hosts.invest,'/'+locale+'/portfolio/',new Set());
   const auth=url.searchParams.get('auth');
   if(fromLeague){
    target.searchParams.set('from','leagues');
    const invite=url.searchParams.get('join');
    if(/^[A-Za-z0-9]{8}$/.test(invite||''))target.searchParams.set('join',invite);
   }
   else if(!auth)target.searchParams.set('tab','account');
   if(['login','signup','forgot'].includes(auth))target.searchParams.set('auth',auth);
   else if(fromLeague)target.searchParams.set('auth','login');
   return {kind:'redirect',status:307,location:target.href,surface,marketProduct:true};
  }
  if(/^\/(?:en\/|nb\/)?forum(?:\/index\.html|\/)?$/.test(decoded)){
   return {kind:'rewrite',path:'/community-forum/index.html',surface,locale:'en',page:'market-edition',html:true};
  }
  const ranked=leaguePage.exec(decoded)?.[1];
  if(ranked){
   if(surface==='company'){
    const target=marketProductTarget(url,hosts.invest,'/'+ranked+'/',ranked==='leagues'?new Set(['p','join','tab']):simulatorQueries);
    return {kind:'redirect',status:307,location:target.href,surface,marketProduct:true};
   }
   return {kind:'rewrite',path:'/market-edition/'+ranked+'/',surface,locale:'en',page:'market-edition',html:true};
  }
 }
 if(read && surface==='company'){
  const oldInvest=/^\/invest(?:\/(en|nb))?(?:\/(support|request|research|systems\/(?:bot|engine)))?(?:\/index\.html|\/)?$/.exec(decoded);
  if(oldInvest){
   const [,oldLocale,section]=oldInvest,hosts=preview?REVIEW_HOSTS:APPLICATION_HOSTS;
   const target=marketProductTarget(url,hosts.invest,'/'+(oldLocale||locale)+'/'+(section?section+'/':''),new Set());
   target.hash='top';
   return {kind:'redirect',status:308,location:target.href,surface,marketProduct:true};
  }
 }
 if(read && marketEdition && surface==='company'){
  if(/^\/contact(?:\/index\.html|\/)?$/.test(decoded)){
   const target=new URL(url.href);
   target.pathname=`/${locale}/contact/`;
   return {kind:'redirect',status:307,location:target.href,surface};
  }
  const archiveAlias=/^\/(?:en|nb)\/(research|legal|tools-map)(?:\/index\.html|\/)?$/.exec(decoded);
  if(archiveAlias){
   const target=new URL(url.href);
   target.pathname='/'+archiveAlias[1]+'/';
   return {kind:'redirect',status:307,location:target.href,surface};
  }
  const path=marketEditionPath(decoded);
  if(path)return {kind:'rewrite',path,surface,locale:'en',page:'market-edition',html:isMarketEditionDocument(path)};
 }
 if(surface!=='invest'||!read)return {kind:'pass',surface};
 if(documents.has(decoded))return {kind:'rewrite',path:'/invest/'+locale+'/index.html',surface,locale};
 const service=/^\/(en|nb)\/(support|request|research|systems\/(?:bot|engine))(?:\/index\.html|\/)?$/.exec(decoded);
 if(service)return {kind:'rewrite',path:'/invest/'+service[1]+'/'+service[2]+'/index.html',surface,locale:service[1]};
 if(marketEdition&&marketEditionPath(decoded)){
  const target=marketProductTarget(url,(preview?REVIEW_HOSTS:APPLICATION_HOSTS).company,decoded,new Set([...simulatorQueries,'x','sort','tab']));
  return {kind:'redirect',status:307,location:target.href,surface,marketProduct:true};
 }
 return {kind:'pass',surface};
}
