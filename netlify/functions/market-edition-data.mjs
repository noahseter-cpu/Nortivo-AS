import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { ApiError } from '../../services/market-data/core.mjs';
import { securityHeaders } from '../../services/security-core/src/headers.mjs';
import { createResearchCache } from '../research/cache.mjs';
import { createOpenMarketEngine } from '../research/open-market-engine.mjs';
import { readTencentQuote, readTencentQuoteBatch } from '../research/tencent-quote.mjs';
import { createYahooLiveRoutes, parseYahooMarketArg, YAHOO_ROUTE_TTL } from '../research/yahoo-live-routes.mjs';
import { pollOkxLiquidations, OKX_SNAPSHOT_KEY } from './okx-liquidations-cron.mjs';
import { createSupabaseStore } from '../terminal/store.mjs';

const endpoint = '/api/market-edition-data';
const origins = new Set(['https://nortivo.no', 'https://www.nortivo.no']);
const ticker = /^[A-Z][A-Z0-9.-]{0,9}$/;
const searchQuery = /^[\p{L}\p{M}\p{N} .,.'&-]{1,60}$/u;
const day = 86_400_000;
export const MARKET_TAPE_SYMBOLS = Object.freeze(['SPY', 'QQQ', 'NVDA', 'AAPL', 'MSFT', 'GOOGL', 'AMZN', 'META', 'TSLA']);
const routeTtl = {
  quote: 60,
  tape: 120,
  fundamentals: 86_400,
  peers: 86_400,
  news: 900,
  analysts: 86_400,
  search: 86_400,
  ...YAHOO_ROUTE_TTL,
  totals: 120,
  cascades: 120,
  status: 60,
};
const YAHOO_LIVE_ROUTES = new Set(Object.keys(YAHOO_ROUTE_TTL));
const LIQUIDATION_ROUTES = new Set(['totals', 'cascades', 'status']);
const providers = {
  finnhub: { root: 'https://finnhub.io/api/v1/', keyName: 'NORTIVO_PUBLIC_FINNHUB_API_KEY' },
  fmp: { root: 'https://financialmodelingprep.com/stable/', keyName: 'NORTIVO_PUBLIC_FMP_API_KEY' },
};
const routeProviders = {
  quote: 'finnhub', fundamentals: 'fmp', peers: 'fmp',
  news: 'finnhub', analysts: 'finnhub', search: 'finnhub',
};

function numberOf(...values) {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value);
  }
  return null;
}

function limitedText(value, length = 200) {
  return typeof value === 'string' ? value.trim().slice(0, length) || null : null;
}

