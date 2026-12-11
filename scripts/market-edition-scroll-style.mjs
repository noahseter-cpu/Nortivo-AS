const starOverscan = 144;

const homepageFallbackStyle = `
#figs { right: auto; bottom: auto; }
.no-gl .sec--hero::before,
.no-gl .statement#record::before {
  content: "";
  position: absolute;
  pointer-events: none;
  mix-blend-mode: screen;
}
.no-gl .sec--hero::before {
  inset: 50% 0 0;
  background:
    radial-gradient(ellipse 18% 21% at 50% 45%, #dce6ff54, transparent),
    radial-gradient(ellipse 67% 103% at 50% 147%, #000 98.5%, #dbe4f7 99.2%, #7e8da96e 100%, transparent 101.7%);
}
.no-gl .statement#record::before {
  top: 25svh;
  left: 65%;
  width: min(33vw, 390px);
  aspect-ratio: 1;
  transform: translateX(-50%);
  background: url(/assets/brand/nortivo-approved.png) center / contain no-repeat;
  opacity: .8;
}
@media (max-width: 860px) {
  .no-gl .statement#record::before { top: 27svh; left: 50%; width: min(52vw, 280px); }
}
@media (prefers-reduced-motion: no-preference) {
  html.no-gl.opening.is-live .sec--hero::before { animation: home-in 1.8s ease-out .2s backwards; }
}
`;

// Serialized into the shared browser asset used by the market edition.
function mountMarketSpace(overscan) {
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

function replaceRequired(source, needle, replacement, asset) {
  if (!source.includes(needle)) throw new Error(`The imported ${asset} changed near ${needle.slice(0, 80)}.`);
  return source.replace(needle, replacement);
}

export function optimizeSharedSpace(source) {
  if (!source.startsWith('(function(){if(!window.matchMedia') || !source.includes('function w(){l=!1')) {
    throw new Error('The imported space.js changed. Check the shared parallax integration.');
  }
  return `(${mountMarketSpace.toString()})(${starOverscan});\n`;
}

export function optimizeSharedSpaceStyle(source, asset = 'theme.css') {
  const replacements = [
    ['.space i{position:absolute;display:block;will-change:transform;backface-visibility:hidden}', '.space i{position:absolute;display:block}'],
    ...['far', 'near'].map(layer => [
      `top:calc(-1*var(--t-${layer}));height:calc(100% + var(--t-${layer}));background:url(space-stars-${layer}.webp) 0 0/`,
      `top:-${starOverscan}px;bottom:-${starOverscan}px;background:url(space-stars-${layer}.webp) 0 ${starOverscan}px/`,
    ]),
  ];
  for (const [needle, replacement] of replacements) source = replaceRequired(source, needle, replacement, asset);
  return source;
}

export function optimizeHomepageStyle(source) {
  source = optimizeSharedSpaceStyle(source, 'home.css');
  const replacements = [
    ['will-change:opacity,transform', ''],
    ['width:8px;height:1px;background:var(--ink-3);transition:width .4s,background .4s}.rail a.on:after{width:22px;background:var(--ink)}', 'width:22px;height:1px;background:var(--ink-3);transform:scaleX(.364);transform-origin:right;transition:transform .4s,background .4s}.rail a.on:after{transform:scaleX(1);background:var(--ink)}'],
    ['html.opening .bar,html.opening .rail,html.opening .sec--hero h1{opacity:0}', ''],
    ['@keyframes open-title{0%{opacity:0;transform:translateY(24px);filter:blur(10px)}to{opacity:1;transform:none;filter:blur(0)}}', '@keyframes open-title{0%{opacity:.82;transform:translateY(10px)}to{opacity:1;transform:none}}'],
    ['html.opening.is-live .sec--hero h1{animation:open-title 1.5s cubic-bezier(.2,.8,.2,1) 1.35s both}', 'html.opening .sec--hero h1{animation:open-title .8s cubic-bezier(.2,.8,.2,1) both}'],
    ['html.opening.is-live .bar,html.opening.is-live .rail{animation:home-in 1.2s ease 2.3s both}', ''],
    ['html.opening .space{opacity:0}', ''],
    ['html.opening.is-live .space{animation:home-in 2.6s ease .5s both}', '@keyframes home-atmosphere-in{0%{opacity:.5}to{opacity:1}}html.opening .space{animation:home-atmosphere-in 2.6s ease both}'],
    ['html.opening--quick.is-live .space{animation-duration:1.2s;animation-delay:.2s}html.opening--quick.is-live .sec--hero h1{animation-duration:.9s;animation-delay:.45s}html.opening--quick.is-live .bar,html.opening--quick.is-live .rail{animation-duration:.7s;animation-delay:.8s}', 'html.opening--quick .space{animation-duration:1.2s}html.opening--quick .sec--hero h1{animation-duration:.45s}'],
  ];
  for (const [needle, replacement] of replacements) source = replaceRequired(source, needle, replacement, 'home.css');
  return source + homepageFallbackStyle;
}
