import { createSupabaseStore } from '../terminal/store.mjs';
import { createAdminSecurity, OPERATIONS_COOKIE } from '../security-core/admin.mjs';
import { isOwnerAccount } from '../product/owner.mjs';
import { securityHeaders } from '../../services/security-core/src/index.mjs';
import { families, loadData, project, search, snapshot } from '../../services/korvnt-terminal/server/workspace.mjs';
import { mutate } from '../../services/korvnt-terminal/server/actions.mjs';
import { sampleData, demoAnchor, demoOrganization } from '../../services/korvnt-terminal/server/datasets.mjs';
import { readWebsite } from '../../services/korvnt-terminal/server/website.mjs';
import { validatedDeployment } from '../../services/korvnt-terminal/server/deployment-config.mjs';
import { ApiError, ROLES, DAY, hash, iso, missing, reject } from '../../services/korvnt-terminal/server/common.mjs';
import { createHostedStorage, ORG, RETENTION, pruneHostedExpiry, receiptAddress, digest } from './storage.mjs';

export const OWNED_HOSTS = Object.freeze(['nortivo.no','korvnt.no','invest.nortivo.no']);
export const OWNERSHIP_PROOF = 'korvnt-operations-648e5822-88a6-42a2-8e0e-7d92799a9dc6-v1';
const sourceId = business => `src-${business}-security-core`;
const websiteId = host => `asset-web-${host.replaceAll('.','-')}`;
const apiId = business => `asset-api-${business}`;
const header = (event,name) => Object.entries(event.headers||{}).find(([k])=>k.toLowerCase()===name)?.[1]||'';
const json = (body,statusCode=200,extra={}) => ({statusCode,headers:{...securityHeaders({https:true}),'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8',...extra},body:JSON.stringify(body)});
const org = () => ({id:ORG,name:'KORVNT Operations',kind:'private',role:'admin',capabilities:ROLES.admin.filter(c=>!['asset.write','source.manage','grant.manage'].includes(c)),
  configuration:{...validatedDeployment(ORG),retention:{days:7,automatic:true},deployment:{model:'netlify-supabase',remoteAccess:true}}});
const recentId=(prefix,time,seed)=>`${prefix}-${String(9999999999999-time).padStart(13,'0')}-${hash(seed).slice(0,32)}`;
const rowSpecs=[['assets',20],['sources',10],['events',2000],['incidents',2000],['investigations',300],['tickets',300],['recoveries',100],['audit',100]];
function request(event) {
  let url;try{url=new URL(event.rawUrl);}catch{reject(403,'INVALID_ORIGIN','Use the private KORVNT operations origin.');}
  if(url.protocol!=='https:'||url.port||url.username||url.password||url.hostname!=='korvnt.no'
    ||header(event,'host').toLowerCase()!==url.host||header(event,'sec-fetch-site')==='cross-site'
    ||(header(event,'origin')&&header(event,'origin')!==url.origin))reject(403,'INVALID_ORIGIN','Use the private KORVNT operations origin.');
  const path=url.pathname;
  if(path.includes('%')||path.includes('\\')||path.includes('//')||!path.startsWith('/operations/'))missing();
  const read=event.httpMethod==='GET',write=event.httpMethod==='POST';
  if(!read&&!write)reject(405,'METHOD_NOT_ALLOWED','Use GET or POST.');
  if(write&&header(event,'origin')!==url.origin)reject(403,'INVALID_ORIGIN','A same-origin request is required.');
  if(typeof (event.body??'')!=='string'||Buffer.byteLength(event.body??'')>16384||(!write&&(event.body||header(event,'content-length')&&header(event,'content-length')!=='0'))||write&&event.isBase64Encoded)
    reject(413,'BODY_TOO_LARGE','The request is too large.');
  return {url,path,read,write};
}
function body(event) {
  if(header(event,'content-type').split(';')[0].trim().toLowerCase()!=='application/json')reject(415,'JSON_REQUIRED','Use JSON.');
  try{const value=JSON.parse(event.body||'{}');if(!value||typeof value!=='object'||Array.isArray(value))throw Error();return value;}catch{reject(400,'INVALID_INPUT','Check the supplied fields.');}
}
const errorResponse = error => {
  const status=Number.isInteger(error?.status)&&error.status>=400&&error.status<=599?error.status:503;
  const code=status===503?'UNAVAILABLE':typeof error?.code==='string'?error.code:'UNAVAILABLE';
  const message=code==='MFA_REQUIRED'?'Sign in again with a current authenticator code.':status===401?'Sign in to your private operations workspace.':status===403?'This request is not permitted.':error instanceof ApiError&&status<500?error.message:'The private operations workspace is temporarily unavailable.';
  return json({error:{code,message}},status);
};

