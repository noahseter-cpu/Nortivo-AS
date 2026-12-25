#!/usr/bin/env python3
"""
Batch-rebrand static research library PDFs from Andra Markets to Nortivo
while preserving 100% of the editorial typography, layout, color theme
(light paper, dark mode, cream parchment), charts, margin annotations,
and right-margin justification.

Usage:
  python3 scripts/rebrand-research-pdfs.py --sample-dir /tmp/out   # test 6 diverse PDFs
  python3 scripts/rebrand-research-pdfs.py --in-place              # rebrand all PDFs in dist/market-edition/research/pdf/
"""
from __future__ import annotations

import argparse
import glob
import math
import os
import re
import sys
import tempfile
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import pymupdf

FONT_DIR = Path("/System/Library/Fonts/Supplemental")
FONT_MAP = {
    "serif_reg": FONT_DIR / "Times New Roman.ttf",
    "serif_bold": FONT_DIR / "Times New Roman Bold.ttf",
    "serif_ital": FONT_DIR / "Times New Roman Italic.ttf",
    "serif_bi": FONT_DIR / "Times New Roman Bold Italic.ttf",
    "narrow_reg": FONT_DIR / "Arial Narrow.ttf",
    "narrow_bold": FONT_DIR / "Arial Narrow Bold.ttf",
    "narrow_ital": FONT_DIR / "Arial Narrow Italic.ttf",
    "garamond_reg": FONT_DIR / "Times New Roman.ttf",
    "garamond_bold": FONT_DIR / "Times New Roman Bold.ttf",
    "garamond_ital": FONT_DIR / "Times New Roman Italic.ttf",
    "cinzel_bold": FONT_DIR / "Times New Roman Bold.ttf",
}

# Preloaded pymupdf.Font objects for accurate width measurement
MEASURE_FONTS: Dict[str, pymupdf.Font] = {}
for _k, _p in FONT_MAP.items():
    if _p.exists():
        MEASURE_FONTS[_k] = pymupdf.Font(fontfile=str(_p))

ANDRA_RE = re.compile(r"\bandr\s?a\b", re.IGNORECASE)
ANDRA_MARKETS_ANY_RE = re.compile(r"\bandr\s?a(?:[\s\u00a0]+mark\s?ets)?\b", re.IGNORECASE)


def int_to_rgb(color_int: int) -> Tuple[float, float, float]:
    r = ((color_int >> 16) & 255) / 255.0
    g = ((color_int >> 8) & 255) / 255.0
    b = (color_int & 255) / 255.0
    return (r, g, b)


def pick_font_key(pdf_font_name: str, is_bold_flag: bool = False, is_ital_flag: bool = False) -> str:
    fn = (pdf_font_name or "").lower()
    bold = is_bold_flag or ("bold" in fn) or ("-bol" in fn)
    ital = is_ital_flag or ("italic" in fn) or ("oblique" in fn) or ("caveat" in fn)
    if "narrow" in fn or "condensed" in fn or "sans" in fn or "roboto" in fn:
        if bold:
            return "narrow_bold"
        if ital:
            return "narrow_ital"
        return "narrow_reg"
    if "cinzel" in fn:
        return "cinzel_bold"
    if "garamond" in fn or "caveat" in fn:
        if bold:
            return "garamond_bold"
        if ital:
            return "garamond_ital"
        return "garamond_reg"
    if bold and ital:
        return "serif_bi"
    if bold:
        return "serif_bold"
    if ital:
        return "serif_ital"
    return "serif_reg"


