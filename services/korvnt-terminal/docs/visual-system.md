# KORVNT Terminal visual system

The working map, event list and inspector share a selection and time window. The hosted terminal also offers a separate view of the public positioning data. The standalone service keeps the three organization-configured operations modules. See [geography](geography.md) for the basemap and [hosted operations](hosted-operations.md) for the hosted boundary.

## Color, type and symbols

`web/styles.css` uses a black canvas (#06080c), working surface (#090c10), muted separators (#242a32), silver foreground (#f3f6fa) and an ice blue selection (#99daff). The deployment can override the operations accent after validation. Each outcome and severity has a text label. System fonts handle workspace text. The local Plex font distinguishes time, contract readings and identifiers. KORVNT’s core mark, local line icons and public data symbols come from the build. User and provider text goes through the escaping `html` helper.

## Local preview

Run `node scripts/build-korvnt-terminal.mjs` at the repository root to package the hosted version in `dist/operations`. Then run `node scripts/preview-master.mjs --fixtures --market-edition --local-operations --port 4822`. Open [the demo](http://korvnt.localhost:4822/operations/?demo=1) on this Mac. The preview reads the editable web source, pinned Cesium runtime and built public data. It only accepts read operations. The preview gate disables sign-in. Production access controls are independent of this flag.

## Components and behavior

| Component | Source | Responsibility |
| --- | --- | --- |
| Navigation rail | `railView`, `.rail` | Product identity, permitted organization selection, permitted modules, recent events with UTC times, sources and settings |
| Command strip | `commandView`, `.command-region` | Scoped search, asset-type filters, returned inventory counts and reporting window |
| Data-state badge | `render`, `#data-state` | Distinguishes Demo, Verification, Private and Public data |
| Incident sheet | `eventSheet`, `.incident-sheet` | Selected outcome, case/ticket references, explanation, endpoints, evidence links and available actions |
| Record dock | `dockView`, `.dock` | Scope-derived metrics, time ticks for loaded events, recorded-time range, latest state and ledger access |
| Hedge fund data | `mountMarkets`, `assets/markets.css` | Eight public contracts, comparisons on one axis, 13/26/52 weekly readings and dated links to seven more datasets |
| Ledger | `ledgerView` | Inspectable events, unknown locations, bounded pagination, comparison and dock controls |
| Inventory/detail | `assetWorkspace`, `.work-surface`, `.split` | Website/network/API inventory, observed coverage, findings, related systems and permitted registration/checks |
| Support queue/conversation | `supportWorkspace`, `.queue`, `.messages` | Searchable scoped tickets, linked context, customer replies and distinct internal notes |
| Context dialog | `dialog`, native `<dialog>` | Evidence, sources, settings, search, investigations, comparisons and forms |
| Globe adapter | `KorvntGlobe` | Persistent scene, selection, focus, camera reset and selectable fallback |

The app keeps organization, selected record, asset focus, time window, replay position and return context together. Organization changes abort old reads, clear records and selection, and replace the globe's event set. Private theme changes do not create an access grant. Globe selection and context changes reuse the renderer rather than creating a new viewer.

Metrics open supporting records. Source panels show status, coverage, observation time and ingestion time separately. Empty and unknown states use direct text rather than invented safe totals. Read-only demonstration and role restrictions remove unavailable composers and controls; the server independently enforces the boundary.

## Responsive layout and interaction

The globe reserves space for adjacent controls. Closing the inspector expands the map. A navigation drawer replaces the rail at 980 px. At 700 px and below the inspector moves beneath the map and can expand to show the full record. The market chart switches from a side watchlist to a stacked view based on its container width.

Use Control or Command + K in Operations to search. J and K move between scoped events. The event ledger includes observations with unknown locations. The globe uses local WGS84 imagery with a view-dependent rim light, a static background and CSS endpoint pulses. Labels avoid the map controls and attribution. When 3D rendering is unavailable, the event list still supports selection. System reduced motion and the workspace motion setting stop decorative transitions and pulses.

Market readings come from the same public report snapshot as the homepage. The browser omits credentials when reading that file. Switching back to the map preserves the selected incident. The chart reports net positions as percentages of open interest and changes in percentage points. Neither the dated reports nor the fixed demonstration records are a live feed.