function siteUrl(value) {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

const rows = value => Array.isArray(value) ? value.filter(item => item && typeof item === 'object' && !Array.isArray(item)) : [];
const first = value => rows(value)[0] ?? {};
function matchesTicker(row, symbol) {
  // Some feeds omit symbol on a single-company response. An explicit mismatch must never be relabelled.
  const normalize = value => value.trim().toUpperCase().replace(/-([A-Z])$/, '.$1');
  return row.symbol === undefined || (typeof row.symbol === 'string' && normalize(row.symbol) === normalize(symbol));
}
const isoDay = date => new Date(date).toISOString().slice(0, 10);
const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && isoDay(value) === value;
const ratio = (top, bottom) => top != null && bottom ? top / bottom * 100 : null;
const percent = value => numberOf(value) == null ? null : Number(value) * 100;

function growth(current, previous) {
  return current != null && previous ? (current / previous - 1) * 100 : null;
}

function metricsOf(profile, metrics, ratios, last, previous) {
  return {
    marketCap: numberOf(metrics.marketCap, profile.marketCap, profile.mktCap),
    revenueGrowth: growth(numberOf(last.revenue), numberOf(previous.revenue)),
    operatingMargin: ratio(numberOf(last.operatingIncome), numberOf(last.revenue)),
    pe: numberOf(ratios.priceToEarningsRatioTTM, metrics.priceEarningsRatioTTM, metrics.peRatioTTM),
    evEbitda: numberOf(metrics.evToEBITDATTM, metrics.enterpriseValueOverEBITDATTM, ratios.enterpriseValueMultipleTTM),
    ps: numberOf(ratios.priceToSalesRatioTTM, metrics.priceToSalesRatioTTM),
    pb: numberOf(ratios.priceToBookRatioTTM, metrics.priceToBookRatioTTM),
    fcfYield: percent(metrics.freeCashFlowYieldTTM),
  };
}

function annualStatements(statements) {
  const fiscalYears = new Map();
  for (const [type, reports] of Object.entries(statements)) {
    for (const row of reports.slice(0, 5)) {
      if (!validDay(row.date)) continue;
      const year = fiscalYears.get(row.date) ?? {};
      year[type] = row;
      fiscalYears.set(row.date, year);
    }
  }
  return [...fiscalYears.keys()].sort().slice(-5).map(end => {
    const { income = {}, balance = {}, cash = {}, ratios = {} } = fiscalYears.get(end);
    const debt = numberOf(balance.totalDebt);
    const cashEq = numberOf(balance.cashAndCashEquivalents, balance.cash);
    return {
      fy: end.slice(0, 4), end,
      revenue: numberOf(income.revenue),
      grossProfit: numberOf(income.grossProfit),
      operatingIncome: numberOf(income.operatingIncome),
      netIncome: numberOf(income.netIncome),
      ebitda: numberOf(income.ebitda),
      eps: numberOf(income.epsDiluted),
      cash: numberOf(balance.cashAndShortTermInvestments, cashEq),
      debt,
      netDebt: debt == null || cashEq == null ? null : debt - cashEq,
      equity: numberOf(balance.totalStockholdersEquity),
      assets: numberOf(balance.totalAssets),
      operatingCashFlow: numberOf(cash.operatingCashFlow),
      capex: numberOf(cash.capitalExpenditure),
      freeCashFlow: numberOf(cash.freeCashFlow),
      dividends: numberOf(cash.dividendsPaid, cash.netDividendsPaid),
      buybacks: numberOf(cash.commonStockRepurchased),
      pe: numberOf(ratios.priceEarningsRatio, ratios.priceToEarningsRatio),
      ps: numberOf(ratios.priceToSalesRatio),
      pb: numberOf(ratios.priceToBookRatio),
      evEbitda: numberOf(ratios.enterpriseValueMultiple),
      pfcf: numberOf(ratios.priceToFreeCashFlowsRatio, ratios.priceToFreeCashFlowRatio),
    };
  });
}

async function readJson(response) {
  const maximum = 512_000;
  if (Number(response.headers.get('content-length')) > maximum) {
    await response.body?.cancel();
    throw new ApiError('upstream', 'The provider returned an oversized result.', 502);
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body ?? []) {
    length += chunk.byteLength;
    if (length > maximum) throw new ApiError('upstream', 'The provider returned an oversized result.', 502);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ApiError('upstream', 'The provider returned an unreadable result.', 502);
  }
}

function retryDelay(value, now) {
  const delay = /^\d+$/.test(value ?? '') ? Number(value) : Math.ceil((Date.parse(value) - now) / 1000);
  return Number.isFinite(delay) && delay > 0 ? Math.min(delay, 300) : 60;
}

function createBudgetReservation(env, budgetStore) {
  let sharedStore = budgetStore;
  return async (route, clientIp) => {
    let result;
    try {
      const secret = env.SECURITY_CORE_RATE_KEY || env.ADMIN_SESSION_SECRET;
      if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32 ||
          typeof clientIp !== 'string' || !isIP(clientIp)) throw new Error();
      const caller = createHmac('sha256', secret).update('nortivo:market-edition:caller:v1:').update(clientIp).digest('hex');
      sharedStore ??= createSupabaseStore(env);
      result = await sharedStore.reserveMarketEditionBudget(route, caller);
      if (typeof result?.allowed !== 'boolean' || !Number.isSafeInteger(result.retryAfterMs) ||
          result.retryAfterMs < 0 || result.retryAfterMs > day || result.allowed !== (result.retryAfterMs === 0)) throw new Error();
    } catch {
      throw new ApiError('budget_unavailable', 'The public data source is temporarily unavailable.', 503, { retryAfterSeconds: 15 });
    }
    if (!result.allowed) {
      throw new ApiError('busy', 'The public data source is rate limited.', 429, { retryAfterSeconds: Math.ceil(result.retryAfterMs / 1000) });
    }
  };
}

