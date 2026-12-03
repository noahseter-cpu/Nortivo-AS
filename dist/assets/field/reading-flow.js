(() => {
  const contents = document.querySelector('.privacy-contents, .report-toc');
  if (!contents) return;

  const entries = [...contents.querySelectorAll('a[href^="#"]')].flatMap(link => {
    const section = document.getElementById(link.getAttribute('href').slice(1));
    if (!section) return [];
    if (!section.hasAttribute('tabindex')) section.tabIndex = -1;
    return [{ link, section }];
  });
  if (!entries.length) return;

  const header = document.querySelector('.company-site-header, .nt-header');
  const report = contents.classList.contains('report-toc');
  const desktop = matchMedia('(min-width: 880px)');
  let active = null;
  let frame = 0;
  let geometry;

  function invalidateGeometry() {
    geometry = null;
    schedule();
  }

  function measure(scrollTop) {
    const scrollPadding = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    const headerHeight = header?.getBoundingClientRect().height ?? 0;
    const tocHeight = report && desktop.matches ? contents.getBoundingClientRect().height : 0;
    const scroller = document.scrollingElement;
    return {
      readingOffset: headerHeight + tocHeight + scrollPadding + 42,
      offsets: entries.map(({ section }) => section.getBoundingClientRect().top + scrollTop),
      maxScroll: scroller ? scroller.scrollHeight - scroller.clientHeight : Infinity,
    };
  }

  function update() {
    frame = 0;
    const scrollTop = window.scrollY;
    geometry ||= measure(scrollTop);
    const readingLine = scrollTop + geometry.readingOffset;
    let current = entries[0].link;

    for (const [index, offset] of geometry.offsets.entries()) {
      if (offset > readingLine) break;
      current = entries[index].link;
    }

    if (scrollTop > 0 && geometry.maxScroll - scrollTop < 2) {
      current = entries.at(-1).link;
    }

    if (active === current) return;
    active?.removeAttribute('aria-current');
    current.setAttribute('aria-current', 'location');
    active = current;
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(update);
  }

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', invalidateGeometry, { passive: true });
  window.addEventListener('hashchange', schedule);
  window.addEventListener('pageshow', invalidateGeometry);
  document.addEventListener('nortivo:language', invalidateGeometry);
  contents.closest('main')?.addEventListener('toggle', invalidateGeometry, true);
  document.fonts?.ready.then(invalidateGeometry);
  if ('ResizeObserver' in window) {
    const sizes = new ResizeObserver(invalidateGeometry);
    for (const target of [document.body, header, contents, ...entries.map(entry => entry.section)]) {
      if (target) sizes.observe(target);
    }
  }
  invalidateGeometry();
})();
