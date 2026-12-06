import { createCipheriv } from 'node:crypto';

export const SESSION_BARS = 390;

// Instrument order is part of the ranked bars response consumed by the simulator.
const instruments = [
  ['SPX', 2, 1000, 1, 0, ''],
  ['NDX', 2, 2500, 1.2, .25, 'tech'],
  ['DJI', 2, 5000, .9, .2, ''],
  ['RUT', 2, 800, 1.15, .45, ''],
  ['XAU', 2, 1500, -.1, .8, ''],
  ['WTI', 2, 60, .25, 1.8, 'energy'],
  ['EURUSD', 4, 1.1, .1, .45, ''],
  ['BTC', 2, 30000, .6, 2.8, ''],
  ['AAPL', 2, 190, 1.1, 1, 'tech'],
  ['MSFT', 2, 410, 1.05, .9, 'tech'],
  ['NVDA', 2, 130, 1.7, 2.2, 'tech'],
  ['GOOGL', 2, 165, 1.1, 1.2, 'tech'],
  ['AMZN', 2, 185, 1.2, 1.3, 'tech'],
  ['META', 2, 520, 1.25, 1.5, 'tech'],
  ['TSLA', 2, 240, 1.8, 2.8, 'tech'],
  ['AVGO', 2, 160, 1.4, 1.7, 'tech'],
  ['AMD', 2, 150, 1.7, 2.3, 'tech'],
  ['NFLX', 2, 640, 1.2, 1.7, 'tech'],
  ['ORCL', 2, 140, 1, 1.2, 'tech'],
  ['CRM', 2, 270, 1.2, 1.4, 'tech'],
  ['ADBE', 2, 510, 1.2, 1.4, 'tech'],
  ['INTC', 2, 32, 1.2, 1.9, 'tech'],
  ['CSCO', 2, 50, .9, .9, 'tech'],
  ['IBM', 2, 185, .8, .9, 'tech'],
  ['JPM', 2, 200, 1.05, 1, 'fin'],
  ['BAC', 2, 39, 1.2, 1.2, 'fin'],
  ['WFC', 2, 58, 1.15, 1.2, 'fin'],
  ['GS', 2, 460, 1.2, 1.2, 'fin'],
  ['MS', 2, 98, 1.25, 1.3, 'fin'],
  ['V', 2, 275, .95, .8, 'fin'],
  ['MA', 2, 455, 1, .9, 'fin'],
  ['BRK.B', 2, 410, .8, .6, 'fin'],
  ['UNH', 2, 520, .7, 1.1, 'health'],
  ['JNJ', 2, 155, .55, .7, 'health'],
  ['LLY', 2, 780, .8, 1.5, 'health'],
  ['PFE', 2, 28, .65, 1.1, 'health'],
  ['MRK', 2, 125, .55, .9, 'health'],
  ['ABBV', 2, 170, .6, .9, 'health'],
  ['WMT', 2, 68, .55, .7, 'cons'],
  ['COST', 2, 840, .8, .9, 'cons'],
  ['HD', 2, 350, 1, 1, 'cons'],
  ['MCD', 2, 265, .6, .7, 'cons'],
  ['KO', 2, 62, .5, .6, 'cons'],
  ['PEP', 2, 170, .5, .6, 'cons'],
  ['PG', 2, 165, .5, .6, 'cons'],
  ['NKE', 2, 92, 1.05, 1.4, 'cons'],
  ['DIS', 2, 100, 1.15, 1.3, 'cons'],
  ['SBUX', 2, 85, .95, 1.2, 'cons'],
  ['XOM', 2, 112, .8, 1.1, 'energy'],
  ['CVX', 2, 155, .85, 1.1, 'energy'],
  ['BA', 2, 180, 1.3, 1.8, 'ind'],
  ['CAT', 2, 340, 1.1, 1.3, 'ind'],
  ['GE', 2, 165, 1.1, 1.3, 'ind'],
  ['UPS', 2, 138, .95, 1.1, 'ind'],
  ['F', 2, 12, 1.3, 1.7, 'ind'],
  ['GM', 2, 46, 1.3, 1.6, 'ind'],
  ['T', 2, 19, .6, .9, 'ind'],
  ['VZ', 2, 41, .5, .8, 'ind'],
];

