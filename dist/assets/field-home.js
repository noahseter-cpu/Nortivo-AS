(() => {
  const story = document.querySelector('[data-field-story]');
  const canvas = story?.querySelector('#field-scene');
  const stars = story?.querySelector('#field-stars');
  if (!(canvas instanceof HTMLCanvasElement) || !(stars instanceof HTMLCanvasElement)) return;
  const ink = canvas.getContext('2d');
  const sky = stars.getContext('2d');
  const chapters = [...story.querySelectorAll('[data-field-scene]')];
  const rail = [...story.querySelectorAll('.field-rail a')];
  if (!ink || !sky || chapters.length < 2) return;

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
  const button = story.querySelector('[data-field-motion]');
  const cloud = story.querySelector('.field-cloud');
  const farStars = story.querySelector('.field-stars-far');
  const nearStars = story.querySelector('.field-stars-near');
  const vertices = document.querySelector('.field-report-summary .v2-equity-line')
    ?.getAttribute('points')?.trim().split(/\s+/) || [];
  const series = vertices.map(point => Number(point.split(',')[1])).filter(Number.isFinite);
  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min;
  const values = span > 0 ? series.map(value => (value - min) / span - .5) : [];
  const tau = 2 * Math.PI;
  const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
  const mix = (start, end, weight) => start + (end - start) * weight;
  const smooth = x => x * x * (3 - 2 * x);
  const noise = seed => {
    const wave = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return wave - Math.floor(wave);
  };
  const tone = [
    [228, 226, 255],
    [197, 181, 255],
    [218, 196, 255],
    [176, 216, 230],
  ];
  const bands = 12;
  const desktop = 1830;
  const mobile = 930;
  const golden = (1 + Math.sqrt(5)) / 2;
  const nodes = [-1, 1].flatMap(a => [-1, 1].flatMap(b => [
    [0, a, b * golden], [a, b * golden, 0], [a * golden, 0, b],
  ]));
  const edges = nodes.flatMap((a, index) => nodes.slice(index + 1)
    .filter(b => Math.abs(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) - 2) < .01)
    .map(b => [a, b]));
  const connection = navigator.connection;
  let width = 0;
  let height = 0;
  let pixelRatio = 1;
  let centers = [];
  let scenes = [];
  let palette = [];
  let sparks = [];
  let rim;
  let flare;
  let active = -1;
  let phase = null;
  let goal = 0;
  let frame = 0;
  let pointerX = 0;
  let pointerY = 0;
  let parallaxX = 0;
  let parallaxY = 0;
  let playing = !calm.matches && !connection?.saveData;
  let revealHorizon = playing && !window.location?.hash;
  let inView = true;
  let needsLayout = true;
  let needsScroll = true;
  let lastTime = 0;
  let lastPaint = -Infinity;
  let clock = 0;
  let skyScroll = 0;

  function horizon(index, count, narrow) {
    const x = index / (count - 1);
    const offset = x - .5;
    const depth = noise(index + 22) ** 3;
    const flare = Math.exp(-(((x - .51) * 5) ** 2));
    const rise = narrow ? .66 : .65;
    return [
      x * 1.18 - .09,
      rise + offset * offset * 1.34 + depth * (.08 + .17 * Math.abs(offset))
        + (noise(index + 9) - .5) * .005,
      clamp(.32 + flare * .61 - depth * .52, .12, .96),
      depth < .065 && index % 6 === 0 ? 1.65 : .9,
    ];
  }

  function network(index, count, narrow) {
    const track = index * edges.length / count;
    const edge = Math.floor(track);
    const [start, end] = edges[edge];
    const along = track - edge;
    const [x, y, z] = start.map((coordinate, axis) => mix(coordinate, end[axis], along));
    const radius = (narrow ? Math.min(width * .39, height * .25) : Math.min(width * .191, height * .355));
    const scale = radius / Math.hypot(x, y, z);
    const isNode = along < edges.length / count;
    return [
      (narrow ? .51 : .69) + x * scale / width,
      (narrow ? .35 : .50) + y * scale / height,
      isNode ? 1 : .2 + noise(index + 14) * .59,
      isNode ? 2.5 : 1.1,
      z * scale / width,
    ];
  }

  function system(index, count, narrow) {
    const layer = index * 15 / count;
    const column = Math.floor(layer);
    const tier = Math.floor(column / 5);
    const ring = column % 5;
    const angle = (layer - column) * tau;
    const distance = .145 + ring * .028;
    const x = Math.cos(angle) * distance;
    const y = Math.sin(angle) * distance;
    const centerX = narrow ? .49 : .27;
    const centerY = narrow ? .31 : .39;
    return [
      centerX + x * (narrow ? 1.5 : 1),
      centerY + y * (narrow ? .73 : .95) + tier * .115,
      .2 + noise(index + 61) * .58,
      index % 13 === 0 ? 1.8 : .8,
    ];
  }

  function equity(index, count, narrow) {
    const step = index / (count - 1);
    const depth = index % 9;
    const location = step * Math.max(0, values.length - 1);
    const start = Math.floor(location);
    const value = values.length ? mix(values[start], values[Math.min(start + 1, values.length - 1)], location - start) : 0;
    return [
      (narrow ? .12 : .44) + step * (narrow ? .8 : .5) - depth * .015,
      (narrow ? .34 : .45) + value * .28 + depth * .031,
      clamp(.95 - depth * .085 + noise(index + 47) * .12),
      depth === 0 ? 1.6 : .95,
    ];
  }

  function measure() {
    needsLayout = false;
    const rectangle = canvas.getBoundingClientRect();
    centers = chapters.map(chapter => {
      const bounds = chapter.getBoundingClientRect();
      return window.scrollY + bounds.top + bounds.height * .48;
    });
    const nextWidth = Math.round(rectangle.width);
    const nextHeight = Math.round(rectangle.height);
    const ratio = Math.min(window.devicePixelRatio || 1, 1.6);
    if (!nextWidth || !nextHeight || (nextWidth === width && nextHeight === height && ratio === pixelRatio)) return;
    width = nextWidth;
    height = nextHeight;
    pixelRatio = ratio;
    for (const layer of [canvas, stars]) {
      layer.width = Math.round(width * ratio);
      layer.height = Math.round(height * ratio);
    }
    ink.setTransform(ratio, 0, 0, ratio, 0, 0);
    sky.setTransform(ratio, 0, 0, ratio, 0, 0);
    const narrow = width < 761;
    const count = narrow ? mobile : desktop;
    const shapes = { horizon, network, system, equity };
    scenes = chapters.map(chapter => Array.from({length: count}, (_, index) => shapes[chapter.dataset.fieldScene](index, count, narrow)));
    palette = tone.map((rgb, scene) => Array.from({length: bands}, (_, step) => {
      const next = tone[Math.min(scene + 1, tone.length - 1)];
      const color = rgb.map((channel, index) => Math.round(mix(channel, next[index], step / (bands - 1))));
      return Array.from({length: bands}, (_, alpha) => 'rgba(' + color.join(',') + ',' + (alpha + 1) / bands + ')');
    }));
    const y = height * (narrow ? .66 : .65);
    rim = ink.createLinearGradient(0, 0, width, 0);
    rim.addColorStop(0, '#9cb6ff00');
    rim.addColorStop(.23, '#b5c4ff81');
    rim.addColorStop(.51, '#f7f4ff');
    rim.addColorStop(.8, '#b5c4ff81');
    rim.addColorStop(1, '#9cb6ff00');
    flare = ink.createRadialGradient(width * .51, y, 1, width * .51, y, Math.min(width, height) * .28);
    flare.addColorStop(0, '#eee7ffe3');
    flare.addColorStop(.12, '#d2c7ff90');
    flare.addColorStop(.45, '#8a95e63c');
    flare.addColorStop(1, '#8a95e600');
    sparks = Array.from({length: narrow ? 86 : 210}, (_, index) => {
      const seed = index * 7 + 90;
      return {
        x: noise(seed) * width,
        y: noise(seed + 1) * height,
        speed: 3 + noise(seed + 2) * 13,
        phase: noise(seed + 3) * tau,
        alpha: .19 + noise(seed + 4) * .54,
        size: .7 + noise(seed + 5) * 1.12,
      };
    });
  }

  function updateChapter() {
    needsScroll = false;
    const center = window.scrollY + height * .49;
    let current = 0;
    while (current < centers.length - 1 && center > centers[current + 1]) current++;
    const distance = centers[current + 1] - centers[current];
    goal = current + (distance > 0 ? smooth(clamp((center - centers[current]) / distance)) : 0);
    const nearest = Math.round(goal);
    if (nearest === active) return;
    active = nearest;
    story.dataset.activeScene = chapters[active].dataset.fieldScene;
    rail.forEach((link, index) => {
      if (index === active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  }

  function draw(position, time, opening) {
    sky.clearRect(0, 0, width, height);
    sky.fillStyle = '#f3eaff';
    for (const spark of sparks) {
      const x = ((spark.x - time * spark.speed + parallaxX * 24) % width + width) % width;
      const y = spark.y + Math.sin(time * .43 + spark.phase) * 9 + parallaxY * 16;
      sky.globalAlpha = spark.alpha * (.76 + .24 * Math.sin(time * .8 + spark.phase));
      sky.fillRect(x, y, spark.size, spark.size);
    }
    sky.globalAlpha = 1;

    ink.clearRect(0, 0, width, height);
    const narrow = width < 761;
    if (position < 1) {
      const horizonAlpha = (1 - smooth(position)) * opening;
      ink.globalAlpha = horizonAlpha * (.9 + .1 * Math.cos(time * .43));
      ink.fillStyle = flare;
      ink.fillRect(0, 0, width, height);
      ink.strokeStyle = rim;
      ink.lineWidth = 1.25;
      ink.beginPath();
      for (let index = 0; index <= 60; index++) {
        const x = .5 + (index / 60 - .5) * opening;
        const offset = (x + .09) / 1.18 - .5;
        const y = (narrow ? .66 : .65) + offset * offset * 1.34;
        if (index === 0) ink.moveTo(x * width, y * height);
        else ink.lineTo(x * width, y * height);
      }
      ink.globalAlpha = horizonAlpha * .18;
      ink.lineWidth = 5;
      ink.stroke();
      ink.globalAlpha = horizonAlpha;
      ink.lineWidth = 1.25;
      ink.stroke();
      ink.globalAlpha = 1;
    }
    const first = Math.floor(position);
    const next = Math.min(first + 1, scenes.length - 1);
    const blend = position - first;
    const colors = palette[first][Math.round(blend * (bands - 1))];
    const a = scenes[first];
    const b = scenes[next];
    const depth = narrow ? 8 : 23;
    const networkCenter = narrow ? .51 : .69;
    const spin = .45 + time * .14;
    const cos = Math.cos(spin);
    const sin = Math.sin(spin);
    const projectX = point => point[4] === undefined ? point[0] : networkCenter + (point[0] - networkCenter) * cos + point[4] * sin;
    const tilt = .18 + Math.sin(time * .2) * .19;
    const projectY = point => point[4] === undefined ? point[1] : point[1] + (point[4] * cos - (point[0] - networkCenter) * sin) * tilt * width / height;
    const orbitOpacity = smooth(clamp(1 - Math.abs(position - 1) * 3.2));
    if (orbitOpacity > .01) {
      const points = scenes[1];
      ink.beginPath();
      let previousEdge = -1;
      points.forEach((point, index) => {
        const edge = Math.floor(index * edges.length / points.length);
        const x = projectX(point) * width + parallaxX * depth;
        const y = projectY(point) * height + parallaxY * depth;
        if (edge !== previousEdge) ink.moveTo(x, y);
        else ink.lineTo(x, y);
        previousEdge = edge;
      });
      ink.strokeStyle = '#d3c7ff';
      ink.lineWidth = 7;
      ink.globalAlpha = orbitOpacity * .052;
      ink.stroke();
      ink.lineWidth = .85;
      ink.globalAlpha = orbitOpacity * .31;
      ink.stroke();
      ink.globalAlpha = 1;
    }
    const systemSway = Math.sin(time * .27) * .025;
    for (let index = 0; index < a.length; index++) {
      const start = a[index];
      const end = b[index];
      const delay = (index % 13) / 104;
      const part = smooth(clamp((blend - delay) / (1 - delay)));
      const x = mix(projectX(start), projectX(end), part) * width + parallaxX * depth;
      const y = (mix(projectY(start), projectY(end), part) + mix(first === 2 ? systemSway : 0, next === 2 ? systemSway : 0, part)) * height + parallaxY * depth;
      const alpha = clamp(mix(start[2], end[2], part) + (index % 9 === 0 ? Math.sin(time * 1.4 + index) * .14 : 0));
      const size = mix(start[3], end[3], part);
      if (first === 0 && Math.abs(start[0] - .5) > .59 * opening && part < .01) continue;
      ink.fillStyle = colors[Math.min(bands - 1, Math.floor(alpha * bands))];
      ink.fillRect(x, y, size, size);
      if (size > 2.1) {
        ink.globalAlpha = .23;
        ink.fillRect(x - 3, y + .5, size + 6, 1);
        ink.fillRect(x + .5, y - 3, 1, size + 6);
        ink.globalAlpha = 1;
      }
    }
  }

  function render(timestamp) {
    frame = 0;
    if (!inView || document.hidden) return;
    if (needsLayout) measure();
    if (!scenes.length) return;
    if (needsScroll) {
      skyScroll = window.scrollY;
      updateChapter();
    }
    const target = playing ? goal : Math.round(goal);
    const elapsed = lastTime ? clamp(timestamp - lastTime, 0, 48) : 17;
    lastTime = timestamp;
    if (playing) clock += elapsed / 1000;
    const weight = 1 - Math.exp(-elapsed / 115);
    const settle = (value, end) => Math.abs(value - end) < .0015 ? end : mix(value, end, weight);
    phase = !playing || phase === null ? target : settle(phase, target);
    parallaxX = playing ? settle(parallaxX, pointerX) : 0;
    parallaxY = playing ? settle(parallaxY, pointerY) : 0;
    if (!playing || timestamp - lastPaint >= 31) {
      lastPaint = timestamp;
      moveLayer(cloud, .018, 12, 7, 90);
      moveLayer(farStars, .048, 24, 18);
      moveLayer(nearStars, .092, 42, 30);
      const opening = revealHorizon ? .26 + .74 * smooth(clamp(clock / .85)) : 1;
      draw(phase, clock, opening);
    }
    if (playing) schedule();
    else lastTime = 0;
  }

  function moveLayer(layer, speed, xDepth, yDepth, limit = 210) {
    if (!layer) return;
    const offset = playing ? Math.min(skyScroll * speed, limit) : 0;
    const transform = 'translate3d(' + (parallaxX * xDepth).toFixed(2) + 'px,' + (offset + parallaxY * yDepth).toFixed(2) + 'px,0)';
    if (layer.style.transform !== transform) layer.style.transform = transform;
  }

  function schedule() {
    if (!frame && inView && !document.hidden) frame = requestAnimationFrame(render);
  }
  function resize() {
    needsLayout = true;
    needsScroll = true;
    lastPaint = -Infinity;
    schedule();
  }
  function scroll() {
    needsScroll = true;
    schedule();
  }

  function stopFrame() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
    lastPaint = -Infinity;
  }

  function updateMotion() {
    if (!playing) revealHorizon = false;
    pointerX = 0;
    pointerY = 0;
    story.dataset.fieldPlaying = String(playing);
    updateMotionControl();
    stopFrame();
    scroll();
  }

  function updateMotionControl() {
    if (button) {
      button.hidden = !inView || Boolean(connection?.saveData);
      button.setAttribute('aria-pressed', String(playing));
    }
  }

  function applyPreference() {
    playing = !calm.matches && !connection?.saveData;
    updateMotion();
  }

  window.addEventListener('scroll', scroll, { passive: true });
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('pageshow', resize);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopFrame();
    else resize();
  });
  calm.addEventListener('change', applyPreference);
  connection?.addEventListener?.('change', applyPreference);
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(story);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      updateMotionControl();
      if (inView) resize();
      else stopFrame();
    }).observe(story);
  }
  story.addEventListener('pointermove', event => {
    if (!finePointer.matches || event.pointerType === 'touch' || !playing) return;
    pointerX = event.clientX / Math.max(1, width) * 2 - 1;
    pointerY = event.clientY / Math.max(1, height) * 2 - 1;
    schedule();
  }, { passive: true });
  story.addEventListener('pointerleave', () => {
    pointerX = 0;
    pointerY = 0;
    schedule();
  });
  if (button) {
    button.addEventListener('click', () => {
      if (connection?.saveData) return;
      playing = !playing;
      updateMotion();
    });
  }
  updateMotion();
})();
