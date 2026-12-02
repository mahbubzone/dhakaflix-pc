/**
 * Home View
 *
 * Trending-aware hero and real rails built from the batched home payload,
 * the local DB and Cinemeta top catalogs. No filters on Home; no fabricated
 * ratings or artwork. Continue Watching is always the first rail below hero.
 * Every rail uses cached real metadata; no category DB calls are made here.
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Icon from '../components/common/Icon';
import HeroCarousel from '../components/media/HeroCarousel';
import PosterRow from '../components/media/PosterRow';
import ContinueCard from '../components/media/ContinueCard';
import { useCatalogMetadata } from '../hooks/useCatalogMetadata';
import { applyContinueWatchingEvent } from '../utils/continueWatching';
import { takeUnique } from '../utils/dedupe';
import { isMetadataUsable, parseGenres } from '../utils/metadata';
import type {
  Metadata,
  Movie,
  MovieWithProgress,
  PlayerProgress,
  TrendingItem,
} from '../types';
import './Home.css';

interface HomeProps {
  onMovieSelect: (movie: Movie) => void;
  /** Real VLC status; only the watching rail reacts to it. */
  progressEvent?: PlayerProgress | null;
  carouselPaused?: boolean;
}

interface TrendingState {
  movie: TrendingItem[];
  series: TrendingItem[];
}

interface EditorialDefinition {
  name: string;
  subtitle: string;
  eligible: (movie: Movie, meta: Metadata) => boolean;
}

const TOP_RATED_CATEGORY = 'IMDb Top-250 Movies';
const TRENDING_LIMIT = 30;
/** Every rail targets this many titles; dedupe can only shrink it. */
const RAIL_LIMIT = 20;
/** Below this count a rail is not meaningful and stays hidden. */
const MIN_RAIL_ITEMS = 6;
/** Need at least this many watched titles with real genres to personalise. */
const MIN_WATCHED_WITH_GENRES = 2;
const PICKED_GENRE_COUNT = 3;
const EMPTY_TRENDING: TrendingState = { movie: [], series: [] };

/**
 * Editorial collections use real cached metadata, never a genre label. Home
 * deliberately has no Awards, TV Shows, Documentary or genre rails.
 */
const EDITORIAL_RAILS: readonly EditorialDefinition[] = [
  {
    name: 'Hidden Gems',
    subtitle: 'Highly rated titles outside the popular lists',
    eligible: (_movie, meta) => (meta.rating ?? 0) >= 7.5,
  },
  {
    name: 'Critically Acclaimed',
    subtitle: 'Rated 8.0 or higher',
    eligible: (_movie, meta) => (meta.rating ?? 0) >= 8,
  },
  {
    name: 'Quick Watch',
    subtitle: 'Feature-length stories under two hours',
    eligible: (_movie, meta) => typeof meta.runtime === 'number'
      && meta.runtime > 0
      && meta.runtime <= 120,
  },
  {
    name: 'Binge-Worthy Series',
    subtitle: 'Episodic titles worth a marathon',
    eligible: (movie) => movie.kind === 1,
  },
];

/** A stale preload or a failed IPC call must never blank a healthy library. */
function safeWatchHistory(limit: number): Promise<Movie[]> {
  try {
    return window.api.db.getWatchHistory
      ? window.api.db.getWatchHistory(limit).catch(() => [] as Movie[])
      : Promise.resolve([] as Movie[]);
  } catch {
    return Promise.resolve([] as Movie[]);
  }
}

const SKELETON_ROWS: readonly [string, string][] = [
  ['Continue Watching', 'Pick up where you left off'],
  ['Trending Movies', 'Popular films matched in your library'],
  ['Recently Added', 'Fresh on your library'],
];

/** Trending matches survive in-memory navigation, so the hero mounts at once. */
let cachedTrending: TrendingState | null = null;

