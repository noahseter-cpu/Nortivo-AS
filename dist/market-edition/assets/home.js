(function(){function initializeHomeMenu() {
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
initializeHomeMenu();})(),(function(){var I=document.getElementById("scene"),r=I.getContext("webgl",{antialias:false,alpha:false,premultipliedAlpha:false,failIfMajorPerformanceCaveat:true}),
nortivoSoftware=!r,
k=document.documentElement.classList.contains("opening"),j=document.documentElement.classList.contains("opening--quick")?1.1:2.6;try{sessionStorage.setItem("nortivo-edition-opened","1")}catch(e){}var x0=JSON.parse(document.getElementById("home-data").textContent),nortivoMotion=matchMedia("(prefers-reduced-motion: reduce)"),u0=nortivoMotion.matches;if(nortivoSoftware) r=I.getContext("webgl",{antialias:false,alpha:false,premultipliedAlpha:false});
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
if(!r){document.documentElement.classList.add("no-gl","is-live");followStaticHomeRail();return}var ce=["attribute vec3 a1,a2,a3,a4; attribute vec2 aFa; attribute vec4 aR;","uniform float uImg,uHV,uFt,uGain,uA,uB,uT,uTime,uAspect,uDpr,uIntro,uObj,uPx,uVis,uOn[8]; uniform vec2 uRot[8]; uniform vec3 uOff[8]; uniform vec2 uPtr,uHc; uniform float uRr,uNight,uHS;","varying float vA;","vec3 rot(vec3 p, vec2 r){ float c=cos(r.x),s=sin(r.x); p=vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z); c=cos(r.y); s=sin(r.y); return vec3(p.x,c*p.y-s*p.z,s*p.y+c*p.z); }","vec3 nz(vec3 p){ return vec3(sin(p.y*2.1+p.z*1.3)+sin(p.z*3.7+p.x*1.9), sin(p.z*2.3+p.x*1.7)+sin(p.x*3.1+p.y*2.9), sin(p.x*2.7+p.y*1.1)+sin(p.y*3.3+p.z*2.2)); }","void main(){","  float f=uT;","  float ft=clamp((f-aR.x*0.35)/0.65,0.0,1.0); ft=ft*ft*(3.0-2.0*ft);","  float amb=step(1.5,aR.w);","  float fw=1.0; float cut=(1.0-smoothstep(0.0,0.35,uFt))*(1.0-amb);","  vec3 h0=vec3(aFa/10000.0, mix((aR.y-0.5)*0.02, aR.y*4.6-2.6, amb));","  float shed=0.0; float age=0.0;","  vec3 p=vec3(0.0); float wh=0.0;","  float th=(aR.y*2.0-1.0)*asin(clamp(1.15*uAspect/uRr,0.0,1.0)); float lift=0.0;","  vec3 arcW=vec3((vec2(uHc.x,uHc.y-uRr)+(uRr+lift)*vec2(sin(th),cos(th)))*(3.4/2.75),0.0);","  float hvB=0.75*mix(1.0,0.12,clamp(lift*2.2,0.0,1.0))*(0.1+0.9*exp(-abs(sin(th))*uRr*1.5));","  float nt=clamp((uNight-aR.x*0.3)/0.7,0.0,1.0); nt=nt*nt*(3.0-2.0*nt);","  float w=0.0,w0=0.0,chapter=0.0,w1=0.0,bf=1.0,w2=0.0,bf2=1.0;","  if(uOn[0]>0.5){ float sn=sin(3.14159*nt); vec3 hp=h0*uObj*uHS+uOff[0]; if(sn>0.0005) hp+=nz(h0*3.0+aR.y*7.0+uTime*0.2)*0.13*sn;","    w=(1.0-ft)*step(abs(uA-0.0),0.5)+ft*step(abs(uB-0.0),0.5); w0=w; p+=w*mix(mix(arcW,hp,nt),rot(h0,uRot[0]),amb); wh+=w; }","  if(uOn[1]>0.5){ w=(1.0-ft)*step(abs(uA-1.0),0.5)+ft*step(abs(uB-1.0),0.5); chapter+=w; vec3 g1=mix(a1,rot(a1,uRot[1]),amb); w1=w*(1.0-amb); bf=mix(0.2,1.0,smoothstep(-0.5,0.3,g1.z)); p+=w*(g1*mix(uObj,1.0,amb)+uOff[1]*(1.0-amb)); }","  if(uOn[2]>0.5){ w=(1.0-ft)*step(abs(uA-2.0),0.5)+ft*step(abs(uB-2.0),0.5); vec3 g2=rot(a2,uRot[2]); w2=w*(1.0-amb); bf2=mix(0.5,1.0,smoothstep(-0.5,0.3,g2.z)); p+=w*(g2*mix(uObj,1.0,amb)+uOff[2]*(1.0-amb)); }","  if(uOn[3]>0.5){ w=(1.0-ft)*step(abs(uA-3.0),0.5)+ft*step(abs(uB-3.0),0.5); p+=w*(rot(a3,uRot[3])*mix(uObj,1.0,amb)+uOff[3]*(1.0-amb)); }","  if(uOn[4]>0.5){ w=(1.0-ft)*step(abs(uA-4.0),0.5)+ft*step(abs(uB-4.0),0.5); chapter+=w; p+=w*(mix(a4,rot(a4,uRot[4]),amb)*mix(uObj,1.0,amb)+uOff[4]*(1.0-amb)); }","  if(uOn[5]>0.5){ w=(1.0-ft)*step(abs(uA-5.0),0.5)+ft*step(abs(uB-5.0),0.5); p+=w*(rot(a4,uRot[5])*mix(uObj,1.0,amb)+uOff[5]*(1.0-amb)); }","  if(uOn[6]>0.5){ w=(1.0-ft)*step(abs(uA-6.0),0.5)+ft*step(abs(uB-6.0),0.5); p+=w*(rot(a4,uRot[6])*mix(uObj,1.0,amb)+uOff[6]*(1.0-amb)); }","  if(uOn[7]>0.5){ w=(1.0-ft)*step(abs(uA-7.0),0.5)+ft*step(abs(uB-7.0),0.5); p+=w*mix(arcW,rot(h0,uRot[7]),amb); wh+=w; }","  float burst=sin(3.14159*ft)*(1.0-amb); p.x=mix(p.x, mod(p.x-uTime*0.2+3.2,6.4)-3.2, amb);","  float drift=0.2*burst+0.05*amb;","  if(drift>0.0005) p+=nz(p*1.3+uTime*0.22+aR.y*6.0)*drift;","  p.x-=burst*0.25*aR.y;","  float un=(1.0-uIntro)*(1.0-uIntro)*(1.0-amb); if(un>0.0005){ p+=nz(p*0.6+aR.x*9.0)*un*1.6; p.x+=un*2.2; }","  p.xy+=uPtr*0.06*(p.z+0.6)*(1.0-max(wh,chapter)*(1.0-amb));","  float z=3.4-p.z; vec2 s=p.xy/z*2.75;","  gl_Position=vec4(s.x/uAspect,s.y,0.0,1.0);","  float coc=abs(p.z)*mix(1.0,1.6,amb);","  float size=mix(1.5+aR.z*0.2,aR.z*0.6+0.42,amb)*uPx*(3.4/z); size*=1.0+coc*2.6*amb+burst*aR.x*1.6+amb*0.6;","  float hk=wh*(1.0-amb); size=mix(size,max(1.0,1.15*uDpr/max(1.0,uDpr*0.8)),hk*(1.0-burst));","  float sub=min(1.0,size*size); gl_PointSize=clamp(size,1.0,40.0*uDpr);","  float br=mix(0.62,clamp(aR.w,0.0,1.0),0.0); br=mix(br,0.5,amb);","  float g=br*sub*uIntro/(1.0+coc*coc*18.0*amb)*(1.0-0.78*burst)*mix(uVis*0.34*uGain,0.3,amb)*mix(1.0,bf,w1)*mix(1.0,bf2*0.8,w2)*mix(max(wh,chapter*(0.018+0.80*burst)),1.0,amb);","  float hv=step(aR.x,uHV)*uIntro*clamp(pow(aR.w,1.2)*0.96,0.0,1.0)*nt*mix(0.22,1.0,smoothstep(0.72,1.0,nt))*step(0.001,w0);","  vA=mix(g,hv*(1.0-uImg),hk);","}"].join(`
`),he="precision mediump float; varying float vA; uniform vec3 uCol; void main(){ vec2 d=gl_PointCoord-0.5; float r=dot(d,d)*4.0; float a=(1.0-smoothstep(0.0,1.0,r))*vA; gl_FragColor=vec4(uCol*a,1.0); }";function G0(e,t){var o=r.createShader(e);return r.shaderSource(o,t),r.compileShader(o),r.getShaderParameter(o,r.COMPILE_STATUS)||console.error(r.getShaderInfoLog(o)),o}var r0=r.createProgram();r.attachShader(r0,G0(r.VERTEX_SHADER,ce)),r.attachShader(r0,G0(r.FRAGMENT_SHADER,he)),r.linkProgram(r0),r.useProgram(r0);var O={};["uHS","uNight","uHc","uRr","uImg","uHV","uFt","uGain","uA","uB","uT","uTime","uAspect","uDpr","uIntro","uObj","uPx","uRot","uOff","uPtr","uVis","uCol","uOn"].forEach(function(e){O[e]=r.getUniformLocation(r0,e)});var ve=["precision highp float;","uniform vec2 uRes,uC,uH; uniform float uTime,uHor,uGlobe,uGR,uAspect,uR,uOpen;","float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }","void main(){","  vec2 uv=gl_FragCoord.xy/uRes*2.0-1.0; vec2 p=vec2(uv.x*uAspect,uv.y);","  vec3 col=vec3(0.016)*exp(-length(vec2((uv.x-uC.x)*uAspect*0.6,(uv.y-uC.y)*0.9))*1.9);","  if(uHor>0.001){ vec2 c=vec2(uH.x*uAspect,uH.y-uR); float dist=length(p-c)-uR; float ax=abs(p.x-uH.x*uAspect);","    float reach=uOpen*uOpen*(uAspect*1.25+0.4); float lit=1.0-smoothstep(reach*0.72,reach+0.001,ax); float spark=smoothstep(0.0,0.3,uOpen)*(1.0+1.5*exp(-pow((uOpen-0.3)/0.14,2.0)));","    float fall=exp(-ax*0.85); float line=exp(-abs(dist)*260.0)*(0.16+0.62*fall)+exp(-abs(dist)*60.0)*0.10*fall;","    float atm=dist>0.0?exp(-dist*6.5)*0.17*fall:exp(dist*13.0)*0.085*fall;","    float core=exp(-length(vec2(ax*4.2,(p.y-uH.y)*8.0)))*0.42; float streak=exp(-ax*55.0)*exp(-abs(p.y-uH.y)*2.4)*0.16;","    if(dist<0.0) col*=mix(1.0,0.12,uHor);","    col+=vec3(1.0)*((line+atm)*lit+(core+streak)*spark)*uHor; }","  if(uGlobe>0.001){ vec2 q=(p-vec2(uC.x*uAspect,uC.y))/uGR; float r2=dot(q,q);","    if(r2<1.0){ vec3 n=vec3(q,sqrt(1.0-r2)); vec3 L=normalize(vec3(-0.80,0.38,0.42)); float lam=max(0.0,dot(n,L));","      vec3 body=vec3(0.006)+vec3(0.15)*pow(lam,1.5); float fr=pow(1.0-n.z,3.5); body+=vec3(0.75)*fr*(0.04+lam*lam); col=mix(col,body,uGlobe); }","    else { float a=exp(-(sqrt(r2)-1.0)*16.0); vec2 qn=normalize(q); float l=pow(max(0.0,dot(qn,normalize(vec2(-0.80,0.38)))),2.0); col+=vec3(0.6)*a*l*uGlobe; } }","  col*=1.0-0.28*dot(uv*vec2(0.8,0.92),uv*vec2(0.8,0.92));","  col+=(hash(gl_FragCoord.xy+fract(uTime)*91.7)-0.5)*0.005;","  gl_FragColor=vec4(col,1.0); }"].join(`
`),Dt="attribute vec2 aQ; uniform vec4 uBox; varying vec2 vUv; void main(){ vUv=aQ; gl_Position=vec4(uBox.xy+(aQ*2.0-1.0)*uBox.zw,0.0,1.0); }",me="precision mediump float; varying vec2 vUv; uniform sampler2D uTex; uniform float uAlpha,uFlip; void main(){ vec4 t=texture2D(uTex,vec2(vUv.x,1.0-vUv.y)); gl_FragColor=vec4(vec3(t.r)*uAlpha,1.0); }";function Nt(e,t){var o=r.createProgram();return r.attachShader(o,G0(r.VERTEX_SHADER,e)),r.attachShader(o,G0(r.FRAGMENT_SHADER,t)),r.linkProgram(o),o}var ut=Nt(Dt,ve),ft=Nt(Dt,me),lt=r.createBuffer();r.bindBuffer(r.ARRAY_BUFFER,lt),r.bufferData(r.ARRAY_BUFFER,new Float32Array([0,0,1,0,0,1,1,1]),r.STATIC_DRAW);function St(e,t){var o={};return t.forEach(function(a){o[a]=r.getUniformLocation(e,a)}),o}var o0=St(ut,["uBox","uRes","uC","uTime","uHor","uH","uR","uGlobe","uGR","uAspect","uOpen"]),W0=St(ft,["uBox","uTex","uAlpha","uFlip"]),O0=null,ct=null,q0=.88,B0=[],ht=null;r.useProgram(r0);function homeParticleSlots(shapes) {
  return [1, 2, 3, 4].filter(slot =>
    shapes.includes(slot) || (slot === 4 && (shapes.includes(5) || shapes.includes(6)))
  );
}
function homeParticleLimits(small, conserve) {
  if (conserve) {
    return small
      ? { maximum: 22000, minimum: 9000, scrolling: 13000, stars: 850 }
      : { maximum: 36000, minimum: 15000, scrolling: 24000, stars: 1900 };
  }
  return small
    ? { maximum: 40000, minimum: 12000, scrolling: 22000, stars: 1050 }
    : { maximum: 96000, minimum: 24000, scrolling: 44000, stars: 3200 };
}
var T0=Math.min(innerWidth,innerHeight)<700;
var nortivoConserveParticles=nortivoSoftware||navigator.connection?.saveData===true||Boolean(navigator.deviceMemory&&navigator.deviceMemory<=4);
var nortivoLimits=homeParticleLimits(T0,nortivoConserveParticles);
var Y=nortivoLimits.maximum,U0=nortivoLimits.stars,f0=Y,Ht=0,l0=[];
var nortivoSlots=homeParticleSlots(Array.from(document.querySelectorAll("section[data-shape]"),section=>Number(section.dataset.shape)));
for(const slot of nortivoSlots)l0[slot]=new Float32Array(Y*3);var dt=[],V0=1,m0=681,J=774,bt=1.2,j0=new Float32Array(Y),z0=new Float32Array(Y),s0=new Float32Array(Y*4),Z=Math.random;function Y0(e){var t=e*.6180339887498949;return t-Math.floor(t)}function Wt(e){var t=e*.7548776662466927;return t-Math.floor(t)}function qt(e){var t=e*.5698402909980532;return t-Math.floor(t)}function Vt(e){var t=e*.8191725133961645;return t-Math.floor(t)}var jt=[[1,1,1],[.90,.94,1],[1,.82,.56],[1,.9,.78],[1,1,1],[1,.78,.45],[.5,.72,1],[1,1,1]];function zt(e){var t=e*.4142135623730951;return t-Math.floor(t)}function pe(e){var t=[],o=[],a,n;for(a=0;a<6;a++){var f=-Math.PI/2+a/6*6.2832;t.push([Math.cos(f)*.5,-Math.sin(f)*.5,0,1])}for(a=0;a<6;a++)o.push([a,(a+1)%6,-.13,1]);for(a=0;a<6;a++)for(n=0;n<e[a];n++){var l=-Math.PI/2+a/6*6.2832,s=l+(n-(e[a]-1)/2)*.36,c=.4+(e[a]>3&&n%2?.07:0);t.push([t[a][0]+Math.cos(s)*c,t[a][1]-Math.sin(s)*c,0,.5]),o.push([a,t.length-1,.05,.5])}return{n:t,e:o}}function de(){var e=[],t=[],o=30,a=.8,n,f,l={};for(n=0;n<o;n++){var s=1-(n+.5)/o*2,c=Math.sqrt(1-s*s),i=n*2.39996;e.push([Math.cos(i)*c*a,s*a,Math.sin(i)*c*a,n%5===0?.9:.5])}for(n=0;n<o;n++){var h=[];for(f=0;f<o;f++)f!==n&&h.push([Math.pow(e[n][0]-e[f][0],2)+Math.pow(e[n][1]-e[f][1],2)+Math.pow(e[n][2]-e[f][2],2),f]);h.sort(function(m,v){return m[0]-v[0]}),[0,1,4].forEach(function(m){var v=h[m][1],p=Math.min(n,v)+"-"+Math.max(n,v);l[p]||(l[p]=1,t.push([n,v,.1,m===4?.45:.6]))})}return{n:e,e:t,r:a}}function be(){var e=[[0,0,0,1.5]],t=[],o,a;for(o=0;o<7;o++){var n=o/7*6.2832+.3,f=.5+o%2*.1,l=e.length;e.push([Math.cos(n)*f,Math.sin(n)*f,(o%3-1)*.12,.8]),t.push([0,l,o%2?.08:-.08,.9]);var s=2+o%2;for(a=0;a<s;a++){var c=n+(a-(s-1)/2)*.34,i=.36+a%2*.06;e.push([e[l][0]+Math.cos(c)*i,e[l][1]+Math.sin(c)*i,e[l][2]*1.6,.45]),t.push([l,e.length-1,.05,.45])}}return{n:e,e:t}}var c0=(function(){var e=11,t=900,o=26,a=[],n,f,l=0,s=0;function c(){return e=e*16807%2147483647,e/2147483647}function i(C,y,R){return R=Math.max(0,Math.min(1,(R-C)/(y-C))),R*R*(3-2*R)}var h=[];for(n=0;n<9;n++)h.push([-.5+Math.pow(n/8,.8)*1.6+(c()-.5)*.1,(c()-.5)*.8]);for(n=0;n<t;n++){var m=h[Math.floor(Math.pow(c(),.75)*9)],v=Math.floor(c()*4),p=m[0]+(v-1.5)*.11,d=p+(c()-.5)*.3,b=(.8+c()*.5)*(1+Math.max(0,m[0])*.28),M=m[1]+(c()-.5)*.3,x=.5+c()*.8,g=(c()-.5)*.012,E=0,T=(c()-.5)*.012,P=[];for(f=0;f<o;f++){var F=f/(o-1),A=.12+(m[0]-.12)*i(0,.22,F)+(p-m[0])*i(.18,.5,F)+(d-p)*i(.45,.9,F)+x*F*F*F*(m[0]>.1?1:-.4)+Math.sin(F*9+n)*.04*F;P.push([g,E,T]),g-=Math.sin(A)*b/o,E+=Math.cos(A)*b/o,T+=M*i(.2,.7,F)*b/o,Math.abs(g)>l&&(l=Math.abs(g)),E>s&&(s=E)}a.push(P)}var w=Math.min(1.1/l,.95/s);a.forEach(function(C){C.forEach(function(y){y[0]*=w,y[1]*=w,y[2]*=w})});var U=0,N=-9;return a.forEach(function(C,y){var R=C[o-1],W=R[1]-Math.abs(R[0]+.3)*.8;W>N&&(N=W,U=y)}),{s:a,np:o,lit:U}})();function Yt(e,t){var o=t*(c0.np-1),a=Math.min(c0.np-2,Math.floor(o)),n=o-a,f=e[a],l=e[a+1];return[f[0]+(l[0]-f[0])*n,f[1]+(l[1]-f[1])*n,f[2]+(l[2]-f[2])*n]}function xt(e,t){var o=c0.s.length,a;return t>=.5?Yt(c0.s[e],t*2-1):(a=Yt(c0.s[e===c0.lit?e:(e*7+3)%o],1-t*2),[-a[0],-a[1],-a[2]])}function xe(e,t){var o=e/3,a=Y0(o),n=Wt(o),f=qt(o),l=Vt(o),s=zt(o),c;if(a<.87){var i=.5+(f-.5)*Math.pow(Math.abs(f*2-1),-.15);c=xt(Math.floor(n*c0.s.length)%c0.s.length,Math.max(0,Math.min(1,i))),c[0]+=(l-.5)*.0015,c[1]+=(s-.5)*.0015}else if(a<.91)c=xt(c0.lit,f),c[0]+=(l-.5)*.004,c[1]+=(s-.5)*.004;else{var h=Math.floor(n*9)%9,m=f*6.2832,v=l*2-1,p=Math.sqrt(1-v*v),d=s*s*s*(h===0||h===8?.06:h===4?.075:.028);c=xt(c0.lit,h/8),c=[c[0]+Math.cos(m)*p*d,c[1]+v*d,c[2]+Math.sin(m)*p*d]}t[e]=c[0],t[e+1]=c[1],t[e+2]=c[2]}function gt(e){var t=0,o;for(e.el=e.e.map(function(a){var n=e.n[a[0]],f=e.n[a[1]],l=Math.sqrt(Math.pow(n[0]-f[0],2)+Math.pow(n[1]-f[1],2)+Math.pow(n[2]-f[2],2));return t+=l*(.4+a[3]),t}),o=0;o<e.el.length;o++)e.el[o]/=t;for(t=0,e.nl=e.n.map(function(a){return t+=a[3]*a[3],t}),o=0;o<e.nl.length;o++)e.nl[o]/=t;return e}function buildHomeChapterGeometry(candles) {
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
var Mt,nortivoToolFigure;function Rt(e,t,o){var a=e/3,n=Y0(a),f=Wt(a),l=qt(a),s=Vt(a),c=zt(a),i,h,m,v=0;if(n<(o.segmentShare??.6)){for(;v<o.el.length-1&&o.el[v]<f;)v++;var p=o.e[v],d=o.n[p[0]],b=o.n[p[1]],M=1-l,x=b[0]-d[0],g=b[1]-d[1],E=b[2]-d[2],T=Math.sqrt(x*x+g*g+E*E)||1,P=Math.sin(3.14159*l)*.05*p[3];if(o.r){i=d[0]*M+b[0]*l,h=d[1]*M+b[1]*l,m=d[2]*M+b[2]*l;var F=Math.sqrt(i*i+h*h+m*m)||1,A=o.r*(1+p[2]*Math.sin(3.14159*l)*T)/F;i*=A,h*=A,m*=A,i+=(s-.5)*P,h+=(c-.5)*P,m+=(Y0(a*3.7)-.5)*P}else{var w=(d[0]+b[0])/2-g/T*p[2]*T*2,U=(d[1]+b[1])/2+x/T*p[2]*T*2;i=M*M*d[0]+2*M*l*w+l*l*b[0],h=M*M*d[1]+2*M*l*U+l*l*b[1],m=d[2]*M+b[2]*l,i+=-g/T*(s-.5)*P,h+=x/T*(s-.5)*P,m+=(c-.5)*P}}else{for(;v<o.nl.length-1&&o.nl[v]<f;)v++;var N=o.n[v],C=N[3],y,R;if(s<.42){var W=C>.6?6:4;y=Math.floor(l*W)/W*6.2832+.3,R=c*c*.16*C}else y=l*6.2832,R=c*c*c*.075*C;i=N[0]+Math.cos(y)*R,h=N[1]+Math.sin(y)*R,m=N[2]+(Y0(a*3.7)-.5)*R}t[e]=i,t[e+1]=h,t[e+2]=m}var n0=document.createElement("canvas"),u=n0.getContext("2d");n0.id="figs",n0.setAttribute("aria-hidden","true"),I.parentNode.insertBefore(n0,I.nextSibling);var ge=[null,["226,236,252","215,230,255","190,215,255"],["255,214,150","255,190,110","255,160,70"],["255,238,216","236,196,150","190,140,100"],["226,236,252","215,230,255","190,215,255"],null,["120,185,255","60,140,255","30,100,255"]],Tt=5,z,$=1,H=1;function B(){return Tt=Tt*16807%2147483647,Tt/2147483647}function X0(e){for(var t=[],o=0;o<e;o++)t.push({r:Math.sqrt(B()),tw:(B()-.5)*1.4,ph:B()*6.28,sp:.5+B()});return t}function createHomeGlowPainter(surface) {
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
var nortivoPaintGlow=createHomeGlowPainter(u),nortivoPaintRay=createHomeRayPainter(u),nortivoWindows=createHomeWindowPainter(u);
function g0(e,t,o,a){nortivoPaintGlow(e,t,o,a*$,z)}var nortivoTrailHead=[0,0],nortivoTrailTail=[0,0];
function At(e,t,o,a,n,f,l,s,c,i,h){var m=o-e,v=a-t,p=Math.sqrt(m*m+v*v)||1,d=-v/p,b=m/p,M=n.length?n[0]:(e+o)/2+d*n*p,x=n.length?n[1]:(t+a)/2+b*n*p,g=e+(M-e)*2/3,E=t+(x-t)*2/3,T=o+(M-o)*2/3,P=a+(x-a)*2/3;u.lineWidth=.55*H;var nortivoStrands=nortivoLightFigure?Math.ceil(f.length/2):f.length,nortivoStrandGain=nortivoLightFigure?1.75:1;for(var F=0;F<nortivoStrands;F++){var A=f[F],w=A.ph+c*A.sp*.5,U=l*A.r*Math.sin(w),N=l*A.r*Math.sin(w+2.6+A.tw);u.strokeStyle="rgba("+z[0]+","+Math.min(1,$*s*nortivoStrandGain*(.3+.7*(.5+.5*Math.cos(w)))).toFixed(3)+")",u.beginPath(),u.moveTo(e,t),u.bezierCurveTo(g+d*U,E+b*U,T+d*N,P+b*N,o,a),u.stroke()}function C(_,position){var L=1-_;position[0]=L*L*L*e+3*L*L*_*g+3*L*_*_*T+_*_*_*o;position[1]=L*L*L*t+3*L*L*_*E+3*L*_*_*P+_*_*_*a;return position}u.lineCap="round";for(var y=0;y<i;y++){for(var R=(c*(.1+y*.03)+h*.37+y*.41)%1,W=y%2,Q=0,trailStep=nortivoLightFigure?2:1;Q<12;Q+=trailStep){var i0=R-Q*.011,S=R-(Q+trailStep)*.011;if(S<0)break;var q=C(W?1-i0:i0,nortivoTrailHead),V=C(W?1-S:S,nortivoTrailTail);u.strokeStyle="rgba("+z[0]+","+($*(1-Q/12)*.8).toFixed(3)+")",u.lineWidth=1.3*H*(1-Q/14),u.beginPath(),u.moveTo(q[0],q[1]),u.lineTo(V[0],V[1]),u.stroke()}var d0=C(W?1-R:R,nortivoTrailHead);g0(d0[0],d0[1],9*H,.9)}}function Q0(e,t,o,a,n,f,l){var s=.5+.5*Math.sin(n*1.3+f*3);g0(e,t,o*(4.2+.6*s),(a?.26:.2)*l),g0(e,t,o*1.1,.9*l),g0(e,t,o*.42,l);for(var c=n*.07+f,i=a?6:4,h=0;h<i;h++){var m=c+h*6.2832/i,v=o*((a?h%3===0:h%2===0)?4.4+1.2*s:2.1+.5*s),p=(a?1:.7)*H;nortivoPaintRay(e,t,m,v,p,l*$,z)}}function Me(e,t){return{k:e,r:t.map(function(o){return{a:o[0],b:o[1],bow:o[2],st:X0(o[3]),wide:o[4],pu:o[5]}})}}var Re=(function(){var e=[[0,0,1,1]],t=[],o,a;for(o=0;o<7;o++){var n=o/7*6.2832+.3,f=.5+o%2*.1,l=e.length;e.push([Math.cos(n)*f,Math.sin(n)*f,1,B()*6]),t.push([0,l,o%2?.16:-.16,34,.04,2]);var s=2+o%2;for(a=0;a<s;a++){var c=n+(a-(s-1)/2)*.34,i=.36+a%2*.06;e.push([e[l][0]+Math.cos(c)*i,e[l][1]+Math.sin(c)*i,0,B()*6]),t.push([l,e.length-1,(a%2?1:-1)*.1,14,.02,1])}}return Me(e,t)})(),D0=(function(){var e=[],t=[],o=30,a,n,f={};for(a=0;a<o;a++){var l=1-(a+.5)/o*2,s=Math.sqrt(1-l*l),c=a*2.39996;e.push([Math.cos(c)*s,l,Math.sin(c)*s,a%5===0,B()*6])}for(a=0;a<o;a++){var i=[];for(n=0;n<o;n++)n!==a&&i.push([Math.pow(e[a][0]-e[n][0],2)+Math.pow(e[a][1]-e[n][1],2)+Math.pow(e[a][2]-e[n][2],2),n]);i.sort(function(h,m){return h[0]-m[0]}),[0,1,4].forEach(function(h){var m=i[h][1],v=Math.min(a,m)+"-"+Math.max(a,m);f[v]||(f[v]=1,t.push({a,b:m,st:X0(7),pu:t.length%3===0}))})}return{k:e,e:t}})(),K0=(function(){var e=[],t=.3,o;for(o=0;o<20;o++){var a=t,n=a+(B()-.42)*.2;(o===7||o===13)&&(n=a-.14-B()*.06);var f=Math.max(a,n)+B()*.07+.015,l=Math.min(a,n)-B()*.07-.015;e.push({o:a,c:n,h:f,l,ph:B()*6}),t=n}var s=9,c=-9;return e.forEach(function(i){s=Math.min(s,i.l),c=Math.max(c,i.h)}),e.forEach(function(i){["o","c","h","l"].forEach(function(h){i[h]=(i[h]-s)/(c-s)*1.2-.6})}),e.st=X0(12),e})(),J0=(function(){for(var e=[],t=-.98,o;t<.9;){var a=.09+B()*.09,n=1-Math.abs(t+a/2)*.75,f=(.35+B()*.5)*(.55+n*.75),l=Math.max(2,Math.round(a/.03)),s=Math.max(3,Math.round(f/.045)),c=[];for(o=0;o<l*s;o++)c.push(B()<.42?B()*6.28:-1);e.push({x:t,w:a,h:f,cols:l,rows:s,win:c,top:B()<.3?1:B()<.5?2:0,back:0}),t+=a+.012+B()*.02}var i=0;for(e.forEach(function(m,v){Math.abs(m.x+m.w/2)<Math.abs(e[i].x+e[i].w/2)&&(i=v)}),e[i].h=1,e[i].top=3,e[i].rows=22,e[i].win=[],o=0;o<e[i].cols*22;o++)e[i].win.push(B()<.5?B()*6.28:-1);var h=[];for(t=-.9;t<.85;t+=.13+B()*.1)h.push({x:t,w:.1+B()*.07,h:.3+B()*.45});return e.back=h,e.st=X0(30),e})(),A0=new Image;var nortivoChapterGeometry=buildHomeChapterGeometry(K0);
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
function loadHomeCryptoFigure(){
  if(A0.src||!x0.sign)return;
  A0.src=x0.sign;
  A0.decode?.().catch(function(){});
}function createHomeFrameLoop(render, keepAnimating) {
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
function homeSurfaceScale(width, height, density, pixelBudget) {
  return Math.min(density, Math.sqrt(pixelBudget / Math.max(1, width * height)));
}
function createHomeParticleBudget(max, min) {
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
var nortivoParticleBudget=createHomeParticleBudget(Y,nortivoLimits.minimum);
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
  // Keep the last detailed composition visible between scroll paints.
  if(nortivoFigureVisible&&nortivoScrolling&&e-nortivoFigurePaint<(nortivoLightFigure?.105:.077))return;
  nortivoFigurePaint=e;
  nortivoFigureVisible=true;
if(F0<1||h0<1)return;
var centerX=(o*.5+.5)*F0,centerY=(.5-a*.5)*h0,size=n*h0*.5*2.75/3.4;
var nextViewport=homeFigureViewport(F0,h0,centerX,centerY,size,window.devicePixelRatio,nortivoSoftware);
var viewport=keepHomeFigureViewport(nortivoFigureViewport,nextViewport,F0,h0,window.devicePixelRatio,nortivoSoftware);
nortivoFigureViewport=viewport;
var l=viewport.scale,s=Math.round(F0*l),c=Math.round(h0*l);
var width=Math.round(viewport.width*l),height=Math.round(viewport.height*l);
var bounds=[viewport.left,viewport.top,viewport.width,viewport.height].join(",");
if(bounds!==nortivoFigureBounds){
  nortivoFigureBounds=bounds;
  n0.style.translate=viewport.left+"px "+viewport.top+"px";
  n0.style.width=viewport.width+"px";
  n0.style.height=viewport.height+"px";
}
if(n0.width!==width)n0.width=width;
if(n0.height!==height)n0.height=height;
u.setTransform(1,0,0,1,0,0);
u.clearRect(0,0,width,height);
u.setTransform(1,0,0,1,-Math.round(viewport.left*l),-Math.round(viewport.top*l));
u.globalCompositeOperation="lighter";
var i=(o*.5+.5)*s,h=(.5-a*.5)*c,m=n*c*.5*2.75/3.4;H=l*Math.max(.8,Math.min(1.5,m/(330*l))),G&&G.css&&t[3]<.01&&(G.css="",G.c.style.display="none");for(var v=1;v<=6;v++){var p=t[v];if(!(v===5||p<.01)){$=p*p*f,z=ge[v];var d=m*(.94+.06*p);if(v===1) we(e,i,h,d);
else if(v===4){
  Ae(nortivoToolFigure,e,i,h,d,.17);
  paintHomeToolOrbits(u,nortivoToolFigure.screen,d,e,$,H);
}else if(v===2) Ae(Re,e,i,h,d*.98,.3);
else if(v===3) Le(e,i,h,d,m,s);
else ye(e,i,h,d);}}var b=t[5];if(b>.01)loadHomeCryptoFigure();if(b>.01&&A0.complete&&A0.naturalWidth){var M=m*(2.5+.12*b)*(1+.012*Math.sin(e*.35)),x=.9+.1*Math.sin(e*.6);u.globalAlpha=Math.min(1,b*b*f*x),u.drawImage(A0,i-M/2,h-M/2,M,M),u.globalAlpha=Math.min(1,b*b*f)*(.1+.08*Math.sin(e*.9+1)),u.drawImage(A0,i-M*.52,h-M*.52,M*1.04,M*1.04),u.globalAlpha=1}}function Ae(e,t,o,a,n,f){
var l=e.screen||(e.screen=e.k.map(function(){return [0,0]}));
for(var index=0;index<e.k.length;index++){
  var s=e.k[index],i=s[2]?.012:.02;
  l[index][0]=o+(s[0]+Math.sin(t*.42+s[3]*2)*i)*n;
  l[index][1]=a-(s[1]+Math.cos(t*.36+s[3]*3)*i)*n;
}e.r.forEach(function(s,c){At(l[s.a][0],l[s.a][1],l[s.b][0],l[s.b][1],s.bow,s.st,s.wide*n,f,t,s.pu,c)}),e.k.forEach(function(s,c){Q0(l[c][0],l[c][1],(s[2]?.024*s[2]:.012)*n,s[2],t,s[3],1)})}function createHomeOrbitGeometry(nodes, edges) {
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
// Geometry is stable. The globe still projects every point as it rotates.
var nortivoOrbit=createHomeOrbitGeometry(D0.k,D0.e);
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
var nortivoOrbitStrokes=createHomeOrbitStrokes(u);
function Ee(e,t,o,a){var n=e*.14+D[0]*.3,f=.3-D[1]*.1,l=Math.cos(n),s=Math.sin(n),c=Math.cos(f),i=Math.sin(f);function h(p,d,b,out){var M=p*l+b*s,x=-p*s+b*l,g=d*c-x*i,E=d*i+x*c,T=1/(1-E*.14);out[0]=t+M*a*T;out[1]=o-g*a*T;out[2]=E}var m=u.createRadialGradient(t,o,a*.9,t,o,a*1.16);m.addColorStop(0,"rgba("+z[2]+",0)"),m.addColorStop(.42,"rgba("+z[1]+","+(.16*$).toFixed(3)+")"),m.addColorStop(1,"rgba("+z[2]+",0)"),u.fillStyle=m,u.fillRect(t-a*1.2,o-a*1.2,a*2.4,a*2.4);var v=nortivoOrbit.projectedNodes;nortivoOrbitStrokes.begin(z[0],.55*H,$);
D0.k.forEach(function(p,index){h(p[0],p[1],p[2],v[index])});
D0.e.forEach(function(p,d){
  var path=nortivoOrbit.paths[d],x=path.projected,g,E=0;
  for(g=0;g<=10;g++){
    var sample=path.samples[g],out=x[g];
    h(sample[0],sample[1],sample[2],out);
    E+=out[2]/11;
  }var N=Math.max(0,Math.min(1,(E+.55)/.9)),C=.07+.38*N*N,y=x[10][0]-x[0][0],R=x[10][1]-x[0][1],W=Math.sqrt(y*y+R*R)||1,Q=-R/W,i0=y/W;if(u.lineWidth=.55*H,p.st.forEach(function(L,index){if(nortivoLightFigure&&index>=5)return;var a0=L.ph+e*L.sp*.5,K=.02*a*L.r*Math.sin(a0);nortivoOrbitStrokes.add(x,nortivoOrbit.wave,K,Q,i0,C*(nortivoLightFigure?1.22:1)*(.4+.6*(.5+.5*Math.cos(a0))),index)}),p.pu&&N>.5){var S=(e*.13+d*.37)%1,q=Math.min(9,Math.floor(S*10)),V=S*10-q,d0=x[q][0]+(x[q+1][0]-x[q][0])*V,_=x[q][1]+(x[q+1][1]-x[q][1])*V;g0(d0,_,8*H,.85*N)}}),nortivoOrbitStrokes.draw();D0.k.forEach(function(p,d){var b=Math.max(0,Math.min(1,(v[d][2]+.55)/.9));b<.5?g0(v[d][0],v[d][1],.02*a,.25+.5*b):Q0(v[d][0],v[d][1],(p[3]?.02:.011)*a,p[3],e,p[4],b)})}function X(e){return"rgba("+z[0]+","+($*e).toFixed(3)+")"}function we(e,t,o,a){var n=K0.length,f=1.64/n,l=f*.56,s=[],c=0,i,h=o+.74*a;function m(p){return t+(-.84+f*(p+.5))*a}function v(p){return o-(p*.98+.12)*a}for(u.lineWidth=.5*H,i=0;i<5;i++)u.strokeStyle=X(.07),u.beginPath(),u.moveTo(t-.86*a,v(-.6+i*.3)),u.lineTo(t+.86*a,v(-.6+i*.3)),u.stroke(),u.strokeStyle=X(.4),u.beginPath(),u.moveTo(t+.86*a,v(-.6+i*.3)),u.lineTo(t+.89*a,v(-.6+i*.3)),u.stroke();for(u.strokeStyle=X(.3),u.beginPath(),u.moveTo(t+.86*a,v(.66)),u.lineTo(t+.86*a,h),u.lineTo(t-.86*a,h),u.stroke(),K0.forEach(function(p,d){var b=p.c+(d===n-1?Math.sin(e*.9)*.05:0),M=b>=p.o,x=m(d),g=v(Math.max(p.o,b)),E=v(Math.min(p.o,b)),T=Math.max(2*H,E-g),P=v(Math.max(p.h,b)),F=v(Math.min(p.l,b));c+=b,d>=4&&(c-=K0[d-4].c),s.push([x,v(c/Math.min(d+1,4)+.1)]);var A=(.03+Math.abs(p.c-p.o)*.42+.02*Math.sin(p.ph))*a;if(u.fillStyle=X(M?.16:.3),u.fillRect(x-l*a/2,h-A,l*a,A),g0(x,(g+E)/2,l*a*(d===n-1?3:1.6),d===n-1?.22:.12),u.strokeStyle=X(.75),u.lineWidth=.8*H,u.beginPath(),u.moveTo(x,P),u.lineTo(x,g),u.moveTo(x,E),u.lineTo(x,F),u.stroke(),M)u.fillStyle=X(.1),u.fillRect(x-l*a/2,g,l*a,T),u.strokeStyle=X(.95),u.lineWidth=1.1*H,u.strokeRect(x-l*a/2,g,l*a,T);else{var w=u.createLinearGradient(0,g,0,g+T);w.addColorStop(0,X(.85)),w.addColorStop(1,X(.45)),u.fillStyle=w,u.fillRect(x-l*a/2,g,l*a,T)}if(d===n-1){var U=v(b);u.setLineDash([3*H,5*H]),u.strokeStyle=X(.45),u.lineWidth=.7*H,u.beginPath(),u.moveTo(t-.86*a,U),u.lineTo(t+.86*a,U),u.stroke(),u.setLineDash([]),Q0(t+.86*a,U,.018*a,1,e,1,1)}}),i=0;i<s.length-1;i++)At(s[i][0],s[i][1],s[i+1][0],s[i+1][1],0,K0.st,.014*a,.42,e,i%4===0?1:0,i)}function ye(e,t,o,a){nortivoWindows.begin();var n=o+.46*a,f=Math.sin(e*.2)*.012+D[0]*.03,l=a;a=a*.96,J0.back.forEach(function(s){var c=t+(s.x-f*.4)*a,i=s.w*a,h=s.h*a;u.fillStyle=X(.035),u.fillRect(c,n-h,i,h),u.strokeStyle=X(.2),u.lineWidth=.6*H,u.strokeRect(c,n-h,i,h)}),J0.forEach(function(s){var c=t+(s.x-f)*a,i=s.w*a,h=s.h*a*.3,m=u.createLinearGradient(0,n,0,n+h);m.addColorStop(0,"rgba("+z[1]+","+(.2*$).toFixed(3)+")"),m.addColorStop(1,"rgba("+z[2]+",0)"),u.fillStyle=m,u.fillRect(c+i*.08,n,i*.84,h)}),J0.forEach(function(s,c){var i=t+(s.x-f)*a,h=s.w*a,m=s.h*a,v=n-m,p=h/s.cols,d=m/s.rows,b,M;for(u.fillStyle="rgba(0,0,0,0.9)",u.globalCompositeOperation="source-over",u.fillRect(i,v,h,m),u.globalCompositeOperation="lighter",u.fillStyle=X(.05),u.fillRect(i,v,h,m),u.strokeStyle=X(.8),u.lineWidth=.9*H,u.beginPath(),u.moveTo(i,n),u.lineTo(i,v),u.lineTo(i+h,v),u.lineTo(i+h,n),u.stroke(),s.top===1&&(u.beginPath(),u.moveTo(i+h*.16,v),u.lineTo(i+h*.16,v-.05*a),u.lineTo(i+h*.84,v-.05*a),u.lineTo(i+h*.84,v),u.moveTo(i+h*.32,v-.05*a),u.lineTo(i+h*.32,v-.09*a),u.lineTo(i+h*.68,v-.09*a),u.lineTo(i+h*.68,v-.05*a),u.stroke()),s.top===2&&(u.beginPath(),u.moveTo(i+h/2,v),u.lineTo(i+h/2,v-.07*a),u.stroke()),s.top===3&&(u.beginPath(),u.moveTo(i,v),u.lineTo(i+h/2,v-.12*a),u.lineTo(i+h,v),u.moveTo(i+h/2,v-.12*a),u.lineTo(i+h/2,v-.24*a),u.stroke(),Q0(i+h/2,v-.24*a,.016*a,1,e,2,1)),b=0;b<s.rows;b++)for(M=0;M<s.cols;M++){var x=s.win[b*s.cols+M];if(x>=0)nortivoWindows.add(i+M*p+p*.3,v+b*d+d*.28,p*.4,d*.36,.35+.45*(.5+.5*Math.sin(e*.5+x)))}}),nortivoWindows.draw(z[0],$),At(t-1.06*a,n,t+1.06*a,n,0,J0.st,.008*a,.5,e,2,3),a=l}function prepareNortivoLogoMask(image) {
  const source = document.createElement('canvas');
  source.width = image.naturalWidth;
  source.height = image.naturalHeight;
  const context = source.getContext('2d');
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, source.width, source.height);
  const { data } = pixels;
  let left = source.width;
  let top = source.height;
  let right = -1;
  let bottom = -1;

  for (let y = 0; y < source.height; y++) {
    for (let x = 0; x < source.width; x++) {
      const index = (y * source.width + x) * 4;
      const light = Math.max(0, data[index] - 16) * data[index + 3] / 255;
      data[index] = data[index + 1] = data[index + 2] = light;
      data[index + 3] = 255;
      if (light < 12) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }

  if (right < left) return source;
  const width = right - left + 1;
  const height = bottom - top + 1;
  const padding = Math.ceil(Math.max(width, height) * 0.08);
  const mask = document.createElement('canvas');
  mask.width = width + padding * 2;
  mask.height = height + padding * 2;
  mask.getContext('2d').putImageData(pixels, padding - left, padding - top);
  return mask;
}
function Pe(e){var t=prepareNortivoLogoMask(e),o=t.getContext("2d");e=t;var a=o.getImageData(0,0,t.width,t.height).data,n=t.width,f=0;m0=t.width,J=t.height,ct=e,q0=m0/J,(function l(){for(var s=performance.now()+12;f<Y-U0;){var c=f*3;if(l0[1]&&Rt(c,l0[1],Mt[0]),l0[2]&&xe(c,l0[2]),l0[3]&&Rt(c,l0[3],Mt[2]),l0[4]&&Rt(c,l0[4],Mt[3]),j0[f]=Z(),z0[f]=Z(),s0[f*4]=Z(),s0[f*4+1]=Z(),s0[f*4+2]=Z()*Z(),s0[f*4+3]=.55+.45*Z(),f++,!(f&4095)&&performance.now()>s){setTimeout(l,0);return}}for(;f<Y;f++){for(var i=f*3,h=(Z()-.5)*6.4,m=(Z()-.5)*3.4,v=-2.6+Z()*4.6,p=0;p<nortivoSlots.length;p++){const positions=l0[nortivoSlots[p]];positions[i]=h;positions[i+1]=m;positions[i+2]=v;}j0[f]=h,z0[f]=m,s0[f*4]=Z(),s0[f*4+1]=(v+2.6)/4.6,s0[f*4+2]=Z(),s0[f*4+3]=2}for(const d of nortivoSlots){var b=r.createBuffer();r.bindBuffer(r.ARRAY_BUFFER,b),r.bufferData(r.ARRAY_BUFFER,l0[d],r.STATIC_DRAW),B0.push([b,r.getAttribLocation(r0,"a"+d)]),l0[d]=null}var M=bt/J,x=new Float32Array(m0+1),g=new Float32Array(m0*(J+1)),E=0;function T(){var P=0,F=0,A,w,U;for(A=0;A<m0;A++){for(U=0,g[A*(J+1)]=0,w=0;w<J;w++){var N=a[((F+w)*n+P+A)*4]/255;U+=N>.045?.3+.7*N:0,g[A*(J+1)+w+1]=U}x[A+1]=x[A]+U}var C=x[m0],y=new Int16Array(Y*2),R=0;(function W(){for(var Q=performance.now()+12;R<Y-U0;){for(var i0=j0[R]*C,S=0,q=m0-1,V;S<q;)V=S+q>>1,x[V+1]<=i0?S=V+1:q=V;for(var d0=x[S+1]-x[S],_=d0>0?(i0-x[S])/d0:.5,L=S*(J+1),a0=z0[R]*g[L+J],K=0,b0=J-1;K<b0;)V=K+b0>>1,g[L+V+1]<=a0?K=V+1:b0=V;var L0=g[L+K+1]-g[L+K],N0=L0>0?(a0-g[L+K])/L0:.5;if(y[R*2]=(S+_-m0/2)*M*1e4,y[R*2+1]=((J-K-N0)*M-bt/2)*1e4,s0[R*4+3]=a[(K*n+S)*4]/255,R++,!(R&4095)&&performance.now()>Q){setTimeout(W,0);return}}for(;R<Y;R++)y[R*2]=j0[R]*1e4,y[R*2+1]=z0[R]*1e4;var y0=r.createBuffer();r.bindBuffer(r.ARRAY_BUFFER,y0),r.bufferData(r.ARRAY_BUFFER,y,r.STATIC_DRAW),dt.push(y0),++E<V0?setTimeout(T,0):(ht=r.createBuffer(),r.bindBuffer(r.ARRAY_BUFFER,ht),r.bufferData(r.ARRAY_BUFFER,s0,r.STATIC_DRAW),Et=performance.now(),document.documentElement.classList.add("is-live"),nortivoSceneReady=true,nortivoHomeFrames.invalidate(),
prepareHomePlanetNearSection(document.querySelector("section#crypto"),loadHomeCryptoFigure,function(){return Boolean(A0.src)}))})()}T()})()}var F0=0,h0=0,p0=1,Et=0,t0=0,D=[0,0],Z0=[0,0],_0=[].slice.call(document.querySelectorAll(".sec")),wt=[].slice.call(document.querySelectorAll(".rail a")),v0=[],yt=0,Xt=0,Qt=0;function Pt(){nortivoFigureViewport=null;F0=I.clientWidth,h0=I.clientHeight,nortivoSetSceneDensity(),$0()}
function nortivoSetSceneDensity(){
  var budget=nortivoSoftware?630000:2050000;
  if(nortivoBackgroundConstrained) budget=nortivoSoftware?350000:780000;
  p0=homeSurfaceScale(F0,h0,Math.min(nortivoSoftware?1:1.6,window.devicePixelRatio||1),budget);
  nortivoResizeScene(Math.round(F0*p0),Math.round(h0*p0));
}function nortivoResizeScene(width,height){
  if(I.width!==width) I.width=width;
  if(I.height!==height) I.height=height;
  r.viewport(0,0,width,height);
}
function $0(){yt=innerHeight;for(var e=0;e<_0.length;e++)v0[e]=[_0[e].offsetTop,_0[e].offsetHeight,+_0[e].getAttribute("data-shape")];tt&&(Xt=tt.offsetTop,Qt=tt.offsetHeight),nortivoScrollTop=null,nortivoHomeFrames.invalidate()}addEventListener("resize",Pt),addEventListener("load",$0),document.addEventListener("visibilitychange",function(){Ht=0,nortivoPendingFigure=null,nortivoSceneCadence.reset(),clearTimeout(nortivoIdleFrame),nortivoHomeFrames.visibilityChanged()}),document.fonts&&document.fonts.ready&&document.fonts.ready.then($0),window.ResizeObserver&&new ResizeObserver($0).observe(document.getElementById("main")||document.body),addEventListener("pointermove",function(e){if(u0||e.pointerType==="touch")return;Z0[0]=e.clientX/innerWidth*2-1,Z0[1]=-(e.clientY/innerHeight*2-1),nortivoLastInput=performance.now(),nortivoHomeFrames.invalidate()},{passive:!0});var E0=0,tt=document.querySelector(".statement"),Kt=[].slice.call(document.querySelectorAll(".statement .w")),G=null;function prepareHomePlanetNearSection(section, prepare, isPrepared) {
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
function _e(){var e=document.createElement("canvas"),t=e.getContext("webgl",{alpha:!0,premultipliedAlpha:!0,antialias:!1});if(G={ok:0,c:e,g:t,css:""},!t)return;e.id="planet",e.setAttribute("aria-hidden","true"),e.style.cssText="position:fixed;left:0;top:0;pointer-events:none;display:none;transform-origin:0 0",n0.parentNode.insertBefore(e,n0.nextSibling);var o="attribute vec2 a; varying vec2 p; void main(){ p=a; gl_Position=vec4(a,0.0,1.0); }",a=["precision highp float; varying vec2 p; uniform sampler2D T,Tr; uniform float uRot,uPx; uniform vec2 uTilt;","const float R=0.42, F=0.902, R0=1.2, R1=2.3;","vec3 toP(vec3 v){ float c=cos(uTilt.x),s=sin(uTilt.x); v=vec3(c*v.x+s*v.y,-s*v.x+c*v.y,v.z); c=cos(uTilt.y); s=sin(uTilt.y); return vec3(v.x,c*v.y-s*v.z,s*v.y+c*v.z); }","vec4 ring(float r){ if(r<R0||r>R1) return vec4(0.0); return texture2D(Tr,vec2((r-R0)/(R1-R0),0.5)); }","vec4 shade(vec2 q){ vec3 o=toP(vec3(q,4.0)), d=toP(vec3(0.0,0.0,-1.0)), L=toP(normalize(vec3(-0.66,0.3,0.69)));","  vec3 os=vec3(o.x,o.y/F,o.z), ds=vec3(d.x,d.y/F,d.z); float a=dot(ds,ds), b=dot(os,ds), dc=b*b-a*(dot(os,os)-R*R); float ts=dc>0.0?(-b-sqrt(dc))/a:-1.0;","  float tr=-o.y/d.y; vec3 pr=o+d*tr; vec4 k=ring(length(pr.xz)/R); vec3 rc=k.rgb*1.04;","  if(k.a>0.0){ vec3 o2=vec3(pr.x,pr.y/F,pr.z), l2=vec3(L.x,L.y/F,L.z); float a2=dot(l2,l2), b2=dot(o2,l2), d2=b2*b2-a2*(dot(o2,o2)-R*R); rc*=1.0-0.94*smoothstep(0.0,0.0035,d2)*step(b2,0.0); }","  if(ts<0.0) return vec4(rc*k.a,k.a);","  vec3 P=o+d*ts, n=normalize(vec3(P.x,P.y/(F*F),P.z)); float dl=clamp(dot(n,L)*1.1+0.08,0.0,1.0);","  vec3 col=texture2D(T,vec2(atan(P.x,P.z)/6.2831853+uRot,0.5-asin(clamp(P.y/(R*F),-1.0,1.0))/3.1415927)).rgb; col=pow(col,vec3(1.08))*1.05;","  col*=pow(dl,0.85)*mix(0.5,1.0,pow(max(dot(n,-d),0.0),0.4));","  float tl=-P.y/L.y; if(tl>0.0){ vec3 s2=P+L*tl; col*=1.0-0.78*ring(length(s2.xz)/R).a; }","  col+=vec3(1.0,0.9,0.74)*pow(1.0-max(dot(n,-d),0.0),5.0)*0.08*dl;","  if(k.a>0.0&&tr<ts) col=mix(col,rc,k.a);","  return vec4(col,1.0); }","void main(){ vec4 s=vec4(0.0); for(int i=0;i<2;i++) for(int j=0;j<2;j++) s+=shade(p+(vec2(float(i),float(j))-0.5)*uPx); gl_FragColor=s*0.25; }"].join(`
`);function n(i,h){var m=t.createShader(i);return t.shaderSource(m,h),t.compileShader(m),t.getShaderParameter(m,t.COMPILE_STATUS)||console.error(t.getShaderInfoLog(m)),m}var f=t.createProgram();if(t.attachShader(f,n(t.VERTEX_SHADER,o)),t.attachShader(f,n(t.FRAGMENT_SHADER,a)),t.linkProgram(f),!t.getProgramParameter(f,t.LINK_STATUS))return;t.useProgram(f);var l=t.createBuffer();t.bindBuffer(t.ARRAY_BUFFER,l),t.bufferData(t.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),t.STATIC_DRAW);var s=t.getAttribLocation(f,"a");t.enableVertexAttribArray(s),t.vertexAttribPointer(s,2,t.FLOAT,!1,0,0),G.u={rot:t.getUniformLocation(f,"uRot"),px:t.getUniformLocation(f,"uPx"),tilt:t.getUniformLocation(f,"uTilt")},t.uniform1i(t.getUniformLocation(f,"T"),0),t.uniform1i(t.getUniformLocation(f,"Tr"),1);function c(i,h,m,v){var p=new Image;p.onload=function(){t.activeTexture(t.TEXTURE0+h);var d=t.createTexture();t.bindTexture(t.TEXTURE_2D,d),t.texImage2D(t.TEXTURE_2D,0,m,m,t.UNSIGNED_BYTE,p),t.generateMipmap(t.TEXTURE_2D),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MIN_FILTER,t.LINEAR_MIPMAP_LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MAG_FILTER,t.LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_S,v),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_T,t.CLAMP_TO_EDGE),G.ok++,nortivoHomeFrames.invalidate()},p.src=i}c(x0.saturn,0,t.RGB,t.REPEAT),c(x0.ring,1,t.RGBA,t.CLAMP_TO_EDGE)}function homePlanetRows(size, roll, tilt) {
  // The sphere fits within .42 clip units. Project the outer ring's radius
  // onto the vertical axis and allow for the shader's subpixel samples.
  const ringRadius = .42 * 2.3 * Math.hypot(Math.sin(roll), Math.cos(roll) * Math.sin(tilt));
  const radius = Math.max(.42, ringRadius);
  const bottom = Math.max(0, Math.floor((1 - radius) * size / 2) - 2);
  const top = Math.min(size, Math.ceil((1 + radius) * size / 2) + 2);
  return [bottom, top - bottom];
}
function Le(e,t,o,a,fullSize,sceneWidth){G||_e();var n=Math.round(2.05*a),f=Math.max(64,Math.min(nortivoSoftware?850:1400,Math.round(2.05*fullSize)));if(g0(t,o,.7*a,.06),!(G.ok<2)){var l=G.g,s=G.c;var planetResize=s.width!==f;
if(planetResize){s.width=s.height=f;l.viewport(0,0,f,f)}
if(planetResize||G.painted===undefined||e-G.painted>=(nortivoScrolling?.15:.05)){
G.painted=e;
l.uniform1f(G.u.rot,e*.006+.2+D[0]*.03),l.uniform1f(G.u.px,1/f),l.uniform2f(G.u.tilt,.24,-.4+D[1]*.04);
var rows=homePlanetRows(f,.24,-.4+D[1]*.04);
l.clearColor(0,0,0,0);
l.clear(l.COLOR_BUFFER_BIT);
l.enable(l.SCISSOR_TEST);
l.scissor(0,rows[0],f,rows[1]);
l.drawArrays(l.TRIANGLE_STRIP,0,4);
l.disable(l.SCISSOR_TEST);
}
var c=F0/sceneWidth;
var transform="translate3d("+((t-n/2)*c).toFixed(1)+"px,"+((o-n/2)*c).toFixed(1)+"px,0) scale("+n*c/f+")";
var opacity=Math.min(1,$).toFixed(3);
if(!G.css) s.style.display="block";
if(transform!==G.css){G.css=transform;s.style.transform=transform}
if(opacity!==G.opacity){G.opacity=opacity;s.style.opacity=opacity}}}var Jt=[],Zt=-1,$t=-1,Ie=_0.map(function(e){return"#"+e.id}),te=new Float32Array(16),ee=new Float32Array(24),ae=new Float32Array(8),w0=null;
var nortivoScrollTop=null,nortivoLastScroll=-Infinity,nortivoScrolling=false;
var nortivoCopyNodes=_0.map(function(section){return section.querySelector(".sec__in")});
var nortivoSceneReady=false,nortivoLastInput=-Infinity,nortivoIdleFrame=null,nortivoFigureViewport=null,nortivoBackgroundConstrained=false;
function homeFigureViewport(width, height, centerX, centerY, size, dpr, software) {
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
function createHomeSceneCadence(conserve = false) {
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
var nortivoSceneCadence=createHomeSceneCadence(nortivoConserveParticles);
var nortivoLightFigure=false,nortivoFigurePaint=-Infinity,nortivoFigureBounds="",nortivoReducedRetry=null;
function keepHomeFigureViewport(previous, next, width, height, dpr, software) {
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
function nortivoNeedsContinuousFrames(time){
  return nortivoSceneReady&&(window.__clock!=null||(!u0&&(
    time-Et<j*1000||time-nortivoLastInput<1600||nortivoPendingFigure!==null
  )));
}
function nortivoRenderFrame(time){
  clearTimeout(nortivoIdleFrame);
  nortivoUpdateCopy();
  if(!nortivoSceneReady)return;
  nortivoPaintScene(time);
  if(!u0&&t0<v0.length-1.001&&!nortivoNeedsContinuousFrames(time)){
    // Keep a quiet ambient drift without a full-speed idle draw loop.
    nortivoIdleFrame=setTimeout(function(){
      nortivoSceneCadence.resumeFrameClock();
      nortivoHomeFrames.invalidate();
    },120);
  }
}
var nortivoHomeFrames=createHomeFrameLoop(nortivoRenderFrame,nortivoNeedsContinuousFrames);
nortivoHomeFrames.start();
var nortivoPendingFigure=null;
function homeChapterDetailOpacity(weight) {
  // The particle cloud carries the middle of the morph. Only the nearer chapter has crisp detail.
  const amount = Math.min(1, Math.max(0, (weight - 0.5) * 2));
  return amount * amount * (3 - 2 * amount);
}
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
  if(changed||u0||window.__clock!=null){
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
function nortivoPaintScene(time){
  if (window.__clock!=null) { re(time,0); return }
  var scrolling=time-nortivoLastScroll<170;
  var gap=nortivoSceneCadence.frame(time,scrolling||u0,!u0&&time-Et<j*1000);
  if (gap===null) {
    nortivoFlushFigure();
    if (u0&&nortivoReducedRetry===null) nortivoReducedRetry=setTimeout(function(){
      nortivoReducedRetry=null;
      nortivoHomeFrames.invalidate();
    },45);
    return;
  }
  clearTimeout(nortivoReducedRetry);
  nortivoReducedRetry=null;
  nortivoLightFigure=scrolling&&nortivoSceneCadence.limited(time);
  // Give the high-resolution figure its own frame when WebGL is waiting.
  // Consecutive WebGL paints still include the latest figure instead of
  // holding it until the introductory animation ends.
  var target=Oe(),figureWaiting=nortivoPendingFigure!==null;
  var settled=Math.abs(target[0]-t0)<.001&&Math.abs(target[1]-E0)<.002&&
    Math.abs(Z0[0]-D[0])<.002&&Math.abs(Z0[1]-D[1])<.002;
  // The long record section holds the same mark as the copy scrolls past.
  // Keep its drift, but give the browser those frames when composition is steady.
  if(!u0&&time-Et>=j*1000&&settled&&time-Ht<110){
    nortivoFlushFigure();
    return;
  }
  var constrained=nortivoBackgroundConstrained;
  if(scrolling&&nortivoSceneCadence.limited(time)) constrained=true;
  if(settled&&time-nortivoLastScroll>=750) constrained=false;
  if(constrained!==nortivoBackgroundConstrained){
    // Resize only when entering pressure or returning to a settled scene.
    // The independent figure surface keeps its existing pixel budget.
    nortivoBackgroundConstrained=constrained;
    nortivoSetSceneDensity();
  }
  re(time,gap,target);
  if(figureWaiting)nortivoFlushFigure();
}
addEventListener("scroll",function(){
  nortivoLastInput=nortivoLastScroll=performance.now();
  nortivoHomeFrames.invalidate();
},{passive:true});
nortivoMotion.addEventListener("change",function(event){
  u0=event.matches;
  nortivoPendingFigure=null;
  nortivoSceneCadence.reset();
  nortivoScrollTop=null; Jt=[];
  if(u0){D=[0,0];Z0=[0,0]}
  nortivoHomeFrames.invalidate();
});
A0.addEventListener("load",nortivoHomeFrames.invalidate);
Pt();var Se=[[.05,.06,.08],[.04,.07,.13],[.03,.09,.1],[.11,.07,.035],[.13,.06,.03],[.12,.07,.02],[.06,.065,.08]],ke=[.05,.06,.08];function Oe(){for(var e=window.scrollY||document.documentElement.scrollTop,t=yt,o=0,a=0,n=0;n<v0.length;n++){var f=v0[n][0],l=v0[n][1];if(e+1<f)break;var i=Math.min(1,Math.max(0,(e-f-(l-t))/t));o=n+(v0[n+1]?i:0),a=n===0?Math.min(1,(e-f)/(t*.8)):1}return[o,a]}function re(e,displayGap,target){window.__clock!=null&&(e=window.__clock,Et=0);nortivoScrolling=!u0&&window.__clock==null&&e-nortivoLastScroll<180;var t=(e-Et)/1e3,o=target||Oe(),elapsed=Ht?e-Ht:16.7,step=window.__clock!=null?1:Math.max(.2,Math.min(4,elapsed/16.7));t0=o[0];E0=o[1];var n=Math.floor(t0),f=Math.min(n+1,v0.length-1),l=t0-n;n=v0[n][2],f=v0[f][2],n===f&&(l=0);function c(se){return(n===se?1-l:0)+(f===se?l:0)}var pointerStep=1-Math.pow(.95,step); D[0]+=(Z0[0]-D[0])*pointerStep,D[1]+=(Z0[1]-D[1])*pointerStep;for(var i=F0/h0,h=i<.85,m=u0?0:t,v=1,p=[0,0,m*.14+D[0]*.3,.3+D[1]*-.1,Math.sin(m*.21+1)*.2+D[0]*.25,.1+D[1]*-.1,Math.sin(m*.19+2)*.22+D[0]*.25,.26+D[1]*-.1,Math.sin(m*.2+3)*.22+D[0]*.25,.26+D[1]*-.1,0,0,0,0,0,0],d=h?2.05:1,b=h?Math.min(.42,i*.9):Math.min(1,i*.62),M=h?0:Math.min(.8,i*.43),x=h?.4:.06,g=[1,1,1,1,1,1,1,0],E=[],T=0;T<8;T++)E.push(M*g[T]*(T===0?.86:1),x+(h&&(T===4||T===1)?Math.max(0,Math.min(.26,(750-h0)/430)):0),0);var P=l*l*(3-2*l),F=(E[n*3]*(1-P)+E[f*3]*P)*2.75/3.4/i,A=(E[n*3+1]*(1-P)+E[f*3+1]*P)*2.75/3.4,w=bt/2*b*d*2.75/3.4,U=w*q0/i,N=E[0]*2.75/3.4/i,C=E[1]*2.75/3.4,y=C-w*.955,R=c(7),W=Math.max((1-E0)*c(0),Math.max(0,(R-.3)/.7)),Q=(h&&R===0?(h0<690?-.43:-.34):h?-.12:-.3)-(R>0?0:E0*.55);r.disable(r.BLEND);for(var i0=0;i0<7;i0++)r.disableVertexAttribArray(i0);w0||(w0={bq:r.getAttribLocation(ut,"aQ"),sq:r.getAttribLocation(ft,"aQ"),fa:r.getAttribLocation(r0,"aFa"),r:r.getAttribLocation(r0,"aR")}),r.useProgram(ut),r.bindBuffer(r.ARRAY_BUFFER,lt);var S=w0.bq;r.enableVertexAttribArray(S),r.vertexAttribPointer(S,2,r.FLOAT,!1,0,0),r.uniform4f(o0.uBox,0,0,1,1),r.uniform2f(o0.uRes,I.width,I.height),r.uniform2f(o0.uC,F,A),r.uniform1f(o0.uTime,m);var q=u0||!k?1:Math.min(1,Math.max(0,(t-.2)/j));r.uniform1f(o0.uOpen,1-Math.pow(1-q,2.2)),r.uniform1f(o0.uHor,W),r.uniform2f(o0.uH,0,Q),r.uniform1f(o0.uR,h?2.2:3.4),r.uniform1f(o0.uGlobe,0),r.uniform1f(o0.uGR,.82*b*2.75/3.4),r.uniform1f(o0.uAspect,i),r.drawArrays(r.TRIANGLE_STRIP,0,4);var V=c(0)+c(7),d0=u0?1:Math.min(1,t/3.4),_=Math.max(0,Math.min(1,(V-.86)/.14))*Math.max(0,Math.min(1,(d0-.8)/.2));if(_=Math.max(0,Math.min(1,(c(0)-.86)/.14))*Math.max(0,Math.min(1,(E0-.95)/.05)),_=_*_*(3-2*_),ct&&!O0){O0=r.createTexture();r.bindTexture(r.TEXTURE_2D,O0),r.texImage2D(r.TEXTURE_2D,0,r.RGBA,r.RGBA,r.UNSIGNED_BYTE,ct),r.texParameteri(r.TEXTURE_2D,r.TEXTURE_MIN_FILTER,r.LINEAR),r.texParameteri(r.TEXTURE_2D,r.TEXTURE_MAG_FILTER,r.LINEAR),r.texParameteri(r.TEXTURE_2D,r.TEXTURE_WRAP_S,r.CLAMP_TO_EDGE),r.texParameteri(r.TEXTURE_2D,r.TEXTURE_WRAP_T,r.CLAMP_TO_EDGE)}if(_>.003&&O0){r.enable(r.BLEND),r.blendFunc(r.ONE,r.ONE),r.useProgram(ft),r.bindBuffer(r.ARRAY_BUFFER,lt);var b0=w0.sq;r.enableVertexAttribArray(b0),r.vertexAttribPointer(b0,2,r.FLOAT,!1,0,0),r.activeTexture(r.TEXTURE0),r.bindTexture(r.TEXTURE_2D,O0),r.uniform1i(W0.uTex,0),r.uniform1f(W0.uAlpha,_),r.uniform1f(W0.uFlip,0);var L0=F,N0=A,y0=Math.max(8,Math.round(w*h0*p0))/(h0*p0),_t=y0*q0/i;L0=Math.round((L0*.5+.5)*I.width-_t*I.width/2)/I.width*2-1+_t,N0=Math.round((N0*.5+.5)*I.height-y0*I.height/2)/I.height*2-1+y0,r.uniform4f(W0.uBox,L0,N0,_t,y0),r.drawArrays(r.TRIANGLE_STRIP,0,4)}r.useProgram(r0);r.disableVertexAttribArray(w0.bq);r.disableVertexAttribArray(w0.sq);for(var S0=0;S0<B0.length;S0++)r.bindBuffer(r.ARRAY_BUFFER,B0[S0][0]),r.enableVertexAttribArray(B0[S0][1]),r.vertexAttribPointer(B0[S0][1],3,r.FLOAT,!1,0,0);var ne=w0.fa;r.bindBuffer(r.ARRAY_BUFFER,dt[0]),r.enableVertexAttribArray(ne),r.vertexAttribPointer(ne,2,r.SHORT,!1,0,0),r.uniform1f(O.uImg,_),r.uniform1f(O.uFt,0),r.uniform1f(O.uHV,Math.min(1,Math.max(.01,(T0?.2:.4)*(w*h0*p0)*(w*h0*p0*m0/J)/Y))),r.uniform1f(O.uNight,E0),r.uniform1f(O.uHS,d),r.uniform2f(O.uHc,0,Q),r.uniform1f(O.uRr,h?2.2:3.4);var ue=w0.r;r.bindBuffer(r.ARRAY_BUFFER,ht),r.enableVertexAttribArray(ue),r.vertexAttribPointer(ue,4,r.FLOAT,!1,0,0),r.uniform1f(O.uA,n),r.uniform1f(O.uB,f),r.uniform1f(O.uT,l),r.uniform1f(O.uTime,m),r.uniform1f(O.uAspect,i),r.uniform1f(O.uDpr,p0);var Ce=u0?1:Math.min(1,t/3.4);r.uniform1f(O.uIntro,1-Math.pow(1-Ce,3)),r.uniform1f(O.uObj,b),r.uniform1f(O.uPx,p0*h0/900*(T0?1.15:1)),r.uniform1f(O.uVis,1);var I0=jt[n],Lt=jt[f];r.uniform3f(O.uCol,I0[0]+(Lt[0]-I0[0])*P,I0[1]+(Lt[1]-I0[1])*P,I0[2]+(Lt[2]-I0[2])*P),te.set(p),ee.set(E);for(var k0=0;k0<8;k0++)ae[k0]=n===k0&&l<1||f===k0&&l>0?1:0;r.uniform2fv(O.uRot,te),r.uniform3fv(O.uOff,ee),r.uniform1fv(O.uOn,ae),r.uniform2f(O.uPtr,D[0],D[1]);var et=n===0&&(l===0||f===0)&&(E0<.002||_>.998)||f===7&&l===1,fe=displayGap;Ht=e;f0=nortivoParticleBudget.update(fe,!et&&!u0&&window.__clock==null);var drawCount=nortivoScrolling?Math.min(f0,nortivoLimits.scrolling):f0;r.uniform1f(O.uGain,Math.min(5,.3*16e5/drawCount)*(T0?.2:1)),r.enable(r.BLEND),r.blendFunc(r.ONE,r.ONE),et||r.drawArrays(r.POINTS,0,Math.min(drawCount,Y-U0)),r.drawArrays(r.POINTS,Y-U0,U0);nortivoQueueFigure(u0?4:t,[0,c(1),c(2),c(3),c(4),c(5),c(6)],F,A,b)}
function nortivoUpdateCopy(){
var H0=window.scrollY||0;if(yt>0&&H0!==nortivoScrollTop){nortivoScrollTop=H0;for(var M0=yt,at=0,le=1e9,R0=0;R0<v0.length;R0++){var rt=v0[R0][0],Ot=v0[R0][1],De=rt+Ot-M0/2,ot=Math.abs(H0+M0/2-De)/M0;Ot>M0*1.2&&(ot=Math.max(0,(H0<rt?rt-H0:H0+M0-rt-Ot)/M0));var amount=Math.max(0,1-ot*2.4),copy=nortivoCopyNodes[R0],previous=Jt[R0];
var Bt=amount.toFixed(3);
if(copy&&Bt!==previous){
  Jt[R0]=Bt;
  copy.style.opacity=(.06+.94*amount).toFixed(3);
  copy.style.transform=u0?"none":"translateY("+((1-amount)*32).toFixed(2)+"px)";
}
if(ot<le){le=ot;at=R0}}if(at!==$t){$t=at;markHomeRailLocation(wt,Ie[at]);}if(tt){var Ne=(H0-Xt+M0*.55)/(Qt-M0*.35),Ut=Kt.length,Ct=Math.max(0,Math.min(Ut,Math.ceil(Ne*(Ut+2)-1)));if(Ct!==Zt){Zt=Ct;for(var it=0;it<Ut;it++)Kt[it].classList.toggle("lit",it<Ct)}}}}var Ft=new Image;Ft.onload=function(){Pe(Ft)},Ft.src=x0.mark})(),(function(){var I=matchMedia("(prefers-reduced-motion: reduce)").matches,r=!1;document.addEventListener("click",function(k){var j=k.target.closest&&k.target.closest("a[href]");if(!(!j||r)){var x0=j.getAttribute("href");if(!(!x0||x0.charAt(0)==="#"||j.target||k.metaKey||k.ctrlKey||k.shiftKey||k.altKey||k.button)&&j.origin===location.origin){try{sessionStorage.setItem("nortivo-edition-arrive",String(Date.now()))}catch(u0){}I||(k.preventDefault(),r=!0,document.documentElement.classList.add("is-leaving"),setTimeout(function(){location.href=j.href},640))}}}),addEventListener("pageshow",function(k){k.persisted&&(r=!1,document.documentElement.classList.remove("is-leaving"))})})();
