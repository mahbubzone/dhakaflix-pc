/**
 * Regression: catalogue IPC must not inject null filters for optional values.
 * A null year/ratingMin bound made every Movies and Series page empty.
 */

import Database from 'better-sqlite3';
import { ipcMain, type BrowserWindow } from 'electron';
import { registerIpcHandlers } from '../main/ipc';

let mockDb: Database.Database;
let mainWindow: BrowserWindow;
let fakeEvent: { sender: unknown; senderFrame: { url: string } };

jest.mock('../main/services/database', () => {
  const actual = jest.requireActual('../main/services/database');
  return {
    ...actual,
    getDatabase: () => mockDb,
    getDatabaseService: () => new actual.DatabaseService(mockDb),
  };
});

async function callGetMovies(options: unknown) {
  const registration = (ipcMain.handle as jest.Mock).mock.calls
    .find(([channel]) => channel === 'db:getMovies');
  if (!registration) throw new Error('db:getMovies was not registered');
  return registration[1](fakeEvent, options);
}

async function callGetGenres(options: unknown) {
  const registration = (ipcMain.handle as jest.Mock).mock.calls
    .find(([channel]) => channel === 'db:getGenres');
  if (!registration) throw new Error('db:getGenres was not registered');
  return registration[1](fakeEvent, options);
}

describe('db:getMovies IPC', () => {
  beforeAll(() => {
    mockDb = new Database(':memory:');
    mockDb.pragma('foreign_keys = ON');
    // Reuse the real migration SQL so the table shape matches production.
    const { runMigrations } = jest.requireActual('../main/services/database') as typeof import('../main/services/database');
    runMigrations(mockDb);
    mockDb.prepare("INSERT INTO sources (name, base_url, format) VALUES ('Test', 'http://test/', 'h5ai')").run();
    mockDb.prepare(`
      INSERT INTO movies (href, source_id, category, title, year, added, kind)
      VALUES ('/a', 1, 'English Movies', 'A', 2020, 1000, 0)
    `).run();
    mockDb.prepare(`
      INSERT INTO movies (href, source_id, category, title, year, added, kind)
      VALUES ('/b', 1, 'TV & Web Series', 'B', 2021, 1001, 1)
    `).run();
    mockDb.prepare("UPDATE movies SET quality = '1080p', dual_audio = 1 WHERE href = '/b'").run();

    const movieA = mockDb.prepare("SELECT id FROM movies WHERE href = '/a'").get() as { id: number };
    const movieB = mockDb.prepare("SELECT id FROM movies WHERE href = '/b'").get() as { id: number };
    mockDb.prepare(
      "INSERT INTO metadata (movie_id, imdb_id, rating, genres) VALUES (?, 'tt1', 8.5, ?)"
    ).run(movieA.id, '["Action","Drama"]');
    mockDb.prepare(
      "INSERT INTO metadata (movie_id, imdb_id, rating, genres) VALUES (?, 'tt2', 6.1, ?)"
    ).run(movieB.id, '["Comedy"]');

    const webContents = { getURL: () => 'file:///app', send: jest.fn(), on: jest.fn() };
    mainWindow = { on: jest.fn(), webContents } as unknown as BrowserWindow;
    fakeEvent = { sender: webContents, senderFrame: { url: 'file:///app' } };
    registerIpcHandlers(mainWindow);
  });

  afterAll(() => mockDb.close());

  it('returns titles when year and ratingMin are omitted', async () => {
    const result = await callGetMovies({ limit: 24, offset: 0, sortBy: 'added', sortOrder: 'desc' });
    expect(result.total).toBe(2);
    expect(result.movies).toHaveLength(2);
  });

  it('still applies explicit filters', async () => {
    const byKind = await callGetMovies({ limit: 24, offset: 0, kind: 1 });
    expect(byKind.movies.map((movie: { href: string }) => movie.href)).toEqual(['/b']);
    const byYear = await callGetMovies({ limit: 24, offset: 0, year: 2020 });
    expect(byYear.movies.map((movie: { href: string }) => movie.href)).toEqual(['/a']);
  });

  it('filters genre, quality and audio in SQL with exact totals', async () => {
    const action = await callGetMovies({ limit: 24, offset: 0, genre: 'Action' });
    expect(action.total).toBe(1);
    expect(action.movies.map((movie: { href: string }) => movie.href)).toEqual(['/a']);

    const comedy = await callGetMovies({ limit: 24, offset: 0, genre: 'Comedy' });
    expect(comedy.movies.map((movie: { href: string }) => movie.href)).toEqual(['/b']);

    const hd = await callGetMovies({ limit: 24, offset: 0, quality: '1080p' });
    expect(hd.movies.map((movie: { href: string }) => movie.href)).toEqual(['/b']);

    const dual = await callGetMovies({ limit: 24, offset: 0, audio: 'dual' });
    expect(dual.movies.map((movie: { href: string }) => movie.href)).toEqual(['/b']);
  });

  it('sorts by cached rating', async () => {
    const result = await callGetMovies({ limit: 24, offset: 0, sortBy: 'rating', sortOrder: 'desc' });
    expect(result.movies.map((movie: { href: string }) => movie.href)).toEqual(['/a', '/b']);
  });

  it('lists only cached genres in the scope', async () => {
    expect(await callGetGenres({})).toEqual(['Action', 'Comedy', 'Drama']);
    expect(await callGetGenres({ kind: 0 })).toEqual(['Action', 'Drama']);
  });
});
