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

  const dialog = document.querySelector('.iv-preview-dialog');
  if (dialog && typeof dialog.showModal === 'function') {
    const region = dialog.querySelector('.iv-dialog-image');
    const zoom = dialog.querySelector('[data-preview-zoom]');
    let trigger, pageState;
    function fitPreview() {
      dialog.dataset.zoomed = 'false';
      zoom.setAttribute('aria-pressed', 'false');
      region.scrollLeft = 0;
      region.scrollTop = 0;
    }
    document.querySelectorAll('[data-enlarge]').forEach(link => link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || dialog.open) return;
      event.preventDefault();
      trigger = event.currentTarget;
      fitPreview();
      const root = document.documentElement, body = document.body;
      pageState = {x: window.scrollX, y: window.scrollY, overflow: root.style.overflow,
        position: body.style.position, top: body.style.top, left: body.style.left, width: body.style.width};
      dialog.showModal();
      root.style.overflow = 'hidden';
      Object.assign(body.style, {position: 'fixed', top: '-' + pageState.y + 'px', left: '-' + pageState.x + 'px', width: '100%'});
    }));
    zoom.addEventListener('click', () => {
      const fullSize = dialog.dataset.zoomed !== 'true';
      dialog.dataset.zoomed = String(fullSize);
      zoom.setAttribute('aria-pressed', String(fullSize));
      region.scrollLeft = 0;
      region.scrollTop = 0;
      if (fullSize) region.focus({preventScroll: true});
    });
    region.addEventListener('keydown', event => {
      if (dialog.dataset.zoomed !== 'true' || event.target !== region) return;
      const steps = {ArrowLeft: [-80, 0], ArrowRight: [80, 0], ArrowUp: [0, -80], ArrowDown: [0, 80],
        PageUp: [0, -region.clientHeight * .8], PageDown: [0, region.clientHeight * .8]};
      if (steps[event.key]) {
        event.preventDefault();
        region.scrollBy({left: steps[event.key][0], top: steps[event.key][1], behavior: 'instant'});
      } else if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        region.scrollTo({left: event.key === 'Home' ? 0 : region.scrollWidth, top: event.key === 'Home' ? 0 : region.scrollHeight, behavior: 'instant'});
      }
    });
    dialog.querySelector('.iv-dialog-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      if (pageState) {
        const root = document.documentElement, body = document.body;
        root.style.overflow = pageState.overflow;
        Object.assign(body.style, {position: pageState.position, top: pageState.top, left: pageState.left, width: pageState.width});
        window.scrollTo({left: pageState.x, top: pageState.y, behavior: 'instant'});
        pageState = null;
      }
      fitPreview();
      trigger?.focus({preventScroll: true});
    });
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    });
  }

  // Only the public overview uses the progressive navigation fallback. Publish
  // readiness after the menu and supported preview handlers have been bound.
  const home = document.querySelector('body.iv-home');
  if (home && menu && mobile) home.dataset.homeReady = 'true';

  const plans = document.querySelector('#plans');
  if (!plans) return;
  // The public page is rendered in full before optional purchase-readiness checks.
  async function checkAvailability() {
    const labels = plans.querySelectorAll('[data-plan-availability]');
    const nb = document.documentElement.lang === 'nb';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    try {
      const response = await fetch('/.netlify/functions/terminal?action=product-plans', {credentials:'omit', signal:controller.signal, cache:'no-store'});
      if (!response.ok) throw new Error('catalog');
      const catalog = await response.json();
      for (const label of labels) {
        const ready = catalog.availability?.[label.dataset.planAvailability]?.ready;
        if (typeof ready !== 'boolean') continue;
        label.textContent = ready
          ? (nb ? 'Kjøp er tilgjengelig på abonnementssiden.' : 'Purchase is available on the plans page.')
          : (nb ? 'Nye kjøp er ikke åpnet.' : 'New purchases are currently closed.');
      }
    } catch {
      for (const label of labels) label.textContent = nb ? 'Kjøpstilgjengelighet er ikke bekreftet.' : 'Purchase availability could not be confirmed.';
    } finally { clearTimeout(timer); }
  }
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {observer.disconnect(); checkAvailability();}
    }, {rootMargin:'180px'});
    observer.observe(plans);
  } else { checkAvailability(); }
})();

