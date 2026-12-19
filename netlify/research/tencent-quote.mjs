import { ApiError } from '../../services/market-data/core.mjs';

// The public US quote feed used by the supplied market handover server.
const origin = 'https://qt.gtimg.cn';
const maxQuoteBytes = 16 * 1024;
// US listing identifiers seen in the feed. Treat a share class as part of
// the symbol (BRK.B.N), never as a wildcard exchange suffix for the root.
const venueBySuffix = new Map([['OQ', 'XNAS'], ['N', 'XNYS'], ['AM', 'ARCX']]);
const gbk = new TextDecoder('gbk');
const newYork = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

function number(field) {
  const value = field?.trim();
  if (!value || !/^-?\d+(?:\.\d+)?$/.test(value)) return null;
  const result = Number(value);
  return Number.isFinite(result) ? result : null;
}

export function tencentUsSymbol(ticker) {
  return ticker.toUpperCase().replace(/\.US$/, '').replace(/-([A-Z])$/, '.$1');
}

function observationTime(field, now) {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(field || '')) return null;
  const wallClock = Date.parse(field.replace(' ', 'T') + 'Z');
  if (!Number.isFinite(wallClock)) return null;
  let observation = null;
  for (const offset of [4, 5]) {
    const epoch = wallClock + offset * 3_600_000;
    if (newYork.format(epoch) !== field) continue;
    if (observation !== null) return null; // The autumn overlap has no unambiguous instant.
    observation = epoch;
  }
  return observation !== null && observation <= now + 5000 ? observation / 1000 : null;
}

// Parse once per response. A damaged row or two conflicting observations
// for one symbol cannot invalidate or masquerade as a different listing.
function records(text) {
  const result = new Map();
  for (const part of text.split(';')) {
    const row = part.trim();
    const key = /^v_us([A-Z0-9.]+)=/i.exec(row)?.[1]?.toUpperCase();
    if (!key) continue;
    if (row.length > maxQuoteBytes || row.includes('\uFFFD') ||
        (result.has(key) && result.get(key) !== row)) {
      result.set(key, null);
    } else result.set(key, row);
  }
  return result;
}

function observation(rows, ticker, now, metadata) {
  const symbol = tencentUsSymbol(ticker);
  const fields = /^v_us[A-Z0-9.]+="([^"\r\n]*)"$/i.exec(rows.get(symbol) ?? '')?.[1].split('~');
  const price = number(fields?.[3]);
  if (!fields || fields.length < 35 || !price || price <= 0) {
    throw new ApiError('not_found', 'No Tencent quote was found for that US ticker.', 404);
  }
  const observedTicker = fields[2].toUpperCase();
  const suffix = observedTicker.startsWith(symbol + '.') ? observedTicker.slice(symbol.length + 1) : '';
  const venue = venueBySuffix.get(suffix);
  if (observedTicker !== symbol && !venue) {
    throw new ApiError('upstream', 'The quote source returned a different ticker.', 502);
  }
  const time = observationTime(fields[30], now);
  if (time === null) throw new ApiError('upstream', 'The quote source did not provide a valid observation time.', 502);
  const micro = metadata ? extractMicrostructureFields(fields, price) : null;
  const microExtras = {};
  if (micro) {
    for (const [k, v] of Object.entries(micro)) {
      if (v !== null) microExtras[k] = v;
    }
  }
  return {
    t: ticker, price, change: number(fields[31]), changePct: number(fields[32]),
    prevClose: number(fields[4]), time, asOf: new Date(now).toISOString(),
    // Legacy public responses use epoch seconds in time and receipt in asOf.
    // Relay callers opt in to unambiguous timestamps, venue validation, and L1 fields.
    ...(metadata ? {venue: venue ?? null, observedAt: new Date(time * 1000).toISOString(),
      receivedAt: new Date(now).toISOString(), ...microExtras} : {}),
    source: 'Tencent', currency: 'USD',
  };
}

export function normalizeTencentQuote(text, ticker, now) {
  return observation(records(text), ticker, now, false);
}

