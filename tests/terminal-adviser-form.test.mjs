import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as settle} from 'node:timers/promises';
import {escapeHtml} from '../dist/assets/product-core.js';
import {openEngine} from '../dist/terminal/engine-tools.mjs';

// Only the form controls and event hooks used by openEngine, without a browser or network.
function control(props={}) {
  return Object.assign(new EventTarget(),{
    isConnected:true,querySelector(key){return this[key];},querySelectorAll(){return [];},
    setAttribute(){},removeAttribute(){},replaceChildren(){this.innerHTML='';this.textContent='';},
    reportValidity(){return true;},setCustomValidity(){},
  },props);
}

function adviserForm(t,{tool='stock-check',respond,L=en=>en}={}){
  const previous=Object.getOwnPropertyDescriptor(globalThis,'Option');
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'Option',previous);else delete globalThis.Option;});
  globalThis.Option=class {constructor(label,value){Object.assign(this,{label,value});}};
  const fields=['analysis','horizon','positionUsd','roundTripFeeUsd','slippageBps'].map(name=>control({name,value:'2'}));
  const elements=Object.assign(fields,Object.fromEntries(fields.map(f=>[f.name,f])));
  const form=control({elements,'.et-cost summary span':{}});
  const output=control(),error=control(),button={dataset:{et:'explain'}};
  const root=control({form,'.et-result':output,'.et-error':error,'.et-watch':control()});
  const dialog=control({open:true,'.engine-tools':root});
  const instrument={id:'XNAS:MSFT',symbol:'MSFT'},calls=[];
  const analysis={instrumentId:instrument.id,symbol:instrument.symbol,analysis:'stock',status:'observed',
    canExplain:true,regime:'mixed',summary:'Summary',metrics:[],evidence:[],counterevidence:[],blockers:[],
    advisor:{verdict:'wait',headline:'<em>Wait</em>',horizon:'20d',scenarios:{
      count:4096,positiveCount:1536,positivePct:37.5,p10:-3,p50:-1,p90:2,sampleBars:50,cases:[],
      horizonLabel:'20 trading sessions'}}};
  openEngine({dialog,instrument,tool,showDialog(){},active:()=>true,usageChanged(){},
    L,esc:escapeHtml,errorText:e=>e.code||String(e),post:async (path,body)=>{
      calls.push({path,body});
      if(respond)return respond(path,body,analysis);
      return path==='product-ai'?{analysis,text:'<script>unsafe</script>'}:analysis;
    }});
  function ask(value){
    const prompt=output['#et-question']=control({value,setCustomValidity(message){this.validationMessage=message;}});
    output['[data-et="explain"]']=button;
    root.closest=selector=>selector==='[data-et]'?button:null;
    root.dispatchEvent(new Event('click'));
    return prompt;
  }
  return {ask,calls,output,error,elements,form};
}

test('stock adviser shows net scenario counts and asks AI only on an explicit click',async t=>{
  const {ask,calls,output,error}=adviserForm(t);
  await settle();
  assert.equal(error.textContent,'');
  assert.deepEqual(calls.map(c=>c.path),['product-stock-analysis']);
  assert.equal(calls[0].body.horizon,'20d');
  assert.match(output.innerHTML,/1,536 \/ 4,096 · 37\.50%/);
  assert.doesNotMatch(output.innerHTML,/Adaptive estimate|Collecting outcomes|Forecast history/);
  assert.match(output.innerHTML,/&lt;em&gt;Wait&lt;\/em&gt;/);
  assert.match(output.innerHTML,/data-et="explain"\s*>/);

  const question='What would invalidate this reading?';
  ask(question);
  await settle();
  assert.equal(error.textContent,'');
  assert.deepEqual(calls.map(c=>c.path),['product-stock-analysis','product-ai']);
  assert.deepEqual(calls[1].body,{...calls[0].body,kind:'advanced',question});
  assert.match(output.innerHTML,/&lt;script&gt;unsafe&lt;\/script&gt;/);
  assert.doesNotMatch(output.innerHTML,/<script>|<em>Wait/);
});

function intradayReading(analysis,horizon){
  const startAt=new Date().toISOString();
  const closesAt=new Date(Date.now()+7200000).toISOString();
  const endAt=horizon==='close'?closesAt:new Date(Date.now()+3600000).toISOString();
  const endpoint={startAt,endAt,entryPrice:100,breakEvenPrice:100.5,p10:98,p50:100.25,p90:103,aboveEntryCount:2560};
  return {...analysis,analysis:'intraday',price:100,asOf:startAt,barAsOf:startAt,session:{open:true,closesAt},
    advisor:{...analysis.advisor,horizon,scenarios:{...analysis.advisor.scenarios,horizonLabel:horizon,p10:-2.5,p50:-0.25,p90:2.5,endpoint}}};
}

