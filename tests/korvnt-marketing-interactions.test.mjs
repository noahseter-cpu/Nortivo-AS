import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';

const presentation=await readFile(new URL('../services/security-core/preview/preview.js',import.meta.url),'utf8');
const enquiry=(await readFile(new URL('../services/security-core/preview/enquiry.js',import.meta.url),'utf8')).replace(/^import .*;\r?\n/gm,'');

class Node {
  constructor(tag='div',attrs={},doc){this.tagName=tag.toUpperCase();this.attrs={...attrs};this.doc=doc;this.children=[];this.listeners={};this.value='';this.textContent='';this.dataset={};this.parentElement=null;this.classList={toggle:(key,state)=>this.classes[state?'add':'delete'](key),add:key=>this.classes.add(key),remove:key=>this.classes.delete(key)};this.classes=new Set();}
  getAttribute(key){return this.attrs[key]??null;}
  hasAttribute(key){return Object.hasOwn(this.attrs,key);}
  setAttribute(key,value){this.attrs[key]=String(value);}
  removeAttribute(key){delete this.attrs[key];}
  append(...items){for(const item of items){item.parentElement=this;this.children.push(item);}}
  replaceChildren(...items){this.children=[];this.append(...items);}
  addEventListener(type,fn){(this.listeners[type]||=[]).push(fn);}
  async emit(type,event={}){for(const fn of this.listeners[type]||[])await fn({target:this,preventDefault(){},...event});}
  focus(){if(this.doc)this.doc.activeElement=this;this.focused=true;}
  scrollIntoView(){this.scrolled=true;}
  contains(node){return this===node||this.children.some(child=>child.contains(node));}
  querySelector(selector){if(selector==='a')return this.children.find(child=>child.tagName==='A');if(selector==='summary')return this.children.find(child=>child.tagName==='SUMMARY');if(selector==='h1,h2,h3')return this.children.find(child=>/^H[123]$/.test(child.tagName));return this.controls?.[selector]||null;}
  matches(selector){return /^(A|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(this.tagName)||this.attrs.tabindex!=null;}
  closest(selector) {
    if (this.tagName!=='A') return null;
    if (selector==='a') return this;
    if (selector==='a[href]'&&this.hasAttribute('href')) return this;
    if (selector==='a[href^="#"]'&&this.getAttribute('href')?.startsWith('#')) return this;
    return null;
  }
  get hash(){return this.getAttribute('href')?.includes('#')?'#'+this.getAttribute('href').split('#')[1]:'';}
}

function menuFixture(hash='#track',surface='korvnt'){
  const doc=new Node();doc.documentElement={lang:'en'};doc.body=new Node('body');doc.body.dataset={surface};
  const location={hash};const win=new Node();win.innerWidth=390;
  const menu=new Node('button',{'aria-expanded':'false','aria-controls':surface==='korvnt'?'ks-menu':'navigation'},doc);
  const nav=new Node('nav',{},doc);
  const track=new Node('details',{},doc),summary=new Node('summary',{},doc);track.append(summary);
  const link=new Node('a',{href:'#track'},doc),dataLink=new Node('a',{href:'/hedge-fund-data/'},doc);
  nav.append(link,dataLink);
  const dialog=new Node('dialog',{},doc),close=new Node('button',{'data-ks-menu-close':''},doc);
  const brand=new Node('a',{href:'/en/'},doc),endorsement=new Node('a',{href:'https://nortivo.no/en/'},doc);
  dialog.append(brand,close,nav,endorsement);
  dialog.open=false;
  dialog.querySelector=selector=>({'a':brand,'[data-ks-menu-close]':close,'#navigation':nav})[selector]||null;
  dialog.querySelectorAll=selector=>selector==='a[href],button'?[brand,close,link,dataLink,endorsement]:[];
  dialog.showModal=()=>{dialog.open=true;close.focus();};
  dialog.close=()=>{dialog.open=false;void dialog.emit('close');};

  const languages=[new Node('a',{href:'/nb/'},doc),new Node('a',{href:'/en/'},doc)];
  const framework=new Node('details',{},doc),privacy=new Node('h3',{},doc);framework.append(privacy);
  const nodes={navigation:nav,'ks-menu':surface==='korvnt'?dialog:null,track,privacy};
  doc.getElementById=id=>nodes[id]||null;
  doc.querySelector=selector=>({'.menu-toggle':menu,'#ks-menu':nodes['ks-menu']})[selector]||null;
  doc.querySelectorAll=selector=>selector==='.ks-languages a'?languages:[];
  vm.runInNewContext(presentation,{document:doc,window:win,location,Set});
  return {
    doc,win,menu,nav,link,dataLink,dialog,close,brand,endorsement,track,summary,languages,framework,privacy,location,
    async cancelDialog(){
      let canceled=false;
      await dialog.emit('cancel',{preventDefault(){canceled=true;}});
      if(!canceled&&dialog.open)dialog.close();
    },
    async clickMenuLink(target){
      await nav.emit('click',{target});
      await dialog.emit('click',{target});
      assert.equal(dialog.open,false,'Close the menu before the document handles the destination');
      await doc.emit('click',{target});
    },
  };
}

test('KORVNT dialog supports keyboard entry, stays open on resize, and restores focus on Escape',async()=>{
  const f=menuFixture();
  f.menu.focus();await f.menu.emit('click',{detail:0});
  assert.equal(f.menu.getAttribute('aria-expanded'),'true');assert.equal(f.dialog.open,true);assert.equal(f.doc.activeElement,f.link);
  f.win.innerWidth=1440;await f.win.emit('resize');
  assert.equal(f.menu.getAttribute('aria-expanded'),'true');assert.equal(f.dialog.open,true);assert.equal(f.doc.activeElement,f.link);
  f.endorsement.focus();await f.dialog.emit('keydown',{key:'Tab'});
  assert.equal(f.doc.activeElement,f.brand);
  await f.dialog.emit('keydown',{key:'Tab',shiftKey:true});
  assert.equal(f.doc.activeElement,f.endorsement);
  await f.cancelDialog();
  assert.equal(f.menu.getAttribute('aria-expanded'),'false');assert.equal(f.dialog.open,false);assert.equal(f.doc.activeElement,f.menu);
  await f.menu.emit('keydown',{key:'ArrowDown'});
  assert.equal(f.dialog.open,true);assert.equal(f.doc.activeElement,f.link);
  await f.close.emit('click');
  assert.equal(f.menu.getAttribute('aria-expanded'),'false');assert.equal(f.dialog.open,false);assert.equal(f.doc.activeElement,f.menu);
});

test('ordinary KORVNT links close the menu before navigation',async()=>{
  const f=menuFixture();
  await f.menu.emit('click',{detail:1});
  assert.equal(f.dialog.open,true);
  await f.clickMenuLink(f.dataLink);
  assert.equal(f.menu.getAttribute('aria-expanded'),'false');
});

test('marketing destinations reveal task disclosures and language links retain only known public context',async()=>{
  const f=menuFixture();assert.equal(f.languages[0].getAttribute('href'),'/nb/#track');
  await f.menu.emit('click',{detail:1});await f.clickMenuLink(f.link);
  assert.equal(f.track.open,true);assert.equal(f.doc.activeElement,f.summary);assert.equal(f.menu.getAttribute('aria-expanded'),'false');
  f.location.hash='#privacy';await f.win.emit('hashchange');
  assert.equal(f.framework.open,true);assert.equal(f.doc.activeElement,f.privacy);assert.equal(f.languages[1].getAttribute('href'),'/en/#privacy');
  f.location.hash='#private-token=do-not-copy';await f.win.emit('hashchange');
  assert.equal(f.languages[0].getAttribute('href'),'/nb/');assert.equal(f.languages[1].getAttribute('href'),'/en/');
});

test('parent security navigation retains its existing disclosure behaviour without KORVNT-only enhancements',async()=>{
  const f=menuFixture('#track','parent');f.menu.focus();await f.menu.emit('click',{detail:0});
  assert.equal(f.menu.getAttribute('aria-expanded'),'true');assert.equal(f.doc.activeElement,f.menu);assert.equal(f.nav.inert,undefined);
  assert.equal(f.languages[0].getAttribute('href'),'/nb/');
  f.win.innerWidth=1440;await f.win.emit('resize');assert.equal(f.menu.getAttribute('aria-expanded'),'true');
  await f.doc.emit('keydown',{key:'Escape'});assert.equal(f.menu.getAttribute('aria-expanded'),'false');assert.equal(f.doc.activeElement,f.menu);
  await f.menu.emit('keydown',{key:'ArrowDown'});assert.equal(f.menu.getAttribute('aria-expanded'),'false');
});

function intakeFixture({request=async()=>({ref:'KR-0123456789ABCDEF',state:'received'}),stored={}}={}){
  const doc=new Node();doc.documentElement={dataset:{workflowBusiness:'korvnt'}};
  const ids=['ks-intake','ks-track','ks-feedback','ks-receipt','ks-tracked','ks-end-session','enquiry','track','support','chat'];
  const nodes=Object.fromEntries(ids.map(id=>[id,new Node('div',{},doc)]));
  const intake=nodes['ks-intake'],tracker=nodes['ks-track'];
  intake.elements=Object.fromEntries(['kind','email','summary'].map(key=>[key,new Node(key==='kind'?'select':key==='summary'?'textarea':'input',{},doc)]));
  tracker.elements={ref:new Node('input',{},doc),proof:new Node('input',{},doc)};
  intake.controls={fieldset:new Node('fieldset',{},doc),'[type=submit]':new Node('button',{},doc)};
  tracker.controls={fieldset:new Node('fieldset',{},doc),button:new Node('button',{},doc)};
  intake.valid=true;intake.reportValidity=()=>intake.valid;
  intake.reset=()=>Object.values(intake.elements).forEach(field=>{field.value='';});
  tracker.requestSubmit=()=>tracker.emit('submit');
  doc.querySelector=selector=>selector==='[data-korvnt-chat]'?nodes.chat:nodes[selector.slice(1)];doc.getElementById=id=>nodes[id];doc.dispatchEvent=()=>{};
  const saves=[],calls=[];
  const ctx={document:doc,location:{replace(){}},crypto:{randomUUID},saved:{get:()=>stored,set:(_key,value)=>saves.push(JSON.parse(JSON.stringify(value)))},
    connect:async()=>({scope:'local-review'}),l:en=>en,mountChat(){},when:()=>'',stateLabel:value=>value,errorText:()=> 'Could not confirm the request.',
    el:(tag,text)=>Object.assign(new Node(tag,{},doc),{textContent:text}),button:(text,click)=>Object.assign(new Node('button',{},doc),{textContent:text,click}),
    api:async(action,data)=>{calls.push(JSON.parse(JSON.stringify(data)));return request(action,data);}};
  vm.runInNewContext(enquiry,ctx);
  function fill(){intake.elements.kind.value='website-security';intake.elements.email.value='fixture@example.test';intake.elements.summary.value='Review our application access controls.';}
  return {doc,nodes,intake,tracker,saves,calls,fill,async select(kind){await doc.emit('click',{target:{closest:()=>({dataset:{serviceKind:kind}})}});}};
}

test('selecting a service opens the enquiry and preserves the rest of the draft',async()=>{
  const f=intakeFixture();f.fill();await f.select('account-security');
  assert.equal(f.nodes.enquiry.open,true);assert.equal(f.intake.elements.kind.value,'account-security');
  assert.equal(f.intake.elements.email.value,'fixture@example.test');assert.match(f.intake.elements.summary.value,/access controls/);
  assert.equal(f.doc.activeElement,f.intake.elements.kind);assert.equal(f.saves.at(-1).fields.kind,'account-security');assert.equal(f.calls.length,0);
});

test('invalid enquiry fields do not create a request and whitespace description identifies the field',async()=>{
  const f=intakeFixture();f.fill();f.intake.valid=false;await f.intake.emit('submit');assert.equal(f.calls.length,0);
  f.intake.valid=true;f.intake.elements.summary.value='        ';await f.intake.emit('submit');
  assert.equal(f.calls.length,0);assert.equal(f.intake.elements.summary.getAttribute('aria-invalid'),'true');assert.equal(f.doc.activeElement,f.intake.elements.summary);
  await f.intake.emit('input',{target:f.intake.elements.summary});assert.equal(f.intake.elements.summary.getAttribute('aria-invalid'),null);
});

test('unconfirmed submission retains the exact request and draft for retry, then shows only the server acknowledgement',async()=>{
  let attempt=0;
  const f=intakeFixture({request:async()=>{if(++attempt===1)throw Object.assign(Error('network'),{status:503});return {ref:'KR-0123456789ABCDEF',state:'received'};}});f.fill();
  await f.intake.emit('submit');
  assert.equal(f.intake.hidden,false);assert.equal(f.nodes['ks-receipt'].children.length,0);assert.equal(f.intake.elements.kind.disabled,true);
  const first=f.calls[0];await f.select('asset-recovery');assert.equal(f.intake.elements.kind.value,'website-security');
  assert.match(f.nodes['ks-feedback'].textContent,/Retry your saved enquiry/);
  await f.intake.emit('submit');assert.equal(f.calls[1].requestId,first.requestId);assert.deepEqual(f.calls[1].brief,first.brief);
  assert.equal(f.intake.hidden,true);assert.equal(f.nodes['ks-receipt'].children[0].textContent,'Enquiry received');assert.equal(f.doc.activeElement,f.nodes['ks-receipt'].children[0]);
});

test('pending acknowledgement never displays success early or accepts a malformed successful response',async()=>{
  let resolve,started;
  const requestStarted=new Promise(accept=>{started=accept;});
  const f=intakeFixture({request:()=>new Promise(accept=>{resolve=accept;started();})});f.fill();
  const pending=f.intake.emit('submit');await requestStarted;
  assert.equal(f.nodes['ks-receipt'].children.length,0);assert.equal(f.intake.controls['[type=submit]'].disabled,true);assert.equal(f.intake.controls['[type=submit]'].getAttribute('aria-busy'),'true');
  resolve({ok:true});await pending;
  assert.equal(f.nodes['ks-receipt'].children.length,0);assert.equal(f.intake.hidden,false);assert.equal(f.saves.at(-1).pending.requestId,f.calls[0].requestId);
});

test('definitive validation rejection unlocks inputs without discarding the entered details',async()=>{
  const f=intakeFixture({request:async()=>{throw Object.assign(Error('invalid'),{status:400});}});f.fill();await f.intake.emit('submit');
  assert.equal(f.saves.at(-1).pending,null);assert.equal(f.intake.elements.kind.disabled,false);
  assert.equal(f.intake.elements.email.value,'fixture@example.test');assert.match(f.intake.elements.summary.value,/access controls/);assert.equal(f.intake.hidden,false);
});
