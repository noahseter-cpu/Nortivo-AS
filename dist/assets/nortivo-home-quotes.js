(() => {
  const tape = document.querySelector('[data-home-quotes]');
  if (!tape) return;
  const destination = tape.closest('.home-tape').querySelector('.home-tape__go');
  const status = tape.querySelector('[role="status"]');
  const view = tape.querySelector('.home-tape__view');
  const [list, copy] = tape.querySelectorAll('.home-tape__list');
  const toggle = tape.querySelector('.home-tape__toggle');
  const marketDay = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/New_York', day: 'numeric', month: 'short'
  });
  const priceFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const percentFormat = new Intl.NumberFormat('en-US', {
    style: 'percent',
    signDisplay: 'exceptZero',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const timeFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const refreshInterval = 120_000;
  let paused = false;
  let pending = false;
  let nextRefresh = 0;
  let timer;

  function setStatus(label) {
    if (status.textContent !== label) status.textContent = label;
  }

  function updateMotion() {
    view.classList.toggle('is-moving', list.offsetWidth > view.clientWidth);
  }

  function quoteItem(quote) {
    const row = document.createElement('li');
    const link = document.createElement('a');
    const url = new URL(destination.href);
    url.searchParams.set('symbol', (quote.t === 'SPY' ? 'AMEX:' : 'NASDAQ:') + quote.t);
    url.hash = 'lm-chart';
    link.href = url.href;
    const symbol = document.createElement('span');
    symbol.className = 'home-tape__symbol';
    symbol.textContent = quote.t;
    link.append(symbol, priceFormat.format(quote.price));

    if (Number.isFinite(quote.changePct)) {
      const change = document.createElement('span');
      if (quote.changePct > 0) change.className = 'home-tape__change--up';
      if (quote.changePct < 0) change.className = 'home-tape__change--down';
      change.textContent = percentFormat.format(quote.changePct / 100);
      link.append(change);
    }

    const time = document.createElement('time');
    const date = new Date(quote.time * 1000);
    const observed = timeFormat.format(date);
    const description = (quote.source ? quote.source + ' · ' : '') + 'As of ' + observed;
    time.className = 'home-tape__time';
    time.dateTime = date.toISOString();
    time.textContent = description;
    row.title = description;
    link.append(time);
    row.append(link);
    return row;
  }

  function showQuotes(data) {
    const now = Date.now();
    const quotes = Array.isArray(data?.quotes) ? data.quotes.filter(quote =>
      /^[A-Z][A-Z0-9.-]{0,9}$/.test(quote?.t ?? '') &&
      quote.currency === 'USD' && Number.isFinite(quote.price) && quote.price > 0 &&
      Number.isFinite(quote.time) && quote.time > 0 && quote.time <= (now + 60_000) / 1000
    ) : [];
    if (!quotes.length) throw new Error('No market quotes.');
    const rows = quotes.map(quoteItem);
    const focused = list.contains(document.activeElement) ? document.activeElement.href : null;
    list.replaceChildren(...rows);
    if (focused) [...list.querySelectorAll('a')].find(item => item.href === focused)?.focus({preventScroll:true});
    copy.replaceChildren(...rows.map(row => {
      const clone = row.cloneNode(true);
      clone.firstElementChild.tabIndex = -1;
      return clone;
    }));
    view.hidden = false;
    const lastAvailable = data.stale || quotes.some(quote => now - quote.time * 1000 > 5 * 60_000);
    const observations = quotes.map(quote => quote.time * 1000);
    const dates = new Set(observations.map(time => marketDay.format(time)));
    let label = '';
    if (data.fixture) label = 'Sample quotes';
    else if (lastAvailable) label = dates.size === 1 ? marketDay.format(observations[0]) : 'Last available';
    status.title = data.fixture ? '' : 'Oldest quote · ' + timeFormat.format(Math.min(...observations));
    setStatus(label);
    toggle.hidden = false;
    updateMotion();
  }

  function schedule() {
    clearTimeout(timer);
    if (!paused && !document.hidden && !pending && tape.getClientRects().length) {
      timer = setTimeout(refresh, Math.max(0, nextRefresh - Date.now()));
    }
  }

  async function refresh() {
    pending = true;
    try {
      const response = await fetch('/api/market-edition-data/tape', {
        credentials: 'omit',
        signal: AbortSignal.timeout(7000),
      });
      if (!response.ok) throw new Error('Market quotes unavailable.');
      const data = await response.json();
      if (!paused) showQuotes(data);
    } catch {
      if (!paused) setStatus(view.hidden ? 'Quotes temporarily unavailable' : 'Last available');
    } finally {
      pending = false;
      nextRefresh = Date.now() + refreshInterval;
      schedule();
    }
  }

  toggle.addEventListener('click', () => {
    paused = !paused;
    const action = paused ? 'Resume market quotes' : 'Pause market quotes';
    toggle.setAttribute('aria-label', action);
    toggle.title = action;
    view.classList.toggle('is-paused', paused);
    if (!paused) nextRefresh = 0;
    schedule();
  });
  if ('ResizeObserver' in window) new ResizeObserver(updateMotion).observe(view);
  document.addEventListener('visibilitychange', schedule);
  schedule();
})();
