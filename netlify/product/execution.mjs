import crypto from 'node:crypto';
import { usMarketSession } from '../research/us-market-session.mjs';
import { fail, commandDigest, sha256 } from '../terminal/security.mjs';
import { change, owned, requestId, decimal, updateRecord, listAllRecords } from './providers-core.mjs';
import { instrument, brokerVenue, CURRENT_QUOTE_MAX_AGE_MS } from './providers-data.mjs';
import { createBrokerClient, syncBroker, BROKER_MANAGEMENT_URL } from './broker.mjs';
import { requireLiveRelease } from './broker-release.mjs';

export const TERMINAL_ORDER_STATES = new Set(['filled', 'rejected', 'canceled', 'expired', 'replaced']);
const orderLifetimeMs = 120000;
// Local queue/claim states must never be restored by a broker receipt.
const known = new Set(['new', 'accepted', 'pending_new', 'accepted_for_bidding', 'partially_filled', 'filled', 'rejected', 'pending_cancel', 'canceled', 'expired', 'replaced', 'pending_replace', 'done_for_day', 'stopped', 'suspended', 'calculated', 'held']);
const brokerId = id => typeof id === 'string' && /^[A-Za-z0-9-]{8,100}$/.test(id);
// Broker cumulative fills can be zero-padded. Risk checks must recognize
// every positive quantity accepted by a receipt, including persisted fills.
const validFill = value => ['string', 'number'].includes(typeof value) && /^\d{1,15}(?:\.\d{1,8})?$/.test(String(value));
const positiveFill = value => validFill(value) && units(value) > 0n;
export function awaitingDispatch(intent) {
  return intent.status === 'pending' && !intent.submissionStartedAt && !intent.brokerOrderId && !intent.brokerUpdatedAt &&
    !positiveFill(intent.filledQuantity);
}
const units = value => { if (!/^-?\d{1,15}(?:\.\d{1,8})?$/.test(String(value))) fail('INVALID_DECIMAL', 'A broker amount is invalid.', 502); const [whole, fraction = ''] = String(value).replace('-', '').split('.'); return (String(value).startsWith('-') ? -1n : 1n) * (BigInt(whole) * 100000000n + BigInt(fraction.padEnd(8, '0'))); };
const amount = n => `${n / 100000000n}.${String(n % 100000000n).padStart(8, '0')}`;
function remainingOrderQuantity(order) {
  let quantity, filled;
  if (![order.qty, order.filled_qty].every(value => ['string', 'number'].includes(typeof value)))
    fail('BROKER_EVENT_INVALID', 'An outstanding order has no verifiable remaining quantity.', 502);
  try { quantity = units(order.qty); filled = units(order.filled_qty); }
  catch { fail('BROKER_EVENT_INVALID', 'An outstanding order has invalid quantity or fills. Reconcile the broker account before trading.', 502); }
  if (quantity <= 0n || filled < 0n || filled > quantity) fail('BROKER_EVENT_INVALID', 'An outstanding order has invalid quantity or fills. Reconcile the broker account before trading.', 502);
  return quantity - filled;
}
function verifyReplacementStatus(order, prior) {
  // A terminal status for the parent cannot settle its successor. The
  // replacement link may be in this report or in an earlier receipt.
  const linked = order.replaced_by != null || prior?.replacedBy != null || prior?.status === 'replaced';
  if (linked && TERMINAL_ORDER_STATES.has(order.status) && order.status !== 'replaced')
    fail('BROKER_EVENT_INVALID', 'Conflicting cancellation or replacement evidence. Reconcile the order at the broker.', 502);
}
// A replacement can change the quantity. Neither an in-flight parent
// nor a link received ahead of its final status proves the new reservation.
function requireSettledReplacement(order, intent, successor) {
  if ((order.status === 'pending_replace' || successor != null) && order.side === intent.side &&
      (intent.side === 'buy' || order.symbol === intent.symbol))
    fail('POSITION_SYNC_PENDING', 'Waiting for the broker to confirm the replacement and its quantity.', 409);
}
function activeBrokerOrders(orders, intent) {
  if (!Array.isArray(orders)) fail('BROKER_SNAPSHOT_INVALID', 'The broker open-order snapshot is invalid.', 502);
  const seen = new Map(), active = [], replaced = []; let visited = 0, unique = 0;
  const visit = (rows, depth) => {
    if (depth > 4) fail('BROKER_ORDER_SNAPSHOT_INCOMPLETE', 'The nested broker order snapshot exceeds supported limits. Manage the account directly at Alpaca.', 409);
    for (const order of rows) {
      if (++visited > 2000) fail('BROKER_ORDER_SNAPSHOT_INCOMPLETE', 'The nested broker order snapshot exceeds supported limits. Manage the account directly at Alpaca.', 409);
      if (!order || typeof order !== 'object' || Array.isArray(order) || order.legs != null && !Array.isArray(order.legs)) fail('BROKER_SNAPSHOT_INVALID', 'A broker order or its protective legs could not be verified.', 502);
      const id = order.id;
      if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(id))
        fail('BROKER_EVENT_INVALID', 'A broker order identity is invalid.', 502);
      const fingerprint = JSON.stringify(['client_order_id', 'symbol', 'side', 'qty', 'filled_qty', 'status', 'type', 'limit_price', 'stop_price', 'order_class', 'replaces', 'replaced_by', 'updated_at'].map(field => order[field] ?? null));
      if (seen.has(id) && seen.get(id) !== fingerprint) fail('BROKER_EVENT_INVALID', 'Conflicting versions of the same broker order require reconciliation before trading.', 502);
      const duplicate = seen.has(id);
      if (!duplicate) {
        if (++unique >= 500) fail('BROKER_ORDER_SNAPSHOT_INCOMPLETE', 'The complete nested broker order snapshot exceeds supported capacity. Manage the account directly at Alpaca.', 409);
        seen.set(id, fingerprint);
        verifyReplacementStatus(order);
        if (order.status === 'replaced') replaced.push(order);
        if (order.status === 'filled' && remainingOrderQuantity(order) !== 0n)
          fail('BROKER_EVENT_INVALID', 'A completed broker order still reports open shares.', 502);
        if (!TERMINAL_ORDER_STATES.has(order.status)) {
          // Missing or ambiguous identifiers must never make a reservation disappear.
          if (typeof order.symbol !== 'string' || !/^[A-Z0-9][A-Z0-9./-]{0,63}$/.test(order.symbol) ||
              !['buy', 'sell'].includes(order.side))
            fail('BROKER_EVENT_INVALID', 'An open order or protective leg has no verified symbol or side.', 502);
          remainingOrderQuantity(order);
          requireSettledReplacement(order, intent, order.replaced_by);
          active.push(order);
        }
      }
      if (order.legs?.length) visit(order.legs, depth + 1);
    }
  };
  visit(orders, 0);
  // An order placed outside the terminal has no local intent. If the open
  // snapshot contains only its replaced parent, the replacement could still
  // hold shares or buying power. Wait for an unambiguous broker snapshot.
  for (const parent of replaced) {
    if (!['buy','sell'].includes(parent.side) || typeof parent.symbol !== 'string' || !parent.symbol)
      fail('BROKER_EVENT_INVALID', 'A replaced order has no verified side or symbol.', 502);
    if (parent.side !== intent.side || intent.side === 'sell' && parent.symbol !== intent.symbol) continue;
    const child = active.find(order => order.id === parent.replaced_by && order.replaces === parent.id);
    if (!child || child.side !== parent.side || child.symbol !== parent.symbol)
      fail('POSITION_SYNC_PENDING', 'The broker replacement is missing from the active order snapshot.', 409);
  }
  return active;
}
export function inconsistentFill(intent) {
  if (!intent.clientOrderId || !intent.quantity) return false;
  if (intent.averageFillPrice && !positiveFill(intent.filledQuantity)) return true;
  if (intent.status !== 'filled') return false;
  return !positiveFill(intent.filledQuantity) ||
    !decimal(intent.quantity) || units(intent.filledQuantity) !== units(intent.quantity);
}
function verifyTerms(current, event) {
  if ((event.type != null && current.type && event.type !== current.type) ||
      (event.time_in_force != null && current.timeInForce && event.time_in_force !== current.timeInForce) ||
      (event.extended_hours === true && current.timeInForce === 'day') ||
      (current.type === 'limit' && (!decimal(event.limit_price) || units(event.limit_price) !== units(current.limitPrice))) ||
      (current.type === 'market' && event.limit_price != null))
    fail('BROKER_EVENT_INVALID', 'The broker order terms disagree with the approved ticket.', 502);
  if (event.filled_avg_price != null) {
    const price = decimal(event.filled_avg_price);
    if (!price || !positiveFill(event.filled_qty) || (current.type === 'limit' &&
        (current.side === 'buy' ? units(price) > units(current.limitPrice) : units(price) < units(current.limitPrice))))
      fail('BROKER_EVENT_INVALID', 'The broker fill price conflicts with its quantity or the approved limit.', 502);
  }
}
export function mergeBrokerOrder(current, event) {
  if (!event || !current.clientOrderId || event.client_order_id !== current.clientOrderId || !known.has(event.status) ||
      !brokerId(event.id) || (event.replaced_by != null && !brokerId(event.replaced_by)) ||
      (current.timeInForce && (event.time_in_force !== current.timeInForce || event.type !== current.type)) ||
      (current.brokerOrderId && event.id !== current.brokerOrderId))
    fail('BROKER_EVENT_INVALID', 'The broker order identity could not be verified.', 502);
  if (event.symbol !== current.symbol || event.side !== current.side || !['string','number'].includes(typeof event.qty) ||
      !decimal(event.qty) || units(event.qty) !== units(current.quantity))
    fail('BROKER_EVENT_INVALID', 'The broker order does not match its saved intent.', 502);
  verifyTerms(current, event);
  verifyReplacementStatus(event, current);
  const reportsFill = event.status === 'filled' || event.status === 'partially_filled';
  const raw = event.filled_qty;
  const invalidFill = () => fail('BROKER_EVENT_INVALID', 'The broker reported an invalid fill quantity.', 502);
  if (!validFill(raw)) invalidFill();
  const filled = units(raw), requested = units(current.quantity);
  if (filled > requested || (filled === requested && (event.status === 'replaced' || event.replaced_by != null || current.replacedBy != null)) || (reportsFill && filled === 0n) || (event.status === 'filled' && filled !== requested)) invalidFill();
  // Older versions could mark a zero or partial fill complete. Keep the
  // known fill floor, but let a verified lookup correct that terminal state.
  if (inconsistentFill(current)) current = { ...current, status: 'unknown' };
  const previous = units(current.filledQuantity || '0');
  const at = Date.parse(event.updated_at || event.submitted_at || event.created_at);
  if (!Number.isFinite(at)) fail('BROKER_EVENT_INVALID', 'The broker order has no valid timestamp.', 502);
  if (filled < previous || at < (current.brokerUpdatedAt || 0) && filled <= previous) return current;
  if (current.replacedBy && event.replaced_by && current.replacedBy !== event.replaced_by) {
    // A duplicate cannot change an existing link. A different successor
    // on a new observation needs broker reconciliation before proceeding.
    if (at === current.brokerUpdatedAt && filled === previous) return current;
    fail('BROKER_EVENT_INVALID', 'The broker identified conflicting replacement orders.', 502);
  }
  if (TERMINAL_ORDER_STATES.has(current.status) && !TERMINAL_ORDER_STATES.has(event.status) && filled <= previous) return current;
  const closed = TERMINAL_ORDER_STATES.has(current.status) && !TERMINAL_ORDER_STATES.has(event.status);
  // An out-of-order fill may advance cumulative shares without being
  // evidence that the broker abandoned a subsequent cancel or replacement.
  const delayedFill = at < current.brokerUpdatedAt && event.status === 'partially_filled' &&
    ['pending_cancel', 'pending_replace'].includes(current.status);
  const status = filled === requested ? 'filled' : closed || delayedFill ? current.status : event.status;
  const fillTimes = filled > previous ? {
    firstFillAt: current.firstFillAt ?? (previous > 0n ? current.createdAt : at),
    lastFillAt: Math.max(current.lastFillAt ?? 0, at),
  } : {};
  const result = { ...current, ...fillTimes, brokerOrderId: event.id, status, filledQuantity: event.filled_qty || '0',
    averageFillPrice: event.filled_avg_price ?? (filled === previous && filled > 0n ? current.averageFillPrice : null) ?? null,
    brokerUpdatedAt: Math.max(at, current.brokerUpdatedAt || 0),
    replacedBy: event.replaced_by || current.replacedBy || null, replaces: event.replaces || current.replaces || null };
  if (current.status === 'unknown' || current.status === 'manual_review') {
    delete result.errorCode;
    delete result.reason;
    delete result.missingAtBroker;
  }
  return result;
}
export async function applyBrokerOrder(ctx, intentRow, event) {
  const eventKey = `${ctx.user.id}:${sha256(`${event?.id}:${event?.updated_at}:${event?.status}:${event?.filled_qty}`).slice(0, 40)}`;
  for (let i = 0; i < 8; i++) {
    const row = i ? await owned(ctx.store, 'order_intents', intentRow.key, ctx.user.id) : intentRow;
    let value;
    try { value = mergeBrokerOrder(row.value, event); }
    catch (error) {
      if (error.code === 'BROKER_EVENT_INVALID' && event?.client_order_id === row.value.clientOrderId) {
        // Retain a bounded diagnostic, never an arbitrary provider payload.
        // Separate it from the replay key so a corrected response can heal.
        const observation = { intentId: row.value.id, receivedAt: ctx.now, issue: error.code };
        for (const k of ['id','status','type','time_in_force','qty','limit_price','filled_qty','filled_avg_price']) {
          if (['string','number'].includes(typeof event[k]) && /^[A-Za-z0-9._-]{1,100}$/.test(String(event[k]))) observation[k] = event[k];
        }
        await updateRecord(ctx.store, 'broker_events', `${ctx.user.id}:review:${row.value.id}`, ctx.user.id, () => observation);
      }
      throw error;
    }
    const seen = await ctx.store.get('broker_events', eventKey);
    if (seen) {
      const latest = await owned(ctx.store, 'order_intents', row.key, ctx.user.id);
      if (seen.value.intentId !== latest.value.id || latest.value.brokerOrderId !== event.id) return latest.value;
      const current = latest.value;
      const sameFill = positiveFill(event.filled_qty) && units(event.filled_qty) === units(current.filledQuantity || '0') &&
        Date.parse(event.updated_at || event.submitted_at || event.created_at) === current.brokerUpdatedAt;
      const addsPrice = sameFill && current.averageFillPrice == null && decimal(event.filled_avg_price);
      const foundAgain = current.status === 'manual_review' && current.missingAtBroker === true;
      // A lookup can add the missing successor id without changing the
      // broker timestamp or quantity. Never overwrite an established link.
      const addsReplacement = latest.value.status === 'replaced' && !latest.value.replacedBy &&
        event.status === 'replaced' && event.replaced_by && event.replaced_by !== event.id;
      // A late DELETE used to overwrite final broker evidence. Heal a matching
      // pending cancellation on the next poll without recording a second fill.
      const restoreStatus = addsReplacement || foundAgain || inconsistentFill(current) ||
        (current.status === 'pending' && !awaitingDispatch(current)) ||
        (current.status === 'pending_cancel' && TERMINAL_ORDER_STATES.has(event.status));
      if (!restoreStatus && !addsPrice) return current;
      // Enrich only the missing price. A repeated receipt must not reopen a
      // cancellation or count shares twice, even if the same fill is newer.
      const restored = restoreStatus ? mergeBrokerOrder(current, event) : { ...current, averageFillPrice: event.filled_avg_price };
      if (restored === latest.value) return restored;
      if (sameFill && current.averageFillPrice != null) restored.averageFillPrice = current.averageFillPrice;
      const result = await ctx.store.transact([change('order_intents', latest.key, ctx.user.id, latest, restored)]);
      if (result.status === 'applied') return restored;
      continue;
    }
    const result = await ctx.store.transact([change('order_intents', row.key, ctx.user.id, row, value), change('broker_events', eventKey, ctx.user.id, null, { intentId: row.value.id, brokerOrderId: event.id, status: event.status, filledQuantity: event.filled_qty, receivedAt: ctx.now })]);
    if (result.status === 'applied') return value;
  }
  fail('CONCURRENT_UPDATE', 'Order reconciliation is busy. Try again.', 409);
}
export async function acquireAccountLease(store, ownerId, holder, now, ttl = 45000) {
  const key = ownerId;
  for (let i = 0; i < 8; i++) {
    const row = await store.get('worker_leases', key);
    if (row && !row.value.released && row.value.expiresAt > now && row.value.holder !== holder) return null;
    const value = { holder, fence: (row?.value.fence || 0) + 1, acquiredAt: now, expiresAt: now + ttl };
    if ((await store.transact([change('worker_leases', key, ownerId, row, value)])).status === 'applied') return value;
  }
  return null;
}
export async function assertAccountLease(store, ownerId, lease, now) {
  const row = await owned(store, 'worker_leases', ownerId, ownerId);
  if (row.value.fence !== lease.fence || row.value.holder !== lease.holder || row.value.released || row.value.expiresAt <= now) fail('WORKER_LEASE_LOST', 'Execution ownership expired. Reconciliation is required.', 409);
  return row;
}
export async function releaseAccountLease(store, ownerId, lease, now) {
  // Clearing the timer cannot stop a renewal already waiting on storage.
  // Retry only within this lease, never shorten the next owner's deadline.
  for (let attempt = 0; attempt < 8; attempt++) {
    const row = await store.get('worker_leases', ownerId);
    if (row?.value.holder !== lease.holder || row.value.fence !== lease.fence || row.value.released) return;
    // A renewal may already have captured a time before this shutdown. Mark
    // even an expired lease released and advance the persisted revision.
    const released = await store.transact([change('worker_leases', ownerId, ownerId, row, {
      ...row.value, released: true, expiresAt: Math.min(now, row.value.expiresAt),
    })]);
    if (released.status === 'applied') return;
  }
  fail('CONCURRENT_UPDATE', 'Execution ownership could not be released. Retry after the lease expires.', 409);
}
export async function renewAccountLease(store, ownerId, lease, now, ttl = 45000) {
  const row = await assertAccountLease(store, ownerId, lease, now);
  const result = await store.transact([change('worker_leases', ownerId, ownerId, row, { ...row.value, expiresAt: now + ttl })]);
  if (result.status !== 'applied') fail('WORKER_LEASE_LOST', 'Execution ownership changed during renewal.', 409);
}

