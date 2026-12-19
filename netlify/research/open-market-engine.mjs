import { ApiError } from '../../services/market-data/core.mjs';
import { createResearchCache } from './cache.mjs';
import {
  MAJOR_ETFS,
  US_COMPANIES,
  canonicalTicker,
  findPeersForTicker,
  lookupCompanyDirectory,
  sectorFromSic,
} from './company-peers-index.mjs';
import { ECB_90D_XML_URL, parseEcbLatestUsdRates } from './fx-reference-rates.mjs';
import { readTencentExtendedBatch } from './tencent-quote.mjs';

const DAY = 86_400_000;
const TICKER_PATTERN = /^[A-Z][A-Z0-9.-]{0,9}$/;
const ALLOWED_HOSTS = new Set([
  'www.sec.gov',
  'data.sec.gov',
  'qt.gtimg.cn',
  'feeds.finance.yahoo.com',
  'news.google.com',
  'www.ecb.europa.eu',
]);
const SEC_CATALOG_URL = 'https://www.sec.gov/files/company_tickers_exchange.json';

const BRAND_ALIASES = new Map([
  ['google', ['GOOGL', 'GOOG']],
  ['youtube', ['GOOGL']],
  ['waymo', ['GOOGL']],
  ['facebook', ['META']],
  ['instagram', ['META']],
  ['whatsapp', ['META']],
  ['tsmc', ['TSM']],
  ['novo', ['NVO']],
  ['novonordisk', ['NVO']],
  ['ozempic', ['NVO']],
  ['wegovy', ['NVO']],
  ['berkshire', ['BRK-B', 'BRK-A']],
  ['aws', ['AMZN']],
  ['statoil', ['EQNR']],
  ['att', ['T']],
  ['at&t', ['T']],
  ['j&j', ['JNJ']],
  ['p&g', ['PG']],
  ['3m', ['MMM']],
  ['kfc', ['YUM']],
  ['chatgpt', ['MSFT']],
  ['openai', ['MSFT']],
  ['sp500', ['SPY', 'VOO', 'IVV']],
  ['s&p500', ['SPY', 'VOO', 'IVV']],
  ['s&p 500', ['SPY', 'VOO', 'IVV']],
  ['nasdaq100', ['QQQ']],
  ['nasdaq 100', ['QQQ']],
]);

const BRAND_KEYWORDS_BY_TICKER = new Map([
  ['AAPL', ['apple', 'iphone', 'ipad', 'mac', 'macbook', 'tim cook', 'ios']],
  ['GOOGL', ['google', 'alphabet', 'youtube', 'waymo', 'gemini', 'android']],
  ['GOOG', ['google', 'alphabet', 'youtube', 'waymo', 'gemini', 'android']],
  ['META', ['meta', 'facebook', 'instagram', 'whatsapp', 'zuckerberg']],
  ['MSFT', ['microsoft', 'azure', 'windows', 'copilot', 'xbox', 'nadella']],
  ['AMZN', ['amazon', 'aws', 'prime', 'jassy']],
  ['NVDA', ['nvidia', 'geforce', 'blackwell', 'cuda', 'huang']],
  ['TSLA', ['tesla', 'musk', 'cybertruck', 'robotaxi', 'model y', 'model 3']],
  ['BRK.B', ['berkshire', 'buffett', 'hathaway']],
  ['BRK.A', ['berkshire', 'buffett', 'hathaway']],
  ['JPM', ['jpmorgan', 'jp morgan', 'jamie dimon', 'chase']],
  ['O', ['realty income']],
  ['EQNR', ['equinor']],
  ['NVO', ['novo nordisk', 'ozempic', 'wegovy']],
  ['TSM', ['tsmc', 'taiwan semiconductor']],
  ['ASML', ['asml']],
  ['XOM', ['exxon', 'exxonmobil']],
  ['CVX', ['chevron']],
  ['LLY', ['eli lilly', 'lilly', 'mounjaro', 'zepbound']],
  ['RIVN', ['rivian']],
]);

const COMPANY_STOP_WORDS = new Set([
  'inc', 'incorporated', 'corp', 'corporation', 'co', 'company', 'ltd', 'limited',
  'llc', 'lp', 'plc', 'nv', 'sa', 'se', 'ag', 'asa', 'ab', 'holding', 'holdings',
  'group', 'trust', 'fund', 'class', 'new', 'the', 'and', 'for', 'common', 'stock',
  'etf', 'adr', 'ads', 'shares', 'realty', 'international', 'technologies', 'systems',
]);

const PUBLISHER_PRIORITY = new Map([
  ['SEC EDGAR', 100],
  ['Reuters', 95],
  ['Bloomberg', 95],
  ['Wall Street Journal', 92],
  ['Financial Times', 92],
  ['Associated Press', 90],
  ['CNBC', 88],
  ["Barron's", 85],
  ['MarketWatch', 82],
  ['BBC', 80],
  ['Yahoo Finance', 70],
  ['Seeking Alpha', 65],
  ['Investing.com', 64],
  ['Benzinga', 60],
  ['TIKR', 58],
  ["Investor's Business Daily", 75],
  ['TheStreet', 55],
  ['The Motley Fool', 52],
  ['24/7 Wall St.', 45],
]);

const SEC_8K_ITEMS = new Map([
  ['1.01', 'Material Definitive Agreement'],
  ['1.02', 'Termination of Material Agreement'],
  ['1.03', 'Bankruptcy or Receivership'],
  ['1.05', 'Material Cybersecurity Incident'],
  ['2.01', 'Acquisition or Disposition of Assets'],
  ['2.02', 'Results of Operations and Financial Condition'],
  ['2.03', 'Direct Financial Obligation'],
  ['2.04', 'Triggering Events Accelerating Obligation'],
  ['2.05', 'Exit or Disposal Activities'],
  ['2.06', 'Material Impairments'],
  ['3.01', 'Notice of Delisting or Listing Failure'],
  ['3.02', 'Unregistered Sales of Equity Securities'],
  ['3.03', 'Material Modification to Rights of Security Holders'],
  ['4.01', 'Changes in Certifying Accountant'],
  ['4.02', 'Non-Reliance on Previously Issued Financials'],
  ['5.01', 'Changes in Control of Registrant'],
  ['5.02', 'Departure or Election of Directors or Officers'],
  ['5.03', 'Amendments to Articles or Bylaws'],
  ['5.07', 'Submission of Matters to Shareholder Vote'],
  ['7.01', 'Regulation FD Disclosure'],
  ['8.01', 'Other Events'],
  ['9.01', 'Financial Statements and Exhibits'],
]);

const SEC_FORM_LABELS = new Map([
  ['10-K', 'Annual Report (Form 10-K)'],
  ['10-K/A', 'Amended Annual Report (Form 10-K/A)'],
  ['10-Q', 'Quarterly Report (Form 10-Q)'],
  ['10-Q/A', 'Amended Quarterly Report (Form 10-Q/A)'],
  ['20-F', 'Foreign Annual Report (Form 20-F)'],
  ['20-F/A', 'Amended Foreign Annual Report (Form 20-F/A)'],
  ['6-K', 'Foreign Current Report (Form 6-K)'],
  ['S-1', 'Registration Statement (Form S-1)'],
  ['S-3', 'Shelf Registration Statement (Form S-3)'],
  ['DEF 14A', 'Proxy Statement (DEF 14A)'],
  ['SC 13D', 'Beneficial Ownership Report (SC 13D)'],
  ['SC 13D/A', 'Amended Beneficial Ownership Report (SC 13D/A)'],
  ['SC 13G', 'Passive Ownership Report (SC 13G)'],
  ['SC 13G/A', 'Amended Passive Ownership Report (SC 13G/A)'],
  ['4', 'Insider Ownership Filing (Form 4)'],
  ['4/A', 'Amended Insider Ownership Filing (Form 4/A)'],
  ['144', 'Proposed Sale of Securities (Form 144)'],
]);

const PUBLISHER_MAP = new Map([
  ['reuters.com', 'Reuters'],
  ['bloomberg.com', 'Bloomberg'],
  ['cnbc.com', 'CNBC'],
  ['wsj.com', 'Wall Street Journal'],
  ['ft.com', 'Financial Times'],
  ['marketwatch.com', 'MarketWatch'],
  ['barrons.com', "Barron's"],
  ['247wallst.com', '24/7 Wall St.'],
  ['fool.com', 'The Motley Fool'],
  ['finance.yahoo.com', 'Yahoo Finance'],
  ['yahoo.com', 'Yahoo Finance'],
  ['investing.com', 'Investing.com'],
  ['seekingalpha.com', 'Seeking Alpha'],
  ['benzinga.com', 'Benzinga'],
  ['zacks.com', 'Zacks'],
  ['tipranks.com', 'TipRanks'],
  ['tikr.com', 'TIKR'],
  ['investors.com', "Investor's Business Daily"],
  ['thestreet.com', 'TheStreet'],
  ['apnews.com', 'Associated Press'],
  ['cnn.com', 'CNN'],
  ['bbc.com', 'BBC'],
  ['techcrunch.com', 'TechCrunch'],
  ['theverge.com', 'The Verge'],
]);

