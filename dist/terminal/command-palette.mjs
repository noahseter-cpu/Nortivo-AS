// Universal Cmd+K / '/' Command Palette ranking & grouping engine.
// Pure, deterministic, zero-network, zero inline style= attributes.

export const PALETTE_GROUP_ORDER = Object.freeze([
  'market',
  'crypto',
  'action',
  'view',
  'broker',
  'overlay',
  'theme',
]);

export function scorePaletteItem(item, rawQuery) {
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return item.defaultRank ?? 50;
  const title = String(item.title || '').toLowerCase();
  const sym = String(item.symbol || '').toLowerCase();
  const sub = String(item.subtitle || '').toLowerCase();
  const kw = String(item.keywords || '').toLowerCase();
  const tokens = q.split(/\s+/).filter(Boolean);
  const haystack = `${title} ${sym} ${sub} ${kw}`;
  if (!tokens.every(tok => haystack.includes(tok))) return -1;
  if (sym === q || title === q) return 0;
  if (sym.startsWith(q) || title.startsWith(q)) return 10;
  if (title.includes(q) || sym.includes(q)) return 25;
  if (sub.includes(q)) return 40;
  return 60;
}

export function filterAndRankPalette(items, rawQuery, limit = 28) {
  const q = String(rawQuery || '').trim();
  const scored = [];
  for (const item of items || []) {
    const score = scorePaletteItem(item, q);
    if (score < 0) continue;
    scored.push({ item, score });
  }
  scored.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    const ga = PALETTE_GROUP_ORDER.indexOf(a.item.group);
    const gb = PALETTE_GROUP_ORDER.indexOf(b.item.group);
    if (ga !== gb) return (ga < 0 ? 99 : ga) - (gb < 0 ? 99 : gb);
    return String(a.item.title || '').localeCompare(String(b.item.title || ''));
  });
  return scored.slice(0, limit).map(x => x.item);
}
