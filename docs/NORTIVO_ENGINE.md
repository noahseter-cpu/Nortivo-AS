# Nortivo's Engine

**Nortivo's Engine** (`provider: 'nortivo_engine'`, display name `"Nortivo's Engine"`, `sourceUrl: 'https://nortivo.no'`) is Nortivo's first-party financial data, regulatory filings, macro calendar, FX, streaming, and quantitative analytics engine for both public research pages (`nortivo.no`, `korvnt.no`) and the paid Invest workspaces (`invest.nortivo.no` Portfolio and Terminal Pro).

## Activation

Set in server environment variables (no third-party paid data API keys required):

```bash
PRODUCT_DATA_ENGINE=nortivo
NORTIVO_ENGINE_DELAY_MINUTES=0
NORTIVO_ENGINE_UPSTREAM=auto # auto | yahoo | tencent
SEC_USER_AGENT="NortivoEngine/1.0 (+https://nortivo.no; support@nortivo.no)"
```

Alternatively, opt in per capability inside `PRODUCT_PROVIDER_RIGHTS_JSON` by setting `provider: "nortivo_engine"`. When an explicit manifest entry exists for a capability, `rightsFor()` enforces all standard evidence gates (`documentRef`, future `validUntil`, `externalDisplay`, `markets`, `nonDisplay`, `aiProcessing`, `delayMinutes`, `cacheSeconds`, `streaming`). Leaving `PRODUCT_DATA_ENGINE` unset keeps legacy adapters (`twelve`, `finnhub`, `tradingeconomics`) unchanged.

## Architecture & Subsystems

| Subsystem | Module(s) | Primary & Failover Sources | Contract / Notes |
| --- | --- | --- | --- |
| **Security Master & Search** | `netlify/product/nortivo-engine.mjs`, `netlify/research/company-peers-index.mjs` | SEC EDGAR `company_tickers_exchange.json` (10,331 issuers, 12h cache) + bundled 1,514-company directory + 41 core US ETFs | Exact MIC venue IDs (`XNAS`, `XNYS`, `ARCX`, `BATS`), brand aliases (`google`, `tsmc`, `novonordisk`, `sp500`), spaceless matching, OTC exclusion |
| **Quotes & 6-Timeframe OHLCV** | `netlify/product/nortivo-engine.mjs` | Primary: Yahoo v8 Chart (`5d/1d` spot, `1m`/`5m`/`15m`/`30m`/`60m`/`1d` bars). Failover: Tencent quote + `usfqkline` (`qfqday`) | Exact prior-session `previousClose` (never multi-year `chartPreviousClose`), split/dividend adjustment with OHLC clamping, completed bars only |
| **Adjusted Daily History** | `netlify/product/nortivo-engine.mjs` | `5y/1d` Yahoo adjusted series, `qfqday` Tencent fallback | Exchange-midnight `America/New_York` timestamps, `publishedSession` cutoff, longest trailing contiguous US trading-session streak (52–1,000 bars) |
| **Dual-Tier FX Engine** | `netlify/product/nortivo-engine.mjs`, `netlify/research/fx-reference-rates.mjs` | Tier 1: Interbank spot FX (`FROMTO=X` + inverse). Tier 2: ECB 90-day official XML + Norges Bank official SDMX-JSON (for NOK crosses) | True observation timestamps, 300s `current` freshness enforcement |
| **Dual-Wire News & Filings** | `netlify/product/nortivo-engine.mjs`, `netlify/research/open-market-engine.mjs` | Ticker: SEC EDGAR decoded 8-K/10-K/10-Q/6-K/20-F + Yahoo Finance ticker RSS. General: Fed, ECB, Norges Bank, Bank of Canada RSS + Yahoo market RSS | Normalized `NEWS_CONTRACT`, deduplicated URLs/titles, excerpt gating via `PRODUCT_NEWS_EXCERPTS_APPROVED` |
| **Multi-Agency Macro Calendar** | `netlify/product/nortivo-calendar.mjs`, `services/market-data/providers/public-feeds.mjs` | BLS `.ics`, BEA `.ics`, Federal Reserve FOMC schedule, U.S. Treasury Fiscal Data auctions, ECB Governing Council, Norges Bank policy calendar | Deterministic `ntv:*` IDs, IANA DST conversion to UTC, importance tiers 1–3, partial-agency fault tolerance, `CALENDAR_CONTRACT` |
| **Fundamentals & Peers** | `netlify/research/open-market-engine.mjs` | SEC EDGAR US-GAAP & IFRS XBRL + ECB FX ADR valuation + scale-matched peer index | 5y + 5q + rolling TTM, ROIC, Piotroski F-Score, Altman Z-Score, truthful empty analyst consensus |
| **WebSocket Quote Relay** | `services/terminal-pro/stream-sources.mjs`, `services/terminal-pro/quote-server.mjs`, `netlify/product/stream-grant.mjs` | `nortivoEngineSource` (1s regular / 15s closed polling with Tencent fallback) | Signed 60s grant tickets, strict MIC matching, `quoteSessionFreshness` evaluation |
| **Strategy, Adviser & AI** | `execution-strategy.mjs`, `stock-analysis.mjs`, `market-watch.mjs`, `stock-adviser.mjs`, `ai.mjs` | Server-side deterministic BigInt SMA simulation, scenario checks, citations | Zero invented prices or consensus figures |

