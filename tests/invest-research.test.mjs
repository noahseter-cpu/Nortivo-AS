import assert from 'node:assert/strict';
import test from 'node:test';
import { researchCompanies } from '../dist/assets/invest/research-directory.mjs';
import { createInvestResearch } from '../netlify/functions/invest-research.mjs';

const endpoint = '/.netlify/functions/invest-research';
const investOrigin = 'https://invest.nortivo.no';
const previewOrigin = 'http://invest.localhost:4786';
const clock = () => Date.parse('2026-12-01T00:00:00Z');
const call = (handler, { origin = investOrigin, query = '', httpMethod = 'GET' } = {}) =>
  handler({ rawUrl: origin + endpoint + query, httpMethod });

test('public research accepts only bounded reads on the Invest origin', async () => {
  let requests = 0;
  const handler = createInvestResearch({ env: {}, fetcher: async () => { requests++; throw new Error('Unexpected outbound request'); } });
  for (const origin of ['https://nortivo.no', 'https://korvnt.no', 'http://invest.nortivo.no', 'https://invest.nortivo.no:8443']) {
    assert.equal((await call(handler, { origin })).statusCode, 404);
  }
  const post = await call(handler, { httpMethod: 'POST' });
  assert.equal(post.statusCode, 405);
  assert.equal(post.headers.Allow, 'GET');
  for (const query of ['?symbol=', '?symbol=GOOGL&symbol=SPY', '?url=https%3A%2F%2Fwww.sec.gov', '?symbol=AAPL%2FNYSE', '?symbol=aapl']) {
    assert.equal((await call(handler, { query })).statusCode, 400);
  }
  assert.equal((await call(handler, { query: '?symbol=ABCD' })).statusCode, 404);
  assert.equal(requests, 0);
});

test('every listed issuer has dated source-linked facts and restricted pricing and ratings', async () => {
  let requests = 0;
  const handler = createInvestResearch({ env: {}, clock, fetcher: async () => { requests++; throw new Error('Unexpected outbound request'); } });
  assert.equal(new Set(researchCompanies.map(item => item.symbol)).size, 8);
  for (const company of researchCompanies) {
    const result = await call(handler, { query: '?symbol=' + company.symbol });
    assert.equal(result.statusCode, 200);
    const data = JSON.parse(result.body);
    assert.equal(data.company.symbol, company.symbol);
    assert.equal(data.detail.fundamentals.basis, 'filed_snapshot');
    assert.equal(data.detail.fundamentals.items.length, company.type === 'etf' ? 3 : 9);
    for (const fact of data.detail.fundamentals.items) {
      assert.ok(Number.isFinite(fact.value));
      assert.ok(fact.end <= data.detail.fundamentals.asOf);
      assert.ok(Number.isFinite(Date.parse(fact.end)));
      assert.equal(new URL(fact.sourceUrl).origin, 'https://www.sec.gov');
      assert.ok(fact.sourceUrl.includes('/' + Number(company.cik) + '/'));
    }
    for (const section of [data.detail.price, data.detail.analysts]) {
      assert.equal(section.status, 'restricted');
      assert.deepEqual(section.items, []);
    }
  }
  assert.equal(requests, 0);
});

test('preview fixtures stay isolated and leave documented fiscal values intact', async () => {
  let requests = 0;
  const handler = createInvestResearch({ env: {}, clock, fixture: true, previewPort: 4786, fetcher: async () => { requests++; throw new Error('Unexpected outbound request'); } });
  const result = await call(handler, { origin: previewOrigin });
  assert.equal(result.headers['Cache-Control'], 'private, no-store');
  assert.equal(result.headers['Netlify-CDN-Cache-Control'], undefined);
  const sample = JSON.parse(result.body);
  assert.equal(sample.mode, 'fixture');
  assert.ok(Object.values(sample.overview).every(section => section.status === 'fixture' && section.sourceUrl === null));
  assert.equal(sample.overview.fxHistory.basis, 'synthetic_preview');
  assert.equal(sample.overview.fxHistory.items.length, 30);
  assert.deepEqual(sample.overview.fxHistory.items.at(-1), sample.overview.fx.items[1]);
  const detail = JSON.parse((await call(handler, { origin: previewOrigin, query: '?symbol=AAPL' })).body).detail;
  assert.equal(detail.fundamentals.basis, 'filed_snapshot');
  assert.equal(detail.fundamentals.items[0].value, 478_834_000_000);
  assert.equal((await call(handler)).statusCode, 404);
  assert.throws(() => createInvestResearch({ env: { CONTEXT: 'production' }, fixture: true, previewPort: 4786 }));
  assert.equal(requests, 0);
});

