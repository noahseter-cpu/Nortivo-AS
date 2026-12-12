import {writeMonitorReadings} from './korvnt-monitor.mjs';
import path from 'node:path';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getPlanCatalog } from '../netlify/product/plans.mjs';
import { investPage } from './public-pages/invest.mjs';
import { archivedLiveMarketsPage, archivedLiveMarketsController, LIVE_MARKETS_CONTROLLERS, liveMarketsPage } from './public-pages/live-markets.mjs';
import { securityPage, parentSecurityPage } from './public-pages/security.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const preview = path.join(root,'services/security-core/preview');
async function output(file, content) {
  await mkdir(path.dirname(file), {recursive:true});
  await writeFile(file, content, 'utf8');
}
export async function buildLiveMarketsPage(distDir = path.join(root,'dist')) {
  const archive = path.join(distDir,'market-edition');
  const desk = path.join(distDir,'live-markets');
  const original = await readFile(path.join(archive,'live-markets/index.html'),'utf8');
  await mkdir(desk,{recursive:true});
  await Promise.all([
    output(path.join(desk,'index.html'),archivedLiveMarketsPage(original)),
    copyFile(path.join(root,'scripts/korvnt-live-markets.css'),path.join(desk,'shell.css')),
    ...LIVE_MARKETS_CONTROLLERS.map(async name => {
      const source = await readFile(path.join(archive,'assets',name+'.js'),'utf8');
      await output(path.join(desk,name+'.js'),archivedLiveMarketsController(name,source));
    }),
  ]);
}
export async function buildPublicPages(distDir = path.join(root,'dist')) {
  const readings = distDir === path.join(root,'dist') ? writeMonitorReadings() : undefined;
  await buildLiveMarketsPage(distDir);
  const catalog = getPlanCatalog();
  for (const lang of ['en','nb']) {
    await output(path.join(distDir,'invest',lang,'live-markets/index.html'),liveMarketsPage(lang));
    for (const page of ['home','bot','engine','support','request','research']) {
      const route = page === 'home' ? '' : ['support','request','research'].includes(page) ? page : path.join('systems',page);
      const html = investPage(lang,page,catalog);
      await output(path.join(distDir,'invest',lang,route,'index.html'), html);
      if (lang === 'en' && page === 'home') await output(path.join(distDir,'invest/index.html'), html);
    }
    const html = securityPage(lang,false,readings), parent=parentSecurityPage(lang);
    await output(path.join(distDir,'korvnt',lang,'index.html'),html);
    await output(path.join(distDir,lang,'security/index.html'), parent);
    if (lang === 'en') {
      await output(path.join(distDir,'security/index.html'), parent);
      await output(path.join(distDir,'korvnt/index.html'),html);
    }
  }
  const target = path.join(distDir,'assets/security-core');
  await mkdir(target,{recursive:true});
  for (const file of ['styles.css','type.css','preview.js','regions.js','ridge.webp','ridge-1500.webp','ridge-2400.webp','ridge-3300.webp','distance.webp','crosswind.webp','enquiry.js','core-symbol.svg','korvnt-signal.webp']) {
    await copyFile(path.join(preview,file),path.join(target,file));
  }
}
// Keep the isolated KORVNT reference server self-contained, with the same
// reviewed text, report builder and navigation as the dedicated website.
export async function buildStandalonePreview(distDir = path.join(root,'dist')) {
  const readings = distDir === path.join(root,'dist') ? writeMonitorReadings() : undefined;
  for (const file of ['space.webp', 'space-stars-far.webp']) {
    await copyFile(path.join(distDir, 'market-edition/assets', file), path.join(preview, file));
  }
  for (const [name,lang] of [['index','en'],['security','en'],['report','en'],['security-nb','nb']]) {
    const html = securityPage(lang,true,readings);
    await output(path.join(preview,name+'.html'),name==='report'?html.replace('<body class="ks-site"','<body data-open-report class="ks-site"'):html);
  }
  await copyFile(path.join(distDir,'assets/brand/nortivo-approved.png'),path.join(preview,'nortivo-approved.png'));
  await copyFile(path.join(distDir,'assets/brand/korvnt-aperture.png'),path.join(preview,'korvnt-aperture.png'));
  await copyFile(path.join(distDir,'assets/security-core/terminal-showcase.jpg'),path.join(preview,'terminal-showcase.jpg'));
  for(const file of ['aperture-1586.jpg','aperture-960.jpg','enquiry-process.png','enquiry-process-768.png']) {
    await copyFile(path.join(distDir,'assets/security-core',file),path.join(preview,file));
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await buildPublicPages();
  await buildStandalonePreview();
  console.log('Built bilingual Invest and KORVNT public pages and the local KORVNT reference.');
}
