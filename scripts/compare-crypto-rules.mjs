// Local only. Write the selection before evaluating any reserved portfolio.
// Replays can confirm saved results but never silently replace them.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { loadArchive, loadReserve } from './crypto-archive.mjs';
import { loadHistory } from './crypto-history.mjs';
import { loadVenues } from './crypto-venues.mjs';
import { windows, compareDaily, rankRules } from '../netlify/product/strategy-comparison.mjs';
import { decide as adaptive } from '../netlify/product/research-rules/adaptive.mjs';
import { decide as trend } from '../netlify/product/research-rules/trend.mjs';
import { decide as reversal } from '../netlify/product/research-rules/reversal.mjs';
import { decide as reversal2 } from '../netlify/product/research-rules/reversal2.mjs';

const mode = process.argv[2];
if (!['--lock','--evaluate','--verify'].includes(mode)) throw Error('Choose --lock, --evaluate or --verify');
const rules = { trend, adaptive, reversal, reversal2 };
const dir = new URL('../.local/engine/comparison/', import.meta.url);
const file = name => new URL(name, dir);
const hash = data => createHash('sha256').update(data).digest('hex');
const json = data => JSON.stringify(data,null,2)+'\n';
const save = (name, data, create) => {
  if (create && !existsSync(file(name))) {
    writeFileSync(file(name),data,{mode:0o600,flag:'wx'});
  } else if (readFileSync(file(name),'utf8') !== data) {
    throw Error('Changed replay: '+name+'. Preserve prior trials in a separate study.');
  }
};
if (mode === '--lock') mkdirSync(dir,{recursive:true,mode:0o700});
const modules = ['../netlify/product/strategy-comparison.mjs',
  ...Object.keys(rules).map(k=>'../netlify/product/research-rules/'+k+'.mjs'),
  'compare-crypto-rules.mjs','crypto-archive.mjs','crypto-history.mjs','crypto-venues.mjs','../netlify/product/crypto-data.mjs'];
const code = Object.fromEntries(modules.map(name=>[name,hash(readFileSync(new URL(name,import.meta.url)))]));
function evaluate({source,series},window,name,create) {
  const log = [];
  const rows = compareDaily(series,rules,window,e=>log.push(JSON.stringify(e)));
  const ledger = log.join('\n')+'\n';
  save(name+'.jsonl',ledger,create);
  const [start,end]=windows[window].map(Date.parse);
  const inputs = Object.entries(series).map(([pair,bars])=>[pair,bars.filter(b=>b.time>=start-220*86400000&&b.time<end)]);
  return {source,pairs:Object.keys(series),window,name,dates:windows[window],
    inputHash:hash(JSON.stringify(inputs)),ledgerHash:hash(ledger),rows};
}
const development=evaluate(loadArchive(),'development','development',mode==='--lock');
const validation=evaluate(loadHistory(),'validation','validation',mode==='--lock');
const ranking=rankRules(development.rows,validation.rows);
const selection=ranking.find(x=>x.eligible)?.rule??'cash';
const lock=json({code,windows,development,validation,ranking,selection});
save('lock.json',lock,mode==='--lock');
console.log('Locked selection:',selection,ranking);
let runs=[development,validation];
if (mode!=='--lock') {
  const reserve=loadReserve();
  const create=mode==='--evaluate';
  const crossAsset=evaluate(reserve,'crossAsset','cross-asset',create);
  const recent=evaluate(reserve,'recent','recent',create);
  const venues=loadVenues().map((v,i)=>evaluate(v,'venue','source-'+i,create));
  const results={lockHash:hash(lock),selection,crossAsset,recent,venues};
  save('results.json',json(results),create);
  runs=[crossAsset,recent,...venues];
}
for (const run of runs) {
  console.log(run.name,run.source,'net% / DD% / doubled% / delayed% / after Fed% / # skipped / W-L / less best USD');
  for (const r of run.rows) console.log(r.rule,...[r.netPct,r.drawdownPct,r.doublePct,r.delayedPct,r.fedPausePct].map(n=>n.toFixed(2)),
    r.paused,r.wins+'-'+r.losses,r.withoutBestUSD.toFixed(2));
}
