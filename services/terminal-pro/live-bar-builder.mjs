const INTERVAL_WIDTHS = Object.freeze({
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
});

const DEFAULT_INTERVALS = Object.freeze(['1m', '5m', '15m']);

function cloneSnapshot(bar, interval, { complete, provisional }) {
  const vwap = bar.volume > 0
    ? bar.dollarVolume / bar.volume
    : bar.tradeCount > 0 ? bar.tickPriceSum / bar.tradeCount : bar.close;
  return {
    time: new Date(bar.bucketStart).toISOString(),
    interval,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    volume: bar.volume,
    vwap,
    tradeCount: bar.tradeCount,
    complete,
    provisional,
  };
}

/**
 * Deterministic tick-to-OHLCV live bar aggregator.
 * Builds forming candles marked { complete: false, provisional: true } and
 * freezes completed candles into a bounded ring buffer on interval rollover.
 */
export function createLiveBarAggregator({ intervals = DEFAULT_INTERVALS, maxClosed = 60 } = {}) {
  const activeIntervals = intervals.filter(name => Object.hasOwn(INTERVAL_WIDTHS, name));
  if (!activeIntervals.length) throw new RangeError('Provide at least one supported interval (1m, 5m, 15m).');
  const limit = Number.isInteger(maxClosed) && maxClosed >= 0 ? maxClosed : 60;
  const lastPrice = new Map();
  const lastAt = new Map();
  const state = new Map();

  function getBucketMap(instrumentId) {
    let map = state.get(instrumentId);
    if (!map) {
      map = new Map();
      state.set(instrumentId, map);
    }
    return map;
  }

  function ingest(instrumentId, { price, size = 0, at } = {}) {
    const priceNum = Number(price);
    if (!instrumentId || !Number.isFinite(priceNum) || priceNum <= 0 || !Number.isSafeInteger(at) || at <= 0) {
      return null;
    }
    const rawSize = Number(size);
    const validSize = Number.isFinite(rawSize) && rawSize > 0 ? rawSize : 0;

    const prevAt = lastAt.get(instrumentId);
    if (prevAt !== undefined && at < prevAt) {
      const byInterval = state.get(instrumentId);
      const formingOut = {};
      if (byInterval) {
        for (const interval of activeIntervals) {
          const active = byInterval.get(interval)?.active;
          if (active) formingOut[interval] = cloneSnapshot(active, interval, { complete: false, provisional: true });
        }
      }
      return { tickDirection: 'flat', forming: formingOut };
    }
    const prevPrice = lastPrice.get(instrumentId);
    const tickDirection = prevPrice === undefined
      ? 'flat'
      : priceNum > prevPrice ? 'up' : priceNum < prevPrice ? 'down' : 'flat';
    lastPrice.set(instrumentId, priceNum);
    lastAt.set(instrumentId, at);

    const byInterval = getBucketMap(instrumentId);
    const formingOut = {};

    for (const interval of activeIntervals) {
      const widthMs = INTERVAL_WIDTHS[interval];
      const bucketStart = Math.floor(at / widthMs) * widthMs;
      let slot = byInterval.get(interval);
      if (!slot) {
        slot = { active: null, closed: [] };
        byInterval.set(interval, slot);
      }

      if (slot.active && bucketStart < slot.active.bucketStart) {
        formingOut[interval] = cloneSnapshot(slot.active, interval, { complete: false, provisional: true });
        continue;
      }

      if (!slot.active || bucketStart > slot.active.bucketStart) {
        if (slot.active && limit > 0) {
          slot.closed.push(cloneSnapshot(slot.active, interval, { complete: true, provisional: false }));
          if (slot.closed.length > limit) slot.closed.shift();
        }
        slot.active = {
          bucketStart,
          open: priceNum,
          high: priceNum,
          low: priceNum,
          close: priceNum,
          volume: validSize,
          dollarVolume: priceNum * validSize,
          tickPriceSum: priceNum,
          tradeCount: 1,
          firstTickAt: at,
          lastTickAt: at,
        };
      } else {
        const bar = slot.active;
        if (priceNum > bar.high) bar.high = priceNum;
        if (priceNum < bar.low) bar.low = priceNum;
        bar.close = priceNum;
        bar.volume += validSize;
        bar.dollarVolume += priceNum * validSize;
        bar.tickPriceSum += priceNum;
        bar.tradeCount += 1;
        if (at < bar.firstTickAt) bar.firstTickAt = at;
        if (at > bar.lastTickAt) bar.lastTickAt = at;
      }

      formingOut[interval] = cloneSnapshot(slot.active, interval, { complete: false, provisional: true });
    }

    return { tickDirection, forming: formingOut };
  }

  function forming(instrumentId, interval = '1m') {
    const active = state.get(instrumentId)?.get(interval)?.active;
    return active ? cloneSnapshot(active, interval, { complete: false, provisional: true }) : null;
  }

  function closed(instrumentId, interval = '1m') {
    const list = state.get(instrumentId)?.get(interval)?.closed;
    return list ? list.slice() : [];
  }

  function clear(instrumentId) {
    state.delete(instrumentId);
    lastPrice.delete(instrumentId);
    lastAt.delete(instrumentId);
  }

  function reset() {
    state.clear();
    lastPrice.clear();
    lastAt.clear();
  }

  return { ingest, forming, closed, clear, reset };
}
