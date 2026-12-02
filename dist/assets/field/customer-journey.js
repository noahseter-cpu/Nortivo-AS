(() => {
  'use strict';
  const root = document.querySelector('.customer-journey');
  if (!root) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const ease = 'cubic-bezier(.23,1,.32,1)';
  const activeAnimations = new Map();

  // Both contact routes are rendered by default. Enhancement only hides the
  // inactive route after its tabs have been wired, keeping links usable if JS fails.
  const contactChoices = document.getElementById('contact-choices');
  if (contactChoices) {
    const tabs = [...contactChoices.querySelectorAll('[role="tab"]')];
    function select(tab, focus = false) {
      for (const candidate of tabs) {
        const selected = candidate === tab;
        candidate.setAttribute('aria-selected', String(selected));
        candidate.tabIndex = selected ? 0 : -1;
        document.getElementById(candidate.getAttribute('aria-controls')).hidden = !selected;
      }
      if (focus) tab.focus();
    }
    for (const tab of tabs) tab.addEventListener('click', () => select(tab));
    contactChoices.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const index = tabs.findIndex(tab => tab.getAttribute('aria-selected') === 'true');
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length;
      select(tabs[next], true);
    });
    const fromHash = () => select(tabs[location.hash === '#contact-destinations' ? 1 : 0]);
    fromHash();
    window.addEventListener('hashchange', fromHash);
    contactChoices.hidden = false;
  }

  for (const tablist of root.querySelectorAll('.journey-tabs')) {
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    if (!tabs.length) continue;
    const marker = document.createElement('span');
    marker.className = 'journey-tab-marker';
    marker.setAttribute('aria-hidden', 'true');
    tablist.append(marker);
    let pointerChoice = false;
    let previous = null;

    function sync(allowMotion = false) {
      const selected = tabs.find(tab => tab.getAttribute('aria-selected') === 'true') || tabs[0];
      const area = tablist.getBoundingClientRect();
      const rect = selected.getBoundingClientRect();
      if (!rect.width || !area.width) return;
      marker.style.transition = allowMotion && !reduced.matches ? `transform 180ms ${ease}` : 'none';
      marker.style.transform = `translateX(${rect.left - area.left + tablist.scrollLeft}px) scaleX(${rect.width})`;
      tablist.dataset.markerReady = '';
      const panel = document.getElementById(selected.getAttribute('aria-controls'));
      // Only a deliberate pointer choice animates a panel. Keyboard selection,
      // deep links, language changes, resizing and reduced motion stay immediate.
      if (previous && previous !== selected && allowMotion && !reduced.matches && panel?.animate) {
        for (const [node, animation] of activeAnimations) { animation.cancel(); activeAnimations.delete(node); }
        const animation = panel.animate([{ opacity: .72 }, { opacity: 1 }], { duration: 180, easing: ease });
        activeAnimations.set(panel, animation);
        animation.finished.catch(() => {}).finally(() => { if (activeAnimations.get(panel) === animation) activeAnimations.delete(panel); });
      }
      previous = selected;
    }
    tablist.addEventListener('click', event => { pointerChoice = event.detail > 0; }, true);
    tablist.addEventListener('keydown', () => { pointerChoice = false; }, true);
    new MutationObserver(records => {
      if (!records.some(record => record.attributeName === 'aria-selected')) return;
      sync(pointerChoice);
      pointerChoice = false;
    }).observe(tablist, { subtree: true, attributes: true, attributeFilter: ['aria-selected'] });
    new ResizeObserver(() => sync()).observe(tablist);
    document.addEventListener('nortivo:language', () => sync());
    document.fonts?.ready.then(() => sync()).catch(() => {});
    reduced.addEventListener('change', () => {
      for (const animation of activeAnimations.values()) animation.cancel();
      activeAnimations.clear();
      sync();
    });
    sync();
  }
})();
