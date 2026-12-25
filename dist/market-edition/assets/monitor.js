/* Nortivo Portfolio monitor (portfolio-monitor/): the reader's own brokers as one portfolio, read only.
   Owner-approved mocks: 24 Dec 2026 (docs/proposals/portfolio-monitor-site.html) and, for the brokers' dialog,
   22 Dec 2026 (docs/proposals/portfolio-brokers.html). Four parts: Overview, with a holding's own view in it,
   Dividends, Risk and Calendar.

   Three ways in: Interactive Brokers, which the Edge Function "monitor" (supabase/functions/monitor) asks for a
   report; a broker's own download, read in this browser (assets/monitor-files.js); and by hand. The function keeps
   what is held; nothing of it is kept in this browser. A holding the site follows is worth its price of the minute
   (assets/live-core.js), or else its last close; for the others Interactive Brokers' own value, the last price in
   the file or the price paid stands. What the site knows of each company is in assets/monitor-facts/.
   The past comes from the site's own daily returns (assets/lab-risk-<market>.js, the ones behind Your fund):
   today's holdings carried back at the weights they have now. A holding the site has no returns for is in the
   total and the table, never in the chart or the risk, and the foot of the page says so. */
(function () {
  "use strict";
  var root = document.querySelector("[data-pm]"), A = window.AndraLeague, R = window.AndraFiles;
  if (!root || !A || !R) return;
  var P = JSON.parse(document.getElementById("pm-data").textContent), BASE = root.getAttribute("data-base") || "../";
  var $ = function (s) { return root.querySelector(s); }, $$ = function (s) { return [].slice.call(root.querySelectorAll(s)); };
  var YEAR = 252, STALE = 10, MINUS = "−", MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
  var by = {}, data = {}, parsed = {}, S = null, link = null, snap = null, books = [], H = [], T = [], M = [], F = {};
  var E = 0, first = 0, total = 0, cov = 0, hid = false, sel = -1, rng = YEAR, cur = null, sort = ["v", -1], split = "k", busy = false, LIVE = window.AndraLive;
  P.companies.forEach(function (c) { by[c.s] = c; });
  var which = R.matcher(P.companies), IB = "Interactive Brokers";

  /* Words and figures --------------------------------------------------------- */

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
  function num(v, d) { return Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }); }
  var SIGN = { EUR: "€", USD: "$", GBP: "£", JPY: "¥" };
  function unit(u) { return SIGN[u] || u + " "; }
  function money(v, d, s) {
    var r = +v.toFixed(d || 0);
    return (r < 0 ? MINUS : s && r > 0 ? "+" : "") + unit(S.base) + (hid ? "••••" : num(r, d || 0));
  }
  function tone(v, t) { return v > 0 ? '<span class="up">' + t + "</span>" : v < 0 ? '<span class="dn">' + t + "</span>" : t; }
  function pc(v, d) {
    if (v == null || !isFinite(v)) return "";
    d = d == null ? 1 : d;
    var r = +v.toFixed(d);
    return tone(r, (r > 0 ? "+" : r < 0 ? MINUS : "") + num(r, d) + "%");
  }
  function share(v, d) { return (v < 0 ? MINUS : "") + num(v, d) + "%"; }
  function gained(v) { return v == null ? "" : tone(+v.toFixed(0), money(v, 0, true)); }
  function date(iso, year) { var p = iso.split("-"); return +p[2] + " " + MONTHS[+p[1] - 1] + (year ? " " + p[0] : ""); }

  /* The returns --------------------------------------------------------------- */

  function at(iso) { return Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)); }
  function axisDay(i) { return new Date(at(data.us.start) + (Math.floor(i / 5) * 7 + i % 5) * 864e5); }
  function axisIndex(iso) {
    var n = Math.round((at(iso) - at(data.us.start)) / 864e5);
    return n < 0 ? -1 : Math.floor(n / 7) * 5 + Math.min(n % 7, 4);
  }
  function load(key) {
    if (data[key]) return Promise.resolve();
    return new Promise(function (ok, no) {
      var sc = document.createElement("script");
      sc.src = "/market-edition/assets/" + P.files[key];
      sc.onload = function () { data[key] = (window.ANDRA_RISK || {})[key]; if (data[key]) ok(); else no(); };
      sc.onerror = no;
      document.head.appendChild(sc);
    });
  }
  function series(key, sym) {
    var k = key + ":" + sym;
    if (!parsed[k]) parsed[k] = ((data[key] && data[key].series[sym]) || "").split(",").map(function (x) { return x === "" ? NaN : +x; });
    return parsed[k];
  }
  function lastOf(a) { var i = a.length - 1; while (i >= 0 && isNaN(a[i])) i--; return i; }
  function firstOf(a) { var i = 0; while (i < a.length && isNaN(a[i])) i++; return i; }
  function step(a, i) { var v = a[i]; return v == null || isNaN(v) ? 0 : v; }
  // The move in basis points of one unit of currency u in the account's currency (the files hold units per dollar).
  function fx(u, i) {
    if (u === S.base) return 0;
    return (S.base === "USD" ? 0 : step(series("fx", S.base), i)) - (u === "USD" ? 0 : step(series("fx", u), i));
  }
  function hasRate(u) { return u === S.base || ((u === "USD" || firstOf(series("fx", u)) < series("fx", u).length) && (S.base === "USD" || firstOf(series("fx", S.base)) < series("fx", S.base).length)); }

  /* What is held, matched to the site's companies: IBKR's exchange to the ending of the site's symbol ------- */

  var ENDS = { NASDAQ: "", NYSE: "", AMEX: "", ARCA: "", BATS: "", IEX: "", AEB: ".AS", IBIS: ".DE", IBIS2: ".DE", FWB: ".DE", FWB2: ".DE", XETRA: ".DE", SBF: ".PA", BM: ".MC", BVME: ".MI",
               LSE: ".L", EBS: ".SW", VIRTX: ".SW", CPH: ".CO", SFB: ".ST", OSE: ".OL", HEX: ".HE", VSE: ".VI", BVL: ".LS", "ENEXT.BE": ".BR",
               WSE: ".WA", ISED: ".IR", TSEJ: ".T", SEHK: ".HK", KSE: ".KS", TWSE: ".TW", NSE: ".NS" };
  // Funds that follow an index the site draws, by ISIN: their past is the index's, in dollars.
  var FUNDS = { IE00B4L5Y983: "w", IE00BJ0KDQ92: "w", US4642863926: "w", IE00B5BMR087: "s", IE00B3XXRP09: "s", IE00BFMXXD54: "s", US78462F1030: "s", US4642872000: "s", US9229083632: "s" };
  // The same by symbol, for the brokers whose files carry no ISIN, and by name, to add one by hand.
  var TICKERS = { IWDA: "w", SWDA: "w", EUNL: "w", XDWD: "w", URTH: "w", CSPX: "s", SXR8: "s", VUSA: "s", VUAA: "s", SPY: "s", IVV: "s", VOO: "s" };
  var TRACKERS = [["iShares Core MSCI World", "IWDA", "IE00B4L5Y983"], ["Xtrackers MSCI World", "XDWD", "IE00BJ0KDQ92"], ["iShares Core S&P 500", "CSPX", "IE00B5BMR087"], ["Vanguard S&P 500, distributing", "VUSA", "IE00B3XXRP09"],
                  ["Vanguard S&P 500, accumulating", "VUAA", "IE00BFMXXD54"], ["SPDR S&P 500", "SPY", "US78462F1030"], ["iShares Core S&P 500, US", "IVV", "US4642872000"], ["Vanguard S&P 500, US", "VOO", "US9229083632"]];
  function index(p) { return FUNDS[p.i] || (!p.i && p.y != null && !p.a && TICKERS[p.s.replace(/\..*$/, "")]) || ""; }
  function follows(x) { return x === "w" ? P.world : P.bench; }
  var KINDS = { STK: "Other shares", OPT: "Options", FOP: "Options", WAR: "Warrants", FUT: "Futures", CFD: "CFDs", BOND: "Bonds", BILL: "Bonds", FUND: "Funds", CMDTY: "Metals", CRYPTO: "Crypto" };
  function match(p) {
    if (p.y != null) return by[p.y] || null;
    if (p.a && p.a !== "STK") return null;
    var end = ENDS[p.x];
    if (end == null) return null;
    var s = p.s.trim().replace(/[ .]/g, "-");
    if (end === ".HK") s = ("000" + s).slice(-4);
    var c = by[s + end] || (end === ".L" && by[s.replace(/-$/, "") + end]) || null;
    return c && c.u === (p.u === "GBX" || p.u === "GBp" ? "GBP" : p.u) ? c : null;
  }
  function title(s) { 
    if (s !== s.toUpperCase()) return s;
    return s.toLowerCase().replace(/(^|[\s(\/&-])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); })
      .replace(/\b(Msci|Etf|Ucits|Us|Usa|Usd|Eur|Gbp|Uk|Eu|Esg|Spdr|Ftse|Adr|Etc|Fi|Reit|S&p|Ii|Iii)\b/g, function (w) { return w.toUpperCase(); }).replace(/\bIshares\b/g, "iShares");
  }

  /* The brokers added up, in one currency: Interactive Brokers' own, else that of the first account. What has no
     price or no rate cannot be added up, and is named instead. */
  function short(s) { return s.replace(/\.[A-Z]+$/, ""); }
  function major(u) { return u === "GBX" || u === "GBp" ? "GBP" : u; }
  function to(v, u) {
    var a = P.rates[major(u)], b = P.rates[S.base];
    if (v == null) return null;
    if (major(u) === S.base) return u === S.base ? v : v / 100;
    return a && b ? v / (major(u) === u ? 1 : 100) / a * b : null;
  }
  // A tracker's price moves on with its index from the day it was known. The index is in dollars, the price in u.
  function onward(x, day, u) {
    var a = data.us && follows(x) ? series("us", follows(x)) : null, i, sum = 0;
    if (!a || !day || (major(u) !== "USD" && !P.files.fx)) return null;
    for (i = Math.max(0, axisIndex(day) + 1); i <= lastOf(a); i++) sum += step(a, i) + (major(u) === "USD" ? 0 : step(series("fx", major(u)), i));
    return Math.exp(sum / 1e4);
  }
  function gather() {
    if (!snap && !books.length) { S = null; return; }
    S = { base: snap ? snap.base : books[0].book.base, asof: snap && (!P.asof || snap.asof < P.asof) ? snap.asof : P.asof || new Date().toISOString().slice(0, 10), cash: snap ? snap.cash : 0, pos: [], left: [], still: [], moved: false };
    if (snap) snap.pos.forEach(function (p) { S.pos.push(Object.assign({}, p, { b: IB })); });
    books.forEach(function (k) {
      k.book.cash.forEach(function (c) { var v = to(c[1], c[0]); if (v == null) S.left.push(c[0] + " cash at " + k.n); else S.cash += v; });
      k.book.pos.forEach(function (p) {
        var c = by[p.y], own = c && c.p, x = own ? "" : index(p), f = x ? onward(x, p.on || p.d, p.u) : null, px = own ? c.p : p.p == null ? p.c : p.p, u = own ? c.u : p.u, name = c ? c.d || c.n : title(p.n || p.s || p.i);
        if (f) { px *= f; S.moved = true; }
        var v = px == null ? null : to(p.q * px, u), paid = p.c == null ? null : to(p.q * p.c, p.u);
        if (v == null) { S.left.push(name + " at " + k.n); return; }
        if (!own && !f) S.still.push(name);
        S.pos.push({ s: c ? short(c.s) : p.s || p.i, n: p.n || p.s, y: p.y || "", i: p.i, a: p.a || "STK", u: own ? u : p.u, x: "", q: p.q, p: px, v: v, c: paid, d: p.d, b: k.n });
      });
    });
  }
  function prepare() {
    F = {};
    // The same holding at two brokers is one line.
    var same = {}, rows = [];
    S.pos.forEach(function (p) {
      var c = match(p), k = c ? c.s : p.i || [p.a, p.s || p.n, p.x, p.u].join("|"), t = same[k];
      if (!t) { rows.push(same[k] = Object.assign({}, p, { at: [p.b] })); return; }
      if (t.at.indexOf(p.b) < 0) t.at.push(p.b);
      t.q += p.q; t.v += p.v; t.c = t.c == null || p.c == null ? null : t.c + p.c; t.d = t.d && p.d ? t.d < p.d ? t.d : p.d : null;
      if (t.p == null || t.u !== p.u) { t.p = p.p; t.u = p.u; }
    });
    H = rows.map(function (p) {
      var c = match(p), x = index(p), f = c ? { key: c.m, sym: c.s, u: c.u } : x ? { key: "us", sym: follows(x), u: "USD" } : null, isFund = !!x || p.a === "FUND";
      return { p: p, at: p.at, co: c, src: f && f.sym && P.files[f.key] ? f : null, n: c ? c.d || c.n : p.a === "STK" || p.a === "FUND" ? title(p.n || p.s) : p.n || p.s, t: p.s, u: p.u, px: p.p, q: p.q, v: p.v, c: p.c,
               d: p.d, k: c ? c.k || "Other" : isFund ? "Funds" : KINDS[p.a] || "Other", l: c ? c.c : isFund ? "Funds" : "Not known",
               gain: p.c == null || !p.c ? null : p.v - p.c, r: c && P.reports[c.s] || null };
    });
    var keys = {};
    H.forEach(function (h) { if (h.src) keys[h.src.key] = 1; });
    return Promise.all(Object.keys(keys).filter(function (k) { return P.files[k]; }).map(load).concat(fetchFacts(H)));
  }

  // Every holding's value back through time from what it is worth now, then the whole of them.
  function compute() {
    total = H.reduce(function (s, h) { return s + h.v; }, S.cash);
    // The MSCI World can come a day after the US close: the days run to the S&P 500's last.
    var bench = data.us ? series("us", P.world || P.bench) : [], end = data.us ? lastOf(series("us", P.bench)) : 0, ok = data.us && end > YEAR && end - lastOf(bench) <= STALE;
    E = ok ? Math.min(axisIndex(S.asof), end) : 0;
    first = 0; cov = 0; T = []; M = [1];
    H.forEach(function (h) {
      h.w = total ? h.v / total * 100 : 0; h.s = h.gain == null ? null : h.gain / Math.abs(h.c) * 100; h.rk = h.close = h.mon = h.monE = h.usual = h.was = h.a = null; h.closeE = 0;
      h.v0 = h.v; h.px0 = h.px; h.f = factsOf(h); h.pays = []; h.inc = 0; if (h.co) dividends(h);
      var a = ok && h.src && h.v && hasRate(h.src.u) ? series(h.src.key, h.src.sym) : null;
      if (!a || E - Math.min(lastOf(a), E) > STALE || firstOf(a) > E - YEAR) return;
      cov += Math.abs(h.v); first = Math.max(first, firstOf(a));
      var last = Math.min(E, lastOf(a)), v = h.v;
      while (isNaN(a[last])) last--;
      if (E - last > STALE) { cov -= Math.abs(h.v); return; }
      h.a = new Array(E + 1);
      for (var i = E; i >= 0; i--) { h.a[i] = v; v /= Math.exp((step(a, i) + fx(h.src.u, i)) / 1e4); }
      h.bi = h.d ? axisIndex(h.d) : -1;
      h.mon = (Math.exp(a.slice(E - 20, E + 1).reduce(function (s, x) { return s + (isNaN(x) ? 0 : x); }, 0) / 1e4) - 1) * 100; h.monE = h.v - h.a[E - 21];
      if (h.co) { h.close = (Math.exp(a[last] / 1e4) - 1) * 100; results(h); }
      h.closeE = h.v - h.v / Math.exp((a[last] + fx(h.src.u, last)) / 1e4);
    });
    F.on = ok && cov > 0;
    if (!F.on) return;
    var held = H.filter(function (h) { return h.a; }), i;
    for (i = 0; i <= E; i++) {
      T.push(held.reduce(function (s, h) { return s + h.a[i]; }, S.cash));
      if (i) M.push(M[i - 1] * Math.exp((step(bench, i) + fx("USD", i)) / 1e4));
    }
    // Shorts or borrowed cash can take the sum of the past through zero, where a return means nothing.
    if (T.slice(first).some(function (v) { return v <= 0; })) { F.on = false; return; }
    /* five-day moves, because Europe and New York close at different hours */
    var moves = function (a) { var o = []; for (var j = E - YEAR + 5; j <= E; j++) o.push(a[j] / a[j - 5] - 1); return o; };
    var mean = function (a) { return a.reduce(function (x, y) { return x + y; }, 0) / a.length; };
    var co = function (a, b) { var x = mean(a), y = mean(b), s = 0; a.forEach(function (v, j) { s += (v - x) * (b[j] - y); }); return s / (a.length - 1); };
    var rp = moves(T), rm = moves(M), vp = co(rp, rp), vm = co(rm, rm);
    held.forEach(function (h) { h.rk = vp ? h.a[E] / T[E] * co(moves(h.a), rp) / vp * 100 : 0; });
    F.vol = Math.sqrt(vp * 252 / 5) * 100; F.mvol = Math.sqrt(vm * 252 / 5) * 100; F.beta = vm ? co(rp, rm) / vm : null;
    F.y = (T[E] / T[E - YEAR] - 1) * 100; F.my = (M[E] / M[E - YEAR] - 1) * 100; F.fall = Math.min.apply(0, falls(T.slice(E - YEAR)));
  }
  function falls(a) { var m = 0; return a.map(function (v) { m = Math.max(m, v); return (v / m - 1) * 100; }); }

  /* Logos: the company pages' own. One on a solid ground has the ground cut away; every one is shown in white. */

  var cut = {};
  function slug(s) { var f = s.toLowerCase().replace(/[.&]/g, "-"); return f === "go" || f === "live" ? f + "-us" : f; }
  // A company's page on the site: its own, or for a US one without it, the live profile. Elsewhere there is none.
  function page(c) { return !c || (c.x && c.m !== "us") ? "" : BASE + "companies/" + (c.x ? "live/?t=" + encodeURIComponent(c.s) : esc(slug(c.s)) + "/"); }
  function named(h, text) { return page(h.co) ? '<a href="' + page(h.co) + '">' + text + "</a>" : text; }
  function logo(h) {
    var c = h.co;
    if (!c || !c.g || cut[c.s] === "") return '<span class="logo t" aria-hidden="true" translate="no">' + (h.t && h.t !== h.n ? esc(short(h.t).split("-")[0].slice(0, 6)) : "") + "</span>";
    return '<img class="logo' + (cut[c.s] ? "" : " raw") + '" data-lg="' + esc(c.s) + '" src="' + (cut[c.s] || BASE + "companies/" + esc(slug(c.s)) + "/logo." + c.g) + '" alt="">';
  }
  root.addEventListener("load", function (e) {
    var im = e.target, s = im.getAttribute && im.getAttribute("data-lg");
    if (!s || cut[s] != null) return;
    try {
      var nw = im.naturalWidth || 80, nh = im.naturalHeight || 80, f = Math.min(3, 190 / Math.max(nw, nh)), W = Math.max(1, Math.round(nw * f)), Ht = Math.max(1, Math.round(nh * f)), cv = document.createElement("canvas");
      cv.width = W; cv.height = Ht;
      var g = cv.getContext("2d"); g.drawImage(im, 0, 0, W, Ht);
      var D = g.getImageData(0, 0, W, Ht), d = D.data, solid = [0, W - 1, (Ht - 1) * W, Ht * W - 1].filter(function (j) { return d[j * 4 + 3] > 200; }).length >= 3;
      var r = d[0], gr = d[1], b = d[2], top = 1, i, x0 = W, y0 = Ht, x1 = -1, y1 = -1;
      // How far each point is from the ground becomes how much white it is given.
      if (solid) for (i = 0; i < d.length; i += 4) { d[i + 3] = Math.min(255, (Math.abs(d[i] - r) + Math.abs(d[i + 1] - gr) + Math.abs(d[i + 2] - b)) / 3) * d[i + 3] / 255; top = Math.max(top, d[i + 3]); }
      for (i = 0; i < d.length; i += 4) {
        if (solid) d[i + 3] = Math.min(255, d[i + 3] * 255 / (top * 0.75));
        d[i] = d[i + 1] = d[i + 2] = 255;
        if (d[i + 3] > 40) { var x = i / 4 % W, y = (i / 4 - x) / W; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      }
      if (x1 < x0) throw 0;
      g.putImageData(D, 0, 0);
      var o = document.createElement("canvas"); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
      o.getContext("2d").drawImage(cv, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
      cut[s] = o.toDataURL("image/png");
    } catch (err) { cut[s] = ""; }
    $$("img[data-lg]").forEach(function (t) { if (t.getAttribute("data-lg") !== s) return; if (cut[s]) { t.src = cut[s]; t.classList.remove("raw"); } else t.removeAttribute("src"); });
  }, true);
  root.addEventListener("error", function (e) { var s = e.target.getAttribute && e.target.getAttribute("data-lg"); if (s) { cut[s] = ""; e.target.outerHTML = '<span class="logo"></span>'; } }, true);

  /* What the site knows of each company (assets/monitor-facts/, written by build_site.py) ------------------ */

  function shelf(s) { var h = 0, i; for (i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973; return h % P.facts.files; }
  function fetchFacts(list) {
    if (!P.facts) return Promise.resolve();
    var need = {};
    list.forEach(function (h) { if (h.co) need[shelf(h.co.s)] = 1; });
    return Promise.all(Object.keys(need).map(function (n) {
      if ((window.ANDRA_FACTS || {})[n]) return null;
      return new Promise(function (ok) {
        var sc = document.createElement("script");
        sc.src = "/market-edition/assets/monitor-facts/" + n + ".js?v=" + P.facts.v;
        sc.onload = sc.onerror = ok;
        document.head.appendChild(sc);
      });
    }));
  }
  function factsOf(h) { return h.co && P.facts && ((window.ANDRA_FACTS || {})[shelf(h.co.s)] || {})[h.co.s] || {}; }
  function today() { var d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10); }
  function plus(iso, days) { return new Date(at(iso) + days * 864e5).toISOString().slice(0, 10); }
  function between(a, b) { return Math.round((at(b) - at(a)) / 864e5); }

  /* Dividends. A year ahead repeats the payments of the last twelve months, at the latest amount when a company
     that pays three times a year or more has just paid the same twice; the next one takes the date the company has
     announced. A payment falls so many days after the shares trade without it: as announced, or as usual there. */
  function dividends(h) {
    var x = h.f, now = today(), back = plus(now, -365), all = x.dv || [], y = all.filter(function (d) { return d[0] > back && d[0] <= now; }), n = y.length;
    var said = x.ex && x.py && x.py > x.ex && between(x.ex, x.py) < 120 ? between(x.ex, x.py) : null;
    var lag = said != null ? said : h.co && h.co.m === "us" ? 21 : h.co && /\.L$/.test(h.co.s) ? 40 : h.co && h.co.m === "asia" ? 60 : 5;
    var flat = n >= 3 && Math.abs(y[n - 1][1] - y[n - 2][1]) < 1e-4 * y[n - 1][1] ? y[n - 1][1] : 0;
    var worth = function (a) { return to(h.q * a, h.co.u) || 0; };
    h.pays = y.map(function (d) { var ex = plus(d[0], 365); return { h: h, ex: ex, pay: plus(ex, lag), v: worth(Math.max(d[1], flat)), sure: false }; });
    if (x.ex && x.ex > now && h.pays.length) {
      var near = h.pays.slice().sort(function (a, b) { return Math.abs(between(a.ex, x.ex)) - Math.abs(between(b.ex, x.ex)); })[0];
      if (Math.abs(between(near.ex, x.ex)) < 60) { near.ex = x.ex; near.pay = plus(x.ex, lag); near.sure = true; }
    }
    // Its payments may not have been read yet: then the company's yield says how much, and no dates are given.
    h.known = x.dy != null;
    h.inc = h.pays.length ? h.pays.reduce(function (s, p) { return s + p.v; }, 0) : h.v0 * (x.dy || 0) / 100;
    // Already trading without it and still to be paid: it is on its way to whoever held it.
    y.forEach(function (d) { var pay = plus(d[0], lag); if (pay >= now && (!h.d || h.d < d[0])) h.pays.push({ h: h, ex: d[0], pay: pay, v: worth(d[1]), sure: said != null && d[0] === x.ex, due: true }); });
    var sum = function (a, b) { return all.reduce(function (s, d) { return s + (d[0] > a && d[0] <= b ? d[1] : 0); }, 0); }, old = sum(plus(now, -365 * 6 - 1), plus(now, -365 * 5 - 1));
    h.grow = old && n ? (Math.pow(sum(back, now) / old, 0.2) - 1) * 100 : null;
    h.dy = h.v0 ? h.inc / h.v0 * 100 : 0;
    h.out = x.ey > 0 && x.dy ? x.dy / x.ey * 100 : null;
    h.paidIn = function (a, b) { return worth(sum(a, b)); };
  }

  /* What a share did with its results: the first session that could trade on them. */
  function reaction(h, when) {
    if (!h.a || !when) return null;
    var m = h.co.m, z = m === "us" ? -5 : m === "asia" ? 9 : 1, shut = m === "us" ? 16 : m === "asia" ? 15 : 17.5;
    var d = new Date(Date.parse(when + ":00Z") + z * 36e5), late = d.getUTCHours() + d.getUTCMinutes() / 60 >= shut || d.getUTCDay() % 6 === 0;
    var i = axisIndex(d.toISOString().slice(0, 10)) + (late ? 1 : 0), a = series(h.src.key, h.src.sym);
    return i > 0 && i <= E && a[i] === a[i] && a[i] != null ? (Math.exp(a[i] / 1e4) - 1) * 100 : null;
  }
  function results(h) {
    var a = (h.f.rs || []).slice(-8), all = a.concat(h.f.cl && (!a.length || h.f.cl.slice(0, 10) > plus(a[a.length - 1].slice(0, 10), 20)) ? [h.f.cl] : []);
    all = all.map(function (w) { return reaction(h, w); }).filter(function (v) { return v != null; });
    h.usual = all.length >= 3 ? all.reduce(function (s, v) { return s + Math.abs(v); }, 0) / all.length : null;
    h.was = reaction(h, h.f.cl);
  }

  /* The prices of the day, over the closes the page was built with (assets/live-core.js, once a minute) ------ */

  function revalue() {
    F.seen = 0; F.dayE = 0; F.live = false;
    H.forEach(function (h) {
      var q = LIVE && h.co ? LIVE.Q[h.co.s] : null, p = q ? q.p / (h.co.u === "GBP" && /\.L$/.test(h.co.s) ? 100 : 1) : 0, r = p && h.px0 && h.u === h.co.u ? p / h.px0 : 0;
      if (!(r > 0.5 && r < 2)) r = 0;
      h.px = r ? p : h.px0; h.v = r ? h.v0 * r : h.v0;
      h.day = r && q.pv ? (q.p / q.pv - 1) * 100 : h.close;
      h.dayE = h.day == null ? 0 : r ? h.v - h.v / (1 + h.day / 100) : h.closeE;
      if (r) { F.live = true; F.seen = Math.max(F.seen, q.t || 0); }
      F.dayE += h.dayE;
      h.gain = h.c == null || !h.c ? null : h.v - h.c; h.s = h.gain == null ? null : h.gain / Math.abs(h.c) * 100;
    });
    total = H.reduce(function (s, h) { return s + h.v; }, S.cash);
    H.forEach(function (h) { h.w = total ? h.v / total * 100 : 0; });
    F.dayP = total - F.dayE ? F.dayE / (total - F.dayE) * 100 : 0;
    var d = new Date(F.seen * 1000), t = new Date();
    F.now = F.live && d.toDateString() === t.toDateString();
  }
  function dayWord() { return F.now ? "Today" : "Last close"; }

  /* Pieces of the page ----------------------------------------------------------------------------- */

  var view = "overview", mv = 0, kind = "All", news = {}, FEW = 12;
  function q0(x) { return '<span class="q">' + x + "</span>"; }
  function co(h, text, link) { return '<span class="co-n">' + (h ? logo(h) : '<span class="logo"></span>') + '<span class="co-t">' + (link && h ? named(h, text) : text) + "</span></span>"; }
  function who(h) { return '<span translate="no">' + esc(h.n) + "</span>"; }
  function fig(a) { return '<dl class="fig">' + a.filter(Boolean).map(function (x, i) { return "<div" + (i ? "" : ' class="v"') + "><dt>" + x[0] + "</dt><dd>" + x[1] + (x[2] ? "<small>" + x[2] + "</small>" : "") + "</dd></div>"; }).join("") + "</dl>"; }
  function blk(t, c, r, k) { return '<section class="blk' + (k ? " " + k : "") + '"><div class="sh"><h2>' + t + "</h2>" + (r || "") + "</div>" + c + "</section>"; }
  function small(t) { return "<small>" + t + "</small>"; }
  function two() { var a = [].slice.call(arguments).filter(Boolean); return a.length < 2 ? a[0] || "" : '<div class="two' + (a.length === 3 ? " three" : "") + '">' + a.join("") + "</div>"; }
  function chips(name, list, on) { return '<div class="chips" role="group">' + list.map(function (x) { return '<button type="button" class="chip" data-set="' + name + '" data-v="' + x[1] + '" aria-pressed="' + (String(x[1]) === String(on)) + '">' + x[0] + "</button>"; }).join("") + "</div>"; }
  // Column names begin with * where a phone has no room for them.
  function tb(head, rows, k) {
    var cls = (head || []).map(function (h) { return h.charAt(0) === "*" ? ' class="x"' : ""; });
    return '<div class="tw"><table class="' + (k || "mt") + '">' + (head ? "<thead><tr>" + head.map(function (h, i) { return '<th scope="col"' + cls[i] + ">" + h.replace("*", "") + "</th>"; }).join("") + "</tr></thead>" : "") + "<tbody>" +
      rows.map(function (r) { return "<tr>" + r.map(function (c, i) { return "<td" + (cls[i] || "") + ">" + c + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";
  }
  function rays(rows, say, signed) {
    var m = Math.max.apply(0, rows.map(function (x) { return Math.abs(x[1]); }).concat(1e-9));
    return '<ul class="rays">' + rows.map(function (x) { return "<li" + (signed ? ' class="' + (x[1] < 0 ? "f" : "u") + '"' : "") + "><span>" + x[0] + '</span><i aria-hidden="true"><b style="width:' + (Math.abs(x[1]) / m * 96).toFixed(1) + '%"></b></i><span>' + say(x[1]) + "</span></li>"; }).join("") + "</ul>";
  }
  function none(t) { return '<p class="none">' + t + "</p>"; }
  function big(v, u) { var a = Math.abs(v), k = a >= 1e12 ? [1e12, "tn"] : a >= 1e9 ? [1e9, "bn"] : [1e6, "m"]; return (v < 0 ? MINUS : "") + esc(unit(u || "USD")) + num(a / k[0], a / k[0] >= 100 ? 0 : 1) + k[1]; }
  function times(v) { return v == null ? q0("n/a") : num(v, 1) + "x"; }
  function pe(h) { return h.f.ey == null ? null : h.f.ey > 0 ? 100 / (h.f.ey / (h.px0 && h.px ? h.px / h.px0 : 1)) : 0; }
  function heavy() { return H.slice().sort(function (a, b) { return Math.abs(b.v) - Math.abs(a.v); }); }
  // The average of a figure over the holdings that have it, by weight; null when they are under a third of the portfolio.
  function mean(k) {
    var s = 0, w = 0;
    H.forEach(function (h) { var v = k(h); if (v != null && isFinite(v)) { s += v * Math.abs(h.v); w += Math.abs(h.v); } });
    return w > Math.abs(total) / 3 ? s / w : null;
  }

  /* Overview ------------------------------------------------------------------------------------- */

  var COLS = [["n", "Company", ""], ["px", "Price", "x"], ["v", "Value", ""], ["w", "Weight", "x"], ["day", "", ""], ["mon", "1 month", "x"], ["gain", "Gain", "x"], ["s", "Since bought", ""], ["pe", "P/E", "x"], ["dy", "Yield", "x"]];
  var MONEY = { EUR: "Euro", USD: "US dollar", GBP: "British pound", CHF: "Swiss franc", DKK: "Danish krone", SEK: "Swedish krona", NOK: "Norwegian krone", JPY: "Japanese yen", HKD: "Hong Kong dollar", PLN: "Polish zloty" };
  function holdings() {
    var k = sort[0], val = function (h) { return k === "n" ? h.n.toLowerCase() : k === "pe" ? pe(h) || null : h[k]; };
    var o = H.map(function (h, i) { return i; }).sort(function (a, b) {
      var x = val(H[a]), y = val(H[b]);
      if (x == null || y == null) return (x == null) - (y == null);   // what has no figure goes last either way
      return (x < y ? -1 : x > y ? 1 : 0) * sort[1];
    });
    var head = COLS.map(function (c) { return '<th scope="col"' + (c[2] ? ' class="x"' : "") + (c[0] === k ? ' aria-sort="' + (sort[1] < 0 ? "descending" : "ascending") + '"' : "") + '><button type="button" data-k="' + c[0] + '">' + (c[1] || dayWord()) + "</button></th>"; }).join("");
    var cell = function (x, i) { return "<td" + (COLS[i][2] ? ' class="x"' : "") + ">" + x + "</td>"; };
    return '<div class="tw"><table class="hh hd"><thead><tr>' + head + "</tr></thead><tbody>" + o.map(function (i) {
      var h = H[i], p = pe(h);
      return "<tr" + (i === sel ? ' class="on"' : "") + ">" + ['<button type="button" data-i="' + i + '">' + co(h, who(h)) + "</button>", h.px == null ? "" : esc(unit(h.u)) + num(h.px, 2), money(h.v), q0(share(h.w, 1)), pc(h.day, 2), pc(h.mon), gained(h.gain), pc(h.s), q0(p == null ? "" : p ? num(p, 1) + "x" : "Loss"), q0(h.known ? num(h.dy, 1) + "%" : "")].map(cell).join("") + "</tr>";
    }).join("") + "<tr>" + [co(null, "Cash"), "", money(S.cash), q0(share(total ? S.cash / total * 100 : 0, 1)), "", "", "", "", "", ""].map(cell).join("") + "</tr></tbody></table></div>";
  }
  function allocation() {
    var o = {}, cash = split === "u" ? S.base : "Cash";
    H.forEach(function (h) { var k = split === "u" ? h.u : h[split]; o[k] = (o[k] || 0) + h.w; });
    if (S.cash) o[cash] = (o[cash] || 0) + S.cash / total * 100;
    var a = Object.keys(o).map(function (k) { return [split === "u" && MONEY[k] || esc(k), o[k]]; }).sort(function (x, y) { return y[1] - x[1]; });
    if (a.length > 8) { var rest = a.splice(7); a.push(["The rest", rest.reduce(function (s, x) { return s + x[1]; }, 0)]); }
    return rays(a, function (v) { return share(v, 1); });
  }
  function moved() {
    var a = H.map(function (h) { return [h, mv === 2 ? h.gain : mv ? h.monE : h.day == null ? null : h.dayE]; }).filter(function (x) { return x[1] != null && Math.abs(x[1]) >= 0.5; });
    a = a.sort(function (x, y) { return Math.abs(y[1]) - Math.abs(x[1]); }).slice(0, FEW).sort(function (x, y) { return y[1] - x[1]; });
    return a.length ? rays(a.map(function (x) { return [co(x[0], who(x[0]), true), x[1]]; }), gained, true) : none("Nothing to show yet.");
  }
  function published() {
    var names = H.filter(function (h) { return h.co; }).map(function (h) { return { h: h, re: h.n.length > 2 ? new RegExp("(^|[^A-Za-z0-9])" + h.n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "($|[^A-Za-z0-9])") : null }; }), out = [];
    P.docs.some(function (d) {
      var m = names.filter(function (x) { return d.x ? d.x === x.h.co.s : x.re && x.re.test(d.t + " " + d.s); });
      if (m.length) out.push([q0(date(d.d)), co(m[0].h, '<a href="' + BASE + esc(d.u) + '">' + esc(d.t) + "</a>")]);
      return out.length === 5;
    });
    return out.length ? tb(null, out, "mt nx") : none("Nothing yet.");
  }
  function against() {
    var w = P.facts && P.facts.world || {}, ey = mean(function (h) { return h.f.ey; }), row = function (t, a, b) { return a == null || b == null ? null : [t, a, b]; };
    var rows = [row("Price to earnings", ey > 0 ? times(100 / ey) : null, w.pe ? q0(times(w.pe)) : null), row("Sales growth", pc(mean(function (h) { return h.f.rg; })) || null, w.rg == null ? null : pc(w.rg)),
      row("Operating margin", mean(function (h) { return h.f.om; }) == null ? null : num(mean(function (h) { return h.f.om; }), 0) + "%", w.om == null ? null : q0(num(w.om, 0) + "%"))].filter(Boolean);
    return rows.length ? blk("Against the market", tb(["", "Yours", "Market"], rows)) : "";
  }
  function overview() {
    var h = H[sel], list = blk("Holdings", holdings(), small("Choose one to see everything about it"));
    if (h) return holding(h) + list;
    var g = H.filter(function (x) { return x.gain != null; }), sum = g.reduce(function (s, x) { return s + x.gain; }, 0), paid = g.reduce(function (s, x) { return s + Math.abs(x.c); }, 0);
    var ey = mean(function (x) { return x.f.ey; }), inc = income(), w = P.facts && P.facts.world || {};
    return fig([["Value", money(total)], H.some(function (x) { return x.day != null; }) && [dayWord(), pc(F.dayP, 2), money(F.dayE, 0, true)], paid && ["Since bought", pc(sum / paid * 100), money(sum, 0, true)], F.on && ["12 months", pc(F.y), "World " + pc(F.my)],
        H.some(function (x) { return x.known; }) && ["Dividends a year", money(inc), num(total ? inc / total * 100 : 0, 1) + "% yield"], ey > 0 && ["Price to earnings", times(100 / ey), w.pe ? "Market " + times(w.pe) : ""], ["Cash", money(S.cash), share(total ? S.cash / total * 100 : 0, 1)]]) + plot() + list +
      two(blk("What moved it", moved(), chips("mv", [[dayWord(), 0], ["1 month", 1], ["Since bought", 2]], mv)), '<div class="col">' + blk("Where your money is", allocation(), chips("split", [["Sector", "k"], ["Country", "l"], ["Currency", "u"]], split)) + against() + "</div>") +
      two(blk("Next", (function (a) { return a.length ? tb(null, a.map(function (e) { return [q0(date(e.d)), co(e.h, e.t), q0(e.k)]; }), "mt nx") : none("Nothing in the calendar."); })(events().slice(0, 5))), blk("Published on your holdings", published()));
  }

  /* One holding ------------------------------------------------------------------------------------ */

  function holding(h) {
    var f = h.f, p = pe(h), us = h.co && h.co.m === "us", deals = f["in"], votes = f.vo, target = f.tg && h.px && h.co ? f.tg / (h.co.u === "GBP" && /\.L$/.test(h.co.s) ? 100 : 1) : null;
    var row = function (t, v) { return v == null || v === false || v === "" ? null : [t, v]; }, list = function (a) { return a.filter(Boolean); };
    var dear = list([row("Price to earnings", p ? times(p) : p === 0 ? "Loss" : null), row("Its five-year average", f.ps && times(f.ps[0])), row("Lowest and highest", f.ps && num(f.ps[1], 0) + "x to " + num(f.ps[2], 0) + "x"), row("Its sector", f.pm && times(f.pm)), row("Dividend yield", h.known && num(h.dy, 1) + "%")]);
    var firm = list([row("Sales growth", pc(f.rg)), row("Profit growth", pc(f.ng)), row("Operating margin", f.om == null ? null : share(f.om, 1)), row("Free cash flow", f.fc == null ? null : big(f.fc, f.cu)), row(f.nd < 0 ? "Net cash" : "Net debt", f.nd == null ? null : big(Math.abs(f.nd), f.cu)), row("Debt to equity", f.de == null ? null : num(f.de, 1) + "x")]).slice(0, 5);
    var rest = list([row("Analysts who say buy", votes && votes[0] + " of " + (votes[0] + votes[1] + votes[2])), row("Their target price", target && esc(unit(h.u)) + num(target, 2)), row("From today's price", target && pc((target / h.px - 1) * 100)),
      us && P.facts.insiders ? row("Its executives, 45 days", deals ? '<span class="lines">' + list([deals[0] && deals[0] + (deals[0] > 1 ? " purchases, " : " purchase, ") + big(deals[1]), deals[2] && deals[2] + (deals[2] > 1 ? " sales, " : " sale, ") + big(deals[3])]).join("<br>") + "</span>" : "No trades") : null, row("Next results", f.nx ? date(f.nx[0]) + (f.nx[1] ? ", expected" : "") : "Not announced")]);
    var mine = list([row("Bought", h.d && date(h.d, true)), row("Shares", (h.q < 0 ? MINUS : "") + (hid ? "••••" : num(h.q, h.q % 1 ? 4 : 0))), row("What you paid", h.c == null ? null : money(h.c)), row("Dividends a year", h.known && money(h.inc)), row("Share of your risk", h.rk == null ? null : share(+h.rk.toFixed(0), 0)), sources().length > 1 && row("At", esc(h.at.join(", ")))]);
    var wire = h.co ? news[h.co.s] : [], own = blk("Your purchase", tb(null, mine));
    var said = [dear.length > 1 && blk("Is it expensive", tb(null, dear)), firm.length && blk("The business", tb(null, firm)), h.co && rest.length && blk("What others do", tb(null, rest))].filter(Boolean), sheets;
    // With no news (Yahoo has little on European shares) the purchase takes its place among the others.
    if (wire && !wire.length) { said.push(own); sheets = said.length > 3 ? two(said[0], said[1]) + two(said[2], said[3]) : two.apply(null, said); }
    else sheets = two.apply(null, said) + two(own, blk("News", !wire ? none("Loading the news.") : tb(null, wire.slice(0, mine.length).map(function (n) { var d = new Date(n.a * 1000); return ['<a href="' + esc(n.u) + '" target="_blank" rel="noopener" translate="no">' + esc(n.t) + "</a>", q0(n.a ? date(d.toISOString().slice(0, 10)) : "")]; }), "mt nw")));
    return '<div class="sh top">' + (h.co && h.co.g ? logo(h) : "") + "<h2>" + who(h) + '</h2><button type="button" class="back" data-back>Back to your portfolio</button></div>' +
      fig([h.px != null ? ["Price", esc(unit(h.u)) + num(h.px, 2)] : ["Worth", money(h.v)], h.day != null && [dayWord(), pc(h.day, 2)], h.mon != null && ["1 month", pc(h.mon)], h.gain != null && ["Your gain", gained(h.gain)], h.s != null && ["Since bought", pc(h.s)], h.px != null && ["Worth", money(h.v)], ["Weight", share(h.w, 1)]]) + plot() +
      sheets +
      (page(h.co) ? '<p class="act"><a class="btn" href="' + page(h.co) + '"><span>Everything on ' + who(h) + "</span></a></p>" : "");
  }
  function readNews(h) {
    var s = h && h.co && h.co.s;
    if (!s || news[s]) return;
    if (!LIVE || !LIVE.api) { news[s] = []; return; }
    LIVE.get("/headlines?s=" + encodeURIComponent(s)).then(function (j) { news[s] = (j.items || []).filter(function (n) { return /^https:\/\//.test(n.u); }); }, function () { news[s] = []; }).then(function () { if (H[sel] === h && view === "overview") render(); });
  }

  /* Dividends --------------------------------------------------------------------------------------- */

  function income() { return H.reduce(function (s, h) { return s + (h.inc || 0); }, 0); }
  function coming() { var a = [], now = today(); H.forEach(function (h) { a = a.concat((h.pays || []).filter(function (p) { return p.pay >= now && p.v > 0; })); }); return a.sort(function (x, y) { return x.pay < y.pay ? -1 : x.pay > y.pay ? 1 : y.v - x.v; }); }
  function dividendsPane() {
    var inc = income(), a = H.filter(function (h) { return h.inc > 0; }).sort(function (x, y) { return y.inc - x.inc; }), next = coming(), paid = a.filter(function (h) { return h.c > 0; }), w = P.facts && P.facts.world || {}, now = today(), y = +now.slice(0, 4);
    if (!inc) return none("None of your holdings has paid a dividend in the last year, or Nortivo does not follow them.");
    var grown = a.filter(function (h) { return h.grow != null; }), gs = grown.reduce(function (s, h) { return s + h.inc; }, 0), cost = paid.reduce(function (s, h) { return s + h.c; }, 0), rate = inc / total;
    var soon = function (h) { return (h.pays || []).filter(function (p) { return p.pay >= now; }).sort(function (p, q) { return p.pay < q.pay ? -1 : 1; })[0]; };
    var ex = function (h) { return (h.pays || []).filter(function (p) { return p.ex > now; }).sort(function (p, q) { return p.ex < q.ex ? -1 : 1; })[0]; };
    var say = function (p, k) { return p ? (p.sure ? "" : "About ") + date(p[k]) : ""; };
    var years = [0, 1, 2, 3].map(function (n) {
      var end = n ? (y - n) + "-12-31" : now, was = n ? (y - n - 1) + "-12-31" : plus(now, -365), sum = function (from, till) { return H.reduce(function (s, h) { return s + (h.paidIn ? h.paidIn(from, till) : 0); }, 0); };
      var v = sum((y - n - 1) + "-12-31", end), before = sum((y - n - 2) + "-12-31", was);
      return [String(y - n) + (n ? "" : " so far"), money(v), before ? pc((v / before - 1) * 100) : ""];
    });
    var owed = a.filter(function (h) { return h.out != null; }).sort(function (x, z) { return z.out - x.out; }).slice(0, 6);
    return fig([["Dividends a year", money(inc)], ["Yield", num(rate * 100, 1) + "%", w.dy ? "Market " + num(w.dy, 1) + "%" : ""], cost && ["On what you paid", num(paid.reduce(function (s, h) { return s + h.inc; }, 0) / cost * 100, 1) + "%"], gs && ["Growth a year", pc(grown.reduce(function (s, h) { return s + h.grow * h.inc; }, 0) / gs), "Last five years"], ["A month, on average", money(inc / 12)], next[0] && ["Next payment", money(next[0].v), (next[0].sure ? "" : "About ") + date(next[0].pay)]]) +
      blk("Month by month", '<div id="dv"><canvas role="img" aria-label="Dividends expected in each of the next twelve months"></canvas></div>', small("Expected over the next 12 months, before tax")) +
      blk("Who pays you", tb(["Company", "A year", "*Share", "*Yield", "*On what you paid", "*Growth a year", "*Earnings paid out", "*Buy before", "Next payment"], a.map(function (h) {
        return [co(h, who(h), true), money(h.inc), q0(num(h.inc / inc * 100, 0) + "%"), num(h.dy, 1) + "%", h.c > 0 ? num(h.inc / h.c * 100, 1) + "%" : "", pc(h.grow, 0), q0(h.out == null ? "" : h.out > 999 ? "Over 999%" : num(h.out, 0) + "%"), q0(say(ex(h), "ex")), say(soon(h), "pay")];
      }), "hh pays")) +
      two(blk("Next payments", tb(null, next.slice(0, 6).map(function (p) { return [q0(date(p.pay)), co(p.h, who(p.h), true), money(p.v)]; }), "mt nx")), owed.length && blk("Can they afford it", rays(owed.map(function (h) { return [co(h, who(h), true), Math.min(h.out, 999)]; }), function (v) { return num(v, 0) + "%"; }), small("Share of earnings paid out"))) +
      two(blk("If you reinvest them", tb(["Dividends a year", "Spent", "Reinvested"], [1, 5, 10, 20].map(function (n) { var v = inc * Math.pow(1.05, n); return ["In " + n + (n > 1 ? " years" : " year"), money(v), money(v * Math.pow(1 + rate, n))]; })), small("Growing 5% a year")), blk("What these holdings paid", tb(["Year", "Paid", "Change"], years)));
  }

  /* Risk -------------------------------------------------------------------------------------------- */

  // Five-day moves again: how far the portfolio went for each move of something else, over the years there are.
  function follow(sym, level) {
    var a = data.us && data.us.series[sym] ? series("us", sym) : null, s0 = Math.max(first, E - 756), x = [], y = [], i, k, lv = [], mx, my, sxy = 0, sxx = 0;
    if (!a || !F.on || E - lastOf(a) > STALE) return null;
    if (level) { lv[E] = level; for (i = E; i > s0; i--) lv[i - 1] = lv[i] / Math.exp(step(a, i) / 1e4); }
    for (i = s0 + 5; i <= E; i++) { if (level) x.push(lv[i] - lv[i - 5]); else { for (k = 0, mx = 0; k < 5; k++) mx += step(a, i - k); x.push(Math.exp(mx / 1e4) - 1); } y.push(T[i] / T[i - 5] - 1); }
    if (x.length < 100) return null;
    mx = x.reduce(function (p, q) { return p + q; }, 0) / x.length; my = y.reduce(function (p, q) { return p + q; }, 0) / y.length;
    x.forEach(function (v, j) { sxy += (v - mx) * (y[j] - my); sxx += (v - mx) * (v - mx); });
    return sxx ? sxy / sxx : null;
  }
  function crises() {
    var c = P.facts && P.facts.crises || [], wf = P.facts && P.facts.worldFalls || [];
    return c.map(function (name, i) {
      var s = 0, w = 0, n = 0, all = H.reduce(function (t, h) { return t + Math.abs(h.v); }, 0) || 1;
      H.forEach(function (h) { var v = h.co ? (h.f.fl || [])[i] : h.src ? wf[i] : null; if (v == null) return; s += v * h.v; w += Math.abs(h.v); n++; });
      return w / all >= 0.5 ? { n: name, v: s / w * (all / (all + Math.max(0, S.cash))), w: wf[i], k: n } : null;
    }).filter(Boolean);
  }
  function matrix() {
    var a = heavy().filter(function (h) { return h.a; }).slice(0, FEW), mvs = a.map(function (h) { var o = []; for (var j = E - YEAR + 5; j <= E; j++) o.push(h.a[j] / h.a[j - 5] - 1); var m = o.reduce(function (p, q) { return p + q; }, 0) / o.length; return o.map(function (v) { return v - m; }); });
    var dot = function (x, y) { return x.reduce(function (s, v, i) { return s + v * y[i]; }, 0); };
    if (a.length < 2) return "";
    var tag = function (h) { return '<span translate="no" title="' + esc(h.n) + '">' + esc(short(h.t).split("-")[0].slice(0, 5)) + "</span>"; };
    return '<table class="cor"><thead><tr><th></th>' + a.map(function (h) { return '<th scope="col">' + tag(h) + "</th>"; }).join("") + "</tr></thead><tbody>" + a.map(function (h, i) {
      return '<tr><th scope="row">' + tag(h) + "</th>" + a.map(function (g, j) {
        if (i === j) return "<td></td>";
        var v = dot(mvs[i], mvs[j]) / (Math.sqrt(dot(mvs[i], mvs[i]) * dot(mvs[j], mvs[j])) || 1), p = Math.max(0, v);
        return '<td style="background:rgba(207,217,255,' + (p * p * 0.9).toFixed(2) + ");color:" + (v > 0.75 ? "#000" : "var(--ink)") + '">' + (+v.toFixed(1) < 0 ? MINUS : "") + num(+v.toFixed(1), 1) + "</td>";
      }).join("") + "</tr>";
    }).join("") + "</tbody></table>";
  }
  function riskPane() {
    if (!F.on) return none("The risk needs at least one holding that Nortivo has prices for.");
    var cr = crises(), usd = H.reduce(function (s, h) { return s + (h.u === "USD" ? h.w : 0); }, 0), what = [], add = function (t, v) { if (v != null && isFinite(v)) what.push([t, Math.max(-100, v)]); };
    var other = 100 - usd - (S.base === "USD" ? S.cash / total * 100 : 0), nd = follow("^NDX"), oil = follow("CL=F"), up = P.yield ? follow("^TNX", P.yield) : null, covid = cr.filter(function (c) { return /2020/.test(c.n); })[0];
    if (covid) add("Another 2020", covid.v);
    add("Stocks fall 20%", F.beta == null ? null : -20 * F.beta); add("Tech falls 30%", nd == null ? null : -30 * nd);
    if (S.base !== "USD" && usd > 0) { add("The dollar falls 10%", -usd / 10); add("The dollar rises 10%", usd / 10); } else if (S.base === "USD" && other > 1) add("The dollar rises 10%", -other / 11);
    add("Rates rise 1 point", up == null ? null : up * 100); if (oil != null) { add("Oil falls 30%", -30 * oil); add("Oil rises 30%", 30 * oil); }
    what.sort(function (a, b) { return a[1] - b[1]; });
    var big3 = heavy().slice(0, 3).reduce(function (s, h) { return s + h.w; }, 0), top = H.filter(function (h) { return h.rk != null; }).sort(function (a, b) { return b.rk - a.rk; }), worst = 0, on = E, i;
    for (i = E - YEAR + 1; i <= E; i++) if (T[i] / T[i - 1] - 1 < worst) { worst = T[i] / T[i - 1] - 1; on = i; }
    var loss = F.beta == null ? null : total * -0.2 * F.beta, m = matrix();
    return fig([loss == null ? ["Volatility", num(F.vol, 1) + "%"] : [loss < 0 ? "If stocks fall 20%, you lose" : "If stocks fall 20%, you gain", money(Math.abs(loss))], ["Deepest fall", pc(F.fall), "In 12 months"], ["Worst day", pc(worst * 100), date(axisDay(on).toISOString().slice(0, 10))], loss != null && ["Volatility", num(F.vol, 1) + "%", "World " + num(F.mvol, 1) + "%"], F.beta != null && ["Beta", (F.beta < 0 ? MINUS : "") + num(F.beta, 2), "To the world"], H.length > 3 && ["Three largest", num(big3, 1) + "%", "Of your portfolio"]]) +
      two(what.length && blk("What if", rays(what, pc, true), small("Estimated")), cr.length && blk("In past crises", tb(["", "Yours", "World", "*Listed then"], cr.map(function (c) { return [c.n, pc(c.v), pc(c.w), q0(c.k + " of " + H.length)]; })), small("These holdings, then"))) +
      two(m && blk("What moves together", m, small("1 always, 0 each on its own")), blk("Where the risk is", tb(["Company", "Weight", "Risk", "Difference"], top.slice(0, FEW).map(function (h) { var d = Math.round(h.rk) - Math.round(h.w); return [co(h, who(h), true), q0(share(h.w, 0)), share(+h.rk.toFixed(0), 0), q0(d ? (d < 0 ? MINUS : "+") + Math.abs(d) : "0")]; }), "mt rk")));
  }

  /* Calendar ---------------------------------------------------------------------------------------- */

  var AHEAD = 75, REGION = { US: ["USD", "in dollars", "US"], EA: ["EUR", "in euros", "Euro area"], UK: ["GBP", "in pounds", "UK"] };
  function events() {
    var now = today(), end = plus(now, AHEAD), out = [];
    H.forEach(function (h) {
      var r = h.f && h.f.nx || h.r;
      if (r && r[0] >= now && r[0] <= end) out.push({ d: r[0], t: who(h) + " results", why: share(h.w, 1) + " of your portfolio" + (r[1] ? ", date expected" : ""), k: "Results", h: h, u: h.usual });
      (h.pays || []).forEach(function (p) { if (p.ex > now && p.ex <= end && p.v > 0) out.push({ d: p.ex, t: who(h) + " ex-dividend", why: "Hold it the day before and you are paid " + money(p.v) + (p.sure ? " on " : " about ") + date(p.pay) + "", k: "Dividend", h: h }); });
    });
    (P.econ || []).forEach(function (e) {
      var z = REGION[e[2]], w = z ? H.reduce(function (s, h) { return s + (h.u === z[0] ? h.w : 0); }, 0) + (S.base === z[0] ? S.cash / total * 100 : 0) : 0;
      if (e[0] >= now && e[0] <= end && w >= 5) out.push({ d: e[0], t: esc(e[1]) + (e[3] || e[1].toLowerCase().indexOf(z[2].toLowerCase()) >= 0 ? "" : ", " + z[2]), why: num(w, 0) + "% of your portfolio is " + z[1], k: e[3] ? "Central bank" : "Economy" });
    });
    return out.sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : (b.h ? b.h.w : 0) - (a.h ? a.h.w : 0); });
  }
  function weeks(all) {
    var o = {};
    all.forEach(function (e) { var d = new Date(at(e.d)), m = plus(e.d, -((d.getUTCDay() + 6) % 7)); (o[m] = o[m] || []).push(e); });
    return Object.keys(o).map(function (m) {
      var seen = [], w = 0, names = [];
      o[m].forEach(function (e) { if (e.h && e.k === "Results" && seen.indexOf(e.h) < 0) { seen.push(e.h); w += e.h.w; names.push(who(e.h)); } });
      o[m].forEach(function (e) { if (e.k === "Central bank") names.push(e.t); });
      return { d: m, w: w, t: names.slice(0, 3).join(", ") + (names.length > 3 ? " and " + (names.length - 3) + " more" : "") };
    }).filter(function (x) { return x.w > 0; }).sort(function (a, b) { return b.w - a.w; });
  }
  function calendarPane() {
    var all = events(), res = all.filter(function (e) { return e.k === "Results"; }), div = all.filter(function (e) { return e.k === "Dividend"; }), banks = all.filter(function (e) { return e.k === "Central bank"; }), GROUP = { Results: ["Results"], Dividends: ["Dividend"], Economy: ["Economy", "Central bank"] };
    if (!all.length) return none("Nothing in the calendar for your holdings yet.");
    var seen = []; res.forEach(function (e) { if (seen.indexOf(e.h) < 0) seen.push(e.h); });
    var a = all.filter(function (e) { return kind === "All" || GROUP[kind].indexOf(e.k) >= 0; }), wk = weeks(all).slice(0, 5), last = H.filter(function (h) { return h.was != null; }).sort(function (x, y) { return Math.abs(y.was) - Math.abs(x.was); }).slice(0, 6), due = coming().filter(function (p) { return p.pay <= plus(today(), AHEAD); });
    return fig([["Next", date(all[0].d), all[0].t], ["Results to come", String(res.length), res.length ? "By " + date(res[res.length - 1].d) : ""], res.length && ["They are", num(seen.reduce(function (s, h) { return s + h.w; }, 0), 0) + "%", "Of your portfolio"], due.length && ["Dividends to come", money(due.reduce(function (s, p) { return s + p.v; }, 0)), "By " + date(due[due.length - 1].pay)], banks.length && ["Central banks", String(banks.length), banks[0] ? "From " + date(banks[0].d) : ""]]) +
      blk("Coming up", a.length ? tb(["Date", "What", "*Why it matters to you", "*Usual move", "*At stake", "*Kind"], a.slice(0, 40).map(function (e) { return [q0(date(e.d)), co(e.h, e.t), q0(e.why), e.u ? "±" + num(e.u, 1) + "%" : "", e.u ? "±" + money(Math.abs(e.h.v) * e.u / 100) : "", q0(e.k)]; }), "hh ag") : none("None in the next " + AHEAD + " days."), chips("kind", ["All", "Results", "Dividends", "Economy"].map(function (k) { return [k, k]; }), kind)) +
      two(last.length && blk("After their last results", rays(last.map(function (h) { return [co(h, who(h), true), h.was]; }), pc, true), small("That day")), wk.length && blk("Weeks with the most at stake", tb(null, wk.map(function (w) { return [q0(date(w.d)), w.t, num(w.w, 0) + "%"]; }), "mt nx"), small("Of your portfolio")));
  }

  /* The line of light, and the rays of the dividends: the light of the Markets front (assets/markets-front.js) -- */

  function sheet(c) { var r = Math.min(window.devicePixelRatio || 1, 2), w = c.clientWidth, h = c.clientHeight, g; c.width = w * r; c.height = h * r; g = c.getContext("2d"); g.setTransform(r, 0, 0, r, 0, 0); return [g, w, h]; }
  function dice(s) { return function () { s = Math.imul(s ^ s >>> 15, 2246822519) + 1831565813 | 0; return ((s ^ s >>> 14) >>> 0) / 4294967296; }; }
  var FONT = "Inter, sans-serif", box = null;
  function plot() {
    var h = H[sel];
    if (!F.on || (h && !h.a)) return none(h ? "Nortivo has no price history for this holding." : "The chart needs at least one holding that Nortivo has prices for.");
    return '<div class="bar"><span id="key" class="key"></span>' + chips("rng", [["1M", 21], ["3M", 63], ["6M", 126], ["1Y", YEAR], ["3Y", 756]], rng) + '</div><div id="plot"><canvas role="img" aria-label="Return over the range chosen, against the MSCI World"></canvas></div>';
  }
  function chart() {
    var cv = $("#plot canvas"); if (!cv || !cv.clientWidth) return;
    var hd = H[sel], o = sheet(cv), g = o[0], w = o[1], h = o[2], tiny = w < 700, s0 = Math.max(hd ? firstOf(series(hd.src.key, hd.src.sym)) : first, E - rng), a = (hd ? hd.a : T).slice(s0, E + 1), b = M.slice(s0, E + 1), n = a.length, i;
    a = a.map(function (v) { return (v / a[0] - 1) * 100; }); b = b.map(function (v) { return (v / b[0] - 1) * 100; });
    var all = a.concat(b), lo = Math.min.apply(0, all), hi = Math.max.apply(0, all), pad = (hi - lo) * 0.1 || 1; lo -= pad; hi += pad;
    var side = parseFloat(getComputedStyle($("#plot")).getPropertyValue("--side")) || 0, xl = Math.max(16, $("#pane").getBoundingClientRect().left - cv.getBoundingClientRect().left + side), xr = w - xl - 52, y0 = 26, y1 = h - 38, r = dice(9);
    var X = function (k) { return xl + (xr - xl) * k / (n - 1); }, Y = function (v) { return y1 - (y1 - y0) * (v - lo) / (hi - lo); };
    box = { xl: xl, xr: xr, n: n };
    var gap = [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500].filter(function (x) { return (hi - lo) / x <= 4; })[0] || 1000, v; g.font = "400 12px " + FONT;
    for (v = Math.ceil(lo / gap) * gap; v <= hi; v += gap) {
      v = +v.toFixed(2); g.strokeStyle = "rgba(242,243,243," + (v ? 0.07 : 0.2) + ")"; g.beginPath(); g.moveTo(xl, Y(v)); g.lineTo(xr, Y(v)); g.stroke();
      g.fillStyle = "#8a9093"; g.fillText((v > 0 ? "+" : v < 0 ? MINUS : "") + Math.abs(v) + "%", xr + 14, Y(v) + 4);
    }
    var was = -1, lx = -99, near = rng <= 66; g.textAlign = "center";
    for (i = 0; i < n; i++) {
      var d = axisDay(s0 + i), k = near ? Math.floor((d.getTime() / 864e5 + 3) / 7) : d.getUTCMonth();
      if (k !== was && was !== -1 && X(i) - lx > (tiny ? 70 : 110) && X(i) < xr - 20) { g.fillStyle = "#8a9093"; g.fillText(near ? d.getUTCDate() + " " + mon(d.getUTCMonth()) : d.getUTCMonth() ? mon(d.getUTCMonth()) : d.getUTCFullYear(), Math.max(xl + 12, X(i)), h - 10); lx = X(i); }
      was = k;
    }
    g.textAlign = "left";
    var path = function (z) { g.beginPath(); for (var j = 0; j < n; j++) g[j ? "lineTo" : "moveTo"](X(j), Y(z[j])); };
    path(b); g.strokeStyle = "rgba(77,163,255,.75)"; g.lineWidth = 1.2; g.lineJoin = "round"; g.stroke();
    // What was paid, on the same scale; the price then and the price now differ by the gain at the last close.
    var paid = hd && hd.c > 0 && hd.v0 > 0 ? (hd.a[E] * hd.c / hd.v0 / hd.a[s0] - 1) * 100 : null, shown = paid != null && paid > lo && paid < hi;
    if (shown) { g.setLineDash([4, 5]); g.lineWidth = 1; g.strokeStyle = "#8a9093"; g.beginPath(); g.moveTo(xl, Y(paid)); g.lineTo(xr, Y(paid)); g.stroke(); g.setLineDash([]); }
    var c = cur == null ? n - 1 : Math.max(0, Math.min(n - 1, cur)), ex = X(c), ey = Y(a[c]);
    g.save(); g.globalCompositeOperation = "lighter";
    [[tiny ? 70 : 150, 0.3], [tiny ? 34 : 64, 0.3]].forEach(function (z) {
      var R0 = Math.max(4, Math.min(z[0], ey - 1, w - ex - 1)), q = g.createRadialGradient(ex, ey, 0, ex, ey, R0);
      q.addColorStop(0, "rgba(170,190,255," + z[1] + ")"); q.addColorStop(0.45, "rgba(140,160,255," + z[1] * 0.3 + ")"); q.addColorStop(1, "rgba(120,140,255,0)"); g.fillStyle = q; g.fillRect(ex - R0, ey - R0, R0 * 2, R0 * 2);
    });
    for (i = 0; i < (tiny ? 700 : 2200); i++) {
      var p = Math.floor(r() * n), deep = -Math.log(1 - r()) * 0.1, lum = r(), f = r(), nx = Math.min(n - 1, p + 1), yy = Y(a[p] + (a[nx] - a[p]) * f) + deep * h;
      if (yy > y1) continue;
      g.fillStyle = "rgba(225,232,255," + (0.06 + 0.45 * lum * Math.exp(-deep * 9)) * (0.35 + 0.65 * p / n) + ")"; g.beginPath(); g.arc(X(Math.min(n - 1, p + f)), yy, 0.5 + lum * 0.9 * Math.exp(-deep * 9), 0, 7); g.fill();
    }
    (tiny ? [[6, 20, 0.08], [2.6, 9, 0.25], [1.3, 4, 1]] : [[12, 40, 0.09], [4.5, 18, 0.3], [1.7, 7, 1]]).forEach(function (z) {
      path(a); var q = g.createLinearGradient(xl, 0, xr, 0); q.addColorStop(0, "rgba(210,220,255," + z[2] * 0.35 + ")"); q.addColorStop(0.6, "rgba(238,242,255," + z[2] * 0.8 + ")"); q.addColorStop(1, "rgba(255,255,255," + z[2] + ")");
      g.strokeStyle = q; g.lineWidth = z[0]; g.lineCap = "round"; g.shadowColor = "rgba(170,190,255,.9)"; g.shadowBlur = z[1]; g.stroke();
    });
    g.shadowBlur = 30; g.shadowColor = "#cfd9ff"; g.fillStyle = "#fff"; for (i = 0; i < 3; i++) { g.beginPath(); g.arc(ex, ey, 3.2, 0, 7); g.fill(); }
    g.restore();
    var bi = hd ? hd.bi - s0 : -1;
    if (bi > 0 && bi < n) { g.fillStyle = "#000"; g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.beginPath(); g.arc(X(bi), Y(a[bi]), 4.5, 0, 7); g.fill(); g.stroke(); }
    if (cur != null) { g.strokeStyle = "rgba(242,243,243,.26)"; g.lineWidth = 1; g.beginPath(); g.moveTo(ex, y0); g.lineTo(ex, y1); g.stroke(); }
    $("#key").innerHTML = "<span><i></i>" + (hd ? who(hd) : "Your portfolio") + " " + pc(a[c]) + '</span><span><i class="b"></i>MSCI World ' + pc(b[c]) + "</span>" + (shown ? '<span><i class="c"></i>What you paid</span>' : "") + (cur == null ? "" : "<span>" + date(axisDay(s0 + c).toISOString().slice(0, 10), true) + "</span>");
  }
  function mon(m) { var t = window.ANDRA_I18N, f = t && t.fmt && t.fmt.mon; return f ? f[m] : MONTHS[m]; }
  function months() {
    var cv = $("#dv canvas"); if (!cv || !cv.clientWidth) return;
    var o = sheet(cv), g = o[0], w = o[1], h = o[2], r = dice(5), d0 = new Date(at(today())), V = [], i; for (i = 0; i < 12; i++) V.push(0);
    coming().forEach(function (p) { var d = new Date(at(p.pay)), k = (d.getUTCFullYear() - d0.getUTCFullYear()) * 12 + d.getUTCMonth() - d0.getUTCMonth(); if (k >= 0 && k < 12) V[k] += p.v; });
    var mx = Math.max.apply(0, V.concat(1e-9)), s = w / 12, y0 = h - 36; g.font = "400 14px " + FONT; g.textAlign = "center"; g.strokeStyle = "rgba(242,243,243,.2)"; g.beginPath(); g.moveTo(0, y0 + 0.5); g.lineTo(w, y0 + 0.5); g.stroke();
    V.forEach(function (v, m) {
      var x = s * (m + 0.5), y = y0 - (y0 - 56) * v / mx, k = (d0.getUTCMonth() + m) % 12, i;
      if (v > 0) {
        g.save(); g.globalCompositeOperation = "lighter";
        for (i = 0; i < 150; i++) { var t = r(), d = (r() + r() + r() - 1.5) * s * 0.2; g.fillStyle = "rgba(225,232,255," + (0.08 + 0.5 * r() * (1 - t)) + ")"; g.beginPath(); g.arc(x + d * (0.3 + t), y + (y0 - y) * t, 0.4 + r() * 0.8, 0, 7); g.fill(); }
        var q = g.createLinearGradient(0, y, 0, y0 + 0.01); q.addColorStop(0, "#fff"); q.addColorStop(1, "rgba(200,212,255,.12)"); g.strokeStyle = q; g.shadowColor = "rgba(170,190,255,.9)";
        [[5, 20, 0.3], [1.6, 8, 1]].forEach(function (z) { g.globalAlpha = z[2]; g.lineWidth = z[0]; g.shadowBlur = z[1]; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y0); g.stroke(); });
        g.shadowBlur = 22; g.fillStyle = "#fff"; g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); g.fill(); g.restore();
      }
      if (w > 560) { g.fillStyle = "#f2f3f3"; g.fillText(money(v), x, y - 18); }
      g.fillStyle = "#8a9093"; g.fillText(w > 560 ? mon(k) : mon(k).charAt(0).toUpperCase(), x, h - 10);
    });
  }

  /* Drawing it, and what the foot has to admit ---------------------------------------- */

  function lede() {
    if (view === "dividends") { var p = coming()[0]; return p ? "The next to pay you is " + who(p.h) + ", " + (p.sure ? "on " : "about ") + date(p.pay) + "." : "What your holdings pay you, and when."; }
    if (view === "risk") {
      var top = H.filter(function (h) { return h.rk > 0; }).sort(function (a, b) { return b.rk - a.rk; }).slice(0, 3), sum = function (k) { return top.reduce(function (s, h) { return s + h[k]; }, 0); };
      return top.length === 3 && H.length > 3 ? top.slice(0, 2).map(who).join(", ") + " and " + who(top[2]) + " are " + num(sum("w"), 0) + "% of your portfolio and " + num(sum("rk"), 0) + "% of its risk." : "How far your portfolio could fall, and why.";
    }
    if (view === "calendar") { var w = weeks(events())[0]; return w ? "Your busiest week starts on " + date(w.d) + "." : "What is coming for your holdings."; }
    var d = H.filter(function (h) { return h.day != null && Math.abs(h.dayE) >= 1; }).sort(function (a, b) { return b.dayE - a.dayE; }), up = d[0] && d[0].dayE > 0 ? d[0] : null, dn = d.length && d[d.length - 1].dayE < 0 ? d[d.length - 1] : null, when = F.now ? " today" : " at the last close";
    var amt = function (h) { return hid ? "" : " " + money(Math.abs(h.dayE)); };
    return hid || (!up && !dn) ? "Everything you hold, in one place." : up && dn ? who(up) + " adds" + amt(up) + when + " and " + who(dn) + " takes away" + amt(dn) + "." : up ? who(up) + " adds the most" + when + "," + amt(up) + "." : who(dn) + " takes away the most" + when + "," + amt(dn) + ".";
  }
  var PANES = { overview: overview, dividends: dividendsPane, risk: riskPane, calendar: calendarPane };
  function render() {
    if (!S || $("#app").hidden) return;
    $("#pane").innerHTML = PANES[view](); $("#pane").setAttribute("aria-labelledby", "pm-t-" + view);
    $("#lede").innerHTML = lede();
    $$("#tabs button").forEach(function (b) { var on = b.getAttribute("data-v") === view; b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1; });
    chart(); months();
  }
  function draw() { revalue(); bar(); foot(); render(); }
  function foot() {
    var out = H.filter(function (h) { return !h.a && h.v; }), held = H.reduce(function (s, h) { return s + Math.abs(h.v); }, 0), t = [];
    if (snap) t.push("Holdings and what you paid come from Interactive Brokers at the close of " + date(snap.asof, true) + ".");
    if (bookOf(SIM)) t.push("The simulated broker is not a real account: its holdings are invented, bought at the real prices of past days.");
    if (books.some(function (k) { return k.n !== SIM; })) t.push((snap ? "The other brokers' holdings are as you last gave them." : "Holdings are as you last gave them."));
    if (H.some(function (h) { return h.co; })) t.push("Prices are those of the minute, or the last close" + (P.asof ? " (" + date(P.asof, true) + ")" : "") + " where there is none, at the exchange rates of that close.");
    if (S.still.length) t.push("There is no daily price here for " + few(S.still) + ", kept at the last price you gave.");
    if (S.moved) t.push("A fund that follows the MSCI World or the S&P 500 has its price estimated from its index since the day of your file or purchase.");
    if (S.left.length) t.push("Not in the total, for want of a price or an exchange rate: " + few(S.left) + ".");
    t.push("Amounts are in " + S.base + ", and what you paid is at today's exchange rate, so gains leave out currency moves.");
    if (H.some(function (h) { return h.gain == null && h.v; }) && H.some(function (h) { return h.gain != null; })) t.push("The gain since bought counts only the holdings with what you paid.");
    if (F.on) t.push("Return, volatility, beta and risk are today's holdings carried back over the last 12 months, from Nortivo' own prices to " + date(axisDay(E).toISOString().slice(0, 10), true) + "; the last three use five-day moves. They leave out dividends and what you bought or sold on the way.");
    if (out.length && held) t.push("They cover " + num(Math.min(99, Math.floor(cov / held * 100)), 0) + "% of what you hold: there is no price history here for " + few(out.map(function (h) { return h.n; })) + ".");
    if (H.some(function (h) { return h.src && !h.co && h.a; })) t.push("A fund that follows the MSCI World or the S&P 500 is shown with its index's past.");
    if (H.some(function (h) { return h.inc; })) t.push("Dividends ahead repeat those of the last 12 months, before tax; companies can change them. A date is the company's own only where it does not say about or expected.");
    if (H.some(function (h) { return h.inc; }) && H.some(function (h) { return !h.co; })) t.push("What funds and other holdings pay is not counted.");
    if (F.on) t.push("What if is an estimate from how these holdings have moved in five days with each thing over up to three years; past crises count only the shares already listed then, without dividends.");
    t.push("For information only. Not investment advice.");
    $("#note").textContent = t.join(" ");
  }
  function few(a) { return a.slice(0, 6).join(", ") + (a.length > 6 ? " and " + (a.length - 6) + " more" : ""); }
  function sources() { return (link ? [IB] : []).concat(books.map(function (k) { return k.n; })); }
  function names() { var a = sources(); return a.length > 3 ? a.length + " brokers" : a.join(", ").replace(/, ([^,]*)$/, " and $1"); }
  var WHY = {
    expired: "Your Interactive Brokers token has expired. Make a new one and connect again.", token: "Interactive Brokers does not accept that token or that Query ID. Check both.",
    ip: "The token is limited to one IP address. Make one with that field left blank.", query: "Interactive Brokers does not find that query. Check its Query ID.",
    account: "Interactive Brokers says the account is not active.", none: "Interactive Brokers has no report for that day yet. Try again later.",
    busy: "Interactive Brokers has not answered in time. Try again in a minute.", bases: "The query joins accounts with different base currencies. Choose one account in it.",
    report: "The query lacks something this page needs. Add it in Interactive Brokers and update.",
    tries: "Too many tries. Wait an hour and try again."
  };
  function bar(text) {
    var asks = link && /^(expired|token|ip|query|account|bases|report)$/.test(link.problem || "");
    var when = link && link.read ? new Date(link.read) : null, p = function (n) { return (n < 10 ? "0" : "") + n; };
    var said = text || (link && link.problem ? WHY[link.problem] || WHY.busy : books.length ? names() : when ? "Interactive Brokers, read only. Updated " + when.getDate() + " " + MONTHS[when.getMonth()] + " at " + p(when.getHours()) + ":" + p(when.getMinutes()) : "");
    var seen = F.live ? new Date(F.seen * 1000) : null;
    $("#meta").innerHTML = [said, seen ? "Prices at " + p(seen.getHours()) + ":" + p(seen.getMinutes()) + (F.now ? "" : ", " + seen.getDate() + " " + MONTHS[seen.getMonth()]) : P.asof ? "Prices at the close of " + date(P.asof) : ""].filter(Boolean).map(function (x) { return "<span>" + esc(x) + "</span>"; }).join("");
    $("#re").hidden = !asks || busy; $("#up").hidden = !link || asks || busy;
    $("#cn").textContent = demo() ? "Add a broker" : "Brokers";
  }
  // Before there is a portfolio: a line under the title and one thing to do.
  function gate(text, act, href) {
    $("#gate").hidden = false; $("#app").hidden = $("#acts").hidden = true; $("#meta").innerHTML = "";
    $("#lede").innerHTML = text;
    $("#gate").innerHTML = act ? href ? '<a class="btn" href="' + href + '">' + act + "</a>" : '<button type="button" class="btn" data-go>' + act + "</button>" : "";
  }
  // One answer of the function: what is kept, or why there is nothing.
  function take(j) {
    if (j.error) return j.error;
    link = j.link; snap = j.snap; books = (j.books || []).filter(function (k) { return k.n !== SIM; });
    if (link && !snap && !books.length) {
      S = null;
      gate(esc((WHY[link.problem] || WHY.busy) + (j.missing ? " Missing: " + j.missing.join("; ") + "." : "")), "Try again");
      $("[data-go]").setAttribute("data-again", "");
      $("#gate").insertAdjacentHTML("beforeend", ' &nbsp; <button type="button" class="lnk" data-manage>Your brokers</button>');
      return "";
    }
    sel = -1;
    var paint = function () {
      compute();
      $("#gate").hidden = true; $("#app").hidden = $("#acts").hidden = false;
      draw();
      if (LIVE) LIVE.refresh(watched()).catch(function () {});
    };
    var need = ["us", "fx"].filter(function (k) { return P.files[k]; }).map(load), go = function () { gather(); prepare().then(paint, paint); };
    S = S || { base: "EUR" };   // until gather() says
    if (!link && !books.length) { pretend(go); return ""; }
    Promise.all(need).then(go, go);
    return "";
  }
  function refuse(e) {
    if (e === "signin") gate("Sign in to see your portfolio.", "Sign in", BASE + "account/");
    else if (e === "closed") gate("The portfolio monitor is not open yet.");
    else { gate(e === "offline" ? "No connection. Check yours and try again." : "The portfolio did not load.", "Try again"); $("[data-go]").setAttribute("data-again", "state"); }
  }
  function refresh() {
    if (busy) return;
    busy = true;
    if (S) bar("Asking Interactive Brokers for a new report."); else { var b = $("[data-go]"); if (b) { b.disabled = true; b.textContent = "Asking Interactive Brokers"; } }
    A.fn("monitor", { action: "refresh" }).then(function (j) {
      busy = false;
      var e = take(j);
      if (e) { if (S && e !== "signin") bar(WHY.busy); else refuse(e); }
    });
  }
  function start() {
    A.fn("monitor", { action: "state" }).then(function (j) {
      var e = take(j);
      if (e) { refuse(e); return; }
      // IBKR writes the day's report overnight: ask again once the last one is some hours old.
      if (link && snap && !link.problem && Date.now() - Date.parse(link.read) > 6 * 36e5) refresh();
      else if (link && snap && /^(busy|none)$/.test(link.problem || "") && Date.now() - Date.parse(link.tried) > 36e5) refresh();
    });
  }

  /* The brokers ---------------------------------------------------------------------------- */

  var dg = $("#dg"), CLOSE = '<button type="button" class="x" data-x>Close</button>';
  function show(h) { $("#db").innerHTML = CLOSE + h; if (!dg.open) dg.showModal(); var t = $("#dt"); t.tabIndex = -1; t.focus(); }
  function connect() {
    now = IB;
    show('<h2 id="dt">Interactive Brokers</h2><p>Interactive Brokers sends Nortivo a report you define, once you give it a token. The token fetches that report and nothing else.</p>' +
      '<table class="pt"><tbody><tr><td>Holdings, cash and what you paid</td><td>Read</td></tr><tr><td>Orders and transfers</td><td>No access</td></tr><tr><td>Your broker password</td><td>Never asked</td></tr></tbody></table>' +
      '<details><summary>How to get the two numbers</summary><ol class="steps"><li>In Client Portal open <b>Performance &amp; Reports</b>, then <b>Flex Queries</b>.</li><li>Create an <b>Activity Flex Query</b>. Format <b>XML</b>, period <b>Last Business Day</b>, date format <b>yyyyMMdd</b>.</li><li>Add three sections with every field: <b>Account Information</b>, <b>Cash Report</b> and <b>Open Positions</b>. In Open Positions choose <b>Summary</b> and <b>Lot</b>.</li><li>Save it and copy its <b>Query ID</b>.</li><li>On the same page open <b>Flex Web Service Configuration</b>, switch it on and generate a <b>token</b> with the longest life offered. Leave the IP address blank.</li></ol></details>' +
      '<form id="cf"><label class="fl">Token<input id="tk" type="password" autocomplete="off" spellcheck="false" required></label><label class="fl">Query ID<input id="qi" inputmode="numeric" autocomplete="off" required></label>' +
      '<label class="agree"><input type="checkbox" id="ok"><span>Nortivo may keep these holdings, and the token encrypted, to show them to me. I can delete both at any time.</span></label>' +
      '<div class="ac" style="margin:0"><button class="pbtn" id="go" disabled>Connect</button><button type="button" class="lnk" data-c>Another broker</button></div><p class="err" id="er" role="alert"></p></form>');
    $("#ok").onchange = function () { $("#go").disabled = !this.checked; };
    $("#cf").onsubmit = function (e) {
      e.preventDefault();
      if (busy) return;
      var t = $("#tk").value.trim(), q = $("#qi").value.trim(), er = $("#er"), go = $("#go");
      busy = true; go.disabled = true; er.textContent = "Interactive Brokers is writing the report. It can take half a minute.";
      A.fn("monitor", { action: "connect", token: t, query: q }).then(function (j) {
        busy = false;
        if (!j.error) { take(j); manage(); return; }
        if (!er.isConnected) return;
        go.disabled = false; er.textContent = j.error === "signin" ? "Your session has ended. Sign in again." : WHY[j.error] || "It did not work. Try again in a minute.";
      });
    };
  }
  // Every broker with a way in of its own, and how its download is found there. "all" is every movement, not positions.
  var HAND = ["eToro", "ING", "MyInvestor", "Renta 4"], OTHER = "By hand", SIM = "Simulated broker", now = "", kept = null;
  var FILES = {
    "Nordnet": ["all", "Log in to <b>Nordnet</b> and open <b>My Pages → Transactions &amp; Notes</b>.", "Choose all dates and click <b>Export CSV</b>."],
    "Interactive Brokers CSV": ["", "In IBKR Client Portal open <b>Performance &amp; Reports → Statements</b>.", "Export your <b>Open Positions</b> table as <b>CSV</b>."],
    "DEGIRO": ["", "Open <b>Portfolio</b> on DEGIRO's website.", "Choose <b>Export</b>, then <b>CSV</b>."],
    "Revolut": ["all", "In the app open <b>Invest</b>, then <b>More</b> and <b>Documents</b>.", "Choose <b>Account statement</b>, the <b>Excel</b> format and every date since you opened it."],
    "Scalable Capital": ["all", "Open <b>Transactions</b> on Scalable Capital's website.", "Choose <b>Export CSV</b> with every date since you opened the account."],
    "Trade Republic": ["all", "In the app open your <b>Profile</b>, then <b>Account Statements</b>.", "Choose <b>Transaction Export</b> with every date since you opened the account."],
    "Trading 212": ["all", "Open <b>Menu</b>, then <b>History</b>.", "Choose the <b>export</b> icon and every date since you opened the account."],
    "XTB": ["all", "Open <b>Account History</b> on XTB's website.", "Choose <b>Cash Operations</b>, every date since you opened the account, and <b>Export</b>."]
  };
  function demo() { return !link && !!bookOf(SIM); }
  function bookOf(n) { return books.filter(function (k) { return k.n === n; })[0] || null; }
  function dated(iso) { var d = new Date(iso); return d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear(); }
  function choose() {
    show('<h2 id="dt">Add a broker</h2><p>Add as many as you have. They are shown as one portfolio.' + (demo() ? " They take the place of the simulated one." : "") + '</p><input type="search" id="fd" placeholder="Find your broker" aria-label="Find your broker" autocomplete="off"><ul class="bk" id="bk"></ul>');
    var fill = function () {
      var q = $("#fd").value.trim().toLowerCase(), any = false;
      var part = function (t, a) {
        a = a.filter(function (b) { return b.toLowerCase().indexOf(q) >= 0; });
        if (a.length) any = true;
        return a.length ? '<li class="hd">' + t + "</li>" + a.map(function (b) { return '<li><button type="button" data-b="' + esc(b) + '">' + esc(b) + (sources().indexOf(b) >= 0 ? "<span>Added</span>" : "") + "</button></li>"; }).join("") : "";
      };
      var h = part("Updates itself", [IB]) + part("From a file you download there", Object.keys(FILES)) + part("By hand", HAND);
      $("#bk").innerHTML = h + '<li><button type="button" data-b="' + OTHER + '">' + (any ? "Another broker" : "Add it by hand") + "</button></li>";
    };
    $("#fd").oninput = fill; fill();
  }
  function open(b) { now = b; if (b === IB) connect(); else if (FILES[b]) file(); else hand(); }

  /* A made-up account, to try the monitor with: symbol, euros put in and days ago. What was paid is the real close
     of that day, taken back from the last one with the site's own returns. */
  var MADE = [["MSFT", 6000, 760], ["NVDA", 3000, 640], ["ITX.MC", 4500, 700], ["SAN.MC", 3000, 520], ["ASML.AS", 5000, 410], ["JPM", 3500, 590], ["LLY", 3000, 300],
              ["TTE.PA", 2500, 460], ["KO", 2500, 820], ["MC.PA", 3000, 240], ["SHEL.L", 2500, 350], ["NOVO-B.CO", 2000, 180]];
  function made() {
    var pos = [];
    MADE.forEach(function (m) {
      var c = by[m[0]], a = c && c.p && data[c.m] ? series(c.m, c.s) : null, rate = c && P.rates[c.u], d = new Date(at(P.asof) - m[2] * 864e5), sum = 0, i;
      if (!a || !rate || !P.rates.EUR) return;
      if (d.getUTCDay() % 6 === 0) d = new Date(+d - (d.getUTCDay() ? 1 : 2) * 864e5);
      d = d.toISOString().slice(0, 10); i = axisIndex(d);
      if (i < 0 || firstOf(a) > i) return;
      while (++i <= lastOf(a)) sum += step(a, i);
      var paid = c.p / Math.exp(sum / 1e4);
      pos.push({ i: c.i || "", s: c.s, n: c.d || c.n, y: c.s, a: "", u: c.u, q: Math.max(1, Math.round(m[1] / P.rates.EUR * rate / paid)), p: null, on: null, c: +paid.toFixed(4), d: d });
    });
    return pos.length ? { base: "EUR", asof: null, cash: [["EUR", 2240]], pos: pos } : null;
  }
  // With no broker yet the page opens on that account. It is made here on every visit and never kept.
  function pretend(go) {
    var keys = { us: 1, fx: 1 };
    MADE.forEach(function (m) { if (by[m[0]]) keys[by[m[0]].m] = 1; });
    Promise.all(Object.keys(keys).filter(function (k) { return P.files[k]; }).map(load)).then(function () {
      var b = made();
      if (!b) throw 0;
      if (link || books.length) return;   // a broker was added meanwhile
      books = [{ n: SIM, kind: "file", on: new Date().toISOString(), book: b }];
      go();
    }).catch(function () { if (!link && !books.length) gate("The prices could not be read. Try again in a minute, or add a broker.", "Add a broker"); });
  }

  function file() {
    var f = FILES[now];
    show('<h2 id="dt">' + esc(now) + "</h2><p>" + (f[0] ? "Its file lists every purchase and sale. Your holdings are worked out from them." : "Its file lists what you hold.") + '</p><ol class="steps">' + f.slice(1).map(function (x) { return "<li>" + x + "</li>"; }).join("") + "</ol>" +
      '<input type="file" id="fi" class="vh" tabindex="-1" aria-hidden="true" accept=".csv,.txt,.xlsx,.xls"' + (f[0] ? " multiple" : "") + '><button type="button" class="fz" id="fz">Choose the file<span>or drop it here</span></button><p class="err" id="er" role="alert"></p>' +
      '<p class="sm">' + (f[0] ? "If it comes in several files, choose them all at once. They are" : "The file is") + ' read in your browser and stay' + (f[0] ? "" : "s") + ' there. Only the holdings are kept, once you have checked them.</p><div class="ac"><button type="button" class="lnk" data-c>Another broker</button><button type="button" class="lnk" data-hand>Add by hand</button></div>');
    var z = $("#fz"), i = $("#fi");
    z.onclick = function () { i.click(); };
    i.onchange = function () { pour(i.files); i.value = ""; };
    z.ondragover = function (e) { e.preventDefault(); z.classList.add("o"); };
    z.ondragleave = function () { z.classList.remove("o"); };
    z.ondrop = function (e) { e.preventDefault(); z.classList.remove("o"); pour(e.dataTransfer.files); };
  }
  function pour(list) {
    var er = $("#er"), b = now, all = [].slice.call(list || []);
    if (!all.length) return;
    if (all.length > 20 || all.some(function (f) { return f.size > 2e7; })) { er.textContent = "That is too large for a broker's export. Choose the file it names above."; return; }
    er.textContent = "Reading it.";
    Promise.all(all.map(function (f) { return f.arrayBuffer().then(function (x) { var d = new Date(f.lastModified); return { name: f.name, day: new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10), bytes: new Uint8Array(x) }; }); }))
      .then(function (x) { return R.read(x, b); }).catch(function () { return { error: "unknown" }; }).then(function (r) {
        if (!er.isConnected) return;
        if (r.book) { review(r.book); return; }
        er.textContent = r.error === "other" ? "This looks like " + r.other + "'s file. Go back and choose " + r.other + "." : r.error === "pdf" ? "That is a PDF. Choose the CSV or Excel format." : r.error === "xls" ? "That is an old Excel format. Save it as .xlsx or CSV and choose it again."
          : r.error === "empty" ? "That file has no holdings in it." : "That is not the file described above. Check the steps, or add your holdings by hand.";
      });
  }

  /* The table of holdings, the same after a file and by hand: what is kept is what is written in it. */
  function sym(u) { return esc((SIGN[u] || u) + ""); }
  function plainNum(v, d) { return v == null ? "" : String(+v.toFixed(d)); }
  function remark(p) {
    var c = by[p.y], t = [];
    if (p.o === 2) t.push("The file sells more than it buys. Write what you hold, or leave it blank to leave it out.");
    else if (p.o) t.push("The file has a movement that could not be read. Check the quantity.");
    if (!(c && c.p) && !(index(p) && (p.on || p.d))) t.push(p.p != null ? "No daily price here. It stays at the price in the file." : "No daily price here. It stays at what you paid.");
    return t.join(" ");
  }
  function rows() {
    $("#rv").innerHTML = kept.pos.map(function (p, i) {
      var c = by[p.y], n = c ? c.d || c.n : title(p.n || p.s || p.i), m = remark(p);
      return "<tr><td>" + esc(n) + "<small>" + esc([c ? short(c.s) : p.s || p.i, m].filter(Boolean).join(". ")) + "</small>" + (kept.hand ? '<button type="button" class="lnk rm" data-rm="' + i + '">Remove</button>' : "") + '</td><td><input data-q="' + i + '" inputmode="decimal" autocomplete="off" aria-label="Quantity of ' + esc(n) + '" value="' + plainNum(p.q, 8) + '"></td><td><input data-p="' + i + '" inputmode="decimal" autocomplete="off" aria-label="Paid for each share of ' + esc(n) + ", in " + esc(p.u) + '" placeholder="' + sym(p.u) + '" value="' + plainNum(p.c, 4) + '"></td></tr>';
    }).join("") + kept.cash.map(function (c, i) { return "<tr><td>Cash<small>" + esc(c[0]) + '</small></td><td></td><td><input data-cash="' + i + '" inputmode="decimal" autocomplete="off" aria-label="Cash in ' + esc(c[0]) + '" placeholder="' + sym(c[0]) + '" value="' + plainNum(c[1], 2) + '"></td></tr>'; }).join("");
  }
  // What is written, into the book; or the field that is wrong.
  function written() {
    var bad = null, get = function (sel, neg) { var e = $(sel), v = R.typed(e.value); if (!bad && (v !== v || (v < 0 && !neg))) bad = e; return v; };
    kept.pos.forEach(function (p, i) { p.q = get('[data-q="' + i + '"]', true); p.c = get('[data-p="' + i + '"]'); });
    kept.cash.forEach(function (c, i) { c[1] = get('[data-cash="' + i + '"]', true); });
    return bad;
  }
  function keep() {
    var er = $("#er"), go = $("#go"), bad = written(), hand = kept.hand;
    if (bad) { er.textContent = "Write the figure without thousands separators, such as 1234.5."; bad.focus(); return; }
    var pos = kept.pos.filter(function (p) { return p.q; }), cash = kept.cash.filter(function (c) { return c[1]; });
    if (hand && pos.some(function (p) { return p.c == null && p.p == null && !(by[p.y] && by[p.y].p); })) { er.textContent = "A holding with no daily price here needs what you paid."; return; }
    if (!pos.length && !cash.length) { er.textContent = "There is nothing to keep yet."; return; }
    if (busy) return;
    busy = true; go.disabled = true; er.textContent = "";
    A.fn("monitor", { action: "save", broker: now, kind: hand ? "hand" : "file", book: { base: kept.base, asof: kept.asof, cash: cash, pos: pos } }).then(function (j) {
      busy = false;
      if (!j.error) { take(j); manage(); return; }
      if (!er.isConnected) return;
      go.disabled = false; er.textContent = j.error === "signin" ? "Your session has ended. Sign in again." : j.error === "many" ? "Twenty brokers is the most." : "It was not kept. Try again in a minute.";
    });
  }
  function review(b) {
    var had = bookOf(now), blank = b.pos.some(function (p) { return p.c == null; });
    kept = b; kept.hand = false;
    if (!b.cash.length) b.cash = [[b.base, null]];
    b.pos.forEach(function (p) {
      var c = which(p, now);
      p.y = c ? c.s : "";
      // What was written last time for the same holding, if its quantity has not changed.
      var old = had && p.c == null && had.book.pos.filter(function (o) { return (o.i || o.s) === (p.i || p.s) && o.u === p.u && Math.abs(o.q - p.q) < 1e-6; })[0];
      if (old) { p.c = old.c; p.d = p.d || old.d; }
    });
    b.pos.sort(function (x, y) { return (y.o || 0) - (x.o || 0) || Math.abs(y.q * y.p) - Math.abs(x.q * x.p); });
    show('<h2 id="dt">Is this right?</h2><p>' + (!FILES[now][0] ? "DEGIRO's file leaves out what you paid. Add it to see your gains, or leave it blank." : "Worked out from every movement in " + esc(now) + "'s file. Correct whatever is not right" + (blank ? ", and add what you paid where it is blank." : ".")) + '</p><table class="rv"><thead><tr><th>Holding</th><th>Quantity</th><th>Paid a share</th></tr></thead><tbody id="rv" translate="no"></tbody></table><p class="err" id="er" role="alert"></p><div class="ac"><button type="button" class="pbtn" id="go">Add to the portfolio</button><button type="button" class="lnk" data-file>Another file</button></div>');
    rows(); $("#go").onclick = keep;
  }
  function hand() {
    var had = bookOf(now), pickd = null;
    kept = had ? JSON.parse(JSON.stringify(had.book)) : { base: S && S.base || "EUR", asof: null, cash: [], pos: [] };
    kept.hand = true; kept.asof = null;
    if (!kept.cash.length) kept.cash = [[kept.base, null]];
    show('<h2 id="dt">' + (now === OTHER ? "Add by hand" : esc(now)) + '</h2><p>Prices follow the market by themselves. Purchases and sales are yours to keep up to date.</p><form class="hf" id="hf"><label class="w">Company, fund or ISIN<input id="hn" autocomplete="off" spellcheck="false" placeholder="Search" role="combobox" aria-expanded="false" aria-controls="sg" aria-autocomplete="list"><span class="sg" id="sg" hidden></span></label>' +
      '<label>Quantity<input id="hq" inputmode="decimal" autocomplete="off"></label><label><span id="hu">Paid a share</span><input id="hp" inputmode="decimal" autocomplete="off"></label><label>Bought on<input id="hd2" type="date" min="1970-01-01" max="' + new Date().toISOString().slice(0, 10) + '"></label><div class="w"><button class="lnk" id="ha">Add it to the list</button></div></form>' +
      '<table class="rv"><tbody id="rv" translate="no"></tbody></table><p class="err" id="er" role="alert"></p><div class="ac"><button type="button" class="pbtn" id="go">Save</button><button type="button" class="lnk" data-c>Another broker</button></div>');
    rows();
    var n = $("#hn"), g = $("#sg"), er = $("#er"), found = [];
    var set = function (x) { pickd = x; $("#hu").textContent = "Paid a share" + (x ? " (" + (SIGN[x.u] || x.u) + ")" : ""); };
    var shut = function () { g.hidden = true; n.setAttribute("aria-expanded", "false"); };
    var free = function (t) { var isin = R.ISIN.test(t.toUpperCase()) ? t.toUpperCase() : ""; return { n: isin || t, s: "", i: isin, y: "", u: kept.base, t: "Not in the list" }; };
    n.oninput = function () {
      var t = n.value.trim(), q = t.toLowerCase(), rank = function (x) { var s = x.t.toLowerCase(), m = x.n.toLowerCase(); return s === q || (x.i && x.i.toLowerCase() === q) ? 0 : m.indexOf(q) === 0 ? 1 : s.indexOf(q) === 0 ? 2 : m.indexOf(q) > 0 ? 3 : 9; };
      set(null);
      if (!q) { found = []; shut(); return; }
      found = TRACKERS.map(function (f) { return { n: f[0], t: f[1], s: f[1], i: f[2], y: "", u: f[2].slice(0, 2) === "US" ? "USD" : "EUR" }; }).concat(P.companies.map(function (c) { return { n: c.d || c.n, t: short(c.s), s: c.s, i: c.i || "", y: c.s, u: c.u }; }))
        .map(function (x) { return [rank(x), x]; }).filter(function (x) { return x[0] < 9; }).sort(function (a, b) { return a[0] - b[0] || a[1].n.length - b[1].n.length; }).slice(0, 5).map(function (x) { return x[1]; }).concat(q.length > 1 ? [free(t)] : []);
      g.innerHTML = found.map(function (x, i) { return '<button type="button" data-n="' + i + '">' + esc(x.n) + "<span>" + esc(x.t) + "</span></button>"; }).join("");
      g.hidden = !found.length; n.setAttribute("aria-expanded", String(!g.hidden));
    };
    var take1 = function (x) { set(x); n.value = x.n; shut(); $("#hq").focus(); };
    n.onkeydown = function (e) { if (e.key === "ArrowDown" && !g.hidden) { e.preventDefault(); g.firstChild.focus(); } else if (e.key === "Enter" && !g.hidden) { e.preventDefault(); take1(found[0]); } else if (e.key === "Escape" && !g.hidden) { e.preventDefault(); shut(); } };
    g.onkeydown = function (e) { var o = e.key === "ArrowDown" ? "nextElementSibling" : e.key === "ArrowUp" ? "previousElementSibling" : ""; if (o) { e.preventDefault(); (document.activeElement[o] || n).focus(); } };
    g.onclick = function (e) { var b = e.target.closest("[data-n]"); if (b) { e.preventDefault(); take1(found[+b.getAttribute("data-n")]); } };
    $("#hf").onsubmit = function (e) {
      e.preventDefault();
      var x = pickd, q = R.typed($("#hq").value), c = R.typed($("#hp").value), d = $("#hd2").value || null;
      er.textContent = "";
      if (!x) { er.textContent = "Search for the holding and choose it."; n.focus(); return; }
      if (!q) { er.textContent = "Write how many you hold, without thousands separators."; $("#hq").focus(); return; }
      if (c !== c || c < 0) { er.textContent = "Write the figure without thousands separators, such as 1234.5."; $("#hp").focus(); return; }
      if (c == null && !(by[x.y] && by[x.y].p)) { er.textContent = "There is no daily price here for it. Write what you paid."; $("#hp").focus(); return; }
      if (written()) { er.textContent = "One of the figures below is not right. Correct it first."; return; }
      kept.pos.unshift({ i: x.i, s: x.s, n: x.n, y: x.y, a: "", u: x.u, q: q, p: null, on: null, c: c, d: d });
      rows(); $("#hf").reset(); set(null); n.focus();
    };
    $("#rv").onclick = function (e) { var b = e.target.closest("[data-rm]"); if (b) { written(); kept.pos.splice(+b.getAttribute("data-rm"), 1); rows(); n.focus(); } };
    $("#go").onclick = function () { if (n.value.trim() || $("#hq").value.trim()) { er.textContent = "Add the holding above to the list first, or clear it."; n.focus(); return; } keep(); };
  }

  function manage() {
    if (!sources().length || demo()) { choose(); return; }
    var list = (link ? [[IB, link.problem ? WHY[link.problem] || WHY.busy : link.read ? "Updates itself. Read " + dated(link.read) : "Updates itself", "New token"]] : []).concat(books.map(function (k) {
      return [k.n, k.kind === "file" ? "From your file" + (k.book.asof ? " of " + date(k.book.asof, true) : "") : "By hand. Changed on " + dated(k.on), k.kind === "file" ? "New file" : "Edit"];
    }));
    show('<h2 id="dt">Your brokers</h2><p>Read only. Nothing here can buy, sell or move money.</p><ul class="cx">' + list.map(function (x) {
      return "<li><div><b>" + esc(x[0]) + "</b><span>" + esc(x[1]) + '</span></div><p><button type="button" class="lnk" data-ed="' + esc(x[0]) + '">' + x[2] + '</button><button type="button" class="lnk" data-del="' + esc(x[0]) + '">Delete</button></p></li>';
    }).join("") + '</ul><div class="ac"><button type="button" class="pbtn" data-c>Add a broker</button></div>');
  }
  function drop(b) {
    show('<h2 id="dt">Delete ' + esc(b) + "?</h2><p>" + (b === IB ? "The token and every holding read with it are" : "Every holding read from it is") + ' deleted for good.' + (sources().length > 1 ? " The rest of the portfolio stays." : " Your Nortivo account stays.") + '</p><div class="ac"><button type="button" class="pbtn" id="dy">Delete</button><button type="button" class="lnk" data-manage>Keep it</button></div><p class="err" id="er" role="alert"></p>');
    $("#dy").onclick = function () {
      var t = this; t.disabled = true;
      A.fn("monitor", b === IB ? { action: "disconnect" } : { action: "delete", broker: b }).then(function (j) {
        if (j.error) { t.disabled = false; $("#er").textContent = "It was not deleted. Try again."; return; }
        take(j); if (sources().length) manage(); else dg.close();
      });
    };
  }

  /* What the reader does ----------------------------------------------------------------------- */

  function go(v) {
    if (!PANES[v]) return;
    view = v; sel = -1; cur = null;
    history.replaceState(null, "", v === "overview" ? location.pathname : "#" + v);
    render();
  }
  function open1(i) { sel = i; cur = null; render(); readNews(H[i]); $("#tabs").scrollIntoView({ block: "start" }); }
  $("#tabs").onclick = function (e) { var b = e.target.closest("button"); if (b) go(b.getAttribute("data-v")); };
  $("#tabs").onkeydown = function (e) {
    var a = $$("#tabs button"), i = a.indexOf(document.activeElement), d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (i < 0 || !d) return;
    e.preventDefault(); i = (i + d + a.length) % a.length; go(a[i].getAttribute("data-v")); a[i].focus();
  };
  // The part is drawn again on every choice: the keyboard goes back to what was chosen.
  function again(what) { var b = $("#pane " + what); if (b) b.focus({ preventScroll: true }); }
  $("#pane").onclick = function (e) {
    if (e.target.closest("a")) return;
    var b = e.target.closest("button"), r = e.target.closest(".hd tbody tr"), k, v;
    if (b && b.hasAttribute("data-set")) {
      k = b.getAttribute("data-set"); v = b.getAttribute("data-v"); cur = null;
      if (k === "rng") rng = +v; else if (k === "mv") mv = +v; else if (k === "split") split = v; else kind = v;
      render(); again('[data-set="' + k + '"][data-v="' + v + '"]');
    } else if (b && b.hasAttribute("data-k")) {
      k = b.getAttribute("data-k"); sort = [k, sort[0] === k ? -sort[1] : k === "n" ? 1 : -1];
      render(); again('[data-k="' + k + '"]');
    } else if (b && b.hasAttribute("data-back")) open1(-1);
    else if (r && (r = r.querySelector("[data-i]"))) { k = +r.getAttribute("data-i"); open1(k === sel ? -1 : k); }
  };
  $("#pane").onpointermove = function (e) {
    var p = e.target.closest("#plot");
    if (!p || !box) { if (cur != null) { cur = null; chart(); } return; }
    cur = Math.max(0, Math.min(box.n - 1, Math.round((e.clientX - p.getBoundingClientRect().left - box.xl) / (box.xr - box.xl) * (box.n - 1))));
    chart();
  };
  $("#pane").onpointerleave = function () { if (cur != null) { cur = null; chart(); } };
  $("#hide").onclick = function () { hid = !hid; this.textContent = hid ? "Show amounts" : "Hide amounts"; render(); };
  $("#cn").onclick = manage; $("#re").onclick = connect; $("#up").onclick = refresh;
  $("#gate").onclick = function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-manage")) manage();
    else if (b.getAttribute("data-again") === "state") start();
    else if (b.hasAttribute("data-again")) refresh();
    else choose();
  };
  dg.onclick = function (e) {
    var t = e.target, b;
    if (t.closest("[data-x]")) dg.close(); else if (t.closest("[data-c]")) choose(); else if (t.closest("[data-manage]")) manage(); else if (t.closest("[data-file]")) file(); else if (t.closest("[data-hand]")) hand();
    else if (b = t.closest("[data-b]")) open(b.getAttribute("data-b"));
    else if (b = t.closest("[data-del]")) drop(b.getAttribute("data-del"));
    else if (b = t.closest("[data-ed]")) { now = b.getAttribute("data-ed"); var k = bookOf(now); if (k && k.kind === "hand") hand(); else open(now); }
  };
  window.addEventListener("resize", function () { if (S && !$("#app").hidden) { chart(); months(); } });
  // New prices: the page is drawn again, unless something in it is being used at that moment.
  function watched() { return S ? H.filter(function (h) { return h.co; }).map(function (h) { return h.co.s; }) : []; }
  if (LIVE) {
    LIVE.watch(watched);
    LIVE.on(function () { if (!S || $("#app").hidden || cur != null) return; revalue(); bar(); if (!$("#pane").contains(document.activeElement)) render(); });
  }
  if (PANES[location.hash.slice(1)]) view = location.hash.slice(1);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (S && !$("#app").hidden) { chart(); months(); } });

  if (!A.signed()) refuse("signin"); else start();
})();
