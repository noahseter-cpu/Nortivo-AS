import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composeAdvisor, currentAdvisor, VERDICT_VERSION } from '../netlify/product/stock-adviser.mjs';
import { adviserTerms, adviserTicket, centeredReturnBlocks, forwardPaths, scenarioPayoff, SCENARIO_METHOD } from '../netlify/product/stock-scenarios.mjs';

const time = '2026-12-10T16:10:00.000Z';
const base = {
  instrumentId: 'XNAS:AAPL:USD', analysis: 'intraday', price: 100,
  asOf: time, barAsOf: time,
  session: { open: true, closesAt: '2026-12-10T21:00:00.000Z' },
};
function barsFrom(closes) {
  return closes.map((close, i) => {
    const open = closes[i - 1] ?? close;
    return { open, high: Math.max(open, close), low: Math.min(open, close), close, volume: 10000 };
  });
}
const avg = values => values.reduce((sum, x) => sum + x, 0) / values.length;

function payoffFor(families) {
  return scenarioPayoff(families.flat().sort((a,b)=>a-b),families.map(avg));
}

test('90 small wins and 10 large losses fall short of the break-even win share',()=>{
  const families=Array.from({length:10},(_,i)=>Array(10).fill(i===0?-1:.08));
  const p=payoffFor(families);
  assert.deepEqual(p,{wins:90,losses:10,flat:0,averageWinPct:.08,averageLossPct:-1,
    expectedShortfall95Pct:-1,breakEvenWinPct:92.592593,meanWithoutBestCasePct:-.04});
  const net=(p.wins*p.averageWinPct+p.losses*p.averageLossPct)/100;
  assert.ok(Math.abs(net-(-.028))<1e-12);
  assert.ok(p.breakEvenWinPct>90);
});

test('the signed worst 5% uses fractional boundary mass even across ties',()=>{
  const families=Array.from({length:8},()=>Array(512).fill(0));
  families[0].fill(-2,0,204).fill(-1,204,206);
  const p=payoffFor(families);
  // (-2 * 204 - 1 * 0.8) / 204.8. Do not admit both observations tied at -1.
  assert.equal(p.expectedShortfall95Pct,-1.996094);
  assert.equal(p.averageWinPct,null);
  assert.equal(p.breakEvenWinPct,null);
  assert.equal(p.flat,3890);
  const tied=payoffFor([[0],[0],[0],[0],[0],[0],[-3],[1]]);
  assert.equal(tied.expectedShortfall95Pct,-3);
  assert.equal(tied.breakEvenWinPct,75);
  assert.equal(tied.flat,6);
  for(const value of [0,1]){
    const p=payoffFor(Array.from({length:8},()=>[value]));
    assert.equal(p.averageLossPct,null);
    assert.equal(p.averageWinPct,value||null);
    assert.equal(p.breakEvenWinPct,null);
    assert.equal(p.expectedShortfall95Pct,value);
  }
});

test('leave out exactly one highest-mean family even when the best path is elsewhere',()=>{
  const families=[[12,-12],[3,3],...Array.from({length:6},()=>[-.25,-.25])];
  assert.equal(payoffFor(families).meanWithoutBestCasePct,-.214286);
  families[0]=[3,3];
  assert.equal(payoffFor(families).meanWithoutBestCasePct,.214286);
});

