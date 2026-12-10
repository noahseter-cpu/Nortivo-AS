(function() {
  "use strict";
  var I = document.querySelector(".pu");
  if (!I) return;
  var mt = "/api/crypto-pulse", C = matchMedia("(prefers-reduced-motion: reduce)").matches, l = "242,243,243", at = "255,176,72", F = [[0, [120, 132, 150], 0.38], [0.55, [255, 176, 72], 0.8], [0.85, [255, 217, 154], 0.95], [1, [255, 244, 228], 1]], rt = C ? 360 : 1050, R = I.querySelector(".pu__c"), e = R.getContext("2d"), v = 0, T = 0, x = function(t) {
    return I.querySelector(t);
  }, _ = function(t, r, i) {
    return t + (r - t) * i;
  }, G = function(t) {
    return 1 - Math.pow(1 - t, 3);
  }, it = function() {
    return Math.sqrt(-2 * Math.log(Math.random() || 1e-9)) * Math.cos(6.283 * Math.random());
  }, b = function(t) {
    return Math.round(t).toLocaleString("en-US");
  }, P = function(t) {
    return (t >= 10 ? t.toFixed(0) : t >= 1 ? t.toFixed(1) : t.toFixed(2)) + " sat/vB";
  }, z = function(t) {
    var r = t / 1e8;
    return (r >= 100 ? b(r) : r >= 1 ? r.toFixed(2) : r >= 0.01 ? r.toFixed(3) : r.toFixed(5)) + " BTC";
  }, n = { lights: [], seen: {}, chain: [], height: 0, last: 0, bands: null, total: 0, depth: 0, cut: 0, fly: null, paused: false, hover: null, ok: false };
  function xt(t) {
    for (var r = 1; r < F.length; r++) if (t <= F[r][0]) {
      var i = F[r - 1], o = F[r], s = (t - i[0]) / (o[0] - i[0]);
      return [i[1].map(function(h, c) {
        return Math.round(_(h, o[1][c], s));
      }).join(","), _(i[2], o[2], s)];
    }
    return [F[3][1].join(","), 1];
  }
  const pending = new Map();
  let sourceLabel = 'Bitcoin data';
  let loading = false;
  let onscreen = true;
  const status = x('[data-pu="status"]');
  const retry = x('[data-pu="retry"]');
  const recent = x('[data-pu="recent"]');
  if (!e) { St(); return; }

  function canUpdate() {
    return n.ok && !n.paused && !document.hidden && onscreen;
  }

  function y(t) {
    if (pending.has(t)) return pending.get(t);
    const request = fetch(mt + t, { credentials: 'omit', signal: AbortSignal.timeout(8000) }).then(response => {
      if (!response.ok) throw new Error('Bitcoin data temporarily unavailable.');
      sourceLabel = response.headers.get('X-Nortivo-Crypto-Source') === 'local-fixture' ? 'Local fixture' : 'Live snapshots';
      if (n.ok && !n.paused && status.textContent !== sourceLabel) status.textContent = sourceLabel;
      return response.json();
    }).catch(error => {
      if (n.ok && !n.paused && status.textContent !== 'Last available snapshot') status.textContent = 'Last available snapshot';
      throw error;
    }).finally(() => pending.delete(t));
    pending.set(t, request);
    return request;
  }
  function bt() {
    for (var t = n.bands, r = Math.random() * n.total, i = 0; i < t.length - 1 && r > t[i].blockVSize; i++) r -= t[i].blockVSize;
    for (var o = t[i].feeRange, s = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1], h = Math.random(), c = 1; c < s.length - 1 && h > s[c]; ) c++;
    return _(o[c - 1], o[c], (h - s[c - 1]) / (s[c] - s[c - 1]));
  }
  function ot(t) {
    return { fee: bt(), yj: it(), ph: Math.random() * 6.28, r: 1 + Math.random() * 1.1, seed: true, t0: t ? performance.now() : 0, fade: t ? 900 : 0 };
  }
  function X(t) {
    n.bands = t, n.total = t.reduce(function(r, i) {
      return r + i.blockVSize;
    }, 0), n.cut = t[0] ? t[0].feeRange[0] : 0, x("[data-pu=fee]").textContent = t[0] ? P(n.cut) : "\u2014", x("[data-pu=pays]").textContent = t[0] ? z(t[0].totalFees) : "\u2014";
  }
  function Y(t) {
    n.depth = Math.max(1, Math.ceil(t.vsize / 1e6)), x("[data-pu=wait]").textContent = b(t.count);
  }
  function yt(t) {
    t = t.slice().sort(function(i, o) {
      return i.height - o.height;
    }), n.chain = t.slice(-10).map(function(i) {
      return { h: i.height };
    });
    var r = t[t.length - 1];
    return n.height = r.height, n.last = r.timestamp * 1e3, x("[data-pu=h]").textContent = b(n.height), r;
  }
  function st(t) {
    var r = t.extras && t.extras.pool ? t.extras.pool.name : "a miner", i = t.extras ? t.extras.reward : 0, o = t.extras ? t.extras.totalFees : 0;
    x(".pu__news").textContent = `Block ${b(t.height)} found by ${r}. ${b(t.tx_count)} transactions${i ? `, with ${z(o)} in fees.` : '.'}`;
  }
  function Mt() {
    if (loading || n.ok) return;
    loading = true;
    retry.hidden = true;
    status.textContent = 'Loading snapshots';
    Promise.all([y("/v1/fees/mempool-blocks"), y("/mempool"), y("/v1/blocks")]).then(function(t) {
      X(t[0]), Y(t[1]), st(yt(t[2]));
      for (var r = 0; r < rt; r++) n.lights.push(ot(false));
      n.ok = true;
      I.classList.add('is-live');
      I.classList.remove('is-failed');
      status.textContent = sourceLabel;
      x('.pu__pause').hidden = false;
      H(true);
      Lt();
    }).catch(St).finally(() => { loading = false; });
  }
  function St() {
    I.classList.add('is-failed');
    status.textContent = 'Bitcoin feed unavailable';
    retry.hidden = !e;
    if (!e) x('.lv-fail').textContent = 'This browser cannot draw the Bitcoin pulse. See Mempool for the data.';
    x('.pu__news').textContent = '';
  }
  function H(t) {
    !canUpdate() || y("/mempool/recent").then(function(r) {
      if (!canUpdate()) return;
      const items = r.slice(0, 8).flatMap(tx => {
        if (!/^[a-f0-9]{64}$/.test(tx.txid)) return [];
        const row = document.createElement('li');
        const link = document.createElement('a');
        link.href = 'https://mempool.space/tx/' + tx.txid;
        link.textContent = tx.txid.slice(0, 8) + '…' + tx.txid.slice(-4);
        row.append(link, ' · ' + P(tx.fee / tx.vsize) + ' · ' + b(tx.vsize) + ' vB');
        return [row];
      });
      if (items.length) recent.replaceChildren(...items);
      r.reverse().forEach(function(o, s) {
        if (!n.seen[o.txid]) {
          n.seen[o.txid] = 1;
          for (var h = o.fee / o.vsize, c = -1, g = 1e9, M = 0; M < n.lights.length; M++) {
            var j = n.lights[M];
            if (j.seed && !j.gone) {
              var w = Math.abs(Math.log((j.fee + 0.01) / (h + 0.01)));
              w < g && (g = w, c = M);
            }
          }
          var S = { id: o.txid, fee: h, vb: o.vsize, sats: o.value, yj: it(), ph: Math.random() * 6.28, r: Math.max(1, Math.min(4.6, 0.9 + Math.sqrt(o.value / 1e8) * 1.6)), t0: performance.now() + (t ? 0 : s * 250), fall: C || t ? 0 : 1300 };
          c >= 0 ? (S.rkS = n.lights[c].rkS, n.lights[c] = S) : n.lights.push(S);
        }
      });
      var i = Object.keys(n.seen);
      i.length > 4e3 && i.slice(0, 2e3).forEach(function(o) {
        delete n.seen[o];
      });
    }).catch(function() {
    });
  }
  function $() {
    !canUpdate() || n.fly || y("/blocks/tip/height").then(function(t) {
      if (canUpdate() && t > n.height) return Promise.all([y("/v1/blocks"), y("/v1/fees/mempool-blocks"), y("/mempool")]).then(function(r) {
        var i = r[0].slice().sort(function(o, s) {
          return s.height - o.height;
        })[0];
        if (canUpdate() && i.height > n.height) { kt(i); X(r[1]); Y(r[2]); }
      });
    }).catch(function() {
    });
  }
  function lt() {
    !canUpdate() || n.fly || Promise.all([y("/v1/fees/mempool-blocks"), y("/mempool")]).then(function(t) {
      if (canUpdate()) { X(t[0]); Y(t[1]); }
    }).catch(function() {
    });
  }
  function kt(t) {
    var r = performance.now(), i = n.lights.filter(function(h) {
      return !h.gone;
    }).sort(function(h, c) {
      return c.fee - h.fee;
    }), o = n.bands && n.bands[0] ? n.bands[0].blockVSize / n.total : 0.1, s = Math.max(1, Math.round(i.length * o));
    i.slice(0, s).forEach(function(h) {
      h.gone = true;
    }), n.fly = { t0: r, h: t.height, b: t }, n.height = t.height, n.last = t.timestamp * 1e3, x("[data-pu=h]").textContent = b(n.height), st(t);
  }
  function Ct() {
    n.chain.push({ h: n.fly.h }), n.chain.length > 12 && n.chain.shift();
    for (var t = n.lights.filter(function(r) {
      return !r.gone;
    }); t.length < rt; ) t.push(ot(!C));
    n.lights = t, n.fly = null;
  }
  function ft() {
    var t = Math.min(2, devicePixelRatio || 1), r = R.getBoundingClientRect();
    v = r.width, T = r.height, R.width = Math.round(v * t), R.height = Math.round(T * t), e.setTransform(t, 0, 0, t, 0, 0);
  }
  function Tt() {
    var t = Math.min(260, v * 0.24), r = v - 14;
    return { left: t, right: r, y0: T * 0.6, spread: T * 0.17, fx: function(i) {
      return t + 30 + i * (r - t - 30);
    } };
  }
  function ht(t, r, i, o) {
    e.save(), e.textAlign = o || "left", e.shadowColor = "rgba(0,0,0,.95)", e.shadowBlur = 8, t.forEach(function(s, h) {
      e.font = s[1], e.fillStyle = s[2], e.fillText(s[0], r, i + h * 17), e.fillText(s[0], r, i + h * 17);
    }), e.restore();
  }
  function wt(t) {
    var r = Tt();
    e.clearRect(0, 0, v, T);
    var i = n.fly, o = i ? t - i.t0 : 0, s = i ? Math.max(0, 1 - Math.abs(o - 1700) / 900) : 0, h = e.createLinearGradient(0, 0, v, 0);
    h.addColorStop(0, "rgba(" + l + ",0)"), h.addColorStop(0.25, "rgba(" + l + "," + (0.35 + 0.55 * s) + ")"), h.addColorStop(0.7, "rgba(" + l + "," + (0.12 + 0.3 * s) + ")"), h.addColorStop(1, "rgba(" + l + ",0)"), e.fillStyle = h, e.fillRect(0, r.y0 - 0.5, v, 1), [[18, 0.05], [6, 0.09]].forEach(function(a) {
      var d = a[1] * (1 + 2.5 * s), f = e.createLinearGradient(0, r.y0 - a[0], 0, r.y0 + a[0]);
      f.addColorStop(0, "rgba(" + l + ",0)"), f.addColorStop(0.5, "rgba(" + l + "," + d + ")"), f.addColorStop(1, "rgba(" + l + ",0)"), e.fillStyle = f, e.fillRect(0, r.y0 - a[0], v, a[0] * 2);
    });
    var c = n.lights.filter(function(a) {
      return !a.gone;
    }).sort(function(a, d) {
      return d.fee - a.fee;
    }), g = c.length, M = g - 1, j = n.bands && n.bands[0] ? n.bands[0].blockVSize / n.total : 0.1;
    M = Math.max(0, Math.min(g - 1, Math.round(g * j))), c.forEach(function(a, d) {
      a.rk = d / Math.max(1, g - 1), a.rkS == null && (a.rkS = a.rk), a.rkS += (a.rk - a.rkS) * 0.08;
    });
    var w = r.fx(M / Math.max(1, g - 1));
    (function() {
      var a = r.spread * 2.4, d = Math.max(0.4, (w - r.left) / a);
      e.save(), e.translate(w, r.y0), e.scale(d, 1);
      var f = e.createRadialGradient(0, 0, 0, 0, 0, a);
      f.addColorStop(0, "rgba(" + at + ",.075)"), f.addColorStop(1, "rgba(" + at + ",0)"), e.fillStyle = f, e.beginPath(), e.arc(0, 0, a, 0, 6.29), e.fill(), e.restore();
    })(), e.setLineDash([3, 5]), e.strokeStyle = "rgba(" + l + ",.35)", e.beginPath(), e.moveTo(w, 34), e.lineTo(w, T - 40), e.stroke(), e.setLineDash([]), e.font = "500 13px Inter, sans-serif", e.fillStyle = "rgb(" + l + ")", e.textAlign = "right", e.fillText("Next block", w - 8, 30), e.font = "13px Inter, sans-serif", e.fillStyle = "rgba(" + l + ",.62)", e.textAlign = "left", e.fillText("Waiting \xB7 " + n.depth + (n.depth === 1 ? " block" : " blocks") + " deep", w + 8, 30), e.fillStyle = "rgba(" + l + ",.45)", e.font = "12px Inter, sans-serif", (v < 640 ? [0, 0.5, 1] : [0.02, 0.25, 0.5, 0.75, 0.98]).forEach(function(a) {
      var d = c[Math.round(a * (g - 1))];
      if (d) {
        var f = r.fx(a);
        e.fillRect(f, T - 30, 1, 5), e.textAlign = a === 0 ? "left" : a === 1 ? "right" : "center", e.fillText(P(d.fee), f, T - 12);
      }
    }), v >= 640 && (e.textAlign = "left", e.fillText("\u2190 pays more", r.left - 120, T - 12));
    var S = r.left - 34, L = r.y0;
    if (e.globalCompositeOperation = "lighter", n.lights.forEach(function(a) {
      var d = a.rkS == null ? 0.5 : a.rkS, f = r.fx(d) + Math.sin(t / 2400 + a.ph) * 2.2, k = r.y0 + a.yj * r.spread * 0.85 + Math.cos(t / 3100 + a.ph) * 2, gt = xt(1 - d), U = gt[0], E = gt[1], V = a.r;
      if (!(t < a.t0)) {
        if (a.fade && t - a.t0 < a.fade && (E *= (t - a.t0) / a.fade), a.fall && t - a.t0 < a.fall) {
          var A = G((t - a.t0) / a.fall), tt = _(f + 120, f, A), et = _(-20, k, A);
          e.strokeStyle = "rgba(" + U + "," + 0.55 * (1 - A) + ")", e.lineWidth = V * 0.9, e.beginPath(), e.moveTo(tt + 34 * (1 - A), et - 70 * (1 - A)), e.lineTo(tt, et), e.stroke(), f = tt, k = et, E = Math.min(1, E + 0.4 * (1 - A));
        }
        if (a.gone) {
          if (!i) return;
          var p = C ? 1 : G(Math.min(1, o / 1300)), vt = S + a.yj * 5 % 12, pt = L + a.ph * 3 % 12 - 6, Rt = (f + vt) / 2, Et = Math.min(k, pt) - 60 - a.ph * 13 % 50;
          if (f = (1 - p) * (1 - p) * f + 2 * (1 - p) * p * Rt + p * p * vt, k = (1 - p) * (1 - p) * k + 2 * (1 - p) * p * Et + p * p * pt, E *= 1 - Math.max(0, (o - 1100) / 400), E <= 0) return;
        }
        if (a.sx = f, a.sy = k, V > 1.6) {
          var nt = e.createRadialGradient(f, k, 0, f, k, V * 4);
          nt.addColorStop(0, "rgba(" + U + "," + E * 0.28 + ")"), nt.addColorStop(1, "rgba(" + U + ",0)"), e.fillStyle = nt, e.beginPath(), e.arc(f, k, V * 4, 0, 6.29), e.fill();
        }
        e.fillStyle = a === n.hover ? "rgb(" + l + ")" : "rgba(" + U + "," + E + ")", e.beginPath(), e.arc(f, k, V, 0, 6.29), e.fill();
      }
    }), e.globalCompositeOperation = "source-over", n.lights.filter(function(a) {
      return !a.seed && !a.gone && a.sats >= 2e9 && a.sx != null && !(a.fall && t - a.t0 < a.fall);
    }).sort(function(a, d) {
      return d.sats - a.sats;
    }).reduce(function(a, d) {
      return a.length < (v < 640 ? 2 : 4) && a.every(function(f) {
        return Math.abs(f.sx - d.sx) > 80 || Math.abs(f.sy - d.sy) > 30;
      }) && a.push(d), a;
    }, []).forEach(function(a) {
      e.strokeStyle = "rgba(" + l + ",.45)", e.lineWidth = 1, e.beginPath(), e.arc(a.sx, a.sy, a.r + 7 + (C ? 0 : Math.sin(t / 700 + a.ph) * 1.5), 0, 6.29), e.stroke(), ht([[b(a.sats / 1e8) + " BTC", "600 12px Inter, sans-serif", "rgb(" + l + ")"]], Math.max(34, Math.min(v - 34, a.sx)), a.sy - a.r - 13, "center");
    }), n.hover && n.hover.sx != null && !n.hover.gone) {
      var m = n.hover, ct = m.sx < v - 190;
      e.strokeStyle = "rgba(" + l + ",.9)", e.lineWidth = 1, e.beginPath(), e.arc(m.sx, m.sy, m.r + 5, 0, 6.29), e.stroke(), ht(m.seed ? [["In the queue", "600 13px Inter, sans-serif", "rgb(" + l + ")"], ["about " + P(m.fee), "12px Inter, sans-serif", "rgba(" + l + ",.75)"]] : [[z(m.sats), "600 13px Inter, sans-serif", "rgb(" + l + ")"], [P(m.fee) + " \xB7 " + (m.fee >= n.cut ? "next block" : "waiting"), "12px Inter, sans-serif", "rgba(" + l + ",.75)"]], m.sx + (ct ? 14 : -14), m.sy - 4, ct ? "left" : "right");
    }
    for (var u = 34, W = 12, Q = i ? G(Math.max(0, Math.min(1, (o - 1500) / 900))) : 0, Z = n.chain.length - 1, B = 0; Z >= 0; Z--, B++) {
      var D = S - u / 2 - (B + Q) * (u + W) - u - W, O = Math.max(0, 1 - B * 0.14);
      D < -u || (e.strokeStyle = "rgba(" + l + "," + 0.55 * O + ")", e.lineWidth = 1, e.strokeRect(D, L - u / 2, u, u), e.fillStyle = "rgba(" + l + "," + (B === 0 ? 0.22 : 0.07) * O + ")", e.fillRect(D, L - u / 2, u, u), B < 4 && (e.fillStyle = "rgba(" + l + "," + 0.6 * O + ")", e.font = "11px Inter, sans-serif", e.textAlign = "center", e.fillText(b(n.chain[Z].h), D + u / 2, L + u / 2 + 16)), B < n.chain.length - 1 && (e.fillStyle = "rgba(" + l + "," + 0.3 * O + ")", e.fillRect(D + u, L - 0.5, W, 1)));
    }
    if (i) {
      var ut = C ? 1 : G(Math.max(0, Math.min(1, (o - 900) / 700))), K = u * ut;
      if (e.shadowColor = "rgba(" + l + ",.9)", e.shadowBlur = C ? 0 : 28 * (1 - Math.max(0, (o - 1800) / 800)), e.fillStyle = "rgba(" + l + "," + 0.85 * ut + ")", e.fillRect(S - K / 2 - Q * (u + W), L - K / 2, K, K), e.shadowBlur = 0, !C && o > 1500 && o < 3200) {
        var q = (o - 1500) / 1700;
        e.strokeStyle = "rgba(" + l + "," + 0.5 * (1 - q) + ")", e.lineWidth = 1.2, e.beginPath(), e.ellipse(S - Q * (u + W), L, 20 + q * 260, 8 + q * 60, 0, 0, 6.29), e.stroke();
      }
      o > (C ? 1200 : 2600) && Ct();
    } else e.setLineDash([2, 4]), e.strokeStyle = "rgba(" + l + ",.3)", e.strokeRect(S - u / 2, L - u / 2, u, u), e.setLineDash([]), e.fillStyle = "rgba(" + l + ",.5)", e.font = "11px Inter, sans-serif", e.textAlign = "center", e.fillText(b(n.height + 1), S, L + u / 2 + 16);
    var dt = Math.max(0, Math.floor((Date.now() - n.last) / 1e3));
    x("[data-pu=clock]").textContent = Math.floor(dt / 60) + ":" + String(dt % 60).padStart(2, "0");
  }
  let frame = 0;
  let renderTimer = 0;
  function syncAnimation() {
    if (canUpdate()) {
      if (!frame && !renderTimer) frame = requestAnimationFrame(render);
    } else {
      cancelAnimationFrame(frame);
      clearTimeout(renderTimer);
      frame = renderTimer = 0;
    }
  }
  function render(timestamp) {
    frame = 0;
    if (!canUpdate()) return;
    wt(timestamp);
    if (C) {
      renderTimer = setTimeout(() => { renderTimer = 0; syncAnimation(); }, 1000);
    } else {
      syncAnimation();
    }
  }
  function Lt() {
    ft();
    syncAnimation();
    setInterval(H, 6000);
    setInterval($, 15_000);
    setInterval(lt, 30_000);
  }
  R.addEventListener("pointermove", function(t) {
    var r = R.getBoundingClientRect(), i = t.clientX - r.left, o = t.clientY - r.top, s = null, h = 144;
    n.lights.forEach(function(g) {
      if (!(g.sx == null || g.gone)) {
        var M = (g.sx - i) * (g.sx - i) + (g.sy - o) * (g.sy - o);
        M < h && (h = M, s = g);
      }
    }), n.hover = s;
    var c = x(".pu__read");
    c.textContent = s ? 'A queued transaction at about ' + P(s.fee) + '.' : 'Point at a light to read its transaction.';
    if (s && !s.seed && /^[a-f0-9]{64}$/.test(s.id)) {
      const link = document.createElement('a');
      link.href = 'https://mempool.space/tx/' + s.id;
      link.textContent = s.id.slice(0, 6) + '…' + s.id.slice(-4);
      c.replaceChildren('Transaction ', link, ' · moves ' + z(s.sats) + ' · pays ' + P(s.fee) + ' · ' + b(s.vb) + ' vB');
    }
  }), R.addEventListener("pointerleave", function() {
    n.hover = null;
  });
  x('.pu__pause').addEventListener('click', event => {
    n.paused = !n.paused;
    event.currentTarget.textContent = n.paused ? 'Resume' : 'Pause';
    I.classList.toggle('is-paused', n.paused);
    status.textContent = n.paused ? 'Paused' : sourceLabel;
    syncAnimation();
    if (!n.paused) { H(); $(); lt(); }
  });
  retry.addEventListener('click', Mt);
  document.addEventListener('visibilitychange', () => {
    syncAnimation();
    if (canUpdate()) { H(); $(); lt(); }
  });
  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver(([entry]) => {
      onscreen = entry.isIntersecting;
      syncAnimation();
    }, { rootMargin: '100px' }).observe(I);
  }
  addEventListener('resize', () => { if (n.ok) { ft(); if (!canUpdate() && !document.hidden) wt(performance.now()); } });
  Mt();
})();
