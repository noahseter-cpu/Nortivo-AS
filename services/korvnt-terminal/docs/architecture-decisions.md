# KORVNT Terminal: architecture decisions

22 November 2026. First private release, additive to Nortivo at `dab266021ff1dacd5a826cfe926b99fccf9db4ae`.

## Product boundary

KORVNT Terminal is a separate operational application. It does not replace the KORVNT public website, public enquiry inbox, Nortivo administration, Portfolio or the investment terminal. No production branch is pushed, no DNS is changed, no production database is migrated and no real response action is performed by this build.

Primary navigation, in order: Website security, Security incident map, Client support tickets. The map is the opening view. Investigations, source setup, evidence, exports and settings are contextual or secondary. Website/network/API share an organization-owned asset model.

The initial supported deployment is one maintained Node 24 service with SQLite and a separate persistent private directory, bound to loopback for this delivery. It is not a static Netlify deployment: database state, authentication, source ingestion and bounded checks require the service. A future remote customer deployment needs TLS termination, host/origin validation, secret management, operating ownership and backup/restore validation. Air-gapped/on-premises/every-cloud compatibility is not claimed.

## Identity and authorization

The existing public KORVNT customer endpoint supplies guest enquiries, not organizational membership. Nortivo staff administration is parent-host-bound and requires named MFA; it is not weakened or repurposed.

The private service therefore has a separate local identity store, opaque sessions, MFA and organization grants. Existing password, audit, rate-limit and cryptographic patterns are reused where their contracts fit. Organization selection is input, never an authority. Every read and mutation resolves a current membership and capability on the server, including keyed lookups, search and related records. Managed support scope must be explicit and time-bounded. A service credential is distinct from a user membership.

Private notes remain internal. Customer-visible ticket projections omit them. Demo reads use a separately constructed sanitized adapter; they do not filter or query private records. Demo write/response operations are not private routes with hidden buttons.

## Evidence and measures

Observed time and ingestion time are different. Ingestion does not make an old observation current. Source connection, observation freshness, configuration review and security outcome remain distinct.

An event references the organization, permitted asset, source record and evidence. Unknown coordinates remain unknown. IP geography describes approximate infrastructure location, not a human attacker. A source-to-destination curve illustrates an observed relationship, not a complete physical route. Provider-reported outcomes, observations, hypotheses and synthetic records have separate labels.

Metrics derive from the same organization, time and asset filters used for the ledger. Blocked requests are not unique attacks or resolved incidents. Confirmed recovery requires a completed record and currency; multiple currencies are not silently combined. Unavailable coverage is not evidence of safety. Screenshot numbers and demo examples are not Nortivo/KORVNT achievements.

## Globe and reference

The selected visual target is the user-supplied `KORVNT Terminal_ European Incident Map.png` (1672 × 941, SHA-256 `7b8f505d6c13d8cdeb12a47d450a346fce37999a0e27730534cdbcad88e846f5`). It is a design reference only and is never shipped as a working-canvas background.

The functional reference was studied at [`1dd007fa3e97baddc1f1c89d93dfc0b0f78a23cd`](https://github.com/bilawalsidhu/gods-eye-view/tree/1dd007fa3e97baddc1f1c89d93dfc0b0f78a23cd). Its [MIT source license](https://github.com/bilawalsidhu/gods-eye-view/blob/1dd007fa3e97baddc1f1c89d93dfc0b0f78a23cd/LICENSE) does not license all provider data. Its [local Vite middleware](https://github.com/bilawalsidhu/gods-eye-view/blob/1dd007fa3e97baddc1f1c89d93dfc0b0f78a23cd/server/standalone/vite.config.js) is a server boundary, not an API provided by a static export. The separately downloaded older archive identifies `9d5e10ddb178e42b820e0773c9f1c1601cf3aaeb`; it is not silently described as the reviewed main revision.

This package uses Cesium 1.138.0 with its Apache-2.0 notices, local geography and its own domain model. No Google, Esri, Cesium ion, weather, aviation, cable or flood feed is enabled. Imagery and vectors have their own provenance records; third-party data rights are evaluated separately from source licensing. The renderer persists across selection and view changes, bounds entities and uses demand rendering. The ledger remains usable if WebGL fails.

## Visual and interaction decisions

The graphite Earth is the canvas; the floating rail, command strip, broad contextual sheet and single dock are a coherent control layer. Stable opaque working surfaces serve tables and conversations. Amber is selection/attention, distinct from severity text and shapes. Authentic KORVNT artwork and existing Manrope/Plex assets are reused.

No automatic globe spin, scanning effect, rolling counters or unrelated particles. Pointer-driven sheet feedback is short and interruptible. Keyboard navigation and high-frequency commands respond immediately. Reduced motion preserves all information and uses instant camera/state changes; reduced transparency uses stable opaque surfaces. Exact tokens and final component measurements live with the implementation documentation.

## Integration and response boundary

The first-party signed source adapter accepts only configured, authenticated, bounded event deliveries and protected destinations. A configured secret alone does not establish successful ingestion. Website checks require verified assets and constrained HTTPS transport; a browser is not a network collector. Source configuration never authorizes blocking, scanning arbitrary hosts, sending messages, accessing another organization or changing membership.

Active automated response, provider-specific blocking, commercial network collectors, production delivery channels, AI analyst assistance and period comparison beyond retained coverage remain separate extensions. The application must show their actual unavailable or unconfigured state rather than filling gaps with pretend operations.

## Commercial boundary

US$100,000 is the proposed custom-contract target, not a purchasable application plan. Duration, included integrations, deployment scope, operating costs, support hours and renewals are unresolved. There is no checkout. Customer versions use validated configuration of the same product; unsupported hosting and engineering are separately scoped.
