const legacyHostDeclaration = /var k=document\.documentElement,et="https:\/\/s3\.tradingview\.com\/external-embedding\/embed-widget-",at="https:\/\/widgets\.tradingview-widget\.com\/w\/"\+\([\w$]+\.locale\|\|"en"\)\+"\/tv-";/;

// These two functions are inserted into the recovered widget controller.
function D(slot) {
  clearTimeout(slot._tvWait);
  slot.querySelector('.tv__frame')?.replaceChildren();
  slot.classList.remove('is-mounted', 'is-ready', 'is-failed');
}

function m(slot) {
  if (!marketWidgetsAllowed()) return;
  const configuration = nt[slot.getAttribute('data-tv')];
  const mount = slot.querySelector('.tv__frame');
  if (!configuration || !mount) return;
  D(slot);
  const [kind, settings] = configuration(slot, N(), rt());
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(kind)) {
    slot.classList.add('is-failed');
    return;
  }

  const source = new URL(`/embed-widget/${kind}/`, 'https://www.tradingview-widget.com');
  for (const key of ['locale', 'symbol', 'market']) {
    if (typeof settings[key] === 'string' && settings[key]) source.searchParams.set(key, settings[key]);
  }
  source.hash = encodeURIComponent(JSON.stringify({
    ...settings,
    ...(kind === 'advanced-chart' ? { save_image: false } : {}),
    'page-uri': location.origin + location.pathname,
  }));

  const frame = document.createElement('iframe');
  frame.title = mount.getAttribute('aria-label') || 'TradingView market data';
  frame.style.width = frame.style.height = '100%';
  frame.style.border = '0';
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.allowFullscreen = true;
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');

  function fail() {
    if (!mount.contains(frame)) return;
    clearTimeout(slot._tvWait);
    frame.remove();
    slot.classList.add('is-failed');
  }
  frame.addEventListener('load', () => {
    if (!mount.contains(frame)) return;
    clearTimeout(slot._tvWait);
    slot.classList.add('is-ready');
  }, { once: true });
  frame.addEventListener('error', fail, { once: true });
  frame.src = source.href;
  slot.classList.add('is-mounted');
  slot._tvWait = setTimeout(fail, 15000);
  mount.append(frame);
}

function observeMarketWidgets(slots) {
  if (!('IntersectionObserver' in window)) {
    slots.forEach(m);
    return;
  }
  const pending = new Set();
  const parking = new Set();
  const interacted = new WeakSet();
  const exitTimers = new WeakMap();
  let mountTimer;
  let quietUntil = 0;

  function scheduleMount() {
    if (mountTimer || document.hidden || (!pending.size && !parking.size)) return;
    // Cross-origin frame startup and disposal can block scrolling. Spread
    // both out once the parent page or the quote carousel has stopped moving.
    mountTimer = setTimeout(() => {
      mountTimer = undefined;
      if (document.hidden) return;
      if (Date.now() < quietUntil) {
        scheduleMount();
        return;
      }
      if (parking.size) {
        const slot = parking.values().next().value;
        parking.delete(slot);
        rememberInteraction();
        if (!interacted.has(slot)) D(slot);
      } else {
        const slot = pending.values().next().value;
        pending.delete(slot);
        if (slot && !slot.closest('[hidden]') && !slot.classList.contains('is-mounted')) m(slot);
      }
      scheduleMount();
    }, Math.max(180, quietUntil - Date.now()));
  }

  function rememberInteraction() {
    const frame = document.activeElement;
    if (frame?.tagName !== 'IFRAME') return;
    const slot = frame.closest('[data-tv]');
    if (slot) interacted.add(slot);
  }

  // Keep the ticker, chart and any user-interacted widget mounted so their
  // local controls retain state. Untouched summaries can be parked offscreen.
  const persistent = new Set(['ticker-tape', 'tape', 'chart']);
  window.addEventListener('blur', () => setTimeout(rememberInteraction, 0));
  document.addEventListener('scroll', () => { quietUntil = Date.now() + 200; }, { capture: true, passive: true });
  document.addEventListener('visibilitychange', scheduleMount);
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      clearTimeout(exitTimers.get(target));
      exitTimers.delete(target);
      if (isIntersecting) {
        parking.delete(target);
        if (!target.classList.contains('is-mounted')) pending.add(target);
        scheduleMount();
        continue;
      }
      pending.delete(target);
      if (persistent.has(target.getAttribute('data-tv')) || interacted.has(target)
        || !target.classList.contains('is-mounted')) continue;
      exitTimers.set(target, setTimeout(() => {
        exitTimers.delete(target);
        parking.add(target);
        scheduleMount();
      }, 600));
    }
  }, { rootMargin: '40px 0px' });
  slots.forEach(slot => observer.observe(slot));
}

