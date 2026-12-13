import { isLocalRuntime } from '../terminal/security.mjs';
import { readJsonResponse } from './providers-core.mjs';

// Dated research coverage only. Never derive a host, path or filing issuer
// from arbitrary search terms, a client-supplied CIK or a primaryDocument URL.
const issuers = new Map([
  ['XNAS:AAPL:USD','0000320193'], ['XNAS:MSFT:USD','0000789019'],
  ['XNAS:NVDA:USD','0001045810'], ['XNAS:AMZN:USD','0001018724'],
  ['XNAS:GOOGL:USD','0001652044'], ['XNAS:META:USD','0001326801'],
  ['XNAS:TSLA:USD','0001318605'],
]);
const requests = new WeakMap();
const ttl = 15 * 60_000;
const nyDay = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const iso = ms=>new Date(ms).toISOString();
const result = (status,asOf=null,items=[])=>({source:'SEC EDGAR',status,asOf,items});

function validDate(day) {
  return typeof day==='string' && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) && iso(Date.parse(day)).slice(0,10)===day;
}

// https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data
// An after-hours acceptance can be disseminated on the following business day.
// Without a same-day zoned timestamp, wait until the entire ET filing day has
// elapsed. This is an availability bound, never an assumed midnight release.
function publication(day,accepted) {
  if (!validDate(day)) return null;
  const fallback=Date.parse(day)+29*3_600_000;
  if (accepted==null || accepted==='') return {time:fallback,approximate:true};
  if (typeof accepted!=='string' || !validDate(accepted.slice(0,10)) ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)?$/.test(accepted)) return null;
  if (!/(?:Z|[+-]\d\d:\d\d)$/.test(accepted)) return {time:fallback,approximate:true};
  const time=Date.parse(accepted);
  if (!Number.isFinite(time)) return null;
  const local=nyDay.format(time);
  if (local>day) return null;
  return local===day ? {time,approximate:false} : {time:fallback,approximate:true};
}

function normalize(data,cik,symbol,now) {
  const i=Array.isArray(data?.tickers) ? data.tickers.indexOf(symbol) : -1;
  const rows=data?.filings?.recent;
  if (i<0 || !Array.isArray(data.exchanges) || data.exchanges[i]!=='Nasdaq' ||
      !['string','number'].includes(typeof data.cik) || String(data.cik).padStart(10,'0')!==cik ||
      !Array.isArray(rows?.form) || rows.form.length>5000) return result('unavailable');
  const aligned=col=>Array.isArray(col) && col.length===rows.form.length;
  if (!aligned(rows.filingDate) || !aligned(rows.accessionNumber) ||
      [rows.acceptanceDateTime,rows.items].some(col=>col!=null&&!aligned(col))) return result('unavailable');
  const items=new Map();
  for (const [index,form] of rows.form.entries()) {
    if (typeof form!=='string' || !/^(?:8-K|10-K|10-Q|6-K|20-F)(?:\/A)?$/.test(form)) continue;
    const accession=rows.accessionNumber[index],day=rows.filingDate[index];
    if (typeof accession!=='string'||!/^\d{10}-\d{2}-\d{6}$/.test(accession)||items.has(accession)) continue;
    const published=publication(day,rows.acceptanceDateTime?.[index]);
    if (!published || published.time>now) continue;
    const raw=rows.items?.[index];
    const codes=typeof raw==='string' && raw.length<=160 && /^\d{1,2}\.\d\d(?:, *\d{1,2}\.\d\d)*$/.test(raw)
      ? raw.split(/, */) : [];
    const title='Form '+form+(codes.length ? (codes.length===1?' · Item ':' · Items ')+codes.join(', ') : '')+
      (published.approximate?' · Filed '+day+' (time unavailable)':'');
    const url='https://www.sec.gov/Archives/edgar/data/'+Number(cik)+'/'+accession.replaceAll('-','')+'/'+accession+'-index.html';
    items.set(accession,{title,url,publishedAt:iso(published.time)});
  }
  return result('checked',iso(now),[...items.values()].sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt)).slice(0,4));
}

// Public metadata only. This transport is independent of customer quote feeds.
// https://www.sec.gov/search-filings/edgar-application-programming-interfaces
async function load(fetcher,agent,cik,symbol,clock) {
  const url='https://data.sec.gov/submissions/CIK'+cik+'.json';
  const response=await fetcher(url,{method:'GET',credentials:'omit',redirect:'error',
    signal:AbortSignal.timeout(4000),headers:{'User-Agent':agent,Accept:'application/json'}});
  if (response.status!==200 || response.redirected || (response.url && response.url!==url) ||
      Number(response.headers.get('content-length'))>1_000_000 ||
      !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')||'')) {
    await response.body?.cancel();
    return result('unavailable');
  }
  return normalize(await readJsonResponse(response,1_000_000),cik,symbol,clock());
}

export async function stockDisclosures(ctx,instrumentId) {
  const env=ctx.env??{}, agent=env.SEC_USER_AGENT;
  if (!isLocalRuntime(env) || env.PRODUCT_PUBLIC_EVENTS!=='true' || typeof agent!=='string' ||
      !/^[\x20-\x7e]{1,180}$/.test(agent) || !/\S +[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(agent)) return result('disabled');
  const cik=issuers.get(instrumentId);
  if (!cik) return result('unsupported');
  const fetcher=ctx.publicFetcher??globalThis.fetch;
  if (typeof fetcher!=='function') return result('unavailable');
  const clock=()=>ctx.clock?.()??ctx.now??Date.now();
  const now=clock();
  let byIssuer=requests.get(fetcher);
  if (!byIssuer) requests.set(fetcher,byIssuer=new Map());
  // Sharing only the sanitized result prevents response and caller mutations
  // from leaking between runs. Failures also cool down before another request.
  let record=byIssuer.get(cik);
  if (!record || now<record.start || now-record.start>=ttl) {
    const promise=load(fetcher,agent,cik,instrumentId.split(':')[1],clock).catch(()=>result('unavailable'));
    byIssuer.set(cik,record={start:now,promise});
  }
  return structuredClone(await record.promise);
}
