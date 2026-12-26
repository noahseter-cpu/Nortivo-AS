// Local-only, zero-network, CSP-safe visual brand marks for brokers, banks, and bridges.
// Uses verified square/compact local company logos from /market-edition/companies/ where crisp,
// paired with hand-crafted geometric 32x32 SVG brand marks for private brokers, exchanges,
// and wide-wordmark issuers so every single tile renders sharp at 28px, 36px, and 46px.
// Strictly zero inline style= attributes.

const LOCAL_COMPANY_LOGOS = Object.freeze({
  // Verified compact/square local company marks (all verified on disk)
  avanza: ['/market-edition/companies/aza-st/logo.png', 'Avanza'],
  dnb_nordea: ['/market-edition/companies/dnb-ol/logo.png', 'DNB'],
  swissquote: ['/market-edition/companies/sqn-sw/logo.png', 'Swissquote'],
  swiss_private: ['/market-edition/companies/ubsg-sw/logo.png', 'UBS'],
  xtb: ['/market-edition/companies/xtb-wa/logo.png', 'XTB'],
  wellsfargo: ['/market-edition/companies/wfc/logo.svg', 'Wells Fargo'],
  german_banks: ['/market-edition/companies/ing-wa/logo.png', 'ING'],
  nordic_banks: ['/market-edition/companies/seb-a-st/logo.png', 'SEB'],
  spain_brokers: ['/market-edition/companies/san-mc/logo.png', 'Santander'],
  france_brokers: ['/market-edition/companies/bnp-pa/logo.png', 'BNP Paribas'],
  nortivo_bridge: ['/assets/brand/nortivo-approved.png', 'Nortivo Bridge'],
  any_broker_world: ['/assets/brand/nortivo-approved.png', 'Nortivo Universal'],
});

