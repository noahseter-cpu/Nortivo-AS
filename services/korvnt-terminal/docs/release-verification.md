# Release verification

`@nortivo/korvnt-terminal` 0.1.0 was verified locally on 22 November 2026. The ordinary private workspace, the separate mutable verification installation and the read-only demonstration have distinct data boundaries. No external monitoring, external message delivery, real security response or actual public-host check was performed.

**Status:** automated checks, the recorded local workflow, browser offline recovery and final local handoff passed. The exact desktop capture is confirmed at 1920 × 1080 pixels. The service remains available privately on loopback port 4547 with empty Operations and a separate optional demonstration.

Evidence files below live in the ignored checkout directory `.local/korvnt-release/`. Links are for this private local review. They contain sanitized results, not enrollment or source credentials.

## Installation and data boundaries

| Item | Verified state | Evidence and limit |
| --- | --- | --- |
| Final private workspace | `http://127.0.0.1:4547/`; administrator MFA sign-in; only KORVNT Operations; 0 assets and 0 events; Private / Unconfigured | Observed again after restarting against the ordinary private store; session survived restart. [Empty Operations](../../../.local/korvnt-release/captures/private-empty-1440.jpg). Final listener confirmed as `127.0.0.1:4547`, Node PID 6888 |
| Optional demonstration | `http://127.0.0.1:4547/?demo=1`; labelled Demo data | Separate deterministic read-only adapter. Demo record period ends 20 November 2026 at 12:00 UTC |
| Default service contract | Port 4545, explicit IPv4 loopback binding and exact Host/Origin | Runtime exercised on 4547; Host/Origin denial covered by the passing service tests |
| Mutable verification installation | Separate fixture store; explicit Verification data label; review grew to 5 assets, 7 events in the selected window and 2 tickets | Synthetic records were not copied into ordinary Operations. Source enrollment was exercised separately from the fixture's example source |
| Real first-party intake | Authenticated HTTP delivery to the loopback verification installation | Both initial and duplicate POST returned 200 and the same event ID; duplicate receipt has `duplicate:true`. [Receipt](../../../.local/korvnt-release/http-source-result.json) |
| External security provider | None enrolled or connected by the build | First-party loopback delivery does not establish external provider coverage |
| Owned public-host check | Website registration and proof instructions observed; constrained transport verified with injected test results | No actual external request or real-host certificate observation was performed |
| Publication and production | Local only; no push, deployment, DNS change or production-data migration | Existing tracked source outside the new Terminal package is unchanged from `dab266021ff1dacd5a826cfe926b99fccf9db4ae`; the package is an additive private review checkpoint |

No passwords, TOTP secrets, session cookies, CSRF values, source handoffs or private keys belong in this report or its screenshots.

## Automated evidence

Node version: **24.19.0**. The final recorded Terminal run used `npm test` from `services/korvnt-terminal`, executing `node --test test/*.test.mjs`. The latest log was recorded at approximately 17:28 UTC on 22 November 2026: **33 passed, 0 failed, 0 skipped**, in 1580.5008 ms. This supersedes the earlier 32-test run and includes the offline-state regression. [Final Terminal output](../../../.local/korvnt-release/terminal-tests-final.txt).

| Test file | Verified coverage |
| --- | --- |
| `test/server-empty.test.mjs` | Empty Operations, unconfigured source, bounded replay ordering, evidence references and independent currencies |
| `test/server-workspace.test.mjs` | Demo isolation; exact Host/Origin; MFA and role checks; cross-organization denial; persisted notes/ticket links; customer/internal projections; source authentication and idempotency; malformed/stale deliveries; limits; audit failure; website transport constraints; grant revocation; exports; private path denial and record-envelope binding |
| `test/configuration.test.mjs` | Shared versioned configuration, distinct customer settings, unsafe/unsupported configuration rejection and asset-group validation |
| `test/ui-workspace.test.mjs` | Demo write rejection; scope cancellation and late-response rejection; exact incident/time return state after writes; shared filters/metrics; escaped text; composer permissions; configuration-driven navigation; source-state labels; keyboard selection announcements; offline window/scope/replay restoration |
| `test/globe-map.test.mjs` | Eight passing tests covering scope, aggregation, selected-record cap, horizon visibility, route geometry, annotation cleanup, no-WebGL list/disposal and local tile inventory |

