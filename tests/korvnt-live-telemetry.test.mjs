import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuditLogger } from '../services/security-core/src/audit.mjs';
import { createOperationsAuditSink, sanitizedAuditRecord, operationsMirrorEnabled } from '../netlify/security-core/telemetry.mjs';
import { createKorvntMonitor, config } from '../netlify/functions/korvnt-monitor.mjs';

const time = Date.parse('2026-11-22T19:30:00.000Z');
const now = () => time;
const env = { CONTEXT: 'production', KORVNT_OPERATIONS_ENABLED: 'true' };
const key = 'synthetic-audit-key-with-at-least-thirty-two-bytes';
const input = { event: 'request_denied', decision: 'deny', routeId: 'workflow-request', status: 403, reason: 'CSRF_FAILED', requestId: 'synthetic-request-1', subjectId: 'private-person@example.invalid', clientId: '203.0.113.8' };

test('Functions runtime without build-only CONTEXT uses the production-scoped flag and fixed project binding',()=>{
  const runtime={KORVNT_OPERATIONS_ENABLED:'true',SITE_ID:'648e5822-88a6-42a2-8e0e-7d92799a9dc6',URL:'https://nortivo.no'};
  assert.equal(operationsMirrorEnabled(runtime),true);
  assert.equal(operationsMirrorEnabled({...runtime,KORVNT_OPERATIONS_ENABLED:'false'}),false);
  assert.equal(operationsMirrorEnabled({...runtime,CONTEXT:'deploy-preview'}),false);
  assert.equal(operationsMirrorEnabled({...runtime,SITE_ID:'foreign'}),false);
  assert.equal(operationsMirrorEnabled({...runtime,URL:'https://untrusted.invalid'}),false);
  assert.equal(operationsMirrorEnabled({KORVNT_OPERATIONS_ENABLED:'true'}),false);
});

test('real audit output is delivered only after sanitization, with business selected by the factory', async () => {
  const delivered = [], lines = [], failures = [];
  for (const business of ['nortivo', 'korvnt']) {
    const sink = createOperationsAuditSink({ env, business, now, consoleSink: line => lines.push(line), failureSink: line => failures.push(line), operationsFactory: async () => ({
      ingestSecurityAudit: async (record, options) => { delivered.push({ record, options }); return { eventId: 'stored-record', duplicate: false }; },
    }) });
    const record = await createAuditLogger({ sink, key, now })({ ...input, body: { password: 'never-export-this' }, rawUrl: 'https://private.invalid/secret?token=secret' });
    assert.deepEqual(delivered.at(-1), { record, options: { business } });
    assert.match(record.subjectId, /^[a-f0-9]{64}$/);
    assert.match(record.clientId, /^[a-f0-9]{64}$/);
    assert.deepEqual(sanitizedAuditRecord(lines.at(-1)), record);
  }
  assert.equal(lines.length, 2);
  assert.equal(failures.length, 0);
  assert.doesNotMatch(JSON.stringify(delivered), /private-person|203\.0\.113\.8|never-export|private\.invalid|password|rawUrl/);
});

test('unexpected fields and raw identifiers never reach hosted ingestion', async () => {
  let calls = 0;
  const failures = [];
  const sink = createOperationsAuditSink({ env, consoleSink() {}, failureSink: line => failures.push(JSON.parse(line)), operationsFactory: () => { calls++; throw Error('not-reached'); } });
  const sanitized = await createAuditLogger({ sink() {}, key, now })(input);
  for (const patch of [{ business: 'korvnt' }, { body: 'private-body' }, { clientId: '203.0.113.9' }, { subjectId: 'raw-id' }, { timestamp: '2026-02-30T00:00:00.000Z' }, { requestId: '/private/path?secret=1' }, { reason: 'private-error-message' }]) {
    await sink(JSON.stringify({ ...sanitized, ...patch }));
  }
  assert.equal(calls, 0);
  assert.equal(failures.length, 7);
  assert.ok(failures.every(item => item.reason === 'INVALID_AUDIT_RECORD'));
  assert.doesNotMatch(JSON.stringify(failures), /private-body|203\.0|raw-id|private-error|secret=1/);
});

test('only enabled production mirrors audits; terminal authorization cannot recursively mirror itself', async () => {
  let calls = 0, originals = 0;
  const factory = () => { calls++; return { ingestSecurityAudit: async () => {} }; };
  for (const settings of [{}, { CONTEXT: 'production' }, { CONTEXT: 'deploy-preview', KORVNT_OPERATIONS_ENABLED: 'true' }, { CONTEXT: 'production', KORVNT_OPERATIONS_ENABLED: 'false' }]) {
    const sink = createOperationsAuditSink({ env: settings, consoleSink: () => originals++, operationsFactory: factory });
    await createAuditLogger({ sink, key, now })(input);
  }
  const sink = createOperationsAuditSink({ env, consoleSink: () => originals++, operationsFactory: factory });
  await createAuditLogger({ sink, key, now })({ ...input, routeId: 'korvnt-terminal-observations' });
  assert.equal(calls, 0);
  assert.equal(originals, 5);
});