test('public local research labels the BEA schedule when BLS is unavailable and drops past events', async () => {
  const handler = createInvestResearch({
    env: {}, clock, previewPort: 4786,
    fetcher: async url => {
      if (new URL(url).host !== 'www.bea.gov') return new Response(null, { status: 403 });
      return new Response([
        'BEGIN:VCALENDAR',
        'BEGIN:VEVENT', 'UID:past', 'DTSTART:20261130T133000Z', 'SUMMARY:Previous report', 'END:VEVENT',
        'BEGIN:VEVENT', 'UID:upcoming', 'DTSTART:20261218T133000Z', 'SUMMARY:Upcoming report', 'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n'));
    },
  });
  const { mode, overview } = JSON.parse((await call(handler, { origin: previewOrigin })).body);
  assert.equal(mode, 'public');
  assert.equal(overview.calendar.source, 'Bureau of Economic Analysis');
  assert.equal(overview.calendar.items.length, 1);
  assert.equal(overview.calendar.items[0].sourceUrl, 'https://www.bea.gov/news/schedule');
  assert.equal(overview.calendar.items[0].time, '2026-12-18T13:30:00.000Z');
});

test('failed feeds do not suppress working sources or produce synthetic public results', async () => {
  let fedCalls = 0;
  const handler = createInvestResearch({
    env: {}, clock,
    fetcher: async raw => {
      if (new URL(raw).hostname !== 'www.federalreserve.gov') {
        return new Response('Provider unavailable', { status: 403 });
      }
      fedCalls++;
      return new Response('<rss><channel><item><title>Source release</title><link>https://www.federalreserve.gov/example.htm</link><pubDate>Mon, 30 Nov 2026 10:00:00 GMT</pubDate></item></channel></rss>');
    },
  });
  const first = JSON.parse((await call(handler)).body);
  assert.equal(first.mode, 'public');
  for (const section of [first.overview.fx, first.overview.fxHistory, first.overview.calendar]) {
    assert.equal(section.status, 'unavailable');
    assert.deepEqual(section.items, []);
  }
  assert.equal(first.overview.news.status, 'available');
  assert.equal(first.overview.news.items[0].title, 'Source release');
  assert.equal(first.overview.news.asOf, '2026-11-30T10:00:00.000Z');
  const second = JSON.parse((await call(handler)).body);
  assert.equal(second.overview.news.retrievedAt, first.overview.news.retrievedAt);
  assert.equal(fedCalls, 1);
});

test('overlapping overview reads share one public response and an outage is cached briefly', async () => {
  let now = clock();
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  const handler = createInvestResearch({
    env: {},
    clock: () => now,
    fetcher: async () => {
      await waiting;
      return new Response(null, { status: 403 });
    },
  });
  const first = call(handler);
  now += 1000;
  const next = call(handler);
  release();
  const [a, b] = await Promise.all([first, next]);
  assert.equal(a.body, b.body);
  assert.ok(Object.values(JSON.parse(a.body).overview).every(section => section.status === 'unavailable'));
  assert.equal(a.headers['Cache-Control'], 'public, max-age=15');
  assert.equal(a.headers['Netlify-CDN-Cache-Control'], 'public, durable, s-maxage=15');
});

const ecbHeader = 'FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE,OBS_STATUS';
const ecbRate = (currency, date, rate, status = 'A') => `D,${currency},EUR,SP00,A,${date},${rate},${status}`;

