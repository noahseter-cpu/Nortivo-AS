/* Browser-local presentation and report drafting. No network or storage calls. */
(() => {
  'use strict';
  const tr = (en, nb) => document.documentElement.lang === 'nb' ? nb : en;
  document.body.classList.add('ks-enhanced');
  const korvntMarketing = document.body.dataset.surface === 'korvnt';
  const hedgeMasthead = document.querySelector('.hf-masthead');
  const menuScope = hedgeMasthead || document.body;
  if (hedgeMasthead) hedgeMasthead.classList.add('ks-enhanced');
  const contextAnchors = new Set(['overview','terminal','services','datasets','needs','enquiry','track','support','about','framework','controls','privacy','enquiry-privacy','report',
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

  // One selected report drives every plot in a group. Arrow keys, Home/End
  // and touch dragging are provided by native range controls.
  if ('ResizeObserver' in window) {
    document.querySelectorAll('[data-ks-dates]').forEach(exploreReports);
  }
  function exploreReports(group) {
    const dates = group.dataset.ksDates.split(',');
    const last = dates.length - 1;
    const hourly = group.hasAttribute('data-ks-hours');
    const locale = tr('en-GB', 'nb-NO');
    const clock = group.querySelector('time');
    const stamp = new Intl.DateTimeFormat(locale, {
      timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric',
      ...(hourly ? { hour: '2-digit', minute: '2-digit' } : {})
    });
    const short = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', day: 'numeric', month: 'short' });
    const labels = dates.map(date => stamp.format(new Date(date)) + (hourly ? ' UTC' : ''));
    const scale = hourly ? dates.length + ' h · UTC' : [dates[0], dates[last]].map(day => short.format(new Date(day))).join('   ↔   ');
    const format = new Intl.NumberFormat(locale, {
      minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: hourly ? 'auto' : 'exceptZero'
    });
    const percent = new Intl.NumberFormat(locale, {
      style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero'
    });
    let pinned = last;
    const plots = [...group.querySelectorAll('canvas[data-ks-series]')].map(canvas => {
      const values = canvas.dataset.ksSeries.split(',').map(Number);
      const prior = canvas.dataset.ksPrior?.split(',').map(Number);
      const comparison = group.querySelector('.ks-comparison');
      const caption = canvas.closest('figure').querySelector('figcaption');
      const name = caption.firstChild.textContent.trim();
      const reading = caption.querySelector('b');
      const control = document.createElement('input');
      control.type = 'range';
      control.min = '0';
      control.max = String(last);
      control.value = String(last);
      control.setAttribute('aria-label', name + (hourly ? tr(' by hour', ' per time') : ' weekly net position'));
      control.setAttribute('aria-description', hourly
        ? tr('Use the arrow keys to compare hours. End returns to the latest reading.', 'Sammenlign timer med piltastene. End viser siste måling.')
        : 'Use the arrow keys to compare weeks across all charts. End returns to the latest report.');
      const axis = document.createElement('span');
      axis.setAttribute('aria-hidden', 'true');
      if (hourly && prior) {
        axis.dataset.start = dates[0].slice(11,16);
        axis.dataset.end = dates[last].slice(11,16);
      }
      canvas.parentElement.append(control, axis);
      const draw = plotSeries(canvas, values, prior);
      control.addEventListener('input', () => select(control.valueAsNumber));
      control.addEventListener('keydown', event => {
        if (event.key === 'Escape') select(last);
      });
      control.addEventListener('pointermove', event => {
        if (event.pointerType !== 'mouse' || event.buttons) return;
        const box = control.getBoundingClientRect();
        const index = Math.round((event.clientX - box.left - 4) * last / (box.width - 8));
        show(Math.max(0, Math.min(index, last)));
      });
      // Hover can put the thumb directly under the pointer. In that case
      // a click won't produce a native input event, so commit the preview.
      control.addEventListener('pointerdown', event => {
        if (event.pointerType === 'mouse' && event.button === 0) select(control.valueAsNumber);
      });
      control.addEventListener('pointerleave', () => show(pinned));
      control.addEventListener('focus', () => show(pinned));
      return index => {
        const value = format.format(values[index] / (hourly ? 1000 : 1)) + (hourly ? ' GW' : '%');
        reading.textContent = value;
        control.value = String(index);
        let description = labels[index] + ', ' + value;
        if (prior && comparison) {
          const baseline = format.format(prior[index] / 1000) + ' GW';
          const change = percent.format((values[index] - prior[index]) / prior[index]);
          comparison.hidden = false;
          comparison.querySelector('[data-prior]').textContent = baseline;
          comparison.querySelector('[data-delta]').textContent = change;
          description += ', ' + tr('24 hours earlier ', '24 timer tidligere ') + baseline + ', ' + change;
        }
        control.setAttribute('aria-valuetext', description);
        axis.textContent = index === last ? scale : hourly ? dates[index].slice(11,16) + ' UTC' : labels[index];
        draw(index);
      };
    });
    let selected;
    function select(index) {
      pinned = index;
      show(index);
    }
    function show(index) {
      if (index === selected) return;
      selected = index;
      clock.dateTime = dates[index];
      clock.textContent = labels[index];
      group.toggleAttribute('data-history', index !== last);
      plots.forEach(update => update(index));
    }
    show(last);
  }

  function plotSeries(reading, samples, prior) {
    const series = prior ? samples.concat(prior) : samples;
    const low = Math.min(...series);
    const range = Math.max(...series) - low || 1;
    const plot = reading.getContext('2d');
    if (!plot) return () => {};
    let width, height, selected;
    const x = index => 4 + index / (samples.length - 1) * (width - 8);
    const y = value => height - 6 - (value - low) / range * (height - 12);
    new ResizeObserver(() => {
      width = reading.clientWidth;
      height = reading.clientHeight;
      if (!width || !height) return;
      const density = Math.min(devicePixelRatio || 1, 2);
      reading.width = width * density;
      reading.height = height * density;
      plot.scale(density, density);
      draw(selected);
    }).observe(reading);
    function draw(index) {
      selected = index;
      if (!width || !height) return;
      plot.clearRect(0, 0, width, height);
      if (prior && height >= 140) {
        plot.save();
        plot.setLineDash([1, 5]);
        plot.strokeStyle = '#c2d3ea55';
        plot.lineWidth = 1;
        for (let i=1; i<4; i++) {
          const level = low + range * i/4;
          plot.beginPath();
          plot.moveTo(4, y(level));
          plot.lineTo(width-4, y(level));
          plot.stroke();
        }
        plot.restore();
      }
      if (prior) {
        const reference = new Path2D();
        prior.forEach((value, i) => reference.lineTo(x(i), y(value)));
        plot.save();
        plot.setLineDash([3, 3]);
        plot.lineWidth = 1.15;
        plot.strokeStyle = '#889caf';
        plot.stroke(reference);
        plot.fillStyle = '#a5b7cb';
        plot.beginPath();
        plot.arc(x(index), y(prior[index]), 2, 0, 2 * Math.PI);
        plot.fill();
        plot.restore();
      }
      const line = new Path2D();
      samples.forEach((value, i) => line.lineTo(x(i), y(value)));
      plot.strokeStyle = prior ? '#e0ecfc' : '#d9bc98';
      plot.lineJoin = 'round';
      plot.lineWidth = prior ? 1.8 : 1.4;
      if (prior) {
        plot.shadowColor = '#c8e1ff66';
        plot.shadowBlur = 8;
      }
      plot.stroke(line);
      plot.shadowBlur = 0;
      line.lineTo(width - 4, height);
      line.lineTo(4, height);
      const wash = plot.createLinearGradient(0, 0, 0, height);
      wash.addColorStop(0, prior ? '#a7c9ef44' : '#bd925e55');
      wash.addColorStop(1, prior ? '#a7c9ef00' : '#bd925e00');
      plot.fillStyle = wash;
      plot.fill(line);
      const cx = x(index), cy = y(samples[index]);
      if (index !== samples.length - 1) {
        plot.fillStyle = prior ? '#c8e1ff99' : '#f9d6ac88';
        plot.fillRect(cx - .5, 0, 1, height);
        plot.fillStyle = prior ? '#c8e1ff38' : '#f9d6ac33';
        plot.beginPath();
        plot.arc(cx, cy, 6, 0, 2 * Math.PI);
        plot.fill();
      }
      plot.beginPath();
      plot.arc(cx, cy, 2.75, 0, Math.PI * 2);
      plot.fillStyle = prior ? '#ebf5ff' : '#f9d6ac';
      plot.fill();
    }
    return draw;
  }

  if (korvntMarketing && 'IntersectionObserver' in window) {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const hero = document.querySelector('.ks-hero');
    const modes = document.querySelector('.ks-mode');
    if (modes) {
      const buttons = [...modes.querySelectorAll('button')];
      const choose = selected => buttons.forEach(button => {
        button.setAttribute('aria-pressed',String(button === selected));
        document.getElementById(button.getAttribute('aria-controls')).hidden = button !== selected;
      });
      modes.hidden = false;
      buttons.forEach(button => button.addEventListener('click',()=>choose(button)));
      choose(buttons[0]);
    }
    const rail = document.querySelector('.ks-rail');
    if (rail) {
      const anchors = [...rail.querySelectorAll('a')];
      const sections = anchors.map(link => document.querySelector(link.hash));
      let current;
      const setActive = () => {
        const selected = sections.findLastIndex(section => section.getBoundingClientRect().top <= innerHeight * .45);
        if (current === selected) return;
        current = selected;
        anchors.forEach((link, index) => {
          if (index === current) link.setAttribute('aria-current', 'location');
          else link.removeAttribute('aria-current');
        });
      };
      rail.hidden = false;
      setActive();
      window.addEventListener('scroll',setActive,{passive:true});
      window.addEventListener('resize',setActive);
    }
    if (!motion.matches && !location.hash && window.scrollY <= 8) hero?.classList.add('ks-launch');
    const toggle = hero?.querySelector('.ks-motion');
    const updates = [...document.querySelectorAll('[data-korvnt-particles]')]
      .map(canvas => canvas.dataset.korvntParticles === 'landscape'
        ? marketLandscape(canvas,motion) : animateSignal(canvas, motion)).filter(Boolean);
    if (toggle) {
      const reflect = () => {
        const paused = document.body.hasAttribute('data-still');
        if (paused || motion.matches) hero.classList.remove('ks-launch');
        const label = paused ? tr('Resume animation', 'Fortsett animasjon') : tr('Pause animation', 'Sett animasjon på pause');
        toggle.hidden = motion.matches;
        toggle.setAttribute('aria-label', label);
        toggle.title = label;
        updates.forEach(update => update());
      };
      toggle.addEventListener('click', () => {
        document.body.toggleAttribute('data-still');
        reflect();
      });
      motion.addEventListener('change', reflect);
      reflect();
    }

    // Each chapter settles once, without hiding links ahead of its arrival.
    const chapters = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        chapters.unobserve(target);
        if (motion.matches || document.body.hasAttribute('data-still') || target.contains(document.activeElement) || target.closest('section')?.matches(':target, :has(:target)')) continue;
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

  // The bright edge plots actual observations. Lines extending toward the
  // foreground are depth shading. They do not represent additional samples.
  function marketLandscape(canvas, motion) {
    const g = canvas.getContext('2d');
    const lens = document.querySelector('.ks-lens');
    const chart = document.querySelector('.ks-market');
    if (!g || !lens || !chart || !('ResizeObserver' in window)) return;
    const dates = chart.dataset.weeks.split(',');
    const series = JSON.parse(chart.dataset.series);
    const desk = chart.querySelector('select');
    const instrument = lens.querySelector('select');
    const pick = lens.querySelector('input');
    const tooltip = lens.querySelector('.ks-pin');
    const modes = [...lens.querySelectorAll('.ks-views button')];
    const name = lens.querySelector('label span');
    const rate = lens.querySelector('output');
    const relative = lens.querySelector('.ks-relative');
    const source = lens.querySelector('.ks-origin a');
    const sensors = lens.querySelector('.ks-origin button');
    const jump = chart.querySelector('.ks-source-link');
    const date = lens.querySelector('time');
    const menu = document.getElementById('ks-menu');
    const detail = document.getElementById('ks-regions');
    const tape = detail.closest('.ks-tape');
    let activeRegion;
    const locale = tr('en-GB','nb-NO');
    const calendar = new Intl.DateTimeFormat(locale,{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'});
    const counts = new Intl.NumberFormat(locale);
    const share = new Intl.NumberFormat(locale,{style:'percent',maximumFractionDigits:1});
    const percent = new Intl.NumberFormat(locale,{minimumFractionDigits:2,maximumFractionDigits:2});
    const regionNames = { EU:tr('Europe','Europa'),NA:tr('N. America','N.-Amerika'),AS:'Asia',SA:tr('S. America','S.-Amerika'),AF:tr('Africa','Afrika'),OC:tr('Oceania','Oseania'),AN:tr('Antarctica','Antarktis'),OTHER:tr('Other','Annet') };
    let cyber = false, market = desk.selectedIndex, region = 0, rows, pinned = dates.length-1, index = pinned;
    let w,h,x,span,depth,profile,points,step,base,ceiling,plotTop,visible=false,frame=0,now=0,prev=0;
    let focus = 1, colour, ramp;
    function point(i) {
      return Math.max(0, Math.min(points.length-1, i));
    }
    const clamp = v => Math.max(0, Math.min(1,v));
    const moving = () => visible && !document.hidden && !motion.matches && !menu?.open && !detail?.open && !document.body.hasAttribute('data-still');
    function inspect(i) {
      index = point(i);
      pick.value = index;
      name.textContent = cyber ? rows[index].name : desk.options[market].text;
      rate.textContent = cyber ? counts.format(rows[index].value) : percent.format(series[market][index]) + '%';
      if (cyber) {
        const total = rows.reduce((sum,row)=>sum+row.value,0);
        const fraction = rows[index].value / total;
        relative.textContent = total ? ((fraction && fraction < .001 ? '<'+share.format(.001) : share.format(fraction)) + tr(' of hits',' av treffene')) : '';
        relative.dataset.direction = '';
        relative.title = tr('Share of recorded hits','Andel av registrerte treff');
      } else {
        const change = index ? series[market][index] - series[market][index-1] : 0;
        relative.textContent = index ? tr('1w ','1u ') + (change > 0 ? '+' : '') + percent.format(change) + ' pp' : '';
        relative.dataset.direction = change > 0 ? 'up' : change < 0 ? 'down' : '';
        relative.title = tr('Weekly change in percentage points','Ukentlig endring i prosentpoeng');
      }
      date.dateTime = cyber ? detail.querySelector('time').dateTime : dates[index];
      date.textContent = calendar.format(new Date(date.dateTime)) + (cyber ? ' · ' + date.dateTime.slice(11,16) + ' UTC' : '');
      pick.setAttribute('aria-valuetext', [name.textContent, date.textContent, rate.textContent].join(', '));
      // The inspection label stays inside the plot even on the two endpoints.
      const [px,py]=points[index];
      const flip=px>w*.53;
      tooltip.style.left=(px-x+7)+'px';
      tooltip.style.top=(py-plotTop)+'px';
      tooltip.toggleAttribute('data-flip',flip);
      tooltip.firstElementChild.textContent=cyber?name.textContent:date.textContent;
      tooltip.lastElementChild.textContent=rate.textContent;
      if (cyber) instrument.selectedIndex=index;
      const current = cyber ? rows[index].code : null;
      if (activeRegion !== current) {
        activeRegion = current;
        for (const item of tape.querySelectorAll('button[data-region]')) {
          if (current === item.dataset.region) item.setAttribute('aria-current','true');
          else item.removeAttribute('aria-current');
        }
      }
      if (!moving()) {focus=index/(points.length-1||1);paint();}
    }
    // A single, deterministic point cloud per contract and viewport. Only the
    // crest is measured. Receding facets describe the relief beneath it.
    const surface = document.createElement('canvas');
    const terrain = surface.getContext('2d');
    if (!terrain) return;
    const grain = new Float32Array(65536);
    let seed=2137;
    function random() {
      seed = Math.imul(seed,1664525) + 1013904223 | 0;
      return (seed >>> 0) / 4294967296;
    }
    for(let i=0;i<grain.length;i++) grain[i]=random()-.5;
    function noise(u,v) {
      const i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j;
      const n=(i+j*241)&65535;
      return (grain[n]*(1-a)+grain[(n+1)&65535]*a)*(1-b)
             +(grain[(n+241)&65535]*(1-a)+grain[(n+242)&65535]*a)*b;
    }
    function elevation(u) {
      const t=(u-points[0][0])/step;
      const q=Math.max(0,Math.min(points.length-1,t)),j=Math.floor(q);
      const a=points[j][1],b=points[Math.min(points.length-1,j+1)][1];
      // Each continent has a separate footprint and a centred maximum.
      const k=Math.round(q), radius=Math.min(1,2*Math.abs(t-k));
      const z=cyber ? base-(base-points[k][1])*(1-radius*radius)**3 : a+(b-a)*(q-j);
      const outside=Math.max(0,x-u,u-x-span);
      return z + (base+.21*depth-z)*clamp(outside/Math.max(x*2,span*.12));
    }
    let summit, motes, plateTop, cacheKey, spindrift;
    function relief() {
      const key=[cyber,w,h,x,span,ceiling,base,canvas.width,...points.map(p=>p[1])].join(',');
      if(cacheKey===key)return;
      cacheKey=key;
      summit=points.reduce((a,b)=>a[1]<b[1]?a:b);
      plateTop=Math.max(0,Math.floor(ceiling-depth*.34));
      const pixelRatio=Math.min(2,3100/w);
      const W=Math.ceil(w*pixelRatio), H=Math.ceil((h-plateTop)*pixelRatio);
      surface.width=W;
      surface.height=H;
      const image=terrain.createImageData(W,H);
      const pixels=new Uint32Array(image.data.buffer);
      const tint=cyber?0xffe9a4:0xffefe1;
      seed=4278;
      const N=Math.min(1300,Math.ceil(w*.85)), D=Math.min(228,Math.ceil(depth*.84));
      const limit=new Float32Array(N+1).fill(h);
      const ahead=new Float32Array(N+1).fill(h);
      const drift=cyber ? .17 : .58;
      const unit=w/N;
      motes=[];
      for(let row=D;row>=0;row--) {
        const z=row/D, distant=1-z, falloff=1/(1+drift*z);
        const offset=depth*z*(cyber ? .04 : .20+.18*Math.sin(z*6.3));
        let last=h;
        for(let i=0;i<=N;i++) {
          const px=i*unit, u=w*.5+(px-w*.5)*falloff+offset;
          const a=u/depth*2+71,b=z*3+11;
          // Bent strata with finer relief at each octave.
          const bend=noise(a,b);
          const t=a+.27*bend+.24*b;
          const rough=noise(t*3,b*1.8)*.36+noise(t*7,b*4)*.18+noise(t*17,b*7)*.085
                     +noise(t*38,b*14)*.037+noise(t*81,b*40)*.016;
          const roughness=(bend*.31+rough)*Math.min(1, Math.sqrt(z)*3);
          const ridge=elevation(u);
          const reliefHeight=cyber ? .20*(base-ridge)+depth*.10 : depth;
          const py=ridge+(base+depth*.56-ridge)*z+reliefHeight*roughness*(1-z*.28);
          const dx=(py-last)/unit, dz=(ahead[i]-py)*D/depth;
          last=py; ahead[i]=py;
          if(py>limit[i]+1.6)continue;
          limit[i]=Math.min(limit[i],py);
          const slope=(.68*dx+.42)/Math.sqrt(dx*dx+.12*dz*dz+1);
          const light=clamp(.33+slope);
          const rim=1/(1+z*31);
          const fade=clamp((base+depth*.21-py)/(.50*depth))*distant;
          const amp=fade*(.112+light*light*.83+rim*.92);
          if (amp<.012) continue;
          const jitter=.18+z*.57;
          const X=Math.floor((px+(random()-.5)*unit*jitter)*pixelRatio);
          const Y=Math.floor((py-plateTop+(random()-.5)*1.85*jitter)*pixelRatio);
          if(X<0||X>=W-1||Y<0||Y>=H-1)continue;
          const lum=clamp(amp*(.22+random()*1.2));
          const op=(lum*255)|0;
          const p=Y*W+X;
          pixels[p]=tint|(op<<24);
          if(pixelRatio>1.3) {
            pixels[p+1]=tint|((op>>1)<<24);
            pixels[p+W]=tint|((op>>1)<<24);
            pixels[p+W+1]=tint|((op>>2)<<24);
          }
          if(lum>.14 && random()<.025) motes.push([px,py,lum,random()*6.28]);
        }
      }
      terrain.putImageData(image,0,0);
      // Small crystals lift from the same profile in a crosswind. Their paths
      // are fixed per reading so there is no random flicker between frames.
      spindrift=Array.from({length:Math.min(990,Math.ceil(w*.63))},()=>{
        const a=w*random(),b=elevation(a);
        return [a,b,random(),random(),random()];
      });
      // Preserve the original silhouette between samples. Air behind the
      // ridgeline is a separate layer from the interactive trace.
      profile=new Path2D();
      profile.moveTo(0,h);
      for(let i=0;i<=N;i++)profile.lineTo(i*unit,elevation(i*unit));
      profile.lineTo(w,h);
      profile.closePath();
    }
    function shape() {
      const samples = cyber ? rows.map(r => r.value) : series[market];
      const min = cyber ? 0 : Math.min(...samples), max = Math.max(...samples);
      step = span / (cyber ? samples.length : samples.length-1);
      points = samples.map((value,i) => [x + (i+(cyber ? .5 : 0))*step,base-depth*(value-min)/(max-min||1)]);
      pick.max=points.length-1;
      relief();
    }
    function resize(){
      const rect=canvas.getBoundingClientRect(), box=pick.getBoundingClientRect();
      const ratio=Math.min(devicePixelRatio||1,2,3600/rect.width);
      w=rect.width;h=rect.height;
      if (!w || !h || !box.width) return;
      if (canvas.width !== Math.round(w*ratio)) canvas.width=Math.round(w*ratio);
      if (canvas.height !== Math.round(h*ratio)) canvas.height=Math.round(h*ratio);
      g.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
      span=box.width-14;x=box.left-rect.left+7;
      plotTop=box.top-rect.top;
      base=plotTop+Math.min(box.height*.79,box.height-32);
      depth=Math.max(1,Math.min(base-plotTop-box.height*.14,w*.43));
      ceiling=base-depth;
      shape();inspect(index);paint();
    }
    function chooseMode(isCyber, preferred = rows?.[region]?.code) {
      cyber=isCyber;
      colour=cyber?'139,226,239':'217,231,249';
      ramp=Array.from({length:64},(_,i)=>'rgba('+colour+','+i/63+')');
      modes.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(i===Number(cyber))));
      rows=[...detail.querySelectorAll('[data-region]:not([hidden])')].map(r=>({
        name:r.firstElementChild.textContent,
        code:r.dataset.region, value:Number(r.dataset.count)
      }));
      if(cyber && !rows.length) return chooseMode(false);
      region=Math.max(0,rows.findIndex(r=>r.code===preferred));
      const options=cyber?rows.map(r=>r.name):[...desk.options].map(o=>o.text);
      instrument.replaceChildren(...options.map((title,i)=>new Option(title,String(i))));
      instrument.selectedIndex=cyber?region:market;
      instrument.setAttribute('aria-label',cyber?tr('Source continent','Opphavskontinent'):tr('Futures contract','Terminkontrakt'));
      source.hidden=cyber;
      sensors.hidden=!cyber;
      source.href=jump.href;
      pick.setAttribute('aria-label',cyber?tr('Inspect a continent','Velg kontinent'):tr('Weekly net position','Ukentlig nettoposisjon'));
      index=cyber?region:pinned;
      resize();
    }
    function dot(px,py,r,c) {
      g.beginPath();g.arc(px,py,r,0,Math.PI*2);g.fillStyle=c;g.fill();
    }
    function halo(px,py,rx,ry,strength) {
      g.save();
      g.translate(px,py);
      g.scale(rx,ry);
      const light=g.createRadialGradient(0,0,0,0,0,1);
      light.addColorStop(0,'rgba('+colour+','+strength+')');
      light.addColorStop(.37,'rgba('+colour+','+strength*.34+')');
      light.addColorStop(1,'rgba('+colour+',0)');
      g.fillStyle=light;g.fillRect(-1,-1,2,2);
      g.restore();
    }
    function paint(){
      if(!profile)return;
      const small=w<710;
      const [cx,cy]=points[index], [sx,sy]=summit;
      const pulse=.5+.5*Math.sin(now*1.24);
      const wind=Math.sin(now*.51);
      const litX = points[0][0] + (points.at(-1)[0]-points[0][0])*focus;
      const range=Math.min(depth,w*.32);
      g.clearRect(0,0,w,h);
      g.lineJoin='round';
      halo(sx+wind*range*.09,sy,range*1.84,range*.74,.33+.08*pulse);
      halo(sx,sy,range*.62,range*.58,.31);
      halo(sx,sy,range*.027,range*.64,.24);
      halo(sx,sy,range*.7,range*.027,.22);
      halo(w*(.5+.04*wind),base-depth*.42,w*.72,depth*.96,.145);
      halo(sx,sy,range*.21,range*.16,.39);
      for(const [px,py,phase,weight,size] of spindrift) {
        const age=(phase+now*(.106+.108*size))%1;
        const fade=Math.sin(age*Math.PI)*clamp((base-py)/depth);
        if(fade<.07) continue;
        const drift=age*range*(.13+.27*weight);
        const rise=range*age*(.05+.24*size) + 3*wind*Math.sin(phase*32+now);
        g.fillStyle=ramp[Math.round(fade*(20+28*size))];
        const r=.45+size*.87;
        g.fillRect(px+drift,py-rise,r,r);
      }
      // Opaque at the summit, fading into the dark foreground.
      const shade=g.createLinearGradient(0,ceiling,0,h);
      shade.addColorStop(0,'#090e15');shade.addColorStop(.7,'#03060af7');shade.addColorStop(1,'#01020300');
      g.fillStyle=shade;g.fill(profile);
      g.drawImage(surface,0,plateTop,w,h-plateTop);
      g.save();g.clip(profile);
      halo(litX,cy,small?21:47,depth*.85,.22);
      g.restore();
      for (const [a,b,v,phase] of motes) {
        const shimmer=.5+.5*Math.sin(phase+now*1.5+a*.018);
        const wave=.5+.5*Math.cos(now*1.1-a*.014+b*.009);
        const light=clamp(v*shimmer*(.48+wave*wave+.8*clamp(1-Math.abs(litX-a)/70)));
        if(light<.055) continue;
        g.fillStyle=ramp[Math.round(light*63)];
        g.fillRect(a,b,1.38,1.38);
      }
      if (!cyber) {
        g.beginPath();
        for(const p of points)g.lineTo(...p);
        g.strokeStyle='#eff7ffdd';g.lineWidth=small ? .86 : 1.16;
        g.shadowColor='#d3e4ff';g.shadowBlur=9;g.stroke();g.shadowBlur=0;
      }
      for(const [i,[a,b]] of points.entries()){
        if(cyber){
          if (base-b>1) {
            g.beginPath();
            for(let k=-40;k<=40;k++) {
              const t=k/40;
              g.lineTo(a+step*.5*t,base-(base-b)*(1-t*t)**3);
            }
            g.lineWidth=1;
            g.strokeStyle=i===index?'#c0f5ffcf':'#a7deee78';
            g.stroke();
          }
          g.strokeStyle=i===index?'#d9fdff':'#a7deee70';
          g.lineWidth=1;g.beginPath();g.moveTo(a,b);g.lineTo(a,base+8);g.stroke();
          g.textAlign='center';g.fillStyle=i===index?'#aef4ff':'#bcccdc';g.font=(i===index?'600 ':'')+'11px Inter,Arial,sans-serif';
          g.fillText(span<650?rows[i].code:regionNames[rows[i].code],a,base+25);
        }
        dot(a,b,cyber?2.7:small?1.1:1.65,'#faffff');
      }
      g.beginPath();g.moveTo(cx,cy);g.lineTo(cx,base+7);
      g.strokeStyle='#cbddff80';g.lineWidth=1;g.stroke();
      halo(cx,cy,27,27,.75);
      halo(cx,cy,2,47,.55);
      halo(cx,cy,55,2,.6);
      dot(cx,cy,3.4,'white');
      g.beginPath();g.arc(cx,cy,8+pulse*3,0,2*Math.PI);g.strokeStyle='#e6f0ff8f';g.stroke();
      if(!cyber){
        g.font='11px Inter,Arial,sans-serif';g.fillStyle='#bdc6d2';
        g.textAlign='left';g.fillText(calendar.format(new Date(dates[0])),x,base+24);
        g.textAlign='right';g.fillText(calendar.format(new Date(dates.at(-1))),x+span,base+24);
      }
    }
    function tick(ms) {
      frame=0;
      if(!moving())return;
      if(!prev||ms-prev>=39){
        const elapsed=prev?Math.min(80,ms-prev):0;
        prev=ms;now+=elapsed*.001;
        focus+=((index/(points.length-1||1))-focus)*.42;
        paint();
      }
      frame=requestAnimationFrame(tick);
    }
    function update(){
      if(!moving()) {cancelAnimationFrame(frame);frame=0;prev=0;}
      else if(!frame)frame=requestAnimationFrame(tick);
      paint();
    }
    sensors.addEventListener('click',()=>{
      detail.showModal();
      update();
    });
    lens.hidden=false;
    chooseMode(false);
    modes.forEach((button,i)=>button.addEventListener('click',()=>chooseMode(i===1)));
    tape.addEventListener('korvnt:region',event=>{
      event.preventDefault();
      chooseMode(true,event.detail);
      const box=lens.getBoundingClientRect();
      const header=document.querySelector('.ks-header').getBoundingClientRect().bottom;
      const bottom = tape.getBoundingClientRect().top;
      if (box.top < header || box.bottom > bottom) {
        const top = window.scrollY + box.top - header - 6;
        const fullHero = lens.closest('.ks-hero').getBoundingClientRect();
        window.scrollTo({top:fullHero.height <= bottom ? 0 : Math.max(0,top),
          behavior:motion.matches || document.body.hasAttribute('data-still') ? 'instant' : 'smooth'});
      }
      pick.focus({preventScroll:true});
    });
    instrument.addEventListener('change',()=>{
      if(cyber){region=instrument.selectedIndex;inspect(region);}
      else {desk.selectedIndex=instrument.selectedIndex;desk.dispatchEvent(new Event('change'));}
    });
    desk.addEventListener('change',()=>{
      market=desk.selectedIndex;
      if(!cyber){
        instrument.selectedIndex=market;shape();inspect(pinned=dates.length-1);
        // The market overview also owns the deep link. It updates later in this event.
        queueMicrotask(()=>{source.href=jump.href;});
      }
    });
    pick.addEventListener('pointermove',event=>{
      if(event.pointerType!=='mouse'||event.buttons)return;
      const px=event.clientX-canvas.getBoundingClientRect().left;
      tooltip.classList.add('is-reading');
      const next=point(Math.round((px-points[0][0])/step));
      if(next!==index) inspect(next);
    });
    function pin(chosen){
      tooltip.classList.add('is-reading');
      if(cyber)region=chosen;else pinned=chosen;
      inspect(chosen);
    }
    pick.addEventListener('input',()=>pin(pick.valueAsNumber));
    pick.addEventListener('pointerdown',e=>{
      // A region is centred in its bin. Native sliders instead use the outer edges.
      if (!cyber) return;
      e.preventDefault();
      pick.focus({preventScroll:true});
      const px=e.clientX-canvas.getBoundingClientRect().left;
      pin(point(Math.round((px-points[0][0])/step)));
    });
    pick.addEventListener('pointerleave',()=>{
      tooltip.classList.remove('is-reading');
      inspect(cyber?region:pinned);
    });
    pick.addEventListener('blur',()=>tooltip.classList.remove('is-reading'));
    new MutationObserver(()=>{if(cyber)chooseMode(true);}).observe(detail.querySelector('time'),{attributes:true,attributeFilter:['datetime']});
    const size=new ResizeObserver(resize);size.observe(canvas);size.observe(pick);
    new IntersectionObserver(([item])=>{visible=item.isIntersecting;update();}).observe(canvas);
    document.addEventListener('visibilitychange',update);
    for(const dialog of [menu,detail])dialog?.addEventListener('close',update);
    return update;
  }

  // Draw the reported weekly series once. Only its inspection cursor and
  // reflected light are animated. The fine hatching is area shading.
  function animateSignal(canvas, motion) {
    if (!('ResizeObserver' in window)) return;
    const figure = canvas.closest('.ks-market');
    const base = figure.querySelector('.ks-surface');
    const ink = base.getContext('2d'), light = canvas.getContext('2d');
    if (!ink || !light) return;
    const menu = document.getElementById('ks-menu');
    const series = JSON.parse(figure.dataset.series);
    const dates = figure.dataset.weeks.split(',');
    const select = figure.querySelector('select');
    const thumb = figure.querySelector('input');
    const value = figure.querySelector('output');
    const clock = figure.querySelector('time');
    const stamp = new Intl.DateTimeFormat(tr('en-GB','nb-NO'), {day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
    const month = new Intl.DateTimeFormat(tr('en-GB','nb-NO'), {month:'short',year:'numeric',timeZone:'UTC'});
    const pct = new Intl.NumberFormat(tr('en-GB','nb-NO'), {minimumFractionDigits:2,maximumFractionDigits:2});
    let samples = series[0], width, height, points;
    let active = false, frame = 0, last = 0, elapsed = 0, pinned = dates.length-1, index = pinned;
    const end = dates.length-1;
    const market = figure.querySelector('.ks-source-link');
    const contracts = ['gold','nasdaq','wti','bitcoin','sp500','euro','copper','yen'];
    const xAt = i => 7+(width-60)*i/end;
    function surface() {
      const low = Math.min(...samples), high = Math.max(...samples);
      const span = high-low || 1;
      const top = Math.min(104,height*.33), bottom = height-38;
      const yAt = n => top+(high-n)/span*(bottom-top-22);
      points = samples.map((v,i) => [xAt(i), yAt(v)]);
      ink.clearRect(0,0,width,height);
      ink.textBaseline = 'middle';
      ink.font = '11px ui-monospace, Menlo, monospace';
      const path = new Path2D();
      points.forEach(([x,y]) => path.lineTo(x,y));
      const fill = new Path2D(path);
      fill.lineTo(xAt(end),bottom);
      fill.lineTo(7,bottom);
      fill.closePath();
      for (let i=0;i<5;i++) {
        const y = top + i*(bottom-top-22)/4;
        ink.fillStyle = '#aaafb7';
        ink.textAlign = 'right';
        ink.fillText((high-span*i/4).toFixed(1)+'%',width-1,y);
        ink.fillStyle = '#ccd1d91c';
        ink.fillRect(5, y, width-53, .6);
      }
      for (let i=0;i<dates.length;i++) {
        const x=xAt(i);
        ink.fillStyle = i%13===0 ? '#d7c9aa28' : '#d8c8a722';
        ink.fillRect(x,bottom,i%13===0?1:.8,i%13===0?6:3);
        if ((i%13===0 && (width >= 480 || i%26 === 0)) || i===end) {
          ink.fillStyle = '#aaafb7';
          ink.textAlign = !i?'left':i===end?'right':'center';
          ink.fillText(month.format(new Date(dates[i])),x,height-12);
        }
      }
      const wash = ink.createLinearGradient(0,top,0,bottom);
      wash.addColorStop(0,'#a9ccef70'); wash.addColorStop(.6,'#5e95d22b'); wash.addColorStop(1,'#42658802');
      ink.fillStyle = wash; ink.fill(fill);
      ink.save(); ink.clip(fill);
      ink.lineJoin = 'round';
      // The ruled lines follow the profile, receding toward the chart baseline.
      const rows = Math.round(Math.min(65,height*.175));
      for (let row=0;row<rows;row++) {
        const u=row/rows, d=1-u;
        ink.beginPath();
        points.forEach(([x,y]) => ink.lineTo(x-0.12*width*u, y*d+bottom*u + u*20));
        ink.lineTo(width+10,bottom);
        ink.strokeStyle='rgba(164,201,239,'+(.43*d*d)+')';
        ink.lineWidth=.65; ink.stroke();
      }
      for (let i=0;i<=end*5;i++) {
        const a=points[Math.floor(i/5)], b=points[Math.ceil(i/5)], k=(i%5)/5;
        const x=xAt(i/5), y=a[1]*(1-k)+b[1]*k;
        ink.beginPath(); ink.moveTo(x,y); ink.lineTo(x-.12*width,bottom+20);
        ink.strokeStyle=i%5===0?'#d9ecff46':'#a9c0da28'; ink.lineWidth=.64; ink.stroke();
      }
      ink.restore();
      ink.strokeStyle='#c6def8'; ink.lineWidth=1.65; ink.lineJoin='round';
      ink.shadowColor='#94c5ffbd'; ink.shadowBlur=12; ink.stroke(path);
      ink.shadowBlur=0; ink.strokeStyle='#d9ecff'; ink.lineWidth=.85; ink.stroke(path);
      for (const [x,y] of points) {
        ink.fillStyle='#f3f8ff'; ink.beginPath(); ink.arc(x,y,1.18,0,Math.PI*2); ink.fill();
      }
    }
    function cursor() {
      if (!points) return;
      light.clearRect(0,0,width,height);
      const [x,y] = points[index];
      const r = motion.matches ? 6 : 6+1*Math.sin(elapsed*2);
      light.fillStyle='#b1d1ff80';
      light.fillRect(x-.5,y,1,height-38-y);
      light.fillStyle='#94bfff2e';light.beginPath();light.arc(x,y,r,0,2*Math.PI);light.fill();
      light.fillStyle='#eaf3ff';light.beginPath();light.arc(x,y,3.4,0,2*Math.PI);light.fill();
      if (motion.matches) return;
      for(let j=0;j<3;j++){
        const t=((elapsed*.08+j/3)%1)*end, i=Math.floor(t), v=t-i;
        const cx=xAt(t),cy=points[i][1]*(1-v)+points[i+1][1]*v;
        const flare=light.createRadialGradient(cx,cy,0,cx,cy,10);
        flare.addColorStop(0,'#e6f2ffee');flare.addColorStop(.19,'#aecfff6b');flare.addColorStop(1,'#659ddd00');
        light.fillStyle=flare;light.fillRect(cx-10,cy-10,20,20);
      }
    }
    function show(i) {
      index = Math.max(0,Math.min(end,i));
      thumb.value = index;
      clock.dateTime=dates[index]; clock.textContent=stamp.format(new Date(clock.dateTime));
      value.textContent=pct.format(samples[index])+'%';
      thumb.setAttribute('aria-valuetext',clock.textContent+', '+value.textContent);
      cursor();
    }
    thumb.hidden=false; select.disabled=false;
    thumb.addEventListener('input',()=>show(pinned=thumb.valueAsNumber));
    thumb.addEventListener('pointermove',event=>{
      if(event.pointerType!=='mouse'||event.buttons)return;
      show(Math.round((event.clientX-canvas.getBoundingClientRect().left-7)*end/(width-60)));
    });
    thumb.addEventListener('pointerdown',event=>{if(event.pointerType==='mouse') pinned=index;});
    thumb.addEventListener('pointerleave',()=>show(pinned));
    thumb.addEventListener('keydown',event=>{if(event.key==='Escape')show(pinned=end);});
    select.addEventListener('change',()=>{
      market.hash = contracts[select.selectedIndex];
      samples=series[select.selectedIndex];
      surface();show(pinned=end);
      if (moving() && base.animate) base.animate([{opacity:.42},{opacity:1}],{duration:300});
    });
    const moving = () => active && !document.hidden && !menu?.open && !motion.matches && !document.body.hasAttribute('data-still');
    function paint(now) {
      frame=0;
      if (!moving()) {last=0;return;}
      if (now-last>=33) {
        elapsed+=last?Math.min(.08,(now-last)/1000):0;
        last=now; cursor();
      }
      frame=requestAnimationFrame(paint);
    }
    function update() {
      if (moving() && !frame) frame=requestAnimationFrame(paint);
      if (!moving() && frame) {cancelAnimationFrame(frame);frame=0;last=0;}
      cursor();
    }
    function resize() {
      width=canvas.clientWidth;height=canvas.clientHeight;
      if (!width || !height) return;
      const scale=Math.min(devicePixelRatio||1,2);
      for (const el of [base,canvas]) {
        el.width=Math.round(width*scale);el.height=Math.round(height*scale);
        el.getContext('2d').setTransform(scale,0,0,scale,0,0);
      }
      surface();show(index);update();
    }
    resize();
    new ResizeObserver(resize).observe(canvas);
    new IntersectionObserver(([entry])=>{active=entry.isIntersecting;update();}).observe(canvas);
    document.addEventListener('visibilitychange',update);
    menu?.addEventListener('close',update);
    return update;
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
