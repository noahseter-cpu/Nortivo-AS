import {opinionProviders} from './stock-opinion.mjs';
import { fail, TerminalError } from '../terminal/security.mjs';
import { clean, decimal, safeLink, rightsFor, createProviderTransport, providerEvidenceScope, publishedSession, isNortivoEngineCapability } from './providers-core.mjs';
import { createNortivoEngineProviders } from './nortivo-engine.mjs';
import { usMarketSession } from '../research/us-market-session.mjs';
import { normalizeNews } from '../terminal/providers.mjs';

export const VENUES = Object.freeze({ XNAS: 'NASDAQ', XNYS: 'NYSE', ARCX: 'NYSE ARCA', BATS: 'CBOE BZX' });
export const CURRENT_QUOTE_MAX_AGE_MS = 15000;
export const FX_MAX_AGE_MS = 300000;
// Old cache entries and readiness observations were generated without these
// validations. They cannot establish eligibility for the updated contracts.
export const QUOTE_CONTRACT = 'market-session-v4';
export const HISTORY_CONTRACT = 'daily-sessions-v4';
const CHART_CONTRACT = 'chart-candles-v2';
export const brokerVenue = exchange => ({ NASDAQ: 'XNAS', NYSE: 'XNYS', ARCA: 'ARCX', NYSEARCA: 'ARCX', 'NYSE ARCA': 'ARCX', BATS: 'BATS', 'CBOE BZX': 'BATS' })[exchange] || null;
export function exchangeDatetime(value, timezone) {
  // Validate the civil date before converting from exchange time. Date.UTC
  // alone would silently roll April 31 forward into the next session.
  const target = calendarTimestamp(value, true);
  if (target === null || !/^\d{4}-\d\d-\d\d(?:[ T]\d\d:\d\d:\d\d)?$/.test(value) || timezone !== 'America/New_York')
    fail('PROVIDER_INVALID_DATA', 'The daily candle exchange timestamp is unsupported.', 502);
  let guess = target;
  const format = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(format.formatToParts(guess).map(x => [x.type, x.value]));
    const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
    if (represented === target) return new Date(guess).toISOString();
    guess += target - represented;
  }
  fail('PROVIDER_INVALID_DATA', 'The candle time does not exist in the exchange time zone.', 502);
}
function intradayDatetime(value) {
  const stamp = calendarTimestamp(value);
  if (stamp === null || value.trim() !== value) fail('PROVIDER_INVALID_DATA', 'The intraday candle timestamp is invalid.', 502);
  return new Date(stamp).toISOString();
}
export function instrument(value) {
  const match = typeof value === 'string' && /^(XNAS|XNYS|ARCX|BATS):([A-Z][A-Z0-9.-]{0,14}):USD$/.exec(value || '');
  if (!match) fail('UNSUPPORTED_INSTRUMENT', 'Choose an explicitly identified US stock or ETF and its venue.', 400);
  return { id: value, venue: match[1], symbol: match[2], currency: 'USD' };
}
const scalar = value => typeof value === 'string' || Number.isFinite(value);
const epoch = n => Number.isSafeInteger(Number(n)) && Number(n) > 946684800 && Number(n) < 4102444800 ? new Date(Number(n) * 1000).toISOString() : null;
function providerVenue(row) {
  if (row?.mic_code) return typeof row.mic_code === 'string' ? row.mic_code : null;
  if (typeof row?.exchange !== 'string') return null;
  return ({ NASDAQ: 'XNAS', NYSE: 'XNYS', 'NYSE ARCA': 'ARCX', CBOE: 'BATS' })[row.exchange.toUpperCase()];
}
export function normalizeCatalog(payload) {
  const items = Array.isArray(payload?.data) ? payload.data : [];
  const map = new Map();
  for (const row of items.slice(0, 200)) {
    if (typeof row?.symbol !== 'string' || typeof row.instrument_type !== 'string') continue;
    const venue = providerVenue(row), assetType = /ETF|Exchange Traded Fund/i.test(row.instrument_type) ? 'etf' : /Common Stock/i.test(row.instrument_type) ? 'stock' : null;
    if (!Object.hasOwn(VENUES, venue) || row.currency !== 'USD' || row.country !== 'United States' || !assetType || !/^[A-Z][A-Z0-9.-]{0,14}$/.test(row.symbol)) continue;
    const id = `${venue}:${row.symbol}:USD`;
    map.set(id, { id, symbol: row.symbol, name: clean(row.instrument_name, 180), venue, currency: 'USD', assetType });
  }
  return [...map.values()].slice(0, 30);
}
export function normalizeQuote(row, selected, { now, rights }) {
  if (!row || typeof row !== 'object' || Array.isArray(row))
    fail('PROVIDER_INVALID_DATA', 'The provider returned an invalid quote.', 502);
  const price = decimal(row.close), venue = providerVenue(row);
  const asOf = scalar(row.timestamp) && /^\d{9,10}$/.test(row.timestamp) ? epoch(row.timestamp) : null;
  if (!price || !asOf || Date.parse(asOf) > now + 60000 || row.symbol !== selected.symbol || row.currency !== 'USD' || venue !== selected.venue) fail('PROVIDER_INVALID_DATA', 'The provider did not confirm this instrument, currency and dated quote.', 502);
  return assessQuote({ instrumentId: selected.id, symbol: selected.symbol, venue, currency: 'USD', price, previousClose: decimal(row.previous_close), asOf, receivedAt: new Date(now).toISOString(), source: 'Twelve Data', sourceUrl: 'https://twelvedata.com', coverage: rights.coverage || 'US subset feed; consolidated coverage unverified', marketOpen: typeof row.is_market_open === 'boolean' ? row.is_market_open : null }, now, rights);
}
// Both HTTP and streaming use exchange time, including on a cache hit or
// heartbeat. The closing auction can be stamped exactly at the closing bell.
export function quoteSessionFreshness(at, now, current = usMarketSession(now), session = usMarketSession) {
  if (!Number.isSafeInteger(at) || at > now) return 'unverified';
  if (current.open) {
    if (now - at > CURRENT_QUOTE_MAX_AGE_MS) return 'stale';
    const observed = session(at);
    return observed.open && observed.closesAt === current.closesAt ? 'current' : 'unverified';
  }
  if (!current.nextOpen) return 'unverified';
  const observed = session(at);
  const prior = observed.open ? observed : session(at - 1);
  return prior.open && prior.nextOpen === current.nextOpen ? 'market_closed' : 'stale';
}
// A delayed observation must still originate in today's regular session.
// Recheck this same window at cache delivery, in readiness and on AI replay.
export function delayedQuoteFreshness(at, now, delay, current = usMarketSession(now)) {
  if (!Number.isSafeInteger(at) || at > now || !(delay > 0)) return 'unverified';
  if (!current.open || now - at > delay * 60000 + 120000) return 'stale';
  const observed = usMarketSession(at);
  return observed.open && observed.closesAt === current.closesAt ? 'delayed' : 'unverified';
}
export function assessQuote(quote, now, rights) {
  const at = Date.parse(quote.asOf), age = now - at, delay = rights.delayMinutes;
  const session = usMarketSession(now);
  const marketOpen = quote.marketOpen === true && !session.open && session.nextOpen ? false : quote.marketOpen;
  let freshness;
  if (delay === null || typeof marketOpen !== 'boolean' || age < 0 ||
      at > Date.parse(quote.receivedAt)) freshness = 'unverified';
  else if (session.open && marketOpen && delay > 0) freshness = delayedQuoteFreshness(at, now, delay, session);
  else {
    freshness = quoteSessionFreshness(at, now, session);
    if (!marketOpen && freshness === 'current') freshness = 'market_closed';
  }
  return { ...quote, marketOpen, freshness, delayMinutes: delay,
    executionEligible: freshness === 'current' && rights.nonDisplay === true };
}
function quoteCacheDeadline({quote}, now) {
  if (quote.marketOpen !== true || quote.delayMinutes !== 0) return Infinity;
  // Never extend a current observation's useful life by starting the full
  // 15 seconds again on receipt. Briefly coalesce already-stale responses.
  return quote.freshness === 'current' ? Date.parse(quote.asOf) + CURRENT_QUOTE_MAX_AGE_MS + 1 : now + 1000;
}

