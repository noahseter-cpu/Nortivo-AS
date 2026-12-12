const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
const selector = 'canvas[data-nortivo-sky]';
const scenes = new Map();

function starField(count) {
  let seed = 91741;
  function next() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  return Array.from({ length: count }, () => ({
    x: next(), y: next(), size: .36 + next() ** 3 * 1.05, depth: .25 + next(),
    phase: next() * Math.PI * 2, brightness: .2 + next() * .72
  }));
}

function addScene(canvas) {
  if (scenes.has(canvas)) return;
  const context = canvas.getContext('2d');
  if (!context) return;

  const surface = canvas.closest('.p-public-account') || canvas.parentElement;
  const account = canvas.dataset.skyVariant === 'account';
  const terminal = canvas.dataset.skyVariant === 'terminal';
  const drift = canvas.hasAttribute('data-sky-drift');
  const stars = starField(account ? 112 : 150);
  let width = 0, height = 0, frame = 0, timer = 0, visible = false;
  let entered = account && surface.dataset.arrival === 'change';
  let started = 0, paintedAt = -Infinity;
  let targetX = 0, targetY = 0, offsetX = 0, offsetY = 0;

  function draw(progress, time) {
    if (!width || !height) return;
    context.clearRect(0, 0, width, height);
    const startOffset = (1 - progress) ** 3;
    const density = width < 620 ? .58 : 1;
    for (let index = 0; index < Math.floor(stars.length * density); index++) {
      const star = stars[index];
      const foreground = terminal && index % 6 === 0;
      const idleX = drift ? Math.sin(time * .00034 + star.phase) * 7 : 0;
      const idleY = drift ? Math.cos(time * .00029 + star.phase) * 5 : 0;
      // Keep the closer stars in the exposed sky above the workspace preview.
      const travel = terminal ? time * (foreground ? .019 : .009) * star.depth : 0;
      const baseX = (star.x * width + travel) % width;
      const baseY = (foreground ? .05 + star.y * .37 : star.y) * height;
      const x = baseX + (offsetX + idleX) * star.depth + startOffset * (star.x - .5) * 42 * star.depth;
      const y = baseY + (offsetY + idleY) * star.depth + startOffset * (star.y - .45) * 27 * star.depth;
      const quietZone = baseX < width * .38 ? .64 : 1;
      const shimmer = progress < 1 || drift ? .82 + .18 * Math.sin(time * .0016 + star.phase) : 1;
      const brightness = foreground ? .72 + star.brightness * .26 : star.brightness * (account ? .68 : .74);
      const alpha = brightness * shimmer * (foreground ? .9 : quietZone) * (.4 + .6 * progress);
      const size = foreground ? 1 + star.depth * .75 : star.size;
      context.fillStyle = '#e5ebf4';
      if (foreground) {
        context.globalAlpha = alpha * .12;
        context.beginPath();
        context.arc(x, y, size * 2.1, 0, Math.PI * 2);
        context.fill();
      }
      context.globalAlpha = alpha;
      context.beginPath();
      context.arc(x, y, size, 0, Math.PI * 2);
      context.fill();
      if (size > 1.31 && quietZone === 1) {
        context.globalAlpha *= .27;
        context.fillRect(x - 3.5, y - .25, 7, .5);
        context.fillRect(x - .25, y - 2.5, .5, 5);
      }
    }
    context.globalAlpha = 1;
  }

  function clear() {
    context.save();
    context.resetTransform();
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.restore();
  }

  function animate(time) {
    frame = 0;
    if (reducedMotion.matches) {
      clear();
      return;
    }
    if (document.hidden || !visible) return;
    if (!started) started = time;
    const progress = entered ? 1 : Math.min(1, (time - started) / 2000);
    if (time - paintedAt >= 30 || progress === 1 && !entered) {
      offsetX += (targetX - offsetX) * .21;
      offsetY += (targetY - offsetY) * .21;
      draw(progress, time);
      paintedAt = time;
      if (progress === 1) entered = true;
    }
    if (!entered || Math.abs(targetX - offsetX) + Math.abs(targetY - offsetY) > .12) wake();
    else if (drift) timer = window.setTimeout(wake, terminal ? 60 : 80);
  }

  function wake() {
    window.clearTimeout(timer);
    timer = 0;
    if (!frame && visible && !document.hidden && !reducedMotion.matches) frame = requestAnimationFrame(animate);
  }

  function stop() {
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    frame = timer = 0;
  }

  function sync() {
    if (reducedMotion.matches || document.hidden || !visible) {
      stop();
      if (reducedMotion.matches) clear();
      return;
    }
    draw(entered ? 1 : .14, performance.now());
    wake();
  }

  const resize = new ResizeObserver(([entry]) => {
    const bounds = entry.contentRect;
    width = bounds.width;
    height = bounds.height;
    const ratio = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(2100000 / Math.max(1, width * height)));
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    sync();
  });
  resize.observe(canvas);

  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  });
  intersection.observe(canvas);

  function move(event) {
    if (!finePointer.matches || reducedMotion.matches || !visible) return;
    const bounds = surface.getBoundingClientRect();
    targetX = ((event.clientX - bounds.left) / Math.max(1, bounds.width) - .5) * 23;
    targetY = ((event.clientY - bounds.top) / Math.max(1, bounds.height) - .5) * 16;
    wake();
  }
  function reset() {
    targetX = 0;
    targetY = 0;
    wake();
  }
  surface.addEventListener('pointermove', move, { passive: true });
  surface.addEventListener('pointerleave', reset);
  scenes.set(canvas, {
    sync,
    dispose() {
      resize.disconnect();
      intersection.disconnect();
      stop();
      surface.removeEventListener('pointermove', move);
      surface.removeEventListener('pointerleave', reset);
    }
  });
}

const body = document.body;
if (body.matches('.iv-site.iv-field, .p-field-pricing, .p-field-account, .terminal-edition')) {
  const root = document.documentElement;
  const syncMasthead = () => {
    const scrolled = String(window.scrollY > 8);
    if (root.dataset.investMastheadScrolled !== scrolled) root.dataset.investMastheadScrolled = scrolled;
  };
  window.addEventListener('scroll', syncMasthead, { passive: true });
  window.addEventListener('pageshow', syncMasthead);
  syncMasthead();
}

body.querySelectorAll(selector).forEach(addScene);
new MutationObserver(records => {
  for (const { addedNodes } of records) {
    for (const node of addedNodes) {
      if (!(node instanceof Element)) continue;
      if (node.matches(selector)) addScene(node);
      else node.querySelectorAll(selector).forEach(addScene);
    }
  }
  for (const [canvas, scene] of scenes) {
    if (canvas.isConnected) continue;
    scene.dispose();
    scenes.delete(canvas);
  }
}).observe(body, { childList: true, subtree: true });
function syncScenes() { for (const scene of scenes.values()) scene.sync(); }
document.addEventListener('visibilitychange', syncScenes);
reducedMotion.addEventListener('change', syncScenes);
