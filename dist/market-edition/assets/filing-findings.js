// The reader, index and comparison use the very same evidence and SEC anchors.
window.createFilingNavigator = function ({
  go, showDetail, displayFact, exactFact, excerptText, filingDate, secLink,
}) {
  const byId = id => document.getElementById(id);
  const root = byId('reading-guide');
  const list = byId('reading-list');
  const detail = byId('finding-detail');
  const toggle = byId('detail-toggle');
  const previous = byId('finding-previous');
  const next = byId('finding-next');
  const vehicle = byId('guide-vehicle');
  const desktop = matchMedia('(min-width: 1240px) and (min-height: 570px)');
  const serial = value => String(value).padStart(2, '0');
  let items = [], current = -1, source = '', expanded = false;
  function node(tag, text, style) {
    const el = document.createElement(tag);
    if (style) el.className = style;
    if (text) el.textContent = text;
    return el;
  }

  function expand(value) {
    if (expanded === value) return;
    expanded = value;
    toggle.setAttribute('aria-expanded', String(value));
    root.classList.toggle('expanded', value);
    showDetail(value);
  }
  const collapse = () => expand(false);
  toggle.addEventListener('click', () => expand(!expanded));
  desktop.addEventListener('change', collapse);
  document.addEventListener('keydown', event => {
    if (expanded && event.key === 'Escape' && !document.querySelector('dialog[open]')) {
      collapse();
      toggle.focus({ preventScroll: true });
    }
  });
  document.addEventListener('pointerdown', event => {
    if (expanded && !root.contains(event.target)) collapse();
  }, { passive: true });
  root.addEventListener('focusout', event => {
    if (expanded && event.relatedTarget && !root.contains(event.relatedTarget)) collapse();
  });

  function step(delta) {
    const position = current + delta;
    if (position < 0 || position >= items.length) return;
    go(position);
    if (desktop.matches) list.children[position].firstElementChild.focus({ preventScroll: true });
  }
  previous.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  root.addEventListener('keydown', event => {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const dir = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!dir) return;
    event.preventDefault();
    step(dir);
  });

  function load(evidence, filing, scanner) {
    collapse();
    current = -1;
    items = evidence;
    source = filing.sourceUrl;
    list.replaceChildren();
    detail.replaceChildren();
    root.hidden = !items.length;
    if (root.hidden) return;
    vehicle.src = byId(scanner + '-render').src;
    byId('rail-total').textContent = serial(items.length);
    for (const [i, finding] of items.entries()) {
      const item = node('li');
      const button = node('button');
      button.type = 'button';
      button.setAttribute('aria-controls', 'filing-finding-' + (i + 1));
      button.title = finding.label;
      const caption = finding.label.length > 70 && finding.page?.title ? finding.page.title : finding.label;
      button.append(node('span', serial(i + 1)), node('span', caption));
      if (caption !== finding.label) button.setAttribute('aria-label', finding.label);
      button.addEventListener('click', () => go(i));
      item.append(button);
      list.append(item);
    }
  }

  function comparison(finding) {
    const raw = finding.row?.values;
    const labels = finding.page?.periodLabels;
    if (!raw || !labels || !Number.isFinite(raw[0])) return;
    // Compare like durations in filing order. No annualisation, and no
    // percentage growth calculation across a zero or negative baseline.
    const pairs = raw.map((value, i) => ({ value, label: labels[i] }))
      .filter(entry => entry.label && Number.isFinite(entry.value));
    if (!pairs.length) return;
    const low = Math.min(0, ...pairs.map(p => p.value));
    const high = Math.max(0, ...pairs.map(p => p.value));
    const range = high - low || 1;
    const comparison = node('dl', '', 'reading-periods');
    const factor = { 'USD billions': 1e9, 'USD millions': 1e6, 'USD thousands': 1e3 };
    const scale = factor[finding.row.unit || finding.page.unit] || 1;
    for (const {value, label} of pairs) {
      const row = node('div');
      const fact = {value: Number((value * scale).toPrecision(15)), unit: finding.unit};
      const valueLabel = node('dd', displayFact(fact));
      valueLabel.title = exactFact(fact);
      row.append(node('dt', label), valueLabel);
      if (pairs.length > 1) {
        const track = node('div', '', 'reading-bar');
        track.setAttribute('aria-hidden', 'true');
        const amount = node('i');
        amount.style.left = (Math.min(0, value) - low) * 100 / range + '%';
        amount.style.width = Math.abs(value) * 100 / range + '%';
        if (value < 0) amount.className = 'negative';
        track.append(amount);
        row.append(track);
      }
      comparison.append(row);
    }
    detail.append(comparison);
  }

  function select(position) {
    if (current === position || !items[position]) return;
    const previousButton = list.children[current]?.firstElementChild;
    if (previousButton) previousButton.removeAttribute('aria-current');
    current = position;
    const finding = items[current];
    const button = list.children[current].firstElementChild;
    button.setAttribute('aria-current','true');
    if (desktop.matches) {
      byId('reading-detail').scrollTop = 0;
      const offset = button.getBoundingClientRect().top - list.getBoundingClientRect().top;
      if (offset < 0 || offset + button.offsetHeight > list.clientHeight) {
        list.scrollTop += offset - (list.clientHeight - button.offsetHeight) / 2;
      }
    }
    previous.setAttribute('aria-disabled', String(current === 0));
    next.setAttribute('aria-disabled', String(current === items.length - 1));
    byId('guide-label').textContent = finding.label;
    byId('guide-index').textContent = serial(current + 1) + ' / ' + serial(items.length);
    detail.replaceChildren();
    const page = finding.page?.page;
    const place = page ? 'Filing page ' + page : finding.section || (finding.end && filingDate(finding.end));
    if (place) detail.append(node('p', place, 'detail-location'));
    detail.append(node('h2', finding.label.length > 70 && finding.page?.title ? finding.page.title : finding.label));
    if (finding.row) comparison(finding);
    else if (Number.isFinite(finding.value)) detail.append(node('p', displayFact(finding), 'detail-amount'));
    else if (finding.text) detail.append(node('blockquote', excerptText(finding)));
    const href = secLink(source, finding.anchor);
    if (href) {
      const link = node('a', 'View in SEC filing ↗');
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      detail.append(link);
    }
  }

  function playback(state) {
    root.dataset.playback = state;
    byId('guide-state').textContent = { playing:'Scanning', paused:'Paused', complete:'Scan complete' }[state];
  }
  function progress(value) {
    byId('guide-counter').textContent = value + '%';
    byId('guide-fill').style.transform = 'scaleX(' + value / 100 + ')';
  }
  return { load, select, playback, progress, collapse };
};