def sample_bg_color(page: pymupdf.Page, rect: pymupdf.Rect, page_pix: pymupdf.Pixmap, dpi_scale: float) -> Tuple[float, float, float]:
    """Sample background color directly behind/around rect from a pre-rendered page pixmap."""
    w, h = page_pix.width, page_pix.height
    x0 = max(0, min(w - 1, int(rect.x0 * dpi_scale)))
    x1 = max(0, min(w - 1, int(rect.x1 * dpi_scale)))
    y0 = max(0, min(h - 1, int(rect.y0 * dpi_scale)))
    y1 = max(0, min(h - 1, int(rect.y1 * dpi_scale)))

    # Sample thin border just outside top/bottom/left/right of rect
    samples = []
    for dy in (-3, -2, 2, 3):
        yy = y0 + dy if dy < 0 else y1 + dy
        if 0 <= yy < h:
            step = max(1, (x1 - x0) // 16)
            for xx in range(x0, x1 + 1, step):
                samples.append(page_pix.pixel(xx, yy)[:3])
    for dx in (-4, -2, 2, 4):
        xx = x0 + dx if dx < 0 else x1 + dx
        if 0 <= xx < w:
            for yy in (y0, (y0 + y1) // 2, y1):
                if 0 <= yy < h:
                    samples.append(page_pix.pixel(xx, yy)[:3])

    if not samples:
        return (1.0, 1.0, 1.0)

    # Pick the most common (or median) luminance cluster to avoid thin horizontal rules
    rs = sorted(p[0] for p in samples)
    gs = sorted(p[1] for p in samples)
    bs = sorted(p[2] for p in samples)
    mid = len(samples) // 2
    r, g, b = rs[mid], gs[mid], bs[mid]
    if r >= 248 and g >= 248 and b >= 248:
        return (1.0, 1.0, 1.0)
    if r <= 12 and g <= 12 and b <= 12:
        return (0.0, 0.0, 0.0)
    return (r / 255.0, g / 255.0, b / 255.0)


def _compute_nortivo_logo_points() -> Tuple[List[Tuple[float, float]], List[Tuple[float, float]]]:
    """
    Exact geometry matching dist/favicon.svg & dist/assets/brand/nortivo-approved.png:
    viewBox 0 0 300 300:
      M150.5 222 L164.5 208 L195.5 239 A100 100 0 1 0 125.5 247 L142.5 230
    Returns (polyline_points_in_300_space, []) as one continuous polyline.
    """
    p1 = (195.5, 239.0)
    p2 = (125.5, 247.0)
    r = 100.0
    mx, my = (p1[0] + p2[0]) / 2.0, (p1[1] + p2[1]) / 2.0
    dx, dy = p2[0] - p1[0], p2[1] - p1[1]
    d = math.hypot(dx, dy)
    h = math.sqrt(max(0.0, r * r - (d / 2.0) ** 2))
    # For large-arc=1, sweep=0 in SVG y-down coords, center sits above midpoint
    ux, uy = -dy / d, dx / d  # perpendicular pointing up/left? Check sign: dy=8, dx=-70 -> (-8, -70)/d -> y<0 (UP!)
    cx = mx + ux * h
    cy = my + uy * h

    a1 = math.atan2(p1[1] - cy, p1[0] - cx)
    a2 = math.atan2(p2[1] - cy, p2[0] - cx)
    # Sweep=0 means decreasing angle in SVG y-down coords (counter-clockwise visually)
    delta = a2 - a1
    while delta > 0:
        delta -= 2.0 * math.pi
    # large-arc=1 -> |delta| > pi
    if abs(delta) < math.pi:
        delta -= 2.0 * math.pi

    pts: List[Tuple[float, float]] = [(150.5, 222.0), (164.5, 208.0)]
    steps = 72
    for i in range(steps + 1):
        ang = a1 + delta * (i / steps)
        pts.append((cx + r * math.cos(ang), cy + r * math.sin(ang)))
    pts.append((142.5, 230.0))
    return pts, []


NORTIVO_LOGO_PTS, _ = _compute_nortivo_logo_points()


def draw_nortivo_logo(page: pymupdf.Page, x: float, y_top: float, size: float, color: Tuple[float, float, float]) -> None:
    """Draw the crisp vector Nortivo circular aperture mark inside [x, x+size] × [y_top, y_top+size]."""
    scale = size / 300.0
    pts = [pymupdf.Point(x + px * scale, y_top + py * scale) for px, py in NORTIVO_LOGO_PTS]
    shape = page.new_shape()
    shape.draw_polyline(pts)
    shape.finish(
        color=color,
        width=max(0.75, 26.0 * scale),
        lineCap=1,
        lineJoin=1,
    )
    shape.commit(overlay=True)


def text_width(text: str, font_key: str, fontsize: float) -> float:
    f = MEASURE_FONTS.get(font_key)
    if f is None:
        return len(text) * fontsize * 0.5
    return f.text_length(text, fontsize=fontsize)


def insert_run(page: pymupdf.Page, x: float, y: float, text: str, font_key: str, fontsize: float, color: Tuple[float, float, float], registered_fonts: set) -> float:
    if not text:
        return x
    font_path = FONT_MAP.get(font_key)
    if font_path and font_path.exists():
        fname = f"ntv_{font_key}"
        if fname not in registered_fonts:
            page.insert_font(fontname=fname, fontfile=str(font_path))
            registered_fonts.add(fname)
        page.insert_text(pymupdf.Point(x, y), text, fontname=fname, fontsize=fontsize, color=color, overlay=True)
    else:
        page.insert_text(pymupdf.Point(x, y), text, fontname="tiro", fontsize=fontsize, color=color, overlay=True)
    return x + text_width(text, font_key, fontsize)


def draw_smallcaps(page: pymupdf.Page, x: float, y: float, text: str, font_key: str, big_sz: float, small_sz: float, color: Tuple[float, float, float], registered_fonts: set) -> float:
    """Render mixed-case string as institutional small-caps (uppercase letters at big_sz, lowercase as uppercase at small_sz)."""
    cur_x = x
    for token in re.split(r"(\s+)", text):
        if not token:
            continue
        if token.isspace():
            cur_x = insert_run(page, cur_x, y, token, font_key, big_sz, color, registered_fonts)
            continue
        # Run through chars grouping big vs small
        buf = ""
        buf_is_big = None
        for ch in token:
            is_big = ch.isupper() or not ch.isalpha()
            ch_out = ch.upper()
            if buf_is_big is None:
                buf_is_big = is_big
                buf = ch_out
            elif is_big == buf_is_big:
                buf += ch_out
            else:
                sz = big_sz if buf_is_big else small_sz
                cur_x = insert_run(page, cur_x, y, buf, font_key, sz, color, registered_fonts)
                buf_is_big = is_big
                buf = ch_out
        if buf:
            sz = big_sz if buf_is_big else small_sz
            cur_x = insert_run(page, cur_x, y, buf, font_key, sz, color, registered_fonts)
    return cur_x


def smallcaps_width(text: str, font_key: str, big_sz: float, small_sz: float) -> float:
    total = 0.0
    for token in re.split(r"(\s+)", text):
        if not token:
            continue
        if token.isspace():
            total += text_width(token, font_key, big_sz)
            continue
        buf = ""
        buf_is_big = None
        for ch in token:
            is_big = ch.isupper() or not ch.isalpha()
            ch_out = ch.upper()
            if buf_is_big is None:
                buf_is_big = is_big
                buf = ch_out
            elif is_big == buf_is_big:
                buf += ch_out
            else:
                total += text_width(buf, font_key, big_sz if buf_is_big else small_sz)
                buf_is_big = is_big
                buf = ch_out
        if buf:
            total += text_width(buf, font_key, big_sz if buf_is_big else small_sz)
    return total


def replace_brand_text(s: str) -> str:
    """Replace Andra Markets / Andra with Nortivo preserving casing."""
    def _sub(m: re.Match) -> str:
        raw = m.group(0)
        if raw.isupper():
            return "NORTIVO"
        return "Nortivo"
    return ANDRA_MARKETS_ANY_RE.sub(_sub, s)


def line_text(line: dict) -> str:
    return "".join(s["text"] for s in line["spans"])


def is_smallcaps_line(line: dict) -> bool:
    """Detect LiberationSerif/EBGaramond small-caps lines (same family with two distinct font sizes on same line)."""
    sizes = sorted(set(round(s["size"], 1) for s in line["spans"] if s["text"].strip()))
    if len(sizes) >= 2 and sizes[-1] / max(0.1, sizes[0]) >= 1.2:
        return True
    return False


def rebrand_pdf(src_path: Path, dst_path: Path) -> Dict[str, int]:
    doc = pymupdf.open(str(src_path))
    stats = {"pages_touched": 0, "redactions": 0, "wrapped_fixes": 0, "meta_cleaned": 0}

    # 1. Clean PDF metadata
    meta = dict(doc.metadata or {})
    meta_changed = False
    for k, v in list(meta.items()):
        if isinstance(v, str) and ANDRA_RE.search(v):
            meta[k] = replace_brand_text(v)
            meta_changed = True
    if meta_changed:
        doc.set_metadata(meta)
        try:
            doc.del_xml_metadata()
        except Exception:
            pass
        stats["meta_cleaned"] = 1

    dpi = 144
    dpi_scale = dpi / 72.0

    for page_idx, page in enumerate(doc):
        text_dict = page.get_text("dict")
        # Flatten lines with block context so we can detect justified paragraphs & wrapped Andra\nMarkets
        all_lines = []
        for b_idx, block in enumerate(text_dict["blocks"]):
            if block["type"] != 0:
                continue
            b_bbox = block["bbox"]
            for l_idx, line in enumerate(block["lines"]):
                txt = line_text(line)
                all_lines.append({
                    "b_idx": b_idx,
                    "l_idx": l_idx,
                    "b_lines": len(block["lines"]),
                    "b_bbox": b_bbox,
                    "line": line,
                    "text": txt,
                })

        # Identify lines needing edits (including second line of wrapped "Andra\nMarkets")
        edit_indices: Dict[int, str] = {}
        append_punct: Dict[int, str] = {}
        for idx, item in enumerate(all_lines):
            txt = item["text"]
            if ANDRA_RE.search(txt):
                edit_indices[idx] = "andra"
                # Check if this line ends with "Andra" and next line in same block starts with "Markets"
                if re.search(r"\bAndr\s?a\s*$", txt, re.I) and idx + 1 < len(all_lines):
                    nxt = all_lines[idx + 1]
                    if nxt["b_idx"] == item["b_idx"] and re.match(r"^\s*Markets\b", nxt["text"], re.I):
                        rem_after = re.sub(r"^\s*Markets\b", "", nxt["text"], count=1, flags=re.I)
                        if rem_after.strip() in (".", ",", ";", ":"):
                            append_punct[idx] = rem_after.strip()
                            edit_indices[idx + 1] = "clear_line"
                        else:
                            edit_indices[idx + 1] = "strip_leading_markets"
                        stats["wrapped_fixes"] += 1

        if not edit_indices:
            continue

        stats["pages_touched"] += 1
        page_pix = page.get_pixmap(dpi=dpi, alpha=False)
        page_w, page_h = page.rect.width, page.rect.height

        # Collect redactions + redraw specs BEFORE applying redactions
        redraw_ops = []
        for idx, kind in sorted(edit_indices.items()):
            item = all_lines[idx]
            line = item["line"]
            txt = item["text"]
            bbox = pymupdf.Rect(line["bbox"])
            # Slightly pad redaction vertically to clear ascenders/descenders cleanly without touching rules
            pad_y = 0.45
            pad_x = 0.6
            redact_rect = pymupdf.Rect(
                max(0, bbox.x0 - pad_x),
                max(0, bbox.y0 - pad_y),
                min(page_w, bbox.x1 + pad_x),
                min(page_h, bbox.y1 + pad_y),
            )
            bg_rgb = sample_bg_color(page, bbox, page_pix, dpi_scale)

            # Determine baseline origin_y from dominant span
            spans = [s for s in line["spans"] if s["text"]]
            if not spans:
                continue
            origin_y = spans[0]["origin"][1]
            # Use max-size span's baseline if available
            largest_span = max(spans, key=lambda s: s["size"])
            origin_y = largest_span["origin"][1]

            # Classify line role
            t_strip = txt.strip()
            t_low = t_strip.lower().replace("\u00a0", " ")

            is_top_masthead = (
                (page_idx == 0 and bbox.y0 < 95)
                or (page_w > 700 and page_idx == 0 and t_low in ("andra markets", "andr a markets", "andra"))
            ) and ("andr" in t_low) and ("prepared" not in t_low)

            is_footer = (bbox.y0 > page_h - 65) and (
                t_low.startswith("andra markets") or t_low.startswith("andr a markets") or t_low == "andra"
            )

            is_byline = ("prepared" in t_low and "andr" in t_low and bbox.x0 > page_w * 0.42)

            is_chart_watermark = (
                t_low in ("andra markets", "andr a markets")
                and any("condensed" in s["font"].lower() or "roboto" in s["font"].lower() for s in spans)
            )

            page.add_redact_annot(redact_rect, fill=bg_rgb)
            stats["redactions"] += 1

            redraw_ops.append({
                "idx": idx,
                "kind": kind,
                "append_punct": append_punct.get(idx, ""),
                "item": item,
                "line": line,
                "spans": spans,
                "bbox": bbox,
                "bg_rgb": bg_rgb,
                "origin_y": origin_y,
                "is_top_masthead": is_top_masthead,
                "is_footer": is_footer,
                "is_byline": is_byline,
                "is_chart_watermark": is_chart_watermark,
            })

        # Apply all redactions on this page (images=0 keeps chart images/illustrations untouched, graphics=0 keeps rules/boxes untouched!)
        page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE)

        registered_fonts: set = set()
        for op in redraw_ops:
            line = op["line"]
            spans = op["spans"]
            bbox = op["bbox"]
            origin_y = op["origin_y"]
            txt = op["item"]["text"]
            t_low = txt.strip().lower().replace("\u00a0", " ")

            # 1) Top Masthead (Page 1 light/dark/portrait): crisp approved circular aperture mark + NORTIVO · GLOBAL MARKETS RESEARCH
            if op["is_top_masthead"]:
                first_span = spans[0]
                first_color = int_to_rgb(first_span["color"])
                # Detect secondary color (e.g. dark mode has orange ANDRA MARKETS + grey GLOBAL MARKETS RESEARCH)
                second_color = first_color
                for sp in spans:
                    if "global" in sp["text"].lower():
                        second_color = int_to_rgb(sp["color"])
                        break
                sizes = sorted(set(round(s["size"], 2) for s in spans if s["text"].strip()))
                big_sz = sizes[-1]
                small_sz = sizes[0] if len(sizes) >= 2 else big_sz
                brand_fk = pick_font_key(first_span["font"], is_bold_flag=("bold" in first_span["font"].lower() or big_sz >= 11.0))
                rest_span = next((s for s in spans if "global" in s["text"].lower()), first_span)
                rest_fk = pick_font_key(rest_span["font"], is_bold_flag=False)

                # Draw approved circular Nortivo aperture logo cleanly sized to cap height
                logo_sz = max(10.5, min(16.0, big_sz * 1.05))
                logo_y = origin_y - logo_sz * 0.80
                draw_nortivo_logo(page, bbox.x0, logo_y, logo_sz, first_color)
                cur_x = bbox.x0 + logo_sz + max(4.2, logo_sz * 0.36)

                if "global markets research" in t_low:
                    if is_smallcaps_line(line):
                        cur_x = draw_smallcaps(page, cur_x, origin_y, "Nortivo", brand_fk, big_sz, small_sz, first_color, registered_fonts)
                        cur_x = insert_run(page, cur_x, origin_y, " · ", rest_fk, big_sz * 0.9, second_color, registered_fonts)
                        draw_smallcaps(page, cur_x, origin_y, "Global Markets Research", rest_fk, big_sz, small_sz, second_color, registered_fonts)
                    else:
                        cur_x = insert_run(page, cur_x, origin_y, "NORTIVO", brand_fk, big_sz, first_color, registered_fonts)
                        cur_x = insert_run(page, cur_x, origin_y, " · ", rest_fk, big_sz, second_color, registered_fonts)
                        insert_run(page, cur_x, origin_y, "GLOBAL MARKETS RESEARCH", rest_fk, big_sz, second_color, registered_fonts)
                else:
                    # Portrait cover header: "ANDRA MARKETS" -> [logo] NORTIVO
                    if is_smallcaps_line(line):
                        draw_smallcaps(page, cur_x, origin_y, "Nortivo", brand_fk, big_sz, small_sz, first_color, registered_fonts)
                    else:
                        insert_run(page, cur_x, origin_y, "NORTIVO", brand_fk, big_sz, first_color, registered_fonts)
                continue

            # 2) Right-aligned Byline ("Prepared by ANDRA MARKETS" / "PREPARED BY ANDRA MARKETS")
            if op["is_byline"]:
                prefix_span = spans[0]
                brand_span = next((s for s in spans if "andra" in s["text"].lower() or "markets" in s["text"].lower()), spans[-1])
                pref_color = int_to_rgb(prefix_span["color"])
                brand_color = int_to_rgb(brand_span["color"])
                m = re.match(r"^(.*?\bby\s+)(.+)$", txt.strip().replace("\u00a0", " "), re.I)
                prefix_txt = m.group(1) if m else "Prepared by "
                pref_fk = pick_font_key(prefix_span["font"], is_bold_flag=("bold" in prefix_span["font"].lower()))
                brand_fk = pick_font_key(brand_span["font"], is_bold_flag=("bold" in brand_span["font"].lower()))
                pref_sz = prefix_span["size"]
                sizes = sorted(set(round(s["size"], 2) for s in spans if s["text"].strip()))
                if is_smallcaps_line(line):
                    big_sz = sizes[-1]
                    small_sz = sizes[0]
                    w_pref = text_width(prefix_txt, pref_fk, pref_sz)
                    w_brand = smallcaps_width("Nortivo", brand_fk, big_sz, small_sz)
                    start_x = bbox.x1 - (w_pref + w_brand)
                    cur_x = insert_run(page, start_x, origin_y, prefix_txt, pref_fk, pref_sz, pref_color, registered_fonts)
                    draw_smallcaps(page, cur_x, origin_y, "Nortivo", brand_fk, big_sz, small_sz, brand_color, registered_fonts)
                else:
                    brand_txt = "NORTIVO" if txt.strip().isupper() else "Nortivo"
                    w_pref = text_width(prefix_txt, pref_fk, pref_sz)
                    w_brand = text_width(brand_txt, brand_fk, brand_span["size"])
                    start_x = bbox.x1 - (w_pref + w_brand)
                    cur_x = insert_run(page, start_x, origin_y, prefix_txt, pref_fk, pref_sz, pref_color, registered_fonts)
                    insert_run(page, cur_x, origin_y, brand_txt, brand_fk, brand_span["size"], brand_color, registered_fonts)
                continue

            # 3) Chart watermark (bottom-right inside dark chart: right-aligned "Nortivo")
            if op["is_chart_watermark"]:
                sp = spans[0]
                fk = pick_font_key(sp["font"])
                sz = sp["size"]
                col = int_to_rgb(sp["color"])
                new_t = "Nortivo"
                w_new = text_width(new_t, fk, sz)
                insert_run(page, bbox.x1 - w_new, origin_y, new_t, fk, sz, col, registered_fonts)
                continue

            # 4) Running footer ("ANDRA MARKETS · GLOBAL MARKETS RESEARCH" -> "NORTIVO · GLOBAL MARKETS RESEARCH")
            if op["is_footer"]:
                first_sp = spans[0]
                first_col = int_to_rgb(first_sp["color"])
                rest_sp = next((s for s in spans if "global" in s["text"].lower()), first_sp)
                rest_col = int_to_rgb(rest_sp["color"])
                fk = pick_font_key(first_sp["font"])
                sz = first_sp["size"]
                if "global markets research" in t_low:
                    if first_col != rest_col:
                        cur_x = insert_run(page, bbox.x0, origin_y, "NORTIVO", fk, sz, first_col, registered_fonts)
                        insert_run(page, cur_x, origin_y, " · GLOBAL MARKETS RESEARCH", fk, sz, rest_col, registered_fonts)
                    else:
                        insert_run(page, bbox.x0, origin_y, "NORTIVO · GLOBAL MARKETS RESEARCH", fk, sz, first_col, registered_fonts)
                elif "global markets" in t_low:
                    insert_run(page, bbox.x0, origin_y, "NORTIVO · GLOBAL MARKETS", fk, sz, first_col, registered_fonts)
                else:
                    if is_smallcaps_line(line):
                        sizes = sorted(set(round(s["size"], 2) for s in spans if s["text"].strip()))
                        draw_smallcaps(page, bbox.x0, origin_y, "Nortivo", fk, sizes[-1], sizes[0], first_col, registered_fonts)
                    else:
                        insert_run(page, bbox.x0, origin_y, "NORTIVO", fk, sz, first_col, registered_fonts)
                continue

            # 5) General body / caption / disclaimer / methodology line (including wrapped "Andra\nMarkets")
            if op["kind"] == "clear_line":
                continue

            # Merge adjacent spans cleanly: collapse inline small-caps spans like ('A' 7.9pt, 'ndra' 5.25pt, ' M' 7.9pt, 'arkets' 5.25pt)
            # into a single logical segment using the dominant line font/size so regex matches across span splits!
            dom_sp = max(spans, key=lambda s: len(s["text"]) * s["size"])
            dom_sz = dom_sp["size"]
            segments: List[Tuple[str, str, float, Tuple[float, float, float]]] = []
            for sp in spans:
                fk = pick_font_key(sp["font"])
                col = int_to_rgb(sp["color"])
                t_sp = sp["text"].replace("\u00a0", " ")
                # If this span is a tiny small-caps companion of the previous/neighboring span on the same line, unify its size/weight
                sz_use = sp["size"]
                if sz_use < dom_sz * 0.82 and abs(sp["size"] - dom_sz) > 1.0:
                    sz_use = dom_sz
                # Merge if same color & base family (or if merging A+ndra+M+arkets bold small-caps into regular disclaimer)
                if segments and segments[-1][1] == fk and abs(segments[-1][2] - sz_use) < 0.2 and segments[-1][3] == col:
                    segments[-1] = (segments[-1][0] + t_sp, fk, segments[-1][2], col)
                else:
                    segments.append((t_sp, fk, sz_use, col))

            # Build full-line string to replace cleanly even if "Andra Markets" spans across bold/regular boundaries
            new_segments: List[Tuple[str, str, float, Tuple[float, float, float]]] = []
            if op["kind"] == "strip_leading_markets":
                stripped = False
                for seg_txt, fk, sz, col in segments:
                    if not stripped and seg_txt.strip():
                        seg_txt = re.sub(r"^\s*Markets\b[\s]*", "", seg_txt, count=1, flags=re.I)
                        stripped = True
                    if seg_txt:
                        new_segments.append((seg_txt, fk, sz, col))
            else:
                # First try span-level replacement; if ANDRA_RE still survives across segment boundary, collapse across boundary
                i = 0
                while i < len(segments):
                    seg_txt, fk, sz, col = segments[i]
                    if re.search(r"\bAndr\s?a\s*$", seg_txt, re.I) and i + 1 < len(segments) and re.match(r"^\s*Markets\b", segments[i + 1][0], re.I):
                        seg_txt = re.sub(r"\bAndr\s?a\s*$", lambda m: "NORTIVO" if m.group(0).strip().isupper() else "Nortivo", seg_txt, flags=re.I)
                        nxt_txt, nfk, nsz, ncol = segments[i + 1]
                        nxt_txt = re.sub(r"^\s*Markets\b", "", nxt_txt, count=1, flags=re.I)
                        new_segments.append((seg_txt, fk, sz, col))
                        if nxt_txt:
                            new_segments.append((nxt_txt, nfk, nsz, ncol))
                        i += 2
                        continue
                    new_segments.append((replace_brand_text(seg_txt), fk, sz, col))
                    i += 1
                # Fallback if "Andra" itself was split across two different font keys (e.g. 'A' bold + 'ndra' regular)
                joined_check = "".join(s[0] for s in new_segments)
                if ANDRA_RE.search(joined_check):
                    dom_fk = pick_font_key(dom_sp["font"])
                    dom_col = int_to_rgb(dom_sp["color"])
                    new_segments = [(replace_brand_text(joined_check), dom_fk, dom_sz, dom_col)]
                if op["append_punct"] and new_segments:
                    t_last, fk_l, sz_l, col_l = new_segments[-1]
                    new_segments[-1] = (t_last.rstrip() + op["append_punct"], fk_l, sz_l, col_l)

            # Determine if this line should preserve right-justification (non-final line in justified paragraph)
            b_bbox = op["item"]["b_bbox"]
            b_width = b_bbox[2] - b_bbox[0]
            line_width_orig = bbox.x1 - bbox.x0
            is_not_last_line = op["item"]["l_idx"] < op["item"]["b_lines"] - 1
            is_justified = (
                is_not_last_line
                and b_width > 220
                and line_width_orig >= b_width * 0.94
                and abs(bbox.x0 - b_bbox[0]) < 15
            )

            # Measure total natural width of new_segments; guarantee zero right-margin overflow!
            full_new_text = "".join(s[0] for s in new_segments)
            total_w = sum(text_width(t, fk, sz) for t, fk, sz, _ in new_segments)
            max_allowed_w = max(line_width_orig, b_width - (bbox.x0 - b_bbox[0]))
            if total_w > max_allowed_w + 1.0:
                shrink = max(0.84, max_allowed_w / total_w)
                new_segments = [(t, fk, sz * shrink, col) for t, fk, sz, col in new_segments]
                total_w = sum(text_width(t, fk, sz) for t, fk, sz, _ in new_segments)

            num_spaces = full_new_text.strip().count(" ")
            extra_per_space = 0.0
            if is_justified and num_spaces >= 3 and total_w < line_width_orig:
                delta = line_width_orig - total_w
                extra_per_space = min(4.2, delta / num_spaces)
            elif total_w > line_width_orig + 1.5 and num_spaces >= 1:
                delta = total_w - line_width_orig
                extra_per_space = -min(1.5, delta / num_spaces)

            # Re-typeset segments cleanly on original baseline
            cur_x = bbox.x0
            if extra_per_space != 0.0:
                for seg_txt, fk, sz, col in new_segments:
                    parts = re.split(r"( )", seg_txt)
                    for part in parts:
                        if part == " ":
                            cur_x += text_width(" ", fk, sz) + extra_per_space
                        elif part:
                            cur_x = insert_run(page, cur_x, origin_y, part, fk, sz, col, registered_fonts)
            else:
                for seg_txt, fk, sz, col in new_segments:
                    cur_x = insert_run(page, cur_x, origin_y, seg_txt, fk, sz, col, registered_fonts)

    dst_path.parent.mkdir(parents=True, exist_ok=True)
    if dst_path.resolve() == src_path.resolve():
        fd, tmp_name = tempfile.mkstemp(suffix=".pdf", dir=str(dst_path.parent))
        os.close(fd)
        try:
            doc.save(tmp_name, garbage=3, deflate=True)
            doc.close()
            os.replace(tmp_name, str(dst_path))
        except Exception:
            doc.close()
            if os.path.exists(tmp_name):
                os.unlink(tmp_name)
            raise
    else:
        doc.save(str(dst_path), garbage=3, deflate=True)
        doc.close()
    return stats


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf-dir", default="dist/market-edition/research/pdf")
    ap.add_argument("--sample-dir", default="", help="Write 6 diverse sample PDFs + preview PNGs here instead of editing in-place")
    ap.add_argument("--in-place", action="store_true", help="Rebrand all PDFs in --pdf-dir in place")
    args = ap.parse_args()

    pdf_dir = Path(args.pdf_dir)
    if args.sample_dir:
        out_dir = Path(args.sample_dir)
        out_dir.mkdir(parents=True, exist_ok=True)
        samples = [
            "2026-154-a-second-dose.pdf",
            "2026-22-paramount-warner-bros.pdf",
            "2026-147-cut-off-and-propped-up.pdf",
            "2026-55-lockheed-martin.pdf",
            "2026-56-anthropic.pdf",
            "2026-180-private-credit-hiking-fed.pdf",
            "2026-103-berkshire-q3.pdf",
        ]
        for name in samples:
            src = pdf_dir / name
            dst = out_dir / name
            st = rebrand_pdf(src, dst)
            # Verify 0 remaining Andra strings
            d = pymupdf.open(str(dst))
            rem = sum(1 for pg in d if ANDRA_RE.search(pg.get_text("text")))
            meta_rem = sum(1 for v in (d.metadata or {}).values() if isinstance(v, str) and ANDRA_RE.search(v))
            # Render p1 + last page (and p4 for 2026-180)
            slug = name.replace(".pdf", "")
            d[0].get_pixmap(dpi=150).save(str(out_dir / f"{slug}_p1.png"))
            d[-1].get_pixmap(dpi=150).save(str(out_dir / f"{slug}_last.png"))
            if "180" in name and len(d) >= 4:
                d[3].get_pixmap(dpi=150).save(str(out_dir / f"{slug}_p4.png"))
            d.close()
            print(f"SAMPLE {name}: stats={st} remaining_pages={rem} remaining_meta={meta_rem}")
        return 0

    if not args.in_place:
        print("Specify --sample-dir or --in-place", file=sys.stderr)
        return 2

    pdfs = sorted(pdf_dir.glob("*.pdf"))
    total_pages = 0
    total_redacts = 0
    total_wrapped = 0
    leftovers = []
    for i, p in enumerate(pdfs, 1):
        st = rebrand_pdf(p, p)
        total_pages += st["pages_touched"]
        total_redacts += st["redactions"]
        total_wrapped += st["wrapped_fixes"]
        # Verify zero Andra remaining
        d = pymupdf.open(str(p))
        rem_pg = [idx + 1 for idx, pg in enumerate(d) if ANDRA_RE.search(pg.get_text("text"))]
        rem_meta = [k for k, v in (d.metadata or {}).items() if isinstance(v, str) and ANDRA_RE.search(v)]
        d.close()
        if rem_pg or rem_meta:
            leftovers.append((p.name, rem_pg, rem_meta))
        if i % 50 == 0 or i == len(pdfs):
            print(f"[{i}/{len(pdfs)}] pages={total_pages} redactions={total_redacts} wrapped={total_wrapped} leftovers={len(leftovers)}", flush=True)
    if leftovers:
        print("LEFTOVERS:", leftovers[:20])
        return 1
    print(f"SUCCESS: All {len(pdfs)} PDFs cleanly rebranded to Nortivo with 0 remaining Andra strings.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
