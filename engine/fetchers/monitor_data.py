#!/usr/bin/env python3
"""Fetch what the Portfolio monitor says of a holding and no other page needs, at deploy time.

Run by .github/workflows/pages.yml after tools/company_data.py, before
tools/build_site.py. Reads the companies from .cache/companies/companies.json
and writes .cache/monitor/monitor.json, for each of them:

    h  the weekly history since 2007, cut down to the change of its price over
       each market fall of CRISES, and every dividend paid since 2019
    q  the next ex-dividend and payment dates, the next results (and whether
       the date is an estimate), the last results call, the analysts' ratings
       and their mean target price
    e  the days and hours of its results in the last three years

Source: Yahoo Finance (the chart endpoint, no key; the other two with its
session crumb). Each part has its own age limit, the largest companies go
first, and a run stops at MONITOR_BUDGET seconds (default 300): what was not
reached, or failed, keeps its last copy (restored by the workflow's cache).
Nothing here is published: build_site.py writes what the page draws into
assets/monitor-facts/.

    python3 tools/monitor_data.py
"""
import datetime as dt
import json
import os
import sys
import threading
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from calendar_data import Yahoo  # noqa: E402
from company_data import MINOR, age, get_json, log  # noqa: E402
from lab_data import WORLD  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent.parent
CACHE = ROOT / ".cache" / "monitor" / "monitor.json"
COMPANIES = ROOT / ".cache" / "companies" / "companies.json"
BUDGET = float(os.environ.get("MONITOR_BUDGET", "300"))
WORKERS = 4
DAY = 86400
AGES = {"h": 30 * DAY, "q": 2 * DAY, "e": 60 * DAY}  # each part is asked again after this long
TRY_AGAIN = 3 * DAY  # a part that failed waits this long
# The falls of the MSCI World the page shows, from its high to its low.
CRISES = (("Financial crisis, 2008", "2007-10-09", "2009-03-09"), ("Euro crisis, 2011", "2011-05-02", "2011-10-04"),
          ("China, 2015", "2015-05-21", "2016-02-11"), ("End of 2018", "2018-09-20", "2018-12-25"),
          ("Covid, 2020", "2020-02-19", "2020-03-23"), ("Rates, 2022", "2022-01-04", "2022-10-12"),
          ("Tariffs, 2025", "2025-02-18", "2025-04-08"))


def day(stamp, offset=0):
    return dt.datetime.fromtimestamp(stamp + offset, dt.timezone.utc).date().isoformat()


def history(symbol):
    """The weekly closes over each fall, without dividends, and the dividends."""
    q = urllib.parse.urlencode({"period1": int(dt.datetime(2007, 7, 1, tzinfo=dt.timezone.utc).timestamp()),
                                "period2": int(time.time()) + DAY, "interval": "1wk", "events": "div"})
    r = get_json(f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(symbol)}?{q}")["chart"]["result"][0]
    offset, minor = r["meta"].get("gmtoffset") or 0, MINOR.get(r["meta"].get("currency"), (None, 1))[1]
    weeks = [(day(t, offset), c) for t, c in zip(r.get("timestamp") or [], r["indicators"]["quote"][0]["close"]) if c]

    def close(on):  # the close of the week that holds the day; None when it was not listed, or not trading, then
        known = [w for w in weeks if w[0] <= on]
        far = known and (dt.date.fromisoformat(on) - dt.date.fromisoformat(known[-1][0])).days
        return known[-1][1] if known and far < 14 else None

    falls = []
    for _, a, b in CRISES:
        x, y = close(a), close(b)
        falls.append(round((y / x - 1) * 100, 1) if x and y else None)
    paid = ((r.get("events") or {}).get("dividends") or {}).values()
    return {"falls": falls, "div": sorted([day(d["date"], offset), round(d["amount"] / minor, 6)] for d in paid if day(d["date"], offset) >= "2019-01-01")}


def raw(o, k):
    v = (o or {}).get(k)
    return v.get("raw") if isinstance(v, dict) else v


