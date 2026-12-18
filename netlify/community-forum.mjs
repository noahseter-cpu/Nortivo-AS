import { createHmac } from 'node:crypto';
import { createSupabaseStore } from './terminal/store.mjs';
import { isOwnerAccount } from './product/owner.mjs';
import {
  TerminalError, authorizeWorkspaceAdmin, clientIdentifier, cookieToken, csrfToken, equalToken,
  header, isLocalRuntime, parseBody, requireSameOrigin, response, secureWorkspaceResponse,
  sessionSecret, sha256, workspaceRateLimiter, workspaceSession,
} from './terminal/security.mjs';

const readModes = new Set(['feed', 'thread', 'session', 'reports']);
const writeModes = new Set(['create', 'reply', 'report', 'hide', 'remove']);
const chartSections = new Set(['desk_view', 'takeaways', 'equities', 'rates', 'credit', 'fx', 'commodities', 'volatility', 'international', 'digital']);
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
const errorStatus = { missing: 404, cursor: 400, conflict: 409, invalid: 400, signin: 401 };

function forumResult(reply, mode, input, payload) {
  const unavailable = () => reply(503, {error:'unavailable'});
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return unavailable();
  if (Object.hasOwn(payload,'error')) {
    const code = payload.error;
    return typeof code === 'string' && Object.hasOwn(errorStatus,code)
      ? reply(errorStatus[code],{error:code}) : unavailable();
  }
  // A malformed RPC response must never look like a posted message or
  // a successful read of a different discussion.
  if (readModes.has(mode)) {
    if (!Array.isArray(payload.entries)) return unavailable();
    if (mode === 'thread' && payload.thread?.id !== input.thread) return unavailable();
    if (payload.next != null && (!uuid(payload.next) || payload.next === input.before ||
        payload.next !== payload.entries.at(-1)?.id)) return unavailable();
  } else {
    if (payload.ok !== true) return unavailable();
    if (mode === 'create' && payload.thread !== input.id) return unavailable();
    if (mode === 'reply' && payload.thread !== input.thread) return unavailable();
  }
  return reply(200,payload);
}

export function forumSource(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4}-\d{2}-\d{2})\.([a-z_]{2,20})$/.exec(value);
  if (!match || !chartSections.has(match[2])) return null;
  const time = Date.parse(match[1] + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === match[1] ? value : null;
}

function message(value, min, max) {
  if (typeof value !== 'string') return null;
  const normalized = value.replace(/\r\n?/g, '\n').trim();
  return normalized.length >= min && normalized.length <= max && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(normalized) ? normalized : null;
}

function writeInput(mode, body, author) {
  if (!uuid(body.id)) return null;
  const id = body.id;
  if (mode !== 'create' && mode !== 'reply') return { id };
  const text = message(body.body, 1, 3000);
  if (!text) return null;
  if (mode === 'reply') return uuid(body.thread) ? { id, author, body: text, thread: body.thread } : null;
  const title = message(body.title, 3, 120);
  if (!title || /\n/.test(title)) return null;
  const source = forumSource(body.source);
  if (body.source != null && !source) return null;
  return { id, author, body: text, title, source };
}

