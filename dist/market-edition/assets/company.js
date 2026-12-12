(function mountCompanyHistoryFigure() {
  const header = document.querySelector('.co .page__head');
  const data = document.querySelector('#co-data');
  if (!header || !data || header.querySelector('.co-history')) return;
  let snapshot;
  try { snapshot = JSON.parse(data.textContent); } catch { return; }
  if (!Array.isArray(snapshot?.hist)) return;
  const history = snapshot.hist.filter(row => Array.isArray(row) && /^\d{4}-\d{2}-\d{2}$/.test(row[0]) &&
    Number.isFinite(Date.parse(row[0])) && Number.isFinite(row[1]) && row[1] > 0);
  if (history.length < 2) return;

  const figure = document.createElement('figure');
  figure.className = 'co-history';
  figure.innerHTML = `
    <figcaption><span>Price history</span><strong></strong></figcaption>
    <div class="co-history__tools">
      <span class="co-history__readout"></span>
      <div role="group" aria-label="Price history period"></div>
    </div>
    <div class="co-history__plot">
      <canvas aria-hidden="true"></canvas>
      <input type="range" min="0" step="1" aria-label="Price on the selected date">
    </div>
    <div class="co-history__period"><time></time><time></time></div>`;
  const canvas = figure.querySelector('canvas');
  const context = canvas.getContext('2d');
  if (!context) return;
  const slider = figure.querySelector('input');
  const readout = figure.querySelector('.co-history__readout');
  const buttons = figure.querySelector('[role=group]');
  const percent = new Intl.NumberFormat('en', {
    style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero'
  });
  const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const decimals = Number.isInteger(snapshot.pd) && snapshot.pd >= 0 && snapshot.pd <= 8 ? snapshot.pd : 2;
  const price = new Intl.NumberFormat('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  // The feed can lead the historical close series. Preserve the separate
  // observation and leave a gap wherever sessions are missing.
  const lastClose = history.at(-1);
  const quoteDay = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'
  });
  let last = lastClose;
  let lastTimestamp = 0;
  function acceptQuote(quote) {
    if (!quote || typeof snapshot.t !== 'string' || quote.t !== snapshot.t.replace(/-([A-Z])$/, '.$1') ||
        quote.currency !== 'USD' || snapshot.cur !== '$' ||
        !Number.isFinite(quote.price) || quote.price <= 0 || !Number.isFinite(quote.time) ||
        quote.time <= lastTimestamp || quote.time * 1000 > Date.now() + 5000) return false;
    const day = quoteDay.format(quote.time * 1000);
    if (day <= lastClose[0]) return false;
    lastTimestamp = quote.time;
    if (last[0] === day && last[1] === quote.price) return false;
    if (last !== lastClose) history.pop();
    last = [day, quote.price];
    history.push(last);
    return true;
  }
  acceptQuote(snapshot.latestQuote);
  let points = history;
  let min, max;

  function draw(index) {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(width * ratio), h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const x = i => 5 + (width - 10) * i / (points.length - 1);
    const y = value => min === max ? height / 2 : height - 8 - (height - 16) * (value - min) / (max - min);
    context.strokeStyle = '#96a7bb42';
    context.lineWidth = 1;
    context.setLineDash([3, 5]);
    context.beginPath();
    for (const level of [8, height / 2, height - 8]) {
      context.moveTo(0, level);
      context.lineTo(width, level);
    }
    context.stroke();
    context.setLineDash([]);
    context.beginPath();
    const endIndex = points.length - (last === lastClose ? 1 : 2);
    for (let i = 0; i <= endIndex; i++) context.lineTo(x(i), y(points[i][1]));
    context.lineJoin = 'round';
    context.strokeStyle = '#d3dce6';
    context.lineWidth = 1.65;
    context.stroke();
    const shade = context.createLinearGradient(0, 0, 0, height);
    shade.addColorStop(0, '#c5d9f03b');
    shade.addColorStop(1, '#9db3ce00');
    context.lineTo(x(endIndex), height);
    context.lineTo(5, height);
    context.fillStyle = shade;
    context.fill();
    if (last !== lastClose) {
      const qx = x(points.length - 1);
      context.setLineDash([2, 4]);
      context.beginPath();
      context.moveTo(x(endIndex), y(lastClose[1]));
      context.lineTo(qx, y(last[1]));
      context.stroke();
      context.setLineDash([]);
      context.beginPath();
      context.arc(qx, y(last[1]), 3, 0, 2 * Math.PI);
      context.fillStyle = '#d3dce6';
      context.fill();
    }
    const cx = x(index), cy = y(points[index][1]);
    context.beginPath();
    context.moveTo(cx, 0);
    context.lineTo(cx, height);
    context.strokeStyle = '#c5d9f066';
    context.lineWidth = 1;
    context.stroke();
    context.beginPath();
    context.arc(cx, cy, 3.5, 0, 2 * Math.PI);
    context.fillStyle = '#f4f8ff';
    context.fill();
  }

  function inspect(index) {
    const [day, close] = points[index];
    const label = date.format(new Date(day)) + ' · ' + (snapshot.cur || '') + price.format(close) +
      (last !== lastClose && index === points.length - 1 ? ' · Quote' : '');
    readout.textContent = label;
    slider.value = index;
    slider.setAttribute('aria-valuetext', label);
    draw(index);
  }

  let activeMonths = 0;
  function period(button, months, preserve = false) {
    activeMonths = months;
    const selected = preserve && slider.valueAsNumber < points.length - 1 ? points[slider.valueAsNumber][0] : null;
    points = history.slice(periodStart(months));
    min = Math.min(...points.map(row => row[1]));
    max = Math.max(...points.map(row => row[1]));
    for (const item of buttons.children) item.setAttribute('aria-pressed', String(item === button));
    figure.querySelector('strong').textContent = percent.format(last[1] / points[0][1] - 1);
    const times = figure.querySelectorAll('time');
    [points[0], last].forEach(([day], i) => {
      times[i].dateTime = day;
      times[i].textContent = date.format(new Date(day));
    });
    slider.max = points.length - 1;
    const index = selected ? points.findIndex(([day]) => day === selected) : -1;
    inspect(index < 0 ? points.length - 1 : index);
  }

  function periodStart(months) {
    if (!months) return 0;
    const end = new Date(last[0]);
    const startDate = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - months, 1));
    const monthEnd = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - months + 1, 0));
    startDate.setUTCDate(Math.min(monthEnd.getUTCDate(), end.getUTCDate()));
    const threshold = startDate.toISOString().slice(0, 10);
    return history.findIndex(row => row[0] >= threshold);
  }
  for (const months of [1, 3, 6, 0]) {
    const start = periodStart(months);
    if (months && (start <= 0 || start >= history.length - 1)) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = months ? months + 'M' : 'All';
    button.setAttribute('aria-label', months ? months + (months === 1 ? ' month' : ' months') : 'Full history');
    button.addEventListener('click', () => period(button, months));
    buttons.append(button);
  }
  buttons.hidden = buttons.children.length < 2;
  slider.addEventListener('input', () => inspect(slider.valueAsNumber));
  slider.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || event.buttons) return;
    const fraction = Math.min(1, Math.max(0, event.offsetX / slider.clientWidth));
    inspect(Math.round(fraction * (points.length - 1)));
  });
  slider.addEventListener('pointerleave', () => {
    if (!slider.matches(':focus')) inspect(points.length - 1);
  });
  slider.addEventListener('blur', () => inspect(points.length - 1));
  header.append(figure);
  period(buttons.lastElementChild, 0);
  window.addEventListener('co-quote', event => {
    if (!acceptQuote(event.detail)) return;
    const active = buttons.querySelector('[aria-pressed="true"]');
    if (periodStart(activeMonths) >= history.length - 1) period(buttons.lastElementChild, 0);
    else period(active, activeMonths, true);
  });
  if ('ResizeObserver' in window) new ResizeObserver(() => draw(slider.valueAsNumber)).observe(canvas);
})();
(function mountCompanyNavigation() {
  const list = document.querySelector('.co-tabs');
  if (!list) return;
  const tabs = [...list.querySelectorAll('[role="tab"]')];
  const panels = new Map(tabs.map(tab => [tab, document.getElementById(tab.getAttribute('aria-controls'))]));

  // Prefer a punctuation boundary over breaking inside a word in a legal name.
  const heading = document.querySelector('.co-head--logo .page__title');
  if (heading && !heading.childElementCount && /\w\(|\)\w/.test(heading.textContent)) {
    const parts = heading.textContent.split(/(\([^()]+\))/).filter(Boolean);
    heading.replaceChildren(parts[0]);
    for (const part of parts.slice(1)) heading.append(document.createElement('wbr'), part);
  }

  const returnsTable = document.querySelector('.co-ret')?.closest('.co-tab__wrap');
  if (returnsTable) {
    const label = returnsTable.closest('section')?.getAttribute('aria-labelledby');
    if (label) {
      returnsTable.setAttribute('role', 'region');
      returnsTable.setAttribute('aria-labelledby', label);
    }
    const setTableFocus = () => { returnsTable.tabIndex = returnsTable.scrollWidth > returnsTable.clientWidth ? 0 : -1; };
    if ('ResizeObserver' in window) new ResizeObserver(setTableFocus).observe(returnsTable);
    else returnsTable.tabIndex = 0;
  }

  function select(active) {
    for (const [tab, panel] of panels) {
      const selected = tab === active;
      tab.tabIndex = selected ? 0 : -1;
      tab.setAttribute('aria-selected', String(selected));
      if (panel) {
        panel.hidden = !selected;
        panel.tabIndex = -1;
        panel.setAttribute('aria-labelledby', tab.id);
      }
    }
    const bounds = list.getBoundingClientRect();
    const button = active.getBoundingClientRect();
    if (button.left < bounds.left) list.scrollLeft += button.left - bounds.left;
    else if (button.right > bounds.right) list.scrollLeft += button.right - bounds.right;
    window.dispatchEvent(new Event('co-tab'));
  }

  function activate(tab) {
    select(tab);
    const key = tab.dataset.tab;
    history.replaceState(null, '', key === 'overview' ? location.pathname + location.search : '#' + key);
  }

  for (const tab of tabs) tab.addEventListener('click', () => activate(tab));
  list.addEventListener('keydown', event => {
    const index = tabs.indexOf(document.activeElement);
    if (index < 0) return;
    const next = { ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length,
      Home: 0, End: tabs.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    activate(tabs[next]);
    tabs[next].focus({ preventScroll: true });
  });

  function fromFragment() {
    let id = location.hash.slice(1);
    try { id = decodeURIComponent(id); } catch { /* Fall back to overview for invalid fragments. */ }
    const target = id && document.getElementById(id);
    const key = (target && target.closest('.co-pane')?.dataset.tab) || id;
    const active = tabs.find(tab => tab.dataset.tab === key) || tabs[0];
    if (!active) return;
    select(active);
    if (target && panels.get(active)?.contains(target)) {
      if (target === panels.get(active)) target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start' });
    }
  }
  window.addEventListener('hashchange', fromFragment);
  fromFragment();

  // The archive advertises monitoring and alerts via placeholder buttons. Offer
  // actions that have a working destination on this specific company's page.
  const actions = document.querySelector('.co-acts');
  if (!actions || actions.querySelectorAll('button[data-soon]').length !== 2) return;
  const replacements = [['price', 'View price history'], ['valuation', 'Explore valuation']].map(([key, label]) => {
    const tab = tabs.find(item => item.dataset.tab === key);
    const panel = panels.get(tab);
    if (!panel) return null;
    const link = document.createElement('a');
    link.className = key === 'price' ? 'btn' : 'btn btn--ghost';
    link.href = '#' + panel.id;
    link.textContent = label;
    return link;
  });
  if (replacements.every(Boolean)) actions.replaceChildren(...replacements);
})(),(function(){"use strict";var S=document.querySelector(".co-logo"),I=S&&S.querySelector("img"),C=null;function j(){var e=I.naturalWidth||300,t=I.naturalHeight||300,n=400/Math.max(e,t),r=Math.max(1,Math.round(e*n)),a=Math.max(1,Math.round(t*n)),i=document.createElement("canvas");i.width=r,i.height=a;var o=i.getContext("2d");o.drawImage(I,0,0,r,a);for(var B=o.getImageData(0,0,r,a).data,M=r,s=a,y=-1,m=-1,w=0,p=0,v=0,d=0,h=0;h<a;h++)for(var f=0;f<r;f++){var x=(h*r+f)*4;if(!(B[x+3]<24)){f<M&&(M=f),f>y&&(y=f),h<s&&(s=h),h>m&&(m=h);var k=B[x],_=B[x+1],b=B[x+2],A=Math.max(k,_,b),l=Math.min(k,_,b),g=.2126*k+.7152*_+.0722*b;w+=g,g<90&&((A?(A-l)/A:0)<.35||b>k&&b>=_)&&d++,p+=A?(A-l)/A:0,v++}}if(y<0)return null;w/=v,p/=v;var R=v/((y+1-M)*(m+1-s));return{darkParts:p>=.12&&d/v>.12&&R<.6,x0:M/r,y0:s/a,x1:(y+1)/r,y1:(m+1)/a,ratio:(y+1-M)/(m+1-s),mono:p<.12?w<110?"dark":w>200?"light":null:null}}function z(){if(C){var e=S.clientWidth,t=S.clientHeight,n=Math.min(e,t*C.m.ratio),r=n/C.m.ratio;C.box.style.width=n+"px",C.box.style.height=r+"px";var a=n/(C.m.x1-C.m.x0),i=r/(C.m.y1-C.m.y0);C.img.style.width=a+"px",C.img.style.height=i+"px",C.img.style.left=-C.m.x0*a+"px",C.img.style.top=-C.m.y0*i+"px"}}function F(){var e;try{e=j()}catch(n){return}if(e){e.mono?S.classList.add("co-logo--mono-"+e.mono):e.darkParts&&S.classList.add("co-logo--dark-parts");var t=document.createElement("span");t.className="co-logo__crop",S.replaceChild(t,I),t.appendChild(I),C={box:t,img:I,m:e},z(),window.addEventListener("resize",z)}}I&&(I.complete&&I.naturalWidth?F():I.addEventListener("load",F));var D=document.getElementById("co-data");if(!D)return;var c=JSON.parse(D.textContent),G="http://www.w3.org/2000/svg",N="\u2212",we=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];function u(e,t,n,r){var a=document.createElementNS(G,e);for(var i in t)t[i]!=null&&a.setAttribute(i,t[i]);return n!=null&&(a.textContent=n),r&&r.appendChild(a),a}function H(e,t,n,r){e.textContent="";var a=u("svg",{class:"chart",viewBox:"0 0 "+t+" "+n,width:t,height:n,role:"img","aria-label":r});return e.appendChild(a),a}function L(e,t,n){var r=Math.abs(e).toFixed(t);return+r==0?0 .toFixed(t)+(n||""):(e>0?"+":N)+r+(n||"")}function T(e){var t=e.split("-");return+t[2]+" "+we[+t[1]-1]+" "+t[0]}var K=c.cur||"$",q=c.fcur||K,ue=c.pd==null?2:c.pd;function ae(e){return K+e.toLocaleString("en-US",{minimumFractionDigits:ue,maximumFractionDigits:ue})}var se=[{k:"pe",n:"P/E, last 12 months",f:function(e){return e.toFixed(1)+"x"},note:"lower is cheaper"},{k:"g",n:"Revenue growth",f:function(e){return L(e,1,"%")},note:"last fiscal year"},{k:"om",n:"Operating margin",f:function(e){return L(e,1,"%").replace("+","")},note:""},{k:"de",n:"Debt to equity",f:function(e){return e.toFixed(0)+"%"},note:"lower is safer"},{k:"dy",n:"Dividend yield",f:function(e){return e.toFixed(2)+"%"},note:""}],de=document.getElementById("co-peers"),ee=document.getElementById("co-peers-read"),pe=c.peers.filter(function(e){return e.t===c.t})[0];function Ee(){var e=de.clientWidth;if(e){var t=60,n=8,r=se.length*t,a=H(de,e,r,c.name+" against "+(c.peers.length-1)+" companies on five measures"),i=[];se.forEach(function(o,B){var M=c.peers.filter(function(b){return b[o.k]!=null}),s=M.map(function(b){return b[o.k]}).sort(function(b,A){return b-A}),y=B*t;u("text",{class:"chart__value",x:0,y:y+16,"font-weight":550},o.n,a);var m=pe[o.k],w=u("text",{class:"chart__label",x:e,y:y+16,"text-anchor":"end"},null,a);if(m==null)w.textContent=e<520?"n/a":c.name+": n/a";else{e>=520&&u("tspan",{},c.name+" ",w);var p=o.f(m);u("tspan",{class:o.k==="g"&&/^[+\u2212]/.test(p)?p[0]==="+"?"mv--up":"mv--down":null,fill:o.k==="g"&&/^[+\u2212]/.test(p)?p[0]==="+"?"var(--up-text)":"var(--down-text)":null},p,w),e>=520&&o.note&&u("tspan",{},", "+o.note,w)}var v=y+40;if(u("line",{class:"grid-line",x1:0,x2:e-n,y1:v,y2:v},null,a),!(s.length<2)){var d=s[Math.floor((s.length-1)*.05)],h=s[Math.ceil((s.length-1)*.95)];h===d&&(d-=1,h+=1);var f=function(b){return 8+(e-n-16)*(Math.max(d,Math.min(h,b))-d)/(h-d)},x=s[Math.floor(s.length/2)];if(u("line",{x1:f(x),x2:f(x),y1:v-8,y2:v+8,stroke:"var(--ink-3)","stroke-dasharray":"2 2"},null,a),M.forEach(function(b){if(b.t!==c.t){var A=b[o.k]<d||b[o.k]>h,l=u("circle",{cx:f(b[o.k]),cy:v,r:5,fill:"var(--ground)",stroke:"var(--ink-3)","stroke-width":1.5},null,a);A&&l.setAttribute("stroke-dasharray","2 1.5");var g=o.n+": "+b.n+" "+o.f(b[o.k])+". Median "+o.f(x)+".";u("title",{},g,l),i.push({c:l,text:g})}}),m!=null){var k=u("circle",{cx:f(m),cy:v,r:6.5,fill:"var(--ink)",stroke:"var(--ground)","stroke-width":2},null,a),_=o.n+": "+c.name+" "+o.f(m)+". Median "+o.f(x)+".";u("title",{},_,k),i.push({c:k,text:_})}}}),i.forEach(function(o){o.c.style.cursor="pointer",o.c.addEventListener("pointerenter",function(){W(ee,o.text)}),o.c.addEventListener("click",function(){W(ee,o.text)})}),ee.textContent||(ee.textContent="Dashed tick: the median. A dashed dot sits beyond the axis, which spans the middle 90% of values.")}}var O=c.dcf,fe=document.getElementById("co-val"),Y=document.getElementById("co-g"),te=document.getElementById("co-r"),J=document.getElementById("co-tg"),re=Y?{g:Y.value,r:te.value,t:J.value}:null;function ne(e,t,n){for(var r=O.fcf,a=0,i=[],o=1;o<=10;o++){var B=o<=5?e:e+(n-e)*(o-5)/5;r=r*(1+B/100);var M=r/Math.pow(1+t/100,o);a+=M,i.push(M)}var s=r*(1+n/100)/(t/100-n/100)/Math.pow(1+t/100,10);return{ps:(a+s-O.net_debt)/O.shares,flows:i,pv:a,tv:s}}function Me(e,t){var n=-30,r=120;if(ne(r,e,t).ps<c.price||ne(n,e,t).ps>c.price)return null;for(var a=0;a<60;a++){var i=(n+r)/2;ne(i,e,t).ps<c.price?n=i:r=i}return(n+r)/2}function Be(e){var t=fe.clientWidth;if(t){var n=170,r=18,a=22,i=e.flows.concat([e.tv]),o=Math.max.apply(null,i.map(function(s){return Math.max(s,0)}))||1,B=t/i.length,M=H(fe,t,n,"Each year's cash flow and the value after year 10, in today's money");u("line",{class:"grid-line",x1:0,x2:t,y1:n-a,y2:n-a},null,M),i.forEach(function(s,y){var m=y===i.length-1,w=Math.max(1,(n-r-a)*Math.max(s,0)/o),p=y*B+3,v=Math.max(2,B-6),d=u("rect",{x:p,y:n-a-w,width:v,height:w,fill:m?"var(--chart-line)":"var(--chart-fill)",stroke:"var(--chart-line)","stroke-width":1},null,M);u("title",{},(m?"Value after year 10":"Year "+(y+1)+" cash flow")+", today's money: "+K+s.toFixed(1)+"bn",d),u("text",{class:"chart__label",x:p+v/2,y:n-6,"text-anchor":"middle"},m?"After 10":String(y+1),M),(y===0||y===9||m)&&u("text",{class:"chart__value",x:p+v/2,y:n-a-w-5,"text-anchor":"middle"},K+s.toFixed(0)+"bn",M)})}}function le(){var e=+Y.value,t=+te.value,n=+J.value;n>t-1&&(n=t-1,J.value=n),document.getElementById("co-g-o").textContent=L(e,1,"%")+" a year",document.getElementById("co-r-o").textContent=t.toFixed(2)+"%",document.getElementById("co-tg-o").textContent=n.toFixed(2)+"% a year";var r=ne(e,t,n),a=(r.ps/c.price-1)*100,i=document.getElementById("co-fv"),o=document.getElementById("co-fv-c");r.ps<=0?(i.textContent="Below zero",o.textContent="Debt outweighs the cash flows on these assumptions."):(i.textContent=ae(r.ps).replace(/\.\d+$/,""),o.textContent=Math.abs(a).toFixed(0)+"% "+(a>=0?"above":"below")+" the "+ae(c.price)+" close. "+Math.round(r.tv/(r.pv+r.tv)*100)+"% of it comes after year 10.");var B=Me(t,n);document.getElementById("co-ig").textContent=B==null?"Out of range":L(B,1,"%")+" a year",document.getElementById("co-ig-c").textContent="Cash flow growth in years 1 to 5 that makes the model equal the price, at a "+t.toFixed(2)+"% discount rate."+(O.cagr!=null?" Over the last three fiscal years free cash flow grew "+L(O.cagr,1,"%")+" a year.":""),Be(r)}O&&Y&&([Y,te,J].forEach(function(e){e.addEventListener("input",le)}),document.getElementById("co-reset").addEventListener("click",function(){Y.value=re.g,te.value=re.r,J.value=re.t,le()}));var ie=document.getElementById("co-flow");function ke(){var e=c.comp,t=ie?ie.clientWidth:0;if(!(!t||!e)){var n=e.parts.map(function(f,x){return{n:f[0],v:f[1],cls:"down",op:Math.max(.35,1-x*.16)}});e.ni>0&&n.push({n:"Net income",v:e.ni,cls:"up",op:1});var r=n.reduce(function(f,x){return f+x.v},0),a=26,i=40,o=4,B=22,M=o+i+B+n.length*a+(e.ni<0?a:0),s=H(ie,t,M,"Of revenue of "+q+e.rev.toFixed(1)+"bn in the year to "+c.fy+": "+n.map(function(f){return f.n+" "+q+f.v.toFixed(1)+"bn"}).join(", ")),y=0;if(n.forEach(function(f){var x=t*f.v/r,k=u("rect",{class:f.cls,x:y,y:o,width:Math.max(1,x-1),height:i,opacity:f.op},null,s);u("title",{},f.n+": "+q+f.v.toFixed(1)+"bn, "+(f.v/e.rev*100).toFixed(1)+"% of revenue",k),x>44&&u("text",{class:"co-seg",x:y+8,y:o+i/2+4},(f.v/e.rev*100).toFixed(0)+"%",s),y+=x}),e.extra>0||e.ni<0){var m=t*e.rev/r;u("line",{x1:m,x2:m,y1:o-4,y2:o+i+6,stroke:"var(--ink)","stroke-width":1.5},null,s),u("text",{class:"chart__label",x:Math.min(m,t-4),y:o+i+18,"text-anchor":m>t-80?"end":"middle"},"Revenue",s)}var w=o+i+B,p=t<520,v=p?t:t-130,d=t;if(n.forEach(function(f,x){var k=w+x*a;u("rect",{class:f.cls,x:0,y:k+5,width:12,height:12,opacity:f.op},null,s),u("text",{class:"chart__value",x:22,y:k+15,"font-weight":f.cls==="up"?600:400},f.n,s);var _=(f.v/e.rev*100).toFixed(0)+"%";if(p){var b=u("text",{class:"chart__value",x:v,y:k+15,"text-anchor":"end"},q+f.v.toFixed(1)+"bn",s);u("tspan",{class:"chart__label"},"  "+_,b)}else u("text",{class:"chart__value",x:v,y:k+15,"text-anchor":"end"},q+f.v.toFixed(1)+"bn",s),u("text",{class:"chart__label",x:d,y:k+15,"text-anchor":"end"},_+" of revenue",s);u("line",{class:"grid-line",x1:0,x2:t,y1:k+a-2,y2:k+a-2},null,s)}),e.ni<0){var h=w+n.length*a;u("text",{class:"chart__value",x:22,y:h+15,"font-weight":600},"Net loss",s),u("text",{class:"chart__value mv--down",x:v,y:h+15,"text-anchor":"end"},N+q+Math.abs(e.ni).toFixed(1)+"bn",s)}}}function W(e,t){e.textContent="",t.split(/([+−]\d[\d,.]*%)/).forEach(function(n){if(n)if(/^[+−]\d/.test(n)&&/%$/.test(n)){var r=document.createElement("span");r.className=n[0]==="+"?"mv--up":"mv--down",r.textContent=n,e.appendChild(r)}else e.appendChild(document.createTextNode(n))})}function he(e){var t=Math.pow(10,Math.floor(Math.log10(e||1))),n=e/t;return(n<=1?1:n<=2?2:n<=2.5?2.5:n<=5?5:10)*t}function U(e,t,n,r,a){var i=e?e.clientWidth:0;if(!i)return;a=a||{};var o=a.h||Math.max(180,Math.min(260,i*.42)),B=16,M=24,s=46,y=[];if(r.forEach(function(l){l.vals.forEach(function(g){g!=null&&y.push(g)})}),!y.length){e.textContent="";return}var m=Math.max(0,Math.max.apply(null,y)),w=Math.min(0,Math.min.apply(null,y)),p=he((m-w)/4);m=Math.ceil(m/p)*p,w=Math.floor(w/p)*p,m===w&&(m=w+p);for(var v=function(l){return B+(o-B-M)*(m-l)/(m-w)},d=H(e,i,o,a.label||""),h=w;h<=m+p/2;h+=p)u("line",{class:Math.abs(h)<p/1e6?"zero-line":"grid-line",x1:0,x2:i-s,y1:v(h),y2:v(h)},null,d),u("text",{class:"chart__label",x:i-s+6,y:v(h)+4},(a.fmt||String)(h),d);var f=r.filter(function(l){return l.type!=="line"}),x=(i-s)/n.length,k=x*.72,_=k/f.length,b=u("rect",{class:"hover-band",x:0,y:B,width:x,height:o-B-M,opacity:0},null,d);d.insertBefore(b,d.firstChild),n.forEach(function(l,g){var R=g*x+(x-k)/2;f.forEach(function(E,P){var $=E.vals[g];if($!=null){var qe=Math.min(v($),v(0)),Pe=Math.max(1,Math.abs(v($)-v(0))),Z=u("rect",{class:E.cls,x:R+P*_+1,y:qe,width:Math.max(2,_-2),height:Pe},null,d);E.cls==="fill"&&(Z.setAttribute("fill","var(--chart-fill)"),Z.setAttribute("stroke","var(--chart-line)")),E.cls==="hollow"&&(Z.setAttribute("fill","none"),Z.setAttribute("stroke","var(--chart-line)"),Z.setAttribute("stroke-dasharray","3 2"))}}),u("text",{class:"chart__label",x:g*x+x/2,y:o-6,"text-anchor":"middle"},i<480&&n.length>5?l.replace(/^(\w{3}) \d\d(\d\d)$/,"$1 $2"):l,d)}),r.filter(function(l){return l.type==="line"}).forEach(function(l){var g=[];l.vals.forEach(function(R,E){R!=null&&g.push([E*x+x/2,v(R)])}),g.length>1&&u("path",{class:"line",d:"M"+g.map(function(R){return R[0].toFixed(1)+" "+R[1].toFixed(1)}).join(" L")},null,d),g.forEach(function(R){u("circle",{class:"dot",cx:R[0],cy:R[1],r:3.5},null,d)})});function A(l){l=Math.max(0,Math.min(n.length-1,l)),b.setAttribute("x",l*x),b.setAttribute("opacity",1),t&&W(t,n[l]+": "+r.map(function(g){return g.name+" "+(g.vals[l]==null?"n/a":(a.fmtRead||a.fmt||String)(g.vals[l],g))}).join(", ")+(a.extra?a.extra(l):""))}d.setAttribute("tabindex","0"),d.addEventListener("pointermove",function(l){var g=d.getBoundingClientRect();A(Math.floor((l.clientX-g.left)/(g.width*(i-s)/i)*n.length))}),d.addEventListener("keydown",function(l){var g=+b.getAttribute("x")/x,R={ArrowLeft:-1,ArrowRight:1}[l.key];R&&(l.preventDefault(),A(Math.round(g)+R))}),A(n.length-1)}var X=function(e){return(e<0?N:"")+q+Math.abs(e).toLocaleString("en-US",{maximumFractionDigits:Math.abs(e)<10?1:0})+"bn"},Q=function(e){return(e<0?N:"")+q+Math.abs(e).toLocaleString("en-US",{maximumFractionDigits:1})};function ve(e,t,n){var r=e[t],a=e[t-n];return r==null||a==null||a<=0?null:(r/a-1)*100}function Ae(){var e=c.years;e&&U(document.getElementById("co-years"),document.getElementById("co-years-read"),e.years,[{name:"Revenue",vals:e.rev,cls:"fill"},{name:"Net income",vals:e.ni,cls:"bar"}],{fmt:Q,fmtRead:X,label:c.name+" revenue and net income by fiscal year",extra:function(t){var n=ve(e.rev,t,1),r=e.rev[t]&&e.ni[t]!=null?e.ni[t]/e.rev[t]*100:null;return(r!=null?", net margin "+r.toFixed(1)+"%":"")+(n!=null?". Revenue "+L(n,1,"%")+" on the year before":"")}})}function Fe(){var e=c.quarters;if(e){var t=document.getElementById("co-q-read"),n=function(a){var i=ve(e.rev,a,4);return i!=null?". Revenue "+L(i,1,"%")+" on a year earlier":""},r=[{name:"Revenue",vals:e.rev,cls:"fill"}];U(document.getElementById("co-qrev"),t,e.labels,r,{fmt:Q,fmtRead:X,h:190,label:"Quarterly revenue",extra:n}),U(document.getElementById("co-qeps"),t,e.labels,[{name:"EPS",vals:e.eps,cls:"bar"}],{fmt:function(a){return(a<0?N:"")+q+Math.abs(a).toFixed(a%1?2:0)},h:190,label:"Quarterly diluted EPS",fmtRead:function(a){return(a<0?N:"")+q+Math.abs(a).toFixed(2)}}),W(t,e.labels[e.labels.length-1]+": Revenue "+(e.rev[e.rev.length-1]==null?"n/a":X(e.rev[e.rev.length-1]))+", EPS "+(e.eps[e.eps.length-1]==null?"n/a":q+e.eps[e.eps.length-1].toFixed(2))+n(e.labels.length-1))}}function _e(){var e=c.years;e&&U(document.getElementById("co-cash"),document.getElementById("co-cash-read"),e.years,[{name:"Cash from operations",vals:e.ocf,cls:"fill"},{name:"Capital spending",vals:e.capex,cls:"down"},{name:"Free cash flow",vals:e.fcf,cls:"bar"}],{fmt:Q,fmtRead:X,label:c.name+" cash flow by fiscal year"})}function Ie(){var e=c.years;if(e){var t=[];e.cash.some(function(n){return n!=null})&&t.push({name:"Cash and investments",vals:e.cash,cls:"fill"}),t.push({name:"Debt",vals:e.debt,cls:"bar"}),t.push({name:"Equity",vals:e.equity,cls:"hollow"}),U(document.getElementById("co-bs"),document.getElementById("co-bs-read"),e.years,t,{fmt:Q,fmtRead:X,label:c.name+" cash, debt and equity by fiscal year"})}}function Ce(){var e=c.years;e&&U(document.getElementById("co-sh"),document.getElementById("co-sh-read"),e.years,[{name:"Dividends",vals:e.div.map(function(t){return t==null?0:t}),cls:"bar"},{name:"Buybacks",vals:e.buy.map(function(t){return t==null?0:t}),cls:"fill"},{name:"Net income",vals:e.ni,type:"line"}],{fmt:Q,fmtRead:X,label:c.name+" dividends and buybacks against net income",extra:function(t){var n=(e.div[t]||0)+(e.buy[t]||0);return e.ni[t]>0?". Paid out "+(n/e.ni[t]*100).toFixed(0)+"% of net income":""}})}function me(e,t,n,r){var a=e?e.clientWidth:0;if(!a||!n||n.length<2)return;var i=r.h||Math.max(180,Math.min(260,a*.38)),o=10,B=24,M=46,s=n.map(function(l){return l[1]}),y=Math.min.apply(null,s.concat(r.ref!=null?[r.ref]:[])),m=Math.max.apply(null,s.concat(r.ref!=null?[r.ref]:[]));r.floor0&&(m=Math.max(m,0));var w=he((m-y)/4||1);y=Math.floor(y/w)*w,m=Math.ceil(m/w)*w;for(var p=function(l){return(a-M)*l/(n.length-1)},v=function(l){return o+(i-o-B)*(m-l)/(m-y)},d=H(e,a,i,r.label),h=y;h<=m+w/2;h+=w)u("line",{class:"grid-line",x1:0,x2:a-M,y1:v(h),y2:v(h)},null,d),u("text",{class:"chart__label",x:a-M+6,y:v(h)+4},r.fmt(h),d);var f=r.monthly?function(l){return T(l).replace(/^\d+ /,"")}:T;u("text",{class:"chart__label",x:0,y:i-6},f(n[0][0]),d),u("text",{class:"chart__label",x:a-M,y:i-6,"text-anchor":"end"},f(n[n.length-1][0]),d);var x="M"+n.map(function(l,g){return p(g).toFixed(1)+" "+v(l[1]).toFixed(1)}).join(" L");r.area&&u("path",{d:x+" L"+p(n.length-1).toFixed(1)+" "+v(0)+" L0 "+v(0)+" Z",class:"band-down"},null,d),r.ref!=null&&u("line",{class:"ref",x1:0,x2:a-M,y1:v(r.ref),y2:v(r.ref)},null,d),u("path",{class:"line",d:x},null,d);var k=u("line",{class:"cross",y1:o,y2:i-B},null,d),_=u("circle",{class:"dot",r:3.5},null,d),b=n.length-1;function A(l){b=Math.max(0,Math.min(n.length-1,l)),k.setAttribute("x1",p(b)),k.setAttribute("x2",p(b)),_.setAttribute("cx",p(b)),_.setAttribute("cy",v(n[b][1])),t&&W(t,r.read(n[b]))}d.setAttribute("tabindex","0"),d.addEventListener("pointermove",function(l){var g=d.getBoundingClientRect();A(Math.round((l.clientX-g.left)/(g.width*(a-M)/a)*(n.length-1)))}),d.addEventListener("keydown",function(l){var g={ArrowLeft:-1,ArrowRight:1}[l.key];g&&(l.preventDefault(),A(b+g))}),A(b)}function Re(){var e=c.pe;if(e){var t=e.reduce(function(n,r){return n+r[1]},0)/e.length;me(document.getElementById("co-pe"),document.getElementById("co-pe-read"),e,{ref:t,monthly:!0,label:c.name+" P/E over time against its average of "+t.toFixed(1)+"x",fmt:function(n){return n.toFixed(0)+"x"},read:function(n){return T(n[0]).replace(/^\d+ /,"")+": P/E "+n[1].toFixed(1)+"x, average "+t.toFixed(1)+"x"}})}}function Le(){c.risk&&me(document.getElementById("co-dd"),document.getElementById("co-dd-read"),c.risk.dd,{area:!0,floor0:!0,label:c.name+" below its highest close so far, over the past year",fmt:function(e){return(e<0?N:"")+Math.abs(e).toFixed(0)+"%"},read:function(e){return T(e[0])+": "+(e[1]<-.05?L(e[1],1,"%")+" below the high so far":"at its high so far")}})}var xe=document.getElementById("co-ctx"),Se=document.getElementById("co-ctx-read"),V={},ge=c.bn||"S&P 500";(c.bench||c.spx||[]).forEach(function(e){V[e[0]]=e[1]});var oe=c.hist.filter(function(e){return V[e[0]]!=null});function De(){var e=xe.clientWidth;if(!e)return;var t=oe.length>1?oe:c.hist,n=oe.length>1,r=Math.max(200,Math.min(300,e*.4)),a=42,i=10,o=24,B=t[0][1],M=n?V[t[0][0]]:null,s=t.map(function(E){return E[1]/B*100}),y=n?t.map(function(E){return V[E[0]]/M*100}):[],m=s.concat(y),w=Math.floor(Math.min.apply(null,m)/10)*10,p=Math.ceil(Math.max.apply(null,m)/10)*10,v=function(E){return(e-a)*E/(t.length-1)},d=function(E){return i+(r-i-o)*(1-(E-w)/(p-w))},h=H(xe,e,r,c.name+" "+L(s[s.length-1]-100,1,"%")+(n?" and the "+ge+" "+L(y[y.length-1]-100,1,"%"):"")+" over the year");h.setAttribute("tabindex","0");var f=[10,20,25,50,100,200].filter(function(E){return(p-w)/E<=6})[0]||500;w=Math.floor(w/f)*f,p=Math.ceil(p/f)*f;for(var x=w;x<=p;x+=f)u("line",{class:x===100?"ref":"grid-line",x1:0,x2:e-a,y1:d(x),y2:d(x)},null,h),u("text",{class:"chart__label",x:e-a+6,y:d(x)+4},String(x),h);u("text",{class:"chart__label",x:0,y:r-6},T(t[0][0]),h),u("text",{class:"chart__label",x:e-a,y:r-6,"text-anchor":"end"},T(t[t.length-1][0]),h);var k=function(E){return E.map(function(P,$){return($?"L":"M")+v($).toFixed(1)+" "+d(P).toFixed(1)}).join("")};n&&u("path",{d:k(y),fill:"none",stroke:"var(--ink-3)","stroke-width":1.5,"stroke-dasharray":"4 3"},null,h),u("path",{class:"line",d:k(s)},null,h);var _=u("line",{class:"cross",y1:i,y2:r-o},null,h),b=u("circle",{class:"dot",r:3.5},null,h),A=n?u("circle",{r:3,fill:"var(--ink-3)"},null,h):null,l=t.length-1;function g(E){l=Math.max(0,Math.min(t.length-1,E)),_.setAttribute("x1",v(l)),_.setAttribute("x2",v(l)),b.setAttribute("cx",v(l)),b.setAttribute("cy",d(s[l])),A&&(A.setAttribute("cx",v(l)),A.setAttribute("cy",d(y[l]))),W(Se,T(t[l][0])+": "+c.name+" "+ae(t[l][1])+" ("+L(s[l]-100,1,"%")+")"+(n?", "+ge+" "+V[t[l][0]].toLocaleString("en-US",{maximumFractionDigits:0})+" ("+L(y[l]-100,1,"%")+")":""))}function R(E){var P=h.getBoundingClientRect();return Math.round((E.clientX-P.left)/(P.width*(e-a)/e)*(t.length-1))}h.addEventListener("pointermove",function(E){g(R(E))}),h.addEventListener("pointerdown",function(E){g(R(E))}),h.addEventListener("keydown",function(E){var P={ArrowLeft:-1,ArrowRight:1}[E.key];E.key==="Home"&&(P=-t.length),E.key==="End"&&(P=t.length),P&&(E.preventDefault(),g(l+P))}),g(l)}function ce(){Ee(),O&&Y&&le(),ke(),De(),Ae(),Fe(),_e(),Ie(),Ce(),Re(),Le()}ce(),window.addEventListener("co-tab",function(){setTimeout(ce,0)});var ye,be=document.querySelector(".co__body");"ResizeObserver"in window&&be&&new ResizeObserver(function(){clearTimeout(ye),ye=setTimeout(ce,80)}).observe(be)})();
