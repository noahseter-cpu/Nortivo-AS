(() => {
  const home = document.querySelector('body.iv-home');
  if (!home) return;

  // This enhancement owns public presentation only. The existing script retains
  // preview focus restoration, menu actions and provider-derived plan readiness.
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

  const menu = home.querySelector('.iv-menu-button');
  const navigation = home.querySelector('.iv-mobile-nav');
  const desktop = matchMedia('(min-width: 1181px)');
  // The shared controller also closes at its original breakpoint. Recover focus
  // first when this public page deliberately keeps its compact navigation longer.
  matchMedia('(min-width: 811px)').addEventListener('change', event => {
    if (event.matches && !desktop.matches && navigation?.contains(document.activeElement)) menu?.focus();
  });
  desktop.addEventListener('change', event => {
    if (!event.matches || !menu || !navigation) return;
    const focusWasInside = navigation.contains(document.activeElement);
    navigation.hidden = true;
    menu.setAttribute('aria-expanded', 'false');
    if (focusWasInside) home.querySelector('.iv-brand')?.focus();
  });

  const allowedAnchors = new Set(['#platform', '#plans', '#systems', '#support', '#request']);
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
