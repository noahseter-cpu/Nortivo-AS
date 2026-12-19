// Official sovereign rates & macro desk powered solely by zero-key government
// and central-bank APIs: NY Fed (EFFR/SOFR), U.S. Treasury Yield Curve XML,
// BLS Public Data API v1 (single batched POST), ECB Deposit Rate, Norges Bank Policy Rate.

const DEFAULT_UA = 'NortivoEngine/1.0 (+https://nortivo.no; support@nortivo.no)';
export const NY_FED_EFFR_URL = 'https://markets.newyorkfed.org/api/rates/unsecured/effr/last/2.json';
export const NY_FED_SOFR_URL = 'https://markets.newyorkfed.org/api/rates/secured/sofr/last/2.json';
export const BLS_BATCH_URL = 'https://api.bls.gov/publicAPI/v1/timeseries/data/';
export const ECB_DEPOSIT_RATE_URL = 'https://data-api.ecb.europa.eu/service/data/FM/B.U2.EUR.4F.KR.DFR.LEV?lastNObservations=2&format=csvdata';
export const NORGES_BANK_POLICY_RATE_URL = 'https://data.norges-bank.no/api/data/IR/B.KPRA.SD.R?format=sdmx-json&lastNObservations=2';

export function treasuryYieldCurveUrl(year = new Date().getUTCFullYear()) {
  const y = Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : new Date().getUTCFullYear();
  return `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value=${y}`;
}

const MACRO_TTL_MS = 6 * 3_600_000; // 6h L1 cache keeps BLS v1 safely under 25 req/day.
const macroCache = new WeakMap();
const macroInFlight = new WeakMap();

const round = (n, d = 2) => {
  if (!Number.isFinite(n)) return null;
  const f = 10 ** d;
  return Math.round(n * f) / f;
};

const TENOR_TAGS = Object.freeze([
  ['1m', 'BC_1MONTH'],
  ['2m', 'BC_2MONTH'],
  ['3m', 'BC_3MONTH'],
  ['6m', 'BC_6MONTH'],
  ['1y', 'BC_1YEAR'],
  ['2y', 'BC_2YEAR'],
  ['3y', 'BC_3YEAR'],
  ['5y', 'BC_5YEAR'],
  ['7y', 'BC_7YEAR'],
  ['10y', 'BC_10YEAR'],
  ['20y', 'BC_20YEAR'],
  ['30y', 'BC_30YEAR'],
]);

export function parseNyFedRate(payload) {
  const rows = Array.isArray(payload?.refRates) ? payload.refRates : [];
  if (!rows.length) return null;
  const latest = rows[0];
  const prev = rows[1] || null;
  const rate = Number(latest?.percentRate);
  if (!Number.isFinite(rate) || !latest?.effectiveDate) return null;
  const previousRate = prev && Number.isFinite(Number(prev.percentRate)) ? Number(prev.percentRate) : null;
  return {
    type: String(latest.type || '').toUpperCase() || null,
    effectiveDate: String(latest.effectiveDate).slice(0, 10),
    rate: round(rate, 2),
    previousRate: previousRate !== null ? round(previousRate, 2) : null,
  };
}

export function parseTreasuryYieldCurveXml(xml) {
  if (typeof xml !== 'string' || !xml.includes('<m:properties>')) return null;
  const start = xml.lastIndexOf('<m:properties>');
  const end = xml.indexOf('</m:properties>', start);
  if (start < 0 || end < 0) return null;
  const block = xml.slice(start, end);
  const dateMatch = /<d:NEW_DATE[^>]*>\s*(\d{4}-\d{2}-\d{2})/i.exec(block);
  const date = dateMatch?.[1] || null;
  if (!date) return null;
  const tenors = {};
  for (const [label, tag] of TENOR_TAGS) {
    const m = new RegExp(`<d:${tag}[^>]*>\\s*([-0-9.]+)\\s*</d:${tag}>`, 'i').exec(block);
    const val = m ? Number(m[1]) : NaN;
    if (Number.isFinite(val)) tenors[label] = round(val, 2);
  }
  if (!Object.keys(tenors).length) return null;
  const y10 = tenors['10y'];
  const y2 = tenors['2y'];
  const y3m = tenors['3m'];
  const spread2s10sBps = Number.isFinite(y10) && Number.isFinite(y2) ? Math.round((y10 - y2) * 100) : null;
  const spread3m10sBps = Number.isFinite(y10) && Number.isFinite(y3m) ? Math.round((y10 - y3m) * 100) : null;
  return {
    date,
    tenors,
    spread2s10sBps,
    spread3m10sBps,
    inverted: spread2s10sBps !== null ? spread2s10sBps < 0 : null,
  };
}