test('ECB rates and bounded, chronological EUR/NOK history use the same cached source request', async () => {
  const quotes = Array.from({ length: 31 }, (_, index) => ecbRate('NOK', new Date(Date.UTC(2026, 9, 31 + index)).toISOString().slice(0, 10), 11 + index / 100));
  const rates = [
    ...quotes.reverse(), quotes[0],
    ecbRate('USD', '2026-11-30', 1.16),
    ecbRate('GBP', '2026-11-28', 0.88),
    ecbRate('NOK', '2026-10-01', 3.14),
    ecbRate('NOK', '2026-11-31', 4.14),
    ecbRate('NOK', '2026-12-02', 5.14),
    ecbRate('NOK', '2026-12-01', 6.14, 'M'),
    ecbRate('NOK', '2026-12-01', -1),
    ecbRate('NOK', '2026-12-01', 7.14),
    ecbRate('NOK', '2026-12-01', 8.14),
  ];
  let ecbRequests = 0;
  const handler = createInvestResearch({ env: {}, clock, fetcher: async (raw, { method }) => {
    const url = new URL(raw);
    if (url.hostname !== 'data-api.ecb.europa.eu') return new Response(null, { status: 404 });
    ecbRequests++;
    assert.equal(method, 'GET');
    assert.equal(url.pathname, '/service/data/EXR/D.GBP+NOK+USD.EUR.SP00.A');
    assert.equal(url.searchParams.get('lastNObservations'), '30');
    assert.equal(url.searchParams.get('endPeriod'), '2026-12-01');
    return new Response([ecbHeader, ...rates].join('\n'));
  } });
  const { overview } = JSON.parse((await call(handler)).body);
  assert.equal(overview.fx.status, 'available');
  assert.deepEqual(overview.fx.items.map(item => item.quote), ['USD', 'NOK', 'GBP']);
  assert.deepEqual(overview.fx.items[1].inputs, { denominator: 'EUR', EUR: 1, NOK: 11.3 });
  const history = overview.fxHistory;
  assert.equal(history.status, 'available');
  assert.equal(history.basis, 'daily_reference_rates');
  assert.equal(history.asOf, '2026-11-30');
  assert.equal(history.retrievedAt, '2026-12-01T00:00:00.000Z');
  assert.equal(new URL(history.sourceUrl).origin, 'https://www.ecb.europa.eu');
  assert.equal(history.items.length, 30);
  assert.equal(history.items[0].observationDate, '2026-11-01');
  assert.deepEqual(history.items.at(-1), { base: 'EUR', quote: 'NOK', rate: 11.3, observationDate: '2026-11-30', isReferenceRate: true, live: false });
  assert.deepEqual(history.items.map(item => item.observationDate), [...new Set(history.items.map(item => item.observationDate))].sort());
  await call(handler);
  assert.equal(ecbRequests, 1);
});

test('ECB 90-day XML feed is primary, validates dates and conflicts, and avoids calling the CSV API', async () => {
  const cubes = Array.from({ length: 31 }, (_, index) => {
    const date = new Date(Date.UTC(2026, 9, 31 + index)).toISOString().slice(0, 10);
    const rate = 11 + index / 100;
    const extra = date === '2026-11-30'
      ? '<Cube rate="1.16" currency="USD"/><Cube currency="GBP" rate="0.88"/>'
      : '';
    return `<Cube time="${date}"><Cube currency="NOK" rate="${rate}"/>${extra}</Cube>`;
  });
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gesmes:Envelope><Cube>',
    ...cubes.reverse(),
    cubes.at(-1), // identical duplicate date
    '<Cube time="2026-10-01"><Cube currency="NOK" rate="3.14"/></Cube>', // out of 60d window
    '<Cube time="2026-11-31"><Cube currency="NOK" rate="4.14"/></Cube>', // invalid calendar date
    '<Cube time="2026-12-02"><Cube currency="NOK" rate="5.14"/></Cube>', // future date
    '<Cube time="2026-12-01"><Cube currency="NOK" rate="-1"/></Cube>',   // negative rate
    '<Cube time="2026-12-01"><Cube currency="NOK" rate="7.14"/><Cube currency="NOK" rate="8.14"/></Cube>', // conflict
    '</Cube></gesmes:Envelope>',
  ].join('');
  let xmlRequests = 0;
  let csvRequests = 0;
  const handler = createInvestResearch({ env: {}, clock, fetcher: async (raw, { method }) => {
    const url = new URL(raw);
    if (url.hostname === 'data-api.ecb.europa.eu') { csvRequests++; return new Response(null, { status: 500 }); }
    if (url.hostname !== 'www.ecb.europa.eu') return new Response(null, { status: 404 });
    xmlRequests++;
    assert.equal(method, 'GET');
    assert.equal(url.pathname, '/stats/eurofxref/eurofxref-hist-90d.xml');
    return new Response(xml, { headers: { 'Content-Type': 'text/xml' } });
  } });
  const { overview } = JSON.parse((await call(handler)).body);
  assert.equal(csvRequests, 0);
  assert.equal(overview.fx.status, 'available');
  assert.deepEqual(overview.fx.items.map(item => item.quote), ['USD', 'NOK', 'GBP']);
  assert.deepEqual(overview.fx.items[1].inputs, { denominator: 'EUR', EUR: 1, NOK: 11.3 });
  const history = overview.fxHistory;
  assert.equal(history.status, 'available');
  assert.equal(history.basis, 'daily_reference_rates');
  assert.equal(history.asOf, '2026-11-30');
  assert.equal(history.items.length, 30);
  assert.equal(history.items[0].observationDate, '2026-11-01');
  assert.deepEqual(history.items.at(-1), { base: 'EUR', quote: 'NOK', rate: 11.3, observationDate: '2026-11-30', isReferenceRate: true, live: false });
  assert.deepEqual(history.items.map(item => item.observationDate), [...new Set(history.items.map(item => item.observationDate))].sort());
  await call(handler);
  assert.equal(xmlRequests, 1);
});

