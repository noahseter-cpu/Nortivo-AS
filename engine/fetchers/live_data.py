#!/usr/bin/env python3
"""Fetch the prices Live Markets, the homepage's tape and Crypto open with.

Run by .github/workflows/pages.yml on every deploy, the 15-minute market strip
refresh included. Writes .cache/live/live.json: a quote with a short line of
its session for every company of the site (tools/company_data.py), every fixed
symbol of data/live_markets.json and every coin of Crypto that Yahoo follows;
the US session's most active, gainers and losers; headlines; and two years of
daily candles for the symbols of the chart's watchlist.

The pages open on these figures, each with its time, and then ask the site's
own API (worker/src/markets.js) for the ones in view every minute. If the API
is down the pages keep these.

Source: Yahoo Finance's public endpoints, no key. A coin is matched to Yahoo's
symbol (SOL-USD) only when its price there agrees with CoinGecko's, because
two coins can share a symbol; one that does not match keeps CoinGecko's
figures and has no live chart. A symbol that fails keeps its last quote, with
its own time. Nothing here is published as a file: the cache stays on the
runner and the build writes what the pages need.

    python3 tools/live_data.py
"""
import json
import math
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
CACHE = ROOT / ".cache" / "live" / "live.json"
CONFIG = ROOT / "engine" / "data" / "live_markets.json"
COMPANIES = ROOT / ".cache" / "companies" / "companies.json"
COINS = ROOT / ".cache" / "crypto" / "crypto.json"
UA = "Mozilla/5.0 (compatible; nortivo-engine)"
YAHOO = "https://query1.finance.yahoo.com"
BATCH = 20       # symbols a request, Yahoo's most
LINE = 13        # points of a session's line
KEEP = 7 * 86400  # a quote that keeps failing is dropped after a week
COIN_GAP = 0.05  # how far Yahoo's price may be from CoinGecko's (fetched up to hours apart, so checked again at DAY_GAP)
DAY_GAP = 0.25
TOPICS = ("^GSPC", "^STOXX50E", "CL=F", "^TNX")  # what the front headlines are asked by


def get(path, tries=3):
    err = None
    for k in range(tries):
        try:
            req = urllib.request.Request(YAHOO + path, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=20) as r:
                return json.loads(r.read())
        except (urllib.error.URLError, OSError, ValueError) as e:
            err = e
            if getattr(e, "code", 0) == 404:
                break
            time.sleep(1.5 * (k + 1))
    raise RuntimeError(f"{path[:60]}: {err}")


