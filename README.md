<p align="center">
  <img src="assets/wordatlas-logo.png" alt="WordAtlas — Explore, Learn, Discover" width="320" />
</p>

# WordAtlas

**Explore · Learn · Discover** — a full-stack English dictionary web application with a warm cartographic **Atlas** theme, powered by **FastAPI, SQLite, SQL, Jinja2, HTML5, CSS3, ES6 JavaScript, PowerShell, and pytest**.

## Features

- **Warm Premium Atlas UI:** Deep Atlas Navy hero with subtle rotating SVG compass rose and latitude/longitude arcs, framed WordAtlas parchment crest, warm ivory reading canvas, ornamental brass dividers, wide-screen responsive layout, comfortable desktop typography (`19px` root scale), and **Atlas Midnight** dark mode.
- **Instant Search & Live Autocomplete:** Horizon search bar with debounced suggestions (`GET /api/suggest`) blending your SQLite history, saved words, and curated vocabulary.
- **Word of the Day Folio:** Daily featured term bootstrapped server-side via Jinja2, paired with a **Field Notes / Recent Trail** sheet, reading streak medallion, and curated `NO. 01`–`NO. 08` discovery cards.
- **Complete Dictionary Entries:**
  - All meanings, numbered senses, literary-styled example quotes, and source attributions.
  - Accent-aware audio pronunciation buttons (`US` / `UK` / `AU` with animated equalizer bars and automatic Web Speech fallback).
  - Underline part-of-speech filter tabs and Roman-numeral homograph tabs (`Entry I`, `Entry II`).
  - Expand/collapse for entries with more than 4 senses.
  - Sticky right rail with clickable **Synonyms**, **Antonyms**, and **Recent Trail** links.
  - One-click **Save**, **Copy**, and **Share** permalink (`?word=...`) actions with browser Back/Forward (`popstate`) support.
- **Saved Collection:** Persistent SQLite bookmarks with live filtering and downloadable **Export JSON** (`GET /api/export`).
- **Reading History & Insights:** Tracks repeat lookup counts (`1×`, `2×`, …), relative timestamps, **Learning Streak**, **Lookups Today**, **All-Time Lookups**, and **Most Visited** word.
- **Keyboard Shortcut:** Press `/` anywhere outside an input to jump straight to search.

## Architecture

```mermaid
flowchart LR
    subgraph Client["Browser Client"]
        UI["WordAtlas UI (HTML5 / CSS3 / ES6 JS)"]
        Audio["Audio Player / Web Speech API"]
        UI --> Audio
    end

    subgraph Server["Python Backend (Uvicorn + FastAPI)"]
        SSR["Jinja2 Template (templates/index.html)"]
        API["REST API Routes (app.py + Pydantic)"]
        HTTP["Async HTTP Client (httpx)"]
        Docs["OpenAPI / Swagger (/docs)"]
        API --> HTTP
    end

    subgraph Storage["SQLite Database (wordatlas.db)"]
        Schema["sql/schema.sql"]
        Tables["Tables: cache, history, saved, daily_activity, meta"]
        Views["Views: v_top_words, v_pos_breakdown"]
        Schema --> Tables
        Tables --> Views
    end

    External["Free Dictionary API (dictionaryapi.dev)"]

    UI -->|"GET /"| SSR
    SSR -->|"HTML + WOTD bootstrap"| UI
    UI -->|"fetch /api/*"| API
    API -->|"Read / Write"| Tables
    API -->|"Analytics queries"| Views
    HTTP -->|"GET /api/v2/entries/en/{word}"| External
    External -->|"JSON definitions & audio URLs"| HTTP
    Docs -.->|"Documents"| API
```

### Lookup & Caching Flow

```mermaid
sequenceDiagram
    participant U as User Browser
    participant F as FastAPI (app.py)
    participant D as SQLite (wordatlas.db)
    participant E as Free Dictionary API

    U->>F: GET /api/lookup?word=serendipity
    F->>D: Check cache table (7-day TTL)
    alt Fresh cache hit
        D-->>F: Cached JSON entries
        F->>D: Update history, daily_activity & cache_hits
        F-->>U: 200 OK (cached: true)
    else Cache miss or expired
        F->>E: Async httpx GET /entries/en/serendipity
        alt Upstream 200 OK
            E-->>F: Word entries JSON
            F->>D: Save to cache, history & daily_activity
            F-->>U: 200 OK (cached: false)
        else Upstream 404
            E-->>F: Not Found
            F-->>U: 404 JSON error
        else Network / timeout error
            F->>D: Return stale cached entry if available
            F-->>U: 200 OK (stale) or 503 error
        end
    end
```