export function createHostedOperations({env=process.env,store:suppliedStore,now=Date.now,security:suppliedSecurity,websiteTransport=readWebsite,prune=pruneHostedExpiry,observationTimeoutMs=25000}={}) {
  if(!Number.isSafeInteger(observationTimeoutMs)||observationTimeoutMs<1||observationTimeoutMs>25000)throw Error('Invalid observation deadline.');
  let store=suppliedStore,security=suppliedSecurity,storage;
  const enabled=()=>{if(env.KORVNT_OPERATIONS_ENABLED!=='true')reject(503,'UNAVAILABLE','Operations is not enabled.');};
  const components=()=>{
    enabled();store ||= createSupabaseStore(env);security ||= createAdminSecurity({store,env,now,profile:'korvnt-operations',auditSink:line=>console.info(line)});
    storage ||= createHostedStorage({store,env,now});return {store,security,storage};
  };
  async function owner(subjectId) {
    const account=await store.product.get('accounts',subjectId);
    if(account?.ownerId!==subjectId||!isOwnerAccount(account.value))reject(403,'FORBIDDEN','Owner access is required.');
    const user=await store.findUserById(subjectId);
    if(!user||user.id!==subjectId||user.kind!=='user'||user.disabled)reject(403,'FORBIDDEN','Owner access is required.');
    return {id:user.id,name:'Operations owner',email:user.email};
  }
  async function authorize(event,mutation=false) {
    components();const principal=await security.requireAdmin(event,{routeId:'operations-private',mutation});
    return {principal,user:await owner(principal.id)};
  }
  async function initialBuffer(options={},activeStorage) {
    components();
    const bootstrap=[...OWNED_HOSTS.map(h=>['assets',websiteId(h)]),...['nortivo','korvnt','invest'].map(b=>['assets',apiId(b)]),...['nortivo','korvnt'].map(b=>['sources',sourceId(b)]),['sources','src-owned-https']];
    const buffer=await (activeStorage||storage).buffer({...options,records:[...bootstrap,...(options.records||[])]});
    const at=iso(now());
    for(const host of OWNED_HOSTS)if(!buffer.record(ORG,'assets',websiteId(host)))buffer.put(ORG,'assets',{id:websiteId(host),orgId:ORG,type:'website',name:host,hostname:host,owner:'Private Operations',location:null,createdAt:at,lastObservedAt:null,verificationState:'unverified',integrationState:'unconfigured',coverage:'No observations',relatedAssetIds:[],findings:[]});
    for(const business of ['nortivo','korvnt','invest'])if(!buffer.record(ORG,'assets',apiId(business)))buffer.put(ORG,'assets',{id:apiId(business),orgId:ORG,type:'api',name:`${business.toUpperCase()} application API`,endpoint:`https://${business==='invest'?'invest.nortivo.no':business+'.no'}/.netlify/functions/${{invest:'terminal',nortivo:'workflow-inbox',korvnt:'korvnt-service'}[business]}`,owner:'Private Operations',location:null,createdAt:at,lastObservedAt:null,verificationState:'configured',integrationState:'unconfigured',coverage:business==='invest'?'No configured API telemetry source':'No observations',relatedAssetIds:[],findings:[]});
    for(const business of ['nortivo','korvnt'])if(!buffer.record(ORG,'sources',sourceId(business)))buffer.put(ORG,'sources',{id:sourceId(business),orgId:ORG,name:`${business.toUpperCase()} application access audit`,provider:'First-party security-core',capabilities:['application_access_decisions'],assetIds:[apiId(business)],status:'unconfigured',coverage:'Sampled application decisions; no network or firewall telemetry',lastObservedAt:null,lastIngestedAt:null,retention:'7 days, sampled records only',configurationRequired:[],replay:true});
    if(!buffer.record(ORG,'sources','src-owned-https'))buffer.put(ORG,'sources',{id:'src-owned-https',orgId:ORG,name:'Owned website HTTPS observations',provider:'KORVNT HTTPS/TLS checker',capabilities:['https_status','response_headers','tls_certificate'],assetIds:OWNED_HOSTS.map(websiteId),status:'unconfigured',coverage:'Point-in-time HTTPS observations',lastObservedAt:null,lastIngestedAt:null,retention:'7 days',configurationRequired:['Publish the exact ownership verification file.'],replay:true});
    return buffer;
  }
  function accountSession(user,csrfToken) {return {authenticated:true,user,organizations:[org()],csrfToken};}
  async function handle(event) {
    try {
      enabled();const {url,path,read,write}=request(event);
      if(path.startsWith('/operations/demo/api/')) {
        if(!read)reject(403,'DEMO_READ_ONLY','Demo records are read only.');
        const parts=path.slice('/operations/demo/api/'.length).split('/'),[family,recordId]=parts;
        const demo=sampleData(),organization=demoOrganization();
        if(parts.length===1&&family==='session')return json({authenticated:false,organizations:[organization]});
        if(parts.length===1&&family==='snapshot')return json(snapshot(demo,organization,url.searchParams,demoAnchor,'demo'));
        if(parts.length===1&&family==='search')return json(search(demo,organization,url.searchParams.get('q')));
        if(parts.length===2&&Object.hasOwn(families,family))return json({[families[family]]:project(family,demo[family].find(v=>v.id===recordId),organization)});
        missing();
      }
      if(!path.startsWith('/operations/api/'))missing();components();
      if(write&&path==='/operations/api/login') {
        const response=await security.login(event);let result;try{result=JSON.parse(response.body);}catch{return errorResponse(null);}
        if(response.statusCode!==200)return errorResponse({status:response.statusCode,code:result.code});
        try {const user=await owner(result.admin?.id);return json(accountSession(user,result.csrfToken),200,{'Set-Cookie':response.headers['Set-Cookie']});}
        catch(error){const raw=response.headers['Set-Cookie']?.match(new RegExp(`${OPERATIONS_COOKIE}=([A-Za-z0-9_-]{43})`))?.[1];if(raw)await store.deleteSession(hash(raw));throw error;}
      }
      if(read&&path==='/operations/api/session') {
        const response=await security.session(event),value=JSON.parse(response.body);
        if(response.statusCode===401||value.code==='MFA_REQUIRED')return json({authenticated:false,organizations:[],...(value.code==='MFA_REQUIRED'?{message:'Sign in again with a current authenticator code.',code:'MFA_REQUIRED'}:{})});
        if(response.statusCode!==200)return errorResponse({status:response.statusCode,code:value.code});
        return json(accountSession(await owner(value.admin?.id),value.csrfToken));
      }
      const {user}=await authorize(event,write);
      if(write&&path==='/operations/api/logout')return security.logout(event);
      const match=/^\/operations\/api\/organizations\/([^/]+)\/(.+)$/.exec(path);
      if(!match||match[1]!==ORG)missing();
      const parts=match[2].split('/'),[family,recordId]=parts,organization=org();
      const b=write?body(event):null;
      const records=[];
      if(recordId&&['assets','events','tickets','investigations'].includes(family))records.push([family,recordId]);
      if(b?.requestId)records.push(receiptAddress(user.id,parts.join('/'),b.requestId));
      if(b?.incidentId)records.push(['incidents',b.incidentId]);
      if(b?.investigationId)records.push(['investigations',b.investigationId]);
      const day=`actions-${Math.floor(now()/DAY)}`;if(write||family==='export')records.push(['control',day]);
      const buffer=await initialBuffer({families:rowSpecs,records});
      if(write&&b?.requestId) {
        const prior=buffer.priorReceipt(ORG,user.id,parts.join('/'),b.requestId,digest(b));
        if(prior)return json(prior);
      }
      const linkedIncident=b?.incidentId||(b?.investigationId&&buffer.record(ORG,'investigations',b.investigationId)?.incidentId);
      if(linkedIncident) {
        await buffer.preload([['incidents',linkedIncident]]);
        const linkedEvent=buffer.record(ORG,'incidents',linkedIncident)?.eventId;
        if(linkedEvent)await buffer.preload([['events',linkedEvent]]);
      }
      let result;
      if(read&&parts.length===1&&(family==='snapshot'||family==='export')) {
        result=snapshot(loadData(buffer,organization),organization,url.searchParams,now(),'private');
        if(family==='export') {
          const count=buffer.record(ORG,'control',day)?.count||0;
          if(count>=100)reject(429,'RATE_LIMITED','The daily private action limit has been reached.');
          await authorize(event,false);
          buffer.audit(ORG,user.id,'export.created',ORG,now());
          buffer.put(ORG,'control',{id:day,count:count+1});
          await buffer.flush();
          return json(result,200,{'Content-Disposition':'attachment; filename="korvnt-operations.json"'});
        }
      } else if(read&&parts.length===1&&family==='search')result=search(loadData(buffer,organization),organization,url.searchParams.get('q'));
      else if(read&&parts.length===2&&Object.hasOwn(families,family))result={[families[family]]:project(family,buffer.need(ORG,family,recordId),organization)};
      else if(write) {
        if(family==='assets')reject(409,'FIXED_ASSETS','Owned website checks are managed by the private scheduled observer.');
        if(!['tickets','investigations'].includes(family))missing();
        if(parts.length===1&&buffer.list(ORG,family,{limit:301}).items.length>=300)reject(409,'RECORD_LIMIT','This workspace has reached its case record limit.');
        const count=buffer.record(ORG,'control',day)?.count||0;
        if(count>=100)reject(429,'RATE_LIMITED','The daily case action limit has been reached.');
        await authorize(event,true);
        result=await mutate({store:buffer,org:organization,actor:user,parts,b,now,recheck:()=>authorize(event,true)});
        await authorize(event,true);
        buffer.put(ORG,'control',{id:day,count:count+1});
      } else missing();
      await buffer.flush();return json(result);
    }catch(error){return errorResponse(error);}
  }

  async function ingestSecurityAudit(record,{business}={}) {
    enabled();components();
    if(!['nortivo','korvnt'].includes(business))reject(400,'INVALID_SOURCE','Unknown application source.');
    const allowed=['version','timestamp','event','decision','routeId','status','reason','requestId','durationMs','subjectId','clientId'];
    if(!record||typeof record!=='object'||Array.isArray(record)||Object.keys(record).some(k=>!allowed.includes(k))||record.version!==1
      ||!['request_allowed','request_denied','dependency_unavailable','internal_error'].includes(record.event)||!['allow','deny'].includes(record.decision)
      ||typeof record.routeId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/.test(record.routeId)
      ||!Number.isInteger(record.status)||record.status<100||record.status>599
      ||(record.event==='request_allowed')!==(record.decision==='allow')||(record.decision==='allow'&&record.status>=400)||(record.decision==='deny'&&record.status<400)
      ||typeof record.timestamp!=='string'||!/^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d\.\d{3}Z$/.test(record.timestamp)
      ||!Number.isFinite(Date.parse(record.timestamp))||new Date(record.timestamp).toISOString()!==record.timestamp||Date.parse(record.timestamp)>now()+60000||Date.parse(record.timestamp)<now()-RETENTION
      ||['subjectId','clientId'].some(k=>record[k]!=null&&(typeof record[k]!=='string'||!/^[a-f0-9]{64}$/.test(record[k])))
      ||(record.requestId!=null&&(typeof record.requestId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/.test(record.requestId)))
      ||(record.reason!=null&&(typeof record.reason!=='string'||!securityReasons.has(record.reason)))
      ||(record.durationMs!=null&&(!Number.isSafeInteger(record.durationMs)||record.durationMs<0||record.durationMs>DAY)))reject(400,'INVALID_INPUT','Invalid sanitized security audit.');
    const time=Date.parse(record.timestamp),seed=digest([business,record]),eventId=recentId('evt',time,seed),incidentId=recentId('INC',time,seed);
    const bucketId=`sample-${business}-${Math.floor(time/300000)}`,dayId=`sample-day-${business}-${Math.floor(time/DAY)}`;
    for(let attempt=0;attempt<3;attempt++) {
      const buffer=await initialBuffer({records:[['events',eventId],['control',bucketId],['control',dayId]]});
      if(buffer.record(ORG,'events',eventId))return {eventId,duplicate:true,sampled:false};
      const bucket=buffer.record(ORG,'control',bucketId)||{id:bucketId,count:0,routes:{}},daily=buffer.record(ORG,'control',dayId)||{id:dayId,count:0};
      const route=hash(`${record.event}:${record.routeId}`),limit=record.event==='request_allowed'?1:20;
      if(bucket.count>=20||daily.count>=300||(bucket.routes[route]||0)>=limit||Object.keys(bucket.routes).length>=50)return {eventId:null,duplicate:false,sampled:true,reason:'SAMPLE_LIMIT'};
      bucket.count++;bucket.routes[route]=(bucket.routes[route]||0)+1;daily.count++;
      const observedAt=iso(time),ingestedAt=iso(now()),source=buffer.need(ORG,'sources',sourceId(business)),asset=buffer.need(ORG,'assets',apiId(business));
      const denied=record.event==='request_denied';
      const event={id:eventId,orgId:ORG,assetId:asset.id,sourceId:source.id,sourceRecordRef:seed,incidentId,title:denied?'Application request denied':record.event==='request_allowed'?'Application request allowed':'Application dependency or execution unavailable',type:'api',observedAt,ingestedAt,
        outcome:denied?'blocked':record.decision==='allow'?'allowed':'observed',...(denied?{blockedRequests:1}:{}),severity:record.status>=500?'medium':denied?'low':'info',evidenceKind:'observed',
        explanation:'One sampled first-party application access decision. A denial is an application policy decision; it does not establish a malicious request or network protection. Counts include stored observations only.',
        source:{ip:null,location:null},destination:{assetId:asset.id,location:null},evidence:[{label:'Application access decision',value:record.decision,sourceRef:seed},{label:'Application route',value:record.routeId,sourceRef:seed},{label:'HTTP status',value:String(record.status),sourceRef:seed},...(record.reason?[{label:'Application decision reason',value:record.reason,sourceRef:seed}]:[])],responseHistory:[],securityAudit:record};
      buffer.put(ORG,'events',event,time+RETENTION);buffer.put(ORG,'incidents',{id:incidentId,eventId},time+RETENTION);
      source.status='connected';source.lastObservedAt=source.lastObservedAt>observedAt?source.lastObservedAt:observedAt;source.lastIngestedAt=ingestedAt;
      asset.integrationState='connected';if(!asset.lastObservedAt||asset.lastObservedAt<=observedAt){asset.lastObservedAt=observedAt;asset.lastObservedSourceId=source.id;}asset.coverage='Sampled application access decisions';
      buffer.put(ORG,'sources',source);buffer.put(ORG,'assets',asset);buffer.put(ORG,'control',bucket,(Math.floor(time/300000)+1)*300000+RETENTION);buffer.put(ORG,'control',daily,(Math.floor(time/DAY)+1)*DAY+RETENTION);buffer.audit(ORG,source.id,'application.observed',eventId,now());
      try{await buffer.flush();return {eventId,duplicate:false,sampled:false};}catch(error){if(error.code!=='RETRY_REQUIRED'||attempt===2)throw error;}
    }
  }
  async function observeOwnedWebsites() {
    enabled();components();
    const controller=new AbortController(),signal=controller.signal;
    const timer=setTimeout(()=>controller.abort(),observationTimeoutMs);
    const timeout=()=>reject(503,'CHECK_UNAVAILABLE','The scheduled observation deadline was reached.');
    const bounded=async work=>{
      if(signal.aborted)timeout();
      let cancel;
      try{return await Promise.race([Promise.resolve().then(()=>{if(signal.aborted)timeout();return work();}),new Promise((_,bad)=>{
        cancel=()=>bad(new ApiError(503,'CHECK_UNAVAILABLE','The scheduled observation deadline was reached.'));signal.addEventListener('abort',cancel,{once:true});
      })]);}finally{if(cancel)signal.removeEventListener('abort',cancel);}
    };
    const observerFetch=(url,options={})=>fetch(url,{...options,signal:options.signal?AbortSignal.any([signal,options.signal]):signal});
    try {
    const baseStore=suppliedStore||createSupabaseStore(env,observerFetch);
    const observerStore={product:Object.fromEntries(['get','list','transact'].map(method=>[method,(...args)=>bounded(()=>baseStore.product[method](...args))]))};
    const observerStorage=createHostedStorage({store:observerStore,env,now});
    // Pruning is awaited by the scheduled worker, never an untracked background task.
    await bounded(()=>prune(env,now(),observerFetch));
    const results=[];
    // Independent public connections run together; durable commits remain
    // sequential so the shared CAS revision does not create self-contention.
    const observations=await bounded(()=>Promise.all(OWNED_HOSTS.map(async host=>{
      const at=now();
      let proof,observation,problem;
      try {
        proof=await websiteTransport({hostname:host,mode:'proof',allowHosts:OWNED_HOSTS});
        if(proof.status!==200||proof.body.trim()!==OWNERSHIP_PROOF)reject(409,'PROOF_MISSING','Owned website verification proof is missing.');
        observation=await websiteTransport({hostname:host,mode:'check',allowHosts:OWNED_HOSTS});
        if(!Number.isInteger(observation.status)||observation.status<100||observation.status>599||typeof observation.hasCsp!=='boolean'||typeof observation.hasHsts!=='boolean'||observation.tls?.authorized!==true||!Number.isFinite(Date.parse(observation.tls.validTo))||typeof observation.tls.fingerprint256!=='string')throw Error('Observation unavailable.');
      }catch(error){problem=error?.code==='PROOF_MISSING'?'PROOF_MISSING':'HTTPS_CHECK_UNAVAILABLE';}
      return {host,at,proof,observation,problem};
    })));
    const failures=observations.filter(o=>o.problem);
    const runHealth={at:iso(Math.max(...observations.map(o=>o.at))),status:failures.length===3?'failed':failures.length?'partial':'completed',
      hosts:observations.map(o=>({hostname:o.host,status:o.problem?'failed':'observed',...(o.problem?{reason:o.problem}:{})}))};
    for(const {host,at,proof,observation,problem} of observations) {
      const slot=Math.floor(at/600000),eventId=recentId('evt',slot*600000,`website:${host}:${slot}`),incidentId=recentId('INC',slot*600000,`website:${host}:${slot}`);
      let stored=false;
      for(let attempt=0;attempt<3;attempt++) {
        const checkId=`website-${host.replaceAll('.','-')}-${slot}`;
        if(signal.aborted)timeout();
        const buffer=await initialBuffer({records:[['events',eventId],['control',checkId]]},observerStorage),asset=buffer.need(ORG,'assets',websiteId(host)),source=buffer.need(ORG,'sources','src-owned-https');
        if(buffer.record(ORG,'control',checkId)||buffer.record(ORG,'events',eventId)||asset.lastCheck?.at>iso(at)){stored=true;break;}
        const observedAt=iso(at),seed=`website:${host}:${slot}`;
        if(problem) {
          asset.lastCheck={status:'failed',at:observedAt,reason:problem==='PROOF_MISSING'?'Ownership verification unavailable':'HTTPS observation unavailable'};
          if(problem==='PROOF_MISSING'){asset.verificationState='unverified';asset.integrationState='unconfigured';}
          else if(proof?.status===200&&typeof proof.body==='string'&&proof.body.trim()===OWNERSHIP_PROOF)asset.verificationState='verified';
          const failure={id:eventId,orgId:ORG,assetId:asset.id,sourceId:source.id,sourceRecordRef:seed,incidentId,title:'Owned website check failed',type:'website',observedAt,ingestedAt:iso(now()),outcome:'observed',severity:'medium',evidenceKind:'observed',
            explanation:problem==='PROOF_MISSING'?'The scheduled checker could not verify the required public ownership proof. No website response or TLS health result was established.':'The scheduled checker could not complete an authenticated HTTPS observation. This records an observation failure and does not establish an attack or an enforcement action.',
            source:{ip:null,location:null},destination:{assetId:asset.id,location:null},evidence:[{label:'Scheduled check outcome',value:problem==='PROOF_MISSING'?'Ownership proof unavailable or mismatched':'HTTPS observation unavailable',sourceRef:seed},
              ...(Number.isInteger(proof?.status)&&proof.status>=100&&proof.status<=599?[{label:'Ownership proof HTTP status',value:String(proof.status),sourceRef:seed}]:[])],responseHistory:[]};
          buffer.put(ORG,'events',failure,at+RETENTION);buffer.put(ORG,'incidents',{id:incidentId,eventId},at+RETENTION);
          source.status='connected';source.lastObservedAt=observedAt;source.lastIngestedAt=iso(now());source.lastAttemptAt=observedAt;source.lastError=failures.length===3?'HTTPS_CHECK_UNAVAILABLE':'PARTIAL_OBSERVATION_FAILURE';source.lastRun=runHealth;
          buffer.put(ORG,'assets',asset);buffer.put(ORG,'sources',source);buffer.audit(ORG,'scheduled-observer','website.check_failed',eventId,at);
        }else {
          const event={id:eventId,orgId:ORG,assetId:asset.id,sourceId:source.id,sourceRecordRef:seed,incidentId,title:'Owned website HTTPS/TLS observation',type:'website',observedAt,ingestedAt:iso(now()),outcome:'observed',severity:observation.status>=400||!observation.hasCsp?'medium':'low',evidenceKind:'observed',explanation:'An ownership-verified, DNS-pinned HTTPS connection observed this HTTP response, header presence and authenticated TLS certificate. This is a point-in-time health observation.',source:{ip:null,location:null},destination:{assetId:asset.id,location:null},evidence:[{label:'HTTP status',value:String(observation.status),sourceRef:seed},{label:'Content-Security-Policy present',value:String(observation.hasCsp),sourceRef:seed},{label:'Strict-Transport-Security present',value:String(observation.hasHsts),sourceRef:seed},{label:'TLS certificate verified until',value:observation.tls.validTo,sourceRef:seed},{label:'Certificate SHA-256 fingerprint',value:observation.tls.fingerprint256,sourceRef:seed}],responseHistory:[]};
          buffer.put(ORG,'events',event,at+RETENTION);buffer.put(ORG,'incidents',{id:incidentId,eventId},at+RETENTION);
          asset.verificationState='verified';asset.integrationState='connected';asset.lastObservedAt=observedAt;asset.lastObservedSourceId=source.id;asset.coverage='Point-in-time HTTPS/TLS observations';asset.lastCheck={status:'completed',at:observedAt,eventId};asset.findings=[...(!observation.hasCsp?[{id:'finding-csp',title:'Content-Security-Policy header absent',severity:'medium',status:'open',eventId,sourceRef:seed,observedAt}]:[]),...(!observation.hasHsts?[{id:'finding-hsts',title:'Strict-Transport-Security header absent',severity:'low',status:'open',eventId,sourceRef:seed,observedAt}]:[])];
          source.status='connected';source.lastObservedAt=observedAt;source.lastIngestedAt=iso(now());source.lastError=failures.length?'PARTIAL_OBSERVATION_FAILURE':null;source.lastRun=runHealth;source.configurationRequired=[];buffer.put(ORG,'assets',asset);buffer.put(ORG,'sources',source);buffer.audit(ORG,'scheduled-observer','website.observed',eventId,at);
        }
        buffer.put(ORG,'control',{id:checkId,observedAt,status:problem?'failed':'observed'},at+RETENTION);
        try{await buffer.flush();stored=true;break;}catch(error){if(error.code!=='RETRY_REQUIRED'||attempt===2)throw error;}
      }
      results.push({hostname:host,status:problem?'failed':'observed',eventId,...(problem?{reason:problem}:{}),stored});
    }
    return {checked:results.length,results};
    } finally {clearTimeout(timer);controller.abort();}
  }
  return Object.freeze({handle,ingestSecurityAudit,observeOwnedWebsites});
}
const securityReasons=new Set(['AUTHORIZED','AUTH_REQUIRED','AUTH_UNAVAILABLE','FORBIDDEN','MFA_REQUIRED','INVALID_ORIGIN','CSRF_FAILED','METHOD_NOT_ALLOWED','INVALID_BODY','BODY_TOO_LARGE','UNSUPPORTED_MEDIA_TYPE','RATE_LIMITED','RATE_LIMIT_UNAVAILABLE','AUDIT_UNAVAILABLE','CLIENT_CONTEXT_REQUIRED','NOT_FOUND','UNAVAILABLE']);
