#!/usr/bin/env node
/**
 * Nortivo Engine Sync Bridge:
 *   1. Exports fresh .cache/hf/*.json into dist/market-edition/hedge-fund-data/<mod>/data.js
 *      (preserving last-good files whenever a source cache is missing or partial).
 *   2. Rebuilds KORVNT Hedge Fund Data + public pages + standalone preview + localized shells.
 *   3. Runs engine/check_nortivo_site.mjs so broken or misbranded builds never reach Netlify.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildKorvntHedgeFundData } from '../scripts/build-korvnt-hedge-fund-data.mjs';
import { buildPublicPages, buildStandalonePreview } from '../scripts/build-public-pages.mjs';
import { checkNortivoSite } from './check_nortivo_site.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = path.join(ROOT, 'dist');

function resolvePython() {
  if (process.env.PYTHON_BIN) return process.env.PYTHON_BIN;
  if (existsSync('/opt/homebrew/bin/python3.13')) return '/opt/homebrew/bin/python3.13';
  return 'python3';
}

export async function syncEngineToNortivo({ distDir = DIST, skipLocales = false } = {}) {
  const py = resolvePython();
  const raw = execFileSync(py, [path.join(ROOT, 'engine/fetchers/hf_export.py')], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60_000,
  }).trim();
  const hfExport = JSON.parse(raw);

  await buildKorvntHedgeFundData(distDir);
  await buildPublicPages(distDir);
  await buildStandalonePreview(distDir);

  if (!skipLocales) {
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-locales.mjs')], {
      cwd: ROOT,
      stdio: 'inherit',
      timeout: 60_000,
    });
  }

  const check = await checkNortivoSite({ distDir });
  if (!check.ok) {
    throw new Error(`Nortivo site check failed:\n- ${check.errors.join('\n- ')}`);
  }
  return { hfExport, check };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const skipLocales = process.argv.includes('--skip-locales');
  const out = await syncEngineToNortivo({ skipLocales });
  console.log(JSON.stringify(out, null, 2));
}
