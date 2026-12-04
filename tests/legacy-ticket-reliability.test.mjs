import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {handler as tickets} from '../netlify/functions/tickets.mjs';
import {handler as access} from '../netlify/functions/ticket-access.mjs';
import {readToken} from '../netlify/functions/_ticket-security.mjs';
import {renderLocale} from '../scripts/build-locales.mjs';

// Every outbound request is intercepted. These are synthetic fixtures, never
// customer records, real emails, a production database or an applied migration.
Object.assign(process.env, {ADMIN_SESSION_SECRET:'synthetic-ticket-reliability-secret-over-32-bytes',
  SUPABASE_URL:'https://database.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic-key',
  RESEND_API_KEY:'synthetic-mail',SUPPORT_FROM_EMAIL:'support@example.invalid',
  URL:'https://nortivo.no',CONTEXT:'production'});
for (const key of ['DEPLOY_PRIME_URL','DEPLOY_URL','ADMIN_NOTIFICATION_EMAIL','NETLIFY_DEV']) delete process.env[key];
const event = body => ({httpMethod:'POST',rawUrl:'https://nortivo.no/.netlify/functions/tickets',headers:{origin:'https://nortivo.no','content-type':'application/json','x-nf-client-connection-ip':'synthetic-fixture'},body:JSON.stringify(body)});
const payload = overrides => ({submissionId:crypto.randomUUID(),name:'Synthetic fixture',email:'fixture@example.invalid',subject:'Synthetic retry',message:'Synthetic message without customer data.',language:'en',...overrides});
const json = value => ({ok:true,status:200,text:async()=>value===null?'':JSON.stringify(value)});

function fixture(t, {loseInsertResponse=false,missingMigration=false,limit=Infinity}={}) {
  const state={rows:new Map(),mails:[],rateCalls:0,inserts:0};
  // Each mocked database is independent, including warmed decisions for its limits.
  const previousRateKey=process.env.SECURITY_CORE_RATE_KEY;
  process.env.SECURITY_CORE_RATE_KEY=`synthetic-legacy-ticket-rate-${crypto.randomUUID()}`;
  t.after(()=>{
    if(previousRateKey===undefined)delete process.env.SECURITY_CORE_RATE_KEY;
    else process.env.SECURITY_CORE_RATE_KEY=previousRateKey;
  });
  t.mock.method(console,'error',()=>{}); t.mock.method(console,'info',()=>{});
  t.mock.method(globalThis,'fetch',async(raw,options={})=>{
    const url=new URL(raw);
    if(url.pathname.endsWith('/rpc/terminal_consume_limit')) {
      state.rateCalls++;
      const allowed=state.rateCalls<=limit;
      return json({allowed,retryAfterMs:allowed?0:1000});
    }
    if(raw==='https://api.resend.com/emails') {state.mails.push(JSON.parse(options.body));return json({id:'synthetic-mail'});}
    assert.equal(url.origin,'https://database.invalid','Unexpected external request blocked');
    assert.equal(url.pathname,'/rest/v1/tickets');
    if(options.method==='POST') {
      if(missingMigration)return {ok:false,status:400,text:async()=>'{}'};
      assert.equal(url.searchParams.get('on_conflict'),'submission_key');
      assert.equal(options.headers.Prefer,'resolution=ignore-duplicates,return=representation');
      const row=JSON.parse(options.body);
      if(state.rows.has(row.submission_key))return json([]);
      const saved={...row,id:crypto.randomUUID(),status:'open',confirmation_sent:null};
      state.rows.set(row.submission_key,saved);state.inserts++;
      if(loseInsertResponse) {loseInsertResponse=false;throw new Error('Synthetic response lost after commit');}
      return json([saved]);
    }
    const key=url.searchParams.get('submission_key')?.slice(3);
    const email=url.searchParams.get('email')?.slice(3);
    const rows=key?[state.rows.get(key)].filter(row=>row?.email===email):[...state.rows.values()].filter(row=>row.email===email&&row.ticket_number===url.searchParams.get('ticket_number')?.slice(3));
    if(options.method==='PATCH') {for(const row of rows)Object.assign(row,JSON.parse(options.body));return json(null);}
    return json(rows);
  });
  return state;
}

