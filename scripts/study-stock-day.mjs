// Private CSV + ZIP samples. Offline and deterministic. Never sends orders.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stockPortfolio, stockStudyEligible, intradayRules } from '../netlify/product/stock-day-replay.mjs';
import { usMarketSession } from '../netlify/research/us-market-session.mjs';

const file=name=>new URL('../.local/engine/intraday/'+name, import.meta.url);
const hash=data=>createHash('sha256').update(data).digest('hex');
// AMZN had negative prices in the first source. Use it only in the independent sample.
const primary=['AAPL','AMD','META','MSFT','NVDA','TSLA'];
const additional=['AMZN','BAC','GOOGL','JPM','NFLX','XOM'];
function readCsv(symbol,later){
  if(!later)return readFileSync(file('samples/'+symbol+'.csv'),'utf8');
  return execFileSync('unzip',['-p',fileURLToPath(file(symbol+'.zip')),symbol+'_1min_sample.csv'],
    {encoding:'utf8',maxBuffer:4000000});
}

export function loadPanel(later=false){
  const refs=later?['SPY','QQQ']:['SPX500','NAS100'];
  const symbols=later?[...primary,...additional]:primary;
  const first=later?'2026-11-27':'2026-03-26',last=later?'2026-12-11':'2026-09-25';
  const grid=new Map(),inputs={},gaps={};
  for(let d=Date.parse(first);d<=Date.parse(last);d+=86400000){
    const session=usMarketSession(d+16*3600000);
    if(!session.open)continue;
    const date=new Date(d).toISOString().slice(0,10);
    // Spring and summer panel timestamps are UTC during US daylight time.
    // November and December sample timestamps are already New York wall time.
    const length=(Date.parse(session.closesAt)-d)/60000-(later?870:810);
    if(![210,390].includes(length))throw Error('Session clock mismatch');
    grid.set(date,{date,length,bars:{}});
  }
  for(const symbol of [...refs,...symbols]){
    const key=symbol===refs[0]?'spy':symbol===refs[1]?'qqq':null;
    const source=readCsv(symbol,later);
    inputs[symbol]=hash(source);
    for(const day of grid.values())(key?day:day.bars)[key??symbol]=Array(day.length).fill(null);
    const [header,...lines]=source.trim().split(/\r?\n/);
    if(!/^(datetime|timestamp),open,high,low,close,volume$/.test(header))throw Error('Unknown columns');
    for(const line of lines){
      const [stamp,...parts]=line.split(',');
      const day=grid.get(stamp.slice(0,10));
      if(!day)continue;
      if(!(later?/^\d{4}-\d\d-\d\d \d\d:\d\d:00$/:/^\d{4}-\d\d-\d\dT\d\d:\d\d:00\+00:00$/).test(stamp))throw Error('Unknown clock');
      const index=Number(stamp.slice(11,13))*60+Number(stamp.slice(14,16))-(later?570:810);
      if(index<0||index>=day.length)continue;
      const rows=(key?day:day.bars)[key??symbol];
      const [open,high,low,close,volume]=parts.map(Number);
      if(rows[index]||parts.length!==5||![open,high,low,close,volume].every(Number.isFinite)||
        low<=0||volume<0||high<Math.max(open,close)||low>Math.min(open,close))throw Error('Bad or duplicate minute '+symbol+' '+stamp);
      if(rows[index-1]&&Math.abs(open/rows[index-1].close-1)>.08)throw Error('Check discontinuity '+symbol+' '+stamp);
      rows[index]={open,high,low,close,volume};
    }
    gaps[symbol]=[...grid.values()].reduce((n,d)=>n+(key?d:d.bars)[key??symbol].filter(x=>!x).length,0);
    if([...grid.values()].some(d=>(key?d:d.bars)[key??symbol].every(x=>!x)))throw Error('Missing entire trading session '+symbol);
  }
  return {inputs,gaps,refs,symbols,sessions:[...grid.values()]};
}

function save(name,data,canCreate){
  const raw=JSON.stringify(data,null,2)+'\n';
  if(canCreate&&!existsSync(file(name)))writeFileSync(file(name),raw,{flag:'wx',mode:0o600});
  else if(readFileSync(file(name),'utf8')!==raw)throw Error('Study changed. Keep previous results and version the next experiment separately: '+name);
  return hash(raw);
}
function score(panel,sessions,symbols,name,canCreate){
  const rows=[];
  const entries={};
  for(const rule of Object.keys(intradayRules)){
    const {journal,daily,summary}=stockPortfolio(sessions,symbols,rule);
    const stress=stockPortfolio(sessions,symbols,rule,{bps:4}).summary;
    const delay=stockPortfolio(sessions,symbols,rule,{lag:3}).summary;
    const stressed=stockPortfolio(sessions,symbols,rule,{bps:4,lag:3}).summary;
    const eligible=stockStudyEligible(rule,summary,stress,delay,stressed);
    rows.push({rule,...summary,double:stress.net,delayed:delay.net,both:stressed.net,eligible});
    entries[rule]={journal,daily};
  }
  const journalHash=save(name+'-journal.json',entries,canCreate);
  console.log(name,sessions[1].date,sessions.at(-1).date,symbols.length+' stocks');
  for(const r of rows)console.log(r.rule,r.trades,r.wins+'W/'+r.losses+'L',...[r.net,r.double,r.delayed,r.both,r.withoutBest,r.drawdownPct].map(x=>x.toFixed(2)),r.missing,r.eligible);
  return {name,start:sessions[1].date,end:sessions.at(-1).date,symbols,refs:panel.refs,rows,journalHash};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const mode=process.argv[2];
  if(!['--lock','--evaluate','--verify'].includes(mode))throw Error('Use --lock, --evaluate or --verify');
  const code=['scripts/study-stock-day.mjs','netlify/research/us-market-session.mjs','netlify/product/stock-day-replay.mjs',
    ...['entry','exit','filter'].map(x=>'netlify/product/research-rules/stock-'+x+'.mjs')].map(path=>hash(readFileSync(new URL('../'+path,import.meta.url))));
  const panel=loadPanel();
  const n=panel.sessions.findIndex(x=>x.date>='2026-07-01');
  if(n<2)throw Error('Missing development period');
  const training=score(panel,panel.sessions.slice(0,n),primary,'development',mode==='--lock');
  const selection=training.rows.filter(r=>r.eligible).sort((a,b)=>b.both-a.both)[0]?.rule??'cash';
  console.log('Frozen selection',selection);
  const lock=save('stock-lock.json',{code,inputs:panel.inputs,gaps:panel.gaps,training,selection},mode==='--lock');
  if(mode!=='--lock'){
    const later=loadPanel(true),create=mode==='--evaluate';
    const test=score(panel,panel.sessions.slice(n-1),primary,'test',create);
    const replication=score(later,later.sessions,primary,'later',create);
    const transfer=score(later,later.sessions,additional,'additional',create);
    save('stock-results.json',{lock,selection,inputs:later.inputs,gaps:later.gaps,test,replication,transfer},create);
  }
}
