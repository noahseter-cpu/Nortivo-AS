import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {escapeHtml,readIntent,intentPath,internalPath,registrationAvailable,safeAuthDraft} from '../dist/assets/product-core.js';
import {getPlanCatalog} from '../netlify/product/plans.mjs';

const current=await readFile(new URL('../dist/assets/product-client.js',import.meta.url),'utf8');
const baseline=execFileSync('git',['show','d71fca5:dist/assets/product-client.js'],{
  cwd:fileURLToPath(new URL('../',import.meta.url)),encoding:'utf8',maxBuffer:2*1024*1024,
}).replace(/\r\n/g,'\n');
function definition(source,name){
  const lines=source.split(/\r?\n/);
  const declaration=new RegExp(`^(?:(?:async )?function ${name}\\(|const ${name}\\s*=)`);
  const start=lines.findIndex(line=>declaration.test(line));
  assert.ok(start>=0,`Missing actual source definition: ${name}`);
  if(!lines[start].endsWith('{'))return lines[start];
  const end=lines.findIndex((line,index)=>index>start&&line==='}');
  assert.ok(end>start,`Unclosed actual source definition: ${name}`);
  return lines.slice(start,end+1).join('\n');
}
const definitions=['L','path','companyPath','productHref','persistIntent','retainAuthDraft','el','button','field','password',
  'errorSlot','formActions','panel','paid','user','ready','canRegister','planName','total','securityInput','syncPageLocale',
  'shell','footer','isTerminal','selectedIntentNotice','authScreen','productSwitcher','accountWorkspace','accountPage','changeLanguage'];
function renderFixture({source=current,locale='en',tier='pro',interval='year',terminal=false,authenticated=false,signupEnabled=true,explicit=true}={}){
  const destination=`/${locale}/${tier==='pro'?'terminal':'portfolio'}/?fixture=public-account#context`;
  const query=new URLSearchParams({...(explicit?{tier,interval}:{}),returnPath:destination,auth:'signup'});
  const location=new URL(`https://invest.example.test/${locale}/${terminal?'terminal':'portfolio'}/?${query}`);
  const chosen=readIntent(location.search,locale,{tier,interval,returnPath:destination});
  const bindings=[],posts=[],stored=new Map(),removedClasses=[],dialogClasses=new Set();let terminalRendered=false;
  const root={innerHTML:'',querySelector:selector=>selector==='.pt-terminal-shell'&&terminalRendered?{}:null,
    classList:{remove:(...names)=>removedClasses.push(...names)}};
  const dialog={innerHTML:'',title:'',open:false,classList:{add:name=>dialogClasses.add(name)},querySelector:()=>({focus(){}})};
  const user=authenticated?{kind:'user',email:'fixture@example.test',emailVerified:true}:null;
  const catalog={...getPlanCatalog(),ready:false,capabilities:{signupEnabled,emailVerification:true},availability:{pro:{ready:false},portfolio:{ready:false}}};
  const env={locale,location,intent:structuredClone(chosen),intentTouched:false,authDraft:{name:'Synthetic fixture',email:'fixture@example.test'},
    root,dialog,catalog,snapshot:user?{user,entitlements:{tier:'none'},capabilities:{mfaEnabled:false},billing:{}}:null,
    session:null,surface:'workspace',authMode:'login',sessionExpired:false,callback:null,accountTab:'account',selectedPortfolioId:null,
    terminalAuthOpen:false,terminalIntentPrepared:false,URL,URLSearchParams,FormData,esc:escapeHtml,readIntent,intentPath,internalPath,registrationAvailable,safeAuthDraft,
    document:{documentElement:{lang:locale},querySelector:()=>null},history:{replaceState(){}},
    sessionStorage:{getItem:key=>stored.get(key)||null,setItem:(key,value)=>stored.set(key,value)},
    siteOrigin:kind=>kind==='invest'?'https://invest.example.test':'https://nortivo.example.test',
    terminalIcon:()=>'<svg data-fixture-icon="chevron"></svg>',explainDisabledActions(){},destroyChart(){},loadSessions:async()=>{},
    bindForm:(selector,handler)=>bindings.push({selector,handler}),notify(){},
    renderTerminal:()=>{terminalRendered=true;root.innerHTML='<div class="pt-terminal-shell">Synthetic protected terminal</div>';},
    showDialog:(title,html)=>{dialog.title=title;dialog.innerHTML=html;dialog.open=true;},
    post:async(action,payload)=>{posts.push({action,payload:structuredClone(payload)});return {};},
    refreshSnapshot:async()=>{env.snapshot={onboarding:{returnPath:chosen.returnPath},entitlements:{tier:'none'}};},
    continueIntent:async()=>{},verificationScreen(){},closeDialog(){},clearPrivateWorkspace(){}};
  const helpers=definitions.map(name=>definition(source,name));
  for(const helper of ['marketFamilyLinks','productHeader','productArrow'])if(source.includes('function '+helper+'('))helpers.push(definition(source,helper));
  if(source.includes('function publicAuthLayout('))helpers.push(definition(source,'publicAuthLayout'));
  if(source.includes('function publicAccountEntry('))helpers.push(definition(source,'publicAccountEntry'));
  if(source.includes('function fromRankedLeague('))helpers.push(definition(source,'fromRankedLeague'));
  vm.runInNewContext(helpers.join('\n')+'\nglobalThis.fixtureApi={authScreen,accountPage,productSwitcher,selectedIntentNotice,changeLanguage,password};',env);
  return {env,root,dialog,bindings,posts,chosen,removedClasses,dialogClasses,api:env.fixtureApi};
}
const switcherTitle=html=>html.match(/<summary>(.*?) <svg/s)?.[1];

