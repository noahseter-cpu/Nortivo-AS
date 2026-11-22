import { DatabaseSync } from 'node:sqlite';
import { readFileSync, chmodSync, existsSync } from 'node:fs';
import { validatedDeployment } from './deployment-config.mjs';
import { join } from 'node:path';
import { createDataVault } from '../../../netlify/security-core/vault.mjs';
import { ROLES, hash, mac, id, iso, missing, reject } from './common.mjs';
const schema = [
  'CREATE TABLE IF NOT EXISTS organizations(id TEXT PRIMARY KEY,name TEXT NOT NULL,kind TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS principals(id TEXT PRIMARY KEY,lookup TEXT UNIQUE NOT NULL,password TEXT NOT NULL,profile TEXT NOT NULL,disabled INTEGER DEFAULT 0,totp_step INTEGER DEFAULT -1)',
  'CREATE TABLE IF NOT EXISTS memberships(org TEXT REFERENCES organizations(id),subject TEXT REFERENCES principals(id),role TEXT NOT NULL,expires INTEGER,revoked INTEGER DEFAULT 0,PRIMARY KEY(org,subject))',
  'CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,subject TEXT REFERENCES principals(id),created INTEGER,expires INTEGER,mfa INTEGER,revoked INTEGER)',
  'CREATE TABLE IF NOT EXISTS records(org TEXT REFERENCES organizations(id),family TEXT,id TEXT,payload TEXT NOT NULL,stamp TEXT NOT NULL,PRIMARY KEY(org,family,id))',
  'CREATE INDEX IF NOT EXISTS records_window ON records(org,family,stamp DESC,id)',
  'CREATE TABLE IF NOT EXISTS receipts(org TEXT,actor TEXT,action TEXT,key TEXT,digest TEXT,payload TEXT,PRIMARY KEY(org,actor,action,key))',
  'CREATE TABLE IF NOT EXISTS source_routes(id TEXT PRIMARY KEY,org TEXT REFERENCES organizations(id))',
  'CREATE TABLE IF NOT EXISTS deliveries(org TEXT,source TEXT,ref TEXT,digest TEXT,event TEXT,PRIMARY KEY(org,source,ref))',
  'CREATE TABLE IF NOT EXISTS rate(key TEXT PRIMARY KEY,hits INTEGER NOT NULL,until_ms INTEGER NOT NULL)',
];
export function openStore(dir, { initialize = false } = {}) {
  const config = JSON.parse(readFileSync(join(dir, 'private-config.json'), 'utf8').replace(/^\uFEFF/, ''));
  if (!initialize && !existsSync(join(dir, 'terminal.sqlite'))) throw Error('Private store unavailable.');
  const db = new DatabaseSync(join(dir, 'terminal.sqlite'), { open: true });
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL');
  if (initialize) for (const s of schema) db.exec(s);
  chmodSync(join(dir, 'terminal.sqlite'), 0o600);
  const vault = createDataVault({
    keys: { local: config.vaultKey },
    currentKeyId: 'local',
    maxPlaintextBytes: 512000,
  });
  const ctx = (ownerId, purpose, recordId) => ({ ownerId, purpose: 'korvnt.' + purpose, recordId });
  const seal = (o, f, i, v) => JSON.stringify(vault.seal(v, ctx(o, f, i)));
  const open = (o, f, i, v) => vault.open(JSON.parse(v), ctx(o, f, i));
  const sql = (query, ...args) => db.prepare(query).run(...args);
  const get = (query, ...args) => db.prepare(query).get(...args);
  const all = (query, ...args) => db.prepare(query).all(...args);
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const v = fn();
      db.exec('COMMIT');
      return v;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  function put(o, f, v, stamp = v.observedAt || v.updatedAt || v.createdAt || '') {
    sql(
      'INSERT INTO records VALUES(?,?,?,?,?) ON CONFLICT(org,family,id) DO UPDATE SET payload=excluded.payload,stamp=excluded.stamp',
      o,
      f,
      v.id,
      seal(o, f, v.id, v),
      stamp,
    );
    return v;
  }
  function record(o, f, i) {
    const r = get('SELECT payload FROM records WHERE org=? AND family=? AND id=?', o, f, i);
    return r ? open(o, f, i, r.payload) : null;
  }
  function list(o, f, { from = '', to = '~~~~', limit = 2000 } = {}) {
    const rows = all(
      'SELECT id,payload FROM records WHERE org=? AND family=? AND stamp BETWEEN ? AND ? ORDER BY stamp DESC,id LIMIT ?',
      o,
      f,
      from,
      to,
      limit + 1,
    );
    return {
      items: rows.slice(0, limit).map((r) => open(o, f, r.id, r.payload)),
      partial: rows.length > limit,
    };
  }
  function grants(subject, time, mfa) {
    return all(
      'SELECT o.id,o.name,o.kind,m.role,m.expires FROM memberships m JOIN organizations o ON o.id=m.org JOIN principals p ON p.id=m.subject WHERE p.disabled=0 AND m.subject=? AND m.revoked=0 AND (m.expires IS NULL OR m.expires>?) ORDER BY CASE WHEN o.id=? THEN 0 ELSE 1 END,o.name',
      subject,
      time,
      'operations',
    )
      .filter((r) => ROLES[r.role] && (!['support', 'analyst', 'admin'].includes(r.role) || mfa != null))
      .map((r) => {
        const stored = record(r.id, 'configuration', 'installation') || {},
          { id: ignored, ...policy } = stored;
        const configuration = validatedDeployment(r.id, policy);
        const modules = configuration.enabledModules;
        const enabled = (cap) =>
          !(
            (cap.startsWith('asset.') && !modules.includes('website-security')) ||
            (cap.startsWith('ticket.') && !modules.includes('support-tickets')) ||
            (cap.startsWith('investigation.') && !modules.includes('incident-map'))
          );
        return { ...r, configuration, capabilities: ROLES[r.role].filter(enabled) };
      });
  }
  function limit(bucket, key, now, max, ms) {
    const k = mac(config.secret, bucket + '|' + key);
    const row = get(
      'INSERT INTO rate(key,hits,until_ms) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN until_ms<=? THEN 1 ELSE hits+1 END,until_ms=CASE WHEN until_ms<=? THEN excluded.until_ms ELSE until_ms END RETURNING hits',
      k,
      now + ms,
      now,
      now,
    );
    if (row.hits > max) reject(429, 'RATE_LIMIT', 'Please wait before retrying.');
  }
  function audit(org, actor, action, object, time) {
    return put(org, 'audit', {
      id: id('audit'),
      orgId: org,
      actor,
      action,
      recordId: object,
      createdAt: iso(time),
    });
  }
  function priorReceipt(org, actor, action, key, digest) {
    if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(key))
      reject(400, 'REQUEST_ID_REQUIRED', 'A valid request identifier is required.');
    const prior = get(
      'SELECT digest,payload FROM receipts WHERE org=? AND actor=? AND action=? AND key=?',
      org,
      actor,
      action,
      key,
    );
    if (!prior) return null;
    if (prior.digest !== digest) reject(409, 'REQUEST_CONFLICT', 'Request identifier already used.');
    return open(org, 'receipt', hash([org, actor, action, key].join('|')), prior.payload);
  }
  function once(org, actor, action, key, digest, work) {
    if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(key))
      reject(400, 'REQUEST_ID_REQUIRED', 'A valid request identifier is required.');
    const keyId = hash([org, actor, action, key].join('|'));
    return transaction(() => {
      const prior = priorReceipt(org, actor, action, key, digest);
      if (prior) return prior;
      const result = work();
      sql(
        'INSERT INTO receipts VALUES(?,?,?,?,?,?)',
        org,
        actor,
        action,
        key,
        digest,
        seal(org, 'receipt', keyId, result),
      );
      return result;
    });
  }
  return {
    config,
    db,
    sql,
    get,
    all,
    transaction,
    seal,
    open,
    put,
    record,
    list,
    grants,
    limit,
    audit,
    once,
    priorReceipt,
    need: (o, f, i) => record(o, f, i) ?? missing(),
    close: () => db.close(),
  };
}
