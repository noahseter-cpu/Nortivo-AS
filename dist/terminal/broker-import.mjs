/* Nortivo Terminal Pro — Client-side Multi-Broker Statement & CSV/XLSX Importer.
   Reads broker exports 100% locally in the browser (files never leave the device).
   Supports 35 named global stock & crypto brokerages PLUS Universal Smart Auto-Mapper for ANY broker CSV/XLSX. */

const ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

export const EXTERNAL_BROKERS = [
  { id: 'Any Broker (Auto-Detect)', name: 'Any Broker — Smart Universal CSV / Excel', region: 'Worldwide (Auto-Maps Any Statement)', hintEn: 'Upload ANY holdings or trade CSV/Excel export from any bank or stock broker worldwide (English, Norwegian, Swedish, Danish, German, French, Spanish, Italian, Dutch)', hintNb: 'Last opp HVILKEN SOM HELST beholdnings- eller transaksjonsfil (CSV/Excel) fra hvilken som helst bank eller megler i verden — kolonnene gjenkjennes automatisk' },
  { id: 'Revolut', name: 'Revolut Invest (Stocks & ETFs)', region: 'Global / EU / Norway / UK / US', hintEn: 'Invest → More → Documents → Account statement (Excel/CSV, all dates)', hintNb: 'Invest → Mer → Dokumenter → Kontoutskrift (Excel/CSV, alle datoer)' },
  { id: 'Trading 212', name: 'Trading 212', region: 'Europe / Norway / UK', hintEn: 'Menu → History → Export CSV (all dates)', hintNb: 'Meny → Historikk → Eksporter CSV (alle datoer)' },
  { id: 'Robinhood', name: 'Robinhood (Stocks & Options)', region: 'US', hintEn: 'Account → Reports & Statements → Generate Activity CSV (all dates)', hintNb: 'Account → Reports & Statements → Generer aktivitets-CSV (alle datoer)' },
  { id: 'Nordnet', name: 'Nordnet', region: 'Norway / Nordics', hintEn: 'My Pages → Transactions & Notes → Export CSV (all dates)', hintNb: 'Mine sider → Transaksjoner og sluttsedler → Eksporter CSV (alle datoer)' },
  { id: 'DNB / Kron / Nordea', name: 'DNB / Kron / Nordea (Nordic)', region: 'Norway / Nordics', hintEn: 'Spare / Aksjer / Fond → Export portfolio holdings or transactions CSV/XLSX', hintNb: 'Spare / Aksjer / Fond → Eksporter beholdning eller transaksjoner (CSV/XLSX)' },
  { id: 'Avanza', name: 'Avanza', region: 'Sweden / Nordics', hintEn: 'Min Ekonomi → Transaktioner → Exportera CSV', hintNb: 'Min Ekonomi → Transaktioner → Eksporter CSV' },
  { id: 'Fidelity', name: 'Fidelity', region: 'US', hintEn: 'Accounts & Trade → Portfolio → Positions → Download CSV', hintNb: 'Accounts & Trade → Portfolio → Positions → Last ned CSV' },
  { id: 'Charles Schwab', name: 'Charles Schwab', region: 'US', hintEn: 'Accounts → Positions → Export CSV (or Transaction History CSV)', hintNb: 'Accounts → Positions → Eksporter CSV (eller transaksjonshistorikk)' },
  { id: 'Webull', name: 'Webull', region: 'US / Global', hintEn: 'Orders / Positions → Export CSV', hintNb: 'Ordrer / Posisjoner → Eksporter CSV' },
  { id: 'Vanguard', name: 'Vanguard', region: 'US / UK', hintEn: 'My Accounts → Balances & Holdings → Download CSV', hintNb: 'My Accounts → Balances & Holdings → Last ned CSV' },
  { id: 'E*TRADE', name: 'E*TRADE', region: 'US', hintEn: 'Portfolios → Download CSV', hintNb: 'Porteføljer → Last ned CSV' },
  { id: 'Merrill Edge', name: 'Merrill Edge', region: 'US', hintEn: 'Accounts → Holdings → Export to CSV / Excel', hintNb: 'Accounts → Holdings → Eksporter til CSV / Excel' },
  { id: 'SoFi Invest', name: 'SoFi Invest', region: 'US', hintEn: 'Invest → Account → Statements / Activity → Export CSV', hintNb: 'Invest → Konto → Aktivitet → Eksporter CSV' },
  { id: 'M1 Finance', name: 'M1 Finance', region: 'US', hintEn: 'Invest → Holdings → Export CSV', hintNb: 'Invest → Holdings → Eksporter CSV' },
  { id: 'Wealthsimple', name: 'Wealthsimple', region: 'Canada', hintEn: 'Activity → Export CSV (monthly/all trade activity)', hintNb: 'Activity → Eksporter CSV (handelshistorikk)' },
  { id: 'Questrade CSV', name: 'Questrade (CSV)', region: 'Canada / US', hintEn: 'Reports → Account Activity or Positions → Export CSV/XLSX', hintNb: 'Reports → Posisjoner eller aktivitet → Eksporter CSV/XLSX' },
  { id: 'CommSec', name: 'CommSec', region: 'Australia (ASX)', hintEn: 'Portfolio → Holdings → Download CSV', hintNb: 'Portfolio → Holdings → Last ned CSV' },
  { id: 'Stake', name: 'Stake (AU / NZ / US)', region: 'Australia / NZ / US', hintEn: 'Reports → Trade Activity / Portfolio CSV', hintNb: 'Reports → Handelsaktivitet / Portefølje CSV' },
  { id: 'Interactive Brokers CSV', name: 'Interactive Brokers (CSV)', region: 'Global / Oslo Børs', hintEn: 'Performance & Reports → Statements → Open Positions CSV', hintNb: 'Performance & Reports → Statements → Open Positions CSV' },
  { id: 'Saxo Bank', name: 'Saxo Bank', region: 'Europe / Nordics / Global', hintEn: 'Portfolio → Positions → Export to Excel / CSV', hintNb: 'Portefølje → Posisjoner → Eksporter til Excel / CSV' },
  { id: 'eToro', name: 'eToro', region: 'Global / Europe', hintEn: 'Portfolio → History → Account Statement → Export Excel/CSV', hintNb: 'Portefølje → Historikk → Kontoutskrift → Eksporter Excel/CSV' },
  { id: 'DEGIRO', name: 'DEGIRO', region: 'Europe', hintEn: 'Portfolio → Export → CSV', hintNb: 'Portefølje → Eksporter → CSV' },
  { id: 'Trade Republic', name: 'Trade Republic', region: 'Europe', hintEn: 'Profile → Account Statements → Transaction Export (CSV)', hintNb: 'Profil → Kontoutskrifter → Transaksjonseksport (CSV)' },
  { id: 'Scalable Capital', name: 'Scalable Capital', region: 'Europe', hintEn: 'Transactions → Export CSV (all dates)', hintNb: 'Transaksjoner → Eksporter CSV (alle datoer)' },
  { id: 'XTB', name: 'XTB', region: 'Europe', hintEn: 'Account History → Cash Operations → Export (CSV/XLSX)', hintNb: 'Kontohistorikk → Cash Operations → Eksporter (CSV/XLSX)' },
  { id: 'Lightyear', name: 'Lightyear', region: 'Europe / UK', hintEn: 'Account → Statements → Download CSV (all dates)', hintNb: 'Konto → Kontoutskrifter → Last ned CSV (alle datoer)' },
  { id: 'Freetrade', name: 'Freetrade', region: 'United Kingdom', hintEn: 'Activity → Export Activity CSV', hintNb: 'Activity → Eksporter aktivitets-CSV' },
  { id: 'Hargreaves Lansdown', name: 'Hargreaves Lansdown', region: 'United Kingdom (ISA / SIPP)', hintEn: 'Portfolio → Holdings → Export to CSV / Excel', hintNb: 'Portfolio → Holdings → Eksporter til CSV / Excel' },
  { id: 'AJ Bell', name: 'AJ Bell', region: 'United Kingdom (ISA / SIPP)', hintEn: 'Portfolio → Export Holdings CSV', hintNb: 'Portfolio → Eksporter beholdning CSV' },
  { id: 'Swissquote', name: 'Swissquote', region: 'Switzerland / Europe', hintEn: 'Portfolio → Transactions → Export CSV', hintNb: 'Portefølje → Transaksjoner → Eksporter CSV' },
  { id: 'Flatex / Finanzen.net', name: 'Flatex / Finanzen.net ZERO', region: 'Germany / Austria', hintEn: 'Depot → Umsätze / Bestand → CSV Export', hintNb: 'Depot → Beholdning / Transaksjoner → CSV-eksport' },
  { id: 'BoursoBank / Fortuneo', name: 'BoursoBank / Fortuneo (PEA / CTO)', region: 'France / Europe', hintEn: 'Bourse → Portefeuille → Export CSV', hintNb: 'Bourse → Portefølje → Eksporter CSV' },
  { id: 'Coinbase CSV', name: 'Coinbase (CSV)', region: 'Global / US', hintEn: 'Taxes & Reports → Statements → Transaction History CSV', hintNb: 'Taxes & Reports → Statements → Transaksjonshistorikk CSV' },
  { id: 'Kraken CSV', name: 'Kraken (CSV)', region: 'Global / US', hintEn: 'History → Export → Trades CSV', hintNb: 'Historikk → Eksporter → Trades CSV' },
  { id: 'Binance CSV', name: 'Binance (CSV)', region: 'Global / US', hintEn: 'Orders → Spot Order → Trade History → Export CSV', hintNb: 'Ordrer → Spot → Handelshistorikk → Eksporter CSV' },
];

