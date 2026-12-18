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

test('live excerpts share source paragraphs in filing order and keep nearby context within its section', () => {
  const business = 'Our products and services support customers in several markets through agreements with recurring fees.';
  const middle = 'The comparative figures in this paragraph cover the same fiscal period in the preceding year.';
  const finance = 'Revenue and gross margin increased, while expenses and operating income were reported for both fiscal periods.';
  const danger = 'Any risk or uncertainty in production could adversely affect the available supply chain for the remainder of the year.';
  const result = scanFiling(`
    <a name="operations-anchor"></a><h2>Operating performance</h2>
    <p>${business}</p><p>${middle}</p><p>${finance}</p>
    <div id="risk-chapter"></div><h2>Item 1A. Risk Factors</h2><p>${danger}</p>
    <p><span aria-hidden="TRUE">concealed-data</span>Future events may differ from the estimates in the reporting period.</p>
    <ix:header><p>concealed-header</p></ix:header><form><textarea>concealed-control</textarea></form>
    <p style="color: red; visibility: hidden !important">concealed-style</p>
  `);
  const byId = new Map(result.sourceBlocks.map(block => [block.id, block]));
  const find = subject => result.excerpts.find(excerpt => excerpt.subject === subject);
  const context = excerpt => excerpt.contextBlockIds.map(id => byId.get(id).text);
  assert.deepEqual(context(find('business')), ['Operating performance', business, middle]);
  assert.deepEqual(context(find('financials')), [middle, finance]);
  assert.deepEqual(context(find('risk')), ['Item 1A. Risk Factors', danger, 'Future events may differ from the estimates in the reporting period.']);
  assert.deepEqual(result.sourceBlocks.map(block => block.id), [...byId.keys()].sort((a, b) => a - b));
  assert.equal(result.sourceBlocks.filter(block => block.text === middle).length, 1);
  assert.equal(byId.get(find('financials').sourceBlockId).anchor, 'operations-anchor');
  assert.equal(byId.get(find('risk').sourceBlockId).anchor, 'risk-chapter');
  for (const excerpt of result.excerpts) assert.ok(byId.get(excerpt.sourceBlockId).text.includes(excerpt.text));
  assert.doesNotMatch(JSON.stringify(result), /concealed/);
});

test('source reading is bounded even when a selected sentence is near the end of a long paragraph', () => {
  const long = 'The table compares the reporting years. '.repeat(70);
  const last = 'Operating income and revenue both rose across the periods presented in the financial statements.';
  const text = long + last;
  const result = scanFiling(`<h2>Item 8. Financial Statements</h2>
    <p>${long}</p><p id="operating-income">${text}</p><p>${long}</p>`);
  const selected = result.excerpts.find(excerpt => excerpt.subject === 'financials');
  const focus = result.sourceBlocks.find(block => block.id === selected.sourceBlockId);
  assert.equal(selected.text, last);
  assert.ok(focus.text.endsWith(last));
  assert.equal(focus.anchor, 'operating-income');
  assert.deepEqual(selected.contextBlockIds, [focus.id]);
  assert.equal(scanFiling('<p>Nothing matched.</p>').sourceBlocks.length, 0);
});

test('the featured Palantir filing resolves through the normal index without a live SEC connection', async () => {
  const handle = createFilingAnalyzer({ env: {}, fetcher: () => assert.fail('unexpected Internet access') });
  const search = read(await handle(event({ action: 'search', q: 'Palantir' })));
  const company = search.issuers.find(item => item.symbol === 'PLTR');
  const filings = read(await handle(event({ action: 'filings', cik: company.cik, form: '10-Q' })));
  const filing = filings.filings[0];
  const scan = read(await handle(event({ action: 'scan', cik: company.cik, form: filing.form, accession: filing.accession })));
  assert.equal(scan.mode, 'reading');
  assert.equal(scan.reading.filing.accession, filing.accession);
  assert.deepEqual(read(await handle(event({ action: 'filings', cik: company.cik, form: '10-K' }))).filings, []);
});

function secWithDocument(document, sourceDocument = testFiling) {
  const reads = [];
  const handle = createFilingAnalyzer({
    env: { SEC_USER_AGENT: 'Nortivo analyzer test research@example.test' }, reserve: async () => true,
    clock: () => Date.parse('2026-12-02T12:00:00Z'),
    fetcher: async value => {
      reads.push(new URL(value).pathname);
      if (reads.at(-1).startsWith('/submissions/')) return Response.json({
        cik: 320193, name: 'Apple Inc.',
        filings: { recent: {
          accessionNumber: [accession], filingDate: ['2026-11-03'], reportDate: ['2026-09-26'], form: ['10-K'],
          primaryDocument: [document],
        } },
      });
      return new Response(typeof sourceDocument === 'function' ? sourceDocument() : sourceDocument, { headers: { 'Content-Type': 'text/html' } });
    },
  });
  return { handle, reads };
}

test('an SEC accession index is not the primary document and cannot be advertised or scanned as one', async () => {
  for (const name of [null, 'bad/file.htm', accession + '-index.html']) {
    const { handle, reads } = secWithDocument(name);
    const list = read(await handle(event({ action: 'filings', cik })));
    assert.ok(list.mode === 'archive' || list.filings.length === 0);
    assert.equal(read(await handle(event({ action: 'scan', cik, accession, form: '10-K' }))).mode, 'archive');
    assert.equal(reads.length, 1);
  }
});

test('an empty SEC document is not a successful live reading', async () => {
  let empty = true;
  const { handle } = secWithDocument('aapl-annual.htm', () => empty ? '<html><body><div></div></body></html>' : testFiling);
  const result = await handle(event({ action: 'scan', cik, accession, form: '10-K' }));
  assert.equal(read(result).mode, 'archive');
  assert.match(result.headers['Netlify-CDN-Cache-Control'], /s-maxage=30$/);
  empty = false;
  const recovered = await handle(event({ action: 'scan', cik, accession, form: '10-K' }));
  assert.equal(read(recovered).mode, 'live');
});
