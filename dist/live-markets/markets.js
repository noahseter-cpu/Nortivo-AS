(function(){"use strict";var l=window.ANDRA_MARKETS;if(!l)return;var k=document.documentElement;[].forEach.call(document.querySelectorAll("[data-tv-minis]"),function(t){(l.minis||[]).forEach(function(e){var a=document.createElement("div");a.className="tv tv--mini",a.setAttribute("data-tv","mini"),a.setAttribute("data-tv-symbol",e[0]),a.innerHTML='<div class="tv__frame" role="group"></div><p class="tv__fail">Not loaded.</p>',a.firstChild.setAttribute("aria-label",e[1]),t.appendChild(a)})}),[].forEach.call(document.querySelectorAll("[data-tv-chart-n]"),function(t){var e=+t.getAttribute("data-tv-chart-n"),a=l.chart&&l.chart.layout||[];!t.getAttribute("data-tv-symbol")&&a[e-1]&&t.setAttribute("data-tv-symbol",a[e-1][0])});var T=[].slice.call(document.querySelectorAll("[data-tv]"));if(!T.length)return;function N(){var t=getComputedStyle(k).colorScheme||"";return/dark/.test(t)?"dark":/light/.test(t)||k.getAttribute("data-theme")==="light"?"light":"dark"}function b(t,e){return getComputedStyle(k).getPropertyValue(t).trim()||e}function A(t,e){var a=/^#([0-9a-f]{6})$/i.exec(t);if(!a)return t;var r=parseInt(a[1],16);return"rgba("+(r>>16)+","+(r>>8&255)+","+(r&255)+","+e+")"}function rt(){var t=b("--up","#1fd27a"),e=b("--down","#ff4b52");return{up:t,down:e,ink:b("--ink","#f2f3f3"),ink2:b("--ink-2","#a3a8aa"),grid:b("--chart-grid","rgba(242,243,243,.08)"),font:b("--font","sans-serif").replace(/"/g,""),upFill:A(t,.16),downFill:A(e,.16),upNone:A(t,0),downNone:A(e,0),inkFill:A(b("--ink","#f2f3f3"),.1),inkNone:A(b("--ink","#f2f3f3"),0)}}var nt={tape:function(t,e){return["ticker-tape",{symbols:l.tape.map(function(a){return{proName:a[0],title:a[1]}}),showSymbolLogo:!1,isTransparent:!0,displayMode:"regular",colorTheme:e,locale:l.locale}]},chart:function(t,e,a){var r=l.chart,i=t.clientWidth>=900;return it(t)?["advanced-chart",{autosize:!0,symbol:t.getAttribute("data-tv-symbol")||r.symbol,interval:r.interval||"D",timezone:r.timezone||"Etc/UTC",theme:e,style:"1",locale:l.locale,hide_top_toolbar:!0,hide_legend:!0,hide_side_toolbar:!0,hide_volume:!0,allow_symbol_change:!1,save_image:!1,details:!1,hotlist:!1,calendar:!1,backgroundColor:e==="dark"?"rgba(0, 0, 0, 1)":"rgba(255, 255, 255, 1)",gridColor:a.grid,support_host:"https://www.tradingview.com"}]:["advanced-chart",{autosize:!0,symbol:t.getAttribute("data-tv-symbol")||r.symbol,interval:r.interval||"D",timezone:r.timezone||"Etc/UTC",theme:e,style:"1",locale:l.locale,allow_symbol_change:!0,withdateranges:!0,hide_side_toolbar:!i,details:!1,hotlist:!1,calendar:!1,save_image:!1,watchlist:i&&r.watchlist?r.watchlist:[],backgroundColor:e==="dark"?"rgba(0, 0, 0, 1)":"rgba(255, 255, 255, 1)",gridColor:a.grid,studies:st(),compareSymbols:t.getAttribute("data-tv-compare")?[{symbol:t.getAttribute("data-tv-compare"),position:"SameScale"}]:[],support_host:"https://www.tradingview.com"}]},mini:function(t,e,a){return["mini-symbol-overview",p(e,{symbol:t.getAttribute("data-tv-symbol"),dateRange:"1D",chartOnly:!1,noTimeScale:!0,trendLineColor:a.ink,underLineColor:a.inkFill,underLineBottomColor:a.inkNone})]},quotes:function(t,e){return["market-quotes",p(e,{showSymbolLogo:!1,symbolsGroups:l.quotes.map(function(a){return{name:a.name,symbols:a.symbols.map(function(r){return{name:r[0],displayName:r[1]}})}})})]},econ:function(t,e){return["@economic-map",{region:l.economy.region||"global",metric:l.economy.metric||"gdp",theme:e,transparent:""}]},overview:function(t,e,a){return["market-overview",{colorTheme:e,isTransparent:!0,locale:l.locale,width:"100%",height:"100%",dateRange:"12M",showChart:!0,showSymbolLogo:!1,showFloatingTooltip:!1,plotLineColorGrowing:a.up,plotLineColorFalling:a.down,gridLineColor:a.grid,scaleFontColor:a.ink2,belowLineFillColorGrowing:a.upFill,belowLineFillColorFalling:a.downFill,belowLineFillColorGrowingBottom:a.upNone,belowLineFillColorFallingBottom:a.downNone,symbolActiveColor:a.inkFill,tabs:l.overview.map(function(r){return{title:r.title,symbols:r.symbols.map(function(i){return{s:i[0],d:i[1]}})}})}]},symbol:function(t,e,a){return["symbol-overview",{symbols:[[l.featured[0],l.featured[1]+"|12M"]],colorTheme:e,isTransparent:!0,locale:l.locale,width:"100%",height:"100%",autosize:!0,chartOnly:!1,showVolume:!1,hideDateRanges:!1,hideMarketStatus:!1,hideSymbolLogo:!0,scalePosition:"right",scaleMode:"Normal",fontFamily:a.font,fontSize:"10",fontColor:a.ink2,noTimeScale:!1,valuesTracking:"1",changeMode:"price-and-percent",chartType:"area",lineColor:a.ink,topColor:a.inkFill,bottomColor:a.inkNone,lineWidth:1,gridLineColor:a.grid,upColor:a.up,downColor:a.down,borderUpColor:a.up,borderDownColor:a.down,wickUpColor:a.up,wickDownColor:a.down,dateRanges:["1d|1","1m|30","3m|60","12m|1D","60m|1W","all|1M"]}]},heatmap:function(t,e){var a=M(t,l.heatmaps),r=a[2]||"stock",i={dataSource:a[1],blockColor:"change",colorTheme:e,locale:l.locale,width:"100%",height:"100%",hasTopBar:!1,isDataSetEnabled:!1,isZoomEnabled:!1,hasSymbolTooltip:!0,isMonoSize:!1};return r==="crypto"?(i.blockSize="market_cap_calc",i.blockColor="24h_close_change|5",["crypto-coins-heatmap",i]):r==="etf"?(i.blockSize="volume",i.grouping="asset_class",["etf-heatmap",i]):(i.blockSize="market_cap_basic",i.grouping="sector",i.symbolUrl=new URL((document.body.dataset.companyBase||document.body.getAttribute("data-base")||"")+"companies/go/",location.href).href+"?x={tvexchange}&s={tvsymbol}",["stock-heatmap",i])},info:function(t,e){return["symbol-info",p(e,{symbol:q(t)})]},financials:function(t,e){return["financials",p(e,{symbol:q(t),displayMode:"regular",largeChartUrl:""})]},profile:function(t,e){return["symbol-profile",p(e,{symbol:q(t)})]},news:function(t,e){var a=q(t);return["timeline",p(e,H(a)?{feedMode:"symbol",symbol:a,displayMode:"regular"}:{feedMode:"all_symbols",displayMode:"regular"})]},movers:function(t,e,a){return["hotlists",p(e,{exchange:M(t,l.movers)[1],dateRange:"12M",showChart:!1,showSymbolLogo:!1,showFloatingTooltip:!1,plotLineColorGrowing:a.up,plotLineColorFalling:a.down,symbolActiveColor:a.inkFill})]},fx:function(t,e){return[M(t,l.fx.views)[1],p(e,{currencies:l.fx.currencies})]},screener:function(t,e){return["screener",p(e,{market:M(t,l.screeners)[1],defaultColumn:l.screenerColumns||"performance",defaultScreen:"most_capitalized",showToolbar:!0})]}};function it(t){var e=t.closest&&t.closest("[data-tv-charts]");return!!e&&+e.getAttribute("data-n")>1}function M(t,e){return e[+t.getAttribute("data-tv-source")||0]||e[0]}function p(t,e){var a={colorTheme:t,isTransparent:!0,locale:l.locale,width:"100%",height:"100%"};for(var r in e)a[r]=e[r];return a}function q(t){return t.getAttribute("data-tv-symbol")||l.chart.symbol}var ot=/^(NASDAQ|NYSE|AMEX|BATS|BME|XETR|FWB|LSE|MIL|EURONEXT|SIX|OMXSTO|OMXCOP|OMXHEX|TSX|TSE|HKEX|ASX|NSE|BSE|KRX|TWSE|BMFBOVESPA|BMV):/;function H(t){return ot.test(t)||/^[A-Z][A-Z.]{0,4}$/.test(t)}
function O(){return!!(window.AndraConsent&&window.AndraConsent.has("tv"))}
function marketWidgetsAllowed(){return O();}
function D(slot) {
  clearTimeout(slot._tvWait);
  slot.querySelector('.tv__frame')?.replaceChildren();
  slot.classList.remove('is-mounted', 'is-ready', 'is-failed');
}
function m(slot) {
  if (!marketWidgetsAllowed()) return;
  const configuration = nt[slot.getAttribute('data-tv')];
  const mount = slot.querySelector('.tv__frame');
  if (!configuration || !mount) return;
  D(slot);
  const [kind, settings] = configuration(slot, N(), rt());
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(kind)) {
    slot.classList.add('is-failed');
    return;
  }

  const source = new URL(`/embed-widget/${kind}/`, 'https://www.tradingview-widget.com');
  for (const key of ['locale', 'symbol', 'market']) {
    if (typeof settings[key] === 'string' && settings[key]) source.searchParams.set(key, settings[key]);
  }
  source.hash = encodeURIComponent(JSON.stringify({
    ...settings,
    ...(kind === 'advanced-chart' ? { save_image: false } : {}),
    'page-uri': location.origin + location.pathname,
  }));

  const frame = document.createElement('iframe');
  frame.title = mount.getAttribute('aria-label') || 'TradingView market data';
  frame.style.width = frame.style.height = '100%';
  frame.style.border = '0';
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.allowFullscreen = true;
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');

  function fail() {
    if (!mount.contains(frame)) return;
    clearTimeout(slot._tvWait);
    frame.remove();
    slot.classList.add('is-failed');
  }
  frame.addEventListener('load', () => {
    if (!mount.contains(frame)) return;
    clearTimeout(slot._tvWait);
    slot.classList.add('is-ready');
  }, { once: true });
  frame.addEventListener('error', fail, { once: true });
  frame.src = source.href;
  slot.classList.add('is-mounted');
  slot._tvWait = setTimeout(fail, 15000);
  mount.append(frame);
}
function Z(){T.forEach(function(t){t.classList.contains("is-mounted")&&m(t)})}
function observeMarketWidgets(slots) {
  if (!('IntersectionObserver' in window)) {
    slots.forEach(m);
    return;
  }
  const pending = new Set();
  const parking = new Set();
  const interacted = new WeakSet();
  const exitTimers = new WeakMap();
  let mountTimer;
  let quietUntil = 0;

  function scheduleMount() {
    if (mountTimer || document.hidden || (!pending.size && !parking.size)) return;
    // Cross-origin frame startup and disposal can block scrolling. Spread
    // both out once the parent page or the quote carousel has stopped moving.
    mountTimer = setTimeout(() => {
      mountTimer = undefined;
      if (document.hidden) return;
      if (Date.now() < quietUntil) {
        scheduleMount();
        return;
      }
      if (parking.size) {
        const slot = parking.values().next().value;
        parking.delete(slot);
        rememberInteraction();
        if (!interacted.has(slot)) D(slot);
      } else {
        const slot = pending.values().next().value;
        pending.delete(slot);
        if (slot && !slot.closest('[hidden]') && !slot.classList.contains('is-mounted')) m(slot);
      }
      scheduleMount();
    }, Math.max(180, quietUntil - Date.now()));
  }

  function rememberInteraction() {
    const frame = document.activeElement;
    if (frame?.tagName !== 'IFRAME') return;
    const slot = frame.closest('[data-tv]');
    if (slot) interacted.add(slot);
  }

  // Keep the ticker, chart and any user-interacted widget mounted so their
  // local controls retain state. Untouched summaries can be parked offscreen.
  const persistent = new Set(['ticker-tape', 'tape', 'chart']);
  window.addEventListener('blur', () => setTimeout(rememberInteraction, 0));
  document.addEventListener('scroll', () => { quietUntil = Date.now() + 200; }, { capture: true, passive: true });
  document.addEventListener('visibilitychange', scheduleMount);
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      clearTimeout(exitTimers.get(target));
      exitTimers.delete(target);
      if (isIntersecting) {
        parking.delete(target);
        if (!target.classList.contains('is-mounted')) pending.add(target);
        scheduleMount();
        continue;
      }
      pending.delete(target);
      if (persistent.has(target.getAttribute('data-tv')) || interacted.has(target)
        || !target.classList.contains('is-mounted')) continue;
      exitTimers.set(target, setTimeout(() => {
        exitTimers.delete(target);
        parking.add(target);
        scheduleMount();
      }, 600));
    }
  }, { rootMargin: '40px 0px' });
  slots.forEach(slot => observer.observe(slot));
}
function P(){observeMarketWidgets(T.filter(slot=>!slot.hasAttribute("data-tv-chart-n")))}
O()?P():document.addEventListener("nortivo-edition-consent",function t(){O()&&(document.removeEventListener("nortivo-edition-consent",t),P())});var $=N();function K(){var t=N();t!==$&&($=t,Z())}if(new MutationObserver(K).observe(k,{attributes:!0,attributeFilter:["data-theme","class","style"]}),window.matchMedia){var j=window.matchMedia("(prefers-color-scheme: dark)");j.addEventListener&&j.addEventListener("change",K)}var Q;function ct(){[].forEach.call(document.querySelectorAll('[data-tv="chart"]'),function(t){t._wide=t.clientWidth>=900})}ct(),window.addEventListener("resize",function(){clearTimeout(Q),Q=setTimeout(function(){[].forEach.call(document.querySelectorAll('[data-tv="chart"]'),function(t){var e=t.clientWidth>=900;e!==t._wide&&(t._wide=e,t.classList.contains("is-mounted")&&m(t))})},250)});var F=l.chart&&l.chart.indicators||[],y=F.map(function(t){return!!t[2]});function st(){return F.filter(function(t,e){return y[e]}).map(function(t){return typeof t[1]=="string"?{id:t[1]}:t[1]})}function ut(t){[].forEach.call(document.querySelectorAll('[data-tv="chart"]'),function(e){e.classList.contains("is-mounted")&&t(e)})}[].forEach.call(document.querySelectorAll("[data-tv-switch]"),function(t){var e=document.getElementById(t.getAttribute("data-tv-switch")),a=t.getAttribute("data-tv-list").split(".").reduce(function(i,u){return i&&i[u]},l);if(!(!e||!a||a.length<2)){var r=t.getAttribute("data-tv-what")||"";a.forEach(function(i,u){var d=document.createElement("button");d.type="button",d.className="chip",d.textContent=i[0],d.setAttribute("aria-pressed",u===0?"true":"false"),d.addEventListener("click",function(){if((+e.getAttribute("data-tv-source")||0)!==u){[].forEach.call(t.children,function(h){h.setAttribute("aria-pressed",h===d?"true":"false")}),e.setAttribute("data-tv-source",u);var f=e.querySelector(".tv__frame");f&&f.setAttribute("aria-label",(i[0]+" "+r).trim()),e.classList.contains("is-mounted")&&m(e)}}),t.appendChild(d)}),t.hidden=!1}});function requestedLiveMarketsSymbol(){
  var symbols = new URL(location.href).searchParams.getAll("symbol");
  if (symbols.length === 1 && /^(?:[A-Z0-9]{1,12}:)?[A-Z0-9][A-Z0-9._!&-]{0,19}$/.test(symbols[0])) return symbols[0];
}
function J(t,e){[].forEach.call(document.querySelectorAll("[data-tv-main], [data-tv-follow]"),function(r){r.setAttribute("data-tv-symbol",t),e&&r.classList.contains("is-mounted")&&m(r)});var a=H(t);[].forEach.call(document.querySelectorAll("[data-tv-share]"),function(r){r.hidden=!a}),[].forEach.call(document.querySelectorAll("[data-tv-no-share]"),function(r){r.hidden=a}),document.dispatchEvent(new CustomEvent("andra:symbol",{detail:t}))}J(requestedLiveMarketsSymbol()||"NASDAQ:AAPL",!1),[].forEach.call(document.querySelectorAll("[data-tv-picks]"),function(t){var e=document.getElementById(t.getAttribute("data-tv-picks")),a=l.chart&&l.chart.picks||[];if(!e||!a.length)return;var r=document.createElement("div");r.className="filters lm-switch",r.setAttribute("role","group"),r.setAttribute("aria-label","Symbol shown in the chart");var i=null;function u(s){[].forEach.call(r.children,function(c){c.setAttribute("aria-pressed",c.getAttribute("data-symbol")===s?"true":"false")}),J(s,!0),e.classList.contains("is-mounted")||m(e),i&&i()}var d=e.getAttribute("data-tv-symbol")||l.chart.symbol;a.forEach(function(s){var c=document.createElement("button");c.type="button",c.className="chip",c.textContent=s[0],c.setAttribute("data-symbol",s[1]),c.setAttribute("aria-pressed",s[1]===d?"true":"false"),c.addEventListener("click",function(){e.getAttribute("data-tv-symbol")!==s[1]&&u(s[1])}),r.appendChild(c)});var f=document.createElement("form");f.className="lm-find";var h="lm-find-q";f.innerHTML='<label for="'+h+'">Any other ticker</label><input id="'+h+'" type="text" inputmode="latin" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" placeholder="AAPL, BME:SAN, BTCUSD"><button type="submit" class="chip">Show</button>',f.addEventListener("submit",function(s){s.preventDefault();var c=f.querySelector("input"),n=c.value.trim().toUpperCase();if(!/^[A-Z0-9][A-Z0-9:._!&-]{0,23}$/.test(n)){c.focus();return}u(n)}),t.appendChild(r);var W=document.createElement("div");W.className="lm-ctl",W.appendChild(f);var R=document.createElement("div");R.className="lm-menu",W.appendChild(R);var E=document.createElement("div");E.className="lm-panel",E.hidden=!0;var x=null,v={};function U(s,c,n){var o=document.createElement("button");o.type="button",o.className="chip lm-menu__b",o.setAttribute("aria-expanded","false"),o.setAttribute("aria-controls","lm-panel"),o.innerHTML=c+'<span class="lm-menu__n"></span>',o.addEventListener("click",function(){Y(x===s?null:s)}),R.appendChild(o),n.hidden=!0,E.appendChild(n),v[s]={button:o,body:n}}function Y(s){x=s;for(var c in v)v[c].button.setAttribute("aria-expanded",c===s?"true":"false"),v[c].body.hidden=c!==s;E.hidden=!s}function S(s,c){v[s]&&(v[s].button.lastChild.textContent=c?" \xB7 "+c:"")}E.id="lm-panel";var w=document.createElement("form");w.className="lm-find",w.innerHTML='<label for="lm-cmp-q">Compare with</label><input id="lm-cmp-q" type="text" inputmode="latin" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" placeholder="NASDAQ:NVDA, OANDA:XAUUSD"><button type="submit" class="chip">Add</button><button type="button" class="chip lm-clear" hidden>Clear</button>';var X=w.querySelector(".lm-clear");if(w.addEventListener("submit",function(s){s.preventDefault();var c=w.querySelector("input"),n=c.value.trim().toUpperCase();if(!/^[A-Z0-9][A-Z0-9:._!&-]{0,23}$/.test(n)){c.focus();return}e.setAttribute("data-tv-compare",n),X.hidden=!1,S("cmp",n.split(":").pop()),m(e)}),X.addEventListener("click",function(){e.removeAttribute("data-tv-compare"),w.querySelector("input").value="",X.hidden=!0,S("cmp",""),m(e)}),U("cmp","Compare",w),F.length){var _=document.createElement("div");_.className="filters lm-switch",_.setAttribute("role","group"),_.setAttribute("aria-label","Indicators drawn on the chart"),F.forEach(function(s,c){var n=document.createElement("button");n.type="button",n.className="chip",n.textContent=s[0],n.setAttribute("aria-pressed",y[c]?"true":"false"),n.addEventListener("click",function(){y[c]=!y[c],n.setAttribute("aria-pressed",y[c]?"true":"false");var o=y.filter(Boolean).length;S("ind",o?String(o):""),m(e)}),_.appendChild(n)}),U("ind","Indicators",_);var tt=y.filter(Boolean).length;S("ind",tt?String(tt):"")}var g=e.parentNode;if(g&&g.hasAttribute("data-tv-charts")){let s=function(){[].forEach.call(g.querySelectorAll('[data-tv="chart"]'),function(n){var o=n.getAttribute("data-tv-symbol")||l.chart.symbol;n.querySelector(".lm-cell__n").textContent=B[o]||o})},c=function(n){+g.getAttribute("data-n")!==n&&([].forEach.call(C.children,function(o){o.setAttribute("aria-pressed",+o.getAttribute("data-n")===n?"true":"false")}),g.setAttribute("data-n",n),v.cmp&&(v.cmp.button.hidden=n>1),v.ind&&(v.ind.button.hidden=n>1),n>1&&(x==="cmp"||x==="ind")&&Y(null),S("lay",n>1?String(n):""),s(),[].forEach.call(g.querySelectorAll("[data-tv-chart-n]"),function(o){var L=+o.getAttribute("data-tv-chart-n")<=n;L!==!o.hidden&&(o.hidden=!L,L||D(o))}),requestAnimationFrame(function(){[].forEach.call(g.querySelectorAll('[data-tv="chart"]'),function(o){o.hidden||(o._wide=o.clientWidth>=900,m(o))})}))};var C=document.createElement("div");C.className="filters lm-switch",C.setAttribute("role","group"),C.setAttribute("aria-label","How many charts");var B={};a.forEach(function(n){B[n[1]]=n[0]}),(l.chart&&l.chart.layout||[]).forEach(function(n){B[n[0]]=B[n[0]]||n[1]}),[].forEach.call(g.querySelectorAll('[data-tv="chart"]'),function(n){var o=document.createElement("div");o.className="lm-cell",o.innerHTML='<span class="lm-cell__n"></span><button type="button" class="chip lm-cell__go">Analyse</button>',o.querySelector("button").addEventListener("click",function(){var L=n.getAttribute("data-tv-symbol")||l.chart.symbol;c(1),u(L),e.scrollIntoView({block:"start",behavior:"smooth"})}),n.insertBefore(o,n.firstChild)}),i=s,[1,2,4].forEach(function(n){var o=document.createElement("button");o.type="button",o.className="chip",o.textContent=n===1?"One":n===2?"Two":"Four",o.setAttribute("data-n",n),o.setAttribute("aria-pressed",n===1?"true":"false"),o.addEventListener("click",function(){c(n)}),C.appendChild(o)}),U("lay","Charts",C),v.lay.button.classList.add("lm-menu__lay")}t.appendChild(W),t.appendChild(E),t.hidden=!1}),document.addEventListener("korvnt:price",e=>{if(!O()&&/^(?:[A-Z0-9]{1,12}:)?[A-Z0-9][A-Z0-9._!&-]{0,19}$/.test(e.detail))J(e.detail,!1)}),window.AndraMarkets={mount:m,unmount:D,refresh:Z,theme:N}})();

