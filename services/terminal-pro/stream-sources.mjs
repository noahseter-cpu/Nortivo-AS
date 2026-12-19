import WebSocket from 'ws';
import { readTencentQuoteBatch, tencentUsSymbol } from '../../netlify/research/tencent-quote.mjs';
import { usMarketSession } from '../../netlify/research/us-market-session.mjs';
import { VENUES } from '../../netlify/product/providers-data.mjs';
import { decimal, NORTIVO_ENGINE_NAME } from '../../netlify/product/providers-core.mjs';
import { yahooSymbol } from '../../netlify/product/nortivo-engine.mjs';
import { createLiveBarAggregator } from './live-bar-builder.mjs';

const ENGINE_YAHOO_EXCHANGES = Object.freeze({
  XNAS: new Set(['NMS', 'NGM', 'NCM', 'NAS']),
  XNYS: new Set(['NYQ']),
  ARCX: new Set(['PCX', 'ASE']),
  BATS: new Set(['BTS', 'BATS']),
});

function attachOptionalL1(target, q, bookAt) {
  const fields = ['open', 'dayHigh', 'dayLow', 'volume', 'turnover', 'turnoverRate', 'amplitudePct', 'vwap', 'bid', 'bidSize', 'ask', 'askSize', 'spreadBps'];
  for (const field of fields) {
    if (q[field] !== undefined && q[field] !== null) target[field] = q[field];
  }
  if (q.bid !== undefined && q.bid !== null && q.ask !== undefined && q.ask !== null && Number.isSafeInteger(bookAt)) {
    target.bookAt = bookAt;
  }
  return target;
}

