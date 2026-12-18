// The page carries all sessions. Prices never need another provider or storage.
(() => {
  const desk = document.querySelector('.lm-prices');
  if (!desk || window.AndraConsent?.has('tv')) return;
  const { dates, closes } = JSON.parse(desk.querySelector('#lm-price-data').textContent);
  const quotes = [...desk.querySelectorAll('[data-ticker]')];
  const list = desk.querySelector('.lm-list');
  const periods = [...desk.querySelectorAll('.lm-ranges button')];
  const range = desk.querySelector('input');
  const cursor = desk.querySelector('.lm-cursor');
  const time = desk.querySelector('.lm-price-head time');
  const compare = desk.querySelector('.lm-compare select');
  const clear = desk.querySelector('.lm-compare button');
  const params = new URL(location.href).searchParams;
  const dollars = new Intl.NumberFormat('en-US', { currency:'USD', style:'currency' });
  const percentage = new Intl.NumberFormat('en-US', {
    style:'percent', signDisplay:'exceptZero', minimumFractionDigits:2, maximumFractionDigits:2
  });
  const label = new Intl.DateTimeFormat('en-GB', { dateStyle:'medium', timeZone:'UTC' });
  const labels = dates.map(day => label.format(new Date(day)));
  const last = dates.length - 1;
  const requested = document.querySelector('[data-tv-main]').dataset.tvSymbol;
  const match = quotes.find(button => [button.dataset.ticker, button.dataset.market].includes(requested));
  let active = match || quotes.find(button => button.dataset.ticker === 'AAPL');
  let peer = quotes.find(button => button !== active && button.dataset.ticker === params.get('compare'));
  let period = periods.find(button => button.textContent === params.get('period'))?.textContent || '3M';
  let first, low, high, lines;
  let pinned = last;

  if (!match && requested) {
    const message = desk.querySelector('.lm-unavailable');
    message.hidden = false;
    message.textContent = 'No saved prices for ' + requested + '. Showing Apple instead.';
  }
  function y(value) {
    return 100 * (high - value) / (high - low);
  }
  function display(index) {
    const descriptions = lines.map(line => {
      const price = dollars.format(line.prices[index]);
      const delta = line.prices[index] / line.prices[first] - 1;
      const performance = percentage.format(delta);
      line.price.textContent = price;
      line.change.textContent = performance + (peer ? '' : ' since ' + labels[first]);
      line.change.dataset.sign = Math.sign(delta);
      line.point.style.top = y(line.values[index]) + '%';
      return line.ticker + ' ' + price + ', ' + performance;
    });
    time.dateTime = dates[index];
    time.textContent = labels[index];
    range.value = String(index);
    range.setAttribute('aria-valuetext', labels[index] + ', ' + descriptions.join('. ') + ' since ' + labels[first]);
    cursor.style.left = 100 * (index - first) / (last - first) + '%';
  }
  function series(button, i) {
    const { ticker, name } = button.dataset;
    const column = desk.querySelector(i ? '.lm-secondary' : '.lm-primary');
    const title = peer && ticker === 'SPY' ? 'S&P 500 ETF' : name;
    column.querySelector('h2,h3').textContent = title + ' · ' + ticker;
    const prices = closes[ticker];
    // A common starting close and shared session indices keep returns comparable.
    const values = peer ? prices.map(price => price / prices[first] - 1) : prices;
    return {
      ticker, prices, values, point:cursor.children[i],
      price:column.querySelector('strong'), change:column.querySelector('span'),
      curve:desk.querySelector(i ? '.lm-peer' : '.lm-curve')
    };
  }
  function draw() {
    const { ticker } = active.dataset;
    compare.value = peer?.dataset.ticker || '';
    for (const option of compare.options) option.disabled = option.value === ticker;
    compare.options[0].textContent = peer ? 'Remove' : 'Compare';
    clear.hidden = !peer;
    desk.classList.toggle('lm-comparing', Boolean(peer));
    desk.querySelector('.lm-secondary').hidden = cursor.lastElementChild.hidden = !peer;
    range.setAttribute('aria-label', peer ? ticker + ' and ' + compare.value + ' price changes' : ticker + ' daily closing price');
    quotes.forEach(button => {
      button.setAttribute('aria-pressed', String(active === button));
      button.classList.toggle('lm-benchmark', button === peer);
    });
    periods.forEach(button => button.setAttribute('aria-pressed', String(button.textContent === period)));
    const start = new Date(dates[last]);
    if (period === '1W') start.setUTCDate(start.getUTCDate() - 7);
    else start.setUTCMonth(start.getUTCMonth() - ({'1M':1,'3M':3,'1Y':12})[period]);
    const since = start.toISOString().slice(0,10);
    first = Math.min(last - 1, dates.findIndex(date => date >= since));
    desk.querySelector('[data-since]').textContent = peer ? ' · Change since ' + labels[first] : '';
    lines = (peer ? [active, peer] : [active]).map(series);
    const visible = lines.flatMap(line => line.values.slice(first));
    const min = Math.min(...visible), max = Math.max(...visible);
    const margin = Math.max((max - min) * .08, peer ? .0001 : .01);
    low = min - margin;
    high = max + margin;
    // Fit round percentage intervals on either side of zero. The common
    // starting value always falls on a labelled grid line.
    let divisions = 4;
    if (peer) {
      const target = (high - low) / 5;
      const base = 10 ** Math.floor(Math.log10(target));
      const step = base * [1, 2, 2.5, 5, 10].find(n => n * base >= target);
      const bottom = Math.floor(low / step), top = Math.ceil(high / step);
      low = step * bottom;
      high = step * top;
      divisions = top - bottom;
    }
    desk.querySelector('.lm-zero').setAttribute('d', peer ? 'M0 ' + (3 * y(0)) + 'H1000' : '');
    desk.querySelector('.lm-peer').removeAttribute('d');
    lines.forEach((line, i) => {
      const path = line.values.slice(first).map((value, index) =>
        (index ? 'L' : 'M') + (1000 * index / (last - first)).toFixed(2) + ' ' + (3 * y(value)).toFixed(2)
      ).join('');
      line.curve.setAttribute('d', path);
      if (!i) desk.querySelector('.lm-area').setAttribute('d', peer ? '' : path + 'L1000 300H0Z');
    });
    desk.querySelector('.lm-trace').style.setProperty('--lm-step', 100 / divisions + '%');
    const ticks = Array.from({length:(peer ? divisions : 2) + 1}, (_, i) => {
      const tick = document.createElement('span');
      const value = high - i * (high - low) / (peer ? divisions : 2);
      tick.textContent = peer ? Number((100 * value).toFixed(2)) + '%' : value.toFixed(2);
      return tick;
    });
    desk.querySelector('.lm-scale').replaceChildren(...ticks);
    desk.querySelectorAll('.lm-dates span').forEach((span,i) => {
      span.textContent = labels[Math.round(first + i * (last - first) / 2)];
    });
    range.min = String(first);
    range.max = String(last);
    display(pinned = pinned >= first ? pinned : last);
    if (window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      desk.querySelector('.lm-trace svg').animate([{opacity:.45}, {opacity:1}], { duration:240, easing:'ease-out' });
    }
  }
  function update() {
    const url = new URL(location.href);
    url.searchParams.set('symbol', active.dataset.market);
    if (peer) url.searchParams.set('compare', peer.dataset.ticker);
    else url.searchParams.delete('compare');
    if (period === '3M') url.searchParams.delete('period');
    else url.searchParams.set('period', period);
    history.replaceState(history.state, '', url);
    draw();
  }
  compare.addEventListener('change', () => {
    peer = quotes.find(button => button !== active && button.dataset.ticker === compare.value);
    update();
  });
  clear.addEventListener('click', () => {
    peer = undefined;
    update();
    compare.focus({preventScroll:true});
  });
  periods.forEach(button => button.addEventListener('click', () => {
    period = button.textContent;
    update();
  }));
  quotes.forEach(button => button.addEventListener('click', () => {
    if (button === peer) peer = active;
    active = button;
    desk.querySelector('.lm-unavailable').hidden = true;
    desk.ownerDocument.querySelectorAll('[data-tv-picks] [data-symbol]').forEach(pick => {
      pick.setAttribute('aria-pressed', String(pick.dataset.symbol === active.dataset.market));
    });
    // The archive controller keeps the optional TradingView panels in sync.
    document.dispatchEvent(new CustomEvent('korvnt:price', { detail:active.dataset.market }));
    update();
    showActive();
  }));
  function showActive() {
    list.scrollLeft = active.offsetLeft - (list.clientWidth - active.clientWidth) / 2;
  }
  for (const step of desk.querySelectorAll('.lm-step')) {
    step.hidden = false;
    step.addEventListener('click', () => {
      const next = quotes.indexOf(active) + Number(step.dataset.step);
      quotes[(next + quotes.length) % quotes.length].click();
    });
  }
  range.addEventListener('input', () => display(pinned = range.valueAsNumber));
  range.addEventListener('keydown', event => {
    if (event.key === 'Escape') display(pinned = last);
  });
  range.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || event.buttons) return;
    const box = range.getBoundingClientRect();
    const point = (event.clientX - box.left - 4) / (box.width - 8);
    display(Math.round(first + Math.max(0, Math.min(1, point)) * (last - first)));
  });
  range.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button === 0) pinned = range.valueAsNumber;
  });
  range.addEventListener('pointerleave', () => display(pinned));
  range.addEventListener('focus', () => display(pinned));
  draw();
  showActive();
  if ('ResizeObserver' in window) new ResizeObserver(showActive).observe(list);
})();
