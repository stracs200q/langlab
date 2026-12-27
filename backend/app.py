"""FastAPI backend for Ur LangLab (English + German).

Serves the JSON/JS/CSS frontend, the local image assets and the learning API:
each language's dataset in strict order, rounds, attempts, marked/mistake
lists, progress statistics and image attribution.

Every API route accepts ``?lang=en|de`` (default ``de``) and reads its own
dataset and its own SQLite database, so the two languages never share data.
"""
from __future__ import annotations

import hashlib
import json
import math
import random
import threading
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import db
from .topics import describe_round

ROOT = Path(__file__).resolve().parent.parent
FRONTEND = ROOT / "frontend"
ASSETS = ROOT / "assets"

Lang = Literal["en", "de"]
Level = Literal["a1", "a2"]
DEFAULT_LEVEL: Level = "a1"

# Rounds ship in two sizes only. 5-word rounds were retired, so any stale size
# (saved preference, old link or API call) falls back to the default.
ROUND_SIZES = (10, 20)
DEFAULT_ROUND_SIZE = 10

# A2 pronunciation fallback: real English/German clips served from a local cache
# when the browser has no matching native speechSynthesis voice.
TTS_CACHE = ROOT / "data" / "tts_cache"
TTS_MIN_BYTES = 300
TTS_TIMEOUT = 15
TTS_LANG_NAME = {"en": "English", "de": "German"}
TTS_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)
_tts_locks: dict[str, threading.Lock] = {}
_tts_locks_guard = threading.Lock()


