# Ur LangLab · English 549 + German 578

An interactive vocabulary trainer for two languages, each built on its own provided
dataset — **exactly 549 English entries** and **exactly 578 German entries** (indices
1 – N, original order preserved) — with local images, local pronunciation, game modes,
rounds, marked words and mistake words. English and German keep separate progress.

```
python run.py        →  http://127.0.0.1:8000
```

---

## 1. What it is

A full-stack app:

| Layer | Technology |
|---|---|
| Frontend | Semantic HTML5, CSS3 (variables, grid/flex, light + dark, font scaling), ES2022 modules — no build step, no framework |
| Backend | FastAPI + Uvicorn (Python 3.10+), SQLite (`data/progress.db`) |
| Data | `data/vocabulary_en.json` (549) and `data/vocabulary_578.json` (578), generated from the raw `.txt` sources |
| Assets | Local WebP images resolved from each entry's own search query: `assets/images/en/` and `assets/images/` |
| Audio | One word + one sentence MP3 per entry in `assets/audio/en/` and `assets/audio/`, Web Speech API (`en-GB` / `de-DE`) fallback, Web Audio cue as last resort |

Screens and flows:

* **Choose a language** — two circular flag cards (English 549, German 578) +
  "More languages are coming soon." Both are live and route to their own dataset, progress
  database and saved preferences.
* **Let's play with words** — hub with the *Type Your Words* banner (See · Hear · Type)
  and a "New games available" card grid with NEW / Bo recommends badges.
* **Choose a round** — serpentine round path with connector lines, star ratings,
  completion ticks and `score / total`, plus a round-size switch (10 / 20).
* **Level-Based German Vocabulary** — CEFR cards. Only A1 carries real numbers
  (578 words, 58 rounds); A2 – C2 show no counts instead of invented ones.
* **Type Your Words gameplay** — two linked steps for every entry, in dataset order:
  **Step A** shows the picture and the word as a faint ghost (`die Kartoffel` at 22 %
  opacity, current character underlined); each typed character is validated on the spot
  (correct → green, wrong → a brief red flash on the expected slot, never written into the
  word, no advance). Spaces and `/` `-` separators are skipped automatically, so
  `ich / du / er` needs only `ichdue…` and Backspace steps over them again. The
  ghost is a guide, not an answer key — it never fills itself in. **Step B** shows the
  same entry's example sentence with the word replaced by a blank that is typed in
  place, with the same per-character feedback and `ä ö ü ß` pad. Every step pronounces
  itself as soon as it appears (word on step A, sentence on step B). Finishing a step shows
  `Correct!` and waits for `Continue` or `Enter` — there is no timed auto-advance — then
  records the entry and moves on; the round ends on the summary screen.
* **Sentence Builder** — the sentence step on its own (one step per entry) for quick
  fill-in-the-blank practice.
* **Word Meaning** — word + sentence + audio + star, three equal square picture
  options (number badge only, no word captions) with `1 2 3` shortcuts and a `Check`
  button; checking shows and speaks `Richtig!` / `Falsch!` in German and
  `Correct!` / `Wrong!` in English, and highlights the answer.
* **Little Words** — blanked sentence, three word options (short single-token words).
* **Past, Present, Future** — pick the sentence that belongs to the picture.
* **Improve Your Vocabulary** — 549/578-card study deck with reveal, audio, star, arrows.
* **Word Rain** — falling words, click the one that names the picture.
* **Shadowing** — hear the sentence, repeat it, move on.
* **Match the Pairs** — memory game pairing pictures with words.
* **Word Search** — 10×10 grid with five hidden words (English grid uses A–Z only).
* **Well done!** — completion screen with badge, `Round N / M ✓`,
  `Without help: X / 10`, the **YOUR WORDS** grid (image, word, sentence, audio) and
  `Try again` / `All rounds` / `Next round →`.
* **Marked words / Mistake words** — stored lists with practice links,
  `Restart Mistake Words` (empties the list) and per-word audio.

Global chrome: 56 px left icon rail, right utility rail (dark-mode moon, green/red
progress and mistake counters, level tree, DE flag, settings, profile), top-right `A+`
text-size toggle (3 steps, remembered in `localStorage`).

---

## 2. Quick start

Requirements: Python 3.10+ (tested on 3.14), a modern browser.

```bash
python run.py
```

`run.py` does everything in one command:

