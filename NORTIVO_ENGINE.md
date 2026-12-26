# Nortivo Automated Markets Engine & Multi-Broker Execution Hub

Nortivo runs on **Netlify** (`vermillion-mousse-5e3749` → `nortivo.no`, `invest.nortivo.no`, `korvnt.no`) with **GitHub Actions** for scheduled data collection and **Supabase** for authenticated state. Zero Cloudflare Workers, Wrangler configs, or GitHub Pages dependencies exist in this repository.

---

## 1. Architecture Overview

```text
+-----------------------------------------------------------------------------+
|  GITHUB ACTIONS (Schedulers + Persistent .cache/ across runs)               |
|  - hedgefund-data.yml  (every 30m)  -> engine/fetchers/{ships,jets,...}.py  |
|  - market-strip.yml    (15m US)     -> engine/fetchers/strip_data.py        |
|  - nortivo-data-deploy (5x/wk+wknd) -> engine/fetchers/run_all.py           |
|  - daily-close.yml     (20:30/21:30)-> engine/daily-agent/run_daily.py      |
|  - publish-notes.yml   (2x/hr)      -> engine/fetchers/import_notes.py      |
|  - publish-reports.yml (inbox push) -> engine/fetchers/publish_inbox.py     |
|  - filings.yml         (manual/wkly)-> private Supabase Storage bucket      |
+-------------------------------+---------------------------------------------+
                                |
                                v  engine/sync_to_nortivo.mjs
                                |  + scripts/build-korvnt-hedge-fund-data.mjs
                                |  + scripts/build-public-pages.mjs
                                |  + scripts/build-locales.mjs
                                |  + engine/check_nortivo_site.mjs (deploy gate)
                                v
+-----------------------------------------------------------------------------+
|  NETLIFY PRODUCTION (publish = dist/, functions = netlify/functions/)       |
|  Static Site:                                                               |
|    - nortivo.no (Market Edition, Research Library, Dashboards, Calendar)    |
|    - korvnt.no  (Hedge Fund Data & Regional Intelligence)                   |
|    - invest.nortivo.no/en/terminal/ (Atelier Obsidian Terminal Pro)         |
|                                                                             |
|  Runtime Netlify Functions:                                                 |
|    - /api/market-edition-data/:route                                        |
|        Keyless Yahoo: /spark, /candles, /find, /movers, /headlines          |
|        Tencent/Finnhub/FMP: /tape, /quote, /fundamentals, /peers, /news,    |
|                             /analysts, /search                              |
|        OKX Liquidations: /totals, /cascades, /status                        |
|    - Scheduled Function: okx-liquidations-cron.mjs (every 5m -> Supabase)   |
|    - Scheduled Function: crypto-bot-cron.mjs       (every 5m -> Supabase)   |
|    - /.netlify/functions/terminal                                           |
|        Multi-Broker Execution Hub (broker-hub.mjs + broker.mjs + execution) |
+-----------------------------------------------------------------------------+
```

---

## 2. Ported vs. Adapted Matrix

