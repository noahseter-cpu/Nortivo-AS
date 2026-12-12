import homeReadings from '../korvnt-readings.json' with {type:'json'};
import {overview, marketPanels} from './korvnt-overview.mjs';
import {regionTape} from './korvnt-region-tape.mjs';
import {reportDraft} from './security-report.mjs';

const ids=['cybersecurity','website-security','account-security','website-design','asset-recovery'];
const dataHub='/hedge-fund-data/';
export const KORVNT_PRESENTATION_VERSION='summit-3';
const arrow='<span class="ks-arrow" aria-hidden="true">→</span>';
// Andra Markets V2 site/index.html uses this arrow for its editorial actions.
const editorialArrow='<svg class="arr" viewBox="0 0 64 10" aria-hidden="true" focusable="false"><path d="M0 5h62M57 1l5 4-5 4" fill="none" stroke="currentColor" stroke-width="1"/></svg>';
// Feather's standard arrow and chevron paths, scoped to the public marketing shell.
const marketingArrow='<svg class="ks-action-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>';
const marketingChevron='<svg class="ks-disclosure-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"/></svg>';
function services(t){
  return [
    [t('Cybersecurity','Cybersikkerhet'),t('Review risks and decide what to fix first.','Kartlegg risiko og finn ut hva som bør rettes først.')],
    [t('Website security','Nettstedssikkerhet'),t('Websites, applications and APIs.','Nettsteder, applikasjoner og API-er.')],
    [t('Account security','Kontosikkerhet'),t('Sign-in, access controls and account recovery assistance.','Innlogging, tilgang og hjelp med kontogjenoppretting.')],
    [t('Websites and design','Nettsider og design'),t('Planning, design and development for business websites.','Planlegging, design og utvikling av bedriftsnettsider.')],
    [t('Asset recovery assistance','Hjelp etter økonomisk tap'),t('Case assessment, documentation and tracing after cybercrime.','Hjelp etter cyberkriminalitet med vurdering, dokumentasjon og sporing.')]
  ];
}
function status(t){return t('In development','Under utvikling');}
function evidence(t){
  const rows=[
    [t('Website and APIs','Nettsted og API-er'),t('The application enforces same-origin checks, CSRF tokens, input limits and shared rate limits.','Applikasjonen kontrollerer opprinnelse, CSRF-tokener, inndata og delte forespørselsgrenser.')],
    [t('Accounts and administration','Kontoer og administrasjon'),t('The server checks current account status and ownership. Named administrators require verified accounts and fresh multi-factor authentication.','Serveren kontrollerer kontostatus og eierskap. Navngitte administratorer må ha bekreftet konto og nylig flerfaktorautentisering.')],
    [t('Trading platform','Handelsplattform'),t('Private workspace access is checked server-side. Provider rights, broker consent and live-order release have separate checks.','Serveren kontrollerer tilgang til private arbeidsområder. Datarettigheter, meglersamtykke og reelle ordrer krever egne kontroller.')],
    [t('Private data','Private data'),t('New private messages and briefs are encrypted for their record and owner. Earlier tickets, portfolios and backups have different protection paths.','Nye private meldinger og forespørsler krypteres for riktig post og eier. Eldre supportsaker, porteføljer og sikkerhetskopier har egne dataløp.')]
  ];
  return `<section class="ks-evidence"><h3 id="controls">${t('Framework and control status','Rammeverk og kontrollstatus')}</h3><p>${t('Nortivo KORVNT is the technical framework used by Nortivo Security. Its controls are integrated into Nortivo applications and tested locally. KORVNT is pronounced kor-vent.','Nortivo KORVNT er det tekniske rammeverket som brukes av Nortivo Security. Kontrollene er integrert i Nortivos applikasjoner og testet lokalt. KORVNT uttales kor-vent.')}</p><div class="ks-scope">${rows.map(([a,b],i)=>`<article><h4>${a}</h4><div><b>${i===3?t('Partial coverage','Delvis dekning'):t('Tested locally','Testet lokalt')}</b><p>${b}</p></div></article>`).join('')}</div><h3 id="privacy">${t('Technical controls and responsibilities','Tekniske kontroller og ansvar')}</h3><p>${t('Nortivo maintains the application controls and tests. Hosting, database, email, payment and market-data providers operate their own systems. Production retention, key recovery, backups and alert delivery still require verification.','Nortivo vedlikeholder applikasjonskontrollene og testene. Hosting-, database-, e-post-, betalings- og dataleverandører drifter egne systemer. Lagringstid, nøkkelgjenoppretting, sikkerhetskopier og varsling må fortsatt verifiseres i produksjon.')}</p></section>`;
}
export function korvntHeader(lang,{preview=false,dataPage=false}={}){
  const t=(en,nb)=>lang==='nb'?nb:en,company=`https://nortivo.no/${lang}/`;
  const assets=preview?'':'/assets/security-core/';
  const section=id=>(dataPage?`/${lang}/`:'')+'#'+id;
  const navLabel=t('Main navigation','Hovedmeny');
  const links=[
    [dataHub,t('Hedge Fund Data','Hedgefonddata')],
    ['https://korvnt.no/live-markets/',t('Live Markets','Markeder')],
    [section('services'),t('Cybersecurity','Cybersikkerhet')],
    [section('terminal'),'Terminal'],
    [section('needs'),t('Contact','Kontakt')]
  ];
  const logo=`${assets}core-symbol.svg`;
  const brand=`<a class="ks-brand" href="${preview?'index.html':'/'+lang+'/'}"${dataPage?' aria-label="KORVNT home"':''}><img src="${logo}" alt="" width="32" height="36"><b>KORVNT</b></a>`;
  const languages=`<nav class="ks-languages" aria-label="${t('Language','Språk')}">${['nb','en'].map(l=>`<a lang="${l}" hreflang="${l}" href="${preview?(l==='nb'?'security-nb.html':'security.html'):'/'+l+'/'}"${dataPage?` aria-label="${l==='nb'?'KORVNT homepage in Norwegian':'KORVNT homepage in English'}"`:l===lang?' aria-current="true"':''}>${l==='nb'?'NO':'EN'}</a>`).join('')}</nav>`;
  return `  <header class="ks-header"><div class="ks-wrap ks-headrow">
    ${brand}
    <nav class="ks-nav" aria-label="${navLabel}">${links.map(([href,label])=>`<a class="nav__btn" href="${href}">${label}</a>`).join('')}</nav>
    <div class="ks-header-tools">${languages}<button class="menu-toggle ks-menu-control" type="button" aria-controls="ks-menu" aria-expanded="false" aria-haspopup="dialog">${t('Menu','Meny')}</button></div>
  </div></header>
  <dialog class="ks-menu-dialog" id="ks-menu" aria-label="${navLabel}">
    <div class="ks-wrap ks-headrow">${brand}<div class="ks-header-tools">${languages}<button class="ks-menu-control ks-menu-close" type="button" data-ks-menu-close>${t('Close','Lukk')}</button></div></div>
    <nav class="ks-wrap ks-menu-nav" id="navigation" aria-label="${navLabel}">${links.map(([href,label])=>`<a href="${href}"><span>${label}</span>${editorialArrow}</a>`).join('')}</nav>
    <div class="ks-wrap ks-menu-footer"><a class="ks-endorsement" href="${company}">${t('A Nortivo company','En del av Nortivo')}${editorialArrow}</a></div>
  </dialog>`;
}
function frame(lang,preview=false){
  const t=(en,nb)=>lang==='nb'?nb:en,company=`https://nortivo.no/${lang}/`;
  const assets=preview?'':'/assets/security-core/',logo=assets+'core-symbol.svg';
  const url=l=>`https://korvnt.no/${l}/`;
  const title=t('KORVNT | Hedge Fund Data &amp; Cybersecurity','KORVNT | Hedgefonddata og cybersikkerhet');
  const desc=t('Explore shipping, satellite, futures positioning and insider transaction data for market research. KORVNT also offers cybersecurity reviews and incident support.','Utforsk data om skipstrafikk, satellitter, posisjonering i terminmarkedene og innsidehandler. KORVNT tilbyr også sikkerhetsgjennomgang og bistand ved hendelser.');
  const header=`<!doctype html><html lang="${lang}" data-workflow-business="korvnt"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#080909"><meta name="robots" content="noindex,nofollow"><title>${title}</title><meta name="description" content="${desc}"><link rel="canonical" href="${url(lang)}">${['nb','en'].map(l=>`<link rel="alternate" hreflang="${l}" href="${url(l)}">`).join('')}<link rel="icon" href="${logo}"><link rel="stylesheet" href="${assets}styles.css?v=${KORVNT_PRESENTATION_VERSION}">${preview?'':'<link rel="stylesheet" href="/assets/security-core/type.css"><link rel="stylesheet" href="/assets/workflows.css"><script type="module" src="/assets/security-core/enquiry.js"></script>'}<script defer src="${assets}preview.js?v=${KORVNT_PRESENTATION_VERSION}"></script><script defer src="${assets}regions.js?v=${KORVNT_PRESENTATION_VERSION}"></script></head><body class="ks-site" data-surface="korvnt">
  <div class="ks-sky" aria-hidden="true">
    <img alt="" src="${preview?'':'/market-edition/assets/'}space.webp" width="1600" height="900">
    <img alt="" src="${preview?'':'/market-edition/assets/'}space-stars-far.webp" width="1100" height="1100">
  </div>
  <a class="ks-skip" href="#main">${t('Skip to content','Hopp til innhold')}</a>
  ${korvntHeader(lang,{preview})}`;
  return {t,company,assets,header};
}
function sign(t,assets){return `<div class="ks-sign"><img src="${assets}core-symbol.svg" width="34" height="35" alt=""><b>KORVNT</b><span>${status(t)}</span></div>`;}
function terminalShowcase(t,assets){
  return `<section class="ks-terminal" id="terminal" aria-labelledby="terminal-title"><div class="ks-wrap ks-terminal-spread">
    <div class="ks-terminal-copy"><h2 id="terminal-title">KORVNT Terminal</h2><p class="ks-terminal-description">${t('Compare futures positions, review security incidents and follow each case from alert to ticket.','Sammenlign futuresposisjoner, undersøk sikkerhetshendelser og følg sakene fra varsel til oppfølging.')}</p><div class="ks-terminal-actions gos"><a class="go" href="/operations/?demo=1">${t('Explore demo','Utforsk demoen')}${editorialArrow}</a><a class="go" href="/operations/">${t('Private workspace','Privat arbeidsområde')}${editorialArrow}</a></div></div>
    <figure class="ks-terminal-exhibit"><a class="ks-terminal-image-link" href="/operations/?demo=1" aria-label="${t('Explore the KORVNT Terminal demonstration','Utforsk demonstrasjonen av KORVNT Terminal')}"><img src="${assets}terminal-showcase.jpg" width="1280" height="720" loading="lazy" decoding="async" alt="${t('KORVNT Terminal demo showing a globe of incidents, event details and workspace navigation.','Demo av KORVNT Terminal med hendelseskart, hendelsesdetaljer og navigasjon.')}"></a><figcaption><span class="ks-terminal-stage">Alpha</span><span>${t('Public demo with sample data','Offentlig demo med eksempeldata')}</span></figcaption></figure>
  </div></section>`;
}
function scopeDiagram(t){
  return `<div class="ks-scope-explanation"><p class="ks-diagram-caption">${t('Illustrative scope','Illustrativt omfang')}</p><div class="ks-scope-diagram" role="img" aria-label="${t('Website, application and API are reviewed to define the scope and priorities. This is an illustration, not a completed scan.','Nettsted, applikasjon og API gjennomgås for å avklare omfang og prioriteringer. Dette er en illustrasjon, ikke en utført skanning.')}"><ul class="ks-scope-inputs"><li>${t('Website','Nettsted')}</li><li>${t('Application','Applikasjon')}</li><li>API</li></ul><span class="ks-scope-connector" aria-hidden="true">${marketingArrow}</span><span class="ks-scope-stage">${t('Scope review','Avklar omfang')}</span><span class="ks-scope-connector" aria-hidden="true">${marketingArrow}</span><span class="ks-scope-stage">${t('Priorities','Prioriteringer')}</span></div><p class="ks-scope-description">${t('We review the agreed website, application or API scope and identify practical priorities. Availability is assessed for each enquiry.','Vi går gjennom avtalt omfang for nettsted, applikasjon eller API og identifiserer praktiske prioriteringer. Tilgjengelighet vurderes i hver forespørsel.')}</p><a class="go ks-scope-enquiry" href="#enquiry" data-service-kind="website-security">${t('Discuss website security','Snakk med oss om nettstedssikkerhet')}${editorialArrow}</a></div>`;
}
// Draw from the same daily build as the Power desk, including the source timestamp.
function powerSample(t, readings) {
  const hours = readings.slice(-24);
  if (hours.length < 2 || hours.some(([, value]) => !Number.isFinite(value))) return '';
  const [hour, demand] = hours.at(-1);
  const iso = new Date(hour + ':00Z').toISOString();
  const locale = t('en-GB', 'nb-NO');
  const time = new Intl.DateTimeFormat(locale, {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC'
  }).format(new Date(iso));
  const gigawatts = (demand / 1000).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const dates = hours.map(([stamp]) => new Date(stamp + ':00Z').toISOString());
  const demandByHour = new Map(readings);
  const prior = dates.map(date => demandByHour.get(new Date(Date.parse(date) - 86400000).toISOString().slice(0,13)));
  const compare = prior.every(value => Number.isFinite(value) && value > 0);
  return `<figure class="ks-grid-reading" data-ks-hours data-ks-dates="${dates.join(',')}">
    <figcaption><a href="${dataHub}power/">${t('US power demand · Lower 48','Strømforbruk i USA · 48 delstater')}</a>
      <b>${gigawatts} GW</b>
      <small>EIA · <time datetime="${iso}">${time} UTC</time></small>
    </figcaption>
    <div class="ks-plot"><canvas data-ks-series="${hours.map(([, value]) => value).join(',')}"${compare ? ' data-ks-prior="'+prior.join(',')+'"' : ''} aria-hidden="true"></canvas></div>
    ${compare ? `<div class="ks-comparison" hidden><span>${t('24 h earlier','24 t tidligere')}</span><span data-prior></span><span data-delta></span></div>` : ''}
  </figure>`;
}
function marketService(t, readings){
  const {chart, directory} = marketPanels(t, readings, dataHub, powerSample(t, readings.hourly));
  return `<section class="ks-data-service" id="datasets" aria-labelledby="market-service-title"><div class="ks-wrap ks-data-service-inner">
    <div class="ks-data-service-copy">
      <h2 id="market-service-title">${t('Hedge Fund Data','Hedgefonddata')}</h2>
      <p>${t('Compare futures positions and insider trades with shifts in electricity demand, air traffic and shipping.','Sammenlign terminposisjoner og innsidehandler med endringer i strømforbruk, flytrafikk og skipsfart.')}</p>
      <a class="go" href="${dataHub}">${t('Open the data hub','Åpne dataoversikten')}${editorialArrow}</a>
    </div>
    ${chart}
  </div>${directory}</section>`;
}
function marketingDirectory(t,assets){
  return `<section class="ks-services" id="services" aria-labelledby="services-title"><div class="ks-wrap ks-index"><div class="ks-index-lead"><h2 id="services-title">${t('Cybersecurity','Cybersikkerhet')}</h2><p>${t('Ask for a security review or get help responding to an incident.','Be om en sikkerhetsgjennomgang eller få hjelp til å håndtere en hendelse.')}</p>
      <img class="ks-company-image" src="${assets}korvnt-signal.webp" width="2560" height="1760" alt="">
    </div><ol class="ks-directory">${services(t).map(([name,description],i)=>{const row=`<span class="ks-service-name">${i===0?t('Security review','Sikkerhetsgjennomgang'):name}</span><span class="ks-service-description">${description}${i===4?`<small>${t('Recovery cannot be guaranteed. Each case is assessed individually.','Tilbakeføring kan ikke garanteres. Mulighetene vurderes i hver sak.')}</small>`:''}</span>`;const anchor=`service-${ids[i]}`;return i===1?`<li><details id="${anchor}" class="ks-service-details"><summary>${row}${marketingChevron}</summary>${scopeDiagram(t)}</details></li>`:`<li id="${anchor}"><a href="#enquiry" data-service-kind="${ids[i]}">${row}${editorialArrow}</a></li>`;}).join('')}</ol></div></section>`;
}
function processIllustration(t,assets){
  const steps=[t('Describe the situation','Beskriv situasjonen'),t('Clarify the scope','Avklar omfanget'),t('Agree the next step','Avtal neste steg')];
  return `<div class="ks-process"><figure><img src="${assets}enquiry-process.png" srcset="${assets}enquiry-process-768.png 768w, ${assets}enquiry-process.png 1448w" sizes="(max-width: 760px) calc(100vw - 40px), 40vw" alt="" width="1448" height="1086" loading="lazy" decoding="async"><figcaption>${t('How we handle your enquiry','Slik behandler vi forespørselen din')}</figcaption></figure><ol class="ks-process-steps">${steps.map(step=>`<li>${step}</li>`).join('')}</ol></div>`;
}
function directory(t,parent,website){
  const desc=t('Each case is assessed individually. Recovery of funds or property cannot be guaranteed.','Mulighetene vurderes i hver sak. Tilbakeføring av penger eller eiendeler kan ikke garanteres.');
  return `<section class="ks-services" id="services">${parent?'':'<svg class="ks-leader" viewBox="0 0 110 145" aria-hidden="true" focusable="false"><path d="M3 142V103H57L106 4" fill="none" stroke="currentColor" vector-effect="non-scaling-stroke"/><circle cx="106" cy="4" r="3.2" fill="#f3f0e9"/></svg>'}<div class="ks-wrap ks-index"><div class="ks-index-lead"><h2>${parent?t('KORVNT’s services.','KORVNTs tjenester.'):t('Security.<br>Development.<br>Next steps.','Sikkerhet.<br>Utvikling.<br>Neste steg.')}</h2><p>${parent?t('Start an enquiry on KORVNT’s own website.','Start en forespørsel på KORVNTs eget nettsted.'):t('Five service areas. One place to start.','Fem tjenesteområder. Ett sted å starte.')}</p></div><ol class="ks-directory">${services(t).map(([a,b],i)=>`<li id="service-${ids[i]}"><a href="${parent?website+'#service-'+ids[i]:'#enquiry'}"${parent?'':` data-service-kind="${ids[i]}"`}><span class="ks-num" aria-hidden="true">0${i+1}</span><div><h3>${a}</h3><p>${b}</p>${i===4?`<small>${desc}</small>`:''}</div>${arrow}</a></li>`).join('')}</ol></div></section>`;
}
export function securityPage(lang,preview=false,readings=homeReadings){
  const {t,company,assets,header}=frame(lang,preview);
  const enquiry=preview?`<div class="ks-preview-task"><h2>${t('Contact KORVNT','Kontakt KORVNT')}</h2><p>${t('Describe the incident or the review you need.','Beskriv hendelsen eller hva du vil ha vurdert.')}</p><a class="go" href="http://korvnt.localhost:4490/${lang}/#enquiry">${t('Open the local enquiry workspace','Åpne det lokale forespørselsområdet')}${editorialArrow}</a></div>`:enquiryForms(t);
  return header+`<main id="main">
  ${overview(t,dataHub,assets,editorialArrow)}
  <nav class="ks-rail" aria-label="${t('On this page','På denne siden')}" hidden>${[
    ['overview',t('Overview','Oversikt')],['datasets',t('Hedge Fund Data','Hedgefonddata')],
    ['services',t('Cybersecurity','Cybersikkerhet')],['terminal','Terminal'],['needs',t('Contact','Kontakt')]
  ].map(([id,label])=>`<a href="#${id}"><span>${label}</span></a>`).join('')}</nav>
  ${marketService(t,readings)}${marketingDirectory(t,assets)}${terminalShowcase(t,assets)}<section class="ks-enquiry" id="needs" aria-label="${t('Contact KORVNT','Kontakt KORVNT')}"><div class="ks-wrap ks-enquiry-grid">${processIllustration(t,assets)}<div class="ks-enquiry-workspace">${enquiry}</div></div><div class="ks-wrap ks-followup"><section class="ks-secondary"><details id="about"><summary>${t('About KORVNT','Om KORVNT')}</summary><div class="ks-panel-body"><h2>${t('Independent services. A Nortivo company.','Egne tjenester. En del av Nortivo.')}</h2><p>${t('KORVNT is a Nortivo company offering cybersecurity services and alternative data for market research. We also help businesses and individuals improve their websites and respond to cybercrime. We assess each engagement before work begins.','KORVNT er et selskap i Nortivo som tilbyr cybersikkerhet og alternative data for markedsanalyse. Vi hjelper også virksomheter og privatpersoner med å forbedre nettsteder og håndtere cyberkriminalitet. Vi vurderer hvert oppdrag før arbeidet starter.')}</p><p>${t('The private terminal monitors selected application events and website checks for Nortivo and KORVNT. Broader network and firewall feeds are not connected. Asset-recovery assistance may involve assessment, documentation and tracing; recovery cannot be guaranteed.','Den private terminalen følger utvalgte applikasjonshendelser og nettstedskontroller for Nortivo og KORVNT. Bredere nettverks- og brannmurkilder er ikke tilkoblet. Bistand etter økonomisk tap kan omfatte vurdering, dokumentasjon og sporing; tilbakeføring kan ikke garanteres.')}</p><a class="go" href="${company}security/">${t('Nortivo and KORVNT','Nortivo og KORVNT')}${editorialArrow}</a></div></details><details id="framework"><summary>${t('Framework and control status','Rammeverk og kontrollstatus')}</summary>${evidence(t)}<details><summary>${t('Prepare a local vulnerability-report draft','Forbered et lokalt utkast til sårbarhetsrapport')}</summary>${reportDraft(t)}</details></details>${enquiryPrivacy(t)}</section></div></section></main><footer class="ks-marketing-footer"><div class="ks-wrap"><div class="ks-footer-row"><a class="ks-brand" href="${preview?'index.html':'/'+lang+'/'}"><img src="${assets}core-symbol.svg" alt="" width="27" height="28"><b>KORVNT</b></a><span class="ks-footer-domain">/ &nbsp; korvnt.no</span><nav aria-label="${t('Footer','Bunnmeny')}"><a href="${dataHub}">${t('Hedge Fund Data','Hedgefonddata')}</a><a href="#services">${t('Cybersecurity','Cybersikkerhet')}</a><a href="#needs">${t('Contact','Kontakt')}</a><a href="#about">${t('About','Om oss')}</a><a href="#enquiry-privacy">${t('Enquiry privacy','Personvern ved forespørsler')}</a><a href="#privacy">${t('Technical controls','Tekniske kontroller')}</a></nav><a class="ks-footer-endorsement" href="${company}">${t('A Nortivo company','En del av Nortivo')}</a></div><p>${t('We assess the scope and availability of each security engagement.','Vi vurderer omfang og tilgjengelighet for hvert sikkerhetsoppdrag.')}</p></div></footer>${regionTape(t,preview)}</body></html>\n`;
}
export { parentSecurityPage } from './security-parent.mjs';