export const universe = Object.freeze(instruments.map(([symbol, digits, base, beta, volatility, sector]) =>
  Object.freeze({ symbol, digits, base, beta, volatility, sector })));

const sectors = ['tech', 'fin', 'health', 'cons', 'energy', 'ind'];
const randomBlock = Buffer.alloc(8192);
const macro = [
  ['Factory activity (PMI)', 1, 50.4, 1.1, 1, ''],
  ['Consumer confidence', 1, 101, 3.2, 1, ''],
  ['Jobless claims', -1, 221, 11, 0, 'K'],
  ['Retail sales, month', 1, .3, .35, 1, '%'],
  ['Consumer prices, year', -1, 3.1, .15, 1, '%'],
  ['Housing starts', 1, 1.38, .06, 2, 'M'],
  ['Treasury auction, 10 years', -1, 4.21, .05, 2, '%'],
  ['Services activity (PMI)', 1, 52.6, 1.2, 1, ''],
  ['Factory orders, month', 1, .4, .5, 1, '%'],
];

function randomStream(seed, domain) {
  const counter = Buffer.alloc(16);
  counter[0] = domain;
  const cipher = createCipheriv('aes-256-ctr', Buffer.from(seed, 'hex'), counter);
  let output = cipher.update(randomBlock);
  let offset = 0;
  return () => {
    if (offset === output.length) {
      output = cipher.update(randomBlock);
      offset = 0;
    }
    const value = output.readUInt32BE(offset);
    offset += 4;
    return value / 0x1_0000_0000;
  };
}

function normal(random) {
  let first = 0;
  while (first < 1e-12) first = random();
  return Math.sqrt(-2 * Math.log(first)) * Math.cos(2 * Math.PI * random());
}

function activity(minute) {
  const fraction = minute / (SESSION_BARS - 1);
  return .62 + 1.5 * Math.exp(-9 * fraction) + .95 * Math.exp(-12 * (1 - fraction));
}

function dailyRegime(random) {
  const vol = .5 + .9 * random() * random() + .2 * random();
  const trend = random() < .42
    ? (random() < .5 ? -1 : 1) * (.35 + .9 * random()) * vol
    : (random() - .5) * .3 * vol;
  const news = random() < .38
    ? { at: 20 + Math.floor(random() * 330), size: (random() < .5 ? -1 : 1) * (.3 + .7 * random()) * vol, after: 1.5 + 1.5 * random() }
    : null;
  const turn = random() < .3 ? 120 + Math.floor(random() * 180) : -1;
  return { vol, trend, news, turn };
}

function marketFactors(regime, random) {
  const market = [];
  const sector = Object.fromEntries(sectors.map(name => [name, []]));
  let volatilityState = 0;
  const volatility = regime.vol / Math.sqrt(SESSION_BARS);
  for (let minute = 0; minute < SESSION_BARS; minute++) {
    volatilityState = .94 * volatilityState + .2 * normal(random);
    const spike = regime.news && minute >= regime.news.at
      ? 1 + (regime.news.after - 1) * Math.exp(-(minute - regime.news.at) / 45)
      : 1;
    const noise = volatility * activity(minute) * Math.exp(.45 * volatilityState) * spike;
    const drift = regime.trend / SESSION_BARS * (regime.turn >= 0 && minute >= regime.turn ? -.8 : 1);
    market.push(drift + noise * normal(random) + (regime.news?.at === minute ? regime.news.size : 0));
    for (const name of sectors) sector[name].push(volatility * .5 * activity(minute) * normal(random));
  }
  return { market, sector };
}

