import {placeWidget,widgetNames} from './widget-layout.mjs';

// One delegated controller survives partial panel updates and never handles
// clicks on order controls, chart tools, links or editable fields.
export function bindWidgetMovement({root,L,layout,identity,revision,active,save}) {
  let drag=null, picker=null, frame=0;
  const selector='[data-desk-widget]';
  const panel=id=>root.querySelector('[data-desk-widget="'+id+'"]');
  const focus=id=>(panel(id)?.querySelector('.tw-grip')||root.querySelector('.pt-edit-widgets'))?.focus({preventScroll:true});
  const snapshot=id=>({id,key:identity(),revision:revision(),initial:layout()});
  const valid=state=>active() && identity()===state.key && revision()===state.revision;
  const motion=()=>!matchMedia('(prefers-reduced-motion: reduce)').matches;

  async function place(state,to) {
    if(!valid(state))return;
    const next=placeWidget(state.initial,state.id,to);
    if(next===state.initial){focus(state.id);return;}
    const before=new Map([...root.querySelectorAll(selector)].map(node=>[node.dataset.deskWidget,node.getBoundingClientRect()]));
    const scroll=window.scrollY;
    root.classList.add('tw-saving');
    try{
      if(!await save(next,state.revision))return;
      window.scrollTo({top:scroll,behavior:'instant'});
      focus(state.id);
      if(!motion())return;
      for(const [id,old] of before){
        const node=panel(id);
        if(!node)continue;
        const rect=node.getBoundingClientRect();
        if(rect.bottom<0||rect.top>innerHeight)continue;
        const dx=old.left-rect.left,dy=old.top-rect.top;
        if(!dx&&!dy)continue;
        const nearby=Math.abs(dy)<innerHeight && Math.abs(dx)<innerWidth;
        node.animate([
          {transform:nearby?'translate('+dx+'px,'+dy+'px) scale(.98)':'scale(.97)',opacity:.6},
          {transform:'none',opacity:1}
        ],{duration:260,easing:'cubic-bezier(.18,.85,.28,1)'});
      }
    }finally{root.classList.remove('tw-saving');}
  }

  function controls(state,dialog){
    const {id,initial:{hidden,order}}=state,names=widgetNames(L);
    const node=document.createElement(dialog?'dialog':'div');
    node.className='tw-dock'+(dialog?' tw-picker':'');
    const group=(start,end,label)=>{
      const cells=order.slice(start,end).map((item,i)=>{
        const empty=hidden.includes(item);
        const name=empty?L('Empty','Ledig'):names[item];
        const text=label+' '+(i+1)+' · '+name;
        return `<button type="button" data-slot="${start+i}" title="${text}" aria-label="${text}"
          ${item===id?'aria-current="true" disabled':''} class="${empty?'tw-empty':''}">${dialog?name:empty?'+':i+1}</button>`;
      });
      return `<div class="tw-zone"><span>${label}</span><div>${cells.join('')}</div></div>`;
    };
    const title=L('Move','Flytt')+' · '+names[id];
    node.setAttribute('aria-label',title);
    node.innerHTML=`<div class="tw-dock-head"><strong>${title}</strong><button type="button" data-close aria-label="${L('Cancel','Avbryt')}">×</button></div>
      <div class="tw-zones">
        ${group(0,6,L('Top','Topp'))}${group(6,8,L('Left','Venstre'))}${group(8,9,L('Center','Midten'))}${group(9,11,L('Right','Høyre'))}${group(11,order.length,L('Bottom','Bunn'))}
      </div>
      <button type="button" data-remove><span aria-hidden="true">−</span>${L('Remove widget','Fjern panel')}</button>`;
    document.body.append(node);
    return node;
  }
  const destination=node=>node?.hasAttribute('data-remove')?'remove':node?.hasAttribute('data-slot')?Number(node.dataset.slot):null;
  function open(id) {
    if(picker||!active())return;
    const state=snapshot(id), node=picker=controls(state,true);
    let chosen=null;
    node.addEventListener('click',e=>{
      const button=e.target.closest('button');
      if(button)chosen=destination(button);
      const rect=node.getBoundingClientRect();
      if(button || e.target===node && (e.clientY<rect.top||e.clientY>rect.bottom||e.clientX<rect.left||e.clientX>rect.right))node.close();
    });
    node.addEventListener('close',()=>{
      node.remove();picker=null;
      if(chosen!==null)void place(state,chosen);
      else if(valid(state))focus(id);
    },{once:true});
    node.showModal();
  }
  root.addEventListener('click',e=>{
    const grip=e.target.closest('.tw-grip');
    if(grip){e.stopPropagation();open(grip.dataset.grip);}
  },true);
  root.addEventListener('pointerdown',e=>{
    if(e.button!==0||!e.isPrimary||!active()||picker||drag)return;
    const heading=e.target.closest('.tw-grip,.panel-heading,.kpi-label,.chart-symbol');
    if(!heading || e.target.closest('button:not(.tw-grip),a,input,select,textarea,summary'))return;
    const id=heading.closest(selector)?.dataset.deskWidget;
    if(!id||heading.closest('.chart-expanded'))return;
    drag={...snapshot(id),pointer:e.pointerId,startX:e.clientX,startY:e.clientY};
  });

  function aim(){
    const d=drag;
    if(!d?.dock)return;
    const target=document.elementFromPoint(d.x,d.y);
    const control=target?.closest('.tw-dock button');
    const over=target?.closest(selector);
    const id=over?.dataset.deskWidget;
    const to=id?d.initial.order.indexOf(id):destination(control);
    if(to===d.to)return;
    d.to=to;
    d.highlight?.classList.remove('tw-target');
    d.highlight=id===d.id?null:over||control;
    d.highlight?.classList.add('tw-target');
    const other=d.initial.order[to], names=widgetNames(L);
    d.hint.textContent=to==='remove'?L('Remove widget','Fjern panel'):
      other&&other!==d.id ? d.initial.hidden.includes(other)?L('Move to empty slot','Flytt til ledig plass'):L('Swap with ','Bytt med ')+names[other]:
      L('Drop on a widget or slot','Slipp på et panel eller en plass');
  }
  function scrollDesk(){
    if(!drag?.dock)return;
    if(!valid(drag)){finish();return;}
    const y=drag.y;
    const dy=y<48?-12:y>innerHeight-44?12:0;
    if(dy){window.scrollBy({top:dy,behavior:'instant'});aim();}
    frame=requestAnimationFrame(scrollDesk);
  }
  window.addEventListener('pointermove',e=>{
    const d=drag;
    if(!d||e.pointerId!==d.pointer)return;
    if(!valid(d)){finish();return;}
    if(!d.dock){
      if(Math.hypot(e.clientX-d.startX,e.clientY-d.startY)<6)return;
      root.setPointerCapture?.(e.pointerId);
      d.dock=controls(d,false);
      d.ghost=document.createElement('div');
      d.ghost.className='tw-lift';
      const label=document.createElement('strong');
      label.textContent=widgetNames(L)[d.id];
      d.hint=document.createElement('span');
      d.ghost.append(label,d.hint);
      document.body.append(d.ghost);
      document.body.classList.add('tw-arranging');
      panel(d.id)?.classList.add('tw-origin');
      frame=requestAnimationFrame(scrollDesk);
    }
    e.preventDefault();
    d.x=e.clientX;d.y=e.clientY;
    const x=Math.max(6,Math.min(innerWidth-222,d.x-102)), y=d.y<89?d.y+18:d.y-78;
    d.ghost.style.transform='translate3d('+x+'px,'+y+'px,0)';
    aim();
  },{passive:false});
  function finish(e){
    const d=drag;
    if(e?.type==='blur'&&e.target!==window)return;
    if(e?.type==='lostpointercapture' && e.target!==root)return;
    if(!d||e?.pointerId!=null&&e.pointerId!==d.pointer)return;
    if(e?.type==='pointerup'&&d.dock){d.x=e.clientX;d.y=e.clientY;aim();}
    drag=null;
    if(!d.dock)return;
    cancelAnimationFrame(frame);
    d.highlight?.classList.remove('tw-target');
    panel(d.id)?.classList.remove('tw-origin');
    d.dock.remove();d.ghost.remove();
    document.body.classList.remove('tw-arranging');
    // Keep pointer capture until release so the drop cannot click a trade button.
    if(e?.type==='pointerup'&&d.to!=null)void place(d,d.to);
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture','blur'])window.addEventListener(type,finish,true);
  window.addEventListener('keydown',e=>{
    if(drag&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();finish();}
  },true);
  document.addEventListener('visibilitychange',()=>{if(document.hidden){finish();picker?.close();}});
}
