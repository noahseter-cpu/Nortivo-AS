import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { handler as access } from '../netlify/functions/ticket-access.mjs';
import { handler as tickets } from '../netlify/functions/tickets.mjs';
import { handler as defaultAdminTickets, createHandler as createAdminTickets } from '../netlify/functions/admin-tickets.mjs';
import { handler as adminLogin } from '../netlify/functions/admin-login.mjs';
import { handler as defaultReply, createHandler as createReply } from '../netlify/functions/reply-ticket.mjs';
import { createCoreAdminFixture } from './helpers/core-admin.mjs';
const adminFixture = await createCoreAdminFixture();
test.after(() => adminFixture.close());
const adminTickets = createAdminTickets({authorizeAdmin: adminFixture.authorizeAdmin});
const reply = createReply({authorizeAdmin: adminFixture.authorizeAdmin});
import { createAdminSession } from '../netlify/functions/_utils.mjs';
import { LINK_TTL, SESSION_TTL, TICKET_COOKIE, consumeRateLimit, issueToken, rateLimit, readToken, signaturesEqual, siteOrigin, sameOrigin, ticketCookie } from '../netlify/functions/_ticket-security.mjs';

// Dummy configuration only. Every fetch is intercepted; no production services are used.
Object.assign(process.env, {
  ADMIN_SESSION_SECRET: 'synthetic-test-session-secret-at-least-32-characters', ADMIN_PASSWORD: 'synthetic-password',
  SUPABASE_URL: 'https://database.invalid', SUPABASE_SERVICE_ROLE_KEY: 'synthetic-key', RESEND_API_KEY: 'synthetic-resend',
  SUPPORT_FROM_EMAIL: 'Support <support@example.invalid>', URL: 'https://nortivo.no', CONTEXT: 'production',
});
delete process.env.DEPLOY_PRIME_URL;
delete process.env.DEPLOY_URL;
delete process.env.NETLIFY_DEV;
delete process.env.ADMIN_NOTIFICATION_EMAIL;

const identity = { ticketNumber: 'NT-2026-ABC234', email: 'synthetic@example.invalid' };
const syntheticTicket = { id: 'test-ticket-id', ticket_number: identity.ticketNumber, email: identity.email, name: 'Synthetic user', subject: 'Synthetic subject', message: 'Synthetic private message', status: 'open' };
let requestCounter = 0;
const event = (body, { httpMethod = 'POST', ...overrides } = {}) => ({ httpMethod, rawUrl: 'https://nortivo.no/.netlify/functions/ticket-access',
  headers: { origin: 'https://nortivo.no', 'content-type': 'application/json', 'x-forwarded-proto': 'https', 'x-nf-client-connection-ip': `test-${++requestCounter}` },
  ...(['GET', 'HEAD'].includes(httpMethod) ? {} : { body: JSON.stringify(body) }), ...overrides });
const data = response => JSON.parse(response.body);
const response = value => ({ ok: true, status: 200, text: async () => JSON.stringify(value), json: async () => value });
const cookieHeader = value => value.split(';')[0];
let rateCounters;
const isRateRpc = url => String(url).includes('/rest/v1/rpc/terminal_consume_limit');
const serviceCalls = () => globalThis.fetch.mock.calls.filter(call => !isRateRpc(call.arguments[0]));
function mockFetch(t, implementation) {
  return t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    if (!isRateRpc(url)) return implementation(url, options);
    const {p_key:key,p_limit:limit,p_window_ms:windowMs,p_now:now} = JSON.parse(options.body);
    let bucket = rateCounters.get(key);
    if (!bucket || bucket.until <= now) { bucket = {count:0,until:now+windowMs}; rateCounters.set(key,bucket); }
    bucket.count++;
    return response({allowed:bucket.count<=limit,retryAfterMs:bucket.count<=limit?0:bucket.until-now});
  });
}

beforeEach(t => {
  rateCounters = new Map();
  mockFetch(t, async () => { throw new Error('Unexpected external call blocked by test.'); });
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'info', () => {});
});