1. creates `.venv` and installs `requirements.txt` when packages are missing;
2. parses `data/sources/*.txt` into `data/vocabulary_578.json` if it is absent;
3. generates local placeholder images for any entry without one (so no broken `<img>`);
4. starts Uvicorn on `127.0.0.1:8000` and opens the browser.

Options: `--port 9000`, `--no-browser`, `--reload`.

Manual equivalent:

```bash
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt   # Windows
# source .venv/bin/activate && pip install -r requirements.txt   # macOS / Linux

python scripts/parse_vocab.py --lang en    # build data/vocabulary_en.json (validates 549)
python scripts/parse_vocab.py              # build data/vocabulary_578.json (validates 578)
python scripts/fetch_images.py --lang en   # → assets/images/en/item_XXX.webp
python scripts/fetch_audio.py --lang en    # → assets/audio/en/item_XXX_word|sentence.mp3
python scripts/verify_dataset.py --lang all  # prove both datasets are complete
python run.py
```

---

## 3. Project structure

```
languages vocabulary/
├── run.py                     single-command launcher (venv, dataset, images, server)
├── requirements.txt
├── README.md
├── backend/
│   ├── app.py                 FastAPI app: dataset, rounds, attempts, marks, credits
│   └── db.py                  SQLite schema + helpers (data/progress.db)
├── data/
│   ├── sources/
│   │   ├── a1_1_300.txt       raw source, entries 1 – 300
│   │   └── a1_301_578.txt     raw source, entries 301 – 578
│   ├── vocabulary_en.json     generated, validated English dataset (549)
│   ├── vocabulary_578.json    generated, validated German dataset (578)
│   ├── image_manifest.json    per-entry download record (source, licence, credit)
│   ├── image_manifest_en.json English download record
│   ├── audio_manifest_en.json English recording record
│   ├── progress.db            German progress (created on first run)
│   ├── progress_en.db         English progress (separate database)
│   ├── fetch.log              last image ingestion log
│   ├── audio.log              last audio ingestion log
│   └── server.log             last server log
├── scripts/
│   ├── parse_vocab.py         strict parser / importer + validator
│   ├── fetch_images.py        automated image fetcher with fallbacks
│   ├── fetch_audio.py         German word + sentence recordings for all 578 entries
│   └── verify_dataset.py      verification report (exit code 0 = pass)
├── assets/
│   ├── images/item_001.webp … item_578.webp
│   ├── audio/item_001_word.mp3 … item_578_sentence.mp3
│   └── overrides/             optional manual images (item_001.jpg …), highest priority
└── frontend/
    ├── index.html             app shell (rails, view, modal, toast)
    ├── favicon.svg
    ├── css/styles.css         design system + every view
    └── js/
        ├── app.js             router, chrome, settings & profile dialogs
        ├── api.js  store.js  ui.js  speech.js
        ├── views/  languages.js games.js rounds.js levels.js complete.js
        │           review.js progress.js cards.js
        └── games/  typing.js typeslots.js mcq.js improve.js shadow.js
                    rain.js match.js search.js summary.js
```

---

## 4. Data integrity rules (non-negotiable, enforced in code)

`scripts/parse_vocab.py --lang de|en` refuses to write a dataset unless:

* exactly **578** (German) or **549** (English) entries were parsed, counted, not assumed;
* indices are `1, 2, … N` — strictly increasing, no gaps, no duplicates;
* every entry has a non-empty word, a non-empty sentence after ` | ` and a Google
  Images search URL carrying a `q=` query;
