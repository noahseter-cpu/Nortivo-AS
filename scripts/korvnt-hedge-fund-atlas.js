// KORVNT source atlas. Static chart layers are painted once per selection.
// Only the locator animates, and the coordinates always stay on observations.
(() => {
  'use strict';
  const el = name => document.getElementById('hf-' + name);
  if (!el('landing')) {
    // Only the positioning desk loads the atlas outside the data directory.
    // Use the desk's own selection handler so all panels follow the same series.
    const contracts = new Map([
      ['#gold', 'Gold'], ['#nasdaq', 'E-mini Nasdaq-100'], ['#wti', 'WTI crude oil'],
      ['#bitcoin', 'Bitcoin'], ['#sp500', 'E-mini S&P 500'], ['#euro', 'Euro'],
      ['#copper', 'Copper'], ['#yen', 'Japanese yen']
    ]);
    function selectContract() {
      const contract = contracts.get(location.hash);
      if (!contract) return;
      document.querySelector('button[data-m="cot"][aria-pressed="false"]')?.click();
      const row = document.querySelector('#sm button[data-id="' + contract + '"]');
      if (!row) return;
      row.click();
      if (matchMedia('(max-width: 760px)').matches) {
        // Small screens stack the contract below several full charts.
        document.getElementById('dt')?.scrollIntoView({block:'center', behavior:'instant'});
      }
    }
    // The upstream desk populates its rows in its first animation frame.
    requestAnimationFrame(selectContract);
    window.addEventListener('hashchange', selectContract);
    return;
  }
  const agents = JSON.parse(el('landing').textContent);
  const rows = Array.from(document.querySelectorAll('#row .ls__t'));
  const atlas = document.querySelector('.hf-atlas');
  const base = document.getElementById('cv');
  const overlay = el('trace');
  const scrub = el('scrub');
  const chooser = el('choose');
  rows.forEach((row,i) => {
    const name = row.querySelector('small').textContent;
    chooser.add(new Option(String(i+1).padStart(2,'0') + '   ' + name, agents[i].tool));
  });
  const pause = el('pause');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const ctx = base.getContext('2d'), pen = overlay.getContext('2d');
  if (!ctx || !pen || !window.HFWORLD || agents.length !== rows.length) return;
  const tau = Math.PI * 2;
  const ice = '#b0d3fb';
  const clamp = (v, lower, upper) => Math.max(lower, Math.min(upper, v));
  const compact = new Intl.NumberFormat('en-US', { notation:'compact', maximumFractionDigits:2 });
  const date = new Intl.DateTimeFormat('en-GB', { timeZone:'UTC', day:'numeric', month:'short', year:'numeric' });
  const stamp = value => date.format(new Date(value)) + (value.includes('T') ? ' · ' + value.slice(11, 16) + ' UTC' : '');
  const number = (v, unit) => {
    if (unit === 'USD') return (v < 0 ? '−' : '') + '$' + compact.format(Math.abs(v));
    if (unit === '%') return v.toFixed(2) + '%';
    if (unit === 'GW') return v.toFixed(1) + ' GW';
    return v.toLocaleString('en-US') + ' ' + (v === 1 ? unit.replace(/s$/, '') : unit);
  };

  let index = -1, width, height, points, current = 0, weeks = 52;
  const windows = Array.from(el('window').querySelectorAll('[data-weeks]'));
  const views = Array.from(el('window').querySelectorAll('[data-plot]'));
  let breakdown = false;
  views.forEach(button => {
    button.onclick = () => {
      breakdown = button.dataset.plot === 'both';
      views.forEach(mode => mode.setAttribute('aria-pressed',String(button === mode)));
      el('counts').classList.toggle('hf-split', breakdown);
      paint();
      fadePlot();
    };
  });
  const positionIndex = agents.findIndex(a => a.tool === 'positioning');
  const {alternates, ...wti} = agents[positionIndex];
  const instruments = [wti, ...alternates];
  let fullYear = wti;
  const contract = el('contract');
  for (const {name,id} of instruments) contract.add(new Option(name,id));
  function showContract() {
    el('contract-name').textContent = fullYear.name;
    el('value').textContent = number(fullYear.values.at(-1), '%');
    el('source').textContent = 'CFTC · ' + stamp(fullYear.labels.at(-1));
    el('open').href = rows[positionIndex].href + '#' + fullYear.id;
    el('open').setAttribute('aria-label','Open ' + fullYear.name + ' positioning');
    scrub.setAttribute('aria-label',fullYear.name + ' net position as a share of open interest');
    setWindow(weeks);
  }
  contract.onchange = () => {
    fullYear = instruments[contract.selectedIndex];
    showContract();
    fadePlot();
  };
  function setWindow(length) {
    weeks = length;
    const slice = { ...wti, ...fullYear, title: fullYear.name, date: fullYear.labels.at(-1) };
    for (const field of ['values','labels','long','short','open']) slice[field] = fullYear[field].slice(-weeks);
    agents[positionIndex] = slice;
    windows.forEach(b => b.setAttribute('aria-pressed',String(+b.dataset.weeks === weeks)));
    current = slice.labels.length - 1;
    scrub.max = current;
    paint();
  }
  windows.forEach(button => {
    button.onclick = () => {
      if (+button.dataset.weeks === weeks) return;
      setWindow(+button.dataset.weeks);
      fadePlot();
    };
  });
  let frame, last, visible = false, paused = false, clock = 0;
  let targetX, targetY, pointerX, pointerY;
  const menu = document.getElementById('ks-menu');
  const animate = () => !paused && !reduced.matches && visible && !document.hidden && !menu?.open;
  function prepare(canvas, g) {
    const box = canvas.getBoundingClientRect();
    const scale = Math.min(2.5, Math.max(1.5, devicePixelRatio));
    canvas.width = Math.round(box.width * scale);
    canvas.height = Math.round(box.height * scale);
    g.setTransform(canvas.width / box.width, 0, 0, canvas.height / box.height, 0, 0);
    return box;
  }
  function line(g, x1, y1, x2, y2, color, weight = 1) {
    g.beginPath();
    g.moveTo(x1, y1); g.lineTo(x2, y2);
    g.strokeStyle = color; g.lineWidth = weight; g.stroke();
  }
  function circle(g, x, y, r, color, weight = 0) {
    g.beginPath(); g.arc(x, y, r, 0, tau);
    if (weight) { g.strokeStyle = color; g.lineWidth = weight; g.stroke(); }
    else { g.fillStyle = color; g.fill(); }
  }
  function glow(g, x, y, r, color) {
    const gradient = g.createRadialGradient(x,y,0,x,y,r);
    gradient.addColorStop(0,color); gradient.addColorStop(1,'rgba(130,183,235,0)');
    circle(g,x,y,r,gradient);
  }
  function paintMap(agent) {
    const {land,coast} = window.HFWORLD;
    const w = Math.min(width * .995, (height - 28) * 2.47);
    const h = w / 2.47, left = (width-w)/2, top = (height-h)/2;
    const project = (u,v) => [left + w * u, top + h*(1-v)];
    const geo = (lon, lat) => project((lon + 180) / 360, (lat + 56) / 136);
    const scale = clamp(w / 740,.6,1.45);
    // The Natural Earth projection in landing-world.js is shared with Andra.
    ctx.font = '10px Inter, sans-serif';
    ctx.fillStyle = '#87919e';
    ctx.textAlign = 'center';
    for (let lon = -150; lon <= 150; lon += 30) {
      const [x] = geo(lon,0);
      line(ctx,x,top,x,top+h,'#d7e1ec16',.65);
      if (lon % 60 === 0 && width >= 480) ctx.fillText(Math.abs(lon)+'°'+(lon ? lon > 0 ? 'E' : 'W' : ''), x, top+h+13);
    }
    for (let lat = -40; lat <= 80; lat += 20) {
      const [,y] = geo(0,lat);
      line(ctx,left,y,left+w,y,lat === 0 ? '#c3d5ea44' : '#d7e1ec17',.7);
      for (let lon = -150; lon <= 150; lon += 30) {
        const [x] = geo(lon,lat);
        line(ctx,x-2,y,x+2,y,'#afbccc4f',.7);
        line(ctx,x,y-2,x,y+2,'#afbccc4f',.7);
      }
    }
    const path = new Path2D();
    for (const ring of coast) {
      for (let i = 0; i < ring.length; i+=2) {
        const [x,y] = project(ring[i],ring[i+1]);
        if (!i || Math.abs(ring[i] - ring[i-2]) > .3) path.moveTo(x,y);
        else path.lineTo(x,y);
      }
    }
    ctx.lineJoin = 'round';
    for (const [stroke,weight] of [['#b9d4eb05',8],['#b2ceeb10',3],['#adbed17f',.72]]) {
      ctx.lineWidth = weight*scale; ctx.strokeStyle = stroke; ctx.stroke(path);
    }
    ctx.fillStyle = '#bcccdc5e';
    for (let k=0;k<land.length;k+=2) {
      const [x,y] = project(land[k],land[k+1]);
      ctx.fillRect(x-.55*scale,y-.55*scale,1.1*scale,1.1*scale);
    }
    const cells = agent.density;
    ctx.globalCompositeOperation = 'source-over';
    for (let k=0;k<cells.length;k+=2) {
      const [x,y] = geo(cells[k]%720/2-179.75, Math.floor(cells[k]/720)/2-89.75);
      const strength = Math.min(1, .24 + Math.log2(cells[k+1])*.135);
      if (strength > .4) glow(ctx,x,y,scale*(2 + 6*strength),'#70a9f21d');
      circle(ctx,x,y,scale*(agent.tool === 'jets' ? 1.65 : .6 + strength*.64),'rgba(161,208,255,'+ (agent.tool === 'jets' ? .87 : strength) +')');
    }
    ctx.globalCompositeOperation = 'source-over';
    points = agent.sites.map(([,lon,lat]) => {
      const [x,y] = geo(lon,lat);
      circle(ctx,x,y,3.4*scale,'#bddcf9bb',.85);
      circle(ctx,x,y,1.4*scale,'#f5fbff');
      return [x,y];
    });
  }

  // One outline for the observed series. The receding lines are a clipped fill,
  // never extrapolated samples. Leave all observations at their true locations.
  function relief(g, coords, bottom) {
    const path = new Path2D();
    for (const [x,y] of coords) path.lineTo(x,y);
    const land = new Path2D(path);
    const x0 = coords[0][0], x1 = coords.at(-1)[0];
    land.lineTo(x1,bottom); land.lineTo(x0,bottom); land.closePath();
    g.save();
    g.clip(land);
    const wash = g.createLinearGradient(0,0,0,bottom);
    wash.addColorStop(0,'#a7bbdc8a');
    wash.addColorStop(.65,'#6e8fa733');
    wash.addColorStop(1,'#26334100');
    g.fillStyle = wash;
    g.fill(land);
    g.lineJoin = 'round';
    const layers = Math.min(70,Math.floor(bottom / 4));
    for (let j=1;j<layers;j++) {
      const t = j/layers, depth = 1-t;
      g.beginPath();
      g.moveTo(x0,coords[0][1]*depth+(bottom+42)*t);
      for (const [x,y] of coords) {
        g.lineTo(x+(x1-x0)*.13*t,y*depth+(bottom+42)*t);
      }
      g.lineWidth=.8;
      g.strokeStyle='rgba(202,225,251,' + .52*depth**3 + ')';
      g.stroke();
    }
    for (let i=1; i<coords.length; i++) {
      const [x0,y0] = coords[i-1], [x1,y1] = coords[i];
      const ticks = Math.max(1,Math.round((x1-x0)/4));
      for (let j=0;j<ticks;j++) {
        const x=x0+(x1-x0)*j/ticks, y=y0+(y1-y0)*j/ticks;
        line(g,x,y,x+(x1-x0)*.28,bottom, j ? '#ecf6ff10' : '#ebf4ff24',.75);
      }
    }
    g.restore();
    g.save();
    g.lineWidth = width < 500 ? 1.6 : 2.05;
    g.lineJoin = 'round';
    g.strokeStyle = '#eef6ff';
    g.shadowColor = '#a2d0ffbe'; g.shadowBlur = 10;
    g.stroke(path);
    g.restore();
    for(const [x,y] of coords) circle(g,x,y,width < 440 ? 1 : 1.55,'#fff');
  }

  function series(g, agent, w, h, mini) {
    const {values, type, unit} = agent;
    const bars = type !== 'line';
    const min = Math.min(...values), max = Math.max(...values);
    const pad = bars ? 0 : (max - min || 1) * .12;
    const low = bars ? Math.min(min,0) : min - pad;
    const high = bars ? Math.max(max,0) : max + pad;
    const top = mini ? 3 : 32, bottom = h-top, left = mini ? 2 : 12, right = mini ? w-2 : w-78;
    const y = v => bottom-(bottom-top)*(v-low)/(high-low || 1);
    const baseline = bars ? y(0) : bottom;
    const step = (right - left) / Math.max(1, values.length - (bars ? 0 : 1));
    const coords = values.map((v,i) => [left+(i+(bars ? .5 : 0))*step,y(v)]);
    if (!mini) {
      g.font = '11px Inter, sans-serif'; g.fillStyle = '#a6aeb9';
      for (let i=0;i<=4;i++) {
        const v = low+(high-low)*i/4, yy = y(v);
        line(g,left,yy,right,yy,'#dde4f222');
        g.fillText(unit === 'views' ? compact.format(v) : number(v,unit).replace(' GW',''),right+8,yy+4);
      }
      g.textAlign = 'left';
      const label = i => type === 'bars' ? 'Rank ' + (i+1) : stamp(agent.labels[i]).split(' · ')[0];
      g.fillText(label(0),left,h-7); g.textAlign = 'right'; g.fillText(label(values.length-1),right,h-7);
      g.textAlign = 'left';
    }
    if (bars) {
      const bw = step*.72;
      if (type === 'pm') line(g,left,baseline,right,baseline,'#e3e9ee88');
      coords.forEach(([x,yy],i) => {
        const tint = values[i] < 0 ? '#d8888d' : type === 'pm' ? '#82bead' : '#b0d3fb';
        if (mini) g.fillStyle = tint;
        else {
          const light = g.createLinearGradient(x,baseline,x,yy);
          light.addColorStop(0,tint + '26');
          light.addColorStop(1,tint + 'c6');
          g.fillStyle = light;
          line(g,x-bw/2,yy,x+bw/2,yy,tint,1.4);
        }
        g.globalAlpha = type === 'bars' ? .95 - .48*i/coords.length : .86;
        g.fillRect(x-bw/2,baseline,bw,yy-baseline || .4);
      });
      g.globalAlpha = 1;
    } else if (!mini) {
      relief(g,coords,bottom);
    } else {
      const linePath = new Path2D();
      for (const [x,yy] of coords) linePath.lineTo(x,yy);
      g.strokeStyle = '#c0cbd7';
      g.lineWidth = 1.15; g.lineJoin = 'round'; g.stroke(linePath);
      const gradient = g.createLinearGradient(0,top,0,bottom);
      gradient.addColorStop(0,'#b0d3fb44'); gradient.addColorStop(1,'#b0d3fb01');
      linePath.lineTo(right,bottom); linePath.lineTo(left,bottom);
      g.fillStyle = gradient; g.fill(linePath);
      circle(g, ...coords.at(-1), 1.7, ice);
    }
    return coords;
  }
  // Both views use open interest as the denominator. Net uses the selected
  // window’s range. The breakdown keeps long and short symmetrical around zero.
  function positionChart(agent) {
    const left = 5, right = width - 52, top = 24, bottom = height - 29;
    const long = agent.long.map((v,i) => 100*v/agent.open[i]);
    const short = agent.short.map((v,i) => -100*v/agent.open[i]);
    const step = (right-left)/agent.values.length;
    const bound = Math.max(10, Math.ceil(Math.max(...long,...short.map(Math.abs))/10)*10);
    const hi = Math.max(...agent.values), lo = Math.min(...agent.values);
    const tick = Math.max(.25, Math.ceil((hi-lo)/4 * 2)/2);
    const start = Math.floor(lo/tick)*tick;
    const end = Math.max(start + tick, Math.ceil(hi/tick)*tick);
    const min = breakdown ? -bound : start, max = breakdown ? bound : end;
    const py = v => top + (bottom-top)*(max-v)/(max-min);
    const px = i => breakdown ? left + (i+.5)*step : left + 5 + i*(right-left-10)/(agent.values.length-1);
    const middle = py(0);
    const coords = agent.values.map((v,i) => [px(i),py(v)]);
    ctx.font = '11px Inter, sans-serif'; ctx.fillStyle = '#a9b3bf';
    ctx.textAlign = 'left';
    for(let v = min; v <= max; v += breakdown ? bound/2 : tick) {
      line(ctx,left,py(v),right,py(v), v ? '#d6dce52e' : '#e8edf475',.8);
      ctx.fillText(v+'%',right+8,py(v)+4);
    }
    const quarter = Math.ceil(agent.values.length / (width < 520 ? 3 : 6));
    const month = new Intl.DateTimeFormat('en-GB',{month:'short',...(weeks === 52 ? {year:'numeric'} : {day:'numeric'}), timeZone:'UTC'});
    for(let i = 0; i < agent.values.length; i+=quarter) {
      if (px(i)+54 > right) break;
      ctx.fillText(month.format(new Date(agent.labels[i])),px(i)-2,height-6);
      line(ctx,px(i),top,px(i),bottom,'#ced8e415',.7);
    }
    if (!breakdown) {
      relief(ctx,coords,bottom);
      return coords;
    }
    const bw = step * (width < 390 ? .77 : .7);
    for(const [serie, color] of [[long,'#96c9fc'],[short,'#8898b2']]) {
      const end = serie === long ? top : bottom;
      const tint = ctx.createLinearGradient(0,middle,0,end);
      tint.addColorStop(0,color+'22'); tint.addColorStop(1,color+'96');
      ctx.fillStyle = tint;
      serie.forEach((v,i) => {
        ctx.fillRect(px(i)-bw/2,middle,bw,py(v)-middle);
        line(ctx,px(i)-bw/2,py(v),px(i)+bw/2,py(v),color+'cc',1);
      });
    }
    const path = new Path2D();
    for (const [x,y] of coords) path.lineTo(x,y);
    ctx.save();
    ctx.lineJoin='round'; ctx.lineWidth=width < 480 ? 1.6 : 2.3;
    ctx.shadowColor='#01050c'; ctx.shadowBlur=5;
    ctx.strokeStyle='#f1f7ff'; ctx.stroke(path); ctx.restore();
    return coords;
  }

  function paint() {
    if (!width || !height) return;
    const agent = agents[index];
    ctx.clearRect(0,0,width,height);
    if (agent.long) points = positionChart(agent);
    else if (agent.sites) paintMap(agent);
    else points = series(ctx,agent,width,height,false);
    pointerX = undefined;
    inspect(current);
  }
  function inspect(i) {
    current = i;
    const agent = agents[index];
    const site = agent.sites?.[i];
    const label = site ? site[0] : agent.type === 'bars' ? agent.labels[i] : stamp(agent.labels[i]);
    const amount = number(site ? site[3] : agent.values[i], agent.unit);
    if (agent.long) {
      el('long').textContent = agent.long[i].toLocaleString('en-US');
      el('short').textContent = agent.short[i].toLocaleString('en-US');
      el('net').textContent = (agent.long[i]-agent.short[i]).toLocaleString('en-US');
    }
    el('reading').textContent = label;
    el('amount').textContent = amount;
    scrub.value = i;
    const contracts = agent.long ? ', ' + el('long').textContent+' long and '+el('short').textContent+' short contracts' : '';
    scrub.setAttribute('aria-valuetext', label + ', ' + amount + contracts);
    [targetX,targetY] = points[i];
    if (!animate() || pointerX === undefined) { pointerX = targetX; pointerY = targetY; }
    draw();
  }
  function draw() {
    if (pointerX === undefined) return;
    pen.clearRect(0,0,width,height);
    const x = pointerX, y = pointerY, r = clamp(width * .052, 19, 48);
    if (agents[index].sites) {
      // A bearing dial follows only the chosen observation. The sweep does
      // not change the location or imply a new event.
      glow(pen,x,y,1.8*r,'#79b5fe4c');
      circle(pen,x,y,r,'#b0d3fb80',.85);
      circle(pen,x,y,r*.7,'#b0d3fb66',.8);
      for (let k=0;k<60;k++) {
        const a = k*tau/60, u = Math.cos(a), v = Math.sin(a);
        const length = k%15 === 0 ? 8 : k%5 === 0 ? 5 : 2;
        line(pen,x+u*r,y+v*r,x+u*(r+length),y+v*(r+length),'#c6ddffab',.8);
      }
      const angle = clock * 1.6;
      // Tiny echoes identify the other selectable sites.
      if (animate()) points.forEach(([px,py],i) => {
        const phase = ((clock * .26 + i * .39) % 1);
        if (i !== current && phase < .24) circle(pen,px,py,3+phase*35,'rgba(180,220,255,'+ (.6-phase*2.5) +')',.9);
      });
      pen.beginPath(); pen.arc(x,y,r,angle-1.2,angle); pen.strokeStyle = '#f6fbff'; pen.lineWidth=1.8; pen.stroke();
      line(pen,x,y,x+r*Math.cos(angle),y+r*Math.sin(angle),'#adcefcab');
    } else {
      pen.save();
      pen.beginPath();
      pen.rect(0,0,width - (agents[index].long ? 48 : 68),height-23);
      pen.clip();
      line(pen,x,24,x,height-32,'#b0d3fbaa');
      glow(pen,x,y,34,'#98c9ff82');
      if (agents[index].long || agents[index].type === 'line') {
        const beam = pen.createLinearGradient(x-49,y,x+49,y);
        beam.addColorStop(0,'#cde4ff00'); beam.addColorStop(.5,'#f5faffc2'); beam.addColorStop(1,'#cde4ff00');
        line(pen,x-49,y,x+49,y,beam,.9);
      }
    }
    const t = clock * .56 % 1;
    circle(pen,x,y,5+t*13,'rgba(191,224,255,' + (1-t)*.85 + ')',1.4);
    circle(pen,x,y,4,'#ffffff');
    if (!agents[index].sites) pen.restore();
  }
  function refresh(now) {
    if (!animate()) return;
    frame = requestAnimationFrame(refresh);
    if (now-last < 33) return;
    const elapsed = Math.min((now-last) || 0,80);
    last = now; clock += elapsed / 1000;
    if (pointerX !== undefined) {
      const ease = 1 - Math.exp(-elapsed / 58);
      pointerX += (targetX-pointerX)*ease;
      pointerY += (targetY-pointerY)*ease;
      draw();
    }
  }
  function playback() {
    cancelAnimationFrame(frame);
    pause.hidden = reduced.matches;
    pause.setAttribute('aria-label',paused ? 'Resume motion' : 'Pause motion');
    atlas.toggleAttribute('data-still', paused || reduced.matches);
    if (animate()) { last = performance.now(); frame = requestAnimationFrame(refresh); }
    else { pointerX = targetX; pointerY = targetY; draw(); }
  }
  function select(i) {
    if (index === i) return;
    const info = atlas.querySelector('.hf-observation');
    if (animate() && info.animate) {
      info.getAnimations().forEach(animation => animation.cancel());
      info.animate([{opacity:.35,transform:'translateY(5px)'},{opacity:1,transform:'none'}],
        {duration:300,easing:'cubic-bezier(.2,.7,.2,1)'});
    }
    index = i;
    const agent = agents[i], row = rows[i];
    chooser.selectedIndex = i;
    el('window').hidden = !agent.long;
    el('counts').hidden = !agent.long;
    el('legend').hidden = !!agent.long;
    el('unit').hidden = !!agent.long;
    contract.parentElement.hidden = !agent.long;
    atlas.dataset.agent = agent.tool;
    rows.forEach((entry,n) => entry.classList.toggle('on',i === n));
    el('agent').textContent = 'Dataset ' + String(i+1).padStart(2,'0') + ' / ' + String(agents.length).padStart(2,'0');
    el('name').textContent = row.querySelector('small').textContent;
    el('value').textContent = row.querySelector('b').textContent;
    el('unit').textContent = row.querySelector('span').textContent;
    el('source').textContent = row.querySelector('em').textContent + ' · ' + stamp(agent.date);
    el('caption').textContent = agent.caption;
    el('open').href = row.href;
    el('open').setAttribute('aria-label','Open ' + el('name').textContent + ' dataset');
    el('legend').textContent = agent.title + (agent.sites ? ' · ' + date.format(new Date(agent.siteDate || agent.date)) : '');
    scrub.max = (agent.sites || agent.values).length - 1;
    scrub.setAttribute('aria-label',agent.title);
    current = agent.sites ? agent.sites.reduce((best,p,n) => p[3] > agent.sites[best][3] ? n : best, 0)
      : agent.type === 'bars' ? 0 : +scrub.max;
    if (agent.long) showContract();
    else paint();
    fadePlot();
  }
  function fadePlot() {
    if (!animate() || !base.animate) return;
    base.getAnimations().forEach(a => a.cancel());
    base.animate([{opacity:.28},{opacity:1}],{duration:360,easing:'ease-out'});
  }
  function choose(i) {
    select(i);
    history.replaceState(history.state, '', '#agent-' + agents[index].tool);
  }
  chooser.onchange = () => choose(chooser.selectedIndex);
  el('prev').onclick = () => choose((index+rows.length-1)%rows.length);
  el('next').onclick = () => choose((index+1)%rows.length);
  pause.onclick = () => { paused = !paused; playback(); };
  rows.forEach((row,i) => {
    // Scroll-induced pointerenter must not override keyboard or touch selection.
    row.addEventListener('pointermove', e => {
      if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) select(i);
    });
    row.addEventListener('focus', () => select(i));
    row.addEventListener('keydown', e => {
      if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      rows[(i+(e.key === 'ArrowRight'?1:-1)+rows.length)%rows.length].focus();
    });
  });
  scrub.oninput = () => inspect(+scrub.value);
  // Point to the nearest monitored site rather than interpolating between
  // non-contiguous places. Range keys and screen readers access every reading.
  const nearest = e => {
    const box = scrub.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
    const distance = ([px,py]) => (px-x)**2 + (agents[index].sites ? (py-y)**2 : 0);
    const i = points.reduce((n,point,k) => distance(point) < distance(points[n]) ? k : n,0);
    if (i !== current) inspect(i);
  };
  scrub.addEventListener('pointerdown', e => {
    e.preventDefault(); scrub.focus({preventScroll:true}); nearest(e);
  });
  scrub.addEventListener('pointermove', e => {
    if (e.pointerType !== 'touch' || e.buttons) nearest(e);
  });
  reduced.addEventListener('change', playback);
  document.addEventListener('visibilitychange',playback);
  if (menu) new MutationObserver(playback).observe(menu,{attributes:true,attributeFilter:['open']});
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; playback(); }).observe(base);
  function resize() {
    ({width,height} = prepare(base,ctx));
    prepare(overlay,pen);
    rows.forEach((row,i) => {
      const canvas = row.querySelector('canvas'), g = canvas.getContext('2d');
      const box = prepare(canvas,g);
      series(g,i === positionIndex ? wti : agents[i],box.width,box.height,true);
    });
    paint();
  }
  atlas.hidden = false;
  function followLink() {
    const target = agents.findIndex(a => '#agent-' + a.tool === location.hash);
    if (target >= 0) select(target);
    else if (index < 0) select(0);
  }
  window.addEventListener('hashchange',followLink);
  followLink();
  resize();
  new ResizeObserver(resize).observe(base);
  new ResizeObserver(resize).observe(rows[0]);
})();
