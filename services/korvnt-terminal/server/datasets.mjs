import { iso, DAY } from './common.mjs';
export const demoAnchor = Date.parse('2026-11-20T12:00:00.000Z');
const place = (label, lat, lon, derivation = 'Illustrative infrastructure location') => ({
  label,
  lat,
  lon,
  precision: 'approximate',
  derivation,
});
const oslo = place('Oslo, Norway', 59.91, 10.75);
const frankfurt = place('Frankfurt, Germany', 50.11, 8.68);
const ireland = place('Dublin, Ireland', 53.35, -6.26);
const london = place('London, United Kingdom', 51.51, -0.13);
export function emptyData() {
  return { assets: [], events: [], investigations: [], tickets: [], sources: [], recoveries: [], audit: [] };
}
export function sampleData(orgId = 'demo-operations', anchor = demoAnchor, fixture = false) {
  const data = emptyData(),
    ago = (min) => iso(anchor - min * 60000),
    prefix = fixture ? 'Verification' : 'Demo';
  const gateway = 'asset-web-gateway',
    api = 'asset-auth-api',
    net = 'asset-edge-network',
    site = 'asset-client-site',
    src = 'src-edge';
  const defs = [
    [gateway, 'website', 'Oslo web gateway', oslo, { hostname: 'gateway.example.test' }],
    [api, 'api', 'Identity API', oslo, { endpoint: 'https://identity.example.test/v1' }],
    [net, 'network', 'European edge segment', frankfurt, { segment: 'Documentation network' }],
    [site, 'website', 'Client portal', ireland, { hostname: 'portal.example.test' }],
  ];
  data.assets = defs.map(([id, type, name, location, extra]) => ({
    id,
    orgId,
    type,
    name,
    location,
    ...extra,
    owner: prefix + ' infrastructure team',
    verificationState: 'verified',
    integrationState: 'connected',
    lastObservedAt: ago(17),
    coverage: 'observed',
    relatedAssetIds: id === gateway ? [api, net] : [gateway],
    findings: [],
    createdAt: ago(1440),
  }));
  if (!fixture) data.assets.find((a) => a.id === api).name = 'Oslo API gateway';
  const rows = [
    [
      'evt-2048',
      fixture ? gateway : api,
      'INC-2048',
      'API authentication burst',
      'blocked',
      'high',
      17,
      frankfurt,
      '198.51.100.28',
      128,
    ],
    [
      'evt-2047',
      api,
      'INC-2047',
      'API request policy match',
      'blocked',
      'medium',
      65,
      london,
      '192.0.2.18',
      24,
    ],
    [
      'evt-2046',
      net,
      'INC-2046',
      'Network connection observation',
      'observed',
      'low',
      138,
      ireland,
      '203.0.113.14',
      0,
    ],
    [
      'evt-2045',
      site,
      'INC-2045',
      'Website response header finding',
      'observed',
      'medium',
      241,
      london,
      '192.0.2.12',
      0,
    ],
    ['evt-2044', api, 'INC-2044', 'API request with unknown origin', 'observed', 'low', 282, null, null, 0],
    [
      'evt-2043',
      fixture ? site : gateway,
      'INC-2043',
      fixture ? 'Portal availability observation' : 'Gateway availability observation',
      'observed',
      'low',
      380,
      frankfurt,
      '198.51.100.31',
      0,
    ],
    [
      'evt-2042',
      gateway,
      'INC-2042',
      'Earlier gateway request group',
      'blocked',
      'medium',
      1520,
      london,
      '192.0.2.17',
      12,
    ],
  ];
  data.events = rows.map(
    ([id, assetId, incidentId, title, outcome, severity, min, location, ip, count], i) => {
      const asset = data.assets.find((a) => a.id === assetId),
        ref = 'observation-' + id.slice(4);
      return {
        id,
        orgId,
        assetId,
        sourceId: src,
        sourceRecordRef: ref,
        incidentId,
        ...(i ? {} : { ticketId: 'TKT-1042' }),
        title,
        type: asset.type,
        observedAt: ago(min),
        ingestedAt: ago(min - 1),
        outcome,
        severity,
        evidenceKind: fixture ? 'provider_reported' : 'demo',
        explanation:
          i === 0
            ? 'The gateway source reported a blocked group of authentication requests. The source location is an approximate network location.'
            : title + '. Recorded by the example source.',
        source: { ip, location },
        destination: { assetId, location: asset.location },
        blockedRequests: count,
        evidence: [
          { label: 'Source record', value: ref, sourceRef: ref },
          {
            label: i === 0 ? 'Provider-reported blocked requests' : 'Observation category',
            value: i === 0 ? String(count) : asset.type,
            sourceRef: ref,
          },
        ],
        responseHistory:
          i === 0 ? [{ at: ago(min), action: 'Block reported by gateway', sourceRef: ref }] : [],
      };
    },
  );
  data.assets[3].findings = [
    {
      id: 'finding-header',
      title: 'Content-Security-Policy header absent',
      severity: 'medium',
      status: 'open',
      eventId: 'evt-2045',
      sourceRef: 'observation-2045',
      observedAt: ago(241),
      detail: 'The recorded response omitted the header.',
    },
  ];
  data.sources = [
    {
      id: src,
      orgId,
      name: prefix + ' gateway feed',
      provider: 'First-party gateway',
      capabilities: ['request_events', 'reported_outcomes'],
      status: fixture ? 'verification' : 'demo',
      coverage: 'Configured assets only',
      lastObservedAt: ago(17),
      lastIngestedAt: ago(16),
      commercialRights: 'Local synthetic records',
      retention: 'Local workspace retention',
      replay: true,
      rateLimit: 'Local ingestion limit',
      cost: 'No external subscription',
      configurationRequired: [],
    },
  ];
  data.investigations = [
    {
      id: 'INV-2048',
      orgId,
      title: 'Gateway authentication review',
      incidentId: 'INC-2048',
      eventIds: ['evt-2048'],
      assetIds: [gateway],
      owner: prefix + ' analyst',
      status: 'open',
      from: ago(60),
      to: ago(16),
      createdAt: ago(16),
      updatedAt: ago(10),
      notes: [
        {
          id: 'note-1',
          text: 'Compare the gateway source record with the scoped policy.',
          author: prefix + ' analyst',
          createdAt: ago(10),
        },
      ],
      activity: [{ action: 'Investigation opened', at: ago(16) }],
    },
    {
      id: 'INV-2047',
      orgId,
      title: 'Policy match review',
      incidentId: 'INC-2047',
      eventIds: ['evt-2047'],
      assetIds: [api],
      owner: prefix + ' analyst',
      status: 'resolved',
      from: ago(67),
      to: ago(52),
      createdAt: ago(64),
      updatedAt: ago(52),
      resolvedAt: ago(52),
      notes: [],
      activity: [],
    },
  ];
  data.tickets = [
    {
      id: 'TKT-1042',
      orgId,
      title: 'Review the gateway authentication burst',
      client: prefix + ' workspace',
      priority: 'high',
      status: 'open',
      owner: prefix + ' support',
      incidentId: 'INC-2048',
      investigationId: 'INV-2048',
      createdAt: ago(15),
      updatedAt: ago(9),
      messages: [
        {
          id: 'msg-1',
          text: 'We have linked the gateway observation for review.',
          visibility: 'customer',
          author: prefix + ' support',
          createdAt: ago(15),
          state: 'recorded',
        },
        {
          id: 'msg-2',
          text: 'Confirm the provider policy reference before follow-up.',
          visibility: 'internal',
          author: prefix + ' analyst',
          createdAt: ago(9),
          state: 'recorded',
        },
      ],
    },
  ];
  if (!fixture) data.investigations[0].assetIds = [api];
  data.sources[0].assetIds = defs.map((def) => def[0]);
  for (const a of data.assets) {
    a.lastObservedAt = data.events.find((e) => e.assetId === a.id)?.observedAt ?? null;
    a.lastObservedSourceId = src;
  }
  data.recoveries = [
    {
      id: 'return-101',
      orgId,
      incidentId: 'INC-2047',
      currency: 'EUR',
      minorUnits: 285000,
      amount: 2850,
      status: 'verified',
      verifiedAt: ago(50),
      evidenceRef: 'settlement-example-101',
      createdAt: ago(50),
    },
  ];
  return data;
}
export function demoOrganization() {
  return {
    id: 'demo-operations',
    name: 'KORVNT Operations',
    kind: 'demo',
    role: 'demo',
    capabilities: ['workspace.read'],
  };
}
export const unconfiguredSource = (orgId) => ({
  id: 'src-setup',
  orgId,
  name: 'First-party event intake',
  provider: 'Signed webhook',
  capabilities: ['authenticated_event_ingestion'],
  status: 'unconfigured',
  coverage: 'No configured assets',
  lastObservedAt: null,
  lastIngestedAt: null,
  commercialRights: 'Requires authority over the sending system',
  retention: 'Local only',
  replay: true,
  rateLimit: '60 requests per minute per source',
  cost: 'No provider subscription',
  configurationRequired: ['Configure a first-party source for an owned asset in local setup.'],
});
