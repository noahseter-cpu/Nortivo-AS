import featuredReading from '../../dist/market-edition/assets/palantir-filing-reading.json' with { type: 'json' };
import { researchCompanies } from '../../dist/assets/invest/research-directory.mjs';
import { ApiError } from '../../services/market-data/core.mjs';
import { createSec } from '../../services/market-data/providers/sec.mjs';
import { createTransport } from '../../services/market-data/transport.mjs';
import { securityHeaders } from '../../services/security-core/src/headers.mjs';
import { createResearchCache } from '../research/cache.mjs';
import { scanFiling } from '../research/filing-excerpts.mjs';
import { filedSnapshot } from '../research/filing-snapshots.mjs';
import { createSupabaseStore } from '../terminal/store.mjs';

const endpoint = '/.netlify/functions/filing-analyzer';
const origins = new Set(['https://nortivo.no', 'https://www.nortivo.no']);
const forms = new Set(['10-K', '10-Q', '8-K', '20-F', '40-F', '6-K', '10-K/A', '10-Q/A', 'N-30D', 'N-CSR']);
const cikPattern = /^\d{1,10}$/;
const accessionPattern = /^\d{10}-\d{2}-\d{6}$/;
const source = 'SEC EDGAR';
const day = 86_400_000;
const archiveIssuers = new Map(researchCompanies.map(company => [company.cik, company]));
const getAccession = url => /\/([0-9]{18})\//.exec(url)?.[1].replace(/^(\d{10})(\d{2})(\d{6})$/, '$1-$2-$3');
const unavailable = new Set(['requires_configuration', 'temporarily_unavailable', 'plan_restricted', 'rate_limited', 'invalid_upstream_data', 'invalid_provider_data']);

function archivedFilings(cik, form) {
  if (cik === featuredReading.issuer.cik) {
    const { filing, issuer } = featuredReading;
    return { source, mode: 'archive', issuer: issuer.name, filings: !form || form === filing.form ? [filing] : [] };
  }
  const issuer = archiveIssuers.get(cik);
  if (!issuer) return null;
  const snapshot = filedSnapshot(issuer);
  const filings = snapshot.filings.filter(filing => !form || filing.form === form).map(filing => ({
    ...filing, cik, accession: getAccession(filing.sourceUrl),
  }));
  return { source, mode: 'archive', filings, issuer: issuer.name };
}

function archivedBrief(cik, form, accession) {
  const result = archivedFilings(cik, form);
  const filing = result?.filings.find(item => item.accession === accession);
  if (!filing) return null;
  if (filing.accession === featuredReading.filing.accession) {
    return { source, mode: 'reading', issuer: featuredReading.issuer, filing, reading: featuredReading };
  }
  const { facts, asOf } = filedSnapshot(archiveIssuers.get(cik));
  return {
    source, mode: 'archive', filing, facts: facts.filter(fact => fact.end === asOf)
      .map(({ label, value, unit, end }) => ({ label, value, unit, end })),
  };
}

function publicReply(statusCode, body, seconds = 0, isPreview = false) {
  const headers = {
    ...securityHeaders({ https: !isPreview }),
    'Content-Type': 'application/json; charset=utf-8',
  };
  if (statusCode === 405) headers.Allow = 'GET';
  if (statusCode === 429) headers['Retry-After'] = '2';
  if (seconds && !isPreview) {
    headers['Cache-Control'] = 'public, max-age=' + Math.min(60, seconds);
    headers['Netlify-CDN-Cache-Control'] = 'public, durable, s-maxage=' + seconds;
    headers['Netlify-Vary'] = 'query=action|q|cik|form|accession';
  }
  return { statusCode, headers, body: JSON.stringify(body) };
}

function knownFilingPath(filing, cik, accession) {
  const url = new URL(filing.sourceUrl);
  const directory = '/Archives/edgar/data/' + Number(cik) + '/' + accession.replaceAll('-', '') + '/';
  // The SEC adapter substitutes an accession index if a document is missing.
  // An index links to a filing, but it is never the source document to scan.
  const name = filing.primaryDocument;
  return typeof name === 'string' && name !== accession + '-index.html' &&
    url.origin === 'https://www.sec.gov' && !url.username && !url.password && !url.search && !url.hash &&
    url.pathname === directory + name && /^[A-Za-z0-9_.-]{1,200}\.html?$/i.test(name);
}

