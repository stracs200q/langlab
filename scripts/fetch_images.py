#!/usr/bin/env python
"""
fetch_images.py - resolve every entry's Google Images search query into a LOCAL
image file so the web app never talks to a search page at runtime.

For each entry (1..578) the query is taken from its own imageSearchUrl (the q=
parameter). The script then tries, in order:

  1. assets/overrides/item_XXX.(jpg|jpeg|png|webp)   manual override, always wins
  2. Google Images  (best effort HTML/JSON extraction; Google usually answers
     plain HTTP clients with an empty JS shell, so this often yields nothing)
  3. Openverse      (https://api.openverse.org, no API key, CC licensed photos)
  4. Wikimedia Commons image search (polite User-Agent, CC/PD media)
  5. A generated local placeholder card (never a broken <img> icon)

Every accepted download is validated (real image, >= 200x150 px), normalised to
an 800x800 webp on a white canvas and written to assets/images/item_XXX.webp.
Attribution (source, author, licence, credit url) is stored in the dataset and in
data/image_manifest.json.

Usage
    python scripts/fetch_images.py                    # fetch everything missing
    python scripts/fetch_images.py --only-failed      # retry only failed items
    python scripts/fetch_images.py --ids 1,2,17-24    # a subset
    python scripts/fetch_images.py --force            # re-download everything
    python scripts/fetch_images.py --limit 20         # smoke test
    python scripts/fetch_images.py --source openverse # restrict sources
    python scripts/fetch_images.py --report           # print the manifest summary
"""
from __future__ import annotations

import argparse
import http.cookiejar
import io
import json
import os
import re
import sys
import threading
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFont, ImageOps
except ImportError:  # pragma: no cover
    print("Pillow is required: pip install pillow", file=sys.stderr)
    raise SystemExit(1)

def _utf8_console() -> None:
    """Windows consoles default to cp1252 and choke on German/typographic glyphs."""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass


ROOT = Path(__file__).resolve().parent.parent

# Each language owns its dataset, its image folder, its overrides and its
# manifest, so a run for one language can never touch the other's files.
LANG_CONFIG = {
    "de": {
        "dataset": ROOT / "data" / "vocabulary_578.json",
        "images": ROOT / "assets" / "images",
        "overrides": ROOT / "assets" / "overrides",
        "manifest": ROOT / "data" / "image_manifest.json",
    },
    "en": {
        "dataset": ROOT / "data" / "vocabulary_en.json",
        "images": ROOT / "assets" / "images" / "en",
        "overrides": ROOT / "assets" / "overrides" / "en",
        "manifest": ROOT / "data" / "image_manifest_en.json",
    },
}

DATASET = LANG_CONFIG["de"]["dataset"]
IMAGES = LANG_CONFIG["de"]["images"]
OVERRIDES = LANG_CONFIG["de"]["overrides"]
MANIFEST = LANG_CONFIG["de"]["manifest"]
LANG = "de"

def image_rel(index: int) -> str:
    """Repo-relative path written into the dataset (no leading slash)."""
    prefix = "assets/images" if LANG == "de" else "assets/images/en"
    return f"{prefix}/item_{index:03d}.webp"

UA = (
    "UrLangLabBot/1.0 (local educational vocabulary project; "
    "contact: local-user) python-urllib"
)
BROWSER_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)
SIZE = 800
MIN_W, MIN_H = 200, 150
TIMEOUT = 25

_print_lock = threading.Lock()


def log(msg: str) -> None:
    with _print_lock:
        print(msg, flush=True)


_cookies = http.cookiejar.CookieJar()
_opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(_cookies))


def http_get(
    url: str,
    *,
    browser: bool = False,
    timeout: int = TIMEOUT,
    extra: dict | None = None,
) -> bytes:
    headers = {
        "User-Agent": BROWSER_UA if browser else UA,
        "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
    }
    if extra:
        headers.update(extra)
    req = urllib.request.Request(url, headers=headers)
    with _opener.open(req, timeout=timeout) as resp:
        return resp.read()


def http_json(url: str, timeout: int = TIMEOUT) -> dict:
    raw = http_get(url, timeout=timeout)
    return json.loads(raw.decode("utf-8", "ignore"))


def usable(w: int, h: int) -> bool:
    """Reject banners, icons and tiny thumbnails."""
    if w < 400 or h < 300:
        return False
    ratio = w / max(h, 1)
    return 0.55 <= ratio <= 2.1


