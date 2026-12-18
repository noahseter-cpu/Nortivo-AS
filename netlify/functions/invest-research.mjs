import { researchCompanies } from '../../dist/assets/invest/research-directory.mjs';
import { createPublicFeeds, parseBeaCalendar } from '../../services/market-data/providers/public-feeds.mjs';
import { createSec } from '../../services/market-data/providers/sec.mjs';
import { createTransport } from '../../services/market-data/transport.mjs';
import { securityHeaders } from '../../services/security-core/src/headers.mjs';
import { createResearchCache } from '../research/cache.mjs';
import { filedSnapshot } from '../research/filing-snapshots.mjs';
import { fetchFxReferenceRates } from '../research/fx-reference-rates.mjs';
import { APPLICATION_HOSTS, REVIEW_HOSTS } from '../routing/application-routes.mjs';

const endpoint = '/.netlify/functions/invest-research';
const companyBySymbol = new Map(researchCompanies.map(company => [company.symbol, company]));
const ecbSource = { source: 'ECB statistics', sourceUrl: 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html' };
const blsSource = { source: 'Bureau of Labor Statistics', sourceUrl: 'https://www.bls.gov/schedule/' };
const beaSource = { source: 'Bureau of Economic Analysis', sourceUrl: 'https://www.bea.gov/news/schedule' };
const fedSource = { source: 'Federal Reserve', sourceUrl: 'https://www.federalreserve.gov/newsevents/pressreleases.htm' };
const fundamentalsLabels = {
  Revenues: ['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'SalesRevenueNet'],
  OperatingIncomeLoss: ['OperatingIncomeLoss'],
  NetIncomeLoss: ['NetIncomeLoss'],
};

function panel(source, items = [], settings = {}) {
  return { ...source, items, status: 'available', asOf: null, retrievedAt: null, ...settings };
}

function sourcePanel(source, response, asOf, basis) {
  return panel(source, response.data, { asOf, retrievedAt: response.meta.retrievedAt ?? response.meta.fetchedAt ?? null, basis });
}

function unavailable(source, error) {
  const status = error?.code === 'requires_configuration' ? 'requires_configuration' : 'unavailable';
  const reason = {
    requires_configuration: 'source_configuration',
    rate_limited: 'provider_busy',
    not_found: 'source_no_data',
  }[error?.code] ?? 'source_unavailable';
  return panel(source, [], { status, reason });
}

function compareSnapshot(company) {
  if (company.type === 'etf') return panel({ source: 'SEC EDGAR', sourceUrl: company.sourceUrl }, [], {
    status: 'unavailable', reason: 'no_fund_comparison', basis: 'selected_research_universe',
  });
  const items = researchCompanies.filter(item => item.type === 'equity' && item.symbol !== company.symbol).slice(0, 4).map(item => {
    const { facts, asOf, sourceUrl } = filedSnapshot(item);
    return {
      ...item, sourceUrl, fiscalEnd: asOf, unit: 'USD',
      revenue: facts[0].value, operatingIncome: facts[1].value, netIncome: facts[2].value,
    };
  });
  return panel({ source: 'SEC EDGAR', sourceUrl: 'https://www.sec.gov/edgar/search/' }, items, {
    basis: 'selected_research_universe',
  });
}

function selectedAnnualFacts(facts, today) {
  const selected = new Map();
  for (const fact of facts) {
    if (fact.filed > today || fact.end > fact.filed) continue;
    if (!/^10-K(?:\/A)?$/.test(fact.form) || fact.unit !== 'USD' || !(fact.durationDays >= 350 && fact.durationDays <= 380)) continue;
    const tag = Object.keys(fundamentalsLabels).find(name => fundamentalsLabels[name].includes(fact.tag));
    if (!tag) continue;
    const key = tag + ':' + fact.end;
    if (!selected.has(key)) selected.set(key, { ...fact, tag, reportedTag: fact.tag });
  }
  const periods = [...new Set([...selected.values()].map(fact => fact.end))].sort().reverse().slice(0, 3);
  return periods.flatMap(end => {
    const rows = Object.keys(fundamentalsLabels).map(tag => selected.get(tag + ':' + end)).filter(Boolean);
    // A partial amendment or changed fiscal interval cannot form one comparable annual statement.
    return rows.every(row => row.accession === rows[0].accession && row.start === rows[0].start) ? rows : [];
  });
}

function sampleOverview(now) {
  const iso = offset => new Date(now + offset).toISOString();
  const fixture = { source: 'Local test fixture', sourceUrl: null };
  const observation = { basis: 'synthetic_preview', status: 'fixture' };
  const history = [];
  const rates = [11.36, 11.30, 11.32, 11.28, 11.31, 11.40, 11.39, 11.41, 11.52, 11.48,
    11.42, 11.36, 11.38, 11.46, 11.44, 11.34, 11.40, 11.46, 11.43, 11.41,
    11.52, 11.45, 11.48, 11.56, 11.53, 11.55, 11.62, 11.57, 11.58, 11.60];
  for (let offset = 1; history.length < rates.length; offset++) {
    const date = iso(-offset * 86_400_000).slice(0, 10);
    const weekday = new Date(date).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    history.unshift({ base: 'EUR', quote: 'NOK', rate: rates.at(-history.length - 1), observationDate: date, isReferenceRate: true, live: false });
  }
  const last = history.at(-1);
  return {
    fx: panel(fixture, [
      { base: 'EUR', quote: 'USD', rate: 1.15, observationDate: last.observationDate },
      last,
      { base: 'EUR', quote: 'GBP', rate: 0.87, observationDate: last.observationDate },
    ], { ...observation, asOf: last.observationDate }),
    fxHistory: panel(fixture, history, { ...observation, asOf: last.observationDate }),
    calendar: panel(fixture, [
      { title: 'Sample employment release', time: iso(86_400_000), timeZone: 'UTC', country: 'United States', sourceUrl: null },
      { title: 'Sample consumer prices release', time: iso(259_200_000), timeZone: 'UTC', country: 'United States', sourceUrl: null },
      { title: 'Sample producer prices release', time: iso(432_000_000), timeZone: 'UTC', country: 'United States', sourceUrl: null },
    ], observation),
    news: panel(fixture, [
      { title: 'Sample monetary policy statement', publishedAt: iso(-3_600_000), source: 'Local test fixture', url: null },
      { title: 'Sample central bank research release', publishedAt: iso(-86_400_000), source: 'Local test fixture', url: null },
    ], { ...observation, asOf: iso(-3_600_000) }),
  };
}

function response(statusCode, body, cacheSeconds = 0, staleSeconds = 180) {
  const headers = { ...securityHeaders({ https: true }), 'Content-Type': 'application/json; charset=utf-8' };
  if (statusCode === 405) headers.Allow = 'GET';
  if (cacheSeconds > 0) {
    headers['Cache-Control'] = 'public, max-age=' + Math.min(cacheSeconds, 60);
    headers['Netlify-CDN-Cache-Control'] = 'public, durable, s-maxage=' + cacheSeconds +
      (staleSeconds > 0 ? ', stale-while-revalidate=' + staleSeconds : '');
    headers['Netlify-Vary'] = 'query=symbol';
  }
  return { statusCode, headers, body: JSON.stringify(body) };
}

export function createInvestResearch({ env = process.env, fetcher = fetch, clock = Date.now, fixture = false, previewPort } = {}) {
  const preview = fixture || previewPort !== undefined;
  if (preview && (!Number.isInteger(previewPort) || previewPort < 1024 || previewPort > 65535 || env.CONTEXT === 'production' || env.NETLIFY === 'true')) {
    throw new Error('Research fixtures are restricted to the local preview.');
  }
  const origin = preview ? 'http://' + REVIEW_HOSTS.invest + ':' + previewPort : 'https://' + APPLICATION_HOSTS.invest;
  const transport = createTransport({ store: createResearchCache(clock), clock, fetcher, timeoutMs: 4500 });
  const feeds = createPublicFeeds({ transport, clock });
  const sec = createSec({ transport, clock, userAgent: env.SEC_USER_AGENT });
  const pending = new Map();

  async function fxPanels() {
    try {
      const { latest, expectedCount, history, retrievedAt } = await fetchFxReferenceRates(transport, clock());
      const settings = { retrievedAt, basis: 'daily_reference_rates' };
      return {
        fx: latest.length ? panel(ecbSource, latest, {
          ...settings, asOf: latest.map(item => item.observationDate).sort().at(-1),
          ...(latest.length < expectedCount ? { reason: 'partial_coverage' } : {}),
        }) : unavailable(ecbSource, { code: 'not_found' }),
        fxHistory: history.length >= 2 ? panel(ecbSource, history, {
          ...settings, asOf: history.at(-1).observationDate,
        }) : unavailable(ecbSource, { code: 'not_found' }),
      };
    } catch (error) {
      return { fx: unavailable(ecbSource, error), fxHistory: unavailable(ecbSource, error) };
    }
  }

  async function calendarPanel() {
    const upcoming = events => events.filter(event => Date.parse(event.time) >= clock()).slice(0, 12);
    const basis = 'announced_release_schedule';
    try {
      const result = await feeds.events({ limit: 24 });
      return sourcePanel(blsSource, { ...result, data: upcoming(result.data) }, null, basis);
    } catch (primaryError) {
      // Some networks cannot reach BLS. Keep the alternative publisher explicit.
      try {
        const result = await transport.request({
          provider: 'bea', url: 'https://www.bea.gov/news/schedule/ics/online-calendar-subscription.ics',
          format: 'text', ttlMs: 3_600_000, maxBytes: 4_000_000,
        });
        const start = new Date(clock()).toISOString().slice(0, 10);
        const data = upcoming(parseBeaCalendar(result.body, { start, limit: 24 }));
        return panel(beaSource, data, { basis, retrievedAt: result.fetchedAt });
      } catch {
        return unavailable(blsSource, primaryError);
      }
    }
  }

  async function overview() {
    const [rates, calendar, news] = await Promise.all([
      fxPanels(),
      calendarPanel(),
      feeds.news({ limit: 8 }).then(result => sourcePanel(fedSource, result, result.data[0]?.publishedAt ?? null, 'official_press_releases')).catch(error => unavailable(fedSource, error)),
    ]);
    return { ...rates, calendar, news };
  }

  async function detail(company) {
    const snapshot = filedSnapshot(company);
    const secSource = { source: 'SEC EDGAR', sourceUrl: company.sourceUrl };
    const snapshotSource = { source: 'SEC EDGAR', sourceUrl: snapshot.sourceUrl };
    const archived = { asOf: snapshot.asOf, basis: 'filed_snapshot' };
    let profile = panel(secSource, [{ ...company, tickers: [company.symbol], exchanges: [company.exchange] }], { basis: 'selected_issuer_directory' });
    let filings = panel(snapshotSource, snapshot.filings, archived);
    let fundamentals = panel(snapshotSource, snapshot.facts, archived);
    if (!fixture && env.SEC_USER_AGENT) {
      const [companyResult, filingResult, factsResult] = await Promise.allSettled([
        sec.company({ cik: company.cik }),
        sec.filings({ cik: company.cik, limit: 16 }),
        company.type === 'equity' ? sec.fundamentals({ cik: company.cik, limit: 5000 }) : null,
      ]);
      if (companyResult.status === 'fulfilled') {
        const result = companyResult.value;
        profile = sourcePanel(secSource, { data: [{ ...result.data, website: null }], meta: result.meta }, null, 'issuer_metadata');
      }
      if (filingResult.status === 'fulfilled' && filingResult.value.data.length) {
        const result = filingResult.value;
        filings = sourcePanel(secSource, result, result.data[0].filed, 'recent_submissions');
      }
      if (factsResult.status === 'fulfilled' && factsResult.value) {
        const result = factsResult.value;
        const facts = selectedAnnualFacts(result.data.facts, new Date(clock()).toISOString().slice(0, 10));
        const latestRows = facts.filter(fact => fact.end === facts[0]?.end);
        if (latestRows.length === Object.keys(fundamentalsLabels).length && facts[0].end >= snapshot.asOf) {
          fundamentals = sourcePanel(secSource, { data: facts, meta: result.meta }, facts[0].end, 'reported_annual_facts');
        }
      }
    }
    return {
      profile, filings, fundamentals, peers: compareSnapshot(company),
      price: panel({ source: 'Terminal Pro', sourceUrl: null }, [], { status: 'restricted', reason: 'terminal_data_access' }),
      analysts: panel({ source: null, sourceUrl: null }, [], { status: 'restricted', reason: 'licensed_analyst_data' }),
    };
  }

  async function publicResponse(company) {
    const meta = { mode: fixture ? 'fixture' : 'public', generatedAt: new Date(clock()).toISOString() };
    if (company) return response(200, { ...meta, company, detail: await detail(company) }, fixture ? 0 : 300);

    const data = fixture ? sampleOverview(clock()) : await overview();
    const body = { ...meta, companies: researchCompanies, overview: data };
    if (fixture) return response(200, body);
    if (Object.values(data).some(section => section.status === 'available')) return response(200, body, 180);

    // Absorb repeated reads during an outage while keeping recovery visible
    // within a short cache window.
    return response(200, body, 15, 0);
  }

  return async function handler(event) {
    let url;
    try { url = new URL(event.rawUrl); }
    catch { return response(400, { error: 'invalid_request' }); }
    if (url.origin !== origin || url.pathname !== endpoint || url.username || url.password) {
      return response(404, { error: 'not_found' });
    }
    if (event.httpMethod !== 'GET') return response(405, { error: 'method_not_allowed' });
    if (url.search.length > 40 || [...url.searchParams.keys()].some(key => key !== 'symbol') || url.searchParams.getAll('symbol').length > 1) {
      return response(400, { error: 'invalid_request' });
    }
    const symbol = url.searchParams.get('symbol');
    if (symbol !== null && !/^[A-Z]{1,6}$/.test(symbol)) return response(400, { error: 'invalid_symbol' });
    const company = symbol === null ? null : companyBySymbol.get(symbol);
    if (symbol !== null && !company) return response(404, { error: 'unknown_symbol' });

    // Only the overview and allowlisted symbols can reserve a slot. Concurrent
    // readers share one public document assembly in each warm instance.
    if (!pending.has(symbol)) {
      pending.set(symbol, publicResponse(company).finally(() => pending.delete(symbol)));
    }
    return pending.get(symbol);
  };
}

export const handler = createInvestResearch();
