import test from 'node:test';
import assert from 'node:assert/strict';
import { createHostedOperations, OWNED_HOSTS, OWNERSHIP_PROOF } from '../netlify/korvnt-terminal/hosted.mjs';
import { createHostedStorage, OPERATIONS_ID, PREFIX, ORG, RETENTION, pruneHostedExpiry } from '../netlify/korvnt-terminal/storage.mjs';
import { createCoreAdminFixture } from './helpers/core-admin.mjs';
import { createOwnerGrant } from '../netlify/product/owner.mjs';

const NOW=Date.parse('2026-11-22T12:00:00.000Z');
const env=()=>({KORVNT_OPERATIONS_ENABLED:'true',KORVNT_VAULT_KEYS:JSON.stringify({test:Buffer.alloc(32,13).toString('base64')}),KORVNT_VAULT_CURRENT:'test'});
const json=response=>JSON.parse(response.body);
const event=(path,options={})=>({httpMethod:options.body?'POST':'GET',rawUrl:`https://korvnt.no/operations/${path}`,headers:{host:'korvnt.no',...(options.body?{origin:'https://korvnt.no','content-type':'application/json'}:{}),...options.headers},...(options.body?{body:JSON.stringify(options.body)}:{}),...options.event});
const audit=(patch={})=>({version:1,timestamp:new Date(NOW).toISOString(),event:'request_denied',decision:'deny',routeId:'support-submit',status:403,reason:'FORBIDDEN',requestId:'synthetic-request-01',clientId:'a'.repeat(64),...patch});

function remoteStore() {
  const rows=new Map(),transactions=[];
  const store={kind:'supabase',rows,transactions,product:{
    async get(ns,key){return structuredClone(rows.get(`${ns}:${key}`)||null);},
    async list(ns,{ownerId,prefix='',limit,afterKey}={}){return [...rows.entries()].filter(([k,r])=>k.startsWith(ns+':')&&r.ownerId===ownerId&&r.key.startsWith(prefix)&&(!afterKey||r.key>afterKey)).map(([,r])=>structuredClone(r)).sort((a,b)=>a.key.localeCompare(b.key)).slice(0,limit);},
    async transact(changes){
      transactions.push(structuredClone(changes));
      for(const c of changes){const r=rows.get(`${c.ns}:${c.key}`);if(r&&r.ownerId!==c.ownerId)throw Error('Foreign owner');if((r?.version??null)!==c.expectedVersion)return {status:'conflict'};}
      for(const c of changes){const prior=rows.get(`${c.ns}:${c.key}`);rows.set(`${c.ns}:${c.key}`,{key:c.key,ownerId:c.ownerId,value:structuredClone(c.value),version:(prior?.version||0)+1,expiresAt:c.expiresAt??null});}
      return {status:'applied'};
    },
  }};
  return store;
}
async function data(store,e=env(),now=()=>NOW,families=[['events',2000],['assets',20],['sources',10],['audit',100]]) {
  return createHostedStorage({store,env:e,now}).buffer({families});
}

test('hosted adapter is gated and has no direct aliases, foreign hosts or demo writes',async()=>{
  const store=remoteStore(),runtime=createHostedOperations({env:env(),store,now:()=>NOW});
  assert.equal((await createHostedOperations({env:{}}).handle(event('api/session'))).statusCode,503);
  for(const rawUrl of ['https://nortivo.no/operations/api/session','https://www.korvnt.no/operations/api/session','https://invest.nortivo.no/operations/api/session','https://nortivo.netlify.app/operations/api/session','https://nortivo.no/.netlify/functions/korvnt-terminal']) {
    const r=await runtime.handle(event('api/session',{event:{rawUrl}}));assert.ok([403,404].includes(r.statusCode));
  }
  assert.equal((await runtime.handle(event('api/session',{headers:{host:'invest.nortivo.no'}}))).statusCode,403);
  assert.equal((await runtime.handle(event('api/session',{headers:{origin:'https://nortivo.no'}}))).statusCode,403);
  assert.equal((await runtime.handle(event('demo/api/snapshot',{body:{}}))).statusCode,403);
  const demonstration=await runtime.handle(event('demo/api/snapshot'));
  assert.equal(demonstration.statusCode,200);assert.equal(json(demonstration).dataset.kind,'demo');assert.equal(store.rows.size,0);
});

