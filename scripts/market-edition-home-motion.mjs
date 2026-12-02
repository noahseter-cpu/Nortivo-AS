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
  return source;
}