* word and sentence are copied verbatim (only the first ` | ` is used as separator);
* nothing is merged, split, sorted or renumbered. Repeated headwords stay independent
  entries: German keeps *anmachen* (#441 / #448); English keeps *fish*, *chicken*,
  *to call*, *to get*, *back*, *right*, *what* and *old* as separate rows and reports all
  eight in `repeatedHeadwords`.

Rounds are derived, not stored per entry: 578 / 10 → **58 rounds**, 549 / 10 → **55
rounds** (last ones holding 8 and 9 words). Changing the round size (10 / 20)
re-slices the same ordered list, so order is never mutated. Any shuffling happens inside
a game round only, on a copy, and the round size is saved per language.

---

## 5. Images: from search URLs to local files

Each entry's third line is a Google Images *search page*, not an image file:

```
12. geboren | Ich bin in Marokko geboren.
https://www.google.com/search?tbm=isch&q=newborn+baby+hospital
```

`scripts/fetch_images.py` turns that into `assets/images/item_012.webp`:

1. **Manual override** — `assets/overrides/item_012.(jpg|png|webp)` wins if present.
2. **DuckDuckGo image index** — the `q=` query is resolved through the image search API
   (the same query a Google Images click would use). This is the main source and needs no
   API key. Google's own HTML endpoint returns a JavaScript shell to non-browser clients,
   so it is kept as an optional source (`--source google`) and usually yields nothing.
3. **Bing Images** (HTML `murl` extraction) as a second search index.
4. **Openverse** (CC-licensed photos) and **Wikimedia Commons** as keyword fallbacks.
5. **Generated local placeholder** — a pastel card with the initial and the German word,
   written as a real `.webp`, so the UI can never show a broken image box.

Every candidate is validated (decodes as an image, ≥ 200×150, sane aspect ratio) before
being normalised onto an 800×800 white canvas. Attribution (source, author, licence,
credit URL) is written to `data/image_manifest.json`, embedded into the dataset and shown
in **Settings → Image sources**.

Commands:

```bash
python scripts/fetch_images.py                     # fill anything missing
python scripts/fetch_images.py --only-failed       # retry only failed entries
python scripts/fetch_images.py --ids 1,2,17-24     # specific entries
python scripts/fetch_images.py --force             # re-download everything
python scripts/fetch_images.py --source placeholder --ids 40-50   # force placeholders
python scripts/fetch_images.py --report            # manifest summary by status
```

Manual override in the UI: star/unmark any word, or drop an image into
`assets/overrides/` and re-run the fetcher for that id (`--ids 40 --force`).

Runtime safety net: `img.onerror` swaps in a styled text placeholder, and `run.py`
generates placeholders for any entry without a file before the server starts.

---

## 6. Audio: every word and every sentence

Every entry owns two short recordings in its language's folder:

```
assets/audio/item_012_word.mp3             "geboren"
assets/audio/item_012_sentence.mp3         "Ich bin in Marokko geboren."
assets/audio/en/item_012_word.mp3          "to be born"
assets/audio/en/item_012_sentence.mp3      "I was born in Morocco."
```

`scripts/fetch_audio.py --lang de|en` generates them once from Google Translate's public
keyless TTS endpoint (`tl=de` / `tl=en`), validates every payload (MPEG frame header,
minimum size) and records the result per entry in the language's manifest and on the
entry itself (`audioWord` / `audioSentence`, exposed by the API as `/assets/...`).

```bash
python scripts/fetch_audio.py                     # fill anything missing
python scripts/fetch_audio.py --only-failed       # retry only failures
python scripts/fetch_audio.py --ids 1,2,17-24     # specific entries
python scripts/fetch_audio.py --force             # re-download everything
python scripts/fetch_audio.py --report            # manifest summary by status
```

The current datasets have **578 + 549 word clips and the same number of sentence clips
(0 missing)**. Quiz verdicts are language specific: `assets/audio/feedback_richtig.mp3`
and `feedback_falsch.mp3` for German, `assets/audio/en/feedback_correct.mp3` and
`feedback_wrong.mp3` for English.

### Playback order in the browser (`frontend/js/speech.js`)

1. **The entry's own recording** — a real German voice, independent of the browser.
   Slow mode plays the same file at 0.7× speed.
2. **`speechSynthesis`** — `de-DE`, a German voice is picked when one exists, voice
   loading is awaited (`voiceschanged`), and playback is cancelled before each new
   utterance so buttons never overlap. If a file fails to load, speech takes over.
3. **Web Audio cue** — a short synthesised chime plus a one-time toast, so a missing or
   muted voice never looks like a dead button.

`speak()` returns `true` when playback actually started, so existing
`if (!speak(...)) toast(...)` call sites keep reporting real failures. To use your own
recordings, replace the MP3s above (same names) or point an entry at any URL via
`setAudioResolver(fn)`.

Where the speaker works: **Step A** (the word), **Step B** (the sentence), the round
summary **YOUR WORDS** cards (word + sentence), Marked and Mistake lists, Word Meaning,
Improve Your Vocabulary (word and sentence buttons), Shadowing (normal + slow) and
**Settings → Pronunciation** (test word / test sentence). Typing steps always pronounce
themselves on load; if a browser blocks the first ungesture-initiated clip, it is retried
on the first tap or keypress, and the speaker button replays on demand.

---

## 7. API

Every route accepts `?lang=en|de` (default `de`) and reads that language's dataset and
database.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/config` | dataset meta, languages, modes, round size/rounds |
| GET | `/api/entries?round=&size=&limit=&offset=` | ordered entries (never shuffled) |
| GET | `/api/entries/{index}` | one entry (1..578) |
| GET | `/api/rounds?size=` | all rounds with score, stars, completion |
| GET | `/api/rounds/{n}?size=` | one round + its 10 entries |
| GET | `/api/random?limit=&mode=all\|little` | random items for game sessions |
| GET | `/api/stats` | attempts, without-help, seen, marked, mistakes |
| POST | `/api/attempts` | `{entryId, mode, correct, usedHelp, round}` |
| POST | `/api/rounds/complete` | `{round, size, score, total, withoutHelp}` |
| POST/GET | `/api/marks` | star / unstar, list marked + mistake words |
| GET | `/api/review?kind=marked\|mistake` | review lists |
| POST | `/api/review/clear?kind=` | empty mistake (or marked) list |
| POST | `/api/settings` | `{roundSize}` |
| POST | `/api/reset` | clear attempts, round results, mistakes |
| GET | `/api/assets/status` | how many of the 578 have local images (and word/sentence audio) |
| GET | `/api/credits` | per-image source, credit, licence |

Frontend routes exist once per language: `#/languages`, then the same set under `#/en/...`
and `#/de/...` — `/games`, `/rounds`, `/levels`,
`/play?round=n&size=10`, `/fill`, `/meaning`, `/little-words`, `/sentences`, `/improve`,
`/shadow`, `/rain`, `/match`, `/search`, `/complete?round=n`, `/marked`, `/mistakes`.

---

## 8. Verification

`python scripts/verify_dataset.py --lang de|en|all` prints a PASS/FAIL table and exits
non-zero on any failure. It checks the exact count, strict index order, verbatim
words/sentences against the raw sources, presence of every image URL/query, readability
of every local image, local word and sentence audio, round coverage and quiz option
feasibility. Latest run: **German 578/578 and English 549/549, ALL CHECKS PASSED**.

Latest run — all checks passed:

```
[PASS] Parsed entries == 578                              578 parsed
[PASS] Indices are exactly 1..578 in order                1..578
[PASS] Dataset holds 578 entries                          578 entries
[PASS] Words and sentences identical to the source        byte-identical
[PASS] Every entry keeps its Google Images URL            578/578
[PASS] Every URL exposes a q= image query                 578/578
[PASS] Every entry has a local image file                 578/578 in assets/images
[PASS] Local images decode cleanly                        all readable
[PASS] Rounds cover 1..578 once, in order                 58 rounds of 10 (last holds 8)
[PASS] Repeated source headwords are preserved, not merged 1 kept
[PASS] Enough distinct words for 3-option quizzes         577 unique words
[PASS] Audio for every word and sentence                 578/578 entries with both clips
```

**Zero added or dropped words/sentences**: the dataset is generated mechanically from the
two source files and the verifier compares every row back against them; no hand-written
vocabulary exists anywhere in the app (game text such as question prompts is UI copy, and
the CEFR screen shows no invented counts).

---

## 9. Notes and limits

* Pronunciation plays the bundled MP3 for the entry, so it does not depend on installed
  voices. When a recording is missing, the browser's `de-DE` voice is used, and if that is
  unavailable too a short cue plus a toast explains it — audio never fails silently.
* The generated recordings are machine speech from a public TTS endpoint, fine for
  personal practice; swap in your own files (same names) before redistributing them.
* Round size is a slicing preference (10 / 20); it never changes the underlying order.
* Progress lives in `data/progress.db` (German) and `data/progress_en.db` (English),
  each SQLite. Delete one or use **Settings → Reset** for a clean slate; marked words
  survive a reset. Preferences use separate `localStorage` keys per language.
* Dark mode and text size persist per browser via `localStorage`.
* Downloaded photos come from public image indexes with mixed licences; check
  **Settings → Image sources** (and `data/image_manifest.json`) before redistributing the
  images. Replace any of them with `assets/overrides/` entries.
# langlab
# langlab
