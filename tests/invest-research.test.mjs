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
  const detail = JSON.parse((await call(handler, { origin: previewOrigin, query: '?symbol=AAPL' })).body).detail;
  assert.equal(detail.fundamentals.basis, 'filed_snapshot');
  assert.equal(detail.fundamentals.items[0].value, 478_834_000_000);
  assert.equal((await call(handler)).statusCode, 404);
  assert.throws(() => createInvestResearch({ env: { CONTEXT: 'production' }, fixture: true, previewPort: 4786 }));
  assert.equal(requests, 0);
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
  for (const section of [first.overview.fx, first.overview.calendar]) {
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
