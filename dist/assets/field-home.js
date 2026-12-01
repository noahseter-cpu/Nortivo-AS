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
    [185, 193, 249],
    [164, 198, 241],
    [218, 196, 255],
    [176, 216, 230],
  ];
  const bands = 12;
  const desktop = 1430;
  const mobile = 740;
  let width = 0;
  let height = 0;
  let pixelRatio = 1;
  let centers = [];
  let scenes = [];
  let palette = [];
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
  let paused = false;
  let inView = true;
  let needsLayout = true;
  let needsScroll = true;
  let lastTime = 0;

  function horizon(index, count, narrow) {
    const x = index / (count - 1);
    const offset = x - .5;
    const depth = noise(index + 22) ** 3;
    const flare = Math.exp(-(((x - .51) * 5) ** 2));
    const rise = narrow ? .66 : .67;
    return [
      x * 1.18 - .09,
      rise + offset * offset * .8 + depth * (.08 + .17 * Math.abs(offset))
        + (noise(index + 9) - .5) * .005,
      clamp(.25 + flare * .55 - depth * .52, .1, .92),
      depth < .065 && index % 6 === 0 ? 1.65 : .9,
    ];
  }

  function network(index, count, narrow) {
    const centerX = narrow ? .54 : .70;
    const centerY = narrow ? .38 : .51;
    const track = index * 11 / count;
    const orbit = Math.floor(track);
    const angle = tau * (track - orbit);
    const radius = .15 + orbit * .013;
    const tilt = (orbit - 5) * .18;
    const dx = Math.cos(angle) * radius;
    const dy = Math.sin(angle) * radius * (.25 + .09 * (orbit % 5));
    const x = dx * Math.cos(tilt) - dy * Math.sin(tilt);
    const y = dx * Math.sin(tilt) + dy * Math.cos(tilt);
    return [
      centerX + x * (narrow ? 1.58 : 1),
      centerY + y * (narrow ? 1.4 : 2.1),
      .24 + noise(index + 14) * .6,
      index % 37 === 0 ? 2.5 : 1.05,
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
    const y = height * (narrow ? .66 : .67);
    rim = ink.createLinearGradient(0, 0, width, 0);
    rim.addColorStop(0, '#9cb6ff00');
    rim.addColorStop(.23, '#b5c4ff69');
    rim.addColorStop(.51, '#f2edff');
    rim.addColorStop(.8, '#b5c4ff69');
    rim.addColorStop(1, '#9cb6ff00');
    flare = ink.createRadialGradient(width * .51, y, 1, width * .51, y, Math.min(width, height) * .28);
    flare.addColorStop(0, '#e7dfffa6');
    flare.addColorStop(.12, '#b9afff6b');
    flare.addColorStop(.45, '#8a95e625');
    flare.addColorStop(1, '#8a95e600');
    const starCount = narrow ? 240 : 660;
    for (let index = 0; index < starCount; index++) {
      const x = noise(index * 4 + 90) * width;
      const y = noise(index * 4 + 91) * height;
      const alpha = noise(index * 4 + 92) ** 2 * .58 + .05;
      const size = index % 47 === 0 ? 2 : .8;
      sky.fillStyle = 'rgba(218,218,243,' + alpha + ')';
      sky.fillRect(x, y, size, size);
    }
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

  function draw(position) {
    ink.clearRect(0, 0, width, height);
    if (position < 1) {
      ink.globalAlpha = 1 - smooth(position);
      ink.fillStyle = flare;
      ink.fillRect(0, 0, width, height);
      ink.strokeStyle = rim;
      ink.lineWidth = 1;
      ink.beginPath();
      for (let index = 0; index <= 60; index++) {
        const x = index / 60;
        const offset = (x + .09) / 1.18 - .5;
        const y = (width < 761 ? .66 : .67) + offset * offset * .8;
        if (index === 0) ink.moveTo(x * width, y * height);
        else ink.lineTo(x * width, y * height);
      }
      ink.stroke();
      ink.globalAlpha = 1;
    }
    const first = Math.floor(position);
    const next = Math.min(first + 1, scenes.length - 1);
    const blend = position - first;
    const colors = palette[first][Math.round(blend * (bands - 1))];
    const a = scenes[first];
    const b = scenes[next];
    const depth = width < 761 ? 6 : 17;
    for (let index = 0; index < a.length; index++) {
      const start = a[index];
      const end = b[index];
      const delay = (index % 13) / 104;
      const part = smooth(clamp((blend - delay) / (1 - delay)));
      const x = mix(start[0], end[0], part) * width + parallaxX * depth;
      const y = mix(start[1], end[1], part) * height + parallaxY * depth;
      const alpha = mix(start[2], end[2], part);
      const size = mix(start[3], end[3], part);
      ink.fillStyle = colors[Math.min(bands - 1, Math.floor(alpha * bands))];
      ink.fillRect(x, y, size, size);
    }
  }

  function render(timestamp) {
    frame = 0;
    if (!inView || document.hidden) return;
    if (needsLayout) measure();
    if (!scenes.length) return;
    if (needsScroll) updateChapter();
    const still = calm.matches || paused || navigator.connection?.saveData;
    const target = still ? Math.round(goal) : goal;
    const elapsed = lastTime ? Math.min(48, timestamp - lastTime) : 17;
    lastTime = timestamp;
    const weight = 1 - Math.exp(-elapsed / 115);
    const settle = (value, end) => Math.abs(value - end) < .0015 ? end : mix(value, end, weight);
    phase = still || phase === null ? target : settle(phase, target);
    parallaxX = still ? 0 : settle(parallaxX, pointerX);
    parallaxY = still ? 0 : settle(parallaxY, pointerY);
    stars.style.transform = 'translate3d(' + parallaxX * 6 + 'px,' + parallaxY * 4 + 'px,0)';
    draw(phase);
    if (!still && (phase !== target || parallaxX !== pointerX || parallaxY !== pointerY)) schedule();
    else lastTime = 0;
  }

  function schedule() {
    if (!frame && inView && !document.hidden) frame = requestAnimationFrame(render);
  }
  function resize() {
    needsLayout = true;
    needsScroll = true;
    schedule();
  }
  function scroll() {
    needsScroll = true;
    schedule();
  }

  window.addEventListener('scroll', scroll, { passive: true });
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('pageshow', resize);
  document.addEventListener('visibilitychange', scroll);
  calm.addEventListener('change', scroll);
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(story);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      if (inView) resize();
      else if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
        lastTime = 0;
      }
    }).observe(story);
  }
  story.addEventListener('pointermove', event => {
    if (!finePointer.matches || event.pointerType === 'touch' || calm.matches || paused) return;
    pointerX = event.clientX / Math.max(1, width) * 2 - 1;
    pointerY = event.clientY / Math.max(1, height) * 2 - 1;
    schedule();
  }, { passive: true });
  story.addEventListener('pointerleave', () => {
    pointerX = 0;
    pointerY = 0;
    schedule();
  });
  if (button && !navigator.connection?.saveData) {
    button.hidden = false;
    button.addEventListener('click', () => {
      paused = !paused;
      pointerX = 0;
      pointerY = 0;
      button.setAttribute('aria-pressed', String(paused));
      story.dataset.motionPaused = String(paused);
      scroll();
    });
  }
  resize();
})();