test('remote domain, audit, receipt and revision commit atomically and stale CAS never overwrites',async()=>{
  const store=remoteStore(),storage=createHostedStorage({store,env:env(),now:()=>NOW});
  const a=await storage.buffer(),b=await storage.buffer();
  a.once(ORG,'owner','tickets','request-001','digest',()=>{
    a.put(ORG,'tickets',{id:'TKT-case',orgId:ORG,title:'Private case',messages:[]});a.audit(ORG,'owner','ticket.opened','TKT-case',NOW);return {ticketId:'TKT-case'};
  });
  b.put(ORG,'tickets',{id:'TKT-other',orgId:ORG,title:'Stale case'});
  await a.flush();await assert.rejects(b.flush(),e=>e.code==='RETRY_REQUIRED');
  assert.equal([...store.rows.values()].filter(r=>r.key.includes(':tickets:')).length,1);
  assert.equal(store.transactions[0].length,4);
  assert.ok(store.transactions[0].every(c=>c.ns==='audit'&&c.ownerId===OPERATIONS_ID&&c.key.startsWith(PREFIX)));
  assert.ok(!JSON.stringify([...store.rows.values()]).includes('Private case'));
  const receipt=store.transactions[0].find(c=>c.key.includes(':receipts:'));
  const loaded=await storage.buffer({records:[['receipts',receipt.key.split(':').at(-1)]]});
  assert.deepEqual(loaded.priorReceipt(ORG,'owner','tickets','request-001','digest'),{ticketId:'TKT-case'});
  assert.throws(()=>loaded.priorReceipt(ORG,'owner','tickets','request-001','changed'),e=>e.code==='REQUEST_CONFLICT');
});

test('record encryption binds exact organization, family and id and rejects foreign ownership',async()=>{
  const store=remoteStore(),storage=createHostedStorage({store,env:env(),now:()=>NOW}),buffer=await storage.buffer();
  buffer.put(ORG,'tickets',{id:'first',title:'Confidential'});await buffer.flush();
  const original=[...store.rows.values()].find(r=>r.key.endsWith(':tickets:first'));
  store.rows.set(`audit:${PREFIX}${ORG}:tickets:second`,{...original,key:`${PREFIX}${ORG}:tickets:second`});
  await assert.rejects(storage.buffer({records:[['tickets','second']]}),e=>e.code==='DATA_PROTECTION_UNAVAILABLE');
  original.ownerId='b2222222-2222-4222-8222-222222222222';
  await assert.rejects(storage.buffer({records:[['tickets','first']]}),e=>e.code==='UNAVAILABLE');
});

test('security telemetry is deduplicated across factories, durably sampled and keeps observed time without location',async()=>{
  const store=remoteStore(),e=env(),a=createHostedOperations({store,env:e,now:()=>NOW}),b=createHostedOperations({store,env:e,now:()=>NOW});
  const record=audit({timestamp:new Date(NOW-60000).toISOString()});
  const first=await a.ingestSecurityAudit(record,{business:'nortivo'});assert.equal(first.duplicate,false);
  const duplicate=await b.ingestSecurityAudit(record,{business:'nortivo'});assert.equal(duplicate.duplicate,true);assert.equal(first.eventId,duplicate.eventId);
  const allowed=audit({event:'request_allowed',decision:'allow',status:200,reason:'AUTHORIZED'});
  assert.equal((await a.ingestSecurityAudit(allowed,{business:'korvnt'})).sampled,false);
  assert.equal((await b.ingestSecurityAudit({...allowed,requestId:'another-synthetic-request'},{business:'korvnt'})).sampled,true);
  for(let i=0;i<25;i++)await a.ingestSecurityAudit(audit({requestId:`denied-${i}`}),{business:'nortivo'});
  const buffer=await data(store),events=buffer.list(ORG,'events').items;
  assert.equal(events.filter(r=>r.sourceId==='src-nortivo-security-core').length,21);
  assert.equal(events.filter(r=>r.sourceId==='src-nortivo-security-core'&&r.observedAt===new Date(NOW).toISOString()).length,20);
  const observed=events.find(r=>r.id===first.eventId);assert.equal(observed.observedAt,record.timestamp);assert.deepEqual(observed.source,{ip:null,location:null});
  assert.equal(observed.blockedRequests,1);assert.equal(observed.evidenceKind,'observed');assert.match(observed.explanation,/application policy decision/);
  assert.equal(buffer.list(ORG,'assets').items.find(r=>r.id==='asset-api-invest').integrationState,'unconfigured');
});