function requireAutomation(connection, decision) {
  // Missing bindings on legacy queued orders must never inherit a later consent.
  if (connection.status !== 'connected' || connection.automationEnabled !== true ||
      !decision.strategyId || !Number.isSafeInteger(decision.strategyVersion) ||
      !Number.isSafeInteger(decision.automationRevision) ||
      decision.strategyId !== connection.strategyId || decision.strategyVersion !== connection.strategyVersion ||
      decision.automationRevision !== (connection.automationRevision ?? 0) ||
      decision.accountId !== connection.accountId || decision.connectionId !== connection.id ||
      decision.mode !== connection.mode) {
    fail('AUTOMATION_STOPPED', 'Automation was stopped or the approved strategy changed.', 403);
  }
}

function requireUnexpired(intent, now) {
  if (!Number.isSafeInteger(intent.expiresAt) || !Number.isSafeInteger(now) || intent.expiresAt <= now)
    fail('ORDER_EXPIRED', 'This pending order expired before submission.', 409);
}

export async function enqueueOrder(ctx, body, options = {}, attempt = 0) {
  if (typeof body?.requestId !== 'string' || typeof body.connectionId !== 'string' || !body.connectionId)
    fail('REQUEST_ID_REQUIRED', 'Provide a single request ID and broker connection ID.', 400);
  if (Object.hasOwn(body, 'reduceOnly') && typeof body.reduceOnly !== 'boolean')
    fail('UNSUPPORTED_ORDER', 'Choose a boolean reduce-only setting.', 400);
  const { automated = false, decision } = options;
  const strategyVersion = automated ? decision?.strategyVersion : null;
  const rid = requestId(body.requestId), selected = instrument(body.instrumentId);
  if (automated || !body.reduceOnly) await ctx.requireFeature(automated ? 'automation.run' : 'order.submit');
  if (!automated) { await ctx.requireStepUp('execution'); if (body.confirmed !== true) fail('ORDER_CONFIRMATION_REQUIRED', 'Review and confirm this order before submission.', 400); }
  if (!['buy', 'sell'].includes(body.side) || !['market', 'limit'].includes(body.type) || body.timeInForce !== 'day' || !decimal(body.quantity) || !/^\d+$/.test(String(body.quantity)) || Number(body.quantity) > 100000 || body.type === 'limit' && !decimal(body.limitPrice)) fail('UNSUPPORTED_ORDER', 'Use a whole-share US stock or ETF market/limit day order.', 400);
  if (body.type === 'limit' && !new RegExp(`^\\d+(?:\\.\\d{1,${Number(body.limitPrice) >= 1 ? 2 : 4}})?$`).test(String(body.limitPrice))) fail('INVALID_LIMIT_PRICE', 'US equity limit prices support two decimal places at $1 or above and four below $1.', 400);
  if (body.reduceOnly && body.side !== 'sell') fail('UNSUPPORTED_ORDER', 'This release supports reducing a long position by selling.', 400);
  const connection = await owned(ctx.store, 'broker_connections', `${ctx.user.id}:${body.connectionId}`, ctx.user.id);
  if (!['paper', 'live'].includes(connection.value.mode) || connection.value.status !== 'connected') fail('BROKER_AUTHORIZATION_REQUIRED', 'Connect an authorized brokerage account first.', 403);
  if (connection.value.mode === 'live' && !body.reduceOnly) await requireLiveRelease(ctx, connection.value, { automation: automated });
  if (automated) {
    requireAutomation(connection.value, decision ?? {});
    if (decision.instrumentId !== selected.id || decision.connectionVersion !== connection.version)
      fail('AUTOMATION_STOPPED', 'Account settings changed during the strategy evaluation.', 409);
  }
  const digest = commandDigest({ connectionId: body.connectionId, instrumentId: body.instrumentId, side: body.side, quantity: body.quantity, type: body.type, limitPrice: body.limitPrice || null, reduceOnly: body.reduceOnly === true, automated, strategyVersion }), key = `${ctx.user.id}:${rid}`;
  const existing = await ctx.store.get('order_intents', key);
  if (existing) { if (existing.ownerId !== ctx.user.id || existing.value.digest !== digest) fail('IDEMPOTENCY_CONFLICT', 'This order request ID was already used.', 409); return { intent: existing.value, replayed: true, mode: connection.value.mode }; }
  // After the last conflict read once more for a racing receipt. Never
  // spin indefinitely when the storage adapter cannot commit this ticket.
  if (attempt >= 8) fail('CONCURRENT_UPDATE', 'Order queue is busy. Retry with the same request ID.', 409);
  const value = { id: rid, digest, ownerId: ctx.user.id, connectionId: body.connectionId, accountId: connection.value.accountId, mode: connection.value.mode, instrumentId: selected.id, symbol: selected.symbol, venue: selected.venue, side: body.side, quantity: String(body.quantity), type: body.type, limitPrice: body.type === 'limit' ? body.limitPrice : null, timeInForce: 'day', reduceOnly: body.reduceOnly === true, automated, strategyVersion, clientOrderId: `ntv-${sha256(`${ctx.user.id}:${rid}`).slice(0, 40)}`, status: 'pending', filledQuantity: '0', createdAt: ctx.now, expiresAt: ctx.now + orderLifetimeMs };
  // A queued order belongs to the grant in force when it was confirmed.
  // Disconnect and reconnect keep the same account ID for reconciliation.
  value.connectionRevision = connection.value.connectionRevision ?? 0;
  const changes = [];
  if (automated) {
    value.strategyId = decision.strategyId;
    value.automationRevision = decision.automationRevision;
    value.expiresAt = Math.min(value.expiresAt, decision.validUntil);
    requireUnexpired(value, ctx.clock?.() ?? Date.now());
    // Atomically bind the queued decision to the exact approval read before history.
    changes.push(change('broker_connections', connection.key, ctx.user.id, connection, connection.value, connection.expiresAt));
    changes.push(decision.evaluation);
  }
  changes.push(change('order_intents', key, ctx.user.id, null, value));
  const result = await ctx.store.transact(changes);
  if (result.status !== 'applied') {
    if (automated) fail('AUTOMATION_STOPPED', 'The strategy or account changed before the order was saved.', 409);
    return enqueueOrder(ctx, body, options, attempt + 1);
  }
  return { intent: value, mode: connection.value.mode, queued: true, message: 'Saved for the background worker. Broker acceptance and fills are not yet confirmed.' };
}
export function requireOpenSession(clock, now, mode = 'live') {
  const stamp = Date.parse(clock?.timestamp);
  const close = Date.parse(clock?.next_close);
  // Paper brokers may simulate sessions. Live dispatch requires an open
  // exchange session as well as the broker's approval. A clock crossing
  // either bell invalidates a snapshot, even if next_close is absent.
  const observed = usMarketSession(stamp), current = usMarketSession(now);
  if (clock?.is_open !== true || !Number.isFinite(stamp) || Math.abs(now - stamp) > 60000 ||
      (mode !== 'paper' && !current.open) || observed.open !== current.open || observed.closesAt !== current.closesAt ||
      (clock.next_close != null && (!Number.isFinite(close) || Math.max(now, stamp) >= close)))
    fail('MARKET_CLOSED', 'Orders require a verified open regular market session.', 409);
}