def round_size_or_default(value: int | None) -> int:
    try:
        size = int(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return DEFAULT_ROUND_SIZE
    return size if size in ROUND_SIZES else DEFAULT_ROUND_SIZE

LANG_CONFIG = {
    "de": {
        "name": "German",
        "native": "Deutsch",
        "flag": "DE",
        "audio": "assets/audio",
        "levels": {
            "a1": {
                "file": ROOT / "data" / "vocabulary_de_a1.json",
                "expected": 581,
                "images": "assets/images/de/a1",
            },
            "a2": {
                "file": ROOT / "data" / "vocabulary_de_a2.json",
                "expected": 936,
                "images": "assets/images/de/a2",
            },
        },
    },
    "en": {
        "name": "English",
        "native": "English",
        "flag": "GB-US",
        "audio": "assets/audio/en",
        "levels": {
            "a1": {
                "file": ROOT / "data" / "vocabulary_en_a1.json",
                "expected": 542,
                "images": "assets/images/en/a1",
            },
            "a2": {
                "file": ROOT / "data" / "vocabulary_en_a2.json",
                "expected": 1468,
                "images": "assets/images/en/a2",
            },
        },
    },
}


def scope(lang: str, level: str) -> str:
    """Database key for one language + level pair, e.g. 'de_a2'."""
    return f"{lang}_{level}"

# The language picker shows only the two languages this build ships, both live.
LANGUAGES = [
    {"code": "en", "name": "English", "flag": "us", "available": True},
    {"code": "de", "name": "German", "flag": "de", "available": True},
]


def modes_for(lang: str, total: int, level: str = DEFAULT_LEVEL) -> list[dict[str, Any]]:
    """The 10 game definitions served to the hub, with this language's routes."""
    src = "English" if lang == "en" else "German"
    q = f"?level={level}"
    fill_copy = (
        "Complete the English example sentence."
        if lang == "en"
        else "Complete the German example sentence."
    )
    search_copy = f"Hunt {src} words inside a letter grid."
    return [
        {
            "id": "easiest",
            "title": "Type Your Words",
            "subtitle": "See • Hear • Type",
            "description": "One picture. One word. Your pace.",
            "group": "start",
            "badge": None,
            "route": f"/{lang}/rounds{q}",
        },
        {
            "id": "improve",
            "title": "Improve Your Vocabulary",
            "subtitle": "Listen and pick",
            "description": "Hear a word and choose it from four options.",
            "group": "new",
            "badge": "Bo recommends",
            "route": f"/{lang}/improve{q}",
        },
        {
            "id": "sentences",
            "title": "Context Sentences",
            "subtitle": "Sentence match",
            "description": "Pick the sentence that belongs to the picture.",
            "group": "new",
            "badge": None,
            "route": f"/{lang}/sentences{q}",
        },
        {
            "id": "meaning",
            "title": "Word Meaning",
            "subtitle": "Three pictures",
            "description": "Choose the image that matches the word.",
            "group": "new",
            "badge": None,
            "route": f"/{lang}/meaning{q}",
        },
        {
            "id": "littlewords",
            "title": "Little Words",
            "subtitle": "Short & function words",
            "description": "The small words that glue sentences together.",
            "group": "new",
            "badge": "NEW",
            "route": f"/{lang}/little-words{q}",
        },
        {
            "id": "rain",
            "title": "Word Rain",
            "subtitle": "Click the falling word",
            "description": "Catch the right word before it lands.",
            "group": "new",
            "badge": "NEW",
            "route": f"/{lang}/rain{q}",
        },
        {
            "id": "fill",
            "title": "Sentence Builder",
            "subtitle": "Fill in the blank",
            "description": fill_copy,
            "group": "more",
            "badge": None,
            "route": f"/{lang}/fill{q}",
        },
        {
            "id": "shadowing",
            "title": "Shadowing",
            "subtitle": "Listen and repeat",
            "description": "Hear the sentence, say it out loud, then move on.",
            "group": "more",
            "badge": None,
            "route": f"/{lang}/shadow{q}",
        },
        {
            "id": "match",
            "title": "Match the Pairs",
            "subtitle": "Memory game",
            "description": "Turn two cards and pair image with word.",
            "group": "more",
            "badge": None,
            "route": f"/{lang}/match{q}",
        },
        {
            "id": "search",
            "title": "Word Search",
            "subtitle": "Find hidden words",
            "description": search_copy,
            "group": "more",
            "badge": None,
            "route": f"/{lang}/search{q}",
        },
    ]


app = FastAPI(title="Ur LangLab · English + German", version="1.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:8000", "http://localhost:8000"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class Dataset:
    def __init__(self, lang: str, level: str = DEFAULT_LEVEL) -> None:
        self.lang = lang
        self.level = level
        self.scope = scope(lang, level)
        self.cfg = LANG_CONFIG[lang]["levels"][level]
        self.reload()

    def reload(self) -> None:
        path: Path = self.cfg["file"]
        if not path.exists():
            raise RuntimeError(
                f"{path.relative_to(ROOT)} is missing - run: python scripts/import_languages.py"
            )
        raw = json.loads(path.read_text(encoding="utf-8"))
        self.meta = {k: v for k, v in raw.items() if k != "entries"}
        self.entries: list[dict[str, Any]] = raw["entries"]
        self.by_index = {e["index"]: e for e in self.entries}
        expected = self.cfg["expected"]
        if len(self.entries) != expected:
            raise RuntimeError(
                f"{self.lang} {self.level} dataset must hold exactly {expected} entries, found {len(self.entries)}"
            )

    @property
    def total(self) -> int:
        return len(self.entries)

    def public(self, entry: dict[str, Any]) -> dict[str, Any]:
        def url(value: str | None) -> str | None:
            return ("/" + value) if value else None

        return {
            "index": entry["index"],
            "number": entry["number"],
            "word": entry["word"],
            "sentence": entry["sentence"],
            "imageQuery": entry["imageQuery"],
            "imageSearchUrl": entry["imageSearchUrl"],
            "image": url(entry.get("image")),
            "imageSource": entry.get("imageSource"),
            "imageCredit": entry.get("imageCredit"),
            "imageLicense": entry.get("imageLicense"),
            "imageCreditUrl": entry.get("imageCreditUrl"),
            "audioWord": url(entry.get("audioWord")),
            "audioSentence": url(entry.get("audioSentence")),
        }

    def slice(self, start: int, count: int) -> list[dict[str, Any]]:
        return [self.public(e) for e in self.entries[start : start + count]]


_datasets: dict[tuple[str, str], Dataset] = {}


def ds(lang: str = "de", level: str = DEFAULT_LEVEL) -> Dataset:
    if lang not in LANG_CONFIG:
        raise HTTPException(400, f"unknown language {lang!r}")
    if level not in LANG_CONFIG[lang]["levels"]:
        raise HTTPException(400, f"unknown level {level!r}")
    key = (lang, level)
    if key not in _datasets:
        _datasets[key] = Dataset(lang, level)
        db.init_db(_datasets[key].scope)
    return _datasets[key]


@app.on_event("startup")
def _startup() -> None:
    for code, config in LANG_CONFIG.items():
        for level, level_cfg in config["levels"].items():
            if level_cfg["file"].exists():
                ds(code, level)


def rounds_for(lang: str, level: str, size: int) -> list[dict[str, Any]]:
    data = ds(lang, level)
    out = []
    n = math.ceil(data.total / size)
    for i in range(n):
        first = i * size
        chunk = data.entries[first : first + size]
        topic = describe_round(
            chunk,
            lang,
            avoid_emojis=[r["emoji"] for r in out[-3:]],
            avoid_topics=[r["topic"] for r in out[-3:]],
        )
        out.append(
            {
                "round": i + 1,
                "from": chunk[0]["index"],
                "to": chunk[-1]["index"],
                "count": len(chunk),
                "indices": [e["index"] for e in chunk],
                "topic": topic["topic"],
                "label": topic["label"],
                "emoji": topic["emoji"],
            }
        )
    return out


def check_index(lang: str, level: str, index: int) -> dict[str, Any]:
    data = ds(lang, level)
    entry = data.by_index.get(index)
    if not entry:
        raise HTTPException(404, f"entry {index} not found (valid 1..{data.total})")
    return entry


# --------------------------------------------------------------------------- #
# API
# --------------------------------------------------------------------------- #
@app.get("/api/config")
def api_config(lang: Lang = "de", level: Level = DEFAULT_LEVEL) -> dict[str, Any]:
    data = ds(lang, level)
    cfg = LANG_CONFIG[lang]
    row = db.connect(scope(lang, level)).execute("SELECT value FROM settings WHERE key='round_size'").fetchone()
    saved_size = round_size_or_default(
        int(row["value"]) if row else data.meta.get("defaultRoundSize", DEFAULT_ROUND_SIZE)
    )
    level_rows = []
    for code in ("a1", "a2"):
        level_data = ds(lang, code)
        level_rows.append({
            "code": code,
            "label": code.upper(),
            "entries": level_data.total,
            "rounds": math.ceil(
                level_data.total / level_data.meta.get("defaultRoundSize", 10)
            ),
        })
    return {
        "language": data.meta["language"],
        "languageName": data.meta["languageName"],
        "nativeName": data.meta.get("nativeName", cfg["native"]),
        "level": level,
        "levelLabel": level.upper(),
        "levels": level_rows,
        "totalEntries": data.total,
        "roundSize": saved_size,
        "totalRounds": math.ceil(data.total / saved_size),
        "progressFile": db.db_path(scope(lang, level)).name,
        "languages": [
            {
                **item,
                "entries": ds(item["code"], level).total,
                "rounds": math.ceil(
                    ds(item["code"], level).total / ds(item["code"], level).meta.get("defaultRoundSize", 10)
                ),
            }
            for item in LANGUAGES
        ],
        "modes": modes_for(lang, data.total, level),
        "repeatedHeadwords": data.meta.get("repeatedHeadwords", []),
        "generatedAt": data.meta.get("generatedAt"),
        "imageStats": data.meta.get("imageStats", {}),
        "audioStats": data.meta.get("audioStats", {}),
        "version": data.meta.get("version", "1.0.0"),
    }


@app.get("/api/entries")
def api_entries(
    lang: Lang = "de",
    level: Level = DEFAULT_LEVEL,
    round_no: int | None = Query(default=None, alias="round", ge=1),
    size: int = Query(default=10, ge=3, le=50),
    limit: int = Query(default=0, ge=0),
    offset: int = Query(default=0, ge=0),
) -> dict[str, Any]:
    data = ds(lang, level)
    if round_no is not None:
        start = (round_no - 1) * size
        if start >= data.total:
            raise HTTPException(404, "round does not exist")
        items = data.slice(start, size)
        return {"round": round_no, "size": size, "count": len(items), "entries": items}
    limit = min(limit, data.total) if limit else 0
    offset = min(offset, data.total)
    if limit:
        items = data.slice(offset, limit)
    else:
        items = data.slice(offset, data.total - offset)
    return {"count": len(items), "entries": items}


@app.get("/api/entries/{index}")
def api_entry(index: int, lang: Lang = "de", level: Level = DEFAULT_LEVEL) -> dict[str, Any]:
    return ds(lang, level).public(check_index(lang, level, index))


@app.get("/api/rounds")
def api_rounds(lang: Lang = "de", level: Level = DEFAULT_LEVEL,
               size: int = Query(default=DEFAULT_ROUND_SIZE, ge=1, le=50)) -> dict[str, Any]:
    size = round_size_or_default(size)
    data = ds(lang, level)
    state = db.round_results(scope(lang, level))
    out = []
    for r in rounds_for(lang, level, size):
        res = state.get(r["round"])
        # A round is completed only when this exact slice was finished and
        # recorded; a saved result from another round size means nothing here.
        done = (
            res is not None
            and res["round_size"] == size
            and res["total"] >= r["count"]
        )
        out.append(
            {
                **{k: v for k, v in r.items() if k != "indices"},
                "indices": r["indices"],
                "completed": done,
                "score": res["score"] if done else 0,
                "withoutHelp": res["without_help"] if done else 0,
                "total": r["count"],
                "stars": stars_for(res if done else None, r["count"]),
            }
        )
    return {"size": size, "count": len(out), "rounds": out}


def stars_for(result: dict[str, Any] | None, total: int) -> int:
    if not result:
        return 0
    ratio = result["without_help"] / max(total, 1)
    if ratio >= 1:
        return 3
    if ratio >= 0.7:
        return 2
    if ratio >= 0.4:
        return 1
    return 0


@app.get("/api/rounds/{round_no}")
def api_round(round_no: int, lang: Lang = "de", level: Level = DEFAULT_LEVEL,
              size: int = Query(default=DEFAULT_ROUND_SIZE, ge=1, le=50)) -> dict[str, Any]:
    size = round_size_or_default(size)
    data = ds(lang, level)
    rounds = rounds_for(lang, level, size)
    if round_no < 1 or round_no > len(rounds):
        raise HTTPException(404, "round does not exist")
    r = rounds[round_no - 1]
    res = db.round_results(scope(lang, level)).get(round_no)
    done = bool(res and res["round_size"] == size and res["total"] >= r["count"])
    return {
        "round": round_no,
        "of": len(rounds),
        "size": size,
        "from": r["from"],
        "to": r["to"],
        "count": r["count"],
        "topic": r["topic"],
        "label": r["label"],
        "emoji": r["emoji"],
        "completed": done,
        "result": res if done else None,
        "entries": [data.public(data.by_index[i]) for i in r["indices"]],
    }


@app.get("/api/random")
def api_random(
    lang: Lang = "de",
    level: Level = DEFAULT_LEVEL,
    limit: int = Query(default=6, ge=1, le=200),
    mode: Literal["all", "little"] = "all",
    exclude: str = "",
    seed: int | None = None,
) -> dict[str, Any]:
    data = ds(lang, level)
    excluded = {int(x) for x in exclude.split(",") if x.strip().isdigit()}
    pool = [e for e in data.entries if e["index"] not in excluded]
    if mode == "little":
        pool = [e for e in pool if is_little_word(e)]
    if not pool:
        pool = [e for e in data.entries if e["index"] not in excluded] or data.entries
    rng = random.Random(seed) if seed is not None else random.Random()
    picks = rng.sample(pool, min(limit, len(pool)))
    return {"entries": [data.public(e) for e in sorted(picks, key=lambda e: e["index"])]}


def is_little_word(entry: dict[str, Any]) -> bool:
    word = entry["word"]
    if " / " in word or "," in word:
        return False
    tokens = word.split()
    if len(tokens) > 1:
        return False
    return 2 <= len(word) <= 14


@app.get("/api/stats")
def api_stats(lang: Lang = "de", level: Level = DEFAULT_LEVEL) -> dict[str, Any]:
    return db.stats(scope(lang, level))


class AttemptIn(BaseModel):
    entryId: int = Field(ge=1)
    mode: str = Field(default="easiest", max_length=32)
    correct: bool
    usedHelp: bool = False
    round: int | None = Field(default=None, ge=1, le=999)


@app.post("/api/attempts")
def api_attempt(payload: AttemptIn, lang: Lang = "de", level: Level = DEFAULT_LEVEL) -> dict[str, Any]:
    check_index(lang, level, payload.entryId)
    key = scope(lang, level)
    db.record_attempt(payload.entryId, payload.mode, payload.correct, payload.usedHelp,
                      payload.round, key)
    return {"ok": True, "stats": db.stats(key)}


class RoundIn(BaseModel):
    round: int = Field(ge=1, le=999)
    size: int = Field(default=10, ge=3, le=50)
    score: int = Field(ge=0, le=50)
    total: int = Field(ge=1, le=50)
    withoutHelp: int = Field(ge=0, le=50)


@app.post("/api/rounds/complete")
def api_round_complete(payload: RoundIn, lang: Lang = "de", level: Level = DEFAULT_LEVEL) -> dict[str, Any]:
    db.save_round(payload.round, payload.size, payload.score, payload.total,
                  payload.withoutHelp, scope(lang, level))
    return {"ok": True, "round": payload.round}


class MarkIn(BaseModel):
    entryId: int = Field(ge=1)
    marked: bool


@app.post("/api/marks")
def api_mark(payload: MarkIn, lang: Lang = "de", level: Level = DEFAULT_LEVEL) -> dict[str, Any]:
    check_index(lang, level, payload.entryId)
    key = scope(lang, level)
    db.set_marked(payload.entryId, payload.marked, key)
    return {"ok": True, "marked": payload.marked, "stats": db.stats(key)}


@app.get("/api/marks")
def api_marks(lang: Lang = "de", level: Level = DEFAULT_LEVEL) -> dict[str, Any]:
    data = ds(lang, level)
    state = db.word_state(scope(lang, level))
    marked = [i for i, s in state.items() if s["marked"]]
    mistakes = [i for i, s in state.items() if s["mistake"]]
    return {
        "marked": [data.public(data.by_index[i]) for i in sorted(marked) if i in data.by_index],
        "mistakes": [data.public(data.by_index[i]) for i in sorted(mistakes) if i in data.by_index],
    }


@app.get("/api/review")
def api_review(lang: Lang = "de", level: Level = DEFAULT_LEVEL,
               kind: Literal["marked", "mistake"] = "marked") -> dict[str, Any]:
    data = ds(lang, level)
    state = db.word_state(scope(lang, level))
    key = "marked" if kind == "marked" else "mistake"
    ids = sorted(i for i, s in state.items() if s[key])
    return {
        "kind": kind,
        "count": len(ids),
        "entries": [data.public(data.by_index[i]) for i in ids if i in data.by_index],
    }


@app.post("/api/review/clear")
def api_review_clear(lang: Lang = "de", level: Level = DEFAULT_LEVEL,
                     kind: Literal["marked", "mistake"] = "mistake") -> dict[str, Any]:
    key = scope(lang, level)
    if kind == "mistake":
        n = db.clear_mistakes(key)
    else:
        conn = db.connect(key)
        n = conn.execute("UPDATE word_state SET marked=0 WHERE marked=1").rowcount
        conn.commit()
    return {"ok": True, "cleared": n}


@app.post("/api/reset")
def api_reset(lang: Lang = "de", level: Level = DEFAULT_LEVEL,
              all_scopes: bool = Query(default=True, alias="all")) -> dict[str, Any]:
    if all_scopes:
        db.reset_everywhere()
        return {"ok": True, "scope": "all"}
    key = scope(lang, level)
    db.reset_all(key)
    return {"ok": True, "scope": key}


class SettingsIn(BaseModel):
    roundSize: int = Field(default=DEFAULT_ROUND_SIZE, ge=1, le=50)


@app.post("/api/settings")
def api_settings(payload: SettingsIn, lang: Lang = "de", level: Level = DEFAULT_LEVEL) -> dict[str, Any]:
    size = round_size_or_default(payload.roundSize)
    conn = db.connect(scope(lang, level))
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('round_size', ?) "
        "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (str(size),),
    )
    conn.commit()
    return {"ok": True, "roundSize": size}


@app.get("/api/assets/status")
def api_assets_status(lang: Lang = "de", level: Level = DEFAULT_LEVEL) -> dict[str, Any]:
    entries = ds(lang, level).entries
    missing = [
        e["index"] for e in entries
        if not e.get("image") or not (ROOT / e["image"]).exists()
    ]
    placeholders = [e["index"] for e in entries if e.get("imageSource") == "generated-placeholder"]
    audio = {
        "words": sum(1 for e in entries if e.get("audioWord")),
        "sentences": sum(1 for e in entries if e.get("audioSentence")),
    }
    return {
        "total": len(entries),
        "withImage": len(entries) - len(missing),
        "missing": missing,
        "placeholders": placeholders,
        "ready": len(entries) - len(missing),
        "audio": audio,
    }


@app.get("/api/credits")
def api_credits(lang: Lang = "de", level: Level = DEFAULT_LEVEL) -> dict[str, Any]:
    groups: dict[str, int] = {}
    for e in ds(lang, level).entries:
        key = e.get("imageSource") or "missing"
        groups[key] = groups.get(key, 0) + 1
    return {
        "bySource": groups,
        "items": [
            {
                "index": e["index"],
                "word": e["word"],
                "source": e.get("imageSource"),
                "credit": e.get("imageCredit"),
                "license": e.get("imageLicense"),
                "url": e.get("imageCreditUrl"),
                "query": e["imageQuery"],
            }
            for e in ds(lang, level).entries
        ],
    }


@app.get("/api/health")
def api_health(lang: Lang = "de", level: Level = DEFAULT_LEVEL) -> dict[str, Any]:
    return {"ok": True, "language": lang, "level": level, "entries": ds(lang, level).total}


# --------------------------------------------------------------------------- #
# A2 TTS fallback (cache + strict language target)
# --------------------------------------------------------------------------- #
def _is_mpeg(data: bytes) -> bool:
    if len(data) < TTS_MIN_BYTES:
        return False
    if data[:3] == b"ID3":
        return True
    return len(data) > 1 and data[0] == 0xFF and (data[1] & 0xE0) == 0xE0


def _tts_lock(key: str) -> threading.Lock:
    with _tts_locks_guard:
        lock = _tts_locks.get(key)
        if lock is None:
            lock = threading.Lock()
            _tts_locks[key] = lock
        return lock


def _download_tts(lang: str, text: str) -> bytes | None:
    """Download speech in the requested language only (en -> en, de -> de)."""
    tl = "en" if lang == "en" else "de"
    query = urllib.parse.urlencode(
        {"ie": "UTF-8", "client": "tw-ob", "tl": tl, "q": text}
    )
    request = urllib.request.Request(
        "https://translate.google.com/translate_tts?" + query,
        headers={"User-Agent": TTS_UA, "Accept": "audio/mpeg,*/*"},
    )
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=TTS_TIMEOUT) as response:
                data = response.read()
            if _is_mpeg(data):
                return data
        except Exception:  # noqa: BLE001
            pass
        time.sleep(0.35 * (attempt + 1))
    return None


