// The dust, bright filaments and no-WebGL stills use the same figure coordinates.
export function buildHomeChapterGeometry(candles) {
  const tools = { n: [], e: [], segmentShare: .78 };
  // Two groups on Andra’s Tools Map: 11 lab tools and 13 simulator / league destinations.
  // The alternating radius and curved spokes follow that map's satellite layout.
  for (const angle of [Math.PI * 1.14, Math.PI * .14]) {
    const x = .49 * Math.cos(angle);
    const y = .49 * Math.sin(angle);
    tools.n.push([x, y, 0, 1]);
  }
  tools.e.push([0, 1, .12, 1], [0, 1, -.12, 1]);
  for (const [hub, count] of [11, 13].entries()) {
    const [x, y] = tools.n[hub];
    const direction = Math.atan2(y, x);
    for (let i = 0; i < count; i++) {
      const angle = direction + (i - (count - 1) / 2) * .46;
      const radius = i % 2 === 0 ? .39 : .49;
      const leaf = tools.n.push([x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, 0, .25]) - 1;
      tools.e.push([hub, leaf, -.12, .34]);
    }
  }

  // Follow the exact OHLC values used by the high-DPI Andra candlestick painter.
  const markets = { n: [], e: [], segmentShare: .93 };
  function stroke(points, density) {
    const first = markets.n.length;
    for (const [i, [x, y]] of points.entries()) {
      markets.n.push([x, y, 0, .15]);
      if (i > 0) markets.e.push([first + i - 1, first + i, 0, density]);
    }
  }
  const stride = 1.64 / candles.length;
  const halfBody = stride * .28;
  const ordinate = price => price * .98 + .12;
  candles.forEach((candle, index) => {
    const x = -.84 + stride * (index + .5);
    const open = ordinate(candle.o);
    const close = ordinate(candle.c);
    stroke([[x, ordinate(candle.l)], [x, Math.min(open, close)]], .25);
    stroke([[x, Math.max(open, close)], [x, ordinate(candle.h)]], .25);
    stroke([[x - halfBody, open], [x + halfBody, open], [x + halfBody, close],
      [x - halfBody, close], [x - halfBody, open]], .6);
  });
  return { tools, markets };
}

function paintHomeToolOrbits(surface, points, scale, time, opacity, lineWidth) {
  // Andra's map gives each core a handful of incomplete, tilted orbital paths.
  // Whole ellipses remain crisp on scaled displays and need no point tessellation.
  surface.lineWidth = .6 * lineWidth;
  for (let index = 0; index < points.length; index++) {
    const hub = index < 2;
    const radius = (hub ? .064 : .020) * scale;
    const [x, y] = points[index];
    for (let ring = 0; ring < (hub ? 8 : 4); ring++) {
      const phase = index * 2.39996 + ring * 1.724;
      const extent = radius * (.81 + .22 * Math.sin(phase * 2.71));
      const start = phase + time * (ring % 2 ? -.21 : .17);
      surface.strokeStyle = 'rgba(226,236,252,' + opacity * (.23 + .13 * Math.sin(phase)) + ')';
      surface.beginPath();
      surface.ellipse(x, y, extent, extent * (.38 + .27 * Math.cos(phase)), phase, start,
        start + 2.8 + 1.3 * Math.sin(phase * 1.4));
      surface.stroke();
    }
  }
}

export function createHomeFrameLoop(render, keepAnimating) {
  let ready = false;
  let frame = null;

  function invalidate() {
    if (!ready || frame !== null || document.hidden) return;
    frame = requestAnimationFrame(time => {
      frame = null;
      if (document.hidden) return;
      render(time);
      if (keepAnimating(time)) invalidate();
    });
  }

  return {
    start() {
      ready = true;
      invalidate();
    },
    invalidate,
    visibilityChanged() {
      if (!document.hidden) {
        invalidate();
      } else if (frame !== null) {
        cancelAnimationFrame(frame);
        frame = null;
      }
    },
  };
}

export function homeSurfaceScale(width, height, density, pixelBudget) {
  return Math.min(density, Math.sqrt(pixelBudget / Math.max(1, width * height)));
}

// Work in the full scene coordinates, but allocate backing pixels only for
// the foreground artwork. Rounded bounds keep the canvas stable across frames.
export function homeFigureViewport(width, height, centerX, centerY, size, dpr, software) {
  const margin = size * 1.65 + 32;
  const tile = 64;
  const left = Math.max(0, Math.floor((centerX - margin) / tile) * tile);
  const top = Math.max(0, Math.floor((centerY - margin) / tile) * tile);
  const right = Math.min(width, Math.ceil((centerX + margin) / tile) * tile);
  const bottom = Math.min(height, Math.ceil((centerY + margin) / tile) * tile);
  const frameWidth = Math.max(1, right - left);
  const frameHeight = Math.max(1, bottom - top);
  const scale = homeSurfaceScale(frameWidth, frameHeight, Math.min(2, dpr || 1), software ? 1_120_000 : 3_200_000);
  return { left, top, width: frameWidth, height: frameHeight, scale };
}

export function keepHomeFigureViewport(previous, next, width, height, dpr, software) {
  if (!previous) return next;
  const left = Math.min(previous.left, next.left);
  const top = Math.min(previous.top, next.top);
  const right = Math.max(previous.left + previous.width, next.left + next.width);
  const bottom = Math.max(previous.top + previous.height, next.top + next.height);
  if (left === previous.left && top === previous.top &&
      right === previous.left + previous.width && bottom === previous.top + previous.height) return previous;
  const frameWidth = Math.min(width - left, right - left);
  const frameHeight = Math.min(height - top, bottom - top);
  const scale = Math.min(dpr || 1, 2, Math.sqrt((software ? 1_120_000 : 3_200_000) / (frameWidth * frameHeight)));
  return { left, top, width: frameWidth, height: frameHeight, scale };
}

// Separate strands preserve the additive weight of nearby lines while
// per-opacity groups reduce strokes across the whole globe.
function createHomeOrbitStrokes(surface) {
  let groups;
  let color;
  let width;
  let weight;
  const levels = 32;
  return {
    begin(rgb, lineWidth, opacity) {
      groups = new Map();
      color = rgb;
      width = lineWidth;
      weight = opacity;
    },
    add(points, wave, offset, dx, dy, alpha, strand) {
      const level = Math.round(alpha * levels);
      if (level === 0) return;
      const key = strand * (levels + 1) + level;
      let path = groups.get(key);
      if (!path) {
        path = new Path2D();
        groups.set(key, path);
      }
      path.moveTo(points[0][0], points[0][1]);
      for (let index = 1; index < points.length; index++) {
        const bow = wave[index] * offset;
        path.lineTo(points[index][0] + dx * bow, points[index][1] + dy * bow);
      }
    },
    draw() {
      surface.lineWidth = width;
      for (const [key, path] of groups) {
        const alpha = (key % (levels + 1)) * weight / levels;
        surface.strokeStyle = 'rgba(' + color + ',' + alpha + ')';
        surface.stroke(path);
      }
    },
  };
}

function createHomeRayPainter(surface) {
  const rays = new Map();
  return function paintRay(x, y, angle, length, width, opacity, palette) {
    const tint = palette[1];
    let sprite = rays.get(tint);
    if (!sprite) {
      sprite = document.createElement('canvas');
      sprite.width = 96;
      sprite.height = 4;
      const context = sprite.getContext('2d');
      const edge = context.createLinearGradient(0, 0, sprite.width, 0);
      edge.addColorStop(0, 'rgba(255,255,255,.85)');
      edge.addColorStop(.3, 'rgba(' + tint + ',.3)');
      edge.addColorStop(1, 'rgba(' + palette[2] + ',0)');
      context.fillStyle = edge;
      context.fillRect(0, 0, sprite.width, sprite.height);
      rays.set(tint, sprite);
    }
    surface.save();
    surface.translate(x, y);
    surface.rotate(angle);
    surface.globalAlpha *= opacity;
    surface.drawImage(sprite, 0, -width / 2, length, width);
    surface.restore();
  };
}

function createHomeWindowPainter(surface) {
  const paths = new Array(25);
  return {
    begin() { paths.fill(null); },
    add(x, y, width, height, light) {
      const level = Math.round(light * 24);
      const path = paths[level] ?? (paths[level] = new Path2D());
      path.rect(x, y, width, height);
    },
    draw(color, opacity) {
      for (let level = 0; level < paths.length; level++) {
        if (!paths[level]) continue;
        surface.fillStyle = 'rgba(' + color + ',' + (opacity * level / 24) + ')';
        surface.fill(paths[level]);
      }
    },
  };
}

export function homePlanetRows(size, roll, tilt) {
  // The sphere fits within .42 clip units. Project the outer ring's radius
  // onto the vertical axis and allow for the shader's subpixel samples.
  const ringRadius = .42 * 2.3 * Math.hypot(Math.sin(roll), Math.cos(roll) * Math.sin(tilt));
  const radius = Math.max(.42, ringRadius);
  const bottom = Math.max(0, Math.floor((1 - radius) * size / 2) - 2);
  const top = Math.min(size, Math.ceil((1 + radius) * size / 2) + 2);
  return [bottom, top - bottom];
}