export default function Home({
  onMovieSelect,
  progressEvent,
  carouselPaused = false,
}: HomeProps) {
  const [watching, setWatching] = useState<MovieWithProgress[]>([]);
  const [history, setHistory] = useState<Movie[]>([]);
  const [recent, setRecent] = useState<Movie[]>([]);
  const [topRatedPool, setTopRatedPool] = useState<Movie[]>([]);
  const [trending, setTrending] = useState<TrendingState>(cachedTrending ?? EMPTY_TRENDING);
  const [loading, setLoading] = useState(true);
  const [trendingSettled, setTrendingSettled] = useState(Boolean(cachedTrending));
  const watchingRef = useRef(watching);
  const poolRef = useRef<readonly Movie[]>([]);

  useEffect(() => {
    let cancelled = false;

    // Local data first: the shell paints rows from SQLite before any network
    // call resolves. Trending is a second, independent fetch that swaps in.
    const loadLocal = async () => {
      try {
        const [data, topRatedResult, historyResult] = await Promise.all([
          window.api.home.get(),
          window.api.db.getMovies({
            category: TOP_RATED_CATEGORY,
            limit: 24,
            offset: 0,
            sortBy: 'added',
            sortOrder: 'desc',
          }),
          safeWatchHistory(100),
        ]);
        if (cancelled) return;

        watchingRef.current = data.watching;
        setWatching(data.watching);
        setRecent(data.recent);
        setTopRatedPool(topRatedResult.movies);
        setHistory(Array.isArray(historyResult) ? historyResult : []);
        setLoading(false);
      } catch (error) {
        console.error('Failed to fetch home data:', error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    const loadTrending = async () => {
      try {
        const [movieTrending, seriesTrending] = await Promise.all([
          window.api.meta.getTrendingMovies('movie', TRENDING_LIMIT),
          window.api.meta.getTrendingMovies('series', TRENDING_LIMIT),
        ]);
        if (cancelled) return;

        const nextTrending: TrendingState = {
          movie: movieTrending.ok && Array.isArray(movieTrending.items) ? movieTrending.items : [],
          series: seriesTrending.ok && Array.isArray(seriesTrending.items) ? seriesTrending.items : [],
        };
        cachedTrending = nextTrending;
        setTrending(nextTrending);
      } catch (error) {
        console.error('Failed to fetch trending data:', error);
      } finally {
        if (!cancelled) setTrendingSettled(true);
      }
    };

    void loadLocal();
    void loadTrending();
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshWatching = useCallback(async () => {
    try {
      const data = await window.api.home.get();
      watchingRef.current = data.watching;
      setWatching(data.watching);
    } catch (error) {
      console.error('Failed to refresh Continue Watching:', error);
    }
  }, []);

  // Progress events update the rail in place. A full read happens only when a
  // title enters or leaves Continue Watching; no polling and no hero remount.
  useEffect(() => {
    if (!progressEvent) return;
    const update = applyContinueWatchingEvent(
      watchingRef.current,
      progressEvent,
      new Set(poolRef.current.map((movie) => movie.href))
    );
    if (update.changed) {
      watchingRef.current = update.watching;
      setWatching(update.watching);
    }
    if (update.needsFullRefresh) void refreshWatching();
  }, [progressEvent, refreshWatching]);

  const pool = useMemo(() => {
    const all = [
      ...watching,
      ...history,
      ...recent,
      ...topRatedPool,
      ...trending.movie.map((item) => item.movie),
      ...trending.series.map((item) => item.movie),
    ];
    return Array.from(new Map(all.map((movie) => [movie.id, movie])).values());
  }, [watching, history, recent, topRatedPool, trending]);

  poolRef.current = pool;
  const metaById = useCatalogMetadata(pool);

  const topRated = useMemo(() => {
    const ratingOf = (id: number) => metaById.get(id)?.rating;
    return [...topRatedPool].sort((a, b) => {
      const ra = ratingOf(a.id);
      const rb = ratingOf(b.id);
      const hasA = typeof ra === 'number';
      const hasB = typeof rb === 'number';
      if (hasA !== hasB) return hasA ? -1 : 1;
      if (hasA && hasB && ra !== rb) return rb! - ra!;
      // Library ids follow the real IMDb Top-250 order.
      return a.id - b.id;
    }).slice(0, RAIL_LIMIT);
  }, [topRatedPool, metaById]);

  /**
   * Picked for You has real evidence only: favourite genres come from the
   * watch history (finished or started titles), never from unfinished-only
   * rows. Missing metadata cannot create a recommendation.
   */
  const pickedForYou = useMemo(() => {
    const genreCounts = new Map<string, number>();
    let watchedWithGenres = 0;
    for (const movie of history) {
      const meta = metaById.get(movie.id);
      if (!meta || !isMetadataUsable(meta)) continue;
      const genres = [...new Set(parseGenres(meta.genres).map((g) => g.trim().toLowerCase()))]
        .filter(Boolean);
      if (genres.length === 0) continue;
      watchedWithGenres += 1;
      for (const genre of genres) genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1);
    }
    if (watchedWithGenres < MIN_WATCHED_WITH_GENRES) return [];

    const favourites = new Set(
      [...genreCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, PICKED_GENRE_COUNT)
        .map(([genre]) => genre)
    );
    const watchedIds = new Set([...history, ...watching].map((movie) => movie.id));

    return pool
      .filter((movie) => !watchedIds.has(movie.id))
      .map((movie) => {
        const meta = metaById.get(movie.id);
        const genres = parseGenres(meta?.genres).map((g) => g.trim().toLowerCase());
        const overlap = genres.filter((genre) => favourites.has(genre)).length;
        const rating = typeof meta?.rating === 'number' && Number.isFinite(meta.rating)
          ? meta.rating
          : 0;
        return { movie, overlap, rating };
      })
      .filter((item) => item.overlap > 0)
      .sort((a, b) => b.overlap - a.overlap || b.rating - a.rating || a.movie.id - b.movie.id)
      .map((item) => item.movie);
  }, [history, watching, pool, metaById]);

  /** Editorial rails: cached real metadata only, no category DB lookups. */
  const editorialRails = useMemo(() => {
    const popularIds = new Set(
      [
        ...trending.movie.map((item) => item.movie.id),
        ...trending.series.map((item) => item.movie.id),
        ...topRatedPool.map((movie) => movie.id),
      ]
    );
    return EDITORIAL_RAILS.map((definition) => ({
      ...definition,
      movies: pool
        .filter((movie) => !popularIds.has(movie.id))
        .filter((movie) => {
          const meta = metaById.get(movie.id);
          return !!meta && isMetadataUsable(meta) && definition.eligible(movie, meta);
        })
        .slice(0, RAIL_LIMIT),
    })).filter((rail) => rail.movies.length >= MIN_RAIL_ITEMS);
  }, [pool, metaById, trending, topRatedPool]);

  /** Two Trending rails from real Cinemeta ranks; no invented ordering. */
  const trendingMovieRail = useMemo(() => {
    const unique = new Map<number, Movie>();
    for (const item of [...trending.movie].sort((a, b) => a.rank - b.rank)) {
      if (!unique.has(item.movie.id)) unique.set(item.movie.id, item.movie);
    }
    return [...unique.values()].slice(0, RAIL_LIMIT);
  }, [trending.movie]);

  const trendingSeriesRail = useMemo(() => {
    const unique = new Map<number, Movie>();
    for (const item of [...trending.series].sort((a, b) => a.rank - b.rank)) {
      if (!unique.has(item.movie.id)) unique.set(item.movie.id, item.movie);
    }
    return [...unique.values()].slice(0, RAIL_LIMIT);
  }, [trending.series]);

  /** Hero picks come from trending matches; recent only if trending is down. */
  const heroMovies = useMemo(() => {
    const picks = [...trending.movie, ...trending.series]
      .slice(0, 4)
      .map((item) => item.movie);
    const unique = Array.from(new Map(picks.map((movie) => [movie.id, movie])).values());
    // Keep at least one recent title for the rail when trending is down.
    return unique.length > 0 ? unique : recent.slice(0, 1);
  }, [trending, recent]);

  const recentIds = useMemo(() => new Set(recent.slice(0, RAIL_LIMIT).map((movie) => movie.id)), [recent]);

  /** Deleting saved progress removes the tile everywhere it is derived from. */
  const removeWatching = useCallback(async (movie: Movie) => {
    try {
      // A series can hold several unfinished episodes. Clear them all so the
      // tile does not reappear with an older episode on the next refresh.
      const result = await window.api.db.clearContinueWatching(movie.id);
      if (!result.ok) {
        console.error('Failed to remove from Continue Watching:', result.error);
        return;
      }
      const next = watchingRef.current.filter((item) => item.id !== movie.id);
      watchingRef.current = next;
      setWatching(next);
    } catch (error) {
      console.error('Failed to remove from Continue Watching:', error);
    }
  }, []);

  const renderContinueCard = useCallback((movie: Movie) => {
    const item = movie as MovieWithProgress;
    const backdrop: string | null = metaById.get(movie.id)?.backdrop_url ?? null;
    return (
      <ContinueCard
        movie={item}
        backdrop={backdrop}
        onClick={() => onMovieSelect(movie)}
        onRemove={() => removeWatching(movie)}
      />
    );
  }, [metaById, onMovieSelect, removeWatching]);

  const hero = (
    <HeroCarousel
      movies={heroMovies}
      recentIds={recentIds}
      onSelect={onMovieSelect}
      onMoreInfo={onMovieSelect}
      paused={carouselPaused}
    />
  );

  // Priority order: Hero -> Continue -> Trending Movies -> Trending Series ->
  // Recent -> Picked -> Editorial -> Top Rated. First occurrence wins, so a
  // title appears once across the discovery rails.
  const seenIds = new Set<number>();
  for (const movie of heroMovies) seenIds.add(movie.id);
  const continueMovies = takeUnique(watching, seenIds);
  const trendingMovieMovies = takeUnique(trendingMovieRail, seenIds);
  const trendingSeriesMovies = takeUnique(trendingSeriesRail, seenIds);
  const recentMovies = takeUnique(recent.slice(0, RAIL_LIMIT), seenIds);
  const pickedMovies = takeUnique(pickedForYou, seenIds).slice(0, RAIL_LIMIT);
  const editorialRows = editorialRails
    .map((rail) => ({
      name: rail.name,
      subtitle: rail.subtitle,
      movies: takeUnique(rail.movies, seenIds),
    }))
    .filter((rail) => rail.movies.length >= MIN_RAIL_ITEMS);
  const editorialTopRated = takeUnique(topRated, seenIds);

  const hasContent = watching.length > 0 || recent.length > 0 || topRatedPool.length > 0
    || trending.movie.length > 0 || trending.series.length > 0;
  if (!loading && trendingSettled && !hasContent) {
    return (
      <div className="home home--empty">
        <div className="home__empty-state">
          <Icon
            className="home__empty-icon"
            name="tv"
            style={{ fontSize: 'var(--icon-empty)' }}
          />
          <h2>Welcome to DhakaFlix</h2>
          <p>No movies in your library yet.</p>
          <p>Go to Settings to scan your ISP media servers.</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`home${loading ? ' home--loading' : ''}`}>
      {cachedTrending || !loading
        ? hero
        : <div className="home__hero-skeleton skeleton" aria-hidden="true" />}

      <div className="page">
        <div className="home__rows">
          {loading ? (
            SKELETON_ROWS.map(([title, subtitle]) => (
              <PosterRow
                key={title}
                title={title}
                subtitle={subtitle}
                movies={[]}
                loading
                onMovieClick={onMovieSelect}
              />
            ))
          ) : (
            <>
            {continueMovies.length > 0 && (
              <PosterRow
                title="Continue Watching"
                subtitle="Pick up where you left off"
                movies={continueMovies}
                renderCard={renderContinueCard}
                onMovieClick={onMovieSelect}
                metaById={metaById}
                cardSize="large"
                fadeEdges={false}
              />
            )}
  
            {trendingMovieMovies.length > 0 && (
              <PosterRow
                title="Trending Movies"
                subtitle="Popular films matched in your library"
                movies={trendingMovieMovies}
                onMovieClick={onMovieSelect}
                metaById={metaById}
                cardSize="large"
              />
            )}

            {trendingSeriesMovies.length > 0 && (
              <PosterRow
                title="Trending Series"
                subtitle="Popular shows matched in your library"
                movies={trendingSeriesMovies}
                onMovieClick={onMovieSelect}
                metaById={metaById}
                cardSize="large"
              />
            )}

            {recentMovies.length > 0 && (
              <PosterRow
                title="Recently Added"
                subtitle="Fresh on your library"
                movies={recentMovies}
                onMovieClick={onMovieSelect}
                showNewBadge
                metaById={metaById}
                cardSize="large"
              />
            )}

            {pickedMovies.length >= MIN_RAIL_ITEMS && (
              <PosterRow
                title="Picked for You"
                subtitle="Based on titles you have watched"
                movies={pickedMovies}
                onMovieClick={onMovieSelect}
                metaById={metaById}
                cardSize="large"
              />
            )}

            {editorialRows.map((row) => (
              <PosterRow
                key={row.name}
                title={row.name}
                subtitle={row.subtitle}
                movies={row.movies}
                onMovieClick={onMovieSelect}
                metaById={metaById}
                cardSize="large"
              />
            ))}

            {editorialTopRated.length > 0 && (
              <PosterRow
                title="Top Rated"
                subtitle="IMDb Top-250 Movies in your library"
                movies={editorialTopRated}
                onMovieClick={onMovieSelect}
                metaById={metaById}
                cardSize="large"
              />
            )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
