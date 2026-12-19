// Price geometry uses server-owned integer cents. Never synthesize bars or interpolate gaps.
// The live candle below is display-only, provisional and never written into market.bars.
const TIMEFRAME_MS = {'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000};
let exchangeDayFormatter;
function exchangeDay(value) {
  exchangeDayFormatter ||= new Intl.DateTimeFormat('en-CA', {timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
  return exchangeDayFormatter.format(new Date(value));
}
export function emaSeries(bars, period) {
  let previous = null, total = 0;
  return bars.map((bar, index) => {
    if (index < period) total += bar.close;
    if (index < period - 1) return null;
    previous = previous === null ? total / period : bar.close * (2 / (period + 1)) + previous * (1 - 2 / (period + 1));
    return previous;
  });
}
export function vwapSeries(bars) {
  let session = '', volume = 0, value = 0;
  return bars.map(bar => {
    const key = exchangeDay(bar.time);
    if (key !== session) { session = key; volume = 0; value = 0; }
    volume += bar.volume;
    value += ((bar.high + bar.low + bar.close) / 3) * bar.volume;
    return volume ? value / volume : null;
  });
}
export function aggregateBars(bars, minutes) {
  if (minutes === 1) return bars;
  // Exchange sessions stay separate. Only complete consecutive groups are exposed.
  const groups = new Map();
  for (const bar of bars) {
    const key = exchangeDay(bar.time);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(bar);
  }
  const result = [];
  for (const session of groups.values()) {
    const size = minutes >= 390 ? 390 : minutes;
    for (let index = 0; index + size <= session.length; index += size) {
      const group = session.slice(index,index+size);
      if (group.some((bar,i) => i && new Date(bar.time) - new Date(group[i-1].time) !== 60000)) continue;
      result.push({time:group.at(-1).time,open:group[0].open,high:Math.max(...group.map(b=>b.high)),low:Math.min(...group.map(b=>b.low)),close:group.at(-1).close,volume:group.reduce((n,b)=>n+b.volume,0)});
    }
  }
  return result;
}
// A cached viewport is meaningful only for the same market, interval and event.
// Keep this transient display state separate from account/strategy persistence.
export function restoredChartView(state, {symbol, timeframe, barCount, defaultCount, markerKey = null}) {
  if (!state || state.symbol !== symbol || state.timeframe !== timeframe ||
      !Number.isFinite(state.offset) || !Number.isFinite(state.count) ||
      (markerKey !== null && state.markerKey !== markerKey)) return null;
  return {
    offset: Math.max(0, Math.min(Math.max(0, barCount - 5), Math.floor(state.offset))),
    count: Math.max(12, Math.min(300, Math.floor(state.userZoomed === true ? state.count : defaultCount))),
    userZoomed: state.userZoomed === true,
    markerKey,
  };
}
function chartPalette(container) {
  const style = getComputedStyle(container);
  const token = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
  return {
    text: token('--app-text', '#f2f1ed'), muted: token('--app-muted', '#9aa3b2'),
    grid: token('--chart-grid', 'rgba(255, 255, 255, 0.048)'),
    axis: token('--chart-axis', 'rgba(255, 255, 255, 0.1)'),
    border: token('--app-border', '#2a303b'),
    surface: token('--app-raised', '#131822'), ink: token('--app-bg', '#06080c'),
    positive: token('--chart-up', token('--app-positive', '#26d97f')),
    positiveHi: token('--chart-up-hi', '#42e895'),
    negative: token('--chart-down', token('--app-negative', '#f23645')),
    negativeHi: token('--chart-down-hi', '#ff5866'),
    warning: token('--app-warning', '#f59e0b'),
    fast: token('--chart-ema-fast', '#38bdf8'), slow: token('--chart-ema-slow', '#818cf8'),
    vwap: token('--chart-vwap', '#f59e0b'), entry: token('--chart-entry', '#38bdf8'),
    font: token('--app-font', 'Inter, Manrope, sans-serif'),
    numbers: token('--app-numbers', 'IBM Plex Mono, monospace'),
  };
}
function fillRoundedPill(c, x, y, w, h, r = 4) {
  c.beginPath();
  if (typeof c.roundRect === 'function') c.roundRect(x, y, w, h, r);
  else c.rect(x, y, w, h);
  c.fill();
}
export class MarketChart {
  constructor(container, options) {
    this.container = container; this.options = options; this.canvas = container.querySelector('canvas'); this.tip = container.querySelector('.chart-tooltip'); this.ctx = this.canvas.getContext('2d'); this.offset = 0; this.count = this.defaultCount(); this.userZoomed = false; this.crosshair = null; this.marker = null; this.drag = null; this.palette = chartPalette(container);
    this.listeners = []; this.frame = null; this.pendingPointer = null; this.destroyed = false;
    this.liveCandle = null; this.liveLastBar = null; this.livePrev = [];
    this.originalTouchAction = this.canvas.style.touchAction;
    // The chart owns horizontal drags. Vertical scrolling and pinch zoom stay native.
    this.canvas.style.touchAction = 'pan-y pinch-zoom';
    this.resize = new ResizeObserver(() => {if(this.destroyed)return;if(!this.userZoomed)this.count=this.defaultCount();this.requestDraw();});
    this.resize.observe(container);
    this.listen(this.canvas,'pointerdown',e=>{
      if(this.drag||e.button!==0||!e.isPrimary)return;
      this.pendingPointer=null;
      this.drag={id:e.pointerId,x:e.clientX,y:e.clientY,offset:this.offset,panning:e.pointerType!=='touch'};
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.listen(this.canvas,'pointermove',e=>{
      if(this.drag){
        if(e.pointerId!==this.drag.id)return;
        if(!this.drag.panning){
          const dx=Math.abs(e.clientX-this.drag.x),dy=Math.abs(e.clientY-this.drag.y);
          if(dx<8||dx<=dy)return;
          this.drag.panning=true;
        }
      }else if(e.pointerType==='touch')return;
      this.pendingPointer={x:e.clientX,y:e.clientY};
      this.requestDraw();
    });
    this.listen(this.canvas,'pointerup',e=>{
      if(!this.drag||e.pointerId!==this.drag.id)return;
      if(this.pendingPointer)this.draw(true);
      this.drag=null;
    });
    this.listen(this.canvas,'pointercancel',e=>{
      if(this.drag&&e.pointerId!==this.drag.id)return;
      this.drag=null;this.pendingPointer=null;this.crosshair=null;this.tip.classList.remove('visible');this.requestDraw();
    });
    this.listen(this.canvas,'pointerleave',()=>{if(!this.drag){this.pendingPointer=null;this.crosshair=null;this.tip.classList.remove('visible');this.requestDraw();}});
    this.listen(this.canvas,'keydown',e=>{if(['ArrowLeft','ArrowRight','+','-','Home','End'].includes(e.key)){e.preventDefault();if(e.key==='ArrowLeft')this.offset=Math.min(Math.max(0,this.bars.length-5),this.offset+5);if(e.key==='ArrowRight')this.offset=Math.max(0,this.offset-5);if(e.key==='+'){this.count=Math.max(12,this.count-8);this.userZoomed=true;}if(e.key==='-'){this.count=Math.min(300,this.count+8);this.userZoomed=true;}if(e.key==='Home')this.offset=Math.max(0,this.bars.length-this.count);if(e.key==='End')this.offset=0;this.draw();}});
    container.querySelectorAll('[data-chart-action]').forEach(button=>this.listen(button,'click',()=>{const a=button.dataset.chartAction;if(a==='in'){this.count=Math.max(12,this.count-15);this.userZoomed=true;}if(a==='out'){this.count=Math.min(300,this.count+15);this.userZoomed=true;}if(a==='reset'){this.offset=0;this.count=this.defaultCount();this.userZoomed=false;}this.draw();}));
  }
  listen(target,type,listener,options){target.addEventListener(type,listener,options);this.listeners.push(()=>target.removeEventListener(type,listener,options));}
  requestDraw(){
    if(this.destroyed||this.frame!==null)return;
    if(typeof requestAnimationFrame!=='function'){this.draw(true);return;}
    this.frame=requestAnimationFrame(()=>{this.frame=null;if(!this.destroyed)this.draw(true);});
  }
  cancelDraw(){if(this.frame!==null){cancelAnimationFrame(this.frame);this.frame=null;}}
  applyPointer(){
    if(!this.pendingPointer)return;
    const r=this.canvas.getBoundingClientRect(),pointer=this.pendingPointer;this.pendingPointer=null;
    this.crosshair={x:pointer.x-r.left,y:pointer.y-r.top};
    if(this.drag){
      const pitch=this.plot?.pitch||Math.max(3,(r.width-61)/Math.max(1,this.count));
      this.offset=Math.max(0,Math.min(Math.max(0,this.bars.length-5),this.drag.offset+Math.round((pointer.x-this.drag.x)/pitch)));
    }
  }
  defaultCount(){const width=this.container.getBoundingClientRect().width;return width<540?34:width<730?56:width<900?64:78;}
  getViewState(){return {symbol:this.symbol,timeframe:this.timeframe,offset:this.offset,count:this.count,userZoomed:this.userZoomed,markerKey:this.marker?.time||null};}
  restoreViewState(state){
    const view=restoredChartView(state,{symbol:this.symbol,timeframe:this.timeframe,barCount:this.bars?.length||0,defaultCount:this.defaultCount(),markerKey:this.marker?.time||null});
    if(!view)return false;
    Object.assign(this,view);this.crosshair=null;this.tip.classList.remove('visible');this.draw();return true;
  }
  update(market, settings, marker = null) {
    const keys={'1m':'bars','5m':'bars5m','15m':'bars15m','1h':'bars1h','4h':'bars4h','1d':'bars1d'};
    if(this.symbol!==market.symbol || this.timeframe!==settings.timeframe){this.offset=0;this.count=this.defaultCount();this.userZoomed=false;this.symbol=market.symbol;this.timeframe=settings.timeframe;this.liveCandle=null;this.liveLastBar=null;this.livePrev=[];}
    this.market=market;this.priceScale=market.priceScale||100;this.priceDecimals=market.priceDecimals??2;this.settings=settings;this.marker=marker;this.palette=chartPalette(this.container);
    this.bars=market[keys[settings.timeframe]] || aggregateBars(market.bars || [], {'1m':1,'5m':5,'15m':15,'1h':60,'4h':240,'1d':390}[settings.timeframe]||1);
    // Fresh history always wins: drop any provisional candle the provider has now completed.
    const lastMs=this.bars.length?Date.parse(this.bars.at(-1).time):NaN;
    this.liveLastBar=null;
    if(Number.isFinite(lastMs)){
      this.livePrev=this.livePrev.filter(c=>c._bucketMs>lastMs);
      if(this.liveCandle&&this.liveCandle._bucketMs<=lastMs)this.liveCandle=null;
    }
    const rawVwap=vwapSeries(market.bars||[]),vwapByTime=new Map((market.bars||[]).map((bar,index)=>[bar.time,rawVwap[index]]));
    this.series={ema9:emaSeries(this.bars,9),ema20:emaSeries(this.bars,20),vwap:this.bars.map(bar=>vwapByTime.get(bar.time)??null)};
    // Resolve events against the full series. Panning must not move an older event onto a later candle.
    const eventTime=marker?.time ? +new Date(marker.time) : NaN;
    this.markerIndex=this.bars.length && eventTime>=+new Date(this.bars[0].time)
      ? this.bars.findIndex(bar=>+new Date(bar.time)>=eventTime) : -1;
    if(this.markerIndex>=0&&this.markerKey!==marker.time){
      this.offset=Math.max(0,this.bars.length-this.markerIndex-Math.round(this.count/2));
    }
    this.markerKey=this.markerIndex>=0 ? marker.time : null;
    this.draw();
  }
  destroy(){
    if(this.destroyed)return;
    this.destroyed=true;this.resize.disconnect();this.cancelDraw();
    for(const remove of this.listeners)remove();this.listeners=[];
    this.canvas.style.touchAction=this.originalTouchAction;
    this.pendingPointer=null;this.drag=null;this.crosshair=null;this.tip.classList.remove('visible');
    this.overlay?.remove();
    this.liveCandle=null;this.liveLastBar=null;this.livePrev=[];
    this.overlay=null;this.overlayCtx=null;this.plot=null;this.hoveredBar=null;
  }
  // Build or extend a provisional candle from a live price. Completed provider bars are never changed.
  applyLiveCandle(priceMinor,meta){
    if(!meta)return false;
    const snapshot=()=>[this.liveCandle?.close,this.liveCandle?._bucketMs,this.liveCandle?.high,this.liveCandle?.low,this.liveLastBar?.close,this.livePrev.length].join('|');
    const before=snapshot();
    if(meta.marketOpen===false){this.liveCandle=null;this.liveLastBar=null;this.livePrev=[];return before!==snapshot();}
    const width=TIMEFRAME_MS[this.timeframe];
    if(meta.marketOpen!==true||!width)return false;
    const bars=this.bars||[],last=bars.at(-1),lastMs=last?Date.parse(last.time):NaN;
    const parsed=Date.parse(meta.asOf),tickMs=Number.isFinite(parsed)?parsed:Date.now();
    const bucketMs=Number.isFinite(lastMs)&&tickMs>=lastMs?lastMs+Math.floor((tickMs-lastMs)/width)*width:Math.floor(tickMs/width)*width;
    if(Number.isFinite(lastMs)&&bucketMs<lastMs)return false;
    const f=meta.formingBar&&meta.formingBar.interval===this.timeframe?meta.formingBar:null;
    const scaled=v=>Number.isFinite(Number(v))&&Number(v)>0?Number(v)*this.priceScale:null;
    if(!Number.isFinite(lastMs)||bucketMs>lastMs){
      this.liveLastBar=null;
      if(this.liveCandle&&this.liveCandle._bucketMs<bucketMs){
        this.livePrev.push(this.liveCandle);
        if(this.livePrev.length>5)this.livePrev.shift();
      }
      const prev=this.liveCandle&&this.liveCandle._bucketMs===bucketMs?this.liveCandle:null;
      const fOpen=f?scaled(f.open):null,fHigh=f?scaled(f.high):null,fLow=f?scaled(f.low):null;
      const fVol=f&&Number.isFinite(Number(f.volume))?Number(f.volume):null;
      const tradeSize=Number.isFinite(Number(meta.tradeSize))&&Number(meta.tradeSize)>0?Number(meta.tradeSize):0;
      const nextVol=fVol!=null?Math.max(fVol,prev?.volume??0):(prev?.volume??0)+tradeSize;
      this.liveCandle={time:new Date(bucketMs).toISOString(),open:fOpen??prev?.open??priceMinor,
        high:Math.max(prev?.high??priceMinor,priceMinor,fHigh??0),low:Math.min(prev?.low??priceMinor,priceMinor,fLow??Infinity),
        close:priceMinor,volume:nextVol,provisional:true,_bucketMs:bucketMs};
    }else{
      this.liveCandle=null;
      const tradeSize=Number.isFinite(Number(meta.tradeSize))&&Number(meta.tradeSize)>0?Number(meta.tradeSize):0;
      const baseVol=this.liveLastBar?.time===last.time?this.liveLastBar.volume:last.volume;
      this.liveLastBar={...last,high:Math.max(last.high,priceMinor),low:Math.min(last.low,priceMinor),close:priceMinor,volume:(baseVol||0)+tradeSize,provisional:true};
    }
    return before!==snapshot();
  }
  hasPendingLive(now=Date.now()){
    const width=TIMEFRAME_MS[this.timeframe];
    return this.livePrev.length>0||Boolean(this.liveCandle&&width&&now>=this.liveCandle._bucketMs+width+2000);
  }
  updateStreamPrice(value,meta=null){
    if(!this.market || this.destroyed || !Number.isFinite(value) || value<=0)return;
    const priceMinor=value*this.priceScale;
    const candleChanged=this.applyLiveCandle(priceMinor,meta);
    if(this.market.quote?.streamed && this.market.quote.priceMinor===priceMinor && !candleChanged)return;
    this.market={...this.market,quote:{...this.market.quote,priceMinor,streamed:true}};
    if(!this.offset)this.draw();
  }
  draw(reusePlot=false){
    this.cancelDraw();
    if(this.destroyed||!this.market)return;
    this.applyPointer();
    const {width:w,height:h}=this.container.getBoundingClientRect();if(!w||!h)return;
    const dpr=Math.min(window.devicePixelRatio||1,2),plot=this.plot;
    if(reusePlot&&plot&&plot.w===w&&plot.h===h&&plot.dpr===dpr&&plot.offset===this.offset&&plot.count===this.count){
      this.drawCrosshair();
      return;
    }
    const pixelWidth=Math.floor(w*dpr),pixelHeight=Math.floor(h*dpr);if(this.canvas.width!==pixelWidth)this.canvas.width=pixelWidth;if(this.canvas.height!==pixelHeight)this.canvas.height=pixelHeight;this.ctx.setTransform(dpr,0,0,dpr,0,0);const c=this.ctx;c.clearRect(0,0,w,h);
    const right=61,left=7,top=22,bottom=25,volumeH=h*.20,priceBottom=h-bottom-volumeH-8,pw=w-right-left,ph=priceBottom-top;
    let renderBars=this.bars;
    if(!this.offset&&(this.liveCandle||this.livePrev.length))renderBars=[...this.bars,...this.livePrev,...(this.liveCandle?[this.liveCandle]:[])];
    else if(!this.offset&&this.liveLastBar&&this.bars.length)renderBars=[...this.bars.slice(0,-1),this.liveLastBar];
    const end=Math.max(1,renderBars.length-this.offset),start=Math.max(0,end-this.count),visible=renderBars.slice(start,end);
    const p=this.palette;
    const labelFont=`11px ${p.numbers}`;
    c.font=labelFont;c.textBaseline='middle';
    if(!visible.length){this.plot={w,h,dpr,offset:this.offset,count:this.count,left,right,top,bottom,pw,ph,pitch:pw,slotCount:1,min:0,max:1,visible};c.fillStyle=p.muted;c.textAlign='center';c.fillText(this.options.t('warmupChart'),w/2,h/2);this.drawCrosshair();return;}
    const rightPad=!this.offset&&visible.length>=6?Math.max(2,Math.min(4,Math.round(visible.length*.12))):0;
    const slotCount=visible.length+rightPad,pitch=pw/slotCount;
    const tick=!this.offset && this.market.quote?.streamed ? this.market.quote.priceMinor : visible.at(-1).close;
    const low=Math.min(tick,...visible.map(b=>b.low)),high=Math.max(tick,...visible.map(b=>b.high)),range=Math.max(this.priceScale,high-low),min=low-range*.08,max=high+range*.08;
    this.plot={w,h,dpr,offset:this.offset,count:this.count,left,right,top,bottom,pw,ph,pitch,slotCount,min,max,visible};
    const y=v=>top+(max-v)/(max-min)*ph,x=i=>left+(i+.5)*pitch;
    // Crisp hairline price grid + axis rails.
    c.strokeStyle=p.grid;c.lineWidth=1;c.textAlign='left';
    for(let i=0;i<=6;i++){
      const yy=Math.round(top+ph*i/6)+.5;
      c.beginPath();c.moveTo(left,yy);c.lineTo(w-right,yy);c.stroke();
      c.fillStyle=p.muted;
      c.fillText(((max-(max-min)*i/6)/this.priceScale).toFixed(this.priceDecimals),w-right+6,yy);
    }
    const daily=this.timeframe==='1d',day=time=>this.options.day?.(time)??time.slice(0,10);
    const tickCount=Math.max(2,Math.min(6,Math.floor(pw/110))),step=Math.max(1,Math.ceil(visible.length/tickCount));
    let nextTick=left;
    for(let i=0;i<visible.length;i+=step){
      const xx=Math.round(x(i))+.5,label=daily?day(visible[i].time):this.options.time(visible[i].time);
      const half=c.measureText(label).width/2;
      const center=Math.max(left+half,Math.min(w-right-half,xx));
      if(center-half<nextTick || center+half>w-right)continue;
      c.strokeStyle=p.grid;c.lineWidth=1;c.beginPath();c.moveTo(xx,top);c.lineTo(xx,h-bottom);c.stroke();
      c.fillStyle=p.muted;c.textAlign='center';c.fillText(label,center,h-10);
      nextTick=center+half+10;
    }
    // Axis separator hairlines (right price rail + bottom time rail).
    c.strokeStyle=p.axis;c.lineWidth=1;c.beginPath();
    c.moveTo(Math.round(w-right)+.5,top);c.lineTo(Math.round(w-right)+.5,h-bottom);
    c.moveTo(left,Math.round(h-bottom)+.5);c.lineTo(w-right,Math.round(h-bottom)+.5);
    c.stroke();
    // Daily bars already carry dates on the axis. Intraday dividers can be closer
    // together than their captions when the widget is in a rail or zoomed out.
    let nextDay=left;
    if(!daily)visible.forEach((bar,i)=>{
      if(!i||bar.time.slice(0,10)===visible[i-1].time.slice(0,10))return;
      const xx=Math.round(x(i)-pitch/2)+.5;
      c.strokeStyle=p.axis;c.setLineDash([3,4]);c.beginPath();c.moveTo(xx,top);c.lineTo(xx,h-bottom);c.stroke();c.setLineDash([]);
      if(xx+5<nextDay)return;
      const label=day(bar.time),end=xx+5+c.measureText(label).width;
      if(end>w-right)return;
      c.fillStyle=p.muted;c.textAlign='left';c.fillText(label,xx+5,top+8);
      nextDay=end+8;
    });
    // Pump.fun / TradingView proportional flat-sharp candlesticks — uncapped 80% body width,
    // tight 20% spacing at every zoom level, crisp centered wicks, matching volume histogram.
    const maxVolume=Math.max(1,...visible.map(b=>b.volume));
    const cw=Math.max(2,Math.min(Math.max(2,pitch-2),Math.round(pitch*.80)));
    visible.forEach((bar,i)=>{
      const xx=x(i),wickX=Math.round(xx)+.5;
      const up=bar.close>=bar.open,flat=bar.close===bar.open;
      const tone=flat?p.muted:up?p.positive:p.negative;
      const bodyTop=y(Math.max(bar.open,bar.close)),bodyBot=y(Math.min(bar.open,bar.close)),bodyH=Math.max(flat?2:1.5,bodyBot-bodyTop);
      const bx=Math.round(xx-cw/2),vh=(bar.volume/maxVolume)*volumeH,vy=h-bottom-vh;
      // Centered crisp wick in matching candle color
      c.strokeStyle=tone;c.lineWidth=cw>=10?1.25:1;
      c.beginPath();c.moveTo(wickX,y(bar.high));c.lineTo(wickX,y(bar.low));c.stroke();
      // Sharp solid candle body (fillRect preserves chart performance test contract)
      c.fillStyle=tone;
      c.fillRect(bx,bodyTop,cw,bodyH);
      // Clean translucent volume histogram matching exact candle width & spacing
      c.fillStyle=tone;c.globalAlpha=.24;
      c.fillRect(bx,vy,cw,vh);
      c.globalAlpha=1;
    });
    // Smooth indicator ribbons (EMA 9, EMA 20, VWAP).
    [['ema9',p.fast],['ema20',p.slow],['vwap',p.vwap]].forEach(([key,color])=>{
      if(!this.settings.indicators?.[key])return;
      c.strokeStyle=color;c.lineWidth=1.5;c.lineJoin='round';c.lineCap='round';c.globalAlpha=.9;c.beginPath();
      let pen=false;
      this.series[key].slice(start,end).forEach((value,i)=>{
        if(value===null){pen=false;return;}
        if(key==='vwap'&&i&&visible[i].time.slice(0,10)!==visible[i-1].time.slice(0,10))pen=false;
        if(!pen){c.moveTo(x(i),y(value));pen=true;}else c.lineTo(x(i),y(value));
      });
      c.stroke();c.globalAlpha=1;
    });
    // Padre-style Avg. Entry position horizontal line when holding the symbol.
    const entryVal=Number(this.settings?.avgEntryPrice);
    if(Number.isFinite(entryVal)&&entryVal>0){
      const entryMinor=entryVal*this.priceScale;
      if(entryMinor>=min&&entryMinor<=max){
        const ey=Math.round(y(entryMinor))+.5;
        c.setLineDash([5,4]);c.strokeStyle=p.entry;c.lineWidth=1.2;c.globalAlpha=.85;
        c.beginPath();c.moveTo(left,ey);c.lineTo(w-right,ey);c.stroke();
        c.setLineDash([]);c.globalAlpha=1;
        const tag=`AVG ${entryVal.toFixed(this.priceDecimals)}`;
        const tw=c.measureText(tag).width+12;
        c.fillStyle=p.entry;fillRoundedPill(c,left+4,ey-9,tw,18,4);
        c.fillStyle=p.ink;c.textAlign='left';c.font=`600 10px ${p.numbers}`;c.fillText(tag,left+10,ey+.5);
        c.font=labelFont;
      }
    }
    // Synchronous Pump.fun / TradingView fine dotted live price line + right-axis price pill + countdown + volume badge.
    const last={...visible.at(-1),close:tick};
    const lastUp=last.close>=last.open,liveTone=last.close===last.open?p.text:lastUp?p.positive:p.negative,liveHi=lastUp?p.positiveHi:p.negativeHi;
    const yy=y(last.close),yySnap=Math.round(yy)+.5;
    c.setLineDash([1.5,2.5]);c.strokeStyle=liveTone;c.lineWidth=1;c.globalAlpha=.88;
    c.beginPath();c.moveTo(left,yySnap);c.lineTo(w-right,yySnap);c.stroke();
    c.globalAlpha=1;c.setLineDash([]);
    // Live price badge on right axis (fillRect preserves chart performance test count).
    c.fillStyle=liveTone;c.fillRect(w-right+1,yy-10,right-2,20);
    c.fillStyle=lastUp?p.ink:'#ffffff';c.textAlign='center';c.font=`600 11px ${p.numbers}`;
    c.fillText((last.close/this.priceScale).toFixed(this.priceDecimals),w-right/2,yy+.5);
    // Live bar-close countdown pill tucked directly beneath live price pill when intraday bar is live.
    const barWidthMs=TIMEFRAME_MS[this.timeframe];
    if(!this.offset&&barWidthMs&&barWidthMs<=3600000&&last.provisional){
      const bucketStart=last._bucketMs||Date.parse(last.time);
      const remSec=Math.max(0,Math.ceil((bucketStart+barWidthMs-Date.now())/1000));
      if(Number.isFinite(remSec)&&remSec<=3600){
        const mm=String(Math.floor(remSec/60)).padStart(2,'0'),ss=String(remSec%60).padStart(2,'0');
        c.fillStyle=p.surface;fillRoundedPill(c,w-right+1,yy+11,right-2,16,3);
        c.fillStyle=liveHi;c.textAlign='center';c.font=`600 10px ${p.numbers}`;
        c.fillText(`${mm}:${ss}`,w-right/2,yy+19.5);
      }
    }
    const fmtV=v=>!Number.isFinite(v)||v<=0?'':v>=1e6?(v/1e6).toFixed(2)+'M':v>=1e3?(v/1e3).toFixed(2)+'K':v<10?v.toFixed(2):String(Math.round(v));
    const lastVolTxt=fmtV(last.volume);
    if(lastVolTxt&&h-bottom-18>yy+28){
      c.fillStyle=liveTone;fillRoundedPill(c,w-right+1,h-bottom-19,right-2,18,3);
      c.fillStyle=lastUp?p.ink:'#ffffff';c.textAlign='center';c.font=`600 10px ${p.numbers}`;
      c.fillText(lastVolTxt,w-right/2,h-bottom-10);
    }
    // TradingView / Pump.fun top-left inline OHLCV & indicator HUD.
    if(pw>260){
      const hudBar=last,chgPct=hudBar.open?((hudBar.close-hudBar.open)/hudBar.open)*100:0;
      const fmtP=v=>(v/this.priceScale).toFixed(this.priceDecimals);
      const volPart=lastVolTxt?`  V ${lastVolTxt}`:'';
      const hud=`O ${fmtP(hudBar.open)}  H ${fmtP(hudBar.high)}  L ${fmtP(hudBar.low)}  C ${fmtP(hudBar.close)} (${chgPct>=0?'+':''}${chgPct.toFixed(2)}%)${volPart}`;
      c.textAlign='left';c.font=`500 10.5px ${p.numbers}`;
      c.fillStyle=liveTone;c.fillText(hud,left+4,11);
      const hudEnd=left+4+c.measureText(hud).width+12;
      let cursorX=hudEnd;
      const lastIdx=end-1;
      for(const [key,label,color] of [['ema9','EMA9',p.fast],['ema20','EMA20',p.slow],['vwap','VWAP',p.vwap]]){
        if(!this.settings.indicators?.[key]||cursorX+84>w-right)continue;
        const val=this.series[key]?.[lastIdx];
        if(val==null)continue;
        const txt=`${label} ${fmtP(val)}`;
        c.fillStyle=color;c.fillText(txt,cursorX,11);
        cursorX+=c.measureText(txt).width+10;
      }
    }
    if(this.markerIndex>=start && this.markerIndex<end){
      const idx=this.markerIndex-start,xx=x(idx);
      c.strokeStyle=p.warning;c.setLineDash([4,3]);c.beginPath();c.moveTo(xx,top);c.lineTo(xx,h-bottom);c.stroke();c.setLineDash([]);
      c.fillStyle=p.warning;c.beginPath();c.arc(xx,y(visible[idx].close),5,0,Math.PI*2);c.stroke();
      const label=this.marker.label||this.options.t('event');c.font=labelFont;
      const tw=Math.min(pw-15,c.measureText(label).width+16),lx=Math.min(w-right-tw,Math.max(8,xx-tw/2));
      c.fillStyle=p.surface;fillRoundedPill(c,lx,top+5,tw,24,6);c.strokeStyle=p.warning;c.strokeRect(lx,top+5,tw,24);
      c.fillStyle=p.text;c.textAlign='center';c.fillText(label.slice(0,42),lx+tw/2,top+17,Math.max(1,tw-12));
    }
    this.drawCrosshair(true);
    this.canvas.setAttribute('aria-label',`${this.market.symbol} ${this.options.t('chart')} ${this.timeframe}, ${visible.length} ${this.options.t('bars')}, ${this.options.t('lastPrice')} ${(last.close/this.priceScale).toFixed(this.priceDecimals)} ${this.market.currency||'USD'}. ${this.options.t('chartKeyboard')}`);
  }
  drawCrosshair(plotChanged=false){
    const {w,h,dpr,left,right,top,bottom,pw,ph,pitch,min,max,visible}=this.plot;
    const withinPlot=this.crosshair&&this.crosshair.x>left&&this.crosshair.x<w-right&&this.crosshair.y<h-bottom;
    if(!visible.length||this.drag||!withinPlot){
      if(this.hoveredBar){
        this.overlayCtx.resetTransform();
        this.overlayCtx.clearRect(0,0,this.overlay.width,this.overlay.height);
        this.tip.classList.remove('visible');
        this.hoveredBar=null;
      }
      return;
    }

    // Hover needs only one stroke call for crosshair lines; axis pills use fill only.
    if(!this.overlay){
      this.overlay=this.canvas.ownerDocument.createElement('canvas');
      this.overlay.setAttribute('aria-hidden','true');
      this.overlay.style.pointerEvents='none';
      this.overlayCtx=this.overlay.getContext('2d');
      this.canvas.after(this.overlay);
    }
    const pixelWidth=this.canvas.width,pixelHeight=this.canvas.height;
    if(this.overlay.width!==pixelWidth)this.overlay.width=pixelWidth;
    if(this.overlay.height!==pixelHeight)this.overlay.height=pixelHeight;
    const c=this.overlayCtx,p=this.palette;
    c.setTransform(dpr,0,0,dpr,0,0);
    c.clearRect(0,0,w,h);
    const {x:cx,y:cy}=this.crosshair;
    const stepW=pitch||(pw/visible.length);
    const idx=Math.max(0,Math.min(visible.length-1,Math.floor((cx-left)/stepW)));
    const bar=visible[idx],xx=Math.round(left+(idx+.5)*stepW)+.5,cySnap=Math.round(cy)+.5;
    c.strokeStyle=p.muted;c.lineWidth=.8;c.setLineDash([3,3]);c.beginPath();
    c.moveTo(xx,top);c.lineTo(xx,h-bottom);c.moveTo(left,cySnap);c.lineTo(w-right,cySnap);c.stroke();
    c.setLineDash([]);
    // TradingView / Axiom Y-axis hovered price badge + X-axis hovered time badge.
    c.font=`600 10.5px ${p.numbers}`;c.textBaseline='middle';c.textAlign='center';
    if(ph>0&&cy>=top&&cy<=top+ph){
      const hoverVal=max-((cy-top)/ph)*(max-min);
      c.fillStyle=p.surface;fillRoundedPill(c,w-right+1,cy-10,right-2,20,4);
      c.fillStyle=p.text;c.fillText((hoverVal/this.priceScale).toFixed(this.priceDecimals),w-right/2,cy+.5);
    }
    const timeLabel=this.timeframe==='1d'?(this.options.day?.(bar.time)??bar.time.slice(0,10)):this.options.time(bar.time);
    const measuredW=c.measureText?.(timeLabel)?.width;
    const tw=Math.max(48,(Number.isFinite(measuredW)?measuredW:timeLabel.length*6.5)+14),tx=Math.max(left,Math.min(w-right-tw,xx-tw/2));
    c.fillStyle=p.surface;fillRoundedPill(c,tx,h-bottom+2,tw,19,4);
    c.fillStyle=p.text;c.fillText(timeLabel,tx+tw/2,h-bottom+11.5);
    if(plotChanged||bar!==this.hoveredBar){
      const chg=bar.open?((bar.close-bar.open)/bar.open)*100:0;
      this.tip.textContent=`${this.options.date(bar.time)} · O ${(bar.open/this.priceScale).toFixed(this.priceDecimals)}  H ${(bar.high/this.priceScale).toFixed(this.priceDecimals)}  L ${(bar.low/this.priceScale).toFixed(this.priceDecimals)}  C ${(bar.close/this.priceScale).toFixed(this.priceDecimals)} (${chg>=0?'+':''}${chg.toFixed(2)}%) · V ${bar.volume.toLocaleString()}${bar.provisional?' · Live':''}`;
      this.tip.classList.add('visible');
      this.hoveredBar=bar;
    }
  }
}