# --------------------------------------------------------------------------- #
# sources
# --------------------------------------------------------------------------- #
def candidates_duckduckgo(query: str, limit: int = 8) -> list[dict]:
    """DuckDuckGo image search - resolves the same query the Google Images URL
    in the dataset would, and answers plain HTTP clients with JSON results."""
    home = (
        "https://duckduckgo.com/?q="
        + urllib.parse.quote_plus(query)
        + "&iar=images&iax=images&ia=images"
    )
    try:
        html = http_get(home, browser=True).decode("utf-8", "ignore")
    except Exception:
        return []
    m = re.search(r'vqd=["\']?([\d-]+)["\']?', html)
    if not m:
        return []
    api = (
        "https://duckduckgo.com/i.js?l=us-en&o=json&q="
        + urllib.parse.quote_plus(query)
        + "&vqd="
        + m.group(1)
        + "&f=,,,&p=1"
    )
    try:
        raw = http_get(
            api,
            browser=True,
            extra={
                "Referer": "https://duckduckgo.com/",
                "Accept": "application/json, text/javascript, */*; q=0.01",
                "X-Requested-With": "XMLHttpRequest",
                "Sec-Fetch-Dest": "empty",
                "Sec-Fetch-Mode": "cors",
                "Sec-Fetch-Site": "same-origin",
            },
        )
        data = json.loads(raw.decode("utf-8", "ignore"))
    except Exception:
        return []

    out: list[dict] = []
    for r in data.get("results", []):
        if not usable(int(r.get("width") or 0), int(r.get("height") or 0)):
            continue
        image = r.get("image")
        if not image or any(c["url"] == image for c in out):
            continue
        out.append(
            {
                "url": image,
                "fallback_url": r.get("thumbnail"),
                "source": "duckduckgo-images",
                "credit": r.get("source") or "image search result",
                "license": "external search result",
                "credit_url": r.get("url") or home,
            }
        )
        if len(out) >= limit:
            break
    return out


def candidates_bing(query: str, limit: int = 8) -> list[dict]:
    """Bing image search HTML fallback."""
    url = (
        "https://www.bing.com/images/search?q="
        + urllib.parse.quote_plus(query)
        + "&form=HDRSC2&first=1"
    )
    try:
        html = http_get(url, browser=True).decode("utf-8", "ignore")
    except Exception:
        return []
    urls = re.findall(r"murl&quot;:&quot;(.*?)&quot;", html)
    if not urls:
        urls = re.findall(r'"murl":"(.*?)"', html)
    out = []
    for u in urls:
        u = u.replace("\\/", "/")
        if not u.startswith("http"):
            continue
        out.append(
            {
                "url": u,
                "source": "bing-images",
                "credit": "Bing Images result for " + query,
                "license": "external search result",
                "credit_url": url,
            }
        )
        if len(out) >= limit:
            break
    return out


def candidates_google(query: str, limit: int = 8) -> list[dict]:
    """Best effort: Google returns a JS shell to plain HTTP clients in most
    regions, but some responses still embed the thumbnail/index URLs."""
    url = (
        "https://www.google.com/search?tbm=isch&q="
        + urllib.parse.quote_plus(query)
        + "&hl=en"
    )
    try:
        html = http_get(url, browser=True).decode("utf-8", "ignore")
    except Exception:
        return []
    found: list[dict] = []
    for pat in (
        r"https://encrypted-tbn[0-9]\.gstatic\.com/images\?[^\"'\\\s]+",
        r"https://[^\"'\\\s]+?\.(?:jpg|jpeg|png|webp)",
    ):
        for raw in re.findall(pat, html):
            clean = raw.replace("\\u003d", "=").replace("\\u0026", "&").replace("\\/", "/")
            if "gstatic.com/images" in clean and "tbn:" not in clean:
                continue
            if any(c["url"] == clean for c in found):
                continue
            found.append(
                {
                    "url": clean,
                    "source": "google-images",
                    "credit": "Google Images result for " + query,
                    "license": "unverified (external search result)",
                    "credit_url": url,
                }
            )
            if len(found) >= limit:
                return found
    return found


