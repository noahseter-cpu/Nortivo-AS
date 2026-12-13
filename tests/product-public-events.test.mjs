import test from 'node:test';
import assert from 'node:assert/strict';
import { publicEvents } from '../netlify/product/public-events.mjs';

const env = {TERMINAL_LOCAL:'true', PRODUCT_PUBLIC_EVENTS:'true'};
const now = Date.parse('2026-12-12T12:00:00Z');
const day = 86_400_000;
const iso = t => new Date(t).toISOString();
const paths = {
  'www.federalreserve.gov':'/newsevents/pressreleases/decision.htm',
  'www.ecb.europa.eu':'//press/key/date/2026/html/ecb.test~01.en.html',
  'www.norges-bank.no':'/en/news-events/news/Press-releases/2026/update/',
  'www.boj.or.jp':'/en/mopo/diet/d_report/test.htm',
  'www.rba.gov.au':'/media-releases/2026/decision.html',
  'www.bankofcanada.ca':'/2026/12/decision/',
};
const address = url => new URL(url).origin + paths[new URL(url).hostname];
const item = (link, time = iso(now), title = 'Statement') =>
  `<item><title>${title}</title><link>${link}</link><pubDate>${time}</pubDate></item>`;
const rss = items => new Response('<rss version="2.0"><channel>' + items + '</channel></rss>');
const fixture = url => rss(item(address(url)));

test('both local runtime and explicit opt-in are required, even if another caller warmed the cache', async () => {
  let calls = 0;
  const publicFetcher = async url => { calls++; return fixture(url); };
  await publicEvents({env, now, publicFetcher});
  assert.equal(calls, 6);
  for (const settings of [{}, {TERMINAL_LOCAL:'true'}, {PRODUCT_PUBLIC_EVENTS:'true'},
    {...env, NETLIFY:'true'}, {...env, CONTEXT:'production'}, {...env, PRODUCT_PUBLIC_EVENTS:true}]) {
    const {sources} = await publicEvents({env:settings, now, publicFetcher});
    assert.equal(sources.length, 6);
    assert.ok(sources.every(s => s.status === 'disabled' && !s.items.length && s.asOf === null));
  }
  assert.equal(calls, 6);
});

test('fixed public destinations use global fetch without portfolio or credential forwarding', async t => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({url, options});
    return fixture(url);
  });
  let equityCalls = 0;
  const result = await publicEvents({env, now, symbol:'PRIVATE', url:'https://unrelated.invalid/',
    fetcher:() => { equityCalls++; }});
  assert.equal(equityCalls, 0);
  assert.equal(requests.length, 6);
  assert.ok(result.sources.every(s => s.status === 'checked'));
  for (const {url, options} of requests) {
    assert.ok(paths[new URL(url).hostname]);
    assert.match(url, /^https:\/\//);
    assert.doesNotMatch(url, /PRIVATE/);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.method, 'GET');
    assert.deepEqual(Object.keys(options.headers), ['Accept']);
    assert.ok(options.signal instanceof AbortSignal);
  }
});

