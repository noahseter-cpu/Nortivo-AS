export function createCanvasSceneFrames(draw, animate) {
  let inView = true;
  let frame = 0;
  let timer = 0;
  let scrollingUntil = 0;
  let lastDraw = null;
  let previous = null;

  function invalidate() {
    if (!inView || document.hidden || frame || timer) return;
    const now = performance.now();
    const wait = now < scrollingUntil && lastDraw !== null ? lastDraw + 90 - now : 0;
    if (wait > 0) {
      timer = setTimeout(() => {
        timer = 0;
        invalidate();
      }, wait);
      return;
    }

    frame = requestAnimationFrame(time => {
      frame = 0;
      if (!inView || document.hidden) return;
      const elapsed = previous === null ? 0 : Math.min(100, time - previous);
      previous = time;
      lastDraw = time;
      draw(time, elapsed);
      if (animate()) invalidate();
      else previous = null;
    });
  }

  function stop() {
    if (frame) cancelAnimationFrame(frame);
    if (timer) clearTimeout(timer);
    frame = timer = 0;
    previous = null;
    lastDraw = null;
    scrollingUntil = 0;
  }

  // Keep the visible composition alive at a capped cadence during native scroll.
  // New scroll events must not postpone an already scheduled visible update.
  window.addEventListener('scroll', () => {
    if (!inView || document.hidden || !animate()) return;
    scrollingUntil = performance.now() + 100;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    invalidate();
  }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else invalidate();
  });
  window.addEventListener('pageshow', invalidate);

  return {
    invalidate,
    setVisible(value) {
      inView = value;
      if (inView) invalidate();
      else stop();
    },
  };
}

function canvasSceneScale(width, height, budget) {
  return Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(budget / Math.max(1, width * height)));
}

function canvasGlowSprite(color, edgeColor, middleAlpha) {
  const sprite = document.createElement('canvas');
  const center = 48;
  sprite.width = sprite.height = center * 2;
  const draw = sprite.getContext('2d');
  const gradient = draw.createRadialGradient(center, center, 0, center, center, center);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(.25, 'rgba(' + color + ',' + middleAlpha + ')');
  gradient.addColorStop(1, 'rgba(' + edgeColor + ',0)');
  draw.fillStyle = gradient;
  draw.fillRect(0, 0, sprite.width, sprite.height);
  return sprite;
}

function canvasSparkSprite() {
  const sprite = document.createElement('canvas');
  const center = 48;
  sprite.width = sprite.height = center * 2;
  const draw = sprite.getContext('2d');
  draw.lineWidth = 2;
  for (const [x, y] of [[4, 0], [0, 2], [-4, 0], [0, -2]]) {
    const tipX = center + x * 10;
    const tipY = center + y * 10;
    const gradient = draw.createLinearGradient(center, center, tipX, tipY);
    gradient.addColorStop(0, 'rgba(255,255,255,.85)');
    gradient.addColorStop(.3, 'rgba(215,230,255,.3)');
    gradient.addColorStop(1, 'rgba(200,220,255,0)');
    draw.strokeStyle = gradient;
    draw.beginPath();
    draw.moveTo(center, center);
    draw.lineTo(tipX, tipY);
    draw.stroke();
  }
  return sprite;
}

export function canvasNearbyDistance(x, y, limit) {
  // Repulsion only uses distances inside this radius. Reject far pairs before
  // the square root while keeping the exact force and pair-processing order.
  return Math.abs(x) < limit && Math.abs(y) < limit ? Math.hypot(x, y) || 1 : limit;
}

export function cachedCanvasOrbit(strand, x, y, radiusX, radiusY, cosine, sine) {
  if (typeof Path2D !== 'function') return null;
  const cached = strand.canvasOrbit;
  if (cached && cached.x === x && cached.y === y && cached.radiusX === radiusX
      && cached.radiusY === radiusY && cached.cosine === cosine && cached.sine === sine) return cached.path;
  const path = new Path2D();
  for (let index = 0; index <= 72; index++) {
    const angle = index / 72 * (Math.PI * 2);
    const horizontal = radiusX * Math.cos(angle), vertical = radiusY * Math.sin(angle);
    const px = x + horizontal * cosine - vertical * sine;
    const py = y + horizontal * sine + vertical * cosine;
    if (index) path.lineTo(px, py);
    else path.moveTo(px, py);
  }
  strand.canvasOrbit = { x, y, radiusX, radiusY, cosine, sine, path };
  return path;
}

