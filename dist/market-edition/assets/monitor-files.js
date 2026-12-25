/* Nortivo Portfolio monitor: a broker's own download, read in the browser into the few figures the
   monitor keeps. The file never leaves the device. No page here: assets/monitor.js draws it, and
   supabase/functions/monitor/test/files.test.js tests it in Node.

   DEGIRO downloads what is held. Revolut, Scalable Capital, Trade Republic, Trading 212 and XTB download every
   movement, and what is held is worked out from them, at average cost. A movement that moves shares and is not
   understood marks its holding ("o"), so the reader is asked to check it instead of being shown a guess.

   A book: {base, asof, cash: [[currency, amount]], pos: [{i ISIN, s symbol, n name, a kind, u currency,
   q quantity, p last price in the file, on its day, c paid a share, d first bought, y the site's symbol}]} */
(function (root) {
  "use strict";
  var ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/, SIGNS = { "€": "EUR", "$": "USD", "£": "GBP" };

  /* Figures. "mark" is the decimal mark the file uses, for the one case that is open to doubt: 1.234 or 1,234. */
  function number(s, mark) {
    if (typeof s === "number") return isFinite(s) ? s : null;
    s = String(s == null ? "" : s).replace(/[\s\u00a0\u202f'’]/g, "").replace(/−/g, "-").replace(/[A-Za-z€$£¥%]/g, "");
    if (!/^[+-]?[\d.,]*\d[\d.,]*$/.test(s)) return null;
    var dot = s.lastIndexOf("."), com = s.lastIndexOf(","), dec = "";
    if (dot >= 0 && com >= 0) dec = dot > com ? "." : ",";
    else if (dot >= 0 || com >= 0) {
      var c = dot >= 0 ? "." : ",", parts = s.split(c);
      if (parts.length === 2 && (c === (mark || ".") || parts[1].length !== 3 || /^[+-]?0?$/.test(parts[0]))) dec = c;
    }
    var v = Number(s.split("").filter(function (x) { return /[\d+-]/.test(x) || x === dec; }).join("").replace(",", "."));
    return isFinite(v) ? v : null;
  }
  // What a person types: 1.234 and 1,234 could be either, so a lone comma before three figures is asked again.
  function typed(s) {
    s = String(s == null ? "" : s).trim();
    if (!s) return null;
    if (/^[^\d]*[1-9]\d{0,2},\d{3}$/.test(s)) return NaN;
    var v = number(s, ".");
    return v == null ? NaN : v;
  }

  // Any of the files' dates as 2026-12-21T10:04:36, so they sort as text.
  function stamp(s) {
    s = String(s == null ? "" : s).trim();
    var m, p = function (n) { return ("0" + n).slice(-2); };
    if (m = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d:\d\d(?::\d\d(?:\.\d+)?)?))?/.exec(s)) return m[1] + "-" + m[2] + "-" + m[3] + "T" + (m[4] || "00:00");
    if (m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:,?\s+(\d{1,2}:\d\d(?::\d\d)?))?/.exec(s)) return m[3] + "-" + p(m[2]) + "-" + p(m[1]) + "T" + (m[4] ? ("0" + m[4]).slice(-(m[4].length > 5 ? 8 : 5)) : "00:00");
    if (/^\d{5}(\.\d+)?$/.test(s) && +s > 36000 && +s < 73000) return new Date(Math.round((+s - 25569) * 864e5)).toISOString().slice(0, 19);   // Excel's days
    return "";
  }

  /* Text to rows ------------------------------------------------------------------------ */

  function decode(b) {
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
    try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch (e) { return new TextDecoder("windows-1252").decode(b); }
  }
  function csv(t) {
    t = t.replace(/^\ufeff/, "");
    var head = t.slice(0, 4000), sep = [";", "\t", ","].map(function (c) { return [c, head.split(c).length]; }).sort(function (a, b) { return b[1] - a[1]; })[0][0];
    var rows = [], row = [], cell = "", q = false, i, c;
    for (i = 0; i < t.length; i++) {
      c = t[i];
      if (q) { if (c !== '"') cell += c; else if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else if (c === '"' && !cell.trim()) { q = true; cell = ""; }
      else if (c === sep) { row.push(cell.trim()); cell = ""; }
      else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(cell.trim()); rows.push(row); row = []; cell = ""; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
    return rows.filter(function (r) { return r.some(Boolean); });
  }

  /* An Excel workbook to rows, a list of them for each sheet: the few parts of the format a plain table uses. */
  function xml(s) { return s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(amp|lt|gt|quot|apos));/gi, function (m, d, h, n) { return n ? { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[n.toLowerCase()] : String.fromCodePoint(Math.min(0x10ffff, parseInt(d || h, d ? 10 : 16))); }); }
  function texts(s) { return (s.replace(/<(\w+:)?rPh[\s\S]*?<\/(\w+:)?rPh>/g, "").match(/<(?:\w+:)?t(?:\s[^>]*)?>[^<]*/g) || []).map(function (x) { return xml(x.slice(x.indexOf(">") + 1)); }).join(""); }
  async function unzip(b) {
    var v = new DataView(b.buffer, b.byteOffset, b.byteLength), end = b.length - 22, out = {}, left = 6e7;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw 0;
    var n = v.getUint16(end + 10, true), at = v.getUint32(end + 16, true);
    for (; n-- && v.getUint32(at, true) === 0x02014b50;) {
      var how = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), nl = v.getUint16(at + 28, true), o = v.getUint32(at + 42, true);
      var name = new TextDecoder().decode(b.subarray(at + 46, at + 46 + nl));
      at += 46 + nl + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
      if (!/^xl\/(sharedStrings|worksheets\/[^/]+)\.xml$/.test(name)) continue;
      var from = o + 30 + v.getUint16(o + 26, true) + v.getUint16(o + 28, true), raw = b.subarray(from, from + size);
      if (how === 0) { out[name] = new TextDecoder().decode(raw); continue; }
      if (how !== 8) throw 0;
      var rd = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader(), d = new TextDecoder(), t = "", x;
      while (!(x = await rd.read()).done) { left -= x.value.length; if (left < 0) throw 0; t += d.decode(x.value, { stream: true }); }
      out[name] = t + d.decode();
    }
    return out;
  }
  async function sheets(b) {
    var f = await unzip(b), shared = ((f["xl/sharedStrings.xml"] || "").match(/<(?:\w+:)?si[\s>][\s\S]*?<\/(?:\w+:)?si>/g) || []).map(texts);
    return Object.keys(f).filter(function (k) { return /worksheets/.test(k); }).sort().map(function (k) {
      return (f[k].match(/<(?:\w+:)?row[\s>][\s\S]*?<\/(?:\w+:)?row>/g) || []).map(function (r) {
        var row = [], next = 0;
        (r.match(/<(?:\w+:)?c(?:\s[^>]*)?(?:\/>|>[\s\S]*?<\/(?:\w+:)?c>)/g) || []).forEach(function (c) {
          var ref = /\sr="([A-Z]{1,3})\d+"/.exec(c), type = (/\st="(\w+)"/.exec(c) || [])[1], val = (/<(?:\w+:)?v(?:\s[^>]*)?>([^<]*)/.exec(c) || [])[1];
          var j = ref ? ref[1].split("").reduce(function (s, l) { return s * 26 + l.charCodeAt(0) - 64; }, 0) - 1 : next;
          if (j > 200) return;
          while (row.length < j) row.push("");
          row[j] = type === "s" ? shared[+val] || "" : type === "inlineStr" ? texts(c) : val == null ? "" : type === "str" ? xml(val) : /^-?[\d.]+(E[+-]?\d+)?$/i.test(val) ? String(Number(val)) : xml(val);
          row[j] = row[j].trim(); next = j + 1;
        });
        return row;
      }).filter(function (r) { return r.some(Boolean); });
    });
  }

  /* From movements to what is held -------------------------------------------------------- */

  // The table under the row that has every one of these headings, as objects by heading.
  function under(rows, need) {
    for (var i = 0; i < Math.min(rows.length, 60); i++) {
      var h = rows[i].map(function (x) { return x.toLowerCase(); });
      if (need.every(function (n) { return h.indexOf(n) >= 0; })) return rows.slice(i + 1).map(function (r) { var o = {}; h.forEach(function (k, j) { if (k && !(k in o)) o[k] = r[j] || ""; }); return o; });
    }
    return null;
  }
  function Ledger() { this.at = {}; }
  // m: {i, s, n, a, u, on, q (signed), p, how}. how: "trade", "free" (shares at no cost), "same" (a split: the cost stays), "odd"
  Ledger.prototype.move = function (m) {
    var k = m.i || m.s;
    if (!k || !m.q) return;
    var h = this.at[k] || (this.at[k] = { i: m.i || "", s: m.s || "", n: "", a: m.a || "", u: m.u, q: 0, cost: 0, d: null, p: null, on: null, o: 0 });
    h.n = m.n || h.n; h.s = m.s || h.s;
    if (m.how === "odd") h.o = 1;
    if (m.q > 0) {
      if (h.q < 1e-9 && m.how !== "same") { h.d = null; h.cost = 0; h.u = m.u; }
      h.d = h.d || m.on.slice(0, 10);
      if (m.how === "trade") h.cost = h.cost == null || m.p == null || h.u !== m.u ? null : h.cost + m.q * m.p;
      else if (m.how === "odd") h.cost = null;
    } else if (m.how !== "same" && h.cost != null) h.cost = h.q > 0 ? h.cost * Math.max(0, 1 + m.q / h.q) : 0;
    h.q += m.q;
    if (Math.abs(h.q) < 1e-7) h.q = 0;
    if (m.p) {
      if (h.u !== m.u) { h.cost = null; h.u = m.u; }
      h.p = m.p; h.on = m.on.slice(0, 10);
    }
  };
  Ledger.prototype.book = function (base, cash, asof) {
    var at = this.at;
    return { base: base || "EUR", asof: asof, cash: cash, pos: Object.keys(at).map(function (k) { return at[k]; }).filter(function (h) { return h.q; }).map(function (h) {
      // More sold than bought: the file does not go back far enough, and only the reader knows.
      var short = h.q < 0, r = { i: h.i, s: h.s, n: h.n || h.s || h.i, a: h.a, u: h.u, q: short ? null : +h.q.toFixed(8), p: h.p, on: h.on, c: h.cost == null || short ? null : +(h.cost / h.q).toFixed(6), d: short ? null : h.d };
      if (h.o || short) r.o = short ? 2 : 1;
      return r;
    }) };
  };
  // Oldest first, whichever way the file runs.
  function ordered(list) {
    var on = list.filter(function (m) { return m.on; });
    if (on.length > 1 && on[0].on > on[on.length - 1].on) on.reverse();
    return on.map(function (m, i) { return [m, i]; }).sort(function (a, b) { return a[0].on < b[0].on ? -1 : a[0].on > b[0].on ? 1 : a[1] - b[1]; }).map(function (x) { return x[0]; });
  }
  function replay(list, base, cash) {
    var l = new Ledger(), o = ordered(list);
    o.forEach(function (m) { l.move(m); });
    return l.book(base, cash || [], o.length ? o[o.length - 1].on.slice(0, 10) : null);
  }
  function most(list) { var n = {}; list.forEach(function (x) { if (x) n[x] = (n[x] || 0) + 1; }); return Object.keys(n).sort(function (a, b) { return n[b] - n[a]; })[0] || ""; }
  function round(v) { return Math.round(v * 100) / 100; }

  var READ = {
    // Portfolio: product, ISIN, quantity, close, currency, value in it, value in the account's currency. By place, as
    // the headings come in the reader's language. The account's own movements have the currency elsewhere.
    "Nordnet": function (rows, meta) {
      var t = under(rows, ["bokføringsdag", "transaksjonstype", "verdipapir", "antall", "kurs"]) ||
        under(rows, ["bokföringsdag", "transaktionstyp", "värdepapper", "antal", "kurs"]) ||
        under(rows, ["bogføringsdag", "transaktionstype", "værdipapir", "antal", "kurs"]) ||
        under(rows, ["booking date", "transaction type", "security", "quantity", "price"]);
      if (!t) return null;
      var list = t.map(function (r) {
        var dt = r["handelsdag"] || r["affärsdag"] || r["handelsdato"] || r["trade date"] || r["bokføringsdag"] || r["bokföringsdag"] || r["bogføringsdag"] || r["booking date"] || "";
        var typ = (r["transaksjonstype"] || r["transaktionstyp"] || r["transaktionstype"] || r["transaction type"] || "").toUpperCase();
        var sec = r["verdipapir"] || r["värdepapper"] || r["værdipapir"] || r["security"] || "";
        var isin = (r["isin"] || "").trim().toUpperCase();
        var q = number(r["antall"] || r["antal"] || r["quantity"], ",") || 0;
        var p = number(r["kurs"] || r["price"], ",");
        var u = (r["valuta"] || r["currency"] || "NOK").trim().toUpperCase();
        if (!q || (!sec && !isin)) return {};
        var buy = /KJØP|KØB|KÖP|BUY|TEGNING|INNSKUDD VERDIPAPIR/.test(typ);
        var sell = /SALG|SÄLJ|SELL|INNLØSNING/.test(typ);
        var split = /SPLITT|SPLIT/.test(typ);
        if (!buy && !sell && !split) return {};
        return { on: stamp(dt), i: ISIN.test(isin) ? isin : "", s: ISIN.test(isin) ? "" : sec, n: sec, u: u, q: sell ? -Math.abs(q) : Math.abs(q), p: p, how: split ? "same" : "trade" };
      });
      return replay(list, most(t.map(function (r) { return (r["valuta"] || r["currency"] || "NOK").trim().toUpperCase(); })) || "NOK");
    },
    "Interactive Brokers CSV": function (rows) {
      var t = under(rows, ["symbol", "quantity", "cost basis"]) ||
        under(rows, ["symbol", "quantity", "t. price"]) ||
        under(rows, ["symbol", "quantity", "mark price"]);
      if (!t) return null;
      var pos = [];
      t.forEach(function (r) {
        var s = (r.symbol || "").trim();
        var q = number(r.quantity);
        if (!s || !q || /^total/i.test(s)) return;
        var u = (r.currency || "USD").trim().toUpperCase();
        var p = number(r["close price"] || r["mark price"] || r["t. price"]);
        var cb = number(r["cost basis"]);
        var c = number(r["cost price"]) || (cb != null && q ? Math.abs(cb / q) : p);
        pos.push({ i: ISIN.test(r.isin || "") ? r.isin : "", s: s, n: r.description || s, a: "", u: u, q: q, p: p, on: null, c: c, d: null });
      });
      return pos.length ? { base: most(pos.map(function (x) { return x.u; })) || "USD", asof: null, cash: [], pos: pos } : null;
    },
    "DEGIRO": function (rows, meta) {
      var i = rows.findIndex(function (r) { return r.length >= 7 && /ISIN/i.test(r[1]) && !/^\d/.test(r[0]); });
      if (i < 0) return null;
      var body = rows.slice(i + 1).filter(function (r) { return /^[A-Z]{3}$/.test(r[4] || ""); }), all = body.map(function (r) { return [r[3], r[5], r[6]].join(" "); }).join(" ");
      if (!body.length) return null;
      var mark = /,\d{1,2}(?!\d)/.test(all) ? "," : ".", cash = {}, pos = [];
      body.forEach(function (r) {
        var u = r[4], val = number(r[5], mark), q = number(r[2], mark);
        if (!r[1] && !r[2]) { cash[u] = (cash[u] || 0) + (val || 0); return; }
        if (!q) return;
        pos.push({ i: ISIN.test(r[1]) ? r[1] : "", s: ISIN.test(r[1]) ? "" : r[1], n: r[0], a: "", u: u, q: q, p: val == null ? number(r[3], mark) : Math.abs(val / q), on: meta.day, c: null, d: null });
      });
      return { base: (/\b([A-Z]{3})\s*$/.exec(rows[i][6]) || [])[1] || "EUR", asof: meta.day, cash: Object.keys(cash).map(function (u) { return [u, round(cash[u])]; }), pos: pos };
    },
    "Trade Republic": function (rows) {
      var t = under(rows, ["date", "category", "type", "symbol", "shares", "price", "amount", "currency"]);
      if (!t) return null;
      var cash = 0, kinds = { CRYPTO: "CRYPTO", BOND: "BOND", DERIVATIVE: "WAR" };
      var list = t.map(function (r) {
        var q = number(r.shares) || 0, type = r.type.toUpperCase(), buy = /^BUY|_BUY$|SAVINGS_PLAN/.test(type), sell = /^SELL|_SELL$/.test(type);
        [r.amount, r.fee, r.tax].forEach(function (x) { cash += number(x) || 0; });
        if (!q || r.category.toUpperCase() === "CASH") return {};
        return { on: stamp(r.datetime || r.date), i: ISIN.test(r.symbol) ? r.symbol : "", s: ISIN.test(r.symbol) ? "" : r.symbol, n: r.name, a: kinds[r.asset_class.toUpperCase()] || "", u: r.currency || "EUR",
                 q: buy ? Math.abs(q) : sell ? -Math.abs(q) : q, p: number(r.price), how: buy || sell ? "trade" : /SPLIT/.test(type) ? "same" : "odd" };
      });
      return replay(list, "EUR", cash >= 0 ? [["EUR", round(cash)]] : []);
    },
    "Trading 212": function (rows) {
      var t = under(rows, ["action", "time", "isin", "ticker", "no. of shares", "price / share"]);
      if (!t) return null;
      var list = t.map(function (r) {
        var a = r.action.toLowerCase(), q = Math.abs(number(r["no. of shares"]) || 0), how = "trade";
        if (!q || !r.isin || /^(dividend|interest|deposit|withdrawal|result|lending)/.test(a)) return {};
        if (/\bsell\b/.test(a)) q = -q;
        else if (/split/.test(a)) { how = "same"; if (/close/.test(a)) q = -q; }
        else if (/distribution/.test(a)) how = "free";
        else if (/transfer out/.test(a)) q = -q;
        else if (!/\bbuy\b|transfer in/.test(a)) how = "odd";
        return { on: stamp(r.time), i: r.isin, s: r.ticker, n: r.name, u: r["currency (price / share)"] || "EUR", q: q, p: how === "free" ? null : number(r["price / share"]), how: how };
      });
      return replay(list, most(t.map(function (r) { return r["currency (total)"]; })));
    },
    "Scalable Capital": function (rows) {
      var t = under(rows, ["date", "status", "description", "type", "isin", "shares", "price", "currency"]);
      if (!t) return null;
      var list = t.map(function (r) {
        var q = number(r.shares, ",") || 0, y = r.type.toLowerCase(), buy = /^(buy|savings plan)/.test(y), sell = /^sell/.test(y);
        if (r.status.toLowerCase() !== "executed" || !q || !ISIN.test(r.isin) || /^(distribution|dividend|interest|fee|tax|deposit|withdrawal)/.test(y)) return {};
        return { on: stamp(r.date + " " + (r.time || "")), i: r.isin, n: r.description, u: r.currency || "EUR", q: buy ? Math.abs(q) : sell ? -Math.abs(q) : q, p: number(r.price, ","), how: buy || sell ? "trade" : "odd" };
      });
      return replay(list, "EUR");
    },
    "Revolut": function (rows) {
      var t = under(rows, ["date", "ticker", "type", "quantity", "price per share", "currency"]);
      if (!t) return null;
      var list = t.map(function (r) {
        var q = number(r.quantity) || 0, y = r.type.toUpperCase(), how = "trade";
        // Moves between Revolut's own companies leave the reader with the same shares.
        if (!q || !r.ticker || /^(DIVIDEND|CASH|CUSTODY|TRANSFER FROM REVOLUT|ROBO|.*\bFEE\b)/.test(y)) return {};
        if (/^SELL/.test(y)) q = -Math.abs(q); else if (/SPLIT/.test(y)) how = "same"; else if (!/^BUY/.test(y)) how = "odd";
        return { on: stamp(r.date), s: r.ticker, u: r.currency || "USD", q: q, p: number(r["price per share"]), how: how };
      });
      return replay(list, most(t.map(function (r) { return r.currency; })));
    },
    // Cash operations: how many shares is only in the comment, "OPEN BUY 8/42.5658 @ 11.7480" (8 of an order of 42.5658).
    // What was paid is in the account's currency, which the file's name begins with.
    "XTB": function (rows, meta) {
      var t = under(rows, ["type", "time", "comment", "amount"]);
      if (!t) return null;
      t = t.filter(function (r) { return r.type.toLowerCase() !== "total" && stamp(r.time); });
      var mark = t.some(function (r) { return /,\d{1,2}$/.test(r.amount); }) ? "," : ".", u = (/^([A-Z]{3})_/.exec(meta.name) || [])[1] || "EUR", cash = 0;
      var list = t.map(function (r) {
        var v = number(r.amount, mark) || 0, m = /^(OPEN|CLOSE) (?:BUY|SELL) (\d+(?:\.\d+)?)(?:\/\d+(?:\.\d+)?)? @/i.exec(r.comment), s = r.ticker || r.symbol;
        cash += v;
        if (!m || !s) return {};
        var q = +m[2];
        return { on: stamp(r.time), s: s, n: r.instrument || "", u: u, q: /open/i.test(m[1]) ? q : -q, p: q ? Math.abs(v) / q : null, how: "trade" };
      });
      return replay(list, u, cash >= 0 ? [[u, round(cash)]] : []);
    }
  };

  // One broker's files, together. Rows an earlier file already had are not counted twice.
  function parse(files, broker) {
    var seen = {}, rows = [], other = "";
    files.forEach(function (f) {
      var mine = {};
      f.rows.forEach(function (r) { var k = r.join("\u0001"); if (seen[k] && ISODAY.test(k)) return; mine[k] = 1; rows.push(r); });
      Object.keys(mine).forEach(function (k) { seen[k] = 1; });
    });
    var meta = { name: files[0].name, day: files[0].day }, book = READ[broker](broker === "DEGIRO" ? files[files.length - 1].rows : rows, meta);
    if (!book) { Object.keys(READ).some(function (b) { if (b !== broker && READ[b](rows, meta)) other = b; return other; }); return { error: other ? "other" : "unknown", other: other }; }
    if (!book.pos.length && !book.cash.length) return { error: "empty" };
    book.asof = files[files.length - 1].day || book.asof;
    return { book: book };
  }
  var ISODAY = /\d{4}-\d\d-\d\d|\d\d?[./-]\d\d?[./-]\d{4}/;

  // list: [{name, day, bytes}] as read from the reader's device.
  async function read(list, broker) {
    var files = [], b, all;
    for (var i = 0; i < list.length; i++) {
      b = list[i].bytes;
      if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44) return { error: "pdf" };
      if (b[0] === 0xd0 && b[1] === 0xcf) return { error: "xls" };
      if (b[0] === 0x50 && b[1] === 0x4b) {
        try { all = await sheets(b); } catch (e) { return { error: "unknown" }; }
        // A workbook can hold several tables: the one this broker's reader knows.
        var meta = { name: list[i].name, day: list[i].day };
        files.push({ name: list[i].name, day: list[i].day, rows: all.filter(function (r) { return READ[broker](r, meta); })[0] || all[0] || [] });
      } else files.push({ name: list[i].name, day: list[i].day, rows: csv(decode(b)) });
    }
    try { return parse(files, broker); } catch (e) { return { error: "unknown" }; }
  }

  /* Which of the site's companies a holding is ------------------------------------------------ */

  var PLAIN = /^(inc|incorporated|corp|corporation|plc|sa|se|ag|nv|spa|ltd|limited|company|co|group|holding|holdings|the|ab|publ|asa|oyj|as|class|a|b|n|v|s|ordinary|shares|common|stock|kgaa|registered|reg|new|dl|eo|o|on|com)$/;
  function plain(s) { return String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\(.*?\)|[^\w\s]/g, " ").split(/\s+/).filter(function (w) { return w && !PLAIN.test(w) && !/^\d+$/.test(w); }).join(" "); }
  var XTB = { US: "", DE: ".DE", ES: ".MC", FR: ".PA", NL: ".AS", IT: ".MI", UK: ".L", CH: ".SW", PL: ".WA", PT: ".LS", BE: ".BR", DK: ".CO", SE: ".ST", NO: ".OL", FI: ".HE" };
  function matcher(companies) {
    var sym = {}, isin = {}, name = {}, base = {};
    companies.forEach(function (c) {
      sym[c.s] = c; if (c.i) isin[c.i] = c;
      [plain(c.n), plain(c.d || c.n)].forEach(function (k, j, a) { if (k && (!j || k !== a[0])) name[k] = k in name ? null : c; });
      if (c.m !== "asia") { var b = c.s.replace(/\.[A-Z]+$/, ""); (base[b] = base[b] || []).push(c); }
    });
    return function (r, broker) {
      if (r.a && r.a !== "STK") return null;
      if (r.i) {
        if (isin[r.i]) return isin[r.i];
        // By name, when only one company here has it and the ISIN can be that listing: an American receipt is not the European share.
        var c = name[plain(r.n)];
        if (!c || c.i || (c.m === "europe") === (r.i.slice(0, 2) === "US") || c.m === "asia" || /\b(adr|ads|etf|ucits|etc|etn|pref|preferred|vz|vorzug)/i.test(r.n)) return null;
        return c;
      }
      if (!r.s) return null;
      if (broker === "XTB") { var m = /^(.+)\.([A-Z]{2})$/.exec(r.s); return m && m[2] in XTB && sym[m[1].replace(/[ .]/g, "-") + XTB[m[2]]] || null; }
      var s = r.s.replace(/[ .]/g, "-");
      if (r.u === "USD") return sym[s] && sym[s].u === "USD" ? sym[s] : null;
      return base[s] && base[s].length === 1 ? base[s][0] : null;     // the same letters on two exchanges are two companies
    };
  }

  var api = { read: read, parse: parse, csv: csv, sheets: sheets, number: number, typed: typed, stamp: stamp, plain: plain, matcher: matcher, ISIN: ISIN, SIGNS: SIGNS };
  if (typeof module === "object" && module.exports) module.exports = api; else root.AndraFiles = api;
})(typeof window === "undefined" ? globalThis : window);
