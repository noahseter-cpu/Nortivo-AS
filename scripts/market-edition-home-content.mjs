const terminal = 'https://invest.nortivo.no/en/terminal/';
const hedgeFundData = 'https://korvnt.no/hedge-fund-data/';
const description = 'Stock and crypto trading bots, market research and automated analysis of company filings.';
// Andra Markets V2 site/index.html uses this with the existing .go and .arr rules.
const actionArrow = '<svg class="arr" viewBox="0 0 64 10" aria-hidden="true"><path d="M0 5h62M57 1l5 4-5 4" fill="none" stroke="currentColor" stroke-width="1"/></svg>';

const homeTape = `<aside class="home-tape" aria-label="Market ticker">
    <a class="home-tape__go" href="https://korvnt.no/live-markets/">Live Markets${actionArrow}</a>
    <div class="home-tape__quotes" data-home-quotes>
      <p class="home-tape__status" role="status">Loading quotes…</p>
      <div class="home-tape__view" role="region" aria-label="Market quotes" tabindex="0" hidden>
        <div class="home-tape__track">
          <ul class="home-tape__list"></ul>
          <ul class="home-tape__list home-tape__copy" aria-hidden="true"></ul>
        </div>
      </div>
      <button class="home-tape__toggle" type="button" aria-label="Pause market quotes" title="Pause market quotes" hidden></button>
    </div>
    <div class="tv tv--tape" data-tv="tape" data-tv-defer><div class="tv__frame" role="group" aria-label="Live quotes, from TradingView"></div></div>
    <a class="home-tape__hit" href="https://korvnt.no/live-markets/" tabindex="-1" aria-hidden="true"></a>
</aside>`;

function replaceChapter(html, id, next) {
  const chapter = new RegExp(`<section\\b[^>]*\\bid="${id}"[^>]*>[\\s\\S]*?<\\/section>`, 'i');
  if (!chapter.test(html)) throw new Error(`The Nortivo homepage chapter has changed: ${id}`);
  return html.replace(chapter, next);
}