test('changing the exit reruns paths and separates price gains from net gains before AI usage',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
  const {ask,calls,output,error,elements}=adviserForm(t,{tool:'intraday-check',
    respond:(_,body,analysis)=>intradayReading(analysis,body.horizon)});
  await settle();
  assert.equal(calls[0].body.horizon,'close');
  assert.match(ask('What if I sell in an hour?').validationMessage,/simulated sale/);
  assert.equal(calls.length,1);
  elements.horizon.value='60m';
  elements.horizon.dispatchEvent(new Event('change'));
  await settle();
  assert.equal(error.textContent,'');
  assert.deepEqual(calls.map(c=>c.path),['product-stock-analysis','product-stock-analysis']);
  assert.equal(calls[1].body.horizon,'60m');
  assert.match(output.innerHTML,/Simulated buy → sale · [^<]*\d\d:\d\d:\d\d[^<]*\d\d:\d\d:\d\d/);
  assert.match(output.innerHTML,/Entry \$100\.00 · Break-even \$100\.50/);
  assert.match(output.innerHTML,/P10<b>\$98\.00.*Median<b>\$100\.25.*P90<b>\$103\.00/);
  assert.match(output.innerHTML,/Price above entry.*2,560 \/ 4,096 · 62\.50%/);
  assert.match(output.innerHTML,/Fewer than half gained after costs.*1,536 \/ 4,096 · 37\.50%/);
});

test('Norwegian intraday review distinguishes an exact tie from a net majority',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
  const {output,elements}=adviserForm(t,{tool:'intraday-check',L:(_,nb)=>nb,respond:(_,body,analysis)=>{
    const reading=intradayReading(analysis,body.horizon);
    const positiveCount=body.horizon==='close'?2048:2049;
    Object.assign(reading.advisor.scenarios,{positiveCount,positivePct:100*positiveCount/4096});
    return reading;
  }});
  await settle();
  assert.match(output.innerHTML,/Simulert kjøp → salg/);
  assert.match(output.innerHTML,/Halvparten endte i pluss etter kostnader/);
  elements.horizon.value='60m';
  elements.horizon.dispatchEvent(new Event('change'));
  await settle();
  assert.match(output.innerHTML,/Flertallet endte i pluss etter kostnader/);
});

test('forecast learning compares checked prices without changing the intraday simulation',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
  const {elements,output,calls}=adviserForm(t,{tool:'intraday-check',respond:(_,body,analysis)=>{
    const reading=intradayReading(analysis,body.horizon);
    reading.advisor.learning={status:'active',settled:23,pending:2,newlySettled:1,weight:.4,estimatePrice:100.1,
      rawErrorPct:.42,flatErrorPct:.38,adaptiveErrorPct:.4,scoring:body.horizon==='close'?'close':'next-bar'};
    return reading;
  }});
  await settle();
  assert.match(output.innerHTML,/regular session close/);
  elements.horizon.value='60m';
  elements.horizon.dispatchEvent(new Event('change'));
  await settle();
  assert.match(output.innerHTML,/first five-minute close at or after the target time/);
  assert.match(output.innerHTML,/23 checked · 2 pending · 1 added this check/);
  assert.match(output.innerHTML,/Adaptive estimate · \$100\.10/);
  assert.match(output.innerHTML,/Scenario median \$100\.25/);
  assert.match(output.innerHTML,/40\.00% scenario median · 60\.00% entry price/);
  assert.match(output.innerHTML,/Adaptive<b>0\.40%.*Scenario median<b>0\.42%.*Unchanged price<b>0\.38%/);
  assert.match(output.innerHTML,/Fewer than half gained after costs.*1,536 \/ 4,096 · 37\.50%/);
  assert.deepEqual(calls.map(c=>c.path),['product-stock-analysis','product-stock-analysis']);
});

