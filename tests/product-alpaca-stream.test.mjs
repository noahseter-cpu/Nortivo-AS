import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {alpacaSource} from '../services/terminal-pro/alpaca-stream.mjs';
import {instrument} from '../netlify/product/providers-data.mjs';

const a=instrument('XNAS:AAPL:USD'),b=instrument('XNYS:JPM:USD');
const start=Date.parse('2026-12-11T17:00:10Z');
const iso=t=>new Date(t).toISOString();
const trade={T:'t',S:'AAPL',z:'C',x:'V',i:123,s:100,p:103.43,t:iso(start-10),c:['@']};
const quote={T:'q',S:'AAPL',z:'C',bx:'V',ax:'V',bs:1,as:1,bp:103.42,ap:103.44,t:iso(start-5)};
const credentials={apiKey:'key-test',apiSecret:'secret-test'};
function fixture(feed='iex'){
  const sockets=[],events=[],states=[];
  let now=start;
  class Socket extends EventEmitter{
    constructor(url,opts){
      super();
      this.url=url;this.opts=opts;this.readyState=1;
      this.pings=0;this.sent=[];
      sockets.push(this);
    }
    send(value){this.sent.push(JSON.parse(value));}
    ping(){this.pings++;}
    terminate(){this.readyState=3;this.emit('close');}
    messages(...data){this.emit('message',JSON.stringify(data));}
    auth(){this.messages({T:'success',msg:'authenticated'});}
    ack(...symbols){this.messages({T:'subscription',trades:symbols,quotes:symbols});}
    error(code){this.messages({T:'error',code});}
  }
  const source=alpacaSource({...credentials,feed,clock:()=>now,Socket,
    publish:(id,point)=>events.push({id,point}),
    status:(id,state,until)=>states.push({id,state,until})});
  function sync(items=[a],delta=0){now+=delta;source.sync(items);return sockets.at(-1);}
  function open(items=[a]){
    const s=sync(items);
    s.auth();s.ack(...items.map(item=>item.symbol));
    return s;
  }
  return {sockets,source,events,states,sync,open};
}

test('fixed Alpaca hosts and handshake authentication precede all subscriptions',()=>{
  for(const feed of ['iex','sip']){
    const {sync,sockets,source}=fixture(feed);
    const s=sync([a,b,a]);
    assert.equal(s.url,'wss://stream.data.alpaca.markets/v2/'+feed);
    assert.equal(s.opts.followRedirects,false);
    assert.equal(s.opts.headers['APCA-API-KEY-ID'],credentials.apiKey);
    assert.equal(s.opts.headers['APCA-API-SECRET-KEY'],credentials.apiSecret);
    s.messages({T:'success',msg:'connected'});
    assert.deepEqual(s.sent,[]);
    s.auth();
    sync([a,b]);sync([a,b]);
    assert.deepEqual(s.sent,[{action:'subscribe',trades:['AAPL','JPM'],quotes:['AAPL','JPM']}]);
    s.ack('AAPL','JPM');sync([b]);
    assert.deepEqual(s.sent[1],{action:'unsubscribe',trades:['AAPL'],quotes:['AAPL']});
    s.ack('JPM');sync([b]);assert.equal(s.sent.length,2);
    assert.equal(sockets.length,1);
    sync([]);assert.equal(s.readyState,3);
    source.close();
  }
  for(const params of [{feed:'delayed_sip'},{feed:'sip?token'},{apiKey:''},{apiSecret:'ab\ncd'}]){
    assert.throws(()=>alpacaSource({...credentials,...params}),/configuration/);
  }
});

test('a book may augment a last sale but cannot generate a trade or change its time',()=>{
  const {events,sync,open}=fixture();
  const s=open();
  s.messages(quote);
  assert.equal(events.length,0);
  s.messages(trade);
  assert.deepEqual(events[0],{id:a.id,point:{price:'103.43',source:'Alpaca IEX',at:start-10,
    bid:'103.42',ask:'103.44',bookAt:start-5}});
  s.messages({...quote,t:iso(start),ap:103.45});
  assert.equal(events.at(-1).point.at,start-10);
  assert.equal(events.at(-1).point.ask,'103.45');
  s.messages({...quote,bp:104,ap:105});
  assert.equal(events.length,2);
  sync([a],100);
  s.messages({...quote,bp:110,t:iso(start+100)});
  assert.equal(events.at(-1).point.bid,undefined);
  sync([a],100);
  s.messages({...quote,t:iso(start+200)});
  sync([a],6000);
  s.messages({...trade,t:iso(start+6200)});
  assert.equal(events.at(-1).point.ask,undefined);
  const count=events.length;
  sync([a],15100);
  s.messages({...quote,t:iso(start+21300)});
  assert.equal(events.length,count);
});

test('rejects false or stale ticks and preserves sub-millisecond source ordering',()=>{
  const {open,events}=fixture('sip'),s=open([a,b]);
  s.emit('message','bad json');
  s.messages(null,{...trade,z:'B'},{...trade,S:'MSFT'},{...trade,t:iso(start+10)},
    {...trade,t:iso(start-15001)},{...trade,p:0},{...trade,p:'N/A'},
    {...trade,c:['@','Z']},{...trade,c:['@','I']},{...trade,s:0},{...trade,t:123});
  assert.equal(events.length,0);
  const t='2026-12-11T17:00:09.991';
  s.messages({...trade,t:t+'020000Z'},{...trade,t:t+'015000Z'},{...trade,t:t+'025000Z',p:103.48},
    {...trade,S:'JPM',z:'A',c:[' '],x:'X'});
  assert.equal(events.length,3);
  assert.equal(events[1].point.price,'103.48');
  assert.equal(events[1].point.source,'Alpaca SIP');
  assert.equal(events[2].id,b.id);
});

