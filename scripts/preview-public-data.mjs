import { createResearchCache } from '../netlify/research/cache.mjs';
import { createSec } from '../services/market-data/providers/sec.mjs';
import { createTransport } from '../services/market-data/transport.mjs';
import { readMarketTape } from '../netlify/functions/market-edition-data.mjs';
import { readTencentQuote } from '../netlify/research/tencent-quote.mjs';

// Public SEC contact approved for Nortivo's automated requests. No local
// environment secrets, signed-in sessions or remote account stores are used.
export function previewPublicData({ clock = Date.now, fetcher = fetch } = {}) {
  const env = { SEC_USER_AGENT: 'Nortivo Research support@nortivo.no' };
  const store = createResearchCache(clock);
  const transport = createTransport({ store, clock, fetcher, timeoutMs: 3500 });
  const sec = createSec({ transport, clock, userAgent: env.SEC_USER_AGENT });

  const previewFeeds = {
    tape: () => readMarketTape(fetcher, clock),
    quote: symbol => readTencentQuote(symbol, { fetcher, clock }),
    async search(q) {
      const { data, meta } = await sec.instruments({ q, limit: 10 });
      return { q, results: data.map(({ symbol, name }) => ({ t: symbol, name })), asOf: meta.retrievedAt };
    },
    async news(t) {
      // Show dated, source-linked disclosures in the absence of a licensed news feed.
      const { data, meta } = await sec.filings({ symbol: t, limit: 100 });
      const now = clock();
      const items = data.filter(filing => {
        const accepted = Date.parse(filing.acceptedAt);
        return accepted <= now && accepted >= now - 7 * 86_400_000;
      }).slice(0, 20).map(filing => ({
        title: t + ' · SEC Form ' + filing.form,
        source: 'SEC EDGAR',
        time: Date.parse(filing.acceptedAt) / 1000,
        url: filing.sourceUrl,
      }));
      return { t, items, asOf: meta.retrievedAt, coverage: 'SEC filings' };
    },
  };
  return {
    env, previewFeeds,
    reserve() {
      store.claim('analyzer', { second: 3, minute: 90 });
      return true;
    },
  };
}
