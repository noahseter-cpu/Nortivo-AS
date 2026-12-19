import { parseCsv } from '../../services/market-data/providers/ecb.mjs';

const currencies = ['USD', 'NOK', 'GBP'];
const historyLength = 30;
const day = 86_400_000;
export const ECB_90D_XML_URL = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml';
const xmlUrl = ECB_90D_XML_URL;

export function parseEcbLatestUsdRates(xml) {
  if (typeof xml !== 'string' || !xml.includes('<Cube')) return null;
  const dayCubePattern = /<Cube\b[^>]*\btime=["'](\d{4}-\d{2}-\d{2})["'][^>]*>([\s\S]*?)<\/Cube>/gi;
  const rateCubePattern = /<Cube\b([^>]+?)\/?>/gi;
  let latestDate = null;
  let latestRates = null;
  for (const dayMatch of xml.matchAll(dayCubePattern)) {
    const date = dayMatch[1];
    const ts = Date.parse(date);
    if (!Number.isFinite(ts) || new Date(ts).toISOString().slice(0, 10) !== date) continue;
    if (latestDate && date <= latestDate) continue;
    const rates = new Map([['EUR', 1]]);
    for (const rateMatch of dayMatch[2].matchAll(rateCubePattern)) {
      const attrs = rateMatch[1];
      const currency = attrs.match(/\bcurrency=["']([A-Z]{3})["']/i)?.[1]?.toUpperCase();
      const rawRate = attrs.match(/\brate=["']([^"']+)["']/i)?.[1];
      const rate = Number(rawRate);
      if (currency && Number.isFinite(rate) && rate > 0) rates.set(currency, rate);
    }
    if (rates.has('USD')) {
      latestDate = date;
      latestRates = rates;
    }
  }
  if (!latestDate || !latestRates) return null;
  const eurUsd = latestRates.get('USD');
  const toUsd = {};
  for (const [currency, eurPerUnit] of latestRates) {
    toUsd[currency] = currency === 'USD' ? 1 : eurUsd / eurPerUnit;
  }
  return { asOf: latestDate, toUsd };
}

function recordObservation(byCurrency, currency, date, rawRate, start, today) {
  if (!byCurrency.has(currency)) return;
  const timestamp = Date.parse(date);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date || date < start || date > today) return;
  const rate = Number(rawRate);
  if (!Number.isFinite(rate) || rate <= 0) return;

  const observations = byCurrency.get(currency);
  const previous = observations.get(date);
  observations.set(date, previous === undefined || previous === rate ? rate : null);
}

function parseXmlRates(xml, start, today) {
  const byCurrency = new Map(currencies.map(currency => [currency, new Map()]));
  const dayCubePattern = /<Cube\b[^>]*\btime=["']([^"']+)["'][^>]*>([\s\S]*?)<\/Cube>/gi;
  const rateCubePattern = /<Cube\b([^>]+?)\/?>/gi;
  for (const dayMatch of xml.matchAll(dayCubePattern)) {
    const date = dayMatch[1];
    for (const rateMatch of dayMatch[2].matchAll(rateCubePattern)) {
      const attrs = rateMatch[1];
      const currency = attrs.match(/\bcurrency=["']([^"']+)["']/i)?.[1];
      const rate = attrs.match(/\brate=["']([^"']+)["']/i)?.[1];
      if (currency && rate) recordObservation(byCurrency, currency, date, rate, start, today);
    }
  }
  return byCurrency;
}

function parseCsvRates(csv, start, today) {
  const byCurrency = new Map(currencies.map(currency => [currency, new Map()]));
  for (const row of parseCsv(csv)) {
    const { CURRENCY: currency, TIME_PERIOD: date } = row;
    if (!byCurrency.has(currency) || row.CURRENCY_DENOM !== 'EUR') continue;
    if ((row.FREQ && row.FREQ !== 'D') || (row.EXR_TYPE && row.EXR_TYPE !== 'SP00') || (row.EXR_SUFFIX && row.EXR_SUFFIX !== 'A')) continue;
    if (row.OBS_STATUS && !['A', 'E', 'P'].includes(row.OBS_STATUS)) continue;
    recordObservation(byCurrency, currency, date, row.OBS_VALUE, start, today);
  }
  return byCurrency;
}

function buildSeries(byCurrency, currentSince, fetchedAt) {
  const series = new Map([...byCurrency].map(([quote, observations]) => {
    const items = [...observations].filter(([, rate]) => rate !== null)
      .sort(([a], [b]) => a.localeCompare(b)).slice(-historyLength)
      .map(([observationDate, rate]) => ({ base: 'EUR', quote, rate, observationDate, isReferenceRate: true, live: false }));
    return [quote, items];
  }));

  const latest = [...series.values()].map(items => items.at(-1))
    .filter(item => item && item.observationDate >= currentSince)
    .map(item => ({ ...item, asOf: item.observationDate, requestedDate: null, inputs: { denominator: 'EUR', EUR: 1, [item.quote]: item.rate } }));
  return { latest, expectedCount: currencies.length, history: series.get('NOK'), retrievedAt: fetchedAt };
}

export async function fetchFxReferenceRates(transport, now) {
  const today = new Date(now).toISOString().slice(0, 10);
  const currentSince = new Date(Date.parse(today) - 14 * day).toISOString().slice(0, 10);
  const start = new Date(Date.parse(today) - 60 * day).toISOString().slice(0, 10);

  try {
    const xmlResponse = await transport.request({
      provider: 'ecb_xml', url: xmlUrl, headers: { Accept: 'application/xml, text/xml;q=0.9' },
      format: 'text', ttlMs: 3_600_000, maxBytes: 256_000,
    });
    const result = buildSeries(parseXmlRates(xmlResponse.body, start, today), currentSince, xmlResponse.fetchedAt);
    if (result.latest.length > 0 || result.history.length > 0) return result;
  } catch {
    // Fall back to the ECB Data API CSV endpoint if the static 90-day XML feed fails.
  }

  const url = new URL('https://data-api.ecb.europa.eu/service/data/EXR/D.GBP+NOK+USD.EUR.SP00.A');
  url.searchParams.set('format', 'csvdata');
  url.searchParams.set('startPeriod', start);
  url.searchParams.set('endPeriod', today);
  url.searchParams.set('lastNObservations', historyLength);
  const response = await transport.request({
    provider: 'ecb', url: url.href, headers: { Accept: 'text/csv' },
    format: 'text', ttlMs: 3_600_000, maxBytes: 256_000,
  });

  return buildSeries(parseCsvRates(response.body, start, today), currentSince, response.fetchedAt);
}
