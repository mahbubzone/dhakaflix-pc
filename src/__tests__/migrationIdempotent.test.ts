/**
 * Migration replay safety.
 *
 * Migration v2 used to be a bare ALTER TABLE. A crash between the ALTER and
 * the user_version bump made every later start fail with "duplicate column".
 */

import Database from 'better-sqlite3';
import { runMigrations } from '../main/services/database';

describe('migration replay safety', () => {
  it('runs cleanly when v2 was applied but its version bump was lost', () => {
    const db = new Database(':memory:');
    try {
      runMigrations(db);
      expect(db.pragma('user_version', { simple: true })).toBe(6);

      // Simulate the interrupted state: column present, user_version rolled back.
      const columns = db.pragma('table_info(metadata)') as { name: string }[];
      expect(columns.some((column) => column.name === 'logo_url')).toBe(true);
      db.pragma('user_version = 1');

      expect(() => runMigrations(db)).not.toThrow();
      expect(db.pragma('user_version', { simple: true })).toBe(6);
      expect((db.pragma('table_info(metadata)') as { name: string }[])
        .filter((column) => column.name === 'logo_url')).toHaveLength(1);
    } finally {
      db.close();
    }
  });

  it('creates logo_url on a fresh database', () => {
    const db = new Database(':memory:');
    try {
      runMigrations(db);
      const columns = db.pragma('table_info(metadata)') as { name: string }[];
      expect(columns.some((column) => column.name === 'logo_url')).toBe(true);
      expect(db.pragma('user_version', { simple: true })).toBe(6);
    } finally {
      db.close();
    }
  });
});
