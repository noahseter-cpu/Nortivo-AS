import assert from 'node:assert/strict';
import test from 'node:test';
import { config, createKorvntRegions, regionalCounts } from '../netlify/functions/korvnt-regions.mjs';
import { applicationRoute } from '../netlify/routing/application-routes.mjs';
import { regionTape } from '../scripts/public-pages/korvnt-region-tape.mjs';
import fallback from '../scripts/korvnt-regions.json' with { type: 'json' };

const now = Date.parse('2026-12-12T12:00:00Z');
const origin = 'https://korvnt.no';
const endpoint = origin + config.path;
const preview = 'http://korvnt.localhost:4822';
const sample = (key, hits, age = 300) => ({ key, hits, last_seen: now / 1000 - age });
const countryData = (...results) => ({ dimension: 'countries', results });

test('KORVNT aggregates observed hits by source, omits raw fields and distinguishes zero from missing coverage', () => {
  const counts = regionalCounts(countryData(
    { ...sample('NO', 53), extra: 'ignored' }, sample('FR', 9), sample('CN', 54, 120.25),
    sample('BZ', 2), sample('AR', 3), sample('AU', 0), sample('AQ', 2), sample('ZZ', 1),
  ), now);
  assert.deepEqual(counts, {
    asOf: '2026-12-12T11:57:59.750Z',
    countries: 8,
    regions: { EU: 62, AS: 54, NA: 2, SA: 3, AF: null, OC: 0, AN: 2, OTHER: 1 },
  });
  assert.deepEqual(Object.keys(fallback), Object.keys(counts));
  assert.deepEqual(Object.keys(fallback.regions), Object.keys(counts.regions));
  assert.ok(Number.isFinite(Date.parse(fallback.asOf)) && fallback.countries > 0 && fallback.countries <= 100);
  assert.ok(Object.values(fallback.regions).every(n => n === null || (Number.isSafeInteger(n) && n >= 0)));
});

test('regional feed rejects duplicates, unsafe counts, unexpected windows, stale and future timestamps', () => {
  for (const invalid of [
    null, countryData(), { dimension: 'services', results: [sample('US', 1)] },
    countryData(sample('US', 3), sample('US', 2)), countryData(sample('US', 2.3)),
    countryData(sample('US', -1)), countryData(sample('US', '7')), countryData(sample('USA', 1)),
    countryData(sample('US', Number.MAX_SAFE_INTEGER), sample('JP', 42)),
    countryData(sample('US', 7, 86_401)), countryData(sample('NO', 2, -301)),
    countryData(sample('US', 5), sample('JP', 2, 90_000)),
    countryData({ key: 'NO', hits: 1 }),
    countryData(...Array.from({length:101}, (_, i) =>
      sample(String.fromCharCode(65 + Math.floor(i / 26), 65 + i % 26), 1))),
  ]) assert.throws(() => regionalCounts(invalid, now));
});

test('regional requests coalesce, cache only totals for five minutes and never forward caller data', async () => {
  let calls = 0, time = now;
  const handler = createKorvntRegions({
    clock: () => time,
    fetcher: async (url, options) => {
      calls++;
      assert.equal(url, 'https://mirage.offseq.com/api/intel/top/countries?days=1&limit=100');
      assert.deepEqual(options.headers, { Accept: 'application/json' });
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      assert.ok(options.signal instanceof AbortSignal);
      return Response.json(countryData(sample('ZA', calls)));
    },
  });
  const request = () => handler(new Request(endpoint, { headers: { origin, cookie: 'test=1', 'sec-fetch-site': 'same-origin' } }));
  const responses = await Promise.all([request(), request(), request()]);
  assert.equal(calls, 1);
  for (const response of responses) {
    assert.equal(response.status, 200);
    assert.equal((await response.json()).regions.AF, 1);
  }
  time += 299_999;
  await request();
  assert.equal(calls, 1);
  time++;
  assert.equal((await (await request()).json()).regions.AF, 2);
  assert.equal(calls, 2);
});

