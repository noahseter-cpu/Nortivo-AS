(function(){"use strict";var M=document.querySelector(".atoms");if(!M||!document.createElement("canvas").getContext)return;var D=[].slice.call(M.querySelectorAll(":scope > ol > li"));if(!D.length)return;function createCanvasSceneFrames(draw, animate) {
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
function cachedCanvasOrbit(strand, x, y, radiusX, radiusY, cosine, sine) {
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
var atomMotion=matchMedia("(prefers-reduced-motion: reduce)"),R=atomMotion.matches,k=Math.PI*2,H="214,228,255",z=7;
var electronGlow=canvasGlowSprite(H,H,.35);function N(){return z=z*16807%2147483647,z/2147483647}var F=location.hash.slice(1),J=D.map(function(t,e){var n=document.createElement("div"),r=document.createElement("div"),i=document.createElement("canvas");n.className="atom",r.className="atom__stage",r.appendChild(i),n.appendChild(r);var o=t.querySelector(":scope > .atoms__name"),A=t.querySelector(":scope > .atoms__sub"),x=document.createElement("a");x.className="atom__core",x.href=o.getAttribute("href"),x.tabIndex=-1,x.setAttribute("aria-hidden","true"),r.appendChild(x);for(var m=[].slice.call(t.querySelectorAll(":scope > ol > li")),L=[],q=Math.max(4,m.length),a=m.map(function(d){return d.querySelectorAll("a").length}),c=m.map(function(){return 1}),C=q-m.length;C-- >0;){var g=0;a.forEach(function(d,s){d/c[s]>a[g]/c[g]&&(g=s)}),c[g]++}var h=[];m.forEach(function(d,s){for(var y=[].slice.call(d.querySelectorAll("a")),w=[],_=0;_<c[s];_++)h.push({th:d,group:w,links:y.filter(function(O,E){return E%c[s]===_})})});var v=h.length,b=h.map(function(d,s){for(var y=d.th,w=(s-(v-1)/2)*(v>2?.7:1),_=[],O=0;O<20;O++)_.push({rx:(N()-.5)*.08,ry:(N()-.5)*.06,t:(N()-.5)*.05,a:O?.09:.5});var E={tilt:w,strands:_,name:y.querySelector(".atoms__theme").textContent,key:y.getAttribute("data-key"),sp:(s%2?-1:1)*(.05+N()*.03),lit:0,n:d.links.length},Q=d.links,P=Q.length;return d.group.push(E),Q.forEach(function(S,Z){var $={o:E,a:S,u0:(P===4?Math.PI/4:P===3?.5:P===2?.45:.3)+Z*k/P+s*.35};S.className="atom__tool";S.style.left=S.style.top="0";r.appendChild(S);L.push($);function V(){d.group.forEach(function(T){T.lit=1}),l.textContent=E.name;f.dirty=true;U()}function X(){d.group.forEach(function(T){T.lit=T.key===F?1:0}),l.textContent=p;f.dirty=true;U()}S.addEventListener("pointerenter",V),S.addEventListener("pointerleave",X),S.addEventListener("focus",V),S.addEventListener("blur",X)}),E.key===F&&(E.lit=1),E}),u=document.createElement("div");u.className="atom__foot",o.className="atom__name",u.appendChild(o);var l=document.createElement("p");l.className="lens-read atom__sub";var p=A?A.textContent:"";l.textContent=p,l.setAttribute("aria-live","off"),u.appendChild(l),n.appendChild(u),M.appendChild(n);var f={box:n,stage:r,cv:i,c:i.getContext("2d"),orbits:b,electrons:L,sub:l,base:p,turn:void 0,t:e*40,held:!1,R:0,S:0,visible:!0,dirty:!0};function hold(){f.held=n.matches(":hover")||n.contains(document.activeElement);f.dirty=true;U()}return n.addEventListener("pointerenter",hold),n.addEventListener("pointerleave",hold),n.addEventListener("focusin",hold),n.addEventListener("focusout",function(event){f.held=n.matches(":hover")||n.contains(event.relatedTarget);f.dirty=true;U()}),f});M.querySelector(":scope > ol").remove(),M.classList.add("is-live"),document.querySelector("main").classList.add("has-atoms");function W(){var sizes=J.map(function(atom){return [atom.stage.clientWidth,atom.stage.clientHeight,atom.electrons.map(function(item){return item.a.offsetWidth})]});J.forEach(function(e,index){var n=sizes[index][0],r=sizes[index][1];if(!n||!r)return;var t=canvasSceneScale(n,r,500000);if(e.S===n&&e.H===r&&e.d===t&&e.electrons.every(function(item,i){return item.w===sizes[index][2][i]}))return;e.d=t;e.S=n;e.H=r;e.narrow=n<520;e.R=e.narrow?n*.29:Math.min(n*.4,r*.46,210);e.electrons.forEach(function(item,i){item.w=sizes[index][2][i]});e.cv.width=Math.round(n*t);e.cv.height=Math.round(r*t);e.c.setTransform(t,0,0,t,0,0);if(!e.oc){e.oc=document.createElement("canvas");e.ox=e.oc.getContext("2d")}e.oc.width=e.cv.width;e.oc.height=e.cv.height;e.ox.setTransform(t,0,0,t,0,0);e.okey=null;e.dirty=true});U()}function j(t,e,n,r,i){var o=t.createRadialGradient(e,n,0,e,n,r);o.addColorStop(0,"rgba(255,255,255,"+i+")"),o.addColorStop(.25,"rgba("+H+","+i*.35+")"),o.addColorStop(1,"rgba("+H+",0)"),t.fillStyle=o,t.beginPath(),t.arc(e,n,r,0,k),t.fill()}function Y(t){var e=t.c,n=t.R,r=t.S/2,i=t.H/2;if(n){e.clearRect(0,0,t.S,t.H),e.globalCompositeOperation="lighter";var o=t.narrow&&!R?t.orbits[Math.floor(t.t/4)%t.orbits.length]:null;o&&!o.n&&(o=null),o!==t.turn&&(t.turn=o,t.orbits.forEach(function(a){a.lit=o?a===o?1:0:a.key===F?1:0}),t.sub.textContent=o?o.name:t.base);var A=t.orbits.map(function(a){return a.lit}).join();if(A!==t.okey){t.okey=A;var x=e;e=t.ox,e.clearRect(0,0,t.S,t.H),e.globalCompositeOperation="lighter",t.orbits.forEach(function(a){a.strands.forEach(function(c){var C=n*(1+c.rx),g=n*(.3+c.ry),h=Math.cos(a.tilt+c.t),v=Math.sin(a.tilt+c.t);var orbitPath=cachedCanvasOrbit(c,r,i,C,g,h,v);if(!orbitPath){e.beginPath();for(var b=0;b<=72;b++){var u=b/72*k,l=C*Math.cos(u),p=g*Math.sin(u);b?e.lineTo(r+l*h-p*v,i+l*v+p*h):e.moveTo(r+l*h-p*v,i+l*v+p*h)}}e.strokeStyle="rgba("+H+","+(c.a*(a.lit?2.4:1)).toFixed(3)+")",e.lineWidth=c.a>.3?1.1:.7,orbitPath?e.stroke(orbitPath):e.stroke()})}),j(e,r,i,n*.5,.45),j(e,r,i,n*.16,1),e=x}e.setTransform(1,0,0,1,0,0),e.drawImage(t.oc,0,0),e.setTransform(t.d,0,0,t.d,0,0),e.fillStyle="rgba(255,255,255,.92)";for(var m=0;m<7;m++){var L=m*2.4+t.t*.2,q=m?n*.03:0;e.beginPath(),e.arc(r+Math.cos(L)*q,i+Math.sin(L)*q,n*.016+1.2,0,k),e.fill()}t.electrons.forEach(function(a){var c=a.o,C=a.u0+t.t*c.sp,g=n*Math.cos(C),h=n*.3*Math.sin(C),v=Math.cos(c.tilt),b=Math.sin(c.tilt),u=g*v-h*b,l=g*b+h*v,p=Math.hypot(u,l)/n;e.globalAlpha=.9;e.drawImage(electronGlow,r+u-15,i+l-15,30,30);e.globalAlpha=1;e.fillStyle="#fff",e.beginPath(),e.arc(r+u,i+l,2.6,0,k),e.fill();var f=Math.max(-1,Math.min(1,u/(n*.3))),d=Math.max(-1,Math.min(1,l/(n*.3))),s=a.a.style,y=o&&c!==o?0:Math.max(0,Math.min(1,(p-(o?.3:.5))/.22)),w=r+u+f*14+(-.5+.5*f)*a.w;t.narrow&&(w=Math.max(2,Math.min(t.S-a.w-2,w))),s.transform="translate3d("+w.toFixed(2)+"px,"+(i+l+(1-Math.abs(f))*d*22).toFixed(2)+"px,0) translateY(-50%)",s.textAlign=f>.5?"left":f<-.5?"right":"center",s.opacity=(document.activeElement===a.a?1:y).toFixed(2),s.pointerEvents=y>.4?"auto":"none"})}}var atomFrames=createCanvasSceneFrames(function(time,elapsed){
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
W();U()})();