function requireCurrentQuote(intent, quote, now) {
  const age = now - Date.parse(quote?.asOf);
  if (quote?.instrumentId !== intent.instrumentId || !decimal(quote?.price) || quote.freshness !== 'current' ||
      quote.executionEligible !== true || !Number.isFinite(age) || age < 0 || age > CURRENT_QUOTE_MAX_AGE_MS)
    fail('STALE_DATA', 'New orders require an authorized price observed within the last 15 seconds.', 409);
}

export function verifiedHolding(positions, symbol, quantityField = 'qty') {
  if (!Array.isArray(positions) || positions.some(p => typeof p?.symbol !== 'string' || !p.symbol || p.symbol.trim().toUpperCase() !== p.symbol))
    fail('BROKER_SNAPSHOT_INVALID', 'A broker position could not be identified.', 502);
  const matches = positions.filter(p => p.symbol === symbol);
  if (!matches.length) return 0n;
  const value = matches[0][quantityField];
  if (matches.length !== 1 || !['string', 'number'].includes(typeof value) || !decimal(value) ||
      (matches[0].asset_class != null && matches[0].asset_class !== 'us_equity') ||
      (matches[0].side != null && matches[0].side !== 'long'))
    fail('BROKER_POSITION_INVALID', 'The broker did not confirm a unique long position and its quantity.', 502);
  return units(value);
}

