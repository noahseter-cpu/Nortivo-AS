// Netlify Scheduled Function: polls OKX public swap liquidation orders every 5 minutes
// and stores rolling per-coin liquidation totals & cascades in Supabase (zero Cloudflare Durable Objects).
import { SYSTEM_OWNER, updateRecord } from '../product/providers-core.mjs';

export const config = { schedule: '*/5 * * * *' };

const OKX_INSTRUMENTS = 'https://www.okx.com/api/v5/public/instruments?instType=SWAP';
const OKX_LIQUIDATIONS = 'https://www.okx.com/api/v5/public/liquidation-orders?instType=SWAP&state=filled&limit=100';
const OKX_UNDERLYINGS = ['BTC-USDT', 'ETH-USDT', 'SOL-USDT', 'XRP-USDT', 'DOGE-USDT', 'SUI-USDT', 'AVAX-USDT', 'LINK-USDT', 'ADA-USDT', 'BNB-USDT'];
const WINDOW_MS = 24 * 3600 * 1000;
const BUCKET_MS = 5 * 60 * 1000;
const MAX_CASCADES = 30;
export const OKX_SNAPSHOT_KEY = 'okx_liquidations_snapshot';

export function coinOfInst(instId) {
  return String(instId || '').split('-')[0].replace(/^1000+/, '') || String(instId || '');
}

export function specsFromInstruments(list) {
  const specs = {};
  for (const item of list || []) {
    specs[item.instId] = {
      inverse: item.ctType === 'inverse',
      val: (Number(item.ctVal) || 0) * (Number(item.ctMult) || 1),
    };
  }
  return specs;
}

export function closureFromOkx(instId, detail, specs) {
  const spec = specs[instId];
  if (!spec) return null;
  const sz = Number(detail.sz);
  const px = Number(detail.bkPx);
  const ts = Number(detail.ts);
  if (!(sz > 0) || !(px > 0) || !Number.isFinite(ts)) return null;
  const v = spec.inverse ? sz * spec.val : sz * spec.val * px;
  const side = detail.posSide === 'long' || (detail.posSide === 'net' && detail.side === 'sell')
    ? 'L'
    : detail.posSide === 'short' || (detail.posSide === 'net' && detail.side === 'buy')
      ? 'S'
      : null;
  return side ? { coin: coinOfInst(instId), side, v: Math.round(v), at: px, ts } : null;
}

export function summarizeLiquidations(events, now) {
  const cutoff = now - WINDOW_MS;
  const kept = (events || []).filter(e => e && Number.isFinite(e.ts) && e.ts >= cutoff);
  const spans = { '1h': 3600e3, '4h': 4 * 3600e3, '12h': 12 * 3600e3, '24h': 24 * 3600e3 };
  const byWindow = {};
  for (const [label, span] of Object.entries(spans)) {
    const coins = {};
    for (const e of kept) {
      if (now - e.ts > span) continue;
      const entry = coins[e.coin] || { L: 0, S: 0, total: 0 };
      entry[e.side] += e.v;
      entry.total += e.v;
      coins[e.coin] = entry;
    }
    byWindow[label] = Object.entries(coins)
      .sort((a, b) => b[1].total - a[1].total)
      .slice(0, 30)
      .map(([c, x]) => ({ c, L: Math.round(x.L), S: Math.round(x.S), total: Math.round(x.total) }));
  }

  // Group into 30-second windows by side to detect cascades >= $1M
  const buckets = new Map();
  for (const e of kept) {
    const slot = Math.floor(e.ts / 30_000) * 30_000;
    const key = `${slot}:${e.side}`;
    const b = buckets.get(key) || { id: `${slot}-${e.side}`, start: slot, side: e.side, total: 0, count: 0, coins: {} };
    b.total += e.v;
    b.count += 1;
    b.coins[e.coin] = (b.coins[e.coin] || 0) + e.v;
    buckets.set(key, b);
  }
  const cascades = [...buckets.values()]
    .filter(b => b.total >= 1_000_000)
    .sort((a, b) => b.start - a.start)
    .slice(0, MAX_CASCADES)
    .map(b => ({
      id: b.id,
      src: 'OKX',
      start: b.start,
      side: b.side,
      total: Math.round(b.total),
      count: b.count,
      lead: Object.entries(b.coins).sort((a, b) => b[1] - a[1])[0]?.[0] || 'BTC',
    }));

  return {
    source: 'OKX',
    updatedAt: new Date(now).toISOString(),
    since: kept.length ? Math.min(...kept.map(e => e.ts)) : now,
    bucketMs: BUCKET_MS,
    windows: byWindow,
    cascades,
  };
}

export async function pollOkxLiquidations({ fetcher = fetch, clock = Date.now } = {}) {
  const now = clock();
  const instRes = await fetcher(OKX_INSTRUMENTS, {
    headers: { Accept: 'application/json', 'User-Agent': 'NortivoEngine/1.0 (+https://nortivo.no)' },
    signal: AbortSignal.timeout(8000),
  });
  if (!instRes.ok) throw new Error(`OKX instruments returned ${instRes.status}`);
  const specs = specsFromInstruments((await instRes.json()).data);

  const settled = await Promise.allSettled(
    OKX_UNDERLYINGS.map(async uly => {
      const res = await fetcher(`${OKX_LIQUIDATIONS}&uly=${encodeURIComponent(uly)}`, {
        headers: { Accept: 'application/json', 'User-Agent': 'NortivoEngine/1.0 (+https://nortivo.no)' },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return [];
      const payload = await res.json();
      const rows = [];
      for (const order of payload?.data || []) {
        for (const d of order.details || []) {
          const c = closureFromOkx(order.instId, d, specs);
          if (c) rows.push(c);
        }
      }
      return rows;
    }),
  );

  const events = settled.flatMap(r => (r.status === 'fulfilled' ? r.value : []));
  return { events, summary: summarizeLiquidations(events, now) };
}

export function createOkxLiquidationsCron({
  env = process.env,
  fetcher = fetch,
  clock = Date.now,
  storeFactory,
} = {}) {
  return async function runOkxLiquidationsCron() {
    const now = clock();
    const { events } = await pollOkxLiquidations({ fetcher, clock });
    const store = storeFactory
      ? await storeFactory({ env, fetcher })
      : (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY)
        ? (await import('../terminal/store.mjs')).createSupabaseStore(env, fetcher).product
        : null;

    if (!store) {
      return { stored: false, reason: 'STORAGE_NOT_CONFIGURED', summary: summarizeLiquidations(events, now) };
    }

    const updated = await updateRecord(store, 'jobs', OKX_SNAPSHOT_KEY, SYSTEM_OWNER, previous => {
      const prior = Array.isArray(previous?.events) ? previous.events : [];
      const seen = new Set();
      const merged = [...prior, ...events]
        .filter(e => e && Number.isFinite(e.ts) && now - e.ts <= WINDOW_MS)
        .filter(e => {
          const k = `${e.coin}:${e.side}:${e.ts}:${e.v}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .slice(-4000);
      return { events: merged, summary: summarizeLiquidations(merged, now) };
    });

    return { stored: true, eventsCount: updated.events.length, summary: updated.summary };
  };
}

export default createOkxLiquidationsCron();
