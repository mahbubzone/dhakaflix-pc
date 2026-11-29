import { takeUnique } from '../renderer/utils/dedupe';
import type { Movie } from '../renderer/types';

const movie = (id: number): Movie => ({
  id,
  title: `Title ${id}`,
  href: `/movie/${id}.mkv`,
} as Movie);

describe('Home rail dedupe', () => {
  it('keeps the first occurrence and records seen ids', () => {
    const seen = new Set<number>();
    const result = takeUnique([movie(1), movie(2), movie(1)], seen);

    expect(result.map((item) => item.id)).toEqual([1, 2]);
    expect([...seen]).toEqual([1, 2]);
  });

  it('drops titles already shown in a higher-priority rail', () => {
    const seen = new Set<number>([1, 2]);
    const result = takeUnique([movie(1), movie(2), movie(3)], seen);

    expect(result.map((item) => item.id)).toEqual([3]);
  });

  it('handles empty input without mutating the seen set', () => {
    const seen = new Set<number>([7]);
    expect(takeUnique([], seen)).toEqual([]);
    expect([...seen]).toEqual([7]);
  });

  it('keeps one title in the highest-priority rail when rails overlap', () => {
    const all = Array.from({ length: 30 }, (_, index) => movie(index + 1));
    const seen = new Set<number>();

    const hero = takeUnique(all.slice(0, 4), seen);
    const continueWatching = takeUnique(all.slice(2, 10), seen).slice(0, 6);
    const trending = takeUnique(all.slice(5, 20), seen).slice(0, 6);
    const recent = takeUnique(all.slice(0, 12), seen).slice(0, 6);
    const editorial = takeUnique(all, seen).slice(0, 6);

    const ids = [...hero, ...continueWatching, ...trending, ...recent, ...editorial]
      .map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(hero.map((item) => item.id)).toEqual([1, 2, 3, 4]);
    expect(continueWatching.map((item) => item.id)).toEqual([5, 6, 7, 8, 9, 10]);
  });

  it('hides a rail below the minimum item count after dedupe', () => {
    const seen = new Set<number>([1, 2, 3]);
    const editorial = takeUnique([movie(1), movie(2), movie(3), movie(4), movie(5)], seen);
    expect(editorial.length).toBeLessThan(6);
  });
});
