#!/usr/bin/env python3
"""Write the text of every report of the Research Library to data/reports/text/<slug>.txt.

The MCP server (supabase/functions/mcp/server.js, get_research_report) reads these files from the
repository, so an assistant can read a report itself and not only its summary: it cannot open a PDF.
The text is read with pdftotext (poppler-utils), else with pypdf. Only reports without a text file are
read, unless --all; a text file whose report is gone is removed. Run by tools/publish_inbox.py and
tools/import_report.py whenever a report is added, and by hand:

    python3 tools/report_text.py [--all]
"""
import json
import pathlib
import re
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
REPORTS = ROOT / "engine" / "data" / "reports"
TEXT = REPORTS / "text"


def pdf_text(path):
    if shutil.which("pdftotext"):
        out = subprocess.run(["pdftotext", "-enc", "UTF-8", str(path), "-"], capture_output=True, timeout=120)
        if out.returncode == 0 and out.stdout.strip():
            return out.stdout.decode("utf-8", "replace")
    from pypdf import PdfReader
    return "\n\n".join((p.extract_text() or "") for p in PdfReader(str(path)).pages)


def tidy(text):
    text = text.replace("\f", "\n\n").replace("\r", "")
    text = re.sub(r"[ \t]+\n", "\n", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def main(every=False):
    index = REPORTS / "index.json"
    slugs = [r["slug"] for r in (json.loads(index.read_text(encoding="utf-8")).get("reports", []) if index.exists() else [])]
    TEXT.mkdir(exist_ok=True)
    wrote = 0
    for slug in slugs:
        pdf, out = REPORTS / "pdf" / f"{slug}.pdf", TEXT / f"{slug}.txt"
        if not pdf.exists() or (out.exists() and not every):
            continue
        try:
            text = tidy(pdf_text(pdf))
        except Exception as e:  # a PDF that cannot be read must not stop a report from being published
            print(f"no text for {slug}: {e}")
            continue
        if len(text) < 200:
            print(f"no text for {slug}: the PDF holds almost no text")
            continue
        out.write_text(text + "\n", encoding="utf-8")
        wrote += 1
    for f in TEXT.glob("*.txt"):
        if f.stem not in slugs:
            f.unlink()
    print(f"report text: wrote {wrote}, {len(list(TEXT.glob('*.txt')))} of {len(slugs)} reports have their text")


if __name__ == "__main__":
    main("--all" in sys.argv[1:])
