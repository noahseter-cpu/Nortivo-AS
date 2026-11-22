import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { TOTP } from 'otpauth';
import { createKorvntServer } from '../server/index.mjs';
import { setupPrivate, disableSource, managedGrant, configureOrganization } from '../server/setup.mjs';
import { openStore } from '../server/store.mjs';
import { mac, hash, DAY } from '../server/common.mjs';
import { demoAnchor } from '../server/datasets.mjs';
import { readWebsite, publicAddress } from '../server/website.mjs';
const dir = mkdtempSync(join(tmpdir(), 'korvnt-private-unit-'));
let now = demoAnchor + DAY,
  app,
  accounts,
  source,
  admin,
  customer,
  viewer,
  support,
  analyst,
  writer,
  checkResult;
const origin = 'http://127.0.0.1:4545',
  org = '/api/organizations/operations',
  north = '/api/organizations/customer-north';
const requestId = randomUUID;
async function call(
  path,
  { session, b, method = b ? 'POST' : 'GET', headers = {}, raw, client = 'test', sameOrigin = true } = {},
) {
  const h = {
    ...(method === 'POST' && sameOrigin ? { origin } : {}),
    ...(b || raw ? { 'content-type': 'application/json' } : {}),
    ...(session ? { cookie: session.cookie, 'x-csrf-token': session.csrf } : {}),
    ...headers,
  };
  const res = await app.handle(
    new Request(origin + path, {
      method,
      headers: h,
      ...(method === 'POST' ? { body: raw ?? JSON.stringify(b ?? {}) } : {}),
    }),
    { clientId: client },
  );
  const result = await res.json();
  return { s: res.status, b: result, h: res.headers };
}
const details = (role, code = true) => {
  const a = accounts.find((r) => r.role === role);
  return {
    email: a.email,
    password: a.password,
    ...(a.totpSecret && code
      ? { code: new TOTP({ secret: a.totpSecret }).generate({ timestamp: now }) }
      : {}),
  };
};
async function login(role) {
  const res = await call('/api/login', { b: details(role) });
  assert.equal(res.s, 200, JSON.stringify(res.b));
  return { cookie: res.h.get('set-cookie').split(';')[0], csrf: res.b.csrfToken, body: res.b };
}
before(async () => {
  const setup = await setupPrivate({ dataDir: dir, fixture: true, now });
  ({ accounts, source } = JSON.parse(readFileSync(setup.credentialsFile, 'utf8')));
  const configPath = join(dir, 'private-config.json'),
    config = JSON.parse(readFileSync(configPath));
  config.websiteHosts = ['owned.example.test'];
  writeFileSync(configPath, JSON.stringify(config));
  const opts = {
    dataDir: dir,
    now: () => now,
    websiteTransport: async () => {
      if (checkResult instanceof Error) throw checkResult;
      return checkResult;
    },
  };
  app = await createKorvntServer(opts);
  writer = openStore(dir);
  admin = await login('admin');
  customer = await login('customer');
  viewer = await login('viewer');
  support = await login('support');
  analyst = await login('analyst');
});
after(async () => {
  writer?.close();
  await app?.close();
  rmSync(dir, { recursive: true, force: true });
});
test('demo remains a separate read-only adapter without opening a private store', async () => {
  const empty = join(dir, 'does-not-exist'),
    d = await createKorvntServer({ dataDir: empty });
  const fetch = async (path, method = 'GET') =>
    d.handle(new Request(origin + path, { method, headers: { cookie: admin.cookie } }));
  const snapshot = await (await fetch('/demo/api/snapshot')).json();
  assert.equal(snapshot.dataset.kind, 'demo');
  assert.equal(snapshot.events[0].id, 'evt-2048');
  assert.equal(snapshot.metrics.blockedRequests.value, 152);
  assert.equal(snapshot.metrics.coveredSystems.value, 4);
  assert.equal(snapshot.metrics.resolvedIncidents.value, 1);
  assert.deepEqual(
    snapshot.metrics.verifiedReturnsByCurrency.map((v) => v.value),
    [2850],
  );
  assert.equal((await fetch('/demo/api/events/evt-2048', 'POST')).status, 403);
  assert.equal((await fetch('/api/session')).status, 503);
  assert.equal(existsSync(empty), false);
  await d.close();
});
test('exact origin/host, MFA and one-time step, least privilege and clean anonymous session', async () => {
  assert.equal((await call('/api/session')).b.authenticated, false);
  assert.equal((await call('/api/login', { b: details('admin', false) })).s, 401);
  assert.equal((await call('/api/login', { b: details('admin') })).s, 401);
  assert.equal(
    (await call('/api/login', { b: details('viewer'), headers: { origin: 'http://other.local' } })).s,
    403,
  );
  assert.equal((await call('/api/login', { b: details('viewer'), sameOrigin: false })).s, 403);
  assert.equal(
    (await call(org + '/snapshot', { session: admin, headers: { host: 'public.example' } })).s,
    403,
  );
  assert.equal(
    (
      await call(org + '/assets', {
        session: admin,
        b: { type: 'website' },
        headers: { 'x-csrf-token': 'wrong' },
      })
    ).s,
    403,
  );
  assert.equal((await call(org + '/assets', { session: viewer, b: { type: 'website' } })).s, 403);
  assert.equal((await call(north + '/snapshot', { session: support })).s, 404);
  assert.equal((await call(north + '/snapshot', { session: analyst })).b.organization.role, 'support');
  assert.equal((await call(org + '/snapshot', { session: customer })).s, 404);
  assert.equal((await call(north + '/export', { session: customer })).s, 403);
  assert.equal((await call(north + '/attachments/id', { session: customer })).s, 404);
  assert.equal((await call(north + '/tickets/TKT-1042/attachments', { session: admin })).s, 404);
  assert.equal(
    (
      await call(north + '/tickets/TKT-1042/messages', {
        session: customer,
        b: { requestId: requestId(), visibility: 'internal', text: 'forbidden' },
      })
    ).s,
    403,
  );
  assert.equal((await call(north + '/search?q=Northline', { session: customer })).b.results.length > 0, true);
  assert.equal((await call(org + '/search?q=Northline', { session: admin })).b.results.length, 0);
  const snap = (await call(north + '/snapshot', { session: customer })).b;
  assert.deepEqual(snap.audit, []);
  assert.equal(
    snap.tickets[0].messages.some((m) => m.visibility === 'internal'),
    false,
  );
  assert.equal(
    snap.investigations.some((v) => v.notes.length > 0),
    false,
  );
  assert.equal(
    snap.events.some((v) => v.evidence.length > 0),
    false,
  );
  assert.equal(JSON.stringify(snap).includes(source.secret), false);
});
test('linked investigation, notes and ticket messages persist atomically, scope IDs and replay', async () => {
  const create = { incidentId: 'INC-2048', title: 'Private scoped review', requestId: requestId() };
  const first = await call(org + '/investigations', { session: admin, b: create });
  assert.equal(first.s, 200);
  const inv = first.b.investigation.id;
  assert.equal((await call(org + '/investigations', { session: admin, b: create })).b.investigation.id, inv);
  assert.equal(
    (await call(org + '/investigations', { session: admin, b: { ...create, title: 'Different request' } })).s,
    409,
  );
  assert.equal((await call(north + '/investigations/' + inv, { session: admin })).s, 404);
  const note = { text: 'Internal investigation note', requestId: requestId() };
  const responses = await Promise.all(
    Array.from({ length: 4 }, () =>
      call(org + '/investigations/' + inv + '/notes', { session: admin, b: note }),
    ),
  );
  assert.equal(new Set(responses.map((r) => r.b.note.id)).size, 1);
  assert.equal(
    (await call(org + '/investigations/' + inv, { session: admin })).b.investigation.notes.length,
    1,
  );
  assert.equal(
    (
      await call(north + '/tickets', {
        session: admin,
        b: { title: 'Rejected link', priority: 'high', investigationId: inv, requestId: requestId() },
      })
    ).s,
    404,
  );
  const t = await call(org + '/tickets', {
    session: admin,
    b: {
      title: 'Private customer follow-up',
      priority: 'normal',
      investigationId: inv,
      requestId: requestId(),
    },
  });
  assert.equal(t.s, 200);
  const ticket = t.b.ticket.id;
  const msg = { requestId: requestId(), text: 'Internal discussion only', visibility: 'internal' };
  await call(org + '/tickets/' + ticket + '/messages', { session: support, b: msg });
  assert.equal((await call(org + '/tickets/' + ticket, { session: viewer })).b.ticket.messages.length, 0);
  assert.equal(
    (await call(org + '/tickets/' + ticket, { session: support })).b.ticket.messages[0].state,
    'recorded',
  );
  assert.equal(
    (
      await call(org + '/investigations/' + inv + '/status', {
        session: admin,
        b: { status: 'resolved', requestId: requestId() },
      })
    ).b.investigation.status,
    'resolved',
  );
  const second = await createKorvntServer({ dataDir: dir, now: () => now });
  const restored = await second.handle(
    new Request(origin + org + '/tickets/' + ticket, { headers: { cookie: admin.cookie } }),
  );
  assert.equal((await restored.json()).ticket.messages[0].text, msg.text);
  await second.close();
  const audit = writer.list('operations', 'audit').items;
  assert.equal(audit.filter((v) => v.recordId === inv && v.action === 'investigation.note').length, 1);
  assert.equal(JSON.stringify(audit).includes(note.text), false);
});
test('scoped replay, evidence projection, current coverage and protected export', async () => {
  const a = (await call(org + '/snapshot?type=api', { session: admin })).b;
  assert.ok(a.assets.every((r) => r.type === 'api'));
  assert.ok(a.events.every((r) => r.type === 'api'));
  assert.equal(a.metrics.blockedRequests.value, 24);
  assert.deepEqual(a.metrics.blockedRequests.recordIds, ['evt-2047']);
  const earlier = new URLSearchParams({
    from: new Date(now - 2 * DAY).toISOString(),
    to: new Date(now - DAY).toISOString(),
  });
  const old = (await call(org + '/snapshot?' + earlier, { session: admin })).b;
  assert.deepEqual(
    old.events.map((e) => e.id),
    ['evt-2042'],
  );
  assert.equal(old.metrics.blockedRequests.value, 12);
  assert.equal(old.metrics.coveredSystems.value, 4);
  assert.equal((await call(org + '/snapshot?from=bad', { session: admin })).s, 400);
  assert.equal((await call(org + '/snapshot?cursor=wrong', { session: admin })).s, 400);
  const data = (await call(org + '/export', { session: admin })).b;
  assert.equal(data.dataset.kind, 'verification');
  assert.equal(JSON.stringify(data).includes(source.secret), false);
  assert.ok(
    writer
      .list('operations', 'audit')
      .items.some((r) => r.action === 'workspace.exported' && r.actor === admin.body.user.id),
  );
});
test('website proof requires configured host and private read capability; bounded TLS observation records evidence', async () => {
  const fresh = await call(org + '/assets', {
    session: admin,
    b: { type: 'website', name: 'Website review', hostname: 'owned.example.test' },
  });
  assert.equal(fresh.s, 200);
  const { asset, verification } = fresh.b;
  const route = org + '/assets/' + asset.id;
  assert.equal(asset.verificationState, 'unverified');
  assert.ok(verification.token);
  assert.equal((await call(route, { session: viewer })).b.verification, undefined);
  assert.equal((await call(route + '/check', { session: admin, b: {} })).s, 409);
  checkResult = { status: 200, body: 'wrong' };
  assert.equal((await call(route + '/verify', { session: admin, b: {} })).s, 409);
  checkResult = { status: 200, body: verification.token };
  assert.equal(
    (await call(route + '/verify', { session: admin, b: {} })).b.asset.verificationState,
    'verified',
  );
  checkResult = {
    status: 200,
    body: '',
    hasCsp: false,
    hasHsts: true,
    tls: {
      authorized: true,
      validTo: new Date(now + DAY).toISOString(),
      fingerprint256: 'verification fingerprint',
    },
  };
  const checked = await call(route + '/check', { session: admin, b: { requestId: requestId() } });
  assert.equal(checked.b.asset.findings.length, 1);
  const event = (await call(org + '/events/' + checked.b.asset.findings[0].eventId, { session: admin })).b
    .event;
  assert.ok(event.evidence.some((x) => x.label.includes('certificate')));
  assert.equal(event.evidenceKind, 'observed');
  assert.equal(event.source.location, null);
  checkResult = new Error('Simulated timeout');
  assert.equal((await call(route + '/check', { session: admin, b: {} })).s, 503);
  const failed = (await call(route, { session: admin })).b.asset;
  assert.equal(failed.lastCheck.status, 'failed');
  assert.equal(failed.lastObservedAt, checked.b.asset.lastObservedAt);
  assert.equal((await call(north + '/assets/' + asset.id, { session: admin })).s, 404);
  for (const host of ['127.0.0.1', 'bad.example/evil', 'http://example.org'])
    assert.equal(
      (
        await call(org + '/assets', {
          session: admin,
          b: { type: 'website', name: 'Rejected', hostname: host },
        })
      ).s,
      400,
    );
  for (const address of [
    '127.0.0.1',
    '169.254.1.1',
    '100.64.0.5',
    '::1',
    '::ffff:127.0.0.1',
    '2001:db8::1',
    '2001:0::1',
    '2001::dead:beef',
    '2001:01ff::1',
    '2002:7f00:0001::',
    'fd00::1',
  ])
    assert.equal(publicAddress(address), false, address);
  await assert.rejects(
    readWebsite({
      hostname: 'owned.example.test',
      allowHosts: ['owned.example.test'],
      mode: 'check',
      resolve: async () => [
        { address: '93.184.216.34', family: 4 },
        { address: '10.0.1.1', family: 4 },
      ],
    }),
    (e) => e.code === 'DESTINATION_DENIED',
  );
  await assert.rejects(
    readWebsite({ hostname: 'unapproved.example.test', allowHosts: [], mode: 'check' }),
    (e) => e.code === 'SETUP_REQUIRED',
  );
});
test('signed source accepts current scoped records once, rejects conflicting deliveries, foreign assets, unsafe payloads', async () => {
  const stamp = String(Math.floor(now / 1000)),
    record = {
      sourceRecordRef: 'provider-001',
      assetId: source.assetIds[0],
      observedAt: new Date(now).toISOString(),
      outcome: 'blocked',
      blockedRequests: 3,
      severity: 'high',
      title: 'Authorized event source observation',
    };
  const deliver = (b, ts = stamp, bad = false) => {
    const raw = typeof b === 'string' ? b : JSON.stringify(b);
    return call(source.endpoint, {
      method: 'POST',
      raw,
      sameOrigin: false,
      headers: {
        'x-korvnt-timestamp': ts,
        'x-korvnt-signature': bad ? 'bad' : mac(source.secret, source.id + '.' + ts + '.' + raw),
      },
    });
  };
  assert.equal((await deliver(record, stamp, true)).s, 401);
  assert.equal((await deliver(record, String(Number(stamp) - 500))).s, 401);
  assert.equal((await deliver('malformed')).s, 400);
  assert.equal((await deliver({ ...record, orgId: 'customer-north' })).s, 400);
  assert.equal((await deliver({ ...record, assetId: 'asset-client-site' })).s, 404);
  assert.equal((await deliver({ ...record, sourceIp: 'bad' })).s, 400);
  const one = await deliver(record);
  assert.equal(one.s, 200);
  assert.deepEqual((await deliver(record)).b, { eventId: one.b.eventId, duplicate: true });
  assert.equal((await deliver({ ...record, title: 'Conflicting event' })).s, 409);
  assert.equal((await call(north + '/events/' + one.b.eventId, { session: admin })).s, 404);
  const e = (await call(org + '/events/' + one.b.eventId, { session: admin })).b.event;
  assert.equal(e.source.location, null);
  assert.equal(e.evidenceKind, 'provider_reported');
  assert.equal(writer.get('SELECT COUNT(*) n FROM deliveries WHERE org=?', 'operations').n, 1);
});
test('revocation, expiring managed grants, customer projection and session destruction rechecked for each request', async () => {
  writer.sql(
    'UPDATE memberships SET expires=? WHERE org=? AND subject=?',
    now,
    'customer-north',
    analyst.body.user.id,
  );
  assert.equal((await call(north + '/snapshot', { session: analyst })).s, 404);
  assert.equal((await call(org + '/snapshot', { session: analyst })).s, 200);
  writer.sql('UPDATE principals SET disabled=1 WHERE id=?', support.body.user.id);
  assert.equal((await call(org + '/snapshot', { session: support })).s, 401);
  const raw = viewer.cookie.split('=')[1];
  assert.ok(writer.get('SELECT hash FROM sessions WHERE hash=?', hash(raw)));
  assert.equal(writer.get('SELECT hash FROM sessions WHERE hash=?', raw), undefined);
  assert.equal((await call('/api/logout', { session: viewer, b: {} })).s, 200);
  assert.equal((await call(org + '/snapshot', { session: viewer })).s, 401);
  const oversized = await call(org + '/tickets', { session: admin, method: 'POST', raw: 'x'.repeat(18000) });
  assert.equal(oversized.s, 413);
});
test('out-of-scope attachment and static private file paths never expose deployment files', async () => {
  for (const path of [
    '/private-config.json',
    '/fixture.json',
    '/server/store.mjs',
    '/node_modules/cesium/package.json',
    '/vendor/cesium/package.json',
    '/assets/.local/credentials.json',
    '/vendor/cesium/Workers/%2fprivate',
  ])
    assert.equal((await app.handle(new Request(origin + path))).status, 404, path);
  const asset = await app.handle(new Request(origin + '/vendor/cesium/Widgets/widgets.css'));
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get('content-type'), /css/);
  assert.match(asset.headers.get('content-security-policy'), /worker-src 'self'/);
});