test('a correction keeps the original timestamp, a cancelled trade stays unavailable',()=>{
  const {open,events,states}=fixture(),s=open();
  const correction={T:'c',x:'V',S:'AAPL',z:'C',oi:123,ci:124,cp:102,cc:['@'],t:iso(start)};
  s.messages(trade,{...correction,oi:44},correction);
  assert.equal(events.length,2);
  assert.equal(events[1].point.at,start-10);
  assert.equal(events[1].point.price,'102');
  s.messages({T:'x',S:'AAPL',z:'C',i:124,x:'V',a:'C',t:iso(start)},quote,trade);
  assert.equal(events.length,2);
  assert.equal(states.at(-1).state,'unavailable');
});

test('ambiguous same-symbol listings are rejected and removed listeners cannot receive data',()=>{
  const {open,events,states,sync}=fixture(),s=open([a,b]);
  const conflict=instrument('XNYS:AAPL:USD');
  sync([a,b,conflict]);sync([a,b,conflict]);
  s.messages(trade);
  assert.deepEqual(states.map(x=>x.id),[a.id,conflict.id]);
  assert.equal(events.length,0);
  s.ack('JPM');sync([b,a]);s.ack('JPM','AAPL');
  s.messages(trade);
  assert.equal(events.length,1);
  sync([]);s.messages({...trade,t:iso(start)});
  assert.equal(events.length,1);
});

test('preserves the selected instrument on symbol limits and retries rejected subscriptions later',()=>{
  const {sync,events,states}=fixture();
  const s=sync([a,b]);
  s.auth();s.error(405);
  assert.equal(states[0].id,b.id);
  assert.deepEqual(s.sent.at(-1).trades,['AAPL']);
  s.ack('AAPL');s.messages(trade);
  assert.equal(events.length,1);
  sync([a,b],14999);s.emit('pong');sync([a,b],15000);s.emit('pong');
  assert.equal(s.sent.length,2);
  sync([a,b],1);assert.deepEqual(s.sent[2].trades,['JPM']);
  s.ack('AAPL');
  assert.equal(states.at(-1).state,'unavailable');
  sync([a,b],10000);assert.deepEqual(s.sent[3].trades,['JPM']);
});

test('handshake, subscription and heartbeat timeouts reconnect without accepting obsolete frames',()=>{
  const {sync,sockets,events}=fixture();
  const first=sync();
  sync([a],10000);assert.equal(first.readyState,3);
  sync([a],1999);assert.equal(sockets.length,1);
  const second=sync([a],1);second.auth();
  sync([a],10000);assert.equal(second.readyState,3);
  const third=sync([a],4000);third.auth();third.ack('AAPL');
  second.ack('AAPL');second.messages({...trade,t:iso(start+26000)});
  assert.equal(events.length,0);
  sync([a],15000);assert.equal(third.pings,1);
  third.emit('pong');sync([a],20000);assert.equal(third.readyState,1);
  sync([a],15000);assert.equal(third.readyState,3);
  assert.equal(sockets.length,3);
});

test('honors provider rate and authorization limits without switching feeds',()=>{
  const {sync,sockets,states}=fixture('sip');
  const s=sync();
  s.emit('unexpected-response',{}, {statusCode:429,headers:{'retry-after':'45'},resume(){}});
  assert.equal(states.at(-1).state,'rate_limited');
  assert.equal(states.at(-1).until,start+45000);
  sync([a],44999);assert.equal(sockets.length,1);
  const second=sync([a],1);second.error(409);
  sync([a],59999);assert.equal(sockets.length,2);
  const third=sync([a],1);
  assert.equal(third.url,s.url);
  third.error(406);
  assert.equal(states.at(-1).state,'rate_limited');
});

for(const type of ['c','x'])test('a delayed '+type+' cannot supersede a newer correction of the same trade',()=>{
  const {open,events,states}=fixture(),s=open();
  const correction={T:'c',x:'V',S:'AAPL',z:'C',oi:123,ci:124,cp:102,cc:['@'],t:iso(start)};
  s.messages(trade,correction);
  s.messages({...correction,T:type,i:124,oi:124,ci:125,cp:99,t:iso(start-2)});
  assert.equal(states.length,0);
  assert.equal(events.length,2);
  assert.equal(events.at(-1).point.price,'102');
  assert.equal(events.at(-1).point.at,start-10);
  // The correction has a separate clock. A genuinely newer sale still wins
  // even if it was printed before the correction message arrived.
  s.messages({...trade,i:126,p:104,t:iso(start-1)});
  assert.equal(events.at(-1).point.price,'104');
});

test('losing book coverage clears old bids immediately, including after resubscription',()=>{
  const {open,events}=fixture(),s=open();
  s.messages(trade,quote);
  assert.equal(events.at(-1).point.ask,'103.44');
  s.messages({T:'subscription',trades:['AAPL'],quotes:[]});
  assert.equal(events.at(-1).point.ask,undefined);
  assert.equal(events.at(-1).point.price,'103.43');
  s.ack('AAPL');
  s.messages({...trade,i:125,p:105,t:iso(start-2)});
  assert.equal(events.at(-1).point.bid,undefined);
  s.messages({...quote,t:iso(start),bp:104,ap:106});
  assert.equal(events.at(-1).point.ask,'106');
});
