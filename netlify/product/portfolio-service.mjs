import { commandDigest, fail, sha256 } from '../terminal/security.mjs';
import { createPortfolio, applyPortfolioCommand, summarizePortfolio, calculateLedger, isPortfolioId } from './portfolio.mjs';

function assertUser(ctx) {
  if (!ctx.user || ctx.user.kind !== 'user') fail('SIGN_IN_REQUIRED', 'Sign in to use your portfolio.', 401);
}
const keyFor = (userId, id) => `${userId}:${id}`;
async function getOwned(ctx, id) {
  if (!isPortfolioId(id)) fail('PORTFOLIO_NOT_FOUND', 'This portfolio is unavailable.', 404);
  const row = await ctx.store.get('portfolios', keyFor(ctx.user.id, id));
  if (!row || row.ownerId !== ctx.user.id) fail('PORTFOLIO_NOT_FOUND', 'This portfolio is unavailable.', 404);
  return row;
}

const clockNow = ctx => ctx.clock?.() ?? ctx.now;

async function readPrices(ctx, state, { fetchPrices = true } = {}) {
  const quotes = {}, fx = {}, failures = [];
  const providers = ctx.providers;
  // Bounded data requests; manual valuations still work when no commercial feed
  // exists. Provider errors remain visible and never become invented prices.
  const ledger = calculateLedger(state);
  const instruments = [...ledger.holdings.values()].filter(holding => holding.quantity > 0n).map(holding => holding.instrument).slice(0, 100);
  if (fetchPrices && providers?.market?.quote) {
    for (let start = 0; start < instruments.length; start += 5) {
      await Promise.all(instruments.slice(start, start + 5).filter(item => item.assetType !== 'manual').map(async instrument => {
        try { const result = await providers.market.quote(instrument); if (result?.quote) quotes[instrument.id] = result.quote; }
        catch (error) { failures.push({ instrumentId: instrument.id, code: error.code || 'PROVIDER_UNAVAILABLE' }); }
      }));
    }
  }
  // Include corrections and voids when choosing the required FX pairs.
  const currencies = new Set(instruments.map(item => item.currency));
  for (const [cur, balance] of ledger.cash) if (balance !== 0n) currencies.add(cur);
  if (fetchPrices && providers?.market?.fx) await Promise.all([...currencies].filter(cur => cur !== state.displayCurrency).map(async cur => {
    try { const result = await providers.market.fx(cur, state.displayCurrency); if (result?.rate) fx[`${cur}/${state.displayCurrency}`] = result; }
    catch (error) { failures.push({ pair: `${cur}/${state.displayCurrency}`, code: error.code || 'PROVIDER_UNAVAILABLE' }); }
  }));
  return { quotes, fx, feedErrors: failures };
}

function valueAt(state, prices, now) {
  return { ...summarizePortfolio(state, { ...prices, now }), feedErrors: prices.feedErrors };
}

// Preserve access to the customer's own ledger and manual marks after
// expiry. Recheck paid data once per response, even for a list of portfolios.
async function mayDeliverPrices(ctx, batches) {
  // The standalone summary calculator also supports in-memory valuation
  // without a user or database. Account routes always require both.
  if (!ctx.user && !ctx.store) return true;
  if (!batches.some(p => Object.keys(p.quotes).length || Object.keys(p.fx).length)) return true;
  const account = await ctx.store.get('accounts', ctx.user.id);
  return account?.ownerId === ctx.user.id && await mayReadMarket(ctx, account.value);
}
const manualPrices = () => ({ quotes: {}, fx: {}, feedErrors: [] });

export async function portfolioSummary(ctx, state, options = {}) {
  const prices = await readPrices(ctx, state, options);
  const visible = await mayDeliverPrices(ctx, [prices]);
  return valueAt(state, visible ? prices : manualPrices(), clockNow(ctx));
}

export async function listPortfolios(ctx, options = {}) {
  const rows = await ctx.store.list('portfolios', { ownerId: ctx.user.id, limit: 100 });
  // A slow final portfolio can age the first one's prices past their deadline.
  const prices = [];
  for (const row of rows) prices.push(await readPrices(ctx, row.value, options));
  const visible = await mayDeliverPrices(ctx, prices), now = clockNow(ctx);
  return rows.map((row, index) => valueAt(row.value, visible ? prices[index] : manualPrices(), now));
}

async function mayReadMarket(ctx, account) {
  try { await ctx.requireFeature('market.read', account); return true; }
  catch (error) { if (['UPGRADE_REQUIRED', 'EMAIL_VERIFICATION_REQUIRED'].includes(error.code)) return false; throw error; }
}

