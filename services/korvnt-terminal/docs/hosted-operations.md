# Hosted KORVNT Operations

This guide describes the prepared Netlify/Supabase deployment at `https://korvnt.no/operations/`. Publication, production observations and post-deployment acceptance must be recorded separately by the release owner. This document does not claim they have occurred. The earlier local SQLite instructions and release evidence describe the separate first private release and remain historical.

## Access and deployment boundary

Private Operations uses the existing named Nortivo owner account and enrolled authenticator through a separate KORVNT-only session. The owner signs in directly on korvnt.no; an existing Nortivo/Invest browser session is not forwarded or shared. The server checks the current owner account and active user on every private request. An administrator grant alone does not grant Operations access. There is one server-owned organization, `operations`; browser-supplied organization, actor or role values cannot expand it.

The existing administration contract remains in force: an eight-hour absolute session limit, MFA verified within the last five minutes with the dedicated `korvnt-operations` scope, server-side rate limits, host-only `__Host-korvnt_operations` secure session cookie and session-bound CSRF token for writes. When MFA becomes stale, sign in again with a current authenticator code. This deployment does not provision production MFA or import local review accounts, passwords, enrollment secrets, SQLite stores or local keyrings.

Private API requests are accepted only on HTTPS `korvnt.no`, with the matching Host and Origin. Writes require the exact same origin. The cookie, cryptographic CSRF purpose and persisted MFA proof scope are separate from parent administration; transplanting either site's token into the other's cookie cannot authorize a private request. Parent administration continues to reject KORVNT origins. Old Nortivo `/operations` document entries and KORVNT aliases redirect to the canonical KORVNT console, preserving only `demo=1` and explicitly replacing the fragment with `#workspace`. They do not redirect writes, assets or API requests, forward cookies or carry user-supplied private queries. The Invest host and www/alias hosts do not serve the private API. Direct calls to `/.netlify/functions/korvnt-terminal` are not the public API contract.

The browser shell, fonts, Cesium assets and local geography are public static files. Authorization protects private data and mutations. The deliberately sanitized demonstration at `/operations/?demo=1` uses the separate read-only `/operations/demo/api/` adapter and cannot query the private store or save messages/actions. Publishing the shell does not publish private Operations records.

## Configuration and build

