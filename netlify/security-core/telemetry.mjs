import { createSupabaseStore } from '../terminal/store.mjs';

const EVENTS = new Set(['request_allowed', 'request_denied', 'dependency_unavailable', 'internal_error']);
const REASONS = new Set(['AUTHORIZED', 'AUTH_REQUIRED', 'AUTH_UNAVAILABLE', 'FORBIDDEN', 'MFA_REQUIRED', 'INVALID_ORIGIN', 'CSRF_FAILED', 'METHOD_NOT_ALLOWED', 'INVALID_BODY', 'BODY_TOO_LARGE', 'UNSUPPORTED_MEDIA_TYPE', 'RATE_LIMITED', 'RATE_LIMIT_UNAVAILABLE', 'AUDIT_UNAVAILABLE', 'CLIENT_CONTEXT_REQUIRED', 'NOT_FOUND', 'UNAVAILABLE']);
const FIELDS = new Set(['version', 'timestamp', 'event', 'decision', 'routeId', 'status', 'reason', 'requestId', 'subjectId', 'clientId', 'durationMs']);
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/.test(value);
export function operationsMirrorEnabled(env){
  if(env.KORVNT_OPERATIONS_ENABLED!=='true')return false;
  if(env.CONTEXT)return env.CONTEXT==='production';
  // CONTEXT is a build variable, not a guaranteed Functions runtime variable.
  // The activation value is scoped to Production in Netlify configuration.
  return env.SITE_ID==='648e5822-88a6-42a2-8e0e-7d92799a9dc6'
    &&['https://nortivo.no','https://www.nortivo.no','https://vermillion-mousse-5e3749.netlify.app'].includes(env.URL);
}

// The input is the JSON produced by createAuditLogger, after HMAC pseudonymization.
// Reject unexpected metadata instead of forwarding arbitrary request information.
export function sanitizedAuditRecord(line) {
  if (typeof line !== 'string' || Buffer.byteLength(line) > 4096) throw Error('INVALID_AUDIT_RECORD');
  const record = JSON.parse(line);
  if (!record || typeof record !== 'object' || Array.isArray(record) || Object.keys(record).some(key => !FIELDS.has(key))
    || record.version !== 1 || !EVENTS.has(record.event) || !['allow', 'deny'].includes(record.decision)
    || !identifier(record.routeId) || !Number.isInteger(record.status) || record.status < 100 || record.status > 599
    || typeof record.timestamp !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(record.timestamp)
    || !Number.isSafeInteger(Date.parse(record.timestamp)) || new Date(record.timestamp).toISOString() !== record.timestamp
    || (record.event === 'request_allowed') !== (record.decision === 'allow')
    || (record.decision === 'allow' ? record.status >= 400 : record.status < 400)
    || (record.reason !== undefined && !REASONS.has(record.reason))
    || (record.requestId !== undefined && !identifier(record.requestId))
    || ['subjectId', 'clientId'].some(key => record[key] !== undefined && (typeof record[key] !== 'string' || !/^[a-f0-9]{64}$/.test(record[key])))
    || (record.durationMs !== undefined && (!Number.isInteger(record.durationMs) || record.durationMs < 0 || record.durationMs > 86_400_000))) throw Error('INVALID_AUDIT_RECORD');
  return Object.freeze(record);
}

async function hostedOperations({ env, store, now, signal }) {
  // Dynamic import also keeps admin authentication independent from terminal startup.
  const { createHostedOperations } = await import('../korvnt-terminal/hosted.mjs');
  const remote = store || createSupabaseStore(env, (url, options = {}) => fetch(url, {
    ...options, signal: options.signal ? AbortSignal.any([options.signal, signal]) : signal,
  }));
  return createHostedOperations({ env, store: remote, now });
}

/** Mirrors sanitized application audits. Durable sampling and deduplication are
 * enforced by hosted ingestion, across instances. These are application decisions,
 * not evidence that a perimeter firewall blocked a confirmed attack. */
export function createOperationsAuditSink({ env = process.env, business = 'nortivo', store, now = Date.now,
  consoleSink = line => console.info(line), failureSink = line => console.warn(line),
  successSink = line => console.info(line), operationsFactory = hostedOperations, timeoutMs = 1250 } = {}) {
  if (!['nortivo', 'korvnt'].includes(business) || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 4000) throw Error('INVALID_TELEMETRY_CONFIGURATION');
  const report = (reason, routeId) => {
    try {
      const result = failureSink(JSON.stringify({ version: 1, event: 'operations_telemetry_unavailable', business, reason, ...(routeId ? { routeId } : {}) }));
      if (result && typeof result.then === 'function') Promise.resolve(result).catch(() => {});
    } catch { /* Added telemetry never changes the protected operation. */ }
  };
  return async line => {
    // Keep the original sink and its error policy. Only the added mirror is isolated.
    await consoleSink(line);
    if (!operationsMirrorEnabled(env)) return;
    let record;
    try { record = sanitizedAuditRecord(line); } catch { report('INVALID_AUDIT_RECORD'); return; }
    // The operations terminal authenticates with a dedicated console sink as well.
    // Exclusion here prevents a future default-sink change creating an audit loop.
    if (record.routeId.startsWith('korvnt-terminal-')) return;
    const controller = new AbortController();
    let timer;
    try {
      await Promise.race([
        Promise.resolve().then(async () => {
          const operations = await operationsFactory({ env, store, now, signal: controller.signal });
          if (controller.signal.aborted) throw Error('TELEMETRY_TIMEOUT');
          const receipt = await operations.ingestSecurityAudit(record, { business });
          if (receipt?.sampled === false && typeof receipt.eventId === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(receipt.eventId)) {
            try { await successSink(JSON.stringify({version:1,event:'operations_telemetry_recorded',business,eventId:receipt.eventId,duplicate:receipt.duplicate === true})); }
            catch { /* The durable receipt already confirmed the observation. */ }
          }
        }),
        new Promise((_, reject) => {
          timer = setTimeout(() => { controller.abort(); reject(Error('TELEMETRY_TIMEOUT')); }, timeoutMs);
        }),
      ]);
    } catch { report(controller.signal.aborted ? 'INGESTION_TIMEOUT' : 'INGESTION_FAILED', record.routeId); }
    finally { clearTimeout(timer); controller.abort(); }
  };
}
