/* Hedge Fund Data, the group's page (owner-approved mock, 28 Nov 2026): a map of the world lying flat in space,
   six agents travelling over it, bundles of light falling from each agent to the places of the sections it feeds,
   and the eight sections on a line at the foot. The sections are links in the page; this draws the rest. The small
   series come from the page's JSON (tools/page_hedgefund.py), the world from landing-world.js. Where a section
   lands on the map is a real place of its own figures, named beside HOT below. On phones the same picture is drawn
   in a band over the list of sections, without the dotted lines to the row and with one pass of bloom. */
(function () {
"use strict";
if (!document.getElementById("hf-landing")) return;
const S = JSON.parse(document.getElementById("hf-landing").textContent), root = document.querySelector(".ls"), cv = document.getElementById("cv"), row = document.getElementById("row"), motion = matchMedia("(prefers-reduced-motion: reduce)"), TAU = Math.PI * 2;
let still = motion.matches;
const COL = ["236,240,244", "250,221,176", "250,194,137", "250,167,155", "250,154,191", "220,175,252", "174,190,252", "152,222,252"];
// the agents: where each starts (x across, y up, z away) and the sections it feeds
const SRC = [{n: "AIS", p: [4.4, 2.7, 0.6], to: [0]}, {n: "Orbit", p: [2.2, 3.8, 2.2], to: [1, 0, 7]}, {n: "Flight", p: [0.3, 3.0, 2.8], to: [2]},
  {n: "Crowd", p: [-5.0, 3.1, 1.6], to: [3, 4]}, {n: "Filings", p: [-1.9, 3.9, 2.4], to: [6, 5, 4]}, {n: "Grid", p: [-3.5, 2.3, 0.2], to: [7]}];
const rnd = (a => () => (a = (a * 16807) % 2147483647) / 2147483647)(9);
const tiles = [...row.querySelectorAll(".ls__t")]; tiles.forEach((a, i) => { a.style.setProperty("--c", `rgb(${COL[i]})`); a.appendChild(document.createElement("canvas")); a.onpointerenter = a.onfocus = () => set(i); a.onpointerleave = a.onblur = () => set(-1); });
const slabs = SRC.map(o => { const d = document.createElement("div"); d.className = "ls__src"; d.innerHTML = `<i>Agent 0${SRC.indexOf(o) + 1}</i><b>${o.n}</b>`; document.getElementById("srcs").appendChild(d); return d; });
const STR = []; SRC.forEach((o, si) => o.to.forEach((ti, j) => { for (let k = 0; k < (j ? 12 : 24); k++) STR.push({si, ti, a: rnd() * 2 - 1, b: rnd() * 2 - 1, c: rnd() * 2 - 1, e: rnd() * 2 - 1, w: rnd() < .12 ? 1.3 : .55, al: .06 + rnd() * .22, ph: rnd()}); }));
// Where each section lands on the map, as fractions of it: a real place of its own figures (owner, 28 Nov 2026).
// Ships the Strait of Malacca, a chokepoint it counts; From orbit the oilfields of Basra, whose flares it watches;
// Jets Farnborough, an airfield it follows; Attention San Francisco, home of Wikipedia's foundation; Predictions
// New York, where Kalshi and Polymarket are; Positioning Chicago, where its futures trade; Insiders Washington,
// where the SEC takes the filings; Power Austin, where the Texas grid is run.
const HOT = [[0.7806, 0.4301], [0.6319, 0.6360], [0.4978, 0.7888], [0.1599, 0.6895], [0.2944, 0.7111], [0.2566, 0.7197], [0.2860, 0.6978], [0.2285, 0.6343]], LAND = (window.HFWORLD || {}).land || [], COAST = (window.HFWORLD || {}).coast || [];
const DUST = Array.from({length: 900}, () => { const k = Math.floor(rnd() * 8), p = HOT[k]; return [p[0] + (rnd() + rnd() + rnd() - 1.5) * .05, p[1] + (rnd() + rnd() + rnd() - 1.5) * .13, k, rnd(), rnd() * TAU]; });
const PULSE = .42, GW = 12.5, GD = 6.6, G3 = (u, v) => [(u - .5) * GW, 0, (v - .5) * GD + .6];
let W = 0, H = 0, d = 1, hot = -1, G = null, lit = new Float32Array(8).fill(1), yaw = 0, pit = .5, ty = 0, tp = .5;
let frameRequest = 0, previousPaint, sceneSeconds = 0, visible = !('IntersectionObserver' in window);
function scheduleHedgeFundFrame() {
  if (visible && !document.hidden && !frameRequest) frameRequest = requestAnimationFrame(frame);
}
function updateMotion() {
  if (!visible || document.hidden || motion.matches) {
    if (frameRequest) cancelAnimationFrame(frameRequest);
    frameRequest = 0;
    previousPaint = undefined;
  }
  still = motion.matches;
  if (still) { yaw = ty = 0; pit = tp = .5; }
  scheduleHedgeFundFrame();
}
if ('IntersectionObserver' in window) {
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    updateMotion();
  }).observe(cv);
}
document.addEventListener("visibilitychange", updateMotion);
motion.addEventListener("change", updateMotion);
function set(i) { hot = i; root.classList.toggle("hot", i >= 0); tiles.forEach((a, k) => a.classList.toggle("on", k === i)); slabs.forEach((el, k) => el.classList.toggle("on", i >= 0 && SRC[k].to.includes(i))); scheduleHedgeFundFrame(); }
function size() { W = cv.clientWidth; H = cv.clientHeight; d = Math.min(2, devicePixelRatio || 1, Math.sqrt(1600000 / Math.max(1, W * H))); previousPaint = undefined; scheduleHedgeFundFrame(); cv.width = W * d; cv.height = H * d; const narrow = innerWidth <= 900; if (!narrow) row.style.top = H * .8 + "px"; const cb = cv.getBoundingClientRect(); G = {narrow, oy: narrow ? cv.offsetTop : 0, ty: tiles.map(a => { const b = a.getBoundingClientRect(); return [b.left + b.width / 2 - cb.left, b.top - cb.top, b.bottom - cb.top, b.width]; })};
  tiles.forEach((a, i) => { const c = a.querySelector("canvas"), w = c.clientWidth, h = 26, g = c.getContext("2d"), v = S[i][1], kind = S[i][0]; if (!v || v.length < 2) return; c.width = w * d; c.height = h * d; g.setTransform(d, 0, 0, d, 0, 0); const lo = Math.min(...v), hi = Math.max(...v);
    if (kind === "line") { g.beginPath(); v.forEach((x, k) => { const px = k / (v.length - 1) * (w - 4) + 1, py = 3 + (1 - (x - lo) / (hi - lo || 1)) * (h - 6); k ? g.lineTo(px, py) : g.moveTo(px, py); }); g.strokeStyle = `rgb(${COL[i]})`; g.lineWidth = 1.1; g.lineJoin = "round"; g.stroke(); g.lineTo(w - 3, h); g.lineTo(1, h); g.closePath(); g.fillStyle = `rgba(${COL[i]},.1)`; g.fill(); const x = v[v.length - 1]; g.fillStyle = "#fff"; g.beginPath(); g.arc(w - 3, 3 + (1 - (x - lo) / (hi - lo || 1)) * (h - 6), 1.8, 0, TAU); g.fill(); }
    else if (kind === "bars") { const bw = Math.min(14, (w - 2) / v.length); v.forEach((x, k) => { const bh = Math.max(1, x / (hi || 1) * (h - 2)); g.fillStyle = `rgba(${COL[i]},${k ? .55 : 1})`; g.fillRect(1 + k * bw, h - bh, Math.max(1, bw - 2), bh); }); }
    else { const m = Math.max(...v.map(Math.abs)) || 1, bw = (w - 2) / v.length; g.fillStyle = "rgba(242,243,243,.2)"; g.fillRect(0, h / 2, w, 1); v.forEach((x, k) => { const bh = Math.abs(x) / m * (h / 2 - 1); g.fillStyle = x >= 0 ? "#1fd27a" : "#ff4b52"; g.fillRect(1 + k * bw, x >= 0 ? h / 2 - bh : h / 2 + 1, Math.max(1, bw - 1), Math.max(.5, bh)); }); } });
}

