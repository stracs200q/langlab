#!/usr/bin/env python
"""
run.py - single-command startup for Ur LangLab (English + German).

    python run.py                 # build data if needed, generate any missing
                                  # placeholder images, serve on 127.0.0.1:8000
    python run.py --port 9000
    python run.py --no-browser
    python run.py --reload        # development auto-reload

Each language has two levels (A1 and A2). Datasets are built from the word
lists by scripts/import_languages.py. Images come only from filename matches in
the user's languages/Deutsch|English/A1|A2 folders; words without a matching
file keep an empty image slot.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import threading
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
VENV = ROOT / ".venv"
REQUIRED = ["fastapi", "uvicorn", "PIL", "requests"]

LANGUAGES = [
    {"code": "de", "level": "a1", "dataset": "data/vocabulary_de_a1.json", "expected": 581},
    {"code": "de", "level": "a2", "dataset": "data/vocabulary_de_a2.json", "expected": 936},
    {"code": "en", "level": "a1", "dataset": "data/vocabulary_en_a1.json", "expected": 542},
    {"code": "en", "level": "a2", "dataset": "data/vocabulary_en_a2.json", "expected": 1468},
]


def _utf8_console() -> None:
    """Windows consoles default to cp1252 and choke on non-ASCII glyphs."""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass


def venv_python() -> Path:
    return VENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def running_inside_venv() -> bool:
    try:
        return Path(sys.executable).resolve() == venv_python().resolve()
    except OSError:
        return False


def ensure_environment() -> None:
    """Create .venv and install requirements when this interpreter lacks them."""
    missing = []
    for mod in REQUIRED:
        try:
            __import__(mod)
        except ImportError:
            missing.append(mod)
    if not missing:
        return
    if not running_inside_venv() and not venv_python().exists():
        print("[run] creating .venv ...")
        subprocess.check_call([sys.executable, "-m", "venv", str(VENV)])
    if not running_inside_venv() and venv_python().exists():
        print("[run] re-launching inside .venv")
        raise SystemExit(subprocess.call([str(venv_python()), str(ROOT / "run.py"), *sys.argv[1:]]))
    print(f"[run] installing missing packages: {', '.join(missing)}")
    subprocess.check_call(
        [sys.executable, "-m", "pip", "install", "-q", "-r", str(ROOT / "requirements.txt")]
    )


def ensure_dataset(lang: str, level: str, relative: str, expected: int) -> None:
    data = ROOT / relative
    if not data.exists():
        print(f"[run] building {lang} {level.upper()} dataset ...")
        subprocess.check_call([sys.executable, str(ROOT / "scripts" / "import_languages.py")])
    payload = json.loads(data.read_text(encoding="utf-8"))
    if len(payload.get("entries", [])) != expected:
        raise SystemExit(
            f"[run] {relative} is not {expected} entries - rerun scripts/import_languages.py"
        )


def ensure_images(lang: str, level: str, relative: str) -> None:
    """Only report image slots; missing images stay empty by design."""
    payload = json.loads((ROOT / relative).read_text(encoding="utf-8"))
    missing = [
        e["index"] for e in payload["entries"]
        if not e.get("image") or not (ROOT / e["image"]).exists()
    ]
    if missing:
        print(f"[run] {lang} {level.upper()}: {len(missing)} words keep an empty image slot")


def main() -> int:
    ap = argparse.ArgumentParser(description="Run Ur LangLab (English + German)")
    ap.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8000")))
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--reload", action="store_true")
    args = ap.parse_args()
    _utf8_console()

    ensure_environment()
    for lang in LANGUAGES:
        ensure_dataset(lang["code"], lang["level"], lang["dataset"], lang["expected"])
        ensure_images(lang["code"], lang["level"], lang["dataset"])

    sys.path.insert(0, str(ROOT))
    import uvicorn  # noqa: E402  (imported after dependency bootstrap)

    url = f"http://{args.host}:{args.port}/"
    print(f"[run] Ur LangLab · German A1/A2 + English A1/A2 → {url}")

    if not args.no_browser:
        threading.Timer(1.6, lambda: webbrowser.open(url)).start()

    uvicorn.run(
        "backend.app:app",
        host=args.host,
        port=args.port,
        reload=args.reload,
        log_level="info",
        app_dir=str(ROOT),
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
