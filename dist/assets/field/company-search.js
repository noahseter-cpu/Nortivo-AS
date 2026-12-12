(() => {
  const masthead = document.querySelector('.company-site-header');
  if (masthead) {
    const syncMasthead = () => masthead.classList.toggle('at-opening', window.scrollY <= 8);
    window.addEventListener('scroll', syncMasthead, { passive: true });
    window.addEventListener('pageshow', syncMasthead);
    syncMasthead();
  }

  const dialog = document.querySelector('.company-search');
  const trigger = document.querySelector('.company-search-trigger');
  if (!dialog?.showModal || !trigger) return;

  const input = dialog.querySelector('input');
  const close = dialog.querySelector('.company-search__close');
  const results = dialog.querySelector('.company-search__results');
  const status = dialog.querySelector('.company-search__status');
  const title = dialog.querySelector('label');
  const hints = dialog.querySelector('.company-search__keys');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const indexPath = '/market-edition/assets/search-index.js';
  const groups = {
    Nortivo: ['Nortivo', 'Nortivo'],
    Companies: ['Companies', 'Selskaper'],
    Dashboards: ['Dashboards', 'Oversikter'],
    'Close notes': ['Close notes', 'Markedsnotater'],
    Reports: ['Reports', 'Rapporter'],
    Pages: ['Pages', 'Sider'],
  };
  const quick = [
    ['support/', 'Customer support', 'Kundestøtte', 'help email ticket track sak hjelp', true],
    ['contact/', 'Contact Nortivo', 'Kontakt Nortivo', 'new enquiry project kontakt henvendelse', true],
    ['services/', 'Nortivo services', 'Tjenester fra Nortivo', 'systems guides trading bots tjenester', true],
    ['live-markets/', 'Live Markets', 'Live markeder', 'stocks charts prices priser aksjer'],
    ['research/', 'Research Library', 'Analysebibliotek', 'reports PDFs marked analyse'],
    ['tools-map/', 'Tools and simulators', 'Verktøy og simulatorer', 'calculator lab replay simulering'],
    ['analyzer/', 'Filing Analyzer', 'Analyse av selskapsrapporter', 'filing analyzer SEC EDGAR 10-K 10-Q filings regnskap årsrapport selskapsanalyse'],
    ['forum/', 'Nortivo Forum', 'Nortivo-forum', 'community thread reply discussion diskusjon innlegg tråd svar'],
    ['report-2026/', '2026 trading report', 'Handelsrapport 2026', 'drawdown performance result avkastning', true],
    ['privacy/', 'Privacy', 'Personvern', 'data information cookies opplysninger', true],
    ['about/', 'About Nortivo', 'Om Nortivo', 'company founder grunnlegger', true],
    ['products/', 'Products', 'Produkter', 'simulator arc portfolio', true],
    ['studio/', 'Project archive', 'Prosjektarkiv', 'Arc Lune web design', true],
  ];
  const normalize = value => value.toLowerCase().normalize('NFKD').replace(/\p{Mark}/gu, '').trim();
  let catalogue = null;
  let indexState = 'idle';
  let current = -1;
  let rows = [];
  let glide = null;
  let restoreFocus = null;
  let locale;

  const L = (en, nb) => locale === 'nb' ? nb : en;
  function setLanguage() {
    locale = document.documentElement.lang === 'nb' ? 'nb' : 'en';
    trigger.querySelector('span').textContent = L('Search', 'Søk');
    trigger.setAttribute('aria-label', L('Search Nortivo', 'Søk på Nortivo'));
    title.textContent = L('Search Nortivo', 'Søk på Nortivo');
    close.setAttribute('aria-label', L('Close search', 'Lukk søk'));
    input.placeholder = L('Search companies, tools or pages', 'Søk etter selskaper, verktøy eller sider');
    hints.textContent = L('↑ ↓ to move · Enter to open', '↑ ↓ for å bla · Enter for å åpne');
    if (dialog.open) render();
  }

  function makeEntry(group, label, meta, href, keywords = '') {
    return {group, label, meta, href, name:normalize(label), code:normalize(meta), haystack:normalize(label + ' ' + meta + ' ' + keywords)};
  }

  function readIndex() {
    // The imported index holds only visitor-facing routes. Use its titles and
    // destinations directly to keep company and archive results in sync.
    const data = window.ANDRA_SEARCH;
    if (!Array.isArray(data)) return false;
    catalogue = [];
    for (const item of data) {
      if (!item || !Object.hasOwn(groups,item.g) || item.g === 'Nortivo' || typeof item.t !== 'string'
        || typeof item.u !== 'string' || !/^[a-z0-9-]+\/[a-z0-9_/.#-]*$/i.test(item.u)
        || item.u.split('/').some(segment=>segment.startsWith('.'))
        || /^(contact|privacy)\/$/.test(item.u)) continue;
      catalogue.push(makeEntry(item.g,item.t,typeof item.m === 'string' ? item.m : '', '/' + item.u,typeof item.k === 'string' ? item.k : ''));
    }
    return true;
  }

  function loadIndex() {
    if (indexState === 'loading' || indexState === 'ready') return;
    if (readIndex()) { indexState = 'ready'; return; }
    indexState = 'loading';
    const script = document.createElement('script');
    script.src = indexPath;
    const complete = success => {
      indexState = success && readIndex() ? 'ready' : 'error';
      script.remove();
      if (dialog.open) render();
    };
    script.addEventListener('load', () => complete(true), {once:true});
    script.addEventListener('error', () => complete(false), {once:true});
    document.head.append(script);
  }

  function search() {
    const value = normalize(input.value.slice(0,100));
    const local = quick.map(([path,en,nb,terms,localized]) =>
      makeEntry('Nortivo',L(en,nb),'','/' + (localized ? locale + '/' : '') + path,terms));
    if (!value) return [...local.slice(0,5), ...(catalogue?.filter(item => item.group === 'Companies').slice(0,4) || [])];
    const terms = value.split(/\s+/);
    const best = [];
    for (const item of [...local, ...(catalogue || [])]) {
      if (!terms.every(term=>item.haystack.includes(term))) continue;
      const score = item.code === value ? 10 : item.name === value ? 9
        : item.name.startsWith(value) ? 8 : item.name.includes(value) ? 7
        : item.code.startsWith(value) ? 6 : 3;
      best.push({item,score});
    }
    return best.sort((left,right)=>right.score-left.score).slice(0,16).map(({item})=>item);
  }

  function select(index, {pointer = false, scroll = false} = {}) {
    if (!rows.length) return;
    const next = (index + rows.length) % rows.length;
    if (current === next) return;
    const previous = rows[current];
    if (previous) previous.setAttribute('aria-selected','false');
    current = next;
    const row = rows[next];
    row.setAttribute('aria-selected','true');
    input.setAttribute('aria-activedescendant',row.id);
    glide.dataset.animate = String(pointer && Boolean(previous) && !motion.matches);
    glide.style.transform = 'translateY(' + row.offsetTop + 'px)';
    if (scroll) row.scrollIntoView({block:'nearest'});
  }

  function render() {
    const entries = search();
    const fragment = document.createDocumentFragment();
    const grouped = new Map();
    rows = [];
    current = -1;
    input.removeAttribute('aria-activedescendant');
    glide = document.createElement('div');
    glide.className = 'company-search__glide';
    glide.setAttribute('aria-hidden','true');
    if (entries.length) fragment.append(glide);
    for (const entry of entries) {
      let group = grouped.get(entry.group);
      if (!group) {
        group = document.createElement('div');
        group.setAttribute('role','group');
        const name = L(...groups[entry.group]);
        group.setAttribute('aria-label',name);
        const legend = document.createElement('div');
        legend.className = 'company-search__group';
        legend.setAttribute('aria-hidden','true');
        legend.textContent = name;
        group.append(legend);
        grouped.set(entry.group,group);
        fragment.append(group);
      }
      const row = document.createElement('a');
      row.id = 'company-search-result-' + rows.length;
      row.className = 'company-search__option';
      row.href = entry.href;
      row.tabIndex = -1;
      row.setAttribute('role','option');
      row.setAttribute('aria-selected','false');
      const label = document.createElement('strong');
      label.textContent = entry.label;
      row.append(label);
      if (entry.meta) {
        const meta = document.createElement('span');
        meta.textContent = entry.meta;
        row.append(meta);
      }
      group.append(row);
      rows.push(row);
    }
    results.replaceChildren(fragment);
    rows = [...results.querySelectorAll('[role=option]')];
    input.setAttribute('aria-expanded',String(rows.length > 0));
    results.scrollTop = 0;
    select(0);
    status.textContent = indexState === 'loading'
      ? L('Loading company and research results…','Laster selskaper og analyser…')
      : indexState === 'error'
        ? L('The archive is unavailable. Reopen search to try again.','Arkivet er utilgjengelig. Åpne søk på nytt for å prøve igjen.')
        : !rows.length ? L('No matches. Try a company name, ticker or page.','Ingen treff. Prøv et selskapsnavn, en ticker eller en side.')
        : '';
    status.classList.toggle('company-search__status--empty',status.textContent === '');
  }

  function open(pointer) {
    if (dialog.open) return;
    restoreFocus = document.activeElement;
    dialog.dataset.motion = pointer ? 'pointer' : 'instant';
    input.value = '';
    dialog.showModal();
    loadIndex();
    setLanguage();
    input.focus({preventScroll:true});
  }

  trigger.hidden = false;
  setLanguage();
  trigger.addEventListener('click',event=>open(event.detail > 0));
  close.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('keydown',event=>{
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    dialog.close();
  });
  dialog.addEventListener('close',()=>{
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
    if (restoreFocus?.isConnected) restoreFocus.focus({preventScroll:true});
  });
  dialog.addEventListener('click',event=>{ if (event.target === dialog) dialog.close(); });
  results.addEventListener('click',event=>{ if (event.target.closest('a')) dialog.close(); });
  results.addEventListener('pointerover',event=>{
    if (event.pointerType !== 'mouse') return;
    const index = rows.indexOf(event.target.closest('[role=option]'));
    if (index >= 0) select(index,{pointer:true});
  });
  input.addEventListener('input',render);
  input.addEventListener('keydown',event=>{
    if (event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      select(current + (event.key === 'ArrowDown' ? 1 : -1),{scroll:true});
    } else if (event.key === 'Enter' && rows[current]) {
      event.preventDefault();
      rows[current].click();
    }
  });
  document.addEventListener('nortivo:language',setLanguage);
  document.addEventListener('keydown',event=>{
    if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || dialog.open
      || event.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false])')) return;
    const shortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k';
    if (!shortcut && (event.key !== '/' || event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    open(false);
  });
})();
