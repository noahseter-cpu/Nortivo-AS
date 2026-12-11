import { parse } from 'parse5';

const subjectRules = [
  { id: 'business', label: 'Business', headings: /^(?:Item 1[. :]+business|business overview|description of business)/i, matches: /\b(?:business segments?|customers?|competition|products?|services?|markets?)\b/gi },
  { id: 'risk', label: 'Risk factors', headings: /^(?:Item 1A[. :]+|risk factors\b)/i, matches: /\b(?:risk|uncertainty|could adversely|may adversely|exposure|volatility|disruptions?)\b/gi },
  { id: 'financials', label: 'Financial results', headings: /^(?:Item 7[. :]+|Item 8[. :]+|management.s discussion|results of operations|consolidated financial statements)/i, matches: /\b(?:revenue|net income|operating income|gross margin|cash flow|capital spending|expenses)\b/gi },
  { id: 'operations', label: 'Operations', headings: /^(?:manufacturing|supply chain|operating segments|operations)\b/i, matches: /\b(?:manufacturing|suppliers?|supply chain|inventory|capacity|production|operating segments?)\b/gi },
  { id: 'capital', label: 'Capital and liquidity', headings: /^(?:liquidity|capital resources|share repurchases|financing activities)\b/i, matches: /\b(?:liquidity|capital resources|cash equivalents|credit facility|debt|share repurchases|dividends)\b/gi },
  { id: 'governance', label: 'Governance', headings: /^(?:Item 10[. :]+|Item 11[. :]+|board of directors|corporate governance|executive compensation)/i, matches: /\b(?:board of directors|governance|audit committee|executive compensation|related party|shareholders?)\b/gi },
];

const ignoredTags = new Set([
  'head', 'script', 'style', 'noscript', 'template', 'iframe', 'object', 'embed', 'svg',
  'form', 'button', 'textarea', 'select', 'canvas', 'video', 'audio', 'ix:hidden', 'ix:header',
]);
const blockTags = new Set(['div', 'p', 'li', 'td', 'th', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'section', 'article']);
const scopeHeading = /^item\s+(?:[1-9]\d?[A-C]?)\b/i;
const maxBlocks = 35_000;
const nearbyTextLimit = 1_200;
const hiddenStyle = /(?:^|;)\s*(?:display\s*:\s*none|(?:content-)?visibility\s*:\s*(?:hidden|collapse)|opacity\s*:\s*0(?:\.0+)?)(?:\s*!important)?\s*(?:;|$)/i;
const validAnchor = /^[\w.:-]{1,130}$/;

function ignored(node) {
  return ignoredTags.has(node.tagName) || node.attrs?.some(({ name, value }) =>
    name === 'hidden' || (name === 'aria-hidden' && value.trim().toLowerCase() === 'true') ||
    (name === 'style' && hiddenStyle.test(value)));
}

function extractText(node, depth) {
  if (depth > 120 || ignored(node)) return '';
  if (node.nodeName === '#text') return node.value;
  if (node.tagName === 'br') return ' ';
  return (node.childNodes || []).map(child => extractText(child, depth + 1)).join('');
}

function visibleBlocks(document) {
  const blocks = [];
  let precedingAnchor = null;
  function walk(node, depth, anchor) {
    if (depth > 120 || blocks.length >= maxBlocks || ignored(node)) return false;
    const id = node.attrs?.find(attribute => attribute.name === 'id' || (node.tagName === 'a' && attribute.name === 'name'))?.value;
    const sourceAnchor = id && validAnchor.test(id) ? id : anchor;
    // EDGAR often inserts an empty named element immediately before a section.
    if (id && validAnchor.test(id) && ['div', 'a', 'span'].includes(node.tagName) &&
        (node.childNodes || []).every(child => child.nodeName === '#text' && !child.value.trim())) {
      precedingAnchor = id;
    }
    let hasTextBlock = false;
    for (const child of node.childNodes || []) {
      if (walk(child, depth + 1, sourceAnchor)) hasTextBlock = true;
    }
    if (hasTextBlock || !blockTags.has(node.tagName) || blocks.length >= maxBlocks) return hasTextBlock;
    const text = extractText(node, depth).replace(/\s+/g, ' ').trim();
    if (!text || text.length > 6_000) return false;
    const child = node.childNodes?.find(item => item.tagName);
    const styledHeading = child && text.length <= 130 && !/[.!?]$/.test(text) &&
      (node.childNodes || []).every(item => item === child || (item.nodeName === '#text' && !item.value.trim())) &&
      (['b', 'strong'].includes(child.tagName) || child.attrs?.some(attr =>
        attr.name === 'style' && /font-weight\s*:\s*(?:bold|[7-9]00)\b/i.test(attr.value)));
    const type = /^h[1-6]$/.test(node.tagName) || styledHeading ? 'heading' : 'paragraph';
    blocks.push({ text, type, anchor: sourceAnchor || precedingAnchor });
    return true;
  }
  walk(document, 0, null);
  return blocks;
}

