import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadReport, renderReportValues, syncDedicatedReports } from '../scripts/report-presentation.mjs';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const report = await loadReport(dist);
const documents = [
  { route: 'report-2026/index.html', locale: 'en' },
  { route: 'en/report-2026/index.html', locale: 'en' },
  { route: 'nb/report-2026/index.html', locale: 'nb' },
];

function reportBody(html) {
  const match = html.match(/<main\b[^>]*\bid="report-content"[^>]*>([\s\S]*?)<\/main>/);
  assert.ok(match, 'the report keeps its accessible main target');
  return match[1];
}

test('dedicated report synchronization adds the shared shell once without changing the report body', async t => {
  assert.ok(report, 'the retained report source is available');
  const temporaryDist = await mkdtemp(path.join(os.tmpdir(), 'nortivo-report-shell-'));
  t.after(async () => {
    const relative = path.relative(os.tmpdir(), temporaryDist);
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
    assert.ok(path.basename(temporaryDist).startsWith('nortivo-report-shell-'));
    await rm(temporaryDist, { recursive: true, force: true });
  });

  const originals = new Map();
  for (const { route, locale } of documents) {
    const html = await readFile(path.join(dist, route), 'utf8');
    originals.set(route, renderReportValues(html, report.summary, report.rows, locale));
    await mkdir(path.dirname(path.join(temporaryDist, route)), { recursive: true });
    await writeFile(path.join(temporaryDist, route), html);
  }

  await syncDedicatedReports(temporaryDist, report);
  const firstPass = new Map();
  for (const { route, locale } of documents) {
    const html = await readFile(path.join(temporaryDist, route), 'utf8');
    firstPass.set(route, html);
    assert.equal((html.match(/\bcompany-site-header\b/g) || []).length, 1, `${route}: one common header`);
    assert.equal((html.match(/\bcompany-site-footer\b/g) || []).length, 1, `${route}: one common footer`);
    assert.equal((html.match(/\bid="report-content"/g) || []).length, 1, `${route}: one skip target`);
    assert.ok(html.includes('href="#report-content"'), `${route}: the skip link remains connected`);
    assert.equal(reportBody(html), reportBody(originals.get(route)), `${route}: body, charts, links and inline report footer stay unchanged`);
    assert.ok(html.indexOf('company-site-footer') > html.indexOf('</main>'), `${route}: common footer follows the report`);

    const header = html.match(/<header\b[^>]*class="[^"]*\bcompany-site-header\b[^"]*"[^>]*>([\s\S]*?)<\/header>/)?.[1];
    assert.ok(header, `${route}: shared header exists`);
    for (const language of ['en', 'nb']) {
      assert.ok(header.includes(`href="/${language}/report-2026/" lang="${language}" hreflang="${language}"`), `${route}: direct ${language} report switch`);
    }
    assert.ok(header.includes(`href="https://invest.nortivo.no/${locale}/terminal/"`), `${route}: matching terminal route`);
    assert.ok(header.includes(`href="/${locale}/contact/"`), `${route}: matching contact route`);

    const embeddedCopy = [...html.matchAll(/<script type="application\/json" id="company-page-copy">([^<]+)<\/script>/g)];
    assert.equal(embeddedCopy.length, 1, `${route}: shared navigation copy ships with the document once`);
    const translations = JSON.parse(embeddedCopy[0][1]);
    assert.equal(translations.en['publicMaster.shellContact'], 'Contact');
    assert.equal(translations.nb['publicMaster.shellContact'], 'Kontakt');

    for (const asset of ['/report-2026/explorer.js', '/report-2026/report.css', '/assets/field/company-shell.css', '/assets/site.js', '/assets/brand/company.js']) {
      assert.equal(html.split(`"${asset}"`).length - 1, 1, `${route}: ${asset} is included exactly once`);
    }
    for (const source of ['annual-report-2026-ytd.pdf', 'summary.json', 'equity-series.json']) {
      assert.ok(html.includes(`/report-2026/${source}`), `${route}: source ${source} remains linked`);
    }
    for (const target of ['report-summary', 'report-equity', 'report-monthly', 'report-risk', 'methodology', 'daily-values']) {
      assert.ok(html.includes(`id="${target}"`), `${route}: ${target} remains reachable`);
    }
  }

  await syncDedicatedReports(temporaryDist, report);
  for (const { route } of documents) {
    assert.equal(await readFile(path.join(temporaryDist, route), 'utf8'), firstPass.get(route), `${route}: repeated synchronization is byte-identical`);
  }
});
