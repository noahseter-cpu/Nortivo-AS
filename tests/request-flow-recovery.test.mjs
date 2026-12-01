import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {webcrypto} from 'node:crypto';

const source=(await readFile(new URL('../dist/assets/workflow-intake.js',import.meta.url),'utf8'))
  .replace(/^import [^\n]+\n/,'').replace(/^export /gm,'');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};

class Element extends EventTarget {
  constructor(tag,text='',css='',doc){
    super();this.tag=tag;this.textContent=text;this.className=css;this.children=[];this.attrs={};this.dataset={};this.value='';this.doc=doc;
    this.classList={add:name=>{this.className+=' '+name;}};
  }
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){if(this.contains(this.doc.activeElement))this.doc.activeElement=this.doc.body;this.children=nodes;}
  setAttribute(name,value){this.attrs[name]=String(value);}
  contains(node){return Boolean(node&&this.find(candidate=>candidate===node));}
  find(match){if(match(this))return this;for(const child of this.children){const hit=child.find(match);if(hit)return hit;}}
  closest(selector){return selector==='.iv-spec'?this:null;}
  querySelector(selector){
    if(selector==='input[name=kind]:checked')return this.find(node=>node.name==='kind'&&node.checked);
    if(selector.startsWith('.'))return this.find(node=>node.className.split(' ').includes(selector.slice(1)));
    return this.find(node=>node.tag===selector);
  }
  getBoundingClientRect(){return {top:520-this.doc.scrollY,bottom:560-this.doc.scrollY};}
  focus(options){this.doc.activeElement=this;this.focusOptions=options;}
  click(){this.dispatchEvent(new Event('click',{cancelable:true}));}
  reportValidity(){return this.valid!==false;}
  checkValidity(){return this.valid!==false;}
}

function fixture({lang='en',stored={},tab=new Map(),header=66,connectFirst,api=async()=>({ref:'NT-0000000000000000',state:'received',createdAt:0,threadId:'fixture'})}={}){
  const doc=new EventTarget();doc.scrollY=0;doc.header=header;doc.scrolls=[];doc.documentElement={lang};
  const create=(tag,text,css)=>new Element(tag,text,css,doc);
  doc.body=create('body');doc.activeElement=doc.body;
  doc.querySelector=selector=>selector==='.iv-header'?{getBoundingClientRect:()=>({bottom:header})}:null;
  doc.querySelectorAll=()=>[];
  const home=create('main'),summary=create('aside');
  let connects=0,nextConnect=connectFirst,identityListener;const timers=new Map();
  if(!tab.has('guest.intake'))tab.set('guest.intake',structuredClone(stored));
  const env={document:doc,location:new URL('https://invest.example/'+lang+'/request/'),history:{replaceState(){}},URL,Event,CustomEvent,
    crypto:webcrypto,l:(en,nb)=>lang==='nb'?nb:en,el:create,session:null,
    formField:(text,control)=>{const node=create('label',text,'nwf-field');node.append(control);return node;},
    button:(text,handler,css)=>{const node=create('button',text,css);node.addEventListener('click',handler);return node;},
    saved:{get:key=>structuredClone(tab.get(key)),set:(key,value)=>{tab.set(key,structuredClone(value));return true;}},
    onIdentityChange:handler=>{identityListener=handler;},
    connect:async()=>{connects++;const held=nextConnect;nextConnect=null;if(held)await held.promise;
      if(!env.session){env.session={scope:'guest'};identityListener();}return env.session;},
    scrollBy:options=>{doc.scrollY+=options.top;doc.scrolls.push(options);},
    setTimeout:(handler,ms)=>{const id=Symbol();timers.set(id,{handler,ms});return id;},clearTimeout:id=>timers.delete(id),
    api,errorText:()=> 'Fixture request could not be confirmed.',stateLabel:value=>value,when:()=> 'fixture date'};
  vm.runInNewContext(source,env);env.mountIntake(home,summary);
  const byText=text=>home.find(node=>node.textContent===text||node.attrs['aria-label']===text);
  const field=name=>home.find(node=>node.name===name);
  return {home,summary,doc,tab,env,byText,field,timers,connects:()=>connects,
    type:(name,value)=>{const node=field(name);node.value=value;node.dispatchEvent(new Event('input'));},
    submit:()=>home.querySelector('.nwf-stage').onsubmit({preventDefault(){}}),
    deferConnect:held=>{nextConnect=held;}};
}

