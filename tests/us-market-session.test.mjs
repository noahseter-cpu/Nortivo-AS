import assert from 'node:assert/strict';
import { test } from 'node:test';
import { usMarketSession } from '../netlify/research/us-market-session.mjs';

test('US equity session opens at 09:30 Eastern and closes at 16:00 Eastern', () => {
  assert.deepEqual(usMarketSession(Date.parse('2026-12-07T14:29:59Z')), {
    open: false, nextOpen: '2026-12-07T14:30:00.000Z', closesAt: null,
  });
  assert.deepEqual(usMarketSession(Date.parse('2026-12-07T14:30:00Z')), {
    open: true, nextOpen: '2026-12-08T14:30:00.000Z', closesAt: '2026-12-07T21:00:00.000Z',
  });
  assert.deepEqual(usMarketSession(Date.parse('2026-12-07T21:00:00Z')), {
    open: false, nextOpen: '2026-12-08T14:30:00.000Z', closesAt: null,
  });
});

test('US equity session uses Eastern daylight time and skips weekends', () => {
  assert.equal(usMarketSession(Date.parse('2026-03-06T20:00:00Z')).nextOpen, '2026-03-09T13:30:00.000Z');
  assert.deepEqual(usMarketSession(Date.parse('2026-03-09T13:30:00Z')), {
    open: true, nextOpen: '2026-03-10T13:30:00.000Z', closesAt: '2026-03-09T20:00:00.000Z',
  });
  assert.deepEqual(usMarketSession(Date.parse('2026-12-06T16:00:00Z')), {
    open: false, nextOpen: '2026-12-07T14:30:00.000Z', closesAt: null,
  });
});

test('US equity session respects federal and exchange holidays and their observed dates', () => {
  for (const [closed, nextOpen] of [
    ['2026-04-03', '2026-04-06T13:30:00.000Z'],
    ['2026-07-03', '2026-07-06T13:30:00.000Z'],
    ['2027-06-18', '2027-06-21T13:30:00.000Z'],
    ['2027-12-24', '2027-12-27T14:30:00.000Z'],
  ]) {
    assert.deepEqual(usMarketSession(Date.parse(`${closed}T16:00:00Z`)), { open: false, nextOpen, closesAt: null });
  }
  assert.equal(usMarketSession(Date.parse('2027-12-31T16:00:00Z')).open, true);
});

test('US equity session stops at 13:00 ET on each scheduled early close', () => {
  for (const close of ['2026-11-27T18:00:00Z', '2026-12-24T18:00:00Z', '2027-11-26T18:00:00Z',
    '2028-07-03T17:00:00Z', '2028-11-24T18:00:00Z']) {
    const time = Date.parse(close);
    assert.equal(usMarketSession(time - 1).closesAt, new Date(time).toISOString());
    assert.equal(usMarketSession(time).open, false);
  }
});

test('US equity session leaves unpublished years to the snapshot fallback', () => {
  const unknown = { open: false, nextOpen: null, closesAt: null };
  assert.deepEqual(usMarketSession(Date.parse('2029-01-03T16:00:00Z')), unknown);
  assert.deepEqual(usMarketSession(Date.parse('2028-12-30T16:00:00Z')), unknown);
  assert.deepEqual(usMarketSession(NaN), unknown);
});