## Tech Stack

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| Backend API | **Python + FastAPI + Uvicorn** | Async REST API, upstream proxy, OpenAPI docs (`/docs`), `no-cache` headers |
| Validation & HTTP | **Pydantic + httpx** | Typed request/response models and async dictionary lookups |
| Database | **SQLite + standalone SQL** (`sql/schema.sql`) | Indexed tables, 7-day response cache (with stale fallback), bookmarks, history, analytics views |
| Templating | **Jinja2** (`templates/index.html`) | Server-rendered HTML shell injecting daily word metadata |
| Frontend | **HTML5, CSS3, ES6 JavaScript** | Responsive WordAtlas UI, light/dark themes, live autocomplete, Web Speech fallback |
| Automation | **PowerShell** (`start.ps1`) | One-command Windows launcher with optional `-OpenBrowser` and `-Reload` |
| Testing | **pytest** (`tests/test_api.py`) | Integration tests running against an isolated temporary SQLite database |

## Project Structure

```text
app.py                      # FastAPI server, async httpx proxy, REST API endpoints
sql/schema.sql              # SQLite schema, indexes, and analytics views
templates/index.html        # Jinja2 server-rendered page template
style.css                   # WordAtlas navy, brass, and parchment design system
index.js                    # Frontend views, autocomplete, audio, API integration
assets/
  wordatlas-logo.png        # Tightly cropped full logo used in the hero crest
  wordatlas-emblem.png      # Compact globe-and-book emblem used in the navbar
  wordatlas-logo.jpg        # Original uploaded logo artwork
tests/test_api.py           # pytest API and database test suite
start.ps1                   # PowerShell launch script
requirements.txt            # Python package requirements
```

## Getting Started

### 1. Install dependencies

```powershell
python -m pip install -r requirements.txt
```

### 2. Run the app

```powershell
# Using the PowerShell launcher (opens browser automatically)
.\start.ps1 -OpenBrowser

# With auto-reload during development
.\start.ps1 -Reload

# Or directly with Uvicorn / Python
python -m uvicorn app:app --host 127.0.0.1 --port 8000 --reload
# or: python app.py
```

- **App:** http://127.0.0.1:8000
- **Interactive API Docs (Swagger):** http://127.0.0.1:8000/docs
- **ReDoc:** http://127.0.0.1:8000/redoc

## API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service status, version, and database stats |
| `GET` | `/api/stats` | Total lookups, cache hits, unique, saved, and cached word counts |
| `GET` | `/api/wotd` | Daily Word of the Day and curated Explore cards |
| `GET` | `/api/suggest?q=<prefix>` | Prefix autocomplete from history, saved words, and seed list |
| `GET` | `/api/lookup?word=<term>` | Lookup word via SQLite cache (7-day TTL) or Free Dictionary API |
| `GET` | `/api/insights` | Reading streak (days), today's lookups, top words, POS breakdown |
| `GET` | `/api/history` | Recent lookup history ordered by recency |
| `DELETE` | `/api/history` | Clear all lookup history |
| `DELETE` | `/api/history/{word}` | Remove a single word from history |
| `GET` | `/api/saved` | List saved/bookmarked words |
| `POST` | `/api/saved` | Save or update a bookmarked word |
| `DELETE` | `/api/saved` | Clear all saved words |
| `DELETE` | `/api/saved/{word}` | Remove a single saved word |
| `GET` | `/api/export` | Download saved words as `wordatlas-saved-words.json` |

## Database Schema ([sql/schema.sql](sql/schema.sql))

- **Tables:** `cache`, `history` (indexed on `last_looked_up` and `lookup_count`), `saved` (indexed on `saved_at`), `daily_activity`, and `meta`.
- **Views:** `v_top_words` (top 10 most looked-up words) and `v_pos_breakdown` (lookup counts grouped by part of speech).

The SQLite database file (`wordatlas.db`) is created automatically on startup.

## Running Tests

```powershell
python -m pytest -v
```