const XBRL_TAGS = {
  revenue: [
    'RevenueFromContractWithCustomerExcludingAssessedTax',
    'Revenues',
    'RevenueFromContractWithCustomerIncludingAssessedTax',
    'SalesRevenueNet',
    'SalesRevenueGoodsNet',
    'TotalRevenuesAndOtherIncome',
    'InterestAndDividendIncomeOperating',
    'InterestIncomeExpenseNet',
    'RealEstateRevenueNet',
    'Revenue',
  ],
  costOfRevenue: [
    'CostOfGoodsAndServicesSold',
    'CostOfRevenue',
    'CostOfGoodsAndServiceExcludingDepreciationDepletionAndAmortization',
    'CostOfGoodsSold',
    'CostOfSales',
  ],
  costsAndExpenses: ['CostsAndExpenses', 'OperatingExpenses'],
  grossProfit: ['GrossProfit'],
  operatingIncome: [
    'OperatingIncomeLoss',
    'ProfitLossFromOperatingActivities',
    'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest',
    'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments',
  ],
  da: [
    'DepreciationDepletionAndAmortization',
    'DepreciationAndAmortization',
    'DepreciationAndAmortizationInContinuingOperations',
    'DepreciationDepletionAndAmortizationProduction',
    'DepreciationAmortisationAndImpairmentLossReversalOfImpairmentLossRecognisedInProfitOrLoss',
    'DepreciationAmortizationAndAccretionNet',
    'Depreciation',
    'DepreciationAndAmortisationExpense',
  ],
  netIncome: [
    'NetIncomeLoss',
    'ProfitLoss',
    'NetIncomeLossAvailableToCommonStockholdersBasic',
  ],
  eps: [
    'EarningsPerShareDiluted',
    'DilutedEarningsLossPerShare',
    'EarningsPerShareBasic',
  ],
  cashEq: [
    'CashAndCashEquivalentsAtCarryingValue',
    'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents',
    'CashAndDueFromBanks',
    'CashAndCashEquivalents',
  ],
  stInv: [
    'MarketableSecuritiesCurrent',
    'ShortTermInvestments',
    'AvailableForSaleSecuritiesDebtSecuritiesCurrent',
    'OtherShortTermInvestments',
  ],
  cashCombined: ['CashCashEquivalentsAndShortTermInvestments'],
  stDebt: [
    'ShortTermBorrowings',
    'ShorttermBorrowings',
    'DebtCurrent',
    'LongTermDebtCurrent',
    'CurrentPortionOfLongtermBorrowings',
    'OtherShortTermBorrowings',
    'CommercialPaper',
    'ShortTermDebtAndCurrentPortionOfLongTermDebt',
    'CurrentLeaseLiabilities',
    'OperatingLeaseLiabilityCurrent',
  ],
  ltDebt: [
    'LongTermDebtNoncurrent',
    'LongTermDebt',
    'LongtermBorrowings',
    'LongTermDebtAndCapitalLeaseObligations',
    'SecuredLongTermDebt',
    'SubordinatedDebt',
    'NotesPayable',
    'UnsecuredDebt',
    'LongTermNotesPayable',
    'NoncurrentLeaseLiabilities',
    'OperatingLeaseLiabilityNoncurrent',
  ],
  totalDebt: [
    'DebtLongtermAndShorttermCombinedAmount',
    'DebtAndCapitalLeaseObligations',
    'LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities',
    'LongTermDebtAndCapitalLeaseObligations',
    'Borrowings',
    'LeaseLiabilities',
    'OperatingLeaseLiability',
  ],
  currentAssets: ['AssetsCurrent', 'CurrentAssets'],
  currentLiabilities: ['LiabilitiesCurrent', 'CurrentLiabilities'],
  totalLiabilities: ['Liabilities'],
  retainedEarnings: ['RetainedEarningsAccumulatedDeficit', 'RetainedEarnings'],
  interestExpense: [
    'InterestExpense',
    'InterestExpenseDebt',
    'InterestExpenseNonoperating',
    'FinanceCosts',
    'InterestExpenseOnBorrowings',
  ],
  taxExpense: ['IncomeTaxExpenseBenefit', 'IncomeTaxExpenseContinuingOperations'],
  pretaxIncome: [
    'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest',
    'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments',
    'ProfitLossBeforeTax',
  ],
  equity: [
    'StockholdersEquity',
    'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest',
    'Equity',
  ],
  assets: ['Assets'],
  ocf: [
    'NetCashProvidedByUsedInOperatingActivities',
    'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations',
    'CashFlowsFromUsedInOperatingActivities',
  ],
  capex: [
    'PaymentsToAcquirePropertyPlantAndEquipment',
    'PaymentsToAcquireOtherPropertyPlantAndEquipment',
    'PaymentsToAcquirePropertyPlantAndEquipmentAndIntangibleAssets',
    'PaymentsToAcquireProductiveAssets',
    'PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities',
    'CapitalExpendituresIncurredButNotYetPaid',
    'PaymentsToAcquireCommercialRealEstate',
    'RealEstateImprovements',
  ],
  dividends: [
    'PaymentsOfDividendsCommonStock',
    'PaymentsOfDividends',
    'DividendsPaid',
    'PaymentsOfOrdinaryDividends',
  ],
  buybacks: [
    'PaymentsForRepurchaseOfCommonStock',
    'PaymentsForRepurchaseOfEquity',
  ],
  shares: [
    'CommonStockSharesOutstanding',
    'EntityCommonStockSharesOutstanding',
    'WeightedAverageNumberOfDilutedSharesOutstanding',
  ],
  dilutedShares: [
    'WeightedAverageNumberOfDilutedSharesOutstanding',
    'DilutedWeightedAverageNumberOfShares',
    'WeightedAverageNumberOfSharesOutstandingBasic',
  ],
};

const isoDay = value => new Date(value).toISOString().slice(0, 10);
const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && isoDay(value) === value;
const ratio = (num, den) => (num != null && den != null && den !== 0) ? (num / den) * 100 : null;
const growth = (curr, prev) => (curr != null && prev != null && prev > 0) ? ((curr / prev) - 1) * 100 : null;
const finiteOrNull = value => (typeof value === 'number' && Number.isFinite(value)) ? value : null;
const normalizeCompact = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

function decodeXmlEntities(text) {
  if (!text) return '';
  return String(text)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
}

function cleanNewsUrl(raw) {
  try {
    const url = new URL(decodeXmlEntities(raw));
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username || url.password) return null;
    for (const key of ['.tsrc', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']) {
      url.searchParams.delete(key);
    }
    return url.href;
  } catch {
    return null;
  }
}

function inferPublisher(urlHref, explicitSource = '', defaultSource = '') {
  const cleanSource = decodeXmlEntities(explicitSource).slice(0, 80);
  if (cleanSource && !/^https?:\/\//i.test(cleanSource)) return cleanSource;
  try {
    const host = new URL(urlHref).hostname.toLowerCase().replace(/^www\./, '');
    if (PUBLISHER_MAP.has(host)) return PUBLISHER_MAP.get(host);
    for (const [domain, label] of PUBLISHER_MAP) {
      if (host.endsWith('.' + domain)) return label;
    }
    if (defaultSource) return defaultSource;
    return host.split('.').slice(0, -1).join('.') || host;
  } catch {
    return defaultSource || 'Market news';
  }
}

function titleCase(text) {
  if (!text || typeof text !== 'string') return null;
  return text.toLowerCase().replace(/\b([a-z])/g, (_, ch) => ch.toUpperCase())
    .replace(/\b(Inc|Corp|Co|Ltd|Llc|Lp|Plc|Nv|Sa|Se|Ag)\b\.?/gi, m => m.toUpperCase().replace('INC', 'Inc').replace('CORP', 'Corp').replace('LTD', 'Ltd').replace('CO', 'Co'));
}

function safeWebsite(value) {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : 'https://' + trimmed;
    const url = new URL(normalized);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

function significantWords(title) {
  return new Set(
    String(title || '').toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 3 && !COMPANY_STOP_WORDS.has(w)),
  );
}

function jaccardSimilarity(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let shared = 0;
  for (const w of setA) if (setB.has(w)) shared++;
  return shared / (setA.size + setB.size - shared);
}

function buildRelevanceKeywords(symbol, companyName) {
  const canon = canonicalTicker(symbol);
  const keywords = new Set(BRAND_KEYWORDS_BY_TICKER.get(canon) ?? BRAND_KEYWORDS_BY_TICKER.get(symbol) ?? []);
  const nameWords = String(companyName || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
    .filter(w => w.length >= 3 && !COMPANY_STOP_WORDS.has(w));
  if (nameWords.length) keywords.add(nameWords[0]);
  if (nameWords.length >= 2) keywords.add(nameWords.slice(0, 2).join(' '));
  return [...keywords];
}

function isDirectNewsItem(item, symbol, keywords) {
  if (item.category === 'filing') return true;
  const lower = String(item.title || '').toLowerCase();
  const symLower = symbol.toLowerCase();
  const symEscaped = symLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (symLower.length >= 2 && new RegExp(`\\b${symEscaped}\\b`).test(lower)) return true;
  const symAlt = symLower.replace(/[.-]/g, '');
  if (symAlt !== symLower && symAlt.length >= 3 && new RegExp(`\\b${symAlt}\\b`).test(lower)) return true;
  for (const kw of keywords) {
    if (kw.includes(' ')) {
      if (lower.includes(kw)) return true;
    } else if (kw.length >= 3 && new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lower)) {
      return true;
    }
  }
  return false;
}

export function decodeSec8kHeadline(symbol, form, itemsRaw, description) {
  const upperForm = String(form || '').trim().toUpperCase();
  if (upperForm === '8-K' || upperForm === '8-K/A') {
    const rawItems = Array.isArray(itemsRaw)
      ? itemsRaw
      : typeof itemsRaw === 'string' && itemsRaw.trim()
        ? itemsRaw.split(/[,\s]+/)
        : [];
    const labels = [...new Set(rawItems
      .map(item => String(item).trim())
      .filter(code => SEC_8K_ITEMS.has(code) && code !== '9.01')
      .map(code => SEC_8K_ITEMS.get(code)))];
    const prefix = upperForm === '8-K/A' ? `${symbol} Form 8-K/A` : `${symbol} Form 8-K`;
    if (labels.length) return `${prefix}: ${labels.slice(0, 2).join('; ')}`;
    return `${prefix}: Current Report`;
  }
  const label = SEC_FORM_LABELS.get(upperForm);
  if (label) return `${symbol} · ${label}`;
  const cleanDesc = typeof description === 'string' && description.trim() ? `: ${description.trim().slice(0, 80)}` : '';
  return `${symbol} · SEC Form ${upperForm}${cleanDesc}`;
}

export function parseFinancialNewsRss(xml, { now, maxAgeMs = 7 * DAY, defaultSource = '' } = {}) {
  if (typeof xml !== 'string' || !xml.includes('<item')) return [];
  const earliest = now - maxAgeMs;
  const latest = now + 60_000;
  const items = [];
  for (const match of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const block = match[1];
    const rawTitle = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1];
    const rawLink = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i)?.[1];
    const rawPubDate = block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1];
    const rawSource = block.match(/<source\b[^>]*>([\s\S]*?)<\/source>/i)?.[1];
    if (!rawTitle || !rawLink || !rawPubDate) continue;
    const url = cleanNewsUrl(rawLink);
    if (!url) continue;
    const ms = Date.parse(decodeXmlEntities(rawPubDate));
    if (!Number.isFinite(ms) || ms < earliest || ms > latest) continue;
    let title = decodeXmlEntities(rawTitle).replace(/\s+/g, ' ').slice(0, 500);
    const source = inferPublisher(url, rawSource || '', defaultSource);
    if (rawSource) {
      const suffix = ' - ' + decodeXmlEntities(rawSource);
      if (suffix.length > 3 && title.endsWith(suffix)) {
        title = title.slice(0, -suffix.length).trim();
      }
    }
    if (!title) continue;
    items.push({ title, source, url, time: Math.floor(ms / 1000), category: 'headline' });
  }
  return items;
}

