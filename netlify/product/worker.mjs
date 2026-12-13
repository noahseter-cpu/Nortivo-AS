import crypto from 'node:crypto';
import { fail } from '../terminal/security.mjs';
import { change, owned, updateRecord, SYSTEM_OWNER, listAllRecords, recordPages } from './providers-core.mjs';
import { acquireAccountLease, releaseAccountLease, renewAccountLease, processOrder, reconcileIntent, enqueueOrder, requireOpenSession, inconsistentFill, verifiedHolding, TERMINAL_ORDER_STATES, awaitingDispatch, needsReplacementCheck } from './execution.mjs';
import { createBrokerClient, syncBroker } from './broker.mjs';
import { requireEntitlement } from './entitlements.mjs';
import { createDataProviders } from './providers-data.mjs';
import { usMarketSession } from '../research/us-market-session.mjs';
import { signals } from './execution-strategy.mjs';

export async function runAccountTick({ store, env, fetcher = fetch, ownerId, holder = crypto.randomUUID(), clock = Date.now, providers: suppliedProviders, isActive = () => true }) {
  const lease = await acquireAccountLease(store, ownerId, holder, clock()); if (!lease) return { status: 'leased_elsewhere' };
  const leaseHeartbeat = setInterval(() => { renewAccountLease(store, ownerId, lease, clock()).catch(() => {}); }, 10000);
  async function requireFeature(feature) {
    let account;
    try { account = await store.get('accounts', ownerId); }
    catch { fail('ACCOUNT_READ_FAILED', 'Account access could not be verified. Execution will retry after the next account check.', 503); }
    return requireEntitlement(account?.value || {}, feature, clock());
  }
  const accountContext = () => ({ store, env, fetcher, clock, isActive, now: clock(), user: { id: ownerId }, requireFeature,
    requireStepUp: () => { throw new Error('Worker cannot grant step-up authentication.'); } });
  const providers = suppliedProviders || createDataProviders(env, fetcher, store, clock);
  let reconciled = 0, processed = 0;
  try {
    const connections = (await listAllRecords(store, 'broker_connections', { ownerId, prefix: `${ownerId}:` })).filter(x => x.value.status === 'connected' && ['paper', 'live'].includes(x.value.mode));
    async function processConnection(connectionRow) {
      let ctx = accountContext(), connection = connectionRow.value, broker = createBrokerClient(env, fetcher);
      // Restart always reconciles actual positions/open orders and all nonterminal intents before entries.
      try { await syncBroker(ctx, connection.id); }
      catch (error) {
        // Concurrent account refreshes are local to this connection.
        if (error.code === 'CONCURRENT_UPDATE') error.code = 'BROKER_SYNC_SUPERSEDED';
        throw error;
      }
      const intents = await listAllRecords(store, 'order_intents', { ownerId, prefix: `${ownerId}:` });
      for (const row of intents.filter(r => r.value.connectionId === connection.id && !awaitingDispatch(r.value) &&
          (!TERMINAL_ORDER_STATES.has(r.value.status) || inconsistentFill(r.value) || needsReplacementCheck(r.value)))) {
        await reconcileIntent(accountContext(), row, broker, connection);
        reconciled++;
      }
      let canEnter = true;
      try { await ctx.requireFeature('automation.run'); }
      catch (error) {
        if (!['EMAIL_VERIFICATION_REQUIRED', 'UPGRADE_REQUIRED'].includes(error.code)) throw error;
        canEnter = false;
        await updateRecord(store, 'broker_connections', `${ownerId}:${connection.id}`, ownerId, current => ({
          ...current, automationEnabled: false,
          automationRevision: (current.automationRevision ?? 0) + Number(current.automationEnabled === true),
          stoppedReason: 'Subscription no longer permits automation. Existing protective orders remain at the broker. Stop, cancel and verified risk reduction remain available.',
          accessLostAt: clock(),
        }));
      }
      for (const row of intents.filter(r => r.value.connectionId === connection.id && awaitingDispatch(r.value))) { await processOrder(accountContext(), row, lease, providers); processed++; }
      if (!isActive()) return;
      const approved = await owned(store, 'broker_connections', connectionRow.key, ownerId);
      connection = approved.value;
      if (!canEnter || connection.status !== 'connected' || !connection.automationEnabled || !connection.strategyId) return;
      const strategyRow = await owned(store, 'strategies', `${ownerId}:${connection.strategyId}`, ownerId);
      const strategy = strategyRow.value;
      if (!strategy.enabled || strategy.id !== connection.strategyId || strategy.version !== connection.strategyVersion ||
          strategy.mode !== connection.mode || strategy.connectionId !== connection.id) {
        // A newer approval must survive a stale worker's attempt to stop the older one.
        await store.transact([change('broker_connections', approved.key, ownerId, approved, {
          ...connection, automationEnabled: false, automationRevision: (connection.automationRevision ?? 0) + 1, stoppedReason: 'Strategy binding changed. Review and authorize again.',
        })]);
        return;
      }
      const currentSession = usMarketSession(clock());
      if (!currentSession.open || strategy.evaluatedForClose === currentSession.closesAt) return;
      const { bars } = await providers.history({ instrumentId: strategy.instrumentId });
      if (!isActive()) return;
      const signal = signals(bars, strategy, clock()).at(-1);
      if (!signal || signal.time === strategy.lastEvaluatedBar) return;
      // 17 UTC is inside even an early-close US session. Use the actual next
      // trading day across weekends, holidays and DST, never an older crossover.
      const prior = usMarketSession(Date.parse(signal.time.slice(0, 10) + 'T17:00:00Z'));
      const session = usMarketSession(clock());
      if (!prior.open || !prior.nextOpen || !session.open || session.closesAt !== currentSession.closesAt ||
          Date.parse(prior.nextOpen) > clock() || usMarketSession(prior.nextOpen).closesAt !== session.closesAt) return;
      const held = verifiedHolding(connection.positions, strategy.instrumentId.split(':')[1], 'quantity');
      const wholeShares = held / 100000000n;
      const sell = signal.signal === 'sell';
      const evaluation = change('strategies', strategyRow.key, ownerId, strategyRow, {
        ...strategy, lastEvaluatedBar: signal.time, lastSignal: signal.signal, lastEvaluatedAt: clock(),
        evaluatedForClose: session.closesAt,
        lastSkippedReason: sell && held > 0n && !wholeShares ? 'FRACTIONAL_POSITION' : null,
      });
      // The broker can report fractional shares. Automation can only sell
      // complete shares. Never round a residual up or strand other accounts.
      if (!(signal.signal === 'buy' && held === 0n || sell && wholeShares > 0n)) {
        await store.transact([evaluation]);
        return;
      }
      // A holiday, closure or halt at the broker must not spend today's one decision.
      const marketClock = await broker(connection, 'clock');
      if (!isActive() || marketClock.is_open === false) return;
      requireOpenSession(marketClock, clock());
      const decision = {
        strategyId: strategy.id, strategyVersion: strategy.version, instrumentId: strategy.instrumentId,
        connectionId: connection.id, accountId: connection.accountId, mode: connection.mode,
        automationRevision: connection.automationRevision ?? 0, connectionVersion: approved.version,
        evaluation, validUntil: Math.min(Date.parse(session.closesAt), marketClock.next_close ? Date.parse(marketClock.next_close) : Infinity),
      };
      // Stable across retries, including a crash after the queue transaction.
      const id = `strategy-${strategy.id}-${strategy.version}-${signal.time.slice(0, 10)}`;
      try {
        const order = await enqueueOrder(accountContext(), {
          requestId: id, connectionId: connection.id, instrumentId: strategy.instrumentId, side: signal.signal,
          quantity: sell ? String(Math.min(Number(wholeShares), Number(strategy.quantity))) : strategy.quantity,
          type: 'market', timeInForce: 'day', reduceOnly: sell,
        }, { automated: true, decision });
        const intent = await owned(store, 'order_intents', `${ownerId}:${order.intent.id}`, ownerId);
        if (intent.value.status === 'pending') { await processOrder(accountContext(), intent, lease, providers); processed++; }
      } catch (error) {
        if (error.code !== 'AUTOMATION_STOPPED') throw error;
      }
    }
    // Retain the owner lease and serialize dispatch. A failed broker snapshot
    // blocks that account and its aliases, while independent exits still run.
    const blocked = new Set(), connectionFailures = [];
    let firstFailure;
    for (const row of connections) {
      if (!isActive()) break;
      const { mode, accountId } = row.value;
      const identity = JSON.stringify([mode, accountId]);
      if (blocked.has(identity)) continue;
      try { await processConnection(row); }
      catch (error) {
        if (!accountId || !/^(?:BROKER_|PROVIDER_|LIVE_RELEASE_BLOCKED$|LIVE_CONSENT_REQUIRED$|NON_DISPLAY_PERMISSION_REQUIRED$|COMMERCIAL_PERMISSION_REQUIRED$|MARKET_CLOSED$|UNSUPPORTED_ORDER$|INVALID_STRATEGY$|INVALID_LIMIT_PRICE$)/.test(error?.code)) throw error;
        blocked.add(identity);
        connectionFailures.push({ connectionId: row.value.id, code: error.code });
        firstFailure ??= error;
      }
    }
    if (firstFailure) {
      firstFailure.connectionFailures = connectionFailures;
      throw firstFailure;
    }
    return { status: 'completed', reconciled, processed };
  } finally { clearInterval(leaseHeartbeat); await releaseAccountLease(store, ownerId, lease, clock()); }
}

