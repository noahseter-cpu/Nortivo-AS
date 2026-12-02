import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createHomeFrameLoop, createHomeParticleBudget, createHomeSceneCadence, homeSurfaceScale } from '../scripts/market-edition-home-motion.mjs';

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

test('homepage render surfaces stay inside the pixel budget on high DPI displays', () => {
  assert.equal(homeSurfaceScale(1366,768,1,1_600_000), 1);
  const scale=homeSurfaceScale(3840,2160,2,1_600_000);
  assert.ok(scale < 1, 'the backing scale can go below CSS pixel density');
  assert.ok(Math.abs(3840 * 2160 * scale ** 2 - 1_600_000) < 1);
});

test('particle density drops for consecutive slow frames and recovers inside bounded limits', () => {
  const budget=createHomeParticleBudget(160000,36000);
  let count;
  for (let index=0;index<8;index++) count=budget.update(30,true);
  assert.equal(count,115200);
  for (let index=0;index<120;index++) count=budget.update(45,true);
  assert.equal(count,36000);
  for (let index=0;index<256;index++) count=budget.update(16.7,true);
  assert.equal(count,160000);
  for (let index=0;index<32;index++) count=budget.update(50,false);
  assert.equal(count,160000);
});

test('homepage decorative rendering yields frames during scrolling and slows further after dropped frames', () => {
  const cadence = createHomeSceneCadence();
  assert.equal(cadence.frame(0,true,true),0);
  assert.equal(cadence.frame(16.7,true,true),null);
  assert.ok(cadence.frame(33.4,true,true)>0);
  assert.equal(cadence.frame(58.4,true,false),null);
  assert.equal(Math.round(cadence.frame(83.4,true,false)),25);
  assert.equal(cadence.frame(116.8,true,false),null,'a second miss keeps the scene rate reduced');
  cadence.reset();
  assert.equal(cadence.frame(200,false,true),0);
  assert.ok(cadence.frame(216.7,false,true)>0,'the opening can paint at display cadence');
  const low = createHomeSceneCadence(true);
  assert.equal(low.frame(0,false,true),0);
  assert.equal(low.frame(33.4,false,true),null);
  assert.ok(low.frame(50.1,false,true)>0);
});

test('published homepage ships the managed frame loop and only paints a visible figure layer', () => {
  const home = readFileSync(new URL('../dist/market-edition/index.html', import.meta.url), 'utf8');
  const renderer = readFileSync(new URL('../dist/market-edition/assets/home.js', import.meta.url), 'utf8').replaceAll('\r\n','\n');
  for (const asset of ['home.js','home.css','space.js']) assert.ok(home.includes(asset+'?v=nortivo-motion-5'));
  assert.ok(renderer.includes(createHomeFrameLoop.toString().replaceAll('\r\n','\n')));
  assert.doesNotMatch(renderer, /requestAnimationFrame\(re\)/);
  assert.match(renderer, /nortivoHomeFrames\.start\(\)/);
  assert.match(renderer, /weight>=\.01[\s\S]*nortivoFigureVisible=false;[\s\S]*nortivoFigureVisible=true;/);
  assert.match(renderer, /scale\("\+n\*c\/f\+"\)"/);
  assert.match(renderer, /nortivoCopyFrames\.invalidate\(\)/);
  assert.doesNotMatch(renderer, /style\.setProperty\("--on"/);
});

test('homepage keeps the chapter composition visible and retries WebGL with a smaller software budget', () => {
  const renderer = readFileSync(new URL('../dist/market-edition/assets/home.js', import.meta.url), 'utf8');
  const styles = readFileSync(new URL('../dist/market-edition/assets/home.css', import.meta.url), 'utf8');
  assert.match(renderer, /if\(nortivoSoftware\) r=I.getContext\("webgl",\{antialias:false,alpha:false,premultipliedAlpha:false\}\)/);
  assert.match(renderer, /nortivoSoftware\?400000:1000000/);
  assert.match(renderer, /nortivoFigureVisible&&nortivoScrolling&&e-nortivoFigurePaint<\.085/);
  assert.doesNotMatch(renderer + styles, /scene-figure-paused/);
  assert.match(styles, /\.no-gl \.sec--hero::before/);
  assert.match(styles, /\.no-gl #record::before[\s\S]*nortivo-approved\.png/);
});
