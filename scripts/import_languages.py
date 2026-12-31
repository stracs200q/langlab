#!/usr/bin/env python
"""Build the four A1/A2 datasets (de, en) from the attached word lists.

- splits slash-joined entries into single words
- removes section/topic headers
- removes exact repeated headwords (source order is kept)
- gives every word one example sentence (reusing the earlier A1 sentences
  where the headword is unchanged, otherwise generating one)
- rescans the user's `languages/<Language>/<Level>` folders by filename,
  copies only filename-matched images into assets/images/<lang>/<level>/
- leaves `image: null` when no filename matches
- purges the old word images and the old round artwork
- keeps the existing local audio files and reuses a recording only when the
  same word (and sentence) still exists; other entries use the existing
  browser TTS fallback.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LANG_ROOT = ROOT.parent / "languages"

ATTACH_DIR = Path(os.environ.get("LANG_ATTACH_DIR", ".cloud-attachments"))
ATTACH = {
    "de_a1": ATTACH_DIR / "64e44d1600c85e72581e01e3a52d08032b4b24fc62a74c4e1b9fd8dc7cc62e62.txt",
    "de_a2": ATTACH_DIR / "2a8cd333900c615c209476ffd3f64054f9c2e30900727da5db9c6491ec4e8a0f.txt",
    "en_a1": ATTACH_DIR / "3257b35a9b29bde2c8686ca0c6d9e413178041091ab64e27c2696e6bc29246d0.txt",
    "en_a2": ATTACH_DIR / "ad751f8b1c6f06056febc1ff6b27e2a8a03117c227f49ab60a88420895525fc1.txt",
}
FOLDERS = {
    "de_a1": LANG_ROOT / "Deutsch" / "A1",
    "de_a2": LANG_ROOT / "Deutsch" / "A2",
    "en_a1": LANG_ROOT / "English" / "A1",
    "en_a2": LANG_ROOT / "English" / "A2",
}
OUT_FILES = {
    "de_a1": ROOT / "data" / "vocabulary_de_a1.json",
    "de_a2": ROOT / "data" / "vocabulary_de_a2.json",
    "en_a1": ROOT / "data" / "vocabulary_en_a1.json",
    "en_a2": ROOT / "data" / "vocabulary_en_a2.json",
}
META = {
    "de_a1": {"language": "de", "languageName": "German", "nativeName": "Deutsch", "flag": "DE", "level": "a1"},
    "de_a2": {"language": "de", "languageName": "German", "nativeName": "Deutsch", "flag": "DE", "level": "a2"},
    "en_a1": {"language": "en", "languageName": "English", "nativeName": "English", "flag": "GB-US", "level": "a1"},
    "en_a2": {"language": "en", "languageName": "English", "nativeName": "English", "flag": "GB-US", "level": "a2"},
}

# ---------------------------------------------------------------- raw parsing

DE_A1_HEADER_START = 586  # "Grüße" and the following course-outline headings


def read_rows(key: str) -> list[tuple[int, str]]:
    rows: list[tuple[int, str]] = []
    for line in (ROOT / ATTACH[key]).read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        match = re.match(r"^\s*(\d+)\.\s*\t?(.*)$", line)
        if not match:
            continue
        number = int(match.group(1))
        word = match.group(2).strip()
        if key == "de_a1" and number >= DE_A1_HEADER_START:
            continue
        if word:
            rows.append((number, word))
    return rows


# --------------------------------------------------------------- word cleanup

DE_OVERRIDES = {
    "de_a1": {
        "das fisch": "der Fisch",
        "die jahrszeiten": "die Jahreszeiten",
        "die e-mail": "die E-Mail",
        "die s-bahn": "die S-Bahn",
        "die autobahn": "die Autobahn",
        "der": "der",
        "die": "die",
        "gegen": "gegen",
        "in": "in",
        "mit": "mit",
        "nach": "nach",
        "ohne": "ohne",
        "seit": "seit",
        "über": "über",
        "um": "um",
        "unter": "unter",
        "von": "von",
        "vor": "vor",
    },
    "de_a2": {
        "det mut": "der Mut",
        "der halbschwester": "die Halbschwester",
        "der deutscher": "der Deutsche",
        "der angestellter": "der Angestellte",
        "der auszubildender": "der Auszubildende",
        "selbslos": "selbstlos",
        "die bangen": "das Bangen",
        "behandlung": "die Behandlung",
        "die ec-karte": "die EC-Karte",
        "die  nervösität": "die Nervosität",
        "das deutschland": "Deutschland",
        "das österreich": "Österreich",
        "das luxemburg": "Luxemburg",
        "das europa": "Europa",
        "das spanien": "Spanien",
        "das frankreich": "Frankreich",
        "das griechenland": "Griechenland",
        "das polen": "Polen",
        "das russland": "Russland",
        "das italien": "Italien",
        "das deutsch": "Deutsch",
        "das englisch": "Englisch",
        "das französisch": "Französisch",
        "das italienisch": "Italienisch",
        "das spanisch": "Spanisch",
        "das arabisch": "Arabisch",
        "das persisch": "Persisch",
        "das polnisch": "Polnisch",
        "das russisch": "Russisch",
        "das chinesisch": "Chinesisch",
        "das japanisch": "Japanisch",
        "das portugiesisch": "Portugiesisch",
    },
}

EN_OVERRIDES = {
    "en_a1": {},
    "en_a2": {
        "intressed": "interested",
        "furtunate": "fortunate",
        "torchid": "orchid",
        "trainforest": "rainforest",
        "polish": "Polish",
        "(up) for sale": "up for sale",
        "crime fiction": "crime fiction",
        "mystery": "mystery",
        "clue": "clue",
        "suspect": "suspect",
        "investigate": "investigate",
        "the internet": "the internet",
        "first name": "first name",
        "given name": "given name",
        "forename": "forename",
        "surname": "surname",
        "family name": "family name",
        "last name": "last name",
        "maiden name": "maiden name",
        "married name": "married name",
        "middle name": "middle name",
        "middle initial": "middle initial",
        "full name": "full name",
        "legal name": "legal name",
        "nickname": "nickname",
        "alias": "alias",
        "pen name": "pen name",
        "pseudonym": "pseudonym",
        "stage name": "stage name",
        "username": "username",
        "handle": "handle",
        "namesake": "namesake",
        "shot": "shot",
        "flu shot": "flu shot",
    },
}

DE_LOWER_WORDS = {
    "Der", "Die", "Gegen", "In", "Mit", "Nach", "Ohne", "Seit", "Über",
    "Um", "Unter", "Von", "Vor",
}

DE_ARTICLE_RE = re.compile(
    r"^(der|die|das|den|dem|des|ein|eine|einen|einem|einer|kein|keine)\s+(.+)$",
    re.IGNORECASE,
)


def collapse(word: str) -> str:
    return re.sub(r"\s+", " ", word.replace("\u00a0", " ")).strip()


def clean_one(key: str, word: str) -> str:
    word = collapse(word)
    lang = key[:2]
    overrides = DE_OVERRIDES.get(key, {}) if lang == "de" else EN_OVERRIDES.get(key, {})
    low = word.lower()
    if low in overrides:
        return overrides[low]
    if lang == "de":
        if word in DE_LOWER_WORDS:
            return word[0].lower() + word[1:]
        match = DE_ARTICLE_RE.match(word)
        if match:
            article, rest = match.group(1).lower(), match.group(2)
            return f"{article} {rest[0].upper() + rest[1:]}"
    if key == "en_a2":
        # Words that were capitalised in the source but are common nouns.
        common = {
            "Crime fiction", "Mystery", "Clue", "Suspect", "Investigate",
            "First name", "Given name", "Forename", "Surname", "Family name",
            "Last name", "Maiden name", "Married name", "Middle name",
            "Middle initial", "Full name", "Legal name", "Nickname", "Alias",
            "Pen name", "Pseudonym", "Stage name", "Username", "Handle",
            "Namesake", "Shot", "Flu shot",
        }
        if word in common:
            return word[0].lower() + word[1:]
    return word


def clean_words(key: str) -> tuple[list[str], list[dict]]:
    words: list[str] = []
    repeats: list[dict] = []
    seen: dict[str, int] = {}
    for number, raw in read_rows(key):
        # Split slash-joined entries ("fall / autumn") into separate words.
        pieces = [p.strip() for p in re.split(r"\s*/\s*", raw) if p.strip()]
        cleaned_pieces: list[str] = []
        for piece in pieces:
            if key == "en_a2" and piece.lower() == "initialsbackground":
                cleaned_pieces.extend(["initials", "background"])
            else:
                cleaned_pieces.append(clean_one(key, piece))
        for word in cleaned_pieces:
            if not word:
                continue
            lookup = word.lower()
            if lookup in seen:
                repeats.append({"word": word, "firstNumber": seen[lookup], "repeatNumber": number})
                continue
            seen[lookup] = number
            words.append(word)
    return words, repeats


# ------------------------------------------------------------- sentence maker

EN_OLD_CHAINED = {
    "bye": "We say bye when we leave.",
    "good morning": "I say good morning to my teacher.",
    "OK": "Everything is OK now.",
    "wrong": "Your answer is wrong.",
    "true": "This story is true.",
    "sure": "I am sure about that.",
    "of course": "Of course I can help you.",
    "fine": "I feel fine today.",
    "fall": "Leaves fall from the trees.",
    "autumn": "Autumn is my favorite season.",
}

DE_NONVERBS_ENDING_EN = {
    "offen", "eigen", "eben", "oben", "unten", "innen", "außen", "hinten",
    "neben", "gegen", "zwischen", "wegen", "trocken", "geschlossen",
    "gestorben", "verboten", "zufrieden", "unzufrieden", "geschieden",
    "morgen", "gestern", "geboren", "allein", "klein", "fein", "rein",
    "verwandt", "verlobt", "verheiratet", "erleichtert", "geöffnet",
    "verschieden",
}

DE_PLURAL_NOUNS = {
    "die eltern", "die großeltern", "die geschwister", "die enkelkinder",
    "die schwiegereltern", "die papiere", "die leute", "die möbel",
    "die ferien", "die usa", "die lebensmittel", "die schritte",
    "die spaghetti", "die pommes frites",
}

DE_MODAL_VERBS = {"können", "müssen", "wollen", "mögen", "möchten", "dürfen", "sollen"}

DE_CLASSROOM = [
    "Wir schreiben das Wort „{word}“ an die Tafel.",
    "Kannst du das Wort „{word}“ buchstabieren?",
    "Heute lernen wir das Wort „{word}“.",
    "Lies das Wort „{word}“ laut vor.",
    "Das Wort „{word}“ steht auf der Liste.",
    "Ich schreibe das Wort „{word}“ in mein Heft.",
]

EN_CLASSROOM = [
    "The word “{word}” is on the board.",
    "Please read “{word}” aloud.",
    "Can you spell “{word}”?",
    "Today we learn the word “{word}”.",
    "Write “{word}” in your notebook.",
    "Our teacher said “{word}” again.",
    "I wrote “{word}” on the list.",
    "Look at the word “{word}”.",
]

EN_PHRASES = {
    "have to": "I have to go now.",
    "used to": "I used to live here.",
    "take care": "Please take care of your bag.",
    "up for sale": "The house is up for sale.",
    "a.m.": "The train leaves at seven a.m.",
    "p.m.": "We meet at three p.m.",
}

# Bare verbs in the A2 English list (source lines without "to").
EN_BARE_VERBS = {
    "act", "affect", "analyze", "apply", "arrange", "avoid", "beat", "behave",
    "blow", "boil", "burn", "cause", "collect", "connect", "consider",
    "control", "cover", "depend", "destroy", "develop", "dry", "exist",
    "expect", "express", "fight", "fix", "greet", "carry out", "look", "stop",
    "disappear", "name", "raise", "react", "realize", "recognize",
    "recommend", "record", "refer", "remove", "replace", "report", "respond",
    "rise", "sail", "save", "seem", "shake", "shout", "sign", "ski", "star",
    "steal", "suppose", "text", "tie", "notice", "attend", "attack", "provide",
    "search", "keep", "pull", "push", "hold", "identify", "involve", "joke",
    "knock", "lead", "lift", "light", "link", "lock", "mark", "matter",
    "mention", "mind", "number", "organize", "own", "pack", "photograph",
    "predict", "present", "prevent", "print", "promise", "race", "shut",
    "guide", "kill", "set", "park", "apply", "behave", "dance", "taste",
    "order", "serve", "fry", "hunt", "ride", "brush", "look", "describe",
    "appear", "show", "hide", "fish", "begin", "end", "relax", "smoke",
    "celebrate", "live", "move", "accomplish", "measure", "increase",
    "decrease", "tip", "hire", "fire", "earn", "quit", "exercise", "hike",
    "score", "win", "lose", "practice", "go in", "go out", "get in",
    "get out", "turn up", "turn down", "go up", "go down", "get on",
    "get off", "put down", "pick up", "come in", "grow up", "find out",
    "get up", "hurry up", "throw out", "calm down", "slow down",
    "look around", "turn around", "get back", "look up", "let in",
    "try on", "switch on", "switch off", "wake up", "pick", "plant", "water",
    "grow", "produce", "feed", "deal with",
}

DE_WEATHER_VERBS = {
    "regnen": "Es wird heute regnen.",
    "scheinen": "Die Sonne wird heute scheinen.",
    "schneien": "Es wird heute schneien.",
}

EN_MONTHS = {
    "January", "February", "March", "April", "May", "June", "July", "August",
    "September", "October", "November", "December",
}
EN_DAYS = {
    "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
}


def de_is_verb(word: str) -> bool:
    low = word.lower()
    if word.startswith("sich "):
        return True
    if " " in word:
        parts = low.split()
        return parts[-1].endswith(("en", "eln", "ern")) or word in {"Rad fahren"}
    if any(ch.isupper() for ch in word):
        return False
    if low in DE_NONVERBS_ENDING_EN:
        return False
    return low.endswith(("en", "eln", "ern"))


def de_sentence(word: str, idx: int) -> str:
    low = word.lower()
    if de_is_verb(word):
        if word.startswith("sich "):
            rest = word[5:]
            return f"Ich will mich heute {rest}."
        if low in DE_WEATHER_VERBS:
            return DE_WEATHER_VERBS[low]
        if low in DE_MODAL_VERBS:
            return f"Heute üben wir das Verb „{word}“."
        if low == "sein":
            return "Ich möchte höflich sein."
        if low == "haben":
            return "Ich möchte Zeit haben."
        if low == "werden":
            return "Ich möchte fit werden."
        if low in {"tun", "lassen"}:
            return f"Ich will das {low}."
        return f"Ich will heute {word}."
    if DE_ARTICLE_RE.match(word):
        if low in DE_PLURAL_NOUNS:
            return f"Das sind {word}."
        frames = ["Hier ist {word}.", "Das ist {word}.", "Auf dem Bild ist {word}."]
        return frames[idx % len(frames)].format(word=word)
    if word[:1].isupper():
        frames = ["Das ist {word}.", "Heute sprechen wir über {word}."]
        return frames[idx % len(frames)].format(word=word)
    return DE_CLASSROOM[idx % len(DE_CLASSROOM)].format(word=word)


def en_sentence(word: str, idx: int) -> str:
    low = word.lower()
    if low in EN_PHRASES:
        return EN_PHRASES[low]
    if word.startswith("to "):
        rest = word[3:]
        special = {
            "be": "I want to be ready.",
            "have": "I want to have time.",
            "do": "I want to do it.",
            "make": "I want to make a cake.",
            "say": "I want to say something.",
            "get": "I want to get a ticket.",
            "take": "I want to take a photo.",
            "give": "I want to give a gift.",
            "put": "I want to put it here.",
            "look": "I want to look at the sky.",
            "watch": "I want to watch a film.",
            "listen": "I want to listen to music.",
            "wait": "I want to wait here.",
        }
        if rest in special:
            return special[rest]
        frames = ["I want to {rest}.", "I need to {rest}.", "Do you want to {rest}?",
                  "I like to {rest}."]
        return frames[idx % len(frames)].format(rest=rest)
    if low in EN_BARE_VERBS or word in EN_BARE_VERBS:
        frames = ["I can {word}.", "We should {word}.", "Please {word} now."]
        return frames[idx % len(frames)].format(word=word)
    if word in EN_MONTHS:
        return f"My birthday is in {word}."
    if word in EN_DAYS:
        return f"We meet on {word}."
    if word[:1].isupper():
        return f"We learn about {word} in class."
    return EN_CLASSROOM[idx % len(EN_CLASSROOM)].format(word=word)


# ---------------------------------------------------------------- image match

DE_ART = re.compile(r"^(der|die|das|den|dem|des|ein|eine|einen|einem|einer|kein|keine)\s+", re.I)
EN_ART = re.compile(r"^(the|a|an)\s+", re.I)


def variants(value: str) -> set[str]:
    s = unicodedata.normalize("NFKC", value).lower()
    s = s.replace("ß", "ss").replace("’", "'").replace("‘", "'")
    s = re.sub(r"[\(\)\[\]\{\}]", " ", s)
    s = re.sub(r"[^0-9a-zäöüß]+", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    out = {s, s.replace(" ", "")}
    t = s.replace("ä", "ae").replace("ö", "oe").replace("ü", "ue")
    out |= {t, t.replace(" ", "")}
    d = s.replace("ä", "a").replace("ö", "o").replace("ü", "u")
    out |= {d, d.replace(" ", "")}
    return {x for x in out if x}


def candidates(word: str, lang: str) -> list[str]:
    w = collapse(word)
    cands = [w]
    if lang == "de":
        cands.append(DE_ART.sub("", w))
        if w.lower().startswith("sich "):
            cands.append(w[5:])
            cands.append(DE_ART.sub("", w[5:]))
    else:
        for pre in ("to ", "the ", "a ", "an "):
            if w.lower().startswith(pre):
                cands.append(w[len(pre):])
        cands.append(EN_ART.sub("", w))
    cands += [re.sub(r"^\([^)]*\)\s*", "", c) for c in list(cands)]
    seen: set[str] = set()
    out: list[str] = []
    for c in cands:
        c = c.strip()
        if c and c.lower() not in seen:
            seen.add(c.lower())
            out.append(c)
    return out


def build_file_map(folder: Path) -> dict[str, list[str]]:
    mapping: dict[str, list[str]] = {}
    for name in sorted(os.listdir(folder)):
        if not (folder / name).is_file():
            continue
        stem = os.path.splitext(name)[0]
        clean = re.sub(r"_[0-9a-f]{6}$", "", stem)
        for key in variants(clean):
            mapping.setdefault(key, []).append(name)
    return mapping


def pick_file(files: list[str], candidate: str) -> str:
    def stem(name: str) -> str:
        return re.sub(r"_[0-9a-f]{6}$", "", os.path.splitext(name)[0])
    exact = [f for f in files if stem(f) == candidate]
    if exact:
        return sorted(exact)[0]
    exact_low = [f for f in files if stem(f).lower() == candidate.lower()]
    if exact_low:
        return sorted(exact_low)[0]
    plain = [f for f in files if stem(f) == os.path.splitext(f)[0]]
    if plain:
        return sorted(plain)[0]
    return sorted(files)[0]


def match_image(word: str, lang: str, file_map: dict[str, list[str]]) -> str | None:
    for candidate in candidates(word, lang):
        for key in variants(candidate):
            if key in file_map:
                return pick_file(file_map[key], candidate)
    return None


def slugify(word: str) -> str:
    text = unicodedata.normalize("NFKD", word.lower()).encode("ascii", "ignore").decode("ascii")
    text = re.sub(r"[^a-z0-9]+", "-", text).strip("-")
    return text or "word"


# ------------------------------------------------------------------ old data

def load_old() -> dict[str, dict[str, dict]]:
    out: dict[str, dict[str, dict]] = {"de": {}, "en": {}}
    sources = {
        "de": [("data/vocabulary_578.json", False), ("data/vocabulary_de_a1.json", True), ("data/vocabulary_de_a2.json", True)],
        "en": [("data/vocabulary_en.json", False), ("data/vocabulary_en_a1.json", True), ("data/vocabulary_en_a2.json", True)],
    }
    for lang, files in sources.items():
        for rel, audio_only in files:
            path = ROOT / rel
            if not path.exists():
                continue
            data = json.loads(path.read_text(encoding="utf-8"))
            for entry in data.get("entries", []):
                # Re-running the import keeps sentences only where the earlier
                # recording is still attached; generated placeholders are rebuilt.
                if audio_only and not (entry.get("audioWord") or entry.get("audioSentence")):
                    continue
                out[lang].setdefault(entry["word"].lower(), entry)
    return out


# ---------------------------------------------------------------------- main

def main() -> int:
    old = load_old()
    # Purge legacy word images and legacy round artwork.
    images_root = ROOT / "assets" / "images"
    if images_root.exists():
        shutil.rmtree(images_root)
    images_root.mkdir(parents=True, exist_ok=True)
    rounds_root = ROOT / "frontend" / "assets" / "rounds"
    if rounds_root.exists():
        shutil.rmtree(rounds_root)
    legacy_round_map = ROOT / "frontend" / "js" / "round-images.js"
    if legacy_round_map.exists():
        legacy_round_map.unlink()
    for manifest in ("data/image_manifest.json", "data/image_manifest_en.json"):
        path = ROOT / manifest
        if path.exists():
            path.unlink()

    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    summary = {}
    for key in ("de_a1", "de_a2", "en_a1", "en_a2"):
        lang = key[:2]
        level = key[3:]
        folder = FOLDERS[key]
        if not folder.is_dir():
            raise SystemExit(f"missing language folder: {folder}")
        words, repeats = clean_words(key)
        file_map = build_file_map(folder)
        out_dir = images_root / lang / level
        out_dir.mkdir(parents=True, exist_ok=True)
        entries = []
        matched = 0
        for idx, word in enumerate(words, start=1):
            source_file = match_image(word, lang, file_map)
            image_rel = None
            if source_file:
                src = folder / source_file
                ext = Path(source_file).suffix.lower()
                if ext not in {".jpg", ".jpeg", ".png", ".webp", ".gif"}:
                    ext = ".webp"
                dest_name = f"{idx:03d}-{slugify(word)}{ext}"
                shutil.copy2(src, out_dir / dest_name)
                image_rel = f"assets/images/{lang}/{level}/{dest_name}"
                matched += 1
            old_entry = old[lang].get(word.lower())
            sentence = None
            audio_word = None
            audio_sentence = None
            if old_entry:
                old_sentence = str(old_entry.get("sentence") or "").strip()
                if word in EN_OLD_CHAINED:
                    sentence = EN_OLD_CHAINED[word]
                elif lang == "en" and re.search(r"[.!?]\s+[A-Z]", old_sentence) and not old_sentence.startswith("Mr."):
                    sentence = None
                elif old_sentence:
                    sentence = old_sentence
                if sentence == old_sentence:
                    if old_entry.get("audioWord") and (ROOT / old_entry["audioWord"]).exists():
                        audio_word = old_entry["audioWord"]
                    if old_entry.get("audioSentence") and (ROOT / old_entry["audioSentence"]).exists():
                        audio_sentence = old_entry["audioSentence"]
                else:
                    if old_entry.get("audioWord") and (ROOT / old_entry["audioWord"]).exists():
                        audio_word = old_entry["audioWord"]
            if not sentence:
                sentence = de_sentence(word, idx) if lang == "de" else en_sentence(word, idx)
            entries.append({
                "index": idx,
                "number": f"{idx}.",
                "word": word,
                "sentence": sentence,
                "imageQuery": level.upper(),
                "imageSearchUrl": None,
                "image": image_rel,
                "imageSource": "languages-folder" if image_rel else None,
                "imageCredit": source_file if image_rel else None,
                "imageLicense": None,
                "imageCreditUrl": None,
                "audioWord": audio_word,
                "audioSentence": audio_sentence,
            })
        total = len(entries)
        total_rounds = (total + 9) // 10
        payload = {
            "version": "1.0.0",
            **META[key],
            "levelLabel": level.upper(),
            "totalEntries": total,
            "defaultRoundSize": 10,
            "totalRounds": total_rounds,
            "generatedAt": now,
            "source": {
                "folder": str(folder.relative_to(ROOT.parent)).replace("\\", "/"),
                "file": ATTACH[key],
                "wordCount": total,
            },
            "repeatedHeadwords": repeats,
            "rounds": [
                {"round": r + 1, "from": r * 10 + 1, "to": min(r * 10 + 10, total),
                 "count": min(10, total - r * 10)}
                for r in range(total_rounds)
            ],
            "imageStats": {"matched": matched, "missing": total - matched, "total": total},
            "audioStats": {
                "words": sum(1 for e in entries if e["audioWord"]),
                "sentences": sum(1 for e in entries if e["audioSentence"]),
                "missing": sum(1 for e in entries if not e["audioWord"] or not e["audioSentence"]),
            },
            "entries": entries,
        }
        OUT_FILES[key].write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
        summary[key] = {"words": total, "matched": matched, "missing": total - matched,
                        "repeats": len(repeats), "rounds": total_rounds}
        print(key, summary[key])

    # Remove the superseded two-language dataset files.
    for legacy in ("data/vocabulary_578.json", "data/vocabulary_en.json"):
        path = ROOT / legacy
        if path.exists():
            path.unlink()
    print(json.dumps(summary, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
