// Display only the sources returned with this assessment. Never post article text from the browser.
export function renderWatch({root,instrument,L,esc,date},snapshot){
  const target=root.querySelector('.et-watch');
  const states={demo:L('Not connected in preview','Ikke koblet til lokalt'),checked:L('Checked','Sjekket'),unavailable:L('Unavailable','Utilgjengelig'),restricted:L('No permission','Mangler tilgang'),
    disabled:L('Off','Av'),rate_limited:L('Rate limited','Forespørselsgrense nådd'),stale:L('Out of date','Utdatert'),unsupported:L('No coverage','Ingen dekning')};
  const labels={'Revenue YoY':'Omsetning per år','Net income YoY':'Årsresultat per år','Operating margin':'Driftsmargin',
    'Margin change YoY':'Endring i margin','Shares':'Aksjer','Units':'Andeler','Shares QoQ':'Endring i antall','Units QoQ':'Endring i antall','Reported value':'Rapportert verdi'};
  const link=(title,url)=>typeof url==='string'&&url.startsWith('https://')
    ?'<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(title)+' ↗</a>':esc(title);
  const disclosure=x=>x?`<details><summary>${esc(x.source)} · ${esc(x.period)}</summary>
      <dl>${x.metrics.map(m=>'<div><dt>'+esc(L(m.label,labels[m.label]||m.label))+'</dt><dd>'+esc(m.value)+'</dd></div>').join('')}</dl>
      <p>${esc(L(x.note,x.source.includes('13F')?'Én forvalters rapporterte beholdning ved kvartalsslutt. Dagens posisjon kan avvike.':'Tall for begge år kommer fra samme årsrapport.'))}</p>
      <small>${link(L('SEC filing','SEC-rapport'),x.url)} · ${L('Admitted after','Tilgjengelig etter')} ${date(x.availableAt)}</small></details>`:'';
  function feed(title,x){
    if(!x || !Array.isArray(x.items))return '';
    return `<details><summary>${esc(title)} · ${x.status==='checked'?x.items.length:esc(states[x.status]||'—')}</summary>
      ${x.asOf?'<small>'+date(x.asOf)+'</small>':''}
      ${x.items.map(i=>`<p>${i.recentFlag||i.near?'● ':''}${link(i.title,i.url)}<br>
        <small>${esc(i.source||x.source)} · ${date(i.time||i.publishedAt)}
        ${i.estimated?L(' · time estimated',' · anslått tidspunkt'):''}
        ${i.actual!=null?esc(L(' · Actual ',' · Faktisk ')+i.actual+(i.consensus!=null?L(' vs ',' mot ')+i.consensus:'')):''}</small></p>`).join('')}
    </details>`;
  }
  if (!snapshot || snapshot.symbol !== instrument.symbol) {
    target.replaceChildren();
    return;
  }
  const d={...snapshot,flags:snapshot.flags||[],world:snapshot.world||[]};
  const flags={headline:L('Check a recent company headline','Sjekk siste selskapsnytt'),filing:L('New filing in the last 24 hours','Ny rapport siste døgn'),
      macro:L('Major US release close to this time','Viktig amerikansk nøkkeltall nær dette tidspunktet'),partial:L('Some feeds are unavailable','Enkelte kilder er utilgjengelige')};
  const opened=[...target.querySelectorAll('details')].map((e,i)=>e.open?i:-1);
  target.innerHTML=`<div class="et-flex"><h3>${L('Market watch','Markedsoversikt')}</h3><small>${date(d.asOf)}</small></div>
      ${d.flags.map(f=>'<p class="et-warn">'+esc(flags[f])+'</p>').join('')}
      ${disclosure(d.filing)}${d.managers? '':disclosure(d.holdings)}
      ${!d.filing||!(d.managers?.length||d.holdings)?'<small>'+L('SEC snapshot coverage is limited. Missing positions are unknown.','Begrenset SEC-dekning. Manglende posisjoner er ukjente.')+'</small>':''}
      ${feed(d.disclosures?.source||"SEC",d.disclosures)}
      ${feed(d.press?.source||L('Company newsroom','Selskapets nyheter'),d.press)}
      ${feed('Finnhub · '+d.symbol,d.headlines)}${feed(L('US economic events','Amerikanske nøkkeltall'),d.calendar)}
      ${d.world.length?`<details><summary>${L('Central banks','Sentralbanker')} · ${d.world.filter(x=>x.status==='checked').length}/${d.world.length}</summary>
      ${d.world.map(x=>feed(x.source,x)).join('')}</details>`:''}
      <small>${L('Sources reflect the last check. Refresh for new headlines and releases. No alerts can also mean missing coverage.','Kildene viser siste sjekk. Oppdater for å få nye meldinger. Manglende varsler kan skyldes manglende dekning.')}</small>`;
  [...target.querySelectorAll('details')].forEach((e,i)=>e.open=opened.includes(i));
}