function patchMap(source, edits) {
  for (const [search, replacement] of edits) {
    if (!source.includes(search)) throw new Error('The map renderer changed near ' + search.slice(0, 75));
    source = source.replace(search, () => replacement);
  }
  return source;
}

const shared = [createCanvasSceneFrames, canvasSceneScale, canvasGlowSprite].map(fn => fn.toString()).join('\n');

export function optimizeLibraryMap(source) {
  return patchMap(source, [
    ['var O=window.matchMedia("(prefers-reduced-motion: reduce)").matches,vt=3;',
      [shared, canvasNearbyDistance.toString(), canvasSparkSprite.toString(),
        'var libraryMotion=matchMedia("(prefers-reduced-motion: reduce)"),O=libraryMotion.matches,vt=3;',
        'var libraryGlow=canvasGlowSprite("215,230,255","180,210,255",.45),librarySpark=canvasSparkSprite();',
        'W.style.left="0";W.style.top="0";',
      ].join('\n')],
    ['L=Math.hypot(k,M)||1,F=32;if(L<F)', 'F=32,L=canvasNearbyDistance(k,M,F);if(L<F)'],
    ['T=Math.hypot(x,b)||1;T<46', 'T=canvasNearbyDistance(x,b,46);T<46'],
    ['function bt(t,n,i,e){var l=r.createRadialGradient(t,n,0,t,n,i);l.addColorStop(0,"rgba(255,255,255,"+e+")"),l.addColorStop(.25,"rgba(215,230,255,"+e*.45+")"),l.addColorStop(1,"rgba(180,210,255,0)"),r.fillStyle=l,r.fillRect(t-i,n-i,i*2,i*2)}',
      'function bt(t,n,i,e){r.globalAlpha=e;r.drawImage(libraryGlow,t-i,n-i,i*2,i*2);r.globalAlpha=1}'],
    ['var Et=1,it=1,at=0,rt=0,J=0;function Rt(){H=Math.min(window.devicePixelRatio||1,2)*Et,_.width=Math.round(G*H),_.height=Math.round(N*H)}',
      'var Et=1,it=1,at=0,rt=0;function Rt(){H=canvasSceneScale(G,N,1e6)*Et;var w=Math.round(G*H),h=Math.round(N*H);if(_.width!==w)_.width=w;if(_.height!==h)_.height=h}'],
    ['function Ht(t,n,i,e,l,a,h){for(var c=0;c<l;c++){var u=a+c*6.2832/l,p=i*(c%2?2.2:4.6),d=t+Math.cos(u)*p,k=n+Math.sin(u)*p,M=r.createLinearGradient(t,n,d,k);M.addColorStop(0,"rgba(255,255,255,"+(.85*e).toFixed(3)+")"),M.addColorStop(.3,"rgba(215,230,255,"+(.3*e).toFixed(3)+")"),M.addColorStop(1,"rgba(200,220,255,0)"),r.strokeStyle=M,r.lineWidth=h*X,r.beginPath(),r.moveTo(t,n),r.lineTo(d,k),r.stroke()}}',
      'function Ht(t,n,i,e,a){var size=i*11;r.save();r.translate(t,n);r.rotate(a);r.globalAlpha=e;r.drawImage(librarySpark,-size/2,-size/2,size,size);r.restore()}'],
    ['Ht(e.vx,e.vy,u*c,h,4,e.ph+(O?0:n*.1),.7)', 'Ht(e.vx,e.vy,u*c,h,e.ph+(O?0:n*.1))'],
    ['e<8&&(e=8),W.style.width=i+"px",W.style.left=e+"px",W.style.top=Math.max(8,Math.min(N-96,n-18))+"px"',
      'e<8&&(e=8);var cardWidth=i+"px";if(W.style.width!==cardWidth)W.style.width=cardWidth;W.style.transform="translate3d("+e+"px,"+Math.max(8,Math.min(N-96,n-18))+"px,0)"'],
    ['var lt=0,St=!0;function qt(t){lt=0,J&&(at+=Math.min(t-J,500),(++rt===30||rt>=6&&at>1e3)&&(at/rt>26&&(Et>.5?(Et*=.78,Rt()):it>.35&&(it*=.75)),at=0,rt=0)),J=t,Xt(t),!O&&St?lt=requestAnimationFrame(qt):J=0}function V(){lt||(J=0,lt=requestAnimationFrame(qt))}',
      'var libraryFrames=createCanvasSceneFrames(qt,function(){return !O});function qt(t){var started=performance.now();Xt(t);at+=performance.now()-started;if(++rt===12){if(at/rt>24){if(it>.4)it*=.8;else if(Et>.6){Et*=.85;Rt()}}at=rt=0}}function V(){libraryFrames.invalidate()}'],
    ['window.addEventListener("resize",function(){_t(),V()}),"IntersectionObserver"in window&&new IntersectionObserver(function(t){St=t[0].isIntersecting,St&&V()}).observe(g),g.hidden=!1,_t(),ht()',
      'window.addEventListener("resize",function(){if(g.clientWidth!==G||g.clientHeight!==N)_t();V()});libraryMotion.addEventListener("change",function(event){O=event.matches;if(O)nt=1;V()});if("IntersectionObserver"in window)new IntersectionObserver(function(entries){libraryFrames.setVisible(entries[0].isIntersecting)}).observe(g);g.hidden=!1;_t();ht()'],
  ]);
}

