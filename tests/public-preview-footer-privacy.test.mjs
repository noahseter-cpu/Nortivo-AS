import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {investPage} from '../scripts/public-pages/invest.mjs';
import {securityPage} from '../scripts/public-pages/security.mjs';
import {getPlanCatalog} from '../netlify/product/plans.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
class Node {
  constructor() {this.listeners = new Map(); this.dataset = {}; this.style = {}; this.attrs = {}; this.scrollTop = 0; this.scrollLeft = 0;}
  addEventListener(type, callback) {this.listeners.set(type, [...(this.listeners.get(type) || []), callback]);}
  emit(type, options = {}) {
    const event = {target: this, currentTarget: this, preventDefault() {this.prevented = true;}, ...options};
    for (const callback of this.listeners.get(type) || []) callback(event);
    return event;
  }
  setAttribute(name, value) {this.attrs[name] = String(value);}
  focus(options) {this.focusOptions = options; this.focused = true;}
  scrollBy({left, top}) {this.scrollLeft += left; this.scrollTop += top;}
  scrollTo({left, top}) {this.scrollLeft = left; this.scrollTop = top;}
}
function previewFixture(surface) {
  const dialog = new Node(), region = new Node(), zoom = new Node(), close = new Node();
  const triggers = [new Node(), new Node()], menu = new Node(), mobile = new Node();
  const root = new Node(), body = new Node();
  root.style.overflow = 'clip';
  Object.assign(body.style, {position: 'relative', top: '2px', left: '3px', width: '97%'});
  Object.assign(region, {clientHeight: 300, scrollWidth: 1920, scrollHeight: 1061});
  dialog.showModal = () => {dialog.open = true;};
  dialog.close = () => {dialog.open = false; dialog.emit('close');};
  dialog.getBoundingClientRect = () => ({left: 20, top: 20, right: 370, bottom: 700});
  const invest = surface === 'Invest';
  dialog.querySelector = selector => ({
    [invest ? '.iv-dialog-image' : '.nt-platform-dialog-media']: region,
    '[data-preview-zoom]': zoom,
    [invest ? '.iv-dialog-close' : '[data-platform-close]']: close,
  })[selector] || null;
  const document = {
    body, documentElement: root, addEventListener() {},
    querySelector: selector => ({
      [invest ? '.iv-preview-dialog' : '#platform-preview']: dialog,
      '.iv-menu-button': menu, '.iv-mobile-nav': mobile,
    })[selector] || null,
    querySelectorAll: selector => selector === (invest ? '[data-enlarge]' : '[data-platform-preview]') ? triggers : [],
  };
  const context = {document, matchMedia: () => ({addEventListener() {}}), scrollX: 7, scrollY: 1480};
  context.window = context;
  context.scrollTo = options => {context.restoredScroll = options;};
  let code = read(invest ? 'dist/assets/invest/public.js' : 'dist/assets/investment-v2.js');
  if (!invest) code = code.slice(code.lastIndexOf('(() => {'));
  vm.runInNewContext(code, context);
  return {dialog, region, zoom, close, triggers, root, body, context};
}

for (const surface of ['Invest', 'Homepage']) {
  test(`${surface} preview starts fitted, contains keyboard inspection and restores the original page state`, () => {
    const f = previewFixture(surface);
    const originalBody = {...f.body.style};
    f.triggers[1].emit('click', {ctrlKey: true});
    assert.equal(f.dialog.open, undefined, 'Modified links keep their ordinary image navigation');
    f.region.scrollLeft = 900;
    f.region.scrollTop = 700;
    const opening = f.triggers[1].emit('click');
    assert.equal(opening.prevented, true);
    assert.equal(f.dialog.open, true);
    assert.equal(f.dialog.dataset.zoomed, 'false');
    assert.equal(f.zoom.attrs['aria-pressed'], 'false');
    assert.equal(f.region.scrollLeft, 0);
    assert.equal(f.region.scrollTop, 0);
    assert.equal(f.body.style.position, 'fixed');
    assert.equal(f.body.style.top, '-1480px');
    assert.equal(f.root.style.overflow, 'hidden');
    f.zoom.emit('click');
    assert.equal(f.dialog.dataset.zoomed, 'true');
    assert.equal(f.zoom.attrs['aria-pressed'], 'true');
    assert.equal(f.region.focused, true, 'Keyboard inspection begins in its designated region');
    const right = f.region.emit('keydown', {key: 'ArrowRight'});
    assert.equal(right.prevented, true);
    assert.equal(f.region.scrollLeft, 80);
    f.region.emit('keydown', {key: 'PageDown'});
    assert.equal(f.region.scrollTop, 240);
    f.region.emit('keydown', {key: 'End'});
    assert.equal(f.region.scrollLeft, 1920);
    f.region.emit('keydown', {key: 'Home'});
    assert.equal(f.region.scrollTop, 0);
    assert.equal(f.region.emit('keydown', {key: 'Tab'}).prevented, undefined, 'Native modal focus navigation is preserved');
    f.dialog.close(); // Native Escape and the Close control both dispatch this lifecycle event.
    assert.deepEqual(f.body.style, originalBody);
    assert.equal(f.root.style.overflow, 'clip');
    assert.equal(f.context.restoredScroll.left, 7);
    assert.equal(f.context.restoredScroll.top, 1480);
    assert.equal(f.triggers[1].focused, true);
    assert.equal(f.triggers[1].focusOptions.preventScroll, true);
    f.triggers[0].emit('click');
    assert.equal(f.dialog.dataset.zoomed, 'false', 'A new inspection never inherits the previous zoom');
    f.close.emit('click');
    assert.equal(f.dialog.open, false);
    assert.equal(f.triggers[0].focused, true);
  });
  test(`${surface} preview backdrop closes only outside the dialog bounds`, () => {
    const f = previewFixture(surface);
    f.triggers[0].emit('click');
    f.dialog.emit('click', {clientX: 80, clientY: 80});
    assert.equal(f.dialog.open, true);
    f.dialog.emit('click', {clientX: 5, clientY: 5});
    assert.equal(f.dialog.open, false);
  });
}

