import { fail, sha256, TerminalError } from '../terminal/security.mjs';
import {
  clean, decimal, safeLink, rightsFor, providerEvidenceScope, publishedSession, dailyEvidence,
  createProviderTransport, updateRecord, SYSTEM_OWNER,
  NORTIVO_ENGINE_PROVIDER, NORTIVO_ENGINE_NAME, NORTIVO_ENGINE_URL,
} from './providers-core.mjs';
import {
  instrument, assessQuote, exchangeDatetime, VENUES,
  CURRENT_QUOTE_MAX_AGE_MS, FX_MAX_AGE_MS, QUOTE_CONTRACT, HISTORY_CONTRACT, NEWS_CONTRACT, CALENDAR_CONTRACT,
} from './providers-data.mjs';
import { fetchNortivoCalendar } from './nortivo-calendar.mjs';
import { fetchNortivoMacroSnapshot, getCachedMacroSnapshot } from './nortivo-macro.mjs';
import { computeIndicators, computeRiskAnalytics } from './nortivo-quant.mjs';
import { createNortivoCryptoProvider } from './nortivo-crypto-live.mjs';
import { usMarketSession } from '../research/us-market-session.mjs';
import { US_COMPANIES, canonicalTicker } from '../research/company-peers-index.mjs';
import { readTencentExtendedBatch, readTencentQuoteBatch } from '../research/tencent-quote.mjs';
import {
  createOpenMarketEngine, decodeSec8kHeadline, parseFinancialNewsRss,
} from '../research/open-market-engine.mjs';
import { ECB_90D_XML_URL } from '../research/fx-reference-rates.mjs';

const DEFAULT_UA = 'NortivoEngine/1.0 (+https://nortivo.no; support@nortivo.no)';
const DAY_MS = 86_400_000;
const SEC_TICKERS_URL = 'https://www.sec.gov/files/company_tickers_exchange.json';
const NORGES_BANK_FX_URL = 'https://data.norges-bank.no/api/data/EXR/B.USD+EUR+GBP+SEK+DKK+CHF+CAD+JPY.NOK.SP?format=sdmx-json&lastNObservations=1';
const YAHOO_CHART_BASE = 'https://query1.finance.yahoo.com/v8/finance/chart/';
const YAHOO_CHART_HOSTS = Object.freeze([YAHOO_CHART_BASE, 'https://query2.finance.yahoo.com/v8/finance/chart/']);
const TENCENT_KLINE_BASE = 'https://web.ifzq.gtimg.cn/appstock/app/usfqkline/get';

const YAHOO_EXCHANGES = Object.freeze({
  XNAS: new Set(['NMS', 'NGM', 'NCM', 'NAS']),
  XNYS: new Set(['NYQ']),
  ARCX: new Set(['PCX', 'ASE']),
  BATS: new Set(['BTS', 'BATS']),
});

export const LIVE_EQUITY_ADAPTERS = Object.freeze(['hybrid', 'iex-tops', 'alpaca-iex', 'alpaca-sip']);

const RESOLUTION_SPECS = Object.freeze({
  '1min': { interval: '1m', range: '5d', widthMs: 60_000 },
  '5min': { interval: '5m', range: '5d', widthMs: 300_000 },
  '15min': { interval: '15m', range: '1mo', widthMs: 900_000 },
  '30min': { interval: '30m', range: '1mo', widthMs: 1_800_000 },
  '1h': { interval: '60m', range: '1mo', widthMs: 3_600_000 },
  '1day': { interval: '1d', range: '2y', widthMs: DAY_MS },
});

const ENGINE_ETF_CATALOG = Object.freeze([
  ['SPY', 'ARCX', 'SPDR S&P 500 ETF Trust'],
  ['IVV', 'ARCX', 'iShares Core S&P 500 ETF'],
  ['VOO', 'ARCX', 'Vanguard S&P 500 ETF'],
  ['VTI', 'ARCX', 'Vanguard Total Stock Market ETF'],
  ['QQQ', 'XNAS', 'Invesco QQQ Trust'],
  ['QQQM', 'XNAS', 'Invesco NASDAQ 100 ETF'],
  ['IWM', 'ARCX', 'iShares Russell 2000 ETF'],
  ['DIA', 'ARCX', 'SPDR Dow Jones Industrial Average ETF'],
  ['GLD', 'ARCX', 'SPDR Gold Shares'],
  ['SLV', 'ARCX', 'iShares Silver Trust'],
  ['TLT', 'XNAS', 'iShares 20+ Year Treasury Bond ETF'],
  ['IEF', 'XNAS', 'iShares 7-10 Year Treasury Bond ETF'],
  ['SHY', 'XNAS', 'iShares 1-3 Year Treasury Bond ETF'],
  ['BND', 'XNAS', 'Vanguard Total Bond Market ETF'],
  ['AGG', 'ARCX', 'iShares Core U.S. Aggregate Bond ETF'],
  ['HYG', 'ARCX', 'iShares iBoxx $ High Yield Corporate Bond ETF'],
  ['LQD', 'ARCX', 'iShares iBoxx $ Investment Grade Corporate Bond ETF'],
  ['XLK', 'ARCX', 'Technology Select Sector SPDR Fund'],
  ['XLF', 'ARCX', 'Financial Select Sector SPDR Fund'],
  ['XLE', 'ARCX', 'Energy Select Sector SPDR Fund'],
  ['XLV', 'ARCX', 'Health Care Select Sector SPDR Fund'],
  ['XLI', 'ARCX', 'Industrial Select Sector SPDR Fund'],
  ['XLP', 'ARCX', 'Consumer Staples Select Sector SPDR Fund'],
  ['XLY', 'ARCX', 'Consumer Discretionary Select Sector SPDR Fund'],
  ['XLU', 'ARCX', 'Utilities Select Sector SPDR Fund'],
  ['XLB', 'ARCX', 'Materials Select Sector SPDR Fund'],
  ['XLRE', 'ARCX', 'Real Estate Select Sector SPDR Fund'],
  ['XLC', 'ARCX', 'Communication Services Select Sector SPDR Fund'],
  ['SMH', 'XNAS', 'VanEck Semiconductor ETF'],
  ['SOXX', 'XNAS', 'iShares Semiconductor ETF'],
  ['ARKK', 'ARCX', 'ARK Innovation ETF'],
  ['SCHD', 'ARCX', 'Schwab U.S. Dividend Equity ETF'],
  ['VIG', 'ARCX', 'Vanguard Dividend Appreciation ETF'],
  ['JEPI', 'ARCX', 'JPMorgan Equity Premium Income ETF'],
  ['EFA', 'ARCX', 'iShares MSCI EAFE ETF'],
  ['EEM', 'ARCX', 'iShares MSCI Emerging Markets ETF'],
  ['VEA', 'ARCX', 'Vanguard FTSE Developed Markets ETF'],
  ['VWO', 'ARCX', 'Vanguard FTSE Emerging Markets ETF'],
  ['USO', 'ARCX', 'United States Oil Fund'],
  ['UNG', 'ARCX', 'United States Natural Gas Fund'],
  ['VIXY', 'BATS', 'ProShares VIX Short-Term Futures ETF'],
].map(([symbol, venue, name]) => ({
  id: `${venue}:${symbol}:USD`,
  symbol,
  name,
  venue,
  currency: 'USD',
  assetType: 'etf',
})));

const ETF_SYMBOLS = new Set(ENGINE_ETF_CATALOG.map(e => e.symbol));

const BRAND_ALIASES = Object.freeze({
  google: 'GOOGL',
  alphabet: 'GOOGL',
  facebook: 'META',
  instagram: 'META',
  whatsapp: 'META',
  tsmc: 'TSM',
  berkshire: 'BRK.B',
  jpmorgan: 'JPM',
  'jp morgan': 'JPM',
  sp500: 'SPY',
  's&p': 'SPY',
  's&p 500': 'SPY',
  nasdaq: 'QQQ',
  gold: 'GLD',
  silver: 'SLV',
  oil: 'USO',
  novonordisk: 'NVO',
  'novo nordisk': 'NVO',
  asml: 'ASML',
  equinor: 'EQNR',
  apple: 'AAPL',
  microsoft: 'MSFT',
  nvidia: 'NVDA',
  amazon: 'AMZN',
  tesla: 'TSLA',
});

const CENTRAL_BANK_FEEDS = Object.freeze([
  ['Federal Reserve', 'https://www.federalreserve.gov/feeds/press_all.xml'],
  ['European Central Bank', 'https://www.ecb.europa.eu/rss/press.html'],
  ['Norges Bank', 'https://www.norges-bank.no/en/rss-feeds/Press-releases---Norges-Bank/'],
  ['Bank of Canada', 'https://www.bankofcanada.ca/content_type/press-releases/feed/'],
]);

const nyDateFmt = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
});

const secMasterCache = new WeakMap();
const inFlightCache = new WeakMap();

export function yahooSymbol(symbol) {
  return String(symbol || '').toUpperCase().replace(/\.([A-Z])$/, '-$1');
}

function mapSecExchange(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return null;
  if (s.includes('NASDAQ')) return 'XNAS';
  if (s === 'NYSE' || s === 'XNYS') return 'XNYS';
  if (s.includes('ARCA') || s.includes('MKT') || s.includes('AMEX') || s === 'ARCX') return 'ARCX';
  if (s.includes('CBOE') || s.includes('BATS') || s === 'BATS') return 'BATS';
  return null;
}

function fmtPrice(value) {
  if (!Number.isFinite(value) || value <= 0) return null;
  const fixed = Number(value.toFixed(8));
  if (!Number.isFinite(fixed) || fixed <= 0) return null;
  const str = fixed.toFixed(8).replace(/\.?0+$/, '');
  return decimal(str);
}