test('tokens expire exactly at their boundary and use independent purposes', () => {
  const now = 1_000_000;
  for (const [purpose, ttl] of [['email-proof', LINK_TTL], ['ticket-session', SESSION_TTL]]) {
    const token = issueToken(purpose, identity, now);
    assert.equal(readToken(token, purpose, now + ttl - 1).email, identity.email);
    assert.equal(readToken(token, purpose, now + ttl), null);
    assert.equal(readToken(token, purpose, now - 1), null);
    assert.equal(readToken(token, purpose === 'email-proof' ? 'ticket-session' : 'email-proof', now), null);
    assert.ok(!token.includes(identity.email));
    assert.ok(!token.includes(Buffer.from(identity.email).toString('base64url')));
  }
});

test('signatures reject same-length tampering, malformed lengths and noncanonical encodings', () => {
  const signature = crypto.createHmac('sha256', 'synthetic').update('payload').digest('base64url');
  assert.equal(signaturesEqual(signature, signature), true);
  const changed = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);
  assert.equal(signaturesEqual(changed, signature), false);
  assert.equal(signaturesEqual(signature.slice(1), signature), false);
  assert.equal(signaturesEqual('='.repeat(43), signature), false);
  const token = issueToken('email-proof', identity);
  const parts = token.split('.');
  parts[2] = (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1);
  assert.equal(readToken(parts.join('.'), 'email-proof'), null);
  assert.equal(readToken(`${token}.extra`, 'email-proof'), null);
});

test('customer tokens cannot authenticate as admin, and admin cookie cannot read a customer ticket', async () => {
  const token = issueToken('ticket-session', identity);
  const deniedAdmin = await defaultAdminTickets(event({}, {httpMethod:'GET',headers:{cookie:`nortivo_admin=${token}`}}));
  assert.equal(deniedAdmin.statusCode,401);
  const result = await tickets(event({}, { httpMethod: 'GET', queryStringParameters: identity, headers: adminFixture.headers() }));
  assert.equal(result.statusCode, 401);
  assert.equal(serviceCalls().length, 0);
});

test('unauthenticated and wrong-ticket lookups never reach storage', async () => {
  const validCookie = cookieHeader(ticketCookie(identity));
  for (const headers of [{}, { cookie: `${TICKET_COOKIE}=bad` }, { cookie: cookieHeader(ticketCookie({ ...identity, ticketNumber: 'NT-2026-ZZZ999' })) }, { cookie: cookieHeader(ticketCookie({ ...identity, email: 'different@example.invalid' })) }, { cookie: `${validCookie}; ${validCookie}` }]) {
    const result = await tickets(event({}, { httpMethod: 'GET', headers, queryStringParameters: identity }));
    assert.equal(result.statusCode, 401);
    assert.equal(data(result).code, 'ACCESS_REQUIRED');
  }
  assert.equal(globalThis.fetch.mock.calls.length, 0);
});

test('valid request emails a safe fragment link, verifies and reads only the matching ticket', async t => {
  const mails = [];
  mockFetch(t, async (url, options = {}) => {
    if (url === 'https://api.resend.com/emails') { mails.push(JSON.parse(options.body)); return response({ id: 'synthetic-email-id' }); }
    assert.ok(url.startsWith('https://database.invalid/rest/v1/'));
    if (url.includes('ticket_replies?')) return response([{ body: 'Synthetic private reply' }]);
    return response([syntheticTicket]);
  });
  const result = await access(event({ action: 'request', ...identity, language: 'nb' }));
  assert.equal(result.statusCode, 202);
  assert.equal(mails.length, 1);
  assert.deepEqual(mails[0].to, [identity.email]);
  const link = mails[0].text.match(/https:\/\/\S+/)[0];
  assert.equal(new URL(link).origin, 'https://nortivo.no');
  assert.equal(new URL(link).pathname, '/nb/support/');
  assert.equal(new URL(link).search, '');
  assert.ok(!link.includes(identity.email));
  assert.ok(!mails[0].text.includes(syntheticTicket.message));
  assert.match(mails[0].subject, /Bekreft tilgang/);
  const token = decodeURIComponent(new URL(link).hash.slice('#access='.length));
  const verified = await access(event({ action: 'verify', token }));
  assert.equal(verified.statusCode, 200);
  assert.deepEqual(data(verified), { ok: true, ...identity });
  assert.match(verified.headers['Set-Cookie'], /HttpOnly; Secure; SameSite=Strict; Max-Age=1800/);
  const cookie = cookieHeader(verified.headers['Set-Cookie']);
  for (const params of [identity, { ticket: identity.ticketNumber, email: identity.email }, { ticketNumber: identity.ticketNumber }]) {
    const lookup = await tickets(event({}, { httpMethod: 'GET', queryStringParameters: params, headers: { cookie } }));
    assert.equal(lookup.statusCode, 200);
    assert.equal(data(lookup).ticket.message, syntheticTicket.message);
    assert.equal(data(lookup).replies[0].body, 'Synthetic private reply');
    assert.equal(lookup.headers['Cache-Control'], 'no-store');
  }
});

