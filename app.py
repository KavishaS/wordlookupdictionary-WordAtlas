#!/usr/bin/env python3
r"""
WordAtlas — FastAPI + SQLite + Jinja2 Backend
Explore · Learn · Discover

Run:
    uvicorn app:app --host 127.0.0.1 --port 8000 --reload
    # or: python app.py
    # or: .\start.ps1

Interactive API documentation:
    http://127.0.0.1:8000/docs
"""

from __future__ import annotations

import datetime as dt
import json
import sqlite3
import threading
import urllib.parse
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent
SCHEMA_PATH = BASE_DIR / "sql" / "schema.sql"
TEMPLATES_DIR = BASE_DIR / "templates"
ASSETS_DIR = BASE_DIR / "assets"
DB_PATH = BASE_DIR / "wordatlas.db"

UPSTREAM_API = "https://api.dictionaryapi.dev/api/v2/entries/en/"
MAX_HISTORY = 50
CACHE_TTL_SECONDS = 60 * 60 * 24 * 7  # 7 days

DB_LOCK = threading.Lock()

WORD_OF_THE_DAY_POOL: list[dict[str, str]] = [
    {
        "word": "serendipity",
        "phonetic": "/ˌsɛrənˈdɪpɪti/",
        "pos": "noun",
        "definition": "Finding valuable or delightful things unexpectedly by chance.",
    },
    {
        "word": "ephemeral",
        "phonetic": "/ɪˈfɛmərəl/",
        "pos": "adjective",
        "definition": "Lasting for a very short time; fleeting and transitory.",
    },
    {
        "word": "eloquent",
        "phonetic": "/ˈɛləkwənt/",
        "pos": "adjective",
        "definition": "Fluent, persuasive, and expressive in speaking or writing.",
    },
    {
        "word": "resilience",
        "phonetic": "/rɪˈzɪljəns/",
        "pos": "noun",
        "definition": "The capacity to recover quickly and adapt through difficulty.",
    },
    {
        "word": "pragmatic",
        "phonetic": "/præɡˈmætɪk/",
        "pos": "adjective",
        "definition": "Dealing with things sensibly and realistically in a practical way.",
    },
    {
        "word": "lucid",
        "phonetic": "/ˈluːsɪd/",
        "pos": "adjective",
        "definition": "Expressed clearly and easy to understand; bright and luminous.",
    },
    {
        "word": "catalyst",
        "phonetic": "/ˈkætəlɪst/",
        "pos": "noun",
        "definition": "A person or event that precipitates rapid, meaningful change.",
    },
    {
        "word": "ubiquitous",
        "phonetic": "/juːˈbɪkwɪtəs/",
        "pos": "adjective",
        "definition": "Present, appearing, or found everywhere at once.",
    },
    {
        "word": "nuance",
        "phonetic": "/ˈnjuːɑːns/",
        "pos": "noun",
        "definition": "A subtle distinction or shade of meaning, tone, or expression.",
    },
    {
        "word": "zenith",
        "phonetic": "/ˈziːnɪθ/",
        "pos": "noun",
        "definition": "The highest point reached by a celestial body, effort, or career.",
    },
]

EXPLORE_ITEMS: list[dict[str, str]] = [
    {"word": "luminous", "pos": "adjective", "hint": "radiating bright light"},
    {"word": "cascade", "pos": "verb", "hint": "flow down in stages"},
    {"word": "paradox", "pos": "noun", "hint": "self-contradicting truth"},
    {"word": "empathy", "pos": "noun", "hint": "sharing another's feeling"},
    {"word": "swiftly", "pos": "adverb", "hint": "with great speed"},
    {"word": "tenacious", "pos": "adjective", "hint": "firmly persistent"},
    {"word": "innovate", "pos": "verb", "hint": "introduce new ideas"},
    {"word": "solitude", "pos": "noun", "hint": "peaceful aloneness"},
]

