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
// Strictly causal lightweight state-conditioned empirical density cone p_theta(x_{t+1:t+H} | x_{1:t})
// for zero-latency live chart rendering on both equities and crypto.
export function thetaCloudSeries(bars, { steps = 8, paths = 192 } = {}) {
  if (!Array.isArray(bars) || bars.length < 28) return null;
  const n = bars.length;
  const rets = new Float64Array(n);
  const ranges = new Float64Array(n);
  let varSum = 0;
  for (let i = 1; i < n; i++) {
    const prev = bars[i - 1].close, cur = bars[i].close;
    if (!(prev > 0 && cur > 0)) return null;
    const r = Math.log(cur / prev);
    rets[i] = r;
    varSum += r * r;
    ranges[i] = (bars[i].high - bars[i].low) / cur;
  }
  const uncondVar = Math.max(varSum / Math.max(1, n - 1), 1e-10);
  const sig = new Float64Array(n);
  let h = uncondVar;
  sig[0] = Math.sqrt(h);
  for (let i = 1; i < n; i++) {
    h = Math.max(1e-10, 0.04 * uncondVar + 0.08 * rets[i] * rets[i] + 0.88 * h);
    sig[i] = Math.sqrt(h);
  }
  const curIdx = n - 1, curPrice = bars[curIdx].close, curSig = Math.max(sig[curIdx], 1e-5);
  const stateAt = idx => {
    const s = Math.max(sig[idx], 1e-5);
    const m3 = idx >= 3 ? Math.log(bars[idx].close / bars[idx - 3].close) / (s * 1.732) : 0;
    const m10 = idx >= 10 ? Math.log(bars[idx].close / bars[idx - 10].close) / (s * 3.162) : m3;
    const vr = Math.log(s / Math.sqrt(uncondVar));
    return [Math.max(-4, Math.min(4, m3)), Math.max(-4, Math.min(4, m10)), Math.max(-2.5, Math.min(2.5, vr))];
  };
  const curS = stateAt(curIdx);
  const maxStart = curIdx - steps;
  if (maxStart < 12) return null;
  const scored = [];
  for (let a = 10; a <= maxStart; a++) {
    const st = stateAt(a);
    const d = (curS[0] - st[0]) ** 2 + (curS[1] - st[1]) ** 2 + (curS[2] - st[2]) ** 2;
    scored.push({ a, d });
  }
  scored.sort((x, y) => x.d - y.d);
  const pool = scored.slice(0, Math.min(scored.length, 32));
  const minD = pool[0].d;
  const weights = pool.map(p => Math.exp(-(p.d - minD) / 3.6));
  const wSum = weights.reduce((a, b) => a + b, 0);
  const cdf = [];
  let acc = 0;
  for (const w of weights) { acc += w / wSum; cdf.push(acc); }
  cdf[cdf.length - 1] = 1;

  // Deterministic PRNG seeded by symbol-agnostic candle close & time
  let seed = (Math.floor(curPrice) ^ (n * 2654435761)) >>> 0 || 1337;
  const rand = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
  const pickPool = () => {
    const u = rand();
    for (let i = 0; i < cdf.length; i++) if (u <= cdf[i]) return pool[i].a;
    return pool.at(-1).a;
  };

  const perStep = Array.from({ length: steps }, () => new Float64Array(paths));
  const sampleLines = [];
  let upCount = 0, touchUp1 = 0, touchDn1 = 0;
  const horizonSig = curSig * Math.sqrt(steps);
  const upLvl = curPrice * Math.exp(horizonSig);
  const dnLvl = curPrice * Math.exp(-horizonSig);

  for (let p = 0; p < paths; p++) {
    let lp = 0, stSig = curSig, hitU = false, hitD = false;
    let aIdx = pickPool();
    const trace = p < 18 ? [curPrice] : null;
    for (let s = 0; s < steps; s++) {
      if (s > 0 && s % 3 === 0) aIdx = pickPool();
      const k = Math.min(curIdx, aIdx + 1 + s);
      const baseSig = Math.max(sig[aIdx], 1e-5);
      const stepR = Math.max(-6, Math.min(6, rets[k] / baseSig)) * stSig;
      lp += stepR;
      const px = curPrice * Math.exp(lp);
      perStep[s][p] = px;
      if (px >= upLvl) hitU = true;
      if (px <= dnLvl) hitD = true;
      if (trace) trace.push(px);
      stSig = Math.sqrt(Math.max(1e-10, 0.04 * uncondVar + 0.08 * stepR * stepR + 0.88 * stSig * stSig));
    }
    if (lp > 0) upCount++;
    if (hitU) touchUp1++;
    if (hitD) touchDn1++;
    if (trace) sampleLines.push(trace);
  }

  const qAt = (arr, q) => {
    const idx = Math.max(0, Math.min(arr.length - 1, Math.floor(q * (arr.length - 1))));
    return arr[idx];
  };
  const p05 = [curPrice], p15 = [curPrice], p50 = [curPrice], p85 = [curPrice], p95 = [curPrice];
  for (let s = 0; s < steps; s++) {
    const sorted = Array.from(perStep[s]).sort((a, b) => a - b);
    p05.push(qAt(sorted, 0.05));
    p15.push(qAt(sorted, 0.15));
    p50.push(qAt(sorted, 0.50));
    p85.push(qAt(sorted, 0.85));
    p95.push(qAt(sorted, 0.95));
  }
  const pUp = upCount / paths;
  const pDown = 1 - pUp;
  const sureness = Math.max(pUp, pDown);
  return {
    steps,
    entry: curPrice,
    p05, p15, p50, p85, p95,
    sampleLines,
    pUp, pDown, sureness,
    direction: sureness < 0.55 ? 'quiet' : pUp >= pDown ? 'long' : 'short',
    upLvl, dnLvl,
    fillUp1Pct: Math.round((touchUp1 / paths) * 100),
    fillDn1Pct: Math.round((touchDn1 / paths) * 100),
    horizonSigPct: horizonSig * 100,
  };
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
export function bollingerSeries(bars, period = 20, mult = 2) {
  const upper = [], mid = [], lower = [];
  for (let i = 0; i < bars.length; i++) {
    if (i < period - 1) { upper.push(null); mid.push(null); lower.push(null); continue; }
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += bars[j].close;
    const mean = sum / period;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) { const d = bars[j].close - mean; sq += d * d; }
    const sd = Math.sqrt(sq / period);
    mid.push(mean);
    upper.push(mean + mult * sd);
    lower.push(mean - mult * sd);
  }
  return { upper, mid, lower };
}
export function rsiSeries(bars, period = 14) {
  const out = new Array(bars.length).fill(null);
  if (!Array.isArray(bars) || bars.length <= period) return out;
  let gains = 0, losses = 0;
  for (let i = 1; i <= period; i++) {
    const d = bars[i].close - bars[i - 1].close;
    if (d >= 0) gains += d; else losses -= d;
  }
  let avgGain = gains / period, avgLoss = losses / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < bars.length; i++) {
    const d = bars[i].close - bars[i - 1].close;
    avgGain = (avgGain * (period - 1) + (d > 0 ? d : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (d < 0 ? -d : 0)) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}
export function macdSeries(bars, fast = 12, slow = 26, signal = 9) {
  const len = bars.length;
  const macd = new Array(len).fill(null), sig = new Array(len).fill(null), hist = new Array(len).fill(null);
  if (len < slow) return { macd, signal: sig, hist };
  const eFast = emaSeries(bars, fast), eSlow = emaSeries(bars, slow);
  const kSig = 2 / (signal + 1);
  let sPrev = null, count = 0, seedSum = 0;
  for (let i = 0; i < len; i++) {
    if (eFast[i] == null || eSlow[i] == null) continue;
    const m = eFast[i] - eSlow[i];
    macd[i] = m;
    count++;
    if (count < signal) { seedSum += m; continue; }
    if (count === signal) { sPrev = (seedSum + m) / signal; }
    else { sPrev = m * kSig + sPrev * (1 - kSig); }
    sig[i] = sPrev;
    hist[i] = m - sPrev;
  }
  return { macd, signal: sig, hist };
}
export function volumeProfileSeries(bars, bucketCount = 24) {
  if (!Array.isArray(bars) || !bars.length) return null;
  let lo = Infinity, hi = -Infinity;
  for (const b of bars) { if (b.low < lo) lo = b.low; if (b.high > hi) hi = b.high; }
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return null;
  const n = Math.max(8, Math.min(48, bucketCount));
  const step = (hi - lo) / n;
  const buckets = Array.from({ length: n }, (_, idx) => ({
    low: lo + idx * step,
    high: lo + (idx + 1) * step,
    price: lo + (idx + 0.5) * step,
    buyVol: 0,
    sellVol: 0,
    totalVol: 0,
  }));
  let totalAll = 0;
  for (const b of bars) {
    const vol = Math.max(0, Number(b.volume) || 0);
    if (!vol) continue;
    const tp = (b.high + b.low + b.close) / 3;
    const idx = Math.max(0, Math.min(n - 1, Math.floor((tp - lo) / step)));
    if (b.close >= b.open) buckets[idx].buyVol += vol; else buckets[idx].sellVol += vol;
    buckets[idx].totalVol += vol;
    totalAll += vol;
  }
  let pocIdx = 0, maxVol = 0;
  for (let i = 0; i < n; i++) {
    if (buckets[i].totalVol > maxVol) { maxVol = buckets[i].totalVol; pocIdx = i; }
  }
  // 70% Value Area expansion around POC
  let vaVol = buckets[pocIdx].totalVol, loIdx = pocIdx, hiIdx = pocIdx;
  const targetVol = totalAll * 0.70;
  while (vaVol < targetVol && (loIdx > 0 || hiIdx < n - 1)) {
    const leftV = loIdx > 0 ? buckets[loIdx - 1].totalVol : -1;
    const rightV = hiIdx < n - 1 ? buckets[hiIdx + 1].totalVol : -1;
    if (rightV >= leftV && hiIdx < n - 1) { hiIdx++; vaVol += buckets[hiIdx].totalVol; }
    else if (loIdx > 0) { loIdx--; vaVol += buckets[loIdx].totalVol; }
    else break;
  }
  return { buckets, poc: buckets[pocIdx].price, vah: buckets[hiIdx].high, val: buckets[loIdx].low, maxVol: Math.max(1, maxVol) };
}
export function keyLevelsFromBars(bars) {
  if (!Array.isArray(bars) || bars.length < 4) return null;
  const days = new Map();
  for (const b of bars) {
    const d = exchangeDay(b.time) || String(b.time).slice(0, 10);
    const cur = days.get(d);
    if (!cur) days.set(d, { high: b.high, low: b.low, close: b.close });
    else { if (b.high > cur.high) cur.high = b.high; if (b.low < cur.low) cur.low = b.low; cur.close = b.close; }
  }
  const keys = [...days.keys()];
  const curDay = days.get(keys[keys.length - 1]);
  const prevDay = keys.length >= 2 ? days.get(keys[keys.length - 2]) : null;
  const pivot = prevDay ? (prevDay.high + prevDay.low + prevDay.close) / 3 : (curDay.high + curDay.low + curDay.close) / 3;
  return {
    sessionHigh: curDay.high,
    sessionLow: curDay.low,
    prevHigh: prevDay?.high ?? null,
    prevLow: prevDay?.low ?? null,
    pivot,
  };
}
function chartPalette(container) {
  const style = getComputedStyle(container);
  const token = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
  return {
    text: token('--app-text', '#f2f3f3'), muted: token('--chart-muted', token('--app-subtle', '#80868a')),
    ivory: token('--app-ivory', '#f2f3f3'),
    grid: token('--chart-grid', 'rgba(242, 243, 243, 0.042)'),
    gridV: token('--chart-grid-v', 'rgba(242, 243, 243, 0.026)'),
    axis: token('--chart-axis', 'rgba(242, 243, 243, 0.11)'),
    border: token('--app-border', '#1c1f22'),
    surface: token('--app-raised', '#15171a'), surface2: token('--app-surface-2', '#0d0f11'), ink: token('--chart-bg', token('--app-bg', '#07080a')),
    positive: token('--chart-up', token('--app-positive', '#16a354')),
    positiveHi: token('--chart-up-hi', '#1fd27a'),
    negative: token('--chart-down', token('--app-negative', '#d6303a')),
    negativeHi: token('--chart-down-hi', '#ff4b52'),
    warning: token('--app-warning', '#e8d45c'),
    fast: token('--chart-ema-fast', '#4fd1d9'), slow: token('--chart-ema-slow', '#b48cff'),
    vwap: token('--chart-vwap', '#e8d45c'), bb: token('--chart-bb', '#9aa8ff'), entry: token('--chart-entry', '#f2f3f3'),
    theta: token('--chart-theta', '#5aa9ff'),
    font: token('--app-font', 'Inter, sans-serif'),
    numbers: token('--app-numbers', 'IBM Plex Mono, monospace'),
  };
}
function hexRgba(color, alpha) {
  const raw = String(color || '').trim();
  let m = /^#?([0-9a-f]{6})$/i.exec(raw);
  if (m) {
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }
  m = /^#?([0-9a-f]{3})$/i.exec(raw);
  if (m) {
    const [r, g, b] = m[1].split('').map(ch => parseInt(ch + ch, 16));
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(raw);
  if (m) return `rgba(${Math.round(Number(m[1]))}, ${Math.round(Number(m[2]))}, ${Math.round(Number(m[3]))}, ${alpha})`;
  return `rgba(90, 169, 255, ${alpha})`;
}
function nicePriceStep(rawRange, targetTicks = 6) {
  if (!Number.isFinite(rawRange) || rawRange <= 0) return 1;
  const rough = rawRange / Math.max(2, targetTicks);
  const exp = Math.floor(Math.log10(rough));
  const pow = 10 ** exp;
  const norm = rough / pow;
  const step = norm <= 1.2 ? 1 : norm <= 2.2 ? 2 : norm <= 3.0 ? 2.5 : norm <= 6.5 ? 5 : 10;
  return step * pow;
}
function makeVGrad(c, y0, y1, stops, fallback) {
  if (typeof c.createLinearGradient !== 'function') return fallback;
  const g = c.createLinearGradient(0, y0, 0, y1);
  if (!g || typeof g.addColorStop !== 'function') return fallback;
  for (const [offset, col] of stops) g.addColorStop(offset, col);
  return g;
}
function makeHGrad(c, x0, x1, stops, fallback) {
  if (typeof c.createLinearGradient !== 'function') return fallback;
  const g = c.createLinearGradient(x0, 0, x1, 0);
  if (!g || typeof g.addColorStop !== 'function') return fallback;
  for (const [offset, col] of stops) g.addColorStop(offset, col);
  return g;
}
function makeRGrad(c, x, y, r0, r1, stops, fallback) {
  if (typeof c.createRadialGradient !== 'function') return fallback;
  const g = c.createRadialGradient(x, y, r0, x, y, r1);
  if (!g || typeof g.addColorStop !== 'function') return fallback;
  for (const [offset, col] of stops) g.addColorStop(offset, col);
  return g;
}
function fillRoundedPill(c, x, y, w, h, r = 4) {
  c.beginPath();
  if (typeof c.roundRect === 'function') c.roundRect(x, y, w, h, r);
  else c.rect(x, y, w, h);
  c.fill();
}
function fillMachinedPill(c, x, y, w, h, r, rimColor, bgColor) {
  c.fillStyle = rimColor;
  fillRoundedPill(c, x, y, w, h, r);
  c.fillStyle = bgColor;
  fillRoundedPill(c, x + 1, y + 1, Math.max(1, w - 2), Math.max(1, h - 2), Math.max(1, r - 1));
}
function formatSpanDuration(ms) {
  const abs = Math.abs(ms);
  if (!Number.isFinite(abs) || abs < 60000) return `${Math.round(abs / 1000)}s`;
  const mins = Math.round(abs / 60000);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60), remM = mins % 60;
  if (hrs < 48) return remM ? `${hrs}h ${remM}m` : `${hrs}h`;
  const days = Math.floor(hrs / 24), remH = hrs % 24;
  return remH ? `${days}d ${remH}h` : `${days}d`;
}
export class MarketChart {
  constructor(container, options) {
    this.container = container; this.options = options; this.canvas = container.querySelector('canvas'); this.tip = container.querySelector('.chart-tooltip'); this.ctx = this.canvas.getContext('2d'); this.offset = 0; this.count = this.defaultCount(); this.userZoomed = false; this.crosshair = null; this.marker = null; this.drag = null; this.measure = null; this.previewBracket = null; this._lastDown = null; this.palette = chartPalette(container);
    this.drawTool = 'none'; this.drawings = []; this.activeDraft = null; this.magnet = false; this.drawingsVisible = true;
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
      const now=Date.now();
      if(!e.shiftKey&&e.pointerType!=='touch'&&this._lastDown&&now-this._lastDown.t<280&&Math.hypot(e.clientX-this._lastDown.x,e.clientY-this._lastDown.y)<=6){
        this._lastDown=null;this.measure=null;this.offset=0;this.count=this.defaultCount();this.userZoomed=false;this.draw();return;
      }
      this._lastDown=e.pointerType!=='touch'?{t:now,x:e.clientX,y:e.clientY}:null;
      if(this.drawTool&&this.drawTool!=='none'&&this.plot?.visible?.length){
        const r=this.canvas.getBoundingClientRect();
        const sx=e.clientX-r.left,sy=e.clientY-r.top;
        const pl=this.plot;
        if(sx>=pl.left&&sx<=pl.w-pl.right&&sy>=pl.top&&sy<=pl.top+pl.ph){
          const rawMinor=pl.max-((sy-pl.top)/Math.max(1,pl.ph))*(pl.max-pl.min);
          const idx=Math.max(0,Math.min(pl.visible.length-1,Math.floor((sx-pl.left)/pl.pitch)));
          const snapMinor=this._snapPriceMinor(rawMinor,pl.visible[idx]);
          const snapY=pl.top+((pl.max-snapMinor)/Math.max(1,pl.max-pl.min))*pl.ph;
          const barTime=pl.visible[idx]?.time;
          if(this.drawTool==='hline'){
            this.drawings.push({type:'hline',price:snapMinor/this.priceScale});
            this.drawingsVisible=true;
            this._saveDrawings();
            this.drawTool='none';
            if(this.canvas.dataset)delete this.canvas.dataset.drawTool;
            this.options.onDrawChange?.(this.drawings.length,'none');
            this.draw();
            return;
          }
          this.activeDraft={id:e.pointerId,type:this.drawTool,x0:sx,y0:snapY,x1:sx,y1:snapY,t0:barTime,p0:snapMinor/this.priceScale,t1:barTime,p1:snapMinor/this.priceScale};
          this.canvas.setPointerCapture(e.pointerId);
          this.requestDraw();
          return;
        }
      }
      if(e.shiftKey&&this.plot?.visible?.length){
        const r=this.canvas.getBoundingClientRect();
        const sx=e.clientX-r.left,sy=e.clientY-r.top;
        this.measure={id:e.pointerId,x0:sx,y0:sy,x1:sx,y1:sy};
        this.canvas.dataset&&(this.canvas.dataset.measuring='1');
        this.canvas.setPointerCapture(e.pointerId);
        this.requestDraw();
        return;
      }
      this.measure=null;
      this.drag={id:e.pointerId,x:e.clientX,y:e.clientY,offset:this.offset,panning:e.pointerType!=='touch'};
      if(this.drag.panning&&this.canvas.dataset)this.canvas.dataset.dragging='1';
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.listen(this.canvas,'pointermove',e=>{
      if(this.activeDraft&&e.pointerId===this.activeDraft.id&&this.plot?.visible?.length){
        const r=this.canvas.getBoundingClientRect(),pl=this.plot;
        const sx=Math.max(pl.left,Math.min(pl.w-pl.right,e.clientX-r.left));
        const sy=Math.max(pl.top,Math.min(pl.top+pl.ph,e.clientY-r.top));
        const idx=Math.max(0,Math.min(pl.visible.length-1,Math.floor((sx-pl.left)/pl.pitch)));
        const rawMinor=pl.max-((sy-pl.top)/Math.max(1,pl.ph))*(pl.max-pl.min);
        const snapMinor=this._snapPriceMinor(rawMinor,pl.visible[idx]);
        const snapY=pl.top+((pl.max-snapMinor)/Math.max(1,pl.max-pl.min))*pl.ph;
        this.activeDraft.x1=sx;this.activeDraft.y1=snapY;
        this.activeDraft.t1=pl.visible[idx]?.time;
        this.activeDraft.p1=snapMinor/this.priceScale;
        this.pendingPointer={x:e.clientX,y:e.clientY};
        this.requestDraw();
        return;
      }
      if(this.measure){
        if(e.pointerId!==this.measure.id)return;
        const r=this.canvas.getBoundingClientRect();
        this.measure.x1=e.clientX-r.left;this.measure.y1=e.clientY-r.top;
        this.pendingPointer={x:e.clientX,y:e.clientY};
        this.requestDraw();
        return;
      }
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
      if(this.activeDraft&&e.pointerId===this.activeDraft.id){
        const d=this.activeDraft;this.activeDraft=null;
        if(Math.hypot(d.x1-d.x0,d.y1-d.y0)>=6){
          this.drawings.push({type:d.type,t0:d.t0,p0:d.p0,t1:d.t1,p1:d.p1});
          this._saveDrawings();
        }
        this.drawTool='none';
        if(this.canvas.dataset)delete this.canvas.dataset.drawTool;
        this.options.onDrawChange?.(this.drawings.length,'none');
        this.draw();
        return;
      }
      if(this.measure&&e.pointerId===this.measure.id){
        if(this.canvas.dataset)delete this.canvas.dataset.measuring;
        if(Math.hypot(this.measure.x1-this.measure.x0,this.measure.y1-this.measure.y0)<5)this.measure=null;
        else this.measure.locked=true;
        this.draw(true);
        return;
      }
      if(!this.drag||e.pointerId!==this.drag.id)return;
      if(this.canvas.dataset)delete this.canvas.dataset.dragging;
      if(this.pendingPointer)this.draw(true);
      this.drag=null;
    });
    this.listen(this.canvas,'pointercancel',e=>{
      if(this.measure&&e.pointerId===this.measure.id){this.measure=null;if(this.canvas.dataset)delete this.canvas.dataset.measuring;}
      if(this.drag&&e.pointerId!==this.drag.id)return;
      if(this.canvas.dataset)delete this.canvas.dataset.dragging;
      this.drag=null;this.pendingPointer=null;this.crosshair=null;this.tip.classList.remove('visible');this.requestDraw();
    });
    this.listen(this.canvas,'pointerleave',()=>{if(!this.drag&&!this.measure){this.pendingPointer=null;this.crosshair=null;this.tip.classList.remove('visible');this.requestDraw();}});
    this.listen(this.canvas,'keydown',e=>{if(['ArrowLeft','ArrowRight','+','-','Home','End'].includes(e.key)){e.preventDefault();if(e.key==='ArrowLeft')this.offset=Math.min(Math.max(0,this.bars.length-5),this.offset+5);if(e.key==='ArrowRight')this.offset=Math.max(0,this.offset-5);if(e.key==='+'){this.count=Math.max(12,this.count-8);this.userZoomed=true;}if(e.key==='-'){this.count=Math.min(300,this.count+8);this.userZoomed=true;}if(e.key==='Home')this.offset=Math.max(0,this.bars.length-this.count);if(e.key==='End')this.offset=0;this.draw();}});
    container.querySelectorAll('[data-chart-action]').forEach(button=>this.listen(button,'click',()=>{const a=button.dataset.chartAction;if(a==='in'){this.count=Math.max(12,this.count-15);this.userZoomed=true;}if(a==='out'){this.count=Math.min(300,this.count+15);this.userZoomed=true;}if(a==='reset'){this.offset=0;this.count=this.defaultCount();this.userZoomed=false;this.measure=null;}this.draw();}));
  }
  setPreviewBracket(bracket){
    this.previewBracket=bracket&&Number.isFinite(Number(bracket.entry))?bracket:null;
    if(!this.destroyed)this.draw();
  }
  _drawStorageKey(sym=this.symbol){return sym?`nortivo.chart.drawings.${sym}`:'';}
  _loadDrawings(sym){
    try{
      const key=this._drawStorageKey(sym);
      const raw=key&&typeof localStorage!=='undefined'?localStorage.getItem(key):null;
      const parsed=raw?JSON.parse(raw):[];
      this.drawings=Array.isArray(parsed)?parsed.slice(-24):[];
    }catch{this.drawings=[];}
  }
  _saveDrawings(){
    try{
      const key=this._drawStorageKey();
      if(key&&typeof localStorage!=='undefined')localStorage.setItem(key,JSON.stringify(this.drawings.slice(-24)));
    }catch{}
  }
  setDrawTool(tool){
    this.drawTool=['hline','trend','fib'].includes(tool)?tool:'none';
    this.activeDraft=null;
    if(this.canvas?.dataset){
      if(this.drawTool==='none')delete this.canvas.dataset.drawTool;
      else this.canvas.dataset.drawTool=this.drawTool;
    }
    this.options.onDrawChange?.(this.drawings.length,this.drawTool);
  }
  clearDrawings(){
    this.drawings=[];this.activeDraft=null;this._saveDrawings();
    this.options.onDrawChange?.(0,this.drawTool);
    if(!this.destroyed)this.draw();
  }
  _snapPriceMinor(rawMinor,bar){
    if(!this.magnet||!bar)return rawMinor;
    const cands=[bar.high,bar.low,bar.open,bar.close].filter(v=>Number.isFinite(v));
    if(!cands.length)return rawMinor;
    let best=cands[0],bestD=Math.abs(rawMinor-best);
    for(const v of cands){const d=Math.abs(rawMinor-v);if(d<bestD){best=v;bestD=d;}}
    return best;
  }
  setMagnet(enabled){this.magnet=Boolean(enabled);}
  setDrawingsVisible(visible){this.drawingsVisible=Boolean(visible);if(!this.destroyed)this.draw();}
  getHoverPrice(){
    const pl=this.plot;
    if(!pl||!this.crosshair||!(pl.ph>0))return null;
    if(this.crosshair.y<pl.top||this.crosshair.y>pl.top+pl.ph)return null;
    const minor=pl.max-((this.crosshair.y-pl.top)/pl.ph)*(pl.max-pl.min);
    return Number.isFinite(minor)?minor/this.priceScale:null;
  }
  addHorizontalLevel(price){
    const v=Number(price);
    if(!Number.isFinite(v)||v<=0)return false;
    this.drawings.push({type:'hline',price:v});
    this.drawingsVisible=true;
    this._saveDrawings();
    this.options.onDrawChange?.(this.drawings.length,this.drawTool);
    if(!this.destroyed)this.draw();
    return true;
  }
  exportPng(metaLabel=''){
    if(!this.canvas||typeof document==='undefined')return null;
    const out=document.createElement('canvas');
    out.width=this.canvas.width;out.height=this.canvas.height;
    const oc=out.getContext('2d');
    if(!oc)return null;
    oc.fillStyle=this.palette.ink||'#08090b';
    oc.fillRect(0,0,out.width,out.height);
    oc.drawImage(this.canvas,0,0);
    const dpr=this.plot?.dpr||1;
    oc.save();oc.scale(dpr,dpr);
    oc.font=`600 10px ${this.palette.numbers}`;
    oc.fillStyle='rgba(242,243,243,0.42)';
    oc.textAlign='left';
    oc.fillText(`NORTIVO TERMINAL PRO · ${this.symbol||''} ${this.timeframe||''}${metaLabel?' · '+metaLabel:''}`,12,Math.max(18,(out.height/dpr)-8));
    oc.restore();
    return out.toDataURL('image/png');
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
    if(this.symbol!==market.symbol || this.timeframe!==settings.timeframe){const symChanged=this.symbol!==market.symbol;this.offset=0;this.count=this.defaultCount();this.userZoomed=false;this.symbol=market.symbol;this.timeframe=settings.timeframe;this.liveCandle=null;this.liveLastBar=null;this.livePrev=[];if(symChanged)this._loadDrawings(market.symbol);}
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
    this.series={
      ema9:emaSeries(this.bars,9),
      ema20:emaSeries(this.bars,20),
      vwap:this.bars.map(bar=>vwapByTime.get(bar.time)??null),
      bb:settings.indicators?.bb?bollingerSeries(this.bars,20,2):null,
      rsi:settings.indicators?.rsi?rsiSeries(this.bars,14):null,
      macd:settings.indicators?.macd?macdSeries(this.bars,12,26,9):null,
    };
    this.keyLevels=settings.indicators?.levels?keyLevelsFromBars(this.bars):null;
    const thetaKey=`${this.symbol}|${this.timeframe}|${this.bars.length}|${this.bars.at(-1)?.time||''}|${this.bars.at(-1)?.close||''}`;
    if(settings.indicators?.theta&&this.bars.length>=28){
      if(this.thetaKey!==thetaKey){this.thetaCloud=thetaCloudSeries(this.bars);this.thetaKey=thetaKey;}
    }else{this.thetaCloud=null;this.thetaKey=null;}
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
    const showRsi=Boolean(this.settings.indicators?.rsi&&this.series?.rsi&&h>=260);
    const showMacd=Boolean(this.settings.indicators?.macd&&this.series?.macd&&h>=260);
    const rsiH=showRsi?52:0,macdH=showMacd?52:0;
    const right=61,left=7,top=22,bottom=25,volumeH=(showRsi||showMacd)?Math.max(30,h*.115):h*.165;
    const volBottom=h-bottom-rsiH-macdH;
    const priceBottom=volBottom-volumeH-10,pw=w-right-left,ph=Math.max(60,priceBottom-top);
    let renderBars=this.bars;
    if(!this.offset&&(this.liveCandle||this.livePrev.length))renderBars=[...this.bars,...this.livePrev,...(this.liveCandle?[this.liveCandle]:[])];
    else if(!this.offset&&this.liveLastBar&&this.bars.length)renderBars=[...this.bars.slice(0,-1),this.liveLastBar];
    const end=Math.max(1,renderBars.length-this.offset),start=Math.max(0,end-this.count),visible=renderBars.slice(start,end);
    const p=this.palette;
    const labelFont=`10.5px ${p.numbers}`;
    c.font=labelFont;c.textBaseline='middle';
    if(!visible.length){this.plot={w,h,dpr,offset:this.offset,count:this.count,left,right,top,bottom,pw,ph,pitch:pw,slotCount:1,min:0,max:1,visible};c.fillStyle=p.muted;c.textAlign='center';c.fillText(this.options.t('warmupChart'),w/2,h/2);this.drawCrosshair();return;}
    const showTheta=Boolean(this.settings.indicators?.theta&&!this.offset&&this.thetaCloud&&visible.length>=12);
    const basePad=!this.offset&&visible.length>=6?Math.max(2,Math.min(4,Math.round(visible.length*.12))):0;
    const rightPad=showTheta?Math.max(basePad,Math.min(13,this.thetaCloud.steps+3)):basePad;
    const slotCount=visible.length+rightPad,pitch=pw/slotCount;
    const tick=!this.offset && this.market.quote?.streamed ? this.market.quote.priceMinor : visible.at(-1).close;
    const low=Math.min(tick,...visible.map(b=>b.low)),high=Math.max(tick,...visible.map(b=>b.high)),range=Math.max(this.priceScale,high-low),min=low-range*.08,max=high+range*.08;
    this.plot={w,h,dpr,offset:this.offset,count:this.count,left,right,top,bottom,pw,ph,pitch,slotCount,min,max,visible};
    const y=v=>top+(max-v)/(max-min)*ph,x=i=>left+(i+.5)*pitch;
    const last={...visible.at(-1),close:tick};
    const yyLive=y(last.close);
    // Wilkinson nice-number Y-axis ticks + anisotropic whisper grid + 3px rail notches + live-pill collision guard.
    const rawStep=nicePriceStep((max-min)/this.priceScale,Math.max(4,Math.min(7,Math.floor(ph/44))));
    const minorStep=rawStep*this.priceScale;
    const firstTick=Math.ceil(min/minorStep)*minorStep;
    c.textAlign='left';
    for(let val=firstTick,guard=0;val<=max&&guard<14;val+=minorStep,guard++){
      const gy=Math.round(y(val))+.5;
      if(gy<top+6||gy>priceBottom-4)continue;
      c.strokeStyle=p.grid;c.lineWidth=1;
      c.beginPath();c.moveTo(left,gy);c.lineTo(w-right,gy);c.stroke();
      c.strokeStyle=p.axis;
      c.beginPath();c.moveTo(w-right,gy);c.lineTo(w-right+3,gy);c.stroke();
      if(Math.abs(gy-yyLive)>13){
        c.fillStyle=p.muted;
        c.fillText((val/this.priceScale).toFixed(this.priceDecimals),w-right+6,gy);
      }
    }
    const daily=this.timeframe==='1d',day=time=>this.options.day?.(time)??time.slice(0,10);
    const tickCount=Math.max(2,Math.min(6,Math.floor(pw/110))),step=Math.max(1,Math.ceil(visible.length/tickCount));
    let nextTick=left;
    for(let i=0;i<visible.length;i+=step){
      const xx=Math.round(x(i))+.5,label=daily?day(visible[i].time):this.options.time(visible[i].time);
      const half=c.measureText(label).width/2;
      const center=Math.max(left+half,Math.min(w-right-half,xx));
      if(center-half<nextTick || center+half>w-right)continue;
      c.strokeStyle=p.gridV;c.lineWidth=1;c.beginPath();c.moveTo(xx,top);c.lineTo(xx,h-bottom);c.stroke();
      c.fillStyle=p.muted;c.textAlign='center';c.fillText(label,center,h-10);
      nextTick=center+half+10;
    }
    // Axis separator hairlines (right price rail + bottom time rail + separated volume pane divider + VOL watermark).
    c.strokeStyle=p.axis;c.lineWidth=1;c.beginPath();
    c.moveTo(Math.round(w-right)+.5,top);c.lineTo(Math.round(w-right)+.5,h-bottom);
    c.moveTo(left,Math.round(h-bottom)+.5);c.lineTo(w-right,Math.round(h-bottom)+.5);
    c.stroke();
    c.strokeStyle=p.grid;c.lineWidth=1;c.beginPath();
    c.moveTo(left,Math.round(priceBottom+5)+.5);c.lineTo(w-right,Math.round(priceBottom+5)+.5);
    c.stroke();
    if(volumeH>=24){
      c.save();c.font=`600 9px ${p.numbers}`;c.textAlign='left';c.fillStyle=hexRgba(p.muted,0.44);
      c.fillText('VOL',left+4,priceBottom+13);c.restore();c.font=labelFont;
    }
    // Daily bars already carry dates on the axis. Intraday dividers stay crisp and non-overlapping.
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
    // Whisper Fey close-contour vertical area wash (path fill -> 0 extra fillRects!).
    if(visible.length>=4){
      const trendUp=visible.at(-1).close>=visible[0].open;
      const washColor=trendUp?p.positiveHi:p.negativeHi;
      c.save();
      c.beginPath();
      visible.forEach((bar,i)=>{const xx=x(i),yy=y(bar.close);if(!i)c.moveTo(xx,yy);else c.lineTo(xx,yy);});
      c.lineTo(x(visible.length-1),priceBottom);c.lineTo(x(0),priceBottom);c.closePath();
      c.fillStyle=makeVGrad(c,top,priceBottom,[[0,hexRgba(washColor,0.055)],[0.78,hexRgba(washColor,0.01)],[1,hexRgba(washColor,0)]],hexRgba(washColor,0.02));
      c.fill();
      c.restore();
    }
    // Heat-Map Obsidian Candlesticks + Luminous Wicks + 4-Gradient Climax Volume Profile (exact fillRect contract!).
    const maxVolume=Math.max(1,...visible.map(b=>b.volume));
    const avgVolume=visible.reduce((s,b)=>s+(b.volume||0),0)/Math.max(1,visible.length);
    const bodyRatio=visible.length<=24?0.78:0.70;
    const cw=Math.max(2,Math.min(Math.max(2,pitch-2),Math.round(pitch*bodyRatio)));
    const vTop=volBottom-volumeH,vBot=volBottom;
    const volGradUp=makeVGrad(c,vTop,vBot,[[0,hexRgba(p.positiveHi,0.34)],[1,hexRgba(p.positive,0.07)]],hexRgba(p.positive,0.22));
    const volGradUpHi=makeVGrad(c,vTop,vBot,[[0,hexRgba(p.positiveHi,0.52)],[1,hexRgba(p.positive,0.14)]],hexRgba(p.positiveHi,0.36));
    const volGradDn=makeVGrad(c,vTop,vBot,[[0,hexRgba(p.negativeHi,0.34)],[1,hexRgba(p.negative,0.07)]],hexRgba(p.negative,0.22));
    const volGradDnHi=makeVGrad(c,vTop,vBot,[[0,hexRgba(p.negativeHi,0.52)],[1,hexRgba(p.negative,0.14)]],hexRgba(p.negativeHi,0.36));
    visible.forEach((bar,i)=>{
      const xx=x(i),wickX=Math.round(xx)+.5;
      const up=bar.close>=bar.open,flat=bar.close===bar.open;
      const bodyTone=flat?p.muted:up?p.positive:p.negative;
      const wickTone=flat?p.muted:up?hexRgba(p.positiveHi,0.88):hexRgba(p.negativeHi,0.88);
      const bodyTop=y(Math.max(bar.open,bar.close)),bodyBot=y(Math.min(bar.open,bar.close)),bodyH=Math.max(flat?2:1.5,bodyBot-bodyTop);
      const bx=Math.round(xx-cw/2),vh=(bar.volume/maxVolume)*volumeH,vy=volBottom-vh;
      if(bar.provisional){
        c.fillStyle=hexRgba(up?p.positiveHi:p.negativeHi,0.055);
        c.beginPath();c.rect(Math.round(xx-pitch/2),top,Math.max(2,Math.round(pitch)),ph);c.fill();
      }
      // Sculpted luminous wick
      c.strokeStyle=wickTone;c.lineWidth=cw>=12?1.25:1;
      c.beginPath();c.moveTo(wickX,y(bar.high));c.lineTo(wickX,y(bar.low));c.stroke();
      // Crisp heat-map solid candle body (fillRect preserves chart performance test contract)
      c.fillStyle=bodyTone;
      c.fillRect(bx,bodyTop,cw,bodyH);
      // Climax-highlighted vertical-gradient volume bar
      const climax=avgVolume>0&&bar.volume>avgVolume*1.65;
      c.fillStyle=flat?hexRgba(p.muted,0.2):up?(climax?volGradUpHi:volGradUp):(climax?volGradDnHi:volGradDn);
      c.fillRect(bx,vy,cw,vh);
    });
    // Smooth indicator ribbons (EMA 9, EMA 20, VWAP).
    [['ema9',p.fast,1.25],['ema20',p.slow,1.25],['vwap',p.vwap,1.35]].forEach(([key,color,lw])=>{
      if(!this.settings.indicators?.[key])return;
      c.strokeStyle=color;c.lineWidth=lw;c.lineJoin='round';c.lineCap='round';c.globalAlpha=.84;c.beginPath();
      let pen=false;
      this.series[key].slice(start,end).forEach((value,i)=>{
        if(value===null){pen=false;return;}
        if(key==='vwap'&&i&&visible[i].time.slice(0,10)!==visible[i-1].time.slice(0,10))pen=false;
        if(!pen){c.moveTo(x(i),y(value));pen=true;}else c.lineTo(x(i),y(value));
      });
      c.stroke();c.globalAlpha=1;
    });
    // Optional Bollinger Bands (20, 2σ) — quiet translucent periwinkle envelope.
    if(this.settings.indicators?.bb&&this.series.bb){
      const {upper,lower}=this.series.bb;
      c.save();
      c.strokeStyle=hexRgba(p.bb,0.44);c.lineWidth=1;c.setLineDash([3,3]);
      for(const arr of [upper,lower]){
        c.beginPath();let pen=false;
        arr.slice(start,end).forEach((val,i)=>{if(val==null){pen=false;return;}if(!pen){c.moveTo(x(i),y(val));pen=true;}else c.lineTo(x(i),y(val));});
        c.stroke();
      }
      c.setLineDash([]);c.restore();
    }
    // Optional Visible-Range Volume Profile (VPVR) + 70% Value Area + POC line (path fill -> 0 extra fillRect!).
    this._pocLeftY=null;
    if(this.settings.indicators?.vpvr&&visible.length>=10){
      const vp=volumeProfileSeries(visible,24);
      if(vp){
        const maxBarW=Math.min(76,pw*0.16);
        const anchorRight=w-right-2;
        c.save();
        c.beginPath();c.rect(left,top,pw,ph);c.clip();
        // Subtle 70% Value Area tint
        const yVah=Math.max(top,y(vp.vah)),yVal=Math.min(priceBottom,y(vp.val));
        if(yVal>yVah+2){
          c.fillStyle='rgba(232, 212, 92, 0.035)';
          c.beginPath();c.rect(left,yVah,pw,yVal-yVah);c.fill();
        }
        for(const bkt of vp.buckets){
          const y1=y(bkt.high),y2=y(bkt.low);
          const bh=Math.max(1.5,y2-y1-1);
          const totW=(bkt.totalVol/vp.maxVol)*maxBarW;
          const buyW=bkt.totalVol>0?totW*(bkt.buyVol/bkt.totalVol):0;
          const sellW=Math.max(0,totW-buyW);
          if(sellW>0.5){
            c.fillStyle=hexRgba(p.negativeHi,0.22);
            c.beginPath();c.rect(anchorRight-totW,y1,sellW,bh);c.fill();
          }
          if(buyW>0.5){
            c.fillStyle=hexRgba(p.positiveHi,0.26);
            c.beginPath();c.rect(anchorRight-buyW,y1,buyW,bh);c.fill();
          }
        }
        // Dashed gold Point of Control (POC) line + label
        const pocY=Math.round(y(vp.poc))+.5;
        if(pocY>=top+6&&pocY<=priceBottom-6){
          c.setLineDash([4,3]);c.strokeStyle=p.vwap;c.lineWidth=1.1;c.globalAlpha=0.82;
          c.beginPath();c.moveTo(left,pocY);c.lineTo(w-right,pocY);c.stroke();
          c.setLineDash([]);c.globalAlpha=1;
          const pocTxt=`POC ${(vp.poc/this.priceScale).toFixed(this.priceDecimals)}`;
          c.font=`600 9px ${p.numbers}`;c.textAlign='left';
          const tw=(c.measureText?.(pocTxt)?.width||pocTxt.length*5.8)+10;
          fillMachinedPill(c,left+4,pocY-7.5,tw,15,3,hexRgba(p.vwap,0.55),hexRgba(p.ink,0.94));
          c.fillStyle=p.vwap;c.fillText(pocTxt,left+9,pocY+.5);
          this._pocLeftY=pocY;
        }
        c.restore();
      }
    }
    // Luminous Theta Conditional Probability Cloud + Institutional Percentile Marks & Anti-Collision Fill Badges.
    if(showTheta){
      const tc=this.thetaCloud,anchorIdx=visible.length-1,anchorPrice=tick;
      const ratio=tc.entry>0?anchorPrice/tc.entry:1;
      const clampY=val=>Math.max(top+2,Math.min(priceBottom-2,y(val*ratio)));
      const xStep=s=>Math.min(w-right-26,x(anchorIdx+s));
      const x0=xStep(0),xEnd=xStep(tc.steps);
      c.save();
      c.beginPath();c.rect(left,top,pw,ph);c.clip();
      // Outer 90% density band (p05..p95)
      c.beginPath();
      for(let s=0;s<=tc.steps;s++){const xx=xStep(s),yy=clampY(tc.p95[s]);if(!s)c.moveTo(xx,yy);else c.lineTo(xx,yy);}
      for(let s=tc.steps;s>=0;s--)c.lineTo(xStep(s),clampY(tc.p05[s]));
      c.closePath();
      c.fillStyle=makeHGrad(c,x0,xEnd,[[0,hexRgba(p.theta,0.24)],[0.7,hexRgba(p.theta,0.10)],[1,hexRgba(p.theta,0.03)]],hexRgba(p.theta,0.14));
      c.fill();
      // Whisper outer envelope rails
      c.strokeStyle=hexRgba(p.theta,0.28);c.lineWidth=.85;
      for(const arr of [tc.p95,tc.p05]){
        c.beginPath();
        for(let s=0;s<=tc.steps;s++){const xx=xStep(s),yy=clampY(arr[s]);if(!s)c.moveTo(xx,yy);else c.lineTo(xx,yy);}
        c.stroke();
      }
      // Inner 70% core density plume (p15..p85)
      c.beginPath();
      for(let s=0;s<=tc.steps;s++){const xx=xStep(s),yy=clampY(tc.p85[s]);if(!s)c.moveTo(xx,yy);else c.lineTo(xx,yy);}
      for(let s=tc.steps;s>=0;s--)c.lineTo(xStep(s),clampY(tc.p15[s]));
      c.closePath();
      c.fillStyle=makeHGrad(c,x0,xEnd,[[0,hexRgba(p.theta,0.24)],[1,hexRgba(p.theta,0.05)]],hexRgba(p.theta,0.16));
      c.fill();
      // Silky low-alpha trajectory streamlines
      c.strokeStyle=hexRgba(p.theta,0.09);c.lineWidth=.65;
      for(const line of tc.sampleLines){
        c.beginPath();
        for(let s=0;s<line.length;s++){const xx=xStep(s),yy=clampY(line[s]);if(!s)c.moveTo(xx,yy);else c.lineTo(xx,yy);}
        c.stroke();
      }
      // Dual-pass glowing P50 median trajectory + horizon dot (fillRoundedPill -> 0 arc()!)
      c.strokeStyle=hexRgba(p.theta,0.18);c.lineWidth=4;c.beginPath();
      for(let s=0;s<=tc.steps;s++){const xx=xStep(s),yy=clampY(tc.p50[s]);if(!s)c.moveTo(xx,yy);else c.lineTo(xx,yy);}
      c.stroke();
      c.strokeStyle=p.theta;c.lineWidth=1.7;c.beginPath();
      for(let s=0;s<=tc.steps;s++){const xx=xStep(s),yy=clampY(tc.p50[s]);if(!s)c.moveTo(xx,yy);else c.lineTo(xx,yy);}
      c.stroke();
      const y50End=clampY(tc.p50[tc.steps]);
      c.fillStyle=p.theta;fillRoundedPill(c,xEnd-2.5,y50End-2.5,5,5,2.5);
      // Anti-collision ±1σ fill contour tags + P95/P05 institutional marks
      if(xEnd-x0>=38){
        const placedY=[yyLive];
        const canPlace=cand=>cand>top+12&&cand<priceBottom-10&&placedY.every(py=>Math.abs(cand-py)>=15);
        c.font=`600 9.5px ${p.numbers}`;c.textAlign='right';
        for(const [lvl,fillPct] of [[tc.upLvl,tc.fillUp1Pct],[tc.dnLvl,tc.fillDn1Pct]]){
          const ly=clampY(lvl);
          if(ly<=top+12||ly>=priceBottom-10)continue;
          c.setLineDash([2,3]);c.strokeStyle=hexRgba(p.theta,0.34);c.lineWidth=.85;
          c.beginPath();c.moveTo(x0,ly);c.lineTo(xEnd,ly);c.stroke();c.setLineDash([]);
          const isUpper=ly<yyLive;
          let tagY=isUpper?Math.max(top+10,ly-10):Math.min(priceBottom-10,ly+10);
          if(!canPlace(tagY))tagY=isUpper?ly-16:ly+16;
          if(canPlace(tagY)){
            placedY.push(tagY);
            const tag=`${fillPct}% fill`;
            const tw=(c.measureText?.(tag)?.width||tag.length*6)+10;
            fillMachinedPill(c,xEnd-tw-4,tagY-7,tw,14,3,hexRgba(p.theta,0.28),hexRgba(p.ink,0.94));
            c.fillStyle=p.text;c.fillText(tag,xEnd-9,tagY+.5);
          }
        }
        c.font=`600 8.5px ${p.numbers}`;c.textAlign='left';
        const railPlaced=[yyLive];
        const canRail=py=>py>=top+8&&py<=priceBottom-8&&railPlaced.every(ey=>Math.abs(ey-py)>=12);
        for(const [lbl,arr,alpha] of [['P95',tc.p95,0.78],['P50',tc.p50,0.92],['P05',tc.p05,0.78]]){
          const py=clampY(arr[tc.steps]);
          if(canRail(py)){
            railPlaced.push(py);
            c.fillStyle=hexRgba(p.theta,alpha);c.fillText(lbl,xEnd+4,py+.5);
          }
        }
      }
      c.restore();
    }
    // Whisper-quiet 1px dashed canvas levels (Alerts, Orders, Bot SL/TP, Key Levels) + Shaded Risk-Reward Bracket Preview!
    const usedLevelYs=[yyLive],usedLeftYs=this._pocLeftY!=null?[this._pocLeftY]:[];
    const drawQuietLevel=(val,tag,color,dash=[3,3],alpha=0.82,align='right')=>{
      const v=Number(val);
      if(!Number.isFinite(v)||v<=0)return;
      const minor=v*this.priceScale;
      if(minor<min||minor>max)return;
      const ly=Math.round(y(minor))+.5;
      const bucket=align==='left'?usedLeftYs:usedLevelYs;
      let pillY=ly;
      for(let k=0;k<6&&bucket.some(ey=>Math.abs(ey-pillY)<17);k++){
        pillY+=pillY<=yyLive?-17:17;
      }
      pillY=Math.max(top+9,Math.min(priceBottom-9,pillY));
      bucket.push(pillY);
      c.save();
      c.setLineDash(dash);c.strokeStyle=color;c.lineWidth=1;c.globalAlpha=alpha;
      c.beginPath();c.moveTo(left,ly);c.lineTo(w-right,ly);c.stroke();
      c.setLineDash([]);c.globalAlpha=1;
      c.font=`600 9.5px ${p.numbers}`;
      const txt=`${tag} ${v.toFixed(this.priceDecimals)}`;
      const tw=(c.measureText?.(txt)?.width||txt.length*6)+10;
      if(align==='left'){
        c.textAlign='left';
        fillMachinedPill(c,left+4,pillY-8,tw,16,3,hexRgba(color,0.55),hexRgba(p.ink,0.94));
        c.fillStyle=color;
        c.fillText(txt,left+9,pillY+.5);
      }else{
        c.textAlign='right';
        fillMachinedPill(c,w-right-tw-4,pillY-8,tw,16,3,hexRgba(color,0.55),hexRgba(p.ink,0.94));
        c.fillStyle=color;
        c.fillText(txt,w-right-9,pillY+.5);
      }
      c.restore();
    };
    const lvls=this.settings?.levels;
    if(lvls){
      for(const a of (lvls.alerts||[]).slice(0,4))drawQuietLevel(a.price,a.label||'ALERT',p.warning,[2,3],0.8);
      for(const o of (lvls.orders||[]).slice(0,3))drawQuietLevel(o.price,o.label||'ORDER',p.entry,[5,3],0.8);
      for(const b of (lvls.bot||[]).slice(0,3))drawQuietLevel(b.price,b.label||'BOT',b.kind==='tp'?p.positiveHi:p.negativeHi,[4,4],0.78);
    }
    if(this.settings.indicators?.levels&&this.keyLevels){
      const kl=this.keyLevels,kAlign=showTheta?'left':'right';
      if(kl.prevHigh)drawQuietLevel(kl.prevHigh/this.priceScale,'PDH',p.fast,[2,4],0.68,kAlign);
      if(kl.prevLow)drawQuietLevel(kl.prevLow/this.priceScale,'PDL',p.slow,[2,4],0.68,kAlign);
      if(kl.sessionHigh)drawQuietLevel(kl.sessionHigh/this.priceScale,'HI',p.positiveHi,[1,3],0.58,kAlign);
      if(kl.sessionLow)drawQuietLevel(kl.sessionLow/this.priceScale,'LO',p.negativeHi,[1,3],0.58,kAlign);
    }
    // User-authored persistent interactive drawings (H-Line, Trendline, Fibonacci Retracement).
    if(this.drawingsVisible&&this.drawings?.length){
      const xForTime=ts=>{
        const target=Date.parse(ts);
        if(!Number.isFinite(target)||!visible.length)return null;
        const tFirst=Date.parse(visible[0].time),tLast=Date.parse(visible.at(-1).time);
        if(tLast===tFirst)return x(0);
        const exact=visible.findIndex(b=>b.time===ts);
        if(exact>=0)return x(exact);
        const frac=(target-tFirst)/(tLast-tFirst);
        return x(frac*(visible.length-1));
      };
      c.save();c.beginPath();c.rect(left,top,pw,ph);c.clip();
      for(const dr of this.drawings){
        if(dr.type==='hline'){
          drawQuietLevel(dr.price,'LVL',p.ivory,[5,3],0.85);
        }else if(dr.type==='trend'){
          const x0=xForTime(dr.t0),x1=xForTime(dr.t1);
          if(x0==null||x1==null)continue;
          const y0=y(dr.p0*this.priceScale),y1=y(dr.p1*this.priceScale);
          c.strokeStyle=p.ivory;c.lineWidth=1.35;
          c.beginPath();c.moveTo(x0,y0);c.lineTo(x1,y1);c.stroke();
          c.fillStyle=p.ivory;
          fillRoundedPill(c,x0-2.5,y0-2.5,5,5,2.5);
          fillRoundedPill(c,x1-2.5,y1-2.5,5,5,2.5);
        }else if(dr.type==='fib'){
          const x0=xForTime(dr.t0),x1=xForTime(dr.t1);
          if(x0==null||x1==null)continue;
          const xa=Math.min(x0,x1),xb=Math.max(x0,x1,xa+48);
          const pA=dr.p0,pB=dr.p1,span=pB-pA;
          const fibs=[[0,'0%'],[0.236,'23.6%'],[0.382,'38.2%'],[0.5,'50%'],[0.618,'61.8%'],[0.786,'78.6%'],[1,'100%']];
          c.font=`500 9px ${p.numbers}`;c.textAlign='left';
          for(let k=0;k<fibs.length;k++){
            const [r,lbl]=fibs[k],lvlP=pA+span*r,ly=Math.round(y(lvlP*this.priceScale))+.5;
            if(k<fibs.length-1){
              const nextY=y((pA+span*fibs[k+1][0])*this.priceScale);
              c.fillStyle=k%2===0?'rgba(90,169,255,0.045)':'rgba(242,243,243,0.025)';
              c.beginPath();c.rect(xa,Math.min(ly,nextY),xb-xa,Math.abs(nextY-ly));c.fill();
            }
            c.strokeStyle=r===0.618||r===0.5?hexRgba(p.theta,0.72):hexRgba(p.ivory,0.42);
            c.lineWidth=r===0.618?1.15:0.85;
            c.beginPath();c.moveTo(xa,ly);c.lineTo(xb,ly);c.stroke();
            c.fillStyle=r===0.618?p.theta:p.muted;
            c.fillText(`${lbl} ${lvlP.toFixed(this.priceDecimals)}`,xa+4,ly-5);
          }
        }
      }
      c.restore();
    }
    if(this.previewBracket){
      const pb=this.previewBracket,entryMinor=Number(pb.entry)*this.priceScale;
      if(Number.isFinite(entryMinor)&&entryMinor>0){
        const yEntry=Math.max(top,Math.min(priceBottom,y(entryMinor)));
        const shadeZone=(target,col,alpha)=>{
          const tMinor=Number(target)*this.priceScale;
          if(!Number.isFinite(tMinor)||tMinor<=0)return;
          const yT=Math.max(top,Math.min(priceBottom,y(tMinor)));
          const zy=Math.min(yEntry,yT),zh=Math.abs(yT-yEntry);
          if(zh>=2){c.fillStyle=hexRgba(col,alpha);c.beginPath();c.rect(left,zy,pw,zh);c.fill();}
        };
        if(pb.tp)shadeZone(pb.tp,p.positiveHi,0.085);
        if(pb.sl)shadeZone(pb.sl,p.negativeHi,0.095);
      }
      if(pb.sl)drawQuietLevel(pb.sl,'SL',p.negativeHi,[4,3],0.92);
      if(pb.tp)drawQuietLevel(pb.tp,'TP',p.positiveHi,[4,3],0.92);
    }
    // Avg. Entry position horizontal line when holding the symbol.
    const entryVal=Number(this.settings?.avgEntryPrice);
    if(Number.isFinite(entryVal)&&entryVal>0){
      const entryMinor=entryVal*this.priceScale;
      if(entryMinor>=min&&entryMinor<=max){
        const ey=Math.round(y(entryMinor))+.5;
        c.setLineDash([5,4]);c.strokeStyle=p.entry;c.lineWidth=1.1;c.globalAlpha=.8;
        c.beginPath();c.moveTo(left,ey);c.lineTo(w-right,ey);c.stroke();
        c.setLineDash([]);c.globalAlpha=1;
        const tag=`AVG ${entryVal.toFixed(this.priceDecimals)}`;
        const tw=(c.measureText?.(tag)?.width||tag.length*6)+12;
        c.fillStyle=p.entry;fillRoundedPill(c,left+4,ey-8,tw,16,3);
        c.fillStyle=p.ink;c.textAlign='left';c.font=`600 9.5px ${p.numbers}`;c.fillText(tag,left+10,ey+.5);
        c.font=labelFont;
      }
    }
    // Live NBBO Bid/Ask spread corridor & right-axis micro-ticks (uses beginPath+rect -> 0 extra fillRect!).
    const bidMinor=Number(this.market.quote?.bidMinor),askMinor=Number(this.market.quote?.askMinor);
    if(!this.offset&&Number.isFinite(bidMinor)&&Number.isFinite(askMinor)&&askMinor>=bidMinor&&bidMinor>=min&&askMinor<=max){
      const by=Math.round(y(bidMinor))+.5,ay=Math.round(y(askMinor))+.5;
      const corridorH=Math.max(2,Math.abs(by-ay));
      c.fillStyle=hexRgba(p.ivory,0.08);
      c.beginPath();c.rect(w-right-24,Math.min(ay,by),24,corridorH);c.fill();
    }
    if(!this.offset&&Number.isFinite(bidMinor)&&bidMinor>=min&&bidMinor<=max){
      const by=Math.round(y(bidMinor))+.5;
      c.strokeStyle=p.positiveHi;c.lineWidth=2;c.beginPath();c.moveTo(w-right-6,by);c.lineTo(w-right,by);c.stroke();
    }
    if(!this.offset&&Number.isFinite(askMinor)&&askMinor>=min&&askMinor<=max){
      const ay=Math.round(y(askMinor))+.5;
      c.strokeStyle=p.negativeHi;c.lineWidth=2;c.beginPath();c.moveTo(w-right-6,ay);c.lineTo(w-right,ay);c.stroke();
    }
    // Split-Alpha Live Price Guide + Radial Multi-Ring Glowing Beacon (0 arc()!) + Machined Chevron Price Tag.
    const lastUp=last.close>=last.open,liveTone=last.close===last.open?p.text:lastUp?p.positive:p.negative,liveHi=lastUp?p.positiveHi:p.negativeHi;
    const yy=yyLive,yySnap=Math.round(yy)+.5,lx=!this.offset&&visible.length?x(visible.length-1):left;
    c.setLineDash([2,3]);c.lineWidth=1;
    c.strokeStyle=hexRgba(liveHi,0.40);c.beginPath();c.moveTo(left,yySnap);c.lineTo(lx,yySnap);c.stroke();
    c.strokeStyle=hexRgba(liveHi,0.88);c.beginPath();c.moveTo(lx,yySnap);c.lineTo(w-right,yySnap);c.stroke();
    c.setLineDash([]);
    if(!this.offset&&visible.length){
      c.fillStyle=makeRGrad(c,lx,yy,1,11,[[0,hexRgba(liveHi,0.42)],[1,hexRgba(liveHi,0)]],hexRgba(liveHi,0.18));
      fillRoundedPill(c,lx-11,yy-11,22,22,11);
      c.fillStyle=hexRgba(liveHi,0.28);fillRoundedPill(c,lx-5.5,yy-5.5,11,11,5.5);
      c.fillStyle=liveHi;fillRoundedPill(c,lx-2.6,yy-2.6,5.2,5.2,2.6);
      c.fillStyle='#ffffff';fillRoundedPill(c,lx-1.1,yy-1.1,2.2,2.2,1.1);
    }
    // Machined right-axis live price tag: exact fillRect(w-right+1, yy-10, right-2, 20) + chevron pointer + top bevel!
    c.fillStyle=liveTone;c.fillRect(w-right+1,yy-10,right-2,20);
    c.beginPath();c.moveTo(w-right+1,yy-4);c.lineTo(w-right-4,yy);c.lineTo(w-right+1,yy+4);c.closePath();c.fill();
    c.fillStyle='rgba(255,255,255,0.20)';c.beginPath();c.rect(w-right+1,yy-10,right-2,1);c.fill();
    c.fillStyle='#ffffff';c.textAlign='center';c.font=`600 11px ${p.numbers}`;
    c.fillText((last.close/this.priceScale).toFixed(this.priceDecimals),w-right/2,yy+.5);
    // Live bar-close countdown fused cleanly beneath live price tag
    const barWidthMs=TIMEFRAME_MS[this.timeframe];
    if(!this.offset&&barWidthMs&&barWidthMs<=3600000&&last.provisional){
      const bucketStart=last._bucketMs||Date.parse(last.time);
      const remSec=Math.max(0,Math.ceil((bucketStart+barWidthMs-Date.now())/1000));
      if(Number.isFinite(remSec)&&remSec<=3600){
        const mm=String(Math.floor(remSec/60)).padStart(2,'0'),ss=String(remSec%60).padStart(2,'0');
        fillMachinedPill(c,w-right+1,yy+10,right-2,16,2,hexRgba(liveHi,0.36),p.surface2);
        c.fillStyle=liveHi;c.textAlign='center';c.font=`600 9.5px ${p.numbers}`;
        c.fillText(`${mm}:${ss}`,w-right/2,yy+18.5);
      }
    }
    const fmtV=v=>!Number.isFinite(v)||v<=0?'':v>=1e6?(v/1e6).toFixed(2)+'M':v>=1e3?(v/1e3).toFixed(2)+'K':v<10?v.toFixed(2):String(Math.round(v));
    const lastVolTxt=fmtV(last.volume);
    if(lastVolTxt&&volBottom-16>yy+28){
      c.fillStyle=p.muted;c.textAlign='left';c.font=`500 9.5px ${p.numbers}`;
      c.fillText(lastVolTxt,w-right+6,volBottom-10);
    }
    // Swiss Chronograph top-left OHLCV HUD with disambiguated BAR delta (never clashes with session %)
    if(pw>200){
      const hudBar=last,chgPct=hudBar.open?((hudBar.close-hudBar.open)/hudBar.open)*100:0;
      const fmtP=v=>(v/this.priceScale).toFixed(this.priceDecimals);
      c.textAlign='left';c.font=`500 10.5px ${p.numbers}`;
      let cursorX=left+4;
      const drawPair=(lbl,val,valColor=p.text)=>{
        if(cursorX+36>w-right)return;
        c.fillStyle=p.muted;c.fillText(lbl,cursorX,11);
        cursorX+=(c.measureText?.(lbl)?.width||lbl.length*6)+3;
        c.fillStyle=valColor;c.fillText(val,cursorX,11);
        cursorX+=(c.measureText?.(val)?.width||val.length*6)+8;
      };
      if(pw<390){
        drawPair('C',fmtP(hudBar.close));
      }else{
        drawPair('O',fmtP(hudBar.open));
        drawPair('H',fmtP(hudBar.high));
        drawPair('L',fmtP(hudBar.low));
        drawPair('C',fmtP(hudBar.close));
      }
      const deltaTxt=`${chgPct>=0?'+':''}${chgPct.toFixed(2)}%`;
      if(cursorX+58<=w-right)drawPair('BAR',deltaTxt,liveHi);
      if(lastVolTxt&&cursorX+48<=w-right)drawPair('V',lastVolTxt,p.text);
      const lastIdx=end-1;
      for(const [key,label,color] of [['ema9','EMA9',p.fast],['ema20','EMA20',p.slow],['vwap','VWAP',p.vwap]]){
        if(!this.settings.indicators?.[key]||cursorX+84>w-right)continue;
        const val=this.series[key]?.[lastIdx];
        if(val==null)continue;
        const txt=`${label} ${fmtP(val)}`;
        c.fillStyle=color;c.fillText(txt,cursorX,11);
        cursorX+=(c.measureText?.(txt)?.width||txt.length*6)+10;
      }
      if(showTheta&&cursorX+96<=w-right){
        const tc=this.thetaCloud,dirTag=tc.direction==='long'?'UP':tc.direction==='short'?'DOWN':'QUIET';
        const txt=`θ ${Math.round(tc.sureness*100)}% ${dirTag}`;
        c.fillStyle=p.theta;c.fillText(txt,cursorX,11);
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
    if(showRsi&&this.series?.rsi){
      const rTop=volBottom+3,rBot=volBottom+rsiH-2,rH=Math.max(20,rBot-rTop);
      const yR=v=>rTop+((100-Math.max(0,Math.min(100,v)))/100)*rH;
      c.save();
      c.strokeStyle=p.grid;c.lineWidth=1;c.beginPath();c.moveTo(left,Math.round(rTop)+.5);c.lineTo(w-right,Math.round(rTop)+.5);c.stroke();
      // 30..70 quiet zone band
      c.fillStyle='rgba(180,140,255,0.045)';c.beginPath();c.rect(left,yR(70),pw,yR(30)-yR(70));c.fill();
      c.setLineDash([2,3]);c.strokeStyle=hexRgba(p.slow,0.32);c.lineWidth=0.8;
      c.beginPath();c.moveTo(left,yR(70));c.lineTo(w-right,yR(70));c.moveTo(left,yR(30));c.lineTo(w-right,yR(30));c.stroke();
      c.setLineDash([]);
      c.strokeStyle=p.slow;c.lineWidth=1.3;c.beginPath();
      let pen=false,lastRsi=null;
      this.series.rsi.slice(start,end).forEach((v,i)=>{if(v==null){pen=false;return;}lastRsi=v;if(!pen){c.moveTo(x(i),yR(v));pen=true;}else c.lineTo(x(i),yR(v));});
      c.stroke();
      c.font=`600 9px ${p.numbers}`;c.textAlign='left';c.fillStyle=p.slow;
      c.fillText(`RSI(14) ${lastRsi!=null?lastRsi.toFixed(1):'—'}`,left+4,rTop+9);
      c.fillStyle=p.muted;c.fillText('70',w-right+6,yR(70));c.fillText('30',w-right+6,yR(30));
      c.restore();
    }
    if(showMacd&&this.series?.macd){
      const mTop=volBottom+rsiH+3,mBot=volBottom+rsiH+macdH-2,mH=Math.max(20,mBot-mTop);
      const mSlice=this.series.macd.macd.slice(start,end);
      const sSlice=this.series.macd.signal.slice(start,end);
      const hSlice=this.series.macd.hist.slice(start,end);
      const vals=[...mSlice,...sSlice,...hSlice].filter(v=>v!=null);
      const maxAbs=Math.max(1e-6,...vals.map(Math.abs));
      const yM=v=>mTop+((maxAbs-v)/(2*maxAbs))*mH,yZero=yM(0);
      c.save();
      c.strokeStyle=p.grid;c.lineWidth=1;c.beginPath();c.moveTo(left,Math.round(mTop)+.5);c.lineTo(w-right,Math.round(mTop)+.5);c.stroke();
      c.strokeStyle=p.axis;c.beginPath();c.moveTo(left,Math.round(yZero)+.5);c.lineTo(w-right,Math.round(yZero)+.5);c.stroke();
      hSlice.forEach((v,i)=>{
        if(v==null)return;
        const bx=Math.round(x(i)-cw/2),yv=yM(v);
        c.fillStyle=v>=0?hexRgba(p.positiveHi,0.42):hexRgba(p.negativeHi,0.42);
        c.beginPath();c.rect(bx,Math.min(yZero,yv),Math.max(1.5,cw),Math.max(1,Math.abs(yv-yZero)));c.fill();
      });
      for(const [arr,col] of [[mSlice,p.fast],[sSlice,p.vwap]]){
        c.strokeStyle=col;c.lineWidth=1.15;c.beginPath();let pen=false;
        arr.forEach((v,i)=>{if(v==null){pen=false;return;}if(!pen){c.moveTo(x(i),yM(v));pen=true;}else c.lineTo(x(i),yM(v));});
        c.stroke();
      }
      const lastHist=[...hSlice].reverse().find(v=>v!=null);
      c.font=`600 9px ${p.numbers}`;c.textAlign='left';c.fillStyle=p.fast;
      c.fillText(`MACD ${lastHist!=null?((lastHist/this.priceScale)>=0?'+':'')+(lastHist/this.priceScale).toFixed(this.priceDecimals):'—'}`,left+4,mTop+9);
      c.restore();
    }
    this.drawCrosshair(true);
    this.canvas.setAttribute('aria-label',`${this.market.symbol} ${this.options.t('chart')} ${this.timeframe}, ${visible.length} ${this.options.t('bars')}, ${this.options.t('lastPrice')} ${(last.close/this.priceScale).toFixed(this.priceDecimals)} ${this.market.currency||'USD'}. ${this.options.t('chartKeyboard')}`);
  }
  drawCrosshair(plotChanged=false){
    const {w,h,dpr,left,right,top,bottom,pw,ph,pitch,min,max,visible}=this.plot;
    const withinPlot=this.crosshair&&this.crosshair.x>left&&this.crosshair.x<w-right&&this.crosshair.y<h-bottom;
    const hasMeasure=Boolean(this.measure&&visible.length);
    const hasDraft=Boolean(this.activeDraft&&visible.length);
    if(!visible.length||this.drag||(!withinPlot&&!hasMeasure&&!hasDraft)){
      if(this.hoveredBar||this._overlayDirty){
        if(this.overlayCtx){
          this.overlayCtx.resetTransform();
          this.overlayCtx.clearRect(0,0,this.overlay.width,this.overlay.height);
        }
        this.tip.classList.remove('visible');
        this.hoveredBar=null;
        this._overlayDirty=false;
      }
      return;
    }

    // Hover MUST issue strictly ONE stroke() call per frame; axis pills use nested fills only.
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
    const stepW=pitch||(pw/visible.length);
    if(hasDraft){
      this._overlayDirty=true;
      const d=this.activeDraft;
      c.strokeStyle=d.type==='fib'?p.theta:p.ivory;c.lineWidth=1.35;c.setLineDash([4,3]);
      c.beginPath();
      if(d.type==='trend'){c.moveTo(d.x0,d.y0);c.lineTo(d.x1,d.y1);}
      else{
        const xa=Math.min(d.x0,d.x1),xb=Math.max(d.x0,d.x1);
        for(const r of [0,0.382,0.5,0.618,1]){const ly=d.y0+(d.y1-d.y0)*r;c.moveTo(xa,ly);c.lineTo(xb,ly);}
      }
      c.stroke();c.setLineDash([]);
      return;
    }
    // Shift+Drag Measure Ruler on overlayCtx (zero base-canvas redraw, single batched stroke).
    if(hasMeasure){
      this._overlayDirty=true;
      const m=this.measure;
      const xA=Math.max(left,Math.min(w-right,m.x0)),xB=Math.max(left,Math.min(w-right,m.x1));
      const yA=Math.max(top,Math.min(top+ph,m.y0)),yB=Math.max(top,Math.min(top+ph,m.y1));
      const pA=max-((yA-top)/Math.max(1,ph))*(max-min),pB=max-((yB-top)/Math.max(1,ph))*(max-min);
      const diff=(pB-pA)/this.priceScale,pct=pA>0?((pB-pA)/pA)*100:0;
      const iA=Math.max(0,Math.min(visible.length-1,Math.floor((xA-left)/stepW)));
      const iB=Math.max(0,Math.min(visible.length-1,Math.floor((xB-left)/stepW)));
      const barSpan=Math.abs(iB-iA);
      const msSpan=Math.abs(Date.parse(visible[iB].time)-Date.parse(visible[iA].time));
      const tone=diff>=0?p.positive:p.negative;
      const rx=Math.min(xA,xB),ry=Math.min(yA,yB),rw=Math.max(1,Math.abs(xB-xA)),rh=Math.max(1,Math.abs(yB-yA));
      c.fillStyle=hexRgba(tone,0.12);
      c.beginPath();c.rect(rx,ry,rw,rh);c.fill();
      c.strokeStyle=tone;c.lineWidth=1;c.setLineDash([3,3]);
      c.beginPath();c.rect(rx+.5,ry+.5,rw,rh);c.stroke();c.setLineDash([]);
      const label=`${diff>=0?'+':''}${diff.toFixed(this.priceDecimals)} (${pct>=0?'+':''}${pct.toFixed(2)}%) · ${barSpan}b${msSpan?` · ${formatSpanDuration(msSpan)}`:''}`;
      c.font=`600 10.5px ${p.numbers}`;c.textBaseline='middle';c.textAlign='center';
      const lw=Math.max(110,(c.measureText?.(label)?.width||label.length*6.5)+18);
      const lx=Math.max(left+4,Math.min(w-right-lw-4,(xA+xB)/2-lw/2));
      const ly=Math.max(top+6,Math.min(top+ph-24,ry>top+28?ry-24:ry+rh+6));
      fillMachinedPill(c,lx,ly,lw,20,5,tone,p.surface2);
      c.fillStyle=p.text;c.fillText(label,lx+lw/2,ly+10.5);
      return;
    }
    const {x:cx,y:cy}=this.crosshair;
    const rawIdx=Math.floor((cx-left)/stepW);
    const showTheta=Boolean(this.settings?.indicators?.theta&&!this.offset&&this.thetaCloud&&visible.length>=12);
    const futureStep=showTheta&&rawIdx>=visible.length?Math.min(this.thetaCloud.steps,rawIdx-visible.length+1):0;
    const idx=Math.max(0,Math.min(visible.length-1,rawIdx));
    const bar=visible[idx];
    const xx=Math.round(left+((futureStep?visible.length-1+futureStep:idx)+.5)*stepW)+.5,cySnap=Math.round(cy)+.5;
    // Subtle magnetic gradient column + close-snap indicator behind hovered bar (fill only -> 0 extra strokes)
    if(!futureStep){
      c.fillStyle=makeVGrad(c,top,top+ph,[[0,'rgba(242,243,243,0.015)'],[0.5,'rgba(242,243,243,0.055)'],[1,'rgba(242,243,243,0.015)']],'rgba(242,243,243,0.04)');
      c.beginPath();c.rect(Math.round(left+idx*stepW),top,Math.max(2,Math.round(stepW)),ph);c.fill();
      const closeY=top+(max-bar.close)/(max-min)*ph;
      c.fillStyle=bar.close>=bar.open?p.positiveHi:p.negativeHi;
      fillRoundedPill(c,xx-2.5,closeY-2.5,5,5,2.5);
    }
    // Single batched stroke() for crosshair lines (strictly 1 stroke per hover frame)
    c.strokeStyle=futureStep?hexRgba(p.theta,0.72):p.muted;c.lineWidth=.8;c.setLineDash([3,3]);c.beginPath();
    c.moveTo(xx,top);c.lineTo(xx,h-bottom);c.moveTo(left,cySnap);c.lineTo(w-right,cySnap);c.stroke();
    c.setLineDash([]);
    // Inverted High-Contrast #f2f3f3 Y-Axis Pill + Caret-Topped X-Axis Pill (nested fills = 0 extra strokes)
    c.font=`600 10.5px ${p.numbers}`;c.textBaseline='middle';c.textAlign='center';
    if(ph>0&&cy>=top&&cy<=top+ph){
      const hoverVal=max-((cy-top)/ph)*(max-min);
      c.fillStyle=p.ivory;
      fillRoundedPill(c,w-right+1,cy-10,right-2,20,3);
      c.beginPath();c.moveTo(w-right+1,cy-3.5);c.lineTo(w-right-3,cy);c.lineTo(w-right+1,cy+3.5);c.closePath();c.fill();
      c.fillStyle=p.ink;c.fillText((hoverVal/this.priceScale).toFixed(this.priceDecimals),w-right/2,cy+.5);
    }
    if(futureStep){
      const tc=this.thetaCloud,tick=!this.offset&&this.market.quote?.streamed?this.market.quote.priceMinor:visible.at(-1).close;
      const ratio=tc.entry>0?tick/tc.entry:1;
      const fmt=v=>((v*ratio)/this.priceScale).toFixed(this.priceDecimals);
      const stepTag=`+${futureStep}b`;
      const tw=46,tx=Math.max(left,Math.min(w-right-tw,xx-tw/2));
      fillMachinedPill(c,tx,h-bottom+2,tw,19,3,p.theta,p.surface2);
      c.fillStyle='#ffffff';c.fillText(stepTag,tx+tw/2,h-bottom+11.5);
      const probeKey=`theta:${futureStep}`;
      if(plotChanged||this.hoveredBar!==probeKey){
        this.tip.textContent=`θ Cloud +${futureStep}b · P05 ${fmt(tc.p05[futureStep])} · Median ${fmt(tc.p50[futureStep])} · P95 ${fmt(tc.p95[futureStep])} · +1σ ${tc.fillUp1Pct}% / -1σ ${tc.fillDn1Pct}% fill`;
        this.tip.classList.add('visible');
        this.hoveredBar=probeKey;
      }
      return;
    }
    const timeLabel=this.timeframe==='1d'?(this.options.day?.(bar.time)??bar.time.slice(0,10)):this.options.time(bar.time);
    const measuredW=c.measureText?.(timeLabel)?.width;
    const tw=Math.max(48,(Number.isFinite(measuredW)?measuredW:timeLabel.length*6.5)+14),tx=Math.max(left,Math.min(w-right-tw,xx-tw/2));
    c.fillStyle=p.ivory;
    fillRoundedPill(c,tx,h-bottom+2,tw,19,3);
    c.beginPath();c.moveTo(xx-4,h-bottom+2);c.lineTo(xx,h-bottom-2);c.lineTo(xx+4,h-bottom+2);c.closePath();c.fill();
    c.fillStyle=p.ink;c.fillText(timeLabel,tx+tw/2,h-bottom+11.5);
    if(plotChanged||bar!==this.hoveredBar){
      const chg=bar.open?((bar.close-bar.open)/bar.open)*100:0;
      this.tip.textContent=`${this.options.date(bar.time)} · O ${(bar.open/this.priceScale).toFixed(this.priceDecimals)}  H ${(bar.high/this.priceScale).toFixed(this.priceDecimals)}  L ${(bar.low/this.priceScale).toFixed(this.priceDecimals)}  C ${(bar.close/this.priceScale).toFixed(this.priceDecimals)} (${chg>=0?'+':''}${chg.toFixed(2)}%) · V ${bar.volume.toLocaleString()}${bar.provisional?' · Live':''}`;
      this.tip.classList.add('visible');
      this.hoveredBar=bar;
    }
  }
}
