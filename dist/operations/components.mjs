import {icon} from './icons.mjs';

class Fragment {
  constructor(value){this.value=value;}
  toString(){return this.value;}
}
const escape=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const renderValue=value=>value instanceof Fragment?value.value:Array.isArray(value)?value.map(renderValue).join(''):escape(value);
export function html(parts,...values){return new Fragment(parts.reduce((s,part,i)=>s+part+(i<values.length?renderValue(values[i]):''),''));}
export const glyph=name=>new Fragment(icon(name));
export const titleCase=value=>String(value??'').replace(/[_-]+/g,' ').replace(/^./,c=>c.toUpperCase());
export const typeName={website:'Website',network:'Network',api:'API'};
export const types=Object.keys(typeName);
export const clock=value=>{const d=new Date(value);return Number.isFinite(d.valueOf())?d.toISOString().slice(11,19)+' UTC':'Unavailable';};
export const stamp=value=>value!=null&&Number.isFinite(typeof value==='number'?value:Date.parse(value))?new Date(value).toISOString().replace('T',' ').slice(0,19)+' UTC':'No observation';
export const count=value=>Number.isFinite(value)?value.toLocaleString('en-US'):'—';
export const badge=(value,accent=false)=>html`<span class="outcome ${accent?'selected':''}">${titleCase(value)||'Unrecorded'}</span>`;
export const action=(label,act,id='',style='button',iconName)=>html`<button type="button" class="${style}" data-act="${act}" data-id="${id}">${iconName?glyph(iconName):''}${label}</button>`;
export const iconButton=(label,act,iconName)=>html`<button type="button" class="icon-button" data-act="${act}" aria-label="${label}" title="${label}">${glyph(iconName)}</button>`;
export const rows=entries=>html`<dl class="kv">${entries.map(([label,value])=>html`<div><dt>${label}</dt><dd>${value??'Unavailable'}</dd></div>`)}</dl>`;
export const empty=(title,copy,button='')=>html`<div class="empty"><h3>${title}</h3><p>${copy}</p>${button}</div>`;
export function table(columns,records){
  return html`<div class="table-scroll"><table><thead><tr>${columns.map(c=>html`<th scope="col">${c}</th>`)}</tr></thead><tbody>${records.map(row=>html`<tr>${row.map(cell=>html`<td>${cell}</td>`)}</tr>`)}</tbody></table></div>`;
}
export const typeTabs=(value,act)=>html`<div class="scope-tabs" aria-label="Asset type">${act==='scope'?html`<button type="button" data-act="scope" data-id="" aria-pressed="${!value}">All</button>`:''}${types.map(t=>html`<button type="button" data-act="${act}" data-id="${t}" aria-pressed="${value===t}">${typeName[t]}${act==='scope'?'s':''}</button>`)}</div>`;
export const backButton=(label='Return to incident')=>action(label,'return','','text-btn','back');
function roleValue(value){return typeof value==='object'&&value!==null?value.label||value.name||value.state||value.status||null:value;}
export function assetLabel(asset){return asset?.hostname||asset?.endpoint||asset?.segment||asset?.name||'Unknown system';}
export function announceSelectedIncident(event,region,heading,keyboard){
  if(!event)return;
  region.textContent=event.title+' selected. '+titleCase(event.outcome)+'.';
  if(keyboard)heading?.focus({preventScroll:true});
}
export function eventSheet(event,asset,source,events=[event],expanded=false) {
  const location=event.source?.location,destination=event.destination?.location;
  const index=events.findIndex(e=>e.id===event.id);
  const step=(n,label,icon)=>html`<button type="button" class="icon-button" title="${label}" aria-label="${label}" data-act="event" data-id="${events[index+n]?.id}" ${events[index+n]?'':'disabled'}>${glyph(icon)}</button>`;
  const route=(title,place,detail)=>html`<div><small>${title}</small><strong>${place?.label||'Unknown location'}</strong><span>${detail}</span></div>`;
  return html`<div class="sheet-top">
      <span>${glyph('target')} ${event.incidentId||event.id}</span>
      <div class="pager">${step(-1,'Previous event','left')}<span>${index+1} / ${events.length}</span>${step(1,'Next event','right')}</div>
      <button class="icon-button grow-sheet" type="button" data-act="expand-incident" aria-expanded="${expanded}" aria-label="${expanded?'Restore map':'Expand incident'}">${glyph('down')}</button>
      ${iconButton('Close incident details','hide-sheet','close')}
    </div>
    <div class="sheet-body">
      <div class="sheet-title"><h1 tabindex="-1">${event.title}</h1></div>
      <div class="case-id">${badge(event.outcome,event.outcome==='blocked'||event.outcome==='resolved')}<span><i class="signal" data-level="${event.severity}"></i>${event.severity?titleCase(event.severity)+' severity':'Unrated'}</span><time>${clock(event.observedAt)}</time></div>
      <p class="sheet-intro">${event.explanation}</p>
      <div class="route">
        ${route('Observed source',location,event.source?.ip||'Unknown IP')}${glyph('arrow')}${route('Destination',destination,asset?.name||'Unknown system')}
      </div>
      <small class="geo-note">Network locations are approximate.</small>
      <div class="sheet-data">${rows([['Observed',stamp(event.observedAt).slice(0,10)],['Source',source?.name||event.sourceId],['Service',assetLabel(asset)],...(event.ticketId?[['Ticket',event.ticketId]]:[])])}</div>
      <div class="sheet-links">${[['Evidence','evidence','book'],['Response history','responses','clock'],['Related systems','related','network']].map(([label,act,icon])=>html`<button type="button" class="sheet-link" data-act="${act}">${glyph(icon)}<span>${label}</span>${glyph('right')}</button>`)}</div>
    </div>
    <div class="sheet-actions">${action('Open affected system','asset',event.assetId)}${event.ticketId?action('View ticket','ticket',event.ticketId,'button primary'):action('Investigation','investigation','','button primary')}</div>`;
}
export function assetDetails(asset,workspace,can){
  const events=workspace.events.filter(e=>e.assetId===asset.id),findings=asset.findings||[];
  const matters=[['Owner',asset.owner||'Unassigned'],['Integration',titleCase(asset.integrationState)||'Unconfigured'],['Verification',titleCase(asset.verificationState)||'Unverified'],['Coverage',roleValue(asset.coverage)||'No supported observations'],['Last observation',stamp(asset.lastObservedAt)],['Location',asset.location?.label||'Unknown']];
  if(asset.type==='website'){
    const check=asset.lastCheck;
    const outcome=check?.status==='failed'?'Failed · '+(check.reason||'Observation unavailable'):check?.status==='completed'?(findings.length?'Completed with recorded findings':'Completed with no findings in the check scope'):'No website check recorded';
    matters.push(['Last website check',outcome+(check?.at?' · '+stamp(check.at):'')]);
  }
  const observedBlocks=events.filter(e=>e.outcome==='blocked'&&Number.isSafeInteger(e.blockedRequests));
  const evidenceMetrics=asset.type==='api'?rows([
    ['Returned API events',count(events.length)],
    ['Provider-reported blocked requests',observedBlocks.length?count(observedBlocks.reduce((sum,e)=>sum+e.blockedRequests,0)):'Unavailable'],
    ['Request volume / latency','No traffic series reported in this scope']
  ]):'';
  const eventRows=events.map(e=>[action(e.title,'event',e.id,'text-btn'),clock(e.observedAt),badge(e.outcome)]);
  const networkRows=events.map((e,i)=>[eventRows[i][0],e.source?.ip||'Unknown',e.destination?.location?.label||asset.name,eventRows[i][1]]);
  return html`<header class="record-title"><div><p>${typeName[asset.type]} inventory</p><h2>${asset.name}</h2></div>${badge(asset.integrationState)}</header><p class="technical">${assetLabel(asset)}</p>
    ${rows(matters)}<h3>${asset.type==='website'?'Availability and certificate checks':asset.type==='api'?'API observations':'Network observations'}</h3>
    ${asset.type==='website'?html`<p>Checks cover the verified HTTPS endpoint. Evidence records describe the check that ran.</p><div class="actions">${can(asset.verificationState==='verified'?'asset.check':'asset.write')?action(asset.verificationState==='verified'?'Check availability':'Verify ownership',asset.verificationState==='verified'?'check-asset':'verify-asset',asset.id):''}${asset.verification?action('Ownership instructions','proof'):''}</div>`:
    html`<p>${asset.type==='api'?'Authentication failures and rate-limit outcomes appear when a configured source reports them. Traffic alone cannot verify authorization.':'Network visibility is limited to segments reported by an authorized firewall, flow, DNS or collector source.'}</p>`}
    ${evidenceMetrics}<h3>Findings and events</h3>${findings.length?html`<ul class="record-list">${findings.map(f=>html`<li><strong>${f.title||f.name||f.type||'Recorded finding'}</strong><p>${f.detail||f.description||f.summary||f.explanation||titleCase(f.status)}</p><small>${titleCase(f.severity)} · ${stamp(f.observedAt)}</small>${f.eventId?action('View finding evidence','finding',f.eventId,'text-btn'):''}</li>`)}</ul>`:''}
    ${events.length?(asset.type==='network'?table(['Connection record','Observed source','Protected destination','Time'],networkRows):table(['Event','Observed','Outcome'],eventRows)):empty('No events in this window',asset.lastObservedAt?'Change the time range to review other observations.':'No successful observation has been recorded.')}
    <div class="actions">${action('Focus system on map','focus-asset',asset.id,'button','focus')}${action('Related systems','asset-related',asset.id,'button')}</div>`;
}
export function assetWorkspace(s,can){
  const assets=s.ws.assets.filter(a=>!s.type||a.type===s.type);
  const asset=s.assetDetail||assets.find(a=>a.id===s.asset);
  return html`<header class="work-head"><div><h1>Website security</h1><p>Authorized systems and recorded findings.</p></div>${can('asset.write')?action('Register asset','register','','button primary','plus'):''}</header>
    <div class="work-filter">${typeTabs(s.type,'inventory-type')}${action('All systems','inventory-all','','text-btn')}</div>
    <div class="split"><div class="queue" aria-label="System inventory">${assets.length?assets.map(a=>html`<button class="queue-row" data-act="asset" data-id="${a.id}" aria-current="${s.asset===a.id?'true':'false'}"><span>${a.name}</span><small>${typeName[a.type]} · ${titleCase(a.integrationState)}</small></button>`):empty('No systems in scope','Register an authorized asset or change the type filter.')}</div>
    <article class="record">${s.returnMap?backButton():''}${asset?assetDetails(asset,s.ws,can):empty('Select a system','Its owner, source coverage and observed findings appear here.')}</article></div>`;
}
export function supportWorkspace(s,can,draft){
  const q=(s.ticketQuery||'').trim().toLowerCase();
  const tickets=s.ws.tickets.filter(t=>[t.title,t.id,t.client,t.owner,t.status,t.priority].join(' ').toLowerCase().includes(q));
  const ticket=s.ticketDetail||s.ws.tickets.find(t=>t.id===s.ticket);
  return html`<header class="work-head"><div><h1>Client support tickets</h1><p>Customer conversations and internal case notes.</p></div>${can('ticket.write')?action('New ticket','new-ticket','','button primary','plus'):''}</header>
    <div class="split"><div class="queue"><label class="queue-search">${glyph('search')}<input id="ticket-query" type="search" value="${s.ticketQuery||''}" placeholder="Search tickets" aria-label="Search tickets"></label>
    ${tickets.length?tickets.map(t=>html`<button class="queue-row" data-act="ticket" data-id="${t.id}" aria-current="${t.id===s.ticket?'true':'false'}"><small>${t.id} · ${titleCase(t.priority)}</small><span>${t.title}</span><small>${t.client} · ${titleCase(t.status)}</small></button>`):empty('No matching tickets','Tickets are shown within the current organization and permissions.')}</div>
    <article class="record">${s.returnMap?backButton():''}${ticket?html`<header class="record-title"><div><p>${ticket.id} · ${ticket.client}</p><h2>${ticket.title}</h2></div>${badge(ticket.status)}</header>
    ${rows([['Priority',titleCase(ticket.priority)],['Owner',ticket.owner||'Unassigned'],['Investigation',ticket.investigationId||'Unlinked']])}
    ${ticket.incidentId?action('Open linked incident','incident',ticket.incidentId,'text-btn','network'):''}<h3>Conversation</h3>
    ${ticket.messages?.length?html`<ol class="messages">${ticket.messages.map(m=>html`<li><div><strong>${m.author||'Recorded author'}</strong><span>${m.visibility==='internal'?'Internal note':'Customer thread'} · ${stamp(m.createdAt)}</span></div><p>${m.text}</p></li>`)}</ol>`:html`<p>No messages recorded.</p>`}
    ${can('ticket.write')?html`<form id="reply-form" data-ticket="${ticket.id}"><label>Message visibility<select name="visibility"><option value="customer">Customer reply</option>${can('ticket.internal')?html`<option value="internal" ${draft?.visibility==='internal'?'selected':''}>Internal note</option>`:''}</select></label><label>Message<textarea name="text" maxlength="2000" required rows="3" placeholder="Write a reply or case note">${draft?.text||''}</textarea></label><p class="fine">Saved to this private ticket. External email delivery is unconfigured.</p><button class="button primary" type="submit">${draft?.failed?'Retry message':'Save message'}</button></form>`:html`<p class="quiet">${s.demo?'Demo conversation. Sending is disabled.':'Your role has read-only access to this conversation.'}</p>`}`:empty('Select a ticket','Open its conversation to see recorded messages and linked cases.')}</article></div>`;
}
