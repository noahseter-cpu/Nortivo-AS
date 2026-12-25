/* Nortivo Portfolio Monitor — local-first browser storage adapter (zero external DB dependencies). */
(function () {
  "use strict";
  var KEY = "nortivo-portfolio-monitor-v1";
  function readBooks() {
    try {
      var raw = localStorage.getItem(KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }
  function writeBooks(books) {
    try { localStorage.setItem(KEY, JSON.stringify(books)); } catch (e) {}
    return books;
  }
  window.AndraLeague = {
    ready: true,
    signed: function () { return true; },
    session: function () { return Promise.resolve({ signed: true, verified: true }); },
    fn: function (name, payload) {
      if (name !== "monitor") return Promise.resolve({ error: "unsupported" });
      var act = payload && payload.action;
      var books = readBooks();
      if (act === "state" || act === "refresh") {
        return Promise.resolve({ link: null, snap: null, books: books });
      }
      if (act === "save" && payload.broker && payload.book) {
        var next = books.filter(function (b) { return b && b.n !== payload.broker; });
        next.push({ n: String(payload.broker), kind: payload.kind || "file", on: new Date().toISOString(), book: payload.book });
        writeBooks(next);
        return Promise.resolve({ link: null, snap: null, books: next });
      }
      if (act === "delete" && payload.broker) {
        var kept = books.filter(function (b) { return b && b.n !== payload.broker; });
        writeBooks(kept);
        return Promise.resolve({ link: null, snap: null, books: kept });
      }
      if (act === "disconnect") {
        return Promise.resolve({ link: null, snap: null, books: books });
      }
      if (act === "connect") {
        return Promise.resolve({ error: "token" });
      }
      return Promise.resolve({ link: null, snap: null, books: books });
    }
  };
})();