SUGGEST_SEED_WORDS: list[str] = [
    "serendipity",
    "ephemeral",
    "eloquent",
    "resilience",
    "pragmatic",
    "lucid",
    "catalyst",
    "ubiquitous",
    "nuance",
    "zenith",
    "luminous",
    "cascade",
    "paradox",
    "empathy",
    "swiftly",
    "tenacious",
    "innovate",
    "solitude",
    "benevolent",
    "candid",
    "clarity",
    "compassion",
    "curiosity",
    "diligent",
    "euphoria",
    "fortitude",
    "harmony",
    "insight",
    "jubilant",
    "kindle",
    "lexicon",
    "meticulous",
    "nostalgia",
    "optimism",
    "perseverance",
    "quintessential",
    "radiant",
    "sonder",
    "tranquil",
    "vivid",
    "wanderlust",
]


# =============================================================================
# Pydantic Models
# =============================================================================


class SavedWordIn(BaseModel):
    word: str = Field(..., min_length=1, max_length=120)
    phonetic: str = Field(default="", max_length=120)
    pos: str = Field(default="", max_length=60)
    definition: str = Field(default="", max_length=500)


class StatsResponse(BaseModel):
    totalLookups: int
    cacheHits: int
    uniqueWords: int
    savedWords: int
    cachedWords: int
    backend: str = "FastAPI + SQLite"


class LookupResponse(BaseModel):
    word: str
    cached: bool
    entries: list[dict[str, Any]]


# =============================================================================
# Database Helpers
# =============================================================================


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=10, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    schema_sql = SCHEMA_PATH.read_text(encoding="utf-8")
    with DB_LOCK:
        with get_conn() as conn:
            conn.executescript(schema_sql)
            conn.commit()


def now_ts() -> int:
    return int(dt.datetime.now(dt.timezone.utc).timestamp())


def today_iso() -> str:
    return dt.date.today().isoformat()


def extract_summary(entry: dict[str, Any]) -> tuple[str, str, str, str]:
    word = str(entry.get("word") or "").strip()
    phonetic = str(entry.get("phonetic") or "").strip()
    if not phonetic:
        for p in entry.get("phonetics") or []:
            if isinstance(p, dict) and str(p.get("text") or "").strip():
                phonetic = str(p.get("text")).strip()
                break
    pos = ""
    definition = ""
    meanings = entry.get("meanings") or []
    if meanings and isinstance(meanings[0], dict):
        pos = str(meanings[0].get("partOfSpeech") or "").strip()
        defs = meanings[0].get("definitions") or []
        if defs and isinstance(defs[0], dict):
            definition = str(defs[0].get("definition") or "").strip()
    return word, phonetic, pos, definition


def compute_stats() -> dict[str, Any]:
    with DB_LOCK:
        with get_conn() as conn:
            unique_words = conn.execute("SELECT COUNT(*) FROM history").fetchone()[0]
            saved_words = conn.execute("SELECT COUNT(*) FROM saved").fetchone()[0]
            cached_words = conn.execute("SELECT COUNT(*) FROM cache").fetchone()[0]
            meta_rows = conn.execute("SELECT key, value FROM meta").fetchall()
            meta = {row["key"]: int(row["value"]) for row in meta_rows}
    return {
        "totalLookups": meta.get("total_lookups", 0),
        "cacheHits": meta.get("cache_hits", 0),
        "uniqueWords": unique_words,
        "savedWords": saved_words,
        "cachedWords": cached_words,
        "backend": "FastAPI + SQLite",
    }


def compute_streak(days_desc: list[str]) -> int:
    if not days_desc:
        return 0
    day_set = set(days_desc)
    cursor = dt.date.today()
    if cursor.isoformat() not in day_set:
        cursor = cursor - dt.timedelta(days=1)
        if cursor.isoformat() not in day_set:
            return 0
    streak = 0
    while cursor.isoformat() in day_set:
        streak += 1
        cursor = cursor - dt.timedelta(days=1)
    return streak


