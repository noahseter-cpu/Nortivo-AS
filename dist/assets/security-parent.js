/* Parent marketing navigation and native disclosure feedback only.
   Report drafting remains in the unchanged security-core/preview.js. */
(() => {
  'use strict';
  const root = document.body;
  if (!root.matches('body.sp-site[data-surface="parent"]')) return;
  const menu = document.querySelector('.sp-menu');
  const navigation = document.getElementById('parent-navigation');
  const header = document.querySelector('.sp-header');
  const main = document.querySelector('main');
  const footer = document.querySelector('.sp-footer');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const compact = matchMedia('(max-width: 1160px)');
  const menuText = document.documentElement.lang === 'nb' ? ['Meny', 'Lukk meny'] : ['Menu', 'Close menu'];
  const focusable = 'a[href],button:not([disabled]),summary,input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]';
  function menuState(open, restore = false) {
    menu.setAttribute('aria-expanded', String(open));
    menu.textContent = menuText[Number(open)];
    navigation.hidden = !open;
    navigation.inert = !open;
    main.inert = open;
    footer.inert = open;
    root.classList.toggle('sp-menu-open', open);
    if (restore) menu.focus({preventScroll:true});
  }
  root.classList.add('sp-enhanced');
  menu.hidden = false;
  menuState(false);
  menu.addEventListener('click', event => {
    const open = menu.getAttribute('aria-expanded') !== 'true';
    menuState(open);
    if (open && event.detail === 0) navigation.querySelector('a')?.focus();
  });
  menu.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown') return;
    event.preventDefault();
    menuState(true);
    navigation.querySelector('a')?.focus();
  });
  navigation.addEventListener('click', event => {
    if (event.target.closest('a')) menuState(false);
  });
  document.addEventListener('keydown', event => {
    if (menu.getAttribute('aria-expanded') !== 'true') return;
    if (event.key === 'Escape') {
      event.preventDefault();
      menuState(false, true);
    } else if (event.key === 'Tab') {
      const items = [...header.querySelectorAll(focusable)].filter(item => item.getClientRects().length);
      const first = items[0], last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  });
  compact.addEventListener('change', event => {
    if (event.matches) return;
    const hiddenFocus = navigation.contains(document.activeElement) || document.activeElement === menu;
    menuState(false);
    if (hiddenFocus) document.querySelector('.sp-desktop-nav a')?.focus();
  });
  const permittedAnchors = new Set(['main','services','framework','controls','privacy','report','service-cybersecurity','service-website-security','service-account-security','service-website-design','service-asset-recovery']);
  const languages = [...document.querySelectorAll('.sp-languages a')].map(link => [link, link.getAttribute('href')]);
  function anchorContext() {
    const anchor = location.hash.slice(1);
    for (const [link, base] of languages) link.href = base + (permittedAnchors.has(anchor) ? '#' + anchor : '');
    const target = permittedAnchors.has(anchor) && document.getElementById(anchor);
    if (!target) return;
    for (let current = target; current; current = current.parentElement) if (current.tagName === 'DETAILS') current.open = true;
  }
  anchorContext();
  addEventListener('hashchange', anchorContext);
  const active = new Map();
  for (const details of document.querySelectorAll('.sp-disclosure')) {
    const summary = details.querySelector(':scope > summary');
    summary?.addEventListener('click', event => {
      const previous = active.get(details);
      if (event.button !== 0) return;
      const next = previous ? !previous.open : !details.open;
      if (reduced.matches || event.detail === 0 || !details.animate) {
        if (previous) {
          event.preventDefault();
          previous.animation.cancel();
          active.delete(details);
          details.classList.remove('is-animating');
          details.open = next;
        }
        return;
      }
      event.preventDefault();
      const from = details.getBoundingClientRect().height;
      previous?.animation.cancel();
      details.open = next;
      const to = details.getBoundingClientRect().height;
      details.open = true;
      details.classList.add('is-animating');
      const animation = details.animate([{height:from+'px'},{height:to+'px'}], {duration:200,easing:'cubic-bezier(.23,1,.32,1)'});
      active.set(details,{animation,open:next});
      animation.onfinish = () => {
        if (active.get(details)?.animation !== animation) return;
        active.delete(details);
        details.open = next;
        details.classList.remove('is-animating');
      };
    });
  }
  reduced.addEventListener('change', () => {
    for (const [details, state] of active) {
      state.animation.cancel();
      details.open = state.open;
      details.classList.remove('is-animating');
    }
    active.clear();
  });
})();
