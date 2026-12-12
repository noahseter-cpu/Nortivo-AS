import {html} from './components.mjs';
import {terminalPath} from './base-path.mjs';

// Series order and fragment names match the public positioning desk.
const contracts = [
  ['gold','Gold'], ['nasdaq','E-mini Nasdaq-100'], ['wti','WTI crude oil'], ['bitcoin','Bitcoin'],
  ['sp500','E-mini S&P 500'], ['euro','Euro'], ['copper','Copper'], ['yen','Japanese yen']
];
const hub = '/hedge-fund-data/';
const jump = html`<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M3 13 13 3M3 3h10v10"/></svg>`;
const day = new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'});
const date = iso => day.format(new Date(iso));
const percent = v => v.toFixed(2)+'%';
const difference = (values,i) => i ? Math.round((values[i]-values[i-1])*100)/100 : null;
const signed = v => v==null ? '—' : (v>0?'+':'') + v.toFixed(2);
const direction = v => v>0 ? 'up' : v<0 ? 'down' : 'flat';
const time = iso => html`<time datetime="${iso}">${date(iso)}</time>`;

function directory(desks) {
  const labels = {
    insiders:desks.insiders?.text?.includes('sales')?'Net insider sales':'Net insider buys',
    predictions:'24h prediction volume', power:'US power demand', jets:'Business jets',
    attention:'Wiki views · 24h', orbit:'Heat detections', ships:'Vessel positions'
  };
  return html`<nav class="mk-directory" aria-label="Other public datasets">
    ${Object.entries(labels).map(([key,name]) => {
      const row = desks[key];
      if(!row?.value || !Number.isFinite(Date.parse(row.date))) return '';
      return html`<a href="${hub}${key}/"><img src="${terminalPath('/assets/market-'+key+'.svg')}" width="19" height="19" alt="">
        <span>${name}</span><strong>${row.value}</strong>${time(row.date)}${jump}</a>`;
    })}
  </nav>`;
}

function scale(values) {
  // Round outwards so neither series is clipped. Both use one percentage axis.
  const min=Math.min(...values), max=Math.max(...values), span=max-min || 1;
  const base=10**Math.floor(Math.log10(span/4));
  const step=base*[1,2,2.5,5,10].find(k=>k*base>=span/4);
  const bottom=Math.floor((min-span*.04)/step), top=Math.ceil((max+span*.04)/step);
  const ticks=Array.from({length:top-bottom+1},(_,i)=>Number(((bottom+i)*step).toFixed(3)));
  return {ticks,y:value=>100*(top-value/step)/(top-bottom)};
}

function line(values,y) {
  return values.map((v,i)=>(i?'L':'M')+(100*i/(values.length-1)).toFixed(3)+' '+y(v).toFixed(3)).join(' ');
}

function spark(values) {
  const min=Math.min(...values), span=Math.max(...values)-min;
  return html`<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path
    d="${line(values,v=>span?96-92*(v-min)/span:50)}" fill="none" stroke="currentColor"
    stroke-width="1.3" vector-effect="non-scaling-stroke"/></svg>`;
}

function plot(values,other,dates,axis) {
  const path=line(values,axis.y);
  const ticks=Array.from({length:5},(_,i)=>Math.round(i*(values.length-1)/4));
  return html`<div class="mk-axis">
    ${axis.ticks.map(t=>html`<span class="${t===0?'mk-zero':''}" data-y="${axis.y(t)}"><b>${t}%</b></span>`)}
    ${ticks.map(i=>html`<time datetime="${dates[i]}" data-x="${i*100/(values.length-1)}">${date(dates[i]).slice(0,-5)}</time>`)}
  </div><svg viewBox="0 0 100 100" preserveAspectRatio="none">
    <defs><linearGradient id="mk-ice" x1="0" y1="0" x2="0" y2="1">
      <stop stop-color="currentColor" stop-opacity=".25"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/>
    </linearGradient></defs>
    <path d="${path}L100 100H0Z" fill="url(#mk-ice)"/>
    ${other ? html`<path d="${line(other,axis.y)}" fill="none" stroke="var(--mk-alt)" stroke-dasharray="5 3" stroke-width="1.6" vector-effect="non-scaling-stroke"/>` : ''}
    <path d="${path}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/>
  </svg>`;
}