function shortenMarketHome(html) {
  const rail = `<nav class="rail" aria-label="Page sections">
  <a href="#top" aria-label="Trading terminal"></a>
  <a href="#tools-map" aria-label="Tools"></a>
  <a href="#markets" aria-label="Live Markets"></a>
  <a href="#contact" aria-label="Contact"></a>
</nav>`;
  const tools = `<section class="sec sec--l" id="tools-map" data-shape="4">
  <span class="home-section-alias" id="tools" aria-hidden="true"></span>
  <div class="sec__in">
    <h2>Tools</h2>
    <p class="home-chapter-copy">Price options, test a portfolio or replay a trading session.</p>
    <p class="gos"><a class="go" href="/tools-map/">Open Tools${actionArrow}</a></p>
  </div>
</section>`;
  const markets = `<section class="sec sec--l" id="markets" data-shape="1">
  <span class="home-section-alias" id="filing-analyzer" aria-hidden="true"></span>
  <span class="home-section-alias" id="hedge-fund-data" aria-hidden="true"></span>
  <span class="home-section-alias" id="record" aria-hidden="true"></span>
  <span class="home-section-alias" id="research" aria-hidden="true"></span>
  <div class="sec__in">
    <h2>Live Markets</h2>
    <p class="home-chapter-copy">Track stocks, currencies and crypto. Read company filings.</p>
    <p class="gos"><a class="go" href="/analyzer/">Open Filing Analyzer${actionArrow}</a></p>
    <ul class="links home-market-links">
      <li><a href="/markets/">Markets map</a></li>
      <li><a href="/reports/">Daily reports</a></li>
      <li><a href="/research-map/">Research map</a></li>
    </ul>
  </div>
</section>`;
  const footer = `<footer class="foot">
  <nav class="home-footer-nav" aria-label="More from Nortivo">
    <div><strong><a class="home-footer-product" href="https://invest.nortivo.no/">Nortivo Invest</a></strong><a href="${terminal}" data-market-terminal>Trading Terminal</a><a href="https://invest.nortivo.no/en/pricing/">Plans and pricing</a><a href="/account/">Account</a><a href="https://invest.nortivo.no/en/support/">Invest support</a></div>
    <div><strong>Explore</strong><a href="/leagues/">Ranked Trading Leagues</a><a href="/simulators/trade-the-history/">Trade the History</a><a id="crypto" href="/crypto/">Crypto</a></div>
    <div><strong>Company</strong><a href="/forum/">Forum</a><a id="careers" href="/careers/">Careers</a><a href="${hedgeFundData}">Hedge Fund Data at KORVNT</a></div>
  </nav>
  <div class="home-footer-legal"><span>&copy; 2026 Nortivo</span><a href="/legal/">For information only. Not investment advice.</a><a href="/privacy/">Privacy and cookies</a><a href="/privacy/#storage" data-ck-open>Cookie settings</a></div>
</footer>`;

  const middle = /(<section\b[^>]*\bid="top"[^>]*>[\s\S]*?<\/section>)[\s\S]*?(?=<section\b[^>]*\bid="contact")/i;
  if (!middle.test(html)) throw new Error('The Nortivo homepage hero or contact section has changed.');
  return html.replace(/<footer class="foot">[\s\S]*?<\/footer>/i, footer)
    .replace(middle, `$1\n${tools}\n${markets}\n`)
    .replace('<main id="main">', '<main id="main" data-home-layout="compact">')
    .replace(/<nav class="rail"[^>]*>[\s\S]*?<\/nav>/i, rail)
    .replace(/(home\.css\?v=nortivo-motion-)\d+(?=")/g, (_, prefix) => prefix + '19')
    .replace(/(home\.js\?v=nortivo-motion-)\d+(?=")/g, (_, prefix) => prefix + '17')
    .replace(/nortivo-home-quotes\.js\?v=\d+"/, 'nortivo-home-quotes.js?v=5"')
    .replace('<h2>On the record, every trading day.</h2>', '<h2>Contact Nortivo</h2>')
    .replace('href="/contact/">Contact us<svg', 'href="/contact/">Get in touch<svg');
}

export function organizeMarketHome(html) {
  const primaryLinks = `<a href="${terminal}" data-market-terminal>Trading Terminal</a>
  <a href="/research-map/">Research</a>
  <a href="/tools-map/">Tools</a>
  <a href="/forum/">Forum</a>
  <a href="${hedgeFundData}">Hedge Fund Data <span class="home-partner">KORVNT</span></a>`;
  const account = '<a href="/account/"><span class="acct-out">Sign in</span><span class="acct-in">Account</span></a>';
  let output = html
    .replace(/(<meta (?:name="description"|property="og:description") content=")[^"]*"/g, `$1${description}"`)
    .replace(/(<nav class="nav"[^>]*>)[\s\S]*?<\/nav>/i, `$1${primaryLinks}
  ${account}</nav>`)
    .replace(/(<nav class="sheet"[^>]*>)[\s\S]*?<\/nav>/i, `$1${primaryLinks}
  <a href="/contact/">Contact us</a>
  ${account}</nav>`);

  const hasQuoteScript = output.includes('/assets/nortivo-home-quotes.js?');
  output = replaceChapter(output, 'top', `<section class="sec sec--hero" id="top" data-shape="0">
  <div class="sec__in">
    <h1>Engineering the future of trading</h1>
    <p class="home-intro">Stock and crypto trading bots, market research and automated filing analysis.</p>
    <p class="gos home-hero-actions">
      <a class="go" href="${terminal}" data-market-terminal>Open Trading Terminal${actionArrow}</a>
      <a class="go" href="/research-map/">Research${actionArrow}</a>
    </p>
  </div>
  <a class="home-next" href="#tools-map">Next <span aria-hidden="true">·</span> Tools <span aria-hidden="true">↓</span></a>
</section>`);
  if (!output.includes('<aside class="home-tape"')) {
    output = output.replace('</main>', `</main>\n${homeTape}`);
  }
  if (!output.includes('class="home-tape__toggle"')) {
    output = output.replace(/<aside class="home-tape"[^>]*>[\s\S]*?<\/aside>/, homeTape);
  }
  if (hasQuoteScript) return shortenMarketHome(output);
  output = output

    .replace(/(consent\.js)\?v=[^"]+(?=")/, '$1?v=nortivo-optional-widgets-1');

  return shortenMarketHome(output).replace('</body>', '<script src="/assets/nortivo-home-quotes.js?v=5" defer></script>\n</body>');
}

const journeysStyle = `
.home-intro,
.home-chapter-copy {
  margin: clamp(12px, 2vw, 19px) 0 0;
  color: var(--ink);
  font-size: clamp(1rem, 2vw, 1.2rem);
  line-height: 1.45;
}
.home-intro { text-wrap: balance; }
.home-chapter-copy { max-inline-size: 36ch; }
.gos {
  display: flex;
  flex-wrap: wrap;
  gap: 0 clamp(24px, 4vw, 48px);
  margin: 22px 0 0;
}
.sec--hero .gos { justify-content: center; }
.sec .gos .go {
  min-block-size: 44px;
  margin: 0;
}
.gos .arr { flex: none; }
.gos .go:focus-visible .arr { transform: translate(10px); }
.home-section-alias { position: absolute; top: 0; left: 0; width: 1px; height: 1px; }
:root {
  --home-tape-height: 58px;
  --home-tape-inset: calc(var(--home-tape-height) + env(safe-area-inset-bottom, 0px));
  scroll-padding-bottom: var(--home-tape-inset);
}
body { overflow-x: clip; padding-bottom: var(--home-tape-inset); }
body > .home-tape {
  position: fixed;
  bottom: 0;
  z-index: 16;
  height: var(--home-tape-inset);
  padding-bottom: env(safe-area-inset-bottom, 0px);
  background: var(--bg, #000);
  opacity: 1;
}
body:has([data-home-quotes]) > .ck {
  position: sticky;
  bottom: var(--home-tape-inset);
  z-index: 18;
  gap: 0 24px;
  padding-block: 8px;
  background: #0c0d0e;
  border-top: 1px solid rgba(242, 243, 243, .14);
}
body:has([data-home-quotes]) > .ck p { font-size: .8125rem; }
body:has([data-home-quotes]) > .ck div { gap: 0 20px; }
body:has([data-home-quotes]) > .ck button { font-size: .8125rem; }
@media (max-width: 640px) {
  :root { --home-tape-height: 52px; }
  body:has([data-home-quotes]) > .ck .ck__go svg { display: none; }
}
@media (min-width: 641px) {
  body:has([data-home-quotes]) > .ck p { flex: 1 1 22ch; }
}
.home-tape:focus-within { opacity: 1; }
.home-tape:not(:has(.tv.is-ready)) .home-tape__hit { display: none; }
.home-tape:has(.tv.is-ready) .home-tape__quotes { display: none; }
.home-tape .tv:not(.is-ready) { position: absolute; inset-inline-end: 0; width: 50%; visibility: hidden; }
.home-tape__quotes {
  display: flex;
  align-items: center;
  flex: 1;
  gap: 12px;
  min-width: 0;
  height: 100%;
  background: rgba(0, 0, 0, .8);
}
.home-tape__status {
  margin: 0;
  color: var(--ink-2);
  font-size: .6875rem;
  white-space: nowrap;
}
.home-tape__status:empty { position: absolute; }
.home-tape__view {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--ink-3) transparent;
}
.home-tape__view:focus-visible { outline: 1px solid var(--ink); outline-offset: -2px; }
.home-tape__track, .home-tape__list { display: flex; width: max-content; }
.home-tape__list { list-style: none; margin: 0; padding: 0; }
.home-tape__copy { display: none; }
.home-tape__list li { display: flex; }
.home-tape__list li > a {
  text-decoration: none;
  color: inherit;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding-inline: 14px;
  border-inline-start: 1px solid rgba(242, 243, 243, .16);
  color: var(--ink-2);
  font-size: .8125rem;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.home-tape__list li > a:is(:hover,:focus-visible) { background: #191d22; color: white; }
.home-tape__list li > a:focus-visible { outline: 1px solid currentColor; outline-offset: -3px; }
.home-tape__symbol { color: var(--ink); font-weight: 550; }
.home-tape__change--up { color: #88ddb1; }
.home-tape__change--down { color: #f69b9b; }
.home-tape__time {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
@keyframes home-quote-tape {
  to { transform: translateX(-50%); }
}
@media (prefers-reduced-motion: no-preference) {
  .home-tape__view.is-moving:not(:focus-visible,:has(:focus-visible)) { overflow: hidden; }
  .home-tape__view.is-moving:not(:focus-visible,:has(:focus-visible)) .home-tape__copy { display: flex; }
  .home-tape__view.is-moving:not(:focus-visible,:has(:focus-visible)) .home-tape__track { animation: home-quote-tape 54s linear infinite; }
}
.home-intro { max-inline-size: 62ch; margin-inline: auto; }
.nav { gap: clamp(12px, 1.8vw, 32px); }
.nav a { white-space: nowrap; }
.sheet { overflow-y: auto; justify-content: safe center; padding-block: 88px 24px; }
@media (prefers-reduced-motion: reduce) {
  .go .arr { transition: none; }
  .sec .go:is(:hover, :focus-visible) .arr { transform: none; }
}
@media (max-height: 600px) {
  .sec--hero { padding-bottom: max(64px, 20svh); }
  .sheet { gap: 12px; }
  .sheet a:not(:nth-last-child(-n + 2)) { font-size: clamp(1.5rem, 6svh, 2.5rem); }
}
@media (max-width: 860px) and (max-height: 600px) {
  .sec--hero { padding-top: 76px; }
}
@media (min-width: 641px) and (max-height: 500px) {
  body:has(> .ck) .sec--hero { align-items: flex-start; }
  body:has(> .ck) :is(#tools-map, #markets) {
    align-items: flex-start;
    padding-block: 72px calc(var(--home-tape-inset) + 72px);
  }
  body:has(> .ck) :is(#tools-map, #markets) .gos { margin-top: 6px; }
  .sec--hero .gos { margin-top: 6px; }
}
`;

const compactLayoutStyle = `
.sec--end:has(.home-footer-nav) {
  display: grid;
  grid-template: 1fr auto / minmax(0, 1fr);
  align-items: center;
  padding: 0;
}
.sec--end:has(.home-footer-nav) .sec__in {
  width: auto;
  padding: clamp(88px, 12svh, 120px) var(--gut) clamp(68px, 22svh, 195px);
}
.sec--end:has(.home-footer-nav) .foot { position: static; }
.sec--end:has(.home-footer-nav) .go { min-block-size: 44px; }
@media (max-height: 600px) {
  .sec--end:has(.home-footer-nav) .sec__in { padding-block: 72px 48px; }
}
.home-footer-nav {
  display: flex;
  flex: 1 0 100%;
  flex-wrap: wrap;
  gap: 0 clamp(14px, 3vw, 32px);
  border-bottom: 1px solid rgb(242 243 243 / .14);
}
.home-footer-nav a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: var(--ink-2);
}
`;


const toolsAndMarketsStyle = `
.home-market-links {
  display: flex;
  flex-wrap: wrap;
  gap: 0 clamp(16px, 2.4vw, 32px);
  margin-top: clamp(10px, 2.5vh, 22px);
}
.home-market-links a { display: inline-flex; align-items: center; min-height: 44px; }
#tools-map { --chapter-symbol: url(home-tools-map.webp); }
#markets { --chapter-symbol: url(home-markets.webp); }
.no-gl { --show-chapter-symbol: block; }
@media (scripting: none) {
  :root { --show-chapter-symbol: block; }
}
:is(#tools-map, #markets)::before {
  content: "";
  display: var(--show-chapter-symbol, none);
  position: absolute;
  left: 68%;
  top: 47.5%;
  width: min(57vw, 92svh);
  aspect-ratio: 4 / 3;
  transform: translate(-50%, -50%);
  background: var(--chapter-symbol) center / contain no-repeat;
  pointer-events: none;
}
@media (max-width: 860px) and (orientation: portrait) {
  :is(#tools-map, #markets)::before {
    left: 50%;
    top: clamp(24%, calc(92svh - 430px), 34%);
    width: min(84vw, 39svh);
  }
}
@media (max-width: 700px) and (orientation: portrait) {
  body:has(> .ck) :is(#tools-map, #markets) { padding-bottom: calc(136px + var(--home-tape-inset)); }
}
`;

const wayfindingStyle = `
/* Keep the detail drawing in step with the particle scene during a reversal. */
html:not(.is-leaving) #figs { opacity: var(--figure-opacity, 1); transition-property: transform; }
.nav a[data-market-terminal], .nav a:last-child { color: var(--ink); }
.nav a:last-child { padding-inline-start: clamp(12px, 1.6vw, 24px); border-inline-start: 1px solid #ffffff38; }
.home-partner { margin-inline-start: .45em; color: #babfc3; font-size: .65em; font-weight: 500; letter-spacing: .09em; vertical-align: .16em; }
html:has(#sheet.open) { overflow-y: hidden; }
.sheet { gap: 0; overscroll-behavior: contain; scroll-padding-block: 88px 16px; }
.sheet a, .sheet a:nth-last-child(-n+2) {
  display: inline-flex; width: fit-content; align-items: center; min-height: 46px;
}
.sheet a:not(:nth-last-child(-n+2)) {
  font-size: clamp(1.65rem, 6vw, 2.5rem); line-height: 1.2;
}
.sheet a:focus-visible, .home-footer-nav a:focus-visible, .home-footer-legal a:focus-visible {
  outline: 1px solid var(--ink); outline-offset: 3px;
}
/* Touch layouts have no section rail. Show the next destination once. */
.home-next { display: none; }
@media (max-width: 860px) and (min-height: 580px) {
  .home-next {
    position: absolute; inset-inline-start: var(--gut); bottom: calc(var(--home-tape-inset) + 10px);
    display: inline-flex; gap: 10px; align-items: center; min-height: 44px;
    color: var(--ink-2); font-size: .86rem; font-weight: 450;
  }
  .home-next:focus-visible { outline: 1px solid currentColor; outline-offset: 3px; }
  body:has(> .ck) .home-next { bottom: calc(var(--home-tape-inset) + 126px); }
}
@media (max-height: 640px) {
  body:has(> .ck) .home-next { display: none; }
}
@media (max-width: 700px) and (min-height: 700px) and (orientation: portrait) {
  body:not(:has(> .ck)) :is(#tools-map, #markets) { padding-bottom: calc(var(--home-tape-inset) + 8svh); }
}
.rail { gap: 0; }
.rail a { width: 36px; height: 32px; }
.rail a:after { top: 50%; }
.rail a::before {
  content: attr(aria-label); position: absolute; top: 50%; right: 100%;
  transform: translateY(-50%); padding: 5px 8px; background: #090a0c; color: var(--ink);
  white-space: nowrap; font-size: .78rem; opacity: 0; pointer-events: none;
}
.rail a:is(:hover, :focus-visible)::before { opacity: 1; }
.sec--end:has(.home-footer-nav) .sec__in { padding-bottom: clamp(44px, 10svh, 100px); }
.sec--end .foot {
  display: block; text-align: left; padding-block: 12px 8px;
  background: linear-gradient(transparent, #08090bf5 20%, #08090b);
}
.home-footer-nav {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px 20px;
  max-width: 1040px; margin: 0 auto; padding-block: 12px;
  border-block: 1px solid #ffffff30;
}
.home-footer-nav > div { display: flex; flex-direction: column; align-items: flex-start; }
.home-footer-nav strong { color: var(--ink); font-size: .78rem; font-weight: 550; margin: 0 0 4px; }
.home-footer-nav a, .home-footer-legal a { color: #bec2c5; min-height: 30px; line-height: 1.3; }
.home-footer-legal { display: flex; gap: 0 20px; align-items: center; flex-wrap: wrap; color: #aeb3b7; max-width: 1040px; margin: 4px auto 0; }
.home-footer-legal span { margin-right: auto; }
.home-footer-legal a { display: inline-flex; align-items: center; }
@media (max-width: 650px) {
  .home-footer-nav { gap: 12px; }
  .home-footer-nav a, .home-footer-legal a { min-height: 38px; }
  .home-footer-legal { gap: 0 12px; }
  .home-footer-legal span { width: 100%; padding-top: 10px; margin: 0; }
}
@media (max-width: 440px) {
  .home-footer-nav { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .home-footer-nav > div:last-child { grid-column: 1 / -1; flex-flow: row wrap; align-items: center; gap: 0 18px; }
  .home-footer-nav > div:last-child strong { width: 100%; }
}
`;

const tapeControls = `
/* Keep the quote time visible while the prices move past it. */
.home-tape__status {
  font-variant-numeric: tabular-nums;
  color: #c1c6cc;
  font-size: .75rem;
}
.home-tape__toggle {
  display: grid; flex: none; place-items: center;
  min-width: 44px; min-height: 44px;
  color: #d9dfe5; background: none; border: 0; cursor: pointer;
  margin-right: max(6px, env(safe-area-inset-right, 0px));
}
.home-tape__toggle[hidden] { display: none; }
.home-tape__toggle::before {
  content: ''; width: 6px; height: 12px;
  border-inline: 2px solid currentColor; box-sizing: content-box;
}
.home-tape__view.is-paused + .home-tape__toggle::before {
  width: 0; height: 0; border: 7px solid transparent;
  border-left: 10px solid currentColor; border-right: 0;
}
.home-tape__toggle:is(:hover,:focus-visible) { background: #181b20; color: white; }
.home-tape__toggle:focus-visible { outline: 1px solid; outline-offset: -4px; }
.home-tape__view { mask-image: linear-gradient(90deg,transparent,#000 12px,#000 calc(100% - 12px),transparent); }
.home-tape__view:focus-visible { mask-image: none; }
.home-tape__view.is-moving:is(:hover,.is-paused):not(:focus-visible,:has(:focus-visible)) .home-tape__track { animation-play-state: paused; }
.home-tape__list { font-variant-numeric: tabular-nums; }
@media (max-width: 650px) {
  .home-tape__quotes { gap: 4px; }
  .home-tape__quotes:has(.home-tape__view[hidden]) .home-tape__status { white-space: normal; }
  body > .home-tape .home-tape__go { gap: 8px; padding-inline: 14px 10px; font-size: .66rem; letter-spacing: .1em; }
  body > .home-tape .home-tape__go .arr { display: none; }
  .home-tape__status { font-size: .69rem; }
  .home-tape__toggle { margin: 0; }
}
`;

const homeControlsStyle = `
/* Keep the original Andra arrow geometry and give each control a readable surface. */
.sec--hero .home-hero-actions {
  gap: 2px;
  width: min(100%, 316px);
}
.sec--hero .home-hero-actions .go {
  position: relative;
  isolation: isolate;
  min-width: 0;
  gap: clamp(10px, 3vw, 18px);
  padding: 0 clamp(10px, 3.2vw, 16px);
  border: 1px solid transparent;
  outline-offset: -3px;
  text-align: start;
}
.sec--hero .home-hero-actions .go:first-child {
  border-color: #a7aeb280;
  background: linear-gradient(112deg, #25282beb, #101113ec);
}
.sec--hero .home-hero-actions .go:first-child::before {
  position: absolute;
  z-index: -1;
  inset: 0;
  content: "";
  background: linear-gradient(112deg, #454b50, #16181c);
  opacity: 0;
  pointer-events: none;
}
.sec--hero .home-hero-actions .go:first-child:is(:hover, :focus-visible)::before { opacity: 1; }
.sec--hero .home-hero-actions .go + .go { color: #d3d6d7; }
.sec--hero .home-hero-actions .go + .go:is(:hover, :focus-visible) { background: #15171bc9; }
.sec--hero .home-hero-actions .arr { width: clamp(40px, 13vw, 56px); }

:is(#tools-map, #markets, #contact) .go,
.home-footer-nav a, .home-footer-legal a {
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: .36em;
}
:is(#tools-map, #markets, #contact) .go:is(:hover, :focus-visible),
.home-footer-nav a:is(:hover, :focus-visible), .home-footer-legal a:is(:hover, :focus-visible) {
  color: var(--ink);
  text-decoration-color: #bec1c4b3;
}

.nav a { min-block-size: 44px; display: flex; align-items: center; }
.nav .home-partner { margin-inline-start: .66em; }
.menu-btn {
  position: relative;
  min-height: 44px;
  min-width: 72px;
  padding-inline: 6px 24px;
  text-align: end;
  outline-offset: 2px;
}
.menu-btn::before, .menu-btn::after {
  position: absolute;
  right: 1px;
  top: 50%;
  width: 15px;
  height: 1px;
  content: "";
  background-color: currentColor;
  pointer-events: none;
}
.menu-btn::before { transform: translateY(-3px); }
.menu-btn::after { transform: translateY(3px); }
.menu-btn[aria-expanded="true"]::before { transform: rotate(45deg); }
.menu-btn[aria-expanded="true"]::after { transform: rotate(-45deg); }

@media (max-width: 860px) {
  .sheet {
    background:
      linear-gradient(155deg, #0a0b0df5 16%, #0a0b0ddd 65%, #08090bcc),
      #0a0b0d url(space.webp) center / cover no-repeat;
  }
  .sheet a, .sheet a:nth-last-child(-n+2) {
    position: relative;
    width: 100%;
    padding-inline: 10px 34px;
    border-top: 1px solid #f2f3f32b;
  }
  .sheet a::after {
    position: absolute;
    inset-inline-end: 12px;
    width: 7px;
    height: 7px;
    border-top: 1px solid currentColor;
    border-right: 1px solid currentColor;
    color: #a3a8aa;
    content: "";
    transform: rotate(45deg);
  }
  .sheet a:is(:hover, :focus-visible) { color: var(--ink); background: #f2f3f30e; }
  .sheet a:focus-visible { outline-offset: -2px; }
  .sheet a:nth-last-child(2) { margin-top: 0; }
  .sheet a:last-child { border-bottom: 1px solid #f2f3f32b; }
  .sheet .home-partner { margin-inline-start: .65em; }
}
@media (max-width: 390px) {
  .sheet a:not(:nth-last-child(-n+2)) { font-size: clamp(1.23rem, 5.9vw, 1.42rem); }
}

@media (prefers-reduced-motion: no-preference) {
  .menu-btn::before, .menu-btn::after { transition: transform 180ms cubic-bezier(.2,.8,.2,1); }
  .sec--hero .home-hero-actions .go:first-child::before { transition: opacity 240ms cubic-bezier(.2,.8,.2,1); }
  .sheet { transition-timing-function: cubic-bezier(.2,.8,.2,1); }
}
@media (prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine) {
  .sec--hero .home-hero-actions .go { transition: background-color 180ms cubic-bezier(.2,.8,.2,1); }
  .sec--hero .home-hero-actions .go:active .arr { transform: translateX(4px); }
  :is(#tools-map, #markets, #contact) .go,
  .home-footer-nav a, .home-footer-legal a {
    transition: color 180ms ease-out, text-decoration-color 200ms ease-out;
  }
}
`;

export function styleMarketHomeJourneys(css) {
  if (!css.includes('.home-section-alias')) css += journeysStyle;
  if (!css.includes('.home-footer-nav')) css += compactLayoutStyle;
  if (!css.includes('--chapter-symbol')) css += toolsAndMarketsStyle;
  if (!css.includes('.home-footer-legal')) css += wayfindingStyle;
  if (!css.includes('.home-hero-actions')) css += `
.sec--hero .home-hero-actions {
  display: grid;
  width: max-content;
  max-width: 100%;
  gap: 0;
  margin-inline: auto;
}
.sec--hero .home-hero-actions .go { justify-content: space-between; }
.sec--hero .home-hero-actions .go + .go { color: var(--ink-2); }
.sec--hero .home-hero-actions .go:is(:hover, :focus-visible) { color: var(--ink); }
`;
  if (!css.includes('.home-footer-product')) css += `
.home-footer-nav strong .home-footer-product { color: inherit; font: inherit; min-height: 24px; }
`;
  if (!css.includes('.home-hero-actions .go:first-child::before')) css += homeControlsStyle;
  if (!css.includes('.home-tape__toggle')) css += tapeControls;
  return css;
}
