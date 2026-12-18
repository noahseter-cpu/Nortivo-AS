// Explicit local fixtures. The public Live Markets document can embed TradingView.
import http from 'node:http';
import path from 'node:path';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {previewResponse} from './serve.mjs';
import {createMasterFixtures} from './master-preview-fixtures.mjs';
import {masterComparisonResponse} from './master-review-comparison.mjs';
import {createTerminalHandler} from '../netlify/functions/terminal.mjs';
import {createInvestResearch} from '../netlify/functions/invest-research.mjs';
import {createMarketEditionData,MARKET_TAPE_SYMBOLS} from '../netlify/functions/market-edition-data.mjs';
import {createFilingAnalyzer} from '../netlify/functions/filing-analyzer.mjs';
import {createPreviewCryptoPulseData} from './crypto-pulse-preview.mjs';
import {createCryptoPulseData} from '../netlify/functions/crypto-pulse-data.mjs';
import {createCompanyQuoteStream} from '../netlify/research/company-quote-stream.mjs';
import {previewPublicData} from './preview-public-data.mjs';
import {createWorkflowInbox} from '../netlify/functions/workflow-inbox.mjs';
import {createKorvntService} from '../netlify/functions/korvnt-service.mjs';
import {createKorvntInbox} from '../netlify/functions/korvnt-inbox.mjs';
import {createKorvntRegions,config as regionConfig} from '../netlify/functions/korvnt-regions.mjs';
import {createAdminSecurity,adminJson,adminError} from '../netlify/security-core/admin.mjs';
import {securityHeaders} from '../services/security-core/src/headers.mjs';
import {applicationRoute,applicationHost,REVIEW_HOSTS} from '../netlify/routing/application-routes.mjs';
import {marketEditionPolicy} from '../netlify/routing/market-edition.mjs';
import {HEDGE_FUND_CSP,HEDGE_FUND_NEWS} from '../netlify/routing/hedge-fund-data.mjs';
import {leagueShareResponse} from '../netlify/routing/league-share.mjs';
import {previewLeagueRepository} from './market-edition-league-preview.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function marketTapeFixture(){
 const samples=[[609.42,.38],[521.85,.52],[178.22,1.24],[228.61,-.18],[481.35,.31],[265.32,.12],[201.8,-.47],[641.17,.89],[429.09,-1.12]];
 const at=Date.now(),time=Math.floor(at/1000)-60,asOf=new Date(at).toISOString();
 return MARKET_TAPE_SYMBOLS.map((t,index)=>{
  const [price,changePct]=samples[index];
  return {t,price,changePct,time,asOf,source:'Local preview',currency:'USD'};
 });
}
function localizeDocument(html,port,publicData){
 // The isolated preview renders the embedded, timestamped aggregate only.
 if(!publicData)html=html.replace(' data-source="/api/korvnt-regions"','')
   .replace('id="pf-qmeta">','id="pf-qmeta" data-offline-archive>Archived · ');
 // The archived company template names its licensed wire in static copy.
 // This preview has only the SEC's public disclosures for the same period.
 if(publicData&&html.includes('id="pf-news-list"')){
  html=html.replace('id="pf-news-t">News<','id="pf-news-t">Company filings<')
   .replace(/The latest headlines on [^<]+ from the past week\. Each opens on its publisher&rsquo;s site\./,'Filings accepted by the SEC over the last seven days.')
   .replace('Finnhub company news, refreshed every 15 minutes. Nortivo does not write or check these headlines.','Source: SEC EDGAR. Each link opens the original filing.');
 }
 const origins={company:`http://${REVIEW_HOSTS.company}:${port}`,invest:`http://${REVIEW_HOSTS.invest}:${port}`,security:`http://${REVIEW_HOSTS.korvnt}:${port}`};
 // Only navigation/resource attributes are rewritten. Report facts, metadata and script text remain intact.
 html=html.replace(/\b(href|src|action|data-company-base)=(['"])(https:\/\/(?:www\.)?nortivo\.no|https:\/\/invest\.nortivo\.no|https:\/\/(?:security|korvnt)\.nortivo\.no|https:\/\/(?:www\.)?korvnt\.no)([^'"<>]*)\2/g,(whole,attr,quote,origin,suffix)=>{
  const kind=origin.includes('invest.')?'invest':origin.includes('korvnt')||origin.includes('security.')?'security':'company';return `${attr}=${quote}${origins[kind]}${suffix}${quote}`;
 });
 for(const name of Object.keys(origins))html=html.replace(new RegExp(`<meta\\b(?=[^>]*name=["']nortivo-${name}-origin["'])[^>]*>`,'gi'),'');
 return html.replace(/<head\b[^>]*>/i,tag=>tag+Object.entries(origins).map(([name,value])=>`<meta name="nortivo-${name}-origin" content="${escape(value)}">`).join(''));
}
export async function createMasterPreviewServer({fixtures=false,port=4490,dataDir=path.join(root,'.local/master-preview'),distDir=path.join(root,'dist'),marketEdition=false,publicData=false,localOperations=false}={}){
 if(!fixtures)throw Error('The combined preview requires explicit local fixtures.');
 if(['true'].includes(process.env.NETLIFY)||process.env.CONTEXT==='production'||process.env.NODE_ENV==='production')throw Error('Local review is prohibited in a production runtime.');
 if(!Number.isSafeInteger(port)||port<1024||port>65535)throw Error('Use a local review port between 1024 and 65535.');
 const local=await createMasterFixtures({dataDir}),handlers=new Map();
 const operations=localOperations?await (await import('./preview-korvnt-operations.mjs')).createOperationsPreview({port,dataDir,distDir}):null;
 const leagueRepository=marketEdition?previewLeagueRepository(local.store):undefined;
 const allowedHosts=new Set([...Object.values(REVIEW_HOSTS),'localhost','127.0.0.1']);
 const baseHeaders={...securityHeaders({https:false,api:false}),'Cache-Control':'private, no-store','X-Nortivo-Review':publicData?'local-public-data':'isolated-local-fixtures','X-Robots-Tag':'noindex, nofollow'};
 const blockedFetch=async()=>{throw Error('External providers are disabled in the local review.');};
 const previewOrigin=`http://${REVIEW_HOSTS.company}:${port}`;
 const sources=publicData?previewPublicData():null;
 const publicOptions={env:sources?.env??{},fetcher:publicData?fetch:blockedFetch};
 const regionalCounts=createKorvntRegions({previewOrigin:`http://${REVIEW_HOSTS.korvnt}:${port}`,fetcher:publicOptions.fetcher});
 const research=createInvestResearch({...publicOptions,fixture:!publicData,previewPort:port});
 const marketData=marketEdition?createMarketEditionData({
  env:{},fetcher:blockedFetch,previewOrigin,previewFeeds:sources?.previewFeeds,previewTape:publicData?undefined:marketTapeFixture(),
 }):null;
 const hedgeFundNews=marketEdition?createMarketEditionData({env:{},fetcher:blockedFetch,previewOrigin:`http://${REVIEW_HOSTS.korvnt}:${port}`,previewFeeds:sources?.previewFeeds}):null;
 const filingAnalyzer=marketEdition?createFilingAnalyzer({...publicOptions,previewOrigin,reserve:sources?.reserve}):null;
 const cryptoPulse=marketEdition&&(publicData?createCryptoPulseData({previewOrigin,publicData}):createPreviewCryptoPulseData(previewOrigin));
 const quoteStream=marketEdition&&publicData&&createCompanyQuoteStream({previewOrigin});
 function context(origin){
  if(handlers.has(origin))return handlers.get(origin);
  const currentHost=new URL(origin).hostname;
  const korvntOrigin=[REVIEW_HOSTS.korvnt,REVIEW_HOSTS.security].includes(currentHost)?origin:`http://${REVIEW_HOSTS.korvnt}:${port}`;
  const env={...local.env,URL:origin,TERMINAL_ORIGIN:origin,KORVNT_ORIGIN:korvntOrigin};
  const admin=createAdminSecurity({store:local.store,env,auditSink:local.auditSink});
  const value={admin,terminal:createTerminalHandler({store:local.store,env,fetcher:blockedFetch,testEmail:local.captureEmail,auditSink:local.auditSink,leagueRepository,forumRepository:leagueRepository}),inbox:createWorkflowInbox({store:local.store,env,auditSink:local.auditSink}),korvnt:createKorvntService({store:local.store,env,fetcher:blockedFetch,auditSink:local.auditSink}),korvntInbox:createKorvntInbox({store:local.store,env,auditSink:local.auditSink})};
  handlers.set(origin,value);return value;
 }
 async function overview(event,ctx){
  await ctx.admin.requireAdmin(event,{routeId:'local-review-ticket-overview',mutation:event.httpMethod!=='GET'});
  if(event.httpMethod!=='GET')return adminJson(404,{error:'No legacy email ticket is connected to this local review.'});
  if(event.queryStringParameters.view==='operations')return adminJson(200,{operations:{checkedAt:new Date().toISOString(),configurationOnly:true,productEnabled:true,purchasesOpen:false,purchasesStatus:'unavailable',services:[]}});
  return adminJson(200,{tickets:[],page:{limit:200,offset:0,hasMore:false,nextOffset:null}});
 }
 const server=http.createServer(async(request,response)=>{
  try{
   const host=String(request.headers.host||'');let authority;try{authority=new URL('http://'+host);}catch{throw Error('Invalid host.');}
   if(!allowedHosts.has(authority.hostname)||authority.port!==String(port)||authority.username||authority.password){response.writeHead(403,baseHeaders);response.end();return;}
   const origin=authority.origin,url=new URL(request.url,origin);
   if(url.origin!==origin){response.writeHead(403,baseHeaders);response.end();return;}
   const surface=applicationHost(url.hostname,{preview:true});
   if(operations){
    let decoded;
    try{decoded=decodeURIComponent(url.pathname);}catch{response.writeHead(400,baseHeaders);response.end();return;}
    if(/^\/operations(?:\/|$)/.test(decoded)){await operations(request,response,url,baseHeaders);return;}
   }
   // Marketing review keeps operational applications at their existing HTTPS
   // destinations. This affects local document navigation only, never APIs,
   // application assets, credentials or production routing.
   if(surface==='korvnt'&&['GET','HEAD'].includes(request.method)&&/^\/operations(?:\/index\.html|\/)?$/.test(url.pathname)){
    const destination=new URL('https://korvnt.no/operations/');
    if(url.searchParams.get('demo')==='1')destination.searchParams.set('demo','1');
    destination.hash='workspace';
    response.writeHead(307,{...baseHeaders,Location:destination.href});response.end();return;
   }
   if(surface==='company'&&request.method==='GET'&&url.pathname.startsWith('/_review/compare/')){
    const comparison=await masterComparisonResponse(url.pathname,root);
    if(comparison){response.writeHead(comparison.status,{...baseHeaders,...comparison.headers});response.end(comparison.body);return;}
   }
   const route=applicationRoute(url,{preview:true,language:/^\/nb(?:\/|$)/.test(url.pathname)?'nb':'en',method:request.method,marketEdition});
   if(route?.kind==='deny'){response.writeHead(route.status,baseHeaders);response.end();return;}
   if(route?.kind==='redirect'){response.writeHead(route.status,{...baseHeaders,Location:route.location});response.end();return;}
   if(route?.kind==='league-share'){
    const page=leagueShareResponse(route.handle,request.method,'http://'+REVIEW_HOSTS.invest+':'+port);
    response.writeHead(page.status,{...baseHeaders,...Object.fromEntries(page.headers),'Cache-Control':'private, no-store'});
    response.end(Buffer.from(await page.arrayBuffer()));return;
   }
   // Company account links always cross to the independent local investment origin.
   if(surface==='company'&&/^\/(en|nb)\/(terminal|portfolio|pricing)(?:\/|$)/.test(url.pathname)&&['GET','HEAD'].includes(request.method)){
    const destination=new URL(url);destination.hostname=REVIEW_HOSTS.invest;response.writeHead(307,{...baseHeaders,Location:destination.href});response.end();return;
   }
   if(quoteStream&&surface==='company'&&url.pathname==='/api/market-stream'){
    const abort=new AbortController();
    response.once('close',()=>abort.abort());
    const result=quoteStream(new Request(url,{method:request.method,headers:request.headers,signal:abort.signal}),{ip:request.socket.remoteAddress});
    response.writeHead(result.status,{...baseHeaders,...Object.fromEntries(result.headers)});
    if(result.body)for await(const chunk of result.body)response.write(chunk);
    response.end();return;
   }
   if(cryptoPulse&&surface==='company'&&url.pathname.startsWith('/api/crypto-pulse/')){
    const result=await cryptoPulse(new Request(url,{method:request.method,headers:request.headers}));
    response.writeHead(result.status,{...baseHeaders,...Object.fromEntries(result.headers)});
    response.end(Buffer.from(await result.arrayBuffer()));return;
   }
   if(surface==='korvnt'&&url.pathname===regionConfig.path){
    const result=await regionalCounts(new Request(url,{method:request.method,headers:request.headers}));
    response.writeHead(result.status,{...baseHeaders,...Object.fromEntries(result.headers)});
    response.end(Buffer.from(await result.arrayBuffer()));return;
   }
   const dataHandler=surface==='company'&&url.pathname.startsWith('/api/market-edition-data/')?marketData:
    surface==='korvnt'&&url.pathname===HEDGE_FUND_NEWS?hedgeFundNews:null;
   if(dataHandler){
    const result=await dataHandler({httpMethod:request.method,path:url.pathname,rawUrl:url.href,headers:request.headers,queryStringParameters:Object.fromEntries(url.searchParams)});
    response.writeHead(result.statusCode,{...baseHeaders,...result.headers});response.end(result.body);return;
   }
   if(url.pathname.startsWith('/.netlify/functions/')){
    if(!['company','invest','korvnt','security'].includes(surface)){response.writeHead(404,baseHeaders);response.end();return;}
    const chunks=[];let length=0;for await(const chunk of request){length+=chunk.length;if(length>24000){response.writeHead(413,{...baseHeaders,Connection:'close'});response.end(JSON.stringify({error:'The local request is too large.'}));return;}chunks.push(chunk);}
    const event={httpMethod:request.method,path:url.pathname,rawUrl:url.href,headers:{...request.headers,'x-nf-client-connection-ip':request.socket.remoteAddress||'local'},queryStringParameters:Object.fromEntries(url.searchParams),body:Buffer.concat(chunks).toString('utf8'),isBase64Encoded:false};
    const name=url.pathname.slice('/.netlify/functions/'.length),ctx=context(origin);let result;
    if(['korvnt','security'].includes(surface)&&name==='korvnt-service')result=await ctx.korvnt(event);
    else if(['korvnt','security'].includes(surface))result=adminJson(404,{error:'This service is not available on this website.'});
    else if(surface==='company'&&name==='korvnt-inbox')result=await ctx.korvntInbox(event);
    else if(name==='terminal')result=await ctx.terminal(event);
    else if(surface==='invest'&&name==='invest-research')result=await research(event);
    else if(filingAnalyzer&&surface==='company'&&name==='filing-analyzer')result=await filingAnalyzer(event);
    else if(surface==='company'&&name==='admin-login')result=await ctx.admin.login(event);
    else if(surface==='company'&&name==='admin-session')result=await ctx.admin.session(event);
    else if(surface==='company'&&name==='admin-logout')result=await ctx.admin.logout(event);
    else if(surface==='company'&&name==='workflow-inbox')result=await ctx.inbox(event);
    else if(surface==='company'&&['admin-tickets','reply-ticket'].includes(name))result=await overview(event,ctx);
    else if(['tickets','ticket-access'].includes(name))result=adminJson(503,{error:'Email tickets are disconnected in local review. Use the local conversation workspace; no email has been sent.',code:'LOCAL_EMAIL_DISABLED'});
    else result=adminJson(404,{error:'This operation is not part of the isolated local review.'});
    response.writeHead(result.statusCode,{...baseHeaders,...result.headers});response.end(result.isBase64Encoded?Buffer.from(result.body,'base64'):result.body);return;
   }
   const pathname=route?.kind==='rewrite'?route.path:url.pathname;
   // HEAD needs the same localized byte length as GET. Suppress the
   // response body only after applying the preview's URL substitutions.
   const staticMethod=request.method==='HEAD'?'GET':request.method;
   let staticResult=await previewResponse({url:pathname+url.search,method:staticMethod,headers:request.headers},distDir);
   if(route?.page==='market-edition'&&route.html&&staticResult.status===404){
    const archive404=await previewResponse({url:'/market-edition/404.html',method:staticMethod},distDir);
    if(archive404.status===200)staticResult={...archive404,status:404};
   }
   let body=staticResult.body;
   if(String(staticResult.headers?.['Content-Type']||staticResult.headers?.['content-type']||'').includes('text/html'))body=localizeDocument(Buffer.isBuffer(body)?body.toString('utf8'):String(body),port,publicData);
   const staticHeaders={...baseHeaders,...staticResult.headers,'Cache-Control':'private, no-store'};
   if(route?.page==='archive-live-markets'||route?.page==='market-edition'&&route.html){
    staticHeaders['Content-Security-Policy']=marketEditionPolicy(route.path);
    staticHeaders['Content-Language']='en';
   }
   if(route?.page==='hedge-fund-data'&&route.html){
    staticHeaders['Content-Security-Policy']=HEDGE_FUND_CSP;
    staticHeaders['Content-Language']='en';
   }
   // Origin substitution changes HTML byte length; retaining the source length truncates the footer.
   staticHeaders['Content-Length']=String(Buffer.byteLength(body));
   response.writeHead(staticResult.status,staticHeaders);response.end(request.method==='HEAD'?'':body);
  }catch(error){const safe=adminError(error);response.writeHead(safe.statusCode,{...baseHeaders,...safe.headers});response.end(safe.body);}
 });
 server.requestTimeout=15000;server.headersTimeout=10000;server.maxRequestsPerSocket=100;
 function dispose(){void leagueRepository?.close().catch(()=>{});return local.dispose();}
 server.once('close',dispose);
 return {server,port,origins:Object.fromEntries(Object.entries(REVIEW_HOSTS).map(([name,host])=>[name,`http://${host}:${port}`])),credentialsFile:local.credentialsFile,dispose:()=>server.listening?server.close():dispose()};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const index=process.argv.indexOf('--port'),port=index<0?4490:Number(process.argv[index+1]);
 const review=await createMasterPreviewServer({fixtures:process.argv.includes('--fixtures'),marketEdition:process.argv.includes('--market-edition'),publicData:process.argv.includes('--public-data'),localOperations:process.argv.includes('--local-operations'),port});
 review.server.on('error',()=>{console.error('The local master preview could not start.');process.exitCode=1;});
 review.server.listen(port,'127.0.0.1',async()=>{
  await mkdir(path.join(root,'.local/master-preview'),{recursive:true});
  await writeFile(path.join(root,'.local/master-preview/preview-state.json'),JSON.stringify({startedAt:new Date().toISOString(),localOnly:true,productionChanged:false,origins:review.origins,credentialsFile:review.credentialsFile},null,2)+'\n');
  console.log('Isolated Nortivo review: '+Object.values(review.origins).join(' · '));
  console.log('Private synthetic sign-in details: '+review.credentialsFile);
 });
 process.stdin.on('data',value=>{if(String(value).trim()==='stop')review.dispose();});
}