export function createDurableWorker({ store, env, fetcher = fetch, clock = Date.now, instanceId = crypto.randomUUID(), onError = () => {} }) {
  let stopped = true, busy = false, timer, heartbeatTimer, skippedTicks = 0, generation = 0;
  async function heartbeat(extra = {}) { return updateRecord(store, 'worker_health', 'executor', SYSTEM_OWNER, current => ({ ...current, instanceId, lastHeartbeatAt: clock(), pid: process.pid, runtime: 'persistent_node', ...extra })); }
  async function tick() {
    if (stopped) return;
    if (busy) { skippedTicks++; return; }
    busy = true;
    // A restart cannot revive an old cycle that was waiting on I/O.
    const cycle = generation, isActive = () => !stopped && cycle === generation;
    const started = clock();
    try {
      const ownerSet = new Set();
      for await (const rows of recordPages(store, 'broker_connections')) for (const row of rows) if (row.value.status === 'connected' && row.value.ownerId) ownerSet.add(row.value.ownerId);
      const owners = [...ownerSet];
      let failures = 0, examined = 0, maxWaitMs = 0;
      for (const ownerId of owners) {
        if (!isActive()) break;
        examined++;
        maxWaitMs = Math.max(maxWaitMs, clock() - started);
        try { await runAccountTick({ store, env, fetcher, ownerId, holder: instanceId, clock, isActive }); }
        catch (error) {
          if (!isActive()) break;
          failures++;
          if (error.connectionFailures?.length) {
            for (const { connectionId, code } of error.connectionFailures) onError({ ownerId, connectionId, code });
          } else onError({ ownerId, code: error.code || 'WORKER_FAILURE' });
        }
      }
      if (isActive()) await heartbeat({ lastCompletedAt: clock(), accountsExamined: examined, failures,
        lastTickMs: clock() - started, maxAccountWaitMs: maxWaitMs, skippedTicks, status: failures ? 'degraded' : 'running' });
    } catch (error) { if (!isActive()) return; onError({ code: error.code || 'WORKER_FAILURE' }); await heartbeat({ status: 'degraded', lastErrorCode: error.code || 'WORKER_FAILURE' }); }
    finally { busy = false; }
  }
  return {
    async start() {
      if (!stopped) return; stopped = false;
      const cycle = ++generation;
      try { await heartbeat({ startedAt: clock(), status: 'starting' }); }
      catch (error) { if (cycle === generation) stopped = true; throw error; }
      if (stopped || cycle !== generation) return;
      // Independent persisted heartbeats cannot claim a successful completed execution tick.
      heartbeatTimer = setInterval(() => { heartbeat().catch(() => onError({ code: 'HEARTBEAT_FAILED' })); }, 10000);
      timer = setInterval(() => { tick().catch(() => onError({ code: 'WORKER_FAILURE' })); }, 15000);
      await tick();
    },
    async stop() { stopped = true; clearInterval(timer); clearInterval(heartbeatTimer); await heartbeat({ status: 'stopped', stoppedAt: clock() }); },
    tick,
  };
}