test('source bytes, stale observations, read limits, and audit outage fail closed', async () => {
  const prior = writer.need('operations', 'assets', 'asset-auth-api');
  const record = {
    sourceRecordRef: 'stale-ref',
    assetId: 'asset-auth-api',
    observedAt: new Date(now - 5 * DAY).toISOString(),
    title: 'Delayed source delivery',
    outcome: 'observed',
    severity: 'low',
  };
  const raw = JSON.stringify(record),
    stamp = String(Math.floor(now / 1000));
  const h = {
    'x-korvnt-timestamp': stamp,
    'x-korvnt-signature': mac(source.secret, source.id + '.' + stamp + '.' + raw),
  };
  assert.equal(
    (await call(source.endpoint, { method: 'POST', raw: '\uFEFF' + raw, sameOrigin: false, headers: h })).s,
    401,
  );
  assert.equal((await call(source.endpoint, { method: 'POST', raw, sameOrigin: false, headers: h })).s, 200);
  assert.equal(writer.need('operations', 'assets', 'asset-auth-api').lastObservedAt, prior.lastObservedAt);
  disableSource(writer, 'operations', source.id, now);
  assert.equal((await call(source.endpoint, { method: 'POST', raw, sameOrigin: false, headers: h })).s, 404);
  assert.equal(writer.record('operations', 'credentials', source.id), null);
  writer.db.exec(
    "CREATE TRIGGER deny_audit BEFORE INSERT ON records WHEN NEW.family='audit' BEGIN SELECT RAISE(ABORT,'unavailable'); END;",
  );
  try {
    assert.equal((await call(org + '/export', { session: admin })).s, 503);
  } finally {
    writer.db.exec('DROP TRIGGER deny_audit');
  }
  const key = mac(writer.config.secret, 'workspace-read|' + customer.body.user.id + '|customer-north');
  writer.sql('INSERT OR REPLACE INTO rate VALUES(?,?,?)', key, 120, now + 60000);
  assert.equal((await call(north + '/search?q=portal', { session: customer })).s, 429);
  writer.sql('DELETE FROM rate WHERE key=?', key);
});
test('organization configuration, managed-grant audit and projection constrain every route', async () => {
  const o = 'customer-north',
    user = analyst.body.user.id,
    config = writer.need(o, 'configuration', 'installation');
  const { id: omit, ...settings } = config;
  assert.equal(settings.accent, '#9bc9eb');
  assert.equal((await call(north + '/search?q=198.51.100.28', { session: admin })).b.results.length, 1);
  assert.equal((await call(north + '/search?q=198.51.100.28', { session: customer })).b.results.length, 0);
  assert.equal(
    (await call(north + '/events/evt-2048', { session: customer })).b.event.sourceRecordRef,
    undefined,
  );
  managedGrant(writer, { org: o, subject: user, expires: new Date(now + DAY).toISOString() }, now);
  assert.equal((await call(north + '/snapshot', { session: analyst })).s, 200);
  managedGrant(writer, { org: o, subject: user, revoke: true }, now);
  assert.equal((await call(north + '/snapshot', { session: analyst })).s, 404);
  const actions = writer.list(o, 'audit').items.map((a) => a.action);
  assert.ok(actions.includes('grant.revoked'));
  assert.ok(actions.includes('managed.access'));
  try {
    configureOrganization(writer, o, { ...settings, enabledModules: ['incident-map'] }, now);
    const hidden = await call(north + '/snapshot', { session: admin });
    assert.deepEqual(hidden.b.tickets, []);
    assert.equal(hidden.b.events[0].ticketId, undefined);
    assert.equal((await call(north + '/tickets/TKT-1042', { session: admin })).s, 404);
    assert.equal((await call(north + '/search?q=TKT-1042', { session: admin })).b.results.length, 0);
    assert.equal(
      (
        await call(north + '/assets', {
          session: admin,
          b: { type: 'website', name: 'Disallowed', hostname: 'owned.example.test' },
        })
      ).s,
      403,
    );
    configureOrganization(writer, o, { ...settings, enabledModules: ['support-tickets'] }, now);
    assert.equal((await call(north + '/events/evt-2048', { session: admin })).s, 404);
    assert.equal((await call(north + '/tickets/TKT-1042', { session: customer })).b.ticket.incidentId, null);
    const ticket = await call(north + '/tickets', {
      session: customer,
      b: { title: 'Local support record', requestId: requestId() },
    });
    assert.equal(ticket.b.ticket.priority, 'high');
  } finally {
    configureOrganization(writer, o, settings, now);
  }
});
test('record envelope is bound to scope, family and id', async () => {
  const first = writer.get(
    "SELECT payload FROM records WHERE org='operations' AND family='events' AND id='evt-2048'",
  ).payload;
  const second = writer.get(
    "SELECT payload FROM records WHERE org='customer-north' AND family='events' AND id='evt-2048'",
  ).payload;
  try {
    writer.sql(
      "UPDATE records SET payload=? WHERE org='customer-north' AND family='events' AND id='evt-2048'",
      first,
    );
    assert.equal((await call(north + '/events/evt-2048', { session: admin })).s, 503);
  } finally {
    writer.sql(
      "UPDATE records SET payload=? WHERE org='customer-north' AND family='events' AND id='evt-2048'",
      second,
    );
  }
});
