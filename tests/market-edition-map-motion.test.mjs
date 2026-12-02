import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { createCanvasSceneFrames } from '../scripts/market-edition-map-motion.mjs';

function canvasLoopFixture() {
  const listeners = new Map();
  const frames = new Map();
  const timers = new Map();
  const draws = [];
  const listen = (type, listener) => listeners.set(type, listener);
  const document = { hidden: false, addEventListener: listen };
  let time = 0;
  let lastId = 0;
  let animate = true;
  const factory = vm.runInNewContext('(' + createCanvasSceneFrames + ')', {
    document,
    window: { addEventListener: listen },
    performance: { now: () => time },
    requestAnimationFrame(callback) {
      frames.set(++lastId, callback);
      return lastId;
    },
    cancelAnimationFrame: id => frames.delete(id),
    setTimeout(callback, delay) {
      timers.set(++lastId, { callback, due: time + delay });
      return lastId;
    },
    clearTimeout: id => timers.delete(id),
  });
  const loop = factory((timestamp, elapsed) => draws.push([timestamp, elapsed]), () => animate);
  return {
    draws, frames, timers, loop,
    tick(timestamp) {
      time = timestamp;
      for (const [id, { callback, due }] of timers) {
        if (due <= time) {
          timers.delete(id);
          callback();
        }
      }
      for (const [id, callback] of [...frames]) {
        frames.delete(id);
        callback(time);
      }
    },
    scroll() { listeners.get('scroll')(); },
    setHidden(hidden) {
      document.hidden = hidden;
      listeners.get('visibilitychange')();
    },
    pauseMotion() { animate = false; },
  };
}

test('visible canvas maps keep updating every 90ms during continuous scrolling without accumulating work', () => {
  const scene = canvasLoopFixture();
  scene.loop.invalidate();
  scene.loop.invalidate();
  scene.tick(16);
  assert.deepEqual(scene.draws, [[16, 0]]);

  scene.scroll();
  for (let time = 26; time <= 466; time += 10) {
    scene.tick(time);
    scene.scroll();
    assert.ok(scene.frames.size + scene.timers.size <= 1);
  }
  assert.deepEqual(scene.draws, [[16, 0], [106, 90], [196, 90], [286, 90], [376, 90], [466, 90]]);

  // Once scrolling ends, normal animation resumes instead of staying capped.
  scene.tick(556);
  scene.tick(646);
  scene.tick(662);
  assert.deepEqual(scene.draws.slice(-3), [[556, 90], [646, 90], [662, 16]]);
});

test('offscreen and hidden maps clear pending work and reduced motion draws only when invalidated', () => {
  const scene = canvasLoopFixture();
  scene.loop.invalidate();
  scene.tick(16);
  scene.scroll();
  scene.loop.setVisible(false);
  assert.equal(scene.timers.size, 0);
  scene.loop.invalidate();
  scene.tick(200);
  assert.equal(scene.draws.length, 1);

  scene.loop.setVisible(true);
  scene.setHidden(true);
  assert.equal(scene.frames.size, 0);
  scene.setHidden(false);
  scene.pauseMotion();
  scene.tick(216);
  assert.deepEqual(scene.draws.at(-1), [216, 0]);
  assert.equal(scene.frames.size, 0);
  scene.loop.invalidate();
  scene.tick(232);
  assert.equal(scene.frames.size, 0);
  assert.deepEqual(scene.draws.at(-1), [232, 0]);
  scene.scroll();
  scene.tick(400);
  assert.equal(scene.frames.size + scene.timers.size, 0);
  assert.equal(scene.draws.length, 3);
});

test('a delayed frame is bounded and returning from an offscreen map resets its animation clock', () => {
  const scene = canvasLoopFixture();
  scene.loop.invalidate();
  scene.tick(16);
  scene.tick(500);
  assert.deepEqual(scene.draws.at(-1), [500, 100]);
  scene.loop.setVisible(false);
  scene.tick(1000);
  scene.loop.setVisible(true);
  scene.tick(1016);
  assert.deepEqual(scene.draws.at(-1), [1016, 0]);
});
