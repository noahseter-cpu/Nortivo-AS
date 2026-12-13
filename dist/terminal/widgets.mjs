import {widgetNames, widgetPresets, reorderWidgets} from './widget-layout.mjs';
export {widgetPresets, reorderWidgets};

// The miniature uses the draft order, including hidden slots. A hover on an
// available widget temporarily shows where it will land before it is added.
function diagram(order, hidden, highlighted) {
  const visible=(start,end)=>order.slice(start,end).filter(id=>!hidden.includes(id)||id===highlighted);
  const top=visible(0,6), left=visible(6,8), middle=visible(8,9), right=visible(9,11), bottom=visible(11);
  const hasMain=left.length+middle.length+right.length>0;
  const topHeight=top.length?hasMain||bottom.length?22:132:0;
  const lowerRows=Math.ceil(bottom.length/4);
  const lowerHeight=lowerRows?hasMain?lowerRows*25:132-topHeight:0;
  const mainHeight=132-topHeight-lowerHeight;
  const side=middle.length?48:left.length&&right.length?110:220;
  const mainX=left.length?side:0;
  const mainWidth=220-mainX-(right.length?side:0);
  function cells(ids,x,y,width,height,vertical=false) {
    if(!ids.length)return '';
    const w=(vertical?width:width/ids.length)-4, h=(vertical?height/ids.length:height)-4;
    return ids.map((id,i)=>{
      const active=id===highlighted;
      const detail=id==='chart'
        ? '<path class="tw-trace" d="M0 22L5 18L9 21L15 13L21 17L28 14L32 20L37 16L42 18L46 10L52 13L57 6L61 9L67 3L74 8L80 5"/>'
        : '<path d="M0 4H33M0 14H80M0 24H56"/>';
      return `<g class="${active?'is-active':''}" transform="translate(${2+x+(vertical?0:i*(w+4))} ${2+y+(vertical?i*(h+4):0)})">
        <rect width="${w}" height="${h}" rx="3"/>
        <svg x="${w*.13}" y="${h*.23}" width="${w*.74}" height="${h*.54}" viewBox="0 0 80 28" preserveAspectRatio="none">${detail}</svg>
      </g>`;
    }).join('');
  }
  return `<svg viewBox="0 0 220 132" aria-hidden="true" focusable="false">
    ${cells(top,0,0,220,topHeight)}
    ${cells(left,0,topHeight,side,mainHeight,true)}
    ${cells(middle,mainX,topHeight,mainWidth,mainHeight)}
    ${cells(right,220-side,topHeight,side,mainHeight,true)}
    ${Array.from({length:lowerRows},(_,i)=>cells(bottom.slice(i*4,i*4+4),0,132-lowerHeight+i*lowerHeight/lowerRows,220,lowerHeight/lowerRows)).join('')}
  </svg>`;
}

function catalog(L) {
  return {
    positions:['stack-2',L('Holdings and unrealized profit or loss.','Beholdning og urealisert resultat.')],
    strategies:['adjustments-horizontal',L('Your saved trading rules.','Dine lagrede handelsregler.')],
    candle:['chart-candle',L('Open, high, low and close for the latest bar.','Åpning, høyeste, laveste og siste kurs.')],
    research:['file-search',L('Research tools for the selected instrument.','Analyseverktøy for valgt instrument.')],
    equity:['chart-histogram',L('Portfolio value for this account.','Porteføljeverdi for denne kontoen.')],
    win:['circle-check',L('Share of closed trades that were profitable.','Andel avsluttede handler med gevinst.')],
    factor:['chart-bar',L('Gross profit divided by gross loss.','Brutto gevinst delt på brutto tap.')],
    cash:['book',L('Cash balance or open sample gains and losses.','Kontantsaldo eller urealisert eksempelresultat.')],
    trades:['list',L('Number of completed trades.','Antall fullførte handler.')],
    regime:['activity',L('Market conditions for the selected feed.','Markedsforhold for valgt datakilde.')],
    watchlist:['eye',L('Follow prices and switch instruments.','Følg kurser og bytt instrument.')],
    trend:['chart-bar',L('Advancing and declining instruments.','Instrumenter med oppgang og nedgang.')],
    chart:['chart-candle',L('Candlesticks, volume and indicators.','Kursstolper, volum og indikatorer.')],
    news:['news',L('Headlines for your instrument.','Nyheter om valgt instrument.')],
    calendar:['calendar-event',L('Economic events and reminders.','Økonomiske hendelser og påminnelser.')],
    engine:['robot',L('Automation and connection status.','Status for automatisering og tilkoblinger.')],
    signals:['activity',L('Strategy signals for the selected instrument.','Strategisignaler for valgt instrument.')],
    risk:['shield-check',L('Limits for orders, positions and daily losses.','Grenser for ordre, posisjoner og daglige tap.')],
    report:['book',L('Historical company performance.','Historiske resultater for selskapet.')],
  };
}