const KNOWN_INSTRUMENTS = {
  NVDA: 'XNAS:NVDA:USD', AAPL: 'XNAS:AAPL:USD', MSFT: 'XNAS:MSFT:USD', GOOGL: 'XNAS:GOOGL:USD',
  GOOG: 'XNAS:GOOGL:USD', AMZN: 'XNAS:AMZN:USD', META: 'XNAS:META:USD', TSLA: 'XNAS:TSLA:USD',
  AMD: 'XNAS:AMD:USD', AVGO: 'XNAS:AVGO:USD', PLTR: 'XNAS:PLTR:USD', NFLX: 'XNAS:NFLX:USD',
  SPY: 'ARCX:SPY:USD', QQQ: 'XNAS:QQQ:USD', VOO: 'ARCX:VOO:USD', JPM: 'XNYS:JPM:USD',
  LLY: 'XNYS:LLY:USD', V: 'XNYS:V:USD', MA: 'XNYS:MA:USD', WMT: 'XNYS:WMT:USD',
  KO: 'XNYS:KO:USD', XOM: 'XNYS:XOM:USD', COST: 'XNAS:COST:USD', ORCL: 'XNYS:ORCL:USD',
};

const REFERENCE_PRICES = {
  NVDA: 141.83, AAPL: 345.67, MSFT: 438.20, GOOGL: 196.40, AMZN: 224.90,
  META: 612.50, TSLA: 421.10, AMD: 126.80, SPY: 598.40, QQQ: 522.15,
  EQNR: 26.40, DNB: 22.85, NOVO: 94.10, ASML: 742.00,
};

export function normalizeExternalSymbol(pos) {
  const raw = String(pos?.s || pos?.symbol || '').trim().toUpperCase();
  const base = raw.replace(/\.[A-Z]+$/, '').replace(/[^A-Z0-9.-]/g, '');
  return {
    symbol: raw || String(pos?.i || pos?.n || 'ASSET').slice(0, 12),
    instrumentId: KNOWN_INSTRUMENTS[base] || KNOWN_INSTRUMENTS[raw] || null,
    refPrice: REFERENCE_PRICES[base] || null,
  };
}

