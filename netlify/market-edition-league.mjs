import { createSupabaseStore } from './terminal/store.mjs';
import { createLeagueGame } from './market-league/game.mjs';
import {
  TerminalError, authorizeWorkspaceAdmin, clientIdentifier, cookieToken, csrfToken, equalToken,
  header, isLocalRuntime, parseBody, requireSameOrigin, response, secureWorkspaceResponse,
  sessionSecret, sha256, workspaceRateLimiter, workspaceSession,
} from './terminal/security.mjs';

const publicReads = new Set(['league_state', 'league_table', 'league_profile', 'league_honours', 'league_extra']);
const privateReads = new Set(['league_mine']);
const leagueWrites = new Set([
  'league_set_handle', 'league_create', 'league_join', 'league_leave', 'league_expel',
  'league_recode', 'league_admin_ban',
]);
const gameActions = new Set(['start', 'bars', 'order', 'finish', 'replay']);
const statusByError = {
  signin: 401, csrf: 403, verify: 403, banned: 403, owner: 403, admin: 403,
  missing: 404, not_found: 404, offline: 503, server: 503, busy: 429,
};

function commandFor(body) {
  if (body.type === 'rpc' && (publicReads.has(body.action) || privateReads.has(body.action) || leagueWrites.has(body.action))) {
    return { type: body.type, action: body.action, private: !publicReads.has(body.action), input: body.input ?? {} };
  }
  if (body.type === 'game' && gameActions.has(body.action)) {
    return { type: body.type, action: body.action, private: body.action !== 'replay', input: body.input ?? {} };
  }
  return null;
}

export function createMarketEditionLeague({ env = process.env, store: providedStore, repository, now = Date.now, fetcher = fetch } = {}) {
  let store = providedStore;
  let game;
  return async event => {
    const reply = (status, payload, extra) => secureWorkspaceResponse(response(status, payload, extra), event);
    try {
      const url = new URL(event.rawUrl);
      const local = isLocalRuntime(env) && url.hostname === 'invest.localhost' && url.origin === env.TERMINAL_ORIGIN;
      if (env.PRODUCT_ENABLED !== 'true' || !local && (url.origin !== 'https://invest.nortivo.no' || url.username || url.password)) {
        return reply(404, { error: 'not_found' });
      }
      const method = event.httpMethod;
      if (method !== 'GET' && method !== 'POST') return reply(405, { error: 'method' }, { Allow: 'GET, POST' });
      requireSameOrigin(event, env, method === 'POST');

      const secret = sessionSecret(env), raw = cookieToken(event), time = now();
      if (method === 'GET' && !raw) return reply(200, { signed: false, verified: false });
      const command = method === 'POST' ? commandFor(parseBody(event, 4096)) : null;
      if (method === 'POST' && (!command || !command.input || typeof command.input !== 'object' || Array.isArray(command.input))) {
        return reply(400, { error: 'invalid' });
      }

      store ??= createSupabaseStore(env, fetcher);
      const limit = workspaceRateLimiter(store, secret, time);
      const ip = clientIdentifier(event, secret);
      await limit('league-ingress', ip, 240, 300_000);
      const actor = raw ? await workspaceSession(event, store, time) : null;
      const account = actor?.kind === 'user' ? await store.product.get('accounts', actor.id) : null;
      const signed = actor?.kind === 'user' && account?.ownerId === actor.id && account.value?.disabled !== true;
      const verified = Boolean(signed && account.value.emailVerified === true);
      if (method === 'GET') {
        return reply(200, { signed, verified, ...(signed ? { csrfToken: csrfToken(raw, secret) } : {}) });
      }

      if (command.private && !signed) return reply(401, { error: 'signin' });
      if (command.private && !verified) return reply(403, { error: 'verify' });
      if (signed && !equalToken(header(event, 'x-csrf-token'), csrfToken(raw, secret))) return reply(403, { error: 'csrf' });
      if (command.action === 'league_admin_ban') {
        await authorizeWorkspaceAdmin(actor, env, store.product, sha256(raw), time);
      }

      const actorId = verified ? actor.id : null;
      if (command.action === 'replay') await limit('league-replay', ip, 6, 60_000);
      if (actorId && leagueWrites.has(command.action)) await limit('league-social-write', actorId, 24, 300_000);
      if (actorId && command.action === 'order') await limit('league-orders', actorId, 45, 60_000);

      const db = repository ?? store;
      let result;
      if (command.type === 'rpc') result = await db.leagueRpc(actorId, command.action, command.input);
      else {
        game ??= createLeagueGame({
          store: { game: (userId, action, input) => db.leagueGame(userId, action, input) },
          now,
          seedSecret: secret,
        });
        result = await game(command.action, command.input, actorId);
      }
      if (!result || typeof result !== 'object') return reply(503, { error: 'server' });
      return reply(Object.hasOwn(statusByError, result.error) ? statusByError[result.error] : 200, result);
    } catch (error) {
      if (!(error instanceof TerminalError)) return reply(503, { error: 'server' });
      if (error.code === 'RATE_LIMITED') return reply(429, { error: 'busy' }, { 'Retry-After': String(error.retryAfter || 1) });
      if (error.code === 'STEP_UP_REQUIRED') return reply(403, { error: 'stepup' });
      if (error.code === 'ADMIN_REQUIRED') return reply(403, { error: 'admin' });
      return reply(error.status, { error: error.status >= 500 ? 'server' : error.code === 'INVALID_ORIGIN' ? 'origin' : 'invalid' });
    }
  };
}
