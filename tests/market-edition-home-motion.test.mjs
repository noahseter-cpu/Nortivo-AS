import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createHomeFrameLoop, createHomeOrbitGeometry, createHomeParticleBudget, createHomeSceneCadence, homeFigureViewport, homePlanetRows, homeSurfaceScale, keepHomeFigureViewport, prepareHomePlanetNearSection } from '../scripts/market-edition-home-motion.mjs';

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

test('foreground artwork uses higher display density inside its visible bounds', () => {
  const desktop = homeFigureViewport(1440, 900, 1000, 430, 330, 2, false);
  assert.ok(desktop.left > 0);
  assert.equal(desktop.left + desktop.width, 1440);
  assert.ok(desktop.scale > 1.6);
  assert.ok(desktop.width * desktop.height * desktop.scale ** 2 <= 3_200_001);
  assert.deepEqual(homeFigureViewport(1440, 900, 1001, 430, 330, 2, false), desktop);

  const mobile = homeFigureViewport(390, 844, 195, 285, 140, 3, true);
  assert.equal(mobile.left, 0);
  assert.equal(mobile.width, 390);
  assert.ok(mobile.height < 844);
  assert.equal(mobile.scale, 2);
});

test('Saturn shading covers the full projected ring and sphere at all pointer tilts', () => {
  const size = 1400;
  for (const tilt of [-.44, -.4, -.36]) {
    const [bottom, rows] = homePlanetRows(size, .24, tilt);
    assert.ok(rows < size * .5 && rows > size * .42);
    for (let angle = 0; angle < 2 * Math.PI; angle += .01) {
      const y = .42 * 2.3 * (Math.sin(.24) * Math.cos(angle) + Math.cos(.24) * Math.sin(tilt) * Math.sin(angle));
      const pixel = (y + 1) * size / 2;
      assert.ok(pixel - 1 >= bottom && pixel + 1 < bottom + rows);
    }
  }
});

test('a figure holds its drawing buffer as it moves inside the allocated bounds', () => {
  const width = 1440;
  const height = 900;
  const initial = homeFigureViewport(width, height, 1000, 430, 330, 2, false);
  assert.equal(keepHomeFigureViewport(null, initial, width, height, 2, false), initial);
  const earlier = homeFigureViewport(width, height, 855, 430, 330, 2, false);
  const expanded = keepHomeFigureViewport(initial, earlier, width, height, 2, false);
  assert.equal(expanded.left, earlier.left);
  assert.equal(keepHomeFigureViewport(expanded, initial, width, height, 2, false), expanded);
  assert.ok(expanded.width * expanded.height * expanded.scale ** 2 <= 3_200_001);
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
  cadence.resumeFrameClock();
  assert.equal(cadence.frame(450,false,false), 0, 'idle time does not count as a missed display frame');
});

test('cached globe arcs retain the original curve coordinates and distinct projection buffers', () => {
  const nodes = [[1, 0, 0], [0, .6, .8], [0, -.8, .6]];
  const edges = [{ a: 0, b: 1 }, { a: 1, b: 2 }];
  const geography = createHomeOrbitGeometry(nodes, edges);
  for (let edge = 0; edge < edges.length; edge++) {
    const { a, b } = edges[edge];
    for (let index = 0; index <= 10; index++) {
      const progress = index / 10;
      const point = nodes[a].map((value, axis) => value * (1 - progress) + nodes[b][axis] * progress);
      const [x, y, z] = point;
      const radius = (1 + .05 * Math.sin(3.14159 * progress)) / Math.sqrt(x * x + y * y + z * z);
      assert.deepEqual(geography.paths[edge].samples[index], point.map(value => value * radius));
      assert.equal(geography.wave[index], Math.sin(3.14159 * index / 10));
    }
  }
  geography.paths[0].projected[0][0] = 42;
  assert.equal(geography.paths[0].samples[0][0], 1);
  assert.equal(geography.paths[1].projected[0][0], 0);
});

