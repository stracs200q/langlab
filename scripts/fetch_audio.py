#!/usr/bin/env python
"""
fetch_audio.py - give every one of the 578 entries real German pronunciation.

For each entry it downloads two short MP3 files:

    assets/audio/item_001_word.mp3        "der Vorname"
    assets/audio/item_001_sentence.mp3    "Mein Vorname ist Ali."

and records both paths on the entry in data/vocabulary_578.json, so the web app
plays a local German recording instead of depending on whatever voices the
browser happens to have installed (many systems ship without a de-DE voice).

Source: Google Translate's public TTS endpoint (keyless, returns MPEG audio).
Files are validated (MPEG frame header + minimum size) before being kept, and a
per-item manifest is written to data/audio_manifest.json.

Usage
    python scripts/fetch_audio.py                  # fill anything missing
    python scripts/fetch_audio.py --ids 1,2,17-24  # a subset
    python scripts/fetch_audio.py --only-failed    # retry only failures
    python scripts/fetch_audio.py --force          # re-download everything
    python scripts/fetch_audio.py --workers 4
    python scripts/fetch_audio.py --report
"""
from __future__ import annotations

import argparse
import concurrent.futures as futures
import json
import sys
import threading
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Per-language dataset, recording folder and manifest. The two verdict clips
# live next to the German ones but under their own English names.
LANG_CONFIG = {
    "de": {
        "dataset": ROOT / "data" / "vocabulary_578.json",
        "manifest": ROOT / "data" / "audio_manifest.json",
        "audio": ROOT / "assets" / "audio",
        "tl": "de",
    },
    "en": {
        "dataset": ROOT / "data" / "vocabulary_en.json",
        "manifest": ROOT / "data" / "audio_manifest_en.json",
        "audio": ROOT / "assets" / "audio" / "en",
        "tl": "en",
    },
}

DATASET = LANG_CONFIG["de"]["dataset"]
MANIFEST = LANG_CONFIG["de"]["manifest"]
AUDIO = LANG_CONFIG["de"]["audio"]
ENDPOINT = ""
VERDICTS = {"de": {}, "en": {}}
LANG = "de"

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)
MIN_BYTES = 900


def configure(lang: str) -> None:
    """Point every module-level path at one language."""
    global DATASET, MANIFEST, AUDIO, ENDPOINT, LANG
    cfg = LANG_CONFIG[lang]
    LANG = lang
    DATASET = cfg["dataset"]
    MANIFEST = cfg["manifest"]
    AUDIO = cfg["audio"]
    ENDPOINT = (
        "https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl="
        + cfg["tl"]
        + "&q="
    )


configure("de")
_print_lock = threading.Lock()


def _utf8_console() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass


def log(message: str) -> None:
    with _print_lock:
        print(message, flush=True)


def is_mpeg(data: bytes) -> bool:
    if len(data) < MIN_BYTES:
        return False
    head = data[:3]
    if head == b"ID3":
        return True
    # MPEG audio frame sync: 11 set bits
    return len(data) > 1 and data[0] == 0xFF and (data[1] & 0xE0) == 0xE0


def download(text: str, timeout: int = 25) -> bytes | None:
    url = ENDPOINT + urllib.parse.quote(text)
    request = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "audio/mpeg,*/*"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        data = response.read()
    return data if is_mpeg(data) else None


def fetch_clip(text: str, target: Path, force: bool) -> tuple[bool, str]:
    if target.exists() and not force:
        return True, "cached"
    last_error = ""
    for attempt in range(3):
        try:
            data = download(text)
            if not data:
                last_error = "invalid audio payload"
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                tmp = target.with_suffix(".tmp")
                tmp.write_bytes(data)
                tmp.replace(target)
                return True, "downloaded"
        except Exception as exc:  # noqa: BLE001
            last_error = f"{type(exc).__name__}: {exc}"
        time.sleep(0.6 * (attempt + 1))
    return False, last_error


def parse_ids(spec: str | None) -> set[int] | None:
    if not spec:
        return None
    out: set[int] = set()
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            out.update(range(int(a), int(b) + 1))
        else:
            out.add(int(part))
    return out


