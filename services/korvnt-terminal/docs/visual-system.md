# Visual system

The incident globe is the working canvas. One floating navigation rail, one command strip, a broad contextual incident sheet and one bottom dock hold the controls. Inventories and conversations use stable readable surfaces inside the same shell. The supplied European incident-map image guides composition; it is not used as a canvas background.

These values document `web/styles.css`, `web/components.mjs`, `web/map-view.mjs` and `web/app.mjs`. Release screenshots and measured comparisons belong in [release verification](release-verification.md).

## Tokens

| CSS token | Implemented value | Use |
| --- | --- | --- |
| `--canvas` | `#08090b` | Application background |
| `--work` | `#131619` | Stable inventory/conversation surface |
| `--raised` | `#1b1f23` | Raised surface palette token |
| `--ink` | `#f2f1ed` | Primary text |
| `--muted` | `#bdc0c1` | Supporting text |
| `--quiet` | `#979da2` | Secondary palette token |
| `--accent` | `#f0cb78` | Default stylesheet selection/attention |
| `--glint` | `#ffe1a3` | Visible keyboard focus |
| `--rule` | `#373d43` | Internal separators |
| `--edge` | `rgba(173,186,200,.35)` | Material edge |
| `--glass` | `rgba(24,28,32,.84)` | Unblurred glass fallback |
| `--radius` | `15px` | Main floating surfaces |
| `--control` | `7px` | Inputs and controls |
| `--gap` | `clamp(10px,.82vw,16px)` | Desktop shell inset |
| `--rail` | `clamp(220px,15.58vw,270px)` | Desktop navigation width |
| `--sheet` | `clamp(540px,37.6vw,650px)` | Desktop contextual sheet width |
| `--dock` | `clamp(104px,12.4vh,134px)` | Desktop dock reservation |
| `--ease` | `cubic-bezier(.22,1,.36,1)` | Short dialog entry |

Private workspace configuration replaces `--accent` after validation. The Operations configuration uses `#e8c76a`; the synthetic customer uses `#9bc9eb`. Accents must pass the schema's 4.5:1 contrast check against `#111318`. This validation is a configuration constraint, not a claim that every rendered state has completed an accessibility audit.

`.glass` uses a one-pixel edge and a faint directional highlight. Where supported, it uses `rgba(21,25,29,.80)`, 15px backdrop blur and `.85` saturation. Blur is applied to surfaces, not individual table cells. **Solid working surfaces** sets `data-opaque=true`, using `#1a1d20` and removing backdrop filtering. The system reduced-transparency preference also disables blur. Native dialogs use an opaque `#191c20` surface.

## Typography and symbols

Manrope regular and bold are served locally. Plex uses the local IBM Plex Mono asset for recorded-time and technical details. The base is 14px/1.47 with tabular numerals; paragraphs use 1.55 line height and a 74-character maximum width. Headings use weight 700, 1.17 line height and `-.026em` tracking. H1 scales from 20–28px, H2 from 18–24px and H3 is 16px. Dock metrics scale separately to retain space for recorded activity.

The installed KORVNT core symbol and local icon helpers supply identity and controls. Font and Feather notices live alongside the assets. User and provider text is escaped by the `html` template helper before insertion. Outcome and evidence labels carry written meaning; amber selection is not a substitute for severity text.

## Components and behavior

| Component | Source | Responsibility |
| --- | --- | --- |
| Navigation rail | `railView`, `.rail` | Product identity, permitted organization selection, three primary sections, Sources and Settings |
| Command strip | `commandView`, `.command-region` | Scoped search, asset-type filters, returned inventory counts and reporting window |
| Data-state badge | `render`, `#data-state` | Distinguishes Demo data, Verification data and Private data |
| Incident sheet | `eventSheet`, `.incident-sheet` | Selected outcome, case/ticket references, explanation, endpoints, evidence links and available actions |
| Record dock | `dockView`, `.dock` | Scope-derived metrics, selectable event ribbon, recorded-time range, latest state and ledger access |
| Ledger | `ledgerView` | Inspectable events, unknown locations, bounded pagination, comparison and dock controls |
| Inventory/detail | `assetWorkspace`, `.work-surface`, `.split` | Website/network/API inventory, observed coverage, findings, related systems and permitted registration/checks |
| Support queue/conversation | `supportWorkspace`, `.queue`, `.messages` | Searchable scoped tickets, linked context, customer replies and distinct internal notes |
| Context dialog | `dialog`, native `<dialog>` | Evidence, sources, settings, search, investigations, comparisons and forms |
| Globe adapter | `KorvntGlobe` | Persistent scene, selection, focus, camera reset and selectable fallback |

The app keeps organization, selected record, asset focus, time window, replay position and return context together. Organization changes abort old reads, clear records and selection, and replace the globe's event set. Private theme changes do not create an access grant. Globe selection and context changes reuse the renderer rather than creating a new viewer.

Metrics open supporting records. Source panels show status, coverage, observation time and ingestion time separately. Empty and unknown states use direct text rather than invented safe totals. Read-only demonstration and role restrictions remove unavailable composers and controls; the server independently enforces the boundary.

## Responsive layout

At desktop sizes, the rail is inset above the dock and the command strip sits to its right. The incident sheet floats above the dock in the lower right; its content can scroll without turning into a permanent narrow column. The globe keeps an oversized Europe/North Atlantic camera composition. Camera and geometry details are documented in [geography](geography.md).

| Width/height condition | Implemented adjustment |
| --- | --- |
| At most 1400px wide | Hide compact inventory counts and period note; reduce command gaps |
| At most 1120px wide | 190px rail, 500px sheet and 10px inset; tighter navigation and controls |
| At most 850px wide | Hide rail behind a menu; 248px navigation drawer; compact command strip and map controls |
| At most 620px wide | Incident sheet spans the available width above the compact dock, up to 46dvh; stacked inventory/support layout; event ribbon hidden while recorded-time controls remain |
| At most 650px high and wider than 620px | Reduce dock height and sheet reservation |

Tables keep horizontal scrolling where needed. Queue and detail become stacked at the narrow breakpoint. The viewport uses `100dvh`, and inputs and buttons use `touch-action:manipulation`. These CSS provisions require the actual viewport checks recorded in the release evidence.

## Motion and access

Native dialog entry is 180ms, moving 5px while fading from `.85` opacity. It runs only when reduced motion is not requested. `data-still=true` removes animations and transitions. The Settings preference and system reduced-motion setting reach the globe adapter; camera focus lasts 200ms or becomes immediate. The globe does not auto-spin.

Focus uses a two-pixel `--glint` outline with a three-pixel offset. Current navigation, type filters and selected records expose their state through `aria-current` or `aria-pressed`. Search has a keyboard shortcut without taking over text entry. A skip link, native dialogs, labelled controls, semantic tables and the event ledger provide alternatives to pointer-only map work. The no-WebGL path keeps record selection available. Actual keyboard and fallback results must be recorded, not inferred from these implementation choices.