export function createCommunityForum({ env = process.env, store: providedStore, repository, now = Date.now, fetcher = fetch } = {}) {
  let store = providedStore;
  return async event => {
    const reply = (status, payload, extra) => secureWorkspaceResponse(response(status, payload, extra), event);
    try {
      const url = new URL(event.rawUrl);
      const review = isLocalRuntime(env) && url.origin === env.TERMINAL_ORIGIN;
      const invest = url.origin === 'https://invest.nortivo.no' || (review && url.hostname === 'invest.localhost');
      const company = ['https://nortivo.no', 'https://www.nortivo.no'].includes(url.origin) ||
        (review && ['nortivo.localhost','localhost','127.0.0.1'].includes(url.hostname));
      if (url.username || url.password || (!invest && !company)) return reply(404,{error:'missing'});
      const method = event.httpMethod;
      if (method !== 'GET' && method !== 'POST') return reply(405,{error:'method'},{Allow:'GET, POST'});
      requireSameOrigin(event, env, method === 'POST');
      const query = url.searchParams;
      const body = method === 'POST' ? parseBody(event, 4096 * 3) : null;
      const mode = method === 'POST' ? body.op : (query.get('mode') || 'feed');
      if (method === 'POST' ? !invest || !writeModes.has(mode) : !readModes.has(mode)) return reply(400,{error:'invalid'});
      if ((mode === 'reports' || mode === 'session') && !invest) return reply(404,{error:'missing'});
      if (env.PRODUCT_ENABLED !== 'true' && mode !== 'thread' && mode !== 'feed') return reply(503,{error:'unavailable'});

      const time = now();
      const secret = sessionSecret(env);
      store ??= createSupabaseStore(env, fetcher);
      const db = repository ?? store;
      const rate = workspaceRateLimiter(store, secret, time);
      const ip = clientIdentifier(event, secret);
      await rate('forum-ingress', ip, 100, 60_000);
      if (mode === 'feed' || mode === 'thread') {
        const before = query.get('before');
        const thread = mode === 'thread' ? query.get('thread') : null;
        if ((before != null && !uuid(before)) || (mode === 'thread' && !uuid(thread))) return reply(400,{error:'invalid'});
        const input = { before, thread };
        return forumResult(reply,mode,input,await db.forumRpc(null,mode,input));
      }

      const raw = cookieToken(event);
      const actor = raw ? await workspaceSession(event, store, time) : null;
      const account = actor?.kind === 'user' ? await store.product.get('accounts', actor.id) : null;
      const signed = Boolean(actor?.kind === 'user' && account?.ownerId === actor.id && account.value && account.value.disabled !== true);
      const verified = signed && account.value.emailVerified === true;
      const author = verified ? 'Member ' + createHmac('sha256',secret).update('nortivo:forum-member:' + actor.id).digest('hex').slice(0,12) : null;
      if (mode === 'session') return reply(200,{
        signed, verified, ...(verified ? { author, csrf: csrfToken(raw,secret),
          moderator: isOwnerAccount(account.value) || (env.PRODUCT_ADMIN_USER_IDS || '').split(',').map(id=>id.trim()).includes(actor.id) } : {}),
      });
      if (!signed) return reply(401,{error:'signin'});
      if (!verified) return reply(403,{error:'verify'});
      if (method === 'POST' && !equalToken(header(event,'x-csrf-token'),csrfToken(raw,secret))) return reply(403,{error:'csrf'});
      if (mode === 'reports' || mode === 'hide') await authorizeWorkspaceAdmin(actor,env,store.product,sha256(raw),time);
      const before = query.get('before');
      const beforeAt = query.get('beforeAt');
      if (mode === 'reports' && ((before != null && !uuid(before)) ||
          (beforeAt != null && (!before || !/^[0-9]{20}$/.test(beforeAt))))) return reply(400,{error:'invalid'});
      const input = method === 'POST' ? writeInput(mode,body,author) : {before,beforeAt};
      if (!input) return reply(400,{error:'invalid'});
      if (mode !== 'reports') await rate('forum-'+mode,actor.id,mode === 'report' ? 8 : 6,mode === 'report' ? 3_600_000 : 60_000);
      return forumResult(reply,mode,input,await db.forumRpc(actor.id,mode,input));
    } catch (error) {
      if (!(error instanceof TerminalError)) return reply(503,{error:'unavailable'});
      if (error.code === 'RATE_LIMITED') return reply(429,{error:'busy'},{'Retry-After':String(error.retryAfter || 1)});
      if (error.code === 'STEP_UP_REQUIRED') return reply(403,{error:'stepup'});
      if (error.code === 'ADMIN_REQUIRED') return reply(403,{error:'forbidden'});
      return reply(error.status,{error:error.status >= 500 ? 'unavailable' : 'invalid'});
    }
  };
}