test('league account entry explains the free ranked account in both locales',()=>{
  for(const locale of ['en','nb']){
    const fixture=renderFixture({locale,explicit:false});
    fixture.env.location.searchParams.set('from','leagues');
    fixture.api.authScreen('signup');
    assert.match(fixture.root.innerHTML,locale==='nb'?/gratis konto for å delta i handelsligaene/:/free account to join the trading leagues/);
    assert.doesNotMatch(fixture.root.innerHTML,/p-intent p-meta|USD/);
  }
});

test('public signup carries the selected product and billing interval next to its heading in both locales',async()=>{
  for(const locale of ['en','nb'])for(const [tier,interval,amount] of [['pro','year',720],['portfolio','month',20]]){
    const h=renderFixture({locale,tier,interval});const before=structuredClone(h.env.intent);h.api.authScreen('signup');
    assert.match(h.root.innerHTML,/class="p-auth p-panel p-public-account"/);
    assert.equal(switcherTitle(h.root.innerHTML),locale==='nb'?'Nortivo-konto':'Nortivo account');
    const notice=h.root.innerHTML.indexOf('<div class="p-intent p-meta">');
    assert.ok(notice>h.root.innerHTML.indexOf('</h1>')&&notice<h.root.innerHTML.indexOf('<form id="product-auth-form"'));
    assert.equal((h.root.innerHTML.match(/class="p-intent p-meta"/g)||[]).length,1);
    assert.match(h.root.innerHTML,new RegExp(tier==='pro'?'Nortivo Terminal Pro':'Nortivo Portfolio'));
    assert.match(h.root.innerHTML,new RegExp(`USD ${amount} ${interval==='year'?(locale==='nb'?'belastes årlig':'billed annually'):(locale==='nb'?'per måned':'per month')}`));
    assert.match(h.root.innerHTML,locale==='nb'?/Gratis konto eller valg av abonnement gir ikke betalt tilgang/:/Creating a free account or selecting a plan does not provide paid access/);
    assert.deepEqual(h.env.intent,before);
    const handler=h.bindings.find(binding=>binding.selector==='#product-auth-form').handler;
    await handler({email:'fixture@example.test',name:'Synthetic fixture',password:'synthetic-test-password'});
    assert.equal(h.posts.length,1);assert.equal(h.posts[0].action,'signup');
    for(const key of ['tier','interval','locale','returnPath'])assert.equal(h.posts[0].payload[key],before[key]);
    assert.deepEqual(h.env.intent,before);
  }
});

