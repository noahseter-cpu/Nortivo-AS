const desk = document.querySelector('[data-live-markets]');

if (desk) start(desk);

function start(root) {
  const norwegian = document.documentElement.lang === 'nb';
  const t = (english, nb) => norwegian ? nb : english;
  const { marketGroups, directory, researchCompanies } = JSON.parse(root.dataset.config);
  const tickers = new Map(directory.map(entry => [entry.symbol, entry.name]));
  const issuers = new Set(researchCompanies);
  const cells = [...root.querySelectorAll('[data-chart-cell]')];
  const originalSymbols = cells.map(cell => cell.dataset.symbol);
  const status = root.querySelector('[data-lm-status]');
  const layout = root.querySelector('#lm-layout');
  const category = root.querySelector('#lm-market');
  const instrument = root.querySelector('#lm-instrument');
  const search = root.querySelector('#lm-symbol');
  const compare = root.querySelector('#lm-compare');
  const compareClear = root.querySelector('[data-compare-clear]');
  const follows = [...root.querySelectorAll('[data-follow]')];
  const chartGrid = root.querySelector('[data-chart-grid]');
  const researchNote = root.querySelector('[data-follow-note]');
  const research = root.querySelector('[data-research-link]');
  const researchUrl = new URL(research.href);
  const venueSymbols = /^(?:NASDAQ|NYSE|AMEX|NYSEARCA|BATS|OMXOSL|OSL|EURONEXT|LSE|XETR|BME|SIX):[A-Z0-9.\-]+$/;
  const allowedSymbol = /^(?:[A-Z0-9]{1,12}:)?[A-Z0-9][A-Z0-9._!&-]{0,19}$/;
  const parameters = new URL(location.href).searchParams;
  const normalize = input => String(input ?? '').trim().toUpperCase();
  const defaultSymbol = originalSymbols[0];
  let symbol = normalize(parameters.get('symbol'));
  if (!allowedSymbol.test(symbol)) symbol = defaultSymbol;
  let comparison = '';
  let columns = 1;
  const indicators = new Set();
  const frameState = new WeakMap();
  const parkTimers = new WeakMap();
  const pendingSettings = new WeakMap();
  const pendingMounts = new Set();
  const pendingParks = new Set();
  const interactedWidgets = new WeakSet();
  const reusableWidgets = new Set([
    'mini-symbol-overview', 'symbol-info', 'market-quotes', 'symbol-overview',
    'market-overview', 'hotlists', 'timeline', 'stock-heatmap', 'forex-cross-rates', 'screener',
  ]);
  let mountTimer;
  let quietUntil = 0;
  const studies = {
    ma50: { id: 'MASimple@tv-basicstudies', inputs: { length: 50 } },
    ma200: { id: 'MASimple@tv-basicstudies', inputs: { length: 200 } },
    bollinger: { id: 'BB@tv-basicstudies' },
    rsi: { id: 'RSI@tv-basicstudies' },
    macd: { id: 'MACD@tv-basicstudies' },
  };
  const frameOrigin = 'https://www.tradingview-widget.com';
  const standardSettings = { colorTheme: 'dark', isTransparent: false, width: '100%', height: '100%' };
  const chartLink = ticker => 'https://www.tradingview.com/chart/?symbol=' + encodeURIComponent(ticker);

  function widgetSource(kind, options) {
    const url = new URL('/embed-widget/' + kind + '/', frameOrigin);
    // TradingView localization belongs in the query string; widget configuration stays in the fragment.
    url.searchParams.set('locale', 'en');
    url.hash = encodeURIComponent(JSON.stringify({
      ...standardSettings, ...options,
      'page-uri': location.origin + location.pathname,
    }));
    return url.href;
  }

  function unmount(slot, parked = false) {
    const entry = frameState.get(slot);
    clearTimeout(entry?.timer);
    entry?.stopListening?.();
    frameState.delete(slot);
    const mount = slot.querySelector('[data-widget-frame]');
    mount.querySelector('iframe')?.remove();
    const placeholder = mount.querySelector('[data-widget-placeholder]');
    placeholder.hidden = false;
    placeholder.textContent = parked
      ? t('Loads when this quote comes into view.', 'Lastes når kursen kommer til syne.')
      : t('Connecting to TradingView…', 'Kobler til TradingView …');
    slot.removeAttribute('data-widget-state');
    slot.setAttribute('aria-busy', 'false');
    const retry = slot.querySelector('[data-widget-retry]');
    if (retry) retry.hidden = true;
  }

  // These embed types send lifecycle messages even when their data is delayed.
  // Other TradingView views only expose the browser's frame-load event.
  const signallingWidgets = new Set(['ticker-tape','mini-symbol-overview','advanced-chart',
    'symbol-info','forex-cross-rates','forex-heat-map']);
  const providerSignals = new Set(['tv-widget-load','tv-widget-ready','tv-widget-resize-iframe']);

  function mountWidget(slot) {
    const state = pendingSettings.get(slot);
    const { kind, options, title } = state || {
      kind: slot.dataset.lmWidget,
      options: JSON.parse(slot.dataset.options),
      title: slot.dataset.title,
    };
    if (!kind) return;
    const source = widgetSource(kind, options);
    if (frameState.get(slot)?.source === source) return;
    unmount(slot);

    const target = slot.querySelector('[data-widget-frame]');
    const placeholder = target.querySelector('[data-widget-placeholder]');
    const iframe = document.createElement('iframe');
    iframe.title = title;
    iframe.lang = 'en';
    // Keep the cross-origin widget in its frame. The page has separate source links.
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    iframe.src = source;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.allowFullscreen = true;
    const entry = {
      iframe, source, timer: setTimeout(fail, 12000),
    };
    frameState.set(slot, entry);
    slot.dataset.widgetState = 'loading';
    slot.setAttribute('aria-busy', 'true');

    function fail() {
      if (frameState.get(slot) !== entry || entry.failed) return;
      entry.failed = true;
      entry.stopListening?.();
      clearTimeout(entry.timer);
      iframe.remove();
      slot.dataset.widgetState = 'unavailable';
      slot.setAttribute('aria-busy', 'false');
      const retry = slot.querySelector('[data-widget-retry]');
      if (retry) {
        retry.hidden = false;
        retry.textContent = t('Retry', 'Prøv igjen');
        retry.setAttribute('aria-label', t('Retry loading', 'Prøv å laste på nytt') + ': ' + title);
      }
      placeholder.hidden = false;
      placeholder.textContent = kind === 'ticker-tape' ? t('Market ticker unavailable', 'Markedstickeren er utilgjengelig')
        : kind === 'mini-symbol-overview' ? t('Quote unavailable', 'Kursen er utilgjengelig')
        : t('TradingView did not load. Try again or open the source.', 'TradingView ble ikke lastet inn. Prøv igjen eller åpne kilden.');
    }
    function loaded() {
      if (frameState.get(slot) !== entry || entry.failed) return;
      entry.stopListening?.();
      clearTimeout(entry.timer);
      placeholder.hidden = true;
      slot.dataset.widgetState = 'loaded';
      slot.setAttribute('aria-busy', 'false');
    }
    if (signallingWidgets.has(kind)) {
      // Browsers fire iframe load for blocked cross-origin documents too.
      const onMessage = event => {
        if (event.origin === frameOrigin && event.source === iframe.contentWindow && providerSignals.has(event.data?.name)) loaded();
      };
      window.addEventListener('message', onMessage);
      entry.stopListening = () => window.removeEventListener('message', onMessage);
    } else {
      iframe.addEventListener('load', () => {
        loaded();
        // Legacy embeds provide no readiness signal. Keep recovery within reach.
        if (frameState.get(slot) === entry) {
          const retry = slot.querySelector('[data-widget-retry]');
          retry.hidden = false;
          retry.textContent = t('Reload', 'Last på nytt');
          retry.setAttribute('aria-label', retry.textContent + ': ' + title);
        }
      }, { once: true });
    }
    iframe.addEventListener('error', fail, { once: true });
    target.append(iframe);
  }

  for (const retry of root.querySelectorAll('[data-widget-retry]')) {
    retry.addEventListener('click', () => {
      const slot = retry.closest('[data-lm-widget]');
      // Clear the failed source identity so the same instrument can load again.
      // Keep the latest selected symbol, indicators and comparison settings.
      unmount(slot);
      mountWidget(slot);
      slot.querySelector('iframe')?.focus();
    });
  }

  function updateWidget(slot, kind, options, title = slot.dataset.title) {
    pendingSettings.set(slot, { kind, options, title });
    if (frameState.has(slot)) mountWidget(slot);
  }

  function namedTicker(value) { return tickers.get(value) || value; }

  function fillTickerOptions(selected = '') {
    const group = marketGroups.find(item => item.id === category.value);
    const options = group.symbols.map(({symbol: value, name}) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = name;
      return option;
    });
    if (selected && !group.symbols.some(item => item.symbol === selected)) {
      const custom = document.createElement('option');
      custom.value = selected;
      custom.textContent = namedTicker(selected);
      options.unshift(custom);
    }
    instrument.replaceChildren(...options);
    if (selected) instrument.value = selected;
  }

  function configureChart(cell, ticker, index) {
    const slot = cell.querySelector('[data-lm-widget]');
    const name = namedTicker(ticker);
    cell.dataset.symbol = ticker;
    cell.querySelector('[data-chart-label]').textContent = name;
    cell.querySelector('[data-chart-ticker]').textContent = ticker;
    slot.querySelector('.lm-widget-source a').href = chartLink(ticker);
    const primary = index === 0;
    const settings = {
      autosize: true, symbol: ticker, interval: 'D', timezone: 'Europe/Oslo', theme: 'dark', style: '1',
      backgroundColor: '#101118', gridColor: '#252632', allow_symbol_change: false, save_image: false,
      hide_side_toolbar: true, withdateranges: columns === 1,
      hide_top_toolbar: columns > 1, hide_legend: columns > 1, support_host: 'https://www.tradingview.com',
    };
    if (primary) {
      settings.studies = [...indicators].map(id => studies[id]);
      if (comparison) settings.compareSymbols = [{ symbol: comparison, position: 'SameScale' }];
    }
    updateWidget(slot, 'advanced-chart', settings, `${t('Chart','Kursgraf')} · ${name}`);
  }

  function syncCharts() {
    chartGrid.dataset.layout = String(columns);
    const extras = originalSymbols.filter(value => value !== symbol);
    if (extras.length < 3) extras.push(defaultSymbol);
    cells.forEach((cell, index) => {
      cell.hidden = index >= columns;
      if (cell.hidden) {
        const slot = cell.querySelector('[data-lm-widget]');
        if (frameState.has(slot)) unmount(slot);
        return;
      }
      configureChart(cell, index ? extras[index - 1] : symbol, index);
    });
  }

  function syncLinkedWidgets() {
    const name = namedTicker(symbol);
    for (const slot of follows) {
      const kind = slot.dataset.lmWidget;
      if (kind === 'advanced-chart') continue;
      const settings = JSON.parse(slot.dataset.options);
      if (kind === 'timeline') {
        settings.feedMode = venueSymbols.test(symbol) ? 'symbol' : 'all_symbols';
        if (settings.feedMode === 'symbol') settings.symbol = symbol;
      } else {
        settings.symbol = symbol;
        slot.querySelector('.lm-widget-source a').href = chartLink(symbol);
      }
      updateWidget(slot, kind, settings, `${slot.dataset.title} · ${name}`);
    }
    const company = symbol.split(':').at(-1);
    researchNote.hidden = !issuers.has(company) || !(venueSymbols.test(symbol) || symbol === company);
    if (!researchNote.hidden) {
      researchUrl.searchParams.set('symbol', company);
      researchUrl.hash = 'company-detail';
      research.href = researchUrl.href;
    }
  }

  function syncLanguageLinks() {
    const current = new URL(location.href);
    const selected = normalize(current.searchParams.get('symbol'));
    for (const link of document.querySelectorAll('.lm-language a[hreflang]')) {
      const target = new URL(link.href);
      if (allowedSymbol.test(selected)) target.searchParams.set('symbol', selected);
      else target.searchParams.delete('symbol');
      target.hash = current.hash;
      link.href = target.href;
    }
  }

  function chooseSymbol(value, updateHistory = true) {
    symbol = value;
    const group = marketGroups.find(item => item.symbols.some(entry => entry.symbol === value));
    if (group) category.value = group.id;
    fillTickerOptions(value);
    search.value = '';
    for (const pick of root.querySelectorAll('[data-symbol-pick]')) {
      if (pick.dataset.symbolPick === symbol) pick.setAttribute('aria-current', 'true');
      else pick.removeAttribute('aria-current');
    }
    syncCharts();
    syncLinkedWidgets();
    if (updateHistory) {
      const url = new URL(location.href);
      url.searchParams.set('symbol', value);
      history.replaceState(null, '', url);
      status.textContent = `${t('Chart updated:', 'Graf oppdatert:')} ${namedTicker(value)}`;
    }
    syncLanguageLinks();
  }

  window.addEventListener('hashchange', syncLanguageLinks);

  function checkedTicker(input) {
    const value = normalize(input.value);
    if (allowedSymbol.test(value)) return value;
    status.textContent = t('Use a ticker such as AAPL or NASDAQ:AAPL.', 'Bruk en ticker som AAPL eller NASDAQ:AAPL.');
    input.focus();
    return '';
  }
  chooseSymbol(symbol, false);
  root.querySelector('[data-lm-search]').addEventListener('submit', event => {
    event.preventDefault();
    const value = checkedTicker(search);
    if (value) chooseSymbol(value);
  });
  category.addEventListener('change', () => {
    fillTickerOptions();
    chooseSymbol(instrument.value);
  });
  instrument.addEventListener('change', () => chooseSymbol(instrument.value));
  for (const pick of root.querySelectorAll('[data-symbol-pick]')) {
    pick.addEventListener('click', event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      chooseSymbol(pick.dataset.symbolPick);
      const section = root.querySelector('#chart');
      section.scrollIntoView();
      instrument.focus({ preventScroll: true });
    });
  }
  layout.addEventListener('change', () => {
    columns = Number(layout.value);
    syncCharts();
    for (const cell of cells) {
      if (!cell.hidden) mountWidget(cell.querySelector('[data-lm-widget]'));
    }
  });
  for (const button of root.querySelectorAll('[data-promote-chart]')) {
    button.addEventListener('click', () => {
      const ticker = button.closest('[data-chart-cell]').dataset.symbol;
      columns = 1;
      layout.value = '1';
      chooseSymbol(ticker);
      root.querySelector('#chart').scrollIntoView();
      instrument.focus({ preventScroll: true });
    });
  }
  root.querySelector('[data-compare-form]').addEventListener('submit', event => {
    event.preventDefault();
    const value = checkedTicker(compare);
    if (!value) return;
    comparison = value;
    compareClear.hidden = false;
    syncCharts();
    status.textContent = `${t('Comparing with:', 'Sammenligner med:')} ${namedTicker(value)}`;
  });
  compareClear.addEventListener('click', () => {
    comparison = '';
    compare.value = '';
    compareClear.hidden = true;
    syncCharts();
    compare.focus();
    status.textContent = t('Comparison cleared.', 'Sammenligning fjernet.');
  });
  for (const checkbox of root.querySelectorAll('[data-indicator]')) {
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) indicators.add(checkbox.value);
      else indicators.delete(checkbox.value);
      syncCharts();
    });
  }
  for (const select of root.querySelectorAll('[data-widget-option]')) {
    const slot = select.closest('[data-widget-switch]').querySelector('[data-lm-widget]');
    select.addEventListener('change', () => {
      const kind = select.selectedOptions[0]?.dataset.widgetKind || slot.dataset.lmWidget;
      const options = JSON.parse(slot.dataset.options);
      if (select.name !== 'view') options[select.name] = select.value;
      if (kind.includes('heatmap') && kind !== 'forex-heat-map') {
        Object.assign(options, { blockColor: kind === 'crypto-coins-heatmap' ? '24h_close_change|5' : 'change',
          blockSize: kind === 'crypto-coins-heatmap' ? 'market_cap_calc' : 'market_cap_basic', hasTopBar: false,
          hasSymbolTooltip: true, isDataSetEnabled: false, isZoomEnabled: false });
      }
      updateWidget(slot, kind, options);
    });
  }
  for (const control of root.querySelectorAll('[data-lm-pending]')) {
    control.removeAttribute('data-lm-pending');
    control.removeAttribute('inert');
  }

  function scheduleMount() {
    if (mountTimer || document.hidden || (!pendingMounts.size && !pendingParks.size)) return;
    // Leave a frame budget between iframe starts and wait for scrolling to stop.
    mountTimer = setTimeout(() => {
      mountTimer = undefined;
      if (document.hidden) return;
      if (Date.now() < quietUntil) {
        scheduleMount();
        return;
      }
      if (pendingParks.size) {
        const slot = pendingParks.values().next().value;
        pendingParks.delete(slot);
        rememberFocusedWidget();
        if (!interactedWidgets.has(slot) && frameState.has(slot)) unmount(slot, true);
      } else {
        const slots = [...pendingMounts];
        const slot = slots.find(widget => widget.dataset.lmWidget === 'advanced-chart') ?? slots[0];
        if (slot) {
          pendingMounts.delete(slot);
          if (!slot.closest('[hidden]')) mountWidget(slot);
        }
      }
      scheduleMount();
    }, Math.max(110, quietUntil - Date.now()));
  }

  function rememberFocusedWidget() {
    const frame = document.activeElement;
    if (frame?.tagName !== 'IFRAME') return;
    const slot = frame.closest('[data-lm-widget]');
    if (slot && root.contains(slot)) interactedWidgets.add(slot);
  }

  // A visitor can interact with the embeds themselves. Preserve those
  // sessions and the main charts while parking untouched summaries.
  root.addEventListener('focusin', rememberFocusedWidget);
  window.addEventListener('blur', () => setTimeout(rememberFocusedWidget, 0));
  document.addEventListener('scroll', () => { quietUntil = Date.now() + 200; }, { capture: true, passive: true });
  document.addEventListener('visibilitychange', scheduleMount);
  const canPark = widget => reusableWidgets.has(widget.dataset.lmWidget);
  const lazily = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (target.closest('[hidden]')) continue;
      clearTimeout(parkTimers.get(target));
      parkTimers.delete(target);
      if (isIntersecting) {
        pendingParks.delete(target);
        if (!frameState.has(target)) pendingMounts.add(target);
        scheduleMount();
      } else {
        pendingMounts.delete(target);
        if (canPark(target) && frameState.has(target) && !interactedWidgets.has(target)) {
          const timer = setTimeout(() => {
            parkTimers.delete(target);
            pendingParks.add(target);
            scheduleMount();
          },1500);
          parkTimers.set(target,timer);
        }
      }
    }
  }, { rootMargin: '180px' }) : null;
  for (const widget of root.querySelectorAll('[data-lm-widget]')) {
    if (widget.closest('[hidden]')) continue;
    if (widget.hasAttribute('data-eager') || !lazily) mountWidget(widget);
    if (lazily && (!widget.hasAttribute('data-eager') || canPark(widget))) lazily.observe(widget);
  }
  const referenceRates = root.querySelector('[data-ecb-rates]');
  if (referenceRates && lazily) {
    const ratesObserver = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      ratesObserver.disconnect();
      void loadReferenceRates(referenceRates, t, norwegian);
    }, { rootMargin: '320px' });
    ratesObserver.observe(referenceRates);
  } else if (referenceRates) {
    void loadReferenceRates(referenceRates, t, norwegian);
  }
}

