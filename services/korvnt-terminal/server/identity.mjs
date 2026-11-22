import { TOTP } from 'otpauth';
import { createSessionVerifier, randomSessionToken } from '../../security-core/src/sessions.mjs';
import { verifyPassword } from '../../../netlify/terminal/auth.mjs';
import { hash, mac, equal, fields, reject, ROLES, privileged } from './common.mjs';
const cookieName = 'korvnt_terminal_local',
  life = 8 * 60 * 60 * 1000;
const cookie = (value, age) =>
  cookieName + '=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + age;
const fail = () => reject(401, 'LOGIN_FAILED', 'Check your sign-in details and authentication code.');
export function identity(store, now) {
  const verify = createSessionVerifier({
    now,
    cookieName,
    lookupSession: (key, time) => {
      const r = store.get(
        'SELECT s.*,p.disabled FROM sessions s JOIN principals p ON p.id=s.subject WHERE s.hash=?',
        key,
      );
      if (!r || r.disabled) return null;
      return {
        subjectId: r.subject,
        roles: [],
        createdAt: r.created,
        expiresAt: r.expires,
        mfaVerifiedAt: r.mfa,
        revokedAt: r.revoked,
      };
    },
  });
  function csrf(session) {
    return mac(store.config.secret, 'csrf|' + session.sessionHash);
  }
  function orgs(session) {
    return store.grants(session.id, now(), session.mfaVerifiedAt);
  }
  function summary(session) {
    const row = store.get('SELECT profile FROM principals WHERE id=? AND disabled=0', session.id);
    if (!row) fail();
    const p = store.open('identity', 'principal', session.id, row.profile);
    return {
      authenticated: true,
      user: { id: p.id, name: p.name },
      csrfToken: csrf(session),
      organizations: orgs(session),
    };
  }
  async function login(b, client) {
    fields(b, ['email', 'password', 'code']);
    if (
      typeof b.email !== 'string' ||
      b.email.length > 160 ||
      typeof b.password !== 'string' ||
      b.password.length > 256
    )
      fail();
    const email = b.email.trim().toLowerCase(),
      lookup = mac(store.config.secret, email),
      begin = now();
    store.limit('login-ip', client, begin, 35, 15 * 60000);
    store.limit('login-account', lookup, begin, 12, 15 * 60000);
    const row = store.get('SELECT * FROM principals WHERE lookup=?', lookup);
    if (!(await verifyPassword(b.password, row?.password)) || !row || row.disabled) fail();
    const p = store.open('identity', 'principal', row.id, row.profile);
    const raw = randomSessionToken(),
      key = hash(raw),
      created = now();
    return store.transaction(() => {
      const fresh = store.get('SELECT * FROM principals WHERE id=?', row.id);
      if (!fresh || fresh.disabled || fresh.password !== row.password || fresh.profile !== row.profile)
        fail();
      const available = store.grants(row.id, created, created);
      if (!available.length) fail();
      const needs = available.some((o) => privileged(o.role)) || !!p.totpSecret;
      let mfa = null;
      if (needs) {
        if (!p.totpSecret || typeof b.code !== 'string' || !/^\d{6}$/.test(b.code)) fail();
        const totp = new TOTP({ secret: p.totpSecret, period: 30, digits: 6, algorithm: 'SHA1' });
        const delta = totp.validate({ token: b.code, timestamp: created, window: 1 });
        if (delta === null) fail();
        const step = Math.floor(created / 30000) + delta;
        if (step <= fresh.totp_step) fail();
        store.sql('UPDATE principals SET totp_step=? WHERE id=?', step, row.id);
        mfa = created;
      }
      store.sql('DELETE FROM sessions WHERE expires<=? OR revoked IS NOT NULL', created);
      store.sql('INSERT INTO sessions VALUES(?,?,?,?,?,NULL)', key, row.id, created, created + life, mfa);
      const session = { id: row.id, sessionHash: key, mfaVerifiedAt: mfa };
      return { body: summary(session), cookie: cookie(raw, life / 1000) };
    });
  }
  const checkCsrf = (req, session) => {
    if (!equal(req.headers.get('x-csrf-token'), csrf(session)))
      reject(403, 'CSRF', 'Refresh your session before retrying.');
  };
  function logout(session) {
    store.sql('UPDATE sessions SET revoked=? WHERE hash=?', now(), session.sessionHash);
    return { body: { authenticated: false, organizations: [] }, cookie: cookie('', 0) };
  }
  return { verify, orgs, summary, login, checkCsrf, logout };
}
