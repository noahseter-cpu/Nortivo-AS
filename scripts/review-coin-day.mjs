// Offline, post-selection diagnostics only. Never revise the cash selection from this.
import { createHash } from 'node:crypto';
import { readFileSync,writeFileSync,existsSync } from 'node:fs';
import { load } from '../.local/engine/coin-day/data.mjs';
import { rules } from '../.local/engine/coin-day/rules.mjs';
import { START,END,DAY,SPLIT,PRIMARY,SENSITIVITY,runPortfolio,validateWindow } from '../.local/engine/coin-day/replay.mjs';
const file=path=>new URL('../.local/engine/coin-day/'+path,import.meta.url);
const hash=b=>createHash('sha256').update(b).digest('hex');
const frozen=JSON.parse(readFileSync(file('selection.lock.json')));
const data=load();
for(const [name,expected] of Object.entries(frozen.sources)){
  if(!/^[a-zA-Z.]+$/.test(name)||hash(readFileSync(file(name)))!==expected)throw Error('Study source changed');
}
if(hash(JSON.stringify(data))!==frozen.dataSha256)throw Error('Price data changed');
const labels=['development','holdout'];
const summary={selection:frozen.selected},journal=[];
for(const [i,[begin,end]] of [[START+DAY,SPLIT],[SPLIT,END]].entries()){
  const bars=validateWindow(data,begin-DAY,end);
  const period=labels[i];
  summary[period]=[];
  for(const [key,rule] of Object.entries(rules)){
    const row=runPortfolio(bars,rule,begin,end,PRIMARY);
    const low=runPortfolio(bars,rule,begin,end,SENSITIVITY).summary;
    const x=row.summary;
    if(!i&&x.netPnl!==frozen.candidateScores[key].netPnl)throw Error('Development results did not reproduce');
    summary[period].push({key,...x,lowNet:low.netPnl});
    for(const item of row.journal)journal.push({period,key,...item});
    console.log(period,key,x.roundTrips,x.wins,x.losses,...[x.grossPnl,x.netPnl,low.netPnl].map(n=>n.toFixed(2)));
  }
}
for(const [fileName,raw] of [['counterfactuals.json',JSON.stringify(summary,null,2)],['counterfactuals.jsonl',journal.map(x=>JSON.stringify(x)).join('\n')+'\n']]){
  if(!existsSync(file(fileName)))writeFileSync(file(fileName),raw,{mode:0o600,flag:'wx'});
  else if(readFileSync(file(fileName),'utf8')!==raw)throw Error('Diagnostic replay mismatch');
}
