const terminal = 'https://invest.nortivo.no/en/terminal/';
const hedgeFundData = 'https://korvnt.no/hedge-fund-data/';
const description = 'Automated trading bots for stocks and crypto, market research, and company analytics powered by public filing crawlers and analyzers.';
// Andra Markets V2 site/index.html uses this with the existing .go and .arr rules.
const actionArrow = '<svg class="arr" viewBox="0 0 64 10" aria-hidden="true"><path d="M0 5h62M57 1l5 4-5 4" fill="none" stroke="currentColor" stroke-width="1"/></svg>';

function replaceChapter(html, id, next) {
  const chapter = new RegExp(`<section\\b[^>]*\\bid="${id}"[^>]*>[\\s\\S]*?<\\/section>`, 'i');
  if (!chapter.test(html)) throw new Error(`The Nortivo homepage chapter has changed: ${id}`);
  return html.replace(chapter, next);
}

export function organizeMarketHome(html) {
  if (html.includes('class="home-intro"')) return html;

  const primaryLinks = `<a href="/live-markets/">Live Markets</a>
  <a href="/analyzer/">Filing Analyzer</a>
  <a href="#research">Research</a>
  <a href="${hedgeFundData}">Hedge Fund Data</a>
  <a href="/forum/">Forum</a>
  <a href="${terminal}" data-market-terminal>Trading Terminal</a>`;
  const account = '<a href="/account/"><span class="acct-out">Sign in</span><span class="acct-in">Account</span></a>';
  let output = html
    .replace(/(<meta (?:name="description"|property="og:description") content=")[^"]*"/g, `$1${description}"`)
    .replace(/(<nav class="nav"[^>]*>)[\s\S]*?<\/nav>/i, `$1${primaryLinks}
  ${account}</nav>`)
    .replace(/(<nav class="sheet"[^>]*>)[\s\S]*?<\/nav>/i, `$1${primaryLinks}
  <a href="#tools">Tools</a>
  <a href="/contact/">Contact us</a>
  ${account}</nav>`)
    .replace(/(<nav class="rail"[^>]*>[\s\S]*?)<a href="#markets" aria-label="Markets"><\/a>/i,
      '$1<a href="#markets" aria-label="Live Markets"></a>')
    .replace(/(<nav class="rail"[^>]*>[\s\S]*?)<a href="#hedge-fund-data" aria-label="Hedge Fund Data"><\/a>/i,
      '$1<a href="#filing-analyzer" aria-label="Filing Analyzer"></a>')
    .replace(/(<footer class="foot">[\s\S]*?)(<\/footer>)/i,
      `$1<span><a href="${hedgeFundData}">Hedge Fund Data at KORVNT</a></span>$2`)
    .replace(/(consent\.js)\?v=[^"]+(?=")/, '$1?v=nortivo-optional-widgets-1')
    .replace(/(home\.css\?v=nortivo-motion-)6(?=")/, (_, prefix) => prefix + '11')
    .replace(/(home\.js\?v=nortivo-motion-)9(?=")/, (_, prefix) => prefix + '11');

  output = replaceChapter(output, 'top', `<section class="sec sec--hero" id="top" data-shape="0">
  <div class="sec__in">
    <h1>Engineering the future of trading</h1>
    <p class="home-intro">Stock and crypto bots, market research, and automated company analysis.</p>
    <p class="gos"><a class="go" href="${terminal}" data-market-terminal>Open Trading Terminal${actionArrow}</a></p>
  </div>
  <div class="home-tape">
    <a class="home-tape__go" href="/live-markets/">Live Markets${actionArrow}</a>
    <div class="home-tape__quotes" data-home-quotes>
      <p class="home-tape__status" role="status">Loading quotes…</p>
      <div class="home-tape__view" role="region" aria-label="Market quotes" tabindex="0" hidden>
        <div class="home-tape__track">
          <ul class="home-tape__list"></ul>
          <ul class="home-tape__list home-tape__copy" aria-hidden="true"></ul>
        </div>
      </div>
    </div>
    <div class="tv tv--tape" data-tv="tape" data-tv-defer><div class="tv__frame" role="group" aria-label="Live quotes, from TradingView"></div></div>
    <a class="home-tape__hit" href="/live-markets/" tabindex="-1" aria-hidden="true"></a>
  </div>
</section>`);

  output = replaceChapter(output, 'markets', `<section class="sec sec--l" id="markets" data-shape="1">
  <div class="sec__in">
    <h2>Live Markets</h2>
    <p class="home-chapter-copy">See what’s moving across stocks, indices, currencies, and crypto.</p>
    <p class="gos">
      <a class="go" href="/markets/">Explore the markets map${actionArrow}</a>
    </p>
  </div>
</section>`);

  output = replaceChapter(output, 'research', `<section class="sec sec--l" id="research" data-shape="2">
  <div class="sec__in">
    <h2>Market Research</h2>
    <p class="home-chapter-copy">Read the daily market close and explore company research.</p>
    <ul class="links">
      <li><a href="/reports/">Daily market reports</a></li>
      <li><a href="/research-map/">Explore research</a></li>
    </ul>
  </div>
</section>`);

  return replaceChapter(output, 'hedge-fund-data', `<section class="sec sec--l" id="filing-analyzer" data-shape="3">
  <span class="home-section-alias" id="hedge-fund-data" aria-hidden="true"></span>
  <div class="sec__in">
    <h2>Filing Analyzer</h2>
    <p class="home-chapter-copy">Find an SEC filing and read key excerpts with links to the original document.</p>
    <p class="gos"><a class="go" href="/analyzer/">Scan a filing${actionArrow}</a></p>
  </div>
</section>`).replace('</body>', '<script src="/assets/nortivo-home-quotes.js?v=1" defer></script>\n</body>');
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
:root { --home-tape-height: 58px; }
.sec--hero .home-tape { --tape: 1; height: var(--home-tape-height); }
body:has([data-home-quotes]) > .ck {
  gap: 0 24px;
  padding-block: 8px;
  background: #0c0d0e;
  border-top: 1px solid rgba(242, 243, 243, .14);
}
html.home-tape-in-view body > .ck { bottom: var(--home-tape-height); }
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
.home-tape__list li {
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
  .home-tape__view.is-moving:not(:focus-within) { overflow: hidden; }
  .home-tape__view.is-moving:not(:focus-within) .home-tape__copy { display: flex; }
  .home-tape__view.is-moving:not(:focus-within) .home-tape__track { animation: home-quote-tape 54s linear infinite; }
  .home-tape__view:hover .home-tape__track { animation-play-state: paused; }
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
  html.home-tape-in-view body:has(> .ck) .sec--hero { align-items: flex-start; }
  .sec--hero .gos { margin-top: 6px; }
}
`;

export function styleMarketHomeJourneys(css) {
  return css.includes('.home-section-alias') ? css : css + journeysStyle;
}