test('missing ticket, throttling and service failure return the same neutral request response', async t => {
  const details = { ticketNumber: 'NT-2026-MISS99', email: 'missing@example.invalid' };
  mockFetch(t, async () => response([]));
  const first = await access(event({ action: 'request', ...details }));
  assert.equal(first.statusCode, 202);
  mockFetch(t, async () => { throw new Error('Synthetic secret must not leak.'); });
  const second = await access(event({ action: 'request', ...details }));
  const third = await access(event({ action: 'request', ...details }));
  const callsBefore = serviceCalls().length;
  const fourth = await access(event({ action: 'request', ...details }));
  assert.equal(serviceCalls().length, callsBefore);
  for (const current of [second, third, fourth]) { assert.equal(current.statusCode, 202); assert.equal(current.body, first.body); }
});

test('email delivery failure remains neutral and does not expose service response', async t => {
  mockFetch(t, async url => url === 'https://api.resend.com/emails'
    ? { ok: false, status: 500, text: async () => 'PRIVATE_PROVIDER_SECRET' } : response([syntheticTicket]));
  const result = await access(event({ action: 'request', ticketNumber: identity.ticketNumber, email: 'delivery@example.invalid' }));
  assert.equal(result.statusCode, 202);
  assert.ok(!result.body.includes('PRIVATE_PROVIDER_SECRET'));
  assert.ok(console.error.mock.calls.every(call => !JSON.stringify(call.arguments).includes('PRIVATE_PROVIDER_SECRET')));
});

test('verification rejects altered, expired, wrong-purpose and absent tokens without storage', async () => {
  for (const token of [undefined, 'invalid', issueToken('email-proof', identity, Date.now() - LINK_TTL - 1), issueToken('ticket-session', identity)]) {
    const result = await access(event({ action: 'verify', token, language: 'nb' }));
    assert.equal(result.statusCode, 401);
    assert.equal(data(result).code, 'INVALID_ACCESS');
    assert.ok(!result.headers['Set-Cookie']);
  }
  assert.equal(globalThis.fetch.mock.calls.length, 0);
});

test('same-origin checks reject cross-origin, absent origin on POST and unconfigured hosts', async () => {
  for (const overrides of [
    { headers: { origin: 'https://attacker.invalid' } },
    { headers: {} },
    { headers: { origin: 'https://nortivo.no', 'sec-fetch-site': 'cross-site' } },
    { rawUrl: 'https://attacker.invalid/.netlify/functions/ticket-access' },
    { headers: { origin: 'null' } },
  ]) {
    const result = await access(event({ action: 'verify', token: issueToken('email-proof', identity) }, overrides));
    assert.equal(result.statusCode, 403);
    assert.ok(!result.headers['Set-Cookie']);
  }
  assert.equal(sameOrigin(event({}, { headers: { referer: 'https://nortivo.no/support/' } }), { required: true }), true);
});

