import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { widgetPresets, reorderWidgets } from '../dist/terminal/widgets.mjs';

import {METRICS,WIDGETS,normalizeLayout,widgetNames,placeWidget} from '../dist/terminal/widget-layout.mjs';
const keys=WIDGETS;
const presets=widgetPresets(keys);
const source=await readFile(new URL('../dist/assets/product-client.js',import.meta.url),'utf8');
const code=source.slice(source.indexOf('let sampleLayout = null;'),source.indexOf('async function editTerminalWidgets()'));
function harness() {
  const fake = id => () => '<section class="'+id+'"></section>';
  const scope=vm.createContext({
    METRICS,WIDGETS,normalizeLayout,widgetNames,L:(en)=>en,terminalMode:"provider",terminalChartExpanded:false,terminalButton:(_,action)=>action,
    terminalMetrics:()=>METRICS.map(id=>'<div class="panel kpi">'+id+'</div>'),
    marketListPanel:fake('watchlist'),terminalTrendPanel:fake('trend'),terminalNewsPanel:fake('news'),
    terminalCalendarPanel:fake('calendar'),terminalEnginePanel:fake('engine'),terminalSignalPanel:fake('signals'),
    terminalRiskPanel:fake('risk'),terminalCompanyReport:fake('report'),terminalCryptoWidget:fake('crypto'),terminalHoldingsWidget:fake('positions'),productionChartPanel:fake('chart'),
    snapshot:null,user(){return {id:'example'};},
  });
  vm.runInContext(code,scope);
  return scope;
}
test('widget presets and reorder operations cannot delete, duplicate or mutate a panel',()=>{
  assert.deepEqual(presets.overview,{order:keys,hidden:['strategies','candle','research']});
  for(const {order,hidden} of Object.values(presets)){
    assert.deepEqual(new Set(order), new Set(keys));
    assert.equal(order.length,keys.length);
    assert.equal(new Set(hidden).size,hidden.length);
    for(const key of hidden)assert.ok(keys.includes(key));
  }
  const move=reorderWidgets(keys,0,keys.length-1);
  assert.deepEqual(move,[...keys.slice(1),'equity']);
  assert.deepEqual(reorderWidgets(move,keys.length-1,0),keys);
  for(const index of [keys.length,1.5,-1,NaN])assert.equal(reorderWidgets(keys,0,index),keys);
  assert.equal(keys[0],'equity');
});
test('layouts collapse empty rails, preserve the chart and isolate account and guest choices',()=>{
  const app=harness();
  app.snapshot={terminalLayout:{revision:1,layout:presets.focus}};
  const chartOnly=app.terminalOverview();
  assert.match(chartOnly,/data-rails="none"/);
  assert.equal(chartOnly.match(/<section/g).length,1);
  assert.doesNotMatch(chartOnly,/bottom-grid|left-column|right-column/);
  app.snapshot={terminalLayout:{revision:1,layout:presets.trade}};
  const trading=app.terminalOverview();
  assert.match(trading,/watchlist.*risk.*chart.*engine.*signals/s);
  assert.doesNotMatch(trading,/calendar|bottom-grid/);
  app.user=()=>null;
  assert.match(app.terminalOverview(),/calendar/);
  vm.runInContext('sampleLayout={order:Object.keys(terminalWidgets()),hidden:["watchlist","trend","positions","strategies","candle","research"]}',app);
  assert.match(app.terminalOverview(),/data-rails="right"/);
  app.user=()=>({id:'second'});app.snapshot={terminalLayout:{revision:0,layout:null}};
  assert.match(app.terminalOverview(),/data-rails="both"/);
  assert.equal(app.terminalOverview().match(/<section/g).length,11);
});
test('malformed stored layouts show all standard panels without interpreting arbitrary keys',()=>{
  const app=harness();
  for(const layout of [{order:keys,hidden:['no']},{order:['watchlist','trend']},{order:[...keys.slice(1),'constructor'],hidden:[]}]){
    app.snapshot={terminalLayout:{layout}};
    assert.equal(app.terminalOverview().match(/<section/g).length,11);
  }
});

