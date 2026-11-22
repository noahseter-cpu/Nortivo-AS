# KORVNT Terminal — first private release contract

This additive package does not change root dist, Netlify routes, production configuration, existing customer data or the investment terminal. Local branch only; no push or public publication. Existing technical identifiers remain untouched. The approved reference is `C:/Users/noahn/Downloads/KORVNT Terminal_ European Incident Map.png` (1672×941). Its metrics are illustrative. All demo values must derive from demo records.

## Ownership

- Backend worker: `server/**`, `scripts/setup.mjs`, `test/server*.test.mjs`, backend operational docs. Export a testable `createKorvntServer` and use a separate private SQLite database.
- UI worker: `web/index.html`, `web/app.mjs`, `web/styles.css`, `web/icons.mjs`, `web/components.mjs`, UI helpers/tests and copied logo/fonts. Own the visible working shell and connected workflows.
- Globe worker: `web/globe.mjs`, `web/assets/geography/**`, `scripts/geography*.mjs`, geography/license docs/tests. Do not change the UI shell or package manifest.
- Root: package manifest/install, contract, integration, whole-product tests, screenshots, final documentation and release boundary checks. Only root starts/stops the app for browser verification.

## Deployment boundary

First supported model: a single-organization deployment service on Node 24 with SQLite and a persistent local encrypted data directory, exposed only on explicit loopback HTTP for this build. Multi-organization grants are demonstrated for a bounded managed-support scenario. Future remote TLS/reverse proxy and dedicated customer hosting need deployment validation. Nothing claims all clouds, air-gapped installation or active monitoring by default.

Use `http://127.0.0.1:4545` by default; reject unapproved Host/Origin, bind loopback, no wildcard CORS. Public static app contains no account credentials or provider keys. Demo API is a separate sanitized read-only adapter with no send/response endpoints or private database access. Private mutations must persist to the private store after membership, role, CSRF and scope checks.

## Shared API (JSON)

Errors: `{error:{code,message}}` with 400/401/403/404/409/413/429/503. Unknown/foreign records return a non-enumerating 404. No body may supply actor, role, grant or authoritative organization ownership.

- `GET /api/session` → `{authenticated,user?,csrfToken?,organizations:[{id,name,kind,role,capabilities}],capabilities?}`. Login gated by exact origin; authenticated writes require `X-CSRF-Token`.
- `POST /api/login` body `{email,password,code?}` → session shape. Own opaque HttpOnly SameSite cookie, hashed passwords, current memberships and MFA for privileged local accounts. `POST /api/logout`.
- `GET /api/organizations/:org/snapshot?from=ISO&to=ISO&type=website|network|api&asset=ID&cursor=ID` → workspace below. Enforce server-side org membership on every request. Default bounded window 24h, maximum 31d. Arrays bounded; explicit page/truncation/coverage metadata.
- `GET /api/organizations/:org/search?q=...` → `{results:[{kind,id,title,assetId?,incidentId?,ticketId?}]}` permission-scoped.
- `POST /api/organizations/:org/assets` `{type,name,hostname?,endpoint?,segment?,owner?,location?}` → `{asset,verification?}`. Start unverified/unconfigured, never claim checks occurred. Website verification has a server-owned challenge; `POST .../assets/:id/verify` verifies configured public proof, `POST .../assets/:id/check` supports only verified permitted destinations with bounded public HTTPS transport. Network/API discovery is not claimed.
- `POST /api/organizations/:org/investigations` `{incidentId,title?,note?}` → `{investigation}`; idempotency via `requestId` where applicable. `POST .../investigations/:id/notes` `{text,requestId}` → `{note}`. Notes stay internal and org-scoped.
- `POST /api/organizations/:org/tickets` `{incidentId?,investigationId?,title,priority,requestId}` → `{ticket}`. `POST .../tickets/:id/messages` `{text,visibility:'customer'|'internal',requestId}` → `{message}`. Confirmation means saved in this private ticket; external email/delivery is not configured. Never copy internal notes into customer projections.
- `GET .../tickets/:id`, `GET .../investigations/:id`, `GET .../events/:id`, `GET .../assets/:id` → keyed record. Foreign IDs denied before details.
- Source configuration/ingestion use backend-owned IDs. A signed first-party webhook adapter is supported, but no external commercial provider is claimed connected without authenticated delivery. Source setup requirements are documented without returning keys to client. Real response/enforcement actions are not enabled.
- `GET /demo/api/snapshot?...` → separate deterministic sanitized workspace without cookies/private DB. Only read operations available. Demo UI interactions can select, replay and navigate; note/reply/response writes disabled and clearly identified.