// The page carries all sessions. Prices never need another provider or storage.
(() => {
  const desk = document.querySelector('.lm-prices');
  if (!desk || window.AndraConsent?.has('tv')) return;
  const { dates, closes } = JSON.parse(desk.querySelector('#lm-price-data').textContent);
  const quotes = [...desk.querySelectorAll('[data-ticker]')];
  const list = desk.querySelector('.lm-list');
  const periods = [...desk.querySelectorAll('.lm-ranges button')];
  const range = desk.querySelector('input');
  const cursor = desk.querySelector('.lm-cursor');
  const time = desk.querySelector('.lm-price-head time');
  const compare = desk.querySelector('.lm-compare select');
  const clear = desk.querySelector('.lm-compare button');
  const params = new URL(location.href).searchParams;
  const dollars = new Intl.NumberFormat('en-US', { currency:'USD', style:'currency' });
  const percentage = new Intl.NumberFormat('en-US', {
    style:'percent', signDisplay:'exceptZero', minimumFractionDigits:2, maximumFractionDigits:2
  });
  const label = new Intl.DateTimeFormat('en-GB', { dateStyle:'medium', timeZone:'UTC' });
  const labels = dates.map(day => label.format(new Date(day)));
  const last = dates.length - 1;
  const requested = document.querySelector('[data-tv-main]').dataset.tvSymbol;
  const match = quotes.find(button => [button.dataset.ticker, button.dataset.market].includes(requested));
  let active = match || quotes.find(button => button.dataset.ticker === 'AAPL');
  let peer = quotes.find(button => button !== active && button.dataset.ticker === params.get('compare'));
  let period = periods.find(button => button.textContent === params.get('period'))?.textContent || '3M';
  let first, low, high, lines;
  let pinned = last;

  if (!match && requested) {
    const message = desk.querySelector('.lm-unavailable');
    message.hidden = false;
    message.textContent = 'No saved prices for ' + requested + '. Showing Apple instead.';
  }
  function y(value) {
    return 100 * (high - value) / (high - low);
  }
  function display(index) {
    const descriptions = lines.map(line => {
      const price = dollars.format(line.prices[index]);
      const delta = line.prices[index] / line.prices[first] - 1;
      const performance = percentage.format(delta);
      line.price.textContent = price;
      line.change.textContent = performance + (peer ? '' : ' since ' + labels[first]);
      line.change.dataset.sign = Math.sign(delta);
      line.point.style.top = y(line.values[index]) + '%';
      return line.ticker + ' ' + price + ', ' + performance;
    });
    time.dateTime = dates[index];
    time.textContent = labels[index];
    range.value = String(index);
    range.setAttribute('aria-valuetext', labels[index] + ', ' + descriptions.join('. ') + ' since ' + labels[first]);
    cursor.style.left = 100 * (index - first) / (last - first) + '%';
  }
  function series(button, i) {
    const { ticker, name } = button.dataset;
    const column = desk.querySelector(i ? '.lm-secondary' : '.lm-primary');
    const title = peer && ticker === 'SPY' ? 'S&P 500 ETF' : name;
    column.querySelector('h2,h3').textContent = title + ' · ' + ticker;
    const prices = closes[ticker];
    // A common starting close and shared session indices keep returns comparable.
    const values = peer ? prices.map(price => price / prices[first] - 1) : prices;
    return {
      ticker, prices, values, point:cursor.children[i],
      price:column.querySelector('strong'), change:column.querySelector('span'),
      curve:desk.querySelector(i ? '.lm-peer' : '.lm-curve')
    };
  }
  function draw() {
    const { ticker } = active.dataset;
    compare.value = peer?.dataset.ticker || '';
    for (const option of compare.options) option.disabled = option.value === ticker;
    compare.options[0].textContent = peer ? 'Remove' : 'Compare';
    clear.hidden = !peer;
    desk.classList.toggle('lm-comparing', Boolean(peer));
    desk.querySelector('.lm-secondary').hidden = cursor.lastElementChild.hidden = !peer;
    range.setAttribute('aria-label', peer ? ticker + ' and ' + compare.value + ' price changes' : ticker + ' daily closing price');
    quotes.forEach(button => {
      button.setAttribute('aria-pressed', String(active === button));
      button.classList.toggle('lm-benchmark', button === peer);
    });
    periods.forEach(button => button.setAttribute('aria-pressed', String(button.textContent === period)));
    const start = new Date(dates[last]);
    if (period === '1W') start.setUTCDate(start.getUTCDate() - 7);
    else start.setUTCMonth(start.getUTCMonth() - ({'1M':1,'3M':3,'1Y':12})[period]);
    const since = start.toISOString().slice(0,10);
    first = Math.min(last - 1, dates.findIndex(date => date >= since));
    desk.querySelector('[data-since]').textContent = peer ? ' · Change since ' + labels[first] : '';
    lines = (peer ? [active, peer] : [active]).map(series);
    const visible = lines.flatMap(line => line.values.slice(first));
    const min = Math.min(...visible), max = Math.max(...visible);
    const margin = Math.max((max - min) * .08, peer ? .0001 : .01);
    low = min - margin;
    high = max + margin;
    // Fit round percentage intervals on either side of zero. The common
    // starting value always falls on a labelled grid line.
    let divisions = 4;
    if (peer) {
      const target = (high - low) / 5;
      const base = 10 ** Math.floor(Math.log10(target));
      const step = base * [1, 2, 2.5, 5, 10].find(n => n * base >= target);
      const bottom = Math.floor(low / step), top = Math.ceil(high / step);
      low = step * bottom;
      high = step * top;
      divisions = top - bottom;
    }
    desk.querySelector('.lm-zero').setAttribute('d', peer ? 'M0 ' + (3 * y(0)) + 'H1000' : '');
    desk.querySelector('.lm-peer').removeAttribute('d');
    lines.forEach((line, i) => {
      const path = line.values.slice(first).map((value, index) =>
        (index ? 'L' : 'M') + (1000 * index / (last - first)).toFixed(2) + ' ' + (3 * y(value)).toFixed(2)
      ).join('');
      line.curve.setAttribute('d', path);
      if (!i) desk.querySelector('.lm-area').setAttribute('d', peer ? '' : path + 'L1000 300H0Z');
    });
    desk.querySelector('.lm-trace').style.setProperty('--lm-step', 100 / divisions + '%');
    const ticks = Array.from({length:(peer ? divisions : 2) + 1}, (_, i) => {
      const tick = document.createElement('span');
      const value = high - i * (high - low) / (peer ? divisions : 2);
      tick.textContent = peer ? Number((100 * value).toFixed(2)) + '%' : value.toFixed(2);
      return tick;
    });
    desk.querySelector('.lm-scale').replaceChildren(...ticks);
    desk.querySelectorAll('.lm-dates span').forEach((span,i) => {
      span.textContent = labels[Math.round(first + i * (last - first) / 2)];
    });
    range.min = String(first);
    range.max = String(last);
    display(pinned = pinned >= first ? pinned : last);
    if (window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      desk.querySelector('.lm-trace svg').animate([{opacity:.45}, {opacity:1}], { duration:240, easing:'ease-out' });
    }
  }
  function update() {
    const url = new URL(location.href);
    url.searchParams.set('symbol', active.dataset.market);
    if (peer) url.searchParams.set('compare', peer.dataset.ticker);
    else url.searchParams.delete('compare');
    if (period === '3M') url.searchParams.delete('period');
    else url.searchParams.set('period', period);
    history.replaceState(history.state, '', url);
    draw();
  }
  compare.addEventListener('change', () => {
    peer = quotes.find(button => button !== active && button.dataset.ticker === compare.value);
    update();
  });
  clear.addEventListener('click', () => {
    peer = undefined;
    update();
    compare.focus({preventScroll:true});
  });
  periods.forEach(button => button.addEventListener('click', () => {
    period = button.textContent;
    update();
  }));
  quotes.forEach(button => button.addEventListener('click', () => {
    if (button === peer) peer = active;
    active = button;
    desk.querySelector('.lm-unavailable').hidden = true;
    desk.ownerDocument.querySelectorAll('[data-tv-picks] [data-symbol]').forEach(pick => {
      pick.setAttribute('aria-pressed', String(pick.dataset.symbol === active.dataset.market));
    });
    // The archive controller keeps the optional TradingView panels in sync.
    document.dispatchEvent(new CustomEvent('korvnt:price', { detail:active.dataset.market }));
    update();
    showActive();
  }));
  function showActive() {
    list.scrollLeft = active.offsetLeft - (list.clientWidth - active.clientWidth) / 2;
  }
  for (const step of desk.querySelectorAll('.lm-step')) {
    step.hidden = false;
    step.addEventListener('click', () => {
      const next = quotes.indexOf(active) + Number(step.dataset.step);
      quotes[(next + quotes.length) % quotes.length].click();
    });
  }
  range.addEventListener('input', () => display(pinned = range.valueAsNumber));
  range.addEventListener('keydown', event => {
    if (event.key === 'Escape') display(pinned = last);
  });
  range.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || event.buttons) return;
    const box = range.getBoundingClientRect();
    const point = (event.clientX - box.left - 4) / (box.width - 8);
    display(Math.round(first + Math.max(0, Math.min(1, point)) * (last - first)));
  });
  range.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button === 0) pinned = range.valueAsNumber;
  });
  range.addEventListener('pointerleave', () => display(pinned));
  range.addEventListener('focus', () => display(pinned));
  draw();
  showActive();
  if ('ResizeObserver' in window) new ResizeObserver(showActive).observe(list);
})();