function clampOhlc(open, high, low, close) {
  const o = Number(fmtPrice(open));
  const c = Number(fmtPrice(close));
  if (!o || !c) return null;
  const h = Number(fmtPrice(Math.max(high, o, c)));
  const l = Number(fmtPrice(Math.min(low, o, c)));
  if (!h || !l || l > h) return null;
  return {
    open: fmtPrice(o),
    high: fmtPrice(h),
    low: fmtPrice(l),
    close: fmtPrice(c),
  };
}

function sessionBoundsUtc(utcDayMs) {
  const open = Date.parse(usMarketSession(utcDayMs + 12 * 3_600_000).nextOpen);
  if (!Number.isFinite(open) || Math.floor(open / DAY_MS) * DAY_MS !== utcDayMs) return null;
  const close = Date.parse(usMarketSession(open).closesAt);
  return close > open ? { open, close } : null;
}

function extractPriorClose(meta, timestamps, closes, now) {
  if (Number.isFinite(meta?.regularMarketPreviousClose) && meta.regularMarketPreviousClose > 0) {
    return meta.regularMarketPreviousClose;
  }
  const todayNy = nyDateFmt.format(now);
  const marketNy = Number.isSafeInteger(meta?.regularMarketTime) ? nyDateFmt.format(meta.regularMarketTime * 1000) : todayNy;
  if (Array.isArray(timestamps) && Array.isArray(closes)) {
    const isDaily = meta?.dataGranularity === '1d';
    if (isDaily) {
      let lastDay = null;
      let lastClose = null;
      let prevClose = null;
      for (let i = 0; i < timestamps.length; i++) {
        const c = closes[i];
        if (!Number.isFinite(c) || c <= 0) continue;
        const d = nyDateFmt.format(timestamps[i] * 1000);
        if (d !== lastDay) {
          prevClose = lastClose;
          lastDay = d;
        }
        lastClose = c;
      }
      if (lastDay && lastDay < marketNy && lastClose > 0) return lastClose;
      if (prevClose > 0) return prevClose;
    } else {
      for (let i = timestamps.length - 1; i >= 0; i--) {
        const c = closes[i];
        if (!Number.isFinite(c) || c <= 0) continue;
        const d = nyDateFmt.format(timestamps[i] * 1000);
        if (d < marketNy) return c;
      }
    }
  }
  if (Number.isFinite(meta?.fulldayChange) && Number.isFinite(meta?.regularMarketPrice)) {
    const implied = meta.regularMarketPrice - meta.fulldayChange;
    if (implied > 0) return implied;
  }
  return null;
}

export function normalizeYahooQuoteAndBars(payload, selected, { resolution = null, now, rights, capturedAt = now }) {
  const chart = payload?.chart;
  if (chart?.error || !Array.isArray(chart?.result) || chart.result.length !== 1) {
    fail('PROVIDER_INVALID_DATA', 'The market chart response was unavailable.', 502);
  }
  const entry = chart.result[0];
  const meta = entry?.meta;
  if (!meta || typeof meta !== 'object') {
    fail('PROVIDER_INVALID_DATA', 'The market metadata is missing.', 502);
  }
  const expectedYahoo = yahooSymbol(selected.symbol);
  if (String(meta.symbol || '').toUpperCase() !== expectedYahoo) {
    fail('PROVIDER_INVALID_DATA', 'The market feed returned a different symbol.', 502);
  }
  if (meta.currency !== 'USD') {
    fail('PROVIDER_INVALID_DATA', 'Only USD-denominated US listings are supported.', 502);
  }
  if (meta.exchangeName && !YAHOO_EXCHANGES[selected.venue]?.has(String(meta.exchangeName).toUpperCase())) {
    fail('PROVIDER_INVALID_DATA', 'The market feed venue did not match the requested listing.', 502);
  }
  const price = fmtPrice(meta.regularMarketPrice);
  const marketTime = Number(meta.regularMarketTime);
  if (!price || !Number.isSafeInteger(marketTime) || marketTime < 946684800 || marketTime * 1000 > now + 60_000) {
    fail('PROVIDER_INVALID_DATA', 'The market feed returned an invalid price or timestamp.', 502);
  }
  const rawAsOfMs = Math.min(marketTime * 1000, now);
  const session = usMarketSession(now);
  let asOfMs = rawAsOfMs;
  if (!session.open && session.nextOpen) {
    // Official Nasdaq/NYSE closing-auction prints frequently land 1-15s after 16:00 ET.
    // Preserve the raw exchange print in sourceTimestamp while snapping the session close
    // mark to closesAt so valid Friday/prior-session closing prices read market_closed.
    const prior = usMarketSession(rawAsOfMs - 15_000);
    const closeMs = prior.open && prior.closesAt ? Date.parse(prior.closesAt) : NaN;
    if (Number.isFinite(closeMs) && rawAsOfMs > closeMs && rawAsOfMs - closeMs <= 15_000 && prior.nextOpen === session.nextOpen) {
      asOfMs = closeMs;
    }
  }
  const timestamps = Array.isArray(entry.timestamp) ? entry.timestamp : [];
  const q = entry.indicators?.quote?.[0] || {};
  const adjArr = entry.indicators?.adjclose?.[0]?.adjclose;
  const prevRaw = extractPriorClose(meta, timestamps, q.close, now);
  const previousClose = prevRaw ? fmtPrice(prevRaw) : null;
  const sessionMicro = {};
  if (Number.isFinite(meta.regularMarketOpen) && meta.regularMarketOpen > 0) sessionMicro.open = fmtPrice(meta.regularMarketOpen);
  if (Number.isFinite(meta.regularMarketDayHigh) && meta.regularMarketDayHigh > 0) sessionMicro.dayHigh = fmtPrice(meta.regularMarketDayHigh);
  if (Number.isFinite(meta.regularMarketDayLow) && meta.regularMarketDayLow > 0) sessionMicro.dayLow = fmtPrice(meta.regularMarketDayLow);
  if (Number.isFinite(meta.regularMarketVolume) && meta.regularMarketVolume >= 0 && meta.regularMarketVolume <= Number.MAX_SAFE_INTEGER) {
    sessionMicro.volume = String(Math.round(meta.regularMarketVolume));
  }
  const quote = assessQuote({
    instrumentId: selected.id,
    symbol: selected.symbol,
    venue: selected.venue,
    currency: 'USD',
    price,
    previousClose,
    ...sessionMicro,
    asOf: new Date(asOfMs).toISOString(),
    sourceTimestamp: new Date(rawAsOfMs).toISOString(),
    receivedAt: new Date(now).toISOString(),
    source: NORTIVO_ENGINE_NAME,
    sourceUrl: NORTIVO_ENGINE_URL,
    coverage: rights.coverage,
    marketOpen: session.open,
    upstreamSource: 'Yahoo Market Chart',
  }, now, rights);

  const bars = [];
  if (resolution) {
    const spec = RESOLUTION_SPECS[resolution];
    if (!spec) fail('INVALID_TIMEFRAME', 'Choose a supported chart interval.', 400);
    const seen = new Map();
    if (resolution === '1day') {
      const published = publishedSession(capturedAt, rights.delayMinutes ?? 0);
      for (let i = 0; i < timestamps.length; i++) {
        const ts = timestamps[i];
        if (!Number.isSafeInteger(ts) || ts < 946684800) continue;
        const [o, h, l, c, v] = [q.open?.[i], q.high?.[i], q.low?.[i], q.close?.[i], q.volume?.[i] ?? 0];
        if ([o, h, l, c].some(x => !Number.isFinite(x) || x <= 0)) continue;
        const vol = Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER ? Math.round(v) : 0;
        const sessionDate = nyDateFmt.format(ts * 1000);
        if (published && sessionDate > published) continue;
        const midday = Date.parse(`${sessionDate}T17:00:00Z`);
        const daySession = usMarketSession(midday);
        if ([0, 6].includes(new Date(midday).getUTCDay()) || (!daySession.open && daySession.nextOpen)) continue;
        const adjClose = Array.isArray(adjArr) && Number.isFinite(adjArr[i]) && adjArr[i] > 0 ? adjArr[i] : c;
        const factor = adjClose / c;
        const clamped = clampOhlc(o * factor, h * factor, l * factor, c * factor);
        if (!clamped) continue;
        const time = exchangeDatetime(sessionDate, 'America/New_York');
        if (Date.parse(time) > now) continue;
        seen.set(sessionDate, {
          time,
          ...clamped,
          volume: String(vol),
          sessionDate,
          timeKind: 'exchange_session_date',
          timeZone: 'America/New_York',
          complete: true,
        });
      }
      bars.push(...[...seen.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, b]) => b));
    } else {
      const width = spec.widthMs;
      const dayCache = new Map();
      for (let i = 0; i < timestamps.length; i++) {
        const ts = timestamps[i];
        if (!Number.isSafeInteger(ts) || ts < 946684800) continue;
        const at = ts * 1000;
        if (at > capturedAt) continue;
        const dayStart = Math.floor(at / DAY_MS) * DAY_MS;
        if (!dayCache.has(dayStart)) dayCache.set(dayStart, sessionBoundsUtc(dayStart));
        const bounds = dayCache.get(dayStart);
        if (!bounds || at < bounds.open || at >= bounds.close || (at - bounds.open) % width !== 0) continue;
        const barEnd = Math.min(at + width, bounds.close);
        if (barEnd > capturedAt) continue;
        const [o, h, l, c, v] = [q.open?.[i], q.high?.[i], q.low?.[i], q.close?.[i], q.volume?.[i] ?? 0];
        if ([o, h, l, c].some(x => !Number.isFinite(x) || x <= 0)) continue;
        const clamped = clampOhlc(o, h, l, c);
        if (!clamped) continue;
        const vol = Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER ? Math.round(v) : 0;
        seen.set(at, {
          time: new Date(at).toISOString(),
          ...clamped,
          volume: String(vol),
          timeKind: 'bar_open',
          timeZone: 'UTC',
          complete: true,
        });
      }
      bars.push(...[...seen.entries()].sort((a, b) => a[0] - b[0]).map(([, b]) => b).slice(-500));
    }
  }

  return { quote, bars, adjustment: resolution === '1day' ? 'Split/dividend adjusted daily series; not an execution price' : resolution ? 'Regular-session completed bars; not an execution price' : null };
}