| Component | Ported or Adapted | Notes |
|---|---|---|
| 25 Build-Time Market & Hedge Fund Data Fetchers (`engine/fetchers/*_data.py`) | Ported + Adapted | Rebranded to `NortivoEngine/1.0`, rooted at `<repo>/.cache/`, fault-tolerant last-good-copy semantics preserved. |
| **Open Waters AIS patch** (`ships_data.py` + `dist/market-edition/assets/hf/ships.js`) | Applied | Replaces shutting-down `aisstream.io` (closing 31 Dec 2026) whenever `OPENWATERS_API_KEY` is set; preserves ODbL 1.0 / BarentsWatch NLOD 2.0 / Fintraffic CC BY 4.0 credits. |
| **Keyed-URL log scrub patch** (`calendar_data.py`, `dashboard_data.py`) | Applied | Logs hostname only on oversized responses so `FRED_API_KEY` and `NASA_FIRMS_MAP_KEY` never leak into Actions logs. |
| **Profile API + Keyless Yahoo Live Routes** (`netlify/research/yahoo-live-routes.mjs` + `netlify/functions/market-edition-data.mjs`) | Adapted to Netlify | Replaces Cloudflare Worker `worker/` with Netlify Functions v2 + `Netlify-CDN-Cache-Control` + Supabase per-IP rate budget. |
| **Liquidation Cascades Recorder** (`netlify/functions/okx-liquidations-cron.mjs`) | Adapted to Netlify | Replaces Cloudflare Durable Object WebSocket (`worker-cascades/`) with a 5-minute Netlify Scheduled Function polling OKX public REST + rolling 24h cascade aggregation in Supabase. |
| **Daily & Weekly Close-Note Agent** (`engine/daily-agent/`) | Ported + 100% Rebranded | Package `nortivo_agent`, Nortivo geometric `N` mark, `Nortivo_Close_YYYYMMDD.pdf`, `Nortivo_FX_YYYYMMDD.pdf`, `Nortivo_LinkedIn_YYYYMMDD.pdf`, `nortivo_YYYYMMDD_*.png`, Nortivo AS legal disclaimer. Strict 4-verifier gate (`freshness`, `crosscheck`, `consistency`, `claims`) holds unverified notes (`exit 2`). |
| **Filing Analyzer (`filings.yml`)** | Adapted (Private Bucket) | Uses private Supabase Storage bucket design (never commits filings JSON to public repo); schedule kept opt-in until `SUPABASE_SERVICE_ROLE_KEY` & `ANTHROPIC_API_KEY` are added. |
| **Cloudflare Web Analytics / Wrangler / GitHub Pages** | Intentionally Omitted | Replaced by Netlify hosting + Netlify Functions; zero Cloudflare dependencies in repo. |
| **Multi-Broker Holdings & Buy/Sell Hub** (`netlify/product/broker-hub.mjs` + `ibkr-flex.mjs`) | Built Fresh for Nortivo | Extends Nortivo's AES-256-GCM broker engine to support live Holdings + real Buy/Sell/Cancel across Alpaca API Key, Trading 212, Revolut X, Kraken, and read-only IBKR Flex alongside existing Alpaca OAuth & 8-broker CSV/XLSX import. |

---

## 3. Fetchers, Schedules & Cache Targets

### Build-Time Fetchers (`engine/fetchers/`)
| Script | Cache Output | Auth / Env Key | Notes |
|---|---|---|---|
| `dashboard_data.py` | `.cache/dashboards/tiles.json` | `FRED_API_KEY`, `AGENT_ARTIFACTS_TOKEN` (opt) | Sectors, FX, VIX curve, global indices, commodities, credit, CPI, correlations, breadth |
| `calendar_data.py` | `.cache/calendar/calendar.json` | `FRED_API_KEY` (opt) | Central banks, macro releases, 3,000-company earnings |
| `lab_data.py` | `.cache/lab/closes.json` | None | Yahoo dividend-adjusted closes + USD FX rates |
| `sim_data.py` | `.cache/sim/*.json` | `FRED_API_KEY` (opt) | Historical daily + 5m bars for simulators |
| `history_data.py` | `.cache/history/sp500.json` | None | S&P 500 daily closes since 1927 (`^GSPC`) |
| `world_data.py` | `.cache/world/world.json` | None | 50 markets (Yahoo, OECD, World Bank, IMF) |
| `fx_data.py` | `.cache/fx/fx.json` | `AGENT_ARTIFACTS_TOKEN` (opt) | Daily FX briefs + 39-currency table + OECD 3M rates |
| `company_data.py` | `.cache/companies/companies.json` | None | ~3,000 global company profiles (Yahoo) |
| `monitor_data.py` | `.cache/monitor/monitor.json` | None | Dividends, ex-dates, crisis history (Yahoo) |
| `fedrates_data.py` | `.cache/fedrates/fedrates.json` | `FRED_API_KEY` (opt) | US Treasury curve, ZQ fed funds probabilities, `--fast` mode |
| `centralbanks_data.py` | `.cache/centralbanks/centralbanks.json` | `FRED_API_KEY` (opt) | Fed, ECB, BoE, BoJ, BIS policy rates & meetings |
| `crypto_data.py` | `.cache/crypto/crypto.json` | `CMC_API_KEY` (opt) | CoinGecko coins + CMC Fear & Greed |
| `live_data.py` | `.cache/live/live.json` | None | Yahoo snapshots & candles for Live Markets |
| `recession_data.py` | `.cache/recession/recession.json` | `FRED_API_KEY` | Sahm rule, 3m10y, claims, Baa spread, NFCI, NBER |
| `strip_data.py` | `.cache/strip/strip.json` | `FRED_API_KEY` (opt) | Homepage market strip + `--due us|europe|asia` NYSE gate |
| `ships_data.py` | `.cache/hf/ships.json` | `OPENWATERS_API_KEY` (or `AISSTREAM_API_KEY`) | IMF PortWatch (no key) + Open Waters AIS |
| `predictions_data.py` | `.cache/hf/predictions.json` | None | Polymarket + Kalshi odds |
| `jets_data.py` | `.cache/hf/jets.json` | `OPENSKY_CLIENT_ID`, `OPENSKY_CLIENT_SECRET` | OpenSky airborne aircraft & business jet hubs |
| `positioning_data.py` | `.cache/hf/positioning.json` | None | CFTC COT (27 futures) + FINRA short volume |
| `contracts_data.py` | `.cache/hf/contracts.json` | None | USAspending federal contracts >= $10M |
| `attention_data.py` | `.cache/hf/attention.json` | None | Wikipedia daily pageviews (287 subjects) |
| `power_data.py` | `.cache/hf/power.json` | `EIA_API_KEY` | EIA grid demand + TSA passenger throughput |
| `insiders_data.py` | `.cache/hf/insiders.json` | `SEC_CONTACT_EMAIL` | SEC EDGAR Form 4 open-market trades & clusters |
| `orbit_data.py` | `.cache/hf/orbit.json` | `NASA_FIRMS_MAP_KEY` | NASA FIRMS satellite thermal anomalies |
| `nightlights_data.py` | `.cache/hf/nightlights.json` | `NASA_EARTHDATA_TOKEN` | NASA Black Marble monthly radiance (VNP46A3) |

