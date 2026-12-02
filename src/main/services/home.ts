/**
 * Batched Home Data
 *
 * Builds one plain payload for the Home view so the renderer does not need
 * several round trips. SQL and ordering mirror the existing Home queries.
 */

import { getDatabase, getDatabaseService, queryContinueWatching } from './database';
import type { Movie, MovieWithProgress } from '../../shared/types';

export interface HomeCategoryRow {
  category: string;
  movies: Movie[];
}

export interface HomeData {
  watching: MovieWithProgress[];
  recent: Movie[];
  categoryRows: HomeCategoryRow[];
  watchlistCount: number;
}

/** Real library categories, in the order category browsing prefers. */
export const FEATURED_CATEGORIES: readonly string[] = [
  'English Movies',
  'English Movies (1080p)',
  'Cartoon TV Series',
  'Korean TV & Web Series',
  'Documentary',
  'Awards & TV Shows',
];

const WATCHING_LIMIT = 20;
const RECENT_LIMIT = 30;

/** Featured categories first, then remaining categories in input order. */
export function getFeaturedCategoryOrder(names: string[]): string[] {
  const available = new Set(names);
  const seen = new Set<string>();
  const ordered: string[] = [];

  for (const name of FEATURED_CATEGORIES) {
    if (available.has(name) && !seen.has(name)) {
      ordered.push(name);
      seen.add(name);
    }
  }
  for (const name of names) {
    if (!seen.has(name)) {
      ordered.push(name);
      seen.add(name);
    }
  }
  return ordered;
}

export function getHomeData(): HomeData {
  const db = getDatabase();
  const service = getDatabaseService();

  const watching = queryContinueWatching(db, WATCHING_LIMIT);

  const recent = db.prepare(`
    SELECT * FROM movies ORDER BY added DESC LIMIT ?
  `).all(RECENT_LIMIT) as Movie[];

  return {
    watching,
    recent,
    // Home renders curated discovery rails only; category shelves are gone.
    categoryRows: [],
    watchlistCount: service.getWatchlistCount(),
  };
}
