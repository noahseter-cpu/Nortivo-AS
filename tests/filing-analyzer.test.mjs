import test from 'node:test';
import assert from 'node:assert/strict';
import { createFilingAnalyzer } from '../netlify/functions/filing-analyzer.mjs';
import { scanFiling } from '../netlify/research/filing-excerpts.mjs';

const testFiling = `<!doctype html><html><body>
  <div id="section-business"><h2>Item 1. Business</h2>
    <p>We deliver products and services to customers in different markets, with an emphasis on long-term support and technical education.</p>
  </div>
  <div id="section-risk"><h2>Item 1A. Risk Factors</h2>
    <p>Changes in supply conditions may adversely affect our business, and the associated risk should be considered when evaluating disruption scenarios.</p>
  </div>
  <script>Risk risk private-script-message could adversely affect our business, according to this non-content.</script>
  <div style="display: none">Risk risk private-hidden-message would be a duplicate if hidden text were included at all.</div>
</body></html>`;
const url = 'https://nortivo.no/.netlify/functions/filing-analyzer';
const event = (params, options = {}) => ({
  rawUrl: url + '?' + new URLSearchParams(params),
  httpMethod: 'GET',
  headers: {},
  ...options,
});
const read = result => JSON.parse(result.body);
const cik = '0000320193';
const accession = '0000320193-26-000026';

test('source scan returns only visible paragraphs and keeps source anchors', () => {
  const result = scanFiling(testFiling);
  assert.ok(result.wordCount > 30);
  assert.deepEqual(result.excerpts.map(({ subject, anchor }) => [subject, anchor]), [
    ['business', 'section-business'],
    ['risk', 'section-risk'],
  ]);
  assert.doesNotMatch(JSON.stringify(result), /private-script-message|private-hidden-message/);
});

test('SEC lookup resolves a verified accession and analyzes one same-origin source document', async () => {
  const requested = [];
  let claims = 0;
  const handle = createFilingAnalyzer({
    env: { SEC_USER_AGENT: 'Nortivo analyzer test research@example.test' },
    reserve: async () => { claims++; return true; },
    fetcher: async (value, { redirect, headers }) => {
      assert.equal(redirect, 'error');
      assert.equal(headers['User-Agent'], 'Nortivo analyzer test research@example.test');
      requested.push(value);
      if (new URL(value).pathname.endsWith('company_tickers_exchange.json')) return Response.json({
        fields: ['cik', 'name', 'ticker', 'exchange'],
        data: [[320193, 'Apple Inc.', 'AAPL', 'Nasdaq']],
      });
      if (new URL(value).pathname.startsWith('/submissions/')) return Response.json({
        cik: 320193, name: 'Apple Inc.',
        filings: { recent: {
          accessionNumber: [accession], filingDate: ['2026-11-03'], reportDate: ['2026-09-26'], form: ['10-K'],
          primaryDocument: ['aapl-annual.htm'], primaryDocDescription: ['Annual report'],
        } },
      });
      assert.equal(value, 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/aapl-annual.htm');
      return new Response(testFiling, { headers: { 'Content-Type': 'text/html' } });
    },
  });
  const search = read(await handle(event({ action: 'search', q: 'Apple' })));
  assert.equal(search.issuers[0].cik, cik);
  assert.equal(search.mode, 'live');
  const filings = read(await handle(event({ action: 'filings', cik })));
  assert.equal(filings.filings[0].accession, accession);
  const scanEvent = event({ action: 'scan', cik, accession, form: '10-K' });
  const [one, two] = await Promise.all([handle(scanEvent), handle(scanEvent)]);
  assert.equal(one.statusCode, 200);
  assert.deepEqual(read(one), read(two));
  assert.equal(read(one).excerpts[1].subject, 'risk');
  assert.equal(read(one).mode, 'live');
  const missing = await handle(event({ action: 'scan', cik, accession: '0000320193-22-000001', form: '10-K' }));
  assert.equal(missing.statusCode, 404);
  assert.equal(requested.length, 3);
  assert.equal(claims, requested.length);
});

test('unconfigured SEC access yields labeled, source-linked snapshots and never calls a provider', async () => {
  const handle = createFilingAnalyzer({ env: {}, fetcher: () => assert.fail('unexpected Internet access') });
  const search = read(await handle(event({ action: 'search', q: 'AAPL' })));
  assert.equal(search.mode, 'archive');
  assert.equal(search.issuers[0].symbol, 'AAPL');
  const filings = read(await handle(event({ action: 'filings', cik })));
  assert.equal(filings.filings[0].form, '10-K');
  const scan = read(await handle(event({ action: 'scan', cik, accession, form: '10-K' })));
  assert.equal(scan.mode, 'archive');
  assert.equal(scan.facts[0].unit, 'USD');
  assert.equal(scan.excerpts, undefined);
  assert.match(scan.filing.sourceUrl, /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\//);
});

test('the analyzer is GET-only and rejects foreign origins and unrecognized inputs before provider work', async () => {
  const handle = createFilingAnalyzer({ env: {}, fetcher: () => assert.fail('unexpected provider work') });
  const query = { action: 'search', q: 'AAPL' };
  assert.equal((await handle(event(query, { httpMethod: 'POST' }))).statusCode, 405);
  assert.equal((await handle(event(query, { rawUrl: url.replace('nortivo.no', 'invest.nortivo.no') }))).statusCode, 404);
  assert.equal((await handle(event(query, { headers: { 'sec-fetch-site': 'cross-site' } }))).statusCode, 403);
  assert.equal((await handle(event({ ...query, source: 'https://example.test/' }))).statusCode, 400);
  assert.equal((await handle({ ...event(query), rawUrl: url + '?action=search&q=AAPL&q=MSFT' })).statusCode, 400);
});
