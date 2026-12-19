# Nortivo's Engine V4 — Live Stock & Consolidated Crypto Feedhandler Roadmap

Last updated: 2026-12-19

## 1. What Was Built in V4

Nortivo's Engine V4 adds a production-structured, multi-venue real-time market-data feedhandler stack designed so **licensed commercial upstream feeds plug in cleanly via adapter configuration** without rewriting downstream APIs, caches, bar builders, or WebSocket fanout:

### A. Live US Equity Feedhandler (Tencent 73-Field L1 + Yahoo v8 Failover)
- **Full L1 Microstructure Extractor** (`netlify/research/tencent-quote.mjs`):
  - `extractMicrostructureFields()` extracts verified fields from Tencent `qt.gtimg.cn`'s 73-field payload: `open` (`[5]`), `volume` (`[6]`), `bid`/`bidSize` (`[9]/[10]`), `ask`/`askSize` (`[19]/[20]`), `dayHigh`/`dayLow` (`[33]/[34]`), `turnover` (`[37]`), `turnoverRate` (`[38]`), `amplitudePct` (`[43]`), `vwap` (`[67]`), and computed `spreadBps`.
  - Guards against crossed books (`bid > ask`), pathological spreads (`> 2000 bps`), and inverted day ranges (`dayLow > dayHigh`).
  - `normalizeTencentQuote()` (`metadata: false`) remains 100% backward-compatible with legacy callers.
- **Batched Primary Polling + Automatic Failover** (`services/terminal-pro/stream-sources.mjs`):
  - `nortivoEngineSource` batches up to **50 US symbols in 1 HTTP request** (~1s cadence when regular market is open) and seamlessly falls back to Yahoo v8 Chart (`max 12` concurrent) for any missing/rejected ticker or during Tencent `429`/network cooldowns.
  - Feeds every tick through `createLiveBarAggregator()` to produce `tickDirection` (`up`/`down`/`flat`) and provisional forming `1m`/`5m`/`15m` candles (`complete: false, provisional: true`).
  - Pluggable adapter slot `NORTIVO_LIVE_STOCK_ADAPTER` (`hybrid`, `iex-tops`, `alpaca-iex`, `alpaca-sip`) reported via `engineStats().liveAdapter`.

### B. Real-Time 3-Exchange Consolidated Crypto Engine
- **15-Pair Institutional Spot Universe** (`netlify/product/nortivo-crypto-live.mjs`):
  - `BTC-USD`, `ETH-USD`, `SOL-USD`, `XRP-USD`, `BNB-USD`, `ADA-USD`, `AVAX-USD`, `DOGE-USD`, `LINK-USD`, `DOT-USD`, `LTC-USD`, `BCH-USD`, `UNI-USD`, `ATOM-USD`, `SUI-USD`.
  - Canonical instrument IDs: `CRYPTO:<PAIR>:USD` validated by `cryptoInstrument()` (keeping equity `instrument()` strict and isolated).
- **Deterministic Composite NBBO & Safety Guards** (`consolidateCryptoQuotes`):
  - Evicts stale venues (`> 15s`), rejects price outliers (`> 150 bps` from median; on 2-venue disagreement prefers direct USD venues `coinbase`/`kraken` over USDT `binance`), flags crossed multi-venue books (`crossedMarket: true`, `arbSpreadBps`) and picks the tightest uncrossed single-venue USD book for displayed `bid`/`ask`/`spreadBps`.
- **REST Snapshot, Batch, Candle Failover & 365-Day Quant Analytics**:
  - Single-call Kraken batch + single-call Binance.vision batch + parallel Coinbase Exchange ticker.
  - `cryptoCandles` (`1m`, `5m`, `15m`, `1h`, `1d`) with automatic Coinbase → Kraken → Binance.vision failover and strict OHLC clamping.
  - `cryptoAnalytics` reuses `nortivo-quant.mjs` with `periodsPerYear: 365` for daily crypto bars (default `252` unchanged for equities).
  - Wired through `handleIntegrations` action `product-crypto-live` (`catalog`, `quote`, `batch`, `candles`, `analytics`).
- **3-Exchange Real-Time WebSocket Aggregator** (`services/terminal-pro/crypto-stream.mjs`):
  - Concurrent persistent sockets to **Coinbase Exchange WS** (`wss://ws-feed.exchange.coinbase.com`), **Kraken WS v2** (`wss://ws.kraken.com/v2`), and **Binance.vision combined stream** (`wss://data-stream.binance.vision/stream` with `bookTicker` + `24hrMiniTicker`).
  - Independent exponential reconnect per venue, 20s Kraken ping keepalive, 500ms debounced Binance stream rebuilds, and real-time `LiveBarAggregator` forming candles.
  - Wired into `stream-grant.mjs` (`issueCryptoStreamGrant`, `feed: 'nortivo_crypto'`) and `services/terminal-pro/quote-server.mjs` (24/7 `marketOpen: true`, 200 ms fanout pacing for selected instruments, plus read-only `GET /metrics`).