@app.get("/api/tts")
def api_tts(lang: Lang = "de", text: str = Query(min_length=1, max_length=400)) -> FileResponse:
    clean = " ".join(text.split())
    if not clean:
        raise HTTPException(400, "empty text")
    code = "en" if lang == "en" else "de"
    digest = hashlib.sha256(f"{code}\n{clean}".encode("utf-8")).hexdigest()
    target = TTS_CACHE / code / f"{digest}.mp3"
    headers = {"Cache-Control": "public, max-age=31536000, immutable"}
    if target.exists() and target.stat().st_size >= TTS_MIN_BYTES:
        return FileResponse(target, media_type="audio/mpeg", headers=headers)
    with _tts_lock(f"{code}:{digest}"):
        if target.exists() and target.stat().st_size >= TTS_MIN_BYTES:
            return FileResponse(target, media_type="audio/mpeg", headers=headers)
        data = _download_tts(code, clean)
        if not data:
            raise HTTPException(
                503, f"{TTS_LANG_NAME[code]} fallback speech is unavailable right now"
            )
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp = target.with_name(f"{digest}.{threading.get_ident()}.tmp")
        tmp.write_bytes(data)
        tmp.replace(target)
    return FileResponse(target, media_type="audio/mpeg", headers=headers)


# --------------------------------------------------------------------------- #
# static frontend + assets
# --------------------------------------------------------------------------- #
if ASSETS.exists():
    app.mount("/assets", StaticFiles(directory=ASSETS), name="assets")

class FrontendFiles(StaticFiles):
    """App files always revalidate, so an edited module never stays cached."""

    async def get_response(self, path: str, scope: Any):
        response = await super().get_response(path, scope)
        response.headers["Cache-Control"] = "no-cache"
        return response


app.mount("/app", FrontendFiles(directory=FRONTEND, html=True), name="app")


@app.get("/")
def index() -> FileResponse:
    return FileResponse(FRONTEND / "index.html", headers={"Cache-Control": "no-cache"})


@app.get("/{path:path}")
def spa_fallback(path: str) -> JSONResponse:
    if path.startswith(("api/", "assets/")):
        raise HTTPException(404, "not found")
    return JSONResponse({"detail": "not found", "hint": "open / for the app"}, status_code=404)
