import { createHash } from 'node:crypto';
import { openSync,closeSync,mkdirSync,writeSync,writeFileSync,readFileSync } from 'node:fs';
import { confirmationStudy,plan } from '../netlify/product/crypto-confirmation.mjs';
import { loadArchive } from './crypto-archive.mjs';
import { loadHistory } from './crypto-history.mjs';
const dir=new URL('../.local/engine/confirmed-v1/',import.meta.url);
mkdirSync(dir,{recursive:true,mode:0o700});
const save=(name,data)=>writeFileSync(new URL(name,dir),JSON.stringify(data,null,2)+'\n',{mode:0o600,flag:'wx',flush:true});
const hash=x=>createHash('sha256').update(x).digest('hex');
const fingerprint=hash(readFileSync(new URL('../netlify/product/crypto-confirmation.mjs',import.meta.url)));
save('plan.json',{plan,fingerprint});
for(const [name,load] of [['archive',loadArchive],['diagnostic',loadHistory]]){
  const history=load();
  const fd=openSync(new URL(name+'.jsonl',dir),'wx',0o600);
  try{
    const rows=confirmationStudy(history,name,e=>writeSync(fd,JSON.stringify(e)+'\n'));
    save(name+'.json',{window:name,fingerprint,historyHash:hash(JSON.stringify(history)),rows});
    console.log(name);
    console.table(rows.map(({years,...stats})=>stats));
  }finally{closeSync(fd);}
}
