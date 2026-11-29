/**
 * Shared Type Definitions
 * 
 * Types used by both main and renderer processes.
 */

// ============================================================
// Database Models
// ============================================================

export interface Movie {
  id: number;
  href: string;
  parent: string | null;
  source_id: number;
  category: string | null;
  title: string;
  year: number | null;
  quality: string | null;
  dual_audio: number;
  kind: number; // 0=movie, 1=series
  poster: string | null;
  video: string | null;
  size: number;
  added: number;
  seen: number;
}

export interface Episode {
  id: number;
  movie_id: number;
  href: string;
  season: number;
  episode: number;
  title: string | null;
  size: number;
}

export interface Source {
  id: number;
  name: string;
  base_url: string;
  format: 'h5ai' | 'nginx' | 'apache' | 'unknown';
  enabled: number;
  last_scan_at: number | null;
  last_scan_count: number;
  created_at: number;
}

export interface Progress {
  id: number;
  href: string;
  movie_id: number | null;
  episode_id: number | null;
  position: number;
  duration: number;
  watched: number;
  updated_at: number;
}

/**
 * Cached Cinemeta metadata.
 *
 * `imdb_id === ''` is the negative-cache sentinel: a lookup was attempted but
 * Cinemeta had no match. Misses expire after 24h; successful rows never do.
 */
/** One embeddable trailer. Values come only from Cinemeta. */
export interface MetadataTrailer {
  youtubeId: string;
  type: string | null;
}

export interface Metadata {
  id: number;
  movie_id: number;
  imdb_id: string | null;
  title: string | null;
  plot: string | null;
  rating: number | null;
  runtime: number | null;
  genres: string | null; // JSON array of genre names
  poster_url: string | null;
  backdrop_url: string | null;
  logo_url: string | null;
  cast: string | null; // JSON array of names
  director: string | null; // JSON array of names
  awards: string | null; // readable string from Cinemeta
  trailers: string | null; // JSON array of { youtubeId, type }
  fetched_at: number;
}

/** Values written by the metadata service. Null fields means "not found". */
export interface MetadataInput {
  imdb_id: string | null;
  title: string | null;
  plot: string | null;
  rating: number | null;
  runtime: number | null;
  genres: string | null;
  poster_url: string | null;
  backdrop_url: string | null;
  logo_url: string | null;
  cast?: string | null;
  director?: string | null;
  awards?: string | null;
  trailers?: string | null;
}

/** Favorite payload returned by favorite:get. */
export interface FavoriteData {
  ids: number[];
  count: number;
}

// ============================================================
// Trending Types
// ============================================================

export type TrendingKind = 'movie' | 'series';

/** One normalized Cinemeta top-catalog meta. All values come from Cinemeta. */
export interface TrendingMeta {
  imdb_id: string;
  title: string;
  year: number | null;
  rating: number | null;
  runtime: number | null;
  genres: string[];
  plot: string;
  poster: string | null;
  backdrop: string | null;
  logo: string | null;
  cast: string[];
  director: string[];
  awards?: string | null;
  trailers?: string | null;
  rank: number;
}

/** A trending meta matched to a real library title. */
export interface TrendingMovieItem {
  movie: Movie;
  rank: number;
  rating: number | null;
}

export interface TrendingMoviesResult {
  ok: boolean;
  items: TrendingMovieItem[];
  error: string | null;
}

// ============================================================
// Crawler Types
// ============================================================

export interface ScanStatus {
  running: boolean;
  sourceId: number | null;
  sourceName: string | null;
  phase: 'idle' | 'scanning' | 'indexing';
  scanned: number;
  discovered: number;
  currentPath: string | null;
}

export interface ScanResult {
  sourceId: number;
  added: number;
  updated: number;
  removed: number;
  duration: number;
}

export interface DirectoryEntry {
  href: string;
  name: string;
  isDirectory: boolean;
  size: number;
  mtime: number;
}

export interface ParsedTitle {
  title: string;
  year: number;
  quality: string | null;
  dualAudio: boolean;
  kind: 'movie' | 'series' | 'event';
}

// ============================================================
// Player Types
// ============================================================

export interface PlayerInfo {
  name: 'vlc' | 'potplayer';
  installed: boolean;
  path: string | null;
}

export interface PlayOptions {
  startPosition?: number;
  title?: string;
  preferredPlayer?: 'vlc' | 'potplayer';
  movieId?: number;
  href?: string;
  episodeId?: number;
}

export interface PlayResult {
  launched: boolean;
  player: string | null;
  tracking: boolean;
  error?: string;
}

// ============================================================
// Settings Types
// ============================================================

export interface Settings {
  theme: 'dark' | 'light' | 'system';
  preferredPlayer: 'vlc' | 'potplayer' | 'auto';
  autoScan: boolean;
  scanOnStartup: boolean;
  language: string;
}

// ============================================================
// API Types
// ============================================================

export interface Category {
  category: string;
  count: number;
}

export interface MovieWithProgress extends Movie {
  position: number;
  duration: number;
  /** Exact progress row href: an episode URL for series, otherwise the movie URL. */
  progress_href?: string;
  season?: number | null;
  episode?: number | null;
}

// ============================================================
// Error Types
// ============================================================

export type ErrorCode =
  | 'DB_ERROR'
  | 'NETWORK_ERROR'
  | 'PARSE_ERROR'
  | 'PLAYER_NOT_FOUND'
  | 'SOURCE_INVALID'
  | 'SCAN_FAILED'
  | 'UPDATE_FAILED'
  | 'UNKNOWN';

export interface AppErrorData {
  message: string;
  code: ErrorCode;
  recoverable: boolean;
}
