import {html,action,iconButton,glyph,badge,rows,table,empty,stamp,clock,types,typeName,titleCase,eventSheet,announceSelectedIncident,assetWorkspace,supportWorkspace} from './components.mjs';
import {railView,commandView,dockView,ledgerView,sourcesView,metricName,metricValue,moduleEnabled,dataState} from './map-view.mjs';
import {ScopedClient,visibleEvents,firstEvent,rangeQuery,anchorAfterWrite} from './workspace-client.mjs';
import {KorvntGlobe} from './globe.mjs';
import {terminalBasePath,terminalPath} from './base-path.mjs';
import {VisibleRefresh,latestScopeQuery,newRecordSummary} from './live-refresh.mjs';
const $=id=>document.getElementById(id);
const demo=location.pathname.startsWith('/demo')||new URLSearchParams(location.search).get('demo')==='1';
const client=new ScopedClient(demo);
const s={demo,org:'',orgs:[],view:'map',ws:null,type:'',focusAsset:'',selected:'',asset:'',ticket:'',hours:24,anchor:null,bounds:null,at:null,returnMap:null,hiddenSheet:false,minDock:false,playing:false,ticketQuery:'',panel:'',assetDetail:null,ticketDetail:null,investigation:null};
const drafts=new Map();let globe,globeState=null,lastGlobeEvents='',snapshotVersion=0,detailVersion=0,lookupCounter=0,modalReturn=null,toastTimer,searchTimer,playTimer,readyMarked=false;
const refresh=new VisibleRefresh({refresh:refreshStatus,cancel:()=>client.cancel('refresh-status')});
let restoreView=history.state?.korvntView;
let keyboardInput=false;
const prefs={opaque:false,still:false};
try{Object.assign(prefs,JSON.parse(localStorage.getItem('korvnt.appearance.v1')||'{}'));}catch{}
function appearance(){document.documentElement.dataset.opaque=String(Boolean(prefs.opaque));document.documentElement.dataset.still=String(Boolean(prefs.still));globe?.setReducedMotion?.(prefs.still||matchMedia('(prefers-reduced-motion: reduce)').matches);}
appearance();
const can=name=>!s.demo&&Boolean(s.orgs.find(o=>o.id===s.org)?.capabilities?.includes(name));
const currentEvents=()=>s.ws?visibleEvents(s.ws,{type:s.type,asset:s.focusAsset,at:s.at}):[];
const selectedEvent=()=>currentEvents().find(e=>e.id===s.selected);
const selectedAsset=e=>s.ws?.assets.find(a=>a.id===e?.assetId);
const draftKey=(kind,id)=>[s.org,kind,id].join('|');
function draw(id,content){$(id).innerHTML=String(content);}
function say(message){clearTimeout(toastTimer);$('notice').textContent=message;toastTimer=setTimeout(()=>{$('notice').textContent='';},6500);}
function report(error){if(error?.name==='AbortError')return;if(error?.status===401&&!s.demo){resetScope('');showLogin('Your session expired. Sign in to continue.');return;}say(error?.message||'The operation could not be completed.');}
function closePanel(){if($('panel').open)$('panel').close();}
function dialog(title,body,key,focus){
  if(!$('panel').open)modalReturn=document.activeElement;
  s.panel=key;draw('panel-content',html`<div class="dialog-head"><h2 id="dialog-title">${title}</h2>${iconButton('Close dialog','close','close')}</div><div class="dialog-body">${body}</div>`);
  if(!$('panel').open)$('panel').showModal();
  if(focus)$(focus)?.focus();
}
$('panel').addEventListener('close',()=>{if($('panel').open)return;s.panel='';lookupCounter++;if(modalReturn?.isConnected)modalReturn.focus();modalReturn=null;});
function stop(){clearTimeout(playTimer);s.playing=false;}
const refreshScope=()=>JSON.stringify([s.org,s.view,s.type,s.focusAsset,s.hours]);
function syncRefresh(){refresh.update({enabled:!s.demo&&s.view!=='markets'&&Boolean(s.ws&&s.org)&&!$('shell').hidden&&document.visibilityState==='visible',scope:refreshScope()});}
function renderDataState(){
  const market=s.view==='markets';
  const state=market?{label:'Public data',description:'Weekly positioning and dated public market reports.'}:dataState(s),pending=market?null:s.pendingRecords;
  const update=pending?.count?`${pending.partial?'At least ':''}${pending.count} new record${pending.count===1?'':'s'}`:'';
  draw('data-state',html`<span>${state.label}</span>${update?html`<span class="new-records" role="status"> · ${update} · ${action('Latest','latest','','text-btn')}</span>`:''}`);
  $('data-state').title=state.description;
  $('mobile-state').textContent=update?state.label+' · '+pending.count+' new':state.label;$('mobile-state').title=state.description;
  document.querySelectorAll('#dock [data-act="latest"]').forEach(button=>{button.textContent=pending?.count?pending.count+' new · Latest':'Latest';});
}
async function refreshStatus({scope,isCurrent}){
  // Read current source status separately. Never replace the viewed snapshot,
  // selected incident, map geometry, draft, or frozen replay with this response.
  try{
    const latest=await client.request(client.path('snapshot')+latestScopeQuery(s),{slot:'refresh-status'});
    if(!isCurrent()||scope!==refreshScope()||document.visibilityState!=='visible')return;
    s.sourceStatus=latest.sources;s.lastCheckedAt=new Date().toISOString();s.connection='connected';
    s.pendingRecords=newRecordSummary(s.ws,latest);renderDataState();
  }catch(error){
    if(error.name==='AbortError'||!isCurrent()||scope!==refreshScope())return;
    if(error.status===401){report(error);return;}
    s.connection='disconnected';renderDataState();
  }
}
function resetScope(id){
  snapshotVersion++;detailVersion++;lookupCounter++;stop();refresh.stop();client.switchScope(id,client.csrf);drafts.clear();
  s.loadedQuery=null;
  Object.assign(s,{org:id,ws:null,selected:'',asset:'',ticket:'',type:'',hours:24,anchor:null,at:null,focusAsset:'',returnMap:null,assetDetail:null,ticketDetail:null,investigation:null,ticketQuery:'',hiddenSheet:false,expanded:false,view:'map',recorded:[],recordingScope:null,sourceStatus:null,lastCheckedAt:null,connection:null,pendingRecords:null});
  closePanel();$('rail').classList.remove('open');$('shell').hidden=true;$('gate').hidden=false;
  for(const id of ['rail','command','data-state','map-summary','map-tools','sheet','surface','dock','notice','panel-content','selection-status'])$(id).replaceChildren();
  $('globe').style.visibility='hidden';
  globe?.setEvents([],{selectedId:null});lastGlobeEvents='';document.body.classList.remove('reduced-dock');
  document.documentElement.style.removeProperty('--accent');
}
function loading(text){$('shell').hidden=true;$('gate').hidden=false;draw('gate',html`<div class="gate-card glass"><img src="${terminalPath('/assets/core-symbol.svg')}" alt="" width="35" height="40"><h1>KORVNT Terminal</h1><p role="status">${text}</p></div>`);}
function showLogin(message=''){
  refresh.stop();
  $('gate').hidden=false;$('shell').hidden=true;
  const localPreview=document.documentElement.dataset.operationsPreview==='readonly';
  draw('gate',html`<section class="gate-card glass"><div class="gate-brand"><img src="${terminalPath('/assets/core-symbol.svg')}" alt="" width="35" height="40"><strong>KORVNT</strong></div><h1>Terminal access</h1><p>${localPreview?'Local preview. Sign-in is disabled. Explore the read-only demo below.':terminalBasePath?'Sign in to KORVNT with your existing Nortivo owner account and authenticator code.':'Sign in to your private operations workspace.'}</p><form id="login-form"><fieldset ${localPreview?'disabled':''}>
    <label>Email<input type="email" name="email" required autocomplete="username"></label><label>Password<input name="password" type="password" required autocomplete="current-password"></label>
    <label>Authenticator code <small>${terminalBasePath?'Required for owner access':'Required for privileged accounts'}</small><input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" ${terminalBasePath?'required':''}></label>
    <p class="error" role="status">${message}</p><button type="submit" class="button primary">Sign in</button></fieldset></form><div class="actions"><a href="${terminalPath('/?demo=1')}">Explore the demo ${glyph('arrow')}</a></div><div class="gate-note">KORVNT Terminal · Alpha</div></section>`);
}
async function sessionOpen(session){
  s.orgs=session.organizations||[];client.csrf=session.csrfToken||'';
  s.actor=s.demo?'demo':session.user?.id;
  if(!s.orgs.length&&!demo){showLogin('No organization has granted this account access.');return;}
  const resume=restoreView?.actor===s.actor&&s.orgs.some(o=>o.id===restoreView.org)?restoreView.org:null;
  await switchOrg(resume||s.orgs.find(o=>o.name==='KORVNT Operations')?.id||s.orgs[0]?.id||'demo-operations');
}
async function switchOrg(org){
  resetScope(org);loading('Loading authorized records…');
  if(restoreView?.actor===s.actor&&restoreView.org===org){
    const r=restoreView;
    if(['map','assets','tickets','markets'].includes(r.view))s.view=r.view;
    for(const k of ['selected','asset','ticket','focusAsset'])if(typeof r[k]==='string'&&r[k].length<150)s[k]=r[k];
    if(types.includes(r.type))s.type=r.type;if([6,24,168,720].includes(r.hours))s.hours=r.hours;
    if(Number.isFinite(Date.parse(r.anchor)))s.anchor=r.anchor;
    if(s.anchor&&Number.isFinite(Date.parse(r.at))&&r.at<=s.anchor)s.at=r.at;
    const back=r.returnMap;
    if(back&&typeof back.selected==='string'&&back.selected.length<150&&[6,24,168,720].includes(back.hours)){
      s.returnMap={selected:back.selected,hours:back.hours,type:types.includes(back.type)?back.type:'',at:Number.isFinite(Date.parse(back.at))?back.at:null,anchor:Number.isFinite(Date.parse(back.anchor))?back.anchor:null,focusAsset:typeof back.focusAsset==='string'?back.focusAsset.slice(0,149):''};
    }
  }
  restoreView=null;
  try{await snapshot();}catch(error){if(error.name==='AbortError')return;loadFailure(error);}
}
function loadFailure(error){
  if(error.status===401&&!demo){showLogin('Sign in to access this workspace.');return;}
  draw('gate',html`<div class="gate-card glass"><h1>Workspace unavailable</h1><p role="status">${error.message}</p><div class="actions">${action('Retry','reload')}<a href="${terminalPath('/?demo=1')}">Open demonstration</a></div></div>`);
}
function installGlobe(){
  if(globe)return;
  try{globe=new KorvntGlobe($('globe'),{onSelect:id=>openEvent(id,{keyboard:keyboardInput}),onState:state=>{
    globeState=state;mapSummary();$('globe').setAttribute('aria-label',state.available?'Interactive incident globe':state.message+' Events remain available in the ledger.');
  }});appearance();}catch{globeState={mode:'list',available:false};}
}
function reconcile(){
  const events=currentEvents();if(!events.some(e=>e.id===s.selected))s.selected=firstEvent(events)?.id||'';
  if(!s.asset)s.asset=s.ws.assets.find(a=>!s.type||a.type===s.type)?.id||'';
  if(!s.ticket)s.ticket=s.ws.tickets[0]?.id||'';
}
async function snapshot({append=false}={}){
  const version=++snapshotVersion,org=s.org;
  const read=async(query='')=>{
    try{return await client.request(client.path('snapshot')+query,{slot:'snapshot'});}
    catch(error){
      if(version!==snapshotVersion||org!==s.org)throw new DOMException('Scope changed','AbortError');
      if(s.ws&&s.loadedQuery&&error.name!=='AbortError'&&error.status!==401){
        Object.assign(s,s.loadedQuery);reconcile();render();
        if(!error.status)throw new Error('Connection lost. Showing the last loaded records. Reload to retry.',{cause:error});
      }
      throw error;
    }
  };
  let anchor=s.anchor;
  if(!anchor&&s.hours!==24){
    const recent=await read();
    if(version!==snapshotVersion||org!==s.org)return;anchor=recent.dataset.to;
  }
  let query=rangeQuery(anchor,s.hours,s.type,s.focusAsset,s.at);
  if(!anchor&&(s.type||s.focusAsset)){
    const scope=new URLSearchParams();if(s.type)scope.set('type',s.type);if(s.focusAsset)scope.set('asset',s.focusAsset);query='?'+scope;
  }
  if(append&&s.ws?.page?.nextCursor)query+=(query?'&':'?')+'cursor='+encodeURIComponent(s.ws.page.nextCursor);
  const ws=await read(query);
  if(version!==snapshotVersion||org!==s.org)return;
  if(!s.anchor)s.anchor=ws.dataset.to;
  s.loadedQuery={hours:s.hours,type:s.type,focusAsset:s.focusAsset,at:s.at,anchor:s.anchor};
  s.bounds={from:Date.parse(s.anchor)-s.hours*3600000,to:Date.parse(s.anchor)};
  if(append&&s.ws){const seen=new Set(s.ws.events.map(e=>e.id));ws.events=[...s.ws.events,...ws.events.filter(e=>!seen.has(e.id))];}
  s.ws=ws;s.connection='connected';s.lastCheckedAt=new Date().toISOString();s.sourceStatus=ws.sources;
  const recordingScope=JSON.stringify([s.org,s.type,s.focusAsset,s.hours,s.anchor]);
  if(recordingScope!==s.recordingScope)s.pendingRecords=null;
  if(!s.at||recordingScope!==s.recordingScope){
    s.recorded=ws.events.map(e=>({id:e.id,observedAt:e.observedAt}));
    s.recordingScope=recordingScope;
  }
  if(!moduleEnabled(s,s.view))s.view=['map','assets','tickets'].find(view=>moduleEnabled(s,view))||'map';
  const accent=ws.organization.configuration?.accent;
  if(!s.demo&&/^#[0-9a-f]{6}$/i.test(accent))document.documentElement.style.setProperty('--accent',accent);
  reconcile();lastGlobeEvents='';$('gate').hidden=true;$('shell').hidden=false;installGlobe();render();
  if(!readyMarked){
    readyMarked=true;performance.mark('korvnt-ready');
    document.documentElement.dataset.workspaceLoadMs=performance.now().toFixed(1);
  }
}
function syncGlobe(){
  if(!globe||!s.ws)return;
  const events=currentEvents(),signature=[s.org,s.type,s.focusAsset,s.at,s.ws.dataset.from,s.ws.dataset.to,events.map(e=>e.id).join('|')].join('/');
  if(signature!==lastGlobeEvents){lastGlobeEvents=signature;globe.setEvents(events,{selectedId:s.selected,assetId:s.focusAsset||null,from:s.ws.dataset.from,to:s.ws.dataset.to});}
  else globe.select(s.selected||null);
}
// Public, same-origin snapshots never need a workspace token or customer identifier.
async function showMarketDesk(){
  const surface=$('surface');
  if(surface.querySelector('.market-desk'))return;
  const root=document.createElement('div');
  root.className='market-desk';
  root.setAttribute('aria-busy','true');
  root.textContent='Loading weekly reports…';
  surface.replaceChildren(root);
  try{
    const [{mountMarkets},response]=await Promise.all([
      import('./markets.mjs'),
      fetch(terminalPath('/assets/market-readings.json'),{credentials:'omit',referrerPolicy:'no-referrer'})
    ]);
    if(!response.ok)throw Error('No market snapshot');
    const readings=await response.json();
    if(root.isConnected&&s.view==='markets')mountMarkets(root,readings);
  }catch{
    if(root.isConnected)root.innerHTML=String(empty('Market data unavailable','The public snapshot could not be loaded.',action('Try again','reload-markets')));
  }finally{root.removeAttribute('aria-busy');}
}
function mapSummary(){
  if(!globeState||!s.ws||s.view!=='map')return;
  const {available,plotted,total,unknown}=globeState;
  draw('map-summary',html`<span>${glyph('globe')} Incident map</span>
    <small>${available?plotted+' mapped connection'+(plotted===1?'':'s'):total+' events'}${unknown?' · '+unknown+' unlocated':''}</small>`);
  document.body.classList.toggle('map-offline',!available);
}
function closeNavigation(){
  $('rail').classList.remove('open');
  $('mobile-menu').setAttribute('aria-expanded','false');
}
function render(){
  if(!s.ws)return;
  history.replaceState({korvntView:Object.fromEntries(['actor','org','view','type','selected','asset','ticket','hours','anchor','at','focusAsset','returnMap'].map(k=>[k,s[k]]))},'');
  const map=s.view==='map',events=map?currentEvents():[],event=events.find(e=>e.id===s.selected);
  const switched=$('shell').dataset.view!==s.view;
  $('shell').dataset.view=s.view;
  if(switched){$('surface').replaceChildren();$('surface').scrollTop=0;}
  const scroll=$('rail').querySelector('.feed')?.scrollTop;
  draw('rail',railView(s,events));draw('command',commandView(s));
  const feed=$('rail').querySelector('.feed');
  if(feed){
    feed.scrollTop=scroll||0;
    const item=feed.querySelector('[aria-pressed=true]');
    if(item)feed.scrollTop=Math.max(item.offsetTop+item.offsetHeight-feed.clientHeight,Math.min(feed.scrollTop,item.offsetTop));
  }
  renderDataState();
  $('mobile-menu').innerHTML=String(glyph('menu'));
  $('map-summary').hidden=!map;
  $('globe').style.visibility=map?'visible':'hidden';$('sheet').hidden=!map||!event||s.hiddenSheet;$('surface').hidden=map;$('dock').hidden=!map;$('map-tools').hidden=!map;
  if(map){
    if(event&&!s.hiddenSheet)draw('sheet',eventSheet(event,selectedAsset(event),s.ws.sources.find(src=>src.id===event.sourceId),events,s.expanded));
    draw('dock',dockView(s,events,event));document.body.classList.toggle('reduced-dock',s.minDock);
    draw('map-tools',html`${iconButton('Zoom in','zoom-in','plus')}${iconButton('Zoom out','zoom-out','minus')}${iconButton('Reset geographic view','reset-globe','focus')}${iconButton('Open event ledger','ledger','list')}${s.hiddenSheet&&event?action('Incident details','show-sheet','','text-btn'):''}${s.focusAsset?action('Clear system focus','clear-focus','','text-btn'):''}`);
    if(!event&&!s.hiddenSheet){
      $('sheet').hidden=false;
      draw('sheet',html`<div class="sheet-title"><h1>${s.focusAsset?'System focus':'Security incident map'}</h1>${iconButton('Close map summary','hide-sheet','close')}</div>
        ${empty('No recorded events in this scope',s.ws.sources?.some(src=>src.lastObservedAt)?'Try another time range or asset type.':'Connect a verified event source to see observed relationships and evidence.',action('Source configuration','sources'))}`);
    }
    $('sheet').classList.toggle('expanded',Boolean(event&&s.expanded));
    mapSummary();
    document.body.classList.toggle('wide-map',s.hiddenSheet);
  }else if(s.view==='markets')void showMarketDesk();
  else if(s.view==='assets')draw('surface',assetWorkspace(s,can));
  else if(s.view==='tickets')draw('surface',supportWorkspace(s,can,drafts.get(draftKey('reply',s.ticket))));
  syncGlobe();syncRefresh();
}
async function openSection(view,{preserve=false}={}){
  if(!Object.hasOwn({assets:1,map:1,tickets:1,markets:1},view))return;
  if(!moduleEnabled(s,view)){say('This module is disabled for the current deployment.');return;}
  stop();closePanel();closeNavigation();
  s.view=view;if(!preserve)s.returnMap=null;render();$('workspace').focus({preventScroll:true});
  if(view==='map'){requestAnimationFrame(()=>globe?.resize());return;}
  if(view==='assets'&&s.asset)await loadDetail('assets',s.asset);
  if(view==='tickets'&&s.ticket)await loadDetail('tickets',s.ticket);
}
async function loadDetail(kind,id){
  const version=++detailVersion,active=s.org;
  try{
    const result=await client.request(client.path(kind+'/'+encodeURIComponent(id)),{slot:'detail'});
    if(active!==s.org||version!==detailVersion)return;
    if(kind==='assets'&&s.view==='assets'&&s.asset===id)s.assetDetail={...result.asset,verification:result.verification};
    else if(kind==='tickets'&&s.view==='tickets'&&s.ticket===id)s.ticketDetail=result.ticket;
    else return;
    render();
  }catch(error){report(error);}
}
function rememberMap(){if(s.view==='map'&&!s.returnMap)s.returnMap={selected:s.selected,type:s.type,at:s.at,anchor:s.anchor,hours:s.hours,focusAsset:s.focusAsset};}
async function openAsset(id){
  if(!id)return;rememberMap();s.asset=id;s.assetDetail=null;
  await openSection('assets',{preserve:true});
}
async function openTicket(id){
  if(!id)return;rememberMap();s.ticket=id;s.ticketDetail=null;
  await openSection('tickets',{preserve:true});
}
function announceEvent(keyboard){
  announceSelectedIncident(selectedEvent(),$('selection-status'),$('sheet').querySelector('h1'),keyboard);
}
function openEvent(id,{keyboard=false}={}){
  if(!moduleEnabled(s,'map')){say('The incident map is disabled for this deployment.');return;}
  if(!s.ws.events.some(e=>e.id===id))return;
  const started=performance.now();
  if(keyboard)modalReturn=null;
  stop();closeNavigation();closePanel();s.selected=id;s.hiddenSheet=false;s.view='map';s.returnMap=null;render();globe?.resize();announceEvent(keyboard);
  performance.clearMarks('korvnt-incident-selected');performance.mark('korvnt-incident-selected');
  document.documentElement.dataset.lastSelectionMs=(performance.now()-started).toFixed(1);
}
async function returnToMap(){
  const previous=s.returnMap;
  if(previous)Object.assign(s,previous);s.returnMap=null;s.view='map';s.hiddenSheet=false;closePanel();
  await snapshot();globe?.resize();
}
async function setType(type,fromSheet=false){
  s.type=s.type===type&&!fromSheet?'':type;s.assetDetail=null;s.asset='';s.focusAsset='';s.returnMap=null;s.hiddenSheet=false;
  stop();await snapshot();if(s.view==='assets'&&s.asset)await loadDetail('assets',s.asset);
}
function prefsPanel(){
  dialog('Workspace settings',html`${rows([['Organization',s.ws.organization.name],['Access',s.demo?'Read-only demonstration':s.orgs.find(o=>o.id===s.org)?.role],['Dataset',s.ws.dataset.label]])}
  <h3>Appearance</h3><label class="choice"><input id="opaque" type="checkbox" ${prefs.opaque?'checked':''}>Solid working surfaces</label>
  <label class="choice"><input id="still" type="checkbox" ${prefs.still?'checked':''}>Reduce motion</label>
  <h3>Keyboard shortcuts</h3>${rows([['Search','⌘ K or Ctrl K'],['Next / previous event','J / K'],['Close dialog','Esc']])}
  <h3>Local performance</h3>${rows([['Navigation to workspace ready',document.documentElement.dataset.workspaceLoadMs+' ms'],['Last incident selection',document.documentElement.dataset.lastSelectionMs?document.documentElement.dataset.lastSelectionMs+' ms':'No selection measured'],['Geographic renderer',globeState?.message||'Initializing']])}<p class="fine">Timings cover this browser and the current page. Map imagery can continue loading after the workspace opens.</p>
  <div class="actions">${action('Audit history','audit')}${action('Sources','sources')}${s.demo?html`<a href="${terminalPath('/')}">Private sign-in</a>`:action('Sign out','logout')}</div>`,'settings');
}
function metricPanel(key){
  const m=s.ws.metrics?.[key],ids=new Set((Array.isArray(m)?m:[m]).flatMap(x=>x?.recordIds||[]));
  const candidates=[...s.ws.events.map(e=>({id:e.id,title:e.title,action:'event'})),...s.ws.assets.map(a=>({id:a.id,title:a.name,action:'asset'})),...s.ws.investigations.map(i=>({id:i.id,title:i.title,action:'open-investigation'})),...s.ws.recoveries.map(r=>({id:r.id,title:r.currency+' '+(r.value??r.amount??'')+' · '+(r.status||'Recorded'),action:'recovery'}))];
  const records=[...ids].map(id=>candidates.find(x=>x.id===id)||{id,title:id});
  dialog(metricName(s,key),html`<h3>${metricValue(key,s.ws.metrics)}</h3><p>${stamp(s.ws.dataset.from)} – ${stamp(s.ws.dataset.to)}. ${s.ws.coverage?.note||''}</p>
    ${records.length?html`<ul class="record-list">${records.map(x=>html`<li>${x.action?action(x.title,x.action,x.id,'text-btn'):x.title}</li>`)}</ul>`:empty('No supporting records in this scope','A dash indicates that a verified value is unavailable.')}
    ${s.ws.page?.hasMore?action('Load more supporting events','metric-more',key):''}`,'metric');
}
function sourcePanel(){dialog('Sources',sourcesView(s),'sources');}
function ledger(){dialog('Event ledger',ledgerView(s,currentEvents()),'ledger');}
async function comparePeriods(){
  const current=s.ws,from=Date.parse(current.dataset.from),end=Date.parse(current.dataset.to),duration=end-from,priorTo=from-1;
  const params=new URLSearchParams({from:new Date(priorTo-duration).toISOString(),to:new Date(priorTo).toISOString()});
  if(s.type)params.set('type',s.type);if(s.focusAsset)params.set('asset',s.focusAsset);
  dialog('Compare recorded periods',html`<p>Reading the preceding window in the same asset scope…</p>`,'compare');
  let prior;
  try{prior=await client.request(client.path('snapshot?'+params),{slot:'compare'});}
  catch(error){
    if(error.name==='AbortError'||s.panel!=='compare'||s.ws!==current)return;
    if(error.status===401){report(error);return;}
    dialog('Compare recorded periods',empty('Comparison unavailable','The previous period could not be loaded.',action('Try again','compare')),'compare');
    return;
  }
  if(s.panel!=='compare'||s.ws!==current)return;
  const amounts=[['Event records',countEvents(prior),countEvents(current)],
    ...['blockedRequests','resolvedIncidents','verifiedReturnsByCurrency'].map(k=>[metricName(s,k),metricValue(k,prior.metrics),metricValue(k,current.metrics)])];
  dialog('Compare recorded periods',html`<p>Previous: ${stamp(prior.dataset.from)} – ${stamp(prior.dataset.to)}.</p><p>Selected: ${stamp(current.dataset.from)} – ${stamp(current.dataset.to)}.</p>
    ${table(['Measure','Previous','Selected'],amounts)}
    <p class="fine">${prior.coverage?.partial||current.coverage?.partial?'One or both record sets have partial coverage. ':''}Missing reports do not establish that no activity occurred. Verified currencies stay separate.</p>
    <h3>Events in the previous window</h3>${prior.events.length?table(['Event','Observed'],prior.events.map(e=>[action(e.title,'scoped-event',e.id,'text-btn'),stamp(e.observedAt)])):empty('No stored events','No records were returned for the preceding window.')}`,'compare');
}
const countEvents=ws=>ws.page?.total??ws.events.length;
function eventDialog(mode){
  const e=selectedEvent();if(!e)return;
  if(mode==='evidence'){
    dialog('Incident evidence',html`<h3>${e.title}</h3><p>${e.explanation}</p>${rows([['Incident',e.incidentId],['Evidence type',titleCase(e.evidenceKind)],['Provider record',e.sourceRecordRef],['Observed',stamp(e.observedAt)],['Ingested',stamp(e.ingestedAt)],['Severity',titleCase(e.severity)],['Source IP',e.source?.ip],['Location derivation',e.source?.location?.derivation||'Unknown']])}
    ${(e.evidence||[]).map(item=>html`<p><strong>${item.label}</strong> &nbsp; ${item.value}<br><small>${item.sourceRef||''}</small></p>`)}
    <p class="fine">The curve represents an observed relationship between recorded endpoints. Infrastructure geography is approximate.</p>${action('Open investigation','investigation','','button primary')}`,'evidence');
  }else if(mode==='responses'){
    dialog('Recorded response history',html`<h3>${e.title}</h3><p>Outcome recorded by the source: ${titleCase(e.outcome)}.</p>
    ${e.responseHistory?.length?table(['Action','Recorded state','Time'],e.responseHistory.map(r=>[r.action||r.label||r.description||r.type,titleCase(r.state||r.status||r.outcome)||'Source record',stamp(r.at||r.time||r.createdAt)])):empty('No response history recorded','No remote enforcement control is enabled in this workspace.')}
    ${action('Inspect evidence','evidence')}`,'responses');
  }else related(selectedAsset(e));
}
function related(asset){
  if(!asset){say('No system is available in the current scope.');return;}
  const related=s.ws.assets.filter(a=>asset.relatedAssetIds?.includes(a.id));
  dialog('Related systems',html`<h3>${asset.name}</h3><p>Relationships declared in the authorized inventory.</p>
    ${related.length?table(['System','Type'],related.map(a=>[action(a.name,'asset',a.id,'text-btn'),typeName[a.type]])):empty('No related assets recorded','Add verified relationships through the authorized source.')}
    ${action('Focus this system','focus-asset',asset.id,'button','focus')}`,'related');
}
function searchPanel(){
  dialog('Search workspace',html`<input type="search" id="command-search" class="search-input" aria-label="Search records" placeholder="Search incidents, systems, IPs, tickets…" autocomplete="off">
    <div id="search-results" role="region" aria-live="polite"></div>`,'search','command-search');
  searchRecords('');
}
async function searchRecords(query){
  const seq=++lookupCounter;
  const commands=[['assets','Website security'],['map','Security incident map'],['tickets','Client support tickets'],['markets','Hedge fund data']].filter(([v,l])=>moduleEnabled(s,v)&&l.toLowerCase().includes(query.toLowerCase()));
  if(!$('search-results'))return;
  draw('search-results',html`<div class="record-list">${commands.map(([k,n])=>action(n,'nav',k,'queue-row'))}</div><p>${query.trim()?'Searching current scope…':'Enter a name, record identifier or IP address.'}</p>`);
  if(!query.trim())return;
  try{
    const {results}=await client.request(client.path('search?q='+encodeURIComponent(query)),{slot:'search'});
    if(seq!==lookupCounter||s.panel!=='search')return;
    draw('search-results',html`<div class="record-list">${commands.map(([k,n])=>action(n,'nav',k,'queue-row'))}
    ${(results||[]).map(r=>action(r.title+' · '+titleCase(r.kind),'search-result',JSON.stringify({kind:r.kind,id:r.id,assetId:r.assetId,incidentId:r.incidentId,ticketId:r.ticketId}),'queue-row'))}</div>${!results?.length&&!commands.length?empty('No matching records','Try another term within your current permissions.') :''}`);
  }catch(err){if(seq===lookupCounter&&s.panel==='search'&&err.name!=='AbortError')$('search-results').textContent=err.message;}
}
function entryForm(title,form,key){dialog(title,html`${form}<p class="error" id="form-error" role="status"></p>`,key);}
function registration(){
  if(!can('asset.write'))return;
  entryForm('Register an authorized asset',html`<form id="asset-form"><label>System type<select name="type" id="asset-type">${types.map(t=>html`<option value="${t}" ${s.type===t?'selected':''}>${typeName[t]}</option>`)}</select></label>
    <label>System name<input name="name" required minlength="2" maxlength="100"></label><label>Owner<input name="owner" maxlength="100"></label><label id="address-label"></label>
    <p class="fine">Website checks require an approved host and proof of ownership. Other assets remain unconfigured until a verified source reports activity.</p><button type="submit" class="button primary">Register asset</button></form>`,'register');
  addressField();
}
function addressField(){
  const type=$('asset-type').value,[key,label,example]={website:['hostname','Website hostname','www.example.org'],network:['segment','Authorized network segment','Office network'],api:['endpoint','API endpoint','https://api.example.org/v1']}[type];
  draw('address-label',html`${label}<input name="${key}" required maxlength="${type==='network'?150:type==='api'?280:253}" placeholder="${example}">`);
}
function createTicketForm(){
  if(!can('ticket.write'))return;
  const event=selectedEvent(),active=s.panel==='investigation'?s.investigation:null;
  const link=active?.incidentId||(s.view==='map'?event?.incidentId:'')||'';
  const id=active?.id||'',priority=s.ws.organization.configuration?.workflow?.ticketPriority||'normal';
  entryForm('Create support ticket',html`<form id="ticket-form" data-incident="${link}" data-investigation="${id}"><label>Subject<input name="title" maxlength="160" required value="${link?(s.investigation?.title||event?.title||''):''}"></label>
    <label>Priority<select name="priority">${['normal','low','high','urgent'].map(p=>html`<option value="${p}" ${p===priority?'selected':''}>${titleCase(p)}</option>`)}</select></label>
    ${link?html`<small>Linked incident · ${link}</small>`:''}<button class="button primary" type="submit">Create ticket</button></form>`,'new-ticket');
}
async function investigationPanel(id){
  const e=selectedEvent();
  const existing=id?s.ws.investigations.find(i=>i.id===id):s.ws.investigations.find(i=>i.incidentId===e?.incidentId);
  const target=id||existing?.id;
  if(!target&&!e){say('Select an incident first.');return;}
  if(!target){
    s.investigation=null;
    entryForm('Incident investigation',html`<h3>${e.title}</h3><p>${e.incidentId} · ${e.explanation}</p>
      ${can('investigation.write')?html`<form id="investigation-form" data-incident="${e.incidentId}"><label>Investigation title<input name="title" value="${e.title}" required maxlength="160"></label>
      <label>Initial internal note<textarea name="note" rows="3" maxlength="2000"></textarea></label><button class="button primary" type="submit">Open investigation</button></form>`:empty('No investigation created',s.demo?'The public demonstration is read-only.':'Your role can read existing investigations.')}`,'investigation');return;
  }
  dialog('Investigation',html`<p>Loading case records…</p>`,'investigation');
  const org=s.org;
  try{
    const {investigation:i}=await client.request(client.path('investigations/'+encodeURIComponent(target)),{slot:'investigation'});
    if(org!==s.org||s.panel!=='investigation')return;s.investigation=i;
    const linked=s.ws.tickets.filter(t=>t.investigationId===i.id||t.incidentId===i.incidentId);
    entryForm('Investigation',html`<h3>${i.title}</h3>${rows([['Case',i.id],['Incident',i.incidentId],['Owner',i.owner||'Unassigned'],['Status',titleCase(i.status)],['Time range',stamp(i.from)+' – '+stamp(i.to)]])}
      <h3>Internal notes</h3>${i.notes?.length?html`<ul class="messages">${i.notes.map(n=>html`<li><small>${n.author||n.owner||'Analyst'} · ${stamp(n.createdAt||n.at)}</small><p>${n.text||n.note}</p></li>`)}</ul>`:html`<p>No internal notes recorded.</p>`}
      ${can('investigation.write')?html`<form id="note-form" data-case="${i.id}"><label>Internal note<textarea name="text" required maxlength="2000" rows="3">${drafts.get(draftKey('note',i.id))?.text||''}</textarea></label><button type="submit" class="button">Save internal note</button></form>`:''}
      <h3>Linked tickets</h3><div class="actions">${linked.map(t=>action(t.id+' · '+t.title,'ticket',t.id,'text-btn'))}${can('ticket.write')?action('Create linked ticket','new-ticket'):''}</div>
      ${i.activity?.length?html`<h3>Activity history</h3><ul>${i.activity.map(a=>html`<li>${stamp(a.at||a.createdAt)} · ${a.label||a.action||a.type||'Recorded update'}</li>`)}</ul>`:''}`,'investigation');
  }catch(err){if(s.panel==='investigation')dialog('Investigation unavailable',html`<p>${err.message}</p>`,'investigation');}
}
function auditPanel(){
  const audit=s.ws.audit||[];
  dialog('Workspace audit history',audit.length?table(['Recorded','Action','Record'],audit.map(a=>[stamp(a.createdAt||a.at||a.time),titleCase(a.action||a.type),a.targetId||a.recordId||a.resource||a.reference||'—'])):empty('No accessible audit records','Audit history is limited to your organization, permissions and selected window.'),'audit');
}
async function incidentByRef(ref,options){
  const e=s.ws.events.find(e=>e.id===ref||e.incidentId===ref);
  if(e){openEvent(e.id,options);return;}
  const {results}=await client.request(client.path('search?q='+encodeURIComponent(ref)),{slot:'linked-incident'});
  const match=results.find(r=>r.kind==='event'&&(r.id===ref||r.incidentId===ref));
  if(match)await openScopedEvent(match.id,options);else say('This incident is unavailable in your current permissions.');
}
async function openScopedEvent(id,{keyboard=false}={}){
  if(!moduleEnabled(s,'map')){say('The incident map is disabled for this deployment.');return;}
  if(currentEvents().some(e=>e.id===id)){openEvent(id,{keyboard});return;}
  const {event}=await client.request(client.path('events/'+encodeURIComponent(id)),{slot:'linked-event'});
  stop();if(keyboard)modalReturn=null;closePanel();s.anchor=new Date(Date.parse(event.observedAt)+1000).toISOString();s.hours=24;s.at=null;
  s.type='';s.focusAsset='';s.view='map';s.selected=event.id;s.hiddenSheet=false;await snapshot();globe?.resize();
  announceEvent(keyboard);say('Showing the recorded window around this incident.');
}
async function play(){
  if(s.playing){stop();render();return;}
  const ordered=(s.recorded||[]).filter(e=>!s.at||e.observedAt>=s.at).sort((a,b)=>Date.parse(a.observedAt)-Date.parse(b.observedAt));
  if(!ordered.length){say('No recorded observations are available to replay.');return;}
  s.playing=true;const org=s.org,session=Symbol();s.playSession=session;
  const active=()=>s.playing&&org===s.org&&session===s.playSession;
  let index=0;const tick=async()=>{
    if(!active())return;
    const e=ordered[index++];s.at=e.observedAt;s.selected=e.id;s.hiddenSheet=false;
    try{await snapshot();}catch(err){if(active()){stop();report(err);}return;}
    if(!active())return;
    if(index===ordered.length){stop();render();return;}
    playTimer=setTimeout(tick,prefs.still?1600:1200);
  };await tick();
}
const controls={
  'reload-markets':()=>{$('surface').replaceChildren();return showMarketDesk();},
  close:()=>closePanel(),nav:id=>openSection(id),asset:openAsset,ticket:openTicket,event:openEvent,incident:incidentByRef,return:returnToMap,
  scope:setType,'sheet-scope':t=>setType(t,true),'inventory-type':t=>setType(t,true),'inventory-all':()=>setType(''),
  search:searchPanel,sources:sourcePanel,settings:prefsPanel,ledger,compare:comparePeriods,'scoped-event':openScopedEvent,metric:metricPanel,register:registration,'new-ticket':createTicketForm,
  evidence:()=>eventDialog('evidence'),responses:()=>eventDialog('responses'),related:()=>eventDialog('related'),'asset-related':id=>related(s.ws.assets.find(a=>a.id===id)),
  investigation:()=>investigationPanel(),'open-investigation':id=>investigationPanel(id),audit:auditPanel,
  'expand-incident':()=>{
    s.expanded=!s.expanded;
    const button=$('sheet').querySelector('.grow-sheet');
    $('sheet').classList.toggle('expanded',s.expanded);
    button.setAttribute('aria-expanded',String(s.expanded));
    button.setAttribute('aria-label',s.expanded?'Restore map':'Expand incident');
  },
  'hide-sheet':()=>{s.hiddenSheet=true;s.expanded=false;render();},'show-sheet':()=>{s.hiddenSheet=false;render();},
  'zoom-in':()=>globe?.zoomIn?.(),'zoom-out':()=>globe?.zoomOut?.(),'reset-globe':()=>globe?.reset(),
  'dock-size':()=>{closePanel();s.minDock=!s.minDock;render();},
  'more-events':async()=>{await snapshot({append:true});ledger();},'metric-more':async id=>{await snapshot({append:true});metricPanel(id);},
  'focus-asset':async id=>{const a=s.ws.assets.find(x=>x.id===id);if(!a)return;closePanel();s.focusAsset=id;s.type='';s.view='map';s.returnMap=null;s.hiddenSheet=false;await snapshot();globe?.focusAsset(a);if(!a.location)say('This asset has no verified geographic location. Its events remain available in the ledger.');},
  'clear-focus':async()=>{s.focusAsset='';await snapshot();globe?.reset();},
  latest:async()=>{stop();refresh.stop();s.at=null;if(!s.demo)s.anchor=null;await snapshot();s.pendingRecords=null;renderDataState();},play,
  reload:()=>s.org?switchOrg(s.org):boot(),
  recovery:id=>{const r=s.ws.recoveries.find(r=>r.id===id);if(r)dialog('Verified recovery',rows(Object.entries(r).filter(([k,v])=>k!=='orgId'&&['string','number'].includes(typeof v)).map(([k,v])=>[titleCase(k),v])),'recovery');},
  proof:()=>dialog('Website ownership instructions',verification(s.assetDetail?.verification),'proof'),
  finding:async id=>{if(!s.ws.events.some(e=>e.id===id)){const {event}=await client.request(client.path('events/'+encodeURIComponent(id)),{slot:'finding'});dialog('Finding evidence',html`<h3>${event.title}</h3><p>${event.explanation}</p>${rows([['Observed',stamp(event.observedAt)],['Source record',event.sourceRecordRef],...(event.evidence||[]).map(v=>[v.label,v.value])])}`,'finding');return;}openEvent(id);eventDialog('evidence');},
  'search-result':async(raw,options)=>{const r=JSON.parse(raw);if(r.kind==='ticket')return openTicket(r.id);
    if(r.kind==='investigation')return investigationPanel(r.id);if(['asset','system','network','website','api'].includes(r.kind))return openAsset(r.assetId||r.id);
    return r.kind==='event'?openScopedEvent(r.id,options):incidentByRef(r.incidentId||r.id,options);},
  'verify-asset':id=>assetOperation(id,'verify'),'check-asset':id=>assetOperation(id,'check'),
  logout:async()=>{await client.request('/api/logout',{body:{}});resetScope('');history.replaceState(null,'');client.csrf='';s.orgs=[];showLogin();}
};
async function assetOperation(id,operation){
  if(!can(operation==='check'?'asset.check':'asset.write'))return;
  try{const attempt=readDraft('check',id,operation,'');const result=await client.request(client.path('assets/'+encodeURIComponent(id)+'/'+operation),{body:{requestId:attempt.requestId}});
    drafts.delete(draftKey('check',id));await afterWrite();await loadDetail('assets',id);
    dialog(operation==='verify'?'Ownership verification':'Recorded website check',html`<p>${result.message||result.result?.summary||result.check?.summary||'The server processed this request. The latest available record is shown below.'}</p>
      ${rows([['System',s.assetDetail?.name],['Verification',titleCase(s.assetDetail?.verificationState)],['Integration',titleCase(s.assetDetail?.integrationState)],['Last observation',stamp(s.assetDetail?.lastObservedAt)]])}`,'check');
  }catch(err){if(err.name!=='AbortError')dialog('Check unavailable',html`<p>${err.message}</p>${verification(s.assetDetail?.verification)}`,'check');}
}
function verification(value){
  return value?html`<h3>Ownership challenge</h3><p>${value.instructions||'Publish this authorization challenge on the registered HTTPS hostname.'}</p>${rows([['Method',titleCase(value.method)],['Path',value.path],['Proof value',value.token]])}`: '';
}
function readDraft(kind,id,text,visibility){
  const key=draftKey(kind,id),old=drafts.get(key);
  if(old?.text===text&&old?.visibility===visibility)return old;
  const draft={text,visibility,requestId:crypto.randomUUID(),failed:false};drafts.set(key,draft);return draft;
}
async function afterWrite(){
  s.anchor=anchorAfterWrite(s);
  try{await snapshot();}
  catch(err){
    if(err.name==='AbortError'||err.status===401)throw err;
    say('The change was saved. Reopen the record to refresh the workspace.');
  }
}
async function submitForm(form){
  const values=Object.fromEntries(new FormData(form)),button=form.querySelector('[type=submit]');if(button.disabled)return;
  const org=s.org,gen=client.generation;button.disabled=true;form.setAttribute('aria-busy','true');const restore=button.textContent;button.textContent='Saving…';
  try{
    if(form.id==='login-form'){const body={email:values.email,password:values.password};if(values.code)body.code=values.code;const auth=await client.request('/api/login',{body});await sessionOpen(auth);return;}
    if(s.demo)throw Error('The public demonstration is read-only.');
    if(form.id==='asset-form'){
      const token=readDraft('register','asset',JSON.stringify(values),'');
      const {asset,verification:v}=await client.request(client.path('assets'),{body:{...values,requestId:token.requestId}});
      drafts.delete(draftKey('register','asset'));await afterWrite();await openAsset(asset.id);dialog('Asset registered',html`<h3>${asset.name}</h3><p>${asset.verificationState==='verified'?'Ownership verified.':'The asset has been recorded for this organization.'}</p>${verification(v)}`,'registered');return;
    }
    if(form.id==='ticket-form'){
      const draft=readDraft('new-ticket',form.dataset.incident||'',JSON.stringify(values),'');
      const body={...values,requestId:draft.requestId};if(form.dataset.incident)body.incidentId=form.dataset.incident;if(form.dataset.investigation)body.investigationId=form.dataset.investigation;
      const {ticket}=await client.request(client.path('tickets'),{body});drafts.delete(draftKey('new-ticket',form.dataset.incident||''));await afterWrite();await openTicket(ticket.id);say('Ticket created.');return;
    }
    if(form.id==='investigation-form'){
      const id=form.dataset.incident,draft=readDraft('new-case',id,JSON.stringify(values),'');
      const {investigation}=await client.request(client.path('investigations'),{body:{...values,incidentId:id,requestId:draft.requestId}});
      drafts.delete(draftKey('new-case',id));await afterWrite();await investigationPanel(investigation.id);say('Investigation opened.');return;
    }
    const reply=form.id==='reply-form',id=reply?form.dataset.ticket:form.dataset.case,kind=reply?'reply':'note';
    const draft=readDraft(kind,id,values.text,values.visibility||'');
    try{
      await client.request(client.path((reply?'tickets/':'investigations/')+encodeURIComponent(id)+(reply?'/messages':'/notes')),{body:{...values,requestId:draft.requestId}});
      drafts.delete(draftKey(kind,id));await afterWrite();
      if(reply){await loadDetail('tickets',id);say(values.visibility==='internal'?'Internal note saved.':'Reply saved to the private ticket.');}
      else{await investigationPanel(id);say('Internal investigation note saved.');}
    }catch(err){draft.failed=true;throw err;}
  }catch(err){
    if(err.name==='AbortError'||gen!==client.generation||org!==s.org)return;
    const error=form.querySelector('.error')||$('form-error');if(error)error.textContent=err.message;else report(err);
    if(form.id==='reply-form'){render();say('Message unconfirmed. Your draft is ready to retry.');}
  }finally{if(button.isConnected){button.disabled=false;button.textContent=restore;form.removeAttribute('aria-busy');}}
}
document.addEventListener('click',e=>{
  const trigger=e.target.closest('[data-act]');if(!trigger)return;
  const act=trigger.dataset.act,fn=controls[act];
  const selection=['event','incident','scoped-event','search-result'].includes(act);
  if(trigger.closest('#rail')&&$('rail').classList.contains('open')){closeNavigation();$('mobile-menu').focus();}
  if(fn)Promise.resolve().then(()=>selection?fn(trigger.dataset.id,{keyboard:e.detail===0}):fn(trigger.dataset.id)).catch(report);
});
$('dismiss-nav').addEventListener('click',()=>{closeNavigation();$('mobile-menu').focus();});
$('mobile-menu').addEventListener('click',()=>{const open=$('rail').classList.toggle('open');$('mobile-menu').setAttribute('aria-expanded',String(open));});
document.addEventListener('submit',e=>{const form=e.target;if(!form.id)return;e.preventDefault();void submitForm(form);});
document.addEventListener('input',e=>{
  if(e.target.id==='command-search'){clearTimeout(searchTimer);searchTimer=setTimeout(()=>searchRecords(e.target.value),150);return;}
  if(e.target.id==='ticket-query'){const pos=e.target.selectionStart;s.ticketQuery=e.target.value;render();const next=$('ticket-query');next.focus();next.setSelectionRange(pos,pos);return;}
  if(e.target.id==='recorded-time'){const when=stamp(Number(e.target.value)*1000);$('time-caption').textContent='Replay · '+when;e.target.setAttribute('aria-valuetext',when);return;}
  const form=e.target.closest('form');if(form?.id==='reply-form'||form?.id==='note-form'){
    const reply=form.id==='reply-form';readDraft(reply?'reply':'note',reply?form.dataset.ticket:form.dataset.case,form.elements.text.value,reply?form.elements.visibility.value:'');
  }
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.id==='org-select')void switchOrg(t.value);
  if(t.id==='compact-type')void setType(t.value,true).catch(report);
  if(t.id==='time-range'){stop();s.hours=Number(t.value);s.at=null;void snapshot().catch(report);}
  if(t.id==='recorded-time'){
    stop();s.at=new Date(Number(t.value)*1000).toISOString();
    const keepFocus=document.activeElement===t;
    void snapshot().then(()=>{if(keepFocus&&document.activeElement===document.body)$('recorded-time')?.focus({preventScroll:true});}).catch(report);
  }
  if(t.id==='asset-type')addressField();
  if(t.id==='opaque'||t.id==='still'){prefs[t.id]=t.checked;try{localStorage.setItem('korvnt.appearance.v1',JSON.stringify(prefs));}catch{}appearance();}
});
document.addEventListener('keydown',e=>{
  keyboardInput=true;
  if(e.key==='Escape'&&$('rail').classList.contains('open')){$('rail').classList.remove('open');$('mobile-menu').setAttribute('aria-expanded','false');$('mobile-menu').focus();return;}
  if(e.key==='Escape'&&s.expanded&&!$('panel').open&&s.view==='map'&&$('sheet').querySelector('.grow-sheet')){
    controls['expand-incident']();return;
  }
  if(!s.ws||e.target.closest('input,textarea,select,[contenteditable=true]'))return;
  if($('panel').open||s.view==='markets')return;
  if(s.view==='map'&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&['j','k'].includes(e.key)){
    const events=currentEvents(),index=events.findIndex(item=>item.id===s.selected);
    const next=events[index+(e.key==='j'?1:-1)];
    if(next){e.preventDefault();openEvent(next.id,{keyboard:true});}
    return;
  }
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();searchPanel();}
});
document.addEventListener('pointerdown',()=>{keyboardInput=false;},{capture:true,passive:true});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible'){stop();if(s.ws)render();}syncRefresh();});
window.addEventListener('pagehide',()=>{stop();refresh.stop();clearTimeout(searchTimer);clearTimeout(toastTimer);client.switchScope('');globe?.destroy();globe=null;});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
async function boot(){
  try{if(demo){await sessionOpen({organizations:[{id:'demo-operations',name:'KORVNT Operations',capabilities:[]}]});return;}
    const session=await client.request('/api/session');if(session.authenticated)await sessionOpen(session);else showLogin();
  }catch(err){loadFailure(err);}
}
void boot();

