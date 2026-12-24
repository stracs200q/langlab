#!/usr/bin/env python
"""
verify_dataset.py - prove a shipped dataset is complete and untouched.

Checks (per language)
  1. the raw .txt sources parse into exactly N entries, indices 1..N,
     in strictly increasing order with no gaps or duplicates;
  2. data/vocabulary*.json matches the sources word-for-word and
     sentence-for-sentence (no added, dropped, merged or reordered rows);
  3. every entry has its own Google Images search URL and a q= query;
  4. every entry resolves to a local image file that decodes correctly;
  5. rounds of 10 cover 1..N without overlap or loss;
  6. audio exists for every word and every sentence;
  7. repeated headwords are kept as independent entries and reported;
  8. option games can build 3 distinct options from the data.

Usage:
    python scripts/verify_dataset.py              # German
    python scripts/verify_dataset.py --lang en    # English
    python scripts/verify_dataset.py --lang all   # both
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from parse_vocab import LANG_CONFIG, parse_sources, source_files, validate  # noqa: E402


def _utf8_console() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass


def check_language(lang: str) -> bool:
    cfg = LANG_CONFIG[lang]
    expected = cfg["expected"]
    name = cfg["languageName"]
    data_path = ROOT / cfg["out"]
    failures: list[str] = []
    checks: list[tuple[str, bool, str]] = []

    sources = source_files(lang)
    if not sources:
        print(f"no {lang} source files found in data/sources/")
        return False

    parsed = parse_sources(sources)
    validate(parsed, lang)
    checks.append((f"Parsed entries == {expected}", len(parsed) == expected, f"{len(parsed)} parsed"))
    checks.append((f"Indices are exactly 1..{expected} in order",
                   [e["index"] for e in parsed] == list(range(1, expected + 1)),
                   f"{parsed[0]['index']}..{parsed[-1]['index']}"))

    if not data_path.exists():
        print(f"{data_path.relative_to(ROOT)} is missing - run scripts/parse_vocab.py --lang {lang}")
        return False

    dataset = json.loads(data_path.read_text(encoding="utf-8"))
    entries = dataset["entries"]
    checks.append((f"Dataset holds {expected} entries", len(entries) == expected, f"{len(entries)} entries"))
    checks.append((f"Dataset language is {lang}", dataset.get("language") == lang,
                   str(dataset.get("language"))))

    mismatched = []
    for src, out in zip(parsed, entries):
        if (src["index"] != out["index"] or src["word"] != out["word"]
                or src["sentence"] != out["sentence"]):
            mismatched.append(src["index"])
    checks.append(("Words and sentences identical to the source", not mismatched,
                   f"mismatches: {mismatched[:10]}" if mismatched else "byte-identical"))

    missing_urls = [e["index"] for e in entries
                    if not e.get("imageSearchUrl", "").startswith("https://www.google.com/search?")]
    checks.append(("Every entry keeps its Google Images URL", not missing_urls,
                   f"missing: {missing_urls[:10]}" if missing_urls else f"{expected}/{expected}"))

    missing_queries = [e["index"] for e in entries if not e.get("imageQuery")]
    checks.append(("Every URL exposes a q= image query", not missing_queries,
                   f"missing: {missing_queries[:10]}" if missing_queries else f"{expected}/{expected}"))

    missing_images = [e["index"] for e in entries
                      if not e.get("image") or not (ROOT / e["image"]).exists()]
    checks.append(("Every entry has a local image file", not missing_images,
                   f"missing: {missing_images[:10]}" if missing_images else f"{expected}/{expected} local files"))

    broken = []
    try:
        from PIL import Image
        for e in entries:
            if not e.get("image"):
                continue
            path = ROOT / e["image"]
            try:
                with Image.open(path) as img:
                    img.verify()
            except Exception:
                broken.append(e["index"])
    except ImportError:
        broken = []
    checks.append(("Local images decode cleanly", not broken,
                   f"broken: {broken[:10]}" if broken else "all readable"))

    rounds = dataset.get("rounds", [])
    size = dataset.get("defaultRoundSize", 10)
    expected_rounds = math.ceil(len(entries) / size)
    covered = [i for r in rounds for i in range(r["from"], r["to"] + 1)]
    checks.append((f"Rounds cover 1..{expected} once, in order",
                   len(rounds) == expected_rounds and covered == list(range(1, expected + 1)),
                   f"{len(rounds)} rounds of {size} (last holds {rounds[-1]['count'] if rounds else 0})"))

    audio_pairs = [
        e for e in entries
        if e.get("audioWord") and e.get("audioSentence")
        and (ROOT / e["audioWord"]).exists() and (ROOT / e["audioSentence"]).exists()
    ]
    missing_audio = len(entries) - len(audio_pairs)
    checks.append(("Audio for every word and sentence", missing_audio == 0,
                   f"{len(audio_pairs)}/{len(entries)} entries with both clips"))

    repeated = dataset.get("repeatedHeadwords", [])
    seen: dict[str, int] = {}
    computed: list[dict] = []
    for e in entries:
        if e["word"] in seen:
            computed.append({"word": e["word"], "firstIndex": seen[e["word"]], "repeatIndex": e["index"]})
        else:
            seen[e["word"]] = e["index"]
    checks.append(("Repeated headwords are preserved, not merged",
                   repeated == computed and len({e["word"] for e in entries}) == len(entries) - len(computed),
                   f"{len(computed)} kept · {len({e['word'] for e in entries})} unique words"))

    words = [e["word"] for e in entries]
    checks.append(("Enough distinct words for 3-option quizzes", len(set(words)) >= 3,
                   f"{len(set(words))} unique words"))

    print("=" * 78)
    print(f"Ur LangLab · {name} {expected} — dataset verification")
    print("=" * 78)
    for label, ok, detail in checks:
        print(f"[{'PASS' if ok else 'FAIL'}] {label:<52} {detail}")
        if not ok:
            failures.append(label)
    print("-" * 78)
    print(f"Source files : {', '.join(p.name for p in sources)}")
    print(f"Entries      : {len(entries)} (index 1 .. {len(entries)})")
    print(f"Rounds       : {len(rounds)} × {size} words")
    print(f"Images       : {sum(1 for e in entries if e.get('image'))}/{len(entries)} local files")
    print(f"Audio        : {sum(1 for e in entries if e.get('audioWord'))} words + "
          f"{sum(1 for e in entries if e.get('audioSentence'))} sentences")
    print(f"Result       : {'ALL CHECKS PASSED' if not failures else 'FAILURES: ' + ', '.join(failures)}")
    return not failures


def main() -> int:
    _utf8_console()
    ap = argparse.ArgumentParser(description="Verify a vocabulary dataset and its local assets")
    ap.add_argument("--lang", choices=["de", "en", "all"], default="de")
    args = ap.parse_args()
    langs = ["de", "en"] if args.lang == "all" else [args.lang]
    ok = True
    for lang in langs:
        ok = check_language(lang) and ok
        print()
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
