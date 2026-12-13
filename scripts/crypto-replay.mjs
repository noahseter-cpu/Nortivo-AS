// Offline experiment. Run --validate before --evaluate. The lock covers the
// entire engine, record of validation decisions, protocol and exact data.
import { createHash } from 'node:crypto';
import { closeSync,readFileSync,writeFileSync,mkdirSync,openSync,writeSync } from 'node:fs';
import { loadHistory } from './crypto-history.mjs';
import { protocol, replay } from '../netlify/product/crypto-replay.mjs';
const mode=process.argv[2];
if(!['--validate','--evaluate','--report'].includes(mode)||process.argv.length!==3)
  throw Error('Use --validate, then --evaluate. Use --report to render a completed run.');
const dir=new URL('../.local/engine/weekly-v2/',import.meta.url);
const file=name=>new URL(name,dir);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const save=(name,obj)=>writeFileSync(file(name),JSON.stringify(obj,null,2)+'\n',{flag:'wx',mode:0o600,flush:true});
const read=name=>JSON.parse(readFileSync(file(name),'utf8'));
const fingerprint=hash(Buffer.concat(['../netlify/product/crypto-replay.mjs','../netlify/product/crypto-data.mjs',
  './crypto-history.mjs','./crypto-replay.mjs'].map(path=>readFileSync(new URL(path,import.meta.url)))));
const data=loadHistory(),cacheHash=hash(JSON.stringify(data));
mkdirSync(dir,{recursive:true,mode:0o700});
function simulate(through){
  const filename=through+'.jsonl';
  const fd=openSync(file(filename),'wx',0o600);
  try{
    // Append before the simulation advances. The journal never edits a
    // forecast with a later label. Entry / exit events have separate rows.
    const emit=event=>writeSync(fd,JSON.stringify(event)+'\n');
    const summary=replay(data,{through,emit});
    const sensitivity=protocol.reviewDays.map(lookback=>replay(data,{through,lookback}));
    // Preserve the original larger sleeve as a diagnostic. It cannot select
    // a replacement after the reduced allocation has been locked.
    const originalSizing=replay(data,{through,allocation:25});
    return {...summary,sensitivity,originalSizing,protocol,fingerprint,cacheHash,journalHash:hash(readFileSync(file(filename)))};
  }finally{closeSync(fd);}
}
function validationLock(){
  const lock=read('validation.json');
  if(lock.fingerprint!==fingerprint||lock.cacheHash!==cacheHash||
     lock.journalHash!==hash(readFileSync(file('validation.jsonl'))))throw Error('Engine, cache or validation log changed. Use a new experiment.');
  const result=replay(data,{through:'validation'});
  if(result.selected!==lock.selected||JSON.stringify(result.stages)!==JSON.stringify(lock.stages))throw Error('Validation did not reproduce.');
  return lock;
}
if(mode==='--validate'){
  const lock=simulate('validation');
  save('validation.json',lock);
  console.log('Locked',lock.selected,lock.fingerprint,lock.journalHash);
  console.table(lock.stages.at(-1).rows);
}else if(mode==='--evaluate'){
  const lock=validationLock(),summary=simulate('test');
  if(summary.selected!==lock.selected||JSON.stringify(summary.stages.slice(0,2))!==JSON.stringify(lock.stages))
    throw Error('Pre-test decisions changed.');
  save('test.json',summary);
  console.log('Frozen choice',summary.selected);
  console.table(summary.stages.at(-1).rows);
}else{
  const lock=validationLock(),summary=read('test.json'),log=readFileSync(file('test.jsonl'));
  if(summary.selected!==lock.selected||hash(log)!==summary.journalHash||
    summary.fingerprint!==fingerprint||summary.cacheHash!==cacheHash)throw Error('Inconsistent replay files.');
  const {renderReport}=await import('./crypto-replay-report.mjs');
  const events=log.toString().trim().split('\n').map(line=>JSON.parse(line));
  writeFileSync(file('report.html'),renderReport(summary,events),{mode:0o600});
  console.log('Private replay report',file('report.html').pathname);
}
