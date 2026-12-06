import { readFile } from 'node:fs/promises';
import path from 'node:path';

const stylesheet = /<link rel="stylesheet" href="(\/assets\/[^"]+)"\s*\/?>/g;
const dictionaryLine = /^  const dictionaries = (\{.*\});$/m;
const siteScript = 'src="/assets/site.js"';
const styleUrl = '/assets/support-page.css';
const scriptUrl = '/assets/support-site.js';

export async function prepareSupportPageAssets(distDir, html) {
  const readAsset = filename => readFile(path.join(distDir, filename.slice(1)), 'utf8');
  const styles = [...html.matchAll(stylesheet)].map(match => match[1]);
  const [script, typography, ...sources] = await Promise.all([
    readAsset('/assets/site.js'),
    readAsset('/assets/market-edition-type.css'),
    ...styles.map(readAsset),
  ]);
  const bundledCSS = sources.map(source => source.replace(
    /@import url\(['"]\/assets\/market-edition-type\.css['"]\);/g, typography,
  )).join('\n');
  const keys = new Set([...html.matchAll(/\bdata-i18n(?:-[a-z-]+)?="([^"]+)"/g)].map(match => match[1]));
  keys.add('nav.close');
  keys.add('meta.support.title');
  keys.add('meta.support.description');
  const fullCopy = JSON.parse(script.match(dictionaryLine)[1]);
  const supportCopy = Object.fromEntries(Object.entries(fullCopy).map(([locale, entries]) => [
    locale, Object.fromEntries(Object.entries(entries).filter(([key]) => keys.has(key))),
  ]));
  const supportScript = script.replace(dictionaryLine, () => `  const dictionaries = ${JSON.stringify(supportCopy)};`);
  return {
    files: [
      { path: path.join(distDir, styleUrl.slice(1)), html: bundledCSS },
      { path: path.join(distDir, scriptUrl.slice(1)), html: supportScript },
    ],
    render(document) {
      let linked = false;
      return document.replace(stylesheet, () => {
        if (linked) return '';
        linked = true;
        return `<link rel="stylesheet" href="${styleUrl}" />`;
      })
        .replace(siteScript, `src="${scriptUrl}"`)
        .replace('<script defer src="/assets/nortivo-engineered.js"></script>', '')
        .replace(/^[ \t]+$/gm, '');
    },
  };
}