### GitHub Actions Schedules (`.github/workflows/`)
- `nortivo-data-deploy.yml`: Weekdays `17 11`, `47 15`, `37 23` UTC; Weekends `23 10`, `53 21` UTC → fetches → syncs → tests → `netlify deploy --prod --dir=dist`.
- `hedgefund-data.yml`: Every 30 minutes (`13,43 * * * *`) → updates `.cache/hf` → triggers `nortivo-data-deploy.yml` (`strip_only: true`).
- `market-strip.yml`: Every 15m US hours (`7,22,37,52 13-21 * * 1-5`), EU close (`52 16 * * 1-5`), Asia close (`52 6 * * 1-5`), hourly off-hours (`41 0-12,22-23 * * 1-5`, `41 * * * 0,6`).
- `daily-close.yml`: Weekdays `30 20` & `30 21` UTC (summer & winter 4:30 pm ET) → runs `engine/daily-agent/run_daily.py` → uploads `nortivo-<run_id>` → dispatches `publish-notes.yml`.
- `publish-notes.yml`: Twice hourly `7,37 20-23 * * *` & `7,37 0-2 * * *` → validates artifacts via `import_notes.py`; held notes open a PR instead of auto-publishing.
- `publish-reports.yml`: Triggered on push to `engine/data/reports/inbox/*.pdf` → indexes and deploys.
- `weekly-review.yml`: Fridays `13 23 * * 5`.
- `run-monitor.yml`: Weekdays `45 22 * * 1-5` + failed `Daily market close` runs.
- `filings.yml`: Manual `workflow_dispatch` (weekly Monday `41 6 * * 1` commented out until private bucket secrets are set).
- `tests.yml`: Runs Node 24 suite + site check + Python compile + agent `pytest` on every push/PR.

---

## 4. Secrets & Environment Variables Checklist

Never put secrets in code, logs, or commits. Keep `.env` gitignored.

