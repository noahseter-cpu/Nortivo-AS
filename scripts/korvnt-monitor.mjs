import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {snapshot} from './korvnt-desk-samples.mjs';

export function readKorvntSnapshot(tool) {
  const path = new URL('../dist/market-edition/hedge-fund-data/' + tool + '/data.js', import.meta.url);
  const source = readFileSync(path, 'utf8').trim().replace(/^window\.HFDATA\s*=\s*/, '').replace(/;$/, '');
  return JSON.parse(source);
}

// Keep raw desk records and filesystem reads out of the homepage and edge renderer.
export function monitorReadings() {
  const desks = {};
  let positioning, hourly;
  for (const tool of ['positioning','insiders','predictions','power','jets','attention','orbit','ships']) {
    const data = readKorvntSnapshot(tool);
    const {value, date, text} = snapshot(tool, data);
    desks[tool] = {value, date:date.slice(0,10), text};
    if (tool === 'power') hourly = data.hourly.slice(-48);
    if (tool === 'positioning') positioning = data.cot;
  }
  const markets = ['Gold','E-mini Nasdaq-100','WTI crude oil','Bitcoin','E-mini S&P 500','Euro','Copper','Japanese yen'];
  const weeks = markets.map(name => positioning.find(market => market.n === name).w.slice(-52));
  const dates = weeks[0].map(w => w[0]);
  if (weeks.some(samples => samples.length !== 52 ||
    samples.some((row,i) => row[0] !== dates[i] || !Number.isFinite(row[4])))) {
    throw Error('Expected 52 aligned weekly CFTC observations');
  }
  return {desks,hourly,dates,series:weeks.map(samples => samples.map(row => row[4]))};
}

export function writeMonitorReadings() {
  const readings = monitorReadings();
  writeFileSync(new URL('korvnt-readings.json', import.meta.url), JSON.stringify(readings,null,2)+'\n');
  return readings;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) writeMonitorReadings();
