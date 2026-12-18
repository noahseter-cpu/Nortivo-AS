import { readTencentQuoteBatch } from './tencent-quote.mjs';
import { usMarketSession } from './us-market-session.mjs';

const tickerPattern = /^[A-Z][A-Z0-9.-]{0,9}$/;
const hosts = new Set(['nortivo.no', 'www.nortivo.no']);
const encoder = new TextEncoder();
const headers = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'private, no-store, no-transform',
  'X-Content-Type-Options': 'nosniff',
};
const hello = { type: 'hello', provider: 'tencent', interval: 1 };
const unavailable = { type: 'unavailable' };
const intervalMs = 1000;
// Match the company profile's live label. A frozen feed must yield to snapshot fallback.
const maxLiveAgeMs = 10_000;
const maxConnections = 22;
const connectionsPerAddress = 4;
const maxStreamMs = 25 * 60_000;

function event(data) {
  return encoder.encode(`data: ${JSON.stringify(data)}\n\n`);
}

function closed(session) {
  return { type: 'closed', retryAt: session.nextOpen };
}

function endStream(state) {
  return new Response(event(state), { headers });
}

// A shared ticker batch per warm instance keeps the upstream request rate fixed
// as viewers join. The regular snapshot keeps its separate durable budget.
export function createCompanyQuoteStream({
  clock = Date.now,
  fetcher = fetch,
  previewOrigin,
  marketSession = usMarketSession,
  timers = { setTimeout, clearTimeout },
} = {}) {
  if (previewOrigin && !/^http:\/\/nortivo\.localhost:\d{4,5}$/.test(previewOrigin)) {
    throw new Error('Expected a local Nortivo preview origin.');
  }
  const subscribers = new Set();
  const perAddress = new Map();
  const lastTimes = new Map();
  let timer;
  let polling = false;
  let startedAt = -Infinity;
  let upstreamFailures = 0;
  let upstreamRetryAt = 0;

  function schedule() {
    if (polling || timer != null || subscribers.size === 0) return;
    timer = timers.setTimeout(poll, Math.max(0, startedAt + intervalMs - clock()));
  }

  function release(subscriber) {
    if (!subscribers.delete(subscriber)) return;
    const count = perAddress.get(subscriber.address) - 1;
    if (count) perAddress.set(subscriber.address, count);
    else perAddress.delete(subscriber.address);
    if (![...subscribers].some(current => current.ticker === subscriber.ticker)) {
      lastTimes.delete(subscriber.ticker);
    }
    if (subscribers.size === 0 && timer != null) {
      timers.clearTimeout(timer);
      timer = undefined;
    }
  }

  function send(subscriber, data) {
    if (subscriber.controller.desiredSize <= 0) {
      subscriber.finish();
      return;
    }
    subscriber.controller.enqueue(event(data));
  }

  async function poll() {
    timer = undefined;
    if (subscribers.size === 0) return;
    polling = true;
    startedAt = clock();
    try {
      const session = marketSession(startedAt);
      if (!session.open) {
        for (const subscriber of subscribers) subscriber.finish(closed(session));
        return;
      }

      const tickers = [...new Set([...subscribers].map(subscriber => subscriber.ticker))];
      let quotes;
      try {
        quotes = await readTencentQuoteBatch(tickers, { fetcher, clock });
        upstreamFailures = 0;
      } catch (error) {
        upstreamFailures++;
        const retryAfter = error.details?.retryAfterSeconds;
        if (retryAfter || upstreamFailures >= 3) {
          upstreamRetryAt = clock() + (retryAfter || 30) * 1000;
          for (const subscriber of subscribers) subscriber.finish(unavailable);
          return;
        }
        quotes = new Map();
      }
      const now = clock();
      const currentSession = marketSession(now);
      for (const subscriber of subscribers) {
        if (!currentSession.open) {
          subscriber.finish(closed(currentSession));
          continue;
        }
        // A viewer joining mid-request may watch a ticker absent from this batch.
        if (!tickers.includes(subscriber.ticker)) continue;
        const quote = quotes.get(subscriber.ticker);
        if (quote && now - quote.time * 1000 <= maxLiveAgeMs && quote.time >= (lastTimes.get(subscriber.ticker) ?? 0)) {
          lastTimes.set(subscriber.ticker, quote.time);
          subscriber.misses = 0;
          send(subscriber, {
            type: 'tick', ts: Math.floor(now / 1000), provider: 'tencent',
            data: { [subscriber.ticker]: quote },
          });
        } else if (++subscriber.misses >= 4) {
          subscriber.finish(unavailable);
        }
      }
    } finally {
      polling = false;
      schedule();
    }
  }

  return function companyQuoteStream(request, context) {
    const url = new URL(request.url);
    const isPreview = context?.deploy?.context === 'deploy-preview' &&
      url.hostname.endsWith('--vermillion-mousse-5e3749.netlify.app');
    if (previewOrigin ? url.origin !== previewOrigin : !hosts.has(url.hostname) && !isPreview) return new Response(null, { status: 404 });
    if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } });
    const origin = request.headers.get('origin');
    const fetchSite = request.headers.get('sec-fetch-site');
    if ((origin && origin !== url.origin) || fetchSite === 'cross-site' || fetchSite === 'same-site') {
      return new Response(null, { status: 403 });
    }
    const ticker = url.searchParams.get('t')?.trim().toUpperCase();
    if (!tickerPattern.test(ticker ?? '')) return new Response(null, { status: 400 });
    const session = marketSession(clock());
    if (!session.open) return endStream(closed(session));

    const address = context?.ip;
    if (clock() < upstreamRetryAt || !address || subscribers.size >= maxConnections ||
        (perAddress.get(address) ?? 0) >= connectionsPerAddress) {
      return endStream(unavailable);
    }

    let cleanUp;
    const body = new ReadableStream({
      start(controller) {
        const subscriber = { ticker, address, controller, misses: 0, finish };
        const timeout = timers.setTimeout(() => finish({ type: 'renew' }), maxStreamMs);
        function onAbort() {
          finish();
        }
        function finish(data) {
          if (!subscribers.has(subscriber)) return;
          if (data && controller.desiredSize > 0) controller.enqueue(event(data));
          cleanUp();
          controller.close();
        }
        cleanUp = () => {
          release(subscriber);
          timers.clearTimeout(timeout);
          request.signal.removeEventListener('abort', onAbort);
        };
        subscribers.add(subscriber);
        perAddress.set(address, (perAddress.get(address) ?? 0) + 1);
        request.signal.addEventListener('abort', onAbort, { once: true });
        if (request.signal.aborted) {
          finish();
          return;
        }
        controller.enqueue(event(hello));
        schedule();
      },
      cancel() {
        cleanUp?.();
      },
    }, { highWaterMark: 4 });
    return new Response(body, { headers });
  };
}
