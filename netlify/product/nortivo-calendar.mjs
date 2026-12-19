import { fail } from '../terminal/security.mjs';
import { clean, safeLink } from './providers-core.mjs';
import { parseBlsCalendar, parseBeaCalendar } from '../../services/market-data/providers/public-feeds.mjs';

export const BLS_CALENDAR_URL = 'https://www.bls.gov/schedule/news_release/bls.ics';
export const BEA_CALENDAR_URL = 'https://www.bea.gov/news/schedule/ics/online-calendar-subscription.ics';
export const FOMC_CALENDAR_URL = 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm';
export const TREASURY_AUCTIONS_URL = 'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/od/upcoming_auctions?sort=-auction_date&page[size]=50';
export const ECB_CALENDAR_URL = 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html';
export const NORGES_BANK_CALENDAR_URL = 'https://www.norges-bank.no/en/news-events/calendar/?tab=calendar&etype=0&p=10';

const DEFAULT_UA = 'NortivoEngine/1.0 (+https://nortivo.no; support@nortivo.no)';
const DAY_MS = 86_400_000;
const MAX_TEXT_BYTES = 2_500_000;

const MONTHS = Object.freeze({
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
});

function pad2(n) { return String(n).padStart(2, '0'); }
function validIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

function zonedToUtcIso(isoDate, hour, minute, timeZone) {
  if (!validIsoDate(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  const target = Date.UTC(y, m - 1, d, hour, minute, 0);
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  let guess = target;
  for (let i = 0; i < 4; i++) {
    const parts = Object.fromEntries(fmt.formatToParts(guess).map(p => [p.type, p.value]));
    const represented = Date.UTC(
      Number(parts.year), Number(parts.month) - 1, Number(parts.day),
      Number(parts.hour), Number(parts.minute), Number(parts.second),
    );
    if (represented === target) return new Date(guess).toISOString();
    guess += target - represented;
  }
  return null;
}

function inRange(isoDate, start, end) {
  if (!validIsoDate(isoDate)) return false;
  if (start && isoDate < start) return false;
  if (end && isoDate > end) return false;
  return true;
}

function decodeHtml(value) {
  return String(value || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:amp|lt|gt|quot|apos|nbsp|#x27|#39);|&#(\d{1,6});/gi, (m, code) => {
      if (code) {
        const n = Number(code);
        return n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
      }
      const lower = m.toLowerCase();
      if (lower === '&amp;') return '&';
      if (lower === '&lt;') return '<';
      if (lower === '&gt;') return '>';
      if (lower === '&quot;') return '"';
      if (lower === '&apos;' || lower === '&#x27;' || lower === '&#39;') return "'";
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

export function classifyMacroImportance(title = '', agency = '') {
  const t = String(title || '').toLowerCase();
  const a = String(agency || '').toLowerCase();
  if (
    /consumer price index|\bcpi\b|employment situation|non[- ]?farm payroll|fomc|federal reserve.*rate decision|interest rate decision|gross domestic product|\bgdp\b|personal income and outlays|\bpce\b/.test(t) ||
    (a.includes('european central bank') && /monetary policy meeting.*day 2|monetary policy decision|press conference/.test(t)) ||
    (a.includes('norges bank') && /policy rate|rate decision|monetary policy/.test(t) && !/speech|seminar|conference|annual address/.test(t))
  ) {
    // Regional / state / county GDP is lower tier than national GDP.
    if (/by state|by county|by metropolitan|metropolitan area|county employment/.test(t)) return 1;
    return 3;
  }
  if (
    /producer price index|\bppi\b|job openings and labor turnover|\bjolts\b|employment cost index|international trade in goods|import and export price|productivity and costs|real earnings|international transactions/.test(t) ||
    (/treasury/.test(a) && /\b(?:2|3|5|7|10|20|30)-year\b|\bnote\b|\bbond\b|\btips\b|\bfrn\b/.test(t))
  ) {
    return 2;
  }
  return 1;
}

function makeEvent({
  id, title, time, estimatedTime = false, country, currency,
  importance, source, sourceUrl, url, reference = null, updatedAt = null,
}) {
  return {
    id: clean(id, 120),
    title: clean(title, 240),
    time,
    estimatedTime: Boolean(estimatedTime),
    country: clean(country, 80),
    currency: clean(currency, 8) || null,
    importance: [1, 2, 3].includes(importance) ? importance : 1,
    unit: null,
    actual: null,
    consensus: null,
    previous: null,
    revised: null,
    reference: reference ? clean(reference, 60) : null,
    updatedAt,
    source: clean(source, 100),
    sourceUrl: safeLink(sourceUrl),
    url: safeLink(url) || safeLink(sourceUrl),
    status: 'scheduled_or_pending',
  };
}

export function parseFomcCalendarHtml(html, { start = null, end = null } = {}) {
  if (typeof html !== 'string' || !html.length) return [];
  const events = new Map();
  const sections = [...html.matchAll(/<a[^>]*>\s*(202\d)\s+FOMC Meetings\s*<\/a>/gi)];
  for (let i = 0; i < sections.length; i++) {
    const year = Number(sections[i][1]);
    const blockStart = sections[i].index;
    const blockEnd = sections[i + 1]?.index ?? html.length;
    const section = html.slice(blockStart, blockEnd);
    const meetings = section.split(/<div\s+class="[^"]*\bfomc-meeting\b/i).slice(1);
    for (const chunk of meetings) {
      const monthRaw = decodeHtml(/fomc-meeting__month[^>]*>([\s\S]*?)<\/div>/i.exec(chunk)?.[1] || '');
      const dateRaw = decodeHtml(/fomc-meeting__date[^>]*>([\s\S]*?)<\/div>/i.exec(chunk)?.[1] || '');
      if (!monthRaw || !dateRaw || /notation vote/i.test(chunk) && !/\d{1,2}\s*-\s*\d{1,2}/.test(dateRaw)) continue;
      const hasSep = dateRaw.includes('*');
      const monthParts = monthRaw.split('/').map(p => MONTHS[p.trim().toLowerCase()]).filter(Boolean);
      const dayMatches = dateRaw.replace(/\*/g, '').match(/\d{1,2}/g);
      if (!monthParts.length || !dayMatches?.length) continue;
      const endMonth = monthParts.length > 1 ? monthParts.at(-1) : monthParts[0];
      const endDay = Number(dayMatches.at(-1));
      if (!endMonth || endDay < 1 || endDay > 31) continue;
      const isoDate = `${year}-${pad2(endMonth)}-${pad2(endDay)}`;
      if (!inRange(isoDate, start, end)) continue;
      const time = zonedToUtcIso(isoDate, 14, 0, 'America/New_York');
      if (!time) continue;
      const stmtHref = /href="(\/newsevents\/pressreleases\/monetary\d{8}a\.htm)"/i.exec(chunk)?.[1];
      const url = stmtHref ? `https://www.federalreserve.gov${stmtHref}` : FOMC_CALENDAR_URL;
      const id = `ntv:fomc:${isoDate}`;
      events.set(id, makeEvent({
        id,
        title: `Federal Reserve FOMC Interest Rate Decision${hasSep ? ' & Economic Projections' : ''}`,
        time,
        estimatedTime: false,
        country: 'United States',
        currency: 'USD',
        importance: 3,
        source: 'Federal Reserve',
        sourceUrl: FOMC_CALENDAR_URL,
        url,
      }));
    }
  }
  return [...events.values()].sort((a, b) => a.time.localeCompare(b.time));
}

export function parseTreasuryAuctions(payload, { start = null, end = null } = {}) {
  const rows = Array.isArray(payload?.data) ? payload.data : [];
  const events = new Map();
  const baseUrl = 'https://fiscaldata.treasury.gov/datasets/upcoming-auctions/';
  for (const row of rows.slice(0, 200)) {
    const auctionDate = row?.auction_date && validIsoDate(row.auction_date) ? row.auction_date : null;
    if (!auctionDate || !inRange(auctionDate, start, end)) continue;
    const secType = clean(row.security_type, 40);
    const secTerm = clean(row.security_term, 40);
    if (!secType) continue;
    const isBill = /bill/i.test(secType);
    const time = zonedToUtcIso(auctionDate, isBill ? 11 : 13, 30, 'America/New_York');
    if (!time) continue;
    const cusip = clean(row.cusip, 20).replace(/[^A-Za-z0-9]/g, '');
    const slug = `${secTerm}-${secType}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const id = `ntv:treasury:${cusip || slug}:${auctionDate}`;
    const title = `U.S. Treasury ${secTerm ? `${secTerm} ` : ''}${secType} Auction${row.reopening === 'Yes' ? ' (Reopening)' : ''}`;
    events.set(id, makeEvent({
      id,
      title,
      time,
      estimatedTime: true,
      country: 'United States',
      currency: 'USD',
      importance: classifyMacroImportance(title, 'U.S. Treasury'),
      source: 'U.S. Treasury',
      sourceUrl: baseUrl,
      url: baseUrl,
      reference: row.offering_amt && row.offering_amt !== 'null' ? `$${row.offering_amt}` : null,
      updatedAt: validIsoDate(row.record_date) ? `${row.record_date}T00:00:00.000Z` : null,
    }));
  }
  return [...events.values()].sort((a, b) => a.time.localeCompare(b.time));
}

export function parseEcbPolicyCalendarHtml(html, { start = null, end = null } = {}) {
  if (typeof html !== 'string' || !html.length) return [];
  const events = new Map();
  for (const match of html.matchAll(/<dt>\s*(\d{2})\/(\d{2})\/(\d{4})\s*<\/dt>\s*<dd>([\s\S]*?)<\/dd>/gi)) {
    const [, dd, mm, yyyy, rawDesc] = match;
    const desc = decodeHtml(rawDesc);
    if (!/monetary policy/i.test(desc)) continue;
    // Skip Day 1 internal meeting when Day 2 carries the rate decision & press conference.
    if (/\(Day 1\)/i.test(desc)) continue;
    const isoDate = `${yyyy}-${mm}-${dd}`;
    if (!inRange(isoDate, start, end)) continue;
    const isDecision = /press conference|\(Day 2\)/i.test(desc);
    const time = zonedToUtcIso(isoDate, isDecision ? 14 : 9, isDecision ? 15 : 0, 'Europe/Berlin');
    if (!time) continue;
    const id = `ntv:ecb:${isoDate}`;
    const title = isDecision
      ? 'ECB Governing Council Monetary Policy Decision & Press Conference'
      : `ECB ${desc.replace(/^Governing Council of the ECB:\s*/i, '')}`;
    events.set(id, makeEvent({
      id,
      title,
      time,
      estimatedTime: !isDecision,
      country: 'Euro Area',
      currency: 'EUR',
      importance: isDecision ? 3 : 1,
      source: 'European Central Bank',
      sourceUrl: ECB_CALENDAR_URL,
      url: ECB_CALENDAR_URL,
    }));
  }
  return [...events.values()].sort((a, b) => a.time.localeCompare(b.time));
}

export function parseNorgesBankPolicyHtml(html, { start = null, end = null } = {}) {
  if (typeof html !== 'string' || !html.length) return [];
  const events = new Map();
  const blocks = html.split(/class="news-hit news-hit--calendar-event"/i).slice(1);
  for (const block of blocks.slice(0, 100)) {
    const linkMatch = /href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(block);
    const timeMatch = /dateTime="([^"]+)"/i.exec(block);
    const tagMatch = /class="news-hit__tag"[^>]*>([\s\S]*?)<\/p>/i.exec(block);
    const title = decodeHtml(linkMatch?.[2] || '');
    const href = linkMatch?.[1] || '';
    const rawTime = (timeMatch?.[1] || '').trim();
    const tag = decodeHtml(tagMatch?.[1] || '');
    if (!title || !rawTime) continue;
    const isoDate = rawTime.slice(0, 10);
    if (!inRange(isoDate, start, end)) continue;
    let time = null;
    const hm = /T(\d{2}):(\d{2})/.exec(rawTime);
    if (/(?:Z|[+-]\d\d:\d\d)$/.test(rawTime) && Number.isFinite(Date.parse(rawTime))) {
      time = new Date(rawTime).toISOString();
    } else if (hm) {
      time = zonedToUtcIso(isoDate, Number(hm[1]), Number(hm[2]), 'Europe/Oslo');
    } else {
      time = zonedToUtcIso(isoDate, 10, 0, 'Europe/Oslo');
    }
    if (!time) continue;
    const isRate = /policy rate|rate decision|monetary policy report|interest rate/i.test(`${title} ${tag}`) && !/speech|address|seminar/i.test(title);
    const url = href.startsWith('/') ? `https://www.norges-bank.no${href}` : href || NORGES_BANK_CALENDAR_URL;
    const id = `ntv:norges:${isoDate}:${clean(title, 40).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    events.set(id, makeEvent({
      id,
      title: clean(title, 200),
      time,
      estimatedTime: false,
      country: 'Norway',
      currency: 'NOK',
      importance: isRate ? 3 : /monetary policy|report|financial stability/i.test(`${title} ${tag}`) ? 2 : 1,
      source: 'Norges Bank',
      sourceUrl: NORGES_BANK_CALENDAR_URL,
      url,
    }));
  }
  return [...events.values()].sort((a, b) => a.time.localeCompare(b.time));
}

function adaptReleaseEvents(rows, prefix) {
  return rows.map(row => makeEvent({
    id: `ntv:${prefix}:${row.id.replace(/^[a-z]+:/, '').slice(0, 96)}`,
    title: row.title,
    time: row.time,
    estimatedTime: Boolean(row.estimated),
    country: row.country || 'United States',
    currency: row.currency || 'USD',
    importance: classifyMacroImportance(row.title, row.source),
    source: row.source,
    sourceUrl: row.sourceUrl,
    url: row.sourceUrl,
    updatedAt: row.updatedAt || null,
  }));
}

async function readBoundedText(response, maxBytes = MAX_TEXT_BYTES) {
  if (!response.ok) {
    try { await response.body?.cancel?.(); } catch {}
    throw new Error(`HTTP ${response.status}`);
  }
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    try { await response.body?.cancel?.(); } catch {}
    throw new Error('Response too large');
  }
  const text = await response.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) throw new Error('Response too large');
  return text;
}

export function enrichCalendarWithMacro(events, macroSnapshot) {
  if (!Array.isArray(events) || !macroSnapshot || typeof macroSnapshot !== 'object') return events;
  const cpi = macroSnapshot.usMacro?.cpiYoY;
  const unemp = macroSnapshot.usMacro?.unemploymentRate;
  const nfp = macroSnapshot.usMacro?.nonfarmPayrollsChangeK;
  const effr = macroSnapshot.policyRates?.fedEffr;
  const ecb = macroSnapshot.policyRates?.ecbDeposit;
  const nb = macroSnapshot.policyRates?.norgesBank;
  return events.map(ev => {
    const t = String(ev.title || '').toLowerCase();
    if (ev.source === 'Bureau of Labor Statistics' && /consumer price index/.test(t) && cpi?.value != null) {
      return { ...ev, previous: `${cpi.value.toFixed(1)}%`, unit: '% YoY', reference: cpi.period || ev.reference };
    }
    if (ev.source === 'Bureau of Labor Statistics' && /employment situation/.test(t) && unemp?.value != null) {
      const nfpStr = nfp?.value != null ? ` / ${nfp.value >= 0 ? '+' : ''}${nfp.value}k` : '';
      return { ...ev, previous: `${unemp.value.toFixed(1)}%${nfpStr}`, unit: nfpStr ? '% / k' : '%', reference: unemp.period || ev.reference };
    }
    if (ev.source === 'Federal Reserve' && /fomc/i.test(t) && effr?.rate != null) {
      return { ...ev, previous: `${effr.rate.toFixed(2)}%`, unit: '%' };
    }
    if (ev.source === 'European Central Bank' && /monetary policy decision/i.test(t) && ecb?.rate != null) {
      return { ...ev, previous: `${ecb.rate.toFixed(2)}%`, unit: '%' };
    }
    if (ev.source === 'Norges Bank' && /policy rate|rate decision|monetary policy/i.test(t) && !/speech|address|seminar/i.test(t) && nb?.rate != null) {
      return { ...ev, previous: `${nb.rate.toFixed(2)}%`, unit: '%' };
    }
    return ev;
  });
}

export async function fetchNortivoCalendar({
  fetcher = fetch,
  clock = Date.now,
  from,
  to,
  userAgent = DEFAULT_UA,
  macroSnapshot = null,
} = {}) {
  const now = clock();
  const start = validIsoDate(from) ? from : new Date(now - DAY_MS).toISOString().slice(0, 10);
  const end = validIsoDate(to) ? to : new Date(now + 21 * DAY_MS).toISOString().slice(0, 10);
  const headers = { 'User-Agent': userAgent, Accept: 'text/calendar, text/html, application/json, */*' };
  const opts = () => ({ method: 'GET', headers, redirect: 'error', signal: AbortSignal.timeout(4500) });

  const tasks = [
    ['bls', async () => adaptReleaseEvents(parseBlsCalendar(await readBoundedText(await fetcher(BLS_CALENDAR_URL, opts())), { start, end, limit: 200 }), 'bls')],
    ['bea', async () => adaptReleaseEvents(parseBeaCalendar(await readBoundedText(await fetcher(BEA_CALENDAR_URL, opts())), { start, end, limit: 200 }), 'bea')],
    ['fomc', async () => parseFomcCalendarHtml(await readBoundedText(await fetcher(FOMC_CALENDAR_URL, opts())), { start, end })],
    ['treasury', async () => {
      const text = await readBoundedText(await fetcher(TREASURY_AUCTIONS_URL, opts()));
      return parseTreasuryAuctions(JSON.parse(text), { start, end });
    }],
    ['ecb', async () => parseEcbPolicyCalendarHtml(await readBoundedText(await fetcher(ECB_CALENDAR_URL, opts())), { start, end })],
    ['norges_bank', async () => parseNorgesBankPolicyHtml(await readBoundedText(await fetcher(NORGES_BANK_CALENDAR_URL, opts())), { start, end })],
  ];

  const settled = await Promise.allSettled(tasks.map(([, run]) => run()));
  const agencies = [];
  const byId = new Map();
  for (let i = 0; i < settled.length; i++) {
    const res = settled[i];
    if (res.status !== 'fulfilled') continue;
    agencies.push(tasks[i][0]);
    for (const ev of res.value) {
      if (!byId.has(ev.id)) byId.set(ev.id, ev);
    }
  }
  if (!agencies.length) {
    fail('PROVIDER_UNAVAILABLE', "Nortivo's Engine calendar sources could not be reached.", 503);
  }
  const rawEvents = [...byId.values()].sort((a, b) => a.time.localeCompare(b.time) || a.id.localeCompare(b.id));
  const events = macroSnapshot ? enrichCalendarWithMacro(rawEvents, macroSnapshot) : rawEvents;
  return {
    events,
    agencies,
    window: { from: start, to: end },
    asOf: new Date(clock()).toISOString(),
  };
}
