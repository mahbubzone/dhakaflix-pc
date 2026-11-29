/**
 * IPC boundary validation.
 *
 * Values crossing contextBridge must be bounded before they reach SQL,
 * shell.openExternal or an external player.
 */

import Database from 'better-sqlite3';
import type { BrowserWindow } from 'electron';
import { registerIpcHandlers } from '../main/ipc';
import {
  clampInt,
  finiteNumberInRange,
  isValidHref,
  isAllowedExternalUrl,
  isAllowedNavigation,
  isTrustedIpcSender,
  isValidMovieId,
  parseSourceUrl,
  safeLimit,
  safeOffset,
} from '../main/utils/validation';

let mockDb: Database.Database;

jest.mock('../main/services/database', () => ({
  getDatabase: () => mockDb,
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { isAllowedPlaybackUrl } = require('../main/services/player') as typeof import('../main/services/player');

describe('IPC validation helpers', () => {
  it('accepts only positive integer ids and useful hrefs', () => {
    expect(isValidMovieId(1)).toBe(true);
    expect(isValidMovieId(0)).toBe(false);
    expect(isValidMovieId('1')).toBe(false);
    expect(isValidHref('http://test/a')).toBe(true);
    expect(isValidHref('   ')).toBe(false);
    expect(isValidHref(42)).toBe(false);
  });

  it('clamps paging and rejects non-finite numbers', () => {
    expect(safeLimit(9999, 50)).toBe(200);
    expect(safeLimit(-5, 50)).toBe(50);
    expect(safeOffset(-1)).toBe(0);
    expect(clampInt(5, 1, 10, 3)).toBe(5);
    expect(finiteNumberInRange(Number.NaN, 0, 10)).toBeNull();
    expect(finiteNumberInRange('4', 0, 10)).toBeNull();
    expect(finiteNumberInRange(4, 0, 10)).toBe(4);
  });

  it('accepts only credential-free http(s) source URLs', () => {
    expect(parseSourceUrl('http://172.16.50.7/Movies/')).toBe('http://172.16.50.7/Movies/');
    expect(parseSourceUrl('file:///C:/Movies/')).toBeNull();
    expect(parseSourceUrl('http://user:pass@172.16.50.7/')).toBeNull();
    expect(parseSourceUrl('javascript:alert(1)')).toBeNull();
  });
});

describe('window and IPC guards', () => {
  const fileUrl = 'file:///G:/app/dist/renderer/index.html';

  it('registers invoke and send channels without recursion', () => {
    const window = {
      on: jest.fn(),
      webContents: { getURL: () => fileUrl, on: jest.fn(), send: jest.fn() },
    } as unknown as BrowserWindow;
    expect(() => registerIpcHandlers(window)).not.toThrow();
  });

  it('allows only the app document in production and the dev server in dev', () => {
    expect(isAllowedNavigation(fileUrl, false, fileUrl)).toBe(true);
    expect(isAllowedNavigation('file:///C:/evil.html', false, fileUrl)).toBe(false);
    expect(isAllowedNavigation('http://localhost:5173/', true, fileUrl)).toBe(true);
    expect(isAllowedNavigation('https://evil.test', true, fileUrl)).toBe(false);
  });

  it('forwards only web links to external handlers', () => {
    expect(isAllowedExternalUrl('https://example.com/a')).toBe(true);
    expect(isAllowedExternalUrl('file:///C:/a.mkv')).toBe(false);
    expect(isAllowedExternalUrl('ms-settings:network')).toBe(false);
  });

  it('accepts IPC only from the current main frame', () => {
    const webContents = { getURL: () => fileUrl };
    const mainWindow = { webContents };
    expect(isTrustedIpcSender(webContents, fileUrl, mainWindow)).toBe(true);
    expect(isTrustedIpcSender(webContents, undefined, mainWindow)).toBe(true);
    expect(isTrustedIpcSender({}, fileUrl, mainWindow)).toBe(false);
    expect(isTrustedIpcSender(webContents, 'https://evil.test', mainWindow)).toBe(false);
  });
});

describe('playback host allowlist', () => {
  beforeEach(() => {
    mockDb = new Database(':memory:');
    mockDb.exec('CREATE TABLE sources (id INTEGER PRIMARY KEY, base_url TEXT, enabled INTEGER)');
    mockDb.prepare('INSERT INTO sources (base_url, enabled) VALUES (?, 1)')
      .run('http://172.16.50.7/DHAKA-FLIX-7/');
  });

  afterEach(() => mockDb.close());

  it('allows configured source hosts only', () => {
    expect(isAllowedPlaybackUrl('http://172.16.50.7/DHAKA-FLIX-7/Movies/a.mkv')).toBe(true);
    expect(isAllowedPlaybackUrl('https://172.16.50.7/other/a.mkv')).toBe(true);
    expect(isAllowedPlaybackUrl('http://evil.example/a.mkv')).toBe(false);
    expect(isAllowedPlaybackUrl('file:///C:/a.mkv')).toBe(false);
  });
});
