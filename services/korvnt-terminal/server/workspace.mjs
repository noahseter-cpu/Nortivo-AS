import { DAY, iso, instant, invalid, one, str, missing } from './common.mjs';
export function windowFor(params, now) {
  const to = params.has('to') ? instant(params.get('to')) : now;
  const from = params.has('from') ? instant(params.get('from')) : to - DAY;
  // Both bounds are inclusive. Replay may select an event at the exact start.
  if (from > to || to - from > 31 * DAY) invalid();
  return { from: iso(from), to: iso(to) };
}
export function moduleEnabled(o, family) {
  const modules = o.configuration?.enabledModules;
  if (!modules) return true;
  if (family === 'tickets') return modules.includes('support-tickets');
  if (['events', 'investigations', 'recoveries'].includes(family)) return modules.includes('incident-map');
  if (['assets', 'sources'].includes(family))
    return modules.includes('website-security') || modules.includes('incident-map');
  return true;
}
export function loadData(store, o, window) {
  const data = {};
  let partial = false;
  for (const f of ['assets', 'events', 'investigations', 'tickets', 'sources', 'recoveries', 'audit']) {
    if (!moduleEnabled(o, f) || (f === 'audit' && !o.capabilities.includes('audit.read'))) {
      data[f] = [];
      continue;
    }
    const limits = {
      assets: 500,
      events: 2000,
      investigations: 100,
      tickets: 100,
      sources: 100,
      recoveries: 500,
      audit: 100,
    };
    const result = store.list(o.id, f, { ...(f === 'events' && window ? window : {}), limit: limits[f] });
    data[f] = result.items;
    partial ||= result.partial;
  }
  return { ...data, partial };
}
export function project(f, row, org) {
  if (!row) return missing();
  if (f === 'assets') {
    const { challenge, ...asset } = row;
    return asset;
  }
  if (f === 'tickets')
    return {
      ...row,
      ...(!moduleEnabled(org, 'events') ? { incidentId: null, investigationId: null } : {}),
      messages: (row.messages || []).filter(
        (m) =>
          m.visibility === 'customer' || org.role === 'demo' || org.capabilities.includes('ticket.internal'),
      ),
    };
  if (f === 'investigations' && org.role !== 'demo' && !org.capabilities.includes('investigation.write'))
    return { ...row, notes: [], activity: (row.activity || []).filter((x) => x.visibility !== 'internal') };
  if (f === 'events') {
    const visible = { ...row };
    if (!moduleEnabled(org, 'tickets')) delete visible.ticketId;
    if (org.role === 'customer') {
      delete visible.sourceRecordRef;
      delete visible.sourceIp;
      return {
        ...visible,
        evidence: [],
        responseHistory: [],
        source: { ip: null, location: row.source?.location ?? null },
      };
    }
    return visible;
  }
  return row;
}
export function snapshot(data, org, params, now, kind) {
  const { from, to } = windowFor(params, now),
    within = (d) => !!d && d >= from && d <= to;
  const type = params.get('type'),
    asset = params.get('asset');
  if (type) one(type, ['website', 'api', 'network']);
  if (asset && !data.assets.some((a) => a.id === asset)) missing();
  const assets = data.assets
    .filter((a) => (!type || type === a.type) && (!asset || asset === a.id))
    .map((r) => project('assets', r, org));
  const ids = new Set(assets.map((a) => a.id));
  const events = data.events
    .filter((e) => ids.has(e.assetId) && within(e.observedAt))
    .sort((a, b) => b.observedAt.localeCompare(a.observedAt) || a.id.localeCompare(b.id));
  const incidents = new Set(events.map((e) => e.incidentId));
  const scoped = !!asset || !!type;
  const investigations = data.investigations
    .filter(
      (r) =>
        (!scoped || r.assetIds?.some((i) => ids.has(i)) || incidents.has(r.incidentId)) &&
        (within(r.createdAt) || within(r.updatedAt) || incidents.has(r.incidentId)),
    )
    .map((r) => project('investigations', r, org));
  const investigationIds = new Set(investigations.map((i) => i.id));
  const tickets = data.tickets
    .filter(
      (r) =>
        (!scoped || incidents.has(r.incidentId) || investigationIds.has(r.investigationId)) &&
        (within(r.createdAt) || within(r.updatedAt) || incidents.has(r.incidentId)),
    )
    .map((r) => project('tickets', r, org));
  const recoveries = data.recoveries.filter(
    (r) =>
      within(r.verifiedAt) &&
      r.status === 'verified' &&
      r.evidenceRef &&
      (!scoped || incidents.has(r.incidentId)),
  );
  const groups = new Map();
  for (const r of recoveries) {
    const g = groups.get(r.currency) || { currency: r.currency, value: 0, recordIds: [] };
    g.value += r.minorUnits;
    g.recordIds.push(r.id);
    groups.set(r.currency, g);
  }
  const currencies = [...groups.values()].map((g) => ({ ...g, value: g.value / 100 }));
  const covered = [...new Set(events.map((e) => e.assetId))],
    blocked = events.filter((e) => e.outcome === 'blocked' && Number.isSafeInteger(e.blockedRequests)),
    resolved = new Map();
  // A completed review cannot close an incident while another review is still open.
  const openIncidents = new Set();
  for (const investigation of data.investigations) {
    if (investigation.createdAt > to) continue;
    let status = 'open',
      changed = investigation.createdAt;
    const transitions = (investigation.activity || []).filter((entry) => entry.at <= to && entry.state);
    for (const entry of transitions) {
      if (entry.at >= changed) {
        status = entry.state;
        changed = entry.at;
      }
    }
    if (investigation.resolvedAt && investigation.resolvedAt <= to && investigation.resolvedAt >= changed) {
      status = 'resolved';
      changed = investigation.resolvedAt;
    }
    if (status !== 'resolved') openIncidents.add(investigation.incidentId);
    else if (within(changed) && investigationIds.has(investigation.id))
      resolved.set(investigation.incidentId, investigation.id);
  }
  for (const incident of openIncidents) resolved.delete(incident);
  const fresh = (stamp) =>
    Number.isFinite(Date.parse(stamp)) && Date.parse(stamp) <= now && Date.parse(stamp) >= now - DAY;
  const activeSources = data.sources.filter(
    (s) =>
      ['connected', 'verification', 'demo'].includes(s.status) &&
      fresh(s.lastIngestedAt) &&
      fresh(s.lastObservedAt),
  );
  const currentCoverage = assets.filter(
    (a) =>
      fresh(a.lastObservedAt) &&
      a.integrationState === 'connected' &&
      activeSources.some((s) => s.id === a.lastObservedSourceId && s.assetIds?.includes(a.id)),
  );
  const metric = (value, recordIds) => ({ value, recordIds, partial: !!data.partial });
  const cursor = params.get('cursor');
  let start = 0;
  if (cursor) {
    start = events.findIndex((e) => e.id === cursor) + 1;
    if (!start) invalid();
  }
  const page = events.slice(start, start + 100),
    hasMore = start + page.length < events.length;
  const sourceIds = new Set(events.map((e) => e.sourceId));
  const sources = data.sources.filter(
    (s) => !scoped || sourceIds.has(s.id) || s.assetIds?.some((a) => ids.has(a)),
  );
  const audit = org.capabilities.includes('audit.read')
    ? data.audit
        .filter(
          (a) =>
            within(a.createdAt) &&
            (!scoped ||
              ids.has(a.recordId) ||
              events.some((e) => e.id === a.recordId) ||
              investigationIds.has(a.recordId) ||
              tickets.some((t) => t.id === a.recordId)),
        )
        .slice(0, 100)
    : [];
  return {
    organization: org,
    dataset: {
      kind,
      label: { private: 'Private workspace', demo: 'Demo data', verification: 'Verification records' }[kind],
      from,
      to,
    },
    assets,
    events: page.map((e) => project('events', e, org)),
    investigations,
    tickets,
    sources,
    recoveries,
    audit,
    metrics: {
      coveredSystems: {
        ...metric(
          currentCoverage.length,
          currentCoverage.map((a) => a.id),
        ),
        asOf: iso(now),
        freshnessHours: 24,
      },
      observedSystems: metric(covered.length, covered),
      blockedRequests: metric(
        blocked.length ? blocked.reduce((s, v) => s + v.blockedRequests, 0) : null,
        blocked.map((e) => e.id),
      ),
      resolvedIncidents: metric(resolved.size, [...resolved.values()]),
      verifiedReturnsByCurrency: currencies,
    },
    coverage: {
      partial: !!data.partial,
      unknownLocation: events.filter((e) => !e.source?.location || !e.destination?.location).length,
      observedAssets: covered.length,
      totalAssets: assets.length,
      coveredAssetIds: covered,
    },
    page: { nextCursor: hasMore ? page.at(-1).id : null, hasMore, total: events.length, limit: 100 },
  };
}
export const families = {
  assets: 'asset',
  events: 'event',
  tickets: 'ticket',
  investigations: 'investigation',
};
export function search(data, org, q) {
  q = str(q, 1, 100).toLowerCase();
  const results = [];
  for (const [f, kind] of Object.entries(families))
    for (const r of data[f]) {
      const v = project(f, r, org),
        title = v.title || v.name;
      if (
        [v.id, title, v.incidentId, v.hostname, v.segment, v.endpoint, v.source?.ip].some((s) =>
          s?.toLowerCase().includes(q),
        )
      )
        results.push({
          kind,
          id: v.id,
          title,
          ...(v.assetId ? { assetId: v.assetId } : {}),
          ...(v.incidentId ? { incidentId: v.incidentId } : {}),
          ...(v.ticketId ? { ticketId: v.ticketId } : {}),
        });
      if (results.length >= 50) return { results, partial: true };
    }
  return { results, partial: !!data.partial };
}