test('official RSS, RDF and CDATA forms produce plain titles, publication times and HTTPS links only', async () => {
  const {sources} = await publicEvents({env, now, publicFetcher:async url => {
    const link = address(url);
    if (/bankofcanada|rba\.gov/.test(url)) {
      return new Response(`<?xml version="1.0"?><rdf:RDF><item rdf:about="${link}">
        <title>  Rates &amp; outlook  &#x2014; 2&#190;% </title><link>${link}</link>
        <description>Hidden</description><dc:date>2026-12-10T15:45+10:00</dc:date>
        <cb:news><title>Misleading</title></cb:news></item></rdf:RDF>`);
    }
    const value = url.includes('boj.or.jp') ? link.replace('https:', 'http:') : link;
    return rss(item('<![CDATA[' + value + ']]>', '<![CDATA[Fri, 11 Dec 2026 16:00:00 GMT]]>',
      '<![CDATA[Rates & outlook]]>'));
  }});
  for (const s of sources) {
    assert.equal(s.status, 'checked');
    assert.equal(s.items.length, 1);
    const [row] = s.items;
    assert.deepEqual(Object.keys(row).sort(), ['publishedAt','title','url']);
    assert.equal(row.publishedAt, s.asOf);
    assert.match(row.url, /^https:\/\//);
    assert.doesNotMatch(new URL(row.url).pathname, /^\/\//);
    const rdf = /Australia|Canada/.test(s.source);
    assert.equal(row.publishedAt, rdf ? '2026-12-10T05:45:00.000Z' : '2026-12-11T16:00:00.000Z');
    assert.equal(row.title, rdf ? 'Rates & outlook — 2¾%' : 'Rates & outlook');
  }
});

test('deduplicates by article, sorts newest first, excludes future and stale items, and limits each source', async () => {
  const {sources} = await publicEvents({env, now, publicFetcher:async url => {
    const link = address(url);
    return rss([6,2,4,1,0,-1,30].map(i => item(link + Math.max(i,1), iso(now - i*day), 'Day ' + i)).join(''));
  }});
  for (const s of sources) {
    assert.deepEqual(s.items.map(r => r.title), ['Day 0','Day 2','Day 4']);
    assert.equal(s.asOf, iso(now));
  }
});

test('cache coalesces requests, isolates callers and removes aging content even before refresh', async () => {
  let calls = 0;
  const publicFetcher = async url => {
    calls++;
    return rss(item(address(url), iso(now - 30*day + 1)));
  };
  const ctx = {env, now, publicFetcher};
  const [first, second] = await Promise.all([publicEvents(ctx), publicEvents(ctx)]);
  first.sources[0].items[0].title = 'Changed';
  assert.equal(second.sources[0].items[0].title, 'Statement');
  assert.equal((await publicEvents(ctx)).sources[0].items[0].title, 'Statement');
  const aged = await publicEvents({...ctx, clock:() => now + 1});
  assert.ok(aged.sources.every(s => s.status === 'stale' && s.asOf && s.items.length === 0));
  assert.equal(calls, 6);
  await publicEvents({...ctx, now:now + 15*60_000});
  assert.equal(calls, 12);
  assert.ok((await publicEvents({env, now, publicFetcher:fixture})).sources.every(s => s.status === 'checked'));
});

test('malformed items, off-site destinations, redirects, embedded tags and future-only releases are excluded', async () => {
  const {sources} = await publicEvents({env, now, publicFetcher:async url => {
    const link = address(url), origin = new URL(url).origin;
    return rss(item('javascript:example') + item('https://other.invalid/' + link) + item(origin + '@other.invalid/') +
      item(link + '?redirect=other') + item(link + '/../'.repeat(10) + 'redirect') +
      item(link + 'a', 'not a date') + item(link + 'b', iso(now+1)) +
      item(link + 'c', iso(now), '&lt;img src=x&gt;') + item(link + 'd', iso(now), '<b>HTML</b>') +
      item(link + 'e', iso(now), '<![CDATA[<iframe>]]>') + '<description><![CDATA[' + item(link) + ']]></description>');
  }});
  assert.ok(sources.every(s => s.status === 'unavailable' && !s.items.length && s.asOf === null));
});

test('failed or oversized sources cannot suppress other releases or expose raw errors', async () => {
  const {sources} = await publicEvents({env, now, publicFetcher:async url => {
    if (url.includes('federalreserve')) throw Error('private failure');
    if (url.includes('ecb.europa')) return new Response('private failure', {status:503});
    if (url.includes('norges-bank')) {
      const response = fixture(url);
      Object.defineProperty(response, 'redirected', {value:true});
      return response;
    }
    if (url.includes('rba.gov')) return rss(item(address(url)) + ' '.repeat(140_000));
    if (url.includes('bankofcanada')) return new Response('<!DOCTYPE rss><rss><channel>' + item(address(url)) + '</channel></rss>');
    return fixture(url);
  }});
  assert.deepEqual(sources.filter(s => s.status === 'checked').map(s => s.source), ['Bank of Japan']);
  assert.equal(sources.filter(s => s.status === 'unavailable').length, 5);
  assert.doesNotMatch(JSON.stringify(sources), /private failure/);
});

test('a hung provider settles after three seconds even if the adapter ignores abort', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const signals = [];
  const pending = publicEvents({env, now, publicFetcher:(_url, {signal}) => {
    signals.push(signal);
    return new Promise(() => {});
  }});
  t.mock.timers.tick(3000);
  assert.ok((await pending).sources.every(s => s.status === 'unavailable'));
  assert.equal(signals.length, 6);
  assert.ok(signals.every(s => s.aborted));
});