function instrumentBars(asset, factors, random, openingGap) {
  const bars = [];
  let price = asset.base * (1 + openingGap / 100);
  const volatility = asset.volatility / Math.sqrt(SESSION_BARS);
  const turnover = 800 + 2400 * random();
  const precision = 10 ** (asset.digits + 2);
  const round = value => Math.round(value * precision) / precision;
  for (let minute = 0; minute < SESSION_BARS; minute++) {
    const pace = activity(minute);
    const noise = volatility * pace * normal(random) * (random() < .012 ? 3.2 : 1);
    const sectorMove = asset.sector ? .8 * factors.sector[asset.sector][minute] : 0;
    const move = asset.beta * factors.market[minute] + sectorMove + noise;
    const open = price;
    const close = open * Math.exp(move / 100);
    const wick = Math.abs(move) / 100 * .6 + (volatility + Math.abs(asset.beta) * .03) / 100 * pace * .55;
    const high = Math.max(open, close) * (1 + wick * random());
    const low = Math.min(open, close) * (1 - wick * random());
    const volume = Math.round(turnover * pace * (.5 + random()) * (1 + 14 * Math.abs(move)));
    bars.push([round(open), round(high), round(low), round(close), volume]);
    price = close;
  }
  return bars;
}

function scheduledNews(regime, random) {
  const events = [];
  const used = new Set();
  const times = [15, 30, 60, 90, 120, 150, 210, 240, 270, 300];
  const display = (value, digits, suffix) => {
    const number = Math.abs(value).toFixed(digits);
    return (value < 0 && Number(number) ? '−' : '') + number + suffix;
  };
  function add(minute, weight, direction = 0) {
    let index = Math.floor(random() * macro.length);
    for (let attempt = 0; used.has(index) && attempt < 20; attempt++) {
      index = Math.floor(random() * macro.length);
    }
    used.add(index);
    const [name, correlation, base, variance, digits, suffix] = macro[index];
    const forecast = base + (random() - .5) * variance;
    const previous = forecast + (random() - .5) * variance * 1.4;
    const actual = forecast + (direction
      ? direction * correlation * (1.1 + random()) * variance
      : (random() - .5) * .5 * variance);
    events.push({ m: minute, n: name, w: weight,
      exp: display(forecast, digits, suffix), prev: display(previous, digits, suffix), act: display(actual, digits, suffix) });
  }
  if (regime.news) add(regime.news.at, Math.abs(regime.news.size) > .6 * regime.vol ? 3 : 2, Math.sign(regime.news.size));
  const minutes = regime.turn >= 0 ? regime.turn : random() < .35 ? 120 + Math.floor(random() * 180) : -1;
  if (minutes >= 0) events.push({ m: minutes, n: 'Central bank minutes', w: 3, exp: null, prev: null, act: null });
  const total = events.length + 3 + (random() < .5 ? 1 : 0);
  for (let attempt = 0; attempt < 40 && events.length < total; attempt++) {
    const minute = times[Math.floor(random() * times.length)];
    if (!events.some(event => Math.abs(event.m - minute) < 12)) {
      const weight = random();
      add(minute, weight < .15 ? 3 : weight < .5 ? 2 : 1);
    }
  }
  return events.sort((left, right) => left.m - right.m);
}

export function createCalendar(seedRegime) {
  return scheduledNews(dailyRegime(randomStream(seedRegime, 0)), randomStream(seedRegime, 1));
}

export function generateSession(seedRegime, seedPath) {
  const regime = dailyRegime(randomStream(seedRegime, 0));
  const random = randomStream(seedPath, 0);
  const factors = marketFactors(regime, random);
  const sharedGap = .25 * regime.vol * normal(random);
  return Object.fromEntries(universe.map(asset => {
    const gap = asset.beta * sharedGap + .3 * asset.volatility * normal(random) * .4;
    return [asset.symbol, instrumentBars(asset, factors, random, gap)];
  }));
}