def ahead(yahoo, symbol):
    r = yahoo.json(f"https://query2.finance.yahoo.com/v10/finance/quoteSummary/{urllib.parse.quote(symbol)}"
                   "?modules=calendarEvents,financialData,recommendationTrend")["quoteSummary"]["result"][0]
    c, f = r.get("calendarEvents") or {}, r.get("financialData") or {}
    e = c.get("earnings") or {}
    now = next((t for t in (r.get("recommendationTrend") or {}).get("trend") or [] if t.get("period") == "0m"), {})
    first = lambda k: next((x["raw"] for x in e.get(k) or [] if x.get("raw")), None)  # noqa: E731
    votes = [(now.get("strongBuy") or 0) + (now.get("buy") or 0), now.get("hold") or 0, (now.get("sell") or 0) + (now.get("strongSell") or 0)]
    return {"ex": raw(c, "exDividendDate"), "pay": raw(c, "dividendDate"), "next": first("earningsDate"), "est": bool(e.get("isEarningsDateEstimate")),
            "call": first("earningsCallDate"), "votes": votes if sum(votes) else None,
            "target": raw(f, "targetMeanPrice") if (raw(f, "numberOfAnalystOpinions") or 0) >= 3 else None}


def results(yahoo, symbol):
    since = (dt.date.today() - dt.timedelta(days=3 * 365)).isoformat()
    body = {"size": 16, "sortField": "startdatetime", "sortType": "DESC", "entityIdType": "earnings", "includeFields": ["startdatetime", "epsactual"],
            "query": {"operator": "and", "operands": [{"operator": "eq", "operands": ["ticker", symbol]}, {"operator": "eq", "operands": ["eventtype", "2"]}]}}
    doc = yahoo.json("https://query1.finance.yahoo.com/v1/finance/visualization?lang=en-US&region=US", body)["finance"]["result"][0]["documents"][0]
    return sorted({r[0][:16] for r in doc["rows"] if r[0] and r[0][:10] >= since and r[1] is not None})


def main():
    try:
        co = json.loads(COMPANIES.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        log("monitor: no companies yet", "warning")
        return
    try:
        cache = json.loads(CACHE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        cache = {}
    usd = co.get("usd") or {}

    def size(s):
        r = co["companies"][s]
        return (r.get("shares") or 0) * (r["closes"][-1][1] if r.get("closes") else 0) * usd.get(r.get("currency"), 0)

    symbols = [WORLD] + sorted((s for s in co.get("order") or []), key=size, reverse=True)
    cache = {s: cache.get(s) or {} for s in symbols}
    began, lock, done, failed = time.monotonic(), threading.Lock(), {"h": 0, "q": 0, "e": 0}, []
    try:
        yahoo = Yahoo()
    except Exception as e:  # noqa: BLE001
        yahoo = None
        log(f"monitor: no Yahoo session ({type(e).__name__}: {e}); dividends and history only", "warning")
    asks = {"h": lambda s: history(s), "q": lambda s: ahead(yahoo, s), "e": lambda s: results(yahoo, s)}

    def due(s, k):
        rec = cache[s]
        if k != "h" and (yahoo is None or s == WORLD):
            return False
        return age(rec.get(k + "_at")) > AGES[k] and age(rec.get(k + "_miss")) > TRY_AGAIN

    # The largest first; what no company has yet goes before what is only old.
    todo = [(k in cache[s], i // 200, k, s) for i, s in enumerate(symbols) for k in ("q", "h", "e") if due(s, k)]
    todo.sort(key=lambda t: (t[0], t[1]))

    def one(job):
        _, _, k, s = job
        if time.monotonic() - began > BUDGET:
            return
        now = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
        try:
            got = asks[k](s)
            with lock:
                cache[s][k], cache[s][k + "_at"] = got, now
                cache[s].pop(k + "_miss", None)
                done[k] += 1
        except Exception as e:  # noqa: BLE001  one part failing keeps its last copy
            with lock:
                cache[s][k + "_miss"] = now
                failed.append(f"{s} {k} ({type(e).__name__}: {e})"[:120])
        time.sleep(0.15)

    with ThreadPoolExecutor(WORKERS) as pool:
        list(pool.map(one, todo))
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps(cache, separators=(",", ":")), encoding="utf-8")
    log(f"monitor: {len(symbols)} symbols, {done} fetched in {time.monotonic() - began:.0f}s, {len(failed)} failed, "
        f"{len(todo) - sum(done.values()) - len(failed)} left for the next run")
    for f in failed[:12]:
        log(f"monitor: {f}; keeping the last copy")


if __name__ == "__main__":
    main()