def candidates_openverse(query: str, limit: int = 6) -> list[dict]:
    api = (
        "https://api.openverse.org/v1/images/?q="
        + urllib.parse.quote(query)
        + f"&page_size={limit}&license_type=all-cc&mature=false"
    )
    try:
        data = http_json(api)
    except Exception:
        return []
    out = []
    for r in data.get("results", [])[:limit]:
        thumb = r.get("thumbnail") or r.get("url")
        if not thumb:
            continue
        out.append(
            {
                "url": thumb,
                "fallback_url": r.get("url"),
                "source": "openverse",
                "credit": r.get("creator") or "Unknown author",
                "license": (r.get("license") or "") + " " + (r.get("license_version") or ""),
                "credit_url": r.get("foreign_landing_url") or r.get("license_url") or "",
            }
        )
    return out


def candidates_commons(query: str, limit: int = 6) -> list[dict]:
    api = (
        "https://commons.wikimedia.org/w/api.php?action=query&format=json"
        "&generator=search&gsrsearch="
        + urllib.parse.quote(query)
        + "&gsrnamespace=6&gsrlimit="
        + str(limit)
        + "&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=800"
    )
    try:
        data = http_json(api)
    except Exception:
        return []
    pages = (data.get("query") or {}).get("pages") or {}
    out = []
    for page in pages.values():
        info = (page.get("imageinfo") or [{}])[0]
        url = info.get("thumburl") or info.get("url")
        if not url:
            continue
        meta = info.get("extmetadata") or {}
        artist = re.sub(r"<[^>]+>", "", (meta.get("Artist") or {}).get("value", "") or "")
        out.append(
            {
                "url": url,
                "source": "wikimedia-commons",
                "credit": artist.strip() or page.get("title", "").replace("File:", ""),
                "license": (meta.get("LicenseShortName") or {}).get("value", "CC"),
                "credit_url": info.get("descriptionurl", ""),
            }
        )
    return out


SOURCES = {
    "duckduckgo": candidates_duckduckgo,
    "bing": candidates_bing,
    "google": candidates_google,
    "openverse": candidates_openverse,
    "commons": candidates_commons,
}
SOURCE_ORDER = ["duckduckgo", "bing", "openverse", "commons"]


# --------------------------------------------------------------------------- #
# image handling
# --------------------------------------------------------------------------- #
def load_image(raw: bytes) -> Image.Image | None:
    try:
        img = Image.open(io.BytesIO(raw))
        img.load()
        if img.width < MIN_W or img.height < MIN_H:
            return None
        return img.convert("RGBA")
    except Exception:
        return None


def normalise(img: Image.Image) -> Image.Image:
    img = img.convert("RGB")
    img = ImageOps.pad(img, (SIZE, SIZE), Image.LANCZOS, color=(255, 255, 255), centering=(0.5, 0.45))
    return img


def font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont:
    names = (
        ["segoeuib.ttf", "arialbd.ttf", "calibrib.ttf"] if bold else ["segoeui.ttf", "arial.ttf"]
    )
    for name in names:
        for base in (os.environ.get("WINDIR", r"C:\Windows"), "/usr/share/fonts/truetype/dejavu"):
            p = Path(base) / "Fonts" / name if base.endswith("Windows") else Path(base) / name
            if p.exists():
                try:
                    return ImageFont.truetype(str(p), size)
                except Exception:
                    continue
    try:
        return ImageFont.load_default(size)
    except Exception:
        return ImageFont.load_default()


PALETTE = [
    ((226, 240, 255), (37, 99, 235)),
    ((226, 250, 240), (16, 148, 112)),
    ((255, 241, 226), (217, 119, 6)),
    ((245, 235, 255), (124, 58, 237)),
    ((255, 232, 236), (225, 29, 72)),
    ((232, 244, 255), (2, 132, 199)),
]


