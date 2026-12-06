function marketEditionQuoteMeta(quote, now = Date.now()) {
  const source = quote.source === 'Tencent' ? 'Tencent'
    : quote.source == null || quote.source === 'Finnhub' ? 'Finnhub' : 'Market data';
  const timestamp = typeof quote.time === 'number' && quote.time > 0 ? quote.time * 1000 : NaN;
  const observed = new Date(timestamp);
  const recent = quote.stale !== true && now >= timestamp && now - timestamp <= 120_000;
  const freshness = quote.stale === true ? 'Cached quote' : recent ? 'Recent quote' : 'Last available quote';
  if (!Number.isFinite(observed.getTime())) return { source, freshness, recent: false };

  const timeZone = 'America/New_York';
  const date = observed.toLocaleDateString('en-GB', { timeZone, day: 'numeric', month: 'short', year: 'numeric' });
  const time = observed.toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
  return { source, freshness: freshness + ', ' + date + ' at ' + time + ' ET', recent };
}

// Injected into the archived profile controller, whose existing quote and view
// references are retained to keep the profile, peer table and metrics in sync.
function K(initial) {
  function failed(error) {
    if (B) {
      B = { ...B, stale: true };
      Ce();
      return;
    }
    if (error.code === 'not_found' && initial && _ === 'live') return Ve();
    if (_ !== 'company') Q(fe, 'The price', error, function () {
      E(fe, 'loading');
      K();
    });
  }
  return N('/quote?t=' + b).then(function (quote) {
    if (!Number.isFinite(quote?.price) || quote.price <= 0) {
      return failed({ code: 'upstream', message: 'No price came back for this symbol.' });
    }
    B = quote;
    Ce();
  }, failed);
}

function Ce() {
  const quote = B;
  if (!quote) return;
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
  const metadata = u('pf-qmeta');
  const exchange = g?.profile?.exchange || D.getAttribute('data-exchange');
  const { source, freshness, recent } = marketEditionQuoteMeta(quote);
  const description = freshness + '. ' + b + (exchange ? ', ' + exchange : '') + '. ' + source + '.';
  metadata.textContent = '';
  metadata.appendChild(recent ? c('span', { class: 'pf-live' }, description) : document.createTextNode(description));
  E(fe, 'ok');
  he();
  Se();
}

export function adaptMarketEditionCompanyQuote(source) {
  if (source.includes('function marketEditionQuoteMeta(')) return source;
  const start = source.indexOf('function K(e){return N("/quote?t="+b)');
  const end = source.indexOf('function He(){', start);
  const currencyFormatter = 'function Je(e){return F+e.toLocaleString';
  const attribution = '"Price: Finnhub, live. Figures: Financial Modeling Prep"';
  if (start < 0 || end < start || !source.slice(start, end).includes('function Ce(){')
    || !source.includes(currencyFormatter) || !source.includes(attribution)) {
    throw new Error('The archived company quote controller has changed. Review its quote display before importing.');
  }
  return (source.slice(0, start) + '\n' + [marketEditionQuoteMeta, K, Ce].map(fn => fn.toString()).join('\n') + '\n' + source.slice(end))
    .replace(currencyFormatter, 'function Je(e,t){return(t==="USD"?"$":F)+e.toLocaleString')
    .replace(attribution, '(B?"Quote: "+marketEditionQuoteMeta(B).source+". ":"")+"Figures: Financial Modeling Prep"');
}
