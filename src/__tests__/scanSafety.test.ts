/**
 * Scan safety tests.
 *
 * A failed listing must never turn into a deletion: the stale-title sweep is
 * the only destructive step, and it has to stay behind a success barrier.
 */

import Database from 'better-sqlite3';
import { fetchText } from '../main/utils/http';
import { shouldSkipSweep } from '../main/services/crawler';

let mockDb: Database.Database;

jest.mock('../main/services/database', () => {
  const actual = jest.requireActual('../main/services/database');
  return {
    ...actual,
    getDatabase: () => mockDb,
  };
});

// Imported after the mock so the crawler resolves the mocked getDatabase.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { crawlerService } = require('../main/services/crawler') as typeof import('../main/services/crawler');

const ROOT_URL = 'http://test/';
const GROUP_URL = 'http://test/Group/';
const OLD_URL = 'http://test/Group/Old%20(2020)/';
const NEW_URL = 'http://test/Group/New%20(2024)/';

function listing(href: string, name: string): string {
  return `<td class="fb-n"><a href="${href}"${''}>${name}</a></td>` +
    '<td class="fb-d">2022-05-26 23:11</td><td class="fb-s"></td>';
}

function okResponse(html: string): Response {
  return { ok: true, status: 200, text: async () => html } as Response;
}

function errorResponse(status: number): Response {
  return { ok: false, status, text: async () => '<html>error page</html>' } as Response;
}

function seedLibrary(): void {
  mockDb.prepare(`
    INSERT INTO sources (id, name, base_url, format)
    VALUES (1, 'Test', 'http://test/', 'h5ai')
  `).run();
  mockDb.prepare(`
    INSERT INTO movies (href, parent, source_id, category, title, scan_id)
    VALUES (?, ?, 1, 'Test', 'Old', 1)
  `).run(OLD_URL, GROUP_URL);
  mockDb.prepare('INSERT INTO watchlist (movie_id) VALUES (1)').run();
  mockDb.prepare(`
    INSERT INTO progress (href, movie_id, position, duration, watched)
    VALUES (?, 1, 60, 100, 0)
  `).run(OLD_URL);
}

