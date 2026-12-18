import { fail, commandDigest } from '../terminal/security.mjs';
import { change, owned, requestId } from './providers-core.mjs';

import { WIDGETS } from '../../dist/terminal/widget-layout.mjs';
export { WIDGETS };
const validList = list => Array.isArray(list) && list.length <= WIDGETS.length &&
  new Set(list).size === list.length && list.every(id => WIDGETS.includes(id));

export function terminalLayout(account) {
  const {layout = null, revision = 0} = account?.terminalLayout ?? {};
  return {layout,revision};
}

export async function saveTerminalLayout(ctx, body, requireAccess) {
  const {layout,revision} = body ?? {};
  const id = requestId(body?.requestId);
  if (!Number.isSafeInteger(revision) || revision < 0 || (layout !== null &&
      (!validList(layout?.order) || layout.order.length !== WIDGETS.length || !validList(layout.hidden)))) {
    fail('INVALID_LAYOUT','Choose a valid order and visible widgets.',400);
  }
  const clean = layout === null ? null : {order:layout.order, hidden:layout.hidden};
  const digest = commandDigest({layout:clean,revision});
  const owner = ctx.user.id;
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await owned(ctx.store,'accounts',owner,owner);
    // The route must check the same revision as the layout update,
    // including retries after a concurrent billing write.
    requireAccess?.(row.value);
    const current = terminalLayout(row.value);
    const previous = row.value.terminalLayout;
    if (previous?.id === id) {
      if (previous.digest !== digest) fail('IDEMPOTENCY_CONFLICT','This request ID belongs to another layout.',409);
      return current;
    }
    if (current.revision !== revision) break;
    const saved = {layout:clean,revision:revision+1};
    const result = await ctx.store.transact([change('accounts',owner,owner,row,{
      ...row.value, terminalLayout:{...saved,id,digest},
    })]);
    if (result.status === 'applied') return saved;
  }
  fail('LAYOUT_CONFLICT','Your layout changed in another tab. Reload the latest layout before saving.',409);
}
