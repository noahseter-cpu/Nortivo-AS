import { createProductHandler } from './service.mjs';
import { loadOwnerMarketEnvironment } from './runtime-owner-market.mjs';
import { createReplayApi } from '../terminal/replay-api.mjs';
import { response, secureWorkspaceResponse } from '../terminal/security.mjs';

// The standalone entry has no forum, league, support or writable legacy fallback.
export function createTerminalProApi({
  store, env = process.env, now = Date.now, fetcher = fetch, testEmail, stripe,
} = {}) {
  if (env.PRODUCT_ENABLED !== 'true') {
    return (event = {}) => secureWorkspaceResponse(
      response(404, { error: { code: 'PRODUCT_DISABLED', message: 'Terminal Pro is disabled.' } }), event,
    );
  }
  const runtime = loadOwnerMarketEnvironment(env);
  const legacyHandler = createReplayApi({store, env: runtime, now, fetcher});
  return createProductHandler({store, env: runtime, now, fetcher, testEmail, stripe, legacyHandler});
}
