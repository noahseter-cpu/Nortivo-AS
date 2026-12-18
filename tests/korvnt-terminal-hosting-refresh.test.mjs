import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {VisibleRefresh,latestScopeQuery,newRecordSummary} from '../services/korvnt-terminal/web/live-refresh.mjs';
import {ScopedClient} from '../services/korvnt-terminal/web/workspace-client.mjs';

test('visible private refresh has one bounded timer and one in-flight read per scope',async()=>{
  const timers=new Map();let next=0,cancelled=0,calls=0,finish;
  const refresh=new VisibleRefresh({refresh:()=>{calls++;return new Promise(resolve=>{finish=resolve;});},cancel:()=>{cancelled++;},setTimer:(callback,delay)=>{assert.equal(delay,45000);timers.set(++next,callback);return next;},clearTimer:id=>timers.delete(id)});
  refresh.update({enabled:false,scope:'demo'});assert.equal(timers.size,0);
  refresh.update({enabled:true,scope:'org-one/map'});assert.equal(timers.size,1);
  refresh.update({enabled:true,scope:'org-one/map'});assert.equal(timers.size,1);
  const timer=[...timers.entries()][0];timers.delete(timer[0]);const active=timer[1]();assert.equal(calls,1);assert.equal(timers.size,0);
  refresh.update({enabled:true,scope:'org-one/map'});assert.equal(timers.size,0);
  finish();await active;assert.equal(timers.size,1);
  refresh.update({enabled:true,scope:'org-one/tickets'});assert.equal(timers.size,1);assert.ok(cancelled>=2);
  refresh.update({enabled:false,scope:'org-one/tickets'});assert.equal(timers.size,0);assert.equal(refresh.scope,null);
  for(const delay of [0,29999,60001,Infinity])assert.throws(()=>new VisibleRefresh({delay}),RangeError);
});

test('hidden page, organization or view change cancels its status request and ignores late completion',async()=>{
  let release,signal,isCurrent;
  const client=new ScopedClient(false,(_path,options)=>{signal=options.signal;return new Promise(resolve=>{release=resolve;});});client.switchScope('one');
  let tick;
  const refresh=new VisibleRefresh({refresh:async options=>{isCurrent=options.isCurrent;await client.request(client.path('snapshot'),{slot:'refresh-status'}).catch(error=>assert.equal(error.name,'AbortError'));},cancel:()=>client.cancel('refresh-status'),setTimer:callback=>{tick=callback;return 1;},clearTimer:()=>{}});
  refresh.update({enabled:true,scope:'one/map'});const pending=tick();assert.equal(signal.aborted,false);assert.equal(isCurrent(),true);
  refresh.update({enabled:false,scope:'one/map'});assert.equal(signal.aborted,true);assert.equal(isCurrent(),false);
  release({ok:true,json:async()=>({events:[]})});await pending;
  assert.equal(client.requests.size,0);assert.equal(refresh.scope,null);
});

test('current status query never polls a frozen replay anchor and respects the selected inventory scope',()=>{
  const now=Date.parse('2026-11-22T12:00:00Z');
  const query=latestScopeQuery({type:'website',focusAsset:'asset-1',hours:6,anchor:'2020-01-01T00:00:00Z',at:'2020-01-01T00:00:00Z'},now);
  const params=new URLSearchParams(query);assert.equal(params.get('type'),'website');assert.equal(params.get('asset'),'asset-1');assert.equal(params.get('from'),'2026-11-22T06:00:00.000Z');assert.equal(params.get('to'),'2026-11-22T12:00:00.000Z');
  assert.equal(latestScopeQuery({hours:24,at:'2020-01-01T00:00:00Z'}),'');
  const current={dataset:{to:'2026-11-22T10:00:00Z'},events:[{id:'old'}]},latest={dataset:{to:'2026-11-22T12:00:00Z'},events:[{id:'new'},{id:'new'},{id:'old'}],page:{hasMore:true}};
  assert.deepEqual(newRecordSummary(current,latest),{count:1,partial:true,checkedThrough:latest.dataset.to});
});

test('status refresh preserves the displayed record, time, selected detail, draft and globe',async()=>{
  const app=await readFile(new URL('../services/korvnt-terminal/web/app.mjs',import.meta.url),'utf8');
  const source=app.slice(app.indexOf('async function refreshStatus('),app.indexOf('function resetScope('));
  const ws={events:[{id:'selected'}],dataset:{to:'2026-11-22T10:00:00Z'}},latest={events:[{id:'new'}],dataset:{to:'2026-11-22T12:00:00Z'},sources:[{status:'connected'}]};
  const s={ws,selected:'selected',anchor:ws.dataset.to,at:'2026-11-22T09:00:00Z',playing:false,assetDetail:{id:'detail'},draft:'unsaved'};
  let renders=0,path;
  const context={s,Date,document:{visibilityState:'visible'},latestScopeQuery,newRecordSummary,refreshScope:()=> 'one/map',renderDataState(){renders++;},report(){assert.fail('unexpected report');},client:{path:value=>'/operations/api/organizations/one/'+value,request:async value=>{path=value;return latest;}}};
  const update=vm.runInNewContext(source+'\nrefreshStatus',context);await update({scope:'one/map',isCurrent:()=>true});
  assert.equal(path,'/operations/api/organizations/one/snapshot');assert.equal(renders,1);assert.equal(s.ws,ws);assert.equal(s.selected,'selected');assert.equal(s.anchor,ws.dataset.to);assert.equal(s.at,'2026-11-22T09:00:00Z');assert.equal(s.assetDetail.id,'detail');assert.equal(s.draft,'unsaved');assert.equal(s.pendingRecords.count,1);
  s.pendingRecords=null;await update({scope:'other/map',isCurrent:()=>true});assert.equal(s.pendingRecords,null);assert.equal(renders,1);
  assert.match(app,/latest:async\(\)=>\{stop\(\);refresh\.stop\(\);s\.at=null;if\(!s\.demo\)s\.anchor=null;await snapshot\(\)/);
});

test('a cancelled timer cannot issue a read or drop the active timer in another workspace',async()=>{
  const timers=[];let calls=0;
  const refresh=new VisibleRefresh({setTimer:fn=>timers.push(fn),clearTimer(){},refresh(){calls++;}});
  refresh.update({enabled:true,scope:'one'});
  refresh.update({enabled:true,scope:'two'});
  await timers[0]();
  assert.equal(calls,0);assert.equal(refresh.timer,2);
  await timers[1]();assert.equal(calls,1);assert.equal(refresh.timer,3);
});

test('switching the time range invalidates an in-flight refresh and its pending count',async()=>{
  const app=await readFile(new URL('../services/korvnt-terminal/web/app.mjs',import.meta.url),'utf8');
  const source=app.slice(app.indexOf('const refreshScope='),app.indexOf('function syncRefresh('));
  const s={org:'one',view:'map',type:'',focusAsset:'',hours:6};
  const scope=vm.runInNewContext(source+'\nrefreshScope',{s});
  const old=scope();s.hours=720;assert.notEqual(scope(),old);
});