test('discarded success response replays one ticket, one mail and the same creation receipt',async t=>{
  const state=fixture(t),body=payload();
  const discarded=await tickets(event(body));
  const replay=await tickets(event(body));
  assert.equal(discarded.statusCode,201);assert.equal(replay.statusCode,201);
  assert.deepEqual(JSON.parse(replay.body),JSON.parse(discarded.body));
  assert.equal(state.inserts,1);assert.equal(state.mails.length,1);
  assert.equal(state.rateCalls,6,'Every attempt retains IP, email and support-service rate enforcement');
  assert.equal(replay.headers['Set-Cookie'],undefined);
  assert.deepEqual(Object.keys(JSON.parse(replay.body).ticket).sort(),['status','ticket_number']);
});

test('response lost after database commit can recover the reference without another insert or invented delivery',async t=>{
  const state=fixture(t,{loseInsertResponse:true}),body=payload();
  assert.equal((await tickets(event(body))).statusCode,503);
  const replay=await tickets(event(body));
  assert.equal(replay.statusCode,201);assert.equal(state.inserts,1);
  assert.equal(state.mails.length,0);assert.equal(JSON.parse(replay.body).confirmationSent,null);
});

test('concurrent same-command requests have one atomic insert and one confirmation',async t=>{
  const state=fixture(t),body=payload();
  const results=await Promise.all([tickets(event(body)),tickets(event(body)),tickets(event(body))]);
  assert.ok(results.every(result=>result.statusCode===201));
  assert.equal(new Set(results.map(result=>JSON.parse(result.body).ticket.ticket_number)).size,1);
  assert.equal(state.inserts,1);assert.equal(state.mails.length,1);
});

test('command reuse cannot change content, retrieve another owner, or prevent a genuinely new enquiry',async t=>{
  const state=fixture(t),body=payload();
  const first=await tickets(event(body));
  const changed=await tickets(event({...body,message:'A different synthetic enquiry.'}));
  assert.equal(changed.statusCode,409);assert.equal(JSON.parse(changed.body).code,'SUBMISSION_CONFLICT');
  assert.ok(!changed.body.includes(JSON.parse(first.body).ticket.ticket_number));
  const otherOwner=await tickets(event({...body,email:'other@example.invalid'}));
  const newEnquiry=await tickets(event({...body,submissionId:crypto.randomUUID()}));
  assert.equal(otherOwner.statusCode,201);assert.equal(newEnquiry.statusCode,201);
  assert.equal(state.inserts,3);
  assert.equal(new Set([...state.rows.values()].map(row=>row.ticket_number)).size,3);
});

test('validation, same-origin checks and shared throttling run before storage, including replays',async t=>{
  const state=fixture(t,{limit:3}),body=payload();
  for(const submissionId of [undefined,'bad','00000000-0000-0000-0000-000000000000'])assert.equal((await tickets(event({...body,submissionId}))).statusCode,400);
  assert.equal((await tickets(event({...body,company:'synthetic-honeypot'}))).statusCode,400);
  assert.equal((await tickets({...event(body),headers:{origin:'https://attacker.invalid'}})).statusCode,403);
  assert.equal(state.rateCalls,0);assert.equal(state.inserts,0);
  assert.equal((await tickets(event(body))).statusCode,201);
  assert.equal((await tickets(event(body))).statusCode,429);
  assert.equal(state.inserts,1);
});

test('unapplied migration fails closed with an honest unavailable response',async t=>{
  const state=fixture(t,{missingMigration:true});
  const result=await tickets(event(payload()));
  assert.equal(result.statusCode,503);assert.equal(JSON.parse(result.body).code,'UNAVAILABLE');
  assert.equal(state.inserts,0);assert.equal(state.mails.length,0);
});

test('captured confirmation and access mails carry each explicit locale and keep bearer proof only in the fragment',async t=>{
  const state=fixture(t);
  for(const language of ['nb','en']) {
    const body=payload({language}),result=await tickets(event(body));
    const ticketNumber=JSON.parse(result.body).ticket.ticket_number;
    const confirmation=new URL(state.mails.at(-1).text.match(/https:\/\/\S+/)[0]);
    assert.equal(confirmation.pathname,`/${language}/support/`);assert.equal(confirmation.hash,'#find');
    await access(event({action:'request',ticketNumber,email:body.email,language}));
    const link=new URL(state.mails.at(-1).text.match(/https:\/\/\S+/)[0]);
    assert.equal(link.pathname,`/${language}/support/`);assert.equal(link.search,'');
    assert.ok(!link.href.includes(body.email));
    const token=new URLSearchParams(link.hash.slice(1)).get('access');
    assert.equal(readToken(token,'email-proof').ticketNumber,ticketNumber);
    assert.equal(readToken(token,'email-proof').email,body.email);
    // Do not print, snapshot, persist or put this synthetic bearer into a query.
  }
});