test('payoff uses the same net paths and preserves the planned scenario results',()=>{
  const bars=barsFrom(Array.from({length:40},(_,i)=>100+Math.sin(i/2)));
  const run=fee=>forwardPaths({...base,bars},adviserTerms({analysis:'intraday',horizon:'30m',
    positionUsd:250,roundTripFeeUsd:fee,slippageBps:2}));
  const s=run(2),p=s.payoff;
  assert.equal(s.method,'block-resample-v2');
  assert.equal(s.positiveCount,1182);
  assert.equal(s.meanPct,-.842022);
  // The lowest 409 paths sum to -1443.259839946524. To include exactly
  // 10% of 4096 paths use 60% of the next loss, not the entire 410th.
  const tenth=(-1443.259839946524-.6*2.9328307446366946)/409.6;
  assert.equal(s.worstDecilePct,Number(tenth.toFixed(6)));
  assert.equal(p.wins,s.positiveCount);
  assert.equal(p.wins+p.losses+p.flat,s.count);
  assert.ok(Math.abs((p.wins*p.averageWinPct+p.losses*p.averageLossPct)/s.count-s.meanPct)<1e-6);
  assert.ok(p.expectedShortfall95Pct<s.worstDecilePct);
  assert.ok(p.meanWithoutBestCasePct<s.meanPct);
  assert.deepEqual(run(2).payoff,p);
  const high=run(100).payoff;
  assert.equal(high.losses,s.count);
  assert.equal(high.breakEvenWinPct,null);
});

test('every permitted triple start has equal weight, including truncated and fractional final blocks', () => {
  const returns = [.03,.02,-.01,.01,.001,.01,-.02,.03,-.01,.05,-.02,.04];
  const blocks = centeredReturnBlocks(returns);
  assert.equal(blocks.length,returns.length-2);
  for(const [start,block] of blocks.entries()){
    assert.equal(block.length,3);
    for(const [j,r] of block.entries()){
      // Preserve within-position differences rather than erasing volatility.
      assert.ok(Math.abs((r-blocks[0][j])-(returns[start+j]-returns[j]))<1e-15);
    }
  }
  for (const length of [.25,1,1.5,2,2.85,3]){
    const total = blocks.map(block=>block.reduce((sum,r,j)=>
      sum + r*Math.sqrt(Math.min(1,Math.max(0,length-j))),0));
    assert.ok(Math.abs(avg(total)) < 1e-15, 'nonzero expected log innovation for '+length+' bars');
  }
});

test('an assessment from the previous method cannot be replayed as current', () => {
  const now = Date.parse(time);
  const replay = method => currentAdvisor({verdictVersion:VERDICT_VERSION,scenarios:{method}}, {}, now);
  assert.equal(replay('block-resample-v1'),false);
  assert.equal(replay(undefined),false);
  assert.equal(replay(SCENARIO_METHOD),true);
});

test('neutral mirrored price histories should have comparable mean net returns', t => {
  const terms = adviserTerms({analysis:'intraday', horizon:'60m', positionUsd:1000,
    roundTripFeeUsd:2, slippageBps:2});
  // Both have identical start and end, zero average log return, a flat final
  // thirteen bars and the same volatility. Only the sign of the excursion differs.
  // Among 17 possible non-wrapping triples r[0] occurs once, r[6] three times.
  // The old sampler injected ±4*(.09-.03)/17 = ±1.41% expected log drift in 12 steps.
  const run = (sign, instrumentId) => {
    const bars = barsFrom(Array.from({length:20}, (_,i) =>
      i >= 1 && i <= 6 ? 100*Math.exp(sign*.03) : 100));
    return forwardPaths({...base, bars, instrumentId}, terms);
  };
  // Vary only the deterministic resampling seed. Average across 65,536 paths
  // per direction so we do not mistake a single Monte Carlo draw for a bias.
  const seeds = [base.instrumentId, ...Array.from({length:15}, (_,i) =>
    'XNAS:FIX' + String.fromCharCode(65 + i) + ':USD')];
  const averages = [-1,1].map(sign => {
    const results = seeds.map(id => run(sign, id));
    const first = results[0];
    const mean = avg(results.map(r => r.meanPct));
    t.diagnostic(JSON.stringify({sign, singleSeedNetPct:first.meanPct,
      singleSeedSidewaysPositivePct:first.cases[1].positivePct, meanNetPct:mean}));
    return mean;
  });
  const difference = Math.abs(averages[0] - averages[1]);
  assert.ok(difference < .2,
    'The opposite excursions shifted average net return by ' + difference.toFixed(4) +
    ' percentage points, above a generous 0.2 point simulation tolerance.');
});