def placeholder(entry: dict, out_path: Path) -> None:
    bg, accent = PALETTE[entry["index"] % len(PALETTE)]
    img = Image.new("RGB", (SIZE, SIZE), (255, 255, 255))
    d = ImageDraw.Draw(img)
    for y in range(SIZE):
        t = y / SIZE
        c = tuple(int(bg[i] + (255 - bg[i]) * t * 0.7) for i in range(3))
        d.line([(0, y), (SIZE, y)], fill=c)

    d.rounded_rectangle(
        [SIZE * 0.14, SIZE * 0.12, SIZE * 0.86, SIZE * 0.68],
        radius=48,
        fill=(255, 255, 255),
        outline=accent,
        width=5,
    )
    letter = entry["word"].lstrip("„\" ")[:1].upper() or "?"
    f_big = font(int(SIZE * 0.34))
    box = d.textbbox((0, 0), letter, font=f_big)
    d.text(
        ((SIZE - (box[2] - box[0])) / 2 - box[0], SIZE * 0.40 - (box[3] - box[1]) / 2 - box[1]),
        letter,
        font=f_big,
        fill=accent,
    )

    word = entry["word"]
    if len(word) > 24:
        word = word[:23].rstrip() + "…"
    f_word = font(46)
    box = d.textbbox((0, 0), word, font=f_word)
    d.text(((SIZE - (box[2] - box[0])) / 2 - box[0], SIZE * 0.73), word, font=f_word, fill=(15, 23, 42))
    note = "image pending · run fetch_images.py"
    f_small = font(24, bold=False)
    box = d.textbbox((0, 0), note, font=f_small)
    d.text(((SIZE - (box[2] - box[0])) / 2 - box[0], SIZE * 0.83), note, font=f_small, fill=(100, 116, 139))
    img.save(out_path, "WEBP", quality=90, method=6)


def find_override(index: int) -> Path | None:
    for ext in (".jpg", ".jpeg", ".png", ".webp"):
        p = OVERRIDES / f"item_{index:03d}{ext}"
        if p.exists():
            return p
    return None


