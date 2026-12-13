import { createHash } from 'node:crypto';

// This function runs only inside the standalone document. All data is text.
function showReplay({run, checks, settings, journal}) {
  const $ = id => document.getElementById(id);
  const write = (id,value) => { $(id).textContent=value; };
  const names = new Map([['trend','Trend'],['breadth','Breadth'],['channel','60-day channel'],
    ['adaptive','Adaptive'],['passive','Passive basket'],['cash','Cash'],['training','Training'],
    ['validation','Validation'],['test','Test'],['signal_off','Signal off'],['window_end','Period end']]);
  const label = key => names.get(key) ?? key ?? 'Pending';
  const usd = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format;
  const date = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format;
  const money = n => Number.isFinite(n) ? usd(n) : '—';
  const pct = n => Number.isFinite(n) ? n.toFixed(2)+'%' : '—';
  const score = n => Number.isFinite(n) ? n.toFixed(6) : '—';
  const cash = {rule:'cash',netPct:0,doublePct:0,maxDrawdownPct:0,netUSD:0,frictionUSD:0,wins:0,losses:0,closed:0};
  const chosen = (r,s) => r.selected==='cash' ? cash : s?.rows.find(row=>row.rule===r.selected);
  let period;
  function table(id,rows,focus=-1) {
    $(id).replaceChildren(...rows.map((values,i)=>{
      const tr=document.createElement('tr');
      if(i===focus) tr.className='chosen';
      values.forEach((value,j)=>{
        const cell=document.createElement(j?'td':'th');
        if(!j) cell.scope='row';
        cell.textContent=value ?? '—';
        tr.append(cell);
      });
      return tr;
    }));
  }
  function options(id,keys) {
    for (const key of new Set(keys)) $(id).add(new Option(label(key),key));
  }
  const predictions=journal.filter(e=>e.type==='outcome').reverse();
  const trades=journal.filter(e=>e.type==='exit').reverse();
  options('pair',journal.map(e=>e.pair));
  options('rule',run.stages.flatMap(s=>s.rows.map(r=>r.rule)));
  function journals() {
    const match=e=>e.stage===period.name && (!$('pair').value || e.pair===$('pair').value);
    const result=$('correct').value;
    const visible=predictions.filter(e=>match(e) && (!result || String(e.correct)===result));
    table('outcomes',visible.map(e=>[e.forecast,e.at,e.pair,(e.pUp*100).toFixed(4)+'%',
      e.correct===(e.pUp>=.5)?'Up':'No rise',pct(e.actualPct),e.correct?'Yes':'No']));
    write('forecastCount',visible.length+' settled predictions');
    const exits=trades.filter(e=>match(e) && e.multiplier===Number($('cost').value)
      && (!$('rule').value || e.rule===$('rule').value) && (!$('result').value || e.result===$('result').value));
    table('exits',exits.map(e=>[e.entered,e.at,e.pair,label(e.rule),label(e.reason),
      money(e.grossPnl),money(e.friction),money(e.pnl),e.result]));
    write('tradeCount',exits.length+' closed positions');
  }
  for(const id of ['pair','correct','rule','cost','result']) $(id).addEventListener('change',journals);

  const tabs=run.stages.map((s,index)=>{
    const button=document.createElement('button');
    button.id='period-'+index;
    button.setAttribute('role','tab');
    button.setAttribute('aria-controls','panel');
    button.textContent=label(s.name);
    button.addEventListener('click',()=>select(index));
    button.addEventListener('keydown',event=>{
      const next={ArrowLeft:(index+tabs.length-1)%tabs.length,ArrowRight:(index+1)%tabs.length,
        Home:0,End:tabs.length-1}[event.key];
      if(Number.isInteger(next)){event.preventDefault();select(next);tabs[next].focus();}
    });
    $('periods').append(button);
    return button;
  });
  function select(index) {
    period=run.stages[index];
    tabs.forEach((button,i)=>{
      button.setAttribute('aria-selected',String(i===index));
      button.tabIndex=i===index?0:-1;
    });
    $('panel').setAttribute('aria-labelledby',tabs[index].id);
    const pick=chosen(run,period), benchmark=period.rows.find(r=>r.rule==='passive');
    write('dates',date(Date.parse(period.start))+' – '+date(Date.parse(period.endExclusive)-1)+' UTC');
    write('context',period.name==='test'?'The rule was fixed before this test period.':
      period.name==='validation'?'This period determined the selection.':'The selection shown here was made later, during validation.');
    write('net',pct(pick?.netPct));
    write('netUSD',money(pick?.netUSD));
    write('stress',pct(pick?.doublePct));
    write('drawdown',pct(pick?.maxDrawdownPct));
    write('passive',pct(benchmark?.netPct));
    write('benchmarkUSD',money(benchmark?.netUSD));
    const rows=[...period.rows,cash];
    table('strategies',rows.map(r=>[label(r.rule)+(r.rule===run.selected?' · pick':''),pct(r.netPct),money(r.netUSD),
      pct(r.doublePct),pct(r.maxDrawdownPct),money(r.frictionUSD),r.wins,r.losses,r.closed-r.wins-r.losses]),
      rows.indexOf(pick));
    write('accuracy',pct(period.accuracyPct));
    write('hits',period.hits+' of '+period.forecasts+' correct');
    write('brier',score(period.brier));
    write('base',score(period.baselineBrier));
    if(checks.length) {
      const variants=[run,...checks].sort((a,b)=>a.lookback-b.lookback);
      table('sensitivity',variants.map(r=>{
        const row=chosen(r,r.stages.find(s=>s.name===period.name));
        return [r.lookback+' days'+(r===run?' · primary':''),pct(r.allocation??settings.initialAllocationPct),
          label(r.selected),pct(row?.netPct),pct(row?.doublePct),pct(row?.maxDrawdownPct)];
      }),variants.indexOf(run));
    }
    journals();
  }
  $('variants').hidden=!checks.length;
  write('selection',label(run.selected));
  write('basis',run.selected==='cash'?'No candidate passed the validation screen. Cash earns zero in this simulation.':
    run.selected?'Compared with a passive basket of Bitcoin, Ether and Solana at the same initial allocation.':'Selection is pending validation.');
  write('lookback',run.lookback+'-day lookback');
  write('screen',settings.selection);
  write('terms','Each period starts with '+money(settings.initialUSD)+'. Each new position uses a third of '+
    (run.allocation??settings.initialAllocationPct)+'% of current equity. The passive basket starts with the same allocation and holds until period end. '+
    'Each side assumes '+settings.feeBps+' basis points in fees and '+settings.slippageBps+' in slippage. The stress run doubles both.');
  select(run.stages.length-1);
}

