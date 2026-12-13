import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as core from '../dist/assets/product-core.js';

const source=readFileSync(new URL('../dist/assets/product-client.js',import.meta.url),'utf8')
  .replace(/^import .*;\r?\n/gm,'').replace('export async function startProduct','async function startProduct');
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
const response=data=>({ok:true,status:200,json:async()=>data});
const flush=async()=>{for(let n=0;n<8;n++)await Promise.resolve();};
function harness(fetcher){
  const timers=new Map();let sequence=0;const requests=[];
  const context=vm.createContext({...core,esc:core.escapeHtml,MarketChart:class{},URL,URLSearchParams,Intl,Set,Map,Date,AbortController,
    location:{origin:'https://invest.nortivo.no',pathname:'/en/terminal/',search:''},
    sessionStorage:{getItem:()=>null},document:{querySelector:()=>null},crypto:{randomUUID:()=>'fixture-request'},
    setTimeout:(callback,delay)=>{const id=++sequence;timers.set(id,{callback,delay});return id;},clearTimeout:id=>timers.delete(id),
    fetch:(url,options)=>{requests.push({url:new URL(url),options});return fetcher(new URL(url),options);}});
  vm.runInContext(source,context);
  return {context,requests,timers,run:code=>vm.runInContext(code,context),expire:()=>{for(const {callback} of [...timers.values()])callback();}};
}

for(const action of ['product-news','product-calendar'])test(`${action} GET is bounded even when the transport ignores abort`,async()=>{
  const h=harness(()=>new Promise(()=>{}));const pending=h.run(`api('${action}')`);
  assert.equal(h.timers.size,1);assert.equal([...h.timers.values()][0].delay,10000);
  assert.equal(h.requests[0].options.signal.aborted,false);
  h.expire();await assert.rejects(pending,error=>error.code==='OPTIONAL_FEED_TIMEOUT');
  assert.equal(h.requests[0].options.signal.aborted,true);assert.equal(h.timers.size,0);
});

test('the optional deadline includes an unresponsive response body',async()=>{
  const h=harness(async()=>({ok:true,status:200,json:()=>new Promise(()=>{})}));
  const pending=h.run(`api('product-news')`);await flush();h.expire();
  await assert.rejects(pending,error=>error.code==='OPTIONAL_FEED_TIMEOUT');assert.equal(h.timers.size,0);
});

test('fast optional feed reads preserve their exact data and clear the deadline',async()=>{
  const data={items:[{title:'Fixture original reporting',publishedAt:'2026-11-18T20:00:00Z'}]};
  const h=harness(async()=>response(data));assert.equal(await h.run(`api('product-news')`),data);
  assert.equal(h.timers.size,0);assert.equal(h.requests[0].options.signal.aborted,false);
});

test('ordinary reads, authentication, history, backtests and non-adviser mutations receive no optional deadline',async()=>{
  for(const [action,method] of [['session','GET'],['product','GET'],['product-quotes','GET'],['product-portfolio','GET'],['login','POST'],['product-backtest','POST'],['product-scan','POST'],['product-news','POST'],['product-calendar','POST'],['product-broker-order','POST'],['product-ai','POST'],['product-stock-analysis','POST']]){
    const reply=deferred(),h=harness(()=>reply.promise);const pending=h.run(`api('${action}',{method:'${method}',${method==='POST'?"body:{requestId:'fixture-request'}":''}})`);
    assert.equal(h.timers.size,0,action);assert.equal('signal' in h.requests[0].options,false,action);
    reply.resolve(response({ok:true}));assert.deepEqual(await pending,{ok:true});
  }
});