export function normalizeTencentFallbackBars(payload, selected, { now, rights, capturedAt = now } = {}) {
  const suffix = selected.venue === 'XNAS' ? 'OQ' : 'N';
  const key = `us${selected.symbol}.${suffix}`;
  const entry = payload?.data?.[key];
  const rows = entry?.qfqday || entry?.day;
  if (!Array.isArray(rows) || !rows.length) {
    fail('PROVIDER_INVALID_DATA', 'Fallback daily history returned no bars.', 502);
  }
  const published = publishedSession(capturedAt, rights?.delayMinutes ?? 0);
  const seen = new Map();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const [sessionDate, rawO, rawC, rawH, rawL, rawV = '0'] = row;
    if (typeof sessionDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(sessionDate)) continue;
    if (published && sessionDate > published) continue;
    const midday = Date.parse(`${sessionDate}T17:00:00Z`);
    const daySession = usMarketSession(midday);
    if ([0, 6].includes(new Date(midday).getUTCDay()) || (!daySession.open && daySession.nextOpen)) continue;
    const clamped = clampOhlc(Number(rawO), Number(rawH), Number(rawL), Number(rawC));
    if (!clamped) continue;
    const vNum = Number(rawV);
    const vol = Number.isFinite(vNum) && vNum >= 0 && vNum <= Number.MAX_SAFE_INTEGER ? Math.round(vNum) : 0;
    const time = exchangeDatetime(sessionDate, 'America/New_York');
    if (Date.parse(time) > now) continue;
    seen.set(sessionDate, {
      time,
      ...clamped,
      volume: String(vol),
      sessionDate,
      timeKind: 'exchange_session_date',
      timeZone: 'America/New_York',
      complete: true,
    });
  }
  return [...seen.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, b]) => b);
}

export function contiguousTrailingDailyBars(bars, maxBars = 1000) {
  if (!Array.isArray(bars) || !bars.length) return [];
  const sorted = [...bars].sort((a, b) => a.sessionDate.localeCompare(b.sessionDate));
  const streak = [sorted.at(-1)];
  for (let i = sorted.length - 2; i >= 0 && streak.length < maxBars; i--) {
    const prev = sorted[i];
    const next = streak.at(-1);
    const prevMid = Date.parse(`${prev.sessionDate}T17:00:00Z`);
    const session = usMarketSession(prevMid);
    const expected = session.nextOpen?.slice(0, 10);
    if (expected ? expected !== next.sessionDate : Date.parse(`${next.sessionDate}T17:00:00Z`) - prevMid >= 7 * DAY_MS) {
      break;
    }
    streak.push(prev);
  }
  return streak.reverse();
}

export function parseEcbXmlCrossRates(xml) {
  if (typeof xml !== 'string' || !xml.includes('Cube')) return null;
  const blockMatch = /<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]>([\s\S]*?)<\/Cube>/i.exec(xml);
  if (!blockMatch) return null;
  const date = blockMatch[1];
  const rates = { EUR: 1 };
  for (const m of blockMatch[2].matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([0-9.]+)['"]/gi)) {
    const val = Number(m[2]);
    if (Number.isFinite(val) && val > 0) rates[m[1].toUpperCase()] = val;
  }
  // ECB reference rates are fixed around 16:00 CET/CEST (use 14:15 UTC conservatively on date).
  return { date, asOf: `${date}T14:15:00.000Z`, rates, source: 'European Central Bank' };
}

export function normalizeNorgesBankFx(payload) {
  const ds = payload?.data?.dataSets?.[0]?.series;
  const dims = payload?.data?.structure?.dimensions?.series;
  const obsDates = payload?.data?.structure?.dimensions?.observation?.[0]?.values;
  const currencies = dims?.[1]?.values;
  const date = obsDates?.[0]?.id;
  if (!ds || !Array.isArray(currencies) || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const ratesPerNok = { NOK: 1 };
  for (const [key, series] of Object.entries(ds)) {
    const idx = Number(key.split(':')[1]);
    const code = currencies[idx]?.id;
    const raw = series?.observations?.['0']?.[0];
    const multRaw = series?.attributes?.[1];
    const val = Number(raw);
    if (!code || !Number.isFinite(val) || val <= 0) continue;
    // Norges Bank quotes JPY/SEK/DKK per 100 units (UNIT_MULT=2 in SDMX).
    const unitMult = code === 'JPY' || code === 'SEK' || code === 'DKK' ? 100 : 1;
    // Convert to units of currency per 1 NOK.
    ratesPerNok[code] = unitMult / val;
  }
  return { date, asOf: `${date}T14:00:00.000Z`, rates: ratesPerNok, source: 'Norges Bank', base: 'NOK' };
}

function buildBundledCatalog() {
  const byId = new Map();
  for (const etf of ENGINE_ETF_CATALOG) byId.set(etf.id, etf);
  for (const [symbol, [, , , name]] of Object.entries(US_COMPANIES)) {
    const sym = canonicalTicker(symbol);
    // Bundled fallback uses XNAS/XNYS hints only when SEC catalog isn't loaded yet.
    const venue = ['AAPL', 'MSFT', 'NVDA', 'GOOGL', 'GOOG', 'AMZN', 'META', 'TSLA', 'AVGO', 'COST', 'NFLX', 'AMD', 'INTC', 'QCOM', 'TXN', 'CSCO', 'ADBE', 'INTU', 'MU', 'ASML', 'ARM', 'PYPL', 'PLTR', 'ABNB', 'UBER', 'CRWD', 'PANW', 'ISRG', 'GILD', 'VRTX', 'REGN', 'PEP', 'SBUX', 'MAR', 'CMCSA', 'TMUS', 'HON', 'AMAT', 'LRCX', 'KLAC', 'SNPS', 'CDNS', 'ADP', 'CSX', 'MSTR', 'COIN', 'SHOP', 'MELI', 'BKNG', 'PDD', 'JD', 'AZN', 'SNY', 'RIVN', 'LCID', 'ROKU', 'ZM', 'DOCU', 'ZS', 'DDOG', 'MDB', 'NET'].includes(sym) ? 'XNAS' : 'XNYS';
    const id = `${venue}:${sym}:USD`;
    if (!byId.has(id)) {
      byId.set(id, { id, symbol: sym, name: clean(name, 180), venue, currency: 'USD', assetType: ETF_SYMBOLS.has(sym) ? 'etf' : 'stock' });
    }
  }
  return [...byId.values()];
}

// Additive Level-1 fields from Tencent's 73-field payload. Only present, valid values are emitted.
export function tencentL1Extras(tq, asOfIso) {
  const out = {};
  const bid = fmtPrice(tq?.bid), ask = fmtPrice(tq?.ask);
  if (bid && ask && Number(tq.bid) <= Number(tq.ask)) {
    out.bid = bid; out.ask = ask; out.bookAsOf = asOfIso;
    if (Number.isFinite(tq.bidSize)) out.bidSize = String(Math.round(tq.bidSize));
    if (Number.isFinite(tq.askSize)) out.askSize = String(Math.round(tq.askSize));
    if (Number.isFinite(tq.spreadBps)) out.spreadBps = tq.spreadBps;
  }
  const open = fmtPrice(tq?.open), high = fmtPrice(tq?.dayHigh), low = fmtPrice(tq?.dayLow), vwap = fmtPrice(tq?.vwap);
  if (open) out.open = open;
  if (high) out.dayHigh = high;
  if (low) out.dayLow = low;
  if (vwap) out.vwap = vwap;
  if (Number.isFinite(tq?.volume) && tq.volume >= 0 && tq.volume <= Number.MAX_SAFE_INTEGER) out.volume = String(Math.round(tq.volume));
  if (Number.isFinite(tq?.turnover) && tq.turnover >= 0) out.turnover = tq.turnover;
  return out;
}

export function buildTencentQuote(tq, selected, now, rights) {
  const priceStr = tq ? fmtPrice(tq.price) : null;
  if (!tq || !priceStr || (tq.venue && tq.venue !== selected.venue)) {
    fail('PROVIDER_INVALID_DATA', 'Fallback quote feed did not confirm this listing.', 502);
  }
  let asOfMs = Math.min(tq.time * 1000, now);
  const session = usMarketSession(now);
  // Official US closing-auction prints often settle 1–120s after the 16:00 ET bell (e.g. 16:00:02 ET).
  // Snap that closing-auction settlement stamp to the official regular close so closed-market quotes
  // report `market_closed` instead of `stale`.
  if (!session.open && Number.isFinite(asOfMs) && !usMarketSession(asOfMs).open) {
    const prior = usMarketSession(asOfMs - 5 * 60_000);
    if (prior.open && prior.nextOpen === session.nextOpen && Date.parse(prior.closesAt) <= asOfMs) {
      asOfMs = Date.parse(prior.closesAt);
    }
  }
  const asOfIso = new Date(asOfMs).toISOString();
  const prevCloseStr = tq.prevClose ? fmtPrice(tq.prevClose) : null;
  const changePercent = Number.isFinite(tq.changePct)
    ? tq.changePct
    : (prevCloseStr && Number(prevCloseStr) > 0 ? Number((((Number(priceStr) / Number(prevCloseStr)) - 1) * 100).toFixed(4)) : null);
  return assessQuote({
    instrumentId: selected.id,
    symbol: selected.symbol,
    venue: selected.venue,
    currency: 'USD',
    price: priceStr,
    previousClose: prevCloseStr,
    ...(changePercent !== null ? { changePercent } : {}),
    ...tencentL1Extras(tq, asOfIso),
    asOf: asOfIso,
    receivedAt: new Date(now).toISOString(),
    source: NORTIVO_ENGINE_NAME,
    sourceUrl: NORTIVO_ENGINE_URL,
    coverage: rights.coverage,
    marketOpen: session.open,
    upstreamSource: 'Tencent Market Quote',
  }, now, rights);
}

// Merge a fresh Tencent L1 observation onto an already-normalized Yahoo quote (hybrid mode).
// During regular hours a newer Tencent print replaces the price; after the bell Yahoo's
// closing-auction snap is kept untouched.
export function mergeTencentL1(quote, tq, now) {
  const tMs = tq.time * 1000;
  const merged = { ...quote, ...tencentL1Extras(tq, new Date(Math.min(tMs, now)).toISOString()) };
  if (quote.marketOpen === true && Number.isFinite(tMs) && tMs <= now && tMs > Date.parse(quote.asOf)) {
    const price = fmtPrice(tq.price);
    if (price) {
      const iso = new Date(tMs).toISOString();
      merged.price = price;
      merged.asOf = iso;
      merged.sourceTimestamp = iso;
    }
  }
  merged.upstreamSource = 'Yahoo + Tencent L1';
  return merged;
}

const BUNDLED_CATALOG = buildBundledCatalog();

export function searchNortivoCatalog(query, entries = BUNDLED_CATALOG, limit = 30) {
  const q = clean(query, 50);
  if (q.length < 1 || /[^\p{L}\p{N} .&'-]/u.test(q)) {
    fail('INVALID_SEARCH', 'Enter an instrument name or symbol.', 400);
  }
  const qLower = q.toLowerCase();
  const qUpper = q.toUpperCase();
  const qSpace = qLower.replace(/[^a-z0-9]/g, '');
  const aliasTicker = BRAND_ALIASES[qLower] || BRAND_ALIASES[qSpace] || null;
  const scored = [];
  const seen = new Set();
  const seenCanon = new Set();
  for (const row of entries) {
    if (!row || !Object.hasOwn(VENUES, row.venue) || seen.has(row.id)) continue;
    const sym = row.symbol.toUpperCase();
    const canonKey = `${row.venue}:${canonicalTicker(sym)}`;
    if (seenCanon.has(canonKey)) continue;
    const symNorm = sym.replace(/[^A-Z0-9]/g, '');
    const nameLower = String(row.name || '').toLowerCase();
    const nameSpace = nameLower.replace(/[^a-z0-9]/g, '');
    let score = 0;
    if (aliasTicker && (sym === aliasTicker || symNorm === aliasTicker.replace(/[^A-Z0-9]/g, ''))) score = 1000;
    else if (sym === qUpper || symNorm === qUpper.replace(/[^A-Z0-9]/g, '')) score = 950;
    else if (sym.startsWith(qUpper)) score = 700 - Math.min(sym.length, 20);
    else if (nameLower.startsWith(qLower)) score = 550;
    else if (nameLower.includes(qLower) || (qSpace.length >= 3 && nameSpace.includes(qSpace))) score = 350;
    else continue;
    if (row.assetType === 'etf') score += 10;
    if (!sym.includes('.') && !sym.includes('-')) score += 5;
    seen.add(row.id);
    seenCanon.add(canonKey);
    const canonicalSym = canonicalTicker(sym);
    const canonicalRow = canonicalSym !== sym ? { ...row, symbol: canonicalSym, id: `${row.venue}:${canonicalSym}:USD` } : row;
    scored.push({ row: canonicalRow, score });
  }
  scored.sort((a, b) => b.score - a.score || a.row.symbol.localeCompare(b.row.symbol));
  return scored.slice(0, limit).map(x => x.row);
}

export function normalizeNortivoNews(items, { symbol = '', now = Date.now(), allowSummary = false } = {}) {
  const seenUrls = new Set();
  const seenTitles = new Set();
  const out = [];
  for (const item of items) {
    const title = clean(item?.title, 260);
    const url = safeLink(item?.url);
    const ts = Date.parse(item?.publishedAt);
    if (!title || !url || !Number.isFinite(ts) || ts > now + 60_000) continue;
    if (seenUrls.has(url)) continue;
    const normTitle = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!normTitle || seenTitles.has(normTitle)) continue;
    seenUrls.add(url);
    seenTitles.add(normTitle);
    const publishedAt = new Date(Math.min(ts, now)).toISOString();
    out.push({
      id: sha256(url).slice(0, 24),
      title,
      url,
      source: clean(item.source, 100) || NORTIVO_ENGINE_NAME,
      publishedAt,
      symbols: Array.isArray(item.symbols) ? item.symbols : (symbol ? [symbol] : []),
      summary: allowSummary && item.summary ? clean(item.summary, 400) : null,
    });
  }
  return out.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, 40);
}

