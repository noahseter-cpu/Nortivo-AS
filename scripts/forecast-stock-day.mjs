// Walk-forward research. One model fitted before each open. New test names
// share dates with the later window, so every same-day label is embargoed.
import { readFileSync,writeFileSync,existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadPanel } from './study-stock-day.mjs';
import { forecastSession,fitPrior,predictionMetrics } from '../netlify/product/stock-day-forecast.mjs';
const dir=name=>new URL('../.local/engine/intraday/'+name,import.meta.url);
const hash=data=>createHash('sha256').update(data).digest('hex');
const mode=process.argv[2];
if(!['--lock','--evaluate','--verify'].includes(mode))throw Error('Use --lock, --evaluate, or --verify');
function persist(name,doc,create){
  const raw=JSON.stringify(doc,null,2)+'\n';
  if(create&&!existsSync(dir(name)))writeFileSync(dir(name),raw,{mode:0o600,flag:'wx'});
  else if(readFileSync(dir(name),'utf8')!==raw)throw Error('Study has changed: '+name);
  return hash(raw);
}
const universe=['INTC','MU','AVGO','QCOM','WMT','DIS','C','KO','GS','BA','F','PFE','ORCL','CSCO'];
const main=loadPanel(), later=loadPanel(true);
const history=[], diagnostics=[];
for(let i=1;i<main.sessions.length;i++){
  const day=main.sessions[i];
  const rows=forecastSession(day,main.sessions[i-1],main.symbols,fitPrior(history,day.date));
  if(day.date>='2026-07-01')diagnostics.push(...rows);
  history.push(...rows);
}
const files=['scripts/forecast-stock-day.mjs','scripts/study-stock-day.mjs','netlify/product/stock-day-forecast.mjs',
 'netlify/product/stock-day-replay.mjs',...['entry','filter','exit'].map(r=>'netlify/product/research-rules/stock-'+r+'.mjs')];
const code=files.map(path=>hash(readFileSync(new URL('../'+path,import.meta.url))));
const records=persist('forecast-history.json',history,mode==='--lock');
const review=predictionMetrics(diagnostics);
const lock=persist('forecast-lock.json',{code,universe,records,inputs:main.inputs,review},mode==='--lock');
console.log('Reused dates / rolling predictions',review);
if(mode!=='--lock'){
  // Keep September model fixed across all November/December dates and stocks.
  const model=fitPrior(history,later.sessions[1].date);
  const inputs={SPY:later.inputs.SPY,QQQ:later.inputs.QQQ};
  const grid=new Map(later.sessions.map(d=>[d.date,{...d,bars:{}}]));
  for(const symbol of universe){
    const raw=execFileSync('unzip',['-p',fileURLToPath(dir('transfer/'+symbol+'.zip')),symbol+'_1min_sample.csv'],
        {encoding:'utf8',maxBuffer:4000000});
    inputs[symbol]=hash(raw);
    for(const d of grid.values())d.bars[symbol]=Array(d.length).fill(null);
    const [header,...lines]=raw.trim().split(/\r?\n/);
    if(header!=='timestamp,open,high,low,close,volume')throw Error('Wrong header');
    for(const line of lines){
      const [t,...parts]=line.split(','),day=grid.get(t.slice(0,10));
      if(!day)continue;
      const i=60*Number(t.slice(11,13))+Number(t.slice(14,16))-570;
      if(i<0||i>=day.length)continue;
      const [open,high,low,close,volume]=parts.map(Number);
      if(!/^\d{4}-\d\d-\d\d \d\d:\d\d:00$/.test(t)||parts.length!==5||day.bars[symbol][i]||
         ![open,high,low,close,volume].every(Number.isFinite)||low<=0||volume<0||
         high<Math.max(open,close)||low>Math.min(open,close))throw Error('Invalid minute '+symbol+' '+t);
      day.bars[symbol][i]={open,high,low,close,volume};
    }
  }
  const days=[...grid.values()],forecasts=[];
  for(let i=1;i<days.length;i++)forecasts.push(...forecastSession(days[i],days[i-1],universe,model));
  const transfer=predictionMetrics(forecasts);
  persist('forecast-test.json',{lock,inputs,transfer,forecasts},mode==='--evaluate');
  console.log('New names / same dates',transfer);
}