// Each source carries its own time basis. The scorecard never equates
// a holdings report date, a fetch time and a trading signal.
export function researchRows(d,{L,esc,date}){
  const rows=d?.context?.rows;
  if(!Array.isArray(rows)||rows.length===0)return '';
  const watch=d.watch||{}, links=(text,url)=>{
    try{
      const link=new URL(url);
      if(link.protocol==='https:'&&!link.username&&!link.password)
        return '<a href="'+esc(link.href)+'" target="_blank" rel="noopener noreferrer">'+esc(text)+' ↗</a>';
    }catch{}
    return esc(text);
  };
  const opinions=watch.opinions||{};
  const labels={checked:L('Checked','Sjekket'),demo:L('Off in preview','Av i forhåndsvisningen'),
    restricted:L('Permission required','Krever tillatelse'),unavailable:L('Unavailable','Utilgjengelig'),
    stale:L('Out of date','Utdatert'),rate_limited:L('Rate limited','Forespørselsgrense nådd'),
    disabled:L('Not connected','Ikke tilkoblet')};
  const int=n=>n.toLocaleString(L('en-US','nb-NO'));
  function sources(key){
    if(key==='company'&&watch.company?.url){
      const c=watch.company;
      return '<small>'+links(c.source,c.url)+' · '+L('Available after ','Tilgjengelig etter ')+esc(date(c.availableAt))+'</small>';
    }
    if(key==='managers'&&watch.managers?.length)return '<ul class="et-funds">'+watch.managers.map(f=>{
      const delta=Number.isFinite(f.changePct)?(f.changePct>0?'+':'')+f.changePct.toFixed(1)+'%':'—';
      return '<li><span>'+links(f.manager,f.url)+'<small>'+esc(f.period)+' · '+L('Available after ','Tilgjengelig etter ')+esc(date(f.availableAt))+
        '</small></span><b>'+int(f.shares)+'</b><span>'+delta+'</span></li>';
    }).join('')+'</ul><small>'+L('Quarterly counts can also change after a stock split. Missing positions are unknown.','Aksjesplitt kan påvirke antallet. Manglende beholdninger er ukjente.')+'</small>';
    if(key==='news'){
      const rows=[...(watch.press?.items||[]),...(watch.headlines?.items||[])];
      return rows.length?'<ul>'+rows.slice(0,10).map(h=>'<li>'+links(h.title,h.url)+'<small>'+esc(h.source)+' · '+esc(date(h.publishedAt))+'</small></li>').join('')+'</ul>':'';
    }
    const feed=opinions[key];
    if(feed)return '<small>'+esc(labels[feed.status]||'—')+(feed.asOf?' · '+L('Retrieved ','Hentet ')+esc(date(feed.asOf)):'')+'</small>';
    return '';
  }
  const count=rows.filter(r=>r.tone!=='missing').length;
  return '<section class="et-context"><div class="et-flex"><h3>'+L('Research evidence','Analysegrunnlag')+
    '</h3><small>'+count+' / '+rows.length+' '+L('available','tilgjengelig')+'</small></div>'+
    rows.map(row=>'<details><summary><span>'+esc(row.label)+'</span><span class="et-readout et-'+
      (['caution','missing','support'].includes(row.tone)?row.tone:'neutral')+'">'+esc(row.summary)+
      '</span></summary><p>'+esc(row.detail)+'</p>'+sources(row.id)+'</details>').join('')+'</section>';
}
