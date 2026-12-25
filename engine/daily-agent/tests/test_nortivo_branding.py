"""Verify Nortivo rebranding across templates, social captions, and filenames."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def test_zero_andra_brand_in_templates_and_runtime_code():
    hits = []
    for folder in (ROOT / "templates", ROOT / "nortivo_agent", ROOT / "verifiers"):
        for path in sorted(folder.rglob("*")):
            if not path.is_file() or path.suffix not in {".py", ".j2", ".css", ".html"}:
                continue
            text = path.read_text(encoding="utf-8")
            if "andra" in text.lower():
                hits.append(str(path.relative_to(ROOT)))
    assert hits == [], f"Unexpected foreign brand reference in: {hits}"


def test_social_hashtags_use_nortivo():
    from nortivo_agent import social
    assert "#Nortivo" in social.HASHTAGS
    assert "andra" not in social.HASHTAGS.lower()
