import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCORING_VERSION,
  awardPoints,
  getScoringVersion,
  streakMultiplier,
  type ArcadeValues,
} from '../shared/scoring/scoring.js';

const v = getScoringVersion(CURRENT_SCORING_VERSION);
const EASY: ArcadeValues = { asteroidSpeed: 35, spawnInterval: 5, maxAsteroids: 3, asteroidSize: 1.25 };
const MEDIUM: ArcadeValues = { asteroidSpeed: 55, spawnInterval: 3, maxAsteroids: 5, asteroidSize: 1 };
const HARD: ArcadeValues = { asteroidSpeed: 85, spawnInterval: 1.5, maxAsteroids: 8, asteroidSize: 0.8 };

/** Points for one asteroid (base 100). */
const kill = (arcade: ArcadeValues, streak: number, charCount = 2, wpm = 15) =>
  awardPoints(v, { base: 100, charCount, wpm, arcade, streak });

describe('scoring v1: multipliers', () => {
  it('streak multiplier starts at x1.0, grows 0.1 per kill and caps at x5', () => {
    const streaks = [0, 1, 2, 11, 41, 42, 99];
    const want = [1, 1, 1.1, 2, 5, 5, 5];
    streaks.forEach((s, i) => expect(streakMultiplier(v, s)).toBeCloseTo(want[i]!, 10));
  });

  it('character-set multiplier matches the spec table', () => {
    const want: [number, number][] = [[2, 1], [5, 1.58], [10, 2.24], [26, 3.61], [50, 5], [54, 5.2]];
    for (const [count, m] of want) expect(v.multipliers.charSet(count)).toBeCloseTo(m, 2);
  });

  it('CW-speed multiplier matches the spec table', () => {
    const want: [number, number][] = [[5, 0.58], [15, 1], [25, 1.29], [40, 1.63], [60, 2]];
    for (const [wpm, m] of want) expect(v.multipliers.cwSpeed(wpm)).toBeCloseTo(m, 2);
  });
});

describe('scoring v1: awardPoints', () => {
  it('matches the spec reference points (2 characters, 15 WPM, streak 1 / 10 / 25)', () => {
    expect([1, 10, 25].map((s) => kill(MEDIUM, s))).toEqual([100, 190, 340]);
    expect([1, 10, 25].map((s) => kill(EASY, s))).toEqual([55, 105, 188]);
    expect([1, 10, 25].map((s) => kill(HARD, s))).toEqual([186, 353, 632]);
  });

  it('covers the spec range: about 32 to about 9,670', () => {
    expect(kill(EASY, 1, 2, 5)).toBe(32);
    expect(kill(HARD, 41, 54, 60)).toBe(9659);
  });

  it('returns an integer', () => {
    expect(Number.isInteger(kill(EASY, 7, 13, 22))).toBe(true);
  });
});

describe('scoring versions', () => {
  it('current version is v1', () => {
    expect(CURRENT_SCORING_VERSION).toBe('v1');
    expect(v.id).toBe('v1');
  });

  it('throws on an unknown version id', () => {
    expect(() => getScoringVersion('v9')).toThrow(/Unknown scoring version/);
    expect(() => getScoringVersion('toString')).toThrow(/Unknown scoring version/);
  });
});