### C. Shared Real-Time Live Bar Builder (`services/terminal-pro/live-bar-builder.mjs`)
- Builds `1m`, `5m`, and `15m` OHLCV + VWAP + `tradeCount` bars strictly marked `{ complete: false, provisional: true }` while forming, freezing to `{ complete: true, provisional: false }` in a bounded ring buffer on rollover.
- Rejects out-of-order ticks across all configured intervals (`at < lastAt`) so late prints never mutate higher-timeframe or closed bars.

---

## 2. Live Measured Benchmarks (2026-12-19, Node `v24.22.3`, Local Mac)

| Benchmark | Result |
| --- | --- |
| Tencent 15-symbol L1 batch (`AAPL`..`V`) | `15/15` in `2,227 ms` (1 HTTP call); `AAPL` bid `338.50 (80)` / ask `338.75 (120)` (`7.38 bps`), VWAP `336.57`, vol `146,212,118` |
| Crypto 15-pair 3-exchange REST batch | `15/15` in `2,451 ms` cold; `BTC-USD` 3 venues active (`div 7.62 bps`, crossed guard active), `ETH-USD` `0.06 bps`, `SOL-USD` `1.67 bps` |
| `cryptoCandles('BTC-USD', '1h', 100)` | **`62 ms`** from Coinbase Exchange |
| `cryptoAnalytics('ETH-USD', '1d', 'BTC-USD')` | **`61 ms`** (`periodsPerYear: 365`, RSI-14 `46.45`, Sharpe `-0.31`, Vol `58.66%`, VaR95 `4.62%`, Beta `1.114`) |
| 5s live 3-exchange WebSocket (`BTC`, `ETH`, `SOL`) | **`353` ticks (`70.5 ticks/sec`)**, `0` reconnects (Coinbase `52`, Kraken `9`, Binance `292`), `353` composite NBBO publications, live forming `1m` bars (`164` BTC / `161` ETH / `23` SOL trades) |

---

## 3. Commercial Licensing Economics (Honest B2B Redistribution Ladder)

Public web endpoints (`qt.gtimg.cn`, Yahoo Finance Chart, and uncontracted public crypto WebSockets) are useful for engineering development, internal testing, and non-redistributed prototyping, **but cannot legally be resold as a commercial B2B external market-data feed**.

The engineering moat is the feedhandler, L1/NBBO consolidator, outlier/stale guard, live bar builder, WebSocket fanout hub, and unified API already built in V4. Moving to commercial external redistribution is a **pure upstream licensing & adapter upgrade**:

| Stage | Feed | Approximate Monthly Cost | Redistribution Terms (Verify Directly at Contract) |
| --- | --- | --- | --- |
| **0. Dev / Delayed** | **IEX Delayed (15m)** | **\$0 / mo** | Free 15-minute delayed US equity data |
| **1. First Commercial Launch** | **IEX TOPS (Real-Time L1)** | **\$500 / mo flat** | No per-user device fees, no extra external redistribution fee (IEX DEEP L2: \$2,500/mo; DEEP+: \$3,500/mo) |
| **2. Full US Coverage (~99%)** | **Nasdaq Basic** | **~\$1,300/mo base + \$350/mo consolidation** | Plus per-user fees (~\$27.30/mo pro, lower non-pro tiers) |
| **3. Multi-Exchange Alternative** | **Cboe One Summary** | **~\$5,000/mo external base** | Offset by per-user credits (\$0.25/user/mo non-pro, \$10/user/mo pro) |
| **4. Consolidated National Tape** | **US SIP (CTA + UTP)** | **~\$3,500+/mo access + ~\$3,000+/mo redistribution + ~\$9,500+/mo non-display** | Plus ~\$3/user/mo non-pro and ~\$66–\$92/user/mo pro |
| **5. Crypto B2B Redistribution** | **Coinbase Institutional / Kraken / Binance Enterprise** | Partner agreement | Execute Market Data Distribution Agreements directly with each venue; plug into existing 3-venue adapters |

> **Important:** Pricing figures above reflect publicly posted 2025/2026 exchange fee schedules researched on 2026-12-19 and must be confirmed directly with each exchange's market-data licensing desk before signing or launching paid external redistribution.

## 4. Recommended Cutover Path
1. Keep **Tencent + Yahoo + Public Crypto WS** strictly for local/internal development and private owner testing (`executionEligible: false`).
2. Before selling live external Terminal Pro quotes commercially, activate **IEX TOPS (\$500/mo flat)** via the `iex-tops` / `alpaca-iex` adapter slot and sign commercial distribution agreements with **Coinbase / Kraken** (and Binance where permitted in target jurisdictions).
3. Record license `documentRef`, `validUntil`, `streaming: true`, and `externalDisplay: true` inside `PRODUCT_PROVIDER_RIGHTS_JSON` so fail-closed entitlement checks remain active automatically.
