import WebSocket from 'ws';
import {decimal} from '../../netlify/product/providers-core.mjs';

// The tape identifies the listing group. The x / bx / ax fields only
// describe where the transaction or quote occurred.
const tape={XNAS:'C',XNYS:'A',ARCX:'B',BATS:'B'};
const freshTrade=15000, freshBook=5000;
const positive=value=>typeof value==='number'&&decimal(value);
const validSize=n=>n===undefined||Number.isFinite(n)&&n>0;
const waitFor=(value,now)=>{
  const delay=/^\d+$/.test(value||'')?Number(value)*1000:Date.parse(value)-now;
  return Number.isFinite(delay)?Math.max(1000,delay):30000;
};

// Alpaca stamps messages to the nanosecond. Keep the fractional remainder
// for ordering even though terminal clients display milliseconds.
function stamp(time,now,maxAge){
  const match=typeof time==='string'&&/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/.exec(time);
  if(!match)return;
  const at=Date.parse(time);
  if(!Number.isFinite(at)||at>now||now-at>maxAge||new Date(at).toISOString().slice(0,19)!==match[1])return;
  return {at,sequence:match[1]+(match[2]||'').padEnd(9,'0')};
}

// Follow the documented minute close conditions. In particular odd-lot,
// out-of-sequence and average-price trades cannot replace the last price.
// https://docs.alpaca.markets/docs/market-data-faq
function eligible(conditions,z){
  const codes=z==='C'?'@ABDFKLOTXY56':' EFKLOTX56';
  return conditions===undefined||Array.isArray(conditions)&&conditions.every(
    code=>typeof code==='string'&&code.length===1&&codes.includes(code));
}