test('site links use allowlisted deployment origins and ignore hostile forwarded host headers', t => {
  assert.equal(siteOrigin(event({}, { rawUrl: 'https://attacker.invalid/path', headers: { host: 'attacker.invalid', 'x-forwarded-host': 'attacker.invalid' } })), 'https://nortivo.no');
  process.env.DEPLOY_PRIME_URL = 'https://deploy-preview-9--nortivo.netlify.app';
  t.after(() => { delete process.env.DEPLOY_PRIME_URL; });
  const preview = event({}, { rawUrl: `${process.env.DEPLOY_PRIME_URL}/.netlify/functions/ticket-access`, headers: { origin: process.env.DEPLOY_PRIME_URL } });
  assert.equal(siteOrigin(preview), process.env.DEPLOY_PRIME_URL);
  assert.equal(sameOrigin(preview, { required: true }), true);
  assert.equal(sameOrigin({ ...preview, headers: { origin: 'https://nortivo.no' } }, { required: true }), false);
});

test('isolated legacy limiter helpers count attempts and reset after their windows', () => {
  const key = crypto.randomUUID();
  assert.equal(consumeRateLimit('test', key, 2, 1000, 100), true);
  assert.equal(consumeRateLimit('test', key, 2, 1000, 101), true);
  assert.equal(consumeRateLimit('test', key, 2, 1000, 102), false);
  assert.equal(consumeRateLimit('test', key, 2, 1000, 1100), true);
});

test('repeated verification is throttled by Netlify IP regardless of spoofed forwarded IP', async () => {
  const request = event({ action: 'verify', token: issueToken('email-proof', identity) });
  for (let index = 0; index < 20; index++) {
    request.headers['x-forwarded-for'] = `spoofed-${index}`;
    assert.equal((await access(request)).statusCode, 200);
  }
  const limited = await access(request);
  assert.equal(limited.statusCode, 429);
  assert.equal(limited.headers['Retry-After'], '900');
});

test('isolated legacy limiter helper prevents blocked IP from exhausting capacity', () => {
  const blocked = event({});
  const namespace = `capacity-${crypto.randomUUID()}`;
  assert.equal(rateLimit(blocked, namespace, { ipLimit: 1, email: 'first@example.invalid' }), true);
  for (let index = 0; index < 5100; index++) {
    assert.equal(rateLimit(blocked, namespace, { ipLimit: 1, email: `attempt-${index}@example.invalid` }), false);
  }
  assert.equal(rateLimit(event({}), namespace, { ipLimit: 1, email: 'new-user@example.invalid' }), true);
});

test('malformed JSON, oversized body and invalid identities fail before any services', async () => {
  for (const body of ['{', 'null', '[]', 'x'.repeat(20001)]) {
    const result = await access(event({}, { body }));
    assert.equal(result.statusCode, 400);
    assert.equal(data(result).code, 'BAD_REQUEST');
  }
  const wrongType = event({ action: 'request', ...identity });
  wrongType.headers['content-type'] = 'text/plain';
  assert.equal((await access(wrongType)).statusCode, 415);
  for (const details of [{ ticketNumber: 'bad', email: identity.email }, { ticketNumber: identity.ticketNumber, email: 'bad' }]) {
    assert.equal((await access(event({ action: 'request', ...details }))).statusCode, 400);
  }
  assert.equal(globalThis.fetch.mock.calls.length, 0);
});

test('new ticket uses the additive command schema, sends selected language and grants no private session', async t => {
  const calls = [];
  mockFetch(t, async (url, options) => {
    calls.push({ url, options });
    if (url === 'https://api.resend.com/emails') return response({ id: 'synthetic-mail' });
    const saved = JSON.parse(options.body);
    if (options.method === 'PATCH') { assert.deepEqual(Object.keys(saved), ['confirmation_sent']); return response(null); }
    assert.deepEqual(Object.keys(saved).sort(), ['email', 'message', 'name', 'subject', 'submission_fingerprint', 'submission_key', 'ticket_number']);
    assert.match(saved.submission_key, /^[a-f0-9]{64}$/);
    assert.match(saved.subject, /^Kontakt:/);
    return response([{ ...saved, id: 'synthetic-id', status: 'open' }]);
  });
  const result = await tickets(event({ submissionId: crypto.randomUUID(), name: 'Synthetic', email: 'creation@example.invalid', subject: 'Kontakt: et spørsmål', message: 'Dette er en syntetisk test.', language: 'nb' }));
  assert.equal(result.statusCode, 201);
  assert.ok(!result.headers['Set-Cookie']);
  assert.equal(data(result).confirmationSent, true);
  assert.deepEqual(Object.keys(data(result).ticket).sort(), ['status', 'ticket_number']);
  const emailBody = JSON.parse(calls.find(call => call.url === 'https://api.resend.com/emails').options.body);
  assert.match(emailBody.text, /Vi har mottatt supportsaken/);
});

