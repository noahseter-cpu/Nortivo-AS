import { fileURLToPath } from 'node:url';
import { resolve, join, relative, isAbsolute, dirname } from 'node:path';
import {
  mkdirSync,
  readdirSync,
  writeFileSync,
  readFileSync,
  realpathSync,
  existsSync,
  statSync,
  lstatSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { Secret } from 'otpauth';
import { hashPassword } from '../../../netlify/terminal/auth.mjs';
import { openStore } from './store.mjs';
import { validatedDeployment } from './deployment-config.mjs';
import { sampleData, unconfiguredSource } from './datasets.mjs';
import { ROLES, DAY, mac, token, id, privileged, iso } from './common.mjs';
export const packageRoot = fileURLToPath(new URL('../', import.meta.url));
const checkout = resolve(packageRoot, '../..');
export const defaultDir = (fixture) =>
  join(checkout, '.local', fixture ? 'korvnt-terminal-verification' : 'korvnt-terminal-private');
const inside = (root, dir) => {
  const r = relative(root, dir);
  return r === '' || (!r.startsWith('..') && !isAbsolute(r));
};
export function privatePath(input) {
  const dir = resolve(input);
  let ancestor = dir;
  while (!existsSync(ancestor) && dirname(ancestor) !== ancestor) ancestor = dirname(ancestor);
  const actual = resolve(realpathSync(ancestor), relative(ancestor, dir));
  for (const p of [dir, actual])
    if (inside(checkout, p) && !inside(join(checkout, '.local'), p))
      throw Error('Use a separate ignored .local or external private data directory.');
  return actual;
}
function privateDirectory(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (readdirSync(directory).length || lstatSync(directory).isSymbolicLink())
    throw Error('Setup requires a new empty private directory.');
  if (process.platform === 'win32') {
    const output = execFileSync('whoami', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' });
    const sid = output.match(/S-1-[0-9-]+/i)?.[0];
    if (!sid) throw Error('Current local account is unavailable.');
    execFileSync(
      'icacls',
      [directory, '/inheritance:r', '/grant:r', '*' + sid + ':(OI)(CI)F', '*S-1-5-18:(OI)(CI)F'],
      { stdio: 'ignore' },
    );
  } else if ((statSync(directory).mode & 0o077) !== 0)
    throw Error('The private directory must be accessible only to its owner.');
}
export function provisionSource(store, org, assetIds, name, time) {
  if (
    !store.get('SELECT id FROM organizations WHERE id=?', org) ||
    !assetIds.length ||
    assetIds.length > 100 ||
    assetIds.some((a) => !store.record(org, 'assets', a))
  )
    throw Error('Select existing assets within one organization.');
  const sourceId = id('src'),
    secret = token();
  store.transaction(() => {
    store.sql('INSERT INTO source_routes VALUES(?,?)', sourceId, org);
    store.put(org, 'credentials', { id: sourceId, secret, assetIds: [...new Set(assetIds)] });
    store.put(org, 'sources', {
      ...unconfiguredSource(org),
      id: sourceId,
      name,
      provider: 'First-party signed webhook',
      status: 'configured',
      coverage: 'Awaiting first authenticated observation',
      assetIds,
      configurationRequired: [],
    });
    store.audit(org, 'local-installer', 'source.configured', sourceId, time);
  });
  return { id: sourceId, orgId: org, assetIds, secret, endpoint: '/api/hooks/' + sourceId };
}
export function disableSource(store, org, sourceId, now = Date.now()) {
  return store.transaction(() => {
    const source = store.record(org, 'sources', sourceId);
    if (!source || !store.sql('DELETE FROM source_routes WHERE org=? AND id=?', org, sourceId).changes)
      throw Error('No active source in the selected scope.');
    store.sql("DELETE FROM records WHERE org=? AND family='credentials' AND id=?", org, sourceId);
    source.status = 'disabled';
    source.configurationRequired = ['Enroll a replacement authorized source.'];
    store.put(org, 'sources', source);
    store.audit(org, 'local-installer', 'source.disabled', sourceId, now);
  });
}
export function managedGrant(
  store,
  { org, subject, role = 'support', expires, revoke = false },
  now = Date.now(),
) {
  if (
    store.get('SELECT kind FROM organizations WHERE id=?', org)?.kind !== 'customer' ||
    !store.get('SELECT id FROM principals WHERE id=? AND disabled=0', subject)
  )
    throw Error('Select an existing customer and active principal.');
  const time = Date.parse(expires);
  if (
    !revoke &&
    (!['support', 'viewer'].includes(role) || !Number.isFinite(time) || time <= now || time > now + 30 * DAY)
  )
    throw Error('Use a bounded managed grant of at most 30 days.');
  if (!revoke && privileged(role)) {
    const identity = store.get('SELECT profile FROM principals WHERE id=?', subject);
    if (!store.open('identity', 'principal', subject, identity.profile).totpSecret)
      throw Error('Privileged access requires an enrolled authenticator.');
  }
  return store.transaction(() => {
    if (revoke) {
      if (
        !store.sql(
          'UPDATE memberships SET revoked=1 WHERE org=? AND subject=? AND expires IS NOT NULL',
          org,
          subject,
        ).changes
      )
        throw Error('No active managed membership.');
    } else {
      const prior = store.get('SELECT expires FROM memberships WHERE org=? AND subject=?', org, subject);
      if (prior && prior.expires === null)
        throw Error('A managed grant cannot overwrite a primary membership.');
      store.sql(
        'INSERT INTO memberships(org,subject,role,expires) VALUES(?,?,?,?) ON CONFLICT(org,subject) DO UPDATE SET role=excluded.role,expires=excluded.expires,revoked=0',
        org,
        subject,
        role,
        time,
      );
    }
    store.audit(org, 'local-installer', revoke ? 'grant.revoked' : 'grant.' + role, subject, now);
  });
}
export function configureOrganization(store, org, input, now = Date.now()) {
  if (!store.get('SELECT id FROM organizations WHERE id=?', org))
    throw Error('Unknown deployment organization.');
  const config = validatedDeployment(org, input);
  for (const g of config.assetGroups)
    for (const a of g.assetIds)
      if (!store.record(org, 'assets', a)) throw Error('Unknown asset within the configured organization.');
  return store.transaction(() => {
    store.put(org, 'configuration', { id: 'installation', ...config });
    store.audit(org, 'local-installer', 'configuration.updated', 'installation', now);
  });
}
export async function setupPrivate({ dataDir, fixture = false, now = Date.now(), deployments } = {}) {
  const dir = privatePath(dataDir || defaultDir(fixture));
  if (fixture && dir === defaultDir(false)) throw Error('Choose a separate verification directory.');
  const profiles =
    deployments ?? JSON.parse(readFileSync(join(packageRoot, 'config', 'examples.json'), 'utf8'));
  const ids = fixture ? ['operations', 'customer-north'] : ['operations'];
  const configs = Object.fromEntries(ids.map((o) => [o, validatedDeployment(o, profiles[o])]));
  privateDirectory(dir);
  const config = {
    version: 1,
    kind: fixture ? 'verification' : 'private',
    vaultKey: randomBytes(32).toString('base64'),
    secret: token(),
    websiteHosts: [],
  };
  writeFileSync(join(dir, 'private-config.json'), JSON.stringify(config), { mode: 0o600, flag: 'wx' });
  const store = openStore(dir, { initialize: true });
  try {
    const orgs = [
      ['operations', 'KORVNT Operations', 'operations'],
      ...(fixture ? [['customer-north', 'Northline Verification', 'customer']] : []),
    ];
    for (const [o, name, kind] of orgs) {
      store.sql('INSERT INTO organizations VALUES(?,?,?)', o, name, kind);
      store.put(o, 'configuration', { id: 'installation', ...configs[o] });
      store.audit(o, 'local-installer', 'configuration.initialized', 'installation', now);
      if (fixture) {
        const dataset = sampleData(o, now, true);
        for (const [family, rows] of Object.entries(dataset))
          for (const row of rows) {
            if (o === 'customer-north') {
              for (const k of ['title', 'name']) if (row[k]) row[k] = 'Northline · ' + row[k];
            }
            store.put(o, family, row);
          }
      } else store.put(o, 'sources', unconfiguredSource(o));
    }
    const accounts = [];
    for (const role of fixture ? ['admin', 'analyst', 'support', 'viewer', 'customer'] : ['admin']) {
      const uid = 'local-' + role,
        email = role + '@korvnt.local',
        password = token(),
        totpSecret = privileged(role) ? new Secret({ size: 20 }).base32 : null;
      const primary = role === 'customer' ? 'customer-north' : 'operations',
        name = role[0].toUpperCase() + role.slice(1) + ' operator';
      const profile = { id: uid, name, email, totpSecret };
      store.sql(
        'INSERT INTO principals(id,lookup,password,profile) VALUES(?,?,?,?)',
        uid,
        mac(config.secret, email),
        await hashPassword(password),
        store.seal('identity', 'principal', uid, profile),
      );
      store.sql('INSERT INTO memberships(org,subject,role,expires) VALUES(?,?,?,NULL)', primary, uid, role);
      store.audit(primary, 'local-installer', 'grant.' + role, uid, now);
      if (fixture && ['admin', 'analyst'].includes(role)) {
        store.sql(
          'INSERT INTO memberships(org,subject,role,expires) VALUES(?,?,?,?)',
          'customer-north',
          uid,
          role === 'admin' ? 'admin' : 'support',
          now + 7 * DAY,
        );
        store.audit(
          'customer-north',
          'local-installer',
          role === 'admin' ? 'grant.admin' : 'grant.support',
          uid,
          now,
        );
      }
      accounts.push({
        id: uid,
        name,
        role,
        orgId: primary,
        email,
        password,
        ...(totpSecret ? { totpSecret } : {}),
      });
    }
    const source = fixture
      ? provisionSource(
          store,
          'operations',
          ['asset-web-gateway', 'asset-auth-api'],
          'Verification signed intake',
          now,
        )
      : null;
    const path = join(dir, fixture ? 'fixture.json' : 'credentials.json');
    writeFileSync(path, JSON.stringify({ accounts, ...(source ? { source } : {}) }, null, 2), {
      mode: 0o600,
      flag: 'wx',
    });
    return { dataDir: dir, credentialsFile: path, kind: config.kind };
  } finally {
    store.close();
  }
}