test('sanitized source contract rejects raw data, foreign business, malformed and stale observations',async()=>{
  const runtime=createHostedOperations({store:remoteStore(),env:env(),now:()=>NOW});
  for(const [record,business] of [[audit(),'other'],[audit({sourceIp:'1.2.3.4'}),'nortivo'],[audit({status:200}),'nortivo'],[audit({clientId:'raw-address'}),'nortivo'],[audit({timestamp:new Date(NOW-RETENTION-1).toISOString()}),'nortivo'],[audit({timestamp:new Date(NOW+61000).toISOString()}),'nortivo'],[audit({reason:'arbitrary raw message'}),'nortivo']]) {
    await assert.rejects(runtime.ingestSecurityAudit(record,{business}),e=>e.status===400);
  }
});

test('concurrent remote factories retry conflicts without duplicate events or bypassing durable sampling',async()=>{
  const store=remoteStore(),a=createHostedOperations({store,env:env(),now:()=>NOW}),b=createHostedOperations({store,env:env(),now:()=>NOW});
  const duplicate=await Promise.all([a.ingestSecurityAudit(audit(),{business:'korvnt'}),b.ingestSecurityAudit(audit(),{business:'korvnt'})]);
  assert.equal(duplicate.filter(r=>r.duplicate).length,1);assert.equal(duplicate[0].eventId,duplicate[1].eventId);
  const allowed=audit({event:'request_allowed',decision:'allow',status:200,reason:'AUTHORIZED',routeId:'concurrent-auth'});
  const sample=await Promise.all([a.ingestSecurityAudit({...allowed,requestId:'concurrent-one'},{business:'nortivo'}),b.ingestSecurityAudit({...allowed,requestId:'concurrent-two'},{business:'nortivo'})]);
  assert.equal(sample.filter(r=>r.sampled).length,1);
  const buffer=await data(store);assert.equal(buffer.list(ORG,'events').items.length,2);
});

test('real admin session requires owner grant, current MFA, server organization and CSRF for persisted private notes',async t=>{
  let time=NOW;const f=await createCoreAdminFixture({now:()=>time,profile:'korvnt-operations',owner:true});t.after(()=>f.close());
  const hostedRows=remoteStore(),store={...f.store,product:{...hostedRows.product,get:async(ns,key)=>key.startsWith(PREFIX)?hostedRows.product.get(ns,key):f.store.product.get(ns,key)}};
  const runtime=createHostedOperations({env:{...f.env,...env()},store,security:f.security,now:()=>time});
  const headers=f.headers();
  assert.equal((await runtime.handle(event('api/session'))).statusCode,200);
  assert.equal(json(await runtime.handle(event('api/session'))).authenticated,false);
  const account=await f.store.product.get('accounts',f.userId);await f.store.product.transact([{ns:'accounts',key:f.userId,ownerId:f.userId,expectedVersion:account.version,value:{...account.value,access:createOwnerGrant(time)}}]);
  const session=await runtime.handle(event('api/session',{headers}));assert.equal(session.statusCode,200);assert.equal(json(session).organizations[0].id,ORG);
  assert.equal((await runtime.handle(event('api/organizations/foreign/snapshot',{headers}))).statusCode,404);
  const b={title:'A private operator case',requestId:'private-case-request'};
  const noCsrf=await runtime.handle(event(`api/organizations/${ORG}/tickets`,{headers:{cookie:f.cookie},body:b}));assert.equal(noCsrf.statusCode,403);
  const created=await runtime.handle(event(`api/organizations/${ORG}/tickets`,{headers,body:b}));assert.equal(created.statusCode,200,created.body);
  const ticket=json(created).ticket;
  const replay=await runtime.handle(event(`api/organizations/${ORG}/tickets`,{headers,body:b}));assert.equal(json(replay).ticket.id,ticket.id);
  const message=await runtime.handle(event(`api/organizations/${ORG}/tickets/${ticket.id}/messages`,{headers,body:{text:'Private recorded note',visibility:'internal',requestId:'private-message-request'}}));assert.equal(message.statusCode,200,message.body);
  const detail=await runtime.handle(event(`api/organizations/${ORG}/tickets/${ticket.id}`,{headers}));assert.equal(json(detail).ticket.messages[0].state,'recorded');
  time+=5*60000+1;
  const expired=json(await runtime.handle(event('api/session',{headers})));assert.equal(expired.authenticated,false);assert.equal(expired.code,'MFA_REQUIRED');
  assert.equal((await runtime.handle(event(`api/organizations/${ORG}/snapshot`,{headers}))).statusCode,403);
});

