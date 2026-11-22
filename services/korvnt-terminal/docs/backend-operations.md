# Private backend and deployment

## Run the local installation

Use Node 24 and the installed package dependencies. Run the commands from `services/korvnt-terminal`.

```shell
node scripts/setup.mjs
node server/index.mjs --port 4545
node --test test/server*.test.mjs
```

Open `http://127.0.0.1:4545/` for the private sign-in screen or `/demo/` for the recorded example. The installer creates the ignored directory `<checkout>/.local/korvnt-terminal-private` with one administrator, one Operations membership, empty inventories and an unconfigured source. The emitted file path identifies the private enrollment handoff. The handoff contains the random initial password and TOTP enrollment secret. Transfer these to the operator and their authenticator using the organization's existing approved procedure, then secure or remove the handoff according to its credential policy. Subsequent setup refuses to overwrite a populated directory. The application opens an installation on the first private API request. Demo requests run without opening any private database.

For an isolated synthetic review run `node scripts/setup.mjs --fixture --data-dir "<new private directory>"`, then `node server/index.mjs --data-dir "<same private directory>" --port 4545`. The private `fixture.json` handoff contains an `accounts` array, including role, email, password and privileged TOTP enrollment, and a `source` handoff for the signed adapter. Fixture mode creates Operations, Northline Verification, sample records, an administrator, analyst, support user, viewer and customer. Only the administrator and analyst have additional expiring customer grants. The analyst's customer role is support. The demo adapter uses its own fixed example records and period ending 20 November 2026 at 12:00 UTC. The private fixture timestamps use setup time.

## Identity, scope and roles

The private package reuses the repository's scrypt password verifier, opaque session verifier and authenticated-encryption vault. The installation owns its own keyring, identity records and database. Every private record address includes organization, family and ID. The vault binds ciphertext to all three. Every request resolves the principal and current grants again. Disabled identities, expired or revoked grants and revoked sessions lose access on the next request. Organization IDs and actor names supplied by a client have no authority.

Privileged sign-in requires a TOTP code. A successful step cannot be used twice. Sessions have an eight-hour absolute expiry, a hashed database credential and an HttpOnly, host-only SameSite=Strict cookie. Authenticated writes validate an exact Origin and a session-bound CSRF token. The supported HTTP service accepts the exact configured loopback authority. A future HTTPS service requires deployment-specific secure cookie, proxy, origin and network validation.

| Role | Permitted work in its organization |
| --- | --- |
| Viewer | Read the workspace and search. Personal source IPs and provider evidence are removed specifically from the customer projection. |
| Customer | Read the customer workspace, open tickets and record customer-visible replies. Internal notes, raw source references, IPs and event evidence are excluded. |
| Support | Read the scoped workspace and record customer-visible replies or internal ticket notes. |
| Analyst | Support work, asset registration and checks, investigations and internal investigation notes. |
| Administrator | Analyst work, scoped audit and approved exports. Local installer authority controls provider enrollment and managed grants. |

Apply a bounded support grant from the account that operates the service. Both the identity and customer organization must already exist. The local command accepts support or viewer for at most thirty days. Privileged users need MFA. Revoke with the same organization and subject. A primary customer membership cannot be replaced by a managed grant.

```shell
node scripts/setup.mjs --data-dir "<private directory>" --grant --org "<customer ID>" --subject "<existing subject ID>" --role support --expires "<future UTC ISO date>"
node scripts/setup.mjs --data-dir "<private directory>" --revoke --org "<customer ID>" --subject "<existing subject ID>"
node scripts/setup.mjs --data-dir "<private directory>" --configure "<one organization configuration JSON file>" --org "<organization ID>"
```

The installer validates an organization's configuration against version 1, confirms referenced asset-group members and records changes. Configuration can disable modules and change presentation or workflow defaults. Valid membership and capability checks still apply to records and mutations. Membership changes, first managed access per session and organization, exports, source enrollment and operational mutations write scoped audit records. If a required audit write fails, an export is withheld and transactional mutations roll back.

## Persistence and operations

SQLite uses WAL, bound parameters and immediate transactions. Domain records, message content, private source handoffs, TOTP profiles and idempotency responses are sealed. Lookup keys for email and rate buckets use installation HMACs. SQLite still exposes organizational identifiers, family, timestamps, membership relationships and hashed session metadata to the installation operator. Disk-level encryption and protected host backups remain the operator's responsibility. Configured keys live separately from the database within the private directory. Setup restricts the Windows directory ACL to the current user and SYSTEM. On POSIX the directory must be owner-only. Someone with host-level access to both the key and database can read the data.

The supported deployment is a single loopback Node process and a persistent private SQLite directory. Stop the process before copying the database, WAL/SHM sidecars, private config and any still-required enrollment files as one encrypted backup. Restore into a new owner-restricted directory and use an isolated port. Verify authenticated access, organization counts, evidence references, one scoped ticket and application-level decryption. Never publish a backup or store it with static web assets. Stop the service before offline recovery or deletion. Remove the entire dedicated directory only when destruction of that installation is authorized, with the backup lifecycle handled separately.

