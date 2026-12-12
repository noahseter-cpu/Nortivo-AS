export const workspacePreviewDimensions = {
  en: {width: 2880, height: 1593},
  nb: {width: 2880, height: 1593},
};
export const workspacePreviewUrl = locale => `/terminal/workspace-preview-${locale === 'nb' ? 'nb' : 'en'}.webp?v=full-1`;

export function workspacePreviewDialog(locale) {
  const nb = locale === 'nb';
  const {width, height} = workspacePreviewDimensions[nb ? 'nb' : 'en'];
  const t = (en, norwegian) => nb ? norwegian : en;
  return `<dialog class="iv-preview-dialog" aria-labelledby="iv-preview-title" aria-describedby="iv-preview-hint" data-zoomed="false">
    <div class="iv-dialog-bar">
      <h2 id="iv-preview-title">Terminal Pro</h2>
      <canvas class="iv-preview-locator" width="152" height="84" aria-hidden="true"></canvas>
      <div class="iv-dialog-controls">
        <button type="button" data-preview-step="-1" aria-label="${t('Zoom out', 'Zoom ut')}" aria-controls="iv-preview-image">−</button>
        <output class="iv-preview-scale" aria-label="${t('Image scale','Bildeskala')}" aria-live="off"></output>
        <button type="button" data-preview-step="1" aria-label="${t('Zoom in', 'Zoom inn')}" aria-controls="iv-preview-image">+</button>
        <button class="iv-dialog-zoom" type="button" data-preview-zoom aria-pressed="false" aria-controls="iv-preview-image"
          data-fit="${t('Fit image','Tilpass')}" data-full="${t('Full size','Full størrelse')}">${t('Full size','Full størrelse')}</button>
      </div>
      <button class="iv-dialog-close" autofocus type="button">${t('Close','Lukk')}<span aria-hidden="true">×</span></button>
    </div>
    <p id="iv-preview-hint">${t('Screenshot with fictional market data. Tap to zoom. Drag or use the arrow keys to move around.','Skjermbilde med fiktive markedsdata. Trykk for å zoome. Dra eller bruk piltastene for å flytte bildet.')}</p>
    <div class="iv-dialog-image" id="iv-preview-image" tabindex="0" role="region" aria-label="${t('Terminal preview image','Forhåndsvisning av terminalen')}" aria-describedby="iv-preview-hint">
      <img src="${workspacePreviewUrl(locale)}" loading="lazy" decoding="async" draggable="false" width="${width}" height="${height}" alt="${t('Full Terminal Pro workspace, including the chart, watchlist, news and trading engine.','Hele Terminal Pro med kursgraf, overvåkingsliste, nyheter og handelsmotor.')}">
    </div>
  </dialog>`;
}