def record_lookup(entry: dict[str, Any], from_cache: bool) -> None:
    word, phonetic, pos, definition = extract_summary(entry)
    if not word:
        return
    key = word.lower()
    ts = now_ts()
    day = today_iso()
    with DB_LOCK:
        with get_conn() as conn:
            conn.execute(
                """
                INSERT INTO history (word_key, word, phonetic, pos, definition, lookup_count, last_looked_up)
                VALUES (?, ?, ?, ?, ?, 1, ?)
                ON CONFLICT(word_key) DO UPDATE SET
                    word = excluded.word,
                    phonetic = CASE WHEN excluded.phonetic != '' THEN excluded.phonetic ELSE history.phonetic END,
                    pos = CASE WHEN excluded.pos != '' THEN excluded.pos ELSE history.pos END,
                    definition = CASE WHEN excluded.definition != '' THEN excluded.definition ELSE history.definition END,
                    lookup_count = history.lookup_count + 1,
                    last_looked_up = excluded.last_looked_up
                """,
                (key, word, phonetic, pos, definition, ts),
            )
            conn.execute(
                """
                INSERT INTO daily_activity (day, lookups)
                VALUES (?, 1)
                ON CONFLICT(day) DO UPDATE SET lookups = daily_activity.lookups + 1
                """,
                (day,),
            )
            conn.execute("UPDATE meta SET value = value + 1 WHERE key = 'total_lookups'")
            if from_cache:
                conn.execute("UPDATE meta SET value = value + 1 WHERE key = 'cache_hits'")
            conn.execute(
                """
                DELETE FROM history
                WHERE word_key NOT IN (
                    SELECT word_key FROM history ORDER BY last_looked_up DESC LIMIT ?
                )
                """,
                (MAX_HISTORY,),
            )
            conn.commit()


def get_daily_word() -> dict[str, str]:
    today = dt.date.today()
    seed = today.year * 10000 + today.month * 100 + today.day
    pick = dict(WORD_OF_THE_DAY_POOL[seed % len(WORD_OF_THE_DAY_POOL)])
    pick["dateLabel"] = today.strftime("%a, %b %d").replace(" 0", " ")
    return pick


# =============================================================================
# FastAPI App & Lifecycle
# =============================================================================


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    async with httpx.AsyncClient(
        timeout=8.0,
        headers={"User-Agent": "WordAtlasFastAPI/2.0"},
    ) as client:
        _app.state.http = client
        yield


app = FastAPI(
    title="WordAtlas API",
    description="Explore · Learn · Discover — FastAPI + SQLite dictionary backend with caching, autocomplete, saved words, and learning insights.",
    version="2.0.0",
    lifespan=lifespan,
)

templates = Jinja2Templates(directory=str(TEMPLATES_DIR))

if ASSETS_DIR.is_dir():
    app.mount("/assets", StaticFiles(directory=str(ASSETS_DIR)), name="assets")


@app.middleware("http")
async def add_no_cache_for_app_files(request: Request, call_next):
    response = await call_next(request)
    path = request.url.path
    if path in ("/", "/style.css", "/index.js") or path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-cache, must-revalidate"
    return response


# =============================================================================
# Pages & Static Root Files
# =============================================================================


@app.get("/", response_class=HTMLResponse, include_in_schema=False)
async def home_page(request: Request):
    return templates.TemplateResponse(
        request=request,
        name="index.html",
        context={
            "brand": "WordAtlas",
            "tagline": "Explore · Learn · Discover",
            "wotd": get_daily_word(),
            "asset_version": "8",
        },
    )


@app.get("/style.css", include_in_schema=False)
async def serve_css():
    return FileResponse(BASE_DIR / "style.css", media_type="text/css; charset=utf-8")


@app.get("/index.js", include_in_schema=False)
async def serve_js():
    return FileResponse(BASE_DIR / "index.js", media_type="text/javascript; charset=utf-8")


@app.get("/favicon.ico", include_in_schema=False)
async def favicon():
    return Response(status_code=204)


# =============================================================================
# REST API Endpoints
# =============================================================================


@app.get("/api/health", tags=["System"])
async def health():
    return {"status": "ok", "app": "WordAtlas", "version": "2.0.0", "stats": compute_stats()}


@app.get("/api/stats", response_model=StatsResponse, tags=["System"])
async def stats():
    return compute_stats()


@app.get("/api/wotd", tags=["Discovery"])
async def word_of_the_day():
    return {"wotd": get_daily_word(), "explore": EXPLORE_ITEMS}