If backend must refine an endpoint, communicate immediately to UI owner and root before independently diverging.

## Workspace shape

`{organization, dataset:{kind:'private'|'demo'|'verification', label, from,to}, assets:[], events:[], investigations:[], tickets:[], sources:[], recoveries:[], audit:[], metrics,coverage,page}`.

- Asset: `{id,orgId,type:'website'|'network'|'api',name,hostname?,endpoint?,segment?,owner,integrationState,verificationState,coverage,lastObservedAt,location:{lat,lon,label,precision,derivation}|null,relatedAssetIds:[],findings:[]}`.
- Event: `{id,orgId,assetId,sourceId,sourceRecordRef,incidentId,ticketId?,title,type,observedAt,ingestedAt,outcome,severity,evidenceKind:'observed'|'provider_reported'|'hypothesis'|'demo',explanation,source:{ip,location:null|{lat,lon,label,precision,derivation}},destination:{assetId,location:null|{lat,lon,label,precision,derivation}},evidence:[{label,value,sourceRef}],responseHistory:[]}`. Every path resolves to this record. Unknown location remains null. Infrastructure geography is approximate; curve is not a physical route or human attribution.
- Investigation: `{id,orgId,title,incidentId,eventIds,assetIds,owner,status,from,to,notes:[],activity:[]}`.
- Ticket: `{id,orgId,title,client,priority,status,owner,incidentId?,investigationId?,messages:[{id,text,visibility,author,createdAt,state:'recorded'}]}`.
- Source: `{id,orgId,name,provider,capabilities:[],status,coverage,lastObservedAt,lastIngestedAt,commercialRights,retention,replay,rateLimit,cost,configurationRequired:[]}`. Configuration, successful ingestion, freshness and security outcomes are separate.
- Metrics derive from exactly the returned org/time scope: coveredSystems, blockedRequests, resolvedIncidents, verifiedReturnsByCurrency. Unavailable/unknown is not zero-safe. Each metric opens supporting records; no currency conversion by default.

## Globe adapter interface

`new KorvntGlobe(container,{onSelect(id),onState(state)})` exported from `web/globe.mjs`.

Methods: `setEvents(events,{selectedId,assetId,from,to})`, `select(id)`, `focusAsset(asset)`, `reset()`, `resize()`, `destroy()`. Optional `setReducedMotion(boolean)`.

Cesium 1.138 is local at `/vendor/cesium/Cesium.js` and its widgets/assets/workers. No ion, Google, Esri, external tiles, real-time feeds or implicit provider access. Local independent geography only with provenance/attribution. Loader can use a global `Cesium` from index.html. WebGL failure calls onState with unavailable information and preserves a working list. Demand rendering, no automatic spin; reuse entities rather than rebuilding viewer. Selected amber endpoints/direction, subdued unselected connections, local thin coastlines/city-light basemap. Match oversized Europe/North Atlantic composition.

## UI state and constraints

Exact primary nav order: Website security; Security incident map; Client support tickets. Incident map opens first. Default private org name KORVNT Operations. Always show Demo data in demo mode. Scope changes cancel old reads and clear private selection/data before loading; old responses never refill the new org. Selection, asset, time and return path shared across views; globe instance persists across selections. Search respects text-input shortcuts. Details in broad lower-right sheet, one bottom dock, usable list and reduced-transparency mode. Readable stable surfaces for inventories and conversations.

First screenshots: selected demo event, website finding, network/API context, ticket. Private end-to-end workflow is tested using clearly labelled verification records in a separate test database; private default operations starts empty and source-unconfigured. Preserve demo/private count isolation.
