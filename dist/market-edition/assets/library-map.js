(function(){var g=document.querySelector(".lib-map");if(!g)return;var dt=[].slice.call(document.querySelectorAll("[data-lib-item]")),K=[].slice.call(document.querySelectorAll(".chip[data-lib-tag]"));if(dt.length<3||K.length<3)return;var _=g.querySelector("canvas"),r=_.getContext("2d"),tt=g.querySelector(".lib-map__names"),W=g.querySelector(".lib-map__card");if(!r)return;function createCanvasSceneFrames(draw, animate) {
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
function canvasNearbyDistance(x, y, limit) {
  // Repulsion only uses distances inside this radius. Reject far pairs before
  // the square root while keeping the exact force and pair-processing order.
  return Math.abs(x) < limit && Math.abs(y) < limit ? Math.hypot(x, y) || 1 : limit;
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
var libraryMotion=matchMedia("(prefers-reduced-motion: reduce)"),O=libraryMotion.matches,vt=3;
var libraryGlow=canvasGlowSprite("215,230,255","180,210,255",.45),librarySpark=canvasSparkSprite();
W.style.left="0";W.style.top="0";function E(){return vt=vt*16807%2147483647,vt/2147483647}function Bt(t){for(var n=[],i=0;i<t;i++)n.push({r:Math.sqrt(E()),tw:(E()-.5)*1.6,ph:E()*6.28,sp:.5+E()*.7});return n}function jt(t){for(var n=[],i=0;i<t;i++)n.push({tilt:E()*3.14,sq:.25+E()*.75,r:.6+E()*.7,sp:(E()<.5?-1:1)*(.2+E()*.5),ph:E()*6.28,len:2.2+E()*3.2});return n}var P=[],pt={};K.forEach(function(t){var n=t.getAttribute("data-lib-tag");if(n!=="all"){var i=document.createElement("span");i.className="lib-map__name",i.textContent=t.firstChild.textContent.trim();var e=document.createElement("i");i.appendChild(e),tt.appendChild(i);var l={k:n,chip:t,el:i,cnt:e,ph:E()*6.28,n:0,kn:jt(7),singles:[]};P.push(l),pt[n]=l}}),P.forEach(function(t,n){t.a=-Math.PI/2+n/P.length*6.2832});var C=dt.map(function(t,n){var i=t.querySelector("a"),e=t.querySelector(".lib-res__t, .lib-issue__t"),l=t.querySelector("time"),a=t.querySelector(".lib-res__m, .lib-issue__f"),h=(t.getAttribute("data-tags")||"").split(" ").map(function(p){return pt[p]}).filter(Boolean);h.forEach(function(p){p.n++});var c=a&&/(\d+) pages?/.exec(a.textContent),u={li:t,a:i,title:e?e.textContent:"",date:l?l.textContent:"",pages:c?c[0]:"",tg:h,age:n/dt.length,ph:E()*6.28,j:[E()-.5,E()-.5],st:h.map(function(){return Bt(8)})};return h.length===1&&h[0].singles.push(u),u}).filter(function(t){return t.tg.length&&t.a});P.forEach(function(t){t.cnt.textContent=t.n});var D=0,B=0,G=0,N=0,f=1,j=1,R=0,A=0,yt=1e3,gt=1e3,H=1,S=!1,X=1,q=null,s=null,Gt=null,et=-1,xt=-1,mt=0,nt=O?1:0;function Mt(){S&&(f=Math.max(j,Math.min(j*5,f)),R=Math.min(0,Math.max(G-yt*f,R)),A=Math.min(0,Math.max(N-gt*f,A))),tt.style.width=D+"px",tt.style.height=B+"px",tt.style.transform=S?"translate("+R+"px,"+A+"px) scale("+f+")":"none",g.classList.toggle("is-zoom",S&&f>j*1.03),Ct()}function _t(){S=g.clientWidth<900,S?(j=g.clientWidth/yt,g.style.height=Math.round(gt*j)+"px"):g.style.height="",G=g.clientWidth,N=g.clientHeight,Rt(),S?(D=yt,B=gt,f=j):(D=G,B=N,f=1),R=A=0;var t=Math.min(D*.37,520),n=S?B*.36:Math.min(B*.27,300),i=D/2,e=S?B/2:B*.6;if(!S){var l=document.querySelector(".lib .page__head");l&&(e=Math.max(e,Math.min(B-90-n,l.getBoundingClientRect().bottom-g.getBoundingClientRect().top+46+n)))}P.forEach(function(o){o.x=i+Math.cos(o.a)*t,o.y=e+Math.sin(o.a)*n,o.r=(S?15:11)+Math.sqrt(o.n)*.9;var y=o.el.style,x=Math.cos(o.a),b=Math.sin(o.a),T=Math.abs(x)<.3;y.left=o.x+(T?34:x*56)+"px",y.top=o.y+(T?b*10:b*40)+"px",y.transform="translate("+(x<-.3?"-100%":"0")+",-50%)";var I=b<-.9;o.singles.forEach(function(ft,U){var $=54+25*Math.sqrt((I?1.7:1)*U+.4),z=U*2.39996+o.ph,v=Math.cos(z)*$*(I?1.45:1.15),m=Math.sin(z)*$*.9;ft.x=o.x-x*46+v,ft.y=I?o.y+40+Math.abs(m):o.y-b*46+m})}),C.forEach(function(o){if(!(o.tg.length<2)){var y=0,x=0;o.tg.forEach(function(b){y+=b.x/o.tg.length,x+=b.y/o.tg.length}),o.x=y+(i-y)*.12+o.j[0]*90,o.y=x+(e-x)*.12+o.j[1]*90}});for(var a=e-n+(S?40:30),h=0;h<80;h++)for(var c=0;c<C.length;c++){for(var u=c+1;u<C.length;u++){var p=C[c],d=C[u],k=d.x-p.x,M=d.y-p.y,F=32,L=canvasNearbyDistance(k,M,F);if(L<F){var w=(F-L)/2/L;p.x-=k*w,p.y-=M*w,d.x+=k*w,d.y+=M*w}}P.forEach(function(o){var y=C[c],x=y.x-o.x,b=y.y-o.y,T=canvasNearbyDistance(x,b,46);T<46&&(y.x=o.x+x/T*46,y.y=o.y+b/T*46)}),C[c].y<a&&(C[c].y=a+c%7*4)}C.forEach(function(o){o.x=Math.max(24,Math.min(D-24,o.x)),o.y=Math.max(a,Math.min(B-24,o.y)),o.r=(S?3.6:2.6)+2.4*(1-o.age)*(1-o.age)}),Mt()}function bt(t,n,i,e){r.globalAlpha=e;r.drawImage(libraryGlow,t-i,n-i,i*2,i*2);r.globalAlpha=1}function Wt(t,n){if(et<0)return[t,n];var i=t-et,e=n-xt,l=Math.hypot(i,e)||1,a=Math.max(0,1-l/150);return a=a*a*30,[t+i/l*a,n+e/l*a]}var Et=1,it=1,at=0,rt=0;function Rt(){H=canvasSceneScale(G,N,1e6)*Et;var w=Math.round(G*H),h=Math.round(N*H);if(_.width!==w)_.width=w;if(_.height!==h)_.height=h}function Ht(t,n,i,e,a){var size=i*11;r.save();r.translate(t,n);r.rotate(a);r.globalAlpha=e;r.drawImage(librarySpark,-size/2,-size/2,size,size);r.restore()}function ot(t){return!t.li.hidden}function At(t){return ot(t)&&(!q||t.tg.indexOf(q)>=0)&&(!s||s===t)}function Xt(t){mt||(mt=t);var n=(t-mt)/1e3;nt<1&&(nt=Math.min(1,n/2.6));var i=1-Math.pow(1-nt,3);r.setTransform(1,0,0,1,0,0),r.clearRect(0,0,_.width,_.height),r.setTransform(H*f,0,0,H*f,R*H,A*H),X=Math.min(2.4,1/f),r.globalCompositeOperation="lighter",C.forEach(function(e){var l=O?0:1,a=Math.max(0,Math.min(1,i*1.5-e.age*.5)),h=e.tg[0];a=a*a*(3-2*a),e.vx=h.x+(e.x-h.x)*a+Math.sin(n*.4+e.ph)*3*l,e.vy=h.y+(e.y-h.y)*a+Math.cos(n*.34+e.ph*1.6)*3*l,e.k=a}),C.forEach(function(e,l){var a=At(e),h=s===e,c=(a?h?.55:q?.2:.085:ot(e)?.03:.008)*i*e.k*(.55+.45*(1-e.age));e.tg.forEach(function(u,p){var d=e.vx-u.x,k=e.vy-u.y,M=Math.hypot(d,k)||1,L=-k/M,F=d/M,w=M*.1*(p%2?-1:1)*(e.j[0]>0?1:-1),o=Math.min(h?16:11,M*.07),y=Wt(u.x+d/3+L*w,u.y+k/3+F*w),x=Wt(u.x+d*2/3+L*w,u.y+k*2/3+F*w);if(r.lineWidth=.5*X,e.st[p].forEach(function(v,m){if(!(m>=e.st[p].length*it)){var Lt=v.ph+(O?0:n*v.sp*.5),Ot=o*v.r*Math.sin(Lt),Pt=o*v.r*Math.sin(Lt+2.6+v.tw);r.strokeStyle="rgba(226,236,252,"+(Math.min(1,c/it)*(.35+.65*(.5+.5*Math.cos(Lt)))).toFixed(3)+")",r.beginPath(),r.moveTo(u.x,u.y),r.bezierCurveTo(y[0]+L*Ot,y[1]+F*Ot,x[0]+L*Pt,x[1]+F*Pt,e.vx,e.vy),r.stroke()}}),O||nt<1||!h)return;function b(v){var m=1-v;return[m*m*m*u.x+3*m*m*v*y[0]+3*m*v*v*x[0]+v*v*v*e.vx,m*m*m*u.y+3*m*m*v*y[1]+3*m*v*v*x[1]+v*v*v*e.vy]}var T=(n*(h?.5:.16)+e.ph+p*.4)%1;r.lineCap="round";for(var I=0;I<10;I++){var ft=T-I*.014,U=T-(I+1)*.014;if(U<0)break;var $=b(ft),z=b(U);r.strokeStyle="rgba(240,246,255,"+((1-I/10)*(h?.9:.55)).toFixed(3)+")",r.lineWidth=(h?1.6:1.1)*X*(1-I/12),r.beginPath(),r.moveTo($[0],$[1]),r.lineTo(z[0],z[1]),r.stroke()}})}),P.forEach(function(e){var l=((!q||q===e)&&(!s||s.tg.indexOf(e)>=0)?1:.35)*i,a=O?.5:.5+.5*Math.sin(n*1.3+e.ph*3),h=q===e?1.35:1,c=e.x,u=e.y,p=e.r;bt(c,u,p*(3.6+.5*a)*h,.13*l),r.strokeStyle="rgba(242,243,243,"+(.75*l).toFixed(3)+")",r.lineWidth=1*X,r.beginPath(),r.arc(c,u,p*.8*h,0,6.2832),r.stroke(),r.lineWidth=.5*X,e.kn.forEach(function(d){var k=O?d.ph:n*d.sp+d.ph,M=Math.cos(d.tilt),L=Math.sin(d.tilt),F=p*(.9+d.r);r.strokeStyle="rgba(225,234,250,"+(.34*l*(.4+.6*Math.abs(Math.sin(d.ph+n*.3)))).toFixed(3)+")",r.beginPath();for(var w=0;w<=16;w++){var o=k+w/16*d.len,y=Math.cos(o)*F,x=Math.sin(o)*F*d.sq,b=c+y*M-x*L,T=u+y*L+x*M;w?r.lineTo(b,T):r.moveTo(b,T)}r.stroke()})}),C.forEach(function(e){var l=s===e,a=At(e)||l,h=(l?1:(a?1:ot(e)?.42:.08)*(.4+.6*(1-e.age)))*i,c=O?1:.8+.2*Math.sin(n*2.1+e.ph*5),u=l?e.r*2:e.r;bt(e.vx,e.vy,u*4.5,.24*h*c),bt(e.vx,e.vy,u*1.1,.95*h),Ht(e.vx,e.vy,u*c,h,e.ph+(O?0:n*.1)),l&&(r.strokeStyle="rgba(242,243,243,.8)",r.lineWidth=1*X,r.beginPath(),r.arc(e.vx,e.vy,u*2.6+2*Math.sin(n*3),0,6.2832),r.stroke())}),r.globalCompositeOperation="source-over",s&&Ct()}function wt(){if(!s){W.classList.remove("is-on");return}W.querySelector("b").textContent=s.title,W.querySelector("span").textContent=[s.date,s.tg.map(function(t){return t.el.firstChild.textContent}).join(", "),s.pages].filter(Boolean).join(" \xB7 "),W.setAttribute("href",s.a.getAttribute("href")),W.classList.add("is-on"),Ct()}function Ct(){if(s){var t=(s.vx||s.x)*f+R,n=(s.vy||s.y)*f+A,i=Math.min(320,G-24),e=t+20;e+i>G-8&&(e=t-i-20),e<8&&(e=8);var cardWidth=i+"px";if(W.style.width!==cardWidth)W.style.width=cardWidth;W.style.transform="translate3d("+e+"px,"+Math.max(8,Math.min(N-96,n-18))+"px,0)"}}function Yt(){P.forEach(function(t){t.el.classList.toggle("is-dim",!!(q&&q!==t||s&&s.tg.indexOf(t)<0)),t.el.classList.toggle("is-on",q===t)})}var libraryFrames=createCanvasSceneFrames(qt,function(){return !O});function qt(t){var started=performance.now();Xt(t);at+=performance.now()-started;if(++rt===12){if(at/rt>24){if(it>.4)it*=.8;else if(Et>.6){Et*=.85;Rt()}}at=rt=0}}function V(){libraryFrames.invalidate()}function Dt(){var t="all";return K.forEach(function(n){n.getAttribute("aria-pressed")==="true"&&(t=n.getAttribute("data-lib-tag"))}),pt[t]||null}var Q=null;function ht(){q=Q||Dt(),Yt(),V()}function kt(t,n){var i=null,e=S?Math.max(1,.75/f):1,l=17*e;if(C.forEach(function(h){if(ot(h)){var c=Math.hypot(h.x-t,h.y-n);c<l&&(l=c,i=h)}}),i)return i;var a=null;return P.forEach(function(h){Math.hypot(h.x-t,h.y-n)<34*e&&(a=h)}),a}function ct(t){var n=g.getBoundingClientRect();return[(t.clientX-n.left-R)/f,(t.clientY-n.top-A)/f,t.clientX-n.left,t.clientY-n.top]}function Tt(t){var n=t&&t.li?t:null,i=t&&!t.li?t:null;(n!==s||i!==Q)&&(s=n,Q=i,wt(),ht()),_.style.cursor=t?"pointer":"default"}var Z={},Y=null,ut=0;function st(){var t=[];for(var n in Z)t.push(Z[n]);return t}g.addEventListener("pointerdown",function(t){if(t.pointerType==="touch"){var n=ct(t);Z[t.pointerId]={x:n[2],y:n[3],x0:n[2],y0:n[3],t:t.target};var i=st();ut=0,Y=i.length===2?{d:Math.hypot(i[0].x-i[1].x,i[0].y-i[1].y)||1,z:f,wx:((i[0].x+i[1].x)/2-R)/f,wy:((i[0].y+i[1].y)/2-A)/f}:null}}),g.addEventListener("pointermove",function(t){var n=ct(t);if(t.pointerType==="touch"){var i=Z[t.pointerId];if(!i)return;var e=n[2]-i.x,l=n[3]-i.y;i.x=n[2],i.y=n[3],ut=Math.max(ut,Math.hypot(n[2]-i.x0,n[3]-i.y0));var a=st();if(Y&&a.length===2){var h=(a[0].x+a[1].x)/2,c=(a[0].y+a[1].y)/2;f=Math.max(j,Math.min(j*5,Y.z*Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y)/Y.d)),R=h-Y.wx*f,A=c-Y.wy*f,Mt(),V(),t.preventDefault()}else a.length===1&&f>j*1.03&&(R+=e,A+=l,Mt(),V(),t.preventDefault());return}t.target===_&&(et=n[0],xt=n[1],Tt(kt(n[0],n[1])))});function Ft(t){if(t.pointerType==="touch"){var n=Z[t.pointerId],i=st().length;if(delete Z[t.pointerId],Y=null,n&&i===1&&ut<8&&n.t===_&&t.type==="pointerup"){var e=ct(t),l=kt(e[0],e[1]);l&&!l.li?(l.chip.click(),Q=null,s=null,wt()):(s=l||null,Q=null,wt()),ht()}st().forEach(function(a){a.x0=a.x,a.y0=a.y})}}g.addEventListener("pointerup",Ft),g.addEventListener("pointercancel",Ft),_.addEventListener("click",function(t){if(!(t.pointerType==="touch"||t.sourceCapabilities&&t.sourceCapabilities.firesTouchEvents)){var n=ct(t),i=kt(n[0],n[1]);i&&(i.li?i.a.click():i.chip.getAttribute("aria-pressed")==="true"?K[0].click():i.chip.click())}}),_.addEventListener("pointerleave",function(t){t.pointerType!=="touch"&&(et=xt=-1,t.relatedTarget!==W&&Tt(null))}),W.addEventListener("pointerleave",function(t){t.pointerType!=="touch"&&Tt(null)}),K.forEach(function(t){t.addEventListener("click",function(){window.setTimeout(ht,0)})});var It=document.getElementById("lib-q");It&&It.addEventListener("input",function(){window.setTimeout(V,0)}),window.addEventListener("resize",function(){if(g.clientWidth!==G||g.clientHeight!==N)_t();V()});libraryMotion.addEventListener("change",function(event){O=event.matches;if(O)nt=1;V()});if("IntersectionObserver"in window)new IntersectionObserver(function(entries){libraryFrames.setVisible(entries[0].isIntersecting)}).observe(g);g.hidden=!1;_t();ht()})();
