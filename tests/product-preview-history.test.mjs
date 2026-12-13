import assert from 'node:assert/strict';
import {test} from 'node:test';
import {normalizePreviewHistory,createPreviewHistory} from '../services/terminal-pro/preview-history.mjs';

const id='XNAS:AAPL:USD';
const start=Date.parse('2026-12-11T14:30:00Z');
const at=minutes=>start+minutes*60000;
const iso=ms=>new Date(ms).toISOString();
function series(minutes=[0,5,10],meta={},base=start){
  const prices={open:98.5,high:102,low:98,close:101,volume:3521};
  const quote=Object.fromEntries(Object.entries(prices).map(([name,value])=>[name,minutes.map(()=>value)]));
  return {chart:{result:[{
    meta:{currency:'USD',symbol:'AAPL',exchangeName:'NMS',exchangeTimezoneName:'America/New_York',
      instrumentType:'EQUITY',dataGranularity:'5m',...meta},
    timestamp:minutes.map(n=>base/1000+n*60),indicators:{quote:[quote]},
  }],error:null}};
}
const normalize=(p,t=at(15))=>normalizePreviewHistory(p,id,'5min',t);

test('history accepts only completed regular bars, sorted with no padding or closing print',()=>{
  const p=series([-5,10,0,0,5,14,15,20,385,390,405]);
  p.chart.result[0].indicators.quote[0].low[4]=null;
  const h=normalize(p,at(19));
  assert.deepEqual(h.bars.map(b=>b.time),[iso(start),iso(at(10))]);
  assert.equal(h.history.asOf,iso(at(15)));
  assert.equal(h.history.executionEligible,false);
  assert.equal(h.history.delayMinutes,null);
  assert.equal(h.history.stale,false);
  assert.equal(h.bars[0].open,'98.5');
  assert.equal(h.bars[0].volume,'3521');
  const after=normalize(p,at(2000));
  assert.equal(after.bars.at(-1).time,iso(at(385)));
  assert.equal(after.history.asOf,iso(at(390)));
  assert.equal(after.history.stale,false);
  assert.equal(normalize(series(),at(30)).history.stale,true);
});

test('wrong symbol, venue, currency, timeframe, malformed or conflicting rows fail closed',()=>{
  for(const field of [{symbol:'MSFT'},{exchangeName:'NYQ'},{dataGranularity:'1m'},
    {currency:'CAD'},{exchangeTimezoneName:'UTC'},{instrumentType:'OPTION'}])
    assert.throws(()=>normalize(series(undefined,field)));
  for(const [field,value] of [['low',100],['high',98],['volume',-9],['open',Infinity],['close','101']]){
    const p=series();
    p.chart.result[0].indicators.quote[0][field][0]=value;
    assert.throws(()=>normalize(p));
  }
  const conflict=series([0,5,5]);
  conflict.chart.result[0].indicators.quote[0].volume[2]=123;
  assert.throws(()=>normalize(conflict),/Conflicting/);
  assert.throws(()=>normalize(series([0,5]),at(9)));
  assert.throws(()=>normalizePreviewHistory(series(),id,'toString',at(10)));
});

test('early close truncates final hourly candle, and daylight saving sessions align',()=>{
  const early=Date.parse('2026-11-27T14:30:00Z');
  const h=normalizePreviewHistory(series([0,60,120,180,210,240],{dataGranularity:'1h'},early),
    id,'1h',Date.parse('2026-11-27T20:00:00Z'));
  assert.equal(h.bars.length,4);
  assert.equal(h.history.asOf,'2026-11-27T18:00:00.000Z');
  const summer=Date.parse('2026-06-15T13:30:00Z');
  assert.equal(normalize(series([0,5],{},summer),summer+600000).bars[0].time,iso(summer));
  const holiday=Date.parse('2026-12-25T14:30:00Z');
  assert.throws(()=>normalize(series([0,5],{},holiday),holiday+600000));
});

test('unclosed daily candle and holiday are excluded even on a slow response',async()=>{
  let now=at(389);
  const seriesDays=series([-2880,-1440,0],{dataGranularity:'1d'});
  const history=createPreviewHistory({clock:()=>now,fetcher:async()=>{
    now=at(391);return Response.json(seriesDays);
  }});
  const out=await history(id,'1day');
  assert.equal(out.bars.length,2);
  assert.equal(out.bars.at(-1).sessionDate,'2026-12-10');
  assert.equal(out.history.asOf,'2026-12-10T21:00:00.000Z');
  assert.equal(out.history.stale,true);
  assert.equal(out.barsFetchedAt,iso(at(389)));
});

test('same listing requests coalesce, keep their age and reject a rollback or rate-limited update',async()=>{
  let now=at(15),count=0;
  const history=createPreviewHistory({clock:()=>now,fetcher:async(url,init)=>{
    count++;
    assert.equal(init.redirect,'error');
    assert.equal(url,'https://query1.finance.yahoo.com/v8/finance/chart/AAPL?range=5d&interval=5m');
    if(count===2)return Response.json(series([0,5]));
    if(count===3)return new Response('',{status:429,headers:{'Retry-After':'120'}});
    return Response.json(series());
  }});
  const read=()=>history(id,'5min');
  const [first,second]=await Promise.all([read(),read()]);
  assert.deepEqual(first,second);
  assert.equal(count,1);
  assert.equal((await read()).history.stale,false);
  now+=31000;
  const older=await read();
  assert.equal(count,2);
  assert.equal(older.history.asOf,first.history.asOf);
  assert.equal(older.history.stale,true);
  now+=16000;
  assert.equal((await read()).history.stale,true);
  now+=61000;
  assert.equal(await history('XNAS:AMD:USD','5min'),null);
  assert.equal((await read()).barsFetchedAt,first.barsFetchedAt);
  assert.equal(count,3);
  now+=61000;
  assert.equal((await read()).history.stale,false);
  assert.equal(count,4);
});

test('read limits and invalid history leave quote delivery independent',async()=>{
  let calls=0;
  const history=createPreviewHistory({clock:()=>at(25),fetcher:async()=>{
    calls++;return new Response('X'.repeat(524289));
  }});
  assert.equal(await history(id,'__proto__'),null);
  assert.equal(await history('XNAS:AAPL.US:USD','5min'),null);
  assert.equal(calls,0);
  assert.equal(await history(id,'5min'),null);
  assert.equal(await history(id,'5min'),null);
  assert.equal(calls,1);
});

test('retry a transient outage once for concurrent readers, never retry a provider pause or bad listing',async()=>{
  for(const mode of ['timeout','502','bad','pause']){
    let calls=0;
    const read=createPreviewHistory({clock:()=>at(15),fetcher:async()=>{
      if(++calls>1)return Response.json(series());
      if(mode==='timeout')throw new DOMException('slow','TimeoutError');
      if(mode==='bad')return Response.json(series(undefined,{symbol:'SPY'}));
      if(mode==='pause')return new Response('',{status:503,headers:{'retry-after':'120'}});
      return new Response('',{status:502});
    }});
    const [first,second]=await Promise.all([read(id,'5min'),read(id,'5min')]);
    assert.deepEqual(first,second);
    if(mode==='bad'||mode==='pause'){
      assert.equal(first,null);
      if(mode==='pause')assert.equal(await read(id,'1min'),null);
      assert.equal(calls,1);
    }else{
      assert.equal(calls,2);
      assert.equal(first.bars.length,3);
    }
  }
});