export function optimizeToolsAtoms(source) {
  return patchMap(source, [
    ['var R=window.matchMedia("(prefers-reduced-motion: reduce)").matches,k=Math.PI*2,H="214,228,255",z=7;',
      [shared, cachedCanvasOrbit.toString(), 'var atomMotion=matchMedia("(prefers-reduced-motion: reduce)"),R=atomMotion.matches,k=Math.PI*2,H="214,228,255",z=7;',
        'var electronGlow=canvasGlowSprite(H,H,.35);'].join('\n')],
    ['S.className="atom__tool",r.appendChild(S),L.push($);',
      'S.className="atom__tool";S.style.left=S.style.top="0";r.appendChild(S);L.push($);'],
    ['l.textContent=E.name}function X()', 'l.textContent=E.name;f.dirty=true;U()}function X()'],
    ['l.textContent=p}S.addEventListener', 'l.textContent=p;f.dirty=true;U()}S.addEventListener'],
    ['t:e*40,held:!1,R:0,S:0}', 't:e*40,held:!1,R:0,S:0,visible:!0,dirty:!0}'],
    ['return n.addEventListener("pointerenter",function(){f.held=!0}),n.addEventListener("pointerleave",function(){f.held=!1}),n.addEventListener("focusin",function(){f.held=!0}),n.addEventListener("focusout",function(){f.held=!1}),f',
      'function hold(){f.held=n.matches(":hover")||n.contains(document.activeElement);f.dirty=true;U()}return n.addEventListener("pointerenter",hold),n.addEventListener("pointerleave",hold),n.addEventListener("focusin",hold),n.addEventListener("focusout",function(event){f.held=n.matches(":hover")||n.contains(event.relatedTarget);f.dirty=true;U()}),f'],
    ['function W(){var t=Math.min(window.devicePixelRatio||1,2);J.forEach(function(e){e.d=t;var n=e.stage.clientWidth,r=e.stage.clientHeight;n&&(e.S=n,e.H=r,e.narrow=n<520,e.R=e.narrow?n*.29:Math.min(n*.4,r*.46,210),e.electrons.forEach(function(i){i.w=i.a.offsetWidth}),e.cv.width=Math.round(n*t),e.cv.height=Math.round(r*t),e.c.setTransform(t,0,0,t,0,0),e.oc||(e.oc=document.createElement("canvas"),e.ox=e.oc.getContext("2d")),e.oc.width=e.cv.width,e.oc.height=e.cv.height,e.ox.setTransform(t,0,0,t,0,0),e.okey=null)}),K(0)}',
      'function W(){var sizes=J.map(function(atom){return [atom.stage.clientWidth,atom.stage.clientHeight,atom.electrons.map(function(item){return item.a.offsetWidth})]});J.forEach(function(e,index){var n=sizes[index][0],r=sizes[index][1];if(!n||!r)return;var t=canvasSceneScale(n,r,500000);if(e.S===n&&e.H===r&&e.d===t&&e.electrons.every(function(item,i){return item.w===sizes[index][2][i]}))return;e.d=t;e.S=n;e.H=r;e.narrow=n<520;e.R=e.narrow?n*.29:Math.min(n*.4,r*.46,210);e.electrons.forEach(function(item,i){item.w=sizes[index][2][i]});e.cv.width=Math.round(n*t);e.cv.height=Math.round(r*t);e.c.setTransform(t,0,0,t,0,0);if(!e.oc){e.oc=document.createElement("canvas");e.ox=e.oc.getContext("2d")}e.oc.width=e.cv.width;e.oc.height=e.cv.height;e.ox.setTransform(t,0,0,t,0,0);e.okey=null;e.dirty=true});U()}'],
    ['e.beginPath();for(var b=0;b<=72;b++){var u=b/72*k,l=C*Math.cos(u),p=g*Math.sin(u);b?e.lineTo(r+l*h-p*v,i+l*v+p*h):e.moveTo(r+l*h-p*v,i+l*v+p*h)}e.strokeStyle=',
      'var orbitPath=cachedCanvasOrbit(c,r,i,C,g,h,v);if(!orbitPath){e.beginPath();for(var b=0;b<=72;b++){var u=b/72*k,l=C*Math.cos(u),p=g*Math.sin(u);b?e.lineTo(r+l*h-p*v,i+l*v+p*h):e.moveTo(r+l*h-p*v,i+l*v+p*h)}}e.strokeStyle='],
    ['e.lineWidth=c.a>.3?1.1:.7,e.stroke()})', 'e.lineWidth=c.a>.3?1.1:.7,orbitPath?e.stroke(orbitPath):e.stroke()})'],
    ['j(e,r+u,i+l,15,.9),e.fillStyle="#fff"', 'e.globalAlpha=.9;e.drawImage(electronGlow,r+u-15,i+l-15,30,30);e.globalAlpha=1;e.fillStyle="#fff"'],
    ['s.left=w+"px",s.top=i+l+(1-Math.abs(f))*d*22+"px",s.transform="translate(0,-50%)"',
      's.transform="translate3d("+w.toFixed(2)+"px,"+(i+l+(1-Math.abs(f))*d*22).toFixed(2)+"px,0) translateY(-50%)"'],
    ['var I=0,B=0,G=!0;function K(t){var e=I&&t?Math.min(.05,(t-I)/1e3):0;I=t,J.forEach(function(n){!n.held&&!R&&(n.t+=e),Y(n)}),B=!R&&G&&!document.hidden?requestAnimationFrame(K):0}function U(){!B&&!R&&G&&!document.hidden&&(I=0,B=requestAnimationFrame(K))}"IntersectionObserver"in window&&new IntersectionObserver(function(t){G=t[0].isIntersecting,U()}).observe(M),document.addEventListener("visibilitychange",U),"ResizeObserver"in window?new ResizeObserver(W).observe(M):window.addEventListener("resize",W),W(),U()',
      `var atomFrames=createCanvasSceneFrames(function(time,elapsed){
  J.forEach(function(atom){
    if(!atom.visible||(!atom.dirty&&(R||atom.held)))return;
    if(!R&&!atom.held)atom.t+=elapsed/1000;
    atom.dirty=false;
    Y(atom);
  });
},function(){return !R&&J.some(function(atom){return atom.visible&&!atom.held})});
function U(){atomFrames.invalidate()}
if("IntersectionObserver"in window){
  var observer=new IntersectionObserver(function(entries){
    entries.forEach(function(entry){
      var atom=J.find(function(item){return item.box===entry.target});
      atom.visible=entry.isIntersecting;
    });
    atomFrames.setVisible(J.some(function(atom){return atom.visible}));
  });
  J.forEach(function(atom){observer.observe(atom.box)});
}
atomMotion.addEventListener("change",function(event){R=event.matches;J.forEach(function(atom){atom.dirty=true});U()});
if("ResizeObserver"in window)new ResizeObserver(W).observe(M);
else window.addEventListener("resize",W);
W();U()`],
  ]);
}