### GitHub Actions Secrets (`Settings → Secrets and variables → Actions`)
| Secret | Required For |
|---|---|
| `NETLIFY_AUTH_TOKEN`, `NETLIFY_SITE_ID` | Automated Netlify deploys (`vermillion-mousse-5e3749` → `648e5822-88a6-42a2-8e0e-7d92799a9dc6`) |
| `FRED_API_KEY` | Dashboards, Fed & Rates, Central Banks, Recession Watch, Daily Agent |
| `ANTHROPIC_API_KEY` | Daily & Weekly Close-Note Agent (Claude narrative writer), Filing Analyzer |
| `AGENT_ARTIFACTS_TOKEN` | Fine-grained token (`Actions: read`, `Contents: read`) for `publish-notes.yml`, `dashboard_data.py`, `fx_data.py` |
| `SITE_DISPATCH_TOKEN` | Optional token (`Actions: write`) for immediate `publish-notes.yml` dispatch after `daily-close.yml` |
| `OPENWATERS_API_KEY` | Hedge Fund Data: Ships (Open Waters AIS; replaces closing `aisstream.io`) |
| `AISSTREAM_API_KEY` | Legacy fallback before 31 Dec 2026 only |
| `OPENSKY_CLIENT_ID`, `OPENSKY_CLIENT_SECRET` | Hedge Fund Data: Corporate Jets |
| `EIA_API_KEY` | Hedge Fund Data: US Grid Power Demand |
| `SEC_CONTACT_EMAIL` | Hedge Fund Data: SEC Form 4 Insiders & Filing Analyzer (`User-Agent`) |
| `NASA_FIRMS_MAP_KEY` | Hedge Fund Data: From Orbit thermal anomalies |
| `NASA_EARTHDATA_TOKEN` | Hedge Fund Data: NASA Black Marble night lights |
| `CMC_API_KEY` | Crypto Fear & Greed Index |
| `ARCGIS_API_KEY` | Optional Esri World Imagery basemap for HF maps (defaults to keyless NASA Blue Marble) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_TO` | Daily & Weekly Close-Note email delivery (e.g. Resend SMTP `smtp.resend.com:587`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Private `filings` Storage bucket sync (`filings.yml`) |

### GitHub Actions Repository Variables
- `SUPABASE_URL` (for `filings.yml`), `SITE_URL` (`https://nortivo.no`).

### Netlify Site Environment Variables (`Site configuration → Environment variables`)
| Variable | Purpose |
|---|---|
| `NORTIVO_PUBLIC_FINNHUB_API_KEY`, `NORTIVO_PUBLIC_FMP_API_KEY` | Live company fundamentals, peers, news, analysts (`/api/market-edition-data/*`) |
| `SECURITY_CORE_RATE_KEY`, `ADMIN_SESSION_SECRET`, `TERMINAL_SESSION_SECRET` | Public rate-budget HMAC & session signing |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Terminal Pro accounts, encrypted broker vault, 24/7 crypto bots, OKX liquidation snapshots |
| `PRODUCT_BROKER_TOKEN_KEY` | 32-byte Base64 AES-256-GCM key for encrypted broker credentials (`broker.mjs` & `broker-hub.mjs`) |
| `ALPACA_OAUTH_CLIENT_ID`, `ALPACA_OAUTH_CLIENT_SECRET`, `ALPACA_OAUTH_REDIRECT_URI` | Optional Alpaca commercial OAuth flow (direct Alpaca API keys work without this!) |
| `SNAPTRADE_CLIENT_ID`, `SNAPTRADE_CONSUMER_KEY` | Optional workspace-level SnapTrade API keys enabling Robinhood Stocks, Fidelity, Schwab, Webull, E*TRADE, Wealthsimple & 20+ brokers |
| `PLAID_CLIENT_ID`, `PLAID_SECRET` | Optional workspace-level Plaid Investments keys enabling live holdings sync across 12,000+ US/Canada/UK/EU banks & brokerages |
| `PRODUCT_ADMIN_USER_IDS` | Comma-separated owner/admin user UUIDs authorized to connect live-money direct broker APIs |
| `PRODUCT_ENABLED`, `RESEND_API_KEY`, `AUTH_FROM_EMAIL`, `OPENAI_API_KEY` | Terminal Pro runtime, transactional email, AI Adviser |

---

## 5. Multi-Broker Connections & Trading Tools (Terminal Pro)

Accessible inside Terminal Pro via **Options → Connections**, **Trade → Connect broker**, or **Manage Brokers** — featuring **120+ named global brokers** (including **80+ Stock & ETF brokers**) backed by **62 official live/paper APIs & open-finance bridges** (unlocking 30,000+ global banks & brokerages + 1,000+ MT4/MT5 brokers), our own open **Nortivo Universal Broker Bridge API** (`scripts/nortivo-broker-bridge-example.mjs`), and **35 named + Universal Smart 10-Language CSV/Excel Auto-Mapper** (`broker-hub.mjs` + `broker-adapters-stocks.mjs` + `broker-adapters-universal.mjs` + `broker-adapters-global.mjs` + `broker-import.mjs`):

