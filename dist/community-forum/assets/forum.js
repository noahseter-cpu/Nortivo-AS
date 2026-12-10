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
  const more = get('more');
  const retry = get('retry');
  const action = get('compose-link');
  const composer = get('composer');
  const form = get('compose-form');
  const account = get('account-link');
  const accountStatus = get('account-status');
  const moderation = get('moderate');
  const dateFormat = new Intl.DateTimeFormat('en', { dateStyle:'medium' });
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
  let pending = false;
  let pageGeneration = 0;
  let lastDraft = null;

  function el(tag, value, className) {
    const node = document.createElement(tag);
    if (value != null) node.textContent = value;
    if (className) node.className = className;
    return node;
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

  async function loadPage(append = false) {
    const generation = ++pageGeneration;
    retry.hidden = true;
    more.disabled = true;
    if (!append) {
      entries.replaceChildren();
      get('thread').replaceChildren();
      announce(page === 'reports' ? 'Loading reports…' : 'Loading discussions…');
    }
    const result = await request({mode:page,...(page === 'thread' ? {thread:threadId} : {}),...(append && cursor ? {before:cursor} : {})});
    if (generation !== pageGeneration) return;
    more.disabled = false;
    if (result.error || !Array.isArray(result.entries)) {
      announce(errorText[result.error] || errorText.unavailable);
      more.hidden = true;
      retry.hidden = false;
      return;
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
    cursor = result.next || null;
    more.hidden = !cursor;
    if (entries.children.length || append) announce('');
    else announce({feed:'No discussions yet.',thread:'No replies yet.',reports:'No reports awaiting review.'}[page]);
  }

  function renderPost(post, listItem) {
    const article = el('article',null,post.id === threadId ? 'item' : undefined);
    if (post.title) {
      const heading = el('h3');
      if (listItem) heading.append(link(forumUrl(location.origin,{thread:post.id}),post.title));
      else heading.textContent = post.title;
      article.append(heading);
    }
    const meta = el('p',null,'meta');
    meta.append(el('span',post.author || 'Member'));
    const date = new Date(post.postedAt);
    if (Number.isFinite(date.valueOf())) {
      const time = el('time',dateFormat.format(date));
      time.dateTime = date.toISOString();
      meta.append(time);
    }
    const ref = reportReference(post.source);
    if (ref) meta.append(link(ref.href,ref.title));
    if (page === 'reports' && post.reports) meta.append(el('span',post.reports + (post.reports === 1 ? ' report' : ' reports')));
    article.append(meta,el('p',post.body,'message'));
    if (session?.verified) {
      const own = post.author === session.author;
      const op = page === 'reports' ? 'hide' : own ? 'remove' : 'report';
      const label = {hide:'Hide post',remove:'Remove',report:'Report'}[op];
      const buttons = el('div',null,'item-actions');
      const button = el('button',label,'secondary');
      button.type = 'button';
      button.addEventListener('click', () => actOnPost(op,post.id,button));
      buttons.append(button);
      article.append(buttons);
    }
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
    const previous = session;
    const result = await request({mode:'session'});
    session = result.error ? null : result;
    account.href = signInLink();
    account.textContent = session?.signed ? 'Open your Nortivo account ↗' : 'Sign in to Nortivo ↗';
    account.target = '_blank';
    account.rel = 'noopener';
    moderation.hidden = !session?.moderator;
    if (previous && previous.author !== session?.author && !composer.hidden) {
      composer.hidden = true;
      form.reset();
      lastDraft = null;
      accountStatus.hidden = false;
      accountStatus.textContent = 'Your sign-in changed. Open the composer again to start a new post.';
    }
    return previous?.author !== session?.author;
  }

  function showCompose() {
    if (!onInvest) return;
    if (!session?.verified) {
      accountStatus.replaceChildren(document.createTextNode(session?.signed ? 'Verify your email to post. ' : 'Sign in to post. '));
      const signIn = link(signInLink(),session?.signed ? 'Open your account ↗' : 'Open sign-in ↗');
      signIn.target = '_blank';
      signIn.rel = 'noopener';
      accountStatus.append(signIn);
      accountStatus.hidden = false;
      return;
    }
    accountStatus.hidden = true;
    composer.hidden = false;
    (threadId ? get('post-body') : get('post-title')).focus();
  }

  action.href = forumUrl(invest,{compose:'1',thread:threadId,chart:initialSource});
  if (onInvest) action.addEventListener('click',event=>{ event.preventDefault(); showCompose(); });
  if (threadId) {
    action.textContent = 'Reply';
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
    pending = true;
    const submit = form.querySelector('[type=submit]');
    submit.disabled = true;
    const result = await request(null,{...values,id:lastDraft.id});
    pending = false;
    submit.disabled = false;
    if (result.error) {
      announce(errorText[result.error] || errorText.unavailable);
      return;
    }
    const destination = forumUrl(location.origin,{thread:result.thread});
    if (threadId && idPattern.test(result.thread)) {
      form.reset();
      composer.hidden = true;
      lastDraft = null;
      await loadPage();
      announce('Reply posted.');
    } else if (idPattern.test(result.thread)) location.assign(destination);
    else announce(errorText.unavailable);
  });

  get('cancel-compose').addEventListener('click',()=>{ composer.hidden=true; action.focus(); });
  more.addEventListener('click',()=>loadPage(true));
  retry.addEventListener('click',()=>loadPage());
  moderation.addEventListener('click',()=>{
    if (!session?.moderator) return;
    page = 'reports';
    get('feed-title').textContent = 'Reported posts';
    document.querySelector('.back').hidden = false;
    action.hidden = true;
    composer.hidden = true;
    loadPage();
  });

  if (onInvest) document.addEventListener('visibilitychange',async ()=>{
    if (document.hidden) return;
    const changed = await readSession();
    if (changed) {
      await loadPage();
      if (search.get('compose') === '1') showCompose();
    }
  });
  readSession().then(()=>{
    loadPage();
    if (search.get('compose') === '1') showCompose();
  });
})();
