import { createReplayApi } from '../terminal/replay-api.mjs';
import { createTerminalProApi } from '../product/terminal-api.mjs';
import { TerminalError, response, secureWorkspaceResponse, terminalCapabilities } from '../terminal/security.mjs';

const CUSTOMER_WORKFLOWS = new Set(['workflow-session', 'workflow-chat', 'workflow-request']);

export function createTerminalHandler({ store: providedStore, env = process.env, now = () => Date.now(), fetcher = fetch, testEmail, stripe, auditSink, leagueRepository, forumRepository } = {}) {
  const options = { store: providedStore, env, now, fetcher, testEmail, stripe };
  const workspace = env.PRODUCT_ENABLED === 'true' ? createTerminalProApi(options) : createReplayApi(options);
  let workflowHandler, leagueHandler, forumHandler;
  async function runTerminal(event = {}) {
    try {
      const action = event.queryStringParameters?.action || new URL(event.rawUrl).searchParams.get('action') || 'session';
      if (action === 'community-forum') {
        if (!forumHandler) {
          const { createCommunityForum } = await import('../community-forum.mjs');
          forumHandler = createCommunityForum({ store: providedStore, repository: forumRepository, env, now, fetcher });
        }
        return await forumHandler(event);
      }
      if (action === 'market-league') {
        if (!leagueHandler) {
          const { createMarketEditionLeague } = await import('../market-edition-league.mjs');
          leagueHandler = createMarketEditionLeague({ store: providedStore, repository: leagueRepository, env, now, fetcher });
        }
        return await leagueHandler(event);
      }
      if (CUSTOMER_WORKFLOWS.has(action)) {
        if (!workflowHandler) {
          const { createWorkflowHandler } = await import('../conversations/handler.mjs');
          workflowHandler = createWorkflowHandler({ store: providedStore, env, now, fetcher, auditSink });
        }
        return await workflowHandler(event);
      }
      return await workspace(event);
    } catch (error) {
      // Known errors contain user-facing engine/security text. Never expose SQL, provider bodies, stack traces, or secrets.
      const known = error instanceof TerminalError || (typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]{2,60}$/.test(error.code) && Number.isInteger(error.status) && error.status >= 400 && error.status < 500);
      return response(known ? error.status : 503,{error:{code:known ? error.code : 'WORKSPACE_UNAVAILABLE',message:known ? error.message : 'Trading workspace is temporarily unavailable. Your action was not confirmed; retry with the same request ID.'},capabilities:terminalCapabilities(env)},error?.status === 429 ? {'Retry-After':String(error.retryAfter || 1)} : {});
    }
  }
  return async function terminalHandler(event = {}) { return secureWorkspaceResponse(await runTerminal(event),event); };
}
export const handler = createTerminalHandler();
