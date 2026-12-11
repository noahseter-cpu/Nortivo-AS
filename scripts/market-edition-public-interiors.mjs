// Keep Andra's navigation and interactive tools; give long documents and workspaces their own reading surfaces.
const workspaces = new Set(['application-tracker', 'cv-builder', 'division-test', 'firms', 'interview-prep', 'interview-simulator', 'recruiting-calendar']);
const documents = new Set(['legal', 'privacy', 'methodology', 'sources']);
const style = '<link rel="stylesheet" href="/assets/field/edition-interiors.css" media="screen">';

export function presentPublicInterior(html, path) {
  const [route] = path.split('/');
  const topic = path.startsWith('break-into-wall-street/technicals/');
  const group = documents.has(route) ? 'document' : workspaces.has(route) || topic ? 'workspace'
    : route === '404.html' ? 'recovery' : '';
  if (!group || html.includes(style)) return html;

  let output = html.replace('</head>', style + '\n</head>')
    .replace('<main id="main" class="page', '<main id="main" class="page edition-' + group);
  if (group === 'recovery') {
    return output.replace('<h1 class="page__title">', '<p class="edition-status">404</p><h1 class="page__title">')
      .replace('2,100 listed companies', 'Company profiles and financials');
  }
  const parent = group === 'document'
    ? ['/', 'Nortivo'] : ['/careers/', 'Careers'];
  if (!topic && route !== 'cv-builder') {
    output = output.replace(/(<main id="main"[^>]*>\s*<div class="wrap">)/,
      (_, opening) => opening + '\n    <a class="edition-up" href="' + parent[0] + '">' + parent[1] + '</a>');
  }
  if (route === 'methodology') {
    const sections = [...output.matchAll(/<h2 id="(m-[a-z-]+)">([^<]+)<\/h2>/g)];
    if (sections.length) {
      const links = sections.map(([, id, label]) => '<li><a href="#' + id + '">' + label + '</a></li>').join('');
      output = output.replace('<div class="page__body method">', '<div class="page__body method"><nav class="edition-index" aria-label="On this page"><details><summary>On this page <span>' + sections.length + ' sections</span></summary><ol>' + links + '</ol></details></nav>');
    }
    output = output.replace("Nortivo' reading", "Nortivo’s reading");
  }
  return output;
}
