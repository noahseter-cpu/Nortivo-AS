const protectedFields = /\s+data-(?:league-api|league-key|api|key)=["'][^"']*["']/gi;

function replacePart(text, from, to, replacement) {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start);
  if (start < 0 || end < 0) throw new Error('The archived interview controller has changed.');
  return text.slice(0, start) + replacement + text.slice(end);
}

export function localInterviewPage(html, history) {
  const home = '/assets/brand/nortivo-approved.png';
  let page = html
    .replace(protectedFields, '')
    .replace(/<script\b[^>]*assets\/league-api\.js[^>]*>\s*<\/script>/ig, '')
    .replace(/data-horse="[^"]*"/g, 'data-horse="' + home + '"');
  if (history) {
    return page.replace('Every mock interview you have done, with its report.',
      'Review scores and feedback saved in this browser. Reports expire after 30 days and can be deleted here.');
  }
  page = page.replace('answered aloud', 'answered in writing').replace(/<div><p class="iv-lab" id="iv-l-mode">Answer by<\/p>[\s\S]*?<\/div><\/div>/,
    '<p class="iv-small">Type answers and review the scoring guide. Saved reports record scores and rubric feedback.</p>');
  return page;
}

export function localInterviewAsset(text, file) {
  if (file === 'interview-core.js') {
    let core = text.replace('var b=window.AndraLeague,K=', 'var K=');
    core = replacePart(core, 'function A()', 'function M()', `function A() {
  try {
    const state = JSON.parse(localStorage.getItem(U));
    if (!state || typeof state !== 'object' || Array.isArray(state)) return {};
    const original = Array.isArray(state.reports) ? state.reports : [];
    state.reports = original.filter(report => report && N[report.track] && Array.isArray(report.items)
      && Date.parse(report.d) > Date.now() - 30 * 86_400_000).slice(-Q);
    if (original.length !== state.reports.length || original.some(report => report?.items?.some(item => item?.x))) T(state);
    return state;
  } catch { return {}; }
}
function T(state) {
  try {
    // A stored report can reconstruct ratings and feedback without a typed transcript.
    localStorage.setItem(U, JSON.stringify(state, (key, value) => key === 'x' ? undefined : value));
    return true;
  } catch { return false; }
}
` + core.slice(core.indexOf('function E('), core.indexOf('function M(')));
    core = replacePart(core, 'function M()', 'function tt(', `function M() { return false; }
function V() {
  const rows = (A().reports || []).map((report, index) => D(report, 'l' + index + '-' + report.d, true));
  rows.sort((left, right) => Date.parse(left.at) - Date.parse(right.at));
  return Promise.resolve({ rows, where: 'browser' });
}
function X(report) {
  const state = A();
  state.reports = (state.reports || []).concat(report).slice(-Q);
  return Promise.resolve({ where: T(state) ? 'browser' : 'session' });
}
function Z() { return Promise.resolve(0); }
function $(row) {
  const state = A();
  state.reports = (state.reports || []).filter(report => report.d !== row.report.d);
  return Promise.resolve(T(state));
}
function W() {
  const state = A();
  delete state.reports;
  return Promise.resolve(T(state));
}
`);
    core = core.replace('ANDRA MARKETS', 'NORTIVO');
    if (/\.rest\(|window\.AndraLeague/.test(core)) throw new Error('An archived interview account backend remains.');
    return core;
  }
  if (file === 'interview-sim.js') {
    let runner = text.replace('window.SpeechRecognition||window.webkitSpeechRecognition', 'null');
    runner = runner.replace(/\"\+\(g==="voice"\?"Your voice is turned into text[\s\S]*?Sign in<\/a>'\)\+"<\/p>"/,
      'This practice saves ratings and feedback in this browser.</p>"');
    runner = replacePart(runner, '_=n.res.where===', ';f.innerHTML=r.renderReport', `_=n.res.where === "browser"
  ? 'Saved in this browser. <a class="iv-link" href="../account/interviews/">Your interviews</a>'
  : 'Browser storage is unavailable. Review this report before leaving.'`);
    return runner;
  }
  if (file === 'your-interviews.js') {
    return text
      .replace('No mock interviews in this browser yet. Sign in to see the ones kept in your account.', 'No mock interviews are saved in this browser yet.')
      .replace(/\+\(c\.signedIn\(\)\?"":' <a class="btn btn--ghost" href="\.\.\/">Sign in<\/a>'\)/, '')
      .replace('Could not reach your account: showing the reports kept in this browser.', 'Browser history could not be loaded.')
      .replace('Could not reach your account: try again.', 'Browser storage is unavailable.')
      .replace('Delete every mock interview in your account and this browser?', 'Delete every mock interview saved in this browser?');
  }
  return text;
}
