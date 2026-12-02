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
  let scrollPadding = 0;

  function measure() {
    scrollPadding = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    schedule();
  }

  function update() {
    frame = 0;
    const headerHeight = header?.getBoundingClientRect().height ?? 0;
    const tocHeight = report && desktop.matches ? contents.getBoundingClientRect().height : 0;
    const readingLine = headerHeight + tocHeight + scrollPadding + 42;
    let current = entries[0].link;

    for (const { link, section } of entries) {
      if (section.getBoundingClientRect().top > readingLine) break;
      current = link;
    }

    const scroller = document.scrollingElement;
    if (scroller && scroller.scrollTop > 0 && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 2) {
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
  window.addEventListener('resize', measure, { passive: true });
  window.addEventListener('hashchange', schedule);
  window.addEventListener('pageshow', schedule);
  document.addEventListener('nortivo:language', schedule);
  contents.closest('main')?.addEventListener('toggle', schedule, true);
  document.fonts?.ready.then(schedule);
  measure();
})();
