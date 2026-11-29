import Database from 'better-sqlite3';
import { DatabaseService, runMigrations } from '../main/services/database';

describe('getContinueWatching query', () => {
  let db: Database.Database;
  let service: DatabaseService;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db);
    db.prepare("INSERT INTO sources (name, base_url, format) VALUES ('Test', 'http://test/', 'unknown')").run();
    service = new DatabaseService(db);
  });

  afterEach(() => db.close());

  it('returns the newest unfinished episode per series and still returns movies', () => {
    const seriesId = Number(db.prepare(`
      INSERT INTO movies (href, source_id, category, title, added, kind)
      VALUES ('/series-1', 1, 'TV & Web Series', 'Series 1', 1000, 1)
    `).run().lastInsertRowid);
    const movieId = Number(db.prepare(`
      INSERT INTO movies (href, source_id, category, title, added)
      VALUES ('/movie-1', 1, 'English Movies', 'Movie 1', 1000)
    `).run().lastInsertRowid);
    const episodeOne = Number(db.prepare(`
      INSERT INTO episodes (movie_id, href, season, episode, title, size)
      VALUES (?, '/series-1/s01e01', 1, 1, 'Episode 1', 0)
    `).run(seriesId).lastInsertRowid);
    const episodeTwo = Number(db.prepare(`
      INSERT INTO episodes (movie_id, href, season, episode, title, size)
      VALUES (?, '/series-1/s01e02', 1, 2, 'Episode 2', 0)
    `).run(seriesId).lastInsertRowid);

    const insertProgress = (
      href: string,
      owner: number,
      episodeIdValue: number | null,
      position: number,
      duration: number,
      watched = 0
    ) => {
      db.prepare(`
        INSERT INTO progress (href, movie_id, episode_id, position, duration, watched)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(href, owner, episodeIdValue, position, duration, watched);
    };

    // Older rows (including a finished episode and a finished watch) must not
    // shadow the newest in-progress episode of the same series.
    insertProgress('/series-1', seriesId, null, 20, 100);
    insertProgress('/series-1/s01e01', seriesId, episodeOne, 96, 100);
    insertProgress('/series-1/s01e02', seriesId, episodeTwo, 45, 100);
    insertProgress('/series-1/watched', seriesId, null, 45, 100, 1);
    insertProgress('/movie-1', movieId, null, 30, 100);
    insertProgress('/movie-1/near-end', movieId, null, 96, 100);
    insertProgress('/movie-1/native-duration', movieId, null, 30, 0);

    const rows = service.getContinueWatching(10);
    expect(rows).toHaveLength(2);
    const series = rows.find((item) => item.id === seriesId);
    expect(series).toMatchObject({
      href: '/series-1',
      progress_href: '/series-1/s01e02',
      position: 45,
      season: 1,
      episode: 2,
    });
    expect(rows.find((item) => item.id === movieId)).toMatchObject({
      progress_href: '/movie-1',
      position: 30,
    });
  });

  it('builds watch history from finished and started rows only', () => {
    const first = Number(db.prepare(`
      INSERT INTO movies (href, source_id, category, title, added)
      VALUES ('/watched', 1, 'English Movies', 'Watched', 1000)
    `).run().lastInsertRowid);
    const second = Number(db.prepare(`
      INSERT INTO movies (href, source_id, category, title, added)
      VALUES ('/started', 1, 'English Movies', 'Started', 1000)
    `).run().lastInsertRowid);
    db.prepare(`
      INSERT INTO progress (href, movie_id, position, duration, watched)
      VALUES ('/watched', ?, 100, 100, 1)
    `).run(first);
    db.prepare(`
      INSERT INTO progress (href, movie_id, position, duration, watched)
      VALUES ('/started', ?, 30, 100, 0)
    `).run(second);
    db.prepare(`
      INSERT INTO progress (href, movie_id, position, duration, watched)
      VALUES ('/touched', 1, 0, 0, 0)
    `).run();

    const seriesId = Number(db.prepare(`
      INSERT INTO movies (href, source_id, category, title, added, kind)
      VALUES ('/series-history', 1, 'TV & Web Series', 'Series History', 1000, 1)
    `).run().lastInsertRowid);
    db.prepare(`
      INSERT INTO episodes (movie_id, href, season, episode, title, size)
      VALUES (?, '/series-history/s01e01', 1, 1, 'One', 0)
    `).run(seriesId);
    db.prepare(`
      INSERT INTO episodes (movie_id, href, season, episode, title, size)
      VALUES (?, '/series-history/s01e02', 1, 2, 'Two', 0)
    `).run(seriesId);
    db.prepare(`
      INSERT INTO progress (href, movie_id, episode_id, position, duration, watched)
      VALUES ('/series-history/s01e01', ?, 1, 100, 100, 1)
    `).run(seriesId);
    db.prepare(`
      INSERT INTO progress (href, movie_id, episode_id, position, duration, watched)
      VALUES ('/series-history/s01e02', ?, 2, 100, 100, 1)
    `).run(seriesId);

    const history = service.getWatchHistory(10);
    expect(history.map((movie) => movie.id))
      .toEqual(expect.arrayContaining([first, second, seriesId]));
    expect(history).toHaveLength(3);
    expect(history.filter((movie) => movie.id === seriesId)).toHaveLength(1);
  });

  it('resolves episode hrefs and clears all unfinished rows for a title', () => {
    const id = Number(db.prepare(`
      INSERT INTO movies (href, source_id, category, title, added, kind)
      VALUES ('/series-2', 1, 'TV & Web Series', 'Series 2', 1000, 1)
    `).run().lastInsertRowid);
    const episodeId = Number(db.prepare(`
      INSERT INTO episodes (movie_id, href, season, episode, title, size)
      VALUES (?, '/series-2/s01e01', 1, 1, 'Episode 1', 0)
    `).run(id).lastInsertRowid);

    expect(service.getEpisodeIdByHref('/series-2/s01e01')).toBe(episodeId);
    expect(service.getEpisodeIdByHref('/series-2/missing')).toBeNull();

    db.prepare(`
      INSERT INTO progress (href, movie_id, position, duration, watched)
      VALUES ('/series-2', ?, 20, 100, 0)
    `).run(id);
    db.prepare(`
      INSERT INTO progress (href, movie_id, episode_id, position, duration, watched)
      VALUES ('/series-2/s01e01', ?, ?, 40, 100, 0)
    `).run(id, episodeId);
    db.prepare(`
      INSERT INTO progress (href, movie_id, position, duration, watched)
      VALUES ('/series-2/s01e02', ?, 90, 100, 1)
    `).run(id);

    expect(service.clearUnfinishedProgressForMovie(id)).toBe(2);
    expect(db.prepare('SELECT href FROM progress').all()).toEqual([
      { href: '/series-2/s01e02' },
    ]);
  });
});
