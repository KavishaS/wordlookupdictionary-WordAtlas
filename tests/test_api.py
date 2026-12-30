from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import app as wordatlas  # noqa: E402


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    temp_db = tmp_path / "test_wordatlas.db"
    monkeypatch.setattr(wordatlas, "DB_PATH", temp_db)
    wordatlas.init_db()
    with TestClient(wordatlas.app) as c:
        yield c


def test_home_renders_jinja_template(client: TestClient):
    resp = client.get("/")
    assert resp.status_code == 200
    assert "WordAtlas" in resp.text
    assert "__WORDATLAS_BOOTSTRAP__" in resp.text


def test_health_and_stats(client: TestClient):
    health = client.get("/api/health")
    assert health.status_code == 200
    body = health.json()
    assert body["status"] == "ok"
    assert body["app"] == "WordAtlas"
    assert body["stats"]["backend"] == "FastAPI + SQLite"


def test_wotd_and_suggest(client: TestClient):
    wotd = client.get("/api/wotd")
    assert wotd.status_code == 200
    data = wotd.json()
    assert "word" in data["wotd"]
    assert len(data["explore"]) >= 4

    suggest = client.get("/api/suggest?q=ser")
    assert suggest.status_code == 200
    assert "serendipity" in suggest.json()["suggestions"]


def test_saved_crud_and_export(client: TestClient):
    create = client.post(
        "/api/saved",
        json={
            "word": "atlas",
            "phonetic": "/ˈætləs/",
            "pos": "noun",
            "definition": "A book of maps or charts.",
        },
    )
    assert create.status_code == 201
    assert create.json()["saved"]["word"] == "atlas"

    listed = client.get("/api/saved")
    assert listed.status_code == 200
    assert len(listed.json()["items"]) == 1

    exported = client.get("/api/export")
    assert exported.status_code == 200
    assert "attachment" in exported.headers.get("content-disposition", "")
    assert exported.json()[0]["word"] == "atlas"

    deleted = client.delete("/api/saved/atlas")
    assert deleted.status_code == 200
    assert client.get("/api/saved").json()["items"] == []


def test_history_and_insights_from_cache(client: TestClient):
    fake_entries = [
        {
            "word": "lucid",
            "phonetic": "/ˈluːsɪd/",
            "meanings": [
                {
                    "partOfSpeech": "adjective",
                    "definitions": [{"definition": "Expressed clearly; easy to understand."}],
                }
            ],
        }
    ]
    with wordatlas.get_conn() as conn:
        conn.execute(
            "INSERT INTO cache (word_key, payload, fetched_at) VALUES (?, ?, ?)",
            ("lucid", json.dumps(fake_entries), wordatlas.now_ts()),
        )
        conn.commit()

    lookup = client.get("/api/lookup?word=lucid")
    assert lookup.status_code == 200
    assert lookup.json()["cached"] is True
    assert lookup.json()["word"] == "lucid"

    insights = client.get("/api/insights")
    assert insights.status_code == 200
    idata = insights.json()
    assert idata["streakDays"] >= 1
    assert idata["todayLookups"] == 1
    assert idata["topWords"][0]["word"] == "lucid"
    assert idata["posBreakdown"][0]["pos"] == "adjective"

    hist = client.get("/api/history")
    assert len(hist.json()["items"]) == 1

    assert client.delete("/api/history/lucid").status_code == 200
    assert client.get("/api/history").json()["items"] == []


def test_static_assets_served(client: TestClient):
    assert client.get("/style.css").status_code == 200
    assert client.get("/index.js").status_code == 200
    assert client.get("/assets/wordatlas-logo.png").status_code == 200
    assert client.get("/assets/wordatlas-emblem.png").status_code == 200