Retention settings record an agreed manual policy. An automatic retention job, online vault-key rotation, self-service enrollment/recovery and individual-record purge tooling remain pending. Avoid changing the vault key on an existing database. Revoke an exposed identity's sessions and disable its account under controlled local maintenance. Restoring compromised keys requires a reviewed migration or fresh installation. The source handoff can be replaced by a newly enrolled source. Revoke the old route with `node scripts/setup.mjs --data-dir "<private directory>" --org "<organization ID>" --disable-source "<source ID>"`. The transaction disables the route, removes its private credential and retains its historical evidence. Production TLS, HA, federation, multi-process deployment and remote operator access need separate acceptance.

## Source intake

The installed first-party adapter accepts bounded authenticated JSON for an explicit list of owned assets in one organization. The local installation operator records the permitted input and controls the signing handoff.

```shell
node scripts/setup.mjs --data-dir "<private directory>" --source --org "<organization ID>" --asset "<owned asset ID>" --name "Owned gateway intake"
```

The command writes a private source handoff with an opaque source ID, endpoint and random secret. Give the handoff to the authorized sending process through its existing secret mechanism. Keep the listener on loopback. An external provider requires a separately reviewed ingress architecture.

Send POST JSON to `/api/hooks/<source ID>`. Set `X-Korvnt-Timestamp` to Unix seconds. Set `X-Korvnt-Signature` to lowercase hexadecimal HMAC-SHA-256, keyed by the handoff secret, over the UTF-8 bytes of `sourceId + "." + timestamp + "." + exactJsonBody`. The timestamp must be within five minutes of server time. Browser origins and cookies reject a delivery. Use an immutable provider record reference. Repeating the same observation returns the original event ID. Reusing the reference for changed fields returns a conflict. Records up to 31 days old can arrive without advancing the observation timestamp artificially.

Required event fields are `sourceRecordRef`, `assetId`, `observedAt` in UTC ISO format, `title`, `severity` and `outcome`. Supported optional fields are `blockedRequests` for a reported block, `sourceIp`, `sourceLocation` and a short `explanation`. A location carries coordinates, label, precision and derivation. Omit unknown locations. The adapter derives the incident, organization, source and destination server-side. It accepts small structured observations. It has no traffic-control or provider-enforcement capability. A provider-reported block remains attributed to that source. Source enrollment, accepted ingestion, observation freshness and security outcome are distinct states. Agreements for a third-party provider, its costs and its redistribution rights remain prerequisites for a separate integration.

The body limit is 16 KiB. Source intake allows sixty deliveries per source per minute and 120 per client per minute. A client should retain a pending observation until a successful receipt, back off with jitter on 429/503, and stop for schema, ownership, signature or conflicting-reference errors. Confirm the source's last ingestion and observation times independently. The product sends no replies by email. Customer-visible messages and internal notes are durably recorded in their respective scoped ticket.

## Owned website checks

Register a website by its exact public hostname. Whitelist that hostname in the installation's private `websiteHosts` array, preserving all existing key material, while the service is stopped. Place the server-generated verification token at `/.well-known/korvnt-verification.txt` on that hostname with an HTTP 200 response. The owner or analyst verifies the token before any regular check. The proof request and subsequent HEAD check use port 443, strict TLS, bounded DNS and connection timeouts, bounded responses and a pinned public address from the vetted DNS result. The checker refuses redirects, mixed private/public DNS answers, unapproved names and private or special-purpose addresses. It never forwards a browser cookie and never stores arbitrary response bodies.

A completed check records response status, verified certificate validity/fingerprint and presence of CSP/HSTS headers. The result describes one observation. A failed check preserves prior evidence, records the failed attempt and returns an unavailable indication. Network and API assets require an authorized signed event source. The service does not discover networks, test API authorization, continuously monitor websites, or trigger active responses.

## Read and reporting boundaries

Queries cover a 24-hour default window with a 31-day maximum. Event pages contain 100 records in stable timestamp and ID order. A single view inspects at most 2,000 windowed events, 500 assets, 100 investigations, 100 tickets, 100 sources, 500 recovery records and 100 audit records. The response exposes partial coverage when a limit truncates the underlying selection. Narrow the period or scope before relying on a partial total. Search returns up to 50 accessible results. Scope-specific private reads allow 120 requests per subject and organization per minute. Writes allow 90 per minute, exports 10. Attachments, asynchronous jobs, subscriptions, external delivery, arbitrary SQL and background actions have no application endpoints.

Current coverage counts systems whose latest observation has a linked, configured source with fresh evidence and ingestion in the last 24 hours. The metric carries its own as-of time. Replay event counts, reported blocked quantities, resolved incidents and verified currency totals use their recorded periods. Missing blocked quantities remain unavailable. Currency groups remain separate and require a settlement evidence reference. Real verified recovery input is outside this first adapter. Supporting IDs identify the actual assets, events, investigations or recovery records. Direct detail routes and all projections enforce the same membership, module and role filters.

`createKorvntServer({dataDir,host,port,now,webRoot,websiteTransport})` returns a Node `server`, `origin`, an in-process `handle(Request,{clientId})` and async `close()`. Construction never starts a listener. The injected clock and HTTPS transport are used by isolated tests. The HTTP server derives the rate-limit client from its socket. It never trusts forwarded-IP headers.

