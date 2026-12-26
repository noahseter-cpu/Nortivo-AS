import { workspacePreviewDialog, workspacePreviewDimensions, workspacePreviewUrl } from '../../dist/assets/invest/workspace-preview.mjs';
import { researchCompanies } from '../../dist/assets/invest/research-directory.mjs';

const logo = '/assets/brand/nortivo-approved.png';
const marketArrow = '<svg class="iv-long-arrow" width="64" height="10" viewBox="0 0 64 10" aria-hidden="true"><path d="M0 5h62M57 1l5 4-5 4" fill="none" stroke="currentColor" stroke-width="1"/></svg>';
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
export function investPage(lang, page) {
  const t = (en, nb) => lang === 'nb' ? nb : en;
  const base = `/${lang}/`, company = `https://nortivo.no${base}`, security = `https://korvnt.no${base}`;
  const path = page === 'home' ? '' : ['support','request','research'].includes(page) ? page+'/' : `systems/${page}/`;
  const terminal = base+'terminal/', portfolio = base+'portfolio/', pricing = base+'pricing/';
  const preview = workspacePreviewUrl(lang);
  const request = base+'request/';
  const research = base+'research/';
  const liveMarkets = security+'live-markets/';
  const liveMarketsLabel = t('Live Markets','Live-markeder');
  const leagues = '/leagues/';
  const leaguesLabel = t('Trading Leagues','Handelsligaer');
  const researchEntry = page === 'home' || page === 'research';
  const dedicated = ['bot','engine','request'].includes(page);
  const account = portfolio+'?tab=account&amp;workspace=terminal';
  const title = {home:'Terminal Pro',research:t('Market research','Markedsanalyse'),bot:t('Custom crypto bots','Skreddersydde kryptoboter'),engine:t('Custom trading engines','Skreddersydde handelsmotorer'),support:t('Customer support','Kundestøtte'),request:t('Custom system request','Prosjektforespørsel')}[page];
  const desc = {
    home:t('Open Terminal Pro for charts, watchlists and market news. Find company filings, exchange rates and your portfolio.','Åpne Terminal Pro for kursgrafer, overvåkingslister og markedsnyheter. Finn selskapsrapporter, valutakurser og porteføljen din.'),
    research:t('Look up US companies, read their filings and compare currency rates alongside upcoming economic releases.','Finn amerikanske selskaper, les innrapporterte tall og se valutakurser og kommende nøkkeltall.'),
    support:t('Get help with your Nortivo Invest account, workspace or project request.','Få hjelp med Nortivo Invest-kontoen, arbeidsområdet eller prosjektforespørselen din.'),
    request:t('Describe the task and requirements for a custom system or track an existing request.','Beskriv oppgaven og kravene til et skreddersydd system, eller følg en eksisterende forespørsel.'),
    bot:t('Specify markets, signals and risk limits for a custom crypto bot.','Beskriv markeder, signaler og risikogrenser for en skreddersydd kryptobot.'),
    engine:t('Specify market data, strategy rules and integrations for a trading engine.','Beskriv markedsdata, strategiregler og integrasjoner for en handelsmotor.')
  }[page];
  const link = (label, url, style = 'link', glyph = 'arrow', attrs='') => `<a class="iv-${style}" href="${url}" ${attrs}>${label}${glyph ? icon(glyph) : ''}</a>`;
  const editorialLink = (label, url) => `<a class="iv-link iv-editorial-link" href="${url}"><span>${label}</span>${marketArrow}</a>`;
  const brand = `<div class="iv-brand-pair"><a class="iv-brand" href="https://nortivo.no/" aria-label="Nortivo"><img src="${logo}" alt="" width="40" height="40"><b>NORTIVO</b></a><a class="iv-invest-home" href="${base}"${page === 'home' ? ' aria-current="page"' : ''}>Invest</a></div>`;
  const langSwitch = `<div class="iv-lang" aria-label="${t('Language','Språk')}">${['nb','en'].map(l => `<a href="/${l}/${path}" lang="${l}" hreflang="${l}"${l === lang ? ' aria-current="true"' : ''}>${l==='nb'?'NO':'EN'}</a>`).join('')}</div>`;
  const navlinks = [
    [t('Research','Analyse'),'https://nortivo.no/research-map/'],
    [t('Tools','Verktøy'),'https://nortivo.no/tools-map/'],
    [t('Portfolio','Portefølje'),portfolio],
    [t('Plans','Abonnementer'),pricing]
  ].map(([label,href])=>`<a href="${href}">${label}</a>`).join('');
  const openTerminal = t('Open terminal','Åpne terminalen');
  const accountLabel=t('Account','Konto');
  const searchAccess=researchEntry? `<button hidden class="iv-quick-find" type="button" data-quick-find aria-haspopup="dialog" aria-controls="iv-quick-dialog" aria-keyshortcuts="Control+K Meta+K /" aria-label="${t('Search Invest','Søk i Invest')}">${icon('search')}<span>${t('Search','Søk')}</span><kbd aria-hidden="true">/</kbd></button>`:'';
  const navigationLabel = t('Explore Nortivo Invest','Utforsk Nortivo Invest');
  const fallbackLinks = `${navlinks}<a href="${account}">${accountLabel}</a>${link(openTerminal,terminal,'primary',null)}`;
  const fallbackNavigation=researchEntry
    ? `<nav class="iv-fallback-nav iv-wrap" aria-label="${navigationLabel}">${fallbackLinks}</nav>`
    : `<noscript><nav class="iv-mobile-noscript iv-wrap" aria-label="${navigationLabel}">${fallbackLinks}</nav></noscript>`;
  const header = `<a class="iv-skip" href="#main">${t('Skip to content','Hopp til innhold')}</a>
<header class="iv-header"><div class="iv-wrap iv-header-inner">${brand}<nav class="iv-nav" aria-label="${t('Main navigation','Hovedmeny')}">${navlinks}</nav><div class="iv-tools">${searchAccess}${langSwitch}<a class="iv-account" href="${account}">${accountLabel}</a>${page==='home'?'':link(openTerminal,terminal,'header-action',null)}<button class="iv-menu-button" type="button" aria-expanded="false" aria-controls="iv-mobile-nav">${icon('menu')}<span>${t('Menu','Meny')}</span></button></div></div><nav hidden class="iv-mobile-nav iv-wrap" id="iv-mobile-nav" aria-label="${t('Mobile navigation','Mobilmeny')}">${navlinks}<a href="${account}">${accountLabel}</a>${link(openTerminal,terminal,'primary','external')}</nav>${fallbackNavigation}</header>`;
  const footer = `<footer class="iv-colophon"><div class="iv-wrap"><small>© 2026 Nortivo</small><nav aria-label="${t('Footer navigation','Bunnmeny')}"><a href="${security}">KORVNT</a><a href="${company}report-2026/">${t('Trading report','Handelsrapport')}</a><a href="${base}support/#questions">${t('Help','Hjelp')}</a><a href="${company}privacy/">${t('Privacy','Personvern')}</a></nav></div></footer>`;
  const serviceNames = {bot:t('AI-assisted crypto bot','KI-assistert kryptobot'),engine:t('Custom trading engine','Egen handelsmotor')};
  const serviceDescriptions = {
    bot:t('Define the signals, strategy rules and risk controls your crypto bot should use.','Beskriv signalene, strategireglene og risikogrensene kryptoboten skal bruke.'),
    engine:t('Scope an engine around your market data, strategy and required integrations.','En skreddersydd motor for dine markedsdata, din strategi og nødvendige integrasjoner.')
  };
  const chatMount = `<div data-nortivo-chat></div><noscript>${t('Enable JavaScript to open your conversation.','Aktiver JavaScript for å åpne samtalen.')}</noscript>`;
  const support = `<section class="iv-wrap iv-support-opening" id="support" aria-labelledby="support-title">
    <header class="iv-support-mast"><canvas class="iv-section-canvas" data-nortivo-sky data-sky-drift aria-hidden="true"></canvas>
      <p class="iv-page-kicker">Nortivo Invest</p>
      <h1 id="support-title">${t('Invest support','Invest kundestøtte')}</h1>
      <p class="iv-lead">${t('Message the team about your account, workspace or project.','Send teamet en melding om kontoen, arbeidsområdet eller prosjektet ditt.')}</p>
    </header>
    <div class="iv-support-desk">
      <div class="iv-support-conversation">${chatMount}</div>
      <nav class="iv-support-shortcuts" aria-label="${t('Account and project help','Hjelp med konto og prosjekt')}">
        <h2>${t('Account and projects','Konto og prosjekter')}</h2>
        ${editorialLink(t('Account access','Kontotilgang'),portfolio+'?auth=login')}
        ${editorialLink(t('Plans and availability','Abonnementer og tilgjengelighet'),pricing)}
        ${editorialLink(t('Track a project request','Følg en prosjektforespørsel'),request+'#track')}
        ${editorialLink(t('Common questions','Vanlige spørsmål'),'#questions')}
      </nav>
    </div>
  </section>`;
  const requestTitle = {
    bot:t('Describe your crypto bot.','Beskriv kryptoboten din.'),
    engine:t('Describe your trading engine.','Beskriv handelsmotoren din.'),
    request:t('Describe your system.','Beskriv systemet ditt.')
  };
  const briefDescriptions = {...serviceDescriptions, request:t('Choose the type of system and describe what it should do.','Velg systemtype og beskriv hva systemet skal gjøre.')};
  const briefText = values => Object.entries(values).map(([kind, value]) => `data-${kind}="${escapeText(value)}"`).join(' ');
  const requestSection = `<section class="iv-spec" data-brief-kind="${page}" id="request" aria-labelledby="request-title">
    <header class="iv-spec-head">
      <canvas class="iv-section-canvas" data-nortivo-sky data-sky-drift aria-hidden="true"></canvas>
      <div class="iv-wrap">
        <p class="iv-page-kicker">Nortivo Invest / ${t('Systems','Systemer')}</p>
        <h1 id="request-title" data-brief-text ${briefText(requestTitle)}>${requestTitle[page]}</h1>
        <p class="iv-spec-intro" data-brief-text ${briefText(briefDescriptions)}>${briefDescriptions[page]}</p>
        ${editorialLink(t('Track an existing request','Følg en eksisterende forespørsel'),'#track')}
      </div>
    </header>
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
  const { width, height } = workspacePreviewDimensions[lang];
  const hero = `<section class="iv-market-opening" id="platform" aria-labelledby="iv-preview-heading">
    <canvas data-nortivo-sky data-sky-drift aria-hidden="true"></canvas>
    <div class="iv-wrap iv-market-stage" id="market-opening">
      <div class="iv-market-intro">
        <h1 id="iv-preview-heading">Terminal Pro</h1>
        <p>${t('Probabilistic θ Cloud charts, 4,096-path scenario analytics and risk-first execution.','Probabilistiske θ Cloud-grafer, scenarioanalyse med 4 096 forløp og risikostyrt utførelse.')}</p>
        <a class="iv-terminal-go nortivo-graphite-action" href="${terminal}">${t('Open Terminal Pro','Åpne Terminal Pro')}${marketArrow}</a>
      </div>
      <a class="iv-workspace-preview" href="${preview}" data-enlarge aria-label="${t('Enlarge the Terminal Pro screenshot','Forstørr skjermbildet av Terminal Pro')}">
        <img src="${preview}" width="${width}" height="${height}" fetchpriority="high" alt="${t('Terminal Pro with a watchlist, price chart, market news, trading engine and risk panels.','Terminal Pro med overvåkingsliste, kursgraf, markedsnyheter, handelsmotor og risikopaneler.')}">
        <span class="iv-preview-caption"><span>${t('Sample data','Eksempeldata')}</span><span>${icon('expand')}${t('Enlarge screenshot','Forstørr bildet')}</span></span>
      </a>
    </div>
  </section>`;
  const directory = `<nav class="iv-invest-directory iv-wrap" aria-label="${t('Invest directory','Verktøy i Invest')}">
    <section><h2>${t('Markets','Markeder')}</h2>
      <a href="${liveMarkets}">${liveMarketsLabel}</a>
      <a href="${leagues}">${leaguesLabel}</a>
      <a href="${research}">${t('Research desk','Markedsanalyse')}</a>
    </section>
    <section id="research-overview"><h2>${t('Market data','Markedsdata')}</h2>
      <a href="${research}#companies">${t('Company filings','Selskapsrapporter')}</a>
      <a href="${research}#markets">${t('Exchange rates','Valutakurser')}</a>
      <a href="${research}#calendar">${t('Economic calendar','Økonomisk kalender')}</a>
    </section>
    <section><h2>${t('Account','Konto')}</h2>
      <a href="${portfolio}">${t('My portfolio','Min portefølje')}</a>
      <a href="${portfolio}?auth=signup">${t('Create account','Opprett konto')}</a>
      <a href="${pricing}" id="plans">${t('Plans and pricing','Abonnement og priser')}</a>
      <a href="${base}support/" id="support" data-nortivo-chat-launch>${t('Contact support','Kontakt kundestøtte')}</a>
    </section>
    <section id="systems"><h2>${t('Custom systems','Egne systemer')}</h2>
      <a href="${base}systems/bot/">${t('Crypto bot','Kryptobot')}</a>
      <a href="${base}systems/engine/">${t('Trading engine','Handelsmotor')}</a>
      <a href="${request}" id="request">${t('Request a system','Send en forespørsel')}</a>
      <a href="${request}#track">${t('Track a request','Følg en forespørsel')}</a>
    </section>
  </nav><div hidden><div data-nortivo-chat></div></div>`;
  const researchPanel = (id, label) => `<section class="iv-research-panel" id="${id}" aria-labelledby="${id}-title">
    <h2 id="${id}-title">${label}</h2><div data-research-panel="${id}" data-initial-state>${t('Data loads when the research desk opens.','Data lastes når analysen åpnes.')}</div></section>`;
  const sectionLinks = [...researchTopics, ['sources',t('Sources','Kilder'),t('Coverage and release calendars','Dekning og publiseringskalendere')]];
  const researchDesk = `<div class="iv-wrap iv-research-desk" data-research-desk data-research-route="${research}">
    <div class="iv-research-lead">
      <canvas class="iv-section-canvas" data-nortivo-sky data-sky-drift aria-hidden="true"></canvas>
      <div class="iv-research-page-intro"><p class="iv-page-kicker">Nortivo Invest / ${t('Research','Analyse')}</p>
        <h1>${t('Market research','Markedsanalyse')}</h1>
        <p>${t('Read company filings, check currency reference rates and find upcoming economic releases.','Les selskapsmeldinger, sjekk referansekurser og finn kommende økonomiske nøkkeltall.')}</p>
        <p class="iv-research-mode" data-research-mode hidden></p>
        ${editorialLink(t('Open Live Markets','Åpne live-markeder'),liveMarkets)}
      </div>
      <nav class="iv-research-jump" aria-label="${t('Research sections','Analyseseksjoner')}">
        ${sectionLinks.map(([id,label,detail])=>`<a href="#${id}"><span><strong>${label}</strong><small>${detail}</small></span>${marketArrow}</a>`).join('')}
      </nav>
    </div>
    <div class="iv-research-grid">
      <section class="iv-research-company" id="companies" aria-labelledby="companies-title">
        <h2 id="companies-title">${t('Companies','Selskaper')}</h2>
        <form class="iv-research-search" method="get" action="${research}" role="search" aria-label="${t('Find a company','Finn et selskap')}">
          <label for="research-symbol">${t('Company name or ticker','Selskapsnavn eller ticker')}</label>
          <div><input type="search" id="research-symbol" name="symbol" maxlength="80" autocomplete="off" spellcheck="false" placeholder="${t('e.g. AAPL or Apple','f.eks. AAPL eller Apple')}" disabled required><button type="submit" disabled>${icon('search')}<span>${t('Find company','Finn selskap')}</span></button></div>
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
      <nav aria-label="${t('Primary research sources','Primærkilder for analyse')}"><a href="https://www.sec.gov/edgar/search/">SEC EDGAR</a><a href="https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html">ECB</a><a href="https://www.bls.gov/schedule/">US Bureau of Labor Statistics</a><a href="https://www.bea.gov/news/schedule">US Bureau of Economic Analysis</a><a href="https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm">Federal Reserve</a></nav>
    </section>
  </div>`;
  const faq = [
    [t('What does a free account include?','Hva følger med en gratis konto?'),t('A verified account gives you an identity for account settings and supported customer services. Paid workspace access depends on the permissions on your account. An eligible owner can open either workspace directly.','En bekreftet konto gir deg tilgang til kontoinnstillinger og tilgjengelige kundetjenester. Tilgang til betalte arbeidsområder avhenger av rettighetene på kontoen. Eiere med tildelt tilgang kan åpne begge arbeidsområdene direkte.')],
    [t('When can I purchase a plan?','Når kan jeg kjøpe et abonnement?'),t('The plans page checks billing readiness. Prices are in USD and yearly charges are paid in advance. Checkout opens only when the payment integration is ready.','Abonnementssiden kontrollerer om betaling er tilgjengelig. Prisene er i USD, og årsabonnement betales på forskudd. Kassen åpnes når betalingsløsningen er klar.')],
    [t('Which market tools are available?','Hvilke markedsverktøy er tilgjengelige?'),t('The terminal shows the selected provider, coverage and timestamps. News, calendar, AI, brokerage and execution each depend on their own connection and permissions.','Terminalen viser valgt leverandør, dekning og tidsstempel. Nyheter, kalender, KI, megler og ordreutførelse har hver sine tilkoblinger og tillatelser.')],
    [t('What happens after a project request?','Hva skjer etter en prosjektforespørsel?'),t('An operator can review your brief, clarify requirements and discuss a proposal. The request alone creates no order or delivery commitment.','En operatør kan vurdere beskrivelsen, avklare krav og diskutere et tilbud. Forespørselen alene gir ingen bestilling eller leveringsavtale.')],
    [t('How do I follow a support conversation?','Hvordan følger jeg en supportsamtale?'),t('Open Support in the same browser to read sent messages and replies in your conversation history.','Åpne Kundestøtte i samme nettleser for å lese sendte meldinger og svar i samtalehistorikken.')],
    [t('Does signing in authorize trading?','Gir innlogging tillatelse til handel?'),t('Live execution requires separate broker authorization, trading permissions and enabled release controls. Exploring the sample or requesting a system places no orders.','Reell handel krever separat meglerautorisasjon, handelstillatelser og aktiverte kontroller. Du kan utforske eksemplet eller be om et system uten å legge inn ordrer.')]
  ];
  const faqs = `<section class="iv-section iv-wrap iv-grid" id="questions"><div class="iv-five"><h2>${t('Common questions.','Vanlige spørsmål.')}</h2></div><div class="iv-seven iv-faq">${faq.map(([q,a])=>`<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div></section>`;

  const homeAssets = '<link rel="stylesheet" href="/assets/invest/workspace-preview.css?v=7"><link rel="stylesheet" href="/assets/invest/home-refinement.css?v=2"><script defer src="/assets/invest/home-refinement.js"></script><script type="module" src="/assets/invest/scene-motion.js?v=masthead-2"></script>';
  const researchStyles = '<link rel="stylesheet" href="/assets/invest/research.css?v=3">';
  const researchScript = '<script type="module" src="/assets/invest/research.js?v=2"></script>';
  const fieldStyles = '<link rel="stylesheet" href="/assets/market-edition-type.css"><link rel="stylesheet" href="/assets/invest/field-interiors.css?v=8">';
  const sectionStyles = page==='home'
    ? '<link rel="stylesheet" href="/assets/invest/market-stage.css?v=9">'
    : '<link rel="stylesheet" href="/assets/invest-sections.css?v=4">';
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#08090b"><meta name="description" content="${desc}"><title>${title} — Nortivo Invest</title><link rel="canonical" href="https://invest.nortivo.no${base}${path}"><link rel="alternate" hreflang="en" href="https://invest.nortivo.no/en/${path}"><link rel="alternate" hreflang="nb" href="https://invest.nortivo.no/nb/${path}"><link rel="icon" type="image/png" href="${logo}"><link rel="stylesheet" href="/assets/invest/public.css"><link rel="stylesheet" href="/assets/workflows.css">${page==='home'?homeAssets:''}${researchEntry?researchStyles+researchScript:''}${fieldStyles}${sectionStyles}${page==='home'?'':'<link rel="stylesheet" href="/assets/invest/interiors.css?v=8"><script defer src="/assets/invest/interior-motion.js?v=1"></script><script type="module" src="/assets/invest/scene-motion.js?v=masthead-2"></script>'}<script type="module" src="/assets/invest/public.js"></script>${page==='research'?'':'<script type="module" src="/assets/workflows.js"></script>'}</head><body class="iv-site ${dedicated?'iv-workspace-page':page==='home'?'iv-home':page==='research'?'iv-research-page':'iv-support-page'} iv-field">${header}<main id="main">${page==='home'?hero+directory+workspacePreviewDialog(lang):page==='research'?researchDesk:page==='support'?support+faqs:requestSection}</main>${footer}${quickFind}</body></html>\n`;
}


