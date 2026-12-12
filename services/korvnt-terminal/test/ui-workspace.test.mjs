import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {ScopedClient,firstEvent,visibleEvents,rangeQuery,anchorAfterWrite} from '../web/workspace-client.mjs';
import {eventSheet,assetWorkspace,supportWorkspace,announceSelectedIncident} from '../web/components.mjs';
import {railView,dockView,moduleEnabled,commandView,dataState} from '../web/map-view.mjs';
import {demoAnchor,demoOrganization,sampleData} from '../server/datasets.mjs';
import {snapshot} from '../server/workspace.mjs';

const org=demoOrganization(),data=sampleData(org.id,demoAnchor);
const ws=snapshot(data,org,new URLSearchParams(),demoAnchor,'demo');
const state={demo:true,org:org.id,orgs:[org],ws,type:'',hours:24,selected:'evt-2048',view:'map',bounds:{from:Date.parse(ws.dataset.from),to:Date.parse(ws.dataset.to)}};

test('read-only browser transport retains the Window receiver and rejects all demo submissions',async()=>{
  let requests=0;
  const client=new ScopedClient(true,async function(path,options){
    assert.equal(this,globalThis);requests++;assert.equal(path,'/demo/api/snapshot');assert.equal(options.credentials,'omit');
    return {ok:true,json:async()=>({marker:1})};
  });
  assert.deepEqual(await client.request(client.path('snapshot')),{marker:1});
  await assert.rejects(client.request(client.path('tickets'),{body:{title:'sample'}}),/read-only/);assert.equal(requests,1);
});
test('changing organizations aborts pending reads and ignores a late response even from a transport that ignores abort',async()=>{
  let release,signal;
  const client=new ScopedClient(false,(_path,options)=>{signal=options.signal;return new Promise(resolve=>{release=resolve;});});
  client.switchScope('one');const old=client.request(client.path('snapshot'),{slot:'snapshot'});
  client.switchScope('two');assert.equal(signal.aborted,true);assert.equal(client.path('snapshot'),'/api/organizations/two/snapshot');
  release({ok:true,json:async()=>({organization:'one'})});await assert.rejects(old,{name:'AbortError'});
});
test('investigation and linked-ticket writes preserve the exact map window through history restoration',()=>{
  const anchor='2026-11-20T17:12:53.417Z';
  for(const at of [null,'2026-11-20T13:42:18.000Z']){
    const map={demo:false,view:'map',selected:'evt-2045',hours:24,type:'website',focusAsset:'asset-client-site',at,anchor};
    const original=rangeQuery(map.anchor,map.hours,map.type,map.focusAsset,map.at);
    map.anchor=anchorAfterWrite(map);assert.equal(map.anchor,anchor);
    const ticket={...map,view:'tickets',returnMap:{selected:map.selected,hours:map.hours,type:map.type,focusAsset:map.focusAsset,at:map.at,anchor:map.anchor}};
    ticket.anchor=anchorAfterWrite(ticket);assert.equal(ticket.anchor,anchor);
    const restored=structuredClone(ticket).returnMap;
    assert.equal(rangeQuery(restored.anchor,restored.hours,restored.type,restored.focusAsset,restored.at),original);
    assert.equal(restored.selected,'evt-2045');
  }
  assert.equal(anchorAfterWrite({demo:false,view:'tickets',returnMap:null,at:null,anchor}),null);
});
test('controls derive the initial route, incident sheet, ribbon, and metrics from the same scoped records',()=>{
  const events=visibleEvents(ws),selected=firstEvent(events);assert.equal(selected.source.location.label,'Frankfurt, Germany');assert.equal(selected.destination.location.label,'Oslo, Norway');
  const asset=ws.assets.find(a=>a.id===selected.assetId),sheet=String(eventSheet(selected,asset));
  for(const text of [selected.title,selected.incidentId,selected.ticketId,selected.source.ip,'Open affected system','View ticket'])assert.ok(sheet.includes(text));
  const dock=String(dockView(state,events,selected));assert.ok(dock.includes(selected.title));assert.ok(dock.includes(String(ws.metrics.blockedRequests.value)));
  const range=rangeQuery(ws.dataset.to,24,asset.type,asset.id,selected.observedAt);const params=new URLSearchParams(range);
  assert.equal(params.get('asset'),asset.id);assert.equal(params.get('to'),selected.observedAt);
  assert.ok(visibleEvents(ws,{type:asset.type,asset:asset.id,at:selected.observedAt}).every(e=>e.assetId===asset.id&&e.observedAt<=selected.observedAt));
});
test('rendering safely escapes record text and private/demo composers respect explicit capabilities',()=>{
  const e=ws.events[0],payload='<img onerror=alert(1)>';
  const sheet=String(eventSheet({...e,title:payload},ws.assets[0]));assert.ok(sheet.includes('&lt;img'));assert.ok(!sheet.includes(payload));
  const ticket=ws.tickets[0];
  const readOnly=String(supportWorkspace({...state,ticket:ticket.id},()=>false));assert.ok(!readOnly.includes('id="reply-form"'));assert.match(readOnly,/Sending is disabled/);
  const writable=String(supportWorkspace({...state,demo:false,ticket:ticket.id},c=>c==='ticket.write'));
  assert.ok(writable.includes('id="reply-form"'));assert.ok(!writable.includes('value="internal"'));
  assert.ok(!String(assetWorkspace({...state,asset:ws.assets[0].id},()=>false)).includes('data-act="register"'));
});
test('the same rail implements approved navigation order and organization-specific configuration',()=>{
  const configured={...state,ws:{...ws,organization:{...org,configuration:{workspaceName:'Northline Security',displayName:'Northline',enabledModules:['incident-map']}}}};
  const rail=String(railView(configured));assert.ok(rail.includes('Northline Security'));assert.ok(rail.indexOf('Website security')<rail.indexOf('Security incident map'));assert.ok(rail.indexOf('Security incident map')<rail.indexOf('Client support tickets'));
  assert.equal(moduleEnabled(configured,'assets'),false);assert.equal(moduleEnabled(configured,'map'),true);
});
test('scope includes a selected All option and data labels distinguish demo, missing, old and disconnected sources',()=>{
  assert.match(String(commandView(state)),/data-act="scope" data-id="" aria-pressed="true">All</);
  assert.equal(dataState(state).label,'Demo data');
  const current={...state,demo:false,ws:{...ws,dataset:{...ws.dataset,kind:'private'},sources:[]}};
  assert.equal(dataState(current).label,'Private · Unconfigured');
  current.ws.sources=[{status:'connected',lastIngestedAt:'2026-11-01T00:00:00Z'}];
  assert.equal(dataState(current).label,'Private · Stale');
  current.ws.sources[0].lastIngestedAt=ws.dataset.to;assert.equal(dataState(current).label,'Private · Recorded');
  current.ws.sources[0].status='disconnected';assert.equal(dataState(current).label,'Private · Disconnected');
});
test('keyboard incident selection focuses the replacement heading, while pointer selection only announces the new record',()=>{
  const region={},focus=[];const heading={focus:args=>focus.push(args)};
  announceSelectedIncident(ws.events[0],region,heading,false);assert.equal(focus.length,0);
  assert.ok(region.textContent.includes(ws.events[0].title));
  announceSelectedIncident(ws.events[1],region,heading,true);assert.deepEqual(focus,[{preventScroll:true}]);
  assert.ok(region.textContent.includes(ws.events[1].title));
});
test('offline window, scope and replay changes restore controls to the last successfully returned snapshot',async()=>{
  const app=await readFile(new URL('../web/app.mjs',import.meta.url),'utf8');
  const source=app.slice(app.indexOf('async function snapshot('),app.indexOf('function syncGlobe('));
  const saved={hours:24,type:'api',focusAsset:'',at:null,anchor:ws.dataset.to};
  for(const attempted of [{hours:6},{type:'network'},{at:ws.dataset.from},{focusAsset:'asset-client-site'}]){
    const s={...saved,...attempted,ws,org:'one',loadedQuery:saved};
    let rendered=0;
    const context={s,rangeQuery,URLSearchParams,DOMException,snapshotVersion:0,reconcile(){},render(){rendered++;},
      client:{path:()=>'/snapshot',request:async()=>{throw new TypeError('Failed to fetch');}}};
    const refresh=vm.runInNewContext(source+'\nsnapshot',context);
    await assert.rejects(refresh(),/Connection lost\. Showing the last loaded records\. Reload to retry\./);
    assert.equal(rendered,1);assert.equal(s.ws,ws);
    for(const [key,value] of Object.entries(saved))assert.equal(s[key],value);
  }
});

