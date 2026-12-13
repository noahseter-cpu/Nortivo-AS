import { researchCompanies } from '../../dist/assets/invest/research-directory.mjs';
import { filedSnapshot } from '../research/filing-snapshots.mjs';

// Fiscal comparisons come from one filing. A comparative column cannot
// establish what a trader knew before the filing containing it became public.
const day = 86_400_000;
const metric = (label, value) => ({ label, value });
const signed = n => (n > 0 ? '+' : '') + n.toFixed(1);
const change = (a, b) => signed(100 * (a / b - 1)) + '%';
const integer = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format;

function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return NaN;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(value) ? ms : NaN;
}

// Date-only SEC metadata has no intraday publication time. Admit a filing
// only after the whole filing day in New York has elapsed, even in winter.
function availableAt(filed, period, now) {
  const timestamp = date(filed) + day + 5 * 3_600_000;
  if (!(date(period) < date(filed) && timestamp <= now)) return null;
  return new Date(timestamp).toISOString();
}

function annual(company, now) {
  if (company.type !== 'equity') return null;
  const { filings, facts, sourceUrl } = filedSnapshot(company);
  const filing = filings[0], period = filing.reportDate;
  const available = availableAt(filing.filed, period, now);
  if (!available || filing.form !== '10-K' || filing.sourceUrl !== sourceUrl ||
      !sourceUrl.startsWith('https://www.sec.gov/Archives/edgar/data/' + Number(company.cik) + '/')) return null;

  function fiscalYear(end) {
    const rows = facts.filter(f => f.end === end);
    const start = date(rows[0]?.start), length = (date(end) - start) / day + 1;
    if (!(length >= 360 && length <= 371) || rows.some(f => date(f.start) !== start || f.unit !== 'USD' ||
        f.filed !== filing.filed || f.form !== '10-K' || f.sourceUrl !== sourceUrl || !Number.isFinite(f.value))) return null;
    const byTag = new Map(rows.map(f => [f.tag, f.value]));
    const revenue = byTag.get('Revenues'), income = byTag.get('NetIncomeLoss'), operating = byTag.get('OperatingIncomeLoss');
    if (byTag.size !== rows.length || !(revenue > 0) || income === undefined || operating === undefined) return null;
    return { start, revenue, income, margin: 100 * operating / revenue };
  }

  const current = fiscalYear(period);
  if (!current) return null;
  const previous = fiscalYear(new Date(current.start - day).toISOString().slice(0, 10));
  if (!previous) return null;
  const metrics = [metric('Revenue YoY', change(current.revenue, previous.revenue))];
  if (previous.income > 0) metrics.push(metric('Net income YoY', change(current.income, previous.income)));
  metrics.push(metric('Operating margin', current.margin.toFixed(1) + '%'),
    metric('Margin change YoY', signed(current.margin - previous.margin) + ' pp'));
  return {
    source: 'SEC Form 10-K', url: sourceUrl, availableAt: available, period, metrics,
    note: 'Filed ' + filing.filed + '. Both fiscal years come from this annual report.' +
      (company.symbol === 'TSLA' ? ' Net income is attributable to common stockholders.' : ''),
  };
}

// Bridgewater Associates, LP, CIK 1350694. Selected non-option SH rows only.
// Each filing index links the dated cover and the original information table.
// https://www.sec.gov/Archives/edgar/data/1350694/000135069426000003/0001350694-26-000003-index.html
// https://www.sec.gov/Archives/edgar/data/1350694/000135069426000004/0001350694-26-000004-index.html
// Values are [shares or units, reported USD]. GOOGL uses Class A only.
// A missing row is unknown, never zero. Do not infer transactions from changes.
const reports = [
  { period: '2026-06-30', filed: '2026-08-14', accession: '000135069426000003', rows: {
    AAPL: [364377, 105436129], AMZN: [2025481, 482753142], GOOGL: [1322176, 472506037],
    META: [110083, 62008653], MSFT: [711896, 265551446], NVDA: [3866195, 773586958],
    SPY: [5320308, 3973046405],
  } },
  { period: '2026-09-30', filed: '2026-11-16', accession: '000135069426000004', rows: {
    AAPL: [254821, 84860489], AMZN: [970756, 241863857], GOOGL: [460233, 158356971],
    META: [220004, 159542501], MSFT: [221261, 113484767], NVDA: [2688221, 613935912],
    SPY: [3403317, 2595471644], TSLA: [7220, 2561728],
  } },
];

function institutional(symbol, now) {
  const known = reports.filter(r => availableAt(r.filed, r.period, now));
  const report = known.at(-1);
  if (!report || !Object.hasOwn(report.rows, symbol)) return null;
  const [count, dollars] = report.rows[symbol];
  if (![count, dollars].every(n => Number.isSafeInteger(n) && n > 0)) return null;
  const units = symbol === 'SPY' ? 'Units' : 'Shares';
  const metrics = [metric(units, integer(count)), metric('Reported value', '$' + integer(dollars))];
  const previous = known.at(-2)?.rows[symbol]?.[0];
  if (previous > 0) metrics.push(metric(units + ' QoQ', change(count, previous)));
  const lag = (date(report.filed) - date(report.period)) / day;
  return {
    source: 'Bridgewater Associates, LP · SEC Form 13F-HR',
    url: 'https://www.sec.gov/Archives/edgar/data/1350694/' + report.accession + '/xslForm13F_X02/infotable.xml',
    availableAt: availableAt(report.filed, report.period, now), period: report.period, metrics,
    note: 'Filed ' + report.filed + ', ' + lag + ' days after quarter-end. One manager’s reported long position only. ' +
      (symbol === 'GOOGL' ? 'Class A only. ' : '') + 'Current holdings can differ.',
  };
}

export function bridgewaterPosition(instrumentId,now) {
  const {holdings}=stockFundamentals(instrumentId,now);
  if(!holdings)return null;
  const symbol=instrumentId.split(':')[1];
  const known=reports.filter(r=>availableAt(r.filed,r.period,now));
  const shares=known.at(-1)?.rows[symbol]?.[0],previousShares=known.at(-2)?.rows[symbol]?.[0]??null;
  if(!shares)return null;
  return {manager:'Bridgewater Associates',period:holdings.period,availableAt:holdings.availableAt,
    url:holdings.url,shares,previousShares,changePct:previousShares===null?null:100*(shares/previousShares-1)};
}

export function stockFundamentals(symbol, now) {
  const empty = { filing: null, holdings: null };
  if (typeof symbol !== 'string' || !Number.isSafeInteger(now)) return empty;
  const company = researchCompanies.find(c => {
    const venue = c.exchange === 'Nasdaq' ? 'XNAS' : c.exchange === 'NYSE Arca' ? 'ARCX' : null;
    return c.symbol === symbol || (venue && symbol === venue + ':' + c.symbol + ':USD');
  });
  if (!company) return empty;
  return { filing: annual(company, now), holdings: institutional(company.symbol, now) };
}
