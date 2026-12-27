"""SQLite persistence layer for Ur LangLab.

Each language and level keeps its own database file so progress, mistakes,
starred words and round results never collide:

    data/progress.db             German A1
    data/progress_de_a2.db       German A2
    data/progress_en.db          English A1
    data/progress_en_a2.db       English A2
"""
from __future__ import annotations

import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB_PATHS = {
    "de_a1": ROOT / "data" / "progress.db",
    "de_a2": ROOT / "data" / "progress_de_a2.db",
    "en_a1": ROOT / "data" / "progress_en.db",
    "en_a2": ROOT / "data" / "progress_en_a2.db",
}

_local = threading.local()

SCHEMA = """
CREATE TABLE IF NOT EXISTS attempts (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    entry_id   INTEGER NOT NULL,
    mode       TEXT    NOT NULL,
    correct    INTEGER NOT NULL,
    used_help  INTEGER NOT NULL DEFAULT 0,
    round_no   INTEGER,
    created_at TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attempts_entry ON attempts(entry_id);

CREATE TABLE IF NOT EXISTS word_state (
    entry_id  INTEGER PRIMARY KEY,
    marked    INTEGER NOT NULL DEFAULT 0,
    mistake   INTEGER NOT NULL DEFAULT 0,
    seen      INTEGER NOT NULL DEFAULT 0,
    correct   INTEGER NOT NULL DEFAULT 0,
    wrong     INTEGER NOT NULL DEFAULT 0,
    last_seen TEXT
);

CREATE TABLE IF NOT EXISTS round_results (
    round_no      INTEGER PRIMARY KEY,
    round_size    INTEGER NOT NULL,
    score         INTEGER NOT NULL,
    total         INTEGER NOT NULL,
    without_help  INTEGER NOT NULL,
    completed_at  TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def db_path(lang: str) -> Path:
    return DB_PATHS.get(lang, DB_PATHS["de_a1"])


def connect(lang: str = "de") -> sqlite3.Connection:
    """One connection per thread and language (sync endpoints run in a threadpool)."""
    pool = getattr(_local, "conns", None)
    if pool is None:
        pool = {}
        _local.conns = pool
    conn = pool.get(lang)
    if conn is None:
        path = db_path(lang)
        path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        pool[lang] = conn
    return conn


def init_db(lang: str = "de") -> None:
    conn = connect(lang)
    conn.executescript(SCHEMA)
    conn.commit()


def touch_word(entry_id: int, *, lang: str = "de", marked: int | None = None,
               mistake: int | None = None, seen: bool = False,
               correct: bool | None = None) -> None:
    conn = connect(lang)
    conn.execute(
        "INSERT INTO word_state (entry_id) VALUES (?) ON CONFLICT(entry_id) DO NOTHING",
        (entry_id,),
    )
    if marked is not None:
        conn.execute("UPDATE word_state SET marked=? WHERE entry_id=?", (1 if marked else 0, entry_id))
    if mistake is not None:
        conn.execute("UPDATE word_state SET mistake=? WHERE entry_id=?", (1 if mistake else 0, entry_id))
    if seen:
        conn.execute(
            "UPDATE word_state SET seen=seen+1, last_seen=? WHERE entry_id=?", (now(), entry_id)
        )
    if correct is True:
        conn.execute("UPDATE word_state SET correct=correct+1 WHERE entry_id=?", (entry_id,))
    elif correct is False:
        conn.execute("UPDATE word_state SET wrong=wrong+1 WHERE entry_id=?", (entry_id,))
    conn.commit()


def record_attempt(entry_id: int, mode: str, correct: bool, used_help: bool,
                   round_no: int | None, lang: str = "de") -> None:
    conn = connect(lang)
    conn.execute(
        "INSERT INTO attempts (entry_id, mode, correct, used_help, round_no, created_at) "
        "VALUES (?,?,?,?,?,?)",
        (entry_id, mode, 1 if correct else 0, 1 if used_help else 0, round_no, now()),
    )
    conn.commit()
    touch_word(entry_id, lang=lang, seen=True, correct=correct)
    # A wrong answer or an answer that needed help becomes a Mistake Word.
    if not correct or used_help:
        conn.execute(
            "INSERT INTO word_state (entry_id, mistake) VALUES (?,1) "
            "ON CONFLICT(entry_id) DO UPDATE SET mistake=1",
            (entry_id,),
        )
        conn.commit()
    elif correct and not used_help:
        conn.execute("UPDATE word_state SET mistake=0 WHERE entry_id=?", (entry_id,))
        conn.commit()


def set_marked(entry_id: int, marked: bool, lang: str = "de") -> None:
    conn = connect(lang)
    conn.execute(
        "INSERT INTO word_state (entry_id, marked) VALUES (?,?) "
        "ON CONFLICT(entry_id) DO UPDATE SET marked=excluded.marked",
        (entry_id, 1 if marked else 0),
    )
    conn.commit()


def save_round(round_no: int, round_size: int, score: int, total: int, without_help: int,
               lang: str = "de") -> None:
    conn = connect(lang)
    conn.execute(
        "INSERT INTO round_results (round_no, round_size, score, total, without_help, completed_at) "
        "VALUES (?,?,?,?,?,?) "
        "ON CONFLICT(round_no) DO UPDATE SET score=excluded.score, total=excluded.total, "
        "without_help=MAX(round_results.without_help, excluded.without_help), "
        "completed_at=excluded.completed_at, round_size=excluded.round_size",
        (round_no, round_size, score, total, without_help, now()),
    )
    conn.commit()


def round_results(lang: str = "de") -> dict[int, dict]:
    rows = connect(lang).execute("SELECT * FROM round_results").fetchall()
    return {row["round_no"]: dict(row) for row in rows}


def word_state(lang: str = "de") -> dict[int, dict]:
    rows = connect(lang).execute("SELECT * FROM word_state").fetchall()
    return {row["entry_id"]: dict(row) for row in rows}


def stats(lang: str = "de") -> dict:
    conn = connect(lang)
    row = conn.execute(
        "SELECT COUNT(*) AS attempts, COALESCE(SUM(correct),0) AS correct, "
        "COALESCE(SUM(used_help),0) AS helped FROM attempts"
    ).fetchone()
    state = conn.execute(
        "SELECT COALESCE(SUM(marked),0) AS marked, COALESCE(SUM(mistake),0) AS mistakes, "
        "COALESCE(SUM(seen>0),0) AS seen FROM word_state"
    ).fetchone()
    rounds_done = conn.execute("SELECT COUNT(*) AS n FROM round_results").fetchone()["n"]
    return {
        "attempts": row["attempts"],
        "correct": row["correct"],
        "helped": row["helped"],
        "withoutHelp": row["correct"] - row["helped"] if row["helped"] else row["correct"],
        "marked": state["marked"],
        "mistakes": state["mistakes"],
        "seen": state["seen"],
        "roundsCompleted": rounds_done,
    }


def clear_mistakes(lang: str = "de") -> int:
    conn = connect(lang)
    cur = conn.execute("UPDATE word_state SET mistake=0 WHERE mistake=1")
    conn.commit()
    return cur.rowcount


def reset_all(lang: str = "de") -> None:
    init_db(lang)
    conn = connect(lang)
    conn.executescript(
        "DELETE FROM attempts; DELETE FROM round_results; "
        "UPDATE word_state SET mistake=0, seen=0, correct=0, wrong=0, last_seen=NULL;"
    )
    conn.commit()


def reset_everywhere() -> None:
    """Clear progress in every persisted language + level scope."""
    for key in DB_PATHS:
        reset_all(key)
