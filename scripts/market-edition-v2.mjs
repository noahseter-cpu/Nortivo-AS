import { readFile } from 'node:fs/promises';

const nortivoMark = '/assets/brand/nortivo-approved.png';
const oldAccountAttributes = /\s+(?:data-api|data-league-api)=["']https:\/\/[a-z0-9-]+\.supabase\.co["']/gi;
const oldPublishableKey = /\s+(?:data-key|data-league-key)=["']sb_publishable_[A-Za-z0-9_-]+["']/gi;

export function adaptEditionV2Html(source, relativePath) {
  let html = source
    .replace(/try\{if\(localStorage\.getItem\('andra-session'\)\)document\.documentElement\.classList\.add\('signed'\)\}catch\(e\)\{\}/g, '')
    .replace(/\s+data-ga=(?:"[^"]*"|'[^']*')/gi, '')
    .replace(oldAccountAttributes, match => match.includes('data-league-api') ? ' data-league-api=""' : '')
    .replace(oldPublishableKey, '');

  if (relativePath.startsWith('lab/')) {
    html = html.replace(/(\bassets\/lab\.js)\?v=[a-zA-Z0-9-]+/g, '$1?v=nortivo-lab-2');
  }
  if (relativePath === 'account/index.html') {
    html = html
      .replace(/<script\b[^>]*\/assets\/account\.js[^>]*>\s*<\/script>/i, '')
      .replace(/<main id="main">[\s\S]*?<\/main>/i, '<main id="main" class="page"><div class="wrap"><header class="page__head"><h1>Nortivo account</h1><p class="lede">Use your Nortivo account to play ranked simulations and manage your workspace.</p><p><a href="https://invest.nortivo.no/account/" class="btn">Continue to your account</a></p></header></div></main>');
  }

  if (relativePath === 'leagues/index.html' || relativePath === 'simulators/trading-simulator/index.html') {
    html = html
      .replace(/((?:href|data-account)=["'])(?:\.\.\/)*account\/(["'])/gi, '$1/account/?from=leagues$2')
      .replace(/data-horse="[^"]*"/i, 'data-horse="' + nortivoMark + '"')
      .replace(/\s+data-share-api="[^"]*"/i, '')
      .replace(/\bAndra\b/g, 'Nortivo');
  }
  if (relativePath === 'division-test/index.html') {
    html = html
      .replaceAll('Saved to your account', 'Saved in this browser')
      .replace(/<div class="dv-js dv-out">[\s\S]*?<\/div>/i, '')
      .replace(/Your result, your answers and the date are kept with your account,[\s\S]*?<\/p>/, 'Your answers and the date are kept in this browser. Taking the test again replaces the result. Clearing browser site data removes it. <a href="../privacy/">Privacy and cookies</a></p>');
  }
  return html;
}

export function adaptEditionV2Consent(source) {
  const start = source.indexOf('function w(){');
  const end = source.indexOf('function m(t){', start);
  if (start < 0 || end < 0 || !source.slice(start, end).includes('googletagmanager.com')) {
    throw new Error('Check the Market Edition consent script before importing a new version.');
  }
  return (source.slice(0, start) + source.slice(end))
    .replace(',d=p.getAttribute("data-ga")||""', '')
    .replace(/;d&&u\.push\(\["stats"[^;]+?\]\);/, ';')
    .replace(/if\(e\.stats&&!t\.stats&&document\.cookie\.split[\s\S]*?\}\)\}\),n\)/, 'if(n)')
    .replace(/,w\(\),/g, ',')
    .replace(/\(d\?"We use cookies to measure visits\. ":"[^"]*"\)/, '"Nortivo uses cookies for account sign-in. "')
    .replace('TradingView sets its own for the live quotes.', 'TradingView uses cookies if you enable its widgets.')
    .replace('["tv","Live quotes",', '["tv","TradingView widgets",')
    .replace(/"andra-consent"/g, '"nortivo-edition-consent"');
}

export function adaptEditionV2Quiz(source) {
  const authStart = source.indexOf('function k(){');
  const authEnd = source.indexOf('var p=[],v=0', authStart);
  const saveStart = source.indexOf('function B(){', authEnd);
  const bindings = source.indexOf('u.querySelector(".dv-go")', saveStart);
  const restoreStart = source.indexOf(',M(!!k())', bindings);
  if ([authStart, authEnd, saveStart, bindings, restoreStart].some(index => index < 0)) {
    throw new Error('Check the Market Edition division test before importing a new version.');
  }
  return source.slice(0, authStart)
    .replace(/,b=u\.getAttribute\("data-api"\),L=u\.getAttribute\("data-key"\),w="andra-session"/,
      ',w="nortivo-edition-division-test"')
    + 'function k(){try{return JSON.parse(localStorage.getItem(w))}catch(e){return null}}'
    + source.slice(authEnd, saveStart)
    + 'function B(){var t=new Date,n=t.getFullYear()+"-"+String(t.getMonth()+1).padStart(2,"0")+"-"+String(t.getDate()).padStart(2,"0");try{localStorage.setItem(w,JSON.stringify({date:n,answers:p.slice()}));N(p,"Saved in this browser on "+D(n)+".")}catch(e){N(p,"Browser storage was unavailable. Your result is shown below.")}}'
    + source.slice(bindings, restoreStart)
    + ';M(true);var saved=k();if(P(saved))N(saved.answers,"Saved in this browser on "+D(saved.date)+".",true);})();\n';
}

export function adaptEditionV2Leagues(source) {
  return source
    .replace('1:"Andra"', '1:"Nortivo"')
    .replace(/,Te=w\.getAttribute\("data-share-api"\)\|\|""/, '')
    .replace('Z==="week"&&Te?Te+"/l/"+encodeURIComponent(d.player.handle):location.origin+location.pathname',
      'Z==="week"&&d.player?.handle?new URL("/l/"+encodeURIComponent(d.player.handle),location.origin).href:location.origin+location.pathname')
    .replace('Their scores and leagues are deleted. Choose again to confirm', 'Their profile and scores are hidden during the ban. Choose again to confirm')
    .replace('signin:"Sign in first.",', 'signin:"Sign in first.",verify:"Verify your Nortivo email before joining.",stepup:"Confirm a fresh security code in your account before moderating the league.",');
}

function extractJson(html, id) {
  const content = new RegExp('<script\\b[^>]*\\bid="' + id + '"[^>]*>([\\s\\S]*?)<\\/script>', 'i').exec(html);
  return content ? JSON.parse(content[1]) : null;
}

const DAY_MS = 86_400_000;

export function comparisonHistory(coin, data) {
  const from = Date.parse(data?.start);
  const start = Date.parse(coin.t0);
  const trim = (start - from) / DAY_MS;
  if (!Number.isInteger(trim) || trim < 0 || !Array.isArray(data?.p) || data.p.length - trim < 2
    || !data.p.every(price => Number.isFinite(price) && price > 0)) return null;
  return { s: coin.t0, p: data.p.slice(trim) };
}

// The tool requests separate datasets, but the archive stores the same daily
// series in the corresponding coin pages. Recover the public inputs locally.
export async function recoverComparisonHistory(sourceFiles) {
  const comparePath = 'crypto/compare/index.html';
  const compare = await readFile(sourceFiles.get(comparePath), 'utf8');
  const choices = extractJson(compare, 'cp-data');
  if (!Array.isArray(choices?.coins) || !Array.isArray(choices.open)) {
    throw new Error('The Market Edition Crypto Compare configuration has changed.');
  }
  const histories = new Map();
  const available = [];
  for (const coin of choices.coins) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(coin.id)) continue;
    const source = sourceFiles.get('crypto/' + coin.id + '/index.html');
    if (!source) continue;
    const history = comparisonHistory(coin, extractJson(await readFile(source, 'utf8'), 'btc-data'));
    if (history) {
      histories.set('crypto/compare/data/' + coin.id + '.json', JSON.stringify(history));
      available.push(coin);
    }
  }
  if (available.length < 2) throw new Error('The Market Edition archive has too few price series for Crypto Compare.');
  const ids = new Set(available.map(coin => coin.id));
  const open = choices.open.filter(id => ids.has(id));
  const config = { ...choices, coins: available, open: open.length ? open : [available[0].id] };
  return {
    histories,
    html: compare.replace(/(<script\b[^>]*\bid="cp-data"[^>]*>)[\s\S]*?(<\/script>)/i,
      (_, start, end) => start + JSON.stringify(config).replaceAll('<', '\\u003c') + end),
  };
}

// Inputs have already been range checked. Keep decimal distances exact until
// the final whole-share floor, including when the risk budget is just short.
function exactLabShares(account, riskPercent, entry, stop) {
  const values = [account, riskPercent, entry, stop].map(String);
  const places = Math.max(...values.map(value => (value.split('.')[1] || '').length));
  const unit = BigInt(10) ** BigInt(places);
  const [cash, risk, price, exit] = values.map(value => {
    const [whole, fraction = ''] = value.split('.');
    return BigInt(whole) * unit + BigInt(fraction.padEnd(places, '0'));
  });
  return Number(cash * risk / (BigInt(100) * unit * (price - exit)));
}

export function adaptEditionV2Lab(source) {
  if (source.includes('function exactLabShares(')) return source;
  if (!source.includes('i=Math.floor(f/(r-a))')) return source;
  return source
    .replace('function Be(){', exactLabShares.toString() + '\nfunction Be(){')
    .replace('i=Math.floor(f/(r-a))', 'i=exactLabShares(e,t,r,a)')
    .replace('i||(N.textContent="The money at risk', 'l>e?N.textContent="Position value exceeds the account balance. This size requires additional buying power.":i||(N.textContent="The money at risk')
    .replace('"Average loss on the worst "+(100-d)+"% of days"', '"Average loss in the worst "+(100-d)+"% of "+s+"-day periods"')
    .replace('the stop caps the planned loss at ', 'planned loss at the stop ')
    .replace('Return less inflation, which overstates it', 'Return less inflation before compounding')
    .replace('["Purchasing power lost",n(v-h,0),v>0?n((1-h/v)*100,0)', '[h>v?"Purchasing power gained":"Purchasing power lost",n(Math.abs(v-h),0),v>0?n(Math.abs(1-h/v)*100,0)');
}
