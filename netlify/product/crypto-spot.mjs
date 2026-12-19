import { randomUUID } from 'node:crypto';
import { fail, commandDigest } from '../terminal/security.mjs';
import { deriveEntitlements } from './entitlements.mjs';
import { change, requestId } from './providers-core.mjs';
import { cryptoInstrument } from './nortivo-crypto-live.mjs';

export const CRYPTO_SPOT_STARTING_CASH_USD = 100_000;
export const CRYPTO_SPOT_FEE_BPS = 10; // 0.10% simulated spot fee
const MAX_FILLS = 50;
const KEY_PREFIX = 'crypto-spot:';

const round2 = value => Math.round(value * 100) / 100;
const round8 = value => Math.round(value * 1e8) / 1e8;

function defaultWallet(now) {
  return {
    cashUsd: CRYPTO_SPOT_STARTING_CASH_USD,
    startingCashUsd: CRYPTO_SPOT_STARTING_CASH_USD,
    positions: {},
    fills: [],
    realizedPnlUsd: 0,
    updatedAt: now,
  };
}

function formatWallet(raw, now) {
  const w = raw && typeof raw === 'object' ? raw : defaultWallet(now);
  const positions = Object.values(w.positions || {})
    .filter(p => p && Number(p.quantity) > 1e-8)
    .map(p => ({
      pair: p.pair,
      symbol: p.symbol,
      quantity: round8(Number(p.quantity)),
      avgCostUsd: Number(p.avgCostUsd),
    }));
  return {
    cashUsd: round2(Number(w.cashUsd ?? CRYPTO_SPOT_STARTING_CASH_USD)),
    startingCashUsd: round2(Number(w.startingCashUsd ?? CRYPTO_SPOT_STARTING_CASH_USD)),
    realizedPnlUsd: round2(Number(w.realizedPnlUsd ?? 0)),
    positions,
    fills: Array.isArray(w.fills) ? w.fills.slice(-MAX_FILLS) : [],
    updatedAt: w.updatedAt ?? now,
  };
}

function assertProAccess(ctx) {
  const tier = (ctx.entitlements || deriveEntitlements(ctx.account || {}, ctx.now)).tier;
  if (tier !== 'pro' || ctx.account?.disabled || ctx.account?.deletionRequest) {
    fail('UPGRADE_REQUIRED', 'Crypto paper trading requires Terminal Pro.', 403);
  }
}