test('early forecast collection in Norwegian hides missing errors and names the adjusted close',async t=>{
  const {output}=adviserForm(t,{L:(_,nb)=>nb,respond:(_,body,analysis)=>{
    analysis.advisor.scenarios.endpoint={p50:100.25};
    analysis.advisor.learning={status:'collecting',settled:0,pending:1,newlySettled:0,weight:0,estimatePrice:100,
      rawErrorPct:null,flatErrorPct:null,adaptiveErrorPct:null,scoring:'sessions'};
    return analysis;
  }});
  await settle();
  assert.match(output.innerHTML,/Samler inn resultater/);
  assert.match(output.innerHTML,/0 kontrollert · 1 venter · 0 lagt til nå/);
  assert.match(output.innerHTML,/justert sluttkurs etter valgt antall børsdager/);
  assert.doesNotMatch(output.innerHTML,/Tidligere kursavvik|NaN|Infinity/);
});

for(const status of ['demo','unavailable'])test(`${status} learning never exposes simulated outcomes as real observations`,async t=>{
  const {output}=adviserForm(t,{respond:(_,body,analysis)=>{
    analysis.advisor.learning={status,settled:9999,estimatePrice:99,scoring:'<script>unsafe</script>'};
    return analysis;
  }});
  await settle();
  assert.match(output.innerHTML,status==='demo'?/Simulated prices are excluded from learning/:/Forecast history is unavailable/);
  assert.doesNotMatch(output.innerHTML,/9,999|\$99\.00|<script>|Adaptive estimate|Past price error/);
});

test('closed markets show the next open without any simulated intraday trade',async t=>{
  const {output}=adviserForm(t,{tool:'intraday-check',respond:(_,body,analysis)=>({
    ...analysis,analysis:'intraday',status:'blocked',canExplain:false,
    session:{open:false,nextOpen:new Date(Date.now()+86400000).toISOString()},
    advisor:{horizon:body.horizon,scenarios:null}
  })});
  await settle();
  assert.match(output.innerHTML,/Market closed/);
  assert.match(output.innerHTML,/Next regular open/);
  assert.match(output.innerHTML,/data-et="explain" disabled/);
  assert.doesNotMatch(output.innerHTML,/Simulated buy|et-scenarios/);
});

for(const fresh of [true,false])test('quote expires during AI request, '+(fresh?'shows the fresh response':'rejects a stale response'),async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
  const pending=Promise.withResolvers();
  let original;
  const {ask,output,error}=adviserForm(t,{tool:'intraday-check',respond:async(path,body,analysis)=>{
    if(path==='product-stock-analysis'){
      original=intradayReading(analysis,body.horizon);
      return original;
    }
    await pending.promise;
    return {text:'Review result',analysis:fresh?intradayReading(analysis,body.horizon):original};
  }});
  await settle();
  t.mock.timers.tick(29000);
  ask('What if I sell at close?');
  t.mock.timers.tick(2000);
  assert.equal(output.innerHTML,'');
  assert.equal(error.textContent,'');
  pending.resolve();
  await settle();
  if(fresh){
    assert.equal(error.textContent,'');
    assert.match(output.innerHTML,/Review result/);
    t.mock.timers.tick(30000);
  }
  assert.equal(output.innerHTML,'');
  assert.equal(error.textContent,'AI_ANALYSIS_EXPIRED');
});

test('an AI timeout after the quote expires clears the pending state and allows a manual check',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
  const pending=Promise.withResolvers();
  const {ask,calls,output,error,form}=adviserForm(t,{tool:'intraday-check',respond:(path,body,analysis)=>
    path==='product-ai'?pending.promise:intradayReading(analysis,body.horizon)});
  await settle();
  ask('How do costs affect this?');
  t.mock.timers.tick(40000);
  assert.match(output.textContent,/Checking a fresh quote/);
  pending.reject({code:'ADVISER_AI_TIMEOUT'});
  await settle();
  assert.equal(output.textContent,'');
  assert.equal(error.textContent,'ADVISER_AI_TIMEOUT');
  form.dispatchEvent(new Event('submit'));
  await settle();
  assert.deepEqual(calls.map(c=>c.path),['product-stock-analysis','product-ai','product-stock-analysis']);
  assert.equal(error.textContent,'');
  assert.match(output.innerHTML,/Simulated sale prices/);
});

test('source links and names in research details are escaped and restricted to HTTPS',async()=>{
  const {researchRows}=await import('../dist/terminal/market-watch.mjs');
  const html=researchRows({context:{rows:[{id:'managers',label:'Managers',summary:'Two funds',
    detail:'See reports',tone:'neutral'}]},watch:{managers:[
    {manager:'<script>alert()</script>',shares:100,period:'2026-09-30',url:'javascript:alert(1)'},
    {manager:'Firm',shares:42,period:'2026-09-30',url:'https://www.sec.gov/example'}]}},
    {L:x=>x,esc:escapeHtml,date:()=>''});
  assert.doesNotMatch(html,/javascript:|<script>/);
  assert.match(html,/https:\/\/www.sec.gov\/example/);
});

