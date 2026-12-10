import { researchCompanies } from '../../dist/assets/invest/research-directory.mjs';

const logo = '/assets/brand/nortivo-approved.png';
const preview = '/terminal/workspace-preview.jpg';
const symbol = '/assets/security-core/core-symbol.svg';
const escapeText = value => String(value).replace(/[&<>"']/g, character =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[character]);
const iconPaths = {
  arrow: '<path d="M4 10h12m-5-5 5 5-5 5"/>',
  external: '<path d="M5 15 15 5M6 5h9v9"/>',
  expand: '<path d="M3 8V3h5m4 0h5v5m0 4v5h-5m-4 0H3v-5"/>',
  close: '<path d="m4 4 12 12m0-12L4 16"/>',
  chat: '<path d="M17 4H3v10h4v3l4-3h6z"/>',
  report: '<path d="M5 2h7l3 3v13H5zM8 8h4m-4 3h4m-4 3h3"/>',
  ledger: '<path d="M3 3h14v14H3zM3 7h14M8 7v10"/>',
  chart: '<path d="M3 16h14M6 4v9m4-10v8m4-5v8"/><path d="M5 6h2v4H5zm4-2h2v5H9zm4 4h2v3h-2z"/>',
  search: '<circle cx="8.5" cy="8.5" r="4.5"/><path d="m12 12 4 4"/>',
  menu: '<path d="M3 6h14M3 13h14"/>'
};
export function icon(name) {
  return `<svg class="iv-icon" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name]}</svg>`;
}
export function investPage(lang, page, catalog) {
  const t = (en, nb) => lang === 'nb' ? nb : en;
  const base = `/${lang}/`, company = `https://nortivo.no${base}`, security = `https://korvnt.no${base}`;
  const path = page === 'home' ? '' : ['support','request','research'].includes(page) ? page+'/' : `systems/${page}/`;
  const terminal = base+'terminal/', portfolio = base+'portfolio/', pricing = base+'pricing/';
  const request = base+'request/';
  const research = base+'research/';
  const liveMarkets = base+'live-markets/';
  const liveMarketsLabel = t('Live Markets','Live-markeder');
  const leagues = '/leagues/';
  const leaguesLabel = t('Trading Leagues','Handelsligaer');
  const researchEntry = page === 'home' || page === 'research';
  const dedicated = ['bot','engine','request'].includes(page);
  const account = portfolio+'?tab=account&amp;workspace=terminal';
  const title = {home:t('Market research and trading systems','Markedsanalyse og handelssystemer'),research:t('Market research','Markedsanalyse'),bot:t('Custom crypto bots','Skreddersydde kryptoboter'),engine:t('Custom trading engines','Skreddersydde handelsmotorer'),support:t('Customer support','Kundestøtte'),request:t('Custom system request','Prosjektforespørsel')}[page];
  const desc = {
    home:t('Explore live markets, review the original sources and compare portfolio and market-analysis workspaces.','Utforsk live-markeder, les de opprinnelige kildene og sammenlign portefølje- og analyseverktøy.'),
    research:t('Look up US companies, read their filings and compare currency rates alongside upcoming economic releases.','Finn amerikanske selskaper, les innrapporterte tall og se valutakurser og kommende nøkkeltall.'),
    support:t('Get help with your Nortivo Invest account, workspace or project request.','Få hjelp med Nortivo Invest-kontoen, arbeidsområdet eller prosjektforespørselen din.'),
    request:t('Describe the task and requirements for a custom system or track an existing request.','Beskriv oppgaven og kravene til et skreddersydd system, eller følg en eksisterende forespørsel.'),
    bot:t('Specify markets, signals and risk limits for a custom crypto bot.','Beskriv markeder, signaler og risikogrenser for en skreddersydd kryptobot.'),
    engine:t('Specify market data, strategy rules and integrations for a trading engine.','Beskriv markedsdata, strategiregler og integrasjoner for en handelsmotor.')
  }[page];
  const homeLink = (hash) => (page === 'home' ? '' : base) + hash;
  const link = (label, url, style = 'link', glyph = 'arrow', attrs='') => `<a class="iv-${style}" href="${url}" ${attrs}>${label}${glyph ? icon(glyph) : ''}</a>`;
  const brand = `<a class="iv-brand" href="${base}" aria-label="Nortivo Invest"><img src="${logo}" alt="" width="41" height="41"><b>NORTIVO</b><span>Invest</span></a>`;
  const langSwitch = `<div class="iv-lang" aria-label="${t('Language','Språk')}">${['nb','en'].map(l => `<a href="/${l}/${path}" lang="${l}" hreflang="${l}"${l === lang ? ' aria-current="true"' : ''}>${l==='nb'?'NO':'EN'}</a>`).join('')}</div>`;
  const navlinks = [
    ['Terminal Pro',homeLink('#platform')],[liveMarketsLabel,liveMarkets],[t('Research','Analyse'),research],
    [t('Systems','Systemer'),page==='home'?'#systems':request],
    [t('Plans','Abonnement'),pricing],[t('Support','Kundestøtte'),page==='support'?'#support':base+'support/']
  ].map(([label,href])=>`<a href="${href}"${href===liveMarkets?' data-live-markets-link':''}${dedicated && href===request || page==='support' && href==='#support' || page==='research' && href===research ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  const openTerminal = t('Open terminal','Åpne terminalen');
  const accountLabel=t('Sign in / Account','Logg inn / Konto');
  const searchAccess=researchEntry? `<button hidden class="iv-quick-find" type="button" data-quick-find aria-haspopup="dialog" aria-controls="iv-quick-dialog" aria-keyshortcuts="Control+K Meta+K" aria-label="${t('Search Invest','Søk i Invest')}">${icon('search')}<span>${t('Search','Søk')}</span></button>`:'';
  const navigationLabel = t('Explore Nortivo Invest','Utforsk Nortivo Invest');
  const fallbackLinks = `${navlinks}<a href="${account}">${accountLabel}</a>${link(openTerminal,terminal,'primary',null)}`;
  const fallbackNavigation=researchEntry
    ? `<nav class="iv-fallback-nav iv-wrap" aria-label="${navigationLabel}">${fallbackLinks}</nav>`
    : `<noscript><nav class="iv-mobile-noscript iv-wrap" aria-label="${navigationLabel}">${fallbackLinks}</nav></noscript>`;
  const header = `<a class="iv-skip" href="#main">${t('Skip to content','Hopp til innhold')}</a>
<header class="iv-header"><div class="iv-wrap iv-header-inner">${brand}<nav class="iv-nav" aria-label="${t('Main navigation','Hovedmeny')}">${navlinks}</nav><div class="iv-tools">${searchAccess}${langSwitch}<a class="iv-account" href="${account}">${accountLabel}</a>${link(openTerminal,terminal,'header-action',null)}<button class="iv-menu-button" type="button" aria-expanded="false" aria-controls="iv-mobile-nav">${icon('menu')}<span>${t('Menu','Meny')}</span></button></div></div><nav hidden class="iv-mobile-nav iv-wrap" id="iv-mobile-nav" aria-label="${t('Mobile navigation','Mobilmeny')}">${navlinks}<a href="${account}">${accountLabel}</a>${link(openTerminal,terminal,'primary','external')}</nav>${fallbackNavigation}</header>`;
  const badge = `<a class="iv-devbadge" href="${security}"><img src="${symbol}" alt="" width="21" height="24">KORVNT <span>— ${t('In development','Under utvikling')}</span></a>`;
  const footer = `<footer class="iv-footer"><div class="iv-wrap"><div class="iv-footer-main"><div>${brand}<p>${t('Investment research and trading technology.','Investeringsanalyse og handelsteknologi.')}<br>${t('Lillestrøm, Norway','Lillestrøm, Norge')}</p></div><nav aria-label="${t('Footer navigation','Bunnmeny')}"><div><h2>${t('Markets and workspaces','Markeder og arbeidsområder')}</h2><a href="${liveMarkets}">${liveMarketsLabel}</a><a href="${research}">${t('Research','Analyse')}</a><a href="${pricing}">${t('Plans','Abonnement')}</a></div><div><h2>${t('Company','Selskapet')}</h2><a href="${company}">Nortivo</a><a href="${company}report-2026/">${t('Trading report','Handelsrapport')}</a><a href="${company}privacy/">${t('Privacy','Personvern')}</a><a href="${base}support/">${t('Customer support','Kundestøtte')}</a></div></nav></div><div class="iv-footer-bottom"><small>© 2026 Nortivo</small>${badge}</div></div></footer>`;
  const serviceNames = {bot:t('AI-assisted crypto bot','KI-assistert kryptobot'),engine:t('Custom trading engine','Egen handelsmotor')};
  const serviceDescriptions = {
    bot:t('Define the signals, strategy rules and risk controls your crypto bot should use.','Beskriv signalene, strategireglene og risikogrensene kryptoboten skal bruke.'),
    engine:t('Scope an engine around your market data, strategy and required integrations.','En skreddersydd motor for dine markedsdata, din strategi og nødvendige integrasjoner.')
  };
  const chatMount = `<div data-nortivo-chat></div><noscript>${t('Enable JavaScript to open your conversation.','Aktiver JavaScript for å åpne samtalen.')}</noscript>`;
  const support = `<section class="iv-section iv-wrap iv-grid iv-support-opening" id="support" aria-labelledby="support-title"><div class="iv-five"><p class="iv-page-kicker">Nortivo Invest / ${t('Support','Kundestøtte')}</p><h1 id="support-title">${t('Talk to Nortivo.','Snakk med Nortivo.')}</h1><p class="iv-lead">${t('Get help with an account, a workspace or an existing project request. Return in this browser to continue your conversation.','Få hjelp med en konto, plattformen eller en forespørsel. Kom tilbake i samme nettleser for å fortsette samtalen.')}</p><nav class="iv-support-shortcuts" aria-label="${t('Support resources','Hjelp og ressurser')}">${link(t('Common questions','Vanlige spørsmål'),'#questions')}${link(t('Track a project request','Følg en prosjektforespørsel'),`${request}#track`)}${link(t('Plans and availability','Abonnementer og tilgjengelighet'),pricing)}</nav></div><div class="iv-seven iv-support-conversation">${chatMount}</div></section>`;
  const requestTitle = {
    bot:t('Describe your crypto bot.','Beskriv kryptoboten din.'),
    engine:t('Describe your trading engine.','Beskriv handelsmotoren din.'),
    request:t('Describe your system.','Beskriv systemet ditt.')
  };
  const requestSection = `<section class="iv-spec" id="request" aria-labelledby="request-title">
    <header class="iv-spec-head"><div class="iv-wrap"><p class="iv-page-kicker">Nortivo Invest / ${t('Systems','Systemer')}</p><h1 id="request-title">${requestTitle[page]}</h1><p>${t('An idea is enough to start. We can define the requirements together.','En idé er nok til å starte. Vi avklarer kravene sammen.')}</p></div></header>
    <div class="iv-spec-body"><div class="iv-spec-grid"><div class="iv-spec-paper">
      <div data-nortivo-intake${['bot','engine'].includes(page) ? ` data-service="${page}"` : ''} id="track"></div>
      <noscript>${t('Enable JavaScript to open your draft, track a request or submit a brief.','Aktiver JavaScript for å åpne utkastet, spore en forespørsel eller sende prosjektbeskrivelsen.')}</noscript>
      <section class="iv-brief-section" aria-label="${t('Project summary','Prosjektoppsummering')}"><div data-nortivo-intake-summary></div></section>
    </div><aside class="iv-spec-side">
      <section class="iv-spec-chat" id="support" aria-label="${t('Project support','Prosjektstøtte')}">${chatMount}</section>
      <section class="iv-request-next" aria-labelledby="next-steps"><h3 id="next-steps">${t('What happens next?','Hva skjer videre?')}</h3><ol>
        <li>${t('We review your brief.','Vi leser prosjektbeskrivelsen.')}</li><li>${t('We clarify the scope with you.','Vi avklarer omfanget sammen.')}</li><li>${t('You decide whether to proceed with a proposal.','Du vurderer et eventuelt tilbud.')}</li>
      </ol><p>${t('Submitting a request starts a review. It does not activate trading.','Forespørselen starter en avklaring. Den aktiverer ikke handel.')}</p></section>
    </aside></div></div></section>`;
  const previewFigure = `<div class="iv-terminal-visual">
    <figure class="iv-preview">
      <a class="iv-preview-image" href="${preview}" data-enlarge aria-label="${t('Enlarge the terminal preview','Forstørr forhåndsvisningen av terminalen')}"><img width="1440" height="675" src="${preview}" srcset="/terminal/workspace-preview-640.jpg 640w, /terminal/workspace-preview-960.jpg 960w, /terminal/workspace-preview.jpg 1440w" sizes="(max-width: 730px) 92vw, (max-width: 1470px) 64vw, 900px" fetchpriority="high" decoding="async" alt="${t('Terminal Pro read-only workspace showing the watchlist, price chart and market panels.','Terminal Pros skrivebeskyttede arbeidsområde med overvåkingsliste, kursgraf og markedspaneler.')}"></a>
      <figcaption class="iv-capture-bar"><span>${t('Demo · Sample market data','Demo · Eksempelkurser')}</span><a class="iv-enlarge" href="${preview}" data-enlarge>${icon('expand')}${t('Enlarge preview','Forstørr bildet')}</a></figcaption>
    </figure>
    <dialog class="iv-preview-dialog" aria-labelledby="iv-preview-title" aria-describedby="iv-preview-hint" data-zoomed="false"><div class="iv-dialog-bar"><h2 id="iv-preview-title">Terminal Pro · ${t('Read-only demo','Skrivebeskyttet demo')}</h2><div class="iv-dialog-controls"><button class="iv-dialog-zoom" type="button" data-preview-zoom aria-pressed="false" aria-controls="iv-preview-image">${t('Full size','Full størrelse')}</button><button class="iv-dialog-close" autofocus type="button">${icon('close')}${t('Close','Lukk')}</button></div></div><p id="iv-preview-hint">${t('Screenshot with fictional market data. In full size, use the arrow keys to explore the image. Escape closes the preview.','Skjermbilde med fiktive markedsdata. Bruk piltastene til å undersøke bildet i full størrelse. Escape lukker forhåndsvisningen.')}</p><div class="iv-dialog-image" id="iv-preview-image" tabindex="0" role="region" aria-label="${t('Terminal preview image','Forhåndsvisning av terminalen')}" aria-describedby="iv-preview-hint"><img src="${preview}" loading="lazy" decoding="async" alt="${t('Terminal Pro workspace at its original proportions.','Terminal Pro-arbeidsområdet i originale proporsjoner.')}" width="1440" height="675"></div></dialog>
  </div>`;
  const researchTopics = [
    ['companies',t('Companies','Selskaper'),t('US issuers, filings and financial statements','Amerikanske selskaper, meldinger og regnskap')],
    ['markets',t('Currencies','Valuta'),t('ECB daily reference rates','Daglige referansekurser fra ECB')],
    ['calendar',t('Economic calendar','Økonomisk kalender'),t('Scheduled US economic releases','Planlagte amerikanske publiseringer')]
  ];
  const quickFind = researchEntry ? `<dialog class="iv-quick-dialog" id="iv-quick-dialog" data-quick-dialog data-research-route="${research}" aria-labelledby="iv-quick-title">
    <div class="iv-quick-heading"><h2 id="iv-quick-title">${t('Search Invest','Søk i Invest')}</h2><form method="dialog"><button type="submit">${t('Close','Lukk')}</button></form></div>
    <form role="search" class="iv-quick-form"><label for="iv-quick-query">${t('Company, ticker or section','Selskap, ticker eller seksjon')}</label><input autofocus id="iv-quick-query" type="search" maxlength="80" autocomplete="off" spellcheck="false" placeholder="${t('Try Apple or currencies','Prøv Apple eller valuta')}"><button type="submit">${t('Open','Åpne')}</button></form>
    <p role="status" class="iv-quick-status" data-quick-status></p>
    <div data-quick-results class="iv-quick-results"></div>
  </dialog>` : '';
  const chapters = [
    ['platform','Terminal Pro'],
    ['research-overview',t('Research','Analyse')],
    ['plans',t('Plans','Abonnement')],
    ['systems',t('Systems','Systemer')],
    ['support',t('Support','Kundestøtte')]
  ];
  const chapterNav = `<nav class="iv-chapter-nav" aria-label="${t('On this page','På denne siden')}">${chapters.map(([id,label],index)=>`<a href="#${id}" aria-label="${label}"${index===0?' aria-current="location"':''}><span aria-hidden="true">${label}</span></a>`).join('')}</nav>`;
  const hero = `<section class="iv-market-opening" id="platform" aria-labelledby="iv-preview-heading">
    <div class="iv-market-sky" aria-hidden="true"><div class="iv-market-stars"></div><div class="iv-market-horizon"></div><div class="iv-market-light"></div></div>
    <div class="iv-wrap iv-market-stage" id="market-opening">
      <div class="iv-terminal-feature">
        <div class="iv-market-intro">
          <h1 id="iv-preview-heading">Terminal Pro</h1>
          <p>${t('Analyse charts, track your watchlist and follow market news in one workspace.','Analyser kursgrafer, følg overvåkingslisten din og les markedsnyheter på ett sted.')}</p>
          ${link(t('Open Terminal Pro','Åpne Terminal Pro'),terminal,'market-action')}
          <p class="iv-market-tagline">${t('Engineering the future of trading.','Vi utvikler fremtidens handelsteknologi.')}</p>
        </div>
        ${previewFigure}
      </div>
      <div class="iv-market-footer">
        <nav class="iv-market-links" aria-label="${t('Explore Invest','Utforsk Invest')}">
          ${link(liveMarketsLabel,liveMarkets,'market-link')}
          ${link(t('Research','Analyse'),research,'market-link')}
          ${link(leaguesLabel,leagues,'market-link')}
          ${link('Portfolio',portfolio,'market-link')}
        </nav>
        <button class="iv-market-motion" type="button" data-market-motion-toggle data-pause-label="${t('Pause motion','Sett bevegelse på pause')}" data-play-label="${t('Play motion','Start bevegelse')}" hidden>${t('Pause motion','Sett bevegelse på pause')}</button>
      </div>
    </div>
  </section>${chapterNav}`;
  const researchOverview = `<section class="iv-market-research" id="research-overview" aria-labelledby="iv-research-overview-title">
    <div class="iv-wrap iv-market-chapter">
      <div class="iv-market-research-copy">
        <h2 id="iv-research-overview-title">${t('Follow the source.','Se hva tallene bygger på.')}</h2>
        <p>${t('Read company filings, compare ECB reference rates and see the economic releases ahead.','Les selskapsmeldinger, sammenlign referansekurser fra ECB og se kommende nøkkeltall.')}</p>
        <ul class="iv-market-directory">${researchTopics.map(([id,label,text])=>`<li><a href="${research}#${id}"><strong>${label}</strong><span>${text}</span>${icon('arrow')}</a></li>`).join('')}</ul>
        ${link(t('2026 trading report','Handelsrapport 2026'),company+'report-2026/','market-report','external')}
      </div>
      <figure class="iv-market-emblem" aria-hidden="true"><img src="/assets/invest/nortivo-particle-mark.webp" width="640" height="640" loading="lazy" decoding="async" alt=""></figure>
    </div>
  </section>`;
  const researchPanel = (id, label) => `<section class="iv-research-panel" id="${id}" aria-labelledby="${id}-title">
    <h2 id="${id}-title">${label}</h2><div data-research-panel="${id}" data-initial-state>${t('Data loads when the research desk opens.','Data lastes når analysen åpnes.')}</div></section>`;
  const researchDesk = `<div class="iv-wrap iv-research-desk" data-research-desk data-research-route="${research}">
    <div class="iv-research-page-intro"><p class="iv-page-kicker">Nortivo Invest / ${t('Research','Analyse')}</p>
      <h1>${t('Market research','Markedsanalyse')}</h1>
      <p>${t('Company filings, currency reference rates and the dates behind the next economic releases.','Selskapsmeldinger, referansekurser og datoene for kommende økonomiske nøkkeltall.')}</p>
      <p class="iv-research-mode" data-research-mode hidden></p>
      ${link(t('Open Live Markets','Åpne live-markeder'),liveMarkets)}
    </div>
    <nav class="iv-research-jump" aria-label="${t('Research sections','Analyseseksjoner')}" >${researchTopics.map(([id,label])=>`<a href="#${id}">${label}</a>`).join('')}<a href="#sources">${t('Sources','Kilder')}</a></nav>
    <div class="iv-research-grid">
      <section class="iv-research-company" id="companies" aria-labelledby="companies-title">
        <h2 id="companies-title">${t('Companies','Selskaper')}</h2>
        <form class="iv-research-search" method="get" action="${research}" role="search" aria-label="${t('Find a company','Finn et selskap')}">
          <label for="research-symbol">${t('Company name or ticker','Selskapsnavn eller ticker')}</label>
          <div><input type="search" id="research-symbol" name="symbol" maxlength="80" autocomplete="off" spellcheck="false" placeholder="${t('e.g. AAPL or Apple','f.eks. AAPL eller Apple')}" disabled required><button type="submit" disabled>${t('Find company','Finn selskap')}</button></div>
        </form>
        <p class="iv-research-search-status" role="status" data-research-search-status></p>
        <ul class="iv-research-directory" data-research-directory aria-label="${t('Company directory','Selskapskatalog')}">${researchCompanies.map(({symbol,name,exchange,sourceUrl})=>`<li><a href="${escapeText(sourceUrl)}" data-research-symbol="${symbol}"><span class="iv-research-ticker">${symbol}</span><strong class="iv-research-company-name">${escapeText(name)}</strong><span class="iv-research-exchange">${escapeText(exchange)}</span></a></li>`).join('')}</ul>
        <section class="iv-company-result" id="company-detail" aria-labelledby="research-company-title" data-research-detail hidden>
          <h3 id="research-company-title" tabindex="-1"></h3>
          <div data-research-detail-panels></div>
        </section>
        <noscript><p>${t('Enable JavaScript to search the company directory and load data.','Aktiver JavaScript for å søke i selskapskatalogen og laste data.')}</p></noscript>
      </section>
      <aside class="iv-research-context" aria-label="${t('Market context','Markedskontekst')}">
        ${researchPanel('markets',t('Currency reference rates','Valutakurser'))}
        ${researchPanel('calendar',t('Next economic releases','Kommende nøkkeltall'))}
        ${researchPanel('news',t('Central bank releases','Sentralbankmeldinger'))}
      </aside>
    </div>
    <section class="iv-research-sources" id="sources" aria-labelledby="research-sources-title">
      <div><h2 id="research-sources-title">${t('Sources and coverage','Kilder og dekning')}</h2>
      <p>${t('Each panel shows its source and the date of the observation or release. Choose Oslo or New York time in the calendar. Trading data is available in Terminal Pro according to your access and provider coverage.','Hvert panel viser kilden og datoen for observasjonen eller publiseringen. Velg Oslo- eller New York-tid i kalenderen. Handelsdata finnes i Terminal Pro i henhold til tilgang og leverandørdekning.')}</p></div>
      <nav aria-label="${t('Primary research sources','Primærkilder for analyse')}"><a href="https://www.sec.gov/edgar/search/">SEC EDGAR</a><a href="https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html">ECB</a><a href="https://www.bls.gov/schedule/">US Bureau of Labor Statistics</a><a href="https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm">Federal Reserve</a></nav>
    </section>
  </div>`;
  const workflows = {
    portfolio:t('Keep a manual record of trades and holdings. Review transaction history, corrections and values in their original currencies.','Før handler og beholdninger manuelt. Se transaksjonshistorikk, korrigeringer og verdier i opprinnelig valuta.'),
    pro:t('Work with watchlists, price charts and strategy signals. Source, venue and freshness labels show what the connected provider can supply.','Arbeid med overvåkingslister, kursgrafer og strategisignaler. Kilde, handelsplass og tidsstempel viser hvilke data leverandøren tilbyr.')
  };
  const plans = `<section class="iv-section iv-wrap iv-home-plans" id="plans" aria-labelledby="platform-title"><div class="iv-section-heading"><div><h2 id="platform-title">${t('Two ways to work.','To måter å arbeide på.')}</h2><p>${t('Manual records or a market-analysis workspace. Choose the scope that fits your task.','Manuell føring eller et arbeidsområde for markedsanalyse. Velg omfanget som passer oppgaven.')}</p></div>${link(t('Compare plans and availability','Sammenlign abonnementer og tilgjengelighet'),pricing)}</div><div class="iv-plan-grid">${catalog.plans.map(plan => {
    const isPro = plan.tier === 'pro', {month,year} = plan.prices;
    const amount = price => new Intl.NumberFormat(lang==='nb'?'nb-NO':'en-US',{maximumFractionDigits:2}).format(price / 100);
    return `<article class="iv-plan"><div class="iv-plan-heading">${icon(isPro?'chart':'ledger')}<h3>${isPro?'Terminal Pro':'Portfolio'}</h3></div><p class="iv-plan-purpose">${isPro?t('Market analysis','Markedsanalyse'):t('Manual records','Manuell føring')}</p><p>${workflows[plan.tier]}</p><div class="iv-price"><div><b>${month.currency} ${amount(month.amount)}</b> / ${t('month','måned')}</div><span>${year.currency} ${amount(year.amount)} / ${t('year','år')} · ${t('equivalent to','tilsvarer')} ${year.currency} ${amount(year.monthlyEquivalent)} / ${t('month','måned')}</span></div><small data-plan-availability="${plan.tier}">${t('See plans for purchase availability.','Se kjøpstilgjengelighet på abonnementssiden.')}</small>${link(isPro?openTerminal:t('Explore Portfolio','Utforsk Portfolio'),isPro?terminal:portfolio)}</article>`;
  }).join('')}</div><p class="iv-fine">${t(`Annual subscriptions are billed upfront with a ${catalog.annualDiscountPercent}% discount. Paid workspace access and provider connections require separate permissions.`,`Årsabonnement betales på forskudd med ${catalog.annualDiscountPercent} % rabatt. Betalt tilgang og leverandørtilkoblinger krever egne tillatelser.`)}</p></section>`;
  const systemInputs = {bot:t('Useful starting points: crypto pairs, signal sources, entry and exit rules, and limits for stopping the bot.','Nyttige utgangspunkt: kryptopar, signalkilder, regler for inngang og utgang, og grenser for å stoppe boten.'),engine:t('Useful starting points: markets, data feeds, strategy logic and the integrations the engine needs to support.','Nyttige utgangspunkt: markeder, datastrømmer, strategilogikk og tilkoblingene motoren skal støtte.')};
  const systems = `<section class="iv-offering" id="systems"><div class="iv-wrap"><div class="iv-services"><div class="iv-system-intro"><h2>${t('From an idea to a testable system.','Fra idé til testbart system.')}</h2><p>${t('A development request is a separate path from the subscription workspaces. Start with the task; define the technical scope together.','En utviklingsforespørsel er en egen vei, adskilt fra abonnementsområdene. Start med oppgaven; avklar det tekniske omfanget sammen.')}</p></div><div class="iv-service-list">${['bot','engine'].map(kind=>`<article><div><h3>${serviceNames[kind]}</h3><p>${serviceDescriptions[kind]}</p><p class="iv-scope-inputs">${systemInputs[kind]}</p></div>${link(kind==='bot'?t('Request a crypto bot','Forespør kryptobot'):t('Request a trading engine','Forespør handelsmotor'),base+'systems/'+kind+'/','primary')}</article>`).join('')}
    <p class="iv-service-note">${t('We scope each request before development starts. Submitting a brief does not activate trading.','Vi avklarer omfanget før utviklingen starter. En forespørsel aktiverer ikke handel.')}</p></div></div>
    <ol class="iv-request-process" aria-label="${t('From request to proposal','Fra forespørsel til tilbud')}"><li><b>${t('Describe the idea','Beskriv ideen')}</b><span>${t('Use the dedicated request page to explain the task and what you already know.','Bruk forespørselssiden til å forklare oppgaven og det du allerede vet.')}</span></li><li><b>${t('Clarify the scope','Avklar omfanget')}</b><span>${t('Review data, rules, integrations and risk assumptions before development.','Gå gjennom data, regler, tilkoblinger og risikoforutsetninger før utvikling.')}</span></li><li><b>${t('Evaluate the next step','Vurder neste steg')}</b><span>${t('Discuss a proposal and how the system would be tested. No trading is activated.','Diskuter et tilbud og hvordan systemet skal testes. Ingen handel aktiveres.')}</span></li></ol>
    <a class="iv-invite" id="request" href="${request}"><b>${t('Still defining your requirements?','Er kravene fortsatt uavklarte?')}</b><span aria-hidden="true"></span><strong>${t('Start a project request','Start en prosjektforespørsel')} ${icon('arrow')}</strong></a></div></section>`;
  const resources = `<aside class="iv-section iv-wrap iv-resources" aria-label="${t('Research and related services','Analyse og tilknyttede tjenester')}">
    <section><h2>${t('Research and guidance.','Analyse og veiledning.')}</h2><p>${t('Discuss a market, a method or a risk assumption. Our research and educational guides cover how strategies work and their limitations. Personalized investment recommendations fall outside this service.','Still spørsmål om et marked, en metode eller en risikoforutsetning. Våre analyser og guider forklarer hvordan strategier virker og hvilke begrensninger de har. Tjenesten omfatter ikke personlige investeringsanbefalinger.')}</p>
    ${link(t('Discuss a research question','Still et analysespørsmål'),base+'support/','link','arrow','data-nortivo-chat-launch data-nortivo-topic="research"')}</section>
    <section class="iv-related-company"><h2>KORVNT</h2><p>${t('Nortivo’s daughter company is developing services for cybersecurity, websites, account security and assistance after cybercrime. Its security framework also supports Nortivo’s applications.','Nortivos datterselskap utvikler tjenester for cybersikkerhet, nettsteder, kontosikkerhet og bistand etter nettkriminalitet. Sikkerhetsrammeverket brukes også i Nortivos applikasjoner.')}</p>${link(t('Explore KORVNT','Utforsk KORVNT'),security,'link','external')}</section>
  </aside>`;
  const homeHelp = `<section class="iv-section iv-home-help" id="support" aria-labelledby="home-help-title"><div class="iv-wrap iv-grid">
    <div class="iv-five"><h2 id="home-help-title">${t('The right next step.','Riktig neste steg.')}</h2><p>${t('Choose the help you need. Support conversations keep sent messages and replies together in this browser.','Velg hjelpen du trenger. Supportsamtalen samler sendte meldinger og svar i denne nettleseren.')}</p><p class="iv-help-privacy">${t('Leave private keys, passwords and financial records out of your message.','Utelat private nøkler, passord og økonomiske opplysninger fra meldingen.')}</p></div>
    <div class="iv-seven"><nav class="iv-help-paths" aria-label="${t('Support and requests','Kundestøtte og forespørsler')}">
    <a href="${base}support/" data-nortivo-chat-launch><span><b>${t('Account or workspace help','Hjelp med konto eller arbeidsområde')}</b><small>${t('Open or continue a support conversation.','Åpne eller fortsett en supportsamtale.')}</small></span>${icon('arrow')}</a>
    <a href="${request}"><span><b>${t('A new development request','Et nytt utviklingsoppdrag')}</b><small>${t('Describe a bot, an engine or another system.','Beskriv en bot, en motor eller et annet system.')}</small></span>${icon('arrow')}</a>
    <a href="${request}#track"><span><b>${t('Track a development request','Spor en utviklingsforespørsel')}</b><small>${t('Return to the brief and its recorded updates.','Gå tilbake til prosjektbeskrivelsen og oppdateringene.')}</small></span>${icon('arrow')}</a>
    <a href="${base}support/#questions"><span><b>${t('Common questions','Vanlige spørsmål')}</b><small>${t('Accounts, plans, data and separate trading permissions.','Kontoer, abonnementer, data og separate handelstillatelser.')}</small></span>${icon('arrow')}</a>
    </nav><div hidden><div data-nortivo-chat></div></div></div></div></section>`;
  const faq = [
    [t('What does a free account include?','Hva følger med en gratis konto?'),t('A verified account gives you an identity for account settings and supported customer services. Paid workspace access depends on the permissions on your account. An eligible owner can open either workspace directly.','En bekreftet konto gir deg tilgang til kontoinnstillinger og tilgjengelige kundetjenester. Tilgang til betalte arbeidsområder avhenger av rettighetene på kontoen. Eiere med tildelt tilgang kan åpne begge arbeidsområdene direkte.')],
    [t('When can I purchase a plan?','Når kan jeg kjøpe et abonnement?'),t('The plans page checks billing readiness. Prices are in USD and yearly charges are paid in advance. Checkout opens only when the payment integration is ready.','Abonnementssiden kontrollerer om betaling er tilgjengelig. Prisene er i USD, og årsabonnement betales på forskudd. Kassen åpnes når betalingsløsningen er klar.')],
    [t('Which market tools are available?','Hvilke markedsverktøy er tilgjengelige?'),t('The terminal shows the selected provider, coverage and timestamps. News, calendar, AI, brokerage and execution each depend on their own connection and permissions.','Terminalen viser valgt leverandør, dekning og tidsstempel. Nyheter, kalender, KI, megler og ordreutførelse har hver sine tilkoblinger og tillatelser.')],
    [t('What happens after a project request?','Hva skjer etter en prosjektforespørsel?'),t('An operator can review your brief, clarify requirements and discuss a proposal. The request alone creates no order or delivery commitment.','En operatør kan vurdere beskrivelsen, avklare krav og diskutere et tilbud. Forespørselen alene gir ingen bestilling eller leveringsavtale.')],
    [t('How do I follow a support conversation?','Hvordan følger jeg en supportsamtale?'),t('Open Support in the same browser to read sent messages and replies in your conversation history.','Åpne Kundestøtte i samme nettleser for å lese sendte meldinger og svar i samtalehistorikken.')],
    [t('Does signing in authorize trading?','Gir innlogging tillatelse til handel?'),t('Live execution requires separate broker authorization, trading permissions and enabled release controls. Exploring the sample or requesting a system places no orders.','Reell handel krever separat meglerautorisasjon, handelstillatelser og aktiverte kontroller. Du kan utforske eksemplet eller be om et system uten å legge inn ordrer.')]
  ];
  const faqs = `<section class="iv-section iv-wrap iv-grid" id="questions"><div class="iv-five"><h2>${t('Common questions.','Vanlige spørsmål.')}</h2></div><div class="iv-seven iv-faq">${faq.map(([q,a])=>`<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div></section>`;

  const homeAssets = '<link rel="stylesheet" href="/assets/invest/home-refinement.css"><script defer src="/assets/invest/home-refinement.js"></script>';
  const researchStyles = '<link rel="stylesheet" href="/assets/invest/research.css">';
  const researchScript = '<script type="module" src="/assets/invest/research.js"></script>';
  const fieldStyles = '<link rel="stylesheet" href="/assets/market-edition-type.css"><link rel="stylesheet" href="/assets/invest/field-interiors.css">';
  const sectionStyles = page==='home'
    ? '<link rel="stylesheet" href="/assets/invest/market-stage.css">'
    : '<link rel="stylesheet" href="/assets/invest-sections.css">';
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#08090b"><meta name="description" content="${desc}"><title>${title} — Nortivo Invest</title><link rel="canonical" href="https://invest.nortivo.no${base}${path}"><link rel="alternate" hreflang="en" href="https://invest.nortivo.no/en/${path}"><link rel="alternate" hreflang="nb" href="https://invest.nortivo.no/nb/${path}"><link rel="icon" type="image/png" href="${logo}"><link rel="stylesheet" href="/assets/invest/public.css"><link rel="stylesheet" href="/assets/workflows.css">${page==='home'?homeAssets:''}${researchEntry?researchStyles+researchScript:''}${fieldStyles}${sectionStyles}${page==='home'?'':'<link rel="stylesheet" href="/assets/invest/interiors.css?v=1"><script defer src="/assets/invest/interior-motion.js?v=1"></script>'}<script defer src="/assets/invest/public.js"></script>${page==='research'?'':'<script type="module" src="/assets/workflows.js"></script>'}</head><body class="iv-site ${dedicated?'iv-workspace-page':page==='home'?'iv-home':page==='research'?'iv-research-page':'iv-support-page'} iv-field">${header}<main id="main">${page==='home'?hero+researchOverview+plans+systems+resources+homeHelp:page==='research'?researchDesk:page==='support'?support+faqs:requestSection}</main>${footer}${quickFind}</body></html>\n`;
}


