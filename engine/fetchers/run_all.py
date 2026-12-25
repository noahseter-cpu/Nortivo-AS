#!/usr/bin/env python3
"""Run Nortivo's build-time market & alternative-data fetchers with per-step timeouts and fault tolerance.

Each fetcher writes into .cache/ and keeps its last good copy when an upstream source
fails or an optional API key is absent. Never crashes the full pipeline on one source failure.

Usage:
    python3 engine/fetchers/run_all.py --profile keyless
    python3 engine/fetchers/run_all.py --profile hf
    python3 engine/fetchers/run_all.py --profile strip
    python3 engine/fetchers/run_all.py --profile full
    python3 engine/fetchers/run_all.py --only predictions_data.py strip_data.py
"""
import argparse
import datetime as dt
import json
import os
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
STATUS_PATH = ROOT / ".cache" / "engine-status.json"

# (script, extra_args, timeout_seconds, required_any_env_keys_or_None)
PROFILES = {
    "keyless": [
        ("strip_data.py", [], 90, None),
        ("history_data.py", [], 90, None),
        ("predictions_data.py", [], 180, None),
        ("positioning_data.py", [], 180, None),
        ("contracts_data.py", [], 180, None),
        ("ships_data.py", ["--no-ais"], 180, None),
    ],
    "strip": [
        ("fedrates_data.py", ["--fast"], 120, None),
        ("live_data.py", [], 300, None),
        ("strip_data.py", [], 120, None),
    ],
    "hf": [
        ("ships_data.py", ["--seconds", "300"], 600, None),
        ("predictions_data.py", [], 240, None),
        ("jets_data.py", [], 240, ("OPENSKY_CLIENT_ID", "OPENSKY_CLIENT_SECRET")),
        ("positioning_data.py", [], 240, None),
        ("contracts_data.py", [], 180, None),
        ("attention_data.py", [], 480, None),
        ("power_data.py", [], 180, None),
        ("insiders_data.py", [], 300, ("SEC_CONTACT_EMAIL",)),
        ("orbit_data.py", [], 240, ("NASA_FIRMS_MAP_KEY",)),
        ("nightlights_data.py", [], 480, ("NASA_EARTHDATA_TOKEN",)),
    ],
    "full": [
        ("dashboard_data.py", [], 300, None),
        ("calendar_data.py", [], 420, None),
        ("lab_data.py", [], 480, None),
        ("sim_data.py", [], 300, None),
        ("history_data.py", [], 120, None),
        ("world_data.py", [], 300, None),
        ("fx_data.py", [], 240, None),
        ("company_data.py", [], 1260, None),
        ("monitor_data.py", [], 300, None),
        ("fedrates_data.py", [], 240, None),
        ("centralbanks_data.py", [], 240, None),
        ("crypto_data.py", [], 1500, None),
        ("live_data.py", [], 360, None),
        ("recession_data.py", [], 180, ("FRED_API_KEY",)),
        ("strip_data.py", [], 120, None),
    ],
}


def run_step(script, extra_args, timeout_s, req_keys, dry_run=False):
    if req_keys and not all((os.environ.get(k) or "").strip() for k in req_keys):
        return {"script": script, "status": "skipped_missing_key", "missing": [k for k in req_keys if not (os.environ.get(k) or "").strip()], "seconds": 0.0}
    cmd = [sys.executable, str(HERE / script), *extra_args]
    if dry_run:
        return {"script": script, "status": "dry_run", "cmd": cmd, "seconds": 0.0}
    t0 = time.monotonic()
    try:
        res = subprocess.run(cmd, cwd=ROOT, timeout=timeout_s, capture_output=True, text=True)
        elapsed = round(time.monotonic() - t0, 2)
        status = "ok" if res.returncode == 0 else "failed_kept_last_good"
        tail = (res.stdout + "\n" + res.stderr).strip().splitlines()[-3:]
        return {"script": script, "status": status, "returncode": res.returncode, "seconds": elapsed, "tail": tail}
    except subprocess.TimeoutExpired:
        return {"script": script, "status": "timeout_kept_last_good", "seconds": round(time.monotonic() - t0, 2)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--profile", choices=sorted(PROFILES.keys()), default="keyless")
    ap.add_argument("--only", nargs="*", help="Run only specific fetcher filenames")
    ap.add_argument("--timeout", type=int, default=None, help="Override per-step timeout seconds")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    steps = PROFILES[args.profile]
    if args.only:
        wanted = set(args.only)
        all_known = {s[0]: s for grp in PROFILES.values() for s in grp}
        steps = [all_known.get(name, (name, [], args.timeout or 180, None)) for name in args.only]

    results = []
    for script, extra, timeout_s, req_keys in steps:
        r = run_step(script, extra, args.timeout or timeout_s, req_keys, dry_run=args.dry_run)
        results.append(r)
        print(f"[{r['status']}] {script} ({r['seconds']}s)", flush=True)

    summary = {
        "schema": "nortivo.engine-status/1",
        "profile": args.profile,
        "ranAt": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "ok": sum(1 for r in results if r["status"] == "ok"),
        "skipped": sum(1 for r in results if r["status"] == "skipped_missing_key"),
        "failed": sum(1 for r in results if r["status"] not in ("ok", "skipped_missing_key", "dry_run")),
        "steps": results,
    }
    if not args.dry_run:
        STATUS_PATH.parent.mkdir(parents=True, exist_ok=True)
        STATUS_PATH.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({k: v for k, v in summary.items() if k != "steps"}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