function parseNumber(s, mark) {
  if (typeof s === 'number') return Number.isFinite(s) ? s : null;
  let str = String(s == null ? '' : s).replace(/[\s\u00a0\u202f'’]/g, '').replace(/−/g, '-').replace(/[A-Za-z€$£¥%]/g, '');
  if (!/^[+-]?[\d.,]*\d[\d.,]*$/.test(str)) return null;
  const dot = str.lastIndexOf('.');
  const com = str.lastIndexOf(',');
  let dec = '';
  if (dot >= 0 && com >= 0) dec = dot > com ? '.' : ',';
  else if (dot >= 0 || com >= 0) {
    const c = dot >= 0 ? '.' : ',';
    const parts = str.split(c);
    if (parts.length === 2 && (c === (mark || '.') || parts[1].length !== 3 || /^[+-]?0?$/.test(parts[0]))) dec = c;
  }
  const clean = str.split('').filter(x => /[\d+-]/.test(x) || x === dec).join('').replace(',', '.');
  const v = Number(clean);
  return Number.isFinite(v) ? v : null;
}

function parseStamp(s) {
  const str = String(s == null ? '' : s).trim();
  const p = n => (`0${n}`).slice(-2);
  let m = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d:\d\d(?::\d\d(?:\.\d+)?)?))?/.exec(str);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${m[4] || '00:00'}`;
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:,?\s+(\d{1,2}:\d\d(?::\d\d)?))?/.exec(str);
  if (m) return `${m[3]}-${p(m[2])}-${p(m[1])}T${m[4] ? (`0${m[4]}`).slice(-(m[4].length > 5 ? 8 : 5)) : '00:00'}`;
  if (/^\d{5}(\.\d+)?$/.test(str) && +str > 36000 && +str < 73000) {
    return new Date(Math.round((+str - 25569) * 864e5)).toISOString().slice(0, 19);
  }
  return '';
}

function decodeBytes(b) {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
  catch { return new TextDecoder('windows-1252').decode(b); }
}

export function parseCsvText(t) {
  const text = String(t || '').replace(/^\ufeff/, '');
  const head = text.slice(0, 4000);
  const sep = [';', '\t', ','].map(c => [c, head.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else q = false;
    } else if (c === '"' && !cell.trim()) {
      q = true; cell = '';
    } else if (c === sep) {
      row.push(cell.trim()); cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim()); rows.push(row); row = []; cell = '';
    } else {
      cell += c;
    }
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter(r => r.some(Boolean));
}

function unescapeXml(s) {
  return s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(amp|lt|gt|quot|apos));/gi, (_, d, h, n) => {
    if (n) return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[n.toLowerCase()];
    return String.fromCodePoint(Math.min(0x10ffff, parseInt(d || h, d ? 10 : 16)));
  });
}
function xmlTexts(s) {
  return (s.replace(/<(\w+:)?rPh[\s\S]*?<\/(\w+:)?rPh>/g, '').match(/<(?:\w+:)?t(?:\s[^>]*)?>[^<]*/g) || [])
    .map(x => unescapeXml(x.slice(x.indexOf('>') + 1))).join('');
}
async function unzipXlsx(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = b.length - 22;
  const out = {};
  let left = 6e7;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('zip');
  let n = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  for (; n-- && v.getUint32(at, true) === 0x02014b50;) {
    const how = v.getUint16(at + 10, true);
    const size = v.getUint32(at + 20, true);
    const nl = v.getUint16(at + 28, true);
    const o = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(b.subarray(at + 46, at + 46 + nl));
    at += 46 + nl + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    if (!/^xl\/(sharedStrings|worksheets\/[^/]+)\.xml$/.test(name)) continue;
    const from = o + 30 + v.getUint16(o + 26, true) + v.getUint16(o + 28, true);
    const raw = b.subarray(from, from + size);
    if (how === 0) { out[name] = new TextDecoder().decode(raw); continue; }
    if (how !== 8) throw new Error('zip');
    const rd = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const d = new TextDecoder();
    let t = '';
    for (;;) {
      const x = await rd.read();
      if (x.done) break;
      left -= x.value.length;
      if (left < 0) throw new Error('zip');
      t += d.decode(x.value, { stream: true });
    }
    out[name] = t + d.decode();
  }
  return out;
}
async function readXlsxSheets(b) {
  const f = await unzipXlsx(b);
  const shared = ((f['xl/sharedStrings.xml'] || '').match(/<(?:\w+:)?si[\s>][\s\S]*?<\/(?:\w+:)?si>/g) || []).map(xmlTexts);
  return Object.keys(f).filter(k => /worksheets/.test(k)).sort().map(k =>
    (f[k].match(/<(?:\w+:)?row[\s>][\s\S]*?<\/(?:\w+:)?row>/g) || []).map(r => {
      const row = [];
      let next = 0;
      (r.match(/<(?:\w+:)?c(?:\s[^>]*)?(?:\/>|>[\s\S]*?<\/(?:\w+:)?c>)/g) || []).forEach(c => {
        const ref = /\sr="([A-Z]{1,3})\d+"/.exec(c);
        const type = (/\st="(\w+)"/.exec(c) || [])[1];
        const val = (/<(?:\w+:)?v(?:\s[^>]*)?>([^<]*)/.exec(c) || [])[1];
        const j = ref ? ref[1].split('').reduce((s, l) => s * 26 + l.charCodeAt(0) - 64, 0) - 1 : next;
        if (j > 200) return;
        while (row.length < j) row.push('');
        row[j] = (type === 's' ? shared[+val] || '' : type === 'inlineStr' ? xmlTexts(c) : val == null ? '' : type === 'str' ? unescapeXml(val) : /^-?[\d.]+(E[+-]?\d+)?$/i.test(val) ? String(Number(val)) : unescapeXml(val)).trim();
        next = j + 1;
      });
      return row;
    }).filter(r => r.some(Boolean)),
  );
}

function rowsUnder(rows, need) {
  for (let i = 0; i < Math.min(rows.length, 60); i++) {
    const h = rows[i].map(x => String(x || '').toLowerCase());
    if (need.every(n => h.includes(n))) {
      return rows.slice(i + 1).map(r => {
        const o = {};
        h.forEach((k, j) => { if (k && !(k in o)) o[k] = r[j] || ''; });
        return o;
      });
    }
  }
  return null;
}

function mostCommon(list) {
  const n = {};
  list.forEach(x => { if (x) n[x] = (n[x] || 0) + 1; });
  return Object.keys(n).sort((a, b) => n[b] - n[a])[0] || '';
}
const round2 = v => Math.round(v * 100) / 100;

function replayMovements(list, base, cash = []) {
  const on = list.filter(m => m && m.on);
  if (on.length > 1 && on[0].on > on[on.length - 1].on) on.reverse();
  const ordered = on.map((m, i) => [m, i])
    .sort((a, b) => (a[0].on < b[0].on ? -1 : a[0].on > b[0].on ? 1 : a[1] - b[1]))
    .map(x => x[0]);
  const at = {};
  for (const m of ordered) {
    const k = m.i || m.s;
    if (!k || !m.q) continue;
    const h = at[k] || (at[k] = { i: m.i || '', s: m.s || '', n: '', a: m.a || '', u: m.u || 'USD', q: 0, cost: 0, d: null, p: null, on: null, o: 0 });
    h.n = m.n || h.n;
    h.s = m.s || h.s;
    if (m.how === 'odd') h.o = 1;
    if (m.q > 0) {
      if (h.q < 1e-9 && m.how !== 'same') { h.d = null; h.cost = 0; h.u = m.u || h.u; }
      h.d = h.d || m.on.slice(0, 10);
      if (m.how === 'trade') h.cost = h.cost == null || m.p == null || h.u !== m.u ? null : h.cost + m.q * m.p;
      else if (m.how === 'odd') h.cost = null;
    } else if (m.how !== 'same' && h.cost != null) {
      h.cost = h.q > 0 ? h.cost * Math.max(0, 1 + m.q / h.q) : 0;
    }
    h.q += m.q;
    if (Math.abs(h.q) < 1e-7) h.q = 0;
    if (m.p) {
      if (h.u !== m.u) { h.cost = null; h.u = m.u; }
      h.p = m.p;
      h.on = m.on.slice(0, 10);
    }
  }
  const pos = Object.values(at).filter(h => h.q > 1e-7).map(h => ({
    i: h.i, s: h.s, n: h.n || h.s || h.i, a: h.a, u: h.u,
    q: +h.q.toFixed(8), p: h.p, on: h.on,
    c: h.cost == null ? null : +(h.cost / h.q).toFixed(6),
    d: h.d,
  }));
  return { base: base || 'USD', asof: ordered.length ? ordered.at(-1).on.slice(0, 10) : null, cash, pos };
}

const READERS = {
  Revolut(rows) {
    const t = rowsUnder(rows, ['date', 'ticker', 'type', 'quantity', 'price per share', 'currency']);
    if (!t) return null;
    const list = t.map(r => {
      const q0 = parseNumber(r.quantity) || 0;
      const y = String(r.type || '').toUpperCase();
      let q = q0;
      let how = 'trade';
      if (!q || !r.ticker || /^(DIVIDEND|CASH|CUSTODY|TRANSFER FROM REVOLUT|ROBO|.*\bFEE\b)/.test(y)) return null;
      if (/^SELL/.test(y)) q = -Math.abs(q);
      else if (/SPLIT/.test(y)) how = 'same';
      else if (!/^BUY/.test(y)) how = 'odd';
      return { on: parseStamp(r.date), s: r.ticker, u: r.currency || 'USD', q, p: parseNumber(r['price per share']), how };
    }).filter(Boolean);
    return replayMovements(list, mostCommon(t.map(r => r.currency)) || 'USD');
  },
  Nordnet(rows) {
    const t = rowsUnder(rows, ['bokføringsdag', 'transaksjonstype', 'verdipapir', 'antall', 'kurs'])
      || rowsUnder(rows, ['bokföringsdag', 'transaktionstyp', 'värdepapper', 'antal', 'kurs'])
      || rowsUnder(rows, ['bogføringsdag', 'transaktionstype', 'værdipapir', 'antal', 'kurs'])
      || rowsUnder(rows, ['booking date', 'transaction type', 'security', 'quantity', 'price']);
    if (!t) return null;
    const list = t.map(r => {
      const dt = r.handelsdag || r['affärsdag'] || r.handelsdato || r['trade date'] || r['bokføringsdag'] || r['bokföringsdag'] || r['bogføringsdag'] || r['booking date'] || '';
      const typ = String(r.transaksjonstype || r.transaktionstyp || r['transaction type'] || '').toUpperCase();
      const sec = String(r.verdipapir || r['värdepapper'] || r['værdipapir'] || r.security || '').trim();
      const isin = String(r.isin || '').trim().toUpperCase();
      const q = parseNumber(r.antall || r.antal || r.quantity, ',') || 0;
      const p = parseNumber(r.kurs || r.price, ',');
      const u = String(r.valuta || r.currency || 'NOK').trim().toUpperCase();
      if (!q || (!sec && !isin)) return null;
      const buy = /KJØP|KØB|KÖP|BUY|TEGNING|INNSKUDD VERDIPAPIR/.test(typ);
      const sell = /SALG|SÄLJ|SELL|INNLØSNING/.test(typ);
      const split = /SPLITT|SPLIT/.test(typ);
      if (!buy && !sell && !split) return null;
      return { on: parseStamp(dt), i: ISIN.test(isin) ? isin : '', s: sec.split(/\s+/)[0] || isin, n: sec, u, q: sell ? -Math.abs(q) : Math.abs(q), p, how: split ? 'same' : 'trade' };
    }).filter(Boolean);
    return replayMovements(list, mostCommon(t.map(r => String(r.valuta || r.currency || 'NOK').trim().toUpperCase())) || 'NOK');
  },
  'Trading 212'(rows) {
    const t = rowsUnder(rows, ['action', 'time', 'isin', 'ticker', 'no. of shares', 'price / share']);
    if (!t) return null;
    const list = t.map(r => {
      const a = String(r.action || '').toLowerCase();
      let q = Math.abs(parseNumber(r['no. of shares']) || 0);
      let how = 'trade';
      if (!q || !r.isin || /^(dividend|interest|deposit|withdrawal|result|lending)/.test(a)) return null;
      if (/\bsell\b/.test(a)) q = -q;
      else if (/split/.test(a)) { how = 'same'; if (/close/.test(a)) q = -q; }
      else if (/distribution/.test(a)) how = 'free';
      else if (/transfer out/.test(a)) q = -q;
      else if (!/\bbuy\b|transfer in/.test(a)) how = 'odd';
      return { on: parseStamp(r.time), i: r.isin, s: r.ticker, n: r.name, u: r['currency (price / share)'] || 'EUR', q, p: how === 'free' ? null : parseNumber(r['price / share']), how };
    }).filter(Boolean);
    return replayMovements(list, mostCommon(t.map(r => r['currency (total)'])) || 'EUR');
  },
  DEGIRO(rows, meta) {
    const idx = rows.findIndex(r => r.length >= 7 && /ISIN/i.test(r[1]) && !/^\d/.test(r[0]));
    if (idx < 0) return null;
    const body = rows.slice(idx + 1).filter(r => /^[A-Z]{3}$/.test(r[4] || ''));
    if (!body.length) return null;
    const all = body.map(r => [r[3], r[5], r[6]].join(' ')).join(' ');
    const mark = /,\d{1,2}(?!\d)/.test(all) ? ',' : '.';
    const cash = {};
    const pos = [];
    for (const r of body) {
      const u = r[4];
      const val = parseNumber(r[5], mark);
      const q = parseNumber(r[2], mark);
      if (!r[1] && !r[2]) { cash[u] = (cash[u] || 0) + (val || 0); continue; }
      if (!q) continue;
      pos.push({ i: ISIN.test(r[1]) ? r[1] : '', s: ISIN.test(r[1]) ? '' : r[1], n: r[0], a: '', u, q, p: val == null ? parseNumber(r[3], mark) : Math.abs(val / q), on: meta.day, c: null, d: null });
    }
    return { base: (/\b([A-Z]{3})\s*$/.exec(rows[idx][6]) || [])[1] || 'EUR', asof: meta.day, cash: Object.entries(cash).map(([u, v]) => [u, round2(v)]), pos };
  },
  'Trade Republic'(rows) {
    const t = rowsUnder(rows, ['date', 'category', 'type', 'symbol', 'shares', 'price', 'amount', 'currency']);
    if (!t) return null;
    let cash = 0;
    const list = t.map(r => {
      const q = parseNumber(r.shares) || 0;
      const type = String(r.type || '').toUpperCase();
      const buy = /^BUY|_BUY$|SAVINGS_PLAN/.test(type);
      const sell = /^SELL|_SELL$/.test(type);
      [r.amount, r.fee, r.tax].forEach(x => { cash += parseNumber(x) || 0; });
      if (!q || String(r.category || '').toUpperCase() === 'CASH') return null;
      return { on: parseStamp(r.datetime || r.date), i: ISIN.test(r.symbol) ? r.symbol : '', s: ISIN.test(r.symbol) ? '' : r.symbol, n: r.name, u: r.currency || 'EUR', q: buy ? Math.abs(q) : sell ? -Math.abs(q) : q, p: parseNumber(r.price), how: buy || sell ? 'trade' : /SPLIT/.test(type) ? 'same' : 'odd' };
    }).filter(Boolean);
    return replayMovements(list, 'EUR', cash >= 0 ? [['EUR', round2(cash)]] : []);
  },
  'Scalable Capital'(rows) {
    const t = rowsUnder(rows, ['date', 'status', 'description', 'type', 'isin', 'shares', 'price', 'currency']);
    if (!t) return null;
    const list = t.map(r => {
      const q = parseNumber(r.shares, ',') || 0;
      const y = String(r.type || '').toLowerCase();
      const buy = /^(buy|savings plan)/.test(y);
      const sell = /^sell/.test(y);
      if (String(r.status || '').toLowerCase() !== 'executed' || !q || !ISIN.test(r.isin) || /^(distribution|dividend|interest|fee|tax|deposit|withdrawal)/.test(y)) return null;
      return { on: parseStamp(`${r.date} ${r.time || ''}`), i: r.isin, s: r.isin, n: r.description, u: r.currency || 'EUR', q: buy ? Math.abs(q) : sell ? -Math.abs(q) : q, p: parseNumber(r.price, ','), how: buy || sell ? 'trade' : 'odd' };
    }).filter(Boolean);
    return replayMovements(list, 'EUR');
  },
  XTB(rows, meta) {
    const t = rowsUnder(rows, ['type', 'time', 'comment', 'amount']);
    if (!t) return null;
    const valid = t.filter(r => String(r.type || '').toLowerCase() !== 'total' && parseStamp(r.time));
    const mark = valid.some(r => /,\d{1,2}$/.test(r.amount)) ? ',' : '.';
    const u = (/^([A-Z]{3})_/.exec(meta.name || '') || [])[1] || 'EUR';
    let cash = 0;
    const list = valid.map(r => {
      const v = parseNumber(r.amount, mark) || 0;
      const m = /^(OPEN|CLOSE) (?:BUY|SELL) (\d+(?:\.\d+)?)(?:\/\d+(?:\.\d+)?)? @/i.exec(r.comment || '');
      const s = r.ticker || r.symbol;
      cash += v;
      if (!m || !s) return null;
      const q = +m[2];
      return { on: parseStamp(r.time), s, n: r.instrument || '', u, q: /open/i.test(m[1]) ? q : -q, p: q ? Math.abs(v) / q : null, how: 'trade' };
    }).filter(Boolean);
    return replayMovements(list, u, cash >= 0 ? [[u, round2(cash)]] : []);
  },
  'Interactive Brokers CSV'(rows) {
    const t = rowsUnder(rows, ['symbol', 'quantity', 'cost basis'])
      || rowsUnder(rows, ['symbol', 'quantity', 't. price'])
      || rowsUnder(rows, ['symbol', 'quantity', 'mark price']);
    if (!t) return null;
    const pos = [];
    for (const r of t) {
      const s = String(r.symbol || '').trim();
      const q = parseNumber(r.quantity);
      if (!s || !q || /^total/i.test(s)) continue;
      const u = String(r.currency || 'USD').trim().toUpperCase();
      const p = parseNumber(r['close price'] || r['mark price'] || r['t. price']);
      const cb = parseNumber(r['cost basis']);
      const c = parseNumber(r['cost price']) || (cb != null && q ? Math.abs(cb / q) : p);
      pos.push({ i: ISIN.test(r.isin || '') ? r.isin : '', s, n: r.description || s, a: '', u, q, p, on: null, c, d: null });
    }
    return pos.length ? { base: mostCommon(pos.map(x => x.u)) || 'USD', asof: null, cash: [], pos } : null;
  },
  Robinhood(rows) {
    const t = rowsUnder(rows, ['activity date', 'instrument', 'trans code', 'quantity', 'price'])
      || rowsUnder(rows, ['activity date', 'instrument', 'trans code', 'quantity', 'amount']);
    if (!t) return null;
    const list = t.map(r => {
      const code = String(r['trans code'] || '').trim().toUpperCase();
      const sym = String(r.instrument || '').trim().toUpperCase();
      const q0 = Math.abs(parseNumber(r.quantity) || 0);
      if (!sym || !q0) return null;
      const buy = /^(BUY|BTO|REC|MRG)$/.test(code);
      const sell = /^(SELL|STC|SLD)$/.test(code);
      const split = /^(SPL|SPLIT)$/.test(code);
      if (!buy && !sell && !split) return null;
      const rawDt = String(r['activity date'] || '').trim();
      const usDt = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(rawDt);
      const on = usDt ? `${usDt[3]}-${usDt[1].padStart(2, '0')}-${usDt[2].padStart(2, '0')}T00:00` : parseStamp(rawDt);
      return { on: on || '2026-01-01T00:00', s: sym, n: r.description || sym, u: 'USD', q: sell ? -q0 : q0, p: parseNumber(r.price), how: split ? 'same' : 'trade' };
    }).filter(Boolean);
    return list.length ? replayMovements(list, 'USD') : null;
  },
  Avanza(rows) {
    const t = rowsUnder(rows, ['datum', 'typ av transaktion', 'värdepapper/beskrivning', 'antal', 'kurs']);
    if (!t) return null;
    const list = t.map(r => {
      const typ = String(r['typ av transaktion'] || '').toUpperCase();
      const sec = String(r['värdepapper/beskrivning'] || '').trim();
      const isin = String(r.isin || '').trim().toUpperCase();
      const q = Math.abs(parseNumber(r.antal, ',') || 0);
      const buy = /KÖP|TECKNING/.test(typ);
      const sell = /SÄLJ|INLÖSEN/.test(typ);
      const split = /SPLIT/.test(typ);
      if (!q || (!sec && !isin) || (!buy && !sell && !split)) return null;
      const u = String(r.valuta || 'SEK').trim().toUpperCase();
      return { on: parseStamp(r.datum), i: ISIN.test(isin) ? isin : '', s: sec.split(/\s+/)[0] || isin, n: sec, u, q: sell ? -q : q, p: parseNumber(r.kurs, ','), how: split ? 'same' : 'trade' };
    }).filter(Boolean);
    return list.length ? replayMovements(list, mostCommon(list.map(x => x.u)) || 'SEK') : null;
  },
  Fidelity(rows) {
    const t = rowsUnder(rows, ['symbol', 'description', 'quantity', 'last price'])
      || rowsUnder(rows, ['symbol', 'quantity', 'last price', 'current value']);
    if (!t) return null;
    const pos = [];
    const cash = [];
    for (const r of t) {
      const s = String(r.symbol || '').trim().replace(/\*+$/, '');
      if (!s || /^pending|^account total|^cash|^spaxx$|^fdrxx$|^fcash$/i.test(s) || /money market/i.test(String(r.description || ''))) {
        const cv = parseNumber(r['current value']);
        if (/cash|spaxx|fdrxx|fcash|money market/i.test(`${s} ${r.description || ''}`) && cv > 0) cash.push(['USD', round2(cv)]);
        continue;
      }
      const q = parseNumber(r.quantity);
      if (!q || !(q > 0)) continue;
      const p = parseNumber(r['last price']);
      const cb = parseNumber(r['cost basis total']);
      const c = parseNumber(r['average cost basis']) || (cb != null && q ? Math.abs(cb / q) : p);
      pos.push({ i: '', s: s.toUpperCase(), n: r.description || s, a: '', u: 'USD', q, p, on: null, c, d: null });
    }
    return (pos.length || cash.length) ? { base: 'USD', asof: null, cash, pos } : null;
  },
  'Charles Schwab'(rows) {
    const t = rowsUnder(rows, ['symbol', 'description', 'quantity', 'price', 'market value'])
      || rowsUnder(rows, ['symbol', 'quantity', 'price', 'mkt val (market value)']);
    if (!t) return null;
    const pos = [];
    const cash = [];
    for (const r of t) {
      const s = String(r.symbol || '').trim();
      if (!s || /^account total/i.test(s)) continue;
      if (/^cash\b/i.test(s)) {
        const cv = parseNumber(r['market value'] || r['mkt val (market value)']);
        if (cv > 0) cash.push(['USD', round2(cv)]);
        continue;
      }
      const q = parseNumber(r.quantity);
      if (!q || !(q > 0)) continue;
      const p = parseNumber(r.price);
      const cb = parseNumber(r['cost basis']);
      const c = cb != null && q ? Math.abs(cb / q) : p;
      pos.push({ i: '', s: s.toUpperCase(), n: r.description || s, a: '', u: 'USD', q, p, on: null, c, d: null });
    }
    return (pos.length || cash.length) ? { base: 'USD', asof: null, cash, pos } : null;
  },
  Webull(rows) {
    const t = rowsUnder(rows, ['symbol', 'side', 'status', 'filled', 'avg price'])
      || rowsUnder(rows, ['ticker', 'side', 'status', 'filled', 'avg price']);
    if (!t) return null;
    const list = t.map(r => {
      if (!/filled/i.test(String(r.status || ''))) return null;
      const sym = String(r.symbol || r.ticker || '').trim().toUpperCase();
      const q0 = Math.abs(parseNumber(r.filled) || 0);
      const side = String(r.side || '').toUpperCase();
      if (!sym || !q0 || !/BUY|SELL/.test(side)) return null;
      const dt = r['filled time'] || r['placed time'] || '';
      return { on: parseStamp(dt) || '2026-01-01T00:00', s: sym, n: r.name || sym, u: 'USD', q: /SELL/.test(side) ? -q0 : q0, p: parseNumber(r['avg price']), how: 'trade' };
    }).filter(Boolean);
    return list.length ? replayMovements(list, 'USD') : null;
  },
  Vanguard(rows) {
    const t = rowsUnder(rows, ['symbol', 'investment name', 'shares', 'share price'])
      || rowsUnder(rows, ['symbol', 'shares', 'share price', 'total value']);
    if (!t) return null;
    const pos = [];
    for (const r of t) {
      const s = String(r.symbol || '').trim().toUpperCase();
      const q = parseNumber(r.shares);
      if (!s || !q || !(q > 0)) continue;
      const p = parseNumber(r['share price']);
      pos.push({ i: '', s, n: r['investment name'] || s, a: '', u: 'USD', q, p, on: null, c: p, d: null });
    }
    return pos.length ? { base: 'USD', asof: null, cash: [], pos } : null;
  },
  'E*TRADE'(rows) {
    const t = rowsUnder(rows, ['symbol', 'quantity', 'price paid $', 'last price $'])
      || rowsUnder(rows, ['symbol', 'qty #', 'price paid $', 'last price $']);
    if (!t) return null;
    const pos = [];
    for (const r of t) {
      const s = String(r.symbol || '').trim().toUpperCase();
      const q = parseNumber(r.quantity || r['qty #']);
      if (!s || !q || !(q > 0) || /^TOTAL|^CASH/i.test(s)) continue;
      const p = parseNumber(r['last price $']);
      const c = parseNumber(r['price paid $']) ?? p;
      pos.push({ i: '', s, n: s, a: '', u: 'USD', q, p, on: null, c, d: null });
    }
    return pos.length ? { base: 'USD', asof: null, cash: [], pos } : null;
  },
  'Saxo Bank'(rows) {
    const t = rowsUnder(rows, ['instrument', 'amount', 'open price'])
      || rowsUnder(rows, ['instrument', 'quantity', 'open price'])
      || rowsUnder(rows, ['symbol', 'quantity', 'open price']);
    if (!t) return null;
    const pos = [];
    for (const r of t) {
      const rawSym = String(r.symbol || r.ticker || r.instrument || '').trim();
      const q = parseNumber(r.amount || r.quantity);
      if (!rawSym || !q || !(q > 0)) continue;
      const u = String(r.currency || r.ccy || 'EUR').trim().toUpperCase();
      const c = parseNumber(r['open price']);
      const p = parseNumber(r['close price'] || r['current price'] || r['market price']) ?? c;
      pos.push({ i: ISIN.test(r.isin || '') ? r.isin : '', s: rawSym.split(/[:\s]/)[0].toUpperCase(), n: r.instrument || rawSym, a: '', u, q, p, on: null, c, d: null });
    }
    return pos.length ? { base: mostCommon(pos.map(x => x.u)) || 'EUR', asof: null, cash: [], pos } : null;
  },
  eToro(rows) {
    const t = rowsUnder(rows, ['action', 'amount', 'units', 'open rate'])
      || rowsUnder(rows, ['position id', 'action', 'units', 'open rate']);
    if (!t) return null;
    const pos = [];
    for (const r of t) {
      const act = String(r.action || '').trim();
      const q = parseNumber(r.units);
      if (!act || !q || !(q > 0)) continue;
      const sym = act.replace(/^Buy\s+/i, '').split(/\s+/)[0].toUpperCase();
      const c = parseNumber(r['open rate']);
      const p = parseNumber(r['close rate'] || r['current rate']) ?? c;
      pos.push({ i: ISIN.test(r.isin || '') ? r.isin : '', s: sym, n: act.replace(/^Buy\s+/i, ''), a: '', u: 'USD', q, p, on: null, c, d: null });
    }
    return pos.length ? { base: 'USD', asof: null, cash: [], pos } : null;
  },
  'Merrill Edge'(rows) {
    const t = rowsUnder(rows, ['symbol', 'description', 'quantity', 'price', 'value ($)'])
      || rowsUnder(rows, ['symbol', 'description', 'quantity', 'price', 'value']);
    if (!t) return null;
    const pos = [];
    const cash = [];
    for (const r of t) {
      const s = String(r.symbol || '').trim().toUpperCase();
      if (!s || /^TOTAL|^ACCOUNT/i.test(s)) continue;
      const val = parseNumber(r['value ($)'] || r.value);
      if (/^CASH|^MONEY/i.test(s) || /cash balance/i.test(String(r.description || ''))) {
        if (val > 0) cash.push(['USD', round2(val)]);
        continue;
      }
      const q = parseNumber(r.quantity);
      if (!q || !(q > 0)) continue;
      const p = parseNumber(r.price) ?? (val && q ? val / q : null);
      const cb = parseNumber(r['cost basis'] || r['unit cost']);
      const c = r['unit cost'] ? parseNumber(r['unit cost']) : (cb != null && q ? Math.abs(cb / q) : p);
      pos.push({ i: '', s, n: r.description || s, a: '', u: 'USD', q, p, on: null, c, d: null });
    }
    return (pos.length || cash.length) ? { base: 'USD', asof: null, cash, pos } : null;
  },
  'SoFi Invest'(rows) {
    const tAct = rowsUnder(rows, ['date', 'type', 'symbol', 'shares', 'price']);
    if (tAct) {
      const list = tAct.map(r => {
        const typ = String(r.type || '').toUpperCase();
        const s = String(r.symbol || '').trim().toUpperCase();
        const q = Math.abs(parseNumber(r.shares) || 0);
        const buy = /BUY|REINVEST|PURCHASE/.test(typ);
        const sell = /SELL|SALE/.test(typ);
        if (!s || !q || (!buy && !sell)) return null;
        return { on: parseStamp(r.date) || '2026-01-01T00:00', s, n: r.name || s, u: 'USD', q: sell ? -q : q, p: parseNumber(r.price), how: 'trade' };
      }).filter(Boolean);
      return list.length ? replayMovements(list, 'USD') : null;
    }
    const tPos = rowsUnder(rows, ['symbol', 'shares', 'average cost'])
      || rowsUnder(rows, ['symbol', 'shares', 'market value']);
    if (!tPos) return null;
    const pos = [];
    for (const r of tPos) {
      const s = String(r.symbol || '').trim().toUpperCase();
      const q = parseNumber(r.shares);
      if (!s || !q || !(q > 0)) continue;
      const mv = parseNumber(r['market value']);
      const p = parseNumber(r.price || r['current price']) ?? (mv && q ? mv / q : null);
      const c = parseNumber(r['average cost']) ?? p;
      pos.push({ i: '', s, n: r.name || s, a: '', u: 'USD', q, p, on: null, c, d: null });
    }
    return pos.length ? { base: 'USD', asof: null, cash: [], pos } : null;
  },
  'M1 Finance'(rows) {
    const t = rowsUnder(rows, ['symbol', 'quantity', 'avg. price', 'value'])
      || rowsUnder(rows, ['symbol', 'quantity', 'avg price', 'value'])
      || rowsUnder(rows, ['symbol', 'shares', 'avg. price', 'value']);
    if (!t) return null;
    const pos = [];
    for (const r of t) {
      const s = String(r.symbol || '').trim().toUpperCase();
      const q = parseNumber(r.quantity || r.shares);
      if (!s || !q || !(q > 0)) continue;
      const mv = parseNumber(r.value);
      const p = mv && q ? mv / q : parseNumber(r['avg. price'] || r['avg price']);
      const c = parseNumber(r['avg. price'] || r['avg price']) ?? p;
      pos.push({ i: '', s, n: r.name || s, a: '', u: 'USD', q, p, on: null, c, d: null });
    }
    return pos.length ? { base: 'USD', asof: null, cash: [], pos } : null;
  },
  Wealthsimple(rows) {
    const t = rowsUnder(rows, ['date', 'transaction', 'symbol', 'quantity', 'price'])
      || rowsUnder(rows, ['transaction_date', 'transaction', 'symbol', 'quantity', 'price']);
    if (!t) return null;
    const list = t.map(r => {
      const typ = String(r.transaction || '').toUpperCase();
      const s = String(r.symbol || '').trim().toUpperCase();
      const q = Math.abs(parseNumber(r.quantity) || 0);
      const buy = /^BUY|REINVEST/.test(typ);
      const sell = /^SELL/.test(typ);
      if (!s || !q || (!buy && !sell)) return null;
      return { on: parseStamp(r.date || r.transaction_date) || '2026-01-01T00:00', s, n: r.description || s, u: String(r.currency || 'CAD').toUpperCase(), q: sell ? -q : q, p: parseNumber(r.price), how: 'trade' };
    }).filter(Boolean);
    return list.length ? replayMovements(list, mostCommon(list.map(x => x.u)) || 'CAD') : null;
  },
  'Questrade CSV'(rows) {
    const tPos = rowsUnder(rows, ['symbol', 'open quantity', 'average entry price'])
      || rowsUnder(rows, ['symbol', 'quantity', 'avg price', 'current price']);
    if (tPos) {
      const pos = [];
      for (const r of tPos) {
        const s = String(r.symbol || '').trim().toUpperCase();
        const q = parseNumber(r['open quantity'] || r.quantity);
        if (!s || !q || !(q > 0)) continue;
        const c = parseNumber(r['average entry price'] || r['avg price']);
        const p = parseNumber(r['current price'] || r['market price']) ?? c;
        pos.push({ i: '', s, n: r.description || s, a: '', u: String(r.currency || 'CAD').toUpperCase(), q, p, on: null, c, d: null });
      }
      return pos.length ? { base: mostCommon(pos.map(x => x.u)) || 'CAD', asof: null, cash: [], pos } : null;
    }
    const tAct = rowsUnder(rows, ['transaction date', 'action', 'symbol', 'quantity', 'price']);
    if (!tAct) return null;
    const list = tAct.map(r => {
      const act = String(r.action || '').toUpperCase();
      const s = String(r.symbol || '').trim().toUpperCase();
      const q = Math.abs(parseNumber(r.quantity) || 0);
      if (!s || !q || !/BUY|SELL/.test(act)) return null;
      return { on: parseStamp(r['transaction date']) || '2026-01-01T00:00', s, n: r.description || s, u: String(r.currency || 'CAD').toUpperCase(), q: /SELL/.test(act) ? -q : q, p: parseNumber(r.price), how: 'trade' };
    }).filter(Boolean);
    return list.length ? replayMovements(list, mostCommon(list.map(x => x.u)) || 'CAD') : null;
  },
  CommSec(rows) {
    const t = rowsUnder(rows, ['code', 'company', 'quantity', 'avg price'])
      || rowsUnder(rows, ['code', 'quantity', 'last price', 'market value']);
    if (!t) return null;
    const pos = [];
    for (const r of t) {
      const s = String(r.code || '').trim().toUpperCase();
      const q = parseNumber(r.quantity);
      if (!s || !q || !(q > 0)) continue;
      const c = parseNumber(r['avg price'] || r['purchase price']);
      const p = parseNumber(r['last price'] || r['current price']) ?? c;
      pos.push({ i: '', s: `${s}.AX`, n: r.company || s, a: '', u: 'AUD', q, p, on: null, c, d: null });
    }
    return pos.length ? { base: 'AUD', asof: null, cash: [], pos } : null;
  },
  'DNB / Kron / Nordea'(rows) {
    const t = rowsUnder(rows, ['verdipapir', 'antall', 'markedsverdi'])
      || rowsUnder(rows, ['fond', 'andeler', 'markedsverdi'])
      || rowsUnder(rows, ['instrument', 'antall', 'verdi'])
      || rowsUnder(rows, ['navn', 'antall', 'markedsverdi']);
    if (!t) return null;
    const pos = [];
    for (const r of t) {
      const name = String(r.verdipapir || r.fond || r.instrument || r.navn || '').trim();
      const isin = String(r.isin || '').trim().toUpperCase();
      const q = parseNumber(r.antall || r.andeler, ',');
      if ((!name && !isin) || !q || !(q > 0)) continue;
      const mv = parseNumber(r.markedsverdi || r.verdi, ',');
      const p = parseNumber(r.kurs || r['siste kurs'], ',') ?? (mv && q ? mv / q : null);
      const c = parseNumber(r.snittkurs || r.kostpris || r['gjennomsnittskurs'], ',') ?? p;
      const u = String(r.valuta || 'NOK').trim().toUpperCase();
      const sym = String(r.ticker || name.split(/\s+/)[0] || isin).toUpperCase();
      pos.push({ i: ISIN.test(isin) ? isin : '', s: sym, n: name || isin, a: '', u, q, p, on: null, c, d: null });
    }
    return pos.length ? { base: mostCommon(pos.map(x => x.u)) || 'NOK', asof: null, cash: [], pos } : null;
  },
  'Coinbase CSV'(rows) {
    const t = rowsUnder(rows, ['timestamp', 'transaction type', 'asset', 'quantity transacted'])
      || rowsUnder(rows, ['timestamp', 'transaction type', 'asset', 'quantity transacted', 'spot price at transaction']);
    if (!t) return null;
    const list = t.map(r => {
      const typ = String(r['transaction type'] || '').toUpperCase();
      const asset = String(r.asset || '').trim().toUpperCase();
      const q = Math.abs(parseNumber(r['quantity transacted']) || 0);
      if (!asset || !q) return null;
      const add = /BUY|RECEIVE|REWARD|STAKING|INCOME|LEARNING|CONVERT/.test(typ);
      const sub = /SELL|SEND/.test(typ);
      if (!add && !sub) return null;
      const sym = ['USD', 'USDC', 'USDT', 'EUR'].includes(asset) ? asset : `${asset}-USD`;
      return { on: parseStamp(r.timestamp) || '2026-01-01T00:00', s: sym, n: asset, u: String(r['spot price currency'] || 'USD').toUpperCase(), q: sub ? -q : q, p: parseNumber(r['spot price at transaction']), how: 'trade' };
    }).filter(Boolean);
    return list.length ? replayMovements(list, 'USD') : null;
  },
  'Kraken CSV'(rows) {
    const t = rowsUnder(rows, ['txid', 'pair', 'time', 'type', 'price', 'vol']);
    if (!t) return null;
    const list = t.map(r => {
      const pair = String(r.pair || '').trim().toUpperCase();
      const typ = String(r.type || '').toLowerCase();
      const q = Math.abs(parseNumber(r.vol) || 0);
      if (!pair || !q || !['buy', 'sell'].includes(typ)) return null;
      const clean = pair.replace(/^XBT/, 'BTC').replace(/Z?USD$/, '-USD').replace(/Z?EUR$/, '-EUR');
      return { on: parseStamp(r.time) || '2026-01-01T00:00', s: clean, n: pair, u: clean.endsWith('-EUR') ? 'EUR' : 'USD', q: typ === 'sell' ? -q : q, p: parseNumber(r.price), how: 'trade' };
    }).filter(Boolean);
    return list.length ? replayMovements(list, 'USD') : null;
  },
  'Binance CSV'(rows) {
    const t = rowsUnder(rows, ['date(utc)', 'pair', 'side', 'price', 'executed'])
      || rowsUnder(rows, ['date(utc)', 'market', 'type', 'price', 'amount']);
    if (!t) return null;
    const list = t.map(r => {
      const pair = String(r.pair || r.market || '').trim().toUpperCase();
      const side = String(r.side || r.type || '').toUpperCase();
      const q = Math.abs(parseNumber(r.executed || r.amount) || 0);
      if (!pair || !q || !/BUY|SELL/.test(side)) return null;
      const sym = pair.replace(/(USDT|USDC|USD)$/, '-USD');
      return { on: parseStamp(r['date(utc)']) || '2026-01-01T00:00', s: sym, n: pair, u: 'USD', q: /SELL/.test(side) ? -q : q, p: parseNumber(r.price), how: 'trade' };
    }).filter(Boolean);
    return list.length ? replayMovements(list, 'USD') : null;
  },
  Lightyear(rows) {
    const t = rowsUnder(rows, ['date', 'ticker', 'isin', 'type', 'quantity', 'ccy'])
      || rowsUnder(rows, ['date', 'ticker', 'type', 'quantity', 'price/share']);
    if (!t) return null;
    const list = t.map(r => {
      const typ = String(r.type || '').toUpperCase();
      const s = String(r.ticker || '').trim().toUpperCase();
      const q = Math.abs(parseNumber(r.quantity) || 0);
      if (!s || !q || !/BUY|SELL|SPLIT/.test(typ)) return null;
      return { on: parseStamp(r.date) || '2026-01-01T00:00', i: ISIN.test(r.isin || '') ? r.isin : '', s, n: r.name || s, u: String(r.ccy || r.currency || 'EUR').toUpperCase(), q: /SELL/.test(typ) ? -q : q, p: parseNumber(r['price/share'] || r.price), how: /SPLIT/.test(typ) ? 'same' : 'trade' };
    }).filter(Boolean);
    return list.length ? replayMovements(list, mostCommon(list.map(x => x.u)) || 'EUR') : null;
  },
  Freetrade(rows) {
    const t = rowsUnder(rows, ['title', 'type', 'timestamp', 'ticker', 'isin', 'quantity', 'price per share in account currency'])
      || rowsUnder(rows, ['type', 'timestamp', 'ticker', 'quantity', 'buy / sell']);
    if (!t) return null;
    const list = t.map(r => {
      const side = String(r['buy / sell'] || r.type || '').toUpperCase();
      const s = String(r.ticker || '').trim().toUpperCase();
      const q = Math.abs(parseNumber(r.quantity) || 0);
      if (!s || !q || !/BUY|SELL/.test(side)) return null;
      return { on: parseStamp(r.timestamp) || '2026-01-01T00:00', i: ISIN.test(r.isin || '') ? r.isin : '', s, n: r.title || s, u: String(r['account currency'] || 'GBP').toUpperCase(), q: /SELL/.test(side) ? -q : q, p: parseNumber(r['price per share in account currency'] || r['price per share']), how: 'trade' };
    }).filter(Boolean);
    return list.length ? replayMovements(list, 'GBP') : null;
  },
  'Hargreaves Lansdown'(rows) {
    const t = rowsUnder(rows, ['code', 'stock', 'units held', 'price (p)'])
      || rowsUnder(rows, ['code', 'stock', 'units held', 'value (£)']);
    if (!t) return null;
    const pos = [];
    for (const r of t) {
      const s = String(r.code || '').trim().toUpperCase();
      const q = parseNumber(r['units held']);
      if (!s || !q || !(q > 0)) continue;
      const val = parseNumber(r['value (£)']);
      const pence = parseNumber(r['price (p)']);
      const p = pence != null ? pence / 100 : (val && q ? val / q : null);
      const cost = parseNumber(r['cost (£)']);
      const c = cost != null && q ? cost / q : p;
      pos.push({ i: '', s, n: r.stock || s, a: '', u: 'GBP', q, p, on: null, c, d: null });
    }
    return pos.length ? { base: 'GBP', asof: null, cash: [], pos } : null;
  },
  'AJ Bell'(rows) {
    const t = rowsUnder(rows, ['epic', 'investment', 'quantity', 'price'])
      || rowsUnder(rows, ['sedol', 'investment', 'quantity', 'value']);
    if (!t) return null;
    const pos = [];
    for (const r of t) {
      const s = String(r.epic || r.sedol || '').trim().toUpperCase();
      const q = parseNumber(r.quantity);
      if (!s || !q || !(q > 0)) continue;
      const val = parseNumber(r.value);
      const p = parseNumber(r.price) ?? (val && q ? val / q : null);
      const c = parseNumber(r['book cost']) && q ? parseNumber(r['book cost']) / q : p;
      pos.push({ i: '', s, n: r.investment || s, a: '', u: 'GBP', q, p, on: null, c, d: null });
    }
    return pos.length ? { base: 'GBP', asof: null, cash: [], pos } : null;
  },
  Stake(rows) {
    const t = rowsUnder(rows, ['settlement date', 'symbol', 'side', 'units', 'effective price'])
      || rowsUnder(rows, ['date', 'symbol', 'side', 'units', 'price']);
    if (!t) return null;
    const list = t.map(r => {
      const side = String(r.side || '').toUpperCase();
      const s = String(r.symbol || '').trim().toUpperCase();
      const q = Math.abs(parseNumber(r.units) || 0);
      if (!s || !q || !/BUY|SELL/.test(side)) return null;
      return { on: parseStamp(r['settlement date'] || r.date) || '2026-01-01T00:00', s, n: r.name || s, u: String(r.currency || 'USD').toUpperCase(), q: /SELL/.test(side) ? -q : q, p: parseNumber(r['effective price'] || r.price), how: 'trade' };
    }).filter(Boolean);
    return list.length ? replayMovements(list, mostCommon(list.map(x => x.u)) || 'USD') : null;
  },
  Swissquote(rows) {
    const t = rowsUnder(rows, ['date', 'order #', 'transaction', 'symbol', 'isin', 'quantity', 'unit price'])
      || rowsUnder(rows, ['date', 'transaction', 'symbol', 'quantity', 'unit price']);
    if (!t) return null;
    const list = t.map(r => {
      const typ = String(r.transaction || '').toUpperCase();
      const s = String(r.symbol || '').trim().toUpperCase();
      const q = Math.abs(parseNumber(r.quantity) || 0);
      if (!s || !q || !/BUY|SELL|KAUF|VERKAUF|ACHAT|VENTE/.test(typ)) return null;
      const sell = /SELL|VERKAUF|VENTE/.test(typ);
      return { on: parseStamp(r.date) || '2026-01-01T00:00', i: ISIN.test(r.isin || '') ? r.isin : '', s, n: r.name || s, u: String(r.currency || 'CHF').toUpperCase(), q: sell ? -q : q, p: parseNumber(r['unit price']), how: 'trade' };
    }).filter(Boolean);
    return list.length ? replayMovements(list, mostCommon(list.map(x => x.u)) || 'CHF') : null;
  },
  'Flatex / Finanzen.net'(rows) {
    const t = rowsUnder(rows, ['bezeichnung', 'isin', 'stück', 'kurs'])
      || rowsUnder(rows, ['wertpapier', 'isin', 'bestand', 'kurs'])
      || rowsUnder(rows, ['name', 'isin', 'stücke', 'einstandskurs']);
    if (!t) return null;
    const pos = [];
    for (const r of t) {
      const isin = String(r.isin || '').trim().toUpperCase();
      const name = String(r.bezeichnung || r.wertpapier || r.name || '').trim();
      const q = parseNumber(r['stück'] || r['stücke'] || r.bestand, ',');
      if ((!isin && !name) || !q || !(q > 0)) continue;
      const p = parseNumber(r.kurs || r['aktueller kurs'], ',');
      const c = parseNumber(r.einstandskurs || r.kaufkurs, ',') ?? p;
      pos.push({ i: ISIN.test(isin) ? isin : '', s: isin || name.split(/\s+/)[0].toUpperCase(), n: name || isin, a: '', u: String(r.währung || 'EUR').toUpperCase(), q, p, on: null, c, d: null });
    }
    return pos.length ? { base: 'EUR', asof: null, cash: [], pos } : null;
  },
  'BoursoBank / Fortuneo'(rows) {
    const t = rowsUnder(rows, ['libellé', 'isin', 'quantité', 'cours'])
      || rowsUnder(rows, ['valeur', 'isin', 'qté', 'pru']);
    if (!t) return null;
    const pos = [];
    for (const r of t) {
      const isin = String(r.isin || '').trim().toUpperCase();
      const name = String(r['libellé'] || r.valeur || '').trim();
      const q = parseNumber(r['quantité'] || r['qté'], ',');
      if ((!isin && !name) || !q || !(q > 0)) continue;
      const p = parseNumber(r.cours, ',');
      const c = parseNumber(r.pru || r['prix de revient'], ',') ?? p;
      pos.push({ i: ISIN.test(isin) ? isin : '', s: isin || name.split(/\s+/)[0].toUpperCase(), n: name || isin, a: '', u: String(r.devise || 'EUR').toUpperCase(), q, p, on: null, c, d: null });
    }
    return pos.length ? { base: 'EUR', asof: null, cash: [], pos } : null;
  },
  'Any Broker (Auto-Detect)'(rows) {
    // Multilingual Smart Column Auto-Mapper for ANY stock/ETF/fund/crypto CSV or Excel export worldwide.
    const SYM_RE = /^(symbol|ticker|isin|code|epic|instrument|security|stock|asset|verdipapir|värdepapper|værdipapir|fond|wertpapier|aktie|bezeichnung|libellé|valeur|valor|azione|aandeel|ativo|name|description|holding|product)$/i;
    const QTY_RE = /^(qty|quantity|shares|units|shares held|units held|open quantity|position|antall|antal|andeler|stück|stücke|bestand|quantité|qté|cantidad|quantità|aantal|volume|amount held|balance)$/i;
    const SIDE_RE = /^(side|action|type|tipo|art|transaction|trans code|transaction type|transaksjonstype|transaktionstyp|typ|operation|operaci[oó]n|opera[cç][aã]o|direction|buy\/sell|buy \/ sell)$/i;
    const PX_RE = /^(price|last price|current price|market price|mark price|close price|share price|unit price|price \/ share|price per share|kurs|siste kurs|cours|precio|prezzo|koers|avg price|average price|avg\. price|average cost|cost price|snittkurs|einstandskurs|pru)$/i;
    const COST_RE = /^(avg price|average price|avg\. price|average cost|cost price|price paid|unit cost|open price|snittkurs|kostpris|einstandskurs|kaufkurs|pru|cost basis|book cost|cost)$/i;
    const VAL_RE = /^(market value|current value|value|total value|valuation|markedsverdi|verdi|wert|valeur|valor|mkt val)$/i;
    const CCY_RE = /^(currency|ccy|valuta|währung|devise|moneda|valuta|iso currency)$/i;
    const DATE_RE = /^(date|trade date|activity date|booking date|settlement date|time|timestamp|datetime|datum|handelsdag|bokføringsdag|fecha|data)$/i;

    for (let i = 0; i < Math.min(rows.length, 40); i++) {
      const hdr = rows[i].map(x => String(x || '').trim());
      const symCols = hdr.map((h, j) => (SYM_RE.test(h) ? j : -1)).filter(j => j >= 0);
      const qtyIdx = hdr.findIndex(h => QTY_RE.test(h));
      if (!symCols.length || qtyIdx < 0) continue;

      // Prefer explicit Ticker/Symbol/ISIN column over generic Name/Description
      const symIdx = symCols.find(j => /^(symbol|ticker|code|epic|isin)$/i.test(hdr[j])) ?? symCols[0];
      const isinIdx = hdr.findIndex(h => /^isin$/i.test(h));
      const nameIdx = symCols.find(j => j !== symIdx && /^(name|description|security|verdipapir|wertpapier|investment|stock|company|libellé)$/i.test(hdr[j])) ?? symIdx;
      const sideIdx = hdr.findIndex(h => SIDE_RE.test(h));
      const pxIdx = hdr.findIndex(h => PX_RE.test(h));
      const costIdx = hdr.findIndex(h => COST_RE.test(h));
      const valIdx = hdr.findIndex(h => VAL_RE.test(h));
      const ccyIdx = hdr.findIndex(h => CCY_RE.test(h));
      const dateIdx = hdr.findIndex(h => DATE_RE.test(h));

      const body = rows.slice(i + 1);
      const sampleNums = body.slice(0, 20).map(r => [r[qtyIdx], pxIdx >= 0 ? r[pxIdx] : '', valIdx >= 0 ? r[valIdx] : ''].join(' ')).join(' ');
      const mark = /,\d{1,2}(?!\d)/.test(sampleNums) && !/\.\d{1,2}(?!\d)/.test(sampleNums) ? ',' : '.';

      // If side/action column contains Buy/Sell movements, replay chronologically
      if (sideIdx >= 0 && body.some(r => /BUY|SELL|KJØP|SALG|KÖP|SÄLJ|KAUF|VERKAUF|ACHAT|VENTE|COMPRA|VENTA/i.test(String(r[sideIdx] || '')))) {
        const list = body.map(r => {
          const side = String(r[sideIdx] || '').toUpperCase();
          const buy = /BUY|KJØP|KØB|KÖP|KAUF|ACHAT|COMPRA|ACQUISTO|PURCHASE|REINVEST/.test(side);
          const sell = /SELL|SALG|SÄLJ|VERKAUF|VENTE|VENTA|VENDITA|SALE/.test(side);
          const rawSym = String(r[symIdx] || '').trim();
          const isin = isinIdx >= 0 ? String(r[isinIdx] || '').trim().toUpperCase() : (ISIN.test(rawSym.toUpperCase()) ? rawSym.toUpperCase() : '');
          const q = Math.abs(parseNumber(r[qtyIdx], mark) || 0);
          if ((!rawSym && !isin) || !q || (!buy && !sell)) return null;
          const u = ccyIdx >= 0 && /^[A-Z]{3}$/i.test(String(r[ccyIdx] || '').trim()) ? String(r[ccyIdx]).trim().toUpperCase() : 'USD';
          const p = pxIdx >= 0 ? parseNumber(r[pxIdx], mark) : null;
          const on = dateIdx >= 0 ? (parseStamp(r[dateIdx]) || '2026-01-01T00:00') : '2026-01-01T00:00';
          return { on, i: ISIN.test(isin) ? isin : '', s: rawSym.split(/\s+/)[0].toUpperCase() || isin, n: String(r[nameIdx] || rawSym), u, q: sell ? -q : q, p, how: 'trade' };
        }).filter(Boolean);
        if (list.length) return replayMovements(list, mostCommon(list.map(x => x.u)) || 'USD');
      }

      // Otherwise treat as a holdings snapshot table
      const pos = [];
      const cash = [];
      for (const r of body) {
        const rawSym = String(r[symIdx] || '').trim();
        const isin = isinIdx >= 0 ? String(r[isinIdx] || '').trim().toUpperCase() : (ISIN.test(rawSym.toUpperCase()) ? rawSym.toUpperCase() : '');
        if ((!rawSym && !isin) || /^(total|account total|sum|subtotal)/i.test(rawSym)) continue;
        const u = ccyIdx >= 0 && /^[A-Z]{3}$/i.test(String(r[ccyIdx] || '').trim()) ? String(r[ccyIdx]).trim().toUpperCase() : 'USD';
        const mv = valIdx >= 0 ? parseNumber(r[valIdx], mark) : null;
        if (/^(cash|kontanter|liquid|money market|spaxx)/i.test(rawSym)) {
          if (mv > 0) cash.push([u, round2(mv)]);
          continue;
        }
        const q = parseNumber(r[qtyIdx], mark);
        if (!q || !(q > 0)) continue;
        const p = (pxIdx >= 0 ? parseNumber(r[pxIdx], mark) : null) ?? (mv != null && q ? Math.abs(mv / q) : null);
        let c = costIdx >= 0 ? parseNumber(r[costIdx], mark) : p;
        if (costIdx >= 0 && /basis|book|total/i.test(hdr[costIdx]) && c != null && q) c = Math.abs(c / q);
        pos.push({ i: ISIN.test(isin) ? isin : '', s: rawSym.replace(/\*+$/, '').split(/\s+/)[0].toUpperCase() || isin, n: String(r[nameIdx] || rawSym), a: '', u, q, p, on: null, c: c ?? p, d: null });
      }
      if (pos.length || cash.length) return { base: mostCommon(pos.map(x => x.u)) || 'USD', asof: null, cash, pos };
    }
    return null;
  },
};

export function parseBrokerRows(files, brokerName) {
  const ISODAY = /\d{4}-\d\d-\d\d|\d\d?[./-]\d\d?[./-]\d{4}/;
  const seen = {};
  const rows = [];
  for (const f of files) {
    const mine = {};
    for (const r of f.rows) {
      const k = r.join('\u0001');
      if (seen[k] && ISODAY.test(k)) continue;
      mine[k] = 1;
      rows.push(r);
    }
    Object.keys(mine).forEach(k => { seen[k] = 1; });
  }
  const meta = { name: files[0]?.name || '', day: files[0]?.day || new Date().toISOString().slice(0, 10) };
  const reader = READERS[brokerName];
  if (!reader) return { error: 'unknown' };
  let book = reader(brokerName === 'DEGIRO' ? files.at(-1).rows : rows, meta);
  if (!book) {
    const specificKeys = Object.keys(READERS).filter(b => b !== brokerName && b !== 'Any Broker (Auto-Detect)');
    const other = specificKeys.find(b => READERS[b](rows, meta));
    if (other) {
      book = READERS[other](other === 'DEGIRO' ? files.at(-1).rows : rows, meta);
      if (book && (book.pos.length || book.cash.length)) {
        book.asof = files.at(-1).day || book.asof;
        return { broker: other, book, autoDetected: true };
      }
      return { error: 'other', other };
    }
    if (brokerName !== 'Any Broker (Auto-Detect)') {
      const universal = READERS['Any Broker (Auto-Detect)'](rows, meta);
      if (universal && (universal.pos.length || universal.cash.length)) {
        universal.asof = files.at(-1).day || universal.asof;
        return { broker: brokerName, book: universal, autoDetected: true };
      }
    }
    return { error: 'unknown' };
  }
  if (!book.pos.length && !book.cash.length) return { error: 'empty' };
  book.asof = files.at(-1).day || book.asof;
  return { broker: brokerName, book, autoDetected: false };
}

export async function parseBrokerFileBytes(list, brokerName) {
  const files = [];
  for (const item of list) {
    const b = item.bytes;
    if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44) return { error: 'pdf' };
    if (b[0] === 0xd0 && b[1] === 0xcf) return { error: 'xls' };
    if (b[0] === 0x50 && b[1] === 0x4b) {
      try {
        const sheets = await readXlsxSheets(b);
        const meta = { name: item.name, day: item.day };
        const matched = sheets.find(r => READERS[brokerName]?.(r, meta)) || sheets.find(r => Object.values(READERS).some(fn => fn(r, meta))) || sheets[0] || [];
        files.push({ name: item.name, day: item.day, rows: matched });
      } catch {
        return { error: 'unknown' };
      }
    } else {
      files.push({ name: item.name, day: item.day, rows: parseCsvText(decodeBytes(b)) });
    }
  }
  return parseBrokerRows(files, brokerName);
}

export function demoExternalBrokerBooks() {
  const today = new Date().toISOString().slice(0, 10);
  return [
    {
      broker: 'Revolut',
      importedAt: new Date().toISOString(),
      demo: true,
      book: {
        base: 'USD',
        asof: today,
        cash: [['USD', 420]],
        pos: [
          { s: 'NVDA', n: 'NVIDIA Corporation', u: 'USD', q: 14, c: 124.50, p: 141.83, d: '2026-08-14' },
          { s: 'AAPL', n: 'Apple Inc.', u: 'USD', q: 5, c: 318.20, p: 345.67, d: '2026-06-22' },
          { s: 'MSFT', n: 'Microsoft Corporation', u: 'USD', q: 4, c: 412.00, p: 438.20, d: '2026-07-03' },
        ],
      },
    },
    {
      broker: 'Nordnet',
      importedAt: new Date().toISOString(),
      demo: true,
      book: {
        base: 'USD',
        asof: today,
        cash: [['USD', 290]],
        pos: [
          { s: 'AMZN', n: 'Amazon.com, Inc.', u: 'USD', q: 6, c: 205.40, p: 224.90, d: '2026-09-10' },
          { s: 'SPY', n: 'SPDR S&P 500 ETF', u: 'USD', q: 3, c: 572.10, p: 598.40, d: '2026-05-19' },
        ],
      },
    },
  ];
}