async function loadReferenceRates(mount, t, norwegian) {
  const status = mount.querySelector('[role="status"]');
  try {
    const response = await fetch('/.netlify/functions/invest-research', {
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) throw new Error('rates unavailable');
    const data = await response.json();
    const panel = data.overview?.fx;
    if (!Array.isArray(panel?.items)) throw new Error('invalid rates');
    const rows = panel.items.filter(item =>
      item.base === 'EUR' && /^[A-Z]{3}$/.test(item.quote)
      && Number.isFinite(item.rate) && item.rate > 0
      && /^\d{4}-\d{2}-\d{2}$/.test(item.observationDate));
    if (!rows.length) throw new Error('missing rates');
    const list = document.createElement('dl');
    const formatter = new Intl.NumberFormat(norwegian ? 'nb-NO' : 'en-GB', { maximumFractionDigits: 6 });
    for (const { base, quote, rate, observationDate } of rows) {
      const pair = document.createElement('div');
      const label = document.createElement('dt');
      label.textContent = base + '/' + quote;
      const value = document.createElement('dd');
      value.textContent = formatter.format(rate);
      const date = document.createElement('time');
      date.dateTime = date.textContent = observationDate;
      value.append(date);
      pair.append(label, value);
      list.append(pair);
    }
    status.textContent = data.mode === 'fixture'
      ? t('Local preview · sample observations', 'Lokal forhåndsvisning · eksempelobservasjoner')
      : t('Daily observations', 'Daglige observasjoner');
    mount.append(list);
  } catch {
    status.textContent = t('Reference rates are unavailable. Visit the ECB source below.', 'Referansekursene er utilgjengelige. Se kilden fra ECB nedenfor.');
  }
}