export async function handlePortfolio(ctx, action, body = null, params = {}) {
  if (!['product-portfolio', 'product-portfolio-export'].includes(action)) return null;
  assertUser(ctx);
  if (action === 'product-portfolio-export') {
    const id = typeof params.get === 'function' ? params.get('portfolioId') : params.portfolioId;
    const row = await getOwned(ctx, id);
    return { portfolio: row.value, summary: await portfolioSummary(ctx, row.value, { fetchPrices: false }), exportedAt: new Date(ctx.now).toISOString(), format: 'nortivo-manual-portfolio-v1' };
  }
  if (!body) {
    const id = typeof params.get === 'function' ? params.get('portfolioId') : params.portfolioId;
    const fetchPrices = await mayReadMarket(ctx);
    if (!id) return { portfolios: await listPortfolios(ctx, { fetchPrices }) };
    const row = await getOwned(ctx, id);
    return { portfolio: row.value, summary: await portfolioSummary(ctx, row.value, { fetchPrices }) };
  }
  if (!body.command || typeof body.command !== 'object' || Array.isArray(body.command) || !/^[A-Za-z0-9_-]{8,128}$/.test(body.requestId || '')) fail('INVALID_PORTFOLIO_COMMAND', 'Send a portfolio command with a stable request ID.', 400);
  const command = body.command, digest = commandDigest(command), receiptKey = `${ctx.user.id}:portfolio:${sha256(body.requestId)}`;
  for (let attempt = 0; attempt < 8; attempt++) {
    const receipt = await ctx.store.get('receipts', receiptKey);
    if (receipt) {
      if (receipt.ownerId !== ctx.user.id || receipt.value.digest !== digest) fail('REQUEST_CONFLICT', 'This request ID was already used for another action.', 409);
      const row = await getOwned(ctx, receipt.value.portfolioId);
      return { portfolio: row.value, summary: await portfolioSummary(ctx, row.value, { fetchPrices: await mayReadMarket(ctx) }), replayed: true };
    }
    // Re-read the plan on every retry. Keep the checked revision until
    // commit so a disabled account cannot save the result of a slow feed.
    const accountLock = await ctx.store.get('accounts', ctx.user.id);
    if (accountLock?.ownerId !== ctx.user.id) fail('ACCOUNT_UNAVAILABLE', 'Reload your account before updating a portfolio.', 409);
    await ctx.requireFeature('portfolio.write', accountLock.value);
    let state, row = null;
    if (command.type === 'portfolio_create') {
      // The version used by the write must predate the observed count.
      const count = await ctx.store.list('portfolios', { ownerId: ctx.user.id, limit: 20 });
      if (count.length >= 20) {
        // A parallel submission of this same command may have taken slot 20.
        if (await ctx.store.get('receipts', receiptKey)) continue;
        fail('PORTFOLIO_LIMIT', 'You can keep up to 20 portfolios. Existing records remain available.', 409);
      }
      state = createPortfolio(command, { now: ctx.now });
    } else {
      row = await getOwned(ctx, command.portfolioId);
      try {
        state = applyPortfolioCommand(row.value, command, { now: ctx.now });
        if (Object.keys(state.instruments).length > 100) fail('HOLDINGS_LIMIT', 'A portfolio supports 100 identified instruments. Use another portfolio for additional holdings.', 409);
      } catch (error) {
        // Another tab may have committed the same withdrawal, sale or void
        // between our receipt lookup and ledger read. Replay its receipt.
        if (await ctx.store.get('receipts', receiptKey)) continue;
        throw error;
      }
    }
    const prices = await readPrices(ctx, state);
    await ctx.requireFeature('portfolio.write', accountLock.value);
    const observedAt = clockNow(ctx);
    const summary = valueAt(state, prices, observedAt);
    // These are observed snapshots at actual recording time. Backdated ledger
    // changes never fabricate or rewrite historic market valuations.
    if (command.type !== 'portfolio_create' && summary.valuationStatus === 'complete') {
      state.history.push({ asOf: new Date(observedAt).toISOString(), totalValue: summary.totalValue, currency: state.displayCurrency,
        source: 'recorded_snapshot', ledgerRevision: state.transactions.length + state.amendments.length,
        conversions: summary.conversions, note: 'Observed valuation; not a cash-flow-adjusted investment return.' });
      summary.history = state.history;
    }
    const result = await ctx.store.transact([
      { ns: 'accounts', key: ctx.user.id, ownerId: ctx.user.id, expectedVersion: accountLock.version, expiresAt: accountLock.expiresAt ?? null,
        ...(command.type === 'portfolio_create'
          ? { value: { ...accountLock.value, portfolioRevision: (accountLock.value.portfolioRevision || 0) + 1 } }
          : { value: accountLock.value, checkOnly: true }) },
      { ns: 'portfolios', key: keyFor(ctx.user.id, state.id), ownerId: ctx.user.id, expectedVersion: row?.version ?? null, value: state },
      { ns: 'receipts', key: receiptKey, ownerId: ctx.user.id, expectedVersion: null, value: { digest, portfolioId: state.id, commandType: command.type, recordedAt: ctx.now } },
    ]);
    if (result.status === 'applied') {
      // A committed account check only covers the write. Apply the same
      // delivery check as reads, even when the clock has not advanced.
      const visible = await mayDeliverPrices(ctx, [prices]);
      const deliveredAt = clockNow(ctx);
      if (!visible)
        return { portfolio: state, summary: valueAt(state, manualPrices(), deliveredAt), replayed: false };
      return { portfolio: state, summary: deliveredAt === observedAt ? summary : valueAt(state, prices, deliveredAt), replayed: false };
    }
  }
  fail('CONCURRENT_UPDATE', 'Another action changed this portfolio. Retry with the same request ID.', 409);
}
