import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createCoreAdminFixture } from './helpers/core-admin.mjs';
import { createAdminSecurity } from '../netlify/security-core/admin.mjs';
import { createSharedSupportLimiter } from '../netlify/functions/_ticket-security.mjs';
import { createKorvntService } from '../netlify/functions/korvnt-service.mjs';
import { createHostedStorage, OPERATIONS_ID } from '../netlify/korvnt-terminal/storage.mjs';
import { createOperationsAuditSink } from '../netlify/security-core/telemetry.mjs';
import { createAuditLogger } from '../services/security-core/src/audit.mjs';

const time = Date.parse('2026-11-22T19:30:00.000Z');
const now = () => time;
const key = () => randomBytes(32).toString('base64');
async function fixture(t) {
  const core = await createCoreAdminFixture({ now });
  t.after(core.close);
  const env = { ...core.env, KORVNT_OPERATIONS_ENABLED: 'true', KORVNT_SITE_READY: 'true', KORVNT_SESSION_SECRET: key(),
    KORVNT_VAULT_CURRENT: 'daughter', KORVNT_VAULT_KEYS: JSON.stringify({ daughter: key() }) };
  const lines = [], failures = [];
  t.mock.method(console, 'info', line => lines.push(line));
  t.mock.method(console, 'warn', line => failures.push(line));
  t.mock.method(globalThis, 'fetch', () => { assert.fail('SQLite-backed telemetry must not use an external service.'); });
  const events = async () => {
    const buffer = await createHostedStorage({ store: core.store, env, now }).buffer({ families: [['events', 2000]] });
    return buffer.list('operations', 'events').items;
  };
  return { core, env, lines, failures, events };
}

test('production default admin, support and KORVNT sinks persist real sanitized records in their factory-selected business', async t => {
  const f = await fixture(t);
  const admin = createAdminSecurity({ store: f.core.store, env: f.env, now });
  const session = await admin.session({ httpMethod: 'GET', rawUrl: 'https://nortivo.no/.netlify/functions/admin-session?business=korvnt',
    headers: { cookie: f.core.cookie, origin: 'https://nortivo.no', 'x-nf-client-connection-ip': '203.0.113.22', 'x-business': 'korvnt' } });
  assert.equal(session.statusCode, 200);
  const support = createSharedSupportLimiter({ store: { ...f.core.store, durable: true }, env: f.env, now });
  assert.equal(await support({ headers: { 'x-nf-client-connection-ip': '203.0.113.23', 'x-business': 'korvnt' }, body: 'private-support-body' },
    'ticket-read', { email: 'private-support@example.invalid' }), true);
  const korvnt = createKorvntService({ store: f.core.store, env: f.env, now });
  const bootstrap = await korvnt({ httpMethod: 'GET', rawUrl: 'https://korvnt.no/.netlify/functions/korvnt-service?action=workflow-session&business=nortivo',
    queryStringParameters: { action: 'workflow-session', business: 'nortivo' }, headers: { origin: 'https://korvnt.no', 'x-nf-client-connection-ip': '203.0.113.24' } });
  assert.equal(bootstrap.statusCode, 200, bootstrap.body);
  const events = await f.events();
  assert.equal(events.length, 3, JSON.stringify(f.failures));
  assert.deepEqual(events.map(event => [event.securityAudit.routeId, event.sourceId]).sort(), [
    ['admin-session', 'src-nortivo-security-core'], ['korvnt-session', 'src-korvnt-security-core'], ['ticket-read', 'src-nortivo-security-core'],
  ]);
  for (const event of events) {
    assert.equal(event.observedAt, new Date(time).toISOString());
    assert.match(event.securityAudit.clientId, /^[a-f0-9]{64}$/);
    assert.equal(event.source.ip, null);
    assert.equal(event.source.location, null);
    assert.equal(event.destination.location, null);
  }
  const diagnostics=f.lines.map(line=>JSON.parse(line));
  const receipts=diagnostics.filter(line=>line.event==='operations_telemetry_recorded');
  assert.equal(diagnostics.filter(line=>line.event==='request_allowed').length,3);
  assert.equal(receipts.length,3);
  assert.deepEqual(receipts.map(line=>line.eventId).sort(),events.map(event=>event.id).sort());
  assert.deepEqual(receipts.map(line=>line.business).sort(),['korvnt','nortivo','nortivo']);
  assert.equal(f.failures.length, 0);
  const rows = await f.core.store.product.list('audit', { ownerId: OPERATIONS_ID, limit: 1000 });
  assert.ok(rows.length > 3);
  assert.ok(rows.every(row => row.ownerId === OPERATIONS_ID && row.value.algorithm === 'aes-256-gcm'));
  assert.doesNotMatch(JSON.stringify({ events, rows, lines: f.lines }), /203\.0\.113|private-support|__Host-nortivo_admin_core|__Host-korvnt_workflow|x-business/);
});

test('default mirror configuration failures leave authenticated administration and support available with explicit generic diagnostics', async t => {
  const f = await fixture(t);
  const env = { ...f.env, KORVNT_VAULT_KEYS: 'invalid-private-configuration' };
  const admin = createAdminSecurity({ store: f.core.store, env, now });
  const response = await admin.session({ httpMethod: 'GET', rawUrl: 'https://nortivo.no/.netlify/functions/admin-session', headers: f.core.headers({ origin: 'https://nortivo.no' }) });
  assert.equal(response.statusCode, 200);
  const support = createSharedSupportLimiter({ store: { ...f.core.store, durable: true }, env, now });
  assert.equal(await support({ headers: { 'x-nf-client-connection-ip': '203.0.113.25' } }, 'ticket-read'), true);
  assert.equal(f.lines.length, 2);
  assert.equal(f.failures.length, 2);
  assert.ok(f.failures.every(line => JSON.parse(line).reason === 'INGESTION_FAILED'));
  assert.doesNotMatch(f.failures.join(''), /invalid-private-configuration|203\.0\.113|vault|password|service_role/);
  assert.equal((await f.events()).length, 0);
});

test('production upstream requests use a shared cancellation deadline and cannot hang the original audit', async t => {
  let signal;
  const failures = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    signal = options.signal;
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('private upstream diagnostic')), { once: true }));
  });
  const env = { CONTEXT: 'production', KORVNT_OPERATIONS_ENABLED: 'true', KORVNT_VAULT_CURRENT: 'daughter', KORVNT_VAULT_KEYS: JSON.stringify({ daughter: key() }), SUPABASE_URL: 'https://synthetic-storage.invalid', SUPABASE_SERVICE_ROLE_KEY: 'synthetic-private-key' };
  const sink = createOperationsAuditSink({ env, now, timeoutMs: 75, consoleSink() {}, failureSink: line => failures.push(line) });
  const audit = createAuditLogger({ key: 'synthetic-hmac-key-with-thirty-two-bytes-minimum', sink, now });
  const record = await audit({ event: 'request_allowed', decision: 'allow', routeId: 'synthetic-route', status: 200, reason: 'AUTHORIZED' });
  assert.equal(record.status, 200);
  assert.ok(signal instanceof AbortSignal);
  assert.equal(signal.aborted, true);
  assert.equal(JSON.parse(failures[0]).reason, 'INGESTION_TIMEOUT');
  assert.doesNotMatch(failures.join(''), /synthetic-private-key|private upstream|synthetic-storage/);
});
