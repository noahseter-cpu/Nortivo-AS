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
      <h2 id="iv-preview-title">Terminal Pro · ${t('Sample data','Eksempeldata')}</h2>
      <div class="iv-dialog-controls">
        <button class="iv-dialog-zoom" type="button" data-preview-zoom aria-pressed="false" aria-controls="iv-preview-image">${t('Full size','Full størrelse')}</button>
        <button class="iv-dialog-close" autofocus type="button">${t('Close','Lukk')}</button>
      </div>
    </div>
    <p id="iv-preview-hint">${t('Screenshot with fictional market data. In full size, use the arrow keys to explore the image. Escape closes the preview.','Skjermbilde med fiktive markedsdata. Bruk piltastene til å undersøke bildet i full størrelse. Escape lukker forhåndsvisningen.')}</p>
    <div class="iv-dialog-image" id="iv-preview-image" tabindex="0" role="region" aria-label="${t('Terminal preview image','Forhåndsvisning av terminalen')}" aria-describedby="iv-preview-hint">
      <img src="${workspacePreviewUrl(locale)}" loading="lazy" decoding="async" width="${width}" height="${height}" alt="${t('Full Terminal Pro workspace, including the chart, watchlist, news and trading engine.','Hele Terminal Pro med kursgraf, overvåkingsliste, nyheter og handelsmotor.')}">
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
  let trigger, pageState;
  function fitPreview() {
    dialog.dataset.zoomed = 'false';
    zoom.setAttribute('aria-pressed', 'false');
    region.scrollLeft = 0;
    region.scrollTop = 0;
  }
  scope.querySelectorAll('[data-enlarge]').forEach(link => link.addEventListener('click', event => {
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
