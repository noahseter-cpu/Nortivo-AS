# Nortivo public refinement — 22 November 2026

Completed locally from production commit `3fa95388a4cfc204d7d274e3d7ecebef1176e45d` on `codex/nortivo-public-refinement-20261122`.

The adopted brief explicitly excludes publishing, deployment, DNS and activation of external services. None of these actions were performed. The existing production website remains unchanged.

## Running result

The isolated preview uses port 4572 and synthetic local fixtures:

| Page | English | Norwegian |
| --- | --- | --- |
| About | http://nortivo.localhost:4572/en/about/ | http://nortivo.localhost:4572/nb/about/ |
| Parent Security | http://nortivo.localhost:4572/en/security/ | http://nortivo.localhost:4572/nb/security/ |
| Invest | http://invest.localhost:4572/en/ | http://invest.localhost:4572/nb/ |

Start from this checkout with `node scripts/preview-master.mjs --fixtures --port 4572` if the preview is no longer running. This preview does not load production credentials or send real support emails.

## What changed

About retains its architectural identity, with a clearer route into actual work, a four-step explanation of the process, a large Arc screenshot, offset Lune artwork, current Invest/KORVNT context, a readable historical timeline and an integrated founder disclosure. Existing facts, demonstration labels and the November 17 review period remain intact.

The parent Security page introduces KORVNT through its authentic identity and approved aperture artwork. An ivory five-service directory leads to the independent website. Control scope and tested-locally, partial-coverage and production-verification distinctions remain visible. The existing local report-draft helper is unchanged.

Invest distinguishes Terminal Pro, manual Portfolio records and separate development requests. The original terminal image remains intact, with explanatory captions outside it. Plans use the existing catalog, including annual upfront billing and actual purchase availability. The homepage links to dedicated request, tracking, support and question destinations.

## Audit fixes

| Finding | Result |
| --- | --- |
| About heading clipping | Deliberate wrapping and narrow-phone header spacing in both languages. |
| Skip link below header | Raised above the header; first-Tab visibility confirmed in the browser. |
| Retired report Security link | Localized report footers now link to KORVNT; report values and calculations unchanged. |
| Contact horizontal overflow | Removed the overflowing introduction geometry and corrected the header at 320px. |
| Enquiry follow-up loses context | Opens the lookup tab with a one-use, 15-minute same-tab handoff; email stays out of the URL. Modified/new-tab clicks retain normal link behavior. |
| Archive looks current | Studio and website-service pages now identify earlier work and route current website enquiries to KORVNT. |
| Duplicate Arc footer link | Removed the duplicate destination. |
| Misleading Reviews label and older tone | Feedback/Tilbakemeldinger label and neutral styling; no customer evidence invented. |
| Locale/discovery gaps | Added the six missing indexable localized archive/Arc URLs and localized root Security/report routing. |

## Ownership and motion

- About authoring: `dist/about/index.html`, page-only `about-refinement.css/js`, canonical locale dictionaries.
- Parent Security authoring: `scripts/public-pages/security-parent.mjs`, page-only `security-parent.css/js`.
- Invest authoring: the home branch of `scripts/public-pages/invest.mjs`, page-only `invest/home-refinement.css/js`.
- Shared controllers only gained explicit, page-specific readiness markers after successful menu initialization. Their existing application behavior is preserved. Real fallback navigation remains visible if enhancement fails.
- Motion uses brief image settling, service/action feedback, milestone emphasis, 200ms interruptible disclosures and an optional 180ms preview-dialog entrance. Keyboard disclosure transitions and reduced-motion paths are immediate. Essential content is visible without animation.
- No libraries, background video, WebGL or invented activity were added. Neither terminal imports the new marketing assets.

Regenerate with `node scripts/build-locales.mjs --public-only`. Default build behavior is unchanged; this opt-in path preserves generated applications.

## Verification

- Full final test suite: **526 passed, 0 failed**.
- Read-only local link check: **154 URLs returned 200**, 280 fragment checks, no missing scoped links/assets/fragments. External destinations and protected application paths were excluded.
- EN/NB responsive matrix: 320, 768, 1024 and 1920px. Final confirmations resolve the narrow About header issue; Contact was additionally verified at 320 and 390px. Desktop comparison captures use the same 1280px browser viewport.
- Browser checks: keyboard skip link, menu/Escape/focus return, About biography disclosure, locale/section continuity, sticky-header anchor clearance, Security control disclosure and synthetic local report generation, terminal enlargement/Escape/focus return, catalog prices and closed-purchase state.
- Script-blocked browser checks: About and Invest retain real fallback navigation and readable page content. Runtime-abort tests also verify that incomplete controllers do not hide the fallback.
- Reduced-motion branches: isolated VM tests for all three page helpers, plus stylesheet/source checks. These do not establish real OS preference propagation or compositor behavior.
- Protection proof: **1,022 protected files unchanged**, eight nonhome Invest renders unchanged, four standalone KORVNT renders unchanged, report functions/data unchanged. Homepage content/behavior is preserved apart from the bounded Feedback footer-label fix.
- Mechanical design detection completed. Token/ramp and warm-ivory advisories were assessed against the pinned identity; heuristic light-on-ivory warnings were checked against computed scoped text/background styles rather than treated as browser contrast measurements.

Evidence is in this checkout’s ignored `.local/refinement-qa/`: `REVIEW.md`, before/after screenshots, final responsive confirmations, link results, test output, reduced-motion/readiness review, computed contrast samples and boundary hashes.

## Limits

This is local verification, not a production release. No real enquiry was sent, purchase opened, provider connected, or authentication setting changed. Successful contact-to-lookup transfer is covered by synthetic tests; the local preview deliberately disables legacy email submission. Root locale redirects are handler-tested because the preview does not emulate the Netlify edge runtime. Physical-device, screen-reader and OS reduced-motion testing remain outstanding; no accessibility certification is claimed.
