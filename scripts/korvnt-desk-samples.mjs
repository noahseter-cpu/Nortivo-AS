// Only anonymous half-degree cells travel to the hub. The full position records
// and histories remain on their original desks.
function density(rows) {
  const cells = new Map();
  for (const [lon, lat] of rows) {
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const cell = Math.floor(2 * (lat + 90)) * 720 + Math.min(719, Math.floor(2 * (lon + 180)));
    cells.set(cell, 1 + (cells.get(cell) || 0));
  }
  return [...cells].flat();
}

function dayLabels(end, length) {
  const last = Date.parse(end + 'T00:00:00Z');
  return Array.from({ length }, (_, i) => new Date(last - (length - i - 1) * 86400000).toISOString().slice(0, 10));
}

export function snapshot(tool, data) {
  const count = value => value.toLocaleString('en-US');
  const dollars = value => '$' + new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
  switch (tool) {
    case 'ships': {
      const traffic = data.PW.cp[0].t.map((_, index) =>
        data.PW.cp.reduce((total, point) => total + point.t[index], 0));
      return {
        source: 'AIS', date: data.AIS.sampled, value: count(data.AIS.v.length), text: 'vessel positions',
        chart: ['line', traffic.slice(-60)], title: 'Daily chokepoint traffic, 60 days through ' + data.PW.dates.at(-1),
        preview: {
          caption: 'Select a shipping chokepoint to see its daily vessel crossings.',
          title: 'IMF PortWatch', siteDate: data.PW.dates.at(-1), unit: 'crossings',
          density: density(data.AIS.v),
          sites: data.PW.cp.map(site => [site.name, site.lon, site.lat, site.t.at(-1)])
        }
      };
    }
    case 'orbit': {
      const sites = data.t.regions.map(({ name, key, bbox }) =>
        [name, (bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2, data.t.latest[key].count]);
      return {
        source: 'NASA FIRMS', date: data.t.fetched, value: count(data.t.total), text: 'heat detections',
        chart: ['bars', sites.map(site => site[3]).sort((a,b) => b-a)], title: 'Heat detections by monitored region',
        preview: {
          caption: 'Thermal anomalies over 24 hours. The map shows ' + count(data.t.points.length) + ' sampled detections.',
          title: 'Monitored regions', unit: 'detections', density: density(data.t.points), sites
        }
      };
    }
    case 'jets': {
      // j[7] is age. Older observations remain visible only on the full map.
      const recent = data.jets.filter(jet => !jet[7]);
      return {
        source: 'OpenSky', date: new Date(data.time * 1000).toISOString(),
        value: count(recent.length), text: 'business jets',
        chart: ['line', data.samples.slice(-60).map(s => s[3])], title: 'Business jets across 60 samples',
        preview: {
          caption: count(recent.filter(j => !j[4]).length) + ' airborne. Select an airfield to inspect nearby jets on the ground or below 3,000 m.',
          title: 'Within 50 km', unit: 'jets', density: density(recent),
          sites: data.hubs.map(h => [h.name, h.lon, h.lat, data.hubnow[h.code]])
        }
      };
    }
    case 'attention': {
      const size = Math.min(60, ...data.arts.map(a => a.v.length));
      const recent = Array.from({ length: size }, (_, i) =>
        data.arts.reduce((sum, subject) => sum + (subject.v.at(i - size) || 0), 0));
      return {
        source: 'Wikipedia', date: data.last, value: count(recent.at(-1)), text: 'daily page views',
        chart: ['line', recent], title: 'Page views across tracked subjects',
        preview: { caption: 'Daily page views across ' + count(data.arts.length) + ' tracked Wikipedia articles.',
          title: 'Daily views', unit: 'views', labels: dayLabels(data.last, size) }
      };
    }
    case 'predictions': {
      const ranked = [...data.ev].sort((a,b) => b.v24 - a.v24);
      return {
        source: 'Polymarket, Kalshi', date: Object.values(data.fetched).sort()[0],
        value: dollars(ranked.reduce((sum, event) => sum + event.v24, 0)), text: 'traded in 24 h',
        chart: ['bars', ranked.slice(0, 12).map(e => e.v24)], title: 'Top 12 markets by daily volume',
        preview: {
          caption: 'Volume across ' + count(ranked.length) + ' tracked markets. Compare the twelve most traded events.',
          title: 'Volume in 24 h', unit: 'USD', labels: ranked.slice(0, 12).map(e => e.t)
        }
      };
    }
    case 'positioning': {
      const markets = {
        wti:'WTI crude oil', gold:'Gold', nasdaq:'E-mini Nasdaq-100', bitcoin:'Bitcoin',
        sp500:'E-mini S&P 500', copper:'Copper', euro:'Euro', yen:'Japanese yen'
      };
      const contracts = Object.entries(markets).map(([id,name]) => {
        const rows = data.cot.find(item => item.n === name).w.slice(-52);
        if (rows.length !== 52 || rows.some(([,l,s,,net,oi]) =>
          ![l,s,net,oi].every(Number.isFinite) || oi <= 0 || Math.abs((l-s)*100/oi-net) > .01)) {
          throw Error('Invalid positioning series for ' + name);
        }
        return { id, name, labels:rows.map(r => r[0]), values:rows.map(r => r[4]),
          long:rows.map(r => r[1]), short:rows.map(r => r[2]), open:rows.map(r => r[5]) };
      });
      const [wti, ...alternates] = contracts;
      return {
        source: 'CFTC', date: wti.labels.at(-1), value: wti.values.at(-1).toFixed(2) + '%', text: 'WTI net position',
        chart: ['line', wti.values], title: 'WTI speculators’ net position as a share of open interest',
        preview: { ...wti, alternates, title:wti.name, unit:'%',
          caption: 'Speculators’ long contracts minus short contracts, as a share of open interest.' }
      };
    }
    case 'insiders': {
      const daily = new Map();
      for (const trade of data.trades) {
        const amount = trade.k === 'P' ? trade.v : -trade.v;
        daily.set(trade.d, (daily.get(trade.d) || 0) + amount);
      }
      const days = [...daily.keys()].sort();
      const flows = days.map(day => daily.get(day));
      const net = flows.reduce((sum, value) => sum + value, 0);
      return {
        source: 'SEC Form 4', date: days.at(-1), value: dollars(Math.abs(net)),
        text: net < 0 ? 'net insider sales' : 'net insider purchases',
        chart: ['pm', flows], title: 'Net insider trades from ' + days[0] + ' to ' + days.at(-1),
        preview: { caption: 'Reported purchases less sales across ' + count(data.trades.length) + ' transactions since ' + dateLabel(days[0]) + '.',
          title: 'Net purchases', unit: 'USD', labels: days }
      };
    }
    case 'power': {
      const hours = data.hourly.slice(-48);
      const [hour, demand] = hours.at(-1);
      return {
        source: 'EIA', date: hour + ':00:00Z', value: (demand / 1000).toFixed(1) + ' GW', text: 'Lower 48 demand',
        chart: ['line', hours.map(h => h[1] / 1000)], title: 'Hourly electricity demand in the Lower 48',
        preview: { caption: 'Electricity demand across the contiguous United States over the last 48 reported hours.',
          title: 'Hourly demand', unit: 'GW', labels: hours.map(h => h[0] + ':00:00Z') }
      };
    }
  }
}

export function dateLabel(date) {
  const day = date.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day))) throw Error('Invalid KORVNT snapshot date');
  return new Date(day + 'T00:00:00Z').toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
  });
}
