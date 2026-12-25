#!/usr/bin/env python3
"""Write data/isin.json: the ISIN of each company the site follows, where Wikidata (CC0) has one it is safe to use.

The Portfolio monitor reads brokers' files, which name a holding by its ISIN. A company is matched by its ticker
on its own exchange, or by a name only one company here has; an entry with several ISINs is left out, because it
does not say which share class is which. What is left out here can still be matched by name in the browser.

    python3 tools/isin_map.py <companies.json>     # [{"s": symbol, "n": name, "m": market}, ...]
"""
import csv
import io
import json
import re
import sys
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data" / "isin.json"
QUERY = """SELECT ?c ?i ?t ?x ?cLabel WHERE { ?c wdt:P946 ?i.
  OPTIONAL { ?c p:P414 ?s. ?s ps:P414 ?e. ?e rdfs:label ?x. FILTER(LANG(?x) = "en") OPTIONAL { ?s pq:P249 ?t } }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,de,fr,es,it". } }"""
# Wikidata's name for the exchange, the ending of the site's symbols there
EXCHANGES = {"New York Stock Exchange": "", "Nasdaq": "", "NASDAQ": "", "Tokyo Stock Exchange": ".T", "London Stock Exchange": ".L",
             "Frankfurt Stock Exchange": ".DE", "Xetra": ".DE", "Euronext Paris": ".PA", "Euronext Amsterdam": ".AS",
             "Euronext Brussels": ".BR", "Euronext Lisbon": ".LS", "Borsa Italiana": ".MI", "Bolsa de Madrid": ".MC", "Madrid Stock Exchange": ".MC",
             "SIX Swiss Exchange": ".SW", "Nasdaq Copenhagen": ".CO", "Nasdaq Stockholm": ".ST", "Oslo Stock Exchange": ".OL",
             "Nasdaq Helsinki": ".HE", "Warsaw Stock Exchange": ".WA", "Hong Kong Stock Exchange": ".HK", "Euronext Dublin": ".IR"}
# Large companies whose entry lists several share classes: the class listed here, by hand.
CLASSES = {"GOOGL": "US02079K3059", "GOOG": "US02079K1079", "BRK-B": "US0846707026", "BRK-A": "US0846701086", "SAN.MC": "ES0113900J37",
           "NESN.SW": "CH0038863350", "ROG.SW": "CH0012032048", "NOVO-B.CO": "DK0062498333", "SHEL.L": "GB00BP6MXD84"}
PLAIN = set("inc incorporated corp corporation plc sa se ag nv spa ltd limited company co group holding holdings the ab publ asa "
            "oyj as class a b n v s ordinary shares common stock kgaa".split())
ASIA = {".T": "JP", ".HK": "HK KY BM CN", ".KS": "KR", ".TW": "TW", ".NS": "IN", ".SS": "CN", ".SZ": "CN"}


def plain(name):
    words = re.sub(r"\(.*?\)|[^\w\s]", " ", name.lower()).split()
    return " ".join(w for w in words if w not in PLAIN)


def valid(isin):
    if not re.fullmatch(r"[A-Z]{2}[A-Z0-9]{9}\d", isin):
        return False
    digits = "".join(str(int(c, 36)) for c in isin)
    total = sum(sum(divmod(int(d) * (2 if i % 2 else 1), 10)) for i, d in enumerate(reversed(digits)))
    return total % 10 == 0


def home(symbol, isin):
    """The ISIN can be the share listed there: an American receipt is not the European share."""
    end = "." + symbol.rsplit(".", 1)[1] if "." in symbol else ""
    if end in ASIA:
        return isin[:2] in ASIA[end].split()
    return end == "" or isin[:2] != "US"


def main():
    companies = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    companies = companies.get("companies", companies) if isinstance(companies, dict) else companies
    req = urllib.request.Request("https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": QUERY}),
                                 headers={"Accept": "text/csv", "User-Agent": "isin-map/1.0"})
    with urllib.request.urlopen(req, timeout=120) as r:
        rows = list(csv.DictReader(io.StringIO(r.read().decode("utf-8"))))
    isins, tickers, names = defaultdict(set), defaultdict(set), defaultdict(set)
    for r in rows:
        if not valid(r["i"]):
            continue
        isins[r["c"]].add(r["i"])
        names[plain(r["cLabel"])].add(r["c"])
        if r["t"] and r["x"] in EXCHANGES:
            t = r["t"].strip().upper().replace(".", "-").replace(" ", "-")
            tickers[(t.zfill(4) if r["x"].startswith("Hong") else t) + EXCHANGES[r["x"]]].add(r["c"])
    ours = defaultdict(list)
    for c in companies:
        ours[plain(c["n"])].append(c["s"])
    out = {}
    for c in companies:
        if re.search(r"-[A-Z]$", c["s"].split(".")[0]):      # a share class: Wikidata may mean another
            continue
        found = tickers.get(c["s"]) or (names.get(plain(c["n"])) if len(ours[plain(c["n"])]) == 1 else None) or ()
        codes = {i for e in found for i in isins[e]}
        if len(found) == 1 and len(codes) == 1 and home(c["s"], next(iter(codes))):
            out[c["s"]] = codes.pop()
    have = {c["s"] for c in companies}
    out.update({s: i for s, i in CLASSES.items() if s in have and valid(i)})
    seen = defaultdict(list)
    for s, i in out.items():
        seen[i].append(s)
    out = {s: i for s, i in sorted(out.items()) if len(seen[i]) == 1}
    OUT.write_text(json.dumps(out, indent=0, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(out)} of {len(companies)} companies")


if __name__ == "__main__":
    main()
