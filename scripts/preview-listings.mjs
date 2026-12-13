// Loopback only. These Nasdaq Trader symbol directories contain listing
// metadata, never prices. Pin both files to the same verified Dec 11 snapshot.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {researchCompanies} from '../dist/assets/invest/research-directory.mjs';

const directory=new URL('../.local/engine/team/rounds/20261212T2203Z/S1/',import.meta.url);
const snapshots=[
  ['nasdaqlisted.txt','20e2172d0b4b330b56c04df945563556138bdd76ba4466b885fa49d1f63c2030'],
  ['otherlisted.txt','ee4f95143d5bf6dd21beb2228c508b5d97ce5c455a0dc6b4ee21fc8bd744cf23'],
];
const fallbackVenues=new Map([['Nasdaq','XNAS'],['NYSE','XNYS'],['NYSE Arca','ARCX']]);
const key=text=>text.toLowerCase().replace(/[^a-z0-9]/g,'');

function index(rows,metadata){
  const entries=rows.map(row=>({row,name:key(row.instrument_name)}));
  function search(query){
    const exact=query.trim().toUpperCase().replace(/-([A-Z])$/,'.$1');
    const terms=key(query);
    if(!terms)return [];
    const matches=[];
    for(const {row,name} of entries){
      const rank=row.symbol===exact?0:row.symbol.startsWith(exact)?1:name.startsWith(terms)?2:name.includes(terms)?3:null;
      if(rank!==null)matches.push({row,rank});
    }
    matches.sort((a,b)=>a.rank-b.rank||a.row.symbol.localeCompare(b.row.symbol));
    return matches.slice(0,30).map(match=>match.row);
  }
  return {metadata,search,size:rows.length,equities:rows.filter(row=>row.instrument_type==='Common Stock').length};
}

function listing(symbol,name,venue,etf){
  return {symbol,instrument_name:name,mic_code:venue,country:'United States',
    currency:'USD',instrument_type:etf?'ETF':'Common Stock'};
}

function parse(files){
  const rows=[];
  for(const [i,file] of files.entries()){
    for(const line of file.toString('utf8').split(/\r?\n/)){
      const [symbol,title,market,testOrCqs,statusOrETF,,etfOrTest,nextShares]=line.split('|');
      if(!/^[A-Z][A-Z0-9]{0,5}(?:\.[A-Z])?$/.test(symbol))continue;
      const nasdaq=i===0;
      if(nasdaq){
        if(!['G','S','Q'].includes(market)||testOrCqs!=='N'||statusOrETF!=='N'||nextShares!=='N')continue;
      }else if(!['N','P'].includes(market)||etfOrTest!=='N'||testOrCqs!==symbol)continue;
      const etf=(nasdaq?etfOrTest:statusOrETF)==='Y';
      const name=title.trim().replace(/\s+/g,' ');
      // The directory also applies its ETF flag to some exchange-traded notes.
      if(!name||/[?\uFFFD]/.test(name)||/\b(?:ETNs?|Exchange.Traded Notes?)\b/i.test(name))continue;
      // No guesses about missing security types or unsupported venues.
      if(!etf && (market==='P'||!/\b(?:Common (?:Stock|Shares?)|Class [A-Z] Capital Stock)(?:\s*\([A-Z]{2}\))?$/i.test(name)||
        /\b(?:Depositary|Preferred (?:Stock|Shares)|Warrants?|Rights?|Units?|Notes?|Fund|Acquisition)\b/i.test(name)))continue;
      rows.push(listing(symbol,name,nasdaq?'XNAS':market==='N'?'XNYS':'ARCX',etf));
    }
  }
  return rows;
}

export async function previewListings(read=readFile){
  try{
    const files=await Promise.all(snapshots.map(([name])=>read(new URL(name,directory))));
    if(files.every((bytes,i)=>createHash('sha256').update(bytes).digest('hex')===snapshots[i][1])){
      return index(parse(files),{source:'Nasdaq Trader',sourceUrl:'https://www.nasdaqtrader.com/trader.aspx?id=symboldirdefs',listingDate:'2026-12-11'});
    }
  }catch(error){
    if(error.code!=='ENOENT')throw error;
  }
  const rows=researchCompanies.filter(item=>fallbackVenues.has(item.exchange)&&['equity','etf'].includes(item.type))
    .map(item=>listing(item.symbol,item.name,fallbackVenues.get(item.exchange),item.type==='etf'));
  return index(rows,{source:'Nortivo research directory',sourceUrl:null});
}