export function createFilingAnalyzer({ env = process.env, fetcher = fetch, clock = Date.now, reserve, previewOrigin } = {}) {
  const isPreview = Boolean(previewOrigin);
  if (isPreview && (!/^http:\/\/nortivo\.localhost:\d{4,5}$/.test(previewOrigin) ||
      env.NETLIFY === 'true' || env.CONTEXT === 'production')) throw new Error('Analyzer fixtures require a local review origin.');
  const allowedOrigins = isPreview ? new Set([previewOrigin]) : origins;
  // A public-data preview supplies a local request budget. Never use a remote store in preview.
  const offline = isPreview && !reserve;
  const cache = createResearchCache(clock);
  let sharedStore;
  const transport = createTransport({
    store: cache, clock, timeoutMs: 6_000,
    async fetcher(url, options) {
      if (offline) throw new ApiError('requires_configuration', 'This review uses filed snapshots.', 503);
      let allowed;
      try {
        if (reserve) allowed = await reserve();
        else {
          sharedStore ??= createSupabaseStore(env, fetcher);
          // This one site-wide key limits SEC work across the function fleet.
          allowed = (await sharedStore.consumeRateLimit('filing-analyzer:edgar', 3, 1_000, clock())).allowed;
        }
      } catch { throw new ApiError('temporarily_unavailable', 'The SEC request budget is temporarily unavailable.', 503); }
      if (!allowed) throw new ApiError('rate_limited', 'The SEC request budget is temporarily busy.', 429, { retryAfterSeconds: 2 });
      return fetcher(url, options);
    },
  });
  const sec = createSec({ transport, clock, userAgent: offline ? undefined : env.SEC_USER_AGENT });
  const scans = new Map();
  const reply = (status, value, seconds) => publicReply(status, value, seconds, isPreview);

  async function search(q) {
    try {
      const result = await sec.instruments({ q, limit: 12 });
      return { source, mode: 'live', retrievedAt: result.meta.retrievedAt,
        issuers: result.data.map(({ cik, symbol, name, exchange }) => ({ cik, symbol, name, exchange })) };
    } catch (error) {
      if (!unavailable.has(error.code)) throw error;
      const query = q.toLowerCase();
      const issuers = [...researchCompanies, featuredReading.issuer].filter(company =>
        [company.symbol, company.name, company.cik, String(Number(company.cik))]
          .some(value => value.toLowerCase().includes(query)))
        .map(({ cik, symbol, name, exchange }) => ({ cik, symbol, name, exchange }));
      return { source, mode: 'archive', issuers };
    }
  }

  async function filings(cik, form) {
    try {
      const result = await sec.filings({ cik, ...(form && { form }), limit: 100 });
      return { source, mode: 'live', retrievedAt: result.meta.retrievedAt,
        filings: result.data.filter(filing => forms.has(filing.form) && knownFilingPath(filing, cik, filing.accession)).slice(0, 25) };
    } catch (error) {
      if (unavailable.has(error.code)) {
        const archive = archivedFilings(cik, form);
        if (archive) return archive;
      }
      throw error;
    }
  }

  async function scan(cik, form, accession) {
    const key = 'analyzer:' + cik + ':' + accession + ':' + form;
    const existing = cache.get(key)?.body;
    if (existing) return existing;
    if (scans.has(key)) return scans.get(key);
    if (scans.size >= 8) throw new ApiError('rate_limited', 'Try again shortly.', 429);
    const work = (async () => {
      try {
        const result = await sec.filings({ cik, form, limit: 100 });
        const filing = result.data.find(item => item.accession === accession && item.form === form);
        if (!filing || !knownFilingPath(filing, cik, accession)) {
          const archive = archivedBrief(cik, form, accession);
          if (archive) return archive;
          throw new ApiError('not_found', 'That filing is outside the recent submissions index.', 404);
        }
        const document = await transport.request({
          // Cache the validated reading below, never an empty document or an unparsed response.
          provider: 'sec', url: filing.sourceUrl, format: 'text', ttlMs: 0, maxBytes: 5_500_000,
          headers: { 'User-Agent': env.SEC_USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
        });
        const reading = scanFiling(document.body);
        if (!reading.wordCount) throw new ApiError('invalid_provider_data', 'The document has no readable filing text.', 502);
        const brief = { source, mode: 'live', filing, retrievedAt: document.fetchedAt, ...reading };
        cache.put(key, 'sec', brief, day, clock());
        return brief;
      } catch (error) {
        if (unavailable.has(error.code) || error.code === 'not_found') {
          const archive = archivedBrief(cik, form, accession);
          if (archive) return archive;
        }
        throw error;
      }
    })().finally(() => scans.delete(key));
    scans.set(key, work);
    return work;
  }

  return async function filingAnalyzer(event) {
    let url;
    try { url = new URL(event.rawUrl); } catch { return reply(400, { error: 'invalid_request' }); }
    const origin = event.headers?.origin || event.headers?.Origin;
    const fetchSite = event.headers?.['sec-fetch-site'] || event.headers?.['Sec-Fetch-Site'];
    if (!allowedOrigins.has(url.origin) || url.pathname !== endpoint || url.username || url.password) {
      return reply(404, { error: 'not_found' });
    }
    if ((origin && origin !== url.origin) || ['cross-site', 'same-site'].includes(fetchSite)) {
      return reply(403, { error: 'invalid_origin' });
    }
    if (event.httpMethod !== 'GET') return reply(405, { error: 'method_not_allowed' });
    const action = url.searchParams.get('action');
    const allowed = action === 'search' ? ['action', 'q'] : action === 'filings' ? ['action', 'cik', 'form']
      : action === 'scan' ? ['action', 'cik', 'form', 'accession'] : [];
    if (!allowed.length || url.search.length > 240 || [...url.searchParams.keys()]
      .some(name => !allowed.includes(name) || url.searchParams.getAll(name).length !== 1)) {
      return reply(400, { error: 'invalid_request' });
    }
    try {
      let data;
      if (action === 'search') {
        const q = url.searchParams.get('q')?.trim();
        if (!q || q.length > 60 || !/^[\p{L}\p{N} .&,'-]+$/u.test(q)) return reply(400, { error: 'invalid_query' });
        data = await search(q);
      } else {
        const code = url.searchParams.get('cik') || '';
        const form = url.searchParams.get('form') || '';
        const accession = url.searchParams.get('accession') || '';
        if (!cikPattern.test(code) || Number(code) === 0 || (form && !forms.has(form)) ||
            (action === 'scan' && (!form || !accessionPattern.test(accession)))) return reply(400, { error: 'invalid_request' });
        const cik = code.padStart(10, '0');
        data = action === 'filings' ? await filings(cik, form) : await scan(cik, form, accession);
      }
      const cacheTime = data.mode === 'archive' ? 30 : action === 'scan' ? 3600 : 180;
      return reply(200, data, cacheTime);
    } catch (error) {
      const status = error instanceof ApiError && [400, 404, 429, 503].includes(error.status) ? error.status : 503;
      return reply(status, { error: error instanceof ApiError ? error.code : 'temporarily_unavailable' });
    }
  };
}

export const handler = createFilingAnalyzer();