function createProviders({ env, fetcher, clock, preview }) {
  const gate = new Map();

  function check(provider) {
    const key = env[providers[provider].keyName]?.trim();
    if (preview || !key) throw new ApiError('config', 'The public data source is not configured.', 503);
    if (gate.get(provider) > clock()) throw new ApiError('busy', 'The data source is rate limited.', 429, {
      retryAfterSeconds: Math.ceil((gate.get(provider) - clock()) / 1000),
    });
    return key;
  }

  async function read(provider, path, parameters) {
    const key = check(provider);
    const { root } = providers[provider];
    const url = new URL(path, root);
    for (const [name, value] of Object.entries(parameters)) url.searchParams.set(name, value);
    url.searchParams.set(provider === 'finnhub' ? 'token' : 'apikey', key);
    let response;
    try {
      response = await fetcher(url.href, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(3500),
      });
    } catch {
      throw new ApiError('network', 'The connection to the data source failed.', 502);
    }
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 429) {
        const retryAfterSeconds = retryDelay(response.headers.get('retry-after'), clock());
        gate.set(provider, clock() + retryAfterSeconds * 1000);
        throw new ApiError('busy', 'The data source is rate limited.', 429, { retryAfterSeconds });
      }
      if (response.status === 401 || response.status === 403) {
        throw new ApiError('plan', 'This data is not included in the public provider plan.', 502);
      }
      if (response.status === 404) throw new ApiError('not_found', 'No data was found for that request.', 404);
      throw new ApiError('upstream', 'The data source did not answer.', 502);
    }
    const payload = await readJson(response);
    if (payload?.['Error Message'] || payload?.error) {
      throw new ApiError('upstream', 'The data source returned an error.', 502);
    }
    return payload;
  }
  return { check, read };
}