function camera(T) { const Tg = [0, 1.25, .6], D = 12.2, c = Math.cos(pit), C = [Tg[0] + Math.sin(yaw) * c * D, Tg[1] + Math.sin(pit) * D, Tg[2] - Math.cos(yaw) * c * D], n = v => { const l = Math.hypot(...v); return v.map(x => x / l); }, fw = n([Tg[0] - C[0], Tg[1] - C[1], Tg[2] - C[2]]), rt = n([fw[2], 0, -fw[0]]), up = [rt[1] * fw[2] - rt[2] * fw[1], rt[2] * fw[0] - rt[0] * fw[2], rt[0] * fw[1] - rt[1] * fw[0]].map(x => -x), f = Math.min(H * 1.12, W * .74) * (G.narrow ? 1.22 : 1), cx = W / 2, cy = H * (G.narrow ? .66 : .4);
  return p => { const v = [p[0] - C[0], p[1] - C[1], p[2] - C[2]], z = v[0] * fw[0] + v[1] * fw[1] + v[2] * fw[2]; return [cx + (v[0] * rt[0] + v[2] * rt[2]) / z * f, cy - (v[0] * up[0] + v[1] * up[1] + v[2] * up[2]) / z * f, z, f / z]; }; }
function frame(t) {
  frameRequest = 0;
  if (!G || !visible || document.hidden) return;
  if (!still) {
    scheduleHedgeFundFrame();
    if (previousPaint !== undefined && t - previousPaint < 28) return;
    if (previousPaint !== undefined) sceneSeconds += Math.min(t - previousPaint, 64) / 1000;
  }
  previousPaint = t;
  const T = still ? 3 : sceneSeconds, g = cv.getContext("2d"); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); for (let k = 0; k < 8; k++) { const w = hot < 0 ? 1 : hot === k ? 2 : .12; lit[k] = still ? w : lit[k] + (w - lit[k]) * .12; }
  yaw += (ty + (still ? 0 : Math.sin(T * .13) * .1) - yaw) * .05; pit += (tp - pit) * .05; const P = camera(T); g.globalCompositeOperation = "lighter";
  // the ground: meridians and parallels, the land as points, the outlines over them
  g.lineWidth = .6; g.strokeStyle = "rgba(236,240,244,.075)"; g.beginPath(); for (let k = 0; k <= 12; k++) { const a = P(G3(k / 12, 0)), b = P(G3(k / 12, 1)); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); } for (const la of [-40, -20, 0, 20, 40, 60, 80]) { const v = (la + 56) / 136, a = P(G3(0, v)), b = P(G3(1, v)); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); } g.stroke();
  for (let k = 0; k < LAND.length; k += 2) { const a = P(G3(LAND[k], LAND[k + 1])), sz = Math.max(.7, Math.min(2.2, a[3] / 62)); g.fillStyle = `rgba(214,222,232,${Math.min(.5, .1 + a[3] / 420)})`; g.fillRect(a[0] - sz / 2, a[1] - sz / 2, sz, sz); }
  g.lineWidth = .7; for (const c of COAST) { const m = P(G3(c[0], c[1])); g.strokeStyle = `rgba(236,240,244,${Math.min(.34, .05 + m[3] / 520)})`; g.beginPath(); g.moveTo(m[0], m[1]); for (let k = 2; k < c.length; k += 2) { const q = P(G3(c[k], c[k + 1])); Math.abs(c[k] - c[k - 2]) > .3 ? g.moveTo(q[0], q[1]) : g.lineTo(q[0], q[1]); } g.stroke(); }
  for (const p of DUST) { if (p[0] < 0 || p[0] > 1 || p[1] < 0 || p[1] > 1) continue; const a = P(G3(p[0], p[1])); g.fillStyle = `rgba(${COL[p[2]]},${Math.min(1, (.25 + p[3] * .6) * lit[p[2]] * (.7 + .3 * Math.sin(T * 1.4 + p[4])))})`; const s = (p[3] > .93 ? 2 : 1.1) * Math.min(1.6, a[3] / 60); g.fillRect(a[0], a[1], s, s); }
  const HP = HOT.map(p => G3(p[0], p[1])), AP = SRC.map((o, i) => still ? o.p : [o.p[0] + Math.sin(T * .17 * (1 + i * .13) + i * 2) * .8, o.p[1] + Math.sin(T * .5 + i * 1.7) * .08, o.p[2] + Math.cos(T * .13 * (1 + i * .17) + i) * .8]), EM = AP.map(p => [p[0], p[1] - .3, p[2]]);
  // the agents travel; the strands, in space: out of each agent, down through the air, onto its place on the ground
  for (const f of STR) { const e = EM[f.si], q = HP[f.ti], drop = e[1] - q[1], p0 = P(e), p3 = P([q[0] + f.c * .22, q[1], q[2] + f.e * .22]), p1 = P([e[0] + f.a * .7, e[1] - drop * .45, e[2] + f.b * .7]), p2 = P([q[0] + (e[0] - q[0]) * .2 + f.b * .5, q[1] + drop * .5 + f.a * .3, q[2] + (e[2] - q[2]) * .2 + f.e * .5]);
    const beat = still ? 1 : .72 + .28 * Math.sin(T * 1.9 - f.si * .9 + f.ph * 1.2); g.strokeStyle = `rgba(${COL[f.ti]},${Math.min(.9, f.al * lit[f.ti] * beat)})`; g.lineWidth = f.w; g.beginPath(); g.moveTo(p0[0], p0[1]); g.bezierCurveTo(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]); g.stroke();
    if (!still && f.w > 1) { const u = (T * PULSE + f.si * .17 + f.ph * .25) % 1, r = 1 - u, bx = r * r * r * p0[0] + 3 * r * r * u * p1[0] + 3 * r * u * u * p2[0] + u * u * u * p3[0], by = r * r * r * p0[1] + 3 * r * r * u * p1[1] + 3 * r * u * u * p2[1] + u * u * u * p3[1], gr = g.createRadialGradient(bx, by, 0, bx, by, 4.5); gr.addColorStop(0, `rgba(255,255,255,${Math.min(1, .9 * lit[f.ti])})`); gr.addColorStop(.3, `rgba(${COL[f.ti]},${Math.min(.8, .6 * lit[f.ti])})`); gr.addColorStop(1, `rgba(${COL[f.ti]},0)`); g.fillStyle = gr; g.fillRect(bx - 5, by - 5, 10, 10); } }
  // where each lands, and its tie to its section at the foot of the page
  for (let i = 0; i < 8; i++) { const a = P(HP[i]), tt = G.ty[i], on = hot === i, rr = (on ? 1.1 : .75) * a[3], rg = g.createRadialGradient(a[0], a[1], 0, a[0], a[1], rr); rg.addColorStop(0, `rgba(255,255,255,${Math.min(.6, .2 * lit[i])})`); rg.addColorStop(.25, `rgba(${COL[i]},${Math.min(.6, .2 * lit[i])})`); rg.addColorStop(1, `rgba(${COL[i]},0)`); g.save(); g.translate(a[0], a[1]); g.scale(1, .34); g.translate(-a[0], -a[1]); g.fillStyle = rg; g.fillRect(a[0] - rr, a[1] - rr, rr * 2, rr * 2); g.restore();
    const pu = still ? .5 : (T * PULSE + i * .13) % 1; g.strokeStyle = `rgba(${COL[i]},${(1 - pu) * Math.min(1, lit[i])})`; g.lineWidth = 1; g.beginPath(); g.ellipse(a[0], a[1], (4 + pu * 26) * a[3] / 60, (4 + pu * 26) * a[3] / 60 * .34, 0, 0, TAU); g.stroke();
    if (!G.narrow) { g.setLineDash([2, 4]); g.strokeStyle = `rgba(${COL[i]},${Math.min(.8, .42 * lit[i])})`; g.beginPath(); g.moveTo(tt[0], tt[1] - 6); g.lineTo(a[0], a[1]); g.stroke(); g.setLineDash([]); g.fillStyle = `rgba(${COL[i]},${Math.min(1, lit[i])})`; g.beginPath(); g.arc(tt[0], tt[1] - 7, 2.5, 0, TAU); g.fill(); } }
  // the light blooms; the things themselves stay sharp
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); for (const [bl, al] of G.narrow ? [[3, .4]] : [[3, .45], [18, .22]]) { g.filter = `blur(${bl * d}px)`; g.globalAlpha = al; g.drawImage(cv, 0, 0); } g.filter = "none"; g.globalAlpha = 1; g.restore();
  // the agents: a point of light inside three thin rings, and a dial round it that sweeps as it reads
  SRC.map((o, i) => [o, i, P(AP[i])]).sort((a, b) => b[2][2] - a[2][2]).forEach(([o, i, c]) => { const a = hot < 0 || o.to.includes(hot) ? 1 : .22, ctr = AP[i], C2 = P(ctr), tint = COL[o.to[0]], R = .3, busy = still ? .6 : .5 + .5 * Math.max(0, Math.sin(T * PULSE * TAU - i * 1.07));
    g.globalCompositeOperation = "lighter"; let gr = g.createRadialGradient(C2[0], C2[1], 0, C2[0], C2[1], C2[3] * .8); gr.addColorStop(0, `rgba(${tint},${.16 * a})`); gr.addColorStop(1, `rgba(${tint},0)`); g.fillStyle = gr; g.fillRect(C2[0] - C2[3], C2[1] - C2[3], C2[3] * 2, C2[3] * 2);
    { const gp = P([ctr[0], 0, ctr[2]]), bt = P([ctr[0], ctr[1] - .34, ctr[2]]); g.setLineDash([2, 3]); g.strokeStyle = `rgba(242,243,243,${.5 * a})`; g.lineWidth = 1; g.beginPath(); g.moveTo(bt[0], bt[1]); g.lineTo(gp[0], gp[1]); g.stroke(); g.setLineDash([]); g.strokeStyle = `rgba(${tint},${.55 * a})`; g.beginPath(); for (let k = 0; k <= 40; k++) { const q = P([ctr[0] + Math.cos(k / 40 * TAU) * .3, 0, ctr[2] + Math.sin(k / 40 * TAU) * .3]); k ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); } g.stroke(); g.fillStyle = `rgba(255,255,255,${.8 * a})`; g.fillRect(gp[0] - 1, gp[1] - 1, 2, 2); }
    const dial = (th, rr, dy) => P([ctr[0] + Math.cos(th) * rr, ctr[1] + (dy || 0), ctr[2] + Math.sin(th) * rr]), sw = still ? 1 : T * .5 + i;
    g.lineWidth = .8; g.strokeStyle = `rgba(242,243,243,${.22 * a})`; g.beginPath(); for (let k = 0; k <= 72; k++) { const q = dial(k / 72 * TAU, R * 1.55); k ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); } g.stroke();
    g.beginPath(); for (let k = 0; k < 48; k++) { const th = k / 48 * TAU, q0 = dial(th, R * 1.55), q1 = dial(th, R * (k % 4 ? 1.62 : 1.72)); g.moveTo(q0[0], q0[1]); g.lineTo(q1[0], q1[1]); } g.stroke();
    g.strokeStyle = `rgba(${tint},${.95 * a})`; g.lineWidth = 1.4; g.beginPath(); for (let k = 0; k <= 16; k++) { const q = dial(sw + k / 16 * 1.1, R * 1.55); k ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); } g.stroke();
    for (let r = 0; r < 3; r++) { const ax = r * 2.1 + i, tl = .5 + r * .9 + (still ? 0 : T * (.2 + r * .09) * (r % 2 ? -1 : 1)), ca = Math.cos(ax), sa = Math.sin(ax), ct = Math.cos(tl), st = Math.sin(tl), rr = R * (1 - r * .2), pt = th => { const x = Math.cos(th) * rr, y = Math.sin(th) * rr, y2 = y * ct, z2 = y * st; return P([ctr[0] + x * ca - z2 * sa, ctr[1] + y2, ctr[2] + x * sa + z2 * ca]); };
      g.strokeStyle = `rgba(242,243,243,${(r ? .38 : .7) * a})`; g.lineWidth = .8; g.beginPath(); for (let k = 0; k <= 56; k++) { const q = pt(k / 56 * TAU); k ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); } g.stroke();
      const e = pt((still ? r : T * (.9 + r * .3)) + r * 2); g.fillStyle = `rgba(${tint},${a})`; g.beginPath(); g.arc(e[0], e[1], 1.8, 0, TAU); g.fill(); }
    const cr = 3 + busy * 1.2; gr = g.createRadialGradient(C2[0], C2[1], 0, C2[0], C2[1], cr * 3.2); gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(.3, `rgba(255,255,255,${.9 * a})`); gr.addColorStop(.36, `rgba(${tint},${.4 * a})`); gr.addColorStop(1, `rgba(${tint},0)`); g.fillStyle = gr; g.fillRect(C2[0] - cr * 3.2, C2[1] - cr * 3.2, cr * 6.4, cr * 6.4);
    g.globalCompositeOperation = "source-over"; const L = slabs[i], right = C2[0] > W * .8, off = C2[3] * R * 1.72 + (G.narrow ? 8 : 16); g.strokeStyle = `rgba(242,243,243,${.3 * a})`; g.lineWidth = 1; g.beginPath(); g.moveTo(C2[0] + (right ? -1 : 1) * (off - 12), C2[1]); g.lineTo(C2[0] + (right ? -1 : 1) * (off - 4), C2[1]); g.stroke();
    L.style.left = right ? "auto" : C2[0] + off + "px"; L.style.right = right ? W - C2[0] + off + "px" : "auto"; L.style.textAlign = right ? "right" : "left"; L.style.top = C2[1] - (G.narrow ? 9 : 19) + G.oy + "px"; }); }
addEventListener("pointermove", e => { if (still || e.pointerType === "touch") return; ty = (e.clientX / innerWidth - .5) * .4; tp = .5 + (e.clientY / innerHeight - .5) * .14; }, { passive: true });
addEventListener("resize", size); (document.fonts ? document.fonts.ready : Promise.resolve()).then(size); size();
})();
