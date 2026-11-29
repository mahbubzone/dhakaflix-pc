import { formatEpisodeTitle } from '../renderer/utils/episodeTitle';

describe('episode label formatting', () => {
  it('strips the season marker and release punctuation', () => {
    expect(formatEpisodeTitle('Made.in.India.A.Titan.Story.S01E01.720p.WEBRip'))
      .toBe('Made in India A Titan Story');
  });

  it('strips release-group brackets and year suffixes', () => {
    expect(formatEpisodeTitle('[Kayoanime] Spice and Wolf (2024) - 01'))
      .toBe('Spice and Wolf');
  });

  it('handles a marker-first filename', () => {
    expect(formatEpisodeTitle('S01E01 - Pilot')).toBe('Pilot');
    expect(formatEpisodeTitle('S01E01.The.Pilot.720p')).toBe('The Pilot');
    expect(formatEpisodeTitle('1x05 - The Guest')).toBe('The Guest');
    expect(formatEpisodeTitle('Season 1 Episode 5 - Arrival')).toBe('Arrival');
    expect(formatEpisodeTitle('The 4K Chronicles E01')).toBe('The 4K Chronicles');
  });

  it('keeps a plain episode name and handles missing values', () => {
    expect(formatEpisodeTitle('Episode 5')).toBe('Episode 5');
    expect(formatEpisodeTitle(null)).toBe('');
    expect(formatEpisodeTitle('')).toBe('');
  });
});