function enquiryPrivacy(t){
  return `<details id="enquiry-privacy"><summary>${t('Your enquiry and conversation data','Opplysninger i forespørsler og samtaler')}</summary><div class="ks-panel-body"><p>${t('KORVNT receives the service area, contact email and general summary you submit to assess your enquiry. Sent messages and follow-ups belong to your KORVNT conversation. These records are separate from Nortivo Invest conversations and accounts.','KORVNT mottar tjenesteområdet, e-postadressen og den generelle beskrivelsen du sender inn for å vurdere forespørselen. Sendte meldinger og oppfølging tilhører KORVNT-samtalen din. Disse opplysningene er adskilt fra samtaler og kontoer hos Nortivo Invest.')}</p><p>${t('Drafts, pending sends and saved tracking details are kept in this browser tab. Submitted enquiries and messages are stored privately on the server and are available to authorized KORVNT staff. The service uses a separate browser session for access.','Utkast, ventende innsendinger og lagrede sporingsopplysninger oppbevares i denne nettleserfanen. Innsendte forespørsler og meldinger lagres privat på serveren og er tilgjengelige for autoriserte KORVNT-medarbeidere. Tjenesten bruker en egen nettleserøkt for tilgang.')}</p><p>${t('Ending the KORVNT session clears this tab’s draft and tracking details and ends that session’s conversation access. It does not delete submitted records. A saved reference and private tracking key can still provide enquiry status and follow-ups. Keep the key private.','Når du avslutter KORVNT-økten, fjernes utkastet og sporingsopplysningene i denne fanen, og øktens samtaletilgang opphører. Innsendte opplysninger slettes ikke. En lagret referanse og privat sporingsnøkkel kan fortsatt gi tilgang til status og oppfølging. Hold nøkkelen privat.')}</p><p>${t('There is no automatic deletion schedule for these workflow records in the current implementation. Hosting, backup retention and deletion handling still require production verification. Use your KORVNT conversation to ask about information you have submitted.','Dagens løsning har ingen automatisk sletteplan for disse forespørslene og samtalene. Hosting, lagring i sikkerhetskopier og håndtering av sletting må fortsatt verifiseres i produksjon. Bruk KORVNT-samtalen din til spørsmål om opplysninger du har sendt inn.')}</p><p>${t('Keep messages general. Do not send passwords, private keys or sensitive evidence.','Hold meldingene generelle. Ikke send passord, private nøkler eller sensitivt bevismateriale.')} <a class="ks-link" href="#privacy">${t('Technical controls and responsibilities','Tekniske kontroller og ansvar')}</a></p></div></details>`;
}