export function bindWorkspacePreview(scope) {
  const dialog = scope.querySelector('.iv-preview-dialog');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  const document = scope.ownerDocument || scope;
  const window = document.defaultView;
  const region = dialog.querySelector('.iv-dialog-image');
  const zoom = dialog.querySelector('[data-preview-zoom]');
  const image = dialog.querySelector('.iv-dialog-image img');
  const locator = dialog.querySelector('.iv-preview-locator');
  const context = locator?.getContext('2d');
  const scale = dialog.querySelector('.iv-preview-scale');
  const minus = dialog.querySelector('[data-preview-step="-1"]');
  const plus = dialog.querySelector('[data-preview-step="1"]');
  let trigger, pageState, fittedWidth;
  const fullSize = () => image.naturalWidth || Number(image.getAttribute('width'));

  function drawLocator() {
    if (!context || !image.naturalWidth || !dialog.open) return;
    const {width, height} = locator;
    const x = width * region.scrollLeft / region.scrollWidth;
    const y = height * region.scrollTop / region.scrollHeight;
    const w = width * region.clientWidth / region.scrollWidth;
    const h = height * region.clientHeight / region.scrollHeight;
    context.drawImage(image, 0, 0, width, height);
    context.fillStyle = '#0009';
    context.beginPath();
    context.rect(0, 0, width, height);
    context.rect(x, y, w, h);
    context.fill('evenodd');
    context.strokeStyle = '#f2f3f3';
    context.lineWidth = 2;
    context.strokeRect(x + 1, y + 1, w - 2, h - 2);
  }

  // Jump across the workspace without dragging through several screens on mobile.
  function locate(event) {
    const bounds = locator.getBoundingClientRect();
    region.scrollLeft = (event.clientX - bounds.left) / bounds.width * region.scrollWidth - region.clientWidth / 2;
    region.scrollTop = (event.clientY - bounds.top) / bounds.height * region.scrollHeight - region.clientHeight / 2;
  }
  locator?.addEventListener('pointerdown', event => {
    if (dialog.dataset.zoomed !== 'true' || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    locator.setPointerCapture(event.pointerId);
    locate(event);
    region.focus({preventScroll: true});
  });
  locator?.addEventListener('pointermove', event => {
    if (locator.hasPointerCapture(event.pointerId)) locate(event);
  });

  function updateControls() {
    const zoomed = dialog.dataset.zoomed === 'true';
    zoom.setAttribute('aria-pressed', String(zoomed));
    if (!image) return;
    zoom.textContent = zoomed ? zoom.dataset.fit : zoom.dataset.full;
    minus.disabled = !zoomed;
    plus.disabled = image.clientWidth >= fullSize();
    scale.textContent = Math.round(image.clientWidth / fullSize() * 100) + '%';
    drawLocator();
  }

  function fitPreview() {
    dialog.dataset.zoomed = 'false';
    region.scrollLeft = 0;
    region.scrollTop = 0;
    if (image) image.style.removeProperty('width');
    if (dialog.open && image) fittedWidth = image.clientWidth;
    updateControls();
  }

  // Keep the same point under the pointer, even when the dialog grows on a phone.
  function setWidth(width, point) {
    if (width <= fittedWidth) { fitPreview(); return; }
    const before = image.getBoundingClientRect();
    const u = point ? (point.x - before.left) / before.width : .5;
    const v = point ? (point.y - before.top) / before.height : .5;
    dialog.dataset.zoomed = 'true';
    image.style.width = Math.min(fullSize(), Math.round(width)) + 'px';
    const after = image.getBoundingClientRect();
    const frame = region.getBoundingClientRect();
    region.scrollLeft += after.left + u * after.width - (point?.x ?? frame.left + frame.width / 2);
    region.scrollTop += after.top + v * after.height - (point?.y ?? frame.top + frame.height / 2);
    updateControls();
  }

  function step(direction) {
    const frame = region.getBoundingClientRect();
    setWidth(image.clientWidth * (direction > 0 ? 1.5 : 1 / 1.5), {
      x: frame.left + frame.width / 2, y: frame.top + frame.height / 2
    });
  }

  scope.querySelectorAll('[data-enlarge]').forEach(link => link.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || dialog.open) return;
    event.preventDefault();
    trigger = event.currentTarget;
    const root = document.documentElement, body = document.body;
    pageState = {x: window.scrollX, y: window.scrollY, overflow: root.style.overflow,
      position: body.style.position, top: body.style.top, left: body.style.left, width: body.style.width};
    dialog.showModal();
    window.addEventListener?.('resize', fitPreview);
    fitPreview();
    root.style.overflow = 'hidden';
    Object.assign(body.style, {position: 'fixed', top: '-' + pageState.y + 'px', left: '-' + pageState.x + 'px', width: '100%'});
  }));
  zoom.addEventListener('click', () => {
    if (dialog.dataset.zoomed === 'true') { fitPreview(); return; }
    if (image) setWidth(fullSize());
    else {
      dialog.dataset.zoomed = 'true';
      updateControls();
    }
    region.focus({preventScroll: true});
  });
  minus?.addEventListener('click', () => step(-1));
  plus?.addEventListener('click', () => step(1));
  region.addEventListener('scroll', drawLocator, {passive: true});
  image?.addEventListener('load', () => { if (dialog.open) updateControls(); });
  dialog.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === '0') fitPreview();
    else if (event.key === '+' || event.key === '=') step(1);
    else if (event.key === '-') step(-1);
    else return;
    event.preventDefault();
    region.focus({preventScroll: true});
  });

  // A trackpad scroll pans natively. A pinch sends a ctrl-wheel event in Chromium.
  region.addEventListener('wheel', event => {
    if (!event.ctrlKey || !event.cancelable) return;
    event.preventDefault();
    setWidth(image.clientWidth * Math.exp(-event.deltaY * .01), {x: event.clientX, y: event.clientY});
  }, {passive: false});

  const pointers = new Map();
  let origin;
  const distance = (a,b) => Math.hypot(a.x - b.x, a.y - b.y);
  region.addEventListener('pointerdown', event => {
    if (event.button !== 0 || pointers.size >= 2) return;
    region.setPointerCapture(event.pointerId);
    const point = {x: event.clientX, y: event.clientY};
    pointers.set(event.pointerId, point);
    origin = pointers.size === 1 ? point : null;
  });
  region.addEventListener('pointermove', event => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const next = {x: event.clientX, y: event.clientY};
    pointers.set(event.pointerId, next);
    if (pointers.size === 2) {
      const [a,b] = pointers.values();
      const other = a === next ? b : a;
      const ratio = distance(next, other) / Math.max(1, distance(previous, other));
      setWidth(image.clientWidth * ratio, {x: (previous.x + other.x) / 2, y: (previous.y + other.y) / 2});
    } else {
      if (origin && distance(origin, next) < 4) return;
      origin = null;
      region.scrollLeft += previous.x - next.x;
      region.scrollTop += previous.y - next.y;
    }
  });
  region.addEventListener('pointerup', event => {
    if (!pointers.delete(event.pointerId) || !origin) return;
    if (dialog.dataset.zoomed === 'true') fitPreview();
    else setWidth(Math.max(fittedWidth * 1.6, fullSize() * .65), origin);
    origin = null;
  });
  region.addEventListener('lostpointercapture', event => {
    if (pointers.delete(event.pointerId)) origin = null;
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
    pointers.clear();
    window.removeEventListener?.('resize', fitPreview);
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