test('tracking and Back recover meaningful focus below the header without changing the current draft',async()=>{
  for(const header of [66,64]){
    const h=fixture({header,stored:{data:{kind:'bot',goal:'Keep this project goal',market:'Synthetic exchange'},step:1,furthest:2}});await settle();
    const before=structuredClone(h.tab.get('guest.intake'));
    h.doc.scrollY=1100;h.byText('Track a development request').click();
    assert.equal(h.doc.activeElement.textContent,'Track a development request');
    assert.equal(h.doc.activeElement.tag,'h3');assert.equal(h.doc.activeElement.tabIndex,-1);
    assert.equal(h.doc.activeElement.getBoundingClientRect().top,header+16);
    assert.equal(h.doc.activeElement.focusOptions.preventScroll,true);
    h.byText('Back to project request').click();
    assert.equal(h.doc.activeElement.textContent,'Requirements');
    assert.equal(h.doc.activeElement.getBoundingClientRect().top,header+16);
    assert.equal(h.field('market').value,'Synthetic exchange');
    assert.deepEqual(h.tab.get('guest.intake'),before);
  }
});

test('tracking status updates do not move focus or scroll after the user opened tracking',async()=>{
  const held=deferred();const h=fixture({api:()=>held.promise});await settle();
  h.byText('Track a development request').click();
  const input=h.field('reference');input.value='NT-0000000000000000';input.focus();
  const scrolls=h.doc.scrolls.length;
  const request=h.home.querySelector('form').onsubmit({preventDefault(){}});
  held.resolve({state:'received',updatedAt:0,followups:[]});await request;
  assert.equal(h.doc.activeElement,input);assert.equal(h.doc.scrolls.length,scrolls);
});

test('generated undecided answers localize both ways; matching user text and untagged old drafts remain exact',async()=>{
  const h=fixture({stored:{data:{kind:'bot',goal:'Synthetic project goal',existing:'User entered answer'}}});await settle();
  h.byText('Mark undecided · Existing idea, strategy or system').click();
  assert.equal(h.tab.get('guest.intake').drafts.bot.generated.existing,'undecided');
  const nb=fixture({lang:'nb',tab:h.tab});await settle();assert.equal(nb.field('existing').value,'Uavklart');
  nb.submit();
  nb.byText('Marker som uavklart · Datakilder eller integrasjoner').click();
  const en=fixture({tab:h.tab});await settle();assert.equal(en.field('integration').value,'Undecided');
  en.type('integration','Uavklart');assert.equal(en.tab.get('guest.intake').drafts.bot.generated.integration,undefined);
  const returned=fixture({lang:'nb',tab:h.tab});await settle();assert.equal(returned.field('integration').value,'Uavklart');
  const old=fixture({lang:'nb',stored:{data:{kind:'bot',goal:'Old draft remains intact',existing:'Undecided'},step:3,furthest:3}});await settle();
  assert.ok(old.home.find(node=>node.tag==='dd'&&node.textContent==='Undecided'));
});

test('receipt and same-command retry preserve the string payload contract and recover focus after confirmation',async()=>{
  const calls=[];
  const h=fixture({stored:{data:{kind:'bot',goal:'Synthetic project goal',existing:'Undecided'},generated:{existing:'undecided'},step:3,furthest:3},
    api:async(_action,command)=>{calls.push(structuredClone(command));if(calls.length===1)throw Error('lost response');return {ref:'NT-0000000000000000',state:'received',createdAt:0,threadId:'fixture'};}});
  await settle();h.submit();await settle();assert.equal(h.doc.activeElement.textContent,'Confirm project submission');
  h.byText('Retry same submission').click();await settle();
  assert.deepEqual(calls[1],calls[0]);assert.equal(calls[0].brief.existing,'Undecided');
  assert.equal(Object.hasOwn(calls[0],'generated'),false);assert.equal(Object.hasOwn(calls[0].brief,'generated'),false);
  assert.ok(Object.values(calls[0].brief).every(value=>typeof value==='string'));
  assert.equal(h.doc.activeElement.textContent,'Project request received');
  h.byText('Track this request').click();h.byText('Back to project request').click();
  assert.equal(h.doc.activeElement.textContent,'Project request received');
});

test('initialization separates opening, delayed, failed and ready, with one connection attempt per recovery',async()=>{
  const held=deferred(),h=fixture({connectFirst:held});
  assert.equal(h.connects(),1);assert.equal(h.home.querySelector('.nwf-intake').dataset.initialization,'opening');
  assert.equal(h.byText('Retry'),undefined);assert.equal(h.doc.activeElement,h.doc.body);
  [...h.timers.values()][0].handler();
  assert.equal(h.home.querySelector('.nwf-intake').dataset.initialization,'delayed');assert.equal(h.byText('Retry'),undefined);
  held.reject(Error('fixture unavailable'));await settle();
  assert.equal(h.home.querySelector('.nwf-intake').dataset.initialization,'failed');assert.ok(h.byText('Retry'));
  const retry=deferred();h.deferConnect(retry);const button=h.byText('Retry');button.click();button.click();
  assert.equal(h.connects(),2);assert.equal(h.byText('Retry'),undefined);
  retry.resolve();await settle();assert.equal(h.home.querySelector('.nwf-intake').dataset.initialization,'ready');
  assert.ok(h.field('goal'));assert.equal(h.timers.size,0);
  assert.equal(h.doc.activeElement.textContent,'Goal');
});
