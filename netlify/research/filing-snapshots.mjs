// Selected consolidated results from the linked annual filings, in USD millions.
// Earlier periods are the comparative values reported in that same filing.
const equitySnapshots = {
  AAPL: {
    path: '320193/000032019326000026/aapl-20260926.htm', filed: '2026-11-03',
    periods: [
      ['2025-09-28', '2026-09-26', 478834, 158063, 132175],
      ['2024-09-29', '2025-09-27', 416161, 133050, 112010],
      ['2023-10-01', '2024-09-28', 391035, 123216, 93736],
    ],
  },
  MSFT: {
    path: '789019/000119312526323660/msft-20260630.htm', filed: '2026-07-29',
    periods: [
      ['2025-07-01', '2026-06-30', 331839, 155237, 133749],
      ['2024-07-01', '2025-06-30', 281724, 128528, 101832],
      ['2023-07-01', '2024-06-30', 245122, 109433, 88136],
    ],
  },
  NVDA: {
    path: '1045810/000104581026000021/nvda-20260125.htm', filed: '2026-02-25',
    periods: [
      ['2025-01-27', '2026-01-25', 215938, 130387, 120067],
      ['2024-01-29', '2025-01-26', 130497, 81453, 72880],
      ['2023-01-30', '2024-01-28', 60922, 32972, 29760],
    ],
  },
  AMZN: {
    path: '1018724/000101872426000004/amzn-20251231.htm', filed: '2026-02-06',
    periods: [
      ['2025-01-01', '2025-12-31', 716924, 79975, 77670],
      ['2024-01-01', '2024-12-31', 637959, 68593, 59248],
      ['2023-01-01', '2023-12-31', 574785, 36852, 30425],
    ],
  },
  GOOGL: {
    path: '1652044/000165204426000018/goog-20251231.htm', filed: '2026-02-05',
    periods: [
      ['2025-01-01', '2025-12-31', 402836, 129039, 132170],
      ['2024-01-01', '2024-12-31', 350018, 112390, 100118],
      ['2023-01-01', '2023-12-31', 307394, 84293, 73795],
    ],
  },
  META: {
    path: '1326801/000162828026003942/meta-20251231.htm', filed: '2026-01-29',
    periods: [
      ['2025-01-01', '2025-12-31', 200966, 83276, 60458],
      ['2024-01-01', '2024-12-31', 164501, 69380, 62360],
      ['2023-01-01', '2023-12-31', 134902, 46751, 39098],
    ],
  },
  TSLA: {
    path: '1318605/000162828026003952/tsla-20251231.htm', filed: '2026-01-29',
    earningsLabel: 'Net income attributable to common stockholders',
    periods: [
      ['2025-01-01', '2025-12-31', 94827, 4355, 3794],
      ['2024-01-01', '2024-12-31', 97690, 7076, 7091],
      ['2023-01-01', '2023-12-31', 96773, 8891, 14997],
    ],
  },
};

const secArchives = 'https://www.sec.gov/Archives/edgar/data/';

export function filedSnapshot(company) {
  if (company.type === 'etf') {
    const end = '2026-09-30';
    const sourceUrl = secArchives + '884394/000119312526480231/d149828dn30d.htm';
    const filings = [{ form: 'N-30D', filed: null, reportDate: end, sourceUrl, primaryDocumentDescription: 'Annual shareholder report' }];
    const facts = [
      { tag: 'NetAssets', label: 'Net assets', value: 815962265440, unit: 'USD' },
      { tag: 'NetAssetValuePerUnit', label: 'Net asset value per unit', value: 762.27, unit: 'USD/unit' },
      { tag: 'TotalInvestmentIncome', label: 'Total investment income', value: 8465983049, unit: 'USD', start: '2025-10-01' },
    ].map(fact => ({ start: null, end, filed: null, form: 'N-30D', sourceUrl, ...fact }));
    return { filings, facts, sourceUrl, asOf: end };
  }

  const { path, filed, periods, earningsLabel = 'Net income' } = equitySnapshots[company.symbol];
  const sourceUrl = secArchives + path;
  const reportDate = periods[0][1];
  const filings = [{ form: '10-K', filed, reportDate, sourceUrl, primaryDocumentDescription: 'Annual report' }];
  const facts = periods.flatMap(([start, end, revenue, operations, earnings]) => [
    { tag: 'Revenues', label: 'Revenue', value: revenue * 1_000_000 },
    { tag: 'OperatingIncomeLoss', label: 'Operating income', value: operations * 1_000_000 },
    { tag: 'NetIncomeLoss', label: earningsLabel, value: earnings * 1_000_000 },
  ].map(fact => ({ ...fact, start, end, filed, form: '10-K', unit: 'USD', sourceUrl })));
  return { filings, facts, sourceUrl, asOf: reportDate };
}