function durationDaysOf(row) {
  if (!row.start || !row.end) return null;
  const diff = Date.parse(row.end) - Date.parse(row.start);
  return Number.isFinite(diff) && diff >= 0 ? Math.round(diff / DAY) + 1 : null;
}

function selectBestFact(existing, candidate) {
  if (!existing) return candidate;
  if (candidate.priority < existing.priority) return candidate;
  if (candidate.priority > existing.priority) return existing;
  if (candidate.filed !== existing.filed) return candidate.filed > existing.filed ? candidate : existing;
  return String(candidate.accn || '') > String(existing.accn || '') ? candidate : existing;
}

function detectPrimaryCurrency(facts, today) {
  for (const conceptKey of ['revenue', 'assets', 'netIncome']) {
    const tagList = XBRL_TAGS[conceptKey];
    for (const taxonomy of ['us-gaap', 'ifrs-full']) {
      const bucket = facts?.[taxonomy];
      if (!bucket || typeof bucket !== 'object') continue;
      for (const tag of tagList) {
        const units = bucket[tag]?.units;
        if (!units || typeof units !== 'object') continue;
        const currencyKeys = Object.keys(units).filter(u => /^[A-Z]{3}$/.test(u));
        if (!currencyKeys.length) continue;
        // Prefer the currency with the most recent valid filing; if tied, prefer USD then first.
        let bestCur = null;
        let bestFiled = '';
        for (const cur of currencyKeys) {
          const rows = units[cur];
          if (!Array.isArray(rows)) continue;
          for (const row of rows) {
            if (typeof row?.val !== 'number' || !validDay(row.filed) || row.filed > today) continue;
            if (!/^(?:10-K|20-F|40-F|10-Q|6-K)(?:\/A)?$/i.test(row.form || '')) continue;
            if (row.filed > bestFiled || (row.filed === bestFiled && cur === 'USD')) {
              bestFiled = row.filed;
              bestCur = cur.toUpperCase();
            }
          }
        }
        if (bestCur) return { currency: bestCur, accountingStandard: taxonomy };
      }
    }
  }
  return { currency: 'USD', accountingStandard: null };
}

function collectConceptObservations(facts, tagList, { mode, today, isPerShare = false, isShares = false, preferredCurrency = null }) {
  const annual = new Map();
  const ytd = new Map();
  const quarterly = new Map();
  const instant = new Map();
  let detectedCurrency = null;
  let accountingStandard = null;
  let latestFilingDate = null;

  const taxonomies = isShares ? ['dei', 'us-gaap', 'ifrs-full'] : ['us-gaap', 'ifrs-full'];
  for (const taxonomy of taxonomies) {
    const bucket = facts?.[taxonomy];
    if (!bucket || typeof bucket !== 'object') continue;
    for (let priority = 0; priority < tagList.length; priority++) {
      const tag = tagList[priority];
      const units = bucket[tag]?.units;
      if (!units || typeof units !== 'object') continue;
      const unitKeys = Object.keys(units).filter(u => {
        if (isShares) return /^shares$/i.test(u);
        if (isPerShare) return /^[A-Z]{3}\/shares$/i.test(u);
        return /^[A-Z]{3}$/.test(u);
      });
      if (!unitKeys.length) continue;
      let unitKey = null;
      if (!isShares && preferredCurrency) {
        const expected = isPerShare ? `${preferredCurrency}/shares` : preferredCurrency;
        unitKey = unitKeys.find(u => u.toUpperCase() === expected.toUpperCase()) ?? null;
        // Skip secondary currency units when preferred currency is pinned.
        if (!unitKey) continue;
      } else {
        unitKey = unitKeys[0];
      }
      if (!Array.isArray(units[unitKey])) continue;
      if (!detectedCurrency && !isShares) detectedCurrency = unitKey.split('/')[0].toUpperCase();
      if (!accountingStandard && taxonomy !== 'dei') accountingStandard = taxonomy;

      for (const row of units[unitKey]) {
        if (typeof row?.val !== 'number' || !Number.isFinite(row.val)) continue;
        if (!validDay(row.end) || !validDay(row.filed)) continue;
        if (row.filed > today || row.end > today) continue;
        const form = String(row.form || '').trim().toUpperCase();
        const isAnnualForm = /^(?:10-K|20-F|40-F)(?:\/A)?$/.test(form);
        const isInterimForm = /^(?:10-Q|6-K)(?:\/A)?$/.test(form);
        if (!isAnnualForm && !isInterimForm) continue;
        if (!latestFilingDate || row.filed > latestFilingDate) latestFilingDate = row.filed;

        const entry = {
          val: row.val,
          start: validDay(row.start) ? row.start : null,
          end: row.end,
          filed: row.filed,
          accn: row.accn || '',
          form,
          fy: Number.isInteger(row.fy) ? row.fy : null,
          fp: typeof row.fp === 'string' ? row.fp : null,
          priority,
          days: durationDaysOf(row),
          unit: unitKey.split('/')[0].toUpperCase(),
        };

        if (mode === 'instant') {
          if (entry.start) continue;
          instant.set(entry.end, selectBestFact(instant.get(entry.end), entry));
          continue;
        }

        if (!entry.start || entry.days === null) continue;
        if (isAnnualForm && entry.days >= 330 && entry.days <= 395) {
          annual.set(entry.end, selectBestFact(annual.get(entry.end), entry));
        } else if (isInterimForm && entry.days >= 70 && entry.days <= 115) {
          quarterly.set(entry.end, selectBestFact(quarterly.get(entry.end), entry));
        } else if (isInterimForm && entry.days >= 150 && entry.days <= 295) {
          ytd.set(entry.end, selectBestFact(ytd.get(entry.end), entry));
        }
      }
    }
  }

  return { annual, ytd, quarterly, instant, currency: detectedCurrency, accountingStandard, latestFilingDate };
}

function matchInstantNear(instantMap, targetEnd) {
  if (!instantMap.size) return null;
  if (instantMap.has(targetEnd)) return instantMap.get(targetEnd).val;
  const targetMs = Date.parse(targetEnd);
  let best = null;
  let bestDiff = Infinity;
  for (const [end, entry] of instantMap) {
    const diff = Math.abs(Date.parse(end) - targetMs);
    if (diff <= 10 * DAY && diff < bestDiff) {
      bestDiff = diff;
      best = entry;
    }
  }
  return best ? best.val : null;
}

function latestInstantValue(instantMap) {
  if (!instantMap.size) return { end: null, val: null };
  const latestEnd = [...instantMap.keys()].sort().at(-1);
  return { end: latestEnd, val: instantMap.get(latestEnd).val };
}

function computeTtmMetric(concept) {
  const annualEnds = [...concept.annual.keys()].sort();
  const latestAnnualEnd = annualEnds.at(-1) ?? null;
  const latestAnnual = latestAnnualEnd ? concept.annual.get(latestAnnualEnd) : null;

  if (latestAnnual) {
    const ytdEntries = [...concept.ytd.values()]
      .filter(row => row.end > latestAnnual.end)
      .sort((a, b) => b.end.localeCompare(a.end));
    for (const currYtd of ytdEntries) {
      const currEndMs = Date.parse(currYtd.end);
      const priorMatch = [...concept.ytd.values()].find(row => {
        const endGapDays = (currEndMs - Date.parse(row.end)) / DAY;
        const durGapDays = Math.abs(currYtd.days - row.days);
        return endGapDays >= 340 && endGapDays <= 390 && durGapDays <= 15;
      });
      if (priorMatch) {
        return { value: latestAnnual.val + currYtd.val - priorMatch.val, basis: 'ytd_adjusted', asOf: currYtd.end };
      }
    }
    const qAfterAnnual = [...concept.quarterly.values()]
      .filter(row => row.end > latestAnnual.end)
      .sort((a, b) => b.end.localeCompare(a.end));
    for (const currQ of qAfterAnnual) {
      const currEndMs = Date.parse(currQ.end);
      const priorQ = [...concept.quarterly.values()].find(row => {
        const endGapDays = (currEndMs - Date.parse(row.end)) / DAY;
        return endGapDays >= 340 && endGapDays <= 390;
      });
      if (priorQ) {
        return { value: latestAnnual.val + currQ.val - priorQ.val, basis: 'ytd_adjusted', asOf: currQ.end };
      }
    }
  }

  const qSorted = [...concept.quarterly.values()].sort((a, b) => b.end.localeCompare(a.end));
  if (qSorted.length >= 4) {
    const picked = [];
    for (const q of qSorted) {
      if (!picked.length) { picked.push(q); continue; }
      const last = picked.at(-1);
      if (q.end < last.start) picked.push(q);
      if (picked.length === 4) break;
    }
    if (picked.length === 4) {
      const spanDays = (Date.parse(picked[0].end) - Date.parse(picked[3].start)) / DAY;
      if (spanDays >= 330 && spanDays <= 430) {
        return { value: picked.reduce((s, r) => s + r.val, 0), basis: 'four_quarters', asOf: picked[0].end };
      }
    }
  }

  if (latestAnnual) {
    return { value: latestAnnual.val, basis: 'latest_annual', asOf: latestAnnual.end };
  }
  return { value: null, basis: null, asOf: null };
}

