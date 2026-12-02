/**
 * IPC Handler Registration
 * 
 * Registers all IPC handlers for main process.
 * Handlers validate input and delegate to services.
 */

import { app, ipcMain, BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { getDatabase, getDatabaseService, queryContinueWatching } from './services/database';
import { fetchMetadataForMovie } from './services/metadata';
import { invalidateTrendingLocalCache, resolveTrendingMovies } from './services/trending';
import { crawlerService } from './services/crawler';
import { getUpdateService } from './services/updater';
import * as playerService from './services/player';
import * as mediaService from './services/media';
import { getHomeData } from './services/home';
import { normalizeWatchedFlag } from './services/progress';
import {
  finiteNumberInRange,
  isValidHref,
  isTrustedIpcSender,
  isValidMovieId,
  parseSourceUrl,
  safeLimit,
  safeOffset,
} from './utils/validation';
import { logger } from './utils/logger';

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : String(error);
}

export function registerIpcHandlers(mainWindow: BrowserWindow): void {
  // Every channel goes through one guard. A frame other than the app's own
  // main document must never reach the privileged database/player API.
  type Handler = (event: IpcMainInvokeEvent, ...args: any[]) => unknown;
  const trusted = (event: { sender: unknown; senderFrame?: { url: string } | null }): boolean =>
    isTrustedIpcSender(event.sender, event.senderFrame?.url, mainWindow);

  const handle = (channel: string, listener: Handler): void => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!trusted(event)) {
        logger.warn('Blocked IPC from untrusted frame', { channel });
        return undefined;
      }
      return listener(event, ...args);
    });
  };

  const on = (channel: string, listener: Handler): void => {
    ipcMain.on(channel, (event, ...args) => {
      if (!trusted(event)) {
        logger.warn('Blocked event from untrusted frame', { channel });
        return;
      }
      listener(event, ...args);
    });
  };

  // ============================================================
  // Database Handlers
  // ============================================================

  handle('db:getMovies', async (_, options: {
    category?: string;
    excludeCategories?: string[];
    kind?: 0 | 1;
    /** Exact release year, filtered in SQL so pagination totals stay correct. */
    year?: number;
    /** Minimum cached IMDb rating; titles without cached metadata are excluded. */
    ratingMin?: number;
    /** Cached genre name; matched exactly against the metadata cache. */
    genre?: string;
    /** 1080p also accepts 2160p/4K, matching the renderer filter. */
    quality?: '1080p' | '720p';
    audio?: 'dual';
    limit: number;
    offset: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
  }) => {
    const db = getDatabase();
    const input = options ?? {};
    const { category, kind, sortBy = 'added', sortOrder = 'desc' } = input;
    const limit = safeLimit(input.limit, 50);
    const offset = safeOffset(input.offset);
    const year = finiteNumberInRange(input.year, 0, 9999);
    const ratingMin = finiteNumberInRange(input.ratingMin, 0, 10);
    const genre = typeof input.genre === 'string'
      && input.genre.trim().length > 0
      && input.genre.length <= 80
      ? input.genre.trim()
      : null;
    const quality = input.quality === '1080p' || input.quality === '720p' ? input.quality : null;
    const audio = input.audio === 'dual' ? 'dual' : null;
    const excludeCategories = Array.isArray(input.excludeCategories)
      ? input.excludeCategories.filter((name): name is string => typeof name === 'string').slice(0, 20)
      : [];

    let sql = 'SELECT * FROM movies WHERE 1=1';
    const params: unknown[] = [];
    
    if (category) {
      sql += ' AND category = ?';
      params.push(category);
    }

    if (excludeCategories?.length) {
      for (const excluded of excludeCategories) {
        sql += ' AND (category IS NULL OR category != ?)';
        params.push(excluded);
      }
    }
    
    if (kind !== undefined) {
      sql += ' AND kind = ?';
      params.push(kind);
    }

    if (year !== null) {
      sql += ' AND year = ?';
      params.push(year);
    }

    if (ratingMin !== null) {
      sql += ' AND id IN (SELECT movie_id FROM metadata WHERE rating IS NOT NULL AND rating >= ?)';
      params.push(ratingMin);
    }

    if (genre !== null) {
      // Genres are stored as a JSON array; json_each matches one element exactly.
      sql += ' AND id IN (SELECT md.movie_id FROM metadata md, json_each(md.genres) je WHERE je.value = ?)';
      params.push(genre);
    }

    if (quality === '1080p') {
      sql += " AND (quality LIKE '%1080%' OR quality LIKE '%2160%' OR quality LIKE '%4K%')";
    } else if (quality === '720p') {
      sql += " AND quality LIKE '%720p%'";
    }

    if (audio === 'dual') {
      sql += ' AND dual_audio = 1';
    }
    
    // Count total
    const countSql = sql.replace('SELECT *', 'SELECT COUNT(*) as count');
    const { count: total } = db.prepare(countSql).get(...params) as { count: number };
    
    // Add ordering and pagination. Rating sorts over the metadata cache.
    const sortColumns: Record<string, string> = {
      added: 'added',
      title: 'title',
      year: 'year',
      rating: '(SELECT rating FROM metadata WHERE movie_id = movies.id)',
    };
    const column = sortColumns[sortBy] ?? 'added';
    const order = sortOrder === 'asc' ? 'ASC' : 'DESC';
    
    sql += ` ORDER BY ${column} ${order} LIMIT ? OFFSET ?`;
    params.push(limit, offset);
    
    const movies = db.prepare(sql).all(...params);
    
    return { movies, total };
  });

  handle('db:getYears', async (_, options: {
    category?: string;
    excludeCategories?: string[];
    kind?: 0 | 1;
  } = {}) => {
    const db = getDatabase();
    const { category, excludeCategories, kind } = options;

    const conditions: string[] = ['year IS NOT NULL'];
    const params: unknown[] = [];

    if (category) {
      conditions.push('category = ?');
      params.push(category);
    }

    if (excludeCategories?.length) {
      for (const excluded of excludeCategories) {
        conditions.push('(category IS NULL OR category != ?)');
        params.push(excluded);
      }
    }

    if (kind !== undefined) {
      conditions.push('kind = ?');
      params.push(kind);
    }

    const rows = db.prepare(`
      SELECT DISTINCT year FROM movies
      WHERE ${conditions.join(' AND ')}
      ORDER BY year DESC
    `).all(...params) as { year: number }[];

    return rows.map((row) => row.year);
  });

  handle('db:getGenres', async (_, options: {
    category?: string;
    excludeCategories?: string[];
    kind?: 0 | 1;
  } = {}) => {
    const input = options ?? {};
    const excludeCategories = Array.isArray(input.excludeCategories)
      ? input.excludeCategories.filter((name): name is string => typeof name === 'string').slice(0, 20)
      : undefined;
    return getDatabaseService().getGenres({
      category: input.category,
      excludeCategories,
      kind: input.kind,
    });
  });

  handle('db:getMovie', async (_, id: unknown) => {
    if (!isValidMovieId(id)) return null;
    const db = getDatabase();
    return db.prepare('SELECT * FROM movies WHERE id = ?').get(id);
  });

  handle('db:search', async (_, query: string, limit = 50) => {
    const db = getDatabase();
    // Strip characters that FTS5 treats as query syntax so user input cannot
    // produce a malformed MATCH expression.
    const sanitizedQuery = query.replace(/["'()*:^-]/g, ' ').replace(/\s+/g, ' ').trim();

    if (!sanitizedQuery) {
      return [];
    }

    try {
      return db.prepare(`
        SELECT m.*
        FROM movies m
        WHERE m.id IN (
          SELECT rowid FROM movies_fts WHERE movies_fts MATCH ?
        )
        ORDER BY m.added DESC
        LIMIT ?
      `).all(`${sanitizedQuery}*`, limit);
    } catch {
      // Fall back to a plain substring match if FTS rejects the expression
      return db.prepare(`
        SELECT * FROM movies
        WHERE title LIKE ?
        ORDER BY added DESC
        LIMIT ?
      `).all(`%${sanitizedQuery}%`, limit);
    }
  });

  handle('db:getCategories', async () => {
    const db = getDatabase();
    return db.prepare(`
      SELECT category, COUNT(*) as count
      FROM movies
      WHERE category IS NOT NULL
      GROUP BY category
      ORDER BY category
    `).all();
  });

  handle('db:getEpisodes', async (_, movieId: unknown) => {
    if (!isValidMovieId(movieId)) return [];
    const db = getDatabase();
    return db.prepare(`
      SELECT * FROM episodes
      WHERE movie_id = ?
      ORDER BY season, episode
    `).all(movieId);
  });

  handle('db:getContinueWatching', async (_, limit: unknown) => {
    return queryContinueWatching(getDatabase(), safeLimit(limit, 10));
  });

  handle('db:saveProgress', async (_, href: unknown, position: unknown, duration: unknown) => {
    if (!isValidHref(href)) return;
    const safePosition = finiteNumberInRange(position, 0, 86400);
    const safeDuration = finiteNumberInRange(duration, 0, 86400);
    if (safePosition === null || safeDuration === null) return;
    const db = getDatabase();
    db.prepare(`
      INSERT INTO progress (href, movie_id, position, duration, updated_at)
      VALUES (?, (SELECT id FROM movies WHERE href = ?), ?, ?, strftime('%s', 'now'))
      ON CONFLICT(href) DO UPDATE SET
        movie_id = excluded.movie_id,
        position = excluded.position,
        duration = excluded.duration,
        updated_at = strftime('%s', 'now')
    `).run(href, href, safePosition, safeDuration);
  });

  handle('db:clearProgress', async (_, href: unknown) => {
    if (typeof href !== 'string' || !href.trim()) {
      return { ok: false, error: 'Invalid progress href' };
    }
    try {
      getDatabaseService().clearProgress(href);
      return { ok: true, error: null };
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }
  });

  handle('db:getWatchHistory', async (_, limit: unknown) => {
    const safeLimit = Number.isInteger(limit) && (limit as number) > 0
      ? Math.min(limit as number, 200) : 100;
    try {
      return getDatabaseService().getWatchHistory(safeLimit);
    } catch (error) {
      logger.warn('Watch history read failed', { error: errorMessage(error) });
      return [];
    }
  });

  handle('db:clearContinueWatching', async (_, movieId: unknown) => {
    if (!isValidMovieId(movieId)) {
      return { ok: false, error: 'Invalid movie id' };
    }
    try {
      getDatabaseService().clearUnfinishedProgressForMovie(movieId);
      return { ok: true, error: null };
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }
  });

  handle('db:markWatched', async (_, href: unknown) => {
    if (!isValidHref(href)) return;
    const db = getDatabase();
    db.prepare(`
      INSERT INTO progress (href, movie_id, watched, updated_at)
      VALUES (?, (SELECT id FROM movies WHERE href = ?), 1, strftime('%s', 'now'))
      ON CONFLICT(href) DO UPDATE SET
        movie_id = excluded.movie_id,
        watched = 1,
        updated_at = strftime('%s', 'now')
    `).run(href, href);
  });

  handle('db:setWatched', async (_, href: unknown, watched: unknown) => {
    const flag = normalizeWatchedFlag(watched);
    if (typeof href !== 'string' || !href.trim() || flag === null) {
      return { ok: false, watched: 0, error: 'Invalid watched input' };
    }
    try {
      getDatabaseService().setWatched(href, flag);
      return { ok: true, watched: flag, error: null };
    } catch (error) {
      return { ok: false, watched: 0, error: errorMessage(error) };
    }
  });

  handle('db:getProgress', async (_, href: unknown) => {
    if (!isValidHref(href)) return null;
    const db = getDatabase();
    return db.prepare(`
      SELECT position, duration, watched FROM progress WHERE href = ?
    `).get(href) as { position: number; duration: number; watched: number } | undefined || null;
  });

  // ============================================================
  // Watchlist Handlers
  // ============================================================

  handle('watchlist:get', async (_, limit?: number, offset?: number) => {
    const safeLimit = Number.isInteger(limit) && (limit as number) > 0
      ? Math.min(limit as number, 200) : 50;
    const safeOffset = Number.isInteger(offset) && (offset as number) >= 0 ? offset as number : 0;
    try {
      return getDatabaseService().getWatchlistMovies(safeLimit, safeOffset);
    } catch (error) {
      return { movies: [], total: 0, error: errorMessage(error) };
    }
  });

  handle('watchlist:add', async (_, movieId: unknown) => {
    if (!isValidMovieId(movieId)) return { ok: false, error: 'Invalid movie id' };
    try {
      getDatabaseService().addToWatchlist(movieId);
      return { ok: true, error: null };
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }
  });

  handle('watchlist:remove', async (_, movieId: unknown) => {
    if (!isValidMovieId(movieId)) return { ok: false, error: 'Invalid movie id' };
    try {
      getDatabaseService().removeFromWatchlist(movieId);
      return { ok: true, error: null };
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }
  });

  handle('watchlist:toggle', async (_, movieId: unknown) => {
    if (!isValidMovieId(movieId)) {
      return { ok: false, watchlisted: false, error: 'Invalid movie id' };
    }
    try {
      const service = getDatabaseService();
      const wasWatchlisted = service.isWatchlisted(movieId);
      if (wasWatchlisted) service.removeFromWatchlist(movieId);
      else service.addToWatchlist(movieId);
      return { ok: true, watchlisted: !wasWatchlisted, error: null };
    } catch (error) {
      return { ok: false, watchlisted: false, error: errorMessage(error) };
    }
  });

  handle('watchlist:has', async (_, movieId: unknown) => {
    if (!isValidMovieId(movieId)) {
      return { ok: false, watchlisted: false, error: 'Invalid movie id' };
    }
    try {
      return { ok: true, watchlisted: getDatabaseService().isWatchlisted(movieId), error: null };
    } catch (error) {
      return { ok: false, watchlisted: false, error: errorMessage(error) };
    }
  });

  // ============================================================
  // Favorites (separate from the watchlist)
  // ============================================================

  handle('favorite:get', async () => {
    try {
      const service = getDatabaseService();
      return {
        ok: true,
        favorite: { ids: service.getFavoriteIds(), count: service.getFavoriteCount() },
        error: null,
      };
    } catch (error) {
      return { ok: false, favorite: { ids: [], count: 0 }, error: errorMessage(error) };
    }
  });

  handle('favorite:add', async (_, movieId: unknown) => {
    if (!isValidMovieId(movieId)) {
      return { ok: false, favorite: false, error: 'Invalid movie id' };
    }
    try {
      getDatabaseService().addFavorite(movieId);
      return { ok: true, favorite: true, error: null };
    } catch (error) {
      return { ok: false, favorite: false, error: errorMessage(error) };
    }
  });

  handle('favorite:remove', async (_, movieId: unknown) => {
    if (!isValidMovieId(movieId)) {
      return { ok: false, favorite: false, error: 'Invalid movie id' };
    }
    try {
      getDatabaseService().removeFavorite(movieId);
      return { ok: true, favorite: false, error: null };
    } catch (error) {
      return { ok: false, favorite: false, error: errorMessage(error) };
    }
  });

  handle('favorite:toggle', async (_, movieId: unknown) => {
    if (!isValidMovieId(movieId)) {
      return { ok: false, favorite: false, error: 'Invalid movie id' };
    }
    try {
      return { ok: true, favorite: getDatabaseService().toggleFavorite(movieId), error: null };
    } catch (error) {
      return { ok: false, favorite: false, error: errorMessage(error) };
    }
  });

  handle('favorite:has', async (_, movieId: unknown) => {
    if (!isValidMovieId(movieId)) {
      return { ok: false, favorite: false, error: 'Invalid movie id' };
    }
    try {
      return { ok: true, favorite: getDatabaseService().isFavorite(movieId), error: null };
    } catch (error) {
      return { ok: false, favorite: false, error: errorMessage(error) };
    }
  });

  // ============================================================
  // Batched Home Handlers
  // ============================================================

  handle('home:get', async () => getHomeData());

  // ============================================================
  // Crawler Handlers
  // ============================================================

  handle('crawler:start', async (_, sourceId?: unknown) => {
    if (sourceId !== undefined) {
      if (!isValidMovieId(sourceId)) return;
      await crawlerService.startScan(sourceId);
    } else {
      // Scan all enabled sources sequentially
      const db = getDatabase();
      const sources = db.prepare('SELECT id FROM sources WHERE enabled = 1').all() as { id: number }[];
      for (const source of sources) {
        if (!crawlerService.getStatus().running) {
          await crawlerService.startScan(source.id);
        }
      }
    }
  });

  handle('crawler:stop', async () => {
    crawlerService.stopScan();
  });

  handle('crawler:status', async () => {
    return crawlerService.getStatus();
  });

  // Forward crawler events to renderer
  crawlerService.on('progress', (status) => {
    mainWindow.webContents.send('crawler:progress', status);
  });

  crawlerService.on('complete', (result) => {
    // A scan may add titles that match cached trending metas.
    invalidateTrendingLocalCache();
    mainWindow.webContents.send('crawler:complete', result);
  });

  crawlerService.on('error', (error) => {
    mainWindow.webContents.send('crawler:error', error);
  });

  // ============================================================
  // Metadata (Cinemeta)
  // ============================================================

  handle('meta:get', async (_, movieId: number) => {
    if (!isValidMovieId(movieId)) {
      return { ok: false, data: null, error: 'Invalid movie id' };
    }
    try {
      return { ok: true, data: await fetchMetadataForMovie(movieId), error: null };
    } catch (error) {
      return { ok: false, data: null, error: errorMessage(error) };
    }
  });

  handle('meta:getCached', async (_, movieId: number) => {
    if (!isValidMovieId(movieId)) {
      return { ok: false, data: null, error: 'Invalid movie id' };
    }
    try {
      return { ok: true, data: getDatabaseService().getMetadata(movieId), error: null };
    } catch (error) {
      return { ok: false, data: null, error: errorMessage(error) };
    }
  });

  // kind/limit are plain scalars; no objects or prototypes cross this boundary.
  handle('meta:getTrendingMovies', async (_, kind: unknown, limit: unknown) => {
    if (kind !== 'movie' && kind !== 'series') {
      return { ok: false, items: [], error: 'Invalid trending kind' };
    }
    if (limit !== undefined && (!Number.isInteger(limit) || (limit as number) < 1 || (limit as number) > 100)) {
      return { ok: false, items: [], error: 'Invalid trending limit' };
    }
    try {
      const items = await resolveTrendingMovies(kind, (limit as number | undefined) ?? 20);
      return { ok: true, items, error: null };
    } catch (error) {
      return { ok: false, items: [], error: errorMessage(error) };
    }
  });

  // ============================================================
  // Media Assets
  // ============================================================

  handle('media:resolve', async (_, movieId: number) => {
    if (!Number.isInteger(movieId) || movieId <= 0) {
      throw new Error('Invalid movie id');
    }
    return mediaService.resolveAssets(movieId);
  });

  // ============================================================
  // Player Handlers
  // ============================================================

  handle('player:getAvailable', async () => {
    return playerService.getAvailablePlayers();
  });

  handle('player:play', async (_, url: string, options?: playerService.PlayOptions) => {
    return playerService.play(url, options);
  });

  handle('player:openDownload', async (_, player: unknown) => {
    if (player !== 'vlc' && player !== 'potplayer') return;
    playerService.openPlayerDownload(player);
  });

  // ============================================================
  // Sources Handlers
  // ============================================================

  handle('sources:getAll', async () => {
    const db = getDatabase();
    return db.prepare('SELECT * FROM sources ORDER BY name').all();
  });

  handle('sources:add', async (_, source: unknown) => {
    const input = source as { name?: unknown; baseUrl?: unknown } | null;
    const baseUrl = parseSourceUrl(input?.baseUrl);
    const name = typeof input?.name === 'string' ? input.name.trim() : '';
    if (!baseUrl || !name || name.length > 100) {
      throw new Error('Invalid source name or URL');
    }
    const db = getDatabase();
    try {
      const result = db.prepare(`
        INSERT INTO sources (name, base_url, format)
        VALUES (?, ?, 'unknown')
      `).run(name, baseUrl);
      return db.prepare('SELECT * FROM sources WHERE id = ?').get(result.lastInsertRowid);
    } catch (error) {
      throw new Error(errorMessage(error));
    }
  });

  handle('sources:remove', async (_, id: unknown) => {
    if (!isValidMovieId(id)) return { ok: false };
    const db = getDatabase();
    db.prepare('DELETE FROM sources WHERE id = ?').run(id);
    return { ok: true };
  });

  handle('sources:test', async (_, baseUrl: unknown) => {
    const url = parseSourceUrl(baseUrl);
    if (!url) {
      return { ok: false, format: null, error: 'Invalid source URL' };
    }
    try {
      const response = await fetch(url, {
        method: 'GET',
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) {
        return { ok: false, format: null, error: `HTTP ${response.status}` };
      }

      const html = (await response.text()).slice(0, 2 * 1024 * 1024);
      const format = crawlerService.detectFormat(html);

      return { ok: true, format };
    } catch (error) {
      return { ok: false, format: null, error: (error as Error).message };
    }
  });

  // ============================================================
  // Update Handlers
  // ============================================================

  handle('update:getStatus', async () => {
    return getUpdateService().getStatus();
  });

  handle('update:check', async () => {
    return getUpdateService().check();
  });

  handle('update:download', async () => {
    try {
      await getUpdateService().download();
      return { ok: true, error: null };
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }
  });

  handle('update:install', () => {
    try {
      getUpdateService().install();
      return { ok: true, error: null };
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }
  });

  handle('update:getVersion', async () => {
    return app.getVersion();
  });

  // ============================================================
  // Window Handlers
  // ============================================================

  on('window:minimize', () => {
    mainWindow.minimize();
  });

  on('window:maximize', () => {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  });

  on('window:close', () => {
    mainWindow.close();
  });

  on('window:toggleFullscreen', () => {
    mainWindow.setFullScreen(!mainWindow.isFullScreen());
  });

  handle('window:isMaximized', () => {
    return mainWindow.isMaximized();
  });

  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window:maximizeChange', true);
  });

  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window:maximizeChange', false);
  });
}
