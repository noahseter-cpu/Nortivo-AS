import { ApiError } from '../../services/market-data/core.mjs';

// The public US quote feed used by the supplied market handover server.
const origin = 'https://qt.gtimg.cn';
const maxQuoteBytes = 16 * 1024;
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
  for (const offset of [4, 5]) {
    const epoch = wallClock + offset * 3_600_000;
    if (epoch <= now + 60_000 && newYork.format(epoch) === field) return epoch / 1000;
  }
  return null;
}

export function normalizeTencentQuote(text, ticker, now) {
  const symbol = tencentUsSymbol(ticker);
  const record = text.split(';').map(part => part.trim())
    .find(part => part.slice(0, part.indexOf('=')).toUpperCase() === ('v_us' + symbol).toUpperCase());
  const fields = /^v_us[A-Z0-9.]+="([^"\r\n]*)"$/i.exec(record ?? '')?.[1].split('~');
  const price = number(fields?.[3]);
  if (!fields || fields.length < 35 || !price || price <= 0) {
    throw new ApiError('not_found', 'No Tencent quote was found for that US ticker.', 404);
  }
  const observedTicker = fields[2].toUpperCase();
  if (observedTicker !== symbol && !observedTicker.startsWith(symbol + '.')) {
    throw new ApiError('upstream', 'The quote source returned a different ticker.', 502);
  }
  const time = observationTime(fields[30], now);
  if (time === null) throw new ApiError('upstream', 'The quote source did not provide a valid observation time.', 502);
  return {
    t: ticker, price, change: number(fields[31]), changePct: number(fields[32]),
    prevClose: number(fields[4]), time, asOf: new Date(now).toISOString(),
    source: 'Tencent', currency: 'USD',
  };
}

async function readQuoteResponse(symbols, fetcher, clock) {
  let response;
  try {
    const query = symbols.map(symbol => 'us' + encodeURIComponent(symbol)).join(',');
    const maxBytes = maxQuoteBytes * symbols.length;
    response = await fetcher(new URL('/q=' + query, origin).href, {
      headers: { Accept: 'text/plain, */*', Referer: 'https://finance.qq.com/', 'User-Agent': 'Mozilla/5.0' },
      redirect: 'error',
      signal: AbortSignal.timeout(3500),
    });
    if (response.status === 429) {
      await response.body?.cancel();
      const retry = response.headers.get('retry-after') ?? '';
      const seconds = /^\d+$/.test(retry) ? Number(retry) : (Date.parse(retry) - clock()) / 1000;
      const retryAfterSeconds = Number.isFinite(seconds) ? Math.max(1, Math.ceil(seconds)) : 30;
      throw new ApiError('busy', 'The Tencent price feed is rate limited.', 429, { retryAfterSeconds });
    }
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxBytes) {
      await response.body?.cancel();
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

export async function readTencentQuote(ticker, { fetcher, clock }) {
  const text = await readQuoteResponse([tencentUsSymbol(ticker)], fetcher, clock);
  return normalizeTencentQuote(text, ticker, clock());
}

export async function readTencentQuoteBatch(tickers, { fetcher, clock }) {
  if (tickers.length < 1 || tickers.length > 50) throw new RangeError('Expected 1–50 US tickers');
  const symbols = [...new Set(tickers.map(tencentUsSymbol))];
  const text = await readQuoteResponse(symbols, fetcher, clock);
  const now = clock();
  const quotes = new Map();
  for (const ticker of tickers) {
    try {
      quotes.set(ticker, normalizeTencentQuote(text, ticker, now));
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      // One missing record should not interrupt subscriptions for other symbols.
    }
  }
  return quotes;
}
