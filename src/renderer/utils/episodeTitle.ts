/**
 * Episode label formatting.
 *
 * Stored episode titles come from release filenames. Strip the episode marker
 * and release tags so the list shows a readable name instead of a file path.
 * Pure helper: no CSS or DOM imports, so unit tests can load it directly.
 */

export function formatEpisodeTitle(raw: string | null | undefined): string {
  if (!raw) return '';

  const marker = raw.match(
    /^(.*?)(?:[\s._-]*(?:S\d{1,2}[\s._-]*E\d{1,3}|\d{1,2}x\d{1,3}|Season\s*\d+\s*Episode\s*\d+|E\d{1,3}))(.*)$/i
  );
  // When the marker is first, the real title follows it rather than preceding it.
  const head = marker ? (marker[1].trim() ? marker[1] : marker[2]) : raw;

  return head
    .replace(/^[\s._-]+/, '')
    .replace(/\s*\[[^\]]*\]/g, ' ')
    .replace(/\s*\([^)]*\)/g, ' ')
    .replace(
      /[.\s_-]*(?:720p|1080p|2160p|webrip|bluray|x265|hevc|aac)(?:[.\s_-]+(?:720p|1080p|2160p|webrip|bluray|x265|hevc|aac|10bit|x264))*[.\s_-]*$/i,
      ' '
    )
    .replace(/[._]+/g, ' ')
    .replace(/\s*-\s*\d{1,3}\s*$/, '')
    .replace(/\s*-\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}
