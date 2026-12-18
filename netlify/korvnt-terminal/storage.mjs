import { createDataVault } from '../security-core/vault.mjs';
import { hash, canonical, id, iso, missing, reject, DAY } from '../../services/korvnt-terminal/server/common.mjs';

export const OPERATIONS_ID = '72623417-9b7a-4c3e-82d5-6f27d5742610';
export const PREFIX = 'korvnt-terminal:v1:';
export const ORG = 'operations';
export const RETENTION = 7 * DAY;
const familyNames = new Set(['assets','sources','events','incidents','investigations','tickets','recoveries','audit','receipts','control']);
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
const clone = value => structuredClone(value);
const address = (family, recordId) => {
  if (!familyNames.has(family) || !identifier(recordId)) reject(400, 'INVALID_INPUT', 'Invalid record address.');
  return `${PREFIX}${ORG}:${family}:${recordId}`;
};

export function createHostedStorage({ store, env, now = Date.now }) {
  let vault;
  try { vault = createDataVault({keys: JSON.parse(env.KORVNT_VAULT_KEYS || '{}'), currentKeyId: env.KORVNT_VAULT_CURRENT, maxPlaintextBytes: 175000}); }
  catch { reject(503, 'UNAVAILABLE', 'Protected operations storage is unavailable.'); }
  const context = (family, recordId) => ({purpose:`korvnt.hosted.${family}`, ownerId:OPERATIONS_ID,
    recordId:hash(JSON.stringify([ORG, family, recordId]))});
  function decode(row, family, recordId) {
    if (!row) return null;
    if (row.ownerId !== OPERATIONS_ID || row.key !== address(family, recordId) || !Number.isSafeInteger(row.version) || row.version < 1
      || !(row.expiresAt == null || Number.isSafeInteger(row.expiresAt))) reject(503, 'UNAVAILABLE', 'Protected operations storage is unavailable.');
    const value = vault.open(row.value, context(family, recordId));
    if (value?.orgId !== ORG || value.family !== family || value.id !== recordId || !value.payload || typeof value.payload !== 'object' || Array.isArray(value.payload))
      reject(503, 'UNAVAILABLE', 'Protected operations storage is unavailable.');
    return { row, value: value.payload };
  }
  async function buffer({ families = [], records = [] } = {}) {
    const loaded = new Map(), staged = new Map(), partial = new Set();
    const key = (f, i) => `${f}:${i}`;
    async function get(f, i) {
      const k = key(f,i);
      if (!loaded.has(k)) loaded.set(k, decode(await store.product.get('audit', address(f,i)),f,i));
      return loaded.get(k);
    }
    await get('control', 'revision');
    // Fetches are bounded and ownership is verified again before decrypting any row.
    await Promise.all(families.map(async ([family, limit]) => {
      let afterKey, fetched = 0;
      while (fetched < limit + 1) {
        const rows = await store.product.list('audit', {ownerId:OPERATIONS_ID, prefix:`${PREFIX}${ORG}:${family}:`, limit:Math.min(1000,limit + 1 - fetched), ...(afterKey ? {afterKey} : {})});
        if (!Array.isArray(rows) || rows.length > Math.min(1000,limit + 1 - fetched)) reject(503,'UNAVAILABLE','Operations records are unavailable.');
        for (const row of rows) {
          const prefix = `${PREFIX}${ORG}:${family}:`;
          if (typeof row.key !== 'string' || !row.key.startsWith(prefix) || (afterKey && row.key <= afterKey)) reject(503,'UNAVAILABLE','Operations records are unavailable.');
          const recordId = row.key.slice(prefix.length), decoded = decode(row,family,recordId);
          loaded.set(key(family,recordId),decoded);
          afterKey = row.key;
        }
        fetched += rows.length;
        if (rows.length < 1000 || fetched >= limit + 1) break;
      }
      if (fetched > limit) partial.add(family);
    }));
    await Promise.all(records.map(([f,i]) => get(f,i)));
    function record(o,f,i) {
      if (o !== ORG) missing();
      address(f,i);
      const k = key(f,i), pending = staged.get(k), entry = loaded.get(k);
      if (pending) return clone(pending.value);
      if (!entry || (entry.row.expiresAt != null && entry.row.expiresAt <= now())) return null;
      return clone(entry.value);
    }
    function put(o,f,value,expiresAt) {
      if (o !== ORG || !value || typeof value !== 'object' || (value.orgId != null && value.orgId !== ORG)) missing();
      address(f,value.id);
      if (Buffer.byteLength(JSON.stringify(value)) > 170000) reject(409,'RECORD_LIMIT','This record has reached its supported storage limit.');
      const persistent = ['assets','sources'].includes(f);
      staged.set(key(f,value.id), {family:f,id:value.id,value:clone(value),expiresAt:expiresAt ?? (persistent ? null : now()+RETENTION)});
      return value;
    }
    const priorReceipt = (o,actor,action,requestId,digest) => {
      if (typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(requestId)) reject(400,'REQUEST_ID_REQUIRED','A valid request identifier is required.');
      const receipt = record(o,'receipts',hash(JSON.stringify([o,actor,action,requestId])));
      if (receipt && receipt.digest !== digest) reject(409,'REQUEST_CONFLICT','Request identifier already used.');
      return receipt ? receipt.result : null;
    };
    const api = {
      config:{kind:'private',websiteHosts:['nortivo.no','korvnt.no','invest.nortivo.no']}, record, put,
      preload:records=>Promise.all(records.map(([f,i])=>get(f,i))),
      need:(o,f,i) => record(o,f,i) ?? missing(),
      list(o,f,{from='',to='~~~~',limit=2000}={}) {
        const ids = new Set([...loaded.keys(),...staged.keys()].filter(k=>k.startsWith(f+':')).map(k=>k.slice(f.length+1)));
        const items = [...ids].map(i=>record(o,f,i)).filter(Boolean).filter(v=>{const stamp=v.observedAt||v.updatedAt||v.createdAt||'';return stamp>=from&&stamp<=to;})
          .sort((a,b)=>(b.observedAt||b.updatedAt||b.createdAt||'').localeCompare(a.observedAt||a.updatedAt||a.createdAt||'')||a.id.localeCompare(b.id));
        return {items:items.slice(0,limit),partial:partial.has(f)||items.length>limit};
      },
      transaction(work) {
        const before = new Map(staged);
        try { return work(); } catch(error) {staged.clear();for(const [k,v] of before) staged.set(k,v);throw error;}
      },
      audit(o,actor,action,recordId,time) {
        return put(o,'audit',{id:`audit-${String(9999999999999-time).padStart(13,'0')}-${id('a').slice(2)}`,orgId:o,actor,action,recordId,createdAt:iso(time)});
      },
      priorReceipt,
      once(o,actor,action,requestId,digest,work) {
        return api.transaction(()=>{
          const prior=priorReceipt(o,actor,action,requestId,digest); if(prior)return prior;
          const result=work();
          put(o,'receipts',{id:hash(JSON.stringify([o,actor,action,requestId])),digest,result});
          return result;
        });
      },
      async flush() {
        if (!staged.size) return;
        const revision=loaded.get(key('control','revision'));
        put(ORG,'control',{id:'revision',sequence:(revision?.value.sequence||0)+1},null);
        // Control revision serializes read-dependent domain changes, audit and receipts.
        const changes=[...staged.values()].map(p=>({ns:'audit',key:address(p.family,p.id),ownerId:OPERATIONS_ID,
          expectedVersion:loaded.get(key(p.family,p.id))?.row.version??null,
          value:vault.seal({orgId:ORG,family:p.family,id:p.id,payload:p.value},context(p.family,p.id)),
          expiresAt:p.family==='control'&&p.id==='revision'?null:p.expiresAt}));
        if(changes.length>32)reject(409,'RECORD_LIMIT','This operation exceeds the record limit.');
        const result=await store.product.transact(changes);
        if(result?.status!=='applied')reject(result?.status==='conflict'?409:503,result?.status==='conflict'?'RETRY_REQUIRED':'UNAVAILABLE','Reload and retry with the same request identifier.');
        staged.clear();
      },
    };
    return api;
  }
  return {buffer};
}

