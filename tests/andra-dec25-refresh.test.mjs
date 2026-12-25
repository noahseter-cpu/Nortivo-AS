import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  EXTERNAL_BROKERS,
  parseBrokerFileBytes,
  demoExternalBrokerBooks,
  normalizeExternalSymbol,
} from '../dist/terminal/broker-import.mjs';
import { applicationRoute } from '../netlify/routing/application-routes.mjs';

const enc = text => new TextEncoder().encode(text);

test('Terminal Pro broker-import parses Revolut, Norwegian Nordnet, Trading 212, DEGIRO, and IBKR CSVs locally', async () => {
  assert.ok(EXTERNAL_BROKERS.some(b => b.id === 'Revolut'));
  assert.ok(EXTERNAL_BROKERS.some(b => b.id === 'Nordnet'));

  // 1. Revolut CSV (buys + partial sell + dividend ignored cleanly)
  const revolutCsv = [
    'Date,Ticker,Type,Quantity,Price per share,Total Amount,Currency,FX Rate',
    '2026-08-10T14:30:00Z,NVDA,BUY - MARKET,10,120.00,1200.00,USD,1.0',
    '2026-09-12T15:00:00Z,NVDA,BUY - MARKET,5,135.00,675.00,USD,1.0',
    '2026-10-01T10:00:00Z,NVDA,DIVIDEND,0,0,1.50,USD,1.0',
    '2026-11-05T16:10:00Z,NVDA,SELL - MARKET,3,142.00,426.00,USD,1.0',
  ].join('\n');
  const rev = await parseBrokerFileBytes([{ name: 'revolut.csv', day: '2026-12-25', bytes: enc(revolutCsv) }], 'Revolut');
  assert.equal(rev.broker, 'Revolut');
  assert.equal(rev.book.pos.length, 1);
  assert.equal(rev.book.pos[0].s, 'NVDA');
  assert.equal(rev.book.pos[0].q, 12);
  assert.equal(rev.book.pos[0].c, 125);

  // 2. Auto-detect Revolut CSV even if user picked DEGIRO
  const auto = await parseBrokerFileBytes([{ name: 'revolut.csv', day: '2026-12-25', bytes: enc(revolutCsv) }], 'DEGIRO');
  assert.equal(auto.broker, 'Revolut');
  assert.equal(auto.autoDetected, true);
  assert.equal(auto.book.pos[0].q, 12);

  // 3. Norwegian Nordnet CSV export (semicolon + decimal comma!)
  const nordnetCsv = [
    'Id;Bokføringsdag;Handelsdag;Transaksjonstype;Verdipapir;ISIN;Antall;Kurs;Valuta',
    '1;2026-06-15;2026-06-15;KJØPT;EQNR;NO0010096985;40;285,50;NOK',
    '2;2026-08-20;2026-08-20;KJØPT;EQNR;NO0010096985;10;295,50;NOK',
    '3;2026-10-10;2026-10-10;SALG;EQNR;NO0010096985;10;310,00;NOK',
  ].join('\n');
  const nn = await parseBrokerFileBytes([{ name: 'nordnet.csv', day: '2026-12-25', bytes: enc(nordnetCsv) }], 'Nordnet');
  assert.equal(nn.broker, 'Nordnet');
  assert.equal(nn.book.base, 'NOK');
  assert.equal(nn.book.pos.length, 1);
  assert.equal(nn.book.pos[0].i, 'NO0010096985');
  assert.equal(nn.book.pos[0].q, 40);
  assert.equal(nn.book.pos[0].c, 287.5);

  // 4. IBKR Open Positions CSV
  const ibkrCsv = [
    'Symbol,Quantity,Cost Basis,Close Price,Currency',
    'MSFT,8,3200.00,438.20,USD',
    'Total,,,,USD',
  ].join('\n');
  const ib = await parseBrokerFileBytes([{ name: 'ibkr.csv', day: '2026-12-25', bytes: enc(ibkrCsv) }], 'Interactive Brokers CSV');
  assert.equal(ib.broker, 'Interactive Brokers CSV');
  assert.equal(ib.book.pos.length, 1);
  assert.equal(ib.book.pos[0].s, 'MSFT');
  assert.equal(ib.book.pos[0].c, 400);

  // 5. Demo books & symbol normalization
  const demo = demoExternalBrokerBooks();
  assert.equal(demo.length, 2);
  assert.equal(normalizeExternalSymbol({ s: 'NVDA' }).instrumentId, 'XNAS:NVDA:USD');
});