function createRoutes(provider, clock) {
  const timestamp = () => new Date(clock()).toISOString();
  const finn = (path, query) => provider('finnhub', path, query);
  const fmp = async (path, symbol, extras = {}) => {
    const data = await provider('fmp', path, { symbol, ...extras });
    if (!Array.isArray(data)) throw new ApiError('upstream', 'Unexpected company data format.', 502);
    if (path === 'stock-peers') return data;
    const matches = rows(data).filter(row => matchesTicker(row, symbol));
    if (data.length && !matches.length) throw new ApiError('upstream', 'No matching company data was returned.', 502);
    if (extras.period !== 'annual') return matches;
    const today = isoDay(clock());
    return matches.filter(row => validDay(row.date) && row.date <= today);
  };
  const annual = { period: 'annual', limit: '5' };

  return {
    async quote(t) {
      const data = await finn('quote', { symbol: t });
      const price = numberOf(data?.c);
      if (price == null || price <= 0) throw new ApiError('not_found', 'No quote for that ticker.', 404);
      const time = numberOf(data.t);
      if (!matchesTicker(data, t) || (time > 0 && (!Number.isSafeInteger(time) || time * 1000 > clock() + 5000))) {
        throw new ApiError('upstream', 'The quote has an invalid ticker or observation time.', 502);
      }
      return {
        t, price, change: numberOf(data.d), changePct: numberOf(data.dp), prevClose: numberOf(data.pc),
        time: time > 0 ? time : null, asOf: timestamp(),
      };
    },
    async fundamentals(t) {
      const [
        profileResponse, metricsResponse, ratiosResponse, incomeResponse,
        balanceResponse, cashResponse, annualRatiosResponse, quoteResponse,
      ] = await Promise.all([
        fmp('profile', t), fmp('key-metrics-ttm', t), fmp('ratios-ttm', t), fmp('income-statement', t, annual),
        fmp('balance-sheet-statement', t, annual), fmp('cash-flow-statement', t, annual), fmp('ratios', t, annual), fmp('quote', t),
      ]);
      const profile = first(profileResponse);
      if (!Object.keys(profile).length) throw new ApiError('not_found', 'No company profile for that ticker.', 404);
      const metricsTtm = first(metricsResponse), ratiosTtm = first(ratiosResponse), quote = first(quoteResponse);
      const statements = {
        income: rows(incomeResponse), balance: rows(balanceResponse), cash: rows(cashResponse), ratios: rows(annualRatiosResponse),
      };
      const years = annualStatements(statements);
      const last = years.at(-1) ?? {}, previous = years.at(-2) ?? {};
      const price = numberOf(quote.price, profile.price);
      const dividendPerShare = numberOf(ratiosTtm.dividendPerShareTTM, profile.lastDividend);
      return {
        t,
        profile: {
          name: limitedText(profile.companyName) ?? t,
          exchange: limitedText(profile.exchangeShortName ?? profile.exchange),
          currency: limitedText(profile.currency, 6),
          sector: limitedText(profile.sector),
          industry: limitedText(profile.industry),
          ceo: limitedText(profile.ceo),
          employees: numberOf(profile.fullTimeEmployees),
          city: [limitedText(profile.city), limitedText(profile.state)].filter(Boolean).join(', ') || null,
          ipoDate: validDay(profile.ipoDate) ? profile.ipoDate : null,
          website: siteUrl(profile.website),
          description: limitedText(profile.description, 6000),
          marketCap: numberOf(profile.marketCap, profile.mktCap),
          beta: numberOf(profile.beta),
          lastDividend: numberOf(profile.lastDividend),
        },
        metrics: {
          ...metricsOf(profile, metricsTtm, ratiosTtm, last, previous),
          eps: numberOf(metricsTtm.netIncomePerShareTTM, ratiosTtm.netIncomePerShareTTM),
          high52: numberOf(quote.yearHigh), low52: numberOf(quote.yearLow),
          beta: numberOf(metricsTtm.beta, profile.beta),
          dividendYield: numberOf(percent(ratiosTtm.dividendYieldTTM), ratio(dividendPerShare, price)),
          dividendPerShare,
        },
        years,
        missing: Object.keys(statements).filter(type => !statements[type].length),
        asOf: timestamp(),
      };
    },
    async peers(t) {
      const list = rows(await fmp('stock-peers', t));
      const companies = new Map([[t, {}]]);
      for (const row of list) {
        if (companies.size >= 6) break;
        if (typeof row.symbol === 'string' && ticker.test(row.symbol) && !companies.has(row.symbol)) companies.set(row.symbol, row);
      }
      const peers = await Promise.all([...companies].map(async ([symbol, basic]) => {
        const [profileResult, metricsResult, ratiosResult, incomeResult] = await Promise.allSettled([
          basic.companyName ? [basic] : fmp('profile', symbol),
          fmp('key-metrics-ttm', symbol), fmp('ratios-ttm', symbol), fmp('income-statement', symbol, annual),
        ]);
        const results = [profileResult, metricsResult, ratiosResult, incomeResult];
        if (results.every(result => result.status === 'rejected')) throw profileResult.reason;
        const profile = profileResult.status === 'fulfilled' ? first(profileResult.value) : basic;
        const metrics = metricsResult.status === 'fulfilled' ? first(metricsResult.value) : {};
        const ratios = ratiosResult.status === 'fulfilled' ? first(ratiosResult.value) : {};
        const income = incomeResult.status === 'fulfilled' ? rows(incomeResult.value) : [];
        const [last = {}, previous = {}] = income.filter(row => validDay(row.date)).sort((left, right) => right.date.localeCompare(left.date));
        return {
          t: symbol, name: limitedText(profile.companyName) ?? symbol,
          ...metricsOf(profile, metrics, ratios, last, previous),
        };
      }));
      return { t, peers, asOf: timestamp() };
    },
    async news(t) {
      const now = clock();
      const from = isoDay(now - 7 * day);
      const data = await finn('company-news', { symbol: t, from, to: isoDay(now) });
      const firstSecond = Date.parse(from) / 1000;
      const items = rows(data).slice(0, 100).map(row => ({
        title: limitedText(row.headline, 500), source: limitedText(row.source) ?? 'Finnhub',
        url: siteUrl(row.url), time: numberOf(row.datetime),
      })).filter(row => row.title && row.url && Number.isSafeInteger(row.time) && row.time >= firstSecond && row.time * 1000 <= now)
        .sort((a, b) => b.time - a.time).slice(0, 20);
      return { t, items, asOf: timestamp() };
    },
    async analysts(t) {
      const counters = ['strongBuy', 'buy', 'hold', 'sell', 'strongSell'];
      const data = await finn('stock/recommendation', { symbol: t });
      const today = isoDay(clock());
      const months = rows(data).filter(row => matchesTicker(row, t) && validDay(row.period) && row.period <= today &&
        counters.every(key => Number.isSafeInteger(row[key]) && row[key] >= 0))
        .sort((left, right) => right.period.localeCompare(left.period)).slice(0, 4)
        .map(row => ({ period: row.period, ...Object.fromEntries(counters.map(key => [key, row[key]])) }));
      return { t, months, asOf: timestamp() };
    },
    async search(value) {
      const data = await finn('search', { q: value });
      const results = rows(data?.result).filter(row => row.type === 'Common Stock' || row.type === '')
        .map(row => ({ t: limitedText(row.symbol, 32), name: limitedText(row.description) }))
        .filter(row => row.t && ticker.test(row.t) && row.name).slice(0, 10);
      return { q: value.toLowerCase(), results, asOf: timestamp() };
    },
  };
}

