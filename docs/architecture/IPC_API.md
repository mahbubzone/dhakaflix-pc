# DhakaFlix PC — IPC API Reference

## Overview

All communication between renderer and main process goes through typed IPC channels via `contextBridge`.

## API Structure

```typescript
// Exposed as window.api
interface DhakaFlixAPI {
  db: DatabaseAPI;
  crawler: CrawlerAPI;
  media: MediaAPI;
  meta: MetaAPI;
  player: PlayerAPI;
  watchlist: WatchlistAPI;
  favorite: FavoriteAPI;
  home: HomeAPI;
  sources: SourcesAPI;
  update: UpdateAPI;
  window: WindowAPI;
}
```

## Database API

```typescript
interface DatabaseAPI {
  // Movies
  getMovies(options?: {
    category?: string;
    excludeCategories?: string[];
    kind?: 0 | 1;  // 0=movie, 1=series
    year?: number;
    ratingMin?: number;
    limit?: number;
    offset?: number;
    sortBy?: 'added' | 'title' | 'year';
    sortOrder?: 'asc' | 'desc';
  }): Promise<{ movies: Movie[]; total: number }>;

  getYears(options?: {
    category?: string;
    excludeCategories?: string[];
    kind?: 0 | 1;
  }): Promise<number[]>;

  getMovie(id: number): Promise<Movie | null>;

  searchMovies(query: string, limit?: number): Promise<Movie[]>;

  getCategories(): Promise<{ category: string; count: number }[]>;

  // Episodes
  getEpisodes(movieId: number): Promise<Episode[]>;

  // Progress
  getProgress(href: string): Promise<Progress | null>;

  getContinueWatching(limit?: number): Promise<MovieWithProgress[]>;
  getWatchHistory(limit?: number): Promise<Movie[]>;

  saveProgress(href: string, position: number, duration: number): Promise<void>;
  markWatched(href: string): Promise<void>;
  setWatched(href: string, watched: 0 | 1): Promise<SetWatchedResult>;
  clearProgress(href: string): Promise<ClearProgressResult>;
  clearContinueWatching(movieId: number): Promise<ClearProgressResult>;
}
```

## Crawler API

```typescript
interface CrawlerAPI {
  // Control
  start(sourceId?: number): Promise<void>;

  stop(): Promise<void>;
  
  getStatus(): Promise<ScanStatus>;

  // Events (returns cleanup function)
  onProgress(callback: (status: ScanStatus) => void): () => void;

  onComplete(callback: (result: ScanResult) => void): () => void;

  onError(callback: (error: string) => void): () => void;
}

interface ScanStatus {
  running: boolean;
  sourceId: number | null;
  sourceName: string | null;
  phase: 'idle' | 'scanning' | 'indexing';
  scanned: number;
  discovered: number;
  currentPath: string | null;
}

interface ScanResult {
  sourceId: number;
  added: number;
  updated: number;
  removed: number;
  duration: number;
}
```

## Player API

```typescript
interface PlayerAPI {
  // Detection
  getAvailable(): Promise<PlayerInfo[]>;

  // Playback. Only hosts of configured sources are accepted.
  play(url: string, options?: {
    startPosition?: number;  // seconds
    title?: string;
    preferredPlayer?: 'vlc' | 'potplayer';
    movieId?: number;
    href?: string;
    episodeId?: number;
  }): Promise<PlayResult>;

  // External links
  openDownload(player: 'vlc' | 'potplayer'): Promise<void>;
}

interface PlayerInfo {
  name: 'vlc' | 'potplayer';
  installed: boolean;
  path: string | null;
}
```

## Metadata and Media APIs

```typescript
interface MetaAPI {
  get(movieId: number): Promise<MetadataResult>;        // meta:get
  getCached(movieId: number): Promise<MetadataResult>;  // meta:getCached (cache only)
  getTrendingMovies(
    kind: 'movie' | 'series',
    limit?: number
  ): Promise<TrendingMoviesResult>;                     // meta:getTrendingMovies
}

interface MediaAPI {
  resolve(movieId: number): Promise<{
    movieId: number;
    video: string | null;
    poster: string | null;
    episodes: number;
    cached: boolean;
  }>;                                                    // media:resolve
}
```