test('empty or malformed ECB XML falls back to the CSV endpoint', async () => {
  const handler = createInvestResearch({ env: {}, clock, fetcher: async raw => {
    const url = new URL(raw);
    if (url.hostname === 'www.ecb.europa.eu') return new Response('<gesmes:Envelope/>');
    if (url.hostname === 'data-api.ecb.europa.eu') return new Response([ecbHeader, ecbRate('NOK', '2026-11-30', 11.3)].join('\n'));
    return new Response(null, { status: 404 });
  } });
  const { overview } = JSON.parse((await call(handler)).body);
  assert.equal(overview.fx.status, 'available');
  assert.equal(overview.fx.items[0].quote, 'NOK');
});

test('a recent ECB rate is still available without enough observations for the history chart', async () => {
  const handler = createInvestResearch({ env: {}, clock, fetcher: async raw => {
    if (new URL(raw).hostname !== 'data-api.ecb.europa.eu') return new Response(null, { status: 404 });
    return new Response([ecbHeader, ecbRate('NOK', '2026-11-30', 11.3)].join('\n'));
  } });
  const { overview } = JSON.parse((await call(handler)).body);
  assert.equal(overview.fx.status, 'available');
  assert.equal(overview.fx.reason, 'partial_coverage');
  assert.deepEqual(overview.fx.items.map(item => item.quote), ['NOK']);
  assert.equal(overview.fxHistory.status, 'unavailable');
  assert.deepEqual(overview.fxHistory.items, []);
});

test('a failed optional SEC refresh keeps the verified annual filing available', async () => {
  const destinations = [];
  const handler = createInvestResearch({
    env: { SEC_USER_AGENT: 'Nortivo test contact@example.invalid' },
    fetcher: async (raw, { headers }) => {
      destinations.push(new URL(raw));
      assert.equal(headers['User-Agent'], 'Nortivo test contact@example.invalid');
      return new Response('Provider unavailable', { status: 403 });
    },
  });
  const result = await call(handler, { query: '?symbol=AAPL' });
  assert.ok(destinations.length > 0);
  assert.ok(destinations.every(url => url.origin === 'https://data.sec.gov' && url.pathname.includes('CIK0000320193.json')));
  assert.equal(JSON.parse(result.body).detail.fundamentals.basis, 'filed_snapshot');
  assert.ok(!result.body.includes('contact@example.invalid'));
});

async function refreshedFacts(changes = {}) {
  const row = { start: '2025-09-28', end: '2026-09-26', filed: '2026-11-03', form: '10-K', accn: '0000320193-26-000026' };
  const facts = Object.fromEntries(['Revenues', 'OperatingIncomeLoss', 'NetIncomeLoss'].map((tag, i) => [
    tag, { units: { USD: [{ ...row, val: 1234 - i, ...(changes.all ?? {}), ...(changes[tag] ?? {}) }] } },
  ]));
  const handler = createInvestResearch({ env: { SEC_USER_AGENT: 'Nortivo test contact@example.invalid' }, clock,
    fetcher: async () => Response.json({ cik: 320193, name: 'Apple Inc.', facts: { 'us-gaap': facts } }) });
  return JSON.parse((await call(handler, { query: '?symbol=AAPL' })).body).detail.fundamentals;
}

test('a live annual comparison requires all three numbers from the same fiscal interval and filing', async () => {
  assert.equal((await refreshedFacts()).basis, 'reported_annual_facts');
  const amendment = { form: '10-K/A', filed: '2026-11-21', accn: '0000320193-26-000027' };
  assert.equal((await refreshedFacts({ NetIncomeLoss: amendment })).basis, 'filed_snapshot');
  assert.equal((await refreshedFacts({ Revenues: { start: '2025-09-29' } })).basis, 'filed_snapshot');
});

test('future-dated SEC facts cannot replace the filed annual snapshot', async () => {
  assert.equal((await refreshedFacts({ all: { filed: '2027-01-10' } })).basis, 'filed_snapshot');
});
