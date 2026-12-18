// Start the local master preview and the offline Pro fixture before running this file.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.WORKFLOW_PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.WORKFLOW_PLAYWRIGHT_MODULE).href : 'playwright');
const [webPort, proPort] = process.argv.slice(2).map(Number);
for (const port of [webPort, proPort]) if (port !== undefined) {
  assert(Number.isInteger(port) && port > 1023 && port <= 65535);
}
const site = 'http://nortivo.localhost:' + (webPort ?? 4498);
const pro = 'http://127.0.0.1:' + (proPort ?? 4871);
const browser = await chromium.launch({
  executablePath: process.env.WORKFLOW_BROWSER_EXE || undefined,
  args: ['--disable-background-networking','--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
});
const sizes = [[320,568], [375,667], [390,844], [430,932], [667,375], [844,390]];
try {
  for (const [width,height] of sizes) {
    const ctx = await browser.newContext({
      viewport: {width,height}, isMobile: true, hasTouch: true, serviceWorkers: 'block',
      reducedMotion: width === 390 ? 'no-preference' : 'reduce'
    });
    const errors = [], outside = [];
    await ctx.route('**/*', route => {
      const url = new URL(route.request().url());
      if ([site, pro].includes(url.origin)) return route.continue();
      outside.push(url.hostname);
      return route.abort();
    });
    await ctx.routeWebSocket('**/*', socket => {
      if (socket.url().startsWith(pro.replace('http:', 'ws:') + '/')) socket.connectToServer();
      else socket.close();
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6500);
    page.on('pageerror', e => errors.push(e.message.slice(0,120)));
    const el = selector => page.locator(selector).first();
    const rect = async selector => {
      const box = await el(selector).boundingBox();
      assert(box && box.width > 0 && box.height > 0, selector + ' is missing');
      return box;
    };
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('nortivo-edition-consent')));
    try {
      await page.goto(site + '/');
      await el('.home-tape__list li').waitFor();
      const chip = await rect('.nt-cookie-button'), tape = await rect('.home-tape');
      assert(chip.x <= 46 && chip.width >= 44 && chip.height >= 44 && chip.y+chip.height <= tape.y);
      assert.equal(await stored(),null);
      assert.equal(await page.locator('dialog[open],.ck').count(),0);
      assert.equal(await page.evaluate(() => window.AndraConsent.has('tv')),false);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth-innerWidth),0);
      const action = await rect('.home-hero-actions a');
      assert(action.y+action.height < chip.y);
      await el('#menu-btn').tap();
      await el('#sheet.open').waitFor();
      assert(await el('main').evaluate(node => node.inert));
      await el('#menu-btn').tap();
      await el('.nt-cookie-button').tap();
      const panel = await rect('.nt-cookie-panel[open]');
      assert(panel.x >= 0 && panel.y >= 0 && panel.x+panel.width <= width && panel.y+panel.height <= tape.y+1);
      await el('.nt-cookie-close').tap();
      assert.equal(await stored(),null);
      await el('.nt-cookie-button').tap();
      await el('[data-ck=no]').tap();
      await page.reload();
      await el('.home-tape__list li').waitFor();
      assert.equal((await stored()).tv,0);
      assert.equal(await page.locator('.nt-cookie-button').count(),0);
      assert(!outside.some(host => host.includes('tradingview')));
      if (width === 390) {
        await el('.home-next').tap();
        await page.waitForFunction(() => Math.abs(document.querySelector('#tools-map').getBoundingClientRect().top)<2);
        await page.evaluate(() => scrollTo({top:1.82*innerHeight,behavior:'instant'}));
        await page.waitForFunction(() => Math.abs(document.querySelector('#markets').getBoundingClientRect().top)<2);
      }
      await page.evaluate(() => scrollTo({top: document.body.scrollHeight,behavior:'instant'}));
      await el('[data-ck-open]').tap();
      await el('[data-ck=yes]').tap();
      assert.equal((await stored()).tv,1);
      await page.reload();
      await page.waitForFunction(() => window.AndraConsent?.has('tv'));
      await page.evaluate(() => scrollTo({top:document.body.scrollHeight,behavior:'instant'}));
      await el('[data-ck-open]').tap();
      await Promise.all([page.waitForEvent('load'),el('[data-ck=no]').tap()]);
      assert.equal((await stored()).tv,0);
      assert.equal(await page.evaluate(() => window.AndraConsent.has('tv')),false);
      assert.deepEqual(errors,[]);
      console.log('PASS home',width,height);

      const lang = [375,430,667].includes(width) ? 'nb' : 'en';
      await page.goto(pro + '/' + lang + '/terminal/');
      await el('.chart-surface canvas').waitFor();
      await el('[data-resolution="15m"]').tap();
      await el('[data-resolution="15m"][aria-pressed="true"]').waitFor();
      await el('.chart-surface canvas').waitFor();
      for (const mode of ['in','out','reset']) {
        const selector = '[data-chart-action="'+mode+'"]';
        const box = await rect(selector), plot = await rect('.chart-surface canvas');
        assert(box.width >= 44 && box.height >= 44 && box.y >= plot.y+plot.height-1,'Zoom overlaps chart');
        await el(selector).tap();
      }
      await el('[data-product="terminal-expand-chart"]').tap();
      await el('.chart-expanded [aria-pressed="true"][data-product="terminal-expand-chart"]').waitFor();
      const expanded = await rect('.chart-expanded');
      const header = await rect('.chart-expanded .chart-header');
      const meta = await rect('.chart-expanded .chart-meta');
      assert(expanded.x >= 0 && expanded.x + expanded.width <= width && expanded.y >= 0 &&
        expanded.y + expanded.height <= height, 'Expanded chart exceeds the viewport');
      assert(header.y + header.height <= meta.y + 1, 'Chart header overlaps the indicators');
      const label = await rect('.chart-expanded .chart-indicators .muted');
      const source = await rect('.chart-expanded > .chart-provenance');
      assert(label.y + label.height <= source.y + 1, 'Quote source overlaps indicators');
      await el('.chart-expanded [data-product="terminal-expand-chart"]').tap();
      await el('.chart-expanded').waitFor({state:'detached'});
      await el('.chart-panel [data-product="intraday-check"]').tap();
      await el('.et-form select[name=analysis]').waitFor();
      assert(await el('.et-form select[name=analysis]').evaluate(e => parseFloat(getComputedStyle(e).fontSize)>=16));
      await el('.p-dialog-close').tap();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth-innerWidth),0);
      assert.deepEqual(errors,[]);
      console.log('PASS terminal',width,height,lang);
    } catch (error) {
      process.exitCode = 1;
      console.error('FAIL',width,height,error.stack.slice(0,440));
    } finally { await ctx.close(); }
  }
} finally { await browser.close(); }
