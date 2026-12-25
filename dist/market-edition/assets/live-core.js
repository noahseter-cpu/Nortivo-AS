// Live prices for the whole site (owner, 22 Dec 2026: our own quotes and charts, no one's widgets). The pages
// open on the figures the build put in them (tools/live_data.py) and then ask the site's API
// (worker/src/markets.js) for the symbols in view, once a minute and only while the page is looked at.
//
//   AndraLive.Q                     the quotes held: {SYM: {p, pv, h, l, t, v, c}}
//   AndraLive.watch(fn)             fn() gives the symbols to keep fresh now ([] while they are out of view)
//   AndraLive.refresh(symbols)      ask for them at once
//   AndraLive.on(fn)                fn(symbols) after new quotes
//   AndraLive.candles(sym, frame)   a promise of {name, cur, c: [[time, open, high, low, close, volume]]}
//   AndraLive.paint(root)           fill [data-p] price, [data-m] move, [data-k] line of each symbol
//
// The homepage's tape ([data-live-tape]) and any other is mounted here.
(function () {
  "use strict";
  var el0 = document.querySelector("[data-live-api]"), body = document.body;
  var L = window.AndraLive = { api: el0 ? el0.getAttribute("data-live-api") : "", base: body.getAttribute("data-base") || "", Q: {}, names: {}, at: 0, down: false };
  var Q = L.Q, MINUTE = 60000, EACH = 100;

  L.esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  L.f = function (v, d) { d = d == null ? 2 : d; return v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }); };
  L.pct = function (v) { var r = +v.toFixed(2); return (r > 0 ? "+" : r < 0 ? "−" : "") + L.f(Math.abs(r)) + "%"; };
  L.cls = function (v) { var r = +v.toFixed(2); return r > 0 ? "up" : r < 0 ? "dn" : ""; };
  // US yields are quoted in percent and move in basis points.
  function isYield(s) { return /^\^(FVX|TNX|TYX|IRX)$/.test(s); }
  L.digits = function (s, p) { return /JPY=X$/.test(s) ? 2 : /=X$/.test(s) ? 4 : p == null || Math.abs(p) >= 10 ? 2 : Math.abs(p) >= 1 ? (/-USD$/.test(s) ? 3 : 2) : Math.min(8, 3 - Math.floor(Math.log10(Math.abs(p) || 1))); };
  L.move = function (s) { var q = Q[s]; return q && q.pv ? (q.p / q.pv - 1) * 100 : 0; };
  L.price = function (s) { var q = Q[s]; return q ? L.f(q.p, L.digits(s, q.p)) + (isYield(s) ? "%" : "") : "–"; };
  L.moveText = function (s) {
    var q = Q[s]; if (!q) return "";
    if (!isYield(s)) return L.pct(L.move(s));
    var b = +((q.p - q.pv) * 100).toFixed(1); return (b > 0 ? "+" : b < 0 ? "−" : "") + L.f(Math.abs(b), 1) + " bp";
  };
  // a share's name is its own; "Gold" or "US 10Y yield" is a word, so the other languages have theirs
  L.named = function (s, n) { return "<span" + (/^\^(?!FVX|TNX|TYX)|^[A-Z0-9.-]+$/.test(s) ? ' translate="no"' : "") + ">" + L.esc(n) + "</span>"; };
  L.seed = function (q) { for (var s in q) if (!Q[s] || (q[s].t || 0) >= (Q[s].t || 0)) Q[s] = q[s]; };

  var ids = 0;
  L.line = function (c, ch, w, h) {
    if (!c || c.length < 2) return "";
    var a = Math.min.apply(null, c), b = Math.max.apply(null, c), k = L.cls(ch), col = k === "up" ? "#1fd27a" : k === "dn" ? "#ff4b52" : "#a3a8aa", id = "lg" + ids++;
    var p = c.map(function (v, i) { return (i / (c.length - 1) * w).toFixed(1) + " " + (h - 3 - (v - a) / ((b - a) || 1) * (h - 6)).toFixed(1); }).join("L");
    return '<svg viewBox="0 0 ' + w + " " + h + '" preserveAspectRatio="none" aria-hidden="true"><linearGradient id="' + id + '" x2="0" y2="1"><stop stop-color="' + col + '" stop-opacity=".32"/><stop offset="1" stop-color="' + col +
      '" stop-opacity="0"/></linearGradient><path d="M' + p + "L" + w + " " + h + "L0 " + h + 'z" fill="url(#' + id + ')"/><path d="M' + p + '" fill="none" stroke="' + col + '" stroke-width="1.4" vector-effect="non-scaling-stroke"/></svg>';
  };
  L.paint = function (root, only) {
    var hit = only && only.reduce(function (o, s) { o[s] = 1; return o; }, {});
    [].forEach.call((root || document).querySelectorAll("[data-p],[data-m],[data-k]"), function (e) {
      var s = e.getAttribute("data-p") || e.getAttribute("data-m") || e.getAttribute("data-k"), q = Q[s], t;
      if (hit && !hit[s]) return;
      if (e.hasAttribute("data-k")) { if (q) e.innerHTML = L.line(q.c, L.move(s), +e.getAttribute("data-w") || 100, +e.getAttribute("data-h") || 40); return; }
      t = e.hasAttribute("data-p") ? L.price(s) : L.moveText(s);
      if (e._t !== t) { e._t = t; e.textContent = t; }
      if (e.hasAttribute("data-m")) e.className = L.cls(q ? L.move(s) : 0);
    });
  };

  // ---- asking the API
  L.get = function (path) {
    if (!L.api) return Promise.reject(new Error("no api"));
    return fetch(L.api + path, { headers: { Accept: "application/json" } }).then(function (r) { if (!r.ok) { var e = new Error("api " + r.status); e.status = r.status; throw e; } return r.json(); });
  };
  var heard = [], asks = [], timer = null, fails = 0;
  L.on = function (fn) { heard.push(fn); };
  // Each watcher's list goes in requests of its own, so the same list asked by many readers is one answer kept at the edge.
  L.watch = function (fn) { asks.push({ fn: fn, key: "", at: 0 }); start(); };
  L.refresh = function (symbols) {
    var list = symbols.filter(function (s, i) { return s && symbols.indexOf(s) === i; }), jobs = [];
    for (var i = 0; i < list.length; i += EACH) jobs.push(list.slice(i, i + EACH));
    return Promise.all(jobs.map(function (part) {
      return L.get("/spark?s=" + encodeURIComponent(part.join(","))).then(function (d) { L.seed(d.q || {}); L.at = Date.now(); return Object.keys(d.q || {}); });
    })).then(function (got) {
      var all = [].concat.apply([], got);
      L.down = false; fails = 0;
      if (all.length) { L.paint(document, all); heard.forEach(function (fn) { fn(all); }); }
      return all;
    }, function (e) { L.down = true; fails++; heard.forEach(function (fn) { fn([]); }); throw e; });
  };
  // what has changed or is a minute old; after failures it asks less and less often, up to every eight minutes
  function tick() {
    if (document.hidden) return;
    var now = Date.now(), wait = MINUTE * Math.pow(2, Math.min(3, fails)) - 1500;
    asks.forEach(function (a) {
      var list = a.fn() || [], key = list.join();
      if (!list.length || (now - a.at < wait && (key === a.key || fails))) return;
      a.key = key; a.at = now;
      L.refresh(list).catch(function () {});
    });
  }
  function start() {
    if (timer || !L.api) return;
    timer = setInterval(tick, 4000);
    document.addEventListener("visibilitychange", tick);
    setTimeout(tick, 300);
  }
  L.now = tick;

  var bars = {};
  L.candles = function (s, frame) {
    var k = s + "|" + frame, had = bars[k];
    if (had && Date.now() - had.at < MINUTE - 5000) return had.p;
    var p = L.get("/candles?s=" + encodeURIComponent(s) + "&tf=" + frame);
    bars[k] = { at: Date.now(), p: p };
    p.catch(function () { if (bars[k] && bars[k].p === p) delete bars[k]; });
    return p;
  };

  // ---- the tapes: the prices pass, twice over, and stop under the pointer
  // once the page's other scripts have run, so the tape has their marks
  function tapes() { [].forEach.call(document.querySelectorAll("[data-live-tape]"), function (el) {
    var seed = document.getElementById(el.getAttribute("data-live-tape"));
    if (!seed) return;
    var d = JSON.parse(seed.textContent), syms = d.s.map(function (x) { return x[0]; });
    L.seed(d.q);
    var row = d.s.filter(function (x) { return Q[x[0]]; }).map(function (x) {
      return '<span class="lt-i">' + (L.mark && L.logos ? L.mark(x[0], 20) : "") + '<span class="lt-n">' + L.named(x[0], x[1]) + '</span> <span data-p="' + L.esc(x[0]) + '"></span> <span data-m="' + L.esc(x[0]) + '"></span></span>';
    }).join("");
    if (!row) return;
    el.innerHTML = "<div>" + row + '</div><div aria-hidden="true">' + row + "</div>";
    L.paint(el);
    var go = function () { setTimeout(function () { el.classList.add("is-on"); L.watch(function () { return syms; }); }, 1400); };
    if (!el.hasAttribute("data-defer")) { el.classList.add("is-on"); L.watch(function () { return syms; }); } else if (document.readyState === "complete") go(); else window.addEventListener("load", go);
  }); }
  if (document.readyState === "complete") tapes(); else document.addEventListener("DOMContentLoaded", tapes);
})();