function shortExcerpt(text, matches) {
  const sentences = text.split(/(?<=[.!?])\s+(?=\p{Lu})/u);
  const sentence = sentences.find(value => [...value.matchAll(matches)].length > 0 && value.length >= 45) || text;
  const words = sentence.split(' ');
  const complete = words.length <= 24;
  return { text: words.slice(0, 24).join(' '), complete };
}

function nearbyBlocks(blocks, sourceId) {
  const ids = [sourceId];
  for (const direction of [-1, 1]) {
    for (let step = 1; step <= 3; step++) {
      const id = sourceId + direction * step;
      const block = blocks[id];
      if (!block) break;
      if (block.type === 'heading') {
        if (direction < 0 && block.text.length <= 130) ids.push(id);
        break;
      }
      if (block.text.length < 40) continue;
      if (block.text.length <= nearbyTextLimit) ids.push(id);
      break;
    }
  }
  return ids.sort((a, b) => a - b);
}

export function scanFiling(html) {
  const blocks = visibleBlocks(parse(html, { scriptingEnabled: false }));
  let heading = null;
  let wordCount = 0;
  const bestBySubject = new Map(subjectRules.map(rule => [rule.id, []]));
  for (const [blockId, block] of blocks.entries()) {
    wordCount += block.text.split(' ').length;
    const matchingHeading = block.text.length <= 130 && subjectRules.find(rule => rule.headings.test(block.text));
    if (matchingHeading || (block.text.length <= 130 && scopeHeading.test(block.text))) {
      block.type = 'heading';
      heading = matchingHeading ? { subject: matchingHeading.id, text: block.text, anchor: block.anchor } : null;
      continue;
    }
    if (block.text.length < 75 || block.text.length > 3_500 || !/[.!?]/.test(block.text) ||
        /^(?:table of contents|index to financial statements|forward-looking statements)/i.test(block.text)) continue;
    for (const rule of subjectRules) {
      const hits = [...block.text.matchAll(rule.matches)];
      if (!hits.length) continue;
      const fromHeading = heading?.subject === rule.id;
      const score = Math.min(hits.length, 4) + (fromHeading ? 5 : 0);
      if (score < 2) continue;
      const excerpt = shortExcerpt(block.text, rule.matches);
      const candidates = bestBySubject.get(rule.id);
      if (candidates.some(item => item.text === excerpt.text) ||
          (candidates.length >= 3 && score <= candidates.at(-1).score)) continue;
      candidates.push({
        subject: rule.id, label: rule.label, score, sourceBlockId: blockId, ...excerpt,
        section: fromHeading ? heading.text : null, anchor: block.anchor || (fromHeading ? heading.anchor : null),
      });
      candidates.sort((a, b) => b.score - a.score);
      candidates.length = Math.min(3, candidates.length);
    }
  }
  const seen = new Set();
  const excerpts = subjectRules.flatMap(rule => {
    const chosen = bestBySubject.get(rule.id).find(candidate => !seen.has(candidate.text));
    if (!chosen) return [];
    seen.add(chosen.text);
    const { score, ...item } = chosen;
    return [{ ...item, contextBlockIds: nearbyBlocks(blocks, item.sourceBlockId) }];
  });
  const blockIds = [...new Set(excerpts.flatMap(excerpt => excerpt.contextBlockIds))].sort((a, b) => a - b);
  const sourceBlocks = blockIds.map(id => ({ id, ...blocks[id] }));
  return { wordCount, blockCount: blocks.length, excerpts, sourceBlocks };
}