test('every widget can exchange places with every other widget and be removed independently',()=>{
  const all={order:keys,hidden:[]};
  assert.equal(keys.length,20);
  assert.deepEqual(Object.keys(widgetNames(en=>en)),keys);
  for (const [index,id] of keys.entries()) {
    const removed=placeWidget(all,id,'remove');
    assert.deepEqual(removed.hidden,[id]);
    assert.deepEqual(removed.order,keys);
    for(const [to,other] of keys.entries()){
      const moved=placeWidget(all,id,to);
      assert.equal(moved.order[to],id);
      assert.equal(moved.order[index],other);
      assert.deepEqual(normalizeLayout(moved),moved);
      assert.deepEqual(placeWidget(moved,id,index),all);
    }
  }
  assert.deepEqual(placeWidget(all,'chart',null),all);
  const firstHidden=keys.indexOf('strategies');
  const moved=placeWidget(presets.overview,'chart',firstHidden);
  assert.equal(moved.order[firstHidden],'chart');
  assert.ok(moved.hidden.includes(moved.order[8]));
  assert.deepEqual(moved.hidden,presets.overview.hidden);
});

test('old eight-panel and nineteen-panel workspaces migrate without losing hidden choices or direction',()=>{
  const old={order:['engine','risk','news','trend','watchlist','report','signals','calendar'],hidden:['trend','report']};
  const migrated=normalizeLayout(old);
  assert.deepEqual(migrated.order.filter(id=>old.order.includes(id)),old.order);
  assert.equal(migrated.order[8],'chart');
  assert.ok(migrated.order.includes('crypto'));
  assert.ok(migrated.order.includes('positions'));
  assert.deepEqual(migrated.hidden,[...old.hidden,'strategies','candle','research']);
  const prev19=keys.filter(id=>id!=='crypto');
  const migrated19=normalizeLayout({order:prev19,hidden:['calendar','strategies','candle','research']});
  assert.equal(migrated19.order.length,20);
  assert.ok(migrated19.order.includes('crypto'));
  assert.ok(!migrated19.hidden.includes('crypto'));
  assert.ok(migrated19.hidden.includes('calendar'));
});

test('an empty desk has a way back, and hidden charts stay out of the DOM',()=>{
  const app=harness();
  app.snapshot={terminalLayout:{layout:{order:keys,hidden:keys}}};
  assert.match(app.terminalOverview(),/tw-blank.*terminal-widgets/s);
  app.snapshot.terminalLayout.layout=placeWidget(presets.overview,'chart','remove');
  assert.doesNotMatch(app.terminalOverview(),/data-desk-widget="chart"/);
  assert.equal(app.terminalOverview().match(/data-desk-widget=/g).length,16);
});

test('older HTTP history cannot replace a fresh stream price, or vice versa',()=>{
  const js=source.slice(source.indexOf('function mergeQuoteHistory('),source.indexOf('function receiveQuote('));
  const q=(second,freshness='current')=>({instrumentId:'XNAS:AAPL:USD',source:'Twelve Data',price:25,asOf:new Date(1000*second).toISOString(),freshness});
  const app=vm.createContext({marketData:null,quoteStream:{active:true}});
  vm.runInContext(js,app);
  const choose=(stream,http)=>{
    app.marketData={quote:{...stream,streamed:true}};
    return app.mergeQuoteHistory({quote:http}).quote;
  };
  assert.equal(choose(q(11),q(10)).streamed,true);
  assert.equal(choose(q(11),q(12)).streamed,undefined);
  for(const bad of ['unavailable','offline','stale','rate_limited']){
    assert.equal(choose(q(10,bad),q(11)).streamed,undefined);
    assert.equal(choose(q(10,bad),q(10,'market_closed')).streamed,undefined);
    assert.equal(choose(q(11),q(12,bad)).streamed,true);
  }
});