function node(id='') {
  const attributes=new Map(),listeners=new Map();
  return {id,value:'',hidden:false,disabled:false,textContent:'',dataset:{},validity:{valid:true},className:'',listeners,children:[],
    classList:{toggle(){}},setAttribute:(key,value)=>attributes.set(key,value),getAttribute:key=>attributes.get(key),hasAttribute:key=>attributes.has(key),removeAttribute:key=>attributes.delete(key),
    addEventListener:(name,handler)=>listeners.set(name,handler),focus(){this.focused=true;},append(...children){this.children.push(...children);},replaceChildren(){this.children=[];}};
}

async function controllerFixture(route,{siteAvailable=true,firstFailure=true,deferred=false}={}) {
  const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,node(id));return nodes.get(id);};
  const contact=route==='contact',form=get(contact?'contact-form':'ticket-form');
  const inputIds=contact?['contact-name','contact-email','contact-message']:['name','email','subject','message','company','ticket-number','lookup-email'];
  for(const id of inputIds){get(id).value=id.includes('email')?'fixture@example.invalid':id.includes('message')?'Synthetic complete message.':id.includes('subject')?'Synthetic subject':'Synthetic';get(id+'-error');}
  get('company').value='';get('ticket-number').value='NT-2026-ABC234';
  form.elements=Object.fromEntries((contact?['name','email','message']:['name','email','subject','message','company']).map(name=>[name,get(contact?'contact-'+name:name)]));
  form.elements.type={value:'other'};form.elements.company=get('company');
  const button=get('submit');button.disabled=true;button.querySelector=()=>get('submit-label');form.querySelector=()=>button;
  form.querySelectorAll=()=>contact?[]:['name','email','subject','message'].map(get);form.reset=()=>{for(const field of Object.values(form.elements))field.value='';};
  get('lookup-form').querySelector=()=>get('lookup-submit');get('lookup-submit').disabled=true;
  const documentListeners=new Map();
  const document={querySelector:selector=>selector==='#contact-form'?form:selector==='#contact-feedback'?get('contact-feedback'):selector==='[data-ticket-korvnt-return]'?get('korvnt-return'):get('tablist'),getElementById:get,addEventListener:(name,handler)=>documentListeners.set(name,handler),createElement:()=>node(),createTextNode:text=>({textContent:text})};
  let locale='en';const dictionaries={en:{},nb:{}};
  const site={register:copy=>{for(const lang of ['en','nb'])Object.assign(dictionaries[lang],copy[lang]);},translate:key=>dictionaries[locale][key]||key,getLanguage:()=>locale,applyTranslations(){}};
  const calls=[];let fail=firstFailure;
  let releaseResponse;
  const responseGate=deferred?new Promise(resolve=>releaseResponse=resolve):Promise.resolve();
  const context={document,window:{Nortivo:siteAvailable?site:undefined,crypto},crypto,location:{hash:'',pathname:`/en/${route}/`,search:''},history:{replaceState(){}},
    setTimeout,clearTimeout,AbortController,URLSearchParams,Intl,FormData:class {constructor(current){return Object.entries(current.elements).filter(([name])=>['name','email','subject','message','company'].includes(name)).map(([name,field])=>[name,field.value])[Symbol.iterator]();}},
    fetch:async(path,options)=>{calls.push(JSON.parse(options.body));if(fail){fail=false;throw new Error('Synthetic lost response');}await responseGate;return {ok:true,json:async()=>({ticket:{ticket_number:'NT-2026-ABC234'},confirmationSent:true})};}};
  await vm.runInNewContext(await readFile(new URL(`../dist/assets/${route}.js`,import.meta.url),'utf8'),context);
  const send=async()=>{const handler=form.listeners.get('submit');assert.ok(handler);await handler({preventDefault(){},currentTarget:form});};
  return {nodes,get,form,button,calls,send,release:()=>releaseResponse?.(),setLanguage:value=>{locale=value;documentListeners.get('nortivo:language')?.();}};
}