test('owned website observer verifies exact proof, records actual TLS/headers, dedups checks and separates failed health',async()=>{
  const store=remoteStore(),calls=[],transport=async options=>{
    calls.push(options);if(options.mode==='proof')return {status:200,body:OWNERSHIP_PROOF+'\n'};
    return {status:200,hasCsp:false,hasHsts:true,tls:{authorized:true,validTo:'2027-01-01T00:00:00.000Z',fingerprint256:'AA:BB'}};
  };
  let time=NOW;
  const runtime=createHostedOperations({store,env:env(),now:()=>time,websiteTransport:transport,prune:async()=>({deleted:0})});
  const observed=await runtime.observeOwnedWebsites();assert.equal(observed.checked,3);assert.ok(observed.results.every(r=>r.status==='observed'));
  for(const host of OWNED_HOSTS)assert.deepEqual(calls.filter(r=>r.hostname===host).map(r=>r.mode),['proof','check']);assert.ok(calls.every(r=>OWNED_HOSTS.includes(r.hostname)));
  let buffer=await data(store,env(),()=>time);assert.equal(buffer.list(ORG,'events').items.length,3);
  assert.equal(buffer.list(ORG,'events').items[0].evidence.find(r=>r.label==='Content-Security-Policy present').value,'false');
  assert.ok(buffer.list(ORG,'assets').items.filter(r=>r.type==='website').every(r=>r.verificationState==='verified'&&r.location===null));
  await runtime.observeOwnedWebsites();buffer=await data(store,env(),()=>time);assert.equal(buffer.list(ORG,'events').items.length,3);
  time+=600000;
  const failed=createHostedOperations({store,env:env(),now:()=>time,websiteTransport:async()=>({status:200,body:'wrong-public-proof'}),prune:async()=>({deleted:0})});
  const result=await failed.observeOwnedWebsites();assert.ok(result.results.every(r=>r.status==='failed'&&r.reason==='PROOF_MISSING'));
  buffer=await data(store,env(),()=>time);assert.equal(buffer.list(ORG,'events').items.length,6);assert.ok(buffer.list(ORG,'assets').items.filter(r=>r.type==='website').every(r=>r.lastCheck.status==='failed'&&r.verificationState==='unverified'));
  const failures=buffer.list(ORG,'events').items.filter(r=>r.title==='Owned website check failed');assert.equal(failures.length,3);
  assert.ok(failures.every(r=>r.outcome==='observed'&&r.severity==='medium'&&r.evidenceKind==='observed'&&r.source.location===null&&r.destination.location===null&&!Object.hasOwn(r,'blockedRequests')));
  assert.ok(failures.every(r=>r.evidence.find(e=>e.label==='Ownership proof HTTP status').value==='200'&&!r.evidence.some(e=>e.label==='HTTP status'||e.label.includes('TLS certificate'))));
});

