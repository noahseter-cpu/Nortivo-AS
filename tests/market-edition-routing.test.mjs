import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { applicationRoute } from '../netlify/routing/application-routes.mjs';
import { MARKET_EDITION_CSP, marketEditionResponse, marketEditionStoragePath } from '../netlify/routing/market-edition.mjs';
import language from '../netlify/edge-functions/language.js';

const company = 'https://nortivo.no';
const routing = { marketEdition: true };

test('market edition serves the recovered collection with the original public addresses', () => {
  const paths = [
    ['/', '/market-edition/'], ['/en/', '/market-edition/'], ['/nb/', '/market-edition/'],
    ['/live-markets/', '/market-edition/live-markets/'],
    ['/companies/aapl/', '/market-edition/companies/aapl/'],
    ['/tools-map/', '/market-edition/tools-map/'],
    ['/research/pdf/report.pdf', '/market-edition/research/pdf/report.pdf'],
    ['/feed.xml', '/market-edition/feed.xml'],
  ];
  for (const [entry, output] of paths) {
    assert.equal(applicationRoute(company + entry, routing).path, output);
  }
  assert.equal(applicationRoute('https://invest.nortivo.no/en/terminal/', routing).kind, 'pass');
  assert.equal(applicationRoute('https://invest.nortivo.no/en/live-markets/', routing).page, 'live-markets');
  assert.equal(applicationRoute('https://korvnt.no/', {...routing, korvntReady:true}).path, '/korvnt/en/index.html');
  for (const privatePath of ['/en/support/', '/admin/', '/.netlify/functions/admin-session', '/companies/.env', '/companies/%2e%2e/admin/']) {
    assert.equal(applicationRoute(company + privatePath, routing).page, undefined);
  }
  assert.equal(applicationRoute(company + '/companies/aapl/', {...routing, method:'POST'}).page, undefined);
});

test('the Concentra page and logo keep the public ticker paths with portable storage', async () => {
  const storage = '/market-edition/companies/__nortivo_device__con/';
  assert.equal(applicationRoute(company + '/companies/con/', routing).path, storage);
  assert.equal(applicationRoute(company + '/companies/con/index.html', routing).path, storage);
  assert.equal(applicationRoute(company + '/companies/con/logo.png', routing).path, storage + 'logo.png');
  assert.equal(marketEditionStoragePath('files/COM1.txt'), 'files/__nortivo_device__COM1.txt');
  assert.notEqual(marketEditionStoragePath('con'), marketEditionStoragePath('__nortivo_device__con'));
  const read = (name, encoding) => readFile(new URL('../dist' + name, import.meta.url), encoding);
  const html = await read(storage + 'index.html', 'utf8');
  assert.match(html, /<title>Concentra Group Holdings Parent \(CON\): Nortivo<\/title>/);
  assert.match(html, /src="\/companies\/con\/logo\.png"/);
  assert.match(html, /https:\/\/nortivo\.no\/companies\/con\//);
  assert.ok((await read(storage + 'logo.png')).length > 0);
  const sitemap = await read('/market-edition/sitemap.xml', 'utf8');
  assert.match(sitemap, /<loc>https:\/\/nortivo\.no\/companies\/con\/<\/loc>/);
});

test('the archive page response provides only the widget and public tile policy on market documents', async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({path:url.pathname, method:options.method});
    assert.equal(url.origin, company);
    if (url.pathname.endsWith('/missing/')) return new Response('missing', {status:404});
    return new Response(options.method === 'HEAD' ? null : '<h1>Nortivo</h1>', {headers:{'Content-Type':'text/html'}});
  };
  const home = await marketEditionResponse(new Request(company), '/market-edition/', fetcher);
  assert.equal(home.status, 200);
  assert.equal(await home.text(), '<h1>Nortivo</h1>');
  assert.equal(home.headers.get('Content-Security-Policy'), MARKET_EDITION_CSP);
  const directives = MARKET_EDITION_CSP.split('; ');
  assert.ok(directives.includes("script-src 'self'"));
  assert.ok(directives.includes('frame-src https://www.tradingview-widget.com'));
  assert.match(MARKET_EDITION_CSP, /frame-ancestors 'none'/);
  const head = await marketEditionResponse(new Request(company, {method:'HEAD'}), '/market-edition/', fetcher);
  assert.equal(head.body, null);
  const missing = await marketEditionResponse(new Request(company + '/companies/missing/'), '/market-edition/companies/missing/', fetcher);
  assert.equal(missing.status, 404);
  assert.deepEqual(calls.at(-1), {path:'/market-edition/404.html', method:'GET'});
});

test('contact and localized research aliases reach the actual form and archive', () => {
  const contact = applicationRoute(company + '/contact/?project=bot', {...routing,language:'nb'});
  assert.equal(contact.status,307);
  assert.equal(contact.location,company + '/nb/contact/?project=bot');
  assert.equal(applicationRoute(contact.location,routing).kind,'pass');
  const research = applicationRoute(company + '/en/research/',routing);
  assert.equal(research.location,company + '/research/');
  assert.equal(applicationRoute(research.location,routing).path,'/market-edition/research/');
  assert.equal(applicationRoute('https://invest.nortivo.no/en/research/',routing).path,'/invest/en/research/index.html');
});

test('V2 tools keep their archive addresses and ranked routes use the Invest account host', async () => {
  const invest = 'https://invest.nortivo.no';
  for (const route of ['/cv-builder/', '/division-test/', '/crypto/compare/', '/simulators/trade-the-history/']) {
    assert.equal(applicationRoute(company + route, routing).path, '/market-edition' + route);
  }
  assert.equal(applicationRoute(invest + '/leagues/', routing).path, '/market-edition/leagues/');
  assert.equal(applicationRoute(invest + '/simulators/trading-simulator/?league=1', routing).path, '/market-edition/simulators/trading-simulator/');
  for (const [from, to] of [
    ['/nb/account/?from=leagues&join=ABC12345&token=discarded', '/nb/portfolio/?from=leagues&join=ABC12345&auth=login'],
    ['/leagues/?p=Test_player&join=ABC12345&token=discarded', '/leagues/?p=Test_player&join=ABC12345'],
    ['/simulators/trading-simulator/?league=1', '/simulators/trading-simulator/?league=1'],
  ]) {
    const redirect = await language(new Request(company + from));
    assert.equal(redirect.status, 307);
    assert.equal(redirect.headers.get('location'), invest + to);
  }
  assert.equal(applicationRoute(invest + '/companies/aapl/', routing).location, company + '/companies/aapl/');
  assert.equal(applicationRoute('https://korvnt.no/leagues/', {...routing,korvntReady:true}).kind, 'deny');
  const share = await language(new Request(company + '/l/Test_player'));
  assert.equal(share.status, 200);
  assert.match(await share.text(), /https:\/\/invest\.nortivo\.no\/leagues\/\?p=Test_player/);
});
