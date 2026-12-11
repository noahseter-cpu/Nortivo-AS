(() => {
  const home = document.querySelector('body.iv-home');
  if (!home) return;

  let keyboard = true;
  home.dataset.homeInput = 'keyboard';
  document.addEventListener('pointerdown', () => {
    keyboard = false;
    home.dataset.homeInput = 'pointer';
  }, { passive: true });
  document.addEventListener('keydown', () => {
    keyboard = true;
    home.dataset.homeInput = 'keyboard';
  });

  const allowedAnchors = new Set(['#market-opening', '#research-overview', '#platform', '#plans', '#systems', '#support', '#request']);
  const retainSection = () => {
    const hash = allowedAnchors.has(location.hash) ? location.hash : '';
    home.querySelectorAll('.iv-lang a').forEach(link => {
      const destination = new URL(link.href, location.href);
      if (destination.origin !== location.origin || !/^\/(?:en|nb)\/$/.test(destination.pathname)) return;
      destination.hash = hash;
      link.href = destination.href;
    });
  };
  addEventListener('hashchange', retainSection);
  retainSection();

  const dialog = home.querySelector('.iv-preview-dialog');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let entrance;
  dialog?.addEventListener('toggle', event => {
    entrance?.cancel();
    if (event.newState !== 'open' || reduced.matches || keyboard || typeof dialog.animate !== 'function') return;
    // The reference image and its contents never transform or animate.
    entrance = dialog.animate([{opacity: .9}, {opacity: 1}], {
      duration: 180,
      easing: 'cubic-bezier(.23,1,.32,1)'
    });
  });
  reduced.addEventListener('change', event => { if (event.matches) entrance?.cancel(); });
})();
