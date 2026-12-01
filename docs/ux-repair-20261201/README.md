# Public UX repair — 1 December 2026

Local implementation of the supplied December 1 audit brief, based on published commit `d71fca5b6c6363efdb8ba4b09f7e847fd91f2728`, on `codex/ux-repair-20261201`. The unrelated original checkout remains untouched. No push, deployment, production migration, DNS, purchase or provider activation was performed.

The paragraph above records the initial local delivery. A subsequent user request authorized publication. During release preparation on December 1, the exact additive ticket migration was applied through the existing Supabase dashboard. Three nullable columns and the unique submission-key index were confirmed; ticket/reply counts, table ownership, ACL and RLS settings remained unchanged. No real enquiry, email, account or payment was submitted. Release-specific evidence is kept separately in `.local/publication-20261201/`.

## Running preview

Run `node scripts/preview-master.mjs --fixtures --port 4781` from this checkout if the preview has stopped. It uses an isolated synthetic database and blocks external providers and real legacy email submission.

- Company: http://nortivo.localhost:4781/en/
- Request: http://invest.localhost:4781/en/request/
- Invest: http://invest.localhost:4781/en/
- KORVNT: http://korvnt.localhost:4781/en/

Each page also has its Norwegian `/nb/` equivalent. Use the existing language controls. Local fixtures are deliberately separate from real accounts and records.

## Repairs

| Task | Result |
| --- | --- |
| Tracking and Back | Shared heading focus/scroll recovery covers tracking, return, wizard edits and synthetic receipts without resetting the draft or pulling focus during background updates. |
| Product preview | Both public terminal-image dialogs start with the complete unchanged screenshot fitted. Explicit Full size enables bounded keyboard panning. Close/Escape restore the trigger and opening scroll position. |
| Footer | Home/About use one small brand, useful link groups and a restrained legal/company row. The repeated giant wordmark is removed; navigation is 16px with 44px targets. Other footers retain their existing composition. |
| Returning to support | Email-ticket, Invest conversation, development-request and KORVNT enquiry descriptions identify their separate return methods. A Contact-only brand-link marker preserves KORVNT’s correct local/production origin, language and tracking fragment. |
| Public account entry | Unauthenticated nonterminal entry uses neutral account branding and puts the selected product/interval beside the heading. A scoped minimum-width reset repairs 320px overflow. Authentication logic and protected render branches are unchanged. |
| Privacy | KORVNT’s collection and footer links open service-specific enquiry/conversation data information. Technical controls remain a separately labelled destination; no policy, retention period or certification was invented. |
| Review localization | Newly generated undecided answers have client-only provenance and render in the current language. User text and ambiguous older drafts remain exact; API payload contracts and locked retry commands stay unchanged. |
| Loading and recovery | Request opening, delayed, failed and ready states are distinct. Retry is offered after failure, initialization is single-flight, and delayed/background status changes do not move focus. |
| Legacy tickets | Stable in-controller retry IDs, scoped server fingerprints and a database unique arbiter return one creation receipt for repeated commands. Changed/new enquiries get a new command. In-flight edits survive earlier responses. |
| Controller failure | Contact and email-ticket Send controls start disabled with localized reload/copy guidance. Successful initialization enables them; failed loading cannot fall through to the ordinary static-page POST through those controls. |
| Email return | Captured confirmation/access mail retains EN/NB routes, ticket context and the existing private access fragment. |
| Functional imagery | Request pages no longer preload the 1,892,077-byte decorative PNG at high priority. Responsive derivatives use the same artwork at 44,165 bytes (1280px) or 15,813 bytes (768px). The original image and terminal screenshots remain unchanged. |

## Source ownership

Authoring lives in `dist/index.html`, `dist/about/index.html`, `dist/contact/index.html`, `dist/support/index.html`, `scripts/public-pages/invest.mjs` and `scripts/public-pages/security.mjs`. Canonical locale copy remains in `site-copy.json` and `portal-copy.json`; the embedded main dictionary is synchronized.

The footer opts in through `public-compact-footer.css`. Preview changes are confined to their existing dialog controllers/selectors in `investment-v2.js/css` and Invest public assets. Public request changes are in `workflow-intake.js`, `workflow-chat.js` and workflow-scoped CSS. The shared account client has five exact public-presentation substitutions and one guard helper; four CSS rules require the public-only account class. Brand routing has one explicit Contact-only marker condition.

Use `node scripts/build-locales.mjs --public-only` for these repairs. Generated application output is preserved. New tests cover actual controllers and command payloads, not decorative stand-ins.

## Verification and evidence

The final local evidence folder is `.local/ux-qa/`. Open `RESULT.html` there for seven before/after desktop and phone comparisons, eight additional screenshots, measured outcomes and limitations. The folder also contains browser measurements, repository test output, static link results, exact protected-source proof, captured-mail/command tests and embedded PostgreSQL results.

- The repository suite passes all 564 tests, with no failures. The final focused set passes all 39 checks; these are included in the repository count, not additional tests.
- The read-only local link check covers 132 document/asset URLs and 1,326 reference occurrences. Two pricing workspace fragments are supplied by their unchanged application renderer and are identified as such.
- Browser checks cover desktop, tablet, 390px and 320px views; validation, tracking/Back/receipt focus; draft and language continuity; both previews; mobile menu focus/Escape; footer layout; scoped privacy; blocked controllers; and failed-send draft preservation. A synthetic request was saved only to the isolated fixture database.
- The embedded PostgreSQL migration fixture passed 19 checks, including exact migration reapplication, old-row preservation, unique conflicts and RLS/privilege boundaries. PGlite uses one connection; this does not reproduce hosted multiworker transactions.
- All 975 inventoried protected blobs match the published source, and all 17 boundary assertions pass. Terminal/Operations source, logos, assets, report values and existing core SQL are unchanged. Account exceptions are narrowly reversed to prove the rest of the shared client/CSS match baseline. Synthetic terminal-auth and authenticated-account rendering also matches baseline.

## Database prerequisite and limits

`supabase/legacy-ticket-submissions.sql` was initially delivered as an unapplied additive migration and was applied during the subsequently authorized publication preparation. The exact SQL completed successfully, including the PostgREST schema-reload notification; before/after metadata confirms the three nullable fields and unique index with preserved access settings and record counts. Direct hosted PostgREST retries and independent-connection concurrency remain unverified. Without this migration, the new handler fails closed; old clients without a valid submission ID receive a validation error and must reload the updated form. Existing records and access policy remain intact.

Retry identity lasts for the current legacy controller instance. This work does not claim deduplication across a discarded/re-entered browser draft or a secret rotation. Mail confirmation can remain unknown when the original handler ends after saving; unknown is never presented as confirmed delivery.

No Nortivo production authenticated session, broker/order state, hosted PostgREST race, real email delivery, physical device, full screen-reader session or real OS reduced-motion propagation was tested. Protected render assertions use synthetic state, and source/asset comparisons provide separate protection evidence. The image check measures payload and unthrottled transfer size, not a controlled first-usable-form/LCP benchmark. Older untagged undecided text is preserved rather than guessed or translated.