test('break-even retains sub-cent precision for low priced shares in both languages',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
  for(const nb of [false,true]){
    const {output}=adviserForm(t,{tool:'intraday-check',L:(en,no)=>nb?no:en,respond:(_,body,analysis)=>{
      const reading=intradayReading(analysis,body.horizon);
      Object.assign(reading.advisor.scenarios.endpoint,{entryPrice:1.2,breakEvenPrice:1.20288564});
      return reading;
    }});
    await settle();
    assert.match(output.innerHTML,nb?/Nullpunkt \$1\.20288564/:/Break-even \$1\.20288564/);
  }
});

test('interactive modal pills switch stock, strategy mode, and hold duration',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
  const previous=Object.getOwnPropertyDescriptor(globalThis,'Option');
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'Option',previous);else delete globalThis.Option;});
  globalThis.Option=class {constructor(label,value){Object.assign(this,{label,value});}};
  const fields=['analysis','horizon','positionUsd','roundTripFeeUsd','slippageBps'].map(name=>control({name,value:'2'}));
  const elements=Object.assign(fields,Object.fromEntries(fields.map(f=>[f.name,f])));
  const form=control({elements,'.et-cost summary span':{}});
  const output=control(),error=control(),heading={textContent:''};
  const root=control({form,'.et-result':output,'.et-error':error,'.et-watch':control(),'.et-horizon-pills':{innerHTML:''}});
  const dialog=control({open:true,'.engine-tools':root,'#product-dialog-title':heading});
  const nvda={id:'XNAS:NVDA:USD',symbol:'NVDA'},aapl={id:'XNAS:AAPL:USD',symbol:'AAPL'};
  const calls=[];
  let markup='';
  openEngine({
    dialog,instrument:nvda,instruments:[nvda,aapl],tool:'stock-check',
    showDialog(title,body){heading.textContent=title;markup=body;},
    active:()=>true,usageChanged(){},L:en=>en,esc:escapeHtml,errorText:e=>e.code||String(e),
    post:async(path,body)=>{
      calls.push({path,body});
      const sym=body.instrumentId===aapl.id?'AAPL':'NVDA';
      const base={instrumentId:body.instrumentId,symbol:sym,analysis:body.analysis,status:'observed',
        canExplain:true,regime:'mixed',summary:'Summary',metrics:[],evidence:[],counterevidence:[],blockers:[],
        advisor:{verdict:'watch',headline:'Setup',horizon:body.horizon,scenarios:{
          count:4096,positiveCount:2400,positivePct:58.59,p10:-2,p50:1.5,p90:5,sampleBars:50,cases:[],
          horizonLabel:body.horizon}}};
      return body.analysis==='intraday'?intradayReading(base,body.horizon):base;
    }
  });
  await settle();
  assert.match(markup,/data-et-stock="XNAS:NVDA:USD"/);
  assert.match(markup,/data-et-stock="XNAS:AAPL:USD"/);
  assert.match(markup,/data-et-mode="intraday"/);
  assert.equal(calls[0].body.instrumentId,nvda.id);
  assert.equal(calls[0].body.analysis,'stock');

  // Switch stock inside modal to AAPL
  const aaplBtn={dataset:{etStock:aapl.id}};
  root.closest=sel=>sel==='[data-et-stock]'?aaplBtn:null;
  root.dispatchEvent(new Event('click'));
  await settle();
  assert.equal(calls[1].body.instrumentId,aapl.id);
  assert.match(heading.textContent,/AAPL · AI Adviser/);

  // Switch strategy mode to Day trade (intraday)
  const modeBtn={dataset:{etMode:'intraday'}};
  root.closest=sel=>sel==='[data-et-mode]'?modeBtn:null;
  root.dispatchEvent(new Event('click'));
  await settle();
  assert.equal(calls[2].body.instrumentId,aapl.id);
  assert.equal(calls[2].body.analysis,'intraday');
  assert.equal(calls[2].body.horizon,'close');

  // Switch hold duration to 60m
  const horizonBtn={dataset:{etHorizon:'60m'}};
  root.closest=sel=>sel==='[data-et-horizon]'?horizonBtn:null;
  root.dispatchEvent(new Event('click'));
  await settle();
  assert.equal(calls[3].body.horizon,'60m');
  assert.match(output.innerHTML,/et-board/);
  assert.match(output.innerHTML,/et-verdict-pill/);
});
