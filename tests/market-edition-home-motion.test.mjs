import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createHomeFrameLoop } from '../scripts/market-edition-home-motion.mjs';

function frameHarness({ animate = false, hidden = false } = {}) {
  const document = { hidden };
  const draws = [], pending = new Map();
  let id = 0;
  const factory = vm.runInNewContext(`(${createHomeFrameLoop})`, {
    document,
    requestAnimationFrame(callback) { pending.set(++id, callback); return id; },
    cancelAnimationFrame(frame) { pending.delete(frame); },
  });
  const loop = factory(time => draws.push(time), () => animate);
  return {
    loop, draws, pending, document,
    setMotion(value) { animate = value; loop.invalidate(); },
    paint(time) {
      for (const [frame, callback] of [...pending]) {
        pending.delete(frame);
        callback(time);
      }
    },
  };
}

test('reduced-motion homepage coalesces scroll invalidation and never repaints while idle', () => {
  const { loop, draws, pending, paint } = frameHarness();
  loop.invalidate();
  assert.equal(pending.size, 0, 'wait for the renderer to be ready');
  loop.start();
  paint(16);
  assert.deepEqual(draws, [16]);
  assert.equal(pending.size, 0);
  for (let index = 0; index < 60; index++) loop.invalidate();
  assert.equal(pending.size, 1);
  paint(32);
  assert.deepEqual(draws, [16, 32]);
  assert.equal(pending.size, 0);
});

test('normal motion suspends while hidden and resumes with one scheduled frame', () => {
  const { loop, draws, document, pending, paint, setMotion } = frameHarness({ animate: true, hidden: true });
  loop.start();
  assert.equal(pending.size, 0);
  document.hidden = false;
  loop.visibilityChanged();
  paint(16);
  assert.equal(pending.size, 1);
  document.hidden = true;
  loop.visibilityChanged();
  assert.equal(pending.size, 0);
  loop.invalidate();
  paint(1000);
  assert.deepEqual(draws, [16]);
  document.hidden = false;
  loop.visibilityChanged();
  setMotion(false);
  paint(1016);
  assert.deepEqual(draws, [16, 1016]);
  assert.equal(pending.size, 0);
});

test('published homepage ships the managed frame loop and only paints a visible figure layer', () => {
  const home = readFileSync(new URL('../dist/market-edition/index.html', import.meta.url), 'utf8');
  const renderer = readFileSync(new URL('../dist/market-edition/assets/home.js', import.meta.url), 'utf8');
  assert.match(home, /home\.js\?v=nortivo-motion-2/);
  assert.ok(renderer.includes(createHomeFrameLoop.toString()));
  assert.doesNotMatch(renderer, /requestAnimationFrame\(re\)/);
  assert.match(renderer, /nortivoHomeFrames\.start\(\)/);
  assert.match(renderer, /weight>=\.01[\s\S]*nortivoFigureVisible=false;[\s\S]*nortivoFigureVisible=true;/);
  assert.match(renderer, /scale\("\+n\*c\/f\+"\)"/);
});
