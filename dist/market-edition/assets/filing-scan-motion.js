// Film the existing source rows. The DOM remains the authority for the document,
// the findings ledger and every word the scanners highlight.
window.FilingScanMotion = function ({
  canvas,
  context,
  paper,
  workspace,
  index,
  count,
  progress,
  activity,
  skip,
  prepareCanvas,
  selectRow,
  getScanner,
  onPlaybackChange,
  onProgress,
}) {
  const green = [32, 192, 114];
  const greenHex = '#20c072';
  const red = [246, 54, 82];
  const redHex = '#f63652';
  // Apply ink to terms actually on the page. Red is for adverse wording, and
  // green is the scanner's matching ink, including neutral terms and figures.
  const adverse =
    /^(?:loss|declin|decreas|weak|adverse|risk|impair|penalt|deficit|litigation|lawsuit|volatil|disrupt|restructur|layoff|default|negative|uncertain|downturn|unprofit|delay|shortage|failed|lower)/i;
  const keywords =
    /(?:[$−-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:%|\s+(?:million|billion))?|\b(?:loss(?:es)?|declin\w*|decreas\w*|weak\w*|adverse\w*|risks?|impair\w*|penalt\w*|deficits?|litigation|lawsuits?|volatil\w*|disrupt\w*|restructur\w*|layoffs?|defaults?|negativ\w*|liabilit\w*|uncertain\w*|expenses?|downturn|unprofit\w*|delays?|shortages?|failed|lower|revenues?|capital|cash|financ\w*|profit\w*|compensation|deferred|income|investment\w*|stock|assets?|options?|operating|liquidity|repurchas\w*|customers?|government|awards?|business|contracts?|strategy|growth|increas\w*|strong\w*|gains?|performance|technology|markets?|shareholders?|equity|obligations?|outstanding|vesting|amounts?|consideration|accounting|recognized)\b)/gi;
  const tau = Math.PI * 2;
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const ease = (t) => t * t * (3 - 2 * t);
  const number = (n) => String(n).padStart(2, '0');
  let frame, lastFrame;
  let targets = [],
    scouts = [],
    position = 0,
    discovered = 0;
  let elapsed = 0,
    tempo = 1,
    phase = '',
    geometry,
    viewport;
  let rings = [],
    lastPercent = -1,
    words = [];
  let inkDocument;

  const holds = new Set(document.hidden ? ['visibility'] : []);
  let active = false;

  function playback() {
    return !active ? 'complete' : holds.size ? 'paused' : 'playing';
  }

  function syncPlayback() {
    if (active && !holds.size) {
      if (frame == null) {
        lastFrame = performance.now();
        frame = requestAnimationFrame(tick);
      }
    } else if (frame != null) {
      cancelAnimationFrame(frame);
      frame = undefined;
    }
    onPlaybackChange(playback());
  }

  function hold(reason) {
    if (holds.has(reason)) return;
    holds.add(reason);
    syncPlayback();
  }

  function release(reason) {
    if (holds.delete(reason)) syncPlayback();
  }

  function setPhase(next, message) {
    phase = next;
    elapsed = 0;
    workspace.dataset.flight = next;
    if (activity) activity.textContent = message;
  }

  function showCount(total) {
    count.textContent = number(total);
  }

  function setProgress(percent) {
    const rounded = Math.round(percent);
    if (lastPercent === rounded || !progress) return;
    lastPercent = rounded;
    progress.value = rounded;
    onProgress?.(rounded);
  }

  function reveal(n) {
    while (discovered < n) {
      targets[discovered].dataset.discovered = 'true';
      const entry = index.children[discovered++];
      entry.dataset.discovered = 'true';
      entry.hidden = false;
    }
    showCount(discovered);
  }

  function clear() {
    if (!context) return;
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.restore();
  }

  function finish() {
    active = false;
    syncPlayback();
    if (skip) skip.hidden = true;
    if (targets.length) {
      for (const word of words) markWord(word);
      reveal(targets.length);
      setProgress(100);
    } else {
      showCount(0);
      setProgress(0);
    }
    setPhase('complete', targets.length ? 'Source review complete' : 'No matching evidence');
    scouts = [];
    rings = [];
    clear();
  }

  function markWord(word) {
    if (word.seen) return;
    word.seen = true;
    word.node.dataset.read = word.risk ? 'risk' : 'match';
  }

  // Tokenize only readable filing bodies; the site shell, metadata and ledger
  // never feed this index. A replay reuses the spans and resets only their ink.
  function indexWords() {
    const selector =
      '.statement-prose p, .statement-prose li, .statement-summary, .statement-table th, .statement-table td, .sheet-row p, .sheet-row h3';
    const blocks = paper.querySelectorAll(selector);
    const identity = blocks[0] || targets[0];
    if (inkDocument !== identity) {
      inkDocument = identity;
      const textNodes = new Set();
      for (const block of blocks) {
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (!node.parentElement.closest('.scan-word')) textNodes.add(node);
        }
      }
      for (const node of textNodes) {
        const text = node.nodeValue;
        const fragment = document.createDocumentFragment();
        let cursor = 0;
        for (const match of text.matchAll(keywords)) {
          const token = match[0];
          // Years and footnote markers alone are not discoveries.
          if (/^\d{1,4}$/.test(token) && !node.parentElement.closest('td,.source-mark')) continue;
          const span = document.createElement('span');
          span.className = 'scan-word';
          span.textContent = token;
          fragment.append(text.slice(cursor, match.index), span);
          cursor = match.index + token.length;
        }
        if (cursor) {
          fragment.append(text.slice(cursor));
          node.replaceWith(fragment);
        }
      }
    }
    words = [...paper.querySelectorAll('.scan-word')].map((node) => {
      delete node.dataset.read;
      return { node, seen: false, risk: adverse.test(node.textContent) || /^[−-]\d/.test(node.textContent) };
    });
  }

  function measureWords() {
    const bounds = canvas.getBoundingClientRect();
    for (const word of words) {
      const rect = word.node.getBoundingClientRect();
      word.x = rect.left - bounds.left;
      word.r = rect.right - bounds.left;
      word.y = rect.top - bounds.top + paper.scrollTop;
      word.h = rect.height;
    }
  }

  function sourceLines(source, bounds) {
    const lines = [];
    const walker = document.createTreeWalker(source, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      range.selectNodeContents(walker.currentNode);
      for (const rect of range.getClientRects()) {
        if (rect.width <= 0 || rect.height <= 0) continue;
        const prev = lines.at(-1);
        const x = rect.left - bounds.left;
        const r = rect.right - bounds.left;
        const y = rect.top - bounds.top + paper.scrollTop;
        if (prev && Math.abs(prev.y - y) < 2 && Math.abs(prev.r - x) < 3) prev.r = r;
        else if (lines.length < 3) lines.push({ x, r, y, h: rect.height });
        else return lines;
      }
    }
    if (!lines.length) {
      const rect = source.getBoundingClientRect();
      lines.push({
        x: rect.left - bounds.left,
        r: rect.right - bounds.left,
        y: rect.top - bounds.top + paper.scrollTop,
        h: rect.height,
      });
    }
    return lines;
  }

  // Store the text rectangles in paper coordinates. Camera motion then costs a
  // single canvas translation rather than relaying out the document each frame.
  function measure() {
    if (!targets[position]) return;
    const bounds = canvas.getBoundingClientRect();
    const row = targets[position];
    const source = row.querySelector('.source-mark') || row.querySelector('p') || row;
    const rects = sourceLines(source, bounds);
    const rect = rects[0];
    const width = bounds.width;
    const height = bounds.height;
    const scale = clamp(width / 610, 0.72, 1.35);
    const aimY = rect.y + rect.h * 0.55;
    const tx = clamp(rect.x + (rect.r - rect.x) * 0.65 + 78 * scale, 40 * scale, width - 42 * scale);
    const ty = aimY - 43 * scale;
    // Give a dense page its own reading beat on the first pass. Statement
    // tables and subsequent figures on the same page keep the faster cadence.
    const page = row.closest('.statement-page');
    const previousPage = targets[position - 1]?.closest('.statement-page');
    const proseLength =
      page && page !== previousPage
        ? [...page.querySelectorAll('.statement-prose p')].reduce((sum, p) => sum + p.textContent.length, 0)
        : 0;
    const readingBeat = clamp((proseLength - 450) / 1900, 0, 1.65);
    geometry = {
      readingBeat,
      rects,
      length: rects.reduce((sum, line) => sum + line.r - line.x, 0),
      aimY,
      tx,
      ty,
      label: row.dataset.findingLabel || row.querySelector('h3, th')?.textContent || 'Filing evidence',
      risk: adverse.test(source.textContent.trim()) || /^[−-]\d/.test(source.textContent.trim()),
      scroll: clamp(aimY - height * 0.48, 0, Math.max(0, paper.scrollHeight - paper.clientHeight)),
    };
    viewport = { width, height, scale };
  }

  function launch() {
    const { width, scale } = viewport;
    const total = getScanner() === 'saucer' ? 1 : 4;
    scouts = Array.from({ length: total }, (_, i) => ({
      x: width * (0.68 - i * 0.14),
      y: paper.scrollTop - (i + 1) * 42 * scale,
      h: Math.PI * 0.7,
      v: 0,
      age: 0,
      passes: i,
    }));
  }

  function sourcePoint(fraction) {
    let remaining = clamp(fraction, 0, 1) * geometry.length;
    for (const rect of geometry.rects) {
      const width = rect.r - rect.x;
      if (remaining <= width) return { x: rect.x + remaining, y: rect.y + rect.h * 0.6 };
      remaining -= width;
    }
    const last = geometry.rects.at(-1);
    return { x: last.r, y: last.y + last.h * 0.6 };
  }

  function highlight(fraction) {
    let remaining = geometry.length * fraction;
    for (const rect of geometry.rects) {
      const wide = Math.min(Math.max(remaining, 0), rect.r - rect.x);
      if (wide <= 0) break;
      context.fillStyle = geometry.risk ? 'rgba(246,54,82,.18)' : 'rgba(32,192,114,.18)';
      context.fillRect(rect.x - 1, rect.y, wide + 2, rect.h);
      context.fillStyle = geometry.risk ? 'rgba(208,43,66,.9)' : 'rgba(24,143,85,.9)';
      context.fillRect(rect.x - 1, rect.y + rect.h, wide + 2, 2);
      remaining -= wide;
    }
  }

  function saucerBeam(craft, target, color, hex) {
    context.lineCap = 'round';
    for (const [stroke, width] of [
      ['rgba(' + color + ',.22)', 7],
      [hex, 2.7],
      ['#e5fff1', 0.9],
    ]) {
      context.strokeStyle = stroke;
      context.lineWidth = width;
      context.beginPath();
      context.moveTo(craft.x, craft.y);
      context.lineTo(target.x, target.y);
      context.stroke();
    }
    const halo = context.createRadialGradient(target.x, target.y, 0, target.x, target.y, 11);
    halo.addColorStop(0, '#f4fff8');
    halo.addColorStop(0.25, 'rgba(' + color + ',.85)');
    halo.addColorStop(1, 'rgba(32,192,114,0)');
    context.fillStyle = halo;
    context.beginPath();
    context.arc(target.x, target.y, 11, 0, tau);
    context.fill();
  }

  function fly(craft, x, y, heading, dt) {
    const blend = 1 - Math.exp(-dt * (phase === 'seek' ? 5 : 8));
    const dx = (x - craft.x) * blend;
    const dy = (y - craft.y) * blend;
    craft.x += dx;
    craft.y += dy;
    craft.v = Math.hypot(dx, dy) / Math.max(dt, 0.001);
    const direction = phase === 'seek' && craft.v > 65 ? Math.atan2(dy, dx) : heading;
    const delta = Math.atan2(Math.sin(direction - craft.h), Math.cos(direction - craft.h));
    craft.h += delta * (1 - Math.exp(-dt * 7));
  }

  // Each wing craft tracks its own nearby word while the lead seeks the
  // selected financial line. Prioritize unread ink and distinct flight paths.
  function scoutWord(craft, i, dt) {
    const { width, height } = viewport;
    craft.age += dt;
    if (craft.word && (craft.word.y < paper.scrollTop - 30 || craft.word.y > paper.scrollTop + height + 30)) {
      craft.word = null;
    }
    if (craft.word && craft.age > 0.84) {
      markWord(craft.word);
      craft.word = null;
    }
    if (!craft.word) {
      const lanes = [0.37, 0.72, 0.27, 0.56];
      const cx = width * (lanes[(i + craft.passes) % 4] + Math.sin(craft.passes * 0.8) * 0.09);
      const cy = paper.scrollTop + height * (0.19 + ((i * 2 + craft.passes) % 6) * 0.12);
      let best,
        cost = Infinity;
      for (const word of words) {
        if (
          !word.h ||
          word.seen ||
          word.y < paper.scrollTop + 5 ||
          word.y + word.h > paper.scrollTop + height - 4 ||
          scouts.some((other) => other.word === word)
        )
          continue;
        const score = Math.abs((word.x + word.r) * 0.5 - cx) + Math.abs(word.y - cy) * 1.4;
        if (score < cost) {
          best = word;
          cost = score;
        }
      }
      craft.word = best;
      craft.age = 0;
      craft.passes++;
    }
    return craft.word;
  }

  function drawFlight(time, dt, ratio) {
    const { width, height, scale } = viewport;
    context.clearRect(0, 0, width, height);
    const aim = sourcePoint(phase === 'mark' ? ratio : phase === 'transfer' ? 1 : 0.16);
    const kind = getScanner();
    context.save();
    context.translate(0, -paper.scrollTop);
    if (phase === 'transfer') highlight(1);
    for (const ring of rings) {
      const age = (time - ring.at) / 430;
      if (age >= 1) continue;
      context.strokeStyle = 'rgba(' + ring.color + ',' + (1 - age) * 0.5 + ')';
      context.lineWidth = 1.2;
      context.beginPath();
      context.arc(ring.x, ring.y, 2 + age * 12 * scale, 0, tau);
      context.stroke();
    }
    rings = rings.filter((ring) => time - ring.at < 430);
    // Draw the lead craft last so its marking pass remains visible.
    for (let i = scouts.length - 1; i >= 0; i--) {
      const craft = scouts[i];
      const primary = i === 0;
      const probe = primary ? null : scoutWord(craft, i, dt);
      const risk = probe?.risk || (primary && geometry.risk);
      const color = risk ? red : green;
      const hex = risk ? redHex : greenHex;
      const wordPhase = probe ? clamp((craft.age - 0.3) / 0.52, 0, 0.999) : 0;
      const tracking = probe
        ? { x: probe.x + (probe.r - probe.x) * wordPhase, y: probe.y + probe.h * 0.58 }
        : aim;
      const wave = Math.sin(time / 450 + i) * scale;
      let x = geometry.tx,
        y = geometry.ty;
      if (probe) {
        x = tracking.x + (i % 2 ? -1 : 1) * (24 + 7 * i) * scale;
        y = tracking.y + (i === 2 ? -1 : 1) * 26 * scale;
      } else if (!primary) {
        const spread = [
          [-0.28, 0.14],
          [0.12, -0.24],
          [-0.29, -0.19],
        ][i - 1];
        x += width * spread[0] + 9 * wave;
        y += height * spread[1] + 12 * Math.cos(time / 670 + i) * scale;
      }
      x = clamp(x, 30 * scale, width - 30 * scale);
      y = clamp(y, paper.scrollTop + 23 * scale, paper.scrollTop + height - 23 * scale);
      const heading = Math.atan2(tracking.y - craft.y, tracking.x - craft.x);
      fly(craft, x, y, heading, dt);
      if (phase !== 'deploy' && (!craft.lastSweep || time - craft.lastSweep > 110)) {
        craft.lastSweep = time;
        const radius = scale * (primary ? 92 : 70);
        for (const nearby of words) {
          if (nearby.seen || !nearby.h || nearby === probe || Math.abs(nearby.y - craft.y) > radius) continue;
          const dx = clamp(craft.x, nearby.x, nearby.r) - craft.x;
          if (dx * dx + (nearby.y - craft.y) ** 2 < radius * radius) markWord(nearby);
        }
      }
      const S = scale * (primary ? 1.05 : 0.84 + i * 0.026);
      if (kind === 'saucer') {
        if (phase === 'mark') {
          highlight(ratio);
          saucerBeam(craft, aim, color, hex);
        }
        window.AnalyzerSaucer?.(context, craft, time, { S: S * 1.29, cc: color });
      } else {
        const marking = primary ? phase === 'mark' : wordPhase > 0;
        window.AnalyzerDrone?.(context, craft, time, {
          S,
          cc: color,
          nocone: true,
          state: marking ? 'mark' : phase === 'seek' ? 'walk' : 'rest',
          mark: 1,
          live: marking
            ? {
                f: {},
                rects: probe ? [probe] : geometry.rects,
                t: probe ? wordPhase : Math.min(0.999, ratio),
              }
            : null,
          fcol: () => hex,
          snap: () => ({ x: tracking.x, y: tracking.y }),
          ripple: (x, y) => rings.push({ x, y, at: time, color }),
        });
      }
    }
    if (phase === 'transfer') {
      const start = sourcePoint(1);
      const targetX = width >= 650 ? width - 8 : width * 0.72;
      const targetY = paper.scrollTop + (width >= 650 ? height * 0.35 : height - 5);
      // An extracted value follows the same arcing path as the original film.
      const trail = (fraction) => {
        const t = ease(fraction);
        return [
          start.x + (targetX - start.x) * t,
          start.y + (targetY - start.y) * t - Math.sin(t * Math.PI) * 36 * scale,
        ];
      };
      const end = trail(ratio);
      const tail = trail(Math.max(0, ratio - 0.17));
      context.strokeStyle = geometry.risk ? 'rgba(180,41,66,.65)' : 'rgba(15,112,69,.65)';
      context.lineWidth = 1.5;
      context.beginPath();
      context.moveTo(...tail);
      context.lineTo(...end);
      context.stroke();
      context.fillStyle = geometry.risk ? '#a9364d' : '#146a45';
      context.beginPath();
      context.arc(...end, 3.5 * scale, 0, tau);
      context.fill();
    }
    context.restore();
  }

  const durations = { deploy: 0.58, seek: 0.78, mark: 0.88, transfer: 0.44 };
  function tick(now) {
    if (workspace.hidden) {
      finish();
      return;
    }
    // Browsers suspend animation frames in background tabs. If an embedded
    // viewer still delivers frames, hold this exact document position.
    if (document.hidden) {
      lastFrame = now;
      frame = requestAnimationFrame(tick);
      return;
    }
    const dt = Math.min(Math.max(0, (now - lastFrame) / 1000), 0.1);
    lastFrame = now;
    elapsed += dt * tempo;
    const hold =
      phase === 'mark' ? geometry.readingBeat * 0.8 : phase === 'seek' ? geometry.readingBeat * 0.2 : 0;
    const ratio = Math.min(1, elapsed / (durations[phase] + hold));
    if (Math.abs(geometry.scroll - paper.scrollTop) > 1) {
      paper.scrollTop +=
        (geometry.scroll - paper.scrollTop) * (1 - Math.exp(-dt * (phase === 'deploy' ? 4.8 : 6.8)));
    }
    drawFlight(now, dt * tempo, ratio);
    const partial =
      phase === 'seek'
        ? ratio * 0.3
        : phase === 'mark'
          ? 0.3 + ratio * 0.5
          : phase === 'transfer'
            ? 0.8 + ratio * 0.2
            : 0;
    setProgress((100 * (position + partial)) / targets.length);
    if (ratio >= 1) {
      if (phase === 'deploy') setPhase('seek', 'Locating ' + geometry.label);
      else if (phase === 'seek') setPhase('mark', 'Marking ' + geometry.label);
      else if (phase === 'mark') setPhase('transfer', 'Extracting ' + geometry.label);
      else {
        reveal(position + 1);
        if (position + 1 === targets.length) {
          finish();
          return;
        }
        position++;
        selectRow(position, false);
        measure();
        setPhase('seek', 'Locating ' + geometry.label);
      }
    }
    frame = requestAnimationFrame(tick);
  }

  function start(rows, animate, depth) {
    if (frame != null) cancelAnimationFrame(frame);
    frame = undefined;
    active = false;
    holds.delete('manual');
    targets = rows;
    indexWords();
    position = discovered = 0;
    lastPercent = -1;
    rings = [];
    for (const [i, row] of targets.entries()) {
      delete row.dataset.discovered;
      const entry = index.children[i];
      delete entry.dataset.discovered;
      entry.hidden = true;
    }
    if (targets.length) selectRow(0, false);
    paper.scrollTop = 0;
    if (!animate || !context || !targets.length || !prepareCanvas(canvas, context)) {
      finish();
      return;
    }
    if (skip) skip.hidden = false;
    tempo = depth === 'quick' ? 1.42 : depth === 'full' ? 0.92 : 1;
    showCount(0);
    setProgress(0);
    measure();
    measureWords();
    launch();
    setPhase('deploy', getScanner() === 'saucer' ? 'Deploying saucer' : 'Deploying scanner formation');
    active = true;
    syncPlayback();
  }
  return {
    start,
    finish,
    hold,
    release,
    get active() {
      return active;
    },
    get state() {
      return playback();
    },
    clearOverlay: clear,
    resized() {
      if (active) {
        prepareCanvas(canvas, context);
        measure();
        measureWords();
      }
    },
  };
};