// Hand-crafted, razor-sharp 32x32 SVG brand marks (bg fill + vector mark). Zero style=, zero network.
const VECTOR_MARKS = Object.freeze({
  // Flagship US & Global Stock Brokers
  robinhood_stocks: ['#00C805', '<path fill="#09110A" d="M21.9 7.8c-4.7.5-9.2 3.8-11.6 8.9l-.9 2-1.9 5.5 2.4.8 1.5-4.3c2.4.5 5.1-.4 7.2-2.6 2.2-2.3 3.4-5.7 3.8-9.3l-.5-1zm-8.6 9.5c1.7-2.8 4.2-5 6.8-6.1-.6 2.5-1.7 4.7-3.3 6.2-1.2 1.1-2.5 1.7-3.9 1.7l.4-1.8z"/>'],
  robinhood_crypto: ['#00C805', '<path fill="#09110A" d="M21.9 7.8c-4.7.5-9.2 3.8-11.6 8.9l-.9 2-1.9 5.5 2.4.8 1.5-4.3c2.4.5 5.1-.4 7.2-2.6 2.2-2.3 3.4-5.7 3.8-9.3l-.5-1zm-8.6 9.5c1.7-2.8 4.2-5 6.8-6.1-.6 2.5-1.7 4.7-3.3 6.2-1.2 1.1-2.5 1.7-3.9 1.7l.4-1.8z"/>'],
  charles_schwab: ['#00A0DF', '<path fill="#fff" d="M15.4 12.1a4.2 4.2 0 1 0 0 7.8l-1.5-1.7a2.1 2.1 0 1 1 0-4.4l1.5-1.7zm3.4-.8c1.6 0 2.9.6 3.7 1.5l-1.4 1.4c-.6-.6-1.4-.9-2.3-.9-.9 0-1.5.3-1.5.9s.5.8 1.9 1.1l.8.2c1.9.4 3 1.2 3 2.8 0 1.9-1.6 3.1-4.1 3.1-1.9 0-3.4-.6-4.3-1.6l1.4-1.5c.7.7 1.7 1.1 2.9 1.1 1.1 0 1.8-.3 1.8-.9s-.5-.8-1.9-1.1l-.8-.2c-1.8-.4-2.9-1.2-2.9-2.7 0-1.8 1.5-3.1 3.7-3.1z"/><rect x="7" y="23.2" width="18" height="1.5" rx=".75" fill="#BAE6FD" opacity=".82"/>'],
  ibkr_web: ['#161A24', '<path fill="#D81222" d="M10.4 24.5L17.4 6.5v18h-7z"/><circle cx="20.4" cy="18.8" r="2.7" fill="#D81222"/><path fill="#F4F6FA" d="M17.4 6.5l1.6 4.4-4.2 13.6h-1.8L17.4 6.5z" opacity=".22"/>'],
  ibkr_flex: ['#161A24', '<path fill="#D81222" d="M10.4 24.5L17.4 6.5v18h-7z"/><circle cx="20.4" cy="18.8" r="2.7" fill="#D81222"/><path fill="#F4F6FA" d="M17.4 6.5l1.6 4.4-4.2 13.6h-1.8L17.4 6.5z" opacity=".22"/>'],
  nordnet: ['#0B172A', '<path fill="#F8FAFC" d="M9.6 22.8V11.8h3.1v1.7c.8-1.2 2.1-2 3.9-2 2.9 0 4.8 1.9 4.8 5.2v6.1h-3.2v-5.5c0-1.9-.9-3-2.5-3s-2.9 1.1-2.9 3.1v5.4H9.6z"/><circle cx="23.4" cy="21.3" r="1.9" fill="#38BDF8"/>'],
  ig: ['#141821', '<rect x="8.2" y="10" width="3.2" height="12" rx=".7" fill="#E11D2E"/><path fill="#F8FAFC" d="M19.5 15.2h4.7v4.7c-1.1 1.4-2.9 2.3-5.1 2.3-3.7 0-6.2-2.6-6.2-6.2s2.6-6.2 6.4-6.2c2.1 0 3.7.7 4.8 1.9l-2 2.1c-.7-.7-1.6-1.1-2.8-1.1-2 0-3.3 1.4-3.3 3.3s1.3 3.4 3.3 3.4c.9 0 1.7-.2 2.2-.6v-1.2h-2v-2.4z"/>'],
  thinkorswim: ['#00A0DF', '<path fill="#fff" d="M8.5 11.5h15v2.7h-6v9.8h-3v-9.8h-6v-2.7z"/><circle cx="22" cy="21" r="2.2" fill="#BAE6FD"/>'],
  trading212: ['#00A7E1', '<path fill="#fff" d="M6.2 12.2c0-1.9 1.4-3.1 3.4-3.1 1.9 0 3.2 1.1 3.2 2.8 0 1.2-.6 2.1-1.9 3.1l-1.9 1.4h4v2.1H6.1v-1.8l3.1-2.4c.9-.7 1.3-1.2 1.3-1.9 0-.7-.5-1.1-1.2-1.1-.8 0-1.3.5-1.3 1.4H6.2zm8.8 6.3v-7.2l-1.6 1v-2l2-1.2h1.9v9.4H15zm4.4-6.3c0-1.9 1.4-3.1 3.4-3.1 1.9 0 3.2 1.1 3.2 2.8 0 1.2-.6 2.1-1.9 3.1l-1.9 1.4h4v2.1h-6.9v-1.8l3.1-2.4c.9-.7 1.3-1.2 1.3-1.9 0-.7-.5-1.1-1.2-1.1-.8 0-1.3.5-1.3 1.4h-1.8z"/><path fill="#B3ECFF" d="M7 22.5h18v1.8H7z"/>'],
  revolut_stocks: ['#121620', '<path fill="#fff" d="M10.5 8h6.7c3.2 0 5.3 1.7 5.3 4.5 0 2.1-1.2 3.6-3.2 4.1l3.6 7.4h-3.6l-3.2-6.9h-2.4V24h-3.2V8zm3.2 2.7v3.8h3.1c1.5 0 2.4-.7 2.4-1.9s-.9-1.9-2.4-1.9h-3.1z"/>'],
  revolut_x: ['#0D1119', '<path fill="#fff" d="M8.5 8.5h5.8c2.6 0 4.3 1.4 4.3 3.8 0 1.7-.9 3-2.5 3.4l2.9 6.3h-3.1l-2.6-5.8h-1.8V22h-3V8.5zm3 2.5v3h2.4c1.2 0 1.9-.6 1.9-1.5s-.7-1.5-1.9-1.5h-2.4z"/><path fill="#38BDF8" d="M19.5 16.5l2.2-3.5h2.5l-3.2 4.9 3.4 4.6h-2.6l-2.3-3.4-2.2 3.4h-2.4l3.3-4.6-3.1-4.9h2.5l1.9 3.5z"/>'],
  fidelity: ['#4E8C14', '<path fill="#fff" d="M16 6.5l9.5 16.5H6.5L16 6.5zm0 5.4l-4.6 8.1h9.2L16 11.9z"/><circle cx="16" cy="18.2" r="1.7" fill="#D9F99D"/>'],
  vanguard: ['#96151D', '<path fill="#fff" d="M9.8 8.8h3.4l2.8 10.6 2.8-10.6h3.4L17.6 23.5h-3.2L9.8 8.8z"/><path fill="#FCA5A5" d="M12.5 22.8h7v1.4h-7z"/>'],
  etrade: ['#4B1D96', '<path fill="#99CC33" d="M9.5 11.5h7.2l-3.4 4.5 3.4 4.5H9.5l3.4-4.5-3.4-4.5z"/><path fill="#fff" d="M16.4 11.5h6.1l-3.4 4.5 3.4 4.5h-6.1l3.4-4.5-3.4-4.5z"/>'],
  merrill: ['#012169', '<path fill="#fff" d="M8.5 17.5c1.8-3.8 5.2-6.2 9.4-6.2 2.4 0 4.2.8 5.6 2l-1.9 2.3c-1-.8-2.1-1.3-3.6-1.3-2.6 0-4.8 1.5-6 4.1l-3.5-.9z"/><path fill="#E31837" d="M11 20.5h11.5v2.4H11z"/>'],
  chase: ['#117ACA', '<path fill="#fff" d="M13 8.2h6l2.5 2.5v3.2h-8.5V8.2zm8.8 4.8v6l-2.5 2.5h-3.2V13h5.7zm-2.8 10.8h-6l-2.5-2.5v-3.2H19v5.7zm-8.8-4.8v-6l2.5-2.5h3.2V19h-5.7z"/>'],
  ally: ['#650360', '<text x="16" y="20.2" text-anchor="middle" fill="#fff" font-size="11.5" font-weight="800" letter-spacing="-0.4" font-family="Inter,sans-serif">ally</text>'],
  cashapp: ['#00D632', '<path fill="#fff" d="M17.2 9.2v1.6c1.5.2 2.7.9 3.4 2l-2 1.4c-.5-.7-1.2-1.1-2.2-1.1-1 0-1.6.4-1.6 1 0 .7.6 1 2.2 1.3 2.4.5 3.8 1.4 3.8 3.3 0 1.8-1.3 3.1-3.4 3.4v1.7h-2.1v-1.7c-1.7-.2-3-1-3.9-2.2l2.1-1.4c.6.8 1.4 1.3 2.5 1.3 1.1 0 1.8-.4 1.8-1.1 0-.7-.6-1.1-2.3-1.4-2.3-.5-3.6-1.4-3.6-3.2 0-1.8 1.3-3 3.3-3.3V9.2h2z"/>'],
  degiro: ['#009FDF', '<path fill="#fff" d="M8 12.2h16v2.6H8v-2.6zm0 5h16v2.6H8v-2.6z"/><rect x="8" y="12.2" width="5.5" height="2.6" fill="#0B2239"/>'],
  flatex: ['#E85D04', '<path fill="#fff" d="M10.5 9.5h11.5v2.9h-8.3v2.7h7v2.8h-7V23h-3.2V9.5z"/>'],
  investengine: ['#1D4ED8', '<rect x="10" y="10" width="3.2" height="12" rx=".8" fill="#fff"/><path fill="#93C5FD" d="M15.8 10h7.4v2.7h-4.3v2h3.8v2.6h-3.8v2h4.4V22h-7.5V10z"/>'],
  etoro: ['#12B939', '<path fill="#fff" d="M10.4 9.2c-.8-1.4-1.6-2-2.6-2.1 1.7-.5 3.4.3 4.3 1.9a6.6 6.6 0 0 1 7.8 0c.9-1.6 2.6-2.4 4.3-1.9-1 .1-1.8.7-2.6 2.1a6.4 6.4 0 0 1 1.6 4.5v1.1H12.1c.3 2 1.8 3.2 4 3.2 1.5 0 2.7-.5 3.7-1.5l1.9 1.7c-1.4 1.5-3.4 2.4-5.7 2.4-4.1 0-7-2.9-7-7 0-1.7.5-3.2 1.4-4.4zm1.8 3.4h7.6c-.2-1.8-1.6-3-3.7-3-2 0-3.5 1.2-3.9 3z"/>'],
  webull: ['#0064FF', '<path fill="#fff" d="M8.5 10.2c1.1 2.2 3.8 3.3 7.5 3.3s6.4-1.1 7.5-3.3c.7 2.5-.2 5.3-2.5 6.8l2 5.2-4.6-2.6c-.8.2-1.6.3-2.4.3s-1.6-.1-2.4-.3L9 22.2l2-5.2c-2.3-1.5-3.2-4.3-2.5-6.8z"/>'],
  alpaca_key: ['#FCD72B', '<path fill="#111318" d="M12.2 8.2c.9 0 1.5.7 1.7 1.9l.4 2.2c.9-.3 1.8-.4 2.8-.2l.8-2.3c.4-1.1 1.1-1.6 1.9-1.6.9 0 1.4.8 1.2 2l-.6 3.2c1.3 1.2 2 2.9 2 4.8 0 3.7-2.8 6.1-6.5 6.1s-6.3-2.4-6.3-6c0-1.8.6-3.3 1.7-4.5l-.5-3.6c-.2-1.2.4-2 1.4-2zm2.2 9.4a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zm3.5 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2z"/>'],
  alpaca_oauth: ['#FCD72B', '<path fill="#111318" d="M12.2 8.2c.9 0 1.5.7 1.7 1.9l.4 2.2c.9-.3 1.8-.4 2.8-.2l.8-2.3c.4-1.1 1.1-1.6 1.9-1.6.9 0 1.4.8 1.2 2l-.6 3.2c1.3 1.2 2 2.9 2 4.8 0 3.7-2.8 6.1-6.5 6.1s-6.3-2.4-6.3-6c0-1.8.6-3.3 1.7-4.5l-.5-3.6c-.2-1.2.4-2 1.4-2zm2.2 9.4a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zm3.5 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2z"/>'],
  tradestation: ['#0052CC', '<path fill="#fff" d="M7.5 10h17l-2 3.2H17v10.3h-3.6V13.2h-4.1L7.5 10z"/><path fill="#60A5FA" d="M19.5 16.5h5.2l-2 3.2h-5.2l2-3.2z"/>'],
  tastytrade: ['#D91E36', '<path fill="#fff" d="M10.5 14.5a4 4 0 1 0 4 4c0-1.2-.5-2.2-1.3-3l2.8-5.1 2.8 5.1c-.8.8-1.3 1.8-1.3 3a4 4 0 1 0 4-4c-.4 0-.7.1-1.1.2l-3.2-5.9h1.8V7.2h-6v1.6h1.8l-3.2 5.9c-.4-.1-.7-.2-1.1-.2z"/>'],
  tradier: ['#1D63ED', '<path fill="#fff" d="M8.5 10.5h15v3.1h-5.9V23h-3.2v-9.4H8.5v-3.1z"/><path fill="#93C5FD" d="M19.2 17.5l4.3 4.3-2.1 2.1-4.3-4.3 2.1-2.1z"/>'],
  public_com: ['#0F172A', '<circle cx="13.5" cy="14" r="5" fill="#fff"/><circle cx="21.5" cy="20.5" r="2.6" fill="#38BDF8"/><rect x="8.5" y="14" width="3.2" height="10" rx="1.6" fill="#fff"/>'],
  saxo: ['#0A3981', '<path fill="#fff" d="M10.2 10.4c1.3-1.2 3.4-1.9 5.9-1.9 2.6 0 4.6.8 5.9 2.1l-2.1 2.2c-.9-.9-2.2-1.4-3.8-1.4-1.5 0-2.6.5-2.6 1.4 0 .9.8 1.2 2.9 1.6l1.3.3c3 .6 4.7 1.9 4.7 4.3 0 2.9-2.5 4.7-6.3 4.7-2.9 0-5.2-.9-6.6-2.4l2.1-2.3c1.1 1.1 2.6 1.8 4.6 1.8 1.7 0 2.8-.6 2.8-1.5 0-.9-.8-1.3-2.9-1.7l-1.3-.3c-2.9-.6-4.5-1.9-4.5-4.1 0-1.2.4-2.1.9-2.8z"/>'],
  capital_com: ['#141821', '<path fill="#F59E0B" d="M21.6 11.4a7.4 7.4 0 1 0 0 9.2l-2.3-2.1a4.3 4.3 0 1 1 0-5l2.3-2.1z"/><circle cx="22.4" cy="16" r="2" fill="#fff"/>'],
  lime_trading: ['#15803D', '<path fill="#BBF7D0" d="M16 7.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zm0 2.6c1.5 0 2.9.6 3.9 1.6L16 15.6V10.1zm4.8 2.8c.7 1 1.1 2.1 1.1 3.4h-5.3l4.2-3.4zM16 21.9a5.9 5.9 0 0 1-5.9-5.9c0-2.9 2.1-5.3 4.9-5.8V17l4.6 3.7c-1 .8-2.2 1.2-3.6 1.2z"/>'],
  longbridge: ['#161B26', '<path fill="#fff" d="M8 20.5c2.2-5 5.1-7.8 8-7.8s5.8 2.8 8 7.8h-3c-1.5-3.2-3.2-4.8-5-4.8s-3.5 1.6-5 4.8H8z"/><path fill="#38BDF8" d="M7 22h18v1.8H7z"/><circle cx="16" cy="9.5" r="2" fill="#38BDF8"/>'],
  questrade: ['#16803C', '<path fill="#fff" d="M15.8 8.2a7.5 7.5 0 1 0 4.5 13.5l2.3 2.3 2.1-2.1-2.2-2.2a7.5 7.5 0 0 0-6.7-11.5zm0 3.2a4.3 4.3 0 1 1 0 8.6 4.3 4.3 0 0 1 0-8.6z"/>'],
  trade_republic: ['#101216', '<path fill="#fff" d="M9.5 10h13v2.6h-5.1V23h-2.8V12.6H9.5V10z"/><rect x="19.5" y="16" width="3" height="7" fill="#94A3B8"/>'],
  scalable: ['#1EB980', '<rect x="8.5" y="19" width="4.2" height="5" rx="1" fill="#fff"/><rect x="13.9" y="14" width="4.2" height="10" rx="1" fill="#fff"/><rect x="19.3" y="8.5" width="4.2" height="15.5" rx="1" fill="#fff"/>'],
  lightyear: ['#2563EB', '<path fill="#fff" d="M16 7l2.2 6.8L25 16l-6.8 2.2L16 25l-2.2-6.8L7 16l6.8-2.2L16 7z"/>'],
  freetrade: ['#F43F5E', '<path fill="#fff" d="M9.5 9.5h13v3.2h-9.4v2.8h7.6v3.1h-7.6V23H9.5V9.5z"/>'],
  hl_uk: ['#0B2545', '<path fill="#fff" d="M7.5 10h2.8v4.8h4.2V10h2.8v12h-2.8v-4.7h-4.2V22H7.5V10zm11.8 0h2.8v9.5h4.2V22h-7V10z"/>'],
  ajbell: ['#D9272E', '<path fill="#fff" d="M16 8.2c-3.5 0-6 2.6-6 6.2V19l-1.8 2.2h15.6L22 19v-4.6c0-3.6-2.5-6.2-6-6.2zm0 15.6a2.3 2.3 0 0 0 2.2-1.8h-4.4a2.3 2.3 0 0 0 2.2 1.8z"/>'],
  boursobank: ['#EC4899', '<path fill="#fff" d="M9.5 9h7.1c3 0 4.9 1.4 4.9 3.6 0 1.4-.8 2.5-2.2 3 1.8.5 2.9 1.7 2.9 3.5 0 2.5-2.1 4-5.4 4H9.5V9zm3.1 2.6v3.1h3.5c1.4 0 2.2-.6 2.2-1.6s-.8-1.5-2.2-1.5h-3.5zm0 5.5v3.3h3.9c1.6 0 2.5-.6 2.5-1.7s-.9-1.6-2.5-1.6h-3.9z"/>'],
  sofi: ['#00A2C7', '<circle cx="11.5" cy="11.5" r="2.2" fill="#fff"/><circle cx="16" cy="11.5" r="2.2" fill="#fff"/><circle cx="20.5" cy="11.5" r="2.2" fill="#fff"/><circle cx="11.5" cy="16" r="2.2" fill="#fff"/><circle cx="16" cy="16" r="2.2" fill="#BAE6FD"/><circle cx="20.5" cy="16" r="2.2" fill="#fff"/><circle cx="11.5" cy="20.5" r="2.2" fill="#fff"/><circle cx="16" cy="20.5" r="2.2" fill="#fff"/><circle cx="20.5" cy="20.5" r="2.2" fill="#fff"/>'],
  m1: ['#14284B', '<path fill="#fff" d="M7.5 22V10h2.9l3.1 5.8 3.1-5.8h2.9v12h-2.6v-7.4l-2.6 4.8h-1.6l-2.6-4.8V22H7.5zm14.8 0v-9.4l-1.8 1.1v-2.2l2.2-1.5h2.2V22h-2.6z"/>'],
  betterment: ['#004CE8', '<path fill="#fff" d="M8 20.5a8 8 0 0 1 16 0h-3.1a4.9 4.9 0 0 0-9.8 0H8z"/><rect x="8" y="21.5" width="16" height="2.2" rx="1.1" fill="#93C5FD"/>'],
  moomoo: ['#FF6A00', '<path fill="#fff" d="M8 12.2c1.2-2.4 3.5-3.7 8-3.7s6.8 1.3 8 3.7c-1.8.4-2.8 1.5-3.1 3.3l.7 4.7c-1.6 1.6-3.5 2.3-5.6 2.3s-4-.7-5.6-2.3l.7-4.7c-.3-1.8-1.3-2.9-3.1-3.3zm5.2 4.6a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm5.6 0a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z"/>'],
  wealthsimple: ['#1D1C1A', '<path fill="#fff" d="M7.4 10h3.1l2.3 8.4L15 10h2l2.2 8.4L21.5 10h3.1l-3.9 12.5h-2.7L16 15.2l-2 7.3h-2.7L7.4 10z"/>'],
  commsec: ['#FACC15', '<path fill="#111318" d="M16 6.8l9.2 9.2-9.2 9.2L6.8 16 16 6.8z"/><path fill="#FEF08A" d="M16 16l5.8-5.8L25.2 16 16 25.2V16z"/>'],
  stake: ['#11141B', '<path fill="#22C55E" d="M11 10.5l10 3.5-4.5 2 4.5 5.5-10-3.5 4.5-2-4.5-5.5z"/>'],
  pareto: ['#0F2942', '<path fill="#fff" d="M10.5 8.5h6.5c3.2 0 5.3 1.8 5.3 4.6s-2.1 4.6-5.3 4.6h-3.3V23h-3.2V8.5zm3.2 2.7v3.8h3c1.5 0 2.4-.7 2.4-1.9s-.9-1.9-2.4-1.9h-3z"/>'],
  italy_brokers: ['#1D4ED8', '<path fill="#fff" d="M10 9h5.6c4.2 0 7 2.8 7 7s-2.8 7-7 7H10V9zm3.2 2.8v8.4h2.3c2.4 0 3.8-1.5 3.8-4.2s-1.4-4.2-3.8-4.2h-2.3z"/>'],
  central_eu: ['#0EA5E9', '<path fill="#fff" d="M9.5 10h13l-6.5 6 6.5 6h-13l6.5-6-6.5-6z"/>'],
  firstrade: ['#0D5EAF', '<path fill="#fff" d="M9 10h14v3H12.3v2.5h8.2v2.9h-8.2V23H9V10z"/><circle cx="22.5" cy="21" r="2" fill="#34D399"/>'],
  td_rbc_ca: ['#008A00', '<path fill="#fff" d="M7.5 10.5h8.2v2.7h-2.6v8.8h-3v-8.8H7.5v-2.7zm9.6 0h4.2c3 0 5 2 5 5.8s-2 5.7-5 5.7h-4.2V10.5zm2.9 2.6v6.3h1.3c1.5 0 2.2-1.1 2.2-3.1s-.7-3.2-2.2-3.2H20z"/>'],
  bmo_scotia_ca: ['#0079C1', '<path fill="#fff" d="M8.5 21.5L16 9l7.5 12.5H8.5zm7.5-6.6l-2.6 4.2h5.2L16 14.9z"/>'],
  au_nz_stocks: ['#0284C7', '<path fill="#fff" d="M8.5 19.5l4.2-7 3.6 4.5 3.5-5.5 3.7 8H8.5z"/>'],
  tiger_brokers: ['#FACC15', '<path fill="#111318" d="M9 11l3.5-2.5 3.5 2 3.5-2L23 11l-1.5 7.5L16 23l-5.5-4.5L9 11zm4.2 3.5a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zm5.6 0a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4z"/>'],
  japan_stocks: ['#BF0000', '<circle cx="16" cy="14.5" r="5.5" fill="#fff"/><path fill="#fff" d="M10 22h12v1.8H10z"/>'],
  latam_stocks: ['#11141B', '<path fill="#FACC15" d="M8.5 10.5h3.4l4.1 5.5 4.1-5.5h3.4l-5.7 7.2 5.7 6.8h-3.4L16 19.2l-4.1 5.3H8.5l5.7-6.8-5.7-7.2z"/>'],
  zerodha_kite: ['#FF5722', '<path fill="#fff" d="M10 16l6.2-6.5h6.3L16 16l6.5 6.5h-6.3L10 16z"/><path fill="#FFCCBC" d="M10 16l6-6v12l-6-6z"/>'],
  upstox: ['#5A298A', '<path fill="#fff" d="M11 10h3.1v7.3c0 1.7.8 2.6 2 2.6s2-.9 2-2.6V10h3.1v7.5c0 3.3-2 5.3-5.1 5.3S11 20.8 11 17.5V10z"/><path fill="#C084FC" d="M16 6.5l3.2 3.2h-6.4L16 6.5z"/>'],
  dhan: ['#16A34A', '<path fill="#fff" d="M17.5 7.5L10 17.2h5.2l-1 7.3 7.8-9.8h-5.3l.8-7.2z"/>'],
  angelone: ['#F97316', '<path fill="#fff" d="M16 8.2l6.8 14.8h-3.4l-1.3-3h-4.2l-1.3 3H9.2L16 8.2zm0 5.3l-1.4 3.5h2.8L16 13.5z"/>'],
  fyers: ['#2563EB', '<path fill="#fff" d="M10 9.5h12.5l-1.8 3H13v2.7h6.8l-1.6 2.8H13V23h-3V9.5z"/>'],
  kis: ['#0369A1', '<path fill="#fff" d="M10 9.5h3.2v5.4l5.3-5.4h4l-6.1 6.1 6.5 7.4h-4.1l-4.6-5.4-1 1V23H10V9.5z"/>'],
  kalshi: ['#00C882', '<path fill="#09110E" d="M10.5 9h3.3v5.6L19.4 9h4l-6.2 6.3 6.5 7.7h-4.1l-4.7-5.6-1.1 1.1V23h-3.3V9z"/>'],
  // Bridges & Open Finance
  snaptrade: ['#0F172A', '<path fill="#38BDF8" d="M9.5 14.5a4.5 4.5 0 0 1 4.5-4.5h3v2.8h-3a1.7 1.7 0 0 0 0 3.4h4a4.5 4.5 0 0 1 0 9h-3v-2.8h3a1.7 1.7 0 0 0 0-3.4h-4a4.5 4.5 0 0 1-4.5-4.5z"/><circle cx="21" cy="11.4" r="2" fill="#34D399"/>'],
  plaid: ['#111827', '<g fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"><path d="M12.5 8.5l7 7-7 7-7-7 7-7z"/><path d="M19.5 8.5l7 7-7 7-7-7 7-7z"/></g>'],
  powens: ['#2563EB', '<path fill="#fff" d="M10.5 9h6.4c3.2 0 5.3 1.7 5.3 4.5s-2.1 4.5-5.3 4.5h-3.2V23h-3.2V9zm3.2 2.7v3.6h2.9c1.5 0 2.3-.7 2.3-1.8s-.8-1.8-2.3-1.8h-2.9z"/><circle cx="21.5" cy="21" r="2.2" fill="#93C5FD"/>'],
  yodlee: ['#0284C7', '<path fill="#fff" d="M9.2 9.5h3.5l3.3 5.5 3.3-5.5h3.5l-5.2 8.4V23h-3.2v-5.1L9.2 9.5z"/>'],
  flanks: ['#1E293B', '<path fill="#E2E8F0" d="M9.5 10h13v2.8H12.8v2.7h7.7v2.8h-7.7V23H9.5V10z"/><path fill="#38BDF8" d="M19.5 18.5l3.5 4.5h-3.5v-4.5z"/>'],
  saltedge: ['#0284C7', '<path fill="#fff" d="M16 7.5l7.5 4.5v8L16 24.5 8.5 20v-8L16 7.5zm0 3.3L11.5 13.5v5l4.5 2.7 4.5-2.7v-5L16 10.8z"/>'],
  vezgo: ['#7C3AED', '<path fill="#fff" d="M9.2 10h3.4l3.4 9.2L19.4 10h3.4l-5.3 13h-3L9.2 10z"/>'],
  wealthica: ['#059669', '<path fill="#fff" d="M7.8 10.5h3l2.2 7.8 2.1-7.8h1.8l2.1 7.8 2.2-7.8h3l-3.8 12h-2.5L16 15.8l-1.9 6.7h-2.5l-3.8-12z"/>'],
  // Crypto Exchanges & On-Chain
  coinbase: ['#0052FF', '<path fill="#fff" d="M16 7.5a8.5 8.5 0 1 0 7.7 12.1h-4a4.9 4.9 0 1 1 0-7.2h4A8.5 8.5 0 0 0 16 7.5z"/>'],
  binance: ['#F0B90B', '<path fill="#111318" d="M16 7.4l2.9 2.9-5.8 5.8-2.9-2.9L16 7.4zm0 17.2l-2.9-2.9 5.8-5.8 2.9 2.9-5.8 5.8zM7.4 16l2.9-2.9 2.9 2.9-2.9 2.9L7.4 16zm11.4 0l2.9-2.9 2.9 2.9-2.9 2.9-2.9-2.9zM16 13.4l2.6 2.6-2.6 2.6-2.6-2.6 2.6-2.6z"/>'],
  binance_us: ['#F0B90B', '<path fill="#111318" d="M16 7.4l2.9 2.9-5.8 5.8-2.9-2.9L16 7.4zm0 17.2l-2.9-2.9 5.8-5.8 2.9 2.9-5.8 5.8zM7.4 16l2.9-2.9 2.9 2.9-2.9 2.9L7.4 16zm11.4 0l2.9-2.9 2.9 2.9-2.9 2.9-2.9-2.9zM16 13.4l2.6 2.6-2.6 2.6-2.6-2.6 2.6-2.6z"/>'],
  kraken: ['#5741D9', '<path fill="#fff" d="M16 8.5c-4.7 0-8 3.1-8 7.5v6h2.7v-4.2c0-1 .7-1.7 1.6-1.7s1.6.7 1.6 1.7V22h2.7v-4.2c0-1 .7-1.7 1.6-1.7s1.6.7 1.6 1.7V22H24v-6c0-4.4-3.3-7.5-8-7.5z"/>'],
  okx: ['#0A0C10', '<g fill="#fff"><rect x="8.5" y="8.5" width="4.6" height="4.6" rx=".8"/><rect x="18.9" y="8.5" width="4.6" height="4.6" rx=".8"/><rect x="13.7" y="13.7" width="4.6" height="4.6" rx=".8"/><rect x="8.5" y="18.9" width="4.6" height="4.6" rx=".8"/><rect x="18.9" y="18.9" width="4.6" height="4.6" rx=".8"/></g>'],
  bybit: ['#12151C', '<path fill="#fff" d="M8.5 10h6c2.2 0 3.7 1.1 3.7 2.8 0 1.1-.6 2-1.7 2.4 1.4.4 2.2 1.4 2.2 2.8 0 2-1.6 3.2-4.1 3.2H8.5V10zm2.7 2.3v2.2h2.8c1 0 1.5-.4 1.5-1.1s-.5-1.1-1.5-1.1h-2.8zm0 4.2v2.4h3.1c1.1 0 1.7-.4 1.7-1.2s-.6-1.2-1.7-1.2h-3.1z"/><rect x="20.2" y="10" width="3.3" height="11.2" rx=".8" fill="#F7A600"/>'],
  bitget: ['#00C9D4', '<path fill="#091518" d="M13.5 9.5h5.2l-4.2 4.5h6.5l-2.5 2.7h-9.2l4.2-4.5H9.2l4.3-2.7zm5 13h-5.2l4.2-4.5H11l2.5-2.7h9.2l-4.2 4.5h4.3l-4.3 2.7z"/>'],
  kucoin: ['#23AF91', '<path fill="#fff" d="M10 10h2.8v12H10V10zm3.8 6l5.4-5.5 2 2-3.4 3.5 3.4 3.5-2 2-5.4-5.5z"/><circle cx="20.6" cy="16" r="1.6" fill="#fff"/>'],
  gateio: ['#2354E6', '<path fill="#fff" d="M16 8.5a7.5 7.5 0 1 0 7.5 7.5h-3.2a4.3 4.3 0 1 1-4.3-4.3V8.5z"/><rect x="16" y="8.5" width="7.5" height="7.5" fill="#17E6A1"/>'],
  mexc: ['#1972E2', '<path fill="#fff" d="M7.5 21.5L13 10.5l3 5.5 3-5.5 5.5 11h-3.3l-2.2-4.8-2.2 4.8h-1.6l-2.2-4.8-2.2 4.8H7.5z"/>'],
  gemini: ['#0EA5E9', '<circle cx="13.2" cy="18.2" r="5" fill="none" stroke="#fff" stroke-width="2.2"/><circle cx="18.8" cy="13.8" r="5" fill="none" stroke="#fff" stroke-width="2.2"/>'],
  bitstamp: ['#15803D', '<path fill="#fff" d="M10.5 9.5h6.3c2.8 0 4.6 1.3 4.6 3.4 0 1.4-.7 2.4-2 2.9 1.6.5 2.5 1.7 2.5 3.3 0 2.3-1.9 3.7-4.9 3.7h-6.5V9.5zm3 2.6v2.7h3c1.2 0 1.9-.5 1.9-1.4s-.7-1.3-1.9-1.3h-3zm0 5.1v3h3.4c1.4 0 2.1-.5 2.1-1.5s-.7-1.5-2.1-1.5h-3.4z"/>'],
  bitvavo: ['#0A58FF', '<path fill="#fff" d="M8.8 10.5h3.5l3.7 8.4 3.7-8.4h3.5L17.4 23h-2.8L8.8 10.5z"/>'],
  firi: ['#E11D48', '<path fill="#fff" d="M10.5 9.5h11.5v3h-8.3v2.8h6.8v2.9h-6.8V23h-3.2V9.5z"/>'],
  upbit: ['#093687', '<path fill="#fff" d="M10.5 10h3.2v7.6c0 1.6.9 2.5 2.3 2.5s2.3-.9 2.3-2.5V10h3.2v7.8c0 3.3-2.2 5.2-5.5 5.2s-5.5-1.9-5.5-5.2V10z"/>'],
  deribit: ['#0D9488', '<path fill="#fff" d="M10 9h5.8c4.1 0 6.8 2.8 6.8 7s-2.7 7-6.8 7H10V9zm3.2 2.9v8.2h2.4c2.3 0 3.7-1.5 3.7-4.1s-1.4-4.1-3.7-4.1h-2.4z"/>'],
  crypto_com: ['#002D74', '<path fill="#fff" d="M16 7.5l7.5 4.3v8.4L16 24.5l-7.5-4.3v-8.4L16 7.5zm0 2.7l-5.2 3v5.6l5.2 3 5.2-3v-5.6l-5.2-3z"/><path fill="#60A5FA" d="M13.5 13.8h5l-.8 4.4h-3.4l-.8-4.4z"/>'],
  bitfinex: ['#16A34A', '<path fill="#fff" d="M23.5 9.5c-5.8.4-11.2 4.1-13.5 9.6l2.4 2.4c3.4-1.2 8.7-4.5 11.1-12zm-14 11.8l2 2c2.5-1.8 5.2-4.6 7.2-8.2-3.2 1.8-6.4 3.9-9.2 6.2z"/>'],
  hyperliquid: ['#062420', '<path fill="#97FCE4" d="M11.6 11.8c2.2 0 3.2 1.8 4.4 1.8s2.2-1.8 4.4-1.8c2.4 0 4.1 1.9 4.1 4.2s-1.7 4.2-4.1 4.2c-2.2 0-3.2-1.8-4.4-1.8s-2.2 1.8-4.4 1.8c-2.4 0-4.1-1.9-4.1-4.2s1.7-4.2 4.1-4.2z"/>'],
  dydx: ['#1C1C2B', '<path fill="#fff" d="M18.6 9h3.2L13.4 23h-3.2L18.6 9z"/><path fill="#818CF8" d="M10.4 9h3.2l2.6 4.4-1.6 2.6L10.4 9zm7.4 9.5l1.6-2.5 2.4 7h-3.2l-.8-4.5z"/>'],
  polymarket: ['#2E5CFF', '<path fill="#fff" d="M10.5 8.5h6.7c3.1 0 5.1 1.7 5.1 4.5s-2 4.6-5.1 4.6h-3.5V23h-3.2V8.5zm3.2 2.8v3.5h3.1c1.3 0 2.2-.7 2.2-1.8s-.9-1.7-2.2-1.7h-3.1z"/>'],
  // FX, Futures & Prop
  metaapi: ['#1D4ED8', '<circle cx="16" cy="11.5" r="2.6" fill="#fff"/><circle cx="10.8" cy="20" r="2.6" fill="#93C5FD"/><circle cx="21.2" cy="20" r="2.6" fill="#34D399"/><path fill="none" stroke="#fff" stroke-width="1.6" d="M16 14.1l-4 4.2M16 14.1l4 4.2M13.4 20h5.2"/>'],
  cmc_plus500: ['#1E3A8A', '<circle cx="16" cy="11.5" r="2.4" fill="#fff"/><circle cx="10.8" cy="20" r="2.4" fill="#93C5FD"/><circle cx="21.2" cy="20" r="2.4" fill="#34D399"/><path fill="none" stroke="#fff" stroke-width="1.5" d="M16 14l-4 4.2M16 14l4 4.2M13.4 20h5.2"/>'],
  oanda: ['#0E1A18', '<circle cx="16" cy="16" r="6.8" fill="none" stroke="#22C55E" stroke-width="3.2"/><circle cx="16" cy="16" r="2.2" fill="#fff"/>'],
  tradovate: ['#1D4ED8', '<path fill="#fff" d="M8.5 10h15v3h-5.8v10h-3.4V13H8.5v-3z"/><path fill="#60A5FA" d="M19.5 18l4 5h-4v-5z"/>'],
  ninjatrader_apex: ['#EA580C', '<path fill="#fff" d="M9.5 22V10h3.1l6.8 7.6V10h3.1v12h-3.1l-6.8-7.6V22H9.5z"/>'],
  topstepx: ['#059669', '<path fill="#fff" d="M8.5 20.5h5v-4h5v-4h5v8h-15z"/><path fill="#A7F3D0" d="M18.5 9.5h5v2h-5z"/>'],
  mff_tradeify: ['#059669', '<path fill="#fff" d="M8.5 20.5h5v-4h5v-4h5v8h-15z"/><path fill="#A7F3D0" d="M18.5 9.5h5v2h-5z"/>'],
  dxtrade: ['#4F46E5', '<path fill="#fff" d="M9 10h3.5l3.5 4.8L19.5 10H23l-5.2 6 5.4 6.5h-3.5L16 17.5l-3.7 5H8.8l5.4-6.5L9 10z"/>'],
  fundednext_pips: ['#4F46E5', '<path fill="#fff" d="M10 9.5h12v3h-8.8v2.7h7.3v2.9h-7.3V23H10V9.5z"/>'],
  ftmo: ['#121620', '<path fill="#F59E0B" d="M8.5 10.5h15v2.6h-15v-2.6z"/><path fill="#fff" d="M8.5 15h10.5v2.6H8.5V15zm0 4.5h6.5V22h-6.5v-2.5z"/><circle cx="21.5" cy="19.5" r="2.2" fill="#22C55E"/>'],
  icmarkets: ['#16A34A', '<rect x="9.5" y="10" width="3" height="12" rx=".8" fill="#fff"/><path fill="#fff" d="M22.2 12.6a5.4 5.4 0 1 0 0 6.8l-2.1-1.9a2.7 2.7 0 1 1 0-3l2.1-1.9z"/>'],
  pepperstone: ['#DC2626', '<path fill="#fff" d="M10.5 9h6.4c3.2 0 5.3 1.7 5.3 4.6s-2.1 4.6-5.3 4.6h-3.2V23h-3.2V9zm3.2 2.7v3.8h3c1.4 0 2.3-.7 2.3-1.9s-.9-1.9-2.3-1.9h-3z"/>'],
  exness: ['#FACC15', '<path fill="#111318" d="M9.5 10h12.5v2.8h-9.2v2.1h7.6v2.6h-7.6v2.2h9.4v2.8H9.5V10z"/>'],
  xm: ['#DC2626', '<path fill="#fff" d="M7.5 11h3l2.5 3.8L15.5 11h3l-4 5.2 4.2 5.3h-3l-2.7-3.9-2.7 3.9h-3l4.2-5.3-4-5.2zm12.2 0h2.6l2.2 5.2 2.2-5.2h1.3v10.5h-2.2v-6.1l-1.9 4.5h-.9l-1.9-4.5v6.1h-1.4V11z"/>'],
  eightcap: ['#1D4ED8', '<circle cx="16" cy="12.5" r="3.4" fill="none" stroke="#fff" stroke-width="2.4"/><circle cx="16" cy="19.5" r="3.8" fill="none" stroke="#fff" stroke-width="2.4"/>'],
  fpmarkets: ['#0284C7', '<path fill="#fff" d="M9.5 10h13v2.8h-9.6v2.6h7.8v2.8h-7.8V23H9.5V10z"/>'],
  avatrade: ['#0369A1', '<path fill="#fff" d="M16 8.5l7 14h-3.4l-1.4-2.9h-4.4l-1.4 2.9H9l7-14zm0 5.3l-1.4 3.3h2.8L16 13.8z"/>'],
  admirals: ['#0F172A', '<path fill="#38BDF8" d="M16 8l7.5 14.5h-3.6L16 14.6l-3.9 7.9H8.5L16 8z"/><path fill="#fff" d="M13 18.8h6v2.2h-6z"/>'],
  fxpro: ['#DC2626', '<path fill="#fff" d="M9.5 10h12v2.8h-8.8v2.5h7.2v2.7h-7.2V23H9.5V10z"/><circle cx="21" cy="20.8" r="2.2" fill="#FCA5A5"/>'],
  forex_com: ['#111827', '<path fill="#38BDF8" d="M9 12.5h14v2.4H9v-2.4zm0 4.6h10v2.4H9v-2.4z"/><circle cx="21.5" cy="18.3" r="1.8" fill="#22C55E"/>'],
});

