(function() {
  "use strict";
  var f = document.querySelector(".lq");
  if (!f) return;
  var St = "wss://fstream.binance.com/market/stream?streams=!forceOrder@arr/btcusdt@markPrice@1s", k = matchMedia("(prefers-reduced-motion: reduce)").matches, v = "242,243,243", G = "255,176,72", V = "143,200,255", w = 3e5, I = f.querySelector(".lq__c"), n = I.getContext("2d"), F = 0, C = 0, x = function(t) {
    return f.querySelector(t);
  }, wt = function(t, r, l) {
    return t + (r - t) * l;
  }, qt = function(t) {
    return 1 - Math.pow(1 - t, 3);
  }, $ = function(t) {
    return Math.round(t).toLocaleString("en-US");
  }, S = function(t) {
    return t >= 1e6 ? "$" + (t / 1e6).toFixed(2) + "M" : t >= 1e3 ? "$" + (t / 1e3).toFixed(1) + "K" : "$" + Math.round(t);
  }, a = { L: { ev: [], px: [] }, rp: null, ev: [], px: [], filter: "all", hover: null, since: Date.now(), ws: null, tries: 0, last: 0 }, q = f.querySelector(".lq__feed ol"), A = function(t) {
    return a.filter === "all" || (a.filter === "other" ? ["BTC", "ETH", "SOL"].indexOf(t.c) < 0 : t.c === a.filter);
  };
  function _t(t) {
    return t.replace(/(USDT|USDC|BUSD|USD)(_\d+)?$/, "").replace(/^1000+/, "").replace(/^1M/, "") || t;
  }
  function it(t, r) {
    for (var l = t.length - 1; l >= 0; l--) if (t[l].t <= r) return t[l].p;
    return t.length ? t[0].p : null;
  }
  function Et(t) {
    return it(a.L.px, t);
  }
  const mode = x('[data-lq="mode"]');
  const liveControl = x('[data-lq="enable"]');
  const status = x('[data-lq="status"]');
  const localPreview = /(?:^|\.)localhost$/.test(location.hostname);
  const codes = /^[A-Z0-9]{1,25}$/;
  const replayIds = new Set();
  let liveEnabled = false;
  let retryTimer = 0;
  let heartbeat = 0;
  let replayRequest = 0;
  let frame = 0;
  let renderTimer = 0;
  if (!n) {
    status.textContent = 'This browser cannot draw the chart.';
    return;
  }
  if (localPreview) {
    liveControl.hidden = true;
    status.textContent = 'Local preview · Archived replays';
  }

  function updateStatus(label) {
    if (!a.rp && mode.textContent !== label) mode.textContent = label;
    if (!localPreview && status.textContent !== label) status.textContent = label;
  }

  function stopSocket() {
    clearInterval(heartbeat);
    clearTimeout(retryTimer);
    const socket = a.ws;
    a.ws = null;
    if (!socket) return;
    socket.onopen = socket.onclose = socket.onmessage = socket.onerror = null;
    socket.close();
  }

  function lt() {
    if (!liveEnabled || document.hidden || a.rp || a.ws || localPreview) return;
    updateStatus('Connecting to Binance');
    let socket;
    try { socket = new WebSocket(St); } catch { st(); return; }
    a.ws = socket;
    let lastMessage = Date.now();
    heartbeat = setInterval(() => {
      if (Date.now() - lastMessage > 15_000) socket.close();
    }, 5000);
    socket.onmessage = event => {
      if (a.ws !== socket || typeof event.data !== 'string' || event.data.length > 4096) return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      const data = message?.data;
      const now = Date.now();
      if (message?.stream === 'btcusdt@markPrice@1s' && data?.e === 'markPriceUpdate' && data.s === 'BTCUSDT') {
        const price = Number(data.p);
        if (!Number.isFinite(price) || price <= 0 || price > 1e9) return;
        a.L.px.push({ t: now, p: price });
        if (a.L.px.length > 400) a.L.px.shift();
        a.last = now;
        lastMessage = now;
        a.tries = 0;
        f.classList.add('is-live');
        f.classList.remove('is-failed', 'is-waiting');
        updateStatus('Binance connected');
      } else if (message?.stream === '!forceOrder@arr' && data?.e === 'forceOrder') {
        const order = data.o;
        if (!order || !['SELL', 'BUY'].includes(order.S) || !/^[A-Z0-9]{1,22}(USDT|USDC)$/.test(order.s)) return;
        const value = Number(order.z) * Number(order.ap);
        const price = Number(order.ap);
        const mark = Et(now);
        if (!Number.isFinite(value) || value <= 0 || value > 1e12 || mark === null) return;
        const coin = _t(order.s);
        if (!codes.test(coin)) return;
        const item = { t: now, born: performance.now(), p: mark, side: order.S === 'SELL' ? 'L' : 'S', v: value, c: coin, at: price };
        a.L.ev.push(item);
        if (a.L.ev.length > 1200) a.L.ev.shift();
        j(item);
      }
    };
    socket.onclose = () => {
      if (a.ws !== socket) return;
      stopSocket();
      f.classList.remove('is-live');
      st();
    };
    socket.onerror = () => socket.close();
    drawNext();
  }

  function st() {
    if (!liveEnabled || document.hidden || a.rp) return;
    if (++a.tries > 4) {
      f.classList.add('is-failed');
      updateStatus('Binance unavailable');
      liveEnabled = false;
      liveControl.textContent = 'Retry Binance';
      liveControl.setAttribute('aria-pressed', 'false');
      return;
    }
    updateStatus('Reconnecting to Binance');
    f.classList.add('is-waiting');
    retryTimer = setTimeout(lt, Math.min(15_000, 1500 * 2 ** a.tries));
  }
  function j(t) {
    if (A(t)) {
      var r = document.createElement("li"), l = new Date(t.t);
      for (t.v >= 1e6 && (r.className = "is-big"), r.innerHTML = '<span class="lq__t">' + l.toTimeString().slice(0, 8) + "</span><span>" + t.c.replace(/[<&]/g, "") + '</span><span class="lq__sd lq__sd--' + t.side + '">' + (t.side === "L" ? "Long" : "Short") + '</span><span class="lq__v">' + S(t.v) + "</span>", q.insertBefore(r, q.firstChild); q.children.length > 40; ) q.removeChild(q.lastChild);
    }
  }
  function ot() {
    var t = Math.min(2, devicePixelRatio || 1), r = I.getBoundingClientRect();
    F = r.width, C = r.height, I.width = Math.round(F * t), I.height = Math.round(C * t), n.setTransform(t, 0, 0, t, 0, 0);
  }
  function P(t, r, l, o) {
    n.save(), n.textAlign = o || "left", n.shadowColor = "rgba(0,0,0,.95)", n.shadowBlur = 8, t.forEach(function(i, d) {
      n.font = i[1], n.fillStyle = i[2], n.fillText(i[0], r, l + d * 17), n.fillText(i[0], r, l + d * 17);
    }), n.restore();
  }
  function Tt(t) {
    var r = Date.now();
    a.L.px = a.L.px.filter(function(e) {
      return r - e.t < w + 4e3;
    }), a.L.ev = a.L.ev.filter(function(e) {
      return r - e.t < w + 4e3;
    }), a.rp && At(t);
    var l = a.rp || a.L, o = a.rp ? a.rp.now : r;
    a.ev = l.ev, a.px = l.px, n.clearRect(0, 0, F, C);
    var i = 30, d = 90, u = C - d - 30, s = F - 96, b = a.px.filter(function(e) {
      return o - e.t < w;
    }), L = function(e) {
      return s - (o - e) / w * s;
    };
    n.font = "12px Inter, sans-serif";
    for (var M = 1; M <= 4; M++) n.fillStyle = "rgba(" + v + ",.45)", n.textAlign = "center", n.fillText("\u2212" + M + " min", L(o - M * 6e4), C - 8);
    if (n.textAlign = "left", n.fillText("now", s + 8, C - 8), !b.length) {
      ct(null, 0, 0, 0, null);
      return;
    }
    var h = 1 / 0, p = -1 / 0;
    b.forEach(function(e) {
      h = Math.min(h, e.p), p = Math.max(p, e.p);
    });
    var et = (p - h) * 0.25 + Math.max(20, h * 4e-4);
    h -= et, p += et;
    for (var D = function(e) {
      return u - (e - h) / (p - h) * (u - i);
    }, rt = Math.pow(10, Math.floor(Math.log10((p - h) / 3))), R = (p - h) / rt > 6 ? rt * 2 : rt, _ = Math.ceil(h / R) * R; _ < p; _ += R) n.fillStyle = "rgba(" + v + ",.08)", n.fillRect(0, D(_), s, 1);
    n.beginPath(), b.forEach(function(e, c) {
      c ? n.lineTo(L(e.t), D(e.p)) : n.moveTo(L(e.t), D(e.p));
    }), [[9, 0.04], [4, 0.1], [1.6, 1]].forEach(function(e) {
      n.strokeStyle = "rgba(" + v + "," + e[1] + ")", n.lineWidth = e[0], n.stroke();
    });
    var dt = b[b.length - 1];
    n.fillStyle = "rgb(" + v + ")", n.beginPath(), n.arc(L(dt.t), D(dt.p), 3.5, 0, 6.29), n.fill();
    var ht = 0, vt = 0, B = null, E = {}, pt = [];
    a.ev.forEach(function(e) {
      if (!(o - e.t > w || !A(e))) {
        e.side === "L" ? ht += e.v : vt += e.v, (!B || e.v > B.v) && (B = e);
        var c = Math.floor((o - e.t) / 1e4);
        E[c] = E[c] || { L: 0, S: 0 }, E[c][e.side] += e.v;
        var m = Math.max(2, Math.min(18, Math.sqrt(e.v) / 40)), g = D(e.p), T = Math.min(1, (t - e.born) / 700);
        !k && T < 1 && (g = wt(i - 30, g, qt(T)));
        var X = e.side === "L" ? G : V, O = Math.min(s - m, L(e.t));
        e.sx = O, e.sy = g, e.r = m, n.fillStyle = "rgba(" + X + "," + (e === a.hover ? 0.3 : 0.09) + ")", n.beginPath(), n.arc(O, g, m, 0, 6.29), n.fill(), n.strokeStyle = "rgba(" + X + "," + (e === a.hover ? 1 : 0.55) + ")", n.lineWidth = 1, n.stroke(), n.fillStyle = "rgb(" + X + ")", n.beginPath(), n.arc(O, g, 1.6, 0, 6.29), n.fill();
        var Y = (t - e.born) / 1800;
        !k && e.v >= 1e6 && Y > 0 && Y < 1 && (n.strokeStyle = "rgba(" + X + "," + 0.35 * (1 - Y) + ")", n.beginPath(), n.arc(O, g, m + Y * 46, 0, 6.29), n.stroke()), e.v >= 1e6 && pt.push({ e, xx: O, y: g, r: m });
      }
    }), pt.sort(function(e, c) {
      return c.e.v - e.e.v;
    }).reduce(function(e, c) {
      return e.length < 3 && e.every(function(m) {
        return Math.abs(m.xx - c.xx) > 90 || Math.abs(m.y - c.y) > 26;
      }) && e.push(c), e;
    }, []).forEach(function(e) {
      P([[S(e.e.v) + " " + e.e.c, "600 12px Inter, sans-serif", "rgb(" + v + ")"]], Math.min(s - 40, e.xx), e.y - e.r - 8, "center");
    });
    for (var N = 24, U = [], mt = 0; mt < N; mt++) U.push({ L: 0, S: 0 });
    a.ev.forEach(function(e) {
      if (!(o - e.t > w || !A(e))) {
        var c = Math.max(0, Math.min(N - 1, Math.floor((e.p - h) / (p - h) * N)));
        U[c][e.side] += e.v;
      }
    });
    var Ot = Math.max.apply(null, [1].concat(U.map(function(e) {
      return Math.sqrt(e.L + e.S);
    }))), gt = (u - i) / N;
    for (U.forEach(function(e, c) {
      var m = u - (c + 1) * gt + gt / 2 - 1, g = Math.sqrt(e.L + e.S) / Ot * 64, T = e.L + e.S ? g * e.L / (e.L + e.S) : 0;
      n.fillStyle = "rgba(" + G + ",.55)", n.fillRect(s + 4, m, T, 2), n.fillStyle = "rgba(" + V + ",.55)", n.fillRect(s + 4 + T, m, g - T, 2);
    }), _ = Math.ceil(h / R) * R; _ < p; _ += R) P([["$" + $(_), "12px Inter, sans-serif", "rgba(" + v + ",.6)"]], s + 8, D(_) + 4);
    var W = { L: 0, S: 0 }, xt = 0, nt = 0;
    a.ev.forEach(function(e) {
      if (A(e)) {
        var c = o - e.t;
        c < 3e4 && (W[e.side] += e.v), c < 6e4 && (xt += e.v), c < w && (nt += e.v);
      }
    });
    var Lt = W.L > W.S ? "L" : "S", bt = W[Lt], at = i + 6;
    if (a.rp && (P([["Replay \xB7 " + tt(a.rp.rec.start) + (a.rp.rec.src ? " \xB7 " + a.rp.rec.src : ""), "700 15px Inter, sans-serif", "rgb(" + v + ")"], [Math.round(a.rp.speed) + "\xD7 faster than it happened", "13px Inter, sans-serif", "rgba(" + v + ",.8)"]], 4, at), at += 48), bt > (a.rp && a.rp.rec.src === "OKX" ? 1e6 : 4e6) && P([["Cascade", "700 15px Inter, sans-serif", "rgb(" + v + ")"], [S(bt) + " of " + (Lt === "L" ? "longs" : "shorts") + " closed in 30 seconds", "13px Inter, sans-serif", "rgba(" + v + ",.8)"]], 4, at), a.hover && a.hover.sx != null) {
      var y = a.hover, Mt = y.sx < s - 200;
      P([[S(y.v) + " " + y.c + " " + (y.side === "L" ? "long" : "short"), "600 13px Inter, sans-serif", "rgb(" + v + ")"], ["closed at $" + (y.at >= 100 ? $(y.at) : y.at.toPrecision(4)), "12px Inter, sans-serif", "rgba(" + v + ",.75)"]], y.sx + (Mt ? y.r + 10 : -y.r - 10), y.sy - 4, Mt ? "left" : "right");
    }
    var H = u + 24 + d / 2;
    n.fillStyle = "rgba(" + v + ",.2)", n.fillRect(0, H, s, 1);
    var J = 1;
    Object.keys(E).forEach(function(e) {
      J = Math.max(J, Math.sqrt(E[e].L), Math.sqrt(E[e].S));
    });
    var z = s / 30, K = Math.max(2, z * 0.28);
    Object.keys(E).forEach(function(e) {
      var c = s - (+e + 1) * z + 1, m = E[e], g = Math.sqrt(m.S) / J * (d / 2 - 4), T = Math.sqrt(m.L) / J * (d / 2 - 4);
      n.fillStyle = "rgba(" + V + ",.75)", n.fillRect(c + K / 2, H - g, z - K, g), n.fillStyle = "rgba(" + G + ",.75)", n.fillRect(c + K / 2, H + 1, z - K, T);
    }), n.fillStyle = "rgba(" + v + ",.5)", n.font = "11px Inter, sans-serif", n.textAlign = "left", n.fillText("Shorts", s + 8, H - 8), n.fillText("Longs", s + 8, H + 16);
    var kt = a.rp ? a.rp.rec.from : a.since, yt = Math.min(5, (o - kt) / 6e4), Ft = yt >= 2 && nt ? xt / (nt / yt) : 0;
    ct(b, ht, vt, Ft, B);
  }
  function ct(t, r, l, o, i) {
    var d = !a.rp && Date.now() - a.since < w;
    x("[data-lq=k]").textContent = d ? "so far" : "last 5 min", x("[data-lq=k2]").textContent = d ? "so far" : "last 5 min", x("[data-lq=long]").textContent = t ? S(r) : "\u2014", x("[data-lq=short]").textContent = t ? S(l) : "\u2014", x("[data-lq=big]").textContent = i ? S(i.v) + " " + i.c + " " + (i.side === "L" ? "long" : "short") : "\u2014", x("[data-lq=pace]").textContent = o ? o.toFixed(1) + "\xD7 the usual" : "\u2014";
    var u = x("[data-lq=px]");
    if (t && t.length) {
      var s = t[0].p, b = t[t.length - 1].p, L = (b / s - 1) * 100, M = L >= 5e-3 ? "mv--up" : L <= -5e-3 ? "mv--down" : "";
      u.innerHTML = "$" + $(b) + ' <span class="lq__ch ' + M + '">' + (M === "mv--up" ? "+" : M ? "\u2212" : "") + Math.abs(L).toFixed(2) + "%</span>";
    } else u.textContent = "\u2014";
  }
  function drawNext() {
    if (document.hidden || frame || renderTimer) return;
    frame = requestAnimationFrame(timestamp => {
      frame = 0;
      Tt(timestamp);
      if (!(liveEnabled || a.rp && a.rp.now < a.rp.rec.to)) return;
      if (k) renderTimer = setTimeout(() => { renderTimer = 0; drawNext(); }, 500);
      else drawNext();
    });
  }
  I.addEventListener("pointermove", function(t) {
    var r = I.getBoundingClientRect(), l = t.clientX - r.left, o = t.clientY - r.top, i = null, d = 1 / 0;
    a.ev.forEach(function(u) {
      if (!(u.sx == null || !A(u))) {
        var s = Math.hypot(u.sx - l, u.sy - o);
        s < Math.max(8, u.r) && s < d && (d = s, i = u);
      }
    }), a.hover = i, x(".lq__read").innerHTML = i ? "<b>" + i.c + "</b> " + (i.side === "L" ? "long" : "short") + " closed at <b>$" + (i.at >= 100 ? $(i.at) : i.at.toPrecision(4)) + "</b>: <b>" + S(i.v) + "</b> \xB7 " + (a.rp ? new Date(i.t).toTimeString().slice(0, 8) : Math.round((Date.now() - i.t) / 1e3) + "s ago") : "Point at a bubble to read it.";
  }), I.addEventListener("pointerleave", function() {
    a.hover = null;
  }), f.querySelectorAll("[data-c]").forEach(function(t) {
    t.addEventListener("click", function() {
      f.querySelectorAll("[data-c]").forEach(function(r) {
        r.setAttribute("aria-pressed", r === t ? "true" : "false");
      }), a.filter = t.getAttribute("data-c"), q.innerHTML = "", a.ev.slice(-40).forEach(j);
    });
  });
  var Z = f.getAttribute("data-api"), It = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function tt(t) {
    var r = new Date(t);
    return r.getDate() + " " + It[r.getMonth()] + ", " + r.toTimeString().slice(0, 5);
  }
  function Ct(t) {
    var r = Math.round(t / 6e4);
    return r < 1 ? "under a minute" : r === 1 ? "1 minute" : r + " minutes";
  }
  function Dt(t) {
    if (!t) return "";
    var r = (t[1] / t[0] - 1) * 100, l = r >= 0.05 ? "mv--up" : r <= -0.05 ? "mv--down" : "";
    return ' \xB7 Bitcoin <span class="' + l + '">' + (l === "mv--up" ? "+" : l ? "\u2212" : "") + Math.abs(r).toFixed(1) + "%</span>";
  }
  function ft(t) {
    return S(t.total) + " of " + (t.side === "L" ? "longs" : "shorts") + (t.src ? " on " + t.src : "") + " in " + Ct(t.end - t.start) + Dt(t.btc);
  }
  function ut() {
    Z && fetch(Z + '/cascades.json', { credentials: 'omit' }).then(function(t) {
      if (!t.ok) throw 0;
      return t.json();
    }).then(function(t) {
      var r = (t && t.cascades || []).filter(function(i) {
        return i && /^\d{13}$/.test(i.id) && Number.isSafeInteger(i.start) && Number.isSafeInteger(i.end)
          && ['L', 'S'].includes(i.side) && i.src === 'OKX' && Number.isFinite(i.total) && i.total > 0;
      }), l = f.querySelector(".lq__past"), o = f.querySelector(".lq__last");
      if (!r.length) {
        l.hidden = true, o.hidden = true;
        return;
      }
      r.forEach(item => replayIds.add(item.id));
      l.querySelector("ol").innerHTML = r.slice(0, 10).map(function(i) {
        return '<li><span class="lq__t">' + tt(i.start) + "</span><span>" + ft(i) + '</span><button type="button" class="btn btn--ghost btn--sm" data-replay="' + i.id + '">Replay</button></li>';
      }).join(""), l.hidden = false, o.innerHTML = '<span class="lq__last-k">Last cascade</span> ' + tt(r[0].start) + " \xB7 " + ft(r[0]) + ' <button type="button" class="btn btn--ghost btn--sm" data-replay="' + r[0].id + '">Replay</button>', o.hidden = false;
    }).catch(function() {
    });
  }
  function Rt(t, r) {
    if (!replayIds.has(t)) return;
    const requestId = ++replayRequest;
    r && (r.disabled = true), fetch(Z + '/cascade-' + t + '.json', { credentials: 'omit' }).then(function(l) {
      if (!l.ok) throw 0;
      return l.json();
    }).then(function(l) {
      r && (r.disabled = false);
      if (requestId !== replayRequest || l.id !== t || l.src !== 'OKX') return;
      var o = (l.px || []).map(function(s) {
        return { t: s[0], p: s[1] };
      }), i = (l.ev || []).map(function(s) {
        return { t: s[0], side: s[1], v: s[2], c: String(s[3]), at: s[4], p: it(o, s[0]) };
      }).filter(function(s) {
        return s.p != null && codes.test(s.c) && ['L', 'S'].includes(s.side);
      });
      if (o.length) {
        var d = l.to - l.from, u = Math.max(4, d / 4e4);
        stopSocket();
        f.classList.remove('is-live', 'is-failed', 'is-waiting');
        a.rp = { rec: l, allPx: o, allEv: i, px: [], ev: [], i: 0, j: 0, speed: u, p0: performance.now(), now: l.from };
        f.classList.add('is-replay');
        q.replaceChildren();
        a.hover = null;
        x('.lq__live').hidden = false;
        mode.textContent = 'Historical replay';
        f.scrollIntoView({ behavior: k ? 'auto' : 'smooth', block: 'start' });
        drawNext();
      }
    }).catch(function() {
      r && (r.disabled = false);
    });
  }
  function At(t) {
    var r = a.rp;
    for (r.now = Math.min(r.rec.to, r.rec.from + (t - r.p0) * r.speed); r.j < r.allPx.length && r.allPx[r.j].t <= r.now; ) r.px.push(r.allPx[r.j++]);
    for (; r.i < r.allEv.length && r.allEv[r.i].t <= r.now; ) {
      var l = r.allEv[r.i++];
      l.born = t, r.ev.push(l), j(l);
    }
  }
  function Pt() {
    ++replayRequest;
    a.rp = null;
    f.classList.remove('is-replay');
    x('.lq__live').hidden = true;
    q.replaceChildren();
    a.L.ev.slice(-40).forEach(j);
    a.hover = null;
    updateStatus(liveEnabled ? 'Connecting to Binance' : 'Live feed off');
    if (liveEnabled) lt();
    drawNext();
  }
  f.addEventListener("click", function(t) {
    var r = t.target.closest("[data-replay]");
    r && Rt(r.getAttribute("data-replay"), r), t.target.closest(".lq__live") && Pt();
  });
  liveControl.addEventListener('click', () => {
    if (localPreview) return;
    liveEnabled = !liveEnabled;
    liveControl.textContent = liveEnabled ? 'Turn off Binance' : 'Enable Binance';
    liveControl.setAttribute('aria-pressed', String(liveEnabled));
    if (liveEnabled) {
      a.L = { ev: [], px: [] };
      a.since = Date.now();
      a.tries = 0;
      Pt();
    } else {
      stopSocket();
      f.classList.remove('is-live', 'is-failed', 'is-waiting');
      updateStatus('Live feed off');
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopSocket();
      cancelAnimationFrame(frame);
      clearTimeout(renderTimer);
      frame = renderTimer = 0;
      f.classList.remove('is-live');
      if (liveEnabled) updateStatus('Paused while hidden');
    } else {
      lt();
      drawNext();
    }
  });
  addEventListener('pagehide', stopSocket);
  addEventListener('pageshow', lt);
  addEventListener('resize', () => { ot(); drawNext(); });
  ut();
  ot();
  drawNext();
})();
