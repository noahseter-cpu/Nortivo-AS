import test from 'node:test';
import assert from 'node:assert/strict';
import {issuerPress} from '../netlify/product/stock-press.mjs';

const env={TERMINAL_LOCAL:'true',PRODUCT_PUBLIC_EVENTS:'true'};
const now=Date.parse('2026-12-13T00:00:00Z'),iso=t=>new Date(t).toISOString();
const link='https://news.microsoft.com/source/2026/12/11/announcement/';
const msft='XNAS:MSFT:USD';
const item=(url=link,stamp=iso(now),title='Company update')=>
  '<item><title>'+title+'</title><link>'+url+'</link><pubDate>'+stamp+'</pubDate></item>';
const rss=body=>'<rss version="2.0"><channel>'+body+'</channel></rss>';
const response=xml=>new Response(xml,{headers:{'Content-Type':'application/rss+xml; charset=utf-8'}});
const get=(xml,id=msft)=>issuerPress({env,now,publicFetcher:async()=>response(xml)},id);

test('issuer news only uses predefined listing feeds on opted-in local runtimes',async()=>{
  let calls=0;
  const ctx={env,now,fetcher:()=>assert.fail('private fetch'),publicFetcher:async(url,options)=>{
    calls++;
    assert.equal(url,'https://news.microsoft.com/source/feed/');
    assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
    assert.equal(options.referrerPolicy,'no-referrer');assert.ok(options.signal instanceof AbortSignal);
    assert.deepEqual(Object.keys(options.headers),['Accept']);
    return response(rss(item()));
  }};
  for(const id of [null,{},'MSFT','XNYS:MSFT:USD','XNAS:MSFT:EUR','https://example.com','constructor']){
    assert.equal((await issuerPress(ctx,id)).status,'unsupported');
  }
  assert.equal(calls,0);
  const a=await issuerPress(ctx,msft);
  assert.equal(a.status,'checked');assert.equal(a.asOf,iso(now));
  for(const flags of [{},{TERMINAL_LOCAL:'true'},{...env,NETLIFY:'true'},{...env,CONTEXT:'production'}]){
    assert.equal((await issuerPress({...ctx,env:flags},msft)).status,'disabled');
  }
  assert.equal(calls,1);
});
test('RSS accepts direct title, link and time, drops bad rows, deduplicates and limits to five',async()=>{
  const rows=[item(link,'Sat, 12 Dec 2026 23:59:59 +0000','A &amp; B &#8217;'),item(link,iso(now-2000),'Duplicate'),
    item(link+'future/',iso(now+1000)),item(link+'stale/',iso(now-72*3600000-1)),item(link+'local/','2026-12-12T00:00:00'),
    item(link+'unknown/',iso(now),'<script>bad</script>'),item(link+'nested/',iso(now),'<b>Bad</b>'),
    item(link+'empty/',iso(now),''),item(link+'long/',iso(now),'x'.repeat(321)),
    item(link+'zero/',iso(now),'Bad&#0;'),item(link+'bidi/',iso(now),'Bad&#x202e;'),
    item('https://news.microsoft.com.example.org/source/test/'),item('https://news.microsoft.com/source/../test/'),
    item('https://news.microsoft.com/source/path/?url=x'),item('https://news.microsoft.com@evil.example/source/test/'),
    item('https://about.fb.com/news/2026/12/test/'),item('javascript:demo'),item('http://news.microsoft.com/source/story/'),
    '<item><description><![CDATA['+item(link+'bogus/')+']]></description></item>'];
  const a=await get(rss(rows.join('')));
  assert.deepEqual(a.items,[{title:'A & B ’',url:link,publishedAt:iso(now-1000)}]);
  const b=await get(rss(Array.from({length:9},(_,i)=>item(link+i+'/',iso(now-9000+i*1000))).join('')));
  assert.deepEqual(b.items.map(x=>x.url),[8,7,6,5,4].map(i=>link+i+'/'));
});
test('Apple Atom uses an article link, never enclosure media, and handles update-only timestamps',async()=>{
  const url='https://www.apple.com/newsroom/2026/12/announcement/';
  const apple='<feed xmlns="http://www.w3.org/2005/Atom"><entry><updated><![CDATA['+iso(now)+
    ']]></updated><title><![CDATA[Apple & partner]]></title><link href="'+url+'"/>'+
    '<link href="https://www.apple.com/image.jpg" rel="enclosure"/></entry></feed>';
  const a=await get(apple,'XNAS:AAPL:USD');
  assert.deepEqual(a.items,[{title:'Apple & partner',url,publishedAt:iso(now)}]);
  assert.match(a.source,/updates/);
  assert.deepEqual((await get(apple.replace('<title>', '<published>'+iso(now-80*3600000)+'</published><title>'),'XNAS:AAPL:USD')).items,[]);
});
test('the other official sites are mapped independently and Amazon tracking is removed',async()=>{
  for(const [sym,url] of [['NVDA','https://blogs.nvidia.com/blog/new-chip/'],
    ['GOOGL','https://blog.google/products-and-platforms/innovation/'],['GOOG','https://blog.google/products/android/'],
    ['AMZN','https://www.aboutamazon.com/news/retail/new-products?utm_source=rss'],
    ['META','https://about.fb.com/news/2026/12/new-products/']]){
    const a=await get(rss(item(url)+item(link)),'XNAS:'+sym+':USD');
    assert.deepEqual(a.items.map(r=>r.url),[url.split('?')[0]]);
  }
});
test('failure is distinct from a checked feed with no recent entries',async()=>{
  for(const body of ['<!DOCTYPE rss>'+rss(item()),'<!ENTITY bad SYSTEM "file:///bad">'+rss(item()),
    '<html><body>unavailable</body></html>',rss(item()).slice(0,-3),rss(item()).repeat(2),
    rss('<item><title>bad</item>'),'<rss></rss>',rss('x'.repeat(530000))]){
    assert.equal((await get(body)).status,'unavailable');
  }
  for(const publicFetcher of [async()=>{throw Error('Network failure')},async()=>Response.redirect('https://example.org'),
    async()=>new Response(rss(item()),{headers:{'content-type':'text/html'}})]){
    const a=await issuerPress({env,now,publicFetcher},msft);
    assert.equal(a.status,'unavailable');assert.deepEqual(a.items,[]);
  }
  const a=await get(rss(item(link,iso(now-73*3600000))));
  assert.equal(a.status,'checked');assert.deepEqual(a.items,[]);
});
test('cache shares in-flight requests, isolates caller mutations and expires stale items and fetches',async()=>{
  let at=now,reads=0;
  const ctx={env,clock:()=>at,publicFetcher:async()=>{
    reads++;return response(rss(item(link,iso(now-72*3600000+1))));
  }};
  const [a,b]=await Promise.all([issuerPress(ctx,msft),issuerPress(ctx,msft)]);
  assert.equal(reads,1);a.items[0].title='changed';assert.equal(b.items[0].title,'Company update');
  at+=2;assert.deepEqual((await issuerPress(ctx,msft)).items,[]);assert.equal(reads,1);
  at+=600000;await issuerPress(ctx,msft);assert.equal(reads,2);
  at=now-100;await issuerPress(ctx,msft);assert.equal(reads,3);
});
