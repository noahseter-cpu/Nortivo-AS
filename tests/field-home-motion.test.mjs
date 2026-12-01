import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../dist/assets/field-home.js', import.meta.url), 'utf8');
const width = 1200;
const height = 720;

class EventTargetFixture {
  listeners = new Map();

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  dispatch(type, event = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

function element() {
  const attributes = new Map();
  return Object.assign(new EventTargetFixture(), {
    dataset: {},
    hidden: true,
    setAttribute: (name, value) => attributes.set(name, String(value)),
    getAttribute: name => attributes.get(name),
    removeAttribute: name => attributes.delete(name),
  });
}

class CanvasFixture {
  style = {};
  points = [];
  draws = 0;

  getBoundingClientRect() {
    return { top: 0, left: 0, width, height };
  }

  getContext() {
    const gradient = () => ({ addColorStop() {} });
    let drawnParticles = 0;
    return {
      setTransform() {},
      createLinearGradient: gradient,
      createRadialGradient: gradient,
      beginPath() {},
      moveTo() {},
      lineTo() {},
      stroke() {},
      clearRect: () => {
        this.points = [];
        this.draws++;
        drawnParticles = 0;
      },
      fillRect: (x, y, w, h) => {
        if (w <= 6 && h <= 6 && drawnParticles++ % 11 === 0) this.points.push([x, y]);
      },
    };
  }
}

function homepage({ reduced = false, saveData = false } = {}) {
  const story = element();
  const scene = new CanvasFixture();
  const stars = new CanvasFixture();
  const button = element();
  const window = Object.assign(new EventTargetFixture(), {
    scrollY: 0,
    innerWidth: width,
    innerHeight: height,
    devicePixelRatio: 1,
  });
  const chapters = ['horizon', 'network', 'system', 'equity'].map((name, index) => ({
    dataset: { fieldScene: name },
    getBoundingClientRect: () => ({ top: index * height - window.scrollY, height }),
  }));
  const rail = chapters.map(element);
  story.getBoundingClientRect = () => ({ top: -window.scrollY, height: chapters.length * height });
  story.querySelector = selector => ({
    '#field-scene': scene,
    '#field-stars': stars,
    '[data-field-motion]': button,
  })[selector] ?? null;
  story.querySelectorAll = selector => ({
    '[data-field-scene]': chapters,
    '.field-rail a': rail,
  })[selector] ?? [];
  const document = Object.assign(new EventTargetFixture(), {
    hidden: false,
    querySelector(selector) {
      if (selector === '[data-field-story]') return story;
      if (selector === '.field-report-summary .v2-equity-line') {
        return { getAttribute: () => '0,12 1,18 2,4 3,8' };
      }
      return null;
    },
  });
  const reducedMotion = Object.assign(new EventTargetFixture(), { matches: reduced });
  const finePointer = Object.assign(new EventTargetFixture(), { matches: true });
  const navigator = { connection: Object.assign(new EventTargetFixture(), { saveData }) };
  const frames = new Map();
  let time = 0;
  let frameId = 0;
  let intersection;
  class IntersectionObserver {
    constructor(callback) { intersection = callback; }
    observe() {}
  }
  window.IntersectionObserver = IntersectionObserver;
  vm.runInNewContext(source, {
    document, window, navigator, IntersectionObserver, HTMLCanvasElement: CanvasFixture,
    matchMedia: query => query.includes('prefers-reduced-motion') ? reducedMotion : finePointer,
    performance: { now: () => time },
    requestAnimationFrame(callback) {
      const id = ++frameId;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame: id => frames.delete(id),
  }, { filename: 'field-home.js' });

  return {
    scene, stars, story, button, rail, frames,
    tick(milliseconds = 17) {
      time += milliseconds;
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback(time);
    },
    scrollTo(chapter) {
      window.scrollY = chapter * height;
      window.dispatch('scroll');
    },
    setReducedMotion(matches) {
      reducedMotion.matches = matches;
      reducedMotion.dispatch('change', { matches });
    },
    setHidden(hidden) {
      document.hidden = hidden;
      document.dispatch('visibilitychange');
    },
    setInView(isIntersecting) {
      intersection([{ isIntersecting }]);
    },
  };
}

function advance(page, count) {
  for (let frame = 0; frame < count; frame++) page.tick();
}

test('homepage particles keep visibly moving before scrolling or moving the pointer', () => {
  const page = homepage();
  advance(page, 120);
  assert.equal(page.story.dataset.activeScene, 'horizon');
  const points = page.stars.points;
  assert.ok(points.length >= 16, 'A particle field was drawn');
  advance(page, 90);
  assert.ok(page.stars.points.some(([x, y], index) => {
    const previous = points[index];
    const movement = previous && Math.hypot(x - previous[0], y - previous[1]);
    return x > 10 && x < width - 10 && y > 10 && y < height - 10
      && movement >= 1 && movement < 50;
  }), 'Particles travel at least one CSS pixel during idle drift');
});

test('homepage pointer and scroll movement update the artwork and chapter index', () => {
  const page = homepage();
  const baseline = homepage();
  advance(page, 50);
  advance(baseline, 50);
  page.story.dispatch('pointermove', { pointerType: 'mouse', clientX: width * .9, clientY: height * .8 });
  advance(page, 15);
  advance(baseline, 15);
  assert.notDeepEqual(page.scene.points, baseline.scene.points);

  page.scrollTo(1);
  advance(page, 3);
  assert.equal(page.story.dataset.activeScene, 'network');
  assert.equal(page.rail[1].getAttribute('aria-current'), 'location');
  assert.equal(page.rail[0].getAttribute('aria-current'), undefined);
  const initialTransition = page.scene.points;
  advance(page, 40);
  assert.notDeepEqual(page.scene.points, initialTransition);
  page.scrollTo(0);
  advance(page, 3);
  assert.equal(page.story.dataset.activeScene, 'horizon');
});

test('homepage motion pause and reduced motion keep chapters usable without idle redraws', () => {
  const page = homepage();
  advance(page, 10);
  assert.equal(page.button.hidden, false);
  assert.equal(page.button.getAttribute('aria-pressed'), 'true');
  page.button.dispatch('click');
  advance(page, 3);
  assert.equal(page.button.getAttribute('aria-pressed'), 'false');
  assert.equal(page.frames.size, 0);
  page.scrollTo(3);
  advance(page, 3);
  assert.equal(page.story.dataset.activeScene, 'equity');
  assert.equal(page.frames.size, 0);
  page.button.dispatch('click');
  advance(page, 15);
  assert.equal(page.button.getAttribute('aria-pressed'), 'true');
  assert.ok(page.frames.size > 0);
  page.setReducedMotion(true);
  page.scrollTo(1);
  advance(page, 3);
  assert.equal(page.story.dataset.activeScene, 'network');
  assert.equal(page.button.getAttribute('aria-pressed'), 'false');
  assert.equal(page.frames.size, 0);

  for (const settings of [{ reduced: true }, { saveData: true }]) {
    const still = homepage(settings);
    advance(still, 10);
    assert.ok(still.scene.points.length);
    assert.equal(still.frames.size, 0);
  }
});

test('a reduced-motion user can explicitly play and stop the decorative background', () => {
  const page = homepage({ reduced: true });
  advance(page, 10);
  assert.equal(page.button.hidden, false);
  assert.equal(page.button.getAttribute('aria-pressed'), 'false');
  const staticScene = page.scene.points;
  page.button.dispatch('click');
  advance(page, 80);
  assert.equal(page.button.getAttribute('aria-pressed'), 'true');
  assert.notDeepEqual(page.scene.points, staticScene);
  page.button.dispatch('click');
  advance(page, 4);
  assert.equal(page.button.getAttribute('aria-pressed'), 'false');
  assert.equal(page.frames.size, 0);
});

test('homepage ambient motion suspends when offscreen or in a hidden tab', () => {
  const page = homepage();
  advance(page, 10);
  page.setInView(false);
  page.scrollTo(1);
  const offscreenDraws = page.scene.draws;
  advance(page, 10);
  assert.equal(page.frames.size, 0);
  assert.equal(page.scene.draws, offscreenDraws);
  page.setInView(true);
  advance(page, 10);
  assert.equal(page.story.dataset.activeScene, 'network');
  assert.ok(page.scene.draws > offscreenDraws);
  page.setHidden(true);
  const hiddenDraws = page.scene.draws;
  advance(page, 10);
  assert.equal(page.frames.size, 0);
  assert.equal(page.scene.draws, hiddenDraws);
  page.setHidden(false);
  advance(page, 10);
  assert.ok(page.scene.draws > hiddenDraws);
});
