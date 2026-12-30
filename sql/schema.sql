-- =============================================================================
-- WordAtlas — SQLite Database Schema
-- Explore · Learn · Discover
-- =============================================================================

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- Cached upstream dictionary API responses (JSON payload per normalized word)
CREATE TABLE IF NOT EXISTS cache (
    word_key    TEXT PRIMARY KEY,
    payload     TEXT NOT NULL,
    fetched_at  INTEGER NOT NULL
);

-- Lookup history with repeat counts and part-of-speech metadata
CREATE TABLE IF NOT EXISTS history (
    word_key        TEXT PRIMARY KEY,
    word            TEXT NOT NULL,
    phonetic        TEXT NOT NULL DEFAULT '',
    pos             TEXT NOT NULL DEFAULT '',
    definition      TEXT NOT NULL DEFAULT '',
    lookup_count    INTEGER NOT NULL DEFAULT 1,
    last_looked_up  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_history_last_looked_up
    ON history (last_looked_up DESC);

CREATE INDEX IF NOT EXISTS idx_history_lookup_count
    ON history (lookup_count DESC);

-- Persistent user-bookmarked words
CREATE TABLE IF NOT EXISTS saved (
    word_key    TEXT PRIMARY KEY,
    word        TEXT NOT NULL,
    phonetic    TEXT NOT NULL DEFAULT '',
    pos         TEXT NOT NULL DEFAULT '',
    definition  TEXT NOT NULL DEFAULT '',
    saved_at    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_saved_saved_at
    ON saved (saved_at DESC);

-- Daily lookup counters for learning streak and activity insights
CREATE TABLE IF NOT EXISTS daily_activity (
    day         TEXT PRIMARY KEY,  -- ISO date YYYY-MM-DD
    lookups     INTEGER NOT NULL DEFAULT 0
);

-- Simple key/value telemetry counters
CREATE TABLE IF NOT EXISTS meta (
    key         TEXT PRIMARY KEY,
    value       INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO meta (key, value) VALUES ('total_lookups', 0);
INSERT OR IGNORE INTO meta (key, value) VALUES ('cache_hits', 0);

-- Analytics Views
CREATE VIEW IF NOT EXISTS v_top_words AS
SELECT word, pos, lookup_count, last_looked_up
FROM history
ORDER BY lookup_count DESC, last_looked_up DESC
LIMIT 10;

CREATE VIEW IF NOT EXISTS v_pos_breakdown AS
SELECT
    CASE WHEN pos = '' THEN 'other' ELSE LOWER(pos) END AS pos,
    COUNT(*) AS count
FROM history
GROUP BY CASE WHEN pos = '' THEN 'other' ELSE LOWER(pos) END
ORDER BY count DESC;