export function normalizeCandles(payload, selected, now) {
  if (!Array.isArray(payload?.values) || payload.values.length > 5000 || payload.meta?.symbol !== selected.symbol || providerVenue(payload.meta) !== selected.venue || payload.meta?.currency !== 'USD') fail('PROVIDER_INVALID_DATA', 'The provider returned unsupported candle metadata.', 502);
  const seen = new Map();
  for (const row of payload.values) {
    // Twelve ignores timezone=UTC for daily bars. Preserve their local session date and convert
    // exchange-local midnight using IANA rules, rather than mislabeling it as UTC or a trade timestamp.
    const daily = ['1day', '1week', '1month'].includes(payload.meta.interval);
    if (!row || (row.complete !== undefined && typeof row.complete !== 'boolean') || !scalar(row.volume ?? '0'))
      fail('PROVIDER_INVALID_DATA', 'The provider returned invalid candle fields.', 502);
    const time = daily ? exchangeDatetime(row.datetime, payload.meta.exchange_timezone) : intradayDatetime(row.datetime);
    const values = ['open', 'high', 'low', 'close'].map(key => decimal(row[key])), volume = String(row.volume ?? '0');
    if (values.some(x => !x) || Date.parse(time) > now || !/^\d+(?:\.\d+)?$/.test(volume) || Number(volume) > Number.MAX_SAFE_INTEGER || Number(values[1]) < Math.max(Number(values[0]), Number(values[3])) || Number(values[2]) > Math.min(Number(values[0]), Number(values[3])) || Number(values[2]) > Number(values[1])) fail('PROVIDER_INVALID_DATA', 'The provider returned invalid candles.', 502);
    const bar = { time, open: values[0], high: values[1], low: values[2], close: values[3], volume, ...(daily ? { sessionDate: row.datetime.slice(0, 10), timeKind: 'exchange_session_date', timeZone: payload.meta.exchange_timezone } : { timeKind: 'bar_open', timeZone: 'UTC' }) };
    if (row.complete !== undefined) bar.complete = row.complete;
    if (seen.has(time) && JSON.stringify(seen.get(time)) !== JSON.stringify(bar)) fail('PROVIDER_INVALID_DATA', 'The provider returned conflicting candles.', 502);
    seen.set(time, bar);
  }

  const bars = [...seen.values()].sort((a, b) => a.time.localeCompare(b.time));
  // The interval label alone cannot attest to the source cadence. Reject
  // overlapping candles while preserving ordinary gaps and half-hour opens.
  const minutes = { '1min':1, '5min':5, '15min':15, '30min':30, '1h':60 }[payload.meta.interval];
  for (let i = 1; i < bars.length; i++) {
    const bar = bars[i], prior = bars[i-1];
    const at = Date.parse(prior.time), gap = Date.parse(bar.time) - at;
    // An hourly candle can be split at the regular opening or closing
    // boundary. A train of half-hour bars inside the session is invalid.
    const split = minutes === 60 && gap === 1800000 &&
      (usMarketSession(at-1).nextOpen === prior.time || usMarketSession(at).nextOpen === bar.time ||
       usMarketSession(at).closesAt === bar.time);
    if ((minutes && gap < minutes*60000 && !split) || (bar.sessionDate && bar.sessionDate === prior.sessionDate))
      fail('PROVIDER_INVALID_DATA', 'The dated candles overlap for this chart interval.', 502);
  }
  return bars;
}
export function dailyHistory(payload, selected, now) {
  if (payload?.meta?.interval !== '1day' || !Array.isArray(payload.values) || !payload.values.length || payload.values.length > 1000 ||
      payload.values.some(row => typeof row?.datetime !== 'string' || !/^\d{4}-\d\d-\d\d(?:[ T]00:00:00)?$/.test(row.datetime)))
    fail('PROVIDER_INVALID_DATA', 'Daily history requires exchange session dates and confirmed one-day bars.', 502);
  const bars = normalizeCandles(payload, selected, now);
  // Charts may display the forming candle. History also supplies readiness
  // evidence, so remove provisional trailing bars and reject interior holes.
  while (bars.at(-1)?.complete === false) bars.pop();
  if (!bars.length || bars.some(bar => bar.complete === false))
    fail('PROVIDER_INVALID_DATA', 'Daily history requires consecutive completed bars.', 502);
  let expected, prior;
  for (const bar of bars) {
    // 17:00 UTC falls inside even a scheduled early close. When the local
    // calendar has no coverage, still reject weekends and week-sized gaps.
    const midday = Date.parse(bar.sessionDate + 'T17:00:00Z');
    const session = usMarketSession(midday);
    if (bar.time.slice(0, 10) !== bar.sessionDate || [0, 6].includes(new Date(midday).getUTCDay()) ||
        (!session.open && session.nextOpen) || (expected && expected !== bar.sessionDate) ||
        (!expected && prior && midday - prior >= 7 * 86400000))
      fail('PROVIDER_INVALID_DATA', 'Daily history has an invalid or missing trading session.', 502);
    expected = session.nextOpen?.slice(0, 10);
    prior = midday;
  }
  return bars;
}