// First-party Nortivo's Engine V4 quote relay source.
// Primary: batched 1s Tencent L1 feed (up to 50 symbols per HTTP call) with
// full microstructure fields + deterministic live forming bars.
// Automatic failover: Yahoo v8 Chart (bounded concurrency up to 12) for any
// missing/rejected ticker or during Tencent 429/network cooldowns.
export function nortivoEngineSource({ publish, status, fetcher = fetch, clock = Date.now, session = usMarketSession }) {
  let pending, next = 0, failures = 0, stopped = false, blocked, tencentBlockedUntil = 0;
  const channels = new Map();
  const bars = createLiveBarAggregator({ intervals: ['1m', '5m', '15m'] });
  const backoff = n => Math.min(60000, 1000 * 2 ** Math.min(6, n));
  function notify(channel, state, until) {
    if (channel.state === state) return;
    channel.state = state;
    status(channel.item.id, state, until);
  }
  function enrichPoint(channel, basePoint, at, cumulativeVolume) {
    const prevVol = channel.lastVolume;
    const volNum = Number.isFinite(Number(cumulativeVolume)) && Number(cumulativeVolume) >= 0 ? Number(cumulativeVolume) : null;
    const deltaVolume = volNum !== null && prevVol !== null && volNum >= prevVol ? volNum - prevVol : 0;
    if (volNum !== null) channel.lastVolume = volNum;
    const agg = bars.ingest(channel.item.id, { price: Number(basePoint.price), size: deltaVolume, at });
    if (agg) {
      basePoint.tickDirection = agg.tickDirection;
      if (agg.forming['1m']) basePoint.formingBar = agg.forming['1m'];
    }
    return basePoint;
  }
  async function fetchOneYahoo(item, signal) {
    const sym = yahooSymbol(item.symbol);
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=5d&interval=1d`;
    const res = await fetcher(url, {
      method: 'GET',
      headers: { 'User-Agent': 'NortivoEngine/1.0 (+https://nortivo.no; support@nortivo.no)', Accept: 'application/json' },
      redirect: 'error',
      signal,
    });
    if (res.status === 429) {
      try { await res.body?.cancel?.(); } catch {}
      const err = new Error('Rate limited'); err.status = 429; err.retryAfter = res.headers?.get?.('retry-after'); throw err;
    }
    if (!res.ok) {
      try { await res.body?.cancel?.(); } catch {}
      throw new Error(`HTTP ${res.status}`);
    }
    const json = await res.json();
    const entry = json?.chart?.result?.[0];
    const meta = entry?.meta;
    if (!meta || String(meta.symbol || '').toUpperCase() !== sym || meta.currency !== 'USD') return null;
    if (meta.exchangeName && !ENGINE_YAHOO_EXCHANGES[item.venue]?.has(String(meta.exchangeName).toUpperCase())) return null;
    const price = decimal(String(Number(meta.regularMarketPrice).toFixed(8)).replace(/\.?0+$/, ''));
    const marketTime = Number(meta.regularMarketTime);
    if (!price || !Number.isSafeInteger(marketTime)) return null;
    const closes = entry?.indicators?.quote?.[0]?.close || [];
    const validCloses = closes.filter(v => Number.isFinite(v) && v > 0);
    const prevRaw = Number.isFinite(meta.regularMarketPreviousClose) && meta.regularMarketPreviousClose > 0
      ? meta.regularMarketPreviousClose
      : validCloses.length >= 2 ? validCloses.at(-2) : null;
    const previousClose = prevRaw ? decimal(String(Number(prevRaw).toFixed(8)).replace(/\.?0+$/, '')) : null;
    const changePercent = previousClose ? (Number(price) - Number(previousClose)) * 100 / Number(previousClose) : null;
    const point = {
      price,
      previousClose,
      changePercent,
      at: marketTime * 1000,
      receivedAt: new Date(clock()).toISOString(),
      source: NORTIVO_ENGINE_NAME,
    };
    if (Number.isFinite(meta.regularMarketOpen) && meta.regularMarketOpen > 0) point.open = meta.regularMarketOpen;
    if (Number.isFinite(meta.regularMarketDayHigh) && meta.regularMarketDayHigh > 0) point.dayHigh = meta.regularMarketDayHigh;
    if (Number.isFinite(meta.regularMarketDayLow) && meta.regularMarketDayLow > 0) point.dayLow = meta.regularMarketDayLow;
    if (Number.isFinite(meta.regularMarketVolume) && meta.regularMarketVolume >= 0) point.volume = meta.regularMarketVolume;
    return point;
  }
  async function sync(instruments) {
    if (stopped) return;
    const now = clock();
    const active = new Map(instruments.map(i => [i.id, i]));
    const { open } = session(now);
    for (const id of channels.keys()) if (!active.has(id)) { channels.delete(id); bars.clear(id); }
    if (!active.size) { pending?.abort(); return; }
    for (const [id, item] of active) {
      if (!channels.has(id)) {
        const ch = { item, misses: 0, retryAt: 0, lastRead: -Infinity, closeUntil: 0, lastVolume: null };
        channels.set(id, ch);
        if (blocked && now < next) notify(ch, blocked, next);
      } else if (open) {
        channels.get(id).closeUntil = 0;
      }
    }
    if (pending || now < next) return;
    const eligible = [...channels.values()].filter(c => now >= c.retryAt && (open || !(c.closeUntil > now)));
    if (!eligible.length) return;
    eligible.sort((a, b) => a.lastRead - b.lastRead);
    const wanted = eligible.slice(0, 50);
    for (const ch of wanted) ch.lastRead = now;
    pending = new AbortController();
    next = now + (open ? 1000 : 15000);
    const signal = pending.signal;
    try {
      const missing = [];
      let anyRateLimit = null;
      if (now >= tencentBlockedUntil) {
        try {
          const symbols = [...new Set(wanted.map(c => c.item.symbol))];
          const batch = await readTencentQuoteBatch(symbols, { fetcher, clock, signal, metadata: true });
          if (stopped || signal.aborted) return;
          const received = clock();
          for (const ch of wanted) {
            if (channels.get(ch.item.id) !== ch) continue;
            const q = batch.get(ch.item.symbol);
            const at = q?.time * 1000;
            if (!q || (q.venue && q.venue !== ch.item.venue) || !decimal(q.price) || !Number.isSafeInteger(at) || at > received) {
              missing.push(ch);
              continue;
            }
            failures = 0; blocked = null; ch.state = null; ch.misses = ch.retryAt = 0;
            ch.closeUntil = open ? 0 : received + 60000;
            const point = attachOptionalL1({
              price: q.price,
              previousClose: q.prevClose,
              changePercent: q.changePct,
              at,
              receivedAt: q.receivedAt,
              source: NORTIVO_ENGINE_NAME,
            }, q, at);
            enrichPoint(ch, point, at, q.volume);
            ch.point = point;
            publish(ch.item.id, point);
          }
        } catch (err) {
          if (stopped || signal.aborted) return;
          if (err?.status === 429) {
            anyRateLimit = String(err.details?.retryAfterSeconds || 30);
            tencentBlockedUntil = clock() + cooldown(anyRateLimit, clock());
          } else {
            tencentBlockedUntil = clock() + backoff(Math.min(failures + 1, 5));
          }
          missing.push(...wanted);
        }
      } else {
        missing.push(...wanted);
      }

      if (missing.length && !stopped && !signal.aborted) {
        const yahooSlice = missing.slice(0, 12);
        const results = await Promise.allSettled(yahooSlice.map(ch => fetchOneYahoo(ch.item, signal)));
        if (stopped || signal.aborted) return;
        const received = clock();
        for (let i = 0; i < yahooSlice.length; i++) {
          const ch = yahooSlice[i];
          const res = results[i];
          if (channels.get(ch.item.id) !== ch) continue;
          if (res.status === 'fulfilled' && res.value) {
            failures = 0; blocked = null; ch.state = null; ch.misses = ch.retryAt = 0;
            ch.closeUntil = open ? 0 : received + 60000;
            const point = enrichPoint(ch, res.value, res.value.at, res.value.volume);
            ch.point = point;
            publish(ch.item.id, point);
          } else {
            if (res.status === 'rejected' && res.reason?.status === 429) anyRateLimit = res.reason.retryAfter;
            ch.retryAt = received + backoff(++ch.misses);
            notify(ch, anyRateLimit ? 'rate_limited' : 'unavailable', ch.retryAt);
          }
        }
        if (missing.every((_, idx) => idx < yahooSlice.length && results[idx].status === 'rejected')) {
          const wait = anyRateLimit ? cooldown(anyRateLimit, clock()) : backoff(++failures);
          next = clock() + wait;
          blocked = anyRateLimit ? 'rate_limited' : 'unavailable';
          for (const ch of yahooSlice) notify(ch, blocked, next);
        }
      }
    } finally { pending = null; }
  }
  return {
    sync,
    close() { stopped = true; channels.clear(); bars.reset(); pending?.abort(); },
  };
}

function cooldown(value, now) {
  const ms = /^\d+$/.test(value || '') ? Number(value)*1000 : Date.parse(value)-now;
  return Number.isFinite(ms) ? Math.max(1000,ms) : 30000;
}

// One clock for all Tencent listeners. An absent listing cools down by
// itself, while network errors and provider 429s pause the whole source.
export function tencentSource({publish, status, fetcher=fetch, clock=Date.now, session=usMarketSession}) {
  let pending, next=0, failures=0, stopped=false, blocked;
  const channels=new Map(), inactive=new Map();
  let ambiguous=new Set();
  const closeMs=60000, maxInactive=100;
  const backoff=n=>Math.min(60000,1000*2**Math.min(6,n));
  function notify(channel,state,until){
    if(channel.state===state)return;
    channel.state=state;
    status(channel.item.id,state,until);
  }
  async function sync(instruments) {
    if(stopped)return;
    const now=clock();
    const active=new Map(instruments.map(i=>[i.id,i]));
    // Demand can change while a batch is in flight or a close is cached.
    // A bare ticker must resolve to one venue at dispatch and delivery.
    ambiguous=new Set();
    const venues=new Map();
    for(const {symbol,venue} of active.values()){
      const key=tencentUsSymbol(symbol);
      if(venues.has(key) && venues.get(key)!==venue)ambiguous.add(key);
      venues.set(key,venue);
    }
    if(!active.size && !channels.size && !inactive.size)return;
    const {open,nextOpen}=session(now);
    // Cache only market data, never listeners or their grants. Switching tabs
    // can reuse the remainder of a real read's minute without extending it.
    if(open)inactive.clear();
    else for(const [id,saved] of inactive){
      if(saved.closeUntil<=now || saved.closeUntil>now+closeMs || saved.point.at<now-7*86400000)inactive.delete(id);
    }
    for(const [id,channel] of channels){
      if(active.get(id)===channel.item)continue;
      channels.delete(id);
      const {item,point,closeUntil}=channel;
      if(open || blocked || channel.state || !point || !(closeUntil>now) || closeUntil>now+closeMs)continue;
      // A weekend close is usable, but an older trading session is not.
      if(point.at>now || point.at<now-7*86400000 || session(point.at).nextOpen!==nextOpen)continue;
      inactive.set(id,{symbol:item.symbol,venue:item.venue,venueConfirmed:channel.venueConfirmed,point,closeUntil});
      if(inactive.size>maxInactive)inactive.delete(inactive.keys().next().value);
    }
    if(!active.size){
      pending?.abort();
      return;
    }
    // Each relay channel keeps the same item until its last viewer leaves.
    // New channel identities invalidate requests started for older viewers.
    for(const [id,item] of active){
      const prior=channels.get(id);
      if(prior){
        if(open)prior.closeUntil=0;
        if(prior.point && !prior.venueConfirmed && ambiguous.has(tencentUsSymbol(item.symbol))){
          prior.closeUntil=0;
          prior.point=null;
          notify(prior,'unavailable',now);
        }
        continue;
      }
      const channel={item,misses:0,retryAt:0,lastRead:-Infinity};
      const saved=inactive.get(id);
      inactive.delete(id);
      if(saved && saved.symbol===item.symbol && saved.venue===item.venue &&
          (saved.venueConfirmed || !ambiguous.has(tencentUsSymbol(item.symbol)))){
        channel.venueConfirmed=saved.venueConfirmed;
        channel.point=saved.point;
        channel.closeUntil=saved.closeUntil;
        publish(id,channel.point);
      }
      channels.set(id,channel);
      if(blocked && now<next)notify(channel,blocked,next);
    }
    if(pending||now<next)return;

    // Limit each query to 50 symbols. If several upstream feeds fall back at
    // once, rotate through larger sets instead of starving later listings.
    const eligible=[...channels.values()].filter(c=>now>=c.retryAt && (open||!(c.closeUntil>now)));
    if(!eligible.length)return;
    eligible.sort((a,b)=>a.lastRead-b.lastRead);
    const wanted=eligible.slice(0,50);
    for(const channel of wanted)channel.lastRead=now;
    const atDispatch=ambiguous;
    pending=new AbortController();
    next=now+1000;
    try {
      const symbols=[...new Set(wanted.map(c=>c.item.symbol))];
      const result=await readTencentQuoteBatch(symbols,{fetcher,clock,signal:pending.signal,metadata:true});
      if(stopped||pending.signal.aborted)return;
      const received=clock();
      if(session(received).open!==open)return; // Crossing the bell requires another read.
      failures=0;
      blocked=null;
      for(const channel of wanted){
        const {id,symbol,venue}=channel.item;
        if(channels.get(id)!==channel)continue;
        const q=result.get(symbol), previous=channel.point;
        const at=q?.time*1000;
        if(!q || (q.venue ? q.venue!==venue : atDispatch.has(tencentUsSymbol(symbol)) || ambiguous.has(tencentUsSymbol(symbol))) ||
           at>received || at>Date.parse(q.receivedAt) || at<received-7*86400000 || at<previous?.at || !decimal(q.price)){
          channel.retryAt=received+backoff(++channel.misses);
          notify(channel,'unavailable',channel.retryAt);
          continue;
        }
        const recovering=Boolean(channel.state);
        channel.state=null;
        channel.misses=channel.retryAt=0;
        channel.venueConfirmed=Boolean(q.venue);
        channel.closeUntil=open?0:Date.parse(q.receivedAt)+closeMs;
        channel.point=attachOptionalL1({price:q.price,previousClose:q.prevClose,changePercent:q.changePct,at,receivedAt:q.receivedAt,source:'Tencent'},q,at);
        if(!recovering && previous?.at===at && previous.price===q.price &&
           previous.previousClose===q.prevClose && previous.changePercent===q.changePct &&
           previous.bid===channel.point.bid && previous.ask===channel.point.ask)continue;
        publish(id,channel.point);
      }
    } catch(error) {
      if(stopped||pending.signal.aborted)return;
      const limited=error.status===429;
      const wait=limited ? Math.max(1000,(Number(error.details?.retryAfterSeconds)||30)*1000)
        : backoff(++failures);
      next=clock()+wait;
      blocked=limited?'rate_limited':'unavailable';
      inactive.clear();
      for(const channel of channels.values())notify(channel,blocked,next);
    } finally { pending=null; }
  }
  return {sync,close(){
    stopped=true;
    channels.clear();
    inactive.clear();
    pending?.abort();
  }};
}

// One authenticated upstream per process. Subscribe by venue and only send
// differences, including unsubscriptions when the last listener leaves.
export function twelveSource({publish,status,apiKey,clock=Date.now,Socket=WebSocket}) {
  let socket, wanted=new Map(), subscribed=new Map(), next=0, failures=0, heartbeat=0, lastMessage=0, lastEdit=0;
  const address='wss://ws.twelvedata.com/v1/quotes/price';
  const rejected=new Map();
  function stop(){
    const old=socket; socket=null; subscribed.clear();
    old?.terminate();
  }
  function retry(retryAfter) {
    stop();
    const wait=retryAfter || Math.min(60000,1000*2**Math.min(6,++failures));
    next=clock()+wait;
    for(const id of wanted.keys()) status(id,retryAfter?'rate_limited':'unavailable',next);
  }
  function send(action,items) {
    if(!items.length)return;
    const symbols=items.map(({symbol,venue})=>({symbol,mic_code:venue}));
    socket.send(JSON.stringify({action,params:{symbols}}));
  }
  function reconcile() {
    if(socket?.readyState!==1 || clock()-lastEdit < 1500) return;
    const remove=[...subscribed.values()].filter(i=>!wanted.has(i.id));
    const add=[...wanted.values()].filter(i=>!subscribed.has(i.id) && (rejected.get(i.id)?.until??0)<=clock());
    if(!remove.length&&!add.length) return;
    send('unsubscribe',remove);send('subscribe',add);
    for(const item of remove)subscribed.delete(item.id);
    for(const item of add)subscribed.set(item.id,item);
    lastEdit=clock();
  }
  function receive(raw) {
    let message;
    try { message=JSON.parse(raw.toString()); } catch { return; }
    lastMessage=clock();
    if(message?.event==='subscribe-status' && Number(message.code)!==429 && Array.isArray(message.fails) && message.fails.length){
      // A partial rejection is local to the affected symbols. Healthy symbols
      // must keep flowing and their heartbeats must not suppress these retries.
      for(const failed of message.fails){
        const symbol=typeof failed==='string'?failed:failed?.symbol;
        for(const item of subscribed.values()){
          if(!wanted.has(item.id) || item.symbol!==symbol || failed?.mic_code && failed.mic_code!==item.venue)continue;
          subscribed.delete(item.id);
          const attempts=Math.min(6,(rejected.get(item.id)?.attempts??0)+1);
          const until=clock()+Math.min(60000,1000*2**attempts);
          rejected.set(item.id,{attempts,until});
          status(item.id,'unavailable',until);
        }
      }
      return;
    }
    if(message?.event==='error' || message?.status==='error' || Number(message?.code)===429){
      retry(Number(message.code)===429?30000:undefined); return;
    }
    if(message?.event!=='price' || message.currency!=='USD' || !decimal(message.price) ||
       !Number.isSafeInteger(message.timestamp)||message.timestamp*1000>lastMessage)return;
    for(const item of subscribed.values()){
      if(!wanted.has(item.id)||item.symbol!==message.symbol) continue;
      if(message.mic_code ? message.mic_code!==item.venue : message.exchange!==VENUES[item.venue])continue;
      failures=0;
      rejected.delete(item.id);
      publish(item.id,{price:message.price,previousClose:decimal(message.previous_close),at:message.timestamp*1000,source:'Twelve Data'});
    }
  }
  function sync(instruments){
    wanted=new Map(instruments.map(i=>[i.id,i]));
    for(const id of rejected.keys())if(!wanted.has(id))rejected.delete(id);
    const now=clock();
    if(!wanted.size){if(socket)stop();return;}
    if(now<next || !apiKey)return;
    if(!socket){
      const client=socket=new Socket(address,{headers:{'X-TD-APIKEY':apiKey},handshakeTimeout:10000,
        maxPayload:256*1024,perMessageDeflate:false,followRedirects:false});
      client.on('open',()=>{if(client===socket){heartbeat=lastMessage=clock();lastEdit=0;reconcile();}});
      client.on('message',data=>{if(client===socket)receive(data)});
      client.on('unexpected-response',(_req,res)=>{
        res.resume();
        if(client===socket)retry(res.statusCode===429?cooldown(res.headers['retry-after'],clock()):undefined);
      });
      const lost=()=>{if(client===socket)retry()};
      client.on('error',lost);client.on('close',lost);
    }else if(socket.readyState===1){
      if(now-lastMessage>=35000){retry();return;}
      if(now-heartbeat>=10000){socket.send('{"action":"heartbeat"}');heartbeat=now;}
      reconcile();
    }
  }
  return {sync,close:stop};
}
