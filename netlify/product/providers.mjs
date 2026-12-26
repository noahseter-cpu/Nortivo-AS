import { fail, commandDigest, isLocalRuntime } from '../terminal/security.mjs';
import { IEX_TRADE_MAX_AGE_MS } from '../../services/market-data/providers/alpaca.mjs';
import { createDataProviders, instrument, quoteSessionFreshness, delayedQuoteFreshness, HISTORY_CONTRACT, QUOTE_CONTRACT, NEWS_CONTRACT, CALENDAR_CONTRACT } from './providers-data.mjs';
import { rightsFor, providerEvidenceScope, publishedSession, dailyEvidence, SYSTEM_OWNER, updateRecord, requestId, owned, change, listAllRecords, dataProviderFor, NORTIVO_ENGINE_PROVIDER, NORTIVO_ENGINE_NAME, NORTIVO_ENGINE_URL, ownerMarketActive, DEFAULT_WATCHLIST } from './providers-core.mjs';
import { liveRelease } from './broker-release.mjs';
import { getAiUsage, explainAi, AI_MODELS } from './ai.mjs';
import { getBrokerStatus, connectBroker, brokerControl, syncBroker, brokerConfigured, brokerPaperApproved } from './broker.mjs';
import { isDirectAdapter, connectDirectBroker, syncDirectBroker, submitDirectBrokerOrder, cancelDirectBrokerOrder } from './broker-hub.mjs';
import { enqueueOrder, cancelOrder, listOrders } from './execution.mjs';
import { handleStrategy } from './execution-strategy.mjs';
import { deriveEntitlements } from './entitlements.mjs';
import { isOwnerContext } from './owner.mjs';
import { createNortivoDataProviders } from './providers-nortivo.mjs';

