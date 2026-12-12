import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import vm from 'node:vm';
import { buildKorvntHedgeFundData } from '../scripts/build-korvnt-hedge-fund-data.mjs';
import { korvntHeader, KORVNT_PRESENTATION_VERSION } from '../scripts/public-pages/security.mjs';

const dist = fileURLToPath(new URL('../dist', import.meta.url));
const modules = ['attention', 'insiders', 'jets', 'orbit', 'positioning', 'power', 'predictions', 'ships'];
const suite = 'hedge-fund-data';

test('the local build produces the KORVNT suite with the current dataset bytes', async t => {
  const work = await mkdtemp(path.join(os.tmpdir(), 'korvnt-data-build-'));
  t.after(() => rm(work, { recursive: true, force: true }));
  const source = path.join(dist, 'market-edition');
  const fixture = path.join(work, 'market-edition');
  await mkdir(path.join(fixture, 'assets'), { recursive: true });
  await Promise.all([
    cp(path.join(source, suite), path.join(fixture, suite), { recursive: true }),
    cp(path.join(source, 'assets', 'connections.js'), path.join(fixture, 'assets', 'connections.js')),
  ]);
  await buildKorvntHedgeFundData(work);

  const output = path.join(work, suite);
  assert.deepEqual((await readdir(output)).sort(), ['atlas.js', 'connections.js', 'cx.js', 'index.html', 'shell.css', ...modules].sort());
  assert.deepEqual(await readFile(path.join(output, 'shell.css')), await readFile(path.join(dist, suite, 'shell.css')));
  const atlas = await readFile(path.join(output, 'atlas.js'), 'utf8');
  assert.equal(atlas, await readFile(path.join(dist, suite, 'atlas.js'), 'utf8'));
  assert.doesNotThrow(() => new vm.Script(atlas));
  for (const tool of ['', ...modules]) {
    const page = await readFile(path.join(output, tool, 'index.html'), 'utf8');
    const pathname = tool ? `/${suite}/${tool}/` : `/${suite}/`;
    assert.equal(page, await readFile(path.join(dist, suite, tool, 'index.html'), 'utf8'));
    assert.ok(page.includes(`rel="canonical" href="https://korvnt.no${pathname}"`));
    assert.ok(page.includes(`property="og:url" content="https://korvnt.no${pathname}"`));
    assert.match(page, /<title>[^<]+ · KORVNT<\/title>/);
    assert.match(page, /href="\/en\/" aria-label="KORVNT home"/);
    assert.ok(page.includes(`<div class="hf-masthead ks-site" id="top">${korvntHeader('en', { dataPage: true })}</div>`));
    assert.equal((page.match(/class="ks-header"/g) || []).length, 1);
    assert.equal((page.match(/id="ks-menu"/g) || []).length, 1);
    assert.ok(page.includes(`href="/assets/security-core/styles.css?v=${KORVNT_PRESENTATION_VERSION}"`));
    assert.ok(page.includes(`src="/assets/security-core/preview.js?v=${KORVNT_PRESENTATION_VERSION}"`));
    assert.match(page, /href="\/hedge-fund-data\/shell\.css\?v=[0-9a-f]{10}"/);
    assert.doesNotMatch(page, /nortivo-approved|search-btn|assets\/consent\.js|data-market-terminal/);
    if (tool) {
      assert.match(page, /<h1\b[^>]*>[^<]+<\/h1>/);
      assert.ok(page.includes(`src="/${suite}/${tool}/data.js?`));
      assert.ok(page.includes(`href="/hedge-fund-data/#agent-${tool}" aria-label="Back to Hedge Fund Data"`));
      assert.match(page, /src="\/hedge-fund-data\/connections\.js/);
      assert.doesNotMatch(page, /market-edition-compact-brand|class="fn"/);
      assert.deepEqual(await readFile(path.join(output, tool, 'data.js')), await readFile(path.join(source, suite, tool, 'data.js')));
    } else {
      assert.match(page, /class="go" href="#row">Browse datasets<svg class="arr" viewBox="0 0 64 10" aria-hidden="true"><path d="M0 5h62M57 1l5 4-5 4"/);
      assert.match(page, /id="row" aria-label="Datasets" tabindex="-1"/);
      assert.match(page, /class="nav__btn" href="\/en\/#services">Cybersecurity<\/a>/);
      assert.match(page, /class="ks-endorsement" href="https:\/\/nortivo\.no\/en\/">A Nortivo company/);
      assert.match(page, /<header class="hf-intro">[\s\S]*?<\/header>\s*<section class="hf-atlas"/);
      assert.match(page, /src="\/hedge-fund-data\/atlas\.js\?v=[0-9a-f]{10}"/);
      assert.doesNotMatch(page, /assets\/hf\/landing\.js|assets\/space\.js/);
      for (const control of ['prev', 'next', 'pause', 'scrub', 'choose']) assert.ok(page.includes('id="hf-' + control + '"'));
      assert.match(page, /href="\/live-markets\/">Live Markets<\/a>/);
      for (const tool of modules) assert.ok(page.includes(`class="ls__t" href="/${suite}/${tool}/"`));
      assert.equal((page.match(/<time datetime=/g) || []).length, modules.length);
      const ships = await readFile(path.join(output, 'ships', 'data.js'), 'utf8');
      const { AIS } = JSON.parse(ships.trim().replace(/^window\.HFDATA\s*=\s*/, '').replace(/;$/, ''));
      const shipCard = page.match(/<a class="ls__t" href="\/hedge-fund-data\/ships\/"[^>]*>[\s\S]*?<\/a>/)[0];
      assert.ok(shipCard.includes(`<b>${AIS.v.length.toLocaleString('en-US')}</b>`));
      assert.ok(shipCard.includes(`datetime="${AIS.sampled.slice(0, 10)}"`));
    }
  }

  const drawer = await readFile(path.join(output, 'connections.js'), 'utf8');
  assert.equal(drawer, await readFile(path.join(dist, suite, 'connections.js'), 'utf8'));
  assert.doesNotThrow(() => new vm.Script(drawer));
  assert.match(drawer, /https:\/\/www\.tradingview\.com\/chart\/\?symbol=/);
  assert.doesNotMatch(drawer, /createElement\("iframe"\)|widgetembed|AndraConsent/);
  assert.match(drawer, /\$\{companyOrigin\}\/companies\/go\//);
  assert.match(drawer, /\$\{companyOrigin\}\/research\//);
  assert.match(drawer, /hedge-fund-data\/cx\.js/);
  assert.deepEqual(await readFile(path.join(output, 'cx.js')), await readFile(path.join(source, suite, 'cx.js')));
});

test('tool footer links still reach the market-data legal and privacy notes', async () => {
  for (const tool of modules) {
    const controller = await readFile(path.join(dist, 'market-edition', 'assets', 'hf', tool + '.js'), 'utf8');
    assert.match(controller, /href="https:\/\/nortivo\.no\/legal\//);
    assert.match(controller, /href="https:\/\/nortivo\.no\/privacy\//);
  }
});

test('each agent reads only its own observations, with sampled positions separate from historical crossings', async () => {
  const page = await readFile(path.join(dist, suite, 'index.html'), 'utf8');
  const agents = JSON.parse(page.match(/id="hf-landing">([^<]+)<\/script>/)[1]);
  const data = async tool => JSON.parse((await readFile(path.join(dist, suite, tool, 'data.js'), 'utf8'))
    .trim().replace(/^window\.HFDATA\s*=\s*/, '').replace(/;$/, ''));
  assert.deepEqual(agents.map(a => a.tool).sort(), modules);
  const [positioning, insiders, predictions, power, attention, ships, orbit, jets] = agents;
  assert.deepEqual(agents.slice(0,4).map(a => a.tool),['positioning','insiders','predictions','power']);
  assert.match(page, /id="hf-contract" aria-label="Futures contract"/);
  assert.match(page, /data-plot="net" aria-pressed="true"/);
  assert.match(page, /data-plot="both" aria-pressed="false"/);
  assert.equal((page.match(/class="hf-symbol"/g) || []).length, modules.length);
  const {cot} = await data('positioning');
  const markets = [positioning,...positioning.alternates];
  assert.deepEqual(markets.map(m => m.id), ['wti','gold','nasdaq','bitcoin','sp500','copper','euro','yen']);
  for (const instrument of markets) {
    const weeks = cot.find(m => m.n === instrument.name).w.slice(-52);
    assert.equal(weeks.length,52);
    for (const [column,field] of [[0,'labels'],[1,'long'],[2,'short'],[4,'values'],[5,'open']]) {
      assert.deepEqual(instrument[field],weeks.map(row => row[column]));
    }
  }
  assert.equal(positioning.long.length, positioning.labels.length);
  assert.equal(positioning.short.length, positioning.labels.length);
  assert.equal(positioning.open.length, positioning.labels.length);
  const counts = a => a.density.filter((_,i) => i%2).reduce((a,b) => a+b,0);
  const {AIS,PW} = await data('ships');
  assert.equal(counts(ships), AIS.v.length);
  assert.equal(ships.date, AIS.sampled);
  assert.equal(ships.siteDate, PW.dates.at(-1));
  assert.deepEqual(ships.sites.map(s => s[3]), PW.cp.map(p => p.t.at(-1)));
  assert.equal(counts(orbit), (await data('orbit')).t.points.length);
  assert.equal(counts(jets), (await data('jets')).jets.filter(j=>!j[7]).length);
  assert.equal(jets.values.at(-1), counts(jets));
  for (const agent of [attention,predictions,positioning,insiders,power]) {
    assert.equal(agent.labels.length, agent.values.length);
    assert.ok(agent.values.every(Number.isFinite));
  }
  assert.equal(attention.labels.at(-1), (await data('attention')).last);
  assert.equal(predictions.values[0], Math.max(...(await data('predictions')).ev.map(e=>e.v24)));
  assert.equal(positioning.labels.at(-1), positioning.date);
  assert.equal(insiders.labels.at(-1), insiders.date);
  assert.equal(power.values.at(-1), (await data('power')).hourly.at(-1)[1] / 1000);
});