export function stabilizeMarketWidgetController(source) {
  if (source.includes('function observeMarketWidgets(')) return source;
  const start = source.indexOf('var I=T.filter(function(t){return t.hasAttribute("data-tv-defer")}');
  const end = source.indexOf('O()?P():', start);
  if (start < 0 || end < start) return source;
  const watch = observeMarketWidgets.toString();
  return source.slice(0, start) + '\n' + watch +
    '\nfunction P(){observeMarketWidgets(T.filter(slot=>!slot.hasAttribute("data-tv-chart-n")))}\n' + source.slice(end);
}

export function stabilizeMarketWidgetStyle(source) {
  if (source.includes('nortivo-widget-sheen')) return source;
  return source + `
.lm-minis { min-height: 151px; }
.lm-picks { min-height: 44px; }
/* Keep the static slots in flow before consent. The controller still gates
   every network connection on TradingView consent. */
html:not(.ck-tv) .lm .tv:not([hidden]) { display: block; }
html.ck-tv .lm .tv-ask { display: block; }
html.ck-tv .lm .tv-ask button { visibility: hidden; }
.tv__frame:before { animation: none; }
.tv iframe { transition-duration: .2s; }
/* Every widget already reserves a fixed responsive height. Make its contents
   independently paintable and skip them outside the browser's render range. */
.lm .tv__frame {
  contain: strict;
  content-visibility: auto;
}
.lm .tv.is-ready .tv__frame {
  background-color: var(--ground-2, #0c0d0e);
}
.lm .tv__frame > iframe {
  position: absolute;
  inset: 0;
}
.tv.is-mounted:not(.is-ready):not(.is-failed) .tv__frame:before {
  background: linear-gradient(100deg, transparent, rgba(242,243,243,.05), transparent) no-repeat;
  animation: nortivo-widget-sheen 1.8s linear infinite;
}
@keyframes nortivo-widget-sheen {
  from { transform: translateX(-100%); }
  to { transform: translateX(100%); }
}
@media (prefers-reduced-motion: reduce) {
  .tv.is-mounted:not(.is-ready):not(.is-failed) .tv__frame:before { animation: none; }
}
@media (max-width: 960px) {
  .lm-picks { min-height: 76px; }
}
`;
}

export function isolateMarketWidgetController(source) {
  const start = source.indexOf('function D(t){');
  const consent = source.match(/function O\(\)\{return!!\(window\.AndraConsent&&window\.AndraConsent\.has\("tv"\)\)\}/)?.[0];
  const end = source.indexOf(consent ? 'function Z(){' : 'function G(){', start);
  if (!legacyHostDeclaration.test(source) || start < 0 || end < start
    || !source.slice(start, end).includes('function lt(')) {
    throw new Error('The archived TradingView loader has changed. Check its embed isolation before importing.');
  }
  const gate = consent
    ? consent + '\nfunction marketWidgetsAllowed(){return O();}'
    : 'function marketWidgetsAllowed(){return true;}';
  return stabilizeMarketWidgetController((source.slice(0, start) + '\n' + gate + '\n' + D.toString() + '\n' + m.toString() + '\n' + source.slice(end))
    .replace(legacyHostDeclaration, 'var k=document.documentElement;'));
}

export function isolateMarketWidgetHtml(source, relativePath) {
  const versioned = source
    .replace(/(src="(?:[^"]*\/)?assets\/markets\.js)(?:\?[^"]*)?"/gi, '$1?v=nortivo-frame-2"')
    .replace(/(href="(?:[^"]*\/)?assets\/markets\.css)(?:\?[^"]*)?"/gi, '$1?v=nortivo-frame-2"');
  if (relativePath !== 'live-markets/index.html') return versioned;
  // TradingView publishes Economic Map as a Web Component only.
  const economicMap = /<div class="tv tv--econ" data-tv="econ">[\s\S]*?<\/p><\/div>/;
  const sourceLink = 'https://www.tradingview.com/widget-docs/widgets/economics/economic-map/';
  if (!economicMap.test(versioned) && !versioned.includes(sourceLink)) {
    throw new Error('The archived Economic Map slot has changed. Check its external source link.');
  }
  return versioned
    .replace(economicMap, `<p><a href="${sourceLink}" rel="noopener noreferrer nofollow" target="_blank">Explore the Economic Map on TradingView</a></p>`)
    .replace('data-tv-picks="lm-chart-slot" hidden', 'data-tv-picks="lm-chart-slot"');
}
