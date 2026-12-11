/* Browser-local presentation and report drafting. No network or storage calls. */
(() => {
  'use strict';
  const tr = (en, nb) => document.documentElement.lang === 'nb' ? nb : en;
  document.body.classList.add('ks-enhanced');
  const korvntMarketing = document.body.dataset.surface === 'korvnt';
  const hedgeMasthead = document.querySelector('.hf-masthead');
  const menuScope = hedgeMasthead || document.body;
  if (hedgeMasthead) hedgeMasthead.classList.add('ks-enhanced');
  const contextAnchors = new Set(['terminal','services','datasets','needs','enquiry','track','support','about','framework','controls','privacy','enquiry-privacy','report',
    'service-cybersecurity','service-website-security','service-account-security','service-website-design','service-asset-recovery']);
  const languageLinks = korvntMarketing ? [...document.querySelectorAll('.ks-languages a')].map(link => [link, link.getAttribute('href').split('#')[0].split('?')[0]]) : [];
  function languageContext() {
    const anchor = location.hash.slice(1);
    for (const [link, base] of languageLinks) link.setAttribute('href', base + (contextAnchors.has(anchor) ? '#' + anchor : ''));
  }
  function reveal(fragment, scroll, focus = false) {
    const target=document.getElementById(fragment.replace(/^#/, ''));
    if (!target) return;
    for (let item=target;item;item=item.parentElement) {
      if (item.tagName==='DETAILS') item.open=true;
    }
    if (scroll) target.scrollIntoView({block:'start'});
    if (focus && korvntMarketing) {
      const destination = target.tagName === 'DETAILS' ? target.querySelector('summary') : target.querySelector('h1,h2,h3') || target;
      if (destination && !destination.matches('a,button,input,select,textarea,summary,[tabindex]')) destination.setAttribute('tabindex','-1');
      destination?.focus({preventScroll:true});
    }
  }
  document.addEventListener('click',event=>{
    const link=event.target.closest('a[href^="#"]');
    if(link && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey)reveal(link.hash,false,!link.hasAttribute('data-service-kind'));
  });
  window.addEventListener('hashchange',()=>{reveal(location.hash,true,true);languageContext();});
  languageContext();
  if(document.body.hasAttribute('data-open-report') && !location.hash)reveal('report',true);
  else if(location.hash)reveal(location.hash,true);
  const menu = document.querySelector('.menu-toggle');
  const navigation = document.getElementById('navigation');
  if (korvntMarketing || hedgeMasthead) {
    const header = document.querySelector('.ks-header');
    if (header) {
      const syncHeader = () => {
        const solid = String(window.scrollY > 8);
        if (header.dataset.solid !== solid) header.dataset.solid = solid;
      };
      syncHeader();
      window.addEventListener('scroll', syncHeader, { passive: true });
      window.addEventListener('pageshow', syncHeader);
    }

    const dialog = document.getElementById('ks-menu');
    if (menu && typeof dialog?.showModal === 'function') {
      const close = dialog.querySelector('[data-ks-menu-close]');
      function closeMenu(restoreFocus = false) {
        if (!dialog.open) return;
        menu.setAttribute('aria-expanded', 'false');
        dialog.close();
        if (restoreFocus) menu.focus({ preventScroll: true });
      }
      function openMenu(keyboard) {
        if (dialog.open) return;
        dialog.showModal();
        menu.setAttribute('aria-expanded', 'true');
        (keyboard ? navigation?.querySelector('a') : close)?.focus({ preventScroll: true });
      }

      menu.addEventListener('click', event => openMenu(event.detail === 0));
      menu.addEventListener('keydown', event => {
        if (event.key !== 'ArrowDown') return;
        event.preventDefault();
        openMenu(true);
      });
      close?.addEventListener('click', () => closeMenu(true));
      dialog.addEventListener('cancel', event => {
        event.preventDefault();
        closeMenu(true);
      });
      dialog.addEventListener('close', () => menu.setAttribute('aria-expanded', 'false'));
      dialog.addEventListener('click', event => {
        if (event.target.closest('a[href]')) closeMenu();
      });
      dialog.addEventListener('keydown', event => {
        if (event.key !== 'Tab') return;
        const controls = dialog.querySelectorAll('a[href],button');
        const first = controls[0], last = controls[controls.length - 1];
        if (document.activeElement !== (event.shiftKey ? first : last)) return;
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus({ preventScroll: true });
      });
      window.addEventListener('pagehide', () => closeMenu());
      menuScope.classList.add('ks-menu-ready');
    }
    if (hedgeMasthead && header && 'ResizeObserver' in window) {
      const sizeHeader = () => document.body.style.setProperty('--hf-masthead', Math.ceil(header.getBoundingClientRect().height) + 'px');
      sizeHeader();
      new ResizeObserver(sizeHeader).observe(header);
    }
  } else {
    function setLegacyMenu(expanded) {
      menu?.setAttribute('aria-expanded', String(expanded));
      navigation?.classList.toggle('is-open', expanded);
    }
    menu?.addEventListener('click', () => setLegacyMenu(menu.getAttribute('aria-expanded') !== 'true'));
    navigation?.addEventListener('click', event => {
      if (event.target.closest('a')) setLegacyMenu(false);
    });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || menu?.getAttribute('aria-expanded') !== 'true') return;
      setLegacyMenu(false);
      menu.focus();
    });
  }

  if (korvntMarketing && 'IntersectionObserver' in window) {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const hero = document.querySelector('.ks-hero');
    if (!motion.matches && !location.hash && window.scrollY <= 8) hero?.classList.add('ks-launch');
    document.querySelectorAll('[data-korvnt-particles]').forEach(canvas => animateSignal(canvas, motion));

    // Each chapter settles once, without hiding links ahead of its arrival.
    const chapters = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        chapters.unobserve(target);
        if (motion.matches || target.contains(document.activeElement) || target.closest('section')?.matches(':target, :has(:target)')) continue;
        target.animate([
          { opacity: .84, transform: 'translateY(9px)' },
          { opacity: 1, transform: 'none' }
        ], { duration: 450, easing: 'cubic-bezier(.2,.8,.2,1)' });
      }
    }, { threshold: .2 });
    const fallbackChapters = window.CSS?.supports('animation-timeline: view()')
      ? '.ks-enquiry-grid'
      : '.ks-data-service-inner, .ks-index, .ks-terminal-spread, .ks-enquiry-grid';
    document.querySelectorAll(fallbackChapters).forEach(chapter => chapters.observe(chapter));
  }

  function animateSignal(canvas, motion) {
    if (!('ResizeObserver' in window) || !('Path2D' in window)) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const scene = canvas.dataset.korvntParticles;
    const dialog = document.getElementById('ks-menu');
    const hero = scene === 'hero';
    // Angled traces echo the aperture mark and carry short moving light pulses.
    const layout = [
      [.08, .17, .31, 1], [.16, .66, .23, 1], [.38, .08, .33, 1],
      [.93, .28, .26, -1], [.90, .47, .32, -1], [.58, .68, .18, 1],
      [.32, .88, .25, -1], [.84, .81, .20, -1], [.97, .61, .17, -1]
    ];
    const solid = [];
    let width = 0, height = 0, lines = [], active = false, frame = 0, lastFrame = 0, elapsed = 0;

    const canPaint = () => active && !document.hidden && !motion.matches && !dialog?.open;

    function schedule() {
      if (canPaint() && !frame) frame = requestAnimationFrame(paint);
    }

    function update() {
      if (!canPaint()) {
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        lastFrame = 0;
      }
      if (motion.matches && width) context.clearRect(0, 0, width, height);
      schedule();
    }

    function resize() {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      if (!width || !height) return;
      const scale = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(850000 / (width * height)));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);

      const narrow = width <= 900;
      const areaWidth = width * (hero ? (narrow ? .98 : .61) : (narrow ? .54 : .39));
      const left = hero ? width - areaWidth : scene === 'data' ? width - areaWidth : 0;
      const top = height * (hero && narrow ? .48 : .06);
      const areaHeight = height - top;
      lines = layout.slice(0, hero ? layout.length : 5).map(([x, y, fraction, direction], index) => {
        const startX = left + x * areaWidth;
        const startY = top + y * areaHeight;
        const run = Math.max(36, fraction * areaWidth);
        const bend = Math.min(run * .34, areaHeight * .17);
        const stepY = index % 2 ? -bend : bend;
        const path = new Path2D();
        path.moveTo(startX, startY);
        path.lineTo(startX + direction * (run * .40), startY);
        path.lineTo(startX + direction * (run * .40 + bend), startY + stepY);
        path.lineTo(startX + direction * run, startY + stepY);
        const length = run - bend + Math.SQRT2 * bend;
        const pulse = Math.min(31, length * .22);
        return { path, dash: [pulse, length + pulse * 2] };
      });
      schedule();
    }

    function paint(now) {
      frame = 0;
      if (!canPaint()) {
        lastFrame = 0;
        return;
      }
      if (lines.length && now - lastFrame >= 33) {
        elapsed += lastFrame ? Math.min(.07, (now - lastFrame) / 1000) : 0;
        lastFrame = now;
        context.clearRect(0, 0, width, height);
        context.lineWidth = 1;
        for (const [index, {path, dash}] of lines.entries()) {
          context.setLineDash(solid);
          context.strokeStyle = '#acb8bb';
          context.globalAlpha = hero ? .22 : .15;
          context.stroke(path);

          const [pulse, distance] = dash;
          const offset = (elapsed * (.18 + index % 4 * .025) + index * .29) % 1;
          context.setLineDash(dash);
          context.lineDashOffset = pulse - distance * offset;
          context.strokeStyle = index % 3 === 0 ? '#d6e3df' : '#d9b689';
          context.globalAlpha = (hero ? .79 : .55) * Math.sin(Math.PI * offset);
          context.stroke(path);
        }
      }
      schedule();
    }

    new ResizeObserver(resize).observe(canvas);
    new IntersectionObserver(([entry]) => {
      active = entry.isIntersecting;
      update();
    }, { threshold: .02 }).observe(canvas);
    document.addEventListener('visibilitychange', update);
    dialog?.addEventListener('close', update);
    motion.addEventListener('change', update);
  }

  const form = document.getElementById('report-form');
  if (!form) return;
  const error = document.getElementById('form-error');
  const result = document.getElementById('draft-result');
  const output = document.getElementById('draft-output');
  const notice = document.getElementById('redaction-notice');
  const download = document.getElementById('download-draft');
  let draft = '';

  const redact = (value) => String(value)
    .replace(/-----BEGIN [^-\n]*PRIVATE KEY-----[\s\S]*?-----END [^-\n]*PRIVATE KEY-----/gi, '[REDACTED PRIVATE KEY]')
    .replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '[REDACTED AUTHORIZATION]')
    .replace(/\b(?:sk_(?:live|test)_[A-Za-z0-9]+|sk-proj-[A-Za-z0-9_-]+|gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+|AKIA[A-Z0-9]{16})\b/g, '[REDACTED TOKEN]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[REDACTED TOKEN]')
    .replace(/\b(authorization|cookie|set-cookie)\s*:\s*[^\r\n]+/gi, '$1: [REDACTED]')
    .replace(/\b(password|passwd|secret|api[-_ ]?key|access[-_ ]?token|refresh[-_ ]?token|session[-_ ]?(?:id|token))\s*[:=]\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s&,;]+)/gi, '$1=[REDACTED]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED EMAIL]')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim();

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    error.hidden = true;
    result.hidden = true;
    draft = '';
    const required = ['report-title', 'report-path', 'report-summary', 'report-steps'];
    for (const id of required) document.getElementById(id).removeAttribute('aria-invalid');
    const missing = required.find((id) => !document.getElementById(id).value.trim());
    if (missing) {
      const input = document.getElementById(missing);
      input.setAttribute('aria-invalid', 'true');
      error.textContent = tr('Complete the required fields before generating your local draft.', 'Fyll ut de påkrevde feltene for å lage utkastet.');
      error.hidden = false;
      input.focus();
      return;
    }
    const data = new FormData(form);
    const sections = [
      [tr('Issue', 'Tittel'), String(data.get('title')).slice(0, 160)],
      [tr('Affected page or operation', 'Berørt side eller funksjon'), String(data.get('path')).slice(0, 500).replace(/[?#][\s\S]*$/, '')],
      [tr('Description', 'Beskrivelse'), String(data.get('summary')).slice(0, 4000)],
      [tr('Context and expected behavior', 'Kontekst og forventet atferd'), String(data.get('steps')).slice(0, 6000)],
      [tr('Potential impact', 'Mulig konsekvens'), String(data.get('impact') || '').slice(0, 2000)]
    ];
    let changed = false;
    const rendered = sections.map(([label, value]) => {
      const cleaned = redact(value);
      if (cleaned !== value.trim()) changed = true;
      return `${label}\n${cleaned || tr('(Not provided)', '(Ikke oppgitt)')}\n`;
    });
    if (String(data.get('path')).includes('?') || String(data.get('path')).includes('#')) changed = true;
    draft = [tr('NORTIVO SECURITY — LOCAL REPORT DRAFT', 'NORTIVO SECURITY — LOKALT RAPPORTUTKAST'), tr('Not submitted. Review all content before sharing.', 'Ikke innsendt. Gå gjennom alt før du deler.'), '', ...rendered, tr('This draft was prepared on this device.', 'Utkastet ble laget på denne enheten.')].join('\n');
    output.textContent = draft;
    notice.textContent = changed
      ? tr('Common sensitive patterns or URL parameters were removed. Review the draft before sharing.', 'Vanlige sensitive mønstre eller URL-parametere ble fjernet. Se gjennom utkastet før du deler.')
      : tr('Review each line for sensitive information before sharing.', 'Les gjennom hver linje og se etter sensitive opplysninger før du deler.');
    result.hidden = false;
    output.focus();
  });

  form.addEventListener('input', () => {
    draft = '';
    result.hidden = true;
    output.textContent = '';
  });
  form.addEventListener('reset', () => {
    draft = '';
    output.textContent = '';
    notice.textContent = '';
    result.hidden = true;
    error.hidden = true;
    form.querySelectorAll('[aria-invalid]').forEach((element) => element.removeAttribute('aria-invalid'));
  });

  download.addEventListener('click', () => {
    if (!draft) return;
    const blob = new Blob([draft], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Nortivo-security-report-draft.txt';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  // The static form is inert until local-only submit handling is installed.
  const fields = document.getElementById('report-fields');
  if (fields) fields.disabled = false;
})();
