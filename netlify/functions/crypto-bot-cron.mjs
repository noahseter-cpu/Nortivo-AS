// Netlify Scheduled Function: advances running automated paper crypto bots 24/7.
// Invoked internally on schedule; no public HTTP endpoint.
export const config = { schedule: '*/5 * * * *' };

export function createCryptoBotCron({
  env = process.env,
  fetcher = fetch,
  clock = Date.now,
  storeFactory,
  providersFactory,
  successSink = line => console.info(line),
} = {}) {
  return async function runCryptoBotCron() {
    if (env.PRODUCT_ENABLED !== 'true') return { skipped: true, reason: 'PRODUCT_DISABLED' };
    if (!storeFactory && (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY)) {
      return { skipped: true, reason: 'STORAGE_NOT_CONFIGURED' };
    }
    const { tickAllCryptoBots } = await import('../product/crypto-bot.mjs');
    const store = storeFactory
      ? await storeFactory({ env, fetcher })
      : (await import('../terminal/store.mjs')).createSupabaseStore(env, fetcher).product;
    const providers = providersFactory
      ? await providersFactory({ env, fetcher, clock })
      : (await import('../product/nortivo-crypto-live.mjs')).createNortivoCryptoProvider({ fetcher, clock });

    const summary = await tickAllCryptoBots({ store, providers, clock });
    try {
      await successSink(JSON.stringify({
        version: 1,
        event: 'crypto_bot_cron_completed',
        timestamp: new Date(clock()).toISOString(),
        ...summary,
      }));
    } catch {
      // Diagnostic sink failure must not undo committed bot advancements.
    }
    return summary;
  };
}

export default createCryptoBotCron();