async function readQuoteResponse(symbols, fetcher, clock, signal) {
  let response;
  try {
    const query = symbols.map(symbol => 'us' + encodeURIComponent(symbol)).join(',');
    const maxBytes = maxQuoteBytes * symbols.length;
    response = await fetcher(new URL('/q=' + query, origin).href, {
      headers: { Accept: 'text/plain, */*', Referer: 'https://finance.qq.com/', 'User-Agent': 'Mozilla/5.0' },
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(3500)]) : AbortSignal.timeout(3500),
    });
    if (response.status === 429) {
      try { await response.body?.cancel(); } catch { /* Ignore discard errors. */ }
      const retry = response.headers.get('retry-after')?.trim() ?? '';
      const seconds = /^\d+$/.test(retry) ? Number(retry) : (Date.parse(retry) - clock()) / 1000;
      const retryAfterSeconds = Number.isFinite(seconds) ? Math.max(1, Math.ceil(seconds)) : 30;
      throw new ApiError('busy', 'The Tencent price feed is rate limited.', 429, { retryAfterSeconds });
    }
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxBytes) {
      try { await response.body?.cancel(); } catch { /* Ignore discard errors. */ }
      throw new Error('Quote request failed');
    }
    const parts = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.byteLength;
      if (length > maxBytes) throw new Error('Quote response is too large');
      parts.push(chunk);
    }
    return gbk.decode(Buffer.concat(parts));
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('upstream', 'The Tencent price feed is temporarily unavailable.', 502);
  }
}

const exchangeNameBySuffix = new Map([['OQ', 'NASDAQ'], ['N', 'NYSE'], ['AM', 'NYSE Arca']]);

export function extractMicrostructureFields(fields, price) {
  const rawOpen = number(fields?.[5]);
  const open = rawOpen !== null && rawOpen > 0 ? rawOpen : null;
  const rawVolume = number(fields?.[6]);
  const volume = rawVolume !== null && rawVolume >= 0 ? rawVolume : null;

  const rawBid = number(fields?.[9]);
  const rawBidSize = number(fields?.[10]);
  const rawAsk = number(fields?.[19]);
  const rawAskSize = number(fields?.[20]);

  let bid = null, bidSize = null, ask = null, askSize = null, spreadBps = null;
  if (rawBid !== null && rawAsk !== null && rawBid > 0 && rawAsk > 0 && rawBid <= rawAsk) {
    const mid = (rawBid + rawAsk) / 2;
    const bps = mid > 0 ? Number((((rawAsk - rawBid) / mid) * 10_000).toFixed(2)) : null;
    if (bps !== null && Number.isFinite(bps) && bps <= 2000) {
      bid = rawBid;
      ask = rawAsk;
      bidSize = rawBidSize !== null && rawBidSize >= 0 ? rawBidSize : null;
      askSize = rawAskSize !== null && rawAskSize >= 0 ? rawAskSize : null;
      spreadBps = bps;
    }
  }

  const rawDayHigh = number(fields?.[33]);
  const rawDayLow = number(fields?.[34]);
  let dayHigh = null, dayLow = null;
  if (rawDayHigh !== null && rawDayHigh > 0 && rawDayLow !== null && rawDayLow > 0) {
    if (rawDayLow <= rawDayHigh) {
      dayHigh = rawDayHigh;
      dayLow = rawDayLow;
    }
  } else {
    dayHigh = rawDayHigh !== null && rawDayHigh > 0 ? rawDayHigh : null;
    dayLow = rawDayLow !== null && rawDayLow > 0 ? rawDayLow : null;
  }

  const rawTurnover = number(fields?.[37]);
  const turnover = rawTurnover !== null && rawTurnover >= 0 ? rawTurnover : null;
  const rawTurnoverRate = number(fields?.[38]);
  const turnoverRate = rawTurnoverRate !== null && rawTurnoverRate >= 0 ? rawTurnoverRate : null;
  const rawAmplitude = number(fields?.[43]);
  const amplitudePct = rawAmplitude !== null && rawAmplitude >= 0 ? rawAmplitude : null;
  const rawVwap = number(fields?.[67]);
  const vwap = rawVwap !== null && rawVwap > 0 ? rawVwap : null;

  return {
    open, dayHigh, dayLow, volume, turnover, turnoverRate, amplitudePct, vwap,
    bid, bidSize, ask, askSize, spreadBps,
  };
}