export function extractSecFundamentals(companyFacts, now) {
  const today = isoDay(now);
  const facts = companyFacts?.facts;
  if (!facts || typeof facts !== 'object') {
    return {
      currency: 'USD', accountingStandard: null, latestFilingDate: null,
      years: [], quarters: [], ttm: {}, ttmBasis: null, latestBalance: {},
    };
  }

  const { currency: primaryCurrency, accountingStandard: primaryStd } = detectPrimaryCurrency(facts, today);
  const opts = { mode: 'duration', today, preferredCurrency: primaryCurrency };
  const instOpts = { mode: 'instant', today, preferredCurrency: primaryCurrency };

  const c = {
    revenue: collectConceptObservations(facts, XBRL_TAGS.revenue, opts),
    costOfRevenue: collectConceptObservations(facts, XBRL_TAGS.costOfRevenue, opts),
    costsAndExpenses: collectConceptObservations(facts, XBRL_TAGS.costsAndExpenses, opts),
    grossProfit: collectConceptObservations(facts, XBRL_TAGS.grossProfit, opts),
    operatingIncome: collectConceptObservations(facts, XBRL_TAGS.operatingIncome, opts),
    da: collectConceptObservations(facts, XBRL_TAGS.da, opts),
    netIncome: collectConceptObservations(facts, XBRL_TAGS.netIncome, opts),
    eps: collectConceptObservations(facts, XBRL_TAGS.eps, { ...opts, isPerShare: true }),
    cashEq: collectConceptObservations(facts, XBRL_TAGS.cashEq, instOpts),
    stInv: collectConceptObservations(facts, XBRL_TAGS.stInv, instOpts),
    cashCombined: collectConceptObservations(facts, XBRL_TAGS.cashCombined, instOpts),
    stDebt: collectConceptObservations(facts, XBRL_TAGS.stDebt, instOpts),
    ltDebt: collectConceptObservations(facts, XBRL_TAGS.ltDebt, instOpts),
    totalDebt: collectConceptObservations(facts, XBRL_TAGS.totalDebt, instOpts),
    currentAssets: collectConceptObservations(facts, XBRL_TAGS.currentAssets, instOpts),
    currentLiabilities: collectConceptObservations(facts, XBRL_TAGS.currentLiabilities, instOpts),
    totalLiabilities: collectConceptObservations(facts, XBRL_TAGS.totalLiabilities, instOpts),
    retainedEarnings: collectConceptObservations(facts, XBRL_TAGS.retainedEarnings, instOpts),
    interestExpense: collectConceptObservations(facts, XBRL_TAGS.interestExpense, opts),
    taxExpense: collectConceptObservations(facts, XBRL_TAGS.taxExpense, opts),
    pretaxIncome: collectConceptObservations(facts, XBRL_TAGS.pretaxIncome, opts),
    equity: collectConceptObservations(facts, XBRL_TAGS.equity, instOpts),
    assets: collectConceptObservations(facts, XBRL_TAGS.assets, instOpts),
    ocf: collectConceptObservations(facts, XBRL_TAGS.ocf, opts),
    capex: collectConceptObservations(facts, XBRL_TAGS.capex, opts),
    dividends: collectConceptObservations(facts, XBRL_TAGS.dividends, opts),
    buybacks: collectConceptObservations(facts, XBRL_TAGS.buybacks, opts),
    shares: collectConceptObservations(facts, XBRL_TAGS.shares, { mode: 'instant', today, isShares: true }),
    dilutedShares: collectConceptObservations(facts, XBRL_TAGS.dilutedShares, { mode: 'duration', today, isShares: true }),
  };

  const currency = primaryCurrency || 'USD';
  const accountingStandard = primaryStd || c.revenue.accountingStandard || c.netIncome.accountingStandard || c.assets.accountingStandard || null;
  const latestFilingDate = Object.values(c).map(x => x.latestFilingDate).filter(Boolean).sort().at(-1) ?? null;

  const yearEndsSet = new Set([
    ...c.revenue.annual.keys(),
    ...c.netIncome.annual.keys(),
    ...c.assets.annual.keys(),
  ]);
  const yearEnds = [...yearEndsSet].sort().slice(-5);

  const years = yearEnds.map(end => {
    const rev = c.revenue.annual.get(end)?.val ?? null;
    const cost = c.costOfRevenue.annual.get(end)?.val ?? null;
    const totalCostsExp = c.costsAndExpenses.annual.get(end)?.val ?? null;
    const gp = c.grossProfit.annual.get(end)?.val ?? (rev != null && cost != null ? rev - cost : null);
    let oi = c.operatingIncome.annual.get(end)?.val ?? null;
    if (oi == null && rev != null && totalCostsExp != null) oi = rev - totalCostsExp;
    const da = c.da.annual.get(end)?.val ?? null;
    const ni = c.netIncome.annual.get(end)?.val ?? null;
    const ebitda = oi != null && da != null ? oi + da : null;
    const dilutedSh = c.dilutedShares.annual.get(end)?.val ?? matchInstantNear(c.shares.instant, end);
    const rawEps = c.eps.annual.get(end)?.val ?? null;
    const eps = rawEps ?? (ni != null && dilutedSh != null && dilutedSh > 0 ? Number((ni / dilutedSh).toFixed(2)) : null);

    const cashEq = matchInstantNear(c.cashEq.instant, end);
    const stInv = matchInstantNear(c.stInv.instant, end);
    const cashCombined = matchInstantNear(c.cashCombined.instant, end);
    const cash = cashCombined ?? (cashEq != null ? cashEq + (stInv ?? 0) : null);

    const stDebt = matchInstantNear(c.stDebt.instant, end);
    const ltDebt = matchInstantNear(c.ltDebt.instant, end);
    const totDebt = matchInstantNear(c.totalDebt.instant, end);
    const debt = totDebt ?? ((stDebt != null || ltDebt != null) ? (stDebt ?? 0) + (ltDebt ?? 0) : null);
    const netDebt = debt != null && (cash ?? cashEq) != null ? debt - (cash ?? cashEq) : null;

    const currentAssets = matchInstantNear(c.currentAssets.instant, end);
    const currentLiabilities = matchInstantNear(c.currentLiabilities.instant, end);
    const totalLiabilities = matchInstantNear(c.totalLiabilities.instant, end);
    const retainedEarnings = matchInstantNear(c.retainedEarnings.instant, end);
    const equity = matchInstantNear(c.equity.instant, end);
    const assets = matchInstantNear(c.assets.instant, end);
    const interestExpense = c.interestExpense.annual.get(end)?.val ?? null;
    const taxExpense = c.taxExpense.annual.get(end)?.val ?? null;
    const pretaxIncome = c.pretaxIncome.annual.get(end)?.val ?? null;
    const ocf = c.ocf.annual.get(end)?.val ?? null;
    const rawCapex = c.capex.annual.get(end)?.val ?? null;
    const capex = rawCapex != null ? -Math.abs(rawCapex) : null;
    const freeCashFlow = ocf != null && rawCapex != null ? ocf - Math.abs(rawCapex) : null;
    const rawDiv = c.dividends.annual.get(end)?.val ?? null;
    const dividends = rawDiv != null ? -Math.abs(rawDiv) : null;
    const rawBuy = c.buybacks.annual.get(end)?.val ?? null;
    const buybacks = rawBuy != null ? -Math.abs(rawBuy) : null;

    return {
      fy: end.slice(0, 4),
      end,
      revenue: rev,
      grossProfit: gp,
      operatingIncome: oi,
      netIncome: ni,
      ebitda,
      eps,
      cash,
      debt,
      netDebt,
      currentAssets,
      currentLiabilities,
      totalLiabilities,
      retainedEarnings,
      interestExpense,
      taxExpense,
      pretaxIncome,
      equity,
      assets,
      shares: dilutedSh ?? null,
      operatingCashFlow: ocf,
      capex,
      freeCashFlow,
      dividends,
      buybacks,
      pe: null,
      ps: null,
      pb: null,
      evEbitda: null,
      pfcf: null,
    };
  });

  const qEnds = [...new Set([...c.revenue.quarterly.keys(), ...c.netIncome.quarterly.keys()])].sort().slice(-5);
  const quarters = qEnds.map(end => {
    const revRow = c.revenue.quarterly.get(end);
    const niRow = c.netIncome.quarterly.get(end);
    return {
      end,
      fy: revRow?.fy ?? niRow?.fy ?? Number(end.slice(0, 4)),
      fp: revRow?.fp ?? niRow?.fp ?? null,
      revenue: revRow?.val ?? null,
      operatingIncome: c.operatingIncome.quarterly.get(end)?.val ?? null,
      netIncome: niRow?.val ?? null,
      eps: c.eps.quarterly.get(end)?.val ?? null,
    };
  });

  const ttmRev = computeTtmMetric(c.revenue);
  const ttmCost = computeTtmMetric(c.costOfRevenue);
  const ttmCostsExp = computeTtmMetric(c.costsAndExpenses);
  const ttmGp = computeTtmMetric(c.grossProfit);
  const ttmOi = computeTtmMetric(c.operatingIncome);
  const ttmDa = computeTtmMetric(c.da);
  const ttmNi = computeTtmMetric(c.netIncome);
  const ttmOcf = computeTtmMetric(c.ocf);
  const ttmCapex = computeTtmMetric(c.capex);
  const ttmInt = computeTtmMetric(c.interestExpense);
  const ttmTax = computeTtmMetric(c.taxExpense);
  const ttmPretax = computeTtmMetric(c.pretaxIncome);
  const ttmDiv = computeTtmMetric(c.dividends);
  const ttmBuy = computeTtmMetric(c.buybacks);

  const revenueTtm = ttmRev.value;
  const grossProfitTtm = ttmGp.value ?? (revenueTtm != null && ttmCost.value != null ? revenueTtm - ttmCost.value : null);
  const operatingIncomeTtm = ttmOi.value ?? (revenueTtm != null && ttmCostsExp.value != null ? revenueTtm - ttmCostsExp.value : null);
  const daTtm = ttmDa.value;
  const ebitdaTtm = operatingIncomeTtm != null && daTtm != null ? operatingIncomeTtm + daTtm : null;
  const netIncomeTtm = ttmNi.value;
  const ocfTtm = ttmOcf.value;
  const capexTtm = ttmCapex.value != null ? -Math.abs(ttmCapex.value) : null;
  const fcfTtm = ocfTtm != null && ttmCapex.value != null ? ocfTtm - Math.abs(ttmCapex.value) : null;
  const ttmBasis = ttmRev.basis || ttmNi.basis || null;
  const ttmAsOf = ttmRev.asOf || ttmNi.asOf || null;

  const latestCashEqObj = latestInstantValue(c.cashEq.instant);
  const latestStInvObj = latestInstantValue(c.stInv.instant);
  const latestCashCombObj = latestInstantValue(c.cashCombined.instant);
  const latestCash = latestCashCombObj.val ?? (
    latestCashEqObj.val != null ? latestCashEqObj.val + (latestStInvObj.val ?? 0) : null
  );
  const latestStDebtObj = latestInstantValue(c.stDebt.instant);
  const latestLtDebtObj = latestInstantValue(c.ltDebt.instant);
  const latestTotDebtObj = latestInstantValue(c.totalDebt.instant);
  const latestDebt = latestTotDebtObj.val ?? (
    (latestStDebtObj.val != null || latestLtDebtObj.val != null)
      ? (latestStDebtObj.val ?? 0) + (latestLtDebtObj.val ?? 0)
      : null
  );

  return {
    currency,
    accountingStandard,
    latestFilingDate,
    years,
    quarters,
    ttm: {
      asOf: ttmAsOf,
      revenue: revenueTtm,
      grossProfit: grossProfitTtm,
      operatingIncome: operatingIncomeTtm,
      ebitda: ebitdaTtm,
      netIncome: netIncomeTtm,
      operatingCashFlow: ocfTtm,
      capex: capexTtm,
      freeCashFlow: fcfTtm,
      interestExpense: ttmInt.value,
      taxExpense: ttmTax.value,
      pretaxIncome: ttmPretax.value,
      dividends: ttmDiv.value != null ? -Math.abs(ttmDiv.value) : null,
      buybacks: ttmBuy.value != null ? -Math.abs(ttmBuy.value) : null,
    },
    ttmBasis,
    latestBalance: {
      cash: latestCash,
      cashEq: latestCashEqObj.val,
      debt: latestDebt,
      currentAssets: latestInstantValue(c.currentAssets.instant).val,
      currentLiabilities: latestInstantValue(c.currentLiabilities.instant).val,
      totalLiabilities: latestInstantValue(c.totalLiabilities.instant).val,
      retainedEarnings: latestInstantValue(c.retainedEarnings.instant).val,
      equity: latestInstantValue(c.equity.instant).val,
      assets: latestInstantValue(c.assets.instant).val,
      shares: latestInstantValue(c.shares.instant).val,
    },
  };
}