export function alpacaSource({publish,status,clock=Date.now,Socket=WebSocket,apiKey,apiSecret,feed='iex'}){
  if(!['iex','sip'].includes(feed)||![apiKey,apiSecret].every(v=>typeof v==='string'&&/^[!-~]+$/.test(v)))
    throw Error('Invalid Alpaca market data configuration.');
  const url='wss://stream.data.alpaca.markets/v2/'+feed;
  const source='Alpaca '+feed.toUpperCase();
  let socket,authenticated=false,wanted=new Map(),active=new Set(),books=new Set(),pending;
  let next=0,failures=0,deadline=0,heard=0,ping=0;
  const rejected=new Map(),prices=new Map(),ambiguous=new Set();

  function stop(){
    const previous=socket;
    socket=null;
    authenticated=false;
    pending=null;
    active.clear();
    books.clear();
    prices.clear();
    previous?.terminate();
  }
  function retry(limit=0){
    stop();
    failures=Math.min(6,failures+1);
    next=clock()+Math.max(limit,Math.min(60000,1000*2**failures));
    for(const item of wanted.values())status(item.id,limit?'rate_limited':'unavailable',next);
  }
  function reject(symbol,limited=false){
    const item=wanted.get(symbol);
    if(!item)return;
    const until=clock()+(limited?30000:10000);
    rejected.set(symbol,until);
    status(item.id,limited?'rate_limited':'unavailable',until);
  }

  // A subscription confirmation lists the entire current set. Send at most
  // one change at a time, removing old symbols before requesting new ones.
  function reconcile(){
    if(!authenticated||pending||socket?.readyState!==1)return;
    const remove=[...new Set([...active,...books])].filter(s=>!wanted.has(s));
    const add=[...wanted.keys()].filter(s=>!active.has(s)&&(rejected.get(s)||0)<=clock());
    const symbols=remove.length?remove:add;
    if(!symbols.length)return;
    const action=remove.length?'unsubscribe':'subscribe';
    pending={action,symbols};
    deadline=clock()+10000;
    try{socket.send(JSON.stringify({action,trades:symbols,quotes:symbols}));}
    catch{retry();}
  }
  function acknowledge(frame){
    if(!authenticated||!Array.isArray(frame.trades)||!Array.isArray(frame.quotes))return;
    const last=pending,previous=active;
    pending=null;
    active=new Set(frame.trades);
    books=new Set(frame.quotes);
    if(last?.action==='unsubscribe'&&last.symbols.some(s=>active.has(s)||books.has(s)))return retry();
    // Full updates can silently drop an existing trade stream. Immediately
    // retract the relay's last sale while reconcile() resubscribes the symbol.
    for(const s of previous){
      const item=wanted.get(s);
      if(item&&!active.has(s))status(item.id,'unavailable');
    }
    if(last?.action==='subscribe')for(const s of last.symbols){
      if(!active.has(s))reject(s);
      else rejected.delete(s);
    }
    for(const [s,state] of prices){
      if(!active.has(s)){prices.delete(s);continue;}
      // A full subscription update can drop quotes while keeping trades.
      // Retract the spread from the relay, with no new sale or timestamp.
      if(!books.has(s)&&state.book){
        state.book=null;
        const item=wanted.get(s),trade=state.trade;
        if(item&&trade&&clock()-trade.at<=freshTrade)
          publish(item.id,{price:trade.price,at:trade.at,source});
      }
    }
    reconcile();
  }
  function error(code){
    // 405 leaves the previous subscriptions intact. Preserve working symbols
    // and prioritize the first requested listing if a whole batch was refused.
    if(code===405&&pending?.action==='subscribe'){
      const {symbols}=pending;
      pending=null;
      for(const s of symbols.slice(symbols.length>1?1:0))reject(s,true);
      reconcile();
      return;
    }
    if(code===429||code===406)return retry(30000);
    if([401,402,403,409,410].includes(code))failures=6;
    retry();
  }
  function tick(event,now){
    const symbol=event.S,item=wanted.get(symbol);
    if(!item||!active.has(symbol)||event.z!==tape[item.venue])return;
    const state=prices.get(symbol)||{};
    if(event.T==='q'){
      const time=stamp(event.t,now,freshBook);
      if(!books.has(symbol)||!time||time.sequence<=state.bookSequence)return;
      state.bookSequence=time.sequence;
      state.book=positive(event.bp)&&positive(event.ap)&&event.bp<=event.ap&&
        validSize(event.bs)&&validSize(event.as)
        ?{bid:decimal(event.bp),ask:decimal(event.ap),bookAt:time.at}:null;
    }else if(event.T==='t'){
      const time=stamp(event.t,now,freshTrade);
      if(!time||time.sequence<=state.tradeSequence||!positive(event.p)||
         !validSize(event.s)||!eligible(event.c,event.z))return;
      state.tradeSequence=time.sequence;
      state.trade={price:decimal(event.p),at:time.at,id:event.i,exchange:event.x};
    }else if(event.T==='c'||event.T==='x'){
      const trade=state.trade,id=event.T==='c'?event.oi:event.i;
      const updated=stamp(event.t,now,freshTrade);
      if(!trade||id==null||trade.id!==id||trade.exchange!==event.x||!updated||updated.sequence<(trade.revisionSequence??state.tradeSequence))return;
      if(event.T==='x'||!positive(event.cp)||!validSize(event.cs)||!eligible(event.cc,event.z)){
        state.trade=null;
        status(item.id,'unavailable');
        return;
      }
      // Corrections can arrive out of order. Retain their own watermark
      // separately from the original print time used to order actual sales.
      trade.revisionSequence=updated.sequence;
      trade.price=decimal(event.cp);
      trade.id=event.ci;
    }else return;
    failures=0;
    prices.set(symbol,state);
    const trade=state.trade;
    if(!trade||now-trade.at>freshTrade)return;
    const book=state.book&&now-state.book.bookAt<=freshBook?state.book:null;
    publish(item.id,{price:trade.price,at:trade.at,source,...book});
  }
  function receive(client,raw){
    let messages;
    try{messages=JSON.parse(raw.toString());}catch{return;}
    if(!Array.isArray(messages))return;
    const now=clock();
    for(const event of messages){
      if(client!==socket)return;
      if(!event||typeof event.T!=='string')continue;
      heard=now;
      if(event.T==='success'&&event.msg==='authenticated'){authenticated=true;reconcile();}
      else if(event.T==='error')error(Number(event.code));
      else if(event.T==='subscription')acknowledge(event);
      else if(authenticated)tick(event,now);
    }
  }
  function connect(now){
    let client;
    try{
      client=socket=new Socket(url,{
        headers:{'APCA-API-KEY-ID':apiKey,'APCA-API-SECRET-KEY':apiSecret},
        handshakeTimeout:10000,followRedirects:false,maxPayload:1024*1024,perMessageDeflate:false
      });
    }catch{return retry();}
    deadline=now+10000;
    heard=ping=now;
    client.on('message',raw=>{if(client===socket)receive(client,raw);});
    client.on('pong',()=>{if(client===socket)heard=clock();});
    client.on('unexpected-response',(_req,res)=>{
      res.resume();
      if(client!==socket)return;
      if(res.statusCode===429)retry(waitFor(res.headers?.['retry-after'],clock()));
      else error(res.statusCode);
    });
    const lost=()=>{if(client===socket)retry();};
    client.on('close',lost);
    client.on('error',lost);
  }
  function sync(items){
    const now=clock(),desired=new Map(),conflicts=new Set();
    for(const item of items){
      if(!Object.hasOwn(tape,item.venue)||!/^[A-Z][A-Z0-9.-]{0,14}$/.test(item.symbol)||
         item.id!==item.venue+':'+item.symbol+':USD')continue;
      const old=desired.get(item.symbol);
      if(old&&old.id!==item.id)conflicts.add(item.symbol);
      desired.set(item.symbol,item);
    }
    for(const symbol of conflicts){
      desired.delete(symbol);
      if(!ambiguous.has(symbol))for(const item of items)if(item.symbol===symbol)status(item.id,'unavailable');
    }
    ambiguous.clear();
    for(const s of conflicts)ambiguous.add(s);
    for(const [s,item] of wanted)if(desired.get(s)?.id!==item.id){prices.delete(s);rejected.delete(s);}
    wanted=desired;
    if(!wanted.size){if(socket)stop();return;}
    if(now<next)return;
    if(!socket)return connect(now);
    if((!authenticated||pending)&&now>=deadline||now-heard>=35000)return retry();
    if(socket.readyState===1&&now-ping>=15000){
      ping=now;
      try{socket.ping();}catch{return retry();}
    }
    reconcile();
  }
  return {sync,close(){wanted.clear();ambiguous.clear();rejected.clear();stop();}};
}
