// Interactive Brokers Flex Web Service v3 XML parser (read-only live portfolio sync).
// Account numbers and personal names are never copied out of the statement.

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeText = s => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (m, d, h, n) =>
  d || h ? String.fromCodePoint(Math.min(0x10ffff, parseInt(d || h, d ? 10 : 16))) : ENT[n] ?? m);

function attrs(tag) {
  const o = {};
  for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) o[m[1]] = decodeText(m[2] ?? m[3]);
  return o;
}
const tags = (xml, name) => [...xml.matchAll(new RegExp(`<${name}(?=[\\s/>])[^>]*>`, 'g'))].map(m => attrs(m[0]));
const inner = (xml, name) => (xml.match(new RegExp(`<${name}>([^<]*)</${name}>`)) || [])[1] || '';
const num = s => {
  const v = parseFloat(String(s ?? '').replace(/,/g, ''));
  return Number.isFinite(v) ? v : null;
};

export function parseFlexDay(s) {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})(?!\d)/.exec(String(s ?? '').trim());
  return m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

const CODES = {
  1003: 'none', 1010: 'query', 1011: 'account', 1012: 'expired', 1013: 'ip',
  1014: 'query', 1015: 'token', 1016: 'account', 1017: 'busy', 1020: 'token',
};
export const flexProblemOf = code => CODES[code] || 'busy';

export function parseFlexAnswer(xml) {
  if (/<FlexQueryResponse[\s>]/.test(xml)) return null;
  const code = +inner(xml, 'ErrorCode');
  const ref = inner(xml, 'ReferenceCode');
  if (/^\d{1,20}$/.test(ref) && inner(xml, 'Status') === 'Success') return { ref };
  return { problem: code ? flexProblemOf(code) : 'busy', code: code || 0 };
}

export function parseFlexStatement(xml) {
  const parts = xml.match(/<FlexStatement\s[\s\S]*?<\/FlexStatement>/g) || [];
  if (!parts.length) return { problem: 'report', missing: ['Open Positions', 'Cash Report'] };
  const missing = new Set();
  const pos = new Map();
  let base = null;
  let asof = null;
  let cash = 0;

  for (const p of parts) {
    const head = attrs(p.slice(0, p.indexOf('>') + 1));
    const b = (tags(p, 'AccountInformation')[0] || {}).currency;
    if (!b) missing.add('Account Information: Currency');
    else if (base && b !== base) return { problem: 'bases' };
    else base = b;
    const d = parseFlexDay(head.toDate);
    if (!d) missing.add('Date Format: yyyyMMdd');
    else if (!asof || d < asof) asof = d;

    const cr = tags(p, 'CashReportCurrency');
    const sum = cr.find(r => r.currency === 'BASE_SUMMARY');
    const own = sum ? [sum] : cr.length && cr.every(r => r.currency === b) ? cr.slice(0, 1) : [];
    const c = own.length ? num(own[0].endingCash) : null;
    if (c === null) missing.add('Cash Report: Currency, Ending Cash, with base currency summary');
    else cash += c;

    if (!/<OpenPositions[\s/>]/.test(p)) {
      missing.add('Open Positions');
      continue;
    }
    const rows = tags(p, 'OpenPosition');
    const summary = new Set(rows.filter(r => r.levelOfDetail !== 'LOT').map(r => r.conid || r.symbol));
    for (const r of rows) {
      const id = r.conid || r.symbol;
      const lot = r.levelOfDetail === 'LOT';
      const opened = lot ? parseFlexDay(r.openDateTime) : null;
      if (!id) {
        missing.add('Open Positions: Symbol');
        continue;
      }
      let h = pos.get(id);
      if (!h) {
        pos.set(id, h = {
          symbol: r.symbol || '',
          name: r.description || r.symbol || '',
          exchange: r.listingExchange || '',
          assetClass: r.assetCategory || '',
          isin: r.isin || '',
          currency: r.currency || b || 'USD',
          quantity: 0,
          markPrice: num(r.markPrice),
          marketValue: 0,
          costBasis: 0,
          openedAt: null,
        });
      }
      if (opened && (!h.openedAt || opened < h.openedAt)) h.openedAt = opened;
      if (lot && summary.has(id)) continue;
      const q = num(r.position);
      const val = num(r.positionValue);
      const cost = num(r.costBasisMoney);
      const fx = num(r.fxRateToBase) ?? (r.currency && r.currency === b ? 1 : null);
      if (q === null || val === null || fx === null || !r.currency) {
        missing.add('Open Positions: Currency, FX Rate to Base, Quantity, Mark Price, Position Value');
        continue;
      }
      const gain = cost === null ? null : val - cost;
      const worth = r.assetCategory === 'FUT' ? 0 : r.assetCategory === 'CFD' ? gain ?? 0 : val;
      h.quantity += q;
      h.marketValue += worth * fx;
      h.costBasis = cost === null || h.costBasis === null || r.assetCategory === 'FUT' || r.assetCategory === 'CFD'
        ? null
        : h.costBasis + cost * fx;
    }
  }

  if (missing.size) return { problem: 'report', missing: [...missing] };
  const r2 = v => (v === null ? null : Math.round(v * 100) / 100);
  return {
    snap: {
      base: base || 'USD',
      asof,
      cash: r2(cash),
      positions: [...pos.values()].filter(h => h.quantity).map(h => ({
        ...h,
        marketValue: r2(h.marketValue),
        costBasis: r2(h.costBasis),
      })),
    },
  };
}
