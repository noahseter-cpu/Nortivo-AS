# Terminal Pro company marks

The terminal uses these marks to identify issuers next to their ticker symbols. The issuer names, trademarks and logos belong to their respective owners. Display does not imply sponsorship or endorsement.

The allowlist in `../issuer-logos.mjs` uses ticker and directory pairs from the project's `dist/market-edition/assets/search-index.js` with a matching local `dist/market-edition/companies/<slug>/logo.png` or `logo.svg`. This directory came from the Andra market edition import. The app does not query a logo provider. On a catalog refresh, recheck local file availability and ticker aliases, including renamed and delisted companies.

The SVG sprite uses compact marks from the project's Apple, Tesla, NVIDIA, Microsoft, Amazon, Meta, Netflix, AMD, State Street, Mastercard, Broadcom and Palantir logo files. The small versions isolate the emblem or brand initial from the longer wordmarks and use contrasting backgrounds. The local Meta SVG credits Detmar Owen.

- GOOG and GOOGL display the recognizable mark of Alphabet's Google business. The four-color vector is Google LLC's [Google G](https://commons.wikimedia.org/wiki/File:Google_%22G%22_logo.svg), attributed there as a simple public-domain logo subject to trademark rights.
- SPY displays its sponsor State Street's mark. The two Berkshire Hathaway share classes use the same company logo. US depositary receipt aliases reference their issuers' local primary listings.
- Unrecognized symbols have no logo URL. These data are for display only. Trading and quotation identifiers remain independent.