function sameBrokerAccount(a, b) {
  return a.connectionId === b.connectionId || Boolean(a.accountId && a.accountId === b.accountId && a.mode === b.mode);
}

// Reconcile the broker's position with cumulative local fills, including
// partial fills on cancelled orders and orders routed through an alias.
// Before each POST we persist held minus all observed signed fills. When
// positions catch up this difference stays constant, even for several
// outstanding orders with fills arriving in a different order.
function positionBasis(intent, recentIntents, held, now) {
  let net = 0n;
  const bases = new Set();
  // Day orders only. Also protect the full lifetime of a queued request
  // across a date boundary, including a fill a moment before midnight.
  const requestStart = Math.min(intent.createdAt ?? now, now);
  const cutoff = Math.min(Math.floor(requestStart / 86400000) * 86400000, requestStart - orderLifetimeMs);
  for (const order of recentIntents) {
    if (order.id === intent.id || order.symbol !== intent.symbol || !sameBrokerAccount(order, intent) ||
        !positiveFill(order.filledQuantity)) continue;
    const filled = units(order.filledQuantity);
    net += order.side === 'buy' ? filled : -filled;
    const at = order.lastFillAt ?? order.brokerUpdatedAt ?? order.createdAt;
    if (at < cutoff) continue;
    const base = order.estimate?.positionBaseUnits;
    if (base !== undefined) bases.add(base);
    // A recently filled pre-upgrade order has no position checkpoint.
    else if (order.submissionStartedAt && at >= requestStart - orderLifetimeMs)
      fail('POSITION_SYNC_PENDING', 'Waiting for a broker position refresh after an earlier fill.', 409);
  }
  const base = String(held - net);
  if (bases.size && (bases.size !== 1 || !bases.has(base)))
    fail('POSITION_SYNC_PENDING', 'The broker position does not yet reflect confirmed fills. Waiting for reconciliation.', 409);
  return base;
}

// The positions endpoint can lag a confirmed fill, including after a worker
// restart. Replay today's cumulative fills once per intent. An earlier sell
// cannot offset a later buy. Tied timestamps are resolved conservatively.
function hasUnmatchedBuy(intent, recentIntents, now) {
  const dayStart = Math.floor(now / 86400000) * 86400000;
  const fills = [];
  for (const order of recentIntents) {
    if (order.id === intent.id || order.symbol !== intent.symbol || !sameBrokerAccount(order, intent)) continue;
    // A cancellation must not move a prior partial sell past a later buy.
    // For cumulative reports use the earliest sell and latest buy evidence.
    const at = order.side === 'sell' ? order.firstFillAt ?? order.createdAt :
      order.lastFillAt ?? order.brokerUpdatedAt ?? order.createdAt;
    if (at < dayStart || !positiveFill(order.filledQuantity)) continue;
    if (!Number.isSafeInteger(at) || at > now) {
      if (order.side === 'buy') return true;
      continue;
    }
    if (order.side === 'buy' || order.side === 'sell')
      fills.push({ at, buy: order.side === 'buy', quantity: units(order.filledQuantity) });
  }
  fills.sort((a, b) => a.at - b.at || Number(a.buy) - Number(b.buy));
  let held = 0n;
  for (const fill of fills) {
    held += fill.buy ? fill.quantity : -fill.quantity;
    if (held < 0n) held = 0n;
  }
  return held > 0n;
}

// Count each submitted intent once, even when only part filled before the
// broker expired or cancelled it. A local claim alone may expire pre-send.
function countsTowardDailyLimit(order, dayStart) {
  const submitted = order.brokerOrderId || order.brokerUpdatedAt != null ||
    positiveFill(order.filledQuantity) || order.errorCode === 'BROKER_ORDER_REJECTED';
  if (!submitted && (order.canceledBeforeSubmission === true ||
      ['pending', 'rejected', 'expired'].includes(order.status))) return false;
  // Settlement and cancellation can occur on a different day. Older intents
  // lack a submission timestamp. Keep ambiguous records counted for safety.
  const at = order.submissionStartedAt ?? order.createdAt;
  return !Number.isSafeInteger(at) || at >= dayStart;
}

