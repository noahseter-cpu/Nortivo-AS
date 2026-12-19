(function(){"use strict";var D=document.querySelector("main[data-mode]");if(!D)return;var oe=D.getAttribute("data-api")||"",Be="http://www.w3.org/2000/svg",I="\u2212",Oe=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"],je=["January","February","March","April","May","June","July","August","September","October","November","December"],z=/^[A-Z][A-Z0-9.-]{0,9}$/,u=function(e){return document.getElementById(e)};function c(e,t,n){var a=document.createElement(e);for(var o in t||{})t[o]!=null&&a.setAttribute(o,t[o]);return[].concat(n==null?[]:n).forEach(function(r){r!=null&&a.appendChild(typeof r=="string"?document.createTextNode(r):r)}),a}function T(e,t,n,a){var o=document.createElementNS(Be,e);for(var r in t)t[r]!=null&&o.setAttribute(r,t[r]);return n!=null&&(o.textContent=n),a&&a.appendChild(o),o}function ve(e){var t=T("svg",{class:"icon","aria-hidden":"true"});return T("use",{href:"#i-"+e},null,t),t}function f(e){return e!=null&&isFinite(e)}function j(e,t,n){var a=Math.abs(e).toFixed(t);return+a==0?0 .toFixed(t)+(n||""):(e>0?"+":I)+a+(n||"")}function P(e){var t=e.charAt(0)==="+"?"mv--up":e.charAt(0)===I?"mv--down":null;return c("span",{class:t},e)}function ge(e,t){e.textContent="",t.split(/([+−]\d[\d,.]*%)/).forEach(function(n){n&&e.appendChild(/^[+−]\d/.test(n)&&/%$/.test(n)?P(n):document.createTextNode(n))})}function be(e){var t=e.filter(f).sort(function(a,o){return a-o});if(!t.length)return null;var n=Math.floor(t.length/2);return t.length%2?t[n]:(t[n-1]+t[n])/2}function $(e){var t=e.filter(f);return t.length?t.reduce(function(n,a){return n+a},0)/t.length:null}var F="$";function G(e){if(!f(e))return"n/a";var t=Math.abs(e),n=e<0?I:"";return t>=1e12?n+F+(t/1e12).toFixed(2)+"tn":t>=1e9?n+F+(t/1e9).toFixed(t>=1e11?0:1)+"bn":t>=1e6?n+F+(t/1e6).toFixed(0)+"m":n+F+t.toLocaleString("en-US",{maximumFractionDigits:0})}function Je(e,t){return(t==="USD"?"$":F)+e.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})}function k(e){return f(e)?e.toFixed(1)+"x":"n/a"}function R(e,t){return f(e)?e.toFixed(t==null?1:t)+"%":"n/a"}function ce(e){var t=String(e).split("-");return+t[2]+" "+Oe[+t[1]-1]+" "+t[0]}function $e(e){return new Date(e*1e3).toLocaleTimeString("en-US",{timeZone:"America/New_York",hour:"numeric",minute:"2-digit"}).replace("AM","am").replace("PM","pm")}function ye(e){var t=new Date(e*1e3).toLocaleDateString("en-GB",{timeZone:"America/New_York",day:"numeric",month:"short"});return t.replace("Sept","Sep")}function Ge(e){var t=Date.now()/1e3-e;return t<3600?Math.max(1,Math.round(t/60))+" min ago":t<86400?Math.round(t/3600)+" h ago":t<172800?"Yesterday":ye(e)}function N(e,t){return fetch(oe+e,{headers:{Accept:"application/json"}}).then(function(n){return n.json().catch(function(){return{}}).then(function(a){if(!n.ok||a.error){var o=new Error(a.error&&a.error.message||"The data did not load.");throw o.code=a.error&&a.error.code||"upstream",o.retryAfter=a.error&&a.error.retryAfter,o}return a})},function(){if(!t)return new Promise(function(a){setTimeout(a,1500)}).then(function(){return N(e,!0)});var n=new Error("The connection failed.");throw n.code="network",n})}var le={};function E(e,t){e&&e.setAttribute("data-st",t)}function Q(e,t,n,a){E(e,"error");var o=e.querySelector(".pf-err"),r={busy:t+" did not load: the data source is busy.",plan:t+" are not in the current data plan.",network:t+" did not load: the connection failed.",config:"The data service is not set up yet."}[n.code]||t+" did not load.",d=n.code==="busy"?Math.min(n.retryAfter||60,300):0,l=n.code==="busy"?d>=300?"The free data allowance is used up for now. Try again later.":"It will try again on its own in "+d+" seconds.":n.code==="network"?"Check your connection, then try again.":n.code==="plan"?"Nortivo uses the free plans of its data sources, which leave this out.":"The data source did not answer. Try again in a moment.",i=n.code==="plan"||n.code==="config"?null:c("button",{class:"btn btn--ghost btn--sm",type:"button"},d?"Try again now":"Try again");o.textContent="",o.appendChild(c("div",{class:"pf-errbox",role:"alert"},[ve("warning-circle"),c("p",{},r),c("small",{},l),i]));var h=e.id;clearTimeout(le[h]),i&&i.addEventListener("click",function(){clearTimeout(le[h]),a()}),d&&d<300&&(le[h]=setTimeout(a,d*1e3))}function W(e){var t=u(e);t&&(t.hidden=!0);var n=document.querySelector('.pf-subnav a[href="#'+e+'"]');n&&(n.parentNode.hidden=!0)}function Z(e,t){if(!(!t.stale||!e)){var n=e.querySelector(".co-src")||u("pf-side-src");n&&!n.querySelector(".pf-stale")&&n.appendChild(c("span",{class:"pf-stale"}," Saved copy from "+ce(t.asOf.slice(0,10))+": the data source did not answer just now."))}}var _=D.getAttribute("data-mode"),ue=new URLSearchParams(location.search),xe=_==="index"?"live/":_==="live"?"./":"../live/";function X(e){location.href=xe+"?t="+encodeURIComponent(e.toUpperCase())}function Qe(){var e=u("pf-form"),t=u("pf-q"),n=u("pf-res"),a=u("pf-more"),o=u("pf-status"),r=window.andraCoFilter||function(){return[]},d={};[].forEach.call(document.querySelectorAll(".co-tab tbody tr[data-t]"),function(m){d[m.getAttribute("data-t")]=1}),e.hidden=!1;var l=[],i=-1,h,v=0,s="";function C(m){l=m,i=-1,n.textContent="",m.forEach(function(w,A){var p=c("a",{href:xe+"?t="+encodeURIComponent(w.t),tabindex:"-1"},[c("b",{},w.t),c("span",{},w.name)]);n.appendChild(c("li",{role:"option",id:"pf-opt-"+A,"aria-selected":"false"},p))}),a.hidden=!m.length,t.setAttribute("aria-expanded",m.length?"true":"false"),t.removeAttribute("aria-activedescendant")}function M(m){l.length&&(i=(m+l.length)%l.length,[].forEach.call(n.children,function(w,A){w.setAttribute("aria-selected",A===i?"true":"false")}),t.setAttribute("aria-activedescendant","pf-opt-"+i),n.children[i].scrollIntoView({block:"nearest"}))}t.addEventListener("input",function(){clearTimeout(h);var m=t.value.trim(),w=r(m.toLowerCase());if(!m){C([]),o.textContent="";return}oe&&(h=setTimeout(function(){var A=++v;N("/search?q="+encodeURIComponent(m)).then(function(p){if(A===v){var y=(p.results||[]).filter(function(L){return!d[L.t]});C(y),o.textContent=w.length||y.length?s?"No US-listed company trades as "+s+". These match the name.":"":s?"No US-listed company trades as "+s+", and none matches that name.":"No US-listed company matches \u201C"+m+"\u201D. Check the ticker, or try the company\u2019s name.",s=""}},function(p){A===v&&(C([]),w.length||(o.textContent=p.code==="busy"?"Search is busy. Press Enter to open "+m.toUpperCase()+" directly, or try again in a minute.":"Search did not answer. Press Enter to open a ticker directly."))})},220))}),t.addEventListener("keydown",function(m){m.key==="ArrowDown"?(m.preventDefault(),M(i+1)):m.key==="ArrowUp"?(m.preventDefault(),M(i-1)):m.key==="Escape"&&(t.value="",t.dispatchEvent(new Event("input")))}),e.addEventListener("submit",function(m){if(m.preventDefault(),i>=0&&l[i])return X(l[i].t);var w=t.value.trim(),A=r(w.toLowerCase())[0],p=document.querySelector('.co-tab tbody tr[data-t="'+w.toUpperCase().replace(/[^A-Z0-9.-]/g,"")+'"] a');if(p)return location.href=p.getAttribute("href");if(A)return location.href=A.querySelector("a").getAttribute("href");if(l[0])return X(l[0].t);z.test(w.toUpperCase())&&X(w)});var S=ue.get("q");if(S){var x=(ue.get("nf")||"").toUpperCase();z.test(x)&&(s=x),t.value=S,t.dispatchEvent(new Event("input")),t.focus()}}if(_==="index")return Qe();var we=u("pf-form2");we&&we.addEventListener("submit",function(e){e.preventDefault();var t=u("pf-q2").value.trim();z.test(t.toUpperCase())?X(t):t&&(location.href="../?q="+encodeURIComponent(t))});var b,g=null,Y=null,B=null,U;if(_==="company")b=D.getAttribute("data-t"),U=D.getAttribute("data-name");else{if(b=(ue.get("t")||"").trim().toUpperCase(),!z.test(b)){location.replace("../"+(b?"?q="+encodeURIComponent(b.toLowerCase()):""));return}var se={};try{se=JSON.parse(D.getAttribute("data-known")||"{}")}catch(e){}if(se[b]){location.replace("../"+se[b]+"/");return}if(!oe){u("pf-lede").textContent="The live company profiles are not connected to their data yet.";return}U=b,[].forEach.call(document.querySelectorAll("[data-part]"),function(e){E(e,"loading")}),u("pf-title").textContent=b,document.title=b+": Companies: Nortivo"}function Ze(e){U=e,u("pf-title").textContent=e,document.title=e+" ("+b+"): Nortivo",[].forEach.call(document.querySelectorAll(".pf-name"),function(t){t.textContent=e})}var fe=u("pf-quote");
function marketEditionQuoteMeta(quote, now = Date.now()) {
  const source = quote.source === 'Tencent' ? 'Tencent'
    : quote.source == null || quote.source === 'Finnhub' ? 'Finnhub' : 'Market data';
  const timestamp = marketEditionQuoteTime(quote);
  const observed = new Date(timestamp);
  const age = now - timestamp;
  const recent = quote.stale !== true && age >= 0 && age <= marketEditionRecentQuoteAge;
  const live = recent && quote.streamed === true && age <= marketEditionLiveQuoteAge;
  const freshness = live ? 'Live quote' : quote.stale === true ? 'Cached quote' : recent ? 'Recent quote' : 'Last available quote';
  if (!Number.isFinite(observed.getTime())) return { source, freshness, live };

  return {
    source, live,
    freshness: freshness + ', ' + marketEditionQuoteDate.format(observed) + ' at ' + marketEditionQuoteClock.format(observed) + ' ET',
  };
}
const marketEditionLiveQuoteAge = 10_000;
const marketEditionRecentQuoteAge = 120_000;
const marketEditionQuoteDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/New_York', day: 'numeric', month: 'short', year: 'numeric',
});
const marketEditionQuoteClock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', second: '2-digit',
});
let marketEditionQuoteFeed;
function marketEditionQuoteTime(quote) {
  return Number.isFinite(quote.time) && quote.time > 0 ? quote.time * 1000 : NaN;
}
function createMarketEditionQuoteFeed() {
  const streamTimeout = 15_000;
  let active = false;
  let initial = true;
  let connection;
  let streamHasTicks = false;
  let lastFrameTime = 0;
  let retryDelay = streamTimeout;
  let marketReopensAt = 0;
  let request;
  let retryTimer;
  let watchdogTimer;
  let labelTimer;

  function visible() {
    return active && !document.hidden;
  }

  function renderQuote(movementChanged) {
    clearTimeout(labelTimer);
    Ce(movementChanged);
    if (!visible() || !B || B.stale === true) return;
    const age = Date.now() - marketEditionQuoteTime(B);
    const limit = B.streamed && age <= marketEditionLiveQuoteAge ? marketEditionLiveQuoteAge : marketEditionRecentQuoteAge;
    if (age <= limit) labelTimer = setTimeout(() => renderQuote(false), age < 0 ? -age : limit - age + 1);
  }

  function accept(quote, streamed) {
    if (quote?.t !== b || !Number.isFinite(quote.price) || quote.price <= 0) return false;
    const timestamp = marketEditionQuoteTime(quote);
    const previous = B ? marketEditionQuoteTime(B) : NaN;
    if (timestamp > Date.now() + 5000) return false;
    if (streamed && (!Number.isFinite(timestamp) || quote.source !== 'Tencent' || quote.stale === true)) return false;
    if (Number.isFinite(previous) && (!Number.isFinite(timestamp) || timestamp < previous)) return true;
    if (B && timestamp === previous && !streamed) {
      if (B.streamed) return true;
      if (quote.stale === true) {
        B = { ...B, stale: true };
        renderQuote(false);
        return true;
      }
    }

    const movementChanged = !B || B.price !== quote.price || B.change !== quote.change
      || B.changePct !== quote.changePct || B.currency !== quote.currency || B.source !== quote.source;
    if (!movementChanged && Object.is(timestamp, previous) && B.streamed === streamed && B.stale === quote.stale) return true;
    B = { ...quote, streamed };
    renderQuote(movementChanged);
    if (typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('co-quote', { detail: B }));
    }
    return true;
  }

  function failed(error, firstAttempt) {
    if (B) {
      B = { ...B, stale: true, streamed: false };
      renderQuote(false);
      return;
    }
    if (error.code === 'not_found' && firstAttempt && _ === 'live') return Ve();
    if (_ !== 'company') Q(fe, 'The price', error, function () {
      E(fe, 'loading');
      snapshot();
    });
  }

  function snapshot() {
    if (!visible() || streamHasTicks || request) return;
    const firstAttempt = initial;
    initial = false;
    const pending = N('/quote?t=' + encodeURIComponent(b), true);
    request = pending;
    pending.then(quote => {
      if (request !== pending) return;
      request = null;
      if (!visible() || streamHasTicks) return;
      if (!accept(quote, false)) failed({ code: 'upstream' }, firstAttempt);
    }, error => {
      if (request !== pending) return;
      request = null;
      if (visible() && !streamHasTicks) failed(error, firstAttempt);
    });
    return pending;
  }

  function disconnect() {
    connection?.close();
    connection = null;
    streamHasTicks = false;
    clearTimeout(watchdogTimer);
    if (B?.streamed) B = { ...B, streamed: false };
    renderQuote(false);
  }

  function schedule(delay) {
    clearTimeout(retryTimer);
    if (visible()) retryTimer = setTimeout(connect, Math.min(delay, 86_400_000));
  }

  function unavailable() {
    disconnect();
    snapshot();
    schedule(retryDelay);
    retryDelay = Math.min(retryDelay * 2, 60_000);
  }

  function connect() {
    if (!visible()) return;
    if (marketReopensAt > Date.now()) return schedule(marketReopensAt - Date.now());
    if (typeof EventSource !== 'function') {
      snapshot();
      return schedule(60_000);
    }

    try {
      const transport = new EventSource('/api/market-stream?t=' + encodeURIComponent(b));
      connection = transport;
      const watch = () => {
        clearTimeout(watchdogTimer);
        watchdogTimer = setTimeout(unavailable, streamTimeout);
      };
      watch();
      transport.onerror = () => { if (connection === transport) unavailable(); };
      transport.onmessage = event => {
        if (connection !== transport || !visible()) return;
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (message?.type === 'renew') {
          disconnect();
          return schedule(1000);
        }
        if (message?.type === 'closed') {
          const retryAt = Date.parse(message.retryAt);
          if (!Number.isFinite(retryAt) || retryAt <= Date.now()) return unavailable();
          marketReopensAt = retryAt;
          disconnect();
          snapshot();
          return schedule(retryAt - Date.now());
        }
        if (message?.type === 'unavailable') return unavailable();
        if (message?.type !== 'tick' || message.provider !== 'tencent'
          || !Number.isFinite(message.ts) || message.ts < lastFrameTime || !accept(message.data?.[b], true)) return;
        lastFrameTime = message.ts;
        streamHasTicks = true;
        retryDelay = streamTimeout;
        watch();
      };
    } catch {
      unavailable();
    }
  }

  return {
    resume() {
      if (active || document.hidden) return;
      active = true;
      if (B) renderQuote(false);
      snapshot();
      connect();
    },
    pause() {
      active = false;
      clearTimeout(retryTimer);
      request = null;
      disconnect();
    },
  };
}
function He() {
  if (!oe || u('pf-qmeta')?.hasAttribute?.('data-offline-archive')) return;
  const feed = marketEditionQuoteFeed = createMarketEditionQuoteFeed();
  document.addEventListener('visibilitychange', () => (document.hidden ? feed.pause() : feed.resume()));
  window.addEventListener('pagehide', feed.pause);
  window.addEventListener('pageshow', feed.resume);
  feed.resume();
}
function Ce(movementChanged = true) {
  const quote = B;
  if (!quote) return;
  if (movementChanged) {
    u('pf-px').textContent = Je(quote.price, quote.currency);
    const change = u('pf-chg');
    change.textContent = '';
    if (Number.isFinite(quote.change) && Number.isFinite(quote.changePct)) {
      const sign = quote.change > 0 ? '+' : quote.change < 0 ? I : '';
      change.appendChild(P(sign + Je(Math.abs(quote.change), quote.currency)));
      change.appendChild(document.createTextNode(' ('));
      change.appendChild(P(j(quote.changePct, 2, '%')));
      change.appendChild(document.createTextNode(') on the day'));
    }
    E(fe, 'ok');
    he();
    Se();
  }
  const metadata = u('pf-qmeta');
  const exchange = g?.profile?.exchange || D.getAttribute('data-exchange');
  const { source, freshness, live } = marketEditionQuoteMeta(quote);
  const description = freshness + '. ' + b + (exchange ? ', ' + exchange : '') + '. ' + source + '.';
  if (metadata.textContent !== description) {
    metadata.textContent = '';
    metadata.appendChild(live ? c('span', { class: 'pf-live' }, description) : document.createTextNode(description));
  }
}
function Ve(){marketEditionQuoteFeed?.pause(),location.replace("../?q="+encodeURIComponent(b.toLowerCase())+"&nf="+encodeURIComponent(b))}var J=u("pf-side"),ee=["pf-about","pf-years","pf-margins","pf-st","pf-mult"];function Ee(){return ee.concat("pf-side").forEach(function(e){E(u(e),"loading")}),N("/fundamentals?t="+b).then(function(e){g=e,F=!e.profile.currency||e.profile.currency==="USD"?"$":e.profile.currency+" ",Ze(e.profile.name),Ce(),u("pf-crumb").textContent=e.profile.sector||"US-listed company",We(),Z(J,e)},function(e){if(e.code==="not_found"){ee.forEach(W),E(J,"ok"),u("pf-crumb").textContent="US-listed",u("pf-lede").textContent="No company profile or financial statements are available for "+b+": it may be a fund or a recent listing.";return}Q(u("pf-about"),"The company\u2019s figures",e,ze),E(J,"error");var t=J.querySelector(".pf-err");t.textContent="",t.appendChild(c("p",{class:"pf-side-err"},"Not loaded yet.")),ee.slice(1).forEach(function(n){u(n).hidden=!0})})}function ze(){ee.slice(1).forEach(function(e){u(e).hidden=!1}),Ee()}function Se(){if(!g)return;var e=g.metrics||{},t=g.years,n=t[t.length-1]||{},a=B?B.price:null,o=f(e.marketCap)?e.marketCap:g.profile.marketCap;function r(h,v,s){u("pf-k-"+h).textContent=v,u("pf-k-"+h+"-n").textContent=s||"\xA0"}r("mcap",G(o),f(o)&&a?(o/a/1e9).toFixed(2)+"bn shares":""),r("pe",k(e.pe),f(e.eps)?"EPS "+(e.eps<0?I:"")+F+Math.abs(e.eps).toFixed(2):"Last 12 months"),r("ev",k(f(e.evEbitda)?e.evEbitda:n.evEbitda),f(e.evEbitda)?"Last 12 months":n.fy?"Fiscal year "+n.fy:""),r("ps",k(e.ps),"Last 12 months");var d=f(n.freeCashFlow)&&f(o)&&o>0?n.freeCashFlow/o*100:null;r("fcf",R(d),f(n.freeCashFlow)?G(n.freeCashFlow)+" in "+n.fy:"");var l=n.netDebt;u("pf-k-nd").parentNode.querySelector(".kpi__name").textContent=f(l)&&l<0?"Net cash":"Net debt",r("nd",f(l)?G(Math.abs(l)):"n/a",f(l)&&f(n.ebitda)&&n.ebitda>0&&l>0?(l/n.ebitda).toFixed(1)+"x EBITDA":n.fy?"Fiscal year "+n.fy:"");var i=e.dividendYield;r("dy",f(i)&&i>0?i.toFixed(2)+"%":"None",f(e.dividendPerShare)&&e.dividendPerShare>0?F+e.dividendPerShare.toFixed(2)+" a share":"No dividend in the last year"),r("range",f(e.low52)&&f(e.high52)?F+Math.round(e.low52).toLocaleString("en-US")+"\u2013"+Math.round(e.high52).toLocaleString("en-US"):"n/a",f(e.beta)||f(g.profile.beta)?"Beta "+(f(e.beta)?e.beta:g.profile.beta).toFixed(2):""),u("pf-side-src").textContent=(B?"Quote: "+marketEditionQuoteMeta(B).source+". ":"")+"Figures: Financial Modeling Prep"+(n.end?", annual report for the year to "+ce(n.end):"")+"; Finnhub for the last twelve months. Refreshed daily.",Z(J,g),E(J,"ok")}function We(){var e=g.profile,t=g.years,n=t[t.length-1],a=t[t.length-2],o=u("pf-lede");o.textContent="";var r=[e.sector,e.industry].filter(Boolean).join(", ");o.appendChild(document.createTextNode((r?r+". ":"")+(n?"Revenue of "+G(n.revenue)+" in the fiscal year to "+ce(n.end):""))),n&&a&&a.revenue>0&&(o.appendChild(document.createTextNode(", ")),o.appendChild(P(j((n.revenue/a.revenue-1)*100,1,"%")))),n&&f(n.operatingIncome)&&n.revenue?o.appendChild(document.createTextNode(", with an operating margin of "+R(n.operatingIncome/n.revenue*100)+".")):n&&o.appendChild(document.createTextNode(".")),!n&&g.missing&&g.missing.indexOf("income")!==-1&&o.appendChild(document.createTextNode("Its financial statements are not in the free data plan Nortivo uses.")),u("pf-desc").textContent=e.description||"No description is available for "+e.name+".";var d=u("pf-facts");if(d.textContent="",[["Sector",e.sector],["Industry",e.industry],["Chief executive",e.ceo],["Employees",f(e.employees)?e.employees.toLocaleString("en-US"):""],["Headquarters",e.city],["Listed since",e.ipoDate?e.ipoDate.slice(0,4):""]].forEach(function(s){s[1]&&d.appendChild(c("div",{},[c("dt",{},s[0]),c("dd",{},s[1])]))}),e.website){var l=e.website.replace(/^https?:\/\/(www\.)?/,"").replace(/\/.*$/,"");d.appendChild(c("div",{},[c("dt",{},"Website"),c("dd",{},c("a",{class:"link",href:e.website,rel:"noopener nofollow"},l))]))}if(E(u("pf-about"),"ok"),Se(),!t.length)["pf-years","pf-margins","pf-st"].forEach(W);else{u("pf-years-h").textContent="Revenue and profit, "+t.length+(t.length===1?" year":" years"),["pf-years","pf-margins","pf-st"].forEach(function(s){E(u(s),"ok")}),O=Math.max.apply(null,t.map(function(s){return Math.abs(s.revenue||0)}))>=2e9?1e9:1e6;var i=(O===1e9?"billions":"millions")+" of "+(F==="$"?"US dollars":F.trim());[].forEach.call(document.querySelectorAll(".pf-unit"),function(s){s.textContent="in "+i}),[].forEach.call(document.querySelectorAll(".pf-unit-cap"),function(s){s.textContent="In "+i}),Ie("is")}pe(),E(u("pf-mult"),"ok"),qe();var h=u("pf-st").querySelector(".co-src");if(g.missing&&g.missing.length){var v=g.missing.filter(function(s){return s!=="metrics"}).map(function(s){return{income:"income statement",balance:"balance sheet",cash:"cash flow",ratios:"historical multiples"}[s]});v.length&&!h.querySelector(".pf-gap")&&h.appendChild(c("span",{class:"pf-gap"}," Not available on the current data plan: "+v.join(", ")+"."))}[].forEach.call(document.querySelectorAll("#pf-years, #pf-margins, #pf-st, #pf-mult"),function(s){Z(s,g)})}var O=1e9;function Xe(e){var t=Math.pow(10,Math.floor(Math.log10(e||1))),n=e/t;return(n<=1?1:n<=2?2:n<=2.5?2.5:n<=5?5:10)*t}function Ae(e,t,n,a){e.textContent="";var o=T("svg",{class:"chart",viewBox:"0 0 "+t+" "+n,width:t,height:n,role:"img","aria-label":a});return e.appendChild(o),o}function Me(e,t){var n=Xe((t-e)/4||1);return{lo:Math.floor(e/n)*n,hi:Math.ceil(t/n)*n||n,step:n}}function Te(e,t,n,a,o){e.setAttribute("tabindex","0");var r=t-1;function d(l){for(var i=e.getBoundingClientRect(),h=(l.clientX-i.left)*o/i.width,v=0,s=1;s<t;s++)Math.abs(n(s)-h)<Math.abs(n(v)-h)&&(v=s);r=v,a(r)}e.addEventListener("pointermove",d),e.addEventListener("pointerdown",d),e.addEventListener("keydown",function(l){var i={ArrowLeft:-1,ArrowRight:1}[l.key];i&&(l.preventDefault(),r=Math.max(0,Math.min(t-1,r+i)),a(r))}),a(r)}function Ke(e,t,n,a,o){var r=e.clientWidth;if(r){var d=Math.max(180,Math.min(260,r*.42)),l=16,i=24,h=46,v=[];if(a.forEach(function(p){p.vals.forEach(function(y){f(y)&&v.push(y)})}),!!v.length){for(var s=Me(Math.min(0,Math.min.apply(null,v)),Math.max(0,Math.max.apply(null,v))),C=function(p){return l+(d-l-i)*(s.hi-p)/(s.hi-s.lo)},M=Ae(e,r,d,o.label),S=s.lo;S<=s.hi+s.step/2;S+=s.step)T("line",{class:Math.abs(S)<s.step/1e6?"zero-line":"grid-line",x1:0,x2:r-h,y1:C(S),y2:C(S)},null,M),T("text",{class:"chart__label",x:r-h+6,y:C(S)+4},o.axis(S),M);var x=(r-h)/n.length,m=x*.72,w=m/a.length,A=T("rect",{class:"hover-band",x:0,y:l,width:x,height:d-l-i,opacity:0},null,M);n.forEach(function(p,y){var L=y*x+(x-m)/2;a.forEach(function(q,ie){var V=q.vals[y];if(f(V)){var Ye=T("rect",{class:q.cls,x:L+ie*w+1,y:Math.min(C(V),C(0)),width:Math.max(2,w-2),height:Math.max(1,Math.abs(C(V)-C(0)))},null,M);q.cls==="fill"&&(Ye.setAttribute("fill","var(--chart-fill)"),Ye.setAttribute("stroke","var(--chart-line)"))}}),(r>=420||(n.length-1-y)%2===0)&&T("text",{class:"chart__label",x:y*x+x/2,y:d-6,"text-anchor":"middle"},p,M)}),Te(M,n.length,function(p){return p*x+x/2},function(p){A.setAttribute("x",p*x),A.setAttribute("opacity",1),ge(t,o.read(p))},r)}}}function Fe(e,t,n,a,o){var r=e.clientWidth;if(!(!r||n.length<2)){var d=Math.max(180,Math.min(240,r*.38)),l=12,i=24,h=46,v=6,s=[];if(a.forEach(function(p){p.vals.forEach(function(y){f(y)&&s.push(y)})}),!!s.length){for(var C=Me(Math.min.apply(null,s),Math.max.apply(null,s)),M=function(p){return l+(d-l-i)*(C.hi-p)/(C.hi-C.lo)},S=function(p){return v+(r-h-v*2)*p/(n.length-1)},x=Ae(e,r,d,o.label),m=C.lo;m<=C.hi+C.step/2;m+=C.step)T("line",{class:"grid-line",x1:0,x2:r-h,y1:M(m),y2:M(m)},null,x),T("text",{class:"chart__label",x:r-h+6,y:M(m)+4},o.axis(m),x);n.forEach(function(p,y){(r>=480||(n.length-1-y)%2===0)&&T("text",{class:"chart__label",x:S(y),y:d-6,"text-anchor":y===0?"start":y===n.length-1?"end":"middle"},p,x)});var w=T("line",{class:"ref",x1:0,x2:0,y1:l,y2:d-i,opacity:0},null,x);a.forEach(function(p){var y="",L=!1;p.vals.forEach(function(ie,V){if(!f(ie)){L=!1;return}y+=(L?" L":" M")+S(V).toFixed(1)+" "+M(ie).toFixed(1),L=!0});var q=T("path",{class:p.cls,d:y.trim()},null,x);p.dot&&(q.setAttribute("stroke-dasharray","1.5 3"),q.setAttribute("stroke-linecap","round"),q.setAttribute("stroke-width","2"))});var A=a.map(function(p){return p.noDot?null:T("circle",{class:"dot",r:3.5,opacity:0},null,x)});Te(x,n.length,S,function(p){w.setAttribute("x1",S(p)),w.setAttribute("x2",S(p)),w.setAttribute("opacity",1),a.forEach(function(y,L){if(A[L]){var q=y.vals[p];A[L].setAttribute("opacity",f(q)?1:0),f(q)&&(A[L].setAttribute("cx",S(p)),A[L].setAttribute("cy",M(q)))}}),ge(t,o.read(p))},r)}}}function ke(e){return e==null?null:e/O}function te(e){return f(e)?(e<0?I:"")+F+Math.abs(e/O).toLocaleString("en-US",{maximumFractionDigits:Math.abs(e/O)<10?1:0})+(O===1e9?"bn":"m"):"n/a"}function et(e){return(e<0?I:"")+F+Math.abs(e).toLocaleString("en-US",{maximumFractionDigits:1})}function Le(e){return"FY"+String(e.fy).slice(2)}function ne(e,t){return f(e[t])&&e.revenue?e[t]/e.revenue*100:null}function qe(){if(!(!g||!g.years.length)){var e=g.years,t=e.map(Le);Ke(u("pf-c-years"),u("pf-r-years"),t,[{vals:e.map(function(i){return ke(i.revenue)}),cls:"fill"},{vals:e.map(function(i){return ke(i.netIncome)}),cls:"bar"}],{axis:et,label:U+" revenue and net income by fiscal year: "+e.map(function(i){return i.fy+" revenue "+te(i.revenue)+", net income "+te(i.netIncome)}).join("; "),read:function(i){var h=e[i],v=e[i-1],s=ne(h,"netIncome");return"FY"+h.fy+": Revenue "+te(h.revenue)+", net income "+te(h.netIncome)+(f(s)?", net margin "+s.toFixed(1)+"%":"")+(v&&v.revenue>0?". Revenue "+j((h.revenue/v.revenue-1)*100,1,"%")+" on the year before":"")}});var n=e.map(function(i){return ne(i,"grossProfit")}),a=e.map(function(i){return ne(i,"operatingIncome")}),o=e.map(function(i){return ne(i,"netIncome")});Fe(u("pf-c-margins"),u("pf-r-margins"),t,[{vals:n,cls:"line"},{vals:a,cls:"dash"},{vals:o,cls:"line",dot:!0}],{axis:function(i){return i+"%"},label:U+" gross, operating and net margin by fiscal year",read:function(i){return"FY"+e[i].fy+": gross "+R(n[i])+", operating "+R(a[i])+", net "+R(o[i])}});var r=e.map(function(i){return f(i.pe)&&i.pe>0&&i.pe<300?i.pe:null}),d=be(r),l=document.querySelector(".pf-pe");l.hidden=r.filter(f).length<2,l.hidden||Fe(u("pf-c-pe"),u("pf-r-pe"),t,[{vals:r,cls:"line"},{vals:r.map(function(){return d}),cls:"dash",noDot:!0}],{axis:function(i){return i+"x"},label:U+" price to earnings at each fiscal year end, median "+k(d),read:function(i){return"FY"+e[i].fy+": P/E "+k(r[i])+" against a median of "+k(d)}})}}var tt={is:[["Revenue","revenue"],["Revenue growth","g","sub"],["Gross profit","grossProfit"],["Operating income","operatingIncome"],["EBITDA","ebitda"],["Net income","netIncome"],["Diluted EPS","eps","eps"]],bs:[["Cash and investments","cash"],["Total debt","debt"],["Net debt","netDebt"],["Shareholders\u2019 equity","equity"],["Total assets","assets"]],cf:[["Cash from operations","operatingCashFlow"],["Capital spending","capex"],["Free cash flow","freeCashFlow"],["Dividends paid","dividends"],["Shares bought back","buybacks"]]};function Ie(e){var t=g.years,n=u("pf-stmt"),a=c("tr",{},[c("th",{scope:"col"},"Fiscal year")].concat(t.map(function(r){return c("th",{scope:"col"},Le(r))}))),o=c("tbody");tt[e].forEach(function(r){var d=t.map(function(l,i){if(r[1]==="g"){var h=t[i-1];return c("td",{},h&&h.revenue>0&&f(l.revenue)?P(j((l.revenue/h.revenue-1)*100,1,"%")):"n/a")}var v=l[r[1]];if(!f(v))return c("td",{},"n/a");if(r[2]==="eps")return c("td",{},(v<0?I:"")+F+Math.abs(v).toFixed(2));var s=Math.abs(v/O);return c("td",{},(v<0?I:"")+s.toLocaleString("en-US",{minimumFractionDigits:1,maximumFractionDigits:1}))});t.every(function(l){return r[1]!=="g"&&!f(l[r[1]])})||o.appendChild(c("tr",{class:r[2]==="sub"?"pf-sub":null},[c("th",{scope:"row"},r[0])].concat(d)))}),n.textContent="",n.appendChild(c("table",{class:"pf-tab"},[c("thead",{},a),o])),n.setAttribute("aria-labelledby","pf-tab-"+e),n.scrollLeft=n.scrollWidth}var H=[].slice.call(document.querySelectorAll("[data-stmt]"));H.forEach(function(e,t){function n(){H.forEach(function(a){var o=a===e;a.setAttribute("aria-selected",o?"true":"false"),a.setAttribute("aria-pressed",o?"true":"false"),a.tabIndex=o?0:-1}),g&&g.years.length&&Ie(e.getAttribute("data-stmt"))}e.addEventListener("click",n),e.addEventListener("keydown",function(a){var o={ArrowLeft:-1,ArrowRight:1}[a.key];if(o){a.preventDefault();var r=H[(t+o+H.length)%H.length];r.focus(),r.click()}})});function pe(){if(g){var e=g.metrics||{},t=g.years.slice(-5),n=(Y||[]).filter(function(r){return r.t!==b}),a=[["P/E",e.pe,$(t.map(function(r){return r.pe>0&&r.pe<300?r.pe:null})),"pe",k],["EV / EBITDA",e.evEbitda,$(t.map(function(r){return r.evEbitda>0?r.evEbitda:null})),"evEbitda",k],["Price to sales",e.ps,$(t.map(function(r){return r.ps})),"ps",k],["Price to book",e.pb,$(t.map(function(r){return r.pb>0?r.pb:null})),"pb",k],["Free cash flow yield",e.fcfYield,$(t.map(function(r){return r.pfcf>0?100/r.pfcf:null})),"fcfYield",R]],o=u("pf-mult-rows");o.textContent="",a.forEach(function(r){var d=Y?be(n.map(function(l){return l[r[3]]})):null;o.appendChild(c("tr",{},[c("th",{scope:"row"},r[0]),c("td",{},r[4](r[1])),c("td",{},r[4](r[2])),c("td",{},Y?r[4](d):"\u2026")]))})}}var re=u("pf-peers"),Ne={};function Ue(){return E(re,"loading"),N("/peers?t="+b).then(function(e){if(Y=e.peers||[],Y.length<2){W("pf-peers"),pe();return}nt(),E(re,"ok"),Z(re,e),pe(),Y.forEach(function(t){t.t!==b&&N("/quote?t="+t.t).then(function(n){Ne[t.t]=n,he()},function(){})})},function(e){Q(re,"The peers",e,Ue)})}function nt(){var e=u("pf-peer-rows");e.textContent="",Y.forEach(function(t){var n=t.t===b,a=n?c("span",{},t.name):c("a",{href:"?t="+encodeURIComponent(t.t)},t.name);e.appendChild(c("tr",{class:n?"pf-self":null},[c("th",{scope:"row"},[a,c("span",{class:"pf-tk"},t.t)]),c("td",{},G(t.marketCap)),c("td",{"data-day":t.t},"\u2026"),c("td",{},f(t.revenueGrowth)?P(j(t.revenueGrowth,1,"%")):"n/a"),c("td",{},R(t.operatingMargin)),c("td",{},k(t.pe>0?t.pe:null)),c("td",{},k(t.evEbitda>0?t.evEbitda:null))]))}),he()}function he(){[].forEach.call(document.querySelectorAll("[data-day]"),function(e){var t=e.getAttribute("data-day"),n=t===b?B:Ne[t];!n||!f(n.changePct)||(e.textContent="",e.appendChild(P(j(n.changePct,2,"%"))))})}var ae=u("pf-news");function De(){return E(ae,"loading"),N("/news?t="+b).then(function(e){var t=u("pf-news-list");t.textContent="",e.items.length||t.appendChild(c("li",{class:"pf-news__none"},c("p",{},"No headlines on "+U+" in the past week."))),e.items.forEach(function(n){t.appendChild(c("li",{},c("a",{href:n.url,rel:"noopener nofollow",target:"_blank"},[c("span",{class:"pf-news__t"},n.title),c("span",{class:"pf-news__m"},[n.source+" \xB7 "+Ge(n.time)+" ",ve("arrow-up-right")])])))}),e.source&&ae.querySelector(".co-src")&&(ae.querySelector(".co-src").textContent=e.source+", refreshed every 15 minutes. Nortivo does not write or check external headlines."),E(ae,"ok"),Z(ae,e)},function(e){Q(ae,"The news",e,De)})}var me=u("pf-analysts");function Pe(){return E(me,"loading"),N("/analysts?t="+b).then(function(e){var t=e.months&&e.months[0],n=t?[["Strong buy",t.strongBuy],["Buy",t.buy],["Hold",t.hold],["Sell",t.sell],["Strong sell",t.strongSell]]:[],a=n.reduce(function(l,i){return l+i[1]},0);if(!a){W("pf-analysts");return}var o=t.period.split("-");u("pf-an-lede").textContent="The recommendations of the "+a+" analyst"+(a===1?"":"s")+" who cover "+U+", "+je[+o[1]-1]+" "+o[0]+".";var r=u("pf-an-bar"),d=u("pf-an-key");r.textContent="",d.textContent="",r.setAttribute("aria-label",n.map(function(l){return l[0]+" "+l[1]}).join(", ")),n.forEach(function(l,i){l[1]&&r.appendChild(c("i",{class:"pf-an-"+(i+1),style:"flex:"+(+l[1]||0)})),d.appendChild(c("span",{},[c("i",{class:"pf-an-"+(i+1)}),l[0]+" ",c("b",{},String(l[1]))]))}),E(me,"ok")},function(e){Q(me,"The analyst figures",e,Pe)})}var Re=[].slice.call(document.querySelectorAll(".pf-subnav a"));if("IntersectionObserver"in window){var rt=new IntersectionObserver(function(e){e.forEach(function(t){t.isIntersecting&&Re.forEach(function(n){n.setAttribute("aria-current",n.getAttribute("href")==="#"+t.target.id?"true":"false")})})},{rootMargin:"-30% 0px -60% 0px"});Re.forEach(function(e){var t=u(e.getAttribute("href").slice(1));t&&rt.observe(t)})}function loadMarketEditionCompanyNews() {
  const pane = _ === 'company' ? u('co-pane-news') : null;
  if (!pane) {
    De();
    Pe();
    return;
  }
  function loadActiveTab() {
    if (pane.hidden) return;
    window.removeEventListener('co-tab', loadActiveTab);
    De();
    Pe();
  }
  window.addEventListener('co-tab', loadActiveTab);
  loadActiveTab();
}
if(He(),loadMarketEditionCompanyNews(),_!=="company"){Ee(),Ue();var _e;window.addEventListener("resize",function(){clearTimeout(_e),_e=setTimeout(qe,150)})}})();
