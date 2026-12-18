import assert from 'node:assert/strict';
import test from 'node:test';
import server, { config } from '../netlify/server/index.mjs';
import { createCompanyQuoteStream } from '../netlify/research/company-quote-stream.mjs';

const address = { ip: '192.0.2.12' };
const monday = '2026-12-07T14:30:00.000Z';
const url = (ticker = 'AAPL') => 'https://nortivo.no/api/market-stream?t=' + ticker;

function record(code, price, second) {
  const fields = Array(35).fill('');
  fields[2] = code + '.OQ';
  fields[3] = price;
  fields[4] = '240.00';
  fields[30] = '2026-12-07 09:30:0' + second;
  fields[31] = String(Number(price) - 240);
  fields[32] = '1.25';
  return `v_us${code}="${fields.join('~')}";\n`;
}

function harness(feed) {
  let now = Date.parse(monday);
  let serial = 0;
  const timers = new Map();
  const requests = [];
  const handler = createCompanyQuoteStream({
    clock: () => now,
    timers: {
      setTimeout(fn, delay) {
        const id = ++serial;
        timers.set(id, { fn, at: now + delay });
        return id;
      },
      clearTimeout: id => timers.delete(id),
    },
    fetcher: async resource => {
      const second = (now - Date.parse(monday)) / 1000;
      requests.push({ resource, second });
      if (feed) return feed(second);
      const apple = record('AAPL', String(243 + second), second);
      const brk = record('BRK.B', String(498 + second), second);
      return new Response(apple + brk);
    },
  });
  return {
    handler, requests, timers,
    async advance(time) {
      now += time;
      for (const [id, timer] of [...timers]) {
        if (timer.at > now || !timers.delete(id)) continue;
        await timer.fn();
      }
    },
  };
}

async function next(reader) {
  const { value, done } = await reader.read();
  return done ? null : JSON.parse(new TextDecoder().decode(value).slice(6));
}

test('the quote Server has a distinct netlify route and accepts only same-origin requests', async () => {
  assert.equal(config.path, '/api/market-stream');
  assert.equal(server(new Request(url('INVALID/SYMBOL')), address).status, 400);
  assert.equal(server(new Request(url(), { method: 'POST' }), address).status, 405);
  assert.equal(server(new Request(url(), { headers: { Origin: 'https://another.example' } }), address).status, 403);
  assert.equal(server(new Request('https://invest.nortivo.no/api/market-stream?t=AAPL'), address).status, 404);
});

test('the quote stream reports the next opening without contacting Tencent when closed', async () => {
  const handler = createCompanyQuoteStream({
    clock: () => Date.parse('2026-12-06T12:00:00Z'),
    fetcher: () => assert.fail('Called Tencent on a Sunday'),
  });
  const response = handler(new Request(url()), address);
  assert.match(response.headers.get('content-type'), /^text\/event-stream/);
  assert.match(response.headers.get('cache-control'), /no-store/);
  const reader = response.body.getReader();
  assert.deepEqual(await next(reader), { type: 'closed', retryAt: monday });
  assert.equal(await next(reader), null);
});

test('company pages receive new Tencent observations one second apart from a single shared batch', async () => {
  const { handler, advance, requests, timers } = harness();
  const abort = new AbortController();
  const apple1 = handler(new Request(url(), { signal: abort.signal }), address).body.getReader();
  const apple2 = handler(new Request(url()), address).body.getReader();
  const brk = handler(new Request(url('BRK-B')), address).body.getReader();
  assert.deepEqual(await next(apple1), { type: 'hello', provider: 'tencent', interval: 1 });
  await next(apple2);
  await next(brk);

  await advance(0);
  const first = await next(apple1);
  assert.equal(first.data.AAPL.price, 243);
  assert.deepEqual(await next(apple2), first);
  assert.equal((await next(brk)).data['BRK-B'].price, 498);
  await advance(999);
  assert.equal(requests.length, 1);
  await advance(1);
  const second = await next(apple1);
  assert.equal(second.data.AAPL.price, 244);
  assert.equal(second.data.AAPL.time - first.data.AAPL.time, 1);
  assert.equal(second.ts - first.ts, 1);
  assert.deepEqual(requests, [
    { resource: 'https://qt.gtimg.cn/q=usAAPL,usBRK.B', second: 0 },
    { resource: 'https://qt.gtimg.cn/q=usAAPL,usBRK.B', second: 1 },
  ]);

  abort.abort();
  assert.equal(await next(apple1), null);
  await apple2.cancel();
  await brk.cancel();
  assert.equal(timers.size, 0);
});

test('limits concurrent streams by client and releases the slot on disconnect', async () => {
  const { handler, timers } = harness();
  const readers = Array.from({ length: 4 }, () => handler(new Request(url()), address).body.getReader());
  const denied = handler(new Request(url()), address).body.getReader();
  assert.deepEqual(await next(denied), { type: 'unavailable' });
  await readers.pop().cancel();
  const admitted = handler(new Request(url()), address).body.getReader();
  assert.equal((await next(admitted)).type, 'hello');
  await Promise.all([...readers, admitted].map(reader => reader.cancel()));
  assert.equal(timers.size, 0);
});

test('a Tencent throttle stops the shared poller until Retry-After expires', async () => {
  const { handler, advance, requests, timers } = harness(() => new Response('', {
    status: 429, headers: { 'Retry-After': '10' },
  }));
  const reader = handler(new Request(url()), address).body.getReader();
  assert.equal((await next(reader)).type, 'hello');
  await advance(0);
  assert.deepEqual(await next(reader), { type: 'unavailable' });
  assert.equal(await next(reader), null);
  assert.equal(timers.size, 0);
  await advance(9000);
  const secondReader = handler(new Request(url()), address).body.getReader();
  assert.deepEqual(await next(secondReader), { type: 'unavailable' });
  assert.equal(requests.length, 1);
  await advance(1000);
  const retried = handler(new Request(url()), address).body.getReader();
  assert.equal((await next(retried)).type, 'hello');
  await advance(0);
  assert.equal(requests.length, 2);
  await retried.cancel();
});

test('frozen observations cannot keep renewing the live watchdog while fresh tickers continue', async () => {
  const { handler, advance, timers } = harness(second => new Response(
    record('AAPL', '243', 0) + record('MSFT', '498', second % 10).replace('09:30:0', '09:30:1'),
  ));
  const apple = handler(new Request(url()), address).body.getReader();
  const msft = handler(new Request(url('MSFT')), address).body.getReader();
  await next(apple);
  await next(msft);
  await advance(11_000);
  for (let i = 0; i < 3; i++) await advance(1000);
  assert.deepEqual(await next(apple), { type: 'unavailable' });
  assert.equal(await next(apple), null);
  assert.equal((await next(msft)).type, 'tick');
  await msft.cancel();
  assert.equal(timers.size, 0);
});