| Category | Supported Brokers / Bridges | Holdings Sync | Buy / Sell / Cancel | Protocol |
|---|---|---|---|---|
| **Direct Stock, ETF & Event APIs (24)** | **Trading 212**, **Interactive Brokers Live Web API** (150+ global exchanges), **eToro Public API**, **Webull OpenAPI**, **Charles Schwab**, **E\*TRADE**, **TradeStation**, **Alpaca** (Key & OAuth), **tastytrade**, **Tradier**, **Public.com**, **Saxo Bank**, **Capital.com**, **Lime Trading** (US DMA), **Longbridge** (US/HK/SG), **Korea Investment & Securities (KIS)** (US + KOSPI/KOSDAQ), **Kalshi** (US CFTC Event Markets), **Questrade**, **IBKR Flex**, **Zerodha Kite**, **Upstox**, **Dhan HQ**, **Angel One SmartAPI**, **FYERS v3** | Paper/Demo & Live | Market, Limit, Stop, Stop-Limit (Questrade & IBKR Flex read-only) | Official REST / OAuth2 / OAuth 1.0a / RSA-PSS / HMAC-SHA256 / Basic Auth |
| **Nortivo Universal Broker Bridge (1 — ANY Broker)** | **Nortivo Universal Broker Bridge (`nortivo_bridge`)** + zero-dependency starter (`scripts/nortivo-broker-bridge-example.mjs`) to connect **IBKR TWS, thinkorswim, Nordnet, Avanza, Futu/Moomoo OpenD, NinjaTrader, cTrader, or any regional/institutional EMS** | Paper & Live | Market, Limit, Stop, Stop-Limit | Open HTTPS JSON (`/sync`, `/order`, `/order/:id`) signed with HMAC-SHA256 `X-Nortivo-Signature` |
| **Universal Wealth & Open-Finance Bridges (8 — 30,000+ Institutions)** | **SnapTrade** (Robinhood Stocks, Fidelity, Schwab, Webull, E\*TRADE, Wealthsimple, Moomoo, DEGIRO & 20+), **Plaid Investments** (12,000+ US/CA/UK/EU), **Yodlee Wealth** (17,000+ Global), **Powens EU** (1,800+ EU: Revolut Invest, Trade Republic, DEGIRO, BoursoBank, Fortuneo, Fineco), **Salt Edge** (5,000+ Nordic/EU: DNB, Nordea, SEB, Swedbank, Danske, ING, Comdirect), **Flanks** (400+ EU Private Banks: UBS, Julius Baer, Pictet, Santander, BBVA, BNP), **Vezgo** (300+), **Wealthica** (100+ Canada/US: TD, RBC, BMO, Scotia, CIBC) | Sandbox & Live | SnapTrade live trading; wealth bridges read-only live holdings | Official Open-Finance / OAuth2 / HMAC APIs |
| **Futures, FX, CFDs & Prop (6 — 1,000+ Brokers)** | **Tradovate / NinjaTrader** (CME Futures · Apex · Bulenox), **TopstepX / ProjectX** (Topstep · MyFundedFutures · Tradeify), **DXtrade** (FTMO DXtrade · FundedNext · Funding Pips), **MetaApi Cloud (MT4 & MT5)** (1,000+ FX/CFD/prop brokers), **OANDA v20**, **IG Markets** | Paper/Demo & Live | Market, Limit, Stop, Stop-Limit | Official REST / Bearer / DXAPI |
| **Crypto, Nordic & On-Chain DeFi (23)** | **Robinhood Crypto**, **Coinbase Advanced**, **Gemini**, **Binance.US**, **Binance Global**, **Kraken Pro**, **OKX**, **Bybit V5**, **Deribit** (Options/Futures), **Crypto.com**, **Bitfinex**, **Bitget**, **KuCoin**, **Gate.io**, **MEXC**, **Bitstamp**, **Bitvavo (EU #1)**, **Firi (Norway #1)**, **Upbit (Korea #1)**, **Revolut X**, **Hyperliquid (`0x`)**, **dYdX v4 (`dydx1`)**, **Polymarket (`0x`)** | Paper/Testnet & Live | Market, Limit, Stop, Stop-Limit (on-chain wallets read-only, zero seed phrases) | Ed25519, ES256 CDP JWT, HS256 JWT, HMAC-SHA256/384/512 |
| **Universal Local CSV / Excel Sync (35 Named + Any-Broker Auto-Mapper)** | **Any Broker (10-Language Smart Auto-Detect)** + Revolut Invest, Trading 212, Robinhood, Nordnet, DNB/Kron/Nordea, Avanza, Fidelity, Schwab, Webull, Vanguard, E\*TRADE, Merrill Edge, SoFi, M1, Wealthsimple, Questrade, CommSec, Stake, IBKR, Saxo, eToro, DEGIRO, Trade Republic, Scalable Capital, XTB, Lightyear, Freetrade, Hargreaves Lansdown, AJ Bell, Swissquote, Flatex/Finanzen.net ZERO, BoursoBank/Fortuneo, Coinbase, Kraken, Binance | 100% Browser-Local | Read-only | Client-side parser (`dist/terminal/broker-import.mjs`) |

*Security:* All server-side broker keys are encrypted at rest with **AES-256-GCM**, never sent back to the browser, and never logged. Live-money direct execution requires explicit confirmation (`liveConfirmed: true`) plus owner/admin status or signed live release (`broker-release.mjs`). Paper/Practice/Sandbox accounts, Plaid, Questrade, IBKR Flex, and Hyperliquid public-address sync work immediately for Pro workspaces.

---

## 6. Local Commands (macOS)

> **Runtime Note:** System `python3` on macOS is 3.9 and will fail. Always use `/opt/homebrew/bin/python3.13` and Node 24.

```bash
# 1. Run keyless market & alternative-data fetchers
/opt/homebrew/bin/python3.13 engine/fetchers/run_all.py --profile keyless

# 2. Export fresh caches into Nortivo & KORVNT and run content integrity gate
node engine/sync_to_nortivo.mjs

# 3. Run the Daily Close-Note Agent in zero-secret demo mode (builds PDFs + PNG stills)
cd engine/daily-agent
.venv/bin/python run_daily.py --demo --no-mail
.venv/bin/pytest -q

# 4. Replay a past archived daily run (no model call, no email)
.venv/bin/python run_daily.py --replay /path/to/archived-dir --no-mail

# 5. Run full Nortivo Node 24 test suite + site integrity verifier
cd ../..
npm test
node engine/check_nortivo_site.mjs

# 6. Local Netlify Functions dev server / deploy
npx netlify dev
npx netlify deploy --prod --dir=dist
```

---

## 7. Adding a New Data Source

1. Add a fault-tolerant Python fetcher `engine/fetchers/<name>_data.py` writing `.cache/<group>/<name>.json` (keep last-good file on exception; log hostnames only, never full URLs with keys).
2. Register it in `engine/fetchers/run_all.py` and the matching GitHub Actions workflow with `continue-on-error: true` and an explicit timeout.
3. Add its export transformer to `engine/fetchers/hf_export.py` or `engine/sync_to_nortivo.mjs` and assert its output in `engine/check_nortivo_site.mjs`.

---

## 8. Licenses & Data Attributions

- **Inter / Schibsted Grotesk fonts:** SIL Open Font License 1.1.
- **MapLibre GL JS 4.7.1:** BSD 3-Clause (`dist/market-edition/assets/hf/vendor/`).
- **Open Waters AIS:** ODbL 1.0 · BarentsWatch / Kystverket (NLOD 2.0) · Fintraffic / digitraffic.fi (CC BY 4.0).
- **Macro & Public Datasets:** FRED, US Treasury, IMF PortWatch, World Bank, OECD, BIS, SEC EDGAR, CFTC, FINRA, USAspending, EIA, TSA, NASA GIBS / FIRMS / Black Marble (public domain), Solar System Scope (CC BY 4.0).
- **Yahoo Finance:** Free public quote/chart endpoints used for display and build caches; not licensed for commercial redistribution as a consolidated US SIP feed.

---

## 9. Known Limitations & Rollback

- **Yahoo / CoinGecko rate limits:** Public endpoints have no SLA; every fetcher preserves its last good `.cache/` snapshot on timeout or 429 so deploys never empty a live page.
- **Revolut Retail Stocks & Nordnet:** Neither provides a public retail order-placement API; use **Revolut X** for live crypto Buy/Sell, **Trading 212** for live European/Norwegian/US equity Buy/Sell, and **CSV/Excel Sync** for Revolut Stocks / Nordnet holdings.
- **Rollback:** In Netlify (`vermillion-mousse-5e3749` → Deploys), click **Publish deploy** on any previous production deploy to roll back instantly in under 5 seconds; in Git, revert the release commit (`git revert <sha>`) to remove new workflows or functions cleanly.