test('private exports persist scope audit atomically and withhold all report data if that commit fails',async t=>{
  const f=await createCoreAdminFixture({now:()=>NOW,profile:'korvnt-operations',owner:true});t.after(()=>f.close());
  const account=await f.store.product.get('accounts',f.userId);
  await f.store.product.transact([{ns:'accounts',key:f.userId,ownerId:f.userId,expectedVersion:account.version,value:{...account.value,access:createOwnerGrant(NOW)}}]);
  const remote=remoteStore();let fail=false;
  const product={...remote.product,get:async(ns,key)=>key.startsWith(PREFIX)?remote.product.get(ns,key):f.store.product.get(ns,key),transact:async changes=>{if(fail)throw Error('Synthetic durable audit outage');return remote.product.transact(changes);}};
  const runtime=createHostedOperations({store:{...f.store,product},security:f.security,env:{...f.env,...env()},now:()=>NOW});
  const exported=await runtime.handle(event(`api/organizations/${ORG}/export`,{headers:f.headers()}));
  assert.equal(exported.statusCode,200,exported.body);assert.equal(json(exported).dataset.kind,'private');
  const buffer=await data(remote);
  const audit=buffer.list(ORG,'audit').items.find(r=>r.action==='export.created');assert.equal(audit.actor,f.userId);assert.equal(audit.recordId,ORG);
  const created=await runtime.handle(event(`api/organizations/${ORG}/tickets`,{headers:f.headers(),body:{title:'Case before export',requestId:'case-before-export'}}));assert.equal(created.statusCode,200,created.body);
  const next=await runtime.handle(event(`api/organizations/${ORG}/export`,{headers:f.headers()}));assert.equal(next.statusCode,200,next.body);assert.equal(json(next).tickets.length,1);
  const repeated=await runtime.handle(event(`api/organizations/${ORG}/export`,{headers:f.headers()}));assert.equal(repeated.statusCode,200,repeated.body);
  const prior=remote.rows.size;fail=true;
  const denied=await runtime.handle(event(`api/organizations/${ORG}/export`,{headers:f.headers()}));
  assert.equal(denied.statusCode,503);assert.deepEqual(Object.keys(json(denied)),['error']);assert.equal(denied.headers['Content-Disposition'],undefined);assert.equal(remote.rows.size,prior);
});

test('retention excludes expired decrypted records and physical prune is bounded to reserved scope',async()=>{
  const store=remoteStore(),storage=createHostedStorage({store,env:env(),now:()=>NOW}),buffer=await storage.buffer();
  buffer.put(ORG,'events',{id:'expired-event',observedAt:iso(NOW-RETENTION)},NOW-1);await buffer.flush();
  const loaded=await data(store);assert.equal(loaded.list(ORG,'events').items.length,0);
  const calls=[],key=`${PREFIX}${ORG}:events:expired-event`;
  const result=await pruneHostedExpiry({SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'synthetic-only'},NOW,async(url,options)=>{calls.push({url:new URL(url),options});return {ok:true,json:async()=>[{key}]};});
  assert.equal(result.deleted,1);assert.equal(calls.length,2);
  for(const call of calls){assert.equal(call.url.searchParams.get('ns'),'eq.audit');assert.equal(call.url.searchParams.get('owner_id'),`eq.${OPERATIONS_ID}`);assert.equal(call.url.searchParams.get('expires_at'),`lte.${NOW}`);assert.ok(call.url.searchParams.get('key').includes(PREFIX));}
  assert.equal(calls[0].url.searchParams.get('limit'),'256');assert.equal(calls[1].options.method,'DELETE');
  await assert.rejects(pruneHostedExpiry({SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'synthetic-only'},NOW,async()=>({ok:true,json:async()=>[{key:'other-owner-data'}]})));
});

