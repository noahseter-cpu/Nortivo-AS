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

// Keep the archived profile, peer table and fundamentals in sync.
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

function loadMarketEditionCompanyNews() {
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

function deferCompanyNews(source) {
  const boot = 'if(He(),De(),Pe(),';
  if (source.includes('function loadMarketEditionCompanyNews()')) return source;
  if (!source.includes(boot)) throw new Error('The company profile startup has changed.');
  return source.replace(boot, `${loadMarketEditionCompanyNews.toString()}\nif(He(),loadMarketEditionCompanyNews(),`);
}

export function stabilizeMarketEditionQuoteStyles(source) {
  const stableQuote = '.co-quote > #pf-qmeta';
  if (source.includes(stableQuote)) return source;
  return source.trimEnd() + `\n${stableQuote}{display:block;flex:0 0 100%;min-block-size:1lh}`
    + `\n@media(max-width:560px){${stableQuote}{min-block-size:2lh}}\n`;
}

export function adaptMarketEditionCompanyQuote(source) {
  if (source.includes('function createMarketEditionQuoteFeed()')) return deferCompanyNews(source);
  const migrated = source.includes('function marketEditionQuoteMeta(');
  const start = source.indexOf(migrated ? 'function marketEditionQuoteMeta(' : 'function K(e){return N("/quote?t="+b)');
  const end = source.indexOf('function Ve(){clearInterval(de),', start);
  const currencyFormatter = 'function Je(e){return F+e.toLocaleString';
  const attribution = '"Price: Finnhub, live. Figures: Financial Modeling Prep"';
  const boot = 'if(K(!0).then(He),De(),Pe(),';
  if (start < 0 || end < start || !/function Ce\(\)\s*\{/.test(source.slice(start, end))
    || !source.includes(boot) || !migrated && (!source.includes(currencyFormatter) || !source.includes(attribution))) {
    throw new Error('The archived company quote controller has changed. Review its quote display before importing.');
  }
  const controller = [marketEditionQuoteMeta, `const marketEditionLiveQuoteAge = 10_000;
const marketEditionRecentQuoteAge = 120_000;
const marketEditionQuoteDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/New_York', day: 'numeric', month: 'short', year: 'numeric',
});
const marketEditionQuoteClock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', second: '2-digit',
});
let marketEditionQuoteFeed;`, marketEditionQuoteTime, createMarketEditionQuoteFeed, He, Ce];
  return deferCompanyNews((source.slice(0, start).trimEnd() + '\n' + controller.join('\n') + '\n' + source.slice(end))
    .replace('var fe=u("pf-quote"),de;', 'var fe=u("pf-quote");')
    .replace('function Ve(){clearInterval(de),', 'function Ve(){marketEditionQuoteFeed?.pause(),')
    .replace(boot, 'if(He(),De(),Pe(),')
    .replace(currencyFormatter, 'function Je(e,t){return(t==="USD"?"$":F)+e.toLocaleString')
    .replace(attribution, '(B?"Quote: "+marketEditionQuoteMeta(B).source+". ":"")+"Figures: Financial Modeling Prep"'));
}
