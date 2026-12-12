import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { investPage } from '../scripts/public-pages/invest.mjs';
import { securityPage, parentSecurityPage } from '../scripts/public-pages/security.mjs';

const dist = new URL('../dist/', import.meta.url);
const read = file => readFile(new URL(file,dist), 'utf8');

for (const lang of ['en','nb']) {
  test(`Invest ${lang} is a complete public document, independent of account and terminal startup`,async()=>{
    const html=await read(`invest/${lang}/index.html`);
    assert.equal(html,investPage(lang,'home'));
    for(const id of ['main','platform','systems','request','support','iv-preview-title']) assert.ok(html.includes(`id="${id}"`),id);
    assert.doesNotMatch(html,/data-nortivo-intake|nwf-launcher/);
    assert.equal(html.match(/<div data-nortivo-chat>/g)?.length,1);
    assert.ok(html.includes('<div hidden><div data-nortivo-chat></div></div>'));
    assert.match(html,/<a href="[^"]+support\/" id="support" data-nortivo-chat-launch>/);
    for (const url of [`/${lang}/request/`,`/${lang}/request/#track`,`/${lang}/support/`,`/${lang}/support/#questions`]) {
      assert.ok(html.includes(`href="${url}"`),url);
    }
    assert.match(html,/<section id="systems"><h2>/);
    assert.ok(html.includes('/assets/brand/nortivo-approved.png'));
    const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/)?.[1];
    assert.ok(main, 'Main content is present');
    const opening = main.match(/<section\b[^>]*>[\s\S]*?<\/section>/)?.[0];
    assert.ok(opening, 'The Terminal Pro opening section is present');
    assert.match(opening, /<h1\b[^>]*>Terminal Pro<\/h1>/);
    const firstLink = opening.match(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    assert.equal(firstLink?.[1], `/${lang}/terminal/`);
    assert.ok(firstLink[2].includes(lang === 'en' ? 'Open Terminal Pro' : 'Åpne Terminal Pro'));
    assert.ok(opening.includes(`href="/terminal/workspace-preview-${lang}.webp?v=full-1" data-enlarge`));
    assert.ok(opening.includes(`<img src="/terminal/workspace-preview-${lang}.webp?v=full-1" width="2880" height="1593"`),
      'The complete localised terminal capture is visible in the page before the preview opens');
    assert.match(opening, /class="iv-long-arrow"/);
    assert.ok(main.indexOf('id="research-overview"') > main.indexOf(opening) + opening.length, 'Research follows the Terminal Pro opening');
    assert.ok(html.includes(`https://nortivo.no/${lang}/report-2026/`));
    assert.ok(html.includes(`href="/${lang}/terminal/"`) && html.includes(`href="/${lang}/pricing/"`));
    assert.doesNotMatch(html,/src="[^"]*(?:terminal\/app|product-entry|product-client)\.js"/);
    assert.doesNotMatch(main, /class="iv-plan"|data-plan-availability|class="iv-chapter-nav"/);
    for (const path of [`/${lang}/portfolio/?auth=signup`, `/${lang}/systems/bot/`, `/${lang}/systems/engine/`, '/leagues/']) assert.ok(main.includes(`href="${path}"`));
    for (const section of ['companies','markets','calendar']) assert.ok(main.includes(`href="/${lang}/research/#${section}"`));
  });
  test(`${lang} dedicated requests keep the chosen service, a summary below the form and one support composer`,async()=>{
    for(const page of ['bot','engine','request']){
      const route=page==='request'?'request':'systems/'+page;
      const html=await read(`invest/${lang}/${route}/index.html`);
      assert.equal(html,investPage(lang,page));
      if (page!=='request') assert.ok(html.includes(`data-nortivo-intake data-service="${page}"`));
      assert.match(html,/<div class="iv-spec-paper">\s*<div data-nortivo-intake[^>]* id="track"><\/div>[\s\S]*?<section class="iv-brief-section"[^>]*><div data-nortivo-intake-summary><\/div><\/section>\s*<\/div><aside class="iv-spec-side">/);
      assert.match(html,/<section class="iv-spec-chat" id="support"[\s\S]*?<section class="iv-request-next"[\s\S]*?<ol>/);
      assert.equal(html.match(/<div data-nortivo-chat>/g)?.length,1);
      assert.doesNotMatch(html,/nwf-launcher/);
    }
    const html=await read(`invest/${lang}/support/index.html`);
    assert.equal(html.match(/<div data-nortivo-chat>/g)?.length,1);
    assert.doesNotMatch(html,/data-nortivo-intake|nwf-launcher/);
    assert.ok(html.includes('id="support-title"'));
    assert.ok(html.includes('id="questions"'));
    assert.equal(html.match(/<details><summary>/g)?.length,6);
  });
  test(`KORVNT ${lang} keeps the daughter-company site and parent integration page distinct`,async()=>{
    const standalone=await read(`korvnt/${lang}/index.html`),parent=await read(`${lang}/security/index.html`);
    assert.equal(standalone,securityPage(lang));assert.equal(parent,parentSecurityPage(lang));
    assert.ok(standalone.includes(`rel="canonical" href="https://korvnt.no/${lang}/"`));
    assert.ok(parent.includes(`rel="canonical" href="https://nortivo.no/${lang}/security/"`));
    const heading=lang==='en'?'Hedge fund data <span>&amp; cybersecurity</span>':'Hedgefonddata <span>og cybersikkerhet</span>';
    assert.ok(standalone.includes(`id="hero-title">${heading}</h1>`));
    assert.match(standalone, /<canvas class="ks-surface"/);
    assert.match(standalone, /data-source="\/api\/korvnt-regions"/);
    assert.equal(standalone.match(/href="\/hedge-fund-data\/#agent-/g)?.length,8);
    const rail = standalone.match(/<nav class="ks-rail".*?<\/nav>/s)?.[0] ?? '';
    assert.deepEqual(Array.from(rail.matchAll(/href="#(\w+)"/g), match => match[1]),
      ['overview', 'datasets', 'services', 'terminal', 'needs']);
    assert.match(standalone, /<img\b[^>]*class="ks-company-image"[^>]*src="\/assets\/security-core\/korvnt-signal\.webp"/);
    assert.match(standalone, /id="ks-menu"/);
    assert.match(standalone, /id="datasets"[^]*id="services"[^]*id="terminal"[^]*id="needs"/);
    assert.match(standalone, /<figcaption><span class="ks-terminal-stage">Alpha<\/span>/);
    assert.match(standalone, /<a class="go" href="\/hedge-fund-data\/">[^<]+<svg class="arr" viewBox="0 0 64 10"/);
    assert.match(standalone, /d="M0 5h62M57 1l5 4-5 4"/);
    assert.match(standalone,/<a class="go" href="\/operations\/\?demo=1">/);
    assert.match(standalone,/<a class="go" href="\/operations\/">/);
    for(const id of ['enquiry','track','support']){
      assert.ok(standalone.includes(`href="#${id}"`),id);
      assert.ok(standalone.includes(`<details id="${id}"`),id);
    }
    for(const kind of ['cybersecurity','website-security','account-security','website-design','asset-recovery']){
      assert.ok(standalone.includes(`data-service-kind="${kind}"`));
      assert.ok(parent.includes(`https://korvnt.no/${lang}/#service-${kind}`));
    }
    for(const html of [standalone,parent])for(const id of ['framework','controls','privacy','report-form','draft-output','download-draft'])assert.ok(html.includes(`id="${id}"`));
    assert.ok(standalone.includes('data-workflow-business="korvnt"') && standalone.includes('/assets/security-core/enquiry.js'));
    assert.doesNotMatch(parent,/data-workflow-business=|enquiry\.js/);
    assert.ok(standalone.includes('core-symbol.svg') && standalone.includes('class="ks-endorsement"'));
  });
}
test('public Invest mastheads link the company, product and research tools directly',()=>{
  for(const lang of ['en','nb']) for (const page of ['home','bot','engine','support','request','research']) {
    const header = investPage(lang,page).match(/<header[^>]*>([\s\S]*?)<\/header>/)[1];
    for (const href of ['https://nortivo.no/','https://nortivo.no/research-map/','https://nortivo.no/tools-map/',`/${lang}/`]) {
      assert.ok(header.includes(`href="${href}"`));
    }
    assert.match(header, /class="iv-brand" href="https:\/\/nortivo\.no\/"/);
    assert.match(header, /class="iv-invest-home"/);
  }
});
test('default Invest and security documents are complete English fallbacks',async()=>{
  assert.equal(await read('invest/index.html'),await read('invest/en/index.html'));
  assert.equal(await read('korvnt/index.html'),await read('korvnt/en/index.html'));
  assert.equal(await read('security/index.html'),await read('en/security/index.html'));
});
