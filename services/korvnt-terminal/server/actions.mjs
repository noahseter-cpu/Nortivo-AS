import { isIP } from 'node:net';
import {
  id,
  iso,
  str,
  fields,
  one,
  token,
  hash,
  canonical,
  requireCap,
  missing,
  invalid,
  reject,
  location,
  equal,
  instant,
  DAY,
} from './common.mjs';
import { hostname, proofPath, readWebsite } from './website.mjs';
import { moduleEnabled, project } from './workspace.mjs';
import { unconfiguredSource } from './datasets.mjs';
export function verification(asset) {
  return asset.challenge
    ? {
        method: 'https_file',
        path: proofPath,
        token: asset.challenge,
        instructions:
          'Publish this exact token at https://' +
          asset.hostname +
          proofPath +
          ' and allow that hostname in the local deployment configuration.',
      }
    : undefined;
}
function capacity(a) {
  if (a.length >= 300) reject(409, 'RECORD_LIMIT', 'This record has reached its local entry limit.');
}
function eventForIncident(store, org, inc) {
  str(inc, 1, 100);
  const idx = store.record(org, 'incidents', inc);
  if (idx) return store.need(org, 'events', idx.eventId);
  // Fixtures and older local observation records may predate the incident index.
  return store.list(org, 'events').items.find((e) => e.incidentId === inc) ?? missing();
}
function indexEvent(store, event) {
  store.put(event.orgId, 'events', event);
  store.put(event.orgId, 'incidents', { id: event.incidentId, eventId: event.id });
}
function unverifiedAsset(b, org, time) {
  fields(b, ['type', 'name', 'hostname', 'endpoint', 'segment', 'owner', 'location', 'requestId']);
  const type = one(b.type, ['website', 'network', 'api']),
    base = {
      id: id('asset'),
      orgId: org.id,
      type,
      name: str(b.name, 2, 100),
      owner: b.owner ? str(b.owner, 1, 100) : org.name,
      location: location(b.location),
      createdAt: iso(time),
      lastObservedAt: null,
      coverage: 'No observations',
      verificationState: 'unverified',
      integrationState: 'unconfigured',
      relatedAssetIds: [],
      findings: [],
    };
  if (type === 'website') {
    if (b.endpoint || b.segment) invalid();
    return { ...base, hostname: hostname(b.hostname), challenge: token() };
  }
  if (type === 'network') {
    if (b.hostname || b.endpoint) invalid();
    return { ...base, segment: str(b.segment, 1, 150) };
  }
  if (b.hostname || b.segment) invalid();
  let uri;
  try {
    uri = new URL(b.endpoint);
  } catch {
    invalid();
  }
  if (uri.protocol !== 'https:' || uri.username || uri.password || uri.search || uri.hash || uri.port)
    invalid();
  hostname(uri.hostname);
  return { ...base, endpoint: str(uri.href, 1, 280) };
}
export async function mutate({ store, org, actor, parts, b, now, recheck, transport = readWebsite }) {
  const [family, recordId, sub] = parts,
    scope = org.id;
  const cap = (c) => requireCap(org, c),
    audit = (action, target) => store.audit(scope, actor.id, action, target, now());
  const command = (fn, optional = false) => {
    if (optional && !b.requestId) return store.transaction(fn);
    return store.once(scope, actor.id, parts.join('/'), b.requestId, hash(JSON.stringify(canonical(b))), fn);
  };
  if (family === 'assets' && parts.length === 1) {
    cap('asset.write');
    return command(() => {
      const asset = unverifiedAsset(b, org, now());
      store.put(scope, 'assets', asset);
      audit('asset.added', asset.id);
      return {
        asset: project('assets', asset, org),
        ...(asset.challenge ? { verification: verification(asset) } : {}),
      };
    }, true);
  }
  if (family === 'assets' && parts.length === 3 && ['verify', 'check'].includes(sub)) {
    const required = sub === 'verify' ? 'asset.write' : 'asset.check';
    cap(required);
    fields(b, ['requestId']);
    if (b.requestId) {
      const prior = store.priorReceipt(
        scope,
        actor.id,
        parts.join('/'),
        b.requestId,
        hash(JSON.stringify(canonical(b))),
      );
      if (prior) return prior;
    }
    const asset = store.need(scope, 'assets', recordId);
    if (asset.type !== 'website')
      reject(409, 'SETUP_REQUIRED', 'This observation requires its configured event source.');
    if (sub === 'check' && asset.verificationState !== 'verified')
      reject(409, 'VERIFICATION_REQUIRED', 'Verify website ownership before checking it.');
    if (sub === 'verify' && asset.verificationState === 'verified')
      return { asset: project('assets', asset, org) };
    if (!store.config.websiteHosts?.includes(asset.hostname))
      reject(409, 'SETUP_REQUIRED', 'The local administrator must allow this owned hostname.');
    let result;
    try {
      result = await transport({
        hostname: asset.hostname,
        mode: sub === 'verify' ? 'proof' : 'check',
        allowHosts: store.config.websiteHosts,
      });
    } catch (error) {
      if (sub === 'check') {
        await recheck(required);
        store.transaction(() => {
          const current = store.need(scope, 'assets', recordId);
          current.lastCheck = { status: 'failed', at: iso(now()), reason: 'HTTPS observation unavailable' };
          store.put(scope, 'assets', current);
          audit('website.check_failed', recordId);
        });
      }
      throw error;
    }
    await recheck(required);
    return command(() => {
      const current = store.need(scope, 'assets', recordId);
      if (current.hostname !== asset.hostname) reject(409, 'ASSET_CHANGED', 'Reload the selected asset.');
      if (sub === 'verify') {
        if (
          current.verificationState !== 'verified' &&
          (result.status !== 200 || !equal(result.body.trim(), current.challenge))
        )
          reject(409, 'PROOF_MISSING', 'The ownership proof could not be verified.');
        delete current.challenge;
        current.verificationState = 'verified';
        current.integrationState = 'configured';
        audit('asset.verified', recordId);
      } else {
        if (current.verificationState !== 'verified')
          reject(409, 'VERIFICATION_REQUIRED', 'Verify website ownership.');
        const time = iso(now()),
          eid = id('evt'),
          sourceId = 'source-https';
        const event = {
          id: eid,
          orgId: scope,
          assetId: recordId,
          incidentId: id('INC'),
          sourceId,
          sourceRecordRef: eid,
          title: 'HTTPS website observation',
          type: 'website',
          observedAt: time,
          ingestedAt: time,
          outcome: 'observed',
          severity: result.status >= 400 ? 'medium' : 'low',
          evidenceKind: 'observed',
          explanation:
            'One authenticated HTTPS connection returned the recorded HTTP status and header presence.',
          source: { ip: null, location: null },
          destination: { assetId: recordId, location: current.location },
          evidence: [
            { label: 'HTTP status', value: String(result.status), sourceRef: eid },
            { label: 'Content-Security-Policy present', value: String(result.hasCsp), sourceRef: eid },
            { label: 'Strict-Transport-Security present', value: String(result.hasHsts), sourceRef: eid },
          ],
          responseHistory: [],
        };
        if (result.tls?.authorized) {
          event.evidence.push(
            { label: 'TLS certificate verified until', value: result.tls.validTo, sourceRef: eid },
            { label: 'Certificate SHA-256 fingerprint', value: result.tls.fingerprint256, sourceRef: eid },
          );
        }
        indexEvent(store, event);
        current.lastObservedAt = time;
        current.lastObservedSourceId = sourceId;
        current.coverage = 'Point-in-time HTTPS observation';
        current.integrationState = 'connected';
        current.lastCheck = { status: 'completed', at: time, eventId: eid };
        current.findings = [
          ...(!result.hasCsp
            ? [
                {
                  id: 'finding-csp',
                  title: 'Content-Security-Policy header absent',
                  severity: 'medium',
                  status: 'open',
                  eventId: eid,
                  sourceRef: eid,
                  observedAt: time,
                },
              ]
            : []),
          ...(!result.hasHsts
            ? [
                {
                  id: 'finding-hsts',
                  title: 'Strict-Transport-Security header absent',
                  severity: 'low',
                  status: 'open',
                  eventId: eid,
                  sourceRef: eid,
                  observedAt: time,
                },
              ]
            : []),
        ];
        const previous = store.record(scope, 'sources', sourceId);
        store.put(scope, 'sources', {
          ...unconfiguredSource(scope),
          id: sourceId,
          name: 'Owned website HTTPS check',
          provider: 'Local HTTPS checker',
          capabilities: ['https_status', 'response_headers'],
          configurationRequired: [],
          assetIds: [...new Set([...(previous?.assetIds || []), recordId])],
          status: 'connected',
          coverage: 'Point-in-time website observations',
          lastObservedAt: time,
          lastIngestedAt: time,
        });
        audit('website.checked', recordId);
      }
      store.put(scope, 'assets', current);
      return { asset: project('assets', current, org) };
    }, true);
  }
  if (family === 'investigations' && parts.length === 1) {
    cap('investigation.write');
    fields(b, ['incidentId', 'title', 'note', 'requestId']);
    return command(() => {
      const e = eventForIncident(store, scope, b.incidentId),
        time = iso(now()),
        notes = b.note
          ? [{ id: id('note'), text: str(b.note, 1, 2000), author: actor.name, createdAt: time }]
          : [];
      const investigation = {
        id: id('INV'),
        orgId: scope,
        title: b.title ? str(b.title, 2, 160) : e.title,
        incidentId: e.incidentId,
        eventIds: [e.id],
        assetIds: [e.assetId],
        owner: actor.name,
        status: 'open',
        from: e.observedAt,
        to: time,
        createdAt: time,
        updatedAt: time,
        notes,
        activity: [{ action: 'Investigation opened', at: time }],
      };
      store.put(scope, family, investigation);
      audit('investigation.opened', investigation.id);
      return { investigation };
    });
  }
  if (family === 'investigations' && parts.length === 3 && sub === 'notes') {
    cap('investigation.write');
    fields(b, ['text', 'requestId']);
    return command(() => {
      const r = store.need(scope, family, recordId);
      capacity(r.notes);
      const note = { id: id('note'), text: str(b.text, 1, 2000), author: actor.name, createdAt: iso(now()) };
      capacity(r.activity);
      r.activity.push({ action: 'Internal note recorded', at: note.createdAt, visibility: 'internal' });
      r.notes.push(note);
      r.updatedAt = note.createdAt;
      store.put(scope, family, r);
      audit('investigation.note', recordId);
      return { note };
    });
  }
  if (family === 'investigations' && parts.length === 3 && sub === 'status') {
    cap('investigation.write');
    fields(b, ['status', 'requestId']);
    return command(() => {
      const r = store.need(scope, family, recordId),
        status = one(b.status, ['open', 'resolved']);
      r.status = status;
      r.updatedAt = iso(now());
      r.resolvedAt = status === 'resolved' ? r.updatedAt : null;
      capacity(r.activity);
      r.activity.push({ action: 'Investigation ' + status, state: status, at: r.updatedAt });
      store.put(scope, family, r);
      audit('investigation.' + status, recordId);
      return { investigation: r };
    });
  }
  if (family === 'tickets' && parts.length === 1) {
    cap('ticket.write');
    fields(b, ['incidentId', 'investigationId', 'title', 'priority', 'requestId']);
    return command(() => {
      if ((b.incidentId || b.investigationId) && !moduleEnabled(org, 'events')) missing();
      const inv = b.investigationId
        ? store.need(scope, 'investigations', str(b.investigationId, 1, 100))
        : null;
      const incidentId = b.incidentId || inv?.incidentId;
      const e = incidentId ? eventForIncident(store, scope, incidentId) : null;
      if (inv && inv.incidentId !== incidentId) invalid();
      const time = iso(now()),
        ticket = {
          id: id('TKT'),
          orgId: scope,
          title: str(b.title, 2, 160),
          client: org.name,
          priority: one(b.priority || org.configuration?.workflow.ticketPriority || 'normal', [
            'low',
            'normal',
            'medium',
            'high',
            'urgent',
            'critical',
          ]),
          status: 'open',
          owner: actor.name,
          incidentId: incidentId || null,
          investigationId: inv?.id || null,
          createdAt: time,
          updatedAt: time,
          messages: [],
        };
      store.put(scope, family, ticket);
      if (e && !e.ticketId) {
        e.ticketId = ticket.id;
        store.put(scope, 'events', e);
      }
      audit('ticket.opened', ticket.id);
      return { ticket };
    });
  }
  if (family === 'tickets' && parts.length === 3 && sub === 'messages') {
    cap('ticket.write');
    fields(b, ['text', 'visibility', 'requestId']);
    one(b.visibility, ['customer', 'internal']);
    if (b.visibility === 'internal') cap('ticket.internal');
    return command(() => {
      const t = store.need(scope, family, recordId);
      capacity(t.messages);
      const message = {
        id: id('msg'),
        text: str(b.text, 1, 2000),
        visibility: b.visibility,
        author: actor.name,
        createdAt: iso(now()),
        state: 'recorded',
      };
      t.messages.push(message);
      t.updatedAt = message.createdAt;
      store.put(scope, family, t);
      audit('ticket.message.' + b.visibility, recordId);
      return { message };
    });
  }
  missing();
}
export function ingest(store, sourceId, body, raw, headers, now) {
  const found = store.get('SELECT org FROM source_routes WHERE id=?', sourceId);
  if (!found) missing();
  const org = found.org,
    cred = store.need(org, 'credentials', sourceId);
  const timestamp = headers.get('x-korvnt-timestamp'),
    sig = headers.get('x-korvnt-signature');
  if (
    !/^\d{10}$/.test(timestamp || '') ||
    Math.abs(now() - Number(timestamp) * 1000) > 300000 ||
    !equal(sig, body.sign(cred.secret, sourceId + '.' + timestamp + '.' + raw))
  )
    reject(401, 'SOURCE_AUTH', 'Source authentication failed.');
  const b = body.parse(raw);
  fields(b, [
    'sourceRecordRef',
    'assetId',
    'observedAt',
    'title',
    'severity',
    'outcome',
    'blockedRequests',
    'sourceIp',
    'sourceLocation',
    'explanation',
  ]);
  const ref = str(b.sourceRecordRef, 1, 100),
    assetId = str(b.assetId, 1, 100),
    eventAt = instant(b.observedAt);
  if (!cred.assetIds.includes(assetId)) missing();
  const asset = store.need(org, 'assets', assetId),
    outcome = one(b.outcome, ['observed', 'blocked', 'allowed']),
    severity = one(b.severity, ['low', 'medium', 'high', 'critical', 'info']);
  if (eventAt > now() + 60000 || eventAt < now() - 31 * DAY || (b.sourceIp != null && !isIP(b.sourceIp)))
    invalid();
  if (
    b.blockedRequests != null &&
    (outcome !== 'blocked' ||
      !Number.isSafeInteger(b.blockedRequests) ||
      b.blockedRequests < 1 ||
      b.blockedRequests > 10000000)
  )
    invalid();
  const title = str(b.title, 2, 160),
    sourceLocation = location(b.sourceLocation),
    explanation = b.explanation
      ? str(b.explanation, 1, 800)
      : 'The configured source reported this observation.';
  const digest = hash(JSON.stringify(canonical(b))),
    refKey = hash(ref);
  return store.transaction(() => {
    const prior = store.get(
      'SELECT event,digest FROM deliveries WHERE org=? AND source=? AND ref=?',
      org,
      sourceId,
      refKey,
    );
    if (prior) {
      if (prior.digest !== digest) reject(409, 'DELIVERY_CONFLICT', 'Source record reference already used.');
      return { eventId: prior.event, duplicate: true };
    }
    const eid = id('evt'),
      ingestedAt = iso(now()),
      observedAt = iso(eventAt);
    const event = {
      id: eid,
      orgId: org,
      assetId,
      sourceId,
      sourceRecordRef: ref,
      incidentId: id('INC'),
      title,
      type: asset.type,
      observedAt,
      ingestedAt,
      outcome,
      severity,
      evidenceKind: 'provider_reported',
      explanation,
      source: { ip: b.sourceIp ?? null, location: sourceLocation },
      destination: { assetId, location: asset.location },
      evidence: [{ label: 'Authenticated source record', value: ref, sourceRef: ref }],
      responseHistory: [],
      ...(b.blockedRequests == null ? {} : { blockedRequests: b.blockedRequests }),
    };
    indexEvent(store, event);
    const src = store.need(org, 'sources', sourceId);
    src.status = 'connected';
    src.coverage = 'Authenticated first-party observations';
    src.lastObservedAt = src.lastObservedAt > observedAt ? src.lastObservedAt : observedAt;
    src.lastIngestedAt = ingestedAt;
    asset.coverage = 'Authenticated first-party observations';
    if (!asset.lastObservedAt || asset.lastObservedAt <= observedAt) {
      asset.lastObservedAt = observedAt;
      asset.lastObservedSourceId = sourceId;
    }
    asset.integrationState = 'connected';
    store.put(org, 'sources', src);
    store.put(org, 'assets', asset);
    store.sql('INSERT INTO deliveries VALUES(?,?,?,?,?)', org, sourceId, refKey, digest, eid);
    store.audit(org, sourceId, 'source.observation', eid, now());
    return { eventId: eid, duplicate: false };
  });
}
