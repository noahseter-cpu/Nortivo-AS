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
  const setup = find('setup');
  const workspace = find('workspace');
  const paper = find('paper-scroll');
  const sheet = find('sheet-evidence');
  const index = find('finding-index');
  const examples = find('examples');
  let issuer;
  let filings = [];
  let currentRequest;
  let pendingLibraryAction = 0;
  let featuredReading;
  let archivedReadings;
  let sourceBundle;
  const featuredCik = '0001321655';
  const featuredAccession = '0001321655-26-000048';
  let scanner = 'drone';
  let phase = 'Standby';
  const guide = {
    '10-K': { title: 'Annual report', cycle: 'Annual', description: 'A yearly account of the business, its risks and its financial results.', path: 'form10-k.pdf' },
    '10-Q': { title: 'Quarterly report', cycle: 'Quarterly', description: 'Interim financial statements and a management discussion of the quarter.', path: 'form10-q.pdf' },
    '8-K': { title: 'Current report', cycle: 'Event driven', description: 'A disclosure of a significant event, such as an acquisition or a change in leadership.', path: 'form8-k.pdf' },
  };
  let guideForm = '10-K';
  let filingMode;
  let displayedCover;
  let issuerMarks;
  let rows = [];
  let activeRow = -1;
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
    message.classList.toggle('vh', nextPhase === 'Ready');
    if (nextPhase) {
      phase = nextPhase;
      if (!setup.open) find('scan-mark').textContent = nextPhase;
    }
  }

  function trackFiling(selection) {
    return filings.find(item => item.accession === selection);
  }

  function syncScanButton() {
    const filing = trackFiling(filingChoice.value);
    for (const option of examples.querySelectorAll('[data-company]')) {
      option.setAttribute('aria-pressed', String(option.dataset.company === issuer?.symbol));
    }
    scan.disabled = !filing;
    find('reading-depth').hidden = filing?.accession !== featuredAccession;
    showCover(filing);
  }

  // Use only the site's own issuer assets. An older request must never brand a new filing.
  async function showIssuerMark(company, cover) {
    const image = find('folio-logo');
    const text = find('folio-wordmark');
    image.hidden = true;
    text.textContent = company ? company.symbol || company.name : 'SEC';
    text.hidden = false;
    if (!company) return;
    issuerMarks ??= fetch('/market-edition/assets/filing-marks.json', { credentials: 'omit' })
      .then(res => res.ok ? res.json() : null)
      .catch(() => null);
    const marks = await issuerMarks;
    if (!marks || displayedCover !== cover) return;
    const symbol = String(company.symbol || '').toUpperCase();
    const cik = String(company.cik).padStart(10, '0');
    const path = marks.byCik[cik] || marks.bySymbol[symbol];
    if (typeof path !== 'string' || !/^\/companies\/[a-z0-9_-]+\/logo\.(svg|png)$/.test(path)) return;
    image.src = path;
    try {
      await image.decode();
      if (displayedCover !== cover || image.getAttribute('src') !== path) return;
      text.hidden = true;
      image.hidden = false;
    } catch {
      // A text masthead stays visible when artwork is unavailable.
    }
  }

  function showCover(filing) {
    const type = filing?.form || guideForm;
    const key = filing?.accession || type;
    if (key === displayedCover) return;
    displayedCover = key;
    void showIssuerMark(filing ? issuer : null, key);
    const reference = guide[guideForm];
    const url = filing ? secLink(filing.sourceUrl) : 'https://www.sec.gov/files/' + reference.path;
    const source = find('folio-link');
    source.hidden = !url;
    if (url) source.href = url;
    else source.removeAttribute('href');
    find('folio-mode').textContent = filing ? 'Selected filing' : 'Form guide';
    find('form-guide').hidden = Boolean(filing);
    find('folio-source').hidden = !filing;
    find('folio-source').textContent = filing ? 'CIK ' + issuer.cik : '';
    find('folio-link-label').textContent = filing ? 'Open original filing' : 'Open SEC form';
    for (const button of find('form-guide').querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.guide === guideForm));
    }
    find('folio-tag').textContent = filing ? issuer.symbol || 'Public filing' : 'United States';
    find('folio-form').textContent = type;
    find('folio-title').textContent = filing ? issuer.name : reference.title;
    find('folio-description').textContent = filing
      ? guide[type]?.title || filing.primaryDocumentDescription || 'Public filing'
      : reference.description;
    const filingDate = filing?.filed || filing?.reportDate;
    find('folio-meta-key').textContent = filing ? (filing.filed ? 'Filed' : 'Period ended') : 'Reporting cycle';
    find('folio-meta-value').textContent = filing
      ? (filingDate ? date.format(new Date(filingDate + 'T00:00:00Z')) : 'Date unavailable') : reference.cycle;
    find('folio-extra').hidden = !filing;
    find('folio-extra-key').textContent = filing ? 'Accession' : '';
    find('folio-extra-value').textContent = filing?.accession || '';
    find('folio-caption').textContent = filing
      ? (filing.accession === featuredAccession ? 'Source pages · Local copy' : filingMode === 'archive' ? 'Archived filing' : 'SEC submissions index') : 'SEC form reference';
    if (!reducedMotion.matches && setup.open) {
      document.querySelector('.folio-stack').animate([
        { transform: 'translateY(5px) rotate(-2deg)' },
        { transform: 'rotate(-4deg)' },
      ], { duration: 340, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
  }

  async function showFilings(refresh = false) {
    if (!issuer) return;
    const previousAccession = filingChoice.value;
    if (!refresh || !filings.length) {
      filings = [];
      filingChoice.disabled = true;
      filingChoice.replaceChildren(new Option('Loading…', ''));
      syncScanButton();
      announce('Looking up filings for ' + issuer.name + '…', 'Loading index');
    } else {
      syncScanButton();
      announce('Choose a filing and start the scan.', 'Ready');
    }
    const version = ++pendingLibraryAction;
    try {
      const bundledFiling = sourceBundle?.issuer.cik === issuer.cik &&
        (!form.value || form.value === sourceBundle.filing.form) ? sourceBundle.filing : null;
      let data;
      try {
        data = await request('filings', { cik: issuer.cik, form: form.value });
      } catch (error) {
        if (!bundledFiling) throw error;
        data = { mode: 'archive', filings: [] };
      }
      if (!data || version !== pendingLibraryAction) return;
      filings = [...(data.filings || [])];
      if (bundledFiling && !filings.some(filing => filing.accession === bundledFiling.accession)) {
        filings.unshift(bundledFiling);
      }
      filingMode = data.mode;
      filingChoice.replaceChildren();
      for (const filing of filings) {
        const day = filing.filed || filing.reportDate;
        const label = [filing.form, day && filingDate(day), filing.primaryDocumentDescription !== filing.form && filing.primaryDocumentDescription]
          .filter(Boolean).join(' · ');
        filingChoice.append(new Option(label, filing.accession));
      }
      if (filings.some(filing => filing.accession === previousAccession)) filingChoice.value = previousAccession;
      filingChoice.disabled = filings.length === 0;
      syncScanButton();
      const status = filings.length
        ? 'Choose a filing and start the scan.'
        : 'No matching filings. Try another form.';
      announce(status, filings.length ? 'Ready' : 'Standby');
    } catch (error) {
      if (version !== pendingLibraryAction) return;
      announce(explain(error), 'Index unavailable');
    }
  }

  function chooseIssuer(selected) {
    issuer = selected;
    query.value = selected.symbol || selected.name;
    issuerName.textContent = selected.name + (selected.symbol ? ' · ' + selected.symbol : '');
    issuerResults.hidden = true;
    examples.hidden = false;
    filingControl.hidden = false;
    form.value = '';
    return showFilings();
  }

  function clearIssuerSelection() {
    issuer = null;
    filings = [];
    issuerName.textContent = '';
    issuerResults.hidden = true;
    issuerResults.replaceChildren();
    examples.hidden = false;
    filingControl.hidden = true;
    filingChoice.disabled = true;
    filingChoice.replaceChildren();
    syncScanButton();
  }

  async function findIssuer(value) {
    const text = value.trim();
    if (!text) return;
    const version = ++pendingLibraryAction;
    if (sourceBundle && /^(?:pltr|palantir(?: technologies(?: inc\.?)?)?|0*1321655)$/i.test(text)) {
      currentRequest?.abort();
      await chooseIssuer(sourceBundle.issuer);
      return;
    }
    clearIssuerSelection();
    examples.hidden = true;
    announce('Searching the SEC issuer index…', 'Searching');
    try {
      const data = await request('search', { q: text });
      if (!data || version !== pendingLibraryAction) return;
      const matches = (data.issuers || []).slice();
      if (sourceBundle && sourceBundle.issuer.name.toLowerCase().includes(text.toLowerCase()) &&
          !matches.some(match => match.cik === featuredCik)) matches.unshift(sourceBundle.issuer);
      if (matches.length === 1) {
        await chooseIssuer(matches[0]);
        return;
      }
      issuerResults.replaceChildren();
      for (const match of matches) {
        const item = element('li');
        const button = element('button');
        button.append(element('b', match.symbol || match.cik), element('span', match.name));
        button.type = 'button';
        button.addEventListener('click', () => { void chooseIssuer(match); });
        item.append(button);
        issuerResults.append(item);
      }
      issuerResults.hidden = matches.length === 0;
      examples.hidden = matches.length > 0;
      announce(matches.length ? 'Choose a company from the results.'
        : data.mode === 'archive' ? 'No matching issuer in the filed snapshots. Try Apple, NVIDIA or Microsoft.'
          : 'No matching company in the SEC issuer index.', 'Standby');
    } catch (error) {
      if (version !== pendingLibraryAction) return;
      examples.hidden = false;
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

  function addCitation(card, filing, label, excerpt, anchor, sourceLabel) {
    const href = secLink(filing.sourceUrl, anchor);
    if (!href) return;
    const actions = element('div', undefined, 'citation-actions');
    const source = element('a', sourceLabel || 'Source filing ↗');
    source.href = href;
    source.target = '_blank';
    source.rel = 'noopener noreferrer';
    const copy = element('button', 'Copy citation', 'copy-citation');
    copy.type = 'button';
    copy.setAttribute('aria-label', 'Copy citation for ' + label);
    const citation = [issuer.name + ' · Form ' + filing.form, filing.filed,
      label + ' — ' + excerpt, 'SEC EDGAR ' + filing.accession, href].filter(Boolean).join('\n');
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(citation);
        copy.textContent = 'Citation copied';
        find('citation-status').textContent = 'Copied citation for ' + label + '.';
      } catch {
        const field = find('citation-text');
        field.value = citation;
        find('citation-dialog').showModal();
        field.focus();
        field.select();
      }
    });
    actions.append(source, copy);
    card.append(actions);
  }

  function filingDate(value) {
    return value ? date.format(new Date(value + 'T00:00:00Z')) : '';
  }

  function displayFact(fact) {
    if (fact.unit === 'USD') return amount.format(fact.value);
    return number.format(fact.value) + (fact.unit === '%' ? '%' : ' ' + fact.unit);
  }

  function exactFact(fact) {
    const numeric = fact.value.toLocaleString('en-US', { maximumFractionDigits: 20 });
    return numeric + (fact.unit === '%' ? '%' : ' ' + fact.unit);
  }

  function excerptText(finding) {
    return '“' + finding.text + (finding.complete ? '' : '…') + '”';
  }

  function locateEvidence(position, focus) {
    const inspector = find('scan-inspector');
    if (inspector.open) inspector.close();
    stop();
    activateRow(position, true);

    if (focus) {
      const row = rows[position];
      row.focus({ preventScroll: true });
    }
    if (focus || matchMedia('(max-width: 760px)').matches) {
      workspace.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }

  function readingEntries(data) {
    const factors = { 'USD billions': 1e9, 'USD millions': 1e6, 'USD thousands': 1e3, USD: 1 };
    const { reading } = data;
    return reading.pages.flatMap(page => {
      const quick = data.depth === 'quick';
      const numeric = new Map(page.rows.map(row => [row.id, row]));
      const findings = [];
      let heading = page.title;
      let coveredHeading = false;
      for (const block of page.blocks || []) {
        if (block.type === 'heading') {
          heading = block.text;
          coveredHeading = false;
        }
        for (const id of block.rowIds || []) {
          const row = numeric.get(id);
          if (!row || (quick && id !== page.findingRowId)) continue;
          numeric.delete(id);
          const note = reading.findings?.find(item => item.pageId === page.id && item.rowId === id);
          const sourceUnit = row.unit || page.unit;
          const dollars = factors[sourceUnit];
          const unit = dollars ? 'USD' : /percent/i.test(sourceUnit) ? '%' : sourceUnit;
          findings.push({ page, row, note, label: row.label, anchor: row.anchor || page.anchor,
            value: Number((row.values[0] * (dollars || 1)).toPrecision(15)), unit, end: page.periods[0] });
        }
        if (block.type !== 'paragraph' || block.rowIds?.length || coveredHeading || block.text.length < 110) continue;
        if (quick && (page.findingRowId || findings.length)) continue;
        const words = block.text.split(/\s+/);
        const complete = words.length <= 24;
        const text = complete ? block.text : words.slice(0, 24).join(' ');
        findings.push({ page, block, label: heading, text, complete, anchor: block.anchor || page.anchor });
        coveredHeading = true;
      }
      return findings;
    });
  }

  function renderStatementTable(page, indexed, bind, block = {}) {
    const table = element('table', undefined, 'statement-table');
    const caption = [block.title, block.unit || page.unit].filter(Boolean).join(' · ');
    if (caption) table.append(element('caption', caption));
    const head = table.createTHead().insertRow();
    const metric = element('th', 'Reported item');
    metric.scope = 'col';
    head.append(metric);
    const columns = block.columnLabels || page.periodLabels || page.periods;
    for (const period of columns) {
      const cell = element('th', period);
      cell.scope = 'col';
      head.append(cell);
    }
    const body = table.createTBody();
    const byId = new Map(indexed.map(row => [row.id, row]));
    const display = block.displayRows || indexed.map(row => ({
      label: row.label, rowId: row.id, valuesAsText: row.values.map(value => value == null ? '—' : number.format(value)),
    }));
    for (const line of display) {
      const row = body.insertRow();
      const label = element('th', line.label);
      label.scope = 'row';
      row.append(label);
      if (line.heading) {
        row.className = 'table-section';
        label.colSpan = columns.length + 1;
        continue;
      }
      const target = byId.get(line.rowId);
      if (target) bind(target, row);
      (line.valuesAsText || []).forEach((value, col) => {
        const cell = row.insertCell();
        cell.append(element('span', value, col === 0 ? 'source-mark' : undefined));
      });
    }
    const wrap = element('div', undefined, 'statement-table-wrap');
    if (columns.length >= 4) table.classList.add('many-periods');
    wrap.append(table);
    return wrap;
  }

  function renderSourcePages(data, evidence) {
    const { reading, filing } = data;
    const nodes = [];
    const ordinalFor = new Map(evidence.map((item, i) => [item.row || item.block, i]));
    const fragment = document.createDocumentFragment();
    for (const page of reading.pages) {
      const article = element('article', undefined, 'sheet statement-page');
      article.dataset.page = String(page.page);
      article.setAttribute('aria-label', page.title + ', filing page ' + page.page);
      const running = element('div', undefined, 'statement-running');
      running.append(element('span', reading.issuer.name), element('span', 'Form ' + filing.form));
      const header = element('header', undefined, 'statement-head');
      header.append(element('p', page.section, 'statement-section'));
      const narrative = page.blocks?.some(block => block.type === 'heading');
      if (!narrative) header.append(element('h2', page.title));
      const available = new Map(page.rows.map(source => [source.id, source]));
      function bind(source, node) {
        available.delete(source.id);
        const i = ordinalFor.get(source);
        if (i === undefined) return;
        node.id = 'filing-finding-' + (i + 1);
        node.dataset.kind = source.type === 'paragraph' ? 'excerpt' : 'fact';
        node.dataset.findingLabel = evidence[i].label;
        node.dataset.page = String(page.page);
        node.classList.add('sheet-row');
        node.tabIndex = -1;
        nodes[i] = node;
      }
      const prose = element('div', undefined, 'statement-prose');
      const blocks = page.blocks || [];
      if (blocks.length) {
        for (const block of blocks) {
          const linked = (block.rowIds || []).map(id => available.get(id)).filter(Boolean);
          if (block.type === 'table') {
            if (linked.length || block.displayRows?.length) prose.append(renderStatementTable(page, linked, bind, block));
            continue;
          }
          if (!block.text) continue;
          const node = element(block.type === 'heading' ? 'h3' : 'p', block.text);
          if (linked.length === 1) bind(linked[0], node);
          else if (ordinalFor.has(block)) bind(block, node);
          prose.append(node);
        }
      } else {
        if (page.summary) header.append(element('p', page.summary, 'statement-summary'));
        if (available.size) prose.append(renderStatementTable(page, [...available.values()], bind));
        for (const paragraph of page.paragraphs || []) {
          if (paragraph.heading) prose.append(element('h3', paragraph.heading));
          if (paragraph.text) prose.append(element('p', paragraph.text));
        }
      }
      if (available.size) prose.append(renderStatementTable(page, [...available.values()], bind));
      const foot = element('footer', undefined, 'document-foot');
      const link = element('a', 'Original filing ↗');
      const href = secLink(filing.sourceUrl, page.anchor);
      if (href) {
        link.href = href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
      foot.append(link, element('span', String(page.page)));
      article.append(running, header, prose, foot);
      fragment.append(article);
    }
    paper.append(fragment);
    return nodes;
  }

  function filingEvidence(data) {
    if (data.reading) return readingEntries(data);
    if (data.mode === 'archive') return data.facts || [];
    const excerpts = data.excerpts || [];
    if (!data.sourceBlocks?.length) return excerpts;
    return [...excerpts].sort((a, b) => a.sourceBlockId - b.sourceBlockId);
  }

  function renderExcerptPages(data, evidence) {
    const sourceBlocks = new Map(data.sourceBlocks.map(block => [block.id, block]));
    const groups = [];
    for (const [position, finding] of evidence.entries()) {
      const ids = (finding.contextBlockIds || [finding.sourceBlockId]).filter(id => sourceBlocks.has(id));
      const previous = groups.at(-1);
      const group = previous && ids.some(id => previous.ids.has(id))
        ? previous : { ids: new Set(), entries: [] };
      if (group !== previous) groups.push(group);
      ids.forEach(id => group.ids.add(id));
      group.entries.push({ finding, position });
    }
    const targets = [];
    const fragment = document.createDocumentFragment();
    for (const group of groups) {
      const article = element('article', undefined, 'sheet statement-page excerpt-page');
      const selected = group.entries[0].finding;
      const running = element('div', undefined, 'statement-running');
      running.append(element('span', issuer.name), element('span', 'Form ' + data.filing.form));
      const header = element('header', undefined, 'statement-head');
      const heading = selected.section || selected.label;
      header.append(element('p', data.mode === 'archived-document' ? 'Archived SEC filing · Selected text' : 'SEC EDGAR · Selected text', 'statement-section'),
        element('h2', heading));
      const prose = element('div', undefined, 'statement-prose');
      for (const id of [...group.ids].sort((a, b) => a - b)) {
        const block = sourceBlocks.get(id);
        if (block.type === 'heading') {
          if (block.text !== heading) prose.append(element('h3', block.text));
          continue;
        }
        const para = element('p');
        const matches = group.entries.filter(entry => entry.finding.sourceBlockId === id)
          .map(entry => ({ ...entry, at: block.text.indexOf(entry.finding.text) }))
          .sort((a, b) => a.at - b.at);
        let cursor = 0;
        for (const { finding, position, at } of matches) {
          // Overlapping source matches still locate the same paragraph without duplicating text.
          const mark = at >= cursor ? element('span', finding.text, 'source-mark source-passage') : para;
          if (mark !== para) {
            para.append(document.createTextNode(block.text.slice(cursor, at)), mark);
            cursor = at + finding.text.length;
          }
          mark.tabIndex = -1;
          mark.id = 'filing-finding-' + (position + 1);
          mark.dataset.kind = 'excerpt';
          mark.dataset.findingLabel = finding.label;
          targets[position] = mark;
        }
        para.append(document.createTextNode(block.text.slice(cursor)));
        prose.append(para);
      }
      const foot = element('footer', undefined, 'document-foot');
      const source = element('a', 'Original filing ↗');
      const url = secLink(data.filing.sourceUrl, selected.anchor);
      if (url) {
        source.href = url;
        source.rel = 'noopener noreferrer';
        source.target = '_blank';
      } else source.hidden = true;
      foot.append(source, element('span', 'SEC EDGAR'));
      article.append(running, header, prose, foot);
      fragment.append(article);
    }
    paper.append(fragment);
    return targets;
  }

  function showBrief(data) {
    const { filing } = data;
    const archived = data.mode === 'archive';
    const reading = Boolean(data.reading);
    const evidence = filingEvidence(data);
    const sourceUrl = secLink(filing.sourceUrl);
    for (const link of [briefSource, find('desk-source')]) {
      link.hidden = !sourceUrl;
      if (sourceUrl) link.href = sourceUrl;
      else link.removeAttribute('href');
    }
    output.replaceChildren();
    find('citation-status').textContent = '';
    const fromArchive = archived || reading || data.mode === 'archived-document';
    const provenance = fromArchive ? 'Archive' : 'SEC EDGAR';
    const filingTitle = find('review-name');
    filingTitle.replaceChildren(element('span', issuer.name, 'review-issuer'), element('span', [issuer.symbol, filing.form].filter(Boolean).join(' · ')));
    filingTitle.title = issuer.name;
    find('review-origin').textContent = [provenance, filing.filed && 'Filed ' + filingDate(filing.filed)].filter(Boolean).join(' · ');
    find('brief-kind').textContent = fromArchive ? 'Research brief · Archived filing' : 'Research brief · SEC filing';
    briefTitle.textContent = issuer.name;
    find('brief-form').textContent = filing.form;
    find('brief-ticker').textContent = issuer.symbol || '';
    find('brief-meta').textContent = [
      filing.primaryDocumentDescription || 'Form ' + filing.form,
      filing.filed && 'Filed ' + filingDate(filing.filed),
      filing.reportDate && 'Period ended ' + filingDate(filing.reportDate),
    ].filter(Boolean).join(' · ');
    find('brief-register-title').textContent = archived ? 'Financial statements' : reading ? 'Findings in filing order' : 'Source excerpts';
    find('brief-register-count').textContent = evidence.length + (evidence.length === 1 ? ' finding' : ' findings');
    for (const [position, finding] of evidence.entries()) {
      const card = element('article', undefined, 'evidence');
      const label = element('div', undefined, 'evidence-id');
      const ordinal = element('span', String(position + 1).padStart(2, '0'), 'evidence-number');
      ordinal.setAttribute('aria-hidden', 'true');
      label.append(ordinal, element('h3', finding.label));
      card.append(label);
      let cited;
      if (archived || (reading && finding.row)) {
        card.append(element('p', displayFact(finding), 'evidence-value'));
        cited = exactFact(finding) + (finding.end ? ' · Reported through ' + finding.end : '');
        card.append(element('p', cited, 'evidence-period'));
        if (finding.note?.summary) card.append(element('p', finding.note.summary, 'evidence-note'));
      } else {
        cited = excerptText(finding);
        card.append(element('blockquote', cited));
      }
      addCitation(card, filing, finding.label, cited, finding.anchor, reading ? 'SEC filing · p. ' + finding.page.page + ' ↗' : finding.section);
      const go = element('button', 'Locate on page', 'locate-evidence');
      go.type = 'button';
      go.setAttribute('aria-label', 'Locate ' + finding.label + ' on the scanned page');
      go.addEventListener('click', () => locateEvidence(position, true));
      let actions = card.querySelector('.citation-actions');
      if (!actions) {
        actions = element('div', undefined, 'citation-actions');
        card.append(actions);
      }
      actions.prepend(go);
      output.append(card);
    }
    if (data.mode === 'archived-document' && data.facts?.length) {
      const label = element('h3', 'Filed figures', 'brief-register');
      output.append(label);
      for (const fact of data.facts) {
        const card = element('article', undefined, 'evidence');
        const id = element('div', undefined, 'evidence-id');
        id.append(element('h3', fact.label));
        const full = exactFact(fact) + (fact.end ? ' · Reported through ' + fact.end : '');
        card.append(id, element('p', displayFact(fact), 'evidence-value'), element('p', full, 'evidence-period'));
        addCitation(card, filing, fact.label, full);
        output.append(card);
      }
    }
    if (!evidence.length) output.append(element('p', 'No matching text was found. Use the original filing to review its contents.', 'brief-empty'));
    brief.hidden = false;
    find('open-brief').hidden = !evidence.length;
    readBrief.hidden = false;
  }

  // Snapshots retain their filed figures. Where the matching public document
  // was also archived, the camera can follow the actual paragraphs.
  async function withArchivedText(data) {
    if (data?.mode !== 'archive') return data;
    try {
      archivedReadings ??= fetch('/market-edition/assets/filing-archive-excerpts.json', { credentials: 'omit' }).then(response => {
        if (!response.ok) throw new Error('archive_unavailable');
        return response.json();
      });
      const archive = (await archivedReadings)[data.filing.accession];
      if (archive?.sourceUrl === data.filing.sourceUrl && archive.excerpts?.length) {
        return { ...data, ...archive, mode: 'archived-document' };
      }
    } catch {
      archivedReadings = null;
    }
    return data;
  }

  async function scanFiling() {
    const filing = trackFiling(filingChoice.value);
    if (!issuer || !filing) return;
    scan.disabled = true;
    announce('Reading the selected filing…', 'Scanning');
    const version = ++pendingLibraryAction;
    try {
      const data = filing.accession === featuredAccession && sourceBundle
        ? bundledScan(sourceBundle)
        : await withArchivedText(await request('scan', { cik: issuer.cik, form: filing.form, accession: filing.accession }));
      if (!data || version !== pendingLibraryAction) return;
      presentScan(data);
    } catch (error) {
      if (version !== pendingLibraryAction) return;
      announce(explain(error), 'Scan unavailable');
      syncScanButton();
    }
  }

  function bundledScan(bundle) {
    return {
      mode: 'reading', issuer: bundle.issuer, filing: bundle.filing, reading: bundle,
      depth: document.querySelector('input[name="depth"]:checked').value,
    };
  }

  function presentScan(data) {
    if (setup.open) setup.close();
    find('opening').hidden = true;
    showBrief(data);
    startWorkspace(data);
    replay.disabled = !motion || !rows.length;
    syncScanButton();
    const label = data.mode === 'archive' ? 'Filed snapshot' : data.reading || data.mode === 'archived-document' ? 'Archived SEC pages' : 'SEC filing excerpts';
    announce(label + ' ready.', label);
    play();
  }

  async function openFeaturedReading() {
    find('retry-reading').hidden = true;
    const version = ++pendingLibraryAction;
    try {
      featuredReading ??= fetch('/market-edition/assets/palantir-filing-reading.json', { credentials: 'omit' })
        .then(response => {
          if (!response.ok) throw new Error('reading_unavailable');
          return response.json();
        });
      sourceBundle = await featuredReading;
      if (version !== pendingLibraryAction || (setup.open && !workspace.hidden)) return;
      issuer = sourceBundle.issuer;
      filings = [sourceBundle.filing];
      filingMode = 'reading';
      const filing = sourceBundle.filing;
      filingChoice.replaceChildren(new Option(filing.form + ' · ' + filingDate(filing.filed), filing.accession));
      filingChoice.disabled = false;
      filingControl.hidden = false;
      issuerName.textContent = issuer.name + ' · ' + issuer.symbol;
      presentScan(bundledScan(sourceBundle));
      if (location.hash === '#library') openLibrary();
    } catch {
      if (version !== pendingLibraryAction) return;
      featuredReading = null;
      find('retry-reading').hidden = false;
      find('opening').querySelector('[role="status"]').textContent = 'The local copy could not be opened.';
      openLibrary();
      announce('Choose another filing or try the Palantir reading again.', 'Reading unavailable');
    }
  }

  function openLibrary() {
    if (setup.open) return;
    guideView.collapse();
    pendingLibraryAction++;
    const inspector = find('scan-inspector');
    if (inspector.open) inspector.close();
    find('site-navigation').open = false;
    setup.hidden = false;
    setup.showModal();
    setup.scrollTop = 0;
    // Keep the active selection and cover while refreshing its SEC index.
    if (issuer && !filingControl.hidden) void showFilings(true);
    query.focus({ preventScroll: true });
    query.select();
    drawSymbols();
  }

  function activateRow(position, scroll) {
    if (!rows.length) return;
    rows[activeRow]?.classList.remove('current');
    index.children[activeRow]?.firstElementChild.removeAttribute('aria-current');
    activeRow = position;
    guideView.select(position);
    const row = rows[position];
    row.classList.add('current');
    index.children[position].firstElementChild.setAttribute('aria-current', 'true');
    if (scroll) {
      const offset = row.getBoundingClientRect().top - paper.getBoundingClientRect().top;
      paper.scrollTop += offset - paper.clientHeight * .45;
    }
  }

  function startWorkspace(data) {
    const archived = data.mode === 'archive';
    const { filing } = data;
    const reading = Boolean(data.reading);
    const evidence = filingEvidence(data);
    const sourceIds = new Set(data.sourceBlocks?.filter(block => block.type === 'paragraph').map(block => block.id));
    const hasContext = !reading && evidence.length > 0 && evidence.every(finding => sourceIds.has(finding.sourceBlockId));
    document.querySelectorAll('.statement-page').forEach(node => node.remove());
    sheet.closest('.sheet').hidden = reading || hasContext;
    workspace.classList.toggle('with-reading', reading || hasContext);
    sheet.replaceChildren();
    index.replaceChildren();
    activeRow = -1;
    find('sheet-accession').textContent = filing.accession;
    find('sheet-type').textContent = 'Form ' + filing.form;
    find('sheet-name').textContent = issuer.name;
    find('sheet-date').textContent = [filing.primaryDocumentDescription, filing.reportDate && 'Period ended ' + filingDate(filing.reportDate)].filter(Boolean).join(' · ');
    const meta = find('document-data');
    meta.replaceChildren();
    for (const [label, value] of [['Ticker', issuer.symbol], ['CIK', issuer.cik], ['Date filed', filingDate(filing.filed)]]) {
      if (!value) continue;
      const field = element('div');
      field.append(element('dt', label), element('dd', value));
      meta.append(field);
    }
    find('paper-section-title').textContent = archived ? 'Selected financial statements' : 'Selected filing excerpts';
    find('paper-unit').textContent = archived && evidence.length && evidence.every(fact => fact.unit === 'USD') ? 'USD' : '';
    find('paper-folio').textContent = issuer.symbol || filing.form;
    find('ledger-empty').hidden = evidence.length > 0;
    find('record-source').textContent = archived || data.mode === 'archived-document' ? 'Filed snapshot' : 'SEC EDGAR';
    const readingRows = reading ? renderSourcePages(data, evidence) : hasContext ? renderExcerptPages(data, evidence) : [];
    for (const [position, finding] of evidence.entries()) {
      const isFact = archived || Boolean(reading && finding.row);
      const figure = isFact ? displayFact(finding) : excerptText(finding);
      if (!reading && !hasContext) {
        const row = element('section', undefined, 'sheet-row');
        row.tabIndex = -1;
        row.dataset.kind = archived ? 'fact' : 'excerpt';
        row.id = 'filing-finding-' + (position + 1);
        const text = element('p');
        text.append(element('span', archived ? exactFact(finding) : figure, 'source-mark'));
        row.append(element('h3', finding.label), text);
        const locator = archived
          ? (finding.end && 'Period ended ' + filingDate(finding.end))
          : finding.section;
        if (locator) row.append(element('span', locator, 'source-location'));
        sheet.append(row);
      }
      const item = element('li');
      const button = element('button');
      button.type = 'button';
      button.setAttribute('aria-controls', 'filing-finding-' + (position + 1));
      const clue = element('span', isFact ? figure : reading ? 'p. ' + finding.page.page : String(position + 1).padStart(2, '0'), 'ledger-value');
      const name = element('span', undefined, 'ledger-description');
      name.append(element('span', finding.label, 'ledger-label'));
      if (reading) name.append(element('span', isFact ? 'Filing p. ' + finding.page.page : finding.text, 'ledger-excerpt'));
      else if (!archived) name.append(element('span', finding.section || finding.text, 'ledger-excerpt'));
      const arrow = element('span', '↗', 'ledger-arrow');
      arrow.setAttribute('aria-hidden', 'true');
      button.append(clue, name, arrow);
      button.addEventListener('click', () => locateEvidence(position, false));
      item.append(button);
      index.append(item);
    }
    rows = reading || hasContext ? readingRows : [...sheet.children];
    guideView.load(evidence, filing, scanner);
    if (!rows.length && !reading) {
      const empty = element('p', 'No matching excerpts were found. ', 'no-excerpts');
      const url = secLink(filing.sourceUrl);
      if (url) {
        const original = element('a', 'Read the full filing on SEC EDGAR ↗');
        original.href = url;
        original.target = '_blank';
        original.rel = 'noopener noreferrer';
        empty.append(original);
      }
      sheet.append(empty);
    }
    find('scan-symbol').textContent = issuer.symbol || filing.form;
    find('scan-title').textContent = issuer.name + ' · ' + filing.form;
    find('finding-count').textContent = String(rows.length).padStart(2, '0');
    find('scan-detail').textContent = reading ? readingRows.length + ' findings · ' + data.reading.pages.length + ' source pages' : archived
      ? 'Archived facts from the filed report'
      : number.format(data.wordCount || 0) + ' words scanned';
    setup.hidden = true;
    workspace.hidden = false;
    paper.scrollTop = 0;
    window.scrollTo(0, 0);
    const controls = find('reading-controls');
    if (controls && document.activeElement?.closest('#setup')) controls.focus({ preventScroll: true });
    if (rows.length) activateRow(0, false);
  }

  function prepareCanvas(surface, ctx) {
    const width = surface.clientWidth;
    const height = surface.clientHeight;
    if (!ctx || !width || !height) return false;
    const density = Math.min(window.devicePixelRatio || 1, surface === canvas ? 1.5 : 3);
    const w = Math.round(width * density);
    const h = Math.round(height * density);
    if (surface.width !== w || surface.height !== h) {
      surface.width = w;
      surface.height = h;
    }
    ctx.setTransform(w / width, 0, 0, h / height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    return true;
  }

  function drawCoverVehicle() {
    const model = find('cover-model');
    const surface = find('folio-vehicle');
    if (model.dataset.scanner !== scanner) {
      model.dataset.scanner = scanner;
      model.hidden = true;
      surface.hidden = false;
      model.onload = () => { model.hidden = false; surface.hidden = true; };
      model.src = find(scanner + '-render').src;
    }
    const ctx = surface.getContext('2d');
    if (!prepareCanvas(surface, ctx)) return;
    const width = surface.clientWidth;
    const vehicle = { x: width * .50, y: surface.clientHeight * .46, h: 2.45, v: 0 };
    const style = { S: width / (scanner === 'drone' ? 89 : 98), cc: [199, 209, 212], nocone: true, state: 'rest' };
    if (scanner === 'drone') window.AnalyzerDrone?.(ctx, vehicle, 0, style);
    else window.AnalyzerSaucer?.(ctx, vehicle, 0, style);
  }

  function drawSymbols() {
    drawCoverVehicle();
    for (const kind of ['drone', 'saucer']) {
      const surface = find(kind + '-symbol');
      const ctx = surface.getContext('2d');
      if (!prepareCanvas(surface, ctx)) continue;
      const vehicle = { x: surface.clientWidth / 2, y: surface.clientHeight / 2, h: -.48, v: 0 };
      const style = { S: kind === 'drone' ? .77 : .72, cc: [228,235,244], nocone: true, state: 'rest' };
      if (kind === 'drone') window.AnalyzerDrone?.(ctx, vehicle, 0, style);
      else window.AnalyzerSaucer?.(ctx, vehicle, 0, style);
    }
  }

  const transport = find('scan-transport');
  const transportLabels = { playing: 'Pause scan', paused: 'Resume scan', complete: 'Replay scan' };

  function updateTransport(state) {
    transport.hidden = workspace.hidden || !motion || !rows.length;
    transport.dataset.state = state;
    guideView.playback(state);
    transport.title = transportLabels[state];
    transport.setAttribute('aria-label', transportLabels[state]);
  }

  const guideView = window.createFilingNavigator({
    go: position => locateEvidence(position, false),
    showDetail: expanded => expanded ? flight.hold('details') : flight.release('details'),
    displayFact, exactFact, excerptText, filingDate, secLink,
  });
  const flight = window.FilingScanMotion({
    canvas, context, paper, workspace, index, count: find('finding-count'),
    progress: find('scan-progress'), activity: find('scan-activity'), skip: find('scan-skip'),
    prepareCanvas, selectRow: activateRow, getScanner: () => scanner,
    onPlaybackChange: updateTransport, onProgress: guideView.progress,
  });

  function stop() {
    if (flight.active) flight.finish();
  }

  function play() {
    const depth = document.querySelector('[name="depth"]:checked')?.value;
    flight.start(rows, motion, depth);
  }

  function setMotion(value) {
    motion = value;
    motionButton.setAttribute('aria-pressed', String(value));
    motionButton.textContent = value ? 'Motion on' : 'Motion off';
    replay.disabled = !value || !rows.length;
    if (!value) stop();
    updateTransport(flight.state);
  }

  // A new edit invalidates the prior search and any in-flight scan before
  // the next submit. The reading already open underneath stays intact.
  query.addEventListener('input', () => {
    pendingLibraryAction++;
    currentRequest?.abort();
    currentRequest = null;
    clearIssuerSelection();
    announce(query.value.trim() ? 'Search to choose a filing.' : 'Choose a company or search by ticker.', 'Standby');
  });
  searchForm.addEventListener('submit', event => {
    event.preventDefault();
    void findIssuer(query.value);
  });
  for (const button of document.querySelectorAll('[data-company]')) {
    button.addEventListener('click', () => {
      query.value = button.dataset.company;
      if (button.dataset.company === 'PLTR' && !sourceBundle) void openFeaturedReading();
      else void findIssuer(query.value);
    });
  }
  for (const button of find('form-guide').querySelectorAll('button')) {
    button.addEventListener('click', () => {
      guideForm = button.dataset.guide;
      showCover();
    });
  }
  for (const choice of document.querySelectorAll('[name="scanner"]')) {
    choice.addEventListener('change', () => {
      scanner = choice.value;
      drawCoverVehicle();
    });
  }
  form.addEventListener('change', () => { void showFilings(); });
  filingChoice.addEventListener('change', () => {
    pendingLibraryAction++;
    currentRequest?.abort();
    syncScanButton();
    announce('Choose a filing to scan.', 'Ready');
  });
  scan.addEventListener('click', () => { void scanFiling(); });
  transport.addEventListener('click', () => {
    if (find('detail-toggle').getAttribute('aria-expanded') === 'true') {
      guideView.collapse();
      if (flight.active) {
        flight.release('manual');
        return;
      }
    }
    if (!flight.active) play();
    else if (flight.state === 'playing') flight.hold('manual');
    else flight.release('manual');
  });
  replay.addEventListener('click', () => {
    if (inspector.open) inspector.close();
    play();
  });
  find('scan-skip')?.addEventListener('click', () => {
    stop();
    readBrief.focus({ preventScroll: true });
  });
  function openBrief() {
    guideView.collapse();
    if (find('scan-inspector').open) find('scan-inspector').close();
    stop();
    briefTitle.focus({ preventScroll: true });
    brief.scrollIntoView({ block: 'start', behavior: motion ? 'smooth' : 'instant' });
  }
  readBrief.addEventListener('click', openBrief);
  find('open-brief').addEventListener('click', openBrief);
  motionButton.addEventListener('click', () => { setMotion(!motion); });
  const inspector = find('scan-inspector');
  const controls = find('reading-controls');
  controls?.addEventListener('click', () => {
    inspector.showModal();
    controls.setAttribute('aria-expanded', 'true');
  });
  inspector.addEventListener('close', () => controls?.setAttribute('aria-expanded', 'false'));
  find('close-inspector').addEventListener('click', () => inspector.close());
  inspector.addEventListener('click', event => {
    if (event.target !== inspector) return;
    const bounds = inspector.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) inspector.close();
  });
  const size = find('reading-size');
  size.addEventListener('click', () => {
    const larger = workspace.classList.toggle('larger-type');
    size.setAttribute('aria-pressed', String(larger));
    flight.resized();
    inspector.close();
  });
  find('brief-change').addEventListener('click', () => find('change-filing').click());
  find('print-brief').addEventListener('click', () => { window.print(); });
  reducedMotion.addEventListener('change', event => { setMotion(!event.matches); });
  find('change-filing').addEventListener('click', openLibrary);
  find('open-library').addEventListener('click', openLibrary);
  find('retry-reading').addEventListener('click', openFeaturedReading);
  // A populated search input consumes Escape before the dialog can close.
  query.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || !setup.open) return;
    event.preventDefault();
    setup.close();
  });
  find('close-setup').addEventListener('click', () => setup.close());
  window.addEventListener('hashchange', () => {
    if (location.hash === '#library' && !workspace.hidden) openLibrary();
    else if (setup.open && location.hash !== '#library') setup.close();
  });
  setup.addEventListener('close', () => {
    if (setup.open) return; // A queued close must not cancel a newly opened library.
    if (location.hash === '#library') history.replaceState(history.state, '', location.pathname + location.search);
    pendingLibraryAction++;
    currentRequest?.abort();
    setup.hidden = true;
    if (workspace.hidden && featuredReading) void openFeaturedReading();
    if (!workspace.hidden && !find('scan-inspector').open) find('open-library').focus({ preventScroll: true });
  });
  find('site-navigation').addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      find('site-navigation').open = false;
      find('site-navigation').querySelector('summary').focus();
    }
  });
  document.addEventListener('click', event => {
    if (!find('site-navigation').contains(event.target)) find('site-navigation').open = false;
  });
  for (const dialog of [setup, inspector, find('citation-dialog')]) {
    // Each native dialog owns its suspension. Closing one cannot restart a
    // manually paused scan, or a scan in another still-open dialog.
    new MutationObserver(() => {
      if (dialog.open) flight.hold(dialog.id);
      else flight.release(dialog.id);
    }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flight.hold('visibility');
    else flight.release('visibility');
  });
  function readAtOwnPace(event) {
    if (!flight.active) return;
    if (event.type === 'keydown' && !['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(event.key)) return;
    flight.hold('manual');
    flight.clearOverlay();
  }
  for (const event of ['wheel', 'touchmove', 'keydown']) {
    paper.addEventListener(event, readAtOwnPace, { passive: true });
  }
  paper.addEventListener('scroll', () => {
    if (flight.active && flight.state === 'paused') flight.clearOverlay();
  }, { passive: true });
  const observer = new ResizeObserver(() => {
    drawSymbols();
    flight.resized();
  });
  observer.observe(canvas);
  observer.observe(find('drone-symbol'));
  observer.observe(find('folio-vehicle'));
  drawSymbols();
  setMotion(motion);
  void openFeaturedReading();
})();