const CATEGORY_TONES = Object.freeze({
  stocks: '#1E3A5F',
  nordic: '#0E4A6B',
  crypto: '#422E0D',
  fx: '#312E81',
  universal: '#1F2937',
});

function escAttr(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function brokerLogoHtml(id, badge = 'BRK', size = 'md', category = 'stocks') {
  const key = String(id || '').trim().toLowerCase();
  const sizeCls = size === 'sm' ? 'is-sm' : size === 'lg' ? 'is-lg' : 'is-md';

  const local = LOCAL_COMPANY_LOGOS[key];
  if (local) {
    const [src] = local;
    const isNortivo = src.includes('nortivo-approved');
    return `<span class="pt-blogo pt-blogo-img ${sizeCls}${isNortivo ? ' is-nortivo' : ''}" aria-hidden="true"><img src="${escAttr(src)}" alt="" decoding="async" width="28" height="28"></span>`;
  }

  const vec = VECTOR_MARKS[key];
  if (vec) {
    const [bg, shapes] = vec;
    return `<span class="pt-blogo pt-blogo-svg ${sizeCls}" aria-hidden="true"><svg viewBox="0 0 32 32" width="32" height="32" focusable="false"><rect width="32" height="32" rx="8" fill="${bg}"/>${shapes}</svg></span>`;
  }

  const tone = CATEGORY_TONES[category] || '#1E293B';
  const txt = escAttr(String(badge || key || 'BRK').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4) || 'BRK');
  const fs = txt.length >= 4 ? '9' : txt.length === 3 ? '10.5' : '12';
  return `<span class="pt-blogo pt-blogo-svg ${sizeCls}" aria-hidden="true"><svg viewBox="0 0 32 32" width="32" height="32" focusable="false"><rect width="32" height="32" rx="8" fill="${tone}"/><text x="16" y="19.6" text-anchor="middle" fill="#F1F5F9" font-size="${fs}" font-weight="700" font-family="Inter,sans-serif">${txt}</text></svg></span>`;
}
