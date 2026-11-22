import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFileSync(path.join(root, 'dist', 'assets', file), 'utf8');

class EventTargetFixture {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, listener) {
    this.listeners.set(type, [...(this.listeners.get(type) || []), listener]);
  }
  dispatch(type, details = {}) {
    const event = { type, target: this, currentTarget: this, ...details };
    for (const listener of this.listeners.get(type) || []) listener(event);
    return event;
  }
}

function media(matches) {
  return { matches, addEventListener() {} };
}

test('About disclosure uses its immediate reduced-motion path without animation', () => {
  const page = new EventTargetFixture();
  page.dataset = {};
  page.querySelectorAll = () => [];
  const summary = new EventTargetFixture();
  summary.getBoundingClientRect = () => ({ height: 40 });
  const content = { getBoundingClientRect: () => ({ height: 120 }) };
  let animations = 0;
  const details = {
    open: false,
    dataset: {},
    querySelector(selector) { return selector === 'summary' ? summary : selector === '.about-disclosure-content' ? content : null; },
    getBoundingClientRect: () => ({ height: 40 }),
    animate() { animations += 1; return { cancel() {} }; },
  };
  page.querySelector = selector => selector === '.interior-bio' ? details : null;
  const window = new EventTargetFixture();
  window.Nortivo = { register() {} };
  const context = {
    document: { querySelector: selector => selector === 'body.nt-site[data-page="about"]' ? page : null },
    window,
    matchMedia: () => media(true),
    getComputedStyle: () => ({ getPropertyValue: () => '', borderTopWidth: '1px', borderBottomWidth: '1px' }),
    console,
  };
  vm.runInNewContext(read('about-refinement.js'), context, { filename: 'about-refinement.js' });
  let prevented = false;
  summary.dispatch('click', { detail: 1, preventDefault() { prevented = true; } });
  assert.equal(prevented, true, 'The enhanced disclosure owns the pointer click');
  assert.equal(details.open, true, 'Reduced motion settles directly in the requested state');
  assert.equal(animations, 0);
  assert.equal(details.dataset.animating, undefined);
});

test('Security disclosure leaves reduced-motion pointer activation to native details without animation', () => {
  const body = new EventTargetFixture();
  body.matches = selector => selector === 'body.sp-site[data-surface="parent"]';
  body.classList = { add() {}, toggle() {} };
  const menu = new EventTargetFixture();
  menu.attrs = { 'aria-expanded': 'false' };
  menu.setAttribute = (name, value) => { menu.attrs[name] = String(value); };
  menu.getAttribute = name => menu.attrs[name] ?? null;
  menu.focus = () => {};
  const navigation = new EventTargetFixture();
  navigation.querySelector = () => null;
  navigation.contains = () => false;
  const header = { querySelectorAll: () => [] };
  const main = {};
  const footer = {};
  const summary = new EventTargetFixture();
  let animations = 0;
  const details = {
    open: false,
    classList: { add() {}, remove() {} },
    querySelector: selector => selector === ':scope > summary' ? summary : null,
    animate() { animations += 1; return { cancel() {} }; },
  };
  const document = new EventTargetFixture();
  document.body = body;
  document.documentElement = { lang: 'en' };
  document.activeElement = null;
  document.getElementById = id => id === 'parent-navigation' ? navigation : null;
  document.querySelector = selector => ({
    '.sp-menu': menu,
    '.sp-header': header,
    main,
    '.sp-footer': footer,
    '.sp-desktop-nav a': null,
  })[selector] ?? null;
  document.querySelectorAll = selector => selector === '.sp-disclosure' ? [details] : [];
  const context = {
    document,
    location: { hash: '' },
    matchMedia: query => media(query.includes('prefers-reduced-motion')),
    addEventListener() {},
    console,
  };
  vm.runInNewContext(read('security-parent.js'), context, { filename: 'security-parent.js' });
  let prevented = false;
  const event = summary.dispatch('click', {
    button: 0,
    detail: 1,
    preventDefault() { prevented = true; },
  });
  // Model the native <details> default action that follows an unprevented click.
  if (!prevented) details.open = !details.open;
  assert.equal(event.button, 0);
  assert.equal(prevented, false, 'Reduced motion preserves the native immediate details action');
  assert.equal(details.open, true);
  assert.equal(animations, 0);
});

test('Invest preview does not animate for a pointer user who requests reduced motion', () => {
  const document = new EventTargetFixture();
  const home = new EventTargetFixture();
  home.dataset = {};
  const menu = new EventTargetFixture();
  const navigation = { contains: () => false };
  let animations = 0;
  const dialog = new EventTargetFixture();
  dialog.animate = () => { animations += 1; return { cancel() {} }; };
  home.querySelector = selector => ({
    '.iv-menu-button': menu,
    '.iv-mobile-nav': navigation,
    '.iv-preview-dialog': dialog,
    '.iv-brand': null,
  })[selector] ?? null;
  home.querySelectorAll = () => [];
  document.querySelector = selector => selector === 'body.iv-home' ? home : null;
  const context = {
    document,
    location: { hash: '', origin: 'https://invest.nortivo.no' },
    URL,
    matchMedia: query => media(query.includes('prefers-reduced-motion')),
    addEventListener() {},
    console,
  };
  vm.runInNewContext(read('invest/home-refinement.js'), context, { filename: 'invest/home-refinement.js' });
  document.dispatch('pointerdown');
  assert.equal(home.dataset.homeInput, 'pointer', 'The fixture exercises the pointer branch, not the keyboard shortcut');
  dialog.dispatch('toggle', { newState: 'open' });
  assert.equal(animations, 0);
});

// These VM tests verify branch ownership and state transitions only. Real OS
// preference propagation, native layout and compositor behavior remain browser QA.
