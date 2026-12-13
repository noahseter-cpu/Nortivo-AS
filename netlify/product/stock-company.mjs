import {researchCompanies} from '../../dist/assets/invest/research-directory.mjs';
import {isLocalRuntime} from '../terminal/security.mjs';
import {readJsonResponse} from './providers-core.mjs';
import {stockFundamentals} from './stock-fundamentals.mjs';

const issuers=new Map(researchCompanies.filter(c=>c.type==='equity'&&c.exchange==='Nasdaq'&&/^\d{10}$/.test(c.cik))
  .map(c=>['XNAS:'+c.symbol+':USD',c.cik]));
const cache=new WeakMap(),day=86_400_000,ttl=15*60_000,maxBytes=12_000_000;
const empty=()=>({status:'unavailable',source:null,period:null,availableAt:null,url:null,
  revenueGrowthPct:null,marginPct:null,marginChangePp:null,incomeGrowthPct:null});
const round=value=>Number.isFinite(value)?Number(value.toFixed(2)):null;
const growth=(current,previous)=>previous>0&&Number.isFinite(current)?round(100*(current/previous-1)):null;

function annual(id,now){
  const {filing}=stockFundamentals(id,now);
  if(!filing)return empty();
  const {source,period,availableAt,url,metrics}=filing;
  const values=new Map(metrics.map(m=>[m.label,Number.parseFloat(m.value)]));
  return {status:'annual',source,period,availableAt,url,
    revenueGrowthPct:round(values.get('Revenue YoY')),marginPct:round(values.get('Operating margin')),
    marginChangePp:round(values.get('Margin change YoY')),incomeGrowthPct:round(values.get('Net income YoY'))};
}

function date(s){
  if(typeof s!=='string'||!/^\d{4}-\d\d-\d\d$/.test(s))return NaN;
  const t=Date.parse(s);
  return Number.isFinite(t)&&new Date(t).toISOString().startsWith(s)?t:NaN;
}

const revenues=['RevenueFromContractWithCustomerExcludingAssessedTax','Revenues','SalesRevenueNet'];
const operating='OperatingIncomeLoss',income='NetIncomeLoss';

// A 10-Q can include a quarter and a year-to-date column ending on the same day.
// Retain only quarterly USD facts. Pair the prior year from the same accession
// so later restatements cannot leak back into an earlier reading.
function quarter(data,cik,now){
  if(!['string','number'].includes(typeof data?.cik)||!/^\d{1,10}$/.test(String(data.cik))||
     String(data.cik).padStart(10,'0')!==cik)return null;
  const facts=data.facts?.['us-gaap'],reports=new Map();
  for(const tag of [...revenues,operating,income]){
    const rows=facts?.[tag]?.units?.USD;
    if(!Array.isArray(rows)||rows.length>10000)continue;
    for(const row of rows){
      if(!['10-Q','10-Q/A'].includes(row?.form)||typeof row.accn!=='string'||!/^\d{10}-\d\d-\d{6}$/.test(row.accn))continue;
      const filed=date(row.filed),start=date(row.start),end=date(row.end),days=(end-start)/day+1;
      // Date-only filings become eligible after the entire filing day in New York.
      const available=filed+day+5*3600000;
      if(!(days>=84&&days<=98&&end<filed&&filed-end<=480*day&&available<=now))continue;
      if(!reports.has(row.accn))reports.set(row.accn,{accn:row.accn,form:row.form,filed,available,periods:new Map()});
      const report=reports.get(row.accn);
      if(report.filed!==filed||report.form!==row.form)report.conflict=true;
      const key=row.start+'/'+row.end;
      if(!report.periods.has(key))report.periods.set(key,{start,end,period:row.end,values:new Map()});
      const {values}=report.periods.get(key);
      // Conflicting duplicates are unknown even when a third value agrees.
      const conflict=values.has(tag)&&values.get(tag)!==row.val;
      values.set(tag,conflict||!Number.isFinite(row.val)?null:row.val);
    }
  }
  const candidates=[];
  for(const report of reports.values()){
    if(report.conflict)continue;
    const periods=[...report.periods.values()].sort((a,b)=>b.end-a.end);
    const current=periods[0];
    if(report.filed-current.end>100*day||periods[1]?.end===current.end)continue;
    const prior=periods.filter(p=>[current.start-p.start,current.end-p.end].every(d=>d>=357*day&&d<=373*day));
    if(prior.length!==1)continue;
    const a=current.values,b=prior[0].values;
    const tag=revenues.find(k=>a.get(k)>0&&b.get(k)>0);
    if(!tag||![a.get(operating),b.get(operating)].every(Number.isFinite))continue;
    const margin=100*a.get(operating)/a.get(tag),priorMargin=100*b.get(operating)/b.get(tag);
    const {accn,form,available}=report;
    candidates.push({status:'quarter',source:'SEC Form '+form,period:current.period,availableAt:new Date(available).toISOString(),
      url:'https://www.sec.gov/Archives/edgar/data/'+Number(cik)+'/'+accn.replaceAll('-','')+'/'+accn+'-index.html',
      revenueGrowthPct:growth(a.get(tag),b.get(tag)),marginPct:round(margin),
      marginChangePp:round(margin-priorMargin),incomeGrowthPct:growth(a.get(income),b.get(income))});
  }
  candidates.sort((a,b)=>b.period.localeCompare(a.period)||b.availableAt.localeCompare(a.availableAt));
  return candidates[0]??null;
}

// https://www.sec.gov/search-filings/edgar-application-programming-interfaces
async function readQuarter(fetcher,agent,cik,now){
  const url='https://data.sec.gov/api/xbrl/companyfacts/CIK'+cik+'.json';
  const response=await fetcher(url,{method:'GET',credentials:'omit',redirect:'error',
    signal:AbortSignal.timeout(4000),headers:{'User-Agent':agent,Accept:'application/json'}});
  if(response.status!==200||response.redirected||(response.url&&response.url!==url)||
     Number(response.headers.get('content-length'))>maxBytes||
     !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')||'')){
    await response.body?.cancel();
    return null;
  }
  return quarter(await readJsonResponse(response,maxBytes),cik,now);
}

export async function companyEvidence(ctx,instrumentId){
  const cik=issuers.get(instrumentId),now=ctx.clock?.()??ctx.now??Date.now();
  if(!cik||!Number.isSafeInteger(now))return empty();
  const fallback=annual(instrumentId,now);
  const env=ctx.env??{},agent=env.SEC_USER_AGENT,fetcher=ctx.publicFetcher??globalThis.fetch;
  if(!isLocalRuntime(env)||env.PRODUCT_PUBLIC_EVENTS!=='true'||typeof fetcher!=='function'||
     typeof agent!=='string'||!/^[\x20-\x7e]{1,180}$/.test(agent)||!/\S +[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(agent))return fallback;
  let entries=cache.get(fetcher);
  if(!entries)cache.set(fetcher,entries=new Map());
  let record=entries.get(cik);
  if(!record||now<record.start||now-record.start>=ttl){
    record={start:now,promise:readQuarter(fetcher,agent,cik,now).catch(()=>null)};
    entries.set(cik,record);
  }
  const q=await record.promise;
  return q&&(!fallback.period||q.period>fallback.period)?{...q}:fallback;
}
