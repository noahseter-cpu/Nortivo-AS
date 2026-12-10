import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const source=await readFile(new URL('../dist/assets/invest/interior-motion.js',import.meta.url),'utf8');
function setup({reduce=false,hash=''}={}) {
 const calls=[],listeners={},preference={matches:reduce,addEventListener:(_,fn)=>listeners.preference=fn};
 let current=null,mutation;
 const app={querySelector:()=>current};
 const document={hidden:false,activeElement:{},querySelector:()=>null,querySelectorAll:()=>[],getElementById:()=>app,addEventListener:(name,fn)=>listeners[name]=fn};
 vm.runInNewContext(source,{matchMedia:()=>preference,document,location:{hash},MutationObserver:class{constructor(fn){mutation=fn;}observe(_,options){assert.deepEqual(JSON.parse(JSON.stringify(options)),{childList:true});}}});
 return {calls,document,preference,listeners,show(title){current={querySelector:()=>({textContent:title}),contains:()=>false,animate(frames,options){const animation={finished:Promise.resolve(),cancel(){animation.cancelled=true;}};calls.push({frames,options,animation});return animation;}};mutation();}};
}
test('route entrance does not replay when refreshed data replaces the same page',()=>{
 const ui=setup();ui.show('Research');ui.show('Research');assert.equal(ui.calls.length,1);
 ui.show('Reports');assert.equal(ui.calls.length,2);
 assert.equal(ui.calls[0].options.duration,360);
 assert.deepEqual(Object.keys(ui.calls[0].frames[0]).sort(),['opacity','transform']);
});
test('reduced motion and deep links keep destinations static',()=>{
 const reduced=setup({reduce:true});reduced.show('Research');assert.equal(reduced.calls.length,0);
 const anchored=setup({hash:'#companies'});anchored.show('Research');assert.equal(anchored.calls.length,0);
});
test('keyboard focus, hidden tabs and a changed motion preference settle active entrances',()=>{
 for(const mode of ['focus','hidden','reduced']){
  const ui=setup();ui.show('Research');
  if(mode==='focus')ui.listeners.focusin();
  if(mode==='hidden'){ui.document.hidden=true;ui.listeners.visibilitychange();}
  if(mode==='reduced'){ui.preference.matches=true;ui.listeners.preference();}
  assert.equal(ui.calls[0].animation.cancelled,true,mode);
 }
});
