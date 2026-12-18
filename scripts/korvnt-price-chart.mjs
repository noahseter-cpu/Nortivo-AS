import { readFileSync } from 'node:fs';

// The nine symbols on Nortivo's market tape. Save trading sessions only.
// The snapshot uses unadjusted daily USD closes from Yahoo Finance's chart data.
const companies = {
  SPY: 'SPDR S&P 500 ETF', QQQ: 'Invesco QQQ', NVDA: 'Nvidia', AAPL: 'Apple',
  MSFT: 'Microsoft', GOOGL: 'Alphabet', AMZN: 'Amazon', META: 'Meta', TSLA: 'Tesla'
};

export function priceChart() {
  const { dates, closes, source } = JSON.parse(readFileSync(new URL('korvnt-share-prices.json', import.meta.url), 'utf8'));
  const day = dates.at(-1);
  if (dates.length < 2 || !dates.every((d,i) => /^\d{4}-\d{2}-\d{2}$/.test(d) && (!i || d > dates[i-1]))) {
    throw new Error('Invalid trading sessions in KORVNT daily prices');
  }
  const dayLabel = new Date(day).toLocaleDateString('en-GB', { dateStyle:'medium', timeZone:'UTC' });
  const quotes = Object.entries(companies).map(([ticker, name]) => {
    const values = closes[ticker];
    if (values?.length !== dates.length || !values.every(value => Number.isFinite(value) && value > 0)) {
      throw new Error('Missing KORVNT daily prices for ' + ticker);
    }
    return `<button type="button" data-ticker="${ticker}" data-market="${ticker === 'SPY' ? 'AMEX' : 'NASDAQ'}:${ticker}" data-name="${name.replace('&','&amp;')}" aria-pressed="${ticker === 'AAPL'}">
      <span>${ticker}</span>$${values.at(-1).toFixed(2)}</button>`;
  }).join('');
  const choices = Object.keys(companies).map(ticker => `<option value="${ticker}">${ticker}</option>`).join('');
  return `<section class="lm-prices" aria-labelledby="lm-price-title">
    <p class="lm-unavailable" hidden></p>
    <div class="lm-rail">
      <button type="button" class="lm-step" data-step="-1" aria-label="Previous symbol" aria-controls="lm-price-title" hidden>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m10 3-5 5 5 5" stroke="currentColor" fill="none" stroke-width="1.4"/></svg>
      </button>
      <div class="lm-list" role="group" aria-label="US closing prices, ${dayLabel}">${quotes}</div>
      <button type="button" class="lm-step" data-step="1" aria-label="Next symbol" aria-controls="lm-price-title" hidden>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" stroke="currentColor" fill="none" stroke-width="1.4"/></svg>
      </button>
    </div>
    <div class="lm-price-head">
      <div class="lm-summary">
        <div class="lm-primary">
          <h2 id="lm-price-title">Apple · AAPL</h2>
          <div class="lm-price-read"><strong>$${closes.AAPL.at(-1).toFixed(2)}</strong><span data-return></span></div>
        </div>
        <div class="lm-secondary" hidden>
          <h3></h3>
          <div class="lm-peer-read"><strong></strong><span data-peer-return></span></div>
        </div>
        <div class="lm-asof"><time datetime="${day}">${dayLabel}</time><span data-since></span></div>
      </div>
      <div class="lm-controls">
        <div class="lm-compare">
          <label>
            <select aria-label="Compare price changes with another symbol"><option value="">Compare</option>${choices}</select>
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="m2 4 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>
          </label>
          <button type="button" aria-label="Remove comparison" hidden>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="m2 2 10 10M12 2 2 12" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>
          </button>
        </div>
        <div class="lm-ranges" role="group" aria-label="Chart period">
          ${['1W','1M','3M','1Y'].map(label=>`<button type="button" aria-pressed="${label === '3M'}">${label}</button>`).join('')}
        </div>
      </div>
    </div>
    <div class="lm-trace">
      <svg aria-hidden="true" viewBox="0 0 1000 300" preserveAspectRatio="none">
        <defs><linearGradient id="lm-gold" x2="0" y2="1"><stop stop-color="#f3dcc1" stop-opacity=".21"/><stop offset="1" stop-color="#cdb698" stop-opacity="0"/></linearGradient></defs>
        <path class="lm-area" fill="url(#lm-gold)"/>
        <path class="lm-zero" vector-effect="non-scaling-stroke" stroke="#cddded" stroke-opacity=".32"/>
        <path class="lm-curve" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" fill="none" stroke="var(--lm-primary)" stroke-width="1.8"/>
        <path class="lm-peer" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-dasharray="5 4" fill="none" stroke="var(--lm-peer)" stroke-width="1.8"/>
      </svg>
      <span class="lm-scale" aria-hidden="true"><span></span><span></span><span></span></span>
      <span class="lm-cursor" aria-hidden="true"><span></span><span hidden></span></span>
      <input type="range" min="0" aria-label="Daily closing price" aria-description="Use the arrow keys to compare trading days. End returns to the latest close.">
      <div class="lm-dates" aria-hidden="true"><span></span><span></span><span></span></div>
    </div>
    <div class="lm-price-by">
      <span>${source} · Daily closes in USD through <time datetime="${day}">${dayLabel}</time></span>
      <button type="button" data-ck-open>TradingView settings</button>
    </div>
    <script type="application/json" id="lm-price-data">${JSON.stringify({ dates, closes })}</script>
  </section>`;
}
