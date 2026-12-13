// Offline diagnostic on the two saved base-cost ledgers. Rerun with
// --print-only to reproduce the report without replacing the first copy.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const dir = new URL('../.local/engine/confirmed-v1/', import.meta.url);
const draws = 10000, blockSize = 3, seed = 0xc0ffee;
const scale = 1_000_000; // The saved exits have six decimals of USD precision.
const amount = micros => Number((micros / scale).toFixed(2));
const sum = values => values.reduce((total, value) => total + value, 0);
const ascending = (a, b) => a - b;
const fee = 0.006, slip = 0.001; // Frozen confirmed-v1 per-side assumptions.
const ask = (1 + fee) * (1 + slip), bid = (1 - fee) * (1 - slip);

function check(ok) {
  if (!ok) throw new Error('Invalid, inconsistent or incomplete confirmed-v1 trade journal.');
}

function readExits(window) {
  const journal = readFileSync(new URL(window + '.jsonl', dir), 'utf8');
  const positions = new Map(), exits = [];
  let latest = '';
  for (const line of journal.trimEnd().split('\n')) {
    const row = JSON.parse(line);
    if (row.rule !== 'confirmed' || row.type === 'plan') continue;
    check(row.window === window && ['BTC-USD','ETH-USD','SOL-USD'].includes(row.pair));
    check(/^\d{4}-\d\d-\d\d$/.test(row.at) && row.at >= latest);
    latest = row.at;
    if (row.type === 'entry') {
      check(!positions.has(row.pair) && Number.isFinite(row.debit) && row.debit > 0);
      positions.set(row.pair, row);
      continue;
    }

    const position = positions.get(row.pair);
    check(row.type === 'exit' && position && row.entry === position.at && row.at > row.entry);
    check(Number.isFinite(row.pnl) && Number.isFinite(row.friction) && row.friction >= 0);
    check(row.result === (row.pnl > 0 ? 'win' : row.pnl < 0 ? 'loss' : 'flat'));
    positions.delete(row.pair);

    // Both sides' fees and slippage are already in pnl. Separate fees by
    // recovering post-slippage notional from the matched debit and proceeds.
    const debit = position.debit, proceeds = debit + row.pnl;
    const fees = fee * (debit / (1 + fee) + proceeds / (1 - fee));
    const slippage = slip * (debit / ask + proceeds / bid);
    check(proceeds > 0 && Math.abs(row.friction - fees - slippage) < 0.000002);
    const pnl = Math.round(row.pnl * scale);
    check(Number.isSafeInteger(pnl));
    exits.push({ pair: row.pair, pnl, fees, friction: row.friction });
  }
  check(!positions.size && exits.length >= blockSize);
  return { exits, journalSHA256: createHash('sha256').update(journal).digest('hex') };
}

// Linear interpolation at (n - 1) * p. The array is already sorted.
function quantile(sorted, p) {
  const index = (sorted.length - 1) * p;
  const lower = Math.floor(index), upper = Math.ceil(index);
  return sorted[lower] + (index - lower) * (sorted[upper] - sorted[lower]);
}

function describe(exits) {
  const values = exits.map(e => e.pnl).sort(ascending);
  const winners = values.filter(x => x > 0), losers = values.filter(x => x < 0);
  const net = sum(values), friction = sum(exits.map(e => e.friction)), fees = sum(exits.map(e => e.fees));
  const removeBest = n => winners.length >= n ? amount(net - sum(winners.slice(-n))) : null;
  return {
    count: values.length, wins: winners.length, losses: losers.length, flat: values.length - winners.length - losers.length,
    netUSD: amount(net), meanExitUSD: amount(net / values.length), medianExitUSD: amount(quantile(values, 0.5)),
    feesUSD: amount(fees * scale), slippageUSD: amount((friction - fees) * scale), frictionUSD: amount(friction * scale),
    netWithoutBest1USD: removeBest(1), netWithoutBest3USD: removeBest(3),
    netWithoutLossesUSD: amount(sum(winners)), netLossesUSD: amount(sum(losers)),
  };
}

function resample(exits) {
  let state = seed;
  function random() { // Mulberry32, reset separately for each window.
    state = (state + 0x6d2b79f5) >>> 0;
    let x = Math.imul(state ^ state >>> 15, state | 1);
    x ^= x + Math.imul(x ^ x >>> 7, x | 61);
    return ((x ^ x >>> 14) >>> 0) / 4294967296;
  }
  const n = exits.length, totals = [];
  for (let draw = 0; draw < draws; draw++) {
    let total = 0;
    for (let offset = 0; offset < n; offset += blockSize) {
      const first = Math.floor(random() * n);
      for (let j = 0; j < blockSize && offset + j < n; j++) total += exits[(first + j) % n].pnl;
    }
    check(Number.isSafeInteger(total));
    totals.push(total);
  }
  totals.sort(ascending);
  const quantiles = divisor => Object.fromEntries([5, 50, 95].map(p =>
    ['p' + String(p).padStart(2, '0'), amount(quantile(totals, p / 100) / divisor)]));
  const nonpositive = totals.filter(total => total <= 0).length;
  return {
    exitsPerDraw: n, netUSD: quantiles(1), meanExitUSD: quantiles(n),
    nonpositiveDraws: nonpositive, nonpositiveSharePct: Number((100 * nonpositive / draws).toFixed(2)),
  };
}

function analyze(window) {
  const { exits, journalSHA256 } = readExits(window);
  const pairs = [...new Set(exits.map(e => e.pair))].sort();
  return {
    journalSHA256, ...describe(exits), resampling: resample(exits),
    byPair: Object.fromEntries(pairs.map(pair => [pair, describe(exits.filter(e => e.pair === pair))])),
  };
}

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--print-only')) throw new Error('Use --print-only or no arguments.');
const report = {
  rule: 'confirmed',
  method: {
    draws, blockSize, seed, generator: 'Mulberry32 reset per window', feePerSide: fee, slippagePerSide: slip,
    sampling: 'Uniform start with replacement. Take three consecutive exits in ledger order, wrap at the end and trim the last block to the original exit count. Ties retain journal order.',
    quantiles: 'Linear interpolation at (n - 1) times percentile.',
    costs: 'Net exit P&L already includes both sides. Fees reconstructed from rounded debit and net proceeds. Slippage is the remainder of logged friction.',
  },
  limitations: [
    'Dependent historical diagnostics only. Draw shares describe the resampled exits and cannot estimate future success.',
    'Blocks ignore overlapping exposure, calendar gaps and cross-asset risk. Simultaneous exits can be split.',
    'Fixed dollar outcomes preserve original sizing. Neither resampling nor removing trades recalculates capital, path-dependent fills or drawdown.',
    'Dropping winners or losses uses hindsight. Null indicates fewer winners than the requested removal count.',
  ],
  archive: analyze('archive'), diagnostic: analyze('diagnostic'),
};
const output = JSON.stringify(report, null, 2) + '\n';
if (!args.length) writeFileSync(new URL('loss-review.json', dir), output, { flag: 'wx', mode: 0o600, flush: true });
process.stdout.write(output);
