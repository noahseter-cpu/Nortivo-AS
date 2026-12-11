export function stabilizeToolsMapHtml(html) {
  // Older lab and simulator bookmarks open a short page linking to the relevant category.
  if (html.includes('The Tools map')) {
    html = html.replace(/(<p class="lede">)([^<]+) is now part of (<a class="link"[^>]+>)the Tools map<\/a>\./g,
      '$1Browse $3$2</a> in Tools.')
      .replace(/content="([^"]+) is now part of the Tools map\."/g, 'content="Browse $1 in Tools."')
      .replaceAll('The Tools map', 'Tools');
  }
  const script = /<script src="([^"]*\/tools-map\.js)(?:\?[^"]*)?" defer><\/script>/;
  const source = html.match(script)?.[1];
  if (!source || html.includes('data-map-stage')) return html;
  return html.replace(script, '')
    .replace(/(<nav class="tools-map[^"]*")/, '$1 data-map-stage')
    .replace('</head>', `<link rel="stylesheet" href="/market-edition/assets/tools-map.css?v=nortivo-map-1"><script src="${source}?v=nortivo-map-1" defer blocking="render"></script></head>`);
}

function paintMapHalo(x, y, radius, opacity) {
  if (!halo) {
    halo = document.createElement('canvas');
    halo.width = halo.height = 64;
    const paint = halo.getContext('2d');
    const gradient = paint.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgb(255,255,255)');
    gradient.addColorStop(.25, 'rgba(' + Mt + ',.45)');
    gradient.addColorStop(1, 'rgba(' + gt + ',0)');
    paint.fillStyle = gradient;
    paint.fillRect(0, 0, 64, 64);
  }
  o.globalAlpha = Math.max(0, Math.min(1, opacity));
  o.drawImage(halo, x - radius, y - radius, radius * 2, radius * 2);
  o.globalAlpha = 1;
}

export function stabilizeToolsMapRenderer(source) {
  if (source.includes('function paintMapHalo(')) return source;
  const start = source.indexOf('function vt(t,e,r,a){');
  const end = source.indexOf('function Xt(', start);
  if (start < 0 || end < start) throw new Error('Review the tools map halo renderer.');
  const patches = [
    ['vt(', 'paintMapHalo('],
    ['Math.min(window.devicePixelRatio||1,2)*kt', 'Math.min(window.devicePixelRatio||1,2,Math.sqrt(3000000/Math.max(1,it*ot)))*kt'],
    ['y?(k=c.clientWidth/bt,c.style.height=Math.round(Et*k)+"px"):c.style.height=""', 'k=c.clientWidth/bt,c.hasAttribute("data-map-stage")||(c.style.height=y?Math.round(Et*k)+"px":"")'],
    ['var pt=0,It=!0;', 'var pt=0,It=!0,lastDraw=-Infinity,lastPointerMove=-Infinity;'],
    ['z=t,zt(t),!W&&It?pt=requestAnimationFrame(At):z=0', 'z=t,(W||m||t-lastPointerMove<120||t-lastDraw>=30)&&(lastDraw=t,zt(t)),!W&&It&&!document.hidden?pt=requestAnimationFrame(At):z=0'],
    ['function I(){pt||(z=0,pt=requestAnimationFrame(At))}', 'function I(){if(!It||document.hidden)return;lastDraw=-Infinity;pt||(z=0,pt=requestAnimationFrame(At))}'],
    ['window.addEventListener("resize",function(){Tt(),I()})', 'window.addEventListener("resize",function(){Tt(),I()}),document.addEventListener("visibilitychange",I)'],
    ['c.addEventListener("pointermove",function(t){', 'c.addEventListener("pointermove",function(t){lastPointerMove=performance.now();'],
  ];
  return patches.reduce((text, [before, after], index) => {
    if (!text.includes(before)) throw new Error('Review the tools map render setup.');
    return index === 0 ? text.replaceAll(before, after) : text.replace(before, after);
  }, source.slice(0, start) + 'var halo;\n' + paintMapHalo.toString() + '\n' + source.slice(end));
}