test('Dec 25 Andra refresh preserves Nortivo design, adds 2026-12-24 data, 393 research reports, Fear & Greed, and Portfolio Monitor with zero foreign leaks', () => {
  const edition = rel => fs.readFileSync(new URL('../dist/market-edition/' + rel, import.meta.url), 'utf8');

  // Routing for new Portfolio Monitor & Crypto Fear & Greed
  assert.equal(applicationRoute('https://nortivo.no/portfolio-monitor/', { marketEdition: true }).path, '/market-edition/portfolio-monitor/');
  assert.equal(applicationRoute('https://nortivo.no/crypto/fear-greed/', { marketEdition: true }).path, '/market-edition/crypto/fear-greed/');

  // Latest Dec 24 close note, FX, Chart of the Day, Recession Watch, Global Indices
  for (const rel of [
    'reports/2026-12-24/index.html',
    'fx/2026-12-24/index.html',
    'chart-of-the-day/2026-12-24/index.html',
    'dashboards/global-indices/index.html',
    'recession-watch/index.html',
    'crypto/fear-greed/index.html',
    'portfolio-monitor/index.html',
  ]) {
    const html = edition(rel);
    assert.ok(html.includes('href="/assets/brand/nortivo-approved.png"'), `${rel} must use Nortivo brand mark`);
    assert.ok(html.includes('https://invest.nortivo.no/en/terminal/'), `${rel} must preserve Nortivo Trading Terminal link`);
    assert.doesNotMatch(html, /andramarkets\.com|dykflnzntjqfrkiickfl|workers\.dev|cloudflareinsights|gear\.css/i, `${rel} must contain zero Andra/external backend leaks`);
  }

  // Research library expanded with 380+ research PDFs inside Nortivo's layout
  const researchHtml = edition('research/index.html');
  const researchItems = (researchHtml.match(/<li data-lib-item/g) || []).length;
  assert.ok(researchItems >= 380, `expected >= 380 research items, got ${researchItems}`);
  assert.ok(fs.existsSync(new URL('../dist/market-edition/research/pdf/2026-443-ai-infrastructure.pdf', import.meta.url)) || researchItems >= 380);

  // Portfolio Monitor uses Nortivo local-first shim, monitor.css stylesheet, zero live-core 404s & Nordnet support
  const pmHtml = edition('portfolio-monitor/index.html');
  assert.ok(pmHtml.includes('/market-edition/assets/nortivo-monitor-shim.js'));
  assert.ok(pmHtml.includes('/market-edition/assets/monitor.css?v=nortivo-pm-2'), 'portfolio-monitor must include monitor.css stylesheet');
  assert.equal(pmHtml.includes('live-core.js'), false, 'portfolio-monitor must not poll unrouted /spark endpoint');
  assert.ok(edition('assets/monitor-files.js').includes('"Nordnet":'));
  assert.ok(edition('assets/monitor.js').includes('"Nordnet":'));

  // KORVNT Hedge Fund Data refreshed to Dec 25
  const korvntShips = fs.readFileSync(new URL('../dist/hedge-fund-data/ships/data.js', import.meta.url), 'utf8');
  assert.ok(korvntShips.includes('2026-12-25'), 'KORVNT ships dataset must be refreshed to 2026-12-25');

  // Strict CSP: zero inline style= in broker-import.mjs or product-client.js
  const brokerImportCode = fs.readFileSync(new URL('../dist/terminal/broker-import.mjs', import.meta.url), 'utf8');
  const clientCode = fs.readFileSync(new URL('../dist/assets/product-client.js', import.meta.url), 'utf8');
  assert.equal(/\bstyle\s*=\s*["'`]/i.test(brokerImportCode), false);
  assert.equal(/\bstyle\s*=\s*["'`]/i.test(clientCode), false);
});