function normalizeFiscalYearEnd(mmdd) {
  if (!/^\d{4}$/.test(mmdd || '')) return null;
  const months = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
  const m = Number(mmdd.slice(0, 2));
  return m >= 1 && m <= 12 ? months[m - 1] : null;
}

function computePiotroski(years) {
  if (!Array.isArray(years) || years.length < 2) return null;
  const curr = years.at(-1);
  const prev = years.at(-2);
  const signals = {};
  let score = 0;
  let count = 0;
  const add = (key, pass) => {
    if (pass === null || pass === undefined) return;
    signals[key] = Boolean(pass);
    count++;
    if (pass) score++;
  };

  const currRoa = curr.assets > 0 && curr.netIncome != null ? curr.netIncome / curr.assets : null;
  const prevRoa = prev.assets > 0 && prev.netIncome != null ? prev.netIncome / prev.assets : null;
  add('positiveRoa', currRoa != null ? currRoa > 0 : null);
  add('positiveOcf', curr.operatingCashFlow != null ? curr.operatingCashFlow > 0 : null);
  add('improvingRoa', currRoa != null && prevRoa != null ? currRoa > prevRoa : null);
  add('accrualQuality', curr.operatingCashFlow != null && curr.netIncome != null ? curr.operatingCashFlow > curr.netIncome : null);

  const currLev = curr.assets > 0 && curr.debt != null ? curr.debt / curr.assets : null;
  const prevLev = prev.assets > 0 && prev.debt != null ? prev.debt / prev.assets : null;
  add('lowerLeverage', currLev != null && prevLev != null ? currLev <= prevLev : null);

  const currCr = curr.currentLiabilities > 0 && curr.currentAssets != null ? curr.currentAssets / curr.currentLiabilities : null;
  const prevCr = prev.currentLiabilities > 0 && prev.currentAssets != null ? prev.currentAssets / prev.currentLiabilities : null;
  add('improvingLiquidity', currCr != null && prevCr != null ? currCr > prevCr : null);

  add('noShareDilution', curr.shares != null && prev.shares != null ? curr.shares <= prev.shares * 1.005 : null);

  const currGm = curr.revenue > 0 && curr.grossProfit != null ? curr.grossProfit / curr.revenue : null;
  const prevGm = prev.revenue > 0 && prev.grossProfit != null ? prev.grossProfit / prev.revenue : null;
  add('improvingGrossMargin', currGm != null && prevGm != null ? currGm > prevGm : null);

  const currAt = curr.assets > 0 && curr.revenue != null ? curr.revenue / curr.assets : null;
  const prevAt = prev.assets > 0 && prev.revenue != null ? prev.revenue / prev.assets : null;
  add('improvingAssetTurnover', currAt != null && prevAt != null ? currAt > prevAt : null);

  if (count < 5) return null;
  return { score, signalsComputed: count, maxScore: 9, signals };
}

function buildAnalytics(xbrl, marketCapUsd, fxRateToUsd, sector) {
  const years = xbrl.years || [];
  const last = years.at(-1) ?? {};
  const ttm = xbrl.ttm || {};
  const bal = xbrl.latestBalance || {};

  const revBase = ttm.revenue ?? last.revenue ?? null;
  const oiBase = ttm.operatingIncome ?? last.operatingIncome ?? null;
  const niBase = ttm.netIncome ?? last.netIncome ?? null;
  const fcfBase = ttm.freeCashFlow ?? last.freeCashFlow ?? null;
  const intBase = ttm.interestExpense ?? last.interestExpense ?? null;
  const taxBase = ttm.taxExpense ?? last.taxExpense ?? null;
  const pretaxBase = ttm.pretaxIncome ?? last.pretaxIncome ?? null;
  const divBase = ttm.dividends ?? last.dividends ?? null;
  const buyBase = ttm.buybacks ?? last.buybacks ?? null;

  let revenueCagr3y = null;
  let netIncomeCagr3y = null;
  if (years.length >= 3) {
    const startIdx = Math.max(0, years.length - 4);
    const startYear = years[startIdx];
    const span = Number(last.fy) - Number(startYear.fy);
    if (span >= 1) {
      if (startYear.revenue > 0 && last.revenue > 0) {
        revenueCagr3y = ((last.revenue / startYear.revenue) ** (1 / span) - 1) * 100;
      }
      if (startYear.netIncome > 0 && last.netIncome > 0) {
        netIncomeCagr3y = ((last.netIncome / startYear.netIncome) ** (1 / span) - 1) * 100;
      }
    }
  }

  const prevYear = years.length >= 2 ? years.at(-2) : null;
  const earningsGrowth = prevYear ? growth(last.netIncome, prevYear.netIncome) : null;
  const fcfMargin = ratio(fcfBase, revBase);
  const fcfConversion = niBase != null && niBase > 0 && fcfBase != null ? (fcfBase / niBase) * 100 : null;
  const currentRatio = bal.currentLiabilities != null && bal.currentLiabilities > 0 && bal.currentAssets != null
    ? bal.currentAssets / bal.currentLiabilities : null;
  const workingCapital = bal.currentAssets != null && bal.currentLiabilities != null
    ? bal.currentAssets - bal.currentLiabilities : null;
  const interestCoverage = intBase != null && Math.abs(intBase) > 0 && oiBase != null
    ? oiBase / Math.abs(intBase) : null;

  let effectiveTax = 0.21;
  if (pretaxBase != null && pretaxBase > 0 && taxBase != null && taxBase >= 0) {
    effectiveTax = Math.max(0, Math.min(0.35, taxBase / pretaxBase));
  }
  const investedCapital = bal.equity != null && bal.debt != null && (bal.cash ?? bal.cashEq) != null
    ? bal.equity + bal.debt - (bal.cash ?? bal.cashEq) : null;
  const roic = oiBase != null && investedCapital != null && investedCapital > 0
    ? ((oiBase * (1 - effectiveTax)) / investedCapital) * 100 : null;

  const totalReturnLocal = (divBase != null ? Math.abs(divBase) : 0) + (buyBase != null ? Math.abs(buyBase) : 0);
  const shareholderYield = marketCapUsd != null && marketCapUsd > 0 && fxRateToUsd != null && totalReturnLocal > 0
    ? ((totalReturnLocal * fxRateToUsd) / marketCapUsd) * 100 : null;
  const dividendPayoutRatio = niBase != null && niBase > 0 && divBase != null
    ? (Math.abs(divBase) / niBase) * 100 : null;

  const piotroskiFScore = computePiotroski(years);

  let altmanZScore = null;
  const excludedAltman = sector === 'Financials' || sector === 'Real Estate';
  if (!excludedAltman && bal.assets > 0 && bal.totalLiabilities > 0
    && workingCapital != null && bal.retainedEarnings != null && oiBase != null
    && revBase != null && marketCapUsd != null && fxRateToUsd != null && fxRateToUsd > 0) {
    const marketCapLocal = marketCapUsd / fxRateToUsd;
    const A = workingCapital / bal.assets;
    const B = bal.retainedEarnings / bal.assets;
    const C = oiBase / bal.assets;
    const D = marketCapLocal / bal.totalLiabilities;
    const E = revBase / bal.assets;
    altmanZScore = Number((1.2 * A + 1.4 * B + 3.3 * C + 0.6 * D + 1.0 * E).toFixed(2));
  }

  return {
    revenueCagr3y,
    netIncomeCagr3y,
    earningsGrowth,
    fcfMargin,
    fcfConversion,
    currentRatio,
    workingCapital,
    interestCoverage,
    roic,
    shareholderYield,
    dividendPayoutRatio,
    piotroskiFScore,
    altmanZScore,
  };
}