test('observer starts independent proof requests together and persists mixed host health without invented events',async()=>{
  const store=remoteStore(),started=[];
  let release;const allStarted=new Promise(resolve=>{release=resolve;});
  const transport=async ({hostname,mode})=>{
    if(mode==='proof') {
      started.push(hostname);if(started.length===3)release();await allStarted;
      if(hostname==='korvnt.no')throw Error('Synthetic TLS failure');
      return {status:200,body:OWNERSHIP_PROOF};
    }
    return {status:503,hasCsp:true,hasHsts:true,tls:{authorized:true,validTo:'2027-01-01T00:00:00.000Z',fingerprint256:'AA:BB'}};
  };
  const runtime=createHostedOperations({store,env:env(),now:()=>NOW,websiteTransport:transport,prune:async()=>{},observationTimeoutMs:1000});
  const result=await runtime.observeOwnedWebsites();assert.equal(started.length,3);
  assert.equal(result.results.find(r=>r.hostname==='korvnt.no').status,'failed');
  const buffer=await data(store),events=buffer.list(ORG,'events').items;
  assert.equal(events.length,3);assert.ok(events.filter(r=>r.title!=='Owned website check failed').every(r=>r.evidence.find(e=>e.label==='HTTP status').value==='503'&&r.outcome==='observed'));
  const failure=events.find(r=>r.assetId==='asset-web-korvnt-no');assert.equal(failure.title,'Owned website check failed');assert.equal(failure.severity,'medium');assert.deepEqual(failure.source,{ip:null,location:null});assert.ok(!failure.evidence.some(e=>e.label==='HTTP status'));
  assert.equal(buffer.list(ORG,'assets').items.find(r=>r.hostname==='korvnt.no').lastCheck.status,'failed');
  const source=buffer.list(ORG,'sources').items.find(r=>r.id==='src-owned-https');
  assert.equal(source.lastError,'PARTIAL_OBSERVATION_FAILURE');assert.equal(source.lastRun.status,'partial');assert.equal(source.lastRun.hosts.find(r=>r.hostname==='korvnt.no').status,'failed');
});

test('whole-observer deadline prevents any late writes after a stalled public observation',async()=>{
  const store=remoteStore();let release;
  const stalled=new Promise(resolve=>{release=resolve;});
  const runtime=createHostedOperations({store,env:env(),now:()=>NOW,websiteTransport:async()=>stalled,prune:async()=>{},observationTimeoutMs:20});
  await assert.rejects(runtime.observeOwnedWebsites(),e=>e.code==='CHECK_UNAVAILABLE');
  assert.equal(store.transactions.length,0);
  release({status:200,body:OWNERSHIP_PROOF});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(store.transactions.length,0);
});
const iso=value=>new Date(value).toISOString();

test('a full expiry batch fits the gateway and counts only confirmed removals during concurrent renewal',async()=>{
  const records=Array.from({length:256},(_,index)=>({key: `${PREFIX}${ORG}:events:${String(index).padStart(100,'0')}`}));
  const pending=new Set(records.map(row=>row.key)),renewed=records[0].key;
  const result=await pruneHostedExpiry({SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'synthetic-only'},NOW,async(url,options)=>{
    if(options.method!=='DELETE')return Response.json(records);
    assert.ok(url.length<=6144,'oversized expiry request');
    const params=new URL(url).searchParams;
    assert.equal(params.get('owner_id'),'eq.'+OPERATIONS_ID);
    assert.equal(params.get('expires_at'),'lte.'+NOW);
    assert.equal(params.get('ns'),'eq.audit');
    assert.equal(params.get('select'),'key');
    assert.equal(new Headers(options.headers).get('prefer'),'return=representation');
    const keys=params.get('key').slice(4,-1).split(',');
    for(const key of keys)assert.ok(pending.delete(key));
    return Response.json(keys.filter(key=>key!==renewed).map(key=>({key})));
  });
  assert.equal(pending.size,0);
  assert.equal(result.deleted,255);
});

test('expiry only counts confirmed deletions and ignores a renewed key',async()=>{
  const store={SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'synthetic-only'};
  const run=removed=>pruneHostedExpiry(store,NOW,async(url,options)=>Response.json(
    options.method==='DELETE'?removed:[{key:PREFIX+ORG+':events:candidate'}]));
  assert.deepEqual(await run([]),{deleted:0});
  await assert.rejects(run([{key:'unconfirmed'}]),/Storage unavailable/);
});
