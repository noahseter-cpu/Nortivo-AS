import { createResearchCache } from '../netlify/research/cache.mjs';
import { createOpenMarketEngine } from '../netlify/research/open-market-engine.mjs';
import { readMarketTape } from '../netlify/functions/market-edition-data.mjs';
import { readTencentQuote } from '../netlify/research/tencent-quote.mjs';

// Public SEC contact approved for Nortivo's automated requests. No local
// environment secrets, signed-in sessions or remote account stores are used.
export function previewPublicData({ clock = Date.now, fetcher = fetch } = {}) {
  const env = { SEC_USER_AGENT: 'Nortivo Research support@nortivo.no' };
  const store = createResearchCache(clock);
  const openEngine = createOpenMarketEngine({ userAgent: env.SEC_USER_AGENT, fetcher, clock, store });

  const previewFeeds = {
    tape: () => readMarketTape(fetcher, clock),
    quote: symbol => readTencentQuote(symbol, { fetcher, clock }),
    search: q => openEngine.search(q),
    news: t => openEngine.news(t),
    fundamentals: t => openEngine.fundamentals(t),
    peers: t => openEngine.peers(t),
    analysts: t => openEngine.analysts(t),
  };
  return {
    env, previewFeeds,
    reserve() {
      store.claim('analyzer', { second: 3, minute: 90 });
      return true;
    },
  };
}