function buildMetrics(xbrl, tencentQuote, fxRateToUsd = null) {
  const years = xbrl.years || [];
  const last = years.at(-1) ?? {};
  const previous = years.at(-2) ?? {};
  const ttm = xbrl.ttm || {};
  const bal = xbrl.latestBalance || {};
  const fx = xbrl.currency === 'USD' ? 1 : finiteOrNull(fxRateToUsd);
  const canValue = fx !== null && fx > 0;

  const price = finiteOrNull(tencentQuote?.price);
  const marketCapUsd = finiteOrNull(tencentQuote?.marketCap)
    ?? (canValue && price != null && bal.shares != null && bal.shares > 0 ? price * bal.shares : null);
  const netDebtLocal = bal.debt != null && (bal.cash ?? bal.cashEq) != null ? bal.debt - (bal.cash ?? bal.cashEq) : null;
  const enterpriseValueUsd = canValue && marketCapUsd != null && netDebtLocal != null
    ? marketCapUsd + netDebtLocal * fx : null;

  const revBase = ttm.revenue ?? last.revenue ?? null;
  const oiBase = ttm.operatingIncome ?? last.operatingIncome ?? null;
  const gpBase = ttm.grossProfit ?? last.grossProfit ?? null;
  const niBase = ttm.netIncome ?? last.netIncome ?? null;
  const ebitdaBase = ttm.ebitda ?? last.ebitda ?? null;
  const fcfBase = ttm.freeCashFlow ?? last.freeCashFlow ?? null;

  const revenueGrowth = growth(last.revenue, previous.revenue);
  const operatingMargin = ratio(oiBase, revBase);
  const grossMargin = ratio(gpBase, revBase);
  const netMargin = ratio(niBase, revBase);
  const roe = bal.equity != null && bal.equity > 0 && niBase != null ? (niBase / bal.equity) * 100 : null;
  const roa = bal.assets != null && bal.assets > 0 && niBase != null ? (niBase / bal.assets) * 100 : null;
  const debtToEquity = bal.equity != null && bal.equity > 0 && bal.debt != null ? (bal.debt / bal.equity) * 100 : null;

  const pe = finiteOrNull(tencentQuote?.pe)
    ?? (canValue && marketCapUsd != null && niBase != null && niBase > 0 ? marketCapUsd / (niBase * fx) : null);
  const ps = canValue && marketCapUsd != null && revBase != null && revBase > 0 ? marketCapUsd / (revBase * fx) : null;
  const pb = finiteOrNull(tencentQuote?.pb)
    ?? (canValue && marketCapUsd != null && bal.equity != null && bal.equity > 0 ? marketCapUsd / (bal.equity * fx) : null);
  const evEbitda = canValue && enterpriseValueUsd != null && enterpriseValueUsd > 0 && ebitdaBase != null && ebitdaBase > 0
    ? enterpriseValueUsd / (ebitdaBase * fx) : null;
  const pfcf = canValue && marketCapUsd != null && fcfBase != null && fcfBase > 0 ? marketCapUsd / (fcfBase * fx) : null;
  const fcfYield = canValue && marketCapUsd != null && marketCapUsd > 0 && fcfBase != null
    ? ((fcfBase * fx) / marketCapUsd) * 100 : null;

  return {
    marketCap: marketCapUsd,
    enterpriseValue: enterpriseValueUsd,
    revenueGrowth,
    operatingMargin,
    grossMargin,
    netMargin,
    roe,
    roa,
    debtToEquity,
    pe,
    evEbitda,
    ps,
    pb,
    pfcf,
    fcfYield,
    eps: finiteOrNull(tencentQuote?.eps) ?? finiteOrNull(last.eps),
    high52: finiteOrNull(tencentQuote?.high52),
    low52: finiteOrNull(tencentQuote?.low52),
    beta: null,
    dividendYield: finiteOrNull(tencentQuote?.dividendYield),
    dividendPerShare: finiteOrNull(tencentQuote?.dividendPerShare),
    _fxApplied: fx,
  };
}

function withSoftTimeout(promise, ms, fallback = null) {
  let timer;
  const timeout = new Promise(resolve => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    timeout,
  ]);
}