Reuse the existing Netlify server configuration for Supabase, named administrator authentication and the KORVNT vault. Relevant names are `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `KORVNT_VAULT_KEYS`, `KORVNT_VAULT_CURRENT` and the existing administrator security configuration. Their values stay in Netlify; do not copy them into this package, generated files or a new local environment file.

The new switch is nonsecret:

| Netlify context | `KORVNT_OPERATIONS_ENABLED` |
| --- | --- |
| Production | `true` when this deployment is accepted for operation |
| Deploy previews, branch deploys, local/default contexts | `false` |

The application mirror checks an explicit production context when one is provided. Netlify does not guarantee the build-only `CONTEXT` variable in Functions; without it, the mirror also requires the fixed project's `SITE_ID` and an approved project URL. The activation value remains scoped to Production, with false values for all other contexts. See [Functions runtime variables](https://docs.netlify.com/build/functions/environment-variables/). The scheduled monitor and API use the explicit feature switch. Disabling it stops new Operations intake, scheduled observations and API access; it does not erase stored records.

The existing Netlify build command remains `node scripts/build-locales.mjs`, publishing `dist`. It now invokes `buildKorvntTerminal()` to generate `dist/operations`. To build the console alone from the checkout root:

```powershell
npm ci
node scripts/build-korvnt-terminal.mjs
```

The builder copies an explicit browser-file list, approved static assets and Cesium 1.138.0. A manifest records public file paths, sizes and SHA-256 hashes. It does not bundle server code or a private database. `data-operations-base="/operations"` prefixes app requests, fonts, imagery and Cesium resources; the local console retains its empty base path. Keep the `/operations/api/*` and `/operations/demo/api/*` native function routes, private/no-store headers, CSP and canonical KORVNT-host routing together with the build.

The ownership proof is the public file `dist/.well-known/korvnt-verification.txt`. Its exact content must match `OWNERSHIP_PROOF` in `netlify/korvnt-terminal/hosted.mjs` on all three permitted hosts. It is a public proof value, not a provider credential. An accepted build alone does not prove that each live host serves it.

## Protected remote persistence

The hosted adapter uses asynchronous Supabase product storage, with no local-file or sample-store fallback. It uses the existing `product_records` table and `audit` namespace under the reserved Operations owner ID and the `korvnt-terminal:v1:operations:` key prefix. It creates no browser database access grant. Existing RLS is forced, public/anonymous/authenticated table and RPC access is revoked, and only the server service role can use the required operations. No new namespace or schema migration is required by this adapter; the existing product RPCs must already be available.

Records are encrypted with the existing KORVNT vault. The authenticated encryption context binds organization, family, record ID and reserved owner. The adapter verifies the returned owner, address, version and envelope before exposing a record. Server credentials are separate from end-user authorization and must remain server-side.

Private mutations stage their domain changes, scoped audit records and idempotency receipts together. A shared revision and per-record expected versions are committed through the existing atomic compare-and-swap transaction. A conflict returns a retry response rather than partially saving a ticket or note. Retry the same unchanged operation with its original request ID; a changed body with that ID conflicts. An export is withheld if its required audit commit fails.

Bounds include a 16 KiB API body, 32 changed rows per commit, approximately 170 KiB per application record, 100 case actions/exports per UTC day and 300 tickets or investigations per family. Reads are bounded by family, including 2,000 event/incident rows, and expose partial coverage. The existing product store also limits the reserved owner to 50,000 records and 100 MB. Reaching a limit is not evidence that all activity has been collected.

Seven-day logical expiry hides expired history immediately from Operations reads. Events expire seven days after their observation; ordinary case, audit and receipt records receive a seven-day expiry when written. Assets, source configuration and the shared revision remain persistent. Receipts and replay are therefore bounded, not indefinite guarantees. A later case write does not restore expired source evidence.

The scheduled worker physically prunes up to 256 expired rows per run, restricted to this namespace, reserved owner and exact prefix. Cleanup is awaited, uses bounded HTTPS requests and rechecks expiry during deletion. With a ten-minute schedule, backlog, failed runs or storage outages can delay physical removal beyond logical expiry. It does not prune unrelated product data. Supabase backups and their retention remain an operator responsibility; disabling Operations does not delete backups or provide an immediate purge.

## Sources and what they establish

| Input | Supported coverage | Limit |
| --- | --- | --- |
| Nortivo application access audit | Sanitized decisions from instrumented first-party security-core administration, ticket and conversation paths | Sampled application decisions, not all traffic |
| KORVNT application access audit | Sanitized decisions from the instrumented KORVNT service/conversation paths | Sampled application decisions, not firewall or network telemetry |
| Owned website observer | Public ownership proof plus HTTPS HEAD/TLS observations for `nortivo.no`, `korvnt.no` and `invest.nortivo.no` | Point-in-time website checks |
| Invest product API | Inventory entry only | The stock/ETF product's full authentication/request stream is not instrumented; API source remains unconfigured |

The audit mirror accepts only the structured security-core schema: time, decision, route identifier, status, approved reason, request reference and optional duration and HMAC-pseudonymized subject/client identifiers. It rejects arbitrary metadata. Raw IPs, emails, names, URLs with user data, request/response bodies and credentials are not forwarded. Pseudonymous identifiers still warrant private handling. The existing audit sink runs first; a mirror failure is isolated and cannot change the protected operation's result.

Sampling is durable across instances: at most 20 accepted observations per business per five-minute bucket and 300 per business per UTC day, including at most one allowed observation per event/route in a bucket. Duplicate records do not create a second event. The mirror has a 1.25-second default deadline and reports sanitized `operations_telemetry_unavailable` failures. These limits deliberately omit records. Counts show stored observations only.

An application denial can be an authentication, origin, CSRF, permission or rate-limit decision. It does not identify a confirmed attack or demonstrate perimeter enforcement. Hosted metrics label the relevant total **Application denials**. Original observation and ingestion times remain separate; a successful workspace refresh does not make an old observation current.

Both these sources and the website checker leave source/destination coordinates unknown. Their events remain available in the ledger and evidence views without invented globe paths or attacker attribution. Network inventory, external collectors, full API authorization verification, external mail, attachments and enforcement are not enabled by this deployment.

## Scheduled website observations

`netlify/functions/korvnt-monitor.mjs` exports the native schedule `*/10 * * * *`. Netlify evaluates schedules in UTC and runs them automatically only for published deploys. Scheduled functions do not have a production URL invocation route; an authorized manual acceptance run uses the function's **Run now** control. Netlify documents a 30-second execution limit; this observer bounds its work to 25 seconds. See [Netlify Scheduled Functions](https://docs.netlify.com/build/functions/scheduled-functions/).

Each run first performs bounded expiry cleanup, then checks the three fixed hosts concurrently. It requests `/.well-known/korvnt-verification.txt` over HTTPS and requires HTTP 200 with the exact proof. Only then does it issue `HEAD /` and record HTTP status, CSP/HSTS header presence, TLS certificate validity and its SHA-256 fingerprint. Transport enforces port 443, verified TLS, public DNS addresses pinned for the connection, bounded DNS/request time, response-size limits and no redirect following. Request input cannot supply additional hosts.

Durable commits run sequentially and deduplicate each host's ten-minute slot. A missing proof or failed TLS/HTTP observation produces an actual failed-check event and source/run health, rather than a successful website result or an attack claim. The source may be connected because the observer reported a failure; inspect `lastRun`, `lastError` and each asset's `lastCheck` before interpreting health. A healthy HEAD response and present headers cover those observations only.

Inspect Netlify scheduled-function logs, next-run status, source observation/ingestion timestamps and per-host results. A sanitized `operations_monitor_unavailable` failure means the run did not complete; do not infer success from the schedule existing. This job has no external provider subscription, while Netlify function usage, Supabase storage/egress and operational work use the existing services' limits and costs.

## Refresh, recovery and acceptance

The signed-in browser performs a bounded snapshot read every 45 seconds while the page is visible. It applies source status and an unseen-record count only. It preserves the selected incident, map geometry, drafts, viewed snapshot and frozen replay. **Latest** explicitly loads available newer records. Hiding the page, changing scope or leaving the workspace cancels the old refresh. A failed refresh reports connection loss rather than replacing evidence with an empty successful result. This is polling, not a full live network subscription.

Before accepting the hosted deployment, record the deployed revision and verify:

- The three live proof URLs return the exact expected value, and the scheduled function is present with the expected next run.
- Anonymous, non-owner, foreign-host and stale-MFA requests cannot read private records; a missing/wrong CSRF token cannot mutate them. Use the already enrolled named owner for the authorized check.
- A real instrumented source delivery and an actual website observation appear with their source, evidence and timestamps. Confirm duplicate delivery/slot behavior and an inspectable failure path.
- An investigation, note and linked ticket survive reload, while a conflict/retry cannot create duplicate records or a partial audit. No reply is described as external delivery.
- New-record indication preserves the selected/replay context until Latest is chosen; the demo remains separate and read-only.
- Logical expiry, bounded physical cleanup, sampling and partial coverage are visible in operating expectations, and storage/authentication failures fail closed.

Do not use final test totals, production source counts or successful publication language until the release owner has the corresponding output. Existing owner/MFA recovery, credential rotation and Supabase backup procedures remain authoritative. Do not self-provision production identities or replace existing vault keys as an Operations recovery shortcut.
