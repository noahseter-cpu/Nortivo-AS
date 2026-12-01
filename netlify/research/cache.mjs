import { ApiError } from '../../services/market-data/core.mjs';

// Provider request pacing and quotas here are per warm function instance. A
// bounded memory store avoids opening a database from a public read function.
const byteLimit = 24_000_000;
const periods = { second: 1000, minute: 60_000, day: 86_400_000 };

export function createResearchCache(clock) {
  const entries = new Map(), quota = new Map(), health = new Map();
  let retainedBytes = 0;
  function remove(key) {
    retainedBytes -= entries.get(key).bytes;
    entries.delete(key);
  }

  return {
    get(key) {
      const entry = entries.get(key);
      if (!entry) return null;
      if (entry.expiresAt <= clock()) {
        remove(key);
        return null;
      }
      entries.delete(key);
      entries.set(key, entry);
      return { body: entry.body, fetchedAt: new Date(entry.fetchedAt).toISOString(), ageMs: clock() - entry.fetchedAt };
    },
    put(key, _provider, body, ttlMs, fetchedAt) {
      const bytes = Buffer.byteLength(typeof body === 'string' ? body : JSON.stringify(body));
      if (bytes > byteLimit) return;
      if (entries.has(key)) remove(key);
      while (retainedBytes + bytes > byteLimit || entries.size >= 20) {
        remove(entries.keys().next().value);
      }
      entries.set(key, { body, bytes, fetchedAt, expiresAt: fetchedAt + ttlMs });
      retainedBytes += bytes;
    },
    claim(provider, limits) {
      const now = clock();
      const next = Object.entries(limits).map(([period, limit]) => {
        const size = periods[period];
        const starts = Math.floor(now / size) * size;
        const key = provider + ':' + period;
        const previous = quota.get(key);
        const used = previous?.starts === starts ? previous.used + 1 : 1;
        if (used > limit) {
          throw new ApiError('rate_limited', 'The upstream request allowance is temporarily exhausted.', 429, {
            retryAfterSeconds: Math.max(1, Math.ceil((starts + size - now) / 1000)),
          });
        }
        return [key, { starts, used }];
      });
      for (const [key, value] of next) quota.set(key, value);
    },
    health(provider, update) {
      const current = health.get(provider) || {};
      if (!update) return current;
      const next = { ...current, ...update };
      health.set(provider, next);
      return next;
    },
  };
}