function count(table: string): number {
  return (mockDb.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
}

describe('HTTP status handling', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('rejects an error page instead of returning its body', async () => {
    global.fetch = jest.fn(async () => errorResponse(404)) as unknown as typeof fetch;
    await expect(fetchText(ROOT_URL, { retries: 0 })).rejects.toThrow('HTTP 404');
  });

  it('retries a 5xx and rejects the final attempt', async () => {
    const fetchMock = jest.fn(async () => errorResponse(500));
    global.fetch = fetchMock as unknown as typeof fetch;
    await expect(fetchText(ROOT_URL, { retries: 1, retryDelay: 0 })).rejects.toThrow('HTTP 500');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries a rate-limited response before failing', async () => {
    const fetchMock = jest.fn(async () => errorResponse(429));
    global.fetch = fetchMock as unknown as typeof fetch;
    await expect(fetchText(ROOT_URL, { retries: 1, retryDelay: 0 })).rejects.toThrow('HTTP 429');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('scan sweep barrier', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockDb = new Database(':memory:');
    mockDb.pragma('foreign_keys = ON');
    mockDb.exec(`
      CREATE TABLE sources (id INTEGER PRIMARY KEY, name TEXT, base_url TEXT, format TEXT, enabled INTEGER DEFAULT 1, last_scan_at INTEGER, last_scan_count INTEGER DEFAULT 0, created_at INTEGER);
      CREATE TABLE movies (id INTEGER PRIMARY KEY AUTOINCREMENT, href TEXT UNIQUE, parent TEXT, source_id INTEGER REFERENCES sources(id) ON DELETE CASCADE, category TEXT, title TEXT, year INTEGER, quality TEXT, dual_audio INTEGER DEFAULT 0, kind INTEGER DEFAULT 0, poster TEXT, video TEXT, size INTEGER DEFAULT 0, added INTEGER, seen INTEGER DEFAULT 0, scan_id INTEGER);
      CREATE TABLE dirs (href TEXT PRIMARY KEY, source_id INTEGER REFERENCES sources(id) ON DELETE CASCADE, mtime INTEGER);
      CREATE TABLE metadata (id INTEGER PRIMARY KEY AUTOINCREMENT, movie_id INTEGER UNIQUE REFERENCES movies(id) ON DELETE CASCADE, imdb_id TEXT, fetched_at INTEGER);
      CREATE TABLE progress (id INTEGER PRIMARY KEY AUTOINCREMENT, href TEXT UNIQUE, movie_id INTEGER REFERENCES movies(id) ON DELETE CASCADE, episode_id INTEGER, position INTEGER DEFAULT 0, duration INTEGER DEFAULT 0, watched INTEGER DEFAULT 0, updated_at INTEGER);
      CREATE TABLE watchlist (movie_id INTEGER PRIMARY KEY REFERENCES movies(id) ON DELETE CASCADE);
      CREATE TABLE favorites (movie_id INTEGER PRIMARY KEY REFERENCES movies(id) ON DELETE CASCADE);
    `);
    seedLibrary();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    mockDb.close();
  });

  it('exposes the decision directly', () => {
    expect(shouldSkipSweep(0)).toBe(false);
    expect(shouldSkipSweep(1)).toBe(true);
  });

  it('keeps titles and user data when a directory fetch fails', async () => {
    global.fetch = jest.fn(async (url: string) => (
      url === ROOT_URL ? okResponse(listing(GROUP_URL, 'Group')) : errorResponse(404)
    )) as unknown as typeof fetch;

    const result = await new Promise<{ removed: number }>((resolve, reject) => {
      crawlerService.once('complete', resolve);
      crawlerService.once('error', reject);
      void crawlerService.startScan(1);
    });

    expect(result.removed).toBe(0);
    expect(count('movies')).toBe(1);
    expect(count('watchlist')).toBe(1);
    expect(count('progress')).toBe(1);
    // Successful directories still get a watermark; the failed one does not.
    expect(mockDb.prepare('SELECT COUNT(*) AS n FROM dirs WHERE href = ?').get(ROOT_URL))
      .toMatchObject({ n: 1 });
    expect(mockDb.prepare('SELECT COUNT(*) AS n FROM dirs WHERE href = ?').get(GROUP_URL))
      .toMatchObject({ n: 0 });
  });

  it('keeps titles when a populated directory parses to zero entries', async () => {
    mockDb.prepare('INSERT INTO dirs (href, source_id, mtime) VALUES (?, 1, 12345)').run(GROUP_URL);
    global.fetch = jest.fn(async (url: string) => (
      url === ROOT_URL
        ? okResponse(listing(GROUP_URL, 'Group'))
        : okResponse('<html><body>challenge page</body></html>')
    )) as unknown as typeof fetch;

    const result = await new Promise<{ removed: number }>((resolve, reject) => {
      crawlerService.once('complete', resolve);
      crawlerService.once('error', reject);
      void crawlerService.startScan(1);
    });

    expect(result.removed).toBe(0);
    expect(count('movies')).toBe(1);
    expect(count('watchlist')).toBe(1);
    expect(mockDb.prepare('SELECT mtime FROM dirs WHERE href = ?').get(GROUP_URL))
      .toMatchObject({ mtime: 0 });
  });

  it('commits nothing when the scan is cancelled mid-walk', async () => {
    let completed = false;
    crawlerService.once('complete', () => { completed = true; });
    global.fetch = jest.fn(async (url: string) => {
      if (url === ROOT_URL) return okResponse(listing(GROUP_URL, 'Group'));
      crawlerService.stopScan();
      return okResponse(listing(NEW_URL, 'New (2024)'));
    }) as unknown as typeof fetch;

    await crawlerService.startScan(1);

    expect(completed).toBe(false);
    expect(count('dirs')).toBe(0);
    expect(count('movies')).toBe(1);
    expect(count('watchlist')).toBe(1);
  });

  it('still sweeps genuinely missing titles on a clean scan', async () => {
    global.fetch = jest.fn(async (url: string) => {
      if (url === ROOT_URL) return okResponse(listing(GROUP_URL, 'Group'));
      if (url === GROUP_URL) return okResponse(listing(NEW_URL, 'New (2024)'));
      return errorResponse(404);
    }) as unknown as typeof fetch;

    const result = await new Promise<{ removed: number }>((resolve, reject) => {
      crawlerService.once('complete', resolve);
      crawlerService.once('error', reject);
      void crawlerService.startScan(1);
    });

    expect(result.removed).toBe(1);
    expect(mockDb.prepare('SELECT href FROM movies').get()).toMatchObject({ href: NEW_URL });
    expect(count('watchlist')).toBe(0);
    expect(count('progress')).toBe(0);
  });
});
