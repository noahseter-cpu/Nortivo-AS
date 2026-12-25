#!/usr/bin/env python3
"""Export fresh .cache/hf/*.json snapshots into Nortivo's static Hedge Fund Data data.js files.

Fault-tolerant by design: if a cache file is missing, incomplete, or below its minimum
sanity threshold, the existing last-good dist/market-edition/hedge-fund-data/<slug>/data.js
is left untouched. Never writes raw .json files into dist/.
"""
import datetime as dt
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
CACHE_HF = ROOT / ".cache" / "hf"
DIST_HF = ROOT / "dist" / "market-edition" / "hedge-fund-data"

SMALL = {"INC", "CORP", "LTD", "CO", "THE", "AND", "OF", "PLC", "LLC", "LP"}
AGENCY = (
    ("Department of ", ""),
    ("National Aeronautics and Space Administration", "NASA"),
    ("General Services Administration", "GSA"),
)
KINDS = ["tanker", "cargo", "passenger", "fishing", "tug", "other", "unknown"]
NEAR_DEG = 1.5


def read_cache(name):
    try:
        return json.loads((CACHE_HF / name).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def title_case(s):
    s = (s or "").strip()
    if not s.isupper():
        return s
    return " ".join(w if (len(w) <= 4 and w not in SMALL) else w.capitalize() for w in s.split())


def federal_holidays(year):
    def nth(month, wd, n):
        d = dt.date(year, month, 1) if n > 0 else dt.date(year + month // 12, month % 12 + 1, 1) - dt.timedelta(days=7)
        return d + dt.timedelta(days=(wd - d.weekday()) % 7 + 7 * (n - 1 if n > 0 else 0))

    def obs(d):
        return d - dt.timedelta(days=1) if d.weekday() == 5 else d + dt.timedelta(days=1) if d.weekday() == 6 else d

    return {
        obs(dt.date(year, 1, 1)), nth(1, 0, 3), nth(2, 0, 3), nth(5, 0, -1),
        obs(dt.date(year, 6, 19)), obs(dt.date(year, 7, 4)), nth(9, 0, 1),
        nth(10, 0, 2), obs(dt.date(year, 11, 11)), nth(11, 3, 4), obs(dt.date(year, 12, 25)),
    }


def cot_release(tuesday):
    mon = tuesday - dt.timedelta(days=tuesday.weekday()) + dt.timedelta(days=7)
    week = [tuesday + dt.timedelta(days=i) for i in range(-1, 4)]
    hol = federal_holidays(tuesday.year) | federal_holidays(tuesday.year + 1)
    return mon if any(d in hol for d in week) else tuesday + dt.timedelta(days=3)


def build_power():
    d = read_cache("power.json") or {}
    p, t = d.get("power") or {}, d.get("passengers") or {}
    if not p.get("grids") or len(p.get("hourly_us48_utc") or []) < 200 or len(t.get("days") or {}) < 400:
        return None
    return {"grids": p["grids"], "hourly": p["hourly_us48_utc"], "pfetched": p["fetched"], "pax": t["days"]}


def build_attention():
    w = (read_cache("attention.json") or {}).get("wikipedia") or {}
    arts = [
        {"k": a["key"], "n": a["name"], "a": a["article"], "g": a["group"], "f": a["first"], "v": a["views"]}
        for a in w.get("articles") or []
    ]
    return {"fetched": w["fetched"], "last": w["last"], "arts": arts} if len(arts) >= 30 else None


def build_predictions():
    d = read_cache("predictions.json") or {}
    ev = [
        {
            "v": e["venue"], "id": e["id"], "t": e["title"], "u": e["url"], "g": e["tags"],
            "end": e["end"], "v24": e["vol24h"], "vol": e["vol"],
            "o": [[o["label"], o["prob"], o["prev"], o["vol24h"], o["vol"]] for o in e["outcomes"]],
        }
        for v in (d.get("venues") or {}).values()
        for e in v.get("events") or []
    ]
    return {"fetched": {k: v["fetched"] for k, v in d["venues"].items()}, "ev": ev} if len(ev) >= 20 else None


def build_positioning():
    d = read_cache("positioning.json") or {}
    cot, sh = d.get("cot") or {}, d.get("short") or {}
    if not cot.get("contracts") or not sh.get("market"):
        return None
    dates = [m[0] for m in sh["market"]]
    shares = {}
    for k, v in sh["shares"].items():
        by = {x[0]: x[1] for x in v["series"]}
        shares[k] = {"r": [by.get(x) for x in dates], "v": v["series"][-1][2], "a": v["avg"]}
    nxt = cot_release(dt.date.fromisoformat(cot["as_of"]) + dt.timedelta(days=7))
    return {
        "asof": cot["as_of"], "next": nxt.isoformat(), "dates": dates,
        "mkt": [m[1] for m in sh["market"]], "sh": shares,
        "cot": [
            {"n": c["name"], "g": c["group"], "p": c["percentile_3y"], "w": [x[:6] for x in c["weeks"]]}
            for c in cot["contracts"]
        ],
    }


def build_insiders():
    ins, con = read_cache("insiders.json") or {}, read_cache("contracts.json") or {}
    trades = [
        {
            "t": t["ticker"], "c": title_case(t["company"]), "d": t["date"], "k": t["code"],
            "sh": t["shares"], "px": t["price"], "v": t["value"],
            "roles": t.get("roles") or [t["role"]], "o": sorted(t.get("owners") or []),
        }
        for t in ins.get("trades") or []
        if t.get("value") and t.get("ticker") and t["date"] <= (ins.get("fetched") or "9")[:10]
    ]
    acts = []
    for a in con.get("actions") or []:
        if not a.get("date"):
            continue
        ag = a["agency"]
        for old, new in AGENCY:
            ag = ag.replace(old, new)
        acts.append({
            "d": a["date"], "v": a["amount"], "r": title_case(a["recipient"]),
            "t": a["ticker"], "c": a["company"], "a": ag, "w": title_case(a["what"])[:150],
        })
    return {"fetched": ins["fetched"], "trades": trades, "acts": acts} if len(trades) >= 20 else None


def build_ships():
    d = read_cache("ships.json") or {}
    pw, ais = d.get("portwatch") or {}, d.get("ais") or {}
    if not pw.get("chokepoints") or len(ais.get("vessels") or {}) < 500:
        return None
    static = read_cache("ships_static.json") or {}
    static = static.get("vessels", static)
    when = dt.datetime.strptime(ais["sampled"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc).timestamp()
    v = []
    for mmsi, x in ais["vessels"].items():
        tr = x["trail"]
        lon, lat, t = tr[-1]
        st = static.get(mmsi) or {}
        k = x.get("kind") or "unknown"
        v.append([
            lon, lat, x["cog"] if x["cog"] is not None else x["hdg"], x["sog"],
            KINDS.index(k) if k in KINDS else 5,
            st.get("name") or None, st.get("dest") or None, st.get("len") or None,
            round(max(0, when - t) / 60, 1),
            [c for q in tr[:-1] for c in q[:2]],
        ])
    cps = []
    for c in pw["chokepoints"]:
        live = sum(1 for r in v if abs(r[0] - c["lon"]) <= NEAR_DEG and abs(r[1] - c["lat"]) <= NEAR_DEG)
        cps.append({
            "name": c["name"], "lat": c["lat"], "lon": c["lon"],
            "t": c["total"], "tk": c["tanker"], "ct": c["container"],
            "db": c["dry_bulk"], "gc": c["other"], "live": live,
        })
    return {
        "PW": {"dates": [pw["first"], pw["last"]], "n": len(pw["chokepoints"][0]["total"]), "cp": cps},
        "AIS": {"sampled": ais["sampled"], "src": ais.get("provider") or "aisstream", "v": v},
    }


def build_jets():
    d = read_cache("jets.json") or {}
    la, hi = d.get("latest") or {}, d.get("history") or {}
    if len(la.get("jets") or []) < 20:
        return None
    t = la.get("time") or 0
    seen = [v[:7] + [max(0, round((t - v[7]) / 60))] for v in (d.get("seen") or {}).values()] or [
        j + [0] for j in la["jets"]
    ]
    return {
        "time": la["time"], "aircraft": la["aircraft"], "airborne": la["airborne"],
        "by_region": la["by_region"], "jets": seen, "others": la.get("others") or [],
        "hubs": d["hubs"], "hubnow": la["hubs"], "daily": hi.get("daily") or {},
        "samples": [x[:5] for x in hi.get("samples") or []],
    }


def build_orbit():
    t = (read_cache("orbit.json") or {}).get("thermal") or {}
    if len(t.get("points") or []) < 100:
        return None
    n = read_cache("nightlights.json") or {}
    months = {
        m: v for m, v in (n.get("data") or {}).items()
        if any(x and x.get("sum") is not None for x in v.values())
    }
    return {
        "t": {
            "fetched": t["fetched"], "total": t["total"],
            "points": [[p[0], p[1], p[2], p[4], p[5]] for p in t["points"]],
            "regions": t["regions"], "latest": t["latest"],
        },
        "n": {"regions": n.get("regions") or [], "data": months},
    }


BUILDERS = {
    "ships": build_ships,
    "jets": build_jets,
    "orbit": build_orbit,
    "attention": build_attention,
    "predictions": build_predictions,
    "positioning": build_positioning,
    "insiders": build_insiders,
    "power": build_power,
}


def export_all():
    updated, kept = [], []
    for slug, fn in BUILDERS.items():
        data = fn()
        if not data:
            kept.append(slug)
            continue
        folder = DIST_HF / slug
        folder.mkdir(parents=True, exist_ok=True)
        raw = ("window.HFDATA=" + json.dumps(data, separators=(",", ":"), ensure_ascii=False) + ";\n").encode("utf-8")
        (folder / "data.js").write_bytes(raw)
        updated.append(slug)
    return {"updated": updated, "kept_last_good": kept}


if __name__ == "__main__":
    print(json.dumps(export_all()))
    sys.exit(0)