export function parseBlsMacroBatch(payload) {
  if (payload?.status !== 'REQUEST_SUCCEEDED' || !Array.isArray(payload?.Results?.series)) return null;
  const byId = new Map(payload.Results.series.map(s => [s.seriesID, Array.isArray(s.data) ? s.data : []]));

  const cpiRows = (byId.get('CUSR0000SA0') || [])
    .filter(r => /^M(0[1-9]|1[0-2])$/.test(r?.period || '') && Number.isFinite(Number(r?.value)));
  let cpiYoY = null;
  if (cpiRows.length) {
    const latest = cpiRows[0];
    const priorYear = cpiRows.find(r => r.period === latest.period && Number(r.year) === Number(latest.year) - 1);
    const latestVal = Number(latest.value);
    const priorVal = priorYear ? Number(priorYear.value) : NaN;
    if (Number.isFinite(latestVal) && Number.isFinite(priorVal) && priorVal > 0) {
      cpiYoY = {
        value: round((latestVal / priorVal - 1) * 100, 2),
        period: `${latest.year}-${latest.period.slice(1)}`,
        indexValue: round(latestVal, 3),
        unit: '% YoY',
      };
    }
  }

  const unempRows = (byId.get('LNS14000000') || [])
    .filter(r => /^M(0[1-9]|1[0-2])$/.test(r?.period || '') && Number.isFinite(Number(r?.value)));
  const unemploymentRate = unempRows.length ? {
    value: round(Number(unempRows[0].value), 1),
    previousValue: unempRows[1] ? round(Number(unempRows[1].value), 1) : null,
    period: `${unempRows[0].year}-${unempRows[0].period.slice(1)}`,
    unit: '%',
  } : null;

  const nfpRows = (byId.get('CES0000000001') || [])
    .filter(r => /^M(0[1-9]|1[0-2])$/.test(r?.period || '') && Number.isFinite(Number(r?.value)));
  const nonfarmPayrollsChangeK = nfpRows.length >= 2 ? {
    value: Math.round(Number(nfpRows[0].value) - Number(nfpRows[1].value)),
    levelK: Math.round(Number(nfpRows[0].value)),
    period: `${nfpRows[0].year}-${nfpRows[0].period.slice(1)}`,
    unit: 'k',
  } : null;

  if (!cpiYoY && !unemploymentRate && !nonfarmPayrollsChangeK) return null;
  return { cpiYoY, unemploymentRate, nonfarmPayrollsChangeK };
}

export function parseEcbPolicyRateCsv(csv) {
  if (typeof csv !== 'string' || !csv.trim()) return null;
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 2) return null;
  const header = lines[0].split(',');
  const timeIdx = header.indexOf('TIME_PERIOD');
  const obsIdx = header.indexOf('OBS_VALUE');
  if (timeIdx < 0 || obsIdx < 0) return null;
  const parsed = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    const date = cols[timeIdx]?.trim();
    const val = Number(cols[obsIdx]);
    if (date && Number.isFinite(val)) parsed.push({ date, rate: round(val, 2) });
  }
  if (!parsed.length) return null;
  parsed.sort((a, b) => a.date.localeCompare(b.date));
  const latest = parsed.at(-1);
  const prev = parsed.length >= 2 ? parsed.at(-2) : null;
  return {
    effectiveDate: latest.date,
    rate: latest.rate,
    previousRate: prev ? prev.rate : null,
  };
}