// Replacements are broker-side orders. Keep the original ticket immutable,
// and follow only explicitly linked ids for read-only reconciliation.
export function needsReplacementCheck(intent) {
  if (intent.status !== 'replaced') return false;
  const last = intent.successors?.at(-1);
  return !last || last.status === 'replaced' || !TERMINAL_ORDER_STATES.has(last.status);
}

async function reconcileReplacement(ctx, row, broker, connection) {
  const root = row.value, chain = root.successors || [];
  const last = chain.at(-1) || root, next = last.status === 'replaced' && !!last.replacedBy;
  const id = next ? last.replacedBy : last.brokerOrderId;
  if (!brokerId(id) || (next && (chain.length >= 8 || id === root.brokerOrderId ||
      chain.some(order => order.brokerOrderId === id))))
    fail('BROKER_ORDER_UNRESOLVED', 'Verify the broker replacement chain before placing another order.', 409);
  const event = await broker(connection, 'orders/' + id, { allowMissing: true });
  if (!event) return root; // Retain the last known reservation while the broker catches up.
  const parent = next ? last.brokerOrderId : last.replaces;
  if (event.id !== id || event.replaces !== parent || event.symbol !== root.symbol || event.side !== root.side ||
      typeof event.client_order_id !== 'string' || !event.client_order_id || event.client_order_id.length > 128 ||
      !decimal(event.qty) || !['market','limit'].includes(event.type) ||
      (event.type === 'limit' && !decimal(event.limit_price)))
    fail('BROKER_EVENT_INVALID', 'The successor does not match the broker replacement chain.', 502);
  const prior = next ? { clientOrderId:event.client_order_id, symbol:root.symbol, side:root.side,
    quantity:String(event.qty), type:event.type, limitPrice:event.limit_price ?? null, timeInForce:event.time_in_force,
    status:'unknown', filledQuantity:'0', createdAt:root.createdAt } : last;
  const verified = mergeBrokerOrder(prior, event);
  const successors = [...(next ? chain : chain.slice(0,-1)), verified];
  const value = { ...root, successors };
  if ((await ctx.store.transact([change('order_intents', row.key, ctx.user.id, row, value)])).status !== 'applied')
    fail('BROKER_ORDER_UNRESOLVED', 'The replacement changed during review. Retry reconciliation.', 409);
  return value;
}

export function validateRisk({ intent, connection, quote, account, positions, openOrders, recentIntents, clock, now }) {
  const qty = units(intent.quantity), held = verifiedHolding(positions, intent.symbol);
  const brokerOrders = activeBrokerOrders(openOrders, intent), brokerIds = new Map();
  for (const order of brokerOrders) {
    if (!order.client_order_id) continue;
    if (typeof order.client_order_id !== 'string' || brokerIds.has(order.client_order_id))
      fail('BROKER_EVENT_INVALID', 'An open order has an ambiguous client reference.', 502);
    brokerIds.set(order.client_order_id, order);
  }
  const locallyAccepted = [];
  const exposures = recentIntents.flatMap(root => [root, ...(root.successors || []).map(child => ({ ...root, ...child }))]);
  for (const order of exposures) {
    if (order.id === intent.id || !sameBrokerAccount(order, intent)) continue;
    if (order.status === 'replaced') {
      if (order.successors?.some(child => child.brokerOrderId === order.replacedBy && child.replaces === order.brokerOrderId)) continue;
      // An already visible successor is counted once by activeBrokerOrders.
      // Any fills must first be verified and included in the position check.
      const next = brokerOrders.find(o => o.id === order.replacedBy);
      if (next && next.replaces === order.brokerOrderId && next.symbol === order.symbol &&
          next.side === order.side && units(next.filled_qty) === 0n) continue;
      if (order.side === intent.side && (intent.side === 'buy' || order.symbol === intent.symbol))
        fail('POSITION_SYNC_PENDING', 'The broker replacement has not been confirmed yet.', 409);
      continue;
    }
    if (TERMINAL_ORDER_STATES.has(order.status) || ['pending', 'submitting', 'unknown', 'manual_review'].includes(order.status)) continue;
    requireSettledReplacement(order, intent, order.replacedBy);
    const match = brokerIds.get(order.clientOrderId) || (order.brokerOrderId && brokerOrders.find(o => o.id === order.brokerOrderId));
    if (match) {
      if ((order.brokerOrderId && match.id !== order.brokerOrderId) || match.symbol !== order.symbol ||
          (match.client_order_id && match.client_order_id !== order.clientOrderId) ||
          match.side !== order.side || units(match.qty) !== units(order.quantity))
        fail('BROKER_EVENT_INVALID', 'An open order conflicts with a saved reservation. Reconcile before trading.', 502);
      verifyTerms(order, match);
      if (order.symbol === intent.symbol && units(match.filled_qty) !== units(order.filledQuantity || '0'))
        fail('POSITION_SYNC_PENDING', 'Waiting for the broker and local fill quantities to agree.', 409);
      continue;
    }
    locallyAccepted.push({symbol: order.symbol, side: order.side, qty: order.quantity,
      filled_qty: order.filledQuantity || '0', limit_price: order.limitPrice});
  }
  for (const order of locallyAccepted) remainingOrderQuantity(order);
  const outstanding = [...brokerOrders, ...locallyAccepted];
  if (!['paper', 'live'].includes(connection.mode) || intent.mode !== connection.mode || account.id !== connection.accountId || intent.accountId !== account.id || account.currency !== 'USD') fail('BROKER_ACCOUNT_MISMATCH', 'The brokerage account, USD currency and execution mode could not be verified.', 403);
  if (account.status !== 'ACTIVE' || account.trading_blocked || account.account_blocked) fail('BROKER_ACCOUNT_BLOCKED', 'The broker account is not available for trading.', 403);
  requireOpenSession(clock, now, connection.mode);
  const positionBaseUnits = positionBasis(intent, exposures, held, now);
  const openSells = outstanding.filter(o => o.symbol === intent.symbol && o.side === 'sell').reduce((sum, o) => sum + remainingOrderQuantity(o), 0n);
  // The open-order list may lag a broker reservation. A reported available
  // quantity is already net of its holds. Apply both limits independently.
  let sellable = held - openSells;
  if (intent.side === 'sell') {
    const position = positions.find(p => p.symbol === intent.symbol);
    if (position && Object.hasOwn(position,'qty_available')) {
      const raw = position.qty_available;
      if (!['string','number'].includes(typeof raw) || !/^\d{1,15}(?:\.\d{1,8})?$/.test(String(raw)) || units(raw) > held)
        fail('BROKER_POSITION_INVALID', 'The broker did not confirm the quantity available to sell.', 502);
      if (units(raw) < sellable) sellable = units(raw);
    }
  }
  if (intent.reduceOnly) {
    if (intent.side !== 'sell' || held <= 0n || qty > sellable) fail('RISK_REDUCTION_UNVERIFIED', 'This sell could exceed the available long position. Review existing and protective orders at the broker.', 409);
    return { reduceOnly: true, positionBaseUnits };
  }
  if (intent.automated && intent.side === 'buy' && (held !== 0n || hasUnmatchedBuy(intent, exposures, now) ||
      outstanding.some(o => o.symbol === intent.symbol && o.side === 'buy' && remainingOrderQuantity(o) > 0n)))
    fail('STRATEGY_POSITION_CHANGED', 'Automatic entry requires a flat position, no unmatched buy fills today and no outstanding buy for this symbol.', 409);
  requireCurrentQuote(intent, quote, now);
  const risk = connection.risk;
  if (!risk) fail('RISK_LIMITS_REQUIRED', 'Set account risk limits before placing new orders.', 409);
  if (locallyAccepted.some(o => o.side === 'buy' && o.symbol !== intent.symbol && !o.limit_price)) fail('EXECUTION_UNRESOLVED', 'A market order for another instrument has not appeared in the authoritative open-order snapshot. Entries await reconciliation.', 409);
  const marketPrice = units(quote.price), limitPrice = units(intent.limitPrice || quote.price), price = limitPrice > marketPrice ? limitPrice : marketPrice, notional = qty * price / 100000000n;
  if (notional > units(risk.maxOrderNotional)) fail('ORDER_LIMIT', 'This order exceeds the account order-size limit.', 409);
  // Listed buys already reserve broker buying power. Until a confirmed local
  // buy appears, also require room for its unlisted remaining commitment.
  if (intent.side === 'buy') {
    const available = units(account.buying_power || '0');
    if (notional > available) fail('BUYING_POWER', 'The broker’s available buying power cannot cover this order.', 409);
    const unlisted = locallyAccepted.filter(o => o.side === 'buy').reduce((total, o) =>
      total + remainingOrderQuantity(o) * units(o.limit_price || quote.price), 0n);
    if (unlisted > (available - notional) * 100000000n)
      fail('POSITION_SYNC_PENDING', 'Waiting for buying power to reflect an accepted order.', 409);
  }
  const pendingExposure = outstanding.filter(o => o.symbol === intent.symbol && o.side === 'buy').reduce((sum, o) => {
    const remaining = remainingOrderQuantity(o), openLimit = units(o.limit_price || quote.price);
    return sum + remaining * (openLimit > marketPrice ? openLimit : marketPrice);
  }, 0n);
  // Keep both eight-decimal scales through the comparison. Rounding each
  // fractional holding or reservation down would understate total exposure.
  if (intent.side === 'buy' && held * marketPrice + pendingExposure + qty * price > units(risk.maxPositionNotional) * 100000000n) fail('POSITION_LIMIT', 'This order and outstanding buys exceed the configured position limit.', 409);
  if (intent.side === 'sell' && qty > sellable) fail('SHORTING_UNSUPPORTED', 'Short selling is not supported in this release.', 409);
  if (!decimal(account.last_equity) || !decimal(account.equity)) fail('BROKER_EQUITY_UNVERIFIED', 'New orders require verified current and previous account equity.', 409);
  if (units(account.last_equity) - units(account.equity) >= units(risk.maxDailyLoss)) fail('DAILY_LOSS_LIMIT', 'New orders are paused at the daily account-loss limit.', 409);
  const dayStart = Math.floor(now / 86400000) * 86400000;
  if (recentIntents.filter(o => o.id !== intent.id && sameBrokerAccount(o, intent) &&
      countsTowardDailyLimit(o, dayStart)).length >= risk.maxOrdersPerDay)
    fail('ORDER_FREQUENCY_LIMIT', 'The daily order-frequency limit is reached.', 409);
  return { estimatedNotional: amount(notional), currency: 'USD', quoteAsOf: quote.asOf, positionBaseUnits };
}

