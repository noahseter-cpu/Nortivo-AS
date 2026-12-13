// The public action names and methods are shared by Netlify, the standalone
// backend and the generated API inventory. Access checks stay in the handlers.
export const TERMINAL_PATH = '/.netlify/functions/terminal';
const groups = {
  entry: {
    GET: ['product-entry', 'product-plans'],
    POST: ['guest'],
  },
  auth: {
    POST: ['signup', 'login', 'product-forgot', 'product-reset', 'product-verify'],
  },
  session: {
    GET: ['session', 'product'],
    POST: ['logout'],
  },
  account: {
    GET: ['product-sessions'],
    POST: ['product-resend', 'product-change-password', 'product-revoke', 'product-select-plan', 'product-deletion-request'],
  },
  mfa: {
    POST: ['product-mfa-enroll', 'product-mfa-confirm', 'product-mfa-stepup', 'product-mfa-disable'],
  },
  billing: {
    POST: ['product-billing-confirm', 'product-refresh'],
  },
  confirmedBilling: {
    POST: ['product-checkout', 'product-portal', 'product-change-preview', 'product-change', 'product-cancel', 'product-resume'],
  },
  portfolio: {
    GET: ['product-portfolio', 'product-portfolio-export'],
    POST: ['product-portfolio'],
  },
  stream: { POST: ['product-stream-ticket'] },
  workspace: { GET: ['product-layout'], POST: ['product-layout'] },
  market: {
    GET: ['product-catalog', 'product-quotes', 'product-news', 'product-calendar', 'product-watchlist', 'product-reminders'],
    POST: ['product-watchlist', 'product-reminders'],
  },
  ai: { GET: ['product-ai-usage'], POST: ['product-ai'] },
  diagnostics: { GET: ['product-crypto'], POST: ['product-stock-analysis','product-market-watch','product-crypto'] },
  research: {
    GET: ['product-strategy'],
    POST: ['product-strategy', 'product-backtest', 'product-scan'],
  },
  broker: {
    GET: ['product-broker-status', 'product-broker-orders', 'product-broker-callback'],
    POST: ['product-broker-connect', 'product-broker-sync', 'product-broker-disconnect', 'product-broker-consent',
      'product-broker-order', 'product-broker-cancel', 'product-broker-stop'],
  },
  operator: { GET: ['product-health'], POST: ['product-health-probe'] },
  replay: { GET: ['integrations', 'market', 'news', 'calendar', 'export'] },
  disabled: { POST: ['command', 'broker'] },
};

export const aliases = Object.freeze({
  'product-pricing':'product-plans', 'product-auth-resend':'product-resend',
  'product-auth-recover':'product-forgot', 'product-auth-reset':'product-reset',
  'product-auth-verify':'product-verify', 'product-auth-password':'product-change-password',
  'product-auth-sessions':'product-sessions', 'product-auth-session-revoke':'product-revoke',
});
export const operations = Object.freeze(Object.entries(groups).flatMap(([group, methods]) =>
  Object.entries(methods).flatMap(([method, actions]) =>
    actions.map(action => Object.freeze({method, action, group})))));
const byMethod = new Map(operations.map(op => [op.method + ' ' + op.action, op]));
export function resolveOperation(method, name) {
  if (typeof name !== 'string') return undefined;
  const action = Object.hasOwn(aliases, name) ? aliases[name] : name;
  return byMethod.get(method + ' ' + action);
}
