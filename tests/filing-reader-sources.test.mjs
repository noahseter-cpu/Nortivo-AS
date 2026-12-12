import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { marketEditionStoragePath } from '../netlify/routing/market-edition.mjs';
import test from 'node:test';
import { filedSnapshot } from '../netlify/research/filing-snapshots.mjs';
import { researchCompanies } from '../dist/assets/invest/research-directory.mjs';

const assets = new URL('../dist/market-edition/assets/', import.meta.url);
const loadAsset = async name => JSON.parse(await readFile(new URL(name, assets), 'utf8'));

test('filing covers use local marks and the matching issuer for each quick pick', async () => {
  const { byCik, bySymbol } = await loadAsset('filing-marks.json');
  const files = new Set(await readdir(new URL('../companies/', assets), { recursive: true }));
  for (const path of new Set([...Object.values(byCik), ...Object.values(bySymbol)])) {
    assert.match(path, /^\/companies\/[a-z0-9_-]+\/logo\.(svg|png)$/);
    assert.ok(files.has(marketEditionStoragePath(path.slice('/companies/'.length))), path);
  }
  const { issuer } = await loadAsset('palantir-filing-reading.json');
  for (const { cik, symbol } of [issuer, ...researchCompanies]) {
    if (bySymbol[symbol]) assert.equal(byCik[cik], bySymbol[symbol], symbol);
  }
  const html = await readFile(new URL('../analyzer/index.html', assets), 'utf8');
  for (const [, symbol, path] of html.matchAll(/data-company="(\w+)"><img src="([^"]+)"/g)) {
    assert.equal(bySymbol[symbol], path);
  }
});

test('the opening film links its selected Palantir pages and findings to the same quarterly filing', async () => {
  const source = await loadAsset('palantir-filing-reading.json');
  const { filing, pages } = source;
  assert.equal(filing.form, '10-Q');
  assert.equal(filing.reportDate, '2026-09-30');
  assert.equal(filing.accession, '0001321655-26-000048');
  assert.ok(new URL(filing.sourceUrl).pathname.includes(filing.accession.replaceAll('-', '')));
  assert.deepEqual(pages.map(page => page.page), pages.map(page => page.page).sort((a, b) => a - b));
  assert.ok(pages.some(page => page.page === 10 && page.blocks.some(block => block.text?.includes('Stock-Based Compensation'))));
  for (const finding of source.findings) {
    const page = pages.find(page => page.id === finding.pageId);
    assert.ok(page?.rows.some(row => row.id === finding.rowId), finding.label);
    assert.ok(finding.anchor, finding.label);
  }
});

test('each filing comparison pairs every value with a distinct reporting period', async () => {
  const { pages, findings } = await loadAsset('palantir-filing-reading.json');
  for (const finding of findings) {
    const page = pages.find(entry => entry.id === finding.pageId);
    const { values } = page.rows.find(row => row.id === finding.rowId);
    assert.ok(values.length > 0 && values.every(Number.isFinite), finding.label);
    assert.equal(page.periodLabels.length, values.length, finding.label);
    assert.equal(new Set(page.periodLabels).size, values.length, finding.label);
  }
});

test('each offline issuer reading matches its official archive URL and quotes visible source text', async () => {
  const archives = await loadAsset('filing-archive-excerpts.json');
  for (const symbol of ['AAPL', 'NVDA', 'MSFT']) {
    const company = researchCompanies.find(item => item.symbol === symbol);
    const filing = filedSnapshot(company).filings[0];
    const [accession, doc] = Object.entries(archives).find(([, doc]) => doc.sourceUrl === filing.sourceUrl);
    assert.ok(new URL(filing.sourceUrl).pathname.includes(accession.replaceAll('-', '')));
    const byId = new Map(doc.sourceBlocks.map(block => [block.id, block]));
    assert.ok(doc.excerpts.length > 0);
    for (const finding of doc.excerpts) {
      assert.ok(byId.get(finding.sourceBlockId)?.text.includes(finding.text), symbol + ' ' + finding.label);
      assert.ok(finding.contextBlockIds.every(id => byId.has(id)), symbol);
    }
  }
});
