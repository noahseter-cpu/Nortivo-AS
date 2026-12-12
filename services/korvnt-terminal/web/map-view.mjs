import {html,glyph,action,iconButton,clock,count,typeTabs,typeName,titleCase,badge,empty,table,rows,stamp} from './components.mjs';
import {terminalBasePath,terminalPath} from './base-path.mjs';
export const titles={assets:'Website security',map:'Security incident map',tickets:'Client support tickets'};
const moduleIds={assets:'website-security',map:'incident-map',tickets:'support-tickets'};
export const moduleEnabled=(s,view)=>view==='markets'?Boolean(terminalBasePath):!s.ws?.organization?.configuration?.enabledModules || s.ws.organization.configuration.enabledModules.includes(moduleIds[view]);
function recentActivity(events,selected) {
  const index=events.findIndex(e=>e.id===selected);
  const start=index<6?0:Math.min(index-2,events.length-6);
  return html`<section class="activity" aria-label="Recorded activity">
    <header><span>Events</span><button type="button" data-act="ledger">Ledger ${glyph('proceed')}</button></header>
    <div class="feed">${events.length?events.slice(start,start+6).map(e=>html`
      <button type="button" data-act="event" data-id="${e.id}" aria-pressed="${e.id===selected}" title="${e.title} · ${stamp(e.observedAt)}">
        <span>${e.title}</span><small><i class="signal" data-level="${e.severity}"></i>${titleCase(e.severity)||'Unrated'}<time>${clock(e.observedAt)}</time></small>
      </button>`):html`<p>No events in this window.</p>`}</div>
  </section>`;
}

