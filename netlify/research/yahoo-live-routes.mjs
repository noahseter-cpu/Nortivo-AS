import { ApiError } from '../../services/market-data/core.mjs';

const HOSTS = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
export const YAHOO_SYMBOL = /^[A-Z0-9^][A-Z0-9.^=&-]{0,19}$/;
export const YAHOO_QUERY = /^[\p{L}\p{M}\p{N} .&'-]{1,40}$/u;
export const YAHOO_ROUTE_TTL = Object.freeze({
  spark: 60,
  candles: 60,
  find: 86_400,
  movers: 60,
  headlines: 300,
});
const MAX_SYMBOLS = 100;
const BATCH = 20;
const LINE = 26;
const FRAMES = {
  '5m': ['5m', '5d'],
  '1h': ['60m', '3mo'],
  '1d': ['1d', '5y'],
  '1wk': ['1wk', '10y'],
};
const SPAN = { '5m': 300, '1h': 3600, '1d': 86_400, '1wk': 604_800 };
const TOPICS = ['^GSPC', '^STOXX50E', 'CL=F', '^TNX'];
const KINDS = {
  EQUITY: 'Share',
  ETF: 'Fund',
  INDEX: 'Index',
  CURRENCY: 'Currency',
  CRYPTOCURRENCY: 'Crypto',
  FUTURE: 'Future',
  MUTUALFUND: 'Fund',
};

const fig = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const short = v => +v.toPrecision(6);
export const isCoinSymbol = s => /-USD$/.test(s);

export function parseYahooMarketArg(route, params) {
  if (route === 'movers') {
    if ([...params].length > 0) throw new ApiError('bad_request', 'Movers does not take query parameters.', 400);
    return '-';
  }
  const one = v => {
    const s = String(v || '').trim().toUpperCase();
    if (!YAHOO_SYMBOL.test(s)) throw new ApiError('bad_request', 'Give a symbol such as AAPL.', 400);
    return s;
  };
  if (route === 'find') {
    const q = String(params.get('q') || '').trim().replace(/\s+/g, ' ');
    if (!q || !YAHOO_QUERY.test(q)) throw new ApiError('bad_request', 'Search with a ticker or company name.', 400);
    return q.toLowerCase();
  }
  if (route === 'headlines') {
    const raw = params.get('s');
    return raw ? one(raw) : '-';
  }
  if (route === 'candles') {
    const tf = params.get('tf') || '1d';
    if (!Object.hasOwn(FRAMES, tf)) throw new ApiError('bad_request', 'Candles support 5m, 1h, 1d or 1wk.', 400);
    return `${one(params.get('s'))}|${tf}`;
  }
  if (route === 'spark') {
    const list = [...new Set(String(params.get('s') || '').split(',').filter(Boolean).map(one))].sort();
    if (!list.length || list.length > MAX_SYMBOLS) {
      throw new ApiError('bad_request', `Give 1 to ${MAX_SYMBOLS} symbols.`, 400);
    }
    return list.join(',');
  }
  throw new ApiError('not_found', 'No such market data route.', 404);
}

export function yahooQuoteOf(r, coin) {
  const m = r?.meta;
  const p = m && fig(m.regularMarketPrice);
  if (p == null) return null;
  const at = r.timestamp || [];
  const closes = r.indicators?.quote?.[0]?.close || [];
  let bars = at.map((t, i) => [t, fig(closes[i])]).filter(b => b[1] != null);
  let pv = fig(m.previousClose) ?? fig(m.chartPreviousClose);
  if (coin && bars.length) {
    const day = (m.regularMarketTime || bars[bars.length - 1][0]) - 86_400;
    const before = bars.filter(b => b[0] <= day);
    if (before.length) pv = before[before.length - 1][1];
    bars = bars.filter(b => b[0] >= day);
  }
  if (!pv) return null;
  const step = Math.max(1, Math.ceil(bars.length / LINE));
  const c = bars.filter((_, i) => i % step === 0).map(b => short(b[1]));
  if (c.length) c.push(short(p));
  return {
    p,
    pv,
    h: fig(m.regularMarketDayHigh),
    l: fig(m.regularMarketDayLow),
    t: m.regularMarketTime || null,
    v: fig(m.regularMarketVolume),
    c,
  };
}

export function yahooCandlesOf(r, span) {
  const q = r.indicators?.quote?.[0] || {};
  const out = (r.timestamp || [])
    .map((t, i) => [t, q.open?.[i], q.high?.[i], q.low?.[i], q.close?.[i]]
      .map((v, j) => (j ? (fig(v) == null ? null : short(v)) : v))
      .concat(q.volume?.[i] || 0))
    .filter(k => k.every(v => v != null));
  const z = out[out.length - 1];
  const y = out[out.length - 2];
  if (span && y && z[0] - y[0] < (span < 86_400 ? span : span * 0.95)) {
    out.pop();
    y[2] = Math.max(y[2], z[2]);
    y[3] = Math.min(y[3], z[3]);
    y[4] = z[4];
    if (span >= 86_400) y[5] = Math.max(y[5], z[5]);
  }
  return out;
}

export function createYahooLiveRoutes({ fetcher = fetch, clock = Date.now } = {}) {
  const timestamp = () => new Date(clock()).toISOString();

  async function yahoo(path) {
    let last = null;
    for (const host of HOSTS) {
      let res;
      try {
        res = await fetcher(host + path, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; nortivo-engine; +https://nortivo.no)',
            Accept: 'application/json',
          },
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
        });
      } catch {
        last = new ApiError('upstream', 'The price source did not answer.', 502);
        continue;
      }
      if (res.status === 404) throw new ApiError('not_found', 'No such symbol.', 404);
      if (res.status === 429) {
        last = new ApiError('busy', 'The price source is busy. Try again in a minute.', 503, { retryAfterSeconds: 60 });
        continue;
      }
      if (!res.ok) {
        last = new ApiError('upstream', 'The price source did not answer.', 502);
        continue;
      }
      try {
        return await res.json();
      } catch {
        last = new ApiError('upstream', 'The price source sent an unreadable answer.', 502);
      }
    }
    throw last || new ApiError('upstream', 'The price source did not answer.', 502);
  }

  async function sparkBatch(symbols, coins) {
    const span = coins ? 'range=2d&interval=15m' : 'range=1d&interval=15m';
    const d = await yahoo(`/v7/finance/spark?symbols=${encodeURIComponent(symbols.join(','))}&${span}`);
    const out = {};
    for (const row of d?.spark?.result || []) {
      const q = yahooQuoteOf(row.response?.[0], coins);
      if (q) out[row.symbol] = q;
    }
    return out;
  }

  return {
    async spark(list) {
      const all = list.split(',');
      const jobs = [];
      for (const coins of [false, true]) {
        const part = all.filter(s => isCoinSymbol(s) === coins);
        for (let i = 0; i < part.length; i += BATCH) jobs.push(sparkBatch(part.slice(i, i + BATCH), coins));
      }
      const done = await Promise.allSettled(jobs);
      const ok = done.filter(r => r.status === 'fulfilled');
      if (!ok.length) throw done[0].reason;
      return { q: Object.assign({}, ...ok.map(r => r.value)), asOf: timestamp() };
    },

    async candles(arg) {
      const [s, tf] = arg.split('|');
      const [interval, range] = FRAMES[tf];
      const d = await yahoo(`/v8/finance/chart/${encodeURIComponent(s)}?range=${range}&interval=${interval}`);
      const r = d?.chart?.result?.[0];
      if (!r || !r.timestamp) throw new ApiError('not_found', 'No prices for that symbol.', 404);
      const c = yahooCandlesOf(r, SPAN[tf]);
      if (tf === '1d' && c.length && !/(=X|=F|-USD)$/.test(s)) {
        const day = t => Math.floor(t / 86_400);
        const had = new Set(c.map(k => day(k[0])));
        const from = day(r.timestamp[r.timestamp.length - 1]) - 6;
        const live = r.meta?.regularMarketTime || 0;
        if ([...r.timestamp, live].some(t => day(t) >= from && !had.has(day(t)))) {
          const five = await yahoo(`/v8/finance/chart/${encodeURIComponent(s)}?range=5d&interval=5m`).catch(() => null);
          const x = five?.chart?.result?.[0];
          const made = new Map();
          for (const k of x?.timestamp ? yahooCandlesOf(x, SPAN['5m']) : []) {
            const dy = day(k[0]);
            if (had.has(dy) || dy < from) continue;
            const m = made.get(dy);
            if (!m) made.set(dy, k.slice());
            else {
              m[2] = Math.max(m[2], k[2]);
              m[3] = Math.min(m[3], k[3]);
              m[4] = k[4];
              m[5] += k[5];
            }
          }
          if (made.has(day(live)) && r.meta?.regularMarketVolume) {
            made.get(day(live))[5] = r.meta.regularMarketVolume;
          }
          c.push(...made.values());
          c.sort((a, b) => a[0] - b[0]);
        }
      }
      return {
        s,
        tf,
        name: r.meta?.shortName || r.meta?.longName || s,
        cur: r.meta?.currency || '',
        c,
        asOf: timestamp(),
      };
    },

    async find(q) {
      const d = await yahoo(`/v1/finance/search?quotesCount=10&newsCount=0&q=${encodeURIComponent(q)}`);
      const results = (d?.quotes || [])
        .filter(r => YAHOO_SYMBOL.test(r.symbol || '') && KINDS[r.quoteType])
        .slice(0, 8)
        .map(r => ({ s: r.symbol, n: r.shortname || r.longname || r.symbol, k: KINDS[r.quoteType], x: r.exchDisp || '' }));
      return { q, results, asOf: timestamp() };
    },

    async movers() {
      const ids = { active: 'most_actives', gain: 'day_gainers', lose: 'day_losers' };
      const lists = await Promise.all(Object.entries(ids).map(async ([k, id]) => {
        const d = await yahoo(`/v1/finance/screener/predefined/saved?count=12&scrIds=${id}`);
        const rows = d?.finance?.result?.[0]?.quotes || [];
        return [
          k,
          rows
            .filter(r => YAHOO_SYMBOL.test(r.symbol || ''))
            .map(r => ({ s: r.symbol, n: r.shortName || r.longName || r.symbol })),
        ];
      }));
      return { ...Object.fromEntries(lists), asOf: timestamp() };
    },

    async headlines(s) {
      const asks = s === '-' ? TOPICS : [s];
      const got = await Promise.allSettled(
        asks.map(q => yahoo(`/v1/finance/search?quotesCount=0&newsCount=10&q=${encodeURIComponent(q)}`)),
      );
      if (got.every(r => r.status === 'rejected')) throw got[0].reason;
      const seen = new Set();
      const items = [];
      for (const r of got) {
        if (r.status !== 'fulfilled') continue;
        for (const n of r.value?.news || []) {
          if (!n.title || !/^https:\/\//.test(n.link || '') || seen.has(n.title)) continue;
          seen.add(n.title);
          items.push({
            t: n.title,
            p: n.publisher || '',
            u: n.link,
            a: n.providerPublishTime,
            r: (n.relatedTickers || []).filter(x => YAHOO_SYMBOL.test(x)).slice(0, 3),
          });
        }
      }
      return { s: s === '-' ? '' : s, items: items.sort((a, b) => b.a - a.a).slice(0, 14), asOf: timestamp() };
    },
  };
}
