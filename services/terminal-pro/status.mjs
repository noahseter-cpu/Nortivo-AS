import { pathToFileURL } from 'node:url';
import { TERMINAL_PATH } from '../../netlify/product/api-contract.mjs';
import { PRICES } from '../../netlify/product/plans.mjs';

const origin = 'https://invest.nortivo.no';
const services = ['email','market','news','calendar','strategy','ai','broker','worker'];
const flags = ['configured','permissionsReady','reachable','supported','customerExecutionFeed','purchasable'];
const freshness = ['current','market_closed','delayed','unverified','stale','unavailable'];

// Only anonymous GETs. No credentials, raw upstream messages, billing IDs or
// account fields should ever make it into release logs.
export async function publicStatus(fetcher = fetch) {
  async function read(action) {
    const response = await fetcher(origin + TERMINAL_PATH + '?action=' + action, {
      method:'GET', credentials:'omit', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error('Public status endpoint unavailable');
    return response.json();
  }
  const [entry, catalog] = await Promise.all([read('product-entry'),read('product-plans')]);
  const offer = catalog.availability?.pro;
  const plan = catalog.plans?.find(p => p.tier === 'pro');
  if (entry.sessionKind !== null || entry.product !== null || !Array.isArray(offer?.missing) ||
      typeof offer.ready !== 'boolean' || typeof offer.configured !== 'boolean' || !plan || !catalog.readiness) {
    throw new Error('Unexpected public response');
  }
  const checks = {};
  const blocked = new Set();
  if (entry.capabilities?.productEnabled !== true) blocked.add('product');
  if (entry.capabilities?.signupEnabled !== true || entry.capabilities?.emailVerification !== true) blocked.add('registration');
  if (entry.capabilities?.mfa !== true) blocked.add('mfa');
  if (!offer.configured) blocked.add('billing');
  for (const interval of ['month','year']) {
    const price = plan.prices?.[interval];
    if (price?.currency !== 'USD' || price.amount !== PRICES.pro[interval] || price.interval !== interval) blocked.add('catalog');
  }
  for (const name of services) {
    const value = catalog.readiness[name];
    const state = checks[name] = {};
    for (const key of flags) if (typeof value?.[key] === 'boolean') state[key] = value[key];
    state.freshness = freshness.includes(value?.freshness) ? value.freshness : 'unknown';
    if (!state.configured || !state.permissionsReady || !state.reachable ||
        !(state.freshness === 'current' || name === 'market' && state.freshness === 'market_closed') ||
        name === 'broker' && !state.purchasable || name === 'strategy' && !state.supported ||
        name === 'market' && !state.customerExecutionFeed) blocked.add(name);
  }
  for (const key of offer.missing) blocked.add(services.includes(key) || key === 'mfa' ? key : 'unknown');
  if (!offer.ready && !blocked.size) blocked.add('checkout');
  return { origin, observedAt:new Date().toISOString(), publicChecksPass:offer.ready && !blocked.size,
    checkoutAvailable:offer.ready, billingConfigured:offer.configured, blocked:[...blocked], checks };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const result = await publicStatus();
    console.log(JSON.stringify(result, null, 2));
    if (!result.publicChecksPass) process.exitCode = 1;
  } catch {
    console.error('Public Terminal Pro status could not be verified. Release remains blocked.');
    process.exitCode = 2;
  }
}
