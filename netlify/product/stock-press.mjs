import {isLocalRuntime} from '../terminal/security.mjs';

// Official feeds only. Never fetch article URLs, attachments or embedded media.
// Apple supplies Atom updated times, so label these as updates throughout.
const google={source:'Google · The Keyword',address:'https://blog.google/rss/',
  article:/^https:\/\/blog\.google\/[a-z0-9-]+\/[a-z0-9/-]+\/$/i};
const sources=new Map([
  ['XNAS:AAPL:USD',{source:'Apple Newsroom · updates',address:'https://www.apple.com/newsroom/rss-feed.rss',
    atom:true,article:/^https:\/\/www\.apple\.com\/newsroom\/\d{4}\/\d\d\/[a-z0-9-]+\/$/i}],
  ['XNAS:MSFT:USD',{source:'Microsoft Source',address:'https://news.microsoft.com/source/feed/',
    article:/^https:\/\/(?:news\.microsoft\.com\/source|blogs\.microsoft\.com\/blog|blogs\.windows\.com\/windowsexperience|news\.xbox\.com\/en-us|www\.microsoft\.com\/en-us\/education\/blog|microsoft\.ai\/news)\/[a-z0-9/-]+\/$/i}],
  ['XNAS:NVDA:USD',{source:'NVIDIA Newsroom',address:'https://nvidianews.nvidia.com/rss.xml',
    article:/^https:\/\/(?:nvidianews\.nvidia\.com\/news|blogs\.nvidia\.com\/blog)\/[a-z0-9-]+\/?$/i}],
  ['XNAS:META:USD',{source:'Meta Newsroom',address:'https://about.fb.com/news/feed/',
    article:/^https:\/\/about\.fb\.com\/news\/\d{4}\/\d\d\/[a-z0-9-]+\/$/i}],
  ['XNAS:AMZN:USD',{source:'About Amazon',address:'https://www.aboutamazon.com/rss/feed.rss',
    article:/^https:\/\/www\.aboutamazon\.com\/news\/[a-z0-9-]+\/[a-z0-9-]+\/?$/i}],
  ['XNAS:GOOG:USD',google],['XNAS:GOOGL:USD',google],
]);
const cache=new WeakMap(), ttl=10*60_000, maxAge=72*3600_000, maxBytes=512*1024;
const entities={amp:'&',lt:'<',gt:'>',apos:"'",quot:'"'};
const decode=text=>text.replace(/&(amp|lt|gt|apos|quot|#\d{1,7}|#x[\da-fA-F]{1,6});/g,(_,code)=>{
  if(!code.startsWith('#'))return entities[code];
  const point=Number(code.slice(1).replace(/^x/,'0x'));
  return point<=0x10ffff?String.fromCodePoint(point):'\u0000';
});
function clean(row,feed,now){
  const title=row.title?.trim().replace(/\s+/gu,' ');
  const url=row.link?.trim().replace(/\?utm_source=rss$/,'');
  const date=(feed.atom?row.published??row.updated:row.pubdate)?.trim();
  if(!title||title.length>320||/[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(title)||
     !url||url.length>1024||url.slice(8).includes('//')||!feed.article.test(url)||
     !date||date.length>50||!/(?:GMT|UTC|Z|[+-]\d\d:?\d\d)$/i.test(date))return null;
  const time=Date.parse(date);
  if(!Number.isFinite(time)||time>now||now-time>maxAge)return null;
  return {title,url,publishedAt:new Date(time).toISOString()};
}

// Parse only direct scalar fields on RSS channel items or Atom entries.
// A CDATA section inside a description cannot contribute any new elements.
function parse(xml,feed,now){
  const root=feed.atom?'feed':'rss',item=feed.atom?'entry':'item';
  const tags=[],out=[];
  let row,field,seenRoot=false,channel=false,index=0;
  const token=/<!--[\s\S]*?-->|<\?xml\s[^<>]*\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<([^<>]+)>|([^<]+)/y;
  while(index<xml.length){
    const part=token.exec(xml);
    if(!part)return null;
    index=token.lastIndex;
    const [,cdata,tag,text]=part;
    if(!tag){
      if(!tags.length&&(cdata!==undefined||text?.trim()))return null;
      if(field)row[field]+=cdata??decode(text??'');
      continue;
    }
    const opening=tag.trimEnd(),close=opening.startsWith('/'),single=opening.endsWith('/');
    const key=opening.replace(/^\/|\/$/g,'').split(/\s/,1)[0].toLowerCase();
    if(!/^[a-z_][\w:.-]*$/.test(key))return null;
    if(close){
      if(single||tags.pop()!==key)return null;
      if(key===item){
        if(!row.invalid){const story=clean(row,feed,now);if(story)out.push(story);}
        row=null;
      }
      if(key===field)field=null;
      continue;
    }
    if(tags.length>=32)return null;
    if(!tags.length){
      if(key!==root||seenRoot||single)return null;
      seenRoot=true;
    }
    if(!feed.atom&&tags.length===1&&key==='channel')channel=true;
    if(key===item){
      if(row||tags.join('/')!==(feed.atom?'feed':'rss/channel')||single)return null;
      row={};
    }else if(field){
      row.invalid=true;
    }else if(row&&tags.at(-1)===item){
      if(feed.atom&&key==='link'){
        const rel=opening.match(/\srel\s*=\s*["']([^"']+)["']/i)?.[1];
        const href=opening.match(/\shref\s*=\s*["']([^"']+)["']/i)?.[1];
        if(href&&(!rel||rel==='alternate')){
          if(row.link!==undefined)row.invalid=true;
          row.link=decode(href);
        }
      }else if(!single&&(feed.atom?['published','updated','title']:['link','pubdate','title']).includes(key)){
        if(row[key]!==undefined)row.invalid=true;
        field=key;
        row[field]='';
      }
    }
    if(!single)tags.push(key);
  }
  if(tags.length||!seenRoot||(!feed.atom&&!channel))return null;
  const seen=new Set();
  return out.sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt))
    .filter(x=>!seen.has(x.url)&&seen.add(x.url)).slice(0,5);
}
async function read(feed,fetcher,now,signal){
  const response=await fetcher(feed.address,{method:'GET',credentials:'omit',redirect:'error',
    referrerPolicy:'no-referrer',signal,headers:{Accept:'application/rss+xml, application/atom+xml, application/xml, text/xml'}});
  if(response.status!==200||response.redirected||(response.url&&response.url!==feed.address)||
    !/^(?:application\/(?:(?:rss|atom)\+)?xml|text\/xml)(?:\s*;|$)/i.test(response.headers.get('content-type')??'')||
    Number(response.headers.get('content-length'))>maxBytes){
    await response.body?.cancel();
    return null;
  }
  let size=0;
  const chunks=[];
  for await(const chunk of response.body){
    size+=chunk.byteLength;
    if(size>maxBytes||signal.aborted)return null;
    chunks.push(chunk);
  }
  return parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)),feed,now);
}
async function fetchFeed(feed,fetcher,now){
  const controller=new AbortController();
  let timer;
  try{
    const deadline=new Promise(resolve=>{timer=setTimeout(()=>resolve(null),3000);});
    return await Promise.race([deadline,read(feed,fetcher,now,controller.signal)]);
  }catch{return null;}
  finally{clearTimeout(timer);controller.abort();}
}

