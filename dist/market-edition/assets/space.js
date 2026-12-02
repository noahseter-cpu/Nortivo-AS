(function(){
function mountHomepageSpace(overscan) {
  if (!window.matchMedia || !document.body || !window.requestAnimationFrame) return;

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const stage = document.createElement('div');
  stage.className = 'space';
  stage.setAttribute('aria-hidden', 'true');
  stage.innerHTML = '<i class="space__cloud"></i><i class="space__far"></i><i class="space__near"></i>';
  const [cloud, far, near] = stage.children;
  const stars = [{ layer: far, anchor: 0 }, { layer: near, anchor: 0 }];
  let frame = null;
  let x = 0;
  let y = 0;
  let targetX = 0;
  let targetY = 0;

  function offset(layer, horizontal, vertical) {
    const transform = `translate3d(${horizontal.toFixed(2)}px, ${vertical.toFixed(2)}px, 0)`;
    if (layer.style.transform !== transform) layer.style.transform = transform;
  }

  function panStars(star, horizontal, vertical) {
    // Rebase the repeating texture infrequently so its composited layer only
    // needs enough padding for the current translation, regardless of page length.
    if (Math.abs(vertical - star.anchor) > overscan - 18) {
      star.anchor = Math.round(vertical / overscan) * overscan;
      star.layer.style.backgroundPositionY = `${overscan + star.anchor}px`;
    }
    offset(star.layer, horizontal, vertical - star.anchor);
  }

  function schedule() {
    if (frame === null && !document.hidden && !motion.matches) frame = requestAnimationFrame(paint);
  }

  function stop() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  }

  function paint() {
    frame = null;
    if (document.hidden || motion.matches) return;
    x += (targetX - x) * .06;
    y += (targetY - y) * .06;
    const scroll = window.scrollY || 0;
    offset(cloud, -x * 12, -y * 10 - Math.min(scroll * .02, 40));
    panStars(stars[0], -x * 24, -y * 18 - scroll * .05);
    panStars(stars[1], -x * 46, -y * 34 - scroll * .11);
    if (Math.abs(targetX - x) > .001 || Math.abs(targetY - y) > .001) schedule();
  }

  function applyPreference() {
    if (motion.matches) {
      stop();
      stage.remove();
      document.documentElement.classList.remove('has-space');
      x = y = targetX = targetY = 0;
    } else {
      if (!stage.isConnected) document.body.insertBefore(stage, document.body.firstChild);
      document.documentElement.classList.add('has-space');
      schedule();
    }
  }

  window.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch' || motion.matches) return;
    targetX = event.clientX / window.innerWidth * 2 - 1;
    targetY = event.clientY / window.innerHeight * 2 - 1;
    schedule();
  }, { passive: true });
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  window.addEventListener('pageshow', schedule);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else schedule();
  });
  if (motion.addEventListener) motion.addEventListener('change', applyPreference);
  else motion.addListener?.(applyPreference);
  applyPreference();
}
if (document.getElementById('home-data')) {
  mountHomepageSpace(144);
  return;
}
if(!window.matchMedia||window.matchMedia("(prefers-reduced-motion: reduce)").matches||!document.body||!window.requestAnimationFrame)return;var t=document.createElement("div");t.className="space",t.setAttribute("aria-hidden","true"),t.innerHTML='<i class="space__cloud"></i><i class="space__far"></i><i class="space__near"></i>',document.body.insertBefore(t,document.body.firstChild),document.documentElement.classList.add("has-space");var h=t.children[0],o=t.children[1],s=t.children[2],n=0,r=0,c=0,u=0,l=!1;function a(e,i){return parseFloat(getComputedStyle(t).getPropertyValue(i))||1e3}var f=a(o,"--t-far"),m=a(s,"--t-near");function p(e,i){return(e%i+i)%i}function w(){l=!1,n+=(c-n)*.06,r+=(u-r)*.06;var e=window.scrollY||0;h.style.transform="translate3d("+(-n*12).toFixed(2)+"px,"+(-r*10-Math.min(e*.02,40)).toFixed(2)+"px,0)",o.style.transform="translate3d("+(-n*24).toFixed(2)+"px,"+p(-r*18-e*.05,f).toFixed(2)+"px,0)",s.style.transform="translate3d("+(-n*46).toFixed(2)+"px,"+p(-r*34-e*.11,m).toFixed(2)+"px,0)",(Math.abs(c-n)>.001||Math.abs(u-r)>.001)&&d()}function d(){l||(l=!0,requestAnimationFrame(w))}window.addEventListener("pointermove",function(e){e.pointerType!=="touch"&&(c=e.clientX/window.innerWidth*2-1,u=e.clientY/window.innerHeight*2-1,d())},{passive:!0}),window.addEventListener("scroll",d,{passive:!0}),window.addEventListener("resize",function(){f=a(o,"--t-far"),m=a(s,"--t-near"),d()}),w()})();
