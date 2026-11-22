import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TOTP } from 'otpauth';
import { setupPrivate, managedGrant, privatePath, packageRoot } from '../server/setup.mjs';
import { createKorvntServer } from '../server/index.mjs';
import { openStore } from '../server/store.mjs';
import { sampleData, demoAnchor, demoOrganization } from '../server/datasets.mjs';
import { snapshot } from '../server/workspace.mjs';
import { DAY } from '../server/common.mjs';
test('ordinary setup starts empty, disconnected and restricted to Operations', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'korvnt-empty-unit-'));
  let app;
  try {
    const { credentialsFile } = await setupPrivate({ dataDir: dir, now: demoAnchor });
    const { accounts, source } = JSON.parse(readFileSync(credentialsFile));
    assert.equal(accounts.length, 1);
    assert.equal(source, undefined);
    app = await createKorvntServer({ dataDir: dir, now: () => demoAnchor });
    const a = accounts[0];
    const login = await app.handle(
      new Request(app.origin + '/api/login', {
        method: 'POST',
        headers: { origin: app.origin, 'content-type': 'application/json' },
        body: JSON.stringify({
          email: a.email,
          password: a.password,
          code: new TOTP({ secret: a.totpSecret }).generate({ timestamp: demoAnchor }),
        }),
      }),
    );
    assert.equal(login.status, 200);
    assert.deepEqual(
      (await login.json()).organizations.map((o) => o.id),
      ['operations'],
    );
    const headers = { cookie: login.headers.get('set-cookie').split(';')[0] };
    const s = await (
      await app.handle(new Request(app.origin + '/api/organizations/operations/snapshot', { headers }))
    ).json();
    assert.equal(s.dataset.kind, 'private');
    assert.deepEqual(s.events, []);
    assert.deepEqual(s.assets, []);
    assert.deepEqual(s.tickets, []);
    assert.deepEqual(s.recoveries, []);
    assert.equal(s.sources[0].status, 'unconfigured');
    assert.equal(s.metrics.blockedRequests.value, null);
    assert.equal(s.metrics.coveredSystems.value, 0);
    assert.equal(
      (await app.handle(new Request(app.origin + '/api/organizations/customer-north/snapshot', { headers })))
        .status,
      404,
    );
    await assert.rejects(setupPrivate({ dataDir: dir, fixture: true }));
    assert.throws(() => privatePath(join(packageRoot, 'web', 'private')));
  } finally {
    await app?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test('bounded replay pages have stable ordering, complete source evidence references and independent currency groups', () => {
  const data = sampleData(),
    org = demoOrganization();
  const template = data.events[0];
  data.events = Array.from({ length: 216 }, (_, i) => ({
    ...template,
    id: 'record-' + String(i).padStart(4, '0'),
    incidentId: 'incident-' + i,
    blockedRequests: 1,
  }));
  data.recoveries.push({
    ...data.recoveries[0],
    id: 'return-other',
    currency: 'NOK',
    minorUnits: 15000,
    amount: 150,
  });
  const first = snapshot(data, org, new URLSearchParams(), demoAnchor, 'demo');
  assert.equal(first.events.length, 100);
  assert.equal(first.page.total, 216);
  assert.equal(first.metrics.blockedRequests.value, 216);
  const resolution = data.investigations.find((i) => i.status === 'resolved');
  const concurrentReview = { ...resolution, id: 'another-review', status: 'open', resolvedAt: null };
  const disputed = snapshot(
    { ...data, investigations: [...data.investigations, concurrentReview] },
    org,
    new URLSearchParams(),
    demoAnchor,
    'demo',
  );
  assert.equal(disputed.metrics.resolvedIncidents.value, 0);
  const second = snapshot(
    data,
    org,
    new URLSearchParams({ cursor: first.page.nextCursor }),
    demoAnchor,
    'demo',
  );
  const third = snapshot(
    data,
    org,
    new URLSearchParams({ cursor: second.page.nextCursor }),
    demoAnchor,
    'demo',
  );
  assert.equal(third.events.length, 16);
  assert.equal(third.page.hasMore, false);
  assert.deepEqual(
    first.metrics.blockedRequests.recordIds,
    [...first.events, ...second.events, ...third.events].map((e) => e.id),
  );
  assert.deepEqual(
    first.metrics.verifiedReturnsByCurrency.map((r) => [r.currency, r.value]),
    [
      ['EUR', 2850],
      ['NOK', 150],
    ],
  );
  assert.equal(
    snapshot(data, org, new URLSearchParams(), demoAnchor + 2 * DAY, 'demo').metrics.coveredSystems.value,
    0,
  );
});
