/**
 * Category View
 *
 * Grid of real DB titles with the shared filter bar and load-more.
 */

import React, { useMemo, useState } from 'react';
import FilterBar from '../components/media/FilterBar';
import PosterGrid from '../components/media/PosterGrid';
import { useCatalogGenres, useCatalogYears, useMovies } from '../hooks/useMovies';
import { useCatalogMetadata } from '../hooks/useCatalogMetadata';
import { DEFAULT_CATALOG_FILTERS, getAvailableYears } from '../utils/filters';
import type { Movie } from '../types';
import './Category.css';

interface CategoryProps {
  category: string;
  onMovieSelect: (movie: Movie) => void;
}

/** FilterBar sort ids mapped to the SQL sort columns. */
const SORT_BY: Record<string, 'added' | 'rating' | 'year' | 'title'> = {
  added: 'added',
  rating: 'rating',
  newest: 'year',
  title: 'title',
};

export default function Category({ category, onMovieSelect }: CategoryProps) {
  const [filters, setFilters] = useState(DEFAULT_CATALOG_FILTERS);

  const isRecent = category === '__recent__';

  // Every filter runs in SQL, so the backend total is exact for the scope.
  // A decade value never reaches this view, but the guard keeps the IPC
  // argument a real number.
  const exactYear = /^\d{4}$/.test(filters.year) ? Number(filters.year) : undefined;
  const ratingMin = filters.rating === 'all' ? undefined : Number(filters.rating);

  const { movies, total, loading, loadMore, hasMore } = useMovies({
    category: isRecent ? undefined : category,
    year: exactYear,
    ratingMin,
    genre: filters.genre || undefined,
    quality: filters.quality === 'any' ? undefined : filters.quality,
    audio: filters.audio === 'dual' ? 'dual' : undefined,
    limit: 24,
    sortBy: SORT_BY[filters.sort] ?? 'added',
    sortOrder: 'desc',
  });

  const catalogYears = useCatalogYears(category);
  const genres = useCatalogGenres(category);

  const metaById = useCatalogMetadata(movies);
  const years = useMemo(() => {
    const merged = new Set([...catalogYears, ...getAvailableYears(movies)]);
    return [...merged].sort((a, b) => b - a);
  }, [catalogYears, movies]);

  return (
    <div className="category">
      <FilterBar
        filters={filters}
        onChange={setFilters}
        genres={genres}
        years={years}
        count={total}
      />

      <PosterGrid
        movies={movies}
        onMovieClick={onMovieSelect}
        loading={loading}
        onLoadMore={loadMore}
        hasMore={hasMore}
        metaById={metaById}
      />
    </div>
  );
}
