// Self-contained report for the authenticated local preview.
import {readFileSync,writeFileSync,existsSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {predictionMetrics} from '../netlify/product/stock-day-forecast.mjs';
const dir=p=>new URL('../.local/engine/'+p,import.meta.url);
const read=(name,hash)=>{
  const raw=readFileSync(dir(name));
  if(hash&&hash!==createHash('sha256').update(raw).digest('hex'))throw Error('Changed study '+name);
  return JSON.parse(raw);
};
const stock=read('intraday/stock-results.json'),lock=read('intraday/stock-lock.json',stock.lock);
const forecast=read('intraday/forecast-test.json'),earlier=read('intraday/forecast-lock.json',forecast.lock);
// Re-score the archived rows rather than mixing legacy raw totals with the
// narrower population that had labels suitable for probability evaluation.
const forecastReviews=[
  predictionMetrics(read('intraday/forecast-history.json',earlier.records).filter(r=>r.date>='2026-07-01')),
  predictionMetrics(forecast.forecasts),
];
const crypto=read('coin-day/counterfactuals.json'),policy=read('coin-day/result-summary.json');
if(stock.selection!=='breakout'||crypto.selection!=='cash'||policy.selected!==crypto.selection)throw Error('Unexpected selection');
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const usd=x=>x==null?'—':x.toLocaleString('en-US',{style:'currency',currency:'USD'});
const names={reversal:'Reversal',momentum:'Momentum',breakout:'Opening breakout',hold:'Intraday hold',
  openingRangeBreakout:'Opening breakout',oversoldRecovery:'Oversold recovery',volumeImpulseContinuation:'Volume continuation'};
function table(headers,rows){
  return '<div class="scroll" role="region" tabindex="0" aria-label="'+esc(headers[0])+'"><table><thead><tr>'+
    headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map(row=>'<tr>'+row.map((x,i)=>i?'<td>'+esc(x)+'</td>':'<th scope="row">'+esc(x)+'</th>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
const summary=[stock.test,stock.replication];
const selected=summary.map(p=>p.rows.find(x=>x.rule===stock.selection));
const ledger=summary.flatMap(p=>read('intraday/'+p.name+'-journal.json',p.journalHash).breakout.journal.filter(x=>x.shares));
const net=ledger.reduce((n,e)=>n+e.pnl,0),fees=ledger.reduce((n,e)=>n+e.cost,0);
const fmtTime=i=>new Date((570+i)*60000).toISOString().slice(11,16);
const metric=(key,value,detail)=>'<div><dt>'+esc(key)+'</dt><dd>'+esc(value)+'</dd><small>'+esc(detail)+'</small></div>';
const sections=[lock.training,...summary,stock.transfer];
const headings=['Development','First test','Later dates','Other stocks'];
const stockResults=sections.map((p,i)=>'<details '+(i===1||i===2?'open':'')+'><summary>'+headings[i]+' · '+p.start+' to '+p.end+'</summary><p>'+
  p.symbols.join(' · ')+' &nbsp; / &nbsp; Market context from '+p.refs.join(' and ')+'</p>'+
  table(['Rule','Trades','Wins','Raw net','Per trade','2× costs','Extra minute','Both','Closing drawdown','Uncertain fills'],
  p.rows.map(x=>[names[x.rule],x.trades,x.wins,usd(x.net),usd(x.average),usd(x.double),usd(x.delayed),usd(x.both),x.drawdownPct.toFixed(2)+'%',x.missing]))+'</details>').join('');
const cryptoRows=['development','holdout'].map((period,i)=>'<h3>'+(i?'Final 40 days · rejected rules, replayed separately':'First 79 trading days · selection')+'</h3>'+
  table(['Crypto rule','Trades','Wins','Gross','Costs','Net','At lower costs'],crypto[period].map(x=>[names[x.key],x.roundTrips,x.wins,usd(x.grossPnl),usd(x.totalCost),usd(x.netPnl),usd(x.lowNet)]))).join('');
const rounds=['initial','retry','third'].filter(k=>existsSync(dir('team/accounts/'+k+'/results.json')));
const accounts=rounds.map((key,i)=>{
  const rows=read('team/accounts/'+key+'/results.json');
  return '<details '+(i===rounds.length-1?'open':'')+'><summary>'+['Initial trials','Second dataset · paired comparison','Different symbols · three versions'][i]+'</summary>'+
    ['stocks','crypto'].map(m=>{
      const selected=rows.filter(r=>r.market===m);
      return '<p>'+(m==='stocks'?'Individual stocks':'Spot crypto')+' · '+selected[0].first+' to '+selected[0].last+'</p>'+
        table(['Account','Trades','Wins','Gross','Fees','Slippage','Ending cash','Average net','Ex best day','Double costs','Drawdown'],
          selected.map(r=>[r.id+' · v'+r.version,r.trades,r.wins,usd(r.gross),usd(r.fees),usd(r.slippage),usd(r.balance),
            usd(r.netPerTrade),usd(r.withoutBestDay),usd(r.doubled),r.drawdownPct.toFixed(2)+'%']));
    }).join('')+'</details>';
}).join('');
const path='team/accounts/scan/';
const scanned=existsSync(dir(path+'results.json'))?read(path+'results.json'):[];
const tape={};
for(const r of scanned){
  if(!/^[SC][1-4]$/.test(r.id))throw Error('Invalid account');
  const detail=read(path+r.id+'.json',r.detail);
  read(path+'lock.json',r.lock);
  if(createHash('sha256').update(readFileSync(dir(path+r.id+'.jsonl'))).digest('hex')!==r.journal
    ||JSON.stringify(detail.results)!==JSON.stringify(r.base))throw Error('Replay ledger mismatch');
  tape[r.id]=detail.log.flatMap(d=>d.events.filter(e=>!e.key||e.key==='adaptive').map(e=>e.type==='preopen'?
    {...e,stats:d.stats.map(s=>[s.version,s.n,s.score,s.withoutBest])}:e));
}
// Completed local transfers only. Never include raw provider data in the page.
const laterRounds=existsSync(dir('team/rounds'))?readdirSync(dir('team/rounds')).filter(k=>/^\d{8}T\d{4}Z$/.test(k)).sort().reverse():[];
const followups=[];
for(const round of laterRounds)for(const kind of ['expanded','original','crypto','stocks','ibm','wide']){
  const folder='team/rounds/'+round+'/lead/'+kind+'-study/';
  if(!existsSync(dir(folder+'results.json')))continue;
  const rows=read(folder+'results.json'),manifest=read(folder+'tape.json',rows[0].lock);
  const protocol=read(folder+'protocol.json',manifest.protocol);
  if(rows.length!==Object.keys(protocol.manifest).length)throw Error('Missing accounts');
  for(const row of rows){
    if(!/^[SC][1-4]$/.test(row.id)||row.lock!==rows[0].lock)throw Error('Different study');
    const result=read(folder+row.id+'.json',row.detail);
    if(JSON.stringify(result.results)!==JSON.stringify(row.base))throw Error('Ledger mismatch');
    if(createHash('sha256').update(readFileSync(dir(folder+row.id+'.jsonl'))).digest('hex')!==row.events)throw Error('Changed journal');
  }
  followups.push({round,kind,rows,manifest});
}
const allSymbols=market=>new Set([...scanned,...followups.flatMap(x=>x.rows)].filter(x=>x.market===market).flatMap(x=>x.symbols)).size;
const extra=followups.length?`<section id="rounds"><h2>Additional tests</h2>
<p>Across the scan and additional tests, ${allSymbols('stocks')} individual stocks and ${allSymbols('crypto')} crypto pairs were eligible at least once. The history varies by symbol. Each trial starts with $700 per account and reserves both fees. Test periods can overlap and cannot be added together.</p>
${followups.map(({round,kind,rows,manifest})=>{
  const dates=manifest.days.slice(1);
  const names=rows[0].symbols;
  return '<details open><summary>'+esc(kind==='expanded'?'Expanded USD pairs · overlapping dates':kind==='original'?'Original nine pairs · matched dates':kind==='wide'?'Additional stocks · overlapping dates':kind==='stocks'?'Stock history':kind==='ibm'?'IBM · separate source':'Crypto history')+' · '+esc(dates[0][0])+' to '+esc(dates.at(-1)[0])+'</summary>'+
    '<p>'+names.length+' eligible instruments · '+dates.length+' sessions · '+rows[0].examined+' eligible instrument-days · '+rows[0].skipped+' skipped for incomplete prior data. Research only.</p>'+
    table(['Adaptive account','Trades','Wins','Gross','Fees','Slippage','Ending cash','Net','2× costs net','Extra delay net','Drawdown','Uncertain'],
      rows.map(r=>{const a=r.base.adaptive;return [r.id,a.trades,a.wins,usd(a.gross),usd(a.fees),usd(a.slippage),usd(a.balance),usd(a.net),usd(r.doubled.adaptive.net),usd(r.delayed.adaptive.net),a.drawdownPct.toFixed(2)+'%',a.uncertain]}))+
    '<details><summary>Fixed comparisons and eligible instruments</summary><p>'+esc(names.join(' · '))+'</p>'+
    table(['Fixed account','Trades','Wins','Net','2× costs net','Extra delay net','Ex best day','Uncertain'],rows.flatMap(r=>Object.entries(r.base).filter(([v])=>v!=='adaptive').map(([v,a])=>[r.id+' · '+v,a.trades,a.wins,usd(a.net),usd(r.doubled[v].net),usd(r.delayed[v].net),usd(a.lessBestDay),a.uncertain])))+
    '<small>Round '+esc(round)+' · '+esc(rows[0].lock.slice(0,12))+'</small></details></details>';
}).join('')}</section>`:'';

const replay=scanned.length?`<section id="replay">
<h3>Market replay</h3>
<p>Play the recorded decisions at your own pace. Step to see the next event. The timestamps follow the exchange clock in UTC. The player skips quiet intervals. Playback speed has no effect on training or results.</p>
<div class="controls">
<label>Account <select id="desk">${scanned.map(r=>'<option>'+esc(r.id)+'</option>').join('')}</select></label>
<label>Speed <select id="speed"><option value="1200">1×</option><option value="300">4×</option><option value="75">16×</option></select></label>
<button id="play" type="button">Play</button><button id="step" type="button">Step</button><button id="decision" type="button">Next signal</button><button id="reset" type="button">Restart</button>
</div>
<div class="instrument">
<div class="strip"><time id="timestamp"></time><span id="phase"></span></div>
<p id="explain"></p>
<svg viewBox="0 0 800 96" role="img" aria-label="Settled equity since the start of this trial. The dashed line shows the original 700 dollars."><path id="cashline" fill="none" stroke="#56676c" stroke-dasharray="5 6"/><path id="curve" fill="none" stroke="#7ee0ca" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
<div class="strip"><strong id="equity"></strong><span id="progress"></span></div>
<input id="seek" aria-label="Recorded event" type="range" min="0" value="0" step="1">
</div>
<p>At each open the account starts with v1 until one version has five completed trades. It then picks the highest mean net return less one standard error over up to 30 recent trades. The score and sum excluding the best trade must both be positive. Otherwise it holds cash. Versions continue trading in separate simulations so the decision can change later.</p>
<h3>Accelerated scan · previously studied dates</h3>
${table(['Account','Trades','Wins','Ending cash','Net','Fixed v1 net','Rotation net','2× costs net','Extra delay net','Ex best day','Drawdown'],
scanned.map(r=>{const a=r.base.adaptive;return [r.id,a.trades,a.wins,usd(a.balance),usd(a.net),usd(r.base.v1.net),usd(r.rotation.adaptive.net),usd(r.doubled.adaptive.net),usd(r.delayed.adaptive.net),usd(a.lessBestDay),a.drawdownPct.toFixed(2)+'%']}))}
<p>All 19 fixed strategies lost money or stayed flat. The adaptive accounts reduced losses mainly by trading less. Two finished above $700, with fewer than ten trades each. Neither meets the minimum of 30 trades on 20 active days. The dates were already used for research. Cash alone finished at $700.</p>
<details><summary>Coverage, execution and every fixed version</summary>
<p>136 stock sessions, March 27–September 25 and November 30–December 11, 2026. Six stocks in the first period, 29 in the second. Of 1,046 potential stock sessions per account, 35 lacked complete prior history. The 119 crypto sessions cover August 15–December 11 with six pairs initially and nine from November 1. Three pair sessions lacked prior history. Each session uses only completed bars. Missing prices interrupt a symbol until the following session.</p>
<p>One long entry attempt a day, first qualifying signal with alphabetical tie breaks. The fill comes one full bar after the decision, one minute for stocks and 15 minutes for crypto. The delay test adds another bar. Fractional size, fees reserved, no borrowing, no overnight positions. The simulations estimate slippage and assume liquidity. Bar data cannot resolve precise intrabar execution. Stops take priority if both levels trade. Doubled costs and extra delay each rerun the learning process, so decisions may change. Rotation restricts the adaptive account to one predetermined symbol each day.</p>
${table(['Fixed rule','Trades','Wins','Gross','Fees','Slippage','Net','2× costs net','Extra delay net'],scanned.flatMap(r=>Object.entries(r.base).filter(([v])=>v!=='adaptive').map(([v,a])=>[r.id+' · '+v,a.trades,a.wins,usd(a.gross),usd(a.fees),usd(a.slippage),usd(a.net),usd(r.doubled[v].net),usd(r.delayed[v].net)])))}
</details></section>`:'';
function player(data){
  const el=id=>document.getElementById(id);
  const usd=x=>x.toLocaleString('en-US',{style:'currency',currency:'USD'});
  const price=x=>x.toLocaleString('en-US',{maximumSignificantDigits:7});
  let n=0,timer=0,log;
  function pause(){clearInterval(timer);timer=0;el('play').textContent='Play'}
  function render(){
    const e=log[n],done=n===log.length-1,history=log.slice(0,n+1);
    if(done)pause();
    el('step').disabled=done;
    el('decision').disabled=!log.slice(n+1).some(x=>x.type==='decision');
    el('seek').value=n;
    el('progress').textContent='Event '+(n+1)+' of '+log.length;
    el('timestamp').textContent=e.at.slice(0,16).replace('T',' ')+' UTC';
    el('phase').textContent=({preopen:'Opening plan',decision:'Signal',fill:'Bought',exit:'Sold',cancel:'Cancelled',close:'Session closed'})[e.type];
    let message='';
    if(e.type==='preopen'){
      message=(e.choice==='cash'?'Hold cash':'Use '+e.choice)+' · '+e.stats.map(([v,trades,score,rest])=>v+' '+trades+' trades'+(trades>=5?' ('+(score*100).toFixed(2)+'% score, '+(rest*100).toFixed(2)+'% ex best)':'')).join(' / ');
    }else if(e.type==='decision')message=e.version+' · '+e.symbol+' closed at '+price(e.close)+'. Stop '+price(e.stop)+', target '+price(e.target)+'. Earliest fill '+e.earliestFill.slice(11,16)+' UTC.';
    else if(e.type==='fill')message=e.symbol+' · '+price(e.shares)+' units at '+price(e.price)+' before estimated costs.';
    else if(e.type==='exit')message=e.symbol+' · '+e.reason+' at '+price(e.price)+' · '+usd(e.net)+' net.'+(e.observed==='bar-close'?' Observed by bar close.':'');
    else if(e.type==='cancel')message=e.symbol+' · '+e.reason+'. No fee charged.';
    else message='Day net '+usd(e.net)+' · '+e.reason+'. No open positions.';
    el('explain').textContent=message;
    const points=[700];let settled=700;
    for(const event of history){
      if(event.type==='exit')settled+=event.net;
      if(event.type==='close'){settled=event.balance;points.push(settled)}
    }
    points.push(settled);
    el('equity').textContent='Settled equity '+usd(settled);
    const lo=Math.min(695,...points),hi=Math.max(705,...points),y=p=>6+84*(hi-p)/(hi-lo);
    el('cashline').setAttribute('d','M0 '+y(700)+'H800');
    el('curve').setAttribute('d',points.map((p,i)=>(i?'L':'M')+800*i/(points.length-1)+' '+y(p)).join(' '));
  }
  function seek(index){pause();n=index;render()}
  function reset(){log=data[el('desk').value];el('seek').max=log.length-1;seek(0)}
  function play(){if(n===log.length-1)seek(0);el('play').textContent='Pause';timer=setInterval(()=>{n++;render()},Number(el('speed').value))}
  el('desk').onchange=reset;
  el('reset').onclick=reset;
  el('play').onclick=()=>timer?pause():play();
  el('speed').onchange=()=>{if(timer){pause();play()}};
  el('step').onclick=()=>seek(Math.min(n+1,log.length-1));
  el('decision').onclick=()=>{const i=log.findIndex((e,i)=>i>n&&e.type==='decision');if(i>=0)seek(i)};
  el('seek').oninput=e=>seek(Number(e.target.value));
  reset();
}

const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';script-src 'unsafe-inline';form-action 'none';base-uri 'none'">
<title>Day trading · Nortivo research</title><style>
:root{color-scheme:dark;--text:#ecf2f1;--a:#7ee0ca;--line:#283436;--muted:#abbbbe}
*{box-sizing:border-box}body{margin:0;background:#0b1013;color:var(--text);font:15px/1.55 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:1180px;margin:auto;padding:26px clamp(16px,4vw,52px) 80px}header,nav{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
header{border-bottom:1px solid var(--line);padding-bottom:20px}h1{letter-spacing:-.05em;line-height:1.08;font-size:clamp(36px,6vw,64px);margin:42px 0 15px}
h2{font-size:26px;letter-spacing:-.025em;margin:42px 0 10px}h3{font-size:16px}p,small,dt,header span{color:var(--muted)}p{max-width:82ch}
nav{justify-content:flex-start;margin:25px 0}a,summary,strong{color:var(--a)}a,summary{cursor:pointer;text-underline-offset:4px}
details{padding:16px 0;border-top:1px solid var(--line)}summary{font-weight:600}
dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));background:var(--line);gap:1px;border:1px solid var(--line);border-radius:12px;overflow:hidden}
dl div{padding:17px;background:#121b20}dd{margin:4px 0;font-size:29px;letter-spacing:-.03em}.scroll{overflow:auto;max-height:450px}
table{border-collapse:collapse;width:100%;white-space:nowrap;font-size:14px}th,td{text-align:right;padding:10px 11px;border-bottom:1px solid var(--line)}
th:first-child{text-align:left}thead th{position:sticky;top:0;background:#182327;color:#b8cfd0;font-size:13px}
select{padding:8px 10px;border-radius:8px;background:#182327;color:white;border:1px solid #385054;margin:0 8px 12px 4px}
@media(max-width:550px){dl{grid-template-columns:1fr 1fr}dd{font-size:21px}dl div{padding:12px}nav{gap:10px}}
button{border:1px solid #385054;color:var(--text);background:#182327;border-radius:8px;font:inherit;padding:7px 13px;cursor:pointer}
button:disabled{opacity:.45;cursor:default}#play{background:var(--a);color:#0b1013;min-width:76px;font-weight:600}
.controls,.strip{display:flex;align-items:center;flex-wrap:wrap;gap:8px}.controls select{margin-bottom:0}
.instrument{background:#10191d;border:1px solid var(--line);padding:15px;border-radius:12px;margin-top:15px}
.strip{justify-content:space-between;font-size:14px}.instrument svg,#seek{width:100%;display:block}#seek{accent-color:var(--a);margin:14px 0 0}
.instrument svg{margin:12px auto}#explain{min-height:3.2em;margin:8px 0}#phase{color:var(--a)}
</style></head><body><main><header><b>Nortivo / Terminal Pro</b><span>Private research · Simulation only</span></header>
<h1>Day trading</h1><p>Eight researchers. Seven accounts in this replay. Each trial begins with $700. No live orders.</p>
<nav><a href="#accounts">$700 accounts</a>${extra?'<a href="#rounds">Additional tests</a>':''}<a href="#stocks">Earlier tests</a><a href="#predictions">Predictions</a><a href="#crypto">Crypto</a><a href="#journal">Trade journal</a></nav>
<h2 id="accounts">First seven accounts</h2>
<p>S1–S4 trade individual stocks. S4 joined after the first two trials. C1–C3 trade crypto. X1 joined after these studies to test both markets and run a separate account. Each account pays $1 per buy and $1 per sale, plus adverse slippage of 0.02% per side on stocks or 0.10% on crypto. Cash carries between sessions. Every version starts its own trial with $700.</p>
${replay}
${extra}
<h3>Earlier trials with one symbol per session</h3>
<p>The symbol rotates in a fixed sequence before the market session.</p>
<p>Compare versions within the same period. The final column measures the largest observed decline from an equity peak. No-trade runs earned nothing. A new group of symbols can still share dates with a previous test.</p>
${accounts}
<h2 id="stocks">Earlier $10,000 comparison · stocks</h2>
<p>The first 15 minutes set the trading range. A close above its high triggered the selected long setup. Two separate tests each began with $10,000. Their dollar results are added below. No trades were simulated in the gap from September 26 to November 29.</p>
<dl>${metric('Net across both tests',usd(net),ledger.length+' trades · 71 sessions')}${metric('Average per trade',usd(net/ledger.length),ledger.filter(x=>x.pnl>0).length+' profitable trades')}${metric('Estimated costs',usd(fees),'0.02% per side')}${metric('Double-cost reruns',usd(selected.reduce((n,r)=>n+r.double,0)),'0.04% per side')}</dl>
<p>Resampling whole trading days 100,000 times produced a middle 95% range from −$467.84 to +$499.22. It includes losses. Removing the two best days from the first test also left a loss. Five exits had missing minutes and used a conservative stop estimate.</p>
${stockResults}
<p>Each stock gets an equal cash allocation. Whole shares only. A decision after minute i fills at the open of i + 2. A stop takes priority if both levels are touched in one candle. A time exit closes remaining positions five minutes before session end. The hold comparison enters after the opening range. The 5% research drawdown screen uses daily closing equity and can miss intraday losses.</p>
<p>GetData minute samples provided the first two windows. Invalid Amazon prices excluded it from both. The later FirstRate Data panel includes Amazon in the additional stocks. The market filters use index proxies and ETFs only for context. They do not trade the proxies. The video-inspired reversal tests one long-side interpretation of discretionary futures examples.</p>
<h2 id="predictions">Did the model predict profitable breakouts?</h2>
<p>Logistic regression estimated each trade’s probability of a net gain using earlier completed trades. Smaller Brier scores indicate more accurate probabilities. The model trailed the prior win-rate baseline in both checks.</p>
${table(['Study','Scored','Excluded','Model','Baseline','Raw net','Scored net','Index agreement','Model + agreement','Accepted'],forecastReviews.map((r,i)=>[i?'14 new stocks · same dates':'Reused Jul–Sep dates',r.verified,r.gap,r.brier?.toFixed(4)??'—',r.baseline?.toFixed(4)??'—',usd(r.raw.all.net),usd(r.all.net),usd(r.aligned.net),usd(r.accepted.net),r.accepted.trades]))}
<p>The filter requires both market proxies to agree and a forecast at least as high as the historical rate. The $10,000 budget resets each morning. Raw net includes all simulated fills. Scores and filtered comparisons exclude fills marked uncertain in the archived ledger. The later test froze learning in September.</p>
<h2 id="crypto">Earlier $10,000 comparison · crypto</h2><p>BTC, ETH and SOL · Coinbase Exchange · 15-minute bars · August 14 to December 11, 2026. After a warm-up day, all three rules lost during development. The selection stayed in cash for the last 40 days, with no trades and $0 profit. The lower-cost scenario assumes 0.15% per side instead of 0.70%.</p>
${cryptoRows}
<p>Each coin gets one third of initial cash. Maximum one trade per coin per day, 1% stop, 3% target and forced exit at 23:45 UTC. The rejected rules were scored after selection to explain the failures. None qualified.</p>
<h2 id="journal">Stock breakout journal</h2>
<label>Symbol <select id="sym"><option value="">All</option>${stock.test.symbols.map(s=>'<option>'+esc(s)+'</option>').join('')}</select></label>
<label>Result <select id="out"><option value="">All</option><option>Gain</option><option>Loss</option></select></label><span aria-live="polite" id="count"></span>
${table(['Date · NY','Symbol','Signal bar','Entry','Exit bar','Shares','Reason','Result','Net'],ledger.reverse().map(x=>[x.date,x.symbol,fmtTime(x.signal),fmtTime(x.buy),fmtTime(x.sell),x.shares,x.reason,x.pnl>0?'Gain':'Loss',usd(x.pnl)]))}
<p>Only active stock positions appear here. The local journals retain skipped opportunities, rejected strategies and the separate crypto tests. No live orders were placed.</p>
</main><script>
const sy=document.querySelector('#sym'),out=document.querySelector('#out'),rows=document.querySelectorAll('main>.scroll:last-of-type tbody tr');
function filterRows(){let n=0;for(const r of rows){r.hidden=(sy.value&&sy.value!==r.cells[1].textContent)||(out.value&&out.value!==r.cells[7].textContent);if(!r.hidden)n++}document.querySelector('#count').textContent=n+' trades'}
sy.onchange=out.onchange=filterRows;filterRows();
if(document.getElementById('desk'))(${player.toString()})(${JSON.stringify(tape).replaceAll('<','\\u003c')});
</script></body></html>`;
writeFileSync(dir('intraday/report.html'),html,{mode:0o600});