export async function reconcileIntent(ctx, row, broker, connection) {
  if (needsReplacementCheck(row.value) && row.value.replacedBy)
    return reconcileReplacement(ctx, row, broker, connection);
  const result = await broker(connection, `orders:by_client_order_id?client_order_id=${encodeURIComponent(row.value.clientOrderId)}`, { allowMissing: true });
  if (result) return applyBrokerOrder(ctx, row, result);
  if (row.value.status !== 'manual_review' && (!TERMINAL_ORDER_STATES.has(row.value.status) || inconsistentFill(row.value))) {
    // A missing lookup cannot release a reservation or erase a verified fill.
    // Keep polling the same client ID, including after a previously accepted order vanishes.
    const missing = { ...row.value, status: 'manual_review', missingAtBroker: true,
      reason: 'The original order was not found. No resubmission occurred. Verify with the broker.', reconciledAt: ctx.now };
    const result = await ctx.store.transact([change('order_intents', row.key, ctx.user.id, row, missing)]);
    if (result.status === 'applied') return missing;
    return (await owned(ctx.store, 'order_intents', row.key, ctx.user.id)).value;
  }
  return row.value;
}
// Only fields owned by syncBroker may change during review. Any new or
// unrecognized setting is part of the grant and fails closed.
function sameExecutionGrant(before, after) {
  const settings = ({ syncRevision, lastSyncAt, balances, positions, orders, accountStatus, tradingBlocked, ...grant }) => commandDigest(grant);
  return settings(before) === settings(after);
}
export async function processOrder(ctx, row, lease, providers, { reportOutages = false } = {}) {
  const connectionKey = `${ctx.user.id}:${row.value.connectionId}`, connectionRow = await owned(ctx.store, 'broker_connections', connectionKey, ctx.user.id), broker = createBrokerClient(ctx.env, ctx.fetcher);
  if (!awaitingDispatch(row.value)) return reconcileIntent(ctx, row, broker, connectionRow.value);
  const clock = ctx.clock ?? Date.now;
  const intent = row.value;
  const checkWorker = () => {
    if (ctx.isActive?.() === false) fail('WORKER_STOPPED', 'Execution stopped before transmission.', 503);
  };
  const requireAccess = () => intent.automated || !intent.reduceOnly
    ? ctx.requireFeature(intent.automated ? 'automation.run' : 'order.submit') : undefined;
  let claimed = false, transmissionAttempted = false;
  const failIntent = error => updateRecord(ctx.store, 'order_intents', row.key, ctx.user.id, (current, latest) => {
    // Never overwrite a concurrent cancellation, reconciliation or another worker's claim.
    if (latest.version !== row.version + Number(claimed) || current.status !== (claimed ? 'submitting' : 'pending')) return current;
    const uncertain = transmissionAttempted && error.code !== 'BROKER_ORDER_REJECTED';
    const status = uncertain ? 'unknown' : error.code === 'ORDER_EXPIRED' ? 'expired' : 'rejected';
    return { ...current, status, waitingForPosition: false, reason: error.message, errorCode: error.code || 'EXECUTION_UNCONFIRMED', updatedAt: clock() };
  });
  try {
    checkWorker();
    requireUnexpired(intent, clock());
    if (intent.automated) requireAutomation(connectionRow.value, intent);
    if (connectionRow.value.status !== 'connected' ||
        (intent.connectionRevision ?? 0) !== (connectionRow.value.connectionRevision ?? 0) ||
        connectionRow.value.connectedAt > intent.createdAt)
      fail('EXECUTION_CHANGED', 'The broker connection changed. Review and confirm a new order.', 409);
    await requireAccess();
    if (connectionRow.value.mode === 'live' && !intent.reduceOnly)
      await requireLiveRelease({ ...ctx, now: clock() }, connectionRow.value, { automation: intent.automated });
    const all = await listAllRecords(ctx.store, 'order_intents', { ownerId: ctx.user.id, prefix: `${ctx.user.id}:` });
    const unresolved = all.some(r => {
      const prior = r.value;
      // The active successor can itself be awaiting a replacement. Its
      // current quantity cannot bound what the broker might reserve next.
      const successor = prior.successors?.at(-1);
      if (r.key === row.key || (!['submitting', 'unknown', 'manual_review', 'pending_replace'].includes(prior.status) &&
          successor?.status !== 'pending_replace' && !(prior.status === 'pending' && !awaitingDispatch(prior)) &&
          !inconsistentFill(prior))) return false;
      if (!sameBrokerAccount(prior, row.value)) return false;
      return !row.value.reduceOnly || (prior.symbol === row.value.symbol && prior.side === 'sell');
    });
    if (unresolved) fail('EXECUTION_UNRESOLVED', row.value.reduceOnly ? 'This position has an unresolved sell that could race with another reduction. Reconcile that order at the broker first.' : 'New entries await reconciliation of an earlier order in this brokerage account.', 409);
    const [account, positions, openOrders, marketClock, asset, quoted] = await Promise.all([broker(connectionRow.value, 'account'), broker(connectionRow.value, 'positions'), broker(connectionRow.value, 'orders?status=open&limit=500&nested=true'), broker(connectionRow.value, 'clock'), broker(connectionRow.value, `assets/${encodeURIComponent(row.value.symbol)}`), row.value.reduceOnly ? Promise.resolve({ quote: {} }) : providers.quotes({ instrumentId: row.value.instrumentId })]);
    if (!Array.isArray(positions) || !Array.isArray(openOrders)) fail('BROKER_SNAPSHOT_INVALID', 'The broker position or order snapshot could not be verified. Manage the account directly at Alpaca.', 502);
    if (openOrders.length >= 500) fail('BROKER_ORDER_SNAPSHOT_INCOMPLETE', 'The broker returned the maximum open-order page. Trading requires a complete snapshot; manage the account directly at Alpaca.', 409);
    if (asset?.tradable !== true || asset.status !== 'active' || asset.class !== 'us_equity' || asset.symbol !== row.value.symbol || brokerVenue(asset.exchange) !== row.value.venue) fail('UNSUPPORTED_INSTRUMENT', 'The broker has not confirmed this instrument and venue as tradable.', 403);
    const leaseRow = await assertAccountLease(ctx.store, ctx.user.id, lease, clock());
    checkWorker();
    const reviewTime = clock();
    requireUnexpired(intent, reviewTime);
    const estimate = validateRisk({ intent, connection: connectionRow.value, quote: quoted.quote, account, positions,
      openOrders, recentIntents: all.map(x => x.value), clock: marketClock, now: reviewTime });
    const commit = await ctx.store.transact([
      change('order_intents', row.key, ctx.user.id, row, { ...intent, waitingForPosition: false, status: 'submitting', submissionStartedAt: reviewTime, leaseFence: lease.fence, estimate }),
      change('worker_leases', ctx.user.id, ctx.user.id, leaseRow, leaseRow.value),
      change('broker_connections', connectionKey, ctx.user.id, connectionRow, connectionRow.value),
    ]);
    if (commit.status !== 'applied') {
      // A heartbeat can advance the lease revision without changing its
      // fence. Leave that ticket unsent for a complete review next tick.
      const active = await assertAccountLease(ctx.store, ctx.user.id, lease, clock());
      if (active.version > leaseRow.version) {
        const current = await owned(ctx.store, 'broker_connections', connectionKey, ctx.user.id);
        if (current.version === connectionRow.version && intent.expiresAt > clock())
          return (await owned(ctx.store, 'order_intents', row.key, ctx.user.id)).value;
      }
      fail('EXECUTION_CHANGED', 'The account changed during review. This order was not transmitted.', 409);
    }
    claimed = true;
    const beforeSend = async () => {
      const access = await requireAccess();
      const activeLease = await assertAccountLease(ctx.store, ctx.user.id, lease, clock());
      const latest = await owned(ctx.store, 'order_intents', row.key, ctx.user.id);
      const current = await owned(ctx.store, 'broker_connections', connectionKey, ctx.user.id);
      if (intent.automated) requireAutomation(current.value, intent);
      if (current.value.status !== 'connected' || current.version !== connectionRow.version + 1 ||
          latest.version !== row.version + 1 || latest.value.status !== 'submitting' || latest.value.leaseFence !== lease.fence)
        fail('EXECUTION_CHANGED', 'Order or account settings changed after review. This order was not transmitted.', 409);
      const now = clock();
      requireUnexpired(intent, now);
      // A paid period can end during the final lease and ticket reads.
      // Verified manual exits are independent of subscription access.
      if (access?.paidUntil != null && now >= access.paidUntil)
        fail('UPGRADE_REQUIRED', 'Paid access ended before submission. Review your subscription.', 403);
      if (activeLease.value.expiresAt <= now) fail('WORKER_LEASE_LOST', 'Execution ownership expired before submission.', 409);
      requireOpenSession(marketClock, now, current.value.mode);
      if (!intent.reduceOnly) requireCurrentQuote(intent, quoted.quote, now);
    };
    const response = await broker(connectionRow.value, 'orders', {
      method: 'POST', beforeSend, onTransmit: () => { checkWorker(); transmissionAttempted = true; }, releaseContext: { ...ctx, now: clock() }, automated: intent.automated,
      verifiedRiskReduction: intent.reduceOnly === true,
      body: { symbol: intent.symbol, qty: intent.quantity, side: intent.side, type: intent.type, time_in_force: 'day',
        client_order_id: intent.clientOrderId, extended_hours: false, ...(intent.limitPrice ? { limit_price: intent.limitPrice } : {}) },
    });
    return await applyBrokerOrder(ctx, await owned(ctx.store, 'order_intents', row.key, ctx.user.id), response);
  } catch (error) {
    if (!transmissionAttempted && error.code === 'EXECUTION_CHANGED') {
      const current = await owned(ctx.store, 'broker_connections', connectionKey, ctx.user.id);
      if (current.version > connectionRow.version + Number(claimed) && sameExecutionGrant(connectionRow.value, current.value) &&
          intent.expiresAt > clock()) {
        // An account refresh raced the claim. Keep the original deadline and
        // require a full new preflight on the next tick. Never retry a POST.
        const latest = await owned(ctx.store, 'order_intents', row.key, ctx.user.id);
        if (!claimed || latest.version !== row.version + 1 || latest.value.status !== 'submitting' ||
            latest.value.leaseFence !== lease.fence) return latest.value;
        const released = await ctx.store.transact([change('order_intents', row.key, ctx.user.id, latest, intent)]);
        if (released.status === 'applied') return intent;
        return (await owned(ctx.store, 'order_intents', row.key, ctx.user.id)).value;
      }
    }
    if (!claimed && error.code === 'POSITION_SYNC_PENDING') {
      // Keep the original authorization deadline. The next tick repeats
      // all risk checks, and a cancellation or expiry still wins.
      if (intent.waitingForPosition) return intent;
      return updateRecord(ctx.store, 'order_intents', row.key, ctx.user.id, (current, latest) =>
        latest.version === row.version && current.status === 'pending' ? { ...current, waitingForPosition: true } : current);
    }
    if (!transmissionAttempted && ['ACCOUNT_READ_FAILED','WORKER_STOPPED','WORKER_LEASE_LOST'].includes(error.code)) {
      // An expired worker cannot reject an unsent ticket or change the
      // next worker's review. Release just the claim we know we wrote.
      if (claimed) await ctx.store.transact([
        change('order_intents', row.key, ctx.user.id, { version: row.version + 1 }, intent, row.expiresAt),
      ]);
      throw error;
    }
    const saved = await failIntent(error);
    // Persist the order outcome first. The worker must also degrade this
    // connection, without rolling back a claim or re-sending an uncertain order.
    if (reportOutages && (saved.status === 'unknown' || error.status >= 500 || !error.status ||
        error.code === 'BROKER_AUTHORIZATION_REQUIRED')) {
      throw Object.assign(new Error('Order processing could not be verified.'), {
        dispatchOutage: true, code: error.code || 'EXECUTION_UNCONFIRMED', status: error.status || 503,
      });
    }
    return saved;
  }
}
export async function cancelOrder(ctx, body, attempt = 0) {
  if (typeof body?.requestId !== 'string' || typeof body.intentId !== 'string' || !body.intentId)
    fail('REQUEST_ID_REQUIRED', 'Provide a single request ID and order ID.', 400);
  requestId(body.requestId); await ctx.requireStepUp('execution');
  const row = await owned(ctx.store, 'order_intents', `${ctx.user.id}:${body.intentId}`, ctx.user.id);
  const { id, clientOrderId, connectionId, accountId, mode } = row.value;
  const digest = commandDigest({ id, clientOrderId, connectionId, accountId, mode });
  const receiptKey = `${ctx.user.id}:product-broker-cancel:${body.requestId}`;
  const receipt = change('receipts', receiptKey, ctx.user.id, null, { digest, createdAt: ctx.now });
  const replay = async saved => {
    if (saved.ownerId !== ctx.user.id || saved.value.digest !== digest)
      fail('IDEMPOTENCY_CONFLICT', 'This cancellation request ID belongs to another order.', 409);
    const latest = await owned(ctx.store, 'order_intents', row.key, ctx.user.id);
    return { intent: latest.value, unchanged: true, replayed: true, manageUrl: BROKER_MANAGEMENT_URL };
  };
  const saved = await ctx.store.get('receipts', receiptKey);
  if (saved) return replay(saved);
  if (attempt >= 8) fail('CONCURRENT_UPDATE', 'Cancellation is busy. Retry with the same request ID.', 409);
  try { return await cancelOnce(ctx, body, row, receipt, attempt); }
  catch (error) {
    if (error.code === 'EXECUTION_CHANGED') {
      const concurrent = await ctx.store.get('receipts', receiptKey);
      if (concurrent) return replay(concurrent);
    }
    throw error;
  }
}
async function cancelOnce(ctx, body, row, receipt, attempt) {
  const connection = await owned(ctx.store, 'broker_connections', `${ctx.user.id}:${row.value.connectionId}`, ctx.user.id);
  // A successful no-op still consumes this request ID. A racing retry is
  // resolved by cancelOrder against the receipt that won the transaction.
  async function unchanged(intent) {
    if ((await ctx.store.transact([receipt])).status !== 'applied')
      fail('EXECUTION_CHANGED', 'Cancellation was superseded. Review the current order state.', 409);
    return { intent, unchanged: true };
  }
  if (TERMINAL_ORDER_STATES.has(row.value.status)) return unchanged(row.value);
  if (awaitingDispatch(row.value)) {
    const value = { ...row.value, status: 'canceled', waitingForPosition: false, canceledBeforeSubmission: true, updatedAt: ctx.now };
    if ((await ctx.store.transact([change('order_intents', row.key, ctx.user.id, row, value), receipt])).status === 'applied') return { intent: value };
    return cancelOrder(ctx, body, attempt + 1); // A worker may have begun transmission; never label that locally cancelled.
  }
  const broker = createBrokerClient(ctx.env, ctx.fetcher), original = await broker(connection.value, `orders:by_client_order_id?client_order_id=${encodeURIComponent(row.value.clientOrderId)}`, { allowMissing: true });
  if (!original) fail('BROKER_ORDER_UNRESOLVED', 'The broker order cannot be located. Manage it directly at Alpaca.', 409);
  // A lookup is evidence only for the exact order that was approved. Never
  // follow a substitution to a different order, even for the same symbol.
  const checked = mergeBrokerOrder(row.value, original);
  if (connection.value.accountId !== row.value.accountId || connection.value.mode !== row.value.mode ||
      original.type !== row.value.type || original.time_in_force !== row.value.timeInForce ||
      (row.value.type === 'limit' && (!decimal(original.limit_price) || units(original.limit_price) !== units(row.value.limitPrice))))
    fail('BROKER_EVENT_INVALID', 'The cancellation does not match the saved account or order terms.', 502);
  if (['stop', 'stop_limit', 'trailing_stop'].includes(original.type) && body.confirmedProtective !== true) fail('PROTECTIVE_ORDER_CONFIRMATION', 'Confirm that cancelling this protective order removes its protection.', 409);
  if (TERMINAL_ORDER_STATES.has(checked.status))
    return unchanged(await applyBrokerOrder(ctx, row, original));
  if (checked === row.value || original.replaced_by || original.status === 'pending_replace')
    fail('BROKER_ORDER_UNRESOLVED', 'The order changed. Verify its current state at the broker before cancelling.', 409);
  // Save an observed fill before DELETE, even if the cancellation later
  // times out. A newer fill or terminal state always supersedes this read.
  await applyBrokerOrder(ctx, row, original);
  const reviewed = await owned(ctx.store, 'order_intents', row.key, ctx.user.id);
  if (TERMINAL_ORDER_STATES.has(reviewed.value.status) || reviewed.value.status === 'pending_cancel')
    return unchanged(reviewed.value);
  if (reviewed.value.replacedBy || reviewed.value.status === 'pending_replace' ||
      mergeBrokerOrder(reviewed.value, original) === reviewed.value)
    fail('BROKER_ORDER_UNRESOLVED', 'The order changed. Refresh its status before cancelling.', 409);
  let reserved = false;
  async function reserveCancellation() {
    const latest = await owned(ctx.store, 'order_intents', row.key, ctx.user.id);
    const grant = await owned(ctx.store, 'broker_connections', connection.key, ctx.user.id);
    if (latest.version !== reviewed.version || grant.value.status !== 'connected' ||
        grant.value.accountId !== connection.value.accountId || grant.value.mode !== connection.value.mode ||
        grant.value.connectionRevision !== connection.value.connectionRevision || grant.value.token?.iv !== connection.value.token?.iv)
      fail('EXECUTION_CHANGED', 'The order or broker connection changed during cancellation. Refresh its status before retrying.', 409);
    // Reserve the request before the DELETE. A timeout or crash cannot turn
    // a retry of this same request into a second broker instruction.
    const pending = { ...latest.value, status: 'pending_cancel', cancelRequestedAt: ctx.now };
    if (latest.value.status === 'manual_review') {
      delete pending.reason;
      delete pending.errorCode;
      delete pending.missingAtBroker;
    }
    const result = await ctx.store.transact([
      receipt, change('order_intents', latest.key, ctx.user.id, latest, pending),
      change('broker_connections', grant.key, ctx.user.id, grant, grant.value, grant.expiresAt),
    ]);
    if (result.status !== 'applied')
      fail('EXECUTION_CHANGED', 'Cancellation was superseded. Review the current order state.', 409);
    reserved = true;
  }
  try {
    await broker(connection.value, `orders/${encodeURIComponent(original.id)}`, {
      method: 'DELETE', beforeSend: reserveCancellation,
    });
  } catch (error) {
    if (reserved) {
      // Preserve the receipt even if no acknowledgment arrives. A later
      // explicit request can recheck the broker, never replay this DELETE.
      const unresolved = { ...reviewed.value, status: 'manual_review', cancelRequestedAt: ctx.now,
        reason: 'The cancellation was not confirmed. Verify the order at the broker.' };
      await ctx.store.transact([change('order_intents', row.key, ctx.user.id, { version: reviewed.version + 1 }, unresolved)]);
    }
    throw error;
  }
  const value = await updateRecord(ctx.store, 'order_intents', row.key, ctx.user.id, current => ({
    ...current, cancelRequestedAt: ctx.now,
    status: TERMINAL_ORDER_STATES.has(current.status) || ['manual_review', 'pending_replace'].includes(current.status) ? current.status : 'pending_cancel',
  }));
  if (TERMINAL_ORDER_STATES.has(value.status)) return { intent: value, unchanged: true };
  return { intent: value, message: 'Cancellation requested. Only the broker can confirm cancellation or a racing fill.', manageUrl: BROKER_MANAGEMENT_URL };
}
export async function listOrders(ctx, params = {}) {
  const rows = await ctx.store.list('order_intents', { ownerId: ctx.user.id, prefix: `${ctx.user.id}:`, limit: 1000, ...(params.afterKey ? { afterKey: params.afterKey } : {}) });
  return { intents: rows.map(row => row.value), nextCursor: rows.length === 1000 ? rows.at(-1).key : null, manageUrl: BROKER_MANAGEMENT_URL };
}
