#!/usr/bin/env python
"""
parse_vocab.py - Parse the raw vocabulary text files into a strict, validated
JSON dataset used by the web application.

Input  (German) : data/sources/a1_*.txt
Input  (English): data/sources/en_*.txt
Each entry is two non-empty lines + a blank line:

    1. der Vorname | Mein Vorname ist Ali.
    https://www.google.com/search?tbm=isch&q=ID+card+first+name

Output : data/vocabulary_578.json  (--lang de, 578 entries)
         data/vocabulary_en.json   (--lang en, 549 entries)

Rules enforced (non-negotiable):
  * every entry keeps its original index and order, 1 -> N
  * word, sentence and URL are preserved verbatim (only split on the first " | ")
  * no entry may be dropped, merged, split, duplicated or reordered
  * a non-zero exit code is returned if any validation fails

Usage:
    python scripts/parse_vocab.py                # German
    python scripts/parse_vocab.py --lang en      # English
    python scripts/parse_vocab.py --check        # validate only, do not write
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, unquote_plus, urlparse


def _utf8_console() -> None:
    """Windows consoles default to cp1252 and choke on non-ASCII glyphs."""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass


ROOT = Path(__file__).resolve().parent.parent
SOURCES_DIR = ROOT / "data" / "sources"
DEFAULT_ROUND_SIZE = 10

# Per-language, machine-checked truth. EXPECTED_TOTAL is the exact number of
# entries in the provided source files, counted, never assumed.
LANG_CONFIG = {
    "de": {
        "glob": "a1_*.txt",
        "out": "data/vocabulary_578.json",
        "expected": 578,
        "language": "de",
        "languageName": "German",
        "nativeName": "Deutsch",
        "flag": "DE",
    },
    "en": {
        "glob": "en_*.txt",
        "out": "data/vocabulary_en.json",
        "expected": 549,
        "language": "en",
        "languageName": "English",
        "nativeName": "English",
        "flag": "GB-US",
    },
}

ENTRY_RE = re.compile(r"^(\d{1,4})\.\s+(.*)$")
IMAGE_HOST = "www.google.com"


class ParseError(Exception):
    pass


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    h.update(path.read_bytes())
    return h.hexdigest()


def extract_query(url: str) -> str:
    """Pull the human readable image query out of a Google Images search URL."""
    try:
        qs = parse_qs(urlparse(url).query)
        if "q" in qs and qs["q"]:
            return qs["q"][0]
    except ValueError:
        pass
    if "?" in url:
        tail = url.split("?", 1)[1]
        for pair in tail.split("&"):
            if pair.startswith("q="):
                return unquote_plus(pair[2:])
    return ""


def source_files(lang: str) -> list[Path]:
    return sorted(SOURCES_DIR.glob(LANG_CONFIG[lang]["glob"]))


def parse_sources(sources: list[Path]) -> list[dict]:
    entries: list[dict] = []
    for path in sources:
        lines = path.read_text(encoding="utf-8").splitlines()
        i = 0
        while i < len(lines):
            raw = lines[i]
            if not raw.strip():
                i += 1
                continue

            match = ENTRY_RE.match(raw)
            if not match:
                raise ParseError(f"{path.name}:{i + 1}: unexpected line: {raw!r}")

            number = int(match.group(1))
            body = match.group(2)
            if " | " in body:
                word, sentence = body.split(" | ", 1)
                has_sentence = True
            else:
                word, sentence, has_sentence = body, "", False

            # the image search URL is the next non-empty line
            j = i + 1
            while j < len(lines) and not lines[j].strip():
                j += 1
            url = ""
            if j < len(lines) and lines[j].startswith("http"):
                url = lines[j].strip()
                j += 1

            if not has_sentence:
                raise ParseError(f"{path.name}: entry {number} has no ' | ' sentence separator")
            if not sentence.strip():
                raise ParseError(f"{path.name}: entry {number} has an empty sentence")
            if not url:
                raise ParseError(f"{path.name}: entry {number} has no image search URL")
            if IMAGE_HOST not in url:
                raise ParseError(f"{path.name}: entry {number} URL is not a Google Images search URL")
            if not extract_query(url):
                raise ParseError(f"{path.name}: entry {number} image URL has no q= query")

            entries.append(
                {
                    "index": number,
                    "number": f"{number}.",
                    "word": word,
                    "sentence": sentence,
                    "imageSearchUrl": url,
                    "imageQuery": extract_query(url),
                }
            )
            i = j
    return entries


def validate(entries: list[dict], lang: str = "de") -> dict:
    expected = LANG_CONFIG[lang]["expected"]
    if len(entries) != expected:
        raise ParseError(f"expected exactly {expected} entries, parsed {len(entries)}")

    numbers = [e["index"] for e in entries]
    if numbers != list(range(1, expected + 1)):
        missing = [n for n in range(1, expected + 1) if n not in set(numbers)]
        dupes = sorted({n for n in numbers if numbers.count(n) > 1})
        raise ParseError(
            "entry order/sequence is broken. "
            f"missing={missing[:20]} duplicates={dupes[:20]} first20={numbers[:20]}"
        )

    seen_words: dict[str, int] = {}
    repeated_words: list[dict] = []
    for e in entries:
        if not e["word"].strip():
            raise ParseError(f"entry {e['index']} has an empty word")
        if e["word"] in seen_words:
            # Sources repeat a handful of headwords on purpose. They stay as
            # separate entries (different index, sentence and image) - never merged.
            repeated_words.append(
                {"word": e["word"], "firstIndex": seen_words[e["word"]], "repeatIndex": e["index"]}
            )
        else:
            seen_words[e["word"]] = e["index"]

    words = [e["word"] for e in entries]
    sentences = [e["sentence"] for e in entries]
    urls = [e["imageSearchUrl"] for e in entries]
    return {
        "totalEntries": len(entries),
        "first": entries[0]["index"],
        "last": entries[-1]["index"],
        "sampleWords": words[:3] + words[-3:],
        "uniqueWords": len(set(words)),
        "uniqueSentences": len(set(sentences)),
        "uniqueUrls": len(set(urls)),
        "repeatedHeadwords": repeated_words,
        "withInstructionalSentences": sum(
            1 for s in sentences if s.startswith(("\u201e", '"')) or " / " in s
        ),
    }


def build_dataset(entries: list[dict], sources: list[Path], report: dict | None = None,
                  lang: str = "de") -> dict:
    meta = LANG_CONFIG[lang]
    rounds = []
    for start in range(0, len(entries), DEFAULT_ROUND_SIZE):
        chunk = entries[start : start + DEFAULT_ROUND_SIZE]
        rounds.append(
            {
                "round": len(rounds) + 1,
                "from": chunk[0]["index"],
                "to": chunk[-1]["index"],
                "count": len(chunk),
            }
        )

    out_file = ROOT / meta["out"]
    previous: dict = {}
    existing_images: dict[int, dict] = {}
    if out_file.exists():
        try:
            previous = json.loads(out_file.read_text(encoding="utf-8"))
            for e in previous.get("entries", []):
                if e.get("image"):
                    existing_images[int(e["index"])] = {
                        "image": e["image"],
                        "imageSource": e.get("imageSource"),
                        "imageCredit": e.get("imageCredit"),
                        "imageLicense": e.get("imageLicense"),
                        "imageCreditUrl": e.get("imageCreditUrl"),
                    }
        except (json.JSONDecodeError, KeyError, TypeError, ValueError):
            existing_images = {}

    for e in entries:
        e.setdefault("image", None)
        e.setdefault("imageSource", None)
        e.setdefault("imageCredit", None)
        e.setdefault("imageLicense", None)
        e.setdefault("imageCreditUrl", None)
        found = existing_images.get(e["index"])
        if found:
            e.update(found)

    dataset = {
        "version": "1.0.0",
        "language": meta["language"],
        "languageName": meta["languageName"],
        "nativeName": meta["nativeName"],
        "flag": meta["flag"],
        "totalEntries": len(entries),
        "defaultRoundSize": DEFAULT_ROUND_SIZE,
        "totalRounds": len(rounds),
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": {
            "files": [
                {"name": p.name, "bytes": p.stat().st_size, "sha256": sha256_of(p)} for p in sources
            ]
        },
        "repeatedHeadwords": (report or {}).get("repeatedHeadwords", []),
        "rounds": rounds,
        "entries": entries,
    }
    # Keep asset statistics computed by the asset pipelines across re-parses.
    for key in ("imageStats", "audioStats"):
        if key in previous:
            dataset[key] = previous[key]
    return dataset


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Parse the raw vocabulary text files into a JSON dataset")
    ap.add_argument("--lang", choices=sorted(LANG_CONFIG), default="de")
    ap.add_argument("--check", action="store_true", help="validate only, do not write the JSON file")
    args = ap.parse_args(argv)
    _utf8_console()

    lang = args.lang
    out_file = ROOT / LANG_CONFIG[lang]["out"]
    sources = source_files(lang)
    if not sources:
        print(f"[parse:{lang}] no source .txt files found in {SOURCES_DIR}", file=sys.stderr)
        return 1

    try:
        entries = parse_sources(sources)
        report = validate(entries, lang)
    except ParseError as exc:
        print(f"[parse:{lang}] FAILED: {exc}", file=sys.stderr)
        return 1

    dataset = build_dataset(entries, sources, report, lang)
    print(f"[parse:{lang}] sources:", ", ".join(p.name for p in sources))
    print(f"[parse:{lang}] entries: {report['totalEntries']} (index {report['first']}..{report['last']})")
    print(f"[parse:{lang}] unique words/sentences/urls: "
          f"{report['uniqueWords']}/{report['uniqueSentences']}/{report['uniqueUrls']}")
    print(f"[parse:{lang}] rounds of {DEFAULT_ROUND_SIZE}: {dataset['totalRounds']}")
    if report["repeatedHeadwords"]:
        print(f"[parse:{lang}] note: {len(report['repeatedHeadwords'])} headword(s) appear more than once "
              f"in the source and are kept as separate entries:")
        for r in report["repeatedHeadwords"]:
            print(f"        #{r['firstIndex']} / #{r['repeatIndex']}  {r['word']}")

    if args.check:
        print(f"[parse:{lang}] check only - nothing written")
        return 0

    out_file.parent.mkdir(parents=True, exist_ok=True)
    out_file.write_text(json.dumps(dataset, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"[parse:{lang}] wrote {out_file.relative_to(ROOT)} ({out_file.stat().st_size:,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
