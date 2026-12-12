import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parentSecurityPage,securityPage} from '../scripts/public-pages/security.mjs';

for (const locale of ['en','nb']) {
  test(`parent Security ${locale} preserves service and local-draft journeys without importing apps`,()=>{
    const html=parentSecurityPage(locale);
    for(const id of ['main','services','framework','controls','privacy','report','report-form','draft-output','download-draft']) assert.equal(html.split(`id="${id}"`).length-1,1,id);
    for(const service of ['cybersecurity','website-security','account-security','website-design','asset-recovery']) assert.ok(html.includes(`https://korvnt.no/${locale}/#service-${service}`));
    assert.equal(html.match(/class="sp-service-number"/g)?.length,5);
    assert.match(html,/<fieldset id="report-fields" disabled>/);
    assert.match(html,/srcset="\/assets\/security-core\/aperture-960\.jpg 960w, \/assets\/security-core\/aperture-1586\.jpg 1586w"/);
    assert.match(html,/<body class="ks-site sp-site" data-surface="parent">/);
    assert.match(html,/src="\/assets\/security-core\/preview\.js"/);
    assert.doesNotMatch(html,/data-workflow-business=|data-nortivo-intake|enquiry\.js|product-client\.js|terminal\/app|operations\/app/);
    const local=locale==='en';
    assert.ok(html.includes(local?'In development':'Under utvikling'));
    assert.ok(html.includes(local?'Partial coverage':'Delvis dekning'));
    assert.ok(html.includes(local?'Production verification still required.':'Må fortsatt verifiseres i produksjon.'));
    assert.ok(html.includes(local?'Recovery cannot be guaranteed.':'Tilbakeføring kan ikke garanteres.'));
    for(const preview of [false,true]) {
      const standalone=securityPage(locale,preview);
      assert.doesNotMatch(standalone,/security-parent\.(?:css|js)|sp-site|sp-header/);
      assert.ok(standalone.includes(local?'id="hero-title">Hedge fund data <span>&amp; cybersecurity</span></h1>':'id="hero-title">Hedgefonddata <span>og cybersikkerhet</span></h1>'));
    }
  });
}
test('parent marketing motion and navigation are scoped, reduced-motion aware and independent of storage or requests',async()=>{
  const script=await readFile(new URL('../dist/assets/security-parent.js',import.meta.url),'utf8');
  const css=await readFile(new URL('../dist/assets/security-parent.css',import.meta.url),'utf8');
  assert.match(script,/body\.sp-site\[data-surface="parent"\]/);
  assert.match(script,/prefers-reduced-motion: reduce/);
  assert.match(script,/event\.detail === 0/);
  assert.match(script,/previous\?\.animation\.cancel/);
  assert.doesNotMatch(script,/fetch\(|localStorage|sessionStorage|WebSocket/);
  assert.match(css,/body\.ks-site\.sp-site\[data-surface="parent"\]/);
  assert.match(css,/prefers-reduced-motion:no-preference/);
  assert.doesNotMatch(css,/transition:\s*all\b|animation[^;{}]*infinite/);
});
