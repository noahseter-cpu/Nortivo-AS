import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import test from 'node:test';
import vm from 'node:vm';
import { recoverSimulatorSnapshot } from '../scripts/import-andra-edition.mjs';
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

test('both risk tools ship local return histories for every company in their picker', async () => {
  const datasets = new Map();
  for (const tool of ['portfolio-analyser', 'risk-correlation']) {
    const page = await read('lab/' + tool + '/index.html');
    const config = JSON.parse(/<script type="application\/json" id="(?:pa-data|lt-data)">([^<]+)<\/script>/.exec(page)[1]);
    for (const [region, reference] of Object.entries(config.files)) {
      if (datasets.has(reference)) continue;
      const name = reference.split('?')[0];
      assert.equal(name, 'lab-risk-' + region + '.js');
      const data = await read('assets/' + name);
      const prefix = '(window.ANDRA_RISK=window.ANDRA_RISK||{}).' + region + '=';
      assert.ok(data.startsWith(prefix) && data.endsWith(';\n'));
      // The donor minifier leaves identifier keys unquoted. Return values are numeric lists.
      const json = data.slice(prefix.length, -2).replace(/([{,])([A-Za-z_$][\w$]*):/g, '$1"$2":');
      datasets.set(reference, JSON.parse(json).series);
    }
    for (const company of config.companies) {
      assert.ok(datasets.get(config.files[company.m])?.[company.s]?.includes(','), company.s);
    }
    if (tool === 'portfolio-analyser') assert.ok(datasets.get(config.files.fx)?.EUR);
  }
});

test('Tools Map simulators can load the dataset referenced by their start buttons', async () => {
  const map = await read('tools-map/index.html');
  const routes = [...map.matchAll(/href="(\/simulators\/[a-z-]+\/)"/g)].map(match => match[1]);
  const datasets = new Set();
  for (const route of new Set(routes)) {
    const page = await read(route.slice(1) + 'index.html');
    const config = /<script\b[^>]*\bid="(?:quiz|pb|fed)-config"[^>]*>([^<]+)<\/script>/.exec(page);
    if (!config) continue;
    const { file, src } = JSON.parse(config[1]);
    const [name, version] = file.split('?v=');
    const dataset = await read('assets/' + name);
    assert.equal(createHash('sha256').update(dataset).digest('hex').slice(0, 10), version, route);
    assert.ok(src, route);
    const payload = /^\(window\.ANDRA_SIMDATA=window\.ANDRA_SIMDATA\|\|\{\}\)\.[a-z]+=(\{[^\n]+\});\n$/.exec(dataset);
    assert.ok(payload, route);
    assert.ok(Object.keys(JSON.parse(payload[1])).length, route);
    datasets.add(name);
  }
  assert.equal(datasets.size, 5);
});

test('the importer restores absent simulator data together with its source label', async t => {
  const target = await mkdtemp(path.join(tmpdir(), 'nortivo-simdata-'));
  t.after(() => rm(target, { recursive: true, force: true }));
  const route = 'simulators/name-the-crash/index.html';
  const asset = 'assets/simdata-crash.js';
  const old = '<script type="application/json" id="quiz-config">{"file":"simdata-crash.js?v=older","src":"Older snapshot","rounds":10}</script>';
  assert.equal(await recoverSimulatorSnapshot(old, route, new Set([asset]), target), old);
  const restored = await recoverSimulatorSnapshot(old, route, new Set(), target);
  const config = JSON.parse(restored.match(/>([^<]+)</)[1]);
  assert.equal(config.rounds, 10);
  assert.notEqual(config.src, 'Older snapshot');
  assert.equal(await readFile(path.join(target, asset), 'utf8'), await read(asset));
  assert.ok((await read(route)).includes(config.file));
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

test('the Fed district map can load both of its local WebGL texture inputs', async () => {
  const page = await read('fed-rates/index.html');
  const config = JSON.parse(/<div class="fr-night"[^>]*>[\s\S]*?<script type="application\/json">([^<]+)<\/script>/.exec(page)[1]);
  for (const src of [config.day, config.night]) {
    const route = new URL(src, 'https://nortivo.no/fed-rates/').pathname;
    assert.match(route, /^\/market-edition\/assets\//);
    const bytes = await readFile(new URL(route.slice('/market-edition/'.length), archive));
    assert.equal(bytes.readUInt16BE(), 0xffd8);
  }
});

test('Crypto Compare loads the Andra layout for its coin picker and export menu', async () => {
  const page = await read('crypto/compare/index.html');
  const styles = [...page.matchAll(/<link rel="stylesheet" href="\/market-edition\/([^"?]+)(?:\?[^"]*)?">/g)];
  const css = (await Promise.all(styles.map(match => read(match[1])))).join('\n');
  assert.match(css, /\.cp-pick\s*\{[^}]*display:\s*flex/);
  assert.match(css, /\.cp-exp__m\s*\{[^}]*position:\s*absolute/);
});

// Execute the shipped calculator with the chart offscreen. This keeps the
// numbers and explanatory text under test even in a clean archive.
async function labResult(tool, values) {
  const inputs = Object.fromEntries(Object.entries(values).map(([id,value]) =>
    [id,{ value: String(value), setAttribute() {} }]));
  const result = {}, notice = {}, plot = { clientWidth: 0, clientHeight: 0, addEventListener() {} };
  const root = {
    getAttribute: () => tool,
    querySelectorAll: () => [],
    querySelector(selector) {
      if (selector.includes('data-group')) return { getAttribute: () => '95' };
      return ({'.lt-status':notice,'.dd__plot':plot,'.lt-result':result,'.lt-tool':{}})[selector] || null;
    },
  };
  vm.runInNewContext(await read('assets/lab.js'), {
    document: {querySelector: () => root, getElementById: id => inputs[id]},
    window: { addEventListener() {} }, location: {hash:''},
  });
  return { html: result.innerHTML, notice: notice.textContent };
}

test('position sizing floors decimal risk exactly and discloses a position above cash', async()=>{
  const fields = {'v-acct':1000,'v-risk':1,'v-entry':100,'v-stop':99.80,'v-vol':30,'v-days':5};
  const exact = await labResult('var', fields);
  assert.match(exact.html, /Shares<\/span><span class="kpi__level">50<\/span>/);
  assert.match(exact.notice, /exceeds.*account/i);
  assert.match(exact.html, /5-day/);
  const below = await labResult('var', {...fields,'v-acct':999.99});
  assert.match(below.html, /Shares<\/span><span class="kpi__level">49<\/span>/);
  const small = await labResult('var', {...fields,'v-acct':100,'v-stop':50});
  assert.match(small.notice, /one share/);
});

test('real return correctly identifies deflation and negative real growth',async()=>{
  const fields = {'r-start':10000,'r-nom':5,'r-inf':-3,'r-tax':0,'r-yrs':1};
  const deflation = await labResult('real',fields);
  assert.match(deflation.html,/Purchasing power gained/);
  assert.match(deflation.html,/8\.25%/);
  assert.doesNotMatch(deflation.html,/overstates/);
  const inflation = await labResult('real',{...fields,'r-nom':2,'r-inf':5});
  assert.match(inflation.html,/Purchasing power lost/);
  assert.doesNotMatch(inflation.html,/overstates/);
});
