import { datasetSymbol } from '../korvnt-dataset-symbols.mjs';

const up = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M3 13 13 3M3 3h10v10"/></svg>';
export function overview(t, hub, assets, arrow) {
  return `<section class="ks-hero" id="overview" aria-labelledby="hero-title">
    <canvas class="ks-spindrift" data-korvnt-particles="landscape" aria-hidden="true"></canvas>
    <div class="ks-wrap ks-mainstage">
      <div class="ks-hero-inner">
        <h1 id="hero-title">${t('Hedge fund data','Hedgefonddata')} <span>${t('&amp; cybersecurity','og cybersikkerhet')}</span></h1>
        <p class="ks-intro">${t('Track futures positions, insider trades and cyber activity worldwide.','Følg terminposisjoner, innsidehandler og nettaktivitet verden over.')}</p>
        <div class="ks-hero-actions gos">
          <a class="go" href="${hub}">${t('Explore hedge fund data','Utforsk hedgefonddata')}${arrow}</a>
          <a class="go ks-go-secondary" href="#services">${t('Security services','Sikkerhetstjenester')}${arrow}</a>
        </div>
      </div>
      <figure class="ks-lens" hidden>
        <figcaption>
        <div class="ks-views" role="group" aria-label="${t('Data preview','Datavisning')}">
          <button type="button" aria-pressed="true">${t('Futures positioning','Terminposisjoner')}</button>
          <button type="button" aria-pressed="false">${t('Cyber activity','Nettaktivitet')}</button>
        </div>
          <div class="ks-datum"><label>
            <span></span><svg width="13" height="13" viewBox="0 0 12 12" fill="none" stroke="currentColor" aria-hidden="true"><path d="m2 4 4 4 4-4"/></svg>
            <select aria-label="${t('Choose a contract','Velg terminkontrakt')}"></select>
          </label><output></output><span class="ks-relative"></span></div>
          <div class="ks-origin">
            <a href="${hub}positioning/#gold">${t('CFTC · Net % of open interest','CFTC · Nettoandel av åpne kontrakter')}${up}</a>
            <button type="button" aria-haspopup="dialog" aria-controls="ks-regions" hidden>${t('OffSeq · Sensor hits, 24h','OffSeq · Treff, 24 t')}${up}</button>
            <time></time>
          </div>
          <div class="ks-footing">
            <a class="ks-next" href="#datasets" aria-label="${t('Market overview','Markedsoversikt')}"><svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M9 1v15M3 10l6 6 6-6"/></svg></a>
            <button class="ks-motion" type="button" hidden aria-label="${t('Pause animation','Sett animasjon på pause')}">
              <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6">
                <path d="M7 4v12m6-12v12"/><path d="M6 4l9 6-9 6Z"/>
              </svg>
            </button>
          </div>
        </figcaption>
        <div class="ks-inspect">
          <span class="ks-pin" aria-hidden="true"><span></span><b></b></span>
          <input type="range" min="0" max="51" value="51" aria-label="${t('Inspect a weekly reading','Undersøk en uke')}">
        </div>
      </figure>
    </div>
  </section>`;
}

export function marketPanels(t, data, hub, power) {
  const names = [
    t('Gold','Gull'),'E-mini Nasdaq-100',t('WTI crude oil','WTI-olje'),'Bitcoin',
    'E-mini S&P 500','Euro',t('Copper','Kobber'),t('Japanese yen','Japanske yen')
  ];
  const dates = new Intl.DateTimeFormat(t('en-GB','nb-NO'), {day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
  const date = iso => `<time datetime="${iso}">${dates.format(new Date(iso))}</time>`;
  const labels = {
    positioning: t('WTI net position','WTI nettoposisjon'),
    insiders: data.desks.insiders.text.includes('sales') ? t('Net insider sales','Netto innsidesalg') : t('Net insider buys','Netto innsidekjøp'),
    predictions: t('Prediction markets','Markedsprognoser'),
    power: t('US power demand','Strømbehov i USA'),
    jets: t('Business jets','Privatfly'), attention:t('Wiki views · 24h','Wiki-visninger · 24 t'),
    orbit: t('Heat detections','Varmeutslag'), ships: t('Vessel positions','Skipsposisjoner')
  };
  const chart = `<div class="ks-monitor">
      <div class="ks-mode" role="group" aria-label="${t('Chart','Diagram')}" hidden>
        <button type="button" aria-pressed="true" aria-controls="ks-futures">${t('Futures','Terminer')}</button>
        <button type="button" aria-pressed="false" aria-controls="ks-energy">${t('Power','Strøm')}</button>
      </div>
      <div id="ks-futures">
      <figure class="ks-market" data-series="${JSON.stringify(data.series)}" data-weeks="${data.dates.join(',')}">
        <figcaption>
          <a href="${hub}positioning/#gold" class="ks-source-link">${t('Futures positioning','Terminposisjoner')} ${up}</a>
          <span>CFTC &nbsp; / &nbsp; ${date(data.dates.at(-1))}</span>
        </figcaption>
        <div class="ks-depth">
          <canvas class="ks-surface" aria-hidden="true"></canvas>
          <canvas class="ks-company-particles" data-korvnt-particles="chart" aria-hidden="true"></canvas>
          <input hidden type="range" min="0" max="51" value="51" aria-label="${t('Weekly report','Ukesrapport')}">
          <div class="ks-reading">
            <label><select disabled aria-label="${t('Futures contract','Terminkontrakt')}">${names.map((name,i)=>`<option value="${i}">${name}</option>`).join('')}</select><span aria-hidden="true">⌄</span></label>
            <output>${data.series[0].at(-1).toFixed(2)}%</output>
          </div>
        </div>
        <div class="ks-scale">
          <span>${t('Net speculative position / open interest','Netto spekulativ posisjon / åpne kontrakter')}</span>
          <span>52 ${t('weeks','uker')}</span>
        </div>
      </figure>
      </div>
      <div id="ks-energy">${power}</div>
    </div>`;
  const directory = `
    <div class="ks-wrap ks-watch">
      <nav aria-label="${t('Data agents','Dataagenter')}">${Object.entries(labels).map(([key,name]) => {
        const {value, date: day} = data.desks[key];
        return `<a href="${hub}#agent-${key}"><span>${name}</span><b>${value}</b>${datasetSymbol(key)}${date(day)}</a>`;
      }).join('')}</nav>
    </div>
`;
  return {chart, directory};
}
