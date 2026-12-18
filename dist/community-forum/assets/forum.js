(() => {
  const get = id => document.getElementById(id);
  const company = document.querySelector('meta[name=nortivo-company-origin]').content;
  const invest = document.querySelector('meta[name=nortivo-invest-origin]').content;
  const onInvest = location.origin === invest;
  const endpoint = '/.netlify/functions/terminal?action=community-forum';
  const search = new URLSearchParams(location.search);
  const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  const sections = { desk_view:'Desk view', takeaways:'Takeaways', equities:'Equities', rates:'Rates', credit:'Credit',
    fx:'FX', commodities:'Commodities', volatility:'Volatility', international:'International', digital:'Digital assets' };
  const threadId = idPattern.test(search.get('thread') || '') ? search.get('thread') : null;
  const initialSource = reportReference(search.get('chart')) ? search.get('chart') : null;
  const entries = get('entries');
  const status = get('status');
  const emptyTopics = get('empty-topics');
  const more = get('more');
  const retry = get('retry');
  const refresh = get('refresh-feed');
  const action = get('compose-link');
  const gate = get('compose-gate');
  const gateCopy = get('compose-gate-copy');
  const composer = get('composer');
  const composeStatus = get('compose-status');
  const form = get('compose-form');
  const account = get('account-link');
  const accountStatus = get('account-status');
  const moderation = get('moderate');
  const dateFormat = new Intl.DateTimeFormat('en', { dateStyle:'medium' });
  const timeFormat = new Intl.DateTimeFormat('en-GB', { timeStyle:'short' });
  const errorText = {
    busy:'Too many requests. Wait a moment and try again.',
    missing:'This discussion is no longer available.',
    signin:'Sign in with your Nortivo account to continue.',
    verify:'Verify your email in your Nortivo account to continue.',
    csrf:'Your session changed. Refresh your account and try again.',
    stepup:'Confirm a fresh authenticator code in your Nortivo account to review reports.',
    forbidden:'Your account does not have access to moderation.',
    cursor:'The discussion list changed. Reload to see the current posts.',
    conflict:'This post could not be confirmed. Edit the text and try again.',
    invalid:'Check the title and message before posting.',
    unavailable:'The forum is temporarily unavailable. Try again shortly.',
  };
  let session = null;
  let page = threadId ? 'thread' : 'feed';
  let cursor = null;
  let pending = null;
  let sessionGeneration = 0;
  let pageGeneration = 0;
  let lastDraft = null;
  let resumeCompose = search.get('compose') === '1';

  function el(tag, value, className) {
    const node = document.createElement(tag);
    if (value != null) node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function initializeDisclosures() {
    const media = matchMedia('(max-width: 800px)');
    const menu = { button:get('forum-menu-toggle'), panel:get('forum-nav') };
    const info = { button:get('forum-info-toggle'), panel:get('forum-info'), close:get('forum-info-close') };
    const disclosures = [menu, info];
    const set = ({ button, panel }, open) => {
      button.setAttribute('aria-expanded', String(open));
      panel.classList.toggle('is-open', open);
    };
    for (const item of disclosures) {
      item.button.hidden = false;
      item.button.addEventListener('click', event => {
        const open = item.button.getAttribute('aria-expanded') !== 'true';
        for (const other of disclosures) set(other, other === item && open);
        if (open && event.detail === 0) (item.close || item.panel.querySelector('a'))?.focus();
      });
    }
    // On a phone each disclosure covers part of the room. Reveal the next
    // control as soon as focus or a pointer moves outside the open panel.
    const dismissOutside = event => {
      if (!media.matches) return;
      for (const item of disclosures) {
        if (item.button.getAttribute('aria-expanded') === 'true'
          && !item.button.contains(event.target) && !item.panel.contains(event.target)) {
          set(item, false);
        }
      }
    };
    document.addEventListener('focusin', dismissOutside);
    document.addEventListener('pointerdown', dismissOutside);
    info.close.hidden = false;
    info.close.addEventListener('click', () => { set(info,false); info.button.focus(); });
    media.addEventListener('change', () => {
      for (const item of disclosures) set(item,false);
    });
    document.addEventListener('keydown',event => {
      if (event.key !== 'Escape' || !media.matches) return;
      const active = disclosures.find(item => item.button.getAttribute('aria-expanded') === 'true');
      if (!active) return;
      set(active,false);
      active.button.focus();
    });
    moderation.addEventListener('click', () => set(info,false));
    document.body.classList.add('forum-ready');
  }

  // A phone keyboard can cover the composer without resizing the layout viewport.
  // Leave pinch zoom and ordinary viewport changes to the browser.
  function fitComposer() {
    const view = window.visualViewport;
    const keyboard = view && !composer.hidden && view.scale === 1 &&
      view.height < document.documentElement.clientHeight - 96;
    const body = document.body;
    body.classList.toggle('keyboard-open', Boolean(keyboard));
    if (keyboard) body.style.setProperty('--forum-height', Math.floor(view.height) + 'px');
    else body.style.removeProperty('--forum-height');
  }
  window.visualViewport?.addEventListener('resize', fitComposer);

  function setComposer(open, focus = false) {
    composer.hidden = !open;
    fitComposer();
    gate.hidden = open || page === 'reports';
    composeStatus.hidden = true;
    if (focus) (open ? get(threadId ? 'post-body' : 'post-title') : action).focus();
  }

  function reportReference(value) {
    const match = /^(\d{4}-\d{2}-\d{2})\.([a-z_]{2,20})$/.exec(value || '');
    if (!match || !Object.hasOwn(sections,match[2])) return null;
    const date = new Date(match[1] + 'T00:00:00Z');
    if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0,10) !== match[1]) return null;
    return { href:new URL('/reports/' + match[1] + '/',company).href, title:match[1] + ' · ' + sections[match[2]] };
  }

  function link(url, text) {
    const anchor = el('a', text);
    anchor.href = url;
    return anchor;
  }

  function forumUrl(origin, params = {}) {
    const url = new URL('/forum/', origin);
    for (const [key,value] of Object.entries(params)) if (value) url.searchParams.set(key,value);
    return url.href;
  }

  function signInLink() {
    return new URL(session?.signed ? '/en/portfolio/?tab=account' : '/en/portfolio/?auth=login', invest).href;
  }

  async function request(params, body) {
    const suffix = params ? '&' + new URLSearchParams(params) : '';
    try {
      const options = { credentials:'same-origin', cache:'no-store', signal:AbortSignal.timeout(12_000) };
      if (body) Object.assign(options, {
        method:'POST', headers:{'Content-Type':'application/json','X-CSRF-Token':session?.csrf || ''},
        body:JSON.stringify(body),
      });
      const result = await fetch(endpoint + suffix,options);
      const json = await result.json();
      return result.ok ? json : { error:json.error || 'unavailable' };
    } catch { return { error:'unavailable' }; }
  }

  function announce(text) {
    status.textContent = text;
    status.hidden = !text;
  }

  async function loadPage({ append = false, refreshing = false } = {}) {
    const generation = ++pageGeneration;
    retry.hidden = true;
    more.disabled = true;
    more.textContent = page === 'reports' ? 'Load older reports' : page === 'thread' ? 'Load older replies' : 'Load older discussions';
    refresh.hidden = false;
    refresh.setAttribute('aria-busy', 'true');
    if (!append && !refreshing) {
      document.querySelector('.fm-room').dataset.view = page;
      emptyTopics.hidden = true;
      entries.replaceChildren();
      get('thread').replaceChildren();
      announce(page === 'reports' ? 'Loading reports…' : 'Loading discussions…');
    }
    const result = await request({mode:page,...(page === 'thread' ? {thread:threadId} : {}),...(append && cursor ? cursor : {})});
    if (generation !== pageGeneration) return;
    more.disabled = false;
    refresh.removeAttribute('aria-busy');
    if (result.error || !Array.isArray(result.entries)) {
      const message = errorText[result.error] || errorText.unavailable;
      if ((page === 'reports' && (!append || result.error !== 'unavailable')) || result.error === 'missing') {
        entries.replaceChildren();
        get('thread').replaceChildren();
      }
      emptyTopics.hidden = true;
      announce(message);
      more.hidden = true;
      const canResume = append && entries.children.length > 0 && result.error !== 'cursor';
      retry.textContent = canResume ? 'Retry loading older posts' : 'Try again';
      retry.dataset.append = String(canResume);
      retry.hidden = false;
      return;
    }
    if (refreshing) {
      entries.replaceChildren();
      get('thread').replaceChildren();
      emptyTopics.hidden = true;
    }
    if (!append && result.thread) {
      get('feed-title').textContent = 'Discussion';
      get('thread').append(renderPost(result.thread,false));
    }
    for (const post of result.entries) {
      const item = el('li',null,'item');
      item.append(renderPost(post,page === 'feed'));
      entries.append(item);
    }
    cursor = result.next ? {before:result.next} : null;
    if (cursor && page === 'reports' && result.nextAt) cursor.beforeAt = result.nextAt;
    more.hidden = !cursor;
    if (entries.children.length || append) announce('');
    else {
      announce({feed:'No discussions yet.',thread:'No replies yet.',reports:'No reports awaiting review.'}[page]);
      emptyTopics.hidden = page !== 'feed';
    }
  }

  function renderPost(post, listItem) {
    const author = post.author || 'Member';
    const own = session?.verified && post.author === session.author;
    const article = el('article',null,own ? 'fm-m is-me' : 'fm-m');
    const bubble = el('div',null,'fm-b');
    if (!own) {
      const initial = Array.from(author.trim())[0]?.toLocaleUpperCase('en') || 'M';
      const avatar = el('span',initial,'fm-av');
      avatar.setAttribute('aria-hidden','true');
      article.append(avatar);
    }

    const meta = el('p',null,'meta');
    meta.append(el('span',author));
    const date = new Date(post.postedAt);
    if (Number.isFinite(date.valueOf())) {
      const time = el('time',dateFormat.format(date) + ' · ' + timeFormat.format(date));
      time.dateTime = date.toISOString();
      meta.append(time);
    }
    const ref = reportReference(post.source);
    if (ref) meta.append(link(ref.href,ref.title));
    if (page === 'reports' && post.reports) meta.append(el('span',post.reports + (post.reports === 1 ? ' report' : ' reports')));
    bubble.append(meta);
    if (post.title) {
      const heading = el('h2');
      if (listItem) heading.append(link(forumUrl(location.origin,{thread:post.id}),post.title));
      else heading.textContent = post.title;
      bubble.append(heading);
    }
    bubble.append(el('p',post.body,'message'));
    if (session?.verified) {
      const op = page === 'reports' ? 'hide' : own ? 'remove' : 'report';
      const label = {hide:'Hide post',remove:'Remove',report:'Report'}[op];
      const buttons = el('div',null,'item-actions');
      const button = el('button',label,'fm-link');
      button.type = 'button';
      button.addEventListener('click', () => actOnPost(op,post.id,button));
      buttons.append(button);
      bubble.append(buttons);
    }
    article.append(bubble);
    return article;
  }

  async function actOnPost(op, id, button) {
    if (!idPattern.test(id)) return;
    if (op !== 'report' && !window.confirm(op === 'hide' ? 'Hide this post from the public forum?' : 'Remove this post from the public forum?')) return;
    button.disabled = true;
    const result = await request(null,{op,id});
    button.disabled = false;
    if (result.error) announce(errorText[result.error] || errorText.unavailable);
    else if (op === 'report') { button.textContent = 'Reported'; button.disabled = true; announce('Report received.'); }
    else if (op === 'remove' && id === threadId) location.assign(forumUrl(location.origin));
    else await loadPage();
  }

  async function readSession() {
    if (!onInvest) return;
    const generation = ++sessionGeneration;
    const result = await request({mode:'session'});
    if (generation !== sessionGeneration) return false;
    const previous = session;
    session = result.error ? null : result;
    account.href = signInLink();
    account.textContent = session?.signed ? 'Open your Nortivo account ↗' : 'Sign in to Nortivo ↗';
    account.target = '_blank';
    account.rel = 'noopener';
    moderation.hidden = !session?.moderator;
    gateCopy.hidden = Boolean(session?.verified);
    if (previous && previous.author !== session?.author) {
      // Cancel only this tab's UI ownership. A late receipt remains with
      // its original draft and cannot reset a different member's form.
      pending = null;
      setSending(false);
      setComposer(false);
      form.reset();
      lastDraft = null;
      accountStatus.hidden = false;
      accountStatus.textContent = 'Your sign-in changed. Open the composer again to start a new post.';
    }
    if (page === 'reports' && !session?.moderator) {
      page = threadId ? 'thread' : 'feed';
      get('feed-title').textContent = threadId ? 'Discussion' : 'Discussions';
      document.querySelector('.back').hidden = !threadId;
    }
    return previous?.author !== session?.author || previous?.signed !== session?.signed
      || previous?.verified !== session?.verified || previous?.moderator !== session?.moderator;
  }

  function showCompose() {
    if (!onInvest) return;
    if (!session?.verified) {
      resumeCompose = true;
      gate.hidden = true;
      const instruction = session?.signed
        ? 'Verify your email, then return to this tab to post.'
        : 'Open sign-in in a separate tab, then return here to post.';
      accountStatus.replaceChildren(el('span',instruction));
      const signIn = link(signInLink(),session?.signed ? 'Open your account' : 'Open sign-in');
      signIn.className = 'fm-go';
      signIn.append(action.querySelector('svg').cloneNode(true));
      signIn.target = '_blank';
      signIn.rel = 'noopener';
      accountStatus.append(signIn);
      accountStatus.hidden = false;
      signIn.focus();
      return;
    }
    resumeCompose = false;
    accountStatus.hidden = true;
    setComposer(true,true);
  }

  action.href = forumUrl(invest,{compose:'1',thread:threadId,chart:initialSource});
  if (onInvest) action.addEventListener('click',event=>{ event.preventDefault(); showCompose(); });
  if (threadId) {
    get('compose-label').textContent = 'Reply';
    document.querySelector('.back').hidden = false;
    get('compose-title').textContent = 'Reply';
    get('title-field').hidden = true;
    get('post-title').required = false;
    more.textContent = 'Load older replies';
    entries.setAttribute('aria-label','Replies');
  } else if (initialSource) {
    const reference = reportReference(initialSource);
    const summary = get('report-source');
    summary.append(document.createTextNode('Discussing '),link(reference.href,reference.title));
    summary.hidden = false;
    get('source-field').hidden = false;
    get('post-title').value = reference.title;
  }

  function setSending(sending) {
    get('post-title').readOnly = sending;
    get('post-body').readOnly = sending;
    get('add-source').disabled = sending;
    get('cancel-compose').disabled = sending;
    form.querySelector('[type=submit]').disabled = sending;
    form.setAttribute('aria-busy',String(sending));
  }

  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if (pending || !session?.verified) return;
    const values = {op:threadId?'reply':'create',body:get('post-body').value.trim()};
    if (threadId) values.thread = threadId;
    else {
      values.title = get('post-title').value.trim();
      if (initialSource && get('add-source').checked) values.source = initialSource;
    }
    const signature = JSON.stringify(values);
    if (lastDraft?.signature !== signature) lastDraft = {signature,id:crypto.randomUUID()};
    const draft = lastDraft;
    pending = draft;
    setSending(true);
    const result = await request(null,{...values,id:draft.id});
    if (pending !== draft) return;
    pending = null;
    setSending(false);
    if (result.error) {
      composeStatus.textContent = errorText[result.error] || errorText.unavailable;
      composeStatus.hidden = false;
      return;
    }
    const destination = forumUrl(location.origin,{thread:result.thread});
    if (threadId && idPattern.test(result.thread)) {
      form.reset();
      setComposer(false,true);
      lastDraft = null;
      await loadPage();
      announce('Reply posted.');
    } else if (idPattern.test(result.thread)) location.assign(destination);
    else announce(errorText.unavailable);
  });

  get('cancel-compose').addEventListener('click',()=>setComposer(false,true));
  more.addEventListener('click',()=>loadPage({ append: true }));
  retry.addEventListener('click',()=>loadPage({ append: retry.dataset.append === 'true' }));
  refresh.addEventListener('click',()=>{
    if (!refresh.hasAttribute('aria-busy')) loadPage({ refreshing: true });
  });
  moderation.addEventListener('click',()=>{
    if (!session?.moderator) return;
    page = 'reports';
    get('feed-title').textContent = 'Reported posts';
    document.querySelector('.back').hidden = false;
    setComposer(false);
    accountStatus.hidden = true;
    get('main').focus();
    loadPage();
  });

  initializeDisclosures();

  if (onInvest) document.addEventListener('visibilitychange',async ()=>{
    if (document.hidden) return;
    const changed = await readSession();
    if (changed) {
      await loadPage();
      if (resumeCompose) showCompose();
    }
  });
  readSession().then(()=>{
    loadPage();
    if (resumeCompose) showCompose();
  });
})();