// Discard pre-validation cache and readiness evidence for these feeds.
export const NEWS_CONTRACT = 'news-editions-v2';
export const CALENDAR_CONTRACT = 'calendar-publication-v4';

// This feed's unzoned timestamps are UTC. A schedule can be date-only, but
// evidence of publication needs an explicit, valid time of day.
function calendarTimestamp(raw, allowDateOnly = false) {
  if (typeof raw !== 'string') return null;
  const stamp = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}(?:[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(stamp)) return null;
  const day = Date.parse(stamp.slice(0,10) + 'T00:00:00Z');
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0,10) !== stamp.slice(0,10)) return null;
  if (stamp.length === 10) return allowDateOnly ? day : null;
  const ms = Date.parse(stamp.replace(' ', 'T') + (/Z$|[+-]\d\d:\d\d$/.test(stamp) ? '' : 'Z'));
  return Number.isFinite(ms) ? ms : null;
}
export function normalizeEconomicCalendar(payload, received = Date.now()) {
  if (!Array.isArray(payload)) fail('PROVIDER_INVALID_DATA', 'The calendar provider returned invalid events.', 502);
  const seen = new Map(), value = x => typeof x === 'string' || Number.isFinite(x) ? clean(String(x), 60) || null : null;
  for (const row of payload.slice(0, 1000)) {
    const calendarId = row?.CalendarId ?? row?.CalendarID;
    if (!scalar(calendarId) || !/^\d{1,24}$/.test(calendarId) || !clean(row.Event)) continue;
    const date = calendarTimestamp(row.Date, true);
    if (date === null) continue;
    const id = `te:${calendarId}`;
    const stamp = calendarTimestamp(row.LastUpdate);
    const updated = stamp !== null && stamp <= received ? stamp : null;
    const previous = seen.get(id);
    if ((previous?.updated ?? -Infinity) > (updated ?? -Infinity)) continue;
    const estimatedTime = String(row.DateSpan) === '1' || row.Date.trim().length === 10;
    const actual = !estimatedTime && updated !== null && updated >= date ? value(row.Actual) : null;
    const event = {
      id, title: clean(row.Event, 240), time: new Date(date).toISOString(), estimatedTime,
      country: clean(row.Country, 80), currency: clean(row.Currency, 8) || (row.Country === 'United States' ? 'USD' : null),
      importance: scalar(row.Importance) && [1, 2, 3].includes(Number(row.Importance)) ? Number(row.Importance) : null,
      unit: clean(row.Unit, 40) || null, actual, consensus: value(row.Forecast), previous: value(row.Previous), revised: value(row.Revised),
      reference: clean(row.Reference, 60) || null, updatedAt: updated === null ? null : new Date(updated).toISOString(),
      source: clean(row.Source, 100) || 'Trading Economics', sourceUrl: safeLink(row.SourceURL),
      url: (typeof row.URL === 'string' && safeLink(row.URL.startsWith('/') ? `https://tradingeconomics.com${row.URL}` : row.URL)) || 'https://tradingeconomics.com/calendar',
      status: actual === null ? 'scheduled_or_pending' : 'released'
    };
    // Equal versions have no ordering. Only a strictly newer edition can
    // resolve a conflict, even if an earlier row appears repeatedly.
    const conflict = previous?.updated === updated &&
      (previous.conflict || JSON.stringify(previous.event) !== JSON.stringify(event));
    seen.set(id, { updated, event, conflict });
  }
  if ([...seen.values()].some(row => row.conflict))
    fail('PROVIDER_INVALID_DATA', 'The calendar feed has conflicting versions of the same event.', 502);
  if (payload.length && !seen.size) fail('PROVIDER_INVALID_DATA', 'The calendar feed contained no usable events.', 502);
  return [...seen.values()].map(x => x.event).sort((a, b) => a.time.localeCompare(b.time));
}
export function createDataProviders(env, fetcher, store, clock = Date.now) {
  const transport = createProviderTransport({ env, fetcher, store, clock, customerReads: true });
  const twelve = (route, params) => { const u = new URL(`https://api.twelvedata.com/${route}`); for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v)); u.searchParams.set('apikey', env.TWELVE_DATA_API_KEY); return u.href; };
  const requireKey = key => { if (!env[key]) fail('INTEGRATION_NOT_CONFIGURED', 'The owner has not configured this data service.', 503); };
  // Scope can change even while waiting on a cache hit. Bind the returned
  // evidence to the credential and terms that authorized this specific read.
  async function confirmedRead(capability, provider, read) {
    const scope = providerEvidenceScope(env, provider);
    const data = await read();
    if (!rightsFor(env, capability, provider).ready || scope !== providerEvidenceScope(env, provider))
      fail('COMMERCIAL_PERMISSION_REQUIRED', 'Data permissions changed. Request a new reading.', 503);
    return data;
  }
  const callTwelve = (route, params, normalize, ttl = 30, contract, cacheWindow) => {
    requireKey('TWELVE_DATA_API_KEY');
    return transport.request({ provider: 'twelve', capability: 'market', rights: rightsFor(env, 'market', 'twelve'),
      url: twelve(route, params), ttl, normalize,
      contract, cacheWindow,
      cacheDeadline: route === 'quote' ? quoteCacheDeadline : undefined,
      isolateRead: route === 'time_series' ? 'endpoint' : route === 'quote' ? 'data' : undefined });
  };
  const legacy = {
    ...opinionProviders(transport,env),
    async fx(from, to) {
      if (typeof from !== 'string' || typeof to !== 'string' || !/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) fail('UNSUPPORTED_CURRENCY', 'Choose a supported currency pair.', 400);
      if (from === to) return { from, to, rate: '1', asOf: new Date(clock()).toISOString(), source: 'Identity conversion' };
      requireKey('TWELVE_DATA_API_KEY');
      const rights = rightsFor(env, 'fx', 'twelve');
      const scope = providerEvidenceScope(env, 'twelve', 'fx');
      const result = await transport.request({
        provider: 'twelve', capability: 'fx', rights, url: twelve('exchange_rate', { symbol: `${from}/${to}` }),
        ttl: 60, contract: 'fx-dated-v2',
        cacheDeadline: rate => Date.parse(rate.asOf) + FX_MAX_AGE_MS + 1,
        normalize: (p, now) => {
          const rate = decimal(p?.rate), asOf = scalar(p?.timestamp) && /^\d{9,10}$/.test(p.timestamp) && epoch(p.timestamp);
          if (!rate || !asOf || p.symbol !== `${from}/${to}` || Date.parse(asOf) > now)
            fail('PROVIDER_INVALID_DATA', 'The currency provider returned an invalid dated rate.', 502);
          return { from, to, rate, asOf, receivedAt: new Date(now).toISOString(), source: 'Twelve Data',
            freshness: now - Date.parse(asOf) > FX_MAX_AGE_MS ? 'stale' : 'current' };
        },
      });
      if (!rightsFor(env, 'fx', 'twelve').ready || scope !== providerEvidenceScope(env, 'twelve', 'fx'))
        fail('COMMERCIAL_PERMISSION_REQUIRED', 'The currency feed permissions changed. Request a new rate.', 503);
      const age = clock() - Date.parse(result.asOf);
      return { ...result, freshness: age >= 0 && age <= FX_MAX_AGE_MS ? 'current' : 'stale' };
    },
    async catalog(params = {}) {
      const q = clean(params.q || params.symbol, 50);
      if (q.length < 1 || /[^\p{L}\p{N} .-]/u.test(q)) fail('INVALID_SEARCH', 'Enter an instrument name or symbol.', 400);
      return confirmedRead('market', 'twelve', () => callTwelve('symbol_search', { symbol: q, outputsize: 30 }, payload => ({ instruments: normalizeCatalog(payload), source: 'Twelve Data', sourceUrl: 'https://twelvedata.com' }), 3600, 'instrument-catalog-v2'));
    },
    async quotes(params = {}) {
      if (params.resolution && !['1min', '5min', '15min', '30min', '1h', '1day'].includes(params.resolution)) fail('INVALID_TIMEFRAME', 'Choose a supported chart interval.', 400);
      const selected = instrument(params.instrumentId), rights = rightsFor(env, 'market', 'twelve');
      const base = { symbol: selected.symbol, mic_code: selected.venue, timezone: 'UTC' };
      const scope = providerEvidenceScope(env, 'twelve');
      // The intraday screen needs a quote no earlier than its latest 5m close.
      const quoteWindow = Math.floor(clock() / 300000);
      const result = await callTwelve('quote', base, (p, now) => ({ quote: normalizeQuote(p, selected, { now, rights }), source: 'Twelve Data', bars: [] }), 15, QUOTE_CONTRACT, quoteWindow);
      const verifyScope = () => {
        const current = rightsFor(env, 'market', 'twelve');
        if (!current.ready || scope !== providerEvidenceScope(env, 'twelve') || current.delayMinutes !== rights.delayMinutes || current.nonDisplay !== rights.nonDisplay)
          fail('COMMERCIAL_PERMISSION_REQUIRED', 'The quote permissions changed. Request a new quote.', 503);
        return current;
      };
      if (params.resolution) {
        verifyScope();
        // Stamp the start of the original request. A cached response or slow
        // connection crossing a bar boundary cannot finalize a partial bar.
        const captured = clock(), barsFetchedAt = new Date(captured).toISOString();
        // Hourly bars can start on the US half-hour open. Split the very
        // short cache there and at whole hours, without changing bar labels.
        const minutes = { '1min': 1, '5min': 5, '15min': 15, '30min': 30, '1h': 30 }[params.resolution];
        const window = minutes ? Math.floor((captured / 60000 - (rights.delayMinutes ?? 0)) / minutes)
          : publishedSession(captured, rights.delayMinutes);
        try {
          const candles = await callTwelve('time_series', { ...base, interval: params.resolution, outputsize: 500, order: 'asc', adjust: 'all' }, (p, now) => {
            const bars = normalizeCandles(p, selected, now);
            if (!bars.length || p.meta.interval !== params.resolution) fail('PROVIDER_INVALID_DATA', 'No candles for the requested interval.', 502);
            return { bars, barsFetchedAt, adjustment: 'Provider split/dividend adjusted; not an execution price' };
          }, 60, CHART_CONTRACT, window);
          result.bars = candles.bars; result.adjustment = candles.adjustment;
          result.barsFetchedAt = candles.barsFetchedAt;
          result.chartStatus = 'available';
        } catch (error) {
          // Only a failed chart read can degrade to display-only. Missing consent,
          // provider throttles and authorization failures still reject the request.
          if (!(error instanceof TerminalError) || !['PROVIDER_INVALID_DATA','PROVIDER_UNAVAILABLE','PROVIDER_READ_BACKOFF'].includes(error.code)) throw error;
          result.chartStatus = 'unavailable';
        }
      }
      // Chart I/O and cache hits can cross the freshness threshold. Re-evaluate
      // the original observation without changing its receipt timestamp.
      const current = verifyScope();
      const quote = assessQuote(result.quote, clock(), current);
      if (result.chartStatus === 'unavailable') quote.executionEligible = false;
      return { ...result, quote };
    },
    async history(params = {}) {
      const selected = instrument(params.instrumentId), rights = rightsFor(env, 'market', 'twelve');
      if (!rights.nonDisplay) fail('NON_DISPLAY_PERMISSION_REQUIRED', 'Scans and backtests await the provider’s non-display permission.', 503);
      const scope = providerEvidenceScope(env, 'twelve');
      const captured = clock(), barsFetchedAt = new Date(captured).toISOString();
      const result = await callTwelve('time_series', {
        symbol: selected.symbol, mic_code: selected.venue, timezone: 'UTC', interval: '1day',
        outputsize: 1000, order: 'asc', adjust: 'all',
      }, (p, now) => ({
        bars: dailyHistory(p, selected, now), barsFetchedAt,
        source: 'Twelve Data', instrumentId: selected.id, historyType: 'adjusted_daily',
      }), 3600, HISTORY_CONTRACT, publishedSession(captured, rights.delayMinutes));
      const current = rightsFor(env, 'market', 'twelve');
      if (!current.nonDisplay || scope !== providerEvidenceScope(env, 'twelve') || current.delayMinutes !== rights.delayMinutes)
        fail('NON_DISPLAY_PERMISSION_REQUIRED', 'Daily history permissions changed. Request a new series.', 503);
      return result;
    },
    async news(params = {}) {
      requireKey('FINNHUB_API_KEY');
      const symbol = params.symbol || '';
      if (symbol && !/^[A-Z][A-Z0-9.-]{0,14}$/.test(symbol)) fail('INVALID_SYMBOL', 'Choose a supported US symbol.', 400);
      const u = new URL(`https://finnhub.io/api/v1/${symbol ? 'company-news' : 'news'}`), now = clock();
      if (symbol) { u.searchParams.set('symbol', symbol); u.searchParams.set('from', new Date(now - 7 * 86400000).toISOString().slice(0, 10)); u.searchParams.set('to', new Date(now).toISOString().slice(0, 10)); } else u.searchParams.set('category', 'general');
      const result = await confirmedRead('news', 'finnhub', () => transport.request({ provider: 'finnhub', capability: 'news', rights: rightsFor(env, 'news', 'finnhub'), url: u.href,
        headers: { 'X-Finnhub-Token': env.FINNHUB_API_KEY }, ttl: 300, contract: NEWS_CONTRACT,
        normalize: (p, time) => ({
          items: normalizeNews(p, { symbol, now: time }).map(({ summary, ...item }) => ({ ...item, summary: env.PRODUCT_NEWS_EXCERPTS_APPROVED === 'true' ? summary : null })),
          source: 'Finnhub', asOf: new Date(time).toISOString()
        }) }));
      if (env.PRODUCT_NEWS_EXCERPTS_APPROVED === 'true') return result;
      return { ...result, items: result.items.map(item => ({ ...item, summary: null })) };
    },
    async calendar() {
      requireKey('TRADING_ECONOMICS_API_KEY');
      const from = new Date(clock() - 86400000).toISOString().slice(0, 10), to = new Date(clock() + 7 * 86400000).toISOString().slice(0, 10);
      return confirmedRead('calendar', 'tradingeconomics', () => transport.request({ provider: 'tradingeconomics', capability: 'calendar', rights: rightsFor(env, 'calendar', 'tradingeconomics'),
        url: `https://api.tradingeconomics.com/calendar/country/all/${from}/${to}?f=json`,
        headers: { Authorization: env.TRADING_ECONOMICS_API_KEY }, ttl: 120, contract: CALENDAR_CONTRACT,
        normalize: (p, time) => ({
          events: normalizeEconomicCalendar(p, time), source: 'Trading Economics', asOf: new Date(time).toISOString(),
          window: { from, to }, reminders: { channel: 'in_app', backgroundDelivery: false }
        }) }));
    },
  };
  const anyEngine = ['market', 'fx', 'news', 'calendar'].some(cap => isNortivoEngineCapability(env, cap));
  if (!anyEngine) return legacy;
  const engine = createNortivoEngineProviders(env, fetcher, store, clock);
  return {
    ...legacy,
    fx: (...args) => isNortivoEngineCapability(env, 'fx') ? engine.fx(...args) : legacy.fx(...args),
    catalog: (...args) => isNortivoEngineCapability(env, 'market') ? engine.catalog(...args) : legacy.catalog(...args),
    quotes: (...args) => isNortivoEngineCapability(env, 'market') ? engine.quotes(...args) : legacy.quotes(...args),
    history: (...args) => isNortivoEngineCapability(env, 'market') ? engine.history(...args) : legacy.history(...args),
    news: (...args) => isNortivoEngineCapability(env, 'news') ? engine.news(...args) : legacy.news(...args),
    calendar: (...args) => isNortivoEngineCapability(env, 'calendar') ? engine.calendar(...args) : legacy.calendar(...args),
    fundamentals: engine.fundamentals,
    peers: engine.peers,
    quotesBatch: engine.quotesBatch,
    historyBatch: engine.historyBatch,
    analytics: engine.analytics,
    macro: engine.macro,
    cryptoCatalog: engine.cryptoCatalog,
    cryptoQuotes: engine.cryptoQuotes,
    cryptoQuotesBatch: engine.cryptoQuotesBatch,
    cryptoCandles: engine.cryptoCandles,
    cryptoAnalytics: engine.cryptoAnalytics,
    cryptoMicrostructure: engine.cryptoMicrostructure,
    engineStats: engine.engineStats,
  };
}