// Keep Andra's map drawing and dataset links while controlling its frame budget.
export function optimizeHedgeFundMap(source) {
  if (source.includes('function scheduleHedgeFundFrame()')) return source;
  const controller = `
let frameRequest = 0, previousPaint, sceneSeconds = 0, visible = !('IntersectionObserver' in window);
function scheduleHedgeFundFrame() {
  if (visible && !document.hidden && !frameRequest) frameRequest = requestAnimationFrame(frame);
}
function updateMotion() {
  if (!visible || document.hidden || motion.matches) {
    if (frameRequest) cancelAnimationFrame(frameRequest);
    frameRequest = 0;
    previousPaint = undefined;
  }
  still = motion.matches;
  if (still) { yaw = ty = 0; pit = tp = .5; }
  scheduleHedgeFundFrame();
}
if ('IntersectionObserver' in window) {
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    updateMotion();
  }).observe(cv);
}
document.addEventListener("visibilitychange", updateMotion);
motion.addEventListener("change", updateMotion);`;
  const changes = [
    ['still = matchMedia("(prefers-reduced-motion: reduce)").matches, TAU = Math.PI * 2;',
      'motion = matchMedia("(prefers-reduced-motion: reduce)"), TAU = Math.PI * 2;\nlet still = motion.matches;'],
    ['t0 = performance.now(), yaw = 0, pit = .5, ty = 0, tp = .5;',
      'yaw = 0, pit = .5, ty = 0, tp = .5;' + controller],
    ['slabs.forEach((el, k) => el.classList.toggle("on", i >= 0 && SRC[k].to.includes(i))); }',
      'slabs.forEach((el, k) => el.classList.toggle("on", i >= 0 && SRC[k].to.includes(i))); scheduleHedgeFundFrame(); }'],
    ['function size() { d = Math.min(2, devicePixelRatio || 1); W = cv.clientWidth; H = cv.clientHeight;',
      'function size() { W = cv.clientWidth; H = cv.clientHeight; d = Math.min(2, devicePixelRatio || 1, Math.sqrt(1600000 / Math.max(1, W * H))); previousPaint = undefined; scheduleHedgeFundFrame();'],
    ['function frame(t) { requestAnimationFrame(frame); if (!G) return; const T = still ? 3 : (t - t0) / 1000, g = cv.getContext("2d");',
      `function frame(t) {
  frameRequest = 0;
  if (!G || !visible || document.hidden) return;
  if (!still) {
    scheduleHedgeFundFrame();
    if (previousPaint !== undefined && t - previousPaint < 28) return;
    if (previousPaint !== undefined) sceneSeconds += Math.min(t - previousPaint, 64) / 1000;
  }
  previousPaint = t;
  const T = still ? 3 : sceneSeconds, g = cv.getContext("2d");`],
    ['lit[k] += (w - lit[k]) * .12;', 'lit[k] = still ? w : lit[k] + (w - lit[k]) * .12;'],
    ['addEventListener("pointermove", e => { ty = (e.clientX / innerWidth - .5) * .4; tp = .5 + (e.clientY / innerHeight - .5) * .14; });',
      'addEventListener("pointermove", e => { if (still || e.pointerType === "touch") return; ty = (e.clientX / innerWidth - .5) * .4; tp = .5 + (e.clientY / innerHeight - .5) * .14; }, { passive: true });'],
    ['.then(size); size(); requestAnimationFrame(frame);', '.then(size); size();'],
  ];
  return changes.reduce((script, [before, after]) => {
    if (!script.includes(before)) throw new Error('Review the updated Andra hedge fund map before applying the motion budget.');
    return script.replace(before, after);
  }, source);
}