export function openWidgetEditor({dialog,L,icon,showDialog,closeDialog,account,initial,defaults,commit,reload}) {
  const names=widgetNames(L), details=catalog(L);
  const titles={overview:L('Overview','Oversikt'),trade:L('Trading','Handel'),focus:L('Chart only','Kun graf')};
  const area=i=>i<6?L('Top','Topp'):i<8?L('Left','Venstre'):i===8?L('Center','Midten'):i<11?L('Right','Høyre'):L('Below','Nederst');
  const presets=widgetPresets(defaults);
  let order=[...initial.order], hidden=[...initial.hidden], saving=false, conflict=false;
  const presetButtons=Object.entries(titles).map(([id,title])=>
    `<button type="button" data-preset="${id}"><span>${title}</span>${icon('check')}</button>`).join('');
  const arrow=(dir,label)=>`<button type="button" data-step="${dir}" aria-label="${label}" title="${label}">${icon('chevron-down')}</button>`;
  const rows=order.map(id=>`<li data-widget="${id}">
    <span class="tw-handle" aria-hidden="true"></span>
    <span class="tw-title">${names[id]}<small></small></span>
    ${arrow(-1,L('Move up','Flytt opp')+' · '+names[id])}${arrow(1,L('Move down','Flytt ned')+' · '+names[id])}
    <button type="button" data-visible></button>
  </li>`).join('');
  const cards=Object.entries(details).map(([id,[glyph,text]])=>`
    <button type="button" data-add="${id}">
      <span class="tw-glyph">${icon(glyph)}</span>
      <span class="tw-title">${names[id]}<small>${text}</small></span>
      <span class="tw-add">${icon('plus')}${L('Add','Legg til')}</span>
    </button>`).join('');
  showDialog(L('Customize widgets','Tilpass paneler'),`
    <div class="tw-editor">
      <div class="tw-content">
        <div class="tw-sidebar">
          <div class="tw-map" aria-hidden="true"></div>
          <h3>${L('Layouts','Oppsett')}</h3>
          <div class="tw-presets" role="group" aria-label="${L('Layouts','Oppsett')}">${presetButtons}</div>
          <p id="tw-tip">${L('Drag the handles or use the arrows to move widgets. Removing a widget keeps your data.','Dra i håndtakene eller bruk pilene for å flytte paneler. Du beholder dataene når du fjerner et panel.')}</p>
        </div>
        <div class="tw-main">
          <div class="tw-picker" role="group" aria-label="${L('Widgets','Paneler')}">
            <button type="button" data-workspace aria-controls="tw-workspace" aria-pressed="true">${L('Workspace','Arbeidsflate')}<span class="tw-count"></span></button>
            <button type="button" data-library aria-controls="tw-library" aria-pressed="false">${icon('plus')}${L('Add widgets','Legg til')}<span class="tw-count"></span></button>
          </div>
          <ol id="tw-workspace" aria-describedby="tw-tip">${rows}</ol>
          <div id="tw-library" hidden>${cards}<p hidden>${L('All widgets are on your workspace.','Alle panelene vises på arbeidsflaten.')}</p></div>
        </div>
      </div>
      <p role="status" class="tw-message"></p>
      <p role="alert" class="tw-error"></p>
      <div class="tw-footer">
        <button data-reset type="button">${icon('refresh')}${L('Reset','Tilbakestill')}</button>
        <button data-save type="button">${account?L('Save layout','Lagre oppsett'):L('Apply','Bruk')}${icon('arrow-right')}</button>
      </div>
    </div>`);
  const editor=dialog.querySelector('.tw-editor'), list=editor.querySelector('ol'), map=editor.querySelector('.tw-map');
  const items=new Map(Array.from(list.children,row=>[row.dataset.widget,row]));
  const library=editor.querySelector('#tw-library'), browse=editor.querySelector('[data-library]'), workspace=editor.querySelector('[data-workspace]');
  const message=editor.querySelector('.tw-message'), error=editor.querySelector('.tw-error');
  const save=editor.querySelector('[data-save]'), close=dialog.querySelector('.p-dialog-close');
  const saveMarkup=save.innerHTML;
  let key=crypto.randomUUID(), highlighted=null;
  function highlight(id) {
    if (id===highlighted)return;
    highlighted=id;
    map.innerHTML=diagram(order,hidden,id);
  }
  function switchList(showLibrary) {
    library.hidden=!showLibrary;
    list.hidden=showLibrary;
    browse.setAttribute('aria-pressed',showLibrary);
    workspace.setAttribute('aria-pressed',!showLibrary);
    highlight(null);
  }
  function update(change='') {
    if(change){
      key=crypto.randomUUID();
      message.textContent=change;
      error.textContent='';
    }
    workspace.querySelector('.tw-count').textContent=order.length-hidden.length;
    browse.querySelector('.tw-count').textContent=hidden.length;
    library.querySelector('p').hidden=hidden.length>0;
    for(const card of library.querySelectorAll('[data-add]'))card.hidden=!hidden.includes(card.dataset.add);
    order.forEach((id,i)=>{
      const row=items.get(id), removed=hidden.includes(id), control=row.querySelector('[data-visible]');
      const label=(removed?L('Add','Legg til'):L('Remove','Fjern'))+' · '+names[id];
      row.querySelector('small').textContent=area(i)+(removed?L(' · Hidden',' · Skjult'):'');
      row.classList.toggle('tw-hidden',removed);
      control.title=label;
      control.setAttribute('aria-label',label);
      control.innerHTML=icon(removed?'plus':'x');
      row.querySelector('[data-step="-1"]').setAttribute('aria-disabled',i===0);
      row.querySelector('[data-step="1"]').setAttribute('aria-disabled',i===order.length-1);
    });
    const matches=layout=>layout.hidden.length===hidden.length && hidden.every(id=>layout.hidden.includes(id)) && order.every((id,i)=>id===layout.order[i]);
    for(const button of editor.querySelectorAll('[data-preset]'))button.setAttribute('aria-pressed',matches(presets[button.dataset.preset]));
    save.disabled=matches(initial)&&!conflict;
    map.innerHTML=diagram(order,hidden,highlighted);
  }
  function arrange(change) {
    const focus=document.activeElement;
    const offsets=new Map([...items].map(([id,el])=>[id,el.getBoundingClientRect().top]));
    for(const id of order)list.append(items.get(id));
    if(focus&&list.contains(focus))focus.focus({preventScroll:true});
    update(change);
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
      for(const [id,row] of items){
        const dy=offsets.get(id)-row.getBoundingClientRect().top;
        if(dy)row.animate([{transform:'translateY('+dy+'px)'},{transform:'translateY(0)'}],{duration:160,easing:'cubic-bezier(.2,.8,.2,1)'});
      }
    }
  }
  function move(id,to) {
    const next=reorderWidgets(order,order.indexOf(id),to);
    if(next===order||order[to]===id)return;
    order=next;
    arrange(names[id]+' · '+(to+1)+L(' of ',' av ')+order.length);
    items.get(id).scrollIntoView({block:'nearest'});
  }
  function setBusy(value) {
    saving=value;
    close.disabled=value;
    editor.querySelector('.tw-content').inert=value||conflict;
    editor.querySelector('[data-reset]').disabled=value||conflict;
    save.disabled=value;
  }
  editor.addEventListener('click',async event=>{
    const target=event.target.closest('button');
    if(!target||saving||target.getAttribute('aria-disabled')==='true')return;
    if(target===save){
      setBusy(true);
      save.textContent=L('Saving…','Lagrer…');
      try {
        if(conflict)await reload();
        else await commit({order:[...order],hidden:[...hidden]},key);
      } catch(e) {
        if(!editor.isConnected)return;
        conflict=conflict||e.status===409;
        error.textContent=conflict?L('This layout changed in another tab. Load the latest version to edit it.','Oppsettet ble endret i en annen fane. Hent nyeste versjon for å redigere det.'):L('Couldn’t save your layout. Try again.','Kunne ikke lagre oppsettet. Prøv igjen.');
        if(conflict)save.textContent=L('Load latest','Hent nyeste');
        else save.innerHTML=saveMarkup;
        setBusy(false);
      }
      return;
    }
    if(target===browse||target===workspace){switchList(target===browse);return;}
    if(target.dataset.add){
      const id=target.dataset.add;
      const available=[...library.querySelectorAll('[data-add]:not([hidden])')];
      const index=available.indexOf(target);
      hidden=hidden.filter(v=>v!==id);
      update(names[id]+L(' added',' lagt til'));
      (available[index+1]||available[index-1]||workspace).focus({preventScroll:true});
      return;
    }
    const preset=target.hasAttribute('data-reset')?'overview':target.dataset.preset;
    if(preset){
      order=[...presets[preset].order];hidden=[...presets[preset].hidden];
      switchList(false);
      arrange(titles[preset]);
      list.scrollTop=0;
      return;
    }
    const id=target.closest('[data-widget]')?.dataset.widget;
    if(target.hasAttribute('data-visible')){
      highlighted=null;
      hidden=hidden.includes(id)?hidden.filter(v=>v!==id):[...hidden,id];
      update(names[id]+(hidden.includes(id)?L(' removed',' fjernet'):L(' added',' lagt til')));
    } else if(target.dataset.step)move(id,order.indexOf(id)+Number(target.dataset.step));
  });
  for(const container of [list,library]){
    const show=event=>{
      const zone=event.target.closest('[data-widget],[data-add]')?.dataset;
      highlight(zone?.widget||zone?.add);
    };
    container.addEventListener('focusin',show);
    container.addEventListener('pointerover',show);
    container.addEventListener('pointerleave',()=>highlight(null));
    container.addEventListener('focusout',()=>highlight(null));
  }
  let drag, frame;
  function targetIndex(y) {
    const idx=order.findIndex(id=>y<items.get(id).getBoundingClientRect().bottom);
    return idx===-1?order.length-1:idx;
  }
  function track() {
    frame=0;
    if(!drag)return;
    const {top,bottom}=list.getBoundingClientRect();
    const delta=drag.y<top+30?-7:drag.y>bottom-30?7:0;
    const prev=list.scrollTop;
    list.scrollTop+=delta;
    const index=targetIndex(drag.y);
    for(const [id,row] of items)row.classList.toggle('tw-drop',id===order[index]);
    if(prev!==list.scrollTop)frame=requestAnimationFrame(track);
  }
  list.addEventListener('pointerdown',event=>{
    if(!event.target.closest('.tw-handle')||event.button!==0||!event.isPrimary)return;
    const row=event.target.closest('[data-widget]');
    drag={id:row.dataset.widget,pointer:event.pointerId,y:event.clientY};
    list.setPointerCapture(event.pointerId);
    row.classList.add('tw-moving');
  });
  list.addEventListener('pointermove',event=>{
    if(!drag||drag.pointer!==event.pointerId)return;
    drag.y=event.clientY;
    if(!frame)frame=requestAnimationFrame(track);
  });
  function release(event) {
    if(!drag||(event&&drag.pointer!==event.pointerId))return;
    const id=drag.id;
    drag=null;
    cancelAnimationFrame(frame);
    frame=0;
    for(const row of items.values())row.classList.remove('tw-moving','tw-drop');
    const {left,right,top,bottom}=list.getBoundingClientRect();
    if(event?.type==='pointerup'&&event.clientX>=left&&event.clientX<=right&&event.clientY>=top&&event.clientY<=bottom)move(id,targetIndex(event.clientY));
  }
  for(const type of ['pointerup','lostpointercapture','pointercancel'])list.addEventListener(type,release);
  const cancel=event=>{event.preventDefault();if(drag)release();else if(!saving)closeDialog();};
  dialog.addEventListener('cancel',cancel);
  dialog.addEventListener('close',()=>{release();dialog.removeEventListener('cancel',cancel);},{once:true});
  update();
}