test('populated honeypot rejects without fake saved success, storage or email', async () => {
  const result = await tickets(event({ name: 'Synthetic', email: 'autofill@example.invalid', subject: 'Autofilled form', message: 'Synthetic complete message', company: 'autofilled.example', language: 'nb' }));
  assert.equal(result.statusCode, 400);
  assert.equal(data(result).code, 'INVALID_FIELDS');
  assert.equal(data(result).ticket, undefined);
  assert.equal(data(result).ok, undefined);
  assert.equal(data(result).confirmationSent, undefined);
  assert.equal(result.headers['Set-Cookie'], undefined);
  assert.equal(globalThis.fetch.mock.calls.length, 0);
});

test('saved ticket remains successful if confirmation email fails', async t => {
  mockFetch(t, async url => url === 'https://api.resend.com/emails' ? { ok: false, status: 500 } : response([syntheticTicket]));
  const result = await tickets(event({ submissionId: crypto.randomUUID(), name: 'Synthetic', email: 'saved@example.invalid', subject: 'Saved ticket', message: 'Synthetic complete message' }));
  assert.equal(result.statusCode, 201);
  assert.equal(data(result).confirmationSent, false);
});

test('database exceptions are caught and do not expose provider or configuration data', async t => {
  mockFetch(t, async () => { throw new Error('SECRET_DATABASE_KEY_AND_EMAIL'); });
  const result = await tickets(event({}, { httpMethod: 'GET', queryStringParameters: identity, headers: { cookie: cookieHeader(ticketCookie(identity)) } }));
  assert.equal(result.statusCode, 503);
  assert.equal(data(result).code, 'UNAVAILABLE');
  assert.ok(!result.body.includes('SECRET'));
});

test('current named MFA admin session authorizes server reads while legacy proofs fail', async t => {
  const denied = await adminTickets(event({}, { httpMethod: 'GET', headers: {} }));
  assert.equal(denied.statusCode, 401);
  const legacy = { origin:'https://nortivo.no', cookie: `nortivo_admin=${createAdminSession()}` };
  assert.equal((await defaultAdminTickets(event({}, {httpMethod:'GET',headers:legacy}))).statusCode,401);
  assert.equal((await defaultReply(event({id:'test-ticket-id',message:'Synthetic reply'},{headers:legacy}))).statusCode,401);
  assert.equal(globalThis.fetch.mock.calls.length, 0);
  mockFetch(t, async () => response([syntheticTicket]));
  const allowed = await adminTickets(event({}, { httpMethod: 'GET', headers: adminFixture.headers() }));
  assert.equal(allowed.statusCode, 200);
  assert.equal(data(allowed).tickets[0].id, syntheticTicket.id);
});

test('legacy shared-password login cannot issue an administrator session', async () => {
  const rejected = await adminFixture.security.login(event({ password: 'synthetic-password' }));
  assert.equal(rejected.statusCode, 400);
  assert.equal(rejected.headers['Set-Cookie'], undefined);
  assert.doesNotMatch(rejected.body, /synthetic-password/);
});