test('exactly covering costs does not count as clearing costs', t => {
  const terms = adviserTerms({analysis:'intraday', horizon:'30m', positionUsd:202,
    roundTripFeeUsd:2, slippageBps:0});
  // Each successive boundary price is exactly 1.01 times the previous one.
  // $200 invested * 1% = $2 gross, which exactly offsets the round trip.
  const levels = [100,101,102.01,103.0301];
  const bars = barsFrom(Array.from({length:20}, (_,i) => levels[Math.floor(Math.max(i-1,0)/6)]));
  const assessment = {...base, status:'observed', price:levels.at(-1), readings:{},
    chart:{priorLow:100, priorHigh:104, volumeRatio:1, slopePct:0}};
  const result = composeAdvisor(assessment, terms,
    {bars, reference:102, rangeHigh:102, decisionAt:time},null,null,false);
  t.diagnostic(JSON.stringify({breakEvenPct:terms.breakEvenPct, ...result.recentWindows}));
  assert.equal(terms.breakEvenPct,1);
  assert.equal(result.recentWindows.count,3);
  assert.equal(result.recentWindows.cleared,0,'No period made money after costs.');
  assert.ok(result.risks.some(message=>message.includes('None of those recent moves')));
});

test('both ticket sizes and the adviser use exact after-cost gains, independent of display rounding', () => {
  const terms = adviserTerms({analysis:'intraday', horizon:'30m', positionUsd:250,
    roundTripFeeUsd:2, slippageBps:2});
  const entry = 100;
  for(const multiple of [1,2]){
    const ticket = adviserTicket(terms,multiple);
    // Solve independently for the price at which proceeds equal the original budget.
    const slip = multiple*2/10000;
    const shares = (250-multiple*2)/(entry*(1+slip));
    const flatPrice = 250/(shares*(1-slip));
    const net = price => ticket.netPct(price/entry-1);
    assert.ok(net(flatPrice-.01)<0);
    assert.equal(net(flatPrice),0);
    assert.ok(net(flatPrice+.01)>0);
    if(multiple!==1)continue;
    const read = exit => {
      const bars = barsFrom(Array.from({length:12}, (_,i)=>i===11?exit:entry));
      const assessment = {...base, status:'observed', price:exit, readings:{},
        chart:{priorLow:entry,priorHigh:exit,volumeRatio:1,slopePct:0}};
      const {recentWindows} = composeAdvisor(assessment,terms,
        {bars,reference:entry,rangeHigh:entry,decisionAt:time},null,null,false);
      assert.equal(recentWindows.count,1);
      return recentWindows.cleared;
    };
    assert.equal(read(flatPrice-.01),0);
    assert.equal(read(flatPrice),0);
    assert.equal(read(flatPrice+.01),1);
    // A sub-display-precision move can have a real sign on either side.
    assert.equal(read(flatPrice-1e-8),0);
    assert.equal(read(flatPrice+1e-8),1);
  }
});

test('drawdown and triple-cost stress are measured on identical paths with no extra votes',()=>{
  const bars=barsFrom(Array.from({length:40},(_,i)=>100+Math.sin(i/2)));
  const run=(fee,slip,cash=250)=>forwardPaths({...base,bars},adviserTerms({analysis:'intraday',horizon:'30m',
    positionUsd:cash,roundTripFeeUsd:fee,slippageBps:slip}));
  const free=run(0,0),standard=run(2,2),high=run(6,6);
  const {breakEvenPrice:paid,...simulated}=standard.endpoint;
  const {breakEvenPrice:zero,...control}=free.endpoint;
  assert.ok(paid>zero);
  assert.deepEqual(simulated,control);
  assert.deepEqual(standard.drawdown,high.drawdown);
  assert.ok(standard.drawdown.p90Pct>standard.drawdown.medianPct&&standard.drawdown.medianPct>0);
  assert.deepEqual(standard.tripleCosts,{positivePct:high.positivePct,meanPct:high.meanPct});
  assert.equal(free.tripleCosts.positivePct,free.positivePct);
  assert.equal(run(4,0,10).tripleCosts,null);
  assert.equal(standard.count,4096);
  assert.equal(standard.calibrated,false);
});
