(() => {
  const canvas = document.querySelector('#field-scene');
  const chart = document.querySelector('.field-report-summary .v2-equity-line');
  if (!(canvas instanceof HTMLCanvasElement)) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Reuse the published series already embedded in the separate report chart.
  // The opening presents a decorative projection, with precise values in the report.
  const vertices = chart?.getAttribute('points')?.trim().split(/\s+/) || [];
  const values = vertices.map(vertex => Number(vertex.split(',')[1])).filter(Number.isFinite);
  const min = Math.min(...values);
  const range = Math.max(...values) - min;
  const contour = range > 0 ? values.map(value => (value - min) / range - .5) : [];
  let width = 0;
  let height = 0;

  const noise = seed => {
    const wave = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return wave - Math.floor(wave);
  };

  function draw() {
    const size = canvas.getBoundingClientRect();
    const nextWidth = Math.round(size.width);
    const nextHeight = Math.round(size.height);
    if (!nextWidth || !nextHeight || (nextWidth === width && nextHeight === height)) return;
    width = nextWidth;
    height = nextHeight;
    const ratio = Math.min(devicePixelRatio || 1, 1.6);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const narrow = width < 700;
    const vanishingX = width * (narrow ? .72 : .65);
    const originY = height * (narrow ? .79 : .7);
    const light = ctx.createRadialGradient(vanishingX, originY, 6, vanishingX, originY, width * .58);
    light.addColorStop(0, '#7877c239');
    light.addColorStop(.5, '#55548f12');
    light.addColorStop(1, '#090b1000');
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, width, height);

    const dots = Math.min(630, Math.round(width * .46));
    for (let index = 0; index < dots; index++) {
      const x = noise(index * 3 + 1) * width;
      const y = noise(index * 3 + 2) * height;
      const alpha = noise(index * 3 + 3) ** 2 * .48 + .05;
      ctx.fillStyle = `rgba(205,203,230,${alpha})`;
      ctx.fillRect(x, y, index % 23 === 0 ? 1.9 : 1, index % 23 === 0 ? 1.9 : 1);
    }

    if (contour.length) {
      const strokes = narrow ? 21 : 30;
      for (let row = 0; row < strokes; row++) {
        const depth = row / (strokes - 1);
        const spread = (.72 + depth * .75) * width;
        const level = originY + depth ** 1.8 * height * .53;
        const amplitude = height * (.064 + depth * .045);
        const gradient = ctx.createLinearGradient(vanishingX - spread * .58, 0, vanishingX + spread * .48, 0);
        gradient.addColorStop(0, '#aca7ee00');
        gradient.addColorStop(.38, '#aca7ee58');
        gradient.addColorStop(.68, row === 0 ? '#e8e3ffed' : '#aca7ee8a');
        gradient.addColorStop(1, '#aca7ee00');
        ctx.strokeStyle = gradient;
        ctx.globalAlpha = row === 0 ? 1 : .84 - depth * .29;
        ctx.lineWidth = row === 0 ? 1.65 : .9;
        ctx.beginPath();
        for (let point = 0; point < contour.length; point++) {
          const progress = point / (contour.length - 1);
          const turn = progress - .58;
          const x = vanishingX + turn * spread;
          const y = level + turn ** 2 * height * .56 + contour[point] * amplitude;
          if (point === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    if (!navigator.connection?.saveData) canvas.dataset.drawn = '';
  }

  draw();
  if ('ResizeObserver' in window) new ResizeObserver(draw).observe(canvas);
  else window.addEventListener('resize', draw, { passive: true });
})();
