# KORVNT Terminal

Private security operations application for KORVNT Operations, with customer workspaces configured from the same product. This package is an additive local release. It does not change the public website, investment terminal, production data, DNS or deployed routes.

The default installation starts with an empty private Operations workspace and an unconfigured source. Demonstration records are available through an isolated read-only adapter. No external commercial security source is connected by this release.

For the KORVNT-host `https://korvnt.no/operations/` deployment contract, see [hosted Operations](docs/hosted-operations.md). The instructions and first-release evidence below describe the separate local installation.

## Run locally

Use Node 24 or later with its built-in SQLite support. Keep this package in the checkout: it imports the repository's existing security and cryptographic modules. Run these commands from `services/korvnt-terminal`:

```powershell
npm ci
node scripts/setup.mjs
node server/index.mjs --port 4545
```

Open `http://127.0.0.1:4545/`. Setup prints the path to a private enrollment handoff containing the initial administrator credentials and MFA enrollment information. Enroll an authenticator and sign in with the current code. Keep that file private; its contents do not belong in source, screenshots or support tickets. Setup refuses to overwrite a populated installation.

The default store is `<checkout>/.local/korvnt-terminal-private`. It contains encrypted application records, key material and local identity state. Protect and back it up as described in [backend operations](docs/backend-operations.md).

Port 4545 is the application default. The current local handoff can use port 4547 with the same private installation:

```powershell
node server/index.mjs --port 4547
```

Then open `http://127.0.0.1:4547/`. Use the exact `127.0.0.1` address and chosen port; the service validates its Host and Origin and binds only to IPv4 loopback. Stop an existing process before restarting that installation. No build step or static hosting service is required.

## Review the demonstration

At the selected port, open `/?demo=1` or `/demo/`. For the 4547 handoff, use `http://127.0.0.1:4547/?demo=1`.

The banner says **Demo data**. These deterministic records use a period ending 20 November 2026 at 12:00 UTC. They demonstrate investigation, asset focus, recorded replay, related systems and linked ticket navigation. They are not KORVNT customer incidents, live monitoring or company achievements. Demo requests use `/demo/api/`, omit credentials and never open the private database. The API rejects writes; demo replies, notes and response actions cannot be sent or executed.

For persistence and role verification, create a separate synthetic private installation:

```powershell
node scripts/setup.mjs --fixture --data-dir "../../.local/korvnt-terminal-review"
node server/index.mjs --data-dir "../../.local/korvnt-terminal-review" --port 4545
```

The selected directory must be new and empty. Its private `fixture.json` handoff contains synthetic review accounts and a source handoff. The fixture includes KORVNT Operations and Northline Verification with bounded customer access grants. It is a verification dataset, separate from both ordinary Operations and the public read-only demonstration. Do not populate the final empty Operations installation with review records.

## Connected work

Primary navigation is Website security, Security incident map, then Client support tickets. The incident map opens first. Websites, networks and APIs share an authorized asset inventory.

- Select a located event on the globe or any event in the ledger. Inspect the explanation, source, destination, outcome and evidence; open the affected system or linked ticket and return to the same incident and time scope.
- Authorized analysts can register assets, verify an owned website, run a bounded HTTPS observation and persist investigation notes. A verified, explicitly allowed hostname is required before a website check.
- Authorized users can create and link tickets. Customer-visible replies and internal notes are distinct. Confirmation means recorded in the private ticket; external email delivery is unconfigured. Attachments are not supported in this release.
- Recorded replay, event filters, metrics and the ledger use the same scope. A comparison reads the preceding explicit period in the same scope and reports missing coverage. It cannot create unavailable history.
- Source setup supports a real first-party signed webhook for existing owned assets. No remote ingress, network collector, automatic discovery or traffic enforcement is enabled. Exact enrollment, signing, retry and destination requirements are in [provider capabilities](docs/provider-capabilities.md).

The globe uses a local Cesium renderer and local geography. Source IP locations are approximate infrastructure geography; a curve shows the recorded endpoint relationship. Unknown location remains accessible in the ledger. See [geography and attribution](docs/geography.md).

## Customer configuration

[Configuration examples](config/examples.json) contain version 1 objects for Operations and a synthetic Northline customer. Both use the same application code and components. Save one organization's object as a separate configuration JSON file, then apply it to an existing organization:

```powershell
node scripts/setup.mjs --data-dir "<private directory>" --configure "<organization configuration JSON file>" --org "<organization ID>"
```

Configuration supports workspace identity, the installed approved logo, a readable accent, enabled modules, validated asset groups, ticket priority and a manual retention policy. This release uses UTC, separate currencies and the local Node/SQLite deployment model. Configuration cannot grant access or expand role permissions. [Customer onboarding](docs/customer-onboarding.md) defines scope, access, operational ownership and acceptance. Contract duration, integration scope, costs, support hours and renewals remain unresolved.

## Verification and delivery

Run the package checks from this directory:

```powershell
npm test
```

Tests use isolated temporary installations. Test coverage and actual run, browser, capture and performance evidence belong in [release verification](docs/release-verification.md). Automated transport tests are not proof of a connected third-party provider or a real external-host check.

Read [architecture decisions](docs/architecture-decisions.md), [visual tokens and components](docs/visual-system.md), [backend operations](docs/backend-operations.md) and [provider capabilities](docs/provider-capabilities.md) before extending the installation. Remote TLS hosting, production operation, real provider enrollment, automatic retention, key rotation tooling, external message delivery and enforcement each require further work and acceptance. This delivery stays private and locally reviewable.