export function createProductProviders(env = process.env, fetcher = fetch, store, clock = Date.now) {
  const data = createDataProviders(env, fetcher, store, clock);
  return { ...data, market: { quote: input => data.quotes({ instrumentId: typeof input === 'string' ? input : input.id }), fx: data.fx }, quote: input => data.quotes({ instrumentId: typeof input === 'string' ? input : input.id }) };
}
export function usesOwnerMarket(ctx) { return isOwnerContext(ctx) && ownerMarketActive(ctx.env); }
const ownerProviderBases = new WeakMap();
export function getProviders(ctx) {
  const base = ownerProviderBases.get(ctx.providers) || ctx.providers || createProductProviders(ctx.env, ctx.fetcher, ctx.store, ctx.clock);
  if (!usesOwnerMarket(ctx)) return base;
  const market = createNortivoDataProviders({ env: ctx.env, fetcher: ctx.fetcher, store: ctx.store, clock: typeof ctx.clock === 'function' ? ctx.clock : () => Number.isFinite(ctx.now) ? ctx.now : Date.now() });
  const providers = { ...base, ...market, market: { quote: input => market.quotes({ instrumentId: typeof input === 'string' ? input : input.id }), fx: market.fx }, quote: input => market.quotes({ instrumentId: typeof input === 'string' ? input : input.id }) };
  ownerProviderBases.set(providers, base);
  return providers;
}
async function mutateAccount(ctx, action, body, transform) {
  const id = requestId(body.requestId), key = `integration:${ctx.user.id}:${id}`, digest = commandDigest({ action, ...body });
  for (let attempt = 0; attempt < 12; attempt++) {
    const receipt = await ctx.store.get('receipts', key);
    if (receipt) { if (receipt.ownerId !== ctx.user.id || receipt.value.digest !== digest) fail('IDEMPOTENCY_CONFLICT', 'That request ID was already used for another account action.', 409); return receipt.value.result; }
    const account = await owned(ctx.store, 'accounts', ctx.user.id, ctx.user.id), { value, result } = await transform(account.value);
    const commit = await ctx.store.transact([change('accounts', ctx.user.id, ctx.user.id, account, value), change('receipts', key, ctx.user.id, null, { digest, result, createdAt: ctx.now })]);
    if (commit.status === 'applied') return result;
  }
  fail('CONCURRENT_UPDATE', 'The account changed. Retry with the same request ID.', 409);
}
// Persisted evidence can come from another process. A future timestamp cannot
// establish that a provider or worker completed a check in this window.
function evidenceAge(now, at) {
  return Number.isSafeInteger(at) && at > 0 && at <= now ? now - at : Infinity;
}
export async function getIntegrationReadiness(ctx, { brokerStatus } = {}) {
  const env = ctx.env || {}, store = ctx.store, startedAt = ctx.now ?? Date.now(), entitlements = ctx.entitlements || deriveEntitlements(ctx.account || {}, startedAt), features = entitlements.features || [];
  const ownerMarket = usesOwnerMarket(ctx), ownerConfigured = Boolean(env.APCA_API_KEY_ID && env.APCA_API_SECRET_KEY);
  const marketProvider = ownerMarket ? 'alpaca' : dataProviderFor(env, 'market');
  const newsProvider = dataProviderFor(env, 'news');
  const calendarProvider = dataProviderFor(env, 'calendar');
  const marketConfigured = ownerMarket ? ownerConfigured : (marketProvider === NORTIVO_ENGINE_PROVIDER || Boolean(env.TWELVE_DATA_API_KEY));
  const newsConfigured = newsProvider === NORTIVO_ENGINE_PROVIDER || Boolean(env.FINNHUB_API_KEY);
  const calendarConfigured = calendarProvider === NORTIVO_ENGINE_PROVIDER || Boolean(env.TRADING_ECONOMICS_API_KEY);
  const config = { market: [marketProvider, marketConfigured, 'market.read'], news: [newsProvider, newsConfigured, 'news.read'], calendar: [calendarProvider, calendarConfigured, 'calendar.read'] };
  // Independent evidence reads share no locks or authority. Read them together,
  // and use the same market evidence for quotes and daily-history readiness.
  const healthKeys = [ownerMarket ? 'owner_market' : 'market', 'news', 'calendar', 'ai', 'broker'];
  const connectionsPromise = ctx.user?.id && store ? Promise.resolve(brokerStatus ?? getBrokerStatus(ctx)) : Promise.resolve({ connections: [] });
  const releasePromise = ctx.user?.id && store ? connectionsPromise.then(value => ({ enabled: value.liveReleaseEnabled, expiresAt: value.liveReleaseExpiresAt })) : store ? liveRelease(ctx) : Promise.resolve({ enabled: false });
  const [healthRows, heartbeatRow, connections, release] = await Promise.all([
    Promise.all(healthKeys.map(key => store ? store.get('provider_health', key) : null)),
    store ? store.get('worker_health', 'executor') : null, connectionsPromise, releasePromise,
  ]);
  const now = ctx.clock?.() ?? startedAt;
  const states = Object.fromEntries(['market', 'news', 'calendar', 'ai', 'broker'].map((name, index) => [name, healthRows[index]?.value || null]));
  const marketScope = providerEvidenceScope(env, marketProvider);
  const result = {};
  for (const [name, [provider, configured, feature]] of Object.entries(config)) {
    const rights = name === 'market' && ownerMarket ? { ready: ownerConfigured, nonDisplay: ownerConfigured, coverage: 'IEX single-venue data; private owner access, not consolidated US prices or public redistribution.' } : rightsFor(env, name, provider), state = states[name];
    const lastDataSuccess = name === 'market' ? state?.quoteSuccessAt : state?.lastSuccessAt;
    const currentEvidence = evidenceAge(now, lastDataSuccess) < (name === 'market' ? 15 * 60000 : 60 * 60000);
    const scopeMatches = name === 'market'
      ? marketScope && state?.quoteScope === marketScope
      : state?.dataContract === (name === 'news' ? NEWS_CONTRACT : CALENDAR_CONTRACT)
        && state.dataScope && state.dataScope === providerEvidenceScope(env, provider, name);
    const reachable = configured && rights.ready && state?.provider === provider && (scopeMatches || state.reachable === false)
      ? state.reachable ?? null : null;
    const isEngine = provider === NORTIVO_ENGINE_PROVIDER;
    const providerLabel = isEngine ? NORTIVO_ENGINE_NAME : provider === 'alpaca' ? 'Nortivo Data / Alpaca IEX' : provider === 'twelve' ? 'Twelve Data' : provider === 'finnhub' ? 'Finnhub' : 'Trading Economics';
    const sourceUrl = isEngine ? NORTIVO_ENGINE_URL : name === 'market' ? ownerMarket ? 'https://alpaca.markets' : 'https://twelvedata.com' : name === 'news' ? 'https://finnhub.io' : 'https://tradingeconomics.com';
    const okReason = isEngine ? `${NORTIVO_ENGINE_NAME} first-party feed was verified.` : ownerMarket && name === 'market' ? 'Authenticated private IEX data was received for the owner.' : 'Authenticated provider data was received.';
    result[name] = { provider: providerLabel, configured, permissionsReady: rights.ready, reachable, freshness: reachable === true ? currentEvidence ? state.freshness || 'current' : 'stale' : 'unavailable', planIncluded: features.includes(feature), connected: reachable === true, authorized: rights.ready, lastSuccessAt: state?.lastSuccessAt || null, reason: !configured ? 'Service setup is pending.' : !rights.ready ? 'Commercial permissions are pending.' : reachable === null ? 'The authenticated provider connection has not been verified.' : reachable === false ? 'The data service is temporarily unavailable.' : !currentEvidence ? 'The last successful provider check is stale.' : okReason, coverage: rights.coverage, sourceUrl, ...(name === 'market' && ownerMarket ? { privateOwnerUse: true, publicRedistribution: false } : {}) };
    if (name === 'market') {
      // The source timestamp, not the time we fetched it, determines whether
      // this quote can attest to the open or most recently completed session.
      const observed = state?.quoteAsOf <= state?.quoteSuccessAt && state.quoteSuccessAt > (state.lastOutageAt ?? 0)
        ? quoteSessionFreshness(state.quoteAsOf, now) : 'unverified';
      const matchesSession = ['current', 'market_closed'].includes(observed) && state?.quoteFreshness === observed;
      if (ownerMarket && result.market.freshness === 'current' &&
          (evidenceAge(now, state.quoteAsOf) > IEX_TRADE_MAX_AGE_MS || state.quoteAsOf > state.quoteSuccessAt))
        result.market.freshness = 'stale';
      if (!ownerMarket && result.market.freshness === 'delayed')
        result.market.freshness = delayedQuoteFreshness(state.quoteAsOf, now, rights.delayMinutes);
      if (!ownerMarket && !matchesSession && ['current', 'market_closed'].includes(result.market.freshness))
        result.market.freshness = observed === 'stale' ? 'stale' : 'unverified';
      result.market.customerExecutionFeed = !ownerMarket && reachable === true && currentEvidence
        && rights.nonDisplay === true && rights.delayMinutes === 0
        && state.quoteContract === QUOTE_CONTRACT && matchesSession;
    }
  }
  const aiScope = providerEvidenceScope(env, 'openai');
  const useCfAi = !env.OPENAI_API_KEY && typeof env.CF_AI_BINDING?.run === 'function';
  const aiConfigured = Boolean(aiScope && (useCfAi || Object.hasOwn(AI_MODELS, env.PRODUCT_OPENAI_MODEL || 'gpt-6-luna')));
  const aiState = aiConfigured && states.ai?.dataScope === aiScope ? states.ai : null;
  const aiCurrent = aiState?.reachable === true && evidenceAge(now, aiState.lastSuccessAt) < 86400000;
  const researchState = marketScope && states.market?.historyScope === marketScope ? states.market : null;
  const researchProvider = marketProvider;
  const researchRights = ownerMarket ? { nonDisplay: ownerConfigured, delayMinutes: 0 } : rightsFor(env, 'market', marketProvider);
  const researchVerified = evidenceAge(now, researchState?.historySuccessAt) < 86400000
    && Number.isSafeInteger(researchState.historyBars) && researchState.historyBars >= 52
    && Number.isSafeInteger(researchState.historyPublishedBars) && researchState.historyPublishedBars >= 52
    && researchState.historyPublishedBars <= researchState.historyBars
    && typeof researchState.historyPublishedSession === 'string'
    && researchState.historyPublishedSession === publishedSession(now, researchRights.delayMinutes)
    && researchState.provider === researchProvider
    && (ownerMarket || researchState.historyContract === HISTORY_CONTRACT);
  result.strategy = { implemented: true, supported: researchRights.nonDisplay && researchVerified, configured: marketConfigured, permissionsReady: researchRights.nonDisplay, reachable: researchState?.reachable ?? null, freshness: researchVerified ? 'current' : 'unavailable', planIncluded: features.includes('strategy.write'), definitions: ['daily_sma_crossover', 'next_daily_open_backtest', 'bounded_20_50_sma_scan'], historyBars: researchState?.historyBars || 0, reason: !researchRights.nonDisplay ? 'Licensed non-display history permission is pending.' : !researchVerified ? 'The provider has not supplied sufficient verified daily history.' : ownerMarket ? 'Private IEX daily history is available for owner research; single-venue volume limitations apply.' : researchProvider === NORTIVO_ENGINE_PROVIDER ? `${NORTIVO_ENGINE_NAME} daily SMA research tools have verified adjusted history.` : 'Supported daily SMA research tools have verified licensed history.' };
  result.ai = { provider: useCfAi ? 'Cloudflare Workers AI' : 'OpenAI', model: useCfAi ? (env.CLOUDFLARE_AI_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast') : (env.PRODUCT_OPENAI_MODEL || 'gpt-6-luna'), configured: aiConfigured, permissionsReady: aiConfigured, reachable: aiCurrent ? true : aiState?.reachable === false ? false : null, freshness: aiCurrent ? 'current' : 'unavailable', planIncluded: features.includes('ai.basic'), connected: aiCurrent, authorized: aiConfigured, reason: !aiConfigured ? 'AI explanations await server configuration.' : !aiCurrent ? 'The configured model needs a recent authenticated explanation.' : 'The provider completed an authenticated explanation.' };
  const connected = connections.connections.some(x => x.authorized), configured = brokerConfigured(env), approved = brokerPaperApproved(env);
  const brokerHealth = states.broker, brokerReachable = brokerHealth?.appClientId === env.ALPACA_OAUTH_CLIENT_ID && brokerHealth?.reachable === true && evidenceAge(now, brokerHealth.lastSuccessAt) < 86400000;
  const liveEnabled = release.enabled === true && (release.expiresAt === undefined || release.expiresAt > now);
  const liveAt = brokerHealth?.verifiedMode === 'live' ? brokerHealth.lastSuccessAt : brokerHealth?.lastLiveSuccessAt;
  const liveVerified = brokerReachable && evidenceAge(now, liveAt) < 86400000;
  result.broker = { provider: 'Alpaca', configured, permissionsReady: approved, reachable: brokerHealth ? brokerReachable : null, freshness: brokerReachable ? 'current' : 'unavailable', purchasable: liveEnabled && approved && configured && liveVerified, planIncluded: features.includes('broker.connect'), connected, authorized: connected, liveReleaseEnabled: liveEnabled, mode: liveEnabled ? 'paper_or_live' : 'paper', reason: connected ? liveEnabled ? 'Broker account authorized.' : 'Paper account authorized; live release is pending.' : !configured || !approved ? 'Approved brokerage setup is pending.' : 'Connect your eligible Alpaca account.', manageUrl: 'https://app.alpaca.markets/' };
  const heartbeat = heartbeatRow?.value;
  const alive = evidenceAge(now, heartbeat?.lastHeartbeatAt) <= 45000 && heartbeat.status !== 'stopped';
  const completed = evidenceAge(now, heartbeat?.lastCompletedAt) < 90000 && heartbeat.lastCompletedAt <= heartbeat.lastHeartbeatAt;
  const workerReady = alive && completed && heartbeat.status === 'running';
  result.worker = { configured: Boolean(heartbeat), permissionsReady: true, reachable: heartbeat ? alive : null, freshness: workerReady ? 'current' : 'unavailable', planIncluded: features.includes('automation.run'), connected: workerReady, authorized: true, lastHeartbeatAt: heartbeat?.lastHeartbeatAt || null, lastCompletedAt: heartbeat?.lastCompletedAt || null, reason: workerReady ? 'The persistent worker is running and completed a recent cycle.' : alive ? 'The worker is alive but has not completed a healthy recent cycle.' : 'The background worker is not currently verified.' };
  return result;
}
export async function getIntegrationSnapshot(ctx, { readiness, broker } = {}) {
  const brokerPromise = broker ?? getBrokerStatus(ctx);
  const [ready, ai, status] = await Promise.all([readiness ?? getIntegrationReadiness(ctx, { brokerStatus: brokerPromise }), getAiUsage(ctx, (ctx.entitlements || deriveEntitlements(ctx.account || {}, ctx.now)).tier), brokerPromise]);
  return { readiness: ready, ai, broker: status };
}
export async function handleIntegrations(ctx, action, body = {}, params = {}) {
  const providers = getProviders(ctx);
  if (action === 'product-watchlist') {
    if (!body) return { instrumentIds: Array.isArray(ctx.account?.watchlist) ? ctx.account.watchlist : [...DEFAULT_WATCHLIST] };
    await ctx.requireFeature('market.read');
    requestId(body.requestId); instrument(body.instrumentId);
    if (!['add', 'remove'].includes(body.type)) fail('INVALID_WATCHLIST_ACTION', 'Choose add or remove.', 400);
    return mutateAccount(ctx, action, body, current => { const ids = new Set(current?.watchlist || []); if (body.type === 'add') ids.add(body.instrumentId); else ids.delete(body.instrumentId); if (ids.size > 100) fail('WATCHLIST_LIMIT', 'A watchlist can contain up to 100 instruments.', 409); return { value: { ...current, watchlist: [...ids] }, result: { instrumentIds: [...ids] } }; });
  }
  if (action === 'product-reminders') {
    const envelope = reminders => ({ reminders, channel: 'in_app', backgroundDelivery: false });
    if (!body) return envelope(ctx.account?.reminders || []);
    requestId(body.requestId);
    if (!['add', 'remove'].includes(body.type) || typeof body.eventId !== 'string') fail('INVALID_REMINDER', 'Choose a calendar event and add or remove its reminder.', 400);
    if (body.type === 'add') await ctx.requireFeature('calendar.read');
    // A committed receipt must be replayable without another provider call.
    // Reuse the same calendar on CAS retries, but always recheck the clock.
    let calendar;
    return mutateAccount(ctx, action, body, async current => {
      let reminder;
      if (body.type === 'add') {
        const leadMinutes = body.leadMinutes ?? 5;
        if (![0, 5, 15, 60].includes(leadMinutes)) fail('INVALID_REMINDER', 'Choose 0, 5, 15 or 60 minutes before release.', 400);
        calendar ??= await providers.calendar();
        const event = calendar.events.find(x => x.id === body.eventId);
        const time = Date.parse(event?.time), now = ctx.clock?.() ?? ctx.now;
        if (!Number.isFinite(time) || time <= now) fail('EVENT_UNAVAILABLE', 'Choose an upcoming event from the current licensed calendar.', 409);
        reminder = { eventId: event.id, eventTime: event.time, title: event.title, remindAt: time - leadMinutes * 60000, leadMinutes, estimatedTime: event.estimatedTime, channel: 'in_app', requiresOpenTab: true, lastProviderUpdateAt: calendar.asOf, createdAt: now };
      }
      const reminders = (current.reminders || []).filter(x => x.eventId !== body.eventId); if (reminder) reminders.push(reminder);
      if (reminders.length > 100) fail('REMINDER_LIMIT', 'Up to 100 in-app event reminders can be saved.', 409);
      return { value: { ...current, reminders }, result: envelope(reminders) };
    });
  }
  if (action === 'product-catalog') { await ctx.requireFeature('market.read'); return providers.catalog(params); }
  if (action === 'product-quotes') {
    await ctx.requireFeature('market.read');
    // Loopback-only, display-only. Keep chart history out of adviser and execution providers.
    if (isLocalRuntime(ctx.env) && ctx.env.PRODUCT_STREAM_FIXTURE === 'true' &&
        ctx.env.PRODUCT_LOCAL_TENCENT === 'true' && /^http:\/\/127\.0\.0\.1:\d+$/.test(ctx.origin) &&
        ctx.legacyStore?.kind === 'local-sqlite') {
      if (ctx.entitlements?.tier !== 'pro' || ctx.account?.disabled || ctx.account?.deletionRequest)
        fail('STREAM_DISABLED','Streaming is unavailable for this account.',403);
      const {id} = instrument(params.instrumentId);
      if (params.resolution && !['1min','5min','15min','30min','1h','1day'].includes(params.resolution))
        fail('INVALID_TIMEFRAME','Choose a supported chart interval.',400);
      const chart = params.resolution ? await ctx.env.localChartHistory?.(id,params.resolution) : null;
      // Re-read after history I/O. A newer observation may already be on the socket.
      const quote = ctx.env.localTencentSnapshot?.(id) ?? null;
      return {quote:quote ? {...quote,streamed:true} : null,source:'Tencent',executionEligible:false,
        bars:chart?.bars ?? [],streamOnly:!chart?.bars?.length,
        ...(chart ? {history:chart.history,barsFetchedAt:chart.barsFetchedAt} : {})};
    }
    // Watchlist refresh / batch chart prewarm: one batched read for up to 12 comma-separated instrument IDs.
    if (typeof params.instrumentIds === 'string' && !params.instrumentId && typeof providers.quotesBatch === 'function') {
      const ids = [...new Set(params.instrumentIds.split(',').map(value => value.trim()).filter(Boolean))];
      if (!ids.length || ids.length > 12) fail('INVALID_BATCH', 'Provide 1–12 instrument IDs.', 400);
      if (params.resolution && !['1min','5min','15min','30min','1h','1day'].includes(params.resolution))
        fail('INVALID_TIMEFRAME', 'Choose a supported chart interval.', 400);
      for (const id of ids) instrument(id);
      return providers.quotesBatch({ instrumentIds: ids, ...(params.resolution ? { resolution: params.resolution } : {}) });
    }
    return providers.quotes(params);
  }
  if (action === 'product-news') { await ctx.requireFeature('news.read'); return providers.news(params); }
  if (action === 'product-calendar') {
    await ctx.requireFeature('calendar.read'); const data = await providers.calendar(params);
    const observed = Date.parse(data.asOf);
    if (ctx.account?.reminders?.length && Number.isFinite(observed)) {
      await updateRecord(ctx.store, 'accounts', ctx.user.id, ctx.user.id, current => ({
        ...current, reminders: (current.reminders || []).map(reminder => {
          const event = data.events.find(x => x.id === reminder.eventId);
          const time = Date.parse(event?.time);
          if (!Number.isFinite(time) || Date.parse(reminder.lastProviderUpdateAt) > observed) return reminder;
          return { ...reminder, eventTime: event.time, remindAt: time - reminder.leadMinutes * 60000,
            estimatedTime: event.estimatedTime, lastProviderUpdateAt: data.asOf };
        })
      }));
    }
    return data;
  }
  if (action === 'product-market-watch'){
    const {marketWatch}=await import('./market-watch.mjs');
    return marketWatch(ctx,body,providers);
  }
  if (action === 'product-stock-analysis'){
    const {analyzeStock}=await import('./stock-analysis.mjs');
    return analyzeStock(ctx,body,providers);
  }
  if (action === 'product-crypto') {
    const op = body?.operation ?? params?.operation;
    if (['catalog', 'quote', 'batch', 'candles', 'analytics', 'microstructure'].includes(op)) {
      await ctx.requireFeature('market.read');
      if (typeof providers.cryptoQuotes !== 'function') {
        fail('INTEGRATION_NOT_CONFIGURED', "Live crypto data requires Nortivo's Engine.", 503);
      }
      if (op === 'catalog') return providers.cryptoCatalog();
      if (op === 'quote') return providers.cryptoQuotes({ pair: body?.pair ?? params?.pair, instrumentId: body?.instrumentId ?? params?.instrumentId });
      if (op === 'batch') {
        const rawPairs = body?.pairs ?? (typeof params?.pairs === 'string' && params.pairs.trim()
          ? params.pairs.split(',').map(v => v.trim()).filter(Boolean) : undefined);
        return providers.cryptoQuotesBatch({ pairs: rawPairs });
      }
      if (op === 'candles') {
        const rawLimit = body?.limit ?? params?.limit;
        const limit = rawLimit !== undefined && rawLimit !== '' ? Number(rawLimit) : undefined;
        return providers.cryptoCandles({ pair: body?.pair ?? params?.pair, instrumentId: body?.instrumentId ?? params?.instrumentId, interval: body?.interval ?? params?.interval ?? '5m', ...(Number.isInteger(limit) ? { limit } : {}) });
      }
      if (op === 'analytics') return providers.cryptoAnalytics({ pair: body?.pair ?? params?.pair, instrumentId: body?.instrumentId ?? params?.instrumentId, interval: body?.interval ?? params?.interval ?? '1d', benchmarkPair: body?.benchmarkPair ?? params?.benchmarkPair });
      if (op === 'microstructure' && typeof providers.cryptoMicrostructure === 'function') {
        const rawPairs = body?.pairs ?? (typeof params?.pairs === 'string' && params.pairs.trim()
          ? params.pairs.split(',').map(v => v.trim()).filter(Boolean) : undefined);
        return providers.cryptoMicrostructure({ pair: body?.pair ?? params?.pair, pairs: rawPairs });
      }
    }
    if (['spot_state', 'spot_buy', 'spot_sell', 'spot_reset'].includes(op)) {
      if (op === 'spot_state' && ctx.method !== 'GET') fail('METHOD_NOT_ALLOWED', 'Use GET.', 405);
      if (op !== 'spot_state' && ctx.method !== 'POST') fail('METHOD_NOT_ALLOWED', 'Use POST.', 405);
      if (typeof providers.cryptoQuotes !== 'function') {
        fail('INTEGRATION_NOT_CONFIGURED', "Live crypto trading requires Nortivo's Engine.", 503);
      }
      const { cryptoSpotAction } = await import('./crypto-spot.mjs');
      return cryptoSpotAction(ctx, body, providers, op);
    }
    if (['bot_state', 'bot_backtest', 'bot_start', 'bot_stop', 'bot_tick', 'bot_reset'].includes(op)) {
      if (op === 'bot_state' && ctx.method !== 'GET') fail('METHOD_NOT_ALLOWED', 'Use GET.', 405);
      if (op !== 'bot_state' && ctx.method !== 'POST') fail('METHOD_NOT_ALLOWED', 'Use POST.', 405);
      if (typeof providers.cryptoCandles !== 'function') {
        fail('INTEGRATION_NOT_CONFIGURED', "Automated crypto bots require Nortivo's Engine.", 503);
      }
      const { cryptoBotAction } = await import('./crypto-bot.mjs');
      return cryptoBotAction(ctx, body, providers, op);
    }
    const {cryptoAction}=await import('./crypto-paper.mjs');
    return cryptoAction(ctx,body);
  }
  if (action === 'product-crypto-live'){
    await ctx.requireFeature('market.read');
    if (typeof providers.cryptoQuotes !== 'function') {
      fail('INTEGRATION_NOT_CONFIGURED', "Live crypto data requires Nortivo's Engine.", 503);
    }
    const op = body?.operation ?? params?.operation ?? 'quote';
    if (op === 'catalog') return providers.cryptoCatalog();
    if (op === 'quote') return providers.cryptoQuotes({ pair: body?.pair ?? params?.pair, instrumentId: body?.instrumentId ?? params?.instrumentId });
    if (op === 'batch') return providers.cryptoQuotesBatch({ pairs: body?.pairs });
    if (op === 'candles') return providers.cryptoCandles({ pair: body?.pair ?? params?.pair, instrumentId: body?.instrumentId ?? params?.instrumentId, interval: body?.interval ?? params?.interval ?? '1h', limit: body?.limit });
    if (op === 'analytics') return providers.cryptoAnalytics({ pair: body?.pair ?? params?.pair, instrumentId: body?.instrumentId ?? params?.instrumentId, interval: body?.interval ?? params?.interval ?? '1d', benchmarkPair: body?.benchmarkPair });
    fail('INVALID_REQUEST', 'Unsupported crypto operation.', 400);
  }
  if (action === 'product-ai-usage') return getAiUsage(ctx, deriveEntitlements(ctx.account, ctx.now).tier);
  if (action === 'product-ai') return explainAi(ctx, body, providers);
  if (action === 'product-broker-status') return getBrokerStatus(ctx);
  if (action === 'product-broker-connect') {
    if (isDirectAdapter(body?.provider)) return connectDirectBroker(ctx, body);
    return connectBroker(ctx, body);
  }
  if (action === 'product-broker-sync') {
    const existing = await ctx.store.get('broker_connections', `${ctx.user.id}:${body.connectionId}`);
    if (existing?.ownerId === ctx.user.id && isDirectAdapter(existing.value?.adapter)) {
      return { connection: await syncDirectBroker(ctx, body.connectionId) };
    }
    return { connection: await syncBroker(ctx, body.connectionId) };
  }
  // Web forms must name the exact approval revision they displayed.
  if (action === 'product-broker-consent' && (!Number.isSafeInteger(body.expectedAutomationRevision) || body.expectedAutomationRevision < 0))
    fail('CONSENT_CONFLICT', 'Refresh the broker settings and review the current account before confirming.', 409);
  if (['product-broker-consent', 'product-broker-stop', 'product-broker-disconnect'].includes(action)) return brokerControl(ctx, action, body);
  if (action === 'product-broker-order') {
    const existing = body?.connectionId ? await ctx.store.get('broker_connections', `${ctx.user.id}:${body.connectionId}`) : null;
    if (existing?.ownerId === ctx.user.id && isDirectAdapter(existing.value?.adapter)) {
      return submitDirectBrokerOrder(ctx, body);
    }
    return enqueueOrder(ctx, body);
  }
  if (action === 'product-broker-orders') return listOrders(ctx, params);
  if (action === 'product-broker-cancel') {
    if (body?.connectionId && body?.brokerOrderId) {
      const existing = await ctx.store.get('broker_connections', `${ctx.user.id}:${body.connectionId}`);
      if (existing?.ownerId === ctx.user.id && isDirectAdapter(existing.value?.adapter)) {
        return cancelDirectBrokerOrder(ctx, body);
      }
    }
    if (body?.intentId) {
      const intentRow = await ctx.store.get('order_intents', `${ctx.user.id}:${body.intentId}`);
      if (intentRow?.ownerId === ctx.user.id && isDirectAdapter(intentRow.value?.adapter)) {
        return cancelDirectBrokerOrder(ctx, body);
      }
    }
    return cancelOrder(ctx, body);
  }
  if (['product-strategy', 'product-backtest', 'product-scan'].includes(action)) return handleStrategy(ctx, action, body, params, providers);
  if (action === 'product-health') {
    if (!isOwnerContext(ctx) && !(ctx.env.PRODUCT_ADMIN_USER_IDS || '').split(',').map(id=>id.trim()).includes(ctx.user.id)) fail('ADMIN_REQUIRED', 'This operational view is restricted to the owner.', 403);
    return { readiness: await getIntegrationReadiness(ctx), providerAttempts: (await ctx.store.list('provider_meter', { ownerId: SYSTEM_OWNER, limit: 50 })).map(r => ({ key: r.key, ...r.value })), unresolvedOrderScope:'Current owner account only. Other affected accounts are identified by ownerId in private persistent-worker logs.', unresolvedOrders: (await listAllRecords(ctx.store, 'order_intents', { ownerId: ctx.user.id })).filter(r => ['unknown', 'submitting', 'manual_review'].includes(r.value.status)).map(r => ({ intentId: r.value.id, status: r.value.status, since: r.value.createdAt })) };
  }
  if (action === 'product-health-probe') {
    if (!isOwnerContext(ctx) && !(ctx.env.PRODUCT_ADMIN_USER_IDS || '').split(',').map(id=>id.trim()).includes(ctx.user.id)) fail('ADMIN_REQUIRED', 'Only the owner can verify configured integrations.', 403);
    requestId(body.requestId);
    if (!Array.isArray(body.services) || !body.services.length || body.services.length > 8 || body.services.some(x => !['market', 'strategy', 'news', 'calendar', 'ai', 'broker', 'broker_oauth_paper', 'broker_oauth_live'].includes(x)) || new Set(body.services).size !== body.services.length) fail('INVALID_PROBE', 'Choose the supported services to verify.', 400);
    // An operator with a private IEX feed can independently verify the feed
    // sold to customers. Keep this opt-in check separate from AI and brokerage.
    const customer = body.audience === 'customer';
    if (body.audience !== undefined && (!customer || body.services.some(name => !['market','strategy','news','calendar'].includes(name)))) {
      fail('INVALID_PROBE', 'Choose customer data services only for a customer feed check.', 400);
    }
    const target = customer ? { ...ctx, env: { ...ctx.env, PRODUCT_OWNER_MARKET_PROVIDER: 'disabled' } } : ctx;
    const dataProviders = customer ? createProductProviders(target.env, target.fetcher, target.store, target.clock) : providers;
    const results = {};
    for (const service of body.services) {
      try {
        if (service === 'market') { const data = await dataProviders.quotes({ instrumentId: body.instrumentId || 'XNAS:AAPL:USD' }); results.market = { success: true, quote: data.quote }; }
        if (service === 'strategy') {
          const data = await dataProviders.history({ instrumentId: body.instrumentId || 'XNAS:AAPL:USD' });
          // Another symbol may have verified the shared feed. Check the actual
          // series returned by this probe too, including cached archive reads.
          const now = target.clock?.() ?? target.now, owner = usesOwnerMarket(target);
          const delay = owner ? 0 : rightsFor(target.env, 'market', dataProviderFor(target.env, 'market')).delayMinutes;
          const evidence = dailyEvidence(data.bars, owner ? now : Date.parse(data.barsFetchedAt), delay);
          const success = evidence.historyPublishedBars >= 52 && evidence.historyPublishedSession === publishedSession(now, delay);
          results.strategy = { success, barCount: data.bars.length, definition: 'Daily SMA crossover/backtest/bounded scan', source: data.source };
        }
        if (service === 'news') { const data = await dataProviders.news({ symbol: 'AAPL' }); results.news = { success: true, itemCount: data.items.length, asOf: data.asOf }; }
        if (service === 'calendar') { const data = await dataProviders.calendar(); results.calendar = { success: true, eventCount: data.events.length, asOf: data.asOf }; }
        if (service === 'ai') {
          // Operator checks spend their own bounded Pro-sized quota; no subscription or customer entitlement is granted.
          const result = await explainAi({ ...ctx, entitlements: { tier: 'pro' }, requireFeature: async () => {} }, { requestId: `probe-${body.requestId}`, kind: 'basic', question: 'Briefly explain what portfolio diversification means, without current market data.' }, providers);
          results.ai = { success: true, model: result.model, usage: result.usage, replayed: !!result.replayed, note: result.replayed
            ? 'Reused the previous result. No new request was sent. Check readiness for the current configuration.'
            : isOwnerContext(ctx) ? 'Owner access has no monthly Nortivo AI quota; actual provider charges and technical limits still apply.' : 'One actual request charged against the operator monthly 200-request/2.2M-token verification allowance.' };
        }
        if (service === 'broker') {
          const status = await getBrokerStatus(ctx), selected = status.connections.find(c => c.id === body.connectionId);
          if (!selected) fail('BROKER_AUTHORIZATION_REQUIRED', 'Choose an already authorized owner account to verify the broker.', 409);
          const synced = await syncBroker(ctx, selected.id); results.broker = { success: true, mode: synced.mode, lastSyncAt: synced.lastSyncAt };
        }
        if (service === 'broker_oauth_paper') results.broker_oauth_paper = await connectBroker({ ...ctx, brokerOperatorBootstrap: true, requireFeature: async () => {} }, { requestId: body.requestId, mode: 'paper' });
        if (service === 'broker_oauth_live') results.broker_oauth_live = await connectBroker({ ...ctx, brokerOperatorBootstrap: true, requireFeature: async () => {} }, { requestId: body.requestId, mode: 'live' });
      } catch (error) { results[service] = { success: false, code: error.code || 'PROBE_FAILED', message: error.code ? error.message : 'The service could not be verified.' }; }
    }
    // Compare provider timestamps against the end of the probe, after the I/O.
    const checked = { ...target, now: target.clock?.() ?? target.now };
    const readiness = await getIntegrationReadiness(checked);
    if (results.ai?.success && (!readiness.ai.connected || results.ai.model !== readiness.ai.model)) results.ai.success = false;
    if (results.strategy?.success && !readiness.strategy.supported) results.strategy.success = false;
    return { results, readiness, verification: 'Only successful authenticated upstream responses establish provider reachability; this action never transmits an order.' };
  }
  fail('UNKNOWN_ACTION', 'This product action is unavailable.', 404);
}