def fetch_one(entry: dict, sources: list[str], force: bool, use_placeholder: bool = True) -> dict:
    index = entry["index"]
    out_path = IMAGES / f"item_{index:03d}.webp"
    record = {
        "index": index,
        "word": entry["word"],
        "query": entry["imageQuery"],
        "status": "failed",
        "attempts": [],
        "fetchedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }

    override = find_override(index)
    if override is not None:
        try:
            img = load_image(override.read_bytes())
            if img is None:
                raise ValueError("override is not a usable image")
            normalise(img).save(out_path, "WEBP", quality=90, method=6)
            record.update(
                status="override",
                source="manual-override",
                credit="Manual override",
                license="place by maintainer",
                credit_url="",
                file=image_rel(index),
            )
            return record
        except Exception as exc:
            record["attempts"].append(f"override: {exc}")

    if out_path.exists() and not force:
        record.update(
            status="cached",
            source=entry.get("imageSource") or "cached",
            credit=entry.get("imageCredit") or "",
            license=entry.get("imageLicense") or "",
            credit_url=entry.get("imageCreditUrl") or "",
            file=image_rel(index),
        )
        return record

    query = entry["imageQuery"]
    for source in sources:
        try:
            cands = SOURCES[source](query)
        except Exception as exc:
            record["attempts"].append(f"{source}: {exc}")
            cands = []
        if not cands:
            record["attempts"].append(f"{source}: no candidates")
            continue
        for cand in cands:
            for url in (cand["url"], cand.get("fallback_url")):
                if not url:
                    continue
                try:
                    raw = http_get(url, browser=True)
                    img = load_image(raw)
                    if img is None:
                        continue
                    normalise(img).save(out_path, "WEBP", quality=90, method=6)
                    record.update(
                        status="downloaded",
                        source=cand["source"],
                        credit=cand["credit"],
                        license=cand["license"],
                        credit_url=cand["credit_url"],
                        file=image_rel(index),
                    )
                    return record
                except Exception as exc:
                    record["attempts"].append(f"{source}: {type(exc).__name__}")
        time.sleep(0.15)

    if use_placeholder:
        placeholder(entry, out_path)
        record.update(
            status="placeholder",
            source="generated-placeholder",
            credit="Locally generated placeholder",
            license="generated",
            credit_url="",
            file=image_rel(index),
        )
    return record


# --------------------------------------------------------------------------- #
# dataset <-> manifest
# --------------------------------------------------------------------------- #
def apply_manifest(entries: list[dict], records: dict[int, dict]) -> None:
    for e in entries:
        rec = records.get(e["index"])
        if not rec or rec.get("status") in ("failed", "cached") and not rec.get("file"):
            continue
        e["image"] = rec["file"]
        e["imageSource"] = rec["source"]
        e["imageCredit"] = rec.get("credit", "")
        e["imageLicense"] = rec.get("license", "")
        e["imageCreditUrl"] = rec.get("credit_url", "")


def load_manifest() -> dict:
    if MANIFEST.exists():
        try:
            data = json.loads(MANIFEST.read_text(encoding="utf-8"))
            data["items"] = {int(k): v for k, v in data.get("items", {}).items()}
            return data
        except Exception:
            pass
    return {"generatedAt": None, "items": {}}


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


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Download a local image for every vocabulary entry")
    ap.add_argument("--lang", choices=sorted(LANG_CONFIG), default="de")
    ap.add_argument("--limit", type=int, default=0, help="only process the first N pending items")
    ap.add_argument("--ids", type=str, default=None, help="comma list / ranges, e.g. 1,2,17-24")
    ap.add_argument("--only-failed", action="store_true", help="retry only items marked failed")
    ap.add_argument("--force", action="store_true", help="re-download even if a file exists")
    ap.add_argument(
        "--source",
        default="auto",
        choices=["auto", "duckduckgo", "bing", "google", "openverse", "commons", "placeholder"],
    )
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--report", action="store_true", help="print the manifest summary and exit")
    args = ap.parse_args(argv)
    _utf8_console()

    global DATASET, IMAGES, OVERRIDES, MANIFEST, LANG
    LANG = args.lang
    DATASET = LANG_CONFIG[LANG]["dataset"]
    IMAGES = LANG_CONFIG[LANG]["images"]
    OVERRIDES = LANG_CONFIG[LANG]["overrides"]
    MANIFEST = LANG_CONFIG[LANG]["manifest"]

    manifest = load_manifest()
    if args.report:
        items = manifest["items"]
        counts: dict[str, int] = {}
        for rec in items.values():
            counts[rec["status"]] = counts.get(rec["status"], 0) + 1
        print(json.dumps({"total": len(items), "byStatus": counts}, indent=2))
        return 0

    if not DATASET.exists():
        print(f"[{LANG}] dataset missing - run: python scripts/parse_vocab.py --lang {LANG}", file=sys.stderr)
        return 1

    dataset = json.loads(DATASET.read_text(encoding="utf-8"))
    entries = dataset["entries"]
    IMAGES.mkdir(parents=True, exist_ok=True)
    OVERRIDES.mkdir(parents=True, exist_ok=True)

    if args.source == "placeholder":
        sources: list[str] = []
    elif args.source == "auto":
        sources = SOURCE_ORDER
    else:
        sources = [args.source]

    only = parse_ids(args.ids)
    todo = []
    for e in entries:
        if only is not None and e["index"] not in only:
            continue
        if args.only_failed:
            rec = manifest["items"].get(e["index"])
            if rec and rec.get("status") not in ("failed", None):
                continue
        todo.append(e)
    if args.limit:
        todo = todo[: args.limit]

    log(
        f"[images:{LANG}] {len(todo)} entries to process · sources={sources or ['placeholder']} "
        f"· workers={args.workers}"
    )

    done = 0
    started = time.time()
    results: dict[int, dict] = {}

    def work(entry: dict) -> None:
        nonlocal done
        rec = fetch_one(entry, sources, args.force)
        results[entry["index"]] = rec
        done += 1
        if done % 10 == 0 or done == len(todo):
            ok = sum(1 for r in results.values() if r["status"] in ("downloaded", "override", "cached"))
            log(f"[images:{LANG}] {done}/{len(todo)} processed · {ok} with a real image · {time.time() - started:.0f}s")

    import concurrent.futures as cf

    with cf.ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        for entry in todo:
            pool.submit(work, entry)

    for index, rec in results.items():
        manifest["items"][index] = rec
    manifest["generatedAt"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    apply_manifest(entries, manifest["items"])
    dataset["entries"] = entries
    dataset["imageStats"] = {
        "real": sum(
            1 for e in entries if e.get("imageSource") not in (None, "generated-placeholder")
        ),
        "placeholder": sum(
            1 for e in entries if e.get("imageSource") == "generated-placeholder"
        ),
        "missing": sum(1 for e in entries if not e.get("image")),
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

    counts: dict[str, int] = {}
    for rec in results.values():
        counts[rec["status"]] = counts.get(rec["status"], 0) + 1
    log(f"[images:{LANG}] this run: " + json.dumps(counts))
    log(f"[images:{LANG}] dataset image stats: {dataset['imageStats']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