test('terminal guest authentication keeps the workspace, selected plan and submitted fields across dialog and callback views',()=>{
  for(const locale of ['en','nb'])for(const mode of ['login','signup','forgot','reset','verify']){
    const a=renderFixture({locale,terminal:true}),b=renderFixture({source:baseline,locale,terminal:true});
    a.api.authScreen(mode);b.api.authScreen(mode);
    const popup=['login','signup','forgot'].includes(mode);
    assert.equal(a.dialog.open,popup);
    if(popup){
      assert.equal(a.root.innerHTML,b.root.innerHTML);
      assert.equal(a.dialog.title,b.dialog.title);
      assert.deepEqual([...a.dialogClasses],[...b.dialogClasses]);
      assert.match(a.dialog.innerHTML,/pt-auth-content p-auth-console/);
    }else{
      assert.match(a.root.innerHTML,/class="p-auth p-panel p-public-account"/);
    }
    const content=popup?a.dialog.innerHTML:a.root.innerHTML;
    const old=popup?b.dialog.innerHTML:b.root.innerHTML;
    const submittedFields=html=>[...html.matchAll(/<input[^>]+name="([^"]+)"/g)].map(match=>match[1]).sort();
    assert.deepEqual(submittedFields(content),submittedFields(old));
    assert.ok(content.indexOf('class="p-intent p-meta"')>content.indexOf('</form>'));
    assert.match(content,/Nortivo Terminal Pro/);
    assert.match(content,/USD 720/);
    assert.equal(a.bindings.filter(binding=>binding.selector==='#product-auth-form').length,1);
    if(mode==='signup'){
      assert.doesNotMatch(content,/data-product="forgot"/);
      assert.match(content,/p-auth-plan-help/);
    }
    if(mode==='login')assert.match(content,/class="p-auth-mfa"/);
  }
  const guest=renderFixture({terminal:true,explicit:false,tier:'portfolio',interval:'month'});
  guest.api.authScreen('signup');
  assert.doesNotMatch(guest.dialog.innerHTML,/p-intent p-meta/);
});

test('signed-in security gives the current view a heading and preserves published account controls and auth fallback',async()=>{
  for(const locale of ['en','nb'])for(const terminal of [false,true]){
    const a=renderFixture({locale,terminal,authenticated:true}),b=renderFixture({source:baseline,locale,terminal,authenticated:true});
    await a.api.accountPage('account');await b.api.accountPage('account');
    assert.match(a.root.innerHTML,new RegExp('<h1>'+(locale==='en'?'Account security':'Kontosikkerhet')+'</h1>'));
    assert.match(a.root.innerHTML,/data-product="account" aria-pressed="true"/);
    const actions=html=>Array.from(html.matchAll(/data-product="([^"]+)"/g),match=>match[1]).sort();
    assert.deepEqual(actions(a.root.innerHTML),actions(b.root.innerHTML));
    assert.equal(a.root.innerHTML.split('<div class="p-account-grid">')[1],b.root.innerHTML.split('<div class="p-account-grid">')[1]);
    assert.deepEqual(a.removedClasses,b.removedClasses);
    assert.doesNotMatch(a.root.innerHTML,/p-public-account|Nortivo account|Nortivo-konto/);
    a.api.authScreen('login');b.api.authScreen('login');
    assert.equal(a.root.innerHTML.split('</header>').at(-1),b.root.innerHTML.split('</header>').at(-1));
    assert.equal(a.dialog.innerHTML,b.dialog.innerHTML);
    if(!terminal){
      assert.match(a.root.innerHTML, /class="p-brand brand" href="https:\/\/nortivo\.example\.test\/"/);
      assert.match(a.root.innerHTML, /href="https:\/\/nortivo\.example\.test\/research-map\/"/);
    }
  }
});

test('the auth submission handler, password handling, verification and busy/duplicate-submit guards are byte-identical to baseline',()=>{
  const authHandler=source=>{
    const auth=definition(source,'authScreen');
    return auth.slice(auth.indexOf("bindForm('#product-auth-form'"),auth.lastIndexOf('}')).trimEnd();
  };
  assert.equal(authHandler(current),authHandler(baseline));
  for(const name of ['bindForm','securityInput','canRegister','ready','selectedIntentNotice','retainAuthDraft']){
    assert.equal(definition(current,name),definition(baseline,name),name);
  }
  const actual=renderFixture(),published=renderFixture({source:baseline});
  for(const autocomplete of ['current-password','new-password']){
    assert.equal(actual.api.password('Fixture password','password',autocomplete),published.api.password('Fixture password','password',autocomplete));
  }
});

