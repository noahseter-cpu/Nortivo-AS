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
  const opening = home.querySelector('.iv-market-opening');
  const motionToggle = home.querySelector('[data-market-motion-toggle]');
  const chapterLinks = [...home.querySelectorAll('.iv-chapter-nav a')];
  if (opening && motionToggle && typeof IntersectionObserver === 'function') {
    let visible = false;
    let paused = false;
    const syncMotion = () => {
      home.dataset.marketMotion = visible && !paused && !reduced.matches && !document.hidden ? 'running' : 'paused';
      motionToggle.hidden = reduced.matches;
      motionToggle.textContent = paused ? motionToggle.dataset.playLabel : motionToggle.dataset.pauseLabel;
    };
    const motionObserver = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= .12;
      syncMotion();
    }, {rootMargin: '-65px 0px 0px', threshold: .12});
    motionObserver.observe(opening);
    motionToggle.addEventListener('click', () => { paused = !paused; syncMotion(); });
    document.addEventListener('visibilitychange', syncMotion);
    reduced.addEventListener('change', syncMotion);
    syncMotion();

    const chapters = new Map();
    for (const link of chapterLinks) {
      const section = document.getElementById(link.hash.slice(1));
      if (section) chapters.set(section, link);
    }
    let activeLink = chapters.get(opening);
    const chapterObserver = new IntersectionObserver(entries => {
      const section = entries.find(entry => entry.isIntersecting)?.target;
      if (!section) return;
      const link = chapters.get(section);
      if (link === activeLink) return;
      activeLink?.removeAttribute('aria-current');
      link.setAttribute('aria-current', 'location');
      activeLink = link;
    }, {rootMargin: '-37% 0px -58% 0px'});
    chapters.forEach((_, section) => chapterObserver.observe(section));

    const research = document.getElementById('research-overview');
    if (research) {
      const reveal = new IntersectionObserver(([entry], observer) => {
        if (!entry.isIntersecting) return;
        delete research.dataset.emblem;
        observer.disconnect();
      }, {threshold: .22});
      if (!reduced.matches && research.getBoundingClientRect().top >= innerHeight) research.dataset.emblem = 'waiting';
      reveal.observe(research);
    }
  }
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