@app.get("/api/suggest", tags=["Discovery"])
async def suggest_words(q: str = Query(default="", max_length=60)):
    prefix = q.strip().lower()
    if not prefix:
        return {"suggestions": SUGGEST_SEED_WORDS[:6]}

    seen: set[str] = set()
    results: list[str] = []

    def push(word: str) -> None:
        key = word.lower()
        if key not in seen and key.startswith(prefix):
            seen.add(key)
            results.append(word)

    with DB_LOCK:
        with get_conn() as conn:
            hist_rows = conn.execute(
                "SELECT word FROM history WHERE word_key LIKE ? ORDER BY lookup_count DESC, last_looked_up DESC LIMIT 6",
                (f"{prefix}%",),
            ).fetchall()
            saved_rows = conn.execute(
                "SELECT word FROM saved WHERE word_key LIKE ? ORDER BY saved_at DESC LIMIT 6",
                (f"{prefix}%",),
            ).fetchall()

    for row in hist_rows:
        push(row["word"])
    for row in saved_rows:
        push(row["word"])
    for seed in SUGGEST_SEED_WORDS:
        push(seed)

    return {"suggestions": results[:7]}


@app.get("/api/lookup", response_model=LookupResponse, tags=["Dictionary"])
async def lookup_word(request: Request, word: str = Query(..., min_length=1, max_length=120)):
    clean_word = word.strip()
    if not clean_word:
        raise HTTPException(status_code=400, detail="Please provide a word to look up.")

    key = clean_word.lower()
    ts = now_ts()

    with DB_LOCK:
        with get_conn() as conn:
            row = conn.execute(
                "SELECT payload, fetched_at FROM cache WHERE word_key = ?", (key,)
            ).fetchone()

    if row and (ts - int(row["fetched_at"]) < CACHE_TTL_SECONDS):
        try:
            data = json.loads(row["payload"])
            if isinstance(data, list) and data:
                record_lookup(data[0], from_cache=True)
                return {
                    "word": data[0].get("word", clean_word),
                    "cached": True,
                    "entries": data,
                }
        except json.JSONDecodeError:
            pass

    url = UPSTREAM_API + urllib.parse.quote(clean_word, safe="")
    http_client: httpx.AsyncClient = request.app.state.http
    try:
        resp = await http_client.get(url)
        if resp.status_code == 404:
            raise HTTPException(
                status_code=404,
                detail=f"No dictionary entry found for '{clean_word}'.",
            )
        resp.raise_for_status()
        data = resp.json()
        if not isinstance(data, list) or not data:
            raise HTTPException(
                status_code=404,
                detail=f"No dictionary entry found for '{clean_word}'.",
            )

        with DB_LOCK:
            with get_conn() as conn:
                conn.execute(
                    """
                    INSERT INTO cache (word_key, payload, fetched_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(word_key) DO UPDATE SET
                        payload = excluded.payload,
                        fetched_at = excluded.fetched_at
                    """,
                    (key, json.dumps(data), ts),
                )
                conn.commit()

        record_lookup(data[0], from_cache=False)
        return {
            "word": data[0].get("word", clean_word),
            "cached": False,
            "entries": data,
        }
    except HTTPException:
        raise
    except (httpx.HTTPError, ValueError):
        if row:
            try:
                stale = json.loads(row["payload"])
                if isinstance(stale, list) and stale:
                    record_lookup(stale[0], from_cache=True)
                    return {
                        "word": stale[0].get("word", clean_word),
                        "cached": True,
                        "entries": stale,
                    }
            except json.JSONDecodeError:
                pass
        raise HTTPException(
            status_code=503,
            detail="Could not reach the dictionary service. Check your internet connection.",
        )


@app.get("/api/insights", tags=["Analytics"])
async def learning_insights():
    today = today_iso()
    with DB_LOCK:
        with get_conn() as conn:
            top_rows = conn.execute(
                "SELECT word, pos, lookup_count AS count FROM v_top_words LIMIT 5"
            ).fetchall()
            pos_rows = conn.execute(
                "SELECT pos, count FROM v_pos_breakdown LIMIT 6"
            ).fetchall()
            day_rows = conn.execute(
                "SELECT day, lookups FROM daily_activity ORDER BY day DESC LIMIT 60"
            ).fetchall()

    today_lookups = next((int(r["lookups"]) for r in day_rows if r["day"] == today), 0)
    streak = compute_streak([r["day"] for r in day_rows if int(r["lookups"]) > 0])

    return {
        "streakDays": streak,
        "todayLookups": today_lookups,
        "topWords": [dict(r) for r in top_rows],
        "posBreakdown": [dict(r) for r in pos_rows],
    }