test('the incident inspector steps through the filtered records and escapes their labels',()=>{
  const list=ws.events.slice(0,3).map((e,i)=>({...e,title:'<record '+i+'>',severity:'medium'}));
  const selected=list[1];
  const rail=String(railView({...state,selected:selected.id},list));
  assert.match(rail,/&lt;record 1&gt;/);
  assert.doesNotMatch(rail,/<record/);
  const inspector=String(eventSheet(selected,undefined,undefined,list));
  assert.ok(inspector.includes('2 / 3'));
  assert.ok(inspector.includes('Medium severity'));
  for(const i of [0,2])assert.ok(inspector.includes('data-act="event" data-id="'+list[i].id+'"'));
  const single=String(eventSheet(selected));
  assert.equal(single.match(/data-act="event" data-id="" disabled/g)?.length,2);
});
test('replay ticks show each loaded observation within the window, including its endpoints',async()=>{
  const {timelineTicks}=await import('../web/map-view.mjs');
  const bounds=state.bounds;
  const records=[-1,0,0.5,1,1.5].map((n,i)=>({id:i,observedAt:new Date(bounds.from+n*(bounds.to-bounds.from)).toISOString()}));
  assert.deepEqual(timelineTicks(records,bounds,2),[{x:0,active:false},{x:500,active:true},{x:1000,active:false}]);
  assert.deepEqual(timelineTicks(records,{from:0,to:0}),[]);
});
test('period comparison opens a populated table and offers retry on unavailable records',async()=>{
  const app=await readFile(new URL('../web/app.mjs',import.meta.url),'utf8');
  const code=app.slice(app.indexOf('async function comparePeriods('),app.indexOf('function eventDialog('));
  const view=await import('../web/map-view.mjs'),components=await import('../web/components.mjs');
  let body;
  const client={path:v=>v,request:async()=>ws};
  const compare=vm.runInNewContext(code+'\ncomparePeriods',{...view,...components,s:{...state,panel:'compare'},client,URLSearchParams,dialog:(_title,content)=>{body=String(content);}});
  await compare();
  assert.match(body,/Requests blocked/);
  assert.match(body,/<table>/);
  client.request=async()=>{throw new Error('Offline');};
  await compare();
  assert.match(body,/data-act="compare"/);
});