test('actual site → Contact → brand initialization and copy completion retain local/production KORVNT origin, locale and tracking fragment',async()=>{
  const source=await readFile(new URL('../dist/contact/index.html',import.meta.url),'utf8');
  const linkTag=source.match(/<a\b(?=[^>]*data-ticket-korvnt-return)[^>]*>/)[0];
  const initialHref=linkTag.match(/href="([^"]+)"/)[1];
  const brandPath=linkTag.match(/data-brand-path="([^"]*)"/)[1];
  const portal=JSON.parse(await readFile(new URL('../dist/assets/portal-copy.json',import.meta.url),'utf8'));
  const codes=await Promise.all(['site.js','contact.js','brand/company.js'].map(file=>readFile(new URL('../dist/assets/'+file,import.meta.url),'utf8')));
  for(const local of [false,true]) for(const initialLocale of ['en','nb']) {
    const origin=local?'http://nortivo.localhost:4781':'https://nortivo.no';
    const securityOrigin=local?'http://korvnt.localhost:4781':'https://korvnt.no';
    const location=new URL(`/${initialLocale}/contact/`,origin),listeners=new Map();
    const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,node(id));return nodes.get(id);};
    const anchor=get('korvnt-return');anchor.dataset={brandDestination:'security',brandPath};
    anchor.setAttribute('href',initialHref);
    anchor.setAttribute('data-ticket-korvnt-return','');
    Object.defineProperty(anchor,'href',{get:()=>anchor.getAttribute('href'),set:value=>anchor.setAttribute('href',value)});
    const unmarked=get('unmarked-security-link');unmarked.dataset={brandDestination:'security',brandPath:'/'};
    unmarked.setAttribute('href','https://korvnt.no/en/?legacy=1#original-fragment');
    Object.defineProperty(unmarked,'href',{get:()=>unmarked.getAttribute('href'),set:value=>unmarked.setAttribute('href',value)});
    const form=get('contact-form'),button=get('submit');button.disabled=true;
    button.querySelector=()=>get('submit-label');form.querySelector=()=>button;
    form.elements=Object.fromEntries(['name','email','message','type','company'].map(name=>[name,get('contact-'+name)]));
    let resolveCopy,copyRegistered;
    const copyGate=new Promise(resolve=>resolveCopy=resolve),registrationDone=new Promise(resolve=>copyRegistered=resolve);
    const document={documentElement:{dataset:{}},body:{dataset:{page:'contact'}},
      getElementById:get,createElement:()=>node(),createTextNode:text=>({textContent:text}),
      querySelector:selector=>selector==='#contact-form'?form:selector==='#contact-feedback'?get('contact-feedback'):selector==='meta[name="nortivo-security-origin"]'&&local?{content:securityOrigin}:null,
      querySelectorAll:selector=>['a[href]','[data-brand-destination]'].includes(selector)?[anchor,unmarked]:[],
      addEventListener:(name,handler)=>listeners.set(name,[...(listeners.get(name)||[]),handler]),
      dispatchEvent:event=>{for(const handler of listeners.get(event.type)||[])handler(event);}};
    const context={document,location,URL,crypto,AbortController,setTimeout,clearTimeout,console,
      localStorage:{getItem:()=>null,setItem(){}},
      history:{replaceState:(_state,_title,value)=>location.href=new URL(value,location).href},
      CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}},
      matchMedia:()=>({matches:false,addEventListener(){}}),
      fetch:async url=>{assert.equal(url,'/assets/portal-copy.json');return {ok:true,json:()=>copyGate};}};
    context.window=context;
    const sandbox=vm.createContext(context);
    vm.runInContext(codes[0],sandbox,{filename:'site.js'});
    vm.runInContext(codes[1],sandbox,{filename:'contact.js'});
    const register=context.Nortivo.register;
    context.Nortivo.register=copy=>{register(copy);copyRegistered();};
    vm.runInContext(codes[2],sandbox,{filename:'brand/company.js'});
    assert.equal(anchor.href,`${securityOrigin}/${initialLocale}/#track`,'Initial brand initialization');
    assert.equal(unmarked.href,`${securityOrigin}/${initialLocale}/${local?'':'?legacy=1#original-fragment'}`,'Unmarked brand retains baseline origin-reset/fragment behaviour');
    resolveCopy(portal);await registrationDone;
    assert.equal(anchor.href,`${securityOrigin}/${initialLocale}/#track`,'Asynchronous copy registration');
    for(const locale of ['nb','en','nb']) {
      context.Nortivo.setLanguage(locale);
      assert.equal(anchor.href,`${securityOrigin}/${locale}/#track`,'Real language event dispatch');
      assert.equal(unmarked.href,`${securityOrigin}/${locale}/${local?'':'?legacy=1#original-fragment'}`,'Unmarked brand behaviour remains unchanged on language dispatch');
    }
  }
});