@app.get("/api/history", tags=["History"])
async def list_history():
    with DB_LOCK:
        with get_conn() as conn:
            rows = conn.execute(
                """
                SELECT word, phonetic, pos, definition, lookup_count AS count, last_looked_up AS lastLookedUp
                FROM history
                ORDER BY last_looked_up DESC
                """
            ).fetchall()
    return {"items": [dict(r) for r in rows]}


@app.delete("/api/history", tags=["History"])
async def clear_history():
    with DB_LOCK:
        with get_conn() as conn:
            conn.execute("DELETE FROM history")
            conn.commit()
    return {"cleared": True}


@app.delete("/api/history/{word}", tags=["History"])
async def delete_history_item(word: str):
    key = urllib.parse.unquote(word).strip().lower()
    with DB_LOCK:
        with get_conn() as conn:
            conn.execute("DELETE FROM history WHERE word_key = ?", (key,))
            conn.commit()
    return {"deleted": key}


@app.get("/api/saved", tags=["Saved"])
async def list_saved():
    with DB_LOCK:
        with get_conn() as conn:
            rows = conn.execute(
                """
                SELECT word, phonetic, pos, definition, saved_at AS savedAt
                FROM saved
                ORDER BY saved_at DESC
                """
            ).fetchall()
    return {"items": [dict(r) for r in rows]}


@app.post("/api/saved", status_code=201, tags=["Saved"])
async def save_word(payload: SavedWordIn):
    word = payload.word.strip()
    if not word:
        raise HTTPException(status_code=400, detail="Word cannot be empty.")
    key = word.lower()
    ts = now_ts()
    with DB_LOCK:
        with get_conn() as conn:
            conn.execute(
                """
                INSERT INTO saved (word_key, word, phonetic, pos, definition, saved_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(word_key) DO UPDATE SET
                    word = excluded.word,
                    phonetic = excluded.phonetic,
                    pos = excluded.pos,
                    definition = excluded.definition,
                    saved_at = excluded.saved_at
                """,
                (key, word, payload.phonetic.strip(), payload.pos.strip(), payload.definition.strip(), ts),
            )
            conn.commit()
    return {
        "saved": {
            "word": word,
            "phonetic": payload.phonetic.strip(),
            "pos": payload.pos.strip(),
            "definition": payload.definition.strip(),
            "savedAt": ts,
        }
    }


@app.delete("/api/saved", tags=["Saved"])
async def clear_saved():
    with DB_LOCK:
        with get_conn() as conn:
            conn.execute("DELETE FROM saved")
            conn.commit()
    return {"cleared": True}


@app.delete("/api/saved/{word}", tags=["Saved"])
async def delete_saved_word(word: str):
    key = urllib.parse.unquote(word).strip().lower()
    with DB_LOCK:
        with get_conn() as conn:
            conn.execute("DELETE FROM saved WHERE word_key = ?", (key,))
            conn.commit()
    return {"deleted": key}


@app.get("/api/export", tags=["Saved"])
async def export_saved_words():
    with DB_LOCK:
        with get_conn() as conn:
            rows = conn.execute(
                """
                SELECT word, phonetic, pos, definition, saved_at AS savedAt
                FROM saved
                ORDER BY saved_at DESC
                """
            ).fetchall()
    content = json.dumps([dict(r) for r in rows], indent=2, ensure_ascii=False)
    return JSONResponse(
        content=json.loads(content),
        headers={
            "Content-Disposition": 'attachment; filename="wordatlas-saved-words.json"'
        },
    )


if __name__ == "__main__":
    import uvicorn

    init_db()
    uvicorn.run("app:app", host="127.0.0.1", port=8000, reload=False)
