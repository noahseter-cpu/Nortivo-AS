import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import {bindWorkspacePreview} from '../dist/assets/invest/workspace-preview.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFileSync(path.join(root, 'dist', 'assets', file), 'utf8');
const siteCode = read('site.js');
const investCode = read('invest/public.js').replace(/^import [^;]+;/, '');

class FixtureElement {
  constructor({ dataset = {}, attrs = {}, closest = null } = {}) {
    this.dataset = { ...dataset };
    this.attrs = { ...attrs };
    this.closestResult = closest;
    this.hidden = false;
    this.listeners = new Map();
  }
  addEventListener(type, listener) {
    this.listeners.set(type, [...(this.listeners.get(type) || []), listener]);
  }
  getAttribute(name) { return this.attrs[name] ?? null; }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  removeAttribute(name) { delete this.attrs[name]; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  closest(selector) { return selector === '.site-header' ? this.closestResult : null; }
  contains() { return false; }
  focus() { this.focused = true; }
}

function mediaFixture({ fail = false } = {}) {
  let calls = 0;
  return {
    matchMedia() {
      calls += 1;
      if (fail) throw new Error('Synthetic controller abort');
      return { matches: false, addEventListener() {} };
    },
    calls: () => calls,
  };
}

function aboutContext({ fail = false } = {}) {
  const header = new FixtureElement();
  const menu = new FixtureElement({ attrs: { 'aria-expanded': 'false' }, closest: header });
  const navigation = new FixtureElement();
  navigation.hidden = true;
  const body = new FixtureElement({ dataset: { page: 'about' } });
  const documentElement = new FixtureElement({ dataset: {} });
  const media = mediaFixture({ fail });
  const document = {
    body,
    documentElement,
    activeElement: null,
    title: '',
    cookie: '',
    querySelector(selector) {
      if (selector === '.menu-toggle') return menu;
      if (selector === '.mobile-nav') return navigation;
      if (selector === '.company-symbol') return new FixtureElement();
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener() {},
    dispatchEvent() {},
  };
  const location = new URL('https://nortivo.no/en/about/');
  location.replace = () => {};
  const context = {
    document,
    location,
    URL,
    console,
    history: { replaceState() {} },
    localStorage: { getItem: () => '', setItem() {} },
    CustomEvent: class { constructor(type, options = {}) { this.type = type; this.detail = options.detail; } },
    matchMedia: media.matchMedia,
    addEventListener() {},
  };
  context.window = context;
  return { context, body, menu, navigation, media };
}

function investContext({ fail = false } = {}) {
  const menu = new FixtureElement({ attrs: { 'aria-expanded': 'false' } });
  const navigation = new FixtureElement();
  navigation.hidden = true;
  const body = new FixtureElement();
  const media = mediaFixture({ fail });
  const document = {
    body,
    documentElement: { lang: 'en' },
    querySelector(selector) {
      if (selector === '.iv-menu-button') return menu;
      if (selector === '.iv-mobile-nav') return navigation;
      if (selector === 'body.iv-home') return body;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener() {},
  };
  const context = {
    bindWorkspacePreview,
    document,
    console,
    matchMedia: media.matchMedia,
    setTimeout,
    clearTimeout,
    AbortController,
  };
  context.window = context;
  return { context, body, menu, navigation, media };
}

test('About keeps its static navigation when the shared controller aborts after exporting its API', () => {
  const fixture = aboutContext({ fail: true });
  assert.throws(() => vm.runInNewContext(siteCode, fixture.context, { filename: 'site.js' }), /Synthetic controller abort/);
  assert.ok(fixture.context.Nortivo, 'The general site API was exported before the synthetic failure');
  assert.equal(fixture.body.dataset.aboutReady, undefined, 'Readiness must remain absent so CSS keeps the fallback visible');
});

test('About publishes readiness only after its shared menu controller initializes', () => {
  const fixture = aboutContext();
  vm.runInNewContext(siteCode, fixture.context, { filename: 'site.js' });
  assert.equal(fixture.body.dataset.aboutReady, 'true');
  assert.ok(fixture.menu.listeners.has('click'));
  assert.ok(fixture.media.calls() >= 2, 'Both responsive and reduced-motion controller media queries initialized');
});

test('Invest keeps its fallback when initialization aborts after menu nodes are found', () => {
  const fixture = investContext({ fail: true });
  assert.throws(() => vm.runInNewContext(investCode, fixture.context, { filename: 'invest/public.js' }), /Synthetic controller abort/);
  assert.ok(fixture.menu.listeners.has('click'), 'The abort occurs after initial menu binding begins');
  assert.equal(fixture.body.dataset.homeReady, undefined, 'Readiness must remain absent so CSS keeps the fallback visible');
});

test('Invest publishes readiness after menu and supported preview initialization', () => {
  const fixture = investContext();
  vm.runInNewContext(investCode, fixture.context, { filename: 'invest/public.js' });
  assert.equal(fixture.body.dataset.homeReady, 'true');
  assert.ok(fixture.menu.listeners.has('click'));
  assert.ok(fixture.navigation.listeners.has('click'));
});

test('presentation refinements do not infer controller readiness', () => {
  assert.doesNotMatch(read('about-refinement.js'), /aboutReady/);
  assert.doesNotMatch(read('invest/home-refinement.js'), /homeReady|script\[src=.*invest\/public\.js/);
});
