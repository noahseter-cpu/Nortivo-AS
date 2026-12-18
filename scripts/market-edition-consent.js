// Only the user can enable optional TradingView widgets. Opening or dismissing
// this panel must have no effect on consent or on the first-party quote feed.
(() => {
  'use strict';
  const key = 'nortivo-edition-consent';
  const lifetime = 365 * 24 * 60 * 60 * 1000;
  const root = document.documentElement;
  const body = document.body;
  const base = body.dataset.companyBase || body.getAttribute('data-base') || '';
  let preference = null;
  let button, panel;
  try {
    const stored = JSON.parse(localStorage.getItem(key));
    const age = Date.now() - stored?.at;
    if (age >= 0 && age < lifetime && [0, 1].includes(stored?.tv)) preference = stored;
  } catch { /* Private browsing can disable storage. */ }

  function has(name) {
    return name === 'tv' && preference?.tv === 1;
  }

  function choose(enabled) {
    const revoke = has('tv') && !enabled;
    preference = { tv: enabled ? 1 : 0, at: Date.now() };
    try { localStorage.setItem(key, JSON.stringify(preference)); } catch { /* Keep this page's choice. */ }
    panel?.close();
    button?.remove();
    root.classList.toggle('ck-tv', enabled);
    if (revoke) {
      // Unload previously embedded third-party frames.
      location.reload();
      return;
    }
    document.dispatchEvent(new CustomEvent(key));
  }

  const style = document.createElement('style');
  style.textContent = `
    .nt-cookie-button, .nt-cookie-panel {
      --cookie-left: max(14px, env(safe-area-inset-left, 0px));
      --cookie-bottom: calc(var(--home-tape-inset, env(safe-area-inset-bottom, 0px)) + 12px);
      font-family: Inter, system-ui, sans-serif;
      color: #f1f3f5;
      position: fixed;
      inset: auto auto var(--cookie-bottom) var(--cookie-left);
      margin: 0;
      box-sizing: border-box;
    }
    .nt-cookie-button {
      z-index: 18;
      min-height: 44px;
      min-width: 44px;
      padding: 0 11px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      background: transparent;
      border: 0;
      cursor: pointer;
      font-size: 13px;
      color: #d4d8dd;
      isolation: isolate;
    }
    .nt-cookie-button::before {
      content: ""; position: absolute; inset: 4px 0; z-index: -1;
      border-radius: 22px; background: #101215ed; border: 1px solid #ffffff32;
    }
    .nt-cookie-button:is(:hover,:focus-visible)::before { border-color: #ffffff73; }
    .nt-cookie-button svg { width: 18px; height: 18px; flex: none; }
    .nt-cookie-button:focus-visible, .nt-cookie-panel :focus-visible { outline: 2px solid white; outline-offset: 2px; }
    .nt-cookie-button[inert], body:has(:is(.site-header.is-open,dialog[open],#sheet.open)) .nt-cookie-button { visibility: hidden; }
    .nt-cookie-panel {
      color-scheme: dark; text-align: left; width: min(338px, calc(100% - var(--cookie-left) - 14px));
      max-height: calc(100dvh - var(--cookie-bottom) - 12px); overflow: auto; overscroll-behavior: contain;
      padding: 18px; border: 1px solid #ffffff30; border-radius: 18px;
      background: linear-gradient(135deg,#191c20,#0b0d0f); box-shadow: 0 14px 50px #0008;
    }
    .nt-cookie-panel::backdrop { background: #02030666; }
    .nt-cookie-panel h2 { color: #f5f6f7; font: 600 18px/1.25 Inter,system-ui,sans-serif; margin: 0 34px 10px 0; letter-spacing: -.025em; }
    .nt-cookie-panel p { color: #c3c8ce; font: 400 14px/1.5 Inter,system-ui,sans-serif; margin: 0; }
    .nt-cookie-panel a { display: inline-flex; align-items: center; min-height: 44px; color: #e6e8ea; font-size: 14px; text-decoration: underline; text-underline-offset: 3px; }
    .nt-cookie-panel div { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 6px; }
    .nt-cookie-panel button { box-sizing: border-box; min-height: 44px; padding: 0 8px; border: 1px solid #ffffff3b; border-radius: 10px; color: #f5f6f8; font: 500 14px Inter,system-ui,sans-serif; background: #ffffff09; cursor: pointer; }
    .nt-cookie-panel .nt-cookie-close { position: absolute; top: 6px; right: 5px; width: 44px; border: 0; font-size: 23px; background: transparent; }
    .nt-cookie-panel button:is(:hover,:focus-visible) { background: #ffffff1c; }
    @media (prefers-reduced-motion:no-preference) {
      .nt-cookie-panel[open] { animation: nt-cookie-show .18s ease-out; }
      @keyframes nt-cookie-show { from { opacity: 0; transform: translateY(7px); } }
    }
    @media (max-width: 700px) {
      .nt-cookie-button { padding: 0; }
      .nt-cookie-button span { display: none; }
      .nt-cookie-button::before { inset: 3px; }
    }
  `;
  document.head.appendChild(style);

  function open() {
    if (!panel) {
      panel = document.createElement('dialog');
      panel.className = 'nt-cookie-panel';
      panel.setAttribute('aria-labelledby','nt-cookie-title');
      panel.setAttribute('aria-describedby','nt-cookie-details');
      panel.innerHTML = `
        <h2 id="nt-cookie-title">Chart cookies</h2>
        <button type="button" class="nt-cookie-close" aria-label="Close cookie settings">×</button>
        <p id="nt-cookie-details">Allow TradingView to use cookies for embedded charts and quotes? Sign-in cookies stay on either way.</p>
        <a>Privacy and cookies</a>
        <div><button type="button" data-ck="yes">Accept</button><button type="button" data-ck="no">Decline</button></div>`;
      panel.querySelector('a').href = base + 'privacy/#storage';
      panel.querySelector('.nt-cookie-close').onclick = () => panel.close();
      panel.querySelector('[data-ck=yes]').onclick = () => choose(true);
      panel.querySelector('[data-ck=no]').onclick = () => choose(false);
      panel.addEventListener('click',event => {
        if (event.target !== panel) return;
        const rect = panel.getBoundingClientRect();
        if (event.clientY < rect.top || event.clientY > rect.bottom || event.clientX < rect.left || event.clientX > rect.right) panel.close();
      });
      body.append(panel);
    }
    panel.querySelector('h2').textContent = preference ? 'Chart cookies · ' + (has('tv') ? 'On' : 'Off') : 'Chart cookies';
    if (!panel.open) panel.showModal();
  }

  document.addEventListener('click',event => {
    const link = event.target.closest?.('[data-ck-open],[data-ck-allow]');
    if (!link) return;
    event.preventDefault();
    if (link.hasAttribute('data-ck-open')) open();
    else if (link.getAttribute('data-ck-allow') === 'tv') choose(true);
  });
  window.AndraConsent = { has, open };
  root.classList.toggle('ck-tv', has('tv'));
  const hero = document.querySelector('main[data-home-layout] .sec--hero');
  if (!preference && (hero || !document.querySelector('[data-ck-open], .lm-prices'))) {
    button = document.createElement('button');
    button.className = 'nt-cookie-button';
    button.type = 'button';
    button.setAttribute('aria-label','Cookie settings');
    button.setAttribute('aria-haspopup','dialog');
    button.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M20.9 12.3a9.15 9.15 0 1 1-9.2-9.5 4.1 4.1 0 0 0 4.2 5.1 4.2 4.2 0 0 0 5 4.4Z"/>
      <path stroke-width="2.5" d="M8 10h.01M14.8 15.6h.01M9.2 16h.01M12 12.8h.01"/>
    </svg><span>Cookies</span>`;
    button.onclick = open;
    (hero || body).append(button);
  }
})();
