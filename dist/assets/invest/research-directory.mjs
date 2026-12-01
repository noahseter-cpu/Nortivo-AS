// A bounded research list. EDGAR issuer identifiers are stable; this is not a live ranking.
export const researchCompanies = Object.freeze([
  ['AAPL', 'Apple Inc.', 'Nasdaq', 'Consumer electronics', '0000320193', 'equity'],
  ['MSFT', 'Microsoft Corporation', 'Nasdaq', 'Software and cloud', '0000789019', 'equity'],
  ['NVDA', 'NVIDIA Corporation', 'Nasdaq', 'Semiconductors', '0001045810', 'equity'],
  ['AMZN', 'Amazon.com, Inc.', 'Nasdaq', 'Retail and cloud', '0001018724', 'equity'],
  ['GOOGL', 'Alphabet Inc.', 'Nasdaq', 'Internet services', '0001652044', 'equity'],
  ['META', 'Meta Platforms, Inc.', 'Nasdaq', 'Social platforms', '0001326801', 'equity'],
  ['TSLA', 'Tesla, Inc.', 'Nasdaq', 'Vehicles and energy', '0001318605', 'equity'],
  ['SPY', 'State Street SPDR S&P 500 ETF Trust', 'NYSE Arca', 'Index fund', '0000884394', 'etf'],
].map(([symbol, name, exchange, industry, cik, type]) => Object.freeze({
  symbol, name, exchange, industry, cik, type,
  sourceUrl: 'https://www.sec.gov/edgar/browse/?CIK=' + Number(cik),
})));
