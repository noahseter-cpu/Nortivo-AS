import { parseCsv } from '../../services/market-data/providers/ecb.mjs';

const currencies = ['USD', 'NOK', 'GBP'];
const historyLength = 30;
const day = 86_400_000;

export async function fetchFxReferenceRates(transport, now) {
  const today = new Date(now).toISOString().slice(0, 10);
  const currentSince = new Date(Date.parse(today) - 14 * day).toISOString().slice(0, 10);
  const start = new Date(Date.parse(today) - 60 * day).toISOString().slice(0, 10);
  const url = new URL('https://data-api.ecb.europa.eu/service/data/EXR/D.GBP+NOK+USD.EUR.SP00.A');
  url.searchParams.set('format', 'csvdata');
  url.searchParams.set('startPeriod', start);
  url.searchParams.set('endPeriod', today);
  url.searchParams.set('lastNObservations', historyLength);
  const response = await transport.request({
    provider: 'ecb', url: url.href, headers: { Accept: 'text/csv' },
    format: 'text', ttlMs: 3_600_000, maxBytes: 256_000,
  });

  const byCurrency = new Map(currencies.map(currency => [currency, new Map()]));
  for (const row of parseCsv(response.body)) {
    const { CURRENCY: currency, TIME_PERIOD: date } = row;
    if (!byCurrency.has(currency) || row.CURRENCY_DENOM !== 'EUR') continue;
    if ((row.FREQ && row.FREQ !== 'D') || (row.EXR_TYPE && row.EXR_TYPE !== 'SP00') || (row.EXR_SUFFIX && row.EXR_SUFFIX !== 'A')) continue;
    if (row.OBS_STATUS && !['A', 'E', 'P'].includes(row.OBS_STATUS)) continue;
    const timestamp = Date.parse(date);
    if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date || date < start || date > today) continue;
    const rate = Number(row.OBS_VALUE);
    if (!Number.isFinite(rate) || rate <= 0) continue;

    const observations = byCurrency.get(currency);
    const previous = observations.get(date);
    observations.set(date, previous === undefined || previous === rate ? rate : null);
  }

  const series = new Map([...byCurrency].map(([quote, observations]) => {
    const items = [...observations].filter(([, rate]) => rate !== null)
      .sort(([a], [b]) => a.localeCompare(b)).slice(-historyLength)
      .map(([observationDate, rate]) => ({ base: 'EUR', quote, rate, observationDate, isReferenceRate: true, live: false }));
    return [quote, items];
  }));

  const latest = [...series.values()].map(items => items.at(-1))
    .filter(item => item && item.observationDate >= currentSince)
    .map(item => ({ ...item, asOf: item.observationDate, requestedDate: null, inputs: { denominator: 'EUR', EUR: 1, [item.quote]: item.rate } }));
  return { latest, expectedCount: currencies.length, history: series.get('NOK'), retrievedAt: response.fetchedAt };
}
