const periods={
  archive:['Earlier archive','BTC and ETH','1 Sep 2017 – 31 Aug 2021','2017','2021'],
  diagnostic:['Already-seen diagnostic','BTC, ETH and SOL','1 May 2022 – 14 Jun 2026','2022','2026'],
};
const labels=new Map([['confirmed','Confirmed'],['average','65-day average'],['channel','60-day channel'],
  ['passive','Passive'],['window_end','Period end'],['close_below_stop','Close below stop'],['below_band','Below band']]);
const label=s=>labels.get(s)??s;
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const pct=n=>Number.isFinite(n)?n.toFixed(2)+'%':'—';
const money=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format;
function grid(name,head,rows) {
  return `<div class="scroll" tabindex="0" role="region" aria-label="${name}"><table aria-label="${name}"><thead><tr>
    ${head.map(x=>'<th scope="col">'+esc(x)+'</th>').join('')}</tr></thead><tbody>${rows.map(([key,...values])=>
      '<tr'+(key==='Confirmed'?' class="chosen"':'')+'><th scope="row">'+esc(key)+'</th>'+
      values.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
}
function filter(title,values,selected='') {
  return `<label>${title}<select><option value="">All</option>${[...new Set(values)].map(x=>
    '<option'+(x===selected?' selected':'')+'>'+esc(x)+'</option>').join('')}</select></label>`;
}
function panel(key,{rows},events) {
  const [title,assets,dates,first,last]=periods[key];
  const main=rows.find(r=>r.rule==='confirmed'),passive=rows.find(r=>r.rule==='passive');
  const exits=events.filter(e=>e.type==='exit').reverse();
  const years=Object.keys(main.years).sort();
  const annual=rows.every(r=>years.every(y=>Number.isFinite(r.yearDrawdowns?.[y])));
  const card=(name,net,caption)=>'<div><dt>'+name+'</dt><dd>'+pct(net)+'</dd><small>'+esc(caption)+'</small></div>';
  return `<article id="${key}" aria-label="${title}">
    <section><small>${assets} · ${dates} UTC</small><h2>${title}</h2>
    <p>${key==='archive'?'This historical comparison covers two assets. The later study adds Solana.':
      'The strategy was developed with knowledge of this period. It cannot serve as independent validation.'}</p>
    <dl>${card('Confirmed · net',main.netPct,'Max drawdown '+pct(main.drawdownPct))}
      ${card('Passive · net',passive.netPct,'Max drawdown '+pct(passive.drawdownPct))}
      ${card('Confirmed · 2× costs',main.doublePct,'Standard delay')}
      ${card('Confirmed · extra day',main.extraDelayPct,'Standard costs')}</dl></section>
    <section><h2>Portfolio comparison</h2><p>Each row is a separate simulation. The two stress columns show net returns when one assumption changes at a time.</p>
    ${grid('Portfolio results',['Rule','Net','2× costs','Extra day','Max drawdown','Costs','Closed','Wins','Losses'],
      rows.map(r=>[label(r.rule),pct(r.netPct),pct(r.doublePct),pct(r.extraDelayPct),pct(r.drawdownPct),money(r.costUSD),r.closed,r.wins,r.losses]))}</section>
    <section><h2>Calendar segments</h2><p>First and last years are partial. Each segment starts from the preceding balance, including open positions. Returns are not annualized.</p>
    ${grid('Calendar returns',['Year',...rows.map(r=>label(r.rule))],years.map(y=>[y+([first,last].includes(y)?' · partial':''),...rows.map(r=>pct(r.years[y]))]))}
    ${annual?grid('Calendar drawdowns',['Max drawdown',...rows.map(r=>label(r.rule))],years.map(y=>[y+([first,last].includes(y)?' · partial':''),...rows.map(r=>pct(r.yearDrawdowns[y]))])):
      '<p>Drawdowns above use daily closing equity over the full period. The ledger does not contain yearly drawdowns or intraday lows.</p>'}</section>
    <section><div class="bar"><h2>Closed positions</h2><output></output></div>
    <p>Standard costs and timing. Net P&amp;L includes both sides of each position. Dates are simulated fills in UTC.</p>
    <div class="filters">${filter('Rule',rows.map(r=>label(r.rule)),'Confirmed')}${filter('Pair',exits.map(e=>e.pair))}${filter('Result',['win','loss','flat'])}</div>
    ${grid('Simulated positions',['Rule','Pair','Result','Entered','Exited','Exit reason','Costs','Net P&L'],
      exits.map(e=>[label(e.rule),e.pair,e.result,e.entry,e.at,label(e.reason),money(e.friction),money(e.pnl)]))}</section></article>`;
}

export function renderDailyReport(studies,events,review,venues) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Daily breakout study · Nortivo research</title>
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
button:hover,select:hover{border-color:var(--a)}button[aria-pressed=true]{background:var(--a);color:#0a2221;border-color:var(--a)}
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
h2{margin-top:.15rem}article[hidden],tr[hidden]{display:none}tbody tr.chosen:not(:only-child){color:#b5efe5}
</style></head>
<body><main>
<header><strong>Nortivo / Research</strong><span>Private · Offline simulation</span></header>
<div class="lead"><small>Daily spot prices · USD</small><h1>Breakout study</h1>
<p>Confirmed is the name of the candidate rule. Its two-close entry test does not establish that it will work in future markets.</p></div>
${venues?`<section><h2>Same dates on three venues</h2>
<p>1 September 2025 through 11 December 2026 · BTC, ETH and SOL. These overlapping runs check venue sensitivity. The dates are shared across providers. Each run includes 60 basis points of fees and 10 of slippage per side.</p>
${grid('Venue comparison',['Venue','Strategy','After costs','Double costs','Extra day delay','Drawdown','Wins / losses'],
 venues.results.flatMap(v=>v.rows.map(x=>[v.source,label(x.rule),pct(x.netPct),pct(x.doublePct),pct(x.extraDelayPct),pct(x.drawdownPct),x.wins+' / '+x.losses])))}
</section>`:''}
${review?`<section><h2>How much depended on the biggest wins?</h2>
<p>Two-close breakout · $10,000 starting equity. Removing winning trades leaves the sizes of all other positions unchanged. These are sensitivity checks using hindsight.</p>
${grid('Winner concentration',['Window','Net after costs','Median exit','Without best','Without best three','Fees + slippage','Nonpositive draws'],
 ['archive','diagnostic'].map(k=>{const x=review[k];return [periods[k][0],money(x.netUSD),money(x.medianExitUSD),money(x.netWithoutBest1USD),money(x.netWithoutBest3USD),money(x.frictionUSD),x.resampling.nonpositiveDraws+' / 10,000'];}))}
<p>Each draw resamples adjacent blocks of three historical exits with replacement. Trades can overlap and the sample is small. These counts cannot predict the probability of future loss.</p></section>`:''}
<section><h2>Compare the longer histories</h2></section>
<noscript>Both periods are shown below. Enable JavaScript for filters.</noscript>
<div id="periods" role="group" aria-label="Select historical period">
<button aria-controls="archive" aria-pressed="true">Earlier archive</button>
<button aria-controls="diagnostic" aria-pressed="false">Already-seen diagnostic</button></div>
${Object.keys(periods).map(key=>panel(key,studies[key],events[key])).join('')}
<details><summary>Method and limits</summary><p>Decisions use previous closes. Orders fill at the delayed open even if prices have moved beyond the setup during the delay. These are irrevocable simulated orders. Stops are checked at closing observations, so realized losses can exceed a stop.</p>
<p>Each portfolio starts with $10,000. A new position uses an equal share of 12.5% of current equity, divided by the number of assets. Positions drift with prices, so 12.5% is not a continuing exposure cap. Passive buys the same initial slots and holds to the final exit. Uninvested cash earns zero.</p>
<p>Confirmed requires two closes above the preceding 60-day closing high. The latest must exceed a rising 200-day average. The initial stop uses the higher of the breakout level less one 20-day average true range and the last close less three such ranges. The latter level can raise the stop on later checks.</p>
<p>The channel compares the last close with the 60-day high and trails the midpoint of closing prices. The average rule uses a 3% band around a 65-day mean. Stops use closes and can fill beyond their thresholds.</p>
<p>A daily decision uses data through the preceding close. Simulated fills use opening prices one day after the decision, or two days in the extra-delay run. Remaining positions close on the last included day’s open. The two periods end before 1 Sep 2021 and 15 Jun 2026 respectively.</p>
<p>Standard fills include 0.60% fees and 0.10% slippage per side. The cost stress doubles both. Historical daily bars cannot establish order book depth, fill availability or the path between closes.</p>
</details>
<footer><p>Historical research only. The periods have different assets and dates. Keep their results separate. No orders are sent.</p></footer>
</main>
<script>
const buttons=document.querySelectorAll('button');
function choose(active) {
  for(const b of buttons) {
    b.setAttribute('aria-pressed',String(active===b));
    document.getElementById(b.getAttribute('aria-controls')).hidden=b!==active;
  }
}
for(const b of buttons) b.addEventListener('click',()=>choose(b));
choose(buttons[0]);
for(const article of document.querySelectorAll('article')) {
  const inputs=[...article.querySelectorAll('select')];
  const rows=article.querySelectorAll('section:last-child tbody tr');
  function update() {
    let count=0;
    for(const row of rows) {
      row.hidden=inputs.some((input,index)=>input.value && row.cells[index].textContent!==input.value);
      if(!row.hidden) count++;
    }
    article.querySelector('output').textContent=count+' closed positions';
  }
  for(const input of inputs) input.addEventListener('change',update);
  update();
}
</script></body></html>`;
}