## Commercial Readiness Matrix

Be transparent with customers and regulators about what is public-domain ready today versus what requires an external regulated agreement before public paid redistribution:

| Capability | Status on Nortivo's Engine | Cost / Requirement |
| --- | --- | --- |
| Security Master (SEC EDGAR) | Ready today | $0/mo public government data (requires honest `SEC_USER_AGENT`) |
| XBRL Fundamentals, Quant Forensics & Peers | Ready today | $0/mo public SEC EDGAR + ECB reference data |
| Multi-Agency Macro Calendar | Ready today | $0/mo official BLS / BEA / Fed / Treasury / ECB / Norges Bank schedules |
| Official Reference FX (ECB / Norges Bank) | Ready today | $0/mo public central-bank reference rates |
| Central-Bank & SEC Regulatory Wires | Ready today | $0/mo official RSS/EDGAR feeds |
| Strategy Backtesting, Scanner, Stock Adviser | Ready today | First-party server engines |
| **Card Payment Processing** | External provider required | **Stripe** account & live keys required to charge customer cards |
| **Live Real-Money Stock Execution** | External regulated broker required | Licensed broker-dealer **OAuth approval** (e.g., Alpaca Connect) required for real-money custody and order routing |
| **Commercial Real-Time US Equity Quote Redistribution** | Direct exchange agreement recommended before paid public launch | Replace/augment the public upstream slot in `nortivo-engine.mjs` with a direct exchange redistribution license (e.g., IEX TOPS `$500/mo` flat, Nasdaq Basic, Cboe One, or CTA/UTP SIP) before billing public subscribers for redistributed real-time US equity quotes |

## V4 Live Stock & Consolidated Crypto Feedhandler (2026-12-19)

- **US Equity L1 & Failover**: `netlify/research/tencent-quote.mjs` (`extractMicrostructureFields`) parses all verified 73-field L1 values (`open`, `dayHigh`, `dayLow`, `volume`, `turnover`, `turnoverRate`, `amplitudePct`, `vwap`, `bid`/`bidSize`, `ask`/`askSize`, `spreadBps`). `nortivoEngineSource` polls up to 50 US symbols per batched Tencent request (~1s open-session cadence) with seamless Yahoo v8 Chart failover and live forming `1m`/`5m`/`15m` bars (`services/terminal-pro/live-bar-builder.mjs`).
- **3-Exchange Consolidated Crypto Engine**: `netlify/product/nortivo-crypto-live.mjs` (15 USD pairs, composite NBBO with stale/outlier/crossed-book guards, Coinbase → Kraken → Binance.vision candle failover, 365-day analytics) and `services/terminal-pro/crypto-stream.mjs` (concurrent Coinbase WS, Kraken WS v2, Binance.vision combined stream).
- **Streaming & API Wiring**: Wired into `stream-grant.mjs` (`issueCryptoStreamGrant`, `feed: 'nortivo_crypto'`), `quote-server.mjs` (24/7 crypto, 200ms fanout pacing, `GET /metrics`), `providers-data.mjs`, and `providers.mjs` (`product-crypto-live`).
- **Commercial Roadmap & Live Benchmarks**: See [`docs/NORTIVO_LIVE_DATA_ROADMAP.md`](./NORTIVO_LIVE_DATA_ROADMAP.md) for measured latencies (`353` live ticks in `5.0s` / `70.5 ticks/sec`, `62 ms` Coinbase candles, `61 ms` analytics) and the verified 2025/2026 commercial redistribution cost ladder.