export function extractExtendedFields(fields, price) {
  const rawName = fields?.[46]?.trim();
  const name = rawName && rawName.length <= 160 ? rawName : null;
  const rawTicker = fields?.[2]?.toUpperCase() || '';
  const suffix = rawTicker.includes('.') ? rawTicker.split('.').at(-1) : '';
  const exchange = exchangeNameBySuffix.get(suffix) ?? null;
  const micro = extractMicrostructureFields(fields, price);
  const rawPe = number(fields?.[39]);
  const pe = rawPe !== null && rawPe > 0 ? rawPe : null;
  const rawShares = number(fields?.[62]);
  const sharesOutstanding = rawShares !== null && rawShares > 0 ? rawShares : null;
  const rawMcap100m = number(fields?.[45]);
  let marketCap = rawMcap100m !== null && rawMcap100m > 0 ? rawMcap100m * 1e8 : null;
  if (sharesOutstanding !== null && Number.isFinite(price) && price > 0) {
    const implied = sharesOutstanding * price;
    if (marketCap === null || marketCap / implied < 0.5 || marketCap / implied > 2.0) {
      marketCap = implied;
    }
  }
  const eps = number(fields?.[47]);
  const rawHigh52 = number(fields?.[48]);
  const high52 = rawHigh52 !== null && rawHigh52 > 0 ? rawHigh52 : null;
  const rawLow52 = number(fields?.[49]);
  const low52 = rawLow52 !== null && rawLow52 > 0 ? rawLow52 : null;
  const rawPb = number(fields?.[51]);
  const pb = rawPb !== null && rawPb > 0 ? rawPb : null;
  const rawDivYield = number(fields?.[52]);
  const dividendYield = rawDivYield !== null && rawDivYield >= 0 ? rawDivYield : null;
  const rawDps = number(fields?.[66]);
  const dividendPerShare = rawDps !== null && rawDps >= 0 ? rawDps : null;
  return {
    name, exchange,
    ...micro,
    pe, marketCap, eps, high52, low52, pb, dividendYield, sharesOutstanding, dividendPerShare,
  };
}

function extendedObservation(rows, ticker, now) {
  const base = observation(rows, ticker, now, false);
  const symbol = tencentUsSymbol(ticker);
  const fields = /^v_us[A-Z0-9.]+="([^"\r\n]*)"$/i.exec(rows.get(symbol) ?? '')?.[1].split('~');
  return { ...base, ...extractExtendedFields(fields, base.price) };
}

export function normalizeTencentExtendedQuote(text, ticker, now) {
  return extendedObservation(records(text), ticker, now);
}

export async function readTencentExtendedBatch(tickers, { fetcher = fetch, clock = Date.now, signal } = {}) {
  const unique = [...new Set(tickers.filter(t => typeof t === 'string' && t.trim()).map(t => t.trim().toUpperCase()))];
  if (!unique.length) return new Map();
  const quotes = new Map();
  for (let i = 0; i < unique.length; i += 10) {
    const chunk = unique.slice(i, i + 10);
    const symbols = [...new Set(chunk.map(tencentUsSymbol))];
    let text;
    try {
      text = await readQuoteResponse(symbols, fetcher, clock, signal);
    } catch {
      continue;
    }
    const rows = records(text);
    const now = clock();
    for (const ticker of chunk) {
      try {
        quotes.set(ticker, extendedObservation(rows, ticker, now));
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
      }
    }
  }
  return quotes;
}

export async function readTencentQuote(ticker, { fetcher, clock }) {
  const text = await readQuoteResponse([tencentUsSymbol(ticker)], fetcher, clock);
  return normalizeTencentQuote(text, ticker, clock());
}

export async function readTencentQuoteBatch(tickers, { fetcher, clock, signal, metadata = false }) {
  if (tickers.length < 1 || tickers.length > 50) throw new RangeError('Expected 1–50 US tickers');
  const symbols = [...new Set(tickers.map(tencentUsSymbol))];
  const rows = records(await readQuoteResponse(symbols, fetcher, clock, signal));
  const now = clock();
  const quotes = new Map();
  for (const ticker of new Set(tickers)) {
    try {
      quotes.set(ticker, observation(rows, ticker, now, metadata));
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      // One missing record should not interrupt subscriptions for other symbols.
    }
  }
  return quotes;
}