export async function issuerPress(ctx={},instrumentId){
  const feed=sources.get(instrumentId),env=ctx.env??{};
  const source=feed?.source??'Company newsroom';
  const absent=status=>({source,status,asOf:null,items:[]});
  const enabled=()=>isLocalRuntime(env)&&env.PRODUCT_PUBLIC_EVENTS==='true';
  if(!enabled())return absent('disabled');
  if(!feed)return absent('unsupported');
  const fetcher=ctx.publicFetcher??globalThis.fetch;
  const clock=()=>ctx.clock?.()??ctx.now??Date.now();
  const now=clock();
  if(!Number.isFinite(new Date(now).getTime())||typeof fetcher!=='function')return absent('unavailable');
  if(!cache.has(fetcher))cache.set(fetcher,new Map());
  const saved=cache.get(fetcher);
  let request=saved.get(feed.address);
  if(!request||now<request.at||now-request.at>=ttl){
    request={at:now,promise:fetchFeed(feed,fetcher,now)};
    saved.set(feed.address,request);
  }
  const items=await request.promise, end=clock();
  if(!enabled())return absent('disabled');
  if(!items||!Number.isFinite(end)||end<request.at||end-request.at>=ttl)return absent('unavailable');
  return {source,status:'checked',asOf:new Date(request.at).toISOString(),
    items:items.filter(x=>end-Date.parse(x.publishedAt)<=maxAge).map(x=>({...x}))};
}