// The logo and the horizon share a separate two-component mask. Chapters
// 5 and 6 use the same position attribute as chapter 4 in the Andra shader.
export function homeParticleSlots(shapes) {
  return [1, 2, 3, 4].filter(slot =>
    shapes.includes(slot) || (slot === 4 && (shapes.includes(5) || shapes.includes(6)))
  );
}

export function homeParticleLimits(small, conserve) {
  if (conserve) {
    return small
      ? { maximum: 22000, minimum: 9000, scrolling: 13000, stars: 850 }
      : { maximum: 36000, minimum: 15000, scrolling: 24000, stars: 1900 };
  }
  return small
    ? { maximum: 40000, minimum: 12000, scrolling: 22000, stars: 1050 }
    : { maximum: 96000, minimum: 24000, scrolling: 44000, stars: 3200 };
}

// Chrome may hit a long frame before the adaptive loop has enough samples.
// Bound buffer allocation up front, then adapt the number of points drawn.
export function createHomeParticleBudget(max, min) {
  let count = max;
  let samples = 0;
  let duration = 0;
  return {
    update(elapsed, active) {
      if (!active || elapsed <= 0 || elapsed > 150) {
        samples = duration = 0;
        return count;
      }
      samples++;
      duration += elapsed;
      if (samples === 8) {
        const average = duration / samples;
        if (average > 22) count = Math.max(min, Math.round(count * .72));
        else if (average < 17.5) count = Math.min(max, Math.round(count * 1.1));
        samples = duration = 0;
      }
      return count;
    },
  };
}

// Decorative canvases have a lower cadence than the scroll-driven copy.
// Use callback timing, including skipped frames, to measure pressure.
export function createHomeSceneCadence(conserve = false) {
  let lastFrame = null;
  let lastPaint = -Infinity;
  let slowUntil = 0;
  let missed = 0;
  return {
    frame(time, scrolling, intro) {
      const gap = lastFrame === null ? 0 : time - lastFrame;
      lastFrame = time;
      if (gap > 18.5 && gap < 150) missed = Math.min(6,missed + 2);
      else if (gap > 0 && gap <= 18.5) missed = Math.max(0,missed - 1);
      if (missed >= 4) slowUntil = time + 1600;
      const limited = conserve || time < slowUntil;
      const interval = limited ? 45 : intro && !scrolling ? 0 : 31;
      if (time - lastPaint < interval) return null;
      lastPaint = time;
      return gap;
    },
    limited(time) { return conserve || time < slowUntil; },
    resumeFrameClock() { lastFrame = null; },
    reset() {
      lastFrame = null;
      lastPaint = -Infinity;
      missed = slowUntil = 0;
    },
  };
}

export function createHomeOrbitGeometry(nodes, edges) {
  const segments = 10;
  const wave = Array.from({ length: segments + 1 }, (_, index) => Math.sin(3.14159 * index / segments));
  const paths = edges.map(({ a, b }) => {
    const start = nodes[a];
    const end = nodes[b];
    const samples = wave.map((_, index) => {
      const progress = index / segments;
      const x = start[0] * (1 - progress) + end[0] * progress;
      const y = start[1] * (1 - progress) + end[1] * progress;
      const z = start[2] * (1 - progress) + end[2] * progress;
      const radius = (1 + .05 * Math.sin(3.14159 * progress)) / Math.sqrt(x * x + y * y + z * z);
      return [x * radius, y * radius, z * radius];
    });
    return { samples, projected: samples.map(() => [0, 0, 0]) };
  });
  return { wave, paths, projectedNodes: nodes.map(() => [0, 0, 0]) };
}

export function prepareHomePlanetNearSection(section, prepare, isPrepared) {
  if (!section || !window.IntersectionObserver || !window.requestIdleCallback || navigator.connection?.saveData) return;
  let near = false;
  let pending = false;

  function request() {
    if (pending || !near || document.hidden) return;
    if (isPrepared()) {
      observer.disconnect();
      return;
    }
    pending = true;
    requestIdleCallback(deadline => {
      pending = false;
      if (!near || document.hidden) return;
      if (isPrepared()) observer.disconnect();
      else if (deadline.timeRemaining() >= 8) {
        observer.disconnect();
        prepare();
      } else request();
    });
  }

  const observer = new IntersectionObserver(([entry]) => {
    near = entry.isIntersecting;
    request();
  }, { rootMargin: '30% 0px' });
  observer.observe(section);
  document.addEventListener('visibilitychange', request);
}

function createHomeGlowPainter(surface) {
  const sprites = new Map();
  const size = 96;
  return function paintGlow(x, y, radius, alpha, palette) {
    if (!(radius > 0) || !(alpha > 0)) return;
    const hue = palette[1];
    let sprite = sprites.get(hue);
    if (!sprite) {
      sprite = document.createElement('canvas');
      sprite.width = sprite.height = size;
      const context = sprite.getContext('2d');
      const mid = size / 2;
      const gradient = context.createRadialGradient(mid, mid, 0, mid, mid, mid);
      gradient.addColorStop(0, 'white');
      gradient.addColorStop(.25, 'rgba(' + hue + ',.45)');
      gradient.addColorStop(1, 'rgba(' + palette[2] + ',0)');
      context.fillStyle = gradient;
      context.fillRect(0, 0, size, size);
      sprites.set(hue, sprite);
    }
    const opacity = surface.globalAlpha;
    surface.globalAlpha = opacity * Math.min(1, alpha);
    surface.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
    surface.globalAlpha = opacity;
  };
}

function replaceRequired(source, needle, replacement) {
  if (!source.includes(needle)) throw new Error(`The homepage renderer changed near ${needle.slice(0, 80)}.`);
  return source.replace(needle, replacement);
}

