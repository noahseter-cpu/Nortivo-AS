# KORVNT approved marketing implementation — 22 November 2026

**Local preview:** [English](http://korvnt.localhost:4562/en/) · [Norwegian](http://korvnt.localhost:4562/nb/).

**Findings:** no remaining actionable P0/P1/P2 findings on the reviewed marketing experience. This report covers the local KORVNT marketing implementation only. The previous cross-product report is preserved in `docs/korvnt-marketing-20261122/previous-release-design-qa.md`.

## Scope and source visual truth

- Approved source: `design-references/korvnt-marketing-20261122/approved.png`, 1024 × 1536, copied from the exact image identified in the owner's brief.
- Implementation: the existing bilingual KORVNT generator and public marketing assets, served through the existing local fixture environment on port 4562.
- Base: published commit `13bedee56ae55ea4bc0248ca8eb347899c57f6ea`.
- Publication: none. Production sites, DNS, accounts and external services were not changed.
- Protected applications: no changes under `services/korvnt-terminal`, `dist/operations`, `dist/terminal`, the trading application routes/assets, `netlify/functions`, `netlify/product`, `netlify/terminal`, `netlify/security-core` or `netlify/korvnt-terminal`.
- Parent security-page HTML: byte-for-byte equal to the baseline renderer in both languages. EN SHA-256 `0137207ded87c953941b3f4dc5cb4ead30f7dcf57be1b8c3a1d7d7a5b2a5e61b`; NB `6c02d4e0e09f9d2f2c34793e2f0c72bfc44cb40d464af5ebba147692922934e3`.
- Shared routing change: four exact public marketing-image filenames only. No application-route decision, API, authentication or permission expansion.

## Comparison evidence and normalization

The source and rendered implementation were opened together in actual paired comparison images, with both columns normalized to 1024 pixels wide and each image's aspect ratio preserved. Blank space beneath the shorter reference is not treated as matching content. No screenshot was stretched.

| Evidence | State / dimensions |
| --- | --- |
| `.local/approved-marketing/comparison-first.jpg` | First complete desktop comparison: approved source left, first rendered implementation right. |
| `.local/approved-marketing/comparison-final.jpg` | Final paired comparison, 2048 × 1992. Same source and page state; process artwork fully loaded, Website security expanded, enquiry visible, secondary task panels closed. |
| `.local/approved-marketing/desktop-en.jpg` | Final English desktop full page, 1424 × 2770 image pixels, requested 1440 × 1000 CSS viewport. The browser capture excludes its scrollbar. |
| `.local/approved-marketing/nb-390.jpg` | Final Norwegian phone full page, 375 × 3819 image pixels, requested 390 × 844 CSS viewport. |
| `.local/approved-marketing/nb-768.jpg` | Final Norwegian tablet full page, 752 × 3276 image pixels, requested 768 × 1024 CSS viewport. |
| `.local/approved-marketing/preview-hero.jpg` | Fresh local preview at ordinary browser size, 1265 × 712 capture pixels, 1280 CSS pixels wide. |

Full-view comparison was supplemented by the actual enquiry/process viewport screenshot and full-width phone/tablet captures. The magnified terminal exhibit is a real crop of the same supplied public-demo screenshot, not a recreated or generated interface. The scope diagram, form labels, menu, captions and selected-service state were read in the functioning browser.

The implementation is taller than the condensed concept. It retains readable native controls, required privacy/draft explanations, explicit scope qualifications and real task states the image approximated or omitted. These differences are intentional product requirements; section sequence, staggered geometry, image sources, asymmetric product presentation and material language follow the selected source.

## Comparison history and corrections

The first pass remained blocked while the following issues were open:

- **P1 — Phone chapter labels collided.** The three-column Norwegian labels collided at 390 pixels. Corrected to full-width numbered rows on phones. Final phone captures show separate readable labels.
- **P2 — Tablet service names and product captions became cramped.** The directory and product exhibit retained two columns too long. Corrected their earlier reflow; final 768-pixel captures show an intact `Nettstedssikkerhet` label, a full-width directory and readable product-detail caption.
- **P2 — Process composition was disconnected.** Labels sat above a rectangular image plate. A targeted transparent-background asset edit preserved the object and shadow; the final composition connects the labels with the illustration and removes the plate. The tablet no longer contains the former tall blank gap.
- **P2 — Secondary task rows duplicated the main links.** Closed tracking/support panels now stay hidden only when enhanced, and open through their real section links. Their form controls remain native and usable.
- **P2 — Skip-link screenshot artifact.** The transformed fixed skip link appeared in full-page captures. Scoped default opacity and pointer handling remove that artifact while preserving keyboard focus visibility; Tab was checked in the actual browser.
- **P2 — Support visual shell needed real selectors.** Scoped overrides now target the existing `.nwf-*` card, message, button and state classes. The actual local support journey was inspected after a confirmed message.

One batch of layout fixes was applied and the rendered result was captured and compared again. The initially missing final PNG was a stale local server module allowlist, resolved by restarting the local preview; it was not accepted as a functioning asset. Final image-loading checks passed. A final decorative-line motion adjustment uses `transform` rather than animating height; static composition is unchanged and targeted checks passed afterward.

## Required fidelity surfaces

- **Fonts and typography:** the existing self-hosted Manrope family remains the body/display voice. Strong two-line brand heading, restrained metadata, numbered service rows and visible field labels follow the reference. Longer Norwegian terms reflow without clipping or colliding. No display-font substitution was introduced into either application.
- **Spacing and layout:** compact header and opening action, staggered ivory plane, offset product exhibit, ivory service/enquiry chapters and shallow footer remain distinct. Tablet/phone layouts deliberately reflow instead of scaling down the desktop. Both languages were checked at 390, 768, 1024, 1440 and 1920 CSS pixels. No horizontal page overflow or out-of-viewport task controls were found.
- **Colors and tokens:** near-black, warm ivory and neutral titanium are scoped through the new marketing `--km-*` variables. Primary actions remain distinct from quieter links. Focus stays visible on both paper and dark surfaces. Essential state meaning is expressed in text, not color alone.
- **Image quality and asset fidelity:** existing aperture and actual demo are reused. The illustration is a new labelled abstract artwork, with genuine transparency and responsive intrinsic dimensions. The page never imports operational application code or decorative WebGL. No concept screenshot is used as a flattened page, and no activity, customer evidence or recovery result is fabricated.
- **Copy and content:** actual service scope, development status, restricted private access, sample demonstration, recovery qualification, privacy reminder and server-confirmed states remain explicit. The diagram says `Illustrative scope` and does not imply a completed scan. All five real service selections reach the existing enquiry form.

## Functional and accessibility verification

Actual browser checks in the isolated local fixture environment:

1. Main navigation, phone menu opening, ArrowDown keyboard entry, Escape closure and restored menu focus.
2. Norwegian → English switching preserved `#services`; task/privacy anchors updated language destinations without transferring private query values.
3. Website security closed/open states retained core descriptions; the Website security enquiry action selected the correct form option.
4. All five service choices selected their matching kind and opened the actual form.
5. Whitespace-only enquiry text produced a meaningful error and focused the invalid field; no receipt appeared.
6. A deliberate local-server disconnect produced a recoverable failure, retained the brief and showed a retry action without claiming success.
7. Restarting the same isolated fixture environment and retrying produced the actual server acknowledgement and reference `KR-4F63AAF32795355A`. This is a synthetic local test record, not a customer enquiry.
8. Tracking showed `Received` for that acknowledged case, without exposing the private tracking key.
9. Linked support opened the same case; a clearly marked fictional local follow-up appeared as a customer message with `Message confirmed.`
10. Ending the local KORVNT session cleared the browser draft/tracking context and returned to a clean form.
11. Tab exposed the skip link; the Privacy link opened its nested existing framework section and focused its heading.
12. Demo and private-workspace actions navigated to the existing live HTTPS destinations. The public sample finished loading its globe; the private entry retained the existing owner/authenticator requirement. No application interaction or login setting was altered.

The fresh final preview had no browser warnings/errors, enabled intake controls and no horizontal overflow. Expected connection errors from the deliberately stopped local server and the resolved stale-image request are recorded as test conditions, not hidden as normal behavior.

Reduced-motion rules were verified in source and the browser stylesheet tree. Motion is no-preference-only with scoped reduced-motion overrides; the actual operating-system preference was not changed. No essential information depends on animation. The mechanical scan's inherited Arial fallback warning belongs to unchanged older rules; its decorative-height warning was corrected to transform-based feedback. Native accordion size interpolation remains a bounded progressive enhancement.

## Checks and remaining limits

- Scoped public build succeeded: `node scripts/build-public-pages.mjs`.
- Full root suite: **512 / 512 passed**, zero failures/skips.
- Final targeted suite after the small motion adjustment: **18 / 18 passed**.
- Both languages and all five requested responsive widths checked; image-loading and overflow evidence is in `responsive-final.json`.
- Enquiry/receipt/retry/private-proof behavior has focused tests; the broader suite covers isolated KORVNT state, authorization, encrypted records and operator follow-up.
- Physical phone hardware, Safari/Firefox, screen-reader speech and OS reduced-motion rendering were not available in this browser session. These remain manual compatibility checks; the recorded checks use the in-app Chromium browser and responsive viewports.
- No missing asset blocks the implementation. Customer monitoring availability is still assessed per enquiry. No external service was activated, and private Operations access still requires the owner's existing MFA setup.
- Existing design-sidecar metadata reflects an older release; it was not regenerated or used to override the selected image.

## Implementation checklist

- [x] Selected source translated into real semantic content and controls.
- [x] Existing public hash journeys and bilingual context retained.
- [x] Real demo exhibit plus same-source magnified detail.
- [x] Illustration, responsive assets, privacy and truthful scope information.
- [x] Local success, error, retry, tracking and support journeys verified.
- [x] Protected application and parent-page boundaries checked.
- [x] Local preview left running; no push, deployment or DNS change.

**final result: passed**
