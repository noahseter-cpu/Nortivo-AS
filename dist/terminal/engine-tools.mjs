import {renderWatch,researchRows} from './market-watch.mjs';
import {localizeStock} from './stock-language.mjs';
import {windowConflict} from './adviser-window.mjs';

// Read-only stock research and a completely separate paper ledger.
export function openEngine({dialog,showDialog,L,esc,date,post,api,errorText,instrument,instruments,tool,active,usageChanged,onSelectInstrument}){
  const crypto=tool==='crypto-lab',intraday=tool==='intraday-check';
  let currentInstrument=instrument;
  const stockChoices=(()=>{
    const seen=new Set(),out=[];
    for(const item of [instrument,...(Array.isArray(instruments)?instruments:[])]){
      if(item?.id&&item?.symbol&&!seen.has(item.id)){seen.add(item.id);out.push(item);}
    }
    return out;
  })();
  const dialogTitleText=()=>crypto?L('Crypto lab','Kryptolab'):currentInstrument.symbol+' · '+L('AI Adviser · 4,096 paths','KI-rådgiver · 4 096 forløp');
  const dialogTitle=()=>esc(dialogTitleText());
  const strategies={trend:L('Trend pullback','Tilbakefall i trend'),breakout:L('Breakout','Utbrudd'),retest:L('Gap retest','Retest av kursgap'),reversion:L('Range reversal','Vending i intervall')};
  const pct=n=>Number.isFinite(n)?n.toFixed(2)+'%':'—';
  const money=n=>Number.isFinite(n)?'$'+n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
  const stat=(k,v)=>`<div><dt>${esc(k)}</dt><dd>${esc(String(v))}</dd></div>`;
  const field=(name,title,values)=>`<label>${title}<select name="${name}">${Object.entries(values).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>`;
  const num=(name,label,value,min,max)=>`<label>${label}<input name="${name}" type="number" value="${value}" min="${min}" max="${max}" step="1" required></label>`;
  const stockPicker=stockChoices.length>1?`<div class="et-stock-bar" role="group" aria-label="${L('Select stock','Velg aksje')}">${stockChoices.slice(0,8).map(item=>`<button type="button" class="et-chip${item.id===currentInstrument.id?' is-active':''}" data-et-stock="${esc(item.id)}" aria-pressed="${item.id===currentInstrument.id}">${esc(item.symbol)}</button>`).join('')}</div>`:'';
  const start=crypto?`
    <div class="et-flex"><strong>${L('Spot · Paper only','Spot · Kun simulering')}</strong><button type="button" data-et="refresh">${L('Refresh','Oppdater')}</button></div>
    <nav class="et-reports"></nav><section class="et-run" aria-live="polite"></section>
    <form class="et-form">
      <div class="et-fields">${field('pair',L('Pair','Par'),{'BTC-USD':'BTC / USD','ETH-USD':'ETH / USD','SOL-USD':'SOL / USD'})}
        ${field('interval',L('Candles','Intervall'),{'1h':'1h','15m':'15m','5m':'5m'})}
        <button type="submit" class="et-primary">${L('Compare rules','Sammenlign regler')}</button></div>
      <details><summary>${L('Costs and risk limits','Kostnader og risikogrenser')}</summary>
        <div class="et-fields">
          ${num('initialCash',L('Starting USD','Start i USD'),10000,100,1000000)}
          ${num('feeBps',L('Fee per side · bps','Gebyr per side · bp'),60,0,300)}
          ${num('slippageBps',L('Slippage per side · bps','Prisglidning per side · bp'),10,0,300)}
          ${num('riskBps',L('Risk per entry · bps','Risiko per kjøp · bp'),50,1,100)}
          ${num('maxExposurePct',L('Max allocation %','Maks andel %'),25,1,100)}
          ${num('maxDrawdownPct',L('Freeze at drawdown %','Frys ved verdifall %'),10,1,30)}
        </div>
        <p>${L('100 bps = 1%. Illustrative costs. Stops can fill below their trigger.','100 bp = 1 %. Eksempelkostnader. En stopp kan utføres under grensen.')}</p>
      </details>
    </form>`:`
    <form class="et-form et-adviser">
      <div class="et-adviser-top">
        <div class="et-seg" role="group" aria-label="${L('Strategy mode','Strategimodus')}">
          <button type="button" class="et-seg-btn${intraday?' is-active':''}" data-et-mode="intraday" aria-pressed="${intraday}">${L('Day trade','Intradag')}</button>
          <button type="button" class="et-seg-btn${!intraday?' is-active':''}" data-et-mode="stock" aria-pressed="${!intraday}">${L('Swing / Hold','Sving / Behold')}</button>
        </div>
        ${stockPicker}
      </div>
      <div class="et-fields">
        <label class="et-mode-select">${L('Purpose','Formål')}<select name="analysis"><option value="intraday">${L('Day trade','Intradag')}</option><option value="stock">${L('Longer-term buy','Langsiktig kjøp')}</option></select></label>
        <label>${L('Hold duration','Holdetid')}<select name="horizon"></select></label>
        <label>${L('Position · USD','Beløp · USD')}<input name="positionUsd" type="number" inputmode="decimal" min="10" max="1000000" step="0.01" value="${intraday?250:1000}" required></label>
        <button type="submit" class="et-primary">${L('Run 4,096 paths','Kjør 4 096 forløp')}</button>
      </div>
      <div class="et-quick-row">
        <div class="et-horizon-pills" role="group" aria-label="${L('Hold duration','Holdetid')}"></div>
        <div class="et-budget-pills" role="group" aria-label="${L('Position size','Posisjonsstørrelse')}">
          ${[250,1000,5000,10000].map(v=>`<button type="button" class="et-chip" data-et-budget="${v}">$${v.toLocaleString('en-US')}</button>`).join('')}
        </div>
      </div>
      <details class="et-cost">
        <summary>${L('Trading costs','Handelskostnader')} <span></span></summary>
        <div class="et-fields">
          <label>${L('Total buy and sell fees · USD','Samlet kjøps- og salgsgebyr · USD')}<input name="roundTripFeeUsd" type="number" inputmode="decimal" min="0" max="1000" step="0.01" value="2" required></label>
          <label>${L('Slippage per side · bps','Prisglidning per side · bp')}<input name="slippageBps" type="number" inputmode="decimal" min="0" max="200" step="0.1" value="2" required></label>
        </div>
        <small>${L('100 basis points = 1%. Adjust these assumptions for your broker.','100 basispunkter = 1 %. Tilpass kostnadene til megleren din.')}</small>
      </details>
    </form>`;
  showDialog(dialogTitle(),`<div class="engine-tools">${start}<p role="alert" class="et-error"></p><div class="et-result" aria-live="polite"></div>${crypto?'':'<section class="et-watch"></section>'}</div>`);
  const root=dialog.querySelector('.engine-tools'),form=root.querySelector('form'),output=root.querySelector('.et-result');
  const error=root.querySelector('.et-error'),runBox=root.querySelector('.et-run');
  const valid=()=>root.isConnected&&dialog.open&&active();
  let run=null,inputs=null,pendingReview=null,ready=false,busy=false,expiry;
  const runLabels={running:L('Running','Kjører'),stopped:L('Stopped','Stoppet'),access_ended:L('Access ended','Tilgang avsluttet'),
    source_changed:L('Source changed','Kilde endret'),history_gap:L('Missing history','Mangler historikk'),drawdown_limit:L('Drawdown freeze','Frosset ved verdifall')};
  function fills(rows){
    if(!rows?.length)return '';
    return `<details><summary>${L('Recent simulated fills','Siste simulerte handler')} · ${rows.length}</summary>
      <div class="et-scroll"><table><thead><tr><th>${L('Candle opens','Stolpestart')}</th><th>${L('Event','Hendelse')}</th><th>${L('Units','Antall')}</th><th>USD</th><th>${L('Fee','Gebyr')}</th></tr></thead>
      <tbody>${[...rows].reverse().map(f=>`<tr><td>${date(f.barTime)}</td><td>${esc(f.side+' · '+f.reason.replaceAll('_',' '))}</td><td>${f.quantity}</td><td>${money(f.price)}</td><td>${money(f.fee)}</td></tr>`).join('')}</tbody></table></div></details>`;
  }
  function showRun(data){
    if(data.localStudies)root.querySelector('.et-reports').innerHTML=
      '<a href="/.netlify/functions/terminal/local-study/day-trading" target="_blank" rel="noopener">'+L('Day trading','Daghandel')+' ↗</a> · '+
      '<a href="/.netlify/functions/terminal/local-study/daily" target="_blank" rel="noopener">'+L('Daily research','Daglige tester')+' ↗</a> · '+
      '<a href="/.netlify/functions/terminal/local-study/weekly" target="_blank" rel="noopener">'+L('Forecast journal','Prognoselogg')+' ↗</a>';
    run=data.run;ready=true;
    const label=run&&runLabels[run.status];
    runBox.innerHTML=run?`<div class="et-flex"><strong>${esc(run.pair)} · ${esc(run.interval)} · ${strategies[run.strategy]}</strong>
      ${run.status==='running'?`<button type="button" data-et="stop">${L('Stop simulation','Stopp simulering')}</button>`:''}</div>
      <p>${esc(run.source)} · ${label} · ${L('Last processed close','Siste behandlede sluttkurs')} ${date(run.asOf)}</p>
      <dl>${stat(L('Paper equity','Simulert verdi'),money(run.stats.equity))}${stat(L('Return','Avkastning'),pct(run.stats.returnPct))}
      ${stat(L('Closed trades','Lukkede handler'),run.stats.closedTrades)}${stat(L('Units held','Beholdning'),run.stats.openQty)}
      ${stat(L('Stop','Stopp'),money(run.stats.stop))}${stat(L('Fixed target','Fast mål'),money(run.stats.target))}</dl>
      ${run.nextCheck && Date.now()>Date.parse(run.nextCheck)+90000?`<p class="et-warn">${L('A close is overdue. Check worker and feed status.','En sluttkurs er forsinket. Sjekk arbeider og datakilde.')}</p>`:''}
      ${fills(run.fills)}`:L('No paper run yet. Compare strategies to start one.','Ingen aktiv simulering. Sammenlign strategier for å starte.');
    const start=root.querySelector('[data-et=start]');
    if(start)start.hidden=run?.status==='running';
  }
  function showComparison(r){
    const names=[L('Unfiltered','Ufiltrert'),L('After filter','Etter filter'),L('Last 25%','Siste 25 %'),L('2× costs','2× kostnader'),L('Drawdown','Verdifall'),L('Trades','Handler')];
    output.innerHTML=`<div class="et-flex"><h3>${esc(r.pair)} · ${esc(r.interval)}</h3><small>${esc(r.source)} · ${date(r.asOf)}</small></div>
      <p>${date(r.start)} – ${date(r.asOf)} · ${r.bars} ${L('completed test bars','fullførte teststolper')} · ${r.config.feeBps} + ${r.config.slippageBps} ${L('bps per side','bp per side')}</p>
      <div class="et-scroll" tabindex="0"><table><thead><tr><th>${L('Rule','Regel')}</th>${names.map(n=>`<th>${n}</th>`).join('')}</tr></thead>
        <tbody>${r.comparisons.map(c=>`<tr><th>${strategies[c.strategy]}</th><td>${pct(c.unscreened.returnPct)}</td><td><strong>${pct(c.net.returnPct)}</strong></td>
          <td>${pct(c.holdout.returnPct)}</td><td>${pct(c.stressed.returnPct)}</td><td>${pct(c.net.maxDrawdownPct)}</td><td>${c.net.closedTrades}</td></tr>`).join('')}</tbody>
      </table></div>
      <p>${L('Buy and hold, fully invested','Kjøp og behold, fullt investert')} · ${pct(r.buyHoldPct)} · ${L('last 25%','siste 25 %')} ${pct(r.holdoutBuyHoldPct)}</p>
      <p class="et-warn">${!r.comparisons.some(c=>c.holdout.closedTrades)
        ?L('No closed trades in the final quarter.','Ingen lukkede handler i siste del.')
        :!r.comparisons.some(c=>c.net.returnPct>0)
          ?L('No rule had a positive return after costs.','Ingen strategi ga positiv avkastning etter kostnader.')
          :L('Short sample.','Kort historikk.')} ${L('The final 25% starts with cash. No trades means no evidence. Returns include costs.','Siste 25 % starter uten posisjoner. Uten handler kan vi ikke vurdere resultatet. Kostnader er inkludert.')}</p>
      ${r.comparisons.map(c=>`<details><summary>${strategies[c.strategy]} · ${c.net.costSkips} ${L('skipped for cost','hoppet over på grunn av kostnad')}${c.net.halted?' · '+runLabels.drawdown_limit:''}</summary>
        <p>${({trend:L('A pullback recovers the 20-bar mean in a rising trend.','Kursen tar tilbake 20-stolpers snitt i stigende trend.'),breakout:L('Close above the prior 20 highs on at least 1.25× average volume.','Sluttkurs over siste 20 topper med minst 1,25× snittvolum.'),retest:L('After a 20-bar breakout, the first pullback must close back above the gap within six bars. Stop 0.1 ATR below the gap, target twice the entry-to-stop distance. Up to three entries per UTC day.','Etter et brudd over 20 stolper må første tilbakefall stenge over gapet innen seks stolper. Stopp 0,1 ATR under gapet. Målet er to ganger avstanden til stopp. Maks tre kjøp per UTC-døgn.'),reversion:L('A close returns inside the lower two-deviation band in a range.','Kursen vender tilbake over nedre bånd i et sidelengs marked.')})[c.strategy]}</p>
        <dl>${stat(L('Break-even move','Nullpunkt'),pct(c.current.cost.breakEvenPct))}${stat(L('Move scale','Bevegelsesskala'),pct(c.current.cost.scalePct))}
        ${stat(L('Holdout trades','Handler i siste del'),c.holdout.closedTrades)}${stat(L('Fees paid','Betalte gebyrer'),money(c.net.fees))}
        ${stat(L('Mean net per closed trade','Snitt per lukket handel'),money(c.net.avgClosedPnl))}${stat(L('Time exposed','Tid i markedet'),pct(c.net.exposurePct))}</dl>
        ${fills(c.fills)}</details>`).join('')}
      <p>${L('We compare costs with two average true ranges, the distance to the mean for reversals, or the retest target. Actual fills can be worse.','Vi sammenligner kostnader med to ATR, avstanden til snittet ved vending eller målet for retesten. Faktiske priser kan bli dårligere.')}</p>
      <div class="et-fields et-start">${field('strategy',L('Paper rule','Simulert regel'),strategies)}
        <button type="button" data-et="start" ${!ready||run?.status==='running'?'hidden':''}>${L('Start paper run','Start simulering')}</button></div>
      <small>${L('One virtual run at a time. A new run replaces the previous stopped run. The worker processes completed candles only. Stopping freezes the ledger.','Én simulering om gangen. En ny erstatter den forrige stoppede simuleringen. Bare fullførte stolper brukes. Stopp fryser historikken.')}</small>`;
  }
  function chartStats(q){
    if(!q?.count)return '';
    const unit=v=>Number.isFinite(v)?v.toFixed(2):'—';
    return `<details><summary>${L('Chart statistics','Grafanalyse')} · ${q.count} ${L('completed bars','fullførte stolper')}</summary>
      <dl>${stat(L('Trend per bar','Trend per stolpe'),pct(q.slopePct))}${stat('R²',unit(q.rSquared))}
      ${stat(L('Volatility per bar','Volatilitet per stolpe'),pct(q.volatilityPct))}
      ${stat(L('Path efficiency','Bevegelseseffektivitet'),unit(q.efficiency))}
      ${stat(L('Prior low','Forrige bunn'),money(q.priorLow))}${stat(L('Prior high','Forrige topp'),money(q.priorHigh))}
      ${stat(L('Relative volume','Relativt volum'),q.volumeRatio==null?'—':unit(q.volumeRatio)+'×')}</dl>
      <p>${L('R² measures how closely past log prices followed a line. Efficiency compares the net move with all price changes along the way. Neither estimates the odds of a win.','R² beskriver hvor godt en linje passer historiske logpriser. Effektivitet måler nettoendring i forhold til den samlede kursbevegelsen. Ingen av dem viser vinnersjanse.')}</p></details>`;
  }

  const lang=L('en','nb');
  const formatCount=n=>n.toLocaleString(lang==='nb'?'nb-NO':'en-US');
  // Preserve the server's cost threshold even when it falls between cents.
  const precisePrice=v=>'$'+v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:16,useGrouping:false});
  const price=v=>Number.isFinite(v)&&v<1?'$'+v.toFixed(5):money(v);
  const change=n=>Number.isFinite(n)&&n>0?'+'+pct(n):pct(n);
  function quoteTime(value){
    if(!Number.isFinite(Date.parse(value)))return '—';
    return new Date(value).toLocaleString(lang==='nb'?'nb-NO':'en-US',{
      day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',timeZoneName:'short'
    });
  }
  function tradeWindow(endpoint){
    const start=Date.parse(endpoint?.startAt),end=Date.parse(endpoint?.endAt);
    if(!(start<end))return '';
    const clock=new Intl.DateTimeFormat(lang==='nb'?'nb-NO':'en-US',{
      day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZoneName:'short'
    });
    return `<small>${L('Simulated buy → sale','Simulert kjøp → salg')} · ${esc(clock.formatRange(start,end))}</small>`;
  }
  const defaultPrompts=()=>({
    intraday:L(`Is ${currentInstrument?.symbol} worth watching for a day trade? Weigh price, volume, news, sentiment and trading costs. What would rule it out today?`,
      `Er ${currentInstrument?.symbol} verdt å følge for en daghandel? Vurder kurs, volum, nyheter, stemning og handelskostnader. Hva taler imot i dag?`),
    stock:L(`What supports or weakens the case for holding ${currentInstrument?.symbol} longer? Check the chart, news, earnings, reported fund positions and sentiment. What should I verify first?`,
      `Hva taler for og imot å eie ${currentInstrument?.symbol} over tid? Se på kursen, nyheter, resultater, fondsbeholdninger og stemning. Hva bør jeg sjekke først?`)
  });
  let prompts=defaultPrompts();
  function scenarios(s,budget){
    if(!s || !s.count || ![s.p10,s.p50,s.p90,s.positivePct].every(Number.isFinite))return `<small>${L('Scenarios need usable price history and enough time left in the selected window.','Scenarioer krever gyldig kurshistorikk og nok tid igjen i den valgte perioden.')}</small>`;
    const net=v=>Number.isFinite(budget)&&Number.isFinite(v)
      ? change(v)+' · '+(v<0?'−':v>0?'+':'')+money(Math.abs(v)*budget/100):change(v);
    const min=Math.min(s.p10,0),span=Math.max(s.p90,0)-min;
    const x=v=>span?2+96*(v-min)/span:50;
    const band=(start,end,color)=>end<=start?'':`<rect x="${x(start)}" y="7" width="${x(end)-x(start)}" height="6" fill="var(--app-${color})"/>`;
    const count=Number.isInteger(s.positiveCount)?s.positiveCount:Math.round(s.positivePct*s.count/100);
    const positive=2*count>s.count?L('Most paths gained after costs','Flertallet endte i pluss etter kostnader'):
      2*count===s.count?L('Half gained after costs','Halvparten endte i pluss etter kostnader'):L('Fewer than half gained after costs','Under halvparten endte i pluss etter kostnader');
    const e=s.endpoint;
    const withPrices=e&&[e.entryPrice,e.breakEvenPrice,e.p10,e.p50,e.p90].every(Number.isFinite);
    const mark=(label,v,exit)=>`<span>${label}<b>${withPrices?price(exit):change(v)}</b>${withPrices?change(v):''}</span>`;
    return `<section class="et-scenarios">
      <div class="et-flex"><h3>${withPrices?L('Simulated sale prices','Simulerte salgskurser'):L('Conditional scenarios','Betingede scenarioer')}</h3><small>${esc(s.horizonLabel)} · ${formatCount(s.count)} ${L('paths','forløp')}</small></div>
      ${withPrices?`<small>${L('Entry','Kjøpskurs')} ${precisePrice(e.entryPrice)} · ${L('Break-even','Nullpunkt')} ${precisePrice(e.breakEvenPrice)} · ${L('Returns after costs','Avkastning etter kostnader')}</small>`:''}
      <div class="et-ruler">${mark('P10',s.p10,e?.p10)}${mark(L('Median','Median'),s.p50,e?.p50)}${mark('P90',s.p90,e?.p90)}</div>
      <svg aria-hidden="true" viewBox="0 0 100 20" preserveAspectRatio="none" width="100%" height="20">
        <rect x="2" y="9" width="96" height="2" fill="var(--app-border-strong)"/>
        ${band(s.p10,Math.min(0,s.p90),'negative')}${band(Math.max(0,s.p10),s.p90,'positive')}
        <path d="M ${x(0)},2 v16" stroke="var(--app-muted)" stroke-dasharray="2 2" vector-effect="non-scaling-stroke"/>
        <path d="M ${x(s.p50)},2 v16" stroke="var(--app-text)" stroke-width="2.5" vector-effect="non-scaling-stroke"/>
      </svg>
      ${Number.isInteger(e?.aboveEntryCount)?`<div class="et-flex"><span>${L('Price above entry','Kurs over kjøpskurs')}</span><span>${formatCount(e.aboveEntryCount)} / ${formatCount(s.count)} · ${pct(100*e.aboveEntryCount/s.count)}</span></div>`:''}
      <div class="et-flex"><strong>${positive}</strong><span>${formatCount(count)} / ${formatCount(s.count)} · ${pct(s.positivePct)}</span></div>
      ${s.thinHistory?`<small class="et-warn">${L('Limited history for this window. Treat the range with extra caution.','Kort historikk for denne perioden. Vær ekstra forsiktig med å tolke intervallet.')}</small>`:''}
      <small>${L('Each scenario has equal weight. The share of profitable paths does not measure your chance of a profit.','Hvert scenario teller like mye. Andelen lønnsomme forløp viser ikke sannsynligheten for gevinst.')}</small>
      <details><summary>${L('Path groups and downside risk','Scenariogrupper og tapsrisiko')}</summary>
        <p>${esc(String(s.sampleBars))} ${L('completed bars. The band covers the middle 80% of net returns. Solid line shows the median, dashed line marks zero.','fullførte stolper. Båndet viser de midterste 80 % av nettoavkastningene. Heltrukken linje viser medianen, stiplet linje markerer null.')}</p>
        <p>${L('The stress test doubles both fees and slippage on the same paths.','Stresstesten dobler både gebyrene og prisglidningen i de samme forløpene.')}</p>
        <dl>${stat(L('Mean net return','Snitt etter kostnader'),net(s.meanPct))}
          ${stat(L('Average of worst 10%','Snitt av de svakeste 10 %'),net(s.worstDecilePct))}
          ${Number.isFinite(s.stressMeanPct)?stat(L('Stress test · mean','Stresstest · snitt'),net(s.stressMeanPct)):''}
          ${stat(L('Stress test · median','Stresstest · median'),change(s.stressMedianPct))}
          ${stat(L('Stress test · positive paths','Stresstest · positive forløp'),pct(s.stressPositivePct))}</dl>
        <div class="et-scroll" tabindex="0"><table><thead><tr><th>${L('Scenario','Scenario')}</th><th>${L('Net median','Nettomedian')}</th><th>${L('Positive paths','Positive forløp')}</th></tr></thead>
        <tbody>${s.cases.map(c=>`<tr><th scope="row">${esc(c.label)}</th><td>${change(c.medianPct)}</td><td>${pct(c.positivePct)}</td></tr>`).join('')}</tbody></table></div>
      </details></section>`;
  }
  function thetaAuditPanel(theta){
    if(!theta||!theta.tripleBarrier)return '';
    const tb=theta.tripleBarrier,opt=theta.optimalBracket?.best,gb=theta.garchBaselineBand;
    const surePct=Math.round((theta.sureness||0.5)*100);
    const dirLabel=theta.direction==='long'?L('Upside Tilt','Oppgangstilt'):theta.direction==='short'?L('Downside Tilt','Nedgangstilt'):L('Balanced','Balansert');
    const fillRows=(theta.limitFillGrid||[]).filter(g=>[-1,-0.5,0.5,1].includes(g.sigmaOffset));
    const oddsText=tb.trueOddsRatio!=null?`${tb.trueOddsRatio}:1`:L('Stop dominant','Stopp dominerer');
    return `<section class="et-scenarios et-theta-card">
      <div class="et-flex">
        <h3>${L('Theta First-Passage & Stop-Hunt Audit','Theta førstetreff- og stoppjakt-analyse')}</h3>
        <span class="et-theta-pill${tb.noiseStopTrap?' is-trap':''}">${tb.noiseStopTrap?L('Stop-Hunt Trap Detected','Stoppjakt-felle oppdaget'):`θ ${surePct}% ${esc(dirLabel)}`}</span>
      </div>
      <small>${L('State-conditioned autoregressive density pθ(xₜ₊₁|x₁:ₜ) ·','Tilstandsbetinget tetthet pθ(xₜ₊₁|x₁:ₜ) ·')} ${formatCount(theta.numPaths)} ${L('futures','utfallsbaner')} · ${L('GARCH 90% cone','GARCH 90 %-kjegle')} ${gb?pct(gb.widthPct):'—'}</small>
      <div class="et-theta-grid">
        <div><small>${L('Stop Hit First','Stopp truffet først')}</small><strong class="number negative">${pct(tb.pStopFirst*100)}</strong><span>${formatCount(tb.hitStopFirst)} / ${formatCount(tb.totalPaths)}</span></div>
        <div><small>${L('Target Hit First','Mål truffet først')}</small><strong class="number positive">${pct(tb.pTargetFirst*100)}</strong><span>${formatCount(tb.hitTargetFirst)} / ${formatCount(tb.totalPaths)}</span></div>
        <div><small>${L('Nominal vs True Odds','Nominell vs reell odds')}</small><strong class="number${tb.noiseStopTrap?' negative':''}">1:${tb.nominalRiskReward} → ${esc(oddsText)}</strong><span>${tb.noiseStopTrap?L('Stop sits inside noise','Stopp ligger i støy'):L('Clears intrabar noise','Klarer støykonus')}</span></div>
        ${opt?`<div><small>${L('Optimal Noise-Cleared Bracket','Optimal stopp / mål')}</small><strong class="number">${pct(opt.stopLossPct)} SL · ${pct(opt.takeProfitPct)} TP</strong><span>${L('Maker EV','Maker EV')} ${change(opt.netEvMakerPct)} · ${L('Taker','Taker')} ${change(opt.netEvTakerPct)}</span></div>`:''}
      </div>
      ${fillRows.length?`<div class="et-fill-strip"><span>${L('Limit-Order Fill Odds','Limitordre-fyllsjanse')}</span><div class="et-fill-pills">${fillRows.map(g=>`<span class="number"><b>${g.sigmaOffset>0?'+':''}${g.sigmaOffset}σ</b> ${Math.round((g.horizonFillProb||0)*100)}%</span>`).join('')}</div></div>`:''}
    </section>`;
  }
  function forecastLearning({learning:l,scenarios:s,demo}){
    if(!l)return '';
    if(demo||l.status==='demo')return `<small>${L('Simulated prices are excluded from learning.','Simulerte kurser brukes ikke til læring.')}</small>`;
    if(!['collecting','active'].includes(l.status))return `<small>${L('Forecast history is unavailable.','Prognosehistorikken er utilgjengelig.')}</small>`;
    const count=n=>Number.isSafeInteger(n)&&n>=0?formatCount(n):'—';
    const scoring=l.scoring==='next-bar'?L('Checked against the first five-minute close at or after the target time.','Sjekkes mot første avsluttede femminutterskurs ved eller etter valgt tidspunkt.'):
      l.scoring==='close'?L('Checked against the regular session close.','Sjekkes mot sluttkursen ved ordinær børsslutt.'):
      l.scoring==='sessions'?L('Checked against the adjusted close after the selected sessions.','Sjekkes mot justert sluttkurs etter valgt antall børsdager.'):'';
    const blend=Number.isFinite(l.weight)&&l.weight>=0&&l.weight<=1?
      pct(100*l.weight)+L(' scenario median',' scenariomedian')+' · '+pct(100*(1-l.weight))+L(' entry price.',' kjøpskurs.'):'';
    const errors=[[L('Adaptive','Tilpasset'),l.adaptiveErrorPct],[L('Scenario median','Scenariomedian'),l.rawErrorPct],[L('Unchanged price','Uendret kurs'),l.flatErrorPct]]
      .filter(([,value])=>Number.isFinite(value)).map(([label,value])=>`<span>${label}<b>${pct(value)}</b></span>`).join('');
    return `<section class="et-scenarios">
      <div class="et-flex"><h3>${l.status==='active'?L('Adaptive estimate','Tilpasset anslag'):L('Collecting outcomes','Samler inn resultater')} · ${price(l.estimatePrice)}</h3>
        <small>${L('Scenario median','Scenariomedian')} ${price(s?.endpoint?.p50)}</small></div>
      <small>${count(l.settled)} ${L('checked','kontrollert')} · ${count(l.pending)} ${L('pending','venter')} · ${count(l.newlySettled)} ${L('added this check','lagt til nå')}</small>
      <small>${blend} ${L('The simulated paths stay unchanged.','De simulerte forløpene er uendret.')}</small>
      ${l.settled>0&&errors?`<div class="et-cost-line"><strong>${L('Past price error','Tidligere kursavvik')}</strong>${errors}</div>`:''}
      <small>${scoring} ${l.settled?L('Based on up to 128 completed forecasts for this stock and window.','Basert på opptil 128 fullførte prognoser for denne aksjen og perioden.'):
        L('Starts at the entry price. The next eligible check after the exit updates this estimate.','Starter på kjøpskursen. Neste gyldige sjekk etter salgstidspunktet oppdaterer anslaget.')}</small>
    </section>`;
  }
  function stockQuestion(a,answer){
    const canAsk=a.status==='observed'&&a.canExplain&&!a.advisor?.demo;
    const help=canAsk?L('Reruns the selected window and asks AI to weigh the evidence. Uses 1 advanced request.','Simulerer valgt periode på nytt og ber KI vurdere grunnlaget. Bruker 1 avansert forespørsel.'):
      a.status==='blocked'?L('AI needs a current reading. Check again when the data is available.','KI trenger en gyldig analyse. Sjekk igjen når dataene er tilgjengelige.'):
      a.advisor?.demo?L('Preview runs the rules only. AI is off.','Forhåndsvisningen bruker kun regler. KI er av.'):
      !a.advisor?.scenarios?L('AI review requires a complete scenario check.','KI-vurdering krever en fullført scenariosjekk.'):
      L('Rule-based analysis only. AI requires an enabled model and permission to use this data.','Kun regelbasert analyse. KI krever aktiv modell og tilgang til å bruke disse dataene.');
    return `<section class="et-question">
      ${answer?`<div class="et-answer"><h3>${L('AI review','KI-vurdering')}</h3><p>${esc(answer.text)}</p><small>${esc(answer.uncertainty||'')}</small></div>`:''}
      <label for="et-question">${L('Your question','Spørsmålet ditt')}</label>
      <textarea id="et-question" name="question" rows="2" minlength="3" maxlength="1800" required ${canAsk?'':'disabled'}>${esc(prompts[a.analysis])}</textarea>
      <div class="et-flex"><small>${help}</small><button type="button" data-et="explain" ${canAsk?'':'disabled'}>${L('Ask AI','Spør KI')}</button></div>
    </section>`;
  }
  function clearReading(){
    clearTimeout(expiry);
    output.replaceChildren();
    if(!crypto)root.querySelector('.et-watch').replaceChildren();
  }
  function expire(){
    clearReading();
    inputs=null;
    // The visible quote and the new server-side assessment expire independently.
    if(pendingReview){
      output.textContent=L('Checking a fresh quote…','Sjekker oppdatert kurs…');
      return;
    }
    error.textContent=errorText({code:'AI_ANALYSIS_EXPIRED'});
  }
  let expiresAt=Infinity;
  function showStock(a,answer){
    if(!inputs||a?.instrumentId!==currentInstrument.id||a?.symbol!==currentInstrument.symbol||a.analysis!==inputs.analysis||
      a.advisor?.horizon&&a.advisor.horizon!==inputs.horizon)return expire();
    clearTimeout(expiry);
    a=localizeStock(a,L);
    const intraday=a.analysis==='intraday',observed=a.status==='observed',d=a.advisor;
    expiresAt=Infinity;
    if(intraday&&observed){
      expiresAt=Math.min(Date.parse(a.asOf)+30_000,Date.parse(a.barAsOf)+300_000,
        Date.parse(a.session?.closesAt)-900_000,d?.benchmark?Date.parse(d.benchmark.asOf)+30_000:Infinity);
      if(!(expiresAt>Date.now()))return expire();
      expiry=setTimeout(()=>{if(valid())expire();},expiresAt-Date.now());
    }
    const closed=intraday&&!a.session?.open&&a.session?.nextOpen;
    const labels={watch:L('Watch','Følg med'),wait:L('Wait','Avvent'),avoid:L('Avoid','Stå over'),unavailable:L('Unavailable','Utilgjengelig')};
    const verdict=observed&&Object.hasOwn(labels,d?.verdict)?d.verdict:'unavailable';
    const heading=closed?L('Market closed','Børsen er stengt'):d?labels[verdict]:observed?a.regime:labels.unavailable;
    const list=(title,items)=>items?.length?`<section><h4>${title}</h4><ul>${items.map(e=>`<li>${esc(e)}</li>`).join('')}</ul></section>`:'';
    const b=d?.benchmark;
    const stamp=a.asOf?quoteTime(a.asOf):'';
    output.innerHTML=`<section class="et-verdict" data-view="${verdict}">
      <div class="et-flex"><div class="et-verdict-head"><span class="et-verdict-pill">${esc(heading)}</span><h3>${esc(currentInstrument.symbol)} · ${esc(intraday?L('Day trade','Intradag'):L('Swing / Hold','Sving / Behold'))}</h3></div><small>${d?.demo?L('Preview · ','Forhåndsvisning · '):''}${L('Nortivo Engine · 4,096 paths','Nortivos motor · 4 096 forløp')}</small></div>
      <p>${esc(observed&&d?.headline||a.summary)}</p>
      ${closed?`<strong>${L('Next regular open','Neste ordinære åpning')} · ${quoteTime(a.session.nextOpen)}</strong>`:''}
      ${stamp?`<small>${esc(intraday?L('Quote','Kurs'):L('Adjusted close','Justert sluttkurs'))} ${money(a.price)} · ${esc(a.source||'')} · ${stamp}</small>`:''}
      ${intraday&&observed?tradeWindow(d?.scenarios?.endpoint):''}
      ${d&&observed?`<div class="et-cost-line"><span>${L('Estimated costs','Anslåtte kostnader')} <b>${money(d.costUsd)}</b></span><span>${L('Move to break even','Nødvendig kursøkning')} <b>${pct(d.breakEvenPct)}</b></span></div>`:''}
      </section>
      <div class="et-board">
        <div class="et-board-main">
          ${d&&observed?scenarios(d.scenarios,d.positionUsd):''}
          ${d&&observed?thetaAuditPanel(d.theta):''}
          ${d&&observed?forecastLearning(d):''}
          ${b?`<section class="et-index"><div class="et-flex"><strong>${esc(a.symbol)} ${change(b.stockChangePct)} · ${esc(b.symbol)} ${change(b.changePct)}</strong>
              <span>${L('Difference','Forskjell')} ${Number.isFinite(b.relativePct)?b.relativePct.toFixed(2)+' '+L('pp','prosentpoeng'):'—'}</span></div>
              <small>${L('Benchmark','Referanse')} · ${quoteTime(b.asOf)}</small></section>`:''}
        </div>
        <div class="et-board-side">
          ${d&&observed?`<div class="et-rationale">${list(L('Why','Grunnlag'),d.why)}${list(L('What could go wrong','Risiko'),d.risks)}${list(L('Check next','Sjekk videre'),d.next)}</div>`:''}
          ${stockQuestion(a,answer)}
        </div>
      </div>
      ${observed?researchRows(d,{L,esc,date:quoteTime}):''}
      ${observed?`<details><summary>${L('Price levels and evidence','Kursnivåer og grunnlag')} · ${esc(a.regime)}</summary>
        <p>${esc(a.summary)}</p>
        <small>${esc(a.coverage||'')} · ${quoteTime(a.barAsOf)}</small>
        <dl>${[...(d?.levels||[]),...a.metrics].map(m=>stat(m.label,m.value)).join('')}</dl>
        ${list(L('Chart evidence','Grafgrunnlag'),a.evidence)}
        ${list(L('What could change the read','Hva kan endre vurderingen'),a.counterevidence)}
      </details>${chartStats(a.chart)}`:''}
      <small>${L('Research only. No orders are placed.','Kun analyse. Ingen ordre opprettes.')}</small>`;
    renderWatch({root,instrument:currentInstrument,L,esc,date:quoteTime},d?.watch);
  }
  async function runAction(action){
    if(!valid()||busy||action==='check'&&!form.reportValidity())return;
    const prompt=output.querySelector('#et-question');
    if(action==='explain'){
      if(!inputs||!prompt||prompt.disabled)return;
      if(Date.now()>=expiresAt)return expire();
      if(prompt.value.trim().length<3)prompt.setCustomValidity(L('Enter at least three characters.','Skriv minst tre tegn.'));
      else if(windowConflict(prompt.value,inputs.horizon)){
        prompt.setCustomValidity(L('Match the time in your question to the simulated sale above.','Velg et simulert salgstidspunkt som passer med spørsmålet ditt.'));
        prompt.reportValidity();
        return;
      }
      if(!prompt.reportValidity())return;
      prompts[inputs.analysis]=prompt.value;
    }
    busy=true;error.textContent='';
    root.setAttribute('aria-busy','true');
    const controls=root.querySelectorAll('button:enabled,input:enabled,select:enabled,textarea:enabled');
    for(const b of controls)b.disabled=true;
    if(action==='explain')output.querySelector('[data-et="explain"]').textContent=L('Reviewing…','Vurderer…');
    try{
      if(action==='refresh'){
        const data=await api('product-crypto');
        if(valid())showRun(data);
      }else if(action==='start'||action==='stop'){
        const body=action==='start'?{...inputs,strategy:output.querySelector('select').value,paperOnly:true}:{};
        const data=await post('product-crypto',{...body,operation:action,runId:run?.id??null});
        if(valid())showRun(data);
      }else if(action==='explain'){
        const request=pendingReview=inputs;
        const answer=await post('product-ai',{...request,kind:'advanced',question:prompt.value.trim()});
        if(valid()){
          usageChanged();
          if(pendingReview===request){
            pendingReview=null;
            inputs=request;
            showStock(answer.analysis,answer);
          }
        }
      }else{
        clearReading();
        output.textContent=L('Checking completed candles…','Sjekker fullførte stolper…');
        const values=Object.fromEntries([...form.elements].filter(el=>el.name).map(el=>[el.name,el.value]));
        if(crypto){
          const {pair,interval,...fields}=values;
          inputs={pair,interval,config:Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,Number(v)]))};
          const result=await post('product-crypto',{operation:'backtest',...inputs});
          if(valid())showComparison(result);
        }else{
          inputs={instrumentId:currentInstrument.id,analysis:values.analysis,horizon:values.horizon,advisor:true,lang,
            positionUsd:Number(values.positionUsd),roundTripFeeUsd:Number(values.roundTripFeeUsd),slippageBps:Number(values.slippageBps)};
          const result=await post('product-stock-analysis',inputs);
          if(valid())showStock(result);
        }
      }
    }catch(e){
      if(!valid())return;
      if(action==='check'||e.code==='AI_ANALYSIS_EXPIRED'||pendingReview&&!inputs)clearReading();
      error.textContent=errorText(e);
    }finally{
      busy=false;
      pendingReview=null;
      root.removeAttribute('aria-busy');
      for(const b of controls)b.disabled=false;
      const button=action==='explain'&&output.querySelector('[data-et="explain"]');
      if(button)button.textContent=L('Ask AI','Spør KI');
    }
  }

  dialog.addEventListener('close',()=>clearTimeout(expiry),{once:true});
  form.addEventListener('input',()=>{clearReading();inputs=pendingReview=null;error.textContent='';});
  form.addEventListener('invalid',e=>{const section=e.target.closest('details');if(section)section.open=true;},true);
  form.addEventListener('submit',e=>{e.preventDefault();void runAction('check');});
  root.addEventListener('click',e=>{
    const modeBtn=e.target?.closest?.('[data-et-mode]');
    if(modeBtn&&!crypto&&!busy){
      const next=modeBtn.dataset.etMode;
      if(['intraday','stock'].includes(next)&&form.elements.analysis.value!==next){
        form.elements.analysis.value=next;
        form.elements.analysis.dispatchEvent(new Event('change'));
      }
      return;
    }
    const horizonBtn=e.target?.closest?.('[data-et-horizon]');
    if(horizonBtn&&!crypto&&!busy){
      const next=horizonBtn.dataset.etHorizon;
      if(next&&form.elements.horizon.value!==next){
        form.elements.horizon.value=next;
        form.elements.horizon.dispatchEvent(new Event('change'));
      }
      return;
    }
    const budgetBtn=e.target?.closest?.('[data-et-budget]');
    if(budgetBtn&&!crypto&&!busy){
      const val=budgetBtn.dataset.etBudget;
      if(val){
        form.elements.positionUsd.value=val;
        form.elements.positionUsd.dispatchEvent(new Event('input',{bubbles:true}));
        void runAction('check');
      }
      return;
    }
    const stockBtn=e.target?.closest?.('[data-et-stock]');
    if(stockBtn&&!crypto&&!busy){
      const chosen=stockChoices.find(item=>item.id===stockBtn.dataset.etStock);
      if(chosen&&chosen.id!==currentInstrument.id){
        currentInstrument=chosen;
        prompts=defaultPrompts();
        const heading=dialog.querySelector?.('#product-dialog-title');
        if(heading)heading.textContent=dialogTitleText();
        for(const chip of root.querySelectorAll?.('[data-et-stock]')||[]){
          const on=chip.dataset.etStock===chosen.id;
          chip.classList?.toggle('is-active',on);
          chip.setAttribute?.('aria-pressed',String(on));
        }
        onSelectInstrument?.(chosen);
        void runAction('check');
      }
      return;
    }
    const button=e.target.closest('[data-et]');
    if(button)void runAction(button.dataset.et);
  });
  if(!crypto){
    const {analysis,horizon,positionUsd,roundTripFeeUsd,slippageBps}=form.elements;
    const preferences={intraday:{amount:'250',window:'close'},stock:{amount:'1000',window:'20d'}};
    const windows={intraday:{close:L('At close','Ved børsslutt'),'30m':L('In 30 min','Om 30 min'),'60m':L('In 60 min','Om 60 min')},stock:{'5d':L('In 5 sessions','Om 5 børsdager'),'20d':L('In 20 sessions','Om 20 børsdager')}};
    function syncPills(){
      const mode=analysis.value;
      for(const btn of root.querySelectorAll?.('[data-et-mode]')||[]){
        const on=btn.dataset.etMode===mode;
        btn.classList?.toggle('is-active',on);
        btn.setAttribute?.('aria-pressed',String(on));
      }
      const box=root.querySelector?.('.et-horizon-pills');
      if(box){
        box.innerHTML=Object.entries(windows[mode]||{}).map(([id,label])=>`<button type="button" class="et-chip${horizon.value===id?' is-active':''}" data-et-horizon="${id}" aria-pressed="${horizon.value===id}">${esc(label)}</button>`).join('');
      }
      for(const btn of root.querySelectorAll?.('[data-et-budget]')||[]){
        const on=Number(btn.dataset.etBudget)===Number(positionUsd.value);
        btn.classList?.toggle('is-active',on);
      }
    }
    function updateCosts(){
      const fee=roundTripFeeUsd.valueAsNumber,amount=positionUsd.valueAsNumber,slip=slippageBps.valueAsNumber;
      roundTripFeeUsd.setCustomValidity(2*fee>=amount?L('The amount must exceed twice the fees for the stress test.','Beløpet må overstige det dobbelte av gebyrene i stresstesten.'):'');
      form.querySelector('.et-cost summary span').textContent=money(fee)+' + '+(Number.isFinite(slip)?slip:'—')+L(' bps per side',' bp per side');
      syncPills();
    }
    function setMode(){
      const mode=analysis.value;
      positionUsd.value=preferences[mode].amount;
      horizon.replaceChildren(...Object.entries(windows[mode]).map(([id,label])=>new Option(label,id)));
      horizon.value=preferences[mode].window;
      updateCosts();
    }
    analysis.value=intraday?'intraday':'stock';
    setMode();
    form.addEventListener('input',e=>{
      if(e.target===positionUsd)preferences[analysis.value].amount=positionUsd.value;
      updateCosts();
    });
    output.addEventListener('input',e=>{
      if(e.target.name==='question'){
        prompts[analysis.value]=e.target.value;
        e.target.setCustomValidity('');
      }
    });
    analysis.addEventListener('change',()=>{setMode();void runAction('check');});
    horizon.addEventListener('change',()=>{preferences[analysis.value].window=horizon.value;syncPills();void runAction('check');});
  }
  void runAction(crypto?'refresh':'check');
}