test('admin replies require admin proof and support Norwegian email after a durable save and claim', async t => {
  assert.equal((await reply(event({ id: 'test-ticket-id', message: 'Synthetic response' }))).statusCode, 401);
  const mails = [];
  mockFetch(t, async (url, options = {}) => {
    if (url === 'https://api.resend.com/emails') { mails.push(JSON.parse(options.body)); return response({ id: 'synthetic-email' }); }
    if (url.endsWith('/rpc/nortivo_prepare_ticket_reply')) {
      const command = JSON.parse(options.body);
      assert.equal(command.p_locale, 'nb');
      assert.equal(command.p_message, 'Et syntetisk svar.');
      assert.match(command.p_request_key, /^[a-f0-9]{64}$/);
      return response({ state: 'pending', ticket: syntheticTicket });
    }
    assert.equal(options.method, 'PATCH');
    return response([JSON.parse(options.body)]);
  });
  const request = event({ id: 'test-ticket-id', message: 'Et syntetisk svar.', language: 'nb' });
  request.headers = {...request.headers,...adminFixture.headers()};
  const result = await reply(request);
  assert.equal(result.statusCode, 200);
  assert.match(mails[0].text, /Saksnummer:/);
  assert.ok(mails[0].text.includes('https://nortivo.no/nb/support/#find'));
});

test('support rejects non-text and overlength requests before discarding any part of a customer message',async()=>{
  const valid={submissionId:crypto.randomUUID(),name:'Fixture',email:identity.email,subject:'New enquiry',message:'Please look into this request.'};
  for(const invalid of [{name:['fixture']},{name:'n'.repeat(81)},{subject:'t'.repeat(141)},{message:{}},{message:'m'.repeat(4001)}]){
    const result=await tickets(event({...valid,...invalid}));
    assert.equal(result.statusCode,400);
  }
  assert.equal(serviceCalls().length,0);
});

test('administrator replies reject a truncated message before contacting the mail or ticket service',async()=>{
  const request=event({id:syntheticTicket.id,message:'m'.repeat(4001)});
  request.headers={...request.headers,...adminFixture.headers()};
  const result=await reply(request);
  assert.equal(result.statusCode,400);
  assert.equal(serviceCalls().length,0);
});

test('support returns every older and newer reply in a stable order across bounded database pages',async t=>{
  const rows=Array.from({length:203},(_,i)=>({body:'Synthetic reply '+i,created_at:'2026-12-12T12:00:00Z'}));
  const pages=[];
  mockFetch(t,async url=>{
    if(!url.includes('ticket_replies?'))return response([syntheticTicket]);
    const params=new URL(url).searchParams;
    const start=Number(params.get('offset')),limit=Math.min(100,Number(params.get('limit')||100));
    pages.push({start,order:params.get('order')});
    return response(rows.slice(start,start+limit).map(row=>({...row,request_key:'hidden',delivery_state:'sending'})));
  });
  const result=await tickets(event({},{httpMethod:'GET',headers:{cookie:cookieHeader(ticketCookie(identity))},queryStringParameters:identity}));
  assert.equal(result.statusCode,200);
  assert.equal(data(result).replies.length,rows.length);
  assert.deepEqual(data(result).replies,rows);
  assert.deepEqual(pages.map(p=>p.start),[0,100,200]);
  assert.ok(pages.every(p=>p.order==='created_at.asc,id.asc'));
});

