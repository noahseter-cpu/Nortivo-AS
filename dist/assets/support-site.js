(() => {
  'use strict';
  const dictionaries = {"nb":{"nav.products":"Produkter","nav.services":"Tjenester","nav.about":"Om Nortivo","nav.menu":"Meny","nav.close":"Lukk meny","nav.label":"Hovedmeny","footer.rights":"© 2026 Nortivo","footer.language":"Språk","nav.footer":"Bunnmeny","market.privacy":"Personvern","master.supportLabel":"Kundesupport","audit.feedbackTitle":"Tilbakemeldinger","aboutRefine.footerContact":"Kontakt","aboutRefine.footerCompany":"Selskapet"},"en":{"nav.products":"Products","nav.services":"Services","nav.about":"About Nortivo","nav.menu":"Menu","nav.close":"Close menu","nav.label":"Main navigation","footer.rights":"© 2026 Nortivo","footer.language":"Language","nav.footer":"Footer navigation","market.privacy":"Privacy","master.supportLabel":"Customer support","audit.feedbackTitle":"Feedback","aboutRefine.footerContact":"Contact","aboutRefine.footerCompany":"Company"}};
  const supported = ['nb', 'en'];
  const storageKey = 'nortivo-site-language';
  const currentUrl = new URL(location.href);
  const pathLanguage = location.pathname.split('/')[1];
  let saved = ''; try { saved = localStorage.getItem(storageKey) || ''; } catch {}
  let language = [currentUrl.searchParams.get('lang'), pathLanguage, saved, document.documentElement.dataset.countryLanguage, 'en'].find(x => supported.includes(x));
  const translate = key => dictionaries[language]?.[key] ?? dictionaries.en[key] ?? key;
  const withoutLanguage = pathname => pathname.replace(/^\/(nb|en)(?=\/|$)/, '') || '/';
  const platformOrigin = 'https://invest.nortivo.no';
  const platformBases = ['/terminal/', '/pricing/', '/portfolio/'];
  function updateLinks(root = document) {
    root.querySelectorAll('a[href]').forEach(link => {
      const raw = link.getAttribute('href');
      if (!raw || raw.startsWith('#')) return;
      const url = new URL(raw, location.href);
      const isPlatform = url.origin === platformOrigin;
      if ((!isPlatform && url.origin !== location.origin) || url.pathname.startsWith('/assets/') || url.pathname.startsWith('/.netlify/')) return;
      const base = withoutLanguage(url.pathname);
      if (isPlatform && !platformBases.includes(base)) return;
      if (!['/', '/products/', '/support/', '/admin/', '/privacy/', '/about/', '/services/', '/contact/', '/restaurant/', '/studio/', '/arc/', '/studio/services/', '/reviews/', '/report-2026/', ...platformBases].includes(base)) return;
      url.pathname = '/' + language + base;
      url.searchParams.delete('lang');
      const localized = (isPlatform ? platformOrigin : '') + url.pathname + url.search + url.hash;
      if (localized !== raw) link.setAttribute('href', localized);
    });
  }
  function applyTranslations(root = document) {
    root.querySelectorAll('[data-i18n]').forEach(el => {
      const key = el.dataset.i18n;
      const value = dictionaries[language]?.[key];
      if (value !== undefined && el.textContent !== value) el.textContent = value;
    });
    for (const [attribute, destination] of [['data-i18n-placeholder', 'placeholder'], ['data-i18n-aria', 'aria-label'], ['data-i18n-title', 'title'], ['data-i18n-alt', 'alt']]) {
      root.querySelectorAll('[' + attribute + ']').forEach(el => {
        const key = el.getAttribute(attribute);
        const value = dictionaries[language]?.[key];
        if (value !== undefined && el.getAttribute(destination) !== value) el.setAttribute(destination, value);
      });
    }
    root.querySelectorAll('[data-language]').forEach(button => {
      const pressed = String(button.dataset.language === language);
      if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
    });
    const page = document.body?.dataset.page;
    if (page && dictionaries[language]?.['meta.' + page + '.title']) {
      document.title = translate('meta.' + page + '.title');
      for (const selector of ['meta[name="description"]', 'meta[property="og:description"]']) {
        document.querySelector(selector)?.setAttribute('content', translate('meta.' + page + '.description'));
      }
      document.querySelector('meta[property="og:title"]')?.setAttribute('content', document.title);
    }
    document.documentElement.lang = language;
    const basePath = withoutLanguage(location.pathname);
    if (['/', '/products/', '/support/', '/admin/', '/privacy/', '/about/', '/services/', '/contact/', '/restaurant/', '/studio/', '/arc/', '/studio/services/', '/reviews/'].includes(basePath)) {
      const canonical = 'https://nortivo.no/' + language + basePath;
      document.querySelector('link[rel="canonical"]')?.setAttribute('href', canonical);
      document.querySelector('meta[property="og:url"]')?.setAttribute('content', canonical);
    }
    document.querySelector('meta[property="og:locale"]')?.setAttribute('content', language === 'nb' ? 'nb_NO' : 'en_GB');
    updateLinks(root);
  }
  function setLanguage(next) {
    if (!supported.includes(next)) return;
    language = next;
    try { localStorage.setItem(storageKey, language); } catch {}
    document.cookie = 'nortivo_language=' + language + '; Path=/; Max-Age=31536000; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
    const url = new URL(location.href);
    const base = withoutLanguage(url.pathname);
    if (['/', '/products/', '/support/', '/admin/', '/privacy/', '/about/', '/services/', '/contact/', '/restaurant/', '/studio/', '/arc/', '/studio/services/', '/reviews/'].includes(base)) {
      url.pathname = '/' + language + base;
      url.searchParams.delete('lang');
    } else url.searchParams.set('lang', language);
    history.replaceState(null, '', url.pathname + url.search + url.hash);
    applyTranslations();
    document.dispatchEvent(new CustomEvent('nortivo:language', {detail: {language}}));
  }
  function register(copy) {
    for (const lang of supported) Object.assign(dictionaries[lang], copy[lang] || {});
    applyTranslations();
  }
  window.Nortivo = {getLanguage: () => language, setLanguage, register, translate, applyTranslations};
  document.documentElement.lang = language;
  document.addEventListener('click', event => {
    const languageButton = event.target.closest('[data-language]');
    if (languageButton) setLanguage(languageButton.dataset.language);
    const projectLink = event.target.closest('[data-project-type]');
    if (projectLink) {
      const select = document.querySelector('#project-type');
      if (select) select.value = projectLink.dataset.projectType;
    }
  });
  const projectType = currentUrl.searchParams.get('project');
  const projectSelect = document.querySelector('#project-type');
  if (projectSelect && ['web', 'app', 'other', 'guide', 'bot', 'crypto', 'feedback'].includes(projectType)) projectSelect.value = projectType;
  if (projectSelect && projectType === 'feedback') {
    document.getElementById('contact-title').dataset.i18n = 'reviews.contactHeading';
    document.querySelector('.contact-intro > p').dataset.i18n = 'reviews.contactIntro';
    document.getElementById('contact-message-hint').dataset.i18n = 'reviews.contactHint';
  }
  const oldSection = location.hash.slice(1);
  if (document.body?.dataset.page === 'products' && oldSection === 'app-view') {
    location.replace('/' + language + '/arc/#app-view');
  }
  if (document.body?.dataset.page === 'home' && ['about', 'services', 'contact', 'arc'].includes(oldSection)) {
    location.replace('/' + language + '/' + (oldSection === 'arc' ? 'arc' : oldSection) + '/');
  }
  const menuButton = document.querySelector('.menu-toggle');
  const menu = document.querySelector('.mobile-nav');
  const menuHeader = menuButton?.closest('.site-header');
  const menuLabel = menuButton?.querySelector('[data-i18n]');
  const desktopMenu = matchMedia(document.querySelector('.company-symbol') ? '(min-width: 1161px)' : '(min-width: 881px)');
  const reducedMenuMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const focusableMenuSelector = 'a[href],button,input,select,textarea,[tabindex]';
  let menuMotion;
  let menuModal;
  const menuIsOpen = () => menuButton?.getAttribute('aria-expanded') === 'true';
  const contains = (root, element) => root === element || Boolean(root?.contains?.(element));
  const menuCanFocus = element => element && !element.disabled && !element.hidden
    && element.getAttribute('tabindex') !== '-1' && !element.closest?.('[hidden]')
    && !element.closest?.('[inert]') && (!element.getClientRects || element.getClientRects().length > 0);
  const menuFocusables = () => [...(menuHeader || menu)?.querySelectorAll(focusableMenuSelector) || []]
    .filter(menuCanFocus);
  const focusMenuElement = element => element?.focus({ preventScroll: true });
  function updateMenuLabel(open) {
    if (!menuLabel) return;
    const key = open ? 'nav.close' : 'nav.menu';
    menuLabel.dataset.i18n = key;
    menuLabel.setAttribute('data-i18n', key);
    menuLabel.textContent = translate(key);
  }
  function lockMenuBackground() {
    if (menuModal) return;
    const scroll = [document.documentElement, document.body].filter(element => element?.style?.setProperty)
      .map(element => ({ element, properties: ['overflow', 'overflow-x', 'overflow-y'].map(property =>
        [property, element.style.getPropertyValue(property), element.style.getPropertyPriority(property)]) }));
    const inert = [];
    const semantics = menuHeader ? ['role', 'aria-modal', 'aria-label'].map(name => [name, menuHeader.getAttribute(name)]) : [];
    menuModal = { scroll, inert, semantics };
    scroll.forEach(({ element }) => element.style.setProperty('overflow', 'hidden'));
    // Keep the navigation landmark and the language/close controls in one modal region.
    if (!menuHeader) return;
    menuHeader.setAttribute('role', 'dialog');
    menuHeader.setAttribute('aria-modal', 'true');
    menuHeader.setAttribute('aria-label', menu.getAttribute('aria-label') || translate('nav.label'));
    let branch = menuHeader;
    while (branch && branch !== document.body) {
      const parent = branch.parentElement;
      if (!parent) break;
      [...parent.children].filter(element => element !== branch).forEach(element => {
        inert.push([element, element.getAttribute('inert')]);
        element.setAttribute('inert', '');
      });
      branch = parent;
    }
  }
  function unlockMenuBackground() {
    if (!menuModal) return;
    const { scroll, inert, semantics } = menuModal;
    menuModal = null;
    scroll.forEach(({ element, properties }) => {
      element.style.removeProperty('overflow');
      properties.forEach(([property, value, priority]) => {
        if (value) element.style.setProperty(property, value, priority);
      });
    });
    inert.forEach(([element, value]) => value === null ? element.removeAttribute('inert') : element.setAttribute('inert', value));
    semantics.forEach(([name, value]) => value === null ? menuHeader.removeAttribute(name) : menuHeader.setAttribute(name, value));
  }
  function renderMenu(open, animate = false) {
    menuMotion?.cancel();
    menuMotion = null;
    if (!menu) return;
    // Keyboard navigation is immediate; pointer toggles show spatial continuity.
    if (!animate || reducedMenuMotion.matches || !menu.animate) {
      menu.hidden = !open;
      return;
    }
    menu.hidden = false;
    menuMotion = menu.animate(open
      ? [{opacity:.65, transform:'translateY(-8px)'}, {opacity:1, transform:'translateY(0)'}]
      : [{opacity:1, transform:'translateY(0)'}, {opacity:.65, transform:'translateY(-8px)'}],
      {duration:220, easing:'cubic-bezier(0.23, 1, 0.32, 1)'});
    menuMotion.onfinish = () => { menu.hidden = !menuIsOpen(); menuMotion = null; };
  }
  function closeMenu(restore = false, animate = false, desktop = false) {
    if (!menu || !menuButton) return;
    const wasOpen = menuIsOpen();
    const active = document.activeElement;
    menuButton.setAttribute('aria-expanded', 'false');
    unlockMenuBackground();
    // Never leave focus inside the now-hidden mobile navigation on a wider screen.
    if (desktop && (contains(menu, active) || active === menuButton)) {
      const equivalentLink = [...menuHeader?.querySelectorAll('.desktop-nav a[href]') || []]
        .find(link => link.getAttribute('href') === active?.getAttribute('href') && menuCanFocus(link));
      focusMenuElement(equivalentLink || menuHeader?.querySelector('.brand'));
    } else if (wasOpen && (restore || contains(menu, active))) focusMenuElement(menuButton);
    menu.setAttribute('aria-hidden', 'true');
    menu.setAttribute('inert', '');
    if (menuHeader) delete menuHeader.dataset.menuOpen;
    updateMenuLabel(false);
    renderMenu(false, animate && wasOpen);
  }
  menuButton?.addEventListener('click', event => {
    if (!menu || desktopMenu.matches) return;
    if (menuIsOpen()) return closeMenu(true, Boolean(event.detail));
    menuButton.setAttribute('aria-expanded', 'true');
    menu.removeAttribute('aria-hidden');
    menu.removeAttribute('inert');
    if (menuHeader) menuHeader.dataset.menuOpen = 'true';
    updateMenuLabel(true);
    renderMenu(true, Boolean(event.detail));
    const firstLink = [...menu.querySelectorAll('a[href]')].find(menuCanFocus);
    focusMenuElement(!event.detail ? firstLink || menuButton : menuButton);
    lockMenuBackground();
  });
  (menuHeader || menu)?.addEventListener('click', event => { if (event.target.closest('a')) closeMenu(); });
  document.addEventListener('keydown', event => {
    if (!menuIsOpen()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
    } else if (event.key === 'Tab') {
      const available = menuFocusables();
      if (!menuHeader && menuCanFocus(menuButton)) available.unshift(menuButton);
      const first = available[0] || menuButton;
      const last = available[available.length - 1] || menuButton;
      const active = document.activeElement;
      if (!available.includes(active) || (event.shiftKey ? active === first : active === last)) {
        event.preventDefault();
        focusMenuElement(event.shiftKey ? last : first);
      }
    }
  });
  document.addEventListener('focusin', event => {
    if (menuIsOpen() && !contains(menuHeader || menu, event.target) && event.target !== menuButton)
      focusMenuElement(menuFocusables()[0] || menuButton);
  });
  document.addEventListener('nortivo:language', () => closeMenu());
  desktopMenu.addEventListener('change', event => { if (event.matches) closeMenu(false, false, true); });
  reducedMenuMotion.addEventListener('change', event => { if (event.matches) renderMenu(menuIsOpen()); });
  window.addEventListener?.('pagehide', () => closeMenu());
  document.addEventListener('pointerdown', () => { document.documentElement.dataset.input = 'pointer'; }, {passive:true});
  document.addEventListener('keydown', () => { document.documentElement.dataset.input = 'keyboard'; });
  applyTranslations();
  // About hides its native fallback only after this menu controller is initialized.
  if (menuButton && menu && document.body?.dataset.page === 'about') document.body.dataset.aboutReady = 'true';
})();