function enquiryForms(t){
  const options=services(t).map(([name],i)=>`<option value="${ids[i]}">${name}</option>`).join('');
  return `<details id="enquiry" class="ks-intake-panel" data-korvnt-enquiry open><summary><h2>${t('Contact KORVNT','Kontakt KORVNT')}</h2></summary><div class="ks-panel-body"><p class="ks-enquiry-intro">${t('Describe the incident or the review you need.','Beskriv hendelsen eller hva du vil ha vurdert.')}</p><form id="ks-intake" method="post"><fieldset disabled><legend class="ks-visually-hidden">${t('New enquiry','Ny forespørsel')}</legend><label>${t('Service area','Tjenesteområde')}<select name="kind" required><option value="">${t('Choose a service','Velg tjeneste')}</option>${options}</select></label><label>${t('Contact email','E-post for kontakt')}<input name="email" type="email" maxlength="160" autocomplete="email" required></label><label>${t('What do you need help with?','Hva trenger du hjelp med?')}<textarea name="summary" minlength="8" maxlength="800" rows="3" required></textarea></label><p class="ks-intake-reminder">${t('Keep your first message general. Do not include passwords, private keys or sensitive evidence.','Hold den første meldingen generell. Ikke ta med passord, private nøkler eller sensitivt bevismateriale.')}</p><div class="ks-enquiry-actions"><button type="submit" class="btn">${t('Send enquiry','Send forespørsel')}</button><a class="ks-link" href="#track">${t('Track an enquiry','Spor en forespørsel')}</a><a class="ks-link" href="#support">${t('Contact support','Kontakt støtte')}</a></div></fieldset></form><p class="ks-draft-privacy">${t('Your draft stays in this browser tab until you submit it. Submitted enquiries are stored privately for KORVNT.','Utkastet blir værende i denne nettleserfanen til du sender det inn. Innsendte forespørsler lagres privat hos KORVNT.')} <a class="ks-link" href="#enquiry-privacy">${t('How enquiry and conversation data is used','Slik brukes opplysninger i forespørsler og samtaler')}</a></p><noscript><p>${t('Enable JavaScript to send an enquiry or use private tracking.','Aktiver JavaScript for å sende en forespørsel eller bruke privat sporing.')}</p></noscript><p id="ks-feedback" role="status" aria-live="polite"></p><div id="ks-receipt" aria-live="polite"></div></div></details><div class="ks-task-followups"><details id="track"><summary>${t('Track an enquiry','Spor en forespørsel')}</summary><div class="ks-panel-body"><p>${t('Use the reference and private tracking key from your confirmed enquiry.','Bruk referansen og den private sporingsnøkkelen fra den bekreftede forespørselen.')}</p><form id="ks-track" method="post"><fieldset disabled><legend>${t('Private tracking','Privat sporing')}</legend><label>${t('KORVNT reference','KORVNT-referanse')}<input name="ref" maxlength="19" required autocomplete="off"></label><label>${t('Private tracking key (optional in your original browser)','Privat sporingsnøkkel (valgfri i opprinnelig nettleser)')}<input name="proof" type="password" maxlength="43" autocomplete="off"></label><button type="submit" class="btn">${t('Check status','Sjekk status')}</button></fieldset></form><div id="ks-tracked" role="status"></div><p>${t('Save the reference and private key before ending your session. Ending it clears this tab’s draft and tracking details.','Lagre referansen og den private nøkkelen før du avslutter økten. Utkastet og sporingsopplysningene i denne fanen blir fjernet.')}</p><button id="ks-end-session" class="ks-link" type="button">${t('End this KORVNT session','Avslutt denne KORVNT-økten')}</button></div></details><details id="support"><summary>${t('Continue a KORVNT conversation','Fortsett en KORVNT-samtale')}</summary><div class="ks-panel-body"><p>${t('This conversation belongs to KORVNT. Leave out sensitive evidence.','Denne samtalen tilhører KORVNT. Utelat sensitivt bevismateriale.')} <a class="ks-link" href="#enquiry-privacy">${t('Enquiry and conversation privacy','Personvern ved forespørsler og samtaler')}</a></p><div data-korvnt-chat></div></div></details></div>`;
}