The HTTPS tests use a test transport and verify application behavior. They do not demonstrate a real external certificate, ownership proof or remote-host check. The attachment-path denial test verifies non-exposure; this release has no attachment upload/storage/delivery feature.

Existing repository checks also passed in the separate LF baseline staging checkout:

| Suite | Result | Sanitized output |
| --- | --- | --- |
| Root suite | 459/459 passed, 0 skipped | [Root regression](../../../.local/korvnt-release/existing-regression-lf.txt) |
| Existing security core | 37/37 passed, 0 skipped | [Security regression](../../../.local/korvnt-release/security-regression.txt) |
| Existing market data | 87/87 passed, 0 skipped | [Market regression](../../../.local/korvnt-release/market-regression.txt) |

The first root run in the Windows checkout produced 452 passes and 7 byte-equality failures. These were traced to `core.autocrlf=true`: the index stores LF while checked-out public HTML uses CRLF. All 17 generated public documents match after CRLF→LF normalization, and all 17 raw baseline Git blobs already match the current generators exactly. Both KORVNT edge locale responses match those LF baseline blobs byte-for-byte. No stale public content or Terminal regression was identified. The separate LF staging run passed all 459 checks without changing root tracked files. [Original CRLF run](../../../.local/korvnt-release/existing-regression.txt).

The recorded package audit reports zero known dependency vulnerabilities at that run. This is a package-manager result, not a complete security audit. [Audit output](../../../.local/korvnt-release/package-audit.json).

## Connected workflow evidence

Mutable tasks below used the labelled private verification installation. Demonstration screenshots show synthetic records and are identified accordingly.

| Task | Observed result | Evidence |
| --- | --- | --- |
| Private sign-in and empty Operations | Administrator MFA succeeded; only Operations available; zero assets/events and unconfigured source; session persisted across restart | [Final empty private workspace](../../../.local/korvnt-release/captures/private-empty-1440.jpg) |
| Register an owned website | New asset remained unverified; server-owned proof and installation allowlist requirements were shown | Browser observation; no external check attempted |
| Inventory website/network/API context | Persistent inventory and linked source/finding context were reachable with explicit connection state | [Website](../../../.local/korvnt-release/captures/website-finding-1440.jpg), [network](../../../.local/korvnt-release/captures/network-context-1440.jpg), [API](../../../.local/korvnt-release/captures/api-context-1440.jpg) |
| Authenticated event ingestion | Real loopback signed POST accepted; repeated observation returned the original event ID; browser displayed “Local signed-adapter verification” | [HTTP receipt](../../../.local/korvnt-release/http-source-result.json), [ingested event](../../../.local/korvnt-release/captures/signed-ingestion-final-1440.jpg) |
| Follow an incident | Map/ledger selection displayed the matching incident explanation, endpoints, outcome and evidence | [Selected incident](../../../.local/korvnt-release/captures/map-final-1440.jpg) |
| Investigation and linked ticket | Website finding `INC-2045` opened an investigation with an initial note, then a linked ticket | Browser verification; [linked ticket](../../../.local/korvnt-release/captures/linked-ticket-1440.jpg) |
| Reply, internal note and reload | Customer-visible reply and distinct internal note were saved; reload retained the investigation/ticket relationship and notes | Browser verification plus service persistence/projection tests. Confirmation means saved in the private ticket, not externally delivered |
| Return to incident | Return restored `INC-2045` and the exact incident/time context after the writes | Browser verification; exact-time regression included in the 33 passing checks |
| Replay, filters and asset focus | Map and record scope remained linked; stored observations and unknown-location records stayed inspectable | Browser review and scoped globe/workspace tests |
| Compare periods | Prior 24-hour window showed 1 event and 12 blocked requests; selected window showed 7 events and 152 blocked requests, in the same verification scope | Browser comparison. These are synthetic review totals, not company protection claims |
| Customer configuration | Northline loaded its separate data and blue accent using the same application; old Operations notes cleared on scope change | [Customer configuration](../../../.local/korvnt-release/captures/customer-config-final-1440.jpg), server/RBAC and configuration tests |
| Scoped search | Ctrl+K found records from the current organization; organization switching cleared the old context | Browser verification plus scoped search and late-response tests |
| Audit | Recorded ingestion, asset registration, messages, ticket creation and investigation activity appeared in the scoped audit view | [Audit](../../../.local/korvnt-release/captures/audit-verification-1440.jpg) |
| Demo write denial | Separate read-only API and browser client rejected writes; no private store was opened and no messages or responses were sent | Passing server and browser-client tests |

