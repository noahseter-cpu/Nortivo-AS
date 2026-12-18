// OffSeq Cybersecurity (https://mirage.offseq.com/data), CC BY 4.0.
// Report hits by source region, not people, victims, or confirmed compromises.
import { jsonResponse } from '../../services/security-core/src/headers.mjs';

const feed = 'https://mirage.offseq.com/api/intel/top/countries?days=1&limit=100';
const minute = 60_000;
const day = 1440 * minute;
const lifetime = 5 * minute;

// UN M49 geographic groupings https://unstats.un.org/unsd/methodology/m49/overview/
// Central America and the Caribbean roll into North America. Also accept TW and XK.
const groups = {
  EU: 'AD AL AT AX BA BE BG BY CH CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA XK',
  AS: 'AE AF AM AZ BD BH BN BT CN CY GE HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN YE',
  NA: 'AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC VG VI',
  SA: 'AR BO BR BV CL CO EC FK GF GS GY PE PY SR UY VE',
  AF: 'AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW IO KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TF TG TN TZ UG YT ZA ZM ZW',
  OC: 'AS AU CC CK CX FJ FM GU HM KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV UM VU WF WS',
  AN: 'AQ',
};
const regionOf = new Map(Object.entries(groups).flatMap(([region, list]) =>
  list.split(' ').map(code => [code, region])));

export function regionalCounts(data, now) {
  const rows = data?.results;
  if (data?.dimension !== 'countries' || !Array.isArray(rows) || !rows.length || rows.length > 100) {
    throw Error('Invalid regional coverage');
  }
  const regions = { EU: null, AS: null, NA: null, SA: null, AF: null, OC: null, AN: null, OTHER: null };
  const seen = new Set();
  let newest = 0, oldest = Infinity, total = 0;
  for (const { key, hits, last_seen } of rows) {
    if (typeof key !== 'string' || !/^[A-Z]{2}$/.test(key) || seen.has(key)
      || !Number.isSafeInteger(hits) || hits < 0 || !Number.isSafeInteger(total + hits)
      || !Number.isFinite(last_seen)) throw Error('Invalid regional observation');
    seen.add(key);
    const region = regionOf.get(key) ?? 'OTHER';
    regions[region] = (regions[region] ?? 0) + hits;
    total += hits;
    newest = Math.max(newest, last_seen * 1000);
    oldest = Math.min(oldest, last_seen * 1000);
  }
  // Refreshes can lag the observation window. Keep its own last observation time.
  if (newest > now + lifetime || newest < now - day || newest - oldest > day + lifetime) {
    throw Error('Invalid regional observation window');
  }
  return { asOf: new Date(newest).toISOString(), countries: seen.size, regions };
}

export async function fetchRegionalCounts(fetcher = fetch, clock = Date.now) {
  const response = await fetcher(feed, {
    headers: { Accept: 'application/json' },
    credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(4500),
  });
  if (!response.ok || !response.headers.get('content-type')?.startsWith('application/json')) {
    throw Error('Regional statistics unavailable');
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > 96 * 1024) throw Error('Oversized regional response');
    chunks.push(chunk);
  }
  return regionalCounts(JSON.parse(Buffer.concat(chunks).toString('utf8')), clock());
}

export const config = {
  path: '/api/korvnt-regions',
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

export function createKorvntRegions({ fetcher = fetch, clock = Date.now, previewOrigin } = {}) {
  if (previewOrigin && !/^http:\/\/korvnt\.localhost:[0-9]{4,5}$/.test(previewOrigin)) {
    throw Error('Regional fixtures require a KORVNT loopback origin');
  }
  const origin = previewOrigin || 'https://korvnt.no';
  let pending, cached, expires = 0;

  async function refresh() {
    try {
      cached = await fetchRegionalCounts(fetcher, clock);
      // A cached observation may cross the one-day freshness limit before the next poll.
      expires = Math.min(clock() + lifetime, Date.parse(cached.asOf) + day + 1);
    } catch {
      // Throttle failed fetches too. The page has a labelled, dated fallback.
      cached = null;
      expires = clock() + 30_000;
    } finally {
      pending = null;
    }
  }

  return async request => {
    const url = new URL(request.url);
    const source = request.headers.get('origin');
    const site = request.headers.get('sec-fetch-site');
    const https = !previewOrigin;
    if (url.origin !== origin || url.pathname !== config.path || url.search) {
      return jsonResponse(404, null, { https });
    }
    if (request.method !== 'GET') return jsonResponse(405, null, { https, allow: 'GET' });
    if ((source && source !== origin) || (site && !['same-origin', 'none'].includes(site))) {
      return jsonResponse(403, null, { https });
    }
    if (clock() >= expires) await (pending ??= refresh());
    if (!cached) return jsonResponse(503, null, { https, retryAfter: 30 });
    return jsonResponse(200, cached, { https });
  };
}

export default createKorvntRegions();
