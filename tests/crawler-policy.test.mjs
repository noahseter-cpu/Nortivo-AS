import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import languageRedirect from '../netlify/edge-functions/language.js';

const company = 'https://nortivo.no';
const productionHosts = [
  company,
  'https://www.nortivo.no',
  'https://invest.nortivo.no',
  'https://korvnt.no',
  'https://www.korvnt.no',
  'https://security.nortivo.no',
  'https://korvnt.nortivo.no',
  'https://vermillion-mousse-5e3749.netlify.app',
];

test('production hosts publish first-party crawler rules without archive or activation dependencies', async () => {
  for (const origin of productionHosts) {
    const url = `${origin}/robots.txt`;
    const response = languageRedirect(new Request(url, { headers: { 'User-Agent': 'GPTBot/1.4' } }), {}, {});
    const head = languageRedirect(new Request(url, { method: 'HEAD' }), {}, {});
    assert.equal(response.status, 200, origin);
    assert.match(response.headers.get('content-type'), /^text\/plain;/);
    assert.equal(head.status, 200);
    assert.equal(head.body, null);
    assert.equal(head.headers.get('content-type'), response.headers.get('content-type'));

    const [collection, otherCrawlers] = (await response.text()).split('\n\n');
    assert.equal(collection, 'User-agent: GPTBot\nUser-agent: ClaudeBot\nUser-agent: CCBot\nUser-agent: Google-Extended\nDisallow: /');
    assert.match(otherCrawlers, /^User-agent: \*\n/);
    assert.doesNotMatch(otherCrawlers, /^Disallow: \/$/m);
    for (const path of ['/admin', '/en/portfolio', '/nb/terminal', '/operations', '/api', '/.netlify/functions']) {
      assert.ok(otherCrawlers.split('\n').includes(`Disallow: ${path}/`), path);
    }
  }

  const canonical = await languageRedirect(new Request(`${company}/robots.txt`)).text();
  assert.match(canonical, /^Sitemap: https:\/\/nortivo\.no\/sitemap\.xml$/m);
  assert.equal(canonical, await readFile(new URL('../dist/robots.txt', import.meta.url), 'utf8').then(body => body.replace(/\r\n/g, '\n')));
  assert.doesNotMatch(await languageRedirect(new Request('https://invest.nortivo.no/robots.txt')).text(), /^Sitemap:/m);
});

test('declared collection crawlers receive an uncached denial on reads only', () => {
  for (const origin of productionHosts) {
    for (const userAgent of ['Mozilla/5.0 (compatible; GPTBot/1.4; +https://openai.com/gptbot)', 'ClaudeBot', 'CCBot/2.0']) {
      for (const method of ['GET', 'HEAD']) {
        const response = languageRedirect(new Request(`${origin}/assets/favicon.png`, { method, headers: { 'User-Agent': userAgent } }));
        assert.equal(response.status, 403);
        assert.equal(response.headers.get('cache-control'), 'private, no-store');
        assert.equal(response.headers.get('netlify-cdn-cache-control'), 'no-store');
        assert.equal(response.body, null);
      }
    }
  }
  assert.equal(languageRedirect(new Request(`${company}/assets/favicon.png`, { method: 'POST', headers: { 'User-Agent': 'GPTBot' } })), undefined);
});

test('ordinary browsers, search agents and lookalike names follow normal routing', () => {
  const route = `${company}/assets/favicon.png`;
  for (const userAgent of ['', 'Mozilla/5.0', 'Googlebot/2.1', 'bingbot/2.0', 'OAI-SearchBot/1.0', 'Claude-SearchBot/1.0', 'Google-Extended', 'NotGPTBot/1.0', 'ClaudeBot-Custom', 'CCBot_test']) {
    assert.equal(languageRedirect(new Request(route, { headers: { 'User-Agent': userAgent } })), undefined, userAgent);
  }
  assert.equal(languageRedirect(new Request('https://example.test/robots.txt')), undefined);
});