test('admin reply commands reserve one durable reply and never resend after ambiguous acknowledgements', async t => {
  const sql = name => readFile(new URL('../supabase/' + name, import.meta.url), 'utf8');
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
  await db.exec((await sql('schema.sql')).replace('create extension if not exists pgcrypto;', ''));
  const id = crypto.randomUUID();
  await db.query("insert into tickets (id,ticket_number,name,email,subject,message) values ($1,'fixture','Sam','sam@example.invalid','Question','Help')", [id]);
  await db.query("insert into ticket_replies (ticket_id,body) values ($1,'Historical')", [id]);
  const migration = await sql('legacy-ticket-replies.sql');
  await db.exec(migration);
  await db.exec(migration);
  const query = async (text, values = []) => (await db.query(text, values)).rows;
  assert.deepEqual(await query('select body,delivery_state from ticket_replies'), [{body:'Historical',delivery_state:null}]);
  for (const role of ['anon','authenticated','service_role']) {
    const [grants] = await query("select has_function_privilege($1, 'public.nortivo_prepare_ticket_reply(uuid,text,text,text)','execute') as allowed", [role]);
    assert.equal(grants.allowed, role === 'service_role');
  }

  let lose = '', calls = 0;
  const commands = [];
  mockFetch(t, async (url, options) => {
    const input = JSON.parse(options.body);
    if (url.endsWith('/rpc/nortivo_prepare_ticket_reply')) {
      commands.push(input);
      const [{result}] = await query('select public.nortivo_prepare_ticket_reply($1,$2,$3,$4) as result',
        [input.p_ticket_id, input.p_request_key, input.p_message, input.p_locale]);
      if (lose === 'save') throw Error('Lost save acknowledgement');
      return response(result);
    }
    if (url === 'https://api.resend.com/emails') {
      calls++;
      if (lose === 'receipt') throw Error('Lost email acknowledgement');
      return response(lose === 'invalid' ? {} : {id:'mock-email'});
    }
    const params = new URL(url).searchParams;
    assert.equal(options.method, 'PATCH');
    assert.equal(options.headers.Prefer, 'return=representation');
    assert.equal(params.get('select'), 'delivery_state');
    const rows = await query('update ticket_replies set delivery_state=$1 where ticket_id=$2 and request_key=$3 and delivery_state=$4 returning delivery_state',
      [input.delivery_state,...['ticket_id','request_key','delivery_state'].map(key=>params.get(key).slice(3))]);
    if (lose === input.delivery_state) throw Error('Lost state acknowledgement');
    return response(rows);
  });
  const submit = body => {
    const request = event({id,message:'Fixture response',...body});
    request.headers = {...request.headers, ...adminFixture.headers()};
    return reply(request);
  };
  const command = { requestId:crypto.randomUUID() };
  assert.equal((await submit({requestId:'invalid'})).statusCode, 400);
  assert.equal(commands.length, 0);
  assert.equal((await submit({id:crypto.randomUUID()})).statusCode, 404);
  await db.exec("alter table tickets add constraint test_reject_status check (status='open')");
  assert.equal((await submit(command)).statusCode, 503);
  assert.equal(calls, 0, 'no provider call before the complete save commits');
  assert.deepEqual(await query('select body from ticket_replies'), [{body:'Historical'}], 'ticket update rollback includes the reply');
  await db.exec('alter table tickets drop constraint test_reject_status');
  lose = 'save';
  assert.equal((await submit(command)).statusCode, 503);
  assert.equal(calls, 0);
  assert.equal((await query('select status from tickets'))[0].status, 'answered');
  await db.exec("update tickets set status='closed'");
  lose = '';
  const simultaneous = await Promise.all([submit(command), submit(command)]);
  assert.ok(simultaneous.some(result => data(result).delivery === 'accepted'));
  assert.equal(data(await submit(command)).delivery, 'accepted');
  assert.equal(calls, 1);
  assert.equal((await query('select status from tickets'))[0].status, 'closed');
  assert.equal((await query('select * from ticket_replies')).length, 2);
  for (const change of [{message:'Altered'}, {language:'nb'}]) {
    assert.equal((await submit({...command,...change})).statusCode, 409);
  }
  assert.equal(calls, 1);
  for (const [loss, expectedState, expectedSends] of [
    ['sending', 'sending', 0], ['receipt', 'unconfirmed', 1], ['invalid','unconfirmed',1], ['accepted', 'accepted', 1],
  ]) {
    const before = calls;
    const next = {requestId:crypto.randomUUID(), message:'Test ' + loss};
    lose = loss;
    const first = await submit(next);
    assert.equal(first.statusCode, 503);
    lose = '';
    const replay = data(await submit(next));
    if (expectedState === 'accepted') assert.equal(replay.delivery, 'accepted');
    else assert.equal(replay.code, 'DELIVERY_UNCONFIRMED');
    assert.equal(calls - before, expectedSends);
    assert.deepEqual(await query('select delivery_state from ticket_replies where body=$1',[next.message]), [{delivery_state:expectedState}]);
  }
  const before = calls;
  for (let i=0; i<2; i++) assert.equal(data(await submit({})).delivery, 'accepted');
  assert.equal(calls - before, 1, 'identical legacy commands collapse into a single send');
});
