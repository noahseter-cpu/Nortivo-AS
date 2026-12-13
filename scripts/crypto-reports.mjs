// Local files only. No submission, online charting or market access.
import { readFileSync, writeFileSync } from 'node:fs';
import { renderDailyReport } from './crypto-confirmation-report.mjs';
import { renderReport } from './crypto-replay-report.mjs';
import { createHash } from 'node:crypto';
const file=name=>new URL('../.local/engine/'+name,import.meta.url);
const text=name=>readFileSync(file(name),'utf8');
const ledger=name=>text(name+'.jsonl').trim().split('\n').map(line=>JSON.parse(line));
const load=name=>JSON.parse(text(name+'.json'));
const daily={},events={};
for(const key of ['archive','diagnostic']){
  const name='confirmed-v1/'+key;
  daily[key]=load(name);events[key]=ledger(name);
}
const weekly=load('weekly-v2/test');
if(createHash('sha256').update(text('weekly-v2/test.jsonl')).digest('hex')!==weekly.journalHash)
  throw Error('Replay journal mismatch.');
weekly.sensitivity.push(weekly.originalSizing);
writeFileSync(file('confirmed-v1/report.html'),renderDailyReport(daily,events,load('confirmed-v1/loss-review'),load('venue-replay')),{mode:0o600});
writeFileSync(file('weekly-v2/report.html'),renderReport(weekly,ledger('weekly-v2/test')),{mode:0o600});