for(const [action,ms,code] of [
  ['product-stock-analysis',20000,'ADVISER_CHECK_TIMEOUT'],
  ['product-ai',40000,'ADVISER_AI_TIMEOUT']
]){
  for(const stage of ['transport','body'])test(`${action} adviser deadline aborts a stalled ${stage} exactly once without retrying`,async()=>{
    const blocked=deferred();
    const h=harness(()=>stage==='transport'?blocked.promise:{ok:true,json:()=>blocked.promise});
    const pending=h.run(`post('${action}',{advisor:true})`);
    await flush();
    assert.deepEqual([...h.timers.values()].map(t=>t.delay),[ms]);
    assert.equal(h.requests[0].options.signal.aborted,false);
    h.expire();
    await assert.rejects(pending,e=>e.code===code);
    assert.equal(h.requests[0].options.signal.aborted,true);
    assert.equal(h.timers.size,0);
    blocked.resolve(stage==='transport'?response({ok:true}):{ok:true});
    await flush();
    assert.equal(h.requests.length,1);
    const message=h.run(`errorText({code:'${code}'})`);
    assert.match(message,new RegExp(ms/1000+' seconds'));
    if(action==='product-ai')assert.match(message,/may count toward your allowance/);
  });
  test(`${action} adviser check preserves fast responses and clears its deadline`,async()=>{
    const data={ok:true},h=harness(()=>response(data));
    assert.equal(await h.run(`post('${action}',{advisor:true})`),data);
    assert.equal(h.timers.size,0);
    assert.equal(h.requests[0].options.signal.aborted,false);
  });
}

test('adviser deadlines require a designated POST action and an explicit boolean flag',async()=>{
  for(const args of ["'product-ai',{method:'GET',body:{advisor:true}}","'product-stock-analysis',{method:'POST',body:{advisor:'true'}}","'product-ai',{method:'POST',body:{advisor:false}}","'product-backtest',{method:'POST',body:{advisor:true}}"]){
    const h=harness(()=>response({ok:true}));
    const pending=h.run(`api(${args})`);
    assert.equal(h.timers.size,0);
    assert.equal('signal' in h.requests[0].options,false);
    await pending;
  }
});

test('adviser errors are localized, and backend failures do not become browser timeouts',async()=>{
  const h=harness(()=>({ok:false,status:503,json:async()=>({error:{code:'ADVISER_DATA_TIMEOUT'}})}));
  await assert.rejects(h.run("post('product-ai',{advisor:true})"),e=>e.code==='ADVISER_DATA_TIMEOUT'&&e.status===503);
  assert.equal(h.timers.size,0);
  for(const code of ['ADVISER_CHECK_TIMEOUT','ADVISER_AI_TIMEOUT','ADVISER_DATA_TIMEOUT','AI_WINDOW_CONFLICT','AI_PROVIDER_UNAVAILABLE','ANALYSIS_BLOCKED']){
    const en=h.run(`locale='en';errorText({code:'${code}'})`);
    const nb=h.run(`locale='nb';errorText({code:'${code}'})`);
    assert.notEqual(en,nb);
    for(const message of [en,nb])assert.ok(message&&!message.includes(code));
    if(code==='ADVISER_AI_TIMEOUT')assert.match(nb,/kvoten/);
  }
});

test('instrument selection renders the completed market chart before a slow optional news deadline',async()=>{
  const quote={quote:{instrumentId:'XNAS:NVDA:USD',price:'154.81',asOf:'2026-11-18T20:00:00Z'},bars:[]};
  const h=harness(async url=>url.searchParams.get('action')==='product-quotes'?response(quote):new Promise(()=>{}));
  h.run(`root={};dialog={open:false};renderTerminal=()=>{globalThis.renders=(globalThis.renders||0)+1;};notify=()=>{};`);
  const pending=h.run(`selectMarket({id:'XNAS:NVDA:USD',symbol:'NVDA'})`);await flush();
  await pending;await flush();assert.equal(h.context.renders,2);assert.equal(h.run('marketData'),quote);
  assert.equal(h.timers.size,1);h.expire();await flush();
  assert.equal(h.run('selectedInstrument.symbol'),'NVDA');
});

test('startup context continues to reminders after both optional feeds stop responding',async()=>{
  const h=harness(async url=>url.searchParams.get('action')==='product-reminders'?response({reminders:[]}):new Promise(()=>{}));
  const pending=h.run('loadContext()');await flush();assert.equal(h.timers.size,2);h.expire();await pending;
  assert.equal(h.requests.at(-1).url.searchParams.get('action'),'product-reminders');assert.equal(h.timers.size,0);
});
