import { isLocalRuntime } from '../terminal/security.mjs';

// Neither the request nor the symbol being researched chooses a destination.
const feeds = [
  ['Federal Reserve', 'https://www.federalreserve.gov/feeds/press_all.xml', /^\/newsevents\/pressreleases\//],
  ['European Central Bank', 'https://www.ecb.europa.eu/rss/press.html', /^\/press\//],
  ['Norges Bank', 'https://www.norges-bank.no/en/rss-feeds/Press-releases---Norges-Bank/', /^\/en\/news-events\/news\/Press-releases\//i],
  ['Bank of Japan', 'https://www.boj.or.jp/en/rss/whatsnew.xml', /^\/en\//],
  ['Reserve Bank of Australia', 'https://www.rba.gov.au/rss/rss-cb-media-releases.xml', /^\/media-releases\//],
  ['Bank of Canada', 'https://www.bankofcanada.ca/content_type/press-releases/feed/', /^\/\d{4}\/\d{2}\//],
].map(([source, address, path]) => ({source, address, path, origin:new URL(address).origin}));
const cache = new WeakMap();
const ttl = 15 * 60_000, maxAge = 30 * 86_400_000, maxBytes = 128 * 1024;

function articleLink(value, feed) {
  // The BoJ feed still publishes HTTP links on its own domain.
  const link = value.replace(/^http:\/\/www\.boj\.or\.jp\//, 'https://www.boj.or.jp/');
  if (!link.startsWith(feed.origin + '/') || link.length > 1024 || /\/\.{1,2}(?:\/|$)/.test(link) ||
      !/^[a-zA-Z0-9/._~-]+$/.test(link.slice(feed.origin.length))) return null;
  const url = new URL(link);
  url.pathname = url.pathname.replace(/^\/+/, '/');
  return url.origin === feed.origin && feed.path.test(url.pathname) ? url.href : null;
}

const named = {amp:'&', quot:'"', apos:"'", lt:'<', gt:'>'};
function decode(value) {
  return value.replace(/&(amp|quot|apos|lt|gt|#\d{1,7}|#x[\da-f]{1,6});/gi, (_, entity) => {
    if (!entity.startsWith('#')) return named[entity.toLowerCase()];
    const n = Number(entity.slice(1).replace(/^x/i, '0x'));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
}

function release(row, feed, now) {
  const title = row.title?.replace(/\s+/gu, ' ').trim();
  if (!title || title.length > 400 || /[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(title)) return null;
  const url = articleLink(row.link?.trim() ?? '', feed);
  const stamp = (row.pubdate ?? row['dc:date'] ?? '').trim();
  if (!url || !/(?:GMT|UTC|Z|[+-]\d\d:?\d\d)$/i.test(stamp)) return null;
  const time = Date.parse(stamp);
  if (!Number.isFinite(time) || time > now) return null;
  return {title, url, publishedAt:new Date(time).toISOString()};
}

// Restricted RSS 2.0 / RDF reader. Only direct scalar fields of <item>
// are accepted. No extensions, embedded HTML or external entities are loaded.
function parse(xml, feed, now) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) return [];
  const tags = [], items = [];
  let row, field;
  for (const part of xml.matchAll(/<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<([^<>]+)>|([^<]+)/g)) {
    const [, cdata, tag, text] = part;
    if (!tag) {
      if (field && (text || cdata)) row[field] += cdata ?? decode(text);
      continue;
    }
    if (tag.startsWith('?') || tag.endsWith('/')) continue;
    const key = tag.replace(/^\//, '').split(/\s/, 1)[0].toLowerCase();
    if (tag.startsWith('/')) {
      if (tags.pop() !== key) return [];
      if (key === 'item' && row) {
        const item = release(row, feed, now);
        if (item) items.push(item);
        row = null;
      }
      if (field === key) field = null;
    } else {
      if (key === 'item') {
        if (tags.join('/') !== 'rss/channel' && tags.join('/') !== 'rdf:rdf') return [];
        row = {};
      }
      if (row && tags.at(-1) === 'item' && ['title','link','pubdate','dc:date'].includes(key)) {
        field = key;
        row[field] = '';
      } else if (field) {
        delete row[field];
        field = null;
      }
      if (tags.length >= 32) return [];
      tags.push(key);
    }
  }
  if (tags.length) return [];
  const seen = new Set();
  return items.sort((a,b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
    .filter(item => !seen.has(item.url) && seen.add(item.url)).slice(0,3);
}

async function read(feed, fetcher, now, signal) {
  const response = await fetcher(feed.address, {
    method:'GET', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer', signal,
    headers:{Accept:'application/rss+xml, application/xml, text/xml'},
  });
  if (response.status !== 200 || response.redirected || (response.url && response.url !== feed.address) ||
      Number(response.headers.get('content-length')) > maxBytes) return [];
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > maxBytes || signal.aborted) return [];
    chunks.push(chunk);
  }
  const xml = new TextDecoder('utf-8', {fatal:true}).decode(Buffer.concat(chunks));
  return parse(xml, feed, now);
}

async function boundedRead(feed, fetcher, now) {
  const controller = new AbortController();
  let timer;
  try {
    const limit = new Promise(resolve => { timer = setTimeout(() => resolve([]), 3000); });
    return await Promise.race([read(feed, fetcher, now, controller.signal), limit]);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

export async function publicEvents(ctx = {}) {
  const env = ctx.env ?? {};
  if (!isLocalRuntime(env) || env.PRODUCT_PUBLIC_EVENTS !== 'true') {
    return {sources:feeds.map(({source}) => ({source, status:'disabled', asOf:null, items:[]}))};
  }
  const fetcher = ctx.publicFetcher ?? globalThis.fetch;
  const now = ctx.clock?.() ?? ctx.now ?? Date.now();
  if (!Number.isFinite(now) || typeof fetcher !== 'function') {
    return {sources:feeds.map(({source}) => ({source, status:'unavailable', asOf:null, items:[]}))};
  }
  if (!cache.has(fetcher)) cache.set(fetcher, new Map());
  const entries = cache.get(fetcher);
  const sources = await Promise.all(feeds.map(async feed => {
    let cached = entries.get(feed.address);
    if (!cached || now < cached.at || now - cached.at >= ttl) {
      cached = {at:now, pending:boundedRead(feed, fetcher, now)};
      entries.set(feed.address, cached);
    }
    const releases = await cached.pending;
    const items = releases.filter(r => now - Date.parse(r.publishedAt) < maxAge);
    return {source:feed.source, status:items.length ? 'checked' : releases.length ? 'stale' : 'unavailable',
      asOf:releases[0]?.publishedAt ?? null, items:structuredClone(items)};
  }));
  return {sources};
}