export async function cryptoSpotAction(ctx, body, providers, operation) {
  await ctx.requireFeature('market.read');
  assertProAccess(ctx);
  const owner = ctx.user.id;
  const key = KEY_PREFIX + owner;
  const now = ctx.clock?.() ?? ctx.now;

  if (operation === 'spot_state') {
    const row = await ctx.store.get('jobs', key);
    if (row && row.ownerId !== owner) fail('NOT_FOUND', 'This record is unavailable.', 404);
    return {
      mode: 'paper',
      executionEligible: false,
      feeBps: CRYPTO_SPOT_FEE_BPS,
      wallet: formatWallet(row?.value, now),
    };
  }

  const token = requestId(body?.requestId);
  const receiptKey = `${key}:${token}`;
  const digest = commandDigest({ operation, ...body });
  await ctx.rate('crypto-spot', owner, 30, 60_000);

  const prior = await ctx.store.get('receipts', receiptKey);
  if (prior) {
    if (prior.ownerId !== owner || prior.value?.digest !== digest) {
      fail('IDEMPOTENCY_CONFLICT', 'That request ID was already used for another crypto trade.', 409);
    }
    return prior.value.result;
  }

  if (operation === 'spot_reset') {
    for (let attempt = 0; attempt < 5; attempt++) {
      const existing = await ctx.store.get('receipts', receiptKey);
      if (existing) {
        if (existing.ownerId !== owner || existing.value?.digest !== digest) {
          fail('IDEMPOTENCY_CONFLICT', 'That request ID was already used for another crypto trade.', 409);
        }
        return existing.value.result;
      }
      const row = await ctx.store.get('jobs', key);
      if (row && row.ownerId !== owner) fail('NOT_FOUND', 'This record is unavailable.', 404);
      const next = defaultWallet(now);
      const result = {
        mode: 'paper',
        executionEligible: false,
        feeBps: CRYPTO_SPOT_FEE_BPS,
        wallet: formatWallet(next, now),
      };
      const commit = await ctx.store.transact([
        change('jobs', key, owner, row, next),
        change('receipts', receiptKey, owner, null, { digest, result, at: now }, now + 86_400_000),
      ]);
      if (commit.status === 'applied') return result;
    }
    fail('CONCURRENT_UPDATE', 'Your paper crypto wallet changed. Retry with a new request.', 409);
  }

  if (operation !== 'spot_buy' && operation !== 'spot_sell') {
    fail('INVALID_REQUEST', 'Unsupported crypto spot operation.', 400);
  }

  const item = cryptoInstrument(body?.pair ?? body?.instrumentId);
  const quote = await providers.cryptoQuotes({ pair: item.pair });
  const fillPrice = operation === 'spot_buy'
    ? (Number(quote?.ask) > 0 ? Number(quote.ask) : Number(quote?.price))
    : (Number(quote?.bid) > 0 ? Number(quote.bid) : Number(quote?.price));

  if (!Number.isFinite(fillPrice) || fillPrice <= 0) {
    fail('PROVIDER_UNAVAILABLE', `Live crypto quote unavailable for ${item.pair}.`, 503);
  }

  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await ctx.store.get('receipts', receiptKey);
    if (existing) {
      if (existing.ownerId !== owner || existing.value?.digest !== digest) {
        fail('IDEMPOTENCY_CONFLICT', 'That request ID was already used for another crypto trade.', 409);
      }
      return existing.value.result;
    }
    const row = await ctx.store.get('jobs', key);
    if (row && row.ownerId !== owner) fail('NOT_FOUND', 'This record is unavailable.', 404);
    const current = row?.value ? structuredClone(row.value) : defaultWallet(now);
    current.positions ||= {};
    current.fills ||= [];
    current.realizedPnlUsd = Number(current.realizedPnlUsd || 0);

    let fill;
    if (operation === 'spot_buy') {
      const notional = Number(body?.notionalUsd);
      if (!Number.isFinite(notional) || notional < 10 || notional > 1_000_000) {
        fail('INVALID_ORDER', 'Enter a USD amount between $10 and $1,000,000.', 400);
      }
      const notionalUsd = round2(notional);
      const feeUsd = round2(notionalUsd * CRYPTO_SPOT_FEE_BPS / 10_000);
      const totalCost = round2(notionalUsd + feeUsd);
      if (Number(current.cashUsd) + 1e-6 < totalCost) {
        fail('INSUFFICIENT_CASH', `Available paper cash ($${round2(current.cashUsd).toFixed(2)}) is below $${totalCost.toFixed(2)} including fee.`, 409);
      }
      const quantity = round8(notionalUsd / fillPrice);
      if (quantity <= 0) fail('INVALID_ORDER', 'Order amount is too small for this asset price.', 400);
      const pos = current.positions[item.pair];
      const prevQty = pos ? Number(pos.quantity) : 0;
      const prevCost = pos ? prevQty * Number(pos.avgCostUsd) : 0;
      const nextQty = round8(prevQty + quantity);
      const nextAvg = nextQty > 0 ? (prevCost + notionalUsd) / nextQty : fillPrice;
      current.positions[item.pair] = {
        pair: item.pair,
        symbol: item.symbol,
        quantity: nextQty,
        avgCostUsd: nextAvg,
      };
      current.cashUsd = round2(Number(current.cashUsd) - totalCost);
      fill = {
        id: randomUUID(),
        time: new Date(now).toISOString(),
        side: 'buy',
        pair: item.pair,
        symbol: item.symbol,
        quantity,
        price: fillPrice,
        notionalUsd,
        feeUsd,
        realizedPnlUsd: null,
        source: quote.source || "Nortivo's Engine (Consolidated Crypto)",
        venues: quote.venueCount ?? null,
      };
    } else {
      const pos = current.positions[item.pair];
      const heldQty = pos ? Number(pos.quantity) : 0;
      if (!pos || heldQty <= 1e-8) {
        fail('INSUFFICIENT_POSITION', `You do not hold any paper ${item.symbol} to sell.`, 409);
      }
      let sellQty;
      if (body?.sellAll === true) {
        sellQty = heldQty;
      } else if (body?.quantity !== undefined && body?.quantity !== null && body?.quantity !== '') {
        sellQty = Number(body.quantity);
        if (!Number.isFinite(sellQty) || sellQty <= 0) {
          fail('INVALID_ORDER', 'Enter a positive quantity to sell.', 400);
        }
      } else {
        const notional = Number(body?.notionalUsd);
        if (!Number.isFinite(notional) || notional < 1 || notional > 10_000_000) {
          fail('INVALID_ORDER', 'Enter a USD amount of at least $1 to sell.', 400);
        }
        sellQty = notional / fillPrice;
      }
      if (sellQty > heldQty + 1e-8) {
        fail('INSUFFICIENT_POSITION', `Order size exceeds your paper ${item.symbol} balance (${round8(heldQty)} ${item.symbol}).`, 409);
      }
      sellQty = Math.min(heldQty, round8(sellQty));
      if (heldQty - sellQty <= 1e-8) sellQty = heldQty;
      const grossUsd = round2(sellQty * fillPrice);
      const feeUsd = round2(grossUsd * CRYPTO_SPOT_FEE_BPS / 10_000);
      const netUsd = round2(grossUsd - feeUsd);
      const realizedPnlUsd = round2((fillPrice - Number(pos.avgCostUsd)) * sellQty - feeUsd);
      const remainingQty = round8(heldQty - sellQty);
      if (remainingQty <= 1e-8) delete current.positions[item.pair];
      else current.positions[item.pair] = { ...pos, quantity: remainingQty };
      current.cashUsd = round2(Number(current.cashUsd) + netUsd);
      current.realizedPnlUsd = round2(current.realizedPnlUsd + realizedPnlUsd);
      fill = {
        id: randomUUID(),
        time: new Date(now).toISOString(),
        side: 'sell',
        pair: item.pair,
        symbol: item.symbol,
        quantity: round8(sellQty),
        price: fillPrice,
        notionalUsd: grossUsd,
        feeUsd,
        realizedPnlUsd,
        source: quote.source || "Nortivo's Engine (Consolidated Crypto)",
        venues: quote.venueCount ?? null,
      };
    }

    current.fills = [...current.fills.slice(-(MAX_FILLS - 1)), fill];
    current.updatedAt = now;
    const result = {
      mode: 'paper',
      executionEligible: false,
      feeBps: CRYPTO_SPOT_FEE_BPS,
      fill,
      quote,
      wallet: formatWallet(current, now),
    };
    const commit = await ctx.store.transact([
      change('jobs', key, owner, row, current),
      change('receipts', receiptKey, owner, null, { digest, result, at: now }, now + 86_400_000),
    ]);
    if (commit.status === 'applied') return result;
  }

  fail('CONCURRENT_UPDATE', 'Your paper crypto wallet changed. Retry with a new request.', 409);
}
