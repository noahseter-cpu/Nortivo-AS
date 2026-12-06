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
  return (source.slice(0, start) + '\n' + gate + '\n' + D.toString() + '\n' + m.toString() + '\n' + source.slice(end))
    .replace(legacyHostDeclaration, 'var k=document.documentElement;');
}

export function isolateMarketWidgetHtml(source, relativePath) {
  const versioned = source.replace(/(src="(?:[^"]*\/)?assets\/markets\.js)(?:\?[^"]*)?"/gi, '$1?v=nortivo-frame-1"');
  if (relativePath !== 'live-markets/index.html') return versioned;
  // TradingView publishes Economic Map as a Web Component only.
  const economicMap = /<div class="tv tv--econ" data-tv="econ">[\s\S]*?<\/p><\/div>/;
  if (!economicMap.test(versioned)) throw new Error('The archived Economic Map slot has changed. Check its external source link.');
  return versioned.replace(economicMap, '<p><a href="https://www.tradingview.com/widget-docs/widgets/economics/economic-map/" rel="noopener noreferrer nofollow" target="_blank">Explore the Economic Map on TradingView</a></p>');
}
