(() => {
  const root = document.querySelector('[data-league-api]');
  const allowedHost = location.origin === 'https://invest.nortivo.no'
    || location.protocol === 'http:' && location.hostname === 'invest.localhost';
  const endpoint = '/.netlify/functions/terminal?action=market-league';
  let session = null;
  let sessionRead = null;

  async function send(options) {
    try {
      const result = await fetch(endpoint, { credentials: 'same-origin', cache: 'no-store', ...options });
      const body = await result.json();
      return body && typeof body === 'object' ? body : { error: 'server' };
    } catch {
      return { error: 'offline' };
    }
  }

  function currentSession() {
    if (!sessionRead) {
      sessionRead = send().then(result => {
        session = result.error ? null : result;
        document.documentElement.classList.toggle('signed', session?.signed === true);
        if (!session) sessionRead = null;
        return session;
      });
    }
    return sessionRead;
  }

  async function command(type, action, input) {
    if (!root || !allowedHost) return { error: 'offline' };
    const identity = await currentSession();
    const result = await send({
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(identity?.csrfToken ? { 'X-CSRF-Token': identity.csrfToken } : {}) },
      body: JSON.stringify({ type, action, input }),
    });
    if (result.error === 'csrf' || result.error === 'signin') {
      session = null;
      sessionRead = null;
      document.documentElement.classList.remove('signed');
    }
    return result;
  }

  window.AndraLeague = {
    ready: Boolean(root && allowedHost),
    signed: () => session?.verified === true,
    session: () => root && allowedHost ? currentSession() : Promise.resolve(null),
    rpc: (action, input = {}) => command('rpc', action, input),
    play: ({ action, ...input }) => command('game', action, input),
  };
  if (window.AndraLeague.ready) {
    void currentSession();
    const invite = new URLSearchParams(location.search).get('join');
    if (/^[A-Za-z0-9]{8}$/.test(invite || '')) {
      document.addEventListener('click', event => {
        const link = event.target.closest('a[href]');
        if (!link) return;
        const url = new URL(link.href);
        if (url.origin !== location.origin || url.pathname !== '/account/' || url.searchParams.get('from') !== 'leagues') return;
        url.searchParams.set('join', invite);
        link.href = url.href;
      });
    }
  }
})();