def finite(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def sig(v):
    return float(f"{v:.5g}")


def quote_of(r, coin=False):
    """The same figures as quoteOf() in worker/src/markets.js."""
    m = r.get("meta") or {}
    p = m.get("regularMarketPrice")
    if not finite(p):
        return None
    closes = ((r.get("indicators") or {}).get("quote") or [{}])[0].get("close") or []
    bars = [(t, c) for t, c in zip(r.get("timestamp") or [], closes) if finite(c)]
    pv = m.get("previousClose") if finite(m.get("previousClose")) else m.get("chartPreviousClose")
    if coin and bars:
        day = (m.get("regularMarketTime") or bars[-1][0]) - 86400
        pv = next((c for t, c in reversed(bars) if t <= day), pv)
        bars = [b for b in bars if b[0] >= day]
    if not finite(pv) or not pv:
        return None
    line = [sig(c) for _, c in bars[::max(1, math.ceil(len(bars) / LINE))]]
    if line:
        line.append(sig(p))
    return {"p": p, "pv": pv, "h": m.get("regularMarketDayHigh"), "l": m.get("regularMarketDayLow"),
            "t": m.get("regularMarketTime"), "v": m.get("regularMarketVolume"), "c": line}


def spark(symbols, coin=False):
    span = "range=2d&interval=30m" if coin else "range=1d&interval=30m"
    d = get(f"/v7/finance/spark?symbols={urllib.parse.quote(','.join(symbols))}&{span}")
    out = {}
    for row in (d.get("spark") or {}).get("result") or []:
        q = quote_of((row.get("response") or [{}])[0], coin)
        if q:
            out[row["symbol"]] = q
    return out


def candles(symbol):
    d = get(f"/v8/finance/chart/{urllib.parse.quote(symbol)}?range=2y&interval=1d")["chart"]["result"][0]
    q = d["indicators"]["quote"][0]
    return [[t, *[float(f"{v:.6g}") for v in b], int(v or 0)]
            for t, *b, v in zip(d["timestamp"], q["open"], q["high"], q["low"], q["close"], q["volume"]) if all(finite(x) for x in b)]


def movers():
    out = {}
    for k, i in (("active", "most_actives"), ("gain", "day_gainers"), ("lose", "day_losers")):
        rows = get(f"/v1/finance/screener/predefined/saved?count=12&scrIds={i}")["finance"]["result"][0]["quotes"]
        out[k] = [{"s": r["symbol"], "n": r.get("shortName") or r["symbol"]} for r in rows]
    return out


def headlines():
    seen = {}
    for q in TOPICS:
        for n in get(f"/v1/finance/search?quotesCount=0&newsCount=10&q={urllib.parse.quote(q)}").get("news") or []:
            if n.get("title") and str(n.get("link", "")).startswith("https://"):
                seen[n["title"]] = {"t": n["title"], "p": n.get("publisher") or "", "u": n["link"], "a": n["providerPublishTime"],
                                    "r": (n.get("relatedTickers") or [])[:3]}
    return sorted(seen.values(), key=lambda n: -n["a"])[:14]


def read(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def fixed_symbols(cfg):
    return list(dict.fromkeys([*cfg["tape"], *cfg["home"], *cfg["minis"], *cfg["watch"], *(s for g in cfg["quotes"].values() for s in g)]))


def main():
    cfg, old = read(CONFIG), read(CACHE)
    t0 = time.time()
    fixed = fixed_symbols(cfg)
    coins = {c["id"]: c for c in read(COINS).get("coins") or []}
    ask = {i: f"{c['symbol'].upper()}-USD" for i, c in coins.items() if c["symbol"].isalnum()}
    got_movers, failed = old.get("movers") or {}, []
    try:
        got_movers = movers()
    except (RuntimeError, KeyError, IndexError) as e:
        failed.append(f"movers ({e})")
    plain = [s for s in dict.fromkeys([*fixed, *(r["s"] for rows in got_movers.values() for r in rows), *(read(COMPANIES).get("order") or [])])
             if not s.endswith("-USD")]
    crypto = list(dict.fromkeys([*(s for s in fixed if s.endswith("-USD")), *ask.values()]))
    jobs = [(plain[i:i + BATCH], False) for i in range(0, len(plain), BATCH)] + [(crypto[i:i + BATCH], True) for i in range(0, len(crypto), BATCH)]

    def run(job):
        try:
            return spark(*job)
        except RuntimeError as e:
            failed.append(str(e))
            return {}
    fresh = {}
    with ThreadPoolExecutor(5) as pool:
        for part in pool.map(run, jobs):
            fresh.update(part)
        news, bars = old.get("news") or [], dict(old.get("candles") or {})
        try:
            news = headlines() or news
        except (RuntimeError, KeyError) as e:
            failed.append(f"headlines ({e})")

        def bar(s):
            try:
                return s, candles(s)
            except (RuntimeError, KeyError, IndexError, TypeError) as e:
                failed.append(f"candles {s} ({type(e).__name__})")
                return s, None
        bars.update({s: c for s, c in pool.map(bar, cfg["watch"]) if c})
    want = set(plain) | set(crypto)
    kept = {s: q for s, q in (old.get("q") or {}).items() if s in want and s not in fresh and (q.get("t") or 0) > t0 - KEEP}
    match = dict(old.get("coins") or {})
    for i, s in ask.items():
        if s in fresh and coins[i].get("price"):
            gap = abs(fresh[s]["p"] / coins[i]["price"] - 1)
            if gap <= COIN_GAP:
                match[i] = s
            elif gap > DAY_GAP:
                match.pop(i, None)
    if not fresh and not kept:
        print("::warning::live: no prices at all; the last copy is kept")
        return
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps({"at": int(t0), "q": {**kept, **fresh}, "movers": got_movers, "news": news, "candles": {s: bars[s] for s in cfg["watch"] if s in bars},
                                 "coins": {i: s for i, s in match.items() if i in coins}}, separators=(",", ":")), encoding="utf-8")
    print(f"live: {len(fresh)} of {len(want)} symbols, {len(kept)} kept, {len(match)} coins matched, {len(news)} headlines, {time.time() - t0:.0f}s")
    for f in failed[:8]:
        print(f"::warning::live: {f}")


if __name__ == "__main__":
    sys.exit(main())
