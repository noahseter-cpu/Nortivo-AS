export function normalizeStreamQuote(q,now=Date.now()){
  const age=now-Date.parse(q.asOf), bookAge=now-Date.parse(q.bookAsOf);
  let freshness=q.freshness;
  if(freshness==='current' && q.delayMinutes!==0)freshness='unverified';
  if((freshness==='current'||freshness==='unverified') && age>15000)freshness='stale';
  const validBook=freshness==='current' && age>=-5000 && age<=15000 && bookAge>=-1000 && bookAge<=5000 &&
    Number(q.bid)>0 && Number(q.ask)>=Number(q.bid) && Number.isFinite(Number(q.ask));
  if(!validBook && (q.bid!=null || q.ask!=null || q.bookAsOf!=null)){
    const {bid,ask,bookAsOf,...last}=q;
    return {...last,freshness};
  }
  return q.freshness===freshness?q:{...q,freshness};
}

// One selected instrument per visible terminal. Connection grants never enter
// URLs, storage, analytics, or the chart. The server checks each renewal.
export function createQuoteStream({selection,issue,onQuote,onState,onWatch,Socket=WebSocket,clock=Date.now}) {
  let current=null, connection=null, generation=0, waiting=false, failures=0;
  let retry=0, renewal=0, deadline=0, heartbeatDeadline=0, active=false;
  // Market timestamps survive a reconnect. Receipt time only measures transport health.
  const points=new Map(), times=new Map();
  function publish(q){
    points.set(q.instrumentId,q);
    if(q.instrumentId===current.id)onQuote(q);
    else onWatch?.(q.instrumentId,q);
  }
  function drop(){
    generation++;waiting=false;active=false;heartbeatDeadline=0;points.clear();
    const previous=connection;
    connection=null;
    previous?.close();
  }
  function disconnect(){
    drop();current=null;times.clear();failures=0;retry=0;
  }
  function lost(version,delay=0){
    if(version!==generation)return;
    drop();
    retry=clock()+Math.max(delay,Math.min(60000,1000*2**Math.min(6,failures++)))+Math.random()*500;
    onState('offline');
  }
  function valid(version) {
    return version===generation && current && current.key===selection()?.key;
  }
  function frame(version,data){
    if(!valid(version) || typeof data!=='string'||data.length>4096)return;
    let packet;
    try {packet=JSON.parse(data);}catch{return;}
    const now=clock();
    if(packet?.type==='ready' && packet.instrumentId===current.id) {
      heartbeatDeadline=packet.heartbeatMs===5000?now+16000:0;
      active=true;waiting=false;failures=0;return;
    }
    if(!active)return;
    if(heartbeatDeadline)heartbeatDeadline=now+16000;
    if(packet?.type==='heartbeat')return;
    const id=packet?.type==='status'?packet.instrumentId:packet?.quote?.instrumentId;
    if(!id || id!==current.id && (!current.watch || !current.watchIds?.includes(id)))return;
    if(packet.type==='status'){
      if(!['rate_limited','unavailable'].includes(packet.state))return;
      points.delete(id);
      if(id===current.id)onState(packet.state);
      else onWatch?.(id,null);
      return;
    }
    const q=packet.quote, at=Date.parse(q?.asOf);
    if(packet.type!=='quote' || q.currency!=='USD' || q.executionEligible!==false ||
      q.symbol && q.symbol!==id.split(':')[1] || q.venue && q.venue!==id.split(':')[0] ||
      !['current','market_closed','unverified','delayed','stale','simulated'].includes(q.freshness) ||
      !Number.isFinite(Number(q.price)) || Number(q.price)<=0 ||
      !Number.isFinite(at) || at>now+5000 || at<times.get(id))return;
    times.set(id,at);
    publish(normalizeStreamQuote({...q,streamed:true},now));
  }
  async function authorize(){
    const version=generation;
    waiting=true;deadline=clock()+12000;
    try{
      const grant=await issue(current.id,current.watch);
      if(!valid(version))return;
      const endpoint=new URL(grant.url);
      if(endpoint.protocol!=='wss:' && !(location.hostname==='127.0.0.1'&&endpoint.hostname==='127.0.0.1'&&endpoint.protocol==='ws:'))throw Error();
      if(endpoint.search||endpoint.hash||endpoint.username||endpoint.password||endpoint.pathname!=='/v1/quotes')throw Error();
      const send=()=>{
        if(!valid(version))return;
        renewal=clock()+grant.renewAfterMs;
        connection.send(JSON.stringify({type:'authorize',ticket:grant.ticket}));
      };
      if(connection)send();
      else{
        const socket=connection=new Socket(endpoint.href);
        socket.onopen=send;
        socket.onmessage=e=>frame(version,e.data);
        socket.onclose=e=>lost(version,e.code===4429?30000:e.code===4403?60000:0);
        socket.onerror=()=>lost(version);
      }
    }catch(e){lost(version,[401,403,429].includes(e?.status)?60000:0);}
  }
  function sync() {
    const target=selection(), now=clock();
    if(current?.key!==target?.key) {
      disconnect();
      if(target)current=target;
    }
    if(!current)return;
    if((waiting && now>=deadline) || (heartbeatDeadline && now>=heartbeatDeadline))lost(generation);
    for(const q of points.values()){
      const next=normalizeStreamQuote(q,now);
      if(next!==q)publish(next);
    }
    if(!waiting && now>=retry && (!connection||now>=renewal))void authorize();
  }
  return {sync,disconnect,get active(){return active}};
}
