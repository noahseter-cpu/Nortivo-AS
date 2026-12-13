# Nortivo Trading Terminal Pro backend

This is the Invest application API. The deployable website still uses the shared Netlify function. The extracted package uses the same product handler, data adapters, WebSocket quote relay, execution worker, Stripe webhook and database migrations. It includes the shared widget schema and research data for AI evidence lookup. It excludes the website UI, forum, KORVNT, private records, owner provisioning and all deployment credentials.

## Run the isolated package

Use Node.js 24 in the extracted folder. The sandbox listens on loopback and discards its SQLite database when it stops. It never reads provider credentials, sends orders, opens checkout or starts the worker.

```sh
npm ci --ignore-scripts
npm test
npm run worker:check
npm start
```

Open [the anonymous API entry point](http://127.0.0.1:4499/.netlify/functions/terminal?action=product-entry) or request [the catalog](http://127.0.0.1:4499/.netlify/functions/terminal?action=product-plans). Use `npm start -- 4500` to pick a different port. The web root returns 404. In the full Nortivo checkout use `npm run terminal:api` and `npm run terminal:extract`. Extraction makes a new snapshot in `.local` by default. An optional empty destination path must not already exist.

`npm run terminal:status` sends two anonymous GET requests to Invest production. It prints selected readiness flags only. Exit 0 means the public checks pass, 1 means the release is blocked, and 2 means the response could not be verified. A pass alone cannot certify authenticated customer flows, settlement or real order handling.

## API

`netlify/product/api-contract.mjs` drives the router. The extracted `api-contract.json` lists the action and method pairs, aliases, stock screening and crypto simulation inputs, quote stream protocol and Stripe webhook path.

- Send GET or POST to `/.netlify/functions/terminal?action=NAME`. The default action is `session`.
- Use the same origin and the HTTP-only session cookie. Send JSON for POST and echo the session's CSRF token in `X-CSRF-Token` for authenticated changes. Never record tokens, OAuth callbacks or raw provider bodies.
- Keep the same request ID for a retry of the same receipted intent. Use a new UUID for a different intent. A request ID alone does not make every action replayable. Reconcile uncertain broker or billing outcomes before attempting another action.
- Responses are JSON except for downloads and redirects. Errors use `error.code` and `error.message`. Rate limits can include `Retry-After`.
- `product-entry` returns session kind, capabilities and an optional account snapshot. `product-plans` returns prices and provider readiness. Guest replay stays read-only. Legacy `command` and `broker` are rejection paths in product mode.
- Stripe sends signed POST requests to `/.netlify/functions/stripe-webhook` using the unmodified request body. The sandbox does not expose the webhook.

### Trading operations

| Action | Input | Result or condition |
| --- | --- | --- |
| GET product-catalog | q or symbol | Supported US instruments |
| GET product-quotes | instrumentId such as XNAS:AAPL:USD, optional resolution | Quote with source, time and freshness, optional bars |
| POST product-stream-ticket | instrumentId, optional watch boolean | Pro session with a configured feed. Returns url, ticket and renewAfterMs |
| GET or POST product-layout | For a write send requestId, latest revision and layout | Account-specific Pro layout and revision. On a 409, fetch the latest layout and reconcile changes |
| GET product-news, product-calendar | Optional symbol for news | News items or calendar events |
| GET or POST product-watchlist, product-reminders | For a write use requestId, type add/remove, instrumentId or eventId | Saved list or in-app reminders |
| POST product-stock-analysis | instrumentId, analysis (`stock` or `intraday`), optional roundTripCostBps | Pro screening with evidence, limitations and source times or reasons the check was blocked |
| GET or POST product-crypto | GET reads the account's simulation. POST takes an operation of `backtest`, `start` or `stop` | A comparison or the latest paper run. No exchange orders |
| GET product-ai-usage, POST product-ai | For explanations send requestId, kind basic/advanced, question and optional evidence references | Usage or an explanation with limits |
| GET or POST product-strategy | For a save use requestId, strategy and optional strategyId | Versioned daily moving-average strategies |
| POST product-backtest | strategyId or strategy, optional costs | Simulated next-open results on completed daily history |
| POST product-scan | instrumentIds, one to eight distinct instruments | Completed daily 20/50 readings |
| GET product-broker-status, product-broker-orders | Account session | Connections and order records |
| POST product-broker-consent | Send requestId, connectionId, expectedAutomationRevision and risk limits. Automation also requires the reviewed strategyId and positive integer strategyVersion | A changed strategy or account requires another review. Live consent remains separate |
| POST product-broker-order, product-broker-cancel | Confirmed intent or intentId, requestId and applicable step-up | Submission state or cancellation. An accepted intent is not a fill |
| GET product-health, POST product-health-probe | Authorized operator with MFA. Probes require a requestId and explicit services | Health evidence. Provider calls can use quota |

The operator probe uses the signed-in operator’s feed by default. To verify customer licensing and connectivity separately, send `audience` equal to `customer` with an explicit subset of `market`, `strategy`, `news` and `calendar`. This mode excludes AI requests and broker actions.

For `product-layout`, send `layout` with an `order` array containing every widget ID once and a `hidden` array containing only the removed IDs. The shared registry lives in `dist/terminal/widget-layout.mjs`. A hidden panel can be restored without recreating its data. Send `layout: null` to return to the default. Start from the revision returned by the latest GET and reuse the request ID only when retrying that same save.

See `netlify/product/service.mjs` for authentication and account dispatch, `providers.mjs` for services, `execution.mjs` for order state, and `worker.mjs` for durable processing. The customer quote adapter supports 1min, 5min, 15min, 30min, 1h and 1day bars. WebSocket prices update the displayed quote independently of those bars. All stream quotes carry `executionEligible: false`.

### Order and account checks

- Use the connection’s `automationRevision` shown when the owner reviewed the form. Send that value as `expectedAutomationRevision` for both risk limits and strategy approval. On `CONSENT_CONFLICT`, reload the settings and ask for a fresh decision. A retry with the same request ID and body returns the current connection with `replayed: true`. Reusing the ID with changed terms fails.
- Stop invalidates earlier automated decisions on both sides, including queued reductions. A fresh approval increments the approval revision even for the same strategy. Old queued automated orders without an exact binding are rejected. Explicitly confirmed manual reductions still require a verified long position. Stop leaves orders already sent to the broker in place. Reconcile an uncertain submission by client order ID before taking further action.
- The daily crossover worker evaluates a completed bar only in the next scheduled US session. Both the local exchange calendar and the broker must permit trading. Outside calendar coverage, automation waits for an update. A successful evaluation records the session close so subsequent ticks can skip the history read. The worker records cycle duration, longest wait before processing an account and skipped ticks in the internal worker health record.
- Daily history requires confirmed daily bars. The adapter checks consecutive sessions where the exchange calendar has coverage. Outside coverage it rejects weekends and gaps of a week or more. Strategy readiness requires the latest published session. A key or permission change requires fresh evidence from the affected feed.
- The last risk check requires a flat position, no outstanding buy and no unmatched buy fills in the current US trading day for automatic entry. The worker considers fills across connections for the same account and mode, even after a restart. An earlier sale or an ambiguous timestamp cannot clear a newer buy. An incomplete holding or a contradictory fill blocks the affected operation. The worker checks uncertain fills again by the original client order ID. A missing order requires review at the broker.
- Open orders and their protective legs must identify their broker order, symbol, side and remaining shares. Cancellation checks the exact order and account before sending a request. If the broker reports a replacement, refresh and review it separately. The worker follows the linked order IDs and keeps a reservation while the successor is unresolved. Check the broker directly if the chain exceeds eight links or an account snapshot stays inconsistent. A pending order keeps its original expiry.
- Unlisted accepted buys require enough buying power to cover both the outstanding commitment and the new ticket. A listed reservation already reflected by the broker counts once. The worker preserves partial fills observed before cancellation. An invalid acknowledgement cannot put a submission back in the local queue.
- A newer broker refresh supersedes earlier reads, even if both started in the same millisecond. The daily strategy sells up to the approved whole-share quantity. A holding below one share produces `FRACTIONAL_POSITION` in `lastSkippedReason` on a sell signal. Manage fractional remainders at the broker.
- Broker failures block other connections to that same account and mode. The worker continues checking independent accounts under the same owner lease and reports the affected connection IDs with a degraded tick.
- A pending order expires after two minutes at most. Automated orders also expire at the session close. Entry checks require positive prior and current equity and a permitted, undelayed price no older than 15 seconds. The worker rechecks time, account approval, order state and lease after the asynchronous broker checks.
- On a chart-only failure, a quote response may contain `chartStatus: "unavailable"`, an empty bar list and a display-only price. Clear old candles or mark the chart unavailable. Permission loss and provider-wide throttling still block reads.
- The adapter caps current quote caching at the observation deadline. Already stale observations get a brief cooldown. An unknown market flag never qualifies for execution. An executable quote and its delivery must belong to the same regular session. With markets closed, HTTP and WebSocket observations older than four days are stale. A Twelve Data rate limit pauses new upstream stock and FX requests on the same credential until retry is permitted. This conservative policy assumes a shared quota.
- A plan confirmation must match the subscription item, current period, target price and effective date in the preview. Request a new preview when these change. For immediate upgrades the server repeats the preview at the original proration time and rechecks the amount and currency. On `BILLING_REVIEW_REQUIRED`, reconcile the subscription and invoice before trying another payment. A provider update can have taken effect even when its final invoice needs review.
- Checkout recovery keeps the original creation parameters, including language and return addresses. A duplicate request only reuses the same open session. On `CHECKOUT_EXPIRED`, refresh the subscription status before asking for another checkout.
- At a candle boundary, the next chart request must obtain a fresh observation. A concurrent successful IEX request cannot clear an active rate limit. The relay drops future-dated ticks before they can suppress a correctly timed update.
- Webhook and refresh reads use account revisions to resolve concurrent subscription updates. When a schedule response is lost, a retry, webhook or refresh can recover an already committed schedule from its approved terms and verified phases. An expired preview cannot authorize another write.
- For a renewal change, reuse the request ID only for that exact operation. An earlier cancel or resume can be superseded. Use the returned billing state rather than inferring the current renewal status from the action name.

- Submitted orders count toward the UTC daily cap even if the broker later expires an unfilled remainder. A local cancellation before submission does not count. If the broker position disagrees with confirmed fills, the worker waits within the original order lifetime. Direct trades elsewhere in the same account may keep the position inconsistent. Reconcile these at the broker before submitting another request.
- An account read failure blocks transmission and allows another check on recovery. Confirmed loss of eligibility still disables automation. A tied moving average produces a hold.
- A valuation requires the correct listing and an observation on or after the effective split date. A missing mark makes the valuation partial. Earlier recorded snapshots remain unchanged. Cross-currency rates have a five-minute observation limit. Current IEX marks have a two-minute limit.
- If a late renewal write overtakes a newer confirmed choice, a retry can reconcile the same subscription and period using the recorded decision. A changed period or replacement schedule requires review.

### Stock screening and AI explanations

A validated AI result is stored under its original request ID before the final usage update. For `AI_SETTLEMENT_PENDING`, retry the identical request with that ID. The retry completes the usage update or returns the existing answer without another model call. If a provider result cannot be saved at all, `AI_STORAGE_UNAVAILABLE` requires investigation. Never infer completion from a provider health signal. After three minutes an unresolved reservation reports `AI_REQUEST_UNCONFIRMED`. Check the original receipt and usage before requesting another explanation. The original month retains the charge while the displayed allowance follows the current month. Quote freshness is checked at dispatch and again at delivery, including replay.

Send a US listing such as `XNAS:AAPL:USD`. The assumed round-trip cost defaults to 10 basis points and accepts 0–500. The server checks the listing and computes the assessment. Check `status` before displaying a reading. A successful HTTP response can contain `blocked` and a list of `blockers`. An `observed` assessment includes the regime, supporting and conflicting evidence, and `executionEligible: false`.

- `stock` uses 50 consecutive adjusted sessions. The latest close becomes due after the licensed delay plus 15 minutes.
- `intraday` needs all completed regular-session five-minute bars with volume, at least six bars, and more than 15 minutes left before the scheduled close. The undelayed quote must be at most 30 seconds old and at or after the last bar close. The check compares two closes and the quote with the opening 15-minute range, estimated VWAP and costs. It also checks relative volume and reports swing structure separately.

When `canExplain` is true, request `product-ai` with `kind: "advanced"`, a request ID, a question and the same screening inputs. Omit portfolio, filing, news, calendar and strategy references. The server recomputes the assessment. The model selects a supported observation, caveat and language. The server validates the citation and renders the explanation. This action uses the Pro AI allowance and cannot place orders.

The server checks permissions and freshness before sending evidence, at delivery and on replay. Intraday evidence expires at the next five-minute boundary, when the quote ages out or when the session window closes. Daily evidence expires when a newer close is due. On HTTP 409 `ANALYSIS_BLOCKED` or `AI_ANALYSIS_EXPIRED`, refresh the screen. A completed AI request may already count toward usage. Use a new request ID only for a new explanation.

### Stock adviser in Terminal Pro

Set `advisor` to true on the stock check. Choose `horizon` from `30m`, `60m` or `close` for intraday and `5d` or `20d` for daily history. The defaults are the close and 20 sessions. For cost calculations, `positionUsd` includes both fees and buy slippage. The default is $250 intraday and $1,000 daily. `roundTripFeeUsd` defaults to $2 and `slippageBps` to 2 on each side. These settings replace the simple basis-point estimate. Use `lang` of `en` or `nb`.

The server checks completed candles and compares the stock with SPY, or QQQ for SPY. The intraday simulation needs at least 12 five-minute bars and the requested window must fit before the close. Missing or flat history can leave `advisor.scenarios` null. The chart may still be available. News and calendar coverage depend on source rights. Headline flags identify topics for verification.

Opening the adviser, selecting a different exit or pressing **Check again** runs the price calculation. A new **Ask AI** request checks the data and recalculates the paths once before requesting one explanation. A replay of a completed request revalidates the original result. The selector determines the window. The client and server reject common conflicting English and Norwegian duration phrases before AI usage. Free text is not a general calendar parser.

News processing keeps the most recent valid edition of a story. A malformed feed leaves coverage unavailable. Calendar results require evidence of publication at or after the scheduled release. Older cached interpretations need a fresh assessment.

The displayed break-even threshold retains sub-cent precision. A second reference rounds up to a cost-covering whole-cent price. Check the venue’s accepted price increments separately. Headline tags use text rules. An ambiguous report requires review. Interpretation changes invalidate cached verdicts independently of numerical forecast history.

For intraday checks, `advisor.scenarios.endpoint.startAt` is the server assessment time. The latest eligible quote supplies the starting price, with its own observation time in `asOf`. All paths end at `endAt`, 30 or 60 minutes later or exactly at the scheduled close. A window that no longer fits yields no scenarios. Daily scenarios use trading sessions and leave the two clock fields null. The endpoint contains USD entry, break-even and simulated exit prices (mean, P10, median and P90). `endpoint.aboveEntryCount` counts price increases. Only `scenarios.positiveCount` counts gains after costs. Identical input can reproduce scenarios, including repeated prices.

Each check samples blocks of three adjacent centered log returns under eight equally weighted assumptions, with 512 paths each. The score measures endpoint price changes after one hypothetical round trip. It excludes dividends, taxes and intra-window stops. The assumptions are deliberately varied. Their frequencies have no calibration as real-world probabilities. Fewer than 2,049 gains preclude a positive majority. The screen also requires positive mean and median at both cost levels, more than four groups with positive medians, adequate history, acceptable downside, a corroborating chart and benchmark, and no unresolved feed warnings to return `watch`. Recent completed windows can flag a cost mismatch.

When both instruments have a complete window of the requested length, `advisor.matchedWindow` compares their close-to-close price changes and largest peak-to-trough declines over those exact bars. An intraday lead since the open that reversed in this window blocks Watch. No shorter interval substitutes for missing data or a fractional interval to the bell. The regular benchmark still uses the current readings.

`scenarios.drawdown` reports the median and 90th percentile of the largest price decline from an earlier peak, measured at simulated steps from entry onward. It misses moves inside each step. `scenarios.tripleCosts` reports net mean and positive share after tripling both fees and per-side slippage on the same 4,096 paths. It is null if fees alone exhaust the budget. This is an additional sensitivity check. The original and double-cost tests still determine cost eligibility.

`advisor.scenarios.payoff` separates positive, negative and flat net outcomes. Average gains and losses use only the relevant group, with null for an empty group. The break-even win rate uses both group averages and excludes ties. It is null if either group is empty. Expected shortfall is the signed average of the worst 5% by weight, including a fractional boundary path. The adviser translates these percentages of the full position budget into USD. If dropping the scenario with the highest mean erases a positive net mean, a warning explains the dependence. Removing one equally weighted assumption also changes the balance of shocks.

`advisor.entryCheck` compares at least two completed, non-overlapping windows of 30 or 60 minutes with a hypothetical start one five-minute close later. Both use the same exit close and full ticket costs. With three or more windows it also shows the original mean excluding exactly one best window. The adviser flags a positive average that vanishes in either comparison. These are retrospective price comparisons. They cannot establish fills, sub-minute latency, independent model performance or a trading advantage. Neither diagnostic changes forecasts or votes on the verdict.

For 30- and 60-minute checks, `advisor.forecastCheck` compares past simulated medians with the simple assumption of an unchanged price. The server replays non-overlapping windows backwards from the last completed candle, using only earlier session bars at each cutoff, with at least 20 bars for each simulation. The starting mark is the last completed close at that cutoff. The comparison reports mean absolute price errors relative to the starting price, before costs. Three or more comparisons with average error at least as large as the unchanged-price baseline can downgrade a watch. They cannot promote a trade. Replays share session history and cannot establish independent accuracy. There is no comparison if the window is unsupported or the history is too short. These are research filters with no established predictive performance.

Send the same settings and a question to the advanced explanation only on user request. The model ranks evidence, a risk and a next check. The server renders the numbers and verdict. Restricted sources are omitted and an active warning that the model cannot review disables the explanation. The local fixture preview uses no AI. Run `node scripts/preview-terminal-pro.mjs 4871 --offline` from the website repository to try the interface.

The `block-resample-v2` sampler centers each position in a three-return block over all eligible starts. This also covers truncated blocks. Historical windows and simulated paths use the same net profit formula. Exact cost recovery counts as break-even. Prior learning records stay in their original namespace and cannot adjust the new sampler or provide a cached explanation for it.

#### Forecast learning on the local Mac

When the authorized local Terminal Pro service uses SQLite, each eligible adviser reading freezes a price forecast before its outcome is available. The next valid check for this listing using the same analysis type and feed scores any due windows that the supplied history can verify, then fits the next estimate. This runs inside the existing check with no additional market requests, broker calls, scheduled work or model calls. The earlier intraday forecast check is a retrospective diagnostic. Its reconstructed predictions do not count as new learning observations.

- A new forecast stays in memory until the last validity check. Blocked assessments and failed model requests leave the slot free. A storage conflict can withhold learning for that request while preserving an earlier forecast.
- The key in the local `jobs` namespace isolates user, listing, source, analysis type and model version. The 30-minute, 60-minute, closing, five-session and twenty-session series are separate. The first prediction for an origin candle and scoring close is retained. A new request, fee change or AI explanation cannot turn one result into many. Repeated checks through the same session close have just one final print.
- At a 30- or 60-minute exit the first five-minute close at or after the target is a proxy, less than five minutes later. The simulated sale window itself stays exact. A closing forecast uses the regular-session closing bar. Daily forecasts count exchange sessions through holidays and early closes, and use the published adjusted close. Both marks are reconstructed from the same history to allow for adjustments. An absent or ambiguous close stays unscored. Pending records beyond seven calendar days for intraday or 60 days for daily history are discarded on the next check. Missing periods never become wins or losses.
- `advisor.learning` contains only a summary. With zero outcomes the estimate equals the entry price. On each update the last 128 paired movements fit a bounded multiplier on the scenario median's percentage change from entry. Weighted least squares uses a 0.25 penalty on the squared multiplier, scales down changes over five percentage points and gives overlapping forecasts less influence. The multiplier lies between zero and one. Each estimate is scored using its original weight before the actual outcome changes the fit. Errors are mean absolute price differences as percentages of entry, before costs.
- `learning.recentCheck` scores up to 12 recent non-overlapping settled forecasts, taking the latest target first. With six or more such observations, an adaptive mean absolute error strictly above both comparison errors downgrades Watch to Wait. These counts are caution thresholds chosen for this screen. They do not establish statistical significance. The check does not refit the old predictions or reset the learned weights.
- The simulated path count and distribution stay separate. Once there is a completed sample, an estimate below or equal to the break-even price can only downgrade a Watch to Wait. The AI receives no learning history, local estimate, past errors or model weights. No provider candle history, raw price levels, ticket amounts or user text go into the learning record. A file-backed store keeps learning across restarts. The fixture preview skips learning entirely. No hosted storage was enabled. Learning can worsen future forecasts, and the metrics do not measure trading profit.

#### Response times

Price history, the benchmark and supporting research start in parallel. For the adviser, individual research reads have 5 seconds. The benchmark and overall research have 6.5 seconds. A timeout on an optional source marks evidence incomplete or unavailable and prevents a favorable watch if coverage is incomplete. The main price read has 15 seconds. A missed deadline there stops the analysis. Shared provider reads retain their own network timeouts and may finish later without modifying the result.

The AI fetch has at most 18 seconds. Intraday checks shorten this to leave one second before the earliest expiry of the quote, benchmark, candle or screening period. If fewer than two seconds are available for AI, the request stops before sending data. The web client caps an adviser check at 20 seconds and an optional AI request separately at 40 seconds, including reading the response. A deadline can produce an error. There is no automatic AI retry, and an unconfirmed response may still count against the allowance. No production latency or response availability is guaranteed.

#### Research evidence

The adviser adds `advisor.context` and matching source records under `advisor.watch`. The chart row uses 9- and 20-bar exponential averages, Wilder RSI over 14 changes, prior range and relative volume. The other rows cover news, issuer results, manager positions, analyst counts and social sentiment. Missing data stays unknown. The 4,096 price paths remain unchanged when a source or opinion changes.

- The Finnhub company scan checks up to 100 matching headlines, removes duplicates and excludes future or older-than-72-hour items. The screen shows up to five links. English phrases flag possible developments and leave ambiguous statements unclassified. Several negative publishers within six hours, an issuer event or a recent policy statement can add a warning. Headlines alone cannot confirm an event.
- For local use, `PRODUCT_PUBLIC_EVENTS=true` enables the allowlisted official newsrooms and central bank feeds. A declared `SEC_USER_AGENT` with a monitored business address also enables EDGAR submissions and [Company Facts](https://www.sec.gov/search-filings/edgar-application-programming-interfaces). Seven supported Nasdaq companies use a comparable 10-Q when newer, with dated 10-K figures as fallback. Two declining year-over-year company measures can hold a longer-term view. In the website checkout, `node scripts/preview-terminal-pro.mjs 4871 --public-research` combines these public sources with simulated prices. It disables the external AI and crypto feeds.
- The offline manager records use selected June and September 2026 [Form 13F](https://www.sec.gov/rules-regulations/staff-guidance/frequently-asked-questions-about-form-13f) reports from Berkshire Hathaway, Pershing Square, Tiger Global, Coatue and Bridgewater. The original tables are linked per position. Share-count changes can reflect corporate actions. No ranking, live trades, short exposure or current positions are inferred. A majority reporting fewer shares across at least two decreases plus a negative majority among five or more analyst recommendations can hold a longer-term reading.
- [Finnhub recommendations](https://finnhub.io/docs/api/recommendation-trends) combine strong and ordinary buys, holds, and strong and ordinary sells. [Stocktwits sentiment](https://firestream.stocktwits.com/documentation/sentiment-detail) uses aggregate labels for 15 minutes on day trades or 24 hours on longer checks. Retrieval times are shown. High activity with bearish sentiment, or extreme enthusiasm without chart confirmation, can prompt a wait. No posts or individual account data are collected. The model can only rank permitted evidence. A warning lost through permission filtering blocks the explanation.

### Crypto paper simulations

The API supports `BTC-USD`, `ETH-USD` and `SOL-USD` at `5m`, `15m` or `1h`. Each run simulates one long-only spot strategy. All responses have `executionEligible: false`.

| Operation | Request and behavior |
| --- | --- |
| GET | Read `run`, initially null. Use its `id` for changes |
| POST `backtest` | Pro. Send `operation`, `pair`, `interval` and optional `config`. Compares `trend`, `breakout`, `reversion` and `retest` without starting a run |
| POST `start` | Pro. Send the backtest inputs plus `requestId`, `strategy` and `paperOnly: true`. Use `operation: "start"`. Omit `runId` on first use. When replacing an inactive run, include its ID as `runId` |
| POST `stop` | Send only `operation: "stop"`, `requestId` and `runId`. The account can still read and stop its run after Pro access ends |

Only one run can be active per account. Reuse the original start or stop request ID for an identical retry. On HTTP 409 `PAPER_CONFLICT`, read the latest run before making changes. The API returns at most 40 recent fills. Stopping freezes the simulation without creating a closing trade.

A paper job stops on a gap in paid access. The configured drawdown limit includes equality. A restart cannot fill a trade for an interval before the job began. Stock replay keeps an observed opening price separate from the later close. An unverifiable fill, including one without reported volume, cannot count toward verified strategy selection.

All `config` fields are optional integers. Defaults are `initialCash` 10,000 USD, `feeBps` 60 and `slippageBps` 10 per side, `riskBps` 50, `maxExposurePct` 25 and `maxDrawdownPct` 10. The engine evaluates completed bars, simulates eligible entries at the following open and checks protective stops. Gaps can exceed planned risk. A drawdown halt freezes the close-marked ledger. Backtests include the final quarter as a separate holdout, doubled-cost stress, buy-and-hold comparisons and warnings.

**Worker.** Run `npm run terminal:crypto-paper` separately from the API and brokerage worker. It needs `PRODUCT_ENABLED=true`, the Supabase settings below and the same crypto feed and rights as the API. It starts immediately and checks due simulations every 30 seconds. It processes completed intervals in order and retries provider failures on subsequent ticks. Check `asOf` and `status` for progress. Access loss, a source change, inadequate catch-up history or a drawdown halt stop advancement. This worker never initializes a broker.

### Provider permissions and private studies

Record actual grants in `PRODUCT_PROVIDER_RIGHTS_JSON`. Each entry below needs a `documentRef` of at least eight characters, unexpired `validUntil`, `externalDisplay: true` and `nonDisplay: true`. Set `cacheSeconds` only as authorized.

| Entry | Additional requirements |
| --- | --- |
| `market` | Use provider `twelve`, include `US` in `markets` and specify a nonnegative integer `delayMinutes`. Intraday requires zero. Only enable `aiProcessing` with explicit permission. The private Nortivo owner feed cannot be used for AI explanations |
| `news` | `finnhub` with `US` and server-side `FINNHUB_API_KEY` for publisher news |
| `calendar` | `tradingeconomics` with `global` and `TRADING_ECONOMICS_API_KEY` for scheduled releases |
| `analysts` | `finnhub` with `US` and `FINNHUB_API_KEY` for analyst recommendations. Requires separate permission from news |
| `crowd` | `stocktwits` with `US` and server-only `STOCKTWITS_USERNAME` and `STOCKTWITS_PASSWORD` for Firestream. Grant `aiProcessing` on each feed only when the agreement allows it |
| `crypto` | Outside local mode set `PRODUCT_CRYPTO_FEED=coinbase` on API and worker. Use provider `coinbase`, include `crypto` in `markets`, set `derivedWorks: true` and `delayMinutes: 0`. Caching is capped at one hour and the candle interval |

The private CLI studies read public Coinbase Exchange history directly. Neither uses credentials or places orders. Keep the data local and separate from customer distribution.

- `npm run terminal:study` fetches 90 days of completed hourly observations plus warm-up history for each pair. It prints aggregate comparisons and warnings without raw candles or individual fills.
- `node scripts/crypto-history.mjs --fetch` creates the ignored, owner-only `.local/engine/daily-history.json` once. It requires complete daily UTC coverage from 2021-09-01 inclusive to 2026-06-15 exclusive. Omit `--fetch` to verify the cache offline and print dates and counts. `loadHistory(path)` validates and returns the stored series. Daily data is separate from the API's supported intervals.

## Web Terminal Pro quote stream

The browser asks the authenticated API for a single-use grant. It opens the returned WSS URL and immediately sends `{"type":"authorize","ticket":"<ticket>"}` as JSON text. Present each ticket within 15 seconds of issue and send the first frame within 5 seconds of connecting. Never put the grant in a URL, log or persistent storage. The relay sends `ready` with `heartbeatMs: 5000`, then `quote`, `status` and `heartbeat` frames. Reconnect after 16 seconds of silence. A heartbeat never changes an observation time. At `renewAfterMs`, request a fresh grant and send a new authorization frame on the same socket. Grants last at most 60 seconds. Changing the selected instrument requires a fresh connection.

With `watch: true`, the server adds up to seven symbols from the saved watchlist. The selected instrument takes priority over optional rows. Viewers of a given feed and instrument share one upstream subscription. The relay coalesces selected WebSocket prices at 200 ms and watchlist updates at one second. A change in freshness can be sent sooner. These are delivery intervals. Actual activity depends on the market and the provider. The relay never generates ticks to fill gaps.

- `asOf` records the provider observation and `receivedAt` records arrival. Timestamps never move backward on the same subscription. The relay marks open-session trades stale after 15 seconds. Outside the US core session, the label is `market_closed`.
- `price` is the last eligible trade. `bid` and `ask` are optional and carry their own `bookAsOf`. They expire after five seconds and disappear for crossed books and closed sessions. All socket prices are display only and carry `executionEligible: false`.
- Tencent shares one batch across viewers, with up to 50 symbols per request. Open-session polls are at least one second apart. After a successful closed-session read, a symbol waits one minute. Rate limits pause the batch. Missing symbols retry separately. Unknown latency stays `delayMinutes: null`, even when the latest observation looks recent.

If a watch row cannot fit, the relay sends an instrument-specific `unavailable` status with `reason: "capacity"`. It retries eligible watch rows when capacity changes. A selected instrument still takes priority. `GET /readyz` reports whether a feed is configured and active primary channels meet freshness and availability checks. An idle ready process does not establish upstream latency. `GET /healthz` remains the process liveness check.

### Provisioning

1. Run one persistent Node.js 24 service behind TLS using `npm run terminal:stream`. The optional `render-quotes.yaml` blueprint is separate from the worker and has automatic deploys disabled. Configure the approved feed privately. The relay listens on `PORT` (default 8080). `GET /healthz` only checks that the process responds. The upgrade path is `/v1/quotes` and the allowed production browser origin is `https://invest.nortivo.no`.
2. Give the API and relay the same private, random `PRODUCT_QUOTE_STREAM_SECRET` of at least 32 bytes, separate from the session secret. Keep account, database, broker and billing credentials off the relay. Set `PRODUCT_STREAM_MAX_SYMBOLS` on the relay according to the licensed allowance (1–50 per feed, default 8). Capacity, subscriptions and spent tickets are per process. Keep one instance until those controls are shared.
3. Select feeds as described below. After verifying the service, set `PRODUCT_QUOTE_STREAM_URL` to the exact `wss://<host>/v1/quotes` endpoint without query parameters on both Netlify Functions and Edge Functions. The Invest terminal edge route adds the configured origin to its connection policy. Leaving the URL unset disables new grants. The HTTP quote path remains available independently.

| Audience | API and provider setup |
| --- | --- |
| Customer Twelve Data | On the API use `PRODUCT_CUSTOMER_QUOTE_FEED=twelve` and the `market` rights entry with provider `twelve`. Give the relay `TWELVE_DATA_API_KEY` for its shared upstream socket. The API still needs its HTTP data key |
| Alpaca | On the relay set `PRODUCT_STREAM_ALPACA_FEED=iex` or `sip`, `PRODUCT_STREAM_ALPACA_KEY_ID` and `PRODUCT_STREAM_ALPACA_SECRET_KEY`. Use dedicated data credentials without trading access. On the API select the matching `alpaca-iex` or `alpaca-sip` in `PRODUCT_OWNER_QUOTE_FEED` or `PRODUCT_CUSTOMER_QUOTE_FEED`. For customers use the same rights key and provider `alpaca`. IEX covers one venue. SIP requires consolidated feed access. See [stock feed details](https://docs.alpaca.markets/docs/real-time-stock-pricing-data) and [authentication](https://docs.alpaca.markets/docs/streaming-market-data) |
| Owner Tencent | Set `PRODUCT_OWNER_QUOTE_FEED=tencent` on API and relay for verified private owner access. Relay requests are batched, with a target interval of one second during the US core session and one minute when closed |
| Customer Tencent | Only with explicit customer redistribution rights, set `PRODUCT_CUSTOMER_QUOTE_FEED=tencent` on both API and relay. Use a separate `tencent` rights entry with provider `tencent` |

For customer streaming, the matching `PRODUCT_PROVIDER_RIGHTS_JSON` entry on the API must have a real `documentRef` of at least eight characters, unexpired `validUntil`, `US` in `markets`, `externalDisplay: true`, `streaming: true` and `delayMinutes: 0`. Record only rights granted by the provider. Trading and strategy checks evaluate separate non-display permissions.

Set `PRODUCT_TENCENT_FALLBACK=true` on the API and relay to allow Tencent as backup for a different primary feed. Each customer needs a separate Tencent licence. The API signs both permissions into a short-lived grant and uses the earlier expiry. The relay requests a backup after a provider error, 1.5 seconds without a first trade or a primary observation older than three seconds during core hours (60 seconds outside them). A newer backup is marked `fallback: true`. A recovered primary must catch up before replacing it. HTTP history, research and execution keep their own data checks.

### Verification and limits

- For private quote testing in the full checkout, run `node scripts/preview-terminal-pro.mjs 4872 --tencent` and open [Terminal Pro on loopback](http://127.0.0.1:4872/en/terminal/). The preview uses Tencent for market observations with an unverified delay. The private chart adapter in `services/terminal-pro/preview-history.mjs` separately reads Yahoo Finance history for the selected listing. It sends a public ticker and interval, with no account details. It validates the US venue, currency, granularity and [core-session hours](https://www.nyse.com/trade/hours-calendars). It returns up to 500 completed candles and labels the latest candle end separately. Unfinished bars and standalone closing prints are excluded. Missing history leaves the quote available. History can also render while a quote is pending.
- Identical in-flight chart reads are shared. Up to 64 series are held in memory. A rate limit pauses new reads. An older cache result on error carries `history.stale: true`. During a closed session the relay can reuse up to 100 inactive observations within the original minute without changing their timestamps. Opening clears that cache.
- These two preview sources are for private display only. The preview blocks adviser and trading actions. Never expose it publicly. Commercial charts and orders keep their existing independent permission checks.
- With that preview running, `node scripts/check-terminal-quotes.mjs 4872 XNAS:AAPL:USD 50` checks delivery and renewal over 50 seconds. During core hours it reports the median and 95th percentile age and gap between distinct observation timestamps. These include provider timestamp rounding and market inactivity. Closed-market readings are excluded. A successful check alone cannot establish exchange latency or completeness.
- The extracted test suite exercises the [Alpaca stream](tests/product-alpaca-stream.test.mjs), [Tencent batching](tests/product-tencent-stream.test.mjs) and [combined failover](tests/product-quote-failover.test.mjs) with deterministic fixtures. Confirm exchange latency and coverage separately during an open session.

- In the full checkout, `npm run terminal:preview` serves the web UI on loopback with a synthetic account and simulated stock prices. Crypto simulations fetch public Coinbase Exchange candles and run an in-memory paper worker. Runs disappear when the preview stops. The extracted package includes loopback socket tests and the isolated HTTP sandbox. Neither requires live keys.
- `tests/product-quote-stream.test.mjs` exercises grant lifetimes, shared delivery, replay rejection, upstream fixtures and layout conflicts. `tests/product-transport-cost.test.mjs` checks concurrent HTTP read coalescing, freshness, permission changes and provider cooldowns. Identical eligible reads share an in-flight request within one process. Provider metering still uses the shared store. Check the configured HTTP credit budget separately from the streaming symbol cap.
- Before release, verify the actual provider account and rights, compare source timestamps during an open session, test renewal and reconnect, then confirm stale and closed-session labels. Check the holiday table in `netlify/research/us-market-session.mjs` before coverage ends in 2028.

## Release dependencies

Keep values in the platform's private environment. The package contains no production configuration.

| Area | Required evidence |
| --- | --- |
| Account and storage | Apply reviewed migrations in the order `supabase/terminal.sql`, `supabase/product.sql` in an isolated environment. Configure PRODUCT_ENABLED, TERMINAL_ORIGIN, TERMINAL_SESSION_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and PRODUCT_ENCRYPTION_KEY. Test registration, recovery and MFA |
| Email | RESEND_API_KEY and AUTH_FROM_EMAIL or SUPPORT_FROM_EMAIL. Verify actual receipt |
| Quotes and strategy history | TWELVE_DATA_API_KEY and PRODUCT_PROVIDER_RIGHTS_JSON with matching customer display and non-display rights. Pro needs verified zero delay and recent quote evidence plus at least 52 verified history bars. Private owner IEX data cannot satisfy this check |
| News and calendar | FINNHUB_API_KEY and TRADING_ECONOMICS_API_KEY with matching rights and successful provider checks |
| AI | OPENAI_API_KEY, supported PRODUCT_OPENAI_MODEL, usage limits and a successful provider response. ChatGPT login is separate |
| Payments | STRIPE_MODE, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PORTAL_CONFIGURATION and four distinct STRIPE_PRICE_{PORTFOLIO,PRO}_{MONTH,YEAR} IDs. Verify amounts, renewal, webhook replay and cancellation in test mode |
| Broker | ALPACA_OAUTH_CLIENT_ID, ALPACA_OAUTH_CLIENT_SECRET, ALPACA_OAUTH_REDIRECT_URI, PRODUCT_BROKER_TOKEN_KEY and documented paper approval. Test paper reconciliation independently |
| Worker | `render-worker.yaml` installs dependencies and loads the worker graph. Automatic deployment and product activation remain off by default. Verify a completed cycle and current heartbeat with isolated accounts |
| Live release | The current Pro checkout policy requires approved live brokerage. Keep live transmission disabled until explicit approval, signed release evidence for this build, account eligibility, consent and operational checks are complete. See `netlify/product/broker-release.mjs` |

A sandbox pass establishes local behavior only. The worker and webhook run independently of the HTTP sandbox. Never connect a test worker to a production queue.

## Stock context and event checks

Pro clients can POST an instrumentId such as XNAS:AAPL:USD to product-market-watch. The response contains independent coverage states. A missing feed cannot establish a quiet market. Finnhub company headlines use the licensed news adapter. US economic events use Trading Economics. Both require read entitlement and nonDisplay rights. The local UI checks every two minutes while the stock modal is visible. It flags selected company topics over six hours, nearby high-importance US releases and recent SEC filings. Headlines and schedule estimates never become orders. The watch panel does not forward text from external sources to the stock AI.

In the full local preview, PRODUCT_PUBLIC_EVENTS enables direct reads of six official central-bank feeds and EDGAR submissions for the covered equities. The SEC reader needs SEC_USER_AGENT with a monitored business contact. New public sources are local only and use a 15-minute cache. Keep the private preview on loopback. Confirm permissions before making any data public. Annual report and Bridgewater snapshots are static and limited in coverage. The date-only data enters the calculation after the whole filing day in New York. A 13F describes one manager's reported holdings at a quarter end. Check the linked filings before refreshing the snapshots. Intraday chart diagnostics and the daily report use a maximum of 20 completed bars for log-price slope, fit, return volatility, path efficiency, prior range and volume. These describe observed prices.

## Reproduce the local historical research

Use Node 24 from the project root. Each --fetch reads official public historical endpoints only if its private cache is absent. The studies do not send orders. The caches, model state, forecast journals and results live under .local/engine and stay out of the extracted source manifest and Git. Use a fresh extraction to reproduce the experiment without overwriting a journal. Preserve original caches for exact reproduction since venue history rolls forward and providers can revise candles. The fixed Kraken window may eventually age out.

```sh
node scripts/crypto-history.mjs --fetch
node scripts/crypto-archive.mjs --fetch
node scripts/crypto-venues.mjs --fetch
node scripts/crypto-replay.mjs --validate
node scripts/crypto-replay.mjs --evaluate
node scripts/crypto-confirmation.mjs
node scripts/crypto-venue-study.mjs
node scripts/crypto-loss-review.mjs
node scripts/crypto-reports.mjs
```

The weekly experiment records forecasts using only prices through the preceding UTC day. Entry is one full day later and the outcome is seven days after entry. Only matured outcomes update counts in each trend state. The probability estimate shrinks toward the historical rising-week frequency. The decisions, cash alternative and 120/180-day checks are separate from the primary 150-day run. A fingerprint locks validation inputs before evaluation. The first 25% allocation failed its risk screen. The 12.5% allocation was chosen before inspecting the reserved period. The other allocation is retained as a sensitivity check. Position values drift between trades.

The separate daily research uses a confirmed breakout, channel, moving average and passive comparison. All planned orders are irrevocable and fill after a delay, even if the setup deteriorates. Stops are observed on closes. Daily bars cannot establish executable liquidity or path. The older BTC/ETH archive is a retrospective robustness check. The later three-pair sample overlaps earlier research. A shared calendar on three venues tests price-source sensitivity. The block resamples in loss-review.json reuse historical exits with their original dollar values and ignore overlap. They do not give odds for a future trade. Historical replays exclude current news and filings. To include them, first obtain point-in-time archives with publication and revision timestamps.

The two offline HTML reports are in .local/engine/weekly-v2 and .local/engine/confirmed-v1. The full web preview links these in Crypto lab when both are present. They are private local artifacts. The tests and standalone extraction have no dependency on these files.

### Intraday research · local only

The stock day replay and probability model receive completed one-minute prefixes. They run offline. SPY and QQQ or the SPX500 and NAS100 series supply market context. Only individual stock prices set the stock entry and exit. Use Node 24 with unzip and the private local research files for these commands.

```sh
node scripts/study-stock-day.mjs --verify
node scripts/forecast-stock-day.mjs --verify
node scripts/review-coin-day.mjs
node scripts/day-trading-report.mjs
node --test .local/engine/coin-day/*.test.mjs
node scripts/compare-crypto-rules.mjs --verify
```

A new stock study writes its selection with --lock before --evaluate. The lock covers the sources and journals. Verification refuses changed files. Do not overwrite a failed trial. The March–September samples use UTC timestamps and the later sample uses New York time. The stock scripts are restricted to the recorded dates. The predictive model fits only on earlier sessions. Its later check uses new symbols on already observed dates.

The separate crypto study uses a private research harness in .local/engine/coin-day, including the locked data, rules, simulation and tests. It uses 15-minute Coinbase spot bars with a next-day cutoff and reports hypothetical fills for rejected rules separately. The last verification command covers older daily studies and has no bearing on intraday eligibility. The preview makes the day-trading report available under Crypto lab only with a local authenticated session. Research files are excluded from extraction and deployment. No strategy can authorize an order from these commands.

### Current paper accounts

Each of seven independent accounts starts a trial at USD 700. The simulator charges USD 1 per executed side plus slippage, reserves both fees and carries forward any losses. Cash earns zero. Initial, revised and alternative hypotheses remain distinct. The offline research bundle under .local/engine/team/accounts is private and excluded from Git and site assets. From that directory use Node 24 to run `run.mjs initial`, `run.mjs retry` and `third.mjs` to verify locked trials. Rebuild the local HTML with `node scripts/day-trading-report.mjs` from the backend root. Earlier USD 10,000 studies appear separately in the report. They use different execution assumptions.

### Accelerated historical sessions

Run `node .local/engine/team/accounts/scan.mjs` from the local backend root with the private research data in place. The runner verifies its source and data fingerprints plus the prior event journals, and displays wall time separately from simulated market time. It runs at CPU speed. It never waits for a real exchange open. The hourly coordination schedule is independent of simulated time.

The verified simulation balance excludes uncertain proceeds. It can resize or reject a recorded trade using the funds available in the verified account. It never adds a skipped trade. A missing entry observation after a stock signal blocks strategy approval. The crossover backtest reserves the exit fee on entry. Weekly crypto replays require matching UTC dates for every series. Preserve existing study results separately when comparing versions.

Stock sessions use a New York exchange calendar at one-minute resolution. Spot crypto uses UTC days with 15-minute bars. Strategies have access only to completed bars, prior-session history and a simulated clock. The earliest possible fill follows a full intervening bar. Entry checks use the opening print alone. Bracket results are observable by bar close. Every trial accumulates expenses and P&L without replenishment. Alternative versions trade in separate simulated books. A selector compares their recent settled returns before the next session. Simulated choices and logs can be inspected with Play, Step and Next signal in the local day-trading report. The selector never updates language model weights. These retrospective tests do not establish live profitability or real execution quality.