// Physical expiry cleanup is intentionally restricted to this adapter's reserved
// owner, namespace and prefix. Generic product storage behavior stays unchanged.
export async function pruneHostedExpiry(env, time, fetcher=fetch) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return {deleted:0};
  const base=new URL(env.SUPABASE_URL);
  if(base.protocol!=='https:'||base.pathname!=='/'||base.username||base.password)throw Error('Storage unavailable.');
  const key=env.SUPABASE_SERVICE_ROLE_KEY;
  const headers={apikey:key,...(key.startsWith('sb_secret_')?{}:{Authorization:`Bearer ${key}`})};
  const query=new URLSearchParams({ns:'eq.audit',owner_id:`eq.${OPERATIONS_ID}`,key:`like.${PREFIX}${ORG}:*`,expires_at:`lte.${time}`,select:'key',order:'key',limit:'256'});
  const result=await fetcher(`${base.origin}/rest/v1/product_records?${query}`,{headers,signal:AbortSignal.timeout(5000),redirect:'error'});
  if(!result.ok)throw Error('Storage unavailable.');
  const rows=await result.json();
  const invalid=()=>{throw Error('Storage unavailable.');};
  if(!Array.isArray(rows)||rows.length>256||rows.some(r=>typeof r?.key!=='string'||r.key.length>160||!r.key.startsWith(`${PREFIX}${ORG}:`)||!/^[A-Za-z0-9:_-]+$/.test(r.key)))invalid();
  if(!rows.length)return {deleted:0};
  // Bound the encoded request line even for full pages of long keys. All
  // batches share one deadline, and each DELETE rechecks the expiry.
  const signal=AbortSignal.timeout(5000);
  let deleted=0;
  for(let offset=0;offset<rows.length;offset+=32){
    const keys=new Set(rows.slice(offset,offset+32).map(row=>row.key));
    const remove=new URLSearchParams({ns:'eq.audit',owner_id:`eq.${OPERATIONS_ID}`,key:`in.(${[...keys].join(',')})`,expires_at:`lte.${time}`,select:'key'});
    const removed=await fetcher(`${base.origin}/rest/v1/product_records?${remove}`,{
      method:'DELETE',headers:{...headers,Prefer:'return=representation'},signal,redirect:'error',
    });
    if(!removed.ok)invalid();
    // Renewal or another worker may have removed a candidate from this batch.
    const confirmed=await removed.json();
    if(!Array.isArray(confirmed)||confirmed.some(row=>!keys.delete(row?.key)))invalid();
    deleted+=confirmed.length;
  }
  return {deleted};
}

export const receiptAddress=(actor,action,requestId)=>['receipts',hash(JSON.stringify([ORG,actor,action,requestId]))];
export const digest=value=>hash(JSON.stringify(canonical(value)));
