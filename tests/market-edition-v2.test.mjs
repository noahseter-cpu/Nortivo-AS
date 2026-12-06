import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { adaptEditionV2Html, comparisonHistory } from '../scripts/market-edition-v2.mjs';

const archive = new URL('../dist/market-edition/', import.meta.url);
const read = file => readFile(new URL(file, archive), 'utf8');

test('the V2 import strips foreign account state and keeps the ranked game connected to Nortivo', () => {
  const fixture = '<script>try{if(localStorage.getItem(\'andra-session\'))document.documentElement.classList.add(\'signed\')}catch(e){}</script>'
    + '<main data-league-api="https://fictional-test.supabase.co" data-league-key="sb_publishable_fixture-only" data-horse="../old-horse.png">'
    + '<a href="../account/">Sign in</a></main>';
  const page = adaptEditionV2Html(fixture, 'leagues/index.html');
  assert.doesNotMatch(page, /supabase\.co|sb_publishable_|andra-session/);
  assert.match(page, /data-league-api=""/);
  assert.match(page, /href="\/account\/\?from=leagues"/);
  assert.match(page, /data-horse="\/assets\/brand\/nortivo-approved\.png"/);
});

test('the complete V2 static archive includes the historical simulator, new tools and recovered search pages', async () => {
  const [manifest, league, ranked, history, quiz, cv, ticker, home, account, consent, bridge] = await Promise.all([
    'market-edition.json', 'leagues/index.html', 'simulators/trading-simulator/index.html',
    'simulators/trade-the-history/index.html', 'division-test/index.html', 'cv-builder/index.html',
    'companies/virt/index.html', 'index.html', 'account/index.html', 'assets/consent.js', 'assets/league-api.js',
  ].map(read));
  assert.equal(JSON.parse(manifest).documents, 3403);
  assert.equal(JSON.parse(manifest).cryptoComparisonSeries, 100);
  assert.match(league, /assets\/league-api\.js/);
  assert.match(league, /href="\/account\/\?from=leagues"/);
  assert.match(ranked, /assets\/terminal\.js/);
  assert.match(history, /Trade the History/);
  assert.match(quiz, /Saved in this browser/);
  assert.match(cv, /CV Builder/i);
  assert.match(ticker, /Virtu Financial/i);
  assert.match(home, /Engineering the future of trading/);
  assert.match(home, /href="\/leagues\/">Ranked Trading Leagues/);
  assert.match(home, /href="\/simulators\/trade-the-history\/">Trade the History/);
  assert.match(account, /https:\/\/invest\.nortivo\.no\/account\//);
  assert.doesNotMatch([league, ranked, quiz, home, account, consent, bridge].join('\n'),
    /supabase\.co|sb_(?:secret|publishable)_|andra-session|googletagmanager\.com|cloudflareinsights\.com/);
  assert.match(bridge, /same-origin/);
  assert.match(consent, /nortivo-edition-consent/);
  new vm.Script(consent);
  new vm.Script(await read('assets/division-test.js'));
  new vm.Script(await read('assets/terminal.js'));
});

test('Crypto Compare preserves dated prices from the source without generating missing observations', async () => {
  assert.deepEqual(comparisonHistory({ t0: '2026-12-04' }, { start: '2026-12-03', p: [5, 6, 4] }),
    { s: '2026-12-04', p: [6, 4] });
  assert.equal(comparisonHistory({ t0: '2026-12-02' }, { start: '2026-12-03', p: [5, 6, 4] }), null);
  const page = await read('crypto/compare/index.html');
  const config = JSON.parse(/<script\b[^>]*id="cp-data"[^>]*>([\s\S]*?)<\/script>/.exec(page)[1]);
  assert.equal(config.coins.length, 100);
  for (const coin of config.coins) {
    const series = JSON.parse(await read('crypto/compare/data/' + coin.id + '.json'));
    assert.equal(series.s, coin.t0);
    assert.ok(series.p.length >= 2);
    assert.ok(series.p.every(value => Number.isFinite(value) && value > 0));
  }
});
