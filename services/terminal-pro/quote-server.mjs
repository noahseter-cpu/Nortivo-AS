import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { verifyStreamGrant,streamSecretReady } from '../../netlify/product/stream-grant.mjs';
import { CURRENT_QUOTE_MAX_AGE_MS,quoteSessionFreshness } from '../../netlify/product/providers-data.mjs';
import { decimal } from '../../netlify/product/providers-core.mjs';
import { usMarketSession } from '../../netlify/research/us-market-session.mjs';
import { alpacaSource } from './alpaca-stream.mjs';
import { tencentSource,twelveSource,nortivoEngineSource } from './stream-sources.mjs';
import { cryptoStreamSource } from './crypto-stream.mjs';

// This process has no database, billing, order or account credentials. Clients
// present a short-lived instrument-specific grant in their first frame.
export function attachQuoteServer(server,{env,origin,clock=Date.now,session=usMarketSession,
    fetcher=fetch,Socket,fixture,intervalMs=200}={}) {
  if(!streamSecretReady(env) || !origin || new URL(origin).origin!==origin) throw Error('Invalid quote service configuration');
  const local=/^http:\/\/127\.0\.0\.1:\d+$/.test(origin) && env.TERMINAL_LOCAL==='true';
  if(!local && origin!=='https://invest.nortivo.no' || fixture && !local)throw Error('Invalid quote service origin');
  const maxSymbols=Number(env.PRODUCT_STREAM_MAX_SYMBOLS || 8);
  if(!Number.isInteger(maxSymbols)||maxSymbols<1||maxSymbols>50)throw Error('Choose 1–50 licensed stream symbols.');
  const wss=new WebSocketServer({noServer:true,maxPayload:2048,perMessageDeflate:false});
  const channels=new Map(), spent=new Map(), clients=new Map();
  const counters={observations:0,fanout:0,rateLimits:0,dropped:0,capacityRejections:0,watchSkips:0,watchRecoveries:0};
  let capacityChanged=false;
  const sources=new Map(), backups=new Map();
  const heartbeatMs=5000;
  const backupEnabled=env.PRODUCT_TENCENT_FALLBACK==='true';
  // Upstream subscriptions are shared. Backup eligibility is always checked
  // per viewer, including after each ticket renewal.
  const entitled=ws=>backupEnabled&&clients.get(ws)?.grant?.fallback==='tencent';
  const wantsBackup=ch=>ch.feed!=='tencent'&&[...ch.listeners].some(entitled);
  const needBackup=(ch,now,open)=>!!ch.problem||
    (!ch.point?now-ch.created>=1500:now-ch.point.at>(open?3000:60000));
  function selectedPoint(ch,ws,now,open){
    const main=ch.problem?null:ch.point;
    if(entitled(ws)&&needBackup(ch,now,open)){
      const backup=backups.get(ch.item.id);
      const other=backup?.problem?null:backup?.point;
      if(other&&(!main||other.at>main.at))return other;
    }
    return main;
  }
  function freshnessFor(point,now,market){
    // Synthetic clocks have no exchange holiday calendar. Their ticks must
    // still age out and must never be classified as live market prices.
    if(point.feed==='fixture')return point.at>now?'unverified':
      now-point.at>CURRENT_QUOTE_MAX_AGE_MS?'stale':'simulated';
    if(point.feed==='nortivo_crypto'||point.assetClass==='crypto'){
      return point.at>now+5000?'unverified':now-point.at>CURRENT_QUOTE_MAX_AGE_MS?'stale':'current';
    }
    const freshness=quoteSessionFreshness(point.at,now,market,session);
    return freshness==='current'&&point.feed==='tencent'?'unverified':freshness;
  }
  function quoteFor(ch,point,now,market){
    const {id:instrumentId,symbol,venue}=ch.item;
    const isCrypto=point.feed==='nortivo_crypto'||point.assetClass==='crypto';
    const fallback=point.feed!==ch.feed;
    const verified=point.feed!=='tencent'&&point.feed!=='fixture';
    const freshness=freshnessFor(point,now,market);
    const bid=decimal(point.bid),ask=decimal(point.ask);
    const book=freshness==='current'&&bid&&ask&&Number(bid)<=Number(ask)&&
      Number.isSafeInteger(point.bookAt)&&
      (isCrypto?now-point.bookAt<=CURRENT_QUOTE_MAX_AGE_MS:
        (now-point.bookAt<=5000&&quoteSessionFreshness(point.bookAt,now,market,session)==='current'));
    const extras={};
    for(const key of ['bidSize','askSize','spreadBps','open','dayHigh','dayLow','volume','vwap','tickDirection','formingBar','bestBidVenue','bestAskVenue','venueCount','divergenceBps','assetClass']){
      if(point[key]!==undefined&&point[key]!==null)extras[key]=point[key];
    }
    return {instrumentId,symbol,venue,currency:'USD',price:point.price,
      previousClose:point.previousClose,changePercent:point.changePercent,
      asOf:new Date(point.at).toISOString(),receivedAt:point.receivedAt,source:point.source,
      ...(book?{bid,ask,bookAsOf:new Date(point.bookAt).toISOString()}:{}),
      ...extras,
      freshness,fallback,delayMinutes:verified?0:null,marketOpen:isCrypto?true:market.open,executionEligible:false};
  }
  function send(ws,message) {
    if(ws.readyState!==1)return;
    if(ws.bufferedAmount>65536){ws.terminate();counters.dropped++;return;}
    ws.send(JSON.stringify(message));
  }
  function publish(feed,id,point){
    const now=clock(),price=decimal(point.price);
    // A future tick must never advance the channel watermark. Otherwise the
    // next correctly timed observation is silently discarded as out of order.
    const received=point.receivedAt===undefined ? now : Date.parse(point.receivedAt);
    const maxSkew=feed==='nortivo_crypto'?2000:0;
    if(!price||!Number.isSafeInteger(point.at)||!Number.isFinite(received)||received>now||
       point.at<now-7*86400000||point.at>received+maxSkew)return;
    const clampedAt=point.at>received?received:point.at;
    const previousClose=decimal(point.previousClose);
    const changePercent=Number.isFinite(point.changePercent)?point.changePercent:
      previousClose?(Number(price)-Number(previousClose))*100/Number(previousClose):null;
    const targets=[channels.get(feed+'/'+id)];
    if(feed==='tencent')targets.push(backups.get(id));
    let changed=false;
    for(const channel of targets){
      const last=channel?.point;
      if(!channel||last&&clampedAt<last.at)continue;
      const recovering=!!channel.problem;
      channel.problem=null;
      if(!recovering&&last?.at===clampedAt&&last.price===price&&last.previousClose===previousClose&&
         last.changePercent===changePercent&&last.bid===point.bid&&last.ask===point.ask&&
         last.bidSize===point.bidSize&&last.askSize===point.askSize&&
         last.formingBar?.tradeCount===point.formingBar?.tradeCount&&last.bookAt===point.bookAt)continue;
      channel.point={...point,at:clampedAt,feed,price,previousClose,changePercent,
        receivedAt:point.receivedAt||new Date(now).toISOString()};
      changed=true;
    }
    if(changed)counters.observations++;
  }
  function status(feed,id,state,until){
    const channel=channels.get(feed+'/'+id);
    if(state==='rate_limited')counters.rateLimits++;
    const backup=feed==='tencent'&&backups.get(id);
    if(backup)backup.problem={state,until};
    if(channel){
      channel.problem={state,until};
      // A trade cancellation invalidates the cached last trade even for new clients.
      if(feed.startsWith('alpaca-')&&state==='unavailable')channel.point=null;
    }
    const affected=backup?[...channels.values()].filter(c=>c.item.id===id):channel?[channel]:[];
    const now=clock(),open=session(now).open;
    for(const ch of affected)for(const ws of ch.listeners){
      if(ch!==channel&&!entitled(ws))continue;
      const sent=clients.get(ws).sent;
      const next=selectedPoint(ch,ws,now,open);
      if(next&&!(sent.get(ch.key)?.stamp>next.at))continue;
      sent.set(ch.key,{at:now,empty:true,stamp:sent.get(ch.key)?.stamp});
      send(ws,{type:'status',instrumentId:id,state,retryAt:until});
    }
  }
  function callbacks(feed) {
    return {clock,publish:(...args)=>publish(feed,...args),status:(...args)=>status(feed,...args)};
  }
  if(env.TWELVE_DATA_API_KEY)sources.set('twelve',twelveSource({...callbacks('twelve'),apiKey:env.TWELVE_DATA_API_KEY,Socket}));
  const alpaca=env.PRODUCT_STREAM_ALPACA_FEED;
  if(['iex','sip'].includes(alpaca)&&env.PRODUCT_STREAM_ALPACA_KEY_ID&&env.PRODUCT_STREAM_ALPACA_SECRET_KEY){
    const feed='alpaca-'+alpaca;
    sources.set(feed,alpacaSource({...callbacks(feed),apiKey:env.PRODUCT_STREAM_ALPACA_KEY_ID,
      apiSecret:env.PRODUCT_STREAM_ALPACA_SECRET_KEY,feed:alpaca,Socket}));
  }
  if(env.PRODUCT_DATA_ENGINE==='nortivo'||env.PRODUCT_DATA_ENGINE==='nortivo_engine'||env.PRODUCT_OWNER_QUOTE_FEED==='nortivo_engine'||env.PRODUCT_CUSTOMER_QUOTE_FEED==='nortivo_engine'){
    sources.set('nortivo_engine',nortivoEngineSource({...callbacks('nortivo_engine'),fetcher,session}));
  }
  if(env.PRODUCT_DATA_ENGINE==='nortivo'||env.PRODUCT_DATA_ENGINE==='nortivo_engine'||env.PRODUCT_CRYPTO_STREAM==='true'){
    sources.set('nortivo_crypto',cryptoStreamSource({...callbacks('nortivo_crypto'),Socket}));
  }
  const directTencent=env.PRODUCT_OWNER_QUOTE_FEED==='tencent'||env.PRODUCT_CUSTOMER_QUOTE_FEED==='tencent'||
     local&&env.PRODUCT_LOCAL_TENCENT==='true';
  if(backupEnabled||directTencent){
    sources.set('tencent',tencentSource({...callbacks('tencent'),fetcher,session}));
  }
  if(fixture)sources.set('fixture',fixture(callbacks('fixture')));
  const primaryConfigured=directTencent||[...sources.keys()].some(feed=>feed!=='tencent');
  function detach(ws) {
    const client=clients.get(ws);
    if(!client)return;
    clients.delete(ws);
    for(const key of client.keys)leave(ws,key);
  }
  function leave(ws,key){
    const channel=channels.get(key);
    channel?.listeners.delete(ws);
    if(channel&&!channel.listeners.size){channels.delete(key);capacityChanged=true;}
  }
  function join(ws,feed,{id,venue,symbol},now){
    const key=feed+'/'+id;
    if(!channels.has(key)){
      const shared=feed==='tencent'?backups.get(id):null;
      channels.set(key,{key,feed,item:{id,venue,symbol},listeners:new Set(),created:now,
        point:shared?.point,problem:shared?.problem});
      capacityChanged=true;
    }
    clients.get(ws).keys.add(key);
    channels.get(key).listeners.add(ws);
  }
  function watchUnavailable(ws,id){
    counters.watchSkips++;
    send(ws,{type:'status',instrumentId:id,state:'unavailable',reason:'capacity'});
  }
  function restoreWatches(now){
    // Only reconsider the signed watchlists on a capacity change, after expiring
    // old grants. Never evict a selection or subscribe on a different feed.
    const used=new Map();
    for(const {feed} of channels.values())used.set(feed,(used.get(feed)||0)+1);
    for(const [ws,client] of clients){
      if(!client.grant||ws.readyState!==1)continue;
      const {feed,watch}=client.grant;
      for(const item of watch){
        const key=feed+'/'+item.id;
        if(client.keys.has(key))continue;
        if(!channels.has(key)){
          const count=used.get(feed)||0;
          if(count>=maxSymbols)continue;
          used.set(feed,count+1);
        }
        join(ws,feed,item,now);
        counters.watchRecoveries++;
      }
    }
    capacityChanged=false;
  }
  function close(ws,code=4403){detach(ws);ws.close(code);}
  function authorize(ws,requestOrigin,raw,binary){
    const client=clients.get(ws);
    if(!client||binary)return close(ws);
    const now=clock();
    if(client.expiresAt<=now || client.grant && now-client.authorizedAt<1000) return close(ws);
    let frame;
    try { frame=JSON.parse(raw.toString()); } catch { return close(ws); }
    const grant=frame?.type==='authorize' && verifyStreamGrant(frame.ticket,env.PRODUCT_QUOTE_STREAM_SECRET,requestOrigin,now);
    if(!grant||spent.has(grant.nonce)||spent.size>4096||!sources.has(grant.feed)) return close(ws);
    const key=grant.feed+'/'+grant.instrumentId;
    if(client.grant&&(client.grant.subject!==grant.subject||key!==client.key))return close(ws);
    if(client.grant?.fallback&&!grant.fallback)return close(ws,4401);
    const wanted=[grant,...grant.watch];
    const keys=wanted.map(i=>grant.feed+'/'+i.id);
    for(const old of client.keys){
      if(!keys.includes(old)){leave(ws,old);client.keys.delete(old);}
    }
    for(const old of client.sent.keys())if(!keys.includes(old))client.sent.delete(old);
    const skipped=[];
    for(const item of wanted){
      const {id}=item;
      const k=grant.feed+'/'+id;
      if(!channels.has(k)){
        const occupied=[...channels.values()].filter(c=>c.feed===grant.feed);
        if(occupied.length>=maxSymbols){
          if(k!==key){skipped.push(id);continue;}
          // Reserve capacity for selected instruments before optional watch rows.
          const free=occupied.find(ch=>[...ch.listeners].every(peer=>clients.get(peer)?.key!==ch.key));
          if(!free){counters.capacityRejections++;return close(ws,4429);}
          for(const peer of [...free.listeners]){
            const viewer=clients.get(peer);
            viewer.keys.delete(free.key);
            // Recovering rows may resend the same price, never an older one.
            viewer.sent.set(free.key,{empty:true,stamp:viewer.sent.get(free.key)?.stamp});
            watchUnavailable(peer,free.item.id);
            leave(peer,free.key);
          }
        }
      }
      join(ws,grant.feed,item,now);
    }
    spent.set(grant.nonce,grant.issuedAt+15000);
    Object.assign(client,{grant,key,expiresAt:grant.expiresAt,authorizedAt:now});

    send(ws,{type:'ready',instrumentId:grant.instrumentId,heartbeatMs});
    for(const id of skipped)watchUnavailable(ws,id);
  }
  wss.on('connection',(ws,request)=>{
    clients.set(ws,{expiresAt:clock()+5000,alive:true,keys:new Set(),sent:new Map()});
    ws.on('message',(data,binary)=>authorize(ws,request.headers.origin,data,binary));
    ws.on('pong',()=>{const c=clients.get(ws);if(c)c.alive=true;});
    ws.on('close',()=>detach(ws));ws.on('error',()=>ws.terminate());
  });
  function upgrade(req,socket,head){
    if(req.method!=='GET'||req.url!=='/v1/quotes'||req.headers.origin!==origin||wss.clients.size>=500){
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return;
    }
    wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req));
  }
  server.on('upgrade',upgrade);
  let pingAt=clock()+15000,heartbeatAt=clock()+heartbeatMs;
  function tick(){
    let now=clock();
    for(const [nonce,expiry] of spent)if(now>=expiry)spent.delete(nonce);
    for(const [ws,client] of clients){
      if(client.expiresAt<=now){close(ws,4401);continue;}
      if(client.grant&&now>=heartbeatAt)send(ws,{type:'heartbeat',at:now});
      if(now>=pingAt){
        if(!client.alive)ws.terminate();
        else if(ws.readyState===1){client.alive=false;ws.ping();}
      }
    }
    if(now>=pingAt)pingAt=now+15000;
    if(now>=heartbeatAt)heartbeatAt=now+heartbeatMs;
    if(capacityChanged)restoreWatches(now);
    const wasOpen=channels.size>0&&session(now).open;
    const groups=new Map();
    for(const name of sources.keys())groups.set(name,new Map());
    for(const ch of channels.values())groups.get(ch.feed).set(ch.item.id,ch.item);
    if(backupEnabled){
      const shared=groups.get('tencent'),needed=new Set();
      const candidates=[...channels.values()].filter(ch=>wantsBackup(ch)&&needBackup(ch,now,wasOpen));
      const priority=ch=>[...ch.listeners].some(ws=>entitled(ws)&&clients.get(ws).key===ch.key);
      candidates.sort((a,b)=>Number(priority(b))-Number(priority(a)));
      for(const ch of candidates){
        const id=ch.item.id;
        if(!shared.has(id)&&shared.size>=maxSymbols)continue;
        needed.add(id);
        if(!backups.has(id)){
          const direct=channels.get('tencent/'+id);
          backups.set(id,{item:ch.item,point:direct?.point,problem:direct?.problem});
        }
        if(!shared.has(id))shared.set(id,backups.get(id).item);
      }
      for(const id of backups.keys())if(!needed.has(id))backups.delete(id);
    }
    for(const [feed,source] of sources)source.sync([...groups.get(feed).values()]);
    // sync() can publish a newer point or cross the opening bell. Evaluate
    // its timestamp and the viewer grant at delivery, not tick entry.
    now=clock();
    const market=channels.size?session(now):null,open=market?.open;
    for(const channel of channels.values()){
      // Session checks are shared by viewers on the same primary or fallback.
      const quotes=new Map();
      for(const ws of channel.listeners){
        const client=clients.get(ws);
        if(!client)continue;
        if(client.expiresAt<=now){close(ws,4401);continue;}
        const point=selectedPoint(channel,ws,now,open);
        const sent=client.sent.get(channel.key);
        if(!point){
          if(!sent&&now-channel.created>=5000){
            send(ws,{type:'status',instrumentId:channel.item.id,state:channel.problem?.state||'unavailable',
              retryAt:channel.problem?.until});
            client.sent.set(channel.key,{at:now,empty:true});
          }
          continue;
        }
        // Never turn a source change into an apparent price reversal in time.
        if(sent?.stamp>point.at)continue;
        if(!quotes.has(point))quotes.set(point,quoteFor(channel,point,now,market));
        const quote=quotes.get(point);
        const key=[point.feed,point.at,point.price,point.previousClose,point.changePercent,
          quote.marketOpen,quote.freshness,quote.bid,quote.ask,quote.bidSize,quote.askSize,
          quote.formingBar?.tradeCount,quote.bookAsOf].join('|');
        const push=!['fixture','tencent'].includes(point.feed);
        const pace=push&&client.key===channel.key?200:1000;
        if(sent?.key===key||sent&&!sent.empty&&now-sent.at<pace&&sent.freshness===quote.freshness)continue;
        client.sent.set(channel.key,{key,at:now,stamp:point.at,freshness:quote.freshness});
        send(ws,{type:'quote',quote});
        counters.fanout++;
      }
    }
  }
  const timer=setInterval(tick,intervalMs);
  timer.unref();
  function shutdown(){
    clearInterval(timer);server.off('upgrade',upgrade);
    for(const ws of wss.clients)ws.terminate();
    for(const source of sources.values())source.close();
    wss.close();
  }
  function snapshot(id){
    if(!local||env.PRODUCT_LOCAL_TENCENT!=='true')return null;
    const ch=channels.get('tencent/'+id);
    const now=clock();
    return ch?.point&&!ch.problem?quoteFor(ch,ch.point,now,session(now)):null;
  }
  function stats(){
    const now=clock(),market=channels.size?session(now):null;
    let pendingWatches=0,staleChannels=0,unavailableChannels=0,unverifiedChannels=0;
    for(const client of clients.values())if(client.grant)pendingWatches+=1+client.grant.watch.length-client.keys.size;
    for(const ch of channels.values()){
      if(ch.problem||!ch.point&&now-ch.created>=5000)unavailableChannels++;
      else if(ch.point){
        const freshness=freshnessFor(ch.point,now,market);
        if(freshness==='stale')staleChannels++;
        if(freshness==='unverified')unverifiedChannels++;
      }
    }
    // Monitor primary feeds even when a particular viewer can use a fallback.
    const ready=primaryConfigured&&!staleChannels&&!unavailableChannels&&!unverifiedChannels;
    return {...counters,clients:clients.size,channels:channels.size,pendingWatches,staleChannels,unavailableChannels,unverifiedChannels,ready,
      crypto:sources.get('nortivo_crypto')?.stats?.()??null};
  }
  return {shutdown,tick,snapshot,stats};
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const env=process.env;
  const server=createServer((req,res)=>{
    if(req.method==='GET'&&req.url==='/healthz'){
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
      return res.end('{"ok":true}');
    }
    if(req.method==='GET'&&req.url==='/readyz'){
      const ok=hub.stats().ready;
      res.writeHead(ok?200:503,{'Content-Type':'application/json','Cache-Control':'no-store'});
      return res.end(JSON.stringify({ok}));
    }
    if(req.method==='GET'&&req.url==='/metrics'){
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
      return res.end(JSON.stringify(hub.stats()));
    }
    res.writeHead(404);res.end();
  });
  const hub=attachQuoteServer(server,{env,origin:'https://invest.nortivo.no'});
  server.listen(Number(env.PORT||8080),'0.0.0.0');
  for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{hub.shutdown();server.close();});
}