export function renderReport(summary,events) {
  // Restrict the embedded data to public result fields. Never copy the history,
  // prediction state, raw provider payloads or other properties from events.
  const project = ({lookback,selected,stages,allocation})=>({lookback,selected,stages,allocation});
  const journal=events.filter(e=>e.type==='outcome'||e.type==='exit').map(e=>{
    const {type,stage,at,pair,forecast,pUp,actualPct,correct,rule,multiplier,entered,reason,grossPnl,friction,pnl,result}=e;
    return {type,stage,at,pair,forecast,pUp,actualPct,correct,rule,multiplier,entered,reason,grossPnl,friction,pnl,result};
  });
  const {initialUSD=10000,initialAllocationPct=25,feeBps=60,slippageBps=10,
    selection='Positive net at both cost levels, at most 12% drawdown and at least three closed positions. Rank by net return less drawdown.'}=summary.protocol??{};
  const data=JSON.stringify({run:project(summary),checks:(summary.sensitivity??[]).map(project),journal,
    settings:{initialUSD,initialAllocationPct,feeBps,slippageBps,selection}}).replace(/</g,'\\u003c');
  const script='('+showReplay.toString()+')('+data+');';
  const digest=createHash('sha256').update(script).digest('base64');
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${digest}'; base-uri 'none'; form-action 'none'">
<title>Crypto replay · Nortivo research</title>
<style>
:root{color-scheme:dark;--line:#293438;--muted:#acbbbf;--a:#7ce1ce;--panel:#11191d}
*{box-sizing:border-box}body{margin:0;background:#0a1013;color:#f0f5f5;font:1rem/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:74rem;margin:auto;padding:1.5rem clamp(1rem,4vw,3rem) 4rem}
header,.bar,.filters{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.75rem}
header{border-bottom:1px solid var(--line);padding-bottom:1rem}header span,.chosen{color:var(--a)}
h1,h2,p,dl,dd{margin:0}h1{font-size:clamp(2rem,5vw,3rem);letter-spacing:-.04em}h2{font-size:1.25rem}
section,details,.lead{margin-top:1.75rem}p,small,dt,label,header,output{color:var(--muted);font-size:.9rem}
p{margin:.4rem 0;max-width:84ch}strong{color:#fff}.lead{margin-bottom:1.3rem}.lead strong{font-size:1.05rem}
button,select{font:inherit;font-weight:550;min-height:2.75rem;background:var(--panel);color:#fff;border:1px solid #465458;border-radius:.5rem;padding:.4rem .8rem;cursor:pointer}
button:hover,select:hover{border-color:var(--a)}button[aria-selected=true]{background:var(--a);color:#0a2221;border-color:var(--a)}
:focus-visible{outline:3px solid #f4cd86;outline-offset:3px}
#periods{display:flex;gap:.3rem;flex-wrap:wrap}#context{margin-top:.85rem}
dl{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:1px;margin-top:1rem;border:1px solid var(--line);background:var(--line);border-radius:.8rem;overflow:hidden}
dl.three{grid-template-columns:repeat(3,minmax(0,1fr))}dl div{background:var(--panel);padding:1rem}
dd{font-size:clamp(1.2rem,3vw,1.9rem);font-weight:600;letter-spacing:-.025em;overflow-wrap:anywhere}
.scroll{overflow:auto;max-height:27rem;border:1px solid var(--line);border-radius:.65rem;margin:.8rem 0;background:var(--panel)}
table{border-collapse:separate;border-spacing:0;white-space:nowrap;width:100%;font-size:.9rem;text-align:right}
th,td{border-bottom:1px solid var(--line);padding:.68rem .84rem}th{text-align:left;font-weight:560}
thead th{position:sticky;top:0;background:#1b262b;color:#c6d1d4}thead th:not(:first-child){text-align:right}
tbody tr:last-child>*{border-bottom:0}.chosen{background:#142e2c}tbody tr:hover{background:#243337}
details,footer{border-top:1px solid var(--line);padding-top:1rem}summary{cursor:pointer;font-weight:600;min-height:2.75rem}
.filters{justify-content:flex-start;align-items:end;margin-top:.75rem}.filters label{display:grid;gap:.25rem}footer{margin-top:2rem}
@media(max-width:44rem){dl{grid-template-columns:repeat(2,minmax(0,1fr))}dl.three{grid-template-columns:1fr}dl div{padding:.8rem}button{font-size:.9rem;padding:.4rem .6rem}}
</style></head>
<body><main>
<header><strong>Nortivo / Research</strong><span>Private · Offline simulation</span></header>
<noscript>Enable JavaScript to inspect the embedded replay. All data stays in this file.</noscript>
<div class="lead"><small id="lookback"></small><h1>Crypto replay</h1>
<strong>Validation pick · <span id="selection"></span></strong><p id="basis"></p></div>
<div class="bar"><div id="periods" role="tablist" aria-label="Replay period"></div><small id="dates"></small></div>
<div id="panel" role="tabpanel" tabindex="0">
<p id="context"></p>
<dl>
<div><dt>Pick · net return</dt><dd id="net"></dd><small id="netUSD"></small></div>
<div><dt>Net at 2× costs</dt><dd id="stress"></dd><small>Fees and slippage</small></div>
<div><dt>Max drawdown</dt><dd id="drawdown"></dd><small>Daily closes</small></div>
<div><dt>Passive · net return</dt><dd id="passive"></dd><small id="benchmarkUSD"></small></div>
</dl>
<section><h2>Rule comparison</h2>
<p>Each rule runs in a separate simulated portfolio. Returns cover this period only. Costs include entry and exit.</p>
<div class="scroll" tabindex="0" role="region" aria-label="Portfolio results">
<table aria-label="Rule comparison"><thead><tr><th>Rule</th><th>Net</th><th>Net USD</th><th>Net at 2× costs</th><th>Max drawdown</th><th>Costs</th><th>Wins</th><th>Losses</th><th>Flat</th></tr></thead><tbody id="strategies"></tbody></table></div>
<details id="variants"><summary>Sensitivity checks</summary>
<p>Each variant uses its own validation pick. These checks do not change the primary selection. Journals cover the primary run only.</p>
<div class="scroll" tabindex="0" role="region" aria-label="Sensitivity results"><table aria-label="Replay sensitivity"><thead><tr><th>Lookback</th><th>Allocation</th><th>Pick</th><th>Net</th><th>Net at 2× costs</th><th>Max drawdown</th></tr></thead><tbody id="sensitivity"></tbody></table></div></details>
<details><summary>Rules and cost assumptions</summary><p id="screen"></p><p id="terms"></p>
<p>Trend uses a band around the moving average. Breadth checks Bitcoin, the basket and 84-day momentum. The channel rule tracks a 60-day closing high and a midpoint stop that can only rise while held. It checks the stop weekly. Adaptive uses settled outcomes for similar market conditions.</p>
<p>Signals use prior closes. The simulation waits one day before using an opening price. Positions can span several weeks. Open positions close at the final scheduled exit of each period.</p></details></section>
<section><h2>Weekly direction forecasts</h2><p>All settled forecasts count, including weeks when the selected rule held cash. A probability of 50% or more predicts a rise. An unchanged price counts as no rise.</p>
<dl class="three"><div><dt>Direction accuracy</dt><dd id="accuracy"></dd><small id="hits"></small></div>
<div><dt>Brier score</dt><dd id="brier"></dd><small>Lower is better</small></div>
<div><dt>Base Brier score</dt><dd id="base"></dd><small>Smoothed historical up rate</small></div></dl>
<p>The Brier score averages squared probability errors. The model and baseline learn only from settled outcomes. Direction accuracy excludes trading costs.</p></section>
<section><div class="bar"><h2>Prediction journal</h2><output id="forecastCount"></output></div>
<div class="filters"><label>Pair for both journals<select id="pair"><option value="">All pairs</option></select></label>
<label>Forecast result<select id="correct"><option value="">All outcomes</option><option value="true">Correct</option><option value="false">Incorrect</option></select></label></div>
<div class="scroll" tabindex="0" role="region" aria-label="Settled predictions"><table aria-label="Settled predictions by issue date"><thead><tr><th>Issued</th><th>Settled</th><th>Pair</th><th>Probability up</th><th>Outcome</th><th>7-day change</th><th>Correct</th></tr></thead><tbody id="outcomes"></tbody></table></div></section>
<section><div class="bar"><h2>Trade journal</h2><output id="tradeCount"></output></div>
<div class="filters"><label>Rule<select id="rule"><option value="">All portfolios</option></select></label>
<label>Costs<select id="cost"><option value="1">Standard</option><option value="2">2× costs</option></select></label>
<label>Net result<select id="result"><option value="">All results</option><option value="win">Win</option><option value="loss">Loss</option><option value="flat">Flat</option></select></label></div>
<div class="scroll" tabindex="0" role="region" aria-label="Closed simulated positions"><table aria-label="Trade journal in USD"><thead><tr><th>Entered</th><th>Exited</th><th>Pair</th><th>Rule</th><th>Exit reason</th><th>Gross</th><th>Costs</th><th>Net</th><th>Result</th></tr></thead><tbody id="exits"></tbody></table></div></section>
</div>
<footer><p>Historical spot simulation in USD. Prices and trading costs are modeled. This report sends no orders and makes no forecast of future returns.</p></footer>
</main><script>${script}</script></body></html>`;
}
