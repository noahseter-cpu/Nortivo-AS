import test from 'node:test';
import assert from 'node:assert/strict';
import { createTerminalHandler } from '../netlify/functions/terminal.mjs';
import { createLocalStore } from '../netlify/terminal/store-local.mjs';
import { createInitialState } from '../netlify/terminal/engine.mjs';
import { COOKIE, sha256, token } from '../netlify/terminal/security.mjs';
import { previewLeagueRepository } from '../scripts/market-edition-league-preview.mjs';

test('the Invest league shares verified Nortivo sessions and writes private league data through PostgreSQL', async t => {
  const origin = 'http://invest.localhost:4490';
  const env = {
    PRODUCT_ENABLED: 'true', TERMINAL_LOCAL: 'true', TERMINAL_ORIGIN: origin,
    TERMINAL_SESSION_SECRET: 'internal-local-league-integration-key',
  };
  const store = await createLocalStore(':memory:');
  const repository = previewLeagueRepository(store);
  t.after(async () => {
    try { await repository.close(); } finally { store.close(); }
  });
  const time = Date.now();
  const handler = createTerminalHandler({
    store, env, leagueRepository: repository, now: () => time,
    fetcher: () => { throw new Error('External provider traffic is disabled in this fixture'); },
  });
  const id = 'b152e04e-e318-432b-b467-92f81a7a9d5c';
  await store.createUser({
    id, kind: 'user', email: 'league-fixture@example.invalid', password_hash: 'synthetic-fixture',
    name: 'League fixture', created_at: time, expires_at: null,
  }, createInitialState({ now: time }));
  await store.product.transact([{
    ns: 'accounts', key: id, ownerId: id, expectedVersion: null,
    value: { emailVerified: true, createdAt: time },
  }]);
  const session = token();
  await store.createSession({ token_hash: sha256(session), user_id: id, created_at: time, expires_at: time + 60_000 });

  async function request({ host = origin, requestOrigin = host, cookie, csrf, type, action, input = {} } = {}) {
    const event = {
      rawUrl: host + '/.netlify/functions/terminal?action=market-league',
      queryStringParameters: { action: 'market-league' },
      httpMethod: type ? 'POST' : 'GET',
      headers: {
        origin: requestOrigin, 'content-type': 'application/json', 'x-nf-client-connection-ip': '127.0.0.1',
        ...(cookie ? { cookie: COOKIE + '=' + cookie } : {}),
        ...(csrf ? { 'x-csrf-token': csrf } : {}),
      },
      ...(type ? { body: JSON.stringify({ type, action, input }) } : {}),
    };
    const result = await handler(event);
    return { status: result.statusCode, body: JSON.parse(result.body), headers: result.headers };
  }

  const anonymous = await request();
  assert.deepEqual(anonymous.body, { signed: false, verified: false });
  const player = await request({ cookie: session });
  assert.deepEqual(Object.keys(player.body).sort(), ['csrfToken', 'signed', 'verified']);
  assert.equal(player.body.verified, true);
  assert.match(player.headers['Cache-Control'], /no-store/);
  const setName = { type: 'rpc', action: 'league_set_handle', input: { h: 'Fixture_Trader' } };
  assert.equal((await request(setName)).status, 401);
  assert.equal((await request({ ...setName, cookie: session })).body.error, 'csrf');
  assert.equal((await request({ ...setName, cookie: session, csrf: player.body.csrfToken, requestOrigin: 'http://nortivo.localhost:4490' })).status, 403);
  assert.equal((await request({ ...setName, cookie: session, csrf: player.body.csrfToken, host: 'https://nortivo.no' })).status, 404);

  const identity = { cookie: session, csrf: player.body.csrfToken };
  assert.equal((await request({ ...setName, ...identity })).body.handle, 'Fixture_Trader');
  const standings = await request({ ...identity, type: 'rpc', action: 'league_state' });
  assert.equal(standings.body.player.handle, 'Fixture_Trader');
  assert.equal(standings.body.group.rows.length, 30);
  const profile = (await request({ type: 'rpc', action: 'league_profile', input: { h: 'fixture_trader' } })).body;
  assert.equal(profile.handle, 'Fixture_Trader');
  assert.equal(JSON.stringify(profile).includes(id), false);
  assert.equal((await request({ ...identity, type: 'rpc', action: 'league_create', input: { nm: 'Fixture Friends' } })).body.ok, true);
  assert.equal((await request({ type: 'rpc', action: 'league_mine' })).status, 401);
});