export function parseNorgesBankPolicyRate(payload) {
  const obs = payload?.data?.dataSets?.[0]?.series?.['0:0:0:0']?.observations;
  const dates = payload?.data?.structure?.dimensions?.observation?.[0]?.values;
  if (!obs || !Array.isArray(dates) || !dates.length) return null;
  const rows = [];
  for (let i = 0; i < dates.length; i++) {
    const val = Number(obs[String(i)]?.[0]);
    const date = dates[i]?.id;
    if (date && Number.isFinite(val)) rows.push({ date: String(date).slice(0, 10), rate: round(val, 2) });
  }
  if (!rows.length) return null;
  const latest = rows.at(-1);
  const prev = rows.length >= 2 ? rows.at(-2) : null;
  return {
    effectiveDate: latest.date,
    rate: latest.rate,
    previousRate: prev ? prev.rate : null,
  };
}

export function getCachedMacroSnapshot(fetcher = fetch, now = Date.now()) {
  const entry = macroCache.get(fetcher);
  if (entry && now >= entry.at && now - entry.at < MACRO_TTL_MS) return entry.data;
  return null;
}

export async function fetchNortivoMacroSnapshot({
  fetcher = fetch,
  clock = Date.now,
  userAgent = DEFAULT_UA,
  forceRefresh = false,
} = {}) {
  const now = clock();
  if (!forceRefresh) {
    const cached = getCachedMacroSnapshot(fetcher, now);
    if (cached) return cached;
  }
  const existingFlight = macroInFlight.get(fetcher);
  if (existingFlight) return existingFlight;

  const task = (async () => {
    const headers = { 'User-Agent': userAgent, Accept: 'application/json, text/csv, application/xml, */*' };
    const getOpts = () => ({ method: 'GET', headers, redirect: 'error', signal: AbortSignal.timeout(4500) });
    const year = new Date(clock()).getUTCFullYear();

    const settled = await Promise.allSettled([
      fetcher(NY_FED_EFFR_URL, getOpts()).then(r => r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))).then(parseNyFedRate),
      fetcher(NY_FED_SOFR_URL, getOpts()).then(r => r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))).then(parseNyFedRate),
      fetcher(treasuryYieldCurveUrl(year), getOpts()).then(r => r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))).then(parseTreasuryYieldCurveXml),
      fetcher(BLS_BATCH_URL, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ seriesid: ['CUSR0000SA0', 'LNS14000000', 'CES0000000001'] }),
        redirect: 'error',
        signal: AbortSignal.timeout(4500),
      }).then(r => r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))).then(parseBlsMacroBatch),
      fetcher(ECB_DEPOSIT_RATE_URL, getOpts()).then(r => r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))).then(parseEcbPolicyRateCsv),
      fetcher(NORGES_BANK_POLICY_RATE_URL, getOpts()).then(r => r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))).then(parseNorgesBankPolicyRate),
    ]);

    const val = i => settled[i].status === 'fulfilled' ? settled[i].value : null;
    const fedEffr = val(0);
    const fedSofr = val(1);
    const yieldCurve = val(2);
    const usMacro = val(3);
    const ecbDeposit = val(4);
    const norgesBank = val(5);

    const names = ['ny_fed_effr', 'ny_fed_sofr', 'us_treasury_curve', 'bls_macro', 'ecb_deposit', 'norges_bank_rate'];
    const sources = names.filter((_, i) => val(i) !== null);
    const snapshot = {
      asOf: new Date(clock()).toISOString(),
      source: "Nortivo's Engine · Official Sovereign Macro Desk",
      policyRates: { fedEffr, fedSofr, ecbDeposit, norgesBank },
      yieldCurve,
      usMacro,
      sources,
    };
    if (sources.length) {
      macroCache.set(fetcher, { at: clock(), data: snapshot });
    }
    return snapshot;
  })();

  macroInFlight.set(fetcher, task);
  try { return await task; }
  finally { macroInFlight.delete(fetcher); }
}