test('planet warmup yields until the chapter is near and idle time is available', () => {
  let observed;
  let disconnected = false;
  let intersect;
  const idle = [];
  const document = { hidden: false, addEventListener() {} };
  class IntersectionObserver {
    constructor(callback) { intersect = callback; }
    observe(element) { observed = element; }
    disconnect() { disconnected = true; }
  }
  const requestIdleCallback = callback => idle.push(callback);
  const prepare = vm.runInNewContext('(' + prepareHomePlanetNearSection + ')', {
    document, navigator: {}, IntersectionObserver, requestIdleCallback,
    window: { IntersectionObserver, requestIdleCallback },
  });
  let prepared = 0;
  const section = {};
  prepare(section, () => { prepared++; }, () => prepared > 0);
  assert.equal(observed, section);
  intersect([{ isIntersecting: false }]);
  assert.equal(idle.length, 0);
  intersect([{ isIntersecting: true }]);
  intersect([{ isIntersecting: true }]);
  assert.equal(idle.length, 1);
  idle.shift()({ timeRemaining: () => 3 });
  assert.equal(prepared, 0);
  idle.shift()({ timeRemaining: () => 16 });
  assert.equal(prepared, 1);
  assert.equal(disconnected, true);
});

test('published homepage ships the managed frame loop and only paints a visible figure layer', () => {
  const home = readFileSync(new URL('../dist/market-edition/index.html', import.meta.url), 'utf8');
  const renderer = readFileSync(new URL('../dist/market-edition/assets/home.js', import.meta.url), 'utf8').replaceAll('\r\n','\n');
  assert.ok(home.includes('home.js?v=nortivo-motion-11'));
  assert.ok(home.includes('home.css?v=nortivo-motion-11'));
  assert.ok(home.includes('space.js?v=nortivo-motion-5'));
  assert.ok(renderer.includes(createHomeFrameLoop.toString().replaceAll('\r\n','\n')));
  assert.doesNotMatch(renderer, /requestAnimationFrame\(re\)/);
  assert.match(renderer, /nortivoHomeFrames\.start\(\)/);
  assert.match(renderer, /if \(gap===null\) \{\s*nortivoFlushFigure\(\)/);
  assert.doesNotMatch(renderer, /aFb/);
  assert.match(renderer, /weight>=\.01[\s\S]*nortivoFigureVisible=false;[\s\S]*nortivoFigureVisible=true;/);
  assert.match(renderer, /scale\("\+n\*c\/f\+"\)"/);
  assert.match(renderer, /function nortivoRenderFrame\(time\)\{\s*clearTimeout\(nortivoIdleFrame\);\s*nortivoUpdateCopy\(\);/);
  assert.match(renderer, /nortivoOrbitStrokes\.draw\(\)/);
  assert.doesNotMatch(renderer, /nortivoCopyFrames/);
  assert.doesNotMatch(renderer, /style\.setProperty\("--on"/);
});

test('homepage keeps the chapter composition visible and retries WebGL with a smaller software budget', () => {
  const renderer = readFileSync(new URL('../dist/market-edition/assets/home.js', import.meta.url), 'utf8');
  const styles = readFileSync(new URL('../dist/market-edition/assets/home.css', import.meta.url), 'utf8');
  assert.match(renderer, /if\(nortivoSoftware\) r=I.getContext\("webgl",\{antialias:false,alpha:false,premultipliedAlpha:false\}\)/);
  assert.match(renderer, /nortivoSoftware\?630000:2050000/);
  assert.match(renderer, /homeFigureViewport\(F0,h0,centerX,centerY,size,window.devicePixelRatio,nortivoSoftware\)/);
  assert.match(renderer, /nortivoFigureVisible&&nortivoScrolling&&e-nortivoFigurePaint<\(nortivoLightFigure\?\.105:\.077\)/);
  assert.doesNotMatch(renderer + styles, /scene-figure-paused/);
  assert.match(styles, /\.no-gl \.sec--hero::before/);
  assert.match(styles, /\.no-gl #record::before[\s\S]*url\(\/assets\/brand\/nortivo-approved\.png\)/);
});

test('a slow scroll budgets the background separately from the full-size artwork', () => {
  const renderer = readFileSync(new URL('../dist/market-edition/assets/home.js', import.meta.url), 'utf8');
  assert.match(renderer, /if\(nortivoBackgroundConstrained\) budget=nortivoSoftware\?350000:780000/);
  assert.match(renderer, /if\(constrained!==nortivoBackgroundConstrained\)\{[\s\S]*?nortivoSetSceneDensity\(\)/);
  assert.match(renderer, /nortivoWindows\.draw\(z\[0\],\$\)/);
  assert.match(renderer, /nortivoPaintRay\(e,t,m,v,p,l\*\$,z\)/);
});

test('homepage leads with the terminal and reserves the bottom quote tape', () => {
  const home = readFileSync(new URL('../dist/market-edition/index.html', import.meta.url), 'utf8');
  const hero = /<section class="sec sec--hero"[^>]*>([\s\S]*?)<\/section>/.exec(home)[1];
  const live = /<section[^>]+id="markets"[^>]*>([\s\S]*?)<\/section>/.exec(home)[1];
  const filing = /<section[^>]+id="filing-analyzer"[^>]+>([\s\S]*?)<\/section>/.exec(home)[1];
  assert.match(hero, /<p class="home-intro">Stock and crypto bots, market research, and automated company analysis\.<\/p>/);
  assert.match(hero, /class="go" href="https:\/\/invest\.nortivo\.no\/en\/terminal\/" data-market-terminal>Open Trading Terminal<svg class="arr"/);
  assert.equal([...hero.matchAll(/class="go" href=/g)].length, 1);
  assert.doesNotMatch(hero, /Open Live Markets|Scan a filing/);
  assert.doesNotMatch(live, /Open Live Markets/);
  assert.match(home, /name="description" content="Automated trading bots for stocks and crypto, market research, and company analytics powered by public filing crawlers and analyzers\."/);
  assert.match(hero, /M0 5h62M57 1l5 4-5 4/);
  assert.match(hero, /class="home-tape__go" href="\/live-markets\/">Live Markets/);
  assert.match(hero, /data-home-quotes/);
  assert.doesNotMatch(hero, /Enable live quotes/);
  assert.match(home, /<script src="\/assets\/nortivo-home-quotes\.js\?v=1" defer><\/script>/);
  assert.match(hero, /data-tv="tape" data-tv-defer/);
  assert.equal([...home.matchAll(/data-tv="tape"/g)].length, 1);
  assert.match(live, /href="\/markets\/">Explore the markets map/);
  assert.match(filing, /id="hedge-fund-data"/);
  assert.match(filing, /href="\/analyzer\/">Scan a filing/);
  for (const navigation of ['nav', 'sheet']) {
    const links = new RegExp(`<nav class="${navigation}"[^>]*>[^]*?<\\/nav>`).exec(home)[0];
    assert.match(links, /href="https:\/\/korvnt\.no\/hedge-fund-data\/">Hedge Fund Data/);
    assert.match(links, /href="\/forum\/">Forum/);
  }
  assert.deepEqual([...home.matchAll(/<section[^>]*data-shape="(\d+)"/g)].map(([,shape]) => Number(shape)),
    [0, 0, 1, 2, 3, 4, 5, 6, 7]);
});

test('headline enters immediately and the artwork references shipped production assets', () => {
  const home = readFileSync(new URL('../dist/market-edition/index.html', import.meta.url), 'utf8');
  const styles = readFileSync(new URL('../dist/market-edition/assets/home.css', import.meta.url), 'utf8');
  assert.match(styles, /html\.opening \.sec--hero h1\{animation:open-title/);
  assert.doesNotMatch(styles, /html\.opening \.bar[^}]+opacity:0/);
  const data = JSON.parse(/id="home-data">([^<]+)/.exec(home)[1]);
  for (const name of ['mark', 'sign', 'saturn', 'ring']) {
    assert.match(data[name], /^\/assets\//);
    assert.ok(statSync(new URL('../dist' + data[name], import.meta.url)).size > 1_000);
  }
});