for(const route of ['contact','support']) {
  test(`${route} static EN/NB recovery renders one selected language with a working reload route`,async()=>{
    const source=await readFile(new URL(`../dist/${route}/index.html`,import.meta.url),'utf8');
    const copy=JSON.parse(await readFile(new URL('../dist/assets/portal-copy.json',import.meta.url),'utf8'));
    const site=JSON.parse(await readFile(new URL('../dist/assets/site-copy.json',import.meta.url),'utf8'));
    const key=route==='contact'?'ticketHelp':'support';
    for(const locale of ['en','nb']) {
      const html=renderLocale(source,{...site[locale],...copy[locale]},locale,route);
      const note=html.match(new RegExp(`<p[^>]*id="${route}-controller-note"[^>]*>[\\s\\S]*?<\\/p>`))?.[0];
      assert.ok(note);assert.ok(note.includes(copy[locale][key+'.controllerLoading']));
      assert.ok(note.includes(copy[locale][key+'.reloadForm']));
      assert.ok(!note.includes(copy[locale==='en'?'nb':'en'][key+'.controllerLoading']));
      assert.ok(note.includes(`href="/${locale}/${route}/"`));
      if(route==='contact') {
        const tag=html.match(/<a\b(?=[^>]*data-ticket-korvnt-return)[^>]*>/)?.[0];
        assert.ok(tag?.includes(`href="https://korvnt.no/${locale}/#track"`));
      }
    }
  });
  test(`${route} preserves a changed draft and enables a new command when an earlier success arrives`,async()=>{
    const f=await controllerFixture(route,{firstFailure:false,deferred:true});
    const pending=f.send();
    assert.equal(f.button.disabled,true);
    const edited='New synthetic draft typed while the original command is in flight.';
    f.form.elements.message.value=edited;
    f.form.listeners.get('input')?.({target:f.form.elements.message});
    f.release();await pending;
    assert.equal(f.form.elements.message.value,edited);
    assert.equal(f.button.disabled,false);
    if(route==='contact')assert.ok(f.get('contact-feedback').children.some(child=>child.textContent==='NT-2026-ABC234'));
    else {assert.equal(f.get('created-number').textContent,'NT-2026-ABC234');assert.equal(f.get('created-ticket').hidden,false);}
    await f.send();
    assert.equal(f.calls.length,2);
    assert.equal(f.calls[1].message,edited);
    assert.notEqual(f.calls[1].submissionId,f.calls[0].submissionId);
  });
  test(`${route} retries reuse the original logical command across language changes; edited/new enquiries get a fresh ID`,async()=>{
    const f=await controllerFixture(route);
    assert.equal(f.button.disabled,false);assert.equal(f.get(`${route}-controller-note`).hidden,true);
    await f.send();f.setLanguage('nb');await f.send();
    assert.deepEqual(f.calls[0],f.calls[1]);assert.match(f.calls[0].submissionId,/^[0-9a-f-]{36}$/);
    if(route==='contact')f.form.listeners.get('input')({target:f.form.elements.message});
    else {for(const [key,field] of Object.entries(f.form.elements))field.value=key==='email'?'fixture@example.invalid':key==='company'?'':'New synthetic message';}
    f.form.elements.message.value='A genuinely different synthetic enquiry.';
    await f.send();assert.notEqual(f.calls[2].submissionId,f.calls[1].submissionId);
  });
  test(`${route} unavailable site/controller dependencies leave Send disabled and recovery visible`,async()=>{
    const f=await controllerFixture(route,{siteAvailable:false});
    assert.equal(f.button.disabled,true);assert.equal(f.get(`${route}-controller-note`).hidden,false);
    assert.equal(f.form.listeners.has('submit'),false);
  });
  test(`${route} authoring HTML ships disabled native submit controls and a visible reload route`,async()=>{
    const html=await readFile(new URL(`../dist/${route}/index.html`,import.meta.url),'utf8');
    const forms=[...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)].map(match=>match[0]);
    assert.equal(forms.length,route==='contact'?1:2);
    for(const form of forms){const submits=[...form.matchAll(/<button\b[^>]*type="submit"[^>]*>/g)].map(match=>match[0]);assert.equal(submits.length,1);assert.ok(submits.every(tag=>/\bdisabled\b/.test(tag)));}
    assert.match(html,new RegExp(`id="${route}-controller-note"[^>]*>`));
    assert.match(html,route==='contact'?/reload this form/:/reload this page/);
  });
}
