/** Shared IPC validation helpers. Every channel crossing contextBridge needs typed bounds. */

export function isValidMovieId(movieId: unknown): movieId is number {
  return Number.isInteger(movieId) && (movieId as number) > 0;
}

/** A non-empty string href. Length is capped so bad input cannot fill the DB. */
export function isValidHref(href: unknown): href is string {
  return typeof href === 'string' && href.trim().length > 0 && href.length <= 4096;
}

/** Integer in [min, max], or fallback for missing/invalid input. */
export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (!Number.isInteger(value)) return fallback;
  return Math.min(max, Math.max(min, value as number));
}

/** Paging limit used by catalogue and history channels. */
export function safeLimit(value: unknown, fallback = 50, max = 200): number {
  if (!Number.isInteger(value) || (value as number) < 1) return fallback;
  return Math.min(max, value as number);
}

/** Non-negative paging offset. */
export function safeOffset(value: unknown): number {
  return clampInt(value, 0, Number.MAX_SAFE_INTEGER, 0);
}

/** Source URLs are http(s) folder URLs with no embedded credentials. */
export function parseSourceUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim() || value.length > 2048) return null;
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    return value.trim();
  } catch {
    return null;
  }
}

/** Finite number in range, otherwise null. Rejects NaN, Infinity and strings. */
export function finiteNumberInRange(
  value: unknown,
  min: number,
  max: number
): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < min || value > max) return null;
  return value;
}

/** The main frame may only show the app document, never a foreign page. */
export function isAllowedNavigation(
  rawUrl: string,
  isDev: boolean,
  rendererFileUrl: string
): boolean {
  if (isDev) {
    try {
      return new URL(rawUrl).origin === 'http://localhost:5173';
    } catch {
      return false;
    }
  }
  return rawUrl === rendererFileUrl;
}

/** Only ordinary web links may be handed to Windows protocol handlers. */
export function isAllowedExternalUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Reject IPC from any frame other than the current app main document. */
export function isTrustedIpcSender(
  sender: unknown,
  frameUrl: string | undefined,
  mainWindow: { webContents: { getURL: () => string } }
): boolean {
  return sender === mainWindow.webContents
    && (frameUrl === undefined || frameUrl === mainWindow.webContents.getURL());
}
