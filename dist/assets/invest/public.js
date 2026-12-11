import {bindWorkspacePreview} from './workspace-preview.mjs';

(() => {
  const menu = document.querySelector('.iv-menu-button');
  const mobile = document.querySelector('.iv-mobile-nav');
  const setMenu = open => {
    menu.setAttribute('aria-expanded', String(open));
    mobile.hidden = !open;
  };
  menu.addEventListener('click', () => setMenu(mobile.hidden));
  mobile.addEventListener('click', event => { if (event.target.closest('a')) setMenu(false); });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !mobile.hidden) { setMenu(false); menu.focus(); }
  });
  matchMedia('(min-width: 1181px)').addEventListener('change', event => {
    if (!event.matches || mobile.hidden) return;
    const focusWasInside = mobile.contains(document.activeElement);
    setMenu(false);
    if (focusWasInside) document.querySelector('.iv-brand')?.focus();
  });

  bindWorkspacePreview(document);

  // Only the public overview uses the progressive navigation fallback. Publish
  // readiness after the menu and supported preview handlers have been bound.
  const home = document.querySelector('body.iv-home');
  if (home && menu && mobile) home.dataset.homeReady = 'true';

})();
