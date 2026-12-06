import { verifyPassword } from '../terminal/auth.mjs';
import { equalToken, fail, header, isActiveWorkspaceSession, sha256, token } from '../terminal/security.mjs';
import { consumeMfa } from './mfa.mjs';

export const BILLING_CONFIRMATION_MS = 5 * 60_000;
const PROOF_HEADER = 'x-nortivo-billing-confirmation';
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const proofKey = ctx => `billing-confirmation:${ctx.user.id}`;

function requireConfirmation() {
  fail('BILLING_CONFIRMATION_REQUIRED', 'Confirm your identity before continuing with billing.', 403);
}

async function requireCurrentSession(ctx, now) {
  const identity = await ctx.legacyStore.getSession(ctx.sessionHash, now);
  if (!isActiveWorkspaceSession(identity, now) || identity.kind !== 'user' || identity.id !== ctx.user.id
    || identity.password_hash !== ctx.user.password_hash) {
    fail('AUTH_REQUIRED', 'Sign in to your account.', 401);
  }
}

async function billingMfa(ctx) {
  const record = await ctx.store.get('mfa', ctx.user.id);
  if (record && record.ownerId !== ctx.user.id) fail('RECORD_OWNER', 'Account ownership could not be verified.', 403);
  return record?.value?.enabled === true ? record.value : null;
}

export async function confirmBillingIdentity(ctx, body) {
  const password = body.password;
  if (typeof password !== 'string' || !password || Buffer.byteLength(password) > 256
    || !await verifyPassword(password, ctx.user.password_hash)) {
    fail('PASSWORD_INVALID', 'Current password was not accepted.', 403);
  }

  const mfa = await billingMfa(ctx);
  if (mfa) {
    if (!body.code && !body.recoveryCode) fail('BILLING_FACTOR_REQUIRED', 'Enter an authenticator or recovery code.', 403);
    // A billing confirmation must not create an MFA grant for a separate action.
    await consumeMfa({ ...ctx, sessionHash: null }, body);
  }

  const verifiedAt = ctx.clock();
  const expiresAt = verifiedAt + BILLING_CONFIRMATION_MS;
  await requireCurrentSession(ctx, verifiedAt);
  const confirmation = token(), key = proofKey(ctx);
  const previous = await ctx.store.get('tokens', key);
  const saved = await ctx.store.transact([{
    ns: 'tokens', key, ownerId: ctx.user.id, expectedVersion: previous?.version ?? null,
    value: { hash: sha256(confirmation), sessionHash: ctx.sessionHash, verifiedAt, expiresAt, mfaEnabled: Boolean(mfa), mfaCreatedAt: mfa?.createdAt ?? null },
    expiresAt,
  }]);
  if (saved.status !== 'applied') fail('BILLING_CONFIRMATION_CONFLICT', 'Billing confirmation changed. Confirm your identity again.', 409);
  return { confirmation, expiresAt };
}

export async function requireBillingConfirmation(ctx) {
  const presented = header(ctx.event, PROOF_HEADER);
  if (!tokenPattern.test(presented)) requireConfirmation();
  const [record, mfa] = await Promise.all([ctx.store.get('tokens', proofKey(ctx)), billingMfa(ctx)]);
  const proof = record?.value, time = ctx.clock();
  if (record?.ownerId !== ctx.user.id || !proof || !equalToken(proof.sessionHash, ctx.sessionHash) || !equalToken(proof.hash, sha256(presented))
    || !Number.isSafeInteger(proof.verifiedAt) || proof.verifiedAt > time || time - proof.verifiedAt >= BILLING_CONFIRMATION_MS
    || !Number.isSafeInteger(proof.expiresAt) || proof.expiresAt <= time
    || proof.mfaEnabled !== Boolean(mfa) || proof.mfaCreatedAt !== (mfa?.createdAt ?? null)) requireConfirmation();
  await requireCurrentSession(ctx, time);
  if (proof.expiresAt <= ctx.clock()) requireConfirmation();
}