## Lists and Home

```typescript
interface WatchlistAPI {
  get(limit?, offset?): Promise<WatchlistResult>;
  add(movieId: number): Promise<WatchlistMutationResult>;
  remove(movieId: number): Promise<WatchlistMutationResult>;
  toggle(movieId: number): Promise<WatchlistStateResult>;
  has(movieId: number): Promise<WatchlistStateResult>;
}

interface FavoriteAPI {
  get(): Promise<FavoriteGetResult>;
  add(movieId: number): Promise<FavoriteResult>;
  remove(movieId: number): Promise<FavoriteResult>;
  toggle(movieId: number): Promise<FavoriteResult>;
  has(movieId: number): Promise<FavoriteResult>;
}

interface HomeAPI {
  get(): Promise<HomeData>;  // watching (with episode href/S-E), recent,
                             // categoryRows, watchlistCount
}
```

## Sources API

```typescript
interface SourcesAPI {
  getAll(): Promise<Source[]>;
  add(source: { name: string; baseUrl: string }): Promise<Source>;
  remove(id: number): Promise<void>;
  test(baseUrl: string): Promise<{
    ok: boolean;
    format: 'h5ai' | 'nginx' | 'apache' | 'unknown' | null;
    error?: string;
  }>;
}
```

Settings themselves are persisted in `%APPDATA%/dhakaflix-pc/settings.json` by the main-process config service; there is no IPC settings namespace.

## Update API

```typescript
interface UpdateAPI {
  getStatus(): Promise<UpdateStatus>;
  getVersion(): Promise<string>;
  check(): Promise<UpdateStatus>;
  download(): Promise<UpdateResult>;
  install(): Promise<UpdateResult>;  // quits and installs
  onAvailable(cb: (info: { version: string }) => void): () => void;
  onProgress(cb: (progress: { percent: number }) => void): () => void;
  onReady(cb: () => void): () => void;
}
```

OTA updates come from the GitHub Releases feed for `mahbubzone/dhakaflix-pc` via `electron-updater`.

## Window API

```typescript
interface WindowAPI {
  minimize(): void;
  maximize(): void;
  toggleFullscreen(): void;
  close(): void;
  isMaximized(): Promise<boolean>;
  onMaximizeChange(callback: (maximized: boolean) => void): () => void;
}
```

## Error Handling

Errors cross the bridge either as a rejected `invoke` (plain `Error` message) or as a result object such as `{ ok: false, error: string }` for mutations. There is no `AppError` class at runtime. `ErrorCode` and `AppErrorData` are declared in `shared/types.ts` as shared vocabulary, not thrown values.

`registerIpcHandlers` wraps every channel in a sender/frame check. A call from any other frame is refused and returns `undefined`; window event channels are silently dropped. Renderer callers must still handle both result shapes.

## Event Listener Pattern

All `on*` methods return a cleanup function:

```typescript
// Usage in React
useEffect(() => {
  const cleanup = window.api.crawler.onProgress((status) => {
    setProgress(status);
  });
  
  return cleanup;  // Automatically unsubscribe on unmount
}, []);
```

## Preload Implementation

```typescript
// preload/index.ts
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('api', {
  db: {
    getMovies: (opts) => ipcRenderer.invoke('db:getMovies', opts),
    getMovie: (id) => ipcRenderer.invoke('db:getMovie', id),
    searchMovies: (q, limit) => ipcRenderer.invoke('db:search', q, limit),
    // ...
  },
  crawler: {
    start: (sourceId) => ipcRenderer.invoke('crawler:start', sourceId),
    onProgress: (cb) => {
      const handler = (_, status) => cb(status);
      ipcRenderer.on('crawler:progress', handler);
      return () => ipcRenderer.removeListener('crawler:progress', handler);
    },
    // ...
  },
  // ...
});
```