export function mountMarkets(root,readings) {
  const {dates,series,desks}=readings||{};
  if(!desks || !Array.isArray(dates) || dates.length<52 || dates.some(d=>!Number.isFinite(Date.parse(d))) ||
     !contracts.every((_,i)=>Array.isArray(series?.[i]) && series[i].length===dates.length && series[i].every(Number.isFinite))) {
    root.innerHTML=html`<h1>Futures positioning</h1><p>Weekly reports are unavailable. <a href="${hub}">Open the data hub ${jump}</a></p>`;
    return;
  }
  let current=0, comparison=null, weeks=52, axis;
  const last=dates.length-1;
  const options=contracts.map(([id,name])=>html`<option value="${id}">${name}</option>`);
  root.innerHTML=html`
    <header class="mk-heading">
      <div><h1>Futures positioning</h1><p>Net speculative positions as a share of open interest</p></div>
      <span>Public CFTC reports · ${time(dates[last])}</span>
    </header>
    <div class="mk-main">
      <section class="mk-detail" aria-label="Position history">
        <div class="mk-row">
          <div class="mk-picker">
            <h2 class="mk-name"></h2>
            <select aria-label="Futures contract">${options}</select>
          </div>
          <div class="mk-period" role="group" aria-label="Chart window">
            ${[13,26,52].map(n=>html`<button type="button" data-weeks="${n}" aria-label="${n} weeks">${n}W</button>`)}
          </div>
        </div>
        <div class="mk-quote"><strong></strong><span></span><time></time></div>
        <div class="mk-chart">
          <div class="mk-plot" aria-hidden="true"></div>
          <div class="mk-cursor" aria-hidden="true"><i></i><i></i></div>
          <input type="range" aria-label="Weekly report" step="1" max="${last}" value="${last}">
        </div>
        <div class="mk-row mk-bottom">
          <div class="mk-compare">
            <select aria-label="Compare with another contract"><option value="">Compare with…</option>
              ${options}
            </select><span></span>
          </div>
          <a class="mk-report">Positioning desk ${jump}</a>
        </div>
      </section>
      <section class="mk-watch" aria-label="Latest weekly positions">
        <div><span>Contract</span><span class="mk-lookback"></span><span>Net</span><span title="Weekly change in percentage points">1W (pp)</span></div>
        ${contracts.map(([id,name],index)=>{
          const data=series[index],delta=difference(data,last);
          return html`<button type="button" data-contract="${id}">
            <span>${name}</span><span aria-hidden="true"></span><span>${percent(data[last])}</span><span data-move="${direction(delta)}">${signed(delta)}</span>
          </button>`;
        })}
      </section>
    </div>
    <div class="mk-row mk-subhead"><h2>Other datasets</h2><a href="${hub}">Data hub ${jump}</a></div>
    ${directory(desks)}`;

  const get=selector=>root.querySelector(selector);
  const slider=get('.mk-chart input'), cursor=get('.mk-cursor'), compare=get('.mk-compare select');
  const quote=get('.mk-quote strong'), delta=get('.mk-quote span'), dateLabel=get('.mk-quote time');
  const picker=get('.mk-picker select');
  const choices=[...root.querySelectorAll('button[data-contract]')];
  const ranges=[...root.querySelectorAll('button[data-weeks]')];

  function inspect(i) {
    const value=series[current][i], change=difference(series[current],i);
    const other=comparison===null ? null : series[comparison][i];
    const detail=other===null ? '' : ', '+contracts[comparison][1]+' '+percent(other);
    slider.value=String(i);
    slider.setAttribute('aria-valuetext',date(dates[i])+', '+contracts[current][1]+' '+percent(value)+detail);
    cursor.style.left=100*(i-Number(slider.min))/(weeks-1)+'%';
    cursor.firstElementChild.style.top=axis.y(value)+'%';
    cursor.lastElementChild.hidden=other===null;
    if(other!==null)cursor.lastElementChild.style.top=axis.y(other)+'%';
    quote.textContent=percent(value);
    delta.textContent=change===null?'':signed(change)+' pp · 1w';
    delta.dataset.move=direction(change);
    dateLabel.dateTime=dates[i];
    dateLabel.textContent=date(dates[i]);
    get('.mk-compare span').textContent=other===null?'':percent(other);
  }

  function draw() {
    const [id,name]=contracts[current];
    get('.mk-name').textContent=name;
    picker.value=id;
    get('.mk-report').href=hub+'positioning/#'+id;
    get('.mk-lookback').textContent=weeks+'W';
    slider.min=String(last-weeks+1);
    for(const b of ranges)b.setAttribute('aria-pressed',String(Number(b.dataset.weeks)===weeks));
    choices.forEach((b,i)=>{
      b.setAttribute('aria-pressed',String(i===current));
      b.classList.toggle('mk-compared',i===comparison);
      b.children[1].innerHTML=spark(series[i].slice(-weeks));
      compare.options[i+1].disabled=i===current;
    });
    compare.value=comparison===null?'':contracts[comparison][0];
    const values=series[current].slice(-weeks), other=comparison===null?null:series[comparison].slice(-weeks);
    axis=scale(other ? values.concat(other) : values);
    get('.mk-plot').innerHTML=plot(values,other,dates.slice(-weeks),axis);
    for(const tick of root.querySelectorAll('.mk-axis [data-x]'))tick.style.left=tick.dataset.x+'%';
    for(const tick of root.querySelectorAll('.mk-axis [data-y]'))tick.style.top=tick.dataset.y+'%';
    inspect(last);
  }

  function choose(i) {
    if(comparison===i)comparison=current;
    current=i;
    draw();
  }
  choices.forEach((button,i)=>button.addEventListener('click',()=>choose(i)));
  picker.addEventListener('change',()=>choose(picker.selectedIndex));
  ranges.forEach(button=>button.addEventListener('click',()=>{
    weeks=Number(button.dataset.weeks);
    draw();
  }));
  compare.addEventListener('change',()=>{
    comparison=compare.value ? compare.selectedIndex-1 : null;
    draw();
  });
  slider.addEventListener('input',()=>inspect(Number(slider.value)));
  slider.addEventListener('pointermove',event=>{
    if(event.pointerType!=='mouse' || event.buttons)return;
    const rect=slider.getBoundingClientRect();
    const fraction=Math.min(1,Math.max(0,(event.clientX-rect.left)/rect.width));
    const index=Number(slider.min)+Math.round(fraction*(weeks-1));
    if(index!==Number(slider.value))inspect(index);
  });
  slider.addEventListener('pointerleave',event=>{
    if(event.pointerType==='mouse' && !event.buttons && !slider.matches(':focus'))inspect(last);
  });
  slider.addEventListener('keydown',event=>{if(event.key==='Escape')inspect(last);});
  slider.addEventListener('blur',()=>inspect(last));
  draw();
}
