(() => {
  const find = id => document.getElementById(id);
  const searchForm = find('issuer-search');
  const query = find('issuer-query');
  const issuerResults = find('issuer-results');
  const filingControl = find('filing-control');
  const issuerName = find('issuer-name');
  const form = find('filing-form');
  const filingChoice = find('filing-choice');
  const scan = find('scan-filing');
  const replay = find('scan-replay');
  const motionButton = find('scan-motion');
  const readBrief = find('read-brief');
  const message = find('scan-status');
  const brief = find('filing-brief');
  const briefTitle = find('brief-title');
  const briefSource = find('brief-source');
  const output = find('brief-output');
  const canvas = find('scan-canvas');
  const context = canvas.getContext('2d');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const number = new Intl.NumberFormat('en-US');
  const amount = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2 });
  const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
  const droneStates = [{}, {}];
  let issuer;
  let filings = [];
  let currentRequest;
  let scanner = 'drone';
  let phase = 'Standby';
  let payload;
  let frame;
  let playStart = 0;
  let motion = !reducedMotion.matches;

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function request(action, values) {
    currentRequest?.abort();
    const controller = new AbortController();
    currentRequest = controller;
    const params = new URLSearchParams({ action, ...values });
    const response = fetch('/.netlify/functions/filing-analyzer?' + params, {
      signal: controller.signal,
      credentials: 'omit',
    }).then(async received => {
      const data = await received.json();
      if (!received.ok) throw new Error(data.error || 'unavailable');
      return currentRequest === controller ? data : null;
    }).catch(error => {
      if (error.name === 'AbortError' || currentRequest !== controller) return null;
      throw error;
    });
    return response;
  }

  function explain(error) {
    const explanations = {
      invalid_query: 'Enter a company name, ticker or SEC issuer number.',
      not_found: 'The SEC index did not return a matching filing.',
      rate_limited: 'SEC lookup is busy. Try again shortly.',
      requires_configuration: 'Live SEC lookup is unavailable. Known issuers have archived filing summaries.',
    };
    return explanations[error.message] || 'SEC lookup is temporarily unavailable. Try again shortly.';
  }

  function announce(text, nextPhase) {
    message.textContent = text;
    if (nextPhase) {
      phase = nextPhase;
      find('scan-mark').textContent = nextPhase;
    }
    if (frame == null) draw(0, false);
  }

  function trackFiling(selection) {
    return filings.find(item => item.accession === selection);
  }

  function syncScanButton() {
    scan.disabled = !trackFiling(filingChoice.value);
  }

  async function showFilings() {
    if (!issuer) return;
    brief.hidden = true;
    readBrief.hidden = true;
    payload = null;
    replay.disabled = true;
    filings = [];
    filingChoice.disabled = true;
    filingChoice.replaceChildren();
    syncScanButton();
    announce('Looking up filings for ' + issuer.name + '…', 'Loading index');
    try {
      const data = await request('filings', { cik: issuer.cik, form: form.value });
      if (!data) return;
      filings = data.filings || [];
      for (const filing of filings) {
        const label = [filing.form, filing.filed || filing.reportDate, filing.primaryDocumentDescription]
          .filter(Boolean).join(' · ');
        filingChoice.append(new Option(label, filing.accession));
      }
      filingChoice.disabled = filings.length === 0;
      syncScanButton();
      const status = filings.length
        ? data.mode === 'archive' ? 'Filed snapshot available. Choose it to review the archive.' : 'Choose a filing to scan.'
        : 'No matching filings. Try another form.';
      announce(status, filings.length ? 'Ready' : 'Standby');
    } catch (error) {
      announce(explain(error), 'Index unavailable');
    }
  }

  function chooseIssuer(selected) {
    issuer = selected;
    issuerName.textContent = selected.name + (selected.symbol ? ' · ' + selected.symbol : '');
    issuerResults.hidden = true;
    filingControl.hidden = false;
    form.value = '';
    return showFilings();
  }

  async function findIssuer(value) {
    const text = value.trim();
    if (!text) return;
    issuerResults.hidden = true;
    filingControl.hidden = true;
    brief.hidden = true;
    readBrief.hidden = true;
    issuer = null;
    filings = [];
    payload = null;
    replay.disabled = true;
    filingChoice.replaceChildren();
    syncScanButton();
    announce('Searching the SEC issuer index…', 'Searching');
    try {
      const data = await request('search', { q: text });
      if (!data) return;
      const matches = data.issuers || [];
      if (matches.length === 1) {
        await chooseIssuer(matches[0]);
        return;
      }
      issuerResults.replaceChildren();
      for (const match of matches) {
        const item = element('li');
        const button = element('button', [match.symbol, match.name].filter(Boolean).join(' · '));
        button.type = 'button';
        button.addEventListener('click', () => { void chooseIssuer(match); });
        item.append(button);
        issuerResults.append(item);
      }
      issuerResults.hidden = matches.length === 0;
      announce(matches.length ? 'Choose a company from the results.'
        : data.mode === 'archive' ? 'No matching issuer in the filed snapshots. Try Apple, NVIDIA or Microsoft.'
          : 'No matching company in the SEC issuer index.', 'Standby');
    } catch (error) {
      announce(explain(error), 'Search unavailable');
    }
  }

  function secLink(value, anchor) {
    try {
      const url = new URL(value);
      if (url.origin !== 'https://www.sec.gov' || url.username || url.password ||
          !url.pathname.startsWith('/Archives/edgar/data/')) return null;
      if (anchor) url.hash = anchor;
      return url.href;
    } catch { return null; }
  }

  function showBrief(data) {
    const filing = data.filing;
    const sourceUrl = secLink(filing.sourceUrl);
    briefSource.hidden = !sourceUrl;
    if (sourceUrl) briefSource.href = sourceUrl;
    output.replaceChildren();
    briefTitle.textContent = issuer.name + ' · ' + filing.form;
    find('brief-kind').textContent = data.mode === 'archive' ? 'Filed snapshot' : 'Selected filing excerpts';
    const filingDate = filing.filed || filing.reportDate;
    const details = filingDate ? ['EDGAR filing · ' + date.format(new Date(filingDate + 'T00:00:00Z'))] : ['EDGAR filing'];
    if (data.mode === 'archive') {
      details.push('Archived facts with the original SEC source');
      for (const fact of data.facts || []) {
        const card = element('article', undefined, 'evidence');
        const value = fact.unit === 'USD' ? amount.format(fact.value) : number.format(fact.value) + ' ' + fact.unit;
        card.append(element('h3', fact.label), element('p', value));
        if (fact.end) card.append(element('p', 'Reported through ' + fact.end));
        output.append(card);
      }
    } else {
      details.push(number.format(data.wordCount || 0) + ' visible words read');
      for (const finding of data.excerpts || []) {
        const card = element('article', undefined, 'evidence');
        const quote = element('blockquote', '“' + finding.text + (finding.complete ? '' : '…') + '”');
        card.append(element('h3', finding.label), quote);
        const link = secLink(filing.sourceUrl, finding.anchor);
        if (link) {
          const source = element('a', finding.section || 'Open source filing ↗');
          source.href = link;
          source.target = '_blank';
          source.rel = 'noopener noreferrer';
          card.append(source);
        }
        output.append(card);
      }
    }
    if (!output.childElementCount) output.append(element('p', 'No matching text was found. Use the original filing to review its contents.', 'brief-empty'));
    find('brief-meta').textContent = details.join(' · ');
    brief.hidden = false;
    readBrief.hidden = false;
  }

  async function scanFiling() {
    const filing = trackFiling(filingChoice.value);
    if (!issuer || !filing) return;
    scan.disabled = true;
    replay.disabled = true;
    brief.hidden = true;
    readBrief.hidden = true;
    payload = null;
    announce('Reading the selected filing…', 'Scanning');
    play();
    try {
      const data = await request('scan', {
        cik: issuer.cik, form: filing.form, accession: filing.accession,
      });
      if (!data) return;
      payload = data;
      showBrief(data);
      replay.disabled = !motion;
      syncScanButton();
      const count = data.excerpts?.length || 0;
      announce(data.mode === 'archive' ? 'Filed snapshot ready.' : count + (count === 1 ? ' sourced excerpt found.' : ' sourced excerpts found.'), 'Complete');
    } catch (error) {
      announce(explain(error), 'Scan unavailable');
      syncScanButton();
    }
  }

  function draw(time, active) {
    if (!context) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!(width && height)) return;
    const scale = Math.min(devicePixelRatio || 1, 1.75);
    const pixels = Math.round(width * scale);
    const rows = Math.round(height * scale);
    if (canvas.width !== pixels || canvas.height !== rows) {
      canvas.width = pixels;
      canvas.height = rows;
    }
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.fillStyle = '#202d23';
    context.fillRect(0, 0, width, height);
    context.strokeStyle = '#334334';
    context.lineWidth = 0.65;
    context.beginPath();
    for (let x = 0; x < width; x += 26) { context.moveTo(x, 0); context.lineTo(x, height); }
    for (let y = 0; y < height; y += 26) { context.moveTo(0, y); context.lineTo(width, y); }
    context.stroke();

    const sheetWidth = Math.min(width * .54, 342);
    const sheetHeight = height * .72;
    const left = width * .52 - sheetWidth / 2;
    const top = height * .14;
    const inset = Math.max(14, sheetWidth * .12);
    context.fillStyle = '#152019';
    context.fillRect(left + 24, top - 9, sheetWidth, sheetHeight);
    context.strokeStyle = '#627267';
    context.strokeRect(left + 24, top - 9, sheetWidth, sheetHeight);
    context.fillStyle = '#d8e0cf';
    context.fillRect(left, top, sheetWidth, sheetHeight);
    context.fillStyle = '#233426';
    context.font = '600 ' + Math.min(17, sheetWidth / 11) + 'px Inter, system-ui';
    context.fillText(issuer?.symbol || 'EDGAR', left + inset, top + 27, sheetWidth - inset * 2);
    context.font = '10px ui-monospace, monospace';
    context.fillText(trackFiling(filingChoice.value)?.form || 'FILING RECORD', left + inset, top + 44);
    for (let y = top + 61, index = 0; y < top + sheetHeight - 14; y += 12, index++) {
      context.fillStyle = index % 6 === 1 ? '#6f9172' : '#a4b2a1';
      const available = sheetWidth - inset * 2;
      context.fillRect(left + inset, y, available * (1 - ((index * 7 + 4) % 11) * .028), index % 6 === 1 ? 3 : 2);
    }

    const ratio = active ? .5 - .5 * Math.cos(time / 830) : .49;
    const laneY = top + 62 + ratio * Math.max(20, sheetHeight - 77);
    if (active) {
      context.fillStyle = 'rgba(74, 164, 93, .26)';
      context.fillRect(left + inset - 4, laneY - 5, sheetWidth - 2 * inset + 8, 12);
      context.strokeStyle = '#77ec93';
      context.beginPath();
      context.moveTo(left - 27, laneY);
      context.lineTo(left + sheetWidth + 32, laneY);
      context.stroke();
    }
    const hue = [142, 237, 154];
    const spriteScale = Math.min(1.42, Math.max(.79, width / 650));
    if (scanner === 'saucer' && typeof window.AnalyzerSaucer === 'function') {
      window.AnalyzerSaucer(context, { x: left + sheetWidth * .38, y: laneY - 9 }, time, { S: spriteScale, cc: hue });
    } else if (typeof window.AnalyzerDrone === 'function') {
      droneStates.forEach((drone, index) => {
        drone.x = index ? left + sheetWidth + 20 : left - 5;
        drone.y = laneY + (index ? -29 : 21);
        drone.h = index ? Math.PI : 0;
        drone.v = active ? 160 : 0;
        window.AnalyzerDrone(context, drone, time, { S: spriteScale, cc: hue, nocone: true, live: null, state: active ? 'walk' : 'rest' });
      });
    }
  }

  function paint(now) {
    const elapsed = now - playStart;
    if (!motion || document.hidden || elapsed > 4_800) {
      frame = undefined;
      draw(0, false);
      return;
    }
    draw(elapsed, true);
    frame = requestAnimationFrame(paint);
  }

  function play() {
    if (frame != null) cancelAnimationFrame(frame);
    frame = undefined;
    if (!motion || document.hidden) {
      draw(0, false);
      return;
    }
    playStart = performance.now();
    frame = requestAnimationFrame(paint);
  }

  function setMotion(value) {
    motion = value;
    motionButton.setAttribute('aria-pressed', String(value));
    replay.disabled = !value || !payload;
    if (!value && frame != null) {
      cancelAnimationFrame(frame);
      frame = undefined;
    }
    draw(0, false);
  }

  searchForm.addEventListener('submit', event => {
    event.preventDefault();
    void findIssuer(query.value);
  });
  for (const button of document.querySelectorAll('[data-company]')) {
    button.addEventListener('click', () => {
      query.value = button.dataset.company;
      void findIssuer(query.value);
    });
  }
  for (const choice of document.querySelectorAll('[name="scanner"]')) {
    choice.addEventListener('change', () => {
      scanner = choice.value;
      find('scan-reader').textContent = scanner === 'drone' ? 'Drone scanner' : 'Saucer scanner';
      draw(0, false);
    });
  }
  form.addEventListener('change', () => { void showFilings(); });
  filingChoice.addEventListener('change', () => {
    if (phase !== 'Ready') {
      currentRequest?.abort();
      brief.hidden = true;
      readBrief.hidden = true;
      payload = null;
      replay.disabled = true;
      announce('Choose a filing to scan.', 'Ready');
    }
    syncScanButton();
    draw(0, false);
  });
  scan.addEventListener('click', () => { void scanFiling(); });
  replay.addEventListener('click', play);
  readBrief.addEventListener('click', () => {
    briefTitle.focus({ preventScroll: true });
    brief.scrollIntoView({ block: 'start', behavior: motion ? 'smooth' : 'instant' });
  });
  motionButton.addEventListener('click', () => { setMotion(!motion); });
  find('print-brief').addEventListener('click', () => { window.print(); });
  reducedMotion.addEventListener('change', event => { setMotion(!event.matches); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && frame != null) {
      cancelAnimationFrame(frame);
      frame = undefined;
    }
  });
  new ResizeObserver(() => { if (frame == null) draw(0, false); }).observe(canvas);
  setMotion(motion);
})();
