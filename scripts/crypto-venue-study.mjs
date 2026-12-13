// Fixed sample. Apply identical USD rules on each venue independently.
// This checks venue sensitivity. The same calendar is not a new holdout.
import { loadVenues } from './crypto-venues.mjs';
import { confirmationStudy,plan } from '../netlify/product/crypto-confirmation.mjs';
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const tapes=loadVenues();
if(tapes.length<2)throw Error('Two complete independent venue caches required.');
const results=tapes.map(data=>{
  const events=[];
  const rows=confirmationStudy(data,'venues',e=>events.push(e));
  const hash=createHash('sha256').update(JSON.stringify(data)).digest('hex');
  return {source:data.source,hash,rows,events};
});
writeFileSync(new URL('../.local/engine/venue-replay.json',import.meta.url),
  JSON.stringify({period:plan.venues,results},null,2),{flag:'wx',mode:0o600,flush:true});
for(const {source,rows} of results)console.table(rows.map(({years,...row})=>({source,...row})));
