# Ur LangLab · English 549 + German 578

An interactive vocabulary trainer for two languages, each built on its own provided
dataset — **exactly 549 English entries** and **exactly 578 German entries** (indices
1 – N, original order preserved) — with local images, local pronunciation, game modes,
rounds, marked words and mistake words. English and German keep separate progress.

```bash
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
## Setup & Run (VS Code)

### 1. Prerequisites
- Python 3.x installed and added to `PATH`
- VS Code with the **Python** extension (optional, for editor support/debugging)

### 2. Create & activate virtual environment
```bash
python -m venv .venv
```
# Windows (PowerShell):
```bash
.\.venv\Scripts\Activate.ps1
```
# Windows (Git Bash):
```bash
source .venv/Scripts/activate
```
# macOS / Linux:
```bash
source .venv/bin/activate
```
## 3. Install dependencies
```bash
pip install -r requirements.txt
```
## 4. Run the app
```bash
python run.py
```
-----------------------------------------------------------------------------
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

  images. Replace any of them with `assets/overrides/` entries.
# langlab
1. Interface (Choose a language)
Entry screen where learners pick between English and German before starting a session.
More languages are marked as coming soon while keeping progress separate per language.

<img width="1920" height="933" alt="11" src="https://github.com/user-attachments/assets/3c498c11-0f0d-491c-8fa9-75c1fce34010" />

### 2. Pick Levels
Level selector showing CEFR tiers (A1–C2) with word counts and available rounds.
Makes it clear which levels are ready to study and which are not in the dataset.

<img width="1920" height="935" alt="12" src="https://github.com/user-attachments/assets/0af9681c-0df8-4e73-8b5f-3b14e73e7ef0" />

### 3. Games Hub
Main practice hub featuring *Type Your Words* alongside extra modes like *Marked Words* and *Word Rain*.
Lets you jump into focused recall, listening, reading, or meaning drills at your own pace.

<img width="1920" height="936" alt="13" src="https://github.com/user-attachments/assets/b935fe44-2c9c-4ca7-8cac-7f0b2799b161" />

### 4. Rounds
Topic-based round map breaking vocabulary into small sets (10 or 20 words per round).
Tracks star progress in the original dataset order so you can resume where you left off.

<img width="1919" height="936" alt="14" src="https://github.com/user-attachments/assets/dfbbf2bd-b9ba-461c-a0eb-55570a31ddab" />

# langlab