## Browser and visual evidence

Browser: ChatGPT in-app browser on Windows, with AMD Radeon graphics. The approved composition reference is `KORVNT Terminal_ European Incident Map.png`, 1672 × 941, identified in [architecture decisions](architecture-decisions.md). The captures below show the actual application, not a reference-image background.

The release owner's independent visual review passed after the priority-one design issues were fixed. The globe retains the oversized Europe/North Atlantic composition, floating navigation and command strip, broad lower-right sheet and single dock. Inventories and support share the same typography and surface treatment. Final map credits are visible. A shortened brand label at 880px remains a non-blocking priority-two issue.

The pixel dimensions below were read from the JPEG headers. A requested browser viewport and a captured image size are not silently treated as identical.

| Capture | Actual image pixels | State | Artifact |
| --- | --- | --- | --- |
| Desktop selected incident | 1920 × 1080 | Demo data; full-page capture with DOM viewport and scroll height both 1080 | [Exact desktop map](../../../.local/korvnt-release/captures/map-exact-1920.jpg) |
| Selected incident | 1440 × 900 | Demo data, broad incident sheet and dock | [1440 map](../../../.local/korvnt-release/captures/map-final-1440.jpg) |
| Compact map | 880 × 900 | Narrow navigation and investigation context | [880 map](../../../.local/korvnt-release/captures/map-final-880.jpg) |
| Phone map | 430 × 931 | Browser requested 430 × 932; compact sheet/dock | [430 map](../../../.local/korvnt-release/captures/map-final-430.jpg) |
| Website finding | 1440 × 900 | Linked finding and affected-system context | [Website finding](../../../.local/korvnt-release/captures/website-finding-1440.jpg) |
| Network inventory/detail | 1440 × 900 | Recorded network context | [Network](../../../.local/korvnt-release/captures/network-context-1440.jpg) |
| API inventory/detail | 1440 × 900 | Recorded API context | [API](../../../.local/korvnt-release/captures/api-context-1440.jpg) |
| Linked support conversation | 1440 × 900 | Scoped linked ticket | [Support](../../../.local/korvnt-release/captures/linked-ticket-1440.jpg) |
| Website inventory/detail | 430 × 931 | Narrow inventory task | [Narrow asset](../../../.local/korvnt-release/captures/asset-final-430.jpg) |
| Support conversation | 430 × 931 | Narrow conversation task | [Narrow ticket](../../../.local/korvnt-release/captures/ticket-final-430.jpg) |
| Customer configuration | 1440 × 900 | Northline's distinct permitted workspace and blue accent | [Northline](../../../.local/korvnt-release/captures/customer-config-final-1440.jpg) |
| Signed intake | 1440 × 900 | Real local authenticated verification event | [Signed source](../../../.local/korvnt-release/captures/signed-ingestion-final-1440.jpg) |
| Audit | 1440 × 900 | Verification activity | [Audit history](../../../.local/korvnt-release/captures/audit-verification-1440.jpg) |
| Final empty Operations | 1440 × 900 | Ordinary private installation, not the fixture | [Empty Operations](../../../.local/korvnt-release/captures/private-empty-1440.jpg) |
| Offline rollback | 1440 × 900 | Last successfully loaded 24-hour scope restored in empty Operations | [Offline rollback](../../../.local/korvnt-release/captures/offline-rollback-1440.jpg) |

## Access and resilience checks

