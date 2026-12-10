(() => {
  const tape = document.querySelector('[data-home-quotes]');
  if (!tape) return;
  const status = tape.querySelector('[role="status"]');
  const view = tape.querySelector('.home-tape__view');
  const [list, copy] = tape.querySelectorAll('.home-tape__list');
  const ticker = tape.closest('.home-tape');
  const priceFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const percentFormat = new Intl.NumberFormat('en-US', {
    style: 'percent',
    signDisplay: 'exceptZero',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const timeFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const refreshInterval = 120_000;
  let inView = !('IntersectionObserver' in window);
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
    const symbol = document.createElement('span');
    symbol.className = 'home-tape__symbol';
    symbol.textContent = quote.t;
    row.append(symbol, priceFormat.format(quote.price));

    if (Number.isFinite(quote.changePct)) {
      const change = document.createElement('span');
      if (quote.changePct > 0) change.className = 'home-tape__change--up';
      if (quote.changePct < 0) change.className = 'home-tape__change--down';
      change.textContent = percentFormat.format(quote.changePct / 100);
      row.append(change);
    }

    const time = document.createElement('time');
    const date = new Date(quote.time * 1000);
    const observed = timeFormat.format(date);
    const description = (quote.source ? quote.source + ' · ' : '') + 'As of ' + observed;
    time.className = 'home-tape__time';
    time.dateTime = date.toISOString();
    time.textContent = description;
    row.title = description;
    row.append(time);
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
    list.replaceChildren(...rows);
    copy.replaceChildren(...rows.map(row => row.cloneNode(true)));
    view.hidden = false;
    const lastAvailable = data.stale || quotes.some(quote => now - quote.time * 1000 > 5 * 60_000);
    setStatus(data.fixture ? 'Sample quotes' : lastAvailable ? 'Last available' : '');
    updateMotion();
  }

  function schedule() {
    clearTimeout(timer);
    if (inView && !document.hidden && !pending && tape.getClientRects().length) {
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
      showQuotes(await response.json());
    } catch {
      setStatus(view.hidden ? 'Quotes temporarily unavailable' : 'Last available');
    } finally {
      pending = false;
      nextRefresh = Date.now() + refreshInterval;
      schedule();
    }
  }

  if ('ResizeObserver' in window) new ResizeObserver(updateMotion).observe(view);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      document.documentElement.classList.toggle('home-tape-in-view', inView);
      schedule();
    }).observe(ticker);
  } else {
    document.documentElement.classList.add('home-tape-in-view');
  }
  document.addEventListener('visibilitychange', schedule);
  schedule();
})();
