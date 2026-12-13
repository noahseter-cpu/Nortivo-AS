import { lstat, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { operations, aliases, TERMINAL_PATH } from '../netlify/product/api-contract.mjs';
import { CRYPTO_PAIRS, CRYPTO_INTERVALS } from '../netlify/product/crypto-data.mjs';
import { STRATEGIES, WARMUP, paperConfig } from '../netlify/product/crypto-engine.mjs';
import { WIDGETS } from '../dist/terminal/widget-layout.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const local = join(root,'.local');
await mkdir(local, {recursive:true, mode:0o700});
const destination = process.argv[2] ? resolve(process.argv[2]) : await mkdtemp(join(local,'terminal-pro-'));
if (process.argv[2]) await mkdir(destination, {mode:0o700}); // Never merge into an existing project.

// Use an explicit file list. No environment, private workspace, owner bootstrap,
// deployment cache, dependency directory, user database or credential envelopes.
const modules = (path, names) => names.split(/\s+/).map(name => path + '/' + name + '.mjs');
const files = [
  ...modules('netlify/product/research-rules', 'trend reversal adaptive reversal2 stock-entry stock-filter stock-exit'),
  ...modules('netlify/product', 'intraday-training paper-account stock-day-replay stock-day-forecast strategy-comparison api-contract terminal-api terminal-layout crypto-engine crypto-paper crypto-data crypto-confirmation crypto-replay stock-analysis stock-adviser stock-learning adviser-deadline stock-scenarios stock-company stock-managers stock-opinion stock-press stock-context stock-fundamentals stock-quant public-events stock-disclosures market-watch stream-grant service auth billing billing-confirmation plans entitlements mfa owner runtime-envelope runtime-owner-market store store-local ai portfolio portfolio-service decimal broker broker-release execution execution-strategy worker providers providers-core providers-data providers-nortivo'),
  ...modules('netlify/terminal', 'auth engine providers replay-api sample-data security store store-local'),
  ...modules('services/security-core/src', 'bounded errors headers policy rate-limit sessions'),
  ...modules('services/terminal-pro', 'status local check-worker quote-server stream-sources alpaca-stream preview-history'),
  'netlify/functions/stripe-webhook.mjs', 'netlify/security-core/mfa-proof.mjs',
  'netlify/routing/korvnt-hostname.mjs', 'services/market-data/core.mjs', 'services/market-data/providers/alpaca.mjs',
  'dist/assets/invest/research-directory.mjs', 'dist/terminal/widget-layout.mjs', 'dist/terminal/stock-language.mjs', 'dist/terminal/adviser-window.mjs',
  ...modules('netlify/research', 'filing-snapshots tencent-quote us-market-session'),
  'scripts/run-product-worker.mjs', 'scripts/run-crypto-paper.mjs', 'scripts/study-crypto-paper.mjs', 'scripts/crypto-history.mjs',
  ...modules('scripts','study-stock-day forecast-stock-day review-coin-day day-trading-report compare-crypto-rules crypto-archive crypto-confirmation crypto-confirmation-report crypto-replay crypto-replay-report crypto-loss-review crypto-venues crypto-venue-study crypto-reports'),
  'render-worker.yaml', 'render-quotes.yaml', 'supabase/terminal.sql', 'supabase/product.sql',
  'tests/product-sql-smoke.sql', 'tests/terminal-pro-api.test.mjs',
  ...'crypto-engine crypto-data crypto-history crypto-archive crypto-confirmation crypto-replay crypto-venues crypto-paper stock-analysis stock-adviser stock-learning stock-company stock-managers stock-opinion stock-press stock-context stock-fundamentals stock-quant public-events stock-disclosures market-watch strategy-research strategy-comparison stock-day intraday-training paper-account commerce integrations nortivo-data oauth-handler portfolio pro-readiness provider-clock quote-stream quote-failover tencent-stream alpaca-stream preview-history request-performance runtime-market strategy-lifecycle sql transport-cost execution-safety adviser-calculations billing-recovery quote-recovery adviser-integrity quote-integrity order-reconciliation account-consistency feed-delivery ai-settlement crypto-continuity replay-integrity order-receipts billing-integrity replay-accounting'.split(' ').map(name => 'tests/product-' + name + '.test.mjs'),
];
const checksums = {};
async function put(path, data) {
  const filename = join(destination, path);
  await mkdir(dirname(filename), {recursive:true, mode:0o700});
  await writeFile(filename, data, {flag:'wx', mode:0o600});
  checksums[path] = createHash('sha256').update(data).digest('hex');
}
async function copy(from, to = from) {
  const source = join(root, from);
  if (!(await lstat(source)).isFile()) throw new Error('Expected regular file ' + from);
  await put(to, await readFile(source));
}
const json = data => JSON.stringify(data, null, 2) + '\n';
for (const path of files) await copy(path);
await copy('services/terminal-pro/README.md', 'README.md');
await put('netlify/functions/terminal.mjs', [
  "import { createTerminalProApi } from '../product/terminal-api.mjs';",
  "export const createTerminalHandler = createTerminalProApi;",
  "export const handler = createTerminalProApi();", '',
].join('\n'));
await put('api-contract.json', json({
  path:TERMINAL_PATH, selector:'action', defaultAction:'session', operations, aliases,
  brokerConsent:{action:'product-broker-consent',method:'POST',
    required:['requestId','connectionId','expectedAutomationRevision','risk'],
    enableAutomation:['automationEnabled','strategyId','strategyVersion'],
    revisionSource:'product-broker-status.connections[].automationRevision',liveConfirmation:'liveConsentConfirmed'},
  workspace:{action:'product-layout',methods:['GET','POST'],widgets:WIDGETS,
    requiredForWrite:['requestId','revision','layout'],response:['revision','layout']},
  marketWatch:{action:'product-market-watch',method:'POST',required:['instrumentId'],
    sources:['headlines','calendar','disclosures','world','filing','holdings'],executionEligible:false},
  stockAnalysis:{
    action:'product-stock-analysis', method:'POST', tier:'pro', feature:'market.read', executionEligible:false,
    required:['instrumentId','analysis'], optional:['roundTripCostBps','advisor','horizon','lang','positionUsd','roundTripFeeUsd','slippageBps'],
    advisor:{enabledBy:'advisor=true',horizons:{intraday:['30m','60m','close'],stock:['5d','20d']},
      research:{sources:['chart','headlines','press','company','managers','analysts','crowd'],response:['context','watch'],
        opinionRights:{crowd:'stocktwits',analysts:'finnhub'},tradingEnabled:false},
      paths:4096,calibrated:false,minimumIntradayBars:12,
      matchedWindow:{optional:true,completedBarsOnly:true,metrics:['returnPct','drawdownPct']},
      payoff:{path:'advisor.scenarios.payoff',afterCosts:true,
        fields:['wins','losses','flat','averageWinPct','averageLossPct','expectedShortfall95Pct','breakEvenWinPct','meanWithoutBestCasePct'],
        nullable:['averageWinPct','averageLossPct','breakEvenWinPct']},
      entryCheck:{optional:true,horizons:['30m','60m'],delayMinutes:5,sameExits:true,
        fields:['windows','minutes','delayMinutes','meanPct','delayedMeanPct','withoutBestPct','sensitive','summary']},
      pathRisk:{path:'advisor.scenarios',drawdown:['medianPct','p90Pct'],tripleCosts:['positivePct','meanPct'],tripleCostsNullable:true},
      learning:{localSQLiteOnly:true,optional:true,model:'bounded-median-blend-v1',window:128,
        recentCheck:{nonOverlapping:true,maxWindows:12,minimumToFlag:6},
        status:['demo','collecting','active','unavailable'],scoring:['next-bar','close','sessions']},
      forecastCheck:{horizons:['30m','60m'],optional:true,fields:['windows','minutes','medianPriceErrorPct','flatPriceErrorPct','summary']},
      deadlinesMs:{priceRead:15000,benchmark:6500,research:6500,source:5000,modelMax:18000,webCheck:20000,webReview:40000},
      endpoint:{path:'advisor.scenarios.endpoint',priceCurrency:'USD',time:'startAt and endAt are UTC instants for intraday only',
        fields:['startAt','endAt','entryPrice','breakEvenPrice','aboveEntryCount','meanPrice','p10','p50','p90']},
      verdict:['watch','wait','avoid','unavailable'],costs:'USD fees plus adverse per-side slippage. Replaces roundTripCostBps.'},
    roundTripCostBps:{type:'number',minimum:0,maximum:500,default:10},
    analysis:{
      stock:{adjustedSessions:50,publicationBufferMinutes:15},
      intraday:{regularSessionOnly:true,barMinutes:5,minimumBars:6,excludeFinalMinutes:15,
        delayMinutes:0,maxQuoteAgeMs:30000,quoteAtOrAfterLastBarClose:true},
    },
    status:['observed','blocked'], regimes:['uptrend','downtrend','mixed','unknown'],
    response:['status','regime','summary','instrumentId','analysis','symbol','source','coverage','delayMinutes',
      'price','asOf','barAsOf','session','costs','metrics','evidence','counterevidence','blockers','canExplain','executionEligible'],
    observedOnly:['readings','chart'],
    explanation:{
      action:'product-ai',method:'POST',kind:'advanced',feature:'ai.advanced',
      required:['requestId','kind','question','instrumentId','analysis'],optional:['roundTripCostBps','advisor','horizon','lang','positionUsd','roundTripFeeUsd','slippageBps'],
      excludes:['portfolioId','strategyId','filingInstrumentId','newsId','eventId'],
      provider:'twelve',rights:['externalDisplay','nonDisplay','aiProcessing'],canExecuteOrders:false,
      revalidateOn:['send','delivery','replay'],conflicts:['ANALYSIS_BLOCKED','AI_ANALYSIS_EXPIRED','AI_WINDOW_CONFLICT'],
    },
  },
  crypto:{
    action:'product-crypto', methods:['GET','POST'], accountRequired:true, executionEligible:false,
    pairs:CRYPTO_PAIRS, intervals:CRYPTO_INTERVALS, strategies:STRATEGIES, warmupBars:WARMUP,
    config:{defaults:paperConfig(),integerBounds:{initialCash:[100,1000000],feeBps:[0,300],slippageBps:[0,300],
      riskBps:[1,100],maxExposurePct:[1,100],maxDrawdownPct:[1,30]}},
    get:{mode:'paper',response:['mode','executionEligible','run'],runNullable:true},
    post:{
      backtest:{tier:'pro',feature:'backtest.run',required:['operation','pair','interval'],optional:['config','requestId'],
        mode:'backtest',response:['mode','executionEligible','pair','interval','source','sourceUrl','config','asOf','start','bars',
          'holdoutStart','holdoutBars','buyHoldPct','holdoutBuyHoldPct','comparisons']},
      start:{tier:'pro',feature:'backtest.run',required:['operation','requestId','pair','interval','strategy','paperOnly'],
        optional:['config','runId'],paperOnly:true,runIdRequiredIfPriorRun:true,mode:'paper'},
      stop:{required:['operation','requestId','runId'],mode:'paper'},
    },
    run:{maxActivePerAccount:1,status:['running','stopped','drawdown_limit','access_ended','source_changed','history_gap'],
      fields:['id','pair','interval','strategy','config','source','status','startedAt','asOf','updatedAt','nextCheck',
        'stats','fills','lastSignal'],maxRecentFills:40,conflict:'PAPER_CONFLICT'},
  },
  quoteStream:{
    protocol:'wss', path:'/v1/quotes', origin:'https://invest.nortivo.no',
    grant:{method:'POST',action:'product-stream-ticket',required:['instrumentId'],optional:['watch'],
      response:['url','ticket','renewAfterMs'],singleUse:true,presentWithinMs:15000,maxGrantMs:60000,maxWatchSymbols:7},
    firstFrameWithinMs:5000,firstFrame:{type:'authorize',ticket:'<ticket>'},renewFrame:{type:'authorize',ticket:'<new ticket>'},
    serverFrames:['ready','quote','status','heartbeat'],executionEligible:false,
    feeds:['twelve','alpaca-iex','alpaca-sip','tencent'],optionalBackup:'tencent',heartbeatMs:5000,
    selectedPushIntervalMs:200,watchIntervalMs:1000,tencentMinIntervalMs:1000,
    quote:{fields:['instrumentId','symbol','venue','currency','price','previousClose','changePercent',
        'asOf','receivedAt','source','freshness','fallback','delayMinutes','marketOpen','executionEligible'],
      optional:['bid','ask','bookAsOf'],staleAfterMs:15000,bookMaxAgeMs:5000,unknownDelay:null},
  },
  webhook:{method:'POST',path:'/.netlify/functions/stripe-webhook',authentication:'Stripe-Signature'},
}));
await put('.gitignore', 'node_modules/\n.local/\n.env*\n.netlify/\n*.sqlite*\n*.log\n');

// Keep the exact versions and integrity hashes of only the API, relay and test dependencies.
const lock = JSON.parse(await readFile(join(root,'package-lock.json'),'utf8'));
const {dependencies, devDependencies} = lock.packages[''];
const pkg = {
  name:'nortivo-terminal-pro', private:true, type:'module', engines:{node:'>=24'},
  scripts:{
    start:'node services/terminal-pro/local.mjs', test:'node --test tests/*.test.mjs',
    'terminal:study':'node scripts/study-crypto-paper.mjs',
    'terminal:crypto-paper':'node scripts/run-crypto-paper.mjs',
    'terminal:stream':'node services/terminal-pro/quote-server.mjs',
    'terminal:status':'node services/terminal-pro/status.mjs', 'worker:check':'node services/terminal-pro/check-worker.mjs',
  },
  dependencies:{otpauth:dependencies.otpauth, stripe:dependencies.stripe, ws:dependencies.ws},
  devDependencies:{'@electric-sql/pglite':devDependencies['@electric-sql/pglite']},
};
const packages = {'':{name:pkg.name, dependencies:pkg.dependencies, devDependencies:pkg.devDependencies, engines:pkg.engines}};
for (const name of ['otpauth','@noble/hashes','stripe','ws','@electric-sql/pglite']) {
  const path = 'node_modules/' + name;
  const item = lock.packages[path];
  if (!item?.integrity || !item.resolved?.startsWith('https://registry.npmjs.org/')) throw new Error('Unexpected lock entry ' + name);
  packages[path] = item;
}
await put('package.json', json(pkg));
await put('package-lock.json', json({name:pkg.name, lockfileVersion:3, requires:true, packages}));
await put('sha256.json', json(checksums));
console.log(destination);