function makeInFlightMap(fetcher) {
  let map = inFlightCache.get(fetcher);
  if (!map) { map = new Map(); inFlightCache.set(fetcher, map); }
  return map;
}

const l1Caches = new WeakMap();
const fxRefCaches = new WeakMap();

function getL1Cache(fetcher, maxEntries = 256) {
  let cache = l1Caches.get(fetcher);
  if (!cache) {
    cache = { map: new Map(), maxEntries };
    l1Caches.set(fetcher, cache);
  }
  return cache;
}

function getFxRefCache(fetcher) {
  let ref = fxRefCaches.get(fetcher);
  if (!ref) {
    ref = { ecb: null, norges: null };
    fxRefCaches.set(fetcher, ref);
  }
  return ref;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]);
}

async function runBounded(items, limit, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;
  const count = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: count }, async () => {
    while (nextIdx < items.length) {
      const i = nextIdx++;
      results[i] = await worker(items[i], i);
    }
  }));
  return results;
}

export function createNortivoEngineProviders(env = {}, fetcher = fetch, store, clock = Date.now) {
  const transport = store ? createProviderTransport({ env, fetcher, store, clock, customerReads: true }) : null;
  const userAgent = /^[\x20-\x7e]{8,180}$/.test(env.SEC_USER_AGENT || '') ? env.SEC_USER_AGENT : DEFAULT_UA;
  // Pass NO 2-arg product store here — createOpenMarketEngine expects a 1-arg research cache.
  const openMarket = createOpenMarketEngine({ userAgent, fetcher, clock });
  const cryptoProvider = createNortivoCryptoProvider({ fetcher, clock, userAgent });
  const pending = makeInFlightMap(fetcher);
  const tencentMemo = new Map();
  const lastGoodQuote = new Map();
  const lastHealthWrite = new Map();
  let tencentRttMs = 150;
  const l1 = getL1Cache(fetcher, 256);
  const fxRefs = getFxRefCache(fetcher);
  const startedAt = clock();

  const stats = {
    l1Hits: 0, l1Misses: 0, l2Hits: 0, upstreamCalls: 0,
    upstreams: {},
  };
  const breakers = new Map();

  function upstreamEntry(name) {
    if (!stats.upstreams[name]) {
      stats.upstreams[name] = { calls: 0, errors: 0, latencies: [] };
    }
    return stats.upstreams[name];
  }

  function breakerEntry(name) {
    if (!breakers.has(name)) {
      breakers.set(name, { failures: 0, openedAt: 0, cooldownMs: 0, state: 'closed' });
    }
    return breakers.get(name);
  }

  function isCircuitOpen(name) {
    const b = breakerEntry(name);
    if (b.state !== 'open') return false;
    if (clock() - b.openedAt >= b.cooldownMs) {
      b.state = 'half_open';
      return false;
    }
    return true;
  }

  async function callUpstream(name, fn) {
    if (isCircuitOpen(name)) {
      fail('PROVIDER_BACKOFF', `Upstream ${name} circuit is temporarily open.`, 503);
    }
    const t0 = performance.now();
    const u = upstreamEntry(name);
    const b = breakerEntry(name);
    u.calls++;
    stats.upstreamCalls++;
    try {
      const value = await fn();
      const ms = performance.now() - t0;
      u.latencies.push(ms);
      if (u.latencies.length > 64) u.latencies.shift();
      b.failures = 0;
      b.state = 'closed';
      b.cooldownMs = 0;
      return value;
    } catch (err) {
      const ms = performance.now() - t0;
      u.errors++;
      u.latencies.push(ms);
      if (u.latencies.length > 64) u.latencies.shift();
      if (!(err instanceof TerminalError && err.code === 'PROVIDER_INVALID_DATA')) {
        b.failures++;
        if (b.failures >= 3) {
          b.state = 'open';
          b.openedAt = clock();
          b.cooldownMs = Math.min(60_000, b.cooldownMs ? b.cooldownMs * 2 : 15_000);
        }
      }
      throw err;
    }
  }

  async function coalesce(key, fn) {
    if (pending.has(key)) return structuredClone(await pending.get(key));
    const p = fn();
    pending.set(key, p);
    try { return structuredClone(await p); }
    finally { pending.delete(key); }
  }

  function l1Get(digest) {
    const entry = l1.map.get(digest);
    if (!entry) return null;
    if (entry.until <= clock()) {
      l1.map.delete(digest);
      return null;
    }
    // LRU touch.
    l1.map.delete(digest);
    l1.map.set(digest, entry);
    stats.l1Hits++;
    return { ...entry.result, cacheHit: true };
  }

  function l1Set(digest, result, ttlSeconds, deadline = Infinity) {
    if (!(ttlSeconds > 0)) return;
    const now = clock();
    const until = Math.min(now + ttlSeconds * 1000, deadline);
    if (until <= now) return;
    l1.map.delete(digest);
    l1.map.set(digest, { result, until });
    while (l1.map.size > l1.maxEntries) {
      l1.map.delete(l1.map.keys().next().value);
    }
  }

  async function getCached(digest) {
    const mem = l1Get(digest);
    if (mem) return mem;
    stats.l1Misses++;
    if (!store) return null;
    try {
      const row = await store.get('provider_cache', `slot:${digest.slice(0, 2)}`);
      if (row?.value?.requestDigest === digest && row.value.until > clock()) {
        stats.l2Hits++;
        const remainingSec = Math.max(1, (row.value.until - clock()) / 1000);
        l1Set(digest, row.value.result, remainingSec, row.value.until);
        return { ...row.value.result, cacheHit: true };
      }
    } catch {}
    return null;
  }

  async function setCached(digest, result, ttlSeconds, deadline = Infinity) {
    l1Set(digest, result, ttlSeconds, deadline);
    if (!store || !(ttlSeconds > 0)) return;
    const now = clock();
    const until = Math.min(now + ttlSeconds * 1000, deadline);
    if (until <= now) return;
    try {
      if (Buffer.byteLength(JSON.stringify(result)) >= 190_000) return;
      await updateRecord(store, 'provider_cache', `slot:${digest.slice(0, 2)}`, SYSTEM_OWNER, () => ({
        requestDigest: digest, result, until,
      }));
    } catch {}
  }

  async function loadEcbCrossRates() {
    const now = clock();
    if (fxRefs.ecb && now - fxRefs.ecb.at < 15 * 60_000) return fxRefs.ecb.data;
    return callUpstream('ecb', async () => {
      const res = await fetcher(ECB_90D_XML_URL, {
        method: 'GET', headers: { 'User-Agent': userAgent, Accept: 'application/xml, text/xml' },
        redirect: 'error', signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const parsed = parseEcbXmlCrossRates(await res.text());
      if (!parsed) throw new Error('Invalid ECB XML');
      fxRefs.ecb = { at: clock(), data: parsed };
      return parsed;
    });
  }

  async function loadNorgesBankCrossRates() {
    const now = clock();
    if (fxRefs.norges && now - fxRefs.norges.at < 15 * 60_000) return fxRefs.norges.data;
    return callUpstream('norges_bank', async () => {
      const res = await fetcher(NORGES_BANK_FX_URL, {
        method: 'GET', headers: { 'User-Agent': userAgent, Accept: 'application/json' },
        redirect: 'error', signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const parsed = normalizeNorgesBankFx(await res.json());
      if (!parsed) throw new Error('Invalid Norges Bank FX');
      fxRefs.norges = { at: clock(), data: parsed };
      return parsed;
    });
  }

  async function recordHealth(capability, patch) {
    if (!transport) return;
    const key = `${capability}:${patch?.historyScope ? 'history' : 'default'}`;
    if (patch?.reachable === true) {
      const now = clock();
      const prev = lastHealthWrite.get(key);
      const scope = patch.quoteScope || patch.historyScope || patch.dataScope || '';
      const freshness = patch.freshness || '';
      if (prev && prev.scope === scope && prev.freshness === freshness && now - prev.at < 30_000) return;
      lastHealthWrite.set(key, { at: now, scope, freshness });
    } else {
      lastHealthWrite.delete(key);
    }
    try {
      await transport.health(capability, { provider: NORTIVO_ENGINE_PROVIDER, ...patch });
    } catch {}
  }

  async function loadSecCatalog() {
    const now = clock();
    const existing = secMasterCache.get(fetcher);
    if (existing && now - existing.at < 12 * 3_600_000) return existing;
    return coalesce('sec-catalog', async () => {
      try {
        const res = await fetcher(SEC_TICKERS_URL, {
          method: 'GET',
          headers: { 'User-Agent': userAgent, Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(4500),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const rows = Array.isArray(json?.data) ? json.data : [];
        const byId = new Map();
        const cikBySymbol = new Map();
        for (const etf of ENGINE_ETF_CATALOG) byId.set(etf.id, etf);
        for (const row of rows) {
          if (!Array.isArray(row) || row.length < 4) continue;
          const [cikNum, rawName, rawTicker, rawExch] = row;
          const sym = canonicalTicker(rawTicker);
          if (!/^[A-Z][A-Z0-9.-]{0,14}$/.test(sym)) continue;
          const cik = String(cikNum).padStart(10, '0');
          if (!cikBySymbol.has(sym)) cikBySymbol.set(sym, cik);
          if (!cikBySymbol.has(rawTicker.trim().toUpperCase())) cikBySymbol.set(rawTicker.trim().toUpperCase(), cik);
          const venue = mapSecExchange(rawExch);
          if (!venue || !Object.hasOwn(VENUES, venue)) continue;
          const id = `${venue}:${sym}:USD`;
          if (!byId.has(id)) {
            byId.set(id, {
              id, symbol: sym, name: clean(String(rawName || sym), 180),
              venue, currency: 'USD', assetType: ETF_SYMBOLS.has(sym) ? 'etf' : 'stock',
            });
          }
        }
        for (const entry of BUNDLED_CATALOG) {
          if (!byId.has(entry.id)) byId.set(entry.id, entry);
        }
        const loaded = { at: clock(), entries: [...byId.values()], cikBySymbol };
        secMasterCache.set(fetcher, loaded);
        return loaded;
      } catch {
        return { at: now, entries: BUNDLED_CATALOG, cikBySymbol: new Map() };
      }
    });
  }

  async function fetchYahooChart(symbol, range, interval) {
    return callUpstream('yahoo', async () => {
      // query1 first; a rate limit, 5xx or network failure retries once on the sister host.
      let failure;
      for (const base of YAHOO_CHART_HOSTS) {
        const url = `${base}${encodeURIComponent(yahooSymbol(symbol))}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}`;
        let res;
        try {
          res = await fetcher(url, {
            method: 'GET',
            headers: { 'User-Agent': userAgent, Accept: 'application/json' },
            redirect: 'error',
            signal: AbortSignal.timeout(4500),
          });
        } catch (err) { failure = err; continue; }
        if (res.status === 429 || res.status >= 500) {
          try { await res.body?.cancel?.(); } catch {}
          failure = res.status === 429
            ? new TerminalError('PROVIDER_RATE_LIMIT', 'The market feed is temporarily rate-limited.', 429)
            : new TerminalError('PROVIDER_UNAVAILABLE', 'The market feed did not respond successfully.', 503);
          continue;
        }
        if (!res.ok) {
          try { await res.body?.cancel?.(); } catch {}
          fail('PROVIDER_UNAVAILABLE', 'The market feed did not respond successfully.', 503);
        }
        return res.json();
      }
      throw failure instanceof TerminalError ? failure : new TerminalError('PROVIDER_UNAVAILABLE', 'The market feed did not respond successfully.', 503);
    });
  }

  async function fetchTencentKline(selected, count = 320) {
    return callUpstream('tencent', async () => {
      const suffix = selected.venue === 'XNAS' ? 'OQ' : 'N';
      const param = `us${selected.symbol}.${suffix},day,,,${count},qfq`;
      const res = await fetcher(`${TENCENT_KLINE_BASE}?param=${encodeURIComponent(param)}`, {
        method: 'GET',
        headers: { 'User-Agent': userAgent, Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(5500),
      });
      if (!res.ok) {
        try { await res.body?.cancel?.(); } catch {}
        fail('PROVIDER_UNAVAILABLE', 'Fallback daily history is unavailable.', 503);
      }
      return res.json();
    });
  }

  function requireRights(capability) {
    const rights = rightsFor(env, capability, NORTIVO_ENGINE_PROVIDER);
    if (!rights.ready) fail('COMMERCIAL_PERMISSION_REQUIRED', 'This data service awaits verified permissions.', 503);
    return rights;
  }

  function verifyScope(capability, expectedScope, expectedDelay) {
    const current = rightsFor(env, capability, NORTIVO_ENGINE_PROVIDER);
    const currentScope = providerEvidenceScope(env, NORTIVO_ENGINE_PROVIDER, capability);
    if (!current.ready || currentScope !== expectedScope || (expectedDelay !== undefined && current.delayMinutes !== expectedDelay)) {
      fail('COMMERCIAL_PERMISSION_REQUIRED', 'Data permissions changed. Request fresh data.', 503);
    }
    return current;
  }

  return {
    async catalog(params = {}) {
      const q = clean(params.q || params.symbol, 50);
      if (q.length < 1 || /[^\p{L}\p{N} .-]/u.test(q)) {
        fail('INVALID_SEARCH', 'Enter an instrument name or symbol.', 400);
      }
      requireRights('market');
      const scope = providerEvidenceScope(env, NORTIVO_ENGINE_PROVIDER, 'market');
      const master = await loadSecCatalog();
      const instruments = searchNortivoCatalog(q, master.entries, 30);
      verifyScope('market', scope);
      return { instruments, source: NORTIVO_ENGINE_NAME, sourceUrl: NORTIVO_ENGINE_URL };
    },

    async quotes(params = {}) {
      if (params.resolution && !Object.hasOwn(RESOLUTION_SPECS, params.resolution)) {
        fail('INVALID_TIMEFRAME', 'Choose a supported chart interval.', 400);
      }
      const selected = instrument(params.instrumentId);
      const rights = requireRights('market');
      const scope = providerEvidenceScope(env, NORTIVO_ENGINE_PROVIDER, 'market');
      const captured = clock();
      const upstreamMode = String(env.NORTIVO_ENGINE_UPSTREAM || 'auto').toLowerCase();
      const marketOpen = usMarketSession(captured).open;
      const isSpotFast = !params.resolution && (upstreamMode === 'hybrid' || upstreamMode === 'tencent') && marketOpen;
      const bucketMs = isSpotFast ? 1_000 : marketOpen ? 15_000 : 60_000;
      const digest = sha256(JSON.stringify(['ntv-quote', selected.id, params.resolution || 'spot', Math.floor(captured / bucketMs), scope]));
      const cached = l1Get(digest);
      if (cached) {
        const current = verifyScope('market', scope, rights.delayMinutes);
        const quote = assessQuote(cached.quote, clock(), current);
        return { ...cached, quote };
      }

      // Concurrent viewers of the same symbol share one upstream read.
      return coalesce('q:' + digest, async () => {
      const spec = params.resolution ? RESOLUTION_SPECS[params.resolution] : null;
      let result = null;
      let lastError = null;
      let tencentTried = false;

      // Tencent-primary: live L1 quote from Tencent plus Yahoo OHLCV bars in parallel.
      if (upstreamMode === 'tencent') {
        tencentTried = true;
        try {
          const [tRes, yRes] = await Promise.allSettled([
            callUpstream('tencent', () => readTencentQuoteBatch([selected.symbol], { fetcher, clock, metadata: true })),
            spec ? fetchYahooChart(selected.symbol, spec.range, spec.interval) : Promise.resolve(null),
          ]);
          if (tRes.status !== 'fulfilled') throw tRes.reason;
          const now = clock();
          const quote = buildTencentQuote(tRes.value.get(selected.symbol), selected, now, rights);
          let bars = [];
          let chartStatus;
          let adjustment;
          if (spec) {
            if (yRes.status === 'fulfilled' && yRes.value) {
              try {
                const n = normalizeYahooQuoteAndBars(yRes.value, selected, { resolution: params.resolution, now, rights, capturedAt: captured });
                bars = n.bars;
                adjustment = n.adjustment || undefined;
              } catch {}
            }
            if (!bars.length && params.resolution === '1day') {
              try {
                const kline = await fetchTencentKline(selected, 320);
                bars = normalizeTencentFallbackBars(kline, selected, { now, rights, capturedAt: captured });
                if (bars.length) adjustment = 'Forward-adjusted daily series (Tencent fallback); not an execution price';
              } catch {}
            }
            chartStatus = bars.length ? 'available' : 'unavailable';
          }
          if (chartStatus === 'unavailable') quote.executionEligible = false;
          result = {
            quote, bars, source: NORTIVO_ENGINE_NAME,
            barsFetchedAt: params.resolution ? new Date(captured).toISOString() : undefined,
            adjustment, chartStatus,
          };
        } catch (err) { lastError = err; }
      }

      if (!result) {
        // Hybrid mode: soft Tencent L1 enrichment runs beside Yahoo and never trips the breaker.
        // The response only waits for it when Tencent has recently answered quickly (rolling RTT);
        // otherwise it merges the memoised last observation (6 s) and lets the fetch warm the next tick.
        const softStart = performance.now();
        const soft = upstreamMode === 'hybrid'
          ? readTencentQuoteBatch([selected.symbol], { fetcher, clock, metadata: true, signal: AbortSignal.timeout(2500) })
            .then(batch => {
              tencentRttMs = tencentRttMs * 0.7 + (performance.now() - softStart) * 0.3;
              const tq = batch.get(selected.symbol);
              const ok = tq && (!tq.venue || tq.venue === selected.venue) ? tq : null;
              if (ok) tencentMemo.set(selected.symbol, { tq: ok, at: clock() });
              return ok;
            }).catch(() => null)
          : null;
        try {
          const payload = await fetchYahooChart(selected.symbol, spec?.range || '5d', spec?.interval || '1d');
          const now = clock();
          const normalized = normalizeYahooQuoteAndBars(payload, selected, {
            resolution: params.resolution || null, now, rights, capturedAt: captured,
          });
          if (soft) {
            let grace;
            const graceMs = tencentRttMs <= 180 ? 80 : 0;
            const late = graceMs ? new Promise(done => { grace = setTimeout(() => done(undefined), graceMs); }) : Promise.resolve(undefined);
            let tq = await Promise.race([soft, late]);
            clearTimeout(grace);
            if (tq === undefined) {
              const memo = tencentMemo.get(selected.symbol);
              tq = memo && clock() - memo.at < 6000 ? memo.tq : null;
            }
            if (tq) normalized.quote = assessQuote(mergeTencentL1(normalized.quote, tq, clock()), clock(), rights);
          }
          result = {
            quote: normalized.quote,
            bars: normalized.bars,
            source: NORTIVO_ENGINE_NAME,
            barsFetchedAt: params.resolution ? new Date(captured).toISOString() : undefined,
            adjustment: normalized.adjustment || undefined,
            chartStatus: params.resolution ? (normalized.bars.length ? 'available' : 'unavailable') : undefined,
          };
        } catch (err) {
          lastError = err;
          if (err instanceof TerminalError && err.code === 'PROVIDER_INVALID_DATA') {
            await recordHealth('market', { reachable: false, lastAttemptAt: clock(), failures: 1, retryAt: clock() + 2000, errorCode: err.code, freshness: 'unavailable' });
            throw err;
          }
        }
      }

      if (!result && upstreamMode !== 'yahoo' && !tencentTried) {
        try {
          const batch = await callUpstream('tencent', () => readTencentQuoteBatch([selected.symbol], { fetcher, clock, metadata: true }));
          const now = clock();
          const quote = buildTencentQuote(batch.get(selected.symbol), selected, now, rights);
          let bars = [];
          let chartStatus = params.resolution ? 'unavailable' : undefined;
          let adjustment;
          if (params.resolution === '1day') {
            try {
              const kline = await fetchTencentKline(selected, 320);
              bars = normalizeTencentFallbackBars(kline, selected, { now, rights, capturedAt: captured });
              if (bars.length) {
                chartStatus = 'available';
                adjustment = 'Forward-adjusted daily series (Tencent fallback); not an execution price';
              }
            } catch {}
          }
          if (chartStatus === 'unavailable') quote.executionEligible = false;
          result = {
            quote,
            bars,
            source: NORTIVO_ENGINE_NAME,
            barsFetchedAt: params.resolution ? new Date(captured).toISOString() : undefined,
            adjustment,
            chartStatus,
          };
        } catch (fallbackErr) {
          lastError = lastError || fallbackErr;
        }
      }

      if (!result && !params.resolution) {
        // Transient shield: a quote-only read may reuse this instance's last good observation for 15 s.
        // Its freshness is re-assessed, so an old print is still labelled stale, never passed off as live.
        const saved = lastGoodQuote.get(selected.id);
        if (saved && clock() - saved.at < 15_000) {
          const current = verifyScope('market', scope, rights.delayMinutes);
          return { ...saved.result, quote: assessQuote(saved.result.quote, clock(), current), transientFallback: true, cacheHit: false };
        }
      }

      if (!result) {
        const now = clock();
        const code = lastError instanceof TerminalError ? lastError.code : 'PROVIDER_UNAVAILABLE';
        await recordHealth('market', { reachable: false, lastAttemptAt: now, failures: 1, retryAt: now + 5000, errorCode: code, freshness: 'unavailable' });
        if (lastError instanceof TerminalError) throw lastError;
        fail('PROVIDER_UNAVAILABLE', "Nortivo's Engine market feed is temporarily unavailable.", 503);
      }

      const now = clock();
      const current = verifyScope('market', scope, rights.delayMinutes);
      const quote = assessQuote(result.quote, now, current);
      if (result.chartStatus === 'unavailable') quote.executionEligible = false;
      const finalResult = { ...result, quote };
      const cacheDeadline = quote.marketOpen && quote.delayMinutes === 0
        ? (quote.freshness === 'current' ? Date.parse(quote.asOf) + CURRENT_QUOTE_MAX_AGE_MS + 1 : now + 1000)
        : now + Math.min(rights.cacheSeconds || 60, 60) * 1000;
      l1Set(digest, finalResult, isSpotFast ? 1 : Math.min(rights.cacheSeconds || 60, 60), cacheDeadline);
      await recordHealth('market', {
        reachable: true, lastSuccessAt: now, lastAttemptAt: now, failures: 0, retryAt: 0,
        quoteInstrumentId: quote.instrumentId, quoteSuccessAt: now, quoteAsOf: Date.parse(quote.asOf),
        quoteScope: scope, quoteContract: QUOTE_CONTRACT, quoteFreshness: quote.freshness,
        freshness: quote.freshness,
      });
      if (!params.resolution) lastGoodQuote.set(selected.id, { result: finalResult, at: now });
      return { ...finalResult, cacheHit: false };
      });
    },

    async history(params = {}) {
      const selected = instrument(params.instrumentId);
      const rights = requireRights('market');
      if (!rights.nonDisplay) fail('NON_DISPLAY_PERMISSION_REQUIRED', 'Scans and backtests require non-display permission.', 503);
      const scope = providerEvidenceScope(env, NORTIVO_ENGINE_PROVIDER, 'market');
      const captured = clock();
      const sessionStamp = publishedSession(captured, rights.delayMinutes ?? 0);
      const digest = sha256(JSON.stringify(['ntv-history', selected.id, sessionStamp, scope]));
      const cached = await getCached(digest);
      if (cached) {
        const current = verifyScope('market', scope, rights.delayMinutes);
        if (!current.nonDisplay) fail('NON_DISPLAY_PERMISSION_REQUIRED', 'Daily history permissions changed.', 503);
        return cached;
      }

      const upstreamMode = String(env.NORTIVO_ENGINE_UPSTREAM || 'auto').toLowerCase();
      let bars = null;
      let lastError = null;
      if (upstreamMode !== 'tencent') {
        try {
          const payload = await fetchYahooChart(selected.symbol, '5y', '1d');
          const normalized = normalizeYahooQuoteAndBars(payload, selected, {
            resolution: '1day', now: clock(), rights, capturedAt: captured,
          });
          bars = contiguousTrailingDailyBars(normalized.bars, 1000);
        } catch (err) { lastError = err; }
      }
      if ((!bars || bars.length < 52) && upstreamMode !== 'yahoo') {
        try {
          const kline = await fetchTencentKline(selected, 600);
          const fallbackBars = contiguousTrailingDailyBars(
            normalizeTencentFallbackBars(kline, selected, { now: clock(), rights, capturedAt: captured }),
            1000,
          );
          if (!bars || fallbackBars.length > bars.length) bars = fallbackBars;
        } catch (err) { lastError = lastError || err; }
      }
      if (!bars || bars.length < 52) {
        fail('PROVIDER_INVALID_DATA', "Nortivo's Engine requires at least 52 consecutive completed US daily sessions.", 502);
      }
      const now = clock();
      const barsFetchedAt = new Date(captured).toISOString();
      const current = verifyScope('market', scope, rights.delayMinutes);
      if (!current.nonDisplay) fail('NON_DISPLAY_PERMISSION_REQUIRED', 'Daily history permissions changed.', 503);
      const result = {
        bars,
        barsFetchedAt,
        source: NORTIVO_ENGINE_NAME,
        instrumentId: selected.id,
        historyType: 'adjusted_daily',
        coverage: current.coverage,
      };
      await recordHealth('market', {
        reachable: true, lastSuccessAt: now, lastAttemptAt: now, failures: 0, retryAt: 0,
        historySuccessAt: now, historyScope: scope, historyContract: HISTORY_CONTRACT,
        historyInstrumentId: selected.id,
        ...dailyEvidence(bars, captured, current.delayMinutes ?? 0),
      });
      await setCached(digest, result, Math.min(current.cacheSeconds || 3600, 3600));
      return { ...result, cacheHit: false };
    },

    async fx(from, to) {
      if (typeof from !== 'string' || typeof to !== 'string' || !/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) {
        fail('UNSUPPORTED_CURRENCY', 'Choose a supported currency pair.', 400);
      }
      if (from === to) {
        return { from, to, rate: '1', asOf: new Date(clock()).toISOString(), source: 'Identity conversion', freshness: 'current' };
      }
      const rights = requireRights('fx');
      const scope = providerEvidenceScope(env, NORTIVO_ENGINE_PROVIDER, 'fx');
      const digest = sha256(JSON.stringify(['ntv-fx', from, to, Math.floor(clock() / 60_000), scope]));
      const cached = await getCached(digest);
      if (cached) {
        verifyScope('fx', scope);
        const age = clock() - Date.parse(cached.asOf);
        return { ...cached, freshness: age >= 0 && age <= FX_MAX_AGE_MS ? 'current' : 'stale' };
      }

      let result = null;
      // Tier 1: Live spot FX. Only try inverse pair if direct returned no usable rate.
      for (const [base, quote, invert] of [[from, to, false], [to, from, true]]) {
        try {
          const json = await callUpstream('yahoo', async () => {
            const url = `${YAHOO_CHART_BASE}${encodeURIComponent(`${base}${quote}=X`)}?range=1d&interval=1m`;
            const res = await fetcher(url, {
              method: 'GET', headers: { 'User-Agent': userAgent, Accept: 'application/json' },
              redirect: 'error', signal: AbortSignal.timeout(4000),
            });
            if (!res.ok) { try { await res.body?.cancel?.(); } catch {} throw new Error(`HTTP ${res.status}`); }
            return res.json();
          });
          const meta = json?.chart?.result?.[0]?.meta;
          const rawPrice = Number(meta?.regularMarketPrice);
          const rawTime = Number(meta?.regularMarketTime);
          if (!Number.isFinite(rawPrice) || rawPrice <= 0 || !Number.isSafeInteger(rawTime)) continue;
          const rateNum = invert ? 1 / rawPrice : rawPrice;
          const rate = fmtPrice(rateNum);
          if (!rate) continue;
          const now = clock();
          const asOfMs = Math.min(rawTime * 1000, now);
          const age = now - asOfMs;
          result = {
            from, to, rate, asOf: new Date(asOfMs).toISOString(),
            receivedAt: new Date(now).toISOString(),
            source: NORTIVO_ENGINE_NAME,
            upstreamSource: 'Interbank FX Spot',
            freshness: age >= 0 && age <= FX_MAX_AGE_MS ? 'current' : 'stale',
          };
          break; // Direct succeeded with real observation — skip redundant inverse round-trip.
        } catch {}
      }

      // Tier 2: Shared L1-cached Official Central-Bank reference rates (ECB XML, then Norges Bank SDMX).
      if (!result) {
        try {
          const parsed = await loadEcbCrossRates();
          if (parsed?.rates[from] && parsed?.rates[to]) {
            const rate = fmtPrice(parsed.rates[to] / parsed.rates[from]);
            const now = clock();
            const age = now - Date.parse(parsed.asOf);
            if (rate) {
              result = {
                from, to, rate, asOf: parsed.asOf, receivedAt: new Date(now).toISOString(),
                source: NORTIVO_ENGINE_NAME, upstreamSource: 'European Central Bank',
                freshness: age >= 0 && age <= FX_MAX_AGE_MS ? 'current' : 'stale',
              };
            }
          }
        } catch {}
      }
      if (!result && (from === 'NOK' || to === 'NOK')) {
        try {
          const parsed = await loadNorgesBankCrossRates();
          if (parsed?.rates[from] && parsed?.rates[to]) {
            const rate = fmtPrice(parsed.rates[to] / parsed.rates[from]);
            const now = clock();
            const age = now - Date.parse(parsed.asOf);
            if (rate) {
              result = {
                from, to, rate, asOf: parsed.asOf, receivedAt: new Date(now).toISOString(),
                source: NORTIVO_ENGINE_NAME, upstreamSource: 'Norges Bank',
                freshness: age >= 0 && age <= FX_MAX_AGE_MS ? 'current' : 'stale',
              };
            }
          }
        } catch {}
      }

      verifyScope('fx', scope);
      if (!result) fail('PROVIDER_UNAVAILABLE', "Nortivo's Engine could not obtain a dated FX rate.", 503);
      // Cache current FX up to FX_MAX_AGE_MS, and stale/weekend FX briefly (15s) in L1
      // so repeated reads stay sub-millisecond while always reporting truthful staleness.
      const fxDeadline = result.freshness === 'current'
        ? Date.parse(result.asOf) + FX_MAX_AGE_MS + 1
        : clock() + 15_000;
      await setCached(digest, result, 60, fxDeadline);
      return result;
    },

    async news(params = {}) {
      const symbol = params.symbol ? String(params.symbol).toUpperCase() : '';
      if (symbol && !/^[A-Z][A-Z0-9.-]{0,14}$/.test(symbol)) {
        fail('INVALID_SYMBOL', 'Choose a supported US symbol.', 400);
      }
      requireRights('news');
      const scope = providerEvidenceScope(env, NORTIVO_ENGINE_PROVIDER, 'news');
      const allowSummary = env.PRODUCT_NEWS_EXCERPTS_APPROVED === 'true';
      const now0 = clock();
      const digest = sha256(JSON.stringify(['ntv-news', symbol, allowSummary, Math.floor(now0 / 180_000), scope]));
      const cached = await getCached(digest);
      if (cached) {
        verifyScope('news', scope);
        return allowSummary ? cached : { ...cached, items: cached.items.map(i => ({ ...i, summary: null })) };
      }

      const items = [];
      let wiresOk = 0;

      if (symbol) {
        const mapped = yahooSymbol(symbol);
        const rssTasks = [
          (async () => {
            const url = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(mapped)}&region=US&lang=en-US`;
            const res = await fetcher(url, { method: 'GET', headers: { 'User-Agent': userAgent, Accept: 'application/rss+xml, text/xml' }, redirect: 'error', signal: AbortSignal.timeout(4500) });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const parsed = parseFinancialNewsRss(await res.text(), { now: clock(), defaultSource: 'Yahoo Finance' });
            return parsed.map(x => ({ ...x, publishedAt: x.publishedAt || (Number.isFinite(x.time) ? new Date(x.time * 1000).toISOString() : null), symbols: [symbol] }));
          })(),
          (async () => {
            const master = await loadSecCatalog();
            const cik = master.cikBySymbol.get(symbol);
            if (!cik) return [];
            const url = `https://data.sec.gov/submissions/CIK${cik}.json`;
            const res = await fetcher(url, { method: 'GET', headers: { 'User-Agent': userAgent, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(4500) });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            const recent = data?.filings?.recent;
            if (!Array.isArray(recent?.form)) return [];
            const out = [];
            for (let i = 0; i < recent.form.length && out.length < 8; i++) {
              const form = recent.form[i];
              if (!/^(?:8-K|10-K|10-Q|6-K|20-F)(?:\/A)?$/.test(form)) continue;
              const acc = recent.accessionNumber?.[i];
              const day = recent.filingDate?.[i];
              if (!acc || !day) continue;
              const accRaw = String(acc).replace(/-/g, '');
              const doc = recent.primaryDocument?.[i] || `${acc}-index.html`;
              const filingUrl = `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accRaw}/${doc}`;
              const accepted = recent.acceptanceDateTime?.[i];
              const publishedAt = accepted && Number.isFinite(Date.parse(accepted))
                ? new Date(Date.parse(accepted)).toISOString()
                : `${day}T21:00:00.000Z`;
              out.push({
                title: decodeSec8kHeadline(symbol, form, recent.items?.[i], recent.primaryDocDescription?.[i]),
                url: filingUrl,
                source: 'SEC EDGAR',
                publishedAt,
                symbols: [symbol],
                summary: null,
              });
            }
            return out;
          })(),
        ];
        const settled = await Promise.allSettled(rssTasks);
        for (const r of settled) {
          if (r.status === 'fulfilled') { wiresOk++; items.push(...r.value); }
        }
      } else {
        const marketRssUrl = 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5EGSPC,SPY,QQQ&region=US&lang=en-US';
        const generalTasks = [
          (async () => {
            const res = await fetcher(marketRssUrl, { method: 'GET', headers: { 'User-Agent': userAgent, Accept: 'application/rss+xml, text/xml' }, redirect: 'error', signal: AbortSignal.timeout(4500) });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return parseFinancialNewsRss(await res.text(), { now: clock(), defaultSource: 'Yahoo Finance' })
              .map(x => ({ ...x, publishedAt: x.publishedAt || (Number.isFinite(x.time) ? new Date(x.time * 1000).toISOString() : null) }));
          })(),
          ...CENTRAL_BANK_FEEDS.map(async ([agency, url]) => {
            const res = await fetcher(url, { method: 'GET', headers: { 'User-Agent': userAgent, Accept: 'application/rss+xml, text/xml' }, redirect: 'error', signal: AbortSignal.timeout(4500) });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return parseFinancialNewsRss(await res.text(), { now: clock(), maxAgeMs: 14 * DAY_MS, defaultSource: agency })
              .map(x => ({ ...x, publishedAt: x.publishedAt || (Number.isFinite(x.time) ? new Date(x.time * 1000).toISOString() : null) }));
          }),
        ];
        const settled = await Promise.allSettled(generalTasks);
        for (const r of settled) {
          if (r.status === 'fulfilled') { wiresOk++; items.push(...r.value); }
        }
      }

      const now = clock();
      if (!wiresOk) {
        await recordHealth('news', { reachable: false, lastAttemptAt: now, failures: 1, retryAt: now + 5000, errorCode: 'PROVIDER_UNAVAILABLE', freshness: 'unavailable' });
        fail('PROVIDER_UNAVAILABLE', "Nortivo's Engine news wires could not be reached.", 503);
      }
      verifyScope('news', scope);
      const result = {
        items: normalizeNortivoNews(items, { symbol, now, allowSummary }),
        source: NORTIVO_ENGINE_NAME,
        asOf: new Date(now).toISOString(),
      };
      await recordHealth('news', {
        reachable: true, lastSuccessAt: now, lastAttemptAt: now, failures: 0, retryAt: 0,
        dataScope: scope, dataContract: NEWS_CONTRACT, freshness: 'current',
      });
      await setCached(digest, result, 180);
      return result;
    },

    async calendar(params = {}) {
      requireRights('calendar');
      const scope = providerEvidenceScope(env, NORTIVO_ENGINE_PROVIDER, 'calendar');
      const now0 = clock();
      const from = typeof params?.from === 'string' ? params.from : undefined;
      const to = typeof params?.to === 'string' ? params.to : undefined;
      const digest = sha256(JSON.stringify(['ntv-calendar', from || 'auto', to || 'auto', Math.floor(now0 / 120_000), scope]));
      const cached = await getCached(digest);
      if (cached) {
        verifyScope('calendar', scope);
        return cached;
      }
      try {
        const macroSnapshot = getCachedMacroSnapshot(fetcher, clock());
        const data = await fetchNortivoCalendar({ fetcher, clock, from, to, userAgent, macroSnapshot });
        const now = clock();
        verifyScope('calendar', scope);
        const result = {
          events: data.events,
          agencies: data.agencies,
          source: NORTIVO_ENGINE_NAME,
          asOf: data.asOf,
          window: data.window,
          reminders: { channel: 'in_app', backgroundDelivery: false },
        };
        await recordHealth('calendar', {
          reachable: true, lastSuccessAt: now, lastAttemptAt: now, failures: 0, retryAt: 0,
          dataScope: scope, dataContract: CALENDAR_CONTRACT, freshness: 'current',
        });
        await setCached(digest, result, 120);
        return result;
      } catch (err) {
        const now = clock();
        await recordHealth('calendar', {
          reachable: false, lastAttemptAt: now, failures: 1, retryAt: now + 5000,
          errorCode: err instanceof TerminalError ? err.code : 'PROVIDER_UNAVAILABLE',
          freshness: 'unavailable',
        });
        throw err;
      }
    },

    async fundamentals({ symbol } = {}) {
      const sym = String(symbol || '').toUpperCase();
      if (!/^[A-Z][A-Z0-9.-]{0,14}$/.test(sym)) fail('INVALID_SYMBOL', 'Choose a supported US symbol.', 400);
      return openMarket.fundamentals(sym);
    },

    async peers({ symbol } = {}) {
      const sym = String(symbol || '').toUpperCase();
      if (!/^[A-Z][A-Z0-9.-]{0,14}$/.test(sym)) fail('INVALID_SYMBOL', 'Choose a supported US symbol.', 400);
      return openMarket.peers(sym);
    },

    async quotesBatch({ instrumentIds, resolution } = {}) {
      if (!Array.isArray(instrumentIds) || !instrumentIds.length || instrumentIds.length > 25) {
        fail('INVALID_BATCH', 'Provide 1–25 instrument IDs.', 400);
      }
      const unique = [...new Set(instrumentIds)];
      const t0 = performance.now();
      const quotes = [];
      const errors = [];
      // One Tencent request can price the whole watchlist; anything it misses falls back per symbol.
      const fast = new Map();
      const mode = String(env.NORTIVO_ENGINE_UPSTREAM || 'auto').toLowerCase();
      if (!resolution && unique.length >= 2 && (mode === 'hybrid' || mode === 'tencent')) {
        try {
          const rights = requireRights('market');
          const scope = providerEvidenceScope(env, NORTIVO_ENGINE_PROVIDER, 'market');
          const picked = [];
          for (const id of unique) { try { picked.push(instrument(id)); } catch {} }
          const symbols = [...new Set(picked.map(p => p.symbol))];
          if (symbols.length >= 2 && symbols.length <= 50) {
            const batch = await callUpstream('tencent', () => readTencentQuoteBatch(symbols, { fetcher, clock, metadata: true }));
            const now = clock();
            const current = verifyScope('market', scope, rights.delayMinutes);
            for (const sel of picked) {
              try {
                const quote = assessQuote(buildTencentQuote(batch.get(sel.symbol), sel, now, rights), now, current);
                fast.set(sel.id, { quote, bars: [], source: NORTIVO_ENGINE_NAME, cacheHit: false });
              } catch {}
            }
          }
        } catch {}
      }
      await runBounded(unique, 8, async id => {
        if (fast.has(id)) { quotes.push(fast.get(id)); return; }
        try {
          quotes.push({ instrumentId: id, ...(await this.quotes({ instrumentId: id, resolution })) });
        } catch (err) {
          errors.push({ instrumentId: id, code: err instanceof TerminalError ? err.code : 'PROVIDER_UNAVAILABLE' });
        }
      });
      return {
        quotes,
        errors,
        source: NORTIVO_ENGINE_NAME,
        latencyMs: Math.round(performance.now() - t0),
        asOf: new Date(clock()).toISOString(),
      };
    },

    async historyBatch({ instrumentIds } = {}) {
      if (!Array.isArray(instrumentIds) || !instrumentIds.length || instrumentIds.length > 16) {
        fail('INVALID_BATCH', 'Provide 1–16 instrument IDs.', 400);
      }
      const unique = [...new Set(instrumentIds)];
      const t0 = performance.now();
      const series = {};
      const errors = [];
      await runBounded(unique, 8, async id => {
        try {
          series[id] = (await this.history({ instrumentId: id })).bars;
        } catch (err) {
          errors.push({ instrumentId: id, code: err instanceof TerminalError ? err.code : 'PROVIDER_UNAVAILABLE' });
        }
      });
      return {
        series,
        errors,
        source: NORTIVO_ENGINE_NAME,
        latencyMs: Math.round(performance.now() - t0),
      };
    },

    async macro(params = {}) {
      return fetchNortivoMacroSnapshot({ fetcher, clock, userAgent, forceRefresh: Boolean(params.forceRefresh) });
    },

    async analytics({ instrumentId, benchmarkId = 'ARCX:SPY:USD' } = {}) {
      const selected = instrument(instrumentId);
      const useBench = benchmarkId && benchmarkId !== selected.id;
      const [histRes, benchRes, macroRes] = await Promise.allSettled([
        this.history({ instrumentId: selected.id }),
        useBench ? this.history({ instrumentId: benchmarkId }) : Promise.resolve(null),
        this.macro(),
      ]);
      if (histRes.status !== 'fulfilled') throw histRes.reason;
      const bars = histRes.value.bars;
      const benchmarkBars = benchRes.status === 'fulfilled' && benchRes.value ? benchRes.value.bars : null;
      const macroSnap = macroRes.status === 'fulfilled' ? macroRes.value : null;
      const rfPct = macroSnap?.yieldCurve?.tenors?.['3m'] ?? macroSnap?.policyRates?.fedEffr?.rate ?? 4.0;
      const rfAnnual = rfPct / 100;
      return {
        instrumentId: selected.id,
        benchmarkId: benchmarkBars ? benchmarkId : null,
        asOf: new Date(clock()).toISOString(),
        source: NORTIVO_ENGINE_NAME,
        riskFreeRateUsedPct: rfPct,
        indicators: computeIndicators(bars),
        risk: computeRiskAnalytics(bars, { benchmarkBars, riskFreeRateAnnual: rfAnnual }),
      };
    },

    engineStats() {
      const totalLookups = stats.l1Hits + stats.l1Misses;
      const upstreams = {};
      for (const [name, u] of Object.entries(stats.upstreams)) {
        const sorted = [...u.latencies].sort((a, b) => a - b);
        const b = breakerEntry(name);
        upstreams[name] = {
          calls: u.calls,
          errors: u.errors,
          p50Ms: percentile(sorted, 50),
          p95Ms: percentile(sorted, 95),
          circuitState: b.state,
        };
      }
      return {
        provider: NORTIVO_ENGINE_NAME,
        liveAdapter: LIVE_EQUITY_ADAPTERS.includes(env.NORTIVO_LIVE_STOCK_ADAPTER) ? env.NORTIVO_LIVE_STOCK_ADAPTER : 'hybrid',
        uptimeMs: Math.max(0, clock() - startedAt),
        l1Size: l1.map.size,
        l1Max: l1.maxEntries,
        l1Hits: stats.l1Hits,
        l1Misses: stats.l1Misses,
        l2Hits: stats.l2Hits,
        hitRatePct: totalLookups > 0 ? Math.round((stats.l1Hits / totalLookups) * 1000) / 10 : 0,
        upstreamCalls: stats.upstreamCalls,
        upstreams,
        crypto: cryptoProvider.stats(),
      };
    },

    cryptoCatalog: cryptoProvider.cryptoCatalog,
    cryptoQuotes: cryptoProvider.cryptoQuotes,
    cryptoQuotesBatch: cryptoProvider.cryptoQuotesBatch,
    cryptoCandles: cryptoProvider.cryptoCandles,
    cryptoAnalytics: cryptoProvider.cryptoAnalytics,
    cryptoMicrostructure: cryptoProvider.cryptoMicrostructure,
  };
}