export function createOpenMarketEngine({ userAgent, fetcher = fetch, clock = Date.now, store } = {}) {
  const cache = store ?? createResearchCache(clock);
  const inFlight = new Map();
  const tencentQuoteCache = new Map();
  const responseCache = new Map();

  function getResponseCached(key) {
    const entry = responseCache.get(key);
    if (!entry) return null;
    if (entry.until <= clock()) { responseCache.delete(key); return null; }
    responseCache.delete(key);
    responseCache.set(key, entry);
    return structuredClone(entry.value);
  }
  function setResponseCached(key, value, ttlMs) {
    responseCache.delete(key);
    responseCache.set(key, { value: structuredClone(value), until: clock() + ttlMs });
    while (responseCache.size > 256) responseCache.delete(responseCache.keys().next().value);
  }
  async function readTencentCachedBatch(symbols) {
    const now = clock();
    const out = new Map();
    const missing = [];
    for (const raw of symbols) {
      const sym = String(raw || '').toUpperCase();
      const hit = tencentQuoteCache.get(sym);
      if (hit && hit.until > now) out.set(sym, hit.value);
      else missing.push(sym);
    }
    if (missing.length) {
      const fresh = await readTencentExtendedBatch([...new Set(missing)], { fetcher, clock });
      const until = clock() + 30_000;
      for (const [k, v] of fresh) {
        out.set(k, v);
        tencentQuoteCache.delete(k);
        tencentQuoteCache.set(k, { value: v, until });
      }
      while (tencentQuoteCache.size > 512) {
        tencentQuoteCache.delete(tencentQuoteCache.keys().next().value);
      }
    }
    return out;
  }

  function singleFlight(key, producer) {
    if (inFlight.has(key)) return inFlight.get(key);
    const task = Promise.resolve().then(producer).finally(() => inFlight.delete(key));
    inFlight.set(key, task);
    return task;
  }

  function requireUserAgent() {
    if (typeof userAgent !== 'string' || userAgent.length > 250 || /[\r\n]/.test(userAgent)
      || !/\S+@[^\s@]+\.[^\s@]+/.test(userAgent)) {
      throw new ApiError('config', 'The public data source is not configured.', 503);
    }
    return userAgent;
  }

  async function fetchText(rawUrl, { headers = {}, maxBytes = 512_000, timeoutMs = 3500 } = {}) {
    let target;
    try { target = new URL(rawUrl); } catch {
      throw new ApiError('upstream', 'Invalid upstream destination.', 502);
    }
    if (target.protocol !== 'https:' || target.port || target.username || target.password
      || !ALLOWED_HOSTS.has(target.hostname)) {
      throw new ApiError('upstream', 'Upstream host is not permitted.', 502);
    }
    let response;
    try {
      response = await fetcher(target.href, {
        method: 'GET',
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new ApiError('network', 'The connection to the data source failed.', 502);
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      if (response.status === 404) throw new ApiError('not_found', 'No data was found for that request.', 404);
      if (response.status === 429) throw new ApiError('busy', 'The data source is rate limited.', 429, { retryAfterSeconds: 60 });
      throw new ApiError('upstream', 'The data source did not answer.', 502);
    }
    if (Number(response.headers?.get?.('content-length')) > maxBytes) {
      await response.body?.cancel().catch(() => {});
      throw new ApiError('upstream', 'The data source returned an oversized result.', 502);
    }
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body ?? []) {
      length += chunk.byteLength;
      if (length > maxBytes) {
        throw new ApiError('upstream', 'The data source returned an oversized result.', 502);
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  async function fetchJson(url, options = {}) {
    const text = await fetchText(url, options);
    try {
      return JSON.parse(text);
    } catch {
      throw new ApiError('upstream', 'The data source returned an unreadable result.', 502);
    }
  }

  async function getEcbUsdRates() {
    const cached = cache.get('ecb:usd-rates');
    if (cached && cached.ageMs < DAY) return cached.body;
    return singleFlight('ecb:usd-rates', async () => {
      const recheck = cache.get('ecb:usd-rates');
      if (recheck && recheck.ageMs < DAY) return recheck.body;
      try {
        const xml = await fetchText(ECB_90D_XML_URL, {
          headers: { Accept: 'application/xml, text/xml;q=0.9' },
          maxBytes: 256_000,
          timeoutMs: 3000,
        });
        const parsed = parseEcbLatestUsdRates(xml);
        if (parsed) {
          cache.put('ecb:usd-rates', 'ecb_xml', parsed, DAY, clock());
          return parsed;
        }
      } catch {
        // Optional FX enrichment; degrade gracefully without failing company profile.
      }
      return null;
    });
  }

  async function getSecCatalog() {
    const cached = cache.get('sec:catalog');
    if (cached && cached.ageMs < DAY) return cached.body;
    return singleFlight('sec:catalog', async () => {
      const recheck = cache.get('sec:catalog');
      if (recheck && recheck.ageMs < DAY) return recheck.body;
      const ua = requireUserAgent();
      const raw = await fetchJson(SEC_CATALOG_URL, {
        headers: { 'User-Agent': ua, Accept: 'application/json' },
        maxBytes: 8_000_000,
        timeoutMs: 4500,
      });
      const { fields, data } = raw || {};
      if (!Array.isArray(fields) || !Array.isArray(data)) {
        throw new ApiError('upstream', 'The SEC directory has an unexpected format.', 502);
      }
      const pos = Object.fromEntries(fields.map((f, i) => [f, i]));
      const rows = [];
      const byTicker = new Map();
      for (const row of data) {
        if (!Array.isArray(row)) continue;
        const rawCik = row[pos.cik];
        const rawTicker = typeof row[pos.ticker] === 'string' ? row[pos.ticker].trim().toUpperCase() : '';
        const rawName = typeof row[pos.name] === 'string' ? row[pos.name].trim().slice(0, 200) : '';
        const exchange = typeof row[pos.exchange] === 'string' ? row[pos.exchange].trim().slice(0, 40) : null;
        if (!/^\d{1,10}$/.test(String(rawCik)) || Number(rawCik) === 0 || !rawTicker || !rawName) continue;
        const cik = String(rawCik).padStart(10, '0');
        const item = { cik, t: rawTicker, name: rawName, exchange };
        rows.push(item);
        if (!byTicker.has(rawTicker)) byTicker.set(rawTicker, item);
      }
      const payload = { rows, byTicker: Object.fromEntries(byTicker) };
      cache.put('sec:catalog', 'sec', payload, DAY, clock());
      return payload;
    });
  }

  async function resolveTicker(symbol) {
    const upper = String(symbol || '').trim().toUpperCase();
    const catalog = await getSecCatalog();
    return catalog.byTicker[upper]
      ?? catalog.byTicker[upper.replace('.', '-')]
      ?? catalog.byTicker[upper.replace('-', '.')]
      ?? null;
  }

  async function getSecSubmissions(cik) {
    const key = 'sec:sub:' + cik;
    const cached = cache.get(key);
    if (cached && cached.ageMs < 900_000) return cached.body;
    return singleFlight(key, async () => {
      const recheck = cache.get(key);
      if (recheck && recheck.ageMs < 900_000) return recheck.body;
      const ua = requireUserAgent();
      const raw = await fetchJson(`https://data.sec.gov/submissions/CIK${cik}.json`, {
        headers: { 'User-Agent': ua, Accept: 'application/json' },
        maxBytes: 8_000_000,
        timeoutMs: 4500,
      });
      const business = raw?.addresses?.business || {};
      const recentRaw = raw?.filings?.recent || {};
      const accns = Array.isArray(recentRaw.accessionNumber) ? recentRaw.accessionNumber : [];
      const recentFilings = [];
      const maxRecent = Math.min(accns.length, 60);
      for (let i = 0; i < maxRecent; i++) {
        recentFilings.push({
          accession: accns[i],
          form: recentRaw.form?.[i] || '',
          filingDate: recentRaw.filingDate?.[i] || '',
          acceptedAt: recentRaw.acceptanceDateTime?.[i] || '',
          items: recentRaw.items?.[i] || '',
          primaryDocument: recentRaw.primaryDocument?.[i] || '',
          description: recentRaw.primaryDocDescription?.[i] || '',
        });
      }
      const normalized = {
        cik,
        name: typeof raw?.name === 'string' ? raw.name.trim() : null,
        sic: typeof raw?.sic === 'string' ? raw.sic.trim() : null,
        sicDescription: typeof raw?.sicDescription === 'string' ? raw.sicDescription.trim() : null,
        exchanges: Array.isArray(raw?.exchanges) ? raw.exchanges.filter(Boolean) : [],
        fiscalYearEnd: typeof raw?.fiscalYearEnd === 'string' ? raw.fiscalYearEnd : null,
        website: safeWebsite(raw?.website) || safeWebsite(raw?.investorWebsite),
        city: [titleCase(business.city), business.stateOrCountry].filter(Boolean).join(', ') || null,
        recentFilings,
      };
      cache.put(key, 'sec', normalized, 900_000, clock());
      return normalized;
    });
  }

  async function getNormalizedXbrl(cik) {
    const key = 'sec:xbrl:' + cik;
    const cached = cache.get(key);
    if (cached && cached.ageMs < DAY) return cached.body;
    return singleFlight(key, async () => {
      const recheck = cache.get(key);
      if (recheck && recheck.ageMs < DAY) return recheck.body;
      const ua = requireUserAgent();
      const raw = await fetchJson(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`, {
        headers: { 'User-Agent': ua, Accept: 'application/json' },
        maxBytes: 25_000_000,
        timeoutMs: 4500,
      });
      const normalized = extractSecFundamentals(raw, clock());
      cache.put(key, 'sec', normalized, DAY, clock());
      return normalized;
    });
  }

  async function search(rawQuery) {
    requireUserAgent();
    const query = String(rawQuery || '').trim();
    const lower = query.toLowerCase();
    const upper = query.toUpperCase();
    const compactQ = normalizeCompact(query);
    const catalog = await getSecCatalog();
    const aliasTickers = new Set(
      (BRAND_ALIASES.get(lower) ?? BRAND_ALIASES.get(compactQ) ?? []).map(t => t.toUpperCase()),
    );
    const wordRe = lower.length >= 1 ? new RegExp(`\\b${lower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) : null;

    const scored = [];
    for (const row of catalog.rows) {
      if (!TICKER_PATTERN.test(row.t)) continue;
      const nameLower = row.name.toLowerCase();
      const nameCompact = normalizeCompact(row.name);
      const tickerCompact = normalizeCompact(row.t);
      const canon = canonicalTicker(row.t);
      let score = 0;

      if (row.t === upper || canon === upper.replace(/-([A-Z])$/, '.$1')) score = 1200;
      else if (aliasTickers.has(row.t) || aliasTickers.has(canon)) score = 1050;
      else if (row.t.startsWith(upper) || (compactQ.length >= 2 && tickerCompact.startsWith(compactQ))) score = 550;
      else if (nameLower.startsWith(lower) || (compactQ.length >= 3 && nameCompact.startsWith(compactQ))) score = 400;
      else if (wordRe && wordRe.test(nameLower)) score = 260;
      else if (row.t.includes(upper) || nameLower.includes(lower) || (compactQ.length >= 4 && nameCompact.includes(compactQ))) score = 120;
      if (!score) continue;

      if (/^(?:nasdaq|nyse)/i.test(row.exchange || '')) score += 60;
      const dir = US_COMPANIES[canon];
      if (dir) score += Math.max(0, 200 - dir[2] / 12);
      if (MAJOR_ETFS[canon]) score += 180;
      scored.push({ score, row });
    }
    scored.sort((a, b) => b.score - a.score || a.row.t.localeCompare(b.row.t));

    const seenTickers = new Set();
    const seenPrimaryCiks = new Set();
    const results = [];
    for (const { row } of scored) {
      if (seenTickers.has(row.t)) continue;
      const isMajor = /^(?:nasdaq|nyse)/i.test(row.exchange || '');
      const isExactUserQuery = row.t === upper;
      if (!isMajor && !isExactUserQuery && seenPrimaryCiks.has(row.cik)) continue;
      seenTickers.add(row.t);
      if (isMajor) seenPrimaryCiks.add(row.cik);
      results.push({ t: row.t, name: row.name, exchange: row.exchange });
      if (results.length >= 10) break;
    }
    return {
      q: lower,
      results,
      source: 'SEC EDGAR',
      asOf: new Date(clock()).toISOString(),
    };
  }

  async function news(rawSymbol) {
    requireUserAgent();
    const symbol = String(rawSymbol || '').trim().toUpperCase();
    const cacheKey = `news:${symbol}`;
    const cached = getResponseCached(cacheKey);
    if (cached) return cached;
    return singleFlight(cacheKey, () => computeNews(symbol, cacheKey));
  }

  async function computeNews(symbol, cacheKey) {
    const rssSymbol = symbol.replace('.', '-');
    const now = clock();
    const earliestSec = Math.floor((now - 7 * DAY) / 1000);
    const activeSources = [];
    const dir = lookupCompanyDirectory(symbol);

    const rssTask = (async () => {
      try {
        const yahooXml = await fetchText(
          `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(rssSymbol)}&region=US&lang=en-US`,
          { headers: { 'User-Agent': requireUserAgent(), Accept: 'application/rss+xml, application/xml, text/xml' }, timeoutMs: 3500 },
        );
        const parsed = parseFinancialNewsRss(yahooXml, { now, defaultSource: 'Yahoo Finance' });
        if (parsed.length) return { label: 'Yahoo Finance RSS', items: parsed };
      } catch {
        // Fall through to Google News RSS.
      }
      const q = dir ? `"${rssSymbol}" OR "${dir.name}" when:7d` : `"${rssSymbol}" stock when:7d`;
      const googleXml = await fetchText(
        `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`,
        { headers: { 'User-Agent': requireUserAgent(), Accept: 'application/rss+xml, application/xml, text/xml' }, timeoutMs: 3500 },
      );
      const parsed = parseFinancialNewsRss(googleXml, { now });
      return { label: parsed.length ? 'Google News RSS' : null, items: parsed };
    })();

    const secTask = (async () => {
      const entry = await resolveTicker(symbol);
      if (!entry) return { items: [], companyName: dir?.name ?? null };
      const sub = await getSecSubmissions(entry.cik);
      const items = [];
      let form4Count = 0;
      for (const f of sub.recentFilings) {
        const form = String(f.form || '').trim().toUpperCase();
        if (!SEC_FORM_LABELS.has(form) && form !== '8-K' && form !== '8-K/A') continue;
        if (!/^\d{10}-\d{2}-\d{6}$/.test(f.accession || '')) continue;
        const acceptedMs = f.acceptedAt ? Date.parse(f.acceptedAt) : NaN;
        const filingMs = validDay(f.filingDate) ? Date.parse(f.filingDate + 'T12:00:00Z') : NaN;
        const timeMs = Number.isFinite(acceptedMs) ? acceptedMs : filingMs;
        if (!Number.isFinite(timeMs) || timeMs > now + 60_000) continue;
        const timeSec = Math.floor(timeMs / 1000);
        if (timeSec < earliestSec) continue;
        if (form === '4' || form === '4/A') {
          if (form4Count >= 2) continue;
          form4Count++;
        }
        const doc = /^[A-Za-z0-9_.-]{1,200}$/.test(f.primaryDocument || '') ? f.primaryDocument : `${f.accession}-index.html`;
        const url = `https://www.sec.gov/Archives/edgar/data/${Number(entry.cik)}/${f.accession.replaceAll('-', '')}/${doc}`;
        items.push({
          title: decodeSec8kHeadline(symbol, form, f.items, f.description),
          source: 'SEC EDGAR',
          url,
          time: timeSec,
          category: 'filing',
        });
      }
      return { items, companyName: dir?.name ?? sub.name ?? entry.name };
    })();

    const [rssResult, secResult] = await Promise.allSettled([rssTask, secTask]);
    if (rssResult.status === 'rejected' && secResult.status === 'rejected') {
      throw new ApiError('upstream', 'The data source did not answer.', 502);
    }

    const companyName = secResult.status === 'fulfilled' ? secResult.value.companyName : dir?.name ?? null;
    const keywords = buildRelevanceKeywords(symbol, companyName);

    const merged = [];
    if (rssResult.status === 'fulfilled') {
      if (rssResult.value.label) activeSources.push(rssResult.value.label);
      merged.push(...rssResult.value.items);
    }
    if (secResult.status === 'fulfilled' && secResult.value.items.length) {
      activeSources.push('SEC EDGAR');
      merged.push(...secResult.value.items);
    }

    // Deduplicate exact URLs and near-duplicate syndicated titles (keeping higher-authority publisher).
    const seenUrls = new Set();
    const kept = [];
    const sortedCandidates = merged.sort((a, b) => {
      const pa = PUBLISHER_PRIORITY.get(a.source) ?? 40;
      const pb = PUBLISHER_PRIORITY.get(b.source) ?? 40;
      return b.time - a.time || pb - pa;
    });
    for (const candidate of sortedCandidates) {
      if (seenUrls.has(candidate.url)) continue;
      const words = significantWords(candidate.title);
      const dupIdx = kept.findIndex(item => jaccardSimilarity(words, item._words) >= 0.70);
      if (dupIdx >= 0) {
        const existingPrio = PUBLISHER_PRIORITY.get(kept[dupIdx].source) ?? 40;
        const candPrio = PUBLISHER_PRIORITY.get(candidate.source) ?? 40;
        if (candPrio > existingPrio) {
          seenUrls.add(candidate.url);
          kept[dupIdx] = { ...candidate, _words: words };
        }
        continue;
      }
      seenUrls.add(candidate.url);
      kept.push({ ...candidate, _words: words });
    }

    const tagged = kept.map(({ _words, ...item }) => ({
      ...item,
      relevance: isDirectNewsItem(item, symbol, keywords) ? 'direct' : 'related',
    }));
    const directItems = tagged.filter(i => i.relevance === 'direct').sort((a, b) => b.time - a.time);
    const relatedItems = tagged.filter(i => i.relevance === 'related').sort((a, b) => b.time - a.time);
    const maxRelated = directItems.length >= 12 ? 0 : Math.min(4, 20 - directItems.length);
    const items = [...directItems, ...relatedItems.slice(0, maxRelated)].slice(0, 20);

    const result = {
      t: symbol,
      items,
      source: activeSources.length ? activeSources.join(' & ') : 'SEC EDGAR',
      asOf: new Date(now).toISOString(),
    };
    setResponseCached(cacheKey, result, 60_000);
    return result;
  }

  async function fundamentals(rawSymbol) {
    requireUserAgent();
    const symbol = String(rawSymbol || '').trim().toUpperCase();
    const cacheKey = `fund:${symbol}`;
    const cached = getResponseCached(cacheKey);
    if (cached) return cached;
    return singleFlight(cacheKey, () => computeFundamentals(symbol, cacheKey));
  }

  async function computeFundamentals(symbol, cacheKey) {
    const canon = canonicalTicker(symbol);
    // Start Tencent quote and SEC ticker lookup simultaneously.
    const tencentTask = readTencentCachedBatch([symbol]);
    const entry = await resolveTicker(symbol);

    const isKnownEtf = Object.hasOwn(MAJOR_ETFS, canon);
    if (!entry || isKnownEtf) {
      const qMap = await tencentTask;
      const q = qMap.get(symbol) ?? null;
      if (!q && !isKnownEtf) {
        throw new ApiError('not_found', 'No company profile for that ticker.', 404);
      }
      const dir = lookupCompanyDirectory(symbol);
      const displayName = q?.name || dir?.name || MAJOR_ETFS[canon] || symbol;
      const looksLikeEtf = isKnownEtf || /\b(ETF|EXCHANGE TRADED|TRUST|INDEX FUND)\b/i.test(displayName);
      return {
        t: symbol,
        profile: {
          name: displayName,
          exchange: q?.exchange || null,
          currency: q?.currency || 'USD',
          sector: looksLikeEtf ? 'Exchange Traded Fund' : dir?.sector || null,
          industry: looksLikeEtf ? 'ETF' : dir?.industry || null,
          isEtf: looksLikeEtf,
          ceo: null, employees: null, city: null, ipoDate: null, website: null,
          description: looksLikeEtf
            ? `${displayName} (${symbol}) exchange-traded fund quote snapshot.`
            : `${displayName} (${symbol}) quote snapshot.`,
          marketCap: q?.marketCap ?? null, beta: null, lastDividend: q?.dividendPerShare ?? null,
        },
        metrics: {
          marketCap: q?.marketCap ?? null, enterpriseValue: null, revenueGrowth: null,
          operatingMargin: null, grossMargin: null, netMargin: null, roe: null, roa: null, debtToEquity: null,
          pe: q?.pe ?? null, evEbitda: null, ps: null, pb: q?.pb ?? null, pfcf: null, fcfYield: null,
          eps: q?.eps ?? null, high52: q?.high52 ?? null, low52: q?.low52 ?? null, beta: null,
          dividendYield: q?.dividendYield ?? null, dividendPerShare: q?.dividendPerShare ?? null,
        },
        analytics: null,
        years: [], quarters: [], ttm: {},
        missing: looksLikeEtf ? [] : ['income', 'balance', 'cash', 'ratios'],
        source: q ? 'Tencent' : 'Directory',
        asOf: new Date(clock()).toISOString(),
      };
    }

    const [subRes, xbrlRes, qRes] = await Promise.allSettled([
      getSecSubmissions(entry.cik),
      getNormalizedXbrl(entry.cik),
      tencentTask,
    ]);
    if (subRes.status === 'rejected' && xbrlRes.status === 'rejected') {
      throw subRes.reason instanceof ApiError ? subRes.reason : new ApiError('upstream', 'The data source did not answer.', 502);
    }

    const sub = subRes.status === 'fulfilled' ? subRes.value : { cik: entry.cik, name: entry.name, exchanges: [entry.exchange].filter(Boolean), recentFilings: [] };
    const xbrl = xbrlRes.status === 'fulfilled' ? xbrlRes.value : { currency: 'USD', years: [], quarters: [], ttm: {}, latestBalance: {} };
    const tencentQuote = qRes.status === 'fulfilled' ? qRes.value.get(symbol) ?? null : null;

    let fxRateToUsd = null;
    let fxAsOf = null;
    if (xbrl.currency && xbrl.currency !== 'USD') {
      const ecb = await getEcbUsdRates();
      if (ecb?.toUsd?.[xbrl.currency]) {
        fxRateToUsd = ecb.toUsd[xbrl.currency];
        fxAsOf = ecb.asOf;
      }
    }

    const dir = lookupCompanyDirectory(symbol);
    const sector = dir?.sector || sectorFromSic(sub.sic);
    const industry = dir?.industry || titleCase(sub.sicDescription);
    const rawMetrics = buildMetrics(xbrl, tencentQuote, fxRateToUsd);
    const appliedFx = rawMetrics._fxApplied;
    const { _fxApplied, ...metrics } = rawMetrics;
    const analytics = buildAnalytics(xbrl, metrics.marketCap, appliedFx, sector);

    const name = tencentQuote?.name || sub.name || dir?.name || entry.name || symbol;
    const exchange = tencentQuote?.exchange || sub.exchanges?.[0] || entry.exchange || null;
    const fyEndMonth = normalizeFiscalYearEnd(sub.fiscalYearEnd);
    const descParts = [`${name} (${symbol})`];
    if (exchange) descParts.push(`trades on ${exchange}`);
    if (industry) descParts.push(`in ${industry}`);
    let description = descParts.join(' ') + '.';
    if (sub.city) description += ` Headquartered in ${sub.city}.`;
    description += ` SEC CIK ${entry.cik}` + (fyEndMonth ? `; fiscal year ends in ${fyEndMonth}.` : '.');

    const missing = [];
    if (!xbrl.years.some(y => y.revenue != null || y.netIncome != null)) missing.push('income');
    if (!xbrl.years.some(y => y.assets != null || y.equity != null)) missing.push('balance');
    if (!xbrl.years.some(y => y.operatingCashFlow != null || y.freeCashFlow != null)) missing.push('cash');
    missing.push('ratios');

    const sources = [xbrl.years.length || xbrl.quarters.length ? 'SEC EDGAR XBRL' : null, tencentQuote ? 'Tencent' : null, fxRateToUsd ? 'ECB FX' : null].filter(Boolean);

    const result = {
      t: symbol,
      profile: {
        name,
        exchange,
        currency: xbrl.currency || 'USD',
        sector,
        industry,
        ceo: null,
        employees: null,
        city: sub.city || null,
        ipoDate: null,
        website: sub.website || null,
        description,
        marketCap: metrics.marketCap,
        beta: null,
        lastDividend: metrics.dividendPerShare,
      },
      metrics,
      analytics,
      years: xbrl.years,
      quarters: xbrl.quarters,
      ttm: xbrl.ttm,
      missing,
      source: sources.join(' + ') || 'SEC EDGAR XBRL',
      provenance: {
        cik: entry.cik,
        accountingStandard: xbrl.accountingStandard || null,
        ttmBasis: xbrl.ttmBasis || null,
        latestFilingDate: xbrl.latestFilingDate || null,
        ...(fxRateToUsd ? { fxRateToUsd: Number(fxRateToUsd.toFixed(6)), fxAsOf } : {}),
      },
      asOf: new Date(clock()).toISOString(),
    };
    setResponseCached(cacheKey, result, 30_000);
    return result;
  }

  async function peers(rawSymbol) {
    requireUserAgent();
    const symbol = String(rawSymbol || '').trim().toUpperCase();
    const cacheKey = `peers:${symbol}`;
    const cached = getResponseCached(cacheKey);
    if (cached) return cached;
    return singleFlight(cacheKey, () => computePeers(symbol, cacheKey));
  }

  async function computePeers(symbol, cacheKey) {
    const canon = canonicalTicker(symbol);
    let sic = null;
    if (!Object.hasOwn(US_COMPANIES, canon) && !Object.hasOwn(MAJOR_ETFS, canon)) {
      const entry = await resolveTicker(symbol);
      if (entry) {
        try { sic = (await withSoftTimeout(getSecSubmissions(entry.cik), 2000, null))?.sic ?? null; } catch {}
      }
    }
    const peerSymbols = findPeersForTicker(symbol, { sic, limit: 5 });
    const allSymbols = [symbol, ...peerSymbols];

    const quoteTask = readTencentCachedBatch(allSymbols);
    const xbrlTasks = allSymbols.map(async sym => {
      if (Object.hasOwn(MAJOR_ETFS, canonicalTicker(sym))) return null;
      const entry = await resolveTicker(sym);
      if (!entry) return null;
      return await withSoftTimeout(getNormalizedXbrl(entry.cik), 2800, null);
    });

    const [quoteMap, ...xbrlResults] = await Promise.all([
      quoteTask,
      ...xbrlTasks.map(task => task.then(value => ({ ok: true, value }), () => ({ ok: false, value: null }))),
    ]);

    const needsFx = xbrlResults.some(r => r.ok && r.value?.currency && r.value.currency !== 'USD');
    const ecb = needsFx ? await getEcbUsdRates() : null;

    const rows = allSymbols.map((sym, idx) => {
      const q = quoteMap.get(sym) ?? quoteMap.get(sym.replace('.', '-')) ?? null;
      const xbrl = xbrlResults[idx]?.ok ? xbrlResults[idx].value : null;
      const dir = lookupCompanyDirectory(sym);
      const fx = xbrl && xbrl.currency !== 'USD' ? ecb?.toUsd?.[xbrl.currency] ?? null : null;
      const m = xbrl ? buildMetrics(xbrl, q, fx) : {
        marketCap: q?.marketCap ?? null,
        revenueGrowth: null, operatingMargin: null,
        pe: q?.pe ?? null, evEbitda: null, ps: null, pb: q?.pb ?? null, fcfYield: null,
      };
      return {
        t: sym,
        name: q?.name || dir?.name || sym,
        marketCap: m.marketCap,
        revenueGrowth: m.revenueGrowth,
        operatingMargin: m.operatingMargin,
        pe: m.pe,
        evEbitda: m.evEbitda,
        ps: m.ps,
        pb: m.pb,
        fcfYield: m.fcfYield,
      };
    });

    const result = {
      t: symbol,
      peers: rows,
      source: needsFx && ecb ? 'SEC EDGAR XBRL + Tencent + ECB FX' : 'SEC EDGAR XBRL + Tencent',
      asOf: new Date(clock()).toISOString(),
    };
    setResponseCached(cacheKey, result, 30_000);
    return result;
  }

  async function analysts(rawSymbol) {
    requireUserAgent();
    const symbol = String(rawSymbol || '').trim().toUpperCase();
    return {
      t: symbol,
      months: [],
      available: false,
      reason: 'analyst_consensus_requires_licensed_feed',
      source: null,
      asOf: new Date(clock()).toISOString(),
    };
  }

  return { search, news, fundamentals, peers, analysts };
}
