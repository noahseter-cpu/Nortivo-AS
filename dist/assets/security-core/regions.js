// Public regional counts only. Keep the last dated reading if the source goes away.
(() => {
  const tape = document.querySelector('.ks-tape');
  if (!tape) return;
  const nb = document.documentElement.lang === 'nb';
  const tr = (en, no) => nb ? no : en;
  const locale = tr('en-GB', 'nb-NO');
  const panel = tape.querySelector('dialog');
  const open = tape.querySelector('.ks-tape-open');
  const toggle = tape.querySelector('.ks-tape-pause');
  const track = tape.querySelector('.ks-tape-track');
  const run = track.firstElementChild;
  const state = tape.querySelector('[data-source-state]');
  const note = panel.querySelector('[data-source-note]');
  const time = panel.querySelector('time');
  const count = panel.querySelector('[data-country-count]');
  const format = new Intl.NumberFormat(locale);
  const stamp = new Intl.DateTimeFormat(locale, {
    timeZone:'UTC', day:'numeric', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit'
  });
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const codes = [...run.children].map(el => el.dataset.region);
  const menu = document.querySelector('#ks-menu');
  const viewport = track.parentElement;
  const heading = panel.querySelector('[data-comparison]');
  const comparison = panel.querySelector('[data-change-note]');
  const status = tape.querySelector('.ks-tape-state');
  const percentage = new Intl.NumberFormat(locale, {style:'percent',maximumFractionDigits:1});
  const signed = new Intl.NumberFormat(locale, {signDisplay:'exceptZero'});
  const rows = [...panel.querySelectorAll('[data-region]')];
  const speed = 50; // CSS pixels per second, independent of row widths and copy count.
  let paused = false, hovered = false, drag, loop, width = 0;
  const stopped = () => motion.matches || paused || tape.hasAttribute('data-suspended');
  function runLoop() {
    if (!loop) return;
    if (stopped() || hovered || drag || viewport.matches(':has(:focus-visible)')) loop.pause();
    else loop.play();
  }
  function motionState() {
    toggle.hidden = motion.matches;
    tape.toggleAttribute('data-paused', paused);
    tape.toggleAttribute('data-suspended', document.hidden || panel.open || menu?.open || document.body.hasAttribute('data-still'));
    const label = paused ? tr('Play ticker','Start rulling') : tr('Pause ticker','Stopp rulling');
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
    runLoop();
  }
  const offset = () => (loop?.currentTime || 0) * speed / 1000;
  function seek(px) {
    if (loop) loop.currentTime = ((px % width + width) % width) * 1000 / speed;
  }
  function fill() {
    const next = run.getBoundingClientRect().width;
    if (!next || !track.animate) return;
    const copies = 1 + Math.ceil(viewport.clientWidth / next);
    while (track.childElementCount > copies) track.lastElementChild.remove();
    while (track.childElementCount < copies) {
      const copy = run.cloneNode(true);
      copy.setAttribute('aria-hidden','true');
      for (const item of copy.children) item.tabIndex = -1;
      track.append(copy);
    }
    if (width === next) return;
    // Retain the offset across resizes, font loading and refreshes.
    const position = offset();
    loop?.cancel();
    width = next;
    loop = track.animate([{ transform:'translateX(0)' },{ transform:'translateX(-'+width+'px)' }],
      {duration:width * 1000 / speed,iterations:Infinity});
    seek(position);
    runLoop();
  }
  function showDetails() {
    panel.showModal();
    motionState();
  }
  toggle.addEventListener('click', () => { paused = !paused; motionState(); });
  open.addEventListener('click', showDetails);
  status.addEventListener('click', showDetails);
  viewport.addEventListener('pointerenter', e => { hovered = e.pointerType === 'mouse'; runLoop(); });
  viewport.addEventListener('pointerleave', () => { hovered = false; runLoop(); });
  viewport.addEventListener('focusin', e => {
    if (!e.target.matches(':focus-visible')) return;
    runLoop();
    // Only the first run receives keyboard focus. Keep that actual button visible.
    seek(Math.max(0,e.target.offsetLeft - (viewport.clientWidth-e.target.offsetWidth)/2));
  });
  viewport.addEventListener('focusout', () => queueMicrotask(runLoop));
  viewport.addEventListener('wheel', e => {
    if (!loop || e.ctrlKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault();
    seek(offset() + e.deltaX);
  }, { passive:false });
  // Capture a horizontal swipe only after the pointer has moved beyond tap slop.
  let dragged = false;
  viewport.addEventListener('pointerdown', e => {
    if (!loop || !e.isPrimary || e.button !== 0) return;
    drag = {id:e.pointerId,x:e.clientX,start:offset()};
    dragged = false;
    runLoop();
  });
  viewport.addEventListener('pointermove', e => {
    if (drag?.id !== e.pointerId) return;
    const dx = drag.x - e.clientX;
    if (!dragged && Math.abs(dx) < 6) return;
    if (!dragged) viewport.setPointerCapture(e.pointerId);
    dragged = true;
    seek(drag.start+dx);
  });
  function release(e) {
    if (e.pointerId !== drag?.id) return;
    drag = null;
    runLoop();
  }
  window.addEventListener('pointerup',release);
  window.addEventListener('pointercancel',release);
  viewport.addEventListener('click', e => {
    const target = e.target.closest('button[data-region]');
    if (!target || (dragged && e.detail)) return;
    const select = new CustomEvent('korvnt:region', {detail:target.dataset.region,cancelable:true});
    if (tape.dispatchEvent(select)) showDetails();
  });
  panel.addEventListener('close', motionState);
  panel.addEventListener('click', event => {
    if (event.target !== panel) return;
    const r = panel.getBoundingClientRect();
    if (event.clientX < r.left || event.clientY < r.top || event.clientX > r.right || event.clientY > r.bottom) panel.close();
  });
  motion.addEventListener('change', motionState);
  const observer = new MutationObserver(motionState);
  observer.observe(panel, {attributes:true, attributeFilter:['open']});
  if (menu) observer.observe(menu, {attributes:true, attributeFilter:['open']});
  observer.observe(document.body,{attributes:true,attributeFilter:['data-still']});
  // The feed supplies rolling 24-hour totals. A change compares two dated
  // windows, never an estimate of individual events between updates.
  let previous;
  function display(current) {
    const {asOf, regions, countries} = current;
    const total = codes.reduce((sum, id) => sum + (regions[id] || 0), 0);
    const last = Date.parse(time.dateTime);
    const elapsed = Date.parse(asOf) - last;
    if (elapsed > 0) {
      previous = elapsed <= 86400000 && countries === Number(count.textContent) ? {
        at: stamp.format(last) + ' UTC',
        values: Object.fromEntries(rows.filter(el => !el.hidden).map(el => [el.dataset.region, Number(el.dataset.count)]))
      } : undefined;
    }
    heading.textContent = previous ? tr('Change','Endring') : tr('Share','Andel');
    comparison.hidden = !previous;
    comparison.textContent = previous ? tr('Change in 24h totals since ','Endring i døgnsummen siden ') + previous.at : '';
    const items = new Map();
    for (const id of codes) {
      const n = regions[id], before = previous?.values[id];
      const diff = n != null && before != null ? n - before : null;
      const share = total ? n / total : 0;
      const fraction = !total ? '—' : (share && share < .001 ? '<' + percentage.format(.001) : percentage.format(share));
      const change = previous ? (diff === null ? '—' : signed.format(diff)) : fraction;
      const description = previous ? change + tr(' since ',' siden ') + previous.at : fraction + tr(' of recorded hits',' av registrerte treff');
      items.set(id,{n, share, change, description, direction:diff > 0 ? 'up' : diff < 0 ? 'down' : ''});
    }
    for (const el of tape.querySelectorAll('[data-region]')) {
      const {n,share,change,description,direction} = items.get(el.dataset.region);
      const changed = !el.hidden && n !== null && Number(el.dataset.count) !== n;
      el.hidden = n === null;
      el.dataset.count = n ?? '';
      const number = el.querySelector('b');
      number.textContent = n === null ? '—' : format.format(n);
      const movement = el.querySelector('.ks-change');
      movement.textContent = change;
      movement.dataset.direction = direction;
      if (el.tagName === 'BUTTON') {
        const label = el.firstElementChild.textContent + ' · ' + number.textContent + tr(' hits',' treff') + ' · ' + description;
        el.title = label;
        el.setAttribute('aria-label',label + tr('. Show on chart','. Vis i grafen'));
        if (changed && !stopped() && number.animate) {
          number.animate([{transform:'translateY(4px)',opacity:.45},{transform:'none',opacity:1}],
            {duration:420,easing:'cubic-bezier(.2,.8,.2,1)'});
        }
      } else el.querySelector('.ks-weight').style.transform = 'scaleX('+share+')';
    }
    count.textContent = countries;
    if (time.dateTime !== asOf) {
      time.dateTime = asOf;
      time.textContent = stamp.format(new Date(asOf)) + ' UTC';
    }
    status.title = time.textContent + (previous ? ' · ' + comparison.textContent : '');
  }
  display({asOf:time.dateTime,countries:Number(count.textContent),regions:Object.fromEntries(
    rows.map(el => [el.dataset.region, el.hidden ? null : Number(el.dataset.count)]))});
  motionState();
  fill();
  if ('ResizeObserver' in window) {
    const resize = new ResizeObserver(fill);
    resize.observe(track.parentElement);
    resize.observe(run);
  }

  const source = tape.dataset.source;
  const clock = new Intl.DateTimeFormat(locale,{timeZone:'UTC',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const interval = 300000;
  let lastTry = 0;
  let busy = false;
  async function refresh() {
    const now = Date.now();
    if (!source || busy || document.hidden || now - lastTry < interval - 1000) return;
    busy = true;
    lastTry = now;
    try {
      const response = await fetch(source, {credentials:'omit',signal:AbortSignal.timeout(8000)});
      if (!response.ok) throw Error('Source unavailable');
      const {asOf, countries, regions} = await response.json();
      const seen = Date.parse(asOf);
      if (!Number.isFinite(seen) || seen > now + 60000 || seen < Date.parse(time.dateTime) ||
        !Number.isInteger(countries) || countries < 1 || countries > 100 ||
        !codes.every(code => regions[code] === null || (Number.isSafeInteger(regions[code]) && regions[code] >= 0)) ||
        !codes.some(code => regions[code] !== null)) throw Error('Invalid observation');
      display({asOf,countries,regions});
      if (now - seen > 3600000) {
        state.textContent = tr('Delayed', 'Forsinket');
        note.textContent = tr('Observations are over an hour old.', 'Observasjonene er over en time gamle.');
      } else {
        state.textContent = clock.format(seen) + ' UTC';
        note.textContent = tr('Checks for updates every five minutes.', 'Ser etter nye tall hvert femte minutt.');
      }
    } catch {
      state.textContent = tr('Snapshot','Øyeblikksbilde');
      note.textContent = tr('Update unavailable. Showing the last saved counts.', 'Kunne ikke oppdatere. Viser sist lagrede tall.');
    } finally { busy = false; }
  }
  document.addEventListener('visibilitychange', () => { motionState(); refresh(); });
  if (source) {
    refresh();
    window.setInterval(refresh, interval);
  }
})();
