/* Only the illustration and navigation rule move. Native form controls stay fixed. */
(() => {
  const motion = matchMedia('(prefers-reduced-motion: no-preference)');
  const pointer = matchMedia('(min-width: 701px) and (hover: hover) and (pointer: fine)');
  let surface = null, globe = null;
  let pointerEvents;
  let frame = 0;
  let x = 0, y = 0;
  let movingRule;
  let activeRule;
  let modeFrame = 0;

  function settleGlobe() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (!globe) return;
    globe.style.removeProperty('--account-depth-x');
    globe.style.removeProperty('--account-depth-y');
  }
  function paintGlobe() {
    frame = 0;
    if (!globe?.isConnected) return;
    globe.style.setProperty('--account-depth-x', x.toFixed(1) + 'px');
    globe.style.setProperty('--account-depth-y', y.toFixed(1) + 'px');
  }
  function track(event) {
    if (!motion.matches || !pointer.matches || document.hidden || event.pointerType === 'touch') return;
    if (!globe) return;
    x = (event.clientX / innerWidth - .5) * 22;
    y = (event.clientY / innerHeight - .5) * 14;
    if (!frame) frame = requestAnimationFrame(paintGlobe);
  }
  function stop() {
    settleGlobe();
    movingRule?.cancel();
    if (modeFrame) cancelAnimationFrame(modeFrame);
    modeFrame = 0;
  }
  const app = document.getElementById('app');
  function bindArtwork() {
    if (surface?.isConnected) return;
    pointerEvents?.abort();
    settleGlobe();
    surface = app.querySelector('.p-public-account');
    globe = surface?.querySelector('.p-auth-globe');
    if (!globe) return;
    pointerEvents = new AbortController();
    surface.addEventListener('pointermove', track, { passive: true, signal: pointerEvents.signal });
    surface.addEventListener('pointerleave', settleGlobe, { signal: pointerEvents.signal });
  }
  if (app) {
    bindArtwork();
    new MutationObserver(bindArtwork).observe(app, { childList: true });
  }
  document.addEventListener('keydown', event => { if (event.key === 'Tab') settleGlobe(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  motion.addEventListener('change', () => { if (!motion.matches) stop(); });
  pointer.addEventListener('change', () => { if (!pointer.matches) settleGlobe(); });

  // Use the underline's current position as the start of an interrupted pointer transition.
  document.addEventListener('click', event => {
    if (!event.detail || !motion.matches || typeof Element.prototype.animate !== 'function') return;
    const next = event.target.closest?.('.p-auth-console .p-auth-tabs button, dialog.pt-terminal-auth .p-auth-tabs button');
    if (!next || next.disabled || next.getAttribute('aria-pressed') === 'true') return;
    const previous = next.parentElement.querySelector('button[aria-pressed="true"]');
    if (!previous) return;
    const current = activeRule?.isConnected ? activeRule : previous;
    const start = current.getBoundingClientRect();
    const dialog = next.closest('dialog');
    const mode = next.dataset.product;
    if (modeFrame) cancelAnimationFrame(modeFrame);
    modeFrame = requestAnimationFrame(() => {
      modeFrame = 0;
      if (document.hidden || !motion.matches || (dialog && !dialog.open)) return;
      const scope = dialog || app;
      const selected = scope?.querySelector('.p-auth-tabs button[aria-pressed="true"]');
      if (!selected || selected.dataset.product !== mode) return;
      const end = selected.getBoundingClientRect();
      if (!start.width || !end.width) return;
      movingRule?.cancel();
      const rule = document.createElement('span');
      rule.className = 'p-auth-travel-rule';
      rule.setAttribute('aria-hidden', 'true');
      selected.append(rule);
      activeRule = rule;
      const animation = rule.animate([
        { transform: `translateX(${start.left - end.left}px) scaleX(${start.width / end.width})` },
        { transform: 'translateX(0) scaleX(1)' }
      ], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
      movingRule = animation;
      const clear = () => {
        rule.remove();
        if (movingRule === animation) {
          movingRule = null;
          activeRule = null;
        }
      };
      animation.finished.then(clear, clear);
    });
  }, true);
})();
