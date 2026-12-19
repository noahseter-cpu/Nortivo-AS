// Slots 0–5 are the summary, 6–7 the left rail, 8 the main area,
// 9–10 the right rail, and the remaining slots flow below the desk.
export const METRICS = Object.freeze(['equity','win','factor','cash','trades','regime']);
const classic = ['watchlist','trend','news','calendar','positions','engine','signals','risk','report','crypto'];
const extras = ['strategies','candle','research'];
export const WIDGETS = Object.freeze([...METRICS,'watchlist','trend','chart',...classic.slice(2),...extras]);

export function widgetNames(L) {
  return {
    equity:L('Portfolio value','Porteføljeverdi'),win:L('Win rate','Treffprosent'),factor:L('Profit factor','Profittfaktor'),
    cash:L('Available cash','Tilgjengelige kontanter'),trades:L('Completed trades','Fullførte handler'),regime:L('Market regime','Markedstilstand'),
    watchlist:L('Watchlist','Overvåkingsliste'),trend:L('Market breadth','Markedsbredde'),chart:L('Price chart','Kursgraf'),
    news:L('News intelligence','Nyheter'),calendar:L('Economic calendar','Økonomisk kalender'),positions:L('Holdings','Beholdning'),engine:L('Trading engine','Handelsmotor'),
    signals:L('Signal details','Signaldetaljer'),risk:L('Risk management','Risikostyring'),report:L('Company history','Selskapshistorikk'),
    crypto:L('Crypto markets','Kryptomarkeder'),
    strategies:L('Saved strategies','Lagrede strategier'),
    candle:L('Latest candle','Siste kursstolpe'),research:L('Research tools','Analyseverktøy'),
  };
}
export function widgetPresets(defaults=WIDGETS) {
  const order=[...defaults];
  const trade=order.map(id=>({trend:'risk',risk:'trend',news:'engine',engine:'news',calendar:'signals',signals:'calendar'})[id]||id);
  return {
    overview:{order,hidden:order.filter(id=>extras.includes(id))},
    trade:{order:trade,hidden:order.filter(id=>!['chart','watchlist','risk','engine','signals'].includes(id))},
    focus:{order:[...order],hidden:order.filter(id=>id!=='chart')},
  };
}
export function normalizeLayout(value) {
  const valid=(list,ids)=>Array.isArray(list)&&list.length<=ids.length&&new Set(list).size===list.length&&list.every(id=>ids.includes(id));
  const complete=ids=>value?.order?.length===ids.length&&valid(value.order,ids)&&valid(value.hidden,ids);
  if(complete(WIDGETS))return {order:value.order,hidden:value.hidden};
  const prev19=WIDGETS.filter(id=>id!=='crypto');
  if(complete(prev19)){
    const insertAt=Math.max(0,value.order.length-extras.length);
    const order=[...value.order.slice(0,insertAt),'crypto',...value.order.slice(insertAt)];
    return {order,hidden:[...value.hidden]};
  }
  const legacy8=classic.filter(id=>!['crypto','positions'].includes(id));
  if(complete(legacy8)){
    const order=[...METRICS,...value.order.slice(0,2),'chart',...value.order.slice(2),'positions','crypto',...extras];
    return {order,hidden:[...value.hidden,...extras]};
  }
  return widgetPresets().overview;
}
export function reorderWidgets(order,from,to) {
  if (![from,to].every(i=>Number.isInteger(i)&&i>=0&&i<order.length))return order;
  const next=[...order];
  next.splice(to,0,...next.splice(from,1));
  return next;
}
// A direct drop exchanges exactly two slots. All other widgets stay put.
export function placeWidget(layout,id,to) {
  const {order,hidden}=layout, from=order.indexOf(id);
  if(from<0 || hidden.includes(id))return layout;
  if(to==='remove')return {order,hidden:[...hidden,id]};
  if(!Number.isInteger(to)||to<0||to>=order.length||from===to)return layout;
  const next=[...order];
  [next[from],next[to]]=[next[to],next[from]];
  return {order:next,hidden};
}
