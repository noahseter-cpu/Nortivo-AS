import test from 'node:test';
import assert from 'node:assert/strict';
import { applicationRoute } from '../netlify/routing/application-routes.mjs';
import { MARKET_EDITION_CSP, marketEditionResponse } from '../netlify/routing/market-edition.mjs';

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
