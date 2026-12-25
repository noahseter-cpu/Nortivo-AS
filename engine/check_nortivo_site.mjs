#!/usr/bin/env node
/**
 * Nortivo site content integrity gate (adapted from tools/check_site.py).
 * Fails the deploy if critical pages, Hedge Fund Data datasets, or Nortivo brand
 * invariants are broken so Netlify keeps its last good deployment.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = path.join(ROOT, 'dist');
const EDITION = path.join(DIST, 'market-edition');

const REQUIRED_PAGES = [
  'index.html',
  'en/terminal/index.html',
  'nb/terminal/index.html',
  'invest/index.html',
  'korvnt/index.html',
  'hedge-fund-data/index.html',
  'market-edition/index.html',
  'market-edition/dashboards/index.html',
  'market-edition/calendar/index.html',
  'market-edition/reports/index.html',
  'market-edition/methodology/index.html',
  'market-edition/fx/index.html',
  'market-edition/crypto/index.html',
  'market-edition/crypto/fear-greed/index.html',
  'market-edition/crypto/liquidations/index.html',
  'market-edition/portfolio-monitor/index.html',
  'market-edition/research/index.html',
  'market-edition/fed-rates/index.html',
  'market-edition/world/index.html',
  'market-edition/recession-watch/index.html',
  'market-edition/central-banks/index.html',
];

const HF_MODULES = ['ships', 'jets', 'orbit', 'attention', 'predictions', 'positioning', 'insiders', 'power'];
const FORBIDDEN_PATTERNS = [
  { label: 'Andra Markets brand string', re: /\bAndra Markets\b/i },
  { label: 'Andra production domain', re: /andramarkets\.com/i },
  { label: 'Cloudflare worker URL', re: /andra-(?:profile-api|cascades)\.[^"'\s]+\.workers\.dev/i },
  { label: 'Cloudflare insights beacon', re: /static\.cloudflareinsights\.com/i },
];

export async function checkNortivoSite({ distDir = DIST } = {}) {
  const errors = [];
  const editionDir = path.join(distDir, 'market-edition');

  // 1. Required pages exist and are non-trivial HTML
  for (const rel of REQUIRED_PAGES) {
    const full = path.join(distDir, rel);
    try {
      const st = await stat(full);
      if (st.size < 400) errors.push(`Page unexpectedly small (${st.size}B): ${rel}`);
      const html = await readFile(full, 'utf8');
      if (!/<html\b/i.test(html) || !/<\/html>/i.test(html)) errors.push(`Truncated HTML: ${rel}`);
      for (const { label, re } of FORBIDDEN_PATTERNS) {
        if (re.test(html)) errors.push(`Forbidden ${label} found in ${rel}`);
      }
    } catch {
      errors.push(`Missing required page: ${rel}`);
    }
  }

  // 2. Forbidden Andra brand assets must not exist anywhere in dist/market-edition
  for (const forbidden of [
    'andra-horse.png',
    'assets/andra-horse.png',
    'assets/andra-mark-dark.png',
    'assets/andra-mark-light.png',
  ]) {
    try {
      await stat(path.join(editionDir, forbidden));
      errors.push(`Forbidden brand file exists: dist/market-edition/${forbidden}`);
    } catch { /* expected absent */ }
  }

  // 3. All 8 Hedge Fund Data modules must have valid window.HFDATA payloads
  for (const mod of HF_MODULES) {
    const file = path.join(editionDir, 'hedge-fund-data', mod, 'data.js');
    try {
      const text = await readFile(file, 'utf8');
      if (!text.startsWith('window.HFDATA=')) errors.push(`Malformed HF data.js: ${mod}`);
      if (text.length < 200) errors.push(`Unexpectedly empty HF data.js: ${mod}`);
    } catch {
      errors.push(`Missing HF dataset: dist/market-edition/hedge-fund-data/${mod}/data.js`);
    }
  }

  // 4. Research Library PDFs present
  try {
    const pdfs = (await readdir(path.join(editionDir, 'research', 'pdf'))).filter(f => f.endsWith('.pdf'));
    if (pdfs.length < 50) errors.push(`Research Library PDF count too low (${pdfs.length})`);
  } catch {
    errors.push('Missing Research Library pdf directory');
  }

  return { ok: errors.length === 0, checkedPages: REQUIRED_PAGES.length, hfModules: HF_MODULES.length, errors };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = await checkNortivoSite();
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exit(1);
}