def load_manifest() -> dict:
    if MANIFEST.exists():
        try:
            data = json.loads(MANIFEST.read_text(encoding="utf-8"))
            data["items"] = {int(k): v for k, v in data.get("items", {}).items()}
            return data
        except Exception:  # noqa: BLE001
            pass
    return {"items": {}}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Download audio for every vocabulary entry")
    ap.add_argument("--lang", choices=sorted(LANG_CONFIG), default="de")
    ap.add_argument("--ids", type=str, default=None)
    ap.add_argument("--only-failed", action="store_true")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--workers", type=int, default=5)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--report", action="store_true")
    args = ap.parse_args(argv)
    _utf8_console()
    configure(args.lang)

    manifest = load_manifest()
    if args.report:
        counts: dict[str, int] = {}
        for record in manifest["items"].values():
            counts[record["status"]] = counts.get(record["status"], 0) + 1
        print(json.dumps({"entries": len(manifest["items"]), "byStatus": counts}, indent=2))
        return 0

    if not DATASET.exists():
        print(f"[{LANG}] dataset missing - run scripts/parse_vocab.py --lang {LANG}", file=sys.stderr)
        return 1

    dataset = json.loads(DATASET.read_text(encoding="utf-8"))
    entries = dataset["entries"]
    AUDIO.mkdir(parents=True, exist_ok=True)

    only = parse_ids(args.ids)
    todo = []
    for entry in entries:
        if only is not None and entry["index"] not in only:
            continue
        record = manifest["items"].get(entry["index"], {})
        if args.only_failed and record.get("status") == "ok":
            continue
        todo.append(entry)
    if args.limit:
        todo = todo[: args.limit]

    log(f"[audio:{LANG}] {len(todo)} entries x 2 clips · workers={args.workers}")
    started = time.time()
    results: dict[int, dict] = {}
    done = 0

    def work(entry: dict) -> None:
        nonlocal done
        index = entry["index"]
        word_file = AUDIO / f"item_{index:03d}_word.mp3"
        sentence_file = AUDIO / f"item_{index:03d}_sentence.mp3"
        ok_word, note_word = fetch_clip(entry["word"], word_file, args.force)
        ok_sentence, note_sentence = fetch_clip(entry["sentence"], sentence_file, args.force)
        ok = ok_word and ok_sentence
        results[index] = {
            "index": index,
            "status": "ok" if ok else "failed",
            "word": note_word,
            "sentence": note_sentence,
            "error": "" if ok else f"word:{note_word} sentence:{note_sentence}",
            "fetchedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        }
        done += 1
        if done % 25 == 0 or done == len(todo):
            ok_count = sum(1 for r in results.values() if r["status"] == "ok")
            log(f"[audio:{LANG}] {done}/{len(todo)} entries · {ok_count} complete · {time.time() - started:.0f}s")

    with futures.ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        for entry in todo:
            pool.submit(work, entry)

    for index, record in results.items():
        manifest["items"][index] = record
    manifest["generatedAt"] = datetime.now(timezone.utc).isoformat(timespec="seconds")

    missing = 0
    for entry in entries:
        index = entry["index"]
        word_path = AUDIO / f"item_{index:03d}_word.mp3"
        sentence_path = AUDIO / f"item_{index:03d}_sentence.mp3"
        has_word = word_path.exists()
        has_sentence = sentence_path.exists()
        entry["audioWord"] = word_path.relative_to(ROOT).as_posix() if has_word else None
        entry["audioSentence"] = sentence_path.relative_to(ROOT).as_posix() if has_sentence else None
        if not (has_word and has_sentence):
            missing += 1

    dataset["entries"] = entries
    dataset["audioStats"] = {
        "words": sum(1 for e in entries if e.get("audioWord")),
        "sentences": sum(1 for e in entries if e.get("audioSentence")),
        "entriesWithBoth": len(entries) - missing,
        "missing": missing,
    }

    DATASET.write_text(json.dumps(dataset, ensure_ascii=False, indent=1), encoding="utf-8")
    MANIFEST.write_text(
        json.dumps(
            {
                "generatedAt": manifest["generatedAt"],
                "items": {str(k): v for k, v in sorted(manifest["items"].items())},
            },
            ensure_ascii=False,
            indent=1,
        ),
        encoding="utf-8",
    )

    # Shared verdict clips. English uses its own files so the German clips are
    # never overwritten; German keeps the original Richtig!/Falsch! recordings.
    verdict_files = {
        "de": {
            "feedback_richtig.mp3": "Richtig!",
            "feedback_falsch.mp3": "Falsch!",
        },
        "en": {
            "feedback_correct.mp3": "Correct!",
            "feedback_wrong.mp3": "Wrong!",
        },
    }[LANG]
    for name, text in verdict_files.items():
        ok, note = fetch_clip(text, AUDIO / name, args.force)
        log(f"[audio:{LANG}] verdict {name}: {note}")
        if not ok:
            missing += 1

    counts: dict[str, int] = {}
    for record in results.values():
        counts[record["status"]] = counts.get(record["status"], 0) + 1
    log(f"[audio:{LANG}] this run: {json.dumps(counts)}")
    log(f"[audio:{LANG}] dataset audio stats: {dataset['audioStats']}")
    return 0 if missing == 0 else 2


if __name__ == "__main__":
    raise SystemExit(main())