function initializeHomeMenu() {
  const button = document.getElementById('menu-btn');
  const sheet = document.getElementById('sheet');
  if (!button || !sheet) return;
  const header = button.closest('header');
  const brand = header.querySelector('.brand');
  const links = Array.from(sheet.querySelectorAll('a[href]'));
  const controls = [brand, button, ...links];
  const backgrounds = new Set();
  const desktop = matchMedia('(min-width: 861px)');
  let open = false;
  let focusedLink = null;
  sheet.inert = true;

  function close() {
    if (!open) return;
    open = false;
    sheet.classList.remove('open');
    sheet.inert = true;
    button.setAttribute('aria-expanded', 'false');
    button.textContent = 'Menu';
    for (const element of backgrounds) element.inert = false;
    backgrounds.clear();
  }

  button.addEventListener('click', event => {
    if (open) {
      close();
      button.focus();
      return;
    }
    if (desktop.matches) return;
    open = true;
    focusedLink = null;
    for (const element of document.body.querySelectorAll(':scope > :is(.skip, .rail, main, .home-tape, .ck)')) {
      if (!element.inert) {
        element.inert = true;
        backgrounds.add(element);
      }
    }
    sheet.inert = false;
    sheet.classList.add('open');
    sheet.scrollTop = 0;
    button.setAttribute('aria-expanded', 'true');
    button.textContent = 'Close';
    if (!event.detail) links[0]?.focus();
  });

  document.addEventListener('keydown', event => {
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      button.focus();
    } else if (event.key === 'Tab') {
      const first = controls[0];
      const last = controls.at(-1);
      const boundary = event.shiftKey ? first : last;
      if (document.activeElement === boundary || !controls.includes(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }
  });
  document.addEventListener('focusin', event => {
    if (open && controls.includes(event.target)) focusedLink = links.includes(event.target) ? event.target : null;
  });
  sheet.addEventListener('click', event => { if (event.target.closest('a[href]')) close(); });
  brand.addEventListener('click', close);
  desktop.addEventListener('change', () => {
    if (!open || !desktop.matches) return;
    // A breakpoint can hide the focused link before Chrome dispatches the media change.
    const href = focusedLink?.getAttribute('href');
    close();
    const equivalent = Array.from(header.querySelectorAll('.nav a')).find(link => link.getAttribute('href') === href);
    (equivalent || brand).focus();
  });
  window.addEventListener('pagehide', close);
}

export function optimizeHomepageRenderer(source) {
  // Position the mobile horizon below the stacked actions. Contact keeps its original scene.
  source = source.replace('Q=(h?-.12:-.3)', 'Q=(h&&R===0?(h0<690?-.43:-.34):h?-.12:-.3)');
  const replacements = [
    [
      'var I=document.getElementById("menu-btn"),r=document.getElementById("sheet");if(!I||!r)return;'
        + 'function k(j){r.classList.toggle("open",j),I.setAttribute("aria-expanded",j),I.textContent=j?"Close":"Menu"}'
        + 'I.addEventListener("click",function(){k(!r.classList.contains("open"))}),'
        + 'r.addEventListener("click",function(j){j.target.closest("a")&&k(!1)}),'
        + 'document.addEventListener("keydown",function(j){j.key==="Escape"&&k(!1)})',
      `${initializeHomeMenu.toString()}\ninitializeHomeMenu();`,
    ],
    [
      'u0=matchMedia("(prefers-reduced-motion: reduce)").matches;',
      'nortivoMotion=matchMedia("(prefers-reduced-motion: reduce)"),u0=nortivoMotion.matches;',
    ],
    [
      'function Te(e,t,o,a,n,f){',
      `${createHomeFrameLoop.toString()}
var nortivoFigureVisible=false;
function Te(e,t,o,a,n,f){
  // Hero, record and footer use the WebGL background without a figure overlay.
  if(!t.some(function(weight){return weight>=.01})){
    if(nortivoFigureVisible){
      u.setTransform(1,0,0,1,0,0);
      u.clearRect(0,0,n0.width,n0.height);
      nortivoFigureVisible=false;
    }
    if(G&&G.css){G.css="";G.c.style.display="none"}
    return;
  }
  nortivoFigureVisible=true;
`,
    ],
    [
      'Et=performance.now(),document.documentElement.classList.add("is-live"),requestAnimationFrame(re)',
      'Et=performance.now(),document.documentElement.classList.add("is-live"),nortivoHomeFrames.start()',
    ],
    [
      'I.width=Math.round(F0*p0),I.height=Math.round(h0*p0),r.viewport(0,0,I.width,I.height),$0()',
      'nortivoResizeScene(Math.round(F0*p0),Math.round(h0*p0)),$0()',
    ],
    [
      'function $0(){',
      `function nortivoResizeScene(width,height){
  if(I.width!==width) I.width=width;
  if(I.height!==height) I.height=height;
  r.viewport(0,0,width,height);
}
function $0(){`,
    ],
    [
      'tt&&(Xt=tt.offsetTop,Qt=tt.offsetHeight)}',
      'tt&&(Xt=tt.offsetTop,Qt=tt.offsetHeight),nortivoScrollTop=null,nortivoHomeFrames.invalidate()}',
    ],
    [
      'document.addEventListener("visibilitychange",function(){pt=3,C0=P0=0})',
      'document.addEventListener("visibilitychange",function(){pt=3,C0=P0=Ht=0,nortivoHomeFrames.visibilityChanged()})',
    ],
    [
      'addEventListener("pointermove",function(e){Z0[0]=',
      'addEventListener("pointermove",function(e){if(u0)return;Z0[0]=',
    ],
    [
      'G.ok++},p.src=i',
      'G.ok++,nortivoHomeFrames.invalidate()},p.src=i',
    ],
    [
      'v===3?Le(e,i,h,d):',
      'v===3?Le(e,i,h,d,m):',
    ],
    [
      'function Le(e,t,o,a){G||_e();var n=Math.round(2.05*a),f=Math.max(64,Math.min(1500,n));',
      'function Le(e,t,o,a,fullSize){G||_e();var n=Math.round(2.05*a),f=Math.max(64,Math.min(1500,Math.round(2.05*fullSize)));',
    ],
    [
      'e.style.cssText="position:fixed;pointer-events:none;display:none"',
      'e.style.cssText="position:fixed;left:0;top:0;pointer-events:none;display:none;transform-origin:0 0"',
    ],
    [
      'var c=F0/n0.width,i="left:"+((t-n/2)*c).toFixed(1)+"px;top:"+((o-n/2)*c).toFixed(1)+"px;width:"+(n*c).toFixed(1)+"px;height:"+(n*c).toFixed(1)+"px;opacity:"+Math.min(1,$).toFixed(3);i!==G.css&&(G.css=i,s.style.cssText="position:fixed;pointer-events:none;display:block;"+i)',
      `var c=F0/n0.width;
var transform="translate3d("+((t-n/2)*c).toFixed(1)+"px,"+((o-n/2)*c).toFixed(1)+"px,0) scale("+n*c/f+")";
var opacity=Math.min(1,$).toFixed(3);
if(!G.css) s.style.display="block";
if(transform!==G.css){G.css=transform;s.style.transform=transform}
if(opacity!==G.opacity){G.opacity=opacity;s.style.opacity=opacity}`,
    ],
    [
      'w0=null;Pt();',
      `w0=null;
var nortivoScrollTop=null;
var nortivoHomeFrames=createHomeFrameLoop(re,function(){return !u0||window.__clock!=null});
addEventListener("scroll",nortivoHomeFrames.invalidate,{passive:true});
nortivoMotion.addEventListener("change",function(event){
  u0=event.matches;
  e0=null;
  if(u0){D=[0,0];Z0=[0,0]}
  nortivoHomeFrames.invalidate();
});
A0.addEventListener("load",nortivoHomeFrames.invalidate);
Pt();`,
    ],
    [
      'for(var H0=window.scrollY||0,M0=yt,at=0,le=1e9,R0=0;R0<v0.length;R0++)',
      'var H0=window.scrollY||0;if(H0!==nortivoScrollTop){nortivoScrollTop=H0;for(var M0=yt,at=0,le=1e9,R0=0;R0<v0.length;R0++)',
    ],
    [
      'Te(u0?4:t,[0,c(1),c(2),c(3),c(4),c(5),c(6)],F,A,b,1),requestAnimationFrame(re)}',
      '}Te(u0?4:t,[0,c(1),c(2),c(3),c(4),c(5),c(6)],F,A,b,1)}',
    ],
  ];
  for (const [needle, replacement] of replacements) source = replaceRequired(source, needle, replacement);
  return optimizeHomeScroll(source);
}

export function optimizeHomeScroll(source) {
  const replacements = [
    [
      'Y=T0?4e5:8e5,U0=T0?1500:4800,kt=T0?12e4:2e5,f0=Y,vt=Y,mt=1,pt=2,C0=0,P0=0,Ht=0',
      'Y=T0?64000:160000,U0=T0?1500:4800,f0=Y,Ht=0',
    ],
    [
      'var nortivoFigureVisible=false;',
      `${homeSurfaceScale.toString()}
${createHomeParticleBudget.toString()}
var nortivoParticleBudget=createHomeParticleBudget(Y,T0?16000:36000);
var nortivoFigureVisible=false;`,
    ],
    [
      'var l=Math.min(2,window.devicePixelRatio||1),s=Math.round(F0*l),c=Math.round(h0*l);',
      'var l=homeSurfaceScale(F0,h0,Math.min(1.2,window.devicePixelRatio||1),950000),s=Math.round(F0*l),c=Math.round(h0*l);',
    ],
    [
      'Math.min(1500,Math.round(2.05*fullSize))',
      'Math.min(900,Math.round(2.05*fullSize))',
    ],
    [
      'Fe=32e5,v0=[]',
      'v0=[]',
    ],
    [
      'p0=Math.max(1,Math.min(T0?2:1.75,window.devicePixelRatio||1,Math.sqrt(Fe/Math.max(1,F0*h0))))*mt',
      'p0=homeSurfaceScale(F0,h0,Math.min(1.5,window.devicePixelRatio||1),1600000)',
    ],
    [
      'pt=3,C0=P0=Ht=0,nortivoHomeFrames.visibilityChanged()',
      'Ht=0,nortivoHomeFrames.visibilityChanged(),nortivoCopyFrames.visibilityChanged()',
    ],
    [
      'nortivoScrollTop=null,nortivoHomeFrames.invalidate()',
      'nortivoScrollTop=null,nortivoHomeFrames.invalidate(),nortivoCopyFrames.invalidate()',
    ],
    [
      'var nortivoScrollTop=null;',
      `var nortivoScrollTop=null,nortivoLastScroll=-Infinity,nortivoScrolling=false;
var nortivoCopyNodes=_0.map(function(section){return section.querySelector(".sec__in")});
var nortivoCopyFrames=createHomeFrameLoop(nortivoUpdateCopy,function(){return false});
nortivoCopyFrames.start();`,
    ],
    [
      'addEventListener("scroll",nortivoHomeFrames.invalidate,{passive:true});',
      `addEventListener("scroll",function(){
  nortivoLastScroll=performance.now();
  nortivoCopyFrames.invalidate();
  nortivoHomeFrames.invalidate();
},{passive:true});`,
    ],
    [
      'e0=null;\n  if(u0){D=[0,0];Z0=[0,0]}',
      'e0=null;\n  nortivoScrollTop=null;\n  nortivoCopyFrames.invalidate();\n  if(u0){D=[0,0];Z0=[0,0]}',
    ],
    [
      'var t=(e-Et)/1e3,o=Oe(),a=u0?1:.09;E0+=(o[1]-E0)*(u0?1:.12)',
      'nortivoScrolling=!u0&&window.__clock==null&&e-nortivoLastScroll<180;var t=(e-Et)/1e3,o=Oe(),elapsed=Ht?e-Ht:16.7,step=window.__clock!=null?1:Math.max(.2,Math.min(4,elapsed/16.7)),a=u0?1:1-Math.pow(.91,step);E0+=(o[1]-E0)*(u0?1:1-Math.pow(.88,step))',
    ],
    [
      'D[0]+=(Z0[0]-D[0])*.05,D[1]+=(Z0[1]-D[1])*.05;',
      'var pointerStep=1-Math.pow(.95,step); D[0]+=(Z0[0]-D[0])*pointerStep,D[1]+=(Z0[1]-D[1])*pointerStep;',
    ],
    [
      'fe=e-Ht;if(Ht=e,pt--,et&&(C0=P0=0),!et&&pt<=0&&fe>0&&window.__clock==null&&(C0+=Math.min(fe,500),P0++,P0>=30)){var It=C0/P0;C0=P0=0,It>21?f0>kt?(vt=Math.round(f0*.9),f0=Math.max(kt,Math.round(f0*.7))):It>40&&mt>.62&&(mt*=.85,Pt()):It<17.4&&f0<vt&&(f0=Math.min(vt,Math.round(f0*1.1)))}r.uniform1f(O.uGain,Math.min(3,.3*16e5/f0)*(T0?.2:1))',
      'fe=e-Ht;Ht=e;f0=nortivoParticleBudget.update(fe,!et&&!u0&&window.__clock==null);r.uniform1f(O.uGain,Math.min(5,.3*16e5/f0)*(T0?.2:1))',
    ],
    [
      'var H0=window.scrollY||0;if(H0!==nortivoScrollTop)',
      'Te(u0?4:t,[0,c(1),c(2),c(3),c(4),c(5),c(6)],F,A,b,1)}\nfunction nortivoUpdateCopy(){\nvar H0=window.scrollY||0;if(yt>0&&H0!==nortivoScrollTop)',
    ],
    [
      'var Bt=Math.max(0,1-ot*2.4).toFixed(3);Bt!==Jt[R0]&&(Jt[R0]=Bt,_0[R0].style.setProperty("--on",Bt)),ot<le&&(le=ot,at=R0)',
      `var amount=Math.max(0,1-ot*2.4),copy=nortivoCopyNodes[R0],previous=Jt[R0];
var Bt=amount.toFixed(3);
if(copy&&Bt!==previous){
  Jt[R0]=Bt;
  copy.style.opacity=(.06+.94*amount).toFixed(3);
  copy.style.transform=u0?"none":"translateY("+((1-amount)*32).toFixed(2)+"px)";
}
if(ot<le){le=ot;at=R0}`,
    ],
    [
      '}Te(u0?4:t,[0,c(1),c(2),c(3),c(4),c(5),c(6)],F,A,b,1)}',
      '}}',
    ],
    [
      'nortivoScrollTop=null;\n  nortivoCopyFrames.invalidate();',
      'nortivoScrollTop=null; Jt=[];\n  nortivoCopyFrames.invalidate();',
    ],
    [
      'function g0(e,t,o,a){a*=$;var n=u.createRadialGradient(e,t,0,e,t,o);n.addColorStop(0,"rgba(255,255,255,"+a.toFixed(3)+")"),n.addColorStop(.25,"rgba("+z[1]+","+(a*.45).toFixed(3)+")"),n.addColorStop(1,"rgba("+z[2]+",0)"),u.fillStyle=n,u.fillRect(e-o,t-o,o*2,o*2)}',
      `${createHomeGlowPainter.toString()}
var nortivoPaintGlow=createHomeGlowPainter(u);
function g0(e,t,o,a){nortivoPaintGlow(e,t,o,a*$,z)}`,
    ],
    [
      'for(var F=0;F<f.length;F++){var A=f[F]',
      'var nortivoStrands=nortivoScrolling?Math.ceil(f.length/4):f.length,nortivoStrandGain=nortivoScrolling?1.75:1;for(var F=0;F<nortivoStrands;F++){var A=f[F]',
    ],
    [
      '($*s*(.3+.7*(.5+.5*Math.cos(w)))).toFixed(3)',
      'Math.min(1,$*s*nortivoStrandGain*(.3+.7*(.5+.5*Math.cos(w)))).toFixed(3)',
    ],
    [
      'Q=0;Q<12;Q++){var i0=R-Q*.011,S=R-(Q+1)*.011;',
      'Q=0,trailStep=nortivoScrolling?2:1;Q<12;Q+=trailStep){var i0=R-Q*.011,S=R-(Q+trailStep)*.011;',
    ],
    [
      'p.st.forEach(function(L){var a0=L.ph',
      'p.st.forEach(function(L,index){if(nortivoScrolling&&index>=3)return;var a0=L.ph',
    ],
    [
      '($*C*(.4+.6*(.5+.5*Math.cos(a0)))).toFixed(3)',
      'Math.min(1,$*C*(nortivoScrolling?1.55:1)*(.4+.6*(.5+.5*Math.cos(a0)))).toFixed(3)',
    ],
  ];
  for (const [needle, replacement] of replacements) source = replaceRequired(source, needle, replacement);
  return paceHomeScene(source);
}

export function paceHomeScene(source) {
  const replacements = [
    [
      'r=I.getContext("webgl",{antialias:!1,alpha:!1,premultipliedAlpha:!1}),k=document',
      `r=I.getContext("webgl",{antialias:false,alpha:false,premultipliedAlpha:false,failIfMajorPerformanceCaveat:true}),
nortivoSoftware=!r,
k=document`,
    ],
    [
      'if(!r){document.documentElement.classList.add("no-gl","is-live");return}',
      `if(nortivoSoftware) r=I.getContext("webgl",{antialias:false,alpha:false,premultipliedAlpha:false});
if(!r){document.documentElement.classList.add("no-gl","is-live");return}`,
    ],
    [
      'for(var T0=Math.min(innerWidth,innerHeight)<700,Y=T0?64000:160000,U0=T0?1500:4800,f0=Y,Ht=0,l0=[null],Gt=1;Gt<5;Gt++)l0.push(new Float32Array(Y*3));',
      `${homeParticleSlots.toString()}
${homeParticleLimits.toString()}
var T0=Math.min(innerWidth,innerHeight)<700;
var nortivoConserveParticles=nortivoSoftware||navigator.connection?.saveData===true||Boolean(navigator.deviceMemory&&navigator.deviceMemory<=4);
var nortivoLimits=homeParticleLimits(T0,nortivoConserveParticles);
var Y=nortivoLimits.maximum,U0=nortivoLimits.stars,f0=Y,Ht=0,l0=[];
var nortivoSlots=homeParticleSlots(Array.from(document.querySelectorAll("section[data-shape]"),section=>Number(section.dataset.shape)));
for(const slot of nortivoSlots)l0[slot]=new Float32Array(Y*3);`,
    ],
    [
      'Rt(c,l0[1],Mt[0]),xe(c,l0[2]),Rt(c,l0[3],Mt[2]),Rt(c,l0[4],Mt[3])',
      'l0[1]&&Rt(c,l0[1],Mt[0]),l0[2]&&xe(c,l0[2]),l0[3]&&Rt(c,l0[3],Mt[2]),l0[4]&&Rt(c,l0[4],Mt[3])',
    ],
    [
      'p=1;p<5;p++)l0[p][i]=h,l0[p][i+1]=m,l0[p][i+2]=v;',
      'p=0;p<nortivoSlots.length;p++){const positions=l0[nortivoSlots[p]];positions[i]=h;positions[i+1]=m;positions[i+2]=v;}',
    ],
    [
      'for(var d=1;d<5;d++){var b=r.createBuffer()',
      'for(const d of nortivoSlots){var b=r.createBuffer()',
    ],
    // The background and logo quads may use an otherwise inactive attribute.
    // Clear their small buffers before attaching the full-size particle buffers.
    [
      'r.useProgram(r0);for(var S0=0;S0<B0.length;S0++)',
      'r.useProgram(r0);r.disableVertexAttribArray(w0.bq);r.disableVertexAttribArray(w0.sq);for(var S0=0;S0<B0.length;S0++)',
    ],
    [
      'createHomeParticleBudget(Y,T0?16000:36000)',
      'createHomeParticleBudget(Y,nortivoLimits.minimum)',
    ],
    [
      'var l=homeSurfaceScale(F0,h0,Math.min(1.2,window.devicePixelRatio||1),950000),s=Math.round(F0*l),c=Math.round(h0*l);(n0.width!==s||n0.height!==c)&&(n0.width=s,n0.height=c),u.setTransform(1,0,0,1,0,0),u.clearRect(0,0,s,c),u.globalCompositeOperation="lighter";var i=(o*.5+.5)*s,h=(.5-a*.5)*c,m=n*c*.5*2.75/3.4;',
      `if(F0<1||h0<1)return;
var centerX=(o*.5+.5)*F0,centerY=(.5-a*.5)*h0,size=n*h0*.5*2.75/3.4;
var viewport=homeFigureViewport(F0,h0,centerX,centerY,size,window.devicePixelRatio,nortivoSoftware);
var l=viewport.scale,s=Math.round(F0*l),c=Math.round(h0*l);
var width=Math.round(viewport.width*l),height=Math.round(viewport.height*l);
var bounds=[viewport.left,viewport.top,viewport.width,viewport.height].join(",");
if(bounds!==nortivoFigureBounds){
  nortivoFigureBounds=bounds;
  n0.style.left=viewport.left+"px";
  n0.style.top=viewport.top+"px";
  n0.style.width=viewport.width+"px";
  n0.style.height=viewport.height+"px";
}
if(n0.width!==width)n0.width=width;
if(n0.height!==height)n0.height=height;
u.setTransform(1,0,0,1,0,0);
u.clearRect(0,0,width,height);
u.setTransform(1,0,0,1,-Math.round(viewport.left*l),-Math.round(viewport.top*l));
u.globalCompositeOperation="lighter";
var i=(o*.5+.5)*s,h=(.5-a*.5)*c,m=n*c*.5*2.75/3.4;`,
    ],
    [
      'Math.min(900,Math.round(2.05*fullSize))',
      'Math.min(nortivoSoftware?850:1400,Math.round(2.05*fullSize))',
    ],
    [
      'v===3?Le(e,i,h,d,m):',
      'v===3?Le(e,i,h,d,m,s):',
    ],
    [
      'function Le(e,t,o,a,fullSize){',
      'function Le(e,t,o,a,fullSize,sceneWidth){',
    ],
    [
      'var c=F0/n0.width;',
      'var c=F0/sceneWidth;',
    ],
    [
      'Math.min(1.5,window.devicePixelRatio||1),1600000)',
      'Math.min(nortivoSoftware?1:1.6,window.devicePixelRatio||1),nortivoSoftware?630000:2050000)',
    ],
    [
      'var nortivoHomeFrames=createHomeFrameLoop(re,function(){return !u0||window.__clock!=null});',
      `${homeFigureViewport.toString()}
${createHomeSceneCadence.toString()}
var nortivoSceneCadence=createHomeSceneCadence(nortivoConserveParticles);
var nortivoLightFigure=false,nortivoFigurePaint=-Infinity,nortivoFigureBounds="",nortivoReducedRetry=null;
var nortivoHomeFrames=createHomeFrameLoop(nortivoPaintScene,function(){return !u0||window.__clock!=null});
function nortivoPaintScene(time){
  if (window.__clock!=null) { re(time,0); return }
  var scrolling=time-nortivoLastScroll<170;
  var gap=nortivoSceneCadence.frame(time,scrolling||u0,!u0&&time-Et<j*1000);
  if (gap===null) {
    if (u0&&nortivoReducedRetry===null) nortivoReducedRetry=setTimeout(function(){
      nortivoReducedRetry=null;
      nortivoHomeFrames.invalidate();
    },45);
    return;
  }
  clearTimeout(nortivoReducedRetry);
  nortivoReducedRetry=null;
  nortivoLightFigure=scrolling&&nortivoSceneCadence.limited(time);
  re(time,gap);
}`,
    ],
    [
      'Ht=0,nortivoHomeFrames.visibilityChanged(),nortivoCopyFrames.visibilityChanged()',
      'Ht=0,nortivoSceneCadence.reset(),nortivoHomeFrames.visibilityChanged(),nortivoCopyFrames.visibilityChanged()',
    ],
    [
      'u0=event.matches;\n  e0=null;',
      'u0=event.matches;\n  nortivoSceneCadence.reset();\n  e0=null;',
    ],
    [
      'function re(e){window.__clock!=null',
      'function re(e,displayGap){window.__clock!=null',
    ],
    [
      'fe=e-Ht;Ht=e;f0=nortivoParticleBudget.update(fe,!et&&!u0&&window.__clock==null);r.uniform1f(O.uGain,Math.min(5,.3*16e5/f0)*(T0?.2:1))',
      'fe=displayGap;Ht=e;f0=nortivoParticleBudget.update(fe,!et&&!u0&&window.__clock==null);var drawCount=nortivoScrolling?Math.min(f0,nortivoLimits.scrolling):f0;r.uniform1f(O.uGain,Math.min(5,.3*16e5/drawCount)*(T0?.2:1))',
    ],
    [
      'et||r.drawArrays(r.POINTS,0,f0),(et||f0<Y-U0)&&r.drawArrays(r.POINTS,Y-U0,U0)',
      'et||r.drawArrays(r.POINTS,0,Math.min(drawCount,Y-U0)),r.drawArrays(r.POINTS,Y-U0,U0)',
    ],
    [
      '  nortivoFigureVisible=true;',
      `  // Keep the last detailed composition visible between scroll paints.
  if(nortivoFigureVisible&&nortivoScrolling&&e-nortivoFigurePaint<.085)return;
  nortivoFigurePaint=e;
  nortivoFigureVisible=true;`,
    ],
    [
      'nortivoStrands=nortivoScrolling?Math.ceil(f.length/4)',
      'nortivoStrands=nortivoLightFigure?Math.ceil(f.length/2)',
    ],
    [
      'nortivoStrandGain=nortivoScrolling?',
      'nortivoStrandGain=nortivoLightFigure?',
    ],
    [
      'trailStep=nortivoScrolling?',
      'trailStep=nortivoLightFigure?',
    ],
    [
      'if(nortivoScrolling&&index>=3)',
      'if(nortivoLightFigure&&index>=5)',
    ],
    [
      'C*(nortivoScrolling?1.55:1)',
      'C*(nortivoLightFigure?1.22:1)',
    ],
  ];
  for (const [needle, replacement] of replacements) source = replaceRequired(source, needle, replacement);
  const renderer = trimHomeScrollWork(budgetHomeRuntime(distributeHomeRendering(reuseHomeArtworkGeometry(source))));
  return useHomepageParticleChapters(followHomepageChapterOrder(renderer));
}

function markHomeRailLocation(links, hash) {
  for (const link of links) {
    const current = link.hash === hash;
    link.classList.toggle('on', current);
    if (current) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}

function followStaticHomeRail() {
  const links = document.querySelectorAll('.rail a');
  const sections = Array.from(document.querySelectorAll('section[data-shape]'));
  let frame = 0;
  let current;
  function update() {
    frame = 0;
    const center = window.innerHeight / 2;
    const section = sections.find(element => element.getBoundingClientRect().bottom > center) || sections.at(-1);
    if (section && section !== current) {
      current = section;
      markHomeRailLocation(links, '#' + section.id);
    }
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(update);
  }
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  update();
}

export function followHomepageChapterOrder(source) {
  if (source.includes('v0[n][2],f=v0[f][2]')) return source;
  // Interpolate between adjacent chapters. Their artwork IDs can be in any order.
  const timedJump = [
    ',a=u0?1:1-Math.pow(.91,step);E0+=(o[1]-E0)*(u0?1:1-Math.pow(.88,step)),',
    '!e0&&Math.abs(o[0]-t0)>1.15&&!u0&&(e0={a:Math.round(t0),b:Math.round(o[0]),t0:e});',
    'var n,f,l;if(e0){var s=Math.min(1,(e-e0.t0)/1500);e0.fixed||(e0.b=Math.round(o[0])),',
    'n=e0.a,f=e0.b,l=s,s>=1&&(t0=o[0],e0=null,n=Math.min(6,Math.floor(t0)),f=n+1,l=t0-n)}',
    'else t0+=(o[0]-t0)*a,Math.abs(o[0]-t0)<5e-4&&(t0=o[0]),n=Math.min(6,Math.floor(t0)),f=n+1,l=t0-n;',
  ].join('');
  const anchorJump = [
    `document.addEventListener("click",function(e){var t=e.target.closest&&e.target.closest('a[href^="#"]');`,
    'if(!(!t||u0)){var o=document.getElementById(t.getAttribute("href").slice(1));',
    'if(!(!o||!o.hasAttribute("data-shape"))){var a=+o.getAttribute("data-shape"),',
    'n=Math.round(t0);e0&&(n=e0.b),a!==n&&(e0={a:n,b:a,t0:performance.now(),fixed:!0},nortivoHomeFrames.invalidate())}}});',
  ].join('');
  const replacements = [
    ['var s=v0[n][2],c=v0[n+1]?v0[n+1][2]:s,i=', 'var i='],
    ['o=s+(c-s)*i,a=n===0', 'o=n+(v0[n+1]?i:0),a=n===0'],
    ['return[Math.min(7,o),a]', 'return[o,a]'],
    // Both canvases follow the same scroll position, including anchors, history and trackpad reversals.
    [timedJump, ';t0=o[0];E0=o[1];var n=Math.floor(t0),f=Math.min(n+1,v0.length-1),l=t0-n;'],
    ['n===f&&(l=0);function c(se)', 'n=v0[n][2],f=v0[f][2],n===f&&(l=0);function c(se)'],
    [anchorJump, ''],
    ['var e0=null,E0=0', 'var E0=0'],
    ['||e0!==null||', '||'],
    ['var settled=!e0&&', 'var settled='],
    ['  e0=null;\n  nortivoScrollTop=null;', '  nortivoScrollTop=null;'],
    [
      'if(!r){document.documentElement.classList.add("no-gl","is-live");return}',
      `${markHomeRailLocation.toString()}
${followStaticHomeRail.toString()}
if(!r){document.documentElement.classList.add("no-gl","is-live");followStaticHomeRail();return}`,
    ],
    [
      'for(var nt=0;nt<wt.length;nt++)wt[nt].classList.toggle("on",wt[nt].getAttribute("href")===Ie[at])',
      'markHomeRailLocation(wt,Ie[at]);',
    ],
    ['t0<6.999', 't0<v0.length-1.001'],
    ['prepareHomePlanetNearSection(document.getElementById("crypto")', 'prepareHomePlanetNearSection(document.querySelector("section#crypto")'],
  ];
  for (const [needle, replacement] of replacements) source = replaceRequired(source, needle, replacement);
  return source;
}

export function homeChapterDetailOpacity(weight) {
  // The particle cloud carries the middle of the morph. Only the nearer chapter has crisp detail.
  const amount = Math.min(1, Math.max(0, (weight - 0.5) * 2));
  return amount * amount * (3 - 2 * amount);
}

export function useHomepageParticleChapters(source) {
  if (source.includes('function paintHomeToolOrbits(')) return source;
  const replacements = [
    [
      'function nortivoQueueFigure(time,weights,x,y,size){\n  if(u0||window.__clock!=null){',
      `${homeChapterDetailOpacity.toString()}
var nortivoFigureShape=-1,nortivoFigureOpacity=-1;
function nortivoQueueFigure(time,weights,x,y,size){
  var shape=weights.findIndex(function(weight){return weight>.5});
  var opacity=shape<0?0:homeChapterDetailOpacity(weights[shape]);
  if(opacity!==nortivoFigureOpacity){
    nortivoFigureOpacity=opacity;
    n0.style.setProperty("--figure-opacity",String(opacity));
  }
  var changed=shape!==nortivoFigureShape;
  weights.fill(0);
  if(shape>=0)weights[shape]=1;
  if(changed){
    // Replace (or clear) the old artwork before the next composite, even under the slow-frame budget.
    nortivoFigureShape=shape;
    nortivoFigurePaint=-Infinity;
  }
  if(changed||u0||window.__clock!=null){`,
    ],
    [
      'var Mt=[gt(de()),null,gt(be()),gt(pe([2,2,5,4,5,4]))];',
      `${buildHomeChapterGeometry.toString()}
${paintHomeToolOrbits.toString()}
var Mt,nortivoToolFigure;`,
    ],
    [
      'function loadHomeCryptoFigure(){',
      `var nortivoChapterGeometry=buildHomeChapterGeometry(K0);
Mt=[gt(nortivoChapterGeometry.markets),null,gt(be()),gt(nortivoChapterGeometry.tools)];
nortivoToolFigure=Me(
  nortivoChapterGeometry.tools.n.map(function(node,index){
    return [node[0],node[1],index<2?1.64:0,index*2.39996];
  }),
  nortivoChapterGeometry.tools.e.map(function(edge){
    var trunk=edge[1]===1;
    return [edge[0],edge[1],-edge[2],trunk?64:22,trunk?.072:.023,trunk?2:1];
  })
);
function loadHomeCryptoFigure(){`,
    ],
    ['if(n<.6){for(;v<o.el.length', 'if(n<(o.segmentShare??.6)){for(;v<o.el.length'],
    [
      'v===1?Ee(e,i,h,d*.84):v===2?Ae(Re,e,i,h,d*.98,.3):v===3?Le(e,i,h,d,m,s):v===4?we(e,i,h,d):ye(e,i,h,d)',
      `if(v===1) we(e,i,h,d);
else if(v===4){
  Ae(nortivoToolFigure,e,i,h,d,.17);
  paintHomeToolOrbits(u,nortivoToolFigure.screen,d,e,$,H);
}else if(v===2) Ae(Re,e,i,h,d*.98,.3);
else if(v===3) Le(e,i,h,d,m,s);
else ye(e,i,h,d);`,
    ],
    [
      '["208,190,255","172,144,255","132,104,255"]',
      '["226,236,252","215,230,255","190,215,255"]',
    ],
    // Keep short portrait chapters clear of their wrap-prone descriptions and actions.
    [
      'E.push(M*g[T]*(T===0?.86:1),x,0)',
      'E.push(M*g[T]*(T===0?.86:1),x+(h&&(T===4||T===1)?Math.max(0,Math.min(.26,(750-h0)/430)):0),0)',
    ],
    // Match the aligned 2D figure at rest. Shared particles keep their volume
    // and drift between scenes, then yield the brightest detail to the foreground.
    ['float w=0.0,w0=0.0,', 'float w=0.0,w0=0.0,chapter=0.0,'],
    ['vec3 g1=rot(a1,uRot[1]);', 'chapter+=w; vec3 g1=mix(a1,rot(a1,uRot[1]),amb);'],
    ['p+=w*(rot(a4,uRot[4])', 'chapter+=w; p+=w*(mix(a4,rot(a4,uRot[4]),amb)'],
    ['p.xy+=uPtr*0.06*(p.z+0.6)*(1.0-wh*(1.0-amb));',
      'p.xy+=uPtr*0.06*(p.z+0.6)*(1.0-max(wh,chapter)*(1.0-amb));'],
    ['*(1.0-(1.0-amb)*(1.0-wh));', '*mix(max(wh,chapter*(0.018+0.80*burst)),1.0,amb);'],
    [
      'var jt=[[1,1,1],[.8,.7,1],[1,.82,.56],[1,.9,.78],',
      'var jt=[[1,1,1],[.90,.94,1],[1,.82,.56],[1,.9,.78],',
    ],
    [
      ',\nprepareHomePlanetNearSection(document.getElementById("filing-analyzer")||document.getElementById("hedge-fund-data"),_e,function(){return G!==null})',
      '',
    ],
  ];
  for (const [needle, replacement] of replacements) source = replaceRequired(source, needle, replacement);
  return source;
}

function trimHomeScrollWork(source) {
  const replacements = [
    [
      'var nortivoPaintGlow=createHomeGlowPainter(u);',
      `${createHomeRayPainter.toString()}
${createHomeWindowPainter.toString()}
var nortivoPaintGlow=createHomeGlowPainter(u),nortivoPaintRay=createHomeRayPainter(u),nortivoWindows=createHomeWindowPainter(u);`,
    ],
    [
      'p=e+Math.cos(m)*v,d=t+Math.sin(m)*v,b=u.createLinearGradient(e,t,p,d);b.addColorStop(0,"rgba(255,255,255,"+(.85*l*$).toFixed(3)+")"),b.addColorStop(.3,"rgba("+z[1]+","+(.3*l*$).toFixed(3)+")"),b.addColorStop(1,"rgba("+z[2]+",0)"),u.strokeStyle=b,u.lineWidth=(a?1:.7)*H,u.beginPath(),u.moveTo(e,t),u.lineTo(p,d),u.stroke()',
      'p=(a?1:.7)*H;nortivoPaintRay(e,t,m,v,p,l*$,z)',
    ],
    [
      'function ye(e,t,o,a){var n=',
      'function ye(e,t,o,a){nortivoWindows.begin();var n=',
    ],
    [
      'x<0||(u.fillStyle="rgba("+z[0]+","+($*(.35+.45*(.5+.5*Math.sin(e*.5+x)))).toFixed(3)+")",u.fillRect(i+M*p+p*.3,v+b*d+d*.28,p*.4,d*.36))',
      'if(x>=0)nortivoWindows.add(i+M*p+p*.3,v+b*d+d*.28,p*.4,d*.36,.35+.45*(.5+.5*Math.sin(e*.5+x)))',
    ],
    [
      '}}),At(t-1.06*a,n,t+1.06*a,n,0,J0.st',
      '}}),nortivoWindows.draw(z[0],$),At(t-1.06*a,n,t+1.06*a,n,0,J0.st',
    ],
    [
      'if(nortivoFigureVisible&&nortivoScrolling&&e-nortivoFigurePaint<(nortivoLightFigure?.08:.045))return;',
      'if(nortivoFigureVisible&&nortivoScrolling&&e-nortivoFigurePaint<(nortivoLightFigure?.105:.077))return;',
    ],
    [
      's.width!==f&&(s.width=s.height=f,l.viewport(0,0,f,f)),l.uniform1f',
      `var planetResize=s.width!==f;
if(planetResize){s.width=s.height=f;l.viewport(0,0,f,f)}
if(planetResize||G.painted===undefined||e-G.painted>=(nortivoScrolling?.15:.05)){
G.painted=e;
l.uniform1f`,
    ],
    [
      'l.disable(l.SCISSOR_TEST);var c=F0/sceneWidth;',
      'l.disable(l.SCISSOR_TEST);\n}\nvar c=F0/sceneWidth;',
    ],
    [
      'p0=homeSurfaceScale(F0,h0,Math.min(nortivoSoftware?1:1.6,window.devicePixelRatio||1),nortivoSoftware?630000:2050000),nortivoResizeScene(Math.round(F0*p0),Math.round(h0*p0)),$0()}',
      `nortivoSetSceneDensity(),$0()}
function nortivoSetSceneDensity(){
  var budget=nortivoSoftware?630000:2050000;
  if(nortivoBackgroundConstrained) budget=nortivoSoftware?350000:780000;
  p0=homeSurfaceScale(F0,h0,Math.min(nortivoSoftware?1:1.6,window.devicePixelRatio||1),budget);
  nortivoResizeScene(Math.round(F0*p0),Math.round(h0*p0));
}`,
    ],
    [
      'nortivoIdleFrame=null,nortivoFigureViewport=null;',
      'nortivoIdleFrame=null,nortivoFigureViewport=null,nortivoBackgroundConstrained=false;',
    ],
    [
      '  re(time,gap,target);',
      `  var constrained=nortivoBackgroundConstrained;
  if(scrolling&&nortivoSceneCadence.limited(time)) constrained=true;
  if(settled&&time-nortivoLastScroll>=750) constrained=false;
  if(constrained!==nortivoBackgroundConstrained){
    // Resize only when entering pressure or returning to a settled scene.
    // The independent figure surface keeps its existing pixel budget.
    nortivoBackgroundConstrained=constrained;
    nortivoSetSceneDensity();
  }
  re(time,gap,target);`,
    ],
  ];
  for (const [needle, replacement] of replacements) source = replaceRequired(source, needle, replacement);
  return source;
}

function budgetHomeRuntime(source) {
  const replacements = [
    [
      'x0.sign&&(window.requestIdleCallback||function(e){window.setTimeout(e,1500)})(function(){A0.src=x0.sign,A0.decode&&A0.decode().catch(function(){})},{timeout:4e3});',
      `function loadHomeCryptoFigure(){
  if(A0.src||!x0.sign)return;
  A0.src=x0.sign;
  A0.decode?.().catch(function(){});
}`,
    ],
    [
      'var b=t[5];if(b>.01&&A0.complete',
      'var b=t[5];if(b>.01)loadHomeCryptoFigure();if(b>.01&&A0.complete',
    ],
    [
      'var nortivoOrbit=createHomeOrbitGeometry(D0.k,D0.e);',
      `var nortivoOrbit=createHomeOrbitGeometry(D0.k,D0.e);
${createHomeOrbitStrokes.toString()}
var nortivoOrbitStrokes=createHomeOrbitStrokes(u);`,
    ],
    [
      'var v=nortivoOrbit.projectedNodes;',
      'var v=nortivoOrbit.projectedNodes;nortivoOrbitStrokes.begin(z[0],.55*H,$);',
    ],
    [
      'for(u.strokeStyle="rgba("+z[0]+","+Math.min(1,$*C*(nortivoLightFigure?1.22:1)*(.4+.6*(.5+.5*Math.cos(a0)))).toFixed(3)+")",u.beginPath(),g=0;g<=10;g++){var b0=nortivoOrbit.wave[g]*K;g?u.lineTo(x[g][0]+Q*b0,x[g][1]+i0*b0):u.moveTo(x[0][0],x[0][1])}u.stroke()',
      'nortivoOrbitStrokes.add(x,nortivoOrbit.wave,K,Q,i0,C*(nortivoLightFigure?1.22:1)*(.4+.6*(.5+.5*Math.cos(a0))),index)',
    ],
    [
      'D0.k.forEach(function(p,d){var b=Math.max(0,Math.min(1,(v[d][2]+.55)/.9));',
      'nortivoOrbitStrokes.draw();D0.k.forEach(function(p,d){var b=Math.max(0,Math.min(1,(v[d][2]+.55)/.9));',
    ],
    [
      'var viewport=homeFigureViewport(F0,h0,centerX,centerY,size,window.devicePixelRatio,nortivoSoftware);',
      `var nextViewport=homeFigureViewport(F0,h0,centerX,centerY,size,window.devicePixelRatio,nortivoSoftware);
var viewport=keepHomeFigureViewport(nortivoFigureViewport,nextViewport,F0,h0,window.devicePixelRatio,nortivoSoftware);
nortivoFigureViewport=viewport;`,
    ],
    [
      '  n0.style.left=viewport.left+"px";\n  n0.style.top=viewport.top+"px";',
      '  n0.style.translate=viewport.left+"px "+viewport.top+"px";',
    ],
    [
      '  if(nortivoFigureVisible&&nortivoScrolling&&e-nortivoFigurePaint<.085)return;',
      '  if(nortivoFigureVisible&&nortivoScrolling&&e-nortivoFigurePaint<(nortivoLightFigure?.08:.045))return;',
    ],
    [
      'function Pt(){F0=I.clientWidth,h0=I.clientHeight,',
      'function Pt(){nortivoFigureViewport=null;F0=I.clientWidth,h0=I.clientHeight,',
    ],
    [
      'nortivoHomeFrames.start(),\nprepareHomePlanetNearSection',
      `nortivoSceneReady=true,nortivoHomeFrames.invalidate(),
prepareHomePlanetNearSection(document.getElementById("crypto"),loadHomeCryptoFigure,function(){return Boolean(A0.src)}),
prepareHomePlanetNearSection`,
    ],
    [
      'nortivoScrollTop=null,nortivoHomeFrames.invalidate(),nortivoCopyFrames.invalidate()',
      'nortivoScrollTop=null,nortivoHomeFrames.invalidate()',
    ],
    [
      'nortivoSceneCadence.reset(),nortivoHomeFrames.visibilityChanged(),nortivoCopyFrames.visibilityChanged()',
      'nortivoSceneCadence.reset(),clearTimeout(nortivoIdleFrame),nortivoHomeFrames.visibilityChanged()',
    ],
    [
      'if(u0)return;Z0[0]=e.clientX/innerWidth*2-1,Z0[1]=-(e.clientY/innerHeight*2-1)',
      'if(u0||e.pointerType==="touch")return;Z0[0]=e.clientX/innerWidth*2-1,Z0[1]=-(e.clientY/innerHeight*2-1),nortivoLastInput=performance.now(),nortivoHomeFrames.invalidate()',
    ],
    [
      'var nortivoCopyFrames=createHomeFrameLoop(nortivoUpdateCopy,function(){return false});\nnortivoCopyFrames.start();',
      'var nortivoSceneReady=false,nortivoLastInput=-Infinity,nortivoIdleFrame=null,nortivoFigureViewport=null;',
    ],
    [
      'var nortivoHomeFrames=createHomeFrameLoop(nortivoPaintScene,function(){return !u0||window.__clock!=null});',
      `${keepHomeFigureViewport.toString()}
function nortivoNeedsContinuousFrames(time){
  return nortivoSceneReady&&(window.__clock!=null||(!u0&&(
    time-Et<j*1000||time-nortivoLastInput<1600||e0!==null||nortivoPendingFigure!==null
  )));
}
function nortivoRenderFrame(time){
  clearTimeout(nortivoIdleFrame);
  nortivoUpdateCopy();
  if(!nortivoSceneReady)return;
  nortivoPaintScene(time);
  if(!u0&&t0<6.999&&!nortivoNeedsContinuousFrames(time)){
    // Keep a quiet ambient drift without a full-speed idle draw loop.
    nortivoIdleFrame=setTimeout(function(){
      nortivoSceneCadence.resumeFrameClock();
      nortivoHomeFrames.invalidate();
    },120);
  }
}
var nortivoHomeFrames=createHomeFrameLoop(nortivoRenderFrame,nortivoNeedsContinuousFrames);
nortivoHomeFrames.start();`,
    ],
    [
      'nortivoLastScroll=performance.now();\n  nortivoCopyFrames.invalidate();',
      'nortivoLastInput=nortivoLastScroll=performance.now();',
    ],
    [
      'nortivoScrollTop=null; Jt=[];\n  nortivoCopyFrames.invalidate();',
      'nortivoScrollTop=null; Jt=[];',
    ],
    [
      'fixed:!0})}}});var Ft=',
      'fixed:!0},nortivoHomeFrames.invalidate())}}});var Ft=',
    ],
    [
      'function re(e,displayGap){',
      'function re(e,displayGap,target){',
    ],
    [
      'var t=(e-Et)/1e3,o=Oe(),',
      'var t=(e-Et)/1e3,o=target||Oe(),',
    ],
    [
      '  var figureWaiting=nortivoPendingFigure!==null;\n  re(time,gap);',
      `  var target=Oe(),figureWaiting=nortivoPendingFigure!==null;
  var settled=!e0&&Math.abs(target[0]-t0)<.001&&Math.abs(target[1]-E0)<.002&&
    Math.abs(Z0[0]-D[0])<.002&&Math.abs(Z0[1]-D[1])<.002;
  // The long record section holds the same mark as the copy scrolls past.
  // Keep its drift, but give the browser those frames when composition is steady.
  if(!u0&&time-Et>=j*1000&&settled&&time-Ht<110){
    nortivoFlushFigure();
    return;
  }
  re(time,gap,target);`,
    ],
    [
      'ct){var L=Math.max(8,Math.round(w*h0*p0));if(Math.abs(L-st)>1){st=L;var a0=document.createElement("canvas");a0.height=L,a0.width=Math.max(8,Math.round(L*q0));var K=a0.getContext("2d");K.imageSmoothingQuality="high",K.drawImage(ct,0,0,a0.width,a0.height),O0||(O0=r.createTexture()),r.bindTexture(r.TEXTURE_2D,O0),r.texImage2D(r.TEXTURE_2D,0,r.RGBA,r.RGBA,r.UNSIGNED_BYTE,a0)',
      'ct&&!O0){O0=r.createTexture();r.bindTexture(r.TEXTURE_2D,O0),r.texImage2D(r.TEXTURE_2D,0,r.RGBA,r.RGBA,r.UNSIGNED_BYTE,ct)',
    ],
    [
      'r.texParameteri(r.TEXTURE_2D,r.TEXTURE_WRAP_T,r.CLAMP_TO_EDGE)}}if(_>.003&&O0){',
      'r.texParameteri(r.TEXTURE_2D,r.TEXTURE_WRAP_T,r.CLAMP_TO_EDGE)}if(_>.003&&O0){',
    ],
    [
      'y0=st/(h0*p0)',
      'y0=Math.max(8,Math.round(w*h0*p0))/(h0*p0)',
    ],
    [
      'O0=null,st=0,ct=null',
      'O0=null,ct=null',
    ],
  ];
  for (const [needle, replacement] of replacements) source = replaceRequired(source, needle, replacement);
  return source;
}

function distributeHomeRendering(source) {
  const replacements = [
    [
      'function At(e,t,o,a,n,f,l,s,c,i,h){',
      'var nortivoTrailHead=[0,0],nortivoTrailTail=[0,0];\nfunction At(e,t,o,a,n,f,l,s,c,i,h){',
    ],
    [
      'function C(_){var L=1-_;return[L*L*L*e+3*L*L*_*g+3*L*_*_*T+_*_*_*o,L*L*L*t+3*L*L*_*E+3*L*_*_*P+_*_*_*a]}',
      'function C(_,position){var L=1-_;position[0]=L*L*L*e+3*L*L*_*g+3*L*_*_*T+_*_*_*o;position[1]=L*L*L*t+3*L*L*_*E+3*L*_*_*P+_*_*_*a;return position}',
    ],
    [
      'var q=C(W?1-i0:i0),V=C(W?1-S:S);',
      'var q=C(W?1-i0:i0,nortivoTrailHead),V=C(W?1-S:S,nortivoTrailTail);',
    ],
    [
      'var d0=C(W?1-R:R);',
      'var d0=C(W?1-R:R,nortivoTrailHead);',
    ],
    [
      'function Ae(e,t,o,a,n,f){var l=e.k.map(function(s,c){var i=s[2]?.012:.02;return[o+(s[0]+Math.sin(t*.42+s[3]*2)*i)*n,a-(s[1]+Math.cos(t*.36+s[3]*3)*i)*n]});',
      `function Ae(e,t,o,a,n,f){
var l=e.screen||(e.screen=e.k.map(function(){return [0,0]}));
for(var index=0;index<e.k.length;index++){
  var s=e.k[index],i=s[2]?.012:.02;
  l[index][0]=o+(s[0]+Math.sin(t*.42+s[3]*2)*i)*n;
  l[index][1]=a-(s[1]+Math.cos(t*.36+s[3]*3)*i)*n;
}`,
    ],
    [
      'attribute vec2 aFa,aFb; attribute vec4 aR;',
      'attribute vec2 aFa; attribute vec4 aR;',
    ],
    [
      'float fe=0.0; float fw=1.0;',
      'float fw=1.0;',
    ],
    [
      'mix(aFa,aFb,fe)/10000.0',
      'aFa/10000.0',
    ],
    [
      ',fb:r.getAttribLocation(r0,"aFb")',
      '',
    ],
    [
      'var Be=0,oe=Math.floor(Be*V0)%V0,Ue=(oe+1)%V0,ne=w0.fa,ie=w0.fb;r.bindBuffer(r.ARRAY_BUFFER,dt[oe]),r.enableVertexAttribArray(ne),r.vertexAttribPointer(ne,2,r.SHORT,!1,0,0),r.bindBuffer(r.ARRAY_BUFFER,dt[Ue]),r.enableVertexAttribArray(ie),r.vertexAttribPointer(ie,2,r.SHORT,!1,0,0)',
      'var ne=w0.fa;r.bindBuffer(r.ARRAY_BUFFER,dt[0]),r.enableVertexAttribArray(ne),r.vertexAttribPointer(ne,2,r.SHORT,!1,0,0)',
    ],
    [
      'function Le(e,t,o,a,fullSize,sceneWidth){',
      `${homePlanetRows.toString()}
function Le(e,t,o,a,fullSize,sceneWidth){`,
    ],
    [
      'l.uniform2f(G.u.tilt,.24,-.4+D[1]*.04),l.clearColor(0,0,0,0),l.clear(l.COLOR_BUFFER_BIT),l.drawArrays(l.TRIANGLE_STRIP,0,4);',
      `l.uniform2f(G.u.tilt,.24,-.4+D[1]*.04);
var rows=homePlanetRows(f,.24,-.4+D[1]*.04);
l.clearColor(0,0,0,0);
l.clear(l.COLOR_BUFFER_BIT);
l.enable(l.SCISSOR_TEST);
l.scissor(0,rows[0],f,rows[1]);
l.drawArrays(l.TRIANGLE_STRIP,0,4);
l.disable(l.SCISSOR_TEST);`,
    ],
    [
      'function nortivoPaintScene(time){',
      `var nortivoPendingFigure=null;
function nortivoQueueFigure(time,weights,x,y,size){
  if(u0||window.__clock!=null){
    nortivoPendingFigure=null;
    Te(time,weights,x,y,size,1);
  }else{
    nortivoPendingFigure=[time,weights,x,y,size,1];
  }
}
function nortivoFlushFigure(){
  var figure=nortivoPendingFigure;
  nortivoPendingFigure=null;
  if(figure) Te.apply(null,figure);
}
function nortivoPaintScene(time){`,
    ],
    [
      'if (gap===null) {\n    if (u0',
      'if (gap===null) {\n    nortivoFlushFigure();\n    if (u0',
    ],
    [
      '  re(time,gap);',
      `  // Give the high-resolution figure its own frame when WebGL is waiting.
  // Consecutive WebGL paints still include the latest figure instead of
  // holding it until the introductory animation ends.
  var figureWaiting=nortivoPendingFigure!==null;
  re(time,gap);
  if(figureWaiting)nortivoFlushFigure();`,
    ],
    [
      'Te(u0?4:t,[0,c(1),c(2),c(3),c(4),c(5),c(6)],F,A,b,1)}',
      'nortivoQueueFigure(u0?4:t,[0,c(1),c(2),c(3),c(4),c(5),c(6)],F,A,b)}',
    ],
    [
      'Ht=0,nortivoSceneCadence.reset(),nortivoHomeFrames.visibilityChanged()',
      'Ht=0,nortivoPendingFigure=null,nortivoSceneCadence.reset(),nortivoHomeFrames.visibilityChanged()',
    ],
    [
      'u0=event.matches;\n  nortivoSceneCadence.reset();',
      'u0=event.matches;\n  nortivoPendingFigure=null;\n  nortivoSceneCadence.reset();',
    ],
  ];
  for (const [needle, replacement] of replacements) source = replaceRequired(source, needle, replacement);
  return source;
}

function reuseHomeArtworkGeometry(source) {
  const replacements = [
    [
      'function Ee(e,t,o,a){',
      `${createHomeOrbitGeometry.toString()}
// Geometry is stable. The globe still projects every point as it rotates.
var nortivoOrbit=createHomeOrbitGeometry(D0.k,D0.e);
function Ee(e,t,o,a){`,
    ],
    [
      'function h(p,d,b){var M=p*l+b*s,x=-p*s+b*l,g=d*c-x*i,E=d*i+x*c,T=1/(1-E*.14);return[t+M*a*T,o-g*a*T,E]}',
      'function h(p,d,b,out){var M=p*l+b*s,x=-p*s+b*l,g=d*c-x*i,E=d*i+x*c,T=1/(1-E*.14);out[0]=t+M*a*T;out[1]=o-g*a*T;out[2]=E}',
    ],
    [
      'var v=D0.k.map(function(p){return h(p[0],p[1],p[2])});D0.e.forEach(function(p,d){var b=D0.k[p.a],M=D0.k[p.b],x=[],g,E=0;for(g=0;g<=10;g++){var T=g/10,P=b[0]*(1-T)+M[0]*T,F=b[1]*(1-T)+M[1]*T,A=b[2]*(1-T)+M[2]*T,w=(1+.05*Math.sin(3.14159*T))/Math.sqrt(P*P+F*F+A*A),U=h(P*w,F*w,A*w);x.push(U),E+=U[2]/11}',
      `var v=nortivoOrbit.projectedNodes;
D0.k.forEach(function(p,index){h(p[0],p[1],p[2],v[index])});
D0.e.forEach(function(p,d){
  var path=nortivoOrbit.paths[d],x=path.projected,g,E=0;
  for(g=0;g<=10;g++){
    var sample=path.samples[g],out=x[g];
    h(sample[0],sample[1],sample[2],out);
    E+=out[2]/11;
  }`,
    ],
    [
      'var b0=Math.sin(3.14159*g/10)*K;',
      'var b0=nortivoOrbit.wave[g]*K;',
    ],
    [
      'function _e(){var e=document.createElement("canvas")',
      `${prepareHomePlanetNearSection.toString()}
function _e(){var e=document.createElement("canvas")`,
    ],
    [
      'document.documentElement.classList.add("is-live"),nortivoHomeFrames.start()',
      `document.documentElement.classList.add("is-live"),nortivoHomeFrames.start(),
prepareHomePlanetNearSection(document.getElementById("filing-analyzer")||document.getElementById("hedge-fund-data"),_e,function(){return G!==null})`,
    ],
  ];
  for (const [needle, replacement] of replacements) source = replaceRequired(source, needle, replacement);
  return source;
}
