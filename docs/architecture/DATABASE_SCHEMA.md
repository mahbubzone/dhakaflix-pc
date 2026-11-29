# DhakaFlix PC — Database Schema

## Overview

- **Engine**: SQLite 3.x via better-sqlite3
- **Mode**: WAL (Write-Ahead Logging) for concurrent read/write
- **Location**: `%APPDATA%/DhakaFlix/library.db`

## Schema

### sources
ISP server configurations.

```sql
CREATE TABLE sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  base_url TEXT NOT NULL UNIQUE,
  format TEXT CHECK(format IN ('h5ai', 'nginx', 'apache', 'unknown')),
  enabled INTEGER DEFAULT 1,
  last_scan_at INTEGER,
  last_scan_count INTEGER DEFAULT 0,
  created_at INTEGER DEFAULT (strftime('%s', 'now'))
);
```

### movies
All discovered media (movies and series).

```sql
CREATE TABLE movies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  href TEXT NOT NULL UNIQUE,
  parent TEXT,
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  category TEXT,
  title TEXT NOT NULL,
  year INTEGER,
  quality TEXT,
  dual_audio INTEGER DEFAULT 0,
  kind INTEGER DEFAULT 0,  -- 0=movie, 1=series
  poster TEXT,
  video TEXT,
  size INTEGER DEFAULT 0,
  added INTEGER DEFAULT (strftime('%s', 'now')),
  seen INTEGER DEFAULT 0,
  scan_id INTEGER  -- For mark-and-sweep
);

CREATE INDEX idx_movies_source ON movies(source_id);
CREATE INDEX idx_movies_category_added ON movies(category, added DESC);
CREATE INDEX idx_movies_kind ON movies(kind);
```

### movies_fts
Full-text search virtual table.

```sql
CREATE VIRTUAL TABLE movies_fts USING fts5(
  title,
  content='movies',
  content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);

-- Sync triggers
CREATE TRIGGER movies_ai AFTER INSERT ON movies BEGIN
  INSERT INTO movies_fts(rowid, title) VALUES (new.id, new.title);
END;

CREATE TRIGGER movies_ad AFTER DELETE ON movies BEGIN
  INSERT INTO movies_fts(movies_fts, rowid, title) VALUES('delete', old.id, old.title);
END;

CREATE TRIGGER movies_au AFTER UPDATE ON movies BEGIN
  INSERT INTO movies_fts(movies_fts, rowid, title) VALUES('delete', old.id, old.title);
  INSERT INTO movies_fts(rowid, title) VALUES (new.id, new.title);
END;
```

### episodes
Episodes for TV series.

```sql
CREATE TABLE episodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  href TEXT NOT NULL UNIQUE,
  season INTEGER NOT NULL,
  episode INTEGER NOT NULL,
  title TEXT,
  size INTEGER DEFAULT 0
);

CREATE INDEX idx_episodes_movie ON episodes(movie_id);
```

### dirs
Directory modification times for incremental scanning.

```sql
CREATE TABLE dirs (
  href TEXT PRIMARY KEY,
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  mtime INTEGER NOT NULL
);
```

### progress
Playback progress tracking.

```sql
CREATE TABLE progress (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  href TEXT NOT NULL UNIQUE,
  movie_id INTEGER REFERENCES movies(id) ON DELETE CASCADE,
  episode_id INTEGER REFERENCES episodes(id) ON DELETE CASCADE,
  position INTEGER DEFAULT 0,  -- seconds
  duration INTEGER DEFAULT 0,  -- seconds
  watched INTEGER DEFAULT 0,   -- 1 = completed
  updated_at INTEGER DEFAULT (strftime('%s', 'now'))
);

CREATE INDEX idx_progress_updated ON progress(updated_at DESC);
```

### metadata
Cached Cinemeta responses.

```sql
CREATE TABLE metadata (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  movie_id INTEGER NOT NULL UNIQUE REFERENCES movies(id) ON DELETE CASCADE,
  imdb_id TEXT,
  title TEXT,
  plot TEXT,
  rating REAL,
  runtime INTEGER,
  genres TEXT,  -- JSON array
  poster_url TEXT,
  backdrop_url TEXT,
  fetched_at INTEGER DEFAULT (strftime('%s', 'now')),
  logo_url TEXT,
  "cast" TEXT,
  director TEXT,
  awards TEXT,
  trailers TEXT
);

-- imdb_id = '' is a cached miss, valid for 24h. Positive rows do not expire.
```

### settings
Key-value application settings.

```sql
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
```

## Pragmas

Applied on database open:

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA cache_size = -64000;  -- 64MB
PRAGMA foreign_keys = ON;
PRAGMA temp_store = MEMORY;
```

## Migration Strategy

Migrations are inline in `src/main/services/database.ts` (`runMigrations`), applied in `user_version` order. There is no `migrations/` folder. Current schema version: 6.

Each migration runs inside one `better-sqlite3` transaction together with its `user_version` bump, so an interrupted run cannot leave a half-applied schema. Additive columns go through `addColumnIfMissing` to keep old and partially migrated databases resumable.

```typescript
for (const migration of migrations) {
  if (migration.version <= currentVersion) continue;
  const apply = database.transaction(() => {
    if (migration.sql.trim()) database.exec(migration.sql);
    migration.after?.(database);
    database.pragma(`user_version = ${migration.version}`);
  });
  apply();
}
```

## Queries

### Get movies by category (paginated)
```sql
SELECT m.*, meta.rating, meta.poster_url
FROM movies m
LEFT JOIN metadata meta ON meta.movie_id = m.id
WHERE m.category = ? AND m.kind = 0
ORDER BY m.added DESC
LIMIT ? OFFSET ?
```

### Search movies
```sql
SELECT m.*
FROM movies m
WHERE m.id IN (
  SELECT rowid FROM movies_fts WHERE movies_fts MATCH ?
)
ORDER BY m.added DESC
LIMIT ?
```

### Continue Watching
`queryContinueWatching` in `database.ts` returns one in-progress row per movie, including episode progress. The newest unfinished episode of a series wins. It also returns `progress_href` (the exact episode URL) plus `season` and `episode`.

```sql
SELECT m.*, p.position, p.duration, p.href AS progress_href,
       e.season AS season, e.episode AS episode
FROM progress p
JOIN movies m ON m.id = p.movie_id
LEFT JOIN episodes e ON e.id = p.episode_id
WHERE p.watched = 0 AND p.duration > 0 AND p.position > 0
  AND p.position < p.duration * 0.95
  AND p.id = (
    SELECT p2.id FROM progress p2
    WHERE p2.movie_id = p.movie_id
      AND p2.watched = 0 AND p2.duration > 0 AND p2.position > 0
      AND p2.position < p2.duration * 0.95
    ORDER BY p2.updated_at DESC, p2.id DESC
    LIMIT 1
  )
ORDER BY p.updated_at DESC
LIMIT ?
```

### Mark and sweep (after scan)
Only runs when every directory was listed successfully. A failed or suddenly empty listing blocks the sweep for that source, because its movies keep an older `scan_id` and deleting them would cascade to progress, watchlist and favorites.

```sql
DELETE FROM movies
WHERE source_id = ? AND scan_id < ?
```
