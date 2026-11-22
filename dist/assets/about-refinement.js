(() => {
  'use strict';
  const page = document.querySelector('body.nt-site[data-page="about"]');
  if (!page) return;
  const copy = {"en":{"aboutRefine.thinking":"Investment thinking.","aboutRefine.discipline":"Engineering discipline.","aboutRefine.method1":"Define the question.","aboutRefine.method1Text":"Set the research question or the rules the software needs to follow.","aboutRefine.method2":"Identify the assumptions.","aboutRefine.method2Text":"Establish the available data, its limits and the assumptions behind the test.","aboutRefine.method3":"Build and evaluate.","aboutRefine.method3Text":"Develop the software and examine how it behaves under those assumptions.","aboutRefine.method4":"Explain the result.","aboutRefine.method4Text":"Show what the result establishes, together with its limitations.","aboutRefine.workLead":"Software you can inspect. Methods you can follow. Clear distinctions between a product, a test and a demonstration.","aboutRefine.arcStatus":"Personal software · Private testing","aboutRefine.arcCaption":"Actual app screenshot · Norwegian interface · Empty test view","aboutRefine.luneStatus":"Website design · Fictional restaurant demonstration","aboutRefine.luneCaption":"Illustration from the fictional restaurant demonstration","aboutRefine.investText":"The public entry point to Terminal Pro, manual Portfolio records and separately scoped development requests.","aboutRefine.investLink":"Explore Nortivo Invest","aboutRefine.korvntText":"Nortivo’s daughter company developing cybersecurity, website and incident-support services. Scope and availability are assessed individually.","aboutRefine.korvntLink":"Meet KORVNT","aboutRefine.footerExplore":"Explore","aboutRefine.footerContact":"Contact","aboutRefine.footerCompany":"Company"},"nb":{"aboutRefine.thinking":"Investerings­tenkning.","aboutRefine.discipline":"Teknisk disiplin.","aboutRefine.method1":"Definer spørsmålet.","aboutRefine.method1Text":"Avklar analysespørsmålet eller reglene programvaren skal følge.","aboutRefine.method2":"Avklar antakelsene.","aboutRefine.method2Text":"Kartlegg dataene som er tilgjengelige, begrensningene og antakelsene bak testen.","aboutRefine.method3":"Bygg og evaluer.","aboutRefine.method3Text":"Utvikle programvaren og undersøk hvordan den fungerer med disse antakelsene.","aboutRefine.method4":"Forklar resultatet.","aboutRefine.method4Text":"Vis hva resultatet forteller, sammen med begrensningene.","aboutRefine.workLead":"Programvare du kan undersøke. Metoder du kan følge. Tydelige skiller mellom et produkt, en test og en demonstrasjon.","aboutRefine.arcStatus":"Personlig programvare · Privat testing","aboutRefine.arcCaption":"Ekte appskjermbilde · Norsk grensesnitt · Tom testvisning","aboutRefine.luneStatus":"Nettsidedesign · Fiktiv restaurantdemo","aboutRefine.luneCaption":"Illustrasjon fra den fiktive restaurantdemoen","aboutRefine.investText":"Den offentlige inngangen til Terminal Pro, manuelle porteføljeoppføringer og egne utviklingsforespørsler.","aboutRefine.investLink":"Utforsk Nortivo Invest","aboutRefine.korvntText":"Nortivos datterselskap som utvikler tjenester for cybersikkerhet, nettsteder og hjelp etter hendelser. Omfang og tilgjengelighet vurderes individuelt.","aboutRefine.korvntLink":"Bli kjent med KORVNT","aboutRefine.footerExplore":"Utforsk","aboutRefine.footerContact":"Kontakt","aboutRefine.footerCompany":"Selskapet"}};
  window.Nortivo?.register(copy);

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const ease = getComputedStyle(page).getPropertyValue('--ease-out').trim() || 'cubic-bezier(.23,1,.32,1)';
  const details = page.querySelector('.interior-bio');
  const summary = details?.querySelector('summary');
  const content = details?.querySelector('.about-disclosure-content');
  let disclosureMotion = null;
  let targetOpen = Boolean(details?.open);
  function settleDisclosure() {
    const previous = disclosureMotion;
    disclosureMotion = null;
    previous?.cancel();
    if (!details) return;
    details.open = targetOpen;
    delete details.dataset.animating;
  }
  if (details && summary && content) {
    summary.addEventListener('click', event => {
      // Keep the native details semantics; only pointer transitions get motion.
      event.preventDefault();
      const from = details.getBoundingClientRect().height;
      targetOpen = !targetOpen;
      const previous = disclosureMotion;
      disclosureMotion = null;
      previous?.cancel();
      if (reducedMotion.matches || event.detail === 0 || !details.animate) {
        settleDisclosure();
        return;
      }
      details.open = true;
      const box = getComputedStyle(details);
      const borders = parseFloat(box.borderTopWidth) + parseFloat(box.borderBottomWidth);
      const collapsed = summary.getBoundingClientRect().height + borders;
      const expanded = collapsed + content.getBoundingClientRect().height;
      details.dataset.animating = 'true';
      const current = details.animate([
        {height: from + 'px'},
        {height: (targetOpen ? expanded : collapsed) + 'px'},
      ], {duration: 200, easing: ease});
      disclosureMotion = current;
      current.onfinish = () => {
        if (disclosureMotion !== current) return;
        disclosureMotion = null;
        details.open = targetOpen;
        delete details.dataset.animating;
      };
    });
    window.addEventListener('resize', settleDisclosure, {passive: true});
    reducedMotion.addEventListener('change', settleDisclosure);
  }

  // Mark the milestone currently being read. Every entry remains visible.
  const milestones = [...page.querySelectorAll('[data-about-milestone]')];
  let observer;
  if ('IntersectionObserver' in window && milestones.length) {
    observer = new IntersectionObserver(entries => {
      const entered = entries.filter(entry => entry.isIntersecting)
        .sort((a,b) => Math.abs(a.boundingClientRect.top) - Math.abs(b.boundingClientRect.top))[0];
      if (!entered) return;
      for (const milestone of milestones) {
        if (milestone === entered.target) milestone.dataset.reading = 'true';
        else delete milestone.dataset.reading;
      }
    }, {rootMargin: '-18% 0px -44% 0px', threshold: 0});
    milestones.forEach(milestone => observer.observe(milestone));
  }
  window.addEventListener('pagehide', () => {
    settleDisclosure();
    observer?.disconnect();
  });
})();