export function railView(s,events=[]){
  const config=s.ws?.organization?.configuration;
  const logo=terminalPath('/assets/core-symbol.svg');
  const customerBrand=config?.displayName&&config.displayName!=='KORVNT';
  const identity=html`<img src="${logo}" alt="" width="24" height="28"><b>${config?.displayName||'KORVNT'}</b><span>Terminal</span>`;
  return html`<div class="brand${customerBrand?' customer-brand':''}">${terminalBasePath&&!customerBrand?html`<a href="/" aria-label="KORVNT home">${identity}</a>`:identity}</div>
    <div class="org-select">${s.orgs.length>1?html`<select id="org-select" aria-label="Organization">${s.orgs.map(o=>html`<option value="${o.id}" ${o.id===s.org?'selected':''}>${o.id===s.org?config?.workspaceName||o.name:o.configuration?.workspaceName||o.name}</option>`)}</select>`:config?.workspaceName||s.ws?.organization?.name||s.orgs[0]?.name||'KORVNT Operations'}</div>
    <nav class="nav-main" aria-label="Primary navigation">${Object.entries(titles).map(([id,title],i)=>html`<button type="button" data-act="nav" data-id="${id}" ${s.view===id?'aria-current=page':''} ${moduleEnabled(s,id)?'':'disabled'}>${glyph(['shield','globe','support'][i])}${title}</button>`)}
    ${terminalBasePath?html`<button type="button" data-act="nav" data-id="markets" ${s.view==='markets'?'aria-current=page':''}>${glyph('chart')}Hedge fund data</button>`:''}</nav>
    ${s.view==='map'?recentActivity(events,s.selected):''}
    <nav class="nav-foot" aria-label="Workspace tools">${action('Sources','sources','','','sources')}${action('Settings','settings','','','settings')}</nav>`;
}
export function commandView(s){
  if(s.view==='markets')return html`<div class="desk-head">${glyph('chart')} Hedge fund data <a href="/hedge-fund-data/">Data hub ${glyph('proceed')}</a></div>`;
  const total=type=>s.ws.assets.filter(a=>a.type===type).length;
  return html`<button type="button" class="search-launch" data-act="search" title="Search this workspace (Ctrl+K)">${glyph('search')}<span>Search workspace</span><kbd>⌘ K</kbd></button>
    <div class="scope-set"><span>Scope</span>${typeTabs(s.type,'scope')}</div>
    <select id="compact-type" aria-label="Asset scope"><option value="" ${!s.type?'selected':''}>All</option>${Object.keys(typeName).map(t=>html`<option value="${t}" ${s.type===t?'selected':''}>${typeName[t]}s</option>`)}</select>
    <div class="count-group" aria-label="Systems in returned inventory">${Object.keys(typeName).map(t=>html`<span>${typeName[t]}s <b>${total(t)}</b></span>`)}</div>
    <label class="time-select">${glyph('calendar')}<span>Last</span><select id="time-range" aria-label="Reporting window">${[[6,'6 hours'],[24,'24 hours'],[168,'7 days'],[720,'30 days']].map(([h,label])=>html`<option value="${h}" ${s.hours===h?'selected':''}>${label}</option>`)}</select></label>`;
}
export function dataState(s){
  if(s.demo)return {label:'Demo data',description:'Isolated demonstration records.'};
  const {dataset,metrics}=s.ws,sources=s.sourceStatus||s.ws.sources||[],kind=dataset.kind==='verification'?'Verification':'Private';
  const end=Date.parse(s.lastCheckedAt||metrics?.coveredSystems?.asOf||dataset.to);
  const latest=Math.max(...sources.map(src=>Date.parse(src.lastIngestedAt)).filter(Number.isFinite));
  const connected=sources.some(src=>['connected','verification'].includes(src.status));
  const offline=sources.some(src=>['disconnected','offline','failed','error'].includes(src.status));
  let status;
  if(s.connection==='disconnected')status='Connection lost';
  else if(offline&&!connected)status='Disconnected';
  else if(!Number.isFinite(latest))status=sources.some(src=>src.status!=='unconfigured')?'No records':'Unconfigured';
  else status=latest<end-86400000?'Stale':'Recorded';
  const observed=Math.max(...sources.map(src=>Date.parse(src.lastObservedAt)).filter(Number.isFinite));
  const description=(Number.isFinite(latest)?'Last accepted source record: '+stamp(latest)+'.':'No source has delivered a verified record in this scope.')+(Number.isFinite(observed)?' Last source observation: '+stamp(observed)+'.':'')+(s.lastCheckedAt?' Workspace checked: '+stamp(s.lastCheckedAt)+'.':'')+' Source records do not imply full-network live monitoring.';
  return {label:kind+' · '+status,description};
}
export const metricNames={coveredSystems:'Protected systems',blockedRequests:'Requests blocked',resolvedIncidents:'Resolved incidents',verifiedReturnsByCurrency:'Verified funds returned'};
export const metricName=(s,key,basePath=terminalBasePath)=>key==='blockedRequests'&&basePath&&!s.demo?'Application denials':metricNames[key];
export function metricValue(name,metrics){
  if(name==='verifiedReturnsByCurrency'){
    const items=metrics[name];return Array.isArray(items)&&items.length?items.map(i=>i.currency+' '+count(i.value)).join(' · '):'—';
  }
  const m=metrics[name];return count(typeof m==='number'?m:m?.value);
}
// Fixed-window ticks describe loaded records, including the original positions during replay.
export function timelineTicks(records,bounds,selected){
  const span=bounds.to-bounds.from;
  if(!(span>0))return [];
  return records.flatMap(e=>{
    const point=(Date.parse(e.observedAt)-bounds.from)/span;
    return point>=0&&point<=1?[{x:Math.round(point*1000),active:e.id===selected}]:[];
  });
}
export function dockView(s,events,selected){
  const {metrics={},dataset}=s.ws;
  if(s.minDock)return html`<div class="actions">${action('Expand record dock','dock-size','','text-btn','list')}<span class="quiet">${dataset.label} · ${s.hours}h</span>${s.pendingRecords?.count?action(s.pendingRecords.count+' new · Latest','latest','','text-btn'):''}</div>`;
  const bounds=s.bounds;
  const ticks=timelineTicks(s.recorded||events,bounds,selected?.id);
  return html`<div class="metrics">${Object.keys(metricNames).map(k=>html`<button type="button" class="metric" data-act="metric" data-id="${k}"><small>${metricName(s,k)}</small><b>${metricValue(k,metrics)}</b></button>`)}</div>
    <div class="replay">
      <div class="replay-head"><span>${glyph('activity')} Recorded activity</span><span id="time-caption">${s.at?'Replay · '+stamp(s.at):stamp(bounds.from).slice(5,16)+' – '+stamp(bounds.to).slice(5,16)+' UTC'}</span></div>
      <div class="timeline">${iconButton(s.playing?'Pause recorded playback':'Play recorded events','play',s.playing?'pause':'play')}
      <div class="scrub">
        <svg viewBox="0 0 1000 16" preserveAspectRatio="none" aria-hidden="true">
          ${ticks.map(t=>html`<path d="M${t.x} 16V${t.active?1:6}" class="${t.active?'active':''}" vector-effect="non-scaling-stroke"/>`)}
        </svg>
        <input id="recorded-time" type="range" aria-label="Recorded time" aria-valuetext="${stamp(s.at||bounds.to)}" min="${Math.ceil(bounds.from/1000)}" max="${Math.floor(bounds.to/1000)}" value="${Math.floor((s.at?Date.parse(s.at):bounds.to)/1000)}" step="1" ${events.length||s.at?'':'disabled'}>
      </div>
      ${action(s.pendingRecords?.count?s.pendingRecords.count+' new · Latest':'Latest','latest','','text-btn')}</div>
      <span class="sr-only">${selected?.title||'No event selected'}</span>
    </div>
    <div class="dock-options">${iconButton('Compare recorded periods','compare','compare')}${iconButton('Open event ledger and dock options','ledger','list')}</div>`;
}
export function ledgerView(s,events){
  return html`<p>${stamp(s.ws.dataset.from)} – ${stamp(s.ws.dataset.to)}. ${s.ws.coverage?.partial?'Partial coverage. ':''}${s.ws.coverage?.note||''}</p>
    <p>${events.length} of ${s.ws.page?.total??events.length} events shown · ${s.ws.coverage?.unknownLocation??0} with unknown endpoint location.</p>
    ${events.length?table(['Incident','Observed','Outcome','Location'],events.map(e=>[action(e.title,'event',e.id,'text-btn'),clock(e.observedAt),badge(e.outcome),e.source?.location?.label||'Unknown'])):empty('No events in this scope','Change the time range or inspect source configuration.')}
    <div class="actions">${s.ws.page?.hasMore?action('Load more events','more-events'):''}${action('Compare periods','compare')}${action('Collapse dock','dock-size')}${action('Sources','sources')}</div>`;
}
export function sourcesView(s){
  const sources=s.sourceStatus||s.ws.sources||[];
  return html`<p>Connection health, observation time and recorded outcomes are tracked separately. Monitoring begins after an authorized source delivers a verified record.</p>
    ${sources.length?sources.map(src=>html`<h3>${src.name}</h3>${rows([['Provider',src.provider],['Status',titleCase(src.status)],['Scope',typeof src.coverage==='object'?src.coverage?.label:src.coverage],['Capabilities',(src.capabilities||[]).join(', ')],['Last observation',stamp(src.lastObservedAt)],['Last ingestion',stamp(src.lastIngestedAt)],['Replay',src.replay],['Retention',src.retention],['Rights',src.commercialRights],['Rate limit',src.rateLimit],['Cost',src.cost]])}${src.configurationRequired?.length?html`<p>Setup requirements</p><ul>${src.configurationRequired.map(x=>html`<li>${x}</li>`)}</ul>`:''}`):empty('No source configured','A deployment operator can provision the signed event source. No external monitoring is active.')}
    <div class="actions"><a href="${terminalPath('/assets/geography/credits.html')}" target="_blank" rel="noopener">Map credits</a></div>`;
}
