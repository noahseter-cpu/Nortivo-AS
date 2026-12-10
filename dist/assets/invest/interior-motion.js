/* One entrance per destination. Values, charts, forms and refreshed data stay still. */
(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const running = new Set();
  const played = new WeakSet();
  function reveal(element) {
    if (!element || played.has(element) || reduced.matches || document.hidden || typeof element.animate !== 'function') return;
    // Deep links and keyboard focus must never land on displaced content.
    if (element.contains(document.activeElement) || location.hash) return;
    played.add(element);
    const animation = element.animate([
      { opacity: .65, transform: 'translateY(10px)' },
      { opacity: 1, transform: 'translateY(0)' }
    ], { duration: 360, easing: 'cubic-bezier(.23,1,.32,1)' });
    running.add(animation);
    animation.finished.catch(() => {}).finally(() => running.delete(animation));
  }
  function settle() { for (const animation of running) animation.cancel(); running.clear(); }
  reduced.addEventListener('change', () => { if (reduced.matches) settle(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) settle(); });
  document.addEventListener('focusin', settle);
  const mast = document.querySelector('.iv-research-page-intro, .iv-spec-head .iv-wrap, .iv-support-opening h1, .lm-hero-inner');
  reveal(mast);
  // Observe only structural headings, never asynchronously updated research rows.
  const headings = document.querySelectorAll('.iv-faq h2, .lm-section-head');
  if (typeof IntersectionObserver === 'function') {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) { reveal(entry.target); observer.unobserve(entry.target); }
    }, { threshold: .2 });
    headings.forEach(heading => observer.observe(heading));
  }
  const app = document.getElementById('app');
  if (!app) return;
  let lastScene = '';
  function scene() {
    const heading = app.querySelector('.pt-screen-head, .pt-entry-hero, .p-price-heading, .p-page-heading');
    if (!heading) { lastScene = ''; return; }
    const key = heading.querySelector('h1')?.textContent || '';
    if (key === lastScene) return;
    lastScene = key;
    reveal(heading);
  }
  scene();
  // Product routes replace direct children. Quote-only updates are not observed.
  new MutationObserver(scene).observe(app, { childList: true });
})();
