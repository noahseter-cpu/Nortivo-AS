# Provider capabilities

This release implements a first-party signed intake adapter and a bounded owned-website HTTPS checker. The ordinary installation starts empty and unconnected. No external commercial security provider, firewall, network collector, API gateway or message delivery account is enrolled by the build.

Source enrollment, successful ingestion, observation freshness and a security outcome are separate facts. A reported block remains attributed to the reporting source. KORVNT Terminal does not block traffic through these adapters.

## Supported sources

| Source | Authentication and scope | What it supplies | Current boundary |
| --- | --- | --- | --- |
| First-party signed webhook | Per-source HMAC secret, server-bound organization and explicit existing asset IDs | Small structured event observations, source reference, optional source IP/location and reported request count | Real adapter code; requires operator enrollment and authenticated delivery. Loopback service, no external ingress or enforcement |
| Local owned-website HTTPS checker | Authenticated permitted user, explicit hostname allowlist and verified ownership challenge | One response status, CSP/HSTS header presence, strict TLS certificate observation and linked findings | Real bounded HTTPS transport; requires an owned public hostname and successful verification. Point-in-time check, no scheduled monitoring or general vulnerability scan |
| Isolated demonstration | No private session or provider credential | Fixed, sanitized website/network/API events, related assets, investigations, ticket conversation and recovery examples | Read-only synthetic history ending 20 November 2026 at 12:00 UTC; no private store access or real writes |
| Private verification fixture | Separate local installation with synthetic identities and source handoff | Labelled records for persistence, organization and role verification | Test/review data, never proof of a connected customer or external source |

The Sources panel displays each source's declared capabilities, status, coverage, last observation, last ingestion, commercial rights, retention, replay, rate limit, cost and outstanding setup requirements. Persisted observations may remain replayable after a source is disabled. That does not establish current coverage.

## First-party signed intake

First register the authorized asset in its private organization. Enroll a source from `services/korvnt-terminal`:

```powershell
node scripts/setup.mjs --data-dir "<private directory>" --source --org "<organization ID>" --asset "<owned asset ID>" --name "Owned gateway intake"
```

Repeat `--asset` to bind additional existing assets from the same organization; at most 100 are accepted. The installer writes a private handoff containing the source ID, permitted assets, route and random signing secret. The route is `/api/hooks/<source ID>`. Resolve it against the chosen local origin, such as `http://127.0.0.1:4547`. The secret never belongs in a browser bundle, URL, checked-in example or screenshot.

Send `POST` JSON with these headers:

| Header | Value |
| --- | --- |
| `Content-Type` | `application/json` |
| `X-Korvnt-Timestamp` | Ten-digit Unix seconds, within five minutes of server time |
| `X-Korvnt-Signature` | Lowercase hexadecimal HMAC-SHA-256 over the UTF-8 bytes of `sourceId + "." + timestamp + "." + exactJsonBody`, keyed by the handoff secret |

Do not send a browser Origin or session cookie. A delivery with either is rejected. Preserve the exact serialized body used to calculate the signature. The server derives the organization, source, incident and protected destination; sender-supplied ownership, role or actor fields have no authority.

| Field | Contract |
| --- | --- |
| `sourceRecordRef` | Required immutable reference, 1–100 characters |
| `assetId` | Required existing asset enrolled in this source |
| `observedAt` | Required UTC ISO observation time, no more than 31 days old or one minute ahead |
| `title` | Required, 2–160 characters |
| `severity` | `info`, `low`, `medium`, `high` or `critical` |
| `outcome` | `observed`, `blocked` or `allowed` |
| `blockedRequests` | Optional integer 1–10,000,000, accepted only for `blocked` |
| `sourceIp` | Optional valid IP address; omit when unknown |
| `sourceLocation` | Optional validated coordinates, label, precision and derivation; omit when unknown |
| `explanation` | Optional plain text, up to 800 characters |

The body limit is 16 KiB. Limits are 60 deliveries per source per minute and 120 per client per minute. A duplicate reference with the same observation fields returns the original event ID and `duplicate:true`. Reusing the reference for changed observation fields returns a conflict. The current signed timestamp may be renewed for a retry; the immutable observation must stay the same. An older accepted observation retains its original observed time and does not move `lastObservedAt` backwards or become current merely because it was received now.

The sender owns its durable pending queue. Retain a pending observation until a confirmed receipt. Retry transient 429/503 failures with bounded exponential backoff and jitter. Stop and investigate schema, ownership, signature and reference-conflict errors. This push adapter has no polling pagination or built-in durable sender. Workspace reads use bounded server pagination and a maximum 31-day query window.

Disable an enrolled route when replacing an exposed credential:

```powershell
node scripts/setup.mjs --data-dir "<private directory>" --org "<organization ID>" --disable-source "<source ID>"
```

Enroll a replacement and transfer its handoff through the sending system's approved secret mechanism. Disabled routes lose their credential while retaining historical evidence and an audit record.

## Owned-website verification and observation

Register the exact lowercase public hostname through the private inventory. An analyst or administrator must be allowed to register/check assets. Stop the service and add the authorized hostname to the private installation's `websiteHosts` allowlist, preserving its key material. Place the asset's server-generated token at:

```text
https://<owned hostname>/.well-known/korvnt-verification.txt
```

The proof requires HTTP 200 and an exact token after trimming. The app then permits a separate `HEAD /` observation for that verified host. Each request uses port 443, strict TLS certificate validation, the original hostname for TLS, a vetted pinned public DNS result, a three-second DNS bound and a five-second connection/request deadline. Responses have a 16 KiB header limit and 2 KiB body limit. Redirects are not followed. Private/special-purpose addresses, literal IP hosts, mixed public/private DNS results and non-allowlisted names are refused. No browser cookie or provider credential is forwarded.

A completed observation records HTTP status, CSP and HSTS header presence and the certificate validity/fingerprint when verified. Missing headers produce scoped findings. A failed check is stored as failed; an unverified or never-checked asset does not gain a successful observation. Even a successful check with no findings describes only these checks at that time. It does not validate API authorization, endpoint security, full website safety or network visibility. HTTPS observations with unknown source coordinates remain in the ledger without an invented map path.

There is no background website schedule in this release. The operator triggers checks. The checker has no third-party subscription, while host, process, storage, network egress and staff costs remain deployment responsibilities.

## Rights, retention and pending integrations

First-party intake requires authority over the sender and enrolled assets. A provider's permission to deliver, retain, replay or redistribute its data must be documented before enrolling it. This package includes no commercial provider contract, purchased feed, quota or redistribution grant. A source-code license does not supply data rights.

Private retention is local and manually operated under the configured policy; an automatic purge job is pending. Replay displays only retained records in the requested scope. Separate recovery currencies and missing-coverage notices remain visible. Synthetic demonstration records cannot enter private production totals. Basemap sources and renderer licenses are documented separately in [geography](geography.md).

Firewall/flow/DNS collectors, supported API discovery and telemetry, external ticket email, attachments, provider enforcement, automated remediation and analyst assistance remain unconnected or unfinished. Inventory is usable without claiming those capabilities. A future real source needs an authenticated connection, declared coverage/freshness, bounded ingestion and retries, rights and retention terms, operating costs, responsible owner and an acceptance delivery. Remote intake also needs a reviewed TLS/ingress deployment rather than exposing this loopback build directly.