| Check | Recorded result | Limit |
| --- | --- | --- |
| Keyboard | Ctrl+K search worked; Enter selection focused the replacement heading and announced the selected record through live status | Verified by browser and automated checks |
| Reduced motion | Settings preference produced the expected DOM state; reset after inspection | Browser state and adapter tests; no universal frame-timing claim |
| Reduced transparency | Solid working surfaces preference produced the expected DOM state; reset after inspection | Browser checked the application preference |
| WebGL unavailable | Passing no-WebGL unit branch retained selection, scope replacement, empty state and disposal | Actual browser GPU disable/loss was not forced |
| Narrow inventory/support | Inspected at requested 430 × 932; no horizontal overflow observed | Images are 430 × 931. Physical-device touch was not tested |
| Offline/request failure | Service was stopped while the browser changed the 24-hour window to 6 hours. The control restored Last 24 hours with the matching loaded records and a clear connection-lost notice; both private and demo views worked after restart | Browser accessibility-tree observation and passing regression. [Rollback capture](../../../.local/korvnt-release/captures/offline-rollback-1440.jpg) shows the restored scope; the transient notice had expired before the screenshot |
| Organization switch | Northline showed separate records and cleared old notes; stale responses were rejected by client tests | Does not replace the separately passing server authorization tests |
| Static/demo privacy | Passing server tests reject private file paths, cross-organization records and demo writes. A package scan checked 219 files against 15 private values from the new installation/fixture and found zero matches | [Boundary scan](../../../.local/korvnt-release/private-boundary-result.json). Dependencies were excluded; `node_modules` and `.local` credentials were confirmed Git-ignored. No existing user API keys were read or copied. No public deployment or external penetration test was performed |

A static design detector flagged the credits page's browser-default typography as flat. The page uses native browser heading sizes, so review treated that result as a detector limitation. The scanner also could not resolve the Cesium stylesheet through its local-file path because the server serves it from the installed package at runtime. That limits static scan coverage; the stylesheet loaded in the actual browser and no related rendering failure remained. This is not recorded as a clean detector pass.

## Performance record

Measurements apply to this local device and the stated datasets. Browser readiness and handler timing do not measure completion of map imagery or GPU frames. [Browser measurements](../../../.local/korvnt-release/performance-browser.json), [server reducer measurements](../../../.local/korvnt-release/performance-server.json).

| Context | Actual result |
| --- | --- |
| Device | AMD Ryzen 7 5825U, 16 logical processors, 31.4 GiB memory, AMD Radeon graphics |
| Runtime | Windows 10.0.26200; Node 24.19.0; ChatGPT in-app browser; `http://127.0.0.1:4547`; 22 November 2026 |
| Browser dataset | Isolated demo: 4 assets, 1 source, 6 events in the current window and 1 older comparison event |
| Warm navigation to workspace ready | 299.7 ms, one recorded warm-load sample |
| Local incident selection | 9.9 ms and 8.2 ms, two recorded samples |
| Earlier browser samples | First page sample 678.4 ms; private workspace ready 755.4 ms; private selection 13.6 ms. Cache state was not recorded for these earlier samples; they are not a controlled comparison |
| Server dataset | Synthetic in-memory snapshot reducer: 4 assets, 1 source, 1000 events; returned page of 100 |
| Server sample times | Five post-warm-up samples: 1.223, 0.474, 0.452, 0.519 and 0.381 ms; median 0.474 ms |
| Server exclusions | Excludes HTTP, SQLite I/O/decryption, network, DOM, imagery and GPU; not an end-to-end request benchmark |
| Geography | 170 local JPEGs, 8,018,701 bytes, finest world resolution 8192 × 4096; renderer bounds visible paths to 48 |
| Unmeasured | GPU frame time, full cold imagery completion, physical touch-device performance, remote deployment and sustained production load |

## Remaining dependencies and release decision

The local workflow is verified with a real signed first-party HTTP delivery and synthetic investigation/support records. Ordinary Operations remains empty and unconfigured. External provider enrollment, authorized real-host checking, remote TLS/ingress acceptance, external message delivery, attachments, enforcement, automated retention and online credential/vault rotation tooling remain outside this delivery. Operational ownership, backup/restore and customer acceptance are covered in [backend operations](backend-operations.md) and [customer onboarding](customer-onboarding.md).

**Decision:** verified for private local review, with the limits above. The final normal installation is served by a hidden persistent Node process, PID 6888, listening only at `127.0.0.1:4547`. The private browser tab remains on empty Operations; a separate read-only demo tab remains available. Both were observed working after the final restart. No public or production release is authorized by this verification record.
