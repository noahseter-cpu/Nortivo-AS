// Serialized into the imported renderer. Keep dependencies inside the function.
export function createHomeFrameLoop(render, keepAnimating) {
  let ready = false;
  let frame = null;

  function invalidate() {
    if (!ready || frame !== null || document.hidden) return;
    frame = requestAnimationFrame(time => {
      frame = null;
      if (document.hidden) return;
      render(time);
      if (keepAnimating()) invalidate();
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

export function optimizeHomepageRenderer(source) {
  const replacements = [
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
      'nortivoScrolling=window.__clock==null&&e-nortivoLastScroll<180;var t=(e-Et)/1e3,o=Oe(),elapsed=Ht?e-Ht:16.7,step=window.__clock!=null?1:Math.max(.2,Math.min(4,elapsed/16.7)),a=u0?1:1-Math.pow(.91,step);E0+=(o[1]-E0)*(u0?1:1-Math.pow(.88,step))',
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
  return source;
}
