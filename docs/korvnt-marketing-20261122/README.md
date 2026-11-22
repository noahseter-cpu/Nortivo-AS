# KORVNT approved marketing implementation — local only

The owner's complete brief is implemented on branch `codex/korvnt-approved-marketing-20261122`, based on published commit `13bedee56ae55ea4bc0248ca8eb347899c57f6ea`. This work is local only: no push, deployment, DNS change, account provisioning or external-service activation is part of this release.

The selected visual authority is `design-references/korvnt-marketing-20261122/approved.png` (1024 × 1536). It supersedes earlier KORVNT marketing concepts. It does not supersede either protected application's design or behavior.

## Preview

From this checkout:

```powershell
npm ci --ignore-scripts
node scripts/build-public-pages.mjs
node scripts/preview-master.mjs --fixtures --port 4562
```

- English: `http://korvnt.localhost:4562/en/`
- Norwegian: `http://korvnt.localhost:4562/nb/`

The existing combined preview uses its own synthetic SQLite records, local keys, mail capture and blocked external providers. Enquiries and support messages in this preview stay in the local fixture store. Its Operations document links navigate to the existing HTTPS application; it does not proxy application APIs, credentials or sessions.

## Composition and existing journeys

The homepage follows the selected architectural hero, staggered ivory introduction, offset terminal exhibit, numbered ivory service directory, connected enquiry area and shallow black footer. The terminal exhibit uses the actual public demonstration screenshot twice: the main exhibit and a magnified crop of the same file. Captions remain real HTML and identify sample data and restricted private access.

KORVNT currently has bilingual homepage documents with existing section destinations, not separate service/about/contact/support pages. The implementation keeps `#services`, `#service-*`, `#about`, `#needs`, `#enquiry`, `#track`, `#support`, `#framework`, `#privacy` and the local report-draft tool. It does not introduce duplicate page routes.

The Website security disclosure explains an illustrative scope review; it does not claim that a scan occurred. The enquiry form retains its existing fields, privacy explanation, server acknowledgement, private reference handling and tracking. Retry behavior keeps the submitted command and fields until a definitive response is received. Human availability and automated security coverage are not invented.

## Source ownership

- `scripts/public-pages/security.mjs`: bilingual marketing markup; the parent security-page branch remains separate.
- `services/security-core/preview/styles.css`: the new visual system is scoped to the KORVNT marketing body.
- `services/security-core/preview/preview.js`: local presentation, section navigation, language context and keyboard menu behavior.
- `services/security-core/preview/enquiry.js`: the existing marketing enquiry/tracking integration and its visible states.
- `scripts/build-public-pages.mjs`: existing public-page generation and public-image copies for the standalone reference.
- `scripts/preview-master.mjs`: local-only document navigation to the unchanged HTTPS Operations entry points.
- `netlify/routing/application-routes.mjs`: only four exact public marketing image names are added to the existing asset allowlist; application route decisions are unchanged.

Nortivo's main website, Invest, the trading application, KORVNT Operations, authentication, permissions, billing, private storage, live collectors and production configuration are outside this implementation.

## Imagery and motion

The existing aperture is reused as responsive JPEGs at 960 and 1586 pixels. The supplied actual demo screenshot remains unchanged. The process illustration is a new abstract titanium artwork, not an operational diagram or result; it is labelled as an illustration. Its transparent responsive PNGs are 768 and 1448 pixels, with 1448 × 1086 intrinsic dimensions. The transparent version avoids an ivory rectangle around the object. Provenance and the generation prompt are recorded in `asset-provenance.json`.

Motion is limited to scoped feedback, service disclosure and product-detail emphasis. Text and controls remain usable without motion. No application code or decorative WebGL is loaded into the marketing page.

## Verification

See project-root `design-qa.md` for the final visual comparison, responsive checks, fixture journeys, screenshots and remaining physical-device limitations. The previous cross-product report is preserved in `previous-release-design-qa.md`.

The supplied Palantir research informs chapter variety, evidence captions and scope diagrams. KORVNT's selected image remains the visual authority. No Palantir artwork, claims or customer evidence is copied. Source links: [Foundry](https://www.palantir.com/platforms/foundry/), [Ontology](https://www.palantir.com/platforms/ontology/), [AIP](https://www.palantir.com/platforms/aip/), [Airbus](https://www.palantir.com/impact/airbus/).
