import test from 'node:test';
import assert from 'node:assert/strict';
import {MarketChart,aggregateBars,emaSeries,vwapSeries} from '../dist/terminal/chart.js';

// Behavioral canvas fixture: verifies work scheduling and lifecycle, not native paint time or browser FPS.
class Target extends EventTarget {
  constructor(){super();this.registered=new Map();this.dataset={};}
  addEventListener(type,listener,options){super.addEventListener(type,listener,options);if(!this.registered.has(type))this.registered.set(type,new Set());this.registered.get(type).add(listener);}
  removeEventListener(type,listener,options){super.removeEventListener(type,listener,options);this.registered.get(type)?.delete(listener);}
  listenerCount(){return [...this.registered.values()].reduce((sum,listeners)=>sum+listeners.size,0);}
  emit(type,properties={}){const event=new Event(type,{cancelable:true});Object.assign(event,properties);this.dispatchEvent(event);return event;}
}
const bars=Array.from({length:500},(_,index)=>({time:new Date(Date.parse('2026-11-16T14:30:00Z')+index*60000).toISOString(),open:10000+index,high:10020+index,low:9990+index,close:10010+index,volume:1000+index}));
const market={symbol:'NVDA',currency:'USD',bars,bars5m:bars};
const settings={timeframe:'5m',indicators:{ema9:true,ema20:true,vwap:true}};
function fixture(t){
  const originals=new Map(['window','ResizeObserver','getComputedStyle','requestAnimationFrame','cancelAnimationFrame'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  t.after(()=>{for(const [key,descriptor] of originals)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];});
  const frames=new Map(),observers=[];let nextFrame=0;
  const stats={draws:0,bitmapWrites:0,layoutReads:0,chartFills:0,overlayDraws:0,overlayStrokes:0,ariaWrites:0,tooltipWrites:0};const dimensions={left:0,top:0,width:1000,height:400};
  globalThis.window={devicePixelRatio:2};
  globalThis.requestAnimationFrame=callback=>{const id=++nextFrame;frames.set(id,callback);return id;};
  globalThis.cancelAnimationFrame=id=>frames.delete(id);
  globalThis.getComputedStyle=()=>({getPropertyValue:()=>''});
  globalThis.ResizeObserver=class{constructor(callback){this.callback=callback;this.active=false;observers.push(this);}observe(){this.active=true;}disconnect(){this.active=false;}};
  const noop=()=>{};
  const drawingContext=methods=>new Proxy(methods,{get:(target,key)=>target[key]||noop});
  const context=drawingContext({clearRect(){stats.draws++;},fillRect(){stats.chartFills++;},measureText:text=>({width:text.length*6})});
  const overlays=new Set();
  const canvas=new Target();let width=300,height=150;
  Object.defineProperties(canvas,{width:{get:()=>width,set:value=>{width=value;stats.bitmapWrites++;}},height:{get:()=>height,set:value=>{height=value;stats.bitmapWrites++;}}});
  canvas.getContext=()=>context;canvas.getBoundingClientRect=()=>{stats.layoutReads++;return {...dimensions};};canvas.setPointerCapture=noop;
  canvas.style={touchAction:''};canvas.attrs={};canvas.setAttribute=(name,value)=>{canvas.attrs[name]=value;stats.ariaWrites++;};
  canvas.ownerDocument={createElement(name){
    assert.equal(name,'canvas');
    const overlayContext=drawingContext({clearRect(){stats.overlayDraws++;},stroke(){stats.overlayStrokes++;}});
    const overlay={width:300,height:150,style:{},attrs:{},getContext:()=>overlayContext,setAttribute(key,value){this.attrs[key]=value;},remove(){overlays.delete(this);}};
    return overlay;
  }};
  canvas.after=overlay=>overlays.add(overlay);
  const visible=new Set();
  const tip={label:'',get textContent(){return this.label;},set textContent(value){this.label=value;stats.tooltipWrites++;},classList:{add:value=>visible.add(value),remove:value=>visible.delete(value)}};
  const controls=['in','out','reset'].map(action=>{const button=new Target();button.dataset.chartAction=action;return button;});
  const container={getBoundingClientRect:()=>{stats.layoutReads++;return {...dimensions};},querySelector:selector=>selector==='canvas'?canvas:tip,querySelectorAll:()=>controls};
  const create=(m=market,s=settings)=>{const chart=new MarketChart(container,{t:key=>key,time:time=>time.slice(11,16),date:time=>time});chart.update(m,s);return chart;};
  return {stats,dimensions,canvas,controls,tip,frames,observers,overlays,visible,create,frame(){const scheduled=[...frames.entries()];for(const [id,callback] of scheduled){frames.delete(id);callback();}}};
}

test('repeated same-canvas mounts release every canvas/control listener and observer',t=>{
  const f=fixture(t);let chart;
  for(let cycle=0;cycle<8;cycle++){
    chart=f.create();assert.equal(f.canvas.listenerCount(),6);assert(f.controls.every(button=>button.listenerCount()===1));
    chart.destroy();assert.equal(f.canvas.listenerCount(),0);assert(f.controls.every(button=>button.listenerCount()===0));
    assert.equal(f.canvas.style.touchAction,'');
  }
  const before=f.stats.draws;f.canvas.emit('wheel',{deltaY:1,shiftKey:false});f.canvas.emit('pointermove',{clientX:200,clientY:120});f.controls[0].emit('click');
  assert.equal(f.stats.draws,before);assert.equal(f.frames.size,0);assert(f.observers.every(observer=>observer.active===false));
});

test('wheel scrolling and trackpad pinch over a mounted chart schedule no chart work',t=>{
  const f=fixture(t),chart=f.create();const before={...f.stats},view=chart.getViewState();
  for(const modifiers of [{},{shiftKey:true},{ctrlKey:true}]){
    const event=f.canvas.emit('wheel',{deltaY:30,...modifiers});
    assert.equal(event.defaultPrevented,false);
  }
  assert.equal(f.canvas.registered.has('wheel'),false);
  assert.equal(f.frames.size,0);
  assert.deepEqual(f.stats,before);
  assert.deepEqual(chart.getViewState(),view);
  chart.destroy();
});

test('vertical touch leaves the chart alone and a primary horizontal swipe can pan',t=>{
  const f=fixture(t),chart=f.create(),before={...f.stats};
  const touch={pointerId:1,pointerType:'touch',isPrimary:true};
  assert.equal(f.canvas.style.touchAction,'pan-y pinch-zoom');
  f.canvas.emit('pointerdown',{...touch,button:0,clientX:200,clientY:160});
  const vertical=f.canvas.emit('pointermove',{...touch,clientX:206,clientY:210});
  assert.equal(vertical.defaultPrevented,false);
  assert.equal(f.frames.size,0);
  f.canvas.emit('pointercancel',touch);f.frame();
  assert.equal(chart.offset,0);
  assert.equal(f.stats.draws,before.draws);
  f.canvas.emit('pointerdown',{...touch,button:0,clientX:200,clientY:160});
  const secondary={...touch,pointerId:2,isPrimary:false};
  f.canvas.emit('pointerdown',{...secondary,button:0,clientX:300,clientY:190});
  f.canvas.emit('pointermove',{...secondary,clientX:440,clientY:190});
  f.canvas.emit('pointerup',secondary);
  assert.equal(f.frames.size,0);
  f.canvas.emit('pointermove',{...touch,clientX:260,clientY:165});
  f.canvas.emit('pointerup',touch);
  assert(chart.offset>0);
  assert.equal(f.stats.draws,before.draws+1);
  assert.equal(f.frames.size,0);
  chart.destroy();
});

test('a pointer burst draws one frame with latest coordinates without per-event layout reads',t=>{
  const f=fixture(t),chart=f.create();const before={...f.stats};
  for(let index=0;index<60;index++)f.canvas.emit('pointermove',{clientX:100+index*5,clientY:150});
  assert.equal(f.stats.draws,before.draws);assert.equal(f.stats.layoutReads,before.layoutReads);assert.equal(f.frames.size,1);
  f.frame();assert.equal(f.stats.draws,before.draws);assert.equal(f.stats.overlayDraws,before.overlayDraws+1);assert.equal(f.stats.bitmapWrites,before.bitmapWrites);assert(f.stats.layoutReads-before.layoutReads<=2);
  assert.deepEqual(chart.crosshair,{x:395,y:150});assert.match(f.tip.textContent,/O .* H .* L .* C .* V /);chart.destroy();
});

test('hover paints only crosshair strokes and updates tooltip text when the candle changes',t=>{
  const f=fixture(t),chart=f.create();const before={...f.stats};
  assert.equal(f.overlays.size,0);
  assert.equal(before.chartFills,157);
  for(let index=0;index<30;index++){
    f.canvas.emit('pointermove',{clientX:200,clientY:100+index});
    f.frame();
  }
  assert.equal(f.stats.draws,before.draws);
  assert.equal(f.stats.chartFills,before.chartFills);
  assert.equal(f.stats.ariaWrites,before.ariaWrites);
  assert.equal(f.stats.overlayStrokes,30);
  assert.equal(f.stats.tooltipWrites,1);
  const [overlay]=f.overlays;
  assert.equal(overlay.attrs['aria-hidden'],'true');
  assert.equal(overlay.style.pointerEvents,'none');
  assert.equal(overlay.width,f.canvas.width);
  assert.equal(overlay.height,f.canvas.height);
  f.canvas.emit('pointermove',{clientX:240,clientY:150});f.frame();
  assert.equal(f.stats.tooltipWrites,2);
  f.canvas.emit('pointermove',{clientX:980,clientY:150});f.frame();
  assert.equal(f.visible.has('visible'),false);
  assert.equal(f.stats.overlayStrokes,31);
  chart.destroy();
  assert.equal(f.overlays.size,0);
});

test('destroy cancels pending frame and stale callbacks cannot repaint a remounted canvas',t=>{
  const f=fixture(t),old=f.create();f.canvas.emit('pointermove',{clientX:200,clientY:150});const stale=[...f.frames.values()][0];
  old.destroy();assert.equal(f.frames.size,0);const current=f.create(),before=f.stats.draws;stale();f.frame();assert.equal(f.stats.draws,before);
  f.canvas.emit('pointermove',{clientX:210,clientY:160});f.frame();assert.equal(f.stats.draws,before);assert.equal(f.stats.overlayStrokes,1);current.destroy();
});

test('bitmap dimensions reset only for actual CSS-size or pixel-ratio changes',t=>{
  const f=fixture(t),chart=f.create();const writes=f.stats.bitmapWrites;assert.equal(writes,2);
  chart.draw();chart.update(market,settings);chart.draw();assert.equal(f.stats.bitmapWrites,writes);
  f.dimensions.width=1020;f.observers[0].callback();f.frame();assert.equal(f.stats.bitmapWrites,writes+1);
  window.devicePixelRatio=1.5;chart.draw();assert.equal(f.stats.bitmapWrites,writes+3);chart.destroy();
});

test('keyboard and chart controls remain immediate and supersede an already queued pointer draw',t=>{
  const f=fixture(t),chart=f.create();f.canvas.emit('pointermove',{clientX:200,clientY:150});const before=f.stats.draws,count=chart.count;
  const event=f.canvas.emit('keydown',{key:'+'});assert.equal(event.defaultPrevented,true);assert.equal(chart.count,count-8);assert.equal(f.stats.draws,before+1);assert.equal(f.frames.size,0);
  f.controls[1].emit('click');assert.equal(chart.count,count+7);assert.equal(f.stats.draws,before+2);
  f.controls[2].emit('click');assert.equal(chart.userZoomed,false);assert.equal(chart.offset,0);assert.match(f.canvas.attrs['aria-label'],/NVDA.*5m.*candles|NVDA.*5m.*bars/);chart.destroy();
});

test('dragging uses the final pending pointer before release and resize notifications coalesce',t=>{
  const f=fixture(t),chart=f.create(),mouse={pointerId:1,pointerType:'mouse',isPrimary:true};
  f.canvas.emit('pointerdown',{...mouse,button:0,clientX:200,clientY:150});f.canvas.emit('pointermove',{...mouse,clientX:350,clientY:150});
  f.canvas.emit('pointerup',mouse);assert(chart.offset>0);assert.equal(chart.drag,null);assert.equal(f.frames.size,0);
  const before=f.stats.draws;f.dimensions.width+=20;
  for(let index=0;index<5;index++)f.observers[0].callback();assert.equal(f.frames.size,1);f.frame();assert.equal(f.stats.draws,before+1);chart.destroy();
});

test('the public update/draw lifecycle preserves a restored viewport, real series and accessible values',t=>{
  const f=fixture(t),first=f.create();f.controls[1].emit('click');f.canvas.emit('keydown',{key:'ArrowLeft'});const saved=first.getViewState();first.destroy();
  const restored=f.create();assert.equal(restored.restoreViewState(saved),true);
  assert.equal(restored.count,saved.count);assert.equal(restored.offset,saved.offset);assert.equal(restored.userZoomed,true);
  const before=f.stats.draws;restored.update(market,{timeframe:'5m',indicators:{ema9:false,ema20:true,vwap:true}});assert.equal(f.stats.draws,before+1);
  assert.equal(restored.count,saved.count);assert.equal(restored.offset,saved.offset);
  assert.deepEqual(restored.series.ema9,emaSeries(bars,9));assert.deepEqual(restored.series.vwap,vwapSeries(bars));
  assert.equal(restored.settings.indicators.ema9,false);assert.match(f.canvas.attrs['aria-label'],/93 bars/);assert.match(f.canvas.attrs['aria-label'],/105\.04 USD/);restored.destroy();
});

test('cached exchange-day formatting preserves New York session VWAP, aggregation and indicators',()=>{
  const source=[
    {time:'2026-03-06T23:59:00Z',open:10,high:10,low:10,close:10,volume:2},
    {time:'2026-03-07T00:00:00Z',open:20,high:20,low:20,close:20,volume:2},
    {time:'2026-03-09T13:30:00Z',open:30,high:30,low:30,close:30,volume:1},
  ];
  assert.deepEqual(vwapSeries(source),[10,15,30]);
  assert.deepEqual(aggregateBars(source,2),[{time:source[1].time,open:10,high:20,low:10,close:20,volume:4}]);
  assert.deepEqual(emaSeries(source,2),[null,15,25]);
});

test('daily charts label spaced dates along the axis without stacking session headings or clock times',t=>{
  const f=fixture(t);f.dimensions.width=364;f.dimensions.height=300;
  const chart=f.create(), labels=[];
  const daily=bars.slice(0,180).map((bar,i)=>({...bar,time:new Date(Date.UTC(2026,0,i+1,14)).toISOString()}));
  chart.options.day=value=>'Day '+value.slice(5,10);
  f.canvas.getContext().fillText=(text,x,y)=>labels.push({text,x,y});
  chart.update({...market,bars1d:daily},{...settings,timeframe:'1d'});
  const dates=labels.filter(({text})=>text.startsWith('Day '));
  assert.ok(dates.length>=2 && dates.length<=6);
  assert.ok(dates.every(({y})=>y===290));
  assert.ok(dates.every(({x},i)=>!i||x-dates[i-1].x>=65));
  assert.ok(!labels.some(({text})=>text==='14:00'));
  chart.destroy();
});

test('narrow charts skip intraday date labels that would overlap each other or the price axis',t=>{
  const f=fixture(t);f.dimensions.width=300;f.dimensions.height=220;
  const chart=f.create(), labels=[];
  const hourly=bars.slice(0,120).map((bar,i)=>({...bar,time:new Date(Date.UTC(2026,0,Math.floor(i/6)+1,14+i%6)).toISOString()}));
  chart.options.day=value=>'Day '+value.slice(5,10);
  f.canvas.getContext().fillText=(text,x,y)=>{if(text.startsWith('Day '))labels.push(x);};
  chart.update({...market,bars1h:hourly},{...settings,timeframe:'1h'});
  assert.ok(labels.length>0);
  assert.ok(labels.every((x,i)=>x+54<=239 && (!i || x-labels[i-1]>=60)));
  chart.destroy();
});

test('panning past a marked candle does not move its event to the first visible candle',t=>{
  const f=fixture(t),chart=f.create();let markers=0;
  f.canvas.getContext().arc=()=>{markers++;};
  chart.update(market,settings,{time:bars[60].time,label:'Event'});
  assert.equal(markers,1);
  f.controls[2].emit('click');
  assert.equal(markers,1);
  chart.destroy();
});

test('live ticks build a provisional candle without touching provider bars, roll over, and yield to finalized history',t=>{
  const f=fixture(t);
  const start=Date.parse('2026-12-10T14:30:00Z');
  const five=n=>Array.from({length:n},(_,i)=>({time:new Date(start+i*300000).toISOString(),open:10000+i,high:10030+i,low:9980+i,close:10010+i,volume:500}));
  const history=five(40);                       // last completed bar opens 17:45Z
  const mkt={symbol:'AAPL',currency:'USD',priceScale:100,priceDecimals:2,bars:history,bars5m:history};
  const set={timeframe:'5m',indicators:{}};
  const chart=f.create(mkt,set);
  const frozen=JSON.stringify(chart.bars);
  const meta=asOf=>({asOf,marketOpen:true});

  // Ticks without metadata keep the previous behaviour: no synthetic candle.
  chart.updateStreamPrice(100.5);
  assert.equal(chart.liveCandle,null);

  chart.updateStreamPrice(101,meta('2026-12-10T17:52:10Z'));
  assert.equal(chart.liveCandle.provisional,true);
  assert.equal(chart.liveCandle.time,'2026-12-10T17:50:00.000Z');
  assert.equal(chart.liveCandle.open,10100);
  chart.updateStreamPrice(102.5,meta('2026-12-10T17:53:00Z'));
  chart.updateStreamPrice(100.2,meta('2026-12-10T17:54:00Z'));
  assert.deepEqual([chart.liveCandle.open,chart.liveCandle.high,chart.liveCandle.low,chart.liveCandle.close],[10100,10250,10020,10020]);
  assert.equal(chart.plot.visible.at(-1),chart.liveCandle);
  assert.equal(JSON.stringify(chart.bars),frozen);
  assert.equal(mkt.bars.length,40);

  // The next five-minute bucket starts a new candle and keeps the closed one on screen.
  chart.updateStreamPrice(101,meta('2026-12-10T17:55:03Z'));
  assert.equal(chart.liveCandle.time,'2026-12-10T17:55:00.000Z');
  assert.equal(chart.livePrev.length,1);
  assert.equal(chart.hasPendingLive(Date.parse('2026-12-10T17:55:04Z')),true);

  // Finalized provider history replaces the provisional candle with no duplicate.
  const final=[...history,{time:'2026-12-10T17:50:00.000Z',open:10100,high:10250,low:10020,close:10020,volume:900}];
  chart.update({...mkt,bars:final,bars5m:final},set);
  assert.equal(chart.livePrev.length,0);
  assert.equal(chart.liveCandle.time,'2026-12-10T17:55:00.000Z');
  assert.equal(chart.bars.length,41);

  // A closed market never shows a synthetic candle.
  chart.updateStreamPrice(101.4,{asOf:'2026-12-10T21:00:00Z',marketOpen:false});
  assert.equal(chart.liveCandle,null);
  chart.destroy();
});

test('deep zoom scales candle bodies proportionally (~80% of pitch) with zero artificial 14px gap and accumulates live trade volume',t=>{
  const f=fixture(t);
  const widths=[];
  f.canvas.getContext().fillRect=(x,y,w)=>{if(w>1&&w!==59)widths.push(w);};
  const chart=f.create();
  chart.count=16;
  chart.userZoomed=true;
  chart.draw();
  const maxBodyWidth=Math.max(...widths);
  assert.ok(maxBodyWidth>=35,`Expected zoomed candle body width >= 35px, got ${maxBodyWidth}`);
  const t0=Date.parse(bars.at(-1).time)+300000;
  chart.updateStreamPrice(106.5,{asOf:new Date(t0+5000).toISOString(),marketOpen:true,tradeSize:1.25});
  chart.updateStreamPrice(106.8,{asOf:new Date(t0+9000).toISOString(),marketOpen:true,tradeSize:2.5});
  assert.equal(chart.liveCandle.volume,3.75);
  chart.destroy();
});

test('setPreviewBracket repaints SL/TP lines immediately on base canvas and Shift+Drag ruler clears cleanly on dismiss',t=>{
  const f=fixture(t);
  const drawnTexts=[];
  const baseCtx=f.canvas.getContext();
  const origFillText=baseCtx.fillText;
  baseCtx.fillText=(txt,...rest)=>{drawnTexts.push(String(txt));return origFillText.call(baseCtx,txt,...rest);};
  const chart=f.create();
  drawnTexts.length=0;
  chart.setPreviewBracket({entry:104.8,sl:104.4,tp:105.1});
  assert.ok(drawnTexts.some(s=>s.startsWith('SL 104.40')),'SL preview level must paint immediately without pan/resize');
  assert.ok(drawnTexts.some(s=>s.startsWith('TP 105.10')),'TP preview level must paint immediately without pan/resize');
  drawnTexts.length=0;
  chart.setPreviewBracket(null);
  assert.ok(!drawnTexts.some(s=>s.startsWith('SL ')||s.startsWith('TP ')),'Clearing preview bracket must remove SL/TP immediately');

  // Shift+Drag Measure Ruler paints onto overlayCtx and clears cleanly even when hoveredBar is null.
  chart.hoveredBar=null;
  chart.measure={id:1,x0:120,y0:100,x1:260,y1:160,locked:true};
  chart.drawCrosshair(false);
  assert.equal(chart._overlayDirty,true);
  const overlayClearBefore=f.stats.overlayDraws;
  chart.measure=null;
  chart.crosshair=null;
  chart.drawCrosshair(false);
  assert.equal(chart._overlayDirty,false);
  assert.equal(f.stats.overlayDraws,overlayClearBefore+1);
  assert.equal(f.canvas.listenerCount(),6);
  chart.destroy();
});