for (const lang of ['en', 'nb']) {
  test(`Invest ${lang} exposes the current terminal screenshot and optional full size control`, () => {
    const html = investPage(lang, 'home', getPlanCatalog());
    const figure = html.match(/<figure class="iv-preview"[\s\S]*?<\/figure>/)?.[0];
    assert.ok(figure, 'The showcase is present');
    assert.match(figure, /href="\/terminal\/workspace-preview\.jpg"[^>]*data-enlarge/);
    const image = figure.match(/<img\b[^>]*src="\/terminal\/workspace-preview\.jpg"[^>]*>/)?.[0];
    assert.ok(image, 'The showcase uses the current workspace capture');
    assert.match(image, /width="1440"/);
    assert.match(image, /height="675"/);
    assert.doesNotMatch(image, /loading="lazy"/);
    const dialog = html.match(/<dialog class="iv-preview-dialog"[\s\S]*?<\/dialog>/)[0];
    assert.match(dialog, /data-zoomed="false"/);
    assert.match(dialog, /data-preview-zoom aria-pressed="false" aria-controls="iv-preview-image"/);
    assert.match(dialog, /id="iv-preview-image" tabindex="0" role="region"/);
    assert.match(dialog, /src="\/terminal\/workspace-preview\.jpg"/);
    assert.match(dialog, /width="1440" height="675"/);
    assert.ok(dialog.includes(lang === 'en' ? 'fictional market data.' : 'fiktive markedsdata.'));
  });
  test(`KORVNT ${lang} separates collection information from technical qualifications`, () => {
    const html = securityPage(lang);
    assert.equal(html.split('id="enquiry-privacy"').length - 1, 1);
    assert.equal(html.split('href="#enquiry-privacy"').length - 1, 3, 'The intake, conversation and footer share one scoped destination');
    assert.match(html, /<details id="enquiry-privacy"><summary>/);
    assert.ok(html.includes(lang === 'en' ? 'There is no automatic deletion schedule' : 'Dagens løsning har ingen automatisk sletteplan'));
    assert.ok(html.includes(lang === 'en' ? 'It does not delete submitted records.' : 'Innsendte opplysninger slettes ikke.'));
    assert.ok(html.includes(lang === 'en' ? 'Technical controls and responsibilities' : 'Tekniske kontroller og ansvar'));
    assert.match(html, /<section class="ks-data-service" id="datasets"/);
    assert.match(html.match(/<footer[\s\S]*?<\/footer>/)[0],/href="\/hedge-fund-data\/"/);
    assert.ok(read('services/security-core/preview/preview.js').includes("'enquiry-privacy'"), 'Language navigation keeps the active privacy topic');
  });
}

test('compact Home/About endings preserve customer and utility destinations with one authentic brand and KORVNT reference', () => {
  for (const page of ['dist/index.html', 'dist/about/index.html']) {
    const html = read(page), footer = html.match(/<footer[\s\S]*?<\/footer>/)[0];
    for (const href of ['/products/', '/report-2026/', '/contact/', '/support/', '/reviews/', '/privacy/', '/studio/', '/admin/', '/security/']) assert.ok(footer.includes(`href="${href}"`), href);
    assert.equal(footer.split('nortivo-approved.png').length - 1, 1);
    assert.equal(footer.split('KORVNT').length - 1, 1);
    assert.doesNotMatch(footer, /nt-footer-wordmark/);
    assert.match(footer, /public-compact-footer/);
    assert.match(html, /href="\/assets\/public-compact-footer.css"/);
  }
});