test('added telemetry failures are isolated and contain no exception details; original sink failures still fail closed', async () => {
  const originals = [], failures = [];
  const sink = createOperationsAuditSink({ env, consoleSink: line => originals.push(line), failureSink: line => failures.push(JSON.parse(line)), operationsFactory: async () => ({ ingestSecurityAudit: async () => { throw Error('secret-token private-database-url'); } }) });
  const emitted = await createAuditLogger({ sink, key, now })(input);
  assert.equal(emitted.status, 403);
  assert.equal(originals.length, 1);
  assert.deepEqual(failures, [{ version: 1, event: 'operations_telemetry_unavailable', business: 'nortivo', reason: 'INGESTION_FAILED', routeId: 'workflow-request' }]);
  const broken = createOperationsAuditSink({ env, consoleSink() { throw Error('original-sink-failed'); }, operationsFactory() { assert.fail('Original sink must run first.'); } });
  await assert.rejects(createAuditLogger({ sink: broken, key, now })(input), { code: 'AUDIT_UNAVAILABLE' });
});

test('a hung ingestion is bounded and cancels its upstream signal without changing the audit result', async () => {
  const failures = [];
  let signal;
  const sink = createOperationsAuditSink({ env, timeoutMs: 25, consoleSink() {}, failureSink: line => failures.push(JSON.parse(line)), operationsFactory: async options => {
    signal = options.signal;
    return { ingestSecurityAudit: () => new Promise(() => {}) };
  } });
  const started = Date.now();
  assert.equal((await createAuditLogger({ sink, key, now })(input)).decision, 'deny');
  assert.ok(Date.now() - started < 1000);
  assert.equal(signal.aborted, true);
  assert.equal(failures[0].reason, 'INGESTION_TIMEOUT');
});

test('scheduled observer has a native ten-minute schedule and accepts no user-selected hosts or business', async () => {
  assert.equal(config.schedule, '*/10 * * * *');
  assert.equal(config.path, undefined);
  let factoryOptions, observationArguments;
  const monitor = createKorvntMonitor({ env, operationsFactory: async options => {
    factoryOptions = options;
    return { observeOwnedWebsites: async (...args) => { observationArguments = args; return { checked: 3, results: [] }; } };
  } });
  const malicious = new Proxy({}, { get() { assert.fail('The monitor must never inspect request data.'); } });
  assert.equal(await monitor(malicious, { host: 'https://untrusted.invalid', business: 'foreign' }), undefined);
  assert.deepEqual(factoryOptions, { env });
  assert.deepEqual(observationArguments, []);
  let disabledCalls = 0;
  await createKorvntMonitor({ env: {}, operationsFactory() { disabledCalls++; } })(malicious);
  assert.equal(disabledCalls, 0);
});

test('scheduled failures produce a generic diagnostic without exposing private upstream messages', async t => {
  const lines = [];
  t.mock.method(console, 'warn', line => lines.push(line));
  const monitor = createKorvntMonitor({ env, operationsFactory() { throw Error('secret-service-role private-upstream-url'); } });
  await assert.rejects(monitor(), /Owned website observation did not complete/);
  assert.deepEqual(JSON.parse(lines[0]), { version: 1, event: 'operations_monitor_unavailable', reason: 'OBSERVATION_FAILED' });
  assert.doesNotMatch(lines.join(''), /secret-service|private-upstream/);
});

test('monitor completion exposes only fixed-host outcomes and confirmed storage, never upstream details',async()=>{
  const lines=[];
  const monitor=createKorvntMonitor({env,successSink:line=>lines.push(line),operationsFactory:async()=>({observeOwnedWebsites:async()=>({results:[
    {hostname:'nortivo.no',status:'observed',stored:true,privateValue:'do-not-log'},
    {hostname:'korvnt.no',status:'failed',stored:true,error:'private-upstream-message'},
    {hostname:'untrusted.invalid',status:'observed',stored:true},
  ]})})});
  await monitor();const result=JSON.parse(lines[0]);
  assert.equal(result.event,'operations_monitor_completed');assert.equal(result.checked,2);
  assert.deepEqual(result.hosts,[{hostname:'nortivo.no',status:'observed',stored:true},{hostname:'korvnt.no',status:'failed',stored:true}]);
  assert.doesNotMatch(lines[0],/do-not-log|private-upstream|untrusted/);
});

test('telemetry reports only a confirmed durable receipt without logging the source payload',async()=>{
  const records=[];
  const sink=createOperationsAuditSink({env,consoleSink(){},successSink:line=>records.push(JSON.parse(line)),operationsFactory:async()=>({
    ingestSecurityAudit:async()=>({eventId:'evt-live-123',sampled:false,duplicate:false,privateValue:'not-in-logs'}),
  })});
  const audit=createAuditLogger({sink,key,now});await audit(input);
  assert.deepEqual(records,[{version:1,event:'operations_telemetry_recorded',business:'nortivo',eventId:'evt-live-123',duplicate:false}]);
});
