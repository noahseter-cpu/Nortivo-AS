(() => {
  const indexes = [...document.querySelectorAll('[data-journey-index]')].map(nav => {
    return [...nav.querySelectorAll('a[href^="#"]')].flatMap(link => {
      const section = document.getElementById(link.hash.slice(1));
      return section ? [{ link, section }] : [];
    });
  }).filter(links => links.length);
  if (!indexes.length) return;

  function showCurrent(links, active) {
    for (const item of links) {
      if (item === active) item.link.setAttribute('aria-current', 'location');
      else item.link.removeAttribute('aria-current');
    }
  }

  function readHash() {
    for (const links of indexes) {
      const active = links.find(item => item.link.hash === location.hash);
      if (active) showCurrent(links, active);
    }
  }

  readHash();
  window.addEventListener('hashchange', readHash);
  if (!('IntersectionObserver' in window)) return;

  let observer;
  function observeReadingLine() {
    observer?.disconnect();
    const height = document.documentElement.clientHeight;
    const visible = new Set();
    observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      for (const links of indexes) {
        const active = links.findLast(item => visible.has(item.section));
        if (active) showCurrent(links, active);
      }
    }, {
      rootMargin: `-${Math.round(height * .23)}px 0px -${Math.round(height * .60)}px 0px`,
    });
    for (const links of indexes) {
      for (const item of links) observer.observe(item.section);
    }
  }

  observeReadingLine();
  window.addEventListener('resize', observeReadingLine, { passive: true });
})();