export async function readMarketTape(fetcher, clock) {
  const batch = await readTencentQuoteBatch(MARKET_TAPE_SYMBOLS, { fetcher, clock });
  if (!batch.size) throw new ApiError('upstream', 'The price feed did not return any ticker quotes.', 502);
  const quotes = [...batch.values()].map(({ t, price, changePct, time, asOf, source, currency }) => ({
    t, price, changePct, time, asOf, source, currency,
  }));
  return { quotes };
}

export function createMarketEditionData({
  env = process.env, fetcher = fetch, clock = Date.now, previewOrigin, previewTape, previewFeeds, budgetStore,
} = {}) {
  const port = Number(/^http:\/\/(?:nortivo|korvnt)\.localhost:(\d{4,5})$/.exec(previewOrigin ?? '')?.[1]);
  if (previewOrigin && (!(port >= 1024 && port <= 65535) ||
    env.NETLIFY === 'true' || env.CONTEXT === 'production')) {
    throw new Error('Market edition preview is restricted to the local Nortivo host.');
  }
  const store = createResearchCache(clock);
  const { check, read } = createProviders({ env, fetcher, clock, preview: Boolean(previewOrigin) });
  const routes = createRoutes(read, clock);
  const yahooRoutes = createYahooLiveRoutes({ fetcher, clock });
  const reserveBudget = createBudgetReservation(env, budgetStore);
  const inFlight = new Map();
  const tencentQuote = !previewOrigin && env.NORTIVO_PUBLIC_QUOTE_PROVIDER !== 'finnhub';
  const openEngine = !previewOrigin && env.SEC_USER_AGENT?.trim()
    ? createOpenMarketEngine({ userAgent: env.SEC_USER_AGENT.trim(), fetcher, clock, store })
    : null;

  async function readOkxSnapshot() {
    if (!previewOrigin && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
      try {
        const db = createSupabaseStore(env, fetcher);
        const row = await db.product.get('jobs', OKX_SNAPSHOT_KEY);
        if (row?.value?.summary) return row.value.summary;
      } catch { /* fall back to direct OKX REST poll */ }
    }
    return (await pollOkxLiquidations({ fetcher, clock })).summary;
  }

  return async function handle(event) {
    const headers = {
      ...securityHeaders({ https: !previewOrigin }),
      'Content-Type': 'application/json; charset=utf-8',
      Vary: 'Origin, Sec-Fetch-Site',
    };
    const reply = (statusCode, body) => ({ statusCode, headers, body: statusCode === 204 ? '' : JSON.stringify(body) });
    const fail = (status, code, message, details = {}) => reply(status, { error: { code, message, ...details } });
    let url;
    try { url = new URL(event.rawUrl); }
    catch { return fail(400, 'bad_request', 'Invalid market data request.'); }
    const route = url.pathname.startsWith(endpoint + '/') ? url.pathname.slice(endpoint.length + 1).replace(/\/$/, '') : '';
    const isTape = route === 'tape';
    const isYahoo = YAHOO_LIVE_ROUTES.has(route);
    const isLiq = LIQUIDATION_ROUTES.has(route);
    const korvnt = url.origin === 'https://korvnt.no' || Boolean(previewOrigin && url.hostname === 'korvnt.localhost');
    const allowedHost = previewOrigin ? url.origin === previewOrigin : origins.has(url.origin) || korvnt;
    if (!allowedHost || url.username || url.password || (!isTape && !isYahoo && !isLiq && !Object.hasOwn(routes, route))
        || (isTape && url.pathname !== endpoint + '/tape')
        || (korvnt && (url.pathname !== endpoint + '/news' || event.httpMethod !== 'GET'))) {
      return fail(404, 'not_found', 'No such market data route.');
    }
    const origin = event.headers?.origin ?? event.headers?.Origin;
    const context = event.headers?.['sec-fetch-site'] ?? event.headers?.['Sec-Fetch-Site'];
    if ((origin && origin !== url.origin) || context === 'cross-site' || context === 'same-site') {
      return fail(403, 'bad_request', 'Origin not allowed.');
    }
    if (origin) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Access-Control-Allow-Methods'] = isTape ? 'GET' : 'GET, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'Accept';
    }
    if (event.httpMethod === 'OPTIONS' && origin && !isTape) return reply(204);
    if (event.httpMethod !== 'GET') {
      headers.Allow = isTape ? 'GET' : 'GET, OPTIONS';
      return fail(405, 'bad_request', 'Only GET is allowed.');
    }
    let value = '';
    if (isTape) {
      if (url.search) return fail(400, 'bad_request', 'The price tape does not accept query parameters.');
      if (previewOrigin && !previewFeeds?.tape) {
        if (!previewTape) return fail(503, 'config', 'The local price tape fixture is unavailable.');
        return reply(200, { quotes: previewTape, fixture: true });
      }
    } else if (isYahoo) {
      try {
        value = parseYahooMarketArg(route, url.searchParams);
      } catch (error) {
        const err = error instanceof ApiError ? error : new ApiError('bad_request', 'Invalid market request.', 400);
        return fail(err.status, err.code, err.message);
      }
    } else if (isLiq) {
      if (url.search) return fail(400, 'bad_request', 'Liquidation snapshots do not accept query parameters.');
      value = route;
    } else {
      const name = route === 'search' ? 'q' : 't';
      const parameters = [...url.searchParams];
      if (url.search.length > 256 || parameters.length !== 1 || parameters[0][0] !== name) {
        return fail(400, 'bad_request', name === 'q' ? 'Add ?q= to search.' : 'Add a valid ?t= ticker.');
      }
      const input = parameters[0][1].trim();
      value = name === 'q' ? input.toLowerCase() : input.toUpperCase();
      if (!(name === 'q' ? searchQuery : ticker).test(value)) {
        return fail(400, 'bad_request', name === 'q' ? 'Add a valid search query.' : 'Add a valid ?t= ticker.');
      }
    }

    const ttl = routeTtl[route];
    const cacheKey = route + ':' + value;
    const saved = store.get(cacheKey);
    const success = (body, cache, seconds) => {
      headers['X-Cache'] = cache;
      if (seconds > 0) headers['Cache-Control'] = 'public, max-age=' + Math.min(300, seconds) + ', s-maxage=' + seconds;
      if (!previewOrigin && seconds > 0) headers['Netlify-CDN-Cache-Control'] = `public, durable, s-maxage=${seconds}`;
      return reply(200, body);
    };
    if (saved && saved.ageMs < ttl * 1000) {
      return success(saved.body, 'HIT', Math.max(0, Math.floor(ttl - saved.ageMs / 1000)));
    }
    try {
      if (!inFlight.has(cacheKey)) {
        if (inFlight.size >= 32) throw new ApiError('busy', 'The data source is busy.', 429, { retryAfterSeconds: 30 });
        const producer = (async () => {
          let data;
          if (previewOrigin && previewFeeds?.[route]) {
            store.claim('preview-feeds', { second: 6, minute: 60 });
            data = await previewFeeds[route](value);
          } else if (isTape) {
            if (!tencentQuote) throw new ApiError('config', 'The price tape is unavailable with the configured provider.', 503);
            await reserveBudget('quote', event.clientIp);
            data = await readMarketTape(fetcher, clock);
          } else if (isYahoo) {
            if (!previewOrigin && (budgetStore || env.SECURITY_CORE_RATE_KEY || env.ADMIN_SESSION_SECRET)) {
              await reserveBudget(route === 'find' ? 'search' : 'quote', event.clientIp);
            }
            data = await yahooRoutes[route](value);
          } else if (isLiq) {
            const snap = await readOkxSnapshot();
            if (route === 'cascades') data = { cascades: snap.cascades, updatedAt: snap.updatedAt, source: snap.source };
            else if (route === 'status') data = { connected: true, source: snap.source, updatedAt: snap.updatedAt, since: snap.since };
            else data = { ...snap.windows, since: snap.since, updatedAt: snap.updatedAt, source: snap.source };
          } else if (route === 'quote' && tencentQuote) {
            await reserveBudget(route, event.clientIp);
            try {
              data = await readTencentQuote(value, { fetcher, clock });
            } catch (error) {
              if (!env.NORTIVO_PUBLIC_FINNHUB_API_KEY?.trim()) throw error;
            }
          }
          if (!data) {
            const paidProvider = routeProviders[route];
            const hasPaidKey = Boolean(env[providers[paidProvider].keyName]?.trim());
            if (!hasPaidKey && openEngine && typeof openEngine[route] === 'function') {
              await reserveBudget(route, event.clientIp);
              data = await openEngine[route](value);
            } else {
              check(paidProvider);
              await reserveBudget(route, event.clientIp);
              data = await routes[route](value);
            }
          }
          store.put(cacheKey, route, data, (ttl + Math.min(ttl, 3600)) * 1000, clock());
          return data;
        })().finally(() => inFlight.delete(cacheKey));
        inFlight.set(cacheKey, producer);
      }
      return success(await inFlight.get(cacheKey), 'MISS', ttl);
    } catch (error) {
      if (saved && error?.code !== 'config' && error?.code !== 'plan' && error?.code !== 'not_found') {
        return success({ ...saved.body, stale: true }, 'STALE', 0);
      }
      const upstream = error instanceof ApiError ? error : new ApiError('upstream', 'The data source did not answer.', 502);
      const code = upstream.code === 'rate_limited' ? 'busy' : upstream.code;
      const retryAfter = upstream.details.retryAfterSeconds;
      if (retryAfter) headers['Retry-After'] = String(retryAfter);
      return fail(upstream.status, code, upstream.message, retryAfter ? { retryAfter } : {});
    }
  };
}

const handleProduction = createMarketEditionData();
export const config = {
  path: '/api/market-edition-data/:route',
  rateLimit: { windowLimit: 90, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

export default async function marketEditionData(request, context) {
  const { statusCode, headers, body } = await handleProduction({
    rawUrl: request.url,
    httpMethod: request.method,
    headers: Object.fromEntries(request.headers),
    clientIp: context?.ip,
  });
  return new Response(statusCode === 204 ? null : body, { status: statusCode, headers });
}