test('regional fetch failures use a short backoff, no simulated totals or provider errors', async () => {
  let calls = 0, time = now;
  const handler = createKorvntRegions({
    clock: () => time, previewOrigin: preview,
    fetcher: async () => {
      calls++;
      if (calls === 1) throw Error('not public');
      if (calls === 2) return Response.json({error: 'not public'}, { status: 429 });
      if (calls === 3) return Response.json(countryData({...sample('NZ', 3), extra: 'x'.repeat(100_000)}));
      return Response.json(countryData(sample('NZ', 4)));
    },
  });
  const request = () => handler(new Request(preview + config.path));
  for (let i = 1; i <= 3; i++) {
    const response = await request();
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('Retry-After'), '30');
    assert.equal(await response.json(), null);
    await request();
    assert.equal(calls, i);
    time += 30_000;
  }
  assert.equal((await (await request()).json()).regions.OC, 4);
});

test('regional summary only accepts a same-origin read on the enabled KORVNT route', async () => {
  const ready = { korvntReady: true, korvntAliasReady: true };
  assert.equal(applicationRoute(endpoint, ready).kind, 'pass');
  assert.equal(applicationRoute(preview + config.path, { preview: true }).kind, 'pass');
  assert.equal(applicationRoute(endpoint).status, 503);
  assert.equal(applicationRoute(endpoint, { ...ready, method:'POST' }).kind, 'deny');
  assert.throws(() => createKorvntRegions({ previewOrigin: origin }));
  let calls = 0;
  const handler = createKorvntRegions({ fetcher: async () => { calls++; } });
  for (const url of [
    'https://nortivo.no' + config.path, 'https://invest.nortivo.no' + config.path,
    'https://www.korvnt.no' + config.path, 'https://security.nortivo.no' + config.path,
    endpoint + '?extra=1', endpoint + '/', origin + '/.netlify/functions/korvnt-regions',
  ]) {
    assert.equal(applicationRoute(url, ready).kind, 'deny');
    assert.equal((await handler(new Request(url))).status, 404);
  }
  assert.equal((await handler(new Request(endpoint, {method:'POST'}))).status, 405);
  for (const headers of [{ origin: 'https://nortivo.no' }, { 'sec-fetch-site': 'same-site' }]) {
    assert.equal((await handler(new Request(endpoint, { headers }))).status, 403);
  }
  assert.equal(calls, 0);
});

test('the cyber landscape receives numeric counts independent of ticker language and formatting', () => {
  for (const locale of ['en-GB', 'nb-NO']) {
    const html = regionTape((en, nb) => locale === 'nb-NO' ? nb : en, false);
    const rows = [...html.matchAll(/data-region="([A-Z]+)" data-count="(\d*)"/g)];
    assert.deepEqual(Object.fromEntries(rows.map(([, id, value]) => [
      id, value === '' ? null : Number(value)
    ])), fallback.regions);
    assert.ok(html.includes('datetime="' + fallback.asOf + '"'));
  }
});

test('the rolling ticker and its accessible breakdown use the same region buttons and counts in both languages', () => {
  for (const language of ['en', 'nb']) {
    const html = regionTape((en, nb) => language === 'nb' ? nb : en, false);
    const [ticker, panel] = html.split('<dialog id="ks-regions"');
    assert.match(ticker, /class="ks-tape-open"[^>]+aria-label=/);
    assert.match(ticker, /class="ks-tape-state" aria-haspopup="dialog" aria-controls="ks-regions"/);
    assert.match(panel, /data-comparison/);
    assert.match(panel, /data-change-note hidden/);
    const items = [...ticker.matchAll(/<button type="button" data-region="([A-Z]+)" data-count="(\d*)"( hidden)?>(.*?)<\/button>/g)];
    assert.deepEqual(items.map(([,id])=>id).sort(), Object.keys(fallback.regions).sort());
    for (const [,id,raw,hidden,reading] of items) {
      assert.equal(Boolean(hidden),fallback.regions[id] === null);
      assert.ok(panel.includes(`<div data-region="${id}" data-count="${raw}"${hidden || ''}>${reading}`));
      assert.match(reading, /<b>.+<\/b><span class="ks-change"><\/span>/);
    }
  }
});

test('regional observations cannot stay fresh in cache past their permitted day',async()=>{
  let time=now,calls=0;
  const handler=createKorvntRegions({clock:()=>time,fetcher:async()=>Response.json(countryData(sample('US',++calls,86_399)))});
  const request=()=>handler(new Request(endpoint));
  assert.equal((await request()).status,200);
  time+=1000;assert.equal((await request()).status,200);
  assert.equal(calls,1);
  time++;assert.equal((await request()).status,503);assert.equal(calls,2);
});