test('closed registration still rejects signup before an outbound command; login intent behavior remains unchanged',async()=>{
  for(const source of [current,baseline]){
    const h=renderFixture({source,signupEnabled:false});h.api.authScreen('signup');
    const signup=h.bindings.find(binding=>binding.selector==='#product-auth-form').handler;
    await assert.rejects(()=>signup({email:'fixture@example.test',password:'synthetic-test-password'}),error=>error.code==='EMAIL_NOT_CONFIGURED');
    assert.equal(h.posts.length,0);
  }
  for(const explicit of [false,true]){
    const a=renderFixture({explicit}),b=renderFixture({source:baseline,explicit});
    for(const h of [a,b]){
      h.api.authScreen('login');const handler=h.bindings.find(binding=>binding.selector==='#product-auth-form').handler;
      await handler({email:'fixture@example.test',password:'synthetic-test-password',code:'synthetic-unused-recovery'});
    }
    assert.deepEqual(a.posts,b.posts);assert.equal(a.posts[0].action,'login');
    assert.equal(a.posts[0].payload.code,undefined);assert.equal(a.posts[0].payload.recoveryCode,'synthetic-unused-recovery');
    assert.equal(Object.hasOwn(a.posts[0].payload,'tier'),explicit);
  }
});

function interactiveAuthFixture(options){
  const h=renderFixture(options);let html='',forms=new Map();
  const attribute=(text,name)=>text.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1]||'';
  const decode=value=>value.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>');
  Object.defineProperty(h.root,'innerHTML',{get:()=>html,set:next=>{
    html=next;forms=new Map([...next.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/g)].map(([,attrs,content])=>{
      const id=attribute(attrs,'id');const elements=[...content.matchAll(/<input\b([^>]*)>/g)].map(([,input])=>({
        name:attribute(input,'name'),type:attribute(input,'type')||'text',value:decode(attribute(input,'value')),checked:false,
      }));
      return [id,{id,elements,dispatchEvent(){}}];
    }));
  }});
  h.root.querySelectorAll=selector=>selector==='form[id]'?[...forms.values()]:[];
  h.root.querySelector=selector=>selector==='[data-product="language"]'?{focus(){}}:forms.get(selector.slice(1));
  h.env.FormData=class{constructor(form){this.pairs=form.elements.filter(control=>control.name).map(control=>[control.name,control.value]);}[Symbol.iterator](){return this.pairs[Symbol.iterator]();}};
  h.env.history.replaceState=(_state,_title,url)=>{h.env.location.href=new URL(url,h.env.location).href;};
  return {...h,field:name=>forms.get('product-auth-form')?.elements.find(control=>control.name===name)};
}

test('the actual language action retains signup name, email, plan and return context in both directions without navigating',async()=>{
  for(const source of [current,baseline])for(const locale of ['en','nb']){
    const h=interactiveAuthFixture({source,locale});h.api.authScreen('signup');
    h.field('name').value='Language continuity fixture';h.field('email').value='language-fixture@example.test';
    const before=structuredClone(h.env.intent),next=locale==='en'?'nb':'en';
    await h.api.changeLanguage();
    assert.equal(h.field('name').value,'Language continuity fixture');assert.equal(h.field('email').value,'language-fixture@example.test');
    assert.equal(h.env.authMode,'signup');assert.equal(h.env.locale,next);
    assert.equal(h.env.intent.tier,before.tier);assert.equal(h.env.intent.interval,before.interval);
    assert.equal(h.env.intent.returnPath,before.returnPath.replace(`/${locale}/`,`/${next}/`));
    assert.equal(h.env.location.pathname,`/${next}/portfolio/`);
    await h.api.changeLanguage();
    assert.equal(h.field('name').value,'Language continuity fixture');assert.equal(h.field('email').value,'language-fixture@example.test');
    assert.equal(h.env.intent.returnPath,before.returnPath);assert.equal(h.posts.length,0);
  }
  assert.equal(definition(current,'changeLanguage'),definition(baseline,'changeLanguage'));
});
